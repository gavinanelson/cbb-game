//! Deterministic postseason selection, brackets, awards, and history.

mod archive;
mod authority;
mod bracket;
mod models;
mod selection;

pub const POSTSEASON_SCHEMA_VERSION: u16 = 2;
pub const POSTSEASON_ENGINE_VERSION: &str = "postseason-authority-v2";

pub use archive::*;
pub use authority::*;
pub use bracket::*;
pub use models::*;
pub use selection::*;
