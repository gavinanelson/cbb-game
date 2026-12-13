use std::collections::BTreeMap;
use std::collections::BTreeSet;
use std::path::Path;

use crate::Result as BoundaryResult;
#[cfg(not(target_os = "android"))]
use napi::{Env, Task, bindgen_prelude::AsyncTask};
#[cfg(not(target_os = "android"))]
use napi_derive::napi;
use serde::{Deserialize, Serialize};
use sim_careers::{
    CAREERS_SCHEMA_VERSION, CareerCalendar, CareerHistoryRecord, CareersAction,
    CareersActionResult, CareersAuthorityMode, DraftState, EligibilityState, FinancialTermsQuote,
    MockDraftEvaluation, PortalContact, PortalIntent, PortalOffer, PortalState,
    RetentionActionKind, RetentionProposal, ReturnClearanceQuote, TransferRiskEvaluation,
    TransferRiskTier, initialize_production_careers, production_draft_inputs,
};
use sim_economy::{
    AgreementStatus, AgreementTerms, BuyoutClause, CoachChangeClause, ECONOMY_SCHEMA_VERSION,
    PlayerCompensationAgreement, PortalOfferAuthorizationRequest,
};
use sim_orchestrator::{
    CAREERS_UNINTEGRATED_BLOCKER, DomainKind, PersistedSeasonBoundary,
    advance_persisted_careers_boundary, attach_persisted_economy_boundary, careers_state_reference,
    persisted_season_boundary_digest,
};
use sim_storage::DatabaseLease;
use sim_world::{
    CareersAuthorityIndex, CareersLoadedPlayer, CareersPersistenceResult,
    OrchestrationCheckpointRecord, PersistenceError, PortalOfferPublication,
    PortalTransferAcceptance, SaveStore, basketball_snapshot_digest,
    classify_careers_action_for_persistence,
};

use crate::{boundary_error, validate_database_path, validate_json_size};

const CONTRACT_VERSION: u16 = 1;
const ATOMIC_AUTHORITY_COPY: &str = "This decision is unavailable until its Basketball and Economy authorities can commit atomically.";

#[cfg(not(target_os = "android"))]
#[napi(js_name = "executeCareersCommand")]
pub fn execute_careers_command(
    input_json: String,
    database_path: String,
) -> AsyncTask<ExecuteCareersTask> {
    AsyncTask::new(ExecuteCareersTask {
        input_json,
        database_path,
    })
}

#[cfg(not(target_os = "android"))]
pub struct ExecuteCareersTask {
    input_json: String,
    database_path: String,
}

#[cfg(not(target_os = "android"))]
impl Task for ExecuteCareersTask {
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
    let command = serde_json::from_str::<CareersCommand>(input_json)
        .map_err(|error| boundary_error("Invalid Careers command", error))?;
    let _lease = DatabaseLease::acquire_authorized(Path::new(database_path))
        .map_err(|error| boundary_error("Could not lease save database", error))?;
    let response = match execute(command, Path::new(database_path)) {
        Ok(result) => NativeOutcome::success(result),
        Err(error) => NativeOutcome::failure(error.code(), error.message(), error.retryable()),
    };
    let output = serde_json::to_string(&response)
        .map_err(|error| boundary_error("Could not encode Careers result", error))?;
    validate_json_size(&output)?;
    Ok(output)
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
enum CareersCommand {
    InitializeCareers {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: InitializeRequest,
    },
    LoadCareers {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: LoadRequest,
    },
    EvaluateTransferRisk {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: RiskRequest,
    },
    ApplyCareersAction {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: Box<MutationRequest>,
    },
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
enum CheckpointAction {
    Continue,
    Cancel,
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
enum AuthorityMode {
    Program,
    CoachCareer,
}

impl From<AuthorityMode> for CareersAuthorityMode {
    fn from(value: AuthorityMode) -> Self {
        match value {
            AuthorityMode::Program => Self::Program,
            AuthorityMode::CoachCareer => Self::CoachCareer,
        }
    }
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct InitializeRequest {
    contract_version: u16,
    request_id: String,
    program_id: String,
    authority_mode: AuthorityMode,
    expected_checkpoint_digest: String,
    checkpoint_action: CheckpointAction,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct LoadRequest {
    contract_version: u16,
    request_id: String,
    player_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RiskRequest {
    contract_version: u16,
    request_id: String,
    player_id: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct MutationRequest {
    contract_version: u16,
    request_id: String,
    expected_revision: u64,
    expected_player_revision: u64,
    checkpoint_action: CheckpointAction,
    action: PublicCareersAction,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case", tag = "action", deny_unknown_fields)]
enum PublicCareersAction {
    UpdateMockDraft {
        action_id: String,
        player_id: String,
        evaluation_id: String,
    },
    ApplyRetention {
        action_id: String,
        player_id: String,
        kind: PublicRetentionKind,
        quality: u16,
        attention_cost: u16,
    },
    ResolvePortalChoice {
        action_id: String,
        player_id: String,
    },
    EnterPortal {
        action_id: String,
        player_id: String,
        intent: PublicPortalIntent,
    },
    ReturnToOriginalProgram {
        action_id: String,
        player_id: String,
    },
    PublishPortalOffer {
        action_id: String,
        player_id: String,
    },
    AcceptPortalOffer {
        action_id: String,
        player_id: String,
        offer_id: String,
    },
    DeclareForDraft {
        action_id: String,
        player_id: String,
        preserve_eligibility: bool,
    },
    WithdrawFromDraft {
        action_id: String,
        player_id: String,
    },
    FinalizeDraftDeclaration {
        action_id: String,
        player_id: String,
    },
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
enum PublicRetentionKind {
    DiscussRolePath,
    ClarifyDevelopmentPlan,
    AddCoachChangeProtection,
    OfferLeadershipRole,
    PresentDraftFeedback,
    ResolveConflict,
}

impl From<PublicRetentionKind> for RetentionActionKind {
    fn from(value: PublicRetentionKind) -> Self {
        match value {
            PublicRetentionKind::DiscussRolePath => Self::DiscussRolePath,
            PublicRetentionKind::ClarifyDevelopmentPlan => Self::ClarifyDevelopmentPlan,
            PublicRetentionKind::AddCoachChangeProtection => Self::AddCoachChangeProtection,
            PublicRetentionKind::OfferLeadershipRole => Self::OfferLeadershipRole,
            PublicRetentionKind::PresentDraftFeedback => Self::PresentDraftFeedback,
            PublicRetentionKind::ResolveConflict => Self::ResolveConflict,
        }
    }
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
enum PublicPortalIntent {
    ExploreWithReturnPossible,
    IntendsToLeave,
}

impl From<PublicPortalIntent> for PortalIntent {
    fn from(value: PublicPortalIntent) -> Self {
        match value {
            PublicPortalIntent::ExploreWithReturnPossible => Self::ExploreWithReturnPossible,
            PublicPortalIntent::IntendsToLeave => Self::IntendsToLeave,
        }
    }
}

impl PublicCareersAction {
    fn action_id(&self) -> &str {
        match self {
            Self::UpdateMockDraft { action_id, .. }
            | Self::ApplyRetention { action_id, .. }
            | Self::ResolvePortalChoice { action_id, .. }
            | Self::EnterPortal { action_id, .. }
            | Self::ReturnToOriginalProgram { action_id, .. }
            | Self::PublishPortalOffer { action_id, .. }
            | Self::AcceptPortalOffer { action_id, .. }
            | Self::DeclareForDraft { action_id, .. }
            | Self::WithdrawFromDraft { action_id, .. }
            | Self::FinalizeDraftDeclaration { action_id, .. } => action_id,
        }
    }

    fn player_id(&self) -> &str {
        match self {
            Self::UpdateMockDraft { player_id, .. }
            | Self::ApplyRetention { player_id, .. }
            | Self::ResolvePortalChoice { player_id, .. }
            | Self::EnterPortal { player_id, .. }
            | Self::ReturnToOriginalProgram { player_id, .. }
            | Self::PublishPortalOffer { player_id, .. }
            | Self::AcceptPortalOffer { player_id, .. }
            | Self::DeclareForDraft { player_id, .. }
            | Self::WithdrawFromDraft { player_id, .. }
            | Self::FinalizeDraftDeclaration { player_id, .. } => player_id,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeOutcome {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    result: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<NativeError>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeError {
    code: &'static str,
    message: &'static str,
    retryable: bool,
}

impl NativeOutcome {
    fn success(result: serde_json::Value) -> Self {
        Self {
            ok: true,
            result: Some(result),
            error: None,
        }
    }

    const fn failure(code: &'static str, message: &'static str, retryable: bool) -> Self {
        Self {
            ok: false,
            result: None,
            error: Some(NativeError {
                code,
                message,
                retryable,
            }),
        }
    }
}

#[derive(Debug)]
enum CareersBoundaryError {
    NotFound,
    Conflict,
    Validation,
    Cancelled,
    AtomicAuthorityUnavailable,
    FutureSchema,
    Native,
}

impl CareersBoundaryError {
    const fn code(&self) -> &'static str {
        match self {
            Self::NotFound => "not-found",
            Self::Conflict => "conflict",
            Self::Validation => "validation-failed",
            Self::Cancelled => "cancelled",
            Self::AtomicAuthorityUnavailable => "atomic-authority-unavailable",
            Self::FutureSchema => "future-schema",
            Self::Native => "native-failure",
        }
    }

    const fn message(&self) -> &'static str {
        match self {
            Self::AtomicAuthorityUnavailable => ATOMIC_AUTHORITY_COPY,
            Self::NotFound => "Careers data is not initialized for this save.",
            Self::Conflict => "Careers changed before this command could be applied.",
            Self::Validation => "The Careers command failed validation.",
            Self::Cancelled => "The Careers command was cancelled.",
            Self::FutureSchema => "This save uses a newer Careers schema.",
            Self::Native => "The Careers command failed.",
        }
    }

    const fn retryable(&self) -> bool {
        matches!(self, Self::Conflict)
    }
}

impl From<PersistenceError> for CareersBoundaryError {
    fn from(error: PersistenceError) -> Self {
        match error {
            PersistenceError::WorldNotFound
            | PersistenceError::SeasonNotFound
            | PersistenceError::BasketballNotFound
            | PersistenceError::OrchestrationNotFound
            | PersistenceError::CareersNotFound => Self::NotFound,
            PersistenceError::FutureSchema(_) => Self::FutureSchema,
            PersistenceError::CareersRevisionConflict
            | PersistenceError::CareersRequestConflict
            | PersistenceError::EconomyRevisionConflict
            | PersistenceError::EconomyRequestConflict
            | PersistenceError::BasketballRevisionConflict
            | PersistenceError::OrchestrationRevisionConflict
            | PersistenceError::CareersAlreadyExists => Self::Conflict,
            PersistenceError::CareersAtomicAuthorityUnavailable(_) => {
                Self::AtomicAuthorityUnavailable
            }
            PersistenceError::CareersCancelled => Self::Cancelled,
            PersistenceError::InvalidCareersState(_)
            | PersistenceError::InvalidEconomyState(_)
            | PersistenceError::InvalidOrchestrationBoundary(_)
            | PersistenceError::CareersDigestMismatch
            | PersistenceError::EconomyDigestMismatch
            | PersistenceError::BasketballDigestMismatch => Self::Validation,
            _ => Self::Native,
        }
    }
}

impl From<serde_json::Error> for CareersBoundaryError {
    fn from(_: serde_json::Error) -> Self {
        Self::Validation
    }
}

fn execute(
    command: CareersCommand,
    database_path: &Path,
) -> Result<serde_json::Value, CareersBoundaryError> {
    match command {
        CareersCommand::InitializeCareers {
            contract_version,
            request,
        } => initialize(contract_version, request, database_path),
        CareersCommand::LoadCareers {
            contract_version,
            request,
        } => load(contract_version, request, database_path),
        CareersCommand::EvaluateTransferRisk {
            contract_version,
            request,
        } => evaluate_risk(contract_version, request, database_path),
        CareersCommand::ApplyCareersAction {
            contract_version,
            request,
        } => apply_action(contract_version, *request, database_path),
    }
}

#[cfg(test)]
pub(crate) fn execute_for_test(
    kind: &str,
    request: serde_json::Value,
    database_path: &Path,
) -> Result<serde_json::Value, String> {
    let command = serde_json::from_value::<CareersCommand>(serde_json::json!({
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
) -> Result<serde_json::Value, CareersBoundaryError> {
    validate_request(
        contract_version,
        request.contract_version,
        &request.request_id,
    )?;
    if !valid_digest(&request.expected_checkpoint_digest) {
        return Err(CareersBoundaryError::Validation);
    }
    let mut store = SaveStore::open(database_path)?;
    let world = store
        .load_world_snapshot()?
        .ok_or(CareersBoundaryError::NotFound)?;
    let basketball = store
        .load_basketball_snapshot()?
        .ok_or(CareersBoundaryError::NotFound)?;
    let program_id = sim_models::ProgramId::new(request.program_id.clone())
        .map_err(|_| CareersBoundaryError::Validation)?;
    let authority = initialize_production_careers(
        &world,
        &basketball,
        &program_id,
        request.authority_mode.into(),
    )
    .map_err(|_| CareersBoundaryError::Validation)?;
    let request_hash = request_hash(&request)?;
    let request_id = request.request_id.clone();
    let cancelled = matches!(request.checkpoint_action, CheckpointAction::Cancel);
    let persisted = store.initialize_careers_with_orchestration(
        &request.request_id,
        &request_hash,
        &request.expected_checkpoint_digest,
        authority,
        cancelled,
        move |careers, previous| build_checkpoint(&request_id, careers, previous),
    );
    if cancelled {
        if !matches!(persisted, Err(PersistenceError::CareersCancelled))
            || store.load_careers_index()?.is_some()
        {
            return Err(CareersBoundaryError::Native);
        }
        return encode(&CareersCommandResult {
            contract_version: CONTRACT_VERSION,
            request_id: request.request_id,
            status: CommandStatus::Cancelled,
            idempotent_replay: false,
            careers: None,
            risk: None,
            action_result: None,
        });
    }
    encode_persisted(request.request_id, persisted?)
}

fn load(
    contract_version: u16,
    request: LoadRequest,
    database_path: &Path,
) -> Result<serde_json::Value, CareersBoundaryError> {
    validate_request(
        contract_version,
        request.contract_version,
        &request.request_id,
    )?;
    let mut store = SaveStore::open(database_path)?;
    let index = store
        .load_careers_index()?
        .ok_or(CareersBoundaryError::NotFound)?;
    let player = request
        .player_id
        .as_deref()
        .map(|player_id| store.load_careers_player(player_id))
        .transpose()?
        .flatten();
    if request.player_id.is_some() && player.is_none() {
        return Err(CareersBoundaryError::NotFound);
    }
    let checkpoint = load_or_repair_boundary(&mut store, &index)?;
    let canonical_day = store
        .load_world_snapshot()?
        .ok_or(CareersBoundaryError::NotFound)?
        .calendar
        .day_of_season;
    encode(&CareersCommandResult {
        contract_version: CONTRACT_VERSION,
        request_id: request.request_id,
        status: CommandStatus::Loaded,
        idempotent_replay: false,
        careers: Some(build_view(index, player, &checkpoint, Some(canonical_day))),
        risk: None,
        action_result: None,
    })
}

fn evaluate_risk(
    contract_version: u16,
    request: RiskRequest,
    database_path: &Path,
) -> Result<serde_json::Value, CareersBoundaryError> {
    validate_request(
        contract_version,
        request.contract_version,
        &request.request_id,
    )?;
    let store = SaveStore::open(database_path)?;
    let risk = store.evaluate_careers_transfer_risk(&request.player_id)?;
    encode(&CareersCommandResult {
        contract_version: CONTRACT_VERSION,
        request_id: request.request_id,
        status: CommandStatus::Evaluated,
        idempotent_replay: false,
        careers: None,
        risk: Some(risk.into()),
        action_result: None,
    })
}

fn apply_action(
    contract_version: u16,
    request: MutationRequest,
    database_path: &Path,
) -> Result<serde_json::Value, CareersBoundaryError> {
    validate_request(
        contract_version,
        request.contract_version,
        &request.request_id,
    )?;
    if request.action.action_id() != request.request_id {
        return Err(CareersBoundaryError::Validation);
    }
    let mut store = SaveStore::open(database_path)?;
    let index = store
        .load_careers_index()?
        .ok_or(CareersBoundaryError::NotFound)?;
    let player_id = request.action.player_id().to_owned();
    let loaded_player = store
        .load_careers_player(&player_id)?
        .ok_or(CareersBoundaryError::NotFound)?;
    let checkpoint = load_boundary(&store, &index)?;
    let world = store
        .load_world_snapshot()?
        .ok_or(CareersBoundaryError::NotFound)?;
    let basketball = store
        .load_basketball_snapshot()?
        .ok_or(CareersBoundaryError::NotFound)?;
    if matches!(
        request.action,
        PublicCareersAction::PublishPortalOffer { .. }
            | PublicCareersAction::AcceptPortalOffer { .. }
    ) {
        return apply_atomic_portal_action(
            request,
            &mut store,
            index,
            loaded_player,
            checkpoint,
            world,
            basketball,
        );
    }
    validate_current_player_authority(&store, &index, &loaded_player, &world, &basketball)?;
    let is_mock_draft = matches!(request.action, PublicCareersAction::UpdateMockDraft { .. });
    let action = match &request.action {
        PublicCareersAction::UpdateMockDraft {
            action_id,
            player_id,
            evaluation_id,
        } => {
            let source_player = basketball
                .players
                .iter()
                .find(|player| player.id.as_str() == player_id)
                .ok_or(CareersBoundaryError::NotFound)?;
            CareersAction::UpdateMockDraft {
                action_id: action_id.clone(),
                player_id: player_id.clone(),
                evaluation_id: evaluation_id.clone(),
                inputs: production_draft_inputs(
                    source_player,
                    draft_class_strength(&basketball.players),
                ),
            }
        }
        PublicCareersAction::ApplyRetention {
            action_id,
            player_id,
            kind,
            quality,
            attention_cost,
        } => CareersAction::ApplyRetention {
            action_id: action_id.clone(),
            player_id: player_id.clone(),
            program_id: index.production_context.controlled_program_id.clone(),
            proposal: RetentionProposal {
                kind: (*kind).into(),
                quality: *quality,
                attention_cost: *attention_cost,
                quoted_terms: None,
                market_reference_guarantee: None,
            },
        },
        PublicCareersAction::ResolvePortalChoice {
            action_id,
            player_id,
        } => CareersAction::ResolvePortalChoice {
            action_id: action_id.clone(),
            player_id: player_id.clone(),
        },
        PublicCareersAction::EnterPortal {
            action_id,
            player_id,
            intent,
        } => CareersAction::EnterPortal {
            action_id: action_id.clone(),
            player_id: player_id.clone(),
            intent: (*intent).into(),
        },
        PublicCareersAction::ReturnToOriginalProgram {
            action_id,
            player_id,
        } => {
            let risk = store.evaluate_careers_transfer_risk(player_id)?;
            let agreement_status_resolved = !matches!(
                loaded_player.player.portal_state,
                PortalState::NotInPortal | PortalState::Committed { .. }
            );
            CareersAction::ReturnToOriginalProgram {
                action_id: action_id.clone(),
                player_id: player_id.clone(),
                clearance: ReturnClearanceQuote {
                    schema_version: CAREERS_SCHEMA_VERSION,
                    source_quote_id: return_clearance_source_id(action_id),
                    original_program_id: loaded_player.player.original_program_id.clone(),
                    roster_place_available: true,
                    agreement_status_resolved,
                    relationship_viability: 1_000u16.saturating_sub(risk.exact_internal_risk),
                    valid_through_day: world.calendar.day_of_season,
                },
            }
        }
        PublicCareersAction::PublishPortalOffer { .. }
        | PublicCareersAction::AcceptPortalOffer { .. } => {
            return Err(CareersBoundaryError::Validation);
        }
        PublicCareersAction::DeclareForDraft {
            action_id,
            player_id,
            preserve_eligibility,
        } => CareersAction::DeclareForDraft {
            action_id: action_id.clone(),
            player_id: player_id.clone(),
            preserve_eligibility: *preserve_eligibility,
        },
        PublicCareersAction::WithdrawFromDraft {
            action_id,
            player_id,
        } => CareersAction::WithdrawFromDraft {
            action_id: action_id.clone(),
            player_id: player_id.clone(),
        },
        PublicCareersAction::FinalizeDraftDeclaration {
            action_id,
            player_id,
        } => CareersAction::FinalizeDraftDeclaration {
            action_id: action_id.clone(),
            player_id: player_id.clone(),
        },
    };
    if is_mock_draft {
        classify_careers_action_for_persistence(&action)?;
    }
    let request_hash = request_hash(&request)?;
    let request_id = request.request_id.clone();
    let cancelled = matches!(request.checkpoint_action, CheckpointAction::Cancel);
    let persisted = if is_mock_draft {
        store.mutate_careers_mock_draft_with_orchestration(
            &request.request_id,
            &request_hash,
            request.expected_revision,
            &index.authoritative_digest,
            request.expected_player_revision,
            &loaded_player.player_digest,
            &checkpoint.checkpoint_digest,
            world.calendar.day_of_season,
            action,
            cancelled,
            move |careers, previous| build_checkpoint(&request_id, careers, previous),
        )
    } else {
        store.mutate_careers_lifecycle_with_orchestration(
            &request.request_id,
            &request_hash,
            request.expected_revision,
            &index.authoritative_digest,
            request.expected_player_revision,
            &loaded_player.player_digest,
            &checkpoint.checkpoint_digest,
            world.calendar.day_of_season,
            action,
            cancelled,
            move |careers, previous| build_checkpoint(&request_id, careers, previous),
        )
    };
    if cancelled {
        match persisted {
            Err(PersistenceError::CareersCancelled) => {
                return encode(&CareersCommandResult {
                    contract_version: CONTRACT_VERSION,
                    request_id: request.request_id,
                    status: CommandStatus::Cancelled,
                    idempotent_replay: false,
                    careers: None,
                    risk: None,
                    action_result: None,
                });
            }
            Err(error) => return Err(error.into()),
            Ok(_) => return Err(CareersBoundaryError::Native),
        }
    }
    encode_persisted(request.request_id, persisted?)
}

#[allow(clippy::too_many_arguments)]
fn apply_atomic_portal_action(
    request: MutationRequest,
    store: &mut SaveStore,
    index: CareersAuthorityIndex,
    loaded_player: CareersLoadedPlayer,
    checkpoint: OrchestrationCheckpointRecord,
    world: sim_models::WorldSnapshot,
    basketball: sim_models::BasketballSnapshot,
) -> Result<serde_json::Value, CareersBoundaryError> {
    let economy = store
        .load_economy_state()?
        .ok_or(CareersBoundaryError::NotFound)?;
    let economy_digest = economy
        .authoritative_digest()
        .map_err(|_| CareersBoundaryError::Validation)?;
    let basketball_digest = basketball_snapshot_digest(&basketball, &world)
        .map_err(|_| CareersBoundaryError::Validation)?;
    let request_hash = request_hash(&request)?;
    let checkpoint_request_id = request.request_id.clone();
    let cancelled = matches!(request.checkpoint_action, CheckpointAction::Cancel);
    let result = match &request.action {
        PublicCareersAction::PublishPortalOffer { player_id, .. } => {
            let publication = deterministic_portal_publication(
                &request.request_id,
                player_id,
                &index,
                &loaded_player,
                &world,
                &basketball,
                &economy,
                &economy_digest,
                &basketball_digest,
                &checkpoint,
                request.expected_revision,
                request.expected_player_revision,
            )?;
            store
                .publish_portal_offer_with_orchestration(
                    &request.request_id,
                    &request_hash,
                    publication,
                    cancelled,
                    move |careers, economy, previous| {
                        build_atomic_portal_checkpoint(
                            &checkpoint_request_id,
                            careers,
                            economy,
                            previous,
                        )
                    },
                )
                .map(|result| result.careers)
        }
        PublicCareersAction::AcceptPortalOffer {
            player_id,
            offer_id,
            ..
        } => {
            let acceptance = PortalTransferAcceptance {
                player_id: player_id.clone(),
                offer_id: offer_id.clone(),
                expected_careers_revision: request.expected_revision,
                expected_careers_digest: index.authoritative_digest.clone(),
                expected_player_revision: request.expected_player_revision,
                expected_player_digest: loaded_player.player_digest.clone(),
                expected_economy_revision: economy.revision,
                expected_economy_digest: economy_digest,
                expected_basketball_revision: basketball.revision,
                expected_basketball_digest: basketball_digest,
                expected_checkpoint_digest: checkpoint.checkpoint_digest.clone(),
            };
            store
                .accept_portal_offer_with_orchestration(
                    &request.request_id,
                    &request_hash,
                    acceptance,
                    cancelled,
                    move |careers, economy, previous| {
                        build_atomic_portal_checkpoint(
                            &checkpoint_request_id,
                            careers,
                            economy,
                            previous,
                        )
                    },
                )
                .map(|result| result.careers)
        }
        _ => return Err(CareersBoundaryError::Validation),
    };
    if cancelled {
        return match result {
            Err(PersistenceError::CareersCancelled) => encode(&CareersCommandResult {
                contract_version: CONTRACT_VERSION,
                request_id: request.request_id,
                status: CommandStatus::Cancelled,
                idempotent_replay: false,
                careers: None,
                risk: None,
                action_result: None,
            }),
            Err(error) => Err(error.into()),
            Ok(_) => Err(CareersBoundaryError::Native),
        };
    }
    encode_persisted(request.request_id, result?)
}

#[allow(clippy::too_many_arguments)]
fn deterministic_portal_publication(
    request_id: &str,
    player_id: &str,
    index: &CareersAuthorityIndex,
    loaded_player: &CareersLoadedPlayer,
    world: &sim_models::WorldSnapshot,
    basketball: &sim_models::BasketballSnapshot,
    economy: &sim_economy::EconomyState,
    economy_digest: &str,
    basketball_digest: &str,
    checkpoint: &OrchestrationCheckpointRecord,
    expected_careers_revision: u64,
    expected_player_revision: u64,
) -> Result<PortalOfferPublication, CareersBoundaryError> {
    let controlled = index.production_context.controlled_program_id.as_str();
    let origin = basketball
        .rosters
        .iter()
        .find(|roster| roster.program_id.as_str() == controlled)
        .ok_or(CareersBoundaryError::Validation)?;
    if origin.player_ids.len() <= usize::from(world.ruleset.roster.minimum_players) {
        return Err(CareersBoundaryError::AtomicAuthorityUnavailable);
    }
    let mut destinations = basketball
        .rosters
        .iter()
        .filter(|roster| {
            roster.program_id.as_str() != controlled
                && roster.player_ids.len() < usize::from(world.ruleset.roster.maximum_players)
                && economy.programs.contains_key(roster.program_id.as_str())
        })
        .collect::<Vec<_>>();
    destinations.sort_by(|left, right| left.program_id.cmp(&right.program_id));
    if destinations.is_empty() {
        return Err(CareersBoundaryError::AtomicAuthorityUnavailable);
    }
    let seed = stable_portal_bytes(request_id, player_id, &checkpoint.checkpoint_digest);
    let destination = destinations[usize::from(seed[0]) % destinations.len()];
    let suffix = blake3::hash(&seed).to_hex().to_string();
    let suffix = &suffix[..24];
    let institutional_annual = 2_500_000_i64;
    let collective_annual = 1_000_000_i64;
    let score = |offset: usize| {
        540 + u16::try_from(u32::from(seed[offset]) * 300 / 255)
            .expect("portal contact score offset is bounded to 300")
    };
    let contact = PortalContact {
        program_id: destination.program_id.to_string(),
        contacted_day: index.day,
        coach_relationship: score(1),
        role_fit: score(2),
        system_fit: score(3),
        location_fit: score(4),
        winning_outlook: score(5),
    };
    let active_origin_agreements = economy
        .agreements
        .values()
        .filter(|agreement| {
            agreement.player_id == player_id
                && agreement.program_id == controlled
                && agreement.status == AgreementStatus::Active
        })
        .collect::<Vec<_>>();
    if active_origin_agreements.len() > 1 {
        return Err(CareersBoundaryError::Validation);
    }
    let (old_agreement_id, completed_years, required_old_program_buyout) =
        if let Some(agreement) = active_origin_agreements.first() {
            let completed_years = u8::try_from(agreement.paid_year_indices.len())
                .map_err(|_| CareersBoundaryError::Validation)?;
            let quote = economy
                .quote_buyout(&agreement.id, completed_years)
                .map_err(|_| CareersBoundaryError::Validation)?;
            (
                Some(agreement.id.clone()),
                Some(completed_years),
                quote.effective_buyout,
            )
        } else {
            (None, None, 0)
        };
    let destination_agreement = PlayerCompensationAgreement {
        schema_version: ECONOMY_SCHEMA_VERSION,
        id: format!("portal-agreement-{suffix}"),
        player_id: player_id.to_owned(),
        program_id: destination.program_id.to_string(),
        start_season: economy.current_season,
        terms: AgreementTerms {
            institutional_annual: vec![institutional_annual],
            collective_annual: vec![collective_annual],
        },
        guaranteed: true,
        buyout: BuyoutClause::RemainingPercent {
            basis_points: 5_000,
        },
        coach_change_clause: CoachChangeClause::None,
        status: AgreementStatus::Offered,
        paid_year_indices: BTreeSet::new(),
        liability_suspended_on_transfer: 0,
        history: Vec::new(),
    };
    Ok(PortalOfferPublication {
        player_id: player_id.to_owned(),
        contact,
        authorization_request: PortalOfferAuthorizationRequest {
            source_quote_id: format!("portal-quote-{suffix}"),
            offer_id: format!("portal-offer-{suffix}"),
            player_id: player_id.to_owned(),
            origin_program_id: controlled.to_owned(),
            destination_program_id: destination.program_id.to_string(),
            destination_agreement,
            old_agreement_id,
            completed_years,
            institutional_guarantee: institutional_annual,
            collective_guarantee: collective_annual,
            estimated_endorsement_opportunity: 500_000,
            required_old_program_buyout,
            term_years: 1,
            authorization_day: index.day,
            valid_through_day: index.calendar.enrollment_deadline,
        },
        expected_careers_revision,
        expected_careers_digest: index.authoritative_digest.clone(),
        expected_player_revision,
        expected_player_digest: loaded_player.player_digest.clone(),
        expected_economy_revision: economy.revision,
        expected_economy_digest: economy_digest.to_owned(),
        expected_basketball_revision: basketball.revision,
        expected_basketball_digest: basketball_digest.to_owned(),
        expected_checkpoint_digest: checkpoint.checkpoint_digest.clone(),
    })
}

fn stable_portal_bytes(request_id: &str, player_id: &str, checkpoint_digest: &str) -> [u8; 32] {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/production-portal-publication/v1\0");
    for value in [request_id, player_id, checkpoint_digest] {
        hasher.update(&(value.len() as u64).to_le_bytes());
        hasher.update(value.as_bytes());
    }
    *hasher.finalize().as_bytes()
}

fn build_atomic_portal_checkpoint(
    request_id: &str,
    careers: &CareersAuthorityIndex,
    economy: &sim_economy::EconomyState,
    previous: &OrchestrationCheckpointRecord,
) -> Result<OrchestrationCheckpointRecord, String> {
    let previous_boundary: PersistedSeasonBoundary =
        serde_json::from_str(&previous.payload_json).map_err(|error| error.to_string())?;
    let mut boundary = advance_persisted_careers_boundary(&previous_boundary, careers)
        .map_err(|error| error.to_string())?;
    attach_persisted_economy_boundary(&mut boundary, economy).map_err(|error| error.to_string())?;
    orchestration_record(request_id, &boundary).map_err(|error| error.message().to_owned())
}

fn validate_current_player_authority(
    store: &SaveStore,
    index: &CareersAuthorityIndex,
    player: &CareersLoadedPlayer,
    world: &sim_models::WorldSnapshot,
    basketball: &sim_models::BasketballSnapshot,
) -> Result<(), CareersBoundaryError> {
    let control = store
        .load_dynasty_control()?
        .ok_or(CareersBoundaryError::Validation)?;
    let controlled_program = &index.production_context.controlled_program_id;
    let current_season = world.calendar.season_id.to_string();
    if control.program_id != *controlled_program
        || index.production_context.source_save_id != world.save_id.to_string()
        || index.production_context.season_id != current_season
        || index.production_context.season_year != world.calendar.season_year
        || index.day > world.calendar.day_of_season
        || player.player.original_program_id != *controlled_program
        || player.player.current_program_id.as_deref() != Some(controlled_program.as_str())
    {
        return Err(CareersBoundaryError::Validation);
    }
    let controlled_roster = basketball
        .rosters
        .iter()
        .find(|roster| roster.program_id.as_str() == controlled_program)
        .ok_or(CareersBoundaryError::Validation)?;
    if !controlled_roster
        .player_ids
        .iter()
        .any(|player_id| player_id.as_str() == player.player.player_id)
    {
        return Err(CareersBoundaryError::Validation);
    }
    Ok(())
}

fn return_clearance_source_id(action_id: &str) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-dynasty/careers-return-clearance/v1\0");
    hasher.update(action_id.as_bytes());
    format!("return-{}", &hasher.finalize().to_hex()[..32])
}

fn draft_class_strength(players: &[sim_models::Player]) -> u16 {
    let mut scores = players
        .iter()
        .filter(|player| {
            player.eligibility.remaining_seasons > 0
                && player.eligibility.status != sim_models::EligibilityStatus::Exhausted
        })
        .map(|player| u16::from(player.attributes.average()) * 10)
        .collect::<Vec<_>>();
    scores.sort_unstable_by(|left, right| right.cmp(left));
    let sample = scores.iter().take(60).copied().collect::<Vec<_>>();
    if sample.is_empty() {
        return 500;
    }
    let total = sample.iter().copied().map(u32::from).sum::<u32>();
    u16::try_from(total / u32::try_from(sample.len()).unwrap_or(1)).unwrap_or(500)
}

fn build_checkpoint(
    request_id: &str,
    careers: &CareersAuthorityIndex,
    previous: &OrchestrationCheckpointRecord,
) -> Result<OrchestrationCheckpointRecord, String> {
    let previous_boundary: PersistedSeasonBoundary =
        serde_json::from_str(&previous.payload_json).map_err(|error| error.to_string())?;
    let boundary = advance_persisted_careers_boundary(&previous_boundary, careers)
        .map_err(|error| error.to_string())?;
    orchestration_record(request_id, &boundary).map_err(|error| format!("{error:?}"))
}

fn load_boundary(
    store: &SaveStore,
    careers: &CareersAuthorityIndex,
) -> Result<OrchestrationCheckpointRecord, CareersBoundaryError> {
    let checkpoint = store
        .load_orchestration_checkpoint()?
        .ok_or(CareersBoundaryError::NotFound)?;
    let boundary: PersistedSeasonBoundary = serde_json::from_str(&checkpoint.payload_json)?;
    let expected =
        careers_state_reference(careers).map_err(|_| CareersBoundaryError::Validation)?;
    let actual = boundary
        .domain_boundaries
        .iter()
        .find(|resume| resume.domain == DomainKind::Careers)
        .and_then(|resume| resume.state_reference.as_ref());
    if checkpoint.checkpoint_digest != boundary.authoritative_digest
        || boundary.authoritative_digest
            != persisted_season_boundary_digest(&boundary)
                .map_err(|_| CareersBoundaryError::Validation)?
        || actual != Some(&expected)
    {
        return Err(CareersBoundaryError::Validation);
    }
    Ok(checkpoint)
}

fn load_or_repair_boundary(
    store: &mut SaveStore,
    careers: &CareersAuthorityIndex,
) -> Result<OrchestrationCheckpointRecord, CareersBoundaryError> {
    let expected =
        careers_state_reference(careers).map_err(|_| CareersBoundaryError::Validation)?;
    for attempt in 0..3 {
        let checkpoint = store
            .load_orchestration_checkpoint()?
            .ok_or(CareersBoundaryError::NotFound)?;
        let boundary: PersistedSeasonBoundary = serde_json::from_str(&checkpoint.payload_json)?;
        if checkpoint.checkpoint_digest != boundary.authoritative_digest
            || boundary.authoritative_digest
                != persisted_season_boundary_digest(&boundary)
                    .map_err(|_| CareersBoundaryError::Validation)?
        {
            return Err(CareersBoundaryError::Validation);
        }
        let mut matches = boundary
            .domain_boundaries
            .iter()
            .filter(|resume| resume.domain == DomainKind::Careers);
        let resume = matches.next().ok_or(CareersBoundaryError::Validation)?;
        if matches.next().is_some() {
            return Err(CareersBoundaryError::Validation);
        }
        match (&resume.state_reference, resume.blocker.as_deref()) {
            (Some(actual), None) if actual == &expected => return Ok(checkpoint),
            (None, Some(CAREERS_UNINTEGRATED_BLOCKER)) => {}
            _ => return Err(CareersBoundaryError::Validation),
        }

        let next_boundary = advance_persisted_careers_boundary(&boundary, careers)
            .map_err(|_| CareersBoundaryError::Validation)?;
        let request_id = format!(
            "repair-careers-boundary-{}-{}",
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
    Err(CareersBoundaryError::Conflict)
}

fn orchestration_record(
    request_id: &str,
    boundary: &PersistedSeasonBoundary,
) -> Result<OrchestrationCheckpointRecord, CareersBoundaryError> {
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

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct CareersCommandResult {
    contract_version: u16,
    request_id: String,
    status: CommandStatus,
    idempotent_replay: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    careers: Option<CareersView>,
    #[serde(skip_serializing_if = "Option::is_none")]
    risk: Option<RedactedTransferRisk>,
    #[serde(skip_serializing_if = "Option::is_none")]
    action_result: Option<PublicMockDraftEvaluation>,
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "kebab-case")]
enum CommandStatus {
    Applied,
    Loaded,
    Evaluated,
    Cancelled,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct CareersView {
    index: CareersIndexView,
    #[serde(skip_serializing_if = "Option::is_none")]
    player: Option<CareersPlayerView>,
    checkpoint_sequence: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct CareersIndexView {
    schema_version: u16,
    simulation_version: String,
    revision: u64,
    day: u16,
    calendar: CareerCalendar,
    controlled_program_id: String,
    authority_mode: CareersAuthorityMode,
    player_count: u32,
    program_count: u32,
}

impl From<CareersAuthorityIndex> for CareersIndexView {
    fn from(value: CareersAuthorityIndex) -> Self {
        Self {
            schema_version: value.schema_version,
            simulation_version: value.simulation_version,
            revision: value.revision,
            day: value.day,
            calendar: value.calendar,
            controlled_program_id: value.production_context.controlled_program_id,
            authority_mode: value.production_context.authority_mode,
            player_count: value.player_count,
            program_count: value.program_count,
        }
    }
}

#[derive(Debug, Serialize)]
struct CareersPlayerView {
    schema_version: u16,
    player_revision: u64,
    player_id: String,
    original_program_id: String,
    current_program_id: Option<String>,
    eligibility: EligibilityState,
    retention_credit: u16,
    portal_state: PortalState,
    contacts: BTreeMap<String, PublicPortalContact>,
    offers: BTreeMap<String, PublicPortalOffer>,
    mock_draft: Option<PublicMockDraftEvaluation>,
    mock_draft_history: Vec<PublicMockDraftEvaluation>,
    draft_state: DraftState,
    history: Vec<CareerHistoryRecord>,
}

impl CareersPlayerView {
    fn from_loaded(value: CareersLoadedPlayer) -> Self {
        let player = value.player;
        Self {
            schema_version: player.schema_version,
            player_revision: value.player_revision,
            player_id: player.player_id,
            original_program_id: player.original_program_id,
            current_program_id: player.current_program_id,
            eligibility: player.eligibility,
            retention_credit: player.retention_credit,
            portal_state: player.portal_state,
            contacts: player
                .contacts
                .into_iter()
                .map(|(id, contact)| (id, contact.into()))
                .collect(),
            offers: player
                .offers
                .into_iter()
                .map(|(id, offer)| (id, offer.into()))
                .collect(),
            mock_draft: player.mock_draft.map(Into::into),
            mock_draft_history: player
                .mock_draft_history
                .into_iter()
                .map(Into::into)
                .collect(),
            draft_state: player.draft_state,
            history: player.history,
        }
    }
}

#[derive(Debug, Serialize)]
struct PublicPortalContact {
    program_id: String,
    contacted_day: u16,
    coach_relationship: u16,
    role_fit: u16,
    system_fit: u16,
    location_fit: u16,
    winning_outlook: u16,
}

impl From<PortalContact> for PublicPortalContact {
    fn from(value: PortalContact) -> Self {
        Self {
            program_id: value.program_id,
            contacted_day: value.contacted_day,
            coach_relationship: value.coach_relationship,
            role_fit: value.role_fit,
            system_fit: value.system_fit,
            location_fit: value.location_fit,
            winning_outlook: value.winning_outlook,
        }
    }
}

#[derive(Debug, Serialize)]
struct PublicPortalOffer {
    schema_version: u16,
    id: String,
    program_id: String,
    player_id: String,
    quoted_terms: FinancialTermsQuote,
    expected_role: String,
    role_fit: u16,
    system_fit: u16,
    relationship_fit: u16,
    explanation: Vec<RedactedRiskContribution>,
}

impl From<PortalOffer> for PublicPortalOffer {
    fn from(value: PortalOffer) -> Self {
        Self {
            schema_version: value.schema_version,
            id: value.id,
            program_id: value.program_id,
            player_id: value.player_id,
            quoted_terms: value.quoted_terms,
            expected_role: value.expected_role,
            role_fit: value.role_fit,
            system_fit: value.system_fit,
            relationship_fit: value.relationship_fit,
            explanation: value
                .explanation
                .into_iter()
                .map(RedactedRiskContribution::from)
                .collect(),
        }
    }
}

#[derive(Debug, Serialize)]
struct PublicDraftContribution {
    factor: String,
    explanation: String,
}

#[derive(Debug, Serialize)]
struct PublicMockDraftEvaluation {
    evaluation_id: String,
    player_id: String,
    board_estimate: u16,
    board_low: u16,
    board_high: u16,
    draft_probability_basis_points: u16,
    tier: sim_careers::DraftProjectionTier,
    confidence: u16,
    expected_return_value: u16,
    strengths: Vec<String>,
    concerns: Vec<String>,
    contributions: Vec<PublicDraftContribution>,
}

impl From<MockDraftEvaluation> for PublicMockDraftEvaluation {
    fn from(value: MockDraftEvaluation) -> Self {
        Self {
            evaluation_id: value.evaluation_id,
            player_id: value.player_id,
            board_estimate: value.board_estimate,
            board_low: value.board_low,
            board_high: value.board_high,
            draft_probability_basis_points: value.draft_probability_basis_points,
            tier: value.tier,
            confidence: value.confidence,
            expected_return_value: value.expected_return_value,
            strengths: value.strengths,
            concerns: value.concerns,
            contributions: value
                .contributions
                .into_iter()
                .map(|contribution| PublicDraftContribution {
                    factor: contribution.factor,
                    explanation: contribution.explanation,
                })
                .collect(),
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct RedactedTransferRisk {
    displayed_estimate: u16,
    displayed_low: u16,
    displayed_high: u16,
    information_confidence: u16,
    tier: TransferRiskTier,
    retention_credit: u16,
    contributions: Vec<RedactedRiskContribution>,
}

#[derive(Debug, Serialize)]
struct RedactedRiskContribution {
    factor: String,
    explanation: String,
}

impl From<sim_careers::RiskContribution> for RedactedRiskContribution {
    fn from(value: sim_careers::RiskContribution) -> Self {
        Self {
            factor: value.factor,
            explanation: value.explanation,
        }
    }
}

impl From<TransferRiskEvaluation> for RedactedTransferRisk {
    fn from(value: TransferRiskEvaluation) -> Self {
        Self {
            displayed_estimate: value.displayed_estimate,
            displayed_low: value.displayed_low,
            displayed_high: value.displayed_high,
            information_confidence: value.information_confidence,
            tier: value.tier,
            retention_credit: value.retention_credit,
            contributions: value
                .contributions
                .into_iter()
                .map(RedactedRiskContribution::from)
                .collect(),
        }
    }
}

fn build_view(
    index: CareersAuthorityIndex,
    player: Option<CareersLoadedPlayer>,
    checkpoint: &OrchestrationCheckpointRecord,
    canonical_day: Option<u16>,
) -> CareersView {
    let mut index_view: CareersIndexView = index.into();
    if let Some(canonical_day) = canonical_day {
        index_view.day = index_view.day.max(canonical_day);
    }
    CareersView {
        index: index_view,
        player: player.map(CareersPlayerView::from_loaded),
        checkpoint_sequence: checkpoint.sequence,
    }
}

fn encode_persisted(
    request_id: String,
    persisted: CareersPersistenceResult,
) -> Result<serde_json::Value, CareersBoundaryError> {
    let checkpoint = persisted.checkpoint.clone();
    let player = persisted
        .player
        .map(|player| {
            Ok::<CareersLoadedPlayer, CareersBoundaryError>(CareersLoadedPlayer {
                index: persisted.index.clone(),
                player_revision: persisted
                    .player_revision
                    .ok_or(CareersBoundaryError::Validation)?,
                player_digest: persisted
                    .player_digest
                    .clone()
                    .ok_or(CareersBoundaryError::Validation)?,
                player,
            })
        })
        .transpose()?;
    let action_result = match persisted.result {
        Some(CareersActionResult::MockDraft(evaluation)) => Some(evaluation.into()),
        None
        | Some(CareersActionResult::Applied)
        | Some(CareersActionResult::Retention(_))
        | Some(CareersActionResult::PortalChoice(_))
        | Some(CareersActionResult::PortalOffer(_))
        | Some(CareersActionResult::Draft(_)) => None,
    };
    encode(&CareersCommandResult {
        contract_version: CONTRACT_VERSION,
        request_id,
        status: CommandStatus::Applied,
        idempotent_replay: persisted.idempotent_replay,
        careers: Some(build_view(persisted.index, player, &checkpoint, None)),
        risk: None,
        action_result,
    })
}

fn validate_request(
    outer_version: u16,
    inner_version: u16,
    request_id: &str,
) -> Result<(), CareersBoundaryError> {
    if outer_version != CONTRACT_VERSION
        || inner_version != CONTRACT_VERSION
        || request_id.is_empty()
        || request_id.len() > 128
        || !request_id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b':' | b'-'))
    {
        return Err(CareersBoundaryError::Validation);
    }
    Ok(())
}

fn valid_digest(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn request_hash<T: Serialize>(request: &T) -> Result<String, CareersBoundaryError> {
    let canonical = serde_json::to_vec(request).map_err(|_| CareersBoundaryError::Validation)?;
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-dynasty/careers-native-request/v1\0");
    hasher.update(&canonical);
    Ok(hasher.finalize().to_hex().to_string())
}

fn encode<T: Serialize>(value: &T) -> Result<serde_json::Value, CareersBoundaryError> {
    serde_json::to_value(value).map_err(|_| CareersBoundaryError::Native)
}

#[cfg(test)]
mod tests {
    use rusqlite::Connection;
    use sim_careers::{
        FinancialTermsQuote, PortalContact, PortalIntent, PortalOffer, RetentionActionKind,
        RetentionProposal, ReturnClearanceQuote,
    };
    use sim_economy::initialize_production_economy;
    use sim_orchestrator::{
        DomainStateReference, create_persisted_season_boundary,
        create_persisted_season_boundary_with_recruiting,
        create_persisted_season_boundary_with_recruiting_and_economy, economy_state_reference,
        persisted_season_boundary_digest,
    };
    use sim_recruiting::initialize_production_recruiting;

    use super::*;

    fn assert_public_projection(value: &serde_json::Value, forbidden_values: &[&str]) {
        const FORBIDDEN_KEYS: &[&str] = &[
            "transfer_risk_inputs",
            "transferRiskInputs",
            "exact_internal_risk",
            "exactInternalRisk",
            "seed",
            "authoritativeDigest",
            "initialAuthorityDigest",
            "identityRegistryDigest",
            "playerRootDigest",
            "programRootDigest",
            "initialWorldDigest",
            "initialBasketballDigest",
            "playerDigest",
            "checkpointDigest",
            "weight_basis_points",
            "weightBasisPoints",
            "contribution",
            "input",
            "payloadHash",
            "payload_json",
        ];
        fn visit(value: &serde_json::Value) {
            match value {
                serde_json::Value::Object(object) => {
                    for (key, nested) in object {
                        assert!(
                            !FORBIDDEN_KEYS.contains(&key.as_str()),
                            "private key crossed Careers projection: {key}"
                        );
                        visit(nested);
                    }
                }
                serde_json::Value::Array(values) => {
                    for nested in values {
                        visit(nested);
                    }
                }
                _ => {}
            }
        }
        visit(value);
        let encoded = serde_json::to_string(value).expect("projection json");
        for sentinel in forbidden_values {
            assert!(
                !encoded.contains(sentinel),
                "private sentinel crossed Careers projection"
            );
        }
    }

    struct Fixture {
        _directory: tempfile::TempDir,
        path: std::path::PathBuf,
        program_id: String,
        player_id: String,
        initial_checkpoint: OrchestrationCheckpointRecord,
        preserved: Vec<DomainStateReference>,
    }

    fn fixture() -> Fixture {
        fixture_at_day(0)
    }

    fn fixture_at_day(day: u16) -> Fixture {
        let directory = tempfile::tempdir().expect("temp save");
        let path = directory.path().join("careers-native.sqlite");
        let mut store = SaveStore::open(&path).expect("store");
        let mut world = store.create_generated_world(7_777, 2026).expect("world");
        if day > 0 {
            store.advance_season_days(day).expect("advance fixture day");
            world = store
                .load_world_snapshot()
                .expect("advanced world load")
                .expect("advanced world");
        }
        let season = store
            .load_season_snapshot()
            .expect("season load")
            .expect("season");
        let basketball = store
            .load_basketball_snapshot()
            .expect("basketball load")
            .expect("basketball");
        let program_id = world.universe.programs[0].id.to_string();
        store
            .persist_dynasty_control(&sim_world::DynastyControlRecord {
                mode: "program".to_owned(),
                program_id: program_id.clone(),
            })
            .expect("dynasty control");
        let player_id = basketball
            .rosters
            .iter()
            .find(|roster| roster.program_id.as_str() == program_id)
            .and_then(|roster| roster.player_ids.first())
            .expect("controlled roster player")
            .to_string();
        let mut boundary =
            create_persisted_season_boundary(&world, &season, 0, None).expect("root boundary");
        let preserved = [
            DomainKind::Recruiting,
            DomainKind::Economy,
            DomainKind::Development,
        ]
        .into_iter()
        .enumerate()
        .map(|(position, domain)| DomainStateReference {
            domain,
            schema_version: 1,
            state_version: format!("preserved-{domain:?}"),
            revision: u64::try_from(position + 3).expect("revision"),
            authoritative_digest: format!("{:064x}", position + 11),
        })
        .collect::<Vec<_>>();
        for reference in &preserved {
            let resume = boundary
                .domain_boundaries
                .iter_mut()
                .find(|resume| resume.domain == reference.domain)
                .expect("domain resume");
            resume.state_reference = Some(reference.clone());
            resume.blocker = None;
        }
        boundary.authoritative_digest =
            persisted_season_boundary_digest(&boundary).expect("root digest");
        let initial_checkpoint =
            orchestration_record("careers-native-root", &boundary).expect("record");
        store
            .initialize_orchestration_checkpoint(initial_checkpoint.clone())
            .expect("orchestration init");
        Fixture {
            _directory: directory,
            path,
            program_id,
            player_id,
            initial_checkpoint,
            preserved,
        }
    }

    fn initialize_request(fixture: &Fixture) -> InitializeRequest {
        InitializeRequest {
            contract_version: CONTRACT_VERSION,
            request_id: "careers-native-init".to_owned(),
            program_id: fixture.program_id.clone(),
            authority_mode: AuthorityMode::Program,
            expected_checkpoint_digest: fixture.initial_checkpoint.checkpoint_digest.clone(),
            checkpoint_action: CheckpointAction::Continue,
        }
    }

    fn initialize_fixture(fixture: &Fixture) {
        initialize(1, initialize_request(fixture), &fixture.path).expect("initialize Careers");
    }

    fn initialize_atomic_portal_dependencies(fixture: &mut Fixture) {
        let mut store = SaveStore::open(&fixture.path).expect("portal dependency store");
        let world = store
            .load_world_snapshot()
            .expect("portal world")
            .expect("portal world snapshot");
        let season = store
            .load_season_snapshot()
            .expect("portal season")
            .expect("portal season snapshot");
        let program_id =
            sim_models::ProgramId::new(fixture.program_id.clone()).expect("controlled program id");
        let recruiting = initialize_production_recruiting(&world, &season, &program_id)
            .expect("production Recruiting");
        let recruiting_result = store
            .initialize_recruiting_with_orchestration(
                "portal-recruiting-init",
                &format!("{:064x}", 701),
                &fixture.initial_checkpoint.checkpoint_digest,
                recruiting,
                false,
                |world, season, recruiting, previous| {
                    let boundary = create_persisted_season_boundary_with_recruiting(
                        world,
                        season,
                        recruiting,
                        previous.sequence.saturating_add(1),
                        Some(previous.checkpoint_digest.clone()),
                    )
                    .map_err(|error| error.to_string())?;
                    orchestration_record("portal-recruiting-init", &boundary)
                        .map_err(|error| format!("{error:?}"))
                },
            )
            .expect("persist production Recruiting");
        let economy = initialize_production_economy(&world, &season, &program_id)
            .expect("production Economy");
        let economy_result = store
            .initialize_economy_with_orchestration(
                "portal-economy-init",
                &format!("{:064x}", 702),
                &recruiting_result.checkpoint.checkpoint_digest,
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
                    orchestration_record("portal-economy-init", &boundary)
                        .map_err(|error| format!("{error:?}"))
                },
            )
            .expect("persist production Economy");
        fixture.initial_checkpoint = economy_result.checkpoint;
    }

    fn current_mutation(
        fixture: &Fixture,
        request_id: &str,
        action: PublicCareersAction,
        checkpoint_action: CheckpointAction,
    ) -> MutationRequest {
        current_mutation_for_player(
            fixture,
            &fixture.player_id,
            request_id,
            action,
            checkpoint_action,
        )
    }

    fn current_mutation_for_player(
        fixture: &Fixture,
        player_id: &str,
        request_id: &str,
        action: PublicCareersAction,
        checkpoint_action: CheckpointAction,
    ) -> MutationRequest {
        let store = SaveStore::open(&fixture.path).expect("current store");
        let index = store
            .load_careers_index()
            .expect("current index")
            .expect("Careers index");
        let player = store
            .load_careers_player(player_id)
            .expect("current player")
            .expect("Careers player");
        MutationRequest {
            contract_version: CONTRACT_VERSION,
            request_id: request_id.to_owned(),
            expected_revision: index.revision,
            expected_player_revision: player.player_revision,
            checkpoint_action,
            action,
        }
    }

    fn viable_controlled_player(fixture: &Fixture) -> String {
        let store = SaveStore::open(&fixture.path).expect("viable player store");
        let basketball = store
            .load_basketball_snapshot()
            .expect("basketball")
            .expect("basketball");
        let roster = basketball
            .rosters
            .iter()
            .find(|roster| roster.program_id.as_str() == fixture.program_id)
            .expect("controlled roster");
        roster
            .player_ids
            .iter()
            .map(|player_id| {
                let id = player_id.to_string();
                let risk = store
                    .evaluate_careers_transfer_risk(&id)
                    .expect("controlled player risk")
                    .exact_internal_risk;
                (risk, id)
            })
            .min()
            .filter(|(risk, _)| *risk <= 600)
            .expect("controlled roster has viable return relationship")
            .1
    }

    fn fingerprint(path: &Path) -> (i64, String, i64, i64, String) {
        Connection::open(path)
            .expect("fingerprint connection")
            .query_row(
                "SELECT
                    (SELECT revision FROM careers_state WHERE singleton = 1),
                    (SELECT authoritative_digest FROM careers_state WHERE singleton = 1),
                    (SELECT count(*) FROM careers_journal),
                    (SELECT sequence FROM orchestration_state WHERE singleton = 1),
                    (SELECT checkpoint_digest FROM orchestration_state WHERE singleton = 1)",
                [],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                    ))
                },
            )
            .expect("fingerprint")
    }

    fn atomic_portal_fingerprint(
        path: &Path,
    ) -> (i64, String, i64, String, i64, String, i64, i64, i64, String) {
        Connection::open(path)
            .expect("atomic portal fingerprint connection")
            .query_row(
                "SELECT
                    (SELECT revision FROM careers_state WHERE singleton = 1),
                    (SELECT authoritative_digest FROM careers_state WHERE singleton = 1),
                    (SELECT revision FROM economy_state WHERE singleton = 1),
                    (SELECT authoritative_digest FROM economy_state WHERE singleton = 1),
                    (SELECT revision FROM basketball_state WHERE singleton = 1),
                    (SELECT authoritative_digest FROM basketball_state WHERE singleton = 1),
                    (SELECT count(*) FROM careers_journal),
                    (SELECT count(*) FROM economy_journal),
                    (SELECT sequence FROM orchestration_state WHERE singleton = 1),
                    (SELECT checkpoint_digest FROM orchestration_state WHERE singleton = 1)",
                [],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                        row.get(5)?,
                        row.get(6)?,
                        row.get(7)?,
                        row.get(8)?,
                        row.get(9)?,
                    ))
                },
            )
            .expect("atomic portal fingerprint")
    }

    fn blocked_actions(player: &sim_careers::PlayerCareer) -> Vec<CareersAction> {
        let current = player.current_program_id.clone().expect("current program");
        let quote = FinancialTermsQuote {
            schema_version: sim_careers::CAREERS_SCHEMA_VERSION,
            source_quote_id: "blocked-quote".to_owned(),
            institutional_guarantee: 100,
            collective_guarantee: 100,
            estimated_endorsement_opportunity: 100,
            required_old_program_buyout: 0,
            term_years: 1,
            valid_through_day: 1,
        };
        let contact = PortalContact {
            program_id: current.clone(),
            contacted_day: 1,
            coach_relationship: 500,
            role_fit: 500,
            system_fit: 500,
            location_fit: 500,
            winning_outlook: 500,
        };
        let offer = PortalOffer {
            schema_version: sim_careers::CAREERS_SCHEMA_VERSION,
            id: "blocked-offer".to_owned(),
            program_id: current.clone(),
            player_id: player.player_id.clone(),
            quoted_terms: quote,
            expected_role: "rotation".to_owned(),
            role_fit: 500,
            system_fit: 500,
            relationship_fit: 500,
            explanation: Vec::new(),
        };
        let clearance = ReturnClearanceQuote {
            schema_version: sim_careers::CAREERS_SCHEMA_VERSION,
            source_quote_id: "blocked-clearance".to_owned(),
            original_program_id: player.original_program_id.clone(),
            roster_place_available: true,
            agreement_status_resolved: true,
            relationship_viability: 500,
            valid_through_day: 1,
        };
        let id = &player.player_id;
        vec![
            CareersAction::AddPlayer {
                action_id: "blocked-add".into(),
                player: player.clone(),
            },
            CareersAction::AdvanceToDay {
                action_id: "blocked-day".into(),
                day: 1,
            },
            CareersAction::ApplyRetention {
                action_id: "blocked-retention".into(),
                player_id: id.clone(),
                program_id: current,
                proposal: RetentionProposal {
                    kind: RetentionActionKind::DiscussRolePath,
                    quality: 500,
                    attention_cost: 1,
                    quoted_terms: None,
                    market_reference_guarantee: None,
                },
            },
            CareersAction::ResolvePortalChoice {
                action_id: "blocked-choice".into(),
                player_id: id.clone(),
            },
            CareersAction::EnterPortal {
                action_id: "blocked-enter".into(),
                player_id: id.clone(),
                intent: PortalIntent::ExploreWithReturnPossible,
            },
            CareersAction::MakeContactable {
                action_id: "blocked-contactable".into(),
                player_id: id.clone(),
            },
            CareersAction::RegisterPortalContact {
                action_id: "blocked-contact".into(),
                player_id: id.clone(),
                contact,
            },
            CareersAction::SubmitPortalOffer {
                action_id: "blocked-offer-action".into(),
                player_id: id.clone(),
                offer,
            },
            CareersAction::CommitToPortalOffer {
                action_id: "blocked-commit".into(),
                player_id: id.clone(),
                offer_id: "blocked-offer".into(),
            },
            CareersAction::ReturnToOriginalProgram {
                action_id: "blocked-return".into(),
                player_id: id.clone(),
                clearance,
            },
            CareersAction::EnrollAtNewProgram {
                action_id: "blocked-enroll".into(),
                player_id: id.clone(),
            },
            CareersAction::DeclareForDraft {
                action_id: "blocked-declare".into(),
                player_id: id.clone(),
                preserve_eligibility: true,
            },
            CareersAction::WithdrawFromDraft {
                action_id: "blocked-withdraw".into(),
                player_id: id.clone(),
            },
            CareersAction::FinalizeDraftDeclaration {
                action_id: "blocked-finalize".into(),
                player_id: id.clone(),
            },
            CareersAction::ResolveDraftOutcome {
                action_id: "blocked-outcome".into(),
                player_id: id.clone(),
            },
        ]
    }

    #[test]
    fn native_contract_is_strict_and_missing_state_fails_closed() {
        assert!(
            serde_json::from_str::<CareersCommand>(
                r#"{"kind":"delete-careers","contractVersion":1,"request":{}}"#
            )
            .is_err()
        );
        assert!(serde_json::from_str::<CareersCommand>(
            r#"{"kind":"load-careers","contractVersion":1,"request":{"contractVersion":1,"requestId":"load","playerId":null,"unknown":true}}"#
        )
        .is_err());
        assert!(serde_json::from_str::<CareersCommand>(
            r#"{"kind":"initialize-careers","contractVersion":1,"request":{"contractVersion":1,"requestId":"init","programId":"program","authorityMode":"unsupported","expectedCheckpointDigest":"0000000000000000000000000000000000000000000000000000000000000000","checkpointAction":"continue"}}"#
        )
        .is_err());
        assert!(serde_json::from_str::<CareersCommand>(
            r#"{"kind":"apply-careers-action","contractVersion":1,"request":{"contractVersion":1,"requestId":"retention","expectedRevision":0,"expectedPlayerRevision":0,"checkpointAction":"continue","action":{"action":"apply-retention","action_id":"retention","player_id":"player","kind":"renegotiate-compensation","quality":800,"attention_cost":20}}}"#
        )
        .is_err());
        let fixture = fixture();
        assert!(matches!(
            execute(
                CareersCommand::LoadCareers {
                    contract_version: 1,
                    request: LoadRequest {
                        contract_version: 1,
                        request_id: "load-missing".into(),
                        player_id: None,
                    },
                },
                &fixture.path,
            ),
            Err(CareersBoundaryError::NotFound)
        ));
        let mut invalid = initialize_request(&fixture);
        invalid.program_id = "missing-program".into();
        assert!(matches!(
            initialize(1, invalid, &fixture.path),
            Err(CareersBoundaryError::Validation)
        ));
        assert!(validate_request(1, 1, "bad id").is_err());
        assert!(!valid_digest(&"g".repeat(64)));
        assert!(crate::validate_json_size(&"x".repeat(crate::MAX_NATIVE_JSON_BYTES + 1)).is_err());
    }

    #[test]
    fn legacy_careers_blocker_self_heals_once_and_preserves_every_other_domain() {
        let fixture = fixture();
        initialize_fixture(&fixture);
        let mut store = SaveStore::open(&fixture.path).expect("open initialized Careers save");
        let careers = store
            .load_careers_index()
            .expect("load Careers index")
            .expect("Careers index");
        let current = store
            .load_orchestration_checkpoint()
            .expect("load Careers checkpoint")
            .expect("Careers checkpoint");
        let mut legacy: PersistedSeasonBoundary =
            serde_json::from_str(&current.payload_json).expect("decode Careers boundary");
        let preserved = legacy
            .domain_boundaries
            .iter()
            .filter(|resume| resume.domain != DomainKind::Careers)
            .cloned()
            .collect::<Vec<_>>();
        legacy.sequence = legacy.sequence.checked_add(1).expect("legacy sequence");
        legacy.previous_checkpoint_digest = Some(current.checkpoint_digest.clone());
        let resume = legacy
            .domain_boundaries
            .iter_mut()
            .find(|resume| resume.domain == DomainKind::Careers)
            .expect("Careers resume");
        resume.state_reference = None;
        resume.blocker = Some(CAREERS_UNINTEGRATED_BLOCKER.to_owned());
        legacy.authoritative_digest =
            persisted_season_boundary_digest(&legacy).expect("legacy digest");
        let legacy_record =
            orchestration_record("legacy-careers-blocker", &legacy).expect("legacy record");
        let legacy_record = store
            .append_orchestration_checkpoint(&current.checkpoint_digest, legacy_record)
            .expect("append legacy Careers blocker");
        drop(store);

        let loaded = load(
            CONTRACT_VERSION,
            LoadRequest {
                contract_version: CONTRACT_VERSION,
                request_id: "repair-careers-load".to_owned(),
                player_id: Some(fixture.player_id.clone()),
            },
            &fixture.path,
        )
        .expect("repair and load Careers");
        assert_eq!(
            loaded["careers"]["index"]["revision"].as_u64(),
            Some(careers.revision)
        );
        let reopened = SaveStore::open(&fixture.path).expect("reopen repaired Careers save");
        let repaired = reopened
            .load_orchestration_checkpoint()
            .expect("load repaired Careers checkpoint")
            .expect("repaired Careers checkpoint");
        assert_eq!(repaired.sequence, legacy_record.sequence + 1);
        let boundary: PersistedSeasonBoundary =
            serde_json::from_str(&repaired.payload_json).expect("decode repaired Careers boundary");
        assert_eq!(
            boundary
                .domain_boundaries
                .iter()
                .filter(|resume| resume.domain != DomainKind::Careers)
                .cloned()
                .collect::<Vec<_>>(),
            preserved
        );
        assert_eq!(
            boundary
                .domain_boundaries
                .iter()
                .find(|resume| resume.domain == DomainKind::Careers)
                .and_then(|resume| resume.state_reference.as_ref()),
            Some(&careers_state_reference(&careers).expect("Careers reference"))
        );
        drop(reopened);

        load(
            CONTRACT_VERSION,
            LoadRequest {
                contract_version: CONTRACT_VERSION,
                request_id: "repair-careers-load-again".to_owned(),
                player_id: None,
            },
            &fixture.path,
        )
        .expect("repeat Careers load");
        assert_eq!(
            SaveStore::open(&fixture.path)
                .expect("reopen idempotent Careers save")
                .load_orchestration_checkpoint()
                .expect("load idempotent Careers checkpoint")
                .expect("idempotent Careers checkpoint"),
            repaired
        );
    }

    #[test]
    fn public_retention_is_persistent_replay_safe_revision_guarded_and_rollback_safe() {
        let fixture = fixture();
        initialize_fixture(&fixture);
        let request_id = "retention-public-1";
        let mutation = current_mutation(
            &fixture,
            request_id,
            PublicCareersAction::ApplyRetention {
                action_id: request_id.to_owned(),
                player_id: fixture.player_id.clone(),
                kind: PublicRetentionKind::DiscussRolePath,
                quality: 800,
                attention_cost: 25,
            },
            CheckpointAction::Continue,
        );
        let initial = fingerprint(&fixture.path);
        let applied = apply_action(1, mutation.clone(), &fixture.path).expect("apply retention");
        assert_eq!(applied["status"], "applied");
        assert_eq!(applied["actionResult"], serde_json::Value::Null);
        assert!(
            applied["careers"]["player"]["retention_credit"]
                .as_u64()
                .expect("retention credit")
                > 0
        );
        assert_public_projection(&applied, &[]);
        let committed = fingerprint(&fixture.path);
        assert_ne!(committed, initial);

        let replay = apply_action(1, mutation, &fixture.path).expect("replay retention");
        assert_eq!(replay["idempotentReplay"], true);
        assert_eq!(replay["careers"], applied["careers"]);
        assert_eq!(fingerprint(&fixture.path), committed);

        let stale_id = "retention-public-stale";
        let mut stale = current_mutation(
            &fixture,
            stale_id,
            PublicCareersAction::ApplyRetention {
                action_id: stale_id.to_owned(),
                player_id: fixture.player_id.clone(),
                kind: PublicRetentionKind::ClarifyDevelopmentPlan,
                quality: 700,
                attention_cost: 20,
            },
            CheckpointAction::Continue,
        );
        stale.expected_revision = stale.expected_revision.saturating_sub(1);
        assert!(matches!(
            apply_action(1, stale, &fixture.path),
            Err(CareersBoundaryError::Conflict)
        ));
        assert_eq!(fingerprint(&fixture.path), committed);

        let cancel_id = "retention-public-cancel";
        let cancelled = current_mutation(
            &fixture,
            cancel_id,
            PublicCareersAction::ApplyRetention {
                action_id: cancel_id.to_owned(),
                player_id: fixture.player_id.clone(),
                kind: PublicRetentionKind::OfferLeadershipRole,
                quality: 650,
                attention_cost: 15,
            },
            CheckpointAction::Cancel,
        );
        let cancelled =
            apply_action(1, cancelled, &fixture.path).expect("cancel valid retention action");
        assert_eq!(cancelled["status"], "cancelled");
        assert_eq!(fingerprint(&fixture.path), committed);

        let invalid_id = "retention-public-invalid";
        let invalid = current_mutation(
            &fixture,
            invalid_id,
            PublicCareersAction::ApplyRetention {
                action_id: invalid_id.to_owned(),
                player_id: fixture.player_id.clone(),
                kind: PublicRetentionKind::ResolveConflict,
                quality: 1_001,
                attention_cost: 10,
            },
            CheckpointAction::Continue,
        );
        assert!(matches!(
            apply_action(1, invalid, &fixture.path),
            Err(CareersBoundaryError::Validation)
        ));
        assert_eq!(fingerprint(&fixture.path), committed);

        let reopened = load(
            1,
            LoadRequest {
                contract_version: 1,
                request_id: "retention-reopen".to_owned(),
                player_id: Some(fixture.player_id.clone()),
            },
            &fixture.path,
        )
        .expect("relaunch load");
        assert_eq!(reopened["careers"]["player"], applied["careers"]["player"]);
    }

    #[test]
    fn public_portal_choice_entry_and_return_obey_state_windows_and_native_clearance() {
        let choice_fixture = fixture_at_day(10);
        initialize_fixture(&choice_fixture);
        let choice_id = "portal-choice-public-1";
        let choice = current_mutation(
            &choice_fixture,
            choice_id,
            PublicCareersAction::ResolvePortalChoice {
                action_id: choice_id.to_owned(),
                player_id: choice_fixture.player_id.clone(),
            },
            CheckpointAction::Continue,
        );
        let choice_result =
            apply_action(1, choice.clone(), &choice_fixture.path).expect("resolve portal choice");
        assert_eq!(choice_result["status"], "applied");
        assert_eq!(choice_result["actionResult"], serde_json::Value::Null);
        assert_public_projection(&choice_result, &[]);
        let choice_replay =
            apply_action(1, choice, &choice_fixture.path).expect("replay portal choice");
        assert_eq!(choice_replay["idempotentReplay"], true);
        assert_eq!(choice_replay["careers"], choice_result["careers"]);
        let choice_stable = fingerprint(&choice_fixture.path);
        let repeated_id = "portal-choice-public-invalid";
        let repeated = current_mutation(
            &choice_fixture,
            repeated_id,
            PublicCareersAction::ResolvePortalChoice {
                action_id: repeated_id.to_owned(),
                player_id: choice_fixture.player_id.clone(),
            },
            CheckpointAction::Continue,
        );
        assert!(matches!(
            apply_action(1, repeated, &choice_fixture.path),
            Err(CareersBoundaryError::Validation)
        ));
        assert_eq!(fingerprint(&choice_fixture.path), choice_stable);

        let fixture = fixture_at_day(10);
        initialize_fixture(&fixture);
        let player_id = viable_controlled_player(&fixture);
        let pre_return = fingerprint(&fixture.path);
        let invalid_return_id = "portal-return-before-entry";
        let invalid_return = current_mutation_for_player(
            &fixture,
            &player_id,
            invalid_return_id,
            PublicCareersAction::ReturnToOriginalProgram {
                action_id: invalid_return_id.to_owned(),
                player_id: player_id.clone(),
            },
            CheckpointAction::Continue,
        );
        assert!(matches!(
            apply_action(1, invalid_return, &fixture.path),
            Err(CareersBoundaryError::Validation)
        ));
        assert_eq!(fingerprint(&fixture.path), pre_return);

        let entry_id = "portal-entry-public-1";
        let entry = current_mutation_for_player(
            &fixture,
            &player_id,
            entry_id,
            PublicCareersAction::EnterPortal {
                action_id: entry_id.to_owned(),
                player_id: player_id.clone(),
                intent: PublicPortalIntent::ExploreWithReturnPossible,
            },
            CheckpointAction::Continue,
        );
        let entered = apply_action(1, entry, &fixture.path).expect("enter portal");
        assert_eq!(
            entered["careers"]["player"]["portal_state"]["state"],
            "entered"
        );
        assert_eq!(
            entered["careers"]["player"]["portal_state"]["intent"],
            "explore-with-return-possible"
        );
        assert_eq!(
            entered["careers"]["player"]["offers"],
            serde_json::json!({})
        );

        let return_id = "portal-return-public-1";
        let return_action = current_mutation_for_player(
            &fixture,
            &player_id,
            return_id,
            PublicCareersAction::ReturnToOriginalProgram {
                action_id: return_id.to_owned(),
                player_id: player_id.clone(),
            },
            CheckpointAction::Continue,
        );
        let returned =
            apply_action(1, return_action.clone(), &fixture.path).expect("return to original");
        assert_eq!(
            returned["careers"]["player"]["portal_state"]["state"],
            "withdrawn"
        );
        assert_eq!(
            returned["careers"]["player"]["portal_state"]["returned_to_original"],
            true
        );
        assert_eq!(
            returned["careers"]["player"]["offers"],
            serde_json::json!({})
        );
        let return_replay =
            apply_action(1, return_action, &fixture.path).expect("replay portal return");
        assert_eq!(return_replay["idempotentReplay"], true);
        assert_eq!(return_replay["careers"], returned["careers"]);

        let closed_fixture = fixture_at_day(21);
        initialize_fixture(&closed_fixture);
        let closed_initial = fingerprint(&closed_fixture.path);
        let closed_id = "portal-entry-after-close";
        let closed = current_mutation(
            &closed_fixture,
            closed_id,
            PublicCareersAction::EnterPortal {
                action_id: closed_id.to_owned(),
                player_id: closed_fixture.player_id.clone(),
                intent: PublicPortalIntent::IntendsToLeave,
            },
            CheckpointAction::Continue,
        );
        assert!(matches!(
            apply_action(1, closed, &closed_fixture.path),
            Err(CareersBoundaryError::Validation)
        ));
        assert_eq!(fingerprint(&closed_fixture.path), closed_initial);
    }

    #[test]
    fn atomic_portal_offer_acceptance_is_authoritative_replay_safe_and_rotation_isolated() {
        let mut fixture = fixture_at_day(10);
        initialize_atomic_portal_dependencies(&mut fixture);
        initialize_fixture(&fixture);

        let entry_id = "atomic-portal-entry";
        let entry = current_mutation(
            &fixture,
            entry_id,
            PublicCareersAction::EnterPortal {
                action_id: entry_id.to_owned(),
                player_id: fixture.player_id.clone(),
                intent: PublicPortalIntent::IntendsToLeave,
            },
            CheckpointAction::Continue,
        );
        apply_action(1, entry, &fixture.path).expect("enter atomic portal");

        let cancelled_publish_id = "atomic-portal-publish-cancel";
        let cancelled_publish = current_mutation(
            &fixture,
            cancelled_publish_id,
            PublicCareersAction::PublishPortalOffer {
                action_id: cancelled_publish_id.to_owned(),
                player_id: fixture.player_id.clone(),
            },
            CheckpointAction::Cancel,
        );
        let before_cancelled_publish = atomic_portal_fingerprint(&fixture.path);
        let cancelled = apply_action(1, cancelled_publish, &fixture.path)
            .expect("cancel authoritative offer publication");
        assert_eq!(cancelled["status"], "cancelled");
        assert_eq!(
            atomic_portal_fingerprint(&fixture.path),
            before_cancelled_publish,
            "cancelled publication must not write any participating authority"
        );

        let publish_id = "atomic-portal-publish";
        let publish = current_mutation(
            &fixture,
            publish_id,
            PublicCareersAction::PublishPortalOffer {
                action_id: publish_id.to_owned(),
                player_id: fixture.player_id.clone(),
            },
            CheckpointAction::Continue,
        );
        let published =
            apply_action(1, publish.clone(), &fixture.path).expect("publish authoritative offer");
        assert_eq!(
            published["careers"]["player"]["portal_state"]["state"],
            "contactable"
        );
        let offers = published["careers"]["player"]["offers"]
            .as_object()
            .expect("published offers");
        assert_eq!(offers.len(), 1);
        let (offer_id, offer) = offers.iter().next().expect("authoritative offer");
        let offer_id = offer_id.clone();
        let destination = offer["program_id"]
            .as_str()
            .expect("offer destination")
            .to_owned();
        let source_quote_id = offer["quoted_terms"]["source_quote_id"]
            .as_str()
            .expect("offer source quote")
            .to_owned();

        let published_replay = apply_action(1, publish.clone(), &fixture.path)
            .expect("replay authoritative publication");
        assert_eq!(published_replay["idempotentReplay"], true);
        assert_eq!(published_replay["careers"], published["careers"]);

        let store = SaveStore::open(&fixture.path).expect("published authority store");
        let economy = store
            .load_economy_state()
            .expect("published Economy")
            .expect("published Economy state");
        let authorization = economy.programs[&destination]
            .portal_offer_authorizations
            .get(&source_quote_id)
            .expect("Economy authorization");
        assert_eq!(authorization.offer_id, offer_id);
        assert_eq!(
            authorization.institutional_guarantee,
            offer["quoted_terms"]["institutional_guarantee"]
                .as_i64()
                .expect("institutional guarantee")
        );
        assert_eq!(
            authorization.collective_guarantee,
            offer["quoted_terms"]["collective_guarantee"]
                .as_i64()
                .expect("collective guarantee")
        );

        let cancel_accept_id = "atomic-portal-accept-cancel";
        let cancel_accept = current_mutation(
            &fixture,
            cancel_accept_id,
            PublicCareersAction::AcceptPortalOffer {
                action_id: cancel_accept_id.to_owned(),
                player_id: fixture.player_id.clone(),
                offer_id: offer_id.clone(),
            },
            CheckpointAction::Cancel,
        );
        let before_cancelled_accept = atomic_portal_fingerprint(&fixture.path);
        let cancelled =
            apply_action(1, cancel_accept, &fixture.path).expect("cancel atomic portal acceptance");
        assert_eq!(cancelled["status"], "cancelled");
        assert_eq!(
            atomic_portal_fingerprint(&fixture.path),
            before_cancelled_accept,
            "cancelled acceptance must roll back Careers, Economy, Basketball, journals, and checkpoint"
        );

        let stale_accept_id = "atomic-portal-accept-stale";
        let mut stale_accept = current_mutation(
            &fixture,
            stale_accept_id,
            PublicCareersAction::AcceptPortalOffer {
                action_id: stale_accept_id.to_owned(),
                player_id: fixture.player_id.clone(),
                offer_id: offer_id.clone(),
            },
            CheckpointAction::Continue,
        );
        stale_accept.expected_revision = stale_accept.expected_revision.saturating_sub(1);
        assert!(matches!(
            apply_action(1, stale_accept, &fixture.path),
            Err(CareersBoundaryError::Conflict)
        ));
        assert_eq!(
            atomic_portal_fingerprint(&fixture.path),
            before_cancelled_accept
        );

        let store = SaveStore::open(&fixture.path).expect("pre-accept roster store");
        let basketball_before = store
            .load_basketball_snapshot()
            .expect("pre-accept Basketball")
            .expect("pre-accept Basketball snapshot");
        let origin = fixture.program_id.clone();
        let accept_id = "atomic-portal-accept";
        let accept = current_mutation(
            &fixture,
            accept_id,
            PublicCareersAction::AcceptPortalOffer {
                action_id: accept_id.to_owned(),
                player_id: fixture.player_id.clone(),
                offer_id: offer_id.clone(),
            },
            CheckpointAction::Continue,
        );
        let accepted =
            apply_action(1, accept.clone(), &fixture.path).expect("accept authoritative offer");
        assert_eq!(
            accepted["careers"]["player"]["portal_state"]["state"],
            "enrolled"
        );
        assert_eq!(
            accepted["careers"]["player"]["current_program_id"],
            destination
        );

        let mut store = SaveStore::open(&fixture.path).expect("accepted authority store");
        let basketball_after = store
            .load_basketball_snapshot()
            .expect("accepted Basketball")
            .expect("accepted Basketball snapshot");
        assert_eq!(basketball_after.revision, basketball_before.revision + 1);
        assert!(
            basketball_after
                .rosters
                .iter()
                .find(|roster| roster.program_id.as_str() == destination)
                .expect("destination roster")
                .player_ids
                .iter()
                .any(|player_id| player_id.as_str() == fixture.player_id)
        );
        assert!(
            basketball_after
                .rosters
                .iter()
                .find(|roster| roster.program_id.as_str() == origin)
                .expect("origin roster")
                .player_ids
                .iter()
                .all(|player_id| player_id.as_str() != fixture.player_id)
        );
        let world = store
            .load_world_snapshot()
            .expect("accepted world")
            .expect("accepted world snapshot");
        for rotation in &basketball_after.rotations {
            let roster = basketball_after
                .rosters
                .iter()
                .find(|roster| roster.program_id == rotation.program_id)
                .expect("rotation roster");
            rotation
                .validate(roster, &basketball_after.players, &world.ruleset)
                .expect("accepted rotation remains valid");
            if rotation.program_id.as_str() != origin && rotation.program_id.as_str() != destination
            {
                assert_eq!(
                    Some(rotation),
                    basketball_before
                        .rotations
                        .iter()
                        .find(|before| before.program_id == rotation.program_id),
                    "unaffected rotations must not be repaired"
                );
            }
        }

        let economy = store
            .load_economy_state()
            .expect("settled Economy")
            .expect("settled Economy state");
        assert!(
            economy.programs[&destination]
                .portal_offer_settlements
                .values()
                .any(|settlement| settlement.offer_id == offer_id)
        );
        let careers = store
            .load_careers_index()
            .expect("accepted Careers")
            .expect("accepted Careers index");
        let checkpoint = store
            .load_orchestration_checkpoint()
            .expect("accepted checkpoint")
            .expect("accepted checkpoint record");
        let boundary: PersistedSeasonBoundary =
            serde_json::from_str(&checkpoint.payload_json).expect("accepted checkpoint payload");
        assert_eq!(
            boundary
                .domain_boundaries
                .iter()
                .find(|resume| resume.domain == DomainKind::Careers)
                .and_then(|resume| resume.state_reference.as_ref()),
            Some(&careers_state_reference(&careers).expect("Careers state reference"))
        );
        assert_eq!(
            boundary
                .domain_boundaries
                .iter()
                .find(|resume| resume.domain == DomainKind::Economy)
                .and_then(|resume| resume.state_reference.as_ref()),
            Some(&economy_state_reference(&economy, economy.revision).expect("Economy reference"))
        );

        let reopened = load(
            1,
            LoadRequest {
                contract_version: 1,
                request_id: "atomic-portal-relaunch".to_owned(),
                player_id: Some(fixture.player_id.clone()),
            },
            &fixture.path,
        )
        .expect("relaunch accepted portal state");
        assert_eq!(reopened["careers"]["player"], accepted["careers"]["player"]);

        let unrelated_rotation = basketball_after
            .rotations
            .iter()
            .find(|rotation| rotation.program_id.as_str() != destination)
            .expect("unrelated rotation")
            .clone();
        store
            .update_program_rotation(basketball_after.revision, unrelated_rotation)
            .expect("ordinary rotation save after portal acceptance");
        drop(store);
        let delayed_replay =
            apply_action(1, accept.clone(), &fixture.path).expect("delayed acceptance replay");
        assert_eq!(delayed_replay["idempotentReplay"], true);
        assert_eq!(delayed_replay["careers"], accepted["careers"]);
        let delayed_publication_replay =
            apply_action(1, publish, &fixture.path).expect("delayed publication replay");
        assert_eq!(delayed_publication_replay["idempotentReplay"], true);
        assert_eq!(delayed_publication_replay["careers"], published["careers"]);

        let store = SaveStore::open(&fixture.path).expect("post-rotation Careers store");
        let controlled_player_id = store
            .load_basketball_snapshot()
            .expect("post-rotation Basketball")
            .expect("post-rotation Basketball snapshot")
            .rosters
            .iter()
            .find(|roster| roster.program_id.as_str() == fixture.program_id)
            .and_then(|roster| roster.player_ids.first())
            .expect("remaining controlled player")
            .to_string();
        drop(store);
        let retention_id = "careers-after-ordinary-rotation";
        let retention = current_mutation_for_player(
            &fixture,
            &controlled_player_id,
            retention_id,
            PublicCareersAction::ApplyRetention {
                action_id: retention_id.to_owned(),
                player_id: controlled_player_id.clone(),
                kind: PublicRetentionKind::DiscussRolePath,
                quality: 700,
                attention_cost: 10,
            },
            CheckpointAction::Continue,
        );
        apply_action(1, retention, &fixture.path)
            .expect("ordinary Careers mutation remains legal after rotation save");

        let tampered_rows = Connection::open(&fixture.path)
            .expect("tamper connection")
            .execute(
                "UPDATE careers_journal
                 SET external_authorization_hash = ?1
                 WHERE request_id = ?2 AND operation = ?3",
                rusqlite::params!["0".repeat(64), accept_id, "accept-careers-portal-offer"],
            )
            .expect("tamper portal authorization witness");
        assert_eq!(tampered_rows, 1);
        assert!(matches!(
            apply_action(1, accept, &fixture.path),
            Err(CareersBoundaryError::Validation)
        ));
    }

    #[test]
    fn public_draft_declare_withdraw_and_finalize_enforce_eligibility_and_deadlines() {
        let fixture = fixture();
        initialize_fixture(&fixture);
        let declare_id = "draft-declare-public-1";
        let declare = current_mutation(
            &fixture,
            declare_id,
            PublicCareersAction::DeclareForDraft {
                action_id: declare_id.to_owned(),
                player_id: fixture.player_id.clone(),
                preserve_eligibility: true,
            },
            CheckpointAction::Continue,
        );
        let declared =
            apply_action(1, declare.clone(), &fixture.path).expect("declare while testing");
        assert_eq!(
            declared["careers"]["player"]["draft_state"]["state"],
            "testing"
        );
        assert_eq!(
            declared["careers"]["player"]["draft_state"]["preserve_eligibility"],
            true
        );
        let declared_replay = apply_action(1, declare, &fixture.path).expect("replay declaration");
        assert_eq!(declared_replay["idempotentReplay"], true);
        assert_eq!(declared_replay["careers"], declared["careers"]);

        let finalize_early_id = "draft-finalize-too-early";
        let finalize_early = current_mutation(
            &fixture,
            finalize_early_id,
            PublicCareersAction::FinalizeDraftDeclaration {
                action_id: finalize_early_id.to_owned(),
                player_id: fixture.player_id.clone(),
            },
            CheckpointAction::Continue,
        );
        let declared_stable = fingerprint(&fixture.path);
        assert!(matches!(
            apply_action(1, finalize_early, &fixture.path),
            Err(CareersBoundaryError::Validation)
        ));
        assert_eq!(fingerprint(&fixture.path), declared_stable);

        let withdraw_id = "draft-withdraw-public-1";
        let withdraw = current_mutation(
            &fixture,
            withdraw_id,
            PublicCareersAction::WithdrawFromDraft {
                action_id: withdraw_id.to_owned(),
                player_id: fixture.player_id.clone(),
            },
            CheckpointAction::Continue,
        );
        let withdrawn =
            apply_action(1, withdraw.clone(), &fixture.path).expect("withdraw before deadline");
        assert_eq!(
            withdrawn["careers"]["player"]["draft_state"]["state"],
            "withdrawn-to-college"
        );
        assert_eq!(
            withdrawn["careers"]["player"]["eligibility"]["college_eligible"],
            true
        );
        let withdraw_replay = apply_action(1, withdraw, &fixture.path).expect("replay withdrawal");
        assert_eq!(withdraw_replay["idempotentReplay"], true);
        assert_eq!(withdraw_replay["careers"], withdrawn["careers"]);
        let withdrawn_stable = fingerprint(&fixture.path);

        let repeat_id = "draft-withdraw-invalid-repeat";
        let repeat = current_mutation(
            &fixture,
            repeat_id,
            PublicCareersAction::WithdrawFromDraft {
                action_id: repeat_id.to_owned(),
                player_id: fixture.player_id.clone(),
            },
            CheckpointAction::Continue,
        );
        assert!(matches!(
            apply_action(1, repeat, &fixture.path),
            Err(CareersBoundaryError::Validation)
        ));
        assert_eq!(fingerprint(&fixture.path), withdrawn_stable);
        let reopened = load(
            1,
            LoadRequest {
                contract_version: 1,
                request_id: "draft-withdraw-reopen".to_owned(),
                player_id: Some(fixture.player_id.clone()),
            },
            &fixture.path,
        )
        .expect("reopen withdrawn player");
        assert_eq!(
            reopened["careers"]["player"],
            withdrawn["careers"]["player"]
        );
        {
            let store = SaveStore::open(&fixture.path).expect("withdrawn projection save");
            let raw = store
                .load_authoritative_save_snapshot()
                .expect("withdrawn raw Basketball");
            let (projected, _) =
                crate::dynasty::load_save(&store).expect("withdrawn projected Basketball");
            let raw_rotation = raw
                .basketball
                .rotations
                .iter()
                .find(|rotation| rotation.program_id.as_str() == fixture.program_id)
                .expect("raw controlled rotation");
            let projected_rotation = projected
                .basketball
                .rotations
                .iter()
                .find(|rotation| rotation.program_id.as_str() == fixture.program_id)
                .expect("projected controlled rotation");
            assert_eq!(
                projected_rotation, raw_rotation,
                "eligible Careers state must preserve the user's valid rotation"
            );
        }

        let final_fixture = fixture_at_day(0);
        initialize_fixture(&final_fixture);
        let testing_id = "draft-testing-before-calendar-advance";
        let testing = current_mutation(
            &final_fixture,
            testing_id,
            PublicCareersAction::DeclareForDraft {
                action_id: testing_id.to_owned(),
                player_id: final_fixture.player_id.clone(),
                preserve_eligibility: true,
            },
            CheckpointAction::Continue,
        );
        apply_action(1, testing, &final_fixture.path).expect("declare before calendar advance");
        {
            let mut store =
                SaveStore::open(&final_fixture.path).expect("calendar advance Careers save");
            let checkpoint = store
                .load_orchestration_checkpoint()
                .expect("calendar checkpoint")
                .expect("calendar checkpoint");
            store
                .advance_season_days_with_orchestration(
                    111,
                    &checkpoint.checkpoint_digest,
                    false,
                    |world, season, previous| {
                        let previous_boundary: PersistedSeasonBoundary =
                            serde_json::from_str(&previous.payload_json)
                                .map_err(|error| error.to_string())?;
                        let next =
                            sim_orchestrator::advance_persisted_season_boundary_preserving_supplemental(
                                &previous_boundary,
                                world,
                                season,
                            )
                            .map_err(|error| error.to_string())?;
                        orchestration_record("careers-calendar-advance", &next)
                            .map_err(|error| format!("{error:?}"))
                    },
                )
                .expect("advance calendar while Careers remains durable");
        }
        let advanced = load(
            1,
            LoadRequest {
                contract_version: 1,
                request_id: "draft-testing-after-calendar-advance".to_owned(),
                player_id: Some(final_fixture.player_id.clone()),
            },
            &final_fixture.path,
        )
        .expect("load Careers at canonical world day");
        assert_eq!(advanced["careers"]["index"]["day"], 111);
        let finalize_id = "draft-finalize-public-1";
        let finalize = current_mutation(
            &final_fixture,
            finalize_id,
            PublicCareersAction::FinalizeDraftDeclaration {
                action_id: finalize_id.to_owned(),
                player_id: final_fixture.player_id.clone(),
            },
            CheckpointAction::Continue,
        );
        let finalized =
            apply_action(1, finalize.clone(), &final_fixture.path).expect("finalize declaration");
        assert_eq!(
            finalized["careers"]["player"]["draft_state"]["state"],
            "declared-final"
        );
        assert_eq!(
            finalized["careers"]["player"]["eligibility"]["college_eligible"],
            false
        );
        assert_eq!(finalized["careers"]["index"]["day"], 111);
        let finalize_replay =
            apply_action(1, finalize, &final_fixture.path).expect("replay finalization");
        assert_eq!(finalize_replay["idempotentReplay"], true);
        assert_eq!(finalize_replay["careers"], finalized["careers"]);

        let store = SaveStore::open(&final_fixture.path).expect("reopen final declaration");
        let raw = store
            .load_authoritative_save_snapshot()
            .expect("raw Basketball authority");
        let raw_player = raw
            .basketball
            .players
            .iter()
            .find(|player| player.id.as_str() == final_fixture.player_id)
            .expect("raw declared player");
        assert!(raw_player.eligibility.remaining_seasons > 0);

        let (projected, season) =
            crate::dynasty::load_save(&store).expect("Careers-projected dynasty save");
        let projected_player = projected
            .basketball
            .players
            .iter()
            .find(|player| player.id.as_str() == final_fixture.player_id)
            .expect("projected declared player");
        assert_eq!(
            projected_player.eligibility.status,
            sim_models::EligibilityStatus::Exhausted
        );
        assert_eq!(projected_player.eligibility.remaining_seasons, 0);
        assert!(!projected_player.eligibility.can_compete());
        assert!(
            projected
                .basketball
                .rotations
                .iter()
                .find(|rotation| rotation.program_id.as_str() == final_fixture.program_id)
                .expect("repaired controlled rotation")
                .assignments
                .iter()
                .all(|assignment| assignment.player_id.as_str() != final_fixture.player_id),
            "final departure must be removed from the playable rotation"
        );

        let live = crate::live_game::load_competition_save(&store)
            .expect("Careers-projected live-game save");
        let scheduled = season
            .schedule
            .games
            .iter()
            .find(|game| {
                game.home_program_id.as_str() == final_fixture.program_id
                    || game.away_program_id.as_str() == final_fixture.program_id
            })
            .expect("controlled scheduled game");
        let input = crate::live_game::build_authoritative_game_input(&live, scheduled)
            .expect("live game after declaration");
        assert!(
            input
                .home
                .players
                .iter()
                .chain(input.away.players.iter())
                .all(|player| player.id.as_str() != final_fixture.player_id)
        );

        let next_world =
            sim_world::rollover_world_to_next_season(&projected.world).expect("next world");
        let next_basketball = sim_world::rollover_basketball_snapshot(
            &projected.basketball,
            &next_world.universe,
            &next_world.ruleset,
            7_777,
            next_world.calendar.season_year,
            None,
        )
        .expect("rollover projected Basketball");
        assert!(
            next_basketball
                .players
                .iter()
                .all(|player| player.id.as_str() != final_fixture.player_id),
            "final draft declaration must not silently return in year two"
        );

        drop(store);
        let relaunched =
            SaveStore::open(&final_fixture.path).expect("relaunch final declaration save");
        let (reloaded, _) =
            crate::dynasty::load_save(&relaunched).expect("relaunch projected dynasty");
        assert_eq!(
            reloaded
                .basketball
                .players
                .iter()
                .find(|player| player.id.as_str() == final_fixture.player_id)
                .expect("relaunch declared player")
                .eligibility
                .status,
            sim_models::EligibilityStatus::Exhausted
        );
    }

    #[test]
    fn native_mock_replay_cancel_redaction_blockers_and_domain_refs_are_exact() {
        let fixture = fixture();
        initialize(1, initialize_request(&fixture), &fixture.path).expect("initialize native");
        let initialized_fingerprint = fingerprint(&fixture.path);
        let mut mismatched_mode = initialize_request(&fixture);
        mismatched_mode.authority_mode = AuthorityMode::CoachCareer;
        assert!(matches!(
            initialize(1, mismatched_mode, &fixture.path),
            Err(CareersBoundaryError::Conflict)
        ));
        assert_eq!(fingerprint(&fixture.path), initialized_fingerprint);
        let store = SaveStore::open(&fixture.path).expect("store");
        let index = store.load_careers_index().expect("index").expect("Careers");
        let player = store
            .load_careers_player(&fixture.player_id)
            .expect("player load")
            .expect("player");
        let checkpoint = store
            .load_orchestration_checkpoint()
            .expect("checkpoint")
            .expect("checkpoint");
        let loaded_projection = load(
            1,
            LoadRequest {
                contract_version: 1,
                request_id: "public-player-read".into(),
                player_id: Some(fixture.player_id.clone()),
            },
            &fixture.path,
        )
        .expect("public player read");
        assert_public_projection(
            &loaded_projection,
            &[
                &index.authoritative_digest,
                &player.player_digest,
                &checkpoint.checkpoint_digest,
            ],
        );
        let boundary: PersistedSeasonBoundary =
            serde_json::from_str(&checkpoint.payload_json).expect("boundary");
        for reference in &fixture.preserved {
            assert_eq!(
                boundary
                    .domain_boundaries
                    .iter()
                    .find(|resume| resume.domain == reference.domain)
                    .and_then(|resume| resume.state_reference.as_ref()),
                Some(reference)
            );
        }
        drop(store);

        let risk = evaluate_risk(
            1,
            RiskRequest {
                contract_version: 1,
                request_id: "risk-read".into(),
                player_id: fixture.player_id.clone(),
            },
            &fixture.path,
        )
        .expect("risk");
        let risk_json = serde_json::to_string(&risk).expect("risk json");
        assert!(!risk_json.contains("exactInternalRisk"));
        assert!(!risk_json.contains("exact_internal_risk"));
        assert_public_projection(&risk, &[]);

        let mutation = MutationRequest {
            contract_version: 1,
            request_id: "native-mock-1".into(),
            expected_revision: index.revision,
            expected_player_revision: player.player_revision,
            checkpoint_action: CheckpointAction::Continue,
            action: PublicCareersAction::UpdateMockDraft {
                action_id: "native-mock-1".into(),
                player_id: fixture.player_id.clone(),
                evaluation_id: "native-evaluation-1".into(),
            },
        };
        let applied = apply_action(1, mutation.clone(), &fixture.path).expect("apply mock");
        let replay = apply_action(1, mutation.clone(), &fixture.path).expect("replay mock");
        assert_public_projection(&applied, &[]);
        assert_eq!(applied["actionResult"], replay["actionResult"]);
        assert_eq!(applied["careers"], replay["careers"]);
        assert_eq!(replay["idempotentReplay"], true);
        let stable = fingerprint(&fixture.path);

        let mut cancelled = mutation.clone();
        cancelled.request_id = "native-mock-cancel".into();
        cancelled.checkpoint_action = CheckpointAction::Cancel;
        let PublicCareersAction::UpdateMockDraft {
            action_id,
            evaluation_id,
            ..
        } = &mut cancelled.action
        else {
            panic!("mock draft fixture action changed");
        };
        *action_id = cancelled.request_id.clone();
        *evaluation_id = "cancelled-evaluation".into();
        let current_store = SaveStore::open(&fixture.path).expect("current");
        let current_index = current_store
            .load_careers_index()
            .expect("index")
            .expect("index");
        let current_player = current_store
            .load_careers_player(&fixture.player_id)
            .expect("player")
            .expect("player");
        drop(current_store);
        let stale_request_id = "native-mock-stale";
        let stale = apply_action(
            1,
            MutationRequest {
                contract_version: 1,
                request_id: stale_request_id.into(),
                expected_revision: current_index.revision.saturating_add(1),
                expected_player_revision: current_player.player_revision,
                checkpoint_action: CheckpointAction::Continue,
                action: PublicCareersAction::UpdateMockDraft {
                    action_id: stale_request_id.into(),
                    player_id: fixture.player_id.clone(),
                    evaluation_id: "stale-evaluation".into(),
                },
            },
            &fixture.path,
        );
        assert!(matches!(stale, Err(CareersBoundaryError::Conflict)));
        assert_eq!(fingerprint(&fixture.path), stable);
        cancelled.expected_revision = current_index.revision;
        cancelled.expected_player_revision = current_player.player_revision;
        let cancelled_result = apply_action(1, cancelled, &fixture.path).expect("cancel command");
        assert_eq!(cancelled_result["status"], "cancelled");
        assert_eq!(fingerprint(&fixture.path), stable);

        for action in blocked_actions(&current_player.player) {
            let blocked = classify_careers_action_for_persistence(&action)
                .map_err(CareersBoundaryError::from);
            assert!(matches!(
                blocked,
                Err(CareersBoundaryError::AtomicAuthorityUnavailable)
            ));
            let unavailable = CareersBoundaryError::AtomicAuthorityUnavailable;
            assert_eq!(unavailable.code(), "atomic-authority-unavailable");
            assert_eq!(unavailable.message(), ATOMIC_AUTHORITY_COPY);
            assert!(!unavailable.retryable());
            assert_eq!(fingerprint(&fixture.path), stable);
        }
        let reopened = SaveStore::open(&fixture.path).expect("restart");
        assert!(
            reopened
                .load_careers_index()
                .expect("restart load")
                .is_some()
        );
    }
}
