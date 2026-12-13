use std::collections::BTreeSet;
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::paths::validate_file_name;
use crate::{Result, StorageError};

pub const CATALOG_FORMAT_VERSION: u32 = 1;
pub const CATALOG_FILE_NAME: &str = "backup-catalog.json";
pub(crate) const CATALOG_PENDING_FILE_NAME: &str = ".backup-catalog.json.pending";
const MAX_CATALOG_BYTES: u64 = 1024 * 1024;
const MAX_CATALOG_ENTRIES: usize = 256;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BackupRecord {
    pub sequence: u64,
    pub created_at: String,
    pub file_name: String,
    pub byte_length: u64,
    pub file_digest: String,
    pub user_version: u32,
    pub metadata: Value,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BackupCatalog {
    pub format_version: u32,
    pub entries: Vec<BackupRecord>,
}

impl Default for BackupCatalog {
    fn default() -> Self {
        Self {
            format_version: CATALOG_FORMAT_VERSION,
            entries: Vec::new(),
        }
    }
}

impl BackupCatalog {
    pub fn load(directory: &Path) -> Result<Self> {
        let path = directory.join(CATALOG_FILE_NAME);
        match fs::symlink_metadata(&path) {
            Ok(metadata) if metadata.file_type().is_symlink() => {
                return Err(StorageError::InvalidCatalog(
                    "catalog path cannot be a symbolic link".to_owned(),
                ));
            }
            Ok(_) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                return Ok(Self::default());
            }
            Err(error) => return Err(StorageError::io(&path, error)),
        }
        Self::load_path(&path)
    }

    pub(crate) fn load_path(path: &Path) -> Result<Self> {
        let metadata = fs::symlink_metadata(path).map_err(|error| StorageError::io(path, error))?;
        if metadata.file_type().is_symlink() {
            return Err(StorageError::InvalidCatalog(
                "catalog path cannot be a symbolic link".to_owned(),
            ));
        }
        let file = File::open(path).map_err(|error| StorageError::io(path, error))?;
        let mut bytes = Vec::new();
        file.take(MAX_CATALOG_BYTES + 1)
            .read_to_end(&mut bytes)
            .map_err(|error| StorageError::io(path, error))?;
        if bytes.len() as u64 > MAX_CATALOG_BYTES {
            return Err(StorageError::InvalidCatalog(
                "catalog exceeds the maximum byte length".to_owned(),
            ));
        }
        let catalog: Self = serde_json::from_slice(&bytes)?;
        catalog.validate()?;
        Ok(catalog)
    }

    pub fn to_deterministic_json(&self) -> Result<Vec<u8>> {
        self.validate()?;
        let mut bytes = serde_json::to_vec_pretty(self)?;
        bytes.push(b'\n');
        Ok(bytes)
    }

    pub(crate) fn stage(&self, directory: &Path) -> Result<()> {
        let pending_path = directory.join(CATALOG_PENDING_FILE_NAME);
        if pending_path.exists() {
            return Err(StorageError::InterruptedOperation(pending_path));
        }

        let bytes = self.to_deterministic_json()?;
        let mut pending = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&pending_path)
            .map_err(|error| StorageError::io(&pending_path, error))?;
        pending
            .write_all(&bytes)
            .map_err(|error| StorageError::io(&pending_path, error))?;
        pending
            .sync_all()
            .map_err(|error| StorageError::io(&pending_path, error))?;
        drop(pending);
        sync_directory(directory)?;
        Ok(())
    }

    pub(crate) fn promote_staged(directory: &Path) -> Result<()> {
        let final_path = directory.join(CATALOG_FILE_NAME);
        let pending_path = directory.join(CATALOG_PENDING_FILE_NAME);
        fs::rename(&pending_path, &final_path)
            .map_err(|error| StorageError::io(&final_path, error))?;
        sync_directory(directory)?;
        Ok(())
    }

    pub(crate) fn validate(&self) -> Result<()> {
        if self.format_version != CATALOG_FORMAT_VERSION {
            return Err(StorageError::InvalidCatalog(format!(
                "unsupported format version {}",
                self.format_version
            )));
        }
        if self.entries.len() > MAX_CATALOG_ENTRIES {
            return Err(StorageError::InvalidCatalog(
                "catalog contains too many entries".to_owned(),
            ));
        }
        let mut sequences = BTreeSet::new();
        let mut file_names = BTreeSet::new();
        let mut previous = None;
        for entry in &self.entries {
            validate_file_name(&entry.file_name)?;
            validate_timestamp(&entry.created_at)?;
            if entry.file_digest.is_empty() || entry.authoritative_digest.is_empty() {
                return Err(StorageError::InvalidCatalog(
                    "digests cannot be empty".to_owned(),
                ));
            }
            if !sequences.insert(entry.sequence) {
                return Err(StorageError::InvalidCatalog(format!(
                    "duplicate sequence {}",
                    entry.sequence
                )));
            }
            if !file_names.insert(entry.file_name.as_str()) {
                return Err(StorageError::InvalidCatalog(format!(
                    "duplicate file name {}",
                    entry.file_name
                )));
            }
            if previous.is_some_and(|value| value >= entry.sequence) {
                return Err(StorageError::InvalidCatalog(
                    "entries must be strictly sequence ordered".to_owned(),
                ));
            }
            previous = Some(entry.sequence);
        }
        Ok(())
    }
}

pub(crate) fn validate_timestamp(timestamp: &str) -> Result<()> {
    let bytes = timestamp.as_bytes();
    let fixed_separator = |index, expected| bytes.get(index) == Some(&expected);
    let shape_valid = (20..=40).contains(&bytes.len())
        && fixed_separator(4, b'-')
        && fixed_separator(7, b'-')
        && fixed_separator(10, b'T')
        && fixed_separator(13, b':')
        && fixed_separator(16, b':')
        && bytes.get(..19).is_some_and(|prefix| {
            prefix
                .iter()
                .enumerate()
                .all(|(index, byte)| matches!(index, 4 | 7 | 10 | 13 | 16) || byte.is_ascii_digit())
        })
        && valid_timestamp_suffix(&bytes[19..]);
    if !shape_valid {
        return Err(StorageError::InvalidTimestamp(timestamp.to_owned()));
    }
    Ok(())
}

fn valid_timestamp_suffix(suffix: &[u8]) -> bool {
    let fraction = if suffix.last() == Some(&b'Z') {
        &suffix[..suffix.len() - 1]
    } else {
        let Some((fraction, timezone)) = suffix.split_at_checked(suffix.len().saturating_sub(6))
        else {
            return false;
        };
        if timezone.len() != 6
            || !matches!(timezone[0], b'+' | b'-')
            || !timezone[1..3].iter().all(u8::is_ascii_digit)
            || timezone[3] != b':'
            || !timezone[4..6].iter().all(u8::is_ascii_digit)
        {
            return false;
        }
        fraction
    };
    fraction.is_empty()
        || (fraction[0] == b'.'
            && fraction.len() > 1
            && fraction[1..].iter().all(u8::is_ascii_digit))
}

pub(crate) fn backup_file_name(timestamp: &str, sequence: u64) -> Result<String> {
    validate_timestamp(timestamp)?;
    let timestamp_key: String = timestamp
        .chars()
        .filter(|character| character.is_ascii_alphanumeric())
        .collect();
    Ok(format!("backup-{timestamp_key}-{sequence:020}.sqlite"))
}

fn sync_directory(directory: &Path) -> Result<()> {
    #[cfg(unix)]
    {
        let handle = File::open(directory).map_err(|error| StorageError::io(directory, error))?;
        handle
            .sync_all()
            .map_err(|error| StorageError::io(directory, error))?;
    }
    Ok(())
}

pub(crate) fn pending_backup_path(directory: &Path, file_name: &str) -> PathBuf {
    directory.join(format!(".{file_name}.backup.pending"))
}
