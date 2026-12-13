use serde::{Deserialize, Serialize};
use sim_economy::{
    CoachEmploymentAuthorizationReceipt, CoachEmploymentAuthorizationRequest,
    CoachEmploymentPaymentReceipt, CoachEmploymentPaymentRequest, CoachSeparationSettlementReceipt,
    CoachSeparationSettlementRequest, EconomyAction, EconomyActionResult, EconomyState,
    FacilityCapitalAuthorizationReceipt, FacilityCapitalAuthorizationRequest, ResourceSource,
};
use sim_programs::{
    AuthorityActor, CoachContract, CoachContractStatus, FacilityCategory,
    FacilityMaintenanceAction, FacilityMaintenanceRecord, FacilityProject, PROGRAMS_SCHEMA_VERSION,
    ProgramsAction, ProgramsActionResult, ProjectStage, ResourceAuthorizationQuote,
};

use super::programs_persistence::{
    LoadedControlledProgramsAuthority, ProgramsAtomicMutationScope, ProgramsDomainRef,
    advance_programs_and_economy_checkpoint, load_controlled_programs_authority,
    load_programs_replay, persist_controlled_program_change,
};
use super::*;

const CAPITAL_PROJECT_PURPOSE: &str = "capital-project";
const FACILITY_MAINTENANCE_PURPOSE: &str = "facility-maintenance";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case", tag = "action", deny_unknown_fields)]
pub enum InstitutionalAction {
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

impl InstitutionalAction {
    fn operation(&self) -> &'static str {
        match self {
            Self::StartFundedFacilityProject { .. } => "start-funded-facility-project",
            Self::MaintainFundedFacility { .. } => "maintain-funded-facility",
            Self::EmployFundedCoach { .. } => "employ-funded-coach",
            Self::PayCoachContractSeason { .. } => "pay-coach-contract-season",
            Self::FireCoachWithSettlement { .. } => "fire-coach-with-settlement",
            Self::AcceptFundedJobOffer { .. } => "accept-funded-job-offer",
        }
    }

    fn program_id(&self) -> &str {
        match self {
            Self::StartFundedFacilityProject { program_id, .. }
            | Self::MaintainFundedFacility { program_id, .. }
            | Self::EmployFundedCoach { program_id, .. }
            | Self::PayCoachContractSeason { program_id, .. }
            | Self::FireCoachWithSettlement { program_id, .. } => program_id,
            Self::AcceptFundedJobOffer {
                destination_program_id,
                ..
            } => destination_program_id,
        }
    }

    fn authorization_id(&self) -> &str {
        match self {
            Self::StartFundedFacilityProject {
                authorization_id, ..
            }
            | Self::MaintainFundedFacility {
                authorization_id, ..
            }
            | Self::EmployFundedCoach {
                authorization_id, ..
            } => authorization_id,
            Self::PayCoachContractSeason {
                payment_event_id, ..
            } => payment_event_id,
            Self::FireCoachWithSettlement {
                settlement_authorization_id,
                ..
            } => settlement_authorization_id,
            Self::AcceptFundedJobOffer {
                authorization_id, ..
            } => authorization_id,
        }
    }

    fn purpose(&self) -> &'static str {
        match self {
            Self::StartFundedFacilityProject { .. } => CAPITAL_PROJECT_PURPOSE,
            Self::MaintainFundedFacility { .. } => FACILITY_MAINTENANCE_PURPOSE,
            Self::EmployFundedCoach { .. } => "coach-employment",
            Self::FireCoachWithSettlement { .. } => "coach-separation-buyout",
            Self::PayCoachContractSeason { .. } => "coach-season-payment",
            Self::AcceptFundedJobOffer { .. } => "coach-employment",
        }
    }

    fn facility_economy_request(&self) -> Option<FacilityCapitalAuthorizationRequest> {
        let (resource_source, amount, valid_through_day) = match self {
            Self::StartFundedFacilityProject {
                resource_source,
                amount,
                valid_through_day,
                ..
            }
            | Self::MaintainFundedFacility {
                resource_source,
                amount,
                valid_through_day,
                ..
            } => (*resource_source, *amount, *valid_through_day),
            _ => return None,
        };
        Some(FacilityCapitalAuthorizationRequest {
            source_quote_id: self.authorization_id().to_owned(),
            program_id: self.program_id().to_owned(),
            resource_source,
            amount,
            purpose: self.purpose().to_owned(),
            valid_through_day,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case", tag = "result", deny_unknown_fields)]
pub enum InstitutionalActionResult {
    FacilityProject {
        project: FacilityProject,
    },
    FacilityMaintenance {
        maintenance: FacilityMaintenanceRecord,
    },
    CoachEmployment {
        contract: CoachContract,
        authorization: CoachEmploymentAuthorizationReceipt,
    },
    CoachPayment {
        payment: CoachEmploymentPaymentReceipt,
    },
    CoachSeparation {
        settlement: CoachSeparationSettlementReceipt,
    },
    CoachCareerMove {
        offer_id: String,
        contract: CoachContract,
        authorization: CoachEmploymentAuthorizationReceipt,
    },
}

enum PreparedEconomyResult {
    Facility(FacilityCapitalAuthorizationReceipt),
    CoachEmployment(CoachEmploymentAuthorizationReceipt),
    CoachPayment(CoachEmploymentPaymentReceipt),
    CoachSeparation(CoachSeparationSettlementReceipt),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InstitutionalPersistenceResult {
    pub programs: ProgramsProjection,
    pub economy: EconomyState,
    pub result: InstitutionalActionResult,
    pub checkpoint: OrchestrationCheckpointRecord,
    pub idempotent_replay: bool,
}

impl SaveStore {
    #[allow(clippy::too_many_arguments)]
    pub fn apply_institutional_action_with_orchestration(
        &mut self,
        request_id: &str,
        request_hash: &str,
        expected_programs_revision: u64,
        expected_programs_digest: &str,
        expected_programs_orchestration_refs_hash: &str,
        expected_economy_revision: u64,
        expected_economy_digest: &str,
        expected_checkpoint_digest: &str,
        action: InstitutionalAction,
        cancel_before_persist: bool,
    ) -> Result<InstitutionalPersistenceResult, PersistenceError> {
        let operation = action.operation();
        if request_id.trim().is_empty()
            || request_id.len() > 160
            || !valid_digest(request_hash)
            || !valid_digest(expected_programs_digest)
            || !valid_digest(expected_programs_orchestration_refs_hash)
            || !valid_digest(expected_economy_digest)
            || !valid_digest(expected_checkpoint_digest)
        {
            return Err(PersistenceError::InvalidProgramsState(
                "institutional request identity or expected authority digest is invalid".to_owned(),
            ));
        }
        let action_json = serde_json::to_string(&action)?;
        let action_digest = institutional_action_digest(action_json.as_bytes());
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;

        let programs_replay = load_programs_replay(
            &transaction,
            request_id,
            operation,
            request_hash,
            &action_digest,
        )?;
        let economy_replay =
            load_economy_idempotent_result(&transaction, request_id, operation, request_hash)?;
        match (programs_replay, economy_replay) {
            (Some(programs), Some(economy)) => {
                if programs.checkpoint != economy.checkpoint {
                    return Err(PersistenceError::ProgramsDigestMismatch);
                }
                let expected_mode = match programs.projection.index.control.mode {
                    sim_programs::DynastyMode::Program => "program",
                    sim_programs::DynastyMode::CoachCareer => "coach-career",
                };
                let dynasty_control = load_dynasty_control_record(&transaction)?.ok_or(
                    PersistenceError::ProgramsAtomicAuthorityUnavailable(
                        "institutional replay lacks dynasty control authority".to_owned(),
                    ),
                )?;
                if dynasty_control.mode != expected_mode
                    || dynasty_control.program_id
                        != programs.projection.index.control.anchor_program_id
                    || economy
                        .state
                        .production_context
                        .as_ref()
                        .is_none_or(|context| {
                            context.user_program_id.as_str()
                                != programs.projection.index.control.anchor_program_id
                        })
                {
                    return Err(PersistenceError::ProgramsDigestMismatch);
                }
                let result = replay_result(&action, &programs.projection, &economy.state)?;
                return Ok(InstitutionalPersistenceResult {
                    programs: programs.projection,
                    economy: economy.state,
                    result,
                    checkpoint: programs.checkpoint,
                    idempotent_replay: true,
                });
            }
            (Some(_), None) | (None, Some(_)) => {
                return Err(PersistenceError::ProgramsDigestMismatch);
            }
            (None, None) => {}
        }

        let loaded = load_controlled_programs_authority(
            &transaction,
            expected_programs_revision,
            expected_programs_digest,
            expected_programs_orchestration_refs_hash,
            expected_checkpoint_digest,
        )?;
        validate_action_scope(&action, &loaded)?;

        let economy_row =
            load_economy_row(&transaction)?.ok_or(PersistenceError::EconomyNotFound)?;
        let stored_economy_revision = economy_row.1;
        let stored_economy_digest = economy_row.2.clone();
        let mut economy = decode_economy_record(economy_row, &loaded.save.world, &loaded.season)?;
        validate_economy_journal(&transaction, Some(&economy))?;
        if economy.revision != expected_economy_revision
            || stored_economy_digest != expected_economy_digest
        {
            return Err(PersistenceError::EconomyRevisionConflict);
        }
        let expected_economy_ref = ProgramsDomainRef {
            revision: economy.revision,
            digest: stored_economy_digest.clone(),
        };
        if loaded.refs.economy.as_ref() != Some(&expected_economy_ref) {
            return Err(PersistenceError::ProgramsRevisionConflict);
        }
        if !economy.programs.contains_key(action.program_id()) {
            return Err(PersistenceError::InvalidEconomyState(
                "institutional action references a program absent from Economy".to_owned(),
            ));
        }

        let economy_result = apply_economy_action(&action, &loaded, &mut economy)?;
        let mut programs_state = loaded.state.clone();
        let (result, journal_result, mutation_scope) =
            apply_programs_action(request_id, &action, economy_result, &mut programs_state)?;
        // Programs action receipts are transient idempotency witnesses. The durable Programs
        // projection deliberately excludes them, so the orchestration checkpoint must be
        // calculated from that same receipt-free state.
        programs_state.action_receipts.remove(request_id);
        let next_economy_digest = economy
            .authoritative_digest()
            .map_err(|error| PersistenceError::InvalidEconomyState(error.to_string()))?;
        let next_programs_digest = programs_state
            .authoritative_digest()
            .map_err(|error| PersistenceError::InvalidProgramsState(error.to_string()))?;
        let next_programs_revision = loaded.index.revision.checked_add(1).ok_or_else(|| {
            PersistenceError::InvalidProgramsState("Programs revision overflow".to_owned())
        })?;
        let checkpoint = advance_programs_and_economy_checkpoint(
            &loaded.checkpoint,
            request_id,
            next_programs_revision,
            &next_programs_digest,
            &loaded.index.simulation_version,
            economy.schema_version,
            economy.revision,
            &next_economy_digest,
            &economy.simulation_version,
        )?;
        validate_next_recruiting_checkpoint(
            &checkpoint,
            &loaded.checkpoint,
            &loaded.save.world,
            &loaded.season,
        )?;
        if cancel_before_persist {
            return Err(PersistenceError::ProgramsCancelled);
        }
        let previous_checkpoint = loaded.checkpoint.clone();
        let dynasty_control_move = match &action {
            InstitutionalAction::AcceptFundedJobOffer {
                destination_program_id,
                ..
            } => Some((
                loaded.index.control.anchor_program_id.clone(),
                destination_program_id.clone(),
            )),
            _ => None,
        };

        update_economy_state(
            &transaction,
            &economy,
            &loaded.save.world,
            &loaded.season,
            stored_economy_revision,
            &stored_economy_digest,
        )?;
        insert_economy_journal(
            &transaction,
            request_id,
            operation,
            request_hash,
            Some(&stored_economy_digest),
            &economy,
            &loaded.save.world,
            &loaded.season,
            &checkpoint,
        )?;
        let programs = persist_controlled_program_change(
            &transaction,
            loaded,
            programs_state,
            mutation_scope,
            request_id,
            operation,
            request_hash,
            &action_digest,
            journal_result.as_ref(),
            ProgramsDomainRef {
                revision: economy.revision,
                digest: next_economy_digest,
            },
            &checkpoint,
        )?;
        if let Some((source_program_id, destination_program_id)) = dynasty_control_move
            && transaction.execute(
                "UPDATE dynasty_control
                 SET program_id = ?1, updated_at = CURRENT_TIMESTAMP
                 WHERE singleton = 1 AND mode = 'coach-career' AND program_id = ?2",
                params![destination_program_id, source_program_id],
            )? != 1
        {
            return Err(PersistenceError::ProgramsRevisionConflict);
        }
        replace_orchestration_checkpoint(&transaction, &previous_checkpoint, &checkpoint)?;
        transaction.commit()?;
        Ok(InstitutionalPersistenceResult {
            programs: programs.projection,
            economy,
            result,
            checkpoint,
            idempotent_replay: false,
        })
    }
}

fn apply_economy_action(
    action: &InstitutionalAction,
    loaded: &LoadedControlledProgramsAuthority,
    economy: &mut EconomyState,
) -> Result<PreparedEconomyResult, PersistenceError> {
    let economy_action = match action {
        InstitutionalAction::StartFundedFacilityProject { .. }
        | InstitutionalAction::MaintainFundedFacility { .. } => {
            EconomyAction::AuthorizeFacilityCapital {
                request: action.facility_economy_request().ok_or_else(|| {
                    PersistenceError::InvalidEconomyState(
                        "facility action did not produce its funding request".to_owned(),
                    )
                })?,
            }
        }
        InstitutionalAction::EmployFundedCoach {
            authorization_id,
            program_id,
            coach_id,
            contract_id,
            resource_source,
            term_years,
            annual_salary,
            buyout,
            valid_through_day,
            ..
        } => EconomyAction::AuthorizeCoachEmployment {
            request: CoachEmploymentAuthorizationRequest {
                source_quote_id: authorization_id.clone(),
                program_id: program_id.clone(),
                coach_id: coach_id.clone(),
                contract_id: contract_id.clone(),
                resource_source: *resource_source,
                contract_start_season: loaded.state.season,
                term_years: *term_years,
                annual_salary_quote: *annual_salary,
                buyout_quote: *buyout,
                purpose: "coach-employment".to_owned(),
                authorization_day: loaded.state.day,
                valid_through_day: *valid_through_day,
            },
        },
        InstitutionalAction::PayCoachContractSeason {
            payment_event_id,
            employment_authorization_id,
            program_id,
            coach_id,
            contract_id,
            season,
            payment_day,
        } => EconomyAction::PayCoachContractSeason {
            request: CoachEmploymentPaymentRequest {
                payment_event_id: payment_event_id.clone(),
                employment_source_quote_id: employment_authorization_id.clone(),
                program_id: program_id.clone(),
                coach_id: coach_id.clone(),
                contract_id: contract_id.clone(),
                season: *season,
                payment_day: *payment_day,
            },
        },
        InstitutionalAction::AcceptFundedJobOffer {
            authorization_id,
            departure_authorization_id,
            offer_id,
            destination_program_id,
        } => {
            let offer = loaded.state.job_offers.get(offer_id).ok_or_else(|| {
                PersistenceError::InvalidProgramsState(
                    "coach career acceptance references an unknown job offer".to_owned(),
                )
            })?;
            if offer.program_id != *destination_program_id
                || offer.coach_id
                    != loaded
                        .index
                        .control
                        .user_coach_id
                        .as_deref()
                        .unwrap_or_default()
            {
                return Err(PersistenceError::ProgramsAtomicAuthorityUnavailable(
                    "coach career acceptance is limited to the controlled coach's exact destination offer"
                        .to_owned(),
                ));
            }
            let old_contract = controlled_active_contract(loaded)?;
            let source_program_id = old_contract.program_id.clone();
            let existing_departure_authorization = economy
                .programs
                .get(&source_program_id)
                .and_then(|program| {
                    program
                        .coach_employment_authorizations
                        .iter()
                        .find(|(_, receipt)| receipt.contract_id == old_contract.id)
                })
                .map(|(source_quote_id, _)| source_quote_id.clone());
            if existing_departure_authorization
                .as_ref()
                .is_some_and(|source_quote_id| source_quote_id != departure_authorization_id)
            {
                return Err(PersistenceError::InvalidEconomyState(
                    "coach career departure authorization identity does not match Economy"
                        .to_owned(),
                ));
            }
            let legacy_departure_request = if existing_departure_authorization.is_none() {
                if old_contract.start_season != loaded.state.season
                    || !old_contract.resource_commitments.is_empty()
                {
                    return Err(PersistenceError::InvalidEconomyState(
                        "coach career departure lacks an adoptable current-season legacy employment obligation"
                            .to_owned(),
                    ));
                }
                Some(CoachEmploymentAuthorizationRequest {
                    source_quote_id: departure_authorization_id.clone(),
                    program_id: source_program_id.clone(),
                    coach_id: old_contract.coach_id.clone(),
                    contract_id: old_contract.id.clone(),
                    resource_source: ResourceSource::Institutional,
                    contract_start_season: old_contract.start_season,
                    term_years: old_contract.term_years,
                    annual_salary_quote: old_contract.annual_salary_quote,
                    buyout_quote: old_contract.buyout_quote,
                    purpose: "coach-employment".to_owned(),
                    authorization_day: loaded.state.day,
                    valid_through_day: offer.valid_through_day,
                })
            } else {
                None
            };
            EconomyAction::ChangeCoachEmployment {
                departure_program_id: source_program_id,
                departure_contract_id: old_contract.id.clone(),
                departure_employment_source_quote_id: existing_departure_authorization,
                legacy_departure_request,
                destination_request: CoachEmploymentAuthorizationRequest {
                    source_quote_id: authorization_id.clone(),
                    program_id: destination_program_id.clone(),
                    coach_id: offer.coach_id.clone(),
                    contract_id: offer.contract.id.clone(),
                    resource_source: ResourceSource::Institutional,
                    contract_start_season: loaded.state.season,
                    term_years: offer.contract.term_years,
                    annual_salary_quote: offer.contract.annual_salary_quote,
                    buyout_quote: offer.contract.buyout_quote,
                    purpose: "coach-employment".to_owned(),
                    authorization_day: loaded.state.day,
                    valid_through_day: offer.valid_through_day,
                },
            }
        }
        InstitutionalAction::FireCoachWithSettlement {
            settlement_authorization_id,
            settlement_event_id,
            employment_authorization_id,
            program_id,
            settlement_day,
            valid_through_day,
            ..
        } => {
            let contract = controlled_active_contract(loaded)?;
            let employment = economy
                .programs
                .get(program_id)
                .and_then(|program| {
                    program
                        .coach_employment_authorizations
                        .get(employment_authorization_id)
                })
                .cloned();
            let resource_source = employment
                .as_ref()
                .map_or(ResourceSource::Institutional, |receipt| {
                    receipt.resource_source
                });
            let settlement_request = CoachSeparationSettlementRequest {
                source_quote_id: settlement_authorization_id.clone(),
                settlement_event_id: settlement_event_id.clone(),
                employment_source_quote_id: employment_authorization_id.clone(),
                program_id: program_id.clone(),
                coach_id: contract.coach_id.clone(),
                contract_id: contract.id.clone(),
                resource_source,
                contract_start_season: contract.start_season,
                term_years: contract.term_years,
                annual_salary_quote: contract.annual_salary_quote,
                buyout_quote: contract.buyout_quote,
                purpose: "coach-separation-buyout".to_owned(),
                settlement_day: *settlement_day,
                valid_through_day: *valid_through_day,
            };
            if let Some(employment) = employment {
                if employment.coach_id != contract.coach_id
                    || employment.contract_id != contract.id
                    || employment.program_id != contract.program_id
                    || employment.contract_start_season != contract.start_season
                    || employment.term_years != contract.term_years
                    || employment.annual_salary_quote != contract.annual_salary_quote
                    || employment.buyout_quote != contract.buyout_quote
                {
                    return Err(PersistenceError::InvalidEconomyState(
                        "Programs contract does not match its authenticated Economy employment terms"
                            .to_owned(),
                    ));
                }
                EconomyAction::SettleCoachSeparation {
                    request: settlement_request,
                }
            } else {
                if contract.start_season != loaded.state.season
                    || !contract.resource_commitments.is_empty()
                {
                    return Err(PersistenceError::InvalidEconomyState(
                        "coach separation lacks an adoptable current-season legacy employment obligation"
                            .to_owned(),
                    ));
                }
                EconomyAction::AdoptAndSettleCoachSeparation {
                    employment_request: CoachEmploymentAuthorizationRequest {
                        source_quote_id: employment_authorization_id.clone(),
                        program_id: program_id.clone(),
                        coach_id: contract.coach_id.clone(),
                        contract_id: contract.id.clone(),
                        resource_source: ResourceSource::Institutional,
                        contract_start_season: contract.start_season,
                        term_years: contract.term_years,
                        annual_salary_quote: contract.annual_salary_quote,
                        buyout_quote: contract.buyout_quote,
                        purpose: "coach-employment".to_owned(),
                        authorization_day: loaded.state.day,
                        valid_through_day: *valid_through_day,
                    },
                    settlement_request,
                }
            }
        }
    };
    match economy
        .apply_action(economy_action)
        .map_err(|error| PersistenceError::InvalidEconomyState(error.to_string()))?
    {
        EconomyActionResult::FacilityCapitalAuthorization(receipt) => {
            Ok(PreparedEconomyResult::Facility(receipt))
        }
        EconomyActionResult::CoachEmploymentAuthorization(receipt) => {
            Ok(PreparedEconomyResult::CoachEmployment(receipt))
        }
        EconomyActionResult::CoachEmploymentPayment(receipt) => {
            Ok(PreparedEconomyResult::CoachPayment(receipt))
        }
        EconomyActionResult::CoachSeparationSettlement(receipt) => {
            Ok(PreparedEconomyResult::CoachSeparation(receipt))
        }
        _ => Err(PersistenceError::InvalidEconomyState(
            "institutional Economy action returned an unrelated result".to_owned(),
        )),
    }
}

fn controlled_active_contract(
    loaded: &LoadedControlledProgramsAuthority,
) -> Result<&CoachContract, PersistenceError> {
    let contract_id = loaded
        .state
        .programs
        .get(&loaded.index.control.anchor_program_id)
        .and_then(|program| program.active_contract_id.as_ref())
        .ok_or_else(|| {
            PersistenceError::InvalidProgramsState(
                "controlled program has no active coach contract".to_owned(),
            )
        })?;
    loaded.state.contracts.get(contract_id).ok_or_else(|| {
        PersistenceError::InvalidProgramsState(
            "controlled program active contract is missing".to_owned(),
        )
    })
}

fn validate_action_scope(
    action: &InstitutionalAction,
    loaded: &LoadedControlledProgramsAuthority,
) -> Result<(), PersistenceError> {
    match action {
        InstitutionalAction::AcceptFundedJobOffer {
            departure_authorization_id,
            offer_id,
            destination_program_id,
            ..
        } => {
            if loaded.index.control.mode != sim_programs::DynastyMode::CoachCareer
                || departure_authorization_id.trim().is_empty()
                || destination_program_id == &loaded.index.control.anchor_program_id
                || loaded.state.job_offers.get(offer_id).is_none_or(|offer| {
                    offer.program_id != *destination_program_id
                        || loaded.index.control.user_coach_id.as_deref()
                            != Some(offer.coach_id.as_str())
                })
            {
                return Err(PersistenceError::ProgramsAtomicAuthorityUnavailable(
                    "job acceptance is limited to the controlled coach's exact destination offer"
                        .to_owned(),
                ));
            }
        }
        _ => {
            if loaded.index.control.mode != sim_programs::DynastyMode::Program
                || action.program_id() != loaded.index.control.anchor_program_id
            {
                return Err(PersistenceError::ProgramsAtomicAuthorityUnavailable(
                    "institutional actions are limited to the user-controlled Program-mode institution"
                        .to_owned(),
                ));
            }
        }
    }
    if action.authorization_id().trim().is_empty() {
        return Err(PersistenceError::InvalidProgramsState(
            "institutional funding authorization identity must be non-empty".to_owned(),
        ));
    }
    Ok(())
}

fn lossless_programs_quote(
    receipt: &FacilityCapitalAuthorizationReceipt,
) -> Result<ResourceAuthorizationQuote, PersistenceError> {
    let quote = ResourceAuthorizationQuote {
        schema_version: receipt.schema_version,
        source_quote_id: receipt.source_quote_id.clone(),
        source_revision: receipt.source_revision,
        source_state_digest: receipt.source_state_digest.clone(),
        payload_hash: receipt.payload_hash.clone(),
        amount: receipt.amount,
        purpose: receipt.purpose.clone(),
        valid_through_day: receipt.valid_through_day,
    };
    if quote.schema_version != PROGRAMS_SCHEMA_VERSION
        || quote.source_quote_id != receipt.source_quote_id
        || quote.source_revision != receipt.source_revision
        || quote.source_state_digest != receipt.source_state_digest
        || quote.payload_hash != receipt.payload_hash
        || quote.amount != receipt.amount
        || quote.purpose != receipt.purpose
        || quote.valid_through_day != receipt.valid_through_day
    {
        return Err(PersistenceError::InvalidProgramsState(
            "Economy facility authorization cannot be converted losslessly to Programs".to_owned(),
        ));
    }
    Ok(quote)
}

fn lossless_coach_employment_quote(
    receipt: &CoachEmploymentAuthorizationReceipt,
) -> Result<ResourceAuthorizationQuote, PersistenceError> {
    let quote = ResourceAuthorizationQuote {
        schema_version: receipt.schema_version,
        source_quote_id: receipt.source_quote_id.clone(),
        source_revision: receipt.source_revision,
        source_state_digest: receipt.source_state_digest.clone(),
        payload_hash: receipt.payload_hash.clone(),
        amount: receipt.amount,
        purpose: receipt.purpose.clone(),
        valid_through_day: receipt.valid_through_day,
    };
    if quote.schema_version != PROGRAMS_SCHEMA_VERSION
        || quote.source_quote_id != receipt.source_quote_id
        || quote.source_revision != receipt.source_revision
        || quote.source_state_digest != receipt.source_state_digest
        || quote.payload_hash != receipt.payload_hash
        || quote.amount != receipt.amount
        || quote.amount != receipt.annual_salary_quote
        || quote.purpose != "coach-employment"
        || quote.valid_through_day != receipt.valid_through_day
    {
        return Err(PersistenceError::InvalidProgramsState(
            "Economy coach authorization cannot be converted losslessly to Programs".to_owned(),
        ));
    }
    Ok(quote)
}

fn apply_programs_action(
    request_id: &str,
    action: &InstitutionalAction,
    economy_result: PreparedEconomyResult,
    state: &mut sim_programs::ProgramsState,
) -> Result<
    (
        InstitutionalActionResult,
        Option<ProgramsActionResult>,
        ProgramsAtomicMutationScope,
    ),
    PersistenceError,
> {
    match (action, economy_result) {
        (
            InstitutionalAction::StartFundedFacilityProject {
                project_id,
                program_id,
                category,
                target_level,
                minimum_stage_days,
                ..
            },
            PreparedEconomyResult::Facility(receipt),
        ) => {
            let authorization = lossless_programs_quote(&receipt)?;
            let from_level = state
                .programs
                .get(program_id)
                .and_then(|program| program.facilities.get(category))
                .map(|facility| facility.level)
                .ok_or_else(|| {
                    PersistenceError::InvalidProgramsState(
                        "facility project category is not established".to_owned(),
                    )
                })?;
            let action_result = state
                .apply_action(ProgramsAction::StartFacilityProject {
                    action_id: request_id.to_owned(),
                    actor: AuthorityActor::User,
                    project: FacilityProject {
                        schema_version: PROGRAMS_SCHEMA_VERSION,
                        id: project_id.clone(),
                        program_id: program_id.clone(),
                        category: *category,
                        from_level,
                        target_level: *target_level,
                        stage: ProjectStage::Planning,
                        authorization,
                        stage_started_day: state.day,
                        minimum_stage_days: *minimum_stage_days,
                        history: Vec::new(),
                    },
                })
                .map_err(|error| PersistenceError::InvalidProgramsState(error.to_string()))?;
            let project = state.programs[program_id].projects[project_id].clone();
            Ok((
                InstitutionalActionResult::FacilityProject { project },
                Some(action_result),
                ProgramsAtomicMutationScope::ControlledFacility,
            ))
        }
        (
            InstitutionalAction::MaintainFundedFacility {
                maintenance_id,
                program_id,
                category,
                ..
            },
            PreparedEconomyResult::Facility(receipt),
        ) => {
            let authorization = lossless_programs_quote(&receipt)?;
            let maintenance = state
                .apply_facility_maintenance(FacilityMaintenanceAction {
                    action_id: request_id.to_owned(),
                    maintenance_id: maintenance_id.clone(),
                    actor: AuthorityActor::User,
                    program_id: program_id.clone(),
                    category: *category,
                    authorization,
                })
                .map_err(|error| PersistenceError::InvalidProgramsState(error.to_string()))?;
            Ok((
                InstitutionalActionResult::FacilityMaintenance { maintenance },
                None,
                ProgramsAtomicMutationScope::ControlledFacility,
            ))
        }
        (
            InstitutionalAction::EmployFundedCoach {
                program_id,
                coach_id,
                contract_id,
                term_years,
                annual_salary,
                buyout,
                baseline_job_security,
                ..
            },
            PreparedEconomyResult::CoachEmployment(authorization),
        ) => {
            let quote = lossless_coach_employment_quote(&authorization)?;
            let action_result = state
                .apply_action(ProgramsAction::EmployCoach {
                    action_id: request_id.to_owned(),
                    actor: AuthorityActor::User,
                    contract: CoachContract {
                        schema_version: PROGRAMS_SCHEMA_VERSION,
                        id: contract_id.clone(),
                        coach_id: coach_id.clone(),
                        program_id: program_id.clone(),
                        start_season: state.season,
                        term_years: *term_years,
                        annual_salary_quote: *annual_salary,
                        buyout_quote: *buyout,
                        baseline_job_security: *baseline_job_security,
                        expectations: Vec::new(),
                        resource_commitments: vec![quote],
                        status: CoachContractStatus::Active,
                    },
                })
                .map_err(|error| PersistenceError::InvalidProgramsState(error.to_string()))?;
            let contract = state.contracts[contract_id].clone();
            Ok((
                InstitutionalActionResult::CoachEmployment {
                    contract,
                    authorization,
                },
                Some(action_result),
                ProgramsAtomicMutationScope::ControlledCoachEmployment {
                    coach_id: coach_id.clone(),
                    contract_id: contract_id.clone(),
                },
            ))
        }
        (
            InstitutionalAction::PayCoachContractSeason {
                coach_id,
                contract_id,
                ..
            },
            PreparedEconomyResult::CoachPayment(payment),
        ) => Ok((
            InstitutionalActionResult::CoachPayment { payment },
            None,
            ProgramsAtomicMutationScope::ControlledCoachPayment {
                coach_id: coach_id.clone(),
                contract_id: contract_id.clone(),
            },
        )),
        (
            InstitutionalAction::AcceptFundedJobOffer {
                offer_id,
                destination_program_id,
                ..
            },
            PreparedEconomyResult::CoachEmployment(authorization),
        ) => {
            let quote = lossless_coach_employment_quote(&authorization)?;
            let offer = state.job_offers.get(offer_id).cloned().ok_or_else(|| {
                PersistenceError::InvalidProgramsState(
                    "coach career acceptance references an unknown job offer".to_owned(),
                )
            })?;
            let coach = state.coaches.get(&offer.coach_id).ok_or_else(|| {
                PersistenceError::InvalidProgramsState(
                    "coach career offer references an unknown coach".to_owned(),
                )
            })?;
            let source_program_id = coach.current_program_id.clone().ok_or_else(|| {
                PersistenceError::InvalidProgramsState(
                    "coach career acceptance requires an active source institution".to_owned(),
                )
            })?;
            let old_contract_id = state.programs[&source_program_id]
                .active_contract_id
                .clone()
                .ok_or_else(|| {
                    PersistenceError::InvalidProgramsState(
                        "coach career source institution lacks an active contract".to_owned(),
                    )
                })?;
            let new_contract_id = offer.contract.id.clone();
            let coach_id = offer.coach_id.clone();
            let persisted_offer = state.job_offers.get_mut(offer_id).ok_or_else(|| {
                PersistenceError::InvalidProgramsState(
                    "coach career offer disappeared before acceptance".to_owned(),
                )
            })?;
            persisted_offer.resource_commitment = quote;
            persisted_offer.contract.resource_commitments.clear();
            let action_result = state
                .apply_action(ProgramsAction::AcceptJobOffer {
                    action_id: request_id.to_owned(),
                    actor: AuthorityActor::User,
                    offer_id: offer_id.clone(),
                })
                .map_err(|error| PersistenceError::InvalidProgramsState(error.to_string()))?;
            let contract = state.contracts[&new_contract_id].clone();
            Ok((
                InstitutionalActionResult::CoachCareerMove {
                    offer_id: offer_id.clone(),
                    contract,
                    authorization,
                },
                Some(action_result),
                ProgramsAtomicMutationScope::CoachCareerMove {
                    coach_id,
                    old_contract_id,
                    new_contract_id,
                    source_program_id,
                    destination_program_id: destination_program_id.clone(),
                    offer_id: offer_id.clone(),
                },
            ))
        }
        (
            InstitutionalAction::FireCoachWithSettlement {
                program_id, reason, ..
            },
            PreparedEconomyResult::CoachSeparation(settlement),
        ) => {
            let coach_id = settlement.coach_id.clone();
            let contract_id = settlement.contract_id.clone();
            let action_result = state
                .apply_action(ProgramsAction::FireCoach {
                    action_id: request_id.to_owned(),
                    actor: AuthorityActor::User,
                    program_id: program_id.clone(),
                    reason: reason.clone(),
                })
                .map_err(|error| PersistenceError::InvalidProgramsState(error.to_string()))?;
            Ok((
                InstitutionalActionResult::CoachSeparation { settlement },
                Some(action_result),
                ProgramsAtomicMutationScope::ControlledCoachEmployment {
                    coach_id,
                    contract_id,
                },
            ))
        }
        _ => Err(PersistenceError::InvalidProgramsState(
            "Economy result does not match the requested institutional action".to_owned(),
        )),
    }
}

fn replay_result(
    action: &InstitutionalAction,
    programs: &ProgramsProjection,
    economy: &EconomyState,
) -> Result<InstitutionalActionResult, PersistenceError> {
    let economy_program = economy
        .programs
        .get(action.program_id())
        .ok_or(PersistenceError::EconomyDigestMismatch)?;
    match action {
        InstitutionalAction::StartFundedFacilityProject { project_id, .. } => {
            let authorization = economy_program
                .facility_capital_authorizations
                .get(action.authorization_id())
                .ok_or(PersistenceError::EconomyDigestMismatch)?;
            let expected_quote = lossless_programs_quote(authorization)?;
            let project = programs
                .controlled_program
                .projects
                .get(project_id)
                .filter(|project| project.authorization == expected_quote)
                .cloned()
                .ok_or(PersistenceError::ProgramsDigestMismatch)?;
            Ok(InstitutionalActionResult::FacilityProject { project })
        }
        InstitutionalAction::MaintainFundedFacility { maintenance_id, .. } => {
            let authorization = economy_program
                .facility_capital_authorizations
                .get(action.authorization_id())
                .ok_or(PersistenceError::EconomyDigestMismatch)?;
            let expected_quote = lossless_programs_quote(authorization)?;
            let maintenance = programs
                .controlled_program
                .facility_maintenance
                .get(maintenance_id)
                .filter(|maintenance| maintenance.authorization == expected_quote)
                .cloned()
                .ok_or(PersistenceError::ProgramsDigestMismatch)?;
            Ok(InstitutionalActionResult::FacilityMaintenance { maintenance })
        }
        InstitutionalAction::EmployFundedCoach {
            authorization_id,
            contract_id,
            ..
        } => {
            let authorization = economy_program
                .coach_employment_authorizations
                .get(authorization_id)
                .cloned()
                .ok_or(PersistenceError::EconomyDigestMismatch)?;
            let quote = lossless_coach_employment_quote(&authorization)?;
            let contract = programs
                .controlled_contract
                .as_ref()
                .filter(|contract| {
                    contract.id == *contract_id
                        && contract
                            .resource_commitments
                            .iter()
                            .any(|item| item == &quote)
                })
                .cloned()
                .ok_or(PersistenceError::ProgramsDigestMismatch)?;
            Ok(InstitutionalActionResult::CoachEmployment {
                contract,
                authorization,
            })
        }
        InstitutionalAction::PayCoachContractSeason {
            payment_event_id, ..
        } => {
            let payment = economy_program
                .coach_employment_payments
                .get(payment_event_id)
                .cloned()
                .ok_or(PersistenceError::EconomyDigestMismatch)?;
            Ok(InstitutionalActionResult::CoachPayment { payment })
        }
        InstitutionalAction::AcceptFundedJobOffer {
            authorization_id,
            offer_id,
            ..
        } => {
            let authorization = economy_program
                .coach_employment_authorizations
                .get(authorization_id)
                .cloned()
                .ok_or(PersistenceError::EconomyDigestMismatch)?;
            let quote = lossless_coach_employment_quote(&authorization)?;
            let contract = programs
                .controlled_contract
                .as_ref()
                .filter(|contract| {
                    contract.id == authorization.contract_id
                        && contract
                            .resource_commitments
                            .iter()
                            .any(|item| item == &quote)
                })
                .cloned()
                .ok_or(PersistenceError::ProgramsDigestMismatch)?;
            if !programs.relevant_job_offers.iter().any(|offer| {
                offer.id == *offer_id && offer.status == sim_programs::JobOfferStatus::Accepted
            }) {
                return Err(PersistenceError::ProgramsDigestMismatch);
            }
            Ok(InstitutionalActionResult::CoachCareerMove {
                offer_id: offer_id.clone(),
                contract,
                authorization,
            })
        }
        InstitutionalAction::FireCoachWithSettlement {
            settlement_event_id,
            reason,
            ..
        } => {
            let settlement = economy_program
                .coach_separation_settlements
                .get(settlement_event_id)
                .cloned()
                .ok_or(PersistenceError::EconomyDigestMismatch)?;
            if programs.controlled_program.head_coach_id.is_some()
                || programs.controlled_program.active_contract_id.is_some()
                || !programs.controlled_program.history.iter().any(|history| {
                    history.event == "head-coach-fired"
                        && history
                            .explanations
                            .iter()
                            .any(|explanation| explanation == reason)
                })
            {
                return Err(PersistenceError::ProgramsDigestMismatch);
            }
            Ok(InstitutionalActionResult::CoachSeparation { settlement })
        }
    }
}

fn institutional_action_digest(bytes: &[u8]) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/institutional-action/v1\0");
    hasher.update(bytes);
    hasher.finalize().to_hex().to_string()
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use sim_economy::initialize_production_economy;
    use sim_programs::{
        AuthorityActor, CoachContractStatus, DynastyMode, JobOpportunityInput, ProgramsAction,
        canonical_contract, canonical_resource_quote, initialize_production_programs,
    };

    use super::*;

    struct InstitutionalTestSave {
        _directory: tempfile::TempDir,
        path: PathBuf,
        store: SaveStore,
    }

    fn test_save(seed: u64) -> InstitutionalTestSave {
        test_save_with_mode(seed, DynastyMode::Program)
    }

    fn test_save_with_mode(seed: u64, mode: DynastyMode) -> InstitutionalTestSave {
        test_save_with_options(seed, mode, false)
    }

    fn test_save_with_carried_coach_contract(seed: u64) -> InstitutionalTestSave {
        test_save_with_options(seed, DynastyMode::Program, true)
    }

    fn test_save_with_options(
        seed: u64,
        mode: DynastyMode,
        carry_prior_season_coach_contract: bool,
    ) -> InstitutionalTestSave {
        let directory = tempfile::tempdir().expect("temporary save");
        let path = directory.path().join("institutional.sqlite");
        let mut store = SaveStore::open(&path).expect("open save");
        let world = store
            .create_generated_world(seed, 2026)
            .expect("generated world");
        let basketball = store
            .load_basketball_snapshot()
            .expect("load Basketball")
            .expect("Basketball");
        let season = store
            .load_season_snapshot()
            .expect("load Season")
            .expect("Season");
        let program_id = world.universe.programs[0].id.clone();
        let mut programs = initialize_production_programs(&world, &basketball, &program_id, mode)
            .expect("production Programs");
        store
            .persist_dynasty_control(&DynastyControlRecord {
                mode: match mode {
                    DynastyMode::Program => "program",
                    DynastyMode::CoachCareer => "coach-career",
                }
                .to_owned(),
                program_id: program_id.to_string(),
            })
            .expect("dynasty control");
        let root =
            crate::persistence::programs_persistence::tests::root_checkpoint(&world, &season);
        store
            .initialize_orchestration_checkpoint(root.clone())
            .expect("root checkpoint");

        let mut economy = initialize_production_economy(&world, &season, &program_id)
            .expect("production Economy");
        // Institutional action fixtures need enough unrestricted authority to exercise
        // multi-year coach obligations, buyouts, and capital work instead of testing
        // the generated program's random affordability ceiling.
        let controlled_finance = economy
            .programs
            .get_mut(program_id.as_ref())
            .expect("controlled program finance");
        let target_institutional_authority = 5_000_000_000_i64;
        let current_institutional_cash = controlled_finance
            .cash_balance(ResourceSource::Institutional)
            .expect("institutional cash");
        let institutional_grant = target_institutional_authority
            .checked_sub(current_institutional_cash)
            .expect("generated institutional cash below test authority");
        let opening_entry = controlled_finance
            .ledger
            .entries
            .iter_mut()
            .find(|entry| entry.event_key == format!("opening:{program_id}"))
            .expect("opening finance entry");
        opening_entry
            .postings
            .iter_mut()
            .find(|posting| posting.account_id == "cash:institutional")
            .expect("institutional opening cash")
            .amount = target_institutional_authority;
        let opening_equity = opening_entry
            .postings
            .iter_mut()
            .find(|posting| posting.account_id == "equity:opening")
            .expect("opening equity");
        opening_equity.amount = opening_equity
            .amount
            .checked_add(institutional_grant)
            .expect("institutional authority overflow");
        controlled_finance
            .budgets
            .get_mut(&season.season_year)
            .expect("current budget")
            .institutional_allocation = target_institutional_authority;
        if carry_prior_season_coach_contract {
            let prior_season = season
                .season_year
                .checked_sub(1)
                .expect("test season has a predecessor");
            let contract_id = programs
                .programs
                .get(program_id.as_ref())
                .and_then(|program| program.active_contract_id.clone())
                .expect("controlled active contract");
            let contract = programs
                .contracts
                .get(&contract_id)
                .cloned()
                .expect("controlled contract");
            let mut prior_budget = controlled_finance
                .budgets
                .get(&season.season_year)
                .cloned()
                .expect("current budget");
            prior_budget.season = prior_season;
            controlled_finance
                .budgets
                .insert(prior_season, prior_budget);
            economy.current_season = prior_season;
            economy
                .production_context
                .as_mut()
                .expect("production Economy context")
                .season_year = prior_season;
            let authorization = match economy
                .apply_action(EconomyAction::AuthorizeCoachEmployment {
                    request: CoachEmploymentAuthorizationRequest {
                        source_quote_id: "carried-employment-auth-001".to_owned(),
                        program_id: program_id.to_string(),
                        coach_id: contract.coach_id.clone(),
                        contract_id: contract.id.clone(),
                        resource_source: ResourceSource::Institutional,
                        contract_start_season: prior_season,
                        term_years: contract.term_years,
                        annual_salary_quote: contract.annual_salary_quote,
                        buyout_quote: contract.buyout_quote,
                        purpose: "coach-employment".to_owned(),
                        authorization_day: 0,
                        valid_through_day: 30,
                    },
                })
                .expect("authorize prior-season employment")
            {
                EconomyActionResult::CoachEmploymentAuthorization(authorization) => authorization,
                _ => panic!("expected coach employment authorization"),
            };
            economy.current_season = season.season_year;
            economy
                .production_context
                .as_mut()
                .expect("production Economy context")
                .season_year = season.season_year;
            economy.revision = 0;

            let contract = programs
                .contracts
                .get_mut(&contract_id)
                .expect("controlled contract");
            contract.start_season = prior_season;
            contract.resource_commitments = vec![
                lossless_coach_employment_quote(&authorization)
                    .expect("lossless carried coach quote"),
            ];
            let coach_id = contract.coach_id.clone();
            let coach = programs
                .coaches
                .get_mut(&coach_id)
                .expect("controlled coach");
            coach
                .career_history
                .iter_mut()
                .find(|history| history.contract_id == contract_id)
                .expect("controlled career entry")
                .start_season = prior_season;
        }
        economy.validate().expect("funded test Economy");
        let economy_digest = economy.authoritative_digest().expect("Economy digest");
        let economy_checkpoint = advance_programs_and_economy_checkpoint(
            &root,
            "economy-test-initialize",
            0,
            &"d".repeat(64),
            "programs-test-pending",
            economy.schema_version,
            economy.revision,
            &economy_digest,
            &economy.simulation_version,
        )
        .expect("Economy checkpoint");
        {
            let transaction = store
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .expect("Economy transaction");
            insert_economy_state(&transaction, &economy, &world, &season).expect("insert Economy");
            insert_economy_journal(
                &transaction,
                "economy-test-initialize",
                "initialize",
                &"e".repeat(64),
                None,
                &economy,
                &world,
                &season,
                &economy_checkpoint,
            )
            .expect("Economy journal");
            replace_orchestration_checkpoint(&transaction, &root, &economy_checkpoint)
                .expect("Economy checkpoint persist");
            transaction.commit().expect("commit Economy");
        }

        if mode == DynastyMode::CoachCareer {
            let coach_id = programs
                .control
                .user_coach_id
                .clone()
                .expect("controlled coach");
            let destination_id = programs
                .programs
                .keys()
                .find(|id| *id != &program_id.to_string())
                .cloned()
                .expect("destination program");
            programs
                .apply_action(ProgramsAction::FireCoach {
                    action_id: "career-test-vacancy".to_owned(),
                    actor: AuthorityActor::Institution,
                    program_id: destination_id.clone(),
                    reason: "Open an exact destination for the career acceptance test.".to_owned(),
                })
                .expect("destination vacancy");
            let valid_through_day = programs.day.saturating_add(30);
            programs
                .apply_action(ProgramsAction::CreateJobOffer {
                    action_id: "career-test-create-offer".to_owned(),
                    input: JobOpportunityInput {
                        offer_id: "career-funded-offer-001".to_owned(),
                        coach_id: coach_id.clone(),
                        program_id: destination_id.clone(),
                        contract: canonical_contract(
                            "career-funded-contract-001",
                            &coach_id,
                            &destination_id,
                            CoachContractStatus::Offered,
                        ),
                        resource_commitment: canonical_resource_quote(
                            "career-placeholder-resource-001",
                            100_000,
                            "staff-resources",
                            valid_through_day,
                        ),
                        style_fit: 800,
                        region_fit: 800,
                        program_reputation_fit: 800,
                        coach_interest: 800,
                        cost_fit: 800,
                        valid_through_day,
                    },
                })
                .expect("career offer");
            programs.action_receipts.clear();
        }
        store
            .initialize_programs_with_orchestration(
                "programs-test-initialize",
                &"f".repeat(64),
                &economy_checkpoint.checkpoint_digest,
                programs,
                false,
            )
            .expect("Programs initialize");
        InstitutionalTestSave {
            _directory: directory,
            path,
            store,
        }
    }

    fn authority_witnesses(
        store: &SaveStore,
    ) -> (
        ProgramsProjection,
        EconomyState,
        OrchestrationCheckpointRecord,
    ) {
        (
            store
                .load_programs_projection()
                .expect("load Programs")
                .expect("Programs"),
            store
                .load_economy_state()
                .expect("load Economy")
                .expect("Economy"),
            store
                .load_orchestration_checkpoint()
                .expect("load checkpoint")
                .expect("checkpoint"),
        )
    }

    #[test]
    fn funded_facility_is_atomic_replayable_cancel_safe_and_relaunch_safe() {
        let mut fixture = test_save(9401);
        let (before_programs, before_economy, before_checkpoint) =
            authority_witnesses(&fixture.store);
        let program_id = before_programs.controlled_program.id.clone();
        let category = FacilityCategory::TrainingStrength;
        let facility = before_programs.controlled_program.facilities[&category].clone();
        let action = InstitutionalAction::StartFundedFacilityProject {
            authorization_id: "facility-auth-atomic-001".to_owned(),
            project_id: "facility-project-atomic-001".to_owned(),
            program_id: program_id.clone(),
            resource_source: ResourceSource::Institutional,
            amount: 100_000,
            valid_through_day: before_programs.index.day.saturating_add(10),
            category,
            target_level: facility.level + 1,
            minimum_stage_days: 3,
        };
        let request_hash = "1".repeat(64);
        let applied = fixture
            .store
            .apply_institutional_action_with_orchestration(
                "facility-action-atomic-001",
                &request_hash,
                before_programs.index.revision,
                &before_programs.index.authoritative_digest,
                &before_programs.index.orchestration_refs_hash,
                before_economy.revision,
                &before_economy
                    .authoritative_digest()
                    .expect("before digest"),
                &before_checkpoint.checkpoint_digest,
                action.clone(),
                false,
            )
            .expect("fund facility");
        let InstitutionalActionResult::FacilityProject { project } = &applied.result else {
            panic!("expected facility project");
        };
        assert_eq!(
            project.authorization.source_revision,
            before_economy.revision
        );
        assert_eq!(
            project.authorization.source_state_digest,
            before_economy
                .authoritative_digest()
                .expect("before digest")
        );
        assert_eq!(project.authorization.amount, 100_000);
        assert_eq!(
            applied.programs.index.revision,
            before_programs.index.revision + 1
        );
        assert_eq!(applied.economy.revision, before_economy.revision + 1);
        assert_eq!(applied.checkpoint.sequence, before_checkpoint.sequence + 1);

        let replay = fixture
            .store
            .apply_institutional_action_with_orchestration(
                "facility-action-atomic-001",
                &request_hash,
                before_programs.index.revision,
                &before_programs.index.authoritative_digest,
                &before_programs.index.orchestration_refs_hash,
                before_economy.revision,
                &before_economy
                    .authoritative_digest()
                    .expect("before digest"),
                &before_checkpoint.checkpoint_digest,
                action,
                false,
            )
            .expect("idempotent replay");
        assert!(replay.idempotent_replay);
        assert_eq!(replay.result, applied.result);
        assert_eq!(replay.checkpoint, applied.checkpoint);

        let (before_cancel_programs, before_cancel_economy, before_cancel_checkpoint) =
            authority_witnesses(&fixture.store);
        let maintenance_category = FacilityCategory::SportsMedicine;
        let maintenance_amount = before_cancel_programs.controlled_program.facilities
            [&maintenance_category]
            .annual_operating_cost_quote;
        let cancelled = fixture.store.apply_institutional_action_with_orchestration(
            "facility-maintenance-cancel-001",
            &"2".repeat(64),
            before_cancel_programs.index.revision,
            &before_cancel_programs.index.authoritative_digest,
            &before_cancel_programs.index.orchestration_refs_hash,
            before_cancel_economy.revision,
            &before_cancel_economy
                .authoritative_digest()
                .expect("Economy digest"),
            &before_cancel_checkpoint.checkpoint_digest,
            InstitutionalAction::MaintainFundedFacility {
                authorization_id: "facility-maintenance-auth-cancel-001".to_owned(),
                maintenance_id: "facility-maintenance-cancel-001".to_owned(),
                program_id,
                resource_source: ResourceSource::Operating,
                amount: maintenance_amount,
                valid_through_day: before_cancel_programs.index.day.saturating_add(10),
                category: maintenance_category,
            },
            true,
        );
        assert!(matches!(
            cancelled,
            Err(PersistenceError::ProgramsCancelled)
        ));
        assert_eq!(
            authority_witnesses(&fixture.store),
            (
                before_cancel_programs.clone(),
                before_cancel_economy.clone(),
                before_cancel_checkpoint.clone()
            )
        );

        let stale = fixture.store.apply_institutional_action_with_orchestration(
            "facility-stale-001",
            &"3".repeat(64),
            before_programs.index.revision,
            &before_programs.index.authoritative_digest,
            &before_programs.index.orchestration_refs_hash,
            before_economy.revision,
            &before_economy
                .authoritative_digest()
                .expect("before digest"),
            &before_checkpoint.checkpoint_digest,
            InstitutionalAction::StartFundedFacilityProject {
                authorization_id: "facility-auth-stale-001".to_owned(),
                project_id: "facility-project-stale-001".to_owned(),
                program_id: before_programs.controlled_program.id,
                resource_source: ResourceSource::Institutional,
                amount: 100_000,
                valid_through_day: 10,
                category: FacilityCategory::AcademicSupport,
                target_level: 2,
                minimum_stage_days: 3,
            },
            false,
        );
        assert!(matches!(
            stale,
            Err(PersistenceError::ProgramsRevisionConflict)
        ));

        drop(fixture.store);
        let reopened = SaveStore::open(&fixture.path).expect("reopen save");
        let (reopened_programs, reopened_economy, reopened_checkpoint) =
            authority_witnesses(&reopened);
        assert_eq!(reopened_programs, applied.programs);
        assert_eq!(reopened_economy, applied.economy);
        assert_eq!(reopened_checkpoint, applied.checkpoint);
    }

    #[test]
    fn funded_maintenance_commits_both_authorities_and_journal_tamper_fails_closed() {
        let mut fixture = test_save(9402);
        let (programs, economy, checkpoint) = authority_witnesses(&fixture.store);
        let category = FacilityCategory::SportsMedicine;
        let facility = programs.controlled_program.facilities[&category].clone();
        let result = fixture
            .store
            .apply_institutional_action_with_orchestration(
                "facility-maintenance-commit-001",
                &"4".repeat(64),
                programs.index.revision,
                &programs.index.authoritative_digest,
                &programs.index.orchestration_refs_hash,
                economy.revision,
                &economy.authoritative_digest().expect("Economy digest"),
                &checkpoint.checkpoint_digest,
                InstitutionalAction::MaintainFundedFacility {
                    authorization_id: "facility-maintenance-auth-commit-001".to_owned(),
                    maintenance_id: "facility-maintenance-record-001".to_owned(),
                    program_id: programs.controlled_program.id,
                    resource_source: ResourceSource::Operating,
                    amount: facility.annual_operating_cost_quote,
                    valid_through_day: programs.index.day.saturating_add(10),
                    category,
                },
                false,
            )
            .expect("maintain facility");
        let InstitutionalActionResult::FacilityMaintenance { maintenance } = result.result else {
            panic!("expected maintenance");
        };
        assert!(maintenance.condition_after > maintenance.condition_before);
        assert_eq!(
            result.programs.index.orchestration_refs.economy,
            Some(ProgramsDomainRef {
                revision: result.economy.revision,
                digest: result
                    .economy
                    .authoritative_digest()
                    .expect("Economy digest"),
            })
        );

        fixture
            .store
            .connection
            .execute(
                "UPDATE economy_journal SET payload_hash = ?1 WHERE request_id = ?2",
                params!["0".repeat(64), "facility-maintenance-commit-001"],
            )
            .expect("tamper Economy journal");
        assert!(
            validate_economy_journal(&fixture.store.connection, Some(&result.economy)).is_err(),
            "an Economy journal payload-hash tamper must fail closed"
        );
    }

    #[test]
    fn coach_fire_hire_and_zero_buyout_refire_are_atomic_and_relaunch_safe() {
        let mut fixture = test_save(9404);
        let (programs, economy, checkpoint) = authority_witnesses(&fixture.store);
        let coach = programs.controlled_coach.clone().expect("controlled coach");
        let basketball = fixture
            .store
            .load_basketball_snapshot()
            .expect("load Basketball")
            .expect("Basketball");
        let basketball_coach = basketball
            .coaches
            .iter()
            .find(|candidate| candidate.id.as_str() == coach.id)
            .expect("authoritative Basketball coach");
        let identity = programs
            .coach_identities
            .get(&coach.id)
            .expect("controlled coach identity join");
        assert_eq!(identity.first_name, basketball_coach.first_name);
        assert_eq!(identity.last_name, basketball_coach.last_name);
        assert_eq!(
            identity.display_name,
            format!(
                "{} {}",
                basketball_coach.first_name, basketball_coach.last_name
            )
        );
        let contract = programs
            .controlled_contract
            .clone()
            .expect("controlled contract");
        assert!(contract.buyout_quote > 0);
        let fire_action = InstitutionalAction::FireCoachWithSettlement {
            settlement_authorization_id: "legacy-fire-buyout-auth-001".to_owned(),
            settlement_event_id: "legacy-fire-buyout-event-001".to_owned(),
            employment_authorization_id: "legacy-employment-adoption-001".to_owned(),
            program_id: programs.controlled_program.id.clone(),
            reason: "Authorize the incumbent obligation and begin a new search.".to_owned(),
            settlement_day: programs.index.day,
            valid_through_day: programs.index.day.saturating_add(30),
        };
        let fired = fixture
            .store
            .apply_institutional_action_with_orchestration(
                "legacy-fire-atomic-001",
                &"8".repeat(64),
                programs.index.revision,
                &programs.index.authoritative_digest,
                &programs.index.orchestration_refs_hash,
                economy.revision,
                &economy.authoritative_digest().expect("Economy digest"),
                &checkpoint.checkpoint_digest,
                fire_action,
                false,
            )
            .expect("fire legacy incumbent");
        assert!(fired.programs.controlled_program.head_coach_id.is_none());
        assert!(
            fired
                .programs
                .controlled_program
                .active_contract_id
                .is_none()
        );
        assert!(
            fired
                .programs
                .eligible_coaches
                .iter()
                .any(|candidate| candidate.id == coach.id)
        );
        assert_eq!(fired.programs.coach_identities[&coach.id], *identity);
        assert!(
            fired
                .economy
                .programs
                .get(&programs.controlled_program.id)
                .expect("program finance")
                .coach_employment_authorizations
                .get("legacy-employment-adoption-001")
                .is_some_and(|receipt| {
                    receipt.status == sim_economy::CoachEmploymentStatus::Separated
                })
        );

        let hire_action = InstitutionalAction::EmployFundedCoach {
            authorization_id: "replacement-employment-auth-001".to_owned(),
            program_id: fired.programs.controlled_program.id.clone(),
            coach_id: coach.id.clone(),
            contract_id: "replacement-contract-001".to_owned(),
            resource_source: ResourceSource::Institutional,
            term_years: 4,
            annual_salary: 100_000,
            buyout: 0,
            baseline_job_security: 600,
            valid_through_day: fired.programs.index.day.saturating_add(30),
        };
        let hired = fixture
            .store
            .apply_institutional_action_with_orchestration(
                "replacement-hire-atomic-001",
                &"9".repeat(64),
                fired.programs.index.revision,
                &fired.programs.index.authoritative_digest,
                &fired.programs.index.orchestration_refs_hash,
                fired.economy.revision,
                &fired
                    .economy
                    .authoritative_digest()
                    .expect("Economy digest"),
                &fired.checkpoint.checkpoint_digest,
                hire_action.clone(),
                false,
            )
            .expect("hire replacement");
        assert_eq!(
            hired.programs.controlled_program.head_coach_id.as_deref(),
            Some(coach.id.as_str())
        );
        assert_eq!(hired.programs.coach_identities[&coach.id], *identity);
        let InstitutionalActionResult::CoachEmployment {
            contract: hired_contract,
            authorization,
        } = &hired.result
        else {
            panic!("expected coach employment");
        };
        assert!(hired_contract.resource_commitments.iter().any(|quote| {
            quote.source_quote_id == authorization.source_quote_id
                && quote.payload_hash == authorization.payload_hash
        }));
        fixture
            .store
            .load_programs_index()
            .expect("hired Programs index must remain loadable");
        fixture
            .store
            .load_programs_projection()
            .expect("hired Programs projection must remain loadable");

        let replay = fixture
            .store
            .apply_institutional_action_with_orchestration(
                "replacement-hire-atomic-001",
                &"9".repeat(64),
                fired.programs.index.revision,
                &fired.programs.index.authoritative_digest,
                &fired.programs.index.orchestration_refs_hash,
                fired.economy.revision,
                &fired
                    .economy
                    .authoritative_digest()
                    .expect("Economy digest"),
                &fired.checkpoint.checkpoint_digest,
                hire_action,
                false,
            )
            .expect("replay replacement hire");
        assert!(replay.idempotent_replay);

        let finance_before_refire = hired
            .economy
            .programs
            .get(&hired.programs.controlled_program.id)
            .expect("controlled program finance before refire");
        let cash_before_refire = finance_before_refire
            .cash_balance(ResourceSource::Institutional)
            .expect("institutional cash before refire");
        let ledger_entries_before_refire = finance_before_refire.ledger.entries.len();
        let refire_action = InstitutionalAction::FireCoachWithSettlement {
            settlement_authorization_id: "replacement-fire-auth-001".to_owned(),
            settlement_event_id: "replacement-fire-event-001".to_owned(),
            employment_authorization_id: "replacement-employment-auth-001".to_owned(),
            program_id: hired.programs.controlled_program.id.clone(),
            reason: "Settle the authenticated replacement contract exactly.".to_owned(),
            settlement_day: hired.programs.index.day,
            valid_through_day: hired.programs.index.day.saturating_add(30),
        };
        let refired = fixture
            .store
            .apply_institutional_action_with_orchestration(
                "replacement-fire-atomic-001",
                &"a".repeat(64),
                hired.programs.index.revision,
                &hired.programs.index.authoritative_digest,
                &hired.programs.index.orchestration_refs_hash,
                hired.economy.revision,
                &hired
                    .economy
                    .authoritative_digest()
                    .expect("Economy digest"),
                &hired.checkpoint.checkpoint_digest,
                refire_action.clone(),
                false,
            )
            .expect("refire authenticated coach");
        assert!(refired.programs.controlled_program.head_coach_id.is_none());
        let InstitutionalActionResult::CoachSeparation { settlement } = &refired.result else {
            panic!("expected zero-buyout coach separation");
        };
        assert_eq!(settlement.amount, 0);
        let finance_after_refire = refired
            .economy
            .programs
            .get(&refired.programs.controlled_program.id)
            .expect("controlled program finance after refire");
        assert_eq!(
            finance_after_refire
                .cash_balance(ResourceSource::Institutional)
                .expect("institutional cash after refire"),
            cash_before_refire
        );
        assert_eq!(
            finance_after_refire.ledger.entries.len(),
            ledger_entries_before_refire
        );
        let refire_replay = fixture
            .store
            .apply_institutional_action_with_orchestration(
                "replacement-fire-atomic-001",
                &"a".repeat(64),
                hired.programs.index.revision,
                &hired.programs.index.authoritative_digest,
                &hired.programs.index.orchestration_refs_hash,
                hired.economy.revision,
                &hired
                    .economy
                    .authoritative_digest()
                    .expect("Economy digest"),
                &hired.checkpoint.checkpoint_digest,
                refire_action,
                false,
            )
            .expect("replay zero-buyout refire");
        assert!(refire_replay.idempotent_replay);
        assert_eq!(refire_replay.programs, refired.programs);
        assert_eq!(refire_replay.economy, refired.economy);
        assert_eq!(refire_replay.checkpoint, refired.checkpoint);

        drop(fixture.store);
        let reopened = SaveStore::open(&fixture.path).expect("reopen staffing save");
        let (reopened_programs, reopened_economy, reopened_checkpoint) =
            authority_witnesses(&reopened);
        assert_eq!(reopened_programs, refired.programs);
        assert_eq!(reopened_economy, refired.economy);
        assert_eq!(reopened_checkpoint, refired.checkpoint);
    }

    #[test]
    fn carried_coach_salary_pays_exact_due_year_once_with_atomic_replay_and_relaunch() {
        let mut fixture = test_save_with_carried_coach_contract(9405);
        let (before_programs, before_economy, before_checkpoint) =
            authority_witnesses(&fixture.store);
        let contract = before_programs
            .controlled_contract
            .clone()
            .expect("controlled contract");
        let program_id = before_programs.controlled_program.id.clone();
        let authorization_id = "carried-employment-auth-001";
        let due_season = before_programs.index.season;
        assert_eq!(contract.start_season + 1, due_season);
        let before_finance = before_economy
            .programs
            .get(&program_id)
            .expect("controlled program finance");
        let before_authorization = before_finance
            .coach_employment_authorizations
            .get(authorization_id)
            .expect("carried employment authorization");
        assert_eq!(
            before_authorization.paid_seasons,
            BTreeSet::from([contract.start_season])
        );
        let before_cash = before_finance
            .cash_balance(ResourceSource::Institutional)
            .expect("institutional cash");
        let before_ledger_entries = before_finance.ledger.entries.len();
        let payment_action =
            |payment_event_id: &str, season: u16| InstitutionalAction::PayCoachContractSeason {
                payment_event_id: payment_event_id.to_owned(),
                employment_authorization_id: authorization_id.to_owned(),
                program_id: program_id.clone(),
                coach_id: contract.coach_id.clone(),
                contract_id: contract.id.clone(),
                season,
                payment_day: before_programs.index.day,
            };

        let wrong_year = fixture.store.apply_institutional_action_with_orchestration(
            "coach-salary-wrong-year-001",
            &"b".repeat(64),
            before_programs.index.revision,
            &before_programs.index.authoritative_digest,
            &before_programs.index.orchestration_refs_hash,
            before_economy.revision,
            &before_economy
                .authoritative_digest()
                .expect("Economy digest"),
            &before_checkpoint.checkpoint_digest,
            payment_action("coach-salary-wrong-year-event-001", contract.start_season),
            false,
        );
        assert!(matches!(
            wrong_year,
            Err(PersistenceError::InvalidEconomyState(_))
        ));
        assert_eq!(
            authority_witnesses(&fixture.store),
            (
                before_programs.clone(),
                before_economy.clone(),
                before_checkpoint.clone()
            ),
            "a rejected due-year witness must not write"
        );

        let action = payment_action("coach-salary-payment-event-001", due_season);
        let request_hash = "c".repeat(64);
        let cancelled = fixture.store.apply_institutional_action_with_orchestration(
            "coach-salary-payment-001",
            &request_hash,
            before_programs.index.revision,
            &before_programs.index.authoritative_digest,
            &before_programs.index.orchestration_refs_hash,
            before_economy.revision,
            &before_economy
                .authoritative_digest()
                .expect("Economy digest"),
            &before_checkpoint.checkpoint_digest,
            action.clone(),
            true,
        );
        assert!(matches!(
            cancelled,
            Err(PersistenceError::ProgramsCancelled)
        ));
        assert_eq!(
            authority_witnesses(&fixture.store),
            (
                before_programs.clone(),
                before_economy.clone(),
                before_checkpoint.clone()
            ),
            "cancelled salary payment must not write"
        );

        let applied = fixture
            .store
            .apply_institutional_action_with_orchestration(
                "coach-salary-payment-001",
                &request_hash,
                before_programs.index.revision,
                &before_programs.index.authoritative_digest,
                &before_programs.index.orchestration_refs_hash,
                before_economy.revision,
                &before_economy
                    .authoritative_digest()
                    .expect("Economy digest"),
                &before_checkpoint.checkpoint_digest,
                action.clone(),
                false,
            )
            .expect("pay exact due coach season");
        let InstitutionalActionResult::CoachPayment { payment } = &applied.result else {
            panic!("expected coach salary payment");
        };
        assert_eq!(payment.season, due_season);
        assert_eq!(payment.amount, contract.annual_salary_quote);
        assert!(!payment.contract_completed);
        let applied_finance = applied
            .economy
            .programs
            .get(&program_id)
            .expect("applied program finance");
        assert_eq!(
            applied_finance
                .cash_balance(ResourceSource::Institutional)
                .expect("institutional cash"),
            before_cash - contract.annual_salary_quote
        );
        assert_eq!(
            applied_finance.ledger.entries.len(),
            before_ledger_entries + 1
        );
        let salary_entry = applied_finance.ledger.entries.last().expect("salary entry");
        assert_eq!(
            salary_entry.event_key,
            "coach-salary:coach-salary-payment-event-001"
        );
        assert_eq!(salary_entry.season, due_season);
        assert!(salary_entry.postings.iter().any(|posting| {
            posting.account_id == "expense:coach-employment"
                && posting.side == sim_economy::PostingSide::Debit
                && posting.amount == contract.annual_salary_quote
        }));
        assert!(salary_entry.postings.iter().any(|posting| {
            posting.account_id == "cash:institutional"
                && posting.side == sim_economy::PostingSide::Credit
                && posting.amount == contract.annual_salary_quote
        }));
        let applied_authorization = applied_finance
            .coach_employment_authorizations
            .get(authorization_id)
            .expect("updated employment authorization");
        assert_eq!(
            applied_authorization.paid_seasons,
            BTreeSet::from([contract.start_season, due_season])
        );
        assert_eq!(
            applied_authorization.status,
            sim_economy::CoachEmploymentStatus::Active
        );
        assert_eq!(
            applied.programs.index.revision,
            before_programs.index.revision + 1
        );
        assert_eq!(applied.economy.revision, before_economy.revision + 1);
        assert_eq!(applied.checkpoint.sequence, before_checkpoint.sequence + 1);

        let replay = fixture
            .store
            .apply_institutional_action_with_orchestration(
                "coach-salary-payment-001",
                &request_hash,
                before_programs.index.revision,
                &before_programs.index.authoritative_digest,
                &before_programs.index.orchestration_refs_hash,
                before_economy.revision,
                &before_economy
                    .authoritative_digest()
                    .expect("Economy digest"),
                &before_checkpoint.checkpoint_digest,
                action,
                false,
            )
            .expect("replay coach salary payment");
        assert!(replay.idempotent_replay);
        assert_eq!(replay.programs, applied.programs);
        assert_eq!(replay.economy, applied.economy);
        assert_eq!(replay.result, applied.result);
        assert_eq!(replay.checkpoint, applied.checkpoint);

        let stale = fixture.store.apply_institutional_action_with_orchestration(
            "coach-salary-stale-001",
            &"d".repeat(64),
            before_programs.index.revision,
            &before_programs.index.authoritative_digest,
            &before_programs.index.orchestration_refs_hash,
            before_economy.revision,
            &before_economy
                .authoritative_digest()
                .expect("Economy digest"),
            &before_checkpoint.checkpoint_digest,
            payment_action("coach-salary-stale-event-001", due_season),
            false,
        );
        assert!(matches!(
            stale,
            Err(PersistenceError::ProgramsRevisionConflict)
        ));

        let (current_programs, current_economy, current_checkpoint) =
            authority_witnesses(&fixture.store);
        let duplicate = fixture.store.apply_institutional_action_with_orchestration(
            "coach-salary-duplicate-001",
            &"e".repeat(64),
            current_programs.index.revision,
            &current_programs.index.authoritative_digest,
            &current_programs.index.orchestration_refs_hash,
            current_economy.revision,
            &current_economy
                .authoritative_digest()
                .expect("Economy digest"),
            &current_checkpoint.checkpoint_digest,
            payment_action("coach-salary-duplicate-event-001", due_season),
            false,
        );
        assert!(matches!(
            duplicate,
            Err(PersistenceError::InvalidEconomyState(_))
        ));
        assert_eq!(
            authority_witnesses(&fixture.store),
            (current_programs, current_economy, current_checkpoint),
            "duplicate-season rejection must not write"
        );

        drop(fixture.store);
        let reopened = SaveStore::open(&fixture.path).expect("reopen salary save");
        let (reopened_programs, reopened_economy, reopened_checkpoint) =
            authority_witnesses(&reopened);
        assert_eq!(reopened_programs, applied.programs);
        assert_eq!(reopened_economy, applied.economy);
        assert_eq!(reopened_checkpoint, applied.checkpoint);
    }

    #[test]
    fn coach_career_acceptance_moves_programs_economy_and_dynasty_control_atomically() {
        let mut fixture = test_save_with_mode(9403, DynastyMode::CoachCareer);
        let (before_programs, before_economy, before_checkpoint) =
            authority_witnesses(&fixture.store);
        let offer = before_programs
            .relevant_job_offers
            .iter()
            .find(|offer| offer.id == "career-funded-offer-001")
            .cloned()
            .expect("career offer projection");
        let action = InstitutionalAction::AcceptFundedJobOffer {
            authorization_id: "career-destination-auth-001".to_owned(),
            departure_authorization_id: "career-departure-auth-001".to_owned(),
            offer_id: offer.id.clone(),
            destination_program_id: offer.program_id.clone(),
        };
        let request_hash = "7".repeat(64);
        let cancelled = fixture.store.apply_institutional_action_with_orchestration(
            "career-accept-cancel-001",
            &"6".repeat(64),
            before_programs.index.revision,
            &before_programs.index.authoritative_digest,
            &before_programs.index.orchestration_refs_hash,
            before_economy.revision,
            &before_economy
                .authoritative_digest()
                .expect("Economy digest"),
            &before_checkpoint.checkpoint_digest,
            action.clone(),
            true,
        );
        assert!(matches!(
            cancelled,
            Err(PersistenceError::ProgramsCancelled)
        ));
        assert_eq!(
            authority_witnesses(&fixture.store),
            (
                before_programs.clone(),
                before_economy.clone(),
                before_checkpoint.clone()
            )
        );

        let applied = fixture
            .store
            .apply_institutional_action_with_orchestration(
                "career-accept-atomic-001",
                &request_hash,
                before_programs.index.revision,
                &before_programs.index.authoritative_digest,
                &before_programs.index.orchestration_refs_hash,
                before_economy.revision,
                &before_economy
                    .authoritative_digest()
                    .expect("Economy digest"),
                &before_checkpoint.checkpoint_digest,
                action.clone(),
                false,
            )
            .expect("accept funded job offer");
        let InstitutionalActionResult::CoachCareerMove {
            contract,
            authorization,
            ..
        } = &applied.result
        else {
            panic!("expected career move");
        };
        assert_eq!(applied.programs.controlled_program.id, offer.program_id);
        let controlled_coach_id = applied
            .programs
            .controlled_coach
            .as_ref()
            .expect("moved controlled coach")
            .id
            .clone();
        assert!(
            applied
                .programs
                .coach_identities
                .get(&controlled_coach_id)
                .is_some_and(|identity| identity.display_name
                    == format!("{} {}", identity.first_name, identity.last_name))
        );
        assert_eq!(contract.id, offer.contract.id);
        assert!(contract.resource_commitments.iter().any(|quote| {
            quote.source_quote_id == authorization.source_quote_id
                && quote.source_state_digest == authorization.source_state_digest
                && quote.payload_hash == authorization.payload_hash
                && quote.amount == authorization.amount
        }));
        assert_eq!(
            applied
                .economy
                .production_context
                .as_ref()
                .expect("Economy context")
                .user_program_id
                .as_str(),
            offer.program_id
        );
        assert_eq!(
            fixture
                .store
                .load_dynasty_control()
                .expect("dynasty control"),
            Some(DynastyControlRecord {
                mode: "coach-career".to_owned(),
                program_id: offer.program_id.clone(),
            })
        );
        let applied_boundary: serde_json::Value =
            serde_json::from_str(&applied.checkpoint.payload_json).expect("Programs boundary");
        let applied_programs_reference = applied_boundary["domainBoundaries"]
            .as_array()
            .expect("domain boundaries")
            .iter()
            .find(|boundary| boundary["domain"] == "programs")
            .and_then(|boundary| boundary.get("stateReference"))
            .expect("Programs state reference");
        assert_eq!(
            applied_programs_reference["revision"].as_u64(),
            Some(applied.programs.index.revision)
        );
        assert_eq!(
            applied_programs_reference["authoritativeDigest"].as_str(),
            Some(applied.programs.index.authoritative_digest.as_str())
        );

        let replay = fixture
            .store
            .apply_institutional_action_with_orchestration(
                "career-accept-atomic-001",
                &request_hash,
                before_programs.index.revision,
                &before_programs.index.authoritative_digest,
                &before_programs.index.orchestration_refs_hash,
                before_economy.revision,
                &before_economy
                    .authoritative_digest()
                    .expect("Economy digest"),
                &before_checkpoint.checkpoint_digest,
                action,
                false,
            )
            .expect("replay career acceptance");
        assert!(replay.idempotent_replay);
        assert_eq!(replay.programs, applied.programs);
        assert_eq!(replay.economy, applied.economy);
        assert_eq!(replay.result, applied.result);
        assert_eq!(replay.checkpoint, applied.checkpoint);

        fixture
            .store
            .connection
            .execute(
                "UPDATE dynasty_control SET program_id = ?1 WHERE singleton = 1",
                params![before_programs.controlled_program.id],
            )
            .expect("tamper dynasty control");
        let tampered_replay = fixture.store.apply_institutional_action_with_orchestration(
            "career-accept-atomic-001",
            &request_hash,
            before_programs.index.revision,
            &before_programs.index.authoritative_digest,
            &before_programs.index.orchestration_refs_hash,
            before_economy.revision,
            &before_economy
                .authoritative_digest()
                .expect("Economy digest"),
            &before_checkpoint.checkpoint_digest,
            InstitutionalAction::AcceptFundedJobOffer {
                authorization_id: "career-destination-auth-001".to_owned(),
                departure_authorization_id: "career-departure-auth-001".to_owned(),
                offer_id: offer.id.clone(),
                destination_program_id: offer.program_id.clone(),
            },
            false,
        );
        assert!(matches!(
            tampered_replay,
            Err(PersistenceError::ProgramsDigestMismatch)
        ));
        fixture
            .store
            .connection
            .execute(
                "UPDATE dynasty_control SET program_id = ?1 WHERE singleton = 1",
                params![offer.program_id],
            )
            .expect("restore dynasty control");

        drop(fixture.store);
        let reopened = SaveStore::open(&fixture.path).expect("reopen career save");
        let (reopened_programs, reopened_economy, reopened_checkpoint) =
            authority_witnesses(&reopened);
        assert_eq!(reopened_programs, applied.programs);
        assert_eq!(reopened_economy, applied.economy);
        assert_eq!(reopened_checkpoint, applied.checkpoint);
    }
}
