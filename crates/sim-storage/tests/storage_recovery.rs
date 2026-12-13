use std::fs::{self, OpenOptions};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};

use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};
use sim_storage::{
    BackupCatalog, BackupOptions, BackupRecord, BackupVerifier, CATALOG_FILE_NAME, CleanupAction,
    SchemaSupport, StorageCoordinator, StorageError, verify_database_path,
};
use tempfile::TempDir;

const SUPPORT: SchemaSupport = SchemaSupport {
    minimum_user_version: 1,
    maximum_user_version: 3,
};

struct TestVerifier;

impl BackupVerifier for TestVerifier {
    fn verify_schema(
        &self,
        connection: &Connection,
        user_version: u32,
    ) -> std::result::Result<(), String> {
        if user_version != 1 {
            return Err(format!("expected fixture schema 1, got {user_version}"));
        }
        let required_tables = ["save_metadata", "world_state"];
        for table in required_tables {
            let found = connection
                .query_row(
                    "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?1",
                    [table],
                    |_| Ok(()),
                )
                .optional()
                .map_err(|error| error.to_string())?
                .is_some();
            if !found {
                return Err(format!("missing {table}"));
            }
        }
        Ok(())
    }

    fn verify_metadata(&self, connection: &Connection) -> std::result::Result<Value, String> {
        connection
            .query_row(
                "SELECT save_name, simulation_version FROM save_metadata WHERE singleton = 1",
                [],
                |row| {
                    Ok(json!({
                        "save_name": row.get::<_, String>(0)?,
                        "simulation_version": row.get::<_, String>(1)?,
                    }))
                },
            )
            .map_err(|error| error.to_string())
    }

    fn verify_authoritative_digest(
        &self,
        connection: &Connection,
        _metadata: &Value,
    ) -> std::result::Result<String, String> {
        authoritative_digest(connection).map_err(|error| error.to_string())
    }
}

struct FailThirdVerification {
    verification_count: AtomicUsize,
}

impl FailThirdVerification {
    fn new() -> Self {
        Self {
            verification_count: AtomicUsize::new(0),
        }
    }
}

impl BackupVerifier for FailThirdVerification {
    fn verify_schema(
        &self,
        connection: &Connection,
        user_version: u32,
    ) -> std::result::Result<(), String> {
        let count = self.verification_count.fetch_add(1, Ordering::SeqCst) + 1;
        if count == 3 {
            return Err("injected post-promotion verification failure".to_owned());
        }
        TestVerifier.verify_schema(connection, user_version)
    }

    fn verify_metadata(&self, connection: &Connection) -> std::result::Result<Value, String> {
        TestVerifier.verify_metadata(connection)
    }

    fn verify_authoritative_digest(
        &self,
        connection: &Connection,
        metadata: &Value,
    ) -> std::result::Result<String, String> {
        TestVerifier.verify_authoritative_digest(connection, metadata)
    }
}

fn fixture() -> (TempDir, StorageCoordinator) {
    let temporary = tempfile::tempdir().expect("temporary app root");
    let coordinator =
        StorageCoordinator::new(temporary.path(), "backups").expect("storage coordinator");
    (temporary, coordinator)
}

fn create_wal_save(
    coordinator: &StorageCoordinator,
    relative_path: &str,
    rows: usize,
) -> sim_storage::ManagedConnection {
    let save = coordinator
        .open_database(relative_path)
        .expect("open managed save");
    save.connection()
        .execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA wal_autocheckpoint = 0;
            PRAGMA user_version = 1;
            CREATE TABLE save_metadata (
                singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
                save_name TEXT NOT NULL,
                simulation_version TEXT NOT NULL
            );
            CREATE TABLE world_state (
                key INTEGER PRIMARY KEY,
                payload TEXT NOT NULL
            );
            INSERT INTO save_metadata(singleton, save_name, simulation_version)
            VALUES (1, 'Test Dynasty', 'test-sim-1');
            ",
        )
        .expect("create WAL schema");
    {
        let transaction = save
            .connection()
            .unchecked_transaction()
            .expect("write transaction");
        for key in 0..rows {
            transaction
                .execute(
                    "INSERT INTO world_state(key, payload) VALUES (?1, ?2)",
                    params![
                        i64::try_from(key).expect("fixture key fits"),
                        format!("row-{key:05}-{}", "x".repeat(160))
                    ],
                )
                .expect("insert fixture row");
        }
        transaction.commit().expect("commit WAL writes");
    }
    save
}

fn authoritative_digest(connection: &Connection) -> rusqlite::Result<String> {
    let mut statement = connection.prepare("SELECT key, payload FROM world_state ORDER BY key")?;
    let rows = statement.query_map([], |row| {
        Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
    })?;
    let mut hasher = blake3::Hasher::new();
    for row in rows {
        let (key, payload) = row?;
        hasher.update(&key.to_le_bytes());
        hasher.update(&(payload.len() as u64).to_le_bytes());
        hasher.update(payload.as_bytes());
    }
    Ok(hasher.finalize().to_hex().to_string())
}

fn timestamp(index: usize) -> String {
    format!("2026-07-29T12:00:{index:02}Z")
}

fn backup(
    coordinator: &StorageCoordinator,
    save: &sim_storage::ManagedConnection,
    index: usize,
    retention: usize,
) -> sim_storage::BackupResult {
    coordinator
        .create_backup(
            save,
            &BackupOptions::new(timestamp(index), retention),
            SUPPORT,
            &TestVerifier,
            None,
        )
        .expect("create verified backup")
}

fn record_path(coordinator: &StorageCoordinator, record: &BackupRecord) -> PathBuf {
    coordinator.backup_directory().join(&record.file_name)
}

fn create_closed_save(path: &Path, payload: &str) {
    let connection = Connection::open(path).expect("open closed-save fixture");
    connection
        .execute_batch(
            "
            PRAGMA user_version = 1;
            CREATE TABLE save_metadata (
                singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
                save_name TEXT NOT NULL,
                simulation_version TEXT NOT NULL
            );
            CREATE TABLE world_state (
                key INTEGER PRIMARY KEY,
                payload TEXT NOT NULL
            );
            INSERT INTO save_metadata(singleton, save_name, simulation_version)
            VALUES (1, 'Restore Target', 'test-sim-1');
            ",
        )
        .expect("create restore target");
    connection
        .execute(
            "INSERT INTO world_state(key, payload) VALUES (1, ?1)",
            [payload],
        )
        .expect("insert restore target");
    connection.close().expect("close restore target");
}

#[test]
fn online_backup_captures_real_uncheckpointed_wal_and_reopens_exact_data() {
    let (temporary, coordinator) = fixture();
    let save = create_wal_save(&coordinator, "active.sqlite", 2_000);
    let wal_path = PathBuf::from(format!("{}-wal", save.path().display()));
    assert!(wal_path.exists(), "fixture must have a live WAL sidecar");

    let source_digest = authoritative_digest(save.connection()).expect("source digest");
    let mut progress = Vec::new();
    let result = coordinator
        .create_backup(
            &save,
            &BackupOptions {
                pages_per_step: 3,
                ..BackupOptions::new(timestamp(1), 5)
            },
            SUPPORT,
            &TestVerifier,
            Some(&mut |update| progress.push(update)),
        )
        .expect("online backup");

    assert!(!progress.is_empty());
    assert_eq!(
        result.record.authoritative_digest, source_digest,
        "online backup must include committed WAL pages"
    );
    assert!(
        !record_path(&coordinator, &result.record)
            .with_extension("sqlite-wal")
            .exists()
    );

    drop(save);
    let verified = verify_database_path(
        &record_path(&coordinator, &result.record),
        SUPPORT,
        &TestVerifier,
    )
    .expect("reopen closed backup");
    assert_eq!(verified.authoritative_digest, source_digest);

    let restore = coordinator
        .preview_restore(&result.record, "restored.sqlite", SUPPORT, &TestVerifier)
        .expect("restore preview");
    coordinator
        .execute_restore(&restore, SUPPORT, &TestVerifier)
        .expect("restore");
    let reopened = Connection::open(temporary.path().join("restored.sqlite"))
        .expect("reopen restored database");
    let row_count: i64 = reopened
        .query_row("SELECT COUNT(*) FROM world_state", [], |row| row.get(0))
        .expect("restored row count");
    assert_eq!(row_count, 2_000);
    assert_eq!(
        authoritative_digest(&reopened).expect("restored digest"),
        source_digest
    );
}

#[test]
fn readonly_restore_preview_compares_authority_through_live_wal_without_mutation() {
    let (_temporary, coordinator) = fixture();
    let save = create_wal_save(&coordinator, "active.sqlite", 32);
    let backup = backup(&coordinator, &save, 1, 5);
    let wal = PathBuf::from(format!("{}-wal", save.path().display()));
    let shm = PathBuf::from(format!("{}-shm", save.path().display()));
    let database_before = fs::read(save.path()).expect("read active database before preview");
    let wal_before = fs::read(&wal).expect("read live WAL before preview");
    let shm_before = fs::read(&shm).expect("read live SHM before preview");
    assert!(
        !wal_before.is_empty(),
        "fixture must retain committed WAL frames"
    );

    let preview = coordinator
        .preview_restore_readonly(&backup.record, save.path(), SUPPORT, &TestVerifier)
        .expect("read-only preview through live WAL");

    assert!(preview.target_exists);
    assert!(
        preview.already_restored,
        "semantic authority must match despite normalized backup file bytes"
    );
    assert_eq!(
        fs::read(save.path()).expect("read active database after preview"),
        database_before
    );
    assert_eq!(fs::read(&wal).expect("read WAL after preview"), wal_before);
    assert_eq!(fs::read(&shm).expect("read SHM after preview"), shm_before);
}

#[test]
fn readonly_restore_preview_fails_closed_on_future_schema_in_live_wal() {
    let (_temporary, coordinator) = fixture();
    let save = create_wal_save(&coordinator, "active.sqlite", 4);
    let backup = backup(&coordinator, &save, 1, 5);
    save.connection()
        .pragma_update(None, "user_version", SUPPORT.maximum_user_version + 1)
        .expect("write future schema version to WAL");
    let wal = PathBuf::from(format!("{}-wal", save.path().display()));
    assert!(
        fs::metadata(&wal).expect("future WAL metadata").len() > 0,
        "future version must remain in a live WAL"
    );

    let error = coordinator
        .preview_restore_readonly(&backup.record, save.path(), SUPPORT, &TestVerifier)
        .expect_err("future schema in WAL must fail closed");
    assert!(matches!(error, StorageError::FutureSchema { .. }));
}

#[test]
fn atomic_restore_cleans_only_quiescent_zero_wal_pair() {
    let (temporary, coordinator) = fixture();
    let source = create_wal_save(&coordinator, "source.sqlite", 8);
    let backup = backup(&coordinator, &source, 1, 5);
    let expected_authority = backup.record.authoritative_digest.clone();
    drop(source);

    let target = temporary.path().join("target.sqlite");
    create_closed_save(&target, "replace me");
    let wal = PathBuf::from(format!("{}-wal", target.display()));
    let shm = PathBuf::from(format!("{}-shm", target.display()));
    fs::write(&wal, []).expect("write quiescent zero WAL");
    fs::write(&shm, vec![0_u8; 32 * 1024]).expect("write quiescent SHM");

    let restored = coordinator
        .restore_backup_atomically(&backup.record, &target, SUPPORT, &TestVerifier)
        .expect("atomic restore with quiescent sidecars");

    assert_eq!(restored.verified.authoritative_digest, expected_authority);
    assert!(!wal.exists(), "confirmed restore removes the zero WAL");
    assert!(!shm.exists(), "confirmed restore removes the paired SHM");
}

#[test]
fn atomic_restore_rejects_nonempty_wal_without_touching_target() {
    let (temporary, coordinator) = fixture();
    let source = create_wal_save(&coordinator, "source.sqlite", 8);
    let backup = backup(&coordinator, &source, 1, 5);
    drop(source);

    let target = temporary.path().join("target.sqlite");
    create_closed_save(&target, "must survive blocked restore");
    let database_before = fs::read(&target).expect("read target before blocked restore");
    let wal = PathBuf::from(format!("{}-wal", target.display()));
    let shm = PathBuf::from(format!("{}-shm", target.display()));
    fs::write(&wal, b"live-wal-frames").expect("write nonempty WAL sentinel");
    fs::write(&shm, vec![0_u8; 32 * 1024]).expect("write SHM sentinel");

    let error = coordinator
        .restore_backup_atomically(&backup.record, &target, SUPPORT, &TestVerifier)
        .expect_err("nonempty WAL must block restore");

    assert!(matches!(error, StorageError::RestoreTargetHasSidecar(_)));
    assert_eq!(
        fs::read(&target).expect("read target after blocked restore"),
        database_before
    );
    assert_eq!(
        fs::read(&wal).expect("read WAL after block"),
        b"live-wal-frames"
    );
    assert!(shm.exists());
}

#[test]
fn interrupted_backup_is_detected_and_requires_explicit_idempotent_cleanup() {
    let (_temporary, coordinator) = fixture();
    let save = create_wal_save(&coordinator, "active.sqlite", 4);
    let pending = coordinator
        .backup_directory()
        .join(".backup-interrupted-00000000000000000001.sqlite.backup.pending");
    fs::write(&pending, b"partial sqlite bytes").expect("write interrupted fixture");

    let plan = coordinator
        .plan_backup_cleanup()
        .expect("cleanup detection");
    assert_eq!(
        plan.actions(),
        &[CleanupAction::RemoveTemporary {
            path: pending.clone()
        }]
    );
    let error = coordinator
        .create_backup(
            &save,
            &BackupOptions::new(timestamp(1), 2),
            SUPPORT,
            &TestVerifier,
            None,
        )
        .expect_err("backup must refuse pending state");
    assert!(matches!(error, StorageError::InterruptedOperation(_)));

    coordinator.execute_cleanup(&plan).expect("cleanup");
    coordinator
        .execute_cleanup(&plan)
        .expect("cleanup replay is idempotent");
    assert!(!pending.exists());
    backup(&coordinator, &save, 1, 2);
}

#[test]
fn interrupted_catalog_promotion_recovers_a_fully_promoted_backup() {
    let (_temporary, coordinator) = fixture();
    let save = create_wal_save(&coordinator, "active.sqlite", 4);
    let result = backup(&coordinator, &save, 1, 2);
    let catalog = coordinator.backup_directory().join(CATALOG_FILE_NAME);
    let pending_catalog = coordinator
        .backup_directory()
        .join(".backup-catalog.json.pending");
    fs::rename(&catalog, &pending_catalog).expect("simulate catalog promotion interruption");

    let plan = coordinator
        .plan_backup_cleanup()
        .expect("catalog recovery plan");
    assert_eq!(
        plan.actions(),
        &[CleanupAction::PromoteCatalog {
            pending: pending_catalog.clone(),
            target: catalog.clone(),
        }]
    );
    coordinator
        .execute_cleanup(&plan)
        .expect("promote staged catalog");
    assert_eq!(
        coordinator.load_catalog().expect("recovered catalog"),
        result.catalog
    );
    assert!(record_path(&coordinator, &result.record).exists());
}

#[test]
fn recovery_skips_truncated_newest_backup_and_selects_previous_valid_one() {
    let (_temporary, coordinator) = fixture();
    let save = create_wal_save(&coordinator, "active.sqlite", 5);
    let first = backup(&coordinator, &save, 1, 5);
    save.connection()
        .execute(
            "INSERT INTO world_state(key, payload) VALUES (99, 'newer')",
            [],
        )
        .expect("mutate save");
    let second = backup(&coordinator, &save, 2, 5);
    OpenOptions::new()
        .write(true)
        .open(record_path(&coordinator, &second.record))
        .expect("open newest backup")
        .set_len(128)
        .expect("truncate newest backup");

    let recovery = coordinator
        .select_newest_valid_backup(SUPPORT, &TestVerifier)
        .expect("recovery selection");
    assert_eq!(recovery.selected, Some(first.record));
    assert_eq!(recovery.rejected.len(), 1);
    assert_eq!(recovery.rejected[0].record.sequence, second.record.sequence);
}

#[test]
fn recovery_rejects_a_structurally_valid_future_schema_without_downgrade() {
    let (_temporary, coordinator) = fixture();
    let save = create_wal_save(&coordinator, "active.sqlite", 3);
    let result = backup(&coordinator, &save, 1, 5);
    let path = record_path(&coordinator, &result.record);
    let connection = Connection::open(&path).expect("open backup for future-schema fixture");
    connection
        .pragma_update(None, "user_version", 99)
        .expect("set future user_version");
    connection.close().expect("close future-schema fixture");

    let recovery = coordinator
        .select_newest_valid_backup(SUPPORT, &TestVerifier)
        .expect("future-schema recovery result");
    assert!(recovery.selected.is_none());
    assert_eq!(recovery.rejected.len(), 1);
    assert!(recovery.rejected[0].reason.contains("newer than supported"));
}

#[test]
fn retention_keeps_newest_sequences_and_catalog_matches_disk() {
    let (_temporary, coordinator) = fixture();
    let save = create_wal_save(&coordinator, "active.sqlite", 2);
    let first = backup(&coordinator, &save, 1, 2);
    let second = backup(&coordinator, &save, 2, 2);
    let third = backup(&coordinator, &save, 3, 2);

    assert!(!record_path(&coordinator, &first.record).exists());
    assert!(record_path(&coordinator, &second.record).exists());
    assert!(record_path(&coordinator, &third.record).exists());
    assert_eq!(
        third
            .catalog
            .entries
            .iter()
            .map(|record| record.sequence)
            .collect::<Vec<_>>(),
        vec![second.record.sequence, third.record.sequence]
    );
    assert_eq!(
        coordinator.load_catalog().expect("reload catalog"),
        third.catalog
    );
    assert_eq!(third.removed_by_retention, vec![first.record]);
}

#[test]
fn catalog_manifest_bytes_are_deterministic_and_strictly_ordered() {
    let catalog = BackupCatalog {
        format_version: 1,
        entries: vec![BackupRecord {
            sequence: 7,
            created_at: "2026-07-29T12:00:07Z".to_owned(),
            file_name: "backup-20260729T120007Z-00000000000000000007.sqlite".to_owned(),
            byte_length: 4096,
            file_digest: "file-digest".to_owned(),
            user_version: 1,
            metadata: json!({"simulation_version": "v1", "save_name": "Example"}),
            authoritative_digest: "save-digest".to_owned(),
        }],
    };
    let first = catalog
        .to_deterministic_json()
        .expect("serialize deterministic catalog");
    let second = catalog
        .to_deterministic_json()
        .expect("serialize deterministic catalog again");
    assert_eq!(first, second);
    assert_eq!(
        String::from_utf8(first).expect("catalog UTF-8"),
        concat!(
            "{\n",
            "  \"format_version\": 1,\n",
            "  \"entries\": [\n",
            "    {\n",
            "      \"sequence\": 7,\n",
            "      \"created_at\": \"2026-07-29T12:00:07Z\",\n",
            "      \"file_name\": \"backup-20260729T120007Z-00000000000000000007.sqlite\",\n",
            "      \"byte_length\": 4096,\n",
            "      \"file_digest\": \"file-digest\",\n",
            "      \"user_version\": 1,\n",
            "      \"metadata\": {\n",
            "        \"save_name\": \"Example\",\n",
            "        \"simulation_version\": \"v1\"\n",
            "      },\n",
            "      \"authoritative_digest\": \"save-digest\"\n",
            "    }\n",
            "  ]\n",
            "}\n"
        )
    );
}

#[test]
fn catalog_timestamp_grammar_matches_the_public_boundary_shape() {
    let record = BackupRecord {
        sequence: 1,
        created_at: "2026-07-29T12:00:07Z".to_owned(),
        file_name: "backup-20260729T120007Z-00000000000000000001.sqlite".to_owned(),
        byte_length: 4096,
        file_digest: "file-digest".to_owned(),
        user_version: 1,
        metadata: json!({}),
        authoritative_digest: "save-digest".to_owned(),
    };
    for valid in [
        "2026-07-29T12:00:07Z",
        "2026-07-29T12:00:07.123Z",
        "2026-07-29T12:00:07+05:30",
        "2026-07-29T12:00:07.123-04:00",
    ] {
        let mut candidate = record.clone();
        candidate.created_at = valid.to_owned();
        BackupCatalog {
            format_version: 1,
            entries: vec![candidate],
        }
        .to_deterministic_json()
        .expect("valid public timestamp shape");
    }
    for invalid in [
        "2026-07-29T12:00:07+",
        "2026-07-29T12:00:07.Z",
        "2026-07-29T12:00:07+5:30",
        "2026-07-29T12:00:07Zjunk",
        "2026/07/29T12:00:07Z",
    ] {
        let mut candidate = record.clone();
        candidate.created_at = invalid.to_owned();
        let error = BackupCatalog {
            format_version: 1,
            entries: vec![candidate],
        }
        .to_deterministic_json()
        .expect_err("invalid public timestamp shape must fail natively");
        assert!(matches!(error, StorageError::InvalidTimestamp(_)));
    }
}

#[test]
fn corrupt_catalog_size_and_entry_count_are_bounded_before_boundary_output() {
    let (_temporary, coordinator) = fixture();
    let catalog_path = coordinator.backup_directory().join(CATALOG_FILE_NAME);
    fs::write(&catalog_path, vec![b'x'; 1024 * 1024 + 1]).expect("oversized catalog fixture");
    let error = coordinator
        .load_catalog()
        .expect_err("oversized catalog must fail before unbounded parsing");
    assert!(matches!(error, StorageError::InvalidCatalog(_)));

    let entries = (1_u64..=257)
        .map(|sequence| BackupRecord {
            sequence,
            created_at: "2026-07-29T12:00:07Z".to_owned(),
            file_name: format!("backup-20260729T120007Z-{sequence:020}.sqlite"),
            byte_length: 4096,
            file_digest: "file-digest".to_owned(),
            user_version: 1,
            metadata: json!({}),
            authoritative_digest: "save-digest".to_owned(),
        })
        .collect();
    let error = BackupCatalog {
        format_version: 1,
        entries,
    }
    .to_deterministic_json()
    .expect_err("catalog entry count must match the bounded public result");
    assert!(matches!(error, StorageError::InvalidCatalog(_)));
}

#[test]
fn restore_refuses_open_target_then_is_idempotent_after_close() {
    let (temporary, coordinator) = fixture();
    let save = create_wal_save(&coordinator, "active.sqlite", 8);
    let backup = backup(&coordinator, &save, 1, 5);
    drop(save);

    create_closed_save(&temporary.path().join("target.sqlite"), "pre-restore");
    let other_surface =
        StorageCoordinator::new(temporary.path(), "other-backups").expect("second coordinator");
    let open_target = other_surface
        .open_database("target.sqlite")
        .expect("track target through another native surface");
    let error = coordinator
        .preview_restore(&backup.record, "target.sqlite", SUPPORT, &TestVerifier)
        .expect_err("open target must be rejected");
    assert!(matches!(error, StorageError::RestoreTargetOpen(_)));
    drop(open_target);

    let plan = coordinator
        .preview_restore(&backup.record, "target.sqlite", SUPPORT, &TestVerifier)
        .expect("closed-target preview");
    assert!(!plan.preview().already_restored);
    let first = coordinator
        .execute_restore(&plan, SUPPORT, &TestVerifier)
        .expect("first restore");
    let second = coordinator
        .execute_restore(&plan, SUPPORT, &TestVerifier)
        .expect("idempotent replay");
    assert_eq!(first, second);
    assert_eq!(first.file_digest, backup.record.file_digest);
}

#[test]
fn failed_post_promotion_verification_rolls_back_exact_target_bytes() {
    let (temporary, coordinator) = fixture();
    let save = create_wal_save(&coordinator, "active.sqlite", 8);
    let backup = backup(&coordinator, &save, 1, 5);
    drop(save);

    let target = temporary.path().join("target.sqlite");
    create_closed_save(&target, "must-survive-failed-restore");
    let before = fs::read(&target).expect("read original target");
    let plan = coordinator
        .preview_restore(&backup.record, &target, SUPPORT, &TestVerifier)
        .expect("restore preview");
    let error = coordinator
        .execute_restore(&plan, SUPPORT, &FailThirdVerification::new())
        .expect_err("injected verification failure");
    assert!(matches!(
        error,
        StorageError::VerificationCallback {
            stage: "schema",
            ..
        }
    ));
    assert_eq!(
        fs::read(&target).expect("read rolled-back target"),
        before,
        "rollback must restore exact pre-operation bytes"
    );
}

#[test]
fn interrupted_restore_rollback_is_planned_before_any_cleanup_mutation() {
    let (temporary, coordinator) = fixture();
    let target = temporary.path().join("target.sqlite");
    create_closed_save(&target, "rollback-state");
    let rollback = temporary
        .path()
        .join(".target.sqlite.sim-storage-restore-rollback.pending");
    fs::rename(&target, &rollback).expect("simulate interrupted restore after target move");

    let plan = coordinator
        .plan_restore_cleanup("target.sqlite")
        .expect("restore cleanup plan");
    let trusted_target = coordinator.application_root().join("target.sqlite");
    let trusted_rollback = coordinator
        .application_root()
        .join(".target.sqlite.sim-storage-restore-rollback.pending");
    assert_eq!(
        coordinator.application_root(),
        fs::canonicalize(temporary.path()).expect("canonical temporary root")
    );
    assert_eq!(
        plan.actions(),
        &[CleanupAction::RestoreRollback {
            pending: trusted_rollback,
            target: trusted_target.clone(),
        }]
    );
    assert!(!target.exists(), "planning must not mutate");
    coordinator
        .execute_cleanup(&plan)
        .expect("promote rollback");
    coordinator
        .execute_cleanup(&plan)
        .expect("rollback cleanup replay");
    assert!(target.exists());
    assert!(!rollback.exists());
    verify_database_path(&trusted_target, SUPPORT, &TestVerifier)
        .expect("restored rollback is valid");
}

#[test]
fn declared_root_rejects_backup_directory_and_database_traversal() {
    let temporary = tempfile::tempdir().expect("temporary root");
    let error = StorageCoordinator::new(temporary.path(), "../backups")
        .err()
        .expect("backup traversal must fail");
    assert!(matches!(error, StorageError::InvalidRelativePath(_)));

    let coordinator =
        StorageCoordinator::new(temporary.path(), "backups").expect("valid coordinator");
    let error = coordinator
        .open_database("../outside.sqlite")
        .err()
        .expect("database traversal must fail");
    assert!(matches!(error, StorageError::InvalidRelativePath(_)));
}

#[cfg(unix)]
#[test]
fn declared_root_rejects_symlink_escapes_for_backup_source_and_restore_target() {
    use std::os::unix::fs::symlink;

    let application = tempfile::tempdir().expect("temporary app root");
    let outside = tempfile::tempdir().expect("temporary outside root");
    symlink(outside.path(), application.path().join("linked-backups"))
        .expect("link backup directory outside root");
    let error = StorageCoordinator::new(application.path(), "linked-backups")
        .err()
        .expect("outside backup symlink must fail");
    assert!(matches!(error, StorageError::SymbolicLinkNotAllowed(_)));
    symlink(outside.path(), application.path().join("nested-link"))
        .expect("link nested backup parent outside root");
    let error = StorageCoordinator::new(application.path(), "nested-link/new-backups")
        .err()
        .expect("outside nested backup symlink must fail before creating");
    assert!(matches!(error, StorageError::SymbolicLinkNotAllowed(_)));
    assert!(
        !outside.path().join("new-backups").exists(),
        "backup initialization must not create through an outside parent symlink"
    );

    let coordinator =
        StorageCoordinator::new(application.path(), "backups").expect("valid coordinator");
    create_closed_save(&outside.path().join("outside.sqlite"), "outside");
    symlink(
        outside.path().join("outside.sqlite"),
        application.path().join("linked-save.sqlite"),
    )
    .expect("link database outside root");
    let error = coordinator
        .open_database("linked-save.sqlite")
        .err()
        .expect("outside database symlink must fail");
    assert!(matches!(error, StorageError::SymbolicLinkNotAllowed(_)));
    let dangling_database_destination = outside.path().join("must-not-create.sqlite");
    symlink(
        &dangling_database_destination,
        application.path().join("dangling-save.sqlite"),
    )
    .expect("link dangling database outside root");
    let error = coordinator
        .open_database("dangling-save.sqlite")
        .err()
        .expect("dangling outside database symlink must fail");
    assert!(matches!(error, StorageError::SymbolicLinkNotAllowed(_)));
    assert!(!dangling_database_destination.exists());

    let save = create_wal_save(&coordinator, "active.sqlite", 4);
    let created = backup(&coordinator, &save, 1, 5);
    drop(save);
    let managed_backup = record_path(&coordinator, &created.record);
    fs::remove_file(&managed_backup).expect("remove managed backup");
    symlink(outside.path().join("outside.sqlite"), &managed_backup)
        .expect("replace managed backup with outside symlink");
    let error = coordinator
        .verify_backup(&created.record, SUPPORT, &TestVerifier)
        .expect_err("outside backup symlink must fail");
    assert!(matches!(error, StorageError::SymbolicLinkNotAllowed(_)));

    let valid_save = create_wal_save(&coordinator, "second.sqlite", 4);
    let valid_backup = backup(&coordinator, &valid_save, 2, 5);
    drop(valid_save);

    let dangling_backup_destination = outside.path().join("must-not-create-backup.sqlite");
    let pending_backup = coordinator
        .backup_directory()
        .join(".backup-20260729T120003Z-00000000000000000003.sqlite.backup.pending");
    symlink(&dangling_backup_destination, &pending_backup)
        .expect("link dangling pending backup outside root");
    let active = coordinator
        .open_database("active.sqlite")
        .expect("reopen backup source");
    let error = coordinator
        .create_backup(
            &active,
            &BackupOptions::new(timestamp(3), 5),
            SUPPORT,
            &TestVerifier,
            None,
        )
        .expect_err("dangling pending backup symlink must fail");
    assert!(matches!(error, StorageError::InterruptedOperation(_)));
    assert!(!dangling_backup_destination.exists());
    drop(active);
    let cleanup = coordinator
        .plan_backup_cleanup()
        .expect("plan dangling backup cleanup");
    coordinator
        .execute_cleanup(&cleanup)
        .expect("remove dangling backup link");
    assert!(fs::symlink_metadata(&pending_backup).is_err());

    let restore_source = outside.path().join("must-not-create-stage.sqlite");
    let restore_target = application.path().join("stage-target.sqlite");
    create_closed_save(&restore_target, "pre-restore");
    let restore_plan = coordinator
        .preview_restore(
            &valid_backup.record,
            &restore_target,
            SUPPORT,
            &TestVerifier,
        )
        .expect("valid restore preview");
    let dangling_stage = application
        .path()
        .join(".stage-target.sqlite.sim-storage-restore-stage.pending");
    symlink(&restore_source, &dangling_stage).expect("link dangling restore stage outside root");
    let error = coordinator
        .execute_restore(&restore_plan, SUPPORT, &TestVerifier)
        .expect_err("dangling restore stage symlink must fail");
    assert!(matches!(error, StorageError::InterruptedOperation(_)));
    assert!(!restore_source.exists());
    let cleanup = coordinator
        .plan_restore_cleanup(&restore_target)
        .expect("plan dangling stage cleanup");
    coordinator
        .execute_cleanup(&cleanup)
        .expect("remove dangling stage link");

    symlink(
        outside.path().join("outside.sqlite"),
        application.path().join("restore-target.sqlite"),
    )
    .expect("link restore target outside root");
    let error = coordinator
        .preview_restore(
            &valid_backup.record,
            "restore-target.sqlite",
            SUPPORT,
            &TestVerifier,
        )
        .expect_err("outside restore target symlink must fail");
    assert!(matches!(error, StorageError::SymbolicLinkNotAllowed(_)));

    let catalog_path = coordinator.backup_directory().join(CATALOG_FILE_NAME);
    let outside_catalog = outside.path().join("outside-catalog.json");
    fs::write(&outside_catalog, b"{\"format_version\":1,\"entries\":[]}")
        .expect("outside catalog fixture");
    let outside_catalog_bytes = fs::read(&outside_catalog).expect("outside catalog bytes");
    fs::remove_file(&catalog_path).expect("remove owned catalog");
    symlink(&outside_catalog, &catalog_path).expect("link catalog outside root");
    let error = coordinator
        .load_catalog()
        .expect_err("catalog symlink must fail");
    assert!(matches!(error, StorageError::InvalidCatalog(_)));
    assert_eq!(
        fs::read(&outside_catalog).expect("outside catalog unchanged"),
        outside_catalog_bytes
    );
}

#[cfg(unix)]
#[test]
fn declared_application_root_must_not_itself_be_a_symbolic_link() {
    use std::os::unix::fs::symlink;

    let parent = tempfile::tempdir().expect("temporary parent");
    let outside = tempfile::tempdir().expect("temporary outside root");
    let linked_root = parent.path().join("save-data");
    symlink(outside.path(), &linked_root).expect("link application root outside");

    let error = StorageCoordinator::new(&linked_root, "backups")
        .err()
        .expect("symbolic application root must fail");
    assert!(matches!(error, StorageError::SymbolicLinkNotAllowed(_)));
    assert!(
        !outside.path().join("backups").exists(),
        "coordinator must not create storage through a symbolic application root"
    );
}
