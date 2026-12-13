use std::collections::{BTreeMap, BTreeSet};

use crate::{
    ApplicationOutcome, ApplicationResult, AppliedPack, AssetDescriptor, AssetKind,
    AssetObservation, BasePackContent, ChangeKind, CompatibilityDiagnostic, CompatibilityPreview,
    CompatibilityReport, CompatibilityStatus, DiagnosticSeverity, EditorError, ExportRequest,
    HistoricalReference, MAX_PACK_JSON_BYTES, MigrationDeclaration, OverlayPackContent, PackBundle,
    PackCategory, PackChange, PackContent, PackExport, PackImport, PackKind, PackLayer,
    PackManifest, PackTransactionPlan, PlanAction, ProgramPatch, ResolvedPackState,
    SavePackSnapshot, TransactionDecision, canonical_pack_json, digest, seal_pack, valid_hash,
    validate_migration, validate_pack, validate_pack_id,
};

const STATE_DIGEST_DOMAIN: &str = "cbb-dynasty/editor-resolved-state/v1";
const HISTORY_DIGEST_DOMAIN: &str = "cbb-dynasty/editor-history-references/v1";
const SAVE_DIGEST_DOMAIN: &str = "cbb-dynasty/editor-save-snapshot/v1";
const REPORT_DIGEST_DOMAIN: &str = "cbb-dynasty/editor-compatibility-report/v1";
const PLAN_DIGEST_DOMAIN: &str = "cbb-dynasty/editor-transaction-plan/v1";
const PREVIEW_DIGEST_DOMAIN: &str = "cbb-dynasty/editor-compatibility-preview/v1";
const APPLICATION_DIGEST_DOMAIN: &str = "cbb-dynasty/editor-application-result/v1";
const EXPORT_DIGEST_DOMAIN: &str = "cbb-dynasty/editor-pack-export/v1";
const SUPPORTED_GAME_VERSION: &str = "0.1.0";

pub fn resolve_pack_layers(
    base: &PackImport,
    layers: &[PackImport],
) -> Result<ResolvedPackState, EditorError> {
    validate_pack(&base.bundle, &base.observed_assets)?;
    if base.bundle.manifest.kind != PackKind::Base
        || !matches!(
            base.bundle.manifest.layer,
            PackLayer::EngineBaseline | PackLayer::DefaultUniverse
        )
    {
        return Err(EditorError::InvalidPack(
            "layer resolution requires a base pack at a base precedence".to_owned(),
        ));
    }
    validate_game_version(&base.bundle)?;
    validate_layer_graph(&base.bundle, layers)?;
    let PackContent::Base(content) = &base.bundle.content else {
        return Err(EditorError::InvalidPack(
            "base pack content envelope is invalid".to_owned(),
        ));
    };
    let mut state = ResolvedPackState {
        schema_version: crate::EDITOR_SCHEMA_VERSION,
        programs: content.programs.clone(),
        conferences: content.conferences.clone(),
        arenas: content.arenas.clone(),
        rivalries: content.rivalries.clone(),
        applied_packs: vec![applied_pack(&base.bundle)],
        authoritative_digest: String::new(),
    };
    canonicalize_state(&mut state);
    state.authoritative_digest = resolved_state_digest(&state)?;
    validate_resolved_state(&state)?;

    let mut previous_layer = base.bundle.manifest.layer;
    let mut applied_ids = BTreeSet::from([base.bundle.manifest.pack_id.clone()]);
    let mut fields_by_layer = BTreeMap::<(PackLayer, String), String>::new();
    for import in layers {
        validate_pack(&import.bundle, &import.observed_assets)?;
        validate_game_version(&import.bundle)?;
        if import.bundle.manifest.kind == PackKind::Base
            || import.bundle.manifest.layer < previous_layer
        {
            return Err(EditorError::LayerConflict(
                "layers must be nondecreasing and may contain only overlays after base".to_owned(),
            ));
        }
        let parent = import
            .bundle
            .manifest
            .parent_pack_id
            .as_ref()
            .ok_or_else(|| {
                EditorError::LayerConflict("overlay pack must declare a parent pack".to_owned())
            })?;
        if !applied_ids.contains(parent) {
            return Err(EditorError::LayerConflict(format!(
                "parent pack {parent} has not been applied"
            )));
        }
        for field in touched_fields(&import.bundle)? {
            let key = (import.bundle.manifest.layer, field.clone());
            if let Some(previous_pack) =
                fields_by_layer.insert(key, import.bundle.manifest.pack_id.clone())
            {
                return Err(EditorError::LayerConflict(format!(
                    "packs {previous_pack} and {} both modify {field} at the same layer",
                    import.bundle.manifest.pack_id
                )));
            }
        }
        state = apply_bundle_to_state(&state, &import.bundle)?;
        previous_layer = import.bundle.manifest.layer;
        applied_ids.insert(import.bundle.manifest.pack_id.clone());
    }
    Ok(state)
}

pub fn seal_save_snapshot(mut snapshot: SavePackSnapshot) -> Result<SavePackSnapshot, EditorError> {
    canonicalize_history(&mut snapshot.history);
    snapshot.history_digest = history_references_digest(&snapshot.history)?;
    snapshot.authoritative_digest.clear();
    snapshot.authoritative_digest = save_snapshot_digest(&snapshot)?;
    validate_save_snapshot(&snapshot)?;
    Ok(snapshot)
}

pub fn validate_save_snapshot(snapshot: &SavePackSnapshot) -> Result<(), EditorError> {
    if snapshot.schema_version != crate::EDITOR_SCHEMA_VERSION {
        return Err(EditorError::UnsupportedSchema(snapshot.schema_version));
    }
    validate_resolved_state(&snapshot.resolved_state)?;
    let references = snapshot
        .history
        .iter()
        .map(|reference| reference.reference_id.as_str())
        .collect::<BTreeSet<_>>();
    if references.len() != snapshot.history.len() {
        return Err(EditorError::InvalidPack(
            "history reference IDs must be unique".to_owned(),
        ));
    }
    let program_ids = snapshot
        .resolved_state
        .programs
        .iter()
        .map(|program| &program.id)
        .collect::<BTreeSet<_>>();
    let conference_ids = snapshot
        .resolved_state
        .conferences
        .iter()
        .map(|conference| &conference.id)
        .collect::<BTreeSet<_>>();
    for reference in &snapshot.history {
        crate::validation::validate_text(&reference.reference_id, "history reference ID", 128)?;
        if reference.program_ids.is_empty()
            || reference.program_ids.len() > 128
            || reference.conference_ids.len() > 64
            || !valid_hash(&reference.authoritative_result_digest)
            || reference.program_ids.iter().collect::<BTreeSet<_>>().len()
                != reference.program_ids.len()
            || reference
                .conference_ids
                .iter()
                .collect::<BTreeSet<_>>()
                .len()
                != reference.conference_ids.len()
        {
            return Err(EditorError::InvalidPack(
                "history reference identity or digest is invalid".to_owned(),
            ));
        }
        if reference
            .program_ids
            .iter()
            .any(|program_id| !program_ids.contains(program_id))
            || reference
                .conference_ids
                .iter()
                .any(|conference_id| !conference_ids.contains(conference_id))
        {
            return Err(EditorError::ReferentialIntegrity(format!(
                "history reference {} contains an unknown stable entity ID",
                reference.reference_id
            )));
        }
    }
    if snapshot.history_digest != history_references_digest(&snapshot.history)?
        || snapshot.authoritative_digest != save_snapshot_digest(snapshot)?
    {
        return Err(EditorError::HashMismatch(
            "save or history digest does not verify".to_owned(),
        ));
    }
    Ok(())
}

pub fn preview_pack_application(
    snapshot: &SavePackSnapshot,
    import: &PackImport,
    migrations: &[MigrationDeclaration],
) -> Result<CompatibilityPreview, EditorError> {
    validate_save_snapshot(snapshot)?;
    validate_pack(&import.bundle, &import.observed_assets)?;
    validate_game_version(&import.bundle)?;
    if import.bundle.manifest.kind == PackKind::Base {
        return Err(EditorError::InvalidPack(
            "an existing save accepts only explicit overlay packs".to_owned(),
        ));
    }
    if snapshot
        .resolved_state
        .applied_packs
        .iter()
        .any(|pack| pack.pack_id == import.bundle.manifest.pack_id)
    {
        return Err(EditorError::LayerConflict(format!(
            "pack {} is already present in this save",
            import.bundle.manifest.pack_id
        )));
    }
    let parent = import
        .bundle
        .manifest
        .parent_pack_id
        .as_ref()
        .ok_or_else(|| EditorError::InvalidPack("overlay pack has no parent".to_owned()))?;
    if !snapshot
        .resolved_state
        .applied_packs
        .iter()
        .any(|pack| &pack.pack_id == parent)
    {
        return Err(EditorError::LayerConflict(
            "overlay parent is absent from the save snapshot".to_owned(),
        ));
    }
    if snapshot
        .resolved_state
        .applied_packs
        .last()
        .is_some_and(|pack| import.bundle.manifest.layer < pack.layer)
    {
        return Err(EditorError::LayerConflict(
            "pack precedence is lower than an already applied layer".to_owned(),
        ));
    }
    let proposed = apply_bundle_to_state(&snapshot.resolved_state, &import.bundle)?;
    let changes = diff_states(&snapshot.resolved_state, &proposed);
    if changes.is_empty() {
        return Err(EditorError::InvalidPack(
            "overlay produces no effective changes".to_owned(),
        ));
    }
    let structural = changes
        .iter()
        .filter(|change| is_structural(change.kind))
        .map(|change| change.kind)
        .collect::<BTreeSet<_>>();
    let referenced_ids = snapshot
        .history
        .iter()
        .flat_map(|reference| {
            reference
                .program_ids
                .iter()
                .map(ToString::to_string)
                .chain(reference.conference_ids.iter().map(ToString::to_string))
        })
        .collect::<BTreeSet<_>>();
    let removes_historical_id = changes.iter().any(|change| {
        matches!(
            change.kind,
            ChangeKind::RemoveProgram | ChangeKind::RemoveConference
        ) && referenced_ids.contains(&change.entity_id)
    });
    let migration = if structural.is_empty() {
        None
    } else {
        migrations
            .iter()
            .find(|migration| {
                validate_migration(migration).is_ok()
                    && migration.preserves_historical_ids
                    && migration.from_state_digest == snapshot.resolved_state.authoritative_digest
                    && migration.to_pack_id == import.bundle.manifest.pack_id
                    && structural
                        .iter()
                        .all(|kind| migration.allowed_change_kinds.contains(kind))
                    && !removes_historical_id
            })
            .cloned()
    };
    let (status, action, diagnostics, selected_migration, expected_state) = if structural.is_empty()
    {
        (
            CompatibilityStatus::Compatible,
            PlanAction::ApplyIdentity,
            vec![diagnostic(
                DiagnosticSeverity::Warning,
                "stable-ids-preserved",
                "Display identity and asset references change while stable entity IDs and historical result facts remain unchanged.",
                changes
                    .iter()
                    .map(|change| change.entity_id.clone())
                    .collect(),
            )],
            None,
            Some(proposed),
        )
    } else if let Some(migration) = migration {
        (
            CompatibilityStatus::RequiresMigration,
            PlanAction::ApplyWithMigration,
            vec![diagnostic(
                DiagnosticSeverity::Warning,
                "declared-migration-required",
                "Structural changes are covered by a declared migration and must run in the persistence transaction.",
                changes
                    .iter()
                    .map(|change| change.entity_id.clone())
                    .collect(),
            )],
            Some(migration),
            Some(proposed),
        )
    } else {
        (
            CompatibilityStatus::Blocked,
            PlanAction::Reject,
            vec![diagnostic(
                DiagnosticSeverity::Error,
                "structural-change-blocked",
                "Structural changes cannot be applied to this save without a matching declared migration.",
                changes
                    .iter()
                    .map(|change| change.entity_id.clone())
                    .collect(),
            )],
            None,
            None,
        )
    };
    let migration_id = selected_migration
        .as_ref()
        .map(|migration| migration.migration_id.clone());
    let proposed_state_digest = expected_state
        .as_ref()
        .map(|state| state.authoritative_digest.clone());
    let mut report = CompatibilityReport {
        status,
        pack_id: import.bundle.manifest.pack_id.clone(),
        base_state_digest: snapshot.resolved_state.authoritative_digest.clone(),
        proposed_state_digest,
        history_digest_before: snapshot.history_digest.clone(),
        history_digest_after: snapshot.history_digest.clone(),
        changes,
        diagnostics,
        migration_id: migration_id.clone(),
        authoritative_digest: String::new(),
    };
    report.authoritative_digest = compatibility_report_digest(&report)?;
    let mut plan = PackTransactionPlan {
        plan_id: plan_id(snapshot, &import.bundle)?,
        action,
        pack: import.bundle.clone(),
        base_state_digest: snapshot.resolved_state.authoritative_digest.clone(),
        expected_state,
        expected_history_digest: snapshot.history_digest.clone(),
        migration_id,
        migration_declaration: selected_migration,
        authoritative_digest: String::new(),
    };
    plan.authoritative_digest = transaction_plan_digest(&plan)?;
    let mut preview = CompatibilityPreview {
        schema_version: crate::EDITOR_SCHEMA_VERSION,
        report,
        plan,
        authoritative_digest: String::new(),
    };
    preview.authoritative_digest = compatibility_preview_digest(&preview)?;
    Ok(preview)
}

pub fn apply_pack_transaction(
    snapshot: &SavePackSnapshot,
    preview: &CompatibilityPreview,
    decision: TransactionDecision,
) -> Result<ApplicationResult, EditorError> {
    validate_save_snapshot(snapshot)?;
    validate_preview(preview)?;
    if snapshot.history_digest != preview.plan.expected_history_digest
        || snapshot.history_digest != preview.report.history_digest_before
    {
        return Err(EditorError::StalePreview(
            "history changed after preview".to_owned(),
        ));
    }
    if decision == TransactionDecision::Reject {
        return application_result(
            ApplicationOutcome::Rejected,
            snapshot.clone(),
            preview.plan.authoritative_digest.clone(),
        );
    }
    if preview.plan.action == PlanAction::Reject {
        return Err(EditorError::ApplicationBlocked(
            "preview explicitly rejects this pack".to_owned(),
        ));
    }
    let claimed_observations = preview
        .plan
        .pack
        .manifest
        .assets
        .iter()
        .map(|asset| AssetObservation {
            relative_path: asset.relative_path.clone(),
            observed_hash: asset.content_hash.clone(),
        })
        .collect::<Vec<_>>();
    validate_pack(&preview.plan.pack, &claimed_observations)?;
    let parent = preview
        .plan
        .pack
        .manifest
        .parent_pack_id
        .as_ref()
        .ok_or_else(|| EditorError::StalePreview("transaction pack has no parent".to_owned()))?;
    if !snapshot
        .resolved_state
        .applied_packs
        .iter()
        .any(|pack| &pack.pack_id == parent)
        || snapshot
            .resolved_state
            .applied_packs
            .last()
            .is_some_and(|pack| preview.plan.pack.manifest.layer < pack.layer)
    {
        return Err(EditorError::StalePreview(
            "transaction pack parent or layer precedence no longer matches".to_owned(),
        ));
    }
    let expected_state = preview.plan.expected_state.as_ref().ok_or_else(|| {
        EditorError::ApplicationBlocked("apply plan has no expected state".to_owned())
    })?;
    if snapshot.resolved_state.authoritative_digest == expected_state.authoritative_digest
        && snapshot
            .resolved_state
            .applied_packs
            .iter()
            .any(|pack| pack.pack_id == preview.plan.pack.manifest.pack_id)
    {
        return application_result(
            ApplicationOutcome::AlreadyApplied,
            snapshot.clone(),
            preview.plan.authoritative_digest.clone(),
        );
    }
    if snapshot.resolved_state.authoritative_digest != preview.plan.base_state_digest {
        return Err(EditorError::StalePreview(
            "resolved pack state changed after preview".to_owned(),
        ));
    }
    let derived_state = apply_bundle_to_state(&snapshot.resolved_state, &preview.plan.pack)?;
    let derived_changes = diff_states(&snapshot.resolved_state, &derived_state);
    let structural_changes = derived_changes
        .iter()
        .filter(|change| is_structural(change.kind))
        .collect::<Vec<_>>();
    let referenced_ids = snapshot
        .history
        .iter()
        .flat_map(|reference| {
            reference
                .program_ids
                .iter()
                .map(ToString::to_string)
                .chain(reference.conference_ids.iter().map(ToString::to_string))
        })
        .collect::<BTreeSet<_>>();
    let removes_historical_id = structural_changes.iter().any(|change| {
        matches!(
            change.kind,
            ChangeKind::RemoveProgram | ChangeKind::RemoveConference
        ) && referenced_ids.contains(&change.entity_id)
    });
    let migration_matches = preview
        .plan
        .migration_declaration
        .as_ref()
        .is_some_and(|migration| {
            validate_migration(migration).is_ok()
                && migration.preserves_historical_ids
                && migration.from_state_digest == snapshot.resolved_state.authoritative_digest
                && migration.to_pack_id == preview.plan.pack.manifest.pack_id
                && preview.plan.migration_id.as_deref() == Some(migration.migration_id.as_str())
                && preview.report.migration_id == preview.plan.migration_id
                && !removes_historical_id
                && structural_changes
                    .iter()
                    .all(|change| migration.allowed_change_kinds.contains(&change.kind))
        });
    let identity_shape = structural_changes.is_empty()
        && preview.plan.action == PlanAction::ApplyIdentity
        && preview.report.status == CompatibilityStatus::Compatible
        && preview.plan.migration_id.is_none()
        && preview.plan.migration_declaration.is_none()
        && preview.report.migration_id.is_none();
    let migration_shape = !structural_changes.is_empty()
        && preview.plan.action == PlanAction::ApplyWithMigration
        && preview.report.status == CompatibilityStatus::RequiresMigration
        && migration_matches;
    if &derived_state != expected_state
        || derived_changes != preview.report.changes
        || preview.report.proposed_state_digest.as_deref()
            != Some(derived_state.authoritative_digest.as_str())
        || (!identity_shape && !migration_shape)
    {
        return Err(EditorError::StalePreview(
            "transaction plan does not reproduce its pack, changes, or compatibility class"
                .to_owned(),
        ));
    }
    let mut updated = snapshot.clone();
    updated.resolved_state = expected_state.clone();
    updated.authoritative_digest.clear();
    updated.authoritative_digest = save_snapshot_digest(&updated)?;
    validate_save_snapshot(&updated)?;
    application_result(
        ApplicationOutcome::Applied,
        updated,
        preview.plan.authoritative_digest.clone(),
    )
}

pub fn export_identity_pack(
    before: &ResolvedPackState,
    after: &ResolvedPackState,
    history_digest: &str,
    request: &ExportRequest,
) -> Result<PackExport, EditorError> {
    validate_resolved_state(before)?;
    validate_resolved_state(after)?;
    if !valid_hash(history_digest) {
        return Err(EditorError::InvalidPack(
            "export history digest is invalid".to_owned(),
        ));
    }
    validate_pack_id(&request.pack_id)?;
    validate_pack_id(&request.parent_pack_id)?;
    let changes = diff_states(before, after);
    if changes.is_empty() || changes.iter().any(|change| is_structural(change.kind)) {
        return Err(EditorError::InvalidPack(
            "identity export requires at least one non-structural identity change".to_owned(),
        ));
    }
    let before_programs = before
        .programs
        .iter()
        .map(|program| (&program.id, program))
        .collect::<BTreeMap<_, _>>();
    let before_conferences = before
        .conferences
        .iter()
        .map(|conference| (&conference.id, conference))
        .collect::<BTreeMap<_, _>>();
    let mut program_patches = Vec::new();
    for program in &after.programs {
        let old = before_programs
            .get(&program.id)
            .expect("structural equality checked by diff");
        let patch = ProgramPatch {
            program_id: program.id.clone(),
            location_name: (program.location_name != old.location_name)
                .then(|| program.location_name.clone()),
            display_name: (program.display_name != old.display_name)
                .then(|| program.display_name.clone()),
            short_name: (program.short_name != old.short_name).then(|| program.short_name.clone()),
            nickname: (program.nickname != old.nickname).then(|| program.nickname.clone()),
            conference_id: None,
            arena_id: None,
            primary_color: (program.primary_color != old.primary_color)
                .then(|| program.primary_color.clone()),
            secondary_color: (program.secondary_color != old.secondary_color)
                .then(|| program.secondary_color.clone()),
            logo: (program.logo != old.logo).then(|| program.logo.clone()),
        };
        if patch_changes_something(&patch) {
            program_patches.push(patch);
        }
    }
    let conference_patches = after
        .conferences
        .iter()
        .filter_map(|conference| {
            let old = before_conferences
                .get(&conference.id)
                .expect("structural equality checked by diff");
            let display_name = (conference.display_name != old.display_name)
                .then(|| conference.display_name.clone());
            let short_name =
                (conference.short_name != old.short_name).then(|| conference.short_name.clone());
            (display_name.is_some() || short_name.is_some()).then(|| crate::ConferencePatch {
                conference_id: conference.id.clone(),
                display_name,
                short_name,
            })
        })
        .collect::<Vec<_>>();
    let mut assets = after
        .programs
        .iter()
        .filter(|program| {
            before_programs
                .get(&program.id)
                .is_some_and(|old| old.logo != program.logo)
        })
        .filter_map(|program| program.logo.as_ref())
        .map(|logo| AssetDescriptor {
            relative_path: logo.relative_path.clone(),
            content_hash: logo.expected_hash.clone(),
            kind: AssetKind::Logo,
        })
        .collect::<Vec<_>>();
    assets.sort_by(|left, right| left.relative_path.cmp(&right.relative_path));
    assets.dedup_by(|left, right| left.relative_path == right.relative_path);
    let bundle = seal_pack(PackBundle {
        manifest: PackManifest {
            schema_version: crate::PACK_SCHEMA_VERSION,
            pack_id: request.pack_id.clone(),
            pack_version: request.pack_version.clone(),
            kind: PackKind::Identity,
            layer: PackLayer::IdentityHistory,
            compatible_game_versions: request.compatible_game_versions.clone(),
            parent_pack_id: Some(request.parent_pack_id.clone()),
            author: request.author.clone(),
            attribution: request.attribution.clone(),
            categories: vec![
                PackCategory::Programs,
                PackCategory::Conferences,
                PackCategory::Identities,
                PackCategory::Logos,
            ],
            assets,
            declared_content_hash: String::new(),
        },
        content: PackContent::Overlay(OverlayPackContent {
            program_patches,
            conference_patches,
            added_programs: Vec::new(),
            added_conferences: Vec::new(),
            added_arenas: Vec::new(),
            added_rivalries: Vec::new(),
            removed_program_ids: Vec::new(),
            removed_conference_ids: Vec::new(),
            removed_arena_ids: Vec::new(),
            removed_rivalry_ids: Vec::new(),
        }),
    })?;
    let observations = bundle
        .manifest
        .assets
        .iter()
        .map(|asset| AssetObservation {
            relative_path: asset.relative_path.clone(),
            observed_hash: asset.content_hash.clone(),
        })
        .collect::<Vec<_>>();
    validate_pack(&bundle, &observations)?;
    let exported_state = apply_bundle_to_state(before, &bundle)?;
    if exported_state.programs != after.programs
        || exported_state.conferences != after.conferences
        || exported_state.arenas != after.arenas
        || exported_state.rivalries != after.rivalries
    {
        return Err(EditorError::InvalidPack(
            "exported identity pack does not reproduce the requested identity state".to_owned(),
        ));
    }
    let mut report = CompatibilityReport {
        status: CompatibilityStatus::Compatible,
        pack_id: bundle.manifest.pack_id.clone(),
        base_state_digest: before.authoritative_digest.clone(),
        proposed_state_digest: Some(exported_state.authoritative_digest),
        history_digest_before: history_digest.to_owned(),
        history_digest_after: history_digest.to_owned(),
        changes,
        diagnostics: vec![diagnostic(
            DiagnosticSeverity::Warning,
            "identity-export",
            "Export contains display identity and asset changes only; stable IDs are unchanged.",
            Vec::new(),
        )],
        migration_id: None,
        authoritative_digest: String::new(),
    };
    report.authoritative_digest = compatibility_report_digest(&report)?;
    let canonical_json = canonical_pack_json(&bundle)?;
    if canonical_json.len() > MAX_PACK_JSON_BYTES {
        return Err(EditorError::InvalidPack(
            "canonical pack export exceeds the supported byte limit".to_owned(),
        ));
    }
    let mut export = PackExport {
        schema_version: crate::EDITOR_SCHEMA_VERSION,
        bundle,
        canonical_json,
        migration_report: report,
        authoritative_digest: String::new(),
    };
    export.authoritative_digest = pack_export_digest(&export)?;
    Ok(export)
}

pub fn resolved_state_digest(state: &ResolvedPackState) -> Result<String, EditorError> {
    let mut canonical = state.clone();
    canonicalize_state(&mut canonical);
    digest(&(
        STATE_DIGEST_DOMAIN,
        canonical.schema_version,
        &canonical.programs,
        &canonical.conferences,
        &canonical.arenas,
        &canonical.rivalries,
        &canonical.applied_packs,
    ))
}

pub fn verify_resolved_state_digest(state: &ResolvedPackState) -> bool {
    resolved_state_digest(state).is_ok_and(|digest| digest == state.authoritative_digest)
}

pub fn history_references_digest(history: &[HistoricalReference]) -> Result<String, EditorError> {
    let mut canonical = history.to_vec();
    canonicalize_history(&mut canonical);
    digest(&(HISTORY_DIGEST_DOMAIN, canonical))
}

pub fn save_snapshot_digest(snapshot: &SavePackSnapshot) -> Result<String, EditorError> {
    digest(&(
        SAVE_DIGEST_DOMAIN,
        snapshot.schema_version,
        &snapshot.save_id,
        &snapshot.resolved_state,
        &snapshot.history,
        &snapshot.history_digest,
    ))
}

pub fn verify_save_snapshot_digest(snapshot: &SavePackSnapshot) -> bool {
    save_snapshot_digest(snapshot).is_ok_and(|digest| digest == snapshot.authoritative_digest)
}

pub fn compatibility_report_digest(report: &CompatibilityReport) -> Result<String, EditorError> {
    digest(&(
        REPORT_DIGEST_DOMAIN,
        report.status,
        &report.pack_id,
        &report.base_state_digest,
        &report.proposed_state_digest,
        &report.history_digest_before,
        &report.history_digest_after,
        &report.changes,
        &report.diagnostics,
        &report.migration_id,
    ))
}

pub fn transaction_plan_digest(plan: &PackTransactionPlan) -> Result<String, EditorError> {
    let migration_seal = if plan.migration_id.is_none() && plan.migration_declaration.is_none() {
        None
    } else {
        Some((&plan.migration_id, &plan.migration_declaration))
    };
    digest(&(
        PLAN_DIGEST_DOMAIN,
        &plan.plan_id,
        plan.action,
        &plan.pack,
        &plan.base_state_digest,
        &plan.expected_state,
        &plan.expected_history_digest,
        migration_seal,
    ))
}

pub fn compatibility_preview_digest(preview: &CompatibilityPreview) -> Result<String, EditorError> {
    digest(&(
        PREVIEW_DIGEST_DOMAIN,
        preview.schema_version,
        &preview.report,
        &preview.plan,
    ))
}

pub fn verify_compatibility_preview_digest(preview: &CompatibilityPreview) -> bool {
    compatibility_preview_digest(preview).is_ok_and(|digest| digest == preview.authoritative_digest)
}

pub fn application_result_digest(result: &ApplicationResult) -> Result<String, EditorError> {
    digest(&(
        APPLICATION_DIGEST_DOMAIN,
        result.schema_version,
        result.outcome,
        &result.snapshot,
        &result.plan_digest,
    ))
}

pub fn verify_application_result_digest(result: &ApplicationResult) -> bool {
    application_result_digest(result).is_ok_and(|digest| digest == result.authoritative_digest)
}

pub fn pack_export_digest(export: &PackExport) -> Result<String, EditorError> {
    digest(&(
        EXPORT_DIGEST_DOMAIN,
        export.schema_version,
        &export.bundle,
        &export.canonical_json,
        &export.migration_report,
    ))
}

pub fn verify_pack_export_digest(export: &PackExport) -> bool {
    pack_export_digest(export).is_ok_and(|digest| digest == export.authoritative_digest)
}

fn validate_preview(preview: &CompatibilityPreview) -> Result<(), EditorError> {
    if let Some(migration) = &preview.plan.migration_declaration {
        validate_migration(migration).map_err(|_| {
            EditorError::StalePreview(
                "preview contains an invalid migration declaration".to_owned(),
            )
        })?;
    }
    let declaration_migration_id = preview
        .plan
        .migration_declaration
        .as_ref()
        .map(|migration| migration.migration_id.as_str());
    let structural_change_kinds = preview
        .report
        .changes
        .iter()
        .filter(|change| is_structural(change.kind))
        .map(|change| change.kind)
        .collect::<BTreeSet<_>>();
    let compatibility_shape = if structural_change_kinds.is_empty() {
        preview.plan.action == PlanAction::ApplyIdentity
            && preview.report.status == CompatibilityStatus::Compatible
            && preview.plan.migration_id.is_none()
            && preview.plan.migration_declaration.is_none()
    } else if let Some(migration) = &preview.plan.migration_declaration {
        preview.plan.action == PlanAction::ApplyWithMigration
            && preview.report.status == CompatibilityStatus::RequiresMigration
            && migration.preserves_historical_ids
            && migration.from_state_digest == preview.plan.base_state_digest
            && migration.to_pack_id == preview.plan.pack.manifest.pack_id
            && structural_change_kinds
                .iter()
                .all(|kind| migration.allowed_change_kinds.contains(kind))
    } else {
        preview.plan.action == PlanAction::Reject
            && preview.report.status == CompatibilityStatus::Blocked
            && preview.plan.expected_state.is_none()
    };
    if preview.schema_version != crate::EDITOR_SCHEMA_VERSION
        || preview.report.authoritative_digest != compatibility_report_digest(&preview.report)?
        || preview.plan.authoritative_digest != transaction_plan_digest(&preview.plan)?
        || preview.authoritative_digest != compatibility_preview_digest(preview)?
        || preview.report.pack_id != preview.plan.pack.manifest.pack_id
        || preview.report.base_state_digest != preview.plan.base_state_digest
        || preview.report.history_digest_after != preview.plan.expected_history_digest
        || preview.plan.migration_id.as_deref() != declaration_migration_id
        || preview.report.migration_id != preview.plan.migration_id
        || !compatibility_shape
    {
        return Err(EditorError::StalePreview(
            "preview report, plan, or digest does not reconcile".to_owned(),
        ));
    }
    Ok(())
}

fn validate_resolved_state(state: &ResolvedPackState) -> Result<(), EditorError> {
    if state.schema_version != crate::EDITOR_SCHEMA_VERSION
        || state.programs.len() < 2
        || state.conferences.is_empty()
        || state.arenas.is_empty()
        || state.applied_packs.is_empty()
    {
        return Err(EditorError::InvalidPack(
            "resolved state schema or entity counts are invalid".to_owned(),
        ));
    }
    let mut applied_pack_ids = BTreeSet::new();
    let mut previous_layer = None;
    for (index, pack) in state.applied_packs.iter().enumerate() {
        validate_pack_id(&pack.pack_id)?;
        crate::validation::validate_text(&pack.pack_version, "applied pack version", 40)?;
        if !valid_hash(&pack.content_hash)
            || !applied_pack_ids.insert(pack.pack_id.as_str())
            || previous_layer.is_some_and(|layer| pack.layer < layer)
            || index == 0
                && !matches!(
                    pack.layer,
                    PackLayer::EngineBaseline | PackLayer::DefaultUniverse
                )
        {
            return Err(EditorError::InvalidPack(
                "applied pack identities, hashes, or layer order are invalid".to_owned(),
            ));
        }
        previous_layer = Some(pack.layer);
    }
    let programs = state
        .programs
        .iter()
        .map(|program| &program.id)
        .collect::<BTreeSet<_>>();
    let conferences = state
        .conferences
        .iter()
        .map(|conference| &conference.id)
        .collect::<BTreeSet<_>>();
    let arenas = state
        .arenas
        .iter()
        .map(|arena| &arena.id)
        .collect::<BTreeSet<_>>();
    let rivalries = state
        .rivalries
        .iter()
        .map(|rivalry| &rivalry.id)
        .collect::<BTreeSet<_>>();
    if programs.len() != state.programs.len()
        || conferences.len() != state.conferences.len()
        || arenas.len() != state.arenas.len()
        || rivalries.len() != state.rivalries.len()
        || state.programs.iter().any(|program| {
            !conferences.contains(&program.conference_id) || !arenas.contains(&program.arena_id)
        })
        || state.rivalries.iter().any(|rivalry| {
            rivalry.program_ids[0] == rivalry.program_ids[1]
                || rivalry
                    .program_ids
                    .iter()
                    .any(|program_id| !programs.contains(program_id))
        })
        || !state.authoritative_digest.is_empty() && !verify_resolved_state_digest(state)
    {
        return Err(EditorError::ReferentialIntegrity(
            "resolved state IDs, references, or digest do not reconcile".to_owned(),
        ));
    }
    let observations = state
        .programs
        .iter()
        .filter_map(|program| program.logo.as_ref())
        .map(|logo| AssetObservation {
            relative_path: logo.relative_path.clone(),
            observed_hash: logo.expected_hash.clone(),
        })
        .collect::<Vec<_>>();
    let mut assets = observations
        .iter()
        .map(|observation| AssetDescriptor {
            relative_path: observation.relative_path.clone(),
            content_hash: observation.observed_hash.clone(),
            kind: AssetKind::Logo,
        })
        .collect::<Vec<_>>();
    assets.sort_by(|left, right| left.relative_path.cmp(&right.relative_path));
    assets.dedup_by(|left, right| left.relative_path == right.relative_path);
    let mut observations = observations;
    observations.sort_by(|left, right| left.relative_path.cmp(&right.relative_path));
    observations.dedup_by(|left, right| left.relative_path == right.relative_path);
    let validation_bundle = seal_pack(PackBundle {
        manifest: PackManifest {
            schema_version: crate::PACK_SCHEMA_VERSION,
            pack_id: "pck_statecheck".to_owned(),
            pack_version: "1".to_owned(),
            kind: PackKind::Base,
            layer: PackLayer::EngineBaseline,
            compatible_game_versions: vec![SUPPORTED_GAME_VERSION.to_owned()],
            parent_pack_id: None,
            author: "engine".to_owned(),
            attribution: "resolved state validation".to_owned(),
            categories: vec![
                PackCategory::Programs,
                PackCategory::Conferences,
                PackCategory::Arenas,
                PackCategory::Rivalries,
            ],
            assets,
            declared_content_hash: String::new(),
        },
        content: PackContent::Base(BasePackContent {
            programs: state.programs.clone(),
            conferences: state.conferences.clone(),
            arenas: state.arenas.clone(),
            rivalries: state.rivalries.clone(),
        }),
    })?;
    validate_pack(&validation_bundle, &observations)
}

fn validate_layer_graph(base: &PackBundle, layers: &[PackImport]) -> Result<(), EditorError> {
    let mut parents = BTreeMap::<&str, Option<&str>>::new();
    parents.insert(base.manifest.pack_id.as_str(), None);
    for layer in layers {
        let pack_id = layer.bundle.manifest.pack_id.as_str();
        if parents
            .insert(pack_id, layer.bundle.manifest.parent_pack_id.as_deref())
            .is_some()
        {
            return Err(EditorError::LayerConflict(format!(
                "duplicate pack layer ID {pack_id}"
            )));
        }
    }
    for (&pack_id, &parent_id) in &parents {
        if let Some(parent_id) = parent_id
            && !parents.contains_key(parent_id)
        {
            return Err(EditorError::LayerConflict(format!(
                "pack {pack_id} references missing parent {parent_id}"
            )));
        }
    }
    for &start in parents.keys() {
        let mut path = BTreeSet::new();
        let mut current = Some(start);
        while let Some(pack_id) = current {
            if !path.insert(pack_id) {
                return Err(EditorError::LayerConflict(format!(
                    "pack parent cycle detected at {pack_id}"
                )));
            }
            current = parents.get(pack_id).copied().flatten();
        }
    }
    Ok(())
}

fn apply_bundle_to_state(
    state: &ResolvedPackState,
    bundle: &PackBundle,
) -> Result<ResolvedPackState, EditorError> {
    let PackContent::Overlay(content) = &bundle.content else {
        return Err(EditorError::InvalidPack(
            "only overlay bundles can apply to a resolved state".to_owned(),
        ));
    };
    let mut updated = state.clone();
    apply_overlay(&mut updated, content)?;
    updated.applied_packs.push(applied_pack(bundle));
    canonicalize_state(&mut updated);
    updated.authoritative_digest.clear();
    updated.authoritative_digest = resolved_state_digest(&updated)?;
    validate_resolved_state(&updated)?;
    Ok(updated)
}

fn apply_overlay(
    state: &mut ResolvedPackState,
    content: &OverlayPackContent,
) -> Result<(), EditorError> {
    for program_id in &content.removed_program_ids {
        if !state
            .programs
            .iter()
            .any(|program| &program.id == program_id)
        {
            return Err(EditorError::ReferentialIntegrity(format!(
                "removed program {program_id} does not exist"
            )));
        }
    }
    for conference_id in &content.removed_conference_ids {
        if !state
            .conferences
            .iter()
            .any(|conference| &conference.id == conference_id)
        {
            return Err(EditorError::ReferentialIntegrity(format!(
                "removed conference {conference_id} does not exist"
            )));
        }
    }
    for arena_id in &content.removed_arena_ids {
        if !state.arenas.iter().any(|arena| &arena.id == arena_id) {
            return Err(EditorError::ReferentialIntegrity(format!(
                "removed arena {arena_id} does not exist"
            )));
        }
    }
    for rivalry_id in &content.removed_rivalry_ids {
        if !state
            .rivalries
            .iter()
            .any(|rivalry| &rivalry.id == rivalry_id)
        {
            return Err(EditorError::ReferentialIntegrity(format!(
                "removed rivalry {rivalry_id} does not exist"
            )));
        }
    }
    for conference in &content.added_conferences {
        if state
            .conferences
            .iter()
            .any(|existing| existing.id == conference.id)
        {
            return Err(EditorError::ReferentialIntegrity(format!(
                "conference {} already exists",
                conference.id
            )));
        }
        state.conferences.push(conference.clone());
    }
    for arena in &content.added_arenas {
        if state.arenas.iter().any(|existing| existing.id == arena.id) {
            return Err(EditorError::ReferentialIntegrity(format!(
                "arena {} already exists",
                arena.id
            )));
        }
        state.arenas.push(arena.clone());
    }
    for program in &content.added_programs {
        if state
            .programs
            .iter()
            .any(|existing| existing.id == program.id)
        {
            return Err(EditorError::ReferentialIntegrity(format!(
                "program {} already exists",
                program.id
            )));
        }
        state.programs.push(program.clone());
    }
    for rivalry in &content.added_rivalries {
        if state
            .rivalries
            .iter()
            .any(|existing| existing.id == rivalry.id)
        {
            return Err(EditorError::ReferentialIntegrity(format!(
                "rivalry {} already exists",
                rivalry.id
            )));
        }
        state.rivalries.push(rivalry.clone());
    }
    for patch in &content.conference_patches {
        let conference = state
            .conferences
            .iter_mut()
            .find(|conference| conference.id == patch.conference_id)
            .ok_or_else(|| {
                EditorError::ReferentialIntegrity(format!(
                    "conference patch {} is dangling",
                    patch.conference_id
                ))
            })?;
        if let Some(value) = &patch.display_name {
            conference.display_name.clone_from(value);
        }
        if let Some(value) = &patch.short_name {
            conference.short_name.clone_from(value);
        }
    }
    for patch in &content.program_patches {
        let program = state
            .programs
            .iter_mut()
            .find(|program| program.id == patch.program_id)
            .ok_or_else(|| {
                EditorError::ReferentialIntegrity(format!(
                    "program patch {} is dangling",
                    patch.program_id
                ))
            })?;
        if let Some(value) = &patch.location_name {
            program.location_name.clone_from(value);
        }
        if let Some(value) = &patch.display_name {
            program.display_name.clone_from(value);
        }
        if let Some(value) = &patch.short_name {
            program.short_name.clone_from(value);
        }
        if let Some(value) = &patch.nickname {
            program.nickname.clone_from(value);
        }
        if let Some(value) = &patch.conference_id {
            program.conference_id.clone_from(value);
        }
        if let Some(value) = &patch.arena_id {
            program.arena_id.clone_from(value);
        }
        if let Some(value) = &patch.primary_color {
            program.primary_color.clone_from(value);
        }
        if let Some(value) = &patch.secondary_color {
            program.secondary_color.clone_from(value);
        }
        if let Some(value) = &patch.logo {
            program.logo.clone_from(value);
        }
    }
    state
        .rivalries
        .retain(|rivalry| !content.removed_rivalry_ids.contains(&rivalry.id));
    state
        .programs
        .retain(|program| !content.removed_program_ids.contains(&program.id));
    state
        .conferences
        .retain(|conference| !content.removed_conference_ids.contains(&conference.id));
    state
        .arenas
        .retain(|arena| !content.removed_arena_ids.contains(&arena.id));
    Ok(())
}

fn diff_states(before: &ResolvedPackState, after: &ResolvedPackState) -> Vec<PackChange> {
    let mut changes = Vec::new();
    let before_programs = before
        .programs
        .iter()
        .map(|program| (&program.id, program))
        .collect::<BTreeMap<_, _>>();
    let after_programs = after
        .programs
        .iter()
        .map(|program| (&program.id, program))
        .collect::<BTreeMap<_, _>>();
    for program in &before.programs {
        if !after_programs.contains_key(&program.id) {
            changes.push(change(
                ChangeKind::RemoveProgram,
                program.id.to_string(),
                "program",
                Some(program.display_name.clone()),
                None,
            ));
        }
    }
    for program in &after.programs {
        let Some(old) = before_programs.get(&program.id) else {
            changes.push(change(
                ChangeKind::AddProgram,
                program.id.to_string(),
                "program",
                None,
                Some(program.display_name.clone()),
            ));
            continue;
        };
        push_identity_change(
            &mut changes,
            program.id.as_ref(),
            "locationName",
            &old.location_name,
            &program.location_name,
        );
        push_identity_change(
            &mut changes,
            program.id.as_ref(),
            "displayName",
            &old.display_name,
            &program.display_name,
        );
        push_identity_change(
            &mut changes,
            program.id.as_ref(),
            "shortName",
            &old.short_name,
            &program.short_name,
        );
        push_identity_change(
            &mut changes,
            program.id.as_ref(),
            "nickname",
            &format!("{:?}", old.nickname),
            &format!("{:?}", program.nickname),
        );
        push_identity_change(
            &mut changes,
            program.id.as_ref(),
            "primaryColor",
            &old.primary_color,
            &program.primary_color,
        );
        push_identity_change(
            &mut changes,
            program.id.as_ref(),
            "secondaryColor",
            &old.secondary_color,
            &program.secondary_color,
        );
        if old.logo != program.logo {
            changes.push(change(
                ChangeKind::AssetReference,
                program.id.to_string(),
                "logo",
                old.logo.as_ref().map(|logo| logo.relative_path.clone()),
                program.logo.as_ref().map(|logo| logo.relative_path.clone()),
            ));
        }
        if old.conference_id != program.conference_id {
            changes.push(change(
                ChangeKind::ProgramConferenceMove,
                program.id.to_string(),
                "conferenceId",
                Some(old.conference_id.to_string()),
                Some(program.conference_id.to_string()),
            ));
        }
        if old.arena_id != program.arena_id {
            changes.push(change(
                ChangeKind::ProgramArenaMove,
                program.id.to_string(),
                "arenaId",
                Some(old.arena_id.to_string()),
                Some(program.arena_id.to_string()),
            ));
        }
    }
    diff_simple_entities(
        &mut changes,
        &before.conferences,
        &after.conferences,
        |item| item.id.to_string(),
        |item| item.display_name.clone(),
        ChangeKind::AddConference,
        ChangeKind::RemoveConference,
    );
    let before_conferences = before
        .conferences
        .iter()
        .map(|conference| (&conference.id, conference))
        .collect::<BTreeMap<_, _>>();
    for conference in &after.conferences {
        if let Some(old) = before_conferences.get(&conference.id) {
            push_identity_change(
                &mut changes,
                conference.id.as_ref(),
                "displayName",
                &old.display_name,
                &conference.display_name,
            );
            push_identity_change(
                &mut changes,
                conference.id.as_ref(),
                "shortName",
                &old.short_name,
                &conference.short_name,
            );
        }
    }
    diff_simple_entities(
        &mut changes,
        &before.arenas,
        &after.arenas,
        |item| item.id.to_string(),
        |item| item.display_name.clone(),
        ChangeKind::AddArena,
        ChangeKind::RemoveArena,
    );
    diff_simple_entities(
        &mut changes,
        &before.rivalries,
        &after.rivalries,
        |item| item.id.to_string(),
        |item| item.display_name.clone(),
        ChangeKind::AddRivalry,
        ChangeKind::RemoveRivalry,
    );
    changes.sort_by(|left, right| {
        left.entity_id
            .cmp(&right.entity_id)
            .then_with(|| left.field.cmp(&right.field))
            .then_with(|| left.kind.cmp(&right.kind))
    });
    changes
}

fn diff_simple_entities<T>(
    changes: &mut Vec<PackChange>,
    before: &[T],
    after: &[T],
    id: impl Fn(&T) -> String,
    label: impl Fn(&T) -> String,
    add_kind: ChangeKind,
    remove_kind: ChangeKind,
) {
    let before_ids = before.iter().map(&id).collect::<BTreeSet<_>>();
    let after_ids = after.iter().map(&id).collect::<BTreeSet<_>>();
    for item in before {
        let item_id = id(item);
        if !after_ids.contains(&item_id) {
            changes.push(change(
                remove_kind,
                item_id,
                "entity",
                Some(label(item)),
                None,
            ));
        }
    }
    for item in after {
        let item_id = id(item);
        if !before_ids.contains(&item_id) {
            changes.push(change(add_kind, item_id, "entity", None, Some(label(item))));
        }
    }
}

fn push_identity_change(
    changes: &mut Vec<PackChange>,
    entity_id: &str,
    field: &str,
    before: &str,
    after: &str,
) {
    if before != after {
        changes.push(change(
            ChangeKind::DisplayIdentity,
            entity_id.to_owned(),
            field,
            Some(before.to_owned()),
            Some(after.to_owned()),
        ));
    }
}

fn change(
    kind: ChangeKind,
    entity_id: String,
    field: impl Into<String>,
    before: Option<String>,
    after: Option<String>,
) -> PackChange {
    PackChange {
        kind,
        entity_id,
        field: field.into(),
        before,
        after,
    }
}

fn is_structural(kind: ChangeKind) -> bool {
    !matches!(
        kind,
        ChangeKind::DisplayIdentity | ChangeKind::AssetReference
    )
}

fn touched_fields(bundle: &PackBundle) -> Result<Vec<String>, EditorError> {
    let PackContent::Overlay(content) = &bundle.content else {
        return Err(EditorError::InvalidPack(
            "field conflict inspection requires an overlay".to_owned(),
        ));
    };
    let mut fields = Vec::new();
    for patch in &content.program_patches {
        let prefix = patch.program_id.to_string();
        for (field, changed) in [
            ("locationName", patch.location_name.is_some()),
            ("displayName", patch.display_name.is_some()),
            ("shortName", patch.short_name.is_some()),
            ("nickname", patch.nickname.is_some()),
            ("conferenceId", patch.conference_id.is_some()),
            ("arenaId", patch.arena_id.is_some()),
            ("primaryColor", patch.primary_color.is_some()),
            ("secondaryColor", patch.secondary_color.is_some()),
            ("logo", patch.logo.is_some()),
        ] {
            if changed {
                fields.push(format!("{prefix}.{field}"));
            }
        }
    }
    for patch in &content.conference_patches {
        let prefix = patch.conference_id.to_string();
        if patch.display_name.is_some() {
            fields.push(format!("{prefix}.displayName"));
        }
        if patch.short_name.is_some() {
            fields.push(format!("{prefix}.shortName"));
        }
    }
    fields.extend(
        content
            .added_programs
            .iter()
            .map(|item| format!("{}.add", item.id)),
    );
    fields.extend(
        content
            .added_conferences
            .iter()
            .map(|item| format!("{}.add", item.id)),
    );
    fields.extend(
        content
            .added_arenas
            .iter()
            .map(|item| format!("{}.add", item.id)),
    );
    fields.extend(
        content
            .added_rivalries
            .iter()
            .map(|item| format!("{}.add", item.id)),
    );
    fields.extend(
        content
            .removed_program_ids
            .iter()
            .map(|id| format!("{id}.remove")),
    );
    fields.extend(
        content
            .removed_conference_ids
            .iter()
            .map(|id| format!("{id}.remove")),
    );
    fields.extend(
        content
            .removed_arena_ids
            .iter()
            .map(|id| format!("{id}.remove")),
    );
    fields.extend(
        content
            .removed_rivalry_ids
            .iter()
            .map(|id| format!("{id}.remove")),
    );
    Ok(fields)
}

fn applied_pack(bundle: &PackBundle) -> AppliedPack {
    AppliedPack {
        pack_id: bundle.manifest.pack_id.clone(),
        pack_version: bundle.manifest.pack_version.clone(),
        layer: bundle.manifest.layer,
        content_hash: bundle.manifest.declared_content_hash.clone(),
    }
}

fn canonicalize_state(state: &mut ResolvedPackState) {
    state.programs.sort_by(|left, right| left.id.cmp(&right.id));
    state
        .conferences
        .sort_by(|left, right| left.id.cmp(&right.id));
    state.arenas.sort_by(|left, right| left.id.cmp(&right.id));
    for rivalry in &mut state.rivalries {
        rivalry.program_ids.sort();
    }
    state
        .rivalries
        .sort_by(|left, right| left.id.cmp(&right.id));
}

fn canonicalize_history(history: &mut [HistoricalReference]) {
    for reference in history.iter_mut() {
        reference.program_ids.sort();
        reference.conference_ids.sort();
    }
    history.sort_by(|left, right| left.reference_id.cmp(&right.reference_id));
}

fn validate_game_version(bundle: &PackBundle) -> Result<(), EditorError> {
    if bundle
        .manifest
        .compatible_game_versions
        .iter()
        .any(|version| version == SUPPORTED_GAME_VERSION)
    {
        Ok(())
    } else {
        Err(EditorError::InvalidPack(format!(
            "pack {} is not compatible with game version {SUPPORTED_GAME_VERSION}",
            bundle.manifest.pack_id
        )))
    }
}

fn diagnostic(
    severity: DiagnosticSeverity,
    code: &str,
    message: &str,
    mut entity_ids: Vec<String>,
) -> CompatibilityDiagnostic {
    entity_ids.sort();
    entity_ids.dedup();
    CompatibilityDiagnostic {
        severity,
        code: code.to_owned(),
        message: message.to_owned(),
        entity_ids,
    }
}

fn plan_id(snapshot: &SavePackSnapshot, bundle: &PackBundle) -> Result<String, EditorError> {
    let hash = digest(&(
        "cbb-dynasty/editor-plan-id/v1",
        &snapshot.save_id,
        &snapshot.resolved_state.authoritative_digest,
        &bundle.manifest.pack_id,
        &bundle.manifest.declared_content_hash,
    ))?;
    Ok(format!("plan-{}", &hash[..20]))
}

fn application_result(
    outcome: ApplicationOutcome,
    snapshot: SavePackSnapshot,
    plan_digest: String,
) -> Result<ApplicationResult, EditorError> {
    let mut result = ApplicationResult {
        schema_version: crate::EDITOR_SCHEMA_VERSION,
        outcome,
        snapshot,
        plan_digest,
        authoritative_digest: String::new(),
    };
    result.authoritative_digest = application_result_digest(&result)?;
    Ok(result)
}

fn patch_changes_something(patch: &ProgramPatch) -> bool {
    patch.location_name.is_some()
        || patch.display_name.is_some()
        || patch.short_name.is_some()
        || patch.nickname.is_some()
        || patch.primary_color.is_some()
        || patch.secondary_color.is_some()
        || patch.logo.is_some()
}
