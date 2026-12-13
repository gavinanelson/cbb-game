#[cfg(target_os = "android")]
mod android;
#[cfg(not(target_os = "android"))]
mod desktop;
#[cfg(not(target_os = "android"))]
pub use desktop::*;
#[cfg(not(target_os = "android"))]
use napi::{Error, Result, Status};
#[cfg(target_os = "android")]
type Error = String;
#[cfg(target_os = "android")]
type Result<T> = std::result::Result<T, Error>;

mod backup;
mod bracketology;
mod careers;
mod development;
mod dynasty;
mod economy;
mod editor_packs;
mod live_game;
mod postseason_progress;
mod programs;
mod recruiting;
mod rotation_results;
mod season_awards;
mod season_records;
mod statistics;

#[cfg(not(target_os = "android"))]
pub use backup::execute_storage_command;
#[cfg(not(target_os = "android"))]
pub use careers::execute_careers_command;
#[cfg(not(target_os = "android"))]
pub use development::execute_development_command;
#[cfg(not(target_os = "android"))]
pub use dynasty::execute_dynasty_command;
#[cfg(not(target_os = "android"))]
pub use economy::execute_economy_command;
#[cfg(not(target_os = "android"))]
pub use editor_packs::execute_editor_pack_command;
#[cfg(not(target_os = "android"))]
pub use live_game::execute_live_game_command;
#[cfg(not(target_os = "android"))]
pub use programs::execute_programs_command;
#[cfg(not(target_os = "android"))]
pub use recruiting::execute_recruiting_command;
#[cfg(not(target_os = "android"))]
pub use statistics::execute_player_statistics_command;

const MAX_NATIVE_JSON_BYTES: usize = 256 * 1024;
const MAX_DATABASE_PATH_BYTES: usize = 4_096;

pub(crate) fn validate_json_size(json: &str) -> Result<()> {
    if json.len() > MAX_NATIVE_JSON_BYTES {
        return Err(boundary_message(
            "Simulation JSON exceeded the native boundary payload limit",
        ));
    }
    Ok(())
}

pub(crate) fn validate_database_path(database_path: &str) -> Result<()> {
    if database_path.is_empty()
        || database_path.len() > MAX_DATABASE_PATH_BYTES
        || database_path.contains('\0')
    {
        return Err(boundary_message(
            "Database path did not match native boundary constraints",
        ));
    }
    Ok(())
}

pub(crate) fn boundary_error(context: &str, error: impl std::fmt::Display) -> Error {
    let message = format!("{context}: {error}");
    #[cfg(target_os = "android")]
    return message;
    #[cfg(not(target_os = "android"))]
    Error::new(Status::GenericFailure, message)
}

fn boundary_message(message: &str) -> Error {
    #[cfg(target_os = "android")]
    return message.to_owned();
    #[cfg(not(target_os = "android"))]
    Error::new(Status::InvalidArg, message.to_owned())
}

#[cfg(test)]
mod tests {
    use super::{
        MAX_DATABASE_PATH_BYTES, MAX_NATIVE_JSON_BYTES, validate_database_path, validate_json_size,
    };

    #[test]
    fn native_json_boundary_is_bounded() {
        assert!(validate_json_size(&"x".repeat(MAX_NATIVE_JSON_BYTES)).is_ok());
        assert!(validate_json_size(&"x".repeat(MAX_NATIVE_JSON_BYTES + 1)).is_err());
    }

    #[test]
    fn native_database_path_rejects_empty_nul_and_oversized_values() {
        assert!(validate_database_path("/tmp/cbb.sqlite").is_ok());
        assert!(validate_database_path("").is_err());
        assert!(validate_database_path("bad\0path").is_err());
        assert!(validate_database_path(&"x".repeat(MAX_DATABASE_PATH_BYTES + 1)).is_err());
    }
}

#[cfg(test)]
mod recruiting_balance;
