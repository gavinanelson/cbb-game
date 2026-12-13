use std::collections::BTreeSet;
use std::path::Path;

use crate::Result as BoundaryResult;
#[cfg(not(target_os = "android"))]
use napi::{Env, Task, bindgen_prelude::AsyncTask};
#[cfg(not(target_os = "android"))]
use napi_derive::napi;
use serde::{Deserialize, Serialize};
use sim_economy::{
    AgreementStatus, AgreementTerms, BudgetPurpose, BuyoutClause, CapCharge, CoachChangeClause,
    CoachEmploymentAuthorizationReceipt, DealPortability, EconomyAction, EconomyState,
    EndorsementDeal, EndorsementDrivers, JournalEntry, PlayerCompensationAgreement,
    ProgramEndorsementMarket, ResourceSource, SeasonBudget, SponsorCategory, TransferRequest,
    initialize_production_economy,
};
use sim_models::ProgramId;
use sim_orchestrator::{
    PersistedSeasonBoundary, attach_persisted_economy_boundary, attach_persisted_programs_boundary,
    create_persisted_season_boundary, create_persisted_season_boundary_with_recruiting_and_economy,
    validate_persisted_season_boundary_with_economy,
    validate_persisted_season_boundary_with_economy_and_programs,
    validate_persisted_season_boundary_with_recruiting_and_economy,
};
use sim_storage::DatabaseLease;
use sim_world::{
    EconomyPersistenceResult, OrchestrationCheckpointRecord, PersistenceError,
    ProgramsAuthorityIndex, SaveStore,
};

use crate::{boundary_error, validate_database_path, validate_json_size};

const CONTRACT_VERSION: u16 = 1;

#[cfg(not(target_os = "android"))]
#[napi(js_name = "executeEconomyCommand")]
pub fn execute_economy_command(
    input_json: String,
    database_path: String,
) -> AsyncTask<ExecuteEconomyTask> {
    AsyncTask::new(ExecuteEconomyTask {
        input_json,
        database_path,
    })
}

#[cfg(not(target_os = "android"))]
pub struct ExecuteEconomyTask {
    input_json: String,
    database_path: String,
}

#[cfg(not(target_os = "android"))]
impl Task for ExecuteEconomyTask {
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
    let command = serde_json::from_str::<EconomyCommand>(input_json)
        .map_err(|error| boundary_error("Invalid economy command", error))?;
    let _lease = DatabaseLease::acquire_authorized(Path::new(database_path))
        .map_err(|error| boundary_error("Could not lease save database", error))?;
    let response = match execute(command, Path::new(database_path)) {
        Ok(result) => NativeOutcome::success(result),
        Err(error) => NativeOutcome::failure(error.code()),
    };
    let output = serde_json::to_string(&response)
        .map_err(|error| boundary_error("Could not encode economy result", error))?;
    validate_json_size(&output)?;
    Ok(output)
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
enum EconomyCommand {
    InitializeEconomy {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: InitializeRequest,
    },
    LoadEconomy {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: LoadRequest,
    },
    SignAgreement {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: SignAgreementRequest,
    },
    PayAgreementYear {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: PayAgreementRequest,
    },
    SignEndorsement {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: SignEndorsementRequest,
    },
    AdvanceEndorsementMarket {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: AdvanceMarketRequest,
    },
    CompleteTransfer {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: CompleteTransferRequest,
    },
    CutPlayer {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: AgreementMutationRequest,
    },
    RecordCoachDeparture {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: CoachDepartureRequest,
    },
    AdvanceEconomySeason {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: AdvanceSeasonRequest,
    },
    QuoteBuyout {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: QuoteBuyoutRequest,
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
struct AgreementInput {
    agreement_id: String,
    player_id: String,
    program_id: String,
    start_season: u16,
    institutional_annual: Vec<i64>,
    collective_annual: Vec<i64>,
    guaranteed: bool,
    buyout: BuyoutInput,
    coach_change_clause: CoachChangeInput,
}

impl AgreementInput {
    fn into_domain(self) -> PlayerCompensationAgreement {
        PlayerCompensationAgreement {
            schema_version: sim_economy::ECONOMY_SCHEMA_VERSION,
            id: self.agreement_id,
            player_id: self.player_id,
            program_id: self.program_id,
            start_season: self.start_season,
            terms: AgreementTerms {
                institutional_annual: self.institutional_annual,
                collective_annual: self.collective_annual,
            },
            guaranteed: self.guaranteed,
            buyout: self.buyout.into_domain(),
            coach_change_clause: self.coach_change_clause.into_domain(),
            status: AgreementStatus::Offered,
            paid_year_indices: BTreeSet::new(),
            liability_suspended_on_transfer: 0,
            history: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
enum BuyoutInput {
    None,
    RemainingPercent {
        #[serde(rename = "basisPoints")]
        basis_points: u16,
    },
    Fixed {
        amount: i64,
    },
}

impl BuyoutInput {
    fn into_domain(self) -> BuyoutClause {
        match self {
            Self::None => BuyoutClause::None,
            Self::RemainingPercent { basis_points } => {
                BuyoutClause::RemainingPercent { basis_points }
            }
            Self::Fixed { amount } => BuyoutClause::Fixed { amount },
        }
    }
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
enum CoachChangeInput {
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

impl CoachChangeInput {
    fn into_domain(self) -> CoachChangeClause {
        match self {
            Self::None => CoachChangeClause::None,
            Self::EliminateIfNamedCoachLeaves { coach_id } => {
                CoachChangeClause::EliminateIfNamedCoachLeaves { coach_id }
            }
            Self::SetPercentIfNamedCoachLeaves {
                coach_id,
                basis_points,
            } => CoachChangeClause::SetPercentIfNamedCoachLeaves {
                coach_id,
                basis_points,
            },
        }
    }
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SignAgreementRequest {
    #[serde(flatten)]
    base: MutationBase,
    purpose: BudgetPurpose,
    agreement: AgreementInput,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PayAgreementRequest {
    #[serde(flatten)]
    base: MutationBase,
    agreement_id: String,
    year_index: u8,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AgreementMutationRequest {
    #[serde(flatten)]
    base: MutationBase,
    agreement_id: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EndorsementInput {
    deal_id: String,
    player_id: String,
    category: SponsorCategory,
    annual_value: i64,
    term_years: u8,
    portability: DealPortability,
}

impl EndorsementInput {
    fn into_domain(self) -> EndorsementDeal {
        EndorsementDeal {
            schema_version: sim_economy::ECONOMY_SCHEMA_VERSION,
            id: self.deal_id,
            player_id: self.player_id,
            category: self.category,
            annual_value: self.annual_value,
            term_years: self.term_years,
            portability: self.portability,
            signed: true,
        }
    }
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SignEndorsementRequest {
    #[serde(flatten)]
    base: MutationBase,
    program_id: String,
    deal: EndorsementInput,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct DriversInput {
    fan_engagement: u16,
    exposure: u16,
    recent_success: u16,
    marketing_quality: u16,
    reputation: u16,
    star_power: u16,
}

impl From<DriversInput> for EndorsementDrivers {
    fn from(value: DriversInput) -> Self {
        Self {
            fan_engagement: value.fan_engagement,
            exposure: value.exposure,
            recent_success: value.recent_success,
            marketing_quality: value.marketing_quality,
            reputation: value.reputation,
            star_power: value.star_power,
        }
    }
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AdvanceMarketRequest {
    #[serde(flatten)]
    base: MutationBase,
    program_id: String,
    drivers: DriversInput,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CompleteTransferRequest {
    #[serde(flatten)]
    base: MutationBase,
    old_agreement_id: String,
    completed_years: u8,
    new_agreement: AgreementInput,
    payer_source: ResourceSource,
    recipient_source: ResourceSource,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CoachDepartureRequest {
    #[serde(flatten)]
    base: MutationBase,
    program_id: String,
    coach_id: String,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AdvanceSeasonRequest {
    #[serde(flatten)]
    base: MutationBase,
    season: u16,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct QuoteBuyoutRequest {
    contract_version: u16,
    request_id: String,
    expected_revision: u64,
    expected_digest: String,
    expected_checkpoint_digest: String,
    agreement_id: String,
    completed_years: u8,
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
enum EconomyBoundaryError {
    NotFound,
    Conflict,
    Validation,
    FutureSchema,
    Native,
}

impl EconomyBoundaryError {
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

impl From<PersistenceError> for EconomyBoundaryError {
    fn from(error: PersistenceError) -> Self {
        match error {
            PersistenceError::WorldNotFound
            | PersistenceError::SeasonNotFound
            | PersistenceError::OrchestrationNotFound
            | PersistenceError::RecruitingNotFound
            | PersistenceError::EconomyNotFound => Self::NotFound,
            PersistenceError::FutureSchema(_) => Self::FutureSchema,
            PersistenceError::EconomyRevisionConflict
            | PersistenceError::EconomyRequestConflict
            | PersistenceError::OrchestrationRevisionConflict
            | PersistenceError::EconomyAlreadyExists => Self::Conflict,
            PersistenceError::InvalidEconomyState(_)
            | PersistenceError::InvalidOrchestrationBoundary(_)
            | PersistenceError::EconomyCancelled => Self::Validation,
            _ => Self::Native,
        }
    }
}

impl From<serde_json::Error> for EconomyBoundaryError {
    fn from(_: serde_json::Error) -> Self {
        Self::Validation
    }
}

fn execute(
    command: EconomyCommand,
    database_path: &Path,
) -> Result<serde_json::Value, EconomyBoundaryError> {
    match command {
        EconomyCommand::InitializeEconomy {
            contract_version,
            request,
        } => initialize(contract_version, request, database_path),
        EconomyCommand::LoadEconomy {
            contract_version,
            request,
        } => load(contract_version, request, database_path),
        EconomyCommand::QuoteBuyout {
            contract_version,
            request,
        } => quote_buyout(contract_version, request, database_path),
        EconomyCommand::SignAgreement {
            contract_version,
            request,
        } => {
            let hash = request_hash(&request)?;
            let action = EconomyAction::SignAgreement {
                agreement: request.agreement.clone().into_domain(),
                purpose: request.purpose,
            };
            mutate(
                contract_version,
                request.base,
                hash,
                database_path,
                "sign-agreement",
                action,
            )
        }
        EconomyCommand::PayAgreementYear {
            contract_version,
            request,
        } => {
            let hash = request_hash(&request)?;
            let action = EconomyAction::PayAgreementYear {
                agreement_id: request.agreement_id,
                year_index: request.year_index,
            };
            mutate(
                contract_version,
                request.base,
                hash,
                database_path,
                "pay-agreement-year",
                action,
            )
        }
        EconomyCommand::SignEndorsement {
            contract_version,
            request,
        } => {
            let hash = request_hash(&request)?;
            let action = EconomyAction::SignEndorsementDeal {
                program_id: request.program_id,
                deal: request.deal.into_domain(),
            };
            mutate(
                contract_version,
                request.base,
                hash,
                database_path,
                "sign-endorsement",
                action,
            )
        }
        EconomyCommand::AdvanceEndorsementMarket {
            contract_version,
            request,
        } => {
            let hash = request_hash(&request)?;
            let action = EconomyAction::AdvanceEndorsementMarket {
                program_id: request.program_id,
                drivers: request.drivers.into(),
            };
            mutate(
                contract_version,
                request.base,
                hash,
                database_path,
                "advance-endorsement-market",
                action,
            )
        }
        EconomyCommand::CompleteTransfer {
            contract_version,
            request,
        } => {
            let hash = request_hash(&request)?;
            let action = EconomyAction::CompleteTransfer {
                request: TransferRequest {
                    old_agreement_id: request.old_agreement_id,
                    completed_years: request.completed_years,
                    new_agreement: request.new_agreement.into_domain(),
                    payer_source: request.payer_source,
                    recipient_source: request.recipient_source,
                },
            };
            mutate(
                contract_version,
                request.base,
                hash,
                database_path,
                "complete-transfer",
                action,
            )
        }
        EconomyCommand::CutPlayer {
            contract_version,
            request,
        } => {
            let hash = request_hash(&request)?;
            let action = EconomyAction::CutPlayer {
                agreement_id: request.agreement_id,
            };
            mutate(
                contract_version,
                request.base,
                hash,
                database_path,
                "cut-player",
                action,
            )
        }
        EconomyCommand::RecordCoachDeparture {
            contract_version,
            request,
        } => {
            let hash = request_hash(&request)?;
            let action = EconomyAction::RecordCoachDeparture {
                program_id: request.program_id,
                coach_id: request.coach_id,
            };
            mutate(
                contract_version,
                request.base,
                hash,
                database_path,
                "record-coach-departure",
                action,
            )
        }
        EconomyCommand::AdvanceEconomySeason {
            contract_version,
            request,
        } => {
            let hash = request_hash(&request)?;
            let action = EconomyAction::AdvanceSeason {
                season: request.season,
            };
            mutate(
                contract_version,
                request.base,
                hash,
                database_path,
                "advance-economy-season",
                action,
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
    let command = serde_json::from_value::<EconomyCommand>(serde_json::json!({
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
) -> Result<serde_json::Value, EconomyBoundaryError> {
    validate_request(
        contract_version,
        request.contract_version,
        &request.request_id,
    )?;
    if !valid_digest(&request.expected_checkpoint_digest) {
        return Err(EconomyBoundaryError::Validation);
    }
    let program_id =
        ProgramId::new(request.program_id.clone()).map_err(|_| EconomyBoundaryError::Validation)?;
    let mut store = SaveStore::open(database_path)?;
    let world = store
        .load_world_snapshot()?
        .ok_or(EconomyBoundaryError::NotFound)?;
    let season = store
        .load_season_snapshot()?
        .ok_or(EconomyBoundaryError::NotFound)?;
    let recruiting = store
        .load_recruiting_state()?
        .ok_or(EconomyBoundaryError::NotFound)?;
    if recruiting
        .production_context
        .as_ref()
        .is_none_or(|context| context.user_program_id != program_id)
    {
        return Err(EconomyBoundaryError::Validation);
    }
    let state = initialize_production_economy(&world, &season, &program_id)
        .map_err(|_| EconomyBoundaryError::Validation)?;
    let request_hash = request_hash(&request)?;
    let request_id = request.request_id.clone();
    let cancelled = matches!(request.checkpoint_action, CheckpointAction::Cancel);
    let programs = store.load_programs_index()?;
    let persisted = store.initialize_economy_with_orchestration(
        &request.request_id,
        &request_hash,
        &request.expected_checkpoint_digest,
        state,
        cancelled,
        |world, season, recruiting, economy, previous| {
            build_checkpoint_record(
                &request_id,
                world,
                season,
                Some(recruiting),
                economy,
                programs.as_ref(),
                previous,
            )
        },
    );
    if cancelled {
        if !matches!(persisted, Err(PersistenceError::EconomyCancelled))
            || store.load_economy_state()?.is_some()
        {
            return Err(EconomyBoundaryError::Native);
        }
        return encode(&EconomyCommandResult {
            contract_version: CONTRACT_VERSION,
            request_id: request.request_id,
            status: CommandStatus::Cancelled,
            idempotent_replay: false,
            economy: None,
            quote: None,
        });
    }
    encode_persisted(request.request_id, persisted?)
}

fn load(
    contract_version: u16,
    request: LoadRequest,
    database_path: &Path,
) -> Result<serde_json::Value, EconomyBoundaryError> {
    validate_request(
        contract_version,
        request.contract_version,
        &request.request_id,
    )?;
    let store = SaveStore::open(database_path)?;
    let state = store
        .load_economy_state()?
        .ok_or(EconomyBoundaryError::NotFound)?;
    let checkpoint = load_boundary(&store, &state)?;
    encode(&EconomyCommandResult {
        contract_version: CONTRACT_VERSION,
        request_id: request.request_id,
        status: CommandStatus::Loaded,
        idempotent_replay: false,
        economy: Some(build_view(&state, &checkpoint)?),
        quote: None,
    })
}

fn quote_buyout(
    contract_version: u16,
    request: QuoteBuyoutRequest,
    database_path: &Path,
) -> Result<serde_json::Value, EconomyBoundaryError> {
    validate_request(
        contract_version,
        request.contract_version,
        &request.request_id,
    )?;
    if !valid_digest(&request.expected_digest) || !valid_digest(&request.expected_checkpoint_digest)
    {
        return Err(EconomyBoundaryError::Validation);
    }
    let store = SaveStore::open(database_path)?;
    let state = store
        .load_economy_state()?
        .ok_or(EconomyBoundaryError::NotFound)?;
    let checkpoint = load_boundary(&store, &state)?;
    let digest = state
        .authoritative_digest()
        .map_err(|_| EconomyBoundaryError::Validation)?;
    if state.revision != request.expected_revision
        || digest != request.expected_digest
        || checkpoint.checkpoint_digest != request.expected_checkpoint_digest
    {
        return Err(EconomyBoundaryError::Conflict);
    }
    let quote = state
        .quote_buyout(&request.agreement_id, request.completed_years)
        .map_err(|_| EconomyBoundaryError::Validation)?;
    encode(&EconomyCommandResult {
        contract_version: CONTRACT_VERSION,
        request_id: request.request_id,
        status: CommandStatus::Loaded,
        idempotent_replay: false,
        economy: Some(build_view(&state, &checkpoint)?),
        quote: Some(serde_json::to_value(quote)?),
    })
}

fn mutate(
    contract_version: u16,
    base: MutationBase,
    request_hash: String,
    database_path: &Path,
    operation: &'static str,
    action: EconomyAction,
) -> Result<serde_json::Value, EconomyBoundaryError> {
    validate_request(contract_version, base.contract_version, &base.request_id)?;
    if !valid_digest(&base.expected_digest) || !valid_digest(&base.expected_checkpoint_digest) {
        return Err(EconomyBoundaryError::Validation);
    }
    let mut store = SaveStore::open(database_path)?;
    let before = store
        .load_economy_state()?
        .ok_or(EconomyBoundaryError::NotFound)?;
    let before_checkpoint = load_boundary(&store, &before)?;
    let request_id = base.request_id.clone();
    let cancelled = matches!(base.checkpoint_action, CheckpointAction::Cancel);
    let programs = store.load_programs_index()?;
    let persisted = store.mutate_economy_with_orchestration(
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
                .map(|_| ())
                .map_err(|error| error.to_string())
        },
        |world, season, recruiting, economy, previous| {
            build_checkpoint_record(
                &request_id,
                world,
                season,
                recruiting,
                economy,
                programs.as_ref(),
                previous,
            )
        },
    );
    if cancelled {
        if !matches!(persisted, Err(PersistenceError::EconomyCancelled)) {
            return Err(EconomyBoundaryError::Native);
        }
        let after = store
            .load_economy_state()?
            .ok_or(EconomyBoundaryError::NotFound)?;
        let after_checkpoint = load_boundary(&store, &after)?;
        if after != before || after_checkpoint != before_checkpoint {
            return Err(EconomyBoundaryError::Native);
        }
        return encode(&EconomyCommandResult {
            contract_version: CONTRACT_VERSION,
            request_id: base.request_id,
            status: CommandStatus::Cancelled,
            idempotent_replay: false,
            economy: Some(build_view(&after, &after_checkpoint)?),
            quote: None,
        });
    }
    encode_persisted(base.request_id, persisted?)
}

fn build_checkpoint_record(
    request_id: &str,
    world: &sim_models::WorldSnapshot,
    season: &sim_models::SeasonSnapshot,
    recruiting: Option<&sim_recruiting::RecruitingState>,
    economy: &EconomyState,
    programs: Option<&ProgramsAuthorityIndex>,
    previous: &OrchestrationCheckpointRecord,
) -> Result<OrchestrationCheckpointRecord, String> {
    let sequence = previous.sequence.saturating_add(1);
    let predecessor = Some(previous.checkpoint_digest.clone());
    let mut boundary = if let Some(recruiting) = recruiting {
        create_persisted_season_boundary_with_recruiting_and_economy(
            world,
            season,
            recruiting,
            economy,
            sequence,
            predecessor,
        )
    } else {
        let mut boundary = create_persisted_season_boundary(world, season, sequence, predecessor)
            .map_err(|error| error.to_string())?;
        attach_persisted_economy_boundary(&mut boundary, economy)
            .map_err(|error| error.to_string())?;
        Ok(boundary)
    }
    .map_err(|error| error.to_string())?;
    if let Some(programs) = programs {
        attach_persisted_programs_boundary(&mut boundary, programs)
            .map_err(|error| error.to_string())?;
    }
    orchestration_record(request_id, &boundary).map_err(|error| format!("{error:?}"))
}

fn load_boundary(
    store: &SaveStore,
    economy: &EconomyState,
) -> Result<OrchestrationCheckpointRecord, EconomyBoundaryError> {
    let checkpoint = store
        .load_orchestration_checkpoint()?
        .ok_or(EconomyBoundaryError::NotFound)?;
    let world = store
        .load_world_snapshot()?
        .ok_or(EconomyBoundaryError::NotFound)?;
    let season = store
        .load_season_snapshot()?
        .ok_or(EconomyBoundaryError::NotFound)?;
    let recruiting = store.load_recruiting_state()?;
    let programs = store.load_programs_index()?;
    let boundary: PersistedSeasonBoundary = serde_json::from_str(&checkpoint.payload_json)?;
    match (recruiting.as_ref(), programs.as_ref()) {
        (Some(recruiting), _) => validate_persisted_season_boundary_with_recruiting_and_economy(
            &boundary, &world, &season, recruiting, economy,
        ),
        (None, Some(programs)) => validate_persisted_season_boundary_with_economy_and_programs(
            &boundary, &world, &season, economy, programs,
        ),
        (None, None) => {
            validate_persisted_season_boundary_with_economy(&boundary, &world, &season, economy)
        }
    }
    .map_err(|_| EconomyBoundaryError::Validation)?;
    if checkpoint.checkpoint_digest != boundary.authoritative_digest {
        return Err(EconomyBoundaryError::Validation);
    }
    Ok(checkpoint)
}

fn orchestration_record(
    request_id: &str,
    boundary: &PersistedSeasonBoundary,
) -> Result<OrchestrationCheckpointRecord, EconomyBoundaryError> {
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
    persisted: EconomyPersistenceResult,
) -> Result<serde_json::Value, EconomyBoundaryError> {
    encode(&EconomyCommandResult {
        contract_version: CONTRACT_VERSION,
        request_id,
        status: CommandStatus::Applied,
        idempotent_replay: persisted.idempotent_replay,
        economy: Some(build_view(&persisted.state, &persisted.checkpoint)?),
        quote: None,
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
struct EconomyCommandResult {
    contract_version: u16,
    request_id: String,
    status: CommandStatus,
    idempotent_replay: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    economy: Option<EconomyView>,
    #[serde(skip_serializing_if = "Option::is_none")]
    quote: Option<serde_json::Value>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct EconomyView {
    revision: u64,
    digest: String,
    checkpoint_digest: String,
    checkpoint_sequence: u64,
    current_season: u16,
    program_id: String,
    cash: SourceBalances,
    liabilities: SourceBalances,
    budgets: Vec<SeasonBudget>,
    cap_charges: Vec<CapCharge>,
    agreements: Vec<PlayerCompensationAgreement>,
    endorsement_market: ProgramEndorsementMarket,
    coach_employment_authorizations: Vec<CoachEmploymentAuthorizationReceipt>,
    recent_ledger_entries: Vec<JournalEntry>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SourceBalances {
    operating: i64,
    institutional: i64,
    collective: i64,
}

fn build_view(
    state: &EconomyState,
    checkpoint: &OrchestrationCheckpointRecord,
) -> Result<EconomyView, EconomyBoundaryError> {
    let context = state
        .production_context
        .as_ref()
        .ok_or(EconomyBoundaryError::Validation)?;
    let program_id = context.user_program_id.to_string();
    let program = state
        .programs
        .get(&program_id)
        .ok_or(EconomyBoundaryError::Validation)?;
    let cash = SourceBalances {
        operating: program
            .cash_balance(ResourceSource::Operating)
            .map_err(|_| EconomyBoundaryError::Validation)?,
        institutional: program
            .cash_balance(ResourceSource::Institutional)
            .map_err(|_| EconomyBoundaryError::Validation)?,
        collective: program
            .cash_balance(ResourceSource::Collective)
            .map_err(|_| EconomyBoundaryError::Validation)?,
    };
    let liabilities = SourceBalances {
        operating: 0,
        institutional: program
            .liability_balance(ResourceSource::Institutional)
            .map_err(|_| EconomyBoundaryError::Validation)?,
        collective: program
            .liability_balance(ResourceSource::Collective)
            .map_err(|_| EconomyBoundaryError::Validation)?,
    };
    let agreements = state
        .agreements
        .values()
        .filter(|agreement| agreement.program_id == program_id)
        .cloned()
        .collect();
    let recent_ledger_entries = program
        .ledger
        .entries
        .iter()
        .rev()
        .take(50)
        .cloned()
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    Ok(EconomyView {
        revision: state.revision,
        digest: state
            .authoritative_digest()
            .map_err(|_| EconomyBoundaryError::Validation)?,
        checkpoint_digest: checkpoint.checkpoint_digest.clone(),
        checkpoint_sequence: checkpoint.sequence,
        current_season: state.current_season,
        program_id,
        cash,
        liabilities,
        // The desktop displays at most eight approved budgets. Keep the
        // full ledger for historical settlements, page forward as years pass.
        budgets: program
            .budgets
            .range(state.current_season..)
            .take(8)
            .map(|(_, budget)| budget.clone())
            .collect(),
        cap_charges: program.cap_charges.clone(),
        agreements,
        endorsement_market: program.endorsement_market.clone(),
        coach_employment_authorizations: program
            .coach_employment_authorizations
            .values()
            .cloned()
            .collect(),
        recent_ledger_entries,
    })
}

fn validate_request(
    outer_contract_version: u16,
    inner_contract_version: u16,
    request_id: &str,
) -> Result<(), EconomyBoundaryError> {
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
        return Err(EconomyBoundaryError::Validation);
    }
    Ok(())
}

fn request_hash(value: &impl Serialize) -> Result<String, EconomyBoundaryError> {
    let bytes = serde_json::to_vec(value).map_err(|_| EconomyBoundaryError::Validation)?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

fn valid_digest(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn encode(value: &impl Serialize) -> Result<serde_json::Value, EconomyBoundaryError> {
    serde_json::to_value(value).map_err(|_| EconomyBoundaryError::Validation)
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};
    use std::sync::{Arc, Barrier};
    use std::thread;

    use rusqlite::Connection;
    use serde_json::{Value, json};
    use sim_orchestrator::{
        create_persisted_season_boundary, create_persisted_season_boundary_with_recruiting,
    };
    use sim_recruiting::initialize_production_recruiting;
    use sim_storage::BackupVerifier;
    use sim_world::{PersistenceError, SaveBackupVerifier, SaveStore};

    use super::{
        EconomyBoundaryError, EconomyCommand, execute, orchestration_record, request_hash,
    };

    fn create_save(root: &tempfile::TempDir, name: &str, seed: u64) -> (PathBuf, String, String) {
        let path = root.path().join(name);
        let mut store = SaveStore::open(&path).expect("open generated save");
        let world = store
            .create_generated_world(seed, 2026)
            .expect("create generated save");
        let season = store
            .load_season_snapshot()
            .expect("load season")
            .expect("season");
        let program_id = world.universe.programs[0].id.clone();
        let bootstrap = create_persisted_season_boundary(&world, &season, 0, None)
            .expect("create initial boundary");
        let bootstrap_record =
            orchestration_record("economy-test-bootstrap", &bootstrap).expect("record");
        store
            .initialize_orchestration_checkpoint(bootstrap_record.clone())
            .expect("persist initial boundary");
        let recruiting = initialize_production_recruiting(&world, &season, &program_id)
            .expect("initialize recruiting");
        let recruiting_hash = blake3::hash(b"economy-test-recruiting")
            .to_hex()
            .to_string();
        let recruiting_request_id = "economy-test-recruiting";
        let persisted = store
            .initialize_recruiting_with_orchestration(
                recruiting_request_id,
                &recruiting_hash,
                &bootstrap_record.checkpoint_digest,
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
                    orchestration_record(recruiting_request_id, &boundary)
                        .map_err(|error| format!("{error:?}"))
                },
            )
            .expect("persist recruiting");
        (
            path,
            program_id.to_string(),
            persisted.checkpoint.checkpoint_digest,
        )
    }

    fn run(path: &Path, kind: &str, request: Value) -> Result<Value, EconomyBoundaryError> {
        let command = serde_json::from_value::<EconomyCommand>(json!({
            "kind": kind,
            "contractVersion": 1,
            "request": request,
        }))
        .expect("valid economy command");
        execute(command, path)
    }

    #[test]
    fn carried_economy_loads_and_mutates_after_recruiting_reset() {
        let root = tempfile::tempdir().expect("root");
        let (path, program_id, checkpoint_digest) =
            create_save(&root, "carried-without-recruiting.sqlite", 47);
        let initialized = run(
            &path,
            "initialize-economy",
            json!({
                "contractVersion": 1,
                "requestId": "carried-economy-initialize",
                "programId": program_id,
                "expectedCheckpointDigest": checkpoint_digest,
                "checkpointAction": "continue",
            }),
        )
        .expect("initialize Economy");
        let connection = Connection::open(&path).expect("open reset fixture");
        connection
            .execute_batch(
                "DELETE FROM recruiting_journal;
                 DELETE FROM recruiting_state;",
            )
            .expect("reset Recruiting");
        drop(connection);

        let loaded = run(
            &path,
            "load-economy",
            json!({
                "contractVersion": 1,
                "requestId": "carried-economy-load",
            }),
        )
        .expect("load carried Economy without Recruiting");
        assert_eq!(loaded["economy"], initialized["economy"]);
        let request = json!({
            "contractVersion": 1,
            "requestId": "carried-economy-mutation",
            "expectedRevision": loaded["economy"]["revision"],
            "expectedDigest": loaded["economy"]["digest"],
            "expectedCheckpointDigest": loaded["economy"]["checkpointDigest"],
            "checkpointAction": "continue",
            "programId": program_id,
            "drivers": {
                "fanEngagement": 700,
                "exposure": 690,
                "recentSuccess": 710,
                "marketingQuality": 680,
                "reputation": 720,
                "starPower": 730
            }
        });
        let applied = run(&path, "advance-endorsement-market", request.clone())
            .expect("mutate carried Economy");
        let replay = run(&path, "advance-endorsement-market", request)
            .expect("replay carried Economy mutation");
        assert_eq!(
            applied["economy"]["revision"].as_u64(),
            loaded["economy"]["revision"]
                .as_u64()
                .map(|revision| revision + 1)
        );
        assert_eq!(replay["idempotentReplay"], true);
        assert_eq!(replay["economy"]["digest"], applied["economy"]["digest"]);
        let store = SaveStore::open(&path).expect("reopen carried Economy");
        let checkpoint = store
            .load_orchestration_checkpoint()
            .expect("load checkpoint")
            .expect("checkpoint");
        let boundary: sim_orchestrator::PersistedSeasonBoundary =
            serde_json::from_str(&checkpoint.payload_json).expect("decode checkpoint");
        let recruiting = boundary
            .domain_boundaries
            .iter()
            .find(|candidate| candidate.domain == sim_orchestrator::DomainKind::Recruiting)
            .expect("Recruiting boundary");
        assert!(recruiting.state_reference.is_none());
        assert!(recruiting.blocker.is_some());
        let economy = boundary
            .domain_boundaries
            .iter()
            .find(|candidate| candidate.domain == sim_orchestrator::DomainKind::Economy)
            .expect("Economy boundary");
        assert!(economy.state_reference.is_some());
        assert!(economy.blocker.is_none());
    }

    fn economy(result: &Value) -> &Value {
        result.get("economy").expect("economy view")
    }

    fn mutation_request(view: &Value, request_id: &str, action: &str) -> Value {
        json!({
            "contractVersion": 1,
            "requestId": request_id,
            "expectedRevision": view["revision"],
            "expectedDigest": view["digest"],
            "expectedCheckpointDigest": view["checkpointDigest"],
            "checkpointAction": action,
        })
    }

    fn agreement_request(mut base: Value, program_id: &str) -> Value {
        let object = base.as_object_mut().expect("base object");
        object.insert("purpose".to_owned(), json!("acquisition"));
        object.insert(
            "agreement".to_owned(),
            json!({
                "agreementId": "agreement-native-1",
                "playerId": "player-native-1",
                "programId": program_id,
                "startSeason": 2026,
                "institutionalAnnual": [10_000_000, 10_000_000],
                "collectiveAnnual": [5_000_000, 5_000_000],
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
        base
    }

    #[test]
    fn production_economy_is_deterministic_and_reopens_with_coarse_authority_view() {
        let root = tempfile::tempdir().expect("temporary directory");
        let (first_path, first_program, first_checkpoint) = create_save(&root, "first.sqlite", 42);
        let (second_path, second_program, second_checkpoint) =
            create_save(&root, "second.sqlite", 42);
        assert_eq!(first_program, second_program);
        let initialize = |program_id: &str, checkpoint: &str| {
            json!({
                "contractVersion": 1,
                "requestId": "economy-initialize-1",
                "programId": program_id,
                "expectedCheckpointDigest": checkpoint,
                "checkpointAction": "continue",
            })
        };
        let first = run(
            &first_path,
            "initialize-economy",
            initialize(&first_program, &first_checkpoint),
        )
        .expect("initialize first");
        let first_replay = run(
            &first_path,
            "initialize-economy",
            initialize(&first_program, &first_checkpoint),
        )
        .expect("replay first initialization");
        let second = run(
            &second_path,
            "initialize-economy",
            initialize(&second_program, &second_checkpoint),
        )
        .expect("initialize second");
        assert_eq!(economy(&first)["digest"], economy(&second)["digest"]);
        assert_eq!(first_replay["idempotentReplay"], json!(true));
        assert_eq!(economy(&first_replay), economy(&first));
        assert_eq!(economy(&first)["cash"], economy(&second)["cash"]);
        assert_eq!(economy(&first)["budgets"], economy(&second)["budgets"]);
        assert_eq!(economy(&first)["revision"], json!(0));
        assert_eq!(
            economy(&first)["budgets"]
                .as_array()
                .expect("budgets")
                .len(),
            8
        );

        drop(SaveStore::open(&first_path).expect("reopen save"));
        let loaded = run(
            &first_path,
            "load-economy",
            json!({
                "contractVersion": 1,
                "requestId": "economy-load-1",
            }),
        )
        .expect("load reopened economy");
        assert_eq!(economy(&loaded)["digest"], economy(&first)["digest"]);
    }

    #[test]
    fn command_journey_enforces_cancel_replay_cas_and_tamper_detection() {
        let root = tempfile::tempdir().expect("temporary directory");
        let (path, program_id, checkpoint) = create_save(&root, "journey.sqlite", 91);
        let initialized = run(
            &path,
            "initialize-economy",
            json!({
                "contractVersion": 1,
                "requestId": "economy-initialize-journey",
                "programId": program_id,
                "expectedCheckpointDigest": checkpoint,
                "checkpointAction": "continue",
            }),
        )
        .expect("initialize economy");
        let initial = economy(&initialized);

        let cancelled_request = agreement_request(
            mutation_request(initial, "economy-sign-cancel", "cancel"),
            &program_id,
        );
        let cancelled = run(&path, "sign-agreement", cancelled_request).expect("cancel agreement");
        assert_eq!(cancelled["status"], json!("cancelled"));
        assert_eq!(economy(&cancelled)["digest"], initial["digest"]);
        assert_eq!(
            economy(&cancelled)["checkpointDigest"],
            initial["checkpointDigest"]
        );

        let applied_request = agreement_request(
            mutation_request(initial, "economy-sign-apply", "continue"),
            &program_id,
        );
        let applied =
            run(&path, "sign-agreement", applied_request.clone()).expect("sign agreement");
        let applied_view = economy(&applied);
        assert_eq!(applied_view["revision"], json!(1));
        assert_ne!(applied_view["digest"], initial["digest"]);
        assert_eq!(
            applied_view["agreements"]
                .as_array()
                .expect("agreements")
                .len(),
            1
        );

        let replay = run(&path, "sign-agreement", applied_request).expect("replay command");
        assert_eq!(replay["idempotentReplay"], json!(true));
        assert_eq!(economy(&replay)["digest"], applied_view["digest"]);
        assert_eq!(
            economy(&replay)["checkpointDigest"],
            applied_view["checkpointDigest"]
        );

        let stale = run(&path, "cut-player", {
            let mut request = mutation_request(initial, "economy-stale-cas", "continue");
            request
                .as_object_mut()
                .expect("request")
                .insert("agreementId".to_owned(), json!("agreement-native-1"));
            request
        });
        assert!(matches!(stale, Err(EconomyBoundaryError::Conflict)));

        let connection = Connection::open(&path).expect("open raw database");
        connection
            .execute(
                "UPDATE economy_state SET payload_json = payload_json || ' ' WHERE singleton = 1",
                [],
            )
            .expect("tamper economy bytes");
        drop(connection);
        let store = SaveStore::open(&path).expect("open tampered save");
        assert!(matches!(
            store.load_economy_state(),
            Err(PersistenceError::EconomyDigestMismatch)
        ));
    }

    #[test]
    fn strict_contract_rejects_unknown_fields_and_changed_idempotent_payload() {
        let root = tempfile::tempdir().expect("temporary directory");
        let (path, program_id, checkpoint) = create_save(&root, "strict.sqlite", 93);
        let initialized = run(
            &path,
            "initialize-economy",
            json!({
                "contractVersion": 1,
                "requestId": "economy-initialize-strict",
                "programId": program_id,
                "expectedCheckpointDigest": checkpoint,
                "checkpointAction": "continue",
            }),
        )
        .expect("initialize");
        let initial = economy(&initialized);
        let request = agreement_request(
            mutation_request(initial, "economy-request-conflict", "continue"),
            &program_id,
        );
        run(&path, "sign-agreement", request.clone()).expect("first request");
        let mut changed = request;
        changed["agreement"]["institutionalAnnual"] = json!([12_500_000, 10_000_000]);
        assert!(matches!(
            run(&path, "sign-agreement", changed),
            Err(EconomyBoundaryError::Conflict)
        ));

        let invalid = serde_json::from_value::<EconomyCommand>(json!({
            "kind": "load-economy",
            "contractVersion": 1,
            "request": {
                "contractVersion": 1,
                "requestId": "strict-unknown",
                "unexpected": true
            }
        }));
        assert!(invalid.is_err());

        let hash = request_hash(&json!({"strict": true})).expect("request digest");
        assert_eq!(hash.len(), 64);
    }

    #[test]
    fn backup_authority_digest_covers_economy_request_metadata() {
        let root = tempfile::tempdir().expect("temporary directory");
        let (path, program_id, checkpoint) = create_save(&root, "backup.sqlite", 97);
        run(
            &path,
            "initialize-economy",
            json!({
                "contractVersion": 1,
                "requestId": "economy-initialize-backup",
                "programId": program_id,
                "expectedCheckpointDigest": checkpoint,
                "checkpointAction": "continue",
            }),
        )
        .expect("initialize economy");

        let connection = Connection::open(&path).expect("open backup verifier");
        let metadata = SaveBackupVerifier
            .verify_metadata(&connection)
            .expect("verify backup metadata");
        let original = SaveBackupVerifier
            .verify_authoritative_digest(&connection, &metadata)
            .expect("verify original authority digest");
        connection
            .execute(
                "UPDATE economy_journal SET operation = 'tampered-operation' WHERE revision = 0",
                [],
            )
            .expect("tamper request operation");
        let changed = SaveBackupVerifier
            .verify_authoritative_digest(&connection, &metadata)
            .expect("valid-shaped tamper remains digestible");
        assert_ne!(
            changed, original,
            "request metadata must contribute to the backup authority digest"
        );
        connection
            .execute(
                "UPDATE economy_journal SET request_hash = 'malformed' WHERE revision = 0",
                [],
            )
            .expect("malform request digest");
        assert!(
            SaveBackupVerifier
                .verify_authoritative_digest(&connection, &metadata)
                .is_err(),
            "malformed journal request metadata must fail backup verification"
        );
    }

    #[test]
    fn concurrent_initializers_and_duplicate_mutations_converge_idempotently() {
        let root = tempfile::tempdir().expect("temporary directory");
        let (path, program_id, checkpoint) = create_save(&root, "concurrent.sqlite", 101);
        let initialize_request = json!({
            "contractVersion": 1,
            "requestId": "economy-concurrent-initialize",
            "programId": program_id,
            "expectedCheckpointDigest": checkpoint,
            "checkpointAction": "continue",
        });
        let barrier = Arc::new(Barrier::new(3));
        let mut handles = Vec::new();
        for _ in 0..2 {
            let thread_barrier = Arc::clone(&barrier);
            let thread_path = path.clone();
            let thread_request = initialize_request.clone();
            handles.push(thread::spawn(move || {
                thread_barrier.wait();
                run(&thread_path, "initialize-economy", thread_request)
            }));
        }
        barrier.wait();
        let initialized = handles
            .into_iter()
            .map(|handle| handle.join().expect("initializer thread"))
            .collect::<Result<Vec<_>, _>>()
            .expect("both initializers converge");
        assert_eq!(
            initialized
                .iter()
                .filter(|result| result["idempotentReplay"] == json!(true))
                .count(),
            1
        );
        assert_eq!(
            economy(&initialized[0])["digest"],
            economy(&initialized[1])["digest"]
        );

        let initial = economy(&initialized[0]);
        let sign_request = agreement_request(
            mutation_request(initial, "economy-concurrent-sign", "continue"),
            &program_id,
        );
        let barrier = Arc::new(Barrier::new(3));
        let mut handles = Vec::new();
        for _ in 0..2 {
            let thread_barrier = Arc::clone(&barrier);
            let thread_path = path.clone();
            let thread_request = sign_request.clone();
            handles.push(thread::spawn(move || {
                thread_barrier.wait();
                run(&thread_path, "sign-agreement", thread_request)
            }));
        }
        barrier.wait();
        let signed = handles
            .into_iter()
            .map(|handle| handle.join().expect("mutation thread"))
            .collect::<Result<Vec<_>, _>>()
            .expect("duplicate mutations converge");
        assert_eq!(
            signed
                .iter()
                .filter(|result| result["idempotentReplay"] == json!(true))
                .count(),
            1
        );
        assert_eq!(economy(&signed[0])["revision"], json!(1));
        assert_eq!(economy(&signed[0])["digest"], economy(&signed[1])["digest"]);

        let current = economy(&signed[0]);
        let first_changed = {
            let mut request = agreement_request(
                mutation_request(current, "economy-concurrent-conflict", "continue"),
                &program_id,
            );
            request["agreement"]["agreementId"] = json!("agreement-concurrent-conflict");
            request["agreement"]["playerId"] = json!("player-native-2");
            request
        };
        let mut second_changed = first_changed.clone();
        second_changed["agreement"]["institutionalAnnual"] = json!([11_000_000, 10_000_000]);
        let barrier = Arc::new(Barrier::new(3));
        let first_handle = {
            let thread_barrier = Arc::clone(&barrier);
            let thread_path = path.clone();
            thread::spawn(move || {
                thread_barrier.wait();
                run(&thread_path, "sign-agreement", first_changed)
            })
        };
        let second_handle = {
            let thread_barrier = Arc::clone(&barrier);
            let thread_path = path.clone();
            thread::spawn(move || {
                thread_barrier.wait();
                run(&thread_path, "sign-agreement", second_changed)
            })
        };
        barrier.wait();
        let changed_results = [
            first_handle.join().expect("first conflicting thread"),
            second_handle.join().expect("second conflicting thread"),
        ];
        assert_eq!(
            changed_results
                .iter()
                .filter(|result| result.is_ok())
                .count(),
            1
        );
        assert_eq!(
            changed_results
                .iter()
                .filter(|result| matches!(result, Err(EconomyBoundaryError::Conflict)))
                .count(),
            1
        );
        let loaded = run(
            &path,
            "load-economy",
            json!({
                "contractVersion": 1,
                "requestId": "economy-concurrent-final-load",
            }),
        )
        .expect("load converged economy");
        assert_eq!(economy(&loaded)["revision"], json!(2));
        assert_eq!(
            economy(&loaded)["agreements"]
                .as_array()
                .expect("agreements")
                .len(),
            2
        );
    }
}
