//! Current five against current five. Probabilities are in basis points.
//! No bench strength or program reputation enters an action.
use super::*;
use sim_models::Position;

pub(super) fn elapsed(
    rng: &mut ChaCha8Rng,
    offense: &TeamRuntime,
    defense: &TeamRuntime,
    clock: u16,
    shot_clock: u8,
    retained: bool,
    closing_period: bool,
) -> u16 {
    let pace = offense.input.strategy.pace;
    let (lo, hi) = if offense.legacy {
        match pace {
            PacePreference::Fast => (6, 20),
            PacePreference::Balanced => (9, 25),
            PacePreference::Deliberate => (13, u16::from(shot_clock)),
        }
    } else if retained {
        (2, 14)
    } else {
        let shift: i32 = match pace {
            PacePreference::Fast => -2,
            PacePreference::Balanced => 0,
            PacePreference::Deliberate => 2,
        } + match offense.input.strategy.offense {
            OffensiveSystem::TransitionHeavy => -1,
            OffensiveSystem::PrincetonStyle => 1,
            _ => 0,
        } + match defense.input.strategy.defense {
            DefensiveSystem::FullCourtPressure => -1,
            DefensiveSystem::PackLine | DefensiveSystem::TwoThreeZone => 1,
            _ => 0,
        };
        ((6 + shift) as u16, (26 + shift) as u16)
    };
    // In a close finish the team ahead can drain the clock. A trailing
    // team needs time for another stop or a second shot.
    let (lo, hi) = if !offense.legacy && clock <= 60 && closing_period {
        match i32::from(offense.points()) - i32::from(defense.points()) {
            1..=12 => (u16::from(shot_clock) - 5, u16::from(shot_clock)),
            -12..=-1 => (2, 11),
            _ => (lo, hi),
        }
    } else {
        (lo, hi)
    };
    let maximum = hi.min(u16::from(shot_clock)).min(clock);
    if lo >= maximum {
        maximum
    } else {
        rng.random_range(lo..=maximum)
    }
}

fn tired(team: &TeamRuntime, p: &GamePlayerInput) -> i32 {
    i32::from(team.fatigue.level(&p.id).saturating_sub(45))
}

pub(super) fn usage(team: &TeamRuntime, p: &GamePlayerInput) -> u32 {
    let a = &p.attributes;
    let t = &p.tendencies;
    if team.legacy {
        return u32::from(t.usage.value()) + u32::from(a.ball_handling.value()) + 1;
    }
    let fit = match team.input.strategy.offense {
        OffensiveSystem::PostFocused => t.post_up_frequency.value(),
        OffensiveSystem::PickAndRollHeavy => t.pick_and_roll_handler.value(),
        OffensiveSystem::IsolationHeavy => t.isolation_frequency.value(),
        OffensiveSystem::FiveOut | OffensiveSystem::FourOutOneIn => t.catch_and_shoot.value(),
        OffensiveSystem::DriveAndKick => t.drive_frequency.value(),
        OffensiveSystem::TransitionHeavy => t.transition_aggression.value(),
        OffensiveSystem::PrincetonStyle | OffensiveSystem::Motion => t.off_ball_movement.value(),
        OffensiveSystem::Balanced => 50,
    };
    let creation = i32::from(a.ball_handling.value())
        + i32::from(a.finishing.value().max(a.three_point.value()));
    let touches =
        2 * i32::from(t.usage.value()) + i32::from(fit) - 50 + creation - 140 - tired(team, p) / 2;
    (touches.clamp(35, 200) as u32).pow(2)
}

pub(super) fn assignment(team: &TeamRuntime, actor: &GamePlayerInput, p: &GamePlayerInput) -> u32 {
    let pressure = u32::from(p.tendencies.on_ball_pressure.value())
        + u32::from(p.attributes.perimeter_defense.value())
        + 1;
    if team.legacy {
        return pressure;
    }
    if team.stats[&p.id].personal_fouls >= 5 {
        return 0;
    }
    let slot = |pos| {
        Position::ALL
            .iter()
            .position(|x| *x == pos)
            .expect("position")
    };
    let distance = slot(actor.positions.primary).abs_diff(slot(p.positions.primary));
    let fit = if team.input.strategy.defense == DefensiveSystem::SwitchHeavyMan {
        3
    } else if p.positions.can_play(actor.positions.primary) {
        18
    } else if distance == 1 {
        5
    } else {
        1
    };
    fit * (pressure + 100)
}

fn support(team: &TeamRuntime, except: &PlayerId, skill: impl Fn(&GamePlayerInput) -> i32) -> i32 {
    team.lineup
        .iter()
        // The five is reviewed at possession boundaries. Once a fifth foul
        // occurs, the defender cannot contribute again on a retained ball.
        .filter(|id| *id != except && team.stats[*id].personal_fouls < 5)
        .map(|id| {
            let p = team.player(id);
            skill(p) - tired(team, p) / 8
        })
        .sum::<i32>()
        / 4
}

pub(super) fn assist(team: &TeamRuntime, shooter: &GamePlayerInput) -> i32 {
    let creation = support(team, &shooter.id, |p| {
        i32::from(p.attributes.passing.value())
            + i32::from(p.tendencies.pass_versus_shoot.value()) / 2
    });
    let system = match team.input.strategy.offense {
        OffensiveSystem::PrincetonStyle | OffensiveSystem::Motion => 650,
        OffensiveSystem::IsolationHeavy => -1400,
        _ => 0,
    };
    (5200 + (creation - 97) * 48 + system).clamp(2400, 8500)
}

pub(super) fn offensive_rebound(
    offense: &TeamRuntime,
    defense: &TeamRuntime,
    free_throw: bool,
) -> i32 {
    let glass = |team: &TeamRuntime, attacking: bool| {
        team.lineup
            .iter()
            .filter(|id| team.stats[*id].personal_fouls < 5)
            .map(|id| {
                let p = team.player(id);
                let (skill, effort) = if attacking {
                    (
                        p.attributes.offensive_rebounding,
                        p.tendencies.offensive_rebound_aggression,
                    )
                } else {
                    (
                        p.attributes.defensive_rebounding,
                        p.tendencies.rebounding_commitment,
                    )
                };
                3 * i32::from(skill.value())
                    + i32::from(p.attributes.strength.value())
                    + i32::from(effort.value())
                    - tired(team, p)
            })
            .sum::<i32>()
            / 25
    };
    let base = if free_throw { 1450 } else { 3250 };
    (base + 60 * (glass(offense, true) - glass(defense, false))).clamp(650, 5100)
}

pub(super) struct Edge {
    pub advantage: i32,
    pub turnovers: i32,
    pub fouls: i32,
    rim: i32,
    jumper: i32,
    three: i32,
}

impl Edge {
    pub fn new(
        offense: &TeamRuntime,
        defense: &TeamRuntime,
        actor: &GamePlayerInput,
        marker: &GamePlayerInput,
        action: OffensiveAction,
    ) -> Self {
        let a = &actor.attributes;
        let d = &marker.attributes;
        let passing = support(offense, &actor.id, |p| {
            i32::from(p.attributes.passing.value())
        });
        let spacing = support(offense, &actor.id, |p| {
            i32::from(p.attributes.three_point.value())
                + (i32::from(p.tendencies.three_point_frequency.value()) - 45) / 4
        });
        let help = support(defense, &marker.id, |p| {
            i32::from(p.attributes.interior_defense.value())
        });
        let switches = support(defense, &marker.id, |p| {
            i32::from(p.attributes.perimeter_defense.value())
        });
        let screening = support(offense, &actor.id, |p| {
            i32::from(p.attributes.strength.value())
        });
        let system_fit = match offense.input.strategy.offense {
            OffensiveSystem::FiveOut | OffensiveSystem::DriveAndKick => spacing - switches,
            OffensiveSystem::FourOutOneIn => (spacing + screening - switches - help) / 2,
            OffensiveSystem::PostFocused => {
                (i32::from(a.strength.value()) + spacing - i32::from(d.strength.value()) - help) / 2
            }
            OffensiveSystem::Motion | OffensiveSystem::PrincetonStyle => passing - switches,
            OffensiveSystem::PickAndRollHeavy => screening - help,
            OffensiveSystem::TransitionHeavy => {
                i32::from(a.speed.value()) - i32::from(d.speed.value())
            }
            OffensiveSystem::IsolationHeavy => {
                i32::from(a.ball_handling.value()) - i32::from(d.perimeter_defense.value())
            }
            OffensiveSystem::Balanced => 0,
        };
        let coverage = defense.input.strategy.defense;
        let pressure = i32::from(defense.input.strategy.defensive_pressure.value()) - 50
            + match coverage {
                DefensiveSystem::FullCourtPressure => 35,
                DefensiveSystem::AggressiveHedge | DefensiveSystem::OneThreeOneZone => 15,
                _ => 0,
            };
        let (paint, arc) = match coverage {
            DefensiveSystem::DropCoverage
            | DefensiveSystem::PackLine
            | DefensiveSystem::TwoThreeZone => (-300, 215),
            DefensiveSystem::ThreeTwoZone | DefensiveSystem::OneThreeOneZone => (225, -235),
            DefensiveSystem::SwitchHeavyMan
                if matches!(
                    action,
                    OffensiveAction::HighPickAndRoll | OffensiveAction::SidePickAndRoll
                ) =>
            {
                (-160, -160)
            }
            DefensiveSystem::MatchupZone
                if matches!(
                    action,
                    OffensiveAction::Cut | OffensiveAction::OffScreenShot
                ) =>
            {
                (-170, -170)
            }
            _ => (0, 0),
        };
        let handle = (i32::from(a.ball_handling.value())
            + i32::from(a.basketball_iq.value())
            + i32::from(a.passing.value()))
            / 3;
        let contain = (i32::from(d.perimeter_defense.value()) + i32::from(d.speed.value())) / 2;
        let legs = tired(offense, actor);
        let reach = tired(defense, marker);
        let advantage = ((handle - contain) / 2
            + (passing - switches) / 3
            + system_fit / 2
            + (reach - legs) / 6)
            .clamp(-50, 50);
        let location = if offense.is_home { 95 } else { -95 };
        // Defenders protecting their fifth foul give up a cleaner look.
        let careful = defense.stats[&marker.id].personal_fouls == 4;
        let quality = if careful { 320 } else { 0 }
            + location
            + advantage * 14
            + (reach - legs) * 4
            + (passing - switches) * 9;
        let turnovers =
            1440 + (contain - handle) * 16 + (switches - passing) * 12 + pressure * 8 + legs * 5
                - reach * 3
                - advantage * 6;
        let fouls = 2240
            + (i32::from(marker.tendencies.foul_aggression.value()) - 45) * 12
            + pressure * 7
            + reach * 4;
        Self {
            advantage,
            turnovers: turnovers.clamp(450, 3300),
            fouls: if careful
                && defense
                    .stats
                    .values()
                    .filter(|s| s.personal_fouls < 5)
                    .count()
                    <= 5
            {
                // The engine requires five players. The last eligible five
                // concede the contest instead of disqualifying a sixth man.
                0
            } else if careful {
                fouls.clamp(1050, 3600) / 2
            } else {
                fouls.clamp(1050, 3600)
            },
            rim: 5450
                + quality
                + paint
                + (spacing - help) * 20
                + (i32::from(a.finishing.value()) - i32::from(d.interior_defense.value())) * 32
                + pressure * 3,
            jumper: 3700
                + quality
                + (i32::from(a.midrange.value()) - i32::from(d.perimeter_defense.value())) * 29,
            three: 3300
                + quality
                + arc
                + (i32::from(a.three_point.value()) - i32::from(d.perimeter_defense.value())) * 26
                - pressure * 2,
        }
    }

    pub fn shot(&self, zone: ShotZone) -> i32 {
        match zone {
            ShotZone::Rim => self.rim.clamp(2500, 8500),
            ShotZone::Midrange => self.jumper.clamp(1500, 6600),
            ShotZone::ThreePoint => self.three.clamp(1200, 5700),
        }
    }
}

pub(super) fn turnover_type(
    rng: &mut ChaCha8Rng,
    defender: &GamePlayerInput,
    action: OffensiveAction,
    shot_clock: u8,
    pressure: i32,
) -> TurnoverType {
    if shot_clock == 0 {
        return TurnoverType::ShotClockViolation;
    }
    // Roughly 9.8 steals per 17.5 turnovers in the reference sample.
    let steal = 5600
        + (pressure - 50) * 12
        + (i32::from(defender.tendencies.steal_attempts.value()) - 40) * 20;
    let draw = rng.random_range(0..10_000);
    if draw < steal {
        return TurnoverType::Steal;
    }
    match (draw - steal) * 100 / (10_000 - steal) {
        0..=24 => TurnoverType::Travel,
        25..=39 => TurnoverType::Miscommunication,
        _ if matches!(
            action,
            OffensiveAction::DriveAndKick
                | OffensiveAction::Motion
                | OffensiveAction::PrincetonAction
                | OffensiveAction::Handoff
                | OffensiveAction::HighPickAndRoll
                | OffensiveAction::SidePickAndRoll
        ) =>
        {
            TurnoverType::BadPass
        }
        _ => TurnoverType::LostHandle,
    }
}
