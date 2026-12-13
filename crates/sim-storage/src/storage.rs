use std::collections::BTreeMap;
use std::ffi::OsString;
use std::fs::{self, File, OpenOptions};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::Duration;

use rusqlite::backup::{Backup, StepResult};
use rusqlite::{Connection, OpenFlags};

use crate::catalog::{
    BackupCatalog, BackupRecord, CATALOG_FILE_NAME, CATALOG_PENDING_FILE_NAME, backup_file_name,
    pending_backup_path, validate_timestamp,
};
use crate::paths::{AppPaths, validate_file_name};
use crate::verification::{BackupVerifier, SchemaSupport, VerifiedDatabase, file_digest};
use crate::{Result, StorageError, verify_database_path};

const RESTORE_STAGE_SUFFIX: &str = ".sim-storage-restore-stage.pending";
const RESTORE_ROLLBACK_SUFFIX: &str = ".sim-storage-restore-rollback.pending";
const RESTORE_PREVIEW_SUFFIX: &str = ".sim-storage-restore-preview.pending";

#[derive(Debug, Clone)]
pub struct BackupOptions {
    pub created_at: String,
    pub retention_limit: usize,
    pub pages_per_step: i32,
    pub pause_between_steps: Duration,
    pub busy_retry_limit: u32,
}

impl BackupOptions {
    pub fn new(created_at: impl Into<String>, retention_limit: usize) -> Self {
        Self {
            created_at: created_at.into(),
            retention_limit,
            pages_per_step: 64,
            pause_between_steps: Duration::from_millis(1),
            busy_retry_limit: 5_000,
        }
    }

    fn validate(&self) -> Result<()> {
        validate_timestamp(&self.created_at)?;
        if self.retention_limit == 0 {
            return Err(StorageError::InvalidBackupOption(
                "retention_limit must be positive",
            ));
        }
        if self.pages_per_step <= 0 {
            return Err(StorageError::InvalidBackupOption(
                "pages_per_step must be positive",
            ));
        }
        if self.busy_retry_limit == 0 {
            return Err(StorageError::InvalidBackupOption(
                "busy_retry_limit must be positive",
            ));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BackupProgress {
    pub remaining_pages: i32,
    pub total_pages: i32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BackupResult {
    pub record: BackupRecord,
    pub catalog: BackupCatalog,
    pub removed_by_retention: Vec<BackupRecord>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecoveryRejection {
    pub record: BackupRecord,
    pub reason: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecoverySelection {
    pub selected: Option<BackupRecord>,
    pub rejected: Vec<RecoveryRejection>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RestorePreview {
    pub backup: BackupRecord,
    pub target: PathBuf,
    pub target_exists: bool,
    pub already_restored: bool,
}

#[derive(Debug, Clone)]
pub struct RestorePlan {
    preview: RestorePreview,
    source: PathBuf,
    expected_source_digest: String,
    expected_target_digest: Option<String>,
    application_root: PathBuf,
}

impl RestorePlan {
    pub fn preview(&self) -> &RestorePreview {
        &self.preview
    }
}

#[derive(Debug, Clone)]
pub struct RestoreExecution {
    pub preview: RestorePreview,
    pub verified: VerifiedDatabase,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct DatabaseFileFingerprint {
    main_digest: String,
    wal: Option<(u64, String)>,
    shared_memory: Option<(u64, String)>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CleanupAction {
    RemoveTemporary { path: PathBuf },
    PromoteCatalog { pending: PathBuf, target: PathBuf },
    RestoreRollback { pending: PathBuf, target: PathBuf },
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct CleanupPlan {
    actions: Vec<CleanupAction>,
    application_root: PathBuf,
}

impl CleanupPlan {
    pub fn actions(&self) -> &[CleanupAction] {
        &self.actions
    }

    pub fn is_empty(&self) -> bool {
        self.actions.is_empty()
    }
}

#[derive(Debug)]
struct OpenRegistry {
    paths: Mutex<BTreeMap<PathBuf, LeaseState>>,
}

#[derive(Debug, Clone, Copy)]
struct LeaseState {
    count: usize,
    exclusive: bool,
}

static OPEN_REGISTRY: OnceLock<OpenRegistry> = OnceLock::new();
static STORAGE_OPERATION_LOCK: Mutex<()> = Mutex::new(());

fn open_registry() -> &'static OpenRegistry {
    OPEN_REGISTRY.get_or_init(|| OpenRegistry {
        paths: Mutex::new(BTreeMap::new()),
    })
}

/// Process-local lease for one main-authorized database path.
///
/// Call sites that open a save outside [`ManagedConnection`] hold this guard
/// for the complete native operation or logical session. Every coordinator
/// consults the same canonical-path registry before restore.
pub struct DatabaseLease {
    path: PathBuf,
}

impl DatabaseLease {
    /// Acquires a lease for a path already authorized by the privileged host.
    ///
    /// This function does not establish application ownership by itself.
    /// Untrusted paths must first be resolved through [`StorageCoordinator`].
    pub fn acquire_authorized(path: impl AsRef<Path>) -> Result<Self> {
        Self::acquire_canonical_shared(canonical_target(path.as_ref())?)
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    fn acquire_canonical_shared(path: PathBuf) -> Result<Self> {
        let mut paths = open_registry()
            .paths
            .lock()
            .map_err(|_| StorageError::CoordinatorPoisoned)?;
        let state = paths.entry(path.clone()).or_insert(LeaseState {
            count: 0,
            exclusive: false,
        });
        if state.exclusive {
            return Err(StorageError::DatabaseAlreadyOpen(path));
        }
        state.count = state
            .count
            .checked_add(1)
            .ok_or(StorageError::SequenceExhausted)?;
        drop(paths);
        Ok(Self { path })
    }

    fn acquire_canonical_exclusive(path: PathBuf) -> Result<Self> {
        let mut paths = open_registry()
            .paths
            .lock()
            .map_err(|_| StorageError::CoordinatorPoisoned)?;
        if paths.contains_key(&path) {
            return Err(StorageError::DatabaseAlreadyOpen(path));
        }
        paths.insert(
            path.clone(),
            LeaseState {
                count: 1,
                exclusive: true,
            },
        );
        drop(paths);
        Ok(Self { path })
    }
}

impl Drop for DatabaseLease {
    fn drop(&mut self) {
        if let Ok(mut paths) = open_registry().paths.lock()
            && let Some(state) = paths.get_mut(&self.path)
        {
            state.count -= 1;
            if state.count == 0 {
                paths.remove(&self.path);
            }
        }
    }
}

/// A connection lease registered with its [`StorageCoordinator`].
///
/// Restore safety relies on all app-owned connections being opened through the
/// same coordinator. The desktop integration must also retain its single-writer
/// process boundary; this type cannot discover unrelated external processes.
pub struct ManagedConnection {
    connection: Option<Connection>,
    lease: DatabaseLease,
}

impl ManagedConnection {
    pub fn connection(&self) -> &Connection {
        self.connection
            .as_ref()
            .expect("managed connection is present until drop")
    }

    pub fn path(&self) -> &Path {
        self.lease.path()
    }
}

impl Drop for ManagedConnection {
    fn drop(&mut self) {
        self.connection.take();
    }
}

#[derive(Clone)]
pub struct StorageCoordinator {
    paths: Arc<AppPaths>,
}

impl StorageCoordinator {
    /// Creates a coordinator rooted at an existing app-owned directory.
    ///
    /// `backup_directory` must be a traversal-free relative path beneath that
    /// root. It is created when absent and canonicalized before use.
    pub fn new(
        application_root: impl AsRef<Path>,
        backup_directory: impl AsRef<Path>,
    ) -> Result<Self> {
        Ok(Self {
            paths: Arc::new(AppPaths::new(
                application_root.as_ref(),
                backup_directory.as_ref(),
            )?),
        })
    }

    /// Returns the canonical application root used for every resolved path.
    ///
    /// Callers deriving sibling artifacts should use this value instead of the
    /// original lexical argument, which may be an OS alias such as macOS
    /// `/var` for `/private/var`.
    pub fn application_root(&self) -> &Path {
        self.paths.root()
    }

    pub fn backup_directory(&self) -> &Path {
        self.paths.backup_directory()
    }

    /// Resolves a privileged database argument beneath the declared root.
    pub fn resolve_database_target(&self, path: impl AsRef<Path>) -> Result<PathBuf> {
        self.paths.resolve_target(path.as_ref())
    }

    /// Opens and registers one app-owned database connection.
    ///
    /// Duplicate opens across every coordinator in this process are rejected
    /// so a restore cannot race another native surface.
    pub fn open_database(&self, path: impl AsRef<Path>) -> Result<ManagedConnection> {
        let requested = self.paths.resolve_target(path.as_ref())?;
        let connection = Connection::open_with_flags(
            &requested,
            OpenFlags::SQLITE_OPEN_READ_WRITE
                | OpenFlags::SQLITE_OPEN_CREATE
                | OpenFlags::SQLITE_OPEN_NOFOLLOW,
        )
        .map_err(StorageError::Database)?;
        let canonical = self.paths.resolve_existing(&requested)?;
        verify_connection_path(&connection, &canonical)?;

        let lease = match DatabaseLease::acquire_canonical_exclusive(canonical.clone()) {
            Ok(lease) => lease,
            Err(error) => {
                connection.close().ok();
                return Err(error);
            }
        };

        Ok(ManagedConnection {
            connection: Some(connection),
            lease,
        })
    }

    pub fn load_catalog(&self) -> Result<BackupCatalog> {
        BackupCatalog::load(self.paths.backup_directory())
    }

    /// Verifies one catalog record against its file and current domain rules.
    pub fn verify_backup(
        &self,
        record: &BackupRecord,
        support: SchemaSupport,
        verifier: &dyn BackupVerifier,
    ) -> Result<VerifiedDatabase> {
        let _operation = self.operation_guard()?;
        self.verify_record(record, support, verifier)
    }

    pub fn create_backup(
        &self,
        source: &ManagedConnection,
        options: &BackupOptions,
        support: SchemaSupport,
        verifier: &dyn BackupVerifier,
        progress_callback: Option<&mut dyn FnMut(BackupProgress)>,
    ) -> Result<BackupResult> {
        let _operation = self.operation_guard()?;
        options.validate()?;
        self.ensure_owned_connection(source)?;
        self.create_backup_unlocked(
            source.connection(),
            source.path(),
            options,
            support,
            verifier,
            progress_callback,
        )
    }

    /// Creates an online backup from an app-owned connection opened by the
    /// schema owner, such as a pre-migration or pre-identity-change hook.
    pub fn create_backup_from_connection(
        &self,
        source: &Connection,
        source_path: impl AsRef<Path>,
        options: &BackupOptions,
        support: SchemaSupport,
        verifier: &dyn BackupVerifier,
        progress_callback: Option<&mut dyn FnMut(BackupProgress)>,
    ) -> Result<BackupResult> {
        let _operation = self.operation_guard()?;
        options.validate()?;
        let source_path = self.paths.resolve_existing(source_path.as_ref())?;
        verify_connection_path(source, &source_path)?;
        let _lease = DatabaseLease::acquire_canonical_shared(source_path.clone())?;
        self.create_backup_unlocked(
            source,
            &source_path,
            options,
            support,
            verifier,
            progress_callback,
        )
    }

    fn create_backup_unlocked(
        &self,
        source: &Connection,
        source_path: &Path,
        options: &BackupOptions,
        support: SchemaSupport,
        verifier: &dyn BackupVerifier,
        mut progress_callback: Option<&mut dyn FnMut(BackupProgress)>,
    ) -> Result<BackupResult> {
        let cleanup = self.plan_backup_cleanup_unlocked()?;
        if let Some(action) = cleanup.actions.first() {
            return Err(StorageError::InterruptedOperation(action_path(action)));
        }

        let mut catalog = BackupCatalog::load(self.paths.backup_directory())?;
        let sequence = self.next_sequence(&catalog)?;
        let file_name = backup_file_name(&options.created_at, sequence)?;
        let final_path = self.paths.backup_directory().join(&file_name);
        let pending_path = pending_backup_path(self.paths.backup_directory(), &file_name);
        if source_path == final_path || source_path == pending_path {
            return Err(StorageError::SourceDestinationAlias(
                source_path.to_path_buf(),
            ));
        }
        if path_entry_exists(&final_path)? || path_entry_exists(&pending_path)? {
            return Err(StorageError::InterruptedOperation(
                if path_entry_exists(&pending_path)? {
                    pending_path
                } else {
                    final_path
                },
            ));
        }

        let mut destination = Connection::open_with_flags(
            &pending_path,
            OpenFlags::SQLITE_OPEN_READ_WRITE
                | OpenFlags::SQLITE_OPEN_CREATE
                | OpenFlags::SQLITE_OPEN_NOFOLLOW,
        )?;
        destination.busy_timeout(Duration::from_secs(5))?;
        {
            let backup = Backup::new(source, &mut destination)?;
            let mut busy_retries = 0_u32;
            loop {
                let step = backup.step(options.pages_per_step)?;
                let sqlite_progress = backup.progress();
                if let Some(callback) = progress_callback.as_deref_mut() {
                    callback(BackupProgress {
                        remaining_pages: sqlite_progress.remaining,
                        total_pages: sqlite_progress.pagecount,
                    });
                }
                match step {
                    StepResult::Done => break,
                    StepResult::More => {
                        busy_retries = 0;
                        std::thread::sleep(options.pause_between_steps);
                    }
                    StepResult::Busy | StepResult::Locked => {
                        busy_retries = busy_retries.saturating_add(1);
                        if busy_retries > options.busy_retry_limit {
                            return Err(StorageError::BackupBusy);
                        }
                        std::thread::sleep(options.pause_between_steps);
                    }
                    _ => {
                        return Err(StorageError::InvalidBackupOption(
                            "unsupported SQLite backup step result",
                        ));
                    }
                }
            }
        }
        // A recovery artifact is a closed, self-contained snapshot. Normalize
        // its persistent journal mode so read-only verification and restore do
        // not create WAL/SHM sidecars before the application reopens it and
        // deliberately enables WAL again.
        destination.pragma_update(None, "journal_mode", "DELETE")?;
        destination.close().map_err(|(_, error)| error)?;
        sync_file(&pending_path)?;

        let verified = verify_database_path(&pending_path, support, verifier)?;
        let record =
            record_from_verified(sequence, options.created_at.clone(), file_name, verified);
        catalog.entries.push(record.clone());
        catalog.entries.sort_by_key(|entry| entry.sequence);

        let split_index = catalog
            .entries
            .len()
            .saturating_sub(options.retention_limit);
        let removed_by_retention = catalog.entries.drain(..split_index).collect::<Vec<_>>();
        catalog.stage(self.paths.backup_directory())?;
        fs::rename(&pending_path, &final_path)
            .map_err(|error| StorageError::io(&final_path, error))?;
        sync_directory(self.paths.backup_directory())?;
        BackupCatalog::promote_staged(self.paths.backup_directory())?;
        for removed in &removed_by_retention {
            let path = self.record_path(removed)?;
            match fs::remove_file(&path) {
                Ok(()) => {}
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                Err(error) => return Err(StorageError::io(path, error)),
            }
        }
        sync_directory(self.paths.backup_directory())?;

        Ok(BackupResult {
            record,
            catalog,
            removed_by_retention,
        })
    }

    /// Chooses the greatest-sequence catalog entry that passes all current
    /// structural, schema, metadata, digest, and catalog-record checks.
    pub fn select_newest_valid_backup(
        &self,
        support: SchemaSupport,
        verifier: &dyn BackupVerifier,
    ) -> Result<RecoverySelection> {
        let _operation = self.operation_guard()?;
        let catalog = BackupCatalog::load(self.paths.backup_directory())?;
        let mut rejected = Vec::new();
        for record in catalog.entries.iter().rev() {
            match self.verify_record(record, support, verifier) {
                Ok(_) => {
                    return Ok(RecoverySelection {
                        selected: Some(record.clone()),
                        rejected,
                    });
                }
                Err(error) => rejected.push(RecoveryRejection {
                    record: record.clone(),
                    reason: error.to_string(),
                }),
            }
        }
        Ok(RecoverySelection {
            selected: None,
            rejected,
        })
    }

    pub fn preview_restore(
        &self,
        backup: &BackupRecord,
        target: impl AsRef<Path>,
        support: SchemaSupport,
        verifier: &dyn BackupVerifier,
    ) -> Result<RestorePlan> {
        let _operation = self.operation_guard()?;
        let source = self.record_path(backup)?;
        let verified = self.verify_record(backup, support, verifier)?;
        let target = self.paths.resolve_target(target.as_ref())?;
        if source == target {
            return Err(StorageError::SourceDestinationAlias(target));
        }
        self.ensure_target_closed_and_clean(&target)?;
        self.build_restore_plan(backup, source, &verified, target)
    }

    /// Computes the player-visible restore impact without creating a mutation plan.
    ///
    /// The target may be in ordinary WAL mode. Verification runs against an
    /// isolated physical snapshot so SQLite cannot create or rewrite the live
    /// target's coordination sidecars. Stable before/after fingerprints fail
    /// closed if a concurrent writer changes the snapshot inputs.
    pub fn preview_restore_readonly(
        &self,
        backup: &BackupRecord,
        target: impl AsRef<Path>,
        support: SchemaSupport,
        verifier: &dyn BackupVerifier,
    ) -> Result<RestorePreview> {
        let _operation = self.operation_guard()?;
        let source = self.record_path(backup)?;
        let verified_backup = self.verify_record(backup, support, verifier)?;
        let target = self.paths.resolve_target(target.as_ref())?;
        if source == target {
            return Err(StorageError::SourceDestinationAlias(target));
        }

        let target_exists = path_entry_exists(&target)?;
        let already_restored = if target_exists {
            match self.verify_restore_preview_snapshot(&target, support, verifier) {
                Ok(verified_target) => {
                    verified_target.authoritative_digest == verified_backup.authoritative_digest
                }
                Err(error @ StorageError::FutureSchema { .. }) => return Err(error),
                Err(_) => false,
            }
        } else {
            false
        };

        Ok(RestorePreview {
            backup: backup.clone(),
            target,
            target_exists,
            already_restored,
        })
    }

    fn verify_restore_preview_snapshot(
        &self,
        target: &Path,
        support: SchemaSupport,
        verifier: &dyn BackupVerifier,
    ) -> Result<VerifiedDatabase> {
        let snapshot = sibling_pending_path(target, RESTORE_PREVIEW_SUFFIX)?;
        let [target_wal, _target_shm] = sqlite_sidecars(target);
        let [snapshot_wal, snapshot_shm] = sqlite_sidecars(&snapshot);
        for path in [&snapshot, &snapshot_wal, &snapshot_shm] {
            self.paths.ensure_contained(path)?;
            if path_entry_exists(path)? {
                return Err(StorageError::InterruptedOperation(path.to_path_buf()));
            }
        }

        let before = database_file_fingerprint(target)?;
        let copy_result = (|| {
            copy_new(target, &snapshot)?;
            if before.wal.as_ref().is_some_and(|(length, _)| *length > 0) {
                copy_new(&target_wal, &snapshot_wal)?;
            }
            Ok(())
        })();
        let verification =
            copy_result.and_then(|()| verify_database_path(&snapshot, support, verifier));

        let cleanup = remove_preview_snapshot_files(&snapshot);
        let after = database_file_fingerprint(target)?;
        cleanup?;
        if before != after {
            return Err(StorageError::RestoreTargetChanged);
        }
        verification
    }

    /// Restores one verified backup under a single exclusive target lease.
    ///
    /// A normal closed WAL database may retain an empty WAL plus SHM pair. The
    /// confirmed restore path removes only that exact quiescent pair while the
    /// exclusive lease is held continuously through plan construction, CAS,
    /// promotion, rollback protection, and final verification.
    pub fn restore_backup_atomically(
        &self,
        backup: &BackupRecord,
        target: impl AsRef<Path>,
        support: SchemaSupport,
        verifier: &dyn BackupVerifier,
    ) -> Result<RestoreExecution> {
        let _operation = self.operation_guard()?;
        let source = self.record_path(backup)?;
        let verified_backup = self.verify_record(backup, support, verifier)?;
        let target = self.paths.resolve_target(target.as_ref())?;
        if source == target {
            return Err(StorageError::SourceDestinationAlias(target));
        }
        self.ensure_no_pending_cleanup_unlocked(&target)?;
        let _restore_lease = DatabaseLease::acquire_canonical_exclusive(target.clone())
            .map_err(|_| StorageError::RestoreTargetOpen(target.clone()))?;
        self.remove_quiescent_restore_sidecars(&target)?;
        let plan = self.build_restore_plan(backup, source, &verified_backup, target)?;
        let preview = plan.preview.clone();
        let verified = self.execute_restore_unlocked(&plan, support, verifier)?;
        Ok(RestoreExecution { preview, verified })
    }

    /// Executes a previously verified restore plan.
    ///
    /// The backup is copied and verified beside the closed target before one
    /// atomic rename. An exact rollback copy protects the pre-restore bytes if
    /// post-promotion verification unexpectedly fails.
    pub fn execute_restore(
        &self,
        plan: &RestorePlan,
        support: SchemaSupport,
        verifier: &dyn BackupVerifier,
    ) -> Result<VerifiedDatabase> {
        let _operation = self.operation_guard()?;
        if plan.application_root != self.paths.root() {
            return Err(StorageError::ForeignRestorePlan);
        }
        self.paths.ensure_contained(&plan.source)?;
        self.paths.ensure_contained(&plan.preview.target)?;
        let resolved_target = self.paths.resolve_target(&plan.preview.target)?;
        if resolved_target != plan.preview.target {
            return Err(StorageError::RestoreTargetChanged);
        }
        let _restore_lease =
            DatabaseLease::acquire_canonical_exclusive(plan.preview.target.clone())
                .map_err(|_| StorageError::RestoreTargetOpen(plan.preview.target.clone()))?;
        self.ensure_target_sidecars_clean(&plan.preview.target)?;

        self.execute_restore_unlocked(plan, support, verifier)
    }

    fn execute_restore_unlocked(
        &self,
        plan: &RestorePlan,
        support: SchemaSupport,
        verifier: &dyn BackupVerifier,
    ) -> Result<VerifiedDatabase> {
        let source_verified = self.verify_record(&plan.preview.backup, support, verifier)?;
        if source_verified.file_digest != plan.expected_source_digest {
            return Err(StorageError::RestoreSourceChanged);
        }
        let current_target_digest = if path_entry_exists(&plan.preview.target)? {
            Some(file_digest(&plan.preview.target)?)
        } else {
            None
        };
        if current_target_digest.as_deref() == Some(&source_verified.file_digest) {
            return verify_database_path(&plan.preview.target, support, verifier);
        }
        if current_target_digest != plan.expected_target_digest {
            return Err(StorageError::RestoreTargetChanged);
        }
        let stage = restore_stage_path(&plan.preview.target)?;
        let rollback = restore_rollback_path(&plan.preview.target)?;
        if path_entry_exists(&stage)? {
            return Err(StorageError::InterruptedOperation(stage));
        }
        if path_entry_exists(&rollback)? {
            return Err(StorageError::InterruptedOperation(rollback));
        }

        copy_new(&plan.source, &stage)?;
        sync_file(&stage)?;
        let staged_verified = verify_database_path(&stage, support, verifier)?;
        if staged_verified.file_digest != source_verified.file_digest {
            remove_if_exists(&stage)?;
            return Err(StorageError::RestoreSourceChanged);
        }

        let had_target = path_entry_exists(&plan.preview.target)?;
        if had_target {
            copy_new(&plan.preview.target, &rollback)?;
            sync_file(&rollback)?;
        }

        if let Err(error) = fs::rename(&stage, &plan.preview.target) {
            remove_if_exists(&stage)?;
            remove_if_exists(&rollback)?;
            return Err(StorageError::io(&plan.preview.target, error));
        }
        let parent = plan
            .preview
            .target
            .parent()
            .ok_or_else(|| StorageError::MissingParent(plan.preview.target.clone()))?;
        sync_directory(parent)?;

        match verify_database_path(&plan.preview.target, support, verifier) {
            Ok(verified) => {
                remove_if_exists(&rollback)?;
                sync_directory(parent)?;
                Ok(verified)
            }
            Err(verification_error) => {
                if had_target {
                    if let Err(error) = fs::rename(&rollback, &plan.preview.target) {
                        return Err(StorageError::RestoreRollbackFailed {
                            rollback,
                            source: error,
                        });
                    }
                    sync_directory(parent)?;
                } else {
                    remove_if_exists(&plan.preview.target)?;
                    sync_directory(parent)?;
                }
                Err(verification_error)
            }
        }
    }

    /// Detects incomplete backup/catalog writes without mutating them.
    pub fn plan_backup_cleanup(&self) -> Result<CleanupPlan> {
        let _operation = self.operation_guard()?;
        self.plan_backup_cleanup_unlocked()
    }

    /// Detects incomplete restore staging beside one declared target.
    pub fn plan_restore_cleanup(&self, target: impl AsRef<Path>) -> Result<CleanupPlan> {
        let _operation = self.operation_guard()?;
        let target = self.paths.resolve_target(target.as_ref())?;
        self.ensure_target_not_open(&target)?;
        let stage = restore_stage_path(&target)?;
        let rollback = restore_rollback_path(&target)?;
        let mut actions = Vec::new();
        if path_entry_exists(&stage)? {
            actions.push(CleanupAction::RemoveTemporary { path: stage });
        }
        if path_entry_exists(&rollback)? {
            if path_entry_exists(&target)? {
                actions.push(CleanupAction::RemoveTemporary { path: rollback });
            } else {
                actions.push(CleanupAction::RestoreRollback {
                    pending: rollback,
                    target,
                });
            }
        }
        actions.sort_by_key(action_path);
        Ok(CleanupPlan {
            actions,
            application_root: self.paths.root().to_path_buf(),
        })
    }

    /// Applies only exact, coordinator-generated actions from a cleanup plan.
    pub fn execute_cleanup(&self, plan: &CleanupPlan) -> Result<()> {
        let _operation = self.operation_guard()?;
        if plan.application_root != self.paths.root() {
            return Err(StorageError::ForeignRestorePlan);
        }
        for action in &plan.actions {
            match action {
                CleanupAction::RemoveTemporary { path } => {
                    self.validate_pending_path(path)?;
                    remove_if_exists(path)?;
                }
                CleanupAction::PromoteCatalog { pending, target } => {
                    if pending
                        != &self
                            .paths
                            .backup_directory()
                            .join(CATALOG_PENDING_FILE_NAME)
                        || target != &self.paths.backup_directory().join(CATALOG_FILE_NAME)
                    {
                        return Err(StorageError::InterruptedOperation(pending.clone()));
                    }
                    let catalog = BackupCatalog::load_path(pending)?;
                    if !self.catalog_files_exist(&catalog) {
                        return Err(StorageError::InvalidCatalog(
                            "staged catalog references missing backup files".to_owned(),
                        ));
                    }
                    BackupCatalog::promote_staged(self.paths.backup_directory())?;
                }
                CleanupAction::RestoreRollback { pending, target } => {
                    self.validate_restore_pending_path(pending, RESTORE_ROLLBACK_SUFFIX)?;
                    self.paths.ensure_contained(target)?;
                    self.ensure_target_not_open(target)?;
                    if path_entry_exists(target)? {
                        remove_if_exists(pending)?;
                    } else if path_entry_exists(pending)? {
                        fs::rename(pending, target)
                            .map_err(|error| StorageError::io(target, error))?;
                        let parent = target
                            .parent()
                            .ok_or_else(|| StorageError::MissingParent(target.clone()))?;
                        sync_directory(parent)?;
                    } else {
                        return Err(StorageError::InterruptedOperation(pending.clone()));
                    }
                }
            }
        }
        Ok(())
    }

    fn ensure_owned_connection(&self, source: &ManagedConnection) -> Result<()> {
        self.paths.ensure_contained(source.path())?;
        verify_connection_path(source.connection(), source.path())
    }

    fn verify_record(
        &self,
        record: &BackupRecord,
        support: SchemaSupport,
        verifier: &dyn BackupVerifier,
    ) -> Result<VerifiedDatabase> {
        let path = self.record_path(record)?;
        let verified = verify_database_path(&path, support, verifier)?;
        if record.byte_length != verified.byte_length
            || record.file_digest != verified.file_digest
            || record.user_version != verified.user_version
            || record.metadata != verified.metadata
            || record.authoritative_digest != verified.authoritative_digest
        {
            return Err(StorageError::CatalogEntryMismatch(record.file_name.clone()));
        }
        Ok(verified)
    }

    fn record_path(&self, record: &BackupRecord) -> Result<PathBuf> {
        validate_file_name(&record.file_name)?;
        let requested = self.paths.backup_directory().join(&record.file_name);
        let metadata = fs::symlink_metadata(&requested)
            .map_err(|error| StorageError::io(&requested, error))?;
        if metadata.file_type().is_symlink() {
            return Err(StorageError::SymbolicLinkNotAllowed(requested));
        }
        let canonical =
            fs::canonicalize(&requested).map_err(|error| StorageError::io(&requested, error))?;
        if !canonical.starts_with(self.paths.backup_directory()) {
            return Err(StorageError::PathOutsideApplicationRoot(canonical));
        }
        if !canonical.is_file() {
            return Err(StorageError::NotAFile(canonical));
        }
        Ok(canonical)
    }

    fn next_sequence(&self, catalog: &BackupCatalog) -> Result<u64> {
        let catalog_max = catalog
            .entries
            .iter()
            .map(|entry| entry.sequence)
            .max()
            .unwrap_or(0);
        let file_max = fs::read_dir(self.paths.backup_directory())
            .map_err(|error| StorageError::io(self.paths.backup_directory(), error))?
            .filter_map(std::result::Result::ok)
            .filter_map(|entry| parse_backup_sequence(&entry.file_name()))
            .max()
            .unwrap_or(0);
        catalog_max
            .max(file_max)
            .checked_add(1)
            .ok_or(StorageError::SequenceExhausted)
    }

    fn plan_backup_cleanup_unlocked(&self) -> Result<CleanupPlan> {
        let mut actions = Vec::new();
        let pending_catalog = self
            .paths
            .backup_directory()
            .join(CATALOG_PENDING_FILE_NAME);
        for entry in fs::read_dir(self.paths.backup_directory())
            .map_err(|error| StorageError::io(self.paths.backup_directory(), error))?
        {
            let entry =
                entry.map_err(|error| StorageError::io(self.paths.backup_directory(), error))?;
            let file_type = entry
                .file_type()
                .map_err(|error| StorageError::io(entry.path(), error))?;
            if !file_type.is_file() && !file_type.is_symlink() {
                continue;
            }
            let file_name = entry.file_name();
            let name = file_name.to_string_lossy();
            if name.ends_with(".backup.pending") {
                actions.push(CleanupAction::RemoveTemporary { path: entry.path() });
            }
        }
        if path_entry_exists(&pending_catalog)? {
            let staged_catalog = BackupCatalog::load_path(&pending_catalog);
            if staged_catalog
                .as_ref()
                .is_ok_and(|catalog| self.catalog_files_exist(catalog))
            {
                actions.push(CleanupAction::PromoteCatalog {
                    pending: pending_catalog,
                    target: self.paths.backup_directory().join(CATALOG_FILE_NAME),
                });
            } else {
                actions.push(CleanupAction::RemoveTemporary {
                    path: pending_catalog,
                });
            }
        }
        actions.sort_by_key(action_path);
        Ok(CleanupPlan {
            actions,
            application_root: self.paths.root().to_path_buf(),
        })
    }

    fn validate_pending_path(&self, path: &Path) -> Result<()> {
        self.paths.ensure_contained(path)?;
        let name = path
            .file_name()
            .and_then(|value| value.to_str())
            .ok_or_else(|| StorageError::InterruptedOperation(path.to_path_buf()))?;
        if name == CATALOG_PENDING_FILE_NAME || name.ends_with(".backup.pending") {
            if path.parent() != Some(self.paths.backup_directory()) {
                return Err(StorageError::PathOutsideApplicationRoot(path.to_path_buf()));
            }
            return Ok(());
        }
        if name.ends_with(RESTORE_STAGE_SUFFIX) || name.ends_with(RESTORE_ROLLBACK_SUFFIX) {
            return Ok(());
        }
        Err(StorageError::InterruptedOperation(path.to_path_buf()))
    }

    fn catalog_files_exist(&self, catalog: &BackupCatalog) -> bool {
        catalog.entries.iter().all(|record| {
            validate_file_name(&record.file_name).is_ok()
                && fs::symlink_metadata(self.paths.backup_directory().join(&record.file_name))
                    .is_ok_and(|metadata| metadata.file_type().is_file())
        })
    }

    fn validate_restore_pending_path(&self, path: &Path, suffix: &str) -> Result<()> {
        self.paths.ensure_contained(path)?;
        let name = path
            .file_name()
            .and_then(|value| value.to_str())
            .ok_or_else(|| StorageError::InterruptedOperation(path.to_path_buf()))?;
        if !name.ends_with(suffix) {
            return Err(StorageError::InterruptedOperation(path.to_path_buf()));
        }
        Ok(())
    }

    fn ensure_target_closed_and_clean(&self, target: &Path) -> Result<()> {
        self.ensure_target_not_open(target)?;
        self.ensure_target_sidecars_clean(target)
    }

    fn build_restore_plan(
        &self,
        backup: &BackupRecord,
        source: PathBuf,
        verified_backup: &VerifiedDatabase,
        target: PathBuf,
    ) -> Result<RestorePlan> {
        let target_exists = path_entry_exists(&target)?;
        let expected_target_digest = if target_exists {
            Some(file_digest(&target)?)
        } else {
            None
        };
        let already_restored =
            expected_target_digest.as_deref() == Some(&verified_backup.file_digest);
        let preview = RestorePreview {
            backup: backup.clone(),
            target,
            target_exists,
            already_restored,
        };
        Ok(RestorePlan {
            preview,
            source,
            expected_source_digest: verified_backup.file_digest.clone(),
            expected_target_digest,
            application_root: self.paths.root().to_path_buf(),
        })
    }

    fn ensure_no_pending_cleanup_unlocked(&self, target: &Path) -> Result<()> {
        if let Some(action) = self.plan_backup_cleanup_unlocked()?.actions().first() {
            return Err(StorageError::InterruptedOperation(action_path(action)));
        }
        for pending in [restore_stage_path(target)?, restore_rollback_path(target)?] {
            if path_entry_exists(&pending)? {
                return Err(StorageError::InterruptedOperation(pending));
            }
        }
        Ok(())
    }

    fn remove_quiescent_restore_sidecars(&self, target: &Path) -> Result<()> {
        let [wal, shm] = sqlite_sidecars(target);
        self.paths.ensure_contained(&wal)?;
        self.paths.ensure_contained(&shm)?;
        let metadata = |path: &Path| -> Result<Option<fs::Metadata>> {
            match fs::symlink_metadata(path) {
                Ok(metadata) if metadata.file_type().is_file() => Ok(Some(metadata)),
                Ok(_) => Err(StorageError::RestoreTargetHasSidecar(path.to_path_buf())),
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
                Err(error) => Err(StorageError::io(path, error)),
            }
        };
        let wal_metadata = metadata(&wal)?;
        let shm_metadata = metadata(&shm)?;
        match (wal_metadata, shm_metadata) {
            (None, None) => Ok(()),
            (Some(wal_metadata), Some(_)) if wal_metadata.len() == 0 => {
                remove_if_exists(&wal)?;
                remove_if_exists(&shm)?;
                let parent = target
                    .parent()
                    .ok_or_else(|| StorageError::MissingParent(target.to_path_buf()))?;
                sync_directory(parent)
            }
            _ => Err(StorageError::RestoreTargetHasSidecar(
                if path_entry_exists(&wal)? { wal } else { shm },
            )),
        }
    }

    fn ensure_target_sidecars_clean(&self, target: &Path) -> Result<()> {
        for sidecar in sqlite_sidecars(target) {
            if path_entry_exists(&sidecar)? {
                return Err(StorageError::RestoreTargetHasSidecar(sidecar));
            }
        }
        Ok(())
    }

    fn ensure_target_not_open(&self, target: &Path) -> Result<()> {
        if self.open_paths()?.contains_key(target) {
            return Err(StorageError::RestoreTargetOpen(target.to_path_buf()));
        }
        Ok(())
    }

    fn open_paths(&self) -> Result<MutexGuard<'_, BTreeMap<PathBuf, LeaseState>>> {
        open_registry()
            .paths
            .lock()
            .map_err(|_| StorageError::CoordinatorPoisoned)
    }

    fn operation_guard(&self) -> Result<MutexGuard<'_, ()>> {
        STORAGE_OPERATION_LOCK
            .lock()
            .map_err(|_| StorageError::CoordinatorPoisoned)
    }
}

fn canonical_target(path: &Path) -> Result<PathBuf> {
    if path.exists() {
        return fs::canonicalize(path).map_err(|error| StorageError::io(path, error));
    }
    let file_name = path
        .file_name()
        .ok_or_else(|| StorageError::MissingParent(path.to_path_buf()))?;
    let parent = path
        .parent()
        .ok_or_else(|| StorageError::MissingParent(path.to_path_buf()))?;
    let parent = fs::canonicalize(parent).map_err(|error| StorageError::io(parent, error))?;
    Ok(parent.join(file_name))
}

fn verify_connection_path(connection: &Connection, expected: &Path) -> Result<()> {
    let connected_path: String = connection.query_row(
        "SELECT file FROM pragma_database_list WHERE name = 'main'",
        [],
        |row| row.get(0),
    )?;
    let canonical = fs::canonicalize(&connected_path)
        .map_err(|error| StorageError::io(&connected_path, error))?;
    if canonical != expected {
        return Err(StorageError::ConnectionPathMismatch);
    }
    Ok(())
}

fn record_from_verified(
    sequence: u64,
    created_at: String,
    file_name: String,
    verified: VerifiedDatabase,
) -> BackupRecord {
    BackupRecord {
        sequence,
        created_at,
        file_name,
        byte_length: verified.byte_length,
        file_digest: verified.file_digest,
        user_version: verified.user_version,
        metadata: verified.metadata,
        authoritative_digest: verified.authoritative_digest,
    }
}

fn parse_backup_sequence(file_name: &OsString) -> Option<u64> {
    let file_name = file_name.to_str()?;
    let without_extension = file_name.strip_suffix(".sqlite")?;
    let (_, sequence) = without_extension.rsplit_once('-')?;
    sequence.parse().ok()
}

fn restore_stage_path(target: &Path) -> Result<PathBuf> {
    sibling_pending_path(target, RESTORE_STAGE_SUFFIX)
}

fn restore_rollback_path(target: &Path) -> Result<PathBuf> {
    sibling_pending_path(target, RESTORE_ROLLBACK_SUFFIX)
}

fn sibling_pending_path(target: &Path, suffix: &str) -> Result<PathBuf> {
    let parent = target
        .parent()
        .ok_or_else(|| StorageError::MissingParent(target.to_path_buf()))?;
    let target_name = target
        .file_name()
        .ok_or_else(|| StorageError::MissingParent(target.to_path_buf()))?;
    let mut pending_name = OsString::from(".");
    pending_name.push(target_name);
    pending_name.push(suffix);
    Ok(parent.join(pending_name))
}

fn sqlite_sidecars(target: &Path) -> [PathBuf; 2] {
    let mut wal = target.as_os_str().to_os_string();
    wal.push("-wal");
    let mut shared_memory = target.as_os_str().to_os_string();
    shared_memory.push("-shm");
    [PathBuf::from(wal), PathBuf::from(shared_memory)]
}

fn database_file_fingerprint(target: &Path) -> Result<DatabaseFileFingerprint> {
    let [wal, shared_memory] = sqlite_sidecars(target);
    Ok(DatabaseFileFingerprint {
        main_digest: file_digest(target)?,
        wal: optional_regular_file_fingerprint(&wal)?,
        shared_memory: optional_regular_file_fingerprint(&shared_memory)?,
    })
}

fn optional_regular_file_fingerprint(path: &Path) -> Result<Option<(u64, String)>> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.file_type().is_file() => {
            Ok(Some((metadata.len(), file_digest(path)?)))
        }
        Ok(_) => Err(StorageError::RestoreTargetHasSidecar(path.to_path_buf())),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(StorageError::io(path, error)),
    }
}

fn remove_preview_snapshot_files(snapshot: &Path) -> Result<()> {
    let [wal, shared_memory] = sqlite_sidecars(snapshot);
    let mut first_error = None;
    for path in [&wal, &shared_memory, snapshot] {
        if let Err(error) = remove_if_exists(path)
            && first_error.is_none()
        {
            first_error = Some(error);
        }
    }
    match first_error {
        Some(error) => Err(error),
        None => Ok(()),
    }
}

fn action_path(action: &CleanupAction) -> PathBuf {
    match action {
        CleanupAction::RemoveTemporary { path } => path.clone(),
        CleanupAction::PromoteCatalog { pending, .. } => pending.clone(),
        CleanupAction::RestoreRollback { pending, .. } => pending.clone(),
    }
}

fn copy_new(source: &Path, destination: &Path) -> Result<()> {
    let mut reader = File::open(source).map_err(|error| StorageError::io(source, error))?;
    let mut writer = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(destination)
        .map_err(|error| StorageError::io(destination, error))?;
    std::io::copy(&mut reader, &mut writer)
        .map_err(|error| StorageError::io(destination, error))?;
    writer
        .sync_all()
        .map_err(|error| StorageError::io(destination, error))?;
    Ok(())
}

fn sync_file(path: &Path) -> Result<()> {
    // Windows requires write access to flush the existing staging file.
    let file = OpenOptions::new()
        .write(true)
        .open(path)
        .map_err(|error| StorageError::io(path, error))?;
    file.sync_all()
        .map_err(|error| StorageError::io(path, error))
}

fn sync_directory(path: &Path) -> Result<()> {
    #[cfg(unix)]
    {
        let directory = File::open(path).map_err(|error| StorageError::io(path, error))?;
        directory
            .sync_all()
            .map_err(|error| StorageError::io(path, error))?;
    }
    Ok(())
}

fn remove_if_exists(path: &Path) -> Result<()> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(StorageError::io(path, error)),
    }
}

fn path_entry_exists(path: &Path) -> Result<bool> {
    match fs::symlink_metadata(path) {
        Ok(_) => Ok(true),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(StorageError::io(path, error)),
    }
}
