use sim_models::{
    DetailedGameInput, DetailedGameResult, GameCommand, GameCommandKind, GameEventKind,
    GameExperienceMode, PlayerId, Position, PositionMinutes, ROTATION_SCHEMA_VERSION,
    RotationAssignment, RotationCoaching, RotationGroup, RotationGroupKind, RotationPlan,
    RotationPriority,
};

use super::{LiveGameSession, input, player, simulate_detailed_game};

fn planned(seed: u64, targets: [u16; 5], rules: Vec<RotationGroup>) -> DetailedGameInput {
    let mut game = input(seed);
    let home = &mut game.home;
    // Two declared players at each position and one emergency point guard.
    home.players.extend([player(10, 74), player(11, 70)]);
    home.rotation = Some(RotationPlan {
        schema_version: ROTATION_SCHEMA_VERSION,
        program_id: home.program_id.clone(),
        regulation_minutes: 40,
        assignments: (0..10)
            .map(|i| {
                let n = targets[i % 5];
                let minutes = if i < 5 { n } else { 40 - n };
                RotationAssignment {
                    player_id: home.players[i].id.clone(),
                    position_minutes: vec![PositionMinutes {
                        position: Position::ALL[i % 5],
                        minutes,
                    }],
                    total_minutes: minutes,
                }
            })
            .collect(),
        coaching: Some(RotationCoaching {
            starters: home.starters.to_vec(),
            groups: rules,
        }),
    });
    game
}

fn group(kind: RotationGroupKind, priority: RotationPriority, members: &[usize]) -> RotationGroup {
    RotationGroup {
        name: "Test group".to_owned(),
        player_ids: members.iter().map(|i| player(*i, 76).id).collect(),
        kind,
        priority,
        target_minutes: None,
        max_on_floor: None,
    }
}

fn possessions<'a>(
    game: &'a DetailedGameInput,
    result: &'a DetailedGameResult,
) -> impl Iterator<Item = (&'a [PlayerId; 5], u32)> {
    result
        .events
        .iter()
        .filter(|e| e.period <= game.regulation_periods)
        .filter_map(|e| {
            let GameEventKind::PossessionStarted {
                offense_id,
                offense_lineup,
                defense_lineup,
                duration_seconds,
                ..
            } = &e.kind
            else {
                return None;
            };
            let five = if offense_id == &game.home.program_id {
                offense_lineup
            } else {
                defense_lineup
            };
            Some((five, u32::from(*duration_seconds)))
        })
}

#[test]
fn conflicting_priorities_change_real_shared_minutes() {
    let mut overlap = [0; 2];
    for seed in 10..16 {
        for (i, priorities) in [
            [RotationPriority::High, RotationPriority::Low],
            [RotationPriority::Low, RotationPriority::High],
        ]
        .iter()
        .enumerate()
        {
            let game = planned(
                seed,
                [30, 26, 26, 24, 26],
                vec![
                    group(RotationGroupKind::Together, priorities[0], &[1, 5]),
                    group(RotationGroupKind::Anchor, priorities[1], &[1, 5]),
                ],
            );
            let result = simulate_detailed_game(&game).expect("game");
            let mut pair = 0;
            for (five, seconds) in possessions(&game, &result) {
                assert!(!five.contains(&game.home.players[10].id));
                for position in Position::ALL {
                    assert!(
                        game.home
                            .players
                            .iter()
                            .any(|p| five.contains(&p.id) && p.positions.can_play(position))
                    );
                }
                if five.contains(&game.home.starters[0]) && five.contains(&game.home.starters[4]) {
                    pair += seconds;
                }
            }
            overlap[i] += pair;
        }
    }
    assert!(
        overlap[0] > overlap[1] + 6 * 4 * 60,
        "pairing should add at least four minutes per game on average: {overlap:?}"
    );
}

#[test]
fn starters_can_play_fewer_minutes_than_reserves_and_all_modes_use_the_plan() {
    let game = planned(41, [12, 24, 26, 28, 30], vec![]);
    let result = simulate_detailed_game(&game).expect("game");
    assert_eq!(
        possessions(&game, &result).next().unwrap().0,
        &game.home.starters
    );
    for assignment in &game.home.rotation.as_ref().unwrap().assignments {
        let actual: u32 = possessions(&game, &result)
            .filter(|(five, _)| five.contains(&assignment.player_id))
            .map(|(_, seconds)| seconds)
            .sum();
        assert!(
            actual.abs_diff(u32::from(assignment.total_minutes) * 60) < 180,
            "{}: {actual}s",
            assignment.player_id
        );
    }
    for mode in [
        GameExperienceMode::Instant,
        GameExperienceMode::Watch,
        GameExperienceMode::LiveCoach,
    ] {
        let mut session = LiveGameSession::create(game.clone(), mode).expect("start");
        assert_eq!(&result, session.result());
        let checkpoint = session.advance(1).expect("advance").session;
        let restored = LiveGameSession::restore(game.clone(), checkpoint).expect("restore");
        assert_eq!(&result, restored.result());
    }
}

#[test]
fn manual_override_survives_the_next_review_and_replays() {
    let game = planned(41, [32, 24, 26, 28, 30], vec![]);
    let mut session =
        LiveGameSession::create(game.clone(), GameExperienceMode::LiveCoach).expect("start");
    let prefix = session.advance(1).expect("first possession");
    let reserve = &game.home.players[10].id;
    session
        .submit_command(GameCommand {
            team_id: game.home.program_id.clone(),
            kind: GameCommandKind::Substitute {
                player_in_id: reserve.clone(),
                player_out_id: game.home.starters[0].clone(),
            },
        })
        .expect("manual swap");
    assert!(session.result().events.starts_with(&prefix.events));
    let played: u32 = possessions(&game, session.result())
        .skip(1)
        .take_while(|(five, _)| five.contains(reserve))
        .map(|(_, s)| s)
        .sum();
    assert!((120..150).contains(&played));
    let restored =
        LiveGameSession::restore(game, session.snapshot().expect("snapshot")).expect("restore");
    assert_eq!(restored.result(), session.result());
}

#[test]
fn stagger_relief_by_default_when_five_starters_share_the_same_target() {
    let game = planned(41, [28; 5], vec![]);
    let result = simulate_detailed_game(&game).expect("game");
    assert!(
        possessions(&game, &result)
            .all(|(five, _)| five.iter().any(|p| game.home.starters.contains(p)))
    );
}

#[test]
fn opponent_fit_breaks_a_tie_between_eligible_replacements() {
    use super::super::{TeamRuntime, rotation};
    for (perimeter, expected) in [(true, 5), (false, 10)] {
        let mut game = planned(41, [10, 26, 26, 24, 26], vec![]);
        let home = &mut game.home;
        let plan = home.rotation.as_mut().unwrap();
        let guard = &mut plan.assignments[5];
        guard.total_minutes = 15;
        guard.position_minutes[0].minutes = 15;
        let mut other = guard.clone();
        other.player_id = home.players[10].id.clone();
        plan.assignments.push(other);
        for i in [5, 10] {
            let a = &mut home.players[i].attributes;
            a.perimeter_defense = super::rating(if i == 5 { 90 } else { 30 });
            a.interior_defense = super::rating(if i == 5 { 30 } else { 90 });
        }
        for p in &mut game.away.players {
            p.attributes.finishing = super::rating(if perimeter { 40 } else { 90 });
            p.attributes.three_point = super::rating(if perimeter { 90 } else { 40 });
        }
        game.validate().expect("equal-minute reserves");
        let mut team = TeamRuntime::new(&game.home, true);
        team.rotation = rotation::Rotation::new(&game.home);
        let opponent = TeamRuntime::new(&game.away, false);
        team.stats.get_mut(&team.lineup[0]).unwrap().personal_fouls = 5;
        rotation::substitute(&mut team, &opponent, 15, 2, 450, &mut Vec::new())
            .expect("replace disqualified starter");
        assert!(!team.lineup.contains(&game.home.starters[0]));
        assert!(team.lineup.contains(&game.home.players[expected].id));
    }
}

#[test]
fn emergency_reserve_enters_only_when_assigned_guards_cannot_cover() {
    use super::super::{TeamRuntime, rotation};
    let game = planned(41, [30, 26, 26, 24, 26], vec![]);
    let mut team = TeamRuntime::new(&game.home, true);
    team.rotation = rotation::Rotation::new(&game.home);
    let opponent = TeamRuntime::new(&game.away, false);
    for (out, next) in [(0, 5), (5, 10)] {
        team.stats
            .get_mut(&game.home.players[out].id)
            .unwrap()
            .personal_fouls = 5;
        rotation::substitute(&mut team, &opponent, 15, 2, 450, &mut Vec::new())
            .expect("replace disqualified player");
        assert!(!team.lineup.contains(&game.home.players[out].id));
        assert!(team.lineup.contains(&game.home.players[next].id));
    }
}

#[test]
fn closing_group_only_takes_priority_in_a_close_finish() {
    use super::super::{TeamRuntime, rotation};
    let game = planned(
        41,
        [20; 5],
        vec![group(
            RotationGroupKind::Closing,
            RotationPriority::High,
            &[6, 7],
        )],
    );
    let mut team = TeamRuntime::new(&game.home, true);
    team.rotation = rotation::Rotation::new(&game.home);
    let mut opponent = TeamRuntime::new(&game.away, false);
    // Simulate evenly split minutes to isolate the effect of the score.
    for (i, p) in game.home.players.iter().take(10).enumerate() {
        team.stats.get_mut(&p.id).unwrap().minutes_seconds = 1140;
        assert_eq!(team.lineup.contains(&p.id), i < 5);
    }
    let mut blowout = team.clone();
    rotation::substitute(&mut team, &opponent, 2280, 2, 120, &mut Vec::new()).unwrap();
    opponent
        .stats
        .get_mut(&game.away.starters[0])
        .unwrap()
        .points = 20;
    rotation::substitute(&mut blowout, &opponent, 2280, 2, 120, &mut Vec::new()).unwrap();
    for i in [5, 6] {
        assert!(team.lineup.contains(&game.home.players[i].id));
        assert!(!blowout.lineup.contains(&game.home.players[i].id));
    }
}

#[test]
fn shared_target_stops_competing_with_a_stagger_preference_once_met() {
    let mut together = group(
        RotationGroupKind::Together,
        RotationPriority::High,
        &[6, 10],
    );
    together.target_minutes = Some(6);
    let stagger = group(
        RotationGroupKind::Stagger,
        RotationPriority::Normal,
        &[6, 10],
    );
    let mut limit = group(
        RotationGroupKind::Limit,
        RotationPriority::High,
        &[6, 7, 8, 9, 10],
    );
    limit.max_on_floor = Some(2);
    let game = planned(41, [28; 5], vec![together, stagger, limit]);
    let result = simulate_detailed_game(&game).expect("game");
    let mut seconds = 0;
    for (five, time) in possessions(&game, &result) {
        assert!(
            five.iter()
                .filter(|id| game.home.starters.contains(id))
                .count()
                >= 3
        );
        if five.contains(&game.home.players[5].id) && five.contains(&game.home.players[9].id) {
            seconds += time;
        }
    }
    assert!(
        (4 * 60..=9 * 60).contains(&seconds),
        "shared {seconds} seconds"
    );
}
