//! Use the real Division I roster, weekly AI, rollover, game inputs and box scores.
//! Isolate the recruiting change by holding development, injuries and manual coaching fixed.
use crate::live_game::{AuthoritativeTeamIndex, build_authoritative_game_input_indexed};
use sim_models::{ClassYear, PlayerId};
use sim_recruiting::{RecruitingPool, initialize_production_recruiting_with_basketball};
use sim_world::{
    create_authoritative_save_snapshot, create_division_one_world,
    execute_production_recruiting_week, generate_basketball_snapshot, generate_season_snapshot,
    rollover_basketball_snapshot, rollover_world_to_next_season,
};
use std::collections::HashMap;

#[derive(Default)]
struct Line {
    appearances: u32,
    seconds: u32,
    points: u32,
}

#[test]
#[ignore = "release-only Division I recruiting and freshman box-score calibration"]
fn freshman_production() {
    for seed in [42, 905, 8675309] {
        let world = create_division_one_world(seed).unwrap();
        let season = generate_season_snapshot(&world).unwrap();
        let previous = generate_basketball_snapshot(&world.universe, &world.ruleset, seed).unwrap();
        let user = &world.universe.programs[0].id;
        let mut class =
            initialize_production_recruiting_with_basketball(&world, &season, &previous, user)
                .unwrap();
        let mut funds = sim_economy::initialize_production_economy(&world, &season, user).unwrap();
        for _ in 0..=class.signing_week(RecruitingPool::HighSchool) {
            execute_production_recruiting_week(&mut class, &mut funds, &world, &previous, &season)
                .unwrap();
        }
        let next = rollover_world_to_next_season(&world).unwrap();
        let basketball = rollover_basketball_snapshot(
            &previous,
            &world.universe,
            &world.ruleset,
            seed,
            2027,
            Some(&class),
        )
        .unwrap();
        let schedule = generate_season_snapshot(&next).unwrap().schedule;
        let save = create_authoritative_save_snapshot(next, basketball).unwrap();
        let teams = AuthoritativeTeamIndex::new(&save);
        let mut lines = HashMap::<PlayerId, Line>::new();
        for game in &schedule.games {
            let input = build_authoritative_game_input_indexed(&save, &teams, game).unwrap();
            let result = sim_core::simulate_detailed_game(&input).unwrap();
            for line in result.home.players.iter().chain(&result.away.players) {
                let total = lines.entry(line.player_id.clone()).or_default();
                total.appearances += u32::from(line.minutes_seconds > 0);
                total.seconds += line.minutes_seconds;
                total.points += u32::from(line.points);
            }
        }
        let freshmen = save
            .basketball
            .players
            .iter()
            .filter(|p| p.eligibility.class_year == ClassYear::Freshman)
            .collect::<Vec<_>>();
        let mut total_seconds = 0;
        let mut counts = [0; 6];
        let mut tiers = [(0, 0, 0, 0); 6];
        for p in &freshmen {
            let line = &lines[&p.id];
            let tier = class
                .prospects
                .get(p.id.as_str())
                .map_or(0, |r| usize::from(r.prospect.public_composite.stars));
            let bucket = &mut tiers[tier];
            bucket.0 += 1;
            bucket.1 += u32::from(p.attributes.average());
            bucket.2 += line.points;
            bucket.3 += line.appearances;
            total_seconds += line.seconds;
            if line.appearances < 10 {
                continue;
            }
            for (i, threshold) in [15, 25, 30].into_iter().enumerate() {
                counts[i] += usize::from(line.seconds >= threshold * 60 * line.appearances);
            }
            for (i, threshold) in [5, 10, 15].into_iter().enumerate() {
                counts[i + 3] += usize::from(line.points >= threshold * line.appearances);
            }
        }
        let share = 100.0 * f64::from(total_seconds)
            / f64::from(lines.values().map(|l| l.seconds).sum::<u32>());
        eprintln!(
            "Seed {seed}, {} games, {} freshmen, minutes {share:.1}%, MPG 15/25/30 and PPG 5/10/15 {counts:?}, by stars (n, OVR sum, points, appearances) {tiers:?}",
            schedule.games.len(),
            freshmen.len()
        );
        // Broad guardrails rather than a target imposed on any individual.
        assert!((11.0..=21.0).contains(&share));
        assert!((200..=450).contains(&counts[0]));
        assert!((50..=145).contains(&counts[4]));
        assert!((8..=50).contains(&counts[5]));
        assert!(tiers[5].0 >= 10);
        assert!(tiers[5].2 * tiers[3].3 > tiers[3].2 * tiers[5].3);
    }
}
