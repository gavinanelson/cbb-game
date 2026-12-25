//! Deterministic, headless program and coach institutional domain.
//!
//! This crate owns institutional authority, facilities, booster expectations,
//! coaching employment, and the job carousel. It accepts immutable integer-cent
//! resource quotes but deliberately does not own or mutate the economy ledger.

pub mod engine;
pub mod fixtures;
pub mod models;
pub mod production;

pub use engine::{
    ProgramsAction, ProgramsActionResult, ProgramsError, ProgramsPlan, authority_decision,
};
pub use fixtures::{
    as21_booster_hotseat_fixture, as22_program_mode_fixture, as23_carousel_fixture,
    canonical_coach, canonical_contract, canonical_program, canonical_resource_quote,
};
pub use models::*;
pub use production::{
    ProductionProgramsError, initial_program_prestige_map, initialize_production_programs,
    rollover_production_programs,
};

pub const PROGRAMS_SCHEMA_VERSION: u16 = 1;

#[cfg(test)]
mod tests;
