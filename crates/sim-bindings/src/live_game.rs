use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use crate::Result as BoundaryResult;
#[cfg(not(target_os = "android"))]
use napi::{Env, Task, bindgen_prelude::AsyncTask};
#[cfg(not(target_os = "android"))]
use napi_derive::napi;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sim_careers::project_player_careers_onto_basketball;
use sim_core::{LiveGameError, LiveGameSession, build_postgame_analytics};
use sim_development::project_development_program_onto_basketball;
use sim_models::{
    Coach, CoachId, DefensiveSystem, DetailedGameInput, GameCheckpoint, GameCommand,
    GameCommandKind, GameEvent, GameEventKind, GameExperienceMode, GamePlayerInput, GameStrategy,
    GameTeamInput, LiveGameSessionSnapshot, LiveGameSessionStatus, OffensiveSystem, PacePreference,
    Player, PlayerId, ProgramId, ProgramIdentity, ProgramRoster, RotationPlan, Scale100,
    ScheduledGame, SeasonSnapshot, ShotZone,
};
use sim_orchestrator::{
    PersistedSeasonBoundary, advance_persisted_season_boundary_preserving_supplemental,
    attach_persisted_development_boundary, attach_persisted_economy_boundary,
    refresh_persisted_careers_boundary, refresh_persisted_programs_boundary,
    refresh_persisted_recruiting_boundary,
};
use sim_storage::DatabaseLease;
use sim_world::{
    AuthoritativeSaveSnapshot, DetailedGameRecord, GamePlanRecord, GamePlanSelection,
    GamePlanStrategySource, LIVE_SESSION_CHECKPOINT_SCHEMA_VERSION, LiveSessionCheckpointRecord,
    OrchestrationCheckpointRecord, PersistenceError, SaveStore, create_authoritative_save_snapshot,
    repair_rotation,
};

use crate::postseason_progress::{
    PostseasonProgressError, attach_controlled_result, progress_from_record, progress_to_record,
};
use crate::{boundary_error, validate_database_path, validate_json_size};

const CONTRACT_VERSION: u16 = 1;
const MAX_REQUEST_ID_BYTES: usize = 128;
const SESSION_IDLE_TIMEOUT: Duration = Duration::from_secs(30 * 60);
const FINISH_ADVANCE_LIMIT: usize = 2_000;
const LIVE_SESSION_PAYLOAD_VERSION: u16 = 1;

#[cfg(not(target_os = "android"))]
#[napi(js_name = "executeLiveGameCommand")]
pub fn execute_live_game_command(
    input_json: String,
    database_path: String,
) -> AsyncTask<ExecuteLiveGameTask> {
    AsyncTask::new(ExecuteLiveGameTask {
        input_json,
        database_path,
    })
}

#[cfg(not(target_os = "android"))]
pub struct ExecuteLiveGameTask {
    input_json: String,
    database_path: String,
}

#[cfg(not(target_os = "android"))]
impl Task for ExecuteLiveGameTask {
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
    let command = serde_json::from_str::<LiveBoundaryCommand>(input_json)
        .map_err(|error| boundary_error("Invalid live game command", error))?;
    let response = match execute(command, Path::new(database_path)) {
        Ok(result) => NativeOutcome::success(result),
        Err(error) => NativeOutcome::failure(error.code()),
    };
    let output = serde_json::to_string(&response)
        .map_err(|error| boundary_error("Could not encode live game result", error))?;
    validate_json_size(&output)?;
    Ok(output)
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
enum LiveBoundaryCommand {
    LoadGamePlan {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: LoadGamePlanRequest,
    },
    SaveGamePlan {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: SaveGamePlanRequest,
    },
    StartLiveGameSession {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: StartRequest,
    },
    ResumeLiveGameSession {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: ResumeRequest,
    },
    AdvanceLiveGameSession {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: AdvanceRequest,
    },
    ApplyLiveGameCommand {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: ApplyCommandRequest,
    },
    CloseLiveGameSession {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: CloseRequest,
    },
    FinishLiveGameSession {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: FinishRequest,
    },
    GetGameAnalytics {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: AnalyticsRequest,
    },
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct LoadGamePlanRequest {
    contract_version: u16,
    request_id: String,
    program_id: ProgramId,
    game_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SaveGamePlanRequest {
    contract_version: u16,
    request_id: String,
    program_id: ProgramId,
    season_id: String,
    expected_revision: u64,
    game_id: Option<String>,
    #[serde(default)]
    operation: SaveGamePlanOperation,
    disposition: Option<SaveGamePlanDisposition>,
    strategy: Option<GameStrategy>,
}

#[derive(Debug, Clone, Copy, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
enum SaveGamePlanOperation {
    #[default]
    Save,
    Clear,
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
enum SaveGamePlanDisposition {
    Apply,
    Cancel,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct StartRequest {
    contract_version: u16,
    request_id: String,
    program_id: ProgramId,
    game_id: String,
    mode: GameExperienceMode,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ResumeRequest {
    contract_version: u16,
    request_id: String,
    session_id: String,
    expected_snapshot_digest: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AdvanceRequest {
    contract_version: u16,
    request_id: String,
    session_id: String,
    expected_snapshot_digest: String,
    checkpoint_batches: u16,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ApplyCommandRequest {
    contract_version: u16,
    request_id: String,
    session_id: String,
    expected_snapshot_digest: String,
    command_id: String,
    command: TacticalCommandRequest,
}

#[derive(Debug, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum TacticalCommandRequest {
    Substitute {
        player_out_id: PlayerId,
        player_in_id: PlayerId,
    },
    SetTempo {
        pace: PacePreference,
    },
    SetOffensiveSystem {
        offense: OffensiveSystem,
    },
    SetOffensiveFocus {
        three_point_emphasis: u8,
        rim_pressure: u8,
    },
    SetDefensiveCoverage {
        defense: DefensiveSystem,
    },
    SetDefensivePressure {
        pressure: u8,
    },
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
enum CloseDisposition {
    Cancel,
    Close,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CloseRequest {
    contract_version: u16,
    request_id: String,
    session_id: String,
    expected_snapshot_digest: Option<String>,
    disposition: CloseDisposition,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct FinishRequest {
    contract_version: u16,
    request_id: String,
    session_id: String,
    expected_snapshot_digest: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AnalyticsRequest {
    contract_version: u16,
    request_id: String,
    game_id: String,
    season_id: Option<String>,
    play_by_play_offset: usize,
    play_by_play_limit: usize,
}

#[derive(Debug, Serialize)]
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

#[derive(Debug)]
pub(crate) enum BoundaryError {
    NotFound,
    Conflict,
    Validation,
    Native,
}

impl BoundaryError {
    const fn code(&self) -> &'static str {
        match self {
            Self::NotFound => "not-found",
            Self::Conflict => "conflict",
            Self::Validation => "validation-failed",
            Self::Native => "native-failure",
        }
    }
}

impl From<PersistenceError> for BoundaryError {
    fn from(error: PersistenceError) -> Self {
        match error {
            PersistenceError::WorldNotFound
            | PersistenceError::BasketballNotFound
            | PersistenceError::SeasonNotFound
            | PersistenceError::RotationProgramNotFound(_) => Self::NotFound,
            PersistenceError::WorldAlreadyExists
            | PersistenceError::BasketballRevisionConflict
            | PersistenceError::WorldRevisionConflict
            | PersistenceError::SeasonRevisionConflict
            | PersistenceError::GamePlanRevisionConflict
            | PersistenceError::GamePlanRequestConflict
            | PersistenceError::PostseasonProgressRevisionConflict
            | PersistenceError::PostseasonProgressRequestConflict
            | PersistenceError::PostseasonProgressCancelled
            | PersistenceError::FinalizedGameConflict(_)
            | PersistenceError::DetailedGameConflict(_)
            | PersistenceError::LiveSessionCheckpointConflict => Self::Conflict,
            PersistenceError::InvalidDetailedGame(_)
            | PersistenceError::DetailedGameDigestMismatch(_)
            | PersistenceError::AnalyticsDigestMismatch(_)
            | PersistenceError::DetailedGameProgramMismatch(_)
            | PersistenceError::InvalidBasketballState(_)
            | PersistenceError::InvalidSeasonState(_)
            | PersistenceError::PostseasonProgressDigestMismatch
            | PersistenceError::InvalidPostseasonProgress(_)
            | PersistenceError::InvalidGamePlanAuthority
            | PersistenceError::LiveSessionCheckpointDigestMismatch
            | PersistenceError::InvalidLiveSessionCheckpoint(_) => Self::Validation,
            _ => Self::Native,
        }
    }
}

impl From<LiveGameError> for BoundaryError {
    fn from(error: LiveGameError) -> Self {
        match error {
            LiveGameError::Cancelled | LiveGameError::Complete | LiveGameError::HistoryChanged => {
                Self::Conflict
            }
            LiveGameError::CommandsNotAllowed
            | LiveGameError::NoActiveCheckpoint
            | LiveGameError::InvalidChunkSize
            | LiveGameError::InvalidCheckpoint(_)
            | LiveGameError::Simulation(_) => Self::Validation,
            LiveGameError::Serialization(_) => Self::Native,
        }
    }
}

impl From<PostseasonProgressError> for BoundaryError {
    fn from(error: PostseasonProgressError) -> Self {
        match error {
            PostseasonProgressError::Validation => Self::Validation,
            PostseasonProgressError::Native => Self::Native,
            PostseasonProgressError::Serialization(error) => {
                let _ = error;
                Self::Validation
            }
            PostseasonProgressError::Persistence(error) => Self::from(error),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
struct RegistryKey {
    database_path: PathBuf,
    session_id: String,
}

struct SessionRecord {
    venue_type: sim_models::VenueType,
    _lease: DatabaseLease,
    session: LiveGameSession,
    input: DetailedGameInput,
    game: LiveGameIdentity,
    controlled_program_id: ProgramId,
    players: BTreeMap<PlayerId, PlayerMetadata>,
    authority: SessionGameAuthority,
    command_ids: HashSet<String>,
    checkpoint_payload_digest: Option<String>,
    persisted: Option<DetailedGameRecord>,
    last_touched: Instant,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum SessionGameAuthority {
    RegularSeason {
        expected_season_revision: u64,
    },
    Postseason {
        expected_progress_revision: u64,
        expected_progress_digest: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PersistedLiveSessionCheckpoint {
    payload_version: u16,
    input: DetailedGameInput,
    game: LiveGameIdentity,
    controlled_program_id: ProgramId,
    players: BTreeMap<PlayerId, PlayerMetadata>,
    authority: SessionGameAuthority,
    command_ids: Vec<String>,
    snapshot: LiveGameSessionSnapshot,
}

static SESSIONS: OnceLock<Mutex<HashMap<RegistryKey, SessionRecord>>> = OnceLock::new();

fn registry() -> &'static Mutex<HashMap<RegistryKey, SessionRecord>> {
    SESSIONS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn execute(command: LiveBoundaryCommand, database_path: &Path) -> Result<Value, BoundaryError> {
    match command {
        LiveBoundaryCommand::LoadGamePlan {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            if let Some(game_id) = &request.game_id {
                validate_boundary_id(game_id, 128)?;
            }
            load_game_plan(database_path, request)
        }
        LiveBoundaryCommand::SaveGamePlan {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            validate_boundary_id(&request.season_id, 64)?;
            if let Some(game_id) = &request.game_id {
                validate_boundary_id(game_id, 128)?;
            }
            save_game_plan(database_path, request)
        }
        LiveBoundaryCommand::StartLiveGameSession {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            validate_boundary_id(&request.game_id, 128)?;
            start_session(database_path, request)
        }
        LiveBoundaryCommand::ResumeLiveGameSession {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            validate_boundary_id(&request.session_id, 128)?;
            if !valid_digest(&request.expected_snapshot_digest) {
                return Err(BoundaryError::Validation);
            }
            resume_session(database_path, request)
        }
        LiveBoundaryCommand::AdvanceLiveGameSession {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            if !(1..=16).contains(&request.checkpoint_batches)
                || !valid_digest(&request.expected_snapshot_digest)
            {
                return Err(BoundaryError::Validation);
            }
            advance_session(database_path, request)
        }
        LiveBoundaryCommand::ApplyLiveGameCommand {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            validate_boundary_id(&request.command_id, 64)?;
            if !valid_digest(&request.expected_snapshot_digest) {
                return Err(BoundaryError::Validation);
            }
            apply_command(database_path, request)
        }
        LiveBoundaryCommand::CloseLiveGameSession {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            if request
                .expected_snapshot_digest
                .as_ref()
                .is_some_and(|digest| !valid_digest(digest))
            {
                return Err(BoundaryError::Validation);
            }
            close_session(database_path, request)
        }
        LiveBoundaryCommand::FinishLiveGameSession {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            if !valid_digest(&request.expected_snapshot_digest) {
                return Err(BoundaryError::Validation);
            }
            finish_session(database_path, request)
        }
        LiveBoundaryCommand::GetGameAnalytics {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            validate_boundary_id(&request.game_id, 128)?;
            if let Some(season_id) = &request.season_id {
                validate_boundary_id(season_id, 64)?;
            }
            if request.play_by_play_limit == 0 || request.play_by_play_limit > 100 {
                return Err(BoundaryError::Validation);
            }
            get_analytics(database_path, request)
        }
    }
}

#[cfg(test)]
pub(crate) fn execute_test_command(
    kind: &str,
    request: Value,
    database_path: &Path,
) -> Result<Value, &'static str> {
    let command = serde_json::from_value(json!({
        "kind": kind,
        "contractVersion": CONTRACT_VERSION,
        "request": request,
    }))
    .map_err(|_| "validation-failed")?;
    execute(command, database_path).map_err(|error| error.code())
}

fn load_game_plan(
    database_path: &Path,
    request: LoadGamePlanRequest,
) -> Result<Value, BoundaryError> {
    let store = SaveStore::open(database_path)?;
    let save = load_competition_save(&store)?;
    let season = store
        .load_season_snapshot()?
        .ok_or(BoundaryError::NotFound)?;
    let game_plan = if let Some(game_id) = request.game_id.as_deref() {
        let selected = store.load_controlled_game_plan_for_game(
            season.season_id.as_str(),
            request.program_id.as_str(),
            game_id,
        )?;
        build_scoped_game_plan_view(
            &save,
            &season,
            &request.program_id,
            game_id,
            Some(&selected),
        )?
    } else {
        let stored = store
            .load_controlled_game_plan(season.season_id.as_str(), request.program_id.as_str())?;
        build_game_plan_view(&save, &season, &request.program_id, stored.as_ref())?
    };
    Ok(json!({
        "contractVersion": CONTRACT_VERSION,
        "requestId": request.request_id,
        "gamePlan": game_plan
    }))
}

fn save_game_plan(
    database_path: &Path,
    request: SaveGamePlanRequest,
) -> Result<Value, BoundaryError> {
    let mut store = SaveStore::open(database_path)?;
    let save = load_competition_save(&store)?;
    let season = store
        .load_season_snapshot()?
        .ok_or(BoundaryError::NotFound)?;
    if request.season_id != season.season_id.as_str() {
        return Err(BoundaryError::Validation);
    }
    match request.operation {
        SaveGamePlanOperation::Save => {
            if request.strategy.is_none() || request.disposition.is_some() {
                return Err(BoundaryError::Validation);
            }
        }
        SaveGamePlanOperation::Clear => {
            if request.game_id.is_none()
                || request.strategy.is_some()
                || request.disposition.is_none()
            {
                return Err(BoundaryError::Validation);
            }
        }
    }
    let game_plan = if let Some(game_id) = request.game_id.as_deref() {
        let selection = match request.operation {
            SaveGamePlanOperation::Save => {
                let strategy = request.strategy.as_ref().ok_or(BoundaryError::Validation)?;
                let persisted = store.persist_controlled_game_plan_for_game(
                    &request.season_id,
                    request.program_id.as_str(),
                    game_id,
                    request.expected_revision,
                    &request.request_id,
                    strategy,
                )?;
                GamePlanSelection {
                    season_id: request.season_id.clone(),
                    program_id: request.program_id.to_string(),
                    game_id: Some(game_id.to_owned()),
                    revision: persisted.record.revision,
                    persisted: true,
                    strategy_source: GamePlanStrategySource::GameOverride,
                    strategy: Some(persisted.record.strategy),
                }
            }
            SaveGamePlanOperation::Clear => {
                store
                    .clear_controlled_game_plan_for_game(
                        &request.season_id,
                        request.program_id.as_str(),
                        game_id,
                        request.expected_revision,
                        &request.request_id,
                        request.disposition == Some(SaveGamePlanDisposition::Apply),
                    )?
                    .selection
            }
        };
        build_scoped_game_plan_view(
            &save,
            &season,
            &request.program_id,
            game_id,
            Some(&selection),
        )?
    } else {
        if request.operation != SaveGamePlanOperation::Save {
            return Err(BoundaryError::Validation);
        }
        let strategy = request.strategy.as_ref().ok_or(BoundaryError::Validation)?;
        let persisted = store.persist_controlled_game_plan(
            &request.season_id,
            request.program_id.as_str(),
            request.expected_revision,
            &request.request_id,
            strategy,
        )?;
        build_game_plan_view(&save, &season, &request.program_id, Some(&persisted.record))?
    };
    Ok(json!({
        "contractVersion": CONTRACT_VERSION,
        "requestId": request.request_id,
        "gamePlan": game_plan
    }))
}

fn start_session(database_path: &Path, request: StartRequest) -> Result<Value, BoundaryError> {
    let lease =
        DatabaseLease::acquire_authorized(database_path).map_err(|_| BoundaryError::Conflict)?;
    let mut store = SaveStore::open(database_path)?;
    if let Some(checkpoint) = store.load_live_session_checkpoint()? {
        #[cfg(target_os = "android")]
        if checkpoint.game_id == request.game_id
            && checkpoint.program_id == request.program_id.as_str()
        {
            // Android can discard just the activity or the whole process.
            // A live registry entry must still match the durable checkpoint.
            let key = RegistryKey {
                database_path: database_path.to_path_buf(),
                session_id: checkpoint.session_id.clone(),
            };
            {
                let mut sessions = registry().lock().map_err(|_| BoundaryError::Native)?;
                cleanup_expired(&mut sessions);
                if let Some(record) = sessions.get_mut(&key) {
                    let snapshot = record.session.snapshot()?;
                    if snapshot.snapshot_digest != checkpoint.snapshot_digest
                        || record.checkpoint_payload_digest.as_ref()
                            != Some(&checkpoint.payload_digest)
                    {
                        return Err(BoundaryError::Conflict);
                    }
                    record.last_touched = Instant::now();
                    return Ok(
                        json!({"contractVersion":CONTRACT_VERSION,"requestId":request.request_id,
                        "session":build_session_view(record,&snapshot)?,"events":[]}),
                    );
                }
            }
            drop(store);
            drop(lease);
            return resume_session(
                database_path,
                ResumeRequest {
                    contract_version: request.contract_version,
                    request_id: request.request_id,
                    session_id: checkpoint.session_id,
                    expected_snapshot_digest: checkpoint.snapshot_digest,
                },
            );
        }
        #[cfg(not(target_os = "android"))]
        let _ = checkpoint;
        return Err(BoundaryError::Conflict);
    }
    let save = load_competition_save(&store)?;
    let season = store
        .load_season_snapshot()?
        .ok_or(BoundaryError::NotFound)?;
    let (scheduled, authority) =
        if let Some(scheduled) = next_due_game(&season, &request.program_id).cloned() {
            (
                scheduled,
                SessionGameAuthority::RegularSeason {
                    expected_season_revision: season.revision,
                },
            )
        } else {
            let record = store
                .load_postseason_progress()?
                .ok_or(BoundaryError::NotFound)?;
            let progress = progress_from_record(&record, &save, &season)?;
            let pending = progress
                .pending_game
                .as_ref()
                .filter(|pending| pending.result.is_none())
                .ok_or(BoundaryError::Conflict)?;
            (
                pending.scheduled_game(&season.season_id),
                SessionGameAuthority::Postseason {
                    expected_progress_revision: record.revision,
                    expected_progress_digest: record.authoritative_digest,
                },
            )
        };
    if scheduled.id.as_str() != request.game_id {
        return Err(BoundaryError::Conflict);
    }
    let mut context = build_game_context(&save, &season, &scheduled, &request.program_id)?;
    if store
        .load_dynasty_control()?
        .is_some_and(|control| control.program_id == request.program_id.as_str())
    {
        let selected_strategy = if matches!(&authority, SessionGameAuthority::RegularSeason { .. })
        {
            store
                .load_controlled_game_plan_for_game(
                    season.season_id.as_str(),
                    request.program_id.as_str(),
                    scheduled.id.as_str(),
                )?
                .strategy
        } else {
            store
                .load_controlled_game_plan(season.season_id.as_str(), request.program_id.as_str())?
                .map(|record| record.strategy)
        };
        if let Some(strategy) = selected_strategy {
            apply_controlled_game_plan(&mut context.input, &request.program_id, strategy)?;
        }
    }
    let mut session = LiveGameSession::create(context.input.clone(), request.mode)?;
    let events: Vec<Value> = if request.mode == GameExperienceMode::Instant {
        let _ = session.advance(1)?;
        Vec::new()
    } else {
        Vec::new()
    };
    let snapshot = session.snapshot()?;
    let key = RegistryKey {
        database_path: database_path.to_path_buf(),
        session_id: snapshot.session_id.clone(),
    };
    let mut sessions = registry().lock().map_err(|_| BoundaryError::Native)?;
    cleanup_expired(&mut sessions);
    if sessions.contains_key(&key) {
        return Err(BoundaryError::Conflict);
    }
    let mut record = SessionRecord {
        venue_type: scheduled.venue_type,
        _lease: lease,
        session,
        input: context.input,
        game: context.game,
        controlled_program_id: request.program_id,
        players: context.players,
        authority,
        command_ids: HashSet::new(),
        checkpoint_payload_digest: None,
        persisted: None,
        last_touched: Instant::now(),
    };
    if request.mode != GameExperienceMode::Instant {
        let checkpoint = build_persisted_live_session_checkpoint(&record, &snapshot, None)?;
        store.replace_live_session_checkpoint(None, &checkpoint)?;
        record.checkpoint_payload_digest = Some(checkpoint.payload_digest);
    }
    let session_view = build_session_view(&record, &snapshot)?;
    sessions.insert(key, record);
    Ok(json!({
        "contractVersion": CONTRACT_VERSION,
        "requestId": request.request_id,
        "session": session_view,
        "events": events
    }))
}

fn build_persisted_live_session_checkpoint(
    record: &SessionRecord,
    snapshot: &LiveGameSessionSnapshot,
    additional_command_id: Option<&str>,
) -> Result<LiveSessionCheckpointRecord, BoundaryError> {
    if snapshot.mode == GameExperienceMode::Instant
        || matches!(
            snapshot.status,
            LiveGameSessionStatus::Complete | LiveGameSessionStatus::Cancelled
        )
    {
        return Err(BoundaryError::Validation);
    }
    let mut command_ids = record.command_ids.iter().cloned().collect::<Vec<_>>();
    if let Some(command_id) = additional_command_id {
        command_ids.push(command_id.to_owned());
    }
    command_ids.sort();
    let payload = PersistedLiveSessionCheckpoint {
        payload_version: LIVE_SESSION_PAYLOAD_VERSION,
        input: record.input.clone(),
        game: record.game.clone(),
        controlled_program_id: record.controlled_program_id.clone(),
        players: record.players.clone(),
        authority: record.authority.clone(),
        command_ids,
        snapshot: snapshot.clone(),
    };
    let payload_json = serde_json::to_string(&payload).map_err(|_| BoundaryError::Native)?;
    let (authority_kind, authority_revision, authority_digest) = match &record.authority {
        SessionGameAuthority::RegularSeason {
            expected_season_revision,
        } => ("regularSeason", *expected_season_revision, None),
        SessionGameAuthority::Postseason {
            expected_progress_revision,
            expected_progress_digest,
        } => (
            "postseason",
            *expected_progress_revision,
            Some(expected_progress_digest.clone()),
        ),
    };
    let mut checkpoint = LiveSessionCheckpointRecord {
        checkpoint_schema_version: LIVE_SESSION_CHECKPOINT_SCHEMA_VERSION,
        session_version: snapshot.session_version.clone(),
        session_id: snapshot.session_id.clone(),
        game_id: record.game.game_id.clone(),
        program_id: record.controlled_program_id.to_string(),
        mode: match snapshot.mode {
            GameExperienceMode::Watch => "watch",
            GameExperienceMode::LiveCoach => "liveCoach",
            GameExperienceMode::Instant => return Err(BoundaryError::Validation),
        }
        .to_owned(),
        snapshot_digest: snapshot.snapshot_digest.clone(),
        authority_kind: authority_kind.to_owned(),
        authority_revision,
        authority_digest,
        payload_digest: String::new(),
        payload_json,
    };
    checkpoint.payload_digest = checkpoint.computed_payload_digest()?;
    Ok(checkpoint)
}

fn resume_session(database_path: &Path, request: ResumeRequest) -> Result<Value, BoundaryError> {
    let lease =
        DatabaseLease::acquire_authorized(database_path).map_err(|_| BoundaryError::Conflict)?;
    let mut store = SaveStore::open(database_path)?;
    let checkpoint = store
        .load_live_session_checkpoint()?
        .ok_or(BoundaryError::NotFound)?;
    if checkpoint.session_id != request.session_id
        || checkpoint.snapshot_digest != request.expected_snapshot_digest
    {
        return Err(BoundaryError::Conflict);
    }
    let payload: PersistedLiveSessionCheckpoint =
        serde_json::from_str(&checkpoint.payload_json).map_err(|_| BoundaryError::Validation)?;
    validate_persisted_live_session_checkpoint(&checkpoint, &payload)?;

    if store.load_detailed_game(&checkpoint.game_id)?.is_some()
        || store
            .load_detailed_game_for_season(&payload.game.season_id, &checkpoint.game_id)?
            .is_some()
    {
        // A valid checkpoint left behind after finalization can never be used
        // to finalize the same game twice. Removing it also lets the next due
        // game start without weakening the finalized-game authority.
        store.delete_live_session_checkpoint(
            &checkpoint.session_id,
            &checkpoint.snapshot_digest,
            &checkpoint.payload_digest,
        )?;
        return Err(BoundaryError::Conflict);
    }

    let save = load_competition_save(&store)?;
    let season = store
        .load_season_snapshot()?
        .ok_or(BoundaryError::NotFound)?;
    if payload.game.season_id != season.season_id.as_str() {
        return Err(BoundaryError::Conflict);
    }
    let scheduled = match &payload.authority {
        SessionGameAuthority::RegularSeason {
            expected_season_revision,
        } => {
            if season.revision != *expected_season_revision {
                return Err(BoundaryError::Conflict);
            }
            next_due_game(&season, &payload.controlled_program_id)
                .filter(|game| game.id.as_str() == checkpoint.game_id)
                .cloned()
                .ok_or(BoundaryError::Conflict)?
        }
        SessionGameAuthority::Postseason {
            expected_progress_revision,
            expected_progress_digest,
        } => {
            let record = store
                .load_postseason_progress()?
                .ok_or(BoundaryError::NotFound)?;
            if record.revision != *expected_progress_revision
                || record.authoritative_digest != *expected_progress_digest
            {
                return Err(BoundaryError::Conflict);
            }
            let progress = progress_from_record(&record, &save, &season)?;
            progress
                .pending_game
                .as_ref()
                .filter(|pending| {
                    pending.result.is_none()
                        && pending.source_game_id.as_str() == checkpoint.game_id
                })
                .map(|pending| pending.scheduled_game(&season.season_id))
                .ok_or(BoundaryError::Conflict)?
        }
    };
    let mut context =
        build_game_context(&save, &season, &scheduled, &payload.controlled_program_id)?;
    if store
        .load_dynasty_control()?
        .is_some_and(|control| control.program_id == payload.controlled_program_id.as_str())
    {
        let selected_strategy = if matches!(
            &payload.authority,
            SessionGameAuthority::RegularSeason { .. }
        ) {
            store
                .load_controlled_game_plan_for_game(
                    season.season_id.as_str(),
                    payload.controlled_program_id.as_str(),
                    scheduled.id.as_str(),
                )?
                .strategy
        } else {
            store
                .load_controlled_game_plan(
                    season.season_id.as_str(),
                    payload.controlled_program_id.as_str(),
                )?
                .map(|record| record.strategy)
        };
        if let Some(strategy) = selected_strategy {
            apply_controlled_game_plan(
                &mut context.input,
                &payload.controlled_program_id,
                strategy,
            )?;
        }
    }
    // Checkpoints written before coaching plans used the five largest minute
    // allocations and the legacy fatigue engine. Reconstruct that input from
    // the authoritative roster instead of trusting the checkpoint's starters.
    for (current, saved) in [
        (&mut context.input.home, &payload.input.home),
        (&mut context.input.away, &payload.input.away),
    ] {
        if saved.rotation.is_none()
            && current
                .rotation
                .as_ref()
                .is_some_and(|r| r.coaching.is_none())
        {
            let mut assignments = current
                .rotation
                .take()
                .ok_or(BoundaryError::Conflict)?
                .assignments;
            assignments.sort_by_key(|a| (std::cmp::Reverse(a.total_minutes), a.player_id.clone()));
            for (slot, a) in current.starters.iter_mut().zip(assignments) {
                *slot = a.player_id;
            }
        }
    }
    if context.input != payload.input
        || context.game != payload.game
        || context.players != payload.players
    {
        return Err(BoundaryError::Conflict);
    }

    let session = LiveGameSession::restore(payload.input.clone(), payload.snapshot.clone())?;
    let key = RegistryKey {
        database_path: database_path.to_path_buf(),
        session_id: checkpoint.session_id.clone(),
    };
    let mut sessions = registry().lock().map_err(|_| BoundaryError::Native)?;
    cleanup_expired(&mut sessions);
    if sessions.contains_key(&key) {
        return Err(BoundaryError::Conflict);
    }
    let record = SessionRecord {
        venue_type: scheduled.venue_type,
        _lease: lease,
        session,
        input: payload.input,
        game: payload.game,
        controlled_program_id: payload.controlled_program_id,
        players: payload.players,
        authority: payload.authority,
        command_ids: payload.command_ids.into_iter().collect(),
        checkpoint_payload_digest: Some(checkpoint.payload_digest),
        persisted: None,
        last_touched: Instant::now(),
    };
    let snapshot = record.session.snapshot()?;
    let session_view = build_session_view(&record, &snapshot)?;
    // Restoration deterministically reconstructs the entire game. Rebuild
    // only the already visible window, matching the renderer's event limit.
    let end =
        usize::try_from(snapshot.revealed_event_count).map_err(|_| BoundaryError::Validation)?;
    let events = record
        .session
        .result()
        .events
        .get(end.saturating_sub(512)..end)
        .ok_or(BoundaryError::Validation)?
        .iter()
        .map(|event| build_event_view(event, &record.players))
        .collect::<Vec<_>>();
    sessions.insert(key, record);
    Ok(json!({
        "contractVersion": CONTRACT_VERSION,
        "requestId": request.request_id,
        "session": session_view,
        "events": events
    }))
}

fn validate_persisted_live_session_checkpoint(
    checkpoint: &LiveSessionCheckpointRecord,
    payload: &PersistedLiveSessionCheckpoint,
) -> Result<(), BoundaryError> {
    let mode = match payload.snapshot.mode {
        GameExperienceMode::Watch => "watch",
        GameExperienceMode::LiveCoach => "liveCoach",
        GameExperienceMode::Instant => return Err(BoundaryError::Validation),
    };
    if payload.payload_version != LIVE_SESSION_PAYLOAD_VERSION
        || payload.snapshot.status == LiveGameSessionStatus::Complete
        || payload.snapshot.status == LiveGameSessionStatus::Cancelled
        || payload.snapshot.session_id != checkpoint.session_id
        || payload.snapshot.session_version != checkpoint.session_version
        || payload.snapshot.snapshot_digest != checkpoint.snapshot_digest
        || payload.input.game_id.as_str() != checkpoint.game_id
        || payload.game.game_id != checkpoint.game_id
        || payload.controlled_program_id.as_str() != checkpoint.program_id
        || mode != checkpoint.mode
        || payload.command_ids.len() != payload.snapshot.commands.len()
    {
        return Err(BoundaryError::Validation);
    }
    let mut command_ids = HashSet::new();
    for command_id in &payload.command_ids {
        validate_boundary_id(command_id, 64)?;
        if !command_ids.insert(command_id) {
            return Err(BoundaryError::Validation);
        }
    }
    match &payload.authority {
        SessionGameAuthority::RegularSeason {
            expected_season_revision,
        } if checkpoint.authority_kind == "regularSeason"
            && checkpoint.authority_revision == *expected_season_revision
            && checkpoint.authority_digest.is_none() => {}
        SessionGameAuthority::Postseason {
            expected_progress_revision,
            expected_progress_digest,
        } if checkpoint.authority_kind == "postseason"
            && checkpoint.authority_revision == *expected_progress_revision
            && checkpoint.authority_digest.as_deref() == Some(expected_progress_digest) => {}
        _ => return Err(BoundaryError::Validation),
    }
    Ok(())
}

fn advance_session(database_path: &Path, request: AdvanceRequest) -> Result<Value, BoundaryError> {
    validate_boundary_id(&request.session_id, 128)?;
    let key = RegistryKey {
        database_path: database_path.to_path_buf(),
        session_id: request.session_id,
    };
    let mut sessions = registry().lock().map_err(|_| BoundaryError::Native)?;
    cleanup_expired(&mut sessions);
    let record = sessions.get_mut(&key).ok_or(BoundaryError::NotFound)?;
    require_snapshot(record, &request.expected_snapshot_digest)?;
    if record.persisted.is_some() {
        return Err(BoundaryError::Conflict);
    }
    let mut candidate = record.session.clone();
    let chunk = candidate.advance(request.checkpoint_batches)?;
    let events = chunk
        .events
        .iter()
        .map(|event| build_event_view(event, &record.players))
        .collect::<Vec<_>>();
    if let Some(previous_payload_digest) = record.checkpoint_payload_digest.as_deref() {
        let mut store = SaveStore::open(database_path)?;
        if chunk.session.status == LiveGameSessionStatus::Complete {
            store.delete_live_session_checkpoint(
                &chunk.session.session_id,
                &request.expected_snapshot_digest,
                previous_payload_digest,
            )?;
            record.checkpoint_payload_digest = None;
        } else {
            let checkpoint = build_persisted_live_session_checkpoint(record, &chunk.session, None)?;
            store.replace_live_session_checkpoint(
                Some((
                    &chunk.session.session_id,
                    &request.expected_snapshot_digest,
                    previous_payload_digest,
                )),
                &checkpoint,
            )?;
            record.checkpoint_payload_digest = Some(checkpoint.payload_digest);
        }
    }
    record.session = candidate;
    record.last_touched = Instant::now();
    let session_view = build_session_view(record, &chunk.session)?;
    Ok(json!({
        "contractVersion": CONTRACT_VERSION,
        "requestId": request.request_id,
        "session": session_view,
        "events": events
    }))
}

fn apply_command(
    database_path: &Path,
    request: ApplyCommandRequest,
) -> Result<Value, BoundaryError> {
    validate_boundary_id(&request.session_id, 128)?;
    let key = RegistryKey {
        database_path: database_path.to_path_buf(),
        session_id: request.session_id,
    };
    let mut sessions = registry().lock().map_err(|_| BoundaryError::Native)?;
    cleanup_expired(&mut sessions);
    let record = sessions.get_mut(&key).ok_or(BoundaryError::NotFound)?;
    require_snapshot(record, &request.expected_snapshot_digest)?;
    if record.command_ids.contains(&request.command_id) || record.persisted.is_some() {
        return Err(BoundaryError::Conflict);
    }
    let command = GameCommand {
        team_id: record.controlled_program_id.clone(),
        kind: convert_command(request.command)?,
    };
    let mut candidate = record.session.clone();
    candidate.submit_command(command)?;
    let snapshot = candidate.snapshot()?;
    let previous_payload_digest = record
        .checkpoint_payload_digest
        .as_deref()
        .ok_or(BoundaryError::Conflict)?;
    let checkpoint =
        build_persisted_live_session_checkpoint(record, &snapshot, Some(&request.command_id))?;
    let mut store = SaveStore::open(database_path)?;
    store.replace_live_session_checkpoint(
        Some((
            &snapshot.session_id,
            &request.expected_snapshot_digest,
            previous_payload_digest,
        )),
        &checkpoint,
    )?;
    record.session = candidate;
    record.command_ids.insert(request.command_id.clone());
    record.checkpoint_payload_digest = Some(checkpoint.payload_digest);
    record.last_touched = Instant::now();
    let session_view = build_session_view(record, &snapshot)?;
    Ok(json!({
        "contractVersion": CONTRACT_VERSION,
        "requestId": request.request_id,
        "commandId": request.command_id,
        "session": session_view
    }))
}

fn close_session(database_path: &Path, request: CloseRequest) -> Result<Value, BoundaryError> {
    validate_boundary_id(&request.session_id, 128)?;
    let key = RegistryKey {
        database_path: database_path.to_path_buf(),
        session_id: request.session_id.clone(),
    };
    let mut sessions = registry().lock().map_err(|_| BoundaryError::Native)?;
    cleanup_expired(&mut sessions);
    {
        let record = sessions.get_mut(&key).ok_or(BoundaryError::NotFound)?;
        if let Some(expected) = &request.expected_snapshot_digest {
            require_snapshot(record, expected)?;
        }
        match request.disposition {
            CloseDisposition::Cancel => {
                if let Some(payload_digest) = record.checkpoint_payload_digest.as_deref() {
                    let snapshot = record.session.snapshot()?;
                    let mut store = SaveStore::open(database_path)?;
                    store.delete_live_session_checkpoint(
                        &snapshot.session_id,
                        &snapshot.snapshot_digest,
                        payload_digest,
                    )?;
                    record.checkpoint_payload_digest = None;
                }
                record.session.cancel();
            }
            CloseDisposition::Close => {
                if record.persisted.is_none() {
                    return Err(BoundaryError::Conflict);
                }
            }
        }
    }
    sessions.remove(&key);
    Ok(json!({
        "contractVersion": CONTRACT_VERSION,
        "requestId": request.request_id,
        "sessionId": request.session_id,
        "closed": true,
        "wasCancelled": matches!(request.disposition, CloseDisposition::Cancel)
    }))
}

fn finish_session(database_path: &Path, request: FinishRequest) -> Result<Value, BoundaryError> {
    validate_boundary_id(&request.session_id, 128)?;
    let key = RegistryKey {
        database_path: database_path.to_path_buf(),
        session_id: request.session_id,
    };
    let mut sessions = registry().lock().map_err(|_| BoundaryError::Native)?;
    cleanup_expired(&mut sessions);
    let record = sessions.get_mut(&key).ok_or(BoundaryError::NotFound)?;
    require_snapshot(record, &request.expected_snapshot_digest)?;
    if record.persisted.is_some() {
        return Err(BoundaryError::Conflict);
    }
    let mut candidate = record.session.clone();
    let mut advances = 0;
    while candidate.status() != LiveGameSessionStatus::Complete {
        if advances >= FINISH_ADVANCE_LIMIT {
            return Err(BoundaryError::Native);
        }
        let _ = candidate.advance(16)?;
        advances += 1;
    }
    let result = candidate.result().clone();
    let analytics =
        build_postgame_analytics(&record.input, &result).map_err(|_| BoundaryError::Native)?;
    let mut store = SaveStore::open(database_path)?;
    let persisted = match &record.authority {
        SessionGameAuthority::RegularSeason {
            expected_season_revision,
        } => {
            store.repair_stale_management_source_bindings()?;
            if let Some(checkpoint) = store.load_orchestration_checkpoint()? {
                let request_id = request.request_id.clone();
                // Resolve every initialized authority from storage before the
                // season revision changes. This also repairs legacy
                // checkpoints whose supplemental domain references were
                // replaced by initialization blockers during calendar advance.
                let recruiting = store.load_recruiting_state()?;
                let economy = store.load_economy_state()?;
                let development = store
                    .load_development_authority_bundle()?
                    .map(|bundle| bundle.index);
                let programs = store.load_programs_index()?;
                let careers = store.load_careers_index()?;
                store.persist_detailed_game_with_orchestration(
                    *expected_season_revision,
                    record.input.clone(),
                    result,
                    analytics,
                    &checkpoint.checkpoint_digest,
                    |world, season, previous| {
                        let previous_boundary: PersistedSeasonBoundary =
                            serde_json::from_str(&previous.payload_json)
                                .map_err(|error| error.to_string())?;
                        let mut next = advance_persisted_season_boundary_preserving_supplemental(
                            &previous_boundary,
                            world,
                            season,
                        )
                        .map_err(|error| error.to_string())?;
                        if let Some(economy) = economy.as_ref() {
                            attach_persisted_economy_boundary(&mut next, economy)
                                .map_err(|error| error.to_string())?;
                        }
                        if let Some(development) = development.as_ref() {
                            attach_persisted_development_boundary(&mut next, development)
                                .map_err(|error| error.to_string())?;
                        }
                        if let Some(recruiting) = recruiting.as_ref() {
                            refresh_persisted_recruiting_boundary(&mut next, recruiting)
                                .map_err(|error| error.to_string())?;
                        }
                        if let Some(programs) = programs.as_ref() {
                            refresh_persisted_programs_boundary(&mut next, programs)
                                .map_err(|error| error.to_string())?;
                        }
                        if let Some(careers) = careers.as_ref() {
                            refresh_persisted_careers_boundary(&mut next, careers)
                                .map_err(|error| error.to_string())?;
                        }
                        detailed_game_orchestration_record(&request_id, &next)
                    },
                )?
            } else {
                store.persist_detailed_game(
                    *expected_season_revision,
                    record.input.clone(),
                    result,
                    analytics,
                )?
            }
        }
        SessionGameAuthority::Postseason {
            expected_progress_revision,
            expected_progress_digest,
        } => {
            let save = load_competition_save(&store)?;
            let season = store
                .load_season_snapshot()?
                .ok_or(BoundaryError::NotFound)?;
            let current = store
                .load_postseason_progress()?
                .ok_or(BoundaryError::NotFound)?;
            if current.revision != *expected_progress_revision
                || current.authoritative_digest != *expected_progress_digest
            {
                return Err(BoundaryError::Conflict);
            }
            let mut progress = progress_from_record(&current, &save, &season)?;
            attach_controlled_result(
                &mut progress,
                &result.game_id,
                result.home.points,
                result.away.points,
                result.authoritative_digest.clone(),
            )?;
            let next = progress_to_record(&progress, current.revision.saturating_add(1))?;
            let checkpoint = store
                .load_orchestration_checkpoint()?
                .ok_or(BoundaryError::NotFound)?;
            let request_hash = postseason_detailed_game_request_hash(
                &request.request_id,
                &current,
                &next,
                &result,
                &analytics,
                &checkpoint.checkpoint_digest,
            )?;
            store
                .persist_postseason_detailed_game_with_orchestration(
                    &request.request_id,
                    &request_hash,
                    current.revision,
                    &current.authoritative_digest,
                    &checkpoint.checkpoint_digest,
                    record.input.clone(),
                    result,
                    analytics,
                    next,
                    false,
                )?
                .game
        }
    };
    if let Some(payload_digest) = record.checkpoint_payload_digest.as_deref() {
        store.delete_live_session_checkpoint(
            &record.session.snapshot()?.session_id,
            &request.expected_snapshot_digest,
            payload_digest,
        )?;
        record.checkpoint_payload_digest = None;
    }
    let snapshot = candidate.snapshot()?;
    record.session = candidate;
    record.persisted = Some(persisted);
    record.last_touched = Instant::now();
    let session_view = build_session_view(record, &snapshot)?;
    let analytics_view = build_analytics_view(
        record,
        record.persisted.as_ref().ok_or(BoundaryError::Native)?,
        0,
        40,
    )?;
    Ok(json!({
        "contractVersion": CONTRACT_VERSION,
        "requestId": request.request_id,
        "session": session_view,
        "analytics": analytics_view
    }))
}

fn postseason_detailed_game_request_hash(
    request_id: &str,
    previous: &sim_world::PostseasonProgressRecord,
    next: &sim_world::PostseasonProgressRecord,
    result: &sim_models::DetailedGameResult,
    analytics: &sim_models::PostgameAnalyticsPackage,
    checkpoint_digest: &str,
) -> Result<String, BoundaryError> {
    let bytes = serde_json::to_vec(&(
        "cbb-dynasty/postseason-detailed-game-request/v1",
        request_id,
        previous.revision,
        &previous.authoritative_digest,
        next.revision,
        &next.authoritative_digest,
        &result.authoritative_digest,
        &analytics.package_digest,
        checkpoint_digest,
    ))
    .map_err(|_| BoundaryError::Native)?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

fn detailed_game_orchestration_record(
    request_id: &str,
    boundary: &PersistedSeasonBoundary,
) -> Result<OrchestrationCheckpointRecord, String> {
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
        payload_json: serde_json::to_string(boundary).map_err(|error| error.to_string())?,
    })
}

fn get_analytics(database_path: &Path, request: AnalyticsRequest) -> Result<Value, BoundaryError> {
    let _lease =
        DatabaseLease::acquire_authorized(database_path).map_err(|_| BoundaryError::Conflict)?;
    let store = SaveStore::open(database_path)?;
    let (record, save, season) = if let Some(season_id) = &request.season_id {
        let record = store
            .load_detailed_game_for_season(season_id, &request.game_id)?
            .ok_or(BoundaryError::NotFound)?;
        let context = store
            .load_game_season_context(season_id)?
            .ok_or(BoundaryError::NotFound)?;
        (record, context.save, context.season)
    } else {
        (
            store
                .load_detailed_game(&request.game_id)?
                .ok_or(BoundaryError::NotFound)?,
            store.load_authoritative_save_snapshot()?,
            store
                .load_season_snapshot()?
                .ok_or(BoundaryError::NotFound)?,
        )
    };
    let scheduled = if let Some(game) = season
        .schedule
        .games
        .iter()
        .find(|game| game.id.as_str() == request.game_id)
    {
        game.clone()
    } else if store
        .load_season_snapshot()?
        .is_some_and(|current| current.season_id != season.season_id)
    {
        let history =
            crate::dynasty::load_history_store(&store).map_err(|_| BoundaryError::Validation)?;
        let archive = history
            .archives
            .iter()
            .find(|a| a.season_id == season.season_id)
            .ok_or(BoundaryError::NotFound)?;
        let result = archive
            .game_results
            .iter()
            .find(|g| {
                g.game_id == record.input.game_id
                    && g.home_program_id == record.input.home.program_id
                    && g.away_program_id == record.input.away.program_id
            })
            .ok_or(BoundaryError::NotFound)?;
        crate::postseason_progress::archived_tournament_final(&save, &season, archive, result)?
    } else {
        let progress_record = store
            .load_postseason_progress()?
            .ok_or(BoundaryError::NotFound)?;
        let progress = progress_from_record(&progress_record, &save, &season)?;
        crate::postseason_progress::controlled_postseason_games(&progress, &save)?
            .into_iter()
            .find(|game| {
                game.id == record.input.game_id && game.status == sim_models::GameStatus::Final
            })
            .ok_or(BoundaryError::NotFound)?
    };
    let context = build_game_context(&save, &season, &scheduled, &record.input.home.program_id)?;
    let analytics_view = build_analytics_view_from_parts(
        &context.game.for_display(scheduled.venue_type),
        &context.players,
        &record,
        request.play_by_play_offset,
        request.play_by_play_limit,
    )?;
    Ok(json!({
        "contractVersion": CONTRACT_VERSION,
        "requestId": request.request_id,
        "analytics": analytics_view
    }))
}

fn require_snapshot(record: &SessionRecord, expected: &str) -> Result<(), BoundaryError> {
    let snapshot = record.session.snapshot()?;
    if snapshot.snapshot_digest != expected {
        return Err(BoundaryError::Conflict);
    }
    Ok(())
}

fn cleanup_expired(sessions: &mut HashMap<RegistryKey, SessionRecord>) {
    let now = Instant::now();
    sessions.retain(|_, record| now.duration_since(record.last_touched) < SESSION_IDLE_TIMEOUT);
}

fn validate_request(
    command_version: u16,
    request_version: u16,
    request_id: &str,
) -> Result<(), BoundaryError> {
    if command_version != CONTRACT_VERSION || request_version != CONTRACT_VERSION {
        return Err(BoundaryError::Validation);
    }
    validate_boundary_id(request_id, MAX_REQUEST_ID_BYTES)
}

fn validate_boundary_id(value: &str, max: usize) -> Result<(), BoundaryError> {
    if value.is_empty()
        || value.len() > max
        || !value.bytes().all(|byte| {
            byte.is_ascii_lowercase()
                || byte.is_ascii_digit()
                || matches!(byte, b'.' | b'_' | b':' | b'-')
        })
    {
        return Err(BoundaryError::Validation);
    }
    Ok(())
}

fn valid_digest(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn convert_command(command: TacticalCommandRequest) -> Result<GameCommandKind, BoundaryError> {
    Ok(match command {
        TacticalCommandRequest::Substitute {
            player_out_id,
            player_in_id,
        } => GameCommandKind::Substitute {
            player_out_id,
            player_in_id,
        },
        TacticalCommandRequest::SetTempo { pace } => GameCommandKind::SetTempo { pace },
        TacticalCommandRequest::SetOffensiveSystem { offense } => {
            GameCommandKind::SetOffensiveSystem { offense }
        }
        TacticalCommandRequest::SetOffensiveFocus {
            three_point_emphasis,
            rim_pressure,
        } => GameCommandKind::SetOffensiveFocus {
            three_point_emphasis: Scale100::new(three_point_emphasis)
                .map_err(|_| BoundaryError::Validation)?,
            rim_pressure: Scale100::new(rim_pressure).map_err(|_| BoundaryError::Validation)?,
        },
        TacticalCommandRequest::SetDefensiveCoverage { defense } => {
            GameCommandKind::SetDefensiveCoverage { defense }
        }
        TacticalCommandRequest::SetDefensivePressure { pressure } => {
            GameCommandKind::SetDefensivePressure {
                pressure: Scale100::new(pressure).map_err(|_| BoundaryError::Validation)?,
            }
        }
    })
}

fn next_due_game<'a>(
    season: &'a SeasonSnapshot,
    program_id: &ProgramId,
) -> Option<&'a ScheduledGame> {
    season
        .schedule
        .games
        .iter()
        .filter(|game| {
            game.status == sim_models::GameStatus::Scheduled
                && game.day <= season.current_day
                && (&game.home_program_id == program_id || &game.away_program_id == program_id)
        })
        .min_by_key(|game| (game.day, game.id.clone()))
}

pub(crate) fn load_competition_save(
    store: &SaveStore,
) -> Result<AuthoritativeSaveSnapshot, BoundaryError> {
    let mut save = store.load_authoritative_save_snapshot()?;
    if let Some(development) = store.load_development_state()? {
        let basketball =
            project_development_program_onto_basketball(&save.basketball, &development.program)
                .map_err(|_| BoundaryError::Validation)?;
        save = create_authoritative_save_snapshot(save.world.clone(), basketball)
            .map_err(|_| BoundaryError::Validation)?;
    }
    if let Some(careers_index) = store.load_careers_index()? {
        let roster = save
            .basketball
            .rosters
            .iter()
            .find(|roster| {
                roster.program_id.as_str() == careers_index.production_context.controlled_program_id
            })
            .ok_or(BoundaryError::Validation)?;
        let program_id = roster.program_id.clone();
        let player_ids = roster
            .player_ids
            .iter()
            .map(ToString::to_string)
            .collect::<Vec<_>>();
        let careers = store
            .load_careers_players(&player_ids)?
            .ok_or(BoundaryError::NotFound)?;
        let mut basketball = project_player_careers_onto_basketball(&save.basketball, &careers)
            .map_err(|_| BoundaryError::Validation)?;
        let projected_roster = basketball
            .rosters
            .iter()
            .find(|roster| roster.program_id == program_id)
            .cloned()
            .ok_or(BoundaryError::Validation)?;
        let rotation = basketball
            .rotations
            .iter()
            .find(|rotation| rotation.program_id == program_id)
            .ok_or(BoundaryError::Validation)?;
        if rotation
            .validate(&projected_roster, &basketball.players, &save.world.ruleset)
            .is_err()
        {
            let projected_rotation = repair_rotation(
                rotation,
                &projected_roster,
                &basketball.players,
                &save.world.ruleset,
            )
            .map_err(|_| BoundaryError::Validation)?;
            let rotation = basketball
                .rotations
                .iter_mut()
                .find(|rotation| rotation.program_id == program_id)
                .ok_or(BoundaryError::Validation)?;
            *rotation = projected_rotation;
        }
        save = create_authoritative_save_snapshot(save.world.clone(), basketball)
            .map_err(|_| BoundaryError::Validation)?;
    }
    Ok(save)
}

struct GameContext {
    input: DetailedGameInput,
    game: LiveGameIdentity,
    players: BTreeMap<PlayerId, PlayerMetadata>,
}

fn build_game_plan_view(
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
    program_id: &ProgramId,
    stored: Option<&GamePlanRecord>,
) -> Result<Value, BoundaryError> {
    let (revision, persisted, strategy) = if let Some(record) = stored {
        if record.season_id != season.season_id.as_str()
            || record.program_id != program_id.as_str()
            || record.revision == 0
        {
            return Err(BoundaryError::Native);
        }
        (record.revision, true, record.strategy.clone())
    } else {
        (0, false, build_team(save, program_id)?.input.strategy)
    };
    Ok(json!({
        "seasonId": season.season_id,
        "seasonYear": season.season_year,
        "programId": program_id,
        "gameId": null,
        "revision": revision,
        "persisted": persisted,
        "strategySource": if persisted { "season-default" } else { "generated-default" },
        "strategy": strategy
    }))
}

fn build_scoped_game_plan_view(
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
    program_id: &ProgramId,
    game_id: &str,
    selection: Option<&GamePlanSelection>,
) -> Result<Value, BoundaryError> {
    let (revision, persisted, strategy_source, strategy) = if let Some(selection) = selection {
        if selection.season_id != season.season_id.as_str()
            || selection.program_id != program_id.as_str()
            || selection.game_id.as_deref() != Some(game_id)
        {
            return Err(BoundaryError::Native);
        }
        (
            selection.revision,
            selection.persisted,
            selection.strategy_source,
            selection
                .strategy
                .clone()
                .unwrap_or(build_team(save, program_id)?.input.strategy),
        )
    } else {
        (
            0,
            false,
            GamePlanStrategySource::GeneratedDefault,
            build_team(save, program_id)?.input.strategy,
        )
    };
    Ok(json!({
        "seasonId": season.season_id,
        "seasonYear": season.season_year,
        "programId": program_id,
        "gameId": game_id,
        "revision": revision,
        "persisted": persisted,
        "strategySource": strategy_source,
        "strategy": strategy
    }))
}

fn apply_controlled_game_plan(
    input: &mut DetailedGameInput,
    program_id: &ProgramId,
    strategy: GameStrategy,
) -> Result<(), BoundaryError> {
    if &input.home.program_id == program_id {
        input.home.strategy = strategy;
        return Ok(());
    }
    if &input.away.program_id == program_id {
        input.away.strategy = strategy;
        return Ok(());
    }
    Err(BoundaryError::NotFound)
}

fn build_game_context(
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
    scheduled: &ScheduledGame,
    controlled_program_id: &ProgramId,
) -> Result<GameContext, BoundaryError> {
    if controlled_program_id != &scheduled.home_program_id
        && controlled_program_id != &scheduled.away_program_id
    {
        return Err(BoundaryError::NotFound);
    }
    let home = build_team(save, &scheduled.home_program_id)?;
    let away = build_team(save, &scheduled.away_program_id)?;
    let arena = save
        .world
        .universe
        .arenas
        .iter()
        .find(|arena| arena.id == scheduled.arena_id)
        .ok_or(BoundaryError::NotFound)?;
    let mut players = home.metadata;
    players.extend(away.metadata);
    Ok(GameContext {
        input: detailed_game_input(save, scheduled, home.input, away.input),
        game: LiveGameIdentity {
            game_id: scheduled.id.to_string(),
            season_id: season.season_id.to_string(),
            season_year: season.season_year,
            day: scheduled.day,
            arena_name: arena.display_name.clone(),
            home: build_program_view(save, &scheduled.home_program_id)?,
            away: build_program_view(save, &scheduled.away_program_id)?,
        },
        players,
    })
}

pub(crate) struct AuthoritativeTeamIndex<'a> {
    rosters: HashMap<&'a ProgramId, &'a ProgramRoster>,
    rotations: HashMap<&'a ProgramId, &'a RotationPlan>,
    coaches: HashMap<&'a CoachId, &'a Coach>,
    players: HashMap<&'a PlayerId, &'a Player>,
}

impl<'a> AuthoritativeTeamIndex<'a> {
    pub(crate) fn new(save: &'a AuthoritativeSaveSnapshot) -> Self {
        let mut rosters = HashMap::with_capacity(save.basketball.rosters.len());
        for roster in &save.basketball.rosters {
            rosters.insert(&roster.program_id, roster);
        }
        let mut rotations = HashMap::with_capacity(save.basketball.rotations.len());
        for rotation in &save.basketball.rotations {
            rotations.insert(&rotation.program_id, rotation);
        }
        let mut coaches = HashMap::with_capacity(save.basketball.coaches.len());
        for coach in &save.basketball.coaches {
            coaches.insert(&coach.id, coach);
        }
        let mut players = HashMap::with_capacity(save.basketball.players.len());
        for player in &save.basketball.players {
            players.insert(&player.id, player);
        }
        Self {
            rosters,
            rotations,
            coaches,
            players,
        }
    }

    fn build_team_input(&self, program_id: &ProgramId) -> Result<GameTeamInput, BoundaryError> {
        let roster = *self
            .rosters
            .get(program_id)
            .ok_or(BoundaryError::NotFound)?;
        let rotation = *self
            .rotations
            .get(program_id)
            .ok_or(BoundaryError::NotFound)?;
        let coach = *self
            .coaches
            .get(&roster.head_coach_id)
            .ok_or(BoundaryError::NotFound)?;
        let players = roster
            .player_ids
            .iter()
            .filter_map(|player_id| {
                let player = *self.players.get(player_id)?;
                (player.eligibility.can_compete() && player.health.can_compete())
                    .then(|| game_player(player))
            })
            .collect::<Vec<_>>();
        if !(7..=25).contains(&players.len()) {
            return Err(BoundaryError::Validation);
        }
        let starters = rotation.opening_five().ok_or(BoundaryError::Validation)?;
        let neutral = Scale100::new(50).map_err(|_| BoundaryError::Native)?;
        Ok(GameTeamInput {
            rotation: Some(rotation.clone()),
            program_id: program_id.clone(),
            players,
            starters,
            strategy: GameStrategy {
                pace: coach.pace_preference,
                offense: coach.preferred_offense,
                defense: coach.preferred_defense,
                three_point_emphasis: neutral,
                rim_pressure: neutral,
                defensive_pressure: neutral,
            },
        })
    }
}

pub(crate) fn build_authoritative_game_input_indexed(
    save: &AuthoritativeSaveSnapshot,
    index: &AuthoritativeTeamIndex<'_>,
    scheduled: &ScheduledGame,
) -> Result<DetailedGameInput, ()> {
    let home = index
        .build_team_input(&scheduled.home_program_id)
        .map_err(|_| ())?;
    let away = index
        .build_team_input(&scheduled.away_program_id)
        .map_err(|_| ())?;
    Ok(detailed_game_input(save, scheduled, home, away))
}

pub(crate) fn build_authoritative_game_input(
    save: &AuthoritativeSaveSnapshot,
    scheduled: &ScheduledGame,
) -> Result<DetailedGameInput, ()> {
    let home = build_team(save, &scheduled.home_program_id).map_err(|_| ())?;
    let away = build_team(save, &scheduled.away_program_id).map_err(|_| ())?;
    Ok(detailed_game_input(save, scheduled, home.input, away.input))
}

fn detailed_game_input(
    save: &AuthoritativeSaveSnapshot,
    scheduled: &ScheduledGame,
    home: GameTeamInput,
    away: GameTeamInput,
) -> DetailedGameInput {
    DetailedGameInput {
        schema_version: sim_models::DETAILED_GAME_SCHEMA_VERSION,
        game_id: scheduled.id.clone(),
        save_seed: save.world.save_seed.clone(),
        regulation_periods: save.world.ruleset.game.regulation_periods,
        period_seconds: u16::from(save.world.ruleset.game.period_minutes) * 60,
        overtime_seconds: u16::from(save.world.ruleset.game.overtime_minutes) * 60,
        shot_clock_seconds: save.world.ruleset.game.shot_clock_seconds,
        home,
        away,
    }
}

struct TeamBuild {
    input: GameTeamInput,
    metadata: BTreeMap<PlayerId, PlayerMetadata>,
}

fn build_team(
    save: &AuthoritativeSaveSnapshot,
    program_id: &ProgramId,
) -> Result<TeamBuild, BoundaryError> {
    let roster = save
        .basketball
        .rosters
        .iter()
        .find(|roster| &roster.program_id == program_id)
        .ok_or(BoundaryError::NotFound)?;
    let rotation = save
        .basketball
        .rotations
        .iter()
        .find(|rotation| &rotation.program_id == program_id)
        .ok_or(BoundaryError::NotFound)?;
    let coach = save
        .basketball
        .coaches
        .iter()
        .find(|coach| coach.id == roster.head_coach_id)
        .ok_or(BoundaryError::NotFound)?;
    let mut players_by_id = HashMap::with_capacity(save.basketball.players.len());
    for player in &save.basketball.players {
        players_by_id.insert(&player.id, player);
    }
    let mut metadata = BTreeMap::new();
    let players = roster
        .player_ids
        .iter()
        .enumerate()
        .filter_map(|(index, player_id)| {
            let player = players_by_id.get(player_id).copied()?;
            (player.eligibility.can_compete() && player.health.can_compete()).then(|| {
                metadata.insert(
                    player.id.clone(),
                    PlayerMetadata {
                        program_id: program_id.clone(),
                        display_name: format!(
                            "{} {}",
                            player.identity.first_name, player.identity.last_name
                        ),
                        jersey_number: sim_world::jersey_number(&player.id, index),
                    },
                );
                game_player(player)
            })
        })
        .collect::<Vec<_>>();
    if !(7..=25).contains(&players.len()) {
        return Err(BoundaryError::Validation);
    }
    let starters = rotation.opening_five().ok_or(BoundaryError::Validation)?;
    let neutral = Scale100::new(50).map_err(|_| BoundaryError::Native)?;
    Ok(TeamBuild {
        input: GameTeamInput {
            rotation: Some(rotation.clone()),
            program_id: program_id.clone(),
            players,
            starters,
            strategy: GameStrategy {
                pace: coach.pace_preference,
                offense: coach.preferred_offense,
                defense: coach.preferred_defense,
                three_point_emphasis: neutral,
                rim_pressure: neutral,
                defensive_pressure: neutral,
            },
        },
        metadata,
    })
}

fn game_player(player: &Player) -> GamePlayerInput {
    GamePlayerInput {
        id: player.id.clone(),
        positions: player.positions.clone(),
        attributes: player.attributes.clone(),
        tendencies: player.tendencies.clone(),
        initial_fatigue: player.health.short_term_fatigue,
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProgramView {
    id: String,
    location_name: String,
    display_name: String,
    short_name: String,
    conference_id: String,
    conference_name: String,
    arena_id: String,
    arena_name: String,
    arena_location: String,
    arena_capacity: u32,
    primary_color: String,
    secondary_color: String,
    roster_count: usize,
}

fn build_program_view(
    save: &AuthoritativeSaveSnapshot,
    program_id: &ProgramId,
) -> Result<ProgramView, BoundaryError> {
    let program = save
        .world
        .universe
        .programs
        .iter()
        .find(|program| &program.id == program_id)
        .ok_or(BoundaryError::NotFound)?;
    build_program(save, program).ok_or(BoundaryError::NotFound)
}

fn build_program(
    save: &AuthoritativeSaveSnapshot,
    program: &ProgramIdentity,
) -> Option<ProgramView> {
    let conference = save
        .world
        .universe
        .conferences
        .iter()
        .find(|conference| conference.id == program.conference_id)?;
    let arena = save
        .world
        .universe
        .arenas
        .iter()
        .find(|arena| arena.id == program.arena_id)?;
    let roster_count = save
        .basketball
        .rosters
        .iter()
        .find(|roster| roster.program_id == program.id)
        .map_or(0, |roster| roster.player_ids.len());
    Some(ProgramView {
        id: program.id.to_string(),
        location_name: program.location_name.clone(),
        display_name: program.display_name.clone(),
        short_name: program.short_name.clone(),
        conference_id: program.conference_id.to_string(),
        conference_name: conference.display_name.clone(),
        arena_id: program.arena_id.to_string(),
        arena_name: arena.display_name.clone(),
        arena_location: arena.location_name.clone(),
        arena_capacity: arena.capacity,
        primary_color: program.primary_color.clone(),
        secondary_color: program.secondary_color.clone(),
        roster_count,
    })
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LiveGameIdentity {
    game_id: String,
    season_id: String,
    season_year: u16,
    day: u16,
    arena_name: String,
    home: ProgramView,
    away: ProgramView,
}

impl LiveGameIdentity {
    // The arena in the checkpoint identifies the host. Keep it unchanged
    // for resume validation, but do not call it the venue on a neutral court.
    fn for_display(&self, venue: sim_models::VenueType) -> Self {
        let mut game = self.clone();
        if venue == sim_models::VenueType::Neutral {
            game.arena_name = "Neutral court".to_owned();
        }
        game
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PlayerMetadata {
    program_id: ProgramId,
    display_name: String,
    jersey_number: String,
}

fn build_session_view(
    record: &SessionRecord,
    snapshot: &LiveGameSessionSnapshot,
) -> Result<Value, BoundaryError> {
    let (home, away) = sim_core::active_live_teams(snapshot);
    let players = snapshot
        .state
        .players
        .iter()
        .map(|player| {
            let metadata = record
                .players
                .get(&player.player_id)
                .ok_or(BoundaryError::Native)?;
            Ok(json!({
                "playerId": player.player_id,
                "programId": metadata.program_id,
                "displayName": metadata.display_name,
                "jerseyNumber": metadata.jersey_number,
                "fatigue": player.fatigue,
                "personalFouls": player.personal_fouls,
                "onFloor": home.lineup.contains(&player.player_id)
                    || away.lineup.contains(&player.player_id)
            }))
        })
        .collect::<Result<Vec<_>, BoundaryError>>()?;
    let checkpoint = snapshot.checkpoint.map(checkpoint_view);
    let final_game_digest = (snapshot.status == LiveGameSessionStatus::Complete)
        .then(|| record.session.result().authoritative_digest.clone());
    Ok(json!({
        "sessionId": snapshot.session_id,
        "mode": snapshot.mode,
        "status": snapshot.status,
        "snapshotDigest": snapshot.snapshot_digest,
        "revealedEventCount": snapshot.revealed_event_count,
        "checkpoint": checkpoint,
        "game": record.game.for_display(record.venue_type),
        "controlledProgramId": record.controlled_program_id,
        "period": snapshot.state.period,
        "gameClockSeconds": snapshot.state.game_clock_seconds,
        "shotClockSeconds": snapshot.state.shot_clock_seconds,
        "possessionTeamId": snapshot.state.possession_team_id,
        "home": home,
        "away": away,
        "players": players,
        "commandCount": snapshot.commands.len(),
        "finalGameDigest": final_game_digest,
        "persisted": record.persisted.is_some()
    }))
}

fn checkpoint_view(checkpoint: GameCheckpoint) -> Value {
    match checkpoint {
        GameCheckpoint::AfterPossession { possession_id } => json!({
            "kind": "afterPossession",
            "possessionId": possession_id
        }),
        GameCheckpoint::PeriodBreak { completed_period } => json!({
            "kind": "periodBreak",
            "completedPeriod": completed_period
        }),
    }
}

fn build_event_view(event: &GameEvent, players: &BTreeMap<PlayerId, PlayerMetadata>) -> Value {
    let mut team_id: Option<&ProgramId> = None;
    let mut player_id: Option<&PlayerId> = None;
    let mut points = None;
    let mut made = None;
    let mut x_tenths = None;
    let mut y_tenths = None;
    let (kind, description) = match &event.kind {
        GameEventKind::PeriodStarted { overtime } => (
            "period",
            if *overtime {
                format!("Overtime period {} started.", event.period)
            } else {
                format!("Period {} started.", event.period)
            },
        ),
        GameEventKind::PossessionStarted { offense_id, .. } => {
            team_id = Some(offense_id);
            ("possession", format!("{offense_id} began a possession."))
        }
        GameEventKind::ActionSelected {
            team_id: event_team,
            primary_actor_id,
            action,
            ..
        } => {
            team_id = Some(event_team);
            player_id = Some(primary_actor_id);
            (
                "action",
                format!(
                    "{} initiated {action:?}.",
                    player_name(players, primary_actor_id)
                ),
            )
        }
        GameEventKind::Turnover {
            team_id: event_team,
            player_id: event_player,
            turnover_type,
            ..
        } => {
            team_id = Some(event_team);
            player_id = Some(event_player);
            (
                "turnover",
                format!(
                    "{} committed a {turnover_type:?} turnover.",
                    player_name(players, event_player)
                ),
            )
        }
        GameEventKind::Foul {
            team_id: event_team,
            player_id: event_player,
            shooting,
            ..
        } => {
            team_id = Some(event_team);
            player_id = Some(event_player);
            (
                "foul",
                format!(
                    "{} committed a {}foul.",
                    player_name(players, event_player),
                    if *shooting { "shooting " } else { "" }
                ),
            )
        }
        GameEventKind::FreeThrow {
            team_id: event_team,
            player_id: event_player,
            attempt,
            attempts,
            made: event_made,
        } => {
            team_id = Some(event_team);
            player_id = Some(event_player);
            made = Some(*event_made);
            points = Some(u8::from(*event_made));
            (
                "freeThrow",
                format!(
                    "{} {} free throw {attempt} of {attempts}.",
                    player_name(players, event_player),
                    if *event_made { "made" } else { "missed" }
                ),
            )
        }
        GameEventKind::Shot {
            team_id: event_team,
            player_id: event_player,
            zone,
            made: event_made,
            points: event_points,
            x_tenths: event_x,
            y_tenths: event_y,
            ..
        } => {
            team_id = Some(event_team);
            player_id = Some(event_player);
            points = Some(*event_points);
            made = Some(*event_made);
            x_tenths = Some(*event_x);
            y_tenths = Some(*event_y);
            (
                "shot",
                format!(
                    "{} {} a {}-point {} shot.",
                    player_name(players, event_player),
                    if *event_made { "made" } else { "missed" },
                    event_points,
                    shot_zone_label(*zone)
                ),
            )
        }
        GameEventKind::Rebound {
            team_id: event_team,
            player_id: event_player,
            offensive,
        } => {
            team_id = Some(event_team);
            player_id = Some(event_player);
            (
                "rebound",
                format!(
                    "{} secured an {} rebound.",
                    player_name(players, event_player),
                    if *offensive { "offensive" } else { "defensive" }
                ),
            )
        }
        GameEventKind::Substitution {
            team_id: event_team,
            player_out_id,
            player_in_id,
        } => {
            team_id = Some(event_team);
            player_id = Some(player_in_id);
            (
                "substitution",
                format!(
                    "{} replaced {}.",
                    player_name(players, player_in_id),
                    player_name(players, player_out_id)
                ),
            )
        }
        GameEventKind::CommandApplied { command, .. } => {
            team_id = Some(&command.team_id);
            (
                "command",
                format!("{} applied a tactical command.", command.team_id),
            )
        }
        GameEventKind::PeriodEnded => ("period", format!("Period {} ended.", event.period)),
        GameEventKind::GameEnded {
            home_score,
            away_score,
        } => ("final", format!("Game ended {home_score}-{away_score}.")),
    };
    json!({
        "sequence": event.sequence,
        "period": event.period,
        "gameClockSeconds": event.game_clock_seconds,
        "kind": kind,
        "description": description,
        "teamId": team_id,
        "playerId": player_id,
        "points": points,
        "made": made,
        "xTenths": x_tenths,
        "yTenths": y_tenths
    })
}

fn shot_zone_label(zone: ShotZone) -> &'static str {
    match zone {
        ShotZone::Rim => "rim",
        ShotZone::Midrange => "midrange",
        ShotZone::ThreePoint => "three-point",
    }
}

fn player_name(players: &BTreeMap<PlayerId, PlayerMetadata>, player_id: &PlayerId) -> String {
    players.get(player_id).map_or_else(
        || player_id.to_string(),
        |player| player.display_name.clone(),
    )
}

fn build_analytics_view(
    session: &SessionRecord,
    record: &DetailedGameRecord,
    offset: usize,
    limit: usize,
) -> Result<Value, BoundaryError> {
    build_analytics_view_from_parts(
        &session.game.for_display(session.venue_type),
        &session.players,
        record,
        offset,
        limit,
    )
}

fn build_analytics_view_from_parts(
    game: &LiveGameIdentity,
    players: &BTreeMap<PlayerId, PlayerMetadata>,
    record: &DetailedGameRecord,
    offset: usize,
    limit: usize,
) -> Result<Value, BoundaryError> {
    let package = &record.analytics;
    let home_metrics = package
        .teams
        .iter()
        .find(|team| team.program_id == record.result.home.program_id)
        .ok_or(BoundaryError::Native)?;
    let away_metrics = package
        .teams
        .iter()
        .find(|team| team.program_id == record.result.away.program_id)
        .ok_or(BoundaryError::Native)?;
    let advanced_by_player = package
        .players
        .iter()
        .map(|player| (&player.player_id, player))
        .collect::<BTreeMap<_, _>>();
    let steals_by_player = crate::statistics::credited_steals(&record.result);
    let blocks_by_player = crate::statistics::credited_blocks(&record.result);
    let team_view = |team: &sim_models::DetailedTeamBoxScore,
                     metrics: &sim_models::TeamAdvancedMetrics|
     -> Result<Value, BoundaryError> {
        let player_views = team
            .players
            .iter()
            .map(|box_score| {
                let advanced = advanced_by_player
                    .get(&box_score.player_id)
                    .copied()
                    .ok_or(BoundaryError::Native)?;
                Ok(json!({
                    "playerId": box_score.player_id,
                    "displayName": player_name(players, &box_score.player_id),
                    "minutesSeconds": box_score.minutes_seconds,
                    "points": box_score.points,
                    "fieldGoalsMade": box_score.field_goals_made,
                    "fieldGoalsAttempted": box_score.field_goals_attempted,
                    "threePointersMade": box_score.three_pointers_made,
                    "threePointersAttempted": box_score.three_pointers_attempted,
                    "freeThrowsMade": box_score.free_throws_made,
                    "freeThrowsAttempted": box_score.free_throws_attempted,
                    "offensiveRebounds": box_score.offensive_rebounds,
                    "defensiveRebounds": box_score.defensive_rebounds,
                    "assists": box_score.assists,
                    "steals": steals_by_player
                        .get(box_score.player_id.as_str())
                        .copied()
                        .unwrap_or(0),
                    "blocks": blocks_by_player
                        .get(box_score.player_id.as_str())
                        .copied()
                        .unwrap_or(0),
                    "turnovers": box_score.turnovers,
                    "personalFouls": box_score.personal_fouls,
                    "finalFatigue": box_score.final_fatigue,
                    "effectiveFieldGoalPermille": advanced.effective_field_goal_permille,
                    "trueShootingPermille": advanced.true_shooting_permille,
                    "assistTurnoverRatioMilli": advanced.assist_turnover_ratio_milli,
                    "plusMinus": advanced.plus_minus
                }))
            })
            .collect::<Result<Vec<_>, BoundaryError>>()?;
        Ok(json!({
            "programId": team.program_id,
            "points": team.points,
            "possessions": team.possessions,
            "teamFouls": team.team_fouls,
            "offensiveRatingMilli": metrics.offensive_rating_milli,
            "defensiveRatingMilli": metrics.defensive_rating_milli,
            "netRatingMilli": metrics.net_rating_milli,
            "effectiveFieldGoalPermille": metrics.effective_field_goal_permille,
            "trueShootingPermille": metrics.true_shooting_permille,
            "turnoverRatePermille": metrics.turnover_rate_permille,
            "offensiveReboundRatePermille": metrics.offensive_rebound_rate_permille,
            "freeThrowRatePermille": metrics.free_throw_rate_permille,
            "assistRatePermille": metrics.assist_rate_permille,
            "players": player_views
        }))
    };
    let home = team_view(&record.result.home, home_metrics)?;
    let away = team_view(&record.result.away, away_metrics)?;
    // A paged play feed cannot reconstruct the lead, and the shot chart omits free throws.
    let scoring_plays = record
        .result
        .events
        .iter()
        .filter_map(|event| {
            let (team, player, points) = match &event.kind {
                GameEventKind::Shot {
                    made: true,
                    team_id,
                    player_id,
                    points,
                    ..
                } => (team_id, player_id, *points),
                GameEventKind::FreeThrow {
                    made: true,
                    team_id,
                    player_id,
                    ..
                } => (team_id, player_id, 1),
                _ => return None,
            };
            Some(json!({
                "period": event.period,
                "gameClockSeconds": event.game_clock_seconds,
                "teamId": team,
                "playerId": player,
                "points": points
            }))
        })
        .collect::<Vec<_>>();
    // Shot filters need the full clock even when the play feed is paginated.
    let clocks: HashMap<_, _> = package
        .play_by_play
        .iter()
        .map(|event| (event.event_sequence, event))
        .collect();
    let shots = package
        .shot_chart
        .iter()
        .map(|shot| {
            json!({
                "eventSequence": shot.event_sequence,
                "period": clocks.get(&shot.event_sequence).map(|entry| entry.period),
                "gameClockSeconds": clocks.get(&shot.event_sequence).map(|entry| entry.game_clock_seconds),
                "possessionId": shot.possession_id,
                "teamId": shot.team_id,
                "playerId": shot.player_id,
                "action": format!("{:?}", shot.action),
                "zone": shot.zone,
                "xTenths": shot.x_tenths,
                "yTenths": shot.y_tenths,
                "made": shot.made,
                "points": shot.points,
                "lineup": shot.lineup
            })
        })
        .collect::<Vec<_>>();
    let lineups = package
        .lineup_statistics
        .iter()
        .map(|lineup| {
            json!({
                "teamId": lineup.team_id,
                "playerIds": lineup.player_ids,
                "seconds": lineup.seconds,
                "offensivePossessions": lineup.offensive_possessions,
                "defensivePossessions": lineup.defensive_possessions,
                "pointsFor": lineup.points_for,
                "pointsAgainst": lineup.points_against,
                "fieldGoalsAttempted": lineup.field_goals_attempted,
                "fieldGoalsMade": lineup.field_goals_made
            })
        })
        .collect::<Vec<_>>();
    let play_by_play = package
        .play_by_play
        .iter()
        .skip(offset)
        .take(limit)
        .map(|entry| {
            json!({
                "eventSequence": entry.event_sequence,
                "period": entry.period,
                "gameClockSeconds": entry.game_clock_seconds,
                "description": replace_player_ids(&entry.description, players)
            })
        })
        .collect::<Vec<_>>();
    Ok(json!({
        "game": game,
        "gameDigest": package.game_digest,
        "packageDigest": package.package_digest,
        "overtimePeriods": record.result.overtime_periods,
        "home": home,
        "away": away,
        "scoringPlays": scoring_plays,
        "shotChart": shots,
        "lineupStatistics": lineups,
        "playByPlay": play_by_play,
        "playByPlayOffset": offset,
        "playByPlayTotal": package.play_by_play.len(),
        "recap": {
            "winnerId": package.recap.winner_id,
            "homeScore": package.recap.home_score,
            "awayScore": package.recap.away_score,
            "overtimePeriods": package.recap.overtime_periods,
            "leadChanges": package.recap.lead_changes,
            "largestHomeLead": package.recap.largest_home_lead,
            "largestAwayLead": package.recap.largest_away_lead,
            "topScorerId": package.recap.top_scorer_id,
            "topScorerName": player_name(players, &package.recap.top_scorer_id),
            "topScorerPoints": package.recap.top_scorer_points
        },
        "persistedSeasonRevision": record.persisted_season_revision
    }))
}

fn replace_player_ids(description: &str, players: &BTreeMap<PlayerId, PlayerMetadata>) -> String {
    players
        .iter()
        .fold(description.to_owned(), |text, (player_id, metadata)| {
            text.replace(player_id.as_str(), &metadata.display_name)
        })
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use rusqlite::{Connection, params};
    use sim_world::{
        authoritative_world_digest, basketball_snapshot_digest, season_snapshot_digest,
    };
    use tempfile::tempdir;

    use super::{LiveBoundaryCommand, execute, registry};

    fn command(kind: &str, request: serde_json::Value) -> LiveBoundaryCommand {
        serde_json::from_value(serde_json::json!({
            "kind": kind,
            "contractVersion": 1,
            "request": request
        }))
        .expect("strict live command")
    }

    fn create_due_game(database: &Path, seed: u64) -> (String, String) {
        let mut store = sim_world::SaveStore::open(database).expect("store");
        let world = store.create_generated_world(seed, 2026).expect("world");
        let season = store
            .load_season_snapshot()
            .expect("season")
            .expect("season exists");
        let program_id = world.universe.programs[0].id.to_string();
        let first_game = season
            .schedule
            .games
            .iter()
            .filter(|game| {
                game.home_program_id.as_str() == program_id
                    || game.away_program_id.as_str() == program_id
            })
            .min_by_key(|game| (game.day, game.id.clone()))
            .expect("program game");
        let game_id = first_game.id.to_string();
        if first_game.day > 0 {
            store
                .advance_season_days(first_game.day)
                .expect("advance to due game");
        }
        (program_id, game_id)
    }

    fn simulate_fresh_process(database: &Path) {
        registry()
            .lock()
            .expect("registry")
            .retain(|key, _| key.database_path != database);
    }

    fn finish_first_game(
        database: &Path,
        seed: u64,
        season_year: u16,
    ) -> (String, String, serde_json::Value) {
        let mut store = sim_world::SaveStore::open(database).expect("store");
        let world = store
            .create_generated_world(seed, season_year)
            .expect("world");
        let season = store
            .load_season_snapshot()
            .expect("season")
            .expect("season exists");
        let season_id = season.season_id.to_string();
        let program_id = world.universe.programs[0].id.to_string();
        let first_game = season
            .schedule
            .games
            .iter()
            .filter(|game| {
                game.home_program_id.as_str() == program_id
                    || game.away_program_id.as_str() == program_id
            })
            .min_by_key(|game| (game.day, game.id.clone()))
            .expect("program game");
        let game_id = first_game.id.to_string();
        if first_game.day > 0 {
            store
                .advance_season_days(first_game.day)
                .expect("advance to game");
        }
        drop(store);

        let started = execute(
            command(
                "start-live-game-session",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": format!("start-{season_year}"),
                    "programId": program_id,
                    "gameId": game_id,
                    "mode": "instant"
                }),
            ),
            database,
        )
        .expect("start instant game");
        let finished = execute(
            command(
                "finish-live-game-session",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": format!("finish-{season_year}"),
                    "sessionId": started["session"]["sessionId"],
                    "expectedSnapshotDigest": started["session"]["snapshotDigest"]
                }),
            ),
            database,
        )
        .expect("finish instant game");
        (season_id, game_id, finished["analytics"].clone())
    }

    fn archive_current_detailed_game(database: &Path, game_id: &str) {
        let store = sim_world::SaveStore::open(database).expect("store");
        let save = store
            .load_authoritative_save_snapshot()
            .expect("authoritative save");
        let season = store
            .load_season_snapshot()
            .expect("season")
            .expect("season exists");
        drop(store);
        let world_payload = serde_json::to_string(&save.world).expect("world payload");
        let basketball_payload =
            serde_json::to_string(&save.basketball).expect("basketball payload");
        let season_payload = serde_json::to_string(&season).expect("season payload");
        let payload_hash = |domain: &[u8], payload: &str| {
            let mut hasher = blake3::Hasher::new();
            hasher.update(domain);
            hasher.update(payload.as_bytes());
            hasher.finalize().to_hex().to_string()
        };
        let connection = Connection::open(database).expect("raw archive connection");
        connection
            .execute(
                "INSERT INTO archived_season_game_context (
                    season_id,
                    season_year,
                    world_schema_version,
                    world_revision,
                    world_digest,
                    world_payload_hash,
                    world_payload_json,
                    basketball_schema_version,
                    basketball_revision,
                    basketball_digest,
                    basketball_payload_hash,
                    basketball_payload_json,
                    season_schema_version,
                    season_revision,
                    season_digest,
                    season_payload_hash,
                    season_payload_json
                 ) VALUES (
                    ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9,
                    ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17
                 )",
                params![
                    season.season_id.as_str(),
                    i64::from(season.season_year),
                    i64::from(save.world.schema_version),
                    i64::try_from(save.world.revision).expect("world revision"),
                    authoritative_world_digest(&save.world).expect("world digest"),
                    payload_hash(b"cbb-game/archive-world/v1\0", &world_payload),
                    world_payload,
                    i64::from(save.basketball.schema_version),
                    i64::try_from(save.basketball.revision).expect("basketball revision"),
                    basketball_snapshot_digest(&save.basketball, &save.world)
                        .expect("basketball digest"),
                    payload_hash(b"cbb-game/archive-basketball/v1\0", &basketball_payload,),
                    basketball_payload,
                    i64::from(season.schema_version),
                    i64::try_from(season.revision).expect("season revision"),
                    season_snapshot_digest(&season, &save.world).expect("season digest"),
                    payload_hash(b"cbb-game/archive-season/v1\0", &season_payload),
                    season_payload,
                ],
            )
            .expect("archive context");
        assert_eq!(
            connection
                .execute(
                    "INSERT INTO archived_detailed_game_results (
                        season_id,
                        game_id,
                        engine_version,
                        authoritative_digest,
                        analytics_digest,
                        persisted_season_revision,
                        input_json,
                        result_json,
                        analytics_json,
                        created_at
                     )
                     SELECT ?1,
                            game_id,
                            engine_version,
                            authoritative_digest,
                            analytics_digest,
                            persisted_season_revision,
                            input_json,
                            result_json,
                            analytics_json,
                            created_at
                     FROM detailed_game_results
                     WHERE game_id = ?2",
                    params![season.season_id.as_str(), game_id],
                )
                .expect("archive detailed game"),
            1
        );
    }

    fn copy_archived_games(source: &Path, destination: &Path) {
        let connection = Connection::open(destination).expect("destination connection");
        connection
            .execute("ATTACH DATABASE ?1 AS prior", [source.to_string_lossy()])
            .expect("attach prior save");
        connection
            .execute_batch(
                "INSERT INTO main.archived_season_game_context
                 SELECT * FROM prior.archived_season_game_context;
                 INSERT INTO main.archived_game_results
                 SELECT * FROM prior.archived_game_results;
                 INSERT INTO main.archived_detailed_game_results
                 SELECT * FROM prior.archived_detailed_game_results;",
            )
            .expect("copy archived game history");
    }

    #[test]
    fn season_scoped_analytics_are_lossless_with_repeated_game_ids() {
        let directory = tempdir().expect("temporary directory");
        let prior_database = directory.path().join("prior.sqlite");
        let current_database = directory.path().join("current.sqlite");
        let (prior_season_id, prior_game_id, prior_analytics) =
            finish_first_game(&prior_database, 42, 2026);
        archive_current_detailed_game(&prior_database, &prior_game_id);
        let (current_season_id, current_game_id, current_analytics) =
            finish_first_game(&current_database, 42, 2027);
        assert_eq!(prior_game_id, current_game_id, "game IDs repeat by season");
        assert_ne!(prior_season_id, current_season_id);
        copy_archived_games(&prior_database, &current_database);

        let archived = execute(
            command(
                "get-game-analytics",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "prior-analytics",
                    "gameId": prior_game_id,
                    "seasonId": prior_season_id,
                    "playByPlayOffset": 0,
                    "playByPlayLimit": 40
                }),
            ),
            &current_database,
        )
        .expect("archived analytics");
        let current_explicit = execute(
            command(
                "get-game-analytics",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "current-explicit",
                    "gameId": current_game_id,
                    "seasonId": current_season_id,
                    "playByPlayOffset": 0,
                    "playByPlayLimit": 40
                }),
            ),
            &current_database,
        )
        .expect("explicit current analytics");
        let current_implicit = execute(
            command(
                "get-game-analytics",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "current-implicit",
                    "gameId": current_game_id,
                    "playByPlayOffset": 0,
                    "playByPlayLimit": 40
                }),
            ),
            &current_database,
        )
        .expect("implicit current analytics");

        let scoring = archived["analytics"]["scoringPlays"].as_array().unwrap();
        for side in ["home", "away"] {
            let team = &archived["analytics"][side];
            let scores = scoring
                .iter()
                .filter(|play| play["teamId"] == team["programId"]);
            assert_eq!(
                scores
                    .clone()
                    .map(|play| play["points"].as_u64().unwrap())
                    .sum::<u64>(),
                team["points"].as_u64().unwrap()
            );
            assert_eq!(
                scores.filter(|play| play["points"] == 1).count() as u64,
                team["players"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|player| player["freeThrowsMade"].as_u64().unwrap())
                    .sum::<u64>()
            );
        }
        let shots = archived["analytics"]["shotChart"].as_array().unwrap();
        assert!(
            shots
                .iter()
                .any(|shot| shot["eventSequence"].as_u64().unwrap() > 40)
        );
        assert!(
            shots
                .iter()
                .all(|shot| shot["period"].as_u64().is_some_and(|p| p > 0)
                    && shot["gameClockSeconds"].is_u64())
        );
        assert_eq!(archived["analytics"], prior_analytics);
        assert_eq!(current_explicit["analytics"], current_analytics);
        assert_eq!(current_implicit["analytics"], current_analytics);
        assert_eq!(
            archived["analytics"]["game"]["seasonId"],
            serde_json::json!(prior_season_id)
        );
        assert_eq!(
            current_explicit["analytics"]["game"]["seasonId"],
            serde_json::json!(current_season_id)
        );
        assert_eq!(
            archived["analytics"]["game"]["seasonYear"],
            serde_json::json!(2026)
        );
        assert_eq!(
            current_explicit["analytics"]["game"]["seasonYear"],
            serde_json::json!(2027)
        );
    }

    #[test]
    fn controlled_game_plan_persists_and_is_consumed_by_session_creation() {
        let directory = tempdir().expect("temporary directory");
        let database = directory.path().join("game-plan.sqlite");
        let mut store = sim_world::SaveStore::open(&database).expect("store");
        let world = store.create_generated_world(51, 2026).expect("world");
        let season = store
            .load_season_snapshot()
            .expect("season")
            .expect("season exists");
        let season_id = season.season_id.to_string();
        let program_id = world.universe.programs[0].id.to_string();
        let other_program_id = world.universe.programs[1].id.to_string();
        store
            .persist_dynasty_control(&sim_world::DynastyControlRecord {
                mode: "program".to_owned(),
                program_id: program_id.clone(),
            })
            .expect("persist control");
        let mut program_games = season
            .schedule
            .games
            .iter()
            .filter(|game| {
                game.home_program_id.as_str() == program_id
                    || game.away_program_id.as_str() == program_id
            })
            .collect::<Vec<_>>();
        program_games.sort_by_key(|game| (game.day, game.id.clone()));
        let first_game = program_games.first().expect("program game");
        let first_game_id = first_game.id.to_string();
        let first_game_day = first_game.day;
        let fallback_game_id = program_games
            .get(1)
            .expect("second program game")
            .id
            .to_string();
        if first_game_day > 0 {
            store
                .advance_season_days(first_game_day)
                .expect("advance to game");
        }
        drop(store);

        let loaded_default = execute(
            command(
                "load-game-plan",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "load-default-plan",
                    "programId": program_id
                }),
            ),
            &database,
        )
        .expect("load default game plan");
        assert_eq!(loaded_default["gamePlan"]["revision"], 0);
        assert_eq!(loaded_default["gamePlan"]["persisted"], false);
        assert_eq!(
            loaded_default["gamePlan"]["gameId"],
            serde_json::Value::Null
        );
        assert_eq!(
            loaded_default["gamePlan"]["strategySource"],
            "generated-default"
        );

        let strategy = serde_json::json!({
            "pace": "fast",
            "offense": "fiveOut",
            "defense": "fullCourtPressure",
            "threePointEmphasis": 88,
            "rimPressure": 34,
            "defensivePressure": 91
        });
        let saved = execute(
            command(
                "save-game-plan",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "save-plan-v1",
                    "programId": program_id,
                    "seasonId": season_id,
                    "expectedRevision": 0,
                    "strategy": strategy
                }),
            ),
            &database,
        )
        .expect("save game plan");
        assert_eq!(saved["gamePlan"]["revision"], 1);
        assert_eq!(saved["gamePlan"]["persisted"], true);
        assert_eq!(saved["gamePlan"]["gameId"], serde_json::Value::Null);
        assert_eq!(saved["gamePlan"]["strategySource"], "season-default");
        assert_eq!(saved["gamePlan"]["strategy"], strategy);

        let reopened = execute(
            command(
                "load-game-plan",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "load-reopened-plan",
                    "programId": program_id
                }),
            ),
            &database,
        )
        .expect("reload persisted game plan");
        assert_eq!(reopened["gamePlan"], saved["gamePlan"]);

        let inherited = execute(
            command(
                "load-game-plan",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "load-inherited-plan",
                    "programId": program_id,
                    "gameId": first_game_id
                }),
            ),
            &database,
        )
        .expect("load inherited season plan for exact game");
        assert_eq!(inherited["gamePlan"]["gameId"], first_game_id);
        assert_eq!(inherited["gamePlan"]["revision"], 0);
        assert_eq!(inherited["gamePlan"]["persisted"], false);
        assert_eq!(inherited["gamePlan"]["strategySource"], "season-default");
        assert_eq!(inherited["gamePlan"]["strategy"], strategy);

        let fallback_session = execute(
            command(
                "start-live-game-session",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "start-with-season-fallback",
                    "programId": program_id,
                    "gameId": first_game_id,
                    "mode": "watch"
                }),
            ),
            &database,
        )
        .expect("start with inherited season plan");
        let fallback_team = if fallback_session["session"]["home"]["programId"] == program_id {
            &fallback_session["session"]["home"]
        } else {
            &fallback_session["session"]["away"]
        };
        assert_eq!(fallback_team["strategy"], strategy);
        execute(
            command(
                "close-live-game-session",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "close-fallback-session",
                    "sessionId": fallback_session["session"]["sessionId"],
                    "expectedSnapshotDigest": fallback_session["session"]["snapshotDigest"],
                    "disposition": "cancel"
                }),
            ),
            &database,
        )
        .expect("close fallback session");

        let override_strategy = serde_json::json!({
            "pace": "deliberate",
            "offense": "postFocused",
            "defense": "twoThreeZone",
            "threePointEmphasis": 22,
            "rimPressure": 84,
            "defensivePressure": 37
        });
        let override_request = serde_json::json!({
            "contractVersion": 1,
            "requestId": "save-game-override-v1",
            "programId": program_id,
            "seasonId": season_id,
            "gameId": first_game_id,
            "expectedRevision": 0,
            "strategy": override_strategy
        });
        let saved_override = execute(
            command("save-game-plan", override_request.clone()),
            &database,
        )
        .expect("save exact game override");
        assert_eq!(saved_override["gamePlan"]["gameId"], first_game_id);
        assert_eq!(saved_override["gamePlan"]["revision"], 1);
        assert_eq!(saved_override["gamePlan"]["persisted"], true);
        assert_eq!(
            saved_override["gamePlan"]["strategySource"],
            "game-override"
        );
        assert_eq!(saved_override["gamePlan"]["strategy"], override_strategy);
        let replayed_override = execute(command("save-game-plan", override_request), &database)
            .expect("replay exact game override");
        assert_eq!(replayed_override["gamePlan"], saved_override["gamePlan"]);

        let reloaded_override = execute(
            command(
                "load-game-plan",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "reload-game-override-v1",
                    "programId": program_id,
                    "gameId": first_game_id
                }),
            ),
            &database,
        )
        .expect("reload exact game override");
        assert_eq!(reloaded_override["gamePlan"], saved_override["gamePlan"]);

        let season_strategy_v2 = serde_json::json!({
            "pace": "balanced",
            "offense": "motion",
            "defense": "switchHeavyMan",
            "threePointEmphasis": 64,
            "rimPressure": 62,
            "defensivePressure": 58
        });
        let saved_season_v2 = execute(
            command(
                "save-game-plan",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "save-season-plan-v2",
                    "programId": program_id,
                    "seasonId": season_id,
                    "expectedRevision": 1,
                    "operation": "save",
                    "strategy": season_strategy_v2
                }),
            ),
            &database,
        )
        .expect("edit independent season default");
        assert_eq!(saved_season_v2["gamePlan"]["revision"], 2);
        assert_eq!(
            saved_season_v2["gamePlan"]["gameId"],
            serde_json::Value::Null
        );
        assert_eq!(saved_season_v2["gamePlan"]["strategy"], season_strategy_v2);
        let override_after_season_edit = execute(
            command(
                "load-game-plan",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "reload-override-after-season-edit",
                    "programId": program_id,
                    "gameId": first_game_id
                }),
            ),
            &database,
        )
        .expect("reload override after independent season edit");
        assert_eq!(
            override_after_season_edit["gamePlan"],
            saved_override["gamePlan"]
        );

        let journal_count_before_cancel = Connection::open(&database)
            .expect("inspect override journal before cancel")
            .query_row(
                "SELECT count(*) FROM game_plan_override_journal",
                [],
                |row| row.get::<_, i64>(0),
            )
            .expect("override journal count before cancel");
        let cancelled_clear = execute(
            command(
                "save-game-plan",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "cancel-clear-game-override",
                    "programId": program_id,
                    "seasonId": season_id,
                    "gameId": first_game_id,
                    "expectedRevision": 1,
                    "operation": "clear",
                    "disposition": "cancel"
                }),
            ),
            &database,
        )
        .expect("cancel clear without writes");
        assert_eq!(cancelled_clear["gamePlan"], saved_override["gamePlan"]);
        assert_eq!(
            Connection::open(&database)
                .expect("inspect override journal after cancel")
                .query_row(
                    "SELECT count(*) FROM game_plan_override_journal",
                    [],
                    |row| row.get::<_, i64>(0),
                )
                .expect("override journal count after cancel"),
            journal_count_before_cancel
        );

        let clear_request = serde_json::json!({
            "contractVersion": 1,
            "requestId": "clear-game-override-v2",
            "programId": program_id,
            "seasonId": season_id,
            "gameId": first_game_id,
            "expectedRevision": 1,
            "operation": "clear",
            "disposition": "apply"
        });
        let cleared = execute(command("save-game-plan", clear_request.clone()), &database)
            .expect("clear matchup override");
        assert_eq!(cleared["gamePlan"]["revision"], 2);
        assert_eq!(cleared["gamePlan"]["persisted"], false);
        assert_eq!(cleared["gamePlan"]["strategySource"], "season-default");
        assert_eq!(cleared["gamePlan"]["strategy"], season_strategy_v2);
        let replayed_clear = execute(command("save-game-plan", clear_request), &database)
            .expect("replay matchup clear");
        assert_eq!(replayed_clear["gamePlan"], cleared["gamePlan"]);
        let reloaded_clear = execute(
            command(
                "load-game-plan",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "reload-cleared-game-override",
                    "programId": program_id,
                    "gameId": first_game_id
                }),
            ),
            &database,
        )
        .expect("reload cleared matchup");
        assert_eq!(reloaded_clear["gamePlan"], cleared["gamePlan"]);
        let stale_clear = execute(
            command(
                "save-game-plan",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "stale-clear-game-override",
                    "programId": program_id,
                    "seasonId": season_id,
                    "gameId": first_game_id,
                    "expectedRevision": 1,
                    "operation": "clear",
                    "disposition": "apply"
                }),
            ),
            &database,
        )
        .expect_err("stale clear must conflict without writes");
        assert_eq!(stale_clear.code(), "conflict");

        let restored_override = execute(
            command(
                "save-game-plan",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "restore-game-override-v3",
                    "programId": program_id,
                    "seasonId": season_id,
                    "gameId": first_game_id,
                    "expectedRevision": 2,
                    "operation": "save",
                    "strategy": override_strategy
                }),
            ),
            &database,
        )
        .expect("restore override after clear");
        assert_eq!(restored_override["gamePlan"]["revision"], 3);
        assert_eq!(restored_override["gamePlan"]["strategy"], override_strategy);

        let other_game_fallback = execute(
            command(
                "load-game-plan",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "load-other-game-fallback",
                    "programId": program_id,
                    "gameId": fallback_game_id
                }),
            ),
            &database,
        )
        .expect("load another game's season fallback");
        assert_eq!(other_game_fallback["gamePlan"]["gameId"], fallback_game_id);
        assert_eq!(other_game_fallback["gamePlan"]["revision"], 0);
        assert_eq!(
            other_game_fallback["gamePlan"]["strategySource"],
            "season-default"
        );
        assert_eq!(
            other_game_fallback["gamePlan"]["strategy"],
            season_strategy_v2
        );

        let stale_override = execute(
            command(
                "save-game-plan",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "save-stale-game-override",
                    "programId": program_id,
                    "seasonId": season_id,
                    "gameId": first_game_id,
                    "expectedRevision": 0,
                    "strategy": strategy
                }),
            ),
            &database,
        )
        .expect_err("stale game override must conflict");
        assert_eq!(stale_override.code(), "conflict");

        let invalid_game = execute(
            command(
                "load-game-plan",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "load-invalid-game-plan",
                    "programId": program_id,
                    "gameId": "game_not_on_schedule"
                }),
            ),
            &database,
        )
        .expect_err("unscheduled game plan must be rejected");
        assert_eq!(invalid_game.code(), "validation-failed");

        let wrong_program = execute(
            command(
                "load-game-plan",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "load-uncontrolled-plan",
                    "programId": other_program_id
                }),
            ),
            &database,
        )
        .expect_err("uncontrolled program plan must be rejected");
        assert_eq!(wrong_program.code(), "validation-failed");

        let started = execute(
            command(
                "start-live-game-session",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "start-with-saved-plan",
                    "programId": program_id,
                    "gameId": first_game_id,
                    "mode": "watch"
                }),
            ),
            &database,
        )
        .expect("start with persisted game plan");
        let controlled_team = if started["session"]["home"]["programId"] == program_id {
            &started["session"]["home"]
        } else {
            &started["session"]["away"]
        };
        assert_eq!(controlled_team["strategy"], override_strategy);

        execute(
            command(
                "close-live-game-session",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "close-plan-session",
                    "sessionId": started["session"]["sessionId"],
                    "expectedSnapshotDigest": started["session"]["snapshotDigest"],
                    "disposition": "cancel"
                }),
            ),
            &database,
        )
        .expect("close session");

        let instant = execute(
            command(
                "start-live-game-session",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "start-final-with-game-override",
                    "programId": program_id,
                    "gameId": first_game_id,
                    "mode": "instant"
                }),
            ),
            &database,
        )
        .expect("start final simulation with persisted game override");
        let instant_team = if instant["session"]["home"]["programId"] == program_id {
            &instant["session"]["home"]
        } else {
            &instant["session"]["away"]
        };
        assert_eq!(instant_team["strategy"], override_strategy);
        execute(
            command(
                "finish-live-game-session",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "finish-final-with-game-override",
                    "sessionId": instant["session"]["sessionId"],
                    "expectedSnapshotDigest": instant["session"]["snapshotDigest"]
                }),
            ),
            &database,
        )
        .expect("finish game with persisted override");

        let final_game_load = execute(
            command(
                "load-game-plan",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "reject-final-game-plan-load",
                    "programId": program_id,
                    "gameId": first_game_id
                }),
            ),
            &database,
        )
        .expect_err("final games cannot reopen a mutable plan scope");
        assert_eq!(final_game_load.code(), "validation-failed");

        let connection = Connection::open(&database).expect("inspect final-game override");
        let before_rejected_write = connection
            .query_row(
                "SELECT
                    (SELECT revision FROM game_plan_overrides
                     WHERE season_id = ?1 AND program_id = ?2 AND game_id = ?3),
                    (SELECT count(*) FROM game_plan_override_journal
                     WHERE season_id = ?1 AND program_id = ?2 AND game_id = ?3)",
                params![season_id, program_id, first_game_id],
                |row| Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?)),
            )
            .expect("read final-game override authority");
        drop(connection);
        let final_game_save = execute(
            command(
                "save-game-plan",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "reject-final-game-override",
                    "programId": program_id,
                    "seasonId": season_id,
                    "gameId": first_game_id,
                    "expectedRevision": 3,
                    "strategy": strategy
                }),
            ),
            &database,
        )
        .expect_err("final games cannot accept new plans");
        assert_eq!(final_game_save.code(), "validation-failed");
        let connection = Connection::open(&database).expect("reinspect final-game override");
        let after_rejected_write = connection
            .query_row(
                "SELECT
                    (SELECT revision FROM game_plan_overrides
                     WHERE season_id = ?1 AND program_id = ?2 AND game_id = ?3),
                    (SELECT count(*) FROM game_plan_override_journal
                     WHERE season_id = ?1 AND program_id = ?2 AND game_id = ?3)",
                params![season_id, program_id, first_game_id],
                |row| Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?)),
            )
            .expect("read unchanged final-game override authority");
        assert_eq!(after_rejected_write, before_rejected_write);
        assert_eq!(
            connection
                .query_row(
                    "SELECT count(*) FROM game_plan_override_journal WHERE request_id = ?1",
                    ["reject-final-game-override"],
                    |row| row.get::<_, i64>(0),
                )
                .expect("rejected request count"),
            0
        );
    }

    #[test]
    fn instant_and_watch_reveal_the_same_final_game_digest() {
        let directory = tempdir().expect("temporary directory");
        let database = directory.path().join("live.sqlite");
        let mut store = sim_world::SaveStore::open(&database).expect("store");
        let world = store.create_generated_world(42, 2026).expect("world");
        let season = store
            .load_season_snapshot()
            .expect("season")
            .expect("season exists");
        let program_id = world.universe.programs[0].id.to_string();
        let first_game = season
            .schedule
            .games
            .iter()
            .filter(|game| {
                game.home_program_id.as_str() == program_id
                    || game.away_program_id.as_str() == program_id
            })
            .min_by_key(|game| (game.day, game.id.clone()))
            .expect("program game");
        let game_id = first_game.id.to_string();
        if first_game.day > 0 {
            store
                .advance_season_days(first_game.day)
                .expect("advance to game");
        }
        drop(store);

        let instant = execute(
            command(
                "start-live-game-session",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "instant-start",
                    "programId": program_id,
                    "gameId": game_id,
                    "mode": "instant"
                }),
            ),
            &database,
        )
        .expect("instant session");
        let watch = execute(
            command(
                "start-live-game-session",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "watch-start",
                    "programId": program_id,
                    "gameId": game_id,
                    "mode": "watch"
                }),
            ),
            &database,
        )
        .expect("watch session");
        let instant_digest = instant["session"]["finalGameDigest"]
            .as_str()
            .expect("instant digest");
        let mut snapshot_digest = watch["session"]["snapshotDigest"]
            .as_str()
            .expect("watch snapshot")
            .to_owned();
        let session_id = watch["session"]["sessionId"]
            .as_str()
            .expect("session ID")
            .to_owned();
        let watch_digest = loop {
            let advanced = execute(
                command(
                    "advance-live-game-session",
                    serde_json::json!({
                        "contractVersion": 1,
                        "requestId": format!("watch-{}", snapshot_digest.len()),
                        "sessionId": session_id,
                        "expectedSnapshotDigest": snapshot_digest,
                        "checkpointBatches": 16
                    }),
                ),
                &database,
            )
            .expect("watch advance");
            snapshot_digest = advanced["session"]["snapshotDigest"]
                .as_str()
                .expect("next snapshot")
                .to_owned();
            if advanced["session"]["status"] == "complete" {
                break advanced["session"]["finalGameDigest"]
                    .as_str()
                    .expect("watch digest")
                    .to_owned();
            }
        };
        assert_eq!(instant_digest, watch_digest);
    }

    #[test]
    fn invalid_live_coach_substitution_is_a_validation_error() {
        let directory = tempdir().expect("temporary directory");
        let database = directory.path().join("live-invalid-substitution.sqlite");
        let mut store = sim_world::SaveStore::open(&database).expect("store");
        let world = store.create_generated_world(43, 2026).expect("world");
        let season = store
            .load_season_snapshot()
            .expect("season")
            .expect("season exists");
        let program_id = world.universe.programs[0].id.to_string();
        let first_game = season
            .schedule
            .games
            .iter()
            .filter(|game| {
                game.home_program_id.as_str() == program_id
                    || game.away_program_id.as_str() == program_id
            })
            .min_by_key(|game| (game.day, game.id.clone()))
            .expect("program game");
        let game_id = first_game.id.to_string();
        if first_game.day > 0 {
            store
                .advance_season_days(first_game.day)
                .expect("advance to game");
        }
        drop(store);

        let mut session = execute(
            command(
                "start-live-game-session",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "live-coach-start",
                    "programId": program_id,
                    "gameId": game_id,
                    "mode": "liveCoach"
                }),
            ),
            &database,
        )
        .expect("live coach session");
        loop {
            if session["session"]["checkpoint"]["kind"] == "periodBreak"
                && session["session"]["checkpoint"]["completedPeriod"] == 1
            {
                break;
            }
            session = execute(
                command(
                    "advance-live-game-session",
                    serde_json::json!({
                        "contractVersion": 1,
                        "requestId": "live-coach-advance",
                        "sessionId": session["session"]["sessionId"],
                        "expectedSnapshotDigest": session["session"]["snapshotDigest"],
                        "checkpointBatches": 16
                    }),
                ),
                &database,
            )
            .expect("live coach advance");
        }
        session = execute(
            command(
                "apply-live-game-command",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "live-coach-tempo",
                    "sessionId": session["session"]["sessionId"],
                    "expectedSnapshotDigest": session["session"]["snapshotDigest"],
                    "commandId": "tempo",
                    "command": {"kind": "setTempo", "pace": "fast"}
                }),
            ),
            &database,
        )
        .expect("valid tempo command");
        let controlled_team_key = if session["session"]["home"]["programId"] == program_id {
            "home"
        } else {
            "away"
        };
        let lineup = session["session"][controlled_team_key]["lineup"]
            .as_array()
            .expect("lineup");
        let player_in_id = lineup[0].as_str().expect("lineup player");
        let player_out_id = session["session"]["players"]
            .as_array()
            .expect("players")
            .iter()
            .find(|player| player["programId"] == program_id && player["onFloor"] == false)
            .and_then(|player| player["playerId"].as_str())
            .expect("bench player");

        let error = execute(
            command(
                "apply-live-game-command",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "live-coach-invalid-substitution",
                    "sessionId": session["session"]["sessionId"],
                    "expectedSnapshotDigest": session["session"]["snapshotDigest"],
                    "commandId": "invalid-substitution",
                    "command": {
                        "kind": "substitute",
                        "playerOutId": player_out_id,
                        "playerInId": player_in_id
                    }
                }),
            ),
            &database,
        )
        .expect_err("invalid substitution should be rejected");
        assert_eq!(error.code(), "validation-failed");
    }

    #[test]
    fn persisted_watch_session_resumes_after_registry_restart_and_cleans_up() {
        let directory = tempdir().expect("temporary directory");
        let database = directory.path().join("resume-watch.sqlite");
        let (program_id, game_id) = create_due_game(&database, 6_301);
        let later_game_id = {
            let store = sim_world::SaveStore::open(&database).expect("reopen due-game save");
            let season = store
                .load_season_snapshot()
                .expect("season")
                .expect("season exists");
            season
                .schedule
                .games
                .iter()
                .filter(|game| {
                    game.status == sim_models::GameStatus::Scheduled
                        && game.id.as_str() != game_id
                        && (game.home_program_id.as_str() == program_id
                            || game.away_program_id.as_str() == program_id)
                })
                .min_by_key(|game| (game.day, game.id.clone()))
                .expect("later controlled game")
                .id
                .to_string()
        };
        let future_game = execute(
            command(
                "start-live-game-session",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "resume-watch-future-game",
                    "programId": program_id,
                    "gameId": later_game_id,
                    "mode": "watch"
                }),
            ),
            &database,
        )
        .expect_err("a later scheduled game cannot replace the exact due game");
        assert_eq!(future_game.code(), "conflict");
        assert!(
            sim_world::SaveStore::open(&database)
                .expect("reopen after future-game rejection")
                .load_live_session_checkpoint()
                .expect("checkpoint lookup")
                .is_none(),
            "future-game rejection must not create a live checkpoint"
        );
        let unrelated_game = execute(
            command(
                "start-live-game-session",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "resume-watch-unrelated-game",
                    "programId": program_id,
                    "gameId": "game-not-due",
                    "mode": "watch"
                }),
            ),
            &database,
        )
        .expect_err("an unrelated game cannot replace the exact due game");
        assert_eq!(unrelated_game.code(), "conflict");
        assert!(
            sim_world::SaveStore::open(&database)
                .expect("reopen after unrelated-game rejection")
                .load_live_session_checkpoint()
                .expect("checkpoint lookup")
                .is_none(),
            "unrelated-game rejection must not create a live checkpoint"
        );
        let started = execute(
            command(
                "start-live-game-session",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "resume-watch-start",
                    "programId": program_id,
                    "gameId": game_id,
                    "mode": "watch"
                }),
            ),
            &database,
        )
        .expect("start watch");
        let advanced = execute(
            command(
                "advance-live-game-session",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "resume-watch-advance",
                    "sessionId": started["session"]["sessionId"],
                    "expectedSnapshotDigest": started["session"]["snapshotDigest"],
                    "checkpointBatches": 2
                }),
            ),
            &database,
        )
        .expect("advance watch");
        assert_ne!(advanced["session"]["status"], "complete");

        let second_start = execute(
            command(
                "start-live-game-session",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "resume-watch-second-start",
                    "programId": program_id,
                    "gameId": game_id,
                    "mode": "liveCoach"
                }),
            ),
            &database,
        )
        .expect_err("active checkpoint blocks a second session");
        assert_eq!(second_start.code(), "conflict");

        let checkpoint = sim_world::SaveStore::open(&database)
            .expect("store")
            .load_live_session_checkpoint()
            .expect("checkpoint")
            .expect("active checkpoint");
        simulate_fresh_process(&database);
        let resumed = execute(
            command(
                "resume-live-game-session",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "resume-watch-fresh-process",
                    "sessionId": advanced["session"]["sessionId"],
                    "expectedSnapshotDigest": advanced["session"]["snapshotDigest"]
                }),
            ),
            &database,
        )
        .expect("resume watch");
        assert_eq!(resumed["session"], advanced["session"]);
        assert!(!advanced["events"].as_array().unwrap().is_empty());
        assert_eq!(resumed["events"], advanced["events"]);

        let mut current = resumed;
        while current["session"]["status"] != "complete" {
            current = execute(
                command(
                    "advance-live-game-session",
                    serde_json::json!({
                        "contractVersion": 1,
                        "requestId": format!(
                            "resume-watch-to-end-{}",
                            current["session"]["revealedEventCount"]
                        ),
                        "sessionId": current["session"]["sessionId"],
                        "expectedSnapshotDigest": current["session"]["snapshotDigest"],
                        "checkpointBatches": 16
                    }),
                ),
                &database,
            )
            .expect("advance resumed watch");
        }
        assert!(
            sim_world::SaveStore::open(&database)
                .expect("store")
                .load_live_session_checkpoint()
                .expect("checkpoint")
                .is_none(),
            "complete sessions are never checkpointed"
        );
        let finished = execute(
            command(
                "finish-live-game-session",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "resume-watch-finish",
                    "sessionId": current["session"]["sessionId"],
                    "expectedSnapshotDigest": current["session"]["snapshotDigest"]
                }),
            ),
            &database,
        )
        .expect("finish resumed watch");
        let game_id = finished["session"]["game"]["gameId"]
            .as_str()
            .expect("game id");
        assert!(
            sim_world::SaveStore::open(&database)
                .expect("store")
                .load_detailed_game(game_id)
                .expect("detailed game")
                .is_some()
        );

        simulate_fresh_process(&database);
        let mut store = sim_world::SaveStore::open(&database).expect("store");
        store
            .replace_live_session_checkpoint(None, &checkpoint)
            .expect("simulate checkpoint left after committed finalization");
        drop(store);
        let stale_resume = execute(
            command(
                "resume-live-game-session",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "resume-watch-stale-final",
                    "sessionId": checkpoint.session_id,
                    "expectedSnapshotDigest": checkpoint.snapshot_digest
                }),
            ),
            &database,
        )
        .expect_err("finalized game cannot resume");
        assert_eq!(stale_resume.code(), "conflict");
        assert!(
            sim_world::SaveStore::open(&database)
                .expect("store")
                .load_live_session_checkpoint()
                .expect("checkpoint")
                .is_none(),
            "valid stale checkpoint is removed after finalization"
        );
    }

    #[test]
    fn persisted_live_coach_command_ids_survive_resume() {
        let directory = tempdir().expect("temporary directory");
        let database = directory.path().join("resume-live-coach.sqlite");
        let (program_id, game_id) = create_due_game(&database, 6_302);
        let mut current = execute(
            command(
                "start-live-game-session",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "resume-coach-start",
                    "programId": program_id,
                    "gameId": game_id,
                    "mode": "liveCoach"
                }),
            ),
            &database,
        )
        .expect("start live coach");
        while current["session"]["status"] != "awaitingCommand" {
            current = execute(
                command(
                    "advance-live-game-session",
                    serde_json::json!({
                        "contractVersion": 1,
                        "requestId": format!(
                            "resume-coach-advance-{}",
                            current["session"]["revealedEventCount"]
                        ),
                        "sessionId": current["session"]["sessionId"],
                        "expectedSnapshotDigest": current["session"]["snapshotDigest"],
                        "checkpointBatches": 16
                    }),
                ),
                &database,
            )
            .expect("advance live coach");
        }
        let side = if current["session"]["home"]["programId"] == program_id {
            "home"
        } else {
            "away"
        };
        let pace = if current["session"][side]["strategy"]["pace"] == "fast" {
            "balanced"
        } else {
            "fast"
        };
        let revealed = current["session"]["revealedEventCount"].clone();
        current = execute(
            command(
                "apply-live-game-command",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "resume-coach-tempo",
                    "sessionId": current["session"]["sessionId"],
                    "expectedSnapshotDigest": current["session"]["snapshotDigest"],
                    "commandId": "persisted-tempo-command",
                    "command": {"kind": "setTempo", "pace": pace}
                }),
            ),
            &database,
        )
        .expect("apply command");
        assert_eq!(current["session"][side]["strategy"]["pace"], pace);
        assert_eq!(current["session"]["revealedEventCount"], revealed);
        simulate_fresh_process(&database);
        let resumed = execute(
            command(
                "resume-live-game-session",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "resume-coach-fresh-process",
                    "sessionId": current["session"]["sessionId"],
                    "expectedSnapshotDigest": current["session"]["snapshotDigest"]
                }),
            ),
            &database,
        )
        .expect("resume live coach");
        assert_eq!(resumed["session"], current["session"]);
        let replay = execute(
            command(
                "apply-live-game-command",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": "resume-coach-replay",
                    "sessionId": resumed["session"]["sessionId"],
                    "expectedSnapshotDigest": resumed["session"]["snapshotDigest"],
                    "commandId": "persisted-tempo-command",
                    "command": {"kind": "setTempo", "pace": "deliberate"}
                }),
            ),
            &database,
        )
        .expect_err("command id remains idempotent after resume");
        assert_eq!(replay.code(), "conflict");
    }
}
