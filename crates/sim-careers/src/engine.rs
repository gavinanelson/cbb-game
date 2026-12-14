use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::CAREERS_SCHEMA_VERSION;
use crate::models::{
    ActionReceipt, ActionReceiptKind, CareerCalendar, CareerHistoryRecord,
    CareersCompletedSeasonArchive, CareersState, Day, DraftContribution, DraftEvaluationInputs,
    DraftOutcome, DraftProjectionTier, DraftState, EligibilityState, FinancialTermsQuote,
    MockDraftEvaluation, PlayerCareer, PortalChoiceDecision, PortalChoiceOutcome, PortalContact,
    PortalIntent, PortalOffer, PortalState, RenegotiationDecision, RetentionActionKind,
    RetentionOutcome, RetentionProposal, ReturnClearanceQuote, RiskContribution,
    TransferRiskEvaluation, TransferRiskInputs, TransferRiskTier,
};
use crate::production::CareersProductionContext;

#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum CareersError {
    #[error("schema version {actual} is not supported; expected {expected}")]
    SchemaMismatch { expected: u16, actual: u16 },
    #[error("invalid careers model: {0}")]
    InvalidModel(String),
    #[error("duplicate player id: {0}")]
    DuplicatePlayer(String),
    #[error("player not found: {0}")]
    PlayerNotFound(String),
    #[error("invalid transition: {0}")]
    InvalidTransition(String),
    #[error("deadline violation: {0}")]
    DeadlineViolation(String),
    #[error("eligibility violation: {0}")]
    EligibilityViolation(String),
    #[error("offer not found: {0}")]
    OfferNotFound(String),
    #[error("contact not found for program: {0}")]
    ContactNotFound(String),
    #[error("action id conflict: {0}")]
    ActionIdConflict(String),
    #[error("career shard compare-and-swap conflict: {0}")]
    ShardConflict(String),
    #[error("serialization failure: {0}")]
    Serialization(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case", tag = "action")]
pub enum CareersAction {
    AddPlayer {
        action_id: String,
        player: PlayerCareer,
    },
    AdvanceToDay {
        action_id: String,
        day: Day,
    },
    ApplyRetention {
        action_id: String,
        player_id: String,
        program_id: String,
        proposal: RetentionProposal,
    },
    ResolvePortalChoice {
        action_id: String,
        player_id: String,
    },
    EnterPortal {
        action_id: String,
        player_id: String,
        intent: PortalIntent,
    },
    MakeContactable {
        action_id: String,
        player_id: String,
    },
    RegisterPortalContact {
        action_id: String,
        player_id: String,
        contact: PortalContact,
    },
    SubmitPortalOffer {
        action_id: String,
        player_id: String,
        offer: PortalOffer,
    },
    CommitToPortalOffer {
        action_id: String,
        player_id: String,
        offer_id: String,
    },
    ReturnToOriginalProgram {
        action_id: String,
        player_id: String,
        clearance: ReturnClearanceQuote,
    },
    EnrollAtNewProgram {
        action_id: String,
        player_id: String,
    },
    UpdateMockDraft {
        action_id: String,
        player_id: String,
        evaluation_id: String,
        inputs: DraftEvaluationInputs,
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
    ResolveDraftOutcome {
        action_id: String,
        player_id: String,
    },
}

impl CareersAction {
    pub fn action_id(&self) -> &str {
        match self {
            Self::AddPlayer { action_id, .. }
            | Self::AdvanceToDay { action_id, .. }
            | Self::ApplyRetention { action_id, .. }
            | Self::ResolvePortalChoice { action_id, .. }
            | Self::EnterPortal { action_id, .. }
            | Self::MakeContactable { action_id, .. }
            | Self::RegisterPortalContact { action_id, .. }
            | Self::SubmitPortalOffer { action_id, .. }
            | Self::CommitToPortalOffer { action_id, .. }
            | Self::ReturnToOriginalProgram { action_id, .. }
            | Self::EnrollAtNewProgram { action_id, .. }
            | Self::UpdateMockDraft { action_id, .. }
            | Self::DeclareForDraft { action_id, .. }
            | Self::WithdrawFromDraft { action_id, .. }
            | Self::FinalizeDraftDeclaration { action_id, .. }
            | Self::ResolveDraftOutcome { action_id, .. } => action_id,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CareersPlan {
    pub schema_version: u16,
    pub actions: Vec<CareersAction>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CareersShardContext {
    pub schema_version: u16,
    pub simulation_version: String,
    pub seed: u64,
    pub day: Day,
    pub calendar: CareerCalendar,
    pub production_context: CareersProductionContext,
    pub authority_revision: u64,
    pub program_ids: BTreeSet<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProgramHistoryCursor {
    pub program_id: String,
    pub program_revision: u64,
    pub next_sequence: u32,
    pub last_event_day: Option<Day>,
    pub history_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CareersPlayerShard {
    pub context: CareersShardContext,
    pub player_revision: u64,
    pub player_digest: String,
    pub player: PlayerCareer,
    pub program_cursors: BTreeMap<String, ProgramHistoryCursor>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case", tag = "action")]
pub enum CareersShardAction {
    ApplyRetention {
        player_id: String,
        program_id: String,
        proposal: RetentionProposal,
    },
    UpdateMockDraft {
        player_id: String,
        evaluation_id: String,
        inputs: DraftEvaluationInputs,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CareersShardPlanRequest {
    pub schema_version: u16,
    pub expected_authority_revision: u64,
    pub expected_player_revision: u64,
    pub expected_player_digest: String,
    pub action: CareersShardAction,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CareersShardTransitionPlan {
    pub schema_version: u16,
    pub authority_revision: u64,
    pub previous_player_revision: u64,
    pub player_revision: u64,
    pub previous_player_digest: String,
    pub player_digest: String,
    pub player: PlayerCareer,
    pub program_history_appends: Vec<CareerHistoryRecord>,
    pub result: CareersActionResult,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case", tag = "result")]
pub enum CareersActionResult {
    Applied,
    Retention(RetentionOutcome),
    PortalChoice(PortalChoiceDecision),
    PortalOffer(PortalOffer),
    MockDraft(MockDraftEvaluation),
    Draft(DraftOutcome),
}

#[derive(Debug, Clone)]
struct PendingProgramEvent {
    program_id: String,
    player_id: String,
    counterparty_program_id: Option<String>,
    event: String,
    explanations: Vec<String>,
}

impl CareersState {
    pub fn new(
        simulation_version: impl Into<String>,
        seed: u64,
        day: Day,
        calendar: CareerCalendar,
    ) -> Result<Self, CareersError> {
        validate_calendar(&calendar)?;
        let state = Self {
            schema_version: CAREERS_SCHEMA_VERSION,
            simulation_version: simulation_version.into(),
            seed,
            day,
            calendar,
            production_context: None,
            players: BTreeMap::new(),
            program_history: BTreeMap::new(),
            action_receipts: BTreeMap::new(),
            completed_season_archives: Vec::new(),
        };
        state.validate()?;
        Ok(state)
    }

    pub fn validate(&self) -> Result<(), CareersError> {
        validate_schema(self.schema_version)?;
        validate_calendar(&self.calendar)?;
        if !valid_boundary_text(&self.simulation_version, 64) {
            return Err(CareersError::InvalidModel(
                "simulation version must be non-empty".to_owned(),
            ));
        }
        if let Some(context) = &self.production_context
            && (!valid_boundary_id(&context.source_save_id, 128)
                || !valid_boundary_id(&context.season_id, 128)
                || !valid_boundary_id(&context.controlled_program_id, 128)
                || !valid_boundary_id(&context.controlled_coach_id, 128)
                || !self
                    .program_history
                    .contains_key(&context.controlled_program_id))
        {
            return Err(CareersError::InvalidModel(
                "production context is incomplete or references an unknown program".to_owned(),
            ));
        }
        for (player_id, player) in &self.players {
            if player_id != &player.player_id {
                return Err(CareersError::InvalidModel(format!(
                    "player map key {player_id} does not match embedded id {}",
                    player.player_id
                )));
            }
            validate_player(player)?;
            validate_player_temporal_state(player, self.day, &self.calendar)?;
            if !self
                .program_history
                .contains_key(&player.original_program_id)
                || player
                    .current_program_id
                    .as_ref()
                    .is_some_and(|program_id| !self.program_history.contains_key(program_id))
                || player.history.iter().any(|record| {
                    !self.program_history.contains_key(&record.program_id)
                        || record
                            .counterparty_program_id
                            .as_ref()
                            .is_some_and(|counterparty| {
                                !self.program_history.contains_key(counterparty)
                            })
                })
                || player
                    .contacts
                    .values()
                    .any(|contact| contact.contacted_day > self.day)
                || player.history.iter().any(|record| record.day > self.day)
            {
                return Err(CareersError::InvalidModel(format!(
                    "player {player_id} has unknown program authority or future career information"
                )));
            }
        }
        validate_immutable_offer_quotes(&self.players)?;
        for (program_id, history) in &self.program_history {
            if !valid_boundary_id(program_id, 128) {
                return Err(CareersError::InvalidModel(
                    "program history id must be non-empty".to_owned(),
                ));
            }
            validate_history(history, None, Some(program_id), self.day)?;
            if history.iter().any(|record| {
                !self.players.contains_key(&record.player_id)
                    || record
                        .counterparty_program_id
                        .as_ref()
                        .is_some_and(|counterparty| {
                            !self.program_history.contains_key(counterparty)
                        })
            }) {
                return Err(CareersError::InvalidModel(format!(
                    "program {program_id} history references unknown career authority"
                )));
            }
        }
        for (action_id, receipt) in &self.action_receipts {
            let result = serde_json::from_str::<CareersActionResult>(&receipt.result_json);
            if !valid_boundary_id(action_id, 128)
                || receipt.subject_id.as_ref().is_some_and(|subject_id| {
                    !valid_boundary_id(subject_id, 128) || !self.players.contains_key(subject_id)
                })
                || receipt.action_digest.len() != 64
                || !receipt
                    .action_digest
                    .bytes()
                    .all(|byte| byte.is_ascii_hexdigit())
                || receipt.result_digest.len() != 64
                || !receipt
                    .result_digest
                    .bytes()
                    .all(|byte| byte.is_ascii_hexdigit())
                || receipt.receipt_digest.len() != 64
                || !receipt
                    .receipt_digest
                    .bytes()
                    .all(|byte| byte.is_ascii_hexdigit())
                || receipt.result_json.is_empty()
                || result.as_ref().is_err()
            {
                return Err(CareersError::InvalidModel(
                    "action receipt is malformed".to_owned(),
                ));
            }
            let result = result.expect("receipt result checked");
            let canonical_result = serde_json::to_string(&result)
                .map_err(|error| CareersError::Serialization(error.to_string()))?;
            if canonical_result != receipt.result_json
                || domain_digest(
                    b"cbb-game/careers-action-result/v1\0",
                    receipt.result_json.as_bytes(),
                ) != receipt.result_digest
                || receipt_integrity_hash(
                    action_id,
                    receipt.action_kind,
                    receipt.subject_id.as_deref(),
                    &receipt.action_digest,
                    &receipt.result_digest,
                )
                .to_hex()
                .as_str()
                    != receipt.receipt_digest
                || !receipt_result_matches_metadata(
                    receipt.action_kind,
                    receipt.subject_id.as_deref(),
                    &result,
                )
            {
                return Err(CareersError::InvalidModel(
                    "action receipt identity, digest, or result type is inconsistent".to_owned(),
                ));
            }
        }
        validate_completed_season_archives(self)?;
        Ok(())
    }

    pub fn authoritative_digest(&self) -> Result<String, CareersError> {
        self.validate()?;
        let bytes = serde_json::to_vec(self)
            .map_err(|error| CareersError::Serialization(error.to_string()))?;
        let mut hasher = blake3::Hasher::new();
        hasher.update(b"cbb-game/careers-state/v1\0");
        hasher.update(&bytes);
        Ok(hasher.finalize().to_hex().to_string())
    }

    pub fn apply_action(
        &mut self,
        action: CareersAction,
    ) -> Result<CareersActionResult, CareersError> {
        let mut candidate = self.clone();
        let result = candidate.apply_action_recorded_in_place(action)?;
        candidate.validate()?;
        *self = candidate;
        Ok(result)
    }

    pub fn apply_plan(
        &mut self,
        plan: &CareersPlan,
    ) -> Result<Vec<CareersActionResult>, CareersError> {
        validate_schema(plan.schema_version)?;
        let mut candidate = self.clone();
        let mut results = Vec::with_capacity(plan.actions.len());
        for action in plan.actions.iter().cloned() {
            results.push(candidate.apply_action_recorded_in_place(action)?);
        }
        candidate.validate()?;
        *self = candidate;
        Ok(results)
    }

    fn apply_action_recorded_in_place(
        &mut self,
        action: CareersAction,
    ) -> Result<CareersActionResult, CareersError> {
        let action_id = action.action_id().to_owned();
        if !valid_boundary_id(&action_id, 128) {
            return Err(CareersError::InvalidModel(
                "action id must be non-empty".to_owned(),
            ));
        }
        let action_json = serde_json::to_string(&action)
            .map_err(|error| CareersError::Serialization(error.to_string()))?;
        let action_digest = domain_digest(b"cbb-game/careers-action/v1\0", action_json.as_bytes());
        let (action_kind, subject_id) = action_metadata(&action);
        let subject_id = subject_id.map(str::to_owned);
        if let Some(receipt) = self.action_receipts.get(&action_id) {
            if receipt.action_digest != action_digest {
                return Err(CareersError::ActionIdConflict(action_id));
            }
            return serde_json::from_str(&receipt.result_json)
                .map_err(|error| CareersError::Serialization(error.to_string()));
        }
        let result = self.apply_action_in_place(action)?;
        let result_json = serde_json::to_string(&result)
            .map_err(|error| CareersError::Serialization(error.to_string()))?;
        let result_digest = domain_digest(
            b"cbb-game/careers-action-result/v1\0",
            result_json.as_bytes(),
        );
        let receipt_digest = receipt_integrity_hash(
            &action_id,
            action_kind,
            subject_id.as_deref(),
            &action_digest,
            &result_digest,
        )
        .to_hex()
        .to_string();
        self.action_receipts.insert(
            action_id.clone(),
            ActionReceipt {
                action_kind,
                subject_id,
                action_digest,
                result_json,
                result_digest,
                receipt_digest,
            },
        );
        Ok(result)
    }

    pub fn evaluate_transfer_risk(
        &self,
        player_id: &str,
    ) -> Result<TransferRiskEvaluation, CareersError> {
        let player = self
            .players
            .get(player_id)
            .ok_or_else(|| CareersError::PlayerNotFound(player_id.to_owned()))?;
        evaluate_risk(self.seed, self.day, player)
    }

    fn apply_action_in_place(
        &mut self,
        action: CareersAction,
    ) -> Result<CareersActionResult, CareersError> {
        match action {
            CareersAction::AddPlayer { player, .. } => {
                self.add_player(player)?;
                Ok(CareersActionResult::Applied)
            }
            CareersAction::AdvanceToDay { day, .. } => {
                if day < self.day {
                    return Err(CareersError::InvalidTransition(
                        "career calendar cannot move backward".to_owned(),
                    ));
                }
                self.day = day;
                Ok(CareersActionResult::Applied)
            }
            CareersAction::ApplyRetention {
                player_id,
                program_id,
                proposal,
                ..
            } => self
                .apply_retention(&player_id, &program_id, proposal)
                .map(CareersActionResult::Retention),
            CareersAction::ResolvePortalChoice { player_id, .. } => self
                .resolve_portal_choice(&player_id)
                .map(CareersActionResult::PortalChoice),
            CareersAction::EnterPortal {
                player_id, intent, ..
            } => {
                self.enter_portal(&player_id, intent)?;
                Ok(CareersActionResult::Applied)
            }
            CareersAction::MakeContactable { player_id, .. } => {
                self.make_contactable(&player_id)?;
                Ok(CareersActionResult::Applied)
            }
            CareersAction::RegisterPortalContact {
                player_id, contact, ..
            } => {
                self.register_contact(&player_id, contact)?;
                Ok(CareersActionResult::Applied)
            }
            CareersAction::SubmitPortalOffer {
                player_id, offer, ..
            } => self
                .submit_portal_offer(&player_id, offer)
                .map(CareersActionResult::PortalOffer),
            CareersAction::CommitToPortalOffer {
                player_id,
                offer_id,
                ..
            } => {
                self.commit_to_offer(&player_id, &offer_id)?;
                Ok(CareersActionResult::Applied)
            }
            CareersAction::ReturnToOriginalProgram {
                player_id,
                clearance,
                ..
            } => {
                self.return_to_original(&player_id, clearance)?;
                Ok(CareersActionResult::Applied)
            }
            CareersAction::EnrollAtNewProgram { player_id, .. } => {
                self.enroll_new_program(&player_id)?;
                Ok(CareersActionResult::Applied)
            }
            CareersAction::UpdateMockDraft {
                player_id,
                evaluation_id,
                inputs,
                ..
            } => self
                .update_mock_draft(&player_id, &evaluation_id, inputs)
                .map(CareersActionResult::MockDraft),
            CareersAction::DeclareForDraft {
                player_id,
                preserve_eligibility,
                ..
            } => {
                self.declare_for_draft(&player_id, preserve_eligibility)?;
                Ok(CareersActionResult::Applied)
            }
            CareersAction::WithdrawFromDraft { player_id, .. } => {
                self.withdraw_from_draft(&player_id)?;
                Ok(CareersActionResult::Applied)
            }
            CareersAction::FinalizeDraftDeclaration { player_id, .. } => {
                self.finalize_draft_declaration(&player_id)?;
                Ok(CareersActionResult::Applied)
            }
            CareersAction::ResolveDraftOutcome { player_id, .. } => self
                .resolve_draft_outcome(&player_id)
                .map(CareersActionResult::Draft),
        }
    }

    fn add_player(&mut self, player: PlayerCareer) -> Result<(), CareersError> {
        if self.production_context.is_some() {
            return Err(CareersError::InvalidTransition(
                "generated production authority cannot accept ad hoc player identities".to_owned(),
            ));
        }
        validate_player(&player)?;
        if self.players.contains_key(&player.player_id) {
            return Err(CareersError::DuplicatePlayer(player.player_id));
        }
        self.program_history
            .entry(player.original_program_id.clone())
            .or_default();
        self.players.insert(player.player_id.clone(), player);
        Ok(())
    }

    fn apply_retention(
        &mut self,
        player_id: &str,
        program_id: &str,
        proposal: RetentionProposal,
    ) -> Result<RetentionOutcome, CareersError> {
        let player = self
            .players
            .get_mut(player_id)
            .ok_or_else(|| CareersError::PlayerNotFound(player_id.to_owned()))?;
        let (outcome, program_event) = apply_retention_to_player(
            self.seed, self.day, player, player_id, program_id, proposal,
        )?;
        self.record_pending_program_event(program_event)?;
        Ok(outcome)
    }

    fn resolve_portal_choice(
        &mut self,
        player_id: &str,
    ) -> Result<PortalChoiceDecision, CareersError> {
        self.require_portal_window()?;
        let evaluation = self.evaluate_transfer_risk(player_id)?;
        let player = self
            .players
            .get(player_id)
            .ok_or_else(|| CareersError::PlayerNotFound(player_id.to_owned()))?;
        if !matches!(player.portal_state, PortalState::NotInPortal)
            || player
                .history
                .iter()
                .any(|record| record.event == "portal-choice-resolved")
        {
            return Err(CareersError::InvalidTransition(
                "portal choice can only be resolved once before portal entry".to_owned(),
            ));
        }
        ensure_transfer_eligibility(&player.eligibility)?;
        let probability = (evaluation.exact_internal_risk.saturating_mul(10)).clamp(250, 9_750);
        let roll = deterministic_roll(self.seed, self.day, player_id, "portal-choice", 10_000);
        let outcome = if roll < probability {
            PortalChoiceOutcome::Enter
        } else if roll < probability.saturating_add(1_500).min(10_000) {
            PortalChoiceOutcome::Explore
        } else {
            PortalChoiceOutcome::Stay
        };
        let player = self
            .players
            .get_mut(player_id)
            .expect("player checked above");
        match outcome {
            PortalChoiceOutcome::Stay => {}
            PortalChoiceOutcome::Explore => {
                player.portal_state = PortalState::Exploring {
                    entered_day: self.day,
                    return_possible: true,
                };
            }
            PortalChoiceOutcome::Enter => {
                player.portal_state = PortalState::Entered {
                    entered_day: self.day,
                    intent: PortalIntent::IntendsToLeave,
                };
            }
        }
        let original_program = player.original_program_id.clone();
        record_player_event(
            player,
            self.day,
            &original_program,
            None,
            "portal-choice-resolved",
            vec![
                format!("Outcome: {outcome:?}"),
                format!("Risk: {}", evaluation.exact_internal_risk),
                format!("Deterministic roll: {roll}"),
            ],
        )?;
        self.record_program_event(
            &original_program,
            player_id,
            None,
            "portal-choice-resolved",
            vec![format!(
                "Outcome {outcome:?} followed the explained risk state."
            )],
        )?;
        Ok(PortalChoiceDecision {
            player_id: player_id.to_owned(),
            outcome,
            risk: evaluation.exact_internal_risk,
            enter_probability_basis_points: probability,
            deterministic_roll: roll,
            explanations: evaluation.contributions,
        })
    }

    fn enter_portal(&mut self, player_id: &str, intent: PortalIntent) -> Result<(), CareersError> {
        self.require_portal_window()?;
        let player = self
            .players
            .get_mut(player_id)
            .ok_or_else(|| CareersError::PlayerNotFound(player_id.to_owned()))?;
        ensure_transfer_eligibility(&player.eligibility)?;
        if !matches!(
            player.portal_state,
            PortalState::NotInPortal | PortalState::Exploring { .. }
        ) {
            return Err(CareersError::InvalidTransition(
                "player cannot enter the portal from the current state".to_owned(),
            ));
        }
        player.portal_state = PortalState::Entered {
            entered_day: self.day,
            intent,
        };
        let original_program = player.original_program_id.clone();
        record_player_event(
            player,
            self.day,
            &original_program,
            None,
            "portal-entered",
            vec![format!("Intent: {intent:?}")],
        )?;
        self.record_program_event(
            &original_program,
            player_id,
            None,
            "player-entered-portal",
            vec![format!("Portal intent: {intent:?}")],
        )
    }

    fn make_contactable(&mut self, player_id: &str) -> Result<(), CareersError> {
        if self.day > self.calendar.portal_commitment_deadline {
            return Err(CareersError::DeadlineViolation(
                "portal contactability deadline has passed".to_owned(),
            ));
        }
        let player = self
            .players
            .get_mut(player_id)
            .ok_or_else(|| CareersError::PlayerNotFound(player_id.to_owned()))?;
        let (entered_day, intent) = match player.portal_state {
            PortalState::Entered {
                entered_day,
                intent,
            } => (entered_day, intent),
            _ => {
                return Err(CareersError::InvalidTransition(
                    "only an entered player can become contactable".to_owned(),
                ));
            }
        };
        player.portal_state = PortalState::Contactable {
            entered_day,
            intent,
        };
        Ok(())
    }

    fn register_contact(
        &mut self,
        player_id: &str,
        contact: PortalContact,
    ) -> Result<(), CareersError> {
        validate_contact(&contact, self.day)?;
        if self.day > self.calendar.portal_commitment_deadline {
            return Err(CareersError::DeadlineViolation(
                "portal contact deadline has passed".to_owned(),
            ));
        }
        let player = self
            .players
            .get_mut(player_id)
            .ok_or_else(|| CareersError::PlayerNotFound(player_id.to_owned()))?;
        let entered_day = match player.portal_state {
            PortalState::Contactable { entered_day, .. } => entered_day,
            _ => {
                return Err(CareersError::InvalidTransition(
                    "portal contacts require a contactable player".to_owned(),
                ));
            }
        };
        if contact.contacted_day < entered_day {
            return Err(CareersError::InvalidTransition(
                "portal contact cannot predate the player's portal entry".to_owned(),
            ));
        }
        if player.current_program_id.as_deref() == Some(contact.program_id.as_str()) {
            return Err(CareersError::InvalidTransition(
                "a portal contact must come from a different program".to_owned(),
            ));
        }
        if player.contacts.contains_key(&contact.program_id) {
            return Err(CareersError::InvalidTransition(format!(
                "program {} already contacted player",
                contact.program_id
            )));
        }
        player.contacts.insert(contact.program_id.clone(), contact);
        Ok(())
    }

    fn submit_portal_offer(
        &mut self,
        player_id: &str,
        mut offer: PortalOffer,
    ) -> Result<PortalOffer, CareersError> {
        validate_offer(&offer)?;
        if self.day > self.calendar.portal_commitment_deadline
            || self.day > offer.quoted_terms.valid_through_day
        {
            return Err(CareersError::DeadlineViolation(
                "portal offer or quoted financial terms have expired".to_owned(),
            ));
        }
        let player = self
            .players
            .get_mut(player_id)
            .ok_or_else(|| CareersError::PlayerNotFound(player_id.to_owned()))?;
        if offer.player_id != player_id
            || !matches!(player.portal_state, PortalState::Contactable { .. })
        {
            return Err(CareersError::InvalidTransition(
                "offer requires the matching contactable player".to_owned(),
            ));
        }
        let contact = player
            .contacts
            .get(&offer.program_id)
            .ok_or_else(|| CareersError::ContactNotFound(offer.program_id.clone()))?;
        if player.offers.contains_key(&offer.id) {
            return Err(CareersError::InvalidTransition(format!(
                "duplicate portal offer {}",
                offer.id
            )));
        }
        offer.explanation = portal_offer_explanation(&offer, contact);
        player.offers.insert(offer.id.clone(), offer.clone());
        Ok(offer)
    }

    fn commit_to_offer(&mut self, player_id: &str, offer_id: &str) -> Result<(), CareersError> {
        if self.day > self.calendar.portal_commitment_deadline {
            return Err(CareersError::DeadlineViolation(
                "portal commitment deadline has passed".to_owned(),
            ));
        }
        let player = self
            .players
            .get_mut(player_id)
            .ok_or_else(|| CareersError::PlayerNotFound(player_id.to_owned()))?;
        let return_possible = match player.portal_state {
            PortalState::Contactable { intent, .. } => {
                intent == PortalIntent::ExploreWithReturnPossible
            }
            _ => false,
        };
        if !matches!(player.portal_state, PortalState::Contactable { .. }) {
            return Err(CareersError::InvalidTransition(
                "only a contactable player can commit to a portal offer".to_owned(),
            ));
        }
        let offer = player
            .offers
            .get(offer_id)
            .ok_or_else(|| CareersError::OfferNotFound(offer_id.to_owned()))?;
        if self.day > offer.quoted_terms.valid_through_day {
            return Err(CareersError::DeadlineViolation(
                "quoted financial terms expired before commitment".to_owned(),
            ));
        }
        let program_id = offer.program_id.clone();
        let original_program = player.original_program_id.clone();
        player.portal_state = PortalState::Committed {
            program_id: program_id.clone(),
            offer_id: offer_id.to_owned(),
            committed_day: self.day,
            return_possible,
        };
        record_player_event(
            player,
            self.day,
            &program_id,
            Some(&original_program),
            "portal-commitment",
            vec![
                format!("Offer: {offer_id}"),
                "Financial values remain quoted terms pending external ledger authorization."
                    .to_owned(),
            ],
        )?;
        self.record_program_event(
            &original_program,
            player_id,
            Some(&program_id),
            "outgoing-player-committed",
            vec![format!("Offer: {offer_id}")],
        )?;
        self.record_program_event(
            &program_id,
            player_id,
            Some(&original_program),
            "incoming-player-committed",
            vec![format!("Offer: {offer_id}")],
        )
    }

    fn return_to_original(
        &mut self,
        player_id: &str,
        clearance: ReturnClearanceQuote,
    ) -> Result<(), CareersError> {
        validate_return_clearance(&clearance)?;
        if self.day > self.calendar.enrollment_deadline || self.day > clearance.valid_through_day {
            return Err(CareersError::DeadlineViolation(
                "return clearance or enrollment deadline has passed".to_owned(),
            ));
        }
        let player = self
            .players
            .get_mut(player_id)
            .ok_or_else(|| CareersError::PlayerNotFound(player_id.to_owned()))?;
        if clearance.original_program_id != player.original_program_id
            || !clearance.roster_place_available
            || !clearance.agreement_status_resolved
            || clearance.relationship_viability < 400
            || matches!(
                player.portal_state,
                PortalState::NotInPortal
                    | PortalState::Withdrawn { .. }
                    | PortalState::Enrolled { .. }
                    | PortalState::DepartedForDraft { .. }
            )
            || !portal_return_possible(&player.portal_state)
        {
            return Err(CareersError::InvalidTransition(
                "return requires portal participation, roster and agreement clearance, and viable relationship"
                    .to_owned(),
            ));
        }
        let counterparty = match &player.portal_state {
            PortalState::Committed { program_id, .. } => Some(program_id.clone()),
            _ => None,
        };
        let original_program = player.original_program_id.clone();
        player.current_program_id = Some(original_program.clone());
        player.portal_state = PortalState::Withdrawn {
            returned_to_original: true,
            program_id: Some(original_program.clone()),
            withdrawal_day: self.day,
        };
        record_player_event(
            player,
            self.day,
            &original_program,
            counterparty.as_deref(),
            "portal-return",
            vec![
                "Roster place confirmed.".to_owned(),
                "Agreement status externally cleared.".to_owned(),
                format!(
                    "Relationship viability: {}",
                    clearance.relationship_viability
                ),
            ],
        )?;
        self.record_program_event(
            &original_program,
            player_id,
            counterparty.as_deref(),
            "player-returned",
            vec!["Return requirements were explicitly satisfied.".to_owned()],
        )?;
        if let Some(counterparty) = counterparty {
            self.record_program_event(
                &counterparty,
                player_id,
                Some(&original_program),
                "portal-commitment-withdrawn",
                vec!["Player returned before final enrollment.".to_owned()],
            )?;
        }
        Ok(())
    }

    fn enroll_new_program(&mut self, player_id: &str) -> Result<(), CareersError> {
        if self.day > self.calendar.enrollment_deadline {
            return Err(CareersError::DeadlineViolation(
                "enrollment deadline has passed".to_owned(),
            ));
        }
        let player = self
            .players
            .get_mut(player_id)
            .ok_or_else(|| CareersError::PlayerNotFound(player_id.to_owned()))?;
        ensure_transfer_eligibility(&player.eligibility)?;
        let (program_id, offer_id) = match &player.portal_state {
            PortalState::Committed {
                program_id,
                offer_id,
                ..
            } => (program_id.clone(), offer_id.clone()),
            _ => {
                return Err(CareersError::InvalidTransition(
                    "new enrollment requires a portal commitment".to_owned(),
                ));
            }
        };
        let offer = player
            .offers
            .get(&offer_id)
            .ok_or_else(|| CareersError::OfferNotFound(offer_id.clone()))?;
        if self.day > offer.quoted_terms.valid_through_day {
            return Err(CareersError::DeadlineViolation(
                "financial authorization quote expired before enrollment".to_owned(),
            ));
        }
        let original_program = player.original_program_id.clone();
        player.current_program_id = Some(program_id.clone());
        player.portal_state = PortalState::Enrolled {
            program_id: program_id.clone(),
            enrollment_day: self.day,
        };
        record_player_event(
            player,
            self.day,
            &program_id,
            Some(&original_program),
            "transfer-enrolled",
            vec![
                format!("Offer: {offer_id}"),
                "Enrollment consumed externally authorized terms; no ledger was recreated."
                    .to_owned(),
            ],
        )?;
        self.record_program_event(
            &original_program,
            player_id,
            Some(&program_id),
            "outgoing-transfer-enrolled",
            vec![format!("Offer: {offer_id}")],
        )?;
        self.record_program_event(
            &program_id,
            player_id,
            Some(&original_program),
            "incoming-transfer-enrolled",
            vec![format!("Offer: {offer_id}")],
        )
    }

    fn update_mock_draft(
        &mut self,
        player_id: &str,
        evaluation_id: &str,
        inputs: DraftEvaluationInputs,
    ) -> Result<MockDraftEvaluation, CareersError> {
        let player = self
            .players
            .get_mut(player_id)
            .ok_or_else(|| CareersError::PlayerNotFound(player_id.to_owned()))?;
        update_mock_draft_for_player(
            self.seed,
            player,
            self.day,
            &self.calendar,
            player_id,
            evaluation_id,
            inputs,
        )
    }

    fn declare_for_draft(
        &mut self,
        player_id: &str,
        preserve_eligibility: bool,
    ) -> Result<(), CareersError> {
        if self.day > self.calendar.draft_declaration_deadline {
            return Err(CareersError::DeadlineViolation(
                "draft declaration deadline has passed".to_owned(),
            ));
        }
        let player = self
            .players
            .get_mut(player_id)
            .ok_or_else(|| CareersError::PlayerNotFound(player_id.to_owned()))?;
        if !matches!(
            player.draft_state,
            DraftState::CollegeEligible | DraftState::WithdrawnToCollege { .. }
        ) || !player.eligibility.college_eligible
        {
            return Err(CareersError::EligibilityViolation(
                "player is not eligible to declare from college".to_owned(),
            ));
        }
        if preserve_eligibility
            && (!player.eligibility.draft_test_return_available
                || player.eligibility.remaining_seasons == 0)
        {
            return Err(CareersError::EligibilityViolation(
                "player cannot preserve return eligibility".to_owned(),
            ));
        }
        player.draft_state = if preserve_eligibility {
            DraftState::Testing {
                declaration_day: self.day,
                preserve_eligibility: true,
            }
        } else {
            player.eligibility.college_eligible = false;
            DraftState::DeclaredFinal {
                declaration_day: self.day,
            }
        };
        let program_id = player
            .current_program_id
            .clone()
            .unwrap_or_else(|| player.original_program_id.clone());
        record_player_event(
            player,
            self.day,
            &program_id,
            None,
            "draft-declared",
            vec![format!("Preserve eligibility: {preserve_eligibility}")],
        )
    }

    fn withdraw_from_draft(&mut self, player_id: &str) -> Result<(), CareersError> {
        if self.day > self.calendar.draft_withdrawal_deadline {
            return Err(CareersError::DeadlineViolation(
                "draft withdrawal deadline has passed".to_owned(),
            ));
        }
        let player = self
            .players
            .get_mut(player_id)
            .ok_or_else(|| CareersError::PlayerNotFound(player_id.to_owned()))?;
        if !matches!(
            player.draft_state,
            DraftState::Testing {
                preserve_eligibility: true,
                ..
            }
        ) || !player.eligibility.draft_test_return_available
            || player.eligibility.remaining_seasons == 0
        {
            return Err(CareersError::EligibilityViolation(
                "only a testing player with preserved eligibility can withdraw".to_owned(),
            ));
        }
        player.draft_state = DraftState::WithdrawnToCollege {
            withdrawal_day: self.day,
        };
        player.eligibility.college_eligible = true;
        player.eligibility.draft_test_return_available = false;
        let program_id = player
            .current_program_id
            .clone()
            .unwrap_or_else(|| player.original_program_id.clone());
        record_player_event(
            player,
            self.day,
            &program_id,
            None,
            "draft-withdrawn-returned",
            vec![
                "Player withdrew before the deadline and retained college eligibility.".to_owned(),
            ],
        )
    }

    fn finalize_draft_declaration(&mut self, player_id: &str) -> Result<(), CareersError> {
        if self.day <= self.calendar.draft_withdrawal_deadline || self.day > self.calendar.draft_day
        {
            return Err(CareersError::DeadlineViolation(
                "testing declaration finalizes only after withdrawal closes and before the draft"
                    .to_owned(),
            ));
        }
        let player = self
            .players
            .get_mut(player_id)
            .ok_or_else(|| CareersError::PlayerNotFound(player_id.to_owned()))?;
        let declaration_day = match player.draft_state {
            DraftState::Testing {
                declaration_day, ..
            } => declaration_day,
            _ => {
                return Err(CareersError::InvalidTransition(
                    "only a testing declaration can become final".to_owned(),
                ));
            }
        };
        player.draft_state = DraftState::DeclaredFinal { declaration_day };
        player.eligibility.college_eligible = false;
        player.eligibility.draft_test_return_available = false;
        Ok(())
    }

    fn resolve_draft_outcome(&mut self, player_id: &str) -> Result<DraftOutcome, CareersError> {
        if self.day != self.calendar.draft_day {
            return Err(CareersError::DeadlineViolation(
                "draft outcome resolves only on the configured draft day".to_owned(),
            ));
        }
        let player = self
            .players
            .get(player_id)
            .ok_or_else(|| CareersError::PlayerNotFound(player_id.to_owned()))?;
        if !matches!(player.draft_state, DraftState::DeclaredFinal { .. }) {
            return Err(CareersError::InvalidTransition(
                "draft outcome requires a final declaration".to_owned(),
            ));
        }
        let evaluation = player.mock_draft.as_ref().cloned().ok_or_else(|| {
            CareersError::InvalidTransition(
                "draft outcome requires a current mock-draft evaluation".to_owned(),
            )
        })?;
        let probability = evaluation.draft_probability_basis_points;
        let roll = deterministic_roll(self.seed, self.day, player_id, "draft-outcome", 10_000);
        let selected = roll < probability;
        let pick = if selected {
            let low = evaluation.board_low.clamp(1, 60);
            let high = evaluation.board_high.min(60).max(low);
            let span = high.saturating_sub(low).saturating_add(1);
            Some(low.saturating_add(deterministic_roll(
                self.seed,
                self.day,
                player_id,
                "draft-pick",
                span,
            )))
        } else {
            None
        };
        let player = self
            .players
            .get_mut(player_id)
            .expect("player checked above");
        player.draft_state = match pick {
            Some(pick) => DraftState::Selected {
                pick,
                draft_day: self.day,
            },
            None => DraftState::Undrafted {
                draft_day: self.day,
            },
        };
        let program_id = player
            .current_program_id
            .clone()
            .unwrap_or_else(|| player.original_program_id.clone());
        player.current_program_id = None;
        player.portal_state = PortalState::DepartedForDraft {
            program_id: program_id.clone(),
            draft_day: self.day,
        };
        record_player_event(
            player,
            self.day,
            &program_id,
            None,
            if selected {
                "draft-selected"
            } else {
                "draft-undrafted"
            },
            vec![
                format!("Probability basis points: {probability}"),
                format!("Deterministic roll: {roll}"),
                format!("Pick: {pick:?}"),
            ],
        )?;
        self.record_program_event(
            &program_id,
            player_id,
            None,
            if selected {
                "former-player-drafted"
            } else {
                "former-player-undrafted"
            },
            vec![format!("Pick: {pick:?}")],
        )?;
        Ok(DraftOutcome {
            player_id: player_id.to_owned(),
            selected,
            pick,
            probability_basis_points: probability,
            deterministic_roll: roll,
            explanations: evaluation.contributions,
        })
    }

    fn require_portal_window(&self) -> Result<(), CareersError> {
        if self.day < self.calendar.portal_open_day || self.day > self.calendar.portal_close_day {
            return Err(CareersError::DeadlineViolation(
                "portal entry is outside the active window".to_owned(),
            ));
        }
        Ok(())
    }

    fn record_program_event(
        &mut self,
        program_id: &str,
        player_id: &str,
        counterparty: Option<&str>,
        event: &str,
        explanations: Vec<String>,
    ) -> Result<(), CareersError> {
        let history = self
            .program_history
            .entry(program_id.to_owned())
            .or_default();
        history.push(CareerHistoryRecord {
            sequence: u32::try_from(history.len()).map_err(|_| {
                CareersError::InvalidModel("program history sequence overflow".to_owned())
            })?,
            day: self.day,
            player_id: player_id.to_owned(),
            program_id: program_id.to_owned(),
            counterparty_program_id: counterparty.map(str::to_owned),
            event: event.to_owned(),
            explanations,
        });
        Ok(())
    }

    fn record_pending_program_event(
        &mut self,
        event: PendingProgramEvent,
    ) -> Result<(), CareersError> {
        self.record_program_event(
            &event.program_id,
            &event.player_id,
            event.counterparty_program_id.as_deref(),
            &event.event,
            event.explanations,
        )
    }
}

pub fn completed_season_archive_digest(
    archive: &CareersCompletedSeasonArchive,
) -> Result<String, CareersError> {
    let bytes = serde_json::to_vec(&(
        archive.schema_version,
        &archive.season_id,
        archive.season_year,
        archive.completed_day,
        &archive.calendar,
        archive.source_world_revision,
        archive.source_basketball_revision,
        &archive.source_state_digest,
        &archive.players,
        &archive.program_history,
    ))
    .map_err(|error| CareersError::Serialization(error.to_string()))?;
    Ok(domain_digest(
        b"cbb-game/careers-completed-season-archive/v1\0",
        &bytes,
    ))
}

fn validate_completed_season_archives(state: &CareersState) -> Result<(), CareersError> {
    let mut previous_year = None;
    let mut season_ids = BTreeSet::new();
    for archive in &state.completed_season_archives {
        validate_schema(archive.schema_version)?;
        validate_calendar(&archive.calendar)?;
        if !valid_boundary_id(&archive.season_id, 128)
            || !season_ids.insert(archive.season_id.as_str())
            || previous_year.is_some_and(|year| archive.season_year != year + 1)
            || archive.source_state_digest.len() != 64
            || !archive
                .source_state_digest
                .bytes()
                .all(|byte| byte.is_ascii_hexdigit())
            || archive.archive_digest != completed_season_archive_digest(archive)?
        {
            return Err(CareersError::InvalidModel(
                "completed Careers season archive is malformed".to_owned(),
            ));
        }
        for (player_id, player) in &archive.players {
            if player_id != &player.player_id {
                return Err(CareersError::InvalidModel(
                    "archived player map identity is malformed".to_owned(),
                ));
            }
            validate_player(player)?;
            validate_player_temporal_state(player, archive.completed_day, &archive.calendar)?;
            if player
                .history
                .iter()
                .any(|record| record.day > archive.completed_day)
            {
                return Err(CareersError::InvalidModel(
                    "archived player history contains a future event".to_owned(),
                ));
            }
        }
        for (program_id, history) in &archive.program_history {
            if !valid_boundary_id(program_id, 128) {
                return Err(CareersError::InvalidModel(
                    "archived program identity is malformed".to_owned(),
                ));
            }
            validate_history(history, None, Some(program_id), archive.completed_day)?;
            if history.iter().any(|record| {
                !archive.players.contains_key(&record.player_id)
                    || record
                        .counterparty_program_id
                        .as_ref()
                        .is_some_and(|counterparty| {
                            !archive.program_history.contains_key(counterparty)
                        })
            }) {
                return Err(CareersError::InvalidModel(
                    "archived program history references unknown authority".to_owned(),
                ));
            }
        }
        if archive.players.values().any(|player| {
            !archive
                .program_history
                .contains_key(&player.original_program_id)
                || player
                    .current_program_id
                    .as_ref()
                    .is_some_and(|program_id| !archive.program_history.contains_key(program_id))
        }) {
            return Err(CareersError::InvalidModel(
                "archived player references unknown program authority".to_owned(),
            ));
        }
        previous_year = Some(archive.season_year);
    }
    if let (Some(context), Some(last)) = (
        state.production_context.as_ref(),
        state.completed_season_archives.last(),
    ) && (last.season_year.checked_add(1) != Some(context.season_year)
        || last.season_id == context.season_id)
    {
        return Err(CareersError::InvalidModel(
            "completed Careers archive does not precede the active production season".to_owned(),
        ));
    }
    Ok(())
}

impl CareersPlayerShard {
    pub fn validate(&self) -> Result<(), CareersError> {
        validate_schema(self.context.schema_version)?;
        if self.context.simulation_version.is_empty()
            || self.context.simulation_version.len() > 64
            || self.context.production_context.source_save_id.is_empty()
            || self.context.production_context.season_id.is_empty()
            || !self
                .context
                .program_ids
                .contains(&self.context.production_context.controlled_program_id)
        {
            return Err(CareersError::InvalidModel(
                "Careers shard context is incomplete".to_owned(),
            ));
        }
        validate_calendar(&self.context.calendar)?;
        validate_player(&self.player)?;
        validate_player_temporal_state(&self.player, self.context.day, &self.context.calendar)?;
        if self.player_digest != player_career_digest(&self.player)?
            || self
                .context
                .program_ids
                .iter()
                .any(|program_id| !valid_boundary_id(program_id, 128))
            || !self
                .context
                .program_ids
                .contains(&self.player.original_program_id)
            || self
                .player
                .current_program_id
                .as_ref()
                .is_some_and(|id| !self.context.program_ids.contains(id))
            || self.player.history.iter().any(|record| {
                !self.context.program_ids.contains(&record.program_id)
                    || record
                        .counterparty_program_id
                        .as_ref()
                        .is_some_and(|id| !self.context.program_ids.contains(id))
                    || record.day > self.context.day
            })
        {
            return Err(CareersError::InvalidModel(
                "Careers player shard digest or program authority is invalid".to_owned(),
            ));
        }
        for (program_id, cursor) in &self.program_cursors {
            if program_id != &cursor.program_id
                || !self.context.program_ids.contains(program_id)
                || cursor
                    .last_event_day
                    .is_some_and(|day| day > self.context.day)
                || !valid_digest_text(&cursor.history_digest)
            {
                return Err(CareersError::InvalidModel(
                    "Careers program-history cursor is invalid".to_owned(),
                ));
            }
        }
        Ok(())
    }

    pub fn evaluate_transfer_risk(&self) -> Result<TransferRiskEvaluation, CareersError> {
        self.validate()?;
        evaluate_risk(self.context.seed, self.context.day, &self.player)
    }

    pub fn plan_transition(
        &self,
        request: &CareersShardPlanRequest,
    ) -> Result<CareersShardTransitionPlan, CareersError> {
        self.validate()?;
        validate_schema(request.schema_version)?;
        if request.expected_authority_revision != self.context.authority_revision
            || request.expected_player_revision != self.player_revision
            || request.expected_player_digest != self.player_digest
        {
            return Err(CareersError::ShardConflict(
                "expected authority or player revision/digest is stale".to_owned(),
            ));
        }
        let mut player = self.player.clone();
        let mut program_history_appends = Vec::new();
        let result = match request.action.clone() {
            CareersShardAction::ApplyRetention {
                player_id,
                program_id,
                proposal,
            } => {
                let (outcome, event) = apply_retention_to_player(
                    self.context.seed,
                    self.context.day,
                    &mut player,
                    &player_id,
                    &program_id,
                    proposal,
                )?;
                program_history_appends.push(self.materialize_program_event(event)?);
                CareersActionResult::Retention(outcome)
            }
            CareersShardAction::UpdateMockDraft {
                player_id,
                evaluation_id,
                inputs,
            } => CareersActionResult::MockDraft(update_mock_draft_for_player(
                self.context.seed,
                &mut player,
                self.context.day,
                &self.context.calendar,
                &player_id,
                &evaluation_id,
                inputs,
            )?),
        };
        validate_player(&player)?;
        validate_player_temporal_state(&player, self.context.day, &self.context.calendar)?;
        let player_digest = player_career_digest(&player)?;
        Ok(CareersShardTransitionPlan {
            schema_version: CAREERS_SCHEMA_VERSION,
            authority_revision: self.context.authority_revision.checked_add(1).ok_or_else(
                || CareersError::InvalidModel("Careers authority revision overflow".to_owned()),
            )?,
            previous_player_revision: self.player_revision,
            player_revision: self.player_revision.checked_add(1).ok_or_else(|| {
                CareersError::InvalidModel("Careers player revision overflow".to_owned())
            })?,
            previous_player_digest: self.player_digest.clone(),
            player_digest,
            player,
            program_history_appends,
            result,
        })
    }

    fn materialize_program_event(
        &self,
        event: PendingProgramEvent,
    ) -> Result<CareerHistoryRecord, CareersError> {
        let cursor = self.program_cursors.get(&event.program_id).ok_or_else(|| {
            CareersError::InvalidModel(format!(
                "missing program-history cursor for {}",
                event.program_id
            ))
        })?;
        if cursor
            .last_event_day
            .is_some_and(|last_day| last_day > self.context.day)
        {
            return Err(CareersError::InvalidModel(
                "program history cannot move backward in time".to_owned(),
            ));
        }
        Ok(CareerHistoryRecord {
            sequence: cursor.next_sequence,
            day: self.context.day,
            player_id: event.player_id,
            program_id: event.program_id,
            counterparty_program_id: event.counterparty_program_id,
            event: event.event,
            explanations: event.explanations,
        })
    }
}

pub fn player_career_digest(player: &PlayerCareer) -> Result<String, CareersError> {
    validate_player(player)?;
    let bytes = serde_json::to_vec(&("cbb-game/careers-player-shard/v1", player))
        .map_err(|error| CareersError::Serialization(error.to_string()))?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

fn apply_retention_to_player(
    seed: u64,
    day: Day,
    player: &mut PlayerCareer,
    player_id: &str,
    program_id: &str,
    proposal: RetentionProposal,
) -> Result<(RetentionOutcome, PendingProgramEvent), CareersError> {
    validate_retention_proposal(&proposal, day)?;
    if player.player_id != player_id {
        return Err(CareersError::PlayerNotFound(player_id.to_owned()));
    }
    if player.current_program_id.as_deref() != Some(program_id)
        || matches!(
            player.portal_state,
            PortalState::Enrolled { .. }
                | PortalState::Withdrawn { .. }
                | PortalState::DepartedForDraft { .. }
        )
    {
        return Err(CareersError::InvalidTransition(
            "retention requires the player's current program before final enrollment or withdrawal"
                .to_owned(),
        ));
    }
    let risk_before = evaluate_risk(seed, day, player)?.exact_internal_risk;
    let base_improvement =
        retention_base_improvement(proposal.kind).saturating_mul(proposal.quality) / 1_000;
    let (renegotiation_decision, improvement) =
        retention_financial_adjustment(&proposal, base_improvement)?;
    player.retention_credit = player.retention_credit.saturating_add(improvement).min(500);
    let risk_after = evaluate_risk(seed, day, player)?.exact_internal_risk;
    let explanations = vec![
        risk_factor(
            "retention-action",
            proposal.quality,
            -i16::try_from(retention_base_improvement(proposal.kind)).unwrap_or(i16::MAX),
            -i32::from(improvement),
            "A credible retention action reduces specific sources of transfer pressure.",
        ),
        risk_factor(
            "remaining-uncertainty",
            risk_after,
            0,
            i32::from(risk_after),
            "Retention improves the outlook but cannot guarantee that the player stays.",
        ),
    ];
    record_player_event(
        player,
        day,
        program_id,
        None,
        "retention-action",
        vec![
            format!("Improvement: {improvement}"),
            format!("Risk changed from {risk_before} to {risk_after}"),
            format!("Renegotiation outcome: {renegotiation_decision:?}"),
        ],
    )?;
    Ok((
        RetentionOutcome {
            player_id: player_id.to_owned(),
            improvement,
            risk_before,
            risk_after,
            renegotiation_decision,
            staying_guaranteed: false,
            explanations,
        },
        PendingProgramEvent {
            program_id: program_id.to_owned(),
            player_id: player_id.to_owned(),
            counterparty_program_id: None,
            event: "retention-action".to_owned(),
            explanations: vec![format!(
                "Transfer-risk improvement {improvement}; staying remains uncertain."
            )],
        },
    ))
}

fn update_mock_draft_for_player(
    seed: u64,
    player: &mut PlayerCareer,
    day: Day,
    calendar: &CareerCalendar,
    player_id: &str,
    evaluation_id: &str,
    inputs: DraftEvaluationInputs,
) -> Result<MockDraftEvaluation, CareersError> {
    if player.player_id != player_id {
        return Err(CareersError::PlayerNotFound(player_id.to_owned()));
    }
    if !valid_boundary_id(evaluation_id, 128) {
        return Err(CareersError::InvalidModel(
            "mock-draft evaluation id must be non-empty".to_owned(),
        ));
    }
    if day >= calendar.draft_day {
        return Err(CareersError::DeadlineViolation(
            "mock-draft boards cannot update on or after draft day".to_owned(),
        ));
    }
    validate_draft_inputs(&inputs)?;
    if matches!(
        player.draft_state,
        DraftState::Selected { .. } | DraftState::Undrafted { .. }
    ) {
        return Err(CareersError::InvalidTransition(
            "a terminal draft outcome cannot receive another mock evaluation".to_owned(),
        ));
    }
    if player
        .mock_draft_history
        .iter()
        .any(|evaluation| evaluation.evaluation_id == evaluation_id)
    {
        return Err(CareersError::InvalidTransition(format!(
            "duplicate mock-draft evaluation {evaluation_id}"
        )));
    }
    let evaluation = build_mock_evaluation(
        seed,
        day,
        player_id,
        evaluation_id,
        &inputs,
        &player.eligibility,
    );
    let previous_range = player
        .mock_draft
        .as_ref()
        .map(|previous| format!("{}-{}", previous.board_low, previous.board_high));
    player.mock_draft = Some(evaluation.clone());
    player.mock_draft_history.push(evaluation.clone());
    let program_id = player
        .current_program_id
        .clone()
        .unwrap_or_else(|| player.original_program_id.clone());
    record_player_event(
        player,
        day,
        &program_id,
        None,
        "mock-draft-updated",
        vec![
            format!(
                "New range: {}-{}",
                evaluation.board_low, evaluation.board_high
            ),
            format!(
                "Previous range: {}",
                previous_range.unwrap_or_else(|| "none".to_owned())
            ),
            format!("Tier: {:?}", evaluation.tier),
        ],
    )?;
    Ok(evaluation)
}

/// Use the saved Careers seed and day when evaluating a bounded roster projection.
pub fn evaluate_risk(
    seed: u64,
    day: Day,
    player: &PlayerCareer,
) -> Result<TransferRiskEvaluation, CareersError> {
    validate_risk_inputs(&player.transfer_risk_inputs)?;
    let inputs = &player.transfer_risk_inputs;
    let mut contributions = vec![
        weighted_risk(
            "role-satisfaction",
            inputs.role_dissatisfaction,
            1_700,
            "Playing-time and role dissatisfaction increase portal pressure.",
        ),
        weighted_risk(
            "coach-trust",
            inputs.coach_trust_deficit,
            1_500,
            "Weak coach trust and coach continuity increase risk.",
        ),
        weighted_risk(
            "team-outlook",
            inputs.team_outlook_deficit,
            700,
            "Poor team outlook makes alternatives more attractive.",
        ),
        weighted_risk(
            "compensation-market-gap",
            inputs.compensation_market_gap,
            1_200,
            "A quoted compensation gap increases outside interest; no cash is booked here.",
        ),
        weighted_risk(
            "development-confidence",
            inputs.development_confidence_deficit,
            1_000,
            "Low draft-development confidence increases movement pressure.",
        ),
        weighted_risk(
            "teammate-relationships",
            inputs.teammate_conflict,
            700,
            "Teammate conflict weakens attachment.",
        ),
        weighted_risk(
            "system-fit",
            inputs.system_mismatch,
            700,
            "System mismatch increases the value of other roles.",
        ),
        weighted_risk(
            "location",
            inputs.location_pressure,
            600,
            "Location and homesickness can increase movement pressure.",
        ),
        weighted_risk(
            "discipline-academics",
            inputs.discipline_academic_pressure,
            500,
            "Discipline and academic pressure affect transfer viability.",
        ),
        weighted_risk(
            "outside-interest",
            inputs.outside_interest,
            1_400,
            "Credible outside interest increases portal pressure.",
        ),
        weighted_risk(
            "stability",
            inputs.stability,
            -1_200,
            "Personal stability resists movement.",
        ),
        weighted_risk(
            "buyout-friction",
            inputs.buyout_friction,
            -500,
            "A quoted buyout can reduce opportunity without being re-ledgered.",
        ),
    ];
    contributions.push(risk_factor(
        "retention-credit",
        player.retention_credit,
        -10_000,
        -i32::from(player.retention_credit),
        "Completed retention work lowers but never eliminates transfer risk.",
    ));
    let total = contributions
        .iter()
        .map(|contribution| contribution.contribution)
        .sum::<i32>()
        .clamp(25, 1_000);
    let exact = u16::try_from(total).unwrap_or(1_000);
    let confidence = inputs.staff_information_confidence;
    let uncertainty_width = (1_000_u16.saturating_sub(confidence)) * 3 / 10;
    let jitter_span = uncertainty_width.saturating_add(1);
    let jitter = i32::from(deterministic_roll(
        seed,
        day,
        &player.player_id,
        "risk-information",
        jitter_span,
    )) - i32::from(uncertainty_width / 2);
    let displayed = (i32::from(exact) + jitter).clamp(0, 1_000) as u16;
    let half_width = uncertainty_width / 2;
    let low = displayed.saturating_sub(half_width);
    let high = displayed.saturating_add(half_width).min(1_000);
    Ok(TransferRiskEvaluation {
        exact_internal_risk: exact,
        displayed_estimate: displayed,
        displayed_low: low,
        displayed_high: high,
        information_confidence: confidence,
        tier: risk_tier(displayed),
        retention_credit: player.retention_credit,
        contributions,
    })
}

fn action_metadata(action: &CareersAction) -> (ActionReceiptKind, Option<&str>) {
    match action {
        CareersAction::AddPlayer { .. } => (ActionReceiptKind::AddPlayer, None),
        CareersAction::AdvanceToDay { .. } => (ActionReceiptKind::AdvanceDay, None),
        CareersAction::ApplyRetention { player_id, .. } => {
            (ActionReceiptKind::Retention, Some(player_id))
        }
        CareersAction::ResolvePortalChoice { player_id, .. } => {
            (ActionReceiptKind::PortalChoice, Some(player_id))
        }
        CareersAction::EnterPortal { .. } => (ActionReceiptKind::EnterPortal, None),
        CareersAction::MakeContactable { .. } => (ActionReceiptKind::Contactable, None),
        CareersAction::RegisterPortalContact { .. } => (ActionReceiptKind::Contact, None),
        CareersAction::SubmitPortalOffer { player_id, .. } => {
            (ActionReceiptKind::Offer, Some(player_id))
        }
        CareersAction::CommitToPortalOffer { .. } => (ActionReceiptKind::Commit, None),
        CareersAction::ReturnToOriginalProgram { .. } => (ActionReceiptKind::Return, None),
        CareersAction::EnrollAtNewProgram { .. } => (ActionReceiptKind::Enroll, None),
        CareersAction::UpdateMockDraft { player_id, .. } => {
            (ActionReceiptKind::MockDraft, Some(player_id))
        }
        CareersAction::DeclareForDraft { .. } => (ActionReceiptKind::DeclareDraft, None),
        CareersAction::WithdrawFromDraft { .. } => (ActionReceiptKind::WithdrawDraft, None),
        CareersAction::FinalizeDraftDeclaration { .. } => (ActionReceiptKind::FinalizeDraft, None),
        CareersAction::ResolveDraftOutcome { player_id, .. } => {
            (ActionReceiptKind::DraftOutcome, Some(player_id))
        }
    }
}

fn receipt_integrity_hash(
    action_id: &str,
    action_kind: ActionReceiptKind,
    subject_id: Option<&str>,
    action_digest: &str,
    result_digest: &str,
) -> blake3::Hash {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/careers-action-receipt/v2\0");
    hasher.update(action_id.as_bytes());
    hasher.update(&[0, action_kind as u8]);
    if let Some(subject_id) = subject_id {
        hasher.update(subject_id.as_bytes());
    }
    hasher.update(&[0]);
    hasher.update(action_digest.as_bytes());
    hasher.update(&[0]);
    hasher.update(result_digest.as_bytes());
    hasher.finalize()
}

fn receipt_result_matches_metadata(
    action_kind: ActionReceiptKind,
    subject_id: Option<&str>,
    result: &CareersActionResult,
) -> bool {
    match (action_kind, result) {
        (
            ActionReceiptKind::AddPlayer
            | ActionReceiptKind::AdvanceDay
            | ActionReceiptKind::EnterPortal
            | ActionReceiptKind::Contactable
            | ActionReceiptKind::Contact
            | ActionReceiptKind::Commit
            | ActionReceiptKind::Return
            | ActionReceiptKind::Enroll
            | ActionReceiptKind::DeclareDraft
            | ActionReceiptKind::WithdrawDraft
            | ActionReceiptKind::FinalizeDraft,
            CareersActionResult::Applied,
        ) => subject_id.is_none(),
        (ActionReceiptKind::Retention, CareersActionResult::Retention(outcome)) => {
            subject_id == Some(outcome.player_id.as_str())
        }
        (ActionReceiptKind::PortalChoice, CareersActionResult::PortalChoice(decision)) => {
            subject_id == Some(decision.player_id.as_str())
        }
        (ActionReceiptKind::Offer, CareersActionResult::PortalOffer(offer)) => {
            subject_id == Some(offer.player_id.as_str())
        }
        (ActionReceiptKind::MockDraft, CareersActionResult::MockDraft(evaluation)) => {
            subject_id == Some(evaluation.player_id.as_str())
        }
        (ActionReceiptKind::DraftOutcome, CareersActionResult::Draft(outcome)) => {
            subject_id == Some(outcome.player_id.as_str())
        }
        _ => false,
    }
}

fn build_mock_evaluation(
    seed: u64,
    day: Day,
    player_id: &str,
    evaluation_id: &str,
    inputs: &DraftEvaluationInputs,
    eligibility: &EligibilityState,
) -> MockDraftEvaluation {
    let mut contributions = vec![
        draft_factor(
            "current-ability",
            inputs.current_ability,
            1_800,
            "Current basketball ability anchors the board.",
        ),
        draft_factor(
            "projected-ceiling",
            inputs.projected_ceiling,
            1_500,
            "Projected ceiling raises long-term professional value.",
        ),
        draft_factor(
            "production",
            inputs.production,
            1_300,
            "College production supports translation confidence.",
        ),
        draft_factor(
            "efficiency",
            inputs.efficiency,
            1_000,
            "Efficiency distinguishes productive roles from empty volume.",
        ),
        draft_factor(
            "measurements",
            inputs.measurements,
            800,
            "Age-adjusted measurements affect role translation.",
        ),
        draft_factor(
            "competition",
            inputs.competition,
            600,
            "Competition quality affects production translation.",
        ),
        draft_factor(
            "exposure-performance",
            inputs.exposure_performance,
            600,
            "High-exposure play matters without one-game dominance.",
        ),
        draft_factor(
            "medical-durability",
            inputs.medical_durability,
            700,
            "Medical and durability outlook changes selection confidence.",
        ),
        draft_factor(
            "work-reputation",
            inputs.work_reputation,
            500,
            "Work habits and professional reputation affect confidence.",
        ),
        draft_factor(
            "positional-scarcity",
            inputs.positional_scarcity,
            600,
            "Scarcity under the active class context affects the board.",
        ),
        draft_factor(
            "class-strength",
            inputs.draft_class_strength,
            -800,
            "A stronger draft class increases competition for selections.",
        ),
        draft_factor(
            "injury-risk",
            inputs.injury_risk,
            -800,
            "Injury risk reduces selection confidence.",
        ),
    ];
    let age_penalty = i32::from(inputs.age.saturating_sub(19)) * -25;
    contributions.push(DraftContribution {
        factor: "age-curve".to_owned(),
        contribution: age_penalty,
        explanation: "Age changes development runway and expected upside.".to_owned(),
    });
    let total = contributions
        .iter()
        .map(|contribution| contribution.contribution)
        .sum::<i32>()
        .clamp(0, 1_000);
    let confidence =
        (inputs.competition + inputs.exposure_performance + inputs.medical_durability) / 3;
    let range_width = 6_u16.saturating_add((1_000 - confidence) / 40);
    let base_board = 101_u16.saturating_sub(u16::try_from(total).unwrap_or(1_000) / 10);
    let jitter_span = range_width.saturating_add(1);
    let jitter = i32::from(deterministic_roll_with_extra(
        seed,
        day,
        player_id,
        "mock-board",
        evaluation_id,
        jitter_span,
    )) - i32::from(range_width / 2);
    let board_estimate = (i32::from(base_board) + jitter).clamp(1, 100) as u16;
    let board_low = board_estimate.saturating_sub(range_width / 2).max(1);
    let board_high = board_estimate.saturating_add(range_width / 2).min(100);
    let probability = u16::try_from(total.saturating_mul(10))
        .unwrap_or(10_000)
        .min(9_900);
    let tier = match board_estimate {
        1..=14 => DraftProjectionTier::Lottery,
        15..=30 => DraftProjectionTier::FirstRound,
        31..=60 => DraftProjectionTier::SecondRound,
        61..=75 => DraftProjectionTier::Fringe,
        _ => DraftProjectionTier::ReturnRecommended,
    };
    let expected_return_value = inputs
        .projected_ceiling
        .saturating_sub(inputs.current_ability)
        .saturating_add(u16::from(eligibility.remaining_seasons) * 100)
        .min(1_000);
    let mut strengths = Vec::new();
    let mut concerns = Vec::new();
    for (label, value) in [
        ("current ability", inputs.current_ability),
        ("projected ceiling", inputs.projected_ceiling),
        ("production", inputs.production),
        ("efficiency", inputs.efficiency),
        ("measurements", inputs.measurements),
        ("medical durability", inputs.medical_durability),
        ("work reputation", inputs.work_reputation),
    ] {
        if value >= 750 {
            strengths.push(label.to_owned());
        } else if value <= 400 {
            concerns.push(label.to_owned());
        }
    }
    if inputs.draft_class_strength >= 750 {
        concerns.push("strong draft class".to_owned());
    }
    MockDraftEvaluation {
        evaluation_id: evaluation_id.to_owned(),
        player_id: player_id.to_owned(),
        board_estimate,
        board_low,
        board_high,
        draft_probability_basis_points: probability,
        tier,
        confidence,
        expected_return_value,
        strengths,
        concerns,
        contributions,
    }
}

fn portal_offer_explanation(offer: &PortalOffer, contact: &PortalContact) -> Vec<RiskContribution> {
    let guaranteed_score = u16::try_from(
        offer
            .quoted_terms
            .guaranteed_package()
            .max(0)
            .saturating_div(100_000)
            .min(1_000),
    )
    .unwrap_or(1_000);
    let endorsement_score = u16::try_from(
        offer
            .quoted_terms
            .estimated_endorsement_opportunity
            .max(0)
            .saturating_div(100_000)
            .min(1_000),
    )
    .unwrap_or(1_000);
    let buyout_score = u16::try_from(
        offer
            .quoted_terms
            .required_old_program_buyout
            .max(0)
            .saturating_div(100_000)
            .min(1_000),
    )
    .unwrap_or(1_000);
    vec![
        weighted_risk(
            "quoted-guarantee",
            guaranteed_score,
            2_000,
            "Institutional and collective guarantees are quoted from the economy authority.",
        ),
        weighted_risk(
            "estimated-endorsement",
            endorsement_score,
            500,
            "Independent endorsement is presentation opportunity, not cash.",
        ),
        weighted_risk(
            "required-buyout",
            buyout_score,
            -800,
            "The externally quoted buyout reduces acquisition feasibility.",
        ),
        weighted_risk(
            "role-fit",
            offer.role_fit.max(contact.role_fit),
            2_000,
            "Immediate role and playing-time fit matter heavily in the portal.",
        ),
        weighted_risk(
            "system-fit",
            offer.system_fit.max(contact.system_fit),
            1_500,
            "System fit affects immediate translation.",
        ),
        weighted_risk(
            "coach-relationship",
            offer.relationship_fit.max(contact.coach_relationship),
            1_500,
            "Coach connection affects trust in a compressed timeline.",
        ),
        weighted_risk(
            "location-fit",
            contact.location_fit,
            800,
            "Location remains an explainable preference.",
        ),
        weighted_risk(
            "winning-outlook",
            contact.winning_outlook,
            900,
            "Team outlook affects portal interest.",
        ),
    ]
}

fn retention_financial_adjustment(
    proposal: &RetentionProposal,
    base_improvement: u16,
) -> Result<(RenegotiationDecision, u16), CareersError> {
    if proposal.kind != RetentionActionKind::RenegotiateCompensation {
        return Ok((RenegotiationDecision::NotApplicable, base_improvement));
    }
    let quote = proposal.quoted_terms.as_ref().ok_or_else(|| {
        CareersError::InvalidModel(
            "compensation renegotiation requires externally quoted terms".to_owned(),
        )
    })?;
    let market_reference = proposal.market_reference_guarantee.ok_or_else(|| {
        CareersError::InvalidModel(
            "compensation renegotiation requires a market reference".to_owned(),
        )
    })?;
    if market_reference <= 0 {
        return Err(CareersError::InvalidModel(
            "market reference must be positive".to_owned(),
        ));
    }
    let guarantee = quote.guaranteed_package();
    if guarantee >= market_reference {
        Ok((
            RenegotiationDecision::AcceptedForConsideration,
            base_improvement,
        ))
    } else if guarantee.saturating_mul(4) >= market_reference.saturating_mul(3) {
        Ok((
            RenegotiationDecision::Countered,
            base_improvement.saturating_mul(2) / 3,
        ))
    } else {
        Ok((RenegotiationDecision::Declined, 0))
    }
}

fn retention_base_improvement(kind: RetentionActionKind) -> u16 {
    match kind {
        RetentionActionKind::DiscussRolePath => 140,
        RetentionActionKind::ClarifyDevelopmentPlan => 110,
        RetentionActionKind::RenegotiateCompensation => 150,
        RetentionActionKind::AddCoachChangeProtection => 130,
        RetentionActionKind::OfferLeadershipRole => 70,
        RetentionActionKind::PresentDraftFeedback => 100,
        RetentionActionKind::ResolveConflict => 130,
    }
}

fn validate_player(player: &PlayerCareer) -> Result<(), CareersError> {
    validate_schema(player.schema_version)?;
    if !valid_boundary_id(&player.player_id, 128)
        || !valid_boundary_id(&player.original_program_id, 128)
        || player
            .current_program_id
            .as_ref()
            .is_some_and(|program_id| !valid_boundary_id(program_id, 128))
        || player.retention_credit > 500
    {
        return Err(CareersError::InvalidModel(
            "player identity or retention state is invalid".to_owned(),
        ));
    }
    validate_risk_inputs(&player.transfer_risk_inputs)?;
    validate_portal_state(player)?;
    for (program_id, contact) in &player.contacts {
        if program_id != &contact.program_id {
            return Err(CareersError::InvalidModel(
                "portal contact key does not match program".to_owned(),
            ));
        }
        validate_contact(contact, contact.contacted_day)?;
    }
    for (offer_id, offer) in &player.offers {
        if offer_id != &offer.id || offer.player_id != player.player_id {
            return Err(CareersError::InvalidModel(
                "portal offer ownership is invalid".to_owned(),
            ));
        }
        validate_offer(offer)?;
        if offer.explanation.is_empty() {
            return Err(CareersError::InvalidModel(
                "stored portal offers require generated explanations".to_owned(),
            ));
        }
        for explanation in &offer.explanation {
            validate_risk_contribution(explanation)?;
        }
    }
    if player
        .mock_draft
        .as_ref()
        .is_some_and(|evaluation| evaluation.player_id != player.player_id)
        || player
            .mock_draft_history
            .iter()
            .any(|evaluation| evaluation.player_id != player.player_id)
    {
        return Err(CareersError::InvalidModel(
            "mock-draft evaluation ownership is invalid".to_owned(),
        ));
    }
    for evaluation in &player.mock_draft_history {
        validate_mock_evaluation(evaluation)?;
    }
    if let Some(evaluation) = &player.mock_draft {
        validate_mock_evaluation(evaluation)?;
    }
    let evaluation_ids = player
        .mock_draft_history
        .iter()
        .map(|evaluation| &evaluation.evaluation_id)
        .collect::<BTreeSet<_>>();
    if evaluation_ids.len() != player.mock_draft_history.len() {
        return Err(CareersError::InvalidModel(
            "mock-draft evaluation ids must be unique".to_owned(),
        ));
    }
    if player.mock_draft.as_ref() != player.mock_draft_history.last() {
        return Err(CareersError::InvalidModel(
            "current mock-draft evaluation must be the latest history entry".to_owned(),
        ));
    }
    match player.draft_state {
        DraftState::Testing {
            preserve_eligibility: false,
            ..
        } => {
            return Err(CareersError::InvalidModel(
                "testing draft state must preserve eligibility".to_owned(),
            ));
        }
        DraftState::DeclaredFinal { .. }
        | DraftState::Selected { .. }
        | DraftState::Undrafted { .. }
            if player.eligibility.college_eligible =>
        {
            return Err(CareersError::InvalidModel(
                "final professional draft state cannot retain college eligibility".to_owned(),
            ));
        }
        DraftState::WithdrawnToCollege { .. } if !player.eligibility.college_eligible => {
            return Err(CareersError::InvalidModel(
                "withdrawn draft state must retain college eligibility".to_owned(),
            ));
        }
        DraftState::Selected { pick, .. } if !(1..=60).contains(&pick) => {
            return Err(CareersError::InvalidModel(
                "selected draft pick must be between 1 and 60".to_owned(),
            ));
        }
        DraftState::Selected { .. } | DraftState::Undrafted { .. }
            if !matches!(player.portal_state, PortalState::DepartedForDraft { .. })
                || player.current_program_id.is_some() =>
        {
            return Err(CareersError::InvalidModel(
                "terminal draft outcomes must complete the college departure".to_owned(),
            ));
        }
        _ => {}
    }
    validate_history(&player.history, Some(&player.player_id), None, Day::MAX)
}

fn validate_portal_state(player: &PlayerCareer) -> Result<(), CareersError> {
    match &player.portal_state {
        PortalState::NotInPortal
        | PortalState::Exploring { .. }
        | PortalState::Entered { .. }
        | PortalState::Contactable { .. }
            if player.current_program_id.as_ref() != Some(&player.original_program_id) =>
        {
            return Err(CareersError::InvalidModel(
                "pre-enrollment portal state must retain the original current program".to_owned(),
            ));
        }
        PortalState::Committed {
            program_id,
            offer_id,
            ..
        } => {
            let offer = player.offers.get(offer_id).ok_or_else(|| {
                CareersError::InvalidModel("portal commitment references missing offer".to_owned())
            })?;
            if &offer.program_id != program_id {
                return Err(CareersError::InvalidModel(
                    "portal commitment program does not match offer".to_owned(),
                ));
            }
            if !valid_boundary_id(program_id, 128) || !valid_boundary_id(offer_id, 128) {
                return Err(CareersError::InvalidModel(
                    "portal commitment identity is invalid".to_owned(),
                ));
            }
            if program_id == &player.original_program_id
                || player.current_program_id.as_ref() != Some(&player.original_program_id)
            {
                return Err(CareersError::InvalidModel(
                    "portal commitment must target a different program before enrollment"
                        .to_owned(),
                ));
            }
        }
        PortalState::Enrolled { program_id, .. } => {
            if player.current_program_id.as_ref() != Some(program_id)
                || program_id == &player.original_program_id
                || !player
                    .offers
                    .values()
                    .any(|offer| &offer.program_id == program_id)
            {
                return Err(CareersError::InvalidModel(
                    "enrolled portal program must be a distinct, offered current program"
                        .to_owned(),
                ));
            }
        }
        PortalState::DepartedForDraft { program_id, .. } => {
            if program_id.is_empty()
                || player.current_program_id.is_some()
                || !matches!(
                    player.draft_state,
                    DraftState::Selected { .. } | DraftState::Undrafted { .. }
                )
            {
                return Err(CareersError::InvalidModel(
                    "professional departure must reference the final college program and a terminal draft outcome"
                        .to_owned(),
                ));
            }
        }
        PortalState::Withdrawn {
            returned_to_original: true,
            program_id,
            ..
        } if program_id.as_ref() != Some(&player.original_program_id)
            || player.current_program_id.as_ref() != Some(&player.original_program_id) =>
        {
            return Err(CareersError::InvalidModel(
                "portal return must point to the original program".to_owned(),
            ));
        }
        _ => {}
    }
    Ok(())
}

fn validate_risk_inputs(inputs: &TransferRiskInputs) -> Result<(), CareersError> {
    if [
        inputs.role_dissatisfaction,
        inputs.coach_trust_deficit,
        inputs.team_outlook_deficit,
        inputs.compensation_market_gap,
        inputs.development_confidence_deficit,
        inputs.teammate_conflict,
        inputs.system_mismatch,
        inputs.location_pressure,
        inputs.discipline_academic_pressure,
        inputs.outside_interest,
        inputs.stability,
        inputs.buyout_friction,
        inputs.staff_information_confidence,
    ]
    .into_iter()
    .any(|value| value > 1_000)
    {
        return Err(CareersError::InvalidModel(
            "transfer-risk inputs must be between 0 and 1,000".to_owned(),
        ));
    }
    Ok(())
}

fn validate_calendar(calendar: &CareerCalendar) -> Result<(), CareersError> {
    if !(calendar.portal_open_day <= calendar.portal_close_day
        && calendar.portal_close_day <= calendar.portal_commitment_deadline
        && calendar.portal_commitment_deadline <= calendar.enrollment_deadline
        && calendar.draft_declaration_deadline <= calendar.draft_withdrawal_deadline
        && calendar.draft_withdrawal_deadline < calendar.draft_day)
    {
        return Err(CareersError::InvalidModel(
            "career calendar deadlines are not ordered".to_owned(),
        ));
    }
    Ok(())
}

fn validate_retention_proposal(proposal: &RetentionProposal, day: Day) -> Result<(), CareersError> {
    if proposal.quality > 1_000 || proposal.attention_cost == 0 {
        return Err(CareersError::InvalidModel(
            "retention proposal quality or attention cost is invalid".to_owned(),
        ));
    }
    if let Some(quote) = &proposal.quoted_terms {
        validate_financial_quote(quote)?;
        if day > quote.valid_through_day {
            return Err(CareersError::DeadlineViolation(
                "retention financial quote has expired".to_owned(),
            ));
        }
    }
    if proposal
        .market_reference_guarantee
        .is_some_and(|amount| amount < 0)
    {
        return Err(CareersError::InvalidModel(
            "market reference cannot be negative".to_owned(),
        ));
    }
    match proposal.kind {
        RetentionActionKind::RenegotiateCompensation
            if proposal.quoted_terms.is_none() || proposal.market_reference_guarantee.is_none() =>
        {
            return Err(CareersError::InvalidModel(
                "compensation renegotiation requires an immutable quote and market reference"
                    .to_owned(),
            ));
        }
        RetentionActionKind::RenegotiateCompensation => {}
        _ if proposal.quoted_terms.is_some() || proposal.market_reference_guarantee.is_some() => {
            return Err(CareersError::InvalidModel(
                "financial terms are only valid for compensation renegotiation".to_owned(),
            ));
        }
        _ => {}
    }
    Ok(())
}

fn validate_financial_quote(quote: &FinancialTermsQuote) -> Result<(), CareersError> {
    validate_schema(quote.schema_version)?;
    if !valid_boundary_id(&quote.source_quote_id, 128)
        || [
            quote.institutional_guarantee,
            quote.collective_guarantee,
            quote.estimated_endorsement_opportunity,
            quote.required_old_program_buyout,
        ]
        .into_iter()
        .any(|amount| amount < 0)
        || !(1..=4).contains(&quote.term_years)
    {
        return Err(CareersError::InvalidModel(
            "financial quote contains invalid immutable terms".to_owned(),
        ));
    }
    if quote
        .institutional_guarantee
        .checked_add(quote.collective_guarantee)
        .and_then(|package| package.checked_add(quote.required_old_program_buyout))
        .and_then(|guaranteed| guaranteed.checked_add(quote.estimated_endorsement_opportunity))
        .is_none()
    {
        return Err(CareersError::InvalidModel(
            "financial quote totals overflow integer cents".to_owned(),
        ));
    }
    Ok(())
}

fn validate_mock_evaluation(evaluation: &MockDraftEvaluation) -> Result<(), CareersError> {
    if !valid_boundary_id(&evaluation.evaluation_id, 128)
        || !valid_boundary_id(&evaluation.player_id, 128)
        || evaluation.board_low == 0
        || evaluation.board_low > evaluation.board_estimate
        || evaluation.board_estimate > evaluation.board_high
        || evaluation.board_high > 100
        || evaluation.draft_probability_basis_points > 10_000
        || evaluation.confidence > 1_000
        || evaluation.expected_return_value > 1_000
    {
        return Err(CareersError::InvalidModel(
            "mock-draft evaluation range or confidence is invalid".to_owned(),
        ));
    }
    if evaluation
        .strengths
        .iter()
        .chain(&evaluation.concerns)
        .any(|item| !valid_boundary_text(item, 120))
    {
        return Err(CareersError::InvalidModel(
            "mock-draft evidence text is invalid".to_owned(),
        ));
    }
    for contribution in &evaluation.contributions {
        validate_draft_contribution(contribution)?;
    }
    Ok(())
}

fn validate_contact(contact: &PortalContact, current_day: Day) -> Result<(), CareersError> {
    if !valid_boundary_id(&contact.program_id, 128)
        || contact.contacted_day > current_day
        || [
            contact.coach_relationship,
            contact.role_fit,
            contact.system_fit,
            contact.location_fit,
            contact.winning_outlook,
        ]
        .into_iter()
        .any(|value| value > 1_000)
    {
        return Err(CareersError::InvalidModel(
            "portal contact is invalid".to_owned(),
        ));
    }
    Ok(())
}

fn validate_offer(offer: &PortalOffer) -> Result<(), CareersError> {
    validate_schema(offer.schema_version)?;
    validate_financial_quote(&offer.quoted_terms)?;
    if !valid_boundary_id(&offer.id, 128)
        || !valid_boundary_id(&offer.program_id, 128)
        || !valid_boundary_id(&offer.player_id, 128)
        || !valid_boundary_text(&offer.expected_role, 80)
        || [offer.role_fit, offer.system_fit, offer.relationship_fit]
            .into_iter()
            .any(|value| value > 1_000)
    {
        return Err(CareersError::InvalidModel(
            "portal offer is invalid".to_owned(),
        ));
    }
    Ok(())
}

fn validate_return_clearance(clearance: &ReturnClearanceQuote) -> Result<(), CareersError> {
    validate_schema(clearance.schema_version)?;
    if !valid_boundary_id(&clearance.source_quote_id, 128)
        || !valid_boundary_id(&clearance.original_program_id, 128)
        || clearance.relationship_viability > 1_000
    {
        return Err(CareersError::InvalidModel(
            "return-clearance quote is invalid".to_owned(),
        ));
    }
    Ok(())
}

fn validate_draft_inputs(inputs: &DraftEvaluationInputs) -> Result<(), CareersError> {
    if inputs.age < 17
        || [
            inputs.measurements,
            inputs.current_ability,
            inputs.projected_ceiling,
            inputs.production,
            inputs.efficiency,
            inputs.competition,
            inputs.exposure_performance,
            inputs.medical_durability,
            inputs.work_reputation,
            inputs.positional_scarcity,
            inputs.draft_class_strength,
            inputs.professional_ambition,
            inputs.injury_risk,
        ]
        .into_iter()
        .any(|value| value > 1_000)
    {
        return Err(CareersError::InvalidModel(
            "draft evaluation inputs are invalid".to_owned(),
        ));
    }
    Ok(())
}

fn validate_history(
    history: &[CareerHistoryRecord],
    required_player: Option<&str>,
    required_program: Option<&str>,
    current_day: Day,
) -> Result<(), CareersError> {
    let mut previous_day = None;
    for (index, record) in history.iter().enumerate() {
        if record.sequence
            != u32::try_from(index)
                .map_err(|_| CareersError::InvalidModel("history overflow".to_owned()))?
            || !valid_boundary_id(&record.player_id, 128)
            || !valid_boundary_id(&record.program_id, 128)
            || !valid_boundary_text(&record.event, 80)
            || record.explanations.is_empty()
            || record
                .explanations
                .iter()
                .any(|explanation| !valid_boundary_text(explanation, 512))
            || record
                .counterparty_program_id
                .as_ref()
                .is_some_and(|program_id| !valid_boundary_id(program_id, 128))
            || record.day > current_day
            || previous_day.is_some_and(|day| record.day < day)
            || required_player.is_some_and(|player| player != record.player_id)
            || required_program.is_some_and(|program| program != record.program_id)
        {
            return Err(CareersError::InvalidModel(
                "career history is malformed".to_owned(),
            ));
        }
        previous_day = Some(record.day);
    }
    Ok(())
}

fn ensure_transfer_eligibility(eligibility: &EligibilityState) -> Result<(), CareersError> {
    if !eligibility.college_eligible
        || !eligibility.transfer_eligible
        || !eligibility.academically_eligible
        || eligibility.remaining_seasons == 0
    {
        return Err(CareersError::EligibilityViolation(
            "player is not eligible to transfer and enroll".to_owned(),
        ));
    }
    Ok(())
}

fn validate_player_temporal_state(
    player: &PlayerCareer,
    day: Day,
    calendar: &CareerCalendar,
) -> Result<(), CareersError> {
    let portal_day = match player.portal_state {
        PortalState::NotInPortal => None,
        PortalState::Exploring { entered_day, .. }
        | PortalState::Entered { entered_day, .. }
        | PortalState::Contactable { entered_day, .. } => Some(entered_day),
        PortalState::Committed { committed_day, .. } => Some(committed_day),
        PortalState::Withdrawn { withdrawal_day, .. } => Some(withdrawal_day),
        PortalState::Enrolled { enrollment_day, .. } => Some(enrollment_day),
        PortalState::DepartedForDraft { draft_day, .. } => Some(draft_day),
    };
    let draft_day = match player.draft_state {
        DraftState::CollegeEligible => None,
        DraftState::Testing {
            declaration_day, ..
        }
        | DraftState::DeclaredFinal { declaration_day } => Some(declaration_day),
        DraftState::WithdrawnToCollege { withdrawal_day } => Some(withdrawal_day),
        DraftState::Selected { draft_day, .. } | DraftState::Undrafted { draft_day } => {
            Some(draft_day)
        }
    };
    if portal_day.is_some_and(|event_day| event_day > day)
        || draft_day.is_some_and(|event_day| event_day > day)
    {
        return Err(CareersError::InvalidModel(
            "career state contains a portal or draft transition from a future day".to_owned(),
        ));
    }
    match player.portal_state {
        PortalState::Exploring { entered_day, .. }
        | PortalState::Entered { entered_day, .. }
        | PortalState::Contactable { entered_day, .. }
            if entered_day < calendar.portal_open_day
                || entered_day > calendar.portal_close_day =>
        {
            return Err(CareersError::InvalidModel(
                "portal entry day is outside the configured window".to_owned(),
            ));
        }
        PortalState::Committed { committed_day, .. }
            if committed_day > calendar.portal_commitment_deadline =>
        {
            return Err(CareersError::InvalidModel(
                "portal commitment is after the configured deadline".to_owned(),
            ));
        }
        PortalState::Withdrawn { withdrawal_day, .. }
        | PortalState::Enrolled {
            enrollment_day: withdrawal_day,
            ..
        } if withdrawal_day > calendar.enrollment_deadline => {
            return Err(CareersError::InvalidModel(
                "portal terminal transition is after the enrollment deadline".to_owned(),
            ));
        }
        PortalState::DepartedForDraft { draft_day, .. } if draft_day != calendar.draft_day => {
            return Err(CareersError::InvalidModel(
                "professional departure must occur on the configured draft day".to_owned(),
            ));
        }
        _ => {}
    }
    match player.draft_state {
        DraftState::Testing {
            declaration_day, ..
        }
        | DraftState::DeclaredFinal { declaration_day }
            if declaration_day > calendar.draft_declaration_deadline =>
        {
            return Err(CareersError::InvalidModel(
                "draft declaration is after the configured deadline".to_owned(),
            ));
        }
        DraftState::WithdrawnToCollege { withdrawal_day }
            if withdrawal_day > calendar.draft_withdrawal_deadline =>
        {
            return Err(CareersError::InvalidModel(
                "draft withdrawal is after the configured deadline".to_owned(),
            ));
        }
        DraftState::Selected { draft_day, .. } | DraftState::Undrafted { draft_day }
            if draft_day != calendar.draft_day =>
        {
            return Err(CareersError::InvalidModel(
                "terminal draft outcome must occur on the configured draft day".to_owned(),
            ));
        }
        _ => {}
    }
    Ok(())
}

fn validate_immutable_offer_quotes(
    players: &BTreeMap<String, PlayerCareer>,
) -> Result<(), CareersError> {
    let mut quotes_by_source = BTreeMap::<&str, &FinancialTermsQuote>::new();
    for offer in players.values().flat_map(|player| player.offers.values()) {
        match quotes_by_source.entry(&offer.quoted_terms.source_quote_id) {
            std::collections::btree_map::Entry::Vacant(entry) => {
                entry.insert(&offer.quoted_terms);
            }
            std::collections::btree_map::Entry::Occupied(entry)
                if entry.get() != &&offer.quoted_terms =>
            {
                return Err(CareersError::InvalidModel(format!(
                    "economy quote {} was reused with different immutable terms",
                    offer.quoted_terms.source_quote_id
                )));
            }
            std::collections::btree_map::Entry::Occupied(_) => {}
        }
    }
    Ok(())
}

fn validate_risk_contribution(contribution: &RiskContribution) -> Result<(), CareersError> {
    if !valid_boundary_text(&contribution.factor, 80)
        || contribution.input > 1_000
        || contribution.weight_basis_points.unsigned_abs() > 10_000
        || contribution.contribution.unsigned_abs() > 1_000
        || !valid_boundary_text(&contribution.explanation, 512)
    {
        return Err(CareersError::InvalidModel(
            "risk contribution is invalid".to_owned(),
        ));
    }
    Ok(())
}

fn validate_draft_contribution(contribution: &DraftContribution) -> Result<(), CareersError> {
    if !valid_boundary_text(&contribution.factor, 80)
        || contribution.contribution.unsigned_abs() > 1_000
        || !valid_boundary_text(&contribution.explanation, 512)
    {
        return Err(CareersError::InvalidModel(
            "draft contribution is invalid".to_owned(),
        ));
    }
    Ok(())
}

fn valid_boundary_id(value: &str, max_length: usize) -> bool {
    !value.is_empty()
        && value.len() <= max_length
        && value.trim() == value
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b':' | b'.'))
}

fn valid_boundary_text(value: &str, max_length: usize) -> bool {
    !value.trim().is_empty() && value.len() <= max_length && !value.chars().any(char::is_control)
}

fn valid_digest_text(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn portal_return_possible(state: &PortalState) -> bool {
    match state {
        PortalState::Exploring {
            return_possible, ..
        }
        | PortalState::Committed {
            return_possible, ..
        } => *return_possible,
        PortalState::Entered { intent, .. } | PortalState::Contactable { intent, .. } => {
            *intent == PortalIntent::ExploreWithReturnPossible
        }
        PortalState::NotInPortal
        | PortalState::Withdrawn { .. }
        | PortalState::Enrolled { .. }
        | PortalState::DepartedForDraft { .. } => false,
    }
}

fn record_player_event(
    player: &mut PlayerCareer,
    day: Day,
    program_id: &str,
    counterparty: Option<&str>,
    event: &str,
    explanations: Vec<String>,
) -> Result<(), CareersError> {
    player.history.push(CareerHistoryRecord {
        sequence: u32::try_from(player.history.len())
            .map_err(|_| CareersError::InvalidModel("player history overflow".to_owned()))?,
        day,
        player_id: player.player_id.clone(),
        program_id: program_id.to_owned(),
        counterparty_program_id: counterparty.map(str::to_owned),
        event: event.to_owned(),
        explanations,
    });
    Ok(())
}

fn weighted_risk(
    factor: &str,
    input: u16,
    weight_basis_points: i16,
    explanation: &str,
) -> RiskContribution {
    RiskContribution {
        factor: factor.to_owned(),
        input,
        weight_basis_points,
        contribution: i32::from(input) * i32::from(weight_basis_points) / 10_000,
        explanation: explanation.to_owned(),
    }
}

fn risk_factor(
    factor: &str,
    input: u16,
    weight_basis_points: i16,
    contribution: i32,
    explanation: &str,
) -> RiskContribution {
    RiskContribution {
        factor: factor.to_owned(),
        input,
        weight_basis_points,
        contribution,
        explanation: explanation.to_owned(),
    }
}

fn draft_factor(
    factor: &str,
    input: u16,
    weight_basis_points: i16,
    explanation: &str,
) -> DraftContribution {
    DraftContribution {
        factor: factor.to_owned(),
        contribution: i32::from(input) * i32::from(weight_basis_points) / 10_000,
        explanation: explanation.to_owned(),
    }
}

fn risk_tier(value: u16) -> TransferRiskTier {
    match value {
        0..=199 => TransferRiskTier::Low,
        200..=399 => TransferRiskTier::Watch,
        400..=599 => TransferRiskTier::Elevated,
        600..=799 => TransferRiskTier::High,
        _ => TransferRiskTier::Critical,
    }
}

fn deterministic_roll(seed: u64, day: Day, entity: &str, domain: &str, modulus: u16) -> u16 {
    deterministic_roll_with_extra(seed, day, entity, domain, "", modulus)
}

fn deterministic_roll_with_extra(
    seed: u64,
    day: Day,
    entity: &str,
    domain: &str,
    extra: &str,
    modulus: u16,
) -> u16 {
    if modulus == 0 {
        return 0;
    }
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/careers-roll/v1\0");
    hasher.update(&seed.to_le_bytes());
    hasher.update(&day.to_le_bytes());
    hasher.update(entity.as_bytes());
    hasher.update(&[0]);
    hasher.update(domain.as_bytes());
    hasher.update(&[0]);
    hasher.update(extra.as_bytes());
    let bytes = hasher.finalize();
    u16::from_le_bytes([bytes.as_bytes()[0], bytes.as_bytes()[1]]) % modulus
}

fn domain_digest(domain: &[u8], bytes: &[u8]) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(domain);
    hasher.update(bytes);
    hasher.finalize().to_hex().to_string()
}

fn validate_schema(actual: u16) -> Result<(), CareersError> {
    if actual != CAREERS_SCHEMA_VERSION {
        return Err(CareersError::SchemaMismatch {
            expected: CAREERS_SCHEMA_VERSION,
            actual,
        });
    }
    Ok(())
}
