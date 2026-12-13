use std::path::Path;

use napi::{Env, Error, Result, Status, Task, bindgen_prelude::AsyncTask};
use napi_derive::napi;
use sim_models::SimulateGameRequest;
use sim_storage::DatabaseLease;
use sim_world::SaveStore;

mod backup;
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

pub use backup::execute_storage_command;
pub use careers::execute_careers_command;
pub use development::execute_development_command;
pub use dynasty::execute_dynasty_command;
pub use economy::execute_economy_command;
pub use editor_packs::execute_editor_pack_command;
pub use live_game::execute_live_game_command;
pub use programs::execute_programs_command;
pub use recruiting::execute_recruiting_command;
pub use statistics::execute_player_statistics_command;

const MAX_NATIVE_JSON_BYTES: usize = 256 * 1024;
const MAX_DATABASE_PATH_BYTES: usize = 4_096;

#[napi(js_name = "simulateGame")]
pub fn simulate_game(input_json: String) -> AsyncTask<SimulateGameTask> {
    AsyncTask::new(SimulateGameTask { input_json })
}

#[napi(js_name = "simulateGameAndPersist")]
pub fn simulate_game_and_persist(
    input_json: String,
    database_path: String,
) -> AsyncTask<SimulateAndPersistTask> {
    AsyncTask::new(SimulateAndPersistTask {
        input_json,
        database_path,
    })
}

pub struct SimulateGameTask {
    input_json: String,
}

impl Task for SimulateGameTask {
    type Output = String;
    type JsValue = String;

    fn compute(&mut self) -> Result<Self::Output> {
        simulate_to_json(&self.input_json)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

pub struct SimulateAndPersistTask {
    input_json: String,
    database_path: String,
}

impl Task for SimulateAndPersistTask {
    type Output = String;
    type JsValue = String;

    fn compute(&mut self) -> Result<Self::Output> {
        let request = decode_request(&self.input_json)?;
        validate_database_path(&self.database_path)?;
        let result = sim_core::simulate_game(&request)
            .map_err(|error| boundary_error("Simulation failed", error))?;

        let _lease = DatabaseLease::acquire_authorized(Path::new(&self.database_path))
            .map_err(|error| boundary_error("Could not lease save database", error))?;
        let mut store = SaveStore::open(Path::new(&self.database_path))
            .map_err(|error| boundary_error("Could not open save database", error))?;
        store
            .persist_game_results(std::slice::from_ref(&result))
            .map_err(|error| boundary_error("Could not persist simulation result", error))?;

        encode_result(&result)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

fn simulate_to_json(input_json: &str) -> Result<String> {
    let request = decode_request(input_json)?;
    let result = sim_core::simulate_game(&request)
        .map_err(|error| boundary_error("Simulation failed", error))?;
    encode_result(&result)
}

fn decode_request(input_json: &str) -> Result<SimulateGameRequest> {
    validate_json_size(input_json)?;
    serde_json::from_str(input_json)
        .map_err(|error| boundary_error("Invalid simulation request", error))
}

fn encode_result(result: &sim_models::SimulateGameResult) -> Result<String> {
    let output = serde_json::to_string(result)
        .map_err(|error| boundary_error("Could not encode simulation result", error))?;
    validate_json_size(&output)?;
    Ok(output)
}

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
    Error::new(Status::GenericFailure, format!("{context}: {error}"))
}

fn boundary_message(message: &str) -> Error {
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
