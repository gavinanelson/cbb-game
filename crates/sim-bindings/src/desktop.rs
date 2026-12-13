use crate::{boundary_error, validate_database_path, validate_json_size};
use std::path::Path;

use napi::{Env, Result, Task, bindgen_prelude::AsyncTask};
use napi_derive::napi;
use sim_models::SimulateGameRequest;
use sim_storage::DatabaseLease;
use sim_world::SaveStore;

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
