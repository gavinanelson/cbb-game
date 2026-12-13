use std::fs::File;
use std::io::Read;
use std::path::Path;

use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::{Result, StorageError};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SchemaSupport {
    pub minimum_user_version: u32,
    pub maximum_user_version: u32,
}

impl SchemaSupport {
    pub fn new(minimum_user_version: u32, maximum_user_version: u32) -> Result<Self> {
        if minimum_user_version > maximum_user_version {
            return Err(StorageError::InvalidBackupOption(
                "minimum schema cannot exceed maximum schema",
            ));
        }
        Ok(Self {
            minimum_user_version,
            maximum_user_version,
        })
    }
}

/// Domain-owned verification callbacks run after SQLite structural checks.
///
/// Implementations should validate migration/schema invariants, return
/// sanitized version metadata, and recompute the authoritative save digest from
/// database contents. Callback errors are persisted only as rejection reasons,
/// never in a successful catalog record.
pub trait BackupVerifier {
    fn verify_schema(
        &self,
        connection: &Connection,
        user_version: u32,
    ) -> std::result::Result<(), String>;

    fn verify_metadata(&self, connection: &Connection) -> std::result::Result<Value, String>;

    fn verify_authoritative_digest(
        &self,
        connection: &Connection,
        metadata: &Value,
    ) -> std::result::Result<String, String>;
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VerifiedDatabase {
    pub byte_length: u64,
    pub file_digest: String,
    pub user_version: u32,
    pub metadata: Value,
    pub authoritative_digest: String,
}

pub fn verify_database_path(
    path: &Path,
    support: SchemaSupport,
    verifier: &dyn BackupVerifier,
) -> Result<VerifiedDatabase> {
    let connection = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY
            | OpenFlags::SQLITE_OPEN_NO_MUTEX
            | OpenFlags::SQLITE_OPEN_NOFOLLOW,
    )?;
    connection.busy_timeout(std::time::Duration::from_secs(5))?;
    let verified = verify_connection(&connection, path, support, verifier)?;
    connection.close().map_err(|(_, error)| error)?;
    Ok(verified)
}

pub(crate) fn verify_connection(
    connection: &Connection,
    path: &Path,
    support: SchemaSupport,
    verifier: &dyn BackupVerifier,
) -> Result<VerifiedDatabase> {
    let mut statement = connection.prepare("PRAGMA integrity_check")?;
    let messages = statement
        .query_map([], |row| row.get::<_, String>(0))?
        .collect::<std::result::Result<Vec<_>, _>>()?;
    if messages.as_slice() != ["ok"] {
        return Err(StorageError::IntegrityCheckFailed(messages));
    }

    let raw_user_version: i64 =
        connection.pragma_query_value(None, "user_version", |row| row.get(0))?;
    let user_version = u32::try_from(raw_user_version)
        .map_err(|_| StorageError::InvalidUserVersion(raw_user_version))?;
    if user_version < support.minimum_user_version {
        return Err(StorageError::SchemaTooOld {
            actual: user_version,
            minimum: support.minimum_user_version,
        });
    }
    if user_version > support.maximum_user_version {
        return Err(StorageError::FutureSchema {
            actual: user_version,
            maximum: support.maximum_user_version,
        });
    }

    verifier
        .verify_schema(connection, user_version)
        .map_err(|message| StorageError::VerificationCallback {
            stage: "schema",
            message,
        })?;
    let metadata = verifier.verify_metadata(connection).map_err(|message| {
        StorageError::VerificationCallback {
            stage: "metadata",
            message,
        }
    })?;
    let authoritative_digest = verifier
        .verify_authoritative_digest(connection, &metadata)
        .map_err(|message| StorageError::VerificationCallback {
            stage: "authoritative digest",
            message,
        })?;
    if authoritative_digest.is_empty() {
        return Err(StorageError::EmptyAuthoritativeDigest);
    }

    let file = File::open(path).map_err(|error| StorageError::io(path, error))?;
    let byte_length = file
        .metadata()
        .map_err(|error| StorageError::io(path, error))?
        .len();
    let file_digest = digest_reader(file, path)?;

    Ok(VerifiedDatabase {
        byte_length,
        file_digest,
        user_version,
        metadata,
        authoritative_digest,
    })
}

pub(crate) fn file_digest(path: &Path) -> Result<String> {
    let file = File::open(path).map_err(|error| StorageError::io(path, error))?;
    digest_reader(file, path)
}

fn digest_reader(mut reader: File, path: &Path) -> Result<String> {
    let mut hasher = blake3::Hasher::new();
    let mut buffer = [0_u8; 64 * 1024];
    loop {
        let read = reader
            .read(&mut buffer)
            .map_err(|error| StorageError::io(path, error))?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(hasher.finalize().to_hex().to_string())
}
