//! Deterministic, headless transfer-portal and draft-career domain.

pub mod engine;
pub mod fixtures;
pub mod models;
pub mod production;

pub use engine::{
    CareersAction, CareersActionResult, CareersError, CareersPlan, CareersPlayerShard,
    CareersShardAction, CareersShardContext, CareersShardPlanRequest, CareersShardTransitionPlan,
    ProgramHistoryCursor, completed_season_archive_digest, player_career_digest,
};
pub use fixtures::{
    at_risk_inputs, canonical_calendar, canonical_draft_inputs, canonical_financial_quote,
    canonical_full_draft_cycle_fixture, canonical_player, canonical_portal_return_fixture,
};
pub use models::*;
pub use production::{
    CareersAuthorityMode, CareersProductionContext, ProductionCareersError,
    initialize_production_careers, production_draft_inputs, project_careers_status_onto_basketball,
    project_player_careers_onto_basketball, rollover_production_careers,
};

pub const CAREERS_SCHEMA_VERSION: u16 = 1;
