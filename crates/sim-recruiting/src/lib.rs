//! Deterministic, headless recruiting and scouting domain.

pub mod ai;
mod class;
pub use class::roster_grade;
pub mod engine;
mod fit;
pub mod fixtures;
pub mod models;
pub mod production;
mod roles;
pub use roles::CourtRole;

pub use ai::{
    AiAllocationPlan, AiRecruitingStrategy, AiTargetEvaluation, build_ai_allocation_plan,
};
pub use engine::{
    ActionResult, AttentionOutcome, PromiseImpact, RecruitingAction, RecruitingError,
    RecruitingPlan, attention_curve,
};
pub use fixtures::{
    CanonicalRecruitingFixture, as06_compensation_led_soft_fixture,
    as07_relationship_led_firm_fixture, as08_role_promise_fixture, as09_signed_lock_fixture,
    canonical_offer, canonical_prospect, central_starting_promise, uniform_fit,
};
pub use models::*;
pub use production::{
    PRODUCTION_PROSPECT_COUNT, ProductionDecisionSummary, ProductionWeekOutcome,
    advance_production_recruiting_week, initialize_production_recruiting,
    initialize_production_recruiting_with_basketball,
};

pub const RECRUITING_SCHEMA_VERSION: u16 = 1;
