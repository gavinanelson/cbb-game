use std::path::Path;

use crate::Result as BoundaryResult;
#[cfg(not(target_os = "android"))]
use napi::{Env, Task, bindgen_prelude::AsyncTask};
#[cfg(not(target_os = "android"))]
use napi_derive::napi;
use serde::{Deserialize, Serialize};
use sim_development::{
    DevelopmentProgramSnapshot, DevelopmentStateAction, ExplanationFactor, Score, TrainingPlan,
    initialize_production_development,
};
use sim_models::{PlayerId, ProgramId, Rating};
use sim_orchestrator::{
    DEVELOPMENT_UNINITIALIZED_BLOCKER, PersistedSeasonBoundary,
    advance_persisted_development_boundary, attach_persisted_programs_boundary,
    create_persisted_season_boundary_with_recruiting_economy_and_development,
    development_state_reference, persisted_season_boundary_digest,
};
use sim_storage::DatabaseLease;
use sim_world::{
    DevelopmentPersistenceResult, OrchestrationCheckpointRecord, PersistenceError,
    ProgramsAuthorityIndex, SaveStore,
};

use crate::{boundary_error, validate_database_path, validate_json_size};

const CONTRACT_VERSION: u16 = 1;

#[cfg(not(target_os = "android"))]
#[napi(js_name = "executeDevelopmentCommand")]
pub fn execute_development_command(
    input_json: String,
    database_path: String,
) -> AsyncTask<ExecuteDevelopmentTask> {
    AsyncTask::new(ExecuteDevelopmentTask {
        input_json,
        database_path,
    })
}

#[cfg(not(target_os = "android"))]
pub struct ExecuteDevelopmentTask {
    input_json: String,
    database_path: String,
}

#[cfg(not(target_os = "android"))]
impl Task for ExecuteDevelopmentTask {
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
    validate_json_size(input_json)?;
    validate_database_path(database_path)?;
    let command = serde_json::from_str::<DevelopmentCommand>(input_json)
        .map_err(|error| boundary_error("Invalid development command", error))?;
    let _lease = DatabaseLease::acquire_authorized(Path::new(database_path))
        .map_err(|error| boundary_error("Could not lease save database", error))?;
    let response = match execute(command, Path::new(database_path)) {
        Ok(result) => NativeOutcome::success(result),
        Err(error) => NativeOutcome::failure(error.code()),
    };
    let output = serde_json::to_string(&response)
        .map_err(|error| boundary_error("Could not encode development result", error))?;
    validate_json_size(&output)?;
    Ok(output)
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
enum DevelopmentCommand {
    InitializeDevelopment {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: InitializeRequest,
    },
    LoadDevelopment {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: LoadRequest,
    },
    SetTrainingPlan {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: SetTrainingPlanRequest,
    },
    RunDevelopmentCheckpoint {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: DevelopmentCheckpointRequest,
    },
    RecordSharedFloor {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: SharedFloorRequest,
    },
    RunPeopleCheckpoint {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: PeopleCheckpointRequest,
    },
    RunRecoveryCheckpoint {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: RecoveryCheckpointRequest,
    },
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
enum CheckpointAction {
    Continue,
    Cancel,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct InitializeRequest {
    contract_version: u16,
    request_id: String,
    program_id: String,
    expected_checkpoint_digest: String,
    checkpoint_action: CheckpointAction,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct LoadRequest {
    contract_version: u16,
    request_id: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct MutationBase {
    contract_version: u16,
    request_id: String,
    expected_revision: u64,
    expected_digest: String,
    expected_checkpoint_digest: String,
    checkpoint_action: CheckpointAction,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SetTrainingPlanRequest {
    base: MutationBase,
    player_id: String,
    plan: TrainingPlan,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct DevelopmentCheckpointRequest {
    base: MutationBase,
    player_id: String,
    checkpoint_id: String,
    days: u16,
    coach_development: Rating,
    practice_quality: Score,
    facility_quality: Score,
    game_experience: Score,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SharedFloorRequest {
    base: MutationBase,
    first_player_id: String,
    second_player_id: String,
    shared_possessions: u32,
    shared_practices: u16,
    shared_seasons: u8,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PeopleCheckpointRequest {
    base: MutationBase,
    player_id: String,
    checkpoint_id: String,
    team_success: Score,
    individual_performance: Score,
    recent_role: Score,
    relationship_events: Vec<ExplanationFactor>,
    leadership_tension: Score,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RecoveryCheckpointRequest {
    base: MutationBase,
    player_id: String,
    checkpoint_id: String,
    days: u16,
    minutes_load: Score,
    travel_load: Score,
    recovery_emphasis: Score,
    sports_medicine: Score,
    academic_load: Score,
    academic_support: Score,
    team_culture: Score,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeOutcome {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    result: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    code: Option<&'static str>,
}

impl NativeOutcome {
    fn success(result: serde_json::Value) -> Self {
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

#[derive(Debug)]
enum DevelopmentBoundaryError {
    NotFound,
    Conflict,
    Validation,
    FutureSchema,
    Native,
}

impl DevelopmentBoundaryError {
    const fn code(&self) -> &'static str {
        match self {
            Self::NotFound => "not-found",
            Self::Conflict => "conflict",
            Self::Validation => "validation-failed",
            Self::FutureSchema => "future-schema",
            Self::Native => "native-failure",
        }
    }
}

impl From<PersistenceError> for DevelopmentBoundaryError {
    fn from(error: PersistenceError) -> Self {
        match error {
            PersistenceError::WorldNotFound
            | PersistenceError::SeasonNotFound
            | PersistenceError::BasketballNotFound
            | PersistenceError::OrchestrationNotFound
            | PersistenceError::RecruitingNotFound
            | PersistenceError::EconomyNotFound
            | PersistenceError::DevelopmentNotFound => Self::NotFound,
            PersistenceError::FutureSchema(_) => Self::FutureSchema,
            PersistenceError::DevelopmentRevisionConflict
            | PersistenceError::DevelopmentRequestConflict
            | PersistenceError::OrchestrationRevisionConflict
            | PersistenceError::DevelopmentAlreadyExists => Self::Conflict,
            PersistenceError::InvalidDevelopmentState(_)
            | PersistenceError::InvalidOrchestrationBoundary(_)
            | PersistenceError::DevelopmentCancelled => Self::Validation,
            _ => Self::Native,
        }
    }
}

impl From<serde_json::Error> for DevelopmentBoundaryError {
    fn from(_: serde_json::Error) -> Self {
        Self::Validation
    }
}

fn execute(
    command: DevelopmentCommand,
    database_path: &Path,
) -> Result<serde_json::Value, DevelopmentBoundaryError> {
    match command {
        DevelopmentCommand::InitializeDevelopment {
            contract_version,
            request,
        } => initialize(contract_version, request, database_path),
        DevelopmentCommand::LoadDevelopment {
            contract_version,
            request,
        } => load(contract_version, request, database_path),
        DevelopmentCommand::SetTrainingPlan {
            contract_version,
            request,
        } => {
            let request_hash = request_hash(&request)?;
            let player_id = parse_player_id(&request.player_id)?;
            mutate(
                contract_version,
                request.base,
                request_hash,
                database_path,
                "set-training-plan",
                DevelopmentStateAction::SetTrainingPlan {
                    player_id,
                    plan: request.plan,
                },
            )
        }
        DevelopmentCommand::RunDevelopmentCheckpoint {
            contract_version,
            request,
        } => {
            let request_hash = request_hash(&request)?;
            let player_id = parse_player_id(&request.player_id)?;
            mutate(
                contract_version,
                request.base,
                request_hash,
                database_path,
                "run-development-checkpoint",
                DevelopmentStateAction::RunDevelopmentCheckpoint {
                    player_id,
                    checkpoint_id: request.checkpoint_id,
                    days: request.days,
                    coach_development: request.coach_development,
                    practice_quality: request.practice_quality,
                    facility_quality: request.facility_quality,
                    game_experience: request.game_experience,
                },
            )
        }
        DevelopmentCommand::RecordSharedFloor {
            contract_version,
            request,
        } => {
            let request_hash = request_hash(&request)?;
            let first_player_id = parse_player_id(&request.first_player_id)?;
            let second_player_id = parse_player_id(&request.second_player_id)?;
            mutate(
                contract_version,
                request.base,
                request_hash,
                database_path,
                "record-shared-floor",
                DevelopmentStateAction::RecordSharedFloor {
                    first_player_id,
                    second_player_id,
                    shared_possessions: request.shared_possessions,
                    shared_practices: request.shared_practices,
                    shared_seasons: request.shared_seasons,
                },
            )
        }
        DevelopmentCommand::RunPeopleCheckpoint {
            contract_version,
            request,
        } => {
            let request_hash = request_hash(&request)?;
            let player_id = parse_player_id(&request.player_id)?;
            mutate(
                contract_version,
                request.base,
                request_hash,
                database_path,
                "run-people-checkpoint",
                DevelopmentStateAction::RunPeopleCheckpoint {
                    player_id,
                    checkpoint_id: request.checkpoint_id,
                    team_success: request.team_success,
                    individual_performance: request.individual_performance,
                    recent_role: request.recent_role,
                    relationship_events: request.relationship_events,
                    leadership_tension: request.leadership_tension,
                },
            )
        }
        DevelopmentCommand::RunRecoveryCheckpoint {
            contract_version,
            request,
        } => {
            let request_hash = request_hash(&request)?;
            let player_id = parse_player_id(&request.player_id)?;
            mutate(
                contract_version,
                request.base,
                request_hash,
                database_path,
                "run-recovery-checkpoint",
                DevelopmentStateAction::RunRecoveryCheckpoint {
                    player_id,
                    checkpoint_id: request.checkpoint_id,
                    days: request.days,
                    minutes_load: request.minutes_load,
                    travel_load: request.travel_load,
                    recovery_emphasis: request.recovery_emphasis,
                    sports_medicine: request.sports_medicine,
                    academic_load: request.academic_load,
                    academic_support: request.academic_support,
                    team_culture: request.team_culture,
                },
            )
        }
    }
}

#[cfg(test)]
pub(crate) fn execute_for_test(
    kind: &str,
    request: serde_json::Value,
    database_path: &Path,
) -> Result<serde_json::Value, String> {
    let command = serde_json::from_value::<DevelopmentCommand>(serde_json::json!({
        "kind": kind,
        "contractVersion": CONTRACT_VERSION,
        "request": request,
    }))
    .map_err(|error| error.to_string())?;
    execute(command, database_path).map_err(|error| format!("{error:?}"))
}

fn initialize(
    contract_version: u16,
    request: InitializeRequest,
    database_path: &Path,
) -> Result<serde_json::Value, DevelopmentBoundaryError> {
    validate_request(
        contract_version,
        request.contract_version,
        &request.request_id,
    )?;
    if !valid_digest(&request.expected_checkpoint_digest) {
        return Err(DevelopmentBoundaryError::Validation);
    }
    let program_id = ProgramId::new(request.program_id.clone())
        .map_err(|_| DevelopmentBoundaryError::Validation)?;
    let mut store = SaveStore::open(database_path)?;
    let world = store
        .load_world_snapshot()?
        .ok_or(DevelopmentBoundaryError::NotFound)?;
    let season = store
        .load_season_snapshot()?
        .ok_or(DevelopmentBoundaryError::NotFound)?;
    let basketball = store
        .load_basketball_snapshot()?
        .ok_or(DevelopmentBoundaryError::NotFound)?;
    let recruiting = store
        .load_recruiting_state()?
        .ok_or(DevelopmentBoundaryError::NotFound)?;
    let economy = store
        .load_economy_state()?
        .ok_or(DevelopmentBoundaryError::NotFound)?;
    if recruiting
        .production_context
        .as_ref()
        .is_none_or(|context| context.user_program_id != program_id)
        || economy
            .production_context
            .as_ref()
            .is_none_or(|context| context.user_program_id != program_id)
    {
        return Err(DevelopmentBoundaryError::Validation);
    }
    let state = initialize_production_development(&world, &season, &basketball, &program_id)
        .map_err(|_| DevelopmentBoundaryError::Validation)?;
    let request_hash = request_hash(&request)?;
    let request_id = request.request_id.clone();
    let cancelled = matches!(request.checkpoint_action, CheckpointAction::Cancel);
    let programs = store.load_programs_index()?;
    let persisted = store.initialize_development_with_orchestration(
        &request.request_id,
        &request_hash,
        &request.expected_checkpoint_digest,
        state,
        cancelled,
        |world, season, recruiting, economy, development, previous| {
            build_initial_checkpoint_record(
                &request_id,
                world,
                season,
                recruiting,
                economy,
                development,
                programs.as_ref(),
                previous,
            )
        },
    );
    if cancelled {
        if !matches!(persisted, Err(PersistenceError::DevelopmentCancelled))
            || store.load_development_state()?.is_some()
        {
            return Err(DevelopmentBoundaryError::Native);
        }
        return encode(&DevelopmentCommandResult {
            contract_version: CONTRACT_VERSION,
            request_id: request.request_id,
            status: CommandStatus::Cancelled,
            idempotent_replay: false,
            development: None,
        });
    }
    encode_persisted(request.request_id, persisted?)
}

fn load(
    contract_version: u16,
    request: LoadRequest,
    database_path: &Path,
) -> Result<serde_json::Value, DevelopmentBoundaryError> {
    validate_request(
        contract_version,
        request.contract_version,
        &request.request_id,
    )?;
    let mut store = SaveStore::open(database_path)?;
    let state = store
        .load_development_state()?
        .ok_or(DevelopmentBoundaryError::NotFound)?;
    let checkpoint = load_or_repair_boundary(&mut store, &state.index)?;
    encode(&DevelopmentCommandResult {
        contract_version: CONTRACT_VERSION,
        request_id: request.request_id,
        status: CommandStatus::Loaded,
        idempotent_replay: false,
        development: Some(build_view(
            state.index.revision,
            &state.index.authoritative_digest,
            &state.program,
            &checkpoint,
        )?),
    })
}

fn mutate(
    contract_version: u16,
    base: MutationBase,
    request_hash: String,
    database_path: &Path,
    operation: &'static str,
    action: DevelopmentStateAction,
) -> Result<serde_json::Value, DevelopmentBoundaryError> {
    validate_request(contract_version, base.contract_version, &base.request_id)?;
    if !valid_digest(&base.expected_digest) || !valid_digest(&base.expected_checkpoint_digest) {
        return Err(DevelopmentBoundaryError::Validation);
    }
    let mut store = SaveStore::open(database_path)?;
    let request_id = base.request_id.clone();
    let cancelled = matches!(base.checkpoint_action, CheckpointAction::Cancel);
    let before = if cancelled {
        Some(
            store
                .load_development_state()?
                .ok_or(DevelopmentBoundaryError::NotFound)?,
        )
    } else {
        None
    };
    let before_checkpoint = before
        .as_ref()
        .map(|state| load_boundary(&store, &state.index))
        .transpose()?;
    let persisted = store.mutate_development_with_orchestration(
        &base.request_id,
        operation,
        &request_hash,
        base.expected_revision,
        &base.expected_digest,
        &base.expected_checkpoint_digest,
        cancelled,
        move |state| {
            state
                .apply_action(action)
                .map_err(|error| error.to_string())
        },
        |development, previous| build_checkpoint_record(&request_id, development, previous),
    );
    if cancelled {
        if !matches!(persisted, Err(PersistenceError::DevelopmentCancelled)) {
            return Err(DevelopmentBoundaryError::Native);
        }
        let after = store
            .load_development_state()?
            .ok_or(DevelopmentBoundaryError::NotFound)?;
        let after_checkpoint = load_boundary(&store, &after.index)?;
        if Some(&after) != before.as_ref() || Some(&after_checkpoint) != before_checkpoint.as_ref()
        {
            return Err(DevelopmentBoundaryError::Native);
        }
        return encode(&DevelopmentCommandResult {
            contract_version: CONTRACT_VERSION,
            request_id: base.request_id,
            status: CommandStatus::Cancelled,
            idempotent_replay: false,
            development: Some(build_view(
                after.index.revision,
                &after.index.authoritative_digest,
                &after.program,
                &after_checkpoint,
            )?),
        });
    }
    encode_persisted(base.request_id, persisted?)
}

// Initial assembly must bind all persisted authorities plus the previous
// checkpoint in one canonical record.
#[allow(clippy::too_many_arguments)]
fn build_initial_checkpoint_record(
    request_id: &str,
    world: &sim_models::WorldSnapshot,
    season: &sim_models::SeasonSnapshot,
    recruiting: &sim_recruiting::RecruitingState,
    economy: &sim_economy::EconomyState,
    development: &sim_development::DevelopmentAuthorityIndex,
    programs: Option<&ProgramsAuthorityIndex>,
    previous: &OrchestrationCheckpointRecord,
) -> Result<OrchestrationCheckpointRecord, String> {
    let mut boundary = create_persisted_season_boundary_with_recruiting_economy_and_development(
        world,
        season,
        recruiting,
        economy,
        development,
        previous.sequence.saturating_add(1),
        Some(previous.checkpoint_digest.clone()),
    )
    .map_err(|error| error.to_string())?;
    if let Some(programs) = programs {
        attach_persisted_programs_boundary(&mut boundary, programs)
            .map_err(|error| error.to_string())?;
    }
    orchestration_record(request_id, &boundary).map_err(|error| format!("{error:?}"))
}

fn build_checkpoint_record(
    request_id: &str,
    development: &sim_development::DevelopmentAuthorityIndex,
    previous: &OrchestrationCheckpointRecord,
) -> Result<OrchestrationCheckpointRecord, String> {
    let previous_boundary: PersistedSeasonBoundary =
        serde_json::from_str(&previous.payload_json).map_err(|error| error.to_string())?;
    let boundary = advance_persisted_development_boundary(&previous_boundary, development)
        .map_err(|error| error.to_string())?;
    orchestration_record(request_id, &boundary).map_err(|error| format!("{error:?}"))
}

fn load_boundary(
    store: &SaveStore,
    development: &sim_development::DevelopmentAuthorityIndex,
) -> Result<OrchestrationCheckpointRecord, DevelopmentBoundaryError> {
    let checkpoint = store
        .load_orchestration_checkpoint()?
        .ok_or(DevelopmentBoundaryError::NotFound)?;
    let boundary: PersistedSeasonBoundary = serde_json::from_str(&checkpoint.payload_json)?;
    let development_reference = development_state_reference(development)
        .map_err(|_| DevelopmentBoundaryError::Validation)?;
    let boundary_reference = boundary
        .domain_boundaries
        .iter()
        .find(|resume| resume.domain == sim_orchestrator::DomainKind::Development)
        .and_then(|resume| resume.state_reference.as_ref());
    if checkpoint.checkpoint_digest != boundary.authoritative_digest
        || boundary.authoritative_digest
            != persisted_season_boundary_digest(&boundary)
                .map_err(|_| DevelopmentBoundaryError::Validation)?
        || boundary_reference != Some(&development_reference)
    {
        return Err(DevelopmentBoundaryError::Validation);
    }
    Ok(checkpoint)
}

fn load_or_repair_boundary(
    store: &mut SaveStore,
    development: &sim_development::DevelopmentAuthorityIndex,
) -> Result<OrchestrationCheckpointRecord, DevelopmentBoundaryError> {
    let expected = development_state_reference(development)
        .map_err(|_| DevelopmentBoundaryError::Validation)?;
    for attempt in 0..3 {
        let checkpoint = store
            .load_orchestration_checkpoint()?
            .ok_or(DevelopmentBoundaryError::NotFound)?;
        let boundary: PersistedSeasonBoundary = serde_json::from_str(&checkpoint.payload_json)?;
        if checkpoint.checkpoint_digest != boundary.authoritative_digest
            || boundary.authoritative_digest
                != persisted_season_boundary_digest(&boundary)
                    .map_err(|_| DevelopmentBoundaryError::Validation)?
        {
            return Err(DevelopmentBoundaryError::Validation);
        }
        let mut matches = boundary
            .domain_boundaries
            .iter()
            .filter(|resume| resume.domain == sim_orchestrator::DomainKind::Development);
        let resume = matches.next().ok_or(DevelopmentBoundaryError::Validation)?;
        if matches.next().is_some() {
            return Err(DevelopmentBoundaryError::Validation);
        }
        match (&resume.state_reference, resume.blocker.as_deref()) {
            (Some(actual), None) if actual == &expected => return Ok(checkpoint),
            (None, Some(DEVELOPMENT_UNINITIALIZED_BLOCKER)) => {}
            _ => return Err(DevelopmentBoundaryError::Validation),
        }

        let next_boundary = advance_persisted_development_boundary(&boundary, development)
            .map_err(|_| DevelopmentBoundaryError::Validation)?;
        let request_id = format!(
            "repair-development-boundary-{}-{}",
            next_boundary.sequence,
            &checkpoint.checkpoint_digest[..16]
        );
        let next = orchestration_record(&request_id, &next_boundary)?;
        match store.append_orchestration_checkpoint(&checkpoint.checkpoint_digest, next) {
            Ok(repaired) => return Ok(repaired),
            Err(PersistenceError::OrchestrationRevisionConflict) if attempt < 2 => continue,
            Err(error) => return Err(error.into()),
        }
    }
    Err(DevelopmentBoundaryError::Conflict)
}

fn orchestration_record(
    request_id: &str,
    boundary: &PersistedSeasonBoundary,
) -> Result<OrchestrationCheckpointRecord, DevelopmentBoundaryError> {
    Ok(OrchestrationCheckpointRecord {
        boundary_schema_version: boundary.schema_version,
        engine_version: boundary.engine_version.clone(),
        sequence: boundary.sequence,
        request_id: request_id.to_owned(),
        world_revision: boundary.source_world_revision,
        season_revision: boundary.source_season_revision,
        world_digest: boundary.source_world_digest.clone(),
        season_digest: boundary.source_season_digest.clone(),
        previous_checkpoint_digest: boundary.previous_checkpoint_digest.clone(),
        checkpoint_digest: boundary.authoritative_digest.clone(),
        payload_json: serde_json::to_string(boundary)?,
    })
}

fn encode_persisted(
    request_id: String,
    persisted: DevelopmentPersistenceResult,
) -> Result<serde_json::Value, DevelopmentBoundaryError> {
    encode(&DevelopmentCommandResult {
        contract_version: CONTRACT_VERSION,
        request_id,
        status: CommandStatus::Applied,
        idempotent_replay: persisted.idempotent_replay,
        development: Some(build_view(
            persisted.authority_revision,
            &persisted.authority_digest,
            &persisted.snapshot,
            &persisted.checkpoint,
        )?),
    })
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "kebab-case")]
enum CommandStatus {
    Applied,
    Loaded,
    Cancelled,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DevelopmentCommandResult {
    contract_version: u16,
    request_id: String,
    status: CommandStatus,
    idempotent_replay: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    development: Option<DevelopmentView>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DevelopmentView {
    revision: u64,
    digest: String,
    checkpoint_digest: String,
    checkpoint_sequence: u64,
    season_id: String,
    program_id: String,
    team: TeamDevelopmentView,
    players: Vec<PlayerDevelopmentView>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SharedFloorView {
    first: String,
    second: String,
    possessions: u32,
    practices: u16,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct TeamDevelopmentView {
    shared_floor: Vec<SharedFloorView>,
    average_overall: u8,
    average_morale: u16,
    average_coach_trust: u16,
    tracked_pair_count: usize,
    average_pair_familiarity: Option<u16>,
    actionable_decision_count: usize,
    leadership_status: &'static str,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PlayerDevelopmentView {
    player_id: String,
    first_name: String,
    last_name: String,
    class_year: sim_models::ClassYear,
    primary_position: sim_models::Position,
    overall: u8,
    attributes: sim_models::PlayerAttributes,
    tendencies: sim_models::PlayerTendencies,
    archetype: sim_models::SkillArchetype,
    personality_archetype: sim_models::PersonalityArchetype,
    potential_range: [u8; 2],
    potential_confidence: u16,
    training_plan: TrainingPlan,
    morale: u16,
    coach_trust: u16,
    role_satisfaction: u16,
    portal_risk: u16,
    availability: sim_development::AvailabilityState,
    academics: sim_development::AcademicState,
    discipline: sim_development::DisciplineState,
    latest_development: Option<LatestDevelopmentView>,
    inbox: Vec<sim_development::ActionableDecision>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LatestDevelopmentView {
    deltas: Vec<sim_development::DevelopmentDelta>,
    explanations: Vec<sim_development::ExplanationFactor>,
}

fn build_view(
    authority_revision: u64,
    authority_digest: &str,
    snapshot: &DevelopmentProgramSnapshot,
    checkpoint: &OrchestrationCheckpointRecord,
) -> Result<DevelopmentView, DevelopmentBoundaryError> {
    let mut players = Vec::with_capacity(snapshot.roster_player_ids.len());
    let mut overall_total = 0_u32;
    let mut morale_total = 0_u32;
    let mut trust_total = 0_u32;
    let mut decisions = 0_usize;
    let mut credible_leaders = 0_usize;
    for player_id in &snapshot.roster_player_ids {
        let record = snapshot
            .players
            .get(player_id)
            .ok_or(DevelopmentBoundaryError::Validation)?;
        let mut inbox = record
            .latest_people
            .as_ref()
            .map(|result| result.inbox.clone())
            .unwrap_or_default();
        if let Some(recovery) = &record.latest_recovery {
            inbox.extend(recovery.decisions.clone());
        }
        decisions += inbox.len();
        let overall = crate::dynasty::position_aware_overall(
            &record.player.attributes,
            record.primary_position,
        );
        overall_total += u32::from(overall);
        morale_total += u32::from(record.morale.morale.value());
        trust_total += u32::from(record.morale.coach_trust.value());
        if record.player.personality.presence.value() >= 70
            && record.morale.role_satisfaction.value() >= 500
        {
            credible_leaders += 1;
        }
        players.push(PlayerDevelopmentView {
            player_id: player_id.to_string(),
            first_name: record.first_name.clone(),
            last_name: record.last_name.clone(),
            class_year: record.class_year,
            primary_position: record.primary_position,
            overall,
            attributes: record.player.attributes.clone(),
            tendencies: record.player.tendencies.clone(),
            archetype: record.archetype,
            personality_archetype: record.player.personality.archetype,
            potential_range: record.player.potential.staff_range,
            potential_confidence: record.player.potential.confidence.value(),
            training_plan: record.training_plan.clone(),
            morale: record.morale.morale.value(),
            coach_trust: record.morale.coach_trust.value(),
            role_satisfaction: record.morale.role_satisfaction.value(),
            portal_risk: record.morale.portal_risk.value(),
            availability: record.player.availability.clone(),
            academics: record.player.academics.clone(),
            discipline: record.player.discipline.clone(),
            latest_development: record.latest_development.as_ref().map(|latest| {
                LatestDevelopmentView {
                    deltas: latest.deltas.clone(),
                    explanations: latest.explanations.clone(),
                }
            }),
            inbox,
        });
    }
    let count = u32::try_from(players.len()).map_err(|_| DevelopmentBoundaryError::Validation)?;
    if count == 0 {
        return Err(DevelopmentBoundaryError::Validation);
    }
    let pair_total = snapshot
        .pair_familiarity
        .values()
        .map(|pair| u32::from(pair.familiarity.value()))
        .sum::<u32>();
    let pair_count = u32::try_from(snapshot.pair_familiarity.len())
        .map_err(|_| DevelopmentBoundaryError::Validation)?;
    let team = TeamDevelopmentView {
        average_overall: u8::try_from(overall_total / count)
            .map_err(|_| DevelopmentBoundaryError::Validation)?,
        average_morale: u16::try_from(morale_total / count)
            .map_err(|_| DevelopmentBoundaryError::Validation)?,
        average_coach_trust: u16::try_from(trust_total / count)
            .map_err(|_| DevelopmentBoundaryError::Validation)?,
        tracked_pair_count: snapshot.pair_familiarity.len(),
        shared_floor: snapshot
            .pair_familiarity
            .values()
            .map(|row| SharedFloorView {
                first: row.pair.first.to_string(),
                second: row.pair.second.to_string(),
                possessions: row.shared_possessions,
                practices: row.shared_practices,
            })
            .collect(),
        average_pair_familiarity: (pair_count > 0).then(|| (pair_total / pair_count) as u16),
        actionable_decision_count: decisions,
        leadership_status: match credible_leaders {
            0 => "leadership-gap",
            1 => "single-leader",
            2..=3 => "balanced",
            _ => "multiple-voices",
        },
    };
    Ok(DevelopmentView {
        revision: authority_revision,
        digest: authority_digest.to_owned(),
        checkpoint_digest: checkpoint.checkpoint_digest.clone(),
        checkpoint_sequence: checkpoint.sequence,
        season_id: snapshot.production_context.season_id.clone(),
        program_id: snapshot.program_id.to_string(),
        team,
        players,
    })
}

fn parse_player_id(value: &str) -> Result<PlayerId, DevelopmentBoundaryError> {
    PlayerId::new(value.to_owned()).map_err(|_| DevelopmentBoundaryError::Validation)
}

fn validate_request(
    outer_contract_version: u16,
    inner_contract_version: u16,
    request_id: &str,
) -> Result<(), DevelopmentBoundaryError> {
    if outer_contract_version != CONTRACT_VERSION
        || inner_contract_version != CONTRACT_VERSION
        || request_id.is_empty()
        || request_id.len() > 96
        || !request_id.bytes().all(|byte| {
            byte.is_ascii_lowercase() || byte.is_ascii_digit() || matches!(byte, b'_' | b'-')
        })
    {
        return Err(DevelopmentBoundaryError::Validation);
    }
    Ok(())
}

fn request_hash(value: &impl Serialize) -> Result<String, DevelopmentBoundaryError> {
    let bytes = serde_json::to_vec(value).map_err(|_| DevelopmentBoundaryError::Validation)?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

fn valid_digest(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn encode(value: &impl Serialize) -> Result<serde_json::Value, DevelopmentBoundaryError> {
    serde_json::to_value(value).map_err(|_| DevelopmentBoundaryError::Validation)
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};
    use std::time::Instant;

    use rusqlite::Connection;
    use serde_json::{Value, json};
    use sim_economy::initialize_production_economy;
    use sim_orchestrator::{
        DEVELOPMENT_UNINITIALIZED_BLOCKER, DomainKind, PersistedSeasonBoundary,
        attach_persisted_programs_boundary, create_persisted_season_boundary,
        create_persisted_season_boundary_with_recruiting,
        create_persisted_season_boundary_with_recruiting_and_economy, development_state_reference,
        persisted_season_boundary_digest, programs_state_reference,
        validate_persisted_season_boundary,
    };
    use sim_programs::{DynastyMode, initialize_production_programs};
    use sim_recruiting::initialize_production_recruiting;
    use sim_storage::BackupVerifier;
    use sim_world::{
        PersistenceError, SaveBackupVerifier, SaveStore, generate_season_snapshot,
        rollover_basketball_snapshot, rollover_world_to_next_season,
    };

    use super::{
        DevelopmentBoundaryError, DevelopmentCommand, execute, orchestration_record, request_hash,
    };

    #[derive(Debug, Clone, Copy)]
    struct SqliteFileSizes {
        main: u64,
        wal: u64,
        shm: u64,
    }

    impl SqliteFileSizes {
        fn total(self) -> u64 {
            self.main.saturating_add(self.wal).saturating_add(self.shm)
        }
    }

    fn create_authoritative_save(root: &tempfile::TempDir) -> (PathBuf, String, String, String) {
        create_authoritative_save_with_seed(root, 4_732)
    }

    fn create_authoritative_save_with_seed(
        root: &tempfile::TempDir,
        save_seed: u64,
    ) -> (PathBuf, String, String, String) {
        let path = root.path().join("development.sqlite");
        let mut store = SaveStore::open(&path).expect("open save");
        let world = store
            .create_generated_world(save_seed, 2026)
            .expect("create production world");
        let season = store
            .load_season_snapshot()
            .expect("load season")
            .expect("season");
        let program_id = world.universe.programs[0].id.clone();
        let boundary =
            create_persisted_season_boundary(&world, &season, 0, None).expect("initial boundary");
        let initial_record =
            orchestration_record("development-test-root", &boundary).expect("record");
        let checkpoint = store
            .initialize_orchestration_checkpoint(initial_record)
            .expect("persist orchestration");
        let recruiting =
            initialize_production_recruiting(&world, &season, &program_id).expect("recruiting");
        let recruiting_hash = blake3::hash(b"development-test-recruiting")
            .to_hex()
            .to_string();
        let recruiting_request = "development-test-recruiting";
        let recruiting_result = store
            .initialize_recruiting_with_orchestration(
                recruiting_request,
                &recruiting_hash,
                &checkpoint.checkpoint_digest,
                recruiting,
                false,
                |world, season, recruiting, previous| {
                    let next = create_persisted_season_boundary_with_recruiting(
                        world,
                        season,
                        recruiting,
                        previous.sequence + 1,
                        Some(previous.checkpoint_digest.clone()),
                    )
                    .map_err(|error| error.to_string())?;
                    orchestration_record(recruiting_request, &next)
                        .map_err(|error| format!("{error:?}"))
                },
            )
            .expect("persist recruiting");
        let economy = initialize_production_economy(&world, &season, &program_id).expect("economy");
        let economy_hash = blake3::hash(b"development-test-economy")
            .to_hex()
            .to_string();
        let economy_request = "development-test-economy";
        let economy_result = store
            .initialize_economy_with_orchestration(
                economy_request,
                &economy_hash,
                &recruiting_result.checkpoint.checkpoint_digest,
                economy,
                false,
                |world, season, recruiting, economy, previous| {
                    let next = create_persisted_season_boundary_with_recruiting_and_economy(
                        world,
                        season,
                        recruiting,
                        economy,
                        previous.sequence + 1,
                        Some(previous.checkpoint_digest.clone()),
                    )
                    .map_err(|error| error.to_string())?;
                    orchestration_record(economy_request, &next)
                        .map_err(|error| format!("{error:?}"))
                },
            )
            .expect("persist economy");
        (
            path,
            program_id.to_string(),
            economy_result.checkpoint.checkpoint_digest,
            world.save_seed,
        )
    }

    fn run(command: Value, path: &Path) -> Value {
        let command: DevelopmentCommand = serde_json::from_value(command).expect("strict command");
        execute(command, path).expect("execute development command")
    }

    #[test]
    fn programs_reference_survives_recruiting_economy_development_and_generic_load() {
        let root = tempfile::tempdir().expect("temporary directory");
        let path = root.path().join("programs-composite-chain.sqlite");
        let mut store = SaveStore::open(&path).expect("open save");
        let world = store
            .create_generated_world(91_337, 2026)
            .expect("create production world");
        let save = store
            .load_authoritative_save_snapshot()
            .expect("load authoritative save");
        let season = store
            .load_season_snapshot()
            .expect("load season")
            .expect("season");
        let program_id = world.universe.programs[0].id.clone();
        let boundary =
            create_persisted_season_boundary(&world, &season, 0, None).expect("initial boundary");
        let initial = store
            .initialize_orchestration_checkpoint(
                orchestration_record("programs-chain-root", &boundary).expect("root checkpoint"),
            )
            .expect("persist root checkpoint");
        let programs = initialize_production_programs(
            &world,
            &save.basketball,
            &program_id,
            DynastyMode::Program,
        )
        .expect("initialize Programs");
        let programs_hash = blake3::hash(b"programs-chain-programs")
            .to_hex()
            .to_string();
        let programs = store
            .initialize_programs_with_orchestration(
                "programs-chain-programs",
                &programs_hash,
                &initial.checkpoint_digest,
                programs,
                false,
            )
            .expect("persist Programs");
        let programs_index = programs.projection.index;
        let recruiting =
            initialize_production_recruiting(&world, &season, &program_id).expect("recruiting");
        let recruiting_hash = blake3::hash(b"programs-chain-recruiting")
            .to_hex()
            .to_string();
        let recruiting = store
            .initialize_recruiting_with_orchestration(
                "programs-chain-recruiting",
                &recruiting_hash,
                &programs.checkpoint.checkpoint_digest,
                recruiting,
                false,
                |world, season, recruiting, previous| {
                    let mut boundary = create_persisted_season_boundary_with_recruiting(
                        world,
                        season,
                        recruiting,
                        previous.sequence.saturating_add(1),
                        Some(previous.checkpoint_digest.clone()),
                    )
                    .map_err(|error| error.to_string())?;
                    attach_persisted_programs_boundary(&mut boundary, &programs_index)
                        .map_err(|error| error.to_string())?;
                    orchestration_record("programs-chain-recruiting", &boundary)
                        .map_err(|error| format!("{error:?}"))
                },
            )
            .expect("persist recruiting");
        drop(store);

        let economy = crate::economy::execute_for_test(
            "initialize-economy",
            json!({
                "contractVersion": 1,
                "requestId": "programs-chain-economy",
                "programId": program_id,
                "expectedCheckpointDigest": recruiting.checkpoint.checkpoint_digest,
                "checkpointAction": "continue",
            }),
            &path,
        )
        .expect("initialize economy through binding");
        let development = run(
            json!({
                "kind": "initialize-development",
                "contractVersion": 1,
                "request": {
                    "contractVersion": 1,
                    "requestId": "programs-chain-development",
                    "programId": program_id,
                    "expectedCheckpointDigest": economy["economy"]["checkpointDigest"],
                    "checkpointAction": "continue"
                }
            }),
            &path,
        );

        let reopened = SaveStore::open(&path).expect("reopen composite chain");
        let checkpoint = reopened
            .load_orchestration_checkpoint()
            .expect("load generic orchestration")
            .expect("checkpoint");
        assert_eq!(
            checkpoint.checkpoint_digest,
            development["development"]["checkpointDigest"]
        );
        let boundary: PersistedSeasonBoundary =
            serde_json::from_str(&checkpoint.payload_json).expect("decode boundary");
        validate_persisted_season_boundary(&boundary, &world, &season)
            .expect("generic orchestration validation");
        let expected_programs = programs_state_reference(&programs_index).expect("Programs ref");
        assert_eq!(
            boundary
                .domain_boundaries
                .iter()
                .find(|resume| resume.domain == DomainKind::Programs)
                .and_then(|resume| resume.state_reference.as_ref()),
            Some(&expected_programs)
        );
    }

    #[test]
    fn full_authority_preview_authenticates_every_program_before_rollover() {
        let root = tempfile::tempdir().expect("temporary directory");
        let (path, program_id, checkpoint_digest, _) =
            create_authoritative_save_with_seed(&root, 44_070);
        run(
            json!({
                "kind": "initialize-development",
                "contractVersion": 1,
                "request": {
                    "contractVersion": 1,
                    "requestId": "full-development-authority-init",
                    "programId": program_id,
                    "expectedCheckpointDigest": checkpoint_digest,
                    "checkpointAction": "continue"
                }
            }),
            &path,
        );
        let store = SaveStore::open(&path).expect("open full Development authority");
        let current = store
            .load_development_authority_bundle()
            .expect("load full authority")
            .expect("Development authority");
        let world = store
            .load_world_snapshot()
            .expect("load world")
            .expect("world");
        let basketball = store
            .load_basketball_snapshot()
            .expect("load basketball")
            .expect("basketball");
        let recruiting = store
            .load_recruiting_state()
            .expect("load recruiting")
            .expect("recruiting");
        assert_eq!(current.programs.len(), world.universe.programs.len());
        let next_world = rollover_world_to_next_season(&world).expect("next world");
        let next_season = generate_season_snapshot(&next_world).expect("next season");
        let next_basketball = rollover_basketball_snapshot(
            &basketball,
            &next_world.universe,
            &next_world.ruleset,
            44_070,
            next_world.calendar.season_year,
            Some(&recruiting),
        )
        .expect("next basketball");
        let preview = store
            .preview_development_season_rollover(&next_world, &next_season, &next_basketball)
            .expect("preview rollover")
            .expect("Development preview");
        assert_eq!(preview.index.revision, current.index.revision + 1);
        assert_eq!(
            preview.index.production_context.season_id,
            next_season.season_id.as_str()
        );
        assert_eq!(preview.programs.len(), current.programs.len());
        drop(store);

        let connection = Connection::open(&path).expect("tamper non-controlled shard");
        let tamper_program: String = connection
            .query_row(
                "SELECT program_id FROM development_program_state
                 WHERE program_id != ?1 ORDER BY program_id LIMIT 1",
                [&program_id],
                |row| row.get(0),
            )
            .expect("non-controlled program");
        connection
            .execute(
                "UPDATE development_program_state
                 SET payload_json = payload_json || ' ' WHERE program_id = ?1",
                [&tamper_program],
            )
            .expect("tamper non-controlled shard");
        drop(connection);
        assert!(matches!(
            SaveStore::open(&path)
                .expect("reopen tampered authority")
                .load_development_authority_bundle(),
            Err(PersistenceError::DevelopmentDigestMismatch)
        ));
    }

    #[test]
    fn legacy_development_blocker_self_heals_once_and_rejects_conflicts_and_tampering() {
        let root = tempfile::tempdir().expect("temporary directory");
        let (path, program_id, checkpoint_digest, _) =
            create_authoritative_save_with_seed(&root, 44_071);
        run(
            json!({
                "kind": "initialize-development",
                "contractVersion": 1,
                "request": {
                    "contractVersion": 1,
                    "requestId": "repair-development-init",
                    "programId": program_id,
                    "expectedCheckpointDigest": checkpoint_digest,
                    "checkpointAction": "continue"
                }
            }),
            &path,
        );

        let mut store = SaveStore::open(&path).expect("open initialized save");
        let development = store
            .load_development_state()
            .expect("load development")
            .expect("development");
        let authority_digest = development.index.authoritative_digest.clone();
        let current = store
            .load_orchestration_checkpoint()
            .expect("load current checkpoint")
            .expect("checkpoint");
        let world = store
            .load_world_snapshot()
            .expect("load world")
            .expect("world");
        let season = store
            .load_season_snapshot()
            .expect("load season")
            .expect("season");
        let recruiting = store
            .load_recruiting_state()
            .expect("load recruiting")
            .expect("recruiting");
        let economy = store
            .load_economy_state()
            .expect("load economy")
            .expect("economy");
        let legacy = create_persisted_season_boundary_with_recruiting_and_economy(
            &world,
            &season,
            &recruiting,
            &economy,
            current.sequence.checked_add(1).expect("legacy sequence"),
            Some(current.checkpoint_digest.clone()),
        )
        .expect("build exact legacy boundary without Development registry");
        let preserved = legacy
            .domain_boundaries
            .iter()
            .filter(|resume| resume.domain != DomainKind::Development)
            .cloned()
            .collect::<Vec<_>>();
        let legacy_record =
            orchestration_record("legacy-development-blocker", &legacy).expect("legacy record");
        let legacy_record = store
            .append_orchestration_checkpoint(&current.checkpoint_digest, legacy_record)
            .expect("append legacy blocker");
        drop(store);

        let loaded = run(
            json!({
                "kind": "load-development",
                "contractVersion": 1,
                "request": {
                    "contractVersion": 1,
                    "requestId": "repair-development-load"
                }
            }),
            &path,
        );
        assert_eq!(loaded["development"]["digest"], authority_digest);
        let reopened = SaveStore::open(&path).expect("reopen repaired save");
        let repaired = reopened
            .load_orchestration_checkpoint()
            .expect("load repaired checkpoint")
            .expect("repaired checkpoint");
        assert_eq!(repaired.sequence, legacy_record.sequence + 1);
        let repaired_boundary: PersistedSeasonBoundary =
            serde_json::from_str(&repaired.payload_json).expect("decode repaired boundary");
        let repaired_unrelated = repaired_boundary
            .domain_boundaries
            .iter()
            .filter(|resume| resume.domain != DomainKind::Development)
            .cloned()
            .collect::<Vec<_>>();
        assert_eq!(repaired_unrelated, preserved);
        assert_eq!(
            repaired_boundary
                .domain_boundaries
                .iter()
                .find(|resume| resume.domain == DomainKind::Development)
                .and_then(|resume| resume.state_reference.as_ref()),
            Some(
                &development_state_reference(&development.index)
                    .expect("development state reference")
            )
        );
        drop(reopened);

        run(
            json!({
                "kind": "load-development",
                "contractVersion": 1,
                "request": {
                    "contractVersion": 1,
                    "requestId": "repair-development-load-again"
                }
            }),
            &path,
        );
        let idempotent = SaveStore::open(&path)
            .expect("reopen idempotent save")
            .load_orchestration_checkpoint()
            .expect("load idempotent checkpoint")
            .expect("idempotent checkpoint");
        assert_eq!(idempotent, repaired);
        verify_backup_digest(&path).expect("repaired journal remains backup-valid");

        let conflict_path = root.path().join("development-conflicting-reference.sqlite");
        std::fs::copy(&path, &conflict_path).expect("copy conflicting save");
        let mut conflict_store = SaveStore::open(&conflict_path).expect("open conflicting save");
        let before = conflict_store
            .load_orchestration_checkpoint()
            .expect("load conflict base")
            .expect("conflict base");
        let mut conflict: PersistedSeasonBoundary =
            serde_json::from_str(&before.payload_json).expect("decode conflict base");
        conflict.sequence = conflict.sequence.checked_add(1).expect("conflict sequence");
        conflict.previous_checkpoint_digest = Some(before.checkpoint_digest.clone());
        let conflict_resume = conflict
            .domain_boundaries
            .iter_mut()
            .find(|resume| resume.domain == DomainKind::Development)
            .expect("development conflict resume");
        conflict_resume
            .state_reference
            .as_mut()
            .expect("development reference")
            .authoritative_digest = "0".repeat(64);
        conflict.authoritative_digest =
            persisted_season_boundary_digest(&conflict).expect("conflict digest");
        let conflict_record = orchestration_record("conflicting-development-reference", &conflict)
            .expect("conflict record");
        conflict_store
            .append_orchestration_checkpoint(&before.checkpoint_digest, conflict_record.clone())
            .expect("append conflicting reference");
        drop(conflict_store);
        let conflict_command: DevelopmentCommand = serde_json::from_value(json!({
            "kind": "load-development",
            "contractVersion": 1,
            "request": {
                "contractVersion": 1,
                "requestId": "reject-development-conflict"
            }
        }))
        .expect("conflict command");
        assert!(matches!(
            execute(conflict_command, &conflict_path),
            Err(DevelopmentBoundaryError::Validation)
        ));
        assert_eq!(
            SaveStore::open(&conflict_path)
                .expect("reopen conflict")
                .load_orchestration_checkpoint()
                .expect("load conflict")
                .expect("conflict checkpoint"),
            conflict_record
        );

        let tamper_path = root.path().join("development-tampered-journal.sqlite");
        std::fs::copy(&path, &tamper_path).expect("copy tamper save");
        let mut tamper_store = SaveStore::open(&tamper_path).expect("open tamper save");
        let before = tamper_store
            .load_orchestration_checkpoint()
            .expect("load tamper base")
            .expect("tamper base");
        let mut blocked: PersistedSeasonBoundary =
            serde_json::from_str(&before.payload_json).expect("decode tamper base");
        blocked.sequence = blocked.sequence.checked_add(1).expect("tamper sequence");
        blocked.previous_checkpoint_digest = Some(before.checkpoint_digest.clone());
        let resume = blocked
            .domain_boundaries
            .iter_mut()
            .find(|resume| resume.domain == DomainKind::Development)
            .expect("development tamper resume");
        resume.state_reference = None;
        resume.blocker = Some(DEVELOPMENT_UNINITIALIZED_BLOCKER.to_owned());
        blocked.authoritative_digest =
            persisted_season_boundary_digest(&blocked).expect("blocked digest");
        let blocked =
            orchestration_record("tampered-development-blocker", &blocked).expect("blocked record");
        tamper_store
            .append_orchestration_checkpoint(&before.checkpoint_digest, blocked.clone())
            .expect("append blocked checkpoint");
        drop(tamper_store);
        let connection = Connection::open(&tamper_path).expect("tamper journal");
        connection
            .execute(
                "UPDATE orchestration_journal SET payload_hash = ?1 WHERE sequence = 0",
                ["0".repeat(64)],
            )
            .expect("tamper journal hash");
        drop(connection);
        let tamper_command: DevelopmentCommand = serde_json::from_value(json!({
            "kind": "load-development",
            "contractVersion": 1,
            "request": {
                "contractVersion": 1,
                "requestId": "reject-development-tamper"
            }
        }))
        .expect("tamper command");
        assert!(matches!(
            execute(tamper_command, &tamper_path),
            Err(DevelopmentBoundaryError::Native)
        ));
        assert_eq!(
            SaveStore::open(&tamper_path)
                .expect("reopen tamper")
                .load_orchestration_checkpoint()
                .expect("load tamper")
                .expect("tamper checkpoint"),
            blocked
        );
    }

    #[test]
    fn shared_floor_persists_and_reloads_with_roster_overalls() {
        let root = tempfile::tempdir().expect("temporary directory");
        let (path, program_id, checkpoint_digest, _) = create_authoritative_save(&root);
        let mut result = run(
            json!({
                "kind": "initialize-development", "contractVersion": 1,
                "request": { "contractVersion": 1, "requestId": "pair-init",
                    "programId": program_id, "expectedCheckpointDigest": checkpoint_digest,
                    "checkpointAction": "continue" }
            }),
            &path,
        );
        let first = result["development"]["players"][0]["playerId"]
            .as_str()
            .unwrap()
            .to_owned();
        let second = result["development"]["players"][1]["playerId"]
            .as_str()
            .unwrap()
            .to_owned();
        let mut commands = Vec::new();
        for index in 0..2 {
            let command = json!({ "kind": "record-shared-floor", "contractVersion": 1,
                    "request": { "base": { "contractVersion": 1,
                        "requestId": format!("pair-{index}"),
                        "expectedRevision": result["development"]["revision"],
                        "expectedDigest": result["development"]["digest"],
                        "expectedCheckpointDigest": result["development"]["checkpointDigest"],
                        "checkpointAction": "continue" },
                        "firstPlayerId": if index == 0 { &first } else { &second },
                        "secondPlayerId": if index == 0 { &second } else { &first },
                        "sharedPossessions": 100, "sharedPractices": 2, "sharedSeasons": 0 }
            });
            result = run(command.clone(), &path);
            commands.push(command);
        }
        let saved_digest = result["development"]["digest"].clone();
        let reopened = SaveStore::open(&path).expect("reopen save");
        let bundle = reopened
            .load_development_authority_bundle()
            .expect("load")
            .expect("state");
        let id = sim_models::ProgramId::new(program_id.clone()).expect("program ID");
        let program = &bundle.programs[&id];
        let pair = program
            .pair_familiarity
            .values()
            .next()
            .expect("saved pair");
        assert_eq!((pair.shared_possessions, pair.shared_practices), (200, 4));
        assert_eq!(program.pair_familiarity.len(), 1);
        program
            .verify_authoritative_digest()
            .expect("digest after reopen");
        for player in result["development"]["players"].as_array().unwrap() {
            let id = sim_models::PlayerId::new(player["playerId"].as_str().unwrap()).unwrap();
            let record = &program.players[&id];
            assert_eq!(
                player["overall"].as_u64().unwrap(),
                u64::from(crate::dynasty::position_aware_overall(
                    &record.player.attributes,
                    record.primary_position
                ))
            );
        }
        drop(reopened);
        let replay = run(commands.remove(0), &path);
        assert_eq!(replay["idempotentReplay"], true);
        assert_eq!(
            replay["development"]["team"]["sharedFloor"][0]["possessions"],
            100
        );
        let loaded = run(
            json!({ "kind": "load-development", "contractVersion": 1,
            "request": { "contractVersion": 1, "requestId": "pair-reload" } }),
            &path,
        );
        assert_eq!(loaded["development"]["digest"], saved_digest);
        assert_eq!(loaded["development"]["team"]["trackedPairCount"], 1);
        let work = &loaded["development"]["team"]["sharedFloor"][0];
        assert_eq!(work["possessions"], 200);
        assert_eq!(work["practices"], 4);
    }

    #[test]
    fn production_boundary_replays_and_keeps_small_mutation_growth_bounded() {
        let root = tempfile::tempdir().expect("temporary directory");
        let (path, program_id, checkpoint_digest, _) = create_authoritative_save(&root);
        let initialized = run(
            json!({
                "kind": "initialize-development",
                "contractVersion": 1,
                "request": {
                    "contractVersion": 1,
                    "requestId": "development-init",
                    "programId": program_id,
                    "expectedCheckpointDigest": checkpoint_digest,
                    "checkpointAction": "continue"
                }
            }),
            &path,
        );
        let mut revision = initialized["development"]["revision"]
            .as_u64()
            .expect("revision");
        let mut digest = initialized["development"]["digest"]
            .as_str()
            .expect("digest")
            .to_owned();
        let mut checkpoint = initialized["development"]["checkpointDigest"]
            .as_str()
            .expect("checkpoint")
            .to_owned();
        let player_id = initialized["development"]["players"][0]["playerId"]
            .as_str()
            .expect("player")
            .to_owned();

        let connection = Connection::open(&path).expect("inspect initial database");
        let full_snapshot_bytes: i64 = connection
            .query_row(
                "SELECT
                    (SELECT length(payload_json) FROM development_state WHERE singleton = 1)
                    + (SELECT sum(length(payload_json)) FROM development_program_state)",
                [],
                |row| row.get(0),
            )
            .expect("full state bytes");
        drop(connection);
        let initial_file_sizes = sqlite_file_sizes(&path);
        // Keep the default debug suite focused on replay/growth correctness;
        // the optimized build exercises the full 100-command performance gate.
        let mutation_count = std::env::var("CBB_DEVELOPMENT_MUTATIONS")
            .ok()
            .and_then(|value| value.parse::<u16>().ok())
            .unwrap_or(if cfg!(debug_assertions) { 10 } else { 100 });
        let started = Instant::now();
        let mut command_latencies = Vec::with_capacity(usize::from(mutation_count));
        let mut first_command = None;
        let mut first_result = None;
        for index in 0..mutation_count {
            let request_id = format!("plan-{index:03}");
            let plan = json!({
                "skillFocus": if index % 2 == 0 { "threePoint" } else { "passing" },
                "tendencyFocus": "morePassing",
                "intensity": 600 + index % 5,
                "conditioningEmphasis": 500,
                "recoveryEmphasis": 500
            });
            let command = json!({
                "kind": "set-training-plan",
                "contractVersion": 1,
                "request": {
                    "base": {
                        "contractVersion": 1,
                        "requestId": request_id,
                        "expectedRevision": revision,
                        "expectedDigest": digest,
                        "expectedCheckpointDigest": checkpoint,
                        "checkpointAction": "continue"
                    },
                    "playerId": player_id,
                    "plan": plan
                }
            });
            let command_started = Instant::now();
            let result = run(command.clone(), &path);
            command_latencies.push(command_started.elapsed());
            if index == 0 {
                first_command = Some(command);
                first_result = Some(result.clone());
            }
            revision = result["development"]["revision"]
                .as_u64()
                .expect("next revision");
            digest = result["development"]["digest"]
                .as_str()
                .expect("next digest")
                .to_owned();
            checkpoint = result["development"]["checkpointDigest"]
                .as_str()
                .expect("next checkpoint")
                .to_owned();
        }
        let elapsed = started.elapsed();
        assert_eq!(revision, u64::from(mutation_count));
        command_latencies.sort();
        let p50 = command_latencies[command_latencies.len() / 2];
        let p95 = command_latencies[(command_latencies.len().saturating_sub(1) * 95) / 100];
        if !cfg!(debug_assertions) {
            let latency_bound_seconds = f64::from(mutation_count) * 0.08;
            assert!(
                elapsed.as_secs_f64() < latency_bound_seconds,
                "{mutation_count} user-program plan commands took {elapsed:?}; bound is {latency_bound_seconds}s"
            );
            assert!(
                p95.as_millis() < 80,
                "development command p95 {p95:?} exceeded 80ms"
            );
        }

        let connection = Connection::open(&path).expect("inspect journal");
        let (journal_rows, journal_bytes, max_journal_row): (i64, i64, i64) = connection
            .query_row(
                "SELECT count(*), sum(length(payload_json)), max(length(payload_json))
                 FROM development_journal",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .expect("journal metrics");
        let orchestration_journal_bytes: i64 = connection
            .query_row(
                "SELECT sum(length(payload_json)) FROM orchestration_journal",
                [],
                |row| row.get(0),
            )
            .expect("orchestration journal bytes");
        assert_eq!(journal_rows, i64::from(mutation_count) + 1);
        assert!(
            journal_bytes < full_snapshot_bytes * 2,
            "compact journal {journal_bytes} bytes approached repeated full snapshots of {full_snapshot_bytes} bytes each"
        );
        assert!(
            max_journal_row < full_snapshot_bytes / 20,
            "journal replay row {max_journal_row} bytes is not program scoped versus {full_snapshot_bytes}-byte authority"
        );
        drop(connection);
        let closed_file_sizes = sqlite_file_sizes(&path);
        let disk_growth = closed_file_sizes
            .total()
            .saturating_sub(initial_file_sizes.total());
        assert!(
            disk_growth < u64::try_from(full_snapshot_bytes * 12).expect("positive bound"),
            "100 mutations grew SQLite family by {disk_growth} bytes from a {full_snapshot_bytes}-byte authority"
        );
        let checkpoint_connection =
            Connection::open(&path).expect("open safe checkpoint connection");
        let checkpoint_result: (i64, i64, i64) = checkpoint_connection
            .query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |row| {
                Ok((row.get(0)?, row.get(1)?, row.get(2)?))
            })
            .expect("safe temporary-save checkpoint");
        drop(checkpoint_connection);
        let checkpointed_file_sizes = sqlite_file_sizes(&path);
        let reopened = SaveStore::open(&path).expect("reopen checkpointed save");
        let reopened_development = reopened
            .load_development_state()
            .expect("load development after reopen")
            .expect("persisted development after reopen");
        assert_eq!(reopened_development.index.revision, revision);
        drop(reopened);
        let reopened_file_sizes = sqlite_file_sizes(&path);
        eprintln!(
            "development program-row measurement: mutations={mutation_count}, fullAuthorityBytes={full_snapshot_bytes}, \
             journalBytes={journal_bytes}, maxJournalRow={max_journal_row}, \
             orchestrationJournalBytes={orchestration_journal_bytes}, diskGrowthBytes={disk_growth}, \
             initialMain={} initialWal={} initialShm={} closedMain={} closedWal={} closedShm={} \
             checkpointBusy={} checkpointWalPages={} checkpointedPages={} \
             checkpointedMain={} checkpointedWal={} checkpointedShm={} \
             reopenedMain={} reopenedWal={} reopenedShm={} \
             elapsedMs={}, p50Micros={}, p95Micros={}",
            initial_file_sizes.main,
            initial_file_sizes.wal,
            initial_file_sizes.shm,
            closed_file_sizes.main,
            closed_file_sizes.wal,
            closed_file_sizes.shm,
            checkpoint_result.0,
            checkpoint_result.1,
            checkpoint_result.2,
            checkpointed_file_sizes.main,
            checkpointed_file_sizes.wal,
            checkpointed_file_sizes.shm,
            reopened_file_sizes.main,
            reopened_file_sizes.wal,
            reopened_file_sizes.shm,
            elapsed.as_millis(),
            p50.as_micros(),
            p95.as_micros(),
        );

        let first_command = first_command.expect("first command");
        let replay = run(first_command.clone(), &path);
        assert_eq!(replay["idempotentReplay"], true);
        assert_eq!(
            replay["development"]["revision"],
            first_result.expect("first result")["development"]["revision"]
        );

        let mut conflicting_replay = first_command;
        conflicting_replay["request"]["plan"]["skillFocus"] = json!("finishing");
        let conflicting_replay: DevelopmentCommand =
            serde_json::from_value(conflicting_replay).expect("conflicting replay command");
        assert!(matches!(
            execute(conflicting_replay, &path),
            Err(DevelopmentBoundaryError::Conflict)
        ));

        let before_cancel_connection = Connection::open(&path).expect("pre-cancel journal counts");
        let before_cancel_journal_counts: (i64, i64) = before_cancel_connection
            .query_row(
                "SELECT
                    (SELECT count(*) FROM development_journal),
                    (SELECT count(*) FROM orchestration_journal)",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("pre-cancel journal counts");
        drop(before_cancel_connection);
        let cancelled = json!({
            "kind": "set-training-plan",
            "contractVersion": 1,
            "request": {
                "base": {
                    "contractVersion": 1,
                    "requestId": "cancelled-plan",
                    "expectedRevision": revision,
                    "expectedDigest": digest,
                    "expectedCheckpointDigest": checkpoint,
                    "checkpointAction": "cancel"
                },
                "playerId": player_id,
                "plan": {
                    "skillFocus": "finishing",
                    "tendencyFocus": "morePassing",
                    "intensity": 600,
                    "conditioningEmphasis": 500,
                    "recoveryEmphasis": 500
                }
            }
        });
        let cancelled: DevelopmentCommand =
            serde_json::from_value(cancelled).expect("cancel command");
        let cancelled = execute(cancelled, &path).expect("cancelled result");
        assert_eq!(cancelled["status"], "cancelled");
        let after_cancel = run(
            json!({
                "kind": "load-development",
                "contractVersion": 1,
                "request": {
                    "contractVersion": 1,
                    "requestId": "load-after-cancel"
                }
            }),
            &path,
        );
        assert_eq!(after_cancel["development"]["revision"], revision);
        assert_eq!(after_cancel["development"]["digest"], digest);
        assert_eq!(after_cancel["development"]["checkpointDigest"], checkpoint);
        let after_cancel_connection = Connection::open(&path).expect("post-cancel journal counts");
        let after_cancel_journal_counts: (i64, i64) = after_cancel_connection
            .query_row(
                "SELECT
                    (SELECT count(*) FROM development_journal),
                    (SELECT count(*) FROM orchestration_journal)",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("post-cancel journal counts");
        assert_eq!(after_cancel_journal_counts, before_cancel_journal_counts);
        drop(after_cancel_connection);

        let stale = json!({
            "kind": "set-training-plan",
            "contractVersion": 1,
            "request": {
                "base": {
                    "contractVersion": 1,
                    "requestId": "stale-plan",
                    "expectedRevision": revision.saturating_sub(1),
                    "expectedDigest": digest,
                    "expectedCheckpointDigest": checkpoint,
                    "checkpointAction": "continue"
                },
                "playerId": player_id,
                "plan": {
                    "skillFocus": "passing",
                    "tendencyFocus": "morePassing",
                    "intensity": 600,
                    "conditioningEmphasis": 500,
                    "recoveryEmphasis": 500
                }
            }
        });
        let stale: DevelopmentCommand = serde_json::from_value(stale).expect("stale command");
        assert!(matches!(
            execute(stale, &path),
            Err(DevelopmentBoundaryError::Conflict)
        ));
    }

    #[test]
    fn request_hash_and_schema_are_strict() {
        let strict = request_hash(&json!({"stable": true})).expect("hash");
        assert_eq!(strict.len(), 64);
        assert!(
            serde_json::from_value::<DevelopmentCommand>(json!({
                "kind": "load-development",
                "contractVersion": 1,
                "request": {
                    "contractVersion": 1,
                    "requestId": "load",
                    "extra": true
                }
            }))
            .is_err()
        );

        let dotted_request: DevelopmentCommand = serde_json::from_value(json!({
            "kind": "load-development",
            "contractVersion": 1,
            "request": {
                "contractVersion": 1,
                "requestId": "development.load:001"
            }
        }))
        .expect("wire shape");
        assert!(matches!(
            execute(
                dotted_request,
                Path::new("/tmp/development-request-id.sqlite")
            ),
            Err(DevelopmentBoundaryError::Validation)
        ));
    }

    #[test]
    fn renderer_view_omits_hidden_truth_and_internal_checkpoint_digest() {
        let root = tempfile::tempdir().expect("temporary directory");
        let (path, program_id, checkpoint_digest, _) = create_authoritative_save(&root);
        let initialized = run(
            json!({
                "kind": "initialize-development",
                "contractVersion": 1,
                "request": {
                    "contractVersion": 1,
                    "requestId": "hidden-view-init",
                    "programId": program_id,
                    "expectedCheckpointDigest": checkpoint_digest,
                    "checkpointAction": "continue"
                }
            }),
            &path,
        );
        let player_id = initialized["development"]["players"][0]["playerId"]
            .as_str()
            .expect("player")
            .to_owned();
        let checkpointed = run(
            json!({
                "kind": "run-development-checkpoint",
                "contractVersion": 1,
                "request": {
                    "base": {
                        "contractVersion": 1,
                        "requestId": "hidden-view-checkpoint",
                        "expectedRevision": initialized["development"]["revision"],
                        "expectedDigest": initialized["development"]["digest"],
                        "expectedCheckpointDigest": initialized["development"]["checkpointDigest"],
                        "checkpointAction": "continue"
                    },
                    "playerId": player_id,
                    "checkpointId": "hidden-view-week",
                    "days": 7,
                    "coachDevelopment": 74,
                    "practiceQuality": 760,
                    "facilityQuality": 720,
                    "gameExperience": 620
                }
            }),
            &path,
        );
        let view = &checkpointed["development"];
        assert!(
            view["players"][0]["latestDevelopment"].is_object(),
            "checkpoint must produce the public latest-development summary"
        );
        for hidden_key in [
            "authoritativeDigest",
            "trueCeiling",
            "personality",
            "personalityDimensions",
            "saveSeed",
            "seed",
            "lateBloomer",
            "latentChemistry",
        ] {
            assert!(
                !contains_object_key(view, hidden_key),
                "renderer view leaked hidden key {hidden_key}"
            );
        }
    }

    #[test]
    fn development_progression_projects_into_roster_and_live_game_inputs() {
        let root = tempfile::tempdir().expect("temporary directory");
        let (path, program_id, checkpoint_digest, _) = create_authoritative_save(&root);
        let initialized = run(
            json!({
                "kind": "initialize-development",
                "contractVersion": 1,
                "request": {
                    "contractVersion": 1,
                    "requestId": "projection-init",
                    "programId": program_id,
                    "expectedCheckpointDigest": checkpoint_digest,
                    "checkpointAction": "continue"
                }
            }),
            &path,
        );
        let player_id = initialized["development"]["players"][0]["playerId"]
            .as_str()
            .expect("player")
            .to_owned();
        let planned = run(
            json!({
                "kind": "set-training-plan",
                "contractVersion": 1,
                "request": {
                    "base": {
                        "contractVersion": 1,
                        "requestId": "projection-plan",
                        "expectedRevision": initialized["development"]["revision"],
                        "expectedDigest": initialized["development"]["digest"],
                        "expectedCheckpointDigest": initialized["development"]["checkpointDigest"],
                        "checkpointAction": "continue"
                    },
                    "playerId": player_id,
                    "plan": {
                        "skillFocus": "finishing",
                        "tendencyFocus": "moreRimPressure",
                        "intensity": 900,
                        "conditioningEmphasis": 700,
                        "recoveryEmphasis": 700
                    }
                }
            }),
            &path,
        );
        let checkpointed = run(
            json!({
                "kind": "run-development-checkpoint",
                "contractVersion": 1,
                "request": {
                    "base": {
                        "contractVersion": 1,
                        "requestId": "projection-checkpoint",
                        "expectedRevision": planned["development"]["revision"],
                        "expectedDigest": planned["development"]["digest"],
                        "expectedCheckpointDigest": planned["development"]["checkpointDigest"],
                        "checkpointAction": "continue"
                    },
                    "playerId": player_id,
                    "checkpointId": "projection-training-block",
                    "days": 120,
                    "coachDevelopment": 99,
                    "practiceQuality": 1000,
                    "facilityQuality": 1000,
                    "gameExperience": 1000
                }
            }),
            &path,
        );
        let recovered = run(
            json!({
                "kind": "run-recovery-checkpoint",
                "contractVersion": 1,
                "request": {
                    "base": {
                        "contractVersion": 1,
                        "requestId": "projection-recovery",
                        "expectedRevision": checkpointed["development"]["revision"],
                        "expectedDigest": checkpointed["development"]["digest"],
                        "expectedCheckpointDigest": checkpointed["development"]["checkpointDigest"],
                        "checkpointAction": "continue"
                    },
                    "playerId": player_id,
                    "checkpointId": "projection-recovery-block",
                    "days": 1,
                    "minutesLoad": 1000,
                    "travelLoad": 1000,
                    "recoveryEmphasis": 0,
                    "sportsMedicine": 0,
                    "academicLoad": 1000,
                    "academicSupport": 0,
                    "teamCulture": 1000
                }
            }),
            &path,
        );
        let expected_player = recovered["development"]["players"]
            .as_array()
            .expect("players")
            .iter()
            .find(|player| player["playerId"] == player_id)
            .expect("checkpointed player");
        let expected_attributes: sim_models::PlayerAttributes =
            serde_json::from_value(expected_player["attributes"].clone())
                .expect("public attributes");
        let expected_short_term_fatigue = u8::try_from(
            (expected_player["availability"]["shortTermFatigue"]
                .as_u64()
                .expect("short-term fatigue")
                + 5)
                / 10,
        )
        .expect("fatigue projects to Scale100");

        let store = SaveStore::open(&path).expect("reopen save");
        let raw = store
            .load_authoritative_save_snapshot()
            .expect("raw Basketball authority");
        let raw_player = raw
            .basketball
            .players
            .iter()
            .find(|player| player.id.as_str() == player_id)
            .expect("raw player");
        assert_ne!(
            raw_player.attributes, expected_attributes,
            "the checkpoint must produce a visible training outcome for this proof"
        );

        let (projected, season) =
            crate::dynasty::load_save(&store).expect("projected dynasty save");
        let projected_player = projected
            .basketball
            .players
            .iter()
            .find(|player| player.id.as_str() == player_id)
            .expect("projected roster player");
        assert_eq!(projected_player.attributes, expected_attributes);
        assert_eq!(
            projected_player.health.short_term_fatigue.value(),
            expected_short_term_fatigue
        );
        assert_ne!(projected.authoritative_digest, raw.authoritative_digest);

        let live =
            crate::live_game::load_competition_save(&store).expect("projected live-game authority");
        let scheduled = season
            .schedule
            .games
            .iter()
            .find(|game| {
                game.home_program_id.as_str() == program_id
                    || game.away_program_id.as_str() == program_id
            })
            .expect("controlled scheduled game");
        let input = crate::live_game::build_authoritative_game_input(&live, scheduled)
            .expect("live-game input");
        let live_player = input
            .home
            .players
            .iter()
            .chain(input.away.players.iter())
            .find(|player| player.id.as_str() == player_id)
            .expect("projected player in live game");
        assert_eq!(live_player.attributes, expected_attributes);
        assert_eq!(
            live_player.initial_fatigue.value(),
            expected_short_term_fatigue
        );

        drop(store);
        let relaunched = SaveStore::open(&path).expect("relaunch save");
        let relaunched_live = crate::live_game::load_competition_save(&relaunched)
            .expect("relaunch projected live-game authority");
        assert_eq!(
            relaunched_live
                .basketball
                .players
                .iter()
                .find(|player| player.id.as_str() == player_id)
                .expect("relaunch player")
                .attributes,
            expected_attributes
        );
    }

    #[test]
    fn copied_replay_cannot_cross_save_boundary() {
        let source_root = tempfile::tempdir().expect("source directory");
        let target_root = tempfile::tempdir().expect("target directory");
        let (source_path, source_program, source_checkpoint, _) =
            create_authoritative_save_with_seed(&source_root, 11_111);
        let (target_path, _, _, _) = create_authoritative_save_with_seed(&target_root, 22_222);
        let source_initialize = json!({
            "kind": "initialize-development",
            "contractVersion": 1,
            "request": {
                "contractVersion": 1,
                "requestId": "copied-development-init",
                "programId": source_program,
                "expectedCheckpointDigest": source_checkpoint,
                "checkpointAction": "continue"
            }
        });
        run(source_initialize.clone(), &source_path);

        let target_connection = Connection::open(&target_path).expect("target database");
        target_connection
            .execute(
                "ATTACH DATABASE ?1 AS source_save",
                [source_path.to_string_lossy()],
            )
            .expect("attach source save");
        target_connection
            .execute_batch(
                "INSERT INTO orchestration_journal (
                    sequence, request_id, world_revision, season_revision,
                    previous_checkpoint_digest, checkpoint_digest, payload_hash, payload_json,
                    created_at
                 )
                 SELECT sequence, request_id, world_revision, season_revision,
                    previous_checkpoint_digest, checkpoint_digest, payload_hash, payload_json,
                    created_at
                 FROM source_save.orchestration_journal
                 WHERE request_id = 'copied-development-init';
                 INSERT INTO development_journal (
                    revision, program_id, program_revision, request_id, operation, request_hash,
                    previous_state_digest, state_digest, payload_hash, payload_json,
                    orchestration_sequence, orchestration_digest, source_world_revision,
                    source_season_revision, source_basketball_revision, created_at
                 )
                 SELECT revision, program_id, program_revision, request_id, operation, request_hash,
                    previous_state_digest, state_digest, payload_hash, payload_json,
                    orchestration_sequence, orchestration_digest, source_world_revision,
                    source_season_revision, source_basketball_revision, created_at
                 FROM source_save.development_journal
                 WHERE request_id = 'copied-development-init';",
            )
            .expect("copy replay rows only");
        target_connection
            .execute_batch("DETACH DATABASE source_save;")
            .expect("detach source");
        drop(target_connection);

        let copied: DevelopmentCommand =
            serde_json::from_value(source_initialize).expect("copied source command");
        assert!(matches!(
            execute(copied, &target_path),
            Err(DevelopmentBoundaryError::Native)
        ));
    }

    #[test]
    fn backup_audit_rejects_development_program_journal_and_projection_tampering() {
        let root = tempfile::tempdir().expect("audit directory");
        let (path, program_id, checkpoint_digest, _) =
            create_authoritative_save_with_seed(&root, 33_333);
        let initialized = run(
            json!({
                "kind": "initialize-development",
                "contractVersion": 1,
                "request": {
                    "contractVersion": 1,
                    "requestId": "audit-development-init",
                    "programId": program_id,
                    "expectedCheckpointDigest": checkpoint_digest,
                    "checkpointAction": "continue"
                }
            }),
            &path,
        );
        let player_id = initialized["development"]["players"][0]["playerId"]
            .as_str()
            .expect("player")
            .to_owned();
        let plan = json!({
            "kind": "set-training-plan",
            "contractVersion": 1,
            "request": {
                "base": {
                    "contractVersion": 1,
                    "requestId": "audit-plan",
                    "expectedRevision": initialized["development"]["revision"],
                    "expectedDigest": initialized["development"]["digest"],
                    "expectedCheckpointDigest": initialized["development"]["checkpointDigest"],
                    "checkpointAction": "continue"
                },
                "playerId": player_id,
                "plan": {
                    "skillFocus": "passing",
                    "tendencyFocus": "morePassing",
                    "intensity": 600,
                    "conditioningEmphasis": 500,
                    "recoveryEmphasis": 500
                }
            }
        });
        let planned = run(plan, &path);
        let reopened = run(
            json!({
                "kind": "load-development",
                "contractVersion": 1,
                "request": {
                    "contractVersion": 1,
                    "requestId": "audit-restart-load"
                }
            }),
            &path,
        );
        assert_eq!(
            reopened["development"]["digest"],
            planned["development"]["digest"]
        );
        verify_backup_digest(&path).expect("intact development backup audit");

        let program_tamper = root.path().join("program-tamper.sqlite");
        std::fs::copy(&path, &program_tamper).expect("copy program tamper");
        let connection = Connection::open(&program_tamper).expect("program tamper database");
        let (program_key, program_payload): (String, String) = connection
            .query_row(
                "SELECT program_id, payload_json FROM development_program_state
                 WHERE program_id = (SELECT user_program_id FROM development_state)",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("program payload");
        let mut program_value: Value =
            serde_json::from_str(&program_payload).expect("program json");
        let first_player = program_value["players"]
            .as_object_mut()
            .expect("players")
            .values_mut()
            .next()
            .expect("player record");
        first_player["firstName"] = json!("Tampered");
        let program_payload = serde_json::to_string(&program_value).expect("tampered program");
        let program_payload_hash = development_test_payload_hash(&program_payload);
        connection
            .execute(
                "UPDATE development_program_state
                 SET payload_json = ?1, payload_hash = ?2 WHERE program_id = ?3",
                rusqlite::params![program_payload, program_payload_hash, program_key],
            )
            .expect("tamper program with matching storage hash");
        drop(connection);
        assert!(verify_backup_digest(&program_tamper).is_err());

        let journal_tamper = root.path().join("journal-tamper.sqlite");
        std::fs::copy(&path, &journal_tamper).expect("copy journal tamper");
        let connection = Connection::open(&journal_tamper).expect("journal tamper database");
        let journal_payload: String = connection
            .query_row(
                "SELECT payload_json FROM development_journal WHERE request_id = 'audit-plan'",
                [],
                |row| row.get(0),
            )
            .expect("journal payload");
        let mut journal_value: Value =
            serde_json::from_str(&journal_payload).expect("journal envelope");
        journal_value["codecVersion"] = json!("unknown-codec");
        let journal_payload = serde_json::to_string(&journal_value).expect("tampered journal");
        let journal_payload_hash = development_test_payload_hash(&journal_payload);
        connection
            .execute(
                "UPDATE development_journal
                 SET payload_json = ?1, payload_hash = ?2 WHERE request_id = 'audit-plan'",
                rusqlite::params![journal_payload, journal_payload_hash],
            )
            .expect("tamper journal with matching storage hash");
        drop(connection);
        assert!(verify_backup_digest(&journal_tamper).is_err());

        let journal_source_tamper = root.path().join("journal-source-tamper.sqlite");
        std::fs::copy(&path, &journal_source_tamper).expect("copy journal source tamper");
        let connection =
            Connection::open(&journal_source_tamper).expect("journal source tamper database");
        connection
            .execute(
                "UPDATE development_journal
                 SET source_basketball_revision = source_basketball_revision + 1
                 WHERE request_id = 'audit-plan'",
                [],
            )
            .expect("tamper journal source revision");
        drop(connection);
        assert!(verify_backup_digest(&journal_source_tamper).is_err());

        let projection_tamper = root.path().join("projection-tamper.sqlite");
        std::fs::copy(&path, &projection_tamper).expect("copy projection tamper");
        let connection = Connection::open(&projection_tamper).expect("projection tamper database");
        let projection_payload: String = connection
            .query_row(
                "SELECT payload_json FROM orchestration_journal
                 WHERE request_id = 'audit-plan'",
                [],
                |row| row.get(0),
            )
            .expect("projection payload");
        let mut projection_value: Value =
            serde_json::from_str(&projection_payload).expect("projection json");
        projection_value["operation"] = json!("run-people-checkpoint");
        let projection_payload =
            serde_json::to_string(&projection_value).expect("tampered projection");
        let projection_payload_hash = blake3::hash(projection_payload.as_bytes())
            .to_hex()
            .to_string();
        connection
            .execute(
                "UPDATE orchestration_journal
                 SET payload_json = ?1, payload_hash = ?2 WHERE request_id = 'audit-plan'",
                rusqlite::params![projection_payload, projection_payload_hash],
            )
            .expect("tamper projection with matching storage hash");
        drop(connection);
        assert!(verify_backup_digest(&projection_tamper).is_err());
    }

    fn verify_backup_digest(path: &Path) -> Result<String, String> {
        let connection = Connection::open(path).map_err(|error| error.to_string())?;
        let verifier = SaveBackupVerifier;
        let metadata = verifier.verify_metadata(&connection)?;
        verifier.verify_authoritative_digest(&connection, &metadata)
    }

    fn development_test_payload_hash(payload: &str) -> String {
        let mut hasher = blake3::Hasher::new();
        hasher.update(b"cbb-dynasty/development-payload/v2");
        hasher.update(payload.as_bytes());
        hasher.finalize().to_hex().to_string()
    }

    fn contains_object_key(value: &Value, key: &str) -> bool {
        match value {
            Value::Object(object) => {
                object.contains_key(key)
                    || object
                        .values()
                        .any(|nested| contains_object_key(nested, key))
            }
            Value::Array(array) => array.iter().any(|nested| contains_object_key(nested, key)),
            _ => false,
        }
    }

    fn sqlite_file_sizes(path: &Path) -> SqliteFileSizes {
        let file_size = |suffix: &str| {
            std::fs::metadata(format!("{}{suffix}", path.display()))
                .map(|metadata| metadata.len())
                .unwrap_or(0)
        };
        SqliteFileSizes {
            main: file_size(""),
            wal: file_size("-wal"),
            shm: file_size("-shm"),
        }
    }
}
