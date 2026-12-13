use std::collections::{BTreeMap, BTreeSet};

use sim_models::{
    Player, PlayerId, Position, PositionMinutes, ProgramRoster, ROTATION_SCHEMA_VERSION,
    RotationAssignment, RotationPlan, RulesetSnapshot,
};
use thiserror::Error;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum RotationSolveError {
    #[error("roster {0} references a player that was not supplied")]
    MissingPlayer(sim_models::ProgramId),
    #[error("roster {program_id} has no eligible minute coverage at {position:?}")]
    MissingPositionCoverage {
        program_id: sim_models::ProgramId,
        position: Position,
    },
    #[error("generated rotation failed validation: {0}")]
    InvalidRotation(String),
}

pub fn solve_rotation(
    roster: &ProgramRoster,
    players: &[Player],
    ruleset: &RulesetSnapshot,
) -> Result<RotationPlan, RotationSolveError> {
    let players_by_id = players
        .iter()
        .map(|player| (player.id.clone(), player))
        .collect::<BTreeMap<_, _>>();
    let roster_players = roster
        .player_ids
        .iter()
        .map(|player_id| {
            players_by_id
                .get(player_id)
                .copied()
                .ok_or_else(|| RotationSolveError::MissingPlayer(roster.program_id.clone()))
        })
        .collect::<Result<Vec<_>, _>>()?;
    let regulation_minutes =
        u16::from(ruleset.game.regulation_periods) * u16::from(ruleset.game.period_minutes);
    let mut used_minutes = BTreeMap::<PlayerId, u16>::new();
    let mut assignments = BTreeMap::<PlayerId, BTreeMap<Position, u16>>::new();

    for position in Position::ALL {
        let mut candidates = roster_players
            .iter()
            .copied()
            .filter(|player| player.can_play(position))
            .collect::<Vec<_>>();
        candidates.sort_by(|left, right| {
            position_score(right, position)
                .cmp(&position_score(left, position))
                .then_with(|| left.id.cmp(&right.id))
        });
        if candidates.is_empty() {
            return Err(RotationSolveError::MissingPositionCoverage {
                program_id: roster.program_id.clone(),
                position,
            });
        }

        let available_candidates = candidates
            .iter()
            .filter(|player| {
                used_minutes.get(&player.id).copied().unwrap_or(0) < regulation_minutes
            })
            .count();
        let mut remaining = regulation_minutes;
        for (candidate_index, player) in candidates.into_iter().enumerate() {
            let already_used = used_minutes.get(&player.id).copied().unwrap_or(0);
            let capacity = regulation_minutes.saturating_sub(already_used);
            if capacity == 0 {
                continue;
            }
            let preferred = if candidate_index == 0 && available_candidates > 1 {
                remaining.min(28)
            } else {
                remaining
            };
            let allocated = preferred.min(capacity);
            if allocated == 0 {
                continue;
            }
            *used_minutes.entry(player.id.clone()).or_default() += allocated;
            assignments
                .entry(player.id.clone())
                .or_default()
                .insert(position, allocated);
            remaining -= allocated;
            if remaining == 0 {
                break;
            }
        }
        if remaining != 0 {
            return Err(RotationSolveError::MissingPositionCoverage {
                program_id: roster.program_id.clone(),
                position,
            });
        }
    }

    let plan = RotationPlan {
        schema_version: ROTATION_SCHEMA_VERSION,
        program_id: roster.program_id.clone(),
        regulation_minutes,
        assignments: assignments
            .into_iter()
            .map(|(player_id, minutes_by_position)| {
                let position_minutes = minutes_by_position
                    .into_iter()
                    .map(|(position, minutes)| PositionMinutes { position, minutes })
                    .collect::<Vec<_>>();
                let total_minutes = position_minutes.iter().map(|minutes| minutes.minutes).sum();
                RotationAssignment {
                    player_id,
                    position_minutes,
                    total_minutes,
                }
            })
            .collect(),
    };
    plan.validate(roster, players, ruleset)
        .map_err(|error| RotationSolveError::InvalidRotation(error.to_string()))?;
    Ok(plan)
}

fn position_score(player: &Player, position: Position) -> u32 {
    let attributes = &player.attributes;
    let value = |rating: sim_models::Rating| u32::from(rating.value());
    let base = match position {
        Position::PointGuard => {
            value(attributes.ball_handling)
                + value(attributes.passing)
                + value(attributes.perimeter_defense)
                + value(attributes.speed)
                + value(attributes.basketball_iq)
        }
        Position::ShootingGuard => {
            value(attributes.three_point)
                + value(attributes.ball_handling)
                + value(attributes.perimeter_defense)
                + value(attributes.speed)
                + value(attributes.athleticism)
        }
        Position::SmallForward => {
            value(attributes.finishing)
                + value(attributes.three_point)
                + value(attributes.perimeter_defense)
                + value(attributes.interior_defense)
                + value(attributes.athleticism)
        }
        Position::PowerForward => {
            value(attributes.finishing)
                + value(attributes.interior_defense)
                + value(attributes.offensive_rebounding)
                + value(attributes.defensive_rebounding)
                + value(attributes.strength)
        }
        Position::Center => {
            value(attributes.finishing)
                + value(attributes.interior_defense)
                + value(attributes.offensive_rebounding)
                + value(attributes.defensive_rebounding)
                + value(attributes.strength)
        }
    };
    base + value(player.attributes.stamina)
}

pub fn rotation_player_ids(plan: &RotationPlan) -> BTreeSet<&PlayerId> {
    plan.assignments
        .iter()
        .map(|assignment| &assignment.player_id)
        .collect()
}
