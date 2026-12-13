use super::super::TeamRuntime;
use super::*;
use sim_models::{PositionMinutes, ROTATION_SCHEMA_VERSION, RotationAssignment, RotationPlan};

fn rotation(team: &mut GameTeamInput, minutes: u16, tenth_id: usize) {
    team.players.push(player(tenth_id, 75));
    let attributes = player(1, 75).attributes;
    for p in &mut team.players {
        p.attributes = attributes.clone();
    }
    team.rotation = Some(RotationPlan {
        schema_version: ROTATION_SCHEMA_VERSION,
        program_id: team.program_id.clone(),
        regulation_minutes: 40,
        coaching: None,
        assignments: team
            .players
            .iter()
            .enumerate()
            .map(|(i, p)| {
                let minutes = if i < 5 { minutes } else { 40 - minutes };
                RotationAssignment {
                    player_id: p.id.clone(),
                    position_minutes: vec![PositionMinutes {
                        position: p.positions.primary,
                        minutes,
                    }],
                    total_minutes: minutes,
                }
            })
            .collect(),
    });
}

#[test]
fn college_four_factors_and_tempo() {
    let (mut trips, mut points, mut seconds) = (0u32, 0u32, 0u32);
    let (mut attempts, mut makes, mut threes, mut long_makes) = (0u32, 0u32, 0u32, 0u32);
    let (mut ft, mut ftm, mut to, mut orb, mut drb) = (0u32, 0u32, 0u32, 0u32, 0u32);
    for seed in 0..256 {
        let mut game = input(seed);
        rotation(&mut game.home, 28, 10);
        rotation(&mut game.away, 28, 110);
        let result = simulate_detailed_game(&game).unwrap();
        seconds += 2400 + u32::from(result.overtime_periods) * 300;
        for team in [&result.home, &result.away] {
            points += u32::from(team.points);
            trips += u32::from(team.possessions);
            for p in &team.players {
                attempts += u32::from(p.field_goals_attempted);
                makes += u32::from(p.field_goals_made);
                threes += u32::from(p.three_pointers_attempted);
                long_makes += u32::from(p.three_pointers_made);
                ft += u32::from(p.free_throws_attempted);
                ftm += u32::from(p.free_throws_made);
                to += u32::from(p.turnovers);
                orb += u32::from(p.offensive_rebounds);
                drb += u32::from(p.defensive_rebounds);
            }
        }
    }
    let rates = [
        ("pace", 1200 * trips, seconds, 64..=70),
        ("points/100", 100 * points, trips, 103..=111),
        ("eFG", 50 * (2 * makes + long_makes), attempts, 49..=52),
        ("TOV", 100 * to, trips, 16..=19),
        ("ORB", 100 * orb, orb + drb, 28..=32),
        ("FTA/FGA", 100 * ft, attempts, 29..=37),
        ("3PA/FGA", 100 * threes, attempts, 36..=42),
        ("3P", 100 * long_makes, threes, 32..=35),
        ("2P", 100 * (makes - long_makes), attempts - threes, 49..=53),
        ("FT", 100 * ftm, ft, 69..=75),
    ];
    for (label, n, d, _) in &rates {
        eprintln!("{label} {:.2}", f64::from(*n) / f64::from(*d));
    }
    for (label, n, d, band) in rates {
        assert!(band.contains(&((n + d / 2) / d)), "{label}: {n}/{d}");
    }
}

#[test]
fn playing_fast_costs_a_short_rotation_more() {
    let mut margins = [0; 2];
    for (i, pace) in [PacePreference::Deliberate, PacePreference::Fast]
        .into_iter()
        .enumerate()
    {
        for seed in 0..128 {
            for short_home in [true, false] {
                let mut game = input(seed);
                rotation(&mut game.home, if short_home { 37 } else { 25 }, 10);
                rotation(&mut game.away, if short_home { 25 } else { 37 }, 110);
                for team in [&mut game.home, &mut game.away] {
                    team.strategy.pace = pace;
                }
                let result = simulate_detailed_game(&game).unwrap();
                let margin = i32::from(result.home.points) - i32::from(result.away.points);
                margins[i] += if short_home { -margin } else { margin };
            }
        }
    }
    eprintln!("deep minus short in 256 games per pace {margins:?}");
    assert!(margins[1] > margins[0] + 256 && margins[1] > 0);
}

#[test]
fn stamina_bench_recovery_and_halftime_change_load() {
    let mut game = input(0);
    game.home.players[0].attributes.stamina = rating(95);
    game.home.players[1].attributes.stamina = rating(48);
    let mut team = TeamRuntime::new(&game.home, true);
    team.begin_period(false);
    for _ in 0..40 {
        team.accrue_time_and_fatigue(16);
    }
    let [a, b, ..] = team.lineup.clone();
    assert!(team.fatigue.level(&a) + 15 < team.fatigue.level(&b));
    let before = team.fatigue.level(&b);
    team.lineup[1] = team.input.players[5].id.clone();
    for _ in 0..6 {
        team.accrue_time_and_fatigue(16);
    }
    let rested = team.fatigue.level(&b);
    assert!(rested < before);
    team.begin_period(false);
    assert!(team.fatigue.level(&b) < rested);
}

#[test]
fn retained_balls_have_new_actions_but_one_live_checkpoint() {
    let game = input(42);
    let mut session = LiveGameSession::create(game.clone(), GameExperienceMode::LiveCoach).unwrap();
    let (mut boards, mut fouls) = (0, 0);
    let mut trips = 0;
    loop {
        let chunk = session.advance(1).unwrap();
        let mut actions = 0;
        for (i, event) in chunk.events.iter().enumerate() {
            match &event.kind {
                GameEventKind::PossessionStarted { .. } => {
                    trips += 1;
                    actions = 0;
                }
                GameEventKind::ActionSelected { possession_id, .. } => {
                    assert_eq!(*possession_id, trips);
                    if actions > 0 {
                        let previous = &chunk.events[i - 1];
                        let reset = match previous.kind {
                            GameEventKind::Rebound {
                                offensive: true, ..
                            } => {
                                boards += 1;
                                20
                            }
                            GameEventKind::Foul {
                                shooting: false, ..
                            } => {
                                fouls += 1;
                                previous.shot_clock_seconds.max(20)
                            }
                            _ => panic!("unexpected continuation"),
                        };
                        assert_eq!(
                            previous.game_clock_seconds - event.game_clock_seconds
                                + u16::from(event.shot_clock_seconds),
                            u16::from(reset)
                        );
                    }
                    actions += 1;
                }
                _ => {}
            }
        }
        if let Some(GameCheckpoint::AfterPossession { possession_id }) = chunk.session.checkpoint {
            assert_eq!(possession_id, trips);
        }
        if let Some(result) = chunk.final_result {
            assert_eq!(trips, result.home.possessions + result.away.possessions);
            for p in result.home.players.iter().chain(&result.away.players) {
                let live = chunk
                    .session
                    .state
                    .players
                    .iter()
                    .find(|x| x.player_id == p.player_id)
                    .unwrap();
                assert_eq!(live.fatigue, p.final_fatigue);
            }
            break;
        }
    }
    assert!(boards > 0 && fouls > 0);
}

#[test]
fn only_active_teammates_and_opponents_shape_the_look() {
    use super::super::matchup::{Edge, assignment, offensive_rebound, usage};
    use sim_models::{OffensiveAction, ShotZone};
    let game = input(9);
    let mut offense = TeamRuntime::new(&game.home, true);
    let mut defense = TeamRuntime::new(&game.away, false);
    offense.input.strategy.offense = OffensiveSystem::FiveOut;
    let actor = &game.home.players[0];
    let marker = &game.away.players[0];
    let drive = |off: &TeamRuntime, def: &TeamRuntime| {
        Edge::new(off, def, actor, marker, OffensiveAction::DriveAndKick).shot(ShotZone::Rim)
    };
    let base = drive(&offense, &defense);
    offense.input.players[5].attributes.three_point = rating(32);
    defense.input.players[5].attributes.interior_defense = rating(95);
    assert_eq!(base, drive(&offense, &defense));
    offense.lineup[1] = offense.input.players[5].id.clone();
    let crowded = drive(&offense, &defense);
    assert!(crowded < base);
    defense.lineup[1] = defense.input.players[5].id.clone();
    assert!(drive(&offense, &defense) < crowded);
    let before = offensive_rebound(&offense, &defense, false);
    offense.input.players[5].attributes.offensive_rebounding = rating(97);
    assert!(offensive_rebound(&offense, &defense, false) > before);
    assert!(
        assignment(&defense, actor, marker) > assignment(&defense, actor, &game.away.players[4])
    );
    let mut go_to = actor.clone();
    go_to.tendencies.usage = scale(85);
    assert!(usage(&offense, &go_to) > usage(&offense, actor) * 2);
}

#[test]
fn high_pressure_never_credits_a_disqualified_player_or_an_early_violation() {
    use sim_models::TurnoverType;
    let mut foul_outs = 0;
    for seed in 0..64 {
        let mut game = input(seed);
        for team in [&mut game.home, &mut game.away] {
            team.strategy.defensive_pressure = scale(100);
            team.strategy.defense = DefensiveSystem::FullCourtPressure;
            team.strategy.pace = PacePreference::Fast;
            for p in &mut team.players {
                p.tendencies.foul_aggression = scale(100);
            }
        }
        let result = simulate_detailed_game(&game).unwrap();
        let mut fouls = BTreeMap::new();
        for e in &result.events {
            match &e.kind {
                GameEventKind::Foul { player_id, .. } => {
                    let count = fouls.entry(player_id).or_insert(0);
                    *count += 1;
                    assert!(*count <= 5);
                    if *count == 5 {
                        foul_outs += 1;
                    }
                }
                GameEventKind::Rebound { player_id, .. }
                | GameEventKind::ActionSelected {
                    primary_defender_id: player_id,
                    ..
                } => assert_ne!(fouls.get(player_id), Some(&5)),
                GameEventKind::Turnover {
                    turnover_type: TurnoverType::ShotClockViolation,
                    ..
                } => assert_eq!(e.shot_clock_seconds, 0),
                GameEventKind::Turnover {
                    turnover_type: TurnoverType::OffensiveFoul,
                    ..
                } => panic!("unrecorded foul"),
                _ => {}
            }
        }
        assert_college_bonus_sequences(&result.events);
    }
    assert!(foul_outs > 0);
}
