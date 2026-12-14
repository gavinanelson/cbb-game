use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::RECRUITING_SCHEMA_VERSION;
use crate::models::{
    BoardEntry, BoardPriority, BuyoutTerm, ChallengeOutcome, ChallengeTrigger,
    CommitmentHistoryEntry, CommitmentLevel, CommitmentReasonVector, CommitmentState,
    ConsiderationStage, ExpectedRole, FlipDecision, InterestContribution, InterestDimension,
    InterestEvaluation, InterestVector, NamedContribution, PendingAttention, PitchCoach,
    ProgramCourtship, PromiseImportance, PromiseKind, PromiseStatus, Prospect, ProspectRecruitment,
    RecruitingAuditEvent, RecruitingBoard, RecruitingOffer, RecruitingPitch, RecruitingPromise,
    RecruitingState, ScheduledVisit, Score, ScoutedTalentProfile, ScoutedValue, ScoutingEvidence,
    ScoutingExplanation, ScoutingReport, SigningException, TalentProfile, VisitOutcome,
};

const MAX_SCORE: Score = 1_000;
const COMMITMENT_REASON_TOTAL: u32 = 10_000;

#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum RecruitingError {
    #[error("schema version {actual} is not supported; expected {expected}")]
    SchemaMismatch { expected: u16, actual: u16 },
    #[error("invalid recruiting model: {0}")]
    InvalidModel(String),
    #[error("duplicate {kind} id: {id}")]
    Duplicate { kind: &'static str, id: String },
    #[error("prospect not found: {0}")]
    ProspectNotFound(String),
    #[error("program not found: {0}")]
    ProgramNotFound(String),
    #[error("prospect {prospect_id} is not on program {program_id}'s board")]
    NotOnBoard {
        program_id: String,
        prospect_id: String,
    },
    #[error("program {program_id} has no courtship with prospect {prospect_id}")]
    CourtshipMissing {
        program_id: String,
        prospect_id: String,
    },
    #[error("program {program_id} has not offered prospect {prospect_id}")]
    OfferMissing {
        program_id: String,
        prospect_id: String,
    },
    #[error(
        "attention budget exceeded for program {program_id}: {requested} requested, {remaining} remaining"
    )]
    AttentionBudgetExceeded {
        program_id: String,
        requested: u16,
        remaining: u16,
    },
    #[error("program {0} has no visits remaining")]
    VisitBudgetExceeded(String),
    #[error("invalid commitment transition: {0}")]
    InvalidTransition(String),
    #[error("promise not found: {0}")]
    PromiseNotFound(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AttentionOutcome {
    pub program_id: String,
    pub prospect_id: String,
    pub points_spent: u16,
    pub marginal_impact: Score,
    pub explanations: Vec<NamedContribution>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PromiseImpact {
    pub prospect_id: String,
    pub program_id: String,
    pub affected_promises: Vec<String>,
    pub role_fit_change: Score,
    pub trust_change: Score,
    pub security_change: Score,
    pub explanations: Vec<NamedContribution>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case", tag = "action")]
pub enum RecruitingAction {
    AddProspect {
        prospect: Prospect,
    },
    ConfigureProgram {
        program_id: String,
        weekly_attention_budget: u16,
        visit_budget: u16,
    },
    AddToBoard {
        program_id: String,
        prospect_id: String,
        priority: BoardPriority,
    },
    RemoveFromBoard {
        program_id: String,
        prospect_id: String,
    },
    SetBoardPriority {
        program_id: String,
        prospect_id: String,
        priority: BoardPriority,
    },
    SetProgramFit {
        program_id: String,
        prospect_id: String,
        fit: InterestVector,
    },
    AllocateAttention {
        program_id: String,
        prospect_id: String,
        points: u16,
    },
    Pitch {
        program_id: String,
        prospect_id: String,
        points: u16,
        coach: PitchCoach,
        theme: InterestDimension,
    },
    WithdrawOffer {
        program_id: String,
        prospect_id: String,
    },
    CancelVisit {
        program_id: String,
        prospect_id: String,
        visit_id: String,
    },
    AdvanceWeek,
    ScheduleVisit {
        program_id: String,
        prospect_id: String,
        visit_id: String,
        scheduled_week: u16,
        themes: Vec<InterestDimension>,
    },
    CompleteScheduledVisit {
        program_id: String,
        prospect_id: String,
        visit_id: String,
        presentation_quality: u16,
        coach_involvement: u16,
    },
    CompleteVisit {
        program_id: String,
        prospect_id: String,
        visit_id: String,
        themes: Vec<InterestDimension>,
        presentation_quality: u16,
        coach_involvement: u16,
    },
    SubmitOffer {
        prospect_id: String,
        offer: RecruitingOffer,
    },
    UpdateConsideration {
        prospect_id: String,
        stage: ConsiderationStage,
        program_ids: Vec<String>,
    },
    Commit {
        prospect_id: String,
        program_id: String,
        level: CommitmentLevel,
    },
    Sign {
        prospect_id: String,
    },
    Enroll {
        prospect_id: String,
        season: u16,
    },
    Challenge {
        prospect_id: String,
        challenger_program_id: String,
        trigger: ChallengeTrigger,
        signing_exception: Option<SigningException>,
    },
    RecordCompetingSigning {
        prospect_id: String,
        program_id: String,
        competing_position: String,
        competing_public_grade: u16,
    },
    ResolvePromiseHonestly {
        prospect_id: String,
        program_id: String,
        promise_id: String,
        resolution: String,
    },
    Scout {
        program_id: String,
        prospect_id: String,
        evaluator_skill: u16,
        sample_quality: u16,
        competition_translation: u16,
        access: u16,
        evidence: Vec<ScoutingEvidence>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecruitingPlan {
    pub schema_version: u16,
    pub actions: Vec<RecruitingAction>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case", tag = "result")]
pub enum ActionResult {
    Applied,
    Attention(AttentionOutcome),
    Visit(VisitOutcome),
    Challenge(FlipDecision),
    PromiseImpact(PromiseImpact),
    Scouting(ScoutingReport),
}

impl ProgramCourtship {
    // Decay only prior weeks' work. The coach's queued points and the AI's
    // new allocations both enter at full value before weekly decisions.
    fn retained_momentum(&self) -> Score {
        self.momentum.saturating_mul(60) / 100
    }

    fn retained_relationship(&self) -> Score {
        self.relationship.saturating_mul(97) / 100
    }

    fn pending_gains(&self) -> PendingAttention {
        let planned = self.pending_attention.unwrap_or_default();
        PendingAttention {
            momentum: planned.momentum.min(MAX_SCORE - self.retained_momentum()),
            relationship: planned
                .relationship
                .min(MAX_SCORE - self.retained_relationship()),
        }
    }
}

impl RecruitingState {
    pub fn new(
        simulation_version: impl Into<String>,
        cycle_id: impl Into<String>,
        seed: u64,
    ) -> Self {
        Self {
            schema_version: RECRUITING_SCHEMA_VERSION,
            simulation_version: simulation_version.into(),
            cycle_id: cycle_id.into(),
            seed,
            revision: 0,
            week: 0,
            production_context: None,
            prospects: BTreeMap::new(),
            boards: BTreeMap::new(),
            audit: Vec::new(),
        }
    }

    pub fn validate(&self) -> Result<(), RecruitingError> {
        validate_schema(self.schema_version)?;
        if self.simulation_version.is_empty() || self.cycle_id.is_empty() {
            return Err(RecruitingError::InvalidModel(
                "simulation_version and cycle_id must be non-empty".to_owned(),
            ));
        }
        if let Some(context) = &self.production_context
            && (self.cycle_id != context.season_id.as_str()
                || context.season_year < 1900
                || !self.boards.contains_key(context.user_program_id.as_str()))
        {
            return Err(RecruitingError::InvalidModel(
                "production cycle context does not match the season or user program".to_owned(),
            ));
        }
        if let Some(context) = &self.production_context
            && !context.projected_vacancies.is_empty()
            && (context.projected_vacancies.len() != self.boards.len()
                || self
                    .boards
                    .keys()
                    .any(|program_id| !context.projected_vacancies.contains_key(program_id)))
        {
            return Err(RecruitingError::InvalidModel(
                "production vacancy authority must cover every configured program".to_owned(),
            ));
        }

        for (prospect_id, recruitment) in &self.prospects {
            validate_prospect(&recruitment.prospect)?;
            if prospect_id != &recruitment.prospect.id {
                return Err(RecruitingError::InvalidModel(format!(
                    "prospect map key {prospect_id} does not match embedded id {}",
                    recruitment.prospect.id
                )));
            }
            if self.production_context.is_some()
                && (recruitment
                    .prospect
                    .canonical_player_id
                    .as_ref()
                    .is_none_or(|player_id| player_id.as_str() != prospect_id)
                    || recruitment.prospect.identity.is_none())
            {
                return Err(RecruitingError::InvalidModel(format!(
                    "production prospect {prospect_id} lacks canonical player identity"
                )));
            }
            for (program_id, courtship) in &recruitment.courtships {
                if program_id != &courtship.program_id {
                    return Err(RecruitingError::InvalidModel(format!(
                        "courtship map key {program_id} does not match embedded id {}",
                        courtship.program_id
                    )));
                }
                if !self
                    .boards
                    .get(program_id)
                    .is_some_and(|board| board.entries.contains_key(prospect_id))
                {
                    return Err(RecruitingError::InvalidModel(format!(
                        "courtship {program_id}/{prospect_id} lacks a matching board entry"
                    )));
                }
                validate_courtship(courtship)?;
                if let Some(pending) = courtship.pending_attention
                    && (self
                        .production_context
                        .as_ref()
                        .is_none_or(|context| context.user_program_id.as_str() != program_id)
                        || self.boards[program_id].entries[prospect_id].attention_this_week == 0
                        || !(0..=MAX_SCORE).contains(&pending.momentum)
                        || !(0..=MAX_SCORE).contains(&pending.relationship))
                {
                    return Err(RecruitingError::InvalidModel(
                        "Invalid pending recruiting attention.".to_owned(),
                    ));
                }
                if let Some(pitch) = &courtship.last_pitch
                    && (pitch.week > self.week
                        || pitch.points == 0
                        || !(0..=2 * MAX_SCORE).contains(&pitch.impact))
                {
                    return Err(RecruitingError::InvalidModel(
                        "Invalid recruiting pitch.".to_owned(),
                    ));
                }
                if let Some(snapshot) = &courtship.last_week {
                    if snapshot.week > self.week
                        || [snapshot.standing, snapshot.previous_standing]
                            .iter()
                            .any(|rank| {
                                *rank == 0 || usize::from(*rank) > recruitment.courtships.len()
                            })
                    {
                        return Err(RecruitingError::InvalidModel(
                            "Invalid weekly standings.".to_owned(),
                        ));
                    }
                    validate_commitment(&snapshot.previous_commitment, &recruitment.courtships)?;
                    validate_commitment(&snapshot.commitment, &recruitment.courtships)?;
                }
            }
            for (program_id, report) in &recruitment.scouting_reports {
                if !self.boards.contains_key(program_id) || report.prospect_id != *prospect_id {
                    return Err(RecruitingError::InvalidModel(format!(
                        "scouting report {program_id}/{prospect_id} has invalid ownership"
                    )));
                }
                validate_scouting_report(report)?;
            }
            validate_commitment(&recruitment.commitment, &recruitment.courtships)?;
        }

        for (program_id, board) in &self.boards {
            validate_schema(board.schema_version)?;
            if program_id != &board.program_id {
                return Err(RecruitingError::InvalidModel(format!(
                    "board map key {program_id} does not match embedded id {}",
                    board.program_id
                )));
            }
            if self.production_context.is_some()
                && sim_models::ProgramId::new(program_id.clone()).is_err()
            {
                return Err(RecruitingError::InvalidModel(format!(
                    "production board {program_id} is not a canonical program ID"
                )));
            }
            let used = board
                .entries
                .values()
                .map(|entry| u32::from(entry.attention_this_week))
                .sum::<u32>();
            if used > u32::from(board.weekly_attention_budget) {
                return Err(RecruitingError::InvalidModel(format!(
                    "program {program_id} used {used} attention with a {} budget",
                    board.weekly_attention_budget
                )));
            }
            for (prospect_id, entry) in &board.entries {
                if prospect_id != &entry.prospect_id || !self.prospects.contains_key(prospect_id) {
                    return Err(RecruitingError::InvalidModel(format!(
                        "program {program_id} has invalid board entry {prospect_id}"
                    )));
                }
                if let Some(player_id) = &entry.replacement_for
                    && (!entry.active || sim_models::PlayerId::new(player_id.clone()).is_err())
                {
                    return Err(RecruitingError::InvalidModel(
                        "Invalid recruiting replacement assignment.".to_owned(),
                    ));
                }
            }
        }

        Ok(())
    }

    pub fn authoritative_digest(&self) -> Result<String, RecruitingError> {
        self.validate()?;
        let bytes = serde_json::to_vec(self)
            .map_err(|error| RecruitingError::InvalidModel(error.to_string()))?;
        let mut hasher = blake3::Hasher::new();
        hasher.update(b"cbb-game/recruiting-state/v1\0");
        hasher.update(&bytes);
        Ok(hasher.finalize().to_hex().to_string())
    }

    pub fn apply_action(
        &mut self,
        action: RecruitingAction,
    ) -> Result<ActionResult, RecruitingError> {
        let mut candidate = self.clone();
        let result = candidate.apply_action_in_place(action)?;
        if candidate.production_context.is_some() {
            candidate.revision = candidate
                .revision
                .checked_add(1)
                .ok_or_else(|| RecruitingError::InvalidModel("revision overflow".to_owned()))?;
        }
        candidate.validate()?;
        *self = candidate;
        Ok(result)
    }

    pub fn apply_plan(
        &mut self,
        plan: &RecruitingPlan,
    ) -> Result<Vec<ActionResult>, RecruitingError> {
        validate_schema(plan.schema_version)?;
        let mut candidate = self.clone();
        let mut results = Vec::with_capacity(plan.actions.len());
        for action in plan.actions.iter().cloned() {
            results.push(candidate.apply_action_in_place(action)?);
        }
        if candidate.production_context.is_some() {
            candidate.revision = candidate
                .revision
                .checked_add(1)
                .ok_or_else(|| RecruitingError::InvalidModel("revision overflow".to_owned()))?;
        }
        candidate.validate()?;
        *self = candidate;
        Ok(results)
    }

    /// This week's queued points, excluding any decay of prior weeks' work.
    pub fn pending_interest(&self, prospect_id: &str, program_id: &str) -> Score {
        self.prospects
            .get(prospect_id)
            .and_then(|r| r.courtships.get(program_id))
            .map_or(0, |courtship| {
                let gains = courtship.pending_gains();
                gains.momentum + gains.relationship
            })
    }

    pub fn evaluate_interest(
        &self,
        prospect_id: &str,
        program_id: &str,
    ) -> Result<InterestEvaluation, RecruitingError> {
        let recruitment = self
            .prospects
            .get(prospect_id)
            .ok_or_else(|| RecruitingError::ProspectNotFound(prospect_id.to_owned()))?;
        let courtship = recruitment.courtships.get(program_id).ok_or_else(|| {
            RecruitingError::CourtshipMissing {
                program_id: program_id.to_owned(),
                prospect_id: prospect_id.to_owned(),
            }
        })?;

        let dimensions = InterestDimension::ALL
            .into_iter()
            .map(|dimension| {
                let priority_weight = recruitment.prospect.priorities.get(dimension);
                let program_fit = courtship.fit.get(dimension);
                InterestContribution {
                    dimension,
                    priority_weight,
                    program_fit,
                    contribution: program_fit.saturating_mul(Score::from(priority_weight)) / 100,
                }
            })
            .collect::<Vec<_>>();
        let mut modifiers = vec![
            named(
                "relationship",
                courtship.relationship,
                "Durable trust and coach relationship built over time.",
            ),
            named(
                "visit",
                courtship.visit_impact,
                "Visit impact reinforces demonstrated fit.",
            ),
            named(
                "momentum",
                courtship.momentum,
                "Recent attention creates short-lived momentum.",
            ),
            named(
                "teammates",
                courtship.teammate_influence,
                "Teammate and network influence.",
            ),
            named(
                "trust",
                courtship.trust,
                "Confidence that the program will honor its pitch.",
            ),
            named(
                "risk",
                -courtship.risk_penalty,
                "Eligibility, instability, and promise risk.",
            ),
        ];
        if let (Some(context), Some(offer)) = (&self.production_context, &courtship.offer) {
            let prospect = &recruitment.prospect;
            modifiers.push(named(
                "nil",
                prospect.nil_points(offer),
                "Guaranteed annual NIL relative to public market value.",
            ));
            if let Some(role) = offer.court_role {
                modifiers.push(named(
                    "court-role",
                    context.role_points(prospect, program_id, role),
                    "On-court role, position and offensive system.",
                ));
            }
        }
        let total = dimensions
            .iter()
            .map(|item| item.contribution)
            .chain(modifiers.iter().map(|item| item.contribution))
            .fold(0, Score::saturating_add);

        Ok(InterestEvaluation {
            program_id: program_id.to_owned(),
            dimensions,
            modifiers,
            total,
        })
    }

    pub(crate) fn apply_action_in_place(
        &mut self,
        action: RecruitingAction,
    ) -> Result<ActionResult, RecruitingError> {
        self.resume_legacy_cycle()?;
        match action {
            RecruitingAction::AddProspect { prospect } => {
                self.add_prospect(prospect)?;
                Ok(ActionResult::Applied)
            }
            RecruitingAction::ConfigureProgram {
                program_id,
                weekly_attention_budget,
                visit_budget,
            } => {
                self.configure_program(program_id, weekly_attention_budget, visit_budget)?;
                Ok(ActionResult::Applied)
            }
            RecruitingAction::AddToBoard {
                program_id,
                prospect_id,
                priority,
            } => {
                self.add_to_board(&program_id, &prospect_id, priority)?;
                Ok(ActionResult::Applied)
            }
            RecruitingAction::RemoveFromBoard {
                program_id,
                prospect_id,
            } => {
                self.remove_from_board(&program_id, &prospect_id)?;
                Ok(ActionResult::Applied)
            }
            RecruitingAction::SetBoardPriority {
                program_id,
                prospect_id,
                priority,
            } => {
                self.set_board_priority(&program_id, &prospect_id, priority)?;
                Ok(ActionResult::Applied)
            }
            RecruitingAction::SetProgramFit {
                program_id,
                prospect_id,
                fit,
            } => {
                self.set_program_fit(&program_id, &prospect_id, fit)?;
                Ok(ActionResult::Applied)
            }
            RecruitingAction::AllocateAttention {
                program_id,
                prospect_id,
                points,
            } => self
                .allocate_attention(&program_id, &prospect_id, points, None)
                .map(ActionResult::Attention),
            RecruitingAction::Pitch {
                program_id,
                prospect_id,
                points,
                coach,
                theme,
            } => self
                .allocate_attention(&program_id, &prospect_id, points, Some((coach, theme)))
                .map(ActionResult::Attention),
            RecruitingAction::WithdrawOffer {
                program_id,
                prospect_id,
            } => {
                self.withdraw_offer(&program_id, &prospect_id)?;
                Ok(ActionResult::Applied)
            }
            RecruitingAction::CancelVisit {
                program_id,
                prospect_id,
                visit_id,
            } => {
                self.cancel_visit(&program_id, &prospect_id, &visit_id)?;
                Ok(ActionResult::Applied)
            }
            RecruitingAction::AdvanceWeek => {
                self.advance_week();
                Ok(ActionResult::Applied)
            }
            RecruitingAction::ScheduleVisit {
                program_id,
                prospect_id,
                visit_id,
                scheduled_week,
                themes,
            } => {
                self.schedule_visit(&program_id, &prospect_id, visit_id, scheduled_week, themes)?;
                Ok(ActionResult::Applied)
            }
            RecruitingAction::CompleteScheduledVisit {
                program_id,
                prospect_id,
                visit_id,
                presentation_quality,
                coach_involvement,
            } => self
                .complete_scheduled_visit(
                    &program_id,
                    &prospect_id,
                    &visit_id,
                    presentation_quality,
                    coach_involvement,
                )
                .map(ActionResult::Visit),
            RecruitingAction::CompleteVisit {
                program_id,
                prospect_id,
                visit_id,
                themes,
                presentation_quality,
                coach_involvement,
            } => self
                .complete_visit(
                    &program_id,
                    &prospect_id,
                    visit_id,
                    themes,
                    presentation_quality,
                    coach_involvement,
                )
                .map(ActionResult::Visit),
            RecruitingAction::SubmitOffer { prospect_id, offer } => {
                self.submit_offer(&prospect_id, offer)?;
                Ok(ActionResult::Applied)
            }
            RecruitingAction::UpdateConsideration {
                prospect_id,
                stage,
                program_ids,
            } => {
                self.update_consideration(&prospect_id, stage, program_ids)?;
                Ok(ActionResult::Applied)
            }
            RecruitingAction::Commit {
                prospect_id,
                program_id,
                level,
            } => {
                self.make_commitment(&prospect_id, &program_id, level)?;
                Ok(ActionResult::Applied)
            }
            RecruitingAction::Sign { prospect_id } => {
                self.sign(&prospect_id)?;
                Ok(ActionResult::Applied)
            }
            RecruitingAction::Enroll {
                prospect_id,
                season,
            } => {
                self.enroll(&prospect_id, season)?;
                Ok(ActionResult::Applied)
            }
            RecruitingAction::Challenge {
                prospect_id,
                challenger_program_id,
                trigger,
                signing_exception,
            } => self
                .challenge_commitment(
                    &prospect_id,
                    &challenger_program_id,
                    trigger,
                    signing_exception,
                )
                .map(ActionResult::Challenge),
            RecruitingAction::RecordCompetingSigning {
                prospect_id,
                program_id,
                competing_position,
                competing_public_grade,
            } => self
                .record_competing_signing(
                    &prospect_id,
                    &program_id,
                    &competing_position,
                    competing_public_grade,
                )
                .map(ActionResult::PromiseImpact),
            RecruitingAction::ResolvePromiseHonestly {
                prospect_id,
                program_id,
                promise_id,
                resolution,
            } => {
                self.resolve_promise_honestly(&prospect_id, &program_id, &promise_id, resolution)?;
                Ok(ActionResult::Applied)
            }
            RecruitingAction::Scout {
                program_id,
                prospect_id,
                evaluator_skill,
                sample_quality,
                competition_translation,
                access,
                evidence,
            } => self
                .conduct_scouting(
                    &program_id,
                    &prospect_id,
                    evaluator_skill,
                    sample_quality,
                    competition_translation,
                    access,
                    evidence,
                )
                .map(ActionResult::Scouting),
        }
    }

    fn add_prospect(&mut self, prospect: Prospect) -> Result<(), RecruitingError> {
        validate_prospect(&prospect)?;
        if self.prospects.contains_key(&prospect.id) {
            return Err(RecruitingError::Duplicate {
                kind: "prospect",
                id: prospect.id,
            });
        }
        self.prospects.insert(
            prospect.id.clone(),
            ProspectRecruitment {
                prospect,
                scouting_reports: BTreeMap::new(),
                courtships: BTreeMap::new(),
                commitment: CommitmentState::Open,
                commitment_history: Vec::new(),
            },
        );
        Ok(())
    }

    fn configure_program(
        &mut self,
        program_id: String,
        weekly_attention_budget: u16,
        visit_budget: u16,
    ) -> Result<(), RecruitingError> {
        if program_id.is_empty() || weekly_attention_budget == 0 {
            return Err(RecruitingError::InvalidModel(
                "program id must be non-empty and attention budget must be positive".to_owned(),
            ));
        }
        if self.boards.contains_key(&program_id) {
            return Err(RecruitingError::Duplicate {
                kind: "program",
                id: program_id,
            });
        }
        self.boards.insert(
            program_id.clone(),
            RecruitingBoard {
                schema_version: RECRUITING_SCHEMA_VERSION,
                program_id,
                weekly_attention_budget,
                visits_remaining: visit_budget,
                entries: BTreeMap::new(),
            },
        );
        Ok(())
    }

    fn add_to_board(
        &mut self,
        program_id: &str,
        prospect_id: &str,
        priority: BoardPriority,
    ) -> Result<(), RecruitingError> {
        if !self.prospects.contains_key(prospect_id) {
            return Err(RecruitingError::ProspectNotFound(prospect_id.to_owned()));
        }
        let board = self
            .boards
            .get_mut(program_id)
            .ok_or_else(|| RecruitingError::ProgramNotFound(program_id.to_owned()))?;
        if let Some(existing) = board.entries.get_mut(prospect_id) {
            if existing.active {
                return Err(RecruitingError::Duplicate {
                    kind: "board entry",
                    id: format!("{program_id}/{prospect_id}"),
                });
            }
            existing.active = true;
            existing.priority = priority;
            return Ok(());
        }
        board.entries.insert(
            prospect_id.to_owned(),
            BoardEntry {
                prospect_id: prospect_id.to_owned(),
                priority,
                active: true,
                replacement_for: None,
                attention_this_week: 0,
                total_attention: 0,
            },
        );
        Ok(())
    }

    fn remove_from_board(
        &mut self,
        program_id: &str,
        prospect_id: &str,
    ) -> Result<(), RecruitingError> {
        if self.production_context.is_some()
            && let Some(recruitment) = self.prospects.get(prospect_id)
            && let Some(courtship) = recruitment.courtships.get(program_id)
            && self.week < self.signing_week(recruitment.prospect.pool)
            && (courtship.offer.is_some() || !courtship.scheduled_visits.is_empty())
        {
            return Err(RecruitingError::InvalidTransition(
                "Withdraw the pending offer and cancel scheduled visits before removing this target.".to_owned(),
            ));
        }
        let board = self
            .boards
            .get_mut(program_id)
            .ok_or_else(|| RecruitingError::ProgramNotFound(program_id.to_owned()))?;
        let entry =
            board
                .entries
                .get_mut(prospect_id)
                .ok_or_else(|| RecruitingError::NotOnBoard {
                    program_id: program_id.to_owned(),
                    prospect_id: prospect_id.to_owned(),
                })?;
        if !entry.active {
            return Err(RecruitingError::NotOnBoard {
                program_id: program_id.to_owned(),
                prospect_id: prospect_id.to_owned(),
            });
        }
        entry.active = false;
        entry.replacement_for = None;
        self.audit.push(RecruitingAuditEvent {
            week: self.week,
            event: "prospect-removed-from-board".to_owned(),
            prospect_id: Some(prospect_id.to_owned()),
            program_id: Some(program_id.to_owned()),
            explanations: vec![named(
                "board-status",
                0,
                "The pursuit is inactive while its scouting and relationship history are preserved.",
            )],
        });
        Ok(())
    }

    fn set_board_priority(
        &mut self,
        program_id: &str,
        prospect_id: &str,
        priority: BoardPriority,
    ) -> Result<(), RecruitingError> {
        let board = self
            .boards
            .get_mut(program_id)
            .ok_or_else(|| RecruitingError::ProgramNotFound(program_id.to_owned()))?;
        let entry = board
            .entries
            .get_mut(prospect_id)
            .filter(|entry| entry.active)
            .ok_or_else(|| RecruitingError::NotOnBoard {
                program_id: program_id.to_owned(),
                prospect_id: prospect_id.to_owned(),
            })?;
        entry.priority = priority;
        Ok(())
    }

    fn set_program_fit(
        &mut self,
        program_id: &str,
        prospect_id: &str,
        fit: InterestVector,
    ) -> Result<(), RecruitingError> {
        validate_interest_vector(&fit)?;
        require_board_entry(self, program_id, prospect_id)?;
        let recruitment = self
            .prospects
            .get_mut(prospect_id)
            .ok_or_else(|| RecruitingError::ProspectNotFound(prospect_id.to_owned()))?;
        recruitment.courtships.insert(
            program_id.to_owned(),
            ProgramCourtship::new(program_id, fit),
        );
        Ok(())
    }

    fn spend_attention(
        &mut self,
        program_id: &str,
        prospect_id: &str,
        points: u16,
    ) -> Result<Score, RecruitingError> {
        require_courtship(self, program_id, prospect_id)?;
        self.require_open_recruitment(program_id, prospect_id)?;
        if points == 0 {
            return Err(RecruitingError::InvalidModel(
                "Attention must be positive".to_owned(),
            ));
        }
        let board = self
            .boards
            .get_mut(program_id)
            .ok_or_else(|| RecruitingError::ProgramNotFound(program_id.to_owned()))?;
        let spent = board
            .entries
            .values()
            .map(|entry| entry.attention_this_week)
            .fold(0_u16, u16::saturating_add);
        let remaining = board.weekly_attention_budget.saturating_sub(spent);
        if points > remaining {
            return Err(RecruitingError::AttentionBudgetExceeded {
                program_id: program_id.to_owned(),
                requested: points,
                remaining,
            });
        }
        let entry =
            board
                .entries
                .get_mut(prospect_id)
                .ok_or_else(|| RecruitingError::NotOnBoard {
                    program_id: program_id.to_owned(),
                    prospect_id: prospect_id.to_owned(),
                })?;
        let before = entry.attention_this_week;
        let after = before.saturating_add(points);
        let marginal_impact = attention_curve(after).saturating_sub(attention_curve(before));
        entry.attention_this_week = after;
        entry.total_attention = entry.total_attention.saturating_add(u32::from(points));

        Ok(marginal_impact)
    }

    fn allocate_attention(
        &mut self,
        program_id: &str,
        prospect_id: &str,
        points: u16,
        pitch: Option<(PitchCoach, InterestDimension)>,
    ) -> Result<AttentionOutcome, RecruitingError> {
        let raw = self.spend_attention(program_id, prospect_id, points)?;
        let recruitment = self
            .prospects
            .get_mut(prospect_id)
            .ok_or_else(|| RecruitingError::ProspectNotFound(prospect_id.to_owned()))?;
        let courtship = recruitment.courtships.get_mut(program_id).ok_or_else(|| {
            RecruitingError::CourtshipMissing {
                program_id: program_id.to_owned(),
                prospect_id: prospect_id.to_owned(),
            }
        })?;
        // A credible pitch on a personal priority beats a generic call. A poor
        // match earns less, even with the right coach. Use the same finite budget.
        let marginal_impact = if let Some((coach, theme)) = pitch {
            let weight = Score::from(recruitment.prospect.priorities.get(theme));
            let fit = courtship.fit.get(theme);
            let specialty = if coach.specializes_in(theme) { 20 } else { 0 };
            raw * (40 + weight / 2 + fit / 20 + specialty) / 100
        } else {
            raw
        };
        let deferred = self
            .production_context
            .as_ref()
            .is_some_and(|context| context.user_program_id.as_str() == program_id);
        let impact = if deferred {
            let before = courtship.pending_gains();
            courtship.pending_attention = Some(PendingAttention {
                momentum: clamp_score(before.momentum + marginal_impact),
                relationship: clamp_score(before.relationship + marginal_impact / 3),
            });
            let after = courtship.pending_gains();
            after.momentum + after.relationship - before.momentum - before.relationship
        } else {
            let before = courtship.momentum + courtship.relationship;
            courtship.momentum = clamp_score(courtship.momentum.saturating_add(marginal_impact));
            courtship.relationship =
                clamp_score(courtship.relationship.saturating_add(marginal_impact / 3));
            courtship.momentum + courtship.relationship - before
        };

        let marginal_rate = marginal_impact / Score::from(points);
        if let Some((coach, theme)) = pitch {
            courtship.last_pitch = Some(RecruitingPitch {
                week: self.week,
                points,
                coach,
                theme,
                impact,
            });
        }
        let explanations = vec![
            named(
                "attention",
                marginal_impact,
                if deferred {
                    "Coach attention will add interest at the end of the week."
                } else {
                    "Finite weekly coach attention created recruiting momentum."
                },
            ),
            named(
                "diminishing-returns",
                marginal_rate,
                "Marginal impact per point falls after sustained weekly attention.",
            ),
        ];
        // AI allocations are returned in the week result. Duplicating every
        // call in the persistent audit multiplies the cost of each later save.
        if self
            .production_context
            .as_ref()
            .is_none_or(|context| context.user_program_id.as_str() == program_id)
        {
            self.audit.push(RecruitingAuditEvent {
                week: self.week,
                event: "attention-allocated".to_owned(),
                prospect_id: Some(prospect_id.to_owned()),
                program_id: Some(program_id.to_owned()),
                explanations: explanations.clone(),
            });
        }
        Ok(AttentionOutcome {
            program_id: program_id.to_owned(),
            prospect_id: prospect_id.to_owned(),
            points_spent: points,
            marginal_impact,
            explanations,
        })
    }

    fn advance_week(&mut self) {
        self.week = self.week.saturating_add(1);
        for board in self.boards.values_mut() {
            for entry in board.entries.values_mut() {
                entry.attention_this_week = 0;
            }
        }
        for recruitment in self.prospects.values_mut() {
            for courtship in recruitment.courtships.values_mut() {
                let gains = courtship.pending_gains();
                courtship.momentum = courtship.retained_momentum() + gains.momentum;
                courtship.visit_impact = courtship.visit_impact.saturating_mul(85) / 100;
                courtship.relationship = courtship.retained_relationship() + gains.relationship;
                courtship.pending_attention = None;
            }
        }
    }

    fn schedule_visit(
        &mut self,
        program_id: &str,
        prospect_id: &str,
        visit_id: String,
        scheduled_week: u16,
        themes: Vec<InterestDimension>,
    ) -> Result<(), RecruitingError> {
        require_courtship(self, program_id, prospect_id)?;
        self.require_open_recruitment(program_id, prospect_id)?;
        if self.production_context.is_some()
            && scheduled_week >= self.signing_week(self.prospects[prospect_id].prospect.pool)
        {
            return Err(RecruitingError::InvalidTransition(
                "Visits must occur before signing week.".to_owned(),
            ));
        }
        if visit_id.is_empty()
            || scheduled_week <= self.week
            || themes.is_empty()
            || themes
                .iter()
                .collect::<std::collections::BTreeSet<_>>()
                .len()
                != themes.len()
        {
            return Err(RecruitingError::InvalidModel(
                "scheduled visit requires an ID, a future week, and at least one theme".to_owned(),
            ));
        }
        let board = self
            .boards
            .get_mut(program_id)
            .ok_or_else(|| RecruitingError::ProgramNotFound(program_id.to_owned()))?;
        if board.visits_remaining == 0 {
            return Err(RecruitingError::VisitBudgetExceeded(program_id.to_owned()));
        }
        let recruitment = self
            .prospects
            .get_mut(prospect_id)
            .ok_or_else(|| RecruitingError::ProspectNotFound(prospect_id.to_owned()))?;
        let courtship = recruitment.courtships.get_mut(program_id).ok_or_else(|| {
            RecruitingError::CourtshipMissing {
                program_id: program_id.to_owned(),
                prospect_id: prospect_id.to_owned(),
            }
        })?;
        if courtship
            .scheduled_visits
            .iter()
            .any(|visit| visit.visit_id == visit_id)
            || courtship
                .visits
                .iter()
                .any(|visit| visit.visit_id == visit_id)
        {
            return Err(RecruitingError::Duplicate {
                kind: "visit",
                id: visit_id,
            });
        }
        board.visits_remaining -= 1;
        courtship.scheduled_visits.push(ScheduledVisit {
            visit_id,
            scheduled_week,
            themes,
        });
        courtship
            .scheduled_visits
            .sort_by(|left, right| left.visit_id.cmp(&right.visit_id));
        Ok(())
    }

    fn cancel_visit(
        &mut self,
        program_id: &str,
        prospect_id: &str,
        visit_id: &str,
    ) -> Result<(), RecruitingError> {
        let visits = &mut self
            .prospects
            .get_mut(prospect_id)
            .and_then(|recruitment| recruitment.courtships.get_mut(program_id))
            .ok_or_else(|| RecruitingError::CourtshipMissing {
                program_id: program_id.to_owned(),
                prospect_id: prospect_id.to_owned(),
            })?
            .scheduled_visits;
        let index = visits
            .iter()
            .position(|visit| visit.visit_id == visit_id)
            .ok_or_else(|| {
                RecruitingError::InvalidTransition("This visit is not scheduled.".to_owned())
            })?;
        visits.remove(index);
        let board = self
            .boards
            .get_mut(program_id)
            .ok_or_else(|| RecruitingError::ProgramNotFound(program_id.to_owned()))?;
        board.visits_remaining = board.visits_remaining.saturating_add(1);
        Ok(())
    }

    fn complete_scheduled_visit(
        &mut self,
        program_id: &str,
        prospect_id: &str,
        visit_id: &str,
        presentation_quality: u16,
        coach_involvement: u16,
    ) -> Result<VisitOutcome, RecruitingError> {
        require_courtship(self, program_id, prospect_id)?;
        let scheduled = self
            .prospects
            .get(prospect_id)
            .and_then(|recruitment| recruitment.courtships.get(program_id))
            .and_then(|courtship| {
                courtship
                    .scheduled_visits
                    .iter()
                    .find(|visit| visit.visit_id == visit_id)
            })
            .cloned()
            .ok_or_else(|| {
                RecruitingError::InvalidTransition(format!("visit {visit_id} is not scheduled"))
            })?;
        if scheduled.scheduled_week > self.week {
            return Err(RecruitingError::InvalidTransition(format!(
                "visit {visit_id} is scheduled for week {}",
                scheduled.scheduled_week
            )));
        }
        let outcome = self.complete_visit_with_budget(
            program_id,
            prospect_id,
            scheduled.visit_id.clone(),
            scheduled.themes,
            presentation_quality,
            coach_involvement,
            false,
        )?;
        let courtship = self
            .prospects
            .get_mut(prospect_id)
            .and_then(|recruitment| recruitment.courtships.get_mut(program_id))
            .ok_or_else(|| RecruitingError::CourtshipMissing {
                program_id: program_id.to_owned(),
                prospect_id: prospect_id.to_owned(),
            })?;
        courtship
            .scheduled_visits
            .retain(|visit| visit.visit_id != visit_id);
        Ok(outcome)
    }

    #[allow(clippy::too_many_arguments)]
    fn complete_visit(
        &mut self,
        program_id: &str,
        prospect_id: &str,
        visit_id: String,
        themes: Vec<InterestDimension>,
        presentation_quality: u16,
        coach_involvement: u16,
    ) -> Result<VisitOutcome, RecruitingError> {
        self.complete_visit_with_budget(
            program_id,
            prospect_id,
            visit_id,
            themes,
            presentation_quality,
            coach_involvement,
            true,
        )
    }

    #[allow(clippy::too_many_arguments)]
    fn complete_visit_with_budget(
        &mut self,
        program_id: &str,
        prospect_id: &str,
        visit_id: String,
        themes: Vec<InterestDimension>,
        presentation_quality: u16,
        coach_involvement: u16,
        consume_budget: bool,
    ) -> Result<VisitOutcome, RecruitingError> {
        require_courtship(self, program_id, prospect_id)?;
        self.require_open_recruitment(program_id, prospect_id)?;
        if themes
            .iter()
            .collect::<std::collections::BTreeSet<_>>()
            .len()
            != themes.len()
        {
            return Err(RecruitingError::InvalidModel(
                "Visit topics cannot repeat.".to_owned(),
            ));
        }
        validate_percent("presentation_quality", presentation_quality)?;
        validate_percent("coach_involvement", coach_involvement)?;
        if themes.is_empty() {
            return Err(RecruitingError::InvalidModel(
                "visit must have at least one theme".to_owned(),
            ));
        }
        if consume_budget {
            let board = self
                .boards
                .get_mut(program_id)
                .ok_or_else(|| RecruitingError::ProgramNotFound(program_id.to_owned()))?;
            if board.visits_remaining == 0 {
                return Err(RecruitingError::VisitBudgetExceeded(program_id.to_owned()));
            }
            board.visits_remaining -= 1;
        }

        let recruitment = self
            .prospects
            .get_mut(prospect_id)
            .ok_or_else(|| RecruitingError::ProspectNotFound(prospect_id.to_owned()))?;
        let courtship = recruitment.courtships.get_mut(program_id).ok_or_else(|| {
            RecruitingError::CourtshipMissing {
                program_id: program_id.to_owned(),
                prospect_id: prospect_id.to_owned(),
            }
        })?;
        if courtship
            .visits
            .iter()
            .any(|existing| existing.visit_id == visit_id)
        {
            return Err(RecruitingError::Duplicate {
                kind: "visit",
                id: visit_id,
            });
        }
        let base = (Score::from(presentation_quality) + Score::from(coach_involvement)) * 4;
        let severe_mismatch = themes
            .iter()
            .filter(|dimension| courtship.fit.get(**dimension) < 250)
            .count() as Score;
        let base = if self.production_context.is_some() {
            let weights = themes
                .iter()
                .map(|topic| Score::from(recruitment.prospect.priorities.get(*topic)))
                .sum::<Score>();
            base * (50 + weights / themes.len() as Score / 2) / 100
        } else {
            base
        };
        let impact = base
            .saturating_sub(severe_mismatch.saturating_mul(120))
            .clamp(0, 800);
        for theme in &themes {
            if let Some(fit) = &mut courtship.pre_offer_fit {
                fit.set(*theme, clamp_score(fit.get(*theme) + impact / 12));
            }
            let current = courtship.fit.get(*theme);
            courtship
                .fit
                .set(*theme, clamp_score(current.saturating_add(impact / 12)));
        }
        courtship.visit_impact = clamp_score(courtship.visit_impact.saturating_add(impact));
        courtship.relationship = clamp_score(courtship.relationship.saturating_add(impact / 5));
        let reasons = if severe_mismatch > 0 {
            vec![
                "Visit reinforced demonstrated areas of fit.".to_owned(),
                "Severe pre-existing mismatches capped the visit's effect.".to_owned(),
            ]
        } else {
            vec![
                "Visit reinforced demonstrated areas of fit.".to_owned(),
                "Coach involvement strengthened relationship confidence.".to_owned(),
            ]
        };
        let outcome = VisitOutcome {
            visit_id,
            week: self.week,
            themes,
            presentation_quality,
            coach_involvement,
            impact,
            confidence: presentation_quality.saturating_add(coach_involvement) / 2,
            reasons,
        };
        courtship.visits.push(outcome.clone());
        Ok(outcome)
    }

    fn require_open_recruitment(
        &self,
        program_id: &str,
        prospect_id: &str,
    ) -> Result<(), RecruitingError> {
        let recruitment = self
            .prospects
            .get(prospect_id)
            .ok_or_else(|| RecruitingError::ProspectNotFound(prospect_id.to_owned()))?;
        // AI plans are prepared before advancing and applied on the new week.
        // The human's final actions must precede that same advance.
        if matches!(
            recruitment.commitment,
            CommitmentState::Signed { .. } | CommitmentState::Enrolled { .. }
        ) || self.production_context.as_ref().is_some_and(|context| {
            let deadline = self.signing_week(recruitment.prospect.pool);
            self.week > deadline
                || (self.week == deadline && context.user_program_id.as_str() == program_id)
        }) {
            return Err(RecruitingError::InvalidTransition(
                "Recruitment has closed.".to_owned(),
            ));
        }
        Ok(())
    }

    fn withdraw_offer(
        &mut self,
        program_id: &str,
        prospect_id: &str,
    ) -> Result<(), RecruitingError> {
        self.require_open_recruitment(program_id, prospect_id)?;
        let recruitment = self
            .prospects
            .get_mut(prospect_id)
            .ok_or_else(|| RecruitingError::ProspectNotFound(prospect_id.to_owned()))?;
        if recruitment.commitment.committed_program() == Some(program_id) {
            if self.production_context.is_none() || recruitment.has_qualifying_offer(program_id) {
                return Err(RecruitingError::InvalidTransition(
                    "This prospect has accepted your offer.".to_owned(),
                ));
            }
            // Allow an old ineligible verbal to be rebid before signing day.
            recruitment.commitment = CommitmentState::Open;
        }
        let courtship = recruitment.courtships.get_mut(program_id).ok_or_else(|| {
            RecruitingError::CourtshipMissing {
                program_id: program_id.to_owned(),
                prospect_id: prospect_id.to_owned(),
            }
        })?;
        let previous =
            courtship
                .pre_offer_fit
                .take()
                .ok_or_else(|| RecruitingError::OfferMissing {
                    program_id: program_id.to_owned(),
                    prospect_id: prospect_id.to_owned(),
                })?;
        courtship.offer = None;
        courtship.promises.clear();
        courtship.fit = *previous;
        Ok(())
    }

    fn submit_offer(
        &mut self,
        prospect_id: &str,
        offer: RecruitingOffer,
    ) -> Result<(), RecruitingError> {
        validate_schema(offer.schema_version)?;
        if !offer.roster_place
            || offer.playing_time_low > offer.playing_time_high
            || offer.playing_time_high > 40
            || offer.compensation.term_years == 0
        {
            return Err(RecruitingError::InvalidModel(
                "offer requires a roster place, valid minutes, and a positive term".to_owned(),
            ));
        }
        require_courtship(self, &offer.program_id, prospect_id)?;
        if self.production_context.is_some() {
            self.require_open_recruitment(&offer.program_id, prospect_id)?;
            let target = &self.prospects[prospect_id];
            if !target.prospect.qualifies(&offer) {
                return Err(RecruitingError::InvalidTransition(
                    "Guarantee at least 50% of the prospect's NIL market value.".into(),
                ));
            }
            if target.commitment.committed_program() == Some(offer.program_id.as_str())
                || target.courtships[&offer.program_id].offer.is_some()
            {
                return Err(RecruitingError::InvalidTransition(
                    "A current offer already exists.".to_owned(),
                ));
            }
        }
        let recruitment = self
            .prospects
            .get_mut(prospect_id)
            .ok_or_else(|| RecruitingError::ProspectNotFound(prospect_id.to_owned()))?;
        let courtship = recruitment
            .courtships
            .get_mut(&offer.program_id)
            .ok_or_else(|| RecruitingError::CourtshipMissing {
                program_id: offer.program_id.clone(),
                prospect_id: prospect_id.to_owned(),
            })?;

        if courtship.pre_offer_fit.is_none()
            && self
                .production_context
                .as_ref()
                .is_none_or(|context| context.user_program_id.as_str() == offer.program_id)
        {
            courtship.pre_offer_fit = Some(Box::new(courtship.fit.clone()));
        }
        // Full market satisfies compensation fit. Only the market bonus grows
        // beyond that point, up to 125%. Estimates cannot satisfy the floor.
        let (guaranteed, independent_estimate) = if self.production_context.is_some() {
            (
                recruitment.prospect.nil_points(&offer) as u64,
                offer.compensation.estimated_independent_endorsement / 50_000,
            )
        } else {
            (
                offer.compensation.guaranteed_annual() / 1_000,
                offer.compensation.estimated_independent_endorsement / 5_000,
            )
        };
        courtship.fit.compensation = guaranteed
            .saturating_add(independent_estimate)
            .min(MAX_SCORE as u64) as i32;
        courtship.fit.playing_time = Score::from(
            offer
                .playing_time_low
                .saturating_add(offer.playing_time_high),
        ) * 25
            / 2;
        let role_score = match offer.expected_role {
            ExpectedRole::Reserve => 200,
            ExpectedRole::Rotation => 450,
            ExpectedRole::SixthPlayer => 600,
            ExpectedRole::Starter => 800,
            ExpectedRole::FeaturedStarter => 950,
        };
        courtship.fit.starting_opportunity = role_score;
        courtship.fit.offensive_role = role_score.saturating_sub(50);
        courtship.promises = offer.promises.clone();
        courtship.offer = Some(offer);
        Ok(())
    }

    fn make_commitment(
        &mut self,
        prospect_id: &str,
        program_id: &str,
        level: CommitmentLevel,
    ) -> Result<(), RecruitingError> {
        require_offer(self, program_id, prospect_id)?;
        let evaluation = self.evaluate_interest(prospect_id, program_id)?;
        let reasons = commitment_reasons(&evaluation);
        let recruitment = self
            .prospects
            .get_mut(prospect_id)
            .ok_or_else(|| RecruitingError::ProspectNotFound(prospect_id.to_owned()))?;
        if matches!(
            recruitment.commitment,
            CommitmentState::Signed { .. } | CommitmentState::Enrolled { .. }
        ) {
            return Err(RecruitingError::InvalidTransition(
                "signed or enrolled prospects cannot make a verbal commitment".to_owned(),
            ));
        }
        let courtship = recruitment.courtships.get(program_id).ok_or_else(|| {
            RecruitingError::CourtshipMissing {
                program_id: program_id.to_owned(),
                prospect_id: prospect_id.to_owned(),
            }
        })?;
        let security = commitment_security(
            recruitment.prospect.stability,
            courtship,
            level == CommitmentLevel::Firm,
        );
        let from = state_label(&recruitment.commitment);
        recruitment.commitment = match level {
            CommitmentLevel::Soft => CommitmentState::SoftVerbal {
                program_id: program_id.to_owned(),
                reasons,
                security,
                reopened: false,
            },
            CommitmentLevel::Firm => CommitmentState::FirmVerbal {
                program_id: program_id.to_owned(),
                reasons,
                security,
                reopened: false,
            },
        };
        recruitment.commitment_history.push(CommitmentHistoryEntry {
            week: self.week,
            from,
            to: state_label(&recruitment.commitment),
            explanations: evaluation.modifiers,
        });
        Ok(())
    }

    fn update_consideration(
        &mut self,
        prospect_id: &str,
        stage: ConsiderationStage,
        mut program_ids: Vec<String>,
    ) -> Result<(), RecruitingError> {
        program_ids.sort();
        program_ids.dedup();
        if program_ids.is_empty() {
            return Err(RecruitingError::InvalidTransition(
                "a consideration stage requires at least one program".to_owned(),
            ));
        }
        let recruitment = self
            .prospects
            .get_mut(prospect_id)
            .ok_or_else(|| RecruitingError::ProspectNotFound(prospect_id.to_owned()))?;
        if let Some(missing) = program_ids
            .iter()
            .find(|program_id| !recruitment.courtships.contains_key(*program_id))
        {
            return Err(RecruitingError::CourtshipMissing {
                program_id: missing.clone(),
                prospect_id: prospect_id.to_owned(),
            });
        }
        let valid = matches!(
            (&recruitment.commitment, stage),
            (CommitmentState::Open, ConsiderationStage::Interested)
                | (
                    CommitmentState::Interested { .. },
                    ConsiderationStage::Interested | ConsiderationStage::TopGroup
                )
                | (
                    CommitmentState::TopGroup { .. },
                    ConsiderationStage::TopGroup | ConsiderationStage::Finalist
                )
                | (
                    CommitmentState::Finalist { .. },
                    ConsiderationStage::Finalist
                )
        );
        if !valid {
            return Err(RecruitingError::InvalidTransition(format!(
                "{} cannot transition directly to {stage:?}",
                state_label(&recruitment.commitment)
            )));
        }
        let from = state_label(&recruitment.commitment);
        recruitment.commitment = match stage {
            ConsiderationStage::Interested => CommitmentState::Interested { program_ids },
            ConsiderationStage::TopGroup => CommitmentState::TopGroup { program_ids },
            ConsiderationStage::Finalist => CommitmentState::Finalist { program_ids },
        };
        recruitment.commitment_history.push(CommitmentHistoryEntry {
            week: self.week,
            from,
            to: state_label(&recruitment.commitment),
            explanations: vec![named(
                "consideration-stage",
                0,
                "Explicit consideration progression records the active program set.",
            )],
        });
        Ok(())
    }

    fn sign(&mut self, prospect_id: &str) -> Result<(), RecruitingError> {
        let recruitment = self
            .prospects
            .get_mut(prospect_id)
            .ok_or_else(|| RecruitingError::ProspectNotFound(prospect_id.to_owned()))?;
        let (program_id, reasons) = match &recruitment.commitment {
            CommitmentState::SoftVerbal {
                program_id,
                reasons,
                ..
            }
            | CommitmentState::FirmVerbal {
                program_id,
                reasons,
                ..
            } => (program_id.clone(), reasons.clone()),
            _ => {
                return Err(RecruitingError::InvalidTransition(
                    "only a verbal commitment can sign".to_owned(),
                ));
            }
        };
        if self.production_context.is_some() && !recruitment.has_qualifying_offer(&program_id) {
            return Err(RecruitingError::InvalidTransition(
                "Signing requires at least 50% of NIL market value.".into(),
            ));
        }
        let from = state_label(&recruitment.commitment);
        recruitment.commitment = CommitmentState::Signed {
            program_id,
            reasons,
            signed_week: self.week,
        };
        recruitment.commitment_history.push(CommitmentHistoryEntry {
            week: self.week,
            from,
            to: "signed".to_owned(),
            explanations: vec![named(
                "signing-lock",
                1_000,
                "Signing blocks ordinary recruiting flips.",
            )],
        });
        Ok(())
    }

    fn enroll(&mut self, prospect_id: &str, season: u16) -> Result<(), RecruitingError> {
        let recruitment = self
            .prospects
            .get_mut(prospect_id)
            .ok_or_else(|| RecruitingError::ProspectNotFound(prospect_id.to_owned()))?;
        let program_id = match &recruitment.commitment {
            CommitmentState::Signed { program_id, .. } => program_id.clone(),
            _ => {
                return Err(RecruitingError::InvalidTransition(
                    "only a signed prospect can enroll".to_owned(),
                ));
            }
        };
        recruitment.commitment = CommitmentState::Enrolled {
            program_id,
            enrolled_season: season,
        };
        recruitment.commitment_history.push(CommitmentHistoryEntry {
            week: self.week,
            from: "signed".to_owned(),
            to: "enrolled".to_owned(),
            explanations: vec![named(
                "enrollment",
                1_000,
                "Signed prospect completed enrollment.",
            )],
        });
        Ok(())
    }

    fn challenge_commitment(
        &mut self,
        prospect_id: &str,
        challenger_program_id: &str,
        trigger: ChallengeTrigger,
        signing_exception: Option<SigningException>,
    ) -> Result<FlipDecision, RecruitingError> {
        require_offer(self, challenger_program_id, prospect_id)?;
        let recruitment = self
            .prospects
            .get(prospect_id)
            .ok_or_else(|| RecruitingError::ProspectNotFound(prospect_id.to_owned()))?;
        let (incumbent_program_id, security, level, signed) = match &recruitment.commitment {
            CommitmentState::SoftVerbal {
                program_id,
                security,
                ..
            } => (program_id.clone(), *security, CommitmentLevel::Soft, false),
            CommitmentState::FirmVerbal {
                program_id,
                security,
                ..
            } => (program_id.clone(), *security, CommitmentLevel::Firm, false),
            CommitmentState::Signed { program_id, .. } => {
                (program_id.clone(), 2_000, CommitmentLevel::Firm, true)
            }
            _ => {
                return Err(RecruitingError::InvalidTransition(
                    "only a verbal or signed commitment can be challenged".to_owned(),
                ));
            }
        };
        if challenger_program_id == incumbent_program_id {
            return Err(RecruitingError::InvalidTransition(
                "incumbent cannot challenge its own commitment".to_owned(),
            ));
        }

        let incumbent_evaluation = self.evaluate_interest(prospect_id, &incumbent_program_id)?;
        let challenger_evaluation = self.evaluate_interest(prospect_id, challenger_program_id)?;
        let incumbent_utility = incumbent_evaluation.total;
        let challenger_utility = challenger_evaluation.total;
        let challenger = recruitment
            .courtships
            .get(challenger_program_id)
            .expect("courtship checked by require_offer");
        let incumbent = recruitment
            .courtships
            .get(&incumbent_program_id)
            .ok_or_else(|| RecruitingError::CourtshipMissing {
                program_id: incumbent_program_id.clone(),
                prospect_id: prospect_id.to_owned(),
            })?;

        if signed && signing_exception.is_none() {
            return Ok(FlipDecision {
                prospect_id: prospect_id.to_owned(),
                incumbent_program_id,
                challenger_program_id: challenger_program_id.to_owned(),
                outcome: ChallengeOutcome::Blocked,
                incumbent_utility,
                challenger_utility,
                flip_pressure: 0,
                threshold: i32::MAX,
                explanations: vec![named(
                    "signed-lock",
                    -i32::MAX,
                    "Signed prospects cannot flip through ordinary recruiting pressure.",
                )],
            });
        }

        let trigger_pressure = match trigger {
            ChallengeTrigger::WeeklyCheckpoint => 0,
            ChallengeTrigger::MaterialOffer => 250,
            ChallengeTrigger::DecisiveOffer => 650,
            ChallengeTrigger::StrongVisit => 350,
            ChallengeTrigger::BrokenPromise => incumbent.broken_promise_impact.max(350),
            ChallengeTrigger::CoachChange => incumbent.coach_change_impact.max(450),
        };
        let advantage = challenger_utility.saturating_sub(incumbent_utility);
        let relationship_lock = incumbent.relationship / 2;
        let player_stability = Score::from(recruitment.prospect.stability) * 5;
        let new_visit = challenger.visits.last().map_or(0, |visit| visit.impact / 2);
        let flip_pressure = advantage
            .saturating_add(trigger_pressure)
            .saturating_add(new_visit)
            .saturating_add(incumbent.broken_promise_impact)
            .saturating_add(incumbent.coach_change_impact)
            .saturating_sub(security / 2)
            .saturating_sub(relationship_lock)
            .saturating_sub(player_stability);
        let threshold: Score = match level {
            CommitmentLevel::Soft => 350,
            CommitmentLevel::Firm => 750,
        };
        let mut explanations = vec![
            named(
                "challenger-advantage",
                advantage,
                "Difference between fully explained challenger and incumbent utility.",
            ),
            named(
                "trigger",
                trigger_pressure,
                "Pressure attached to the explicit recruiting event.",
            ),
            named(
                "new-visit",
                new_visit,
                "A recent challenger visit can add event-specific pressure.",
            ),
            named(
                "commitment-security",
                -(security / 2),
                "Existing commitment security resists reopening.",
            ),
            named(
                "relationship-lock",
                -relationship_lock,
                "Durable incumbent relationship resists short-term offers.",
            ),
            named(
                "player-stability",
                -player_stability,
                "The prospect's personal stability resists switching.",
            ),
        ];
        explanations.extend(
            incumbent_evaluation
                .dimensions
                .iter()
                .zip(&challenger_evaluation.dimensions)
                .map(|(incumbent_dimension, challenger_dimension)| {
                    NamedContribution {
                        factor: format!(
                            "interest:{}",
                            interest_dimension_factor(incumbent_dimension.dimension)
                        ),
                        contribution: challenger_dimension
                            .contribution
                            .saturating_sub(incumbent_dimension.contribution),
                        explanation: "Challenger-minus-incumbent contribution for this explicit interest dimension."
                            .to_owned(),
                    }
                }),
        );
        if incumbent.broken_promise_impact > 0 {
            explanations.push(named(
                "broken-promise",
                incumbent.broken_promise_impact,
                "An unresolved promise failure weakens the incumbent.",
            ));
        }

        let outcome = if signed {
            explanations.push(named(
                "signing-exception",
                2_000,
                "A recognized signing exception releases the ordinary signing lock.",
            ));
            ChallengeOutcome::Reopened
        } else if flip_pressure >= threshold.saturating_add(650)
            || (trigger == ChallengeTrigger::DecisiveOffer
                && flip_pressure >= threshold.saturating_add(250))
        {
            ChallengeOutcome::Flipped
        } else if flip_pressure >= threshold {
            match level {
                CommitmentLevel::Soft => ChallengeOutcome::Reopened,
                CommitmentLevel::Firm => ChallengeOutcome::DowngradedToSoft,
            }
        } else {
            ChallengeOutcome::Resisted
        };

        let decision = FlipDecision {
            prospect_id: prospect_id.to_owned(),
            incumbent_program_id: incumbent_program_id.clone(),
            challenger_program_id: challenger_program_id.to_owned(),
            outcome,
            incumbent_utility,
            challenger_utility,
            flip_pressure,
            threshold,
            explanations: explanations.clone(),
        };

        let recruitment = self
            .prospects
            .get_mut(prospect_id)
            .expect("recruitment checked above");
        let from = state_label(&recruitment.commitment);
        match outcome {
            ChallengeOutcome::Blocked | ChallengeOutcome::Resisted => {}
            ChallengeOutcome::Reopened => {
                recruitment.commitment = CommitmentState::Interested {
                    program_ids: vec![
                        incumbent_program_id.clone(),
                        challenger_program_id.to_owned(),
                    ],
                };
            }
            ChallengeOutcome::DowngradedToSoft => {
                let reasons = commitment_reasons(&incumbent_evaluation);
                recruitment.commitment = CommitmentState::SoftVerbal {
                    program_id: incumbent_program_id.clone(),
                    reasons,
                    security: security.saturating_sub(300),
                    reopened: true,
                };
            }
            ChallengeOutcome::Flipped => {
                let reasons = commitment_reasons(&challenger_evaluation);
                let challenger_courtship = recruitment
                    .courtships
                    .get(challenger_program_id)
                    .expect("challenger checked above");
                recruitment.commitment = CommitmentState::SoftVerbal {
                    program_id: challenger_program_id.to_owned(),
                    reasons,
                    security: commitment_security(
                        recruitment.prospect.stability,
                        challenger_courtship,
                        false,
                    ),
                    reopened: true,
                };
            }
        }
        if !matches!(
            outcome,
            ChallengeOutcome::Blocked | ChallengeOutcome::Resisted
        ) {
            recruitment.commitment_history.push(CommitmentHistoryEntry {
                week: self.week,
                from,
                to: state_label(&recruitment.commitment),
                explanations,
            });
        }
        Ok(decision)
    }

    fn record_competing_signing(
        &mut self,
        prospect_id: &str,
        program_id: &str,
        competing_position: &str,
        competing_public_grade: u16,
    ) -> Result<PromiseImpact, RecruitingError> {
        let recruitment = self
            .prospects
            .get_mut(prospect_id)
            .ok_or_else(|| RecruitingError::ProspectNotFound(prospect_id.to_owned()))?;
        let courtship = recruitment.courtships.get_mut(program_id).ok_or_else(|| {
            RecruitingError::CourtshipMissing {
                program_id: program_id.to_owned(),
                prospect_id: prospect_id.to_owned(),
            }
        })?;
        let prospect_grade = recruitment.prospect.public_composite.public_grade;
        let mut affected_promises = Vec::new();
        if competing_public_grade > prospect_grade {
            for promise in &mut courtship.promises {
                if promise.importance == PromiseImportance::Central
                    && matches!(
                        &promise.kind,
                        PromiseKind::StartingRole { position } if position == competing_position
                    )
                    && matches!(promise.status, PromiseStatus::Active)
                {
                    promise.status = PromiseStatus::AtRisk {
                        reason: format!(
                            "A higher-rated {competing_position} signed at the same program."
                        ),
                    };
                    affected_promises.push(promise.id.clone());
                }
            }
        }
        if affected_promises.is_empty() {
            return Ok(PromiseImpact {
                prospect_id: prospect_id.to_owned(),
                program_id: program_id.to_owned(),
                affected_promises,
                role_fit_change: 0,
                trust_change: 0,
                security_change: 0,
                explanations: vec![named(
                    "promise-safe",
                    0,
                    "No central same-position starting promise was undermined.",
                )],
            });
        }

        let role_fit_change = -250;
        let trust_change = -200;
        let security_change = -300;
        courtship.fit.starting_opportunity =
            clamp_score(courtship.fit.starting_opportunity + role_fit_change);
        courtship.fit.offensive_role =
            clamp_score(courtship.fit.offensive_role + role_fit_change / 2);
        courtship.trust = clamp_signed(courtship.trust + trust_change);
        courtship.risk_penalty = clamp_score(courtship.risk_penalty + 200);
        courtship.broken_promise_impact =
            clamp_score(courtship.broken_promise_impact.saturating_add(350));
        adjust_commitment_security(&mut recruitment.commitment, program_id, security_change);
        let explanations = vec![
            named(
                "starting-role-fit",
                role_fit_change,
                "Higher-rated same-position signing reduces the credible starting path.",
            ),
            named(
                "promise-trust",
                trust_change,
                "A central promise at risk reduces trust before it is formally broken.",
            ),
            named(
                "commitment-security",
                security_change,
                "The threatened central reason weakens commitment security.",
            ),
        ];
        Ok(PromiseImpact {
            prospect_id: prospect_id.to_owned(),
            program_id: program_id.to_owned(),
            affected_promises,
            role_fit_change,
            trust_change,
            security_change,
            explanations,
        })
    }

    fn resolve_promise_honestly(
        &mut self,
        prospect_id: &str,
        program_id: &str,
        promise_id: &str,
        resolution: String,
    ) -> Result<(), RecruitingError> {
        if resolution.is_empty() {
            return Err(RecruitingError::InvalidModel(
                "promise resolution must be non-empty".to_owned(),
            ));
        }
        let recruitment = self
            .prospects
            .get_mut(prospect_id)
            .ok_or_else(|| RecruitingError::ProspectNotFound(prospect_id.to_owned()))?;
        let courtship = recruitment.courtships.get_mut(program_id).ok_or_else(|| {
            RecruitingError::CourtshipMissing {
                program_id: program_id.to_owned(),
                prospect_id: prospect_id.to_owned(),
            }
        })?;
        let promise = courtship
            .promises
            .iter_mut()
            .find(|promise| promise.id == promise_id)
            .ok_or_else(|| RecruitingError::PromiseNotFound(promise_id.to_owned()))?;
        if !matches!(promise.status, PromiseStatus::AtRisk { .. }) {
            return Err(RecruitingError::InvalidTransition(
                "only an at-risk promise can receive an honest resolution".to_owned(),
            ));
        }
        promise.status = PromiseStatus::ResolvedHonestly { resolution };
        courtship.trust = clamp_signed(courtship.trust.saturating_add(80));
        courtship.risk_penalty = courtship.risk_penalty.saturating_sub(50);
        courtship.broken_promise_impact = courtship.broken_promise_impact.saturating_sub(100);
        adjust_commitment_security(&mut recruitment.commitment, program_id, 50);
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    fn conduct_scouting(
        &mut self,
        program_id: &str,
        prospect_id: &str,
        evaluator_skill: u16,
        sample_quality: u16,
        competition_translation: u16,
        access: u16,
        mut evidence: Vec<ScoutingEvidence>,
    ) -> Result<ScoutingReport, RecruitingError> {
        require_board_entry(self, program_id, prospect_id)?;
        for (name, value) in [
            ("evaluator_skill", evaluator_skill),
            ("sample_quality", sample_quality),
            ("competition_translation", competition_translation),
            ("access", access),
        ] {
            validate_percent(name, value)?;
        }
        if self
            .prospects
            .get(prospect_id)
            .is_some_and(|recruitment| recruitment.scouting_reports.contains_key(program_id))
        {
            return Err(RecruitingError::InvalidTransition(
                "This prospect has already been scouted.".to_owned(),
            ));
        }
        self.spend_attention(program_id, prospect_id, 5)?;
        if evidence.is_empty() {
            evidence.push(ScoutingEvidence::Public);
        }
        evidence.sort_unstable();
        evidence.dedup();
        let recruitment = self
            .prospects
            .get_mut(prospect_id)
            .ok_or_else(|| RecruitingError::ProspectNotFound(prospect_id.to_owned()))?;
        let truth = recruitment.prospect.truth.clone();
        let pool_information = recruitment
            .prospect
            .pool
            .profile()
            .initial_information_quality;
        let evidence_bonus = (evidence.len() as u16).saturating_sub(1).saturating_mul(4);
        let confidence = (evaluator_skill
            .saturating_add(sample_quality)
            .saturating_add(competition_translation)
            .saturating_add(access)
            .saturating_add(pool_information))
            / 5;
        let confidence = confidence.saturating_add(evidence_bonus).min(100);
        let range_width = 20_u16
            .saturating_add((100 - confidence).saturating_mul(4))
            .min(110_u16.saturating_sub(pool_information));
        let evidence_type = evidence[0];
        let scouting_context = ScoutingValueContext {
            seed: self.seed,
            week: self.week,
            prospect_id,
            program_id,
            confidence,
            range_width,
            evidence_type,
        };
        let make_value =
            |truth_value: u16, field: &str| scouted_value(&scouting_context, field, truth_value);
        let report = ScoutingReport {
            schema_version: RECRUITING_SCHEMA_VERSION,
            prospect_id: prospect_id.to_owned(),
            values: ScoutedTalentProfile {
                current_ability: make_value(truth.current_ability, "current-ability"),
                potential: make_value(truth.potential, "potential"),
                physical_profile: make_value(truth.physical_profile, "physical-profile"),
                production: make_value(truth.production, "production"),
                competition: make_value(truth.competition, "competition"),
                immediate_readiness: make_value(truth.immediate_readiness, "immediate-readiness"),
            },
            evidence,
            explanation: ScoutingExplanation {
                evaluator_skill,
                sample_quality,
                competition_translation,
                access,
                resulting_confidence: confidence,
                range_width,
            },
        };
        recruitment
            .scouting_reports
            .insert(program_id.to_owned(), report.clone());
        Ok(report)
    }
}

fn validate_schema(actual: u16) -> Result<(), RecruitingError> {
    if actual != RECRUITING_SCHEMA_VERSION {
        return Err(RecruitingError::SchemaMismatch {
            expected: RECRUITING_SCHEMA_VERSION,
            actual,
        });
    }
    Ok(())
}

fn validate_prospect(prospect: &Prospect) -> Result<(), RecruitingError> {
    validate_schema(prospect.schema_version)?;
    validate_schema(prospect.public_composite.schema_version)?;
    if prospect.id.is_empty()
        || prospect.position.is_empty()
        || prospect.origin_region.is_empty()
        || prospect.stability > 100
        || prospect.public_composite.stars > 5
        || prospect.public_composite.public_grade > 1_000
        || prospect.public_composite.confidence > 100
    {
        return Err(RecruitingError::InvalidModel(format!(
            "prospect {} contains an invalid identity, ranking, or stability value",
            prospect.id
        )));
    }
    if let Some(player_id) = &prospect.canonical_player_id
        && player_id.as_str() != prospect.id
    {
        return Err(RecruitingError::InvalidModel(format!(
            "prospect {} does not match canonical player ID {player_id}",
            prospect.id
        )));
    }
    if let Some(identity) = &prospect.identity
        && (identity.first_name.is_empty()
            || identity.last_name.is_empty()
            || identity.class_label.is_empty()
            || identity.archetype.is_empty()
            || !(65..=92).contains(&identity.height_inches)
            || !(135..=360).contains(&identity.weight_pounds))
    {
        return Err(RecruitingError::InvalidModel(format!(
            "prospect {} contains invalid display identity fields",
            prospect.id
        )));
    }
    for (name, value) in talent_fields(&prospect.truth) {
        if value > 1_000 {
            return Err(RecruitingError::InvalidModel(format!(
                "prospect {} has invalid truth field {name}: {value}",
                prospect.id
            )));
        }
    }
    for dimension in InterestDimension::ALL {
        if prospect.priorities.get(dimension) > 100 {
            return Err(RecruitingError::InvalidModel(format!(
                "prospect {} has invalid priority for {dimension:?}",
                prospect.id
            )));
        }
    }
    Ok(())
}

fn validate_interest_vector(vector: &InterestVector) -> Result<(), RecruitingError> {
    for dimension in InterestDimension::ALL {
        let value = vector.get(dimension);
        if !(0..=MAX_SCORE).contains(&value) {
            return Err(RecruitingError::InvalidModel(format!(
                "interest fit {dimension:?} must be between 0 and {MAX_SCORE}, got {value}"
            )));
        }
    }
    Ok(())
}

fn validate_commitment(
    commitment: &CommitmentState,
    courtships: &BTreeMap<String, ProgramCourtship>,
) -> Result<(), RecruitingError> {
    let reasons = match commitment {
        CommitmentState::SoftVerbal { reasons, .. }
        | CommitmentState::FirmVerbal { reasons, .. }
        | CommitmentState::Signed { reasons, .. } => Some(reasons),
        _ => None,
    };
    if reasons.is_some_and(|reasons| reasons.total() != COMMITMENT_REASON_TOTAL) {
        return Err(RecruitingError::InvalidModel(
            "commitment reason shares must total 10,000 basis points".to_owned(),
        ));
    }
    if let Some(program_id) = commitment.committed_program()
        && !courtships.contains_key(program_id)
    {
        return Err(RecruitingError::InvalidModel(format!(
            "commitment references missing courtship {program_id}"
        )));
    }
    let consideration_programs = match commitment {
        CommitmentState::Interested { program_ids }
        | CommitmentState::TopGroup { program_ids }
        | CommitmentState::Finalist { program_ids } => Some(program_ids),
        _ => None,
    };
    if let Some(program_ids) = consideration_programs {
        let unique = program_ids
            .iter()
            .collect::<std::collections::BTreeSet<_>>();
        if program_ids.is_empty()
            || unique.len() != program_ids.len()
            || program_ids
                .iter()
                .any(|program_id| !courtships.contains_key(program_id))
        {
            return Err(RecruitingError::InvalidModel(
                "consideration stage must contain unique programs with courtships".to_owned(),
            ));
        }
    }
    Ok(())
}

fn validate_courtship(courtship: &ProgramCourtship) -> Result<(), RecruitingError> {
    validate_interest_vector(&courtship.fit)?;
    if let Some(baseline) = &courtship.pre_offer_fit {
        validate_interest_vector(baseline)?;
        if courtship.offer.is_none() {
            return Err(RecruitingError::InvalidModel(
                "Offer baseline requires offer terms.".to_owned(),
            ));
        }
    }
    for (name, value, minimum) in [
        ("relationship", courtship.relationship, 0),
        ("visit_impact", courtship.visit_impact, 0),
        ("momentum", courtship.momentum, 0),
        (
            "teammate_influence",
            courtship.teammate_influence,
            -MAX_SCORE,
        ),
        ("risk_penalty", courtship.risk_penalty, 0),
        ("trust", courtship.trust, -MAX_SCORE),
        ("broken_promise_impact", courtship.broken_promise_impact, 0),
        ("coach_change_impact", courtship.coach_change_impact, 0),
    ] {
        if !(minimum..=MAX_SCORE).contains(&value) {
            return Err(RecruitingError::InvalidModel(format!(
                "courtship {} has invalid {name}: {value}",
                courtship.program_id
            )));
        }
    }
    if let Some(offer) = &courtship.offer {
        validate_offer(offer, &courtship.program_id)?;
    }
    validate_promises(&courtship.promises)?;
    let mut visit_ids = std::collections::BTreeSet::new();
    for visit in &courtship.scheduled_visits {
        if visit.visit_id.is_empty()
            || !visit_ids.insert(&visit.visit_id)
            || visit.themes.is_empty()
        {
            return Err(RecruitingError::InvalidModel(format!(
                "courtship {} contains an invalid scheduled visit",
                courtship.program_id
            )));
        }
    }
    for visit in &courtship.visits {
        if visit.visit_id.is_empty()
            || !visit_ids.insert(&visit.visit_id)
            || visit.themes.is_empty()
            || visit.presentation_quality > 100
            || visit.coach_involvement > 100
            || visit.confidence > 100
            || !(0..=MAX_SCORE).contains(&visit.impact)
        {
            return Err(RecruitingError::InvalidModel(format!(
                "courtship {} contains an invalid visit",
                courtship.program_id
            )));
        }
    }
    Ok(())
}

fn validate_offer(offer: &RecruitingOffer, program_id: &str) -> Result<(), RecruitingError> {
    validate_schema(offer.schema_version)?;
    if offer.program_id != program_id
        || !offer.roster_place
        || offer.playing_time_low > offer.playing_time_high
        || offer.playing_time_high > 40
        || offer.compensation.term_years == 0
        || matches!(offer.compensation.buyout, BuyoutTerm::RemainingPercent(percent) if percent > 100)
    {
        return Err(RecruitingError::InvalidModel(format!(
            "program {program_id} contains an invalid offer"
        )));
    }
    validate_promises(&offer.promises)
}

fn validate_promises(promises: &[RecruitingPromise]) -> Result<(), RecruitingError> {
    let mut ids = std::collections::BTreeSet::new();
    for promise in promises {
        let invalid_kind = match &promise.kind {
            PromiseKind::StartingRole { position } => position.is_empty(),
            PromiseKind::PlayingTime { minimum_minutes } => *minimum_minutes > 40,
            PromiseKind::DevelopmentPlan { focus } => focus.is_empty(),
        };
        if promise.id.is_empty() || !ids.insert(&promise.id) || invalid_kind {
            return Err(RecruitingError::InvalidModel(
                "offers must contain unique, well-formed promises".to_owned(),
            ));
        }
    }
    Ok(())
}

fn validate_scouting_report(report: &ScoutingReport) -> Result<(), RecruitingError> {
    validate_schema(report.schema_version)?;
    if report.prospect_id.is_empty()
        || report.evidence.is_empty()
        || report.explanation.evaluator_skill > 100
        || report.explanation.sample_quality > 100
        || report.explanation.competition_translation > 100
        || report.explanation.access > 100
        || report.explanation.resulting_confidence > 100
    {
        return Err(RecruitingError::InvalidModel(
            "scouting report contains invalid explanation metadata".to_owned(),
        ));
    }
    for value in [
        &report.values.current_ability,
        &report.values.potential,
        &report.values.physical_profile,
        &report.values.production,
        &report.values.competition,
        &report.values.immediate_readiness,
    ] {
        if value.low > value.estimate
            || value.estimate > value.high
            || value.high > MAX_SCORE as u16
            || value.confidence > 100
            || value.confidence != report.explanation.resulting_confidence
        {
            return Err(RecruitingError::InvalidModel(
                "scouting estimate, range, or confidence is invalid".to_owned(),
            ));
        }
    }
    Ok(())
}

fn validate_percent(name: &str, value: u16) -> Result<(), RecruitingError> {
    if value > 100 {
        return Err(RecruitingError::InvalidModel(format!(
            "{name} must be between 0 and 100"
        )));
    }
    Ok(())
}

fn talent_fields(profile: &TalentProfile) -> [(&'static str, u16); 6] {
    [
        ("current_ability", profile.current_ability),
        ("potential", profile.potential),
        ("physical_profile", profile.physical_profile),
        ("production", profile.production),
        ("competition", profile.competition),
        ("immediate_readiness", profile.immediate_readiness),
    ]
}

fn require_board_entry(
    state: &RecruitingState,
    program_id: &str,
    prospect_id: &str,
) -> Result<(), RecruitingError> {
    let board = state
        .boards
        .get(program_id)
        .ok_or_else(|| RecruitingError::ProgramNotFound(program_id.to_owned()))?;
    if !board
        .entries
        .get(prospect_id)
        .is_some_and(|entry| entry.active)
    {
        return Err(RecruitingError::NotOnBoard {
            program_id: program_id.to_owned(),
            prospect_id: prospect_id.to_owned(),
        });
    }
    Ok(())
}

fn require_courtship(
    state: &RecruitingState,
    program_id: &str,
    prospect_id: &str,
) -> Result<(), RecruitingError> {
    require_board_entry(state, program_id, prospect_id)?;
    let recruitment = state
        .prospects
        .get(prospect_id)
        .ok_or_else(|| RecruitingError::ProspectNotFound(prospect_id.to_owned()))?;
    if !recruitment.courtships.contains_key(program_id) {
        return Err(RecruitingError::CourtshipMissing {
            program_id: program_id.to_owned(),
            prospect_id: prospect_id.to_owned(),
        });
    }
    Ok(())
}

fn require_offer(
    state: &RecruitingState,
    program_id: &str,
    prospect_id: &str,
) -> Result<(), RecruitingError> {
    require_courtship(state, program_id, prospect_id)?;
    if state.prospects[prospect_id].courtships[program_id]
        .offer
        .is_none()
        || (state.production_context.is_some()
            && !state.prospects[prospect_id].has_qualifying_offer(program_id))
    {
        return Err(RecruitingError::OfferMissing {
            program_id: program_id.to_owned(),
            prospect_id: prospect_id.to_owned(),
        });
    }
    Ok(())
}

pub fn attention_curve(points: u16) -> Score {
    let first = points.min(10);
    let second = points.saturating_sub(10).min(10);
    let remaining = points.saturating_sub(20);
    Score::from(first) * 30 + Score::from(second) * 15 + Score::from(remaining) * 7
}

fn commitment_reasons(evaluation: &InterestEvaluation) -> CommitmentReasonVector {
    let contribution = |dimension: InterestDimension| -> u32 {
        evaluation
            .dimensions
            .iter()
            .find(|item| item.dimension == dimension)
            .map_or(0, |item| item.contribution.max(0) as u32)
    };
    let modifier = |factor: &str| {
        evaluation
            .modifiers
            .iter()
            .find(|item| item.factor == factor)
            .map_or(0, |item| item.contribution.max(0) as u32)
    };
    let raw = [
        contribution(InterestDimension::Compensation).saturating_add(modifier("nil")),
        contribution(InterestDimension::CoachRelationship).saturating_add(modifier("relationship")),
        contribution(InterestDimension::PlayingTime),
        contribution(InterestDimension::StartingOpportunity)
            .saturating_add(contribution(InterestDimension::OffensiveRole))
            .saturating_add(contribution(InterestDimension::SystemFit))
            .saturating_add(modifier("court-role")),
        contribution(InterestDimension::Prestige),
        contribution(InterestDimension::Winning),
        contribution(InterestDimension::Development),
        contribution(InterestDimension::Location),
        contribution(InterestDimension::Exposure),
        contribution(InterestDimension::Teammates),
        contribution(InterestDimension::Academics),
        contribution(InterestDimension::Stability),
    ];
    let total = raw.iter().copied().sum::<u32>().max(1);
    let mut shares = raw.map(|value| {
        u16::try_from(value.saturating_mul(COMMITMENT_REASON_TOTAL) / total).unwrap_or(0)
    });
    let allocated = shares.iter().map(|value| u32::from(*value)).sum::<u32>();
    shares[0] = shares[0].saturating_add(
        u16::try_from(COMMITMENT_REASON_TOTAL.saturating_sub(allocated)).unwrap_or(0),
    );
    CommitmentReasonVector {
        compensation: shares[0],
        coach_relationship: shares[1],
        playing_time: shares[2],
        role: shares[3],
        prestige: shares[4],
        winning: shares[5],
        development: shares[6],
        location: shares[7],
        exposure: shares[8],
        teammates: shares[9],
        academics: shares[10],
        stability: shares[11],
    }
}

fn commitment_security(stability: u16, courtship: &ProgramCourtship, firm: bool) -> Score {
    let firm_bonus = if firm { 450 } else { 100 };
    (Score::from(stability) * 5)
        .saturating_add(courtship.relationship / 2)
        .saturating_add(courtship.trust / 2)
        .saturating_add(firm_bonus)
        .clamp(0, 2_000)
}

fn adjust_commitment_security(commitment: &mut CommitmentState, program_id: &str, change: Score) {
    match commitment {
        CommitmentState::SoftVerbal {
            program_id: committed,
            security,
            ..
        }
        | CommitmentState::FirmVerbal {
            program_id: committed,
            security,
            ..
        } if committed == program_id => {
            *security = security.saturating_add(change).clamp(0, 2_000);
        }
        _ => {}
    }
}

fn state_label(commitment: &CommitmentState) -> String {
    match commitment {
        CommitmentState::Open => "open",
        CommitmentState::Interested { .. } => "interested",
        CommitmentState::TopGroup { .. } => "top-group",
        CommitmentState::Finalist { .. } => "finalist",
        CommitmentState::SoftVerbal { .. } => "soft-verbal",
        CommitmentState::FirmVerbal { .. } => "firm-verbal",
        CommitmentState::Signed { .. } => "signed",
        CommitmentState::Enrolled { .. } => "enrolled",
    }
    .to_owned()
}

struct ScoutingValueContext<'a> {
    seed: u64,
    week: u16,
    prospect_id: &'a str,
    program_id: &'a str,
    confidence: u16,
    range_width: u16,
    evidence_type: ScoutingEvidence,
}

fn scouted_value(context: &ScoutingValueContext<'_>, field: &str, truth: u16) -> ScoutedValue {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/scouting-jitter/v1\0");
    hasher.update(&context.seed.to_le_bytes());
    hasher.update(&context.week.to_le_bytes());
    hasher.update(context.prospect_id.as_bytes());
    hasher.update(&[0]);
    hasher.update(context.program_id.as_bytes());
    hasher.update(&[0]);
    hasher.update(field.as_bytes());
    let bytes = hasher.finalize();
    let random = u16::from_le_bytes([bytes.as_bytes()[0], bytes.as_bytes()[1]]);
    let jitter_span = context.range_width.saturating_add(1);
    let jitter = Score::from(random % jitter_span) - Score::from(context.range_width / 2);
    let estimate = (Score::from(truth) + jitter).clamp(0, MAX_SCORE) as u16;
    let half_range = context.range_width / 2;
    ScoutedValue {
        estimate,
        low: estimate.saturating_sub(half_range),
        high: estimate.saturating_add(half_range).min(MAX_SCORE as u16),
        confidence: context.confidence,
        last_updated_week: context.week,
        evidence_type: context.evidence_type,
    }
}

fn named(factor: &str, contribution: Score, explanation: &str) -> NamedContribution {
    NamedContribution {
        factor: factor.to_owned(),
        contribution,
        explanation: explanation.to_owned(),
    }
}

fn interest_dimension_factor(dimension: InterestDimension) -> &'static str {
    match dimension {
        InterestDimension::Compensation => "compensation",
        InterestDimension::PlayingTime => "playing-time",
        InterestDimension::StartingOpportunity => "starting-opportunity",
        InterestDimension::OffensiveRole => "offensive-role",
        InterestDimension::Winning => "winning",
        InterestDimension::CoachRelationship => "coach-relationship",
        InterestDimension::Development => "development",
        InterestDimension::Prestige => "prestige",
        InterestDimension::SystemFit => "system-fit",
        InterestDimension::Location => "location",
        InterestDimension::Exposure => "exposure",
        InterestDimension::Stability => "stability",
        InterestDimension::Academics => "academics",
        InterestDimension::Teammates => "teammates",
    }
}

fn clamp_score(value: Score) -> Score {
    value.clamp(0, MAX_SCORE)
}

fn clamp_signed(value: Score) -> Score {
    value.clamp(-MAX_SCORE, MAX_SCORE)
}
