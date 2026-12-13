use std::collections::BTreeSet;

use serde_json::json;
use sim_editor::{
    ApplicationOutcome, ArenaDefinition, AssetDescriptor, AssetKind, AssetObservation,
    AssetReference, BasePackContent, ChangeKind, CoachProgramReference, CompatibilityStatus,
    ConferenceDefinition, ConferencePatch, EDITOR_SCHEMA_VERSION, ExportRequest,
    HistoricalReference, JsonCompatibilityStatus, MAX_PACK_JSON_BYTES, MigrationDeclaration,
    OverlayPackContent, PACK_SCHEMA_VERSION, PackBundle, PackCategory, PackContent, PackImport,
    PackKind, PackLayer, PackManifest, PlayerRosterReference, ProgramDefinition, ProgramPatch,
    RivalryDefinition, RosterCoachReferenceSet, SavePackSnapshot, TransactionDecision,
    apply_pack_transaction, canonical_pack_json, compatibility_preview_digest,
    compatibility_report_digest, export_identity_pack, import_pack_json, preview_pack_application,
    preview_pack_json, resolve_pack_layers, resolved_state_digest, seal_migration, seal_pack,
    seal_roster_coach_references, seal_save_snapshot, transaction_plan_digest, validate_pack,
    validate_pack_reference_contract, validate_roster_coach_references,
    verify_application_result_digest, verify_compatibility_preview_digest,
    verify_pack_export_digest, verify_resolved_state_digest, verify_save_snapshot_digest,
};
use sim_models::{ArenaId, CoachId, ConferenceId, PlayerId, ProgramId, RivalryId, SaveId};

fn program(index: u16) -> ProgramId {
    ProgramId::new(format!("prg_{index:08}")).expect("valid program ID")
}

fn conference(index: u16) -> ConferenceId {
    ConferenceId::new(format!("cnf_{index:08}")).expect("valid conference ID")
}

fn arena(index: u16) -> ArenaId {
    ArenaId::new(format!("arn_{index:08}")).expect("valid arena ID")
}

fn rivalry(index: u16) -> RivalryId {
    RivalryId::new(format!("rvl_{index:08}")).expect("valid rivalry ID")
}

fn coach(index: u16) -> CoachId {
    CoachId::new(format!("coa_{index:08}")).expect("valid coach ID")
}

fn player(index: u16) -> PlayerId {
    PlayerId::new(format!("ply_{index:08}")).expect("valid player ID")
}

fn content_hash(label: &str) -> String {
    blake3::hash(label.as_bytes()).to_hex().to_string()
}

fn program_definition(index: u16, conference_index: u16) -> ProgramDefinition {
    ProgramDefinition {
        id: program(index),
        location_name: format!("Location {index}"),
        display_name: format!("Location {index}"),
        short_name: format!("L{index}"),
        nickname: None,
        conference_id: conference(conference_index),
        arena_id: arena(conference_index),
        primary_color: "#123456".to_owned(),
        secondary_color: "#abcdef".to_owned(),
        logo: None,
    }
}

fn base_import() -> PackImport {
    let bundle = seal_pack(PackBundle {
        manifest: PackManifest {
            schema_version: PACK_SCHEMA_VERSION,
            pack_id: "pck_defaultbase".to_owned(),
            pack_version: "1.0.0".to_owned(),
            kind: PackKind::Base,
            layer: PackLayer::DefaultUniverse,
            compatible_game_versions: vec!["0.1.0".to_owned()],
            parent_pack_id: None,
            author: "Engine".to_owned(),
            attribution: "Canonical generated universe".to_owned(),
            categories: vec![
                PackCategory::Programs,
                PackCategory::Conferences,
                PackCategory::Arenas,
                PackCategory::Rivalries,
            ],
            assets: Vec::new(),
            declared_content_hash: String::new(),
        },
        content: PackContent::Base(BasePackContent {
            programs: vec![
                program_definition(0, 0),
                program_definition(1, 0),
                program_definition(2, 1),
                program_definition(3, 1),
            ],
            conferences: vec![
                ConferenceDefinition {
                    id: conference(0),
                    display_name: "Conference 0".to_owned(),
                    short_name: "C0".to_owned(),
                },
                ConferenceDefinition {
                    id: conference(1),
                    display_name: "Conference 1".to_owned(),
                    short_name: "C1".to_owned(),
                },
            ],
            arenas: vec![
                ArenaDefinition {
                    id: arena(0),
                    display_name: "Arena 0".to_owned(),
                    location_name: "Location 0".to_owned(),
                    capacity: 10_000,
                },
                ArenaDefinition {
                    id: arena(1),
                    display_name: "Arena 1".to_owned(),
                    location_name: "Location 1".to_owned(),
                    capacity: 12_000,
                },
            ],
            rivalries: vec![RivalryDefinition {
                id: rivalry(0),
                display_name: "The Border Game".to_owned(),
                program_ids: [program(0), program(2)],
            }],
        }),
    })
    .expect("sealable base");
    PackImport {
        bundle,
        observed_assets: Vec::new(),
    }
}

fn empty_overlay() -> OverlayPackContent {
    OverlayPackContent {
        program_patches: Vec::new(),
        conference_patches: Vec::new(),
        added_programs: Vec::new(),
        added_conferences: Vec::new(),
        added_arenas: Vec::new(),
        added_rivalries: Vec::new(),
        removed_program_ids: Vec::new(),
        removed_conference_ids: Vec::new(),
        removed_arena_ids: Vec::new(),
        removed_rivalry_ids: Vec::new(),
    }
}

fn identity_import() -> PackImport {
    let athens_hash = content_hash("athens-logo");
    let durham_hash = content_hash("durham-logo");
    let mut content = empty_overlay();
    content.program_patches = vec![
        ProgramPatch {
            program_id: program(0),
            location_name: None,
            display_name: Some("Athens Bulldogs".to_owned()),
            short_name: Some("Athens".to_owned()),
            nickname: Some(Some("Bulldogs".to_owned())),
            conference_id: None,
            arena_id: None,
            primary_color: Some("#aa0000".to_owned()),
            secondary_color: None,
            logo: Some(Some(AssetReference {
                relative_path: "logos/athens.svg".to_owned(),
                expected_hash: athens_hash.clone(),
            })),
        },
        ProgramPatch {
            program_id: program(2),
            location_name: None,
            display_name: Some("Durham Blue".to_owned()),
            short_name: Some("Durham".to_owned()),
            nickname: None,
            conference_id: None,
            arena_id: None,
            primary_color: None,
            secondary_color: None,
            logo: Some(Some(AssetReference {
                relative_path: "logos/durham.png".to_owned(),
                expected_hash: durham_hash.clone(),
            })),
        },
    ];
    content.conference_patches = vec![ConferencePatch {
        conference_id: conference(0),
        display_name: Some("Southeastern League".to_owned()),
        short_name: Some("SEL".to_owned()),
    }];
    let assets = vec![
        AssetDescriptor {
            relative_path: "logos/athens.svg".to_owned(),
            content_hash: athens_hash,
            kind: AssetKind::Logo,
        },
        AssetDescriptor {
            relative_path: "logos/durham.png".to_owned(),
            content_hash: durham_hash,
            kind: AssetKind::Logo,
        },
    ];
    let bundle = seal_pack(PackBundle {
        manifest: PackManifest {
            schema_version: PACK_SCHEMA_VERSION,
            pack_id: "pck_identity01".to_owned(),
            pack_version: "2.0.0".to_owned(),
            kind: PackKind::Identity,
            layer: PackLayer::IdentityHistory,
            compatible_game_versions: vec!["0.1.0".to_owned()],
            parent_pack_id: Some("pck_defaultbase".to_owned()),
            author: "Community Author".to_owned(),
            attribution: "Original community identity work".to_owned(),
            categories: vec![
                PackCategory::Programs,
                PackCategory::Conferences,
                PackCategory::Identities,
                PackCategory::Logos,
            ],
            assets,
            declared_content_hash: String::new(),
        },
        content: PackContent::Overlay(content),
    })
    .expect("sealable identity");
    let observed_assets = bundle
        .manifest
        .assets
        .iter()
        .map(|asset| AssetObservation {
            relative_path: asset.relative_path.clone(),
            observed_hash: asset.content_hash.clone(),
        })
        .collect();
    PackImport {
        bundle,
        observed_assets,
    }
}

fn display_override(
    pack_id: &str,
    layer: PackLayer,
    parent: &str,
    program_index: u16,
    name: &str,
) -> PackImport {
    let mut content = empty_overlay();
    content.program_patches.push(ProgramPatch {
        program_id: program(program_index),
        location_name: None,
        display_name: Some(name.to_owned()),
        short_name: None,
        nickname: None,
        conference_id: None,
        arena_id: None,
        primary_color: None,
        secondary_color: None,
        logo: None,
    });
    PackImport {
        bundle: seal_pack(PackBundle {
            manifest: PackManifest {
                schema_version: PACK_SCHEMA_VERSION,
                pack_id: pack_id.to_owned(),
                pack_version: "1.0.0".to_owned(),
                kind: if layer == PackLayer::IdentityHistory {
                    PackKind::Identity
                } else {
                    PackKind::Override
                },
                layer,
                compatible_game_versions: vec!["0.1.0".to_owned()],
                parent_pack_id: Some(parent.to_owned()),
                author: "Tester".to_owned(),
                attribution: "Fixture".to_owned(),
                categories: vec![PackCategory::Programs, PackCategory::Identities],
                assets: Vec::new(),
                declared_content_hash: String::new(),
            },
            content: PackContent::Overlay(content),
        })
        .expect("sealable display override"),
        observed_assets: Vec::new(),
    }
}

fn canonical_save() -> SavePackSnapshot {
    let base = base_import();
    let state = resolve_pack_layers(&base, &[]).expect("valid base state");
    seal_save_snapshot(SavePackSnapshot {
        schema_version: EDITOR_SCHEMA_VERSION,
        save_id: SaveId::new("sav_00002026").expect("valid save ID"),
        resolved_state: state,
        history: vec![
            HistoricalReference {
                reference_id: "game-2025-title".to_owned(),
                program_ids: vec![program(0), program(2)],
                conference_ids: vec![conference(0), conference(1)],
                authoritative_result_digest: content_hash("title-result"),
            },
            HistoricalReference {
                reference_id: "award-2025-player".to_owned(),
                program_ids: vec![program(0)],
                conference_ids: vec![conference(0)],
                authoritative_result_digest: content_hash("award-result"),
            },
        ],
        history_digest: String::new(),
        authoritative_digest: String::new(),
    })
    .expect("valid save snapshot")
}

fn structural_import() -> PackImport {
    let mut content = empty_overlay();
    content.program_patches.push(ProgramPatch {
        program_id: program(0),
        location_name: None,
        display_name: None,
        short_name: None,
        nickname: None,
        conference_id: Some(conference(1)),
        arena_id: None,
        primary_color: None,
        secondary_color: None,
        logo: None,
    });
    PackImport {
        bundle: seal_pack(PackBundle {
            manifest: PackManifest {
                schema_version: PACK_SCHEMA_VERSION,
                pack_id: "pck_structure1".to_owned(),
                pack_version: "1.0.0".to_owned(),
                kind: PackKind::Override,
                layer: PackLayer::UserOverride,
                compatible_game_versions: vec!["0.1.0".to_owned()],
                parent_pack_id: Some("pck_defaultbase".to_owned()),
                author: "Commissioner".to_owned(),
                attribution: "Structural fixture".to_owned(),
                categories: vec![PackCategory::Programs],
                assets: Vec::new(),
                declared_content_hash: String::new(),
            },
            content: PackContent::Overlay(content),
        })
        .expect("sealable structural pack"),
        observed_assets: Vec::new(),
    }
}

#[test]
fn as24_identity_preview_and_application_preserve_stable_ids_and_history() {
    let snapshot = canonical_save();
    let identity = identity_import();
    let original_program_ids = snapshot
        .resolved_state
        .programs
        .iter()
        .map(|program| program.id.clone())
        .collect::<Vec<_>>();
    let original_conference_ids = snapshot
        .resolved_state
        .conferences
        .iter()
        .map(|conference| conference.id.clone())
        .collect::<Vec<_>>();
    let original_result_digests = snapshot
        .history
        .iter()
        .map(|reference| reference.authoritative_result_digest.clone())
        .collect::<Vec<_>>();

    let preview =
        preview_pack_application(&snapshot, &identity, &[]).expect("compatible identity preview");
    assert_eq!(
        snapshot.resolved_state.authoritative_digest,
        "105df7c2d24a7c60ac8b06f7326f1ea5a9401e9ef37a9749d01e08999886afcf"
    );
    assert_eq!(
        snapshot.history_digest,
        "739c224d994cd0886d97ca400344aa05a4f3a9629807d401c30e4412af1999ff"
    );
    assert_eq!(
        snapshot.authoritative_digest,
        "7e672cbb5fd1abe8ce8f14e026d01152b477f9eafcadee85be79de300b98bff8"
    );
    assert_eq!(
        identity.bundle.manifest.declared_content_hash,
        "328f5d9100c3e747dbac3654653744b1526a950d71396e9919762111044b8023"
    );
    assert_eq!(
        preview.report.authoritative_digest,
        "345e95c03f46a8dab866b7a946c7e66f23b9a3a6ae61dc1f0a74766eaa8dfde7"
    );
    assert_eq!(
        preview.plan.authoritative_digest,
        "6d1479168a225a379fb77aadd1a9aa097120f6e270a4cfb9e442c5c7715e581d"
    );
    assert_eq!(
        preview.authoritative_digest,
        "17d8c6713f80676b9bf7f781b2af16253d4bbb43cf0df9f732a6f0c2d472a66d"
    );
    assert_eq!(preview.report.status, CompatibilityStatus::Compatible);
    assert_eq!(
        preview.report.history_digest_before,
        snapshot.history_digest
    );
    assert_eq!(preview.report.history_digest_after, snapshot.history_digest);
    assert!(preview.report.changes.iter().all(|change| matches!(
        change.kind,
        ChangeKind::DisplayIdentity | ChangeKind::AssetReference
    )));
    assert!(verify_compatibility_preview_digest(&preview));

    let rejected = apply_pack_transaction(&snapshot, &preview, TransactionDecision::Reject)
        .expect("valid reject");
    assert_eq!(rejected.outcome, ApplicationOutcome::Rejected);
    assert_eq!(rejected.snapshot, snapshot);

    let applied = apply_pack_transaction(&snapshot, &preview, TransactionDecision::Apply)
        .expect("valid identity transaction");
    assert_eq!(
        applied.snapshot.resolved_state.authoritative_digest,
        "60560e8b8da9e008031940207c07123277cf521e126541e8de2fce119bc63f51"
    );
    assert_eq!(
        applied.snapshot.authoritative_digest,
        "61aa5a15492e91a530604b04fb4186cae1f04a0e24c4eaa5227b39091d3f3205"
    );
    assert_eq!(
        applied.authoritative_digest,
        "e83879bf9cd7c1039f8f11be855e22133a55cab8c6137dfc00ffac246a424463"
    );
    assert_eq!(applied.outcome, ApplicationOutcome::Applied);
    assert!(verify_application_result_digest(&applied));
    assert!(verify_save_snapshot_digest(&applied.snapshot));
    assert_eq!(applied.snapshot.history, snapshot.history);
    assert_eq!(applied.snapshot.history_digest, snapshot.history_digest);
    assert_eq!(
        applied
            .snapshot
            .history
            .iter()
            .map(|reference| reference.authoritative_result_digest.clone())
            .collect::<Vec<_>>(),
        original_result_digests
    );
    assert_eq!(
        applied
            .snapshot
            .resolved_state
            .programs
            .iter()
            .map(|program| program.id.clone())
            .collect::<Vec<_>>(),
        original_program_ids
    );
    assert_eq!(
        applied
            .snapshot
            .resolved_state
            .conferences
            .iter()
            .map(|conference| conference.id.clone())
            .collect::<Vec<_>>(),
        original_conference_ids
    );
    assert_eq!(
        applied.snapshot.resolved_state.programs[0].display_name,
        "Athens Bulldogs"
    );
    assert_eq!(
        applied.snapshot.resolved_state.programs[0]
            .logo
            .as_ref()
            .expect("logo")
            .relative_path,
        "logos/athens.svg"
    );
    assert_eq!(
        applied.snapshot.resolved_state.conferences[0].display_name,
        "Southeastern League"
    );

    let repeat = apply_pack_transaction(&applied.snapshot, &preview, TransactionDecision::Apply)
        .expect("idempotent application");
    assert_eq!(repeat.outcome, ApplicationOutcome::AlreadyApplied);
    assert_eq!(repeat.snapshot, applied.snapshot);
}

#[test]
fn import_validation_rejects_duplicates_traversal_dangling_references_and_hash_mismatches() {
    let identity = identity_import();

    let mut duplicate = identity.bundle.clone();
    if let PackContent::Overlay(content) = &mut duplicate.content {
        content
            .program_patches
            .push(content.program_patches[0].clone());
    }
    let duplicate = seal_pack(duplicate).expect("sealable invalid duplicate");
    assert!(validate_pack(&duplicate, &identity.observed_assets).is_err());

    let mut traversal = identity.bundle.clone();
    if let PackContent::Overlay(content) = &mut traversal.content {
        content.program_patches[0].logo = Some(Some(AssetReference {
            relative_path: "../escape.svg".to_owned(),
            expected_hash: content_hash("escape"),
        }));
    }
    traversal.manifest.assets[0] = AssetDescriptor {
        relative_path: "../escape.svg".to_owned(),
        content_hash: content_hash("escape"),
        kind: AssetKind::Logo,
    };
    let traversal = seal_pack(traversal).expect("sealable traversal fixture");
    let traversal_observations = vec![
        AssetObservation {
            relative_path: "../escape.svg".to_owned(),
            observed_hash: content_hash("escape"),
        },
        identity.observed_assets[1].clone(),
    ];
    assert!(validate_pack(&traversal, &traversal_observations).is_err());

    let dangling = display_override(
        "pck_dangling01",
        PackLayer::IdentityHistory,
        "pck_defaultbase",
        99,
        "Missing Program",
    );
    assert!(resolve_pack_layers(&base_import(), &[dangling]).is_err());

    let mut wrong_asset = identity.observed_assets.clone();
    wrong_asset[0].observed_hash = content_hash("wrong asset bytes");
    assert!(validate_pack(&identity.bundle, &wrong_asset).is_err());

    let mut tampered = identity.bundle.clone();
    tampered.manifest.author = "Tampered Author".to_owned();
    assert!(validate_pack(&tampered, &identity.observed_assets).is_err());

    let mut dangling_base = base_import().bundle;
    if let PackContent::Base(content) = &mut dangling_base.content {
        content.rivalries[0].program_ids[1] = program(99);
    }
    let dangling_base = seal_pack(dangling_base).expect("sealable dangling base");
    assert!(validate_pack(&dangling_base, &[]).is_err());
}

#[test]
fn ordered_layers_are_deterministic_and_same_layer_field_conflicts_are_rejected() {
    let base = base_import();
    let identity = display_override(
        "pck_layerone1",
        PackLayer::IdentityHistory,
        "pck_defaultbase",
        1,
        "Layer One",
    );
    let conflict = display_override(
        "pck_layertwo2",
        PackLayer::IdentityHistory,
        "pck_defaultbase",
        1,
        "Layer Two",
    );
    assert!(resolve_pack_layers(&base, &[identity.clone(), conflict]).is_err());

    let higher = display_override(
        "pck_userfinal1",
        PackLayer::UserOverride,
        "pck_layerone1",
        1,
        "User Final",
    );
    let resolved =
        resolve_pack_layers(&base, &[identity, higher]).expect("ordered higher-precedence layers");
    assert_eq!(resolved.programs[1].display_name, "User Final");
    assert!(verify_resolved_state_digest(&resolved));

    let sealed = base_import().bundle;
    let mut shuffled = sealed.clone();
    if let PackContent::Base(content) = &mut shuffled.content {
        content.programs.reverse();
        content.conferences.reverse();
        content.arenas.reverse();
    }
    let shuffled = seal_pack(shuffled).expect("canonical sealing");
    assert_eq!(shuffled, sealed);
}

#[test]
fn structural_changes_are_blocked_without_and_planned_with_a_declared_migration() {
    let snapshot = canonical_save();
    let structural = structural_import();
    let blocked =
        preview_pack_application(&snapshot, &structural, &[]).expect("blocked preview returned");
    assert_eq!(blocked.report.status, CompatibilityStatus::Blocked);
    assert!(blocked.plan.expected_state.is_none());
    assert!(apply_pack_transaction(&snapshot, &blocked, TransactionDecision::Apply).is_err());
    let rejected = apply_pack_transaction(&snapshot, &blocked, TransactionDecision::Reject)
        .expect("blocked plan can be rejected");
    assert_eq!(rejected.snapshot, snapshot);

    let migration = seal_migration(MigrationDeclaration {
        migration_id: "migration-conference-move".to_owned(),
        from_state_digest: snapshot.resolved_state.authoritative_digest.clone(),
        to_pack_id: structural.bundle.manifest.pack_id.clone(),
        allowed_change_kinds: vec![ChangeKind::ProgramConferenceMove],
        preserves_historical_ids: true,
        implementation_digest: content_hash("migration implementation"),
        declaration_digest: String::new(),
    })
    .expect("sealed migration");
    let migratable =
        preview_pack_application(&snapshot, &structural, &[migration]).expect("migration preview");
    assert_eq!(
        migratable.report.status,
        CompatibilityStatus::RequiresMigration
    );
    assert_eq!(
        migratable.report.migration_id.as_deref(),
        Some("migration-conference-move")
    );
    let applied = apply_pack_transaction(&snapshot, &migratable, TransactionDecision::Apply)
        .expect("migration-covered apply");
    assert_eq!(
        applied.snapshot.resolved_state.programs[0].conference_id,
        conference(1)
    );
    assert_eq!(applied.snapshot.history, snapshot.history);
    assert_eq!(applied.snapshot.history_digest, snapshot.history_digest);
}

#[test]
fn declared_migration_cannot_remove_an_entity_still_referenced_by_history() {
    let snapshot = canonical_save();
    let mut content = empty_overlay();
    content.removed_rivalry_ids.push(rivalry(0));
    content.removed_program_ids.push(program(0));
    let removal = PackImport {
        bundle: seal_pack(PackBundle {
            manifest: PackManifest {
                schema_version: PACK_SCHEMA_VERSION,
                pack_id: "pck_histremove".to_owned(),
                pack_version: "1.0.0".to_owned(),
                kind: PackKind::Override,
                layer: PackLayer::UserOverride,
                compatible_game_versions: vec!["0.1.0".to_owned()],
                parent_pack_id: Some("pck_defaultbase".to_owned()),
                author: "Commissioner".to_owned(),
                attribution: "Historical removal fixture".to_owned(),
                categories: vec![PackCategory::Programs, PackCategory::Rivalries],
                assets: Vec::new(),
                declared_content_hash: String::new(),
            },
            content: PackContent::Overlay(content),
        })
        .expect("sealed removal"),
        observed_assets: Vec::new(),
    };
    let migration = seal_migration(MigrationDeclaration {
        migration_id: "migration-history-removal".to_owned(),
        from_state_digest: snapshot.resolved_state.authoritative_digest.clone(),
        to_pack_id: removal.bundle.manifest.pack_id.clone(),
        allowed_change_kinds: vec![ChangeKind::RemoveProgram, ChangeKind::RemoveRivalry],
        preserves_historical_ids: true,
        implementation_digest: content_hash("history removal implementation"),
        declaration_digest: String::new(),
    })
    .expect("sealed migration");
    let preview = preview_pack_application(&snapshot, &removal, std::slice::from_ref(&migration))
        .expect("blocked compatibility preview");
    assert_eq!(preview.report.status, CompatibilityStatus::Blocked);
    assert!(preview.plan.expected_state.is_none());

    let history_free = seal_save_snapshot(SavePackSnapshot {
        schema_version: EDITOR_SCHEMA_VERSION,
        save_id: snapshot.save_id.clone(),
        resolved_state: snapshot.resolved_state.clone(),
        history: Vec::new(),
        history_digest: String::new(),
        authoritative_digest: String::new(),
    })
    .expect("history-free save");
    let mut re_signed =
        preview_pack_application(&history_free, &removal, &[migration]).expect("migration preview");
    assert_eq!(
        re_signed.report.status,
        CompatibilityStatus::RequiresMigration
    );
    re_signed.report.history_digest_before = snapshot.history_digest.clone();
    re_signed.report.history_digest_after = snapshot.history_digest.clone();
    re_signed.report.authoritative_digest.clear();
    re_signed.report.authoritative_digest =
        compatibility_report_digest(&re_signed.report).expect("re-signed report");
    re_signed.plan.expected_history_digest = snapshot.history_digest.clone();
    re_signed.plan.authoritative_digest.clear();
    re_signed.plan.authoritative_digest =
        transaction_plan_digest(&re_signed.plan).expect("re-signed plan");
    re_signed.authoritative_digest.clear();
    re_signed.authoritative_digest =
        compatibility_preview_digest(&re_signed).expect("re-signed preview");
    assert!(verify_compatibility_preview_digest(&re_signed));
    assert!(matches!(
        apply_pack_transaction(&snapshot, &re_signed, TransactionDecision::Apply),
        Err(sim_editor::EditorError::StalePreview(_))
    ));
}

#[test]
fn identity_export_round_trips_with_manifest_report_and_deterministic_digest() {
    let snapshot = canonical_save();
    let identity = identity_import();
    let preview = preview_pack_application(&snapshot, &identity, &[]).expect("identity preview");
    let applied = apply_pack_transaction(&snapshot, &preview, TransactionDecision::Apply)
        .expect("identity apply");
    let export = export_identity_pack(
        &snapshot.resolved_state,
        &applied.snapshot.resolved_state,
        &snapshot.history_digest,
        &ExportRequest {
            pack_id: "pck_exported01".to_owned(),
            pack_version: "1.0.0".to_owned(),
            author: "Exporter".to_owned(),
            attribution: "AS24 export".to_owned(),
            compatible_game_versions: vec!["0.1.0".to_owned()],
            parent_pack_id: "pck_defaultbase".to_owned(),
        },
    )
    .expect("valid identity export");
    assert_eq!(
        export.bundle.manifest.declared_content_hash,
        "89812e1150bdd94305b94c2975391d3cd03ebc896a9cf314719d418f287f0907"
    );
    assert_eq!(
        export.migration_report.authoritative_digest,
        "f255222db2b7736a76cd38b2e33469f77095c9ed7744e5a3ef3efe1b3107ceac"
    );
    assert_eq!(
        export.authoritative_digest,
        "cdc28d0c75a57311605d7ebbe3fc79a9ec3dbcf39278df3f9822d73503f1b157"
    );
    assert!(verify_pack_export_digest(&export));
    assert_eq!(
        export.migration_report.status,
        CompatibilityStatus::Compatible
    );
    assert_eq!(
        export.migration_report.history_digest_before,
        snapshot.history_digest
    );
    assert_eq!(
        export.migration_report.history_digest_after,
        snapshot.history_digest
    );
    let decoded: PackBundle =
        serde_json::from_str(&export.canonical_json).expect("round-trip pack JSON");
    assert_eq!(decoded, export.bundle);
    assert_eq!(
        canonical_pack_json(&decoded).expect("canonical JSON"),
        export.canonical_json
    );
    let observations = decoded
        .manifest
        .assets
        .iter()
        .map(|asset| AssetObservation {
            relative_path: asset.relative_path.clone(),
            observed_hash: asset.content_hash.clone(),
        })
        .collect::<Vec<_>>();
    validate_pack(&decoded, &observations).expect("round-trip validates");
    let exported_import = PackImport {
        bundle: decoded,
        observed_assets: observations,
    };
    let exported_preview =
        preview_pack_application(&snapshot, &exported_import, &[]).expect("exported pack preview");
    let exported_apply =
        apply_pack_transaction(&snapshot, &exported_preview, TransactionDecision::Apply)
            .expect("exported pack applies");
    assert_eq!(
        exported_apply.snapshot.resolved_state.programs,
        applied.snapshot.resolved_state.programs
    );
    assert_eq!(
        exported_apply.snapshot.resolved_state.conferences,
        applied.snapshot.resolved_state.conferences
    );
    assert_eq!(exported_apply.snapshot.history, snapshot.history);
    assert_eq!(
        exported_apply
            .snapshot
            .history
            .iter()
            .map(|reference| &reference.authoritative_result_digest)
            .collect::<BTreeSet<_>>(),
        snapshot
            .history
            .iter()
            .map(|reference| &reference.authoritative_result_digest)
            .collect::<BTreeSet<_>>()
    );
}

#[test]
fn bounded_json_probe_reports_future_unknown_and_oversized_payloads_without_mutation() {
    let base = base_import();
    let canonical = canonical_pack_json(&base.bundle).expect("canonical base JSON");
    let supported = preview_pack_json(canonical.as_bytes());
    assert_eq!(supported.status, JsonCompatibilityStatus::Supported);
    assert_eq!(
        import_pack_json(canonical.as_bytes(), &[]).expect("bounded import"),
        base
    );

    let mut unknown: serde_json::Value =
        serde_json::from_str(&canonical).expect("parse canonical pack");
    unknown["manifest"]["unexpectedCurrentField"] = json!(true);
    let unknown = serde_json::to_vec(&unknown).expect("unknown-field JSON");
    assert_eq!(
        preview_pack_json(&unknown).status,
        JsonCompatibilityStatus::Invalid
    );
    assert!(import_pack_json(&unknown, &[]).is_err());

    let mut future: serde_json::Value =
        serde_json::from_str(&canonical).expect("parse canonical pack");
    future["manifest"]["schemaVersion"] = json!(PACK_SCHEMA_VERSION + 1);
    future["manifest"]["futureOnly"] = json!({"preserved": true});
    let future = serde_json::to_vec(&future).expect("future JSON");
    let future_preview = preview_pack_json(&future);
    assert_eq!(future_preview.status, JsonCompatibilityStatus::FutureSchema);
    assert_eq!(
        future_preview.declared_schema_version,
        Some(PACK_SCHEMA_VERSION + 1)
    );
    assert!(import_pack_json(&future, &[]).is_err());
    assert_eq!(base, base_import());

    let oversized = vec![b' '; MAX_PACK_JSON_BYTES + 1];
    assert_eq!(
        preview_pack_json(&oversized).status,
        JsonCompatibilityStatus::Oversized
    );
    assert!(import_pack_json(&oversized, &[]).is_err());

    let mut nested = json!(null);
    for _ in 0..=sim_editor::MAX_PACK_JSON_DEPTH {
        nested = json!({"nested": nested});
    }
    let mut deep: serde_json::Value =
        serde_json::from_str(&canonical).expect("parse canonical pack");
    deep["manifest"]["nested"] = nested;
    assert_eq!(
        preview_pack_json(&serde_json::to_vec(&deep).expect("deep JSON")).status,
        JsonCompatibilityStatus::Invalid
    );
}

#[test]
fn layer_graph_reports_duplicate_ids_and_parent_cycles_before_application() {
    let base = base_import();
    let duplicate_one = display_override(
        "pck_duplicate1",
        PackLayer::IdentityHistory,
        "pck_defaultbase",
        0,
        "First",
    );
    let duplicate_two = display_override(
        "pck_duplicate1",
        PackLayer::IdentityHistory,
        "pck_defaultbase",
        1,
        "Second",
    );
    let duplicate_error = resolve_pack_layers(&base, &[duplicate_one, duplicate_two])
        .expect_err("duplicate layer ID");
    assert!(
        duplicate_error
            .to_string()
            .contains("duplicate pack layer ID")
    );

    let cycle_one = display_override(
        "pck_cycleone1",
        PackLayer::IdentityHistory,
        "pck_cycletwo2",
        0,
        "Cycle One",
    );
    let cycle_two = display_override(
        "pck_cycletwo2",
        PackLayer::IdentityHistory,
        "pck_cycleone1",
        1,
        "Cycle Two",
    );
    let cycle_error =
        resolve_pack_layers(&base, &[cycle_one, cycle_two]).expect_err("parent cycle");
    assert!(cycle_error.to_string().contains("parent cycle"));
}

#[test]
fn history_unknown_ids_duplicate_rivalries_and_non_logo_bindings_are_rejected() {
    let mut snapshot = canonical_save();
    snapshot.history[0].program_ids[0] = program(99);
    assert!(seal_save_snapshot(snapshot).is_err());

    let base = base_import();
    let mut duplicate_pair = base.bundle.clone();
    if let PackContent::Base(content) = &mut duplicate_pair.content {
        content.rivalries.push(RivalryDefinition {
            id: rivalry(1),
            display_name: "Duplicate Pair".to_owned(),
            program_ids: [program(2), program(0)],
        });
    }
    let duplicate_pair = seal_pack(duplicate_pair).expect("sealed duplicate rivalry fixture");
    assert!(validate_pack(&duplicate_pair, &[]).is_err());

    let identity = identity_import();
    let mut wrong_kind = identity.bundle.clone();
    wrong_kind.manifest.assets[0].kind = AssetKind::Portrait;
    let wrong_kind = seal_pack(wrong_kind).expect("sealed wrong-kind fixture");
    assert!(validate_pack(&wrong_kind, &identity.observed_assets).is_err());
}

#[test]
fn roster_and_coach_reference_sidecar_enforces_unique_cross_entity_bindings() {
    let state = resolve_pack_layers(&base_import(), &[]).expect("base state");
    let references = seal_roster_coach_references(RosterCoachReferenceSet {
        schema_version: EDITOR_SCHEMA_VERSION,
        coaches: vec![
            CoachProgramReference {
                coach_id: coach(1),
                program_id: program(0),
            },
            CoachProgramReference {
                coach_id: coach(2),
                program_id: program(1),
            },
        ],
        players: vec![
            PlayerRosterReference {
                player_id: player(1),
                program_id: program(0),
                coach_id: Some(coach(1)),
            },
            PlayerRosterReference {
                player_id: player(2),
                program_id: program(1),
                coach_id: Some(coach(2)),
            },
        ],
        authoritative_digest: String::new(),
    })
    .expect("sealed references");
    validate_roster_coach_references(&state, &references).expect("valid references");

    let mut categorized = base_import().bundle;
    categorized
        .manifest
        .categories
        .extend([PackCategory::Coaches, PackCategory::Rosters]);
    validate_pack_reference_contract(&categorized, &state, Some(&references))
        .expect("manifest reference contract");

    let mut duplicate_player = references.clone();
    duplicate_player.players[1].player_id = duplicate_player.players[0].player_id.clone();
    let duplicate_player =
        seal_roster_coach_references(duplicate_player).expect("sealed duplicate assignment");
    assert!(validate_roster_coach_references(&state, &duplicate_player).is_err());

    let mut cross_program = references.clone();
    cross_program.players[0].program_id = program(1);
    let cross_program =
        seal_roster_coach_references(cross_program).expect("sealed cross-program fixture");
    assert!(validate_roster_coach_references(&state, &cross_program).is_err());

    assert!(validate_pack_reference_contract(&categorized, &state, None).is_err());
}

#[test]
fn re_signed_preview_cannot_substitute_state_not_derived_from_its_pack() {
    let snapshot = canonical_save();
    let identity = identity_import();
    let mut preview =
        preview_pack_application(&snapshot, &identity, &[]).expect("identity preview");
    let expected = preview
        .plan
        .expected_state
        .as_mut()
        .expect("expected state");
    expected.programs[0].display_name = "Injected Identity".to_owned();
    expected.authoritative_digest.clear();
    expected.authoritative_digest =
        resolved_state_digest(expected).expect("re-signed state digest");
    preview.report.proposed_state_digest = Some(expected.authoritative_digest.clone());
    preview.report.authoritative_digest.clear();
    preview.report.authoritative_digest =
        compatibility_report_digest(&preview.report).expect("re-signed report");
    preview.plan.authoritative_digest.clear();
    preview.plan.authoritative_digest =
        transaction_plan_digest(&preview.plan).expect("re-signed plan");
    preview.authoritative_digest.clear();
    preview.authoritative_digest =
        compatibility_preview_digest(&preview).expect("re-signed preview");
    assert!(verify_compatibility_preview_digest(&preview));
    assert!(matches!(
        apply_pack_transaction(&snapshot, &preview, TransactionDecision::Apply),
        Err(sim_editor::EditorError::StalePreview(_))
    ));
}

#[test]
fn re_signed_preview_cannot_substitute_or_weaken_its_migration_declaration() {
    let snapshot = canonical_save();
    let structural = structural_import();
    let migration = seal_migration(MigrationDeclaration {
        migration_id: "migration-resigned".to_owned(),
        from_state_digest: snapshot.resolved_state.authoritative_digest.clone(),
        to_pack_id: structural.bundle.manifest.pack_id.clone(),
        allowed_change_kinds: vec![ChangeKind::ProgramConferenceMove],
        preserves_historical_ids: true,
        implementation_digest: content_hash("migration implementation"),
        declaration_digest: String::new(),
    })
    .expect("sealed migration");
    let mut preview =
        preview_pack_application(&snapshot, &structural, &[migration]).expect("migration preview");

    let mut weakened = preview
        .plan
        .migration_declaration
        .clone()
        .expect("embedded declaration");
    weakened.preserves_historical_ids = false;
    preview.plan.migration_declaration =
        Some(seal_migration(weakened).expect("re-signed weakened declaration"));
    preview.plan.authoritative_digest.clear();
    preview.plan.authoritative_digest =
        transaction_plan_digest(&preview.plan).expect("re-signed plan");
    preview.authoritative_digest.clear();
    preview.authoritative_digest =
        compatibility_preview_digest(&preview).expect("re-signed preview");

    assert!(verify_compatibility_preview_digest(&preview));
    assert!(matches!(
        apply_pack_transaction(&snapshot, &preview, TransactionDecision::Apply),
        Err(sim_editor::EditorError::StalePreview(_))
    ));
}

#[test]
fn pack_digest_is_stable_across_many_collection_permutations() {
    let expected = base_import().bundle;
    let PackContent::Base(expected_content) = &expected.content else {
        panic!("base fixture content");
    };
    for rotation in 0..expected_content.programs.len() {
        let mut permuted = expected.clone();
        permuted.manifest.categories.reverse();
        if let PackContent::Base(content) = &mut permuted.content {
            content.programs.rotate_left(rotation);
            content.conferences.reverse();
            content.arenas.rotate_right(rotation % 2);
            content.rivalries.reverse();
        }
        assert_eq!(
            seal_pack(permuted).expect("canonical permutation"),
            expected
        );
    }
}

#[test]
fn identity_location_changes_match_preview_and_export_semantics() {
    let snapshot = canonical_save();
    let mut location = display_override(
        "pck_location01",
        PackLayer::IdentityHistory,
        "pck_defaultbase",
        0,
        "Location 0",
    );
    let PackContent::Overlay(content) = &mut location.bundle.content else {
        panic!("identity overlay");
    };
    content.program_patches[0].display_name = None;
    content.program_patches[0].location_name = Some("New Athens".to_owned());
    location.bundle = seal_pack(location.bundle).expect("sealed location identity");

    validate_pack(&location.bundle, &[]).expect("location is display identity");
    let preview =
        preview_pack_application(&snapshot, &location, &[]).expect("location identity preview");
    assert_eq!(preview.report.status, CompatibilityStatus::Compatible);
    assert!(preview.report.changes.iter().all(|change| {
        matches!(
            change.kind,
            ChangeKind::DisplayIdentity | ChangeKind::AssetReference
        )
    }));
}

#[test]
fn migration_that_disclaims_history_preservation_cannot_authorize_structure() {
    let snapshot = canonical_save();
    let structural = structural_import();
    let migration = seal_migration(MigrationDeclaration {
        migration_id: "migration-no-history".to_owned(),
        from_state_digest: snapshot.resolved_state.authoritative_digest.clone(),
        to_pack_id: structural.bundle.manifest.pack_id.clone(),
        allowed_change_kinds: vec![ChangeKind::ProgramConferenceMove],
        preserves_historical_ids: false,
        implementation_digest: content_hash("untrusted migration implementation"),
        declaration_digest: String::new(),
    })
    .expect("sealed declaration");

    let preview =
        preview_pack_application(&snapshot, &structural, &[migration]).expect("blocked preview");
    assert_eq!(preview.report.status, CompatibilityStatus::Blocked);
    assert_eq!(preview.plan.action, sim_editor::PlanAction::Reject);
}

#[test]
fn overlays_reject_ambiguous_add_remove_and_unbounded_removal_sets() {
    let mut collision = empty_overlay();
    collision.added_programs.push(program_definition(4, 0));
    collision.removed_program_ids.push(program(4));
    let collision = seal_pack(PackBundle {
        manifest: PackManifest {
            schema_version: PACK_SCHEMA_VERSION,
            pack_id: "pck_collision1".to_owned(),
            pack_version: "1.0.0".to_owned(),
            kind: PackKind::Override,
            layer: PackLayer::UserOverride,
            compatible_game_versions: vec!["0.1.0".to_owned()],
            parent_pack_id: Some("pck_defaultbase".to_owned()),
            author: "Tester".to_owned(),
            attribution: "Collision fixture".to_owned(),
            categories: vec![PackCategory::Programs],
            assets: Vec::new(),
            declared_content_hash: String::new(),
        },
        content: PackContent::Overlay(collision),
    })
    .expect("sealed collision");
    assert!(validate_pack(&collision, &[]).is_err());

    let mut oversized = empty_overlay();
    oversized.removed_program_ids = (0..=1_000).map(program).collect();
    let oversized = seal_pack(PackBundle {
        manifest: PackManifest {
            schema_version: PACK_SCHEMA_VERSION,
            pack_id: "pck_removals01".to_owned(),
            pack_version: "1.0.0".to_owned(),
            kind: PackKind::Override,
            layer: PackLayer::UserOverride,
            compatible_game_versions: vec!["0.1.0".to_owned()],
            parent_pack_id: Some("pck_defaultbase".to_owned()),
            author: "Tester".to_owned(),
            attribution: "Removal bound fixture".to_owned(),
            categories: vec![PackCategory::Programs],
            assets: Vec::new(),
            declared_content_hash: String::new(),
        },
        content: PackContent::Overlay(oversized),
    })
    .expect("sealed oversized removal list");
    assert!(validate_pack(&oversized, &[]).is_err());

    let mut missing = empty_overlay();
    missing.removed_rivalry_ids.push(rivalry(999));
    let missing = PackImport {
        bundle: seal_pack(PackBundle {
            manifest: PackManifest {
                schema_version: PACK_SCHEMA_VERSION,
                pack_id: "pck_missingrm1".to_owned(),
                pack_version: "1.0.0".to_owned(),
                kind: PackKind::Override,
                layer: PackLayer::UserOverride,
                compatible_game_versions: vec!["0.1.0".to_owned()],
                parent_pack_id: Some("pck_defaultbase".to_owned()),
                author: "Tester".to_owned(),
                attribution: "Missing removal target fixture".to_owned(),
                categories: vec![PackCategory::Rivalries],
                assets: Vec::new(),
                declared_content_hash: String::new(),
            },
            content: PackContent::Overlay(missing),
        })
        .expect("sealed missing removal target"),
        observed_assets: Vec::new(),
    };
    assert!(matches!(
        preview_pack_application(&canonical_save(), &missing, &[]),
        Err(sim_editor::EditorError::ReferentialIntegrity(_))
    ));
}
