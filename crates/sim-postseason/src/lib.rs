//! Deterministic postseason selection, brackets, awards, and history.

mod archive;
mod authority;
mod bracket;
mod calendar;
mod models;
mod selection;
mod team_sheet;

pub const POSTSEASON_SCHEMA_VERSION: u16 = 2;
pub const POSTSEASON_ENGINE_VERSION: &str = "postseason-authority-v2";

pub use archive::*;
pub use authority::*;
pub use bracket::*;
pub use calendar::*;
pub use models::*;
pub use selection::*;
pub use team_sheet::*;
