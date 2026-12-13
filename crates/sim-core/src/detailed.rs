mod matchup;
mod rotation;
use crate::workload::Workload;
use sim_models::LEGACY_GAME_ENGINE_VERSION;

use std::collections::{BTreeMap, BTreeSet};

use rand::{Rng, SeedableRng};
use rand_chacha::ChaCha8Rng;
use sim_models::{
    DETAILED_GAME_SCHEMA_VERSION, DefensiveSystem, DetailedGameInput, DetailedGameModelError,
    DetailedGameResult, DetailedTeamBoxScore, GAME_ENGINE_VERSION, GameCheckpoint, GameCommand,
    GameCommandKind, GameEvent, GameEventKind, GamePlayerInput, GameTeamInput,
    LIVE_GAME_SCHEMA_VERSION, OffensiveAction, OffensiveSystem, PacePreference, PlayerGameBoxScore,
    PlayerId, ProgramId, ScheduledGameCommand, ShotZone, TurnoverType,
};
use thiserror::Error;

const MAX_OVERTIME_PERIODS: u8 = 12;

#[derive(Debug, Error)]
pub enum DetailedSimulationError {
    #[error(transparent)]
    InvalidInput(#[from] DetailedGameModelError),
    #[error(transparent)]
    Serialization(#[from] serde_json::Error),
    #[error("detailed game remained tied after the overtime safety limit")]
    OvertimeLimit,
    #[error("authoritative event reconciliation failed: {0}")]
    Reconciliation(String),
    #[error("scheduled game command is invalid: {0}")]
    InvalidCommand(String),
}

#[derive(Clone)]
struct TeamRuntime {
    input: GameTeamInput,
    is_home: bool,
    lineup: [PlayerId; 5],
    rotation: Option<rotation::Rotation>,
    fatigue: Workload,
    legacy: bool,
    stats: BTreeMap<PlayerId, PlayerGameBoxScore>,
    possessions: u16,
    team_fouls: Vec<u16>,
    bonus_start: usize,
}

impl TeamRuntime {
    fn new(input: &GameTeamInput, is_home: bool) -> Self {
        Self {
            input: input.clone(),
            is_home,
            lineup: input.starters.clone(),
            rotation: None,
            fatigue: Workload::new(input),
            legacy: false,
            stats: input
                .players
                .iter()
                .map(|player| {
                    (
                        player.id.clone(),
                        PlayerGameBoxScore {
                            player_id: player.id.clone(),
                            minutes_seconds: 0,
                            points: 0,
                            field_goals_made: 0,
                            field_goals_attempted: 0,
                            three_pointers_made: 0,
                            three_pointers_attempted: 0,
                            free_throws_made: 0,
                            free_throws_attempted: 0,
                            offensive_rebounds: 0,
                            defensive_rebounds: 0,
                            assists: 0,
                            turnovers: 0,
                            personal_fouls: 0,
                            final_fatigue: player.initial_fatigue.value(),
                        },
                    )
                })
                .collect(),
            possessions: 0,
            team_fouls: Vec::new(),
            bonus_start: 0,
        }
    }

    fn player(&self, player_id: &PlayerId) -> &GamePlayerInput {
        self.input
            .players
            .iter()
            .find(|player| &player.id == player_id)
            .expect("validated runtime player")
    }

    fn points(&self) -> u16 {
        self.stats.values().map(|player| player.points).sum()
    }

    fn accrue_time_and_fatigue(&mut self, seconds: u16) {
        for id in &self.lineup {
            self.stats
                .get_mut(id)
                .expect("active player")
                .minutes_seconds += u32::from(seconds);
        }
        self.fatigue.accrue(
            &self.input,
            &self.lineup,
            &self.input.strategy,
            seconds,
            self.legacy,
        );
    }

    fn begin_period(&mut self, overtime: bool) {
        if !self.legacy && !self.team_fouls.is_empty() {
            self.fatigue.recover(overtime);
        }
        // Keep period box scores separate, but carry the second-half
        // bonus through every overtime in the college ruleset.
        if !overtime || self.legacy {
            self.bonus_start = self.team_fouls.len();
        }
        self.team_fouls.push(0);
    }

    fn finish(mut self) -> DetailedTeamBoxScore {
        let points = self.points();
        for (id, stats) in &mut self.stats {
            stats.final_fatigue = self.fatigue.level(id);
        }
        DetailedTeamBoxScore {
            program_id: self.input.program_id,
            points,
            possessions: self.possessions,
            team_fouls: self.team_fouls,
            players: self.stats.into_values().collect(),
        }
    }
}

pub fn simulate_detailed_game(
    input: &DetailedGameInput,
) -> Result<DetailedGameResult, DetailedSimulationError> {
    simulate_detailed_game_with_commands(input, &[])
}

pub fn simulate_detailed_game_with_commands(
    input: &DetailedGameInput,
    commands: &[ScheduledGameCommand],
) -> Result<DetailedGameResult, DetailedSimulationError> {
    simulate_version(input, commands, false)
}

// Live saves made before the upgrade retain their seed, rules and checkpoints.
pub(crate) fn simulate_version(
    input: &DetailedGameInput,
    commands: &[ScheduledGameCommand],
    legacy: bool,
) -> Result<DetailedGameResult, DetailedSimulationError> {
    let version = if legacy {
        LEGACY_GAME_ENGINE_VERSION
    } else {
        GAME_ENGINE_VERSION
    };
    input.validate()?;
    validate_command_schedule(input, commands)?;
    let mut rng = ChaCha8Rng::from_seed(detailed_game_seed(input, version));
    let mut home = TeamRuntime::new(&input.home, true);
    let mut away = TeamRuntime::new(&input.away, false);
    home.legacy = legacy;
    away.legacy = legacy;
    home.rotation = rotation::Rotation::new(&input.home);
    away.rotation = rotation::Rotation::new(&input.away);
    let mut events = Vec::new();
    let mut period = 0_u8;
    let mut overtime_periods = 0_u8;
    let mut consumed_commands = BTreeSet::new();

    loop {
        period += 1;
        let overtime = period > input.regulation_periods;
        let period_seconds = if overtime {
            input.overtime_seconds
        } else {
            input.period_seconds
        };
        push_event(
            &mut events,
            period,
            period_seconds,
            input.shot_clock_seconds,
            GameEventKind::PeriodStarted { overtime },
        );
        home.begin_period(overtime);
        away.begin_period(overtime);
        let mut clock = period_seconds;
        let mut home_has_ball = period.is_multiple_of(2);
        while clock > 0 {
            let possession_id = home.possessions + away.possessions + 1;
            let (offense, defense) = if home_has_ball {
                (&mut home, &mut away)
            } else {
                (&mut away, &mut home)
            };
            offense.possessions += 1;
            let start = events.len();
            push_event(
                &mut events,
                period,
                clock,
                input.shot_clock_seconds,
                GameEventKind::PossessionStarted {
                    offense_id: offense.input.program_id.clone(),
                    defense_id: defense.input.program_id.clone(),
                    offense_lineup: offense.lineup.clone(),
                    defense_lineup: defense.lineup.clone(),
                    duration_seconds: 0,
                },
            );
            let mut action_clock = clock;
            let mut shot_clock = input.shot_clock_seconds;
            loop {
                let elapsed = matchup::elapsed(
                    &mut rng,
                    offense,
                    defense,
                    action_clock,
                    shot_clock,
                    action_clock != clock,
                    period >= input.regulation_periods,
                );
                action_clock -= elapsed;
                shot_clock -= elapsed as u8;
                if legacy {
                    offense.accrue_time_and_fatigue(elapsed);
                    defense.accrue_time_and_fatigue(elapsed);
                }
                resolve_action(
                    &mut rng,
                    offense,
                    defense,
                    possession_id,
                    period,
                    action_clock,
                    shot_clock,
                    &mut events,
                );
                if legacy || action_clock == 0 {
                    break;
                }
                match events.last().map(|e| &e.kind) {
                    Some(GameEventKind::Rebound {
                        offensive: true, ..
                    }) => shot_clock = 20,
                    Some(GameEventKind::Foul {
                        shooting: false, ..
                    }) => shot_clock = shot_clock.max(20),
                    _ => break,
                }
            }
            // A retained ball is another action inside the same possession.
            // One stint, one checkpoint and one possession for lineup efficiency.
            let duration = clock - action_clock;
            if let GameEventKind::PossessionStarted {
                duration_seconds, ..
            } = &mut events[start].kind
            {
                *duration_seconds = duration;
            }
            if !legacy {
                offense.accrue_time_and_fatigue(duration);
                defense.accrue_time_and_fatigue(duration);
            }
            rotation::substitute(
                offense,
                defense,
                duration,
                period,
                action_clock,
                &mut events,
            )?;
            rotation::substitute(
                defense,
                offense,
                duration,
                period,
                action_clock,
                &mut events,
            )?;
            apply_scheduled_commands(
                commands,
                GameCheckpoint::AfterPossession { possession_id },
                offense,
                defense,
                period,
                action_clock,
                &mut consumed_commands,
                &mut events,
            )?;
            clock = action_clock;
            home_has_ball = !home_has_ball;
        }
        push_event(&mut events, period, 0, 0, GameEventKind::PeriodEnded);
        if period >= input.regulation_periods && home.points() != away.points() {
            break;
        }
        apply_scheduled_commands(
            commands,
            GameCheckpoint::PeriodBreak {
                completed_period: period,
            },
            &mut home,
            &mut away,
            period,
            0,
            &mut consumed_commands,
            &mut events,
        )?;
        if period >= input.regulation_periods {
            overtime_periods += 1;
            if overtime_periods >= MAX_OVERTIME_PERIODS {
                return Err(DetailedSimulationError::OvertimeLimit);
            }
        }
    }
    if consumed_commands.len() != commands.len() {
        return Err(DetailedSimulationError::InvalidCommand(
            "a command checkpoint was never reached".to_owned(),
        ));
    }
    let home_score = home.points();
    let away_score = away.points();
    push_event(
        &mut events,
        period,
        0,
        0,
        GameEventKind::GameEnded {
            home_score,
            away_score,
        },
    );
    let mut result = DetailedGameResult {
        schema_version: DETAILED_GAME_SCHEMA_VERSION,
        engine_version: version.to_owned(),
        game_id: input.game_id.clone(),
        overtime_periods,
        events,
        home: home.finish(),
        away: away.finish(),
        authoritative_digest: String::new(),
    };
    result.authoritative_digest = detailed_game_digest(&result)?;
    reconcile_detailed_game(input, &result)?;
    Ok(result)
}

#[allow(clippy::too_many_arguments)]
fn resolve_action(
    rng: &mut ChaCha8Rng,
    offense: &mut TeamRuntime,
    defense: &mut TeamRuntime,
    possession_id: u16,
    period: u8,
    clock: u16,
    shot_clock: u8,
    events: &mut Vec<GameEvent>,
) {
    let handler_id = select_player(offense, rng, |p| matchup::usage(offense, p));
    let handler = offense.player(&handler_id).clone();
    let fatigue = i32::from(offense.fatigue.level(&handler_id));
    let pressure = i32::from(defense.input.strategy.defensive_pressure.value());
    let defender_id = select_player(defense, rng, |p| matchup::assignment(defense, &handler, p));
    let defender = defense.player(&defender_id).clone();
    let action = select_action(rng, &handler, &offense.input.strategy, clock, shot_clock);
    let edge = matchup::Edge::new(offense, defense, &handler, &defender, action);
    let advantage = if offense.legacy {
        legacy_advantage(&handler, &defender, action, offense, defense, fatigue)
    } else {
        edge.advantage
    };
    push_event(
        events,
        period,
        clock,
        shot_clock,
        GameEventKind::ActionSelected {
            possession_id,
            team_id: offense.input.program_id.clone(),
            primary_actor_id: handler_id.clone(),
            primary_defender_id: defender_id.clone(),
            action,
            advantage: advantage as i16,
        },
    );
    let turnover_basis_points = if !offense.legacy {
        edge.turnovers
    } else {
        (1_900
            - i32::from(handler.attributes.ball_handling.value()) * 8
            - i32::from(handler.attributes.passing.value()) * 4
            + pressure * 5
            + fatigue * 5
            - advantage * 7)
            .clamp(450, 2_500)
    };
    if roll(rng, turnover_basis_points) {
        offense
            .stats
            .get_mut(&handler_id)
            .expect("handler stat")
            .turnovers += 1;
        push_event(
            events,
            period,
            clock,
            shot_clock,
            GameEventKind::Turnover {
                possession_id,
                team_id: offense.input.program_id.clone(),
                player_id: handler_id,
                turnover_type: if offense.legacy {
                    legacy_turnover_type(rng, action, &handler)
                } else {
                    matchup::turnover_type(rng, &defender, action, shot_clock, pressure)
                },
            },
        );
        return;
    }

    let foul_basis_points = if !offense.legacy {
        edge.fouls
    } else {
        (550 + i32::from(defender.tendencies.foul_aggression.value()) * 7 + pressure * 3)
            .clamp(500, 1_800)
    };
    let zone = select_shot_zone(
        rng,
        &handler,
        &offense.input.strategy,
        action,
        offense.legacy,
    );
    let probability = if offense.legacy {
        legacy_shot_probability(
            &handler, &defender, zone, fatigue, advantage, offense, defense,
        )
    } else {
        edge.shot(zone)
    };
    if roll(rng, foul_basis_points) {
        let shooting = roll(
            rng,
            if offense.legacy {
                6_500
            } else {
                match zone {
                    ShotZone::Rim => 7_800,
                    ShotZone::Midrange => 5_000,
                    ShotZone::ThreePoint => 2_200,
                }
            },
        );
        defense
            .stats
            .get_mut(&defender_id)
            .expect("defender stat")
            .personal_fouls += 1;
        defense.team_fouls[usize::from(period - 1)] += 1;
        push_event(
            events,
            period,
            clock,
            shot_clock,
            GameEventKind::Foul {
                team_id: defense.input.program_id.clone(),
                player_id: defender_id.clone(),
                fouled_player_id: handler_id.clone(),
                shooting,
            },
        );
        if shooting {
            let probability = if offense.legacy {
                probability
            } else {
                probability / 2
            };
            let made = roll(rng, probability);
            let final_free_throw_made = if made {
                let assister_id = select_assister(rng, offense, &handler_id);
                record_shot(
                    offense,
                    &handler_id,
                    assister_id,
                    &defender_id,
                    possession_id,
                    action,
                    advantage,
                    probability,
                    zone,
                    true,
                    rng,
                    period,
                    clock,
                    shot_clock,
                    events,
                );
                shoot_free_throws(rng, offense, &handler, 1, period, clock, shot_clock, events)
            } else {
                let attempts = if zone == ShotZone::ThreePoint { 3 } else { 2 };
                shoot_free_throws(
                    rng, offense, &handler, attempts, period, clock, shot_clock, events,
                )
            };
            if !final_free_throw_made {
                record_rebound(rng, offense, defense, period, clock, shot_clock, events);
            }
        } else {
            let team_fouls: u16 = defense.team_fouls[defense.bonus_start..].iter().sum();
            let final_free_throw_made = match team_fouls {
                7..=9 => Some(shoot_one_and_one(
                    rng, offense, &handler, period, clock, shot_clock, events,
                )),
                10.. => Some(shoot_free_throws(
                    rng, offense, &handler, 2, period, clock, shot_clock, events,
                )),
                _ => None,
            };
            if final_free_throw_made == Some(false) {
                record_rebound(rng, offense, defense, period, clock, shot_clock, events);
            }
        }
        return;
    }

    let made = roll(rng, probability);
    let assister_id = made
        .then(|| select_assister(rng, offense, &handler_id))
        .flatten();
    record_shot(
        offense,
        &handler_id,
        assister_id,
        &defender_id,
        possession_id,
        action,
        advantage,
        probability,
        zone,
        made,
        rng,
        period,
        clock,
        shot_clock,
        events,
    );
    if !made {
        record_rebound(rng, offense, defense, period, clock, shot_clock, events);
    }
}

#[allow(clippy::too_many_arguments)]
fn record_shot(
    offense: &mut TeamRuntime,
    shooter_id: &PlayerId,
    assister_id: Option<PlayerId>,
    defender_id: &PlayerId,
    possession_id: u16,
    action: OffensiveAction,
    advantage: i32,
    probability_basis_points: i32,
    zone: ShotZone,
    made: bool,
    rng: &mut ChaCha8Rng,
    period: u8,
    clock: u16,
    shot_clock: u8,
    events: &mut Vec<GameEvent>,
) {
    let points = if zone == ShotZone::ThreePoint { 3 } else { 2 };
    let stats = offense.stats.get_mut(shooter_id).expect("shooter stat");
    stats.field_goals_attempted += 1;
    if zone == ShotZone::ThreePoint {
        stats.three_pointers_attempted += 1;
    }
    if made {
        stats.field_goals_made += 1;
        stats.points += u16::from(points);
        if zone == ShotZone::ThreePoint {
            stats.three_pointers_made += 1;
        }
        if let Some(assister_id) = &assister_id {
            offense
                .stats
                .get_mut(assister_id)
                .expect("assister stat")
                .assists += 1;
        }
    }
    let (x_tenths, y_tenths) = shot_coordinate(rng, zone);
    push_event(
        events,
        period,
        clock,
        shot_clock,
        GameEventKind::Shot {
            possession_id,
            team_id: offense.input.program_id.clone(),
            player_id: shooter_id.clone(),
            assister_id,
            primary_defender_id: defender_id.clone(),
            action,
            zone,
            x_tenths,
            y_tenths,
            contest: (50 - advantage / 2).clamp(0, 100) as u8,
            expected_points_milli: ((probability_basis_points
                * if zone == ShotZone::ThreePoint { 3 } else { 2 })
                / 10)
                .clamp(0, 3_000) as u16,
            made,
            points,
        },
    );
}

#[allow(clippy::too_many_arguments)]
fn shoot_free_throws(
    rng: &mut ChaCha8Rng,
    offense: &mut TeamRuntime,
    shooter: &GamePlayerInput,
    attempts: u8,
    period: u8,
    clock: u16,
    shot_clock: u8,
    events: &mut Vec<GameEvent>,
) -> bool {
    let mut final_attempt_made = false;
    for attempt in 1..=attempts {
        final_attempt_made = shoot_free_throw(
            rng, offense, shooter, attempt, attempts, period, clock, shot_clock, events,
        );
    }
    final_attempt_made
}

#[allow(clippy::too_many_arguments)]
fn shoot_one_and_one(
    rng: &mut ChaCha8Rng,
    offense: &mut TeamRuntime,
    shooter: &GamePlayerInput,
    period: u8,
    clock: u16,
    shot_clock: u8,
    events: &mut Vec<GameEvent>,
) -> bool {
    let front_end_made = shoot_free_throw(
        rng, offense, shooter, 1, 2, period, clock, shot_clock, events,
    );
    if !front_end_made {
        return false;
    }
    shoot_free_throw(
        rng, offense, shooter, 2, 2, period, clock, shot_clock, events,
    )
}

#[allow(clippy::too_many_arguments)]
fn shoot_free_throw(
    rng: &mut ChaCha8Rng,
    offense: &mut TeamRuntime,
    shooter: &GamePlayerInput,
    attempt: u8,
    attempts: u8,
    period: u8,
    clock: u16,
    shot_clock: u8,
    events: &mut Vec<GameEvent>,
) -> bool {
    let rating = i32::from(shooter.attributes.free_throw.value());
    let probability = if offense.legacy {
        (rating * 100).clamp(4_500, 9_700)
    } else {
        (7200 + (rating - 74) * 66
            - i32::from(offense.fatigue.level(&shooter.id).saturating_sub(60)) * 7)
            .clamp(3800, 9600)
    };
    let made = roll(rng, probability);
    let stats = offense.stats.get_mut(&shooter.id).expect("free throw stat");
    stats.free_throws_attempted += 1;
    if made {
        stats.free_throws_made += 1;
        stats.points += 1;
    }
    push_event(
        events,
        period,
        clock,
        shot_clock,
        GameEventKind::FreeThrow {
            team_id: offense.input.program_id.clone(),
            player_id: shooter.id.clone(),
            attempt,
            attempts,
            made,
        },
    );
    made
}

fn record_rebound(
    rng: &mut ChaCha8Rng,
    offense: &mut TeamRuntime,
    defense: &mut TeamRuntime,
    period: u8,
    clock: u16,
    shot_clock: u8,
    events: &mut Vec<GameEvent>,
) {
    let offensive = roll(
        rng,
        if offense.legacy {
            2_650
        } else {
            matchup::offensive_rebound(
                offense,
                defense,
                matches!(
                    events.last().map(|e| &e.kind),
                    Some(GameEventKind::FreeThrow { .. })
                ),
            )
        },
    );
    let team = if offensive { offense } else { defense };
    let rebounder_id = select_player(team, rng, |player| {
        if !team.legacy && team.stats[&player.id].personal_fouls >= 5 {
            return 0;
        }
        u32::from(if offensive {
            player.attributes.offensive_rebounding.value()
        } else {
            player.attributes.defensive_rebounding.value()
        }) + u32::from(player.tendencies.rebounding_commitment.value())
            + 1
    });
    let stats = team.stats.get_mut(&rebounder_id).expect("rebounder stat");
    if offensive {
        stats.offensive_rebounds += 1;
    } else {
        stats.defensive_rebounds += 1;
    }
    push_event(
        events,
        period,
        clock,
        shot_clock,
        GameEventKind::Rebound {
            team_id: team.input.program_id.clone(),
            player_id: rebounder_id,
            offensive,
        },
    );
}

fn legacy_substitutions(
    team: &mut TeamRuntime,
    period: u8,
    clock: u16,
    events: &mut Vec<GameEvent>,
) {
    loop {
        let disqualified = |id: &&PlayerId| team.stats[*id].personal_fouls >= 5;
        let outgoing = if team.legacy {
            team.lineup
                .iter()
                .find(|id| team.fatigue.level(id) >= 78 || disqualified(id))
        } else {
            team.lineup
                .iter()
                .find(disqualified)
                .or_else(|| team.lineup.iter().find(|id| team.fatigue.level(id) >= 78))
        };
        let Some(outgoing) = outgoing.cloned() else {
            break;
        };
        let incoming = team
            .input
            .players
            .iter()
            .filter(|player| {
                !team.lineup.contains(&player.id)
                    && team
                        .stats
                        .get(&player.id)
                        .is_some_and(|stats| stats.personal_fouls < 5)
            })
            .min_by(|left, right| {
                team.fatigue
                    .level(&left.id)
                    .cmp(&team.fatigue.level(&right.id))
                    .then_with(|| right.attributes.stamina.cmp(&left.attributes.stamina))
                    .then_with(|| left.id.cmp(&right.id))
            })
            .map(|player| player.id.clone());
        let Some(incoming) = incoming else {
            break;
        };
        let outgoing_fouled_out = team
            .stats
            .get(&outgoing)
            .is_some_and(|stats| stats.personal_fouls >= 5);
        if !outgoing_fouled_out && team.fatigue.level(&incoming) >= team.fatigue.level(&outgoing) {
            break;
        }
        let slot = team
            .lineup
            .iter()
            .position(|player_id| player_id == &outgoing)
            .expect("outgoing lineup slot");
        team.lineup[slot] = incoming.clone();
        push_event(
            events,
            period,
            clock,
            0,
            GameEventKind::Substitution {
                team_id: team.input.program_id.clone(),
                player_out_id: outgoing,
                player_in_id: incoming,
            },
        );
    }
}

fn validate_command_schedule(
    input: &DetailedGameInput,
    commands: &[ScheduledGameCommand],
) -> Result<(), DetailedSimulationError> {
    for (index, scheduled) in commands.iter().enumerate() {
        if scheduled.schema_version != LIVE_GAME_SCHEMA_VERSION
            || usize::from(scheduled.sequence) != index
            || !matches!(
                scheduled.command.team_id,
                ref team_id
                    if team_id == &input.home.program_id || team_id == &input.away.program_id
            )
            || matches!(
                scheduled.checkpoint,
                GameCheckpoint::AfterPossession { possession_id: 0 }
                    | GameCheckpoint::PeriodBreak {
                        completed_period: 0
                    }
            )
        {
            return Err(DetailedSimulationError::InvalidCommand(
                "schema, sequence, team, or checkpoint is invalid".to_owned(),
            ));
        }
        if let GameCommandKind::Substitute {
            player_out_id,
            player_in_id,
        } = &scheduled.command.kind
        {
            let team = if scheduled.command.team_id == input.home.program_id {
                &input.home
            } else {
                &input.away
            };
            let roster = team
                .players
                .iter()
                .map(|player| &player.id)
                .collect::<BTreeSet<_>>();
            if player_out_id == player_in_id
                || !roster.contains(player_out_id)
                || !roster.contains(player_in_id)
            {
                return Err(DetailedSimulationError::InvalidCommand(
                    "substitution players are invalid for the selected team".to_owned(),
                ));
            }
        }
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn apply_scheduled_commands(
    commands: &[ScheduledGameCommand],
    checkpoint: GameCheckpoint,
    first: &mut TeamRuntime,
    second: &mut TeamRuntime,
    period: u8,
    clock: u16,
    consumed: &mut BTreeSet<u16>,
    events: &mut Vec<GameEvent>,
) -> Result<(), DetailedSimulationError> {
    for scheduled in commands
        .iter()
        .filter(|scheduled| scheduled.checkpoint == checkpoint)
    {
        if !consumed.insert(scheduled.sequence) {
            return Err(DetailedSimulationError::InvalidCommand(
                "command was applied more than once".to_owned(),
            ));
        }
        apply_game_command(first, second, &scheduled.command)?;
        push_event(
            events,
            period,
            clock,
            0,
            GameEventKind::CommandApplied {
                command_sequence: scheduled.sequence,
                checkpoint,
                command: scheduled.command.clone(),
            },
        );
    }
    Ok(())
}

fn apply_game_command(
    first: &mut TeamRuntime,
    second: &mut TeamRuntime,
    command: &GameCommand,
) -> Result<(), DetailedSimulationError> {
    let team = team_mut(first, second, &command.team_id).map_err(|_| {
        DetailedSimulationError::InvalidCommand("command references an unknown team".to_owned())
    })?;
    match &command.kind {
        GameCommandKind::Substitute {
            player_out_id,
            player_in_id,
        } => {
            let slot = team
                .lineup
                .iter()
                .position(|player_id| player_id == player_out_id)
                .ok_or_else(|| {
                    DetailedSimulationError::InvalidCommand(
                        "manual substitution removes a non-active player".to_owned(),
                    )
                })?;
            if team.lineup.contains(player_in_id)
                || !team.stats.contains_key(player_in_id)
                || team
                    .stats
                    .get(player_in_id)
                    .is_some_and(|stats| stats.personal_fouls >= 5)
            {
                return Err(DetailedSimulationError::InvalidCommand(
                    "manual substitution adds an ineligible player".to_owned(),
                ));
            }
            team.lineup[slot] = player_in_id.clone();
            if let Some(rotation) = &mut team.rotation {
                rotation.protect_manual_change();
            }
        }
        GameCommandKind::SetTempo { pace } => team.input.strategy.pace = *pace,
        GameCommandKind::SetOffensiveSystem { offense } => {
            team.input.strategy.offense = *offense;
        }
        GameCommandKind::SetOffensiveFocus {
            three_point_emphasis,
            rim_pressure,
        } => {
            team.input.strategy.three_point_emphasis = *three_point_emphasis;
            team.input.strategy.rim_pressure = *rim_pressure;
        }
        GameCommandKind::SetDefensiveCoverage { defense } => {
            team.input.strategy.defense = *defense;
        }
        GameCommandKind::SetDefensivePressure { pressure } => {
            team.input.strategy.defensive_pressure = *pressure;
        }
    }
    Ok(())
}

fn select_player(
    team: &TeamRuntime,
    rng: &mut ChaCha8Rng,
    weight: impl Fn(&GamePlayerInput) -> u32,
) -> PlayerId {
    let weights = team
        .lineup
        .iter()
        .map(|player_id| weight(team.player(player_id)))
        .collect::<Vec<_>>();
    let total = weights.iter().sum::<u32>();
    let mut selection = rng.random_range(0..total);
    for (player_id, weight) in team.lineup.iter().zip(weights) {
        if selection < weight {
            return player_id.clone();
        }
        selection -= weight;
    }
    team.lineup[4].clone()
}

fn select_action(
    rng: &mut ChaCha8Rng,
    player: &GamePlayerInput,
    strategy: &sim_models::GameStrategy,
    game_clock: u16,
    shot_clock: u8,
) -> OffensiveAction {
    let tendencies = &player.tendencies;
    let mut weights = vec![
        (
            OffensiveAction::TransitionRimAttack,
            u32::from(tendencies.transition_aggression.value())
                + u32::from(tendencies.drive_frequency.value()),
        ),
        (
            OffensiveAction::TransitionThree,
            u32::from(tendencies.transition_aggression.value())
                + u32::from(tendencies.three_point_frequency.value()),
        ),
        (
            OffensiveAction::EarlyDragScreen,
            u32::from(tendencies.pick_and_roll_handler.value()) + 35,
        ),
        (
            OffensiveAction::HighPickAndRoll,
            u32::from(tendencies.pick_and_roll_handler.value()) + 50,
        ),
        (
            OffensiveAction::SidePickAndRoll,
            u32::from(tendencies.pick_and_roll_handler.value()) + 35,
        ),
        (
            OffensiveAction::PickAndPop,
            u32::from(tendencies.pick_and_roll_screener.value())
                + u32::from(tendencies.three_point_frequency.value()),
        ),
        (
            OffensiveAction::Handoff,
            u32::from(tendencies.off_ball_movement.value()) + 35,
        ),
        (
            OffensiveAction::DriveAndKick,
            u32::from(tendencies.drive_frequency.value())
                + u32::from(tendencies.pass_versus_shoot.value()),
        ),
        (
            OffensiveAction::PostUp,
            u32::from(tendencies.post_up_frequency.value()) + 25,
        ),
        (
            OffensiveAction::Isolation,
            u32::from(tendencies.isolation_frequency.value()) + 25,
        ),
        (
            OffensiveAction::OffScreenShot,
            u32::from(tendencies.catch_and_shoot.value())
                + u32::from(tendencies.off_ball_movement.value()),
        ),
        (
            OffensiveAction::Cut,
            u32::from(tendencies.off_ball_movement.value())
                + u32::from(tendencies.rim_frequency.value()),
        ),
        (
            OffensiveAction::Motion,
            u32::from(tendencies.off_ball_movement.value()) + 50,
        ),
        (
            OffensiveAction::PrincetonAction,
            u32::from(tendencies.pass_versus_shoot.value()) + 30,
        ),
        (
            OffensiveAction::LateClockCreation,
            u32::from(tendencies.pull_up.value())
                + u32::from(tendencies.isolation_frequency.value()),
        ),
    ];
    for (action, weight) in &mut weights {
        *weight += match (strategy.offense, *action) {
            (OffensiveSystem::TransitionHeavy, OffensiveAction::TransitionRimAttack)
            | (OffensiveSystem::TransitionHeavy, OffensiveAction::TransitionThree)
            | (OffensiveSystem::FiveOut, OffensiveAction::DriveAndKick)
            | (OffensiveSystem::DriveAndKick, OffensiveAction::DriveAndKick)
            | (OffensiveSystem::PickAndRollHeavy, OffensiveAction::HighPickAndRoll)
            | (OffensiveSystem::PickAndRollHeavy, OffensiveAction::SidePickAndRoll)
            | (OffensiveSystem::PostFocused, OffensiveAction::PostUp)
            | (OffensiveSystem::PrincetonStyle, OffensiveAction::PrincetonAction)
            | (OffensiveSystem::IsolationHeavy, OffensiveAction::Isolation)
            | (OffensiveSystem::Motion, OffensiveAction::Motion) => 160,
            (OffensiveSystem::FourOutOneIn, OffensiveAction::PostUp)
            | (OffensiveSystem::FourOutOneIn, OffensiveAction::OffScreenShot)
            | (OffensiveSystem::FiveOut, OffensiveAction::OffScreenShot)
            | (OffensiveSystem::Balanced, _) => 30,
            _ => 0,
        };
        if matches!(
            action,
            OffensiveAction::TransitionRimAttack
                | OffensiveAction::TransitionThree
                | OffensiveAction::EarlyDragScreen
        ) {
            *weight += match strategy.pace {
                PacePreference::Fast => 100,
                PacePreference::Balanced => 30,
                PacePreference::Deliberate => 0,
            };
        }
        if shot_clock <= 6 || game_clock <= 6 {
            if *action == OffensiveAction::LateClockCreation {
                *weight += 500;
            } else {
                *weight /= 3;
            }
        }
        *weight = (*weight).max(1);
    }
    let total = weights.iter().map(|(_, weight)| *weight).sum::<u32>();
    let mut selection = rng.random_range(0..total);
    for (action, weight) in weights {
        if selection < weight {
            return action;
        }
        selection -= weight;
    }
    OffensiveAction::Motion
}

fn legacy_advantage(
    creator: &GamePlayerInput,
    defender: &GamePlayerInput,
    action: OffensiveAction,
    offense: &TeamRuntime,
    defense: &TeamRuntime,
    fatigue: i32,
) -> i32 {
    let creator_quality = (i32::from(creator.attributes.ball_handling.value())
        + i32::from(creator.attributes.passing.value())
        + i32::from(creator.attributes.speed.value())
        + i32::from(creator.attributes.athleticism.value())
        + i32::from(creator.attributes.basketball_iq.value()))
        / 5;
    let defender_quality = (i32::from(defender.attributes.perimeter_defense.value())
        + i32::from(defender.attributes.speed.value())
        + i32::from(defender.attributes.athleticism.value())
        + i32::from(defender.attributes.basketball_iq.value()))
        / 4;
    let action_fit = match action {
        OffensiveAction::PostUp => i32::from(creator.attributes.strength.value()),
        OffensiveAction::TransitionRimAttack
        | OffensiveAction::Cut
        | OffensiveAction::DriveAndKick => i32::from(creator.attributes.finishing.value()),
        OffensiveAction::TransitionThree
        | OffensiveAction::PickAndPop
        | OffensiveAction::OffScreenShot => i32::from(creator.attributes.three_point.value()),
        OffensiveAction::PrincetonAction | OffensiveAction::Motion | OffensiveAction::Handoff => {
            i32::from(creator.attributes.passing.value())
        }
        _ => i32::from(creator.attributes.ball_handling.value()),
    };
    let scheme_modifier = match (defense.input.strategy.defense, action) {
        (DefensiveSystem::DropCoverage, OffensiveAction::PostUp)
        | (DefensiveSystem::DropCoverage, OffensiveAction::TransitionRimAttack)
        | (DefensiveSystem::PackLine, OffensiveAction::DriveAndKick) => -7,
        (DefensiveSystem::FullCourtPressure, OffensiveAction::TransitionRimAttack)
        | (DefensiveSystem::AggressiveHedge, OffensiveAction::HighPickAndRoll)
        | (DefensiveSystem::SwitchHeavyMan, OffensiveAction::Isolation) => -5,
        (DefensiveSystem::TwoThreeZone, OffensiveAction::OffScreenShot)
        | (DefensiveSystem::ThreeTwoZone, OffensiveAction::PostUp)
        | (DefensiveSystem::OneThreeOneZone, OffensiveAction::Cut)
        | (DefensiveSystem::MatchupZone, OffensiveAction::PrincetonAction) => -4,
        _ => 0,
    };
    let strategy_modifier = (i32::from(offense.input.strategy.rim_pressure.value())
        + i32::from(offense.input.strategy.three_point_emphasis.value()))
        / 25;
    let home_environment = if offense.is_home { 2 } else { -1 };
    (creator_quality - defender_quality
        + (action_fit - 60) / 4
        + scheme_modifier
        + strategy_modifier
        + home_environment
        - fatigue / 12)
        .clamp(-50, 50)
}

fn legacy_turnover_type(
    rng: &mut ChaCha8Rng,
    action: OffensiveAction,
    player: &GamePlayerInput,
) -> TurnoverType {
    if matches!(
        action,
        OffensiveAction::DriveAndKick
            | OffensiveAction::Motion
            | OffensiveAction::PrincetonAction
            | OffensiveAction::Handoff
    ) && roll(
        rng,
        2_500 + i32::from(player.tendencies.pass_versus_shoot.value()) * 20,
    ) {
        return TurnoverType::BadPass;
    }
    match rng.random_range(0..6) {
        0 => TurnoverType::LostHandle,
        1 => TurnoverType::OffensiveFoul,
        2 => TurnoverType::ShotClockViolation,
        3 => TurnoverType::Travel,
        4 => TurnoverType::Steal,
        _ => TurnoverType::Miscommunication,
    }
}

fn select_assister(
    rng: &mut ChaCha8Rng,
    offense: &TeamRuntime,
    shooter_id: &PlayerId,
) -> Option<PlayerId> {
    let shooter = offense.player(shooter_id);
    let assist_probability = if !offense.legacy {
        matchup::assist(offense, shooter)
    } else {
        (3_000 + i32::from(shooter.tendencies.pass_versus_shoot.value()) * 35).clamp(3_000, 7_500)
    };
    if !roll(rng, assist_probability) {
        return None;
    }
    let eligible = offense
        .lineup
        .iter()
        .filter(|player_id| *player_id != shooter_id)
        .collect::<Vec<_>>();
    let total = eligible
        .iter()
        .map(|player_id| {
            let player = offense.player(player_id);
            u32::from(player.attributes.passing.value())
                + u32::from(player.tendencies.pass_versus_shoot.value())
                + 1
        })
        .sum::<u32>();
    let mut selection = rng.random_range(0..total);
    for player_id in eligible {
        let player = offense.player(player_id);
        let weight = u32::from(player.attributes.passing.value())
            + u32::from(player.tendencies.pass_versus_shoot.value())
            + 1;
        if selection < weight {
            return Some(player_id.clone());
        }
        selection -= weight;
    }
    None
}

fn select_shot_zone(
    rng: &mut ChaCha8Rng,
    player: &GamePlayerInput,
    strategy: &sim_models::GameStrategy,
    action: OffensiveAction,
    legacy: bool,
) -> ShotZone {
    let mut rim = u32::from(player.tendencies.rim_frequency.value())
        + u32::from(strategy.rim_pressure.value());
    let mut mid = u32::from(player.tendencies.midrange_frequency.value()) + 20;
    let mut three = u32::from(player.tendencies.three_point_frequency.value())
        + u32::from(strategy.three_point_emphasis.value());
    match action {
        OffensiveAction::TransitionRimAttack
        | OffensiveAction::DriveAndKick
        | OffensiveAction::PostUp
        | OffensiveAction::Cut
        | OffensiveAction::PrincetonAction => rim += 80,
        OffensiveAction::TransitionThree
        | OffensiveAction::PickAndPop
        | OffensiveAction::OffScreenShot => three += 80,
        OffensiveAction::Isolation | OffensiveAction::LateClockCreation => mid += 50,
        OffensiveAction::EarlyDragScreen
        | OffensiveAction::HighPickAndRoll
        | OffensiveAction::SidePickAndRoll
        | OffensiveAction::Handoff
        | OffensiveAction::Motion => {}
    }
    if !legacy {
        three = three * (90 + u32::from(player.attributes.three_point.value())) / 153;
        match strategy.offense {
            OffensiveSystem::FiveOut => three += 50,
            OffensiveSystem::FourOutOneIn | OffensiveSystem::DriveAndKick => three += 25,
            OffensiveSystem::PostFocused => rim += 55,
            _ => {}
        }
    }
    let selection = rng.random_range(0..rim + mid + three);
    if selection < rim {
        ShotZone::Rim
    } else if selection < rim + mid {
        ShotZone::Midrange
    } else {
        ShotZone::ThreePoint
    }
}

fn legacy_shot_probability(
    shooter: &GamePlayerInput,
    defender: &GamePlayerInput,
    zone: ShotZone,
    fatigue: i32,
    advantage: i32,
    offense: &TeamRuntime,
    defense: &TeamRuntime,
) -> i32 {
    let (shooting, defending, base) = match zone {
        ShotZone::Rim => (
            shooter.attributes.finishing.value(),
            defender.attributes.interior_defense.value(),
            5_100,
        ),
        ShotZone::Midrange => (
            shooter.attributes.midrange.value(),
            defender.attributes.perimeter_defense.value(),
            3_900,
        ),
        ShotZone::ThreePoint => (
            shooter.attributes.three_point.value(),
            defender.attributes.perimeter_defense.value(),
            3_350,
        ),
    };
    let strategy_bonus = match zone {
        ShotZone::Rim => i32::from(offense.input.strategy.rim_pressure.value()) * 2,
        ShotZone::ThreePoint => i32::from(offense.input.strategy.three_point_emphasis.value()) * 2,
        ShotZone::Midrange => 0,
    };
    let pressure = i32::from(defense.input.strategy.defensive_pressure.value());
    (base + (i32::from(shooting) - i32::from(defending)) * 35 + strategy_bonus + advantage * 24
        - pressure * 2
        - fatigue * 9)
        .clamp(1_800, 7_500)
}

fn shot_coordinate(rng: &mut ChaCha8Rng, zone: ShotZone) -> (i16, i16) {
    match zone {
        ShotZone::Rim => (rng.random_range(-35..=35), rng.random_range(0..=55)),
        ShotZone::Midrange => (rng.random_range(-190..=190), rng.random_range(70..=240)),
        ShotZone::ThreePoint => (rng.random_range(-245..=245), rng.random_range(230..=470)),
    }
}

fn roll(rng: &mut ChaCha8Rng, basis_points: i32) -> bool {
    rng.random_range(0..10_000) < basis_points
}

fn push_event(
    events: &mut Vec<GameEvent>,
    period: u8,
    game_clock_seconds: u16,
    shot_clock_seconds: u8,
    kind: GameEventKind,
) {
    events.push(GameEvent {
        sequence: events.len() as u32,
        period,
        game_clock_seconds,
        shot_clock_seconds,
        kind,
    });
}

fn detailed_game_seed(input: &DetailedGameInput, version: &str) -> [u8; 32] {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-dynasty/detailed-game-seed/v1");
    hasher.update(input.save_seed.as_bytes());
    hasher.update(input.game_id.as_str().as_bytes());
    hasher.update(version.as_bytes());
    *hasher.finalize().as_bytes()
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct DetailedDigest<'a> {
    schema_version: u16,
    engine_version: &'a str,
    game_id: &'a sim_models::GameId,
    overtime_periods: u8,
    events: &'a [GameEvent],
    home: &'a DetailedTeamBoxScore,
    away: &'a DetailedTeamBoxScore,
}

pub fn detailed_game_digest(result: &DetailedGameResult) -> Result<String, serde_json::Error> {
    let canonical = DetailedDigest {
        schema_version: result.schema_version,
        engine_version: &result.engine_version,
        game_id: &result.game_id,
        overtime_periods: result.overtime_periods,
        events: &result.events,
        home: &result.home,
        away: &result.away,
    };
    Ok(blake3::hash(&serde_json::to_vec(&canonical)?)
        .to_hex()
        .to_string())
}

pub fn verify_detailed_game_digest(result: &DetailedGameResult) -> bool {
    detailed_game_digest(result).is_ok_and(|digest| digest == result.authoritative_digest)
}

pub fn reconcile_detailed_game(
    input: &DetailedGameInput,
    result: &DetailedGameResult,
) -> Result<(), DetailedSimulationError> {
    input.validate()?;
    result.validate_envelope(input)?;
    if !verify_detailed_game_digest(result) {
        return Err(DetailedSimulationError::Reconciliation(
            "authoritative digest mismatch".to_owned(),
        ));
    }
    validate_event_timeline(input, result)?;
    let expected = replay_events(
        input,
        &result.events,
        result.engine_version == LEGACY_GAME_ENGINE_VERSION,
    )?;
    compare_team_boxes(&expected.0, &result.home)?;
    compare_team_boxes(&expected.1, &result.away)?;
    Ok(())
}

fn validate_event_timeline(
    input: &DetailedGameInput,
    result: &DetailedGameResult,
) -> Result<(), DetailedSimulationError> {
    let expected_periods = input.regulation_periods + result.overtime_periods;
    if result.overtime_periods >= MAX_OVERTIME_PERIODS
        || result.events.last().is_none_or(|event| {
            !matches!(event.kind, GameEventKind::GameEnded { .. })
                || event.period != expected_periods
                || event.game_clock_seconds != 0
        })
    {
        return Err(DetailedSimulationError::Reconciliation(
            "game ending or overtime count is invalid".to_owned(),
        ));
    }
    let mut period = 0_u8;
    let mut clock = 0_u16;
    let mut period_open = false;
    let mut period_ends = 0_u8;
    let mut possession_end = 0;
    let mut offense = None;
    let legacy = result.engine_version == LEGACY_GAME_ENGINE_VERSION;
    for (index, event) in result.events.iter().enumerate() {
        match &event.kind {
            GameEventKind::PeriodStarted { overtime } => {
                period += 1;
                let expected_clock = if period > input.regulation_periods {
                    input.overtime_seconds
                } else {
                    input.period_seconds
                };
                if period_open
                    || event.period != period
                    || event.game_clock_seconds != expected_clock
                    || event.shot_clock_seconds != input.shot_clock_seconds
                    || *overtime != (period > input.regulation_periods)
                {
                    return Err(DetailedSimulationError::Reconciliation(
                        "period start is invalid".to_owned(),
                    ));
                }
                clock = expected_clock;
                period_open = true;
            }
            GameEventKind::PossessionStarted {
                offense_id,
                duration_seconds,
                ..
            } => {
                if !period_open
                    || event.period != period
                    || event.game_clock_seconds != clock
                    || event.shot_clock_seconds != input.shot_clock_seconds
                    || *duration_seconds == 0
                    || *duration_seconds > clock
                    || (offense.is_some() && clock != possession_end)
                    || !matches!(
                        result.events.get(index + 1).map(|e| &e.kind),
                        Some(GameEventKind::ActionSelected { .. })
                    )
                {
                    return Err(DetailedSimulationError::Reconciliation(
                        "possession clock transition is invalid".to_owned(),
                    ));
                }
                offense = Some(offense_id);
                possession_end = clock - duration_seconds;
            }
            GameEventKind::ActionSelected { team_id, .. } => {
                let previous = index.checked_sub(1).and_then(|i| result.events.get(i));
                let reset = match previous.map(|e| &e.kind) {
                    Some(GameEventKind::PossessionStarted { .. }) => input.shot_clock_seconds,
                    Some(GameEventKind::Rebound {
                        offensive: true, ..
                    }) if !legacy => 20,
                    Some(GameEventKind::Foul {
                        shooting: false, ..
                    }) if !legacy => previous.unwrap().shot_clock_seconds.max(20),
                    _ => 0,
                };
                let elapsed = clock.saturating_sub(event.game_clock_seconds);
                if !period_open
                    || event.period != period
                    || offense != Some(team_id)
                    || elapsed == 0
                    || event.game_clock_seconds < possession_end
                    || elapsed.checked_add(u16::from(event.shot_clock_seconds))
                        != Some(u16::from(reset))
                {
                    return Err(DetailedSimulationError::Reconciliation(
                        "action clock or possession is invalid".to_owned(),
                    ));
                }
                clock = event.game_clock_seconds;
            }
            GameEventKind::PeriodEnded => {
                if !period_open
                    || event.period != period
                    || event.game_clock_seconds != 0
                    || clock != 0
                {
                    return Err(DetailedSimulationError::Reconciliation(
                        "period ending is invalid".to_owned(),
                    ));
                }
                offense = None;
                period_open = false;
                period_ends += 1;
            }
            GameEventKind::GameEnded { .. } => {
                if period_open
                    || index + 1 != result.events.len()
                    || period != expected_periods
                    || period_ends != expected_periods
                {
                    return Err(DetailedSimulationError::Reconciliation(
                        "game ended before all periods closed".to_owned(),
                    ));
                }
            }
            GameEventKind::Shot { made: false, .. } => {
                if !period_open
                    || event.period != period
                    || event.game_clock_seconds != clock
                    || result
                        .events
                        .get(index + 1)
                        .is_none_or(|next| !matches!(next.kind, GameEventKind::Rebound { .. }))
                {
                    return Err(DetailedSimulationError::Reconciliation(
                        "missed field goal lacks an immediate rebound".to_owned(),
                    ));
                }
            }
            GameEventKind::FreeThrow {
                team_id,
                player_id,
                attempt,
                attempts,
                made,
            } => {
                let next_kind = result.events.get(index + 1).map(|next| &next.kind);
                let valid_follow_up = if *attempt < *attempts {
                    matches!(
                        next_kind,
                        Some(GameEventKind::FreeThrow {
                            team_id: next_team_id,
                            player_id: next_player_id,
                            attempt: next_attempt,
                            attempts: next_attempts,
                            ..
                        }) if next_team_id == team_id
                            && next_player_id == player_id
                            && *next_attempt == attempt + 1
                            && next_attempts == attempts
                    ) || (!made && matches!(next_kind, Some(GameEventKind::Rebound { .. })))
                } else {
                    *made || matches!(next_kind, Some(GameEventKind::Rebound { .. }))
                };
                if !period_open
                    || event.period != period
                    || event.game_clock_seconds != clock
                    || *attempt == 0
                    || *attempt > *attempts
                    || !valid_follow_up
                {
                    return Err(DetailedSimulationError::Reconciliation(
                        "free-throw series or live-ball rebound is invalid".to_owned(),
                    ));
                }
            }
            GameEventKind::CommandApplied { checkpoint, .. } => {
                let valid = match checkpoint {
                    GameCheckpoint::AfterPossession { .. } => {
                        period_open && event.period == period && event.game_clock_seconds == clock
                    }
                    GameCheckpoint::PeriodBreak { completed_period } => {
                        !period_open
                            && *completed_period == period
                            && event.period == period
                            && event.game_clock_seconds == 0
                    }
                };
                if !valid {
                    return Err(DetailedSimulationError::Reconciliation(
                        "command checkpoint does not match event timeline".to_owned(),
                    ));
                }
            }
            _ => {
                if !period_open || event.period != period || event.game_clock_seconds != clock {
                    return Err(DetailedSimulationError::Reconciliation(
                        "event clock or period is invalid".to_owned(),
                    ));
                }
            }
        }
    }
    if period != expected_periods || period_ends != expected_periods {
        return Err(DetailedSimulationError::Reconciliation(
            "period count does not match overtime result".to_owned(),
        ));
    }
    Ok(())
}

fn replay_events(
    input: &DetailedGameInput,
    events: &[GameEvent],
    legacy: bool,
) -> Result<(DetailedTeamBoxScore, DetailedTeamBoxScore), DetailedSimulationError> {
    let mut home = TeamRuntime::new(&input.home, true);
    let mut away = TeamRuntime::new(&input.away, false);
    home.legacy = legacy;
    away.legacy = legacy;
    let mut current_action: Option<(u16, ProgramId, PlayerId, PlayerId, OffensiveAction)> = None;
    let mut next_command_sequence = 0_u16;
    for event in events {
        match &event.kind {
            GameEventKind::PeriodStarted { overtime } => {
                home.begin_period(*overtime);
                away.begin_period(*overtime);
            }
            GameEventKind::PossessionStarted {
                offense_id,
                defense_id,
                offense_lineup,
                defense_lineup,
                duration_seconds,
            } => {
                let (offense, defense) = teams_mut(&mut home, &mut away, offense_id)?;
                if &defense.input.program_id != defense_id
                    || &offense.lineup != offense_lineup
                    || &defense.lineup != defense_lineup
                    || *duration_seconds == 0
                {
                    return Err(DetailedSimulationError::Reconciliation(
                        "invalid possession lineup or duration".to_owned(),
                    ));
                }
                offense.possessions += 1;
                offense.accrue_time_and_fatigue(*duration_seconds);
                defense.accrue_time_and_fatigue(*duration_seconds);
                current_action = None;
            }
            GameEventKind::ActionSelected {
                possession_id,
                team_id,
                primary_actor_id,
                primary_defender_id,
                action,
                advantage,
            } => {
                let total_possessions = home.possessions + away.possessions;
                let (offense, defense) = teams_mut(&mut home, &mut away, team_id)?;
                if *possession_id != total_possessions
                    || !offense.lineup.contains(primary_actor_id)
                    || !defense.lineup.contains(primary_defender_id)
                    || (!legacy && defense.stats[primary_defender_id].personal_fouls >= 5)
                    || !(-50..=50).contains(advantage)
                {
                    return Err(DetailedSimulationError::Reconciliation(
                        "selected action does not match possession state".to_owned(),
                    ));
                }
                current_action = Some((
                    *possession_id,
                    team_id.clone(),
                    primary_actor_id.clone(),
                    primary_defender_id.clone(),
                    *action,
                ));
            }
            GameEventKind::Turnover {
                possession_id,
                team_id,
                player_id,
                ..
            } => {
                if !current_action.as_ref().is_some_and(
                    |(current_id, current_team, current_actor, _, _)| {
                        current_id == possession_id
                            && current_team == team_id
                            && current_actor == player_id
                    },
                ) {
                    return Err(DetailedSimulationError::Reconciliation(
                        "turnover does not match selected action".to_owned(),
                    ));
                }
                team_mut(&mut home, &mut away, team_id)?
                    .stats
                    .get_mut(player_id)
                    .ok_or_else(|| invalid_player(player_id))?
                    .turnovers += 1;
            }
            GameEventKind::Foul {
                team_id,
                player_id,
                fouled_player_id,
                ..
            } => {
                if !current_action.as_ref().is_some_and(
                    |(_, offense_id, actor_id, defender_id, _)| {
                        offense_id != team_id
                            && actor_id == fouled_player_id
                            && defender_id == player_id
                    },
                ) {
                    return Err(DetailedSimulationError::Reconciliation(
                        "foul does not match selected action".to_owned(),
                    ));
                }
                let team = team_mut(&mut home, &mut away, team_id)?;
                let period_index = usize::from(event.period - 1);
                if period_index >= team.team_fouls.len() {
                    return Err(DetailedSimulationError::Reconciliation(
                        "foul period is invalid".to_owned(),
                    ));
                }
                team.team_fouls[period_index] += 1;
                team.stats
                    .get_mut(player_id)
                    .ok_or_else(|| invalid_player(player_id))?
                    .personal_fouls += 1;
            }
            GameEventKind::FreeThrow {
                team_id,
                player_id,
                attempt,
                attempts,
                made,
            } => {
                if *attempt == 0
                    || *attempt > *attempts
                    || !current_action
                        .as_ref()
                        .is_some_and(|(_, offense_id, actor_id, _, _)| {
                            offense_id == team_id && actor_id == player_id
                        })
                {
                    return Err(DetailedSimulationError::Reconciliation(
                        "free throw does not match selected action".to_owned(),
                    ));
                }
                let stats = team_mut(&mut home, &mut away, team_id)?
                    .stats
                    .get_mut(player_id)
                    .ok_or_else(|| invalid_player(player_id))?;
                stats.free_throws_attempted += 1;
                if *made {
                    stats.free_throws_made += 1;
                    stats.points += 1;
                }
            }
            GameEventKind::Shot {
                team_id,
                player_id,
                assister_id,
                primary_defender_id,
                action,
                possession_id,
                zone,
                x_tenths,
                y_tenths,
                contest,
                expected_points_milli,
                made,
                points,
            } => {
                if !current_action.as_ref().is_some_and(
                    |(
                        current_id,
                        current_team,
                        current_actor,
                        current_defender,
                        current_action,
                    )| {
                        current_id == possession_id
                            && current_team == team_id
                            && current_actor == player_id
                            && current_defender == primary_defender_id
                            && current_action == action
                    },
                ) || *contest > 100
                    || *expected_points_milli > 3_000
                {
                    return Err(DetailedSimulationError::Reconciliation(
                        "shot does not match selected action".to_owned(),
                    ));
                }
                validate_coordinate(*zone, *x_tenths, *y_tenths, *points)?;
                let team = team_mut(&mut home, &mut away, team_id)?;
                let stats = team
                    .stats
                    .get_mut(player_id)
                    .ok_or_else(|| invalid_player(player_id))?;
                stats.field_goals_attempted += 1;
                if *zone == ShotZone::ThreePoint {
                    stats.three_pointers_attempted += 1;
                }
                if *made {
                    stats.field_goals_made += 1;
                    stats.points += u16::from(*points);
                    if *zone == ShotZone::ThreePoint {
                        stats.three_pointers_made += 1;
                    }
                    if let Some(assister_id) = assister_id {
                        if assister_id == player_id || !team.lineup.contains(assister_id) {
                            return Err(DetailedSimulationError::Reconciliation(
                                "shot references an illegal assister".to_owned(),
                            ));
                        }
                        team.stats
                            .get_mut(assister_id)
                            .ok_or_else(|| invalid_player(assister_id))?
                            .assists += 1;
                    }
                } else if assister_id.is_some() {
                    return Err(DetailedSimulationError::Reconciliation(
                        "missed shot cannot record an assist".to_owned(),
                    ));
                }
            }
            GameEventKind::Rebound {
                team_id,
                player_id,
                offensive,
            } => {
                let offense_id = current_action
                    .as_ref()
                    .map(|(_, offense_id, _, _, _)| offense_id)
                    .ok_or_else(|| {
                        DetailedSimulationError::Reconciliation(
                            "rebound has no selected action".to_owned(),
                        )
                    })?;
                if (*offensive && team_id != offense_id) || (!*offensive && team_id == offense_id) {
                    return Err(DetailedSimulationError::Reconciliation(
                        "rebound team does not match rebound type".to_owned(),
                    ));
                }
                let team = team_mut(&mut home, &mut away, team_id)?;
                if !team.lineup.contains(player_id)
                    || (!legacy && team.stats[player_id].personal_fouls >= 5)
                {
                    return Err(DetailedSimulationError::Reconciliation(
                        "rebounder is not active".to_owned(),
                    ));
                }
                let stats = team
                    .stats
                    .get_mut(player_id)
                    .ok_or_else(|| invalid_player(player_id))?;
                if *offensive {
                    stats.offensive_rebounds += 1;
                } else {
                    stats.defensive_rebounds += 1;
                }
            }
            GameEventKind::Substitution {
                team_id,
                player_out_id,
                player_in_id,
            } => {
                let team = team_mut(&mut home, &mut away, team_id)?;
                let slot = team
                    .lineup
                    .iter()
                    .position(|player_id| player_id == player_out_id)
                    .ok_or_else(|| {
                        DetailedSimulationError::Reconciliation(
                            "substitution removes a non-active player".to_owned(),
                        )
                    })?;
                if team.lineup.contains(player_in_id)
                    || !team.stats.contains_key(player_in_id)
                    || team
                        .stats
                        .get(player_in_id)
                        .is_some_and(|stats| stats.personal_fouls >= 5)
                {
                    return Err(DetailedSimulationError::Reconciliation(
                        "substitution adds an illegal player".to_owned(),
                    ));
                }
                team.lineup[slot] = player_in_id.clone();
            }
            GameEventKind::CommandApplied {
                command_sequence,
                command,
                ..
            } => {
                if *command_sequence != next_command_sequence {
                    return Err(DetailedSimulationError::Reconciliation(
                        "applied command sequence is not contiguous".to_owned(),
                    ));
                }
                apply_game_command(&mut home, &mut away, command)
                    .map_err(|error| DetailedSimulationError::Reconciliation(error.to_string()))?;
                next_command_sequence += 1;
            }
            GameEventKind::GameEnded {
                home_score,
                away_score,
            } => {
                if *home_score != home.points() || *away_score != away.points() {
                    return Err(DetailedSimulationError::Reconciliation(
                        "final score does not reconcile".to_owned(),
                    ));
                }
            }
            GameEventKind::PeriodEnded => {}
        }
    }
    Ok((home.finish(), away.finish()))
}

fn compare_team_boxes(
    expected: &DetailedTeamBoxScore,
    actual: &DetailedTeamBoxScore,
) -> Result<(), DetailedSimulationError> {
    if expected.program_id != actual.program_id
        || expected.points != actual.points
        || expected.possessions != actual.possessions
        || expected.team_fouls != actual.team_fouls
        || expected.players.len() != actual.players.len()
    {
        return Err(DetailedSimulationError::Reconciliation(
            "team totals do not reconcile".to_owned(),
        ));
    }
    for (expected, actual) in expected.players.iter().zip(&actual.players) {
        if expected != actual {
            return Err(DetailedSimulationError::Reconciliation(format!(
                "player totals do not reconcile for {}",
                expected.player_id
            )));
        }
    }
    Ok(())
}

fn validate_coordinate(
    zone: ShotZone,
    x: i16,
    y: i16,
    points: u8,
) -> Result<(), DetailedSimulationError> {
    let valid = (-250..=250).contains(&x)
        && (0..=470).contains(&y)
        && match zone {
            ShotZone::Rim => y <= 60 && points == 2,
            ShotZone::Midrange => (60..=300).contains(&y) && points == 2,
            ShotZone::ThreePoint => y >= 200 && points == 3,
        };
    if valid {
        Ok(())
    } else {
        Err(DetailedSimulationError::Reconciliation(
            "shot coordinate or value is invalid".to_owned(),
        ))
    }
}

fn team_mut<'a>(
    home: &'a mut TeamRuntime,
    away: &'a mut TeamRuntime,
    team_id: &ProgramId,
) -> Result<&'a mut TeamRuntime, DetailedSimulationError> {
    if &home.input.program_id == team_id {
        Ok(home)
    } else if &away.input.program_id == team_id {
        Ok(away)
    } else {
        Err(DetailedSimulationError::Reconciliation(
            "event references an unknown team".to_owned(),
        ))
    }
}

fn teams_mut<'a>(
    home: &'a mut TeamRuntime,
    away: &'a mut TeamRuntime,
    offense_id: &ProgramId,
) -> Result<(&'a mut TeamRuntime, &'a mut TeamRuntime), DetailedSimulationError> {
    if &home.input.program_id == offense_id {
        Ok((home, away))
    } else if &away.input.program_id == offense_id {
        Ok((away, home))
    } else {
        Err(DetailedSimulationError::Reconciliation(
            "possession references an unknown offense".to_owned(),
        ))
    }
}

fn invalid_player(player_id: &PlayerId) -> DetailedSimulationError {
    DetailedSimulationError::Reconciliation(format!("event references unknown player {player_id}"))
}

#[cfg(test)]
mod tests {
    mod calibration;
    mod rotation;

    use std::collections::BTreeMap;

    use sim_models::{
        DefensiveSystem, DetailedGameInput, DetailedTeamBoxScore, GameCheckpoint, GameCommand,
        GameCommandKind, GameEvent, GameEventKind, GameExperienceMode, GameId, GamePlayerInput,
        GameStrategy, GameTeamInput, LIVE_GAME_SCHEMA_VERSION, LiveGameSessionStatus,
        OffensiveSystem, PacePreference, PlayerAttributes, PlayerId, PlayerPositions,
        PlayerTendencies, Position, ProgramId, Rating, Scale100, ScheduledGameCommand,
        ShotChartFilter,
    };

    use crate::{
        LiveGameSession, build_postgame_analytics, filter_shot_chart, verify_live_snapshot_digest,
        verify_postgame_analytics_digest,
    };

    use super::{
        detailed_game_digest, reconcile_detailed_game, simulate_detailed_game,
        simulate_detailed_game_with_commands, verify_detailed_game_digest,
    };

    fn rating(value: u8) -> Rating {
        Rating::new(value).expect("rating")
    }

    fn scale(value: u8) -> Scale100 {
        Scale100::new(value).expect("scale")
    }

    fn player(id: usize, base: u8) -> GamePlayerInput {
        let value = rating(base);
        GamePlayerInput {
            id: PlayerId::new(format!("ply_{id:08}")).expect("player ID"),
            positions: PlayerPositions {
                primary: Position::ALL[(id - 1) % 5],
                secondary: Vec::new(),
            },
            attributes: PlayerAttributes {
                finishing: value,
                midrange: value,
                three_point: value,
                free_throw: value,
                ball_handling: value,
                passing: value,
                perimeter_defense: value,
                interior_defense: value,
                offensive_rebounding: value,
                defensive_rebounding: value,
                speed: value,
                strength: value,
                athleticism: value,
                stamina: value,
                basketball_iq: value,
            },
            tendencies: PlayerTendencies {
                usage: scale(50),
                pass_versus_shoot: scale(50),
                rim_frequency: scale(45),
                midrange_frequency: scale(30),
                three_point_frequency: scale(45),
                catch_and_shoot: scale(50),
                pull_up: scale(50),
                drive_frequency: scale(50),
                post_up_frequency: scale(30),
                pick_and_roll_handler: scale(40),
                pick_and_roll_screener: scale(40),
                isolation_frequency: scale(30),
                off_ball_movement: scale(50),
                transition_aggression: scale(50),
                offensive_rebound_aggression: scale(50),
                on_ball_pressure: scale(50),
                help_aggression: scale(50),
                steal_attempts: scale(40),
                block_attempts: scale(40),
                foul_aggression: scale(45),
                rebounding_commitment: scale(60),
                switching_comfort: scale(50),
            },
            initial_fatigue: scale(0),
        }
    }

    fn team(program: usize, player_start: usize, base: u8) -> GameTeamInput {
        let players = (player_start..player_start + 9)
            .map(|id| player(id, base))
            .collect::<Vec<_>>();
        GameTeamInput {
            program_id: ProgramId::new(format!("prg_{program:08}")).expect("program"),
            starters: std::array::from_fn(|index| players[index].id.clone()),
            rotation: None,
            players,
            strategy: GameStrategy {
                pace: PacePreference::Balanced,
                offense: OffensiveSystem::Motion,
                defense: DefensiveSystem::StandardMan,
                three_point_emphasis: scale(50),
                rim_pressure: scale(50),
                defensive_pressure: scale(50),
            },
        }
    }

    fn input(seed: u64) -> DetailedGameInput {
        DetailedGameInput {
            schema_version: 1,
            game_id: GameId::new("gam_00000001").expect("game"),
            save_seed: seed.to_string(),
            regulation_periods: 2,
            period_seconds: 1_200,
            overtime_seconds: 300,
            shot_clock_seconds: 30,
            home: team(1, 1, 76),
            away: team(2, 101, 73),
        }
    }

    fn assert_team_reconciles(team: &DetailedTeamBoxScore, expected_seconds: u32) {
        assert_eq!(
            team.points,
            team.players.iter().map(|player| player.points).sum::<u16>()
        );
        assert_eq!(
            team.team_fouls.iter().sum::<u16>(),
            team.players
                .iter()
                .map(|player| player.personal_fouls)
                .sum::<u16>()
        );
        assert_eq!(
            team.players
                .iter()
                .map(|player| player.minutes_seconds)
                .sum::<u32>(),
            expected_seconds * 5
        );
        for player in &team.players {
            assert!(player.field_goals_made <= player.field_goals_attempted);
            assert!(player.three_pointers_made <= player.three_pointers_attempted);
            assert!(player.three_pointers_attempted <= player.field_goals_attempted);
            assert!(player.free_throws_made <= player.free_throws_attempted);
            assert!(player.personal_fouls <= 5);
            assert!(player.final_fatigue <= 100);
        }
    }

    fn assert_college_bonus_sequences(events: &[GameEvent]) -> (usize, usize, usize) {
        let mut period_team_fouls = BTreeMap::<ProgramId, u16>::new();
        let mut front_end_misses = 0;
        let mut earned_second_attempts = 0;
        let mut double_bonus_trips = 0;

        for (index, event) in events.iter().enumerate() {
            if matches!(event.kind, GameEventKind::PeriodStarted { overtime: false }) {
                period_team_fouls.clear();
                continue;
            }
            let GameEventKind::Foul {
                team_id, shooting, ..
            } = &event.kind
            else {
                continue;
            };
            let team_fouls = period_team_fouls.entry(team_id.clone()).or_default();
            *team_fouls += 1;
            if *shooting || *team_fouls < 7 {
                continue;
            }

            let Some(GameEvent {
                kind:
                    GameEventKind::FreeThrow {
                        attempt: 1,
                        attempts: 2,
                        made: front_end_made,
                        ..
                    },
                ..
            }) = events.get(index + 1)
            else {
                panic!("bonus foul must be followed by the first of at most two free throws");
            };

            if *team_fouls < 10 && !front_end_made {
                front_end_misses += 1;
                assert!(
                    matches!(
                        events.get(index + 2).map(|event| &event.kind),
                        Some(GameEventKind::Rebound { .. })
                    ),
                    "a missed one-and-one front end must become a live-ball rebound"
                );
                continue;
            }

            if *team_fouls < 10 {
                earned_second_attempts += 1;
            } else {
                double_bonus_trips += 1;
            }
            let Some(GameEvent {
                kind:
                    GameEventKind::FreeThrow {
                        attempt: 2,
                        attempts: 2,
                        made: final_attempt_made,
                        ..
                    },
                ..
            }) = events.get(index + 2)
            else {
                panic!("made front ends and double bonuses must include the second free throw");
            };
            if !final_attempt_made {
                assert!(
                    matches!(
                        events.get(index + 3).map(|event| &event.kind),
                        Some(GameEventKind::Rebound { .. })
                    ),
                    "a missed final free throw must become a live-ball rebound"
                );
            }
        }

        (front_end_misses, earned_second_attempts, double_bonus_trips)
    }

    #[test]
    fn detailed_game_is_exact_and_fully_reconciled() {
        let input = input(42);
        let first = simulate_detailed_game(&input).expect("first");
        let second = simulate_detailed_game(&input).expect("second");

        assert_eq!(first, second);
        assert_eq!(
            serde_json::to_vec(&first).expect("first JSON"),
            serde_json::to_vec(&second).expect("second JSON")
        );
        assert!(verify_detailed_game_digest(&first));
        reconcile_detailed_game(&input, &first).expect("reconcile");
    }

    #[test]
    fn college_bonus_is_one_and_one_then_double_bonus_with_live_ball_rebounds() {
        let mut front_end_misses = 0;
        let mut earned_second_attempts = 0;
        let mut double_bonus_trips = 0;
        let mut missed_front_end_case = None;

        for seed in 0..32_u64 {
            let mut game = input(seed);
            for team in [&mut game.home, &mut game.away] {
                team.strategy.pace = PacePreference::Fast;
                team.strategy.defensive_pressure = scale(100);
                for player in &mut team.players {
                    player.tendencies.foul_aggression = scale(100);
                }
            }
            let first = simulate_detailed_game(&game).expect("high-foul game");
            let second = simulate_detailed_game(&game).expect("deterministic high-foul game");
            assert_eq!(first, second);
            reconcile_detailed_game(&game, &first).expect("bonus game must reconcile");

            let counts = assert_college_bonus_sequences(&first.events);
            if counts.0 > 0 && missed_front_end_case.is_none() {
                missed_front_end_case = Some((game.clone(), first.clone()));
            }
            front_end_misses += counts.0;
            earned_second_attempts += counts.1;
            double_bonus_trips += counts.2;
        }

        assert!(
            front_end_misses > 0,
            "batch must cover a missed one-and-one front end"
        );
        assert!(
            earned_second_attempts > 0,
            "batch must cover a made front end earning the second attempt"
        );
        assert!(
            double_bonus_trips > 0,
            "batch must cover two guaranteed attempts at ten team fouls"
        );

        let (game, mut tampered) =
            missed_front_end_case.expect("batch must retain a missed front-end fixture");
        let rebound_index = tampered
            .events
            .windows(2)
            .position(|events| {
                matches!(
                    events[0].kind,
                    GameEventKind::FreeThrow {
                        attempt: 1,
                        attempts: 2,
                        made: false,
                        ..
                    }
                ) && matches!(events[1].kind, GameEventKind::Rebound { .. })
            })
            .map(|index| index + 1)
            .expect("missed front end must have an immediate rebound");
        let removed = tampered.events.remove(rebound_index);
        for (sequence, event) in tampered.events.iter_mut().enumerate() {
            event.sequence = sequence as u32;
        }
        let GameEventKind::Rebound {
            team_id,
            player_id,
            offensive,
        } = removed.kind
        else {
            unreachable!("selected event is a rebound");
        };
        let team = if team_id == tampered.home.program_id {
            &mut tampered.home
        } else {
            &mut tampered.away
        };
        let player = team
            .players
            .iter_mut()
            .find(|player| player.player_id == player_id)
            .expect("rebounder box");
        if offensive {
            player.offensive_rebounds -= 1;
        } else {
            player.defensive_rebounds -= 1;
        }
        tampered.authoritative_digest = detailed_game_digest(&tampered).expect("tampered digest");
        assert!(matches!(
            reconcile_detailed_game(&game, &tampered),
            Err(super::DetailedSimulationError::Reconciliation(message))
                if message.contains("free-throw series")
        ));
    }

    #[test]
    fn representative_seed_games_terminate_with_valid_events_and_lineups() {
        for seed in 0..128_u64 {
            let input = input(seed);
            let result = simulate_detailed_game(&input).expect("game");
            assert_ne!(result.home.points, result.away.points);
            assert!(result.overtime_periods <= 12);
            assert!(result.events.len() > 200);
            let game_seconds = u32::from(input.regulation_periods)
                * u32::from(input.period_seconds)
                + u32::from(result.overtime_periods) * u32::from(input.overtime_seconds);
            assert_team_reconciles(&result.home, game_seconds);
            assert_team_reconciles(&result.away, game_seconds);
            let shot_events = result
                .events
                .iter()
                .filter(|event| matches!(event.kind, GameEventKind::Shot { .. }))
                .count();
            let possession_events = result
                .events
                .iter()
                .filter(|event| matches!(event.kind, GameEventKind::PossessionStarted { .. }))
                .count();
            assert_eq!(
                shot_events,
                result
                    .home
                    .players
                    .iter()
                    .chain(&result.away.players)
                    .map(|player| usize::from(player.field_goals_attempted))
                    .sum::<usize>()
            );
            assert_eq!(
                possession_events,
                usize::from(result.home.possessions + result.away.possessions)
            );
            reconcile_detailed_game(&input, &result).expect("reconcile");
        }
    }

    #[test]
    fn representative_calibration_batch_stays_in_initial_broad_ranges() {
        let mut points = 0_u64;
        let mut possessions = 0_u64;
        let mut field_goals_made = 0_u64;
        let mut field_goals_attempted = 0_u64;
        let mut threes_attempted = 0_u64;
        let mut turnovers = 0_u64;
        let mut fouls = 0_u64;
        let mut overtime_games = 0_u64;
        let mut substitutions = 0_u64;
        const GAMES: u64 = 256;
        for seed in 10_000..10_000 + GAMES {
            let result = simulate_detailed_game(&input(seed)).expect("calibration game");
            overtime_games += u64::from(result.overtime_periods > 0);
            substitutions += result
                .events
                .iter()
                .filter(|event| matches!(event.kind, GameEventKind::Substitution { .. }))
                .count() as u64;
            for team in [&result.home, &result.away] {
                points += u64::from(team.points);
                possessions += u64::from(team.possessions);
                for player in &team.players {
                    field_goals_made += u64::from(player.field_goals_made);
                    field_goals_attempted += u64::from(player.field_goals_attempted);
                    threes_attempted += u64::from(player.three_pointers_attempted);
                    turnovers += u64::from(player.turnovers);
                    fouls += u64::from(player.personal_fouls);
                }
            }
        }
        let team_samples = GAMES * 2;
        let average_team_points = points * 100 / team_samples;
        let average_game_possessions = possessions * 100 / GAMES;
        let field_goal_percentage = field_goals_made * 1_000 / field_goals_attempted;
        let three_point_attempt_share = threes_attempted * 1_000 / field_goals_attempted;
        let average_team_turnovers = turnovers * 100 / team_samples;
        let average_team_fouls = fouls * 100 / team_samples;
        let overtime_rate = overtime_games * 1_000 / GAMES;
        eprintln!(
            "M4 calibration: team_points_x100={average_team_points}, game_possessions_x100={average_game_possessions}, fg_permille={field_goal_percentage}, three_share_permille={three_point_attempt_share}, team_turnovers_x100={average_team_turnovers}, team_fouls_x100={average_team_fouls}, overtime_permille={overtime_rate}, substitutions={substitutions}"
        );
        assert!((4_500..=11_000).contains(&average_team_points));
        assert!((12_000..=18_000).contains(&average_game_possessions));
        assert!((300..=650).contains(&field_goal_percentage));
        assert!((150..=700).contains(&three_point_attempt_share));
        assert!((300..=2_500).contains(&average_team_turnovers));
        assert!((500..=3_000).contains(&average_team_fouls));
        assert!(overtime_rate <= 200);
        assert!(substitutions >= GAMES);
    }

    #[test]
    fn reconciler_rejects_tampered_authoritative_events_even_with_a_new_digest() {
        let input = input(42);
        let mut result = simulate_detailed_game(&input).expect("game");
        let shot = result
            .events
            .iter_mut()
            .find_map(|event| match &mut event.kind {
                GameEventKind::Shot { x_tenths, .. } => Some(x_tenths),
                _ => None,
            })
            .expect("shot event");
        *shot = 999;
        result.authoritative_digest = detailed_game_digest(&result).expect("digest");
        assert!(reconcile_detailed_game(&input, &result).is_err());
    }

    fn halftime_commands(input: &DetailedGameInput) -> Vec<ScheduledGameCommand> {
        vec![
            ScheduledGameCommand {
                schema_version: LIVE_GAME_SCHEMA_VERSION,
                sequence: 0,
                checkpoint: GameCheckpoint::PeriodBreak {
                    completed_period: 1,
                },
                command: GameCommand {
                    team_id: input.home.program_id.clone(),
                    kind: GameCommandKind::SetTempo {
                        pace: PacePreference::Fast,
                    },
                },
            },
            ScheduledGameCommand {
                schema_version: LIVE_GAME_SCHEMA_VERSION,
                sequence: 1,
                checkpoint: GameCheckpoint::PeriodBreak {
                    completed_period: 1,
                },
                command: GameCommand {
                    team_id: input.home.program_id.clone(),
                    kind: GameCommandKind::SetOffensiveFocus {
                        three_point_emphasis: scale(100),
                        rim_pressure: scale(0),
                    },
                },
            },
        ]
    }

    #[test]
    fn halftime_commands_preserve_history_and_replay_future_exactly() {
        let input = input(42);
        let baseline = simulate_detailed_game(&input).expect("baseline");
        let commands = halftime_commands(&input);
        let first =
            simulate_detailed_game_with_commands(&input, &commands).expect("first command branch");
        let second =
            simulate_detailed_game_with_commands(&input, &commands).expect("second command branch");
        let halftime_end = baseline
            .events
            .iter()
            .position(|event| event.period == 1 && matches!(event.kind, GameEventKind::PeriodEnded))
            .expect("halftime")
            + 1;
        assert_eq!(
            baseline.events[..halftime_end],
            first.events[..halftime_end]
        );
        assert_ne!(
            baseline.events[halftime_end..],
            first.events[halftime_end..]
        );
        assert_eq!(first, second);
        reconcile_detailed_game(&input, &first).expect("branch reconciliation");
    }

    #[test]
    fn invalid_manual_substitution_is_transactionally_rejected() {
        let input = input(42);
        let commands = [ScheduledGameCommand {
            schema_version: LIVE_GAME_SCHEMA_VERSION,
            sequence: 0,
            checkpoint: GameCheckpoint::PeriodBreak {
                completed_period: 1,
            },
            command: GameCommand {
                team_id: input.home.program_id.clone(),
                kind: GameCommandKind::Substitute {
                    player_out_id: input.home.starters[0].clone(),
                    player_in_id: input.away.starters[1].clone(),
                },
            },
        }];
        assert!(simulate_detailed_game_with_commands(&input, &commands).is_err());
    }

    #[test]
    fn previous_engine_finals_and_coached_games_still_reconcile() {
        let game = input(42);
        let plain = super::simulate_version(&game, &[], true).unwrap();
        let mut session =
            LiveGameSession::create_version(game.clone(), GameExperienceMode::Watch, true).unwrap();
        let snapshot = session.advance(30).unwrap().session;
        assert_eq!(snapshot.session_version, "live-game-session-v1");
        let restored = LiveGameSession::restore(game.clone(), snapshot).unwrap();
        assert_eq!(restored.result(), &plain);
        assert_eq!(
            plain.authoritative_digest,
            "9ea12e2b1466934165f7b725b6887693aa368b079df938b740d7f655a164e237"
        );
        let analytics = build_postgame_analytics(&game, &plain).unwrap();
        assert_eq!(
            analytics.package_digest,
            "fe7c32e173df2c6a14091ae5acaa90f73fd74955a153a231e7610dba78d55f2f"
        );
        let coached = super::simulate_version(&game, &halftime_commands(&game), true).unwrap();
        assert_eq!(
            coached.authoritative_digest,
            "3755f5b6f11031d6f4df4393c80737e346c2510664fb10129ea7856e17b8369d"
        );
    }

    #[test]
    fn golden_halftime_branch_digest_is_stable() {
        let input = input(42);
        let result = simulate_detailed_game_with_commands(&input, &halftime_commands(&input))
            .expect("command branch");
        assert_eq!(
            result.authoritative_digest,
            "15307807532f95658e14ada8196c9ddac55b9c4d710a7018f71f1121e881197c"
        );
    }

    #[test]
    fn instant_and_uninterrupted_watch_are_authoritatively_identical() {
        let input = input(42);
        let mut instant =
            LiveGameSession::create(input.clone(), GameExperienceMode::Instant).expect("instant");
        let instant_chunk = instant.advance(1).expect("instant result");
        let instant_result = instant_chunk.final_result.expect("instant final result");

        let mut watch =
            LiveGameSession::create(input, GameExperienceMode::Watch).expect("watch session");
        let mut watched_events = Vec::new();
        let watched_result = loop {
            let chunk = watch.advance(7).expect("watch chunk");
            assert!(verify_live_snapshot_digest(&chunk.session));
            watched_events.extend(chunk.events);
            if let Some(result) = chunk.final_result {
                break result;
            }
        };
        assert_eq!(watched_events, instant_result.events);
        assert_eq!(watched_result, instant_result);
    }

    #[test]
    fn live_session_restore_reconstructs_exact_snapshot_and_rejects_tamper() {
        let game_input = input(42);
        let mut original =
            LiveGameSession::create(game_input.clone(), GameExperienceMode::Watch).expect("watch");
        let checkpoint = original.advance(3).expect("advance").session;
        let mut restored = LiveGameSession::restore(game_input.clone(), checkpoint.clone())
            .expect("restore exact checkpoint");
        assert_eq!(restored.snapshot().expect("restored snapshot"), checkpoint);
        assert_eq!(
            restored.advance(4).expect("restored advance"),
            original.advance(4).expect("original advance")
        );

        let mut tampered = checkpoint.clone();
        tampered.revealed_event_count = tampered.revealed_event_count.saturating_add(1);
        assert!(LiveGameSession::restore(game_input.clone(), tampered).is_err());
        let mut stale_version = checkpoint;
        stale_version.session_version = "obsolete-live-session".to_owned();
        assert!(LiveGameSession::restore(game_input, stale_version).is_err());
    }

    #[test]
    fn live_coach_halftime_branch_matches_direct_command_replay() {
        let input = input(42);
        let expected = simulate_detailed_game_with_commands(&input, &halftime_commands(&input))
            .expect("direct branch");
        let mut session =
            LiveGameSession::create(input.clone(), GameExperienceMode::LiveCoach).expect("session");
        let mut revealed = Vec::new();
        loop {
            let chunk = session.advance(1).expect("checkpoint chunk");
            revealed.extend(chunk.events);
            if chunk.session.checkpoint
                == Some(GameCheckpoint::PeriodBreak {
                    completed_period: 1,
                })
            {
                break;
            }
        }
        let halftime_prefix = revealed.clone();
        for command in halftime_commands(&input) {
            session
                .submit_command(command.command)
                .expect("halftime command");
        }
        let pending = session.snapshot().expect("accepted halftime commands");
        let (home, away) = crate::active_live_teams(&pending);
        assert_eq!(home.strategy.pace, PacePreference::Fast);
        assert_eq!(home.strategy.three_point_emphasis, scale(100));
        assert_eq!(home.strategy.rim_pressure, scale(0));
        assert_eq!(away, pending.state.away);
        assert_eq!(pending.revealed_event_count as usize, halftime_prefix.len());
        session = LiveGameSession::restore(input.clone(), pending).expect("restore decisions");
        let final_result = loop {
            let chunk = session.advance(1).expect("branch chunk");
            revealed.extend(chunk.events);
            if let Some(result) = chunk.final_result {
                break result;
            }
        };
        assert_eq!(revealed, final_result.events);
        assert_eq!(
            halftime_prefix,
            expected.events[..halftime_prefix.len()].to_vec()
        );
        assert_eq!(final_result, expected);
    }

    #[test]
    fn live_session_lifecycle_and_invalid_commands_are_transactional() {
        let input = input(42);
        let command = GameCommand {
            team_id: input.home.program_id.clone(),
            kind: GameCommandKind::SetTempo {
                pace: PacePreference::Fast,
            },
        };
        let mut watch =
            LiveGameSession::create(input.clone(), GameExperienceMode::Watch).expect("watch");
        assert!(watch.submit_command(command.clone()).is_err());

        let mut live =
            LiveGameSession::create(input.clone(), GameExperienceMode::LiveCoach).expect("live");
        assert!(live.submit_command(command).is_err());
        loop {
            let chunk = live.advance(1).expect("advance");
            if chunk.session.checkpoint
                == Some(GameCheckpoint::PeriodBreak {
                    completed_period: 1,
                })
            {
                break;
            }
        }
        let before = live.snapshot().expect("before invalid command");
        let invalid = GameCommand {
            team_id: input.home.program_id.clone(),
            kind: GameCommandKind::Substitute {
                player_out_id: before.state.home.lineup[0].clone(),
                player_in_id: before.state.home.lineup[1].clone(),
            },
        };
        assert!(live.submit_command(invalid).is_err());
        assert_eq!(live.snapshot().expect("after invalid command"), before);
        live.cancel();
        assert_eq!(live.status(), LiveGameSessionStatus::Cancelled);
        assert!(live.advance(1).is_err());
    }

    #[test]
    fn shot_chart_filters_and_lineup_statistics_reconcile_to_authoritative_events() {
        let input = input(42);
        let result = simulate_detailed_game(&input).expect("game");
        let package = build_postgame_analytics(&input, &result).expect("analytics");
        assert!(verify_postgame_analytics_digest(&package));
        assert_eq!(package.play_by_play.len(), result.events.len());

        let all_players = result
            .home
            .players
            .iter()
            .chain(&result.away.players)
            .collect::<Vec<_>>();
        let total_attempts = all_players
            .iter()
            .map(|player| usize::from(player.field_goals_attempted))
            .sum::<usize>();
        let total_makes = all_players
            .iter()
            .map(|player| usize::from(player.field_goals_made))
            .sum::<usize>();
        assert_eq!(package.shot_chart.len(), total_attempts);
        assert_eq!(
            filter_shot_chart(
                &package.shot_chart,
                &ShotChartFilter {
                    made: Some(true),
                    ..ShotChartFilter::default()
                }
            )
            .len(),
            total_makes
        );
        for player in all_players {
            let attempts = filter_shot_chart(
                &package.shot_chart,
                &ShotChartFilter {
                    player_id: Some(player.player_id.clone()),
                    ..ShotChartFilter::default()
                },
            );
            assert_eq!(attempts.len(), usize::from(player.field_goals_attempted));
            assert_eq!(
                attempts.iter().filter(|shot| shot.made).count(),
                usize::from(player.field_goals_made)
            );
        }

        let mut actions = Vec::new();
        for shot in &package.shot_chart {
            if !actions.contains(&shot.action) {
                actions.push(shot.action);
            }
        }
        assert_eq!(
            actions
                .iter()
                .map(|action| {
                    filter_shot_chart(
                        &package.shot_chart,
                        &ShotChartFilter {
                            action: Some(*action),
                            ..ShotChartFilter::default()
                        },
                    )
                    .len()
                })
                .sum::<usize>(),
            total_attempts
        );

        for lineup in &package.lineup_statistics {
            let lineup_shots = filter_shot_chart(
                &package.shot_chart,
                &ShotChartFilter {
                    team_id: Some(lineup.team_id.clone()),
                    lineup_contains: lineup.player_ids.to_vec(),
                    ..ShotChartFilter::default()
                },
            );
            assert_eq!(
                lineup_shots.len(),
                usize::from(lineup.field_goals_attempted)
            );
        }
        for (team, team_input) in [(&result.home, &input.home), (&result.away, &input.away)] {
            let lineups = package
                .lineup_statistics
                .iter()
                .filter(|lineup| lineup.team_id == team.program_id)
                .collect::<Vec<_>>();
            let elapsed = u32::from(input.regulation_periods) * u32::from(input.period_seconds)
                + u32::from(result.overtime_periods) * u32::from(input.overtime_seconds);
            assert_eq!(
                lineups.iter().map(|lineup| lineup.seconds).sum::<u32>(),
                elapsed
            );
            assert_eq!(
                lineups
                    .iter()
                    .map(|lineup| lineup.offensive_possessions)
                    .sum::<u16>(),
                team.possessions
            );
            assert_eq!(
                lineups.iter().map(|lineup| lineup.points_for).sum::<u16>(),
                team.points
            );
            assert_eq!(
                filter_shot_chart(
                    &package.shot_chart,
                    &ShotChartFilter {
                        team_id: Some(team_input.program_id.clone()),
                        ..ShotChartFilter::default()
                    }
                )
                .len(),
                team.players
                    .iter()
                    .map(|player| usize::from(player.field_goals_attempted))
                    .sum::<usize>()
            );
        }
        assert_eq!(
            package
                .players
                .iter()
                .map(|player| i32::from(player.plus_minus))
                .sum::<i32>(),
            0
        );
    }

    #[test]
    fn analytics_package_is_exact_for_plain_and_coached_games() {
        let input = input(42);
        for result in [
            simulate_detailed_game(&input).expect("plain game"),
            simulate_detailed_game_with_commands(&input, &halftime_commands(&input))
                .expect("coached game"),
        ] {
            let first = build_postgame_analytics(&input, &result).expect("first package");
            let second = build_postgame_analytics(&input, &result).expect("second package");
            assert_eq!(first, second);
        }
    }

    #[test]
    fn golden_postgame_analytics_digest_is_stable() {
        let input = input(42);
        let result = simulate_detailed_game(&input).expect("game");
        let package = build_postgame_analytics(&input, &result).expect("analytics");
        assert_eq!(
            package.package_digest,
            "ec7739da796044c4a25f26bbd05dec83696e406f703797f98051158e32e5806f"
        );
    }

    #[test]
    fn golden_detailed_game_digest_is_stable() {
        let result = simulate_detailed_game(&input(42)).expect("game");
        assert_eq!(
            result.authoritative_digest,
            "9fab956a1908030b93bcca24c431b6e6787e195d8bfc61361801d450efc70203"
        );
    }

    #[test]
    fn an_overtime_seed_resolves_without_invalid_state() {
        let overtime = (0..500_u64)
            .find_map(|seed| {
                let result = simulate_detailed_game(&input(seed)).ok()?;
                (result.overtime_periods > 0).then_some((seed, result))
            })
            .expect("representative seed range should contain overtime");
        assert!(overtime.1.overtime_periods > 0);
        reconcile_detailed_game(&input(overtime.0), &overtime.1).expect("overtime reconcile");
    }
}
