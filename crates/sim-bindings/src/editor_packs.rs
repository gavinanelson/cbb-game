use std::path::Path;

use crate::Result as BoundaryResult;
#[cfg(not(target_os = "android"))]
use napi::{Env, Task, bindgen_prelude::AsyncTask};
#[cfg(not(target_os = "android"))]
use napi_derive::napi;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sim_storage::DatabaseLease;
use sim_world::{EditorPackDecisionRequest, PersistenceError, SaveStore};

use crate::{boundary_error, validate_database_path};

const CONTRACT_VERSION: u16 = 1;
const MAX_EDITOR_BOUNDARY_BYTES: usize = 12 * 1024 * 1024;

#[cfg(not(target_os = "android"))]
#[napi(js_name = "executeEditorPackCommand")]
pub fn execute_editor_pack_command(
    input_json: String,
    database_path: String,
) -> AsyncTask<ExecuteEditorPackTask> {
    AsyncTask::new(ExecuteEditorPackTask {
        input_json,
        database_path,
    })
}

#[cfg(not(target_os = "android"))]
pub struct ExecuteEditorPackTask {
    input_json: String,
    database_path: String,
}

#[cfg(not(target_os = "android"))]
impl Task for ExecuteEditorPackTask {
    type Output = String;
    type JsValue = String;

    fn compute(&mut self) -> BoundaryResult<Self::Output> {
        run(&self.input_json, &self.database_path)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> BoundaryResult<Self::JsValue> {
        Ok(output)
    }
}

pub(crate) fn run(input_json: &str, database_path: &str) -> BoundaryResult<String> {
    validate_editor_size(input_json)?;
    validate_database_path(database_path)?;
    let command = serde_json::from_str::<EditorPackCommand>(input_json)
        .map_err(|error| boundary_error("Invalid editor pack command", error))?;
    let response = match execute(command, Path::new(database_path)) {
        Ok(result) => NativeOutcome::success(result),
        Err(error) => NativeOutcome::failure(error_code(&error)),
    };
    let output = serde_json::to_string(&response)
        .map_err(|error| boundary_error("Could not encode editor pack result", error))?;
    validate_editor_size(&output)?;
    Ok(output)
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
enum EditorPackCommand {
    LoadEditorPackAuthority {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: ReadRequest,
    },
    PreviewEditorPack {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: PreviewRequest,
    },
    DecideEditorPack {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: DecisionBoundaryRequest,
    },
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ReadRequest {
    contract_version: u16,
    request_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PreviewRequest {
    contract_version: u16,
    request_id: String,
    pack_json: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct DecisionBoundaryRequest {
    contract_version: u16,
    request_id: String,
    decision: sim_world::EditorPackDecision,
    expected_revision: u64,
    expected_state_digest: String,
    expected_history_digest: String,
    expected_asset_catalog_digest: String,
    preview_digest: String,
    pack_json: String,
}

impl From<DecisionBoundaryRequest> for EditorPackDecisionRequest {
    fn from(value: DecisionBoundaryRequest) -> Self {
        Self {
            request_id: value.request_id,
            decision: value.decision,
            expected_revision: value.expected_revision,
            expected_state_digest: value.expected_state_digest,
            expected_history_digest: value.expected_history_digest,
            expected_asset_catalog_digest: value.expected_asset_catalog_digest,
            preview_digest: value.preview_digest,
            pack_json: value.pack_json,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeOutcome {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    code: Option<&'static str>,
}

impl NativeOutcome {
    const fn success(result: Value) -> Self {
        Self {
            ok: true,
            result: Some(result),
            code: None,
        }
    }

    const fn failure(code: &'static str) -> Self {
        Self {
            ok: false,
            result: None,
            code: Some(code),
        }
    }
}

fn execute(command: EditorPackCommand, database_path: &Path) -> Result<Value, PersistenceError> {
    let _lease =
        DatabaseLease::acquire_authorized(database_path).map_err(PersistenceError::Storage)?;
    match command {
        EditorPackCommand::LoadEditorPackAuthority {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            let store = SaveStore::open(database_path)?;
            Ok(serde_json::json!({
                "contractVersion": CONTRACT_VERSION,
                "requestId": request.request_id,
                "authority": store.load_editor_pack_authority()?,
            }))
        }
        EditorPackCommand::PreviewEditorPack {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            let store = SaveStore::open(database_path)?;
            Ok(serde_json::json!({
                "contractVersion": CONTRACT_VERSION,
                "requestId": request.request_id,
                "preview": store.preview_editor_pack_json(&request.request_id, &request.pack_json)?,
            }))
        }
        EditorPackCommand::DecideEditorPack {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            let mut store = SaveStore::open(database_path)?;
            let request_id = request.request_id.clone();
            Ok(serde_json::json!({
                "contractVersion": CONTRACT_VERSION,
                "requestId": request_id,
                "decision": store.decide_editor_pack(&request.into())?,
            }))
        }
    }
}

fn validate_request(
    command_version: u16,
    request_version: u16,
    request_id: &str,
) -> Result<(), PersistenceError> {
    if command_version != CONTRACT_VERSION || request_version != CONTRACT_VERSION {
        return Err(PersistenceError::InvalidEditorPack(
            "unsupported editor pack contract version".to_owned(),
        ));
    }
    if request_id.is_empty() || request_id.len() > 128 || request_id.chars().any(char::is_control) {
        return Err(PersistenceError::InvalidEditorPack(
            "invalid editor pack request ID".to_owned(),
        ));
    }
    Ok(())
}

fn error_code(error: &PersistenceError) -> &'static str {
    match error {
        PersistenceError::WorldNotFound
        | PersistenceError::BasketballNotFound
        | PersistenceError::SeasonNotFound
        | PersistenceError::PackProvenanceNotFound => "not-found",
        PersistenceError::EditorPackRevisionConflict
        | PersistenceError::EditorPackRequestConflict
        | PersistenceError::EditorPackStalePreview => "conflict",
        PersistenceError::InvalidEditorPack(_) | PersistenceError::EditorPackDigestMismatch => {
            "validation-failed"
        }
        _ => "native-failure",
    }
}

fn validate_editor_size(value: &str) -> BoundaryResult<()> {
    if value.len() > MAX_EDITOR_BOUNDARY_BYTES {
        return Err(boundary_error(
            "Editor pack boundary payload exceeded 12 MiB",
            "payload-too-large",
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn editor_boundary_accepts_eight_mib_pack_envelopes_but_remains_bounded() {
        assert!(validate_editor_size(&"x".repeat(8 * 1024 * 1024)).is_ok());
        assert!(validate_editor_size(&"x".repeat(MAX_EDITOR_BOUNDARY_BYTES + 1)).is_err());
    }
}
