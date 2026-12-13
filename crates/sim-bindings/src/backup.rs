use std::fs::File;
use std::io::Read;
use std::path::Path;

use crate::Result as BoundaryResult;
#[cfg(not(target_os = "android"))]
use napi::{Env, Task, bindgen_prelude::AsyncTask};
#[cfg(not(target_os = "android"))]
use napi_derive::napi;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sim_storage::{
    BackupOptions, BackupRecord, StorageCoordinator, StorageError, verify_database_path,
};
use sim_world::{SAVE_SCHEMA_SUPPORT, SaveBackupVerifier};

use crate::{validate_database_path, validate_json_size};

const CONTRACT_VERSION: u16 = 1;
const BACKUP_DIRECTORY: &str = "backups";
const RETENTION_LIMIT: usize = 5;
const MAX_REQUEST_ID_BYTES: usize = 128;
const SQLITE_HEADER_LENGTH: usize = 64;
const SQLITE_HEADER_MAGIC: &[u8; 16] = b"SQLite format 3\0";
const SQLITE_USER_VERSION_OFFSET: usize = 60;

#[cfg(not(target_os = "android"))]
#[napi(js_name = "executeStorageCommand")]
pub fn execute_storage_command(
    input_json: String,
    application_root: String,
    database_path: String,
) -> AsyncTask<ExecuteStorageTask> {
    AsyncTask::new(ExecuteStorageTask {
        input_json,
        application_root,
        database_path,
    })
}

#[cfg(not(target_os = "android"))]
pub struct ExecuteStorageTask {
    input_json: String,
    application_root: String,
    database_path: String,
}

#[cfg(not(target_os = "android"))]
impl Task for ExecuteStorageTask {
    type Output = String;
    type JsValue = String;

    fn compute(&mut self) -> BoundaryResult<Self::Output> {
        run(
            &self.input_json,
            &self.application_root,
            &self.database_path,
        )
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> BoundaryResult<Self::JsValue> {
        Ok(output)
    }
}

pub(crate) fn run(
    input_json: &str,
    application_root: &str,
    database_path: &str,
) -> BoundaryResult<String> {
    let response = execute_boundary(input_json, application_root, database_path);
    let output = serde_json::to_string(&response)
        .expect("storage boundary outcomes contain only serializable values");
    validate_json_size(&output)?;
    Ok(output)
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
enum StorageCommand {
    CreateSaveBackup {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        #[serde(rename = "requestId")]
        request_id: String,
    },
    ListSaveBackups {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        #[serde(rename = "requestId")]
        request_id: String,
    },
    VerifySaveBackup {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        #[serde(rename = "requestId")]
        request_id: String,
        #[serde(rename = "backupId")]
        backup_id: String,
    },
    PreviewSaveRestore {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        #[serde(rename = "requestId")]
        request_id: String,
        #[serde(rename = "backupId")]
        backup_id: String,
    },
    RestoreLatestSaveBackup {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        #[serde(rename = "requestId")]
        request_id: String,
    },
    ScanSaveRecovery {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        #[serde(rename = "requestId")]
        request_id: String,
    },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeOutcome {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    code: Option<&'static str>,
}

impl NativeOutcome {
    fn success(result: Value) -> Self {
        Self {
            ok: true,
            result: Some(result),
            code: None,
        }
    }

    const fn failure(code: &'static str) -> Self {
        Self {
            ok: false,
            result: None,
            code: Some(code),
        }
    }
}

fn execute_boundary(
    input_json: &str,
    application_root: &str,
    database_path: &str,
) -> NativeOutcome {
    if validate_json_size(input_json).is_err()
        || validate_database_path(application_root).is_err()
        || validate_database_path(database_path).is_err()
    {
        return NativeOutcome::failure("invalid-request");
    }
    let command = match serde_json::from_str::<StorageCommand>(input_json) {
        Ok(command) => command,
        Err(_) => return NativeOutcome::failure("invalid-request"),
    };
    let (contract_version, request_id) = command.identity();
    if contract_version != CONTRACT_VERSION {
        return NativeOutcome::failure("unsupported-version");
    }
    if !valid_request_id(request_id) {
        return NativeOutcome::failure("invalid-request");
    }

    match execute(
        command,
        Path::new(application_root),
        Path::new(database_path),
    ) {
        Ok(result) => NativeOutcome::success(result),
        Err(error) => NativeOutcome::failure(error.code()),
    }
}

impl StorageCommand {
    fn identity(&self) -> (u16, &str) {
        match self {
            Self::CreateSaveBackup {
                contract_version,
                request_id,
            }
            | Self::ListSaveBackups {
                contract_version,
                request_id,
            }
            | Self::VerifySaveBackup {
                contract_version,
                request_id,
                ..
            }
            | Self::PreviewSaveRestore {
                contract_version,
                request_id,
                ..
            }
            | Self::RestoreLatestSaveBackup {
                contract_version,
                request_id,
            }
            | Self::ScanSaveRecovery {
                contract_version,
                request_id,
            } => (*contract_version, request_id),
        }
    }
}

fn execute(
    command: StorageCommand,
    application_root: &Path,
    database_path: &Path,
) -> Result<Value, BoundaryError> {
    let coordinator = StorageCoordinator::new(application_root, BACKUP_DIRECTORY)?;
    let target = coordinator.resolve_database_target(database_path)?;
    match command {
        StorageCommand::CreateSaveBackup { request_id, .. } => {
            ensure_clean(&coordinator, &target)?;
            let source = coordinator.open_database(&target)?;
            let created_at: String = source
                .connection()
                .query_row("SELECT strftime('%Y-%m-%dT%H:%M:%SZ', 'now')", [], |row| {
                    row.get(0)
                })
                .map_err(StorageError::Database)?;
            let backup = coordinator.create_backup(
                &source,
                &BackupOptions::new(created_at, RETENTION_LIMIT),
                SAVE_SCHEMA_SUPPORT,
                &SaveBackupVerifier,
                None,
            )?;
            Ok(result(
                &request_id,
                "save-backup-created",
                json!({
                    "backup": backup_summary(&backup.record),
                    "removedBackupIds": backup
                        .removed_by_retention
                        .iter()
                        .map(backup_id)
                        .collect::<Vec<_>>(),
                }),
            ))
        }
        StorageCommand::ListSaveBackups { request_id, .. } => {
            let catalog = coordinator.load_catalog()?;
            Ok(result(
                &request_id,
                "save-backups-listed",
                json!({
                    "backups": catalog.entries.iter().map(backup_summary).collect::<Vec<_>>(),
                }),
            ))
        }
        StorageCommand::VerifySaveBackup {
            request_id,
            backup_id: requested,
            ..
        } => {
            let record = find_record(&coordinator, &requested)?;
            coordinator
                .verify_backup(&record, SAVE_SCHEMA_SUPPORT, &SaveBackupVerifier)
                .map_err(BoundaryError::backup_verification)?;
            Ok(result(
                &request_id,
                "save-backup-verified",
                json!({ "backup": backup_summary(&record) }),
            ))
        }
        StorageCommand::PreviewSaveRestore {
            request_id,
            backup_id: requested,
            ..
        } => {
            let record = find_record(&coordinator, &requested)?;
            coordinator
                .verify_backup(&record, SAVE_SCHEMA_SUPPORT, &SaveBackupVerifier)
                .map_err(BoundaryError::backup_verification)?;
            let preview = coordinator.preview_restore_readonly(
                &record,
                &target,
                SAVE_SCHEMA_SUPPORT,
                &SaveBackupVerifier,
            )?;
            Ok(result(
                &request_id,
                "save-restore-previewed",
                json!({
                    "backup": backup_summary(&record),
                    "targetExists": preview.target_exists,
                    "alreadyRestored": preview.already_restored,
                }),
            ))
        }
        StorageCommand::RestoreLatestSaveBackup { request_id, .. } => {
            reject_future_primary(&target)?;
            let recovery =
                coordinator.select_newest_valid_backup(SAVE_SCHEMA_SUPPORT, &SaveBackupVerifier)?;
            let record = recovery.selected.ok_or(BoundaryError::BackupUnavailable)?;
            let restored = coordinator.restore_backup_atomically(
                &record,
                &target,
                SAVE_SCHEMA_SUPPORT,
                &SaveBackupVerifier,
            )?;
            Ok(result(
                &request_id,
                "latest-save-backup-restored",
                json!({
                    "backup": backup_summary(&record),
                    "alreadyRestored": restored.preview.already_restored,
                    "authoritativeDigest": restored.verified.authoritative_digest,
                }),
            ))
        }
        StorageCommand::ScanSaveRecovery { request_id, .. } => {
            scan_recovery(&coordinator, &target, &request_id)
        }
    }
}

fn reject_future_primary(target: &Path) -> Result<(), BoundaryError> {
    let Some(user_version) = sqlite_header_user_version(target)? else {
        return Ok(());
    };
    if user_version > SAVE_SCHEMA_SUPPORT.maximum_user_version {
        return Err(StorageError::FutureSchema {
            actual: user_version,
            maximum: SAVE_SCHEMA_SUPPORT.maximum_user_version,
        }
        .into());
    }
    Ok(())
}

fn sqlite_header_user_version(target: &Path) -> Result<Option<u32>, BoundaryError> {
    if !target.exists() {
        return Ok(None);
    }
    let mut header = [0_u8; SQLITE_HEADER_LENGTH];
    let io_error = |source| StorageError::Io {
        path: target.to_path_buf(),
        source,
    };
    let mut file = File::open(target).map_err(io_error)?;
    match file.read_exact(&mut header) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::UnexpectedEof => return Ok(None),
        Err(error) => return Err(io_error(error).into()),
    }
    if &header[..SQLITE_HEADER_MAGIC.len()] != SQLITE_HEADER_MAGIC {
        return Ok(None);
    }
    Ok(Some(u32::from_be_bytes(
        header[SQLITE_USER_VERSION_OFFSET..SQLITE_HEADER_LENGTH]
            .try_into()
            .expect("fixed SQLite header user-version range"),
    )))
}

fn scan_recovery(
    coordinator: &StorageCoordinator,
    target: &Path,
    request_id: &str,
) -> Result<Value, BoundaryError> {
    let backup_cleanup = coordinator.plan_backup_cleanup()?;
    let restore_cleanup = coordinator.plan_restore_cleanup(target)?;
    let cleanup_required = !backup_cleanup.is_empty() || !restore_cleanup.is_empty();

    let (primary_status, primary_authoritative_digest) = if !target.exists() {
        ("missing", None)
    } else {
        match verify_database_path(target, SAVE_SCHEMA_SUPPORT, &SaveBackupVerifier) {
            Ok(verified) => ("valid", Some(verified.authoritative_digest)),
            Err(error @ StorageError::FutureSchema { .. }) => return Err(error.into()),
            Err(_) => ("invalid", None),
        }
    };
    let recovery =
        coordinator.select_newest_valid_backup(SAVE_SCHEMA_SUPPORT, &SaveBackupVerifier)?;
    let restore_required = primary_status != "valid" && recovery.selected.is_some();
    let mut fields = json!({
        "primaryStatus": primary_status,
        "rejectedBackupIds": recovery
            .rejected
            .iter()
            .map(|rejection| backup_id(&rejection.record))
            .collect::<Vec<_>>(),
        "cleanupRequired": cleanup_required,
        "restoreRequired": restore_required,
    });
    let object = fields
        .as_object_mut()
        .expect("recovery scan fields are an object");
    if let Some(digest) = primary_authoritative_digest {
        object.insert("primaryAuthoritativeDigest".to_owned(), json!(digest));
    }
    if let Some(record) = recovery.selected.as_ref() {
        object.insert("fallbackBackup".to_owned(), backup_summary(record));
    }
    Ok(result(request_id, "save-recovery-scanned", fields))
}

fn ensure_clean(coordinator: &StorageCoordinator, target: &Path) -> Result<(), BoundaryError> {
    if !coordinator.plan_backup_cleanup()?.is_empty()
        || !coordinator.plan_restore_cleanup(target)?.is_empty()
    {
        return Err(BoundaryError::RecoveryRequired);
    }
    Ok(())
}

fn find_record(
    coordinator: &StorageCoordinator,
    requested: &str,
) -> Result<BackupRecord, BoundaryError> {
    let sequence = parse_backup_id(requested)?;
    coordinator
        .load_catalog()?
        .entries
        .into_iter()
        .find(|record| record.sequence == sequence)
        .ok_or(BoundaryError::BackupUnavailable)
}

fn parse_backup_id(value: &str) -> Result<u64, BoundaryError> {
    let sequence = value
        .parse::<u64>()
        .map_err(|_| BoundaryError::InvalidRequest)?;
    if sequence == 0 || sequence.to_string() != value {
        return Err(BoundaryError::InvalidRequest);
    }
    Ok(sequence)
}

fn backup_id(record: &BackupRecord) -> String {
    record.sequence.to_string()
}

fn backup_summary(record: &BackupRecord) -> Value {
    json!({
        "backupId": backup_id(record),
        "createdAt": record.created_at,
        "byteLength": record.byte_length.to_string(),
        "fileDigest": record.file_digest,
        "schemaVersion": record.user_version,
        "authoritativeDigest": record.authoritative_digest,
        "metadata": record.metadata,
    })
}

fn result(request_id: &str, kind: &str, fields: Value) -> Value {
    let mut object = fields.as_object().cloned().unwrap_or_default();
    object.insert("contractVersion".to_owned(), json!(CONTRACT_VERSION));
    object.insert("requestId".to_owned(), json!(request_id));
    object.insert("kind".to_owned(), json!(kind));
    Value::Object(object)
}

fn valid_request_id(value: &str) -> bool {
    let mut bytes = value.bytes();
    let Some(first) = bytes.next() else {
        return false;
    };
    value.len() <= MAX_REQUEST_ID_BYTES
        && (first.is_ascii_lowercase() || first.is_ascii_digit())
        && bytes.all(|byte| {
            byte.is_ascii_lowercase()
                || byte.is_ascii_digit()
                || matches!(byte, b'.' | b'_' | b':' | b'-')
        })
}

#[derive(Debug)]
enum BoundaryError {
    InvalidRequest,
    BackupInvalid,
    BackupUnavailable,
    RecoveryRequired,
    Storage(StorageError),
}

impl BoundaryError {
    fn backup_verification(error: StorageError) -> Self {
        match error {
            StorageError::FutureSchema { .. } => Self::Storage(error),
            _ => Self::BackupInvalid,
        }
    }

    const fn code(&self) -> &'static str {
        match self {
            Self::InvalidRequest => "invalid-request",
            Self::BackupInvalid => "backup-invalid",
            Self::BackupUnavailable => "backup-unavailable",
            Self::RecoveryRequired => "recovery-required",
            Self::Storage(StorageError::FutureSchema { .. }) => "future-schema",
            Self::Storage(
                StorageError::DatabaseAlreadyOpen(_) | StorageError::RestoreTargetOpen(_),
            ) => "save-open",
            Self::Storage(
                StorageError::RestoreTargetHasSidecar(_)
                | StorageError::RestoreSourceChanged
                | StorageError::RestoreTargetChanged
                | StorageError::RestoreRollbackFailed { .. }
                | StorageError::SourceDestinationAlias(_),
            ) => "restore-blocked",
            Self::Storage(
                StorageError::Serialization(_)
                | StorageError::IntegrityCheckFailed(_)
                | StorageError::SchemaTooOld { .. }
                | StorageError::InvalidUserVersion(_)
                | StorageError::VerificationCallback { .. }
                | StorageError::EmptyAuthoritativeDigest
                | StorageError::InvalidCatalog(_)
                | StorageError::InvalidTimestamp(_)
                | StorageError::CatalogEntryMismatch(_)
                | StorageError::InvalidBackupFileName(_),
            ) => "backup-invalid",
            Self::Storage(StorageError::InterruptedOperation(_)) => "recovery-required",
            Self::Storage(_) => "native-failure",
        }
    }
}

impl From<StorageError> for BoundaryError {
    fn from(error: StorageError) -> Self {
        Self::Storage(error)
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use serde_json::{Value, json};
    use sim_storage::{DatabaseLease, StorageCoordinator};
    use sim_world::{SAVE_SCHEMA_VERSION, SaveStore};

    use super::{BACKUP_DIRECTORY, NativeOutcome, execute_boundary, sqlite_header_user_version};

    fn invoke(directory: &tempfile::TempDir, database: &std::path::Path, command: Value) -> Value {
        serde_json::to_value(execute_boundary(
            &serde_json::to_string(&command).expect("command JSON"),
            directory.path().to_str().expect("root UTF-8"),
            database.to_str().expect("database UTF-8"),
        ))
        .expect("outcome JSON")
    }

    fn create_save(directory: &tempfile::TempDir) -> std::path::PathBuf {
        let database = directory.path().join("active.sqlite");
        let mut store = SaveStore::open(&database).expect("open save");
        store
            .create_generated_world(42, 2026)
            .expect("create authoritative save");
        drop(store);
        database
    }

    fn command(kind: &str, request_id: &str) -> Value {
        json!({
            "kind": kind,
            "contractVersion": 1,
            "requestId": request_id,
        })
    }

    fn command_with_backup(kind: &str, request_id: &str, backup_id: &str) -> Value {
        let mut value = command(kind, request_id);
        value
            .as_object_mut()
            .expect("command object")
            .insert("backupId".to_owned(), json!(backup_id));
        value
    }

    #[test]
    fn malformed_and_path_traversal_requests_return_safe_codes() {
        let directory = tempfile::tempdir().expect("temporary root");
        let malformed = execute_boundary("{}", "/tmp", "/tmp/save.sqlite");
        assert!(matches!(
            malformed,
            NativeOutcome {
                ok: false,
                code: Some("invalid-request"),
                ..
            }
        ));

        let traversal = execute_boundary(
            r#"{"kind":"list-save-backups","contractVersion":1,"requestId":"request-1"}"#,
            directory.path().to_str().expect("root UTF-8"),
            "../outside.sqlite",
        );
        assert!(matches!(
            traversal,
            NativeOutcome {
                ok: false,
                code: Some("native-failure"),
                ..
            }
        ));

        for invalid_request_id in ["UPPER", "has/slash", "has space", "_leading"] {
            let invalid_id = execute_boundary(
                &serde_json::to_string(&command("list-save-backups", invalid_request_id))
                    .expect("invalid request-id command"),
                directory.path().to_str().expect("root UTF-8"),
                directory
                    .path()
                    .join("save.sqlite")
                    .to_str()
                    .expect("database UTF-8"),
            );
            assert!(
                matches!(
                    invalid_id,
                    NativeOutcome {
                        ok: false,
                        code: Some("invalid-request"),
                        ..
                    }
                ),
                "native boundary accepted request ID rejected by boundaryIdSchema: {invalid_request_id}"
            );
        }
    }

    #[test]
    fn sqlite_header_version_probe_is_side_effect_free_and_malformed_safe() {
        let directory = tempfile::tempdir().expect("temporary root");
        let database = create_save(&directory);
        assert_eq!(
            sqlite_header_user_version(&database).expect("current header"),
            Some(SAVE_SCHEMA_VERSION)
        );

        let truncated = directory.path().join("truncated.sqlite");
        fs::write(&truncated, b"SQLite").expect("truncated header");
        assert_eq!(
            sqlite_header_user_version(&truncated).expect("truncated header result"),
            None
        );
        let malformed = directory.path().join("malformed.sqlite");
        fs::write(&malformed, [0_u8; 64]).expect("malformed header");
        assert_eq!(
            sqlite_header_user_version(&malformed).expect("malformed header result"),
            None
        );

        let connection = rusqlite::Connection::open(&database).expect("future header fixture");
        connection
            .pragma_update(None, "user_version", SAVE_SCHEMA_VERSION + 1)
            .expect("set future header");
        connection.close().expect("close future header fixture");
        assert_eq!(
            sqlite_header_user_version(&database).expect("future header"),
            Some(SAVE_SCHEMA_VERSION + 1)
        );
    }

    #[test]
    fn future_schema_only_in_live_wal_is_blocked_by_sidecar_guard() {
        let directory = tempfile::tempdir().expect("temporary root");
        let database = create_save(&directory);
        let created = invoke(
            &directory,
            &database,
            command("create-save-backup", "backup-create-for-wal-future"),
        );
        assert_eq!(created["ok"], true);

        let connection = rusqlite::Connection::open(&database).expect("open WAL future fixture");
        connection
            .pragma_update(None, "wal_autocheckpoint", 0)
            .expect("disable checkpoint");
        connection
            .pragma_update(None, "user_version", SAVE_SCHEMA_VERSION + 1)
            .expect("write future version to WAL");
        assert_eq!(
            sqlite_header_user_version(&database).expect("base header remains current"),
            Some(SAVE_SCHEMA_VERSION)
        );
        assert!(
            std::path::PathBuf::from(format!("{}-wal", database.display())).exists(),
            "fixture must retain the future version in a live WAL"
        );
        let backup_id = created["result"]["backup"]["backupId"]
            .as_str()
            .expect("future-WAL backup ID");
        let preview = invoke(
            &directory,
            &database,
            command_with_backup(
                "preview-save-restore",
                "preview-blocked-by-future-wal",
                backup_id,
            ),
        );
        assert_eq!(preview, json!({"ok": false, "code": "future-schema"}));

        let blocked = invoke(
            &directory,
            &database,
            command(
                "restore-latest-save-backup",
                "restore-blocked-by-future-wal",
            ),
        );
        assert_eq!(blocked, json!({"ok": false, "code": "restore-blocked"}));
        connection.close().expect("close WAL future fixture");
    }

    #[test]
    fn readonly_preview_and_confirmed_restore_support_quiescent_wal_pair() {
        let directory = tempfile::tempdir().expect("temporary root");
        let database = create_save(&directory);
        let created = invoke(
            &directory,
            &database,
            command("create-save-backup", "backup-create-quiescent"),
        );
        assert_eq!(created["ok"], true);
        let backup_id = created["result"]["backup"]["backupId"]
            .as_str()
            .expect("quiescent backup ID");
        let wal = std::path::PathBuf::from(format!("{}-wal", database.display()));
        let shm = std::path::PathBuf::from(format!("{}-shm", database.display()));
        fs::write(&wal, []).expect("create zero WAL fixture");
        fs::write(&shm, vec![0_u8; 32 * 1024]).expect("create SHM fixture");
        let database_before = fs::read(&database).expect("read database before preview");
        let shm_before = fs::read(&shm).expect("read SHM before preview");

        let preview = invoke(
            &directory,
            &database,
            command_with_backup(
                "preview-save-restore",
                "preview-quiescent-backup",
                backup_id,
            ),
        );
        assert_eq!(preview["ok"], true);
        assert_eq!(preview["result"]["targetExists"], true);
        assert_eq!(preview["result"]["alreadyRestored"], true);
        assert_eq!(
            fs::read(&database).expect("read database after preview"),
            database_before
        );
        assert_eq!(
            fs::read(&wal).expect("read WAL after preview"),
            Vec::<u8>::new()
        );
        assert_eq!(fs::read(&shm).expect("read SHM after preview"), shm_before);

        let restored = invoke(
            &directory,
            &database,
            command("restore-latest-save-backup", "restore-quiescent-backup"),
        );
        assert_eq!(restored["ok"], true);
        assert!(!wal.exists());
        assert!(!shm.exists());
    }

    #[test]
    fn backup_restore_and_corrupt_primary_recovery_are_safe_and_exact() {
        let directory = tempfile::tempdir().expect("temporary root");
        let database = create_save(&directory);
        let original = SaveStore::open(&database)
            .expect("reopen original")
            .load_authoritative_save_snapshot()
            .expect("authoritative save")
            .authoritative_digest;

        let created = invoke(
            &directory,
            &database,
            command("create-save-backup", "backup-create-1"),
        );
        assert_eq!(created["ok"], true);
        assert_eq!(
            created["result"]["backup"]["schemaVersion"],
            SAVE_SCHEMA_VERSION
        );
        let backup_digest = created["result"]["backup"]["authoritativeDigest"]
            .as_str()
            .expect("v7 backup digest")
            .to_owned();
        assert_eq!(backup_digest.len(), 64);
        assert!(
            created["result"]["backup"]["byteLength"]
                .as_str()
                .expect("decimal byte length")
                .parse::<u64>()
                .expect("byte length")
                > 0
        );

        let pending = directory
            .path()
            .join("backups/.startup-interrupted.sqlite.backup.pending");
        fs::write(&pending, b"interrupted backup").expect("pending startup artifact");
        let interrupted_scan = invoke(
            &directory,
            &database,
            command("scan-save-recovery", "interrupted-scan-1"),
        );
        assert_eq!(interrupted_scan["ok"], true);
        assert_eq!(interrupted_scan["result"]["cleanupRequired"], true);
        assert_eq!(
            invoke(
                &directory,
                &database,
                command("restore-latest-save-backup", "interrupted-restore-1"),
            ),
            json!({"ok": false, "code": "recovery-required"})
        );
        fs::remove_file(&pending).expect("clear startup artifact");
        drop(SaveStore::open(&database).expect("reopen after startup scan"));

        fs::write(&database, b"corrupt primary").expect("corrupt primary");
        let scan = invoke(
            &directory,
            &database,
            command("scan-save-recovery", "recovery-scan-1"),
        );
        assert_eq!(scan["ok"], true);
        assert_eq!(scan["result"]["primaryStatus"], "invalid");
        assert_eq!(
            scan["result"]["fallbackBackup"]["authoritativeDigest"],
            backup_digest
        );
        assert_eq!(scan["result"]["restoreRequired"], true);

        let restored = invoke(
            &directory,
            &database,
            command("restore-latest-save-backup", "restore-latest-1"),
        );
        assert_eq!(restored["ok"], true);
        assert_eq!(restored["result"]["authoritativeDigest"], backup_digest);
        assert_eq!(
            SaveStore::open(&database)
                .expect("reopen restored")
                .load_authoritative_save_snapshot()
                .expect("restored authoritative save")
                .authoritative_digest,
            original
        );
    }

    #[test]
    fn live_native_lease_blocks_restore_and_future_primary_is_not_downgraded() {
        let directory = tempfile::tempdir().expect("temporary root");
        let database = create_save(&directory);
        let created = invoke(
            &directory,
            &database,
            command("create-save-backup", "backup-create-2"),
        );
        assert_eq!(created["ok"], true);

        let lease = DatabaseLease::acquire_authorized(&database).expect("logical live lease");
        let blocked = invoke(
            &directory,
            &database,
            command("restore-latest-save-backup", "restore-blocked-1"),
        );
        assert_eq!(blocked, json!({"ok": false, "code": "save-open"}));
        drop(lease);

        let connection = rusqlite::Connection::open(&database).expect("future-schema fixture");
        connection
            .pragma_update(None, "user_version", SAVE_SCHEMA_VERSION + 1)
            .expect("set future schema");
        connection.close().expect("close fixture");
        let future_bytes = fs::read(&database).expect("read future-schema primary");
        let preview = invoke(
            &directory,
            &database,
            command_with_backup(
                "preview-save-restore",
                "future-preview-1",
                created["result"]["backup"]["backupId"]
                    .as_str()
                    .expect("backup id"),
            ),
        );
        assert_eq!(preview, json!({"ok": false, "code": "future-schema"}));
        let restore = invoke(
            &directory,
            &database,
            command("restore-latest-save-backup", "future-restore-1"),
        );
        assert_eq!(restore, json!({"ok": false, "code": "future-schema"}));
        assert_eq!(
            fs::read(&database).expect("reread future-schema primary"),
            future_bytes,
            "preview and restore must not rewrite a future-schema primary"
        );
        let scan = invoke(
            &directory,
            &database,
            command("scan-save-recovery", "future-scan-1"),
        );
        assert_eq!(scan, json!({"ok": false, "code": "future-schema"}));
    }

    #[test]
    fn live_native_lease_allows_listing_but_blocks_scan_and_backup_without_mutation() {
        let directory = tempfile::tempdir().expect("temporary root");
        let database = create_save(&directory);
        let database_before = fs::read(&database).expect("read database before live lease");
        let backups = directory.path().join(BACKUP_DIRECTORY);
        let lease = DatabaseLease::acquire_authorized(&database).expect("logical live lease");

        let listed = invoke(
            &directory,
            &database,
            command("list-save-backups", "list-with-live-lease"),
        );
        assert_eq!(listed["ok"], true);
        assert_eq!(listed["result"]["backups"], json!([]));
        assert_eq!(
            invoke(
                &directory,
                &database,
                command("scan-save-recovery", "scan-with-live-lease"),
            ),
            json!({"ok": false, "code": "save-open"})
        );
        assert_eq!(
            invoke(
                &directory,
                &database,
                command("create-save-backup", "create-with-live-lease"),
            ),
            json!({"ok": false, "code": "save-open"})
        );
        assert_eq!(
            fs::read(&database).expect("reread database while blocked"),
            database_before
        );
        assert!(
            fs::read_dir(&backups)
                .expect("read empty backup directory")
                .next()
                .is_none(),
            "blocked scan and Create must not write backup artifacts"
        );

        drop(lease);
        let scanned = invoke(
            &directory,
            &database,
            command("scan-save-recovery", "scan-after-live-lease"),
        );
        assert_eq!(scanned["ok"], true);
        assert_eq!(scanned["result"]["primaryStatus"], "valid");
        let created = invoke(
            &directory,
            &database,
            command("create-save-backup", "create-after-live-lease"),
        );
        assert_eq!(created["ok"], true);
        assert_eq!(created["result"]["backup"]["backupId"], "1");
    }

    #[test]
    fn truncated_managed_backup_maps_to_backup_invalid_without_detail() {
        let directory = tempfile::tempdir().expect("temporary root");
        let database = create_save(&directory);
        let created = invoke(
            &directory,
            &database,
            command("create-save-backup", "backup-create-corrupt"),
        );
        let backup_id = created["result"]["backup"]["backupId"]
            .as_str()
            .expect("backup id");
        let coordinator =
            StorageCoordinator::new(directory.path(), "backups").expect("coordinator");
        let record = coordinator
            .load_catalog()
            .expect("catalog")
            .entries
            .into_iter()
            .find(|record| record.sequence.to_string() == backup_id)
            .expect("created record");
        fs::write(
            coordinator.backup_directory().join(record.file_name),
            b"corrupt",
        )
        .expect("truncate backup");

        let verified = invoke(
            &directory,
            &database,
            command_with_backup("verify-save-backup", "verify-corrupt-1", backup_id),
        );
        assert_eq!(verified, json!({"ok": false, "code": "backup-invalid"}));
    }

    #[test]
    fn corrupt_newest_falls_back_while_primary_is_valid_and_changed() {
        let directory = tempfile::tempdir().expect("temporary root");
        let database = create_save(&directory);
        let base = invoke(
            &directory,
            &database,
            command("create-save-backup", "backup-create-base-valid"),
        );
        assert_eq!(base["ok"], true);

        let connection = rusqlite::Connection::open(&database).expect("open primary mutation");
        connection
            .execute(
                "UPDATE save_metadata SET updated_at = '2030-01-01 00:00:00' WHERE singleton = 1",
                [],
            )
            .expect("mutate valid primary bytes");
        connection.close().expect("close primary mutation");
        let newest = invoke(
            &directory,
            &database,
            command("create-save-backup", "backup-create-newest-valid"),
        );
        assert_eq!(newest["ok"], true);

        let coordinator =
            StorageCoordinator::new(directory.path(), "backups").expect("coordinator");
        let newest_record = coordinator
            .load_catalog()
            .expect("catalog")
            .entries
            .into_iter()
            .find(|record| {
                record.sequence.to_string()
                    == newest["result"]["backup"]["backupId"]
                        .as_str()
                        .expect("newest backup ID")
            })
            .expect("newest record");
        fs::write(
            coordinator.backup_directory().join(newest_record.file_name),
            b"corrupt",
        )
        .expect("corrupt newest");

        let preview = invoke(
            &directory,
            &database,
            command_with_backup(
                "preview-save-restore",
                "backup-preview-base-valid",
                base["result"]["backup"]["backupId"]
                    .as_str()
                    .expect("base backup ID"),
            ),
        );
        assert_eq!(
            preview["ok"], true,
            "valid primary preview failed: {preview}"
        );
        let restored = invoke(
            &directory,
            &database,
            command("restore-latest-save-backup", "backup-restore-base-valid"),
        );
        assert_eq!(
            restored["ok"], true,
            "valid changed primary fallback failed: {restored}"
        );
        assert_eq!(
            restored["result"]["backup"]["backupId"],
            base["result"]["backup"]["backupId"]
        );
    }

    #[test]
    fn corrupt_catalog_maps_to_backup_invalid_without_detail() {
        let directory = tempfile::tempdir().expect("temporary root");
        let database = create_save(&directory);
        let created = invoke(
            &directory,
            &database,
            command("create-save-backup", "backup-create-for-catalog"),
        );
        assert_eq!(created["ok"], true);
        fs::write(
            directory.path().join("backups/backup-catalog.json"),
            b"{\"format_version\":1,\"entries\":[",
        )
        .expect("truncate catalog");

        let listed = invoke(
            &directory,
            &database,
            command("list-save-backups", "list-corrupt-catalog"),
        );
        assert_eq!(listed, json!({"ok": false, "code": "backup-invalid"}));
    }
}
