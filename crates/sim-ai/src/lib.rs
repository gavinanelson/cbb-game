//! Deterministic, explainable strategic AI over versioned domain snapshots.

pub mod engine;
pub mod fixtures;
pub mod harness;
pub mod models;

pub use engine::{
    AiError, StrategicAiPlanner, plan_digest, snapshot_digest, validate_action_plan,
    validate_snapshot,
};
pub use fixtures::{
    CanonicalQuoteAmounts, canonical_difficulty, canonical_finance_quote, canonical_snapshot,
    synthetic_program_snapshot,
};
pub use harness::run_synthetic_soak;
pub use models::*;

pub const AI_SCHEMA_VERSION: u16 = 1;

#[cfg(test)]
mod tests;
