use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::RECRUITING_SCHEMA_VERSION;
use crate::engine::{RecruitingAction, RecruitingError, attention_curve};
use crate::models::{BoardPriority, CommitmentState, NamedContribution, RecruitingState, Score};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AiRecruitingStrategy {
    pub schema_version: u16,
    pub reserve_attention: u16,
    pub maximum_attention_per_target: u16,
    pub maximum_guaranteed_annual: u64,
    pub roster_need_by_position: BTreeMap<String, u16>,
}

impl Default for AiRecruitingStrategy {
    fn default() -> Self {
        Self {
            schema_version: RECRUITING_SCHEMA_VERSION,
            reserve_attention: 0,
            maximum_attention_per_target: 20,
            maximum_guaranteed_annual: u64::MAX,
            roster_need_by_position: BTreeMap::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AiTargetEvaluation {
    pub prospect_id: String,
    pub eligible: bool,
    pub roster_need: Score,
    pub scouted_value: Score,
    pub current_interest: Score,
    pub commitment_opportunity: Score,
    pub board_priority: Score,
    pub compensation_headroom: Score,
    pub total: Score,
    pub explanations: Vec<NamedContribution>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AiAllocationPlan {
    pub schema_version: u16,
    pub program_id: String,
    pub attention_available: u16,
    pub attention_reserved: u16,
    pub actions: Vec<RecruitingAction>,
    pub target_evaluations: Vec<AiTargetEvaluation>,
    pub explanations: Vec<NamedContribution>,
}

pub fn build_ai_allocation_plan(
    state: &RecruitingState,
    program_id: &str,
    strategy: &AiRecruitingStrategy,
) -> Result<AiAllocationPlan, RecruitingError> {
    if strategy.schema_version != RECRUITING_SCHEMA_VERSION {
        return Err(RecruitingError::SchemaMismatch {
            expected: RECRUITING_SCHEMA_VERSION,
            actual: strategy.schema_version,
        });
    }
    if strategy.maximum_attention_per_target == 0 {
        return Err(RecruitingError::InvalidModel(
            "AI maximum attention per target must be positive".to_owned(),
        ));
    }
    if strategy
        .roster_need_by_position
        .values()
        .any(|need| *need > 100)
    {
        return Err(RecruitingError::InvalidModel(
            "AI roster need values must be between 0 and 100".to_owned(),
        ));
    }
    let board = state
        .boards
        .get(program_id)
        .ok_or_else(|| RecruitingError::ProgramNotFound(program_id.to_owned()))?;
    let already_spent = board
        .entries
        .values()
        .map(|entry| entry.attention_this_week)
        .fold(0_u16, u16::saturating_add);
    let unspent = board.weekly_attention_budget.saturating_sub(already_spent);
    let reserve = strategy.reserve_attention.min(unspent);
    let attention_available = unspent.saturating_sub(reserve);

    let mut targets = board
        .entries
        .values()
        .filter(|entry| entry.active)
        .map(|entry| {
            evaluate_target(
                state,
                program_id,
                &entry.prospect_id,
                entry.priority,
                strategy,
            )
        })
        .collect::<Result<Vec<_>, _>>()?;
    targets.sort_by(|left, right| left.prospect_id.cmp(&right.prospect_id));

    let mut allocated = BTreeMap::<String, u16>::new();
    for _ in 0..attention_available {
        let candidate = targets
            .iter()
            .filter(|target| target.eligible)
            .filter_map(|target| {
                let entry = &board.entries[&target.prospect_id];
                let new_points = allocated.get(&target.prospect_id).copied().unwrap_or(0);
                if entry.attention_this_week.saturating_add(new_points)
                    >= strategy.maximum_attention_per_target
                {
                    return None;
                }
                let before = entry.attention_this_week.saturating_add(new_points);
                let marginal = attention_curve(before.saturating_add(1))
                    .saturating_sub(attention_curve(before));
                Some((target.total.saturating_add(marginal * 20), target))
            })
            .max_by(|(left_score, left), (right_score, right)| {
                left_score
                    .cmp(right_score)
                    .then_with(|| right.prospect_id.cmp(&left.prospect_id))
            });
        let Some((_, target)) = candidate else {
            break;
        };
        *allocated.entry(target.prospect_id.clone()).or_default() += 1;
    }

    let actions = allocated
        .into_iter()
        .filter(|(_, points)| *points > 0)
        .map(
            |(prospect_id, points)| RecruitingAction::AllocateAttention {
                program_id: program_id.to_owned(),
                prospect_id,
                points,
            },
        )
        .collect::<Vec<_>>();
    let allocated_total = actions
        .iter()
        .map(|action| match action {
            RecruitingAction::AllocateAttention { points, .. } => *points,
            _ => 0,
        })
        .fold(0_u16, u16::saturating_add);
    let explanations = vec![
        named(
            "finite-attention",
            Score::from(allocated_total),
            "AI allocation is emitted as ordinary budget-checked recruiting actions.",
        ),
        named(
            "reserve",
            -Score::from(reserve),
            "The configured attention reserve remains unallocated.",
        ),
        named(
            "diminishing-returns",
            0,
            "Target selection compares the next marginal point using the shared attention curve.",
        ),
    ];
    Ok(AiAllocationPlan {
        schema_version: RECRUITING_SCHEMA_VERSION,
        program_id: program_id.to_owned(),
        attention_available,
        attention_reserved: reserve,
        actions,
        target_evaluations: targets,
        explanations,
    })
}

fn evaluate_target(
    state: &RecruitingState,
    program_id: &str,
    prospect_id: &str,
    priority: BoardPriority,
    strategy: &AiRecruitingStrategy,
) -> Result<AiTargetEvaluation, RecruitingError> {
    let recruitment = state
        .prospects
        .get(prospect_id)
        .ok_or_else(|| RecruitingError::ProspectNotFound(prospect_id.to_owned()))?;
    let courtship = recruitment.courtships.get(program_id).ok_or_else(|| {
        RecruitingError::CourtshipMissing {
            program_id: program_id.to_owned(),
            prospect_id: prospect_id.to_owned(),
        }
    })?;
    let need = strategy
        .roster_need_by_position
        .get(&recruitment.prospect.position)
        .copied()
        .unwrap_or(50);
    let roster_need = Score::from(need) * 10;
    let scouted_value = recruitment
        .scouting_reports
        .get(program_id)
        .map(|report| {
            (Score::from(report.values.current_ability.estimate)
                + Score::from(report.values.potential.estimate)
                + Score::from(report.values.immediate_readiness.estimate))
                / 3
        })
        .unwrap_or(Score::from(
            recruitment.prospect.public_composite.public_grade,
        ));
    let current_interest = state.evaluate_interest(prospect_id, program_id)?.total / 10;
    let (commitment_opportunity, signed_elsewhere) = match &recruitment.commitment {
        CommitmentState::Open
        | CommitmentState::Interested { .. }
        | CommitmentState::TopGroup { .. }
        | CommitmentState::Finalist { .. } => (500, false),
        CommitmentState::SoftVerbal {
            program_id: committed,
            ..
        } if committed == program_id => (650, false),
        CommitmentState::SoftVerbal { .. } => (250, false),
        CommitmentState::FirmVerbal {
            program_id: committed,
            ..
        } if committed == program_id => (600, false),
        CommitmentState::FirmVerbal { .. } => (50, false),
        CommitmentState::Signed {
            program_id: committed,
            ..
        } if committed == program_id => (300, false),
        CommitmentState::Signed { .. } | CommitmentState::Enrolled { .. } => (-1_000, true),
    };
    let board_priority = match priority {
        BoardPriority::Watch => 100,
        BoardPriority::Backup => 250,
        BoardPriority::Priority => 500,
        BoardPriority::MustHave => 750,
    };
    let (compensation_headroom, over_ceiling) = match &courtship.offer {
        Some(offer)
            if offer.compensation.guaranteed_annual() > strategy.maximum_guaranteed_annual =>
        {
            (-1_000, true)
        }
        Some(offer) if strategy.maximum_guaranteed_annual != u64::MAX => {
            let remaining = strategy
                .maximum_guaranteed_annual
                .saturating_sub(offer.compensation.guaranteed_annual());
            let denominator = strategy.maximum_guaranteed_annual.max(1);
            (
                Score::try_from(remaining.saturating_mul(300) / denominator).unwrap_or(300),
                false,
            )
        }
        Some(_) => (300, false),
        None => (0, false),
    };
    let eligible = !signed_elsewhere && !over_ceiling;
    let total = roster_need
        .saturating_add(scouted_value)
        .saturating_add(current_interest)
        .saturating_add(commitment_opportunity)
        .saturating_add(board_priority)
        .saturating_add(compensation_headroom);
    let explanations = vec![
        named(
            "roster-need",
            roster_need,
            "Position-specific roster need supplied to the AI planner.",
        ),
        named(
            "scouted-value",
            scouted_value,
            "Staff scouting is used when available; otherwise public composite is used.",
        ),
        named(
            "current-interest",
            current_interest,
            "Current interest uses the same explainable utility as every program.",
        ),
        named(
            "commitment-opportunity",
            commitment_opportunity,
            if signed_elsewhere {
                "Signed prospects are excluded from ordinary pursuit."
            } else {
                "Commitment status changes the value of continued pursuit."
            },
        ),
        named(
            "board-priority",
            board_priority,
            "Program board priority directs finite attention.",
        ),
        named(
            "compensation-headroom",
            compensation_headroom,
            if over_ceiling {
                "An existing guarantee above the configured ceiling makes this target ineligible."
            } else {
                "Offer terms are checked against the configured guarantee ceiling."
            },
        ),
    ];
    Ok(AiTargetEvaluation {
        prospect_id: prospect_id.to_owned(),
        eligible,
        roster_need,
        scouted_value,
        current_interest,
        commitment_opportunity,
        board_priority,
        compensation_headroom,
        total,
        explanations,
    })
}

fn named(factor: &str, contribution: Score, explanation: &str) -> NamedContribution {
    NamedContribution {
        factor: factor.to_owned(),
        contribution,
        explanation: explanation.to_owned(),
    }
}
