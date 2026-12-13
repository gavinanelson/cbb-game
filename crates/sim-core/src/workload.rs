//! Fixed-point load shared by simulation, event reconciliation and live snapshots.
use sim_models::{DefensiveSystem, GameStrategy, GameTeamInput, PacePreference, PlayerId};
use std::collections::BTreeMap;

#[derive(Clone)]
pub(crate) struct Workload {
    // Hundredths of a fatigue point. Keep fractions between possessions.
    loads: BTreeMap<PlayerId, i32>,
}

impl Workload {
    pub fn new(team: &GameTeamInput) -> Self {
        Self {
            loads: team
                .players
                .iter()
                .map(|p| (p.id.clone(), i32::from(p.initial_fatigue.value()) * 100))
                .collect(),
        }
    }

    pub fn level(&self, id: &PlayerId) -> u8 {
        (self.loads[id] / 100) as u8
    }

    pub fn recover(&mut self, overtime: bool) {
        for load in self.loads.values_mut() {
            *load = (*load - if overtime { 600 } else { 2400 }).max(0);
        }
    }

    pub fn accrue(
        &mut self,
        team: &GameTeamInput,
        lineup: &[PlayerId; 5],
        strategy: &GameStrategy,
        seconds: u16,
        legacy: bool,
    ) {
        let seconds = i32::from(seconds);
        let tempo = match strategy.pace {
            PacePreference::Deliberate => -14,
            PacePreference::Balanced => 0,
            PacePreference::Fast => 22,
        };
        let press = match strategy.defense {
            DefensiveSystem::FullCourtPressure => 24,
            DefensiveSystem::AggressiveHedge | DefensiveSystem::OneThreeOneZone => 10,
            _ => 0,
        };
        for player in &team.players {
            let active = lineup.contains(&player.id);
            let delta = if legacy {
                if active {
                    (seconds / 8).max(1) * 100
                } else {
                    -200
                }
            } else if active {
                // The fixed cost per trip makes both teams work harder in a
                // fast game. The team pushing or pressing pays additional load.
                let effort =
                    100 + tempo + press + (i32::from(strategy.defensive_pressure.value()) - 50) / 3;
                let stamina = 170 - i32::from(player.attributes.stamina.value());
                (seconds * 4 + 55) * effort * stamina / 10_000
            } else {
                -seconds * 11
            };
            let load = self.loads.get_mut(&player.id).expect("roster load");
            *load = (*load + delta).clamp(0, 10_000);
        }
    }
}
