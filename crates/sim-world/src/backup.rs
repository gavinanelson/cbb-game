use rusqlite::Connection;
use serde_json::Value;
use sim_storage::{BackupVerifier, SchemaSupport};

use crate::persistence::{SAVE_SCHEMA_VERSION, SaveStore};

pub const SAVE_SCHEMA_SUPPORT: SchemaSupport = SchemaSupport {
    minimum_user_version: 1,
    maximum_user_version: SAVE_SCHEMA_VERSION,
};

/// Read-only adapter between the generic storage layer and current saves.
///
/// Verification does not invoke the migration runner or change journal mode.
pub struct SaveBackupVerifier;

impl BackupVerifier for SaveBackupVerifier {
    fn verify_schema(
        &self,
        connection: &Connection,
        user_version: u32,
    ) -> std::result::Result<(), String> {
        SaveStore::verify_backup_schema(connection, user_version).map_err(|error| error.to_string())
    }

    fn verify_metadata(&self, connection: &Connection) -> std::result::Result<Value, String> {
        SaveStore::backup_metadata(connection).map_err(|error| error.to_string())
    }

    fn verify_authoritative_digest(
        &self,
        connection: &Connection,
        _metadata: &Value,
    ) -> std::result::Result<String, String> {
        let user_version = connection
            .pragma_query_value(None, "user_version", |row| row.get::<_, u32>(0))
            .map_err(|error| error.to_string())?;
        SaveStore::backup_authoritative_digest(connection, user_version)
            .map_err(|error| error.to_string())
    }
}
