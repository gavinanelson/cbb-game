mod outlook;

use std::cmp::Reverse;
use std::path::Path;

use crate::Result as BoundaryResult;
#[cfg(not(target_os = "android"))]
use napi::{Env, Task, bindgen_prelude::AsyncTask};
#[cfg(not(target_os = "android"))]
use napi_derive::napi;
use serde::{Deserialize, Serialize};
use sim_economy::{
    AgreementStatus, AgreementTerms, BudgetPurpose, BuyoutClause, CoachChangeClause, EconomyAction,
    EconomyState, PlayerCompensationAgreement,
};
use sim_models::{ProgramId, SeasonPhase, WorldSnapshot};
use sim_orchestrator::{
    DomainKind, PersistedSeasonBoundary, attach_persisted_economy_boundary,
    attach_persisted_programs_boundary, create_persisted_season_boundary,
    create_persisted_season_boundary_with_recruiting,
    create_persisted_season_boundary_with_recruiting_and_economy, persisted_season_boundary_digest,
    recruiting_state_reference, validate_persisted_season_boundary,
    validate_persisted_season_boundary_with_programs,
    validate_persisted_season_boundary_with_recruiting,
    validate_persisted_season_boundary_with_recruiting_and_programs,
    validate_persisted_season_boundary_with_recruiting_economy_and_programs,
};
use sim_recruiting::{
    BoardPriority, BuyoutTerm, CommitmentLevel, CommitmentState, CompensationOfferTerms,
    ExpectedRole, InterestDimension, ProspectRecruitment, RecruitingAction, RecruitingOffer,
    RecruitingPool, RecruitingState, ScoutingEvidence,
    initialize_production_recruiting_with_basketball, roster_grade,
};
use sim_storage::DatabaseLease;
use sim_world::{
    OrchestrationCheckpointRecord, PersistenceError, RecruitingPersistenceResult, SaveStore,
};

use crate::{boundary_error, validate_database_path, validate_json_size};

const CONTRACT_VERSION: u16 = 1;
const ECONOMY_BLOCKER_CODE: &str = "economy-ledger-required";
const ECONOMY_BLOCKER_MESSAGE: &str =
    "Offers and NIL terms remain locked until sim-economy ledger authority is integrated.";
const ECONOMY_UNINITIALIZED_BOUNDARY: &str =
    "Economy persistence and mutation are not initialized for this save";

#[cfg(not(target_os = "android"))]
#[napi(js_name = "executeRecruitingCommand")]
pub fn execute_recruiting_command(
    input_json: String,
    database_path: String,
) -> AsyncTask<ExecuteRecruitingTask> {
    AsyncTask::new(ExecuteRecruitingTask {
        input_json,
        database_path,
    })
}

#[cfg(not(target_os = "android"))]
pub struct ExecuteRecruitingTask {
    input_json: String,
    database_path: String,
}

#[cfg(not(target_os = "android"))]
impl Task for ExecuteRecruitingTask {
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
    let command = serde_json::from_str::<RecruitingCommand>(input_json)
        .map_err(|error| boundary_error("Invalid recruiting command", error))?;
    let _lease = DatabaseLease::acquire_authorized(Path::new(database_path))
        .map_err(|error| boundary_error("Could not lease save database", error))?;
    let response = match execute(command, Path::new(database_path)) {
        Ok(result) => NativeOutcome::success(result),
        Err(error) => NativeOutcome::failure(error.code()),
    };
    let output = serde_json::to_string(&response)
        .map_err(|error| boundary_error("Could not encode recruiting result", error))?;
    validate_json_size(&output)?;
    Ok(output)
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
enum RecruitingCommand {
    InitializeRecruiting {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: InitializeRequest,
    },
    LoadRecruitingBoard {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: LoadBoardRequest,
    },
    AddToBoard {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: ProspectMutationRequest,
    },
    RemoveFromBoard {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: ProspectMutationRequest,
    },
    SetBoardPriority {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: PriorityRequest,
    },
    AllocateAttention {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: AttentionRequest,
    },
    ScoutProspect {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: ProspectMutationRequest,
    },
    ScheduleVisit {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: ScheduleVisitRequest,
    },
    CompleteVisit {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: CompleteVisitRequest,
    },
    AdvanceRecruitingWeek {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: AdvanceWeekRequest,
    },
    RequestOffer {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: OfferRequest,
    },
    CommitProspect {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: CommitProspectRequest,
    },
    SignProspect {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: ProspectMutationRequest,
    },
    EnrollProspect {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: EnrollProspectRequest,
    },
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
enum CheckpointAction {
    Continue,
    Cancel,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct InitializeRequest {
    contract_version: u16,
    request_id: String,
    program_id: String,
    expected_checkpoint_digest: Option<String>,
    checkpoint_action: CheckpointAction,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct LoadBoardRequest {
    contract_version: u16,
    request_id: String,
    #[serde(default)]
    cursor: Option<String>,
    #[serde(default = "default_page_limit")]
    limit: u16,
    #[serde(default)]
    query: BoardQuery,
    #[serde(default)]
    include_outlook: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
enum RaceFilter {
    Recommended,
    Open,
    Leading,
    Untargeted,
    WorkedOn,
    SpentThisWeek,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Affordable {
    Minimum,
    Market,
}

#[derive(Default, Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BoardQuery {
    search: Option<String>,
    position: Option<String>,
    pool: Option<RecruitingPool>,
    min_stars: Option<u8>,
    race: Option<RaceFilter>,
    affordable: Option<Affordable>,
    max_market_cents: Option<u64>,
    desk: Option<String>,
    sort: Option<String>,
    #[serde(default)]
    reverse: bool,
    focus: Option<String>,
}

const fn default_page_limit() -> u16 {
    20
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct MutationBase {
    contract_version: u16,
    request_id: String,
    expected_revision: u64,
    expected_digest: String,
    expected_checkpoint_digest: String,
    checkpoint_action: CheckpointAction,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AdvanceWeekRequest {
    #[serde(flatten)]
    base: MutationBase,
    expected_economy_revision: u64,
    expected_economy_digest: String,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProspectMutationRequest {
    #[serde(flatten)]
    base: MutationBase,
    player_id: String,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CommitProspectRequest {
    #[serde(flatten)]
    base: MutationBase,
    player_id: String,
    level: CommitmentLevel,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EnrollProspectRequest {
    #[serde(flatten)]
    base: MutationBase,
    player_id: String,
    season: u16,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct OfferRequest {
    #[serde(flatten)]
    base: MutationBase,
    player_id: String,
    #[serde(default)]
    offer: Option<OfferTermsInput>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    withdraw: Option<bool>,
    #[serde(default)]
    expected_economy_revision: Option<u64>,
    #[serde(default)]
    expected_economy_digest: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct OfferTermsInput {
    agreement_id: String,
    institutional_annual: Vec<i64>,
    collective_annual: Vec<i64>,
    estimated_independent_endorsement: u64,
    expected_role: ExpectedRole,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    court_role: Option<sim_recruiting::CourtRole>,
    playing_time_low: u16,
    playing_time_high: u16,
    purpose: BudgetPurpose,
    guaranteed: bool,
    buyout: OfferBuyoutInput,
    coach_change_clause: OfferCoachChangeInput,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
enum OfferBuyoutInput {
    None,
    RemainingPercent {
        #[serde(rename = "basisPoints")]
        basis_points: u16,
    },
    Fixed {
        amount: i64,
    },
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
enum OfferCoachChangeInput {
    None,
    EliminateIfNamedCoachLeaves {
        #[serde(rename = "coachId")]
        coach_id: String,
    },
    SetPercentIfNamedCoachLeaves {
        #[serde(rename = "coachId")]
        coach_id: String,
        #[serde(rename = "basisPoints")]
        basis_points: u16,
    },
}

impl OfferBuyoutInput {
    fn economy_clause(&self) -> BuyoutClause {
        match self {
            Self::None => BuyoutClause::None,
            Self::RemainingPercent { basis_points } => BuyoutClause::RemainingPercent {
                basis_points: *basis_points,
            },
            Self::Fixed { amount } => BuyoutClause::Fixed { amount: *amount },
        }
    }

    fn recruiting_term(&self) -> Result<BuyoutTerm, RecruitingBoundaryError> {
        match self {
            Self::None => Ok(BuyoutTerm::None),
            Self::RemainingPercent { basis_points } if *basis_points <= 10_000 => {
                Ok(BuyoutTerm::RemainingPercent(*basis_points / 100))
            }
            Self::RemainingPercent { .. } => Err(RecruitingBoundaryError::Validation),
            Self::Fixed { amount } => u64::try_from(*amount)
                .map(BuyoutTerm::Fixed)
                .map_err(|_| RecruitingBoundaryError::Validation),
        }
    }
}

impl OfferCoachChangeInput {
    fn economy_clause(&self) -> CoachChangeClause {
        match self {
            Self::None => CoachChangeClause::None,
            Self::EliminateIfNamedCoachLeaves { coach_id } => {
                CoachChangeClause::EliminateIfNamedCoachLeaves {
                    coach_id: coach_id.clone(),
                }
            }
            Self::SetPercentIfNamedCoachLeaves {
                coach_id,
                basis_points,
            } => CoachChangeClause::SetPercentIfNamedCoachLeaves {
                coach_id: coach_id.clone(),
                basis_points: *basis_points,
            },
        }
    }
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PriorityRequest {
    #[serde(flatten)]
    base: MutationBase,
    player_id: String,
    priority: BoardPriority,
    #[serde(skip_serializing_if = "Option::is_none")]
    replacement: Option<Replacement>,
}

// No replacement field keeps the existing assignment. An empty object clears it.
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Replacement {
    player_id: Option<String>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AttentionRequest {
    #[serde(flatten)]
    base: MutationBase,
    player_id: String,
    points: u16,
    #[serde(skip_serializing_if = "Option::is_none")]
    pitch: Option<PitchRequest>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PitchRequest {
    coach: sim_recruiting::PitchCoach,
    theme: InterestDimension,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ScheduleVisitRequest {
    #[serde(flatten)]
    base: MutationBase,
    player_id: String,
    visit_id: String,
    scheduled_week: u16,
    themes: Vec<InterestDimension>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CompleteVisitRequest {
    #[serde(flatten)]
    base: MutationBase,
    player_id: String,
    visit_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    cancel: Option<bool>,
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
enum RecruitingBoundaryError {
    NotFound,
    Conflict,
    Validation,
    FutureSchema,
    Native,
}

impl RecruitingBoundaryError {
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

impl From<PersistenceError> for RecruitingBoundaryError {
    fn from(error: PersistenceError) -> Self {
        match error {
            PersistenceError::WorldNotFound
            | PersistenceError::SeasonNotFound
            | PersistenceError::OrchestrationNotFound
            | PersistenceError::RecruitingNotFound => Self::NotFound,
            PersistenceError::FutureSchema(_) => Self::FutureSchema,
            PersistenceError::RecruitingRevisionConflict
            | PersistenceError::EconomyRevisionConflict
            | PersistenceError::RecruitingRequestConflict
            | PersistenceError::EconomyRequestConflict
            | PersistenceError::OrchestrationRevisionConflict
            | PersistenceError::RecruitingAlreadyExists => Self::Conflict,
            PersistenceError::InvalidRecruitingState(_)
            | PersistenceError::InvalidEconomyState(_)
            | PersistenceError::InvalidOrchestrationBoundary(_)
            | PersistenceError::RecruitingCancelled
            | PersistenceError::RecruitingEconomyCancelled => Self::Validation,
            _ => Self::Native,
        }
    }
}

impl From<serde_json::Error> for RecruitingBoundaryError {
    fn from(_: serde_json::Error) -> Self {
        Self::Validation
    }
}

fn execute(
    command: RecruitingCommand,
    database_path: &Path,
) -> Result<serde_json::Value, RecruitingBoundaryError> {
    match command {
        RecruitingCommand::InitializeRecruiting {
            contract_version,
            request,
        } => initialize(contract_version, request, database_path),
        RecruitingCommand::LoadRecruitingBoard {
            contract_version,
            request,
        } => {
            validate_request(
                contract_version,
                request.contract_version,
                &request.request_id,
            )?;
            let mut store = SaveStore::open(database_path)?;
            store.repair_stale_management_source_bindings()?;
            let state = store
                .load_recruiting_state()?
                .ok_or(RecruitingBoundaryError::NotFound)?;
            let economy = store.load_economy_state()?;
            let checkpoint = match economy.as_ref() {
                Some(economy) => {
                    load_recruiting_economy_boundary_or_repair(&mut store, &state, economy)?.1
                }
                None => load_recruiting_boundary(&store, &state)?.1,
            };
            let world = store
                .load_world_snapshot()?
                .ok_or(RecruitingBoundaryError::NotFound)?;
            let mut board = build_board_page(
                &state,
                &world,
                &checkpoint,
                economy.as_ref(),
                request.cursor.as_deref(),
                request.limit,
                &request.query,
            )?;
            if request.include_outlook {
                let context = state
                    .production_context
                    .as_ref()
                    .ok_or(RecruitingBoundaryError::Validation)?;
                board.outlook = Some(outlook::load(&store, &context.user_program_id)?);
            }
            encode(&RecruitingCommandResult {
                contract_version: CONTRACT_VERSION,
                request_id: request.request_id,
                status: CommandStatus::Loaded,
                idempotent_replay: false,
                board: Some(board),
                blocker: economy.is_none().then(economy_blocker).flatten(),
            })
        }
        RecruitingCommand::AddToBoard {
            contract_version,
            request,
        } => mutate_prospect(
            contract_version,
            request,
            database_path,
            "add-to-board",
            |program_id, player_id| RecruitingAction::AddToBoard {
                program_id,
                prospect_id: player_id,
                priority: BoardPriority::Watch,
            },
        ),
        RecruitingCommand::RemoveFromBoard {
            contract_version,
            request,
        } => mutate_prospect(
            contract_version,
            request,
            database_path,
            "remove-from-board",
            |program_id, player_id| RecruitingAction::RemoveFromBoard {
                program_id,
                prospect_id: player_id,
            },
        ),
        RecruitingCommand::ScoutProspect {
            contract_version,
            request,
        } => mutate_prospect(
            contract_version,
            request,
            database_path,
            "scout-prospect",
            |program_id, player_id| RecruitingAction::Scout {
                program_id,
                prospect_id: player_id,
                evaluator_skill: 82,
                sample_quality: 78,
                competition_translation: 74,
                access: 76,
                evidence: vec![
                    ScoutingEvidence::Film,
                    ScoutingEvidence::Live,
                    ScoutingEvidence::Data,
                ],
            },
        ),
        RecruitingCommand::SetBoardPriority {
            contract_version,
            request,
        } => {
            let player_id = request.player_id.clone();
            let priority = request.priority;
            let request_hash = request_hash(&request)?;
            let replacement = request.replacement;
            // Validate against the roster for the save's controlled program while
            // holding the command lease. A plan never moves a player or reserves a spot.
            let roster = if replacement.as_ref().is_some_and(|r| r.player_id.is_some()) {
                Some(
                    SaveStore::open(database_path)?
                        .load_basketball_snapshot()?
                        .ok_or(RecruitingBoundaryError::NotFound)?
                        .rosters,
                )
            } else {
                None
            };
            mutate(
                contract_version,
                request.base,
                request_hash,
                database_path,
                "set-board-priority",
                0,
                move |state, program_id| {
                    if let Some(replacement) = replacement {
                        if let Some(id) = &replacement.player_id
                            && !roster.iter().flatten().any(|r| {
                                r.program_id.as_str() == program_id
                                    && r.player_ids.iter().any(|p| p.as_str() == id)
                            })
                        {
                            return Err(
                                "Replacement must refer to a current roster player".to_owned()
                            );
                        }
                        let entry = state
                            .boards
                            .get_mut(program_id)
                            .and_then(|b| b.entries.get_mut(&player_id))
                            .filter(|e| e.active)
                            .ok_or_else(|| "Assignment requires an active target".to_owned())?;
                        entry.replacement_for = replacement.player_id;
                    }
                    state
                        .apply_action(RecruitingAction::SetBoardPriority {
                            program_id: program_id.to_owned(),
                            prospect_id: player_id,
                            priority,
                        })
                        .map(|_| ())
                        .map_err(|error| error.to_string())
                },
            )
        }
        RecruitingCommand::AllocateAttention {
            contract_version,
            request,
        } => {
            if request.points == 0 || request.points > 100 {
                return Err(RecruitingBoundaryError::Validation);
            }
            let player_id = request.player_id.clone();
            let points = request.points;
            let request_hash = request_hash(&request)?;
            mutate(
                contract_version,
                request.base,
                request_hash,
                database_path,
                "allocate-attention",
                0,
                move |state, program_id| {
                    state
                        .apply_action(match request.pitch {
                            Some(pitch) => RecruitingAction::Pitch {
                                program_id: program_id.to_owned(),
                                prospect_id: player_id,
                                points,
                                coach: pitch.coach,
                                theme: pitch.theme,
                            },
                            None => RecruitingAction::AllocateAttention {
                                program_id: program_id.to_owned(),
                                prospect_id: player_id,
                                points,
                            },
                        })
                        .map(|_| ())
                        .map_err(|error| error.to_string())
                },
            )
        }
        RecruitingCommand::ScheduleVisit {
            contract_version,
            request,
        } => {
            let player_id = request.player_id.clone();
            let visit_id = request.visit_id.clone();
            let scheduled_week = request.scheduled_week;
            let themes = request.themes.clone();
            let request_hash = request_hash(&request)?;
            mutate(
                contract_version,
                request.base,
                request_hash,
                database_path,
                "schedule-visit",
                0,
                move |state, program_id| {
                    state
                        .apply_action(RecruitingAction::ScheduleVisit {
                            program_id: program_id.to_owned(),
                            prospect_id: player_id,
                            visit_id,
                            scheduled_week,
                            themes,
                        })
                        .map(|_| ())
                        .map_err(|error| error.to_string())
                },
            )
        }
        RecruitingCommand::CompleteVisit {
            contract_version,
            request,
        } => {
            let player_id = request.player_id.clone();
            let visit_id = request.visit_id.clone();
            let request_hash = request_hash(&request)?;
            mutate(
                contract_version,
                request.base,
                request_hash,
                database_path,
                "complete-visit",
                0,
                move |state, program_id| {
                    state
                        .apply_action(if request.cancel == Some(true) {
                            RecruitingAction::CancelVisit {
                                program_id: program_id.to_owned(),
                                prospect_id: player_id,
                                visit_id,
                            }
                        } else {
                            RecruitingAction::CompleteScheduledVisit {
                                program_id: program_id.to_owned(),
                                prospect_id: player_id,
                                visit_id,
                                presentation_quality: 84,
                                coach_involvement: 88,
                            }
                        })
                        .map(|_| ())
                        .map_err(|error| error.to_string())
                },
            )
        }
        RecruitingCommand::AdvanceRecruitingWeek {
            contract_version,
            request,
        } => advance_week(contract_version, request, database_path),
        RecruitingCommand::RequestOffer {
            contract_version,
            request,
        } => mutate_offer(contract_version, request, database_path, false),
        RecruitingCommand::CommitProspect {
            contract_version,
            request,
        } => {
            let player_id = request.player_id.clone();
            let level = request.level;
            let request_hash = request_hash(&request)?;
            mutate(
                contract_version,
                request.base,
                request_hash,
                database_path,
                "commit-prospect",
                0,
                move |state, program_id| {
                    state
                        .apply_action(RecruitingAction::Commit {
                            prospect_id: player_id,
                            program_id: program_id.to_owned(),
                            level,
                        })
                        .map(|_| ())
                        .map_err(|error| error.to_string())
                },
            )
        }
        RecruitingCommand::SignProspect {
            contract_version,
            request,
        } => mutate_offer(
            contract_version,
            OfferRequest {
                base: request.base,
                player_id: request.player_id,
                offer: None,
                withdraw: None,
                expected_economy_revision: None,
                expected_economy_digest: None,
            },
            database_path,
            true,
        ),
        RecruitingCommand::EnrollProspect {
            contract_version,
            request,
        } => {
            let player_id = request.player_id.clone();
            let season = request.season;
            let request_hash = request_hash(&request)?;
            mutate(
                contract_version,
                request.base,
                request_hash,
                database_path,
                "enroll-prospect",
                0,
                move |state, _program_id| {
                    state
                        .apply_action(RecruitingAction::Enroll {
                            prospect_id: player_id,
                            season,
                        })
                        .map(|_| ())
                        .map_err(|error| error.to_string())
                },
            )
        }
    }
}

fn initialize(
    contract_version: u16,
    request: InitializeRequest,
    database_path: &Path,
) -> Result<serde_json::Value, RecruitingBoundaryError> {
    validate_request(
        contract_version,
        request.contract_version,
        &request.request_id,
    )?;
    let program_id = ProgramId::new(request.program_id.clone())
        .map_err(|_| RecruitingBoundaryError::Validation)?;
    if request
        .expected_checkpoint_digest
        .as_deref()
        .is_some_and(|digest| !valid_digest(digest))
    {
        return Err(RecruitingBoundaryError::Validation);
    }
    let mut store = SaveStore::open(database_path)?;
    let world = store
        .load_world_snapshot()?
        .ok_or(RecruitingBoundaryError::NotFound)?;
    let season = store
        .load_season_snapshot()?
        .ok_or(RecruitingBoundaryError::NotFound)?;
    let basketball = store.load_authoritative_save_snapshot()?.basketball;
    if !world
        .universe
        .programs
        .iter()
        .any(|program| program.id == program_id)
    {
        return Err(RecruitingBoundaryError::NotFound);
    }
    let (_, previous) = ensure_orchestration(&mut store, &world, &season, &request.request_id)?;
    if request
        .expected_checkpoint_digest
        .as_deref()
        .is_some_and(|digest| digest != previous.checkpoint_digest)
    {
        return Err(RecruitingBoundaryError::Conflict);
    }
    let state =
        initialize_production_recruiting_with_basketball(&world, &season, &basketball, &program_id)
            .map_err(|_| RecruitingBoundaryError::Validation)?;
    let request_hash = request_hash(&request)?;
    let request_id = request.request_id.clone();
    let cancelled = matches!(request.checkpoint_action, CheckpointAction::Cancel);
    let programs = store.load_programs_index()?;
    let careers = store.load_careers_index()?;
    let development = store
        .load_development_authority_bundle()?
        .map(|bundle| bundle.index);
    let existing_economy = store.load_economy_state()?;
    let persisted = store.initialize_recruiting_with_orchestration(
        &request.request_id,
        &request_hash,
        &previous.checkpoint_digest,
        state,
        cancelled,
        |world, season, recruiting, previous| {
            let mut boundary = create_persisted_season_boundary_with_recruiting(
                world,
                season,
                recruiting,
                previous.sequence.saturating_add(1),
                Some(previous.checkpoint_digest.clone()),
            )
            .map_err(|error| error.to_string())?;
            if let Some(economy) = &existing_economy {
                attach_persisted_economy_boundary(&mut boundary, economy)
                    .map_err(|error| error.to_string())?;
            }
            if let Some(careers) = &careers {
                sim_orchestrator::refresh_persisted_careers_boundary(&mut boundary, careers)
                    .map_err(|error| error.to_string())?;
            }
            if let Some(development) = &development {
                sim_orchestrator::attach_persisted_development_boundary(&mut boundary, development)
                    .map_err(|error| error.to_string())?;
            }
            if let Some(programs) = &programs {
                attach_persisted_programs_boundary(&mut boundary, programs)
                    .map_err(|error| error.to_string())?;
            }
            orchestration_record(&request_id, &boundary).map_err(|error| format!("{error:?}"))
        },
    );
    if cancelled {
        if !matches!(persisted, Err(PersistenceError::RecruitingCancelled))
            || store.load_recruiting_state()?.is_some()
        {
            return Err(RecruitingBoundaryError::Native);
        }
        return encode(&RecruitingCommandResult {
            contract_version: CONTRACT_VERSION,
            request_id: request.request_id,
            status: CommandStatus::Cancelled,
            idempotent_replay: false,
            board: None,
            blocker: economy_blocker(),
        });
    }
    let persisted = persisted?;
    encode_persisted_result(
        request.request_id,
        persisted,
        &world,
        existing_economy.as_ref(),
    )
}

fn mutate_prospect(
    contract_version: u16,
    request: ProspectMutationRequest,
    database_path: &Path,
    operation: &'static str,
    action: impl FnOnce(String, String) -> RecruitingAction,
) -> Result<serde_json::Value, RecruitingBoundaryError> {
    let player_id = request.player_id.clone();
    let request_hash = request_hash(&request)?;
    mutate(
        contract_version,
        request.base,
        request_hash,
        database_path,
        operation,
        0,
        move |state, program_id| {
            state
                .apply_action(action(program_id.to_owned(), player_id))
                .map(|_| ())
                .map_err(|error| error.to_string())
        },
    )
}

#[allow(clippy::too_many_arguments)]
fn mutate(
    contract_version: u16,
    base: MutationBase,
    request_hash: String,
    database_path: &Path,
    operation: &'static str,
    advance_days: u16,
    mutation: impl FnOnce(&mut RecruitingState, &str) -> Result<(), String>,
) -> Result<serde_json::Value, RecruitingBoundaryError> {
    validate_request(contract_version, base.contract_version, &base.request_id)?;
    if !valid_digest(&base.expected_digest) || !valid_digest(&base.expected_checkpoint_digest) {
        return Err(RecruitingBoundaryError::Validation);
    }
    let mut store = SaveStore::open(database_path)?;
    let world = store
        .load_world_snapshot()?
        .ok_or(RecruitingBoundaryError::NotFound)?;
    if matches!(
        operation,
        "allocate-attention"
            | "scout-prospect"
            | "schedule-visit"
            | "complete-visit"
            | "commit-prospect"
            | "sign-prospect"
    ) && world.calendar.phase != SeasonPhase::Offseason
    {
        return Err(RecruitingBoundaryError::Validation);
    }
    let existing = store
        .load_recruiting_state()?
        .ok_or(RecruitingBoundaryError::NotFound)?;
    let program_id = existing
        .production_context
        .as_ref()
        .ok_or(RecruitingBoundaryError::Validation)?
        .user_program_id
        .to_string();
    let economy = store.load_economy_state()?;
    let programs = store.load_programs_index()?;
    let careers = store.load_careers_index()?;
    let development = store
        .load_development_authority_bundle()?
        .map(|bundle| bundle.index);
    let cancelled = matches!(base.checkpoint_action, CheckpointAction::Cancel);
    let persisted = if economy.is_some() {
        let request_id = base.request_id.clone();
        store.mutate_recruiting_with_economy_orchestration(
            &base.request_id,
            operation,
            &request_hash,
            base.expected_revision,
            &base.expected_digest,
            &base.expected_checkpoint_digest,
            advance_days,
            cancelled,
            move |state| mutation(state, &program_id),
            |world, season, recruiting, economy, previous| {
                let mut boundary = create_persisted_season_boundary_with_recruiting_and_economy(
                    world,
                    season,
                    recruiting,
                    economy,
                    previous.sequence.saturating_add(1),
                    Some(previous.checkpoint_digest.clone()),
                )
                .map_err(|error| error.to_string())?;
                if let Some(careers) = &careers {
                    sim_orchestrator::refresh_persisted_careers_boundary(&mut boundary, careers)
                        .map_err(|error| error.to_string())?;
                }
                if let Some(development) = &development {
                    sim_orchestrator::attach_persisted_development_boundary(
                        &mut boundary,
                        development,
                    )
                    .map_err(|error| error.to_string())?;
                }
                if let Some(programs) = &programs {
                    attach_persisted_programs_boundary(&mut boundary, programs)
                        .map_err(|error| error.to_string())?;
                }
                orchestration_record(&request_id, &boundary).map_err(|error| format!("{error:?}"))
            },
        )
    } else {
        let request_id = base.request_id.clone();
        store.mutate_recruiting_with_orchestration(
            &base.request_id,
            operation,
            &request_hash,
            base.expected_revision,
            &base.expected_digest,
            &base.expected_checkpoint_digest,
            advance_days,
            cancelled,
            move |state| mutation(state, &program_id),
            |world, season, recruiting, previous| {
                let mut boundary = create_persisted_season_boundary_with_recruiting(
                    world,
                    season,
                    recruiting,
                    previous.sequence.saturating_add(1),
                    Some(previous.checkpoint_digest.clone()),
                )
                .map_err(|error| error.to_string())?;
                if let Some(careers) = &careers {
                    sim_orchestrator::refresh_persisted_careers_boundary(&mut boundary, careers)
                        .map_err(|error| error.to_string())?;
                }
                if let Some(development) = &development {
                    sim_orchestrator::attach_persisted_development_boundary(
                        &mut boundary,
                        development,
                    )
                    .map_err(|error| error.to_string())?;
                }
                if let Some(programs) = &programs {
                    attach_persisted_programs_boundary(&mut boundary, programs)
                        .map_err(|error| error.to_string())?;
                }
                orchestration_record(&request_id, &boundary).map_err(|error| format!("{error:?}"))
            },
        )
    };
    if cancelled {
        if !matches!(persisted, Err(PersistenceError::RecruitingCancelled)) {
            return Err(RecruitingBoundaryError::Native);
        }
        let state = store
            .load_recruiting_state()?
            .ok_or(RecruitingBoundaryError::NotFound)?;
        let checkpoint = match economy.as_ref() {
            Some(economy) => load_recruiting_economy_boundary(&store, &state, economy)?.1,
            None => load_recruiting_boundary(&store, &state)?.1,
        };
        let world = store
            .load_world_snapshot()?
            .ok_or(RecruitingBoundaryError::NotFound)?;
        return encode(&RecruitingCommandResult {
            contract_version: CONTRACT_VERSION,
            request_id: base.request_id,
            status: CommandStatus::Cancelled,
            idempotent_replay: false,
            board: Some(build_board(&state, &world, &checkpoint, economy.as_ref())?),
            blocker: if economy.is_none() {
                economy_blocker()
            } else {
                None
            },
        });
    }
    let persisted = persisted?;
    let world = store
        .load_world_snapshot()?
        .ok_or(RecruitingBoundaryError::NotFound)?;
    encode_persisted_result(base.request_id, persisted, &world, economy.as_ref())
}

fn advance_week(
    contract_version: u16,
    request: AdvanceWeekRequest,
    database_path: &Path,
) -> Result<serde_json::Value, RecruitingBoundaryError> {
    validate_request(
        contract_version,
        request.base.contract_version,
        &request.base.request_id,
    )?;
    if !valid_digest(&request.base.expected_digest)
        || !valid_digest(&request.base.expected_checkpoint_digest)
        || !valid_digest(&request.expected_economy_digest)
    {
        return Err(RecruitingBoundaryError::Validation);
    }
    let mut store = SaveStore::open(database_path)?;
    let before_recruiting = store
        .load_recruiting_state()?
        .ok_or(RecruitingBoundaryError::NotFound)?;
    let before_economy = store
        .load_economy_state()?
        .ok_or(RecruitingBoundaryError::NotFound)?;
    let (_, before_checkpoint) =
        load_recruiting_economy_boundary(&store, &before_recruiting, &before_economy)?;
    let request_hash = request_hash(&request)?;
    let request_id = request.base.request_id.clone();
    let cancelled = matches!(request.base.checkpoint_action, CheckpointAction::Cancel);
    let development = store
        .load_development_authority_bundle()?
        .map(|bundle| bundle.index);
    let persisted = store.advance_recruiting_week_with_economy_orchestration(
        &request.base.request_id,
        &request_hash,
        request.base.expected_revision,
        &request.base.expected_digest,
        request.expected_economy_revision,
        &request.expected_economy_digest,
        &request.base.expected_checkpoint_digest,
        cancelled,
        |world, basketball, season, recruiting, economy| {
            sim_world::execute_production_recruiting_week(
                recruiting, economy, world, basketball, season,
            )
            .map(|_| ())
            .map_err(|error| error.to_string())
        },
        |world, season, recruiting, economy, programs, careers, previous| {
            let mut boundary = create_persisted_season_boundary_with_recruiting_and_economy(
                world,
                season,
                recruiting,
                economy,
                previous.sequence.saturating_add(1),
                Some(previous.checkpoint_digest.clone()),
            )
            .map_err(|error| error.to_string())?;
            if let Some(programs) = programs {
                sim_orchestrator::refresh_persisted_programs_boundary(&mut boundary, programs)
                    .map_err(|error| error.to_string())?;
            }
            if let Some(careers) = careers {
                sim_orchestrator::refresh_persisted_careers_boundary(&mut boundary, careers)
                    .map_err(|error| error.to_string())?;
            }
            if let Some(development) = development.as_ref() {
                sim_orchestrator::attach_persisted_development_boundary(&mut boundary, development)
                    .map_err(|error| error.to_string())?;
            }
            orchestration_record(&request_id, &boundary).map_err(|error| format!("{error:?}"))
        },
    );
    if cancelled {
        if !matches!(persisted, Err(PersistenceError::RecruitingEconomyCancelled)) {
            return Err(RecruitingBoundaryError::Native);
        }
        let after_recruiting = store
            .load_recruiting_state()?
            .ok_or(RecruitingBoundaryError::NotFound)?;
        let after_economy = store
            .load_economy_state()?
            .ok_or(RecruitingBoundaryError::NotFound)?;
        let (_, after_checkpoint) =
            load_recruiting_economy_boundary(&store, &after_recruiting, &after_economy)?;
        if after_recruiting != before_recruiting
            || after_economy != before_economy
            || after_checkpoint != before_checkpoint
        {
            return Err(RecruitingBoundaryError::Native);
        }
        let world = store
            .load_world_snapshot()?
            .ok_or(RecruitingBoundaryError::NotFound)?;
        return encode(&RecruitingCommandResult {
            contract_version: CONTRACT_VERSION,
            request_id: request.base.request_id,
            status: CommandStatus::Cancelled,
            idempotent_replay: false,
            board: Some(build_board(
                &after_recruiting,
                &world,
                &after_checkpoint,
                Some(&after_economy),
            )?),
            blocker: None,
        });
    }
    let persisted = persisted?;
    let world = store
        .load_world_snapshot()?
        .ok_or(RecruitingBoundaryError::NotFound)?;
    encode(&RecruitingCommandResult {
        contract_version: CONTRACT_VERSION,
        request_id: request.base.request_id,
        status: CommandStatus::Applied,
        idempotent_replay: persisted.idempotent_replay,
        board: Some(build_board(
            &persisted.recruiting,
            &world,
            &persisted.checkpoint,
            Some(&persisted.economy),
        )?),
        blocker: None,
    })
}

fn mutate_offer(
    contract_version: u16,
    request: OfferRequest,
    database_path: &Path,
    signing: bool,
) -> Result<serde_json::Value, RecruitingBoundaryError> {
    validate_request(
        contract_version,
        request.base.contract_version,
        &request.base.request_id,
    )?;
    let mut store = SaveStore::open(database_path)?;
    let state = store
        .load_recruiting_state()?
        .ok_or(RecruitingBoundaryError::NotFound)?;
    let digest = state
        .authoritative_digest()
        .map_err(|_| RecruitingBoundaryError::Validation)?;
    let world = store
        .load_world_snapshot()?
        .ok_or(RecruitingBoundaryError::NotFound)?;
    if world.calendar.phase != SeasonPhase::Offseason {
        return Err(RecruitingBoundaryError::Validation);
    }
    let Some(economy) = store.load_economy_state()? else {
        let (_, checkpoint) = load_recruiting_boundary(&store, &state)?;
        if state.revision != request.base.expected_revision
            || digest != request.base.expected_digest
            || checkpoint.checkpoint_digest != request.base.expected_checkpoint_digest
            || !state.prospects.contains_key(&request.player_id)
        {
            return Err(RecruitingBoundaryError::Conflict);
        }
        return encode(&RecruitingCommandResult {
            contract_version: CONTRACT_VERSION,
            request_id: request.base.request_id,
            status: CommandStatus::Blocked,
            idempotent_replay: false,
            board: Some(build_board(&state, &world, &checkpoint, None)?),
            blocker: economy_blocker(),
        });
    };
    if !state.prospects.contains_key(&request.player_id) {
        return Err(RecruitingBoundaryError::Conflict);
    }
    let (expected_economy_revision, expected_economy_digest) = if signing {
        (
            economy.revision,
            economy
                .authoritative_digest()
                .map_err(|_| RecruitingBoundaryError::Validation)?,
        )
    } else {
        (
            request
                .expected_economy_revision
                .ok_or(RecruitingBoundaryError::Validation)?,
            request
                .expected_economy_digest
                .clone()
                .filter(|value| valid_digest(value))
                .ok_or(RecruitingBoundaryError::Validation)?,
        )
    };
    let context = state
        .production_context
        .as_ref()
        .ok_or(RecruitingBoundaryError::Validation)?;
    let economy_context = economy
        .production_context
        .as_ref()
        .ok_or(RecruitingBoundaryError::Validation)?;
    if context.user_program_id != economy_context.user_program_id
        || context.season_id != economy_context.season_id
    {
        return Err(RecruitingBoundaryError::Validation);
    }
    let program_id = context.user_program_id.to_string();
    let capacity = usize::from(
        context
            .projected_vacancies
            .get(&program_id)
            .copied()
            .unwrap_or(0),
    );
    let previous = load_recruiting_economy_boundary(&store, &state, &economy)?.1;
    let request_hash = request_hash(&request)?;
    let request_id = request.base.request_id.clone();
    let player_id = request.player_id.clone();
    let cancelled = matches!(request.base.checkpoint_action, CheckpointAction::Cancel);
    let programs = store.load_programs_index()?;
    let careers = store.load_careers_index()?;
    let development = store
        .load_development_authority_bundle()?
        .map(|bundle| bundle.index);
    let persisted = store.mutate_recruiting_and_economy_with_orchestration(
        &request.base.request_id,
        if signing {
            "sign-prospect"
        } else {
            "request-offer"
        },
        &request_hash,
        request.base.expected_revision,
        &request.base.expected_digest,
        expected_economy_revision,
        &expected_economy_digest,
        &request.base.expected_checkpoint_digest,
        cancelled,
        move |recruiting, economy| {
            let (action, actions) = if signing {
                if recruiting.prospects[&player_id]
                    .commitment
                    .committed_program()
                    != Some(program_id.as_str())
                {
                    return Err("only a commitment to this school can be signed".to_owned());
                }
                let agreement = economy
                    .agreements
                    .values()
                    .find(|item| {
                        item.player_id == player_id
                            && item.program_id == program_id
                            && matches!(
                                item.status,
                                AgreementStatus::Offered | AgreementStatus::Active
                            )
                    })
                    .ok_or_else(|| "missing funded offer".to_owned())?;
                let actions = if agreement.status == AgreementStatus::Offered {
                    vec![
                        EconomyAction::WithdrawRecruitingOffer {
                            program_id,
                            player_id: player_id.clone(),
                        },
                        EconomyAction::SignAgreement {
                            agreement: agreement.clone(),
                            purpose: BudgetPurpose::Acquisition,
                        },
                    ]
                } else {
                    // Legacy dynasties already recorded a liability when making the offer.
                    Vec::new()
                };
                (
                    RecruitingAction::Sign {
                        prospect_id: player_id,
                    },
                    actions,
                )
            } else if request.withdraw.unwrap_or(false) && request.offer.is_none() {
                (
                    RecruitingAction::WithdrawOffer {
                        program_id: program_id.clone(),
                        prospect_id: player_id.clone(),
                    },
                    vec![EconomyAction::WithdrawRecruitingOffer {
                        program_id,
                        player_id,
                    }],
                )
            } else {
                let committed = recruiting
                    .prospects
                    .values()
                    .filter(|candidate| {
                        candidate.commitment.committed_program() == Some(program_id.as_str())
                    })
                    .count();
                if committed >= capacity {
                    return Err("all projected roster places are already committed".to_owned());
                }
                let offer = request
                    .offer
                    .filter(|_| !request.withdraw.unwrap_or(false))
                    .ok_or_else(|| "offer terms are required".to_owned())?;
                let position = &recruiting.prospects[&player_id].prospect.position;
                let mut minutes = offer.playing_time_low;
                for race in recruiting.prospects.values().filter(|race| {
                    &race.prospect.position == position && race.prospect.id != player_id
                }) {
                    if race.commitment.committed_program() != Some(program_id.as_str())
                        && (recruiting.week >= recruiting.signing_week(race.prospect.pool)
                            || matches!(
                                race.commitment,
                                CommitmentState::Signed { .. } | CommitmentState::Enrolled { .. }
                            ))
                    {
                        continue;
                    }
                    let Some(existing) = race
                        .courtships
                        .get(&program_id)
                        .and_then(|c| c.offer.as_ref())
                    else {
                        continue;
                    };
                    minutes = minutes.saturating_add(existing.playing_time_low);
                    if minutes > 40
                        || (matches!(
                            offer.expected_role,
                            ExpectedRole::Starter | ExpectedRole::FeaturedStarter
                        ) && matches!(
                            existing.expected_role,
                            ExpectedRole::Starter | ExpectedRole::FeaturedStarter
                        ))
                    {
                        return Err("conflicting playing time or starting promise".to_owned());
                    }
                }
                let (offer, agreement) = funded_offer_terms(
                    offer,
                    program_id,
                    &player_id,
                    &recruiting.prospects[&player_id].prospect.position,
                    economy.current_season.saturating_add(1),
                )
                .map_err(|_| "invalid offer terms".to_owned())?;
                (
                    RecruitingAction::SubmitOffer {
                        prospect_id: player_id,
                        offer,
                    },
                    vec![EconomyAction::ReserveRecruitingOffer { agreement }],
                )
            };
            recruiting
                .apply_action(action)
                .map_err(|error| error.to_string())?;
            economy
                .apply_plan(&sim_economy::EconomyPlan {
                    schema_version: sim_economy::ECONOMY_SCHEMA_VERSION,
                    actions,
                })
                .map_err(|error| error.to_string())?;
            Ok(())
        },
        |world, season, recruiting, economy, previous| {
            let mut boundary = create_persisted_season_boundary_with_recruiting_and_economy(
                world,
                season,
                recruiting,
                economy,
                previous.sequence.saturating_add(1),
                Some(previous.checkpoint_digest.clone()),
            )
            .map_err(|error| error.to_string())?;
            if let Some(careers) = &careers {
                sim_orchestrator::refresh_persisted_careers_boundary(&mut boundary, careers)
                    .map_err(|error| error.to_string())?;
            }
            if let Some(development) = &development {
                sim_orchestrator::attach_persisted_development_boundary(&mut boundary, development)
                    .map_err(|error| error.to_string())?;
            }
            if let Some(programs) = &programs {
                attach_persisted_programs_boundary(&mut boundary, programs)
                    .map_err(|error| error.to_string())?;
            }
            orchestration_record(&request_id, &boundary).map_err(|error| format!("{error:?}"))
        },
    );
    if cancelled {
        if !matches!(persisted, Err(PersistenceError::RecruitingEconomyCancelled)) {
            return Err(RecruitingBoundaryError::Native);
        }
        let after_recruiting = store
            .load_recruiting_state()?
            .ok_or(RecruitingBoundaryError::NotFound)?;
        let after_economy = store
            .load_economy_state()?
            .ok_or(RecruitingBoundaryError::NotFound)?;
        let after_checkpoint =
            load_recruiting_economy_boundary(&store, &after_recruiting, &after_economy)?.1;
        if after_recruiting != state || after_economy != economy || after_checkpoint != previous {
            return Err(RecruitingBoundaryError::Native);
        }
        return encode(&RecruitingCommandResult {
            contract_version: CONTRACT_VERSION,
            request_id: request.base.request_id,
            status: CommandStatus::Cancelled,
            idempotent_replay: false,
            board: Some(build_board(
                &after_recruiting,
                &world,
                &after_checkpoint,
                Some(&after_economy),
            )?),
            blocker: None,
        });
    }
    let persisted = persisted?;
    encode(&RecruitingCommandResult {
        contract_version: CONTRACT_VERSION,
        request_id: request.base.request_id,
        status: CommandStatus::Applied,
        idempotent_replay: persisted.idempotent_replay,
        board: Some(build_board(
            &persisted.recruiting,
            &world,
            &persisted.checkpoint,
            Some(&persisted.economy),
        )?),
        blocker: None,
    })
}

fn funded_offer_terms(
    offer: OfferTermsInput,
    program_id: String,
    player_id: &str,
    position: &str,
    start_season: u16,
) -> Result<(RecruitingOffer, PlayerCompensationAgreement), RecruitingBoundaryError> {
    use sim_recruiting::{PromiseImportance, PromiseKind, PromiseStatus, RecruitingPromise};
    if !offer.guaranteed
        || offer.purpose != BudgetPurpose::Acquisition
        || offer.institutional_annual.is_empty()
        || offer.institutional_annual.len() != offer.collective_annual.len()
        || offer.institutional_annual.len() > usize::from(u8::MAX)
        || offer
            .institutional_annual
            .iter()
            .chain(&offer.collective_annual)
            .any(|amount| *amount < 0)
    {
        return Err(RecruitingBoundaryError::Validation);
    }
    let mut promises = Vec::new();
    if offer.playing_time_low > 0 {
        promises.push(RecruitingPromise {
            id: format!("{}-minutes", offer.agreement_id),
            importance: PromiseImportance::Important,
            kind: PromiseKind::PlayingTime {
                minimum_minutes: offer.playing_time_low,
            },
            status: PromiseStatus::Active,
        });
    }
    if matches!(
        offer.expected_role,
        ExpectedRole::Starter | ExpectedRole::FeaturedStarter
    ) {
        promises.push(RecruitingPromise {
            id: format!("{}-starter", offer.agreement_id),
            importance: PromiseImportance::Central,
            kind: PromiseKind::StartingRole {
                position: position.to_owned(),
            },
            status: PromiseStatus::Active,
        });
    }
    let term_years = u8::try_from(offer.institutional_annual.len())
        .map_err(|_| RecruitingBoundaryError::Validation)?;
    let institutional_guarantee_annual = u64::try_from(offer.institutional_annual[0])
        .map_err(|_| RecruitingBoundaryError::Validation)?;
    let collective_guarantee_annual = u64::try_from(offer.collective_annual[0])
        .map_err(|_| RecruitingBoundaryError::Validation)?;
    let economy_buyout = offer.buyout.economy_clause();
    let economy_coach_clause = offer.coach_change_clause.economy_clause();
    let recruiting_offer = RecruitingOffer {
        schema_version: sim_recruiting::RECRUITING_SCHEMA_VERSION,
        program_id: program_id.clone(),
        roster_place: true,
        funded_roster: true,
        expected_role: offer.expected_role,
        court_role: offer.court_role,
        playing_time_low: offer.playing_time_low,
        playing_time_high: offer.playing_time_high,
        compensation: CompensationOfferTerms {
            institutional_guarantee_annual,
            collective_guarantee_annual,
            estimated_independent_endorsement: offer.estimated_independent_endorsement,
            term_years,
            buyout: offer.buyout.recruiting_term()?,
            coach_change_protection: !matches!(
                offer.coach_change_clause,
                OfferCoachChangeInput::None
            ),
        },
        promises,
    };
    let agreement = PlayerCompensationAgreement {
        schema_version: sim_economy::ECONOMY_SCHEMA_VERSION,
        id: offer.agreement_id,
        player_id: player_id.to_owned(),
        program_id: program_id.clone(),
        start_season,
        terms: AgreementTerms {
            institutional_annual: offer.institutional_annual,
            collective_annual: offer.collective_annual,
        },
        guaranteed: offer.guaranteed,
        buyout: economy_buyout,
        coach_change_clause: economy_coach_clause,
        status: AgreementStatus::Offered,
        paid_year_indices: std::collections::BTreeSet::new(),
        liability_suspended_on_transfer: 0,
        history: Vec::new(),
    };
    Ok((recruiting_offer, agreement))
}

fn ensure_orchestration(
    store: &mut SaveStore,
    world: &sim_models::WorldSnapshot,
    season: &sim_models::SeasonSnapshot,
    request_id: &str,
) -> Result<(PersistedSeasonBoundary, OrchestrationCheckpointRecord), RecruitingBoundaryError> {
    if store.load_orchestration_checkpoint()?.is_some() {
        let record = store
            .load_orchestration_checkpoint()?
            .ok_or(RecruitingBoundaryError::NotFound)?;
        let boundary: PersistedSeasonBoundary = serde_json::from_str(&record.payload_json)?;
        match store.load_programs_index()? {
            Some(programs) => {
                validate_persisted_season_boundary_with_programs(
                    &boundary, world, season, &programs,
                )
                .map_err(|_| RecruitingBoundaryError::Validation)?;
            }
            None => {
                validate_persisted_season_boundary(&boundary, world, season)
                    .map_err(|_| RecruitingBoundaryError::Validation)?;
            }
        }
        return Ok((boundary, record));
    }
    let boundary = create_persisted_season_boundary(world, season, 0, None)
        .map_err(|_| RecruitingBoundaryError::Validation)?;
    let bootstrap_id = format!(
        "recruiting-bootstrap-{}",
        &blake3::hash(request_id.as_bytes()).to_hex().as_str()[..16]
    );
    let record = orchestration_record(&bootstrap_id, &boundary)?;
    store.initialize_orchestration_checkpoint(record.clone())?;
    Ok((boundary, record))
}

fn load_recruiting_boundary(
    store: &SaveStore,
    state: &RecruitingState,
) -> Result<(PersistedSeasonBoundary, OrchestrationCheckpointRecord), RecruitingBoundaryError> {
    let record = store
        .load_orchestration_checkpoint()?
        .ok_or(RecruitingBoundaryError::NotFound)?;
    let world = store
        .load_world_snapshot()?
        .ok_or(RecruitingBoundaryError::NotFound)?;
    let season = store
        .load_season_snapshot()?
        .ok_or(RecruitingBoundaryError::NotFound)?;
    let boundary: PersistedSeasonBoundary = serde_json::from_str(&record.payload_json)?;
    match store.load_programs_index()? {
        Some(programs) => validate_persisted_season_boundary_with_recruiting_and_programs(
            &boundary, &world, &season, state, &programs,
        )
        .map_err(|_| RecruitingBoundaryError::Validation)?,
        None => {
            validate_persisted_season_boundary_with_recruiting(&boundary, &world, &season, state)
                .map_err(|_| RecruitingBoundaryError::Validation)?
        }
    }
    if record.checkpoint_digest != boundary.authoritative_digest {
        return Err(RecruitingBoundaryError::Validation);
    }
    Ok((boundary, record))
}

fn load_recruiting_economy_boundary_or_repair(
    store: &mut SaveStore,
    recruiting: &RecruitingState,
    economy: &EconomyState,
) -> Result<(PersistedSeasonBoundary, OrchestrationCheckpointRecord), RecruitingBoundaryError> {
    let expected_recruiting =
        recruiting_state_reference(recruiting).map_err(|_| RecruitingBoundaryError::Validation)?;
    for attempt in 0..3 {
        if let Ok(loaded) = load_recruiting_economy_boundary(store, recruiting, economy) {
            return Ok(loaded);
        }

        let checkpoint = store
            .load_orchestration_checkpoint()?
            .ok_or(RecruitingBoundaryError::NotFound)?;
        let boundary: PersistedSeasonBoundary = serde_json::from_str(&checkpoint.payload_json)?;
        if checkpoint.checkpoint_digest != boundary.authoritative_digest
            || boundary.authoritative_digest
                != persisted_season_boundary_digest(&boundary)
                    .map_err(|_| RecruitingBoundaryError::Validation)?
        {
            return Err(RecruitingBoundaryError::Validation);
        }

        let recruiting_resumes = boundary
            .domain_boundaries
            .iter()
            .filter(|resume| resume.domain == DomainKind::Recruiting)
            .collect::<Vec<_>>();
        let economy_resumes = boundary
            .domain_boundaries
            .iter()
            .filter(|resume| resume.domain == DomainKind::Economy)
            .collect::<Vec<_>>();
        if recruiting_resumes.len() != 1 || economy_resumes.len() != 1 {
            return Err(RecruitingBoundaryError::Validation);
        }
        let recruiting_resume = recruiting_resumes[0];
        let economy_resume = economy_resumes[0];
        if recruiting_resume.state_reference.as_ref() != Some(&expected_recruiting)
            || recruiting_resume.blocker.is_some()
            || !matches!(
                (
                    &economy_resume.state_reference,
                    economy_resume.blocker.as_deref()
                ),
                (None, Some(ECONOMY_UNINITIALIZED_BOUNDARY))
            )
        {
            // Only the known legacy initialization blocker is self-healed.
            // Any other mismatch remains a hard validation failure.
            return Err(RecruitingBoundaryError::Validation);
        }

        let mut repaired = boundary.clone();
        attach_persisted_economy_boundary(&mut repaired, economy)
            .map_err(|_| RecruitingBoundaryError::Validation)?;
        repaired.sequence = repaired
            .sequence
            .checked_add(1)
            .ok_or(RecruitingBoundaryError::Validation)?;
        repaired.previous_checkpoint_digest = Some(boundary.authoritative_digest.clone());
        repaired.authoritative_digest = persisted_season_boundary_digest(&repaired)
            .map_err(|_| RecruitingBoundaryError::Validation)?;
        let request_id = format!(
            "repair-recruiting-economy-boundary-{}-{}",
            repaired.sequence,
            &checkpoint.checkpoint_digest[..16]
        );
        let next = orchestration_record(&request_id, &repaired)?;
        match store.append_orchestration_checkpoint(&checkpoint.checkpoint_digest, next) {
            Ok(_) => {
                return load_recruiting_economy_boundary(store, recruiting, economy);
            }
            Err(PersistenceError::OrchestrationRevisionConflict) if attempt < 2 => continue,
            Err(error) => return Err(error.into()),
        }
    }
    Err(RecruitingBoundaryError::Conflict)
}

fn load_recruiting_economy_boundary(
    store: &SaveStore,
    recruiting: &RecruitingState,
    economy: &sim_economy::EconomyState,
) -> Result<(PersistedSeasonBoundary, OrchestrationCheckpointRecord), RecruitingBoundaryError> {
    let record = store
        .load_orchestration_checkpoint()?
        .ok_or(RecruitingBoundaryError::NotFound)?;
    let world = store
        .load_world_snapshot()?
        .ok_or(RecruitingBoundaryError::NotFound)?;
    let season = store
        .load_season_snapshot()?
        .ok_or(RecruitingBoundaryError::NotFound)?;
    let boundary: PersistedSeasonBoundary = serde_json::from_str(&record.payload_json)?;
    match store.load_programs_index()? {
        Some(programs) => {
            validate_persisted_season_boundary_with_recruiting_economy_and_programs(
                &boundary, &world, &season, recruiting, economy, &programs,
            )
            .map_err(|_| RecruitingBoundaryError::Validation)?;
        }
        None => {
            sim_orchestrator::validate_persisted_season_boundary_with_recruiting_and_economy(
                &boundary, &world, &season, recruiting, economy,
            )
            .map_err(|_| RecruitingBoundaryError::Validation)?;
        }
    }
    if record.checkpoint_digest != boundary.authoritative_digest {
        return Err(RecruitingBoundaryError::Validation);
    }
    Ok((boundary, record))
}

fn orchestration_record(
    request_id: &str,
    boundary: &PersistedSeasonBoundary,
) -> Result<OrchestrationCheckpointRecord, RecruitingBoundaryError> {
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

fn encode_persisted_result(
    request_id: String,
    persisted: RecruitingPersistenceResult,
    world: &WorldSnapshot,
    economy: Option<&EconomyState>,
) -> Result<serde_json::Value, RecruitingBoundaryError> {
    encode(&RecruitingCommandResult {
        contract_version: CONTRACT_VERSION,
        request_id,
        status: CommandStatus::Applied,
        idempotent_replay: persisted.idempotent_replay,
        board: Some(build_board(
            &persisted.state,
            world,
            &persisted.checkpoint,
            economy,
        )?),
        blocker: if economy.is_none() {
            economy_blocker()
        } else {
            None
        },
    })
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "kebab-case")]
enum CommandStatus {
    Applied,
    Loaded,
    Cancelled,
    Blocked,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct RecruitingCommandResult {
    contract_version: u16,
    request_id: String,
    status: CommandStatus,
    idempotent_replay: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    board: Option<RecruitingBoardView>,
    #[serde(skip_serializing_if = "Option::is_none")]
    blocker: Option<RecruitingBlockerView>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct RecruitingBlockerView {
    code: &'static str,
    message: &'static str,
}

fn economy_blocker() -> Option<RecruitingBlockerView> {
    Some(RecruitingBlockerView {
        code: ECONOMY_BLOCKER_CODE,
        message: ECONOMY_BLOCKER_MESSAGE,
    })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct RecruitingWeekPlan {
    reset_day: u16,
    #[serde(skip_serializing_if = "Option::is_none")]
    reset_label: Option<String>,
    open: bool,
    visits_due: usize,
    final_offers: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct RecruitingBoardView {
    week_plan: RecruitingWeekPlan,
    revision: u64,
    digest: String,
    checkpoint_digest: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    economy_revision: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    economy_digest: Option<String>,
    week: u16,
    season_year: u16,
    phase: SeasonPhase,
    program: RecruitingProgramView,
    weekly_attention_budget: u16,
    attention_used: u16,
    attention_remaining: u16,
    visits_remaining: u16,
    total_prospect_count: u32,
    recap_from_week: u16,
    offset: usize,
    matching_count: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    vacancies: Option<u8>,
    available_cents: i64,
    reserved_cents: i64,
    class_plan: Vec<ClassPosition>,
    #[serde(skip_serializing_if = "Option::is_none")]
    outlook: Option<Vec<outlook::PlayerOutlook>>,
    plan_targets: Vec<PlanTarget>,
    day: u16,
    can_advance_week: bool,
    page_limit: u16,
    #[serde(skip_serializing_if = "Option::is_none")]
    next_cursor: Option<String>,
    prospects: Vec<RecruitingProspectView>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PlanTarget {
    player_id: String,
    name: String,
    position: String,
    priority: BoardPriority,
    #[serde(skip_serializing_if = "Option::is_none")]
    replacement_for: Option<String>,
    overall: u16,
    status: &'static str,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ClassPosition {
    position: &'static str,
    promised_minutes: u16,
    starter_promised: bool,
    targets: usize,
    commitments: usize,
    offers: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct RecruitingProgramView {
    id: String,
    name: String,
    short_name: String,
    primary_color: String,
    secondary_color: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct RecruitingProspectView {
    player_id: String,
    first_name: String,
    last_name: String,
    position: String,
    pool: RecruitingPool,
    origin_region: String,
    height_inches: u8,
    weight_pounds: u16,
    class_label: String,
    archetype: String,
    national_rank: u16,
    position_rank: u16,
    stars: u8,
    public_grade: u16,
    market_cents: u64,
    minimum_cents: u64,
    role_options: [(sim_recruiting::CourtRole, i32); 8],
    #[serde(skip_serializing_if = "Option::is_none")]
    offense: Option<sim_models::OffensiveSystem>,
    overall_low: u16,
    overall_high: u16,
    overall_estimate: u16,
    scouting_confidence: u16,
    scouting_uncertainty: u16,
    on_board: bool,
    priority: BoardPriority,
    attention_this_week: u16,
    pending_interest: i32,
    total_attention: u32,
    interest_score: i32,
    standing: u16,
    top_schools: Vec<TopSchoolView>,
    top_priorities: Vec<&'static str>,
    commitment_status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    committed_to: Option<RecruitingProgramView>,
    signing_week: u16,
    scouted: bool,
    priority_fits: Vec<i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    offer: Option<OfferView>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pitch: Option<PitchView>,
    #[serde(skip_serializing_if = "Option::is_none")]
    change: Option<ChangeView>,
    has_offer: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    committed_program_id: Option<String>,
    scheduled_visits: Vec<VisitView>,
    completed_visits: Vec<VisitView>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ChangeView {
    week: u16,
    previous_standing: u16,
    standing: u16,
    previous_score: i32,
    score: i32,
    before: String,
    after: String,
    previously_ours: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PitchView {
    week: u16,
    coach: sim_recruiting::PitchCoach,
    theme: InterestDimension,
    points: u16,
    impact: i32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct OfferView {
    #[serde(skip_serializing_if = "Option::is_none")]
    guaranteed_season: Option<u16>,
    pending: bool,
    annual_cents: u64,
    role: ExpectedRole,
    #[serde(skip_serializing_if = "Option::is_none")]
    court_role: Option<sim_recruiting::CourtRole>,
    low: u16,
    high: u16,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct TopSchoolView {
    offered: bool,
    program_id: String,
    program_name: String,
    score: i32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct VisitView {
    visit_id: String,
    week: u16,
    status: &'static str,
    themes: Vec<InterestDimension>,
}

fn build_board(
    state: &RecruitingState,
    world: &WorldSnapshot,
    checkpoint: &OrchestrationCheckpointRecord,
    economy: Option<&EconomyState>,
) -> Result<RecruitingBoardView, RecruitingBoundaryError> {
    build_board_page(
        state,
        world,
        checkpoint,
        economy,
        None,
        default_page_limit(),
        &BoardQuery::default(),
    )
}

fn build_board_page(
    state: &RecruitingState,
    world: &WorldSnapshot,
    checkpoint: &OrchestrationCheckpointRecord,
    economy: Option<&EconomyState>,
    cursor: Option<&str>,
    limit: u16,
    query: &BoardQuery,
) -> Result<RecruitingBoardView, RecruitingBoundaryError> {
    if limit == 0
        || limit > 100
        || query
            .min_stars
            .is_some_and(|stars| !(1..=5).contains(&stars))
        || query.max_market_cents == Some(0)
        || (query.affordable.is_some() && economy.is_none())
    {
        return Err(RecruitingBoundaryError::Validation);
    }
    let context = state
        .production_context
        .as_ref()
        .ok_or(RecruitingBoundaryError::Validation)?;
    let program = world
        .universe
        .programs
        .iter()
        .find(|program| program.id == context.user_program_id)
        .ok_or(RecruitingBoundaryError::NotFound)?;
    let board = state
        .boards
        .get(context.user_program_id.as_str())
        .ok_or(RecruitingBoundaryError::NotFound)?;
    let attention_used = board
        .entries
        .values()
        .map(|entry| entry.attention_this_week)
        .fold(0_u16, u16::saturating_add);
    let user = context.user_program_id.as_str();
    let (available_cents, reserved_cents) = economy
        .map(|ledger| ledger.recruiting_budget(user))
        .transpose()
        .map_err(|_| RecruitingBoundaryError::Validation)?
        .unwrap_or_default();
    // The old phone client posted a current-season guarantee when sending
    // an offer. Show it separately from withdrawable incoming reservations.
    let guarantees = economy
        .into_iter()
        .flat_map(|ledger| ledger.agreements.values())
        .filter(|a| {
            a.program_id == user
                && a.status == AgreementStatus::Active
                && a.start_season <= context.season_year
        })
        .map(|a| (a.player_id.as_str(), a.start_season))
        .collect::<std::collections::BTreeMap<_, _>>();
    let pending = economy
        .into_iter()
        .flat_map(|ledger| ledger.agreements.values())
        .filter(|a| a.program_id == user && a.status == AgreementStatus::Offered)
        .map(|a| a.player_id.as_str())
        .collect::<std::collections::BTreeSet<_>>();
    let mut plan_targets = Vec::new();
    let mut class_plan = ["PG", "SG", "SF", "PF", "C"].map(|position| ClassPosition {
        position,
        promised_minutes: 0,
        starter_promised: false,
        targets: 0,
        commitments: 0,
        offers: 0,
    });
    let search = query
        .search
        .as_deref()
        .unwrap_or_default()
        .trim()
        .to_lowercase();
    let search = search
        .strip_prefix('#')
        .unwrap_or(&search)
        .replace('-', " ");
    let rank_search = search.parse::<u16>().ok();
    let reset_day = context
        .anchor_day
        .saturating_add(state.week.saturating_add(1).saturating_mul(7));
    let mut week_plan = RecruitingWeekPlan {
        reset_day,
        reset_label: (world.ruleset.id.as_str() == sim_world::DIVISION_ONE_RULESET)
            .then(|| crate::dynasty::regular_date_label(reset_day, context.season_year))
            .flatten(),
        open: false,
        visits_due: 0,
        final_offers: 0,
    };
    let funds = u64::try_from(available_cents).unwrap_or_default();
    let mut ordered = Vec::new();
    for recruitment in state.prospects.values() {
        let prospect = &recruitment.prospect;
        let identity = prospect
            .identity
            .as_ref()
            .ok_or(RecruitingBoundaryError::Validation)?;
        let courtship = recruitment
            .courtships
            .get(user)
            .ok_or(RecruitingBoundaryError::Validation)?;
        let entry = board
            .entries
            .get(&prospect.id)
            .ok_or(RecruitingBoundaryError::Validation)?;
        let active = entry.active;
        let owner = recruitment.commitment.committed_program();
        let ours = owner == Some(user);
        let signed = matches!(
            recruitment.commitment,
            CommitmentState::Signed { .. } | CommitmentState::Enrolled { .. }
        );
        // Count across the whole class, even when the UI is searching or paginating.
        // Recruiting is offseason-only, so once games begin week_plan.open stays false.
        let deadline = state.signing_week(prospect.pool);
        if world.calendar.phase == SeasonPhase::Offseason && !signed && state.week < deadline {
            week_plan.open = true;
            if active {
                week_plan.visits_due += courtship
                    .scheduled_visits
                    .iter()
                    .filter(|v| v.scheduled_week <= state.week)
                    .count();
                if !ours && courtship.offer.is_none() && deadline == state.week + 1 {
                    week_plan.final_offers += 1;
                }
            }
        }
        let offered = (pending.contains(prospect.id.as_str())
            || (guarantees.contains_key(prospect.id.as_str()) && courtship.offer.is_some()))
            && !signed
            && !ours;
        let pos = class_plan
            .iter_mut()
            .find(|p| p.position == prospect.position)
            .ok_or(RecruitingBoundaryError::Validation)?;
        // Project from the entire board before filters and pagination.
        if active {
            plan_targets.push(PlanTarget {
                player_id: prospect.id.clone(),
                name: format!("{} {}", identity.first_name, identity.last_name),
                position: prospect.position.clone(),
                priority: entry.priority,
                replacement_for: entry.replacement_for.clone(),
                overall: scouting_summary(state, recruitment, user).2 / 10,
                status: if ours && signed {
                    "Signed"
                } else if ours {
                    "Verbal"
                } else if signed || state.week >= deadline {
                    "Closed"
                } else if owner.is_some() {
                    "Rival verbal"
                } else if offered {
                    "Offered"
                } else {
                    "Target"
                },
            });
        }
        pos.targets += usize::from(active);
        pos.commitments += usize::from(ours);
        pos.offers += usize::from(offered);
        if (offered || ours)
            && let Some(offer) = &courtship.offer
        {
            pos.promised_minutes = pos.promised_minutes.saturating_add(offer.playing_time_low);
            pos.starter_promised |= matches!(
                offer.expected_role,
                ExpectedRole::Starter | ExpectedRole::FeaturedStarter
            );
        }
        let in_desk = match query.desk.as_deref() {
            None | Some("board") => true,
            Some("targets") => active,
            Some("offers") => offered,
            Some("visits") => {
                !courtship.scheduled_visits.is_empty() || !courtship.visits.is_empty()
            }
            Some("commitments") => ours,
            Some("recap") => {
                (active
                    || offered
                    || ours
                    || courtship.last_pitch.is_some()
                    || !courtship.visits.is_empty()
                    || !courtship.scheduled_visits.is_empty())
                    && state.week > 0
                    && courtship
                        .last_week
                        .as_ref()
                        .is_some_and(|r| r.week == state.week)
            }
            _ => return Err(RecruitingBoundaryError::Validation),
        };
        if in_desk
            && query.pool.is_none_or(|pool| pool == prospect.pool)
            && query
                .position
                .as_ref()
                .is_none_or(|pos| pos == &prospect.position)
            && query
                .min_stars
                .is_none_or(|stars| prospect.public_composite.stars >= stars)
            && query
                .max_market_cents
                .is_none_or(|cap| prospect.market_cents() <= cap)
            && match query.affordable {
                Some(Affordable::Minimum) => prospect.minimum_cents() <= funds,
                Some(Affordable::Market) => prospect.market_cents() <= funds,
                None => true,
            }
            && (search.is_empty()
                || rank_search == Some(prospect.public_composite.national_rank)
                || format!(
                    "{} {} {} {}",
                    identity.first_name,
                    identity.last_name,
                    prospect.origin_region,
                    identity.archetype
                )
                .to_lowercase()
                .replace('-', " ")
                .contains(&search))
        {
            let open = owner.is_none() && state.week < deadline;
            let include = match query.race {
                None => true,
                Some(RaceFilter::Open) => open,
                Some(RaceFilter::Untargeted) => open && !active,
                Some(RaceFilter::SpentThisWeek) => entry.attention_this_week > 0,
                // The opening board includes suggestions without any coach activity.
                Some(RaceFilter::WorkedOn) => {
                    entry.total_attention > 0
                        || recruitment.scouting_reports.contains_key(user)
                        || courtship.last_pitch.is_some()
                        || courtship.offer.is_some()
                        || !courtship.scheduled_visits.is_empty()
                        || !courtship.visits.is_empty()
                }
                Some(RaceFilter::Leading) => open && school_standing(state, recruitment, user) == 1,
                Some(RaceFilter::Recommended) => {
                    open && (economy.is_none() || prospect.minimum_cents() <= funds)
                        && school_standing(state, recruitment, user) <= 3
                }
            };
            if include {
                ordered.push(recruitment);
            }
        }
    }
    ordered.sort_by(|left, right| {
        left.prospect
            .public_composite
            .national_rank
            .cmp(&right.prospect.public_composite.national_rank)
            .then_with(|| left.prospect.id.cmp(&right.prospect.id))
    });
    // A strong school can be top three for nearly every player. Keep
    // realistic alternatives at all three price levels before sorting and
    // paging. Apply this after the coach's filters, including position.
    if matches!(query.race, Some(RaceFilter::Recommended)) {
        let mut counts = std::collections::BTreeMap::new();
        ordered.retain(|r| {
            let price = match r.prospect.market_cents() {
                ..=25_000_000 => 0,
                25_000_001..=100_000_000 => 1,
                _ => 2,
            };
            let count = counts
                .entry((r.prospect.position.clone(), price))
                .or_insert(0);
            *count += 1;
            *count <= 4
        });
    }
    match query.sort.as_deref() {
        None | Some("rank") => {}
        Some("overall") => {
            ordered.sort_by_cached_key(|r| Reverse(scouting_summary(state, r, user).2))
        }
        Some("market") => ordered.sort_by_cached_key(|r| r.prospect.market_cents()),
        Some("points") => {
            ordered.sort_by_key(|r| Reverse(board.entries[&r.prospect.id].attention_this_week))
        }
        Some("standing") => ordered.sort_by_cached_key(|r| school_standing(state, r, user)),
        Some("interest") => ordered.sort_by_cached_key(|r| {
            let scores = r
                .courtships
                .keys()
                .map(|id| {
                    state
                        .evaluate_interest(&r.prospect.id, id)
                        .map(|s| s.total)
                        .unwrap_or_default()
                })
                .collect::<Vec<_>>();
            let own = state
                .evaluate_interest(&r.prospect.id, user)
                .map(|s| s.total)
                .unwrap_or_default();
            (
                state.week >= state.signing_week(r.prospect.pool)
                    || matches!(
                        r.commitment,
                        CommitmentState::Signed { .. } | CommitmentState::Enrolled { .. }
                    ),
                r.commitment.committed_program().is_some(),
                scores.iter().filter(|s| **s > own).count(),
                scores.iter().max().copied().unwrap_or(own) - own,
                Reverse(own),
            )
        }),
        Some("priority") => ordered.sort_by_key(|r| match board.entries[&r.prospect.id].priority {
            BoardPriority::MustHave => 0,
            BoardPriority::Priority => 1,
            BoardPriority::Backup => 2,
            BoardPriority::Watch => 3,
        }),
        Some("deadline") => ordered.sort_by_key(|r| state.signing_week(r.prospect.pool)),
        _ => return Err(RecruitingBoundaryError::Validation),
    }
    if query.reverse {
        ordered.reverse();
    }
    // A successful mutation may change the rank. Keep that player on the returned page.
    let start = match cursor {
        None => query
            .focus
            .as_ref()
            .and_then(|id| ordered.iter().position(|r| r.prospect.id == *id))
            .map_or(0, |index| index / usize::from(limit) * usize::from(limit)),
        Some(cursor) => ordered
            .iter()
            .position(|recruitment| recruitment.prospect.id == cursor)
            .map(|index| index.saturating_add(1))
            .ok_or(RecruitingBoundaryError::Validation)?,
    };
    let end = start.saturating_add(usize::from(limit)).min(ordered.len());
    let selected = ordered
        .get(start..end)
        .ok_or(RecruitingBoundaryError::Validation)?;
    let prospects = selected
        .iter()
        .map(|recruitment| {
            let prospect = &recruitment.prospect;
            let identity = prospect
                .identity
                .as_ref()
                .ok_or(RecruitingBoundaryError::Validation)?;
            let entry = board
                .entries
                .get(&prospect.id)
                .ok_or(RecruitingBoundaryError::Validation)?;
            let report = recruitment
                .scouting_reports
                .get(context.user_program_id.as_str());
            let (low, high, estimate, confidence) = scouting_summary(state, recruitment, user);
            let mut schools = recruitment
                .courtships
                .keys()
                .map(|program_id| {
                    let evaluation = state
                        .evaluate_interest(&prospect.id, program_id)
                        .map_err(|_| RecruitingBoundaryError::Validation)?;
                    let identity = world
                        .universe
                        .programs
                        .iter()
                        .find(|program| program.id.as_str() == program_id)
                        .ok_or(RecruitingBoundaryError::Validation)?;
                    Ok(TopSchoolView {
                        offered: recruitment.courtships[program_id].offer.is_some(),
                        program_id: program_id.clone(),
                        program_name: identity.short_name.clone(),
                        score: evaluation.total,
                    })
                })
                .collect::<Result<Vec<_>, RecruitingBoundaryError>>()?;
            schools.sort_by_key(|school| Reverse(school.score));
            let standing = schools
                .iter()
                .position(|school| school.program_id == context.user_program_id.as_str())
                .map_or(u16::MAX, |index| {
                    u16::try_from(index + 1).unwrap_or(u16::MAX)
                });
            let interest_score = schools
                .iter()
                .find(|school| school.program_id == context.user_program_id.as_str())
                .map_or(0, |school| school.score);
            let courtship = recruitment
                .courtships
                .get(context.user_program_id.as_str())
                .ok_or(RecruitingBoundaryError::Validation)?;
            // Preserve the real ordering but release only the lower bound of
            // each rival's 50-point interval, including after signing.
            for school in &mut schools {
                if school.program_id != user {
                    school.score = school.score.div_euclid(50) * 50;
                }
            }
            let mut preferences = InterestDimension::ALL;
            preferences.sort_by_key(|dimension| Reverse(prospect.priorities.get(*dimension)));
            let priorities = &preferences[..if report.is_some() { 3 } else { 1 }];
            let committed_to = recruitment
                .commitment
                .committed_program()
                .and_then(|id| world.universe.programs.iter().find(|p| p.id.as_str() == id))
                .map(|p| RecruitingProgramView {
                    id: p.id.to_string(),
                    name: p.display_name.clone(),
                    short_name: p.short_name.clone(),
                    primary_color: p.primary_color.clone(),
                    secondary_color: p.secondary_color.clone(),
                });
            Ok(RecruitingProspectView {
                committed_to,
                signing_week: state.signing_week(prospect.pool),
                scouted: report.is_some(),
                priority_fits: priorities.iter().map(|d| courtship.fit.get(*d)).collect(),
                offer: courtship.offer.as_ref().map(|offer| OfferView {
                    guaranteed_season: guarantees.get(prospect.id.as_str()).copied(),
                    pending: pending.contains(prospect.id.as_str()),
                    annual_cents: offer.compensation.guaranteed_annual(),
                    role: offer.expected_role,
                    court_role: offer.court_role,
                    low: offer.playing_time_low,
                    high: offer.playing_time_high,
                }),
                pitch: courtship.last_pitch.as_ref().map(|pitch| PitchView {
                    week: pitch.week,
                    points: pitch.points,
                    coach: pitch.coach,
                    theme: pitch.theme,
                    impact: pitch.impact,
                }),
                change: courtship.last_week.as_ref().map(|change| ChangeView {
                    week: change.week,
                    previous_standing: change.previous_standing,
                    standing: change.standing,
                    previous_score: change.previous_score,
                    score: change.score,
                    before: commitment_label(&change.previous_commitment),
                    after: commitment_label(&change.commitment),
                    previously_ours: change.previous_commitment.committed_program() == Some(user),
                }),
                player_id: prospect.id.clone(),
                first_name: identity.first_name.clone(),
                last_name: identity.last_name.clone(),
                position: prospect.position.clone(),
                pool: prospect.pool,
                origin_region: prospect.origin_region.clone(),
                height_inches: identity.height_inches,
                weight_pounds: identity.weight_pounds,
                class_label: identity.class_label.clone(),
                archetype: identity.archetype.clone(),
                national_rank: prospect.public_composite.national_rank,
                position_rank: prospect.public_composite.position_rank,
                stars: prospect.public_composite.stars,
                public_grade: prospect.public_composite.public_grade,
                market_cents: prospect.market_cents(),
                minimum_cents: prospect.minimum_cents(),
                role_options: context.role_options(prospect, user),
                offense: context.offenses.get(user).copied(),
                overall_low: low,
                overall_high: high,
                overall_estimate: estimate,
                scouting_confidence: confidence,
                scouting_uncertainty: high.saturating_sub(low),
                on_board: entry.active,
                priority: entry.priority,
                attention_this_week: entry.attention_this_week,
                pending_interest: state.pending_interest(&prospect.id, user),
                total_attention: entry.total_attention,
                interest_score,
                standing,
                top_schools: schools.into_iter().take(5).collect(),
                top_priorities: priorities.iter().map(|d| interest_label(*d)).collect(),
                commitment_status: commitment_label(&recruitment.commitment),
                has_offer: courtship.offer.is_some()
                    && (pending.contains(prospect.id.as_str())
                        || guarantees.contains_key(prospect.id.as_str()))
                    && !matches!(
                        recruitment.commitment,
                        CommitmentState::Signed { .. } | CommitmentState::Enrolled { .. }
                    )
                    && recruitment.commitment.committed_program() != Some(user),
                committed_program_id: recruitment
                    .commitment
                    .committed_program()
                    .map(str::to_owned),
                scheduled_visits: courtship
                    .scheduled_visits
                    .iter()
                    .map(|visit| VisitView {
                        visit_id: visit.visit_id.clone(),
                        week: visit.scheduled_week,
                        status: "scheduled",
                        themes: visit.themes.clone(),
                    })
                    .collect(),
                completed_visits: courtship
                    .visits
                    .iter()
                    .map(|visit| VisitView {
                        visit_id: visit.visit_id.clone(),
                        week: visit.week,
                        status: "completed",
                        themes: visit.themes.clone(),
                    })
                    .collect(),
            })
        })
        .collect::<Result<Vec<_>, RecruitingBoundaryError>>()?;
    let next_cursor = (end < ordered.len())
        .then(|| prospects.last().map(|prospect| prospect.player_id.clone()))
        .flatten();
    if context
        .projected_vacancies
        .get(user)
        .is_some_and(|vacancies| {
            usize::from(*vacancies) <= class_plan.iter().map(|p| p.commitments).sum::<usize>()
        })
    {
        week_plan.final_offers = 0;
    }
    let week_plan_open = week_plan.open;
    Ok(RecruitingBoardView {
        outlook: None,
        plan_targets,
        week_plan,
        revision: state.revision,
        digest: state
            .authoritative_digest()
            .map_err(|_| RecruitingBoundaryError::Validation)?,
        checkpoint_digest: checkpoint.checkpoint_digest.clone(),
        economy_revision: economy.map(|economy| economy.revision),
        economy_digest: economy
            .map(EconomyState::authoritative_digest)
            .transpose()
            .map_err(|_| RecruitingBoundaryError::Validation)?,
        week: state.week,
        season_year: context.season_year,
        phase: world.calendar.phase,
        program: RecruitingProgramView {
            id: program.id.to_string(),
            name: program.display_name.clone(),
            short_name: program.short_name.clone(),
            primary_color: program.primary_color.clone(),
            secondary_color: program.secondary_color.clone(),
        },
        weekly_attention_budget: board.weekly_attention_budget,
        attention_used,
        attention_remaining: board.weekly_attention_budget.saturating_sub(attention_used),
        visits_remaining: board.visits_remaining,
        total_prospect_count: u32::try_from(state.prospects.len()).unwrap_or(u32::MAX),
        recap_from_week: state
            .audit
            .iter()
            .rev()
            .find(|event| event.week == state.week && event.event == "calendar-recruiting-recap")
            .and_then(|event| event.explanations.first())
            .and_then(|value| u16::try_from(value.contribution).ok())
            .unwrap_or_else(|| state.week.saturating_sub(1)),
        offset: start,
        matching_count: ordered.len(),
        vacancies: context.projected_vacancies.get(user).copied(),
        available_cents: available_cents.max(0),
        reserved_cents,
        class_plan: Vec::from(class_plan),
        day: world.calendar.day_of_season,
        can_advance_week: world.calendar.phase == SeasonPhase::Offseason
            && week_plan_open
            && world.ruleset.scheduling.phase_starts.iter().all(|p| {
                p.phase == SeasonPhase::Offseason
                    || p.start_day > world.calendar.day_of_season.saturating_add(7)
            }),
        page_limit: limit,
        next_cursor,
        prospects,
    })
}

fn school_standing(
    state: &RecruitingState,
    recruitment: &ProspectRecruitment,
    user: &str,
) -> usize {
    let score = |id: &str| {
        state
            .evaluate_interest(&recruitment.prospect.id, id)
            .map(|s| s.total)
            .unwrap_or_default()
    };
    let own = score(user);
    // The displayed school list breaks score ties in courtship key order.
    1 + recruitment
        .courtships
        .keys()
        .filter(|id| {
            let other = score(id);
            other > own || (other == own && id.as_str() < user)
        })
        .count()
}

// Public rankings describe long-term potential. Only project or scout present ability
// when comparing recruits with the current roster.
fn scouting_summary(
    state: &RecruitingState,
    recruitment: &ProspectRecruitment,
    user: &str,
) -> (u16, u16, u16, u16) {
    if let Some(report) = recruitment.scouting_reports.get(user) {
        let current = &report.values.current_ability;
        return (
            roster_grade(current.low),
            roster_grade(current.high),
            roster_grade(current.estimate),
            report.explanation.resulting_confidence,
        );
    }
    let prospect = &recruitment.prospect;
    let estimate = state.projected_ability(prospect);
    let confidence = prospect.public_composite.confidence;
    let radius = 110_u16.saturating_sub(confidence);
    (
        roster_grade(estimate.saturating_sub(radius)),
        roster_grade(estimate.saturating_add(radius).min(1000)),
        roster_grade(estimate),
        confidence,
    )
}

const fn interest_label(dimension: InterestDimension) -> &'static str {
    match dimension {
        InterestDimension::Compensation => "Compensation",
        InterestDimension::PlayingTime => "Playing time",
        InterestDimension::StartingOpportunity => "Starting path",
        InterestDimension::OffensiveRole => "Offensive role",
        InterestDimension::Winning => "Winning",
        InterestDimension::CoachRelationship => "Coach relationship",
        InterestDimension::Development => "Development",
        InterestDimension::Prestige => "Prestige",
        InterestDimension::SystemFit => "System fit",
        InterestDimension::Location => "Location",
        InterestDimension::Exposure => "Exposure",
        InterestDimension::Stability => "Stability",
        InterestDimension::Academics => "Academics",
        InterestDimension::Teammates => "Teammates",
    }
}

fn commitment_label(commitment: &CommitmentState) -> String {
    match commitment {
        CommitmentState::Open => "Open".to_owned(),
        CommitmentState::Interested { .. } => "Interested".to_owned(),
        CommitmentState::TopGroup { .. } => "Top group".to_owned(),
        CommitmentState::Finalist { .. } => "Finalist".to_owned(),
        CommitmentState::SoftVerbal { .. } => "Soft verbal".to_owned(),
        CommitmentState::FirmVerbal { .. } => "Firm verbal".to_owned(),
        CommitmentState::Signed { .. } => "Signed".to_owned(),
        CommitmentState::Enrolled { .. } => "Enrolled".to_owned(),
    }
}

fn validate_request(
    outer_contract_version: u16,
    inner_contract_version: u16,
    request_id: &str,
) -> Result<(), RecruitingBoundaryError> {
    if outer_contract_version != CONTRACT_VERSION
        || inner_contract_version != CONTRACT_VERSION
        || request_id.is_empty()
        || request_id.len() > 128
        || !request_id.bytes().all(|byte| {
            byte.is_ascii_lowercase()
                || byte.is_ascii_digit()
                || matches!(byte, b'.' | b'_' | b':' | b'-')
        })
    {
        return Err(RecruitingBoundaryError::Validation);
    }
    Ok(())
}

fn request_hash(value: &impl Serialize) -> Result<String, RecruitingBoundaryError> {
    let bytes = serde_json::to_vec(value).map_err(|_| RecruitingBoundaryError::Validation)?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

fn valid_digest(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn encode(value: &impl Serialize) -> Result<serde_json::Value, RecruitingBoundaryError> {
    serde_json::to_value(value).map_err(|_| RecruitingBoundaryError::Validation)
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;
    use std::path::{Path, PathBuf};

    use serde_json::{Value, json};
    use sim_economy::initialize_production_economy;
    use sim_models::PlayerId;
    use sim_orchestrator::{
        CanonicalEntityId, CanonicalIdKind, DomainKind, PersistedSeasonBoundary,
        create_persisted_season_boundary_with_recruiting_and_economy,
    };
    use sim_programs::{DynastyMode, initialize_production_programs};
    use sim_world::SaveStore;

    use super::{
        CommitmentState, RecruitingBoundaryError, RecruitingCommand, default_page_limit,
        ensure_orchestration, execute, orchestration_record,
    };

    fn create_save(root: &tempfile::TempDir, name: &str, seed: u64) -> (PathBuf, String) {
        let path = root.path().join(name);
        let mut store = SaveStore::open(&path).expect("open generated save");
        let world = store
            .create_generated_world(seed, 2026)
            .expect("create generated save");
        let program_id = world.universe.programs[0].id.to_string();
        drop(store);
        (path, program_id)
    }

    fn run(path: &Path, kind: &str, request: Value) -> Value {
        run_result(path, kind, request).expect("execute recruiting command")
    }

    fn run_result(
        path: &Path,
        kind: &str,
        request: Value,
    ) -> Result<Value, RecruitingBoundaryError> {
        let command = serde_json::from_value::<RecruitingCommand>(json!({
            "kind": kind,
            "contractVersion": 1,
            "request": request,
        }))
        .expect("valid recruiting command");
        execute(command, path)
    }

    #[test]
    fn recruiting_lifecycle_commands_are_exposed_at_the_native_boundary() {
        let base = json!({
            "contractVersion": 1,
            "requestId": "lifecycle-command",
            "expectedRevision": 4,
            "expectedDigest": "a".repeat(64),
            "expectedCheckpointDigest": "b".repeat(64),
            "checkpointAction": "continue",
            "playerId": "player-001"
        });
        for (kind, additional) in [
            ("commit-prospect", json!({"level": "firm"})),
            ("sign-prospect", json!({})),
            ("enroll-prospect", json!({"season": 2027})),
        ] {
            let mut request = base.clone();
            request
                .as_object_mut()
                .expect("request object")
                .extend(additional.as_object().expect("additional object").clone());
            serde_json::from_value::<RecruitingCommand>(json!({
                "kind": kind,
                "contractVersion": 1,
                "request": request,
            }))
            .unwrap_or_else(|error| panic!("{kind} must parse: {error}"));
        }
    }

    fn initialize_economy(path: &Path, program_id: &str) -> (u64, String, String) {
        let mut store = SaveStore::open(path).expect("open save for economy");
        let world = store
            .load_world_snapshot()
            .expect("load world")
            .expect("world");
        let season = store
            .load_season_snapshot()
            .expect("load season")
            .expect("season");
        let previous = store
            .load_orchestration_checkpoint()
            .expect("load checkpoint")
            .expect("checkpoint");
        let program_id = sim_models::ProgramId::new(program_id).expect("valid program identifier");
        let economy = initialize_production_economy(&world, &season, &program_id)
            .expect("initialize economy");
        let hash = blake3::hash(b"recruiting-test-economy")
            .to_hex()
            .to_string();
        let persisted = store
            .initialize_economy_with_orchestration(
                "recruiting-test-economy",
                &hash,
                &previous.checkpoint_digest,
                economy,
                false,
                |world, season, recruiting, economy, previous| {
                    let boundary = create_persisted_season_boundary_with_recruiting_and_economy(
                        world,
                        season,
                        recruiting,
                        economy,
                        previous.sequence.saturating_add(1),
                        Some(previous.checkpoint_digest.clone()),
                    )
                    .map_err(|error| error.to_string())?;
                    orchestration_record("recruiting-test-economy", &boundary)
                        .map_err(|error| format!("{error:?}"))
                },
            )
            .expect("persist economy");
        (
            persisted.state.revision,
            persisted
                .state
                .authoritative_digest()
                .expect("economy digest"),
            persisted.checkpoint.checkpoint_digest,
        )
    }

    fn board(result: &Value) -> &Value {
        result.get("board").expect("board result")
    }

    fn mutation_request(board: &Value, request_id: &str, checkpoint_action: &str) -> Value {
        json!({
            "contractVersion": 1,
            "requestId": request_id,
            "expectedRevision": board["revision"],
            "expectedDigest": board["digest"],
            "expectedCheckpointDigest": board["checkpointDigest"],
            "checkpointAction": checkpoint_action,
        })
    }

    fn advance_request(board: &Value, request_id: &str, checkpoint_action: &str) -> Value {
        let mut request = mutation_request(board, request_id, checkpoint_action);
        let object = request.as_object_mut().expect("request object");
        object.insert(
            "expectedEconomyRevision".to_owned(),
            board["economyRevision"].clone(),
        );
        object.insert(
            "expectedEconomyDigest".to_owned(),
            board["economyDigest"].clone(),
        );
        request
    }

    fn with_player(mut request: Value, player_id: &str) -> Value {
        request
            .as_object_mut()
            .expect("request object")
            .insert("playerId".to_owned(), json!(player_id));
        request
    }

    #[test]
    fn programs_control_checkpoint_allows_recruiting_initialization_and_stays_composite() {
        let root = tempfile::tempdir().expect("temporary directory");
        let (path, program_id) = create_save(&root, "programs-then-recruiting.sqlite", 8_403);
        let mut store = SaveStore::open(&path).expect("open configured save");
        let save = store
            .load_authoritative_save_snapshot()
            .expect("load authoritative save");
        let season = store
            .load_season_snapshot()
            .expect("load season")
            .expect("season");
        let (_, root_checkpoint) =
            ensure_orchestration(&mut store, &save.world, &season, "programs-recruiting-root")
                .expect("initialize orchestration");
        let typed_program =
            sim_models::ProgramId::new(program_id.clone()).expect("valid program ID");
        let authority = initialize_production_programs(
            &save.world,
            &save.basketball,
            &typed_program,
            DynastyMode::CoachCareer,
        )
        .expect("initialize Programs authority");
        let request_hash = blake3::hash(b"configure-programs-before-recruiting")
            .to_hex()
            .to_string();
        let programs = store
            .initialize_programs_with_orchestration(
                "configure-programs-before-recruiting",
                &request_hash,
                &root_checkpoint.checkpoint_digest,
                authority,
                false,
            )
            .expect("persist Programs authority");
        let programs_checkpoint = store
            .load_orchestration_checkpoint()
            .expect("load Programs checkpoint")
            .expect("Programs checkpoint");
        let programs_boundary: PersistedSeasonBoundary =
            serde_json::from_str(&programs_checkpoint.payload_json)
                .expect("decode Programs checkpoint");
        sim_orchestrator::validate_persisted_season_boundary_with_programs(
            &programs_boundary,
            &save.world,
            &season,
            &programs.projection.index,
        )
        .unwrap_or_else(|error| panic!("Programs boundary validation failed: {error:?}"));
        drop(store);

        let initialized = run(
            &path,
            "initialize-recruiting",
            json!({
                "contractVersion": 1,
                "requestId": "recruiting-after-programs",
                "programId": program_id,
                "expectedCheckpointDigest": programs.checkpoint.checkpoint_digest,
                "checkpointAction": "continue",
            }),
        );
        assert_eq!(initialized["status"], json!("applied"));

        let reopened = SaveStore::open(&path).expect("reopen composite save");
        assert!(
            reopened
                .load_programs_index()
                .expect("load Programs")
                .is_some()
        );
        assert!(
            reopened
                .load_recruiting_state()
                .expect("load Recruiting")
                .is_some()
        );
        let checkpoint = reopened
            .load_orchestration_checkpoint()
            .expect("load checkpoint")
            .expect("checkpoint");
        let boundary: PersistedSeasonBoundary =
            serde_json::from_str(&checkpoint.payload_json).expect("decode composite boundary");
        for domain in [DomainKind::Recruiting, DomainKind::Programs] {
            let resume = boundary
                .domain_boundaries
                .iter()
                .find(|candidate| candidate.domain == domain)
                .expect("domain boundary");
            assert!(resume.state_reference.is_some());
            assert!(resume.blocker.is_none());
        }
        drop(reopened);
        crate::economy::execute_for_test(
            "initialize-economy",
            json!({
                "contractVersion": 1,
                "requestId": "programs-recruiting-budget",
                "programId": program_id,
                "expectedCheckpointDigest": checkpoint.checkpoint_digest,
                "checkpointAction": "continue",
            }),
            &path,
        )
        .expect("fund recruiting on a controlled program");
        let funded = run(
            &path,
            "load-recruiting-board",
            json!({
                "contractVersion": 1,
                "requestId": "programs-recruiting-load",
            }),
        );
        let request = advance_request(board(&funded), "programs-recruiting-week", "continue");
        let advanced = run(&path, "advance-recruiting-week", request.clone());
        assert_eq!(board(&advanced)["week"], json!(1));
        let replay = run(&path, "advance-recruiting-week", request);
        assert_eq!(replay["idempotentReplay"], json!(true));
        let reopened = SaveStore::open(&path).expect("reopen after manual week");
        let programs = reopened
            .load_programs_projection()
            .expect("Programs after manual week")
            .expect("Programs");
        assert_eq!(programs.index.day, 7);
        assert_eq!(programs.index.revision, 1);
        let loaded = run(
            &path,
            "load-recruiting-board",
            json!({
                "contractVersion": 1,
                "requestId": "programs-recruiting-reload",
            }),
        );
        assert_eq!(board(&advanced), board(&loaded));
    }

    #[test]
    fn production_board_is_deterministic_typed_and_boundary_sized() {
        let root = tempfile::tempdir().expect("temporary directory");
        let (first_path, first_program) = create_save(&root, "first.sqlite", 42);
        let (second_path, second_program) = create_save(&root, "second.sqlite", 42);
        let (third_path, third_program) = create_save(&root, "third.sqlite", 43);
        assert_eq!(first_program, second_program);

        let initialize = |program_id: &str| {
            json!({
                "contractVersion": 1,
                "requestId": "recruiting-initialize-1",
                "programId": program_id,
                "checkpointAction": "continue",
            })
        };
        let first = run(
            &first_path,
            "initialize-recruiting",
            initialize(&first_program),
        );
        let second = run(
            &second_path,
            "initialize-recruiting",
            initialize(&second_program),
        );
        let third = run(
            &third_path,
            "initialize-recruiting",
            initialize(&third_program),
        );
        let first_board = board(&first);
        let second_board = board(&second);
        let third_board = board(&third);

        // Scope and order the complete class before slicing the page.
        let transfer_centers = run(
            &first_path,
            "load-recruiting-board",
            json!({
                "contractVersion":1,"requestId":"query-transfer-centers","limit":3,
                "query":{"pool":"transfer-portal","position":"C","sort":"interest"}
            }),
        );
        let matched = board(&transfer_centers);
        let found = matched["prospects"].as_array().unwrap();
        assert_eq!(found.len(), 3);
        assert!(found.iter().all(|p| p["pool"] == "transfer-portal"
            && p["position"] == "C"
            && p["signingWeek"] == 4
            && p["topPriorities"].as_array().unwrap().len() == 1));
        assert!(
            found
                .iter()
                .any(|p| p["nationalRank"].as_u64().unwrap() > 20)
        );
        assert_eq!(
            matched["totalProspectCount"],
            first_board["totalProspectCount"]
        );
        assert!(matched["matchingCount"].as_u64().unwrap() > 3);
        assert_eq!(matched["classPlan"], first_board["classPlan"]);
        let rank = found[2]["nationalRank"].to_string();
        let by_rank = run(
            &first_path,
            "load-recruiting-board",
            json!({"contractVersion":1,"requestId":"find-by-rank","query":{"search":format!("#{rank}")}}),
        );
        assert_eq!(board(&by_rank)["matchingCount"], 1);
        assert!(
            board(&by_rank)["prospects"]
                .as_array()
                .unwrap()
                .iter()
                .any(|r| r["playerId"] == found[2]["playerId"])
        );
        for sort in ["points", "standing"] {
            let sorted = run(
                &first_path,
                "load-recruiting-board",
                json!({"contractVersion":1,"requestId":format!("reverse-{sort}"),"query":{"sort":sort,"reverse":true}}),
            );
            assert!(
                board(&sorted)["prospects"]
                    .as_array()
                    .unwrap()
                    .windows(2)
                    .all(|pair| {
                        if sort == "standing" {
                            pair[0]["standing"].as_u64() >= pair[1]["standing"].as_u64()
                        } else {
                            pair[0]["attentionThisWeek"].as_u64()
                                <= pair[1]["attentionThisWeek"].as_u64()
                        }
                    })
            );
        }
        for desk in ["commitments", "offers", "recap"] {
            let result = run(
                &first_path,
                "load-recruiting-board",
                json!({"contractVersion":1,"requestId":format!("query-{desk}"),"query":{"desk":desk}}),
            );
            assert_eq!(board(&result)["matchingCount"], 0);
            assert_eq!(board(&result)["prospects"], json!([]));
        }
        assert_eq!(first_board["digest"], second_board["digest"]);
        assert_eq!(first_board["prospects"], second_board["prospects"]);
        assert_ne!(
            first_board["digest"], third_board["digest"],
            "different save seeds must produce different recruiting states"
        );
        assert_eq!(
            first_board["prospects"]
                .as_array()
                .expect("prospect array")
                .len(),
            usize::from(default_page_limit())
        );
        assert!(
            first_board["totalProspectCount"]
                .as_u64()
                .expect("total prospect count")
                > 96
        );

        // A true national order need not put every pool on page one.
        let mut prospect_ids = BTreeSet::new();
        for prospect in first_board["prospects"].as_array().unwrap() {
            let player_id = prospect["playerId"].as_str().expect("player ID");
            assert!(player_id.starts_with("ply_r"));
            assert_eq!(player_id.len(), 21);
            assert!(prospect_ids.insert(player_id.to_owned()));
        }
        for pool in [
            "high-school",
            "international",
            "junior-college",
            "transfer-portal",
        ] {
            let signatures = |path: &std::path::Path| {
                let result = run(
                    path,
                    "load-recruiting-board",
                    json!({"contractVersion":1, "requestId":format!("pool-{pool}"),
                        "query":{"pool":pool, "sort":"overall"}}),
                );
                let rows = board(&result)["prospects"].as_array().unwrap();
                assert!(rows.iter().all(|p| p["pool"] == pool));
                assert!(
                    rows.windows(2)
                        .all(|pair| pair[0]["overallEstimate"].as_u64()
                            >= pair[1]["overallEstimate"].as_u64())
                );
                rows.iter()
                    .map(|p| {
                        format!(
                            "{}|{}|{}|{}",
                            p["firstName"], p["lastName"], p["originRegion"], p["overallEstimate"]
                        )
                    })
                    .collect::<BTreeSet<_>>()
            };
            let first = signatures(&first_path);
            assert!(first.len() > 1, "expected varied {pool} players");
            assert_ne!(first, signatures(&third_path));
        }

        let top = run(
            &first_path,
            "load-recruiting-board",
            json!({"contractVersion":1,"requestId":"top-picks","limit":5,
                "query":{"race":"recommended", "minStars":2, "maxMarketCents":100000000, "sort":"market"}}),
        );
        // The cap excludes the highest price group, leaving four picks
        // per position in each of the two remaining price groups.
        assert!(board(&top)["matchingCount"].as_u64().unwrap() <= 40);
        let picks = board(&top)["prospects"].as_array().unwrap();
        assert!(!picks.is_empty());
        assert!(picks.iter().all(|p| p["standing"].as_u64().unwrap() <= 3
            && p["stars"].as_u64().unwrap() >= 2
            && p["marketCents"].as_u64().unwrap() <= 100_000_000
            && p.get("committedTo").is_none()));
        assert!(
            picks
                .windows(2)
                .all(|pair| pair[0]["marketCents"].as_u64() <= pair[1]["marketCents"].as_u64())
        );
        assert_eq!(board(&top)["classPlan"], first_board["classPlan"]);
        let next = run(
            &first_path,
            "load-recruiting-board",
            json!({"contractVersion":1,"requestId":"top-picks-next","limit":5,
                "cursor":board(&top)["nextCursor"], "query":{"race":"recommended", "minStars":2, "maxMarketCents":100000000, "sort":"market"}}),
        );
        assert_eq!(board(&next)["matchingCount"], board(&top)["matchingCount"]);
        assert_eq!(board(&next)["offset"], 5);
        assert!(
            board(&next)["prospects"][0]["marketCents"].as_u64()
                >= picks.last().unwrap()["marketCents"].as_u64()
        );

        let first_store = SaveStore::open(&first_path).expect("reopen first save");
        let roster_player_ids = first_store
            .load_basketball_snapshot()
            .expect("load basketball")
            .expect("basketball exists")
            .players
            .into_iter()
            .map(|player| player.id.to_string())
            .collect::<BTreeSet<_>>();
        assert!(
            prospect_ids.is_disjoint(&roster_player_ids),
            "generated prospects must not collide with existing roster players"
        );
        assert!(
            prospect_ids
                .iter()
                .all(|player_id| player_id != &first_program),
            "prospects and programs must not share an identifier"
        );

        let checkpoint = first_store
            .load_orchestration_checkpoint()
            .expect("load orchestration")
            .expect("orchestration exists");
        let boundary: PersistedSeasonBoundary =
            serde_json::from_str(&checkpoint.payload_json).expect("decode boundary");
        for player_id in &prospect_ids {
            let typed = PlayerId::new(player_id.clone()).expect("typed recruiting player");
            assert_eq!(
                boundary
                    .id_registry
                    .resolve(
                        DomainKind::Recruiting,
                        "prospect",
                        player_id,
                        CanonicalIdKind::Player,
                    )
                    .expect("resolve recruiting prospect"),
                &CanonicalEntityId::Player(typed.clone())
            );
            assert_eq!(
                boundary
                    .id_registry
                    .source_for(
                        DomainKind::Recruiting,
                        "prospect",
                        &CanonicalEntityId::Player(typed),
                    )
                    .expect("reverse resolve recruiting prospect")
                    .raw_id,
                *player_id
            );
        }
        assert_eq!(first["blocker"]["code"], json!("economy-ledger-required"));
        let encoded_board = serde_json::to_string(first_board).expect("encode board");
        for hidden_key in [
            "\"truth\"",
            "\"currentAbility\"",
            "\"potential\"",
            "\"physicalProfile\"",
            "\"production\"",
            "\"competition\"",
            "\"immediateReadiness\"",
        ] {
            assert!(
                !encoded_board.contains(hidden_key),
                "native board leaked authority-only talent key {hidden_key}"
            );
        }
        assert!(
            serde_json::to_vec(&first)
                .expect("serialized boundary")
                .len()
                < 256 * 1024,
            "the paged full-universe recruiting response must fit the native JSON boundary"
        );
    }

    #[test]
    fn replacement_groups_survive_filtered_reads_and_pending_interest_is_private() {
        let root = tempfile::tempdir().unwrap();
        let (path, program) = create_save(&root, "class-plan.sqlite", 91);
        run(
            &path,
            "initialize-recruiting",
            json!({
                "contractVersion":1,"requestId":"plan-init","programId":program,"checkpointAction":"continue"
            }),
        );
        let read = |id: &str, limit: usize| {
            run(
                &path,
                "load-recruiting-board",
                json!({
                    "contractVersion":1,"requestId":id,"includeOutlook":true,"limit":limit,"query":{"desk":"targets"}
                }),
            )
        };
        let loaded = read("plan-initial", 100);
        let initial = board(&loaded);
        let roster_id = &initial["outlook"][0]["playerId"];
        assert!(roster_id.is_string());
        let first = &initial["prospects"][0];
        let second = &initial["prospects"][1];
        for school in first["topSchools"].as_array().unwrap() {
            if school["programId"] == program {
                assert_eq!(school["score"], first["interestScore"]);
            } else {
                assert_eq!(school["score"].as_i64().unwrap() % 50, 0);
            }
        }
        let assign = |b: &Value, id: &str, target: &Value, replacement: Value| {
            let mut request = mutation_request(b, id, "continue");
            request["playerId"] = target["playerId"].clone();
            request["priority"] = target["priority"].clone();
            request["replacement"] = replacement;
            run_result(&path, "set-board-priority", request)
        };
        assert!(
            assign(
                initial,
                "bad-link",
                first,
                json!({"playerId":second["playerId"]})
            )
            .is_err()
        );
        let link = json!({"playerId":roster_id});
        let one = assign(initial, "link-one", first, link.clone()).unwrap();
        let two = assign(board(&one), "link-two", second, link).unwrap();
        let filtered = read("plan-page", 1);
        let grouped = |result: &Value| {
            board(result)["planTargets"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|t| t["replacementFor"] == *roster_id)
                .count()
        };
        assert_eq!(grouped(&filtered), 2);
        assert_eq!(board(&two)["vacancies"], initial["vacancies"]);
        let mut request = mutation_request(board(&filtered), "plan-spend", "continue");
        request["playerId"] = first["playerId"].clone();
        request["points"] = json!(10);
        run(&path, "allocate-attention", request);
        let after = read("plan-after", 100);
        let pending = board(&after)["prospects"]
            .as_array()
            .unwrap()
            .iter()
            .find(|p| p["playerId"] == first["playerId"])
            .unwrap();
        assert_eq!(pending["interestScore"], first["interestScore"]);
        assert!(pending["pendingInterest"].as_i64().unwrap() > 0);
        assert_eq!(grouped(&after), 2);
        let cleared = assign(board(&after), "unlink", first, json!({})).unwrap();
        assert_eq!(grouped(&cleared), 1);
    }

    #[test]
    fn commands_replay_cancel_rollback_reopen_and_keep_offers_read_only() {
        let root = tempfile::tempdir().expect("temporary directory");
        let (path, program_id) = create_save(&root, "journey.sqlite", 91);
        let initialized = run(
            &path,
            "initialize-recruiting",
            json!({
                "contractVersion": 1,
                "requestId": "recruiting-initialize-journey",
                "programId": program_id,
                "checkpointAction": "continue",
            }),
        );
        let initial_board = board(&initialized);
        let prospects = initial_board["prospects"]
            .as_array()
            .expect("prospect array");
        let active_id = prospects
            .iter()
            .filter(|prospect| prospect["onBoard"] == json!(true))
            .max_by_key(|prospect| prospect["scoutingUncertainty"].as_u64().unwrap_or_default())
            .and_then(|prospect| prospect["playerId"].as_str())
            .expect("active prospect with scouting room")
            .to_owned();
        let full_board = run(
            &path,
            "load-recruiting-board",
            json!({
                "contractVersion": 1,
                "requestId": "recruiting-load-full-journey",
                "limit": 100,
            }),
        );
        let available_id = board(&full_board)["prospects"]
            .as_array()
            .expect("full prospect array")
            .iter()
            .find(|prospect| prospect["onBoard"] == json!(false))
            .and_then(|prospect| prospect["playerId"].as_str())
            .expect("available prospect")
            .to_owned();

        let blocked_offer = run(
            &path,
            "request-offer",
            with_player(
                mutation_request(initial_board, "recruiting-offer-1", "continue"),
                &active_id,
            ),
        );
        assert_eq!(blocked_offer["status"], json!("blocked"));
        assert_eq!(
            board(&blocked_offer),
            initial_board,
            "offer blocker must return a byte-equivalent authoritative board"
        );
        assert_eq!(
            board(&blocked_offer)["digest"],
            initial_board["digest"],
            "offer blocker must not mutate recruiting"
        );
        assert_eq!(
            board(&blocked_offer)["checkpointDigest"],
            initial_board["checkpointDigest"],
            "offer blocker must not append orchestration"
        );

        let cancelled = run(&path, "allocate-attention", {
            let mut request = with_player(
                mutation_request(initial_board, "recruiting-cancel-1", "cancel"),
                &active_id,
            );
            request
                .as_object_mut()
                .expect("request object")
                .insert("points".to_owned(), json!(5));
            request
        });
        assert_eq!(cancelled["status"], json!("cancelled"));
        assert_eq!(board(&cancelled)["digest"], initial_board["digest"]);

        let invalid_command = serde_json::from_value::<RecruitingCommand>(json!({
            "kind": "allocate-attention",
            "contractVersion": 1,
            "request": {
                "contractVersion": 1,
                "requestId": "recruiting-invalid-1",
                "expectedRevision": initial_board["revision"],
                "expectedDigest": initial_board["digest"],
                "expectedCheckpointDigest": initial_board["checkpointDigest"],
                "checkpointAction": "continue",
                "playerId": active_id,
                "points": 101,
            },
        }))
        .expect("parse boundary-valid command");
        assert!(matches!(
            execute(invalid_command, &path),
            Err(RecruitingBoundaryError::Validation)
        ));
        let after_invalid = run(
            &path,
            "load-recruiting-board",
            json!({
                "contractVersion": 1,
                "requestId": "recruiting-load-after-invalid",
            }),
        );
        assert_eq!(board(&after_invalid)["digest"], initial_board["digest"]);

        let scout_request = with_player(
            mutation_request(initial_board, "recruiting-scout-1", "continue"),
            &active_id,
        );
        let scouted = run(&path, "scout-prospect", scout_request.clone());
        assert_eq!(board(&scouted)["revision"], json!(1));
        let scouted_prospect = board(&scouted)["prospects"]
            .as_array()
            .expect("prospect array")
            .iter()
            .find(|prospect| prospect["playerId"] == json!(active_id))
            .expect("scouted prospect");
        let initial_prospect = prospects
            .iter()
            .find(|prospect| prospect["playerId"] == json!(active_id))
            .expect("initial prospect");
        assert!(
            scouted_prospect["scoutingUncertainty"]
                .as_u64()
                .expect("scouted uncertainty")
                < initial_prospect["scoutingUncertainty"]
                    .as_u64()
                    .expect("initial uncertainty")
        );
        let activity = |race: &str| {
            run(
                &path,
                "load-recruiting-board",
                json!({
                    "contractVersion": 1,
                    "requestId": format!("scout-filter-{}", race.to_ascii_lowercase()),
                    "query": {"desk": "targets", "race": race},
                    "limit": 1
                }),
            )
        };
        for race in ["workedOn", "spentThisWeek"] {
            let result = activity(race);
            assert_eq!(board(&result)["matchingCount"], 1);
            assert_eq!(board(&result)["prospects"][0]["playerId"], active_id);
        }
        let replay = run(&path, "scout-prospect", scout_request.clone());
        assert_eq!(replay["idempotentReplay"], json!(true));
        assert_eq!(board(&replay), board(&scouted));
        let conflicting_replay = serde_json::from_value::<RecruitingCommand>(json!({
            "kind": "scout-prospect",
            "contractVersion": 1,
            "request": with_player(scout_request, &available_id),
        }))
        .expect("boundary-valid conflicting replay");
        assert!(matches!(
            execute(conflicting_replay, &path),
            Err(RecruitingBoundaryError::Conflict)
        ));
        let after_conflicting_replay = run(
            &path,
            "load-recruiting-board",
            json!({
                "contractVersion": 1,
                "requestId": "recruiting-load-after-conflicting-replay",
            }),
        );
        assert_eq!(board(&after_conflicting_replay), board(&scouted));

        let prioritized = run(&path, "set-board-priority", {
            let mut request = with_player(
                mutation_request(board(&scouted), "recruiting-priority-1", "continue"),
                &active_id,
            );
            request
                .as_object_mut()
                .expect("request object")
                .insert("priority".to_owned(), json!("must-have"));
            request
        });
        let added = run(
            &path,
            "add-to-board",
            with_player(
                mutation_request(board(&prioritized), "recruiting-add-1", "continue"),
                &available_id,
            ),
        );
        let spent_before_remove = run(&path, "allocate-attention", {
            let mut request = with_player(
                mutation_request(
                    board(&added),
                    "recruiting-attention-before-remove-1",
                    "continue",
                ),
                &available_id,
            );
            request
                .as_object_mut()
                .expect("request object")
                .insert("points".to_owned(), json!(5));
            request
        });
        let removed = run(
            &path,
            "remove-from-board",
            with_player(
                mutation_request(
                    board(&spent_before_remove),
                    "recruiting-remove-1",
                    "continue",
                ),
                &available_id,
            ),
        );
        assert_eq!(
            board(&removed)["attentionUsed"],
            json!(10),
            "removing a target must not hide or refund attention already spent this week"
        );
        let attention = run(&path, "allocate-attention", {
            let mut request = with_player(
                mutation_request(board(&removed), "recruiting-attention-1", "continue"),
                &active_id,
            );
            request
                .as_object_mut()
                .expect("request object")
                .insert("points".to_owned(), json!(5));
            request["pitch"] = json!({"coach":"assistant","theme":"development"});
            request
        });
        assert_eq!(board(&attention)["attentionUsed"], json!(15));
        let target = board(&attention)["prospects"]
            .as_array()
            .unwrap()
            .iter()
            .find(|p| p["playerId"] == active_id)
            .unwrap();
        assert_eq!(target["pitch"]["theme"], "development");
        assert_eq!(target["pitch"]["coach"], "assistant");
        assert!(target["pitch"]["impact"].as_i64().unwrap() > 0);
        assert_eq!(target["topPriorities"].as_array().unwrap().len(), 3);

        let scheduled_week = board(&attention)["week"].as_u64().expect("recruiting week") + 1;
        let _scheduled = run(&path, "schedule-visit", {
            let mut request = with_player(
                mutation_request(board(&attention), "recruiting-schedule-1", "continue"),
                &active_id,
            );
            let object = request.as_object_mut().expect("request object");
            object.insert("visitId".to_owned(), json!("visit-campus-1"));
            object.insert("scheduledWeek".to_owned(), json!(scheduled_week));
            object.insert("themes".to_owned(), json!(["development", "playing-time"]));
            request
        });
        initialize_economy(&path, &program_id);
        let economy_backed = run(
            &path,
            "load-recruiting-board",
            json!({
                "contractVersion": 1,
                "requestId": "recruiting-load-before-advance-1",
            }),
        );
        let advanced = run(
            &path,
            "advance-recruiting-week",
            advance_request(board(&economy_backed), "recruiting-advance-1", "continue"),
        );
        assert_eq!(board(&advanced)["week"], json!(scheduled_week));
        assert_eq!(board(&economy_backed)["weekPlan"]["visitsDue"], 0);
        assert_eq!(board(&advanced)["weekPlan"]["visitsDue"], 1);
        assert_eq!(board(&advanced)["weekPlan"]["resetDay"], 14);
        assert_eq!(board(&activity("spentThisWeek"))["matchingCount"], 0);
        let previous = activity("workedOn");
        assert_eq!(board(&previous)["matchingCount"], 1);
        assert_eq!(board(&previous)["prospects"][0]["playerId"], active_id);
        let hidden = run(
            &path,
            "load-recruiting-board",
            json!({
                "contractVersion": 1, "requestId": "filtered-reminder", "limit": 1,
                "query": {"search":"zzzzzzzzzzzz"}
            }),
        );
        assert_eq!(board(&hidden)["weekPlan"], board(&advanced)["weekPlan"]);
        let completed = run(&path, "complete-visit", {
            let mut request = with_player(
                mutation_request(board(&advanced), "recruiting-complete-1", "continue"),
                &active_id,
            );
            request
                .as_object_mut()
                .expect("request object")
                .insert("visitId".to_owned(), json!("visit-campus-1"));
            request
        });

        let reopened = run(
            &path,
            "load-recruiting-board",
            json!({
                "contractVersion": 1,
                "requestId": "recruiting-reopen-1",
            }),
        );
        assert_eq!(board(&reopened), board(&completed));
        assert_eq!(board(&reopened)["weekPlan"]["visitsDue"], 0);
        let completed_prospect = board(&reopened)["prospects"]
            .as_array()
            .expect("prospect array")
            .iter()
            .find(|prospect| prospect["playerId"] == json!(active_id))
            .expect("completed prospect");
        assert_eq!(
            completed_prospect["completedVisits"][0]["visitId"],
            json!("visit-campus-1")
        );
        assert_eq!(
            completed_prospect["scheduledVisits"],
            json!([]),
            "completed visit leaves no duplicate scheduled record"
        );
    }

    #[test]
    fn recruiting_week_advance_cannot_cross_the_offseason_calendar_boundary() {
        let root = tempfile::tempdir().expect("temporary directory");
        let (path, program_id) = create_save(&root, "calendar-boundary.sqlite", 119);
        {
            let mut store = SaveStore::open(&path).expect("open generated save");
            let advanced = store
                .advance_season_days_cancelable(112, |_| false)
                .expect("advance near offseason boundary");
            assert_eq!(advanced.world.calendar.day_of_season, 112);
            assert_eq!(
                advanced.world.calendar.phase,
                sim_models::SeasonPhase::Offseason
            );
        }
        let _initialized = run(
            &path,
            "initialize-recruiting",
            json!({
                "contractVersion": 1,
                "requestId": "recruiting-calendar-initialize",
                "programId": program_id,
                "checkpointAction": "continue",
            }),
        );
        initialize_economy(&path, &program_id);
        let economy_backed = run(
            &path,
            "load-recruiting-board",
            json!({
                "contractVersion": 1,
                "requestId": "recruiting-calendar-economy-backed",
            }),
        );
        let cancelled = run(
            &path,
            "advance-recruiting-week",
            advance_request(
                board(&economy_backed),
                "recruiting-calendar-advance-cancelled",
                "cancel",
            ),
        );
        assert_eq!(cancelled["status"], json!("cancelled"));
        assert_eq!(
            board(&cancelled),
            board(&economy_backed),
            "cancelled weekly AI planning must be an exact no-op"
        );
        let allowed_request = advance_request(
            board(&economy_backed),
            "recruiting-calendar-advance-allowed",
            "continue",
        );
        let allowed = run(&path, "advance-recruiting-week", allowed_request.clone());
        assert_eq!(board(&allowed)["week"], json!(1));
        assert_eq!(board(&allowed)["phase"], json!("offseason"));
        let replay = run(&path, "advance-recruiting-week", allowed_request);
        assert_eq!(replay["idempotentReplay"], json!(true));
        assert_eq!(board(&replay), board(&allowed));

        let mut stale_economy = advance_request(
            board(&allowed),
            "recruiting-calendar-advance-stale-economy",
            "continue",
        );
        stale_economy
            .as_object_mut()
            .expect("advance request")
            .insert("expectedEconomyDigest".to_owned(), json!("0".repeat(64)));
        let stale_command = serde_json::from_value::<RecruitingCommand>(json!({
            "kind": "advance-recruiting-week",
            "contractVersion": 1,
            "request": stale_economy,
        }))
        .expect("boundary-valid stale economy command");
        assert!(matches!(
            execute(stale_command, &path),
            Err(RecruitingBoundaryError::Conflict)
        ));

        let rejected = serde_json::from_value::<RecruitingCommand>(json!({
            "kind": "advance-recruiting-week",
            "contractVersion": 1,
            "request": advance_request(
                board(&allowed),
                "recruiting-calendar-advance-rejected",
                "continue",
            ),
        }))
        .expect("boundary-valid calendar command");
        assert!(matches!(
            execute(rejected, &path),
            Err(RecruitingBoundaryError::Validation)
        ));
        let after_rejection = run(
            &path,
            "load-recruiting-board",
            json!({
                "contractVersion": 1,
                "requestId": "recruiting-calendar-after-rejection",
            }),
        );
        assert_eq!(
            board(&after_rejection),
            board(&allowed),
            "unsafe calendar advance must roll back recruiting, world, season, and orchestration"
        );
    }

    #[test]
    fn economy_backed_offer_is_atomic_replay_safe_and_rolls_back_failures() {
        let root = tempfile::tempdir().expect("temporary directory");
        let (path, program_id) = create_save(&root, "atomic-offer.sqlite", 131);
        run(
            &path,
            "initialize-recruiting",
            json!({
                "contractVersion": 1,
                "requestId": "atomic-offer-recruiting-init",
                "programId": program_id,
                "checkpointAction": "continue",
            }),
        );
        let (economy_revision, economy_digest, _) = initialize_economy(&path, &program_id);
        let loaded = run(
            &path,
            "load-recruiting-board",
            json!({
                "contractVersion": 1,
                "requestId": "atomic-offer-load",
            }),
        );
        assert!(loaded.get("blocker").is_none());
        let loaded_board = board(&loaded);
        let active_ids = loaded_board["prospects"]
            .as_array()
            .expect("prospects")
            .iter()
            .filter(|prospect| prospect["onBoard"] == json!(true))
            .filter_map(|prospect| prospect["playerId"].as_str())
            .take(3)
            .map(str::to_owned)
            .collect::<Vec<_>>();
        assert_eq!(active_ids.len(), 3);

        let build_offer = |base: Value,
                           player_id: &str,
                           agreement_id: &str,
                           economy_revision: u64,
                           economy_digest: &str,
                           annual: i64| {
            let mut request = with_player(base, player_id);
            let object = request.as_object_mut().expect("offer request");
            object.insert(
                "expectedEconomyRevision".to_owned(),
                json!(economy_revision),
            );
            object.insert("expectedEconomyDigest".to_owned(), json!(economy_digest));
            object.insert(
                "offer".to_owned(),
                json!({
                    "agreementId": agreement_id,
                    "institutionalAnnual": [annual, annual],
                    "collectiveAnnual": [annual / 2, annual / 2],
                    "estimatedIndependentEndorsement": 2_500_000,
                    "courtRole": "corner-shooter",
                    "expectedRole": "starter",
                    "playingTimeLow": 24,
                    "playingTimeHigh": 32,
                    "purpose": "acquisition",
                    "guaranteed": true,
                    "buyout": {
                        "kind": "remaining-percent",
                        "basisPoints": 2500
                    },
                    "coachChangeClause": {
                        "kind": "none"
                    }
                }),
            );
            request
        };

        let low = build_offer(
            mutation_request(loaded_board, "atomic-offer-below-floor", "continue"),
            &active_ids[0],
            "agreement-low",
            economy_revision,
            &economy_digest,
            100,
        );
        assert!(run_result(&path, "request-offer", low).is_err());
        // The same recruiting and economy revisions must still be usable.
        let applied_request = build_offer(
            mutation_request(loaded_board, "atomic-offer-apply", "continue"),
            &active_ids[0],
            "agreement-atomic-1",
            economy_revision,
            &economy_digest,
            170_000_000,
        );
        let applied = run(&path, "request-offer", applied_request.clone());
        assert_eq!(applied["status"], json!("applied"));
        assert!(applied.get("blocker").is_none());
        assert_eq!(
            board(&applied)["revision"],
            json!(loaded_board["revision"].as_u64().expect("revision") + 1)
        );

        assert_eq!(board(&applied)["reservedCents"], 85_000_000);
        assert_eq!(
            board(&applied)["availableCents"].as_i64().unwrap(),
            loaded_board["availableCents"].as_i64().unwrap() - 85_000_000
        );
        let prospect = |result: &Value| {
            board(result)["prospects"]
                .as_array()
                .expect("prospects")
                .iter()
                .find(|row| row["playerId"] == active_ids[0])
                .expect("offered prospect")
                .clone()
        };
        assert_eq!(prospect(&applied)["hasOffer"], json!(true));
        let worked = run(
            &path,
            "load-recruiting-board",
            json!({
                "contractVersion": 1, "requestId": "offer-activity",
                "query": {"race": "workedOn"}
            }),
        );
        assert_eq!(board(&worked)["matchingCount"], 1);
        assert_eq!(board(&worked)["prospects"][0]["playerId"], active_ids[0]);
        assert_eq!(board(&worked)["prospects"][0]["attentionThisWeek"], 0);
        assert_eq!(prospect(&applied)["offer"]["courtRole"], "corner-shooter");
        assert_eq!(
            prospect(&applied)["marketCents"].as_u64(),
            prospect(&applied)["minimumCents"].as_u64().map(|m| m * 2)
        );
        assert_eq!(
            prospect(&applied)["roleOptions"].as_array().unwrap().len(),
            8
        );
        assert!(prospect(&applied).get("committedProgramId").is_none());
        let replay = run(&path, "request-offer", applied_request.clone());
        assert_eq!(replay["idempotentReplay"], json!(true));
        assert_eq!(board(&replay), board(&applied));

        let mut changed_replay = applied_request;
        changed_replay["offer"]["institutionalAnnual"] = json!([175_000_000, 170_000_000]);
        assert!(matches!(
            run_result(&path, "request-offer", changed_replay),
            Err(RecruitingBoundaryError::Conflict)
        ));

        let store = SaveStore::open(&path).expect("reopen after atomic offer");
        let recruiting = store
            .load_recruiting_state()
            .expect("load recruiting")
            .expect("recruiting");
        let economy = store
            .load_economy_state()
            .expect("load economy")
            .expect("economy");
        let checkpoint = store
            .load_orchestration_checkpoint()
            .expect("load checkpoint")
            .expect("checkpoint");
        assert!(
            recruiting.prospects[&active_ids[0]].courtships[&program_id]
                .offer
                .is_some()
        );
        let pending = &economy.agreements["agreement-atomic-1"];
        assert_eq!(pending.status, sim_economy::AgreementStatus::Offered);
        assert_eq!(pending.start_season, 2027);
        // Android code 10 recorded the guarantee as active in the current
        // season, before the prospect had accepted. It still belongs in
        // Offers but cannot be withdrawn or charged to the incoming budget.
        let mut legacy = economy.clone();
        let mut guarantee = pending.clone();
        guarantee.start_season = 2026;
        legacy
            .apply_plan(&sim_economy::EconomyPlan {
                schema_version: sim_economy::ECONOMY_SCHEMA_VERSION,
                actions: vec![
                    sim_economy::EconomyAction::WithdrawRecruitingOffer {
                        program_id: guarantee.program_id.clone(),
                        player_id: guarantee.player_id.clone(),
                    },
                    sim_economy::EconomyAction::SignAgreement {
                        agreement: guarantee,
                        purpose: sim_economy::BudgetPurpose::Acquisition,
                    },
                ],
            })
            .expect("record the funded guarantee and its liability");
        let world = store.load_world_snapshot().unwrap().unwrap();
        for (filter, field) in [("market", "marketCents"), ("minimum", "minimumCents")] {
            let result = run(
                &path,
                "load-recruiting-board",
                json!({
                    "contractVersion":1, "requestId":format!("affordable-{filter}"),
                    "query":{"affordable":filter,"race":"untargeted","sort":"market","reverse":true}
                }),
            );
            let page = board(&result);
            let rows = page["prospects"].as_array().unwrap();
            assert!(!rows.is_empty());
            assert!(
                rows.iter()
                    .all(|p| p[field].as_u64() <= page["availableCents"].as_u64()
                        && p["onBoard"] == false)
            );
        }
        let view = super::build_board_page(
            &recruiting,
            &world,
            &checkpoint,
            Some(&legacy),
            None,
            20,
            &super::BoardQuery {
                desk: Some("offers".into()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(view.matching_count, 1);
        assert_eq!(view.reserved_cents, 0);
        let row = &view.prospects[0];
        assert!(row.has_offer);
        assert_eq!(row.player_id, active_ids[0]);
        let terms = row.offer.as_ref().unwrap();
        assert!(!terms.pending);
        assert_eq!(terms.guaranteed_season, Some(2026));
        assert_eq!(terms.annual_cents, 255_000_000);

        assert_eq!(
            economy.recruiting_budget(&program_id).unwrap().1,
            85_000_000
        );
        assert_eq!(
            recruiting.prospects[&active_ids[0]].courtships[&program_id]
                .promises
                .len(),
            2
        );
        let recruiting_digest = recruiting
            .authoritative_digest()
            .expect("recruiting digest");
        let economy_digest = economy.authoritative_digest().expect("economy digest");
        let economy_revision = economy.revision;
        drop(store);

        let cancelled_request = build_offer(
            mutation_request(board(&applied), "atomic-offer-cancel", "cancel"),
            &active_ids[1],
            "agreement-atomic-cancel",
            economy_revision,
            &economy_digest,
            170_000_000,
        );
        let cancelled = run(&path, "request-offer", cancelled_request);
        assert_eq!(cancelled["status"], json!("cancelled"));
        assert_eq!(board(&cancelled), board(&applied));

        let stale_economy_digest = "0".repeat(64);
        let stale_economy_request = build_offer(
            mutation_request(board(&applied), "atomic-offer-stale-economy", "continue"),
            &active_ids[1],
            "agreement-atomic-stale-economy",
            economy_revision.saturating_sub(1),
            &stale_economy_digest,
            170_000_000,
        );
        assert!(matches!(
            run_result(&path, "request-offer", stale_economy_request),
            Err(RecruitingBoundaryError::Conflict)
        ));

        let unaffordable_request = build_offer(
            mutation_request(board(&applied), "atomic-offer-unaffordable", "continue"),
            &active_ids[2],
            "agreement-atomic-unaffordable",
            economy_revision,
            &economy_digest,
            900_000_000_000,
        );
        assert!(matches!(
            run_result(&path, "request-offer", unaffordable_request),
            Err(RecruitingBoundaryError::Validation)
        ));
        let reopened = SaveStore::open(&path).expect("reopen after rejected offer");
        let after_recruiting = reopened
            .load_recruiting_state()
            .expect("load recruiting")
            .expect("recruiting");
        let after_economy = reopened
            .load_economy_state()
            .expect("load economy")
            .expect("economy");
        let after_checkpoint = reopened
            .load_orchestration_checkpoint()
            .expect("load checkpoint")
            .expect("checkpoint");
        assert_eq!(
            after_recruiting
                .authoritative_digest()
                .expect("recruiting digest"),
            recruiting_digest
        );
        assert_eq!(
            after_economy
                .authoritative_digest()
                .expect("economy digest"),
            economy_digest
        );
        assert_eq!(after_checkpoint, checkpoint);
        drop(reopened);

        let mut withdraw = with_player(
            mutation_request(board(&applied), "atomic-offer-withdraw", "continue"),
            &active_ids[0],
        );
        withdraw["withdraw"] = json!(true);
        withdraw["expectedEconomyRevision"] = json!(economy_revision);
        withdraw["expectedEconomyDigest"] = json!(economy_digest);
        let withdrawn = run(&path, "request-offer", withdraw.clone());
        let replay = run(&path, "request-offer", withdraw);
        assert_eq!(replay["idempotentReplay"], json!(true));
        assert_eq!(board(&withdrawn), board(&replay));
        let store = SaveStore::open(&path).expect("withdrawal reopen");
        let released = store.load_economy_state().unwrap().unwrap();
        assert!(!released.agreements.contains_key("agreement-atomic-1"));
        assert_eq!(released.recruiting_budget(&program_id).unwrap().1, 0);
        let board_state = store.load_recruiting_state().unwrap().unwrap();
        let courtship = &board_state.prospects[&active_ids[0]].courtships[&program_id];
        assert!(courtship.offer.is_none() && courtship.promises.is_empty());
        drop(store);
        let reoffer = build_offer(
            mutation_request(board(&withdrawn), "atomic-reoffer", "continue"),
            &active_ids[0],
            "agreement-atomic-1",
            released.revision,
            &released.authoritative_digest().unwrap(),
            170_000_000,
        );
        let reapplied = run(&path, "request-offer", reoffer);
        let mut commit_request = with_player(
            mutation_request(
                board(&reapplied),
                "atomic-offer-commit-prospect",
                "continue",
            ),
            &active_ids[0],
        );
        commit_request
            .as_object_mut()
            .expect("commit request")
            .insert("level".to_owned(), json!("firm"));
        let committed = run(&path, "commit-prospect", commit_request);
        assert_eq!(
            prospect(&committed)["committedProgramId"],
            json!(program_id)
        );
        let signed = run(
            &path,
            "sign-prospect",
            with_player(
                mutation_request(board(&committed), "atomic-offer-sign-prospect", "continue"),
                &active_ids[0],
            ),
        );
        let mut enroll_request = with_player(
            mutation_request(board(&signed), "atomic-offer-enroll-prospect", "continue"),
            &active_ids[0],
        );
        enroll_request
            .as_object_mut()
            .expect("enroll request")
            .insert("season".to_owned(), json!(2027));
        let enrolled = run(&path, "enroll-prospect", enroll_request);
        assert_eq!(enrolled["status"], json!("applied"));
        let lifecycle_store = SaveStore::open(&path).expect("reopen after lifecycle");
        let signed_economy = lifecycle_store.load_economy_state().unwrap().unwrap();
        let signed_agreement = &signed_economy.agreements["agreement-atomic-1"];
        assert_eq!(
            signed_agreement.status,
            sim_economy::AgreementStatus::Active
        );
        assert_eq!(signed_agreement.terms, pending.terms);
        assert_eq!(signed_economy.recruiting_budget(&program_id).unwrap().1, 0);
        let lifecycle_state = lifecycle_store
            .load_recruiting_state()
            .expect("load lifecycle recruiting")
            .expect("recruiting");
        assert!(matches!(
            &lifecycle_state.prospects[&active_ids[0]].commitment,
            CommitmentState::Enrolled {
                program_id: enrolled_program,
                enrolled_season: 2027,
            } if enrolled_program == &program_id
        ));
    }

    #[test]
    fn offseason_cadence_gives_150_attention_and_closes_week_plan_outside_offseason() {
        let root = tempfile::tempdir().expect("temporary directory");
        let (path, program_id) = create_save(&root, "offseason-only-cadence.sqlite", 141);
        let initialized = run(
            &path,
            "initialize-recruiting",
            json!({
                "contractVersion": 1,
                "requestId": "offseason-cadence-init",
                "programId": program_id,
                "checkpointAction": "continue",
            }),
        );
        let initial_board = board(&initialized);
        assert_eq!(initial_board["weeklyAttentionBudget"], json!(150));
        assert_eq!(initial_board["weekPlan"]["open"], json!(true));

        let advance_raw = crate::dynasty::run(
            &serde_json::to_string(&json!({
                "kind": "advance-calendar",
                "contractVersion": 1,
                "request": {
                    "contractVersion": 1,
                    "requestId": "offseason-cadence-advance-to-preseason",
                    "programId": program_id,
                }
            }))
            .expect("serialize advance-calendar"),
            path.to_str().expect("database path"),
        )
        .expect("advance calendar to preseason");
        let advance_response: serde_json::Value =
            serde_json::from_str(&advance_raw).expect("parse advance-calendar response");
        assert_eq!(advance_response["ok"], json!(true));
        assert_eq!(advance_response["result"]["toDay"], json!(120));

        let in_season = run(
            &path,
            "load-recruiting-board",
            json!({
                "contractVersion": 1,
                "requestId": "offseason-cadence-in-season",
            }),
        );
        assert_eq!(board(&in_season)["phase"], json!("preseason"));
        assert_eq!(board(&in_season)["weekPlan"]["open"], json!(false));
        assert_eq!(board(&in_season)["canAdvanceWeek"], json!(false));
    }
}
