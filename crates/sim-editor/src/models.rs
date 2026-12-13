use serde::{Deserialize, Serialize};
use sim_models::{ArenaId, CoachId, ConferenceId, PlayerId, ProgramId, RivalryId, SaveId};
use thiserror::Error;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PackKind {
    Base,
    Identity,
    Override,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PackLayer {
    EngineBaseline,
    DefaultUniverse,
    IdentityHistory,
    RosterCoach,
    UserOverride,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PackCategory {
    Programs,
    Conferences,
    Arenas,
    Rivalries,
    Identities,
    Logos,
    History,
    Rosters,
    Coaches,
    Rulesets,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AssetKind {
    Logo,
    Portrait,
    Other,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AssetDescriptor {
    pub relative_path: String,
    pub content_hash: String,
    pub kind: AssetKind,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AssetReference {
    pub relative_path: String,
    pub expected_hash: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AssetObservation {
    pub relative_path: String,
    pub observed_hash: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackManifest {
    pub schema_version: u16,
    pub pack_id: String,
    pub pack_version: String,
    pub kind: PackKind,
    pub layer: PackLayer,
    pub compatible_game_versions: Vec<String>,
    pub parent_pack_id: Option<String>,
    pub author: String,
    pub attribution: String,
    pub categories: Vec<PackCategory>,
    pub assets: Vec<AssetDescriptor>,
    pub declared_content_hash: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ConferenceDefinition {
    pub id: ConferenceId,
    pub display_name: String,
    pub short_name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ArenaDefinition {
    pub id: ArenaId,
    pub display_name: String,
    pub location_name: String,
    pub capacity: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProgramDefinition {
    pub id: ProgramId,
    pub location_name: String,
    pub display_name: String,
    pub short_name: String,
    pub nickname: Option<String>,
    pub conference_id: ConferenceId,
    pub arena_id: ArenaId,
    pub primary_color: String,
    pub secondary_color: String,
    pub logo: Option<AssetReference>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RivalryDefinition {
    pub id: RivalryId,
    pub display_name: String,
    pub program_ids: [ProgramId; 2],
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BasePackContent {
    pub programs: Vec<ProgramDefinition>,
    pub conferences: Vec<ConferenceDefinition>,
    pub arenas: Vec<ArenaDefinition>,
    pub rivalries: Vec<RivalryDefinition>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProgramPatch {
    pub program_id: ProgramId,
    pub location_name: Option<String>,
    pub display_name: Option<String>,
    pub short_name: Option<String>,
    pub nickname: Option<Option<String>>,
    pub conference_id: Option<ConferenceId>,
    pub arena_id: Option<ArenaId>,
    pub primary_color: Option<String>,
    pub secondary_color: Option<String>,
    pub logo: Option<Option<AssetReference>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ConferencePatch {
    pub conference_id: ConferenceId,
    pub display_name: Option<String>,
    pub short_name: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OverlayPackContent {
    pub program_patches: Vec<ProgramPatch>,
    pub conference_patches: Vec<ConferencePatch>,
    pub added_programs: Vec<ProgramDefinition>,
    pub added_conferences: Vec<ConferenceDefinition>,
    pub added_arenas: Vec<ArenaDefinition>,
    pub added_rivalries: Vec<RivalryDefinition>,
    pub removed_program_ids: Vec<ProgramId>,
    pub removed_conference_ids: Vec<ConferenceId>,
    pub removed_arena_ids: Vec<ArenaId>,
    pub removed_rivalry_ids: Vec<RivalryId>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "contentType", content = "content")]
pub enum PackContent {
    Base(BasePackContent),
    Overlay(OverlayPackContent),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackBundle {
    pub manifest: PackManifest,
    pub content: PackContent,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackImport {
    pub bundle: PackBundle,
    pub observed_assets: Vec<AssetObservation>,
}

/// Reference-only roster/coach sidecar for pack schemas that declare
/// `Rosters` or `Coaches`.
///
/// This does not contain ratings, contracts, roles, or editor mutations. It
/// only proves that stable player and coach IDs bind to valid programs and to
/// each other without duplicate roster assignments.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RosterCoachReferenceSet {
    pub schema_version: u16,
    pub coaches: Vec<CoachProgramReference>,
    pub players: Vec<PlayerRosterReference>,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CoachProgramReference {
    pub coach_id: CoachId,
    pub program_id: ProgramId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlayerRosterReference {
    pub player_id: PlayerId,
    pub program_id: ProgramId,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub coach_id: Option<CoachId>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AppliedPack {
    pub pack_id: String,
    pub pack_version: String,
    pub layer: PackLayer,
    pub content_hash: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ResolvedPackState {
    pub schema_version: u16,
    pub programs: Vec<ProgramDefinition>,
    pub conferences: Vec<ConferenceDefinition>,
    pub arenas: Vec<ArenaDefinition>,
    pub rivalries: Vec<RivalryDefinition>,
    pub applied_packs: Vec<AppliedPack>,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HistoricalReference {
    pub reference_id: String,
    pub program_ids: Vec<ProgramId>,
    pub conference_ids: Vec<ConferenceId>,
    pub authoritative_result_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SavePackSnapshot {
    pub schema_version: u16,
    pub save_id: SaveId,
    pub resolved_state: ResolvedPackState,
    pub history: Vec<HistoricalReference>,
    pub history_digest: String,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ChangeKind {
    DisplayIdentity,
    AssetReference,
    ProgramConferenceMove,
    ProgramArenaMove,
    AddProgram,
    RemoveProgram,
    AddConference,
    RemoveConference,
    AddArena,
    RemoveArena,
    AddRivalry,
    RemoveRivalry,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackChange {
    pub kind: ChangeKind,
    pub entity_id: String,
    pub field: String,
    pub before: Option<String>,
    pub after: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DiagnosticSeverity {
    Warning,
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CompatibilityDiagnostic {
    pub severity: DiagnosticSeverity,
    pub code: String,
    pub message: String,
    pub entity_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MigrationDeclaration {
    pub migration_id: String,
    pub from_state_digest: String,
    pub to_pack_id: String,
    pub allowed_change_kinds: Vec<ChangeKind>,
    pub preserves_historical_ids: bool,
    pub implementation_digest: String,
    pub declaration_digest: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CompatibilityStatus {
    Compatible,
    RequiresMigration,
    Blocked,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum JsonCompatibilityStatus {
    Supported,
    FutureSchema,
    LegacySchema,
    Invalid,
    Oversized,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackJsonCompatibilityPreview {
    pub status: JsonCompatibilityStatus,
    pub declared_schema_version: Option<u16>,
    pub supported_schema_version: u16,
    pub pack_id: Option<String>,
    pub payload_bytes: u64,
    pub payload_digest: Option<String>,
    pub diagnostics: Vec<CompatibilityDiagnostic>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlanAction {
    ApplyIdentity,
    ApplyWithMigration,
    Reject,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CompatibilityReport {
    pub status: CompatibilityStatus,
    pub pack_id: String,
    pub base_state_digest: String,
    pub proposed_state_digest: Option<String>,
    pub history_digest_before: String,
    pub history_digest_after: String,
    pub changes: Vec<PackChange>,
    pub diagnostics: Vec<CompatibilityDiagnostic>,
    pub migration_id: Option<String>,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackTransactionPlan {
    pub plan_id: String,
    pub action: PlanAction,
    pub pack: PackBundle,
    pub base_state_digest: String,
    pub expected_state: Option<ResolvedPackState>,
    pub expected_history_digest: String,
    pub migration_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub migration_declaration: Option<MigrationDeclaration>,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CompatibilityPreview {
    pub schema_version: u16,
    pub report: CompatibilityReport,
    pub plan: PackTransactionPlan,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TransactionDecision {
    Apply,
    Reject,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ApplicationOutcome {
    Applied,
    AlreadyApplied,
    Rejected,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ApplicationResult {
    pub schema_version: u16,
    pub outcome: ApplicationOutcome,
    pub snapshot: SavePackSnapshot,
    pub plan_digest: String,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExportRequest {
    pub pack_id: String,
    pub pack_version: String,
    pub author: String,
    pub attribution: String,
    pub compatible_game_versions: Vec<String>,
    pub parent_pack_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackExport {
    pub schema_version: u16,
    pub bundle: PackBundle,
    pub canonical_json: String,
    pub migration_report: CompatibilityReport,
    pub authoritative_digest: String,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum EditorError {
    #[error("unsupported editor or pack schema version {0}")]
    UnsupportedSchema(u16),
    #[error("invalid pack: {0}")]
    InvalidPack(String),
    #[error("pack hash mismatch: {0}")]
    HashMismatch(String),
    #[error("invalid asset reference: {0}")]
    InvalidAsset(String),
    #[error("layer conflict: {0}")]
    LayerConflict(String),
    #[error("referential integrity failure: {0}")]
    ReferentialIntegrity(String),
    #[error("compatibility preview is stale or invalid: {0}")]
    StalePreview(String),
    #[error("pack application is blocked: {0}")]
    ApplicationBlocked(String),
    #[error("serialization failed: {0}")]
    Serialization(String),
}
