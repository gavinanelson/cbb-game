use std::{collections::BTreeMap, path::Path};

use crate::Result as BoundaryResult;
#[cfg(not(target_os = "android"))]
use napi::{Env, Task, bindgen_prelude::AsyncTask};
#[cfg(not(target_os = "android"))]
use napi_derive::napi;
use serde::{Deserialize, Serialize};
use sim_economy::ResourceSource;
use sim_orchestrator::{
    DomainKind, PersistedSeasonBoundary, programs_state_reference,
    validate_persisted_season_boundary,
};
use sim_programs::{
    AttachedExpectation, AuthorityActor, BoosterPurpose, BoosterRequest, CoachContract,
    CoachProfile, ExpectationMetric, FacilityCategory, JobOffer, PROGRAMS_SCHEMA_VERSION,
    ProgramInstitution, ProgramsAction, ProgramsActionResult,
};
use sim_storage::DatabaseLease;
use sim_world::{
    InstitutionalAction, InstitutionalActionResult, InstitutionalPersistenceResult,
    OrchestrationCheckpointRecord, PersistenceError, ProgramsAuthorityIndex,
    ProgramsPersistenceResult, ProgramsProjection, SaveStore,
};

use crate::{boundary_error, validate_database_path, validate_json_size};

const CONTRACT_VERSION: u16 = 1;

#[cfg(not(target_os = "android"))]
#[napi(js_name = "executeProgramsCommand")]
pub fn execute_programs_command(
    input_json: String,
    database_path: String,
) -> AsyncTask<ExecuteProgramsTask> {
    AsyncTask::new(ExecuteProgramsTask {
        input_json,
        database_path,
    })
}

#[cfg(not(target_os = "android"))]
pub struct ExecuteProgramsTask {
    input_json: String,
    database_path: String,
}

#[cfg(not(target_os = "android"))]
impl Task for ExecuteProgramsTask {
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
    let command = serde_json::from_str::<ProgramsCommand>(input_json)
        .map_err(|error| boundary_error("Invalid Programs command", error))?;
    let _lease = DatabaseLease::acquire_authorized(Path::new(database_path))
        .map_err(|error| boundary_error("Could not lease save database", error))?;
    let response = match execute(command, Path::new(database_path)) {
        Ok(result) => NativeOutcome::success(result),
        Err(error) => NativeOutcome::failure(error.code()),
    };
    let output = serde_json::to_string(&response)
        .map_err(|error| boundary_error("Could not encode Programs result", error))?;
    validate_json_size(&output)?;
    Ok(output)
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
enum ProgramsCommand {
    LoadPrograms {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: LoadRequest,
    },
    SubmitBoosterRequest {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: SubmitBoosterRequest,
    },
    ApplyProgramsAction {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: ApplyProgramsActionRequest,
    },
    ApplyInstitutionalAction {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: ApplyInstitutionalActionRequest,
    },
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct LoadRequest {
    contract_version: u16,
    request_id: String,
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
enum CheckpointAction {
    Continue,
    Cancel,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SubmitBoosterRequest {
    contract_version: u16,
    request_id: String,
    expected_revision: u64,
    expected_digest: String,
    expected_orchestration_refs_hash: String,
    expected_checkpoint_digest: String,
    checkpoint_action: CheckpointAction,
    booster_request_id: String,
    requested_amount: i64,
    purpose: BoosterPurpose,
    resolution_day: u16,
    expectation: BoosterExpectationInput,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ApplyProgramsActionRequest {
    contract_version: u16,
    request_id: String,
    expected_revision: u64,
    expected_digest: String,
    expected_orchestration_refs_hash: String,
    expected_checkpoint_digest: String,
    checkpoint_action: CheckpointAction,
    action: PublicProgramsAction,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ApplyInstitutionalActionRequest {
    contract_version: u16,
    request_id: String,
    expected_programs_revision: u64,
    expected_programs_digest: String,
    expected_programs_orchestration_refs_hash: String,
    expected_economy_revision: u64,
    expected_economy_digest: String,
    expected_checkpoint_digest: String,
    checkpoint_action: CheckpointAction,
    action: PublicInstitutionalAction,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    tag = "action",
    deny_unknown_fields
)]
enum PublicInstitutionalAction {
    StartFundedFacilityProject {
        authorization_id: String,
        project_id: String,
        program_id: String,
        resource_source: ResourceSource,
        amount: i64,
        valid_through_day: u16,
        category: FacilityCategory,
        target_level: u8,
        minimum_stage_days: u16,
    },
    MaintainFundedFacility {
        authorization_id: String,
        maintenance_id: String,
        program_id: String,
        resource_source: ResourceSource,
        amount: i64,
        valid_through_day: u16,
        category: FacilityCategory,
    },
    EmployFundedCoach {
        authorization_id: String,
        program_id: String,
        coach_id: String,
        contract_id: String,
        resource_source: ResourceSource,
        term_years: u8,
        annual_salary: i64,
        buyout: i64,
        baseline_job_security: u16,
        valid_through_day: u16,
    },
    PayCoachContractSeason {
        payment_event_id: String,
        employment_authorization_id: String,
        program_id: String,
        coach_id: String,
        contract_id: String,
        season: u16,
        payment_day: u16,
    },
    FireCoachWithSettlement {
        settlement_authorization_id: String,
        settlement_event_id: String,
        employment_authorization_id: String,
        program_id: String,
        reason: String,
        settlement_day: u16,
        valid_through_day: u16,
    },
    AcceptFundedJobOffer {
        authorization_id: String,
        departure_authorization_id: String,
        offer_id: String,
        destination_program_id: String,
    },
}

impl PublicInstitutionalAction {
    fn validate(&self) -> Result<(), ProgramsBoundaryError> {
        let (authorization_id, record_id, program_id, amount, secondary_id) = match self {
            Self::StartFundedFacilityProject {
                authorization_id,
                project_id,
                program_id,
                amount,
                ..
            } => (authorization_id, project_id, program_id, *amount, None),
            Self::MaintainFundedFacility {
                authorization_id,
                maintenance_id,
                program_id,
                amount,
                ..
            } => (authorization_id, maintenance_id, program_id, *amount, None),
            Self::EmployFundedCoach {
                authorization_id,
                contract_id,
                program_id,
                annual_salary,
                ..
            } => (
                authorization_id,
                contract_id,
                program_id,
                *annual_salary,
                None,
            ),
            Self::PayCoachContractSeason {
                payment_event_id,
                contract_id,
                program_id,
                ..
            } => (payment_event_id, contract_id, program_id, 1, None),
            Self::FireCoachWithSettlement {
                settlement_authorization_id,
                settlement_event_id,
                program_id,
                ..
            } => (
                settlement_authorization_id,
                settlement_event_id,
                program_id,
                1,
                None,
            ),
            Self::AcceptFundedJobOffer {
                authorization_id,
                departure_authorization_id,
                offer_id,
                destination_program_id,
            } => (
                authorization_id,
                offer_id,
                destination_program_id,
                1,
                Some(departure_authorization_id),
            ),
        };
        validate_identifier(authorization_id)?;
        validate_programs_entity_identifier(record_id)?;
        validate_programs_entity_identifier(program_id)?;
        if let Some(secondary_id) = secondary_id {
            validate_identifier(secondary_id)?;
        }
        if amount <= 0 {
            return Err(ProgramsBoundaryError::Validation);
        }
        Ok(())
    }

    fn into_domain(self) -> InstitutionalAction {
        match self {
            Self::StartFundedFacilityProject {
                authorization_id,
                project_id,
                program_id,
                resource_source,
                amount,
                valid_through_day,
                category,
                target_level,
                minimum_stage_days,
            } => InstitutionalAction::StartFundedFacilityProject {
                authorization_id,
                project_id,
                program_id,
                resource_source,
                amount,
                valid_through_day,
                category,
                target_level,
                minimum_stage_days,
            },
            Self::MaintainFundedFacility {
                authorization_id,
                maintenance_id,
                program_id,
                resource_source,
                amount,
                valid_through_day,
                category,
            } => InstitutionalAction::MaintainFundedFacility {
                authorization_id,
                maintenance_id,
                program_id,
                resource_source,
                amount,
                valid_through_day,
                category,
            },
            Self::EmployFundedCoach {
                authorization_id,
                program_id,
                coach_id,
                contract_id,
                resource_source,
                term_years,
                annual_salary,
                buyout,
                baseline_job_security,
                valid_through_day,
            } => InstitutionalAction::EmployFundedCoach {
                authorization_id,
                program_id,
                coach_id,
                contract_id,
                resource_source,
                term_years,
                annual_salary,
                buyout,
                baseline_job_security,
                valid_through_day,
            },
            Self::PayCoachContractSeason {
                payment_event_id,
                employment_authorization_id,
                program_id,
                coach_id,
                contract_id,
                season,
                payment_day,
            } => InstitutionalAction::PayCoachContractSeason {
                payment_event_id,
                employment_authorization_id,
                program_id,
                coach_id,
                contract_id,
                season,
                payment_day,
            },
            Self::FireCoachWithSettlement {
                settlement_authorization_id,
                settlement_event_id,
                employment_authorization_id,
                program_id,
                reason,
                settlement_day,
                valid_through_day,
            } => InstitutionalAction::FireCoachWithSettlement {
                settlement_authorization_id,
                settlement_event_id,
                employment_authorization_id,
                program_id,
                reason,
                settlement_day,
                valid_through_day,
            },
            Self::AcceptFundedJobOffer {
                authorization_id,
                departure_authorization_id,
                offer_id,
                destination_program_id,
            } => InstitutionalAction::AcceptFundedJobOffer {
                authorization_id,
                departure_authorization_id,
                offer_id,
                destination_program_id,
            },
        }
    }
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case", tag = "action", deny_unknown_fields)]
enum PublicProgramsAction {
    AdvanceFacilityProject {
        action_id: String,
        program_id: String,
        project_id: String,
    },
}

impl PublicProgramsAction {
    fn action_id(&self) -> &str {
        match self {
            Self::AdvanceFacilityProject { action_id, .. } => action_id,
        }
    }
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BoosterExpectationInput {
    metric: ExpectationMetric,
    target: u16,
    promise_weight: u16,
    explanation: String,
}

impl BoosterExpectationInput {
    fn into_domain(self) -> AttachedExpectation {
        AttachedExpectation {
            metric: self.metric,
            target: self.target,
            promise_weight: self.promise_weight,
            explanation: self.explanation,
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
enum ProgramsBoundaryError {
    NotFound,
    Conflict,
    Validation,
    AtomicAuthorityUnavailable,
    FutureSchema,
    Native,
}

impl ProgramsBoundaryError {
    const fn code(&self) -> &'static str {
        match self {
            Self::NotFound => "not-found",
            Self::Conflict => "conflict",
            Self::Validation => "validation-failed",
            Self::AtomicAuthorityUnavailable => "atomic-authority-unavailable",
            Self::FutureSchema => "future-schema",
            Self::Native => "native-failure",
        }
    }
}

impl From<PersistenceError> for ProgramsBoundaryError {
    fn from(error: PersistenceError) -> Self {
        match error {
            PersistenceError::WorldNotFound
            | PersistenceError::SeasonNotFound
            | PersistenceError::OrchestrationNotFound
            | PersistenceError::ProgramsNotFound
            | PersistenceError::EconomyNotFound => Self::NotFound,
            PersistenceError::ProgramsRevisionConflict
            | PersistenceError::ProgramsRequestConflict
            | PersistenceError::EconomyRevisionConflict
            | PersistenceError::EconomyRequestConflict
            | PersistenceError::OrchestrationRevisionConflict
            | PersistenceError::ProgramsAlreadyExists => Self::Conflict,
            PersistenceError::ProgramsAtomicAuthorityUnavailable(_) => {
                Self::AtomicAuthorityUnavailable
            }
            PersistenceError::FutureSchema(_) => Self::FutureSchema,
            PersistenceError::InvalidProgramsState(_)
            | PersistenceError::InvalidOrchestrationBoundary(_)
            | PersistenceError::ProgramsCancelled
            | PersistenceError::ProgramsDigestMismatch => Self::Validation,
            PersistenceError::InvalidEconomyState(_)
            | PersistenceError::EconomyCancelled
            | PersistenceError::EconomyDigestMismatch => Self::Validation,
            _ => Self::Native,
        }
    }
}

impl From<serde_json::Error> for ProgramsBoundaryError {
    fn from(_: serde_json::Error) -> Self {
        Self::Validation
    }
}

fn execute(
    command: ProgramsCommand,
    database_path: &Path,
) -> Result<serde_json::Value, ProgramsBoundaryError> {
    match command {
        ProgramsCommand::LoadPrograms {
            contract_version,
            request,
        } => load(contract_version, request, database_path),
        ProgramsCommand::SubmitBoosterRequest {
            contract_version,
            request,
        } => submit_booster_request(contract_version, request, database_path),
        ProgramsCommand::ApplyProgramsAction {
            contract_version,
            request,
        } => apply_programs_action(contract_version, request, database_path),
        ProgramsCommand::ApplyInstitutionalAction {
            contract_version,
            request,
        } => apply_institutional_action(contract_version, request, database_path),
    }
}

fn load(
    contract_version: u16,
    request: LoadRequest,
    database_path: &Path,
) -> Result<serde_json::Value, ProgramsBoundaryError> {
    validate_request(
        contract_version,
        request.contract_version,
        &request.request_id,
    )?;
    let store = SaveStore::open(database_path)?;
    let projection = store
        .load_programs_projection()?
        .ok_or(ProgramsBoundaryError::NotFound)?;
    let checkpoint = load_boundary(&store, &projection.index)?;
    let job_security = store.load_programs_controlled_job_security()?;
    encode(&ProgramsCommandResult {
        contract_version: CONTRACT_VERSION,
        request_id: request.request_id,
        status: CommandStatus::Loaded,
        idempotent_replay: false,
        programs: Some(build_view(projection, &checkpoint, job_security)),
        action_result: None,
        institutional_result: None,
        economy: None,
    })
}

fn submit_booster_request(
    contract_version: u16,
    request: SubmitBoosterRequest,
    database_path: &Path,
) -> Result<serde_json::Value, ProgramsBoundaryError> {
    validate_request(
        contract_version,
        request.contract_version,
        &request.request_id,
    )?;
    validate_identifier(&request.booster_request_id)?;
    if !valid_digest(&request.expected_digest)
        || !valid_digest(&request.expected_orchestration_refs_hash)
        || !valid_digest(&request.expected_checkpoint_digest)
        || request.requested_amount <= 0
        || request.expectation.target == 0
        || request.expectation.promise_weight == 0
        || request.expectation.promise_weight > 1_000
        || request.expectation.explanation.trim().is_empty()
        || request.expectation.explanation.len() > 500
    {
        return Err(ProgramsBoundaryError::Validation);
    }
    validate_expectation_target(&request.expectation)?;

    let mut store = SaveStore::open(database_path)?;
    let before = store
        .load_programs_projection()?
        .ok_or(ProgramsBoundaryError::NotFound)?;
    let before_checkpoint = load_boundary(&store, &before.index)?;
    let before_security = store.load_programs_controlled_job_security()?;
    if request.resolution_day < before.index.day {
        return Err(ProgramsBoundaryError::Validation);
    }

    let controlled_coach = before
        .controlled_coach
        .as_ref()
        .filter(|coach| before.controlled_program.head_coach_id.as_deref() == Some(&coach.id))
        .ok_or(ProgramsBoundaryError::Validation)?;
    let action = ProgramsAction::SubmitBoosterRequest {
        action_id: request.request_id.clone(),
        actor: AuthorityActor::User,
        request: BoosterRequest {
            schema_version: PROGRAMS_SCHEMA_VERSION,
            id: request.booster_request_id.clone(),
            program_id: before.controlled_program.id.clone(),
            requesting_coach_id: Some(controlled_coach.id.clone()),
            requested_amount: request.requested_amount,
            purpose: request.purpose,
            coach_credibility: controlled_coach.donor_reputation,
            fundraising_ability: u16::from(controlled_coach.abilities.fundraising),
            estimated_probability_low_basis_points: 0,
            estimated_probability_high_basis_points: 10_000,
            expectation: request.expectation.clone().into_domain(),
            submitted_day: before.index.day,
            resolution_day: request.resolution_day,
        },
    };
    let hash = request_hash(&request)?;
    let cancelled = matches!(request.checkpoint_action, CheckpointAction::Cancel);
    let persisted = store.apply_programs_action_with_orchestration(
        &request.request_id,
        &hash,
        request.expected_revision,
        &request.expected_digest,
        &request.expected_orchestration_refs_hash,
        &request.expected_checkpoint_digest,
        action,
        cancelled,
    );
    if cancelled {
        if !matches!(persisted, Err(PersistenceError::ProgramsCancelled)) {
            return Err(ProgramsBoundaryError::Native);
        }
        let after = store
            .load_programs_projection()?
            .ok_or(ProgramsBoundaryError::NotFound)?;
        let after_checkpoint = load_boundary(&store, &after.index)?;
        let after_security = store.load_programs_controlled_job_security()?;
        if after != before
            || after_checkpoint != before_checkpoint
            || after_security != before_security
        {
            return Err(ProgramsBoundaryError::Native);
        }
        return encode(&ProgramsCommandResult {
            contract_version: CONTRACT_VERSION,
            request_id: request.request_id,
            status: CommandStatus::Cancelled,
            idempotent_replay: false,
            programs: Some(build_view(after, &after_checkpoint, after_security)),
            action_result: None,
            institutional_result: None,
            economy: None,
        });
    }
    let persisted = persisted?;
    let job_security = store.load_programs_controlled_job_security()?;
    encode_persisted(request.request_id, persisted, job_security)
}

fn apply_programs_action(
    contract_version: u16,
    request: ApplyProgramsActionRequest,
    database_path: &Path,
) -> Result<serde_json::Value, ProgramsBoundaryError> {
    validate_request(
        contract_version,
        request.contract_version,
        &request.request_id,
    )?;
    if request.action.action_id() != request.request_id
        || !valid_digest(&request.expected_digest)
        || !valid_digest(&request.expected_orchestration_refs_hash)
        || !valid_digest(&request.expected_checkpoint_digest)
    {
        return Err(ProgramsBoundaryError::Validation);
    }
    let (action_id, program_id, project_id) = match &request.action {
        PublicProgramsAction::AdvanceFacilityProject {
            action_id,
            program_id,
            project_id,
        } => {
            validate_identifier(action_id)?;
            validate_programs_entity_identifier(program_id)?;
            validate_programs_entity_identifier(project_id)?;
            (action_id.clone(), program_id.clone(), project_id.clone())
        }
    };

    let mut store = SaveStore::open(database_path)?;
    let before = store
        .load_programs_projection()?
        .ok_or(ProgramsBoundaryError::NotFound)?;
    let before_checkpoint = load_boundary(&store, &before.index)?;
    let before_security = store.load_programs_controlled_job_security()?;
    if program_id != before.index.control.anchor_program_id
        || program_id != before.index.production_context.controlled_program_id
        || before.controlled_program.id != program_id
    {
        return Err(ProgramsBoundaryError::AtomicAuthorityUnavailable);
    }
    let project = before
        .controlled_program
        .projects
        .get(&project_id)
        .ok_or(ProgramsBoundaryError::Validation)?;
    if project.program_id != program_id
        || project.authorization.amount <= 0
        || project.authorization.source_quote_id.is_empty()
        || matches!(
            project.stage,
            sim_programs::ProjectStage::Completed | sim_programs::ProjectStage::Cancelled
        )
    {
        return Err(ProgramsBoundaryError::Validation);
    }
    let action = ProgramsAction::AdvanceFacilityProject {
        action_id,
        program_id,
        project_id,
    };
    let hash = request_hash(&request)?;
    let cancelled = matches!(request.checkpoint_action, CheckpointAction::Cancel);
    let persisted = store.apply_programs_action_with_orchestration(
        &request.request_id,
        &hash,
        request.expected_revision,
        &request.expected_digest,
        &request.expected_orchestration_refs_hash,
        &request.expected_checkpoint_digest,
        action,
        cancelled,
    );
    if cancelled {
        match persisted {
            Err(PersistenceError::ProgramsCancelled) => {
                let after = store
                    .load_programs_projection()?
                    .ok_or(ProgramsBoundaryError::NotFound)?;
                let after_checkpoint = load_boundary(&store, &after.index)?;
                let after_security = store.load_programs_controlled_job_security()?;
                if after != before
                    || after_checkpoint != before_checkpoint
                    || after_security != before_security
                {
                    return Err(ProgramsBoundaryError::Native);
                }
                return encode(&ProgramsCommandResult {
                    contract_version: CONTRACT_VERSION,
                    request_id: request.request_id,
                    status: CommandStatus::Cancelled,
                    idempotent_replay: false,
                    programs: Some(build_view(after, &after_checkpoint, after_security)),
                    action_result: None,
                    institutional_result: None,
                    economy: None,
                });
            }
            Err(error) => return Err(error.into()),
            Ok(_) => return Err(ProgramsBoundaryError::Native),
        }
    }
    let persisted = persisted?;
    let job_security = store.load_programs_controlled_job_security()?;
    encode_persisted(request.request_id, persisted, job_security)
}

fn apply_institutional_action(
    contract_version: u16,
    request: ApplyInstitutionalActionRequest,
    database_path: &Path,
) -> Result<serde_json::Value, ProgramsBoundaryError> {
    validate_request(
        contract_version,
        request.contract_version,
        &request.request_id,
    )?;
    if !valid_digest(&request.expected_programs_digest)
        || !valid_digest(&request.expected_programs_orchestration_refs_hash)
        || !valid_digest(&request.expected_economy_digest)
        || !valid_digest(&request.expected_checkpoint_digest)
    {
        return Err(ProgramsBoundaryError::Validation);
    }
    request.action.validate()?;
    let hash = request_hash(&request)?;
    let action = request.action.clone().into_domain();
    let cancelled = matches!(request.checkpoint_action, CheckpointAction::Cancel);

    let mut store = SaveStore::open(database_path)?;
    let before_programs = store
        .load_programs_projection()?
        .ok_or(ProgramsBoundaryError::NotFound)?;
    let before_economy = store
        .load_economy_state()?
        .ok_or(ProgramsBoundaryError::NotFound)?;
    let before_checkpoint = load_boundary(&store, &before_programs.index)?;
    let before_security = store.load_programs_controlled_job_security()?;
    let before_dynasty_control = store
        .load_dynasty_control()?
        .ok_or(ProgramsBoundaryError::NotFound)?;
    let persisted = store.apply_institutional_action_with_orchestration(
        &request.request_id,
        &hash,
        request.expected_programs_revision,
        &request.expected_programs_digest,
        &request.expected_programs_orchestration_refs_hash,
        request.expected_economy_revision,
        &request.expected_economy_digest,
        &request.expected_checkpoint_digest,
        action,
        cancelled,
    );
    if cancelled {
        match persisted {
            Err(PersistenceError::ProgramsCancelled) => {
                let after_programs = store
                    .load_programs_projection()?
                    .ok_or(ProgramsBoundaryError::NotFound)?;
                let after_economy = store
                    .load_economy_state()?
                    .ok_or(ProgramsBoundaryError::NotFound)?;
                let after_checkpoint = load_boundary(&store, &after_programs.index)?;
                let after_security = store.load_programs_controlled_job_security()?;
                let after_dynasty_control = store
                    .load_dynasty_control()?
                    .ok_or(ProgramsBoundaryError::NotFound)?;
                if after_programs != before_programs
                    || after_economy != before_economy
                    || after_checkpoint != before_checkpoint
                    || after_security != before_security
                    || after_dynasty_control != before_dynasty_control
                {
                    return Err(ProgramsBoundaryError::Native);
                }
                return encode(&ProgramsCommandResult {
                    contract_version: CONTRACT_VERSION,
                    request_id: request.request_id,
                    status: CommandStatus::Cancelled,
                    idempotent_replay: false,
                    programs: Some(build_view(
                        after_programs,
                        &after_checkpoint,
                        after_security,
                    )),
                    action_result: None,
                    institutional_result: None,
                    economy: Some(build_economy_authority_view(
                        &after_economy,
                        &after_checkpoint,
                    )?),
                });
            }
            Err(error) => return Err(error.into()),
            Ok(_) => return Err(ProgramsBoundaryError::Native),
        }
    }
    let persisted = persisted?;
    let job_security = store.load_programs_controlled_job_security()?;
    encode_institutional_persisted(request.request_id, persisted, job_security)
}

fn validate_expectation_target(
    expectation: &BoosterExpectationInput,
) -> Result<(), ProgramsBoundaryError> {
    let valid = match expectation.metric {
        ExpectationMetric::PostseasonRound => expectation.target <= 10,
        ExpectationMetric::RecruitingClass | ExpectationMetric::Retention => {
            expectation.target <= 1_000
        }
        ExpectationMetric::Wins => true,
    };
    if valid {
        Ok(())
    } else {
        Err(ProgramsBoundaryError::Validation)
    }
}

fn load_boundary(
    store: &SaveStore,
    index: &ProgramsAuthorityIndex,
) -> Result<OrchestrationCheckpointRecord, ProgramsBoundaryError> {
    let checkpoint = store
        .load_orchestration_checkpoint()?
        .ok_or(ProgramsBoundaryError::NotFound)?;
    let world = store
        .load_world_snapshot()?
        .ok_or(ProgramsBoundaryError::NotFound)?;
    let season = store
        .load_season_snapshot()?
        .ok_or(ProgramsBoundaryError::NotFound)?;
    let boundary: PersistedSeasonBoundary = serde_json::from_str(&checkpoint.payload_json)?;
    validate_persisted_season_boundary(&boundary, &world, &season)
        .map_err(|_| ProgramsBoundaryError::Validation)?;
    if checkpoint.checkpoint_digest != boundary.authoritative_digest {
        return Err(ProgramsBoundaryError::Validation);
    }
    let expected =
        programs_state_reference(index).map_err(|_| ProgramsBoundaryError::Validation)?;
    let stored = boundary
        .domain_boundaries
        .iter()
        .find(|candidate| candidate.domain == DomainKind::Programs)
        .and_then(|candidate| candidate.state_reference.as_ref())
        .ok_or(ProgramsBoundaryError::Validation)?;
    if stored != &expected {
        return Err(ProgramsBoundaryError::Validation);
    }
    Ok(checkpoint)
}

fn encode_persisted(
    request_id: String,
    persisted: ProgramsPersistenceResult,
    job_security: Option<u16>,
) -> Result<serde_json::Value, ProgramsBoundaryError> {
    encode(&ProgramsCommandResult {
        contract_version: CONTRACT_VERSION,
        request_id,
        status: CommandStatus::Applied,
        idempotent_replay: persisted.idempotent_replay,
        programs: Some(build_view(
            persisted.projection,
            &persisted.checkpoint,
            job_security,
        )),
        action_result: persisted.result,
        institutional_result: None,
        economy: None,
    })
}

fn encode_institutional_persisted(
    request_id: String,
    persisted: InstitutionalPersistenceResult,
    job_security: Option<u16>,
) -> Result<serde_json::Value, ProgramsBoundaryError> {
    let economy = build_economy_authority_view(&persisted.economy, &persisted.checkpoint)?;
    encode(&ProgramsCommandResult {
        contract_version: CONTRACT_VERSION,
        request_id,
        status: CommandStatus::Applied,
        idempotent_replay: persisted.idempotent_replay,
        programs: Some(build_view(
            persisted.programs,
            &persisted.checkpoint,
            job_security,
        )),
        action_result: None,
        institutional_result: Some(persisted.result),
        economy: Some(economy),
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
struct ProgramsCommandResult {
    contract_version: u16,
    request_id: String,
    status: CommandStatus,
    idempotent_replay: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    programs: Option<ProgramsView>,
    #[serde(skip_serializing_if = "Option::is_none")]
    action_result: Option<ProgramsActionResult>,
    #[serde(skip_serializing_if = "Option::is_none")]
    institutional_result: Option<InstitutionalActionResult>,
    #[serde(skip_serializing_if = "Option::is_none")]
    economy: Option<EconomyAuthorityView>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct EconomyAuthorityView {
    revision: u64,
    digest: String,
    checkpoint_digest: String,
    checkpoint_sequence: u64,
}

fn build_economy_authority_view(
    economy: &sim_economy::EconomyState,
    checkpoint: &OrchestrationCheckpointRecord,
) -> Result<EconomyAuthorityView, ProgramsBoundaryError> {
    Ok(EconomyAuthorityView {
        revision: economy.revision,
        digest: economy
            .authoritative_digest()
            .map_err(|_| ProgramsBoundaryError::Validation)?,
        checkpoint_digest: checkpoint.checkpoint_digest.clone(),
        checkpoint_sequence: checkpoint.sequence,
    })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProgramsView {
    revision: u64,
    digest: String,
    orchestration_refs_hash: String,
    checkpoint_digest: String,
    checkpoint_sequence: u64,
    season: u16,
    day: u16,
    mode: sim_programs::DynastyMode,
    controlled_program: ProgramInstitution,
    controlled_coach: Option<CoachProfile>,
    controlled_contract: Option<CoachContract>,
    current_job_security: Option<u16>,
    relevant_job_offers: Vec<JobOffer>,
    eligible_coaches: Vec<CoachProfile>,
    coach_identities: BTreeMap<String, sim_world::CoachIdentityProjection>,
}

fn build_view(
    projection: ProgramsProjection,
    checkpoint: &OrchestrationCheckpointRecord,
    job_security: Option<u16>,
) -> ProgramsView {
    ProgramsView {
        revision: projection.index.revision,
        digest: projection.index.authoritative_digest,
        orchestration_refs_hash: projection.index.orchestration_refs_hash,
        checkpoint_digest: checkpoint.checkpoint_digest.clone(),
        checkpoint_sequence: checkpoint.sequence,
        season: projection.index.season,
        day: projection.index.day,
        mode: projection.index.control.mode,
        controlled_program: projection.controlled_program,
        controlled_coach: projection.controlled_coach,
        controlled_contract: projection.controlled_contract,
        current_job_security: job_security,
        relevant_job_offers: projection.relevant_job_offers,
        eligible_coaches: projection.eligible_coaches,
        coach_identities: projection.coach_identities,
    }
}

fn validate_request(
    outer_version: u16,
    inner_version: u16,
    request_id: &str,
) -> Result<(), ProgramsBoundaryError> {
    if outer_version != CONTRACT_VERSION || inner_version != CONTRACT_VERSION {
        return Err(ProgramsBoundaryError::Validation);
    }
    validate_identifier(request_id)
}

fn validate_identifier(value: &str) -> Result<(), ProgramsBoundaryError> {
    if value.is_empty()
        || value.len() > 96
        || !value.bytes().all(|byte| {
            byte.is_ascii_lowercase()
                || byte.is_ascii_digit()
                || matches!(byte, b'.' | b'_' | b':' | b'-')
        })
    {
        return Err(ProgramsBoundaryError::Validation);
    }
    Ok(())
}

fn validate_programs_entity_identifier(value: &str) -> Result<(), ProgramsBoundaryError> {
    if value.is_empty()
        || value.len() > 128
        || !value.bytes().all(|byte| {
            byte.is_ascii_lowercase()
                || byte.is_ascii_digit()
                || matches!(byte, b'.' | b'_' | b':' | b'-')
        })
    {
        return Err(ProgramsBoundaryError::Validation);
    }
    Ok(())
}

fn request_hash(value: &impl Serialize) -> Result<String, ProgramsBoundaryError> {
    let bytes = serde_json::to_vec(value).map_err(|_| ProgramsBoundaryError::Validation)?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

fn valid_digest(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn encode(value: &impl Serialize) -> Result<serde_json::Value, ProgramsBoundaryError> {
    serde_json::to_value(value).map_err(|_| ProgramsBoundaryError::Validation)
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};

    use serde_json::{Value, json};
    use sim_orchestrator::{PersistedSeasonBoundary, create_persisted_season_boundary};
    use sim_programs::{
        DynastyMode, FacilityProject, PROGRAMS_SCHEMA_VERSION, ProjectHistoryEntry, ProjectStage,
        canonical_resource_quote, initialize_production_programs,
    };
    use sim_world::{OrchestrationCheckpointRecord, SaveStore};

    use super::{ProgramsBoundaryError, ProgramsCommand, execute};

    fn orchestration_record(
        request_id: &str,
        boundary: &PersistedSeasonBoundary,
    ) -> OrchestrationCheckpointRecord {
        OrchestrationCheckpointRecord {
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
            payload_json: serde_json::to_string(boundary).expect("boundary JSON"),
        }
    }

    fn create_save(root: &tempfile::TempDir, seed: u64) -> (PathBuf, String) {
        let path = root.path().join("programs-binding.sqlite");
        let mut store = SaveStore::open(&path).expect("open save");
        let world = store
            .create_generated_world(seed, 2026)
            .expect("generated world");
        let save = store
            .load_authoritative_save_snapshot()
            .expect("authoritative save");
        let season = store
            .load_season_snapshot()
            .expect("load season")
            .expect("season");
        let boundary =
            create_persisted_season_boundary(&world, &season, 0, None).expect("root boundary");
        let checkpoint = store
            .initialize_orchestration_checkpoint(orchestration_record(
                "programs-binding-root",
                &boundary,
            ))
            .expect("root checkpoint");
        let program_id = world.universe.programs[0].id.clone();
        store
            .persist_dynasty_control(&sim_world::DynastyControlRecord {
                mode: "program".to_owned(),
                program_id: program_id.to_string(),
            })
            .expect("dynasty control");
        let programs = initialize_production_programs(
            &world,
            &save.basketball,
            &program_id,
            DynastyMode::Program,
        )
        .expect("Programs authority");
        let request_hash = blake3::hash(b"programs-binding-init").to_hex().to_string();
        store
            .initialize_programs_with_orchestration(
                "programs-binding-init",
                &request_hash,
                &checkpoint.checkpoint_digest,
                programs,
                false,
            )
            .expect("persist Programs");
        (path, program_id.to_string())
    }

    fn create_save_with_authorized_project(
        root: &tempfile::TempDir,
        seed: u64,
    ) -> (PathBuf, String, String) {
        let path = root.path().join("programs-facility-binding.sqlite");
        let mut store = SaveStore::open(&path).expect("open save");
        store
            .create_generated_world(seed, 2026)
            .expect("generated world");
        store
            .advance_season_days(5)
            .expect("advance to mature gate");
        let world = store.load_world_snapshot().expect("world").expect("world");
        let save = store
            .load_authoritative_save_snapshot()
            .expect("authoritative save");
        let season = store
            .load_season_snapshot()
            .expect("load season")
            .expect("season");
        let boundary =
            create_persisted_season_boundary(&world, &season, 0, None).expect("root boundary");
        let checkpoint = store
            .initialize_orchestration_checkpoint(orchestration_record(
                "programs-facility-root",
                &boundary,
            ))
            .expect("root checkpoint");
        let program_id = world.universe.programs[0].id.clone();
        store
            .persist_dynasty_control(&sim_world::DynastyControlRecord {
                mode: "program".to_owned(),
                program_id: program_id.to_string(),
            })
            .expect("dynasty control");
        let mut programs = initialize_production_programs(
            &world,
            &save.basketball,
            &program_id,
            DynastyMode::Program,
        )
        .expect("Programs authority");
        let controlled = programs
            .programs
            .get_mut(program_id.as_str())
            .expect("controlled program");
        let (category, from_level) = controlled
            .facilities
            .iter()
            .find(|(_, facility)| facility.level < 10)
            .map(|(category, facility)| (*category, facility.level))
            .expect("upgradeable facility");
        let project_id = "authorized-facility-project".to_owned();
        controlled.projects.insert(
            project_id.clone(),
            FacilityProject {
                schema_version: PROGRAMS_SCHEMA_VERSION,
                id: project_id.clone(),
                program_id: program_id.to_string(),
                category,
                from_level,
                target_level: from_level + 1,
                stage: ProjectStage::Planning,
                authorization: canonical_resource_quote(
                    "authorized-facility-quote",
                    25_000_000,
                    "Authorized capital project",
                    30,
                ),
                stage_started_day: 0,
                minimum_stage_days: 2,
                history: vec![ProjectHistoryEntry {
                    sequence: 0,
                    day: 0,
                    stage: ProjectStage::Planning,
                    explanation: "Authorization was booked before this persisted project."
                        .to_owned(),
                }],
            },
        );
        programs.validate().expect("authorized Programs state");
        let request_hash = blake3::hash(b"programs-facility-init").to_hex().to_string();
        store
            .initialize_programs_with_orchestration(
                "programs-facility-init",
                &request_hash,
                &checkpoint.checkpoint_digest,
                programs,
                false,
            )
            .expect("persist Programs");
        (path, program_id.to_string(), project_id)
    }

    fn run(command: Value, path: &Path) -> Value {
        let command: ProgramsCommand =
            serde_json::from_value(command).expect("strict Programs command");
        let command_label = format!("{command:?}");
        execute(command, path)
            .unwrap_or_else(|error| panic!("execute Programs command {command_label}: {error:?}"))
    }

    fn load(path: &Path, request_id: &str) -> Value {
        run(
            json!({
                "kind": "load-programs",
                "contractVersion": 1,
                "request": {
                    "contractVersion": 1,
                    "requestId": request_id,
                }
            }),
            path,
        )
    }

    fn booster_command(
        request_id: &str,
        booster_request_id: &str,
        view: &Value,
        checkpoint_action: &str,
    ) -> Value {
        json!({
            "kind": "submit-booster-request",
            "contractVersion": 1,
            "request": {
                "contractVersion": 1,
                "requestId": request_id,
                "expectedRevision": view["revision"],
                "expectedDigest": view["digest"],
                "expectedOrchestrationRefsHash": view["orchestrationRefsHash"],
                "expectedCheckpointDigest": view["checkpointDigest"],
                "checkpointAction": checkpoint_action,
                "boosterRequestId": booster_request_id,
                "requestedAmount": 1_000_000,
                "purpose": "postseason-push",
                "resolutionDay": view["day"].as_u64().expect("day") + 7,
                "expectation": {
                    "metric": "wins",
                    "target": 20,
                    "promiseWeight": 500,
                    "explanation": "Back the controlled program's postseason push."
                }
            }
        })
    }

    fn facility_command(
        request_id: &str,
        program_id: &str,
        project_id: &str,
        view: &Value,
        checkpoint_action: &str,
    ) -> Value {
        json!({
            "kind": "apply-programs-action",
            "contractVersion": 1,
            "request": {
                "contractVersion": 1,
                "requestId": request_id,
                "expectedRevision": view["revision"],
                "expectedDigest": view["digest"],
                "expectedOrchestrationRefsHash": view["orchestrationRefsHash"],
                "expectedCheckpointDigest": view["checkpointDigest"],
                "checkpointAction": checkpoint_action,
                "action": {
                    "action": "advance-facility-project",
                    "action_id": request_id,
                    "program_id": program_id,
                    "project_id": project_id
                }
            }
        })
    }

    #[test]
    fn production_projection_booster_replay_cancel_and_reopen_are_atomic() {
        let root = tempfile::tempdir().expect("temporary directory");
        let (path, controlled_program_id) = create_save(&root, 88_301);
        let loaded = load(&path, "programs-load");
        let initial = &loaded["programs"];
        assert_eq!(loaded["status"], "loaded");
        assert_eq!(initial["controlledProgram"]["id"], controlled_program_id);
        assert!(initial["controlledCoach"].is_object());
        assert!(initial["controlledContract"].is_object());
        assert!(initial["currentJobSecurity"].is_number());
        let controlled_coach_id = initial["controlledCoach"]["id"]
            .as_str()
            .expect("controlled coach id");
        let controlled_identity = &initial["coachIdentities"][controlled_coach_id];
        assert_eq!(controlled_identity["coachId"], controlled_coach_id);
        assert!(controlled_identity["firstName"].is_string());
        assert!(controlled_identity["lastName"].is_string());
        assert_eq!(
            controlled_identity["displayName"],
            format!(
                "{} {}",
                controlled_identity["firstName"]
                    .as_str()
                    .expect("first name"),
                controlled_identity["lastName"].as_str().expect("last name")
            )
        );
        assert_eq!(
            initial["controlledProgram"]["facilities"]
                .as_object()
                .expect("facilities")
                .len(),
            8
        );

        let command = booster_command(
            "programs-booster",
            "programs-booster-request",
            initial,
            "continue",
        );
        let applied = run(command.clone(), &path);
        assert_eq!(applied["status"], "applied");
        assert_eq!(applied["idempotentReplay"], false);
        assert_eq!(applied["programs"]["revision"], 1);
        assert_eq!(applied["actionResult"]["result"], "applied");
        assert_eq!(
            applied["programs"]["controlledProgram"]["booster_requests"]["programs-booster-request"]
                ["status"],
            "pending"
        );
        let replay = run(command, &path);
        assert_eq!(replay["idempotentReplay"], true);
        assert_eq!(
            replay["programs"]["checkpointDigest"],
            applied["programs"]["checkpointDigest"]
        );

        let reopened = load(&path, "programs-reopen");
        assert_eq!(
            reopened["programs"]["coachIdentities"],
            applied["programs"]["coachIdentities"]
        );
        assert_eq!(
            reopened["programs"]["controlledProgram"]["booster_requests"]["programs-booster-request"]
                ["status"],
            "pending"
        );
        let before_cancel = reopened["programs"].clone();
        let cancelled = run(
            booster_command(
                "programs-cancel",
                "programs-cancelled-request",
                &before_cancel,
                "cancel",
            ),
            &path,
        );
        assert_eq!(cancelled["status"], "cancelled");
        assert_eq!(cancelled["programs"], before_cancel);
        assert!(
            cancelled["programs"]["controlledProgram"]["booster_requests"]
                .get("programs-cancelled-request")
                .is_none()
        );
    }

    #[test]
    fn authorized_facility_advancement_is_local_cas_guarded_replayable_and_persistent() {
        let root = tempfile::tempdir().expect("temporary directory");
        let (path, program_id, project_id) = create_save_with_authorized_project(&root, 88_303);
        let loaded = load(&path, "facility-load");
        let before = &loaded["programs"];
        let before_project = &before["controlledProgram"]["projects"][project_id.as_str()];
        assert_eq!(before_project["stage"], "planning");
        let authorization = before_project["authorization"].clone();
        let before_economy = SaveStore::open(&path)
            .expect("economy witness store")
            .load_economy_state()
            .expect("economy witness");

        let cancel_command = facility_command(
            "facility-cancel",
            &program_id,
            &project_id,
            before,
            "cancel",
        );
        let cancelled = run(cancel_command, &path);
        assert_eq!(cancelled["status"], "cancelled");
        assert_eq!(cancelled["programs"], before.clone());
        assert_eq!(
            SaveStore::open(&path)
                .expect("cancel economy witness")
                .load_economy_state()
                .expect("cancel economy witness"),
            before_economy
        );

        let command = facility_command(
            "facility-advance",
            &program_id,
            &project_id,
            before,
            "continue",
        );
        let applied = run(command.clone(), &path);
        assert_eq!(applied["status"], "applied");
        assert_eq!(applied["actionResult"]["result"], "applied");
        assert_eq!(applied["programs"]["revision"], 1);
        assert_eq!(
            applied["programs"]["controlledProgram"]["projects"][project_id.as_str()]["stage"],
            "fundraising"
        );
        assert_eq!(
            applied["programs"]["controlledProgram"]["projects"][project_id.as_str()]["authorization"],
            authorization
        );
        assert_eq!(
            SaveStore::open(&path)
                .expect("applied economy witness")
                .load_economy_state()
                .expect("applied economy witness"),
            before_economy
        );

        let replay = run(command, &path);
        assert_eq!(replay["idempotentReplay"], true);
        assert_eq!(replay["programs"], applied["programs"]);
        let reopened = load(&path, "facility-reopen");
        assert_eq!(
            reopened["programs"]["controlledProgram"]["projects"][project_id.as_str()],
            applied["programs"]["controlledProgram"]["projects"][project_id.as_str()]
        );

        let stable = reopened["programs"].clone();
        let too_early = facility_command(
            "facility-too-early",
            &program_id,
            &project_id,
            &stable,
            "continue",
        );
        let too_early: ProgramsCommand =
            serde_json::from_value(too_early).expect("too-early command");
        assert!(matches!(
            execute(too_early, &path),
            Err(ProgramsBoundaryError::Validation)
        ));
        assert_eq!(load(&path, "facility-after-illegal")["programs"], stable);

        let mut stale = facility_command(
            "facility-stale",
            &program_id,
            &project_id,
            &stable,
            "continue",
        );
        stale["request"]["expectedRevision"] = Value::from(0);
        let stale: ProgramsCommand = serde_json::from_value(stale).expect("stale command");
        assert!(matches!(
            execute(stale, &path),
            Err(ProgramsBoundaryError::Conflict)
        ));
        assert_eq!(load(&path, "facility-after-stale")["programs"], stable);

        let uncontrolled_program = "prg_99999999";
        let uncontrolled = facility_command(
            "facility-uncontrolled",
            uncontrolled_program,
            &project_id,
            &stable,
            "continue",
        );
        let uncontrolled: ProgramsCommand =
            serde_json::from_value(uncontrolled).expect("uncontrolled command");
        assert!(matches!(
            execute(uncontrolled, &path),
            Err(ProgramsBoundaryError::AtomicAuthorityUnavailable)
        ));
        assert_eq!(
            load(&path, "facility-after-uncontrolled")["programs"],
            stable
        );
    }

    #[test]
    fn missing_programs_and_stale_witnesses_fail_closed() {
        let root = tempfile::tempdir().expect("temporary directory");
        let missing_path = root.path().join("missing-programs.sqlite");
        SaveStore::open(&missing_path).expect("empty save");
        let missing: ProgramsCommand = serde_json::from_value(json!({
            "kind": "load-programs",
            "contractVersion": 1,
            "request": {
                "contractVersion": 1,
                "requestId": "programs-missing"
            }
        }))
        .expect("load command");
        assert!(matches!(
            execute(missing, &missing_path),
            Err(ProgramsBoundaryError::NotFound)
        ));

        let (path, _) = create_save(&root, 88_302);
        let loaded = load(&path, "programs-conflict-load");
        let mut stale = booster_command(
            "programs-stale",
            "programs-stale-request",
            &loaded["programs"],
            "continue",
        );
        stale["request"]["expectedDigest"] = Value::String("f".repeat(64));
        let stale: ProgramsCommand = serde_json::from_value(stale).expect("stale command");
        assert!(matches!(
            execute(stale, &path),
            Err(ProgramsBoundaryError::Conflict)
        ));
    }
}
