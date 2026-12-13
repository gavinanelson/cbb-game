//! Deterministic data-pack validation, layering, compatibility, and export.

mod engine;
mod models;
mod references;
mod validation;
mod wire;

pub const EDITOR_SCHEMA_VERSION: u16 = 1;
pub const PACK_SCHEMA_VERSION: u16 = 1;
pub const EDITOR_ENGINE_VERSION: &str = "editor-pack-v1";

pub use engine::*;
pub use models::*;
pub use references::*;
pub use validation::*;
pub use wire::*;
