use std::path::PathBuf;

use thiserror::Error;

pub type Result<T> = std::result::Result<T, StorageError>;

#[derive(Debug, Error)]
pub enum StorageError {
    #[error("I/O operation failed for {path}: {source}")]
    Io {
        path: PathBuf,
        #[source]
        source: std::io::Error,
    },
    #[error(transparent)]
    Database(#[from] rusqlite::Error),
    #[error(transparent)]
    Serialization(#[from] serde_json::Error),
    #[error("application root is not an existing directory: {0}")]
    InvalidApplicationRoot(PathBuf),
    #[error("path must be relative to the application root and contain no traversal: {0}")]
    InvalidRelativePath(PathBuf),
    #[error("path is outside the declared application root: {0}")]
    PathOutsideApplicationRoot(PathBuf),
    #[error("symbolic links are not allowed for app-owned storage files: {0}")]
    SymbolicLinkNotAllowed(PathBuf),
    #[error("path has no existing parent directory: {0}")]
    MissingParent(PathBuf),
    #[error("path is not a regular file: {0}")]
    NotAFile(PathBuf),
    #[error("the source and destination resolve to the same file: {0}")]
    SourceDestinationAlias(PathBuf),
    #[error("the supplied source path does not match the SQLite connection path")]
    ConnectionPathMismatch,
    #[error("database is already open through this storage coordinator: {0}")]
    DatabaseAlreadyOpen(PathBuf),
    #[error("restore target is open through this storage coordinator: {0}")]
    RestoreTargetOpen(PathBuf),
    #[error("restore target still has a SQLite sidecar file: {0}")]
    RestoreTargetHasSidecar(PathBuf),
    #[error("backup option is invalid: {0}")]
    InvalidBackupOption(&'static str),
    #[error("backup timestamp is invalid: {0}")]
    InvalidTimestamp(String),
    #[error("backup sequence is exhausted")]
    SequenceExhausted,
    #[error("an interrupted operation must be resolved before continuing: {0}")]
    InterruptedOperation(PathBuf),
    #[error("SQLite backup remained busy or locked after the configured retry limit")]
    BackupBusy,
    #[error("SQLite integrity_check failed: {0:?}")]
    IntegrityCheckFailed(Vec<String>),
    #[error("database user_version {actual} is below supported version {minimum}")]
    SchemaTooOld { actual: u32, minimum: u32 },
    #[error("database user_version {actual} is newer than supported version {maximum}")]
    FutureSchema { actual: u32, maximum: u32 },
    #[error("database user_version is negative: {0}")]
    InvalidUserVersion(i64),
    #[error("{stage} verification callback rejected the database: {message}")]
    VerificationCallback {
        stage: &'static str,
        message: String,
    },
    #[error("verification callback returned an empty authoritative digest")]
    EmptyAuthoritativeDigest,
    #[error("backup catalog is invalid: {0}")]
    InvalidCatalog(String),
    #[error("backup catalog entry does not match the verified file: {0}")]
    CatalogEntryMismatch(String),
    #[error("backup record uses an invalid file name: {0}")]
    InvalidBackupFileName(String),
    #[error("backup source changed after restore preview")]
    RestoreSourceChanged,
    #[error("restore target changed after restore preview")]
    RestoreTargetChanged,
    #[error("restore plan does not belong to this storage coordinator")]
    ForeignRestorePlan,
    #[error("storage coordinator lock was poisoned")]
    CoordinatorPoisoned,
    #[error(
        "restore promotion failed and rollback also failed; recovery file remains at {rollback}"
    )]
    RestoreRollbackFailed {
        rollback: PathBuf,
        #[source]
        source: std::io::Error,
    },
}

impl StorageError {
    pub(crate) fn io(path: impl Into<PathBuf>, source: std::io::Error) -> Self {
        Self::Io {
            path: path.into(),
            source,
        }
    }
}
