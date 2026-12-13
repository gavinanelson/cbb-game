//! Deterministic long-horizon simulation and persistence evidence harness.
//!
//! This development-only crate reports passed, failed, measured, and skipped
//! checks separately. It never converts an unsupported integration into a
//! successful acceptance claim.

mod careers;
mod financial;
mod harness;
mod history_chain;
mod postseason;
mod report;
mod strategy;
mod verifier;

pub use careers::{
    CAREERS_SOAK_FORMAT_VERSION, CareersSoakConfig, CareersSoakError, CareersSoakReport,
    run_careers_soak,
};
pub use financial::{
    FINANCIAL_SOAK_FORMAT_VERSION, FinancialSoakConfig, FinancialSoakError, FinancialSoakReport,
    run_financial_soak,
};
pub use harness::{SoakConfig, SoakError, SoakProgress, SoakStage, run_soak};
pub use history_chain::{
    HISTORY_DELTA_FORMAT_VERSION, HistoryDeltaManifest, reconstruct_history_chain,
};
pub use report::{
    ArtifactMeasurement, CheckOutcome, CheckRecord, RequirementAssessment, SoakReport,
    YearMeasurement,
};
pub use strategy::{
    ObservedDistribution, PRODUCTION_STRATEGY_SOAK_FORMAT_VERSION, ProductionStrategySoakConfig,
    ProductionStrategySoakError, ProductionStrategySoakReport, StrategySeasonObservation,
    run_production_strategy_soak,
};
