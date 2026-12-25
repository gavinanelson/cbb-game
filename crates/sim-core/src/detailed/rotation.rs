//! Choose a complete five at each coaching decision. Substitutions still use
//! individual events, so replay and Live Coach share the same game history.
use sim_models::{
    GameEvent, GameEventKind, GamePlayerInput, GameTeamInput, PlayerId, Position, RotationGroup,
    RotationGroupKind, RotationPlan, RotationPriority,
};

use super::{DetailedSimulationError, TeamRuntime, push_event};

// A validated game roster has at most 25 players. Mask bits refer to the
// immutable roster order, never to an on-court slot or an external player ID.
type Lineup = u32;

fn membership(players: &[GamePlayerInput], ids: &[PlayerId]) -> Lineup {
    players.iter().enumerate().fold(0, |mask, (i, player)| {
        if ids.contains(&player.id) {
            mask | (1 << i)
        } else {
            mask
        }
    })
}

// Expand one legal position at a time. Deduplicate interchangeable assignments
// after each step. Even a multi-position player can fill only one slot.
// Players can cover their natural positions plus any position explicitly
// assigned by the coach in the rotation plan.
fn legal_fives(players: &[GamePlayerInput], plan: &RotationPlan, available: Lineup) -> Vec<Lineup> {
    let mut partial = vec![0];
    for (slot_index, position) in Position::ALL.iter().copied().enumerate() {
        let mut next = Vec::new();
        for (index, player) in players.iter().enumerate() {
            let bit = 1 << index;
            if available & bit == 0 {
                continue;
            }
            let assigned = plan
                .assignments
                .iter()
                .find(|a| a.player_id == player.id)
                .is_some_and(|a| {
                    a.position_minutes
                        .iter()
                        .any(|m| m.position == position && m.minutes > 0)
                })
                || plan
                    .coaching
                    .as_ref()
                    .and_then(|c| c.starters.get(slot_index))
                    .is_some_and(|id| id == &player.id);
            if player.positions.can_play(position) || assigned {
                next.extend(
                    partial
                        .iter()
                        .filter(|&&mask| mask & bit == 0)
                        .map(|mask| mask | bit),
                );
            }
        }
        next.sort_unstable();
        next.dedup();
        partial = next;
    }
    partial
}

#[derive(Clone)]
struct Group {
    members: Lineup,
    shared_seconds: u32,
}

impl Group {
    fn score(&self, rule: &RotationGroup, five: Lineup, closing: bool) -> i32 {
        let on = five & self.members;
        let count = on.count_ones() as i32;
        // Compare preferences in seconds of minute-target deficit. None can
        // override disqualification or create minutes beyond the team budget.
        let weight = match rule.priority {
            RotationPriority::High => 240,
            RotationPriority::Normal => 105,
            RotationPriority::Low => 40,
        };
        match rule.kind {
            RotationGroupKind::Together => {
                if on != self.members {
                    return 0;
                }
                if let Some(target) = rule.target_minutes
                    && self.shared_seconds >= u32::from(target) * 60
                {
                    return 0;
                }
                weight
            }
            RotationGroupKind::Anchor => {
                if count == 0 {
                    -weight
                } else {
                    0
                }
            }
            RotationGroupKind::Stagger => -weight * (count - 1).max(0),
            RotationGroupKind::Limit => {
                -weight * (count - i32::from(rule.max_on_floor.unwrap_or(1))).max(0)
            }
            RotationGroupKind::Closing => {
                if closing {
                    weight * count * 2
                } else {
                    0
                }
            }
        }
    }
}

#[derive(Clone)]
pub(super) struct Rotation {
    targets: Vec<i32>,
    starters: Lineup,
    candidates: Vec<Lineup>,
    groups: Vec<Group>,
    elapsed: u32,
    next_review: u32,
}

impl Rotation {
    pub(super) fn new(team: &GameTeamInput) -> Option<Self> {
        let plan = team.rotation.as_ref()?;
        let mut selected = 0;
        let targets = team
            .players
            .iter()
            .enumerate()
            .map(|(i, player)| {
                if let Some(a) = plan.assignments.iter().find(|a| a.player_id == player.id) {
                    selected |= 1 << i;
                    i32::from(a.total_minutes)
                } else {
                    0
                }
            })
            .collect();
        let groups = plan
            .coaching
            .iter()
            .flat_map(|c| &c.groups)
            .map(|rule| Group {
                members: membership(&team.players, &rule.player_ids),
                shared_seconds: 0,
            })
            .collect();
        Some(Self {
            targets,
            starters: membership(&team.players, &team.starters),
            candidates: legal_fives(&team.players, plan, selected),
            groups,
            elapsed: 0,
            next_review: 90,
        })
    }

    pub(super) fn protect_manual_change(&mut self) {
        self.next_review = self.elapsed + 120;
    }
}

pub(super) fn substitute(
    team: &mut TeamRuntime,
    opponent: &TeamRuntime,
    duration: u16,
    period: u8,
    clock: u16,
    events: &mut Vec<GameEvent>,
) -> Result<(), DetailedSimulationError> {
    if team.rotation.is_none() {
        super::legacy_substitutions(team, period, clock, events);
        return Ok(());
    }
    let margin = team.points().abs_diff(opponent.points());
    let players = &team.input.players;
    let plan = team.input.rotation.as_ref().expect("planned rotation");
    let state = team.rotation.as_mut().expect("planned rotation state");
    let current = membership(players, &team.lineup);
    state.elapsed += u32::from(duration);
    for group in &mut state.groups {
        if current & group.members == group.members {
            group.shared_seconds += u32::from(duration);
        }
    }
    let regulation = u32::from(plan.regulation_minutes) * 60;
    if (clock == 0 && state.elapsed >= regulation && margin != 0)
        || (state.elapsed < state.next_review
            && !team
                .lineup
                .iter()
                .any(|id| team.stats[id].personal_fouls >= 5))
    {
        return Ok(());
    }
    let remaining = regulation.saturating_sub(state.elapsed);
    let closing = remaining <= 180 && margin <= 8;
    let horizon = if remaining <= 180 { 35 } else { 80 };
    state.next_review = state.elapsed + horizon;

    // A defender's matchup fit is worth at most ten seconds of target debt.
    // Use the opposing five on the floor, including recent substitutions.
    let perimeter_bias = opponent
        .lineup
        .iter()
        .map(|id| {
            let attributes = &opponent.player(id).attributes;
            i32::from(attributes.three_point.value()) - i32::from(attributes.finishing.value())
        })
        .sum::<i32>()
        .clamp(-100, 100);
    let mut eligible = 0_u32;
    let mut scores = [0; 25];
    for (i, player) in players.iter().enumerate() {
        let stats = &team.stats[&player.id];
        if stats.personal_fouls >= 5 {
            continue;
        }
        eligible |= 1 << i;
        let target = state.targets[i];
        // Project to the next review so the coach can anticipate a shortfall
        // instead of waiting for a player to fall behind. Overtime has no
        // regulation debt. Give trusted high-minute players preference then.
        let deficit = if remaining == 0 {
            target * 5
        } else {
            let through = i64::from((state.elapsed + horizon).min(regulation));
            let expected = i64::from(target) * through / i64::from(plan.regulation_minutes);
            expected as i32 - stats.minutes_seconds as i32
        };
        let fatigue = i32::from(
            team.fatigue
                .level(&player.id)
                .saturating_sub(if team.legacy { 68 } else { 52 }),
        );
        let foul_risk = if remaining > 240 && stats.personal_fouls >= 4 {
            200
        } else if remaining > regulation / 2 && stats.personal_fouls >= 2 {
            125
        } else {
            0
        };
        let continuity = if current & (1 << i) != 0 {
            if remaining > 180 { 112 } else { 35 }
        } else {
            0
        };
        let defensive_fit = i32::from(player.attributes.perimeter_defense.value())
            - i32::from(player.attributes.interior_defense.value());
        let matchup = defensive_fit * perimeter_bias / 1000;
        scores[i] = deficit + continuity - fatigue * 3 - foul_risk + matchup;
    }

    if !state.candidates.iter().any(|five| five & eligible == *five) {
        // The rotation no longer covers all positions. Expand to unused
        // reserves only when no legal five remains among the assigned players.
        state.candidates = legal_fives(players, plan, eligible);
    }
    let rules = plan.coaching.iter().flat_map(|c| &c.groups);
    let chosen = state
        .candidates
        .iter()
        .copied()
        .filter(|five| five & eligible == *five)
        .max_by_key(|&five| {
            let mut bits = five;
            // Stagger relief by default. Without this soft preference, five
            // identical minute targets can send the entire bench in at once.
            let extra_backups = (five & !state.starters).count_ones().saturating_sub(2);
            let mut score = -35 * extra_backups.pow(2) as i32;
            let mut reserves = 0;
            while bits != 0 {
                let i = bits.trailing_zeros() as usize;
                score += scores[i];
                reserves += i32::from(state.targets[i] == 0);
                bits &= bits - 1;
            }
            for (group, rule) in state.groups.iter().zip(rules.clone()) {
                score += group.score(rule, five, closing);
            }
            (-reserves, score)
        });
    let next = match chosen {
        Some(five) => five,
        None => {
            // With a whole position disqualified, playing out of position
            // is preferable to putting a fouled-out player back in.
            let mut active: Vec<_> = (0..players.len())
                .filter(|i| eligible & (1 << i) != 0)
                .collect();
            if active.len() < 5 {
                return Err(DetailedSimulationError::Reconciliation(
                    "fewer than five players remain eligible after disqualifications".to_owned(),
                ));
            }
            active.sort_by_key(|&i| (state.targets[i] == 0, -scores[i]));
            active[..5].iter().fold(0, |mask, i| mask | (1 << i))
        }
    };
    let mut incoming = next & !current;
    for (i, outgoing) in players.iter().enumerate() {
        if current & !next & (1 << i) == 0 {
            continue;
        }
        let replacement = &players[incoming.trailing_zeros() as usize];
        incoming &= incoming - 1;
        let slot = team
            .lineup
            .iter_mut()
            .find(|id| **id == outgoing.id)
            .expect("active player");
        *slot = replacement.id.clone();
        push_event(
            events,
            period,
            clock,
            0,
            GameEventKind::Substitution {
                team_id: team.input.program_id.clone(),
                player_out_id: outgoing.id.clone(),
                player_in_id: replacement.id.clone(),
            },
        );
    }
    Ok(())
}
