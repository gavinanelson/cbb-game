//! Deterministic cross-domain dynasty coordination.

mod adapters;
mod boundaries;
mod engine;
mod models;
mod persistence_boundary;

pub const ORCHESTRATOR_SCHEMA_VERSION: u16 = 1;
pub const ORCHESTRATOR_ENGINE_VERSION: &str = "dynasty-coordinator-v1";

pub use adapters::*;
pub use boundaries::*;
pub use engine::*;
pub use models::*;
pub use persistence_boundary::*;
