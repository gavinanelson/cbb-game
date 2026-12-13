use std::collections::{BTreeMap, BTreeSet};

use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use sim_editor::{
    ApplicationResult, AppliedPack, AssetObservation, CompatibilityDiagnostic,
    CompatibilityPreview, CompatibilityStatus, DiagnosticSeverity, EDITOR_SCHEMA_VERSION,
    HistoricalReference, JsonCompatibilityStatus, PackBundle, PackChange,
    PackJsonCompatibilityPreview, PackLayer, PackManifest, ProgramDefinition, ResolvedPackState,
    SavePackSnapshot, TransactionDecision, apply_pack_transaction, import_pack_json,
    preview_pack_application, preview_pack_json, resolved_state_digest, seal_save_snapshot,
    verify_application_result_digest, verify_resolved_state_digest,
};
use sim_models::{
    ArenaIdentity, ConferenceIdentity, ProgramIdentity, RivalryIdentity, UniverseSnapshot,
    WorldSnapshot,
};
use sim_packs::{AssetReference as StoredAssetReference, SourceLayerKind};

use super::{
    PackProvenance, PersistenceError, SaveStore, create_automatic_backup, decode_season_record,
    load_authoritative_save_snapshot, load_pack_provenance, load_postseason_history_record,
    load_season_record, season_snapshot_digest, validate_archived_game_history,
    validate_detailed_game_rows,
};

const STATE_DIGEST_DOMAIN: &str = "cbb-dynasty/editor-pack-persistence-state/v1";
const TOPOLOGY_DIGEST_DOMAIN: &str = "cbb-dynasty/editor-pack-topology/v1";
const ASSET_CATALOG_DIGEST_DOMAIN: &str = "cbb-dynasty/editor-pack-assets/v1";
const HISTORY_BOUNDARY_DIGEST_DOMAIN: &str = "cbb-dynasty/editor-pack-history-boundary/v1";
const RECEIPT_DIGEST_DOMAIN: &str = "cbb-dynasty/editor-pack-receipt/v1";
const REQUEST_DIGEST_DOMAIN: &str = "cbb-dynasty/editor-pack-request/v1";
const RESULT_DIGEST_DOMAIN: &str = "cbb-dynasty/editor-pack-result-json/v1";
const GENERATED_BASE_PACK_ID: &str = "pck_generateduniverse";
const GENERATED_BASE_PACK_VERSION: &str = "1.0.0";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum EditorPackDecision {
    Apply,
    Reject,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EditorPackDecisionRequest {
    pub request_id: String,
    pub decision: EditorPackDecision,
    pub expected_revision: u64,
    pub expected_state_digest: String,
    pub expected_history_digest: String,
    pub expected_asset_catalog_digest: String,
    pub preview_digest: String,
    pub pack_json: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EditorPackAuthority {
    pub revision: u64,
    pub state_digest: String,
    pub history_digest: String,
    pub asset_catalog_digest: String,
    pub source_topology_digest: String,
    pub current_parent_pack_id: String,
    pub applied_pack_ids: Vec<String>,
    pub receipt_count: u64,
    pub audit_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EditorPackPreview {
    pub request_id: String,
    pub authority: EditorPackAuthority,
    pub json_compatibility: PackJsonCompatibilityPreview,
    pub manifest: Option<PackManifest>,
    pub compatibility_status: Option<CompatibilityStatus>,
    pub changes: Vec<PackChange>,
    pub diagnostics: Vec<CompatibilityDiagnostic>,
    pub preview_digest: Option<String>,
    pub can_apply: bool,
    pub can_reject: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EditorPackDecisionResult {
    pub request_id: String,
    pub receipt_sequence: u64,
    pub idempotent_replay: bool,
    pub authority: EditorPackAuthority,
    pub application: ApplicationResult,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EditorPackPresentation {
    pub universe: UniverseSnapshot,
    pub logo_references: BTreeMap<String, (String, String)>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct StoredEditorPackState {
    editor_schema_version: u16,
    revision: u64,
    source_topology_digest: String,
    resolved_state_digest: String,
    asset_catalog_digest: String,
    authoritative_digest: String,
    resolved_state: ResolvedPackState,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
struct KnownAsset {
    relative_path: String,
    content_hash: String,
}

struct EditorContext {
    revision: u64,
    resolved_state: ResolvedPackState,
    source_topology_digest: String,
    history_digest: String,
    asset_catalog_digest: String,
    assets: Vec<KnownAsset>,
    snapshot: SavePackSnapshot,
}

#[derive(Debug, Clone)]
struct AuditState {
    receipt_count: u64,
    audit_digest: String,
}

#[derive(Debug, Clone)]
struct ReceiptRow {
    sequence: u64,
    request_id: String,
    decision: String,
    request_hash: String,
    source_revision: u64,
    source_state_digest: String,
    source_history_digest: String,
    source_asset_catalog_digest: String,
    pack_id: String,
    pack_version: String,
    pack_content_hash: String,
    preview_digest: String,
    plan_digest: String,
    outcome: String,
    resulting_revision: u64,
    resulting_state_digest: String,
    result_hash: String,
    result_json: String,
    previous_receipt_digest: String,
    receipt_digest: String,
}

#[derive(Serialize)]
struct ReceiptDigestPayload<'a> {
    domain: &'static str,
    sequence: u64,
    request_id: &'a str,
    decision: &'a str,
    request_hash: &'a str,
    source_revision: u64,
    source_state_digest: &'a str,
    source_history_digest: &'a str,
    source_asset_catalog_digest: &'a str,
    pack_id: &'a str,
    pack_version: &'a str,
    pack_content_hash: &'a str,
    preview_digest: &'a str,
    plan_digest: &'a str,
    outcome: &'a str,
    resulting_revision: u64,
    resulting_state_digest: &'a str,
    normalized_result_hash: &'a str,
    previous_receipt_digest: &'a str,
}

impl SaveStore {
    /// Read-only preview. No projection row, receipt, backup, or other save byte is written.
    pub fn preview_editor_pack_json(
        &self,
        request_id: &str,
        pack_json: &str,
    ) -> Result<EditorPackPreview, PersistenceError> {
        validate_request_id(request_id)?;
        let context = load_editor_context(&self.connection)?;
        let audit = validate_receipt_chain(&self.connection)?;
        Ok(build_preview(request_id, pack_json, &context, &audit))
    }

    pub fn load_editor_pack_authority(&self) -> Result<EditorPackAuthority, PersistenceError> {
        let context = load_editor_context(&self.connection)?;
        let audit = validate_receipt_chain(&self.connection)?;
        Ok(authority(&context, &audit))
    }

    pub fn decide_editor_pack(
        &mut self,
        request: &EditorPackDecisionRequest,
    ) -> Result<EditorPackDecisionResult, PersistenceError> {
        validate_request_id(&request.request_id)?;
        let request_hash = editor_digest(&(REQUEST_DIGEST_DOMAIN, request))?;
        let audit = validate_receipt_chain(&self.connection)?;
        if let Some(result) = load_replay(&self.connection, &request.request_id, &request_hash)? {
            return Ok(result);
        }

        let context = load_editor_context(&self.connection)?;
        validate_expected_authority(request, &context)?;
        let preview = required_preview(&request.request_id, &request.pack_json, &context, &audit)?;
        if preview.authoritative_digest != request.preview_digest {
            return Err(PersistenceError::EditorPackStalePreview);
        }
        if request.decision == EditorPackDecision::Apply
            && preview.report.status != CompatibilityStatus::Compatible
        {
            return Err(PersistenceError::InvalidEditorPack(
                "only a compatible identity-only preview can be applied".to_owned(),
            ));
        }
        if request.decision == EditorPackDecision::Apply {
            create_automatic_backup(&self.connection)?;
        }

        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let locked_audit = validate_receipt_chain(&transaction)?;
        if let Some(result) = load_replay(&transaction, &request.request_id, &request_hash)? {
            transaction.rollback()?;
            return Ok(result);
        }
        if locked_audit.receipt_count != audit.receipt_count
            || locked_audit.audit_digest != audit.audit_digest
        {
            return Err(PersistenceError::EditorPackRevisionConflict);
        }
        let locked_context = load_editor_context(&transaction)?;
        validate_expected_authority(request, &locked_context)?;
        let locked_preview = required_preview(
            &request.request_id,
            &request.pack_json,
            &locked_context,
            &locked_audit,
        )?;
        if locked_preview.authoritative_digest != request.preview_digest {
            return Err(PersistenceError::EditorPackStalePreview);
        }

        let decision = match request.decision {
            EditorPackDecision::Apply => TransactionDecision::Apply,
            EditorPackDecision::Reject => TransactionDecision::Reject,
        };
        let application =
            apply_pack_transaction(&locked_context.snapshot, &locked_preview, decision)
                .map_err(editor_error)?;
        let resulting_revision = if request.decision == EditorPackDecision::Apply {
            locked_context
                .revision
                .checked_add(1)
                .ok_or(PersistenceError::EditorPackRevisionConflict)?
        } else {
            locked_context.revision
        };
        if request.decision == EditorPackDecision::Apply {
            persist_state(
                &transaction,
                &locked_context,
                resulting_revision,
                &application.snapshot.resolved_state,
            )?;
        }

        let next_sequence = locked_audit
            .receipt_count
            .checked_add(1)
            .ok_or(PersistenceError::EditorPackRevisionConflict)?;
        let next_context = EditorContext {
            revision: resulting_revision,
            resolved_state: application.snapshot.resolved_state.clone(),
            source_topology_digest: locked_context.source_topology_digest.clone(),
            history_digest: locked_context.history_digest.clone(),
            asset_catalog_digest: locked_context.asset_catalog_digest.clone(),
            assets: locked_context.assets.clone(),
            snapshot: application.snapshot.clone(),
        };
        let provisional_audit = AuditState {
            receipt_count: next_sequence,
            audit_digest: String::new(),
        };
        let mut result = EditorPackDecisionResult {
            request_id: request.request_id.clone(),
            receipt_sequence: next_sequence,
            idempotent_replay: false,
            authority: authority(&next_context, &provisional_audit),
            application,
        };
        let manifest = &locked_preview.plan.pack.manifest;
        let decision_name = decision_name(request.decision);
        let outcome = match request.decision {
            EditorPackDecision::Apply => "applied",
            EditorPackDecision::Reject => "rejected",
        };
        // Keep the replay payload outside the receipt digest's own public audit field to avoid a
        // self-referential hash. The canonical receipt validator applies the same normalization.
        let normalized_result_hash = normalized_result_hash(&result)?;
        let receipt_digest = receipt_digest(
            next_sequence,
            &request.request_id,
            decision_name,
            &request_hash,
            &locked_context,
            manifest,
            &locked_preview,
            outcome,
            resulting_revision,
            &result.authority.state_digest,
            &normalized_result_hash,
            &locked_audit.audit_digest,
        )?;
        result.authority.audit_digest = receipt_digest.clone();
        let result_json = serde_json::to_string(&result)?;
        let result_hash = editor_digest(&(RESULT_DIGEST_DOMAIN, result_json.as_str()))?;

        transaction.execute(
            "INSERT INTO editor_pack_receipts (
                sequence, request_id, decision, request_hash, source_revision,
                source_state_digest, source_history_digest, source_asset_catalog_digest,
                pack_id, pack_version, pack_content_hash, preview_digest, plan_digest,
                outcome, resulting_revision, resulting_state_digest, result_hash, result_json,
                previous_receipt_digest, receipt_digest
             ) VALUES (
                ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10,
                ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20
             )",
            params![
                sqlite_u64(next_sequence)?,
                request.request_id,
                decision_name,
                request_hash,
                sqlite_u64(locked_context.revision)?,
                locked_context.resolved_state.authoritative_digest,
                locked_context.history_digest,
                locked_context.asset_catalog_digest,
                manifest.pack_id,
                manifest.pack_version,
                manifest.declared_content_hash,
                locked_preview.authoritative_digest,
                locked_preview.plan.authoritative_digest,
                outcome,
                sqlite_u64(resulting_revision)?,
                result.authority.state_digest,
                result_hash,
                result_json,
                locked_audit.audit_digest,
                receipt_digest,
            ],
        )?;
        let updated = transaction.execute(
            "UPDATE editor_pack_audit
             SET receipt_count = ?1, audit_digest = ?2, updated_at = CURRENT_TIMESTAMP
             WHERE singleton = 1 AND receipt_count = ?3 AND audit_digest = ?4",
            params![
                sqlite_u64(next_sequence)?,
                result.authority.audit_digest,
                sqlite_u64(locked_audit.receipt_count)?,
                locked_audit.audit_digest,
            ],
        )?;
        if updated != 1 {
            return Err(PersistenceError::EditorPackRevisionConflict);
        }
        transaction.commit()?;
        Ok(result)
    }

    pub fn load_editor_pack_presentation(
        &self,
    ) -> Result<EditorPackPresentation, PersistenceError> {
        let world = self
            .load_world_snapshot()?
            .ok_or(PersistenceError::WorldNotFound)?;
        self.load_editor_pack_presentation_for_world(&world)
    }

    pub fn load_editor_pack_presentation_for_world(
        &self,
        world: &WorldSnapshot,
    ) -> Result<EditorPackPresentation, PersistenceError> {
        let provenance = load_pack_provenance(&self.connection)?
            .ok_or(PersistenceError::PackProvenanceNotFound)?;
        let stored = load_stored_state(&self.connection)?;
        if stored.is_none() && matches!(provenance, PackProvenance::LegacyGenerated(_)) {
            return Ok(EditorPackPresentation {
                universe: world.universe.clone(),
                logo_references: BTreeMap::new(),
            });
        }
        let assets = known_assets(&provenance);
        let asset_catalog_digest = editor_digest(&(ASSET_CATALOG_DIGEST_DOMAIN, &assets))?;
        let source_topology_digest = universe_topology_digest(&world.universe)?;
        let resolved_state = if let Some(stored) = stored {
            validate_stored_state(
                &stored,
                &source_topology_digest,
                &asset_catalog_digest,
                &assets,
            )?;
            stored.resolved_state
        } else {
            initial_resolved_state(&world.universe, &provenance)?
        };
        if resolved_topology_digest(&resolved_state)? != source_topology_digest {
            return Err(PersistenceError::EditorPackDigestMismatch);
        }
        validate_logo_references(&resolved_state, &assets)?;
        let mut universe = world.universe.clone();
        universe.programs = resolved_state
            .programs
            .iter()
            .map(|program| ProgramIdentity {
                id: program.id.clone(),
                location_name: program.location_name.clone(),
                display_name: program.display_name.clone(),
                short_name: program.short_name.clone(),
                conference_id: program.conference_id.clone(),
                arena_id: program.arena_id.clone(),
                primary_color: program.primary_color.clone(),
                secondary_color: program.secondary_color.clone(),
            })
            .collect();
        universe.conferences = resolved_state
            .conferences
            .iter()
            .map(|conference| ConferenceIdentity {
                id: conference.id.clone(),
                display_name: conference.display_name.clone(),
                short_name: conference.short_name.clone(),
            })
            .collect();
        universe.arenas = resolved_state
            .arenas
            .iter()
            .map(|arena| ArenaIdentity {
                id: arena.id.clone(),
                display_name: arena.display_name.clone(),
                location_name: arena.location_name.clone(),
                capacity: arena.capacity,
            })
            .collect();
        universe.rivalries = resolved_state
            .rivalries
            .iter()
            .map(|rivalry| RivalryIdentity {
                id: rivalry.id.clone(),
                display_name: rivalry.display_name.clone(),
                program_ids: rivalry.program_ids.clone(),
            })
            .collect();
        universe = universe.canonicalize();
        universe.validate()?;
        let logo_references = resolved_state
            .programs
            .iter()
            .filter_map(|program| {
                program.logo.as_ref().map(|logo| {
                    (
                        program.id.to_string(),
                        (logo.relative_path.clone(), logo.expected_hash.clone()),
                    )
                })
            })
            .collect();
        Ok(EditorPackPresentation {
            universe,
            logo_references,
        })
    }
}

fn build_preview(
    request_id: &str,
    pack_json: &str,
    context: &EditorContext,
    audit: &AuditState,
) -> EditorPackPreview {
    let json_compatibility = preview_pack_json(pack_json.as_bytes());
    let mut diagnostics = json_compatibility.diagnostics.clone();
    let mut manifest = None;
    let mut compatibility = None;
    if json_compatibility.status == JsonCompatibilityStatus::Supported {
        match serde_json::from_str::<PackBundle>(pack_json) {
            Ok(bundle) => {
                manifest = Some(bundle.manifest.clone());
                match observations_for_bundle(&bundle, &context.assets)
                    .and_then(|observations| {
                        import_pack_json(pack_json.as_bytes(), &observations).map_err(editor_error)
                    })
                    .and_then(|import| {
                        preview_pack_application(&context.snapshot, &import, &[])
                            .map_err(editor_error)
                    }) {
                    Ok(preview) => {
                        diagnostics.extend(preview.report.diagnostics.clone());
                        compatibility = Some(preview);
                    }
                    Err(error) => diagnostics.push(error_diagnostic(error.to_string())),
                }
            }
            Err(error) => diagnostics.push(error_diagnostic(format!(
                "Current-schema pack could not be decoded: {error}"
            ))),
        }
    }
    let can_apply = compatibility
        .as_ref()
        .is_some_and(|preview| preview.report.status == CompatibilityStatus::Compatible);
    let can_reject = compatibility.is_some();
    let preview_digest = compatibility
        .as_ref()
        .map(|preview| preview.authoritative_digest.clone());
    EditorPackPreview {
        request_id: request_id.to_owned(),
        authority: authority(context, audit),
        json_compatibility,
        manifest,
        compatibility_status: compatibility.as_ref().map(|preview| preview.report.status),
        changes: compatibility
            .as_ref()
            .map_or_else(Vec::new, |preview| preview.report.changes.clone()),
        diagnostics,
        preview_digest,
        can_apply,
        can_reject,
    }
}

fn required_preview(
    request_id: &str,
    pack_json: &str,
    context: &EditorContext,
    audit: &AuditState,
) -> Result<CompatibilityPreview, PersistenceError> {
    let _ = (request_id, audit);
    let bundle = serde_json::from_str::<PackBundle>(pack_json)?;
    let observations = observations_for_bundle(&bundle, &context.assets)?;
    let import = import_pack_json(pack_json.as_bytes(), &observations).map_err(editor_error)?;
    preview_pack_application(&context.snapshot, &import, &[]).map_err(editor_error)
}

fn load_editor_context(connection: &Connection) -> Result<EditorContext, PersistenceError> {
    let save = load_authoritative_save_snapshot(connection)?;
    let season_record = load_season_record(connection)?.ok_or(PersistenceError::SeasonNotFound)?;
    let season = decode_season_record(season_record, &save.world)?;
    let provenance =
        load_pack_provenance(connection)?.ok_or(PersistenceError::PackProvenanceNotFound)?;
    let assets = known_assets(&provenance);
    let asset_catalog_digest = editor_digest(&(ASSET_CATALOG_DIGEST_DOMAIN, &assets))?;
    let source_topology_digest = universe_topology_digest(&save.world.universe)?;
    let stored = load_stored_state(connection)?;
    let (revision, resolved_state) = if let Some(stored) = stored {
        validate_stored_state(
            &stored,
            &source_topology_digest,
            &asset_catalog_digest,
            &assets,
        )?;
        (stored.revision, stored.resolved_state)
    } else {
        (
            0,
            initial_resolved_state(&save.world.universe, &provenance)?,
        )
    };
    if resolved_topology_digest(&resolved_state)? != source_topology_digest {
        return Err(PersistenceError::EditorPackDigestMismatch);
    }
    validate_logo_references(&resolved_state, &assets)?;
    let season_digest = season_snapshot_digest(&season, &save.world)?;
    let detailed_games = validate_detailed_game_rows(connection)?;
    let archived_games = validate_archived_game_history(connection)?;
    let postseason_history = load_postseason_history_record(connection)?;
    let history_digest = editor_digest(&(
        HISTORY_BOUNDARY_DIGEST_DOMAIN,
        &save.authoritative_digest,
        &season_digest,
        &detailed_games,
        &archived_games,
        &postseason_history,
    ))?;
    let program_ids = resolved_state
        .programs
        .iter()
        .map(|program| program.id.clone())
        .collect::<Vec<_>>();
    let conference_ids = resolved_state
        .conferences
        .iter()
        .map(|conference| conference.id.clone())
        .collect::<Vec<_>>();
    let reference_count = program_ids
        .len()
        .div_ceil(128)
        .max(conference_ids.len().div_ceil(64));
    let history = (0..reference_count)
        .map(|index| HistoricalReference {
            reference_id: format!("current-authoritative-history-{index:02}"),
            program_ids: program_ids
                .get(index * 128..((index + 1) * 128).min(program_ids.len()))
                .filter(|ids| !ids.is_empty())
                .map_or_else(|| vec![program_ids[0].clone()], <[_]>::to_vec),
            conference_ids: conference_ids
                .get(index * 64..((index + 1) * 64).min(conference_ids.len()))
                .map_or_else(Vec::new, <[_]>::to_vec),
            authoritative_result_digest: history_digest.clone(),
        })
        .collect();
    let snapshot = seal_save_snapshot(SavePackSnapshot {
        schema_version: EDITOR_SCHEMA_VERSION,
        save_id: save.world.save_id.clone(),
        resolved_state: resolved_state.clone(),
        history,
        history_digest: String::new(),
        authoritative_digest: String::new(),
    })
    .map_err(editor_error)?;
    Ok(EditorContext {
        revision,
        resolved_state,
        source_topology_digest,
        history_digest: snapshot.history_digest.clone(),
        asset_catalog_digest,
        assets,
        snapshot,
    })
}

fn initial_resolved_state(
    universe: &UniverseSnapshot,
    provenance: &PackProvenance,
) -> Result<ResolvedPackState, PersistenceError> {
    let (programs, conferences, arenas, rivalries, applied_packs) = match provenance {
        PackProvenance::LegacyGenerated(_) => (
            universe
                .programs
                .iter()
                .map(|program| ProgramDefinition {
                    id: program.id.clone(),
                    location_name: program.location_name.clone(),
                    display_name: program.display_name.clone(),
                    short_name: program.short_name.clone(),
                    nickname: None,
                    conference_id: program.conference_id.clone(),
                    arena_id: program.arena_id.clone(),
                    primary_color: program.primary_color.clone(),
                    secondary_color: program.secondary_color.clone(),
                    logo: None,
                })
                .collect(),
            universe
                .conferences
                .iter()
                .map(|conference| sim_editor::ConferenceDefinition {
                    id: conference.id.clone(),
                    display_name: conference.display_name.clone(),
                    short_name: conference.short_name.clone(),
                })
                .collect(),
            universe
                .arenas
                .iter()
                .map(|arena| sim_editor::ArenaDefinition {
                    id: arena.id.clone(),
                    display_name: arena.display_name.clone(),
                    location_name: arena.location_name.clone(),
                    capacity: arena.capacity,
                })
                .collect(),
            universe
                .rivalries
                .iter()
                .map(|rivalry| sim_editor::RivalryDefinition {
                    id: rivalry.id.clone(),
                    display_name: rivalry.display_name.clone(),
                    program_ids: rivalry.program_ids.clone(),
                })
                .collect(),
            vec![AppliedPack {
                pack_id: GENERATED_BASE_PACK_ID.to_owned(),
                pack_version: GENERATED_BASE_PACK_VERSION.to_owned(),
                layer: PackLayer::DefaultUniverse,
                content_hash: universe_topology_digest(universe)?,
            }],
        ),
        PackProvenance::ImportedDataPack(pack) => {
            let asset_by_id = pack
                .presentation_snapshot
                .assets
                .iter()
                .map(|asset| (asset.id.as_str(), asset))
                .collect::<BTreeMap<_, _>>();
            let programs = pack
                .presentation_snapshot
                .programs
                .iter()
                .map(|program| {
                    let logo = program
                        .logo_asset_id
                        .as_ref()
                        .and_then(|id| asset_by_id.get(id.as_str()))
                        .map(|asset| sim_editor::AssetReference {
                            relative_path: asset.path.clone(),
                            expected_hash: asset.sha256.clone(),
                        });
                    ProgramDefinition {
                        id: program.id.clone(),
                        location_name: program.location_name.clone(),
                        display_name: program.display_name.clone(),
                        short_name: program.short_name.clone(),
                        nickname: program.nickname.clone(),
                        conference_id: program.conference_id.clone(),
                        arena_id: program.arena_id.clone(),
                        primary_color: program.primary_color.clone(),
                        secondary_color: program.secondary_color.clone(),
                        logo,
                    }
                })
                .collect();
            let conferences = pack
                .presentation_snapshot
                .conferences
                .iter()
                .map(|conference| sim_editor::ConferenceDefinition {
                    id: conference.id.clone(),
                    display_name: conference.display_name.clone(),
                    short_name: conference.short_name.clone(),
                })
                .collect();
            let arenas = pack
                .presentation_snapshot
                .arenas
                .iter()
                .map(|arena| sim_editor::ArenaDefinition {
                    id: arena.id.clone(),
                    display_name: arena.display_name.clone(),
                    location_name: arena.location_name.clone(),
                    capacity: arena.capacity,
                })
                .collect();
            let rivalries = pack
                .presentation_snapshot
                .rivalries
                .iter()
                .map(|rivalry| sim_editor::RivalryDefinition {
                    id: rivalry.id.clone(),
                    display_name: rivalry.display_name.clone(),
                    program_ids: rivalry.program_ids.clone(),
                })
                .collect();
            let applied_packs = pack
                .presentation_snapshot
                .source_layers
                .iter()
                .map(|layer| AppliedPack {
                    pack_id: format!("pck_imported{}", &layer.layer_hash[..24]),
                    pack_version: layer.pack_version.clone(),
                    layer: match layer.kind {
                        SourceLayerKind::Base => PackLayer::DefaultUniverse,
                        SourceLayerKind::IdentityOverride => PackLayer::IdentityHistory,
                    },
                    content_hash: layer.layer_hash.clone(),
                })
                .collect();
            (programs, conferences, arenas, rivalries, applied_packs)
        }
    };
    let mut state = ResolvedPackState {
        schema_version: EDITOR_SCHEMA_VERSION,
        programs,
        conferences,
        arenas,
        rivalries,
        applied_packs,
        authoritative_digest: String::new(),
    };
    state.authoritative_digest = resolved_state_digest(&state).map_err(editor_error)?;
    if !verify_resolved_state_digest(&state) {
        return Err(PersistenceError::EditorPackDigestMismatch);
    }
    Ok(state)
}

fn load_stored_state(
    connection: &Connection,
) -> Result<Option<StoredEditorPackState>, PersistenceError> {
    let row = connection
        .query_row(
            "SELECT editor_schema_version, revision, source_topology_digest,
                    resolved_state_digest, asset_catalog_digest, authoritative_digest,
                    resolved_state_json
             FROM editor_pack_state WHERE singleton = 1",
            [],
            |row| {
                Ok((
                    row.get::<_, u16>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, String>(5)?,
                    row.get::<_, String>(6)?,
                ))
            },
        )
        .optional()?;
    row.map(|row| {
        Ok(StoredEditorPackState {
            editor_schema_version: row.0,
            revision: from_sqlite_u64(row.1)?,
            source_topology_digest: row.2,
            resolved_state_digest: row.3,
            asset_catalog_digest: row.4,
            authoritative_digest: row.5,
            resolved_state: serde_json::from_str(&row.6)?,
        })
    })
    .transpose()
}

fn validate_stored_state(
    state: &StoredEditorPackState,
    source_topology_digest: &str,
    asset_catalog_digest: &str,
    assets: &[KnownAsset],
) -> Result<(), PersistenceError> {
    let digest = stored_state_digest(state)?;
    if state.editor_schema_version != EDITOR_SCHEMA_VERSION
        || state.revision == 0
        || state.source_topology_digest != source_topology_digest
        || state.asset_catalog_digest != asset_catalog_digest
        || state.resolved_state_digest != state.resolved_state.authoritative_digest
        || !verify_resolved_state_digest(&state.resolved_state)
        || state.authoritative_digest != digest
        || resolved_topology_digest(&state.resolved_state)? != source_topology_digest
    {
        return Err(PersistenceError::EditorPackDigestMismatch);
    }
    validate_logo_references(&state.resolved_state, assets)
}

fn persist_state(
    connection: &Connection,
    current: &EditorContext,
    revision: u64,
    resolved_state: &ResolvedPackState,
) -> Result<(), PersistenceError> {
    if !verify_resolved_state_digest(resolved_state)
        || resolved_topology_digest(resolved_state)? != current.source_topology_digest
    {
        return Err(PersistenceError::EditorPackDigestMismatch);
    }
    validate_logo_references(resolved_state, &current.assets)?;
    let mut stored = StoredEditorPackState {
        editor_schema_version: EDITOR_SCHEMA_VERSION,
        revision,
        source_topology_digest: current.source_topology_digest.clone(),
        resolved_state_digest: resolved_state.authoritative_digest.clone(),
        asset_catalog_digest: current.asset_catalog_digest.clone(),
        authoritative_digest: String::new(),
        resolved_state: resolved_state.clone(),
    };
    stored.authoritative_digest = stored_state_digest(&stored)?;
    let payload = serde_json::to_string(resolved_state)?;
    let updated = if current.revision == 0 {
        connection.execute(
            "INSERT INTO editor_pack_state (
                singleton, editor_schema_version, revision, source_topology_digest,
                resolved_state_digest, asset_catalog_digest, authoritative_digest,
                resolved_state_json
             ) VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                stored.editor_schema_version,
                sqlite_u64(stored.revision)?,
                stored.source_topology_digest,
                stored.resolved_state_digest,
                stored.asset_catalog_digest,
                stored.authoritative_digest,
                payload,
            ],
        )?
    } else {
        connection.execute(
            "UPDATE editor_pack_state
             SET revision = ?1, resolved_state_digest = ?2, authoritative_digest = ?3,
                 resolved_state_json = ?4, updated_at = CURRENT_TIMESTAMP
             WHERE singleton = 1 AND revision = ?5 AND resolved_state_digest = ?6
               AND source_topology_digest = ?7 AND asset_catalog_digest = ?8",
            params![
                sqlite_u64(stored.revision)?,
                stored.resolved_state_digest,
                stored.authoritative_digest,
                payload,
                sqlite_u64(current.revision)?,
                current.resolved_state.authoritative_digest,
                current.source_topology_digest,
                current.asset_catalog_digest,
            ],
        )?
    };
    if updated != 1 {
        return Err(PersistenceError::EditorPackRevisionConflict);
    }
    Ok(())
}

fn stored_state_digest(state: &StoredEditorPackState) -> Result<String, PersistenceError> {
    editor_digest(&(
        STATE_DIGEST_DOMAIN,
        state.editor_schema_version,
        state.revision,
        &state.source_topology_digest,
        &state.resolved_state_digest,
        &state.asset_catalog_digest,
        &state.resolved_state,
    ))
}

fn observations_for_bundle(
    bundle: &PackBundle,
    assets: &[KnownAsset],
) -> Result<Vec<AssetObservation>, PersistenceError> {
    let available = assets
        .iter()
        .map(|asset| {
            (
                (asset.relative_path.as_str(), asset.content_hash.as_str()),
                asset,
            )
        })
        .collect::<BTreeMap<_, _>>();
    bundle
        .manifest
        .assets
        .iter()
        .map(|asset| {
            if !available.contains_key(&(asset.relative_path.as_str(), asset.content_hash.as_str())) {
                return Err(PersistenceError::InvalidEditorPack(format!(
                    "asset {} is not an existing verified content-addressed save asset; embedded and new asset payloads are unsupported",
                    asset.relative_path
                )));
            }
            Ok(AssetObservation {
                relative_path: asset.relative_path.clone(),
                observed_hash: asset.content_hash.clone(),
            })
        })
        .collect()
}

fn validate_logo_references(
    state: &ResolvedPackState,
    assets: &[KnownAsset],
) -> Result<(), PersistenceError> {
    let known = assets
        .iter()
        .map(|asset| (asset.relative_path.as_str(), asset.content_hash.as_str()))
        .collect::<BTreeSet<_>>();
    if state
        .programs
        .iter()
        .filter_map(|program| program.logo.as_ref())
        .any(|logo| !known.contains(&(logo.relative_path.as_str(), logo.expected_hash.as_str())))
    {
        return Err(PersistenceError::EditorPackDigestMismatch);
    }
    Ok(())
}

fn known_assets(provenance: &PackProvenance) -> Vec<KnownAsset> {
    let mut assets = match provenance {
        PackProvenance::LegacyGenerated(_) => Vec::new(),
        PackProvenance::ImportedDataPack(pack) => pack
            .presentation_snapshot
            .assets
            .iter()
            .map(known_asset)
            .collect(),
    };
    assets.sort_by(|left, right| {
        left.relative_path
            .cmp(&right.relative_path)
            .then_with(|| left.content_hash.cmp(&right.content_hash))
    });
    assets
}

fn known_asset(asset: &StoredAssetReference) -> KnownAsset {
    KnownAsset {
        relative_path: asset.path.clone(),
        content_hash: asset.sha256.clone(),
    }
}

fn universe_topology_digest(universe: &UniverseSnapshot) -> Result<String, PersistenceError> {
    let programs = universe
        .programs
        .iter()
        .map(|program| (&program.id, &program.conference_id, &program.arena_id))
        .collect::<Vec<_>>();
    let conferences = universe
        .conferences
        .iter()
        .map(|conference| &conference.id)
        .collect::<Vec<_>>();
    let arenas = universe
        .arenas
        .iter()
        .map(|arena| &arena.id)
        .collect::<Vec<_>>();
    let rivalries = universe
        .rivalries
        .iter()
        .map(|rivalry| (&rivalry.id, &rivalry.program_ids))
        .collect::<Vec<_>>();
    editor_digest(&(
        TOPOLOGY_DIGEST_DOMAIN,
        programs,
        conferences,
        arenas,
        rivalries,
    ))
}

fn resolved_topology_digest(state: &ResolvedPackState) -> Result<String, PersistenceError> {
    let programs = state
        .programs
        .iter()
        .map(|program| (&program.id, &program.conference_id, &program.arena_id))
        .collect::<Vec<_>>();
    let conferences = state
        .conferences
        .iter()
        .map(|conference| &conference.id)
        .collect::<Vec<_>>();
    let arenas = state
        .arenas
        .iter()
        .map(|arena| &arena.id)
        .collect::<Vec<_>>();
    let rivalries = state
        .rivalries
        .iter()
        .map(|rivalry| (&rivalry.id, &rivalry.program_ids))
        .collect::<Vec<_>>();
    editor_digest(&(
        TOPOLOGY_DIGEST_DOMAIN,
        programs,
        conferences,
        arenas,
        rivalries,
    ))
}

fn authority(context: &EditorContext, audit: &AuditState) -> EditorPackAuthority {
    EditorPackAuthority {
        revision: context.revision,
        state_digest: context.resolved_state.authoritative_digest.clone(),
        history_digest: context.history_digest.clone(),
        asset_catalog_digest: context.asset_catalog_digest.clone(),
        source_topology_digest: context.source_topology_digest.clone(),
        current_parent_pack_id: context
            .resolved_state
            .applied_packs
            .last()
            .map_or_else(String::new, |pack| pack.pack_id.clone()),
        applied_pack_ids: context
            .resolved_state
            .applied_packs
            .iter()
            .map(|pack| pack.pack_id.clone())
            .collect(),
        receipt_count: audit.receipt_count,
        audit_digest: audit.audit_digest.clone(),
    }
}

fn validate_expected_authority(
    request: &EditorPackDecisionRequest,
    context: &EditorContext,
) -> Result<(), PersistenceError> {
    if request.expected_revision != context.revision
        || request.expected_state_digest != context.resolved_state.authoritative_digest
        || request.expected_history_digest != context.history_digest
        || request.expected_asset_catalog_digest != context.asset_catalog_digest
    {
        return Err(PersistenceError::EditorPackRevisionConflict);
    }
    Ok(())
}

fn validate_receipt_chain(connection: &Connection) -> Result<AuditState, PersistenceError> {
    let audit = connection.query_row(
        "SELECT receipt_count, audit_digest FROM editor_pack_audit WHERE singleton = 1",
        [],
        |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
    )?;
    let audit = AuditState {
        receipt_count: from_sqlite_u64(audit.0)?,
        audit_digest: audit.1,
    };
    let mut statement = connection.prepare(
        "SELECT sequence, request_id, decision, request_hash, source_revision,
                source_state_digest, source_history_digest, source_asset_catalog_digest,
                pack_id, pack_version, pack_content_hash, preview_digest, plan_digest,
                outcome, resulting_revision, resulting_state_digest, result_hash, result_json,
                previous_receipt_digest, receipt_digest
         FROM editor_pack_receipts ORDER BY sequence",
    )?;
    let rows = statement.query_map([], decode_receipt_row)?;
    let mut previous = String::new();
    let mut count = 0_u64;
    for row in rows {
        let row = row?;
        count += 1;
        let result: EditorPackDecisionResult = serde_json::from_str(&row.result_json)?;
        if row.sequence != count
            || row.previous_receipt_digest != previous
            || editor_digest(&(RESULT_DIGEST_DOMAIN, row.result_json.as_str()))? != row.result_hash
            || normalized_result_hash(&result)?
                != normalized_result_hash_from_json(&row.result_json)?
            || !verify_application_result_digest(&result.application)
            || row.receipt_digest != receipt_digest_from_row(&row, &result)?
            || result.request_id != row.request_id
            || result.receipt_sequence != row.sequence
            || result.authority.audit_digest != row.receipt_digest
        {
            return Err(PersistenceError::EditorPackDigestMismatch);
        }
        previous = row.receipt_digest;
    }
    if audit.receipt_count != count || audit.audit_digest != previous {
        return Err(PersistenceError::EditorPackDigestMismatch);
    }
    Ok(audit)
}

fn decode_receipt_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<ReceiptRow> {
    Ok(ReceiptRow {
        sequence: u64::try_from(row.get::<_, i64>(0)?).unwrap_or(u64::MAX),
        request_id: row.get(1)?,
        decision: row.get(2)?,
        request_hash: row.get(3)?,
        source_revision: u64::try_from(row.get::<_, i64>(4)?).unwrap_or(u64::MAX),
        source_state_digest: row.get(5)?,
        source_history_digest: row.get(6)?,
        source_asset_catalog_digest: row.get(7)?,
        pack_id: row.get(8)?,
        pack_version: row.get(9)?,
        pack_content_hash: row.get(10)?,
        preview_digest: row.get(11)?,
        plan_digest: row.get(12)?,
        outcome: row.get(13)?,
        resulting_revision: u64::try_from(row.get::<_, i64>(14)?).unwrap_or(u64::MAX),
        resulting_state_digest: row.get(15)?,
        result_hash: row.get(16)?,
        result_json: row.get(17)?,
        previous_receipt_digest: row.get(18)?,
        receipt_digest: row.get(19)?,
    })
}

fn receipt_digest_from_row(
    row: &ReceiptRow,
    result: &EditorPackDecisionResult,
) -> Result<String, PersistenceError> {
    let normalized_hash = normalized_result_hash(result)?;
    editor_digest(&ReceiptDigestPayload {
        domain: RECEIPT_DIGEST_DOMAIN,
        sequence: row.sequence,
        request_id: &row.request_id,
        decision: &row.decision,
        request_hash: &row.request_hash,
        source_revision: row.source_revision,
        source_state_digest: &row.source_state_digest,
        source_history_digest: &row.source_history_digest,
        source_asset_catalog_digest: &row.source_asset_catalog_digest,
        pack_id: &row.pack_id,
        pack_version: &row.pack_version,
        pack_content_hash: &row.pack_content_hash,
        preview_digest: &row.preview_digest,
        plan_digest: &row.plan_digest,
        outcome: &row.outcome,
        resulting_revision: row.resulting_revision,
        resulting_state_digest: &row.resulting_state_digest,
        normalized_result_hash: &normalized_hash,
        previous_receipt_digest: &row.previous_receipt_digest,
    })
}

#[allow(clippy::too_many_arguments)]
fn receipt_digest(
    sequence: u64,
    request_id: &str,
    decision: &str,
    request_hash: &str,
    context: &EditorContext,
    manifest: &PackManifest,
    preview: &CompatibilityPreview,
    outcome: &str,
    resulting_revision: u64,
    resulting_state_digest: &str,
    normalized_result_hash: &str,
    previous_receipt_digest: &str,
) -> Result<String, PersistenceError> {
    editor_digest(&ReceiptDigestPayload {
        domain: RECEIPT_DIGEST_DOMAIN,
        sequence,
        request_id,
        decision,
        request_hash,
        source_revision: context.revision,
        source_state_digest: &context.resolved_state.authoritative_digest,
        source_history_digest: &context.history_digest,
        source_asset_catalog_digest: &context.asset_catalog_digest,
        pack_id: &manifest.pack_id,
        pack_version: &manifest.pack_version,
        pack_content_hash: &manifest.declared_content_hash,
        preview_digest: &preview.authoritative_digest,
        plan_digest: &preview.plan.authoritative_digest,
        outcome,
        resulting_revision,
        resulting_state_digest,
        normalized_result_hash,
        previous_receipt_digest,
    })
}

fn normalized_result_hash(result: &EditorPackDecisionResult) -> Result<String, PersistenceError> {
    let mut normalized = result.clone();
    normalized.authority.audit_digest.clear();
    normalized.idempotent_replay = false;
    editor_digest(&(RESULT_DIGEST_DOMAIN, normalized))
}

fn normalized_result_hash_from_json(value: &str) -> Result<String, PersistenceError> {
    normalized_result_hash(&serde_json::from_str(value)?)
}

fn load_replay(
    connection: &Connection,
    request_id: &str,
    request_hash: &str,
) -> Result<Option<EditorPackDecisionResult>, PersistenceError> {
    let existing = connection
        .query_row(
            "SELECT request_hash, result_json FROM editor_pack_receipts WHERE request_id = ?1",
            [request_id],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
        )
        .optional()?;
    let Some((stored_hash, result_json)) = existing else {
        return Ok(None);
    };
    if stored_hash != request_hash {
        return Err(PersistenceError::EditorPackRequestConflict);
    }
    let mut result: EditorPackDecisionResult = serde_json::from_str(&result_json)?;
    result.idempotent_replay = true;
    Ok(Some(result))
}

pub(super) fn validate_editor_pack_backup_history(
    connection: &Connection,
) -> Result<serde_json::Value, PersistenceError> {
    let context = load_editor_context(connection)?;
    let audit = validate_receipt_chain(connection)?;
    let stored = load_stored_state(connection)?;
    Ok(serde_json::json!({
        "state": stored,
        "derivedAuthority": authority(&context, &audit),
    }))
}

fn validate_request_id(request_id: &str) -> Result<(), PersistenceError> {
    if request_id.is_empty() || request_id.len() > 128 || request_id.chars().any(char::is_control) {
        return Err(PersistenceError::InvalidEditorPack(
            "request ID must contain 1 to 128 printable characters".to_owned(),
        ));
    }
    Ok(())
}

fn decision_name(decision: EditorPackDecision) -> &'static str {
    match decision {
        EditorPackDecision::Apply => "apply",
        EditorPackDecision::Reject => "reject",
    }
}

fn error_diagnostic(message: String) -> CompatibilityDiagnostic {
    CompatibilityDiagnostic {
        severity: DiagnosticSeverity::Error,
        code: "save-pack-compatibility-blocked".to_owned(),
        message,
        entity_ids: Vec::new(),
    }
}

fn editor_error(error: impl ToString) -> PersistenceError {
    PersistenceError::InvalidEditorPack(error.to_string())
}

fn editor_digest(value: &impl Serialize) -> Result<String, PersistenceError> {
    let bytes = serde_json::to_vec(value)?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

fn sqlite_u64(value: u64) -> Result<i64, PersistenceError> {
    i64::try_from(value).map_err(|_| PersistenceError::EditorPackRevisionConflict)
}

fn from_sqlite_u64(value: i64) -> Result<u64, PersistenceError> {
    u64::try_from(value).map_err(|_| PersistenceError::EditorPackDigestMismatch)
}

#[cfg(test)]
mod tests {
    use tempfile::tempdir;

    use sim_editor::{
        ApplicationOutcome, ConferencePatch, OverlayPackContent, PackCategory, PackContent,
        PackKind, ProgramPatch, seal_pack,
    };

    use super::*;

    fn identity_pack_json(
        authority: &EditorPackAuthority,
        program_id: sim_models::ProgramId,
    ) -> String {
        let bundle = seal_pack(PackBundle {
            manifest: PackManifest {
                schema_version: sim_editor::PACK_SCHEMA_VERSION,
                pack_id: "pck_coastalrefresh".to_owned(),
                pack_version: "1.0.0".to_owned(),
                kind: PackKind::Identity,
                layer: PackLayer::IdentityHistory,
                compatible_game_versions: vec!["0.1.0".to_owned()],
                parent_pack_id: Some(authority.current_parent_pack_id.clone()),
                author: "Test Studio".to_owned(),
                attribution: "Persistence fixture".to_owned(),
                categories: vec![PackCategory::Programs, PackCategory::Identities],
                assets: Vec::new(),
                declared_content_hash: String::new(),
            },
            content: PackContent::Overlay(OverlayPackContent {
                program_patches: vec![ProgramPatch {
                    program_id,
                    location_name: None,
                    display_name: Some("Harbor State Captains".to_owned()),
                    short_name: Some("HSC".to_owned()),
                    nickname: Some(Some("Captains".to_owned())),
                    conference_id: None,
                    arena_id: None,
                    primary_color: Some("#0b4f6c".to_owned()),
                    secondary_color: Some("#f4d35e".to_owned()),
                    logo: None,
                }],
                conference_patches: Vec::<ConferencePatch>::new(),
                added_programs: Vec::new(),
                added_conferences: Vec::new(),
                added_arenas: Vec::new(),
                added_rivalries: Vec::new(),
                removed_program_ids: Vec::new(),
                removed_conference_ids: Vec::new(),
                removed_arena_ids: Vec::new(),
                removed_rivalry_ids: Vec::new(),
            }),
        })
        .expect("seal identity pack");
        serde_json::to_string(&bundle).expect("encode pack")
    }

    #[test]
    fn preview_apply_replay_conflict_reopen_and_tamper_are_authoritative() {
        let directory = tempdir().expect("temp directory");
        let database_path = directory.path().join("editor-pack.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open save");
        let world = store
            .create_generated_world(4102, 2026)
            .expect("create world");
        let initial_authority = store
            .load_editor_pack_authority()
            .expect("initial authority");
        assert_eq!(initial_authority.revision, 0);
        let pack_json =
            identity_pack_json(&initial_authority, world.universe.programs[0].id.clone());
        let before_backup = super::super::SaveStore::backup_authoritative_digest(
            &store.connection,
            super::super::SAVE_SCHEMA_VERSION,
        )
        .expect("backup before preview");
        let preview = store
            .preview_editor_pack_json("editor-preview", &pack_json)
            .expect("preview");
        assert!(preview.can_apply);
        assert_eq!(preview.authority, initial_authority);
        assert_eq!(
            super::super::SaveStore::backup_authoritative_digest(
                &store.connection,
                super::super::SAVE_SCHEMA_VERSION,
            )
            .expect("backup after preview"),
            before_backup,
            "preview is read-only"
        );
        let request = EditorPackDecisionRequest {
            request_id: "editor-apply".to_owned(),
            decision: EditorPackDecision::Apply,
            expected_revision: preview.authority.revision,
            expected_state_digest: preview.authority.state_digest.clone(),
            expected_history_digest: preview.authority.history_digest.clone(),
            expected_asset_catalog_digest: preview.authority.asset_catalog_digest.clone(),
            preview_digest: preview.preview_digest.clone().expect("preview digest"),
            pack_json: pack_json.clone(),
        };
        let applied = store.decide_editor_pack(&request).expect("apply");
        assert_eq!(applied.authority.revision, 1);
        assert_eq!(applied.authority.receipt_count, 1);
        assert_eq!(applied.application.outcome, ApplicationOutcome::Applied);
        assert!(!applied.idempotent_replay);
        let replay = store.decide_editor_pack(&request).expect("replay");
        assert!(replay.idempotent_replay);
        assert_eq!(replay.receipt_sequence, applied.receipt_sequence);

        let mut conflict = request.clone();
        conflict.decision = EditorPackDecision::Reject;
        assert!(matches!(
            store.decide_editor_pack(&conflict),
            Err(PersistenceError::EditorPackRequestConflict)
        ));
        let presentation = store.load_editor_pack_presentation().expect("presentation");
        assert_eq!(
            presentation.universe.programs[0].display_name,
            "Harbor State Captains"
        );
        drop(store);

        let reopened = SaveStore::open(&database_path).expect("reopen");
        assert_eq!(
            reopened
                .load_editor_pack_authority()
                .expect("reopened authority")
                .revision,
            1
        );
        reopened
            .connection
            .execute(
                "UPDATE editor_pack_receipts SET source_state_digest = ?1 WHERE sequence = 1",
                ["0".repeat(64)],
            )
            .expect("tamper receipt");
        assert!(matches!(
            reopened.load_editor_pack_authority(),
            Err(PersistenceError::EditorPackDigestMismatch)
        ));
    }

    #[test]
    fn reject_is_durable_without_changing_revision_and_assets_must_already_exist() {
        let directory = tempdir().expect("temp directory");
        let database_path = directory.path().join("editor-pack-reject.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open save");
        let world = store
            .create_generated_world(4103, 2026)
            .expect("create world");
        let authority = store.load_editor_pack_authority().expect("authority");
        let pack_json = identity_pack_json(&authority, world.universe.programs[0].id.clone());
        let preview = store
            .preview_editor_pack_json("editor-reject-preview", &pack_json)
            .expect("preview");
        let rejected = store
            .decide_editor_pack(&EditorPackDecisionRequest {
                request_id: "editor-reject".to_owned(),
                decision: EditorPackDecision::Reject,
                expected_revision: preview.authority.revision,
                expected_state_digest: preview.authority.state_digest.clone(),
                expected_history_digest: preview.authority.history_digest.clone(),
                expected_asset_catalog_digest: preview.authority.asset_catalog_digest.clone(),
                preview_digest: preview.preview_digest.expect("preview digest"),
                pack_json: pack_json.clone(),
            })
            .expect("reject");
        assert_eq!(rejected.authority.revision, 0);
        assert_eq!(rejected.authority.receipt_count, 1);
        assert_eq!(rejected.application.outcome, ApplicationOutcome::Rejected);

        let mut with_asset: serde_json::Value =
            serde_json::from_str(&pack_json).expect("pack json");
        with_asset["manifest"]["assets"] = serde_json::json!([{
            "relativePath": "logos/new.svg",
            "contentHash": "a".repeat(64),
            "kind": "logo"
        }]);
        let blocked = store
            .preview_editor_pack_json("editor-asset-preview", &with_asset.to_string())
            .expect("asset preview");
        assert!(!blocked.can_apply);
        assert!(blocked.diagnostics.iter().any(|diagnostic| {
            diagnostic
                .message
                .contains("existing verified content-addressed save asset")
        }));
    }

    #[test]
    fn version_nineteen_migrates_to_empty_editor_authority_without_rewriting_world() {
        let directory = tempdir().expect("temp directory");
        let database_path = directory.path().join("editor-pack-v19.sqlite");
        let expected_world = {
            let mut store = SaveStore::open(&database_path).expect("open save");
            store
                .create_generated_world(4104, 2026)
                .expect("create world")
        };
        let connection = Connection::open(&database_path).expect("open downgrade fixture");
        connection
            .execute_batch(
                "DROP TABLE editor_pack_receipts;
                 DROP TABLE editor_pack_audit;
                 DROP TABLE editor_pack_state;
                 DROP TABLE live_game_session_checkpoint;
                 DELETE FROM schema_migrations WHERE version IN (20, 21);
                 UPDATE save_metadata SET schema_version = 19 WHERE singleton = 1;
                 PRAGMA user_version = 19;",
            )
            .expect("downgrade to schema 19");
        drop(connection);

        let migrated = SaveStore::open(&database_path).expect("migrate schema 19");
        assert_eq!(
            migrated
                .load_world_snapshot()
                .expect("load world")
                .expect("world"),
            expected_world
        );
        let authority = migrated
            .load_editor_pack_authority()
            .expect("derived authority");
        assert_eq!(authority.revision, 0);
        assert_eq!(authority.receipt_count, 0);
        assert!(authority.audit_digest.is_empty());
        assert_eq!(
            SaveStore::inspect_schema_version(&database_path).expect("schema version"),
            super::super::SAVE_SCHEMA_VERSION
        );
    }
}
