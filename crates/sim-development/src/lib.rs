//! Deterministic, headless player development, availability, and people systems.

mod chemistry;
mod development;
mod generator;
mod models;
mod people;
mod production;

pub const DEVELOPMENT_SCHEMA_VERSION: u16 = 1;
pub const DEVELOPMENT_ENGINE_VERSION: &str = "people-development-v1";

pub use chemistry::{assess_leadership, calculate_lineup_chemistry, recalculate_pair_familiarity};
pub use development::{
    development_checkpoint_digest, project_three_point_profile, resolve_development_checkpoint,
    verify_development_checkpoint_digest,
};
pub use generator::{
    freshman_class_digest, generate_freshman_class, scout_development_player,
    scouting_report_digest, scouting_truth_digest, verify_freshman_class_digest,
    verify_scouting_report_digest,
};
pub use models::*;
pub use people::{
    people_checkpoint_digest, recovery_checkpoint_digest, resolve_people_checkpoint,
    resolve_recovery_checkpoint, verify_people_checkpoint_digest,
    verify_recovery_checkpoint_digest,
};
pub use production::{
    DevelopmentAuthorityBundle, DevelopmentAuthorityIndex, DevelopmentProductionContext,
    DevelopmentProgramReference, DevelopmentProgramSnapshot, DevelopmentProgramState,
    DevelopmentStateAction, PlayerDevelopmentRecord, initialize_production_development,
    project_development_program_onto_basketball, rollover_production_development,
};
