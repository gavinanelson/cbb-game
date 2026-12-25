use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::PROGRAMS_SCHEMA_VERSION;
use crate::models::{
    ActionReceipt, AttachedExpectation, AuthorityAction, AuthorityActor, AuthorityDecision,
    BoosterExpectationOutcome, BoosterRequest, BoosterRequestRecord, BoosterRequestStatus,
    BoosterResolution, CarouselDecision, CoachCareerHistoryEntry, CoachContract,
    CoachContractStatus, CoachProfile, Day, DynastyMode, EvaluationFactor, ExecutionEvaluation,
    FacilityCategory, FacilityImpact, FacilityMaintenanceAction, FacilityMaintenanceHistoryEntry,
    FacilityMaintenanceRecord, FacilityMaintenanceStage, FacilityProject, JobOffer, JobOfferStatus,
    JobOpportunityInput, JobSecurityEvaluation, ProgramHistoryRecord, ProgramInstitution,
    ProgramsState, ProjectHistoryEntry, ProjectStage, QuotedMoney, ResourceAuthorizationQuote,
    Season, SeasonEvaluationRecord, SeasonOutcome, UserControl,
};

pub(crate) const PROJECT_CARRY_FORWARD_PREFIX: &str =
    "Cross-year carry-forward preserved this project in";

#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum ProgramsError {
    #[error("schema version {actual} is not supported; expected {expected}")]
    SchemaMismatch { expected: u16, actual: u16 },
    #[error("invalid programs model: {0}")]
    InvalidModel(String),
    #[error("authority denied: {0}")]
    AuthorityDenied(String),
    #[error("program not found: {0}")]
    ProgramNotFound(String),
    #[error("coach not found: {0}")]
    CoachNotFound(String),
    #[error("contract not found: {0}")]
    ContractNotFound(String),
    #[error("project not found: {0}")]
    ProjectNotFound(String),
    #[error("booster request not found: {0}")]
    BoosterRequestNotFound(String),
    #[error("job offer not found: {0}")]
    JobOfferNotFound(String),
    #[error("duplicate id: {0}")]
    DuplicateId(String),
    #[error("invalid transition: {0}")]
    InvalidTransition(String),
    #[error("deadline violation: {0}")]
    DeadlineViolation(String),
    #[error("action id conflict: {0}")]
    ActionIdConflict(String),
    #[error("season evaluation conflict: {0}")]
    SeasonEvaluationConflict(String),
    #[error("serialization failure: {0}")]
    Serialization(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case", tag = "action")]
pub enum ProgramsAction {
    AddProgram {
        action_id: String,
        program: ProgramInstitution,
    },
    AddCoach {
        action_id: String,
        coach: CoachProfile,
    },
    EmployCoach {
        action_id: String,
        actor: AuthorityActor,
        contract: CoachContract,
    },
    StartFacilityProject {
        action_id: String,
        actor: AuthorityActor,
        project: FacilityProject,
    },
    AdvanceFacilityProject {
        action_id: String,
        program_id: String,
        project_id: String,
    },
    SubmitBoosterRequest {
        action_id: String,
        actor: AuthorityActor,
        request: BoosterRequest,
    },
    ResolveBoosterRequest {
        action_id: String,
        program_id: String,
        request_id: String,
    },
    EvaluateSeason {
        action_id: String,
        program_id: String,
        outcome: SeasonOutcome,
        base_plan_quality: u16,
        user_override: bool,
    },
    FireCoach {
        action_id: String,
        actor: AuthorityActor,
        program_id: String,
        reason: String,
    },
    CreateJobOffer {
        action_id: String,
        input: JobOpportunityInput,
    },
    AcceptJobOffer {
        action_id: String,
        actor: AuthorityActor,
        offer_id: String,
    },
    ResolveCarouselDecision {
        action_id: String,
        offer_id: String,
    },
    AdvanceToDay {
        action_id: String,
        day: Day,
    },
}

impl ProgramsAction {
    pub fn action_id(&self) -> &str {
        match self {
            Self::AddProgram { action_id, .. }
            | Self::AddCoach { action_id, .. }
            | Self::EmployCoach { action_id, .. }
            | Self::StartFacilityProject { action_id, .. }
            | Self::AdvanceFacilityProject { action_id, .. }
            | Self::SubmitBoosterRequest { action_id, .. }
            | Self::ResolveBoosterRequest { action_id, .. }
            | Self::EvaluateSeason { action_id, .. }
            | Self::FireCoach { action_id, .. }
            | Self::CreateJobOffer { action_id, .. }
            | Self::AcceptJobOffer { action_id, .. }
            | Self::ResolveCarouselDecision { action_id, .. }
            | Self::AdvanceToDay { action_id, .. } => action_id,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProgramsPlan {
    pub schema_version: u16,
    pub actions: Vec<ProgramsAction>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case", tag = "result")]
pub enum ProgramsActionResult {
    Applied,
    Authority(AuthorityDecision),
    Booster(BoosterResolution),
    Season {
        security: JobSecurityEvaluation,
        execution: ExecutionEvaluation,
    },
    JobOffer(JobOffer),
    Carousel(CarouselDecision),
}

#[must_use]
pub fn authority_decision(
    mode: DynastyMode,
    actor: AuthorityActor,
    action: AuthorityAction,
) -> AuthorityDecision {
    let allowed = matches!(
        (mode, actor, action),
        (
            DynastyMode::Program,
            AuthorityActor::User,
            AuthorityAction::HireHeadCoach
                | AuthorityAction::FireHeadCoach
                | AuthorityAction::OverrideBasketballOperations
                | AuthorityAction::StartCapitalProject
                | AuthorityAction::MaintainFacility
                | AuthorityAction::RequestInstitutionalResources,
        ) | (
            DynastyMode::Program,
            AuthorityActor::Institution,
            AuthorityAction::HireHeadCoach
                | AuthorityAction::FireHeadCoach
                | AuthorityAction::OverrideBasketballOperations
                | AuthorityAction::StartCapitalProject
                | AuthorityAction::MaintainFacility
                | AuthorityAction::RequestInstitutionalResources,
        ) | (
            DynastyMode::CoachCareer,
            AuthorityActor::User,
            AuthorityAction::OverrideBasketballOperations
                | AuthorityAction::RequestInstitutionalResources
                | AuthorityAction::ChangeSchools,
        ) | (
            DynastyMode::CoachCareer,
            AuthorityActor::Institution,
            AuthorityAction::HireHeadCoach
                | AuthorityAction::FireHeadCoach
                | AuthorityAction::StartCapitalProject
                | AuthorityAction::MaintainFacility
                | AuthorityAction::RequestInstitutionalResources
                | AuthorityAction::FireUser,
        )
    );
    let explanation = if allowed {
        format!("{mode:?} grants {actor:?} authority for {action:?}.")
    } else {
        format!("{mode:?} withholds {action:?} authority from {actor:?}.")
    };
    AuthorityDecision {
        mode,
        actor,
        action,
        allowed,
        explanation,
    }
}

impl ProgramsState {
    pub fn new(
        simulation_version: impl Into<String>,
        seed: u64,
        season: u16,
        day: Day,
        control: UserControl,
    ) -> Result<Self, ProgramsError> {
        let state = Self {
            schema_version: PROGRAMS_SCHEMA_VERSION,
            simulation_version: simulation_version.into(),
            seed,
            season,
            day,
            control,
            programs: BTreeMap::new(),
            coaches: BTreeMap::new(),
            contracts: BTreeMap::new(),
            job_offers: BTreeMap::new(),
            coach_security: BTreeMap::new(),
            action_receipts: BTreeMap::new(),
            production_context: None,
        };
        state.validate()?;
        Ok(state)
    }

    pub fn validate(&self) -> Result<(), ProgramsError> {
        validate_schema(self.schema_version)?;
        if self.simulation_version.is_empty() {
            return Err(invalid("simulation version must be non-empty"));
        }
        if self.control.anchor_program_id.is_empty() {
            return Err(invalid("control anchor program id must be non-empty"));
        }
        if self.control.mode == DynastyMode::Program && self.control.user_coach_id.is_some() {
            return Err(invalid("Program Mode cannot bind the user to a coach"));
        }
        if self.control.mode == DynastyMode::CoachCareer
            && self
                .control
                .user_coach_id
                .as_ref()
                .is_none_or(String::is_empty)
        {
            return Err(invalid("Coach Career requires a user coach id"));
        }
        if !self.programs.is_empty() && !self.programs.contains_key(&self.control.anchor_program_id)
        {
            return Err(invalid(
                "control anchor must reference an authoritative program",
            ));
        }
        if self.control.mode == DynastyMode::CoachCareer
            && !self.coaches.is_empty()
            && self
                .control
                .user_coach_id
                .as_ref()
                .is_none_or(|coach_id| !self.coaches.contains_key(coach_id))
        {
            return Err(invalid(
                "Coach Career user coach must reference an authoritative coach",
            ));
        }
        if let Some(user_coach_id) = &self.control.user_coach_id
            && let Some(user_coach) = self.coaches.get(user_coach_id)
            && let Some(current_program_id) = &user_coach.current_program_id
            && self.control.anchor_program_id != *current_program_id
        {
            return Err(invalid(
                "Coach Career control anchor must follow the user coach's current program",
            ));
        }

        let mut maintenance_action_ids = BTreeSet::new();
        for (program_id, program) in &self.programs {
            if program_id != &program.id {
                return Err(invalid(format!(
                    "program map key {program_id} does not match embedded id {}",
                    program.id
                )));
            }
            validate_program(program, self)?;
            for maintenance in program.facility_maintenance.values() {
                if !maintenance_action_ids.insert(maintenance.action_id.as_str())
                    || self.action_receipts.contains_key(&maintenance.action_id)
                    || !authority_decision(
                        self.control.mode,
                        maintenance.actor,
                        AuthorityAction::MaintainFacility,
                    )
                    .allowed
                {
                    return Err(invalid(
                        "facility maintenance action identity or authority is invalid",
                    ));
                }
            }
        }
        for (coach_id, coach) in &self.coaches {
            if coach_id != &coach.id {
                return Err(invalid(format!(
                    "coach map key {coach_id} does not match embedded id {}",
                    coach.id
                )));
            }
            validate_coach(coach, self)?;
        }
        for (contract_id, contract) in &self.contracts {
            if contract_id != &contract.id {
                return Err(invalid(format!(
                    "contract map key {contract_id} does not match embedded id {}",
                    contract.id
                )));
            }
            validate_contract(contract)?;
            if !self.coaches.contains_key(&contract.coach_id)
                || !self.programs.contains_key(&contract.program_id)
            {
                return Err(invalid(format!(
                    "contract {contract_id} references a missing coach or program"
                )));
            }
            if contract.status == CoachContractStatus::Active {
                let program = &self.programs[&contract.program_id];
                let coach = &self.coaches[&contract.coach_id];
                if program.active_contract_id.as_deref() != Some(contract_id)
                    || program.head_coach_id.as_deref() != Some(&contract.coach_id)
                    || coach.current_program_id.as_deref() != Some(&contract.program_id)
                {
                    return Err(invalid(format!(
                        "active contract {contract_id} is not authoritative on both sides"
                    )));
                }
            }
        }
        let mut offered_contract_ids = BTreeSet::new();
        let mut offered_resource_quote_ids = BTreeSet::new();
        for (offer_id, offer) in &self.job_offers {
            if offer_id != &offer.id {
                return Err(invalid(format!(
                    "job offer map key {offer_id} does not match embedded id {}",
                    offer.id
                )));
            }
            validate_job_offer(offer)?;
            if !self.coaches.contains_key(&offer.coach_id)
                || !self.programs.contains_key(&offer.program_id)
            {
                return Err(invalid(format!(
                    "job offer {offer_id} references a missing coach or program"
                )));
            }
            if !offered_contract_ids.insert(offer.contract.id.as_str())
                || !offered_resource_quote_ids
                    .insert(offer.resource_commitment.source_quote_id.as_str())
            {
                return Err(invalid(
                    "job offers cannot reuse a contract or resource authorization identity",
                ));
            }
            match offer.status {
                JobOfferStatus::Accepted => {
                    let contract = self.contracts.get(&offer.contract.id).ok_or_else(|| {
                        invalid("accepted job offer lacks its authoritative contract")
                    })?;
                    if contract.coach_id != offer.coach_id
                        || contract.program_id != offer.program_id
                        || contract.status == CoachContractStatus::Offered
                        || !self.coaches[&offer.coach_id]
                            .career_history
                            .iter()
                            .any(|entry| entry.contract_id == contract.id)
                    {
                        return Err(invalid(
                            "accepted job offer is inconsistent with authoritative career history",
                        ));
                    }
                    if !accepted_contract_terms_match(contract, offer, self.season)
                        || self.programs[&offer.program_id]
                            .external_resource_quotes
                            .iter()
                            .filter(|quote| **quote == offer.resource_commitment)
                            .count()
                            != 1
                    {
                        return Err(invalid(
                            "accepted job offer resource and contract terms are inconsistent",
                        ));
                    }
                    if contract.status == CoachContractStatus::Active
                        && self.programs[&offer.program_id]
                            .active_contract_id
                            .as_deref()
                            != Some(contract.id.as_str())
                    {
                        return Err(invalid(
                            "active accepted offer is inconsistent with current employment",
                        ));
                    }
                }
                JobOfferStatus::Open | JobOfferStatus::Declined | JobOfferStatus::Expired => {
                    if self.contracts.contains_key(&offer.contract.id) {
                        return Err(invalid(
                            "unaccepted job offer cannot own an authoritative contract",
                        ));
                    }
                }
            }
            validate_job_offer_semantics(offer, &self.coaches[&offer.coach_id], self)?;
        }
        validate_global_quote_ownership(self)?;
        for (coach_id, security) in &self.coach_security {
            if !self.coaches.contains_key(coach_id) || *security > 1_000 {
                return Err(invalid("coach security references invalid data"));
            }
        }
        for (action_id, receipt) in &self.action_receipts {
            let action = serde_json::from_str::<ProgramsAction>(&receipt.action_json)
                .map_err(|_| invalid("action receipt contains an invalid action payload"))?;
            let result = serde_json::from_str::<ProgramsActionResult>(&receipt.result_json)
                .map_err(|_| invalid("action receipt contains an invalid result payload"))?;
            let expected_digest = domain_digest(
                b"cbb-game/programs-action/v1\0",
                receipt.action_json.as_bytes(),
            );
            if action_id.is_empty()
                || action.action_id() != action_id
                || !is_lower_hex_digest(&receipt.action_digest)
                || receipt.action_digest != expected_digest
                || receipt.result_json.is_empty()
                || serde_json::to_string(&action).ok().as_deref()
                    != Some(receipt.action_json.as_str())
                || serde_json::to_string(&result).ok().as_deref()
                    != Some(receipt.result_json.as_str())
                || !receipt_result_matches_action(self, &action, &result)
            {
                return Err(invalid("action receipt is malformed"));
            }
        }
        if let Some(context) = &self.production_context
            && (context.initializer_version.is_empty()
                || context.source_save_id.is_empty()
                || !is_lower_hex_digest(&context.source_world_digest)
                || !is_lower_hex_digest(&context.source_basketball_digest)
                || !is_lower_hex_digest(&context.payload_hash)
                || context.payload_hash != production_context_payload_hash(context)
                || context.season_id.is_empty()
                || context.season_year != self.season
                || context.controlled_program_id != self.control.anchor_program_id
                || context.mode != self.control.mode
                || context.controlled_coach_id != self.control.user_coach_id
                || !self.programs.contains_key(&context.controlled_program_id)
                || context
                    .controlled_coach_id
                    .as_ref()
                    .is_some_and(|coach_id| !self.coaches.contains_key(coach_id)))
        {
            return Err(invalid("programs production context is malformed"));
        }
        Ok(())
    }

    pub fn authoritative_digest(&self) -> Result<String, ProgramsError> {
        self.validate()?;
        let bytes = serde_json::to_vec(self)
            .map_err(|error| ProgramsError::Serialization(error.to_string()))?;
        Ok(domain_digest(b"cbb-game/programs-state/v1\0", &bytes))
    }

    pub fn apply_action(
        &mut self,
        action: ProgramsAction,
    ) -> Result<ProgramsActionResult, ProgramsError> {
        let action_id = action.action_id().to_owned();
        if action_id.is_empty() {
            return Err(invalid("action id must be non-empty"));
        }
        if self
            .programs
            .values()
            .flat_map(|program| program.facility_maintenance.values())
            .any(|maintenance| maintenance.action_id == action_id)
        {
            return Err(ProgramsError::ActionIdConflict(action_id));
        }
        let action_json = serde_json::to_string(&action)
            .map_err(|error| ProgramsError::Serialization(error.to_string()))?;
        let action_digest = domain_digest(b"cbb-game/programs-action/v1\0", action_json.as_bytes());
        if let Some(receipt) = self.action_receipts.get(&action_id) {
            if receipt.action_digest != action_digest {
                return Err(ProgramsError::ActionIdConflict(action_id));
            }
            return serde_json::from_str(&receipt.result_json)
                .map_err(|error| ProgramsError::Serialization(error.to_string()));
        }

        let mut candidate = self.clone();
        let result = candidate.apply_action_in_place(action)?;
        let result_json = serde_json::to_string(&result)
            .map_err(|error| ProgramsError::Serialization(error.to_string()))?;
        candidate.action_receipts.insert(
            action_id,
            ActionReceipt {
                action_json,
                action_digest,
                result_json,
            },
        );
        candidate.validate()?;
        *self = candidate;
        Ok(result)
    }

    pub fn apply_facility_maintenance(
        &mut self,
        action: FacilityMaintenanceAction,
    ) -> Result<FacilityMaintenanceRecord, ProgramsError> {
        if action.action_id.is_empty() {
            return Err(invalid("facility maintenance action id must be non-empty"));
        }
        if self.action_receipts.contains_key(&action.action_id) {
            return Err(ProgramsError::ActionIdConflict(action.action_id));
        }
        if let Some(existing) = self
            .programs
            .values()
            .flat_map(|program| program.facility_maintenance.values())
            .find(|maintenance| maintenance.action_id == action.action_id)
        {
            if existing.id == action.maintenance_id
                && existing.actor == action.actor
                && existing.program_id == action.program_id
                && existing.category == action.category
                && existing.authorization == action.authorization
            {
                return Ok(existing.clone());
            }
            return Err(ProgramsError::ActionIdConflict(action.action_id));
        }
        let mut candidate = self.clone();
        let result = candidate.maintain_facility(
            &action.action_id,
            action.actor,
            &action.maintenance_id,
            &action.program_id,
            action.category,
            action.authorization,
        )?;
        candidate.validate()?;
        *self = candidate;
        Ok(result)
    }

    pub fn apply_plan(
        &mut self,
        plan: &ProgramsPlan,
    ) -> Result<Vec<ProgramsActionResult>, ProgramsError> {
        validate_schema(plan.schema_version)?;
        let mut candidate = self.clone();
        let mut results = Vec::with_capacity(plan.actions.len());
        for action in plan.actions.iter().cloned() {
            results.push(candidate.apply_action(action)?);
        }
        candidate.validate()?;
        *self = candidate;
        Ok(results)
    }

    pub fn evaluate_execution(
        &self,
        program_id: &str,
        base_plan_quality: u16,
        user_override: bool,
    ) -> Result<ExecutionEvaluation, ProgramsError> {
        if base_plan_quality > 1_000 {
            return Err(invalid("base plan quality must be in 0..=1000"));
        }
        let program = self.program(program_id)?;
        let coach_id = program.head_coach_id.as_ref().ok_or_else(|| {
            ProgramsError::InvalidTransition("program has no head coach".to_owned())
        })?;
        let coach = self.coach(coach_id)?;
        let tactical_average = (u16::from(coach.abilities.offense)
            + u16::from(coach.abilities.defense)
            + u16::from(coach.abilities.game_management)
            + u16::from(coach.abilities.adaptability))
            / 4;
        let coach_contribution = (i32::from(tactical_average) - 50) * 3;
        let override_contribution = if user_override { 20 } else { 0 };
        let quality =
            clamp_score(i32::from(base_plan_quality) + coach_contribution + override_contribution);
        Ok(ExecutionEvaluation {
            program_id: program_id.to_owned(),
            coach_id: coach_id.clone(),
            user_override,
            base_plan_quality,
            coach_execution_contribution: coach_contribution,
            override_contribution,
            resulting_execution_quality: quality,
            factors: vec![
                factor(
                    "head-coach-execution",
                    coach_contribution,
                    "Head-coach offense, defense, game management, and adaptability affect execution even when the user overrides basketball operations.",
                ),
                factor(
                    "program-user-override",
                    override_contribution,
                    if user_override {
                        "The Program Mode user supplied an override, but the employed coach still executes it."
                    } else {
                        "The program delegated this plan without a user override."
                    },
                ),
            ],
        })
    }

    pub fn facility_impact(
        &self,
        program_id: &str,
        category: crate::models::FacilityCategory,
    ) -> Result<FacilityImpact, ProgramsError> {
        let facility = self
            .program(program_id)?
            .facilities
            .get(&category)
            .ok_or_else(|| invalid("program does not operate the requested facility category"))?;
        let effective_score = u16::try_from(
            facility_return(facility.level).saturating_mul(u32::from(facility.condition)) / 1_000,
        )
        .map_err(|_| invalid("facility effectiveness overflow"))?;
        let marginal_next_level_benefit = if facility.level >= 10 {
            0
        } else {
            let next = facility_return(facility.level.saturating_add(1));
            let current = facility_return(facility.level);
            u16::try_from(
                next.saturating_sub(current)
                    .saturating_mul(u32::from(facility.condition))
                    / 1_000,
            )
            .map_err(|_| invalid("facility marginal benefit overflow"))?
        };
        let affected_outcomes = facility_outcomes(category)
            .into_iter()
            .map(str::to_owned)
            .collect();
        Ok(FacilityImpact {
            category,
            effective_score,
            marginal_next_level_benefit,
            affected_outcomes,
            explanation: "Level returns diminish at higher tiers, condition scales the realized benefit, and only category-specific outcomes are affected.".to_owned(),
        })
    }

    fn apply_action_in_place(
        &mut self,
        action: ProgramsAction,
    ) -> Result<ProgramsActionResult, ProgramsError> {
        match action {
            ProgramsAction::AddProgram { program, .. } => {
                self.add_program(program)?;
                Ok(ProgramsActionResult::Applied)
            }
            ProgramsAction::AddCoach { coach, .. } => {
                self.add_coach(coach)?;
                Ok(ProgramsActionResult::Applied)
            }
            ProgramsAction::EmployCoach {
                actor, contract, ..
            } => {
                self.employ_coach(actor, contract)?;
                Ok(ProgramsActionResult::Applied)
            }
            ProgramsAction::StartFacilityProject { actor, project, .. } => {
                self.start_facility_project(actor, project)?;
                Ok(ProgramsActionResult::Applied)
            }
            ProgramsAction::AdvanceFacilityProject {
                program_id,
                project_id,
                ..
            } => {
                self.advance_facility_project(&program_id, &project_id)?;
                Ok(ProgramsActionResult::Applied)
            }
            ProgramsAction::SubmitBoosterRequest { actor, request, .. } => {
                self.submit_booster_request(actor, request)?;
                Ok(ProgramsActionResult::Applied)
            }
            ProgramsAction::ResolveBoosterRequest {
                program_id,
                request_id,
                ..
            } => self
                .resolve_booster_request(&program_id, &request_id)
                .map(ProgramsActionResult::Booster),
            ProgramsAction::EvaluateSeason {
                program_id,
                outcome,
                base_plan_quality,
                user_override,
                ..
            } => {
                if let Some(record) = self
                    .program(&program_id)?
                    .season_evaluations
                    .get(&outcome.season)
                {
                    if record.outcome == outcome
                        && record.base_plan_quality == base_plan_quality
                        && record.user_override == user_override
                    {
                        return Ok(ProgramsActionResult::Season {
                            security: record.security.clone(),
                            execution: record.execution.clone(),
                        });
                    }
                    return Err(ProgramsError::SeasonEvaluationConflict(format!(
                        "program {program_id} already has an authoritative evaluation for season {}",
                        outcome.season
                    )));
                }
                let execution =
                    self.evaluate_execution(&program_id, base_plan_quality, user_override)?;
                let security = self.evaluate_season(&program_id, outcome.clone())?;
                let record = SeasonEvaluationRecord {
                    season: security.season,
                    outcome,
                    base_plan_quality,
                    user_override,
                    security: security.clone(),
                    execution: execution.clone(),
                };
                self.program_mut(&program_id)?
                    .season_evaluations
                    .insert(record.season, record);
                Ok(ProgramsActionResult::Season {
                    security,
                    execution,
                })
            }
            ProgramsAction::FireCoach {
                actor,
                program_id,
                reason,
                ..
            } => {
                self.fire_coach(actor, &program_id, &reason)?;
                Ok(ProgramsActionResult::Applied)
            }
            ProgramsAction::CreateJobOffer { input, .. } => self
                .create_job_offer(input)
                .map(ProgramsActionResult::JobOffer),
            ProgramsAction::AcceptJobOffer {
                actor, offer_id, ..
            } => {
                require_authority(self.control.mode, actor, AuthorityAction::ChangeSchools)?;
                if self.control.mode != DynastyMode::CoachCareer {
                    return Err(ProgramsError::AuthorityDenied(
                        "Program Mode is permanently anchored to its institution".to_owned(),
                    ));
                }
                let offer = self
                    .job_offers
                    .get(&offer_id)
                    .ok_or_else(|| ProgramsError::JobOfferNotFound(offer_id.clone()))?;
                if self.control.user_coach_id.as_deref() != Some(&offer.coach_id) {
                    return Err(ProgramsError::AuthorityDenied(
                        "the user may accept only their own coach's job offer".to_owned(),
                    ));
                }
                self.accept_job_offer(&offer_id)?;
                Ok(ProgramsActionResult::Applied)
            }
            ProgramsAction::ResolveCarouselDecision { offer_id, .. } => self
                .resolve_carousel_decision(&offer_id)
                .map(ProgramsActionResult::Carousel),
            ProgramsAction::AdvanceToDay { day, .. } => {
                self.advance_to_day(day)?;
                Ok(ProgramsActionResult::Applied)
            }
        }
    }

    fn add_program(&mut self, program: ProgramInstitution) -> Result<(), ProgramsError> {
        if self.programs.contains_key(&program.id) {
            return Err(ProgramsError::DuplicateId(program.id));
        }
        validate_program_standalone(&program, self.season, self.day)?;
        self.programs.insert(program.id.clone(), program);
        Ok(())
    }

    fn add_coach(&mut self, coach: CoachProfile) -> Result<(), ProgramsError> {
        if self.coaches.contains_key(&coach.id) {
            return Err(ProgramsError::DuplicateId(coach.id));
        }
        validate_coach_standalone(&coach)?;
        if coach.current_program_id.is_some() || !coach.career_history.is_empty() {
            return Err(invalid(
                "new coaches must be unemployed and have no authoritative career history",
            ));
        }
        self.coaches.insert(coach.id.clone(), coach);
        Ok(())
    }

    fn employ_coach(
        &mut self,
        actor: AuthorityActor,
        mut contract: CoachContract,
    ) -> Result<(), ProgramsError> {
        require_authority(self.control.mode, actor, AuthorityAction::HireHeadCoach)?;
        self.require_anchor_for_program_user(actor, &contract.program_id)?;
        validate_contract(&contract)?;
        if contract.status != CoachContractStatus::Active {
            return Err(ProgramsError::InvalidTransition(
                "employment requires an active contract".to_owned(),
            ));
        }
        if self.contracts.contains_key(&contract.id) {
            return Err(ProgramsError::DuplicateId(contract.id));
        }
        let program = self.program(&contract.program_id)?;
        if program.head_coach_id.is_some() || program.active_contract_id.is_some() {
            return Err(ProgramsError::InvalidTransition(
                "program must have a head-coach vacancy".to_owned(),
            ));
        }
        let coach = self.coach(&contract.coach_id)?;
        if coach.current_program_id.is_some() {
            return Err(ProgramsError::InvalidTransition(
                "coach is already employed".to_owned(),
            ));
        }
        contract.start_season = self.season;
        let coach_id = contract.coach_id.clone();
        let program_id = contract.program_id.clone();
        let contract_id = contract.id.clone();
        let baseline_security = contract.baseline_job_security;
        let season = self.season;
        let day = self.day;
        self.contracts.insert(contract_id.clone(), contract);

        let coach = self.coach_mut(&coach_id)?;
        coach.current_program_id = Some(program_id.clone());
        let sequence = next_sequence(coach.career_history.len())?;
        coach.career_history.push(CoachCareerHistoryEntry {
            sequence,
            program_id: program_id.clone(),
            start_season: season,
            end_season: None,
            contract_id: contract_id.clone(),
            exit_reason: None,
        });

        let program = self.program_mut(&program_id)?;
        program.head_coach_id = Some(coach_id.clone());
        program.active_contract_id = Some(contract_id);
        program
            .coach_relationships
            .entry(coach_id.clone())
            .or_insert(600);
        push_program_history(
            program,
            season,
            day,
            "head-coach-employed",
            Some(coach_id.clone()),
            None,
            vec!["The institution and coach entered an active contract.".to_owned()],
        )?;
        self.coach_security
            .insert(coach_id.clone(), baseline_security);
        for offer in self.job_offers.values_mut() {
            if offer.status == JobOfferStatus::Open
                && (offer.coach_id == coach_id || offer.program_id == program_id)
            {
                offer.status = JobOfferStatus::Declined;
            }
        }
        Ok(())
    }

    fn start_facility_project(
        &mut self,
        actor: AuthorityActor,
        mut project: FacilityProject,
    ) -> Result<(), ProgramsError> {
        require_authority(
            self.control.mode,
            actor,
            AuthorityAction::StartCapitalProject,
        )?;
        self.require_anchor_for_program_user(actor, &project.program_id)?;
        if project.schema_version != PROGRAMS_SCHEMA_VERSION {
            return Err(ProgramsError::SchemaMismatch {
                expected: PROGRAMS_SCHEMA_VERSION,
                actual: project.schema_version,
            });
        }
        validate_quote(&project.authorization)?;
        if project.authorization.amount == 0 || project.authorization.valid_through_day < self.day {
            return Err(ProgramsError::DeadlineViolation(
                "facility authorization is empty or expired".to_owned(),
            ));
        }
        if project.stage != ProjectStage::Planning || !project.history.is_empty() {
            return Err(ProgramsError::InvalidTransition(
                "new facility projects must start in planning without history".to_owned(),
            ));
        }
        if project.minimum_stage_days == 0 {
            return Err(invalid("facility stages require at least one day"));
        }
        let program = self.program(&project.program_id)?;
        if program.projects.contains_key(&project.id) {
            return Err(ProgramsError::DuplicateId(project.id));
        }
        if program.projects.values().any(|existing| {
            existing.authorization.source_quote_id == project.authorization.source_quote_id
        }) {
            return Err(ProgramsError::InvalidTransition(
                "a facility authorization quote can fund only one project".to_owned(),
            ));
        }
        if quote_identity_is_claimed(self, &project.authorization.source_quote_id) {
            return Err(ProgramsError::InvalidTransition(
                "resource authorization identity is already claimed".to_owned(),
            ));
        }
        if program.projects.values().any(|existing| {
            existing.category == project.category
                && !matches!(
                    existing.stage,
                    ProjectStage::Completed | ProjectStage::Cancelled
                )
        }) {
            return Err(ProgramsError::InvalidTransition(
                "a facility category can have only one active capital project".to_owned(),
            ));
        }
        let facility = program
            .facilities
            .get(&project.category)
            .ok_or_else(|| invalid("facility project category is not established"))?;
        if project.from_level != facility.level
            || project.target_level <= project.from_level
            || project.target_level > 10
        {
            return Err(invalid(
                "facility project levels must advance the authoritative category by at most level 10",
            ));
        }
        project.stage_started_day = self.day;
        project.history.push(ProjectHistoryEntry {
            sequence: 0,
            day: self.day,
            stage: ProjectStage::Planning,
            explanation: "Capital authorization received; planning began.".to_owned(),
        });
        let season = self.season;
        let day = self.day;
        let program = self.program_mut(&project.program_id)?;
        push_program_history(
            program,
            season,
            day,
            "facility-project-started",
            program.head_coach_id.clone(),
            None,
            vec![
                format!("Project {} entered planning.", project.id),
                format!(
                    "External quote {} authorizes {} cents; no ledger was mutated.",
                    project.authorization.source_quote_id, project.authorization.amount
                ),
            ],
        )?;
        program.projects.insert(project.id.clone(), project);
        Ok(())
    }

    fn advance_facility_project(
        &mut self,
        program_id: &str,
        project_id: &str,
    ) -> Result<(), ProgramsError> {
        let day = self.day;
        let season = self.season;
        let program = self.program_mut(program_id)?;
        let project = program
            .projects
            .get_mut(project_id)
            .ok_or_else(|| ProgramsError::ProjectNotFound(project_id.to_owned()))?;
        let facility_level = program
            .facilities
            .get(&project.category)
            .ok_or_else(|| invalid("facility disappeared during project"))?
            .level;
        if facility_level != project.from_level {
            return Err(ProgramsError::InvalidTransition(
                "facility level changed while its capital project was active".to_owned(),
            ));
        }
        let earliest = project
            .stage_started_day
            .checked_add(project.minimum_stage_days)
            .ok_or_else(|| invalid("facility project stage date overflow"))?;
        if day < earliest {
            return Err(ProgramsError::DeadlineViolation(format!(
                "project {project_id} cannot advance before day {earliest}"
            )));
        }
        let next_stage = match project.stage {
            ProjectStage::Planning => ProjectStage::Fundraising,
            ProjectStage::Fundraising => ProjectStage::Construction,
            ProjectStage::Construction => ProjectStage::Commissioning,
            ProjectStage::Commissioning => ProjectStage::Completed,
            ProjectStage::Completed | ProjectStage::Cancelled => {
                return Err(ProgramsError::InvalidTransition(
                    "terminal facility projects cannot advance".to_owned(),
                ));
            }
        };
        project.stage = next_stage;
        project.stage_started_day = day;
        project.history.push(ProjectHistoryEntry {
            sequence: next_sequence(project.history.len())?,
            day,
            stage: next_stage,
            explanation: format!("Project completed its prior gate and entered {next_stage:?}."),
        });
        let category = project.category;
        let target_level = project.target_level;
        if next_stage == ProjectStage::Completed {
            let facility = program
                .facilities
                .get_mut(&category)
                .ok_or_else(|| invalid("facility disappeared during project"))?;
            facility.level = target_level;
            facility.condition = 1_000;
        }
        push_program_history(
            program,
            season,
            day,
            "facility-project-stage",
            program.head_coach_id.clone(),
            None,
            vec![format!("Project {project_id} entered {next_stage:?}.")],
        )
    }

    fn maintain_facility(
        &mut self,
        action_id: &str,
        actor: AuthorityActor,
        maintenance_id: &str,
        program_id: &str,
        category: FacilityCategory,
        authorization: ResourceAuthorizationQuote,
    ) -> Result<FacilityMaintenanceRecord, ProgramsError> {
        require_authority(self.control.mode, actor, AuthorityAction::MaintainFacility)?;
        self.require_anchor_for_program_user(actor, program_id)?;
        validate_quote(&authorization)?;
        if action_id.is_empty()
            || maintenance_id.is_empty()
            || authorization.amount <= 0
            || authorization.purpose != "facility-maintenance"
        {
            return Err(invalid(
                "facility maintenance requires non-empty identity and a positive facility-maintenance authorization",
            ));
        }
        if authorization.valid_through_day < self.day {
            return Err(ProgramsError::DeadlineViolation(
                "facility maintenance authorization is expired".to_owned(),
            ));
        }
        if quote_identity_is_claimed(self, &authorization.source_quote_id) {
            return Err(ProgramsError::InvalidTransition(
                "resource authorization identity is already claimed".to_owned(),
            ));
        }
        let season = self.season;
        let day = self.day;
        let program = self.program(program_id)?;
        if program.facility_maintenance.contains_key(maintenance_id) {
            return Err(ProgramsError::DuplicateId(maintenance_id.to_owned()));
        }
        if program.facility_maintenance.values().any(|maintenance| {
            maintenance.category == category
                && maintenance.season == season
                && maintenance.completed_day == day
        }) {
            return Err(ProgramsError::InvalidTransition(
                "a facility category can be maintained only once per day".to_owned(),
            ));
        }
        if program.projects.values().any(|project| {
            project.category == category
                && !matches!(
                    project.stage,
                    ProjectStage::Completed | ProjectStage::Cancelled
                )
        }) {
            return Err(ProgramsError::InvalidTransition(
                "facility maintenance cannot overlap an active capital project".to_owned(),
            ));
        }
        let facility = program
            .facilities
            .get(&category)
            .ok_or_else(|| invalid("facility maintenance category is not established"))?;
        if facility.condition >= 1_000
            || facility.annual_operating_cost_quote <= 0
            || authorization.amount > facility.annual_operating_cost_quote
        {
            return Err(invalid(
                "facility maintenance requires degraded condition and funding no greater than one annual operating-cost quote",
            ));
        }
        let condition_before = facility.condition;
        let facility_level = facility.level;
        let source_operating_cost_quote = facility.annual_operating_cost_quote;
        let condition_restored = facility_maintenance_restoration(
            authorization.amount,
            source_operating_cost_quote,
            condition_before,
        )?;
        let condition_after = condition_before
            .checked_add(condition_restored)
            .ok_or_else(|| invalid("facility maintenance condition overflow"))?;
        let quote_id = authorization.source_quote_id.clone();
        let authorization_amount = authorization.amount;
        let record = FacilityMaintenanceRecord {
            schema_version: PROGRAMS_SCHEMA_VERSION,
            id: maintenance_id.to_owned(),
            action_id: action_id.to_owned(),
            actor,
            program_id: program_id.to_owned(),
            category,
            facility_level,
            condition_before,
            condition_restored,
            condition_after,
            source_operating_cost_quote,
            authorization,
            season,
            started_day: day,
            completed_day: day,
            history: vec![
                FacilityMaintenanceHistoryEntry {
                    sequence: 0,
                    season,
                    day,
                    stage: FacilityMaintenanceStage::Authorized,
                    explanation:
                        "External resource authorization was authenticated and consumed once."
                            .to_owned(),
                },
                FacilityMaintenanceHistoryEntry {
                    sequence: 1,
                    season,
                    day,
                    stage: FacilityMaintenanceStage::Completed,
                    explanation: format!(
                        "Deterministic maintenance restored condition from {condition_before} to {condition_after} without changing facility level {facility_level}."
                    ),
                },
            ],
        };
        let program = self.program_mut(program_id)?;
        program
            .facilities
            .get_mut(&category)
            .expect("facility checked above")
            .condition = condition_after;
        program
            .facility_maintenance
            .insert(maintenance_id.to_owned(), record.clone());
        push_program_history(
            program,
            season,
            day,
            "facility-maintenance-completed",
            program.head_coach_id.clone(),
            None,
            vec![
                format!(
                    "Maintenance {maintenance_id} restored {condition_restored} condition points in {category:?}."
                ),
                format!(
                    "External quote {} authorized {} cents and is now consumed.",
                    quote_id, authorization_amount
                ),
                format!("Facility level remained {facility_level}."),
            ],
        )?;
        Ok(record)
    }

    fn submit_booster_request(
        &mut self,
        actor: AuthorityActor,
        request: BoosterRequest,
    ) -> Result<(), ProgramsError> {
        require_authority(
            self.control.mode,
            actor,
            AuthorityAction::RequestInstitutionalResources,
        )?;
        self.require_anchor_for_program_user(actor, &request.program_id)?;
        validate_booster_request(&request)?;
        if request.submitted_day != self.day {
            return Err(invalid(
                "booster request submitted day must equal the authoritative day",
            ));
        }
        let program = self.program(&request.program_id)?;
        if program.season_evaluations.contains_key(&self.season) {
            return Err(ProgramsError::InvalidTransition(
                "booster requests cannot be added after the canonical season evaluation".to_owned(),
            ));
        }
        let eventual_quote_id = format!("booster:{}:{}", request.program_id, request.id);
        if quote_identity_is_claimed(self, &eventual_quote_id) {
            return Err(ProgramsError::InvalidTransition(
                "booster support quote identity is already claimed".to_owned(),
            ));
        }
        if self.control.mode == DynastyMode::CoachCareer
            && actor == AuthorityActor::User
            && request.requesting_coach_id.as_deref() != self.control.user_coach_id.as_deref()
        {
            return Err(ProgramsError::AuthorityDenied(
                "Coach Career users must bind resource requests to their controlled coach"
                    .to_owned(),
            ));
        }
        let (expected_credibility, expected_fundraising) =
            if let Some(coach_id) = &request.requesting_coach_id {
                if program.head_coach_id.as_deref() != Some(coach_id)
                    || !self.coaches.contains_key(coach_id)
                {
                    return Err(ProgramsError::InvalidTransition(
                        "booster request coach must be the program's active head coach".to_owned(),
                    ));
                }
                let coach = self.coach(coach_id)?;
                (
                    coach.donor_reputation,
                    u16::from(coach.abilities.fundraising),
                )
            } else {
                let fundraising = program
                    .head_coach_id
                    .as_deref()
                    .and_then(|coach_id| self.coaches.get(coach_id))
                    .map_or(50, |coach| u16::from(coach.abilities.fundraising));
                (program.reputation.institutional_reputation, fundraising)
            };
        if request.coach_credibility != expected_credibility
            || request.fundraising_ability != expected_fundraising
        {
            return Err(invalid(
                "booster request credibility and fundraising inputs must match authoritative program personnel",
            ));
        }
        let estimated_probability =
            booster_probability(program.reputation.donor_confidence, &request);
        if estimated_probability < request.estimated_probability_low_basis_points
            || estimated_probability > request.estimated_probability_high_basis_points
        {
            return Err(invalid(
                "booster request probability range must contain the authoritative submission estimate",
            ));
        }
        let program = self.program_mut(&request.program_id)?;
        if program.booster_requests.contains_key(&request.id) {
            return Err(ProgramsError::DuplicateId(request.id));
        }
        program.booster_requests.insert(
            request.id.clone(),
            BoosterRequestRecord {
                request,
                status: BoosterRequestStatus::Pending,
                support_quote: None,
                resolution: None,
                expectation_outcome: None,
            },
        );
        Ok(())
    }

    fn resolve_booster_request(
        &mut self,
        program_id: &str,
        request_id: &str,
    ) -> Result<BoosterResolution, ProgramsError> {
        let program = self.program(program_id)?;
        let record = program
            .booster_requests
            .get(request_id)
            .ok_or_else(|| ProgramsError::BoosterRequestNotFound(request_id.to_owned()))?;
        if record.status != BoosterRequestStatus::Pending || record.resolution.is_some() {
            return Err(ProgramsError::InvalidTransition(
                "booster request has already been resolved".to_owned(),
            ));
        }
        let request = record.request.clone();
        if self.day < request.resolution_day {
            return Err(ProgramsError::DeadlineViolation(format!(
                "booster request {request_id} cannot resolve before day {}",
                request.resolution_day
            )));
        }
        let donor_confidence = program.reputation.donor_confidence;
        let probability = booster_probability(donor_confidence, &request);
        let roll = deterministic_roll(
            self.seed,
            self.day,
            &format!("{program_id}\0{request_id}"),
            "booster-resolution",
            10_000,
        );
        let status = if roll < probability {
            BoosterRequestStatus::Funded
        } else if roll < probability.saturating_add(1_000).min(10_000) {
            BoosterRequestStatus::PartiallyFunded
        } else {
            BoosterRequestStatus::Declined
        };
        let amount = match status {
            BoosterRequestStatus::Funded => request.requested_amount,
            BoosterRequestStatus::PartiallyFunded => request.requested_amount / 2,
            BoosterRequestStatus::Declined | BoosterRequestStatus::Pending => 0,
        };
        let valid_through_day = self
            .day
            .checked_add(365)
            .ok_or_else(|| invalid("booster quote date overflow"))?;
        let source_state_digest = self.authoritative_digest()?;
        let mut quote = ResourceAuthorizationQuote {
            schema_version: PROGRAMS_SCHEMA_VERSION,
            source_quote_id: format!("booster:{program_id}:{request_id}"),
            source_revision: u64::from(self.day),
            source_state_digest,
            payload_hash: String::new(),
            amount,
            purpose: format!("{:?}", request.purpose),
            valid_through_day,
        };
        quote.payload_hash = resource_quote_payload_hash(&quote);
        let explanations = booster_resolution_factors(donor_confidence, &request);
        let resolution = BoosterResolution {
            request_id: request_id.to_owned(),
            status,
            authorized_support: quote.clone(),
            probability_basis_points: probability,
            deterministic_roll: roll,
            explanations,
        };
        let season = self.season;
        let day = self.day;
        let program = self.program_mut(program_id)?;
        let record = program
            .booster_requests
            .get_mut(request_id)
            .expect("request checked above");
        record.status = status;
        record.support_quote = (amount > 0).then_some(quote);
        record.resolution = Some(resolution.clone());
        push_program_history(
            program,
            season,
            day,
            "booster-request-resolved",
            request.requesting_coach_id,
            None,
            vec![
                format!("Request {request_id} resolved {status:?}."),
                format!("Authorized {amount} cents at a {probability} basis-point probability."),
            ],
        )?;
        Ok(resolution)
    }

    fn evaluate_season(
        &mut self,
        program_id: &str,
        outcome: SeasonOutcome,
    ) -> Result<JobSecurityEvaluation, ProgramsError> {
        validate_season_outcome(&outcome)?;
        if outcome.season != self.season {
            return Err(ProgramsError::InvalidTransition(format!(
                "outcome season {} does not match authoritative season {}",
                outcome.season, self.season
            )));
        }
        let program = self.program(program_id)?.clone();
        let coach_id = program.head_coach_id.clone().ok_or_else(|| {
            ProgramsError::InvalidTransition("program has no head coach".to_owned())
        })?;
        let contract_id = program.active_contract_id.clone().ok_or_else(|| {
            ProgramsError::InvalidTransition("program has no active coach contract".to_owned())
        })?;
        let contract = self
            .contracts
            .get(&contract_id)
            .ok_or_else(|| ProgramsError::ContractNotFound(contract_id.clone()))?;
        let expected_wins = contract
            .expectations
            .iter()
            .filter(|expectation| expectation.metric == crate::models::ExpectationMetric::Wins)
            .map(|expectation| expectation.target)
            .max()
            .unwrap_or(20);
        let expected_postseason = contract
            .expectations
            .iter()
            .filter(|expectation| {
                expectation.metric == crate::models::ExpectationMetric::PostseasonRound
            })
            .map(|expectation| expectation.target)
            .max()
            .unwrap_or(1);

        let win_delta = i32::from(outcome.wins) - i32::from(expected_wins);
        let postseason_delta = i32::from(outcome.postseason_round) - i32::from(expected_postseason);
        let rivalry_delta = i32::from(outcome.rivalry_wins) - i32::from(outcome.rivalry_losses);
        let mut factors = vec![
            factor(
                "results-versus-expectations",
                win_delta * 3,
                "Wins are compared with the explicit contract expectation.",
            ),
            factor(
                "postseason-versus-expectations",
                postseason_delta * 8,
                "Postseason advancement is compared with the contract milestone.",
            ),
            factor(
                "multi-season-momentum",
                i32::from(program.reputation.momentum) / 40,
                "Recent program momentum captures the multi-season direction.",
            ),
            factor(
                "rivalry-results",
                rivalry_delta * 4,
                "Rivalry wins and losses carry extra institutional weight.",
            ),
            factor(
                "recruiting-and-retention",
                (i32::from(outcome.recruiting_score) - 500) / 50
                    + (i32::from(outcome.retention_score) - 500) / 50,
                "Recruiting and retention are evaluated independently of the win-loss record.",
            ),
            factor(
                "player-development",
                (i32::from(outcome.development_score) - 500) / 40,
                "Development progress affects the long-term coaching evaluation.",
            ),
            factor(
                "conduct",
                (i32::from(outcome.conduct_score) - 500) / 25,
                "Conduct carries a strong institutional consequence.",
            ),
            factor(
                "donor-confidence",
                (i32::from(program.reputation.donor_confidence) - 500) / 50,
                "Current donor confidence affects the replacement appetite.",
            ),
            factor(
                "resource-efficiency",
                (i32::from(outcome.financial_efficiency) - 500) / 50,
                "Results are evaluated against the resources the coach received.",
            ),
            factor(
                "contract-and-replacement-cost",
                i32::try_from(contract.buyout_quote / 100_000_000)
                    .unwrap_or(i32::MAX)
                    .min(10),
                "The active buyout and replacement cost reduce the institution's appetite for a firing.",
            ),
        ];

        let mut booster_donor_penalty = 0_i32;
        let mut supported_cents = 0_i64;
        let mut expectation_outcomes = Vec::new();
        for (request_id, record) in &program.booster_requests {
            let Some(support_quote) = record.support_quote.as_ref() else {
                continue;
            };
            if support_quote.amount == 0
                || !matches!(
                    record.status,
                    BoosterRequestStatus::Funded | BoosterRequestStatus::PartiallyFunded
                )
                || record.expectation_outcome.is_some()
            {
                continue;
            }
            let expectation_outcome = booster_expectation_outcome(record, &outcome)?;
            if expectation_outcome.met {
                expectation_outcomes.push((request_id.clone(), expectation_outcome));
                continue;
            }
            supported_cents = supported_cents
                .checked_add(support_quote.amount)
                .ok_or_else(|| invalid("supported booster quote total overflow"))?;
            booster_donor_penalty = booster_donor_penalty
                .saturating_add(-expectation_outcome.donor_confidence_contribution);
            factors.push(factor(
                "booster-promise-underperformance",
                expectation_outcome.job_security_contribution,
                "Extra booster support was attached to a result promise; missing it magnifies job-security damage and future donor reluctance.",
            ));
            expectation_outcomes.push((request_id.clone(), expectation_outcome));
        }

        let base_change = factors.iter().map(|entry| entry.contribution).sum::<i32>();
        let security_before = self
            .coach_security
            .get(&coach_id)
            .copied()
            .unwrap_or(contract.baseline_job_security);
        let security_after = clamp_score(i32::from(security_before) + base_change);
        let donor_before = program.reputation.donor_confidence;
        let donor_performance_change = (win_delta * 3 + postseason_delta * 8).clamp(-30, 30);
        let donor_after =
            clamp_score(i32::from(donor_before) + donor_performance_change - booster_donor_penalty);
        let prestige_before = program.reputation.historical_prestige;
        let prestige_change =
            season_prestige_change(win_delta, postseason_delta, outcome.postseason_round);
        let prestige_after = clamp_score(i32::from(prestige_before) + prestige_change);
        let delta = i32::from(prestige_after) - i32::from(prestige_before);
        let momentum_change = (win_delta * 12 + postseason_delta * 25).clamp(-150, 150);
        let momentum_after =
            clamp_momentum(i32::from(program.reputation.momentum) + momentum_change);
        let support_consequence = u16::try_from(supported_cents / 10_000_000)
            .unwrap_or(u16::MAX)
            .min(100);
        let result_consequence = u16::try_from((-win_delta).max(0))
            .unwrap_or(u16::MAX)
            .saturating_mul(2);

        self.coach_security.insert(coach_id.clone(), security_after);
        let season = self.season;
        let day = self.day;
        let program = self.program_mut(program_id)?;
        for (request_id, expectation_outcome) in expectation_outcomes {
            program
                .booster_requests
                .get_mut(&request_id)
                .ok_or_else(|| invalid("booster request disappeared during season evaluation"))?
                .expectation_outcome = Some(expectation_outcome);
        }
        program.reputation.donor_confidence = donor_after;
        program.reputation.historical_prestige = prestige_after;
        program.reputation.momentum = momentum_after;
        program.reputation.financial_consequence_points = program
            .reputation
            .financial_consequence_points
            .saturating_add(support_consequence)
            .saturating_add(result_consequence)
            .min(1_000);
        push_program_history(
            program,
            season,
            day,
            "season-evaluated",
            Some(coach_id.clone()),
            None,
            vec![
                format!("Coach security changed from {security_before} to {security_after}."),
                format!("Donor confidence changed from {donor_before} to {donor_after}."),
                format!(
                    "Program prestige moved from {prestige_before} to {prestige_after} ({delta:+})."
                ),
                "The institution remains in the save and bears financial/reputation consequences."
                    .to_owned(),
            ],
        )?;
        Ok(JobSecurityEvaluation {
            coach_id,
            program_id: program_id.to_owned(),
            season: outcome.season,
            security_before,
            security_after,
            donor_confidence_before: donor_before,
            donor_confidence_after: donor_after,
            prestige_after,
            momentum_after,
            institution_fireable: false,
            coach_fire_recommended: security_after <= 150,
            factors,
        })
    }

    fn fire_coach(
        &mut self,
        actor: AuthorityActor,
        program_id: &str,
        reason: &str,
    ) -> Result<(), ProgramsError> {
        require_authority(self.control.mode, actor, AuthorityAction::FireHeadCoach)?;
        self.require_anchor_for_program_user(actor, program_id)?;
        if reason.trim().is_empty() {
            return Err(invalid("firing reason must be non-empty"));
        }
        let program = self.program(program_id)?;
        let coach_id = program.head_coach_id.clone().ok_or_else(|| {
            ProgramsError::InvalidTransition("program has no coach to fire".to_owned())
        })?;
        let contract_id = program.active_contract_id.clone().ok_or_else(|| {
            ProgramsError::InvalidTransition("program has no active contract".to_owned())
        })?;
        if self.control.mode == DynastyMode::CoachCareer
            && actor == AuthorityActor::User
            && self.control.user_coach_id.as_deref() == Some(&coach_id)
        {
            return Err(ProgramsError::AuthorityDenied(
                "Coach Career users cannot fire themselves".to_owned(),
            ));
        }
        let contract = self
            .contracts
            .get_mut(&contract_id)
            .ok_or_else(|| ProgramsError::ContractNotFound(contract_id.clone()))?;
        if contract.status != CoachContractStatus::Active {
            return Err(ProgramsError::InvalidTransition(
                "only an active coach contract can be fired".to_owned(),
            ));
        }
        contract.status = CoachContractStatus::Fired;
        let season = self.season;
        let coach = self.coach_mut(&coach_id)?;
        coach.current_program_id = None;
        close_career_history(coach, season, reason)?;
        let day = self.day;
        let program = self.program_mut(program_id)?;
        program.head_coach_id = None;
        program.active_contract_id = None;
        program
            .coach_relationships
            .entry(coach_id.clone())
            .and_modify(|relationship| *relationship = relationship.saturating_sub(200));
        push_program_history(
            program,
            season,
            day,
            "head-coach-fired",
            Some(coach_id),
            None,
            vec![
                reason.to_owned(),
                "The contract status preserves the firing in career and program history."
                    .to_owned(),
            ],
        )
    }

    fn create_job_offer(&mut self, input: JobOpportunityInput) -> Result<JobOffer, ProgramsError> {
        validate_job_opportunity(&input)?;
        if self.job_offers.contains_key(&input.offer_id) {
            return Err(ProgramsError::DuplicateId(input.offer_id));
        }
        if input.valid_through_day < self.day
            || input.resource_commitment.valid_through_day < self.day
        {
            return Err(ProgramsError::DeadlineViolation(
                "job offer or resource quote is expired".to_owned(),
            ));
        }
        if input.contract.start_season != self.season {
            return Err(ProgramsError::InvalidTransition(
                "job offer contract must begin in the authoritative season".to_owned(),
            ));
        }
        if quote_identity_is_claimed(self, &input.resource_commitment.source_quote_id) {
            return Err(ProgramsError::InvalidTransition(
                "resource authorization identity is already claimed".to_owned(),
            ));
        }
        let coach = self.coach(&input.coach_id)?;
        let program = self.program(&input.program_id)?;
        if coach.current_program_id.as_deref() == Some(input.program_id.as_str()) {
            return Err(ProgramsError::InvalidTransition(
                "a coach cannot receive a carousel offer from their current program".to_owned(),
            ));
        }
        if program.head_coach_id.is_some() {
            return Err(ProgramsError::InvalidTransition(
                "job offers require a vacant destination program".to_owned(),
            ));
        }
        if input.contract.coach_id != input.coach_id
            || input.contract.program_id != input.program_id
            || input.contract.status != CoachContractStatus::Offered
        {
            return Err(invalid(
                "job offer contract must be an offered contract for the same coach and program",
            ));
        }
        if self.contracts.contains_key(&input.contract.id) {
            return Err(ProgramsError::DuplicateId(input.contract.id));
        }
        let offer = job_offer_from_input(&input, coach, program)?;
        self.job_offers.insert(offer.id.clone(), offer.clone());
        Ok(offer)
    }

    fn accept_job_offer(&mut self, offer_id: &str) -> Result<(), ProgramsError> {
        let offer = self
            .job_offers
            .get(offer_id)
            .cloned()
            .ok_or_else(|| ProgramsError::JobOfferNotFound(offer_id.to_owned()))?;
        if offer.status != JobOfferStatus::Open {
            return Err(ProgramsError::InvalidTransition(
                "only an open job offer can be accepted".to_owned(),
            ));
        }
        if offer.valid_through_day < self.day
            || offer.resource_commitment.valid_through_day < self.day
        {
            return Err(ProgramsError::DeadlineViolation(
                "job offer or attached resource quote expired".to_owned(),
            ));
        }
        if self.contracts.contains_key(&offer.contract.id) {
            return Err(ProgramsError::DuplicateId(offer.contract.id));
        }
        let coach = self.coach(&offer.coach_id)?;
        let old_program_id = coach.current_program_id.clone();
        if old_program_id.as_deref() == Some(offer.program_id.as_str()) {
            return Err(ProgramsError::InvalidTransition(
                "coach cannot accept an offer from the current program".to_owned(),
            ));
        }
        let old_contract_id = if let Some(old_program_id) = &old_program_id {
            let old_program = self.program(old_program_id)?;
            Some(old_program.active_contract_id.clone().ok_or_else(|| {
                ProgramsError::InvalidTransition(
                    "current program lacks an active contract".to_owned(),
                )
            })?)
        } else {
            None
        };
        let destination = self.program(&offer.program_id)?;
        if destination.head_coach_id.is_some() || destination.active_contract_id.is_some() {
            return Err(ProgramsError::InvalidTransition(
                "destination program no longer has a vacancy".to_owned(),
            ));
        }
        if let Some(old_contract_id) = &old_contract_id {
            let old_contract = self
                .contracts
                .get_mut(old_contract_id)
                .ok_or_else(|| ProgramsError::ContractNotFound(old_contract_id.clone()))?;
            if old_contract.status != CoachContractStatus::Active {
                return Err(ProgramsError::InvalidTransition(
                    "current coaching contract is not active".to_owned(),
                ));
            }
            old_contract.status = CoachContractStatus::Departed;
        }

        let mut new_contract = offer.contract.clone();
        new_contract.status = CoachContractStatus::Active;
        new_contract.start_season = self.season;
        new_contract
            .resource_commitments
            .push(offer.resource_commitment.clone());
        let new_contract_id = new_contract.id.clone();
        self.contracts.insert(new_contract_id.clone(), new_contract);

        let season = self.season;
        let day = self.day;
        let coach_id = offer.coach_id.clone();
        let destination_id = offer.program_id.clone();
        let coach = self.coach_mut(&coach_id)?;
        if old_program_id.is_some() {
            close_career_history(coach, season, "accepted-new-position")?;
        } else if coach
            .career_history
            .last()
            .is_some_and(|entry| entry.end_season.is_none())
        {
            return Err(invalid(
                "an unemployed coach cannot retain an open career-history entry",
            ));
        }
        coach.current_program_id = Some(destination_id.clone());
        let sequence = next_sequence(coach.career_history.len())?;
        coach.career_history.push(CoachCareerHistoryEntry {
            sequence,
            program_id: destination_id.clone(),
            start_season: season,
            end_season: None,
            contract_id: new_contract_id.clone(),
            exit_reason: None,
        });

        if let Some(old_program_id) = &old_program_id {
            let old_program = self.program_mut(old_program_id)?;
            old_program.head_coach_id = None;
            old_program.active_contract_id = None;
            old_program
                .coach_relationships
                .entry(coach_id.clone())
                .and_modify(|value| *value = value.saturating_sub(100));
            push_program_history(
                old_program,
                season,
                day,
                "coach-departed-carousel",
                Some(coach_id.clone()),
                Some(destination_id.clone()),
                vec![
                    "Coach accepted another institution's offer; prior history remains intact."
                        .to_owned(),
                ],
            )?;
        }

        let destination = self.program_mut(&destination_id)?;
        destination.head_coach_id = Some(coach_id.clone());
        destination.active_contract_id = Some(new_contract_id);
        destination
            .external_resource_quotes
            .push(offer.resource_commitment.clone());
        destination
            .coach_relationships
            .insert(coach_id.clone(), offer.total_fit);
        push_program_history(
            destination,
            season,
            day,
            "coach-arrived-carousel",
            Some(coach_id.clone()),
            old_program_id,
            vec![
                format!("Accepted offer {offer_id} with fit {}.", offer.total_fit),
                "Contract, resources, and relationship context moved without rewriting history."
                    .to_owned(),
            ],
        )?;
        self.coach_security
            .insert(coach_id, offer.contract.baseline_job_security);
        if self.control.mode == DynastyMode::CoachCareer
            && self.control.user_coach_id.as_deref() == Some(&offer.coach_id)
        {
            self.control.anchor_program_id = destination_id.clone();
            if let Some(context) = &mut self.production_context {
                context.controlled_program_id = destination_id;
                context.payload_hash = production_context_payload_hash(context);
            }
        }
        self.job_offers
            .get_mut(offer_id)
            .expect("offer checked above")
            .status = JobOfferStatus::Accepted;
        for (other_offer_id, other_offer) in &mut self.job_offers {
            if other_offer_id != offer_id
                && other_offer.status == JobOfferStatus::Open
                && (other_offer.coach_id == offer.coach_id
                    || other_offer.program_id == offer.program_id)
            {
                other_offer.status = JobOfferStatus::Declined;
            }
        }
        Ok(())
    }

    fn resolve_carousel_decision(
        &mut self,
        offer_id: &str,
    ) -> Result<CarouselDecision, ProgramsError> {
        let offer = self
            .job_offers
            .get(offer_id)
            .cloned()
            .ok_or_else(|| ProgramsError::JobOfferNotFound(offer_id.to_owned()))?;
        if offer.status != JobOfferStatus::Open {
            return Err(ProgramsError::InvalidTransition(
                "carousel can resolve only an open offer".to_owned(),
            ));
        }
        if self.control.mode == DynastyMode::CoachCareer
            && self.control.user_coach_id.as_deref() == Some(&offer.coach_id)
        {
            return Err(ProgramsError::AuthorityDenied(
                "Coach Career user offers require an explicit user acceptance decision".to_owned(),
            ));
        }
        if offer.valid_through_day < self.day {
            return Err(ProgramsError::DeadlineViolation(
                "job offer expired before carousel resolution".to_owned(),
            ));
        }
        let roll = deterministic_roll(self.seed, self.day, offer_id, "job-carousel", 10_000);
        let accepted = roll < offer.interest_probability_basis_points;
        if accepted {
            self.accept_job_offer(offer_id)?;
        } else {
            self.job_offers
                .get_mut(offer_id)
                .expect("offer checked above")
                .status = JobOfferStatus::Declined;
            let season = self.season;
            let day = self.day;
            let destination = self.program_mut(&offer.program_id)?;
            push_program_history(
                destination,
                season,
                day,
                "coach-declined-carousel",
                Some(offer.coach_id.clone()),
                None,
                vec![format!(
                    "Offer {offer_id} was declined by the deterministic carousel."
                )],
            )?;
        }
        Ok(CarouselDecision {
            offer_id: offer_id.to_owned(),
            accepted,
            probability_basis_points: offer.interest_probability_basis_points,
            deterministic_roll: roll,
            factors: offer.factors,
        })
    }

    fn advance_to_day(&mut self, day: Day) -> Result<(), ProgramsError> {
        if day < self.day {
            return Err(ProgramsError::InvalidTransition(
                "institutional calendar cannot move backward".to_owned(),
            ));
        }
        self.day = day;
        for offer in self.job_offers.values_mut() {
            if offer.status == JobOfferStatus::Open && offer.valid_through_day < day {
                offer.status = JobOfferStatus::Expired;
            }
        }
        Ok(())
    }

    fn require_anchor_for_program_user(
        &self,
        actor: AuthorityActor,
        program_id: &str,
    ) -> Result<(), ProgramsError> {
        if self.control.mode == DynastyMode::Program
            && actor == AuthorityActor::User
            && self.control.anchor_program_id != program_id
        {
            return Err(ProgramsError::AuthorityDenied(
                "Program Mode user authority is limited to the permanently anchored institution"
                    .to_owned(),
            ));
        }
        Ok(())
    }

    fn program(&self, program_id: &str) -> Result<&ProgramInstitution, ProgramsError> {
        self.programs
            .get(program_id)
            .ok_or_else(|| ProgramsError::ProgramNotFound(program_id.to_owned()))
    }

    fn program_mut(&mut self, program_id: &str) -> Result<&mut ProgramInstitution, ProgramsError> {
        self.programs
            .get_mut(program_id)
            .ok_or_else(|| ProgramsError::ProgramNotFound(program_id.to_owned()))
    }

    fn coach(&self, coach_id: &str) -> Result<&CoachProfile, ProgramsError> {
        self.coaches
            .get(coach_id)
            .ok_or_else(|| ProgramsError::CoachNotFound(coach_id.to_owned()))
    }

    fn coach_mut(&mut self, coach_id: &str) -> Result<&mut CoachProfile, ProgramsError> {
        self.coaches
            .get_mut(coach_id)
            .ok_or_else(|| ProgramsError::CoachNotFound(coach_id.to_owned()))
    }
}

fn require_authority(
    mode: DynastyMode,
    actor: AuthorityActor,
    action: AuthorityAction,
) -> Result<AuthorityDecision, ProgramsError> {
    let decision = authority_decision(mode, actor, action);
    if decision.allowed {
        Ok(decision)
    } else {
        Err(ProgramsError::AuthorityDenied(decision.explanation))
    }
}

fn receipt_result_matches_action(
    state: &ProgramsState,
    action: &ProgramsAction,
    result: &ProgramsActionResult,
) -> bool {
    match (action, result) {
        (ProgramsAction::AddProgram { program, .. }, ProgramsActionResult::Applied) => {
            state.programs.get(&program.id).is_some_and(|current| {
                current.schema_version == program.schema_version
                    && current.id == program.id
                    && current.region == program.region
                    && current.preferred_style == program.preferred_style
            })
        }
        (ProgramsAction::AddCoach { coach, .. }, ProgramsActionResult::Applied) => {
            state.coaches.get(&coach.id).is_some_and(|current| {
                current.schema_version == coach.schema_version
                    && current.id == coach.id
                    && current.abilities == coach.abilities
                    && current.reputation == coach.reputation
                    && current.donor_reputation == coach.donor_reputation
                    && current.preferred_style == coach.preferred_style
                    && current.preferred_region == coach.preferred_region
            })
        }
        (
            ProgramsAction::EmployCoach {
                actor, contract, ..
            },
            ProgramsActionResult::Applied,
        ) => {
            authority_decision(state.control.mode, *actor, AuthorityAction::HireHeadCoach).allowed
                && (*actor != AuthorityActor::User
                    || state.control.mode != DynastyMode::Program
                    || state.control.anchor_program_id == contract.program_id)
                && state
                    .contracts
                    .get(&contract.id)
                    .is_some_and(|current| contract_identity_and_terms_match(current, contract))
                && state.coaches.get(&contract.coach_id).is_some_and(|coach| {
                    coach
                        .career_history
                        .iter()
                        .any(|entry| entry.contract_id == contract.id)
                })
        }
        (
            ProgramsAction::StartFacilityProject { actor, project, .. },
            ProgramsActionResult::Applied,
        ) => {
            authority_decision(
                state.control.mode,
                *actor,
                AuthorityAction::StartCapitalProject,
            )
            .allowed
                && (*actor != AuthorityActor::User
                    || state.control.mode != DynastyMode::Program
                    || state.control.anchor_program_id == project.program_id)
                && state
                    .programs
                    .get(&project.program_id)
                    .and_then(|program| program.projects.get(&project.id))
                    .is_some_and(|current| {
                        current.program_id == project.program_id
                            && current.category == project.category
                            && current.from_level == project.from_level
                            && current.target_level == project.target_level
                            && current.authorization == project.authorization
                            && current.minimum_stage_days == project.minimum_stage_days
                    })
        }
        (
            ProgramsAction::AdvanceFacilityProject {
                program_id,
                project_id,
                ..
            },
            ProgramsActionResult::Applied,
        ) => state
            .programs
            .get(program_id)
            .and_then(|program| program.projects.get(project_id))
            .is_some_and(|project| project.history.len() >= 2),
        (
            ProgramsAction::SubmitBoosterRequest { actor, request, .. },
            ProgramsActionResult::Applied,
        ) => {
            authority_decision(
                state.control.mode,
                *actor,
                AuthorityAction::RequestInstitutionalResources,
            )
            .allowed
                && (*actor != AuthorityActor::User
                    || state.control.mode != DynastyMode::Program
                    || state.control.anchor_program_id == request.program_id)
                && (state.control.mode != DynastyMode::CoachCareer
                    || *actor != AuthorityActor::User
                    || request.requesting_coach_id == state.control.user_coach_id)
                && state
                    .programs
                    .get(&request.program_id)
                    .and_then(|program| program.booster_requests.get(&request.id))
                    .is_some_and(|record| record.request == *request)
        }
        (
            ProgramsAction::FireCoach {
                actor,
                program_id,
                reason,
                ..
            },
            ProgramsActionResult::Applied,
        ) => {
            authority_decision(state.control.mode, *actor, AuthorityAction::FireHeadCoach).allowed
                && (*actor != AuthorityActor::User
                    || state.control.mode != DynastyMode::Program
                    || state.control.anchor_program_id == *program_id)
                && state.programs.get(program_id).is_some_and(|program| {
                    program.history.iter().any(|entry| {
                        entry.event == "head-coach-fired"
                            && entry
                                .explanations
                                .first()
                                .is_some_and(|value| value == reason)
                    })
                })
        }
        (
            ProgramsAction::AcceptJobOffer {
                actor, offer_id, ..
            },
            ProgramsActionResult::Applied,
        ) => {
            *actor == AuthorityActor::User
                && state.control.mode == DynastyMode::CoachCareer
                && state.job_offers.get(offer_id).is_some_and(|offer| {
                    offer.status == JobOfferStatus::Accepted
                        && state.control.user_coach_id.as_deref() == Some(offer.coach_id.as_str())
                })
        }
        (ProgramsAction::AdvanceToDay { day, .. }, ProgramsActionResult::Applied) => {
            state.day >= *day
        }
        (
            ProgramsAction::ResolveBoosterRequest {
                program_id,
                request_id,
                ..
            },
            ProgramsActionResult::Booster(resolution),
        ) => {
            state
                .programs
                .get(program_id)
                .and_then(|program| program.booster_requests.get(request_id))
                .and_then(|record| record.resolution.as_ref())
                == Some(resolution)
        }
        (
            ProgramsAction::EvaluateSeason {
                program_id,
                outcome,
                base_plan_quality,
                user_override,
                ..
            },
            ProgramsActionResult::Season {
                security,
                execution,
            },
        ) => state
            .programs
            .get(program_id)
            .and_then(|program| program.season_evaluations.get(&outcome.season))
            .is_some_and(|record| {
                record.outcome == *outcome
                    && record.base_plan_quality == *base_plan_quality
                    && record.user_override == *user_override
                    && record.security == *security
                    && record.execution == *execution
            }),
        (ProgramsAction::CreateJobOffer { input, .. }, ProgramsActionResult::JobOffer(offer)) => {
            state
                .coaches
                .get(&input.coach_id)
                .zip(state.programs.get(&input.program_id))
                .and_then(|(coach, program)| job_offer_from_input(input, coach, program).ok())
                .is_some_and(|expected| expected == *offer)
                && state
                    .job_offers
                    .get(&input.offer_id)
                    .is_some_and(|current| job_offer_terms_match(current, offer))
        }
        (
            ProgramsAction::ResolveCarouselDecision { offer_id, .. },
            ProgramsActionResult::Carousel(decision),
        ) => {
            decision.offer_id == *offer_id
                && state.job_offers.get(offer_id).is_some_and(|offer| {
                    let decision_day = carousel_decision_day(state, offer, decision.accepted);
                    decision.probability_basis_points == offer.interest_probability_basis_points
                        && decision.factors == offer.factors
                        && decision_day.is_some_and(|day| {
                            decision.deterministic_roll
                                == deterministic_roll(
                                    state.seed,
                                    day,
                                    offer_id,
                                    "job-carousel",
                                    10_000,
                                )
                                && decision.accepted
                                    == (decision.deterministic_roll
                                        < decision.probability_basis_points)
                        })
                        && offer.status
                            == if decision.accepted {
                                JobOfferStatus::Accepted
                            } else {
                                JobOfferStatus::Declined
                            }
                })
        }
        _ => false,
    }
}

fn carousel_decision_day(state: &ProgramsState, offer: &JobOffer, accepted: bool) -> Option<Day> {
    let expected_event = if accepted {
        "coach-arrived-carousel"
    } else {
        "coach-declined-carousel"
    };
    state.programs.get(&offer.program_id).and_then(|program| {
        program.history.iter().rev().find_map(|entry| {
            (entry.event == expected_event
                && entry.coach_id.as_deref() == Some(offer.coach_id.as_str())
                && entry
                    .explanations
                    .iter()
                    .any(|explanation| explanation.contains(&offer.id)))
            .then_some(entry.day)
        })
    })
}

fn job_offer_terms_match(left: &JobOffer, right: &JobOffer) -> bool {
    left.schema_version == right.schema_version
        && left.id == right.id
        && left.coach_id == right.coach_id
        && left.program_id == right.program_id
        && left.contract == right.contract
        && left.resource_commitment == right.resource_commitment
        && left.total_fit == right.total_fit
        && left.interest_probability_basis_points == right.interest_probability_basis_points
        && left.valid_through_day == right.valid_through_day
        && left.factors == right.factors
}

fn validate_schema(actual: u16) -> Result<(), ProgramsError> {
    if actual == PROGRAMS_SCHEMA_VERSION {
        Ok(())
    } else {
        Err(ProgramsError::SchemaMismatch {
            expected: PROGRAMS_SCHEMA_VERSION,
            actual,
        })
    }
}

fn validate_program(
    program: &ProgramInstitution,
    state: &ProgramsState,
) -> Result<(), ProgramsError> {
    validate_program_standalone(program, state.season, state.day)?;
    for record in program.booster_requests.values() {
        validate_booster_record_semantics(&program.id, record, state)?;
    }
    match (&program.head_coach_id, &program.active_contract_id) {
        (None, None) => {}
        (Some(coach_id), Some(contract_id)) => {
            let coach = state.coaches.get(coach_id).ok_or_else(|| {
                invalid(format!("program {} references missing coach", program.id))
            })?;
            let contract = state.contracts.get(contract_id).ok_or_else(|| {
                invalid(format!(
                    "program {} references missing contract",
                    program.id
                ))
            })?;
            if coach.current_program_id.as_deref() != Some(&program.id)
                || contract.coach_id != *coach_id
                || contract.program_id != program.id
                || contract.status != CoachContractStatus::Active
            {
                return Err(invalid(format!(
                    "program {} head-coach authority is inconsistent",
                    program.id
                )));
            }
        }
        _ => {
            return Err(invalid(format!(
                "program {} must pair head coach and active contract",
                program.id
            )));
        }
    }
    for (season, evaluation) in &program.season_evaluations {
        if *season != evaluation.season
            || *season != evaluation.outcome.season
            || *season != evaluation.security.season
            || evaluation.base_plan_quality > 1_000
            || evaluation.security.program_id != program.id
            || evaluation.execution.program_id != program.id
            || evaluation.security.coach_id != evaluation.execution.coach_id
            || !state.coaches.contains_key(&evaluation.security.coach_id)
        {
            return Err(invalid(format!(
                "program {} has an inconsistent canonical season evaluation",
                program.id
            )));
        }
        validate_season_outcome(&evaluation.outcome)?;
        validate_season_evaluation_semantics(program, evaluation, state)?;
    }
    for entry in &program.history {
        if entry
            .coach_id
            .as_ref()
            .is_some_and(|coach_id| !state.coaches.contains_key(coach_id))
            || entry
                .counterparty_program_id
                .as_ref()
                .is_some_and(|program_id| !state.programs.contains_key(program_id))
        {
            return Err(invalid(format!(
                "program {} history references an unknown entity",
                program.id
            )));
        }
    }
    if program
        .coach_relationships
        .keys()
        .any(|coach_id| !state.coaches.contains_key(coach_id))
    {
        return Err(invalid(format!(
            "program {} relationship history references an unknown coach",
            program.id
        )));
    }
    Ok(())
}

fn validate_program_standalone(
    program: &ProgramInstitution,
    current_season: Season,
    current_day: Day,
) -> Result<(), ProgramsError> {
    validate_schema(program.schema_version)?;
    if program.id.is_empty() || program.region.is_empty() || program.preferred_style.is_empty() {
        return Err(invalid(
            "program identity, region, and style must be non-empty",
        ));
    }
    validate_reputation(&program.reputation)?;
    if program.facilities.len() != crate::models::FacilityCategory::ALL.len()
        || crate::models::FacilityCategory::ALL
            .iter()
            .any(|category| !program.facilities.contains_key(category))
    {
        return Err(invalid(format!(
            "program {} must define every facility category exactly once",
            program.id
        )));
    }
    for (category, facility) in &program.facilities {
        if category != &facility.category
            || facility.level > 10
            || facility.condition > 1_000
            || facility.annual_operating_cost_quote < 0
        {
            return Err(invalid(format!(
                "program {} has an invalid facility",
                program.id
            )));
        }
    }
    let mut project_quote_ids = BTreeSet::new();
    let mut active_project_categories = BTreeSet::new();
    for (project_id, project) in &program.projects {
        if project_id != &project.id || project.program_id != program.id {
            return Err(invalid("facility project map identity is invalid"));
        }
        validate_project(project, current_day)?;
        let facility = program
            .facilities
            .get(&project.category)
            .ok_or_else(|| invalid("project category has no facility"))?;
        if !project_quote_ids.insert(project.authorization.source_quote_id.as_str()) {
            return Err(invalid(
                "one facility authorization quote cannot back multiple projects",
            ));
        }
        if matches!(project.stage, ProjectStage::Completed) && facility.level < project.target_level
        {
            return Err(invalid(
                "completed facility project did not update its category level",
            ));
        }
        if !matches!(
            project.stage,
            ProjectStage::Completed | ProjectStage::Cancelled
        ) {
            if !active_project_categories.insert(project.category) {
                return Err(invalid(
                    "a facility category cannot have multiple active projects",
                ));
            }
            if facility.level != project.from_level {
                return Err(invalid(
                    "an active facility project must begin at the current category level",
                ));
            }
        }
    }
    let mut maintenance_days = BTreeSet::new();
    let mut latest_maintenance = BTreeMap::<FacilityCategory, &FacilityMaintenanceRecord>::new();
    for (maintenance_id, maintenance) in &program.facility_maintenance {
        if maintenance_id != &maintenance.id || maintenance.program_id != program.id {
            return Err(invalid("facility maintenance map identity is invalid"));
        }
        validate_facility_maintenance(maintenance, current_season, current_day)?;
        if !maintenance_days.insert((
            maintenance.category,
            maintenance.season,
            maintenance.completed_day,
        )) {
            return Err(invalid(
                "a facility category can have only one maintenance lifecycle per day",
            ));
        }
        let facility = program
            .facilities
            .get(&maintenance.category)
            .ok_or_else(|| invalid("maintenance category has no facility"))?;
        if facility.level < maintenance.facility_level {
            return Err(invalid(
                "facility level regressed below its maintenance witness",
            ));
        }
        let replace_latest = latest_maintenance
            .get(&maintenance.category)
            .is_none_or(|latest| {
                (
                    maintenance.season,
                    maintenance.completed_day,
                    maintenance.id.as_str(),
                ) > (latest.season, latest.completed_day, latest.id.as_str())
            });
        if replace_latest {
            latest_maintenance.insert(maintenance.category, maintenance);
        }
        let expected_explanations = vec![
            format!(
                "Maintenance {} restored {} condition points in {:?}.",
                maintenance.id, maintenance.condition_restored, maintenance.category
            ),
            format!(
                "External quote {} authorized {} cents and is now consumed.",
                maintenance.authorization.source_quote_id, maintenance.authorization.amount
            ),
            format!("Facility level remained {}.", maintenance.facility_level),
        ];
        if !program.history.iter().any(|entry| {
            entry.season == maintenance.season
                && entry.day == maintenance.completed_day
                && entry.event == "facility-maintenance-completed"
                && entry.explanations == expected_explanations
        }) {
            return Err(invalid(
                "facility maintenance lacks its durable program history record",
            ));
        }
    }
    for (category, maintenance) in latest_maintenance {
        let facility = &program.facilities[&category];
        if facility.level == maintenance.facility_level
            && facility.condition != maintenance.condition_after
        {
            return Err(invalid(
                "current facility condition does not continue its latest maintenance lifecycle",
            ));
        }
    }
    for (request_id, record) in &program.booster_requests {
        if request_id != &record.request.id || record.request.program_id != program.id {
            return Err(invalid("booster request map identity is invalid"));
        }
        validate_booster_record(record)?;
        if record
            .expectation_outcome
            .as_ref()
            .is_some_and(|outcome| outcome.season > current_season)
        {
            return Err(invalid("booster expectation outcome is future dated"));
        }
    }
    if program.season_evaluations.contains_key(&current_season)
        && program.booster_requests.values().any(|record| {
            matches!(
                record.status,
                BoosterRequestStatus::Funded | BoosterRequestStatus::PartiallyFunded
            ) && record.expectation_outcome.is_none()
        })
    {
        return Err(invalid(
            "funded booster promises must settle with the canonical season evaluation",
        ));
    }
    if program
        .coach_relationships
        .values()
        .any(|value| *value > 1_000)
    {
        return Err(invalid("coach relationships must be in 0..=1000"));
    }
    let mut external_quote_ids = BTreeSet::new();
    for quote in &program.external_resource_quotes {
        validate_quote(quote)?;
        if !external_quote_ids.insert(quote.source_quote_id.as_str()) {
            return Err(invalid("external resource quote identity is duplicated"));
        }
    }
    if program
        .season_evaluations
        .keys()
        .any(|season| *season > current_season)
    {
        return Err(invalid("canonical season evaluation is future dated"));
    }
    validate_program_history(&program.history, current_season, current_day)
}

fn validate_reputation(reputation: &crate::models::ProgramReputation) -> Result<(), ProgramsError> {
    if reputation.historical_prestige > 1_000
        || reputation.momentum < -1_000
        || reputation.momentum > 1_000
        || reputation.donor_confidence > 1_000
        || reputation.institutional_reputation > 1_000
        || reputation.financial_consequence_points > 1_000
    {
        return Err(invalid("program reputation scores are out of range"));
    }
    Ok(())
}

fn validate_facility_maintenance(
    maintenance: &FacilityMaintenanceRecord,
    current_season: Season,
    current_day: Day,
) -> Result<(), ProgramsError> {
    validate_schema(maintenance.schema_version)?;
    validate_quote(&maintenance.authorization)?;
    let expected_restoration = facility_maintenance_restoration(
        maintenance.authorization.amount,
        maintenance.source_operating_cost_quote,
        maintenance.condition_before,
    )?;
    if maintenance.id.is_empty()
        || maintenance.action_id.is_empty()
        || maintenance.program_id.is_empty()
        || maintenance.facility_level > 10
        || maintenance.condition_after > 1_000
        || maintenance.condition_restored != expected_restoration
        || maintenance.condition_after
            != maintenance
                .condition_before
                .checked_add(maintenance.condition_restored)
                .ok_or_else(|| invalid("facility maintenance condition overflow"))?
        || maintenance.authorization.purpose != "facility-maintenance"
        || maintenance.authorization.valid_through_day < maintenance.started_day
        || maintenance.started_day > maintenance.completed_day
        || maintenance.season > current_season
        || maintenance.season == current_season && maintenance.completed_day > current_day
        || maintenance.history.len() != 2
    {
        return Err(invalid("facility maintenance lifecycle is malformed"));
    }
    for (index, entry) in maintenance.history.iter().enumerate() {
        let expected_stage = if index == 0 {
            FacilityMaintenanceStage::Authorized
        } else {
            FacilityMaintenanceStage::Completed
        };
        let expected_day = if index == 0 {
            maintenance.started_day
        } else {
            maintenance.completed_day
        };
        let expected_explanation = if index == 0 {
            "External resource authorization was authenticated and consumed once.".to_owned()
        } else {
            format!(
                "Deterministic maintenance restored condition from {} to {} without changing facility level {}.",
                maintenance.condition_before,
                maintenance.condition_after,
                maintenance.facility_level
            )
        };
        if usize::try_from(entry.sequence).ok() != Some(index)
            || entry.season != maintenance.season
            || entry.day != expected_day
            || entry.stage != expected_stage
            || entry.explanation != expected_explanation
        {
            return Err(invalid(
                "facility maintenance history is not a canonical authorized-to-completed lifecycle",
            ));
        }
    }
    Ok(())
}

fn validate_project(project: &FacilityProject, current_day: Day) -> Result<(), ProgramsError> {
    validate_schema(project.schema_version)?;
    validate_quote(&project.authorization)?;
    if project.id.is_empty()
        || project.program_id.is_empty()
        || project.target_level <= project.from_level
        || project.target_level > 10
        || project.minimum_stage_days == 0
        || project.stage_started_day > current_day
        || project.history.is_empty()
    {
        return Err(invalid("facility project is malformed"));
    }
    let last_carry_forward = project.history.iter().rposition(is_project_carry_forward);
    let mut prior_day = None;
    let mut prior_stage = None;
    for (index, entry) in project.history.iter().enumerate() {
        if is_project_carry_forward(entry) {
            if index == 0
                || usize::try_from(entry.sequence).ok() != Some(index)
                || entry.day != 0
                || entry.explanation.is_empty()
                || prior_stage != Some(entry.stage)
            {
                return Err(invalid(
                    "facility project carry-forward marker is malformed",
                ));
            }
            prior_day = Some(0);
            continue;
        }
        if usize::try_from(entry.sequence).ok() != Some(index)
            || last_carry_forward.is_none_or(|carry_index| index > carry_index)
                && entry.day > current_day
            || entry.explanation.is_empty()
            || prior_day.is_some_and(|day| entry.day < day)
        {
            return Err(invalid("facility project history is malformed"));
        }
        let expected_stage = match prior_stage {
            None => ProjectStage::Planning,
            Some(ProjectStage::Planning) => ProjectStage::Fundraising,
            Some(ProjectStage::Fundraising) => ProjectStage::Construction,
            Some(ProjectStage::Construction) => ProjectStage::Commissioning,
            Some(ProjectStage::Commissioning) => ProjectStage::Completed,
            Some(ProjectStage::Completed | ProjectStage::Cancelled) => {
                return Err(invalid("terminal facility project has later history"));
            }
        };
        if entry.stage != expected_stage && entry.stage != ProjectStage::Cancelled {
            return Err(invalid(
                "facility project history skips or reverses a stage",
            ));
        }
        if let Some(previous_day) = prior_day {
            let earliest = previous_day
                .checked_add(project.minimum_stage_days)
                .ok_or_else(|| invalid("facility project gate date overflow"))?;
            if entry.day < earliest {
                return Err(invalid(
                    "facility project history violates its minimum stage duration",
                ));
            }
        }
        prior_day = Some(entry.day);
        prior_stage = Some(entry.stage);
    }
    if project.history.last().map(|entry| entry.stage) != Some(project.stage)
        || project.history.last().map(|entry| entry.day) != Some(project.stage_started_day)
    {
        return Err(invalid(
            "facility project stage and start day must match its last history entry",
        ));
    }
    Ok(())
}

fn is_project_carry_forward(entry: &ProjectHistoryEntry) -> bool {
    entry.explanation.starts_with(PROJECT_CARRY_FORWARD_PREFIX)
}

fn validate_booster_request(request: &BoosterRequest) -> Result<(), ProgramsError> {
    validate_schema(request.schema_version)?;
    if request.id.is_empty()
        || request.program_id.is_empty()
        || request.requested_amount <= 0
        || request.coach_credibility > 1_000
        || !(25..=99).contains(&request.fundraising_ability)
        || request.estimated_probability_low_basis_points
            > request.estimated_probability_high_basis_points
        || request.estimated_probability_high_basis_points > 10_000
        || request.resolution_day < request.submitted_day
    {
        return Err(invalid("booster request is malformed"));
    }
    validate_expectation(&request.expectation)
}

fn validate_booster_record(record: &BoosterRequestRecord) -> Result<(), ProgramsError> {
    validate_booster_request(&record.request)?;
    if let Some(resolution) = &record.resolution {
        validate_quote(&resolution.authorized_support)?;
        if resolution.explanations.is_empty()
            || resolution
                .explanations
                .iter()
                .any(|entry| entry.factor.is_empty() || entry.explanation.trim().is_empty())
        {
            return Err(invalid("booster resolution explanations are malformed"));
        }
    }
    match record.status {
        BoosterRequestStatus::Pending => {
            if record.support_quote.is_some()
                || record.resolution.is_some()
                || record.expectation_outcome.is_some()
            {
                return Err(invalid("pending booster request contains a resolution"));
            }
        }
        BoosterRequestStatus::Funded | BoosterRequestStatus::PartiallyFunded => {
            let quote = record
                .support_quote
                .as_ref()
                .ok_or_else(|| invalid("funded request lacks a support quote"))?;
            let resolution = record
                .resolution
                .as_ref()
                .ok_or_else(|| invalid("funded request lacks a resolution"))?;
            validate_quote(quote)?;
            if quote.amount <= 0
                || resolution.status != record.status
                || resolution.authorized_support != *quote
            {
                return Err(invalid("funded booster resolution is inconsistent"));
            }
        }
        BoosterRequestStatus::Declined => {
            let resolution = record
                .resolution
                .as_ref()
                .ok_or_else(|| invalid("declined request lacks a resolution"))?;
            if record.support_quote.is_some()
                || resolution.status != BoosterRequestStatus::Declined
                || resolution.authorized_support.amount != 0
                || record.expectation_outcome.is_some()
            {
                return Err(invalid("declined booster resolution is inconsistent"));
            }
        }
    }
    if let Some(resolution) = &record.resolution
        && (resolution.request_id != record.request.id
            || resolution.probability_basis_points > 10_000
            || resolution.deterministic_roll >= 10_000)
    {
        return Err(invalid("booster resolution metadata is malformed"));
    }
    if let Some(outcome) = &record.expectation_outcome
        && (outcome.explanation.is_empty()
            || (outcome.met
                && (outcome.job_security_contribution != 0
                    || outcome.donor_confidence_contribution != 0))
            || (!outcome.met
                && (outcome.job_security_contribution >= 0
                    || outcome.donor_confidence_contribution >= 0)))
    {
        return Err(invalid(
            "booster expectation outcome is malformed or has the wrong consequence direction",
        ));
    }
    Ok(())
}

fn validate_booster_record_semantics(
    program_id: &str,
    record: &BoosterRequestRecord,
    state: &ProgramsState,
) -> Result<(), ProgramsError> {
    let Some(resolution) = &record.resolution else {
        return Ok(());
    };
    let program = &state.programs[program_id];
    let donor_confidence = program
        .season_evaluations
        .values()
        .next()
        .map_or(program.reputation.donor_confidence, |evaluation| {
            evaluation.security.donor_confidence_before
        });
    let resolution_day = Day::try_from(resolution.authorized_support.source_revision)
        .map_err(|_| invalid("booster resolution source revision is not a valid day"))?;
    let probability = booster_probability(donor_confidence, &record.request);
    let roll = deterministic_roll(
        state.seed,
        resolution_day,
        &format!("{program_id}\0{}", record.request.id),
        "booster-resolution",
        10_000,
    );
    let expected_status = if roll < probability {
        BoosterRequestStatus::Funded
    } else if roll < probability.saturating_add(1_000).min(10_000) {
        BoosterRequestStatus::PartiallyFunded
    } else {
        BoosterRequestStatus::Declined
    };
    let expected_amount = match expected_status {
        BoosterRequestStatus::Funded => record.request.requested_amount,
        BoosterRequestStatus::PartiallyFunded => record.request.requested_amount / 2,
        BoosterRequestStatus::Declined | BoosterRequestStatus::Pending => 0,
    };
    let expected_validity = resolution_day
        .checked_add(365)
        .ok_or_else(|| invalid("booster resolution validity date overflow"))?;
    let quote = &resolution.authorized_support;
    if resolution_day < record.request.resolution_day
        || resolution_day > state.day
        || resolution.status != expected_status
        || record.status != expected_status
        || resolution.probability_basis_points != probability
        || resolution.deterministic_roll != roll
        || quote.source_quote_id != format!("booster:{program_id}:{}", record.request.id)
        || quote.amount != expected_amount
        || quote.purpose != format!("{:?}", record.request.purpose)
        || quote.valid_through_day != expected_validity
        || resolution.explanations != booster_resolution_factors(donor_confidence, &record.request)
    {
        return Err(invalid(
            "booster resolution does not match its deterministic authoritative inputs",
        ));
    }

    if let Some(outcome) = &record.expectation_outcome {
        let evaluation = program
            .season_evaluations
            .get(&outcome.season)
            .ok_or_else(|| invalid("booster promise settled without a season evaluation"))?;
        let expected = booster_expectation_outcome(record, &evaluation.outcome)?;
        if *outcome != expected {
            return Err(invalid(
                "booster promise outcome does not match its canonical season result",
            ));
        }
    }
    Ok(())
}

fn booster_expectation_outcome(
    record: &BoosterRequestRecord,
    outcome: &SeasonOutcome,
) -> Result<BoosterExpectationOutcome, ProgramsError> {
    let support_quote = record
        .support_quote
        .as_ref()
        .ok_or_else(|| invalid("settled booster promise lacks funded support"))?;
    if expectation_met(&record.request.expectation, outcome) {
        return Ok(BoosterExpectationOutcome {
            season: outcome.season,
            met: true,
            job_security_contribution: 0,
            donor_confidence_contribution: 0,
            explanation: "The result attached to this funded booster request was fulfilled."
                .to_owned(),
        });
    }
    let cost_weight = i32::try_from(support_quote.amount / 25_000_000)
        .unwrap_or(i32::MAX)
        .min(20);
    let penalty = 8 + i32::from(record.request.expectation.promise_weight) / 20 + cost_weight;
    Ok(BoosterExpectationOutcome {
        season: outcome.season,
        met: false,
        job_security_contribution: -penalty,
        donor_confidence_contribution: -(10
            + i32::from(record.request.expectation.promise_weight) / 25),
        explanation: "Funded exceptional support carried a result expectation that was not fulfilled; the consequence is assessed once for its canonical season.".to_owned(),
    })
}

fn validate_coach(coach: &CoachProfile, state: &ProgramsState) -> Result<(), ProgramsError> {
    validate_coach_standalone(coach)?;
    if let Some(program_id) = &coach.current_program_id {
        let program = state
            .programs
            .get(program_id)
            .ok_or_else(|| invalid(format!("coach {} references missing program", coach.id)))?;
        if program.head_coach_id.as_deref() != Some(&coach.id) {
            return Err(invalid(format!(
                "coach {} employment is not reciprocal",
                coach.id
            )));
        }
    }
    let open_histories = coach
        .career_history
        .iter()
        .filter(|entry| entry.end_season.is_none())
        .count();
    if usize::from(coach.current_program_id.is_some()) != open_histories {
        return Err(invalid(format!(
            "coach {} current job and career history disagree",
            coach.id
        )));
    }
    for entry in &coach.career_history {
        let program = state.programs.get(&entry.program_id).ok_or_else(|| {
            invalid(format!(
                "coach {} history references a missing program",
                coach.id
            ))
        })?;
        let contract = state.contracts.get(&entry.contract_id).ok_or_else(|| {
            invalid(format!(
                "coach {} history references a missing contract",
                coach.id
            ))
        })?;
        if contract.coach_id != coach.id || contract.program_id != program.id {
            return Err(invalid(format!(
                "coach {} career history does not match its contract",
                coach.id
            )));
        }
        match entry.end_season {
            None if contract.status != CoachContractStatus::Active => {
                return Err(invalid("open coach history requires an active contract"));
            }
            Some(_) if contract.status == CoachContractStatus::Active => {
                return Err(invalid(
                    "closed coach history cannot retain an active contract",
                ));
            }
            _ => {}
        }
        if entry.start_season > state.season
            || entry.end_season.is_some_and(|season| season > state.season)
        {
            return Err(invalid("coach career history cannot be future dated"));
        }
    }
    Ok(())
}

fn validate_coach_standalone(coach: &CoachProfile) -> Result<(), ProgramsError> {
    validate_schema(coach.schema_version)?;
    if coach.id.is_empty()
        || coach.preferred_style.is_empty()
        || coach.preferred_region.is_empty()
        || coach.reputation > 1_000
        || coach.donor_reputation > 1_000
    {
        return Err(invalid("coach profile is malformed"));
    }
    for ability in [
        coach.abilities.recruiting,
        coach.abilities.evaluation,
        coach.abilities.development,
        coach.abilities.offense,
        coach.abilities.defense,
        coach.abilities.game_management,
        coach.abilities.adaptability,
        coach.abilities.motivation_culture,
        coach.abilities.fundraising,
        coach.abilities.media_management,
    ] {
        if !(25..=99).contains(&ability) {
            return Err(invalid("coach abilities must be in 25..=99"));
        }
    }
    let mut previous_end = None;
    for (index, entry) in coach.career_history.iter().enumerate() {
        if usize::try_from(entry.sequence).ok() != Some(index)
            || entry.program_id.is_empty()
            || entry.contract_id.is_empty()
            || entry.end_season.is_some_and(|end| end < entry.start_season)
            || previous_end.is_some_and(|end| entry.start_season < end)
            || (entry.end_season.is_none() && entry.exit_reason.is_some())
            || (entry.end_season.is_some() && entry.exit_reason.is_none())
            || (entry.end_season.is_none() && index + 1 != coach.career_history.len())
        {
            return Err(invalid("coach career history is malformed"));
        }
        previous_end = entry.end_season;
    }
    Ok(())
}

fn validate_contract(contract: &CoachContract) -> Result<(), ProgramsError> {
    validate_schema(contract.schema_version)?;
    if contract.id.is_empty()
        || contract.coach_id.is_empty()
        || contract.program_id.is_empty()
        || contract.start_season < 1900
        || contract.term_years == 0
        || contract
            .start_season
            .checked_add(u16::from(contract.term_years))
            .is_none()
        || contract.annual_salary_quote < 0
        || contract.buyout_quote < 0
        || contract.baseline_job_security > 1_000
    {
        return Err(invalid("coach contract is malformed"));
    }
    for expectation in &contract.expectations {
        validate_expectation(expectation)?;
    }
    let mut quote_ids = BTreeSet::new();
    for quote in &contract.resource_commitments {
        validate_quote(quote)?;
        if !quote_ids.insert(quote.source_quote_id.as_str()) {
            return Err(invalid(
                "contract resource commitment quote identity is duplicated",
            ));
        }
    }
    Ok(())
}

fn validate_quote(quote: &ResourceAuthorizationQuote) -> Result<(), ProgramsError> {
    validate_schema(quote.schema_version)?;
    if quote.source_quote_id.is_empty()
        || !is_lower_hex_digest(&quote.source_state_digest)
        || !is_lower_hex_digest(&quote.payload_hash)
        || quote.payload_hash != resource_quote_payload_hash(quote)
        || quote.purpose.is_empty()
        || quote.amount < 0
    {
        return Err(invalid("resource authorization quote is malformed"));
    }
    Ok(())
}

fn validate_expectation(expectation: &AttachedExpectation) -> Result<(), ProgramsError> {
    if expectation.target == 0
        || expectation.promise_weight == 0
        || expectation.promise_weight > 1_000
        || expectation.explanation.is_empty()
        || matches!(
            expectation.metric,
            crate::models::ExpectationMetric::PostseasonRound
        ) && expectation.target > 10
        || matches!(
            expectation.metric,
            crate::models::ExpectationMetric::RecruitingClass
                | crate::models::ExpectationMetric::Retention
        ) && expectation.target > 1_000
    {
        return Err(invalid("attached expectation is malformed"));
    }
    Ok(())
}

fn validate_season_outcome(outcome: &SeasonOutcome) -> Result<(), ProgramsError> {
    let games = outcome
        .wins
        .checked_add(outcome.losses)
        .ok_or_else(|| invalid("season game total overflow"))?;
    if games == 0
        || outcome.postseason_round > 10
        || outcome.rivalry_wins.saturating_add(outcome.rivalry_losses) > games
        || outcome.recruiting_score > 1_000
        || outcome.retention_score > 1_000
        || outcome.development_score > 1_000
        || outcome.conduct_score > 1_000
        || outcome.financial_efficiency > 1_000
    {
        return Err(invalid("season outcome is malformed"));
    }
    Ok(())
}

fn validate_season_evaluation_semantics(
    program: &ProgramInstitution,
    evaluation: &SeasonEvaluationRecord,
    state: &ProgramsState,
) -> Result<(), ProgramsError> {
    let coach = &state.coaches[&evaluation.security.coach_id];
    let tactical_average = (u16::from(coach.abilities.offense)
        + u16::from(coach.abilities.defense)
        + u16::from(coach.abilities.game_management)
        + u16::from(coach.abilities.adaptability))
        / 4;
    let coach_contribution = (i32::from(tactical_average) - 50) * 3;
    let override_contribution = if evaluation.user_override { 20 } else { 0 };
    let expected_execution = ExecutionEvaluation {
        program_id: program.id.clone(),
        coach_id: coach.id.clone(),
        user_override: evaluation.user_override,
        base_plan_quality: evaluation.base_plan_quality,
        coach_execution_contribution: coach_contribution,
        override_contribution,
        resulting_execution_quality: clamp_score(
            i32::from(evaluation.base_plan_quality) + coach_contribution + override_contribution,
        ),
        factors: vec![
            factor(
                "head-coach-execution",
                coach_contribution,
                "Head-coach offense, defense, game management, and adaptability affect execution even when the user overrides basketball operations.",
            ),
            factor(
                "program-user-override",
                override_contribution,
                if evaluation.user_override {
                    "The Program Mode user supplied an override, but the employed coach still executes it."
                } else {
                    "The program delegated this plan without a user override."
                },
            ),
        ],
    };
    if evaluation.execution != expected_execution {
        return Err(invalid(
            "canonical season execution does not match authoritative coach inputs",
        ));
    }

    let matching_contracts = coach.career_history.iter().filter_map(|entry| {
        (entry.program_id == program.id
            && entry.start_season <= evaluation.season
            && entry.end_season.is_none_or(|end| end >= evaluation.season))
        .then(|| state.contracts.get(&entry.contract_id))
        .flatten()
    });
    if !matching_contracts
        .into_iter()
        .any(|contract| season_security_matches(program, evaluation, contract))
    {
        return Err(invalid(
            "canonical season security does not match authoritative contract and outcome inputs",
        ));
    }
    Ok(())
}

fn season_security_matches(
    program: &ProgramInstitution,
    evaluation: &SeasonEvaluationRecord,
    contract: &CoachContract,
) -> bool {
    let outcome = &evaluation.outcome;
    let expected_wins = contract
        .expectations
        .iter()
        .filter(|expectation| expectation.metric == crate::models::ExpectationMetric::Wins)
        .map(|expectation| expectation.target)
        .max()
        .unwrap_or(20);
    let expected_postseason = contract
        .expectations
        .iter()
        .filter(|expectation| {
            expectation.metric == crate::models::ExpectationMetric::PostseasonRound
        })
        .map(|expectation| expectation.target)
        .max()
        .unwrap_or(1);
    let win_delta = i32::from(outcome.wins) - i32::from(expected_wins);
    let postseason_delta = i32::from(outcome.postseason_round) - i32::from(expected_postseason);
    let rivalry_delta = i32::from(outcome.rivalry_wins) - i32::from(outcome.rivalry_losses);
    let Some(momentum_factor) = evaluation
        .security
        .factors
        .get(2)
        .filter(|entry| entry.factor == "multi-season-momentum")
        .map(|entry| entry.contribution)
    else {
        return false;
    };
    let momentum_change = (win_delta * 12 + postseason_delta * 25).clamp(-150, 150);
    let momentum_provenance_exists = (-1_000..=1_000).any(|before| {
        before / 40 == momentum_factor
            && clamp_momentum(before + momentum_change) == evaluation.security.momentum_after
    });
    let prestige_change =
        season_prestige_change(win_delta, postseason_delta, outcome.postseason_round);
    let prestige_provenance_exists = (0..=1_000)
        .any(|before| clamp_score(before + prestige_change) == evaluation.security.prestige_after);
    if !momentum_provenance_exists || !prestige_provenance_exists {
        return false;
    }
    let mut expected_factors = vec![
        factor(
            "results-versus-expectations",
            win_delta * 3,
            "Wins are compared with the explicit contract expectation.",
        ),
        factor(
            "postseason-versus-expectations",
            postseason_delta * 8,
            "Postseason advancement is compared with the contract milestone.",
        ),
        factor(
            "multi-season-momentum",
            momentum_factor,
            "Recent program momentum captures the multi-season direction.",
        ),
        factor(
            "rivalry-results",
            rivalry_delta * 4,
            "Rivalry wins and losses carry extra institutional weight.",
        ),
        factor(
            "recruiting-and-retention",
            (i32::from(outcome.recruiting_score) - 500) / 50
                + (i32::from(outcome.retention_score) - 500) / 50,
            "Recruiting and retention are evaluated independently of the win-loss record.",
        ),
        factor(
            "player-development",
            (i32::from(outcome.development_score) - 500) / 40,
            "Development progress affects the long-term coaching evaluation.",
        ),
        factor(
            "conduct",
            (i32::from(outcome.conduct_score) - 500) / 25,
            "Conduct carries a strong institutional consequence.",
        ),
        factor(
            "donor-confidence",
            (i32::from(evaluation.security.donor_confidence_before) - 500) / 50,
            "Current donor confidence affects the replacement appetite.",
        ),
        factor(
            "resource-efficiency",
            (i32::from(outcome.financial_efficiency) - 500) / 50,
            "Results are evaluated against the resources the coach received.",
        ),
        factor(
            "contract-and-replacement-cost",
            i32::try_from(contract.buyout_quote / 100_000_000)
                .unwrap_or(i32::MAX)
                .min(10),
            "The active buyout and replacement cost reduce the institution's appetite for a firing.",
        ),
    ];
    let mut booster_donor_penalty = 0_i32;
    for record in program.booster_requests.values() {
        if let Some(promise) = record
            .expectation_outcome
            .as_ref()
            .filter(|promise| promise.season == evaluation.season && !promise.met)
        {
            booster_donor_penalty =
                booster_donor_penalty.saturating_add(-promise.donor_confidence_contribution);
            expected_factors.push(factor(
                "booster-promise-underperformance",
                promise.job_security_contribution,
                "Extra booster support was attached to a result promise; missing it magnifies job-security damage and future donor reluctance.",
            ));
        }
    }
    let security = &evaluation.security;
    let security_change = expected_factors
        .iter()
        .map(|entry| entry.contribution)
        .sum::<i32>();
    let donor_performance_change = (win_delta * 3 + postseason_delta * 8).clamp(-30, 30);
    security.factors == expected_factors
        && security.security_after
            == clamp_score(i32::from(security.security_before) + security_change)
        && security.donor_confidence_after
            == clamp_score(
                i32::from(security.donor_confidence_before) + donor_performance_change
                    - booster_donor_penalty,
            )
        && security.coach_fire_recommended == (security.security_after <= 150)
        && !security.institution_fireable
        && security.donor_confidence_after == program.reputation.donor_confidence
        && security.prestige_after == program.reputation.historical_prestige
        && security.momentum_after == program.reputation.momentum
}

fn season_prestige_change(win_delta: i32, postseason_delta: i32, postseason_round: u16) -> i32 {
    let win_component = win_delta.clamp(-12, 12) * 2;
    let postseason_component = postseason_delta.clamp(-4, 5) * 4;
    let deep_run_bonus = match postseason_round {
        0..=2 => 0,
        3 => 5,
        4 => 9,
        5 => 14,
        _ => 20,
    };
    (win_component + postseason_component + deep_run_bonus).clamp(-35, 45)
}

fn validate_job_opportunity(input: &JobOpportunityInput) -> Result<(), ProgramsError> {
    if input.offer_id.is_empty()
        || input.coach_id.is_empty()
        || input.program_id.is_empty()
        || [
            input.style_fit,
            input.region_fit,
            input.program_reputation_fit,
            input.coach_interest,
            input.cost_fit,
        ]
        .iter()
        .any(|score| *score > 1_000)
        || input.contract.status != CoachContractStatus::Offered
        || input.valid_through_day > input.resource_commitment.valid_through_day
    {
        return Err(invalid("job opportunity is malformed"));
    }
    validate_contract(&input.contract)?;
    validate_quote(&input.resource_commitment)
}

fn job_offer_from_input(
    input: &JobOpportunityInput,
    coach: &CoachProfile,
    program: &ProgramInstitution,
) -> Result<JobOffer, ProgramsError> {
    let style_match = if coach.preferred_style == program.preferred_style {
        1_000
    } else {
        input.style_fit
    };
    let region_match = if coach.preferred_region == program.region {
        1_000
    } else {
        input.region_fit
    };
    let total_fit = average_scores(&[
        style_match,
        region_match,
        input.program_reputation_fit,
        coach.reputation,
        input.coach_interest,
        input.cost_fit,
    ])?;
    Ok(JobOffer {
        schema_version: PROGRAMS_SCHEMA_VERSION,
        id: input.offer_id.clone(),
        coach_id: input.coach_id.clone(),
        program_id: input.program_id.clone(),
        contract: input.contract.clone(),
        resource_commitment: input.resource_commitment.clone(),
        total_fit,
        interest_probability_basis_points: total_fit.saturating_mul(10).clamp(500, 9_700),
        valid_through_day: input.valid_through_day,
        status: JobOfferStatus::Open,
        factors: vec![
            factor(
                "style-fit",
                i32::from(style_match),
                "The coach's preferred system is compared with the program's style.",
            ),
            factor(
                "region-fit",
                i32::from(region_match),
                "Regional preference affects willingness to move.",
            ),
            factor(
                "program-reputation",
                i32::from(input.program_reputation_fit),
                "The destination's prestige and momentum shape the opportunity.",
            ),
            factor(
                "coach-reputation",
                i32::from(coach.reputation),
                "The coach's reputation shapes leverage and mutual fit.",
            ),
            factor(
                "contract-cost",
                i32::from(input.cost_fit),
                "Salary, buyout, and resource cost affect institutional fit.",
            ),
            factor(
                "coach-interest",
                i32::from(input.coach_interest),
                "The coach's expressed interest affects acceptance probability.",
            ),
        ],
    })
}

fn validate_job_offer(offer: &JobOffer) -> Result<(), ProgramsError> {
    validate_schema(offer.schema_version)?;
    validate_contract(&offer.contract)?;
    validate_quote(&offer.resource_commitment)?;
    if offer.id.is_empty()
        || offer.coach_id.is_empty()
        || offer.program_id.is_empty()
        || offer.total_fit > 1_000
        || offer.interest_probability_basis_points > 10_000
        || offer.contract.status != CoachContractStatus::Offered
        || offer.valid_through_day > offer.resource_commitment.valid_through_day
        || offer.contract.coach_id != offer.coach_id
        || offer.contract.program_id != offer.program_id
    {
        return Err(invalid("job offer is malformed"));
    }
    Ok(())
}

fn validate_job_offer_semantics(
    offer: &JobOffer,
    coach: &CoachProfile,
    state: &ProgramsState,
) -> Result<(), ProgramsError> {
    const FACTORS: [(&str, &str); 6] = [
        (
            "style-fit",
            "The coach's preferred system is compared with the program's style.",
        ),
        (
            "region-fit",
            "Regional preference affects willingness to move.",
        ),
        (
            "program-reputation",
            "The destination's prestige and momentum shape the opportunity.",
        ),
        (
            "coach-reputation",
            "The coach's reputation shapes leverage and mutual fit.",
        ),
        (
            "contract-cost",
            "Salary, buyout, and resource cost affect institutional fit.",
        ),
        (
            "coach-interest",
            "The coach's expressed interest affects acceptance probability.",
        ),
    ];
    if offer.contract.start_season != state.season || offer.factors.len() != FACTORS.len() {
        return Err(invalid("job offer chronology or factor set is malformed"));
    }
    for (entry, (name, explanation)) in offer.factors.iter().zip(FACTORS) {
        if entry.factor != name
            || entry.explanation != explanation
            || !(0..=1_000).contains(&entry.contribution)
        {
            return Err(invalid("job offer factor provenance is malformed"));
        }
    }
    let program = &state.programs[&offer.program_id];
    if (coach.preferred_style == program.preferred_style && offer.factors[0].contribution != 1_000)
        || (coach.preferred_region == program.region && offer.factors[1].contribution != 1_000)
        || offer.factors[3].contribution != i32::from(coach.reputation)
    {
        return Err(invalid(
            "job offer factors do not match authoritative coach and program identity",
        ));
    }
    let scores = offer
        .factors
        .iter()
        .map(|entry| u16::try_from(entry.contribution))
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| invalid("job offer factor score is negative"))?;
    let total_fit = average_scores(&scores)?;
    let probability = total_fit.saturating_mul(10).clamp(500, 9_700);
    if offer.total_fit != total_fit || offer.interest_probability_basis_points != probability {
        return Err(invalid(
            "job offer fit or probability does not match its authoritative factors",
        ));
    }
    match offer.status {
        JobOfferStatus::Open => {
            if offer.valid_through_day < state.day
                || offer.resource_commitment.valid_through_day < state.day
                || program.head_coach_id.is_some()
                || program.active_contract_id.is_some()
            {
                return Err(invalid(
                    "open job offer is expired or its destination is no longer vacant",
                ));
            }
        }
        JobOfferStatus::Expired if offer.valid_through_day >= state.day => {
            return Err(invalid("job offer was expired before its deadline"));
        }
        JobOfferStatus::Accepted | JobOfferStatus::Declined | JobOfferStatus::Expired => {}
    }
    Ok(())
}

fn contract_identity_and_terms_match(left: &CoachContract, right: &CoachContract) -> bool {
    left.schema_version == right.schema_version
        && left.id == right.id
        && left.coach_id == right.coach_id
        && left.program_id == right.program_id
        && left.term_years == right.term_years
        && left.annual_salary_quote == right.annual_salary_quote
        && left.buyout_quote == right.buyout_quote
        && left.baseline_job_security == right.baseline_job_security
        && left.expectations == right.expectations
        && left.resource_commitments == right.resource_commitments
}

fn accepted_contract_terms_match(
    contract: &CoachContract,
    offer: &JobOffer,
    authoritative_season: Season,
) -> bool {
    let mut expected = offer.contract.clone();
    expected.start_season = authoritative_season;
    expected.status = contract.status;
    expected
        .resource_commitments
        .push(offer.resource_commitment.clone());
    *contract == expected && contract.status != CoachContractStatus::Offered
}

fn quote_identity_is_claimed(state: &ProgramsState, quote_id: &str) -> bool {
    state.programs.values().any(|program| {
        program
            .projects
            .values()
            .any(|project| project.authorization.source_quote_id == quote_id)
            || program
                .facility_maintenance
                .values()
                .any(|maintenance| maintenance.authorization.source_quote_id == quote_id)
            || program
                .booster_requests
                .values()
                .any(|record| format!("booster:{}:{}", program.id, record.request.id) == quote_id)
            || program
                .external_resource_quotes
                .iter()
                .any(|quote| quote.source_quote_id == quote_id)
    }) || state
        .job_offers
        .values()
        .any(|offer| offer.resource_commitment.source_quote_id == quote_id)
        || state.contracts.values().any(|contract| {
            contract
                .resource_commitments
                .iter()
                .any(|quote| quote.source_quote_id == quote_id)
        })
}

fn validate_global_quote_ownership(state: &ProgramsState) -> Result<(), ProgramsError> {
    let mut claims = BTreeMap::<String, String>::new();
    for program in state.programs.values() {
        for project in program.projects.values() {
            register_quote_claim(
                &mut claims,
                &project.authorization.source_quote_id,
                format!("facility-project:{}:{}", program.id, project.id),
            )?;
        }
        for maintenance in program.facility_maintenance.values() {
            register_quote_claim(
                &mut claims,
                &maintenance.authorization.source_quote_id,
                format!("facility-maintenance:{}:{}", program.id, maintenance.id),
            )?;
        }
        for record in program.booster_requests.values() {
            register_quote_claim(
                &mut claims,
                &format!("booster:{}:{}", program.id, record.request.id),
                format!("booster-request:{}:{}", program.id, record.request.id),
            )?;
        }
    }
    for offer in state.job_offers.values() {
        register_quote_claim(
            &mut claims,
            &offer.resource_commitment.source_quote_id,
            format!("job-offer:{}", offer.id),
        )?;
    }
    for contract in state.contracts.values() {
        for quote in &contract.resource_commitments {
            let accepted_copy = state.job_offers.values().any(|offer| {
                offer.status == JobOfferStatus::Accepted
                    && offer.contract.id == contract.id
                    && offer.resource_commitment == *quote
            });
            if !accepted_copy {
                register_quote_claim(
                    &mut claims,
                    &quote.source_quote_id,
                    format!("contract:{}", contract.id),
                )?;
            }
        }
    }
    for program in state.programs.values() {
        for quote in &program.external_resource_quotes {
            let accepted_copy = state.job_offers.values().any(|offer| {
                offer.status == JobOfferStatus::Accepted
                    && offer.program_id == program.id
                    && offer.resource_commitment == *quote
            });
            if !accepted_copy {
                register_quote_claim(
                    &mut claims,
                    &quote.source_quote_id,
                    format!("program-external:{}", program.id),
                )?;
            }
        }
    }
    Ok(())
}

fn register_quote_claim(
    claims: &mut BTreeMap<String, String>,
    quote_id: &str,
    owner: String,
) -> Result<(), ProgramsError> {
    if let Some(existing_owner) = claims.get(quote_id) {
        return Err(invalid(format!(
            "resource quote {quote_id} is claimed by both {existing_owner} and {owner}"
        )));
    }
    claims.insert(quote_id.to_owned(), owner);
    Ok(())
}

fn validate_program_history(
    history: &[ProgramHistoryRecord],
    current_season: Season,
    current_day: Day,
) -> Result<(), ProgramsError> {
    let mut previous = None;
    for (index, entry) in history.iter().enumerate() {
        if usize::try_from(entry.sequence).ok() != Some(index)
            || entry.season > current_season
            || (entry.season == current_season && entry.day > current_day)
            || entry.event.is_empty()
            || entry.explanations.is_empty()
            || entry
                .explanations
                .iter()
                .any(|explanation| explanation.trim().is_empty())
            || previous.is_some_and(|position| (entry.season, entry.day) < position)
        {
            return Err(invalid("program history is malformed"));
        }
        previous = Some((entry.season, entry.day));
    }
    Ok(())
}

fn close_career_history(
    coach: &mut CoachProfile,
    season: u16,
    reason: &str,
) -> Result<(), ProgramsError> {
    let history = coach
        .career_history
        .last_mut()
        .ok_or_else(|| invalid("employed coach lacks career history"))?;
    if history.end_season.is_some() {
        return Err(invalid("coach career history is already closed"));
    }
    history.end_season = Some(season);
    history.exit_reason = Some(reason.to_owned());
    Ok(())
}

fn push_program_history(
    program: &mut ProgramInstitution,
    season: u16,
    day: Day,
    event: &str,
    coach_id: Option<String>,
    counterparty_program_id: Option<String>,
    explanations: Vec<String>,
) -> Result<(), ProgramsError> {
    if event.is_empty() || explanations.is_empty() {
        return Err(invalid("program history event is malformed"));
    }
    program.history.push(ProgramHistoryRecord {
        sequence: next_sequence(program.history.len())?,
        season,
        day,
        event: event.to_owned(),
        coach_id,
        counterparty_program_id,
        explanations,
    });
    Ok(())
}

fn expectation_met(expectation: &AttachedExpectation, outcome: &SeasonOutcome) -> bool {
    match expectation.metric {
        crate::models::ExpectationMetric::PostseasonRound => {
            outcome.postseason_round >= expectation.target
        }
        crate::models::ExpectationMetric::Wins => outcome.wins >= expectation.target,
        crate::models::ExpectationMetric::RecruitingClass => {
            outcome.recruiting_score >= expectation.target
        }
        crate::models::ExpectationMetric::Retention => {
            outcome.retention_score >= expectation.target
        }
    }
}

fn average_scores(scores: &[u16]) -> Result<u16, ProgramsError> {
    let total = scores.iter().try_fold(0_u32, |total, score| {
        total
            .checked_add(u32::from(*score))
            .ok_or_else(|| invalid("fit score total overflow"))
    })?;
    let count = u32::try_from(scores.len()).map_err(|_| invalid("fit score count overflow"))?;
    if count == 0 {
        return Err(invalid("fit score list cannot be empty"));
    }
    u16::try_from(total / count).map_err(|_| invalid("average fit score overflow"))
}

fn booster_amount_penalty(requested_amount: QuotedMoney) -> u16 {
    u16::try_from(requested_amount / 5_000_000)
        .unwrap_or(u16::MAX)
        .min(2_000)
}

fn booster_probability(donor_confidence: u16, request: &BoosterRequest) -> u16 {
    donor_confidence
        .saturating_mul(5)
        .saturating_add(request.coach_credibility.saturating_mul(2))
        .saturating_add(
            request
                .fundraising_ability
                .saturating_sub(25)
                .saturating_mul(20),
        )
        .saturating_sub(booster_amount_penalty(request.requested_amount))
        .clamp(500, 9_500)
}

fn booster_resolution_factors(
    donor_confidence: u16,
    request: &BoosterRequest,
) -> Vec<EvaluationFactor> {
    let fundraising_component = request
        .fundraising_ability
        .saturating_sub(25)
        .saturating_mul(20);
    vec![
        factor(
            "donor-confidence",
            i32::from(donor_confidence) * 5,
            "Existing donor confidence raises the chance that boosters authorize support.",
        ),
        factor(
            "coach-credibility",
            i32::from(request.coach_credibility) * 2,
            "The requesting coach's authoritative donor reputation supports the request.",
        ),
        factor(
            "fundraising-ability",
            i32::from(fundraising_component),
            "The active coach's authoritative fundraising ability supports the request.",
        ),
        factor(
            "request-cost",
            -i32::from(booster_amount_penalty(request.requested_amount)),
            "Larger requests are harder to fund.",
        ),
    ]
}

#[must_use]
pub fn resource_quote_payload_hash(quote: &ResourceAuthorizationQuote) -> String {
    let payload = (
        quote.schema_version,
        quote.source_quote_id.as_str(),
        quote.source_revision,
        quote.source_state_digest.as_str(),
        quote.amount,
        quote.purpose.as_str(),
        quote.valid_through_day,
    );
    let bytes = serde_json::to_vec(&payload).expect("typed resource quote payload serializes");
    domain_digest(b"cbb-game/programs-resource-quote/v1\0", &bytes)
}

fn facility_maintenance_restoration(
    amount: QuotedMoney,
    annual_operating_cost_quote: QuotedMoney,
    condition_before: u16,
) -> Result<u16, ProgramsError> {
    if amount <= 0
        || annual_operating_cost_quote <= 0
        || amount > annual_operating_cost_quote
        || condition_before >= 1_000
    {
        return Err(invalid("facility maintenance inputs are out of bounds"));
    }
    let proportional = i128::from(amount)
        .checked_mul(250)
        .ok_or_else(|| invalid("facility maintenance restoration overflow"))?
        / i128::from(annual_operating_cost_quote);
    let bounded = proportional.clamp(1, 250);
    let remaining = i128::from(1_000_u16 - condition_before);
    u16::try_from(bounded.min(remaining))
        .map_err(|_| invalid("facility maintenance restoration is out of range"))
}

#[must_use]
pub fn production_context_payload_hash(
    context: &crate::models::ProgramsProductionContext,
) -> String {
    let payload = (
        context.initializer_version.as_str(),
        context.source_save_id.as_str(),
        context.source_world_revision,
        context.source_basketball_revision,
        context.source_world_digest.as_str(),
        context.source_basketball_digest.as_str(),
        context.season_id.as_str(),
        context.season_year,
        context.controlled_program_id.as_str(),
        context.controlled_coach_id.as_deref(),
        context.mode,
    );
    let bytes = serde_json::to_vec(&payload).expect("typed production context payload serializes");
    domain_digest(b"cbb-game/programs-production-context/v1\0", &bytes)
}

fn next_sequence(length: usize) -> Result<u32, ProgramsError> {
    u32::try_from(length).map_err(|_| invalid("history sequence overflow"))
}

fn clamp_score(value: i32) -> u16 {
    u16::try_from(value.clamp(0, 1_000)).unwrap_or(0)
}

fn clamp_momentum(value: i32) -> i16 {
    i16::try_from(value.clamp(-1_000, 1_000)).unwrap_or(0)
}

fn facility_return(level: u8) -> u32 {
    let level = u32::from(level);
    level
        .saturating_mul(140)
        .saturating_sub(level.saturating_mul(level).saturating_mul(6))
}

fn facility_outcomes(category: crate::models::FacilityCategory) -> [&'static str; 2] {
    use crate::models::FacilityCategory::{
        AcademicSupport, ArenaAtmosphere, DevelopmentAnalytics, MarketingMedia,
        RecruitingHospitality, ScoutingVideo, SportsMedicine, TrainingStrength,
    };
    match category {
        TrainingStrength => ["physical-development", "fatigue-resilience"],
        SportsMedicine => ["injury-recovery", "availability"],
        DevelopmentAnalytics => ["skill-development", "evaluation-feedback"],
        RecruitingHospitality => ["recruiting-visits", "family-impression"],
        AcademicSupport => ["academic-eligibility", "player-trust"],
        ArenaAtmosphere => ["attendance", "home-court-environment"],
        ScoutingVideo => ["opponent-preparation", "player-evaluation"],
        MarketingMedia => ["donor-reach", "program-visibility"],
    }
}

fn factor(
    name: impl Into<String>,
    contribution: i32,
    explanation: impl Into<String>,
) -> EvaluationFactor {
    EvaluationFactor {
        factor: name.into(),
        contribution,
        explanation: explanation.into(),
    }
}

fn deterministic_roll(seed: u64, day: Day, entity: &str, purpose: &str, upper: u16) -> u16 {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/programs-roll/v1\0");
    hasher.update(&seed.to_le_bytes());
    hasher.update(&day.to_le_bytes());
    hasher.update(entity.as_bytes());
    hasher.update(b"\0");
    hasher.update(purpose.as_bytes());
    let bytes = hasher.finalize();
    u16::from_le_bytes([bytes.as_bytes()[0], bytes.as_bytes()[1]]) % upper
}

fn domain_digest(domain: &[u8], bytes: &[u8]) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(domain);
    hasher.update(bytes);
    hasher.finalize().to_hex().to_string()
}

fn is_lower_hex_digest(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn invalid(message: impl Into<String>) -> ProgramsError {
    ProgramsError::InvalidModel(message.into())
}
