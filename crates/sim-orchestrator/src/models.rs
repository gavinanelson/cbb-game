use serde::{Deserialize, Serialize};
use sim_models::{CoachId, GameId, PlayerId, ProgramId, SaveId, SeasonId, SeasonPhase};
use thiserror::Error;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DomainKind {
    World,
    Recruiting,
    Economy,
    Careers,
    Development,
    Programs,
    Postseason,
    Ai,
    Editor,
}

impl DomainKind {
    pub const ALL: [Self; 9] = [
        Self::World,
        Self::Recruiting,
        Self::Economy,
        Self::Careers,
        Self::Development,
        Self::Programs,
        Self::Postseason,
        Self::Ai,
        Self::Editor,
    ];
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum WorkflowPhase {
    OffseasonReview,
    DraftRetention,
    TransferWindow,
    Recruiting,
    AgreementsFundraising,
    RosterFinalization,
    Preseason,
    EarlySigning,
    NonConference,
    Conference,
    ConferenceTournament,
    NationalPostseason,
    ArchiveRollover,
}

impl WorkflowPhase {
    #[must_use]
    pub const fn world_phase(self) -> SeasonPhase {
        match self {
            Self::OffseasonReview
            | Self::DraftRetention
            | Self::TransferWindow
            | Self::Recruiting
            | Self::AgreementsFundraising
            | Self::RosterFinalization => SeasonPhase::Offseason,
            Self::Preseason | Self::EarlySigning => SeasonPhase::Preseason,
            Self::NonConference => SeasonPhase::NonConference,
            Self::Conference => SeasonPhase::Conference,
            Self::ConferenceTournament => SeasonPhase::ConferenceTournament,
            Self::NationalPostseason => SeasonPhase::NationalPostseason,
            Self::ArchiveRollover => SeasonPhase::SeasonArchive,
        }
    }

    #[must_use]
    pub const fn next(self) -> Option<Self> {
        match self {
            Self::OffseasonReview => Some(Self::DraftRetention),
            Self::DraftRetention => Some(Self::TransferWindow),
            Self::TransferWindow => Some(Self::Recruiting),
            Self::Recruiting => Some(Self::AgreementsFundraising),
            Self::AgreementsFundraising => Some(Self::RosterFinalization),
            Self::RosterFinalization => Some(Self::Preseason),
            Self::Preseason => Some(Self::EarlySigning),
            Self::EarlySigning => Some(Self::NonConference),
            Self::NonConference => Some(Self::Conference),
            Self::Conference => Some(Self::ConferenceTournament),
            Self::ConferenceTournament => Some(Self::NationalPostseason),
            Self::NationalPostseason => Some(Self::ArchiveRollover),
            Self::ArchiveRollover => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AdvanceKind {
    Day,
    Week,
    Phase,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CheckpointKind {
    Validate,
    Calendar,
    ScheduledGames,
    AiDecisions,
    Recruiting,
    Economy,
    Development,
    Careers,
    Programs,
    Postseason,
    Editor,
    Commit,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ExternalActionKind {
    AdvanceCalendar,
    ResolveScheduledGames,
    PlanAiPrograms,
    ResolveRecruitingWindow,
    ReconcileContractsAndPayments,
    ResolveDevelopmentRecoveryAcademicsDiscipline,
    ResolvePortalDraftAndEligibility,
    ResolveProgramExpectationsAndJobs,
    SelectArchiveAndRolloverPostseason,
    PreviewOrApplyIdentityPack,
}

impl ExternalActionKind {
    #[must_use]
    pub const fn domain(self) -> DomainKind {
        match self {
            Self::AdvanceCalendar | Self::ResolveScheduledGames => DomainKind::World,
            Self::PlanAiPrograms => DomainKind::Ai,
            Self::ResolveRecruitingWindow => DomainKind::Recruiting,
            Self::ReconcileContractsAndPayments => DomainKind::Economy,
            Self::ResolveDevelopmentRecoveryAcademicsDiscipline => DomainKind::Development,
            Self::ResolvePortalDraftAndEligibility => DomainKind::Careers,
            Self::ResolveProgramExpectationsAndJobs => DomainKind::Programs,
            Self::SelectArchiveAndRolloverPostseason => DomainKind::Postseason,
            Self::PreviewOrApplyIdentityPack => DomainKind::Editor,
        }
    }

    #[must_use]
    pub const fn checkpoint(self) -> CheckpointKind {
        match self {
            Self::AdvanceCalendar => CheckpointKind::Calendar,
            Self::ResolveScheduledGames => CheckpointKind::ScheduledGames,
            Self::PlanAiPrograms => CheckpointKind::AiDecisions,
            Self::ResolveRecruitingWindow => CheckpointKind::Recruiting,
            Self::ReconcileContractsAndPayments => CheckpointKind::Economy,
            Self::ResolveDevelopmentRecoveryAcademicsDiscipline => CheckpointKind::Development,
            Self::ResolvePortalDraftAndEligibility => CheckpointKind::Careers,
            Self::ResolveProgramExpectationsAndJobs => CheckpointKind::Programs,
            Self::SelectArchiveAndRolloverPostseason => CheckpointKind::Postseason,
            Self::PreviewOrApplyIdentityPack => CheckpointKind::Editor,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DomainStateReference {
    pub domain: DomainKind,
    pub schema_version: u16,
    pub state_version: String,
    pub revision: u64,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "entityType", content = "entityId")]
pub enum EntityKey {
    Program(ProgramId),
    Player(PlayerId),
    Coach(CoachId),
    Game(GameId),
    Season(SeasonId),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AuthorityClaim {
    pub entity: EntityKey,
    pub authoritative_domain: DomainKind,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FinancialInvariantEvidence {
    pub program_id: ProgramId,
    pub spendable_capacity_cents: i64,
    pub guarantee_required_cents: i64,
    pub guarantee_reserved_cents: i64,
    pub cash_posted_cents: i64,
    pub endorsement_opportunity_cents: i64,
    pub endorsement_cash_applied_cents: i64,
    pub transaction_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RosterInvariantEvidence {
    pub program_id: ProgramId,
    pub maximum_slots: u8,
    pub minimum_eligible_players: u8,
    pub player_ids: Vec<PlayerId>,
    pub eligible_player_ids: Vec<PlayerId>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum GameProgressStatus {
    Scheduled,
    Final,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GameProgressEvidence {
    pub game_id: GameId,
    pub scheduled_day: u16,
    pub status: GameProgressStatus,
    pub home_program_id: ProgramId,
    pub away_program_id: ProgramId,
    pub home_score: Option<u16>,
    pub away_score: Option<u16>,
    pub result_digest: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum HistoryTransition {
    Preserved,
    Extended,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HistoryInvariantEvidence {
    pub transition: HistoryTransition,
    pub before_digest: String,
    pub after_digest: String,
    pub includes_previous_history: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CrossDomainInvariantSnapshot {
    pub schema_version: u16,
    pub authority_claims: Vec<AuthorityClaim>,
    pub finances: Vec<FinancialInvariantEvidence>,
    pub rosters: Vec<RosterInvariantEvidence>,
    pub games: Vec<GameProgressEvidence>,
    pub history: HistoryInvariantEvidence,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AcceptedAction {
    pub action_id: String,
    pub kind: ExternalActionKind,
    pub input_digest: String,
    pub output_digest: String,
    pub receipt_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CheckpointRecord {
    pub checkpoint_id: String,
    pub ordinal: u64,
    pub season_id: SeasonId,
    pub season_year: u16,
    pub day: u16,
    pub phase: WorkflowPhase,
    pub advance_kind: AdvanceKind,
    pub action_ids: Vec<String>,
    pub aggregate_before_digest: String,
    pub invariant_digest: String,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DynastyAggregate {
    pub schema_version: u16,
    pub engine_version: String,
    pub save_id: SaveId,
    pub season_id: SeasonId,
    pub season_year: u16,
    pub day: u16,
    pub phase: WorkflowPhase,
    pub revision: u64,
    pub domain_states: Vec<DomainStateReference>,
    pub authority_registry: Vec<AuthorityClaim>,
    pub observed_financial_transaction_ids: Vec<String>,
    pub history_digest: String,
    pub accepted_actions: Vec<AcceptedAction>,
    pub checkpoints: Vec<CheckpointRecord>,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TransitionCommand {
    pub request_id: String,
    pub expected_aggregate_digest: String,
    pub advance_kind: AdvanceKind,
    pub target_season_id: SeasonId,
    pub target_season_year: u16,
    pub target_day: u16,
    pub target_phase: WorkflowPhase,
    pub additional_actions: Vec<ExternalActionKind>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExternalActionRequirement {
    pub action_id: String,
    pub kind: ExternalActionKind,
    pub domain: DomainKind,
    pub checkpoint: CheckpointKind,
    pub prerequisite_action_ids: Vec<String>,
    pub input_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TransitionDraft {
    pub schema_version: u16,
    pub command: TransitionCommand,
    pub requirements: Vec<ExternalActionRequirement>,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ExternalActionStatus {
    Applied,
    NoOp,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExternalActionReceipt {
    pub schema_version: u16,
    pub action_id: String,
    pub kind: ExternalActionKind,
    pub domain: DomainKind,
    pub input_digest: String,
    pub status: ExternalActionStatus,
    pub output_state: DomainStateReference,
    pub effect_digest: String,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PendingExternalAction {
    pub action_id: String,
    pub domain: DomainKind,
    pub kind: ExternalActionKind,
    pub reason: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlanStatus {
    Ready,
    Blocked,
    Cancelled,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TransitionPlan {
    pub schema_version: u16,
    pub draft: TransitionDraft,
    pub draft_digest: String,
    pub base_aggregate_digest: String,
    pub status: PlanStatus,
    pub cancellation_checkpoint: Option<CheckpointKind>,
    pub receipts: Vec<ExternalActionReceipt>,
    pub pending_actions: Vec<PendingExternalAction>,
    pub invariant_snapshot: CrossDomainInvariantSnapshot,
    pub proposed_aggregate: Option<DynastyAggregate>,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ApplyOutcome {
    Applied,
    AlreadyApplied,
    Blocked,
    Cancelled,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TransitionApplyResult {
    pub schema_version: u16,
    pub outcome: ApplyOutcome,
    pub aggregate: DynastyAggregate,
    pub plan_digest: String,
    pub authoritative_digest: String,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum OrchestrationError {
    #[error("unsupported orchestrator schema version {0}")]
    UnsupportedSchema(u16),
    #[error("invalid orchestration input: {0}")]
    InvalidInput(String),
    #[error("cross-domain invariant failed: {0}")]
    InvariantViolation(String),
    #[error("transition is stale: {0}")]
    StaleTransition(String),
    #[error("transition plan or receipt is invalid: {0}")]
    InvalidPlan(String),
    #[error("domain adapter failed for {domain:?}: {message}")]
    DomainAdapter { domain: DomainKind, message: String },
    #[error("serialization failed: {0}")]
    Serialization(String),
}
