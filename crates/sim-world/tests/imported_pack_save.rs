use std::fs;
use std::path::{Path, PathBuf};

use serde_json::{Value, json};
use sim_packs::{
    canonical_sha256, import_starter_pack_directory, read_base_pack, read_identity_override_pack,
    resolve_identity_layers,
};
use sim_storage::{StorageCoordinator, StorageError};
use sim_world::{
    PackProvenance, PersistenceError, SAVE_SCHEMA_SUPPORT, SAVE_SCHEMA_VERSION, SaveBackupVerifier,
    SaveStore, authoritative_save_digest, authoritative_world_digest, basketball_snapshot_digest,
    season_snapshot_digest,
};
use tempfile::TempDir;

fn fixture_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../packages/data-packs/fixtures/fictional-starter-production")
}

fn copy_fixture() -> (TempDir, PathBuf) {
    let temporary = tempfile::tempdir().expect("temporary directory");
    let root = temporary.path().join("pack");
    copy_directory(&fixture_root(), &root);
    (temporary, root)
}

fn copy_directory(source: &Path, destination: &Path) {
    fs::create_dir_all(destination).expect("create fixture directory");
    for entry in fs::read_dir(source).expect("read fixture directory") {
        let entry = entry.expect("fixture entry");
        let source_path = entry.path();
        let destination_path = destination.join(entry.file_name());
        if entry.file_type().expect("fixture file type").is_dir() {
            copy_directory(&source_path, &destination_path);
        } else {
            fs::copy(source_path, destination_path).expect("copy fixture file");
        }
    }
}

fn mutate_json(root: &Path, file_name: &str, mutate: impl FnOnce(&mut Value)) {
    let path = root.join(file_name);
    let mut value =
        serde_json::from_slice(&fs::read(&path).expect("read JSON")).expect("parse JSON");
    mutate(&mut value);
    fs::write(
        path,
        format!(
            "{}\n",
            serde_json::to_string_pretty(&value).expect("serialize JSON")
        ),
    )
    .expect("write JSON");
}

fn replacement_identity_fixture() -> (TempDir, sim_packs::ImportedStarterPack) {
    let (temporary, root) = copy_fixture();
    mutate_json(&root, "identity-override.v1.json", |value| {
        value["manifest"]["packId"] = json!("pack-fictional-prism-identity");
        value["manifest"]["displayName"] = json!("Fictional Prism Identity");
        value["programs"][0]["displayName"] = json!("Prism Coast");
        value["programs"][0]["shortName"] = json!("Prism Coast");
        value["programs"][0]["nickname"] = json!("Prisms");
        value["programs"][0]["primaryColor"] = json!("#24305A");
        value["programs"][0]["secondaryColor"] = json!("#F6DA74");
        value["programs"][0]["logoAssetId"] = json!("ast_00000002");
        value["conferences"][0]["displayName"] = json!("Prism Coast Circuit");
        value["conferences"][0]["shortName"] = json!("Prism Coast");
    });
    let base = read_base_pack(root.join("base-pack.v1.json")).expect("replacement base");
    let identity = read_identity_override_pack(root.join("identity-override.v1.json"))
        .expect("replacement identity");
    let resolved = resolve_identity_layers(&base, std::slice::from_ref(&identity))
        .expect("replacement resolution");
    mutate_json(&root, "hashes.v1.json", |value| {
        value["identityManifestSha256"] =
            json!(canonical_sha256(&identity.manifest).expect("manifest hash"));
        value["identityLayerSha256"] = json!(resolved.source_layers[1].layer_hash);
        value["identitySnapshotSha256"] = json!(resolved.snapshot_hash);
    });
    let imported =
        import_starter_pack_directory(&root).expect("validated replacement identity fixture");
    (temporary, imported)
}

#[test]
fn creates_full_imported_world_and_reopens_exact_combined_state() {
    let imported = import_starter_pack_directory(fixture_root()).expect("validated starter import");
    let directory = tempfile::tempdir().expect("save directory");
    let database_path = directory.path().join("imported.sqlite");
    let mut store = SaveStore::open(&database_path).expect("open save");
    let created = store
        .create_world_from_imported_pack(&imported, 2026)
        .expect("create imported world");

    assert_eq!(created.world.universe.programs.len(), 364);
    assert_eq!(created.world.universe.conferences.len(), 28);
    assert_eq!(created.basketball.rosters.len(), 364);
    assert_eq!(created.basketball.players.len(), 4_732);
    assert_eq!(created.basketball.coaches.len(), 364);
    assert_eq!(created.season.conference_formats.len(), 28);
    assert_eq!(created.season.schedule.games.len(), 5_642);
    assert_eq!(
        created.world.universe.programs[0].display_name, "Cedar Point",
        "the authoritative world keeps base identity"
    );
    assert_eq!(
        created.pack.presentation_snapshot.programs[0].display_name, "Signal Coast",
        "the active identity is presentation-only"
    );
    assert_eq!(
        created.pack.base_snapshot_hash,
        imported.base_snapshot.snapshot_hash
    );
    assert_eq!(
        created.pack.presentation_snapshot_hash,
        imported.resolved_snapshot.snapshot_hash
    );
    assert_eq!(created.combined_digest, created.pack.combined_digest);
    drop(store);

    let reopened = SaveStore::open(&database_path).expect("reopen save");
    let loaded = reopened
        .load_imported_pack_save_snapshot()
        .expect("load imported save");
    assert_eq!(loaded, created);
    assert_eq!(
        reopened
            .load_pack_provenance()
            .expect("load provenance")
            .expect("provenance"),
        PackProvenance::ImportedDataPack(Box::new(created.pack))
    );
}

#[test]
fn compatible_identity_replacement_changes_only_presentation_state() {
    let imported = import_starter_pack_directory(fixture_root()).expect("validated starter import");
    let (_replacement_directory, replacement) = replacement_identity_fixture();
    let directory = tempfile::tempdir().expect("save directory");
    let database_path = directory.path().join("identity.sqlite");
    let mut store = SaveStore::open(&database_path).expect("open save");
    let before = store
        .create_world_from_imported_pack(&imported, 2026)
        .expect("create imported world");
    let world_digest = authoritative_world_digest(&before.world).expect("world digest");
    let basketball_digest =
        basketball_snapshot_digest(&before.basketball, &before.world).expect("basketball digest");
    let season_digest =
        season_snapshot_digest(&before.season, &before.world).expect("season digest");
    let game_ids = before
        .season
        .schedule
        .games
        .iter()
        .map(|game| game.id.clone())
        .collect::<Vec<_>>();

    let backup_directory = directory.path().join("backups");
    fs::create_dir_all(&backup_directory).expect("backup directory");
    let pending = backup_directory.join(".identity-hook.sqlite.backup.pending");
    fs::write(&pending, b"interrupted backup").expect("pending backup fixture");
    assert!(matches!(
        store.apply_compatible_identity_pack(&replacement),
        Err(PersistenceError::Storage(
            StorageError::InterruptedOperation(_)
        ))
    ));
    assert_pack_state_unchanged(&store, &before.pack);
    fs::remove_file(&pending).expect("clear pending fixture");

    let applied = store
        .apply_compatible_identity_pack(&replacement)
        .expect("apply compatible identity");
    let coordinator =
        StorageCoordinator::new(directory.path(), "backups").expect("backup coordinator");
    let catalog = coordinator.load_catalog().expect("identity backup catalog");
    assert_eq!(catalog.entries.len(), 1);
    let verified = coordinator
        .verify_backup(
            &catalog.entries[0],
            SAVE_SCHEMA_SUPPORT,
            &SaveBackupVerifier,
        )
        .expect("verify pre-identity backup");
    assert_eq!(verified.metadata["schemaVersion"], SAVE_SCHEMA_VERSION);
    assert_eq!(verified.authoritative_digest.len(), 64);
    assert_ne!(
        verified.authoritative_digest,
        authoritative_save_digest(&before.world, &before.basketball)
            .expect("legacy world-and-basketball-only digest"),
        "current backup identity also covers season and orchestration state"
    );
    assert_eq!(applied.revision, before.pack.revision + 1);
    assert_eq!(
        applied.authoritative_history_digest,
        before.pack.authoritative_history_digest
    );
    assert_eq!(applied.base_snapshot_hash, before.pack.base_snapshot_hash);
    assert_ne!(
        applied.presentation_snapshot_hash,
        before.pack.presentation_snapshot_hash
    );
    assert_eq!(
        applied.presentation_snapshot.programs[0].display_name,
        "Prism Coast"
    );
    assert_eq!(
        applied.presentation_snapshot.programs[0].primary_color,
        "#24305A"
    );
    assert_eq!(
        applied.presentation_snapshot.programs[0]
            .logo_asset_id
            .as_deref(),
        Some("ast_00000002")
    );

    let after = store
        .load_imported_pack_save_snapshot()
        .expect("load updated save");
    assert_eq!(after.world, before.world);
    assert_eq!(after.basketball, before.basketball);
    assert_eq!(after.season, before.season);
    assert_eq!(
        authoritative_world_digest(&after.world).expect("world digest"),
        world_digest
    );
    assert_eq!(
        basketball_snapshot_digest(&after.basketball, &after.world).expect("basketball digest"),
        basketball_digest
    );
    assert_eq!(
        season_snapshot_digest(&after.season, &after.world).expect("season digest"),
        season_digest
    );
    assert_eq!(
        after
            .season
            .schedule
            .games
            .iter()
            .map(|game| game.id.clone())
            .collect::<Vec<_>>(),
        game_ids
    );
    assert_eq!(after.world.universe.programs[0].display_name, "Cedar Point");
    drop(store);

    let reopened = SaveStore::open(&database_path).expect("reopen updated save");
    assert_eq!(
        reopened
            .load_imported_pack_save_snapshot()
            .expect("load reopened update"),
        after
    );
}

#[test]
fn bad_identity_candidates_roll_back_revision_and_digest() {
    let imported = import_starter_pack_directory(fixture_root()).expect("validated starter import");
    let directory = tempfile::tempdir().expect("save directory");
    let database_path = directory.path().join("rollback.sqlite");
    let mut store = SaveStore::open(&database_path).expect("open save");
    let created = store
        .create_world_from_imported_pack(&imported, 2026)
        .expect("create imported world");

    let mut tampered = imported.clone();
    tampered.resolved_snapshot.programs[0].display_name = "Tampered".to_owned();
    assert!(matches!(
        store.apply_compatible_identity_pack(&tampered),
        Err(PersistenceError::InvalidPackState(_))
    ));
    assert_pack_state_unchanged(&store, &created.pack);

    let mut incompatible = imported.clone();
    incompatible.identity_override.manifest.parent_pack_id = "pack-unrelated-parent".to_owned();
    assert!(matches!(
        store.apply_compatible_identity_pack(&incompatible),
        Err(PersistenceError::InvalidPackState(_))
    ));
    assert_pack_state_unchanged(&store, &created.pack);

    let mut future = imported;
    future.identity_override.manifest.schema_version = 2;
    assert!(matches!(
        store.apply_compatible_identity_pack(&future),
        Err(PersistenceError::InvalidPackState(_))
    ));
    assert_pack_state_unchanged(&store, &created.pack);
}

fn assert_pack_state_unchanged(store: &SaveStore, expected: &sim_world::ImportedPackSaveState) {
    let actual = match store
        .load_pack_provenance()
        .expect("load provenance")
        .expect("provenance")
    {
        PackProvenance::ImportedDataPack(state) => *state,
        PackProvenance::LegacyGenerated(_) => panic!("expected imported provenance"),
    };
    assert_eq!(actual.revision, expected.revision);
    assert_eq!(actual.combined_digest, expected.combined_digest);
    assert_eq!(actual, *expected);
}
