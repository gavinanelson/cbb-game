mod backup;
mod basketball_generator;
mod basketball_state;
mod division_one;
mod generator;
pub mod rankings;
pub use division_one::{RULESET as DIVISION_ONE_RULESET, jersey_number};
mod pack_state;
mod persistence;
mod recruiting_ai;
mod rotation;
mod season_generator;
mod season_state;
mod world_state;

pub use backup::{SAVE_SCHEMA_SUPPORT, SaveBackupVerifier};
pub use basketball_generator::rollover_basketball_snapshot;
pub use generator::{DEFAULT_CONFERENCE_COUNT, DEFAULT_PROGRAM_COUNT, generate_fictional_universe};
pub use pack_state::{
    ImportedPackSaveSnapshot, ImportedPackSaveState, LegacyGeneratedProvenance, PackProvenance,
    PackStateError, pack_state_combined_digest, validate_imported_pack_save_state,
};
pub use persistence::{
    ArchivedGameSeasonContext, CareersAuthorityIndex, CareersLoadedPlayer,
    CareersPersistenceResult, CoachIdentityProjection, DetailedGameRecord, DevelopmentLoadedState,
    DevelopmentPersistenceResult, DynastyControlRecord, EconomyPersistenceResult,
    EditorPackAuthority, EditorPackDecision, EditorPackDecisionRequest, EditorPackDecisionResult,
    EditorPackPresentation, EditorPackPreview, GamePlanOverrideClearResult,
    GamePlanOverridePersistenceResult, GamePlanOverrideRecord, GamePlanPersistenceResult,
    GamePlanRecord, GamePlanSelection, GamePlanStrategySource, InstitutionalAction,
    InstitutionalActionResult, InstitutionalPersistenceResult, LEAGUE_MEMORY_SCHEMA_VERSION,
    LIVE_SESSION_CHECKPOINT_SCHEMA_VERSION, LeagueMemoryAuthority, LeagueMemoryEvent,
    LeagueMemoryEventKind, LeagueMemoryPage, LeagueMemoryPersistenceResult,
    LeagueMemorySeasonSummary, LeagueMemoryState, LiveSessionCheckpointRecord,
    OrchestrationCheckpointRecord, POSTSEASON_PROGRESS_SCHEMA_VERSION, PersistenceError,
    PortalOfferPublication, PortalOfferPublicationPersistenceResult, PortalTransferAcceptance,
    PortalTransferPersistenceResult, PostseasonDetailedGamePersistenceResult,
    PostseasonHistoryRecord, PostseasonPendingGameRecord, PostseasonProgressPersistenceResult,
    PostseasonProgressRecord, ProgramsAuthorityIndex, ProgramsPersistenceClass,
    ProgramsPersistenceResult, ProgramsProjection, RecruitingEconomyPersistenceResult,
    RecruitingPersistenceResult, SAVE_SCHEMA_VERSION, SaveStore, WorldAdvanceResult,
    classify_careers_action_for_persistence, classify_programs_action_for_persistence,
    league_memory_authority, league_memory_state_digest,
};
pub use recruiting_ai::{
    ProductionRecruitingAiError, ProductionRecruitingWeekOutcome,
    execute_production_recruiting_week,
};
pub use rotation::{RotationSolveError, repair_rotation, rotation_player_ids, solve_rotation};
pub use season_generator::{
    SeasonGenerationError, generate_season_snapshot, invitational_label,
    next_invitational_checkpoint,
};
pub use season_state::{
    ScheduledGameResult, SeasonAdvanceCheckpoint, SeasonAdvancePlan, SeasonStateError,
    conference_standings, plan_season_advance, plan_season_advance_with_results,
    plan_season_week_advance, record_game_result, record_game_results, season_snapshot_digest,
    validate_season_state, weekly_poll_days,
};
pub use world_state::{
    WorldStateError, authoritative_world_digest, create_division_one_world, create_generated_world,
    create_world_from_imported_pack, postseason_checkpoint, rollover_world_to_next_season,
    rules_snapshot_hash, validate_authoritative_world,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WorldDay(pub u32);

impl WorldDay {
    #[must_use]
    pub const fn advance(self, days: u32) -> Self {
        Self(self.0.saturating_add(days))
    }
}
pub use basketball_generator::{
    BasketballGenerationError, GENERATED_ROSTER_SIZE, generate_basketball_snapshot,
};
pub use basketball_state::{
    AuthoritativeSaveSnapshot, BasketballStateError, authoritative_save_digest,
    basketball_snapshot_digest, create_authoritative_save_snapshot, validate_basketball_state,
};
