use std::collections::{BTreeMap, BTreeSet};

use serde::Serialize;
use thiserror::Error;

use crate::AI_SCHEMA_VERSION;
use crate::models::{
    AccountBudgetUsage, ActionRecommendation, AiActionKind, AiActionPlan, AiBoundarySnapshot,
    AiRecommendedAction, DifficultyEffect, DifficultySettings, FinanceQuote, JobDecisionKind,
    MultiYearStrategy, PlanValidation, ProgramGoalKind, RotationAssignment, StrategyAllocation,
    StrategyIdentity,
};

#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum AiError {
    #[error("schema version {actual} is not supported; expected {expected}")]
    SchemaMismatch { expected: u16, actual: u16 },
    #[error("invalid AI boundary snapshot: {0}")]
    InvalidSnapshot(String),
    #[error("serialization failure: {0}")]
    Serialization(String),
    #[error("planner produced an invalid plan: {0:?}")]
    InvalidGeneratedPlan(Vec<String>),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StrategicAiPlanner {
    pub seed: u64,
    pub planner_version: String,
}

impl StrategicAiPlanner {
    pub fn new(seed: u64, planner_version: impl Into<String>) -> Result<Self, AiError> {
        let planner_version = planner_version.into();
        if planner_version.is_empty() {
            return Err(invalid("planner version must be non-empty"));
        }
        Ok(Self {
            seed,
            planner_version,
        })
    }

    pub fn plan(&self, snapshot: &AiBoundarySnapshot) -> Result<AiActionPlan, AiError> {
        validate_snapshot(snapshot)?;
        let snapshot_digest = authoritative_digest(snapshot, b"cbb-game/ai-snapshot/v1\0")?;
        let strategy = build_multiyear_strategy(snapshot)?;
        let mut tracker = BudgetTracker::new(snapshot);
        let mut recommendations = Vec::new();

        self.plan_reserves(snapshot, &mut tracker, &mut recommendations)?;
        self.plan_retention(snapshot, &mut tracker, &mut recommendations)?;
        if self.should_plan_portal_first(snapshot) {
            self.plan_portal(snapshot, &mut tracker, &mut recommendations)?;
            self.plan_recruiting(snapshot, &mut tracker, &mut recommendations)?;
        } else {
            self.plan_recruiting(snapshot, &mut tracker, &mut recommendations)?;
            self.plan_portal(snapshot, &mut tracker, &mut recommendations)?;
        }
        self.plan_rotation(snapshot, &mut recommendations)?;
        self.plan_facility(snapshot, &mut tracker, &mut recommendations)?;
        self.plan_job(snapshot, &mut tracker, &mut recommendations)?;
        self.plan_schedule(snapshot, &mut recommendations);

        recommendations.sort_by(|left, right| {
            right
                .score
                .cmp(&left.score)
                .then_with(|| action_key(&left.action).cmp(&action_key(&right.action)))
        });
        for (index, recommendation) in recommendations.iter_mut().enumerate() {
            recommendation.rank =
                u16::try_from(index + 1).map_err(|_| invalid("recommendation rank overflow"))?;
        }
        let difficulty_effects = explain_difficulty(&snapshot.difficulty);
        let provisional = AiActionPlan {
            schema_version: AI_SCHEMA_VERSION,
            planner_version: self.planner_version.clone(),
            snapshot_digest,
            strategy,
            recommendations,
            difficulty_effects,
            validation: PlanValidation {
                valid: false,
                account_usage: Vec::new(),
                attention_used: 0,
                recruiting_offer_slots_used: 0,
                roster_slots_used: 0,
                violations: Vec::new(),
            },
        };
        let validation = validate_action_plan(snapshot, &provisional)?;
        if !validation.valid {
            return Err(AiError::InvalidGeneratedPlan(validation.violations));
        }
        Ok(AiActionPlan {
            validation,
            ..provisional
        })
    }

    fn plan_reserves(
        &self,
        snapshot: &AiBoundarySnapshot,
        tracker: &mut BudgetTracker,
        recommendations: &mut Vec<ActionRecommendation>,
    ) -> Result<(), AiError> {
        if !snapshot
            .authority
            .allowed_actions
            .contains(&AiActionKind::ReserveFunds)
        {
            return Ok(());
        }
        let already_reserved =
            snapshot
                .resources
                .accounts
                .values()
                .try_fold(0_i64, |total, account| {
                    total
                        .checked_add(account.already_reserved_cents)
                        .ok_or_else(|| invalid("existing reserve total overflow"))
                })?;
        let mut needed = snapshot
            .resources
            .minimum_reserve_cents
            .saturating_sub(already_reserved)
            .max(0);
        let mut accounts = snapshot.resources.accounts.values().collect::<Vec<_>>();
        accounts.sort_by(|left, right| {
            right
                .available_uncommitted_cents
                .cmp(&left.available_uncommitted_cents)
                .then_with(|| left.id.cmp(&right.id))
        });
        for account in accounts {
            if needed == 0 {
                break;
            }
            let available = tracker.remaining(&account.id)?;
            let amount = needed.min(available);
            if amount == 0 {
                continue;
            }
            tracker.reserve(&account.id, amount)?;
            recommendations.push(ActionRecommendation {
                rank: 0,
                score: 1_000,
                action: AiRecommendedAction::ReserveFunds {
                    account_id: account.id.clone(),
                    amount_cents: amount,
                    purpose: "minimum-operating-and-retention-reserve".to_owned(),
                },
                explanations: vec![
                    "The reserve is funded before discretionary recruiting, portal, facility, or job spending.".to_owned(),
                    format!(
                        "Difficulty forgiveness {} favors recoverable plans, but does not create money.",
                        snapshot.difficulty.forgiveness
                    ),
                ],
            });
            needed = needed.saturating_sub(amount);
        }
        Ok(())
    }

    fn plan_retention(
        &self,
        snapshot: &AiBoundarySnapshot,
        tracker: &mut BudgetTracker,
        recommendations: &mut Vec<ActionRecommendation>,
    ) -> Result<(), AiError> {
        if !snapshot
            .authority
            .allowed_actions
            .contains(&AiActionKind::RetentionOffer)
        {
            return Ok(());
        }
        let mut risks = snapshot.portal.retention_risks.clone();
        risks.sort_by(|left, right| {
            retention_score(right, snapshot)
                .cmp(&retention_score(left, snapshot))
                .then_with(|| left.player_id.cmp(&right.player_id))
        });
        let limit = usize::from(snapshot.difficulty.planning_depth_seasons.clamp(1, 5));
        for risk in risks.into_iter().take(limit) {
            if risk.deadline_day < snapshot.day || risk.risk < 350 {
                continue;
            }
            let mut quote_id = None;
            if let Some(candidate_quote_id) = &risk.retention_quote_id
                && tracker.try_consume_quote(snapshot, candidate_quote_id)?
            {
                quote_id = Some(candidate_quote_id.clone());
            }
            recommendations.push(ActionRecommendation {
                rank: 0,
                score: retention_score(&risk, snapshot),
                action: AiRecommendedAction::PrioritizeRetention {
                    player_id: risk.player_id,
                    quote_id,
                    priority: risk.risk.max(risk.roster_value),
                },
                explanations: vec![
                    "Transfer risk, roster value, relationship value, and coach retention tendency determine this priority.".to_owned(),
                    "A missing or unaffordable quote produces a nonfinancial retention priority rather than an unfunded guarantee.".to_owned(),
                ],
            });
        }
        Ok(())
    }

    fn plan_recruiting(
        &self,
        snapshot: &AiBoundarySnapshot,
        tracker: &mut BudgetTracker,
        recommendations: &mut Vec<ActionRecommendation>,
    ) -> Result<(), AiError> {
        let mut candidates = snapshot.recruiting.candidates.clone();
        candidates.sort_by(|left, right| {
            self.recruit_score(right, snapshot)
                .cmp(&self.recruit_score(left, snapshot))
                .then_with(|| left.fallback_rank.cmp(&right.fallback_rank))
                .then_with(|| left.prospect_id.cmp(&right.prospect_id))
        });
        let mut attention_remaining = snapshot.recruiting.attention_available;
        let mut offer_slots = snapshot
            .recruiting
            .active_offer_slots
            .saturating_sub(snapshot.recruiting.used_offer_slots);
        let acquisition_slots_used = recommendations
            .iter()
            .filter(|recommendation| {
                matches!(
                    recommendation.action,
                    AiRecommendedAction::RecommendRecruitingOffer {
                        uses_roster_slot: true,
                        ..
                    } | AiRecommendedAction::RecommendPortalOffer {
                        uses_roster_slot: true,
                        ..
                    }
                )
            })
            .count();
        let mut roster_slots =
            usize::from(projected_roster_slots(snapshot)).saturating_sub(acquisition_slots_used);
        let depth =
            usize::from(snapshot.difficulty.planning_depth_seasons.clamp(1, 5)).saturating_mul(3);
        for candidate in candidates.into_iter().take(depth) {
            if roster_slots == 0 {
                break;
            }
            if candidate.signed
                || candidate.already_committed
                || candidate.deadline_day < snapshot.day
            {
                continue;
            }
            let score = self.recruit_score(&candidate, snapshot);
            if snapshot
                .authority
                .allowed_actions
                .contains(&AiActionKind::RecruitingAttention)
                && candidate.attention_cost <= attention_remaining
            {
                attention_remaining = attention_remaining.saturating_sub(candidate.attention_cost);
                recommendations.push(ActionRecommendation {
                    rank: 0,
                    score,
                    action: AiRecommendedAction::AllocateRecruitingAttention {
                        prospect_id: candidate.prospect_id.clone(),
                        attention_points: candidate.attention_cost,
                    },
                    explanations: vec![
                        "Scouted value, fit, relationship, commitment chance, need, uncertainty, and attention cost are evaluated together.".to_owned(),
                        "Difficulty changes information noise and decision quality, not prospect interest rules.".to_owned(),
                    ],
                });
            }
            let Some(quote_id) = candidate.offer_quote_id.as_ref() else {
                continue;
            };
            if offer_slots == 0
                || roster_slots == 0
                || !snapshot
                    .authority
                    .allowed_actions
                    .contains(&AiActionKind::RecruitingOffer)
                || !tracker.try_consume_quote(snapshot, quote_id)?
            {
                continue;
            }
            offer_slots = offer_slots.saturating_sub(1);
            roster_slots = roster_slots.saturating_sub(1);
            recommendations.push(ActionRecommendation {
                rank: 0,
                score: score.saturating_add(100),
                action: AiRecommendedAction::RecommendRecruitingOffer {
                    prospect_id: candidate.prospect_id,
                    quote_id: quote_id.clone(),
                    uses_roster_slot: true,
                },
                explanations: vec![
                    "This offer fits the multiyear roster plan and uses an authoritative affordability quote.".to_owned(),
                    "Current due amounts, future guarantees, and quoted allocations are reserved together.".to_owned(),
                ],
            });
        }
        Ok(())
    }

    fn plan_portal(
        &self,
        snapshot: &AiBoundarySnapshot,
        tracker: &mut BudgetTracker,
        recommendations: &mut Vec<ActionRecommendation>,
    ) -> Result<(), AiError> {
        if !snapshot
            .authority
            .allowed_actions
            .contains(&AiActionKind::PortalOffer)
        {
            return Ok(());
        }
        let acquisition_offers = recommendations
            .iter()
            .filter(|entry| {
                matches!(
                    entry.action,
                    AiRecommendedAction::RecommendRecruitingOffer {
                        uses_roster_slot: true,
                        ..
                    } | AiRecommendedAction::RecommendPortalOffer {
                        uses_roster_slot: true,
                        ..
                    }
                )
            })
            .count();
        let mut roster_slots =
            usize::from(projected_roster_slots(snapshot)).saturating_sub(acquisition_offers);
        let mut targets = snapshot.portal.available_targets.clone();
        targets.sort_by(|left, right| {
            portal_target_score(right)
                .cmp(&portal_target_score(left))
                .then_with(|| left.player_id.cmp(&right.player_id))
        });
        for target in targets {
            if roster_slots == 0 || target.deadline_day < snapshot.day {
                break;
            }
            let mut candidate_tracker = tracker.clone();
            if !candidate_tracker.try_consume_quote(snapshot, &target.offer_quote_id)? {
                continue;
            }
            if let Some(buyout_quote_id) = &target.required_buyout_quote_id
                && !candidate_tracker.try_consume_quote(snapshot, buyout_quote_id)?
            {
                continue;
            }
            *tracker = candidate_tracker;
            roster_slots = roster_slots.saturating_sub(1);
            recommendations.push(ActionRecommendation {
                rank: 0,
                score: portal_target_score(&target),
                action: AiRecommendedAction::RecommendPortalOffer {
                    player_id: target.player_id,
                    offer_quote_id: target.offer_quote_id,
                    buyout_quote_id: target.required_buyout_quote_id,
                    uses_roster_slot: true,
                },
                explanations: vec![
                    "The portal target addresses roster fit using a quoted acquisition commitment."
                        .to_owned(),
                    "Any required transfer buyout is consumed separately and cannot be omitted."
                        .to_owned(),
                ],
            });
        }
        Ok(())
    }

    fn plan_rotation(
        &self,
        snapshot: &AiBoundarySnapshot,
        recommendations: &mut Vec<ActionRecommendation>,
    ) -> Result<(), AiError> {
        if !snapshot
            .authority
            .allowed_actions
            .contains(&AiActionKind::SetRotation)
        {
            return Ok(());
        }
        let mut players = snapshot
            .roster
            .players
            .iter()
            .filter(|player| player.eligible)
            .collect::<Vec<_>>();
        players.sort_by(|left, right| {
            rotation_score(right, snapshot)
                .cmp(&rotation_score(left, snapshot))
                .then_with(|| left.player_id.cmp(&right.player_id))
        });
        let core_depth = players.len().min(5);
        let core_floor = players
            .get(core_depth.saturating_sub(1))
            .map_or(0, |player| rotation_score(player, snapshot));
        let competitive_bench = players
            .iter()
            .skip(core_depth)
            .take(5)
            .filter(|player| rotation_score(player, snapshot) >= core_floor.saturating_sub(450))
            .count();
        let core_fatigue = average_u16(
            &players
                .iter()
                .take(core_depth)
                .map(|player| player.fatigue)
                .collect::<Vec<_>>(),
        );
        let mut desired_depth = core_depth
            .saturating_add(competitive_bench.clamp(2, 4))
            .min(players.len());
        if core_fatigue >= 500 {
            desired_depth = desired_depth.saturating_add(1).min(players.len());
        }
        if snapshot.coach.development_priority >= 800 {
            desired_depth = desired_depth.saturating_add(1).min(players.len());
        }
        if snapshot.coach.rotation_stability >= 850 {
            desired_depth = desired_depth
                .saturating_sub(1)
                .max(core_depth.saturating_add(1).min(players.len()));
        }

        let mut selected_players = players
            .iter()
            .take(desired_depth)
            .copied()
            .collect::<Vec<_>>();
        let mut needs = snapshot.roster.needs.iter().collect::<Vec<_>>();
        needs.sort_by(|left, right| {
            right
                .urgency
                .cmp(&left.urgency)
                .then_with(|| left.role.cmp(&right.role))
        });
        for need in needs {
            if selected_players
                .iter()
                .any(|player| player_addresses_need(player, &need.role))
            {
                continue;
            }
            if let Some(player) = players.iter().copied().find(|player| {
                !selected_players
                    .iter()
                    .any(|selected| selected.player_id == player.player_id)
                    && player_addresses_need(player, &need.role)
            }) {
                selected_players.push(player);
            }
        }

        let mut selected = Vec::<(&crate::models::RosterPlayerSnapshot, u16)>::new();
        let mut capacity = 0_u16;
        for player in selected_players {
            capacity = capacity.saturating_add(rotation_minute_limit(player));
            selected.push((player, 0));
        }
        for player in players {
            if capacity >= snapshot.roster.game_rotation_minutes {
                break;
            }
            if selected
                .iter()
                .any(|(selected, _)| selected.player_id == player.player_id)
            {
                continue;
            }
            capacity = capacity.saturating_add(rotation_minute_limit(player));
            selected.push((player, 0));
        }
        let mut remaining = snapshot.roster.game_rotation_minutes;
        let minimum_rotation_minutes = 4_u16;
        if remaining
            >= u16::try_from(selected.len())
                .unwrap_or(u16::MAX)
                .saturating_mul(minimum_rotation_minutes)
        {
            for (_, minutes) in &mut selected {
                *minutes = minimum_rotation_minutes;
                remaining = remaining.saturating_sub(minimum_rotation_minutes);
            }
        }
        while remaining > 0 {
            let Some((index, _)) = selected
                .iter()
                .enumerate()
                .filter(|(_, (player, minutes))| *minutes < rotation_minute_limit(player))
                .max_by(|(_, (left, left_minutes)), (_, (right, right_minutes))| {
                    rotation_marginal_score(left, *left_minutes, snapshot)
                        .cmp(&rotation_marginal_score(right, *right_minutes, snapshot))
                        .then_with(|| right.player_id.cmp(&left.player_id))
                })
            else {
                break;
            };
            selected[index].1 = selected[index].1.saturating_add(1);
            remaining = remaining.saturating_sub(1);
        }
        if remaining != 0 {
            return Err(invalid(
                "eligible roster cannot fill the required rotation minutes",
            ));
        }
        let assignments = selected
            .into_iter()
            .filter(|(_, minutes)| *minutes > 0)
            .map(|(player, minutes)| RotationAssignment {
                player_id: player.player_id.clone(),
                minutes,
                role: if minutes >= 30 {
                    "core".to_owned()
                } else if minutes >= 15 {
                    "rotation".to_owned()
                } else {
                    "situational".to_owned()
                },
            })
            .collect();
        recommendations.push(ActionRecommendation {
            rank: 0,
            score: 900,
            action: AiRecommendedAction::SetRotation { assignments },
            explanations: vec![
                "Rotation value combines scouted ability, development, leadership, chemistry, and requested role.".to_owned(),
                "Coach rotation stability changes decision weighting, never player talent.".to_owned(),
            ],
        });
        Ok(())
    }

    fn plan_facility(
        &self,
        snapshot: &AiBoundarySnapshot,
        tracker: &mut BudgetTracker,
        recommendations: &mut Vec<ActionRecommendation>,
    ) -> Result<(), AiError> {
        if !snapshot
            .authority
            .allowed_actions
            .contains(&AiActionKind::FacilityProject)
        {
            return Ok(());
        }
        let mut opportunities = snapshot.facilities.clone();
        opportunities.sort_by(|left, right| {
            facility_score(right)
                .cmp(&facility_score(left))
                .then_with(|| left.project_id.cmp(&right.project_id))
        });
        if let Some(opportunity) = opportunities.into_iter().find(|opportunity| {
            opportunity.deadline_day >= snapshot.day
                && facility_score(opportunity) >= 1_100
                && tracker
                    .try_consume_quote(snapshot, &opportunity.quote_id)
                    .unwrap_or(false)
        }) {
            recommendations.push(ActionRecommendation {
                rank: 0,
                score: facility_score(&opportunity),
                action: AiRecommendedAction::RecommendFacilityProject {
                    project_id: opportunity.project_id,
                    quote_id: opportunity.quote_id,
                },
                explanations: vec![
                    "Strategic fit and diminishing marginal facility benefit are weighed against a capital quote and protected reserve.".to_owned(),
                ],
            });
        }
        Ok(())
    }

    fn plan_job(
        &self,
        snapshot: &AiBoundarySnapshot,
        tracker: &mut BudgetTracker,
        recommendations: &mut Vec<ActionRecommendation>,
    ) -> Result<(), AiError> {
        if !snapshot
            .authority
            .allowed_actions
            .contains(&AiActionKind::CoachJob)
        {
            return Ok(());
        }
        let mut jobs = snapshot.jobs.clone();
        jobs.sort_by(|left, right| {
            job_score(right, snapshot)
                .cmp(&job_score(left, snapshot))
                .then_with(|| left.offer_id.cmp(&right.offer_id))
        });
        let Some(job) = jobs
            .into_iter()
            .find(|job| job.deadline_day >= snapshot.day)
        else {
            return Ok(());
        };
        let threshold = 1_900 + i32::from(snapshot.coach.loyalty) / 2;
        let mut decision = JobDecisionKind::Decline;
        if job_score(&job, snapshot) >= threshold {
            let mut candidate_tracker = tracker.clone();
            let contract_funded =
                candidate_tracker.try_consume_quote(snapshot, &job.contract_quote_id)?;
            let buyout_funded =
                if let Some(buyout_quote_id) = &job.required_departure_buyout_quote_id {
                    candidate_tracker.try_consume_quote(snapshot, buyout_quote_id)?
                } else {
                    true
                };
            if contract_funded && buyout_funded {
                decision = JobDecisionKind::Accept;
                *tracker = candidate_tracker;
            }
        }
        recommendations.push(ActionRecommendation {
            rank: 0,
            score: job_score(&job, snapshot),
            action: AiRecommendedAction::RecommendJobDecision {
                offer_id: job.offer_id,
                decision,
                contract_quote_id: job.contract_quote_id,
                departure_buyout_quote_id: job.required_departure_buyout_quote_id,
            },
            explanations: vec![
                "Fit, reputation, interest, loyalty, contract cost, and any departure buyout shape the job recommendation.".to_owned(),
                "A decline consumes no funds; an acceptance must fund every quoted cost.".to_owned(),
            ],
        });
        Ok(())
    }

    fn plan_schedule(
        &self,
        snapshot: &AiBoundarySnapshot,
        recommendations: &mut Vec<ActionRecommendation>,
    ) {
        if !snapshot
            .authority
            .allowed_actions
            .contains(&AiActionKind::SchedulePreference)
        {
            return;
        }
        let adjustment = if snapshot.outlook.projected_returning_talent >= 700 {
            i32::from(snapshot.difficulty.adaptation_speed) / 20
        } else {
            -i32::from(snapshot.difficulty.forgiveness) / 25
        };
        let target = clamp_score(i32::from(snapshot.schedule.target_strength) + adjustment);
        recommendations.push(ActionRecommendation {
            rank: 0,
            score: 500,
            action: AiRecommendedAction::RecommendScheduleProfile {
                target_strength: target,
            },
            explanations: vec![
                "Schedule ambition follows returning talent, program goals, and adaptation speed."
                    .to_owned(),
            ],
        });
    }

    fn recruit_score(
        &self,
        candidate: &crate::models::RecruitCandidateSnapshot,
        snapshot: &AiBoundarySnapshot,
    ) -> i32 {
        let need_fit = snapshot
            .roster
            .needs
            .iter()
            .filter(|need| {
                candidate
                    .positions
                    .iter()
                    .any(|position| need.role.contains(position))
            })
            .map(|need| need.urgency)
            .max()
            .unwrap_or(300);
        let effective_information = (snapshot
            .difficulty
            .information_quality
            .saturating_add(snapshot.coach.evaluation_ability))
            / 2;
        let uncertainty_penalty = i32::from(candidate.scouting_uncertainty)
            * (1_000 - i32::from(effective_information))
            / 1_000;
        let noise_range = (1_000 - snapshot.difficulty.decision_quality) / 8;
        let noise = deterministic_signed_noise(
            self.seed,
            snapshot.season,
            &snapshot.program_id,
            &candidate.prospect_id,
            noise_range,
        );
        i32::from(candidate.scouted_value) * 3
            + i32::from(candidate.system_fit)
            + i32::from(candidate.role_fit)
            + i32::from(candidate.relationship)
            + i32::from(need_fit)
            + i32::from(candidate.commitment_probability_basis_points) / 10
            + i32::from(snapshot.coach.recruiting_aggression) / 2
            - i32::from(candidate.attention_cost) * 2
            - uncertainty_penalty
            + noise
    }

    fn should_plan_portal_first(&self, snapshot: &AiBoundarySnapshot) -> bool {
        if !snapshot
            .authority
            .allowed_actions
            .contains(&AiActionKind::PortalOffer)
        {
            return false;
        }
        let best_portal = snapshot
            .portal
            .available_targets
            .iter()
            .filter(|target| target.deadline_day >= snapshot.day)
            .map(portal_target_score)
            .max();
        let best_recruit = snapshot
            .recruiting
            .candidates
            .iter()
            .filter(|candidate| {
                !candidate.signed
                    && !candidate.already_committed
                    && candidate.deadline_day >= snapshot.day
                    && candidate.offer_quote_id.is_some()
            })
            .map(|candidate| self.recruit_score(candidate, snapshot))
            .max();
        matches!((best_portal, best_recruit), (Some(portal), Some(recruit)) if portal > recruit)
            || matches!((best_portal, best_recruit), (Some(_), None))
    }
}

pub fn validate_snapshot(snapshot: &AiBoundarySnapshot) -> Result<(), AiError> {
    validate_schema(snapshot.schema_version)?;
    if snapshot.simulation_version.is_empty() || snapshot.program_id.is_empty() {
        return Err(invalid(
            "simulation version and program id must be non-empty",
        ));
    }
    if snapshot.authority.explanation.is_empty() {
        return Err(invalid("AI authority explanation must be non-empty"));
    }
    validate_difficulty(&snapshot.difficulty)?;
    for score in [
        snapshot.outlook.prestige,
        snapshot.outlook.projected_returning_talent,
        snapshot.outlook.leadership,
        snapshot.outlook.chemistry,
        snapshot.outlook.job_security,
    ] {
        validate_score(score, "program outlook")?;
    }
    if !(-1_000..=1_000).contains(&snapshot.outlook.momentum) {
        return Err(invalid("program momentum must be in -1000..=1000"));
    }
    validate_goals(snapshot)?;
    validate_resources(snapshot)?;
    validate_roster(snapshot)?;
    validate_recruiting(snapshot)?;
    validate_portal(snapshot)?;
    validate_schedule_and_coach(snapshot)?;
    validate_opportunities(snapshot)?;
    Ok(())
}

pub fn validate_action_plan(
    snapshot: &AiBoundarySnapshot,
    plan: &AiActionPlan,
) -> Result<PlanValidation, AiError> {
    validate_snapshot(snapshot)?;
    validate_schema(plan.schema_version)?;
    let expected_snapshot_digest = authoritative_digest(snapshot, b"cbb-game/ai-snapshot/v1\0")?;
    let mut violations = Vec::new();
    if plan.planner_version.is_empty() {
        violations.push("planner version is empty".to_owned());
    }
    if plan.snapshot_digest != expected_snapshot_digest {
        violations.push("plan snapshot digest does not match the boundary snapshot".to_owned());
    }
    let mut commitments = snapshot
        .resources
        .accounts
        .keys()
        .map(|id| (id.clone(), 0_i64))
        .collect::<BTreeMap<_, _>>();
    let mut reserves = commitments.clone();
    let mut consumed_quotes = BTreeSet::new();
    let mut attention_used = 0_u16;
    let mut recruiting_offer_slots_used = 0_u8;
    let mut roster_slots_used = 0_u8;
    let mut action_keys = BTreeSet::new();

    for (index, recommendation) in plan.recommendations.iter().enumerate() {
        let action = &recommendation.action;
        let expected_rank = u16::try_from(index + 1).unwrap_or(u16::MAX);
        let key = action_key(action);
        if recommendation.rank != expected_rank {
            violations.push("recommendation ranks are not sequential".to_owned());
        }
        if recommendation.explanations.is_empty()
            || recommendation
                .explanations
                .iter()
                .any(|explanation| explanation.trim().is_empty())
        {
            violations.push(format!("recommendation {key} lacks an explanation"));
        }
        if !action_keys.insert(key.clone()) {
            violations.push(format!("recommendation {key} is duplicated"));
        }
        if index > 0 {
            let previous = &plan.recommendations[index - 1];
            if previous.score < recommendation.score
                || (previous.score == recommendation.score && action_key(&previous.action) > key)
            {
                violations.push("recommendations are not deterministically sorted".to_owned());
            }
        }
        if !snapshot
            .authority
            .allowed_actions
            .contains(&action.authority_kind())
        {
            violations.push(format!(
                "authority does not permit {:?}",
                action.authority_kind()
            ));
        }
        match action {
            AiRecommendedAction::ReserveFunds {
                account_id,
                amount_cents,
                purpose,
            } => {
                if *amount_cents <= 0 || purpose.is_empty() {
                    violations.push("reserve action has an invalid amount or purpose".to_owned());
                }
                add_usage(
                    &mut reserves,
                    account_id,
                    *amount_cents,
                    "reserve",
                    &mut violations,
                );
            }
            AiRecommendedAction::AllocateRecruitingAttention {
                prospect_id,
                attention_points,
            } => {
                let Some(candidate) = snapshot
                    .recruiting
                    .candidates
                    .iter()
                    .find(|candidate| candidate.prospect_id == *prospect_id)
                else {
                    violations.push(format!(
                        "attention references missing prospect {prospect_id}"
                    ));
                    continue;
                };
                if candidate.deadline_day < snapshot.day
                    || candidate.signed
                    || candidate.already_committed
                    || *attention_points < candidate.attention_cost
                {
                    violations.push(format!(
                        "attention for {prospect_id} violates deadline, signing, or cost"
                    ));
                }
                attention_used = checked_add_u16(
                    attention_used,
                    *attention_points,
                    "recruiting attention",
                    &mut violations,
                );
            }
            AiRecommendedAction::RecommendRecruitingOffer {
                prospect_id,
                quote_id,
                uses_roster_slot,
            } => {
                let Some(candidate) = snapshot
                    .recruiting
                    .candidates
                    .iter()
                    .find(|candidate| candidate.prospect_id == *prospect_id)
                else {
                    violations.push(format!("offer references missing prospect {prospect_id}"));
                    continue;
                };
                if candidate.offer_quote_id.as_deref() != Some(quote_id)
                    || candidate.deadline_day < snapshot.day
                    || candidate.signed
                    || candidate.already_committed
                {
                    violations.push(format!("recruiting offer for {prospect_id} is invalid"));
                }
                if !uses_roster_slot {
                    violations.push(format!(
                        "recruiting offer for {prospect_id} must consume a roster slot"
                    ));
                }
                consume_quote_for_validation(
                    snapshot,
                    quote_id,
                    &mut consumed_quotes,
                    &mut commitments,
                    &mut violations,
                );
                recruiting_offer_slots_used = recruiting_offer_slots_used.saturating_add(1);
                if *uses_roster_slot {
                    roster_slots_used = roster_slots_used.saturating_add(1);
                }
            }
            AiRecommendedAction::SetRotation { assignments } => {
                validate_rotation(snapshot, assignments, &mut violations);
            }
            AiRecommendedAction::PrioritizeRetention {
                player_id,
                quote_id,
                priority,
            } => {
                let Some(risk) = snapshot
                    .portal
                    .retention_risks
                    .iter()
                    .find(|risk| risk.player_id == *player_id)
                else {
                    violations.push(format!("retention references missing player {player_id}"));
                    continue;
                };
                if risk.deadline_day < snapshot.day || *priority > 1_000 {
                    violations.push(format!("retention priority for {player_id} is invalid"));
                }
                if let Some(quote_id) = quote_id {
                    if risk.retention_quote_id.as_deref() != Some(quote_id) {
                        violations.push(format!(
                            "retention quote for {player_id} does not match the boundary"
                        ));
                    }
                    consume_quote_for_validation(
                        snapshot,
                        quote_id,
                        &mut consumed_quotes,
                        &mut commitments,
                        &mut violations,
                    );
                }
            }
            AiRecommendedAction::RecommendPortalOffer {
                player_id,
                offer_quote_id,
                buyout_quote_id,
                uses_roster_slot,
            } => {
                let Some(target) = snapshot
                    .portal
                    .available_targets
                    .iter()
                    .find(|target| target.player_id == *player_id)
                else {
                    violations.push(format!(
                        "portal offer references missing player {player_id}"
                    ));
                    continue;
                };
                if target.deadline_day < snapshot.day
                    || target.offer_quote_id != *offer_quote_id
                    || target.required_buyout_quote_id != *buyout_quote_id
                {
                    violations.push(format!(
                        "portal offer for {player_id} omits or mismatches a quote"
                    ));
                }
                if !uses_roster_slot {
                    violations.push(format!(
                        "portal offer for {player_id} must consume a roster slot"
                    ));
                }
                consume_quote_for_validation(
                    snapshot,
                    offer_quote_id,
                    &mut consumed_quotes,
                    &mut commitments,
                    &mut violations,
                );
                if let Some(buyout_quote_id) = buyout_quote_id {
                    consume_quote_for_validation(
                        snapshot,
                        buyout_quote_id,
                        &mut consumed_quotes,
                        &mut commitments,
                        &mut violations,
                    );
                }
                if *uses_roster_slot {
                    roster_slots_used = roster_slots_used.saturating_add(1);
                }
            }
            AiRecommendedAction::RecommendFacilityProject {
                project_id,
                quote_id,
            } => {
                let Some(project) = snapshot
                    .facilities
                    .iter()
                    .find(|project| project.project_id == *project_id)
                else {
                    violations.push(format!("facility project {project_id} is missing"));
                    continue;
                };
                if project.deadline_day < snapshot.day || project.quote_id != *quote_id {
                    violations.push(format!("facility project {project_id} is invalid"));
                }
                consume_quote_for_validation(
                    snapshot,
                    quote_id,
                    &mut consumed_quotes,
                    &mut commitments,
                    &mut violations,
                );
            }
            AiRecommendedAction::RecommendJobDecision {
                offer_id,
                decision,
                contract_quote_id,
                departure_buyout_quote_id,
            } => {
                let Some(job) = snapshot.jobs.iter().find(|job| job.offer_id == *offer_id) else {
                    violations.push(format!("job offer {offer_id} is missing"));
                    continue;
                };
                if job.deadline_day < snapshot.day
                    || job.contract_quote_id != *contract_quote_id
                    || job.required_departure_buyout_quote_id != *departure_buyout_quote_id
                {
                    violations.push(format!(
                        "job decision for {offer_id} omits or mismatches a quote"
                    ));
                }
                if *decision == JobDecisionKind::Accept {
                    consume_quote_for_validation(
                        snapshot,
                        contract_quote_id,
                        &mut consumed_quotes,
                        &mut commitments,
                        &mut violations,
                    );
                    if let Some(buyout_quote_id) = departure_buyout_quote_id {
                        consume_quote_for_validation(
                            snapshot,
                            buyout_quote_id,
                            &mut consumed_quotes,
                            &mut commitments,
                            &mut violations,
                        );
                    }
                }
            }
            AiRecommendedAction::RecommendScheduleProfile { target_strength } => {
                if *target_strength > 1_000 {
                    violations.push("schedule target strength exceeds 1000".to_owned());
                }
            }
        }
    }

    if attention_used > snapshot.recruiting.attention_available {
        violations.push("recruiting attention budget is exceeded".to_owned());
    }
    if recruiting_offer_slots_used
        > snapshot
            .recruiting
            .active_offer_slots
            .saturating_sub(snapshot.recruiting.used_offer_slots)
    {
        violations.push("recruiting offer slots are exceeded".to_owned());
    }
    if roster_slots_used > projected_roster_slots(snapshot) {
        violations.push("projected roster slots are exceeded".to_owned());
    }
    let total_planned_reserve =
        snapshot
            .resources
            .accounts
            .values()
            .try_fold(0_i64, |total, account| {
                let planned = reserves.get(&account.id).copied().unwrap_or(0);
                total
                    .checked_add(account.already_reserved_cents)
                    .and_then(|value| value.checked_add(planned))
                    .ok_or_else(|| invalid("planned reserve total overflow"))
            })?;
    if total_planned_reserve < snapshot.resources.minimum_reserve_cents {
        violations.push("plan does not protect the explicit minimum reserve".to_owned());
    }
    let mut account_usage = Vec::with_capacity(snapshot.resources.accounts.len());
    for account in snapshot.resources.accounts.values() {
        let commitment = commitments.get(&account.id).copied().unwrap_or(0);
        let reserve = reserves.get(&account.id).copied().unwrap_or(0);
        if commitment
            .checked_add(reserve)
            .is_none_or(|total| total > account.available_uncommitted_cents)
        {
            violations.push(format!(
                "account {} is overspent by commitments and reserves",
                account.id
            ));
        }
        account_usage.push(AccountBudgetUsage {
            account_id: account.id.clone(),
            planned_commitment_cents: commitment,
            planned_reserve_cents: reserve,
            available_uncommitted_cents: account.available_uncommitted_cents,
        });
    }
    Ok(PlanValidation {
        valid: violations.is_empty(),
        account_usage,
        attention_used,
        recruiting_offer_slots_used,
        roster_slots_used,
        violations,
    })
}

pub fn plan_digest(plan: &AiActionPlan) -> Result<String, AiError> {
    authoritative_digest(plan, b"cbb-game/ai-plan/v1\0")
}

pub fn snapshot_digest(snapshot: &AiBoundarySnapshot) -> Result<String, AiError> {
    validate_snapshot(snapshot)?;
    authoritative_digest(snapshot, b"cbb-game/ai-snapshot/v1\0")
}

#[derive(Debug, Clone)]
struct BudgetTracker {
    remaining_by_account: BTreeMap<String, i64>,
    consumed_quotes: BTreeSet<String>,
}

impl BudgetTracker {
    fn new(snapshot: &AiBoundarySnapshot) -> Self {
        Self {
            remaining_by_account: snapshot
                .resources
                .accounts
                .values()
                .map(|account| (account.id.clone(), account.available_uncommitted_cents))
                .collect(),
            consumed_quotes: BTreeSet::new(),
        }
    }

    fn remaining(&self, account_id: &str) -> Result<i64, AiError> {
        self.remaining_by_account
            .get(account_id)
            .copied()
            .ok_or_else(|| invalid(format!("budget tracker lacks account {account_id}")))
    }

    fn reserve(&mut self, account_id: &str, amount: i64) -> Result<(), AiError> {
        let remaining = self
            .remaining_by_account
            .get_mut(account_id)
            .ok_or_else(|| invalid(format!("reserve references missing account {account_id}")))?;
        if amount <= 0 || *remaining < amount {
            return Err(invalid("reserve exceeds the account boundary"));
        }
        *remaining -= amount;
        Ok(())
    }

    fn try_consume_quote(
        &mut self,
        snapshot: &AiBoundarySnapshot,
        quote_id: &str,
    ) -> Result<bool, AiError> {
        if self.consumed_quotes.contains(quote_id) {
            return Ok(false);
        }
        let Some(quote) = snapshot.resources.quotes.get(quote_id) else {
            return Ok(false);
        };
        if !quote.affordable_at_quote_time
            || !quote.includes_all_guarantees
            || quote.valid_through_day < snapshot.day
        {
            return Ok(false);
        }
        for allocation in &quote.allocations {
            if self.remaining(&allocation.account_id)? < allocation.amount_cents {
                return Ok(false);
            }
        }
        for allocation in &quote.allocations {
            let remaining = self
                .remaining_by_account
                .get_mut(&allocation.account_id)
                .expect("allocation account validated");
            *remaining -= allocation.amount_cents;
        }
        self.consumed_quotes.insert(quote_id.to_owned());
        Ok(true)
    }
}

fn validate_schema(actual: u16) -> Result<(), AiError> {
    if actual == AI_SCHEMA_VERSION {
        Ok(())
    } else {
        Err(AiError::SchemaMismatch {
            expected: AI_SCHEMA_VERSION,
            actual,
        })
    }
}

fn validate_difficulty(difficulty: &DifficultySettings) -> Result<(), AiError> {
    for (name, value) in [
        ("information quality", difficulty.information_quality),
        ("decision quality", difficulty.decision_quality),
        ("negotiation skill", difficulty.negotiation_skill),
        ("adaptation speed", difficulty.adaptation_speed),
        (
            "market opportunity awareness",
            difficulty.market_opportunity_awareness,
        ),
        ("forgiveness", difficulty.forgiveness),
        (
            "user scouting uncertainty",
            difficulty.user_scouting_uncertainty,
        ),
    ] {
        validate_score(value, name)?;
    }
    if !(1..=5).contains(&difficulty.planning_depth_seasons) {
        return Err(invalid(
            "difficulty planning depth must be between one and five seasons",
        ));
    }
    for handicap in &difficulty.explicit_handicaps {
        if handicap.label.is_empty()
            || handicap.value_basis_points > 10_000
            || (handicap.enabled && !handicap.disableable)
        {
            return Err(invalid(
                "difficulty handicaps must be labeled, bounded, and disableable",
            ));
        }
    }
    Ok(())
}

fn validate_goals(snapshot: &AiBoundarySnapshot) -> Result<(), AiError> {
    let mut seen = BTreeSet::new();
    for goal in &snapshot.goals {
        if !seen.insert(goal.kind)
            || goal.priority > 1_000
            || goal.progress > 1_000
            || !(1..=5).contains(&goal.horizon_seasons)
            || goal.explanation.is_empty()
        {
            return Err(invalid(
                "program goals must be unique, bounded, explained, and multiyear",
            ));
        }
    }
    if snapshot.goals.is_empty() {
        return Err(invalid("at least one program goal is required"));
    }
    Ok(())
}

fn validate_resources(snapshot: &AiBoundarySnapshot) -> Result<(), AiError> {
    if snapshot.resources.minimum_reserve_cents < 0
        || snapshot.resources.endorsement_opportunity_estimate_cents < 0
    {
        return Err(invalid("resource boundary contains negative values"));
    }
    let mut total_capacity = 0_i64;
    for (account_id, account) in &snapshot.resources.accounts {
        if account_id != &account.id
            || account.id.is_empty()
            || account.available_uncommitted_cents < 0
            || account.already_reserved_cents < 0
        {
            return Err(invalid("resource account is malformed"));
        }
        total_capacity = total_capacity
            .checked_add(account.available_uncommitted_cents)
            .and_then(|value| value.checked_add(account.already_reserved_cents))
            .ok_or_else(|| invalid("resource capacity overflow"))?;
    }
    if snapshot.resources.accounts.is_empty() {
        return Err(invalid(
            "at least one spendable resource account is required",
        ));
    }
    if snapshot.resources.minimum_reserve_cents > total_capacity {
        return Err(invalid(
            "minimum reserve exceeds the entire quoted resource capacity",
        ));
    }
    for (quote_id, quote) in &snapshot.resources.quotes {
        if quote_id != &quote.id {
            return Err(invalid("finance quote map key does not match quote id"));
        }
        validate_quote(snapshot, quote)?;
    }
    Ok(())
}

fn validate_quote(snapshot: &AiBoundarySnapshot, quote: &FinanceQuote) -> Result<(), AiError> {
    validate_schema(quote.schema_version)?;
    if quote.id.is_empty()
        || quote.purpose.is_empty()
        || quote.source_domain_version.is_empty()
        || quote.current_due_cents < 0
        || quote.future_guaranteed_cents < 0
        || quote.buyout_due_cents < 0
        || quote.endorsement_estimate_cents < 0
        || quote.allocations.is_empty()
    {
        return Err(invalid("finance quote is malformed"));
    }
    let controlled_commitment = quote
        .current_due_cents
        .checked_add(quote.future_guaranteed_cents)
        .and_then(|value| value.checked_add(quote.buyout_due_cents))
        .ok_or_else(|| invalid("finance quote controlled commitment overflow"))?;
    let mut allocated = 0_i64;
    let mut seen_accounts = BTreeSet::new();
    for allocation in &quote.allocations {
        if allocation.amount_cents < 0
            || !seen_accounts.insert(&allocation.account_id)
            || !snapshot
                .resources
                .accounts
                .contains_key(&allocation.account_id)
        {
            return Err(invalid(
                "finance quote allocation is negative, duplicated, or references a missing account",
            ));
        }
        allocated = allocated
            .checked_add(allocation.amount_cents)
            .ok_or_else(|| invalid("finance quote allocation overflow"))?;
    }
    if allocated != controlled_commitment {
        return Err(invalid(
            "finance quote allocations must equal current due, future guarantees, and buyout",
        ));
    }
    Ok(())
}

fn validate_roster(snapshot: &AiBoundarySnapshot) -> Result<(), AiError> {
    if snapshot.roster.max_roster_slots == 0
        || snapshot.roster.occupied_roster_slots > snapshot.roster.max_roster_slots
        || usize::from(snapshot.roster.occupied_roster_slots) != snapshot.roster.players.len()
        || snapshot.roster.projected_departures > snapshot.roster.occupied_roster_slots
        || snapshot.roster.game_rotation_minutes == 0
    {
        return Err(invalid(
            "roster slot or rotation-minute boundary is invalid",
        ));
    }
    let mut player_ids = BTreeSet::new();
    let mut eligible_capacity = 0_u32;
    for player in &snapshot.roster.players {
        if player.player_id.is_empty()
            || player.positions.is_empty()
            || !player_ids.insert(&player.player_id)
            || player.requested_minutes > 40
            || player.fatigue > 1_000
            || player.remaining_seasons == 0
        {
            return Err(invalid("roster player boundary is malformed"));
        }
        for score in [
            player.estimated_value,
            player.development_upside,
            player.leadership,
            player.chemistry_fit,
            player.transfer_risk,
            player.draft_risk,
        ] {
            validate_score(score, "roster player")?;
        }
        if let Some(quote_id) = &player.retention_quote_id
            && !snapshot.resources.quotes.contains_key(quote_id)
        {
            return Err(invalid(
                "roster player references a missing retention quote",
            ));
        }
        if player.eligible {
            eligible_capacity =
                eligible_capacity.saturating_add(u32::from(rotation_minute_limit(player)));
        }
    }
    if eligible_capacity < u32::from(snapshot.roster.game_rotation_minutes) {
        return Err(invalid(
            "eligible roster cannot cover the required game rotation minutes",
        ));
    }
    for need in &snapshot.roster.needs {
        if need.role.is_empty()
            || need.urgency > 1_000
            || need.slots == 0
            || need.explanation.is_empty()
        {
            return Err(invalid("roster need is malformed"));
        }
    }
    Ok(())
}

fn validate_recruiting(snapshot: &AiBoundarySnapshot) -> Result<(), AiError> {
    if snapshot.recruiting.used_offer_slots > snapshot.recruiting.active_offer_slots {
        return Err(invalid("used recruiting offers exceed active offer slots"));
    }
    let mut ids = BTreeSet::new();
    for candidate in &snapshot.recruiting.candidates {
        if candidate.prospect_id.is_empty()
            || candidate.positions.is_empty()
            || !ids.insert(&candidate.prospect_id)
            || candidate.commitment_probability_basis_points > 10_000
            || candidate.signed && !candidate.already_committed
        {
            return Err(invalid("recruiting candidate is malformed"));
        }
        for score in [
            candidate.scouted_value,
            candidate.scouting_uncertainty,
            candidate.system_fit,
            candidate.role_fit,
            candidate.relationship,
        ] {
            validate_score(score, "recruiting candidate")?;
        }
        if let Some(quote_id) = &candidate.offer_quote_id
            && !snapshot.resources.quotes.contains_key(quote_id)
        {
            return Err(invalid("recruiting candidate references a missing quote"));
        }
    }
    Ok(())
}

fn validate_portal(snapshot: &AiBoundarySnapshot) -> Result<(), AiError> {
    let roster_players = snapshot
        .roster
        .players
        .iter()
        .map(|player| player.player_id.as_str())
        .collect::<BTreeSet<_>>();
    let mut risks = BTreeSet::new();
    for risk in &snapshot.portal.retention_risks {
        let roster_player = snapshot
            .roster
            .players
            .iter()
            .find(|player| player.player_id == risk.player_id);
        if risk.player_id.is_empty()
            || !risks.insert(&risk.player_id)
            || !roster_players.contains(risk.player_id.as_str())
            || roster_player
                .is_none_or(|player| player.retention_quote_id != risk.retention_quote_id)
        {
            return Err(invalid("portal retention risk is malformed"));
        }
        for score in [risk.risk, risk.roster_value, risk.relationship_value] {
            validate_score(score, "portal retention risk")?;
        }
        if let Some(quote_id) = &risk.retention_quote_id
            && !snapshot.resources.quotes.contains_key(quote_id)
        {
            return Err(invalid("portal retention risk references a missing quote"));
        }
    }
    let mut targets = BTreeSet::new();
    let recruit_ids = snapshot
        .recruiting
        .candidates
        .iter()
        .map(|candidate| candidate.prospect_id.as_str())
        .collect::<BTreeSet<_>>();
    for target in &snapshot.portal.available_targets {
        if target.player_id.is_empty()
            || !targets.insert(&target.player_id)
            || roster_players.contains(target.player_id.as_str())
            || recruit_ids.contains(target.player_id.as_str())
            || !snapshot
                .resources
                .quotes
                .contains_key(&target.offer_quote_id)
            || target
                .required_buyout_quote_id
                .as_ref()
                .is_some_and(|id| !snapshot.resources.quotes.contains_key(id))
        {
            return Err(invalid("portal target is malformed or has missing quotes"));
        }
        for score in [target.scouted_value, target.system_fit, target.role_fit] {
            validate_score(score, "portal target")?;
        }
        if let Some(buyout_quote_id) = &target.required_buyout_quote_id
            && snapshot.resources.quotes[buyout_quote_id].buyout_due_cents == 0
        {
            return Err(invalid(
                "required portal buyout quote must contain a buyout amount",
            ));
        }
    }
    Ok(())
}

fn validate_schedule_and_coach(snapshot: &AiBoundarySnapshot) -> Result<(), AiError> {
    if snapshot.schedule.games_scheduled > snapshot.schedule.games_required
        || snapshot.schedule.current_strength > 1_000
        || snapshot.schedule.target_strength > 1_000
    {
        return Err(invalid("schedule boundary is malformed"));
    }
    for score in [
        snapshot.coach.evaluation_ability,
        snapshot.coach.recruiting_aggression,
        snapshot.coach.retention_priority,
        snapshot.coach.development_priority,
        snapshot.coach.financial_risk_tolerance,
        snapshot.coach.rotation_stability,
        snapshot.coach.pace_preference,
        snapshot.coach.loyalty,
    ] {
        validate_score(score, "coach tendency")?;
    }
    Ok(())
}

fn validate_opportunities(snapshot: &AiBoundarySnapshot) -> Result<(), AiError> {
    let mut projects = BTreeSet::new();
    for project in &snapshot.facilities {
        if project.project_id.is_empty()
            || project.category.is_empty()
            || !projects.insert(&project.project_id)
            || project.strategic_fit > 1_000
            || project.marginal_benefit > 1_000
            || !snapshot.resources.quotes.contains_key(&project.quote_id)
        {
            return Err(invalid("facility opportunity is malformed"));
        }
    }
    let mut jobs = BTreeSet::new();
    for job in &snapshot.jobs {
        if job.offer_id.is_empty()
            || job.program_id.is_empty()
            || !jobs.insert(&job.offer_id)
            || !snapshot
                .resources
                .quotes
                .contains_key(&job.contract_quote_id)
            || job
                .required_departure_buyout_quote_id
                .as_ref()
                .is_some_and(|id| !snapshot.resources.quotes.contains_key(id))
        {
            return Err(invalid(
                "job opportunity is malformed or has missing quotes",
            ));
        }
        for score in [job.fit, job.reputation_value, job.coach_interest] {
            validate_score(score, "job opportunity")?;
        }
        if let Some(buyout_quote_id) = &job.required_departure_buyout_quote_id
            && snapshot.resources.quotes[buyout_quote_id].buyout_due_cents == 0
        {
            return Err(invalid(
                "required job buyout quote must contain a buyout amount",
            ));
        }
    }
    Ok(())
}

fn validate_rotation(
    snapshot: &AiBoundarySnapshot,
    assignments: &[RotationAssignment],
    violations: &mut Vec<String>,
) {
    let mut players = BTreeSet::new();
    let mut total = 0_u16;
    for assignment in assignments {
        let player = snapshot
            .roster
            .players
            .iter()
            .find(|player| player.player_id == assignment.player_id);
        if player.is_none_or(|player| !player.eligible)
            || !players.insert(&assignment.player_id)
            || assignment.minutes == 0
            || assignment.minutes > 40
            || assignment.role.is_empty()
        {
            violations.push(format!(
                "rotation assignment for {} is invalid",
                assignment.player_id
            ));
        }
        total = total.saturating_add(assignment.minutes);
    }
    if total != snapshot.roster.game_rotation_minutes {
        violations.push("rotation minutes do not reconcile with the boundary".to_owned());
    }
}

fn consume_quote_for_validation(
    snapshot: &AiBoundarySnapshot,
    quote_id: &str,
    consumed_quotes: &mut BTreeSet<String>,
    commitments: &mut BTreeMap<String, i64>,
    violations: &mut Vec<String>,
) {
    if !consumed_quotes.insert(quote_id.to_owned()) {
        violations.push(format!("quote {quote_id} is consumed more than once"));
        return;
    }
    let Some(quote) = snapshot.resources.quotes.get(quote_id) else {
        violations.push(format!("quote {quote_id} is missing"));
        return;
    };
    if quote.valid_through_day < snapshot.day {
        violations.push(format!("quote {quote_id} is expired"));
    }
    if !quote.affordable_at_quote_time {
        violations.push(format!("quote {quote_id} is marked unaffordable"));
    }
    if !quote.includes_all_guarantees {
        violations.push(format!("quote {quote_id} omits future guarantees"));
    }
    for allocation in &quote.allocations {
        add_usage(
            commitments,
            &allocation.account_id,
            allocation.amount_cents,
            "commitment",
            violations,
        );
    }
}

fn add_usage(
    usage: &mut BTreeMap<String, i64>,
    account_id: &str,
    amount: i64,
    purpose: &str,
    violations: &mut Vec<String>,
) {
    let Some(current) = usage.get_mut(account_id) else {
        violations.push(format!("{purpose} references missing account {account_id}"));
        return;
    };
    let Some(updated) = current.checked_add(amount) else {
        violations.push(format!("{purpose} total overflows account {account_id}"));
        return;
    };
    *current = updated;
}

fn checked_add_u16(left: u16, right: u16, purpose: &str, violations: &mut Vec<String>) -> u16 {
    match left.checked_add(right) {
        Some(value) => value,
        None => {
            violations.push(format!("{purpose} total overflows"));
            u16::MAX
        }
    }
}

fn build_multiyear_strategy(snapshot: &AiBoundarySnapshot) -> Result<MultiYearStrategy, AiError> {
    let total_available =
        snapshot
            .resources
            .accounts
            .values()
            .try_fold(0_i64, |total, account| {
                total
                    .checked_add(account.available_uncommitted_cents)
                    .ok_or_else(|| invalid("strategy resource total overflow"))
            })?;
    let top_goal = snapshot
        .goals
        .iter()
        .max_by(|left, right| {
            left.priority
                .cmp(&right.priority)
                .then_with(|| right.kind.cmp(&left.kind))
        })
        .ok_or_else(|| invalid("strategy requires at least one program goal"))?;
    let high_retention_risks = snapshot
        .portal
        .retention_risks
        .iter()
        .filter(|risk| risk.risk >= 650)
        .count();
    let projected_slots = projected_roster_slots(snapshot);
    let financially_tight =
        total_available < snapshot.resources.minimum_reserve_cents.saturating_mul(2);
    let identity = if financially_tight || top_goal.kind == ProgramGoalKind::FinancialStability {
        StrategyIdentity::SustainableGrowth
    } else if high_retention_risks >= 2 || top_goal.kind == ProgramGoalKind::Retention {
        StrategyIdentity::DevelopAndRetain
    } else if top_goal.kind == ProgramGoalKind::Championship
        && snapshot.outlook.projected_returning_talent >= 700
    {
        StrategyIdentity::ContendNow
    } else if top_goal.kind == ProgramGoalKind::Recruiting && snapshot.outlook.momentum > 0 {
        StrategyIdentity::MarketOpportunist
    } else if projected_slots >= 4 || snapshot.outlook.projected_returning_talent < 450 {
        StrategyIdentity::RosterRebuild
    } else {
        StrategyIdentity::MarketOpportunist
    };
    let reserve_target = snapshot.resources.minimum_reserve_cents;
    let remaining = total_available.saturating_sub(reserve_target).max(0);
    let retention_target =
        remaining.saturating_mul(if high_retention_risks > 0 { 45 } else { 25 }) / 100;
    let acquisition_target =
        remaining.saturating_mul(if projected_slots >= 3 { 50 } else { 30 }) / 100;
    let facility_target = remaining
        .saturating_sub(retention_target)
        .saturating_sub(acquisition_target);
    let mut needs = snapshot.roster.needs.clone();
    needs.sort_by(|left, right| {
        right
            .urgency
            .cmp(&left.urgency)
            .then_with(|| left.role.cmp(&right.role))
    });
    Ok(MultiYearStrategy {
        identity,
        horizon_seasons: snapshot.difficulty.planning_depth_seasons,
        allocations: vec![
            StrategyAllocation {
                purpose: "protected-reserve".to_owned(),
                target_cents: reserve_target,
                explanation: "Reserve is protected before discretionary commitments.".to_owned(),
            },
            StrategyAllocation {
                purpose: "retention".to_owned(),
                target_cents: retention_target,
                explanation: "Retention allocation follows returning value and portal risk."
                    .to_owned(),
            },
            StrategyAllocation {
                purpose: "recruiting-and-portal-acquisition".to_owned(),
                target_cents: acquisition_target,
                explanation: "Acquisition allocation follows projected roster vacancies."
                    .to_owned(),
            },
            StrategyAllocation {
                purpose: "facility-flexibility".to_owned(),
                target_cents: facility_target,
                explanation:
                    "Capital remains optional after reserve, retention, and roster needs."
                        .to_owned(),
            },
        ],
        priority_needs: needs
            .into_iter()
            .take(3)
            .map(|need| need.role)
            .collect(),
        explanations: vec![
            format!("Primary program goal: {:?}.", top_goal.kind),
            format!(
                "Projected roster slots {projected_slots}; high retention risks {high_retention_risks}."
            ),
            "The strategy is a recommendation over authoritative snapshots, not a domain transition."
                .to_owned(),
        ],
    })
}

fn explain_difficulty(difficulty: &DifficultySettings) -> Vec<DifficultyEffect> {
    let mut effects = vec![
        DifficultyEffect {
            setting: "information-quality".to_owned(),
            value: difficulty.information_quality,
            explanation:
                "Controls uncertainty penalties in evaluation; it does not expose hidden truth."
                    .to_owned(),
        },
        DifficultyEffect {
            setting: "decision-quality".to_owned(),
            value: difficulty.decision_quality,
            explanation:
                "Controls deterministic evaluation noise and mistake rate; budgets remain identical."
                    .to_owned(),
        },
        DifficultyEffect {
            setting: "planning-depth".to_owned(),
            value: u16::from(difficulty.planning_depth_seasons),
            explanation: "Controls multiyear horizon and candidate depth.".to_owned(),
        },
        DifficultyEffect {
            setting: "forgiveness".to_owned(),
            value: difficulty.forgiveness,
            explanation:
                "Favors recoverable plans and safety buffers without changing authoritative rules."
                    .to_owned(),
        },
        DifficultyEffect {
            setting: "negotiation-skill".to_owned(),
            value: difficulty.negotiation_skill,
            explanation:
                "Shapes preference among externally quoted options; it cannot make an unaffordable quote affordable."
                    .to_owned(),
        },
        DifficultyEffect {
            setting: "adaptation-speed".to_owned(),
            value: difficulty.adaptation_speed,
            explanation:
                "Shapes how quickly strategy and schedule preferences react to the current snapshot."
                    .to_owned(),
        },
        DifficultyEffect {
            setting: "user-scouting-uncertainty".to_owned(),
            value: difficulty.user_scouting_uncertainty,
            explanation:
                "Declares user-facing information uncertainty and does not modify authoritative player truth."
                    .to_owned(),
        },
    ];
    effects.extend(
        difficulty
            .explicit_handicaps
            .iter()
            .filter(|handicap| handicap.enabled)
            .map(|handicap| DifficultyEffect {
                setting: format!("explicit-handicap:{:?}", handicap.kind),
                value: handicap.value_basis_points,
                explanation: format!(
                    "Explicit, labeled, disableable handicap: {}. It is declared at the boundary and is not silently applied by this planner.",
                    handicap.label
                ),
            }),
    );
    effects
}

fn retention_score(risk: &crate::models::PortalRiskSnapshot, snapshot: &AiBoundarySnapshot) -> i32 {
    i32::from(risk.risk) * 2
        + i32::from(risk.roster_value) * 2
        + i32::from(risk.relationship_value)
        + i32::from(snapshot.coach.retention_priority)
}

fn portal_target_score(target: &crate::models::PortalTargetSnapshot) -> i32 {
    i32::from(target.scouted_value) * 2 + i32::from(target.system_fit) + i32::from(target.role_fit)
}

fn facility_score(project: &crate::models::FacilityOpportunitySnapshot) -> i32 {
    i32::from(project.strategic_fit) + i32::from(project.marginal_benefit)
}

fn job_score(job: &crate::models::JobOpportunitySnapshot, snapshot: &AiBoundarySnapshot) -> i32 {
    i32::from(job.fit) + i32::from(job.reputation_value) + i32::from(job.coach_interest)
        - i32::from(snapshot.coach.loyalty) / 2
        + i32::from(snapshot.difficulty.market_opportunity_awareness) / 3
}

fn rotation_score(
    player: &crate::models::RosterPlayerSnapshot,
    snapshot: &AiBoundarySnapshot,
) -> i32 {
    i32::from(player.estimated_value) * 4
        + i32::from(player.development_upside) * i32::from(snapshot.coach.development_priority)
            / 1_000
        + i32::from(player.leadership)
        + i32::from(player.chemistry_fit)
        + i32::from(player.requested_minutes) * i32::from(snapshot.coach.rotation_stability) / 40
        - i32::from(player.fatigue) * 2
}

fn projected_roster_slots(snapshot: &AiBoundarySnapshot) -> u8 {
    let committed_recruits = u8::try_from(
        snapshot
            .recruiting
            .candidates
            .iter()
            .filter(|candidate| candidate.already_committed)
            .count(),
    )
    .unwrap_or(u8::MAX);
    snapshot
        .roster
        .max_roster_slots
        .saturating_sub(snapshot.roster.occupied_roster_slots)
        .saturating_add(snapshot.roster.projected_departures)
        .min(snapshot.roster.max_roster_slots)
        .saturating_sub(committed_recruits)
}

fn rotation_minute_limit(player: &crate::models::RosterPlayerSnapshot) -> u16 {
    40_u16.saturating_sub(player.fatigue / 50).max(20)
}

fn average_u16(values: &[u16]) -> u16 {
    if values.is_empty() {
        return 0;
    }
    let total = values.iter().map(|value| u64::from(*value)).sum::<u64>();
    u16::try_from(total / u64::try_from(values.len()).unwrap_or(1)).unwrap_or(u16::MAX)
}

fn player_addresses_need(player: &crate::models::RosterPlayerSnapshot, need_role: &str) -> bool {
    player
        .positions
        .iter()
        .any(|position| need_role.contains(position) || position.contains(need_role))
}

fn rotation_marginal_score(
    player: &crate::models::RosterPlayerSnapshot,
    assigned_minutes: u16,
    snapshot: &AiBoundarySnapshot,
) -> i32 {
    rotation_score(player, snapshot) - i32::from(assigned_minutes) * 70
}

fn action_key(action: &AiRecommendedAction) -> String {
    match action {
        AiRecommendedAction::ReserveFunds { account_id, .. } => {
            format!("reserve:{account_id}")
        }
        AiRecommendedAction::AllocateRecruitingAttention { prospect_id, .. } => {
            format!("attention:{prospect_id}")
        }
        AiRecommendedAction::RecommendRecruitingOffer { prospect_id, .. } => {
            format!("recruit-offer:{prospect_id}")
        }
        AiRecommendedAction::SetRotation { .. } => "rotation".to_owned(),
        AiRecommendedAction::PrioritizeRetention { player_id, .. } => {
            format!("retain:{player_id}")
        }
        AiRecommendedAction::RecommendPortalOffer { player_id, .. } => {
            format!("portal:{player_id}")
        }
        AiRecommendedAction::RecommendFacilityProject { project_id, .. } => {
            format!("facility:{project_id}")
        }
        AiRecommendedAction::RecommendJobDecision { offer_id, .. } => {
            format!("job:{offer_id}")
        }
        AiRecommendedAction::RecommendScheduleProfile { .. } => "schedule".to_owned(),
    }
}

fn deterministic_signed_noise(
    seed: u64,
    season: u16,
    program_id: &str,
    entity_id: &str,
    range: u16,
) -> i32 {
    if range == 0 {
        return 0;
    }
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/ai-decision-noise/v1\0");
    hasher.update(&seed.to_le_bytes());
    hasher.update(&season.to_le_bytes());
    hasher.update(program_id.as_bytes());
    hasher.update(b"\0");
    hasher.update(entity_id.as_bytes());
    let bytes = hasher.finalize();
    let sample = u16::from_le_bytes([bytes.as_bytes()[0], bytes.as_bytes()[1]]);
    let width = u32::from(range).saturating_mul(2).saturating_add(1);
    i32::try_from(u32::from(sample) % width).unwrap_or(0) - i32::from(range)
}

fn clamp_score(value: i32) -> u16 {
    u16::try_from(value.clamp(0, 1_000)).unwrap_or(0)
}

fn validate_score(value: u16, subject: &str) -> Result<(), AiError> {
    if value <= 1_000 {
        Ok(())
    } else {
        Err(invalid(format!("{subject} score exceeds 1000")))
    }
}

fn authoritative_digest<T: Serialize>(value: &T, domain: &[u8]) -> Result<String, AiError> {
    let bytes =
        serde_json::to_vec(value).map_err(|error| AiError::Serialization(error.to_string()))?;
    let mut hasher = blake3::Hasher::new();
    hasher.update(domain);
    hasher.update(&bytes);
    Ok(hasher.finalize().to_hex().to_string())
}

fn invalid(message: impl Into<String>) -> AiError {
    AiError::InvalidSnapshot(message.into())
}
