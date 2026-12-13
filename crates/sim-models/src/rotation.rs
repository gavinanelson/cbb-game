//! Coaching preferences apply to the same allocation as the minute budget.
//! Group membership never reserves extra minutes or dictates a game clock.
use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};

use crate::{PlayerId, Position, RotationPlan};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RotationGroupKind {
    Together,
    Anchor,
    Stagger,
    Limit,
    Closing,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RotationPriority {
    Low,
    Normal,
    High,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RotationGroup {
    pub name: String,
    pub kind: RotationGroupKind,
    pub priority: RotationPriority,
    pub player_ids: Vec<PlayerId>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_minutes: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_on_floor: Option<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RotationCoaching {
    /// One player per position, ordered as Position::ALL.
    pub starters: Vec<PlayerId>,
    pub groups: Vec<RotationGroup>,
}

impl RotationPlan {
    pub(crate) fn valid_coaching(&self, can_play: impl Fn(&PlayerId, Position) -> bool) -> bool {
        let Some(plan) = &self.coaching else {
            return true;
        };
        let assigned = |ids: &[PlayerId]| {
            ids.iter().collect::<BTreeSet<_>>().len() == ids.len()
                && ids
                    .iter()
                    .all(|id| self.assignments.iter().any(|a| &a.player_id == id))
        };
        plan.starters.len() == 5
            && assigned(&plan.starters)
            && plan
                .starters
                .iter()
                .zip(Position::ALL)
                .all(|(id, p)| can_play(id, p))
            && plan.groups.len() <= 12
            && plan.groups.iter().all(|g| {
                let size = g.player_ids.len();
                !g.name.trim().is_empty()
                    && g.name.encode_utf16().count() <= 40
                    && !g.name.chars().any(char::is_control)
                    && (2..=5).contains(&size)
                    && assigned(&g.player_ids)
                    && g.target_minutes.is_none_or(|n| {
                        g.kind == RotationGroupKind::Together
                            && (1..=self.regulation_minutes).contains(&n)
                    })
                    && match g.max_on_floor {
                        Some(n) => {
                            g.kind == RotationGroupKind::Limit
                                && (1..size).contains(&usize::from(n))
                        }
                        None => g.kind != RotationGroupKind::Limit,
                    }
                    && (!matches!(
                        g.kind,
                        RotationGroupKind::Together | RotationGroupKind::Closing
                    ) || fits(&g.player_ids, 0, &can_play))
            })
    }
}

fn fits(ids: &[PlayerId], used: u8, can_play: &impl Fn(&PlayerId, Position) -> bool) -> bool {
    let Some((id, rest)) = ids.split_first() else {
        return true;
    };
    Position::ALL.iter().enumerate().any(|(i, &p)| {
        let bit = 1 << i;
        used & bit == 0 && can_play(id, p) && fits(rest, used | bit, can_play)
    })
}

impl RotationPlan {
    /// Resolve a position-valid opening five even for older plans containing
    /// only minutes. Backtrack if the best guard is also the only wing.
    #[must_use]
    pub fn opening_five(&self) -> Option<[PlayerId; 5]> {
        if let Some(coaching) = &self.coaching {
            return coaching.starters.clone().try_into().ok();
        }
        fn assign(plan: &RotationPlan, chosen: &mut Vec<PlayerId>) -> bool {
            let Some(&position) = Position::ALL.get(chosen.len()) else {
                return true;
            };
            let mut options: Vec<_> = plan
                .assignments
                .iter()
                .filter_map(|a| {
                    let minutes = a.position_minutes.iter().find(|m| m.position == position)?;
                    Some((std::cmp::Reverse(minutes.minutes), &a.player_id))
                })
                .collect();
            options.sort_unstable();
            for (_, id) in options {
                if !chosen.contains(id) {
                    chosen.push(id.clone());
                    if assign(plan, chosen) {
                        return true;
                    }
                    chosen.pop();
                }
            }
            false
        }
        let mut selected = Vec::new();
        assign(self, &mut selected);
        selected.try_into().ok()
    }
}
