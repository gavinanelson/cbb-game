//! Safe, app-owned SQLite backup and recovery primitives.
//!
//! The crate intentionally does not own save migrations. Callers provide
//! verification callbacks for their schema metadata and authoritative digest,
//! while this layer owns online backup, file verification, catalog rotation,
//! restore staging, and process-local open-database coordination.

mod catalog;
mod error;
mod paths;
mod storage;
mod verification;

pub use catalog::{BackupCatalog, BackupRecord, CATALOG_FILE_NAME, CATALOG_FORMAT_VERSION};
pub use error::{Result, StorageError};
pub use storage::{
    BackupOptions, BackupProgress, BackupResult, CleanupAction, CleanupPlan, DatabaseLease,
    ManagedConnection, RecoveryRejection, RecoverySelection, RestoreExecution, RestorePlan,
    RestorePreview, StorageCoordinator,
};
pub use verification::{BackupVerifier, SchemaSupport, VerifiedDatabase, verify_database_path};
