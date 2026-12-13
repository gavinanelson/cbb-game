use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

use serde_json::{Value, json};
use sim_models::ProgramId;
use sim_packs::{
    AssetKind, PROGRAM_MARK_FAMILIES, PROGRAM_MARK_SYSTEM_VERSION, PackImportError,
    ResolvedSourceLayer, SourceLayerKind, import_starter_pack_directory, resolve_identity_layers,
    resolved_snapshot_sha256, validate_base_pack, validate_identity_override_pack,
    validate_resolved_snapshot, validate_safe_asset_path, validate_svg_payload,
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

#[test]
fn rust_program_mark_authority_matches_the_production_fixture() {
    let metadata: Value = serde_json::from_slice(
        &fs::read(fixture_root().join("metadata.v1.json")).expect("read presentation metadata"),
    )
    .expect("parse presentation metadata");
    let mark_system = &metadata["markSystem"];
    assert_eq!(
        mark_system["version"].as_str(),
        Some(PROGRAM_MARK_SYSTEM_VERSION)
    );
    let fixture_families = mark_system["families"]
        .as_array()
        .expect("mark families")
        .iter()
        .map(|family| family.as_str().expect("string mark family"))
        .collect::<Vec<_>>();
    assert_eq!(fixture_families, PROGRAM_MARK_FAMILIES);
}

#[test]
fn imports_the_exact_production_fixture_with_pinned_hashes_and_topology() {
    let imported = import_starter_pack_directory(fixture_root()).expect("import starter pack");

    assert_eq!(imported.base_pack.programs.len(), 364);
    assert_eq!(imported.base_pack.conferences.len(), 28);
    assert_eq!(imported.base_pack.arenas.len(), 364);
    assert_eq!(imported.base_pack.rivalries.len(), 168);
    assert_eq!(imported.base_pack.assets.len(), 364);
    assert_eq!(
        imported.base_snapshot.snapshot_hash,
        "b159fbd45916b79b2ee96b5202c6819810b2f0564a98d6b6ba3bf91eef4d846e"
    );
    assert_eq!(
        imported.resolved_snapshot.snapshot_hash,
        "11033bd4172b1fb9bb1d571504cafc76be17843f4ca22cc3008a0935a20d5d19"
    );
    assert_eq!(
        imported.base_snapshot.source_layers[0].layer_hash,
        "a52f554437c43609b25282cab40f26958997de534e74ac648ea3609191784639"
    );
    assert_eq!(
        imported.resolved_snapshot.source_layers[1].layer_hash,
        "148305e0a442f644ef735a16739d34c13f19d9d019bdc181d091c7f19dc1958c"
    );

    let mut conference_sizes = BTreeMap::new();
    let program_by_id = imported
        .base_pack
        .programs
        .iter()
        .map(|program| (&program.id, program))
        .collect::<BTreeMap<_, _>>();
    for program in &imported.base_pack.programs {
        *conference_sizes
            .entry(program.conference_id.clone())
            .or_insert(0_usize) += 1;
    }
    assert_eq!(conference_sizes.len(), 28);
    assert!(conference_sizes.values().all(|count| *count == 13));
    assert_eq!(
        imported
            .base_pack
            .programs
            .iter()
            .map(|program| &program.arena_id)
            .collect::<BTreeSet<_>>()
            .len(),
        364
    );
    for rivalry in &imported.base_pack.rivalries {
        assert_eq!(
            program_by_id[&rivalry.program_ids[0]].conference_id,
            program_by_id[&rivalry.program_ids[1]].conference_id
        );
    }

    assert_eq!(
        imported.application.import_digest,
        "836cd857cce7a4930ffb39c0a5c28f065358e1a20c867370717a1c4177751e83"
    );
}

#[test]
fn identity_override_changes_presentation_but_not_authoritative_history() {
    let imported = import_starter_pack_directory(fixture_root()).expect("import starter pack");
    let boundary = &imported.application;

    assert!(boundary.preview.compatible);
    assert!(boundary.preview.stable_ids_preserved);
    assert_eq!(
        boundary.preview.authoritative_history_digest_before,
        boundary.preview.authoritative_history_digest_after
    );
    assert_ne!(
        boundary.preview.presentation_digest_before,
        boundary.preview.presentation_digest_after
    );
    assert_eq!(
        boundary.authoritative_universe.programs[0].display_name,
        "Cedar Point"
    );
    assert_eq!(
        boundary.presentation_universe.programs[0].display_name,
        "Signal Coast"
    );
    assert_eq!(
        boundary.authoritative_universe.programs[0].id,
        boundary.presentation_universe.programs[0].id
    );
    assert_eq!(
        boundary.authoritative_universe.programs[0].conference_id,
        boundary.presentation_universe.programs[0].conference_id
    );
    assert_eq!(
        boundary.authoritative_universe.programs[0].arena_id,
        boundary.presentation_universe.programs[0].arena_id
    );
    assert_eq!(
        imported.presentation_metadata.authority,
        "non-authoritative-generator-metadata"
    );
}

#[test]
fn ordered_identity_layers_require_the_active_parent() {
    let imported = import_starter_pack_directory(fixture_root()).expect("import starter pack");
    let first = imported.identity_override.clone();
    let mut second = first.clone();
    second.manifest.pack_id = "pack-fictional-second-identity".to_owned();
    second.manifest.parent_pack_id = first.manifest.pack_id.clone();
    second.manifest.display_name = "Second Fictional Identity".to_owned();
    second.programs.truncate(1);
    second.programs[0].display_name = Some("Second Signal Coast".to_owned());

    let resolved = resolve_identity_layers(&imported.base_pack, &[first.clone(), second.clone()])
        .expect("ordered identity layers");
    assert_eq!(resolved.source_layers.len(), 3);
    assert_eq!(resolved.programs[0].display_name, "Second Signal Coast");

    assert!(matches!(
        resolve_identity_layers(&imported.base_pack, &[second, first]),
        Err(PackImportError::LayerConflict(_))
    ));
}

#[test]
fn identity_layer_graph_reports_cycles_before_ordered_application() {
    let imported = import_starter_pack_directory(fixture_root()).expect("starter pack");
    let mut first = imported.identity_override.clone();
    first.manifest.pack_id = "pack-cycle-one".to_owned();
    first.manifest.parent_pack_id = "pack-cycle-two".to_owned();
    let mut second = imported.identity_override;
    second.manifest.pack_id = "pack-cycle-two".to_owned();
    second.manifest.parent_pack_id = "pack-cycle-one".to_owned();
    second.programs.truncate(1);

    let error =
        resolve_identity_layers(&imported.base_pack, &[first, second]).expect_err("parent cycle");
    assert!(error.to_string().contains("parent cycle"));
}

#[test]
fn rejects_unknown_fields_versions_dangling_references_and_duplicates() {
    let (_temporary, root) = copy_fixture();
    mutate_json(&root, "base-pack.v1.json", |value| {
        value["manifest"]
            .as_object_mut()
            .expect("manifest")
            .insert("unexpected".to_owned(), json!(true));
    });
    assert!(matches!(
        import_starter_pack_directory(&root),
        Err(PackImportError::Json { .. })
    ));

    let (_temporary, root) = copy_fixture();
    mutate_json(&root, "base-pack.v1.json", |value| {
        value["manifest"]["schemaVersion"] = json!(2);
    });
    assert!(matches!(
        import_starter_pack_directory(&root),
        Err(PackImportError::UnsupportedVersion { .. })
    ));

    let (_temporary, root) = copy_fixture();
    mutate_json(&root, "base-pack.v1.json", |value| {
        value["programs"][0]["conferenceId"] = json!("cnf_deadbeef");
    });
    assert!(matches!(
        import_starter_pack_directory(&root),
        Err(PackImportError::InvalidPack { .. })
    ));

    let (_temporary, root) = copy_fixture();
    mutate_json(&root, "base-pack.v1.json", |value| {
        let first_id = value["programs"][0]["id"].clone();
        value["programs"][1]["id"] = first_id;
    });
    assert!(matches!(
        import_starter_pack_directory(&root),
        Err(PackImportError::InvalidPack { .. })
    ));

    let (_temporary, root) = copy_fixture();
    mutate_json(&root, "identity-override.v1.json", |value| {
        value["programs"][0]["conferenceId"] = json!("cnf_00000002");
    });
    assert!(matches!(
        import_starter_pack_directory(&root),
        Err(PackImportError::Json { .. })
    ));

    let (_temporary, root) = copy_fixture();
    mutate_json(&root, "metadata.v1.json", |value| {
        value["programs"][0]["markFamily"] = json!("unknown-family");
    });
    assert!(matches!(
        import_starter_pack_directory(&root),
        Err(PackImportError::InvalidPack {
            artifact: "presentation metadata",
            ..
        })
    ));

    let (_temporary, root) = copy_fixture();
    mutate_json(&root, "metadata.v1.json", |value| {
        value["programs"][0]["markMonogram"] = json!("ZZ");
    });
    assert!(matches!(
        import_starter_pack_directory(&root),
        Err(PackImportError::InvalidPack {
            artifact: "presentation metadata",
            ..
        })
    ));
}

#[test]
fn rejects_traversal_non_svg_and_unlisted_asset_paths() {
    let (_temporary, root) = copy_fixture();
    mutate_json(&root, "base-pack.v1.json", |value| {
        value["assets"][0]["path"] = json!("assets/../escape.svg");
    });
    assert!(matches!(
        import_starter_pack_directory(&root),
        Err(PackImportError::UnsafeAssetPath { .. })
    ));

    let (_temporary, root) = copy_fixture();
    mutate_json(&root, "base-pack.v1.json", |value| {
        value["assets"][0]["path"] = json!("assets/logos/not-an-svg.txt");
    });
    assert!(matches!(
        import_starter_pack_directory(&root),
        Err(PackImportError::UnsafeAssetPath { .. })
    ));

    let (_temporary, root) = copy_fixture();
    fs::write(root.join("assets/logos/unlisted.svg"), "<svg></svg>").expect("write unlisted asset");
    assert!(matches!(
        import_starter_pack_directory(&root),
        Err(PackImportError::InvalidPack { .. })
    ));
}

#[test]
fn rejects_executable_svg_payloads_and_asset_hash_mismatches() {
    let (_temporary, root) = copy_fixture();
    fs::write(
        root.join("assets/logos/cedar-point.svg"),
        "<svg xmlns=\"http://www.w3.org/2000/svg\"><script>alert(1)</script></svg>",
    )
    .expect("write executable SVG");
    assert!(matches!(
        import_starter_pack_directory(&root),
        Err(PackImportError::InvalidAssetPayload { .. })
    ));

    let (_temporary, root) = copy_fixture();
    let path = root.join("assets/logos/cedar-point.svg");
    let content = fs::read_to_string(&path).expect("read SVG").replacen(
        "Cedar Point collegiate program mark",
        "Cedar Point premier collegiate program mark",
        1,
    );
    fs::write(path, content).expect("write tampered SVG");
    assert!(matches!(
        import_starter_pack_directory(&root),
        Err(PackImportError::HashMismatch { .. })
    ));
}

#[test]
fn svg_validator_rejects_events_external_references_duplicate_ids_and_colors() {
    let path = "assets/logos/cedar-point.svg";
    let valid = fs::read_to_string(fixture_root().join(path)).expect("read production SVG");
    validate_svg_payload(path, valid.as_bytes()).expect("valid production SVG");

    let attacks = [
        valid.replacen("<svg ", "<svg onload=\"bad()\" ", 1),
        valid.replacen("<svg ", "<svg onfocus = \"bad()\" ", 1),
        valid.replace(
            "</svg>",
            "<a href=\"https://example.invalid/mark.svg\">bad</a></svg>",
        ),
        {
            let title_id = valid
                .split("<title id=\"")
                .nth(1)
                .and_then(|value| value.split('"').next())
                .expect("title ID");
            let desc_start = valid
                .split("<desc id=\"")
                .nth(1)
                .and_then(|value| value.split('"').next())
                .expect("description ID");
            valid.replacen(
                &format!("<desc id=\"{desc_start}\""),
                &format!("<desc id=\"{title_id}\""),
                1,
            )
        },
        valid.replacen("#FAFAFA", "#FF00FF", 1),
        valid
            .replace("#141414", "#777777")
            .replace("#FAFAFA", "#888888"),
    ];
    for attack in attacks {
        assert!(matches!(
            validate_svg_payload(path, attack.as_bytes()),
            Err(PackImportError::InvalidAssetPayload { .. })
        ));
    }
}

#[cfg(unix)]
#[test]
fn rejects_symlinked_assets_even_when_the_target_stays_inside_the_bundle() {
    use std::os::unix::fs::symlink;

    let (_temporary, root) = copy_fixture();
    let path = root.join("assets/logos/cedar-point.svg");
    fs::remove_file(&path).expect("remove copied SVG");
    symlink("hazel-bend.svg", &path).expect("create asset symlink");

    assert!(matches!(
        import_starter_pack_directory(&root),
        Err(PackImportError::Symlink(_))
    ));
}

#[test]
fn rejects_a_tampered_declared_fixture_hash_and_is_deterministic() {
    let first = import_starter_pack_directory(fixture_root()).expect("first import");
    let repeated = import_starter_pack_directory(fixture_root()).expect("repeated import");
    assert_eq!(
        first.application.import_digest,
        repeated.application.import_digest
    );
    assert_eq!(first.base_snapshot, repeated.base_snapshot);
    assert_eq!(first.resolved_snapshot, repeated.resolved_snapshot);

    let (_temporary, root) = copy_fixture();
    mutate_json(&root, "hashes.v1.json", |value| {
        value["baseManifestSha256"] =
            json!("0000000000000000000000000000000000000000000000000000000000000000");
    });
    assert!(matches!(
        import_starter_pack_directory(&root),
        Err(PackImportError::HashMismatch { .. })
    ));
}

#[test]
fn resolved_snapshot_verification_recomputes_content_and_rejects_re_signed_layer_order() {
    let imported = import_starter_pack_directory(fixture_root()).expect("starter pack");
    let mut stale_hash = imported.resolved_snapshot.clone();
    stale_hash.programs[0].display_name = "Tampered Display".to_owned();
    assert!(matches!(
        validate_resolved_snapshot(&stale_hash),
        Err(PackImportError::HashMismatch { .. })
    ));

    let mut re_signed = imported.resolved_snapshot;
    re_signed.source_layers[0].kind = SourceLayerKind::IdentityOverride;
    re_signed.snapshot_hash = resolved_snapshot_sha256(&re_signed).expect("re-signed digest");
    assert!(matches!(
        validate_resolved_snapshot(&re_signed),
        Err(PackImportError::InvalidPack {
            artifact: "resolved pack",
            ..
        })
    ));

    let mut reordered = imported.base_snapshot;
    reordered.programs.reverse();
    reordered.conferences.reverse();
    reordered.arenas.reverse();
    reordered.rivalries.reverse();
    reordered.assets.reverse();
    assert_eq!(
        resolved_snapshot_sha256(&reordered).expect("canonical reordered digest"),
        reordered.snapshot_hash
    );
    validate_resolved_snapshot(&reordered).expect("reordered snapshot remains deterministic");
}

#[test]
fn future_schema_with_unknown_fields_is_classified_before_current_shape_validation() {
    let (_temporary, root) = copy_fixture();
    mutate_json(&root, "base-pack.v1.json", |value| {
        value["manifest"]["schemaVersion"] = json!(99);
        value["manifest"]["futureOnly"] = json!({"preserve": true});
    });
    assert!(matches!(
        import_starter_pack_directory(&root),
        Err(PackImportError::UnsupportedVersion {
            artifact: "base pack",
            ..
        })
    ));
}

#[test]
fn rejects_oversized_json_total_assets_and_excessive_directory_depth() {
    let (_temporary, root) = copy_fixture();
    fs::OpenOptions::new()
        .write(true)
        .open(root.join("base-pack.v1.json"))
        .expect("open base JSON")
        .set_len(16 * 1024 * 1024 + 1)
        .expect("extend JSON");
    assert!(matches!(
        import_starter_pack_directory(&root),
        Err(PackImportError::InvalidPack {
            artifact: "JSON artifact",
            ..
        })
    ));

    let (_temporary, root) = copy_fixture();
    let oversized_asset = root.join("assets/logos/oversized.svg");
    fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&oversized_asset)
        .expect("create sparse asset")
        .set_len(129 * 1024 * 1024)
        .expect("extend sparse asset");
    assert!(matches!(
        import_starter_pack_directory(&root),
        Err(PackImportError::InvalidPack {
            artifact: "asset bundle",
            ..
        })
    ));

    let (_temporary, root) = copy_fixture();
    let mut deep = root.join("assets");
    for _ in 0..18 {
        deep.push("d");
    }
    fs::create_dir_all(&deep).expect("deep asset directories");
    fs::write(deep.join("unlisted.svg"), "<svg></svg>").expect("deep asset");
    assert!(matches!(
        import_starter_pack_directory(&root),
        Err(PackImportError::InvalidPack {
            artifact: "asset bundle",
            ..
        })
    ));
}

#[test]
fn direct_validation_bounds_collections_layers_paths_and_supported_asset_kinds() {
    let imported = import_starter_pack_directory(fixture_root()).expect("starter pack");

    let mut oversized_layer = imported.identity_override.clone();
    let patch = oversized_layer.programs[0].clone();
    oversized_layer.programs = (0..=1_000)
        .map(|index| {
            let mut patch = patch.clone();
            patch.id = ProgramId::new(format!("prg_{index:08}")).expect("program ID");
            patch
        })
        .collect();
    assert!(matches!(
        validate_identity_override_pack(&oversized_layer),
        Err(PackImportError::InvalidPack { .. })
    ));

    let deep_path = format!("assets/{}/logo.svg", vec!["nested"; 17].join("/"));
    assert!(matches!(
        validate_safe_asset_path(&deep_path),
        Err(PackImportError::UnsafeAssetPath { .. })
    ));

    let mut unsupported_kind = imported.base_pack.clone();
    let asset_id = unsupported_kind.assets[0].id.clone();
    unsupported_kind.assets[0].kind = AssetKind::Portrait;
    for program in &mut unsupported_kind.programs {
        if program.logo_asset_id.as_ref() == Some(&asset_id) {
            program.logo_asset_id = None;
        }
    }
    assert!(matches!(
        validate_base_pack(&unsupported_kind),
        Err(PackImportError::InvalidPack { .. })
    ));

    let mut oversized_assets = imported.base_pack.clone();
    let asset = oversized_assets.assets[0].clone();
    oversized_assets.assets = (0..=10_000)
        .map(|index| {
            let mut asset = asset.clone();
            asset.id = format!("ast_{index:08}");
            asset.path = format!("assets/generated/{index:08}.svg");
            asset
        })
        .collect();
    assert!(matches!(
        validate_base_pack(&oversized_assets),
        Err(PackImportError::InvalidPack { .. })
    ));

    let mut oversized_sources = imported.resolved_snapshot;
    let template = oversized_sources.source_layers[1].clone();
    oversized_sources.source_layers = std::iter::once(oversized_sources.source_layers[0].clone())
        .chain((0..64).map(|index| ResolvedSourceLayer {
            kind: SourceLayerKind::IdentityOverride,
            pack_id: format!("pack-layer-{index:02}"),
            pack_version: template.pack_version.clone(),
            layer_hash: template.layer_hash.clone(),
        }))
        .collect();
    oversized_sources.snapshot_hash =
        resolved_snapshot_sha256(&oversized_sources).expect("re-signed source layers");
    assert!(matches!(
        validate_resolved_snapshot(&oversized_sources),
        Err(PackImportError::InvalidPack { .. })
    ));
}
