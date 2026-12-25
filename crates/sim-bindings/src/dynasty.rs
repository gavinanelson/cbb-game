use std::collections::BTreeMap;
use std::path::Path;

use crate::Result as BoundaryResult;
#[cfg(not(target_os = "android"))]
use napi::{Env, Task, bindgen_prelude::AsyncTask};
#[cfg(not(target_os = "android"))]
use napi_derive::napi;
use serde::{Deserialize, Serialize};
use sim_careers::project_player_careers_onto_basketball;
use sim_development::project_development_program_onto_basketball;
use sim_models::{
    Availability, ClassYear, EligibilityStatus, GameStatus, Player, PlayerAttributes, PlayerId,
    PollKind, Position, PositionMinutes, ProgramId, ProgramIdentity, RotationAssignment,
    RotationPlan, SeasonPhase, SeasonSnapshot, VenueType, WorldSnapshot,
};
#[cfg(test)]
use sim_models::{GameId, ScheduledGame};
#[cfg(test)]
use sim_orchestrator::build_postseason_boundary_input;
use sim_orchestrator::{
    DomainKind, PersistedSeasonBoundary, advance_persisted_season_boundary_with_programs,
    attach_persisted_careers_boundary, attach_persisted_development_boundary,
    attach_persisted_economy_boundary, create_persisted_season_boundary,
    refresh_persisted_careers_boundary, refresh_persisted_recruiting_boundary,
    validate_persisted_season_boundary,
};
#[cfg(test)]
use sim_postseason::{
    ArchivedGameResult, ConferenceTournamentBracket, ConferenceTournamentFormat,
    ConferenceTournamentInput, ConferenceTournamentSeed, ExplanationFactor, FactKind,
    ProgramSeasonAggregate, Score as PostseasonScore, SeasonArchiveInput, SelectionInput,
    StoredFact, TournamentGameResult, TournamentKind, apply_conference_tournament_results,
    apply_tournament_results, archive_season, build_conference_tournament, build_national_bracket,
    build_secondary_bracket, ready_conference_games, ready_games, resolved_conference_participants,
    resolved_participants, run_selection,
};
use sim_postseason::{
    AwardKind, HistoricalEntity, HistoryStore, POSTSEASON_SCHEMA_VERSION, PostseasonBracket,
    Region, SeasonArchive, SlotSource, TournamentRound, TournamentStatus, verify_history_digest,
};
use sim_programs::{DynastyMode as ProgramsDynastyMode, initialize_production_programs};
use sim_storage::DatabaseLease;
use sim_world::{
    AuthoritativeSaveSnapshot, DynastyControlRecord, LeagueMemoryAuthority, LeagueMemoryEventKind,
    LeagueMemoryPage, OrchestrationCheckpointRecord, PersistenceError, PostseasonHistoryRecord,
    SaveStore, ScheduledGameResult, conference_standings, create_authoritative_save_snapshot,
    generate_season_snapshot, repair_rotation, rollover_basketball_snapshot,
    rollover_world_to_next_season,
};

#[cfg(test)]
use crate::live_game::build_authoritative_game_input;
use crate::live_game::{AuthoritativeTeamIndex, build_authoritative_game_input_indexed};
use crate::postseason_progress::{
    PendingPostseasonGame, PendingTournamentKind, PostseasonAdvance, PostseasonProgressError,
    advance_postseason_progress, initialize_postseason_progress, progress_from_record,
    progress_to_record,
};
#[cfg(test)]
use crate::season_awards::{SeasonAwardContext, build_season_awards};
#[cfg(test)]
use crate::season_records::build_season_records;
use crate::{boundary_error, validate_database_path, validate_json_size};

const CONTRACT_VERSION: u16 = 1;
const MAX_REQUEST_ID_BYTES: usize = 128;

#[cfg(not(target_os = "android"))]
#[napi(js_name = "executeDynastyCommand")]
pub fn execute_dynasty_command(
    input_json: String,
    database_path: String,
) -> AsyncTask<ExecuteDynastyTask> {
    AsyncTask::new(ExecuteDynastyTask {
        input_json,
        database_path,
    })
}

#[cfg(not(target_os = "android"))]
pub struct ExecuteDynastyTask {
    input_json: String,
    database_path: String,
}

#[cfg(not(target_os = "android"))]
impl Task for ExecuteDynastyTask {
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
    let command = serde_json::from_str::<DynastyCommand>(input_json)
        .map_err(|error| boundary_error("Invalid dynasty command", error))?;
    let response = match execute(command, Path::new(database_path)) {
        Ok(result) => NativeOutcome::success(result),
        Err(error) => NativeOutcome::failure(error.code()),
    };
    let output = serde_json::to_string(&response)
        .map_err(|error| boundary_error("Could not encode dynasty result", error))?;
    validate_json_size(&output)?;
    Ok(output)
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
enum DynastyCommand {
    CreateDynasty {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: CreateDynastyRequest,
    },
    ConfigureDynastyControl {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: ConfigureDynastyControlRequest,
    },
    LoadDynastySummary {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: BasicRequest,
    },
    LoadWeekDashboard {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: ProgramRequest,
    },
    LoadLeagueSnapshot {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: BasicRequest,
    },
    SyncLeagueMemory {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: SyncLeagueMemoryRequest,
    },
    LoadLeagueMemoryPage {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: LoadLeagueMemoryPageRequest,
    },
    SetLeagueMemoryRead {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: SetLeagueMemoryReadRequest,
    },
    LoadPostseasonHistory {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: LoadPostseasonHistoryRequest,
    },
    ListPrograms {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: BasicRequest,
    },
    GetProgramRoster {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: RequiredProgramRequest,
    },
    UpdateProgramRotation {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: UpdateRotationRequest,
    },
    AdvanceCalendar {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: ProgramRequest,
    },
    InitializeOrchestration {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: BasicRequest,
    },
    LoadOrchestration {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: BasicRequest,
    },
    AdvanceOrchestrationWindow {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: AdvanceOrchestrationWindowRequest,
    },
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BasicRequest {
    contract_version: u16,
    request_id: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SyncLeagueMemoryRequest {
    contract_version: u16,
    request_id: String,
    expected_revision: Option<u64>,
    expected_digest: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SetLeagueMemoryReadRequest {
    contract_version: u16,
    request_id: String,
    expected_revision: u64,
    expected_digest: String,
    event_id: String,
    read: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct LoadLeagueMemoryPageRequest {
    contract_version: u16,
    request_id: String,
    season_id: Option<String>,
    kind: Option<LeagueMemoryEventKind>,
    cursor: Option<String>,
    #[serde(default = "default_league_memory_page_limit")]
    limit: u16,
}

const fn default_league_memory_page_limit() -> u16 {
    100
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProgramRequest {
    contract_version: u16,
    request_id: String,
    program_id: Option<ProgramId>,
    offseason_action: Option<OffseasonAction>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
enum OffseasonAction {
    Review,
    Commit,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct LoadPostseasonHistoryRequest {
    contract_version: u16,
    request_id: String,
    season_id: Option<sim_models::SeasonId>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RequiredProgramRequest {
    #[serde(default)]
    include_lineups: bool,
    #[serde(default)]
    include_scouting: bool,
    contract_version: u16,
    request_id: String,
    program_id: ProgramId,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
enum DynastyMode {
    Program,
    Coach,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CreateRules {
    preset: String,
    start_season: u16,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CreateDynastyRequest {
    contract_version: u16,
    request_id: String,
    mode: DynastyMode,
    seed: String,
    rules: CreateRules,
    program_id: Option<ProgramId>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ConfigureDynastyControlRequest {
    contract_version: u16,
    request_id: String,
    mode: DynastyMode,
    program_id: ProgramId,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RotationPositionMinutesInput {
    position: Position,
    minutes: u16,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RotationAssignmentInput {
    player_id: PlayerId,
    position_minutes: Vec<RotationPositionMinutesInput>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct UpdateRotationRequest {
    contract_version: u16,
    request_id: String,
    program_id: ProgramId,
    expected_revision: u64,
    assignments: Vec<RotationAssignmentInput>,
    coaching: Option<sim_models::RotationCoaching>,
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "kebab-case")]
enum OrchestrationCheckpointAction {
    Continue,
    Cancel,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AdvanceOrchestrationWindowRequest {
    contract_version: u16,
    request_id: String,
    expected_checkpoint_digest: String,
    days: u16,
    checkpoint_action: OrchestrationCheckpointAction,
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
    const fn success(result: serde_json::Value) -> Self {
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
pub(crate) enum DynastyError {
    NotFound,
    Conflict,
    Validation,
    FutureSchema,
    Cancelled,
    Native,
}

impl DynastyError {
    const fn code(&self) -> &'static str {
        match self {
            Self::NotFound => "not-found",
            Self::Conflict => "conflict",
            Self::Validation => "validation-failed",
            Self::FutureSchema => "future-schema",
            Self::Cancelled => "cancelled",
            Self::Native => "native-failure",
        }
    }
}

impl From<PersistenceError> for DynastyError {
    fn from(error: PersistenceError) -> Self {
        match error {
            PersistenceError::WorldAlreadyExists
            | PersistenceError::BasketballRevisionConflict
            | PersistenceError::WorldRevisionConflict
            | PersistenceError::SeasonRevisionConflict
            | PersistenceError::OrchestrationRevisionConflict
            | PersistenceError::ProgramsAlreadyExists
            | PersistenceError::ProgramsRevisionConflict
            | PersistenceError::ProgramsRequestConflict
            | PersistenceError::PostseasonProgressRevisionConflict
            | PersistenceError::PostseasonProgressRequestConflict
            | PersistenceError::LeagueMemoryRevisionConflict
            | PersistenceError::LeagueMemoryRequestConflict => Self::Conflict,
            PersistenceError::WorldNotFound
            | PersistenceError::BasketballNotFound
            | PersistenceError::SeasonNotFound
            | PersistenceError::OrchestrationNotFound
            | PersistenceError::ProgramsNotFound
            | PersistenceError::LeagueMemoryNotFound
            | PersistenceError::RotationProgramNotFound(_) => Self::NotFound,
            PersistenceError::InvalidBasketballState(_)
            | PersistenceError::InvalidOrchestrationBoundary(_)
            | PersistenceError::OrchestrationDigestMismatch
            | PersistenceError::InvalidProgramsState(_)
            | PersistenceError::ProgramsDigestMismatch
            | PersistenceError::PostseasonProgressDigestMismatch
            | PersistenceError::InvalidPostseasonProgress(_)
            | PersistenceError::LeagueMemoryDigestMismatch
            | PersistenceError::InvalidLeagueMemoryState(_) => Self::Validation,
            PersistenceError::FutureSchema(_) => Self::FutureSchema,
            PersistenceError::OrchestrationCancelled
            | PersistenceError::SeasonRolloverCancelled
            | PersistenceError::PostseasonProgressCancelled => Self::Cancelled,
            _ => Self::Native,
        }
    }
}

impl From<PostseasonProgressError> for DynastyError {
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

impl From<serde_json::Error> for DynastyError {
    fn from(error: serde_json::Error) -> Self {
        let _ = error;
        Self::Native
    }
}

fn execute(
    command: DynastyCommand,
    database_path: &Path,
) -> Result<serde_json::Value, DynastyError> {
    let _lease =
        DatabaseLease::acquire_authorized(database_path).map_err(|_| DynastyError::Conflict)?;
    match command {
        DynastyCommand::CreateDynasty {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            let seed = parse_seed(&request.seed)?;
            let mut store = SaveStore::open(database_path)?;
            let world = match request.rules.preset.as_str() {
                "coastline-v1" => store.create_generated_world(seed, request.rules.start_season)?,
                "division-one-2026" if request.rules.start_season == 2026 => {
                    store.create_division_one_world(seed)?
                }
                _ => return Err(DynastyError::Validation),
            };
            if let Some(program_id) = request.program_id.as_ref() {
                configure_dynasty_control(
                    &mut store,
                    &request.request_id,
                    request.mode,
                    program_id,
                )?;
            }
            let save = store.load_authoritative_save_snapshot()?;
            let season = store
                .load_season_snapshot()?
                .ok_or(DynastyError::NotFound)?;
            let control = load_dynasty_control(&store)?;
            let default_program = control_program(&world, &control)?;
            encode(&CreateDynastyResult {
                contract_version: CONTRACT_VERSION,
                request_id: request.request_id,
                mode: request.mode,
                summary: build_summary(&save, &season, default_program, control),
            })
        }
        DynastyCommand::ConfigureDynastyControl {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            let mut store = SaveStore::open(database_path)?;
            let control = configure_dynasty_control(
                &mut store,
                &request.request_id,
                request.mode,
                &request.program_id,
            )?;
            let (save, season) = load_save(&store)?;
            let program_id = control_program(&save.world, &control)?;
            encode(&LoadDynastySummaryResult {
                contract_version: CONTRACT_VERSION,
                request_id: request.request_id,
                summary: build_summary(&save, &season, program_id, control),
            })
        }
        DynastyCommand::LoadDynastySummary {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            let store = SaveStore::open(database_path)?;
            let (save, season) = load_save(&store)?;
            let control = load_dynasty_control(&store)?;
            let default_program = control_program(&save.world, &control)?;
            encode(&LoadDynastySummaryResult {
                contract_version: CONTRACT_VERSION,
                request_id: request.request_id,
                summary: build_summary(&save, &season, default_program, control),
            })
        }
        DynastyCommand::LoadWeekDashboard {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            let store = SaveStore::open(database_path)?;
            let (save, season) = load_save(&store)?;
            let control = load_dynasty_control(&store)?;
            let program_id = choose_program(&save.world, request.program_id.as_ref())?;
            encode(&LoadWeekDashboardResult {
                contract_version: CONTRACT_VERSION,
                request_id: request.request_id,
                dashboard: saved_dashboard(&store, &save, &season, program_id, control)?,
            })
        }
        DynastyCommand::LoadLeagueSnapshot {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            let store = SaveStore::open(database_path)?;
            let (save, season) = load_save(&store)?;
            let control = load_dynasty_control(&store)?;
            encode(&LoadLeagueSnapshotResult {
                contract_version: CONTRACT_VERSION,
                request_id: request.request_id,
                league: build_league_snapshot(&save, &season, control)?,
            })
        }
        DynastyCommand::SyncLeagueMemory {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            if request.expected_revision.is_some() != request.expected_digest.is_some() {
                return Err(DynastyError::Validation);
            }
            let request_hash = league_memory_request_hash(&request)?;
            let mut store = SaveStore::open(database_path)?;
            let persisted = store.sync_league_memory(
                &request.request_id,
                &request_hash,
                request.expected_revision,
                request.expected_digest.as_deref(),
            )?;
            encode(&LeagueMemoryCommandResult {
                contract_version: CONTRACT_VERSION,
                request_id: request.request_id,
                idempotent_replay: persisted.idempotent_replay,
                authority: persisted.authority,
            })
        }
        DynastyCommand::LoadLeagueMemoryPage {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            let store = SaveStore::open(database_path)?;
            let page = store.load_league_memory_page(
                request.season_id.as_deref(),
                request.kind,
                request.cursor.as_deref(),
                request.limit,
            )?;
            encode(&LoadLeagueMemoryPageResult {
                contract_version: CONTRACT_VERSION,
                request_id: request.request_id,
                page,
            })
        }
        DynastyCommand::SetLeagueMemoryRead {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            let request_hash = league_memory_request_hash(&request)?;
            let mut store = SaveStore::open(database_path)?;
            let persisted = store.set_league_memory_read(
                &request.request_id,
                &request_hash,
                request.expected_revision,
                &request.expected_digest,
                &request.event_id,
                request.read,
            )?;
            encode(&LeagueMemoryCommandResult {
                contract_version: CONTRACT_VERSION,
                request_id: request.request_id,
                idempotent_replay: persisted.idempotent_replay,
                authority: persisted.authority,
            })
        }
        DynastyCommand::LoadPostseasonHistory {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            let store = SaveStore::open(database_path)?;
            let (save, mut season) = load_save(&store)?;
            let control = load_dynasty_control(&store)?;
            let program_id = control_program(&save.world, &control)?.clone();
            let history = load_history_store(&store)?;
            let selected_current = request
                .season_id
                .as_ref()
                .is_some_and(|season_id| season_id == &season.season_id);
            let selected = match request.season_id.as_ref() {
                Some(_) if selected_current => None,
                Some(season_id) => Some(
                    history
                        .archives
                        .iter()
                        .find(|archive| &archive.season_id == season_id)
                        .ok_or(DynastyError::NotFound)?,
                ),
                None => history.archives.last(),
            };
            let progress = if request.season_id.is_none() || selected_current {
                store
                    .load_postseason_progress()?
                    .map(|record| progress_from_record(&record, &save, &season))
                    .transpose()?
            } else {
                None
            };
            // The Tournament workspace follows this season even if the
            // history detail defaults to last year's archive.
            let division_one = save.world.ruleset.id.as_str() == "rul_20262027";
            let archive = if division_one && request.season_id.is_none() {
                None
            } else {
                selected
            };
            let mut tournament =
                build_tournament_history(&save, &season, &program_id, archive, progress.as_ref());
            if division_one && archive.is_none() && tournament.get("selectionSnapshot").is_none() {
                let mut forecast = crate::bracketology::forecast(
                    &season,
                    &save.world.save_seed,
                    progress.as_ref(),
                )
                .map_err(|_| DynastyError::Validation)?;
                prune_json_nulls(&mut forecast);
                tournament["projection"] = forecast;
            }
            // Enrich this read-only view. Tournament finals do not belong to
            // the persisted regular-season standings or schedule.
            if let Some(progress) = &progress {
                let games =
                    crate::postseason_progress::controlled_postseason_games(progress, &save)?;
                if let Some(entry) = season
                    .standings
                    .entries
                    .iter_mut()
                    .find(|e| e.program_id == program_id)
                {
                    for game in &games {
                        if let Some(result) = &game.result {
                            let won = (result.home_score > result.away_score)
                                == (game.home_program_id == program_id);
                            entry.wins += u16::from(won);
                            entry.losses += u16::from(!won);
                        }
                    }
                }
                season.schedule.games.extend(games);
            }
            encode(&LoadPostseasonHistoryResult {
                contract_version: CONTRACT_VERSION,
                request_id: request.request_id,
                tournament,
                history_index: build_history_index(&save, &season, &program_id, &history),
                selected_season: if selected_current {
                    Some(build_current_history_season_detail(&season, &program_id))
                } else {
                    selected.map(|archive| build_history_season_detail(archive, &program_id, &save))
                },
            })
        }
        DynastyCommand::ListPrograms {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            let store = SaveStore::open(database_path)?;
            let save = store.load_authoritative_save_snapshot()?;
            let presentation = store.load_editor_pack_presentation_for_world(&save.world)?;
            let prestiges = program_prestige_map(&store, &save)?;
            encode(&ListProgramsResult {
                contract_version: CONTRACT_VERSION,
                request_id: request.request_id,
                programs: build_programs_with_universe(&save, &presentation.universe, &prestiges),
            })
        }
        DynastyCommand::GetProgramRoster {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            let store = SaveStore::open(database_path)?;
            let (save, season) = load_save(&store)?;
            let control = load_dynasty_control(&store)?;
            let presentation = store.load_editor_pack_presentation_for_world(&save.world)?;
            let mut roster = build_roster(
                &save,
                &season,
                &presentation.universe,
                &request.program_id,
                control,
            )?;
            if request.include_scouting {
                let id = &request.program_id;
                let school = store.load_scouted_institution(id.as_str())?;
                let coach_id = match &school {
                    Some(institution) => institution.head_coach_id.as_deref(),
                    None => save
                        .basketball
                        .rosters
                        .iter()
                        .find(|r| &r.program_id == id)
                        .map(|r| r.head_coach_id.as_str()),
                };
                let coach = save
                    .basketball
                    .coaches
                    .iter()
                    .find(|c| Some(c.id.as_str()) == coach_id)
                    .map(|c| {
                        serde_json::json!({
                            "id": c.id, "name": format!("{} {}", c.first_name, c.last_name),
                            "offense": c.preferred_offense, "defense": c.preferred_defense,
                            "pace": c.pace_preference,
                            "ratings": {
                                "offense": c.attributes.offensive_coaching,
                                "defense": c.attributes.defensive_coaching,
                                "development": c.attributes.player_development,
                                "recruiting": c.attributes.recruiting_relationships,
                                "evaluation": c.attributes.talent_evaluation,
                                "gameManagement": c.attributes.game_management
                            }
                        })
                    });
                let history = load_history_store(&store)?;
                let seasons = history
                    .archives
                    .iter()
                    .rev()
                    .filter_map(|archive| scouting_season(archive, id))
                    .collect::<Vec<_>>();
                // Use the current team sheet even for schools outside the weekly top 25.
                let quadrants = sim_world::rankings::season_sheets(&season, season.current_day)
                    .into_iter()
                    .find(|sheet| &sheet.resume.program_id == id)
                    .map(|sheet| sheet.evidence.quadrants);
                roster.scouting = Some(serde_json::json!({
                    "coach": coach, "seasons": seasons,
                    "boxScoreIds": store.load_detailed_game_ids(None)?,
                    "quadrants": quadrants,
                    "school": school.map(|s| serde_json::json!({
                        "prestige": s.reputation.historical_prestige,
                        "facilities": s.facilities.values().map(|f| serde_json::json!({
                            "category": f.category, "level": f.level
                        })).collect::<Vec<_>>()
                    }))
                }));
                for player in &mut roster.players {
                    player.skills = save
                        .basketball
                        .players
                        .iter()
                        .find(|p| p.id.as_str() == player.id)
                        .map(|p| p.attributes.clone());
                }
            }
            if request.include_lineups {
                roster.season_lineups = Some(crate::rotation_results::season_lineups(
                    &store,
                    &season,
                    &request.program_id,
                )?);
            }
            encode(&GetProgramRosterResult {
                contract_version: CONTRACT_VERSION,
                request_id: request.request_id,
                roster,
            })
        }
        DynastyCommand::UpdateProgramRotation {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            if request.assignments.len() > 32
                || request.assignments.iter().any(|a| {
                    a.position_minutes.len() > 5
                        || a.position_minutes
                            .iter()
                            .any(|m| !(1..=40).contains(&m.minutes))
                })
            {
                return Err(DynastyError::Validation);
            }
            let assignments = request
                .assignments
                .into_iter()
                .map(|assignment| {
                    let position_minutes = assignment
                        .position_minutes
                        .into_iter()
                        .map(|minutes| PositionMinutes {
                            position: minutes.position,
                            minutes: minutes.minutes,
                        })
                        .collect::<Vec<_>>();
                    let total_minutes =
                        position_minutes.iter().map(|minutes| minutes.minutes).sum();
                    RotationAssignment {
                        player_id: assignment.player_id,
                        position_minutes,
                        total_minutes,
                    }
                })
                .collect();
            let rotation = RotationPlan {
                coaching: request.coaching,
                schema_version: sim_models::ROTATION_SCHEMA_VERSION,
                program_id: request.program_id.clone(),
                regulation_minutes: 40,
                assignments,
            };
            let mut store = SaveStore::open(database_path)?;
            // A resumed game verifies its initial rotation against the save.
            // Do not strand a live checkpoint by changing that input midgame.
            if store.load_live_session_checkpoint()?.is_some() {
                return Err(DynastyError::Conflict);
            }
            let mut save = store.update_program_rotation(request.expected_revision, rotation)?;
            project_development_onto_save(&store, &mut save)?;
            let season = store
                .load_season_snapshot()?
                .ok_or(DynastyError::NotFound)?;
            let control = load_dynasty_control(&store)?;
            let presentation = store.load_editor_pack_presentation_for_world(&save.world)?;
            encode(&UpdateProgramRotationResult {
                contract_version: CONTRACT_VERSION,
                request_id: request.request_id,
                roster: build_roster(
                    &save,
                    &season,
                    &presentation.universe,
                    &request.program_id,
                    control,
                )?,
            })
        }
        DynastyCommand::AdvanceCalendar {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            let mut store = SaveStore::open(database_path)?;
            let (save, season) = load_save(&store)?;
            let control = load_dynasty_control(&store)?;
            let program_id = choose_program(&save.world, request.program_id.as_ref())?.clone();
            let offseason_action = request.offseason_action;
            let from_day = save.world.calendar.day_of_season;
            let due_game = season
                .schedule
                .games
                .iter()
                .filter(|game| {
                    game.status == GameStatus::Scheduled
                        && game.day <= from_day
                        && (game.home_program_id == program_id
                            || game.away_program_id == program_id)
                })
                .min_by_key(|game| (game.day, game.id.clone()));
            if let Some(game) = due_game {
                let target_day = from_day;
                let stopped_for = AdvanceStop::ScheduledGame;
                let blocked_by_game_id = Some(game.id.to_string());
                let results = simulate_national_slate(&save, &season, &program_id, target_day)?;
                if !results.is_empty() {
                    persist_calendar_and_slate(
                        &mut store,
                        &save,
                        &season,
                        0,
                        &results,
                        &request.request_id,
                    )?;
                }
                let (updated_save, updated_season) = load_save(&store)?;
                return encode(&AdvanceCalendarResult {
                    contract_version: CONTRACT_VERSION,
                    request_id: request.request_id,
                    advanced: false,
                    from_day,
                    to_day: target_day,
                    stopped_for,
                    blocked_by_game_id,
                    pending_postseason_game: None,
                    offseason_review: None,
                    dashboard: build_dashboard(
                        &updated_save,
                        &updated_season,
                        &program_id,
                        control,
                    )?,
                    season_transition: None,
                });
            }

            let season_end = sim_world::postseason_checkpoint(&save.world);
            let (target_day, mut stopped_for, mut blocked_by_game_id) =
                next_calendar_stop(&save, &season, &program_id);
            if target_day <= from_day {
                if from_day == season_end {
                    let results = simulate_national_slate(&save, &season, &program_id, from_day)?;
                    if !results.is_empty() {
                        persist_calendar_and_slate(
                            &mut store,
                            &save,
                            &season,
                            0,
                            &results,
                            &request.request_id,
                        )?;
                    }
                    let (updated_save, updated_season) = load_save(&store)?;
                    let season_end_advance = rollover_completed_season(
                        &mut store,
                        &updated_save,
                        &updated_season,
                        &program_id,
                        &request.request_id,
                        offseason_action,
                        false,
                    )?;
                    return match season_end_advance {
                        SeasonEndAdvance::PostseasonGame(pending) => {
                            let (pending_save, pending_season) = load_save(&store)?;
                            encode(&AdvanceCalendarResult {
                                contract_version: CONTRACT_VERSION,
                                request_id: request.request_id,
                                advanced: false,
                                from_day,
                                to_day: from_day,
                                stopped_for: AdvanceStop::PostseasonGame,
                                blocked_by_game_id: Some(pending.source_game_id.to_string()),
                                pending_postseason_game: Some(postseason_game_view(&pending)),
                                offseason_review: None,
                                dashboard: saved_dashboard(
                                    &store,
                                    &pending_save,
                                    &pending_season,
                                    &program_id,
                                    control,
                                )?,
                                season_transition: None,
                            })
                        }
                        SeasonEndAdvance::OffseasonReview(review) => {
                            let (review_save, review_season) = load_save(&store)?;
                            encode(&AdvanceCalendarResult {
                                contract_version: CONTRACT_VERSION,
                                request_id: request.request_id,
                                advanced: false,
                                from_day,
                                to_day: from_day,
                                stopped_for: AdvanceStop::OffseasonReview,
                                blocked_by_game_id: None,
                                pending_postseason_game: None,
                                offseason_review: Some(review),
                                dashboard: saved_dashboard(
                                    &store,
                                    &review_save,
                                    &review_season,
                                    &program_id,
                                    control,
                                )?,
                                season_transition: None,
                            })
                        }
                        SeasonEndAdvance::Transition {
                            save: next_save,
                            season: next_season,
                            control: next_control,
                            transition: season_transition,
                        } => encode(&AdvanceCalendarResult {
                            contract_version: CONTRACT_VERSION,
                            request_id: request.request_id,
                            advanced: true,
                            from_day,
                            to_day: next_save.world.calendar.day_of_season,
                            stopped_for: AdvanceStop::SeasonTransition,
                            blocked_by_game_id: None,
                            pending_postseason_game: None,
                            offseason_review: None,
                            dashboard: build_dashboard(
                                &next_save,
                                &next_season,
                                &program_id,
                                next_control,
                            )?,
                            season_transition: Some(season_transition),
                        }),
                    };
                }
                return Err(DynastyError::Validation);
            }
            let results = simulate_national_slate(&save, &season, &program_id, target_day)?;
            persist_calendar_and_slate(
                &mut store,
                &save,
                &season,
                target_day - from_day,
                &results,
                &request.request_id,
            )?;
            let (updated_save, updated_season) = load_save(&store)?;
            let dashboard = build_dashboard(&updated_save, &updated_season, &program_id, control)?;
            if let Some(id) = &dashboard.advance_blocked_by_game_id {
                stopped_for = AdvanceStop::ScheduledGame;
                blocked_by_game_id = Some(id.clone());
            }
            encode(&AdvanceCalendarResult {
                contract_version: CONTRACT_VERSION,
                request_id: request.request_id,
                advanced: true,
                from_day,
                to_day: target_day,
                stopped_for,
                blocked_by_game_id,
                pending_postseason_game: None,
                offseason_review: None,
                dashboard,
                season_transition: None,
            })
        }
        DynastyCommand::InitializeOrchestration {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            let mut store = SaveStore::open(database_path)?;
            let boundary = if store.load_orchestration_checkpoint()?.is_some() {
                load_orchestration_boundary(&store)?.0
            } else {
                let world = store.load_world_snapshot()?.ok_or(DynastyError::NotFound)?;
                let season = store
                    .load_season_snapshot()?
                    .ok_or(DynastyError::NotFound)?;
                let boundary = create_persisted_season_boundary(&world, &season, 0, None)
                    .map_err(|_| DynastyError::Validation)?;
                let record = orchestration_record(&request.request_id, &boundary)?;
                store.initialize_orchestration_checkpoint(record)?;
                boundary
            };
            encode(&OrchestrationBoundaryResult {
                contract_version: CONTRACT_VERSION,
                request_id: request.request_id,
                boundary: orchestration_boundary_view(&boundary),
            })
        }
        DynastyCommand::LoadOrchestration {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            let store = SaveStore::open(database_path)?;
            let (boundary, _) = load_orchestration_boundary(&store)?;
            encode(&OrchestrationBoundaryResult {
                contract_version: CONTRACT_VERSION,
                request_id: request.request_id,
                boundary: orchestration_boundary_view(&boundary),
            })
        }
        DynastyCommand::AdvanceOrchestrationWindow {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            if !(1..=7).contains(&request.days)
                || !valid_digest(&request.expected_checkpoint_digest)
            {
                return Err(DynastyError::Validation);
            }
            let mut store = SaveStore::open(database_path)?;
            let (boundary, record) = load_orchestration_boundary(&store)?;
            let from_day = boundary.clock.day;
            if boundary.authoritative_digest != request.expected_checkpoint_digest {
                return Err(DynastyError::Conflict);
            }
            let target_day = from_day.saturating_add(request.days);
            let safe_window = boundary.clock.world_phase == SeasonPhase::Offseason
                && target_day < 120
                && target_day > from_day;
            if !safe_window {
                return encode(&AdvanceOrchestrationWindowResult {
                    contract_version: CONTRACT_VERSION,
                    request_id: request.request_id,
                    status: OrchestrationAdvanceStatus::Blocked,
                    from_day,
                    to_day: from_day,
                    boundary: orchestration_boundary_view(&boundary),
                });
            }

            let cancel = matches!(
                request.checkpoint_action,
                OrchestrationCheckpointAction::Cancel
            );
            let request_id = request.request_id.clone();
            let expected_digest = request.expected_checkpoint_digest.clone();
            let result = store.advance_season_days_with_orchestration(
                request.days,
                &expected_digest,
                cancel,
                |world, season, previous| {
                    let next = create_persisted_season_boundary(
                        world,
                        season,
                        previous.sequence.saturating_add(1),
                        Some(previous.checkpoint_digest.clone()),
                    )
                    .map_err(|error| error.to_string())?;
                    orchestration_record(&request_id, &next).map_err(|error| format!("{error:?}"))
                },
            );
            if cancel {
                if !matches!(result, Err(PersistenceError::OrchestrationCancelled)) {
                    return Err(result.err().map_or(DynastyError::Native, Into::into));
                }
                let (unchanged, unchanged_record) = load_orchestration_boundary(&store)?;
                if unchanged.authoritative_digest != boundary.authoritative_digest
                    || unchanged_record != record
                {
                    return Err(DynastyError::Native);
                }
                return encode(&AdvanceOrchestrationWindowResult {
                    contract_version: CONTRACT_VERSION,
                    request_id: request.request_id,
                    status: OrchestrationAdvanceStatus::Cancelled,
                    from_day,
                    to_day: from_day,
                    boundary: orchestration_boundary_view(&unchanged),
                });
            }
            let (_, checkpoint) = result?;
            let world = store.load_world_snapshot()?.ok_or(DynastyError::NotFound)?;
            let season = store
                .load_season_snapshot()?
                .ok_or(DynastyError::NotFound)?;
            let next: PersistedSeasonBoundary = serde_json::from_str(&checkpoint.payload_json)?;
            validate_persisted_season_boundary(&next, &world, &season)
                .map_err(|_| DynastyError::Validation)?;
            encode(&AdvanceOrchestrationWindowResult {
                contract_version: CONTRACT_VERSION,
                request_id: request.request_id,
                status: OrchestrationAdvanceStatus::Applied,
                from_day,
                to_day: next.clock.day,
                boundary: orchestration_boundary_view(&next),
            })
        }
    }
}

#[cfg(test)]
struct CompletedSeason {
    history: HistoryStore,
    archive_digest: String,
    national_champion_id: ProgramId,
    secondary_champion_id: ProgramId,
    postseason_games_simulated: usize,
}

#[derive(Debug)]
enum SeasonEndAdvance {
    PostseasonGame(PendingPostseasonGame),
    OffseasonReview(OffseasonReviewView),
    Transition {
        save: Box<AuthoritativeSaveSnapshot>,
        season: Box<SeasonSnapshot>,
        control: DynastyControlView,
        transition: SeasonTransitionView,
    },
}

#[allow(clippy::too_many_arguments)]
fn rollover_completed_season(
    store: &mut SaveStore,
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
    program_id: &ProgramId,
    request_id: &str,
    offseason_action: Option<OffseasonAction>,
    cancel_before_commit: bool,
) -> Result<SeasonEndAdvance, DynastyError> {
    let stored_history = store.load_postseason_history()?;
    let previous_history = match stored_history.as_ref() {
        Some(record) => {
            let history: HistoryStore = serde_json::from_str(&record.payload_json)?;
            if history.authoritative_digest != record.authoritative_digest
                || !verify_history_digest(&history)
            {
                return Err(DynastyError::Validation);
            }
            history
        }
        None => HistoryStore::default(),
    };
    let stored_progress = store.load_postseason_progress()?;
    let progress = match stored_progress.as_ref() {
        Some(record) => progress_from_record(record, save, season)?,
        None => initialize_postseason_progress(save, season, &previous_history, program_id)?,
    };
    let original_progress = progress.clone();
    let commit_offseason_review = stored_progress.is_some()
        && original_progress.phase == crate::postseason_progress::PostseasonPhase::OffseasonReview
        && offseason_action == Some(OffseasonAction::Commit);
    let completed = match advance_postseason_progress(
        save,
        season,
        progress,
        &previous_history,
        commit_offseason_review,
    )? {
        PostseasonAdvance::Pending(progress) => {
            if stored_progress.is_none() || progress != original_progress {
                let revision = stored_progress
                    .as_ref()
                    .map_or(0, |record| record.revision.saturating_add(1));
                let next = progress_to_record(&progress, revision)?;
                let checkpoint = store
                    .load_orchestration_checkpoint()?
                    .ok_or(DynastyError::NotFound)?;
                let operation = if stored_progress.is_some() {
                    "resume"
                } else {
                    "initialize"
                };
                let request_hash = postseason_progress_request_hash(
                    operation,
                    stored_progress.as_ref(),
                    &next,
                    &checkpoint.checkpoint_digest,
                )?;
                store.persist_postseason_progress_with_orchestration(
                    request_id,
                    operation,
                    &request_hash,
                    stored_progress.as_ref().map(|record| record.revision),
                    stored_progress
                        .as_ref()
                        .map(|record| record.authoritative_digest.as_str()),
                    &checkpoint.checkpoint_digest,
                    next,
                    cancel_before_commit,
                )?;
            }
            return Ok(SeasonEndAdvance::PostseasonGame(
                progress.pending_game.ok_or(DynastyError::Validation)?,
            ));
        }
        PostseasonAdvance::OffseasonReview(progress) => {
            if stored_progress.is_none() || progress != original_progress {
                let revision = stored_progress
                    .as_ref()
                    .map_or(0, |record| record.revision.saturating_add(1));
                let next = progress_to_record(&progress, revision)?;
                let checkpoint = store
                    .load_orchestration_checkpoint()?
                    .ok_or(DynastyError::NotFound)?;
                let operation = if stored_progress.is_some() {
                    "resume"
                } else {
                    "initialize"
                };
                let request_hash = postseason_progress_request_hash(
                    operation,
                    stored_progress.as_ref(),
                    &next,
                    &checkpoint.checkpoint_digest,
                )?;
                store.persist_postseason_progress_with_orchestration(
                    request_id,
                    operation,
                    &request_hash,
                    stored_progress.as_ref().map(|record| record.revision),
                    stored_progress
                        .as_ref()
                        .map(|record| record.authoritative_digest.as_str()),
                    &checkpoint.checkpoint_digest,
                    next,
                    cancel_before_commit,
                )?;
            }
            return Ok(SeasonEndAdvance::OffseasonReview(offseason_review_view(
                store, &progress,
            )?));
        }
        PostseasonAdvance::Complete(completed) => completed,
    };
    let next_world =
        rollover_world_to_next_season(&save.world).map_err(|_| DynastyError::Validation)?;
    let recruiting = store.load_recruiting_state()?;
    let next_basketball = rollover_basketball_snapshot(
        &save.basketball,
        &next_world.universe,
        &next_world.ruleset,
        parse_seed(&save.world.save_seed)?,
        next_world.calendar.season_year,
        recruiting.as_ref(),
    )
    .map_err(|_| DynastyError::Validation)?;
    let next_season =
        generate_season_snapshot(&next_world).map_err(|_| DynastyError::Validation)?;
    let previous_checkpoint = store
        .load_orchestration_checkpoint()?
        .ok_or(DynastyError::NotFound)?;
    let next_programs = store
        .preview_programs_season_rollover(&next_world, &next_basketball, &next_season)
        .map_err(|_| DynastyError::Validation)?;
    let next_economy = store
        .preview_economy_season_rollover(&next_world, &next_season)
        .map_err(|_| DynastyError::Validation)?;
    let next_development = store
        .preview_development_season_rollover(&next_world, &next_season, &next_basketball)
        .map_err(|_| DynastyError::Validation)?;
    let next_careers = store
        .preview_careers_season_rollover(&next_world, &next_basketball, &next_season)
        .map_err(|_| DynastyError::Validation)?;
    let mut rollover_boundary = create_persisted_season_boundary(
        &next_world,
        &next_season,
        previous_checkpoint.sequence.saturating_add(1),
        Some(previous_checkpoint.checkpoint_digest.clone()),
    )
    .map_err(|_| DynastyError::Validation)?;
    sim_orchestrator::attach_persisted_programs_boundary(&mut rollover_boundary, &next_programs)
        .map_err(|_| DynastyError::Validation)?;
    if let Some(economy) = &next_economy {
        sim_orchestrator::attach_persisted_economy_boundary(&mut rollover_boundary, economy)
            .map_err(|_| DynastyError::Validation)?;
    }
    if let Some(development) = &next_development {
        attach_persisted_development_boundary(&mut rollover_boundary, &development.index)
            .map_err(|_| DynastyError::Validation)?;
    }
    if let Some(careers) = &next_careers {
        attach_persisted_careers_boundary(&mut rollover_boundary, &careers.index)
            .map_err(|_| DynastyError::Validation)?;
    }
    let rollover_request_id = format!("season-rollover-{}", next_world.calendar.season_year);
    let rollover_checkpoint = orchestration_record(&rollover_request_id, &rollover_boundary)?;
    let history_digest = completed.history.authoritative_digest.clone();
    let history_record = PostseasonHistoryRecord {
        history_schema_version: POSTSEASON_SCHEMA_VERSION,
        revision: stored_history
            .as_ref()
            .map_or(0, |record| record.revision.saturating_add(1)),
        completed_season_year: season.season_year,
        authoritative_digest: history_digest.clone(),
        payload_json: serde_json::to_string(&completed.history)?,
    };
    let development_carried = next_development.is_some();
    let careers_carried = next_careers.is_some();
    let next_programs_index = store.complete_season_rollover(
        next_world.clone(),
        next_basketball,
        next_season,
        history_record,
        rollover_checkpoint,
        next_programs,
        next_economy,
        next_development,
        next_careers,
        cancel_before_commit,
    )?;

    let next_control = control_from_index(&next_programs_index);
    let (next_save, next_season) = load_save(store)?;
    let mut reset_domains = vec!["recruiting"];
    if !development_carried {
        reset_domains.push("development");
    }
    if !careers_carried {
        reset_domains.push("careers");
    }
    let transition = SeasonTransitionView {
        completed_season_id: season.season_id.to_string(),
        completed_season_year: season.season_year,
        archive_digest: completed.archive_digest,
        history_digest,
        national_champion_program_id: completed.national_champion_id.to_string(),
        secondary_champion_program_id: completed.secondary_champion_id.to_string(),
        postseason_games_simulated: completed.postseason_games_simulated,
        next_season_id: next_season.season_id.to_string(),
        next_season_year: next_season.season_year,
        reset_domains,
    };
    Ok(SeasonEndAdvance::Transition {
        save: Box::new(next_save),
        season: Box::new(next_season),
        control: next_control,
        transition,
    })
}

fn offseason_review_view(
    store: &SaveStore,
    progress: &crate::postseason_progress::PostseasonProgress,
) -> Result<OffseasonReviewView, DynastyError> {
    let national_champion_program_id = progress
        .national_bracket
        .as_ref()
        .and_then(|bracket| bracket.champion_id.as_ref())
        .ok_or(DynastyError::Validation)?
        .to_string();
    let secondary_champion_program_id = progress
        .secondary_bracket
        .as_ref()
        .and_then(|bracket| bracket.champion_id.as_ref())
        .ok_or(DynastyError::Validation)?
        .to_string();
    let postseason_games_simulated = progress
        .games
        .len()
        .checked_sub(progress.regular_game_count)
        .ok_or(DynastyError::Validation)?;
    let programs = store.load_programs_index()?.ok_or(DynastyError::NotFound)?;
    let development = store
        .load_development_state()?
        .map(|state| OffseasonDomainRef {
            revision: state.index.revision,
            digest: state.index.authoritative_digest,
        });
    let careers = store.load_careers_index()?.map(|index| OffseasonDomainRef {
        revision: index.revision,
        digest: index.authoritative_digest,
    });
    let domain_refs = OffseasonDomainRefs {
        recruiting: programs
            .orchestration_refs
            .recruiting
            .map(|reference| OffseasonDomainRef {
                revision: reference.revision,
                digest: reference.digest,
            }),
        economy: programs
            .orchestration_refs
            .economy
            .map(|reference| OffseasonDomainRef {
                revision: reference.revision,
                digest: reference.digest,
            }),
        development,
        careers,
        programs: OffseasonDomainRef {
            revision: programs.revision,
            digest: programs.authoritative_digest,
        },
    };
    Ok(OffseasonReviewView {
        season_id: progress.season_id.to_string(),
        season_year: progress.season_year,
        national_champion_program_id,
        secondary_champion_program_id,
        postseason_games_simulated,
        domain_refs,
        ready_to_commit: true,
    })
}

fn postseason_progress_request_hash(
    operation: &str,
    previous: Option<&sim_world::PostseasonProgressRecord>,
    next: &sim_world::PostseasonProgressRecord,
    checkpoint_digest: &str,
) -> Result<String, DynastyError> {
    let bytes = serde_json::to_vec(&(
        "cbb-dynasty/postseason-progress-request/v1",
        operation,
        previous.map(|record| (record.revision, record.authoritative_digest.as_str())),
        next.revision,
        &next.authoritative_digest,
        checkpoint_digest,
    ))?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

fn postseason_game_view(pending: &PendingPostseasonGame) -> PostseasonGameView {
    PostseasonGameView {
        tournament_kind: pending.tournament_kind,
        conference_id: pending.conference_id.as_ref().map(ToString::to_string),
        bracket_game_id: pending.bracket_game_id.clone(),
        game_id: pending.source_game_id.to_string(),
        home_program_id: pending.participants[0].to_string(),
        away_program_id: pending.participants[1].to_string(),
        day: pending.day,
    }
}

#[cfg(test)]
fn complete_postseason(
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
    previous_history: HistoryStore,
) -> Result<CompletedSeason, DynastyError> {
    if (!previous_history.archives.is_empty() && !verify_history_digest(&previous_history))
        || season
            .schedule
            .games
            .iter()
            .any(|game| game.status != GameStatus::Final)
    {
        return Err(DynastyError::Validation);
    }
    let boundary = build_postseason_boundary_input(&save.world, season)
        .map_err(|_| DynastyError::Validation)?;
    let mut game_counter = 0_u16;
    let mut games = boundary.game_results;
    let mut facts = boundary
        .facts
        .into_iter()
        .filter(|fact| fact.kind == FactKind::GameResult)
        .collect::<Vec<_>>();
    let regular_game_count = games.len();
    let mut automatic_bids = Vec::new();

    for format in &season.conference_formats {
        let standings = conference_standings(season, &format.conference_id);
        let input = ConferenceTournamentInput {
            schema_version: POSTSEASON_SCHEMA_VERSION,
            season_id: season.season_id.clone(),
            conference_id: format.conference_id.clone(),
            format: ConferenceTournamentFormat {
                participant_limit: u8::try_from(format.tournament.field_size)
                    .map_err(|_| DynastyError::Validation)?,
                neutral_site: format.tournament.neutral_site,
                automatic_bid: format.tournament.automatic_bid,
            },
            seeds: standings
                .iter()
                .take(usize::from(format.tournament.field_size))
                .enumerate()
                .map(|(index, standing)| {
                    let rank = u8::try_from(index + 1).map_err(|_| DynastyError::Validation)?;
                    let tiebreak = 1_000_u16.saturating_sub(
                        u16::try_from(index)
                            .map_err(|_| DynastyError::Validation)?
                            .saturating_mul(25),
                    );
                    Ok(ConferenceTournamentSeed {
                        program_id: standing.program_id.clone(),
                        regular_season_rank: rank,
                        conference_wins: standing.conference_wins,
                        conference_losses: standing.conference_losses,
                        tiebreak_score: postseason_score(tiebreak)?,
                        tiebreak_explanations: vec![ExplanationFactor {
                            code: "standings-tiebreak".to_owned(),
                            impact: 0,
                            summary:
                                "Conference record and configured tiebreakers determine this seed."
                                    .to_owned(),
                        }],
                    })
                })
                .collect::<Result<Vec<_>, DynastyError>>()?,
        };
        let bracket = build_conference_tournament(&input).map_err(|_| DynastyError::Validation)?;
        let completed = complete_conference_bracket(
            save,
            bracket,
            season.season_year,
            &mut game_counter,
            &mut games,
            &mut facts,
        )?;
        if let Some(bid) = completed.automatic_bid {
            facts.push(StoredFact {
                fact_id: bid.source_fact_id.clone(),
                season_id: season.season_id.clone(),
                kind: FactKind::ConferenceChampion,
                subjects: vec![HistoricalEntity::Program(bid.champion_id.clone())],
                numeric_value: None,
                summary: format!(
                    "{} won the {} conference tournament.",
                    bid.champion_id, bid.conference_id
                ),
            });
            automatic_bids.push(bid);
        }
    }
    automatic_bids.sort_by(|left, right| left.conference_id.cmp(&right.conference_id));

    let selection = run_selection(&SelectionInput {
        schema_version: POSTSEASON_SCHEMA_VERSION,
        save_seed: save.world.save_seed.clone(),
        season_id: season.season_id.clone(),
        national_field_size: boundary.selection.national_field_size,
        secondary_field_size: boundary.selection.secondary_field_size,
        criteria: boundary.selection.criteria,
        resumes: boundary.selection.resumes,
        automatic_bids,
    })
    .map_err(|_| DynastyError::Validation)?;
    let national = build_national_bracket(&selection).map_err(|_| DynastyError::Validation)?;
    let national = complete_national_bracket(
        save,
        national,
        season.season_year,
        &mut game_counter,
        &mut games,
        &mut facts,
    )?;
    let secondary = build_secondary_bracket(&selection).map_err(|_| DynastyError::Validation)?;
    let secondary = complete_national_bracket(
        save,
        secondary,
        season.season_year,
        &mut game_counter,
        &mut games,
        &mut facts,
    )?;
    for bracket in [&national, &secondary] {
        let champion = bracket
            .champion_id
            .clone()
            .ok_or(DynastyError::Validation)?;
        let tournament = match bracket.kind {
            TournamentKind::National => "national",
            TournamentKind::Secondary => "secondary",
        };
        facts.push(StoredFact {
            fact_id: format!("fact-{tournament}-{}-champion", season.season_year),
            season_id: season.season_id.clone(),
            kind: FactKind::TournamentChampion,
            subjects: vec![HistoricalEntity::Program(champion.clone())],
            numeric_value: None,
            summary: format!("{champion} won the {tournament} tournament."),
        });
    }

    games.sort_by(|left, right| left.game_id.cmp(&right.game_id));
    let aggregates = aggregate_archived_games(&games);
    let national_champion_id = national
        .champion_id
        .as_ref()
        .ok_or(DynastyError::Validation)?;
    let secondary_champion_id = secondary
        .champion_id
        .as_ref()
        .ok_or(DynastyError::Validation)?;
    let conference_champions = selection
        .automatic_bids
        .iter()
        .map(|bid| (bid.conference_id.clone(), bid.champion_id.clone()))
        .collect::<BTreeMap<_, _>>();
    let season_awards = build_season_awards(SeasonAwardContext {
        universe: &save.world.universe,
        basketball: &save.basketball,
        aggregates: &aggregates,
        season_id: &season.season_id,
        season_year: season.season_year,
        national_champion_id,
        secondary_champion_id,
        conference_champions: &conference_champions,
    })
    .map_err(|_| DynastyError::Validation)?;
    facts.extend(season_awards.supporting_facts);
    let awards = season_awards.awards;
    for award in &awards {
        facts.push(StoredFact {
            fact_id: format!("fact-{}-place-{}", award.award_id, award.place),
            season_id: season.season_id.clone(),
            kind: FactKind::Award,
            subjects: vec![award.winner.clone()],
            numeric_value: Some(i64::from(award.vote_score.value())),
            summary: format!("{:?} won {:?}.", award.winner, award.kind),
        });
    }
    let season_records =
        build_season_records(&games, &aggregates, &season.season_id, season.season_year)
            .ok_or(DynastyError::Validation)?;
    facts.extend(season_records.facts);
    let record_candidates = season_records.candidates;
    facts.sort_by(|left, right| left.fact_id.cmp(&right.fact_id));
    let history = archive_season(
        &previous_history,
        &SeasonArchiveInput {
            schema_version: POSTSEASON_SCHEMA_VERSION,
            season_id: season.season_id.clone(),
            season_year: season.season_year,
            ruleset_id: save.world.ruleset.id.clone(),
            era: format!("generated-modern-{}", season.season_year),
            expected_aggregates: aggregates,
            game_results: games,
            selection,
            national_bracket: national.clone(),
            secondary_bracket: secondary.clone(),
            awards,
            record_candidates,
            facts,
        },
    )
    .map_err(|_| DynastyError::Validation)?;
    let archive_digest = history
        .archives
        .last()
        .ok_or(DynastyError::Validation)?
        .authoritative_digest
        .clone();
    Ok(CompletedSeason {
        archive_digest,
        national_champion_id: national.champion_id.ok_or(DynastyError::Validation)?,
        secondary_champion_id: secondary.champion_id.ok_or(DynastyError::Validation)?,
        postseason_games_simulated: games_len_delta(&history, regular_game_count)?,
        history,
    })
}

#[cfg(test)]
fn games_len_delta(
    history: &HistoryStore,
    regular_game_count: usize,
) -> Result<usize, DynastyError> {
    history
        .archives
        .last()
        .and_then(|archive| archive.game_results.len().checked_sub(regular_game_count))
        .ok_or(DynastyError::Validation)
}

#[cfg(test)]
fn complete_conference_bracket(
    save: &AuthoritativeSaveSnapshot,
    mut bracket: ConferenceTournamentBracket,
    season_year: u16,
    game_counter: &mut u16,
    games: &mut Vec<ArchivedGameResult>,
    facts: &mut Vec<StoredFact>,
) -> Result<ConferenceTournamentBracket, DynastyError> {
    while bracket.status != TournamentStatus::Complete {
        let ready = ready_conference_games(&bracket).map_err(|_| DynastyError::Validation)?;
        if ready.is_empty() {
            return Err(DynastyError::Validation);
        }
        let results = ready
            .iter()
            .map(|game| {
                let participants = resolved_conference_participants(&bracket, &game.game_id)
                    .map_err(|_| DynastyError::Validation)?
                    .ok_or(DynastyError::Validation)?;
                simulate_postseason_game(
                    save,
                    game.game_id.clone(),
                    participants,
                    Some(bracket.conference_id.clone()),
                    season_year,
                    game_counter,
                    games,
                    facts,
                )
            })
            .collect::<Result<Vec<_>, DynastyError>>()?;
        bracket = apply_conference_tournament_results(&bracket, &results)
            .map_err(|_| DynastyError::Validation)?;
    }
    Ok(bracket)
}

#[cfg(test)]
fn complete_national_bracket(
    save: &AuthoritativeSaveSnapshot,
    mut bracket: PostseasonBracket,
    season_year: u16,
    game_counter: &mut u16,
    games: &mut Vec<ArchivedGameResult>,
    facts: &mut Vec<StoredFact>,
) -> Result<PostseasonBracket, DynastyError> {
    while bracket.status != TournamentStatus::Complete {
        let ready = ready_games(&bracket).map_err(|_| DynastyError::Validation)?;
        if ready.is_empty() {
            return Err(DynastyError::Validation);
        }
        let results = ready
            .iter()
            .map(|game| {
                let participants = resolved_participants(&bracket, &game.game_id)
                    .map_err(|_| DynastyError::Validation)?
                    .ok_or(DynastyError::Validation)?;
                simulate_postseason_game(
                    save,
                    game.game_id.clone(),
                    participants,
                    None,
                    season_year,
                    game_counter,
                    games,
                    facts,
                )
            })
            .collect::<Result<Vec<_>, DynastyError>>()?;
        bracket =
            apply_tournament_results(&bracket, &results).map_err(|_| DynastyError::Validation)?;
    }
    Ok(bracket)
}

#[cfg(test)]
#[allow(clippy::too_many_arguments)]
fn simulate_postseason_game(
    save: &AuthoritativeSaveSnapshot,
    bracket_game_id: String,
    participants: [ProgramId; 2],
    conference_id: Option<sim_models::ConferenceId>,
    season_year: u16,
    game_counter: &mut u16,
    games: &mut Vec<ArchivedGameResult>,
    facts: &mut Vec<StoredFact>,
) -> Result<TournamentGameResult, DynastyError> {
    *game_counter = game_counter
        .checked_add(1)
        .ok_or(DynastyError::Validation)?;
    let source_game_id = GameId::new(format!("gam_{season_year:04}{game_counter:04}"))
        .map_err(|_| DynastyError::Validation)?;
    let arena_id = save
        .world
        .universe
        .programs
        .iter()
        .find(|program| program.id == participants[0])
        .map(|program| program.arena_id.clone())
        .ok_or(DynastyError::Validation)?;
    let scheduled = ScheduledGame {
        id: source_game_id.clone(),
        season_id: save.world.calendar.season_id.clone(),
        day: if conference_id.is_some() { 300 } else { 315 },
        home_program_id: participants[0].clone(),
        away_program_id: participants[1].clone(),
        arena_id,
        venue_type: VenueType::Neutral,
        conference_id,
        status: GameStatus::Scheduled,
        result: None,
    };
    let input =
        build_authoritative_game_input(save, &scheduled).map_err(|_| DynastyError::Validation)?;
    let result = sim_core::simulate_detailed_game(&input).map_err(|_| DynastyError::Native)?;
    let home_won = result.home.points > result.away.points;
    let (winner_id, loser_id, winner_score, loser_score) = if home_won {
        (
            participants[0].clone(),
            participants[1].clone(),
            result.home.points,
            result.away.points,
        )
    } else {
        (
            participants[1].clone(),
            participants[0].clone(),
            result.away.points,
            result.home.points,
        )
    };
    let fact_id = format!("fact-postseason-{season_year}-{game_counter:04}");
    games.push(ArchivedGameResult {
        game_id: source_game_id.clone(),
        home_program_id: participants[0].clone(),
        away_program_id: participants[1].clone(),
        home_score: result.home.points,
        away_score: result.away.points,
        source_fact_id: fact_id.clone(),
    });
    facts.push(StoredFact {
        fact_id: fact_id.clone(),
        season_id: save.world.calendar.season_id.clone(),
        kind: FactKind::GameResult,
        subjects: vec![
            HistoricalEntity::Program(participants[0].clone()),
            HistoricalEntity::Program(participants[1].clone()),
        ],
        numeric_value: Some((i64::from(result.home.points) - i64::from(result.away.points)).abs()),
        summary: format!(
            "{} defeated {} {}-{}.",
            winner_id, loser_id, winner_score, loser_score
        ),
    });
    Ok(TournamentGameResult {
        game_id: bracket_game_id,
        winner_id,
        loser_id,
        winner_score,
        loser_score,
        source_game_id,
        fact_id,
    })
}

#[cfg(test)]
fn aggregate_archived_games(games: &[ArchivedGameResult]) -> Vec<ProgramSeasonAggregate> {
    let mut aggregates = BTreeMap::<ProgramId, ProgramSeasonAggregate>::new();
    for game in games {
        let home_won = game.home_score > game.away_score;
        let home = aggregates
            .entry(game.home_program_id.clone())
            .or_insert_with(|| ProgramSeasonAggregate {
                program_id: game.home_program_id.clone(),
                wins: 0,
                losses: 0,
                points_for: 0,
                points_against: 0,
            });
        home.wins += u16::from(home_won);
        home.losses += u16::from(!home_won);
        home.points_for += u32::from(game.home_score);
        home.points_against += u32::from(game.away_score);
        let away = aggregates
            .entry(game.away_program_id.clone())
            .or_insert_with(|| ProgramSeasonAggregate {
                program_id: game.away_program_id.clone(),
                wins: 0,
                losses: 0,
                points_for: 0,
                points_against: 0,
            });
        away.wins += u16::from(!home_won);
        away.losses += u16::from(home_won);
        away.points_for += u32::from(game.away_score);
        away.points_against += u32::from(game.home_score);
    }
    aggregates.into_values().collect()
}

#[cfg(test)]
fn postseason_score(value: u16) -> Result<PostseasonScore, DynastyError> {
    PostseasonScore::new(value.min(PostseasonScore::MAX)).map_err(|_| DynastyError::Validation)
}

fn simulate_national_slate(
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
    controlled_program_id: &ProgramId,
    through_day: u16,
) -> Result<Vec<ScheduledGameResult>, DynastyError> {
    let mut games = season
        .schedule
        .games
        .iter()
        .filter(|game| {
            game.status == GameStatus::Scheduled
                && game.day <= through_day
                && &game.home_program_id != controlled_program_id
                && &game.away_program_id != controlled_program_id
        })
        .collect::<Vec<_>>();
    games.sort_by(|left, right| {
        (
            left.day,
            &left.id,
            &left.home_program_id,
            &left.away_program_id,
        )
            .cmp(&(
                right.day,
                &right.id,
                &right.home_program_id,
                &right.away_program_id,
            ))
    });
    if games.is_empty() {
        return Ok(Vec::new());
    }
    let index = AuthoritativeTeamIndex::new(save);
    let simulate_one =
        |game: &sim_models::ScheduledGame| -> Result<ScheduledGameResult, DynastyError> {
            let input = build_authoritative_game_input_indexed(save, &index, game)
                .map_err(|_| DynastyError::Validation)?;
            let result =
                sim_core::simulate_detailed_game(&input).map_err(|_| DynastyError::Native)?;
            Ok(ScheduledGameResult {
                game_id: game.id.clone(),
                home_score: result.home.points,
                away_score: result.away.points,
            })
        };
    let workers = std::thread::available_parallelism()
        .map(std::num::NonZeroUsize::get)
        .unwrap_or(1)
        .clamp(1, 8)
        .min(games.len());
    if workers <= 1 || games.len() < 4 {
        return games.into_iter().map(simulate_one).collect();
    }
    let chunk_size = games.len().div_ceil(workers);
    let mut results = Vec::with_capacity(games.len());
    std::thread::scope(|scope| {
        let handles = games
            .chunks(chunk_size)
            .map(|chunk| {
                let index_ref = &index;
                scope.spawn(move || {
                    chunk
                        .iter()
                        .map(|game| {
                            let input =
                                build_authoritative_game_input_indexed(save, index_ref, game)
                                    .map_err(|_| DynastyError::Validation)?;
                            let result = sim_core::simulate_detailed_game(&input)
                                .map_err(|_| DynastyError::Native)?;
                            Ok(ScheduledGameResult {
                                game_id: game.id.clone(),
                                home_score: result.home.points,
                                away_score: result.away.points,
                            })
                        })
                        .collect::<Result<Vec<_>, DynastyError>>()
                })
            })
            .collect::<Vec<_>>();
        for handle in handles {
            let chunk_results = handle.join().map_err(|_| DynastyError::Native)??;
            results.extend(chunk_results);
        }
        Ok(results)
    })
}

fn persist_calendar_and_slate(
    store: &mut SaveStore,
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
    days: u16,
    results: &[ScheduledGameResult],
    request_id: &str,
) -> Result<(), DynastyError> {
    let Some(checkpoint) = store.load_orchestration_checkpoint()? else {
        store.advance_season_days_with_scheduled_game_results(
            save.world.revision,
            season.revision,
            days,
            results,
        )?;
        return Ok(());
    };

    let expected_checkpoint_digest = checkpoint.checkpoint_digest.clone();
    // Rebuild the supplemental authority references from the save itself. A
    // prior checkpoint can be structurally valid while still carrying a stale
    // "not initialized" blocker for a domain that was initialized later. If
    // calendar advancement merely copies that checkpoint, Recruiting and the
    // other domain clients become unloadable after the week moves forward.
    let development = store
        .load_development_authority_bundle()?
        .map(|bundle| bundle.index);
    store.advance_season_days_with_scheduled_game_results_and_orchestration(
        save.world.revision,
        season.revision,
        days,
        &expected_checkpoint_digest,
        request_id,
        results,
        |world, season, recruiting, economy, programs, careers, previous| {
            let previous_boundary: PersistedSeasonBoundary =
                serde_json::from_str(&previous.payload_json)
                    .map_err(|error| format!("invalid previous orchestration boundary: {error}"))?;
            let mut next = advance_persisted_season_boundary_with_programs(
                &previous_boundary,
                world,
                season,
                programs,
            )
            .map_err(|error| error.to_string())?;
            if let Some(economy) = economy {
                attach_persisted_economy_boundary(&mut next, economy)
                    .map_err(|error| error.to_string())?;
            }
            if let Some(development) = development.as_ref() {
                attach_persisted_development_boundary(&mut next, development)
                    .map_err(|error| error.to_string())?;
            }
            if let Some(recruiting) = recruiting {
                refresh_persisted_recruiting_boundary(&mut next, recruiting)
                    .map_err(|error| error.to_string())?;
            }
            if let Some(careers) = careers {
                refresh_persisted_careers_boundary(&mut next, careers)
                    .map_err(|error| error.to_string())?;
            }
            orchestration_record(request_id, &next).map_err(|error| format!("{error:?}"))
        },
    )?;
    Ok(())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct OrchestrationBlockerView {
    domain: &'static str,
    reason: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct OrchestrationBoundaryView {
    sequence: u64,
    checkpoint_digest: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    previous_checkpoint_digest: Option<String>,
    world_revision: u64,
    season_revision: u64,
    season_id: String,
    season_year: u16,
    day: u16,
    phase: SeasonPhase,
    world_digest: String,
    season_digest: String,
    blockers: Vec<OrchestrationBlockerView>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct OrchestrationBoundaryResult {
    contract_version: u16,
    request_id: String,
    boundary: OrchestrationBoundaryView,
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "kebab-case")]
enum OrchestrationAdvanceStatus {
    Applied,
    Cancelled,
    Blocked,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct AdvanceOrchestrationWindowResult {
    contract_version: u16,
    request_id: String,
    status: OrchestrationAdvanceStatus,
    from_day: u16,
    to_day: u16,
    boundary: OrchestrationBoundaryView,
}

fn orchestration_record(
    request_id: &str,
    boundary: &PersistedSeasonBoundary,
) -> Result<OrchestrationCheckpointRecord, DynastyError> {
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

fn load_orchestration_boundary(
    store: &SaveStore,
) -> Result<(PersistedSeasonBoundary, OrchestrationCheckpointRecord), DynastyError> {
    let record = store
        .load_orchestration_checkpoint()?
        .ok_or(DynastyError::NotFound)?;
    let world = store.load_world_snapshot()?.ok_or(DynastyError::NotFound)?;
    let season = store
        .load_season_snapshot()?
        .ok_or(DynastyError::NotFound)?;
    let boundary: PersistedSeasonBoundary = serde_json::from_str(&record.payload_json)?;
    validate_persisted_season_boundary(&boundary, &world, &season)
        .map_err(|_| DynastyError::Validation)?;
    if record.boundary_schema_version != boundary.schema_version
        || record.engine_version != boundary.engine_version
        || record.sequence != boundary.sequence
        || record.world_revision != boundary.source_world_revision
        || record.season_revision != boundary.source_season_revision
        || record.world_digest != boundary.source_world_digest
        || record.season_digest != boundary.source_season_digest
        || record.previous_checkpoint_digest != boundary.previous_checkpoint_digest
        || record.checkpoint_digest != boundary.authoritative_digest
    {
        return Err(DynastyError::Validation);
    }
    Ok((boundary, record))
}

fn orchestration_boundary_view(boundary: &PersistedSeasonBoundary) -> OrchestrationBoundaryView {
    OrchestrationBoundaryView {
        sequence: boundary.sequence,
        checkpoint_digest: boundary.authoritative_digest.clone(),
        previous_checkpoint_digest: boundary.previous_checkpoint_digest.clone(),
        world_revision: boundary.source_world_revision,
        season_revision: boundary.source_season_revision,
        season_id: boundary.clock.season_id.to_string(),
        season_year: boundary.clock.season_year,
        day: boundary.clock.day,
        phase: boundary.clock.world_phase,
        world_digest: boundary.source_world_digest.clone(),
        season_digest: boundary.source_season_digest.clone(),
        blockers: boundary
            .domain_boundaries
            .iter()
            .filter_map(|domain| {
                domain
                    .blocker
                    .as_ref()
                    .map(|reason| OrchestrationBlockerView {
                        domain: domain_name(domain.domain),
                        reason: reason.clone(),
                    })
            })
            .collect(),
    }
}

const fn domain_name(domain: DomainKind) -> &'static str {
    match domain {
        DomainKind::World => "world",
        DomainKind::Recruiting => "recruiting",
        DomainKind::Economy => "economy",
        DomainKind::Careers => "careers",
        DomainKind::Development => "development",
        DomainKind::Programs => "programs",
        DomainKind::Postseason => "postseason",
        DomainKind::Ai => "ai",
        DomainKind::Editor => "editor",
    }
}

fn valid_digest(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn validate_request(
    command_version: u16,
    request_version: u16,
    request_id: &str,
) -> Result<(), DynastyError> {
    if command_version != CONTRACT_VERSION
        || request_version != CONTRACT_VERSION
        || request_id.is_empty()
        || request_id.len() > MAX_REQUEST_ID_BYTES
        || !request_id.bytes().all(|byte| {
            byte.is_ascii_lowercase()
                || byte.is_ascii_digit()
                || matches!(byte, b'.' | b'_' | b':' | b'-')
        })
    {
        return Err(DynastyError::Validation);
    }
    Ok(())
}

fn parse_seed(seed: &str) -> Result<u64, DynastyError> {
    if seed.is_empty()
        || seed.len() > 20
        || (seed != "0" && seed.starts_with('0'))
        || !seed.bytes().all(|byte| byte.is_ascii_digit())
    {
        return Err(DynastyError::Validation);
    }
    seed.parse().map_err(|_| DynastyError::Validation)
}

fn encode(value: &impl Serialize) -> Result<serde_json::Value, DynastyError> {
    Ok(serde_json::to_value(value)?)
}

fn league_memory_request_hash(value: &impl Serialize) -> Result<String, DynastyError> {
    let payload = serde_json::to_vec(value)?;
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-dynasty/league-memory-native-request/v1\0");
    hasher.update(&payload);
    Ok(hasher.finalize().to_hex().to_string())
}

pub(crate) fn load_save(
    store: &SaveStore,
) -> Result<(AuthoritativeSaveSnapshot, SeasonSnapshot), DynastyError> {
    let (mut save, season) = store.load_authoritative_save_and_season()?;
    project_development_onto_save(store, &mut save)?;
    Ok((save, season))
}

fn project_development_onto_save(
    store: &SaveStore,
    save: &mut AuthoritativeSaveSnapshot,
) -> Result<(), DynastyError> {
    if let Some(development) = store.load_development_state()? {
        let basketball =
            project_development_program_onto_basketball(&save.basketball, &development.program)
                .map_err(|_| DynastyError::Validation)?;
        *save = create_authoritative_save_snapshot(save.world.clone(), basketball)
            .map_err(|_| DynastyError::Validation)?;
    }
    if let Some(careers_index) = store.load_careers_index()? {
        let roster = save
            .basketball
            .rosters
            .iter()
            .find(|roster| {
                roster.program_id.as_str() == careers_index.production_context.controlled_program_id
            })
            .ok_or(DynastyError::Validation)?;
        let program_id = roster.program_id.clone();
        let player_ids = roster
            .player_ids
            .iter()
            .map(ToString::to_string)
            .collect::<Vec<_>>();
        let careers = store
            .load_careers_players(&player_ids)?
            .ok_or(DynastyError::NotFound)?;
        let mut basketball = project_player_careers_onto_basketball(&save.basketball, &careers)
            .map_err(|_| DynastyError::Validation)?;
        let projected_roster = basketball
            .rosters
            .iter()
            .find(|roster| roster.program_id == program_id)
            .cloned()
            .ok_or(DynastyError::Validation)?;
        let rotation = basketball
            .rotations
            .iter()
            .find(|rotation| rotation.program_id == program_id)
            .ok_or(DynastyError::Validation)?;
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
            .map_err(|_| DynastyError::Validation)?;
            let rotation = basketball
                .rotations
                .iter_mut()
                .find(|rotation| rotation.program_id == program_id)
                .ok_or(DynastyError::Validation)?;
            *rotation = projected_rotation;
        }
        *save = create_authoritative_save_snapshot(save.world.clone(), basketball)
            .map_err(|_| DynastyError::Validation)?;
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DynastyControlView {
    configured: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    mode: Option<DynastyMode>,
    #[serde(skip_serializing_if = "Option::is_none")]
    program_id: Option<String>,
}

fn programs_mode(mode: DynastyMode) -> ProgramsDynastyMode {
    match mode {
        DynastyMode::Program => ProgramsDynastyMode::Program,
        DynastyMode::Coach => ProgramsDynastyMode::CoachCareer,
    }
}

fn boundary_mode(mode: ProgramsDynastyMode) -> DynastyMode {
    match mode {
        ProgramsDynastyMode::Program => DynastyMode::Program,
        ProgramsDynastyMode::CoachCareer => DynastyMode::Coach,
    }
}

fn control_from_index(index: &sim_world::ProgramsAuthorityIndex) -> DynastyControlView {
    DynastyControlView {
        configured: true,
        mode: Some(boundary_mode(index.control.mode)),
        program_id: Some(index.control.anchor_program_id.clone()),
    }
}

fn load_dynasty_control(store: &SaveStore) -> Result<DynastyControlView, DynastyError> {
    if let Some(control) = store.load_dynasty_control()? {
        let mode = match control.mode.as_str() {
            "program" => DynastyMode::Program,
            "coach-career" => DynastyMode::Coach,
            _ => return Err(DynastyError::Validation),
        };
        return Ok(DynastyControlView {
            configured: true,
            mode: Some(mode),
            program_id: Some(control.program_id),
        });
    }
    Ok(store.load_programs_index()?.as_ref().map_or(
        DynastyControlView {
            configured: false,
            mode: None,
            program_id: None,
        },
        control_from_index,
    ))
}

fn control_program<'a>(
    world: &'a WorldSnapshot,
    control: &DynastyControlView,
) -> Result<&'a ProgramId, DynastyError> {
    let Some(program_id) = control.program_id.as_ref() else {
        return choose_program(world, None);
    };
    if !control.configured || control.mode.is_none() {
        return Err(DynastyError::Validation);
    }
    let requested = ProgramId::new(program_id.clone()).map_err(|_| DynastyError::Validation)?;
    choose_program(world, Some(&requested))
}

fn ensure_orchestration_checkpoint(
    store: &mut SaveStore,
) -> Result<OrchestrationCheckpointRecord, DynastyError> {
    if let Some(checkpoint) = store.load_orchestration_checkpoint()? {
        return Ok(checkpoint);
    }
    let world = store.load_world_snapshot()?.ok_or(DynastyError::NotFound)?;
    let season = store
        .load_season_snapshot()?
        .ok_or(DynastyError::NotFound)?;
    let boundary = create_persisted_season_boundary(&world, &season, 0, None)
        .map_err(|_| DynastyError::Validation)?;
    let checkpoint = orchestration_record("dynasty-control-root", &boundary)?;
    store.initialize_orchestration_checkpoint(checkpoint.clone())?;
    Ok(checkpoint)
}

fn configure_dynasty_control(
    store: &mut SaveStore,
    request_id: &str,
    mode: DynastyMode,
    program_id: &ProgramId,
) -> Result<DynastyControlView, DynastyError> {
    if let Some(existing) = store.load_dynasty_control()? {
        let expected_mode = match mode {
            DynastyMode::Program => "program",
            DynastyMode::Coach => "coach-career",
        };
        if existing.mode != expected_mode || existing.program_id != program_id.as_str() {
            return Err(DynastyError::Conflict);
        }
    }
    if let Some(index) = store.load_programs_index()? {
        let existing = control_from_index(&index);
        return if existing.mode == Some(mode)
            && existing.program_id.as_deref() == Some(program_id.as_str())
        {
            Ok(existing)
        } else {
            Err(DynastyError::Conflict)
        };
    }

    let save = store.load_authoritative_save_snapshot()?;
    choose_program(&save.world, Some(program_id))?;
    let checkpoint = ensure_orchestration_checkpoint(store)?;
    let authority = initialize_production_programs(
        &save.world,
        &save.basketball,
        program_id,
        programs_mode(mode),
    )
    .map_err(|_| DynastyError::Validation)?;
    let request_hash = blake3::hash(&serde_json::to_vec(&(
        "cbb-game/configure-dynasty-control/v1",
        mode,
        program_id.as_str(),
    ))?)
    .to_hex()
    .to_string();
    let persisted = store.initialize_programs_with_orchestration(
        request_id,
        &request_hash,
        &checkpoint.checkpoint_digest,
        authority,
        false,
    )?;
    store.persist_dynasty_control(&DynastyControlRecord {
        mode: match mode {
            DynastyMode::Program => "program".to_owned(),
            DynastyMode::Coach => "coach-career".to_owned(),
        },
        program_id: program_id.to_string(),
    })?;
    Ok(control_from_index(&persisted.projection.index))
}

fn choose_program<'a>(
    world: &'a WorldSnapshot,
    requested: Option<&ProgramId>,
) -> Result<&'a ProgramId, DynastyError> {
    let program = match requested {
        Some(program_id) => world
            .universe
            .programs
            .iter()
            .find(|program| &program.id == program_id),
        None => world.universe.programs.first(),
    }
    .ok_or(DynastyError::NotFound)?;
    Ok(&program.id)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DynastySummary {
    save_id: String,
    seed: String,
    world_revision: u64,
    basketball_revision: u64,
    season_revision: u64,
    season_id: String,
    season_year: u16,
    day: u16,
    phase: SeasonPhase,
    rules_hash: String,
    authoritative_digest: String,
    program_count: usize,
    default_program_id: String,
    control: DynastyControlView,
}

fn build_summary(
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
    default_program_id: &ProgramId,
    control: DynastyControlView,
) -> DynastySummary {
    DynastySummary {
        save_id: save.world.save_id.to_string(),
        seed: save.world.save_seed.clone(),
        world_revision: save.world.revision,
        basketball_revision: save.basketball.revision,
        season_revision: season.revision,
        season_id: save.world.calendar.season_id.to_string(),
        season_year: save.world.calendar.season_year,
        day: save.world.calendar.day_of_season,
        phase: save.world.calendar.phase,
        rules_hash: save.world.rules_hash.clone(),
        authoritative_digest: save.authoritative_digest.clone(),
        program_count: save.world.universe.programs.len(),
        default_program_id: default_program_id.to_string(),
        control,
    }
}

#[derive(Debug, Serialize)]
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
    #[serde(skip_serializing_if = "Option::is_none")]
    prestige: Option<u16>,
}

fn program_prestige_map(
    store: &SaveStore,
    save: &AuthoritativeSaveSnapshot,
) -> Result<BTreeMap<String, u16>, DynastyError> {
    let persisted = store.load_program_prestiges()?;
    if !persisted.is_empty() {
        return Ok(persisted);
    }
    Ok(sim_programs::initial_program_prestige_map(
        &save.world,
        &save.basketball,
    ))
}

fn build_programs_with_universe(
    save: &AuthoritativeSaveSnapshot,
    universe: &sim_models::UniverseSnapshot,
    prestiges: &BTreeMap<String, u16>,
) -> Vec<ProgramView> {
    universe
        .programs
        .iter()
        .filter_map(|program| build_program_with_universe(save, universe, program, prestiges))
        .collect()
}

fn build_program(
    save: &AuthoritativeSaveSnapshot,
    program: &ProgramIdentity,
) -> Option<ProgramView> {
    let empty = BTreeMap::new();
    build_program_with_universe(save, &save.world.universe, program, &empty)
}

fn build_program_with_universe(
    save: &AuthoritativeSaveSnapshot,
    universe: &sim_models::UniverseSnapshot,
    program: &ProgramIdentity,
    prestiges: &BTreeMap<String, u16>,
) -> Option<ProgramView> {
    let conference = universe
        .conferences
        .iter()
        .find(|conference| conference.id == program.conference_id)?;
    let arena = universe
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
        prestige: prestiges.get(program.id.as_str()).copied(),
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ScheduledGameView {
    game_id: String,
    day: u16,
    #[serde(skip_serializing_if = "Option::is_none")]
    event_name: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    date_label: Option<String>,
    opponent_program_id: String,
    opponent_name: String,
    venue: &'static str,
    status: GameStatus,
    #[serde(skip_serializing_if = "Option::is_none")]
    team_score: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    opponent_score: Option<u16>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ResumableGame {
    game_id: String,
    session_id: String,
    mode: String,
    snapshot_digest: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PollSchedule {
    #[serde(skip_serializing_if = "Option::is_none")]
    published: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    next: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct WeekDashboard {
    #[serde(skip_serializing_if = "Option::is_none")]
    poll_schedule: Option<PollSchedule>,
    // The bracket can display a later game date without advancing the save.
    calendar_day: u16,
    next_advance_day: u16,
    #[serde(skip_serializing_if = "Option::is_none")]
    resumable_game: Option<ResumableGame>,
    #[serde(skip_serializing_if = "Option::is_none")]
    offseason_review: Option<OffseasonReviewView>,
    summary: DynastySummary,
    program: ProgramView,
    wins: u16,
    losses: u16,
    conference_wins: u16,
    conference_losses: u16,
    #[serde(skip_serializing_if = "Option::is_none")]
    rank: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    next_game: Option<ScheduledGameView>,
    recent_games: Vec<ScheduledGameView>,
    upcoming_games: Vec<ScheduledGameView>,
    #[serde(skip_serializing_if = "Option::is_none")]
    advance_blocked_by_game_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LeagueStandingEntryView {
    seed: u16,
    program_id: String,
    wins: u16,
    losses: u16,
    conference_wins: u16,
    conference_losses: u16,
    points_for: u32,
    points_against: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ConferenceStandingsView {
    conference_id: String,
    conference_name: String,
    conference_short_name: String,
    entries: Vec<LeagueStandingEntryView>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LeagueRankingEntryView {
    rank: u16,
    program_id: String,
    score_basis_points: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    previous_rank: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    prior_sheet: Option<sim_postseason::SheetEvidence>,
    #[serde(skip_serializing_if = "Option::is_none")]
    record: Option<[u16; 2]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    week: Option<[u16; 2]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    sheet: Option<sim_postseason::SheetEvidence>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LeagueSnapshotView {
    summary: DynastySummary,
    as_of_day: u16,
    #[serde(skip_serializing_if = "Option::is_none")]
    published_day: Option<u16>,
    conferences: Vec<ConferenceStandingsView>,
    polls: BTreeMap<PollKind, Vec<LeagueRankingEntryView>>,
}

fn build_league_snapshot(
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
    control: DynastyControlView,
) -> Result<LeagueSnapshotView, DynastyError> {
    let conferences = save
        .world
        .universe
        .conferences
        .iter()
        .map(|conference| ConferenceStandingsView {
            conference_id: conference.id.to_string(),
            conference_name: conference.display_name.clone(),
            conference_short_name: conference.short_name.clone(),
            entries: conference_standings(season, &conference.id)
                .into_iter()
                .enumerate()
                .map(|(index, standing)| LeagueStandingEntryView {
                    seed: u16::try_from(index + 1).expect("conference field fits u16"),
                    program_id: standing.program_id.to_string(),
                    wins: standing.wins,
                    losses: standing.losses,
                    conference_wins: standing.conference_wins,
                    conference_losses: standing.conference_losses,
                    points_for: standing.points_for,
                    points_against: standing.points_against,
                })
                .collect(),
        })
        .collect();
    let published_day = (save.world.ruleset.id.as_str() == "rul_20262027")
        .then(|| sim_world::rankings::publication_day(season.current_day).unwrap_or(0));
    let prior = published_day
        .filter(|&day| day > 0)
        .map(|day| sim_world::rankings::weekly_rankings(season, day - 7));
    let sheets = published_day
        .filter(|&day| day > 0)
        .map(|day| sim_world::rankings::season_sheets(season, day - 1))
        .unwrap_or_default()
        .into_iter()
        .map(|s| (s.resume.program_id.clone(), s))
        .collect::<BTreeMap<_, _>>();
    let polls = PollKind::ALL
        .into_iter()
        .map(|kind| {
            let entries = season
                .rankings
                .polls
                .get(&kind)
                .expect("validated season contains every poll")
                .iter()
                .map(|entry| LeagueRankingEntryView {
                    rank: entry.rank,
                    program_id: entry.program_id.to_string(),
                    score_basis_points: entry.score_basis_points,
                    previous_rank: prior
                        .as_ref()
                        .filter(|_| {
                            published_day != Some(168)
                                || matches!(kind, PollKind::Media | PollKind::Coaches)
                        })
                        .and_then(|(last, _)| {
                            last.polls[&kind]
                                .iter()
                                .find(|e| e.program_id == entry.program_id)
                        })
                        .map(|e| e.rank),
                    prior_sheet: prior
                        .as_ref()
                        .filter(|_| published_day != Some(168))
                        .and_then(|(_, last)| {
                            last.iter()
                                .find(|s| s.resume.program_id == entry.program_id)
                        })
                        .map(|s| s.evidence.clone()),
                    record: sheets
                        .get(&entry.program_id)
                        .map(|s| [s.resume.wins, s.resume.losses]),
                    week: sheets.get(&entry.program_id).map(|s| s.week),
                    sheet: sheets.get(&entry.program_id).map(|s| s.evidence.clone()),
                })
                .collect();
            (kind, entries)
        })
        .collect();
    let summary_program_id = control_program(&save.world, &control)?;
    Ok(LeagueSnapshotView {
        summary: build_summary(save, season, summary_program_id, control),
        as_of_day: season.rankings.as_of_day,
        published_day,
        conferences,
        polls,
    })
}

pub(crate) fn load_history_store(store: &SaveStore) -> Result<HistoryStore, DynastyError> {
    let Some(record) = store.load_postseason_history()? else {
        return Ok(HistoryStore::default());
    };
    let history: HistoryStore = serde_json::from_str(&record.payload_json)?;
    let latest = history.archives.last().ok_or(DynastyError::Validation)?;
    if !verify_history_digest(&history)
        || history.authoritative_digest != record.authoritative_digest
        || latest.season_year != record.completed_season_year
    {
        return Err(DynastyError::Validation);
    }
    Ok(history)
}

fn build_tournament_history(
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
    program_id: &ProgramId,
    selected: Option<&SeasonArchive>,
    progress: Option<&crate::postseason_progress::PostseasonProgress>,
) -> serde_json::Value {
    let (selection, bracket, year) = if let Some(active) = progress {
        (
            active.selection.as_ref(),
            active
                .national_bracket
                .as_ref()
                .map(|bracket| build_bracket_view(&active.games, bracket)),
            active.season_year,
        )
    } else if let Some(archive) = selected {
        (
            Some(&archive.selection),
            Some(build_bracket_view(
                &archive.game_results,
                &archive.national_bracket,
            )),
            archive.season_year,
        )
    } else {
        (None, None, season.season_year)
    };
    let selection_snapshot = selection.map(|selection| {
        let records = selection
            .source_resumes
            .iter()
            .map(|record| (&record.program_id, record))
            .collect::<BTreeMap<_, _>>();
        let mut entries = selection
            .decisions
            .iter()
            .filter(|decision| selection.national_field.contains(&decision.program_id))
            .map(|decision| {
                let record = records.get(&decision.program_id);
                serde_json::json!({
                    "rank": decision.committee_rank,
                    "programId": decision.program_id,
                    "wins": record.map_or(0, |value| value.wins),
                    "losses": record.map_or(0, |value| value.losses),
                })
            })
            .collect::<Vec<_>>();
        entries.sort_by_key(|entry| {
            (
                entry["rank"].as_u64().unwrap_or(u64::MAX),
                entry["programId"].as_str().unwrap_or_default().to_owned(),
            )
        });
        serde_json::json!({
            "label": format!("{year} selection committee field"),
            "entries": entries,
        })
    });
    let phase = match progress.map(|p| p.phase) {
        Some(crate::postseason_progress::PostseasonPhase::OffseasonReview) => {
            SeasonPhase::SeasonArchive
        }
        Some(_) if bracket.is_some() => SeasonPhase::NationalPostseason,
        _ => save.world.calendar.phase,
    };
    let day = progress
        .and_then(|p| p.pending_game.as_ref())
        .map_or(season.current_day, |game| game.day);
    let mut value = serde_json::json!({
        "currentSeason": {
            "seasonId": season.season_id,
            "seasonYear": season.season_year,
            "phase": phase,
            "weekIndex": day / 7 + 1,
        },
        "controlledProgramId": program_id,
        "selectionSnapshot": selection_snapshot,
        "bracket": bracket,
    });
    prune_json_nulls(&mut value);
    value
}

fn build_bracket_view(
    game_results: &[sim_postseason::ArchivedGameResult],
    bracket: &PostseasonBracket,
) -> serde_json::Value {
    let winner_by_game = bracket
        .games
        .iter()
        .filter_map(|game| {
            game.result
                .as_ref()
                .map(|result| (game.game_id.as_str(), result.winner_id.to_string()))
        })
        .collect::<BTreeMap<_, _>>();
    let archived_games = game_results
        .iter()
        .map(|game| (game.game_id.to_string(), game))
        .collect::<BTreeMap<_, _>>();
    let regions = Region::ALL
        .into_iter()
        .map(|region| {
            let mut slots = bracket
                .entrants
                .iter()
                .filter(|entry| entry.region == region)
                .map(|entry| {
                    serde_json::json!({
                        "seed": entry.seed_line,
                        "programId": entry.program_id,
                    })
                })
                .collect::<Vec<_>>();
            slots.sort_by_key(|slot| {
                (
                    slot["seed"].as_u64().unwrap_or(u64::MAX),
                    slot["programId"].as_str().unwrap_or_default().to_owned(),
                )
            });
            serde_json::json!({
                "id": region_id(region),
                "name": region_name(region),
                "slots": slots,
            })
        })
        .collect::<Vec<_>>();
    let rounds = [
        TournamentRound::FirstFour,
        TournamentRound::RoundOf64,
        TournamentRound::RoundOf32,
        TournamentRound::Sweet16,
        TournamentRound::Elite8,
        TournamentRound::FinalFour,
        TournamentRound::Championship,
    ]
    .into_iter()
    .filter(|round| bracket.games.iter().any(|game| game.round == *round))
    .map(|round| {
        serde_json::json!({
            "id": round_id(round),
            "label": round_label(round),
            "order": round_order(round),
        })
    })
    .collect::<Vec<_>>();
    let games = bracket
        .games
        .iter()
        .map(|game| {
            let resolved = game.sources.each_ref().map(|source| match source {
                SlotSource::Team(program_id) => Some(program_id.to_string()),
                SlotSource::Winner(game_id) => winner_by_game.get(game_id.as_str()).cloned(),
            });
            let archived = game
                .result
                .as_ref()
                .and_then(|result| archived_games.get(&result.source_game_id.to_string()))
                .copied();
            serde_json::json!({
                "id": game.game_id,
                "roundId": round_id(game.round),
                "regionId": game.region.map(region_id),
                "slotOrder": game.ordinal,
                "homeProgramId": archived
                    .map(|value| value.home_program_id.to_string())
                    .or_else(|| resolved[0].clone()),
                "awayProgramId": archived
                    .map(|value| value.away_program_id.to_string())
                    .or_else(|| resolved[1].clone()),
                "status": if game.result.is_some() { "final" } else { "scheduled" },
                "homeScore": archived.map(|value| value.home_score),
                "awayScore": archived.map(|value| value.away_score),
                "winnerProgramId": game.result.as_ref().map(|result| result.winner_id.to_string()),
            })
        })
        .collect::<Vec<_>>();
    let mut value = serde_json::json!({
        "seasonId": bracket.season_id,
        "status": match bracket.status {
            TournamentStatus::Seeded => "notStarted",
            TournamentStatus::InProgress => "inProgress",
            TournamentStatus::Complete => "complete",
        },
        "regions": regions,
        "rounds": rounds,
        "games": games,
    });
    prune_json_nulls(&mut value);
    value
}

fn scouting_season(archive: &SeasonArchive, id: &ProgramId) -> Option<serde_json::Value> {
    let record = archive.aggregates.iter().find(|r| &r.program_id == id)?;
    let field = &archive.national_bracket;
    Some(serde_json::json!({
        "year": archive.season_year, "wins": record.wins, "losses": record.losses,
        "nationalBid": field.entrants.iter().any(|team| &team.program_id == id),
        "champion": field.champion_id.as_ref() == Some(id),
        "secondaryChampion": archive.secondary_bracket.champion_id.as_ref() == Some(id)
    }))
}

fn build_history_index(
    _save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
    program_id: &ProgramId,
    history: &HistoryStore,
) -> serde_json::Value {
    let current_record = season
        .standings
        .entries
        .iter()
        .find(|entry| &entry.program_id == program_id)
        .map(|entry| {
            serde_json::json!({
                "programId": program_id,
                "wins": entry.wins,
                "losses": entry.losses,
            })
        });
    let mut seasons = vec![serde_json::json!({
        "seasonId": season.season_id,
        "seasonYear": season.season_year,
        "status": "current",
        "controlledProgram": current_record,
    })];
    seasons.extend(history.archives.iter().rev().map(|archive| {
        let controlled = archive
            .aggregates
            .iter()
            .find(|aggregate| &aggregate.program_id == program_id)
            .map(|aggregate| {
                serde_json::json!({
                    "programId": program_id,
                    "wins": aggregate.wins,
                    "losses": aggregate.losses,
                })
            });
        serde_json::json!({
            "seasonId": archive.season_id,
            "seasonYear": archive.season_year,
            "status": "archived",
            "championProgramId": archive.national_bracket.champion_id,
            "secondaryChampionProgramId": archive.secondary_bracket.champion_id,
            "controlledProgram": controlled,
            "postseasonGames": archive.national_bracket.games.len()
                + archive.secondary_bracket.games.len(),
        })
    }));
    let mut value = serde_json::json!({ "seasons": seasons });
    prune_json_nulls(&mut value);
    value
}

fn build_history_season_detail(
    archive: &SeasonArchive,
    program_id: &ProgramId,
    save: &AuthoritativeSaveSnapshot,
) -> serde_json::Value {
    let mut postseason_rounds = BTreeMap::<String, String>::new();
    for bracket in [&archive.national_bracket, &archive.secondary_bracket] {
        for game in &bracket.games {
            if let Some(result) = &game.result {
                postseason_rounds.insert(
                    result.source_game_id.to_string(),
                    round_label(game.round).to_owned(),
                );
            }
        }
    }
    let mut games = archive
        .game_results
        .iter()
        .filter(|game| &game.home_program_id == program_id || &game.away_program_id == program_id)
        .collect::<Vec<_>>();
    // Imported game IDs start with the scheduled day. Tournament IDs start
    // with the year, so sorting the two together puts March ahead of January.
    games.sort_by_key(|game| {
        (
            game.source_fact_id.starts_with("fact-postseason-"),
            &game.game_id,
        )
    });
    let games = games
        .into_iter()
        .map(|game| {
            let controlled_home = &game.home_program_id == program_id;
            let team_score = if controlled_home {
                game.home_score
            } else {
                game.away_score
            };
            let opponent_score = if controlled_home {
                game.away_score
            } else {
                game.home_score
            };
            let round = postseason_rounds.get(&game.game_id.to_string()).cloned();
            serde_json::json!({
                "id": game.game_id,
                "opponentProgramId": if controlled_home {
                    &game.away_program_id
                } else {
                    &game.home_program_id
                },
                "status": "final",
                "teamScore": team_score,
                "opponentScore": opponent_score,
                "result": if team_score > opponent_score {
                    "win"
                } else if team_score < opponent_score {
                    "loss"
                } else {
                    "tie"
                },
                "phase": round.as_ref().map(|_| "nationalPostseason"),
                "roundLabel": round,
            })
        })
        .collect::<Vec<_>>();
    let controlled = archive
        .aggregates
        .iter()
        .find(|aggregate| &aggregate.program_id == program_id)
        .map(|aggregate| {
            serde_json::json!({
                "programId": program_id,
                "wins": aggregate.wins,
                "losses": aggregate.losses,
            })
        });
    let awards = archive
        .awards
        .iter()
        .filter(|award| {
            award.award_id.starts_with("award-national-")
                || award.award_id.starts_with("award-secondary-")
                || matches!(
                    award.kind,
                    AwardKind::AllAmericaFirstTeam
                        | AwardKind::AllAmericaSecondTeam
                        | AwardKind::AllAmericaThirdTeam
                )
                || archive.facts.iter().any(|fact| {
                    fact.subjects.contains(&award.winner)
                        && fact
                            .subjects
                            .contains(&HistoricalEntity::Program(program_id.clone()))
                })
        })
        .take(256)
        .map(|award| {
            serde_json::json!({
                "awardId": award.award_id,
                "kind": award.kind,
                "place": award.place,
                "winner": history_entity_view(&award.winner, save),
                "voteScore": award.vote_score.value(),
            })
        })
        .collect::<Vec<_>>();
    let records = archive
        .records
        .iter()
        .map(|record| {
            serde_json::json!({
                "recordId": record.record_id,
                "category": record.category,
                "scope": record.scope,
                "holder": history_entity_view(&record.holder, save),
                "value": record.value,
                "higherIsBetter": record.higher_is_better,
            })
        })
        .collect::<Vec<_>>();
    let mut value = serde_json::json!({
        "seasonId": archive.season_id,
        "seasonYear": archive.season_year,
        "championProgramId": archive.national_bracket.champion_id,
        "secondaryChampionProgramId": archive.secondary_bracket.champion_id,
        "controlledProgram": controlled,
        "games": games,
        "awards": awards,
        "records": records,
    });
    prune_json_nulls(&mut value);
    value
}

fn build_current_history_season_detail(
    season: &SeasonSnapshot,
    program_id: &ProgramId,
) -> serde_json::Value {
    let games = season
        .schedule
        .games
        .iter()
        .filter(|game| &game.home_program_id == program_id || &game.away_program_id == program_id)
        .map(|game| {
            let controlled_home = &game.home_program_id == program_id;
            let opponent_program_id = if controlled_home {
                &game.away_program_id
            } else {
                &game.home_program_id
            };
            let (team_score, opponent_score, result) = match &game.result {
                Some(score) => {
                    let (team_score, opponent_score) = if controlled_home {
                        (score.home_score, score.away_score)
                    } else {
                        (score.away_score, score.home_score)
                    };
                    (
                        Some(team_score),
                        Some(opponent_score),
                        Some(if team_score > opponent_score {
                            "win"
                        } else if team_score < opponent_score {
                            "loss"
                        } else {
                            "tie"
                        }),
                    )
                }
                None => (None, None, None),
            };
            serde_json::json!({
                "id": game.id,
                "opponentProgramId": opponent_program_id,
                "neutralSite": (game.venue_type == VenueType::Neutral).then_some(true),
                "status": game.status,
                "teamScore": team_score,
                "opponentScore": opponent_score,
                "result": result,
            })
        })
        .collect::<Vec<_>>();
    let controlled = season
        .standings
        .entries
        .iter()
        .find(|entry| &entry.program_id == program_id)
        .map(|entry| {
            serde_json::json!({
                "programId": program_id,
                "wins": entry.wins,
                "losses": entry.losses,
            })
        });
    let mut value = serde_json::json!({
        "seasonId": season.season_id,
        "seasonYear": season.season_year,
        "controlledProgram": controlled,
        "games": games,
        "awards": [],
        "records": [],
    });
    prune_json_nulls(&mut value);
    value
}

fn history_entity_view(
    entity: &HistoricalEntity,
    save: &AuthoritativeSaveSnapshot,
) -> serde_json::Value {
    let (entity_type, entity_id, display_name) = match entity {
        HistoricalEntity::Program(program_id) => (
            "program",
            program_id.to_string(),
            save.world
                .universe
                .programs
                .iter()
                .find(|program| program.id == *program_id)
                .map(|program| program.display_name.clone()),
        ),
        HistoricalEntity::Player(player_id) => (
            "player",
            player_id.to_string(),
            save.basketball
                .players
                .iter()
                .find(|player| player.id == *player_id)
                .map(|player| {
                    format!(
                        "{} {}",
                        player.identity.first_name, player.identity.last_name
                    )
                }),
        ),
        HistoricalEntity::Coach(coach_id) => (
            "coach",
            coach_id.to_string(),
            save.basketball
                .coaches
                .iter()
                .find(|coach| coach.id == *coach_id)
                .map(|coach| format!("{} {}", coach.first_name, coach.last_name)),
        ),
    };
    let mut value = serde_json::json!({
        "entityType": entity_type,
        "entityId": entity_id,
        "displayName": display_name,
    });
    prune_json_nulls(&mut value);
    value
}

fn prune_json_nulls(value: &mut serde_json::Value) {
    match value {
        serde_json::Value::Object(object) => {
            object.retain(|_, nested| !nested.is_null());
            for nested in object.values_mut() {
                prune_json_nulls(nested);
            }
        }
        serde_json::Value::Array(values) => {
            for nested in values {
                prune_json_nulls(nested);
            }
        }
        _ => {}
    }
}

const fn region_id(region: Region) -> &'static str {
    match region {
        Region::East => "east",
        Region::West => "west",
        Region::South => "south",
        Region::Midwest => "midwest",
    }
}

const fn region_name(region: Region) -> &'static str {
    match region {
        Region::East => "East",
        Region::West => "West",
        Region::South => "South",
        Region::Midwest => "Midwest",
    }
}

const fn round_id(round: TournamentRound) -> &'static str {
    match round {
        TournamentRound::FirstFour => "first-four",
        TournamentRound::RoundOf64 => "round-of-64",
        TournamentRound::RoundOf32 => "round-of-32",
        TournamentRound::Sweet16 => "sweet-16",
        TournamentRound::Elite8 => "elite-eight",
        TournamentRound::FinalFour => "final-four",
        TournamentRound::Championship => "championship",
    }
}

const fn round_label(round: TournamentRound) -> &'static str {
    match round {
        TournamentRound::FirstFour => "Opening Round",
        TournamentRound::RoundOf64 => "Round of 64",
        TournamentRound::RoundOf32 => "Round of 32",
        TournamentRound::Sweet16 => "Sweet 16",
        TournamentRound::Elite8 => "Elite Eight",
        TournamentRound::FinalFour => "Final Four",
        TournamentRound::Championship => "Championship",
    }
}

const fn round_order(round: TournamentRound) -> u8 {
    match round {
        TournamentRound::FirstFour => 0,
        TournamentRound::RoundOf64 => 1,
        TournamentRound::RoundOf32 => 2,
        TournamentRound::Sweet16 => 3,
        TournamentRound::Elite8 => 4,
        TournamentRound::FinalFour => 5,
        TournamentRound::Championship => 6,
    }
}

fn saved_dashboard(
    store: &SaveStore,
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
    program_id: &ProgramId,
    control: DynastyControlView,
) -> Result<WeekDashboard, DynastyError> {
    let mut dashboard = build_dashboard(save, season, program_id, control)?;
    dashboard.resumable_game = store
        .load_live_session_checkpoint()?
        .filter(|checkpoint| checkpoint.program_id == program_id.as_str())
        .map(|checkpoint| ResumableGame {
            game_id: checkpoint.game_id,
            session_id: checkpoint.session_id,
            mode: checkpoint.mode,
            snapshot_digest: checkpoint.snapshot_digest,
        });
    if season.current_day >= sim_world::postseason_checkpoint(&save.world)
        && let Some(record) = store.load_postseason_progress()?
        && record.controlled_program_id == program_id.as_str()
    {
        let progress = progress_from_record(&record, save, season)?;
        for (kind, game) in progress.controlled_finals(save)? {
            project_tournament_game(&mut dashboard, save, program_id, kind, &game)?;
        }
        if progress.phase == crate::postseason_progress::PostseasonPhase::OffseasonReview {
            dashboard.offseason_review = Some(offseason_review_view(store, &progress)?);
        }
        if let Some(pending) = &progress.pending_game {
            let mut game = pending.scheduled_game(&season.season_id);
            if let Some(result) = &pending.result {
                game.status = GameStatus::Final;
                game.result = Some(sim_models::GameResult {
                    home_score: result.home_score,
                    away_score: result.away_score,
                });
            }
            project_tournament_game(
                &mut dashboard,
                save,
                program_id,
                pending.tournament_kind,
                &game,
            )?;
        } else if progress.phase == crate::postseason_progress::PostseasonPhase::OffseasonReview
            && save.world.ruleset.id.as_str() == sim_world::DIVISION_ONE_RULESET
        {
            dashboard.summary.phase = SeasonPhase::SeasonArchive;
            dashboard.summary.day = save
                .world
                .ruleset
                .scheduling
                .phase_starts
                .iter()
                .find(|start| start.phase == SeasonPhase::SeasonArchive)
                .ok_or(DynastyError::Validation)?
                .start_day;
        }
    }
    Ok(dashboard)
}

fn project_tournament_game(
    dashboard: &mut WeekDashboard,
    save: &AuthoritativeSaveSnapshot,
    program_id: &ProgramId,
    kind: PendingTournamentKind,
    scheduled: &sim_models::ScheduledGame,
) -> Result<(), DynastyError> {
    let mut game = build_game_view(save, scheduled, program_id)?;
    let division_one = save.world.ruleset.id.as_str() == sim_world::DIVISION_ONE_RULESET;
    game.event_name = Some(match kind {
        PendingTournamentKind::Conference => "Conference tournament",
        PendingTournamentKind::National if division_one => "March Madness",
        PendingTournamentKind::National => "National tournament",
        PendingTournamentKind::Secondary => "Secondary tournament",
    });
    if division_one {
        dashboard.summary.day = game.day;
        dashboard.summary.phase = match kind {
            PendingTournamentKind::Conference => SeasonPhase::ConferenceTournament,
            _ => SeasonPhase::NationalPostseason,
        };
    }
    if let (Some(scored), Some(allowed)) = (game.team_score, game.opponent_score) {
        if scored > allowed {
            dashboard.wins += 1;
        } else {
            dashboard.losses += 1;
        }
        dashboard.recent_games.insert(0, game);
        return Ok(());
    }
    dashboard.advance_blocked_by_game_id = Some(game.game_id.clone());
    dashboard.next_game = Some(game.clone());
    dashboard.upcoming_games.insert(0, game);
    Ok(())
}

// Use the same stop for the recruiting reminder and the advance itself.
fn next_calendar_stop(
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
    program_id: &ProgramId,
) -> (u16, AdvanceStop, Option<String>) {
    let from_day = save.world.calendar.day_of_season;
    let next_game = season
        .schedule
        .games
        .iter()
        .filter(|game| {
            game.status == GameStatus::Scheduled
                && game.day > from_day
                && (game.home_program_id == *program_id || game.away_program_id == *program_id)
        })
        .min_by_key(|game| (game.day, game.id.clone()));
    let next_phase = save
        .world
        .ruleset
        .scheduling
        .phase_starts
        .iter()
        .find(|phase| phase.start_day > from_day);
    let season_end = sim_world::postseason_checkpoint(&save.world);
    let mut target_day = season_end;
    let mut stopped_for = AdvanceStop::SeasonEnd;
    let mut blocked_by_game_id = None;
    if let Some(phase) = next_phase
        && phase.start_day < target_day
    {
        target_day = phase.start_day;
        stopped_for = AdvanceStop::PhaseBoundary;
    }
    if let Some(game) = next_game
        && game.day <= target_day
    {
        target_day = game.day;
        stopped_for = AdvanceStop::ScheduledGame;
        blocked_by_game_id = Some(game.id.to_string());
    }
    if let Some(day) = sim_world::next_invitational_checkpoint(season, program_id)
        && day < target_day
    {
        target_day = day;
        stopped_for = AdvanceStop::PhaseBoundary;
        blocked_by_game_id = None;
    }
    (target_day, stopped_for, blocked_by_game_id)
}

fn build_dashboard(
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
    program_id: &ProgramId,
    control: DynastyControlView,
) -> Result<WeekDashboard, DynastyError> {
    let program_identity = save
        .world
        .universe
        .programs
        .iter()
        .find(|program| &program.id == program_id)
        .ok_or(DynastyError::NotFound)?;
    let program = build_program(save, program_identity).ok_or(DynastyError::NotFound)?;
    let standing = season
        .standings
        .entries
        .iter()
        .find(|entry| &entry.program_id == program_id)
        .ok_or(DynastyError::NotFound)?;
    let rank = season
        .rankings
        .polls
        .get(&PollKind::Media)
        .and_then(|entries| {
            entries
                .iter()
                .find(|entry| &entry.program_id == program_id)
                .map(|entry| entry.rank)
        });
    let mut program_games = season
        .schedule
        .games
        .iter()
        .filter(|game| &game.home_program_id == program_id || &game.away_program_id == program_id)
        .collect::<Vec<_>>();
    program_games.sort_by_key(|game| (game.day, game.id.clone()));
    let recent_games = program_games
        .iter()
        .rev()
        .filter(|game| game.status == GameStatus::Final)
        .map(|game| build_game_view(save, game, program_id))
        .collect::<Result<Vec<_>, _>>()?;
    let upcoming_games = program_games
        .iter()
        .filter(|game| game.status == GameStatus::Scheduled)
        .map(|game| build_game_view(save, game, program_id))
        .collect::<Result<Vec<_>, _>>()?;
    let next_game = upcoming_games.first().cloned();
    let advance_blocked_by_game_id = program_games
        .iter()
        .find(|game| game.status == GameStatus::Scheduled && game.day <= season.current_day)
        .map(|game| game.id.to_string());
    let poll_schedule =
        (save.world.ruleset.id.as_str() == sim_world::DIVISION_ONE_RULESET).then(|| {
            let (published, next) = sim_world::weekly_poll_days(season.current_day);
            let label = |day| regular_date_label(day, season.season_year);
            PollSchedule {
                published: published.and_then(label),
                next: (next <= sim_world::postseason_checkpoint(&save.world))
                    .then_some(next)
                    .and_then(label),
            }
        });
    Ok(WeekDashboard {
        poll_schedule,
        calendar_day: season.current_day,
        next_advance_day: if advance_blocked_by_game_id.is_some() {
            season.current_day
        } else {
            next_calendar_stop(save, season, program_id)
                .0
                .max(season.current_day)
        },
        summary: build_summary(save, season, program_id, control),
        program,
        offseason_review: None,
        resumable_game: None,
        wins: standing.wins,
        losses: standing.losses,
        conference_wins: standing.conference_wins,
        conference_losses: standing.conference_losses,
        rank,
        next_game,
        recent_games,
        upcoming_games,
        advance_blocked_by_game_id,
    })
}

// Day 160 is November 1 in the Division I calendar. The imported
// schedule contains local basketball dates, independent of the host timezone.
pub(crate) fn regular_date_label(day: u16, year: u16) -> Option<String> {
    let mut offset = day.checked_sub(160)?;
    let leap = (year + 1).is_multiple_of(4)
        && (!(year + 1).is_multiple_of(100) || (year + 1).is_multiple_of(400));
    for (month, days) in [
        ("Nov", 30),
        ("Dec", 31),
        ("Jan", 31),
        ("Feb", if leap { 29 } else { 28 }),
        ("Mar", 31),
        ("Apr", 30),
    ] {
        if offset < days {
            return Some(format!("{month} {}", offset + 1));
        }
        offset -= days;
    }
    None
}

fn build_game_view(
    save: &AuthoritativeSaveSnapshot,
    game: &sim_models::ScheduledGame,
    program_id: &ProgramId,
) -> Result<ScheduledGameView, DynastyError> {
    let is_home = &game.home_program_id == program_id;
    let opponent_id = if is_home {
        &game.away_program_id
    } else {
        &game.home_program_id
    };
    let opponent = save
        .world
        .universe
        .programs
        .iter()
        .find(|program| &program.id == opponent_id)
        .ok_or(DynastyError::NotFound)?;
    let (team_score, opponent_score) = match (&game.result, is_home) {
        (Some(result), true) => (Some(result.home_score), Some(result.away_score)),
        (Some(result), false) => (Some(result.away_score), Some(result.home_score)),
        (None, _) => (None, None),
    };
    let venue = match (game.venue_type, is_home) {
        (VenueType::Neutral, _) => "neutral",
        (VenueType::Home, true) => "home",
        (VenueType::Home, false) => "away",
    };
    Ok(ScheduledGameView {
        game_id: game.id.to_string(),
        day: game.day,
        date_label: if save.world.ruleset.id.as_str() == sim_world::DIVISION_ONE_RULESET {
            regular_date_label(game.day, save.world.calendar.season_year)
        } else {
            None
        },
        event_name: sim_world::invitational_label(&game.id)
            .or_else(|| game.conference_id.as_ref().map(|_| "Conference")),
        opponent_program_id: opponent_id.to_string(),
        opponent_name: opponent.display_name.clone(),
        venue,
        status: game.status,
        team_score,
        opponent_score,
    })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct RosterPlayerView {
    #[serde(skip_serializing_if = "Option::is_none")]
    skills: Option<PlayerAttributes>,
    id: String,
    first_name: String,
    last_name: String,
    jersey_number: String,
    primary_position: Position,
    secondary_positions: Vec<Position>,
    class_year: ClassYear,
    height_inches: u8,
    weight_pounds: u16,
    overall: u8,
    position_overalls: [u8; 5],
    stamina: u8,
    fatigue: u8,
    workload: u8,
    eligibility: EligibilityStatus,
    availability: Availability,
    can_compete: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RotationPositionMinutesView {
    position: Position,
    minutes: u16,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct RotationAssignmentView {
    player_id: String,
    position_minutes: Vec<RotationPositionMinutesView>,
    total_minutes: u16,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProgramRosterView {
    #[serde(skip_serializing_if = "Option::is_none")]
    scouting: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    season_lineups: Option<Vec<crate::rotation_results::SeasonLineup>>,
    summary: DynastySummary,
    program: ProgramView,
    basketball_revision: u64,
    regulation_minutes: u16,
    players: Vec<RosterPlayerView>,
    assignments: Vec<RotationAssignmentView>,
    #[serde(skip_serializing_if = "Option::is_none")]
    coaching: Option<sim_models::RotationCoaching>,
}

fn build_roster(
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
    presentation: &sim_models::UniverseSnapshot,
    program_id: &ProgramId,
    control: DynastyControlView,
) -> Result<ProgramRosterView, DynastyError> {
    let program_identity = presentation
        .programs
        .iter()
        .find(|program| &program.id == program_id)
        .ok_or(DynastyError::NotFound)?;
    let empty_prestiges = BTreeMap::new();
    let program =
        build_program_with_universe(save, presentation, program_identity, &empty_prestiges)
            .ok_or(DynastyError::NotFound)?;
    let roster = save
        .basketball
        .rosters
        .iter()
        .find(|roster| &roster.program_id == program_id)
        .ok_or(DynastyError::NotFound)?;
    let rotation = save
        .basketball
        .rotations
        .iter()
        .find(|rotation| &rotation.program_id == program_id)
        .ok_or(DynastyError::NotFound)?;
    let players_by_id = save
        .basketball
        .players
        .iter()
        .map(|player| (&player.id, player))
        .collect::<BTreeMap<_, _>>();
    let players = roster
        .player_ids
        .iter()
        .enumerate()
        .map(|(index, player_id)| {
            players_by_id
                .get(player_id)
                .copied()
                .map(|player| build_player(player, index))
                .ok_or(DynastyError::NotFound)
        })
        .collect::<Result<Vec<_>, _>>()?;
    let assignments = rotation
        .assignments
        .iter()
        .map(|assignment| RotationAssignmentView {
            player_id: assignment.player_id.to_string(),
            position_minutes: assignment
                .position_minutes
                .iter()
                .map(|minutes| RotationPositionMinutesView {
                    position: minutes.position,
                    minutes: minutes.minutes,
                })
                .collect(),
            total_minutes: assignment.total_minutes,
        })
        .collect();
    Ok(ProgramRosterView {
        scouting: None,
        season_lineups: None,
        summary: build_summary(save, season, program_id, control),
        program,
        basketball_revision: save.basketball.revision,
        regulation_minutes: rotation.regulation_minutes,
        coaching: rotation.coaching.clone(),
        players,
        assignments,
    })
}

fn build_player(player: &Player, index: usize) -> RosterPlayerView {
    let overall = position_aware_overall(&player.attributes, player.positions.primary);
    RosterPlayerView {
        skills: None,
        id: player.id.to_string(),
        first_name: player.identity.first_name.clone(),
        last_name: player.identity.last_name.clone(),
        jersey_number: sim_world::jersey_number(&player.id, index),
        primary_position: player.positions.primary,
        secondary_positions: player.positions.secondary.clone(),
        class_year: player.eligibility.class_year,
        height_inches: player.measurements.height_inches,
        weight_pounds: player.measurements.weight_pounds,
        overall,
        position_overalls: Position::ALL.map(|p| position_aware_overall(&player.attributes, p)),
        stamina: player.attributes.stamina.value(),
        fatigue: player.health.short_term_fatigue.value(),
        workload: player.health.long_term_workload.value(),
        eligibility: player.eligibility.status,
        availability: player.health.availability,
        can_compete: player.can_play(player.positions.primary),
    }
}

/// Presentation-only basketball overall for roster views.
///
/// The possession engine continues to consume the underlying attributes. This
/// projection gives each primary position a stable basketball-specific lens
/// instead of treating every attribute as equally important for every role.
pub(crate) fn position_aware_overall(attributes: &PlayerAttributes, position: Position) -> u8 {
    // Attribute order matches `PlayerAttributes::values`.
    let weights: [u32; 15] = match position {
        Position::PointGuard => [7, 4, 10, 3, 17, 17, 10, 1, 1, 3, 10, 2, 5, 4, 6],
        Position::ShootingGuard => [10, 7, 16, 4, 10, 6, 14, 2, 2, 4, 8, 3, 7, 3, 4],
        Position::SmallForward => [10, 6, 12, 3, 6, 6, 13, 8, 5, 7, 6, 5, 8, 2, 3],
        Position::PowerForward => [14, 4, 6, 2, 2, 4, 5, 15, 10, 13, 3, 10, 6, 2, 4],
        Position::Center => [15, 2, 3, 3, 1, 4, 2, 18, 13, 15, 2, 10, 6, 2, 4],
    };
    let total_weight = weights.iter().sum::<u32>();
    let weighted_total = attributes
        .values()
        .iter()
        .zip(weights)
        .map(|(rating, weight)| u32::from(rating.value()) * weight)
        .sum::<u32>();
    let rounded = (weighted_total + total_weight / 2) / total_weight;
    u8::try_from(rounded.clamp(1, 100)).unwrap_or(100)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct CreateDynastyResult {
    contract_version: u16,
    request_id: String,
    mode: DynastyMode,
    summary: DynastySummary,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LoadDynastySummaryResult {
    contract_version: u16,
    request_id: String,
    summary: DynastySummary,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LoadWeekDashboardResult {
    contract_version: u16,
    request_id: String,
    dashboard: WeekDashboard,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LoadLeagueSnapshotResult {
    contract_version: u16,
    request_id: String,
    league: LeagueSnapshotView,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LeagueMemoryCommandResult {
    contract_version: u16,
    request_id: String,
    idempotent_replay: bool,
    authority: LeagueMemoryAuthority,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LoadLeagueMemoryPageResult {
    contract_version: u16,
    request_id: String,
    page: LeagueMemoryPage,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LoadPostseasonHistoryResult {
    contract_version: u16,
    request_id: String,
    tournament: serde_json::Value,
    history_index: serde_json::Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    selected_season: Option<serde_json::Value>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ListProgramsResult {
    contract_version: u16,
    request_id: String,
    programs: Vec<ProgramView>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct GetProgramRosterResult {
    contract_version: u16,
    request_id: String,
    roster: ProgramRosterView,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateProgramRotationResult {
    contract_version: u16,
    request_id: String,
    roster: ProgramRosterView,
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "kebab-case")]
enum AdvanceStop {
    ScheduledGame,
    PostseasonGame,
    OffseasonReview,
    PhaseBoundary,
    SeasonEnd,
    SeasonTransition,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct OffseasonReviewView {
    season_id: String,
    season_year: u16,
    national_champion_program_id: String,
    secondary_champion_program_id: String,
    postseason_games_simulated: usize,
    domain_refs: OffseasonDomainRefs,
    ready_to_commit: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct OffseasonDomainRefs {
    recruiting: Option<OffseasonDomainRef>,
    economy: Option<OffseasonDomainRef>,
    development: Option<OffseasonDomainRef>,
    careers: Option<OffseasonDomainRef>,
    programs: OffseasonDomainRef,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct OffseasonDomainRef {
    revision: u64,
    digest: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PostseasonGameView {
    tournament_kind: PendingTournamentKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    conference_id: Option<String>,
    bracket_game_id: String,
    game_id: String,
    home_program_id: String,
    away_program_id: String,
    day: u16,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SeasonTransitionView {
    completed_season_id: String,
    completed_season_year: u16,
    archive_digest: String,
    history_digest: String,
    national_champion_program_id: String,
    secondary_champion_program_id: String,
    postseason_games_simulated: usize,
    next_season_id: String,
    next_season_year: u16,
    reset_domains: Vec<&'static str>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct AdvanceCalendarResult {
    contract_version: u16,
    request_id: String,
    advanced: bool,
    from_day: u16,
    to_day: u16,
    stopped_for: AdvanceStop,
    #[serde(skip_serializing_if = "Option::is_none")]
    blocked_by_game_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pending_postseason_game: Option<PostseasonGameView>,
    #[serde(skip_serializing_if = "Option::is_none")]
    offseason_review: Option<OffseasonReviewView>,
    dashboard: WeekDashboard,
    #[serde(skip_serializing_if = "Option::is_none")]
    season_transition: Option<SeasonTransitionView>,
}

#[cfg(test)]
mod tests {
    use std::collections::{BTreeMap, BTreeSet};
    use std::path::Path;

    use rusqlite::Connection;
    use sim_careers::{
        CareersAction, CareersAuthorityMode, initialize_production_careers, production_draft_inputs,
    };
    use sim_core::{build_postgame_analytics, simulate_detailed_game};
    use sim_economy::{
        BudgetPurpose, BuyoutClause, CoachChangeClause, EconomyAction, EconomyPlan,
        EndorsementDrivers, SponsorCategory, canonical_agreement, canonical_endorsement_deal,
        dollars, initialize_production_economy,
    };
    use sim_models::{
        ClassYear, GameId, GameResult, GameStatus, PlayerAttributes, PollKind, Position, ProgramId,
        Rating, SeasonSnapshot,
    };
    use sim_orchestrator::{
        DomainKind, PersistedSeasonBoundary, advance_persisted_careers_boundary,
        advance_persisted_season_boundary_preserving_supplemental,
        attach_persisted_careers_boundary, attach_persisted_programs_boundary,
        build_postseason_boundary_input, create_persisted_season_boundary,
        create_persisted_season_boundary_with_recruiting,
        create_persisted_season_boundary_with_recruiting_and_economy, economy_state_reference,
        validate_persisted_season_boundary_with_programs,
        validate_persisted_season_boundary_with_recruiting_and_programs,
    };
    use sim_postseason::{AwardKind, HistoricalEntity, HistoryStore};
    use sim_recruiting::{CommitmentState, initialize_production_recruiting};
    use sim_storage::{BackupOptions, StorageCoordinator};
    use sim_world::{
        PersistenceError, SAVE_SCHEMA_SUPPORT, SaveBackupVerifier, SaveStore, ScheduledGameResult,
        conference_standings, plan_season_advance, record_game_results, season_snapshot_digest,
    };
    use tempfile::tempdir;

    use super::{
        DynastyCommand, DynastyError, NativeOutcome, complete_postseason, execute,
        orchestration_record, persist_calendar_and_slate, position_aware_overall,
        rollover_completed_season, simulate_national_slate,
    };
    use crate::postseason_progress::{
        PostseasonAdvance, advance_postseason_progress, attach_controlled_result,
        initialize_postseason_progress,
    };

    fn command(json: &str) -> DynastyCommand {
        serde_json::from_str(json).expect("valid test command")
    }

    #[test]
    fn division_one_dynasty_from_auburn_to_selection_and_archive() {
        let directory = tempdir().unwrap();
        let path = directory.path().join("division-one.sqlite");
        let created = execute(
            command(
                r#"{
            "kind":"create-dynasty","contractVersion":1,
            "request":{"contractVersion":1,"requestId":"sec-create","mode":"program",
            "programId":"prg_00000002","seed":"2026",
            "rules":{"preset":"division-one-2026","startSeason":2026}}
        }"#,
            ),
            &path,
        )
        .expect("create and configure Auburn");
        assert_eq!(created["summary"]["programCount"], 365);
        let opponent = execute(command(r#"{
            "kind":"get-program-roster","contractVersion":1,
            "request":{"contractVersion":1,"requestId":"scout","programId":"prg_00000333","includeScouting":true}
        }"#), &path).unwrap();
        let team = &opponent["roster"];
        assert_eq!(team["program"]["id"], "prg_00000333");
        assert_eq!(team["summary"]["control"]["programId"], "prg_00000002");
        assert_eq!(
            team["summary"]["authoritativeDigest"],
            created["summary"]["authoritativeDigest"]
        );
        assert!(team["scouting"]["coach"]["name"].is_string());
        assert_eq!(
            team["scouting"]["quadrants"],
            serde_json::json!([[0, 0], [0, 0], [0, 0], [0, 0]])
        );
        assert!(
            team["scouting"]["boxScoreIds"]
                .as_array()
                .unwrap()
                .is_empty()
        );
        assert!(team["scouting"]["seasons"].as_array().unwrap().is_empty());
        assert!(team["players"][0]["skills"]["passing"].is_number());
        let mut store = SaveStore::open(&path).unwrap();
        let mut save = store.load_authoritative_save_snapshot().unwrap();
        let mut season = store.load_season_snapshot().unwrap().unwrap();
        let id = sim_models::ProgramId::new("prg_00000002").unwrap();
        let dashboard = super::build_dashboard(
            &save,
            &season,
            &id,
            super::load_dynasty_control(&store).unwrap(),
        )
        .unwrap();
        assert_eq!(dashboard.program.display_name, "Auburn Tigers");
        assert_eq!(dashboard.program.conference_name, "SEC");
        let polls = dashboard.poll_schedule.as_ref().unwrap();
        assert_eq!(polls.published, None);
        assert_eq!(polls.next.as_deref(), Some("Nov 9"));
        assert_eq!(dashboard.upcoming_games.len(), 30);
        let dates = dashboard
            .upcoming_games
            .iter()
            .filter(|g| g.opponent_name == "Alabama Crimson Tide")
            .map(|g| (g.date_label.as_deref().unwrap(), g.venue))
            .collect::<Vec<_>>();
        assert_eq!(dates, [("Jan 30", "away"), ("Mar 6", "home")]);
        // Drive the actual SQLite calendar through the last D-I regular-season
        // date, supplying scores as each conditional group becomes known.
        for round in 0..6 {
            let results = season
                .schedule
                .games
                .iter()
                .filter(|g| g.result.is_none())
                .map(|g| ScheduledGameResult {
                    game_id: g.id.clone(),
                    home_score: 80,
                    away_score: 70,
                })
                .collect::<Vec<_>>();
            if results.is_empty() {
                break;
            }
            super::persist_calendar_and_slate(
                &mut store,
                &save,
                &season,
                286 - season.current_day,
                &results,
                &format!("sec-slate-{round}"),
            )
            .unwrap();
            (save, season) = super::load_save(&store).unwrap();
        }
        drop(store);
        let request = |kind: &str, request_id: &str| {
            execute(command(&format!(
            r#"{{"kind":"{kind}","contractVersion":1,"request":{{"contractVersion":1,"requestId":"{request_id}","programId":"{id}"}}}}"#)), &path).unwrap()
        };
        let march = request("advance-calendar", "march");
        assert_eq!(march["toDay"], 287);
        assert_eq!(
            march["dashboard"]["pollSchedule"],
            serde_json::json!({"published": "Mar 8"})
        );
        let scout = execute(command(r#"{
            "kind":"get-program-roster","contractVersion":1,
            "request":{"contractVersion":1,"requestId":"march-scout","programId":"prg_00000333","includeScouting":true}
        }"#), &path).unwrap();
        let quadrants: [[u16; 2]; 4] =
            serde_json::from_value(scout["roster"]["scouting"]["quadrants"].clone()).unwrap();
        let alabama = sim_world::rankings::season_sheets(&season, season.current_day)
            .into_iter()
            .find(|team| team.resume.program_id.as_str() == "prg_00000333")
            .unwrap();
        assert_eq!(quadrants, alabama.evidence.quadrants);
        assert!(quadrants[..3].iter().flatten().sum::<u16>() > 0);
        assert_eq!(
            quadrants.iter().map(|q| q[0]).sum::<u16>(),
            alabama.resume.wins
        );
        assert_eq!(
            quadrants.iter().map(|q| q[1]).sum::<u16>(),
            alabama.resume.losses
        );
        let tournament = request("advance-calendar", "sec-tournament");
        assert_eq!(tournament["stoppedFor"], "postseason-game");
        let reopened = request("load-week-dashboard", "sec-reopen");
        assert_eq!(reopened["dashboard"], tournament["dashboard"]);
        assert_eq!(
            reopened["dashboard"]["nextGame"]["gameId"],
            tournament["blockedByGameId"]
        );
        let store = SaveStore::open(&path).unwrap();
        let (save, season) = super::load_save(&store).unwrap();
        let record = store.load_postseason_progress().unwrap().unwrap();
        let mut progress = super::progress_from_record(&record, &save, &season).unwrap();
        let view = execute(
            command(
                r#"{"kind":"load-postseason-history","contractVersion":1,
        "request":{"contractVersion":1,"requestId":"sec-watch"}}"#,
            ),
            &path,
        )
        .unwrap();
        let watch = &view["tournament"]["projection"];
        let teams = watch["teams"].as_array().unwrap();
        let day = progress.pending_game.as_ref().unwrap().day;
        let expected = progress
            .conference_brackets
            .iter()
            .filter(|b| {
                b.automatic_bid.is_some()
                    && b.games
                        .iter()
                        .all(|g| sim_postseason::conference_game_day(&b.conference_id, g) <= day)
            })
            .count();
        assert_eq!(
            teams.iter().filter(|t| t["bid"] == "clinched").count(),
            expected
        );
        assert!(expected < progress.automatic_bids.len());
        let history = super::load_history_store(&store).unwrap();
        for _ in 0..16 {
            match advance_postseason_progress(&save, &season, progress, &history, false)
                .expect("advance real brackets")
            {
                PostseasonAdvance::Pending(mut next) => {
                    let game = next.pending_game.as_ref().unwrap();
                    let mut dashboard = super::build_dashboard(
                        &save,
                        &season,
                        &id,
                        super::load_dynasty_control(&store).unwrap(),
                    )
                    .unwrap();
                    for (kind, prior) in next.controlled_finals(&save).unwrap() {
                        super::project_tournament_game(&mut dashboard, &save, &id, kind, &prior)
                            .unwrap();
                    }
                    assert_eq!(
                        dashboard.recent_games.len(),
                        usize::from(dashboard.wins + dashboard.losses)
                    );
                    assert_eq!(dashboard.conference_wins + dashboard.conference_losses, 18);
                    super::project_tournament_game(
                        &mut dashboard,
                        &save,
                        &id,
                        game.tournament_kind,
                        &game.scheduled_game(&season.season_id),
                    )
                    .unwrap();
                    assert_eq!(dashboard.summary.day, game.day);
                    assert_eq!(dashboard.upcoming_games.len(), 1);
                    assert_eq!(
                        dashboard.next_game.as_ref().unwrap().game_id,
                        game.source_game_id.as_str()
                    );
                    assert_eq!(
                        dashboard.advance_blocked_by_game_id.as_deref(),
                        Some(game.source_game_id.as_str())
                    );
                    if next.national_bracket.is_some() {
                        let view =
                            super::build_tournament_history(&save, &season, &id, None, Some(&next));
                        assert_eq!(
                            view["selectionSnapshot"]["entries"]
                                .as_array()
                                .unwrap()
                                .len(),
                            76
                        );
                        assert_eq!(view["bracket"]["games"].as_array().unwrap().len(), 75);
                    }
                    let scores = if game.participants[0] == id {
                        (85, 71)
                    } else {
                        (71, 85)
                    };
                    let game_id = game.source_game_id.clone();
                    attach_controlled_result(
                        &mut next,
                        &game_id,
                        scores.0,
                        scores.1,
                        "a".repeat(64),
                    )
                    .unwrap();
                    if next.selection.is_none() {
                        let watch = crate::bracketology::forecast(
                            &season,
                            &save.world.save_seed,
                            Some(&next),
                        )
                        .unwrap();
                        let team = watch["teams"]
                            .as_array()
                            .unwrap()
                            .iter()
                            .find(|t| t["programId"] == id.as_str())
                            .unwrap();
                        assert_eq!(team["wins"], dashboard.wins + 1);
                    }
                    progress = next;
                }
                PostseasonAdvance::OffseasonReview(next) => {
                    let finals = next.controlled_finals(&save).unwrap();
                    assert_eq!(next.automatic_bids.len(), 32);
                    assert_eq!(next.selection.as_ref().unwrap().national_field.len(), 76);
                    let PostseasonAdvance::Complete(final_state) =
                        advance_postseason_progress(&save, &season, next, &history, true).unwrap()
                    else {
                        panic!("expected completed archive")
                    };
                    assert_eq!(final_state.national_champion_id, id);
                    let archive = final_state.history.archives.last().unwrap();
                    let scouting = super::scouting_season(archive, &id).unwrap();
                    assert_eq!(scouting["champion"], true);
                    assert_eq!(scouting["nationalBid"], true);
                    let detail = super::build_history_season_detail(archive, &id, &save);
                    assert_eq!(
                        detail["games"].as_array().unwrap().last().unwrap()["id"],
                        finals.last().unwrap().1.id.as_str()
                    );
                    for (_, expected) in finals {
                        let score = archive
                            .game_results
                            .iter()
                            .find(|g| g.game_id == expected.id)
                            .unwrap();
                        let archived = crate::postseason_progress::archived_tournament_final(
                            &save, &season, archive, score,
                        )
                        .unwrap();
                        assert_eq!(archived, expected);
                    }
                    return;
                }
                PostseasonAdvance::Complete(_) => panic!("skipped offseason review"),
            }
        }
        panic!("postseason did not terminate");
    }

    #[test]
    fn explicit_current_season_history_projects_exact_controlled_schedule() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("current-history.sqlite");
        let created = execute(
            command(
                r#"{
                  "kind":"create-dynasty",
                  "contractVersion":1,
                  "request":{
                    "contractVersion":1,
                    "requestId":"current-history-create",
                    "mode":"program",
                    "seed":"7331",
                    "rules":{"preset":"coastline-v1","startSeason":2026}
                  }
                }"#,
            ),
            &database_path,
        )
        .expect("create dynasty");
        let program_id = created["summary"]["defaultProgramId"]
            .as_str()
            .expect("default program")
            .to_owned();
        execute(
            command(&format!(
                r#"{{
                  "kind":"configure-dynasty-control",
                  "contractVersion":1,
                  "request":{{
                    "contractVersion":1,
                    "requestId":"current-history-control",
                    "mode":"program",
                    "programId":"{program_id}"
                  }}
                }}"#
            )),
            &database_path,
        )
        .expect("configure dynasty control");
        let store = SaveStore::open(&database_path).expect("store");
        let season = store
            .load_season_snapshot()
            .expect("season")
            .expect("season exists");
        let due = season
            .schedule
            .games
            .iter()
            .filter(|game| {
                game.home_program_id.as_str() == program_id
                    || game.away_program_id.as_str() == program_id
            })
            .min_by_key(|game| (game.day, game.id.clone()))
            .expect("controlled game")
            .clone();
        let season_id = season.season_id.to_string();
        drop(store);
        let mut reached_due = false;
        for step in 0..80 {
            let advanced = execute(
                command(&format!(
                    r#"{{
                      "kind":"advance-calendar",
                      "contractVersion":1,
                      "request":{{
                        "contractVersion":1,
                        "requestId":"current-history-advance-{step}",
                        "programId":"{program_id}"
                      }}
                    }}"#
                )),
                &database_path,
            )
            .expect("advance to controlled game");
            if advanced["stoppedFor"] == "scheduled-game" {
                assert_eq!(advanced["blockedByGameId"], due.id.as_str());
                reached_due = true;
                break;
            }
        }
        assert!(reached_due);
        let started = crate::live_game::execute_test_command(
            "start-live-game-session",
            serde_json::json!({
                "contractVersion": 1,
                "requestId": "current-history-start",
                "programId": program_id,
                "gameId": due.id.as_str(),
                "mode": "instant"
            }),
            &database_path,
        )
        .expect("start due game");
        let finished = crate::live_game::execute_test_command(
            "finish-live-game-session",
            serde_json::json!({
                "contractVersion": 1,
                "requestId": "current-history-finish",
                "sessionId": started["session"]["sessionId"],
                "expectedSnapshotDigest": started["session"]["snapshotDigest"]
            }),
            &database_path,
        )
        .expect("finish due game");
        let current = execute(
            command(&format!(
                r#"{{
                  "kind":"load-postseason-history",
                  "contractVersion":1,
                  "request":{{
                    "contractVersion":1,
                    "requestId":"current-history-load",
                    "seasonId":"{season_id}"
                  }}
                }}"#
            )),
            &database_path,
        )
        .expect("load explicit current season history");
        assert_eq!(current["selectedSeason"]["seasonId"], season_id);
        assert_eq!(current["selectedSeason"]["seasonYear"], 2026);
        let controlled = &current["selectedSeason"]["controlledProgram"];
        assert_eq!(controlled["programId"], program_id);
        assert_eq!(
            controlled["wins"].as_u64().unwrap_or(0) + controlled["losses"].as_u64().unwrap_or(0),
            1
        );
        let games = current["selectedSeason"]["games"]
            .as_array()
            .expect("current games");
        let final_game = games
            .iter()
            .find(|game| game["id"] == due.id.as_str())
            .expect("exact final game");
        assert_eq!(final_game["status"], "final");
        let controlled_home = due.home_program_id.as_str() == program_id;
        let expected_team_score = if controlled_home {
            finished["analytics"]["recap"]["homeScore"].clone()
        } else {
            finished["analytics"]["recap"]["awayScore"].clone()
        };
        let expected_opponent_score = if controlled_home {
            finished["analytics"]["recap"]["awayScore"].clone()
        } else {
            finished["analytics"]["recap"]["homeScore"].clone()
        };
        assert_eq!(final_game["teamScore"], expected_team_score);
        assert_eq!(final_game["opponentScore"], expected_opponent_score);
        assert_eq!(
            final_game["result"],
            if expected_team_score.as_u64() > expected_opponent_score.as_u64() {
                "win"
            } else {
                "loss"
            }
        );
        assert_eq!(
            final_game["opponentProgramId"],
            if controlled_home {
                due.away_program_id.as_str()
            } else {
                due.home_program_id.as_str()
            }
        );
        assert!(games.iter().any(|game| game["status"] == "scheduled"));

        let unknown = execute(
            command(
                r#"{
                  "kind":"load-postseason-history",
                  "contractVersion":1,
                  "request":{
                    "contractVersion":1,
                    "requestId":"current-history-unknown",
                    "seasonId":"ssn_99999999"
                  }
                }"#,
            ),
            &database_path,
        )
        .expect_err("unknown season remains not found");
        assert!(matches!(unknown, DynastyError::NotFound));
    }

    fn rating(value: u8) -> Rating {
        Rating::new(value).expect("test rating is valid")
    }

    fn uniform_attributes(value: u8) -> PlayerAttributes {
        let value = rating(value);
        PlayerAttributes {
            finishing: value,
            midrange: value,
            three_point: value,
            free_throw: value,
            ball_handling: value,
            passing: value,
            perimeter_defense: value,
            interior_defense: value,
            offensive_rebounding: value,
            defensive_rebounding: value,
            speed: value,
            strength: value,
            athleticism: value,
            stamina: value,
            basketball_iq: value,
        }
    }

    #[test]
    fn roster_overall_values_point_guard_creation_more_than_interior_size() {
        let baseline = uniform_attributes(60);
        let mut creator = baseline.clone();
        creator.ball_handling = rating(90);
        creator.passing = rating(90);
        let mut interior_specialist = baseline.clone();
        interior_specialist.interior_defense = rating(90);
        interior_specialist.offensive_rebounding = rating(90);
        interior_specialist.defensive_rebounding = rating(90);

        let baseline_overall = position_aware_overall(&baseline, Position::PointGuard);
        let creator_overall = position_aware_overall(&creator, Position::PointGuard);
        let interior_overall = position_aware_overall(&interior_specialist, Position::PointGuard);

        assert!(creator_overall > baseline_overall);
        assert!(creator_overall > interior_overall);
    }

    #[test]
    fn roster_overall_values_center_interior_defense_and_rebounding_most() {
        let baseline = uniform_attributes(60);
        let mut interior_anchor = baseline.clone();
        interior_anchor.interior_defense = rating(90);
        interior_anchor.offensive_rebounding = rating(90);
        interior_anchor.defensive_rebounding = rating(90);
        let mut perimeter_creator = baseline.clone();
        perimeter_creator.ball_handling = rating(90);
        perimeter_creator.passing = rating(90);
        perimeter_creator.perimeter_defense = rating(90);

        let baseline_overall = position_aware_overall(&baseline, Position::Center);
        let interior_overall = position_aware_overall(&interior_anchor, Position::Center);
        let perimeter_overall = position_aware_overall(&perimeter_creator, Position::Center);

        assert!(interior_overall > baseline_overall);
        assert!(interior_overall > perimeter_overall);
    }

    #[test]
    fn roster_overall_is_bounded_and_has_stable_position_outputs() {
        for position in Position::ALL {
            assert_eq!(
                position_aware_overall(&uniform_attributes(25), position),
                25
            );
            assert_eq!(
                position_aware_overall(&uniform_attributes(99), position),
                99
            );
        }

        let attributes = PlayerAttributes {
            finishing: rating(75),
            midrange: rating(65),
            three_point: rating(80),
            free_throw: rating(70),
            ball_handling: rating(90),
            passing: rating(88),
            perimeter_defense: rating(72),
            interior_defense: rating(55),
            offensive_rebounding: rating(45),
            defensive_rebounding: rating(58),
            speed: rating(84),
            strength: rating(50),
            athleticism: rating(78),
            stamina: rating(76),
            basketball_iq: rating(82),
        };
        let overalls = Position::ALL.map(|position| position_aware_overall(&attributes, position));

        assert_eq!(overalls, [79, 76, 72, 66, 64]);
        assert!(overalls.iter().all(|overall| (1..=100).contains(overall)));
        assert_eq!(
            overalls,
            Position::ALL.map(|position| position_aware_overall(&attributes, position))
        );
    }

    fn advance_until_controlled_game(
        database_path: &Path,
        program_id: &ProgramId,
        request_prefix: &str,
        previous_checkpoint_sequence: &mut u64,
        previous_season_revision: &mut u64,
    ) -> serde_json::Value {
        for step in 0..16 {
            let response = execute(
                command(&format!(
                    r#"{{
                      "kind":"advance-calendar",
                      "contractVersion":1,
                      "request":{{
                        "contractVersion":1,
                        "requestId":"{request_prefix}-{step}",
                        "programId":"{program_id}"
                      }}
                    }}"#
                )),
                database_path,
            )
            .expect("advance toward controlled game");
            let store = SaveStore::open(database_path).expect("reopen after advance");
            let season = store
                .load_season_snapshot()
                .expect("load season after advance")
                .expect("season");
            let checkpoint = store
                .load_orchestration_checkpoint()
                .expect("load checkpoint after advance")
                .expect("checkpoint");
            assert!(checkpoint.sequence > *previous_checkpoint_sequence);
            assert!(season.revision > *previous_season_revision);
            assert_eq!(checkpoint.season_revision, season.revision);
            *previous_checkpoint_sequence = checkpoint.sequence;
            *previous_season_revision = season.revision;
            if response["stoppedFor"] == "scheduled-game" {
                return response;
            }
        }
        panic!("controlled game was not reached within the bounded season window");
    }

    fn finalize_controlled_game(
        database_path: &Path,
        game_id: &str,
        request_id: &str,
    ) -> (GameId, GameResult, u64, u64) {
        let mut store = SaveStore::open(database_path).expect("open for controlled final");
        let save = store
            .load_authoritative_save_snapshot()
            .expect("load save for controlled final");
        let season = store
            .load_season_snapshot()
            .expect("load season for controlled final")
            .expect("season");
        let scheduled = season
            .schedule
            .games
            .iter()
            .find(|game| game.id.as_str() == game_id)
            .expect("scheduled controlled game")
            .clone();
        assert_eq!(scheduled.status, GameStatus::Scheduled);
        let input = crate::live_game::build_authoritative_game_input(&save, &scheduled)
            .expect("authoritative detailed input");
        let result = simulate_detailed_game(&input).expect("simulate controlled game");
        let analytics =
            build_postgame_analytics(&input, &result).expect("build controlled analytics");
        let checkpoint = store
            .load_orchestration_checkpoint()
            .expect("load controlled checkpoint")
            .expect("checkpoint");
        let previous_sequence = checkpoint.sequence;
        let expected_checkpoint_digest = checkpoint.checkpoint_digest.clone();
        let persisted = store
            .persist_detailed_game_with_orchestration(
                season.revision,
                input,
                result.clone(),
                analytics,
                &expected_checkpoint_digest,
                |world, season, previous| {
                    let previous_boundary: PersistedSeasonBoundary =
                        serde_json::from_str(&previous.payload_json)
                            .map_err(|error| error.to_string())?;
                    let next = advance_persisted_season_boundary_preserving_supplemental(
                        &previous_boundary,
                        world,
                        season,
                    )
                    .map_err(|error| error.to_string())?;
                    super::orchestration_record(request_id, &next)
                        .map_err(|error| format!("{error:?}"))
                },
            )
            .expect("persist controlled game");
        let updated_checkpoint = store
            .load_orchestration_checkpoint()
            .expect("load updated controlled checkpoint")
            .expect("checkpoint");
        assert_eq!(updated_checkpoint.sequence, previous_sequence + 1);
        assert_eq!(
            updated_checkpoint.previous_checkpoint_digest.as_deref(),
            Some(expected_checkpoint_digest.as_str())
        );
        assert_eq!(
            updated_checkpoint.season_revision,
            persisted.persisted_season_revision
        );
        (
            scheduled.id,
            GameResult {
                home_score: result.home.points,
                away_score: result.away.points,
            },
            persisted.persisted_season_revision,
            updated_checkpoint.sequence,
        )
    }

    struct FullSeasonEvidence {
        digest: String,
        season: SeasonSnapshot,
        result_count: usize,
        controlled_result_count: usize,
    }

    fn run_full_regular_season(database_path: &Path, request_label: &str) -> FullSeasonEvidence {
        let mut store = SaveStore::open(database_path).expect("open full-season store");
        let _world = store
            .create_generated_world(2_718_281, 2026)
            .expect("create full-season dynasty");
        let opening = store
            .load_season_snapshot()
            .expect("load opening full season")
            .expect("season");
        let scheduled_count = opening.schedule.games.len();
        let controlled_program_id = opening
            .schedule
            .games
            .iter()
            .min_by_key(|game| (game.day, game.id.clone()))
            .expect("opening game")
            .home_program_id
            .clone();
        let controlled_schedule_ids = opening
            .schedule
            .games
            .iter()
            .filter(|game| {
                game.home_program_id == controlled_program_id
                    || game.away_program_id == controlled_program_id
            })
            .map(|game| game.id.clone())
            .collect::<BTreeSet<_>>();
        drop(store);

        let mut controlled_result_ids = BTreeSet::new();
        for step in 0..1_024_u16 {
            let before_store = SaveStore::open(database_path).expect("open before season step");
            let before = before_store
                .load_season_snapshot()
                .expect("load before season step")
                .expect("season");
            let before_final_count = before
                .schedule
                .games
                .iter()
                .filter(|game| game.status == GameStatus::Final)
                .count();
            drop(before_store);
            if before_final_count == scheduled_count {
                break;
            }

            let response = execute(
                command(&format!(
                    r#"{{
                      "kind":"advance-calendar",
                      "contractVersion":1,
                      "request":{{
                        "contractVersion":1,
                        "requestId":"full-season-{request_label}-{step}",
                        "programId":"{controlled_program_id}"
                      }}
                    }}"#
                )),
                database_path,
            )
            .expect("advance full season");
            if response["stoppedFor"] == "scheduled-game" {
                let game_id = response["blockedByGameId"]
                    .as_str()
                    .expect("controlled game ID");
                let mut game_store =
                    SaveStore::open(database_path).expect("open controlled full-season game");
                let save = game_store
                    .load_authoritative_save_snapshot()
                    .expect("load controlled full-season save");
                let season = game_store
                    .load_season_snapshot()
                    .expect("load controlled full-season season")
                    .expect("season");
                let scheduled = season
                    .schedule
                    .games
                    .iter()
                    .find(|game| game.id.as_str() == game_id)
                    .expect("controlled scheduled game")
                    .clone();
                assert_eq!(scheduled.status, GameStatus::Scheduled);
                assert!(
                    controlled_result_ids.insert(scheduled.id.clone()),
                    "controlled games cannot be replayed"
                );
                let input = crate::live_game::build_authoritative_game_input(&save, &scheduled)
                    .expect("build full-season controlled input");
                let result =
                    simulate_detailed_game(&input).expect("simulate full-season controlled game");
                let analytics = build_postgame_analytics(&input, &result)
                    .expect("build full-season controlled analytics");
                game_store
                    .persist_detailed_game(season.revision, input, result, analytics)
                    .expect("persist full-season controlled game");
                drop(game_store);

                let reopened =
                    SaveStore::open(database_path).expect("reopen controlled full-season game");
                let finalized = reopened
                    .load_season_snapshot()
                    .expect("load reopened controlled season")
                    .expect("season")
                    .schedule
                    .games
                    .into_iter()
                    .find(|game| game.id == scheduled.id)
                    .expect("reopened controlled game");
                assert_eq!(finalized.status, GameStatus::Final);
                assert!(finalized.result.is_some());
                assert!(
                    reopened
                        .load_detailed_game(scheduled.id.as_str())
                        .expect("load controlled detailed result")
                        .is_some()
                );
            }

            let after = SaveStore::open(database_path)
                .expect("open after season step")
                .load_season_snapshot()
                .expect("load after season step")
                .expect("season");
            let after_final_count = after
                .schedule
                .games
                .iter()
                .filter(|game| game.status == GameStatus::Final)
                .count();
            assert!(
                after.current_day > before.current_day
                    || after.revision > before.revision
                    || after_final_count > before_final_count,
                "every full-season iteration must make authoritative progress"
            );
        }

        let completed = SaveStore::open(database_path)
            .expect("open completed season")
            .load_season_snapshot()
            .expect("load completed season")
            .expect("season");
        assert_eq!(
            completed
                .schedule
                .games
                .iter()
                .filter(|game| game.status == GameStatus::Final)
                .count(),
            scheduled_count,
            "bounded driver must reach every scheduled game"
        );

        let mut terminal_reached = false;
        for step in 0..16_u8 {
            let before = SaveStore::open(database_path)
                .expect("open before terminal advance")
                .load_season_snapshot()
                .expect("load before terminal advance")
                .expect("season");
            let response = execute(
                command(&format!(
                    r#"{{
                      "kind":"advance-calendar",
                      "contractVersion":1,
                      "request":{{
                        "contractVersion":1,
                        "requestId":"full-season-{request_label}-terminal-{step}",
                        "programId":"{controlled_program_id}"
                      }}
                    }}"#
                )),
                database_path,
            )
            .expect("advance through terminal boundary");
            if response["stoppedFor"] == "season-end" && response["advanced"] == false {
                let after = SaveStore::open(database_path)
                    .expect("open after terminal no-op")
                    .load_season_snapshot()
                    .expect("load after terminal no-op")
                    .expect("season");
                assert_eq!(after, before);
                terminal_reached = true;
                break;
            }
        }
        assert!(terminal_reached, "season end must become a stable no-op");

        let final_store = SaveStore::open(database_path).expect("open final full season");
        let final_save = final_store
            .load_authoritative_save_snapshot()
            .expect("load final full-season save");
        let final_season = final_store
            .load_season_snapshot()
            .expect("load final full season")
            .expect("season");
        final_season
            .validate(&final_save.world.universe, &final_save.world.ruleset)
            .expect("standings and rankings load");
        let result_ids = final_season
            .schedule
            .games
            .iter()
            .filter_map(|game| game.result.as_ref().map(|_| game.id.clone()))
            .collect::<BTreeSet<_>>();
        assert_eq!(final_season.schedule.games.len(), scheduled_count);
        assert_eq!(result_ids.len(), scheduled_count);
        assert!(final_season.schedule.games.iter().all(|game| {
            game.status == GameStatus::Final
                && game
                    .result
                    .as_ref()
                    .is_some_and(|result| result.home_score != result.away_score)
        }));
        assert_eq!(controlled_result_ids, controlled_schedule_ids);
        assert_eq!(
            final_season
                .standings
                .entries
                .iter()
                .map(|standing| u32::from(standing.wins))
                .sum::<u32>(),
            scheduled_count as u32
        );
        assert_eq!(
            final_season
                .standings
                .entries
                .iter()
                .map(|standing| u32::from(standing.losses))
                .sum::<u32>(),
            scheduled_count as u32
        );
        assert_eq!(
            final_season
                .standings
                .entries
                .iter()
                .map(|standing| u32::from(standing.games_played()))
                .sum::<u32>(),
            (scheduled_count * 2) as u32
        );
        assert!(!final_season.rankings.polls.is_empty());
        let digest =
            season_snapshot_digest(&final_season, &final_save.world).expect("full-season digest");
        drop(final_store);

        let first_reload = SaveStore::open(database_path).expect("first full-season reload");
        let first_reloaded = first_reload
            .load_season_snapshot()
            .expect("load first full-season reload")
            .expect("season");
        drop(first_reload);
        let second_reload = SaveStore::open(database_path).expect("second full-season reload");
        assert_eq!(
            second_reload
                .load_season_snapshot()
                .expect("load second full-season reload")
                .expect("season"),
            first_reloaded
        );

        FullSeasonEvidence {
            digest,
            season: first_reloaded,
            result_count: result_ids.len(),
            controlled_result_count: controlled_result_ids.len(),
        }
    }

    #[test]
    fn league_snapshot_is_read_only_and_preserves_authoritative_ordering() {
        let directory = tempdir().expect("temp directory");
        let database_path = directory.path().join("league-snapshot.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open store");
        let world = store
            .create_generated_world(20_260_730, 2026)
            .expect("create dynasty");
        let season = store
            .load_season_snapshot()
            .expect("load season")
            .expect("season");
        let conference = world
            .universe
            .conferences
            .first()
            .expect("generated conference");
        let expected_program_ids = conference_standings(&season, &conference.id)
            .into_iter()
            .map(|entry| entry.program_id.to_string())
            .collect::<Vec<_>>();
        drop(store);

        let response = execute(
            command(
                r#"{
                  "kind":"load-league-snapshot",
                  "contractVersion":1,
                  "request":{"contractVersion":1,"requestId":"league-load-001"}
                }"#,
            ),
            &database_path,
        )
        .expect("load league snapshot");

        assert_eq!(response["requestId"], "league-load-001");
        assert_eq!(response["league"]["asOfDay"], season.rankings.as_of_day);
        let conferences = response["league"]["conferences"]
            .as_array()
            .expect("conference standings");
        assert_eq!(conferences.len(), world.universe.conferences.len());
        let actual_program_ids = conferences[0]["entries"]
            .as_array()
            .expect("standing entries")
            .iter()
            .map(|entry| entry["programId"].as_str().expect("program id").to_owned())
            .collect::<Vec<_>>();
        assert_eq!(actual_program_ids, expected_program_ids);
        for kind in PollKind::ALL {
            let key = serde_json::to_value(kind)
                .expect("poll kind")
                .as_str()
                .expect("serialized poll key")
                .to_owned();
            assert_eq!(
                response["league"]["polls"][key]
                    .as_array()
                    .expect("poll entries")
                    .len(),
                25
            );
        }

        let reopened = SaveStore::open(&database_path).expect("reopen store");
        let after = reopened
            .load_season_snapshot()
            .expect("reload season")
            .expect("season");
        assert_eq!(after, season, "read-only view must not mutate the save");
    }

    #[test]
    fn league_memory_commands_are_strict_replay_safe_and_conflict_guarded() {
        let directory = tempdir().expect("temp directory");
        let database_path = directory.path().join("league-memory-boundary.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open store");
        store
            .create_generated_world(20_260_731, 2026)
            .expect("create dynasty");
        drop(store);

        let sync_command = command(
            r#"{
              "kind":"sync-league-memory",
              "contractVersion":1,
              "request":{"contractVersion":1,"requestId":"league-memory-sync-001"}
            }"#,
        );
        let synced = execute(sync_command, &database_path).expect("sync league memory");
        assert_eq!(synced["requestId"], "league-memory-sync-001");
        assert_eq!(synced["idempotentReplay"], false);
        let revision = synced["authority"]["revision"]
            .as_u64()
            .expect("memory revision");
        let digest = synced["authority"]["authoritativeDigest"]
            .as_str()
            .expect("memory digest");
        let page = execute(
            command(
                r#"{
                  "kind":"load-league-memory-page",
                  "contractVersion":1,
                  "request":{
                    "contractVersion":1,
                    "requestId":"league-memory-page-001",
                    "kind":"ranking",
                    "limit":100
                  }
                }"#,
            ),
            &database_path,
        )
        .expect("load bounded league-memory page");
        let event_id = page["page"]["events"][0]["eventId"]
            .as_str()
            .expect("memory event")
            .to_owned();
        assert!(
            page["page"]["events"]
                .as_array()
                .is_some_and(|events| events.len() <= 100)
        );

        let read_command_json = format!(
            r#"{{
              "kind":"set-league-memory-read",
              "contractVersion":1,
              "request":{{
                "contractVersion":1,
                "requestId":"league-memory-read-001",
                "expectedRevision":{revision},
                "expectedDigest":"{digest}",
                "eventId":"{event_id}",
                "read":true
              }}
            }}"#
        );
        let read = execute(command(&read_command_json), &database_path).expect("mark event read");
        assert!(
            read["authority"]["revision"]
                .as_u64()
                .expect("read revision")
                > revision
        );
        let replay =
            execute(command(&read_command_json), &database_path).expect("replay read command");
        assert_eq!(replay["idempotentReplay"], true);
        assert_eq!(replay["authority"], read["authority"]);

        let no_change = execute(
            command(
                r#"{
                  "kind":"sync-league-memory",
                  "contractVersion":1,
                  "request":{"contractVersion":1,"requestId":"league-memory-sync-002"}
                }"#,
            ),
            &database_path,
        )
        .expect("zero-write sync");
        assert_eq!(no_change["idempotentReplay"], true);
        assert_eq!(no_change["authority"], read["authority"]);

        let stale = execute(
            command(&format!(
                r#"{{
                  "kind":"set-league-memory-read",
                  "contractVersion":1,
                  "request":{{
                    "contractVersion":1,
                    "requestId":"league-memory-stale-001",
                    "expectedRevision":{revision},
                    "expectedDigest":"{digest}",
                    "eventId":"{event_id}",
                    "read":false
                  }}
                }}"#
            )),
            &database_path,
        );
        assert!(matches!(stale, Err(DynastyError::Conflict)));

        let malformed = serde_json::from_value::<DynastyCommand>(serde_json::json!({
            "kind": "sync-league-memory",
            "contractVersion": 1,
            "request": {
                "contractVersion": 1,
                "requestId": "league-memory-malformed-001",
                "headline": "fabricated"
            }
        }));
        assert!(
            malformed.is_err(),
            "unknown request fields must fail closed"
        );
    }

    #[test]
    fn rotation_coaching_survives_reopen_and_invalid_edits_are_atomic() {
        use serde_json::json;
        let dir = tempdir().unwrap();
        let path = dir.path().join("rotation.sqlite");
        let mut store = SaveStore::open(&path).unwrap();
        store.create_generated_world(42, 2026).unwrap();
        let save = store.load_authoritative_save_snapshot().unwrap();
        let plan = &save.basketball.rotations[0];
        assert!(
            serde_json::to_value(plan)
                .unwrap()
                .get("coaching")
                .is_none()
        );
        let mut starters = plan.opening_five().unwrap();
        let (index, backup) = Position::ALL
            .iter()
            .enumerate()
            .find_map(|(index, pos)| {
                plan.assignments
                    .iter()
                    .find(|a| {
                        !starters.contains(&a.player_id)
                            && a.position_minutes.iter().any(|m| m.position == *pos)
                    })
                    .map(|a| (index, a.player_id.clone()))
            })
            .unwrap();
        starters[index] = backup;
        let group = json!({"name":"Second unit","playerIds": &starters[..3],
            "priority":"high","kind":"together","targetMinutes":7});
        let coaching = json!({"starters": starters, "groups":[group]});
        let mut cmd = json!({"kind":"update-program-rotation","contractVersion":1,
            "request":{"contractVersion":1,"requestId":"save-test","programId":plan.program_id,
                "expectedRevision":save.basketball.revision,"coaching":coaching,
                "assignments":plan.assignments.iter().map(|a|json!({"playerId":a.player_id,"positionMinutes":a.position_minutes})).collect::<Vec<_>>()}});
        drop(store);
        let result = execute(command(&cmd.to_string()), &path).unwrap();
        assert_eq!(result["roster"]["coaching"], coaching);
        assert!(matches!(
            execute(command(&cmd.to_string()), &path),
            Err(DynastyError::Conflict)
        ));
        cmd["request"]["expectedRevision"] = result["roster"]["basketballRevision"].clone();
        cmd["request"]["coaching"]["starters"][1] = json!(starters[0]);
        assert!(execute(command(&cmd.to_string()), &path).is_err());
        cmd["request"]["coaching"] = coaching.clone();
        cmd["request"]["coaching"]["groups"][0]["playerIds"][0] = json!("ply_99999999");
        assert!(execute(command(&cmd.to_string()), &path).is_err());
        let reopened = SaveStore::open(&path).unwrap();
        let fresh = reopened.load_authoritative_save_snapshot().unwrap();
        let season = reopened.load_season_snapshot().unwrap().unwrap();
        let game = season
            .schedule
            .games
            .iter()
            .find(|g| g.home_program_id == plan.program_id || g.away_program_id == plan.program_id)
            .unwrap();
        let input = super::build_authoritative_game_input(&fresh, game).unwrap();
        input.validate().unwrap();
        let team = if input.home.program_id == plan.program_id {
            input.home
        } else {
            input.away
        };
        assert_eq!(team.starters, starters);
        assert_eq!(
            serde_json::to_value(team.rotation.unwrap().coaching).unwrap(),
            coaching
        );
        // A player outside the group leaves. The staff must cover the
        // vacancy without discarding the coach's other instructions.
        let mut roster = fresh
            .basketball
            .rosters
            .iter()
            .find(|r| r.program_id == plan.program_id)
            .unwrap()
            .clone();
        roster.player_ids.retain(|id| id != &starters[4]);
        let prior = fresh
            .basketball
            .rotations
            .iter()
            .find(|r| r.program_id == plan.program_id)
            .unwrap();
        let repaired = sim_world::repair_rotation(
            prior,
            &roster,
            &fresh.basketball.players,
            &fresh.world.ruleset,
        )
        .unwrap();
        assert!(!repaired.opening_five().unwrap().contains(&starters[4]));
        assert_eq!(
            repaired.coaching.unwrap().groups,
            prior.coaching.as_ref().unwrap().groups
        );
        assert_eq!(fresh.basketball.revision, save.basketball.revision + 1);
    }

    #[test]
    fn create_load_and_invalid_rotation_preserve_authoritative_digest() {
        let directory = tempdir().expect("temp directory");
        let database_path = directory.path().join("dynasty.sqlite");
        let created = execute(
            command(
                r#"{
                  "kind":"create-dynasty",
                  "contractVersion":1,
                  "request":{
                    "contractVersion":1,
                    "requestId":"create-001",
                    "mode":"program",
                    "seed":"42",
                    "rules":{"preset":"coastline-v1","startSeason":2026}
                  }
                }"#,
            ),
            &database_path,
        )
        .expect("create dynasty");
        let before = created["summary"]["authoritativeDigest"]
            .as_str()
            .expect("digest")
            .to_owned();
        let roster = execute(
            command(
                r#"{
                  "kind":"get-program-roster",
                  "contractVersion":1,
                  "request":{
                    "contractVersion":1,
                    "requestId":"roster-001",
                    "programId":"prg_00000000"
                  }
                }"#,
            ),
            &database_path,
        );
        assert!(roster.is_err(), "unknown stable program must fail");
        let loaded = execute(
            command(
                r#"{
                  "kind":"load-dynasty-summary",
                  "contractVersion":1,
                  "request":{"contractVersion":1,"requestId":"load-001"}
                }"#,
            ),
            &database_path,
        )
        .expect("load dynasty");
        assert_eq!(loaded["summary"]["authoritativeDigest"], before);
    }

    #[test]
    fn create_without_program_leaves_control_unconfigured() {
        let directory = tempdir().expect("temp directory");
        let database_path = directory.path().join("unconfigured.sqlite");
        let created = execute(
            command(
                r#"{
                  "kind":"create-dynasty",
                  "contractVersion":1,
                  "request":{
                    "contractVersion":1,
                    "requestId":"create-unconfigured",
                    "mode":"coach",
                    "seed":"8401",
                    "rules":{"preset":"coastline-v1","startSeason":2026}
                  }
                }"#,
            ),
            &database_path,
        )
        .expect("create unconfigured dynasty");

        assert_eq!(created["summary"]["control"]["configured"], false);
        let store = SaveStore::open(&database_path).expect("reopen unconfigured save");
        assert!(
            store
                .load_programs_index()
                .expect("load Programs index")
                .is_none()
        );
    }

    #[test]
    fn create_with_program_persists_configured_control() {
        let directory = tempdir().expect("temp directory");
        let database_path = directory.path().join("configured-create.sqlite");
        let expected_world =
            sim_world::create_generated_world(8_402, 2026).expect("expected generated world");
        let program_id = expected_world.universe.programs[1].id.to_string();
        let created = execute(
            command(&format!(
                r#"{{
                  "kind":"create-dynasty",
                  "contractVersion":1,
                  "request":{{
                    "contractVersion":1,
                    "requestId":"create-configured",
                    "mode":"coach",
                    "seed":"8402",
                    "rules":{{"preset":"coastline-v1","startSeason":2026}},
                    "programId":"{program_id}"
                  }}
                }}"#
            )),
            &database_path,
        )
        .expect("create configured dynasty");

        assert_eq!(created["summary"]["control"]["configured"], true);
        assert_eq!(created["summary"]["control"]["mode"], "coach");
        assert_eq!(created["summary"]["control"]["programId"], program_id);
        assert_eq!(created["summary"]["defaultProgramId"], program_id);
        let store = SaveStore::open(&database_path).expect("reopen configured save");
        let index = store
            .load_programs_index()
            .expect("load Programs index")
            .expect("Programs configured");
        assert_eq!(index.control.anchor_program_id, program_id);
    }

    #[test]
    fn rotation_after_calendar_advance_keeps_programs_clock_valid_on_reopen() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("minutes.sqlite");
        let world = sim_world::create_generated_world(8404, 2026).unwrap();
        let id = &world.universe.programs[1].id;
        execute(command(&format!(r#"{{
            "kind":"create-dynasty","contractVersion":1,
            "request":{{"contractVersion":1,"requestId":"minutes-create","mode":"program",
            "seed":"8404","programId":"{id}","rules":{{"preset":"coastline-v1","startSeason":2026}}}}
        }}"#)), &path).unwrap();
        let advance = |request: &str| {
            execute(
                command(&format!(
                    r#"{{
                "kind":"advance-calendar","contractVersion":1,
                "request":{{"contractVersion":1,"requestId":"{request}","programId":"{id}"}}
            }}"#
                )),
                &path,
            )
            .unwrap()
        };
        assert_eq!(advance("before-minutes")["toDay"], 120);
        {
            let mut store = SaveStore::open(&path).unwrap();
            let basketball = store.load_basketball_snapshot().unwrap().unwrap();
            let plan = basketball
                .rotations
                .iter()
                .find(|plan| plan.program_id == *id)
                .unwrap();
            store
                .update_program_rotation(basketball.revision, plan.clone())
                .unwrap();
        }
        {
            let store = SaveStore::open(&path).unwrap();
            let checkpoint = store.load_orchestration_checkpoint().unwrap().unwrap();
            let boundary: PersistedSeasonBoundary =
                serde_json::from_str(&checkpoint.payload_json).unwrap();
            let save = store.load_authoritative_save_snapshot().unwrap();
            let season = store.load_season_snapshot().unwrap().unwrap();
            let programs = store.load_programs_projection().unwrap().unwrap().index;
            validate_persisted_season_boundary_with_programs(
                &boundary,
                &save.world,
                &season,
                &programs,
            )
            .unwrap();
        }
        assert_eq!(advance("after-minutes")["toDay"], 160);
    }

    #[test]
    fn calendar_advance_preserves_programs_and_recruiting_across_weekly_remainders() {
        let directory = tempdir().expect("temp directory");
        let database_path = directory.path().join("calendar-composite.sqlite");
        let expected_world =
            sim_world::create_generated_world(8_404, 2026).expect("expected generated world");
        let program_id = expected_world.universe.programs[1].id.clone();
        execute(
            command(&format!(
                r#"{{
                  "kind":"create-dynasty",
                  "contractVersion":1,
                  "request":{{
                    "contractVersion":1,
                    "requestId":"calendar-composite-create",
                    "mode":"coach",
                    "seed":"8404",
                    "rules":{{"preset":"coastline-v1","startSeason":2026}},
                    "programId":"{program_id}"
                  }}
                }}"#
            )),
            &database_path,
        )
        .expect("create configured dynasty");

        let mut store = SaveStore::open(&database_path).expect("open configured save");
        let save = store.load_authoritative_save_snapshot().expect("load save");
        let season = store
            .load_season_snapshot()
            .expect("load season")
            .expect("season");
        let recruiting = sim_recruiting::initialize_production_recruiting_with_basketball(
            &save.world,
            &season,
            &save.basketball,
            &program_id,
        )
        .expect("initialize recruiting");
        let programs = store
            .load_programs_index()
            .expect("load Programs")
            .expect("Programs");
        let checkpoint = store
            .load_orchestration_checkpoint()
            .expect("load checkpoint")
            .expect("checkpoint");
        let recruiting_request_hash = blake3::hash(b"calendar-composite-recruiting")
            .to_hex()
            .to_string();
        store
            .initialize_recruiting_with_orchestration(
                "calendar-composite-recruiting",
                &recruiting_request_hash,
                &checkpoint.checkpoint_digest,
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
                    attach_persisted_programs_boundary(&mut boundary, &programs)
                        .map_err(|error| error.to_string())?;
                    orchestration_record("calendar-composite-recruiting", &boundary)
                        .map_err(|error| format!("{error:?}"))
                },
            )
            .expect("persist recruiting");
        drop(store);

        let checkpoint = SaveStore::open(&database_path)
            .expect("reopen before Economy")
            .load_orchestration_checkpoint()
            .expect("load checkpoint before Economy")
            .expect("checkpoint before Economy");
        let economy = crate::economy::execute_for_test(
            "initialize-economy",
            serde_json::json!({
                "contractVersion": 1,
                "requestId": "calendar-composite-economy",
                "programId": program_id.as_str(),
                "expectedCheckpointDigest": checkpoint.checkpoint_digest,
                "checkpointAction": "continue",
            }),
            &database_path,
        )
        .expect("initialize Economy before calendar advance");
        let development = crate::development::execute_for_test(
            "initialize-development",
            serde_json::json!({
                "contractVersion": 1,
                "requestId": "calendar-composite-development",
                "programId": program_id.as_str(),
                "expectedCheckpointDigest": economy["economy"]["checkpointDigest"],
                "checkpointAction": "continue",
            }),
            &database_path,
        )
        .expect("initialize Development before calendar advance");
        crate::careers::execute_for_test(
            "initialize-careers",
            serde_json::json!({
                "contractVersion": 1,
                "requestId": "calendar-composite-careers",
                "programId": program_id.as_str(),
                "authorityMode": "program",
                "expectedCheckpointDigest": development["development"]["checkpointDigest"],
                "checkpointAction": "continue",
            }),
            &database_path,
        )
        .expect("initialize Careers before calendar advance");

        // Reproduce a legacy repair checkpoint that retained Recruiting,
        // Programs, and Careers but accidentally restored Economy and
        // Development to their initialization blockers even though both
        // authority rows still exist. Calendar advancement must reconstruct
        // those references from the save rather than perpetuating the stale
        // supplemental boundary.
        {
            let mut repair_store = SaveStore::open(&database_path).expect("open repair save");
            let previous = repair_store
                .load_orchestration_checkpoint()
                .expect("load pre-repair checkpoint")
                .expect("pre-repair checkpoint");
            let repair_save = repair_store
                .load_authoritative_save_snapshot()
                .expect("load repair save");
            let repair_season = repair_store
                .load_season_snapshot()
                .expect("load repair season")
                .expect("repair season");
            let repair_recruiting = repair_store
                .load_recruiting_state()
                .expect("load repair Recruiting")
                .expect("repair Recruiting");
            let repair_programs = repair_store
                .load_programs_index()
                .expect("load repair Programs")
                .expect("repair Programs");
            let repair_careers = repair_store
                .load_careers_index()
                .expect("load repair Careers")
                .expect("repair Careers");
            let mut degraded = create_persisted_season_boundary_with_recruiting(
                &repair_save.world,
                &repair_season,
                &repair_recruiting,
                previous.sequence.saturating_add(1),
                Some(previous.checkpoint_digest.clone()),
            )
            .expect("create degraded legacy checkpoint");
            attach_persisted_programs_boundary(&mut degraded, &repair_programs)
                .expect("retain Programs in degraded checkpoint");
            attach_persisted_careers_boundary(&mut degraded, &repair_careers)
                .expect("retain Careers in degraded checkpoint");
            let degraded_record =
                orchestration_record("calendar-composite-legacy-repair", &degraded)
                    .expect("encode degraded legacy checkpoint");
            repair_store
                .append_orchestration_checkpoint(&previous.checkpoint_digest, degraded_record)
                .expect("persist degraded legacy checkpoint");
            for domain in [DomainKind::Economy, DomainKind::Development] {
                let boundary = degraded
                    .domain_boundaries
                    .iter()
                    .find(|candidate| candidate.domain == domain)
                    .expect("degraded supplemental boundary");
                assert!(boundary.state_reference.is_none());
                assert!(boundary.blocker.is_some());
            }
        }
        let careers_player_rows_before = {
            let connection = Connection::open(&database_path).expect("open Careers fingerprint");
            let mut statement = connection
                .prepare(
                    "SELECT player_id, player_revision, authoritative_digest
                     FROM careers_player_state ORDER BY player_id",
                )
                .expect("prepare Careers player fingerprint");
            statement
                .query_map([], |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, i64>(1)?,
                        row.get::<_, String>(2)?,
                    ))
                })
                .expect("query Careers player fingerprint")
                .collect::<Result<Vec<_>, _>>()
                .expect("collect Careers player fingerprint")
        };

        let advance = |request_id: &str| {
            execute(
                command(&format!(
                    r#"{{
                      "kind":"advance-calendar",
                      "contractVersion":1,
                      "request":{{
                        "contractVersion":1,
                        "requestId":"{request_id}",
                        "programId":"{program_id}"
                      }}
                    }}"#
                )),
                &database_path,
            )
            .expect("advance composite calendar")
        };
        let phase = advance("calendar-composite-day-120");
        assert_eq!(phase["fromDay"], 0);
        assert_eq!(phase["toDay"], 120);

        let mut reopened = SaveStore::open(&database_path).expect("reopen at phase");
        let phase_save = reopened
            .load_authoritative_save_snapshot()
            .expect("load phase save");
        let phase_season = reopened
            .load_season_snapshot()
            .expect("load phase season")
            .expect("season");
        let phase_recruiting = reopened
            .load_recruiting_state()
            .expect("load phase recruiting")
            .expect("recruiting");
        let phase_programs = reopened
            .load_programs_projection()
            .expect("load phase Programs")
            .expect("Programs")
            .index;
        let phase_economy = reopened
            .load_economy_state()
            .expect("load phase Economy")
            .expect("Economy");
        let phase_development = reopened
            .load_development_authority_bundle()
            .expect("load phase Development")
            .expect("Development");
        let phase_careers = reopened
            .load_careers_index()
            .expect("load phase Careers")
            .expect("Careers");
        assert_eq!(phase_recruiting.week, 17);
        assert_eq!(phase_recruiting.revision, 1);
        // The offseason jump must run all weekly decisions, even with no
        // user actions, and publish one atomic revision in both journals.
        assert_eq!(phase_economy.revision, 1);
        let enrolled = phase_recruiting
            .prospects
            .values()
            .filter_map(|recruitment| {
                if let CommitmentState::Enrolled {
                    program_id,
                    enrolled_season,
                } = &recruitment.commitment
                {
                    assert_eq!(*enrolled_season, phase_season.season_year + 1);
                    Some((&recruitment.prospect.id, program_id))
                } else {
                    None
                }
            })
            .collect::<Vec<_>>();
        assert!(
            !enrolled.is_empty(),
            "AI offers must turn into actual enrollments"
        );
        for (prospect, program) in enrolled {
            let owner = phase_recruiting
                .production_context
                .as_ref()
                .unwrap()
                .user_program_id
                .as_str();
            let change = phase_recruiting.prospects[prospect].courtships[owner]
                .last_week
                .as_ref()
                .expect("calendar recap retains early enrollments");
            assert_eq!(change.week, 17);
            assert!(matches!(change.previous_commitment, CommitmentState::Open));
            assert!(matches!(
                change.commitment,
                CommitmentState::Enrolled { .. }
            ));
            assert!(phase_economy.agreements.values().any(|agreement| {
                &agreement.player_id == prospect
                    && &agreement.program_id == program
                    && agreement.status == sim_economy::AgreementStatus::Active
            }));
        }
        // All recruiting pools resolve inside the offseason sprint before day 120.
        assert!(phase_recruiting.prospects.values().any(|recruitment| {
            recruitment.prospect.pool == sim_recruiting::RecruitingPool::HighSchool
                && matches!(recruitment.commitment, CommitmentState::Enrolled { .. })
        }));
        assert_eq!(phase_programs.day, 120);
        assert_eq!(phase_programs.revision, 1);
        assert_eq!(phase_careers.day, phase_season.current_day);
        assert_eq!(phase_careers.revision, 1);
        assert_eq!(phase_economy.current_season, phase_season.season_year);
        assert_eq!(
            phase_development.index.production_context.season_id,
            phase_season.season_id.as_str()
        );
        let careers_player_rows_after = {
            let connection = Connection::open(&database_path).expect("reopen Careers fingerprint");
            let mut statement = connection
                .prepare(
                    "SELECT player_id, player_revision, authoritative_digest
                     FROM careers_player_state ORDER BY player_id",
                )
                .expect("prepare Careers player fingerprint after advance");
            statement
                .query_map([], |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, i64>(1)?,
                        row.get::<_, String>(2)?,
                    ))
                })
                .expect("query Careers player fingerprint after advance")
                .collect::<Result<Vec<_>, _>>()
                .expect("collect Careers player fingerprint after advance")
        };
        assert_eq!(
            careers_player_rows_after, careers_player_rows_before,
            "calendar advance must not rewrite or reconcile Careers player shards"
        );
        let phase_checkpoint = reopened
            .load_orchestration_checkpoint()
            .expect("load phase checkpoint")
            .expect("checkpoint");
        let phase_boundary: PersistedSeasonBoundary =
            serde_json::from_str(&phase_checkpoint.payload_json).expect("decode phase boundary");
        assert_eq!(
            phase_boundary
                .domain_boundaries
                .iter()
                .find(|boundary| boundary.domain == DomainKind::Economy)
                .and_then(|boundary| boundary.state_reference.as_ref()),
            Some(
                &economy_state_reference(&phase_economy, phase_economy.revision)
                    .expect("economy reference after weekly decisions")
            ),
        );
        for domain in [
            DomainKind::Recruiting,
            DomainKind::Programs,
            DomainKind::Economy,
            DomainKind::Development,
            DomainKind::Careers,
        ] {
            let domain_boundary = phase_boundary
                .domain_boundaries
                .iter()
                .find(|boundary| boundary.domain == domain)
                .expect("initialized domain boundary");
            assert!(domain_boundary.blocker.is_none());
            assert!(domain_boundary.state_reference.is_some());
        }
        for observation in &phase_boundary.clock.observations {
            if observation.domain == DomainKind::World {
                continue;
            }
            let state_reference = phase_boundary
                .domain_boundaries
                .iter()
                .find(|boundary| boundary.domain == observation.domain)
                .and_then(|boundary| boundary.state_reference.as_ref())
                .expect("clock observation domain reference");
            assert_eq!(observation.source_revision, state_reference.revision);
            assert_eq!(
                observation.source_digest,
                state_reference.authoritative_digest
            );
        }
        validate_persisted_season_boundary_with_recruiting_and_programs(
            &phase_boundary,
            &phase_save.world,
            &phase_season,
            &phase_recruiting,
            &phase_programs,
        )
        .expect("validate phase composite boundary");
        assert!(
            persist_calendar_and_slate(
                &mut reopened,
                &phase_save,
                &phase_season,
                7,
                &[],
                "calendar-composite-day-120",
            )
            .is_err(),
            "reusing a durable calendar request ID must not advance either domain twice"
        );
        assert_eq!(
            reopened
                .load_world_snapshot()
                .expect("load world after rejected replay")
                .expect("world")
                .calendar
                .day_of_season,
            120
        );
        assert_eq!(
            reopened
                .load_recruiting_state()
                .expect("load recruiting after rejected replay")
                .expect("recruiting")
                .revision,
            1
        );
        assert_eq!(
            reopened
                .load_programs_index()
                .expect("load Programs after rejected replay")
                .expect("Programs")
                .revision,
            1
        );
        drop(reopened);

        let game = advance("calendar-composite-day-160");
        assert_eq!(phase["dashboard"]["nextAdvanceDay"], game["toDay"]);
        assert_eq!(game["fromDay"], 120);
        assert_eq!(game["toDay"], 160);
        let reopened = SaveStore::open(&database_path).expect("reopen at game");
        let game_recruiting = reopened
            .load_recruiting_state()
            .expect("load game recruiting")
            .expect("recruiting");
        let game_programs = reopened
            .load_programs_projection()
            .expect("load game Programs")
            .expect("Programs")
            .index;
        assert_eq!(game_recruiting.week, 22);
        assert_eq!(game_recruiting.revision, 2);
        let game_economy = reopened
            .load_economy_state()
            .expect("reload funded recruiting")
            .expect("economy");
        assert_eq!(game_economy.revision, phase_economy.revision);
        assert_eq!(game_economy.agreements, phase_economy.agreements);
        assert_eq!(game_programs.day, 160);
        assert_eq!(game_programs.revision, 2);
        drop(reopened);

        let replay = advance("calendar-composite-day-160");
        assert_eq!(replay["advanced"], false);
        assert_eq!(replay["toDay"], 160);
        assert_eq!(game["dashboard"]["nextAdvanceDay"], replay["toDay"]);
        let reopened = SaveStore::open(&database_path).expect("reopen after replay");
        assert_eq!(
            reopened
                .load_recruiting_state()
                .expect("load replay recruiting")
                .expect("recruiting")
                .revision,
            2
        );
        assert_eq!(
            reopened
                .load_programs_projection()
                .expect("load replay Programs")
                .expect("Programs")
                .index
                .revision,
            2
        );
        let controlled_game_id = game["blockedByGameId"]
            .as_str()
            .expect("controlled game blocker")
            .to_owned();
        let prefinal_season = reopened
            .load_season_snapshot()
            .expect("load prefinal season")
            .expect("season");
        let prefinal_checkpoint = reopened
            .load_orchestration_checkpoint()
            .expect("load prefinal checkpoint")
            .expect("checkpoint");
        let prefinal_boundary: PersistedSeasonBoundary =
            serde_json::from_str(&prefinal_checkpoint.payload_json)
                .expect("decode prefinal boundary");
        let prefinal_supplemental = prefinal_boundary
            .domain_boundaries
            .iter()
            .filter(|boundary| boundary.domain != DomainKind::World)
            .cloned()
            .collect::<Vec<_>>();
        drop(reopened);

        finalize_controlled_game(
            &database_path,
            &controlled_game_id,
            "calendar-composite-game-final",
        );
        let mut reopened = SaveStore::open(&database_path).expect("reopen after game final");
        let postfinal_save = reopened
            .load_authoritative_save_snapshot()
            .expect("load postfinal save");
        let postfinal_season = reopened
            .load_season_snapshot()
            .expect("load postfinal season")
            .expect("season");
        let postfinal_recruiting = reopened
            .load_recruiting_state()
            .expect("load postfinal recruiting")
            .expect("recruiting");
        let postfinal_programs = reopened
            .load_programs_projection()
            .expect("load postfinal Programs")
            .expect("Programs")
            .index;
        let postfinal_checkpoint = reopened
            .load_orchestration_checkpoint()
            .expect("load postfinal checkpoint")
            .expect("checkpoint");
        let postfinal_boundary: PersistedSeasonBoundary =
            serde_json::from_str(&postfinal_checkpoint.payload_json)
                .expect("decode postfinal boundary");
        let postfinal_supplemental = postfinal_boundary
            .domain_boundaries
            .iter()
            .filter(|boundary| boundary.domain != DomainKind::World)
            .cloned()
            .collect::<Vec<_>>();
        assert_eq!(
            postfinal_supplemental, prefinal_supplemental,
            "game final must preserve every supplemental initialized/blocker boundary"
        );
        assert_eq!(postfinal_season.revision, prefinal_season.revision + 1);
        assert_eq!(postfinal_recruiting.revision, 2);
        assert_eq!(
            reopened
                .load_economy_state()
                .expect("postgame economy")
                .expect("economy"),
            game_economy,
            "a game final must not resolve a recruiting week twice"
        );
        assert_eq!(postfinal_programs.revision, 2);
        validate_persisted_season_boundary_with_recruiting_and_programs(
            &postfinal_boundary,
            &postfinal_save.world,
            &postfinal_season,
            &postfinal_recruiting,
            &postfinal_programs,
        )
        .expect("validate postfinal composite boundary");
        let connection = Connection::open(&database_path).expect("open postfinal SQL");
        let (recruiting_revision, source_world_revision, source_season_revision) = connection
            .query_row(
                "SELECT revision, source_world_revision, source_season_revision
                 FROM recruiting_state WHERE singleton = 1",
                [],
                |row| {
                    Ok((
                        row.get::<_, u64>(0)?,
                        row.get::<_, u64>(1)?,
                        row.get::<_, u64>(2)?,
                    ))
                },
            )
            .expect("load postfinal Recruiting source refs");
        assert_eq!(recruiting_revision, 2);
        assert_eq!(source_world_revision, postfinal_save.world.revision);
        assert_eq!(source_season_revision, postfinal_season.revision);
        drop(connection);

        let persisted_game = reopened
            .load_detailed_game(&controlled_game_id)
            .expect("load persisted detailed game")
            .expect("detailed game");
        let before_failed_replay = (
            postfinal_season.clone(),
            postfinal_recruiting.clone(),
            postfinal_programs.clone(),
            postfinal_checkpoint.clone(),
        );
        let failed_replay = reopened.persist_detailed_game_with_orchestration(
            postfinal_season.revision,
            persisted_game.input,
            persisted_game.result,
            persisted_game.analytics,
            &postfinal_checkpoint.checkpoint_digest,
            |world, season, previous| {
                let previous_boundary: PersistedSeasonBoundary =
                    serde_json::from_str(&previous.payload_json)
                        .map_err(|error| error.to_string())?;
                let next = advance_persisted_season_boundary_preserving_supplemental(
                    &previous_boundary,
                    world,
                    season,
                )
                .map_err(|error| error.to_string())?;
                orchestration_record("calendar-composite-game-final-replay", &next)
                    .map_err(|error| format!("{error:?}"))
            },
        );
        assert!(matches!(
            failed_replay,
            Err(PersistenceError::DetailedGameConflict(_))
        ));
        assert_eq!(
            reopened
                .load_season_snapshot()
                .expect("load season after failed replay")
                .expect("season"),
            before_failed_replay.0
        );
        assert_eq!(
            reopened
                .load_recruiting_state()
                .expect("load Recruiting after failed replay")
                .expect("Recruiting"),
            before_failed_replay.1
        );
        assert_eq!(
            reopened
                .load_programs_projection()
                .expect("load Programs after failed replay")
                .expect("Programs")
                .index,
            before_failed_replay.2
        );
        assert_eq!(
            reopened
                .load_orchestration_checkpoint()
                .expect("load checkpoint after failed replay")
                .expect("checkpoint"),
            before_failed_replay.3
        );
        drop(reopened);

        let next_game = postfinal_season
            .schedule
            .games
            .iter()
            .filter(|game| {
                game.status == GameStatus::Scheduled
                    && (game.home_program_id == program_id || game.away_program_id == program_id)
            })
            .min_by_key(|game| (game.day, &game.id))
            .expect("next controlled game");
        let next = advance("calendar-composite-after-final");
        assert_eq!(next["toDay"], next_game.day);
        assert_eq!(next["blockedByGameId"], next_game.id.as_str());
        let reopened = SaveStore::open(&database_path).expect("reopen after in-season advance");
        let next_recruiting = reopened
            .load_recruiting_state()
            .expect("load in-season recruiting")
            .expect("recruiting");
        assert_eq!(next_recruiting.week, next_game.day / 7);
        assert!(next_recruiting.week > postfinal_recruiting.week);
        assert!(
            next_recruiting.week
                > next_recruiting.signing_week(sim_recruiting::RecruitingPool::HighSchool)
        );
        assert!(
            next_recruiting
                .prospects
                .values()
                .filter(|recruitment| {
                    recruitment.prospect.pool == sim_recruiting::RecruitingPool::HighSchool
                })
                .all(|recruitment| {
                    recruitment.courtships[program_id.as_str()]
                        .last_week
                        .as_ref()
                        .is_none_or(|change| change.week < next_recruiting.week)
                })
        );
        let next_season = reopened
            .load_season_snapshot()
            .expect("in-season schedule")
            .expect("season");
        assert!(
            next_season
                .schedule
                .games
                .iter()
                .any(|game| game.id == next_game.id && game.status == GameStatus::Scheduled)
        );
    }

    #[test]
    fn configure_control_replays_conflicts_and_survives_relaunch() {
        let directory = tempdir().expect("temp directory");
        let database_path = directory.path().join("configure-control.sqlite");
        let expected_world =
            sim_world::create_generated_world(8_403, 2026).expect("expected generated world");
        let program_id = expected_world.universe.programs[1].id.to_string();
        let other_program_id = expected_world.universe.programs[2].id.to_string();
        execute(
            command(
                r#"{
                  "kind":"create-dynasty",
                  "contractVersion":1,
                  "request":{
                    "contractVersion":1,
                    "requestId":"create-before-configure",
                    "mode":"program",
                    "seed":"8403",
                    "rules":{"preset":"coastline-v1","startSeason":2026}
                  }
                }"#,
            ),
            &database_path,
        )
        .expect("create dynasty");
        let configure_json = format!(
            r#"{{
              "kind":"configure-dynasty-control",
              "contractVersion":1,
              "request":{{
                "contractVersion":1,
                "requestId":"configure-control",
                "mode":"coach",
                "programId":"{program_id}"
              }}
            }}"#
        );
        let configured =
            execute(command(&configure_json), &database_path).expect("configure dynasty control");
        let replay = execute(command(&configure_json), &database_path).expect("idempotent replay");
        assert_eq!(replay, configured);

        let conflict = execute(
            command(&format!(
                r#"{{
                  "kind":"configure-dynasty-control",
                  "contractVersion":1,
                  "request":{{
                    "contractVersion":1,
                    "requestId":"configure-different",
                    "mode":"program",
                    "programId":"{other_program_id}"
                  }}
                }}"#
            )),
            &database_path,
        );
        assert!(matches!(conflict, Err(DynastyError::Conflict)));

        let reloaded = execute(
            command(
                r#"{
                  "kind":"load-dynasty-summary",
                  "contractVersion":1,
                  "request":{"contractVersion":1,"requestId":"reload-control"}
                }"#,
            ),
            &database_path,
        )
        .expect("reload configured summary");
        assert_eq!(reloaded["summary"]["control"]["configured"], true);
        assert_eq!(reloaded["summary"]["control"]["mode"], "coach");
        assert_eq!(reloaded["summary"]["control"]["programId"], program_id);
        assert_eq!(reloaded["summary"]["defaultProgramId"], program_id);
    }

    #[test]
    fn native_outcome_never_serializes_internal_error_detail() {
        let outcome = NativeOutcome::failure("native-failure");
        let json = serde_json::to_string(&outcome).expect("serialize");
        assert_eq!(json, r#"{"ok":false,"code":"native-failure"}"#);
    }

    #[test]
    fn advance_calendar_simulates_due_national_slate_and_preserves_controlled_game() {
        let directory = tempdir().expect("temp directory");
        let database_path = directory.path().join("national-slate.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open store");
        store
            .create_generated_world(867_5309, 2026)
            .expect("create dynasty");
        let opening_season = store
            .load_season_snapshot()
            .expect("load opening season")
            .expect("season");
        let game_day = opening_season
            .schedule
            .games
            .iter()
            .map(|game| game.day)
            .min()
            .expect("scheduled games");
        store
            .advance_world_days(game_day)
            .expect("advance to opening slate");
        let save = store.load_authoritative_save_snapshot().expect("load save");
        let season = store
            .load_season_snapshot()
            .expect("load season")
            .expect("season");
        let controlled_game = season
            .schedule
            .games
            .iter()
            .filter(|game| game.day <= game_day)
            .min_by_key(|game| (game.day, game.id.clone()))
            .expect("controlled game")
            .clone();
        let controlled_program_id = controlled_game.home_program_id.clone();

        let sample_ids = season
            .schedule
            .games
            .iter()
            .filter(|game| {
                game.day <= game_day
                    && game.home_program_id != controlled_program_id
                    && game.away_program_id != controlled_program_id
            })
            .take(3)
            .map(|game| game.id.clone())
            .collect::<Vec<_>>();
        let mut sample_season = season.clone();
        sample_season
            .schedule
            .games
            .retain(|game| sample_ids.contains(&game.id));
        let canonical_results =
            simulate_national_slate(&save, &sample_season, &controlled_program_id, game_day)
                .expect("simulate canonical sample");
        assert_eq!(canonical_results.len(), sample_ids.len());
        let mut reordered_season = sample_season;
        reordered_season.schedule.games.reverse();
        let reordered_results =
            simulate_national_slate(&save, &reordered_season, &controlled_program_id, game_day)
                .expect("simulate reordered sample");
        assert_eq!(canonical_results, reordered_results);
        let before_revision = season.revision;
        drop(store);

        let initialized = execute(
            command(
                r#"{
                  "kind":"initialize-orchestration",
                  "contractVersion":1,
                  "request":{
                    "contractVersion":1,
                    "requestId":"initialize-national-slate"
                  }
                }"#,
            ),
            &database_path,
        )
        .expect("initialize orchestration");
        let initial_checkpoint_digest = initialized["boundary"]["checkpointDigest"]
            .as_str()
            .expect("initial checkpoint digest")
            .to_owned();

        let response = execute(
            command(&format!(
                r#"{{
                  "kind":"advance-calendar",
                  "contractVersion":1,
                  "request":{{
                    "contractVersion":1,
                    "requestId":"advance-national-slate",
                    "programId":"{controlled_program_id}"
                  }}
                }}"#
            )),
            &database_path,
        )
        .expect("advance calendar");
        assert_eq!(response["advanced"], false);
        assert_eq!(response["fromDay"], game_day);
        assert_eq!(response["toDay"], game_day);
        assert_eq!(response["stoppedFor"], "scheduled-game");
        assert_eq!(response["blockedByGameId"], controlled_game.id.to_string());

        let reopened = SaveStore::open(&database_path).expect("reopen store");
        let updated = reopened
            .load_season_snapshot()
            .expect("load updated season")
            .expect("season");
        let checkpoint = reopened
            .load_orchestration_checkpoint()
            .expect("load updated checkpoint")
            .expect("checkpoint");
        let persisted_results = updated
            .schedule
            .games
            .iter()
            .filter_map(|game| {
                game.result
                    .as_ref()
                    .map(|result| sim_world::ScheduledGameResult {
                        game_id: game.id.clone(),
                        home_score: result.home_score,
                        away_score: result.away_score,
                    })
            })
            .collect::<Vec<_>>();
        let expected_season =
            record_game_results(&season, &save.world, &persisted_results).expect("expected season");
        assert_eq!(checkpoint.sequence, 1);
        assert_eq!(
            checkpoint.previous_checkpoint_digest.as_deref(),
            Some(initial_checkpoint_digest.as_str())
        );
        assert_eq!(checkpoint.world_revision, save.world.revision);
        assert_eq!(checkpoint.season_revision, updated.revision);
        assert_eq!(updated.revision, before_revision + 1);
        assert_eq!(updated.standings, expected_season.standings);
        assert_eq!(updated.rankings, expected_season.rankings);
        assert!(
            updated
                .schedule
                .games
                .iter()
                .filter(|game| {
                    game.day <= game_day
                        && game.home_program_id != controlled_program_id
                        && game.away_program_id != controlled_program_id
                })
                .all(|game| game.status == GameStatus::Final && game.result.is_some())
        );
        assert!(
            updated
                .schedule
                .games
                .iter()
                .filter(|game| {
                    game.day <= game_day
                        && (game.home_program_id == controlled_program_id
                            || game.away_program_id == controlled_program_id)
                })
                .all(|game| game.status == GameStatus::Scheduled && game.result.is_none())
        );
    }

    #[test]
    fn two_controlled_game_cycles_never_replay_results_and_reconcile_exactly() {
        let directory = tempdir().expect("temp directory");
        let database_path = directory.path().join("two-cycle-season.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open store");
        let opening_world = store
            .create_generated_world(1_618_033, 2026)
            .expect("create dynasty");
        let opening_season = store
            .load_season_snapshot()
            .expect("load opening season")
            .expect("season");
        let controlled_program_id = opening_season
            .schedule
            .games
            .iter()
            .min_by_key(|game| (game.day, game.id.clone()))
            .expect("opening scheduled game")
            .home_program_id
            .clone();
        let initial_season_revision = opening_season.revision;
        drop(store);

        let initialized = execute(
            command(
                r#"{
                  "kind":"initialize-orchestration",
                  "contractVersion":1,
                  "request":{
                    "contractVersion":1,
                    "requestId":"two-cycle-initialize"
                  }
                }"#,
            ),
            &database_path,
        )
        .expect("initialize orchestration");
        let mut checkpoint_sequence = initialized["boundary"]["sequence"]
            .as_u64()
            .expect("checkpoint sequence");
        let mut season_revision = initial_season_revision;

        let first_event = advance_until_controlled_game(
            &database_path,
            &controlled_program_id,
            "two-cycle-first-advance",
            &mut checkpoint_sequence,
            &mut season_revision,
        );
        let first_game_id = first_event["blockedByGameId"]
            .as_str()
            .expect("first controlled game ID")
            .to_owned();
        let (first_game, first_result, first_persisted_revision, first_persisted_sequence) =
            finalize_controlled_game(&database_path, &first_game_id, "two-cycle-first-final");
        assert!(first_persisted_revision > season_revision);
        assert!(first_persisted_sequence > checkpoint_sequence);
        season_revision = first_persisted_revision;
        checkpoint_sequence = first_persisted_sequence;

        let first_cycle_store = SaveStore::open(&database_path).expect("open first-cycle save");
        let first_cycle_season = first_cycle_store
            .load_season_snapshot()
            .expect("load first-cycle season")
            .expect("season");
        let first_cycle_finals = first_cycle_season
            .schedule
            .games
            .iter()
            .filter_map(|game| game.result.clone().map(|result| (game.id.clone(), result)))
            .collect::<BTreeMap<_, _>>();
        assert_eq!(first_cycle_finals.get(&first_game), Some(&first_result));
        assert!(
            first_cycle_store
                .load_detailed_game(first_game.as_str())
                .expect("load first detailed result")
                .is_some()
        );
        drop(first_cycle_store);

        let second_event = advance_until_controlled_game(
            &database_path,
            &controlled_program_id,
            "two-cycle-second-advance",
            &mut checkpoint_sequence,
            &mut season_revision,
        );
        let second_game_id = second_event["blockedByGameId"]
            .as_str()
            .expect("second controlled game ID")
            .to_owned();
        assert_ne!(second_game_id, first_game_id);

        let before_replay_probe = SaveStore::open(&database_path)
            .expect("open before replay probe")
            .load_season_snapshot()
            .expect("load before replay probe")
            .expect("season");
        let checkpoint_before_replay_probe = SaveStore::open(&database_path)
            .expect("open checkpoint before replay probe")
            .load_orchestration_checkpoint()
            .expect("load checkpoint before replay probe")
            .expect("checkpoint");
        let replay_probe = execute(
            command(&format!(
                r#"{{
                  "kind":"advance-calendar",
                  "contractVersion":1,
                  "request":{{
                    "contractVersion":1,
                    "requestId":"two-cycle-replay-probe",
                    "programId":"{controlled_program_id}"
                  }}
                }}"#
            )),
            &database_path,
        )
        .expect("repeat blocked advance");
        assert_eq!(replay_probe["advanced"], false);
        let replay_probe_store = SaveStore::open(&database_path).expect("open after replay probe");
        assert_eq!(
            replay_probe_store
                .load_season_snapshot()
                .expect("load after replay probe")
                .expect("season"),
            before_replay_probe
        );
        assert_eq!(
            replay_probe_store
                .load_orchestration_checkpoint()
                .expect("load checkpoint after replay probe")
                .expect("checkpoint"),
            checkpoint_before_replay_probe
        );
        drop(replay_probe_store);

        for (game_id, result) in &first_cycle_finals {
            let game = before_replay_probe
                .schedule
                .games
                .iter()
                .find(|game| &game.id == game_id)
                .expect("prior final remains scheduled member");
            assert_eq!(game.status, GameStatus::Final);
            assert_eq!(game.result.as_ref(), Some(result));
        }

        let (second_game, second_result, second_persisted_revision, second_persisted_sequence) =
            finalize_controlled_game(&database_path, &second_game_id, "two-cycle-second-final");
        assert!(second_persisted_revision > season_revision);
        assert!(second_persisted_sequence > checkpoint_sequence);
        assert_ne!(second_game, first_game);

        let final_store = SaveStore::open(&database_path).expect("open final two-cycle save");
        let final_save = final_store
            .load_authoritative_save_snapshot()
            .expect("load final save");
        let final_season = final_store
            .load_season_snapshot()
            .expect("load final season")
            .expect("season");
        let final_checkpoint = final_store
            .load_orchestration_checkpoint()
            .expect("load final checkpoint")
            .expect("checkpoint");
        assert_eq!(final_checkpoint.sequence, second_persisted_sequence);
        assert_eq!(final_checkpoint.season_revision, final_season.revision);
        assert_eq!(final_season.revision, second_persisted_revision);
        assert_eq!(
            final_store
                .load_detailed_game(second_game.as_str())
                .expect("load second detailed result")
                .expect("second detailed result")
                .result
                .authoritative_digest
                .len(),
            64
        );
        assert_eq!(
            final_season
                .schedule
                .games
                .iter()
                .find(|game| game.id == second_game)
                .and_then(|game| game.result.as_ref()),
            Some(&second_result)
        );
        for (game_id, result) in &first_cycle_finals {
            assert_eq!(
                final_season
                    .schedule
                    .games
                    .iter()
                    .find(|game| &game.id == game_id)
                    .and_then(|game| game.result.as_ref()),
                Some(result)
            );
        }

        let final_results = final_season
            .schedule
            .games
            .iter()
            .filter_map(|game| {
                game.result.as_ref().map(|result| ScheduledGameResult {
                    game_id: game.id.clone(),
                    home_score: result.home_score,
                    away_score: result.away_score,
                })
            })
            .collect::<Vec<_>>();
        let empty_at_current_day = plan_season_advance(
            &opening_world,
            &opening_season,
            final_save.world.calendar.day_of_season,
            |_| false,
        )
        .expect("advance independent empty season")
        .season;
        let reconciled =
            record_game_results(&empty_at_current_day, &final_save.world, &final_results)
                .expect("independent standings reconciliation");
        assert_eq!(final_season.standings, reconciled.standings);
        assert_eq!(final_season.rankings, reconciled.rankings);
        assert_eq!(
            final_season
                .standings
                .entries
                .iter()
                .map(|standing| u32::from(standing.wins))
                .sum::<u32>(),
            final_results.len() as u32
        );
        assert_eq!(
            final_season
                .standings
                .entries
                .iter()
                .map(|standing| u32::from(standing.losses))
                .sum::<u32>(),
            final_results.len() as u32
        );
        drop(final_store);

        let first_reload = SaveStore::open(&database_path).expect("first deterministic reload");
        let first_reloaded_season = first_reload
            .load_season_snapshot()
            .expect("load first deterministic season")
            .expect("season");
        let first_reloaded_checkpoint = first_reload
            .load_orchestration_checkpoint()
            .expect("load first deterministic checkpoint")
            .expect("checkpoint");
        drop(first_reload);
        let second_reload = SaveStore::open(&database_path).expect("second deterministic reload");
        assert_eq!(
            second_reload
                .load_season_snapshot()
                .expect("load second deterministic season")
                .expect("season"),
            first_reloaded_season
        );
        assert_eq!(
            second_reload
                .load_orchestration_checkpoint()
                .expect("load second deterministic checkpoint")
                .expect("checkpoint"),
            first_reloaded_checkpoint
        );
    }

    #[test]
    #[ignore = "season-scale production simulation; run explicitly in release mode"]
    fn generated_season_completes_once_and_replays_to_identical_digest() {
        let directory = tempdir().expect("temp directory");
        let left =
            run_full_regular_season(&directory.path().join("full-season-left.sqlite"), "left");
        let right =
            run_full_regular_season(&directory.path().join("full-season-right.sqlite"), "right");

        assert_eq!(left.digest, right.digest);
        assert_eq!(left.season, right.season);
        assert_eq!(left.result_count, right.result_count);
        assert_eq!(left.controlled_result_count, right.controlled_result_count);
        assert!(left.result_count > left.controlled_result_count);
        assert!(left.controlled_result_count > 0);
    }

    #[test]
    fn terminal_advance_archives_postseason_and_reopens_in_year_two() {
        let directory = tempdir().expect("temp directory");
        let database_path = directory.path().join("year-two-rollover.sqlite");
        let seed = 202_603_u64;
        let expected_world =
            sim_world::create_generated_world(seed, 2026).expect("generate expected world");
        let program_id = expected_world.universe.programs[0].id.clone();
        execute(
            command(&format!(
                r#"{{
                  "kind":"create-dynasty",
                  "contractVersion":1,
                  "request":{{
                    "contractVersion":1,
                    "requestId":"year-two-create",
                    "mode":"program",
                    "programId":"{program_id}",
                    "seed":"{seed}",
                    "rules":{{"preset":"coastline-v1","startSeason":2026}}
                  }}
                }}"#
            )),
            &database_path,
        )
        .expect("create configured dynasty");

        let mut store = SaveStore::open(&database_path).expect("open rollover save");
        let save = store
            .load_authoritative_save_snapshot()
            .expect("load rollover save");
        let season = store
            .load_season_snapshot()
            .expect("load rollover season")
            .expect("season");
        let original_roster = save
            .basketball
            .rosters
            .iter()
            .find(|roster| roster.program_id == program_id)
            .expect("controlled roster");
        let original_players = original_roster
            .player_ids
            .iter()
            .map(|player_id| {
                save.basketball
                    .players
                    .iter()
                    .find(|player| &player.id == player_id)
                    .expect("original rostered player")
            })
            .collect::<Vec<_>>();
        let returning_freshman_id = original_players
            .iter()
            .find(|player| player.eligibility.class_year == ClassYear::Freshman)
            .expect("returning freshman")
            .id
            .clone();
        let departed_senior_identities = original_players
            .iter()
            .filter(|player| player.eligibility.class_year == ClassYear::Senior)
            .map(|player| player.identity.clone())
            .collect::<Vec<_>>();
        let results = season
            .schedule
            .games
            .iter()
            .enumerate()
            .map(|(index, game)| ScheduledGameResult {
                game_id: game.id.clone(),
                home_score: 80 + u16::try_from(index % 11).expect("bounded score"),
                away_score: 60 + u16::try_from(index % 7).expect("bounded score"),
            })
            .collect::<Vec<_>>();
        let checkpoint = store
            .load_orchestration_checkpoint()
            .expect("load rollover checkpoint")
            .expect("checkpoint");
        let (_, terminal_checkpoint) = store
            .advance_season_days_with_scheduled_game_results_and_orchestration(
                save.world.revision,
                season.revision,
                save.world
                    .ruleset
                    .scheduling
                    .season_length_days
                    .saturating_sub(1),
                &checkpoint.checkpoint_digest,
                "year-two-terminal-setup",
                &results,
                |world, season, _recruiting, _economy, _programs, _careers, previous| {
                    let next = create_persisted_season_boundary(
                        world,
                        season,
                        previous.sequence.saturating_add(1),
                        Some(previous.checkpoint_digest.clone()),
                    )
                    .map_err(|error| error.to_string())?;
                    super::orchestration_record("year-two-terminal-setup", &next)
                        .map_err(|error| format!("{error:?}"))
                },
            )
            .expect("persist completed regular season");
        assert_eq!(terminal_checkpoint.sequence, checkpoint.sequence + 1);
        let terminal_save = store
            .load_authoritative_save_snapshot()
            .expect("load terminal save");
        let terminal_season = store
            .load_season_snapshot()
            .expect("load terminal season")
            .expect("season");
        let mut recruiting =
            initialize_production_recruiting(&terminal_save.world, &terminal_season, &program_id)
                .expect("initialize rollover recruiting");
        let enrolled = recruiting
            .prospects
            .values_mut()
            .find(|recruitment| {
                recruitment.prospect.canonical_player_id.is_some()
                    && recruitment.courtships.contains_key(program_id.as_str())
            })
            .expect("controlled program recruit");
        let enrolled_player_id = enrolled
            .prospect
            .canonical_player_id
            .clone()
            .expect("canonical recruit player");
        enrolled.commitment = CommitmentState::Enrolled {
            program_id: program_id.to_string(),
            enrolled_season: 2027,
        };
        let recruiting_checkpoint = store
            .load_orchestration_checkpoint()
            .expect("load checkpoint before recruiting")
            .expect("checkpoint");
        let programs = store
            .load_programs_index()
            .expect("load Programs before recruiting")
            .expect("Programs");
        let recruiting_request_hash = blake3::hash(b"year-two-enrolled-recruit")
            .to_hex()
            .to_string();
        store
            .initialize_recruiting_with_orchestration(
                "year-two-enrolled-recruit",
                &recruiting_request_hash,
                &recruiting_checkpoint.checkpoint_digest,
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
                    attach_persisted_programs_boundary(&mut boundary, &programs)
                        .map_err(|error| error.to_string())?;
                    orchestration_record("year-two-enrolled-recruit", &boundary)
                        .map_err(|error| format!("{error:?}"))
                },
            )
            .expect("persist enrolled recruit");
        let programs = store
            .load_programs_index()
            .expect("load Programs for Economy")
            .expect("Programs for Economy");
        let checkpoint_before_economy = store
            .load_orchestration_checkpoint()
            .expect("load checkpoint before Economy")
            .expect("checkpoint before Economy");
        let initial_economy =
            initialize_production_economy(&terminal_save.world, &terminal_season, &program_id)
                .expect("initialize production Economy");
        let economy_initialize_hash = blake3::hash(b"year-two-economy-initialize")
            .to_hex()
            .to_string();
        let initialized_economy = store
            .initialize_economy_with_orchestration(
                "year-two-economy-initialize",
                &economy_initialize_hash,
                &checkpoint_before_economy.checkpoint_digest,
                initial_economy,
                false,
                |world, season, recruiting, economy, previous| {
                    let mut boundary =
                        create_persisted_season_boundary_with_recruiting_and_economy(
                            world,
                            season,
                            recruiting,
                            economy,
                            previous.sequence.saturating_add(1),
                            Some(previous.checkpoint_digest.clone()),
                        )
                        .map_err(|error| error.to_string())?;
                    attach_persisted_programs_boundary(&mut boundary, &programs)
                        .map_err(|error| error.to_string())?;
                    orchestration_record("year-two-economy-initialize", &boundary)
                        .map_err(|error| format!("{error:?}"))
                },
            )
            .expect("persist production Economy");
        let agreement_id = "year-two-carry-agreement";
        let endorsement_deal_id = "year-two-carry-endorsement";
        let economy_plan = EconomyPlan {
            schema_version: initialized_economy.state.schema_version,
            actions: vec![
                EconomyAction::SignAgreement {
                    agreement: canonical_agreement(
                        agreement_id,
                        returning_freshman_id.as_str(),
                        program_id.as_str(),
                        2026,
                        vec![dollars(250_000), dollars(275_000)],
                        vec![dollars(125_000), dollars(150_000)],
                        BuyoutClause::RemainingPercent {
                            basis_points: 5_000,
                        },
                        CoachChangeClause::None,
                    ),
                    purpose: BudgetPurpose::Retention,
                },
                EconomyAction::SignEndorsementDeal {
                    program_id: program_id.to_string(),
                    deal: canonical_endorsement_deal(
                        endorsement_deal_id,
                        returning_freshman_id.as_str(),
                        SponsorCategory::RegionalPartnership,
                        dollars(90_000),
                    ),
                },
                EconomyAction::AdvanceEndorsementMarket {
                    program_id: program_id.to_string(),
                    drivers: EndorsementDrivers {
                        fan_engagement: 720,
                        exposure: 680,
                        recent_success: 740,
                        marketing_quality: 690,
                        reputation: 710,
                        star_power: 760,
                    },
                },
            ],
        };
        let economy_before_digest = initialized_economy
            .state
            .authoritative_digest()
            .expect("initialized Economy digest");
        let economy_mutation_hash = blake3::hash(b"year-two-economy-rich-authority")
            .to_hex()
            .to_string();
        let programs_for_economy = programs.clone();
        let economy_before_rollover = store
            .mutate_economy_with_orchestration(
                "year-two-economy-rich-authority",
                "prepare-rollover-fixture",
                &economy_mutation_hash,
                initialized_economy.state.revision,
                &economy_before_digest,
                &initialized_economy.checkpoint.checkpoint_digest,
                false,
                |economy| {
                    economy
                        .apply_plan(&economy_plan)
                        .map(|_| ())
                        .map_err(|error| error.to_string())
                },
                |world, season, recruiting, economy, previous| {
                    let recruiting = recruiting
                        .ok_or_else(|| "year-one recruiting must remain initialized".to_owned())?;
                    let mut boundary =
                        create_persisted_season_boundary_with_recruiting_and_economy(
                            world,
                            season,
                            recruiting,
                            economy,
                            previous.sequence.saturating_add(1),
                            Some(previous.checkpoint_digest.clone()),
                        )
                        .map_err(|error| error.to_string())?;
                    attach_persisted_programs_boundary(&mut boundary, &programs_for_economy)
                        .map_err(|error| error.to_string())?;
                    orchestration_record("year-two-economy-rich-authority", &boundary)
                        .map_err(|error| format!("{error:?}"))
                },
            )
            .expect("persist rich Economy authority")
            .state;
        assert!(
            economy_before_rollover.programs[program_id.as_str()]
                .ledger
                .entries
                .len()
                > initialized_economy.state.programs[program_id.as_str()]
                    .ledger
                    .entries
                    .len()
        );
        assert!(
            !economy_before_rollover.programs[program_id.as_str()]
                .cap_charges
                .is_empty()
        );
        assert!(
            !economy_before_rollover.programs[program_id.as_str()]
                .endorsement_market
                .history
                .is_empty()
        );
        assert!(
            economy_before_rollover
                .agreements
                .contains_key(agreement_id)
        );
        let checkpoint_before_development = store
            .load_orchestration_checkpoint()
            .expect("load checkpoint before Development")
            .expect("checkpoint before Development");
        let initialized_development = crate::development::execute_for_test(
            "initialize-development",
            serde_json::json!({
                "contractVersion": 1,
                "requestId": "year-two-development-initialize",
                "programId": program_id.as_str(),
                "expectedCheckpointDigest": checkpoint_before_development.checkpoint_digest,
                "checkpointAction": "continue",
            }),
            &database_path,
        )
        .expect("initialize Development before rollover");
        let planned_development = crate::development::execute_for_test(
            "set-training-plan",
            serde_json::json!({
                "base": {
                    "contractVersion": 1,
                    "requestId": "year-two-development-plan",
                    "expectedRevision": initialized_development["development"]["revision"],
                    "expectedDigest": initialized_development["development"]["digest"],
                    "expectedCheckpointDigest":
                        initialized_development["development"]["checkpointDigest"],
                    "checkpointAction": "continue",
                },
                "playerId": returning_freshman_id.as_str(),
                "plan": {
                    "skillFocus": "passing",
                    "tendencyFocus": "morePassing",
                    "intensity": 777,
                    "conditioningEmphasis": 540,
                    "recoveryEmphasis": 620,
                }
            }),
            &database_path,
        )
        .expect("persist Development plan before rollover");
        let development_before_rollover = store
            .load_development_authority_bundle()
            .expect("load Development authority before rollover")
            .expect("Development authority before rollover");
        assert_eq!(
            serde_json::to_value(
                &development_before_rollover.programs[&program_id].players[&returning_freshman_id]
                    .training_plan
            )
            .expect("encode carried training plan"),
            serde_json::json!({
                "skillFocus": "passing",
                "tendencyFocus": "morePassing",
                "intensity": 777,
                "conditioningEmphasis": 540,
                "recoveryEmphasis": 620,
            })
        );
        assert_eq!(
            planned_development["development"]["digest"],
            serde_json::json!(development_before_rollover.index.authoritative_digest)
        );
        let development_rows_before_cancel = {
            let connection =
                Connection::open(&database_path).expect("open Development row snapshot");
            (
                connection
                    .query_row(
                        "SELECT revision, authoritative_digest FROM development_state
                         WHERE singleton = 1",
                        [],
                        |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
                    )
                    .expect("Development state row"),
                connection
                    .query_row(
                        "SELECT count(*) FROM development_program_state",
                        [],
                        |row| row.get::<_, i64>(0),
                    )
                    .expect("Development program count"),
                connection
                    .query_row("SELECT count(*) FROM development_journal", [], |row| {
                        row.get::<_, i64>(0)
                    })
                    .expect("Development journal count"),
            )
        };
        let checkpoint_before_careers = store
            .load_orchestration_checkpoint()
            .expect("load checkpoint before Careers")
            .expect("checkpoint before Careers");
        let careers_source = store
            .load_authoritative_save_snapshot()
            .expect("load authoritative source before Careers");
        let careers_authority = initialize_production_careers(
            &careers_source.world,
            &careers_source.basketball,
            &program_id,
            CareersAuthorityMode::Program,
        )
        .expect("initialize production Careers");
        let careers_initialize_hash = blake3::hash(b"year-two-careers-initialize")
            .to_hex()
            .to_string();
        let initialized_careers = store
            .initialize_careers_with_orchestration(
                "year-two-careers-initialize",
                &careers_initialize_hash,
                &checkpoint_before_careers.checkpoint_digest,
                careers_authority,
                false,
                |careers, previous| {
                    let previous_boundary: PersistedSeasonBoundary =
                        serde_json::from_str(&previous.payload_json)
                            .map_err(|error| error.to_string())?;
                    let next = advance_persisted_careers_boundary(&previous_boundary, careers)
                        .map_err(|error| error.to_string())?;
                    orchestration_record("year-two-careers-initialize", &next)
                        .map_err(|error| format!("{error:?}"))
                },
            )
            .expect("persist Careers before rollover");
        let careers_before_rollover = store
            .load_careers_state()
            .expect("load Careers authority before rollover")
            .expect("Careers authority before rollover");
        let careers_rows_before_cancel = {
            let connection = Connection::open(&database_path).expect("open Careers row snapshot");
            (
                connection
                    .query_row(
                        "SELECT revision, authoritative_digest FROM careers_state
                         WHERE singleton = 1",
                        [],
                        |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
                    )
                    .expect("Careers state row"),
                connection
                    .query_row("SELECT count(*) FROM careers_player_state", [], |row| {
                        row.get::<_, i64>(0)
                    })
                    .expect("Careers player count"),
                connection
                    .query_row("SELECT count(*) FROM careers_journal", [], |row| {
                        row.get::<_, i64>(0)
                    })
                    .expect("Careers journal count"),
                connection
                    .query_row(
                        "SELECT count(*) FROM careers_completed_season_archive",
                        [],
                        |row| row.get::<_, i64>(0),
                    )
                    .expect("Careers archive count"),
            )
        };
        assert_eq!(initialized_careers.index.revision, 0);
        assert!(careers_before_rollover.completed_season_archives.is_empty());
        let programs_before_rollover = store
            .load_programs_projection()
            .expect("load Programs authority before rollover")
            .expect("Programs authority before rollover");
        let programs_security_before_rollover = store
            .load_programs_controlled_job_security()
            .expect("load Programs security before rollover")
            .expect("controlled Programs security before rollover");
        build_postseason_boundary_input(&terminal_save.world, &terminal_season)
            .unwrap_or_else(|error| panic!("postseason boundary input failed: {error:?}"));
        let legacy_completion =
            complete_postseason(&terminal_save, &terminal_season, HistoryStore::default())
                .expect("legacy all-AI postseason completion");
        let mut incremental = initialize_postseason_progress(
            &terminal_save,
            &terminal_season,
            &HistoryStore::default(),
            &program_id,
        )
        .expect("initialize incremental postseason");
        let incremental_completion = loop {
            match advance_postseason_progress(
                &terminal_save,
                &terminal_season,
                incremental,
                &HistoryStore::default(),
                false,
            )
            .expect("advance incremental postseason")
            {
                PostseasonAdvance::Complete(completed) => break completed,
                PostseasonAdvance::OffseasonReview(progress) => {
                    match advance_postseason_progress(
                        &terminal_save,
                        &terminal_season,
                        progress,
                        &HistoryStore::default(),
                        true,
                    )
                    .expect("commit incremental offseason review")
                    {
                        PostseasonAdvance::Complete(completed) => break completed,
                        _ => panic!("offseason commit must complete postseason"),
                    }
                }
                PostseasonAdvance::Pending(mut progress) => {
                    let pending = progress
                        .pending_game
                        .as_ref()
                        .expect("pending postseason game")
                        .clone();
                    let input = crate::live_game::build_authoritative_game_input(
                        &terminal_save,
                        &pending.scheduled_game(&terminal_season.season_id),
                    )
                    .expect("pending postseason input");
                    let result = simulate_detailed_game(&input).expect("pending postseason result");
                    attach_controlled_result(
                        &mut progress,
                        &result.game_id,
                        result.home.points,
                        result.away.points,
                        result.authoritative_digest,
                    )
                    .expect("attach pending postseason result");
                    incremental = progress;
                }
            }
        };
        assert_eq!(
            incremental_completion.archive_digest, legacy_completion.archive_digest,
            "incremental stop/resume must preserve the legacy all-AI archive digest"
        );
        assert_eq!(incremental_completion.history, legacy_completion.history);
        assert_eq!(
            incremental_completion.national_champion_id,
            legacy_completion.national_champion_id
        );
        assert_eq!(
            incremental_completion.secondary_champion_id,
            legacy_completion.secondary_champion_id
        );
        assert_eq!(
            incremental_completion.postseason_games_simulated,
            legacy_completion.postseason_games_simulated
        );
        let economy_rows_before_cancel = {
            let connection = Connection::open(&database_path).expect("open Economy row snapshot");
            (
                connection
                    .query_row(
                        "SELECT revision, authoritative_digest FROM economy_state
                         WHERE singleton = 1",
                        [],
                        |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
                    )
                    .expect("Economy state row"),
                connection
                    .query_row("SELECT count(*) FROM economy_journal", [], |row| {
                        row.get::<_, i64>(0)
                    })
                    .expect("Economy journal count"),
            )
        };
        let cancelled_rollover = rollover_completed_season(
            &mut store,
            &terminal_save,
            &terminal_season,
            &program_id,
            "cancel-year-one-postseason",
            None,
            true,
        );
        assert!(
            matches!(cancelled_rollover, Err(DynastyError::Cancelled)),
            "unexpected cancelled rollover result: {cancelled_rollover:?}"
        );
        drop(store);
        let after_cancel = SaveStore::open(&database_path).expect("reopen cancelled rollover");
        assert_eq!(
            after_cancel
                .load_world_snapshot()
                .expect("load world after cancelled rollover")
                .expect("world")
                .calendar
                .season_year,
            2026
        );
        assert!(
            after_cancel
                .load_postseason_history()
                .expect("load history after cancelled rollover")
                .is_none()
        );
        assert!(
            after_cancel
                .load_recruiting_state()
                .expect("load recruiting after cancelled rollover")
                .is_some()
        );
        assert_eq!(
            after_cancel
                .load_economy_state()
                .expect("load Economy after cancelled rollover")
                .expect("Economy after cancelled rollover"),
            economy_before_rollover
        );
        let economy_rows_after_cancel = {
            let connection =
                Connection::open(&database_path).expect("open cancelled Economy row snapshot");
            (
                connection
                    .query_row(
                        "SELECT revision, authoritative_digest FROM economy_state
                         WHERE singleton = 1",
                        [],
                        |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
                    )
                    .expect("cancelled Economy state row"),
                connection
                    .query_row("SELECT count(*) FROM economy_journal", [], |row| {
                        row.get::<_, i64>(0)
                    })
                    .expect("cancelled Economy journal count"),
            )
        };
        assert_eq!(
            economy_rows_after_cancel, economy_rows_before_cancel,
            "cancelled rollover cannot write Economy state or journal"
        );
        assert_eq!(
            after_cancel
                .load_development_authority_bundle()
                .expect("load Development after cancelled rollover")
                .expect("Development after cancelled rollover"),
            development_before_rollover
        );
        let development_rows_after_cancel = {
            let connection =
                Connection::open(&database_path).expect("open cancelled Development row snapshot");
            (
                connection
                    .query_row(
                        "SELECT revision, authoritative_digest FROM development_state
                         WHERE singleton = 1",
                        [],
                        |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
                    )
                    .expect("cancelled Development state row"),
                connection
                    .query_row(
                        "SELECT count(*) FROM development_program_state",
                        [],
                        |row| row.get::<_, i64>(0),
                    )
                    .expect("cancelled Development program count"),
                connection
                    .query_row("SELECT count(*) FROM development_journal", [], |row| {
                        row.get::<_, i64>(0)
                    })
                    .expect("cancelled Development journal count"),
            )
        };
        assert_eq!(
            development_rows_after_cancel, development_rows_before_cancel,
            "cancelled rollover cannot write Development authority or journal"
        );
        assert_eq!(
            after_cancel
                .load_careers_state()
                .expect("load Careers after cancelled rollover")
                .expect("Careers after cancelled rollover"),
            careers_before_rollover
        );
        let careers_rows_after_cancel = {
            let connection =
                Connection::open(&database_path).expect("open cancelled Careers row snapshot");
            (
                connection
                    .query_row(
                        "SELECT revision, authoritative_digest FROM careers_state
                         WHERE singleton = 1",
                        [],
                        |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
                    )
                    .expect("cancelled Careers state row"),
                connection
                    .query_row("SELECT count(*) FROM careers_player_state", [], |row| {
                        row.get::<_, i64>(0)
                    })
                    .expect("cancelled Careers player count"),
                connection
                    .query_row("SELECT count(*) FROM careers_journal", [], |row| {
                        row.get::<_, i64>(0)
                    })
                    .expect("cancelled Careers journal count"),
                connection
                    .query_row(
                        "SELECT count(*) FROM careers_completed_season_archive",
                        [],
                        |row| row.get::<_, i64>(0),
                    )
                    .expect("cancelled Careers archive count"),
            )
        };
        assert_eq!(
            careers_rows_after_cancel, careers_rows_before_cancel,
            "cancelled rollover cannot write Careers authority, journal, or archive"
        );
        assert_eq!(
            after_cancel
                .load_programs_index()
                .expect("load Programs after cancelled rollover")
                .expect("Programs")
                .season,
            2026
        );
        drop(after_cancel);

        let mut transitioned = execute(
            command(&format!(
                r#"{{
                  "kind":"advance-calendar",
                  "contractVersion":1,
                  "request":{{
                    "contractVersion":1,
                    "requestId":"year-two-transition",
                    "programId":"{program_id}"
                  }}
                }}"#
            )),
            &database_path,
        )
        .expect("begin postseason or roll into year two");
        let domain_row_counts = |path: &Path| {
            let connection = Connection::open(path).expect("open domain row-count connection");
            [
                "recruiting_state",
                "economy_state",
                "development_state",
                "careers_state",
                "programs_state",
            ]
            .map(|table| {
                connection
                    .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
                        row.get::<_, i64>(0)
                    })
                    .unwrap_or_else(|error| panic!("count {table}: {error}"))
            })
        };
        let terminal_domain_rows = domain_row_counts(&database_path);
        let mut postseason_game_ids = BTreeSet::new();
        for postseason_step in 0..32_u8 {
            if transitioned["stoppedFor"] == "season-transition" {
                break;
            }
            if transitioned["stoppedFor"] == "offseason-review" {
                assert_eq!(transitioned["advanced"], false);
                assert_eq!(
                    transitioned["dashboard"]["offseasonReview"],
                    transitioned["offseasonReview"]
                );
                assert_eq!(transitioned["fromDay"], transitioned["toDay"]);
                assert!(transitioned.get("blockedByGameId").is_none());
                assert!(transitioned.get("pendingPostseasonGame").is_none());
                assert_eq!(
                    transitioned["offseasonReview"]["seasonYear"],
                    terminal_season.season_year
                );
                assert_eq!(
                    transitioned["offseasonReview"]["readyToCommit"],
                    serde_json::Value::Bool(true)
                );
                assert_eq!(
                    transitioned["offseasonReview"]["domainRefs"]
                        .as_object()
                        .expect("exact offseason domain refs")
                        .len(),
                    5
                );
                assert_eq!(
                    domain_row_counts(&database_path),
                    terminal_domain_rows,
                    "entering offseason review cannot delete any of the five domain authorities"
                );

                let review_store =
                    SaveStore::open(&database_path).expect("relaunch in offseason review");
                let review_progress = review_store
                    .load_postseason_progress()
                    .expect("load offseason review progress")
                    .expect("persisted offseason review");
                let review_checkpoint = review_store
                    .load_orchestration_checkpoint()
                    .expect("load offseason review checkpoint")
                    .expect("offseason review checkpoint");
                let review_world = review_store
                    .load_world_snapshot()
                    .expect("load offseason review world")
                    .expect("offseason review world");
                assert_eq!(review_world.calendar.season_year, 2026);
                drop(review_store);

                let replayed_review = execute(
                    command(&format!(
                        r#"{{
                          "kind":"advance-calendar",
                          "contractVersion":1,
                          "request":{{
                            "contractVersion":1,
                            "requestId":"year-two-offseason-review-replay",
                            "programId":"{program_id}"
                          }}
                        }}"#
                    )),
                    &database_path,
                )
                .expect("ordinary advance must replay offseason review");
                assert_eq!(replayed_review["stoppedFor"], "offseason-review");
                assert_eq!(
                    replayed_review["offseasonReview"],
                    transitioned["offseasonReview"]
                );
                let replay_store =
                    SaveStore::open(&database_path).expect("relaunch replayed offseason review");
                assert_eq!(
                    replay_store
                        .load_postseason_progress()
                        .expect("load replayed review progress")
                        .expect("persisted replayed review"),
                    review_progress,
                    "an ordinary review advance must not write postseason progress"
                );
                assert_eq!(
                    replay_store
                        .load_orchestration_checkpoint()
                        .expect("load replayed review checkpoint")
                        .expect("replayed review checkpoint"),
                    review_checkpoint,
                    "an ordinary review advance must not write the orchestration checkpoint"
                );
                assert_eq!(
                    domain_row_counts(&database_path),
                    terminal_domain_rows,
                    "replaying offseason review cannot delete any domain authority"
                );
                drop(replay_store);

                transitioned = execute(
                    command(&format!(
                        r#"{{
                          "kind":"advance-calendar",
                          "contractVersion":1,
                          "request":{{
                            "contractVersion":1,
                            "requestId":"year-two-offseason-commit",
                            "programId":"{program_id}",
                            "offseasonAction":"commit"
                          }}
                        }}"#
                    )),
                    &database_path,
                )
                .expect("explicit offseason commit must roll into year two");
                break;
            }
            assert_eq!(transitioned["stoppedFor"], "postseason-game");
            assert_eq!(
                transitioned["dashboard"]["advanceBlockedByGameId"],
                transitioned["blockedByGameId"]
            );
            assert_eq!(
                transitioned["dashboard"]["nextGame"]["gameId"],
                transitioned["blockedByGameId"]
            );
            assert_eq!(transitioned["dashboard"]["nextGame"]["venue"], "neutral");
            assert_eq!(transitioned["advanced"], false);
            assert_eq!(transitioned["fromDay"], transitioned["toDay"]);
            let pending_game_id = transitioned["pendingPostseasonGame"]["gameId"]
                .as_str()
                .expect("pending postseason game ID")
                .to_owned();
            assert_eq!(
                transitioned["blockedByGameId"].as_str(),
                Some(pending_game_id.as_str())
            );
            assert!(
                postseason_game_ids.insert(pending_game_id.clone()),
                "postseason game identity cannot replay"
            );
            drop(SaveStore::open(&database_path).expect("relaunch at postseason stop"));
            let started = crate::live_game::execute_test_command(
                "start-live-game-session",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": format!("year-two-postseason-start-{postseason_step}"),
                    "programId": program_id,
                    "gameId": pending_game_id,
                    "mode": "instant"
                }),
                &database_path,
            )
            .expect("start pending postseason Live Game");
            let finished = crate::live_game::execute_test_command(
                "finish-live-game-session",
                serde_json::json!({
                    "contractVersion": 1,
                    "requestId": format!("year-two-postseason-finish-{postseason_step}"),
                    "sessionId": started["session"]["sessionId"],
                    "expectedSnapshotDigest": started["session"]["snapshotDigest"]
                }),
                &database_path,
            )
            .expect("finish pending postseason Live Game");
            assert_eq!(
                finished["analytics"]["game"]["gameId"],
                started["session"]["game"]["gameId"]
            );
            drop(SaveStore::open(&database_path).expect("relaunch after postseason result"));
            transitioned = execute(
                command(&format!(
                    r#"{{
                      "kind":"advance-calendar",
                      "contractVersion":1,
                      "request":{{
                        "contractVersion":1,
                        "requestId":"year-two-postseason-resume-{postseason_step}",
                        "programId":"{program_id}"
                      }}
                    }}"#
                )),
                &database_path,
            )
            .expect("resume postseason after detailed game");
        }
        assert_eq!(transitioned["advanced"], true);
        assert_eq!(
            transitioned["fromDay"],
            expected_world
                .ruleset
                .scheduling
                .season_length_days
                .saturating_sub(1)
        );
        assert_eq!(transitioned["toDay"], 0);
        assert_eq!(transitioned["stoppedFor"], "season-transition");
        assert!(!postseason_game_ids.is_empty());
        assert_eq!(
            transitioned["seasonTransition"]["completedSeasonYear"],
            2026
        );
        assert_eq!(transitioned["seasonTransition"]["nextSeasonYear"], 2027);
        assert_eq!(
            transitioned["seasonTransition"]["resetDomains"],
            serde_json::json!(["recruiting"]),
            "carried Economy, Development, Careers, and Programs authorities are not reset domains"
        );
        assert!(
            transitioned["seasonTransition"]["postseasonGamesSimulated"]
                .as_u64()
                .is_some_and(|games| games > 100)
        );

        let reopened = SaveStore::open(&database_path).expect("reopen year-two save");
        let reopened_world = reopened
            .load_world_snapshot()
            .expect("load year-two world")
            .expect("world");
        let reopened_season = reopened
            .load_season_snapshot()
            .expect("load year-two season")
            .expect("season");
        assert_eq!(reopened_world.calendar.season_year, 2027);
        assert_eq!(reopened_world.calendar.day_of_season, 0);
        assert_eq!(reopened_season.season_year, 2027);
        assert_eq!(reopened_season.current_day, 0);
        let history_record = reopened
            .load_postseason_history()
            .expect("load postseason history")
            .expect("postseason history");
        let history: HistoryStore =
            serde_json::from_str(&history_record.payload_json).expect("decode history");
        let archive = history.archives.last().expect("year-one archive");
        assert!(
            archive.awards.len() > 400,
            "the production archive must publish the complete national and conference award book"
        );
        let published_award_kinds = archive
            .awards
            .iter()
            .map(|award| award.kind)
            .collect::<BTreeSet<_>>();
        for kind in [
            AwardKind::NationalPlayerOfYear,
            AwardKind::FreshmanOfYear,
            AwardKind::DefensivePlayerOfYear,
            AwardKind::CoachOfYear,
            AwardKind::AllAmericaFirstTeam,
            AwardKind::AllAmericaSecondTeam,
            AwardKind::AllAmericaThirdTeam,
            AwardKind::ConferencePlayerOfYear,
            AwardKind::ConferenceFreshmanOfYear,
            AwardKind::ConferenceDefensivePlayerOfYear,
            AwardKind::AllConferenceFirstTeam,
            AwardKind::AllConferenceSecondTeam,
            AwardKind::TournamentMostOutstandingPlayer,
        ] {
            assert!(
                published_award_kinds.contains(&kind),
                "the completed season omitted {kind:?}"
            );
        }
        let all_america_winners = archive
            .awards
            .iter()
            .filter(|award| {
                matches!(
                    award.kind,
                    AwardKind::AllAmericaFirstTeam
                        | AwardKind::AllAmericaSecondTeam
                        | AwardKind::AllAmericaThirdTeam
                )
            })
            .filter_map(|award| match &award.winner {
                HistoricalEntity::Player(player_id) => Some(player_id),
                _ => None,
            })
            .collect::<Vec<_>>();
        assert_eq!(all_america_winners.len(), 15);
        assert_eq!(
            all_america_winners
                .iter()
                .copied()
                .collect::<BTreeSet<_>>()
                .len(),
            all_america_winners.len(),
            "All-America first, second, and third teams must not repeat a player"
        );
        assert_eq!(archive.records.len(), 6);
        let archived_season_id = archive.season_id.to_string();
        let national_champion_id = archive
            .national_bracket
            .champion_id
            .as_ref()
            .expect("national champion")
            .to_string();
        assert!(
            history
                .records
                .iter()
                .any(|record| record.record_id == "record-national-season-wins")
        );
        let year_two_save = reopened
            .load_authoritative_save_snapshot()
            .expect("load year-two basketball");
        let history_detail =
            super::build_history_season_detail(archive, &program_id, &year_two_save);
        let visible_awards = history_detail["awards"]
            .as_array()
            .expect("bounded visible award list");
        assert!(
            visible_awards.len() <= 256,
            "history detail must remain within the desktop contract boundary"
        );
        assert!(visible_awards.iter().any(|award| {
            award["awardId"]
                .as_str()
                .is_some_and(|award_id| award_id.starts_with("award-national-"))
        }));
        let year_two_roster = year_two_save
            .basketball
            .rosters
            .iter()
            .find(|roster| roster.program_id == program_id)
            .expect("year-two controlled roster");
        assert!(year_two_roster.player_ids.contains(&enrolled_player_id));
        let aged_returner = year_two_save
            .basketball
            .players
            .iter()
            .find(|player| player.id == returning_freshman_id)
            .expect("aged returning player");
        assert_eq!(aged_returner.eligibility.class_year, ClassYear::Sophomore);
        assert_eq!(aged_returner.eligibility.seasons_played, 1);
        assert_eq!(aged_returner.eligibility.remaining_seasons, 3);
        assert!(!year_two_save.basketball.newcomer_records.is_empty());
        assert!(
            year_two_save
                .basketball
                .newcomer_records
                .iter()
                .all(|newcomer| {
                    newcomer.season_year == 2027
                        && year_two_save
                            .basketball
                            .players
                            .iter()
                            .find(|player| player.id == newcomer.player_id)
                            .is_some_and(|player| {
                                player.eligibility.class_year == ClassYear::Freshman
                                    && player.eligibility.seasons_played == 0
                                    && player.eligibility.remaining_seasons == 4
                                    && !departed_senior_identities.contains(&player.identity)
                            })
                })
        );
        let careers_after_rollover = reopened
            .load_careers_state()
            .expect("load Careers after rollover")
            .expect("carried Careers after rollover");
        let careers_context = careers_after_rollover
            .production_context
            .as_ref()
            .expect("year-two Careers context");
        assert_eq!(careers_context.season_year, 2027);
        assert_eq!(
            careers_context.season_id,
            reopened_season.season_id.as_str()
        );
        assert_eq!(
            careers_context.source_basketball_revision,
            year_two_save.basketball.revision
        );
        assert_eq!(careers_after_rollover.day, 0);
        assert_eq!(careers_after_rollover.completed_season_archives.len(), 1);
        let careers_archive = careers_after_rollover
            .completed_season_archives
            .last()
            .expect("completed Careers season");
        assert_eq!(careers_archive.season_year, 2026);
        assert_eq!(careers_archive.players, careers_before_rollover.players);
        assert_eq!(
            careers_archive.program_history,
            careers_before_rollover.program_history
        );
        assert_eq!(
            careers_archive.source_state_digest,
            careers_before_rollover
                .authoritative_digest()
                .expect("pre-rollover Careers digest")
        );
        assert_eq!(
            careers_after_rollover.players[returning_freshman_id.as_str()].retention_credit,
            careers_before_rollover.players[returning_freshman_id.as_str()].retention_credit
        );
        let newcomer_id = year_two_save
            .basketball
            .newcomer_records
            .first()
            .expect("year-two newcomer")
            .player_id
            .to_string();
        assert!(
            careers_after_rollover.players[&newcomer_id]
                .history
                .is_empty()
        );
        let careers_rollover_rows = {
            let connection = Connection::open(&database_path).expect("open Careers rollover rows");
            connection
                .query_row(
                    "SELECT
                        (SELECT revision FROM careers_state WHERE singleton = 1),
                        (SELECT operation FROM careers_journal WHERE revision = 0),
                        (SELECT previous_state_digest
                         FROM careers_journal WHERE revision = 0),
                        (SELECT count(*) FROM careers_completed_season_archive)",
                    [],
                    |row| {
                        Ok((
                            row.get::<_, i64>(0)?,
                            row.get::<_, String>(1)?,
                            row.get::<_, String>(2)?,
                            row.get::<_, i64>(3)?,
                        ))
                    },
                )
                .expect("Careers rollover row projection")
        };
        assert_eq!(
            careers_rollover_rows,
            (
                0,
                "season-rollover".to_owned(),
                initialized_careers.index.authoritative_digest,
                1,
            )
        );
        let control = reopened
            .load_dynasty_control()
            .expect("load dynasty control")
            .expect("control");
        assert_eq!(control.program_id, program_id.as_str());
        let programs = reopened
            .load_programs_index()
            .expect("load carried Programs")
            .expect("Programs");
        assert_eq!(programs.season, 2027);
        assert_eq!(programs.seed, programs_before_rollover.index.seed);
        assert_eq!(
            programs.production_context.source_basketball_revision,
            year_two_save.basketball.revision
        );
        let programs_after_rollover = reopened
            .load_programs_projection()
            .expect("load Programs authority after rollover")
            .expect("Programs authority after rollover");
        assert_eq!(
            programs_after_rollover.controlled_program.facilities,
            programs_before_rollover.controlled_program.facilities
        );
        assert_eq!(
            programs_after_rollover.controlled_program.reputation,
            programs_before_rollover.controlled_program.reputation
        );
        assert_eq!(
            programs_after_rollover.controlled_contract,
            programs_before_rollover.controlled_contract
        );
        assert_eq!(
            programs_after_rollover.controlled_coach,
            programs_before_rollover.controlled_coach
        );
        assert_eq!(
            programs_after_rollover.relevant_job_offers,
            programs_before_rollover.relevant_job_offers
        );
        assert_eq!(
            &programs_after_rollover.controlled_program.history
                [..programs_before_rollover.controlled_program.history.len()],
            programs_before_rollover
                .controlled_program
                .history
                .as_slice()
        );
        assert_eq!(
            programs_after_rollover
                .controlled_program
                .history
                .last()
                .expect("Programs rollover history")
                .event,
            "production-authority-carried-forward"
        );
        assert_eq!(
            reopened
                .load_programs_controlled_job_security()
                .expect("load Programs security after rollover")
                .expect("controlled Programs security after rollover"),
            programs_security_before_rollover
        );
        let checkpoint = reopened
            .load_orchestration_checkpoint()
            .expect("load year-two checkpoint")
            .expect("checkpoint");
        let boundary: PersistedSeasonBoundary =
            serde_json::from_str(&checkpoint.payload_json).expect("decode year-two checkpoint");
        validate_persisted_season_boundary_with_programs(
            &boundary,
            &reopened_world,
            &reopened_season,
            &programs,
        )
        .expect("validate composite year-two Programs boundary");
        let economy_after_rollover = reopened
            .load_economy_state()
            .expect("load carried Economy")
            .expect("carried Economy");
        assert_eq!(
            economy_after_rollover.revision,
            economy_before_rollover.revision + 1
        );
        assert_eq!(economy_after_rollover.current_season, 2027);
        assert_eq!(
            economy_after_rollover
                .production_context
                .as_ref()
                .expect("year-two Economy context")
                .season_id,
            reopened_season.season_id
        );
        let finance_before = &economy_before_rollover.programs[program_id.as_str()];
        let finance_after = &economy_after_rollover.programs[program_id.as_str()];
        assert_eq!(finance_after.ledger, finance_before.ledger);
        assert_eq!(finance_after.cap_charges, finance_before.cap_charges);
        assert_eq!(
            finance_after.endorsement_market,
            finance_before.endorsement_market
        );
        assert_eq!(
            economy_after_rollover.agreements,
            economy_before_rollover.agreements
        );
        assert_eq!(
            economy_after_rollover.agreements[agreement_id].history,
            economy_before_rollover.agreements[agreement_id].history
        );
        let expected_economy_reference =
            economy_state_reference(&economy_after_rollover, economy_after_rollover.revision)
                .expect("year-two Economy reference");
        let observed_economy_reference = boundary
            .domain_boundaries
            .iter()
            .find(|candidate| candidate.domain == DomainKind::Economy)
            .and_then(|candidate| candidate.state_reference.as_ref())
            .expect("checkpoint Economy reference");
        assert_eq!(observed_economy_reference, &expected_economy_reference);
        let economy_after_digest = economy_after_rollover
            .authoritative_digest()
            .expect("year-two Economy digest");
        let economy_journal = {
            let connection =
                Connection::open(&database_path).expect("open year-two Economy journal");
            let mut statement = connection
                .prepare(
                    "SELECT revision, request_id, operation, previous_state_digest,
                            state_digest, orchestration_digest
                     FROM economy_journal ORDER BY revision",
                )
                .expect("prepare Economy journal");
            statement
                .query_map([], |row| {
                    Ok((
                        row.get::<_, i64>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                        row.get::<_, Option<String>>(3)?,
                        row.get::<_, String>(4)?,
                        row.get::<_, String>(5)?,
                    ))
                })
                .expect("query Economy journal")
                .collect::<Result<Vec<_>, _>>()
                .expect("collect Economy journal")
        };
        assert_eq!(
            economy_journal
                .iter()
                .map(|entry| entry.0)
                .collect::<Vec<_>>(),
            vec![0, 1, 2]
        );
        let rollover_receipt = economy_journal.last().expect("Economy rollover receipt");
        assert_eq!(rollover_receipt.1, "season-rollover-2027");
        assert_eq!(rollover_receipt.2, "season-rollover");
        assert_eq!(
            rollover_receipt.3.as_deref(),
            Some(
                economy_before_rollover
                    .authoritative_digest()
                    .expect("year-one Economy digest")
                    .as_str()
            )
        );
        assert_eq!(rollover_receipt.4, economy_after_digest);
        assert_eq!(rollover_receipt.5, checkpoint.checkpoint_digest);
        let loaded_economy = crate::economy::execute_for_test(
            "load-economy",
            serde_json::json!({
                "contractVersion": 1,
                "requestId": "year-two-economy-load",
            }),
            &database_path,
        )
        .expect("load Economy through native boundary after relaunch");
        assert_eq!(
            loaded_economy["economy"]["revision"],
            serde_json::json!(economy_after_rollover.revision)
        );
        assert_eq!(
            loaded_economy["economy"]["digest"],
            serde_json::json!(economy_after_digest)
        );
        let development_after_rollover = reopened
            .load_development_authority_bundle()
            .expect("load carried Development")
            .expect("carried Development");
        assert_eq!(
            development_after_rollover.index.revision,
            development_before_rollover.index.revision + 1
        );
        assert_eq!(
            development_after_rollover
                .index
                .production_context
                .season_id,
            reopened_season.season_id.as_str()
        );
        assert_eq!(
            development_after_rollover
                .index
                .production_context
                .season_year,
            2027
        );
        assert_eq!(
            development_after_rollover
                .index
                .production_context
                .source_basketball_revision,
            year_two_save.basketball.revision
        );
        assert_eq!(
            development_after_rollover.programs.len(),
            development_before_rollover.programs.len()
        );
        let carried_returner =
            &development_after_rollover.programs[&program_id].players[&returning_freshman_id];
        assert_eq!(carried_returner.class_year, ClassYear::Sophomore);
        assert_eq!(
            serde_json::to_value(&carried_returner.training_plan)
                .expect("encode year-two training plan"),
            serde_json::json!({
                "skillFocus": "passing",
                "tendencyFocus": "morePassing",
                "intensity": 777,
                "conditioningEmphasis": 540,
                "recoveryEmphasis": 620,
            })
        );
        let expected_development_reference =
            sim_orchestrator::development_state_reference(&development_after_rollover.index)
                .expect("year-two Development reference");
        let observed_development_reference = boundary
            .domain_boundaries
            .iter()
            .find(|candidate| candidate.domain == DomainKind::Development)
            .and_then(|candidate| candidate.state_reference.as_ref())
            .expect("checkpoint Development reference");
        assert_eq!(
            observed_development_reference,
            &expected_development_reference
        );
        let development_journal = {
            let connection =
                Connection::open(&database_path).expect("open year-two Development journal");
            let mut statement = connection
                .prepare(
                    "SELECT revision, request_id, operation, previous_state_digest,
                            state_digest, orchestration_digest, source_world_revision,
                            source_season_revision, source_basketball_revision
                     FROM development_journal ORDER BY revision",
                )
                .expect("prepare Development journal");
            statement
                .query_map([], |row| {
                    Ok((
                        row.get::<_, i64>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                        row.get::<_, Option<String>>(3)?,
                        row.get::<_, String>(4)?,
                        row.get::<_, String>(5)?,
                        row.get::<_, i64>(6)?,
                        row.get::<_, i64>(7)?,
                        row.get::<_, i64>(8)?,
                    ))
                })
                .expect("query Development journal")
                .collect::<Result<Vec<_>, _>>()
                .expect("collect Development journal")
        };
        assert_eq!(
            development_journal
                .iter()
                .map(|entry| entry.0)
                .collect::<Vec<_>>(),
            vec![0, 1, 2]
        );
        let development_rollover_receipt = development_journal
            .last()
            .expect("Development rollover receipt");
        assert_eq!(development_rollover_receipt.1, "season-rollover-2027");
        assert_eq!(development_rollover_receipt.2, "season-rollover-initialize");
        assert_eq!(
            development_rollover_receipt.3.as_deref(),
            Some(
                development_before_rollover
                    .index
                    .authoritative_digest
                    .as_str()
            )
        );
        assert_eq!(
            development_rollover_receipt.4,
            development_after_rollover.index.authoritative_digest
        );
        assert_eq!(development_rollover_receipt.5, checkpoint.checkpoint_digest);
        assert_eq!(
            development_rollover_receipt.6,
            i64::try_from(reopened_world.revision).expect("bounded World revision")
        );
        assert_eq!(
            development_rollover_receipt.7,
            i64::try_from(reopened_season.revision).expect("bounded Season revision")
        );
        assert_eq!(
            development_rollover_receipt.8,
            i64::try_from(year_two_save.basketball.revision).expect("bounded Basketball revision")
        );
        let development_reloaded = SaveStore::open(&database_path)
            .expect("relaunch year-two Development")
            .load_development_authority_bundle()
            .expect("reload year-two Development authority")
            .expect("year-two Development authority");
        assert_eq!(development_reloaded, development_after_rollover);
        let loaded_development = crate::development::execute_for_test(
            "load-development",
            serde_json::json!({
                "contractVersion": 1,
                "requestId": "year-two-development-load",
            }),
            &database_path,
        )
        .expect("load Development through native boundary after relaunch");
        assert_eq!(
            loaded_development["development"]["revision"],
            serde_json::json!(development_after_rollover.index.revision)
        );
        assert_eq!(
            loaded_development["development"]["digest"],
            serde_json::json!(development_after_rollover.index.authoritative_digest)
        );
        let backup_connection =
            Connection::open(&database_path).expect("open year-two backup source");
        let backup_coordinator =
            StorageCoordinator::new(directory.path(), "economy-rollover-backups")
                .expect("backup coordinator");
        let backup = backup_coordinator
            .create_backup_from_connection(
                &backup_connection,
                &database_path,
                &BackupOptions::new("2027-04-06T12:00:00Z", 3),
                SAVE_SCHEMA_SUPPORT,
                &SaveBackupVerifier,
                None,
            )
            .expect("create verified year-two Economy backup");
        let verified_backup = backup_coordinator
            .verify_backup(&backup.record, SAVE_SCHEMA_SUPPORT, &SaveBackupVerifier)
            .expect("verify year-two Economy backup");
        assert_eq!(verified_backup.authoritative_digest.len(), 64);
        assert!(
            reopened
                .load_recruiting_state()
                .expect("load reset recruiting")
                .is_none()
        );
        drop(reopened);

        let post_rollover_request = serde_json::json!({
            "contractVersion": 1,
            "requestId": "year-two-economy-post-rollover-command",
            "expectedRevision": economy_after_rollover.revision,
            "expectedDigest": economy_after_digest,
            "expectedCheckpointDigest": checkpoint.checkpoint_digest,
            "checkpointAction": "continue",
            "programId": program_id,
            "drivers": {
                "fanEngagement": 730,
                "exposure": 700,
                "recentSuccess": 760,
                "marketingQuality": 710,
                "reputation": 725,
                "starPower": 775
            }
        });
        let post_rollover_economy = crate::economy::execute_for_test(
            "advance-endorsement-market",
            post_rollover_request.clone(),
            &database_path,
        )
        .expect("mutate Economy after rollover");
        let post_rollover_replay = crate::economy::execute_for_test(
            "advance-endorsement-market",
            post_rollover_request,
            &database_path,
        )
        .expect("replay Economy mutation after rollover");
        assert_eq!(
            post_rollover_economy["economy"]["revision"],
            serde_json::json!(economy_after_rollover.revision + 1)
        );
        assert_eq!(post_rollover_replay["idempotentReplay"], true);
        assert_eq!(
            post_rollover_replay["economy"]["digest"],
            post_rollover_economy["economy"]["digest"]
        );
        let post_rollover_development_request = serde_json::json!({
            "base": {
                "contractVersion": 1,
                "requestId": "year-two-development-post-rollover-command",
                "expectedRevision": development_after_rollover.index.revision,
                "expectedDigest": development_after_rollover.index.authoritative_digest,
                "expectedCheckpointDigest":
                    post_rollover_economy["economy"]["checkpointDigest"],
                "checkpointAction": "continue",
            },
            "playerId": returning_freshman_id.as_str(),
            "plan": {
                "skillFocus": "passing",
                "tendencyFocus": "morePassing",
                "intensity": 778,
                "conditioningEmphasis": 540,
                "recoveryEmphasis": 620,
            }
        });
        let post_rollover_development = crate::development::execute_for_test(
            "set-training-plan",
            post_rollover_development_request.clone(),
            &database_path,
        )
        .expect("mutate Development after rollover");
        let post_rollover_development_replay = crate::development::execute_for_test(
            "set-training-plan",
            post_rollover_development_request,
            &database_path,
        )
        .expect("replay Development mutation after rollover");
        assert_eq!(
            post_rollover_development["development"]["revision"],
            serde_json::json!(development_after_rollover.index.revision + 1)
        );
        assert_eq!(
            post_rollover_development_replay["idempotentReplay"],
            serde_json::json!(true)
        );
        assert_eq!(
            post_rollover_development_replay["development"]["digest"],
            post_rollover_development["development"]["digest"]
        );
        let post_rollover_development_reloaded = SaveStore::open(&database_path)
            .expect("relaunch post-rollover Development")
            .load_development_authority_bundle()
            .expect("reload post-rollover Development")
            .expect("post-rollover Development");
        assert_eq!(
            serde_json::json!(
                post_rollover_development_reloaded
                    .index
                    .authoritative_digest
            ),
            post_rollover_development["development"]["digest"]
        );

        let mut careers_mutation_store =
            SaveStore::open(&database_path).expect("open year-two Careers mutation");
        let careers_index = careers_mutation_store
            .load_careers_index()
            .expect("load year-two Careers index")
            .expect("year-two Careers index");
        let careers_player = careers_mutation_store
            .load_careers_player(returning_freshman_id.as_str())
            .expect("load year-two Careers player")
            .expect("year-two Careers player");
        let careers_checkpoint = careers_mutation_store
            .load_orchestration_checkpoint()
            .expect("load checkpoint before year-two Careers mutation")
            .expect("checkpoint before year-two Careers mutation");
        let careers_request_id = "year-two-careers-post-rollover-command";
        let careers_request_hash = blake3::hash(careers_request_id.as_bytes())
            .to_hex()
            .to_string();
        let careers_action = CareersAction::UpdateMockDraft {
            action_id: careers_request_id.to_owned(),
            player_id: returning_freshman_id.to_string(),
            evaluation_id: "year-two-careers-evaluation".to_owned(),
            inputs: production_draft_inputs(aged_returner, 600),
        };
        let careers_mutation = careers_mutation_store
            .mutate_careers_mock_draft_with_orchestration(
                careers_request_id,
                &careers_request_hash,
                careers_index.revision,
                &careers_index.authoritative_digest,
                careers_player.player_revision,
                &careers_player.player_digest,
                &careers_checkpoint.checkpoint_digest,
                year_two_save.world.calendar.day_of_season,
                careers_action.clone(),
                false,
                |careers, previous| {
                    let previous_boundary: PersistedSeasonBoundary =
                        serde_json::from_str(&previous.payload_json)
                            .map_err(|error| error.to_string())?;
                    let next = advance_persisted_careers_boundary(&previous_boundary, careers)
                        .map_err(|error| error.to_string())?;
                    orchestration_record(careers_request_id, &next)
                        .map_err(|error| format!("{error:?}"))
                },
            )
            .expect("mutate Careers after rollover");
        let careers_replay = careers_mutation_store
            .mutate_careers_mock_draft_with_orchestration(
                careers_request_id,
                &careers_request_hash,
                careers_index.revision,
                &careers_index.authoritative_digest,
                careers_player.player_revision,
                &careers_player.player_digest,
                &careers_checkpoint.checkpoint_digest,
                year_two_save.world.calendar.day_of_season,
                careers_action,
                false,
                |_, _| Err("idempotent Careers replay rebuilt its checkpoint".to_owned()),
            )
            .expect("replay Careers mutation after rollover");
        assert_eq!(careers_mutation.index.revision, careers_index.revision + 1);
        assert!(!careers_mutation.idempotent_replay);
        assert!(careers_replay.idempotent_replay);
        assert_eq!(
            careers_replay.index.authoritative_digest,
            careers_mutation.index.authoritative_digest
        );
        drop(careers_mutation_store);
        let careers_after_mutation = SaveStore::open(&database_path)
            .expect("relaunch post-rollover Careers")
            .load_careers_state()
            .expect("reload post-rollover Careers")
            .expect("post-rollover Careers");
        assert_eq!(careers_after_mutation.completed_season_archives.len(), 1);
        assert!(
            careers_after_mutation.players[returning_freshman_id.as_str()]
                .mock_draft
                .is_some()
        );

        let postseason_history = execute(
            command(&format!(
                r#"{{
                  "kind":"load-postseason-history",
                  "contractVersion":1,
                  "request":{{
                    "contractVersion":1,
                    "requestId":"year-two-history",
                    "seasonId":"{archived_season_id}"
                  }}
                }}"#
            )),
            &database_path,
        )
        .expect("load public postseason history");
        assert_eq!(
            postseason_history["tournament"]["currentSeason"]["seasonYear"],
            2027
        );
        assert_eq!(
            postseason_history["tournament"]["bracket"]["seasonId"],
            archived_season_id
        );
        assert_eq!(
            postseason_history["tournament"]["bracket"]["status"],
            "complete"
        );
        let expected_round_ids = BTreeSet::from([
            "first-four",
            "round-of-64",
            "round-of-32",
            "sweet-16",
            "elite-eight",
            "final-four",
            "championship",
        ]);
        let public_round_ids = postseason_history["tournament"]["bracket"]["rounds"]
            .as_array()
            .expect("public bracket rounds")
            .iter()
            .map(|round| round["id"].as_str().expect("round ID"))
            .collect::<BTreeSet<_>>();
        assert_eq!(public_round_ids, expected_round_ids);
        assert!(
            postseason_history["tournament"]["bracket"]["games"]
                .as_array()
                .expect("public bracket games")
                .iter()
                .all(|game| game["roundId"]
                    .as_str()
                    .is_some_and(|round_id| expected_round_ids.contains(round_id)))
        );
        assert_eq!(
            postseason_history["selectedSeason"]["championProgramId"],
            national_champion_id
        );
        assert!(
            postseason_history["selectedSeason"]["awards"]
                .as_array()
                .is_some_and(|awards| {
                    !awards.is_empty()
                        && awards.iter().all(|award| {
                            award["winner"]["entityType"].is_string()
                                && award["winner"]["entityId"].is_string()
                                && award["voteScore"].is_number()
                        })
                }),
            "archived awards must be published with typed winner identities"
        );
        assert!(
            postseason_history["selectedSeason"]["records"]
                .as_array()
                .is_some_and(|records| {
                    !records.is_empty()
                        && records.iter().all(|record| {
                            record["holder"]["entityType"].is_string()
                                && record["holder"]["entityId"].is_string()
                                && record["value"].is_number()
                        })
                }),
            "archived record entries must be published with typed holder identities"
        );
        assert!(
            postseason_history["tournament"]["selectionSnapshot"]["entries"]
                .as_array()
                .is_some_and(|entries| !entries.is_empty())
        );
        assert!(
            postseason_history["tournament"]["bracket"]["games"]
                .as_array()
                .is_some_and(|games| {
                    !games.is_empty()
                        && games.iter().all(|game| {
                            game["status"] == "final"
                                && game["homeScore"].is_number()
                                && game["awayScore"].is_number()
                        })
                })
        );
        let current_history = execute(
            command(
                r#"{
                  "kind":"load-postseason-history",
                  "contractVersion":1,
                  "request":{
                    "contractVersion":1,
                    "requestId":"year-two-current-history"
                  }
                }"#,
            ),
            &database_path,
        )
        .expect("load current postseason history");
        assert_eq!(
            current_history["tournament"]["currentSeason"]["seasonYear"],
            2027
        );
        assert_eq!(current_history["selectedSeason"]["seasonYear"], 2026);
        assert_eq!(
            current_history["tournament"]["bracket"]["seasonId"],
            archived_season_id
        );
        let public_payload =
            serde_json::to_string(&postseason_history).expect("encode public history result");
        for private_field in [
            "authoritativeDigest",
            "archiveDigest",
            "historyDigest",
            "sourceFactId",
        ] {
            assert!(
                !public_payload.contains(private_field),
                "public history leaked {private_field}"
            );
        }

        let summary = execute(
            command(
                r#"{
                  "kind":"load-dynasty-summary",
                  "contractVersion":1,
                  "request":{"contractVersion":1,"requestId":"year-two-reload"}
                }"#,
            ),
            &database_path,
        )
        .expect("load year-two dynasty summary");
        assert_eq!(summary["summary"]["seasonYear"], 2027);
        assert_eq!(
            summary["summary"]["control"]["programId"],
            program_id.as_str()
        );
    }

    #[test]
    fn orchestration_checkpoint_is_atomic_reopenable_and_tamper_evident() {
        let directory = tempdir().expect("temp directory");
        let database_path = directory.path().join("orchestration.sqlite");
        execute(
            command(
                r#"{
                  "kind":"create-dynasty",
                  "contractVersion":1,
                  "request":{
                    "contractVersion":1,
                    "requestId":"orchestration-create",
                    "mode":"program",
                    "seed":"314159",
                    "rules":{"preset":"coastline-v1","startSeason":2026}
                  }
                }"#,
            ),
            &database_path,
        )
        .expect("create dynasty");
        let initialized = execute(
            command(
                r#"{
                  "kind":"initialize-orchestration",
                  "contractVersion":1,
                  "request":{"contractVersion":1,"requestId":"orchestration-init"}
                }"#,
            ),
            &database_path,
        )
        .expect("initialize orchestration");
        let initial_boundary = initialized["boundary"].clone();
        let initial_digest = initial_boundary["checkpointDigest"]
            .as_str()
            .expect("checkpoint digest")
            .to_owned();
        assert_eq!(initial_boundary["sequence"], 0);
        assert_eq!(
            initial_boundary["blockers"]
                .as_array()
                .expect("blockers")
                .len(),
            8
        );

        let before_cancel = authoritative_rows(&database_path);
        let cancelled = execute(
            command(&format!(
                r#"{{
                  "kind":"advance-orchestration-window",
                  "contractVersion":1,
                  "request":{{
                    "contractVersion":1,
                    "requestId":"orchestration-cancel",
                    "expectedCheckpointDigest":"{initial_digest}",
                    "days":7,
                    "checkpointAction":"cancel"
                  }}
                }}"#
            )),
            &database_path,
        )
        .expect("cancel orchestration");
        assert_eq!(cancelled["status"], "cancelled");
        assert_eq!(cancelled["boundary"], initial_boundary);
        assert_eq!(authoritative_rows(&database_path), before_cancel);

        {
            let mut store = SaveStore::open(&database_path).expect("open for injected failure");
            let error = store
                .advance_season_days_with_orchestration(7, &initial_digest, false, |_, _, _| {
                    Err("injected-before-persist".to_owned())
                })
                .expect_err("injected checkpoint build must fail");
            assert!(matches!(
                error,
                PersistenceError::InvalidOrchestrationBoundary(_)
            ));
        }
        assert_eq!(authoritative_rows(&database_path), before_cancel);

        let advanced = execute(
            command(&format!(
                r#"{{
                  "kind":"advance-orchestration-window",
                  "contractVersion":1,
                  "request":{{
                    "contractVersion":1,
                    "requestId":"orchestration-advance",
                    "expectedCheckpointDigest":"{initial_digest}",
                    "days":7,
                    "checkpointAction":"continue"
                  }}
                }}"#
            )),
            &database_path,
        )
        .expect("advance orchestration");
        assert_eq!(advanced["status"], "applied");
        assert_eq!(advanced["fromDay"], 0);
        assert_eq!(advanced["toDay"], 7);
        assert_eq!(advanced["boundary"]["sequence"], 1);
        assert_eq!(
            advanced["boundary"]["previousCheckpointDigest"],
            initial_digest
        );
        drop(Connection::open(&database_path).expect("force SQLite reopen"));
        let reopened = execute(
            command(
                r#"{
                  "kind":"load-orchestration",
                  "contractVersion":1,
                  "request":{"contractVersion":1,"requestId":"orchestration-reopen"}
                }"#,
            ),
            &database_path,
        )
        .expect("reopen orchestration");
        assert_eq!(reopened["boundary"], advanced["boundary"]);

        let connection = Connection::open(&database_path).expect("tamper database");
        connection
            .execute(
                "UPDATE orchestration_state
                 SET payload_json = replace(payload_json, '\"day\":7', '\"day\":8')
                 WHERE singleton = 1",
                [],
            )
            .expect("tamper orchestration payload");
        drop(connection);
        let tampered = execute(
            command(
                r#"{
                  "kind":"load-orchestration",
                  "contractVersion":1,
                  "request":{"contractVersion":1,"requestId":"orchestration-tampered"}
                }"#,
            ),
            &database_path,
        );
        assert!(matches!(tampered, Err(DynastyError::Validation)));
    }

    #[test]
    fn orchestration_same_seed_and_future_schema_are_deterministic_and_rejected() {
        let directory = tempdir().expect("temp directory");
        let mut boundaries = Vec::new();
        for (name, suffix) in [("left.sqlite", "left"), ("right.sqlite", "right")] {
            let path = directory.path().join(name);
            execute(
                command(&format!(
                    r#"{{
                      "kind":"create-dynasty",
                      "contractVersion":1,
                      "request":{{
                        "contractVersion":1,
                        "requestId":"create-{suffix}",
                        "mode":"program",
                        "seed":"271828",
                        "rules":{{"preset":"coastline-v1","startSeason":2026}}
                      }}
                    }}"#
                )),
                &path,
            )
            .expect("create deterministic dynasty");
            let initialized = execute(
                command(&format!(
                    r#"{{
                      "kind":"initialize-orchestration",
                      "contractVersion":1,
                      "request":{{"contractVersion":1,"requestId":"init-{suffix}"}}
                    }}"#
                )),
                &path,
            )
            .expect("initialize deterministic boundary");
            boundaries.push(initialized["boundary"].clone());
        }
        assert_eq!(boundaries[0], boundaries[1]);

        let future_path = directory.path().join("future.sqlite");
        let connection = Connection::open(&future_path).expect("create future database");
        connection
            .pragma_update(None, "user_version", sim_world::SAVE_SCHEMA_VERSION + 1)
            .expect("set future schema");
        drop(connection);
        let error = execute(
            command(
                r#"{
                  "kind":"load-orchestration",
                  "contractVersion":1,
                  "request":{"contractVersion":1,"requestId":"future-load"}
                }"#,
            ),
            &future_path,
        )
        .expect_err("future schema must fail");
        assert_eq!(error.code(), "future-schema");
    }

    fn authoritative_rows(path: &std::path::Path) -> Vec<Vec<u8>> {
        let connection = Connection::open(path).expect("open authoritative rows");
        [
            "SELECT payload_json FROM world_state WHERE singleton = 1",
            "SELECT payload_json FROM season_state WHERE singleton = 1",
            "SELECT payload_json FROM orchestration_state WHERE singleton = 1",
        ]
        .into_iter()
        .map(|query| {
            connection
                .query_row(query, [], |row| row.get::<_, String>(0))
                .expect("authoritative row")
                .into_bytes()
        })
        .collect()
    }
}
