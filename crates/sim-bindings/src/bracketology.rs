//! Read-only selection watch. Never simulate a pending game to fill a bid.
use crate::postseason_progress::{PostseasonProgress, neutral_sites};
use serde_json::{Value, json};
use sim_models::SeasonSnapshot;
use sim_postseason::{
    ConferenceAutoBid, POSTSEASON_SCHEMA_VERSION, PostseasonError, SelectionInput, SelectionStatus,
    build_national_bracket, division_one_criteria, evaluate_team_sheets, resume_rating,
    run_selection,
};
use sim_world::rankings::{publication_day, season_sheets};
use std::collections::{BTreeMap, BTreeSet};

const DECEMBER_FIRST: u16 = 190;

fn project(
    season: &SeasonSnapshot,
    seed: &str,
    through: u16,
    progress: Option<&PostseasonProgress>,
) -> Result<Vec<Value>, PostseasonError> {
    let sheets = season_sheets(season, through);
    if sheets.iter().all(|s| s.resume.wins == 0) {
        return Ok(Vec::new());
    }
    let mut input = SelectionInput {
        schema_version: POSTSEASON_SCHEMA_VERSION,
        save_seed: seed.to_owned(),
        season_id: season.season_id.clone(),
        national_field_size: season.national_bracket.field_size,
        secondary_field_size: 32,
        criteria: division_one_criteria(),
        resumes: sheets.iter().map(|s| s.resume.clone()).collect(),
        automatic_bids: vec![],
    };
    let mut eliminated = BTreeSet::new();
    let mut clinched = BTreeSet::new();
    let evidence = if let Some(p) = progress {
        input.criteria = p.selection_input.criteria.clone();
        // The engine plays one conference at a time. A stored final in
        // another league can be dated *after* our next controlled game.
        let mut visible = season
            .schedule
            .games
            .iter()
            .filter(|g| g.day <= through)
            .map(|g| &g.id)
            .collect::<BTreeSet<_>>();
        for bracket in &p.conference_brackets {
            let mut complete = true;
            for game in &bracket.games {
                if let Some(result) = &game.result
                    && sim_postseason::conference_game_day(&bracket.conference_id, game) <= through
                {
                    visible.insert(&result.source_game_id);
                    eliminated.insert(&result.loser_id);
                } else {
                    complete = false;
                }
            }
            if complete
                && let Some(bid) = p
                    .automatic_bids
                    .iter()
                    .find(|b| b.conference_id == bracket.conference_id)
            {
                input.automatic_bids.push(bid.clone());
                clinched.insert(&bid.champion_id);
            }
        }
        let finals = p
            .games
            .iter()
            .filter(|g| visible.contains(&g.game_id))
            .cloned()
            .collect::<Vec<_>>();
        evaluate_team_sheets(
            &mut input.resumes,
            &finals,
            &neutral_sites(season, p),
            season.season_year,
        )?
    } else {
        sheets.iter().map(|s| s.evidence.clone()).collect()
    };
    let records = sheets
        .iter()
        .map(|s| (&s.resume.program_id, s.conference))
        .collect::<BTreeMap<_, _>>();
    for format in &season.conference_formats {
        let id = &format.conference_id;
        if !format.tournament.automatic_bid
            || input.automatic_bids.iter().any(|b| &b.conference_id == id)
        {
            continue;
        }
        let draw = progress.and_then(|p| {
            p.conference_brackets
                .iter()
                .find(|b| &b.conference_id == id)
        });
        // Forecast the best eligible team still alive. An ineligible
        // champion's berth would revert to the highest eligible seed.
        let mut candidates = input
            .resumes
            .iter()
            .filter(|r| {
                &r.conference_id == id
                    && r.eligible
                    && draw.is_none_or(|b| b.entrants.iter().any(|e| e.program_id == r.program_id))
            })
            .collect::<Vec<_>>();
        candidates.sort_by_key(|r| {
            let [w, l] = records[&r.program_id];
            let pct = if w + l == 0 {
                0
            } else {
                10000 * u32::from(w) / u32::from(w + l)
            };
            (
                eliminated.contains(&r.program_id),
                std::cmp::Reverse(pct),
                std::cmp::Reverse(resume_rating(r, &input.criteria)),
                &r.program_id,
            )
        });
        let mut leader = candidates
            .first()
            .ok_or_else(|| PostseasonError::IncompleteField("no eligible conference team".into()))?
            .program_id
            .clone();
        if eliminated.contains(&leader)
            && let Some(draw) = draw
            && let Some(seed) = draw
                .entrants
                .iter()
                .find(|s| candidates.iter().any(|r| r.program_id == s.program_id))
        {
            leader = seed.program_id.clone();
        }
        input.automatic_bids.push(ConferenceAutoBid {
            conference_id: id.clone(),
            champion_id: leader,
            source_fact_id: format!("projected-{id}"),
        });
    }
    let selection = run_selection(&input)?;
    let bracket = build_national_bracket(&selection)?;
    let seeds = bracket
        .entrants
        .iter()
        .map(|e| (&e.program_id, e))
        .collect::<BTreeMap<_, _>>();
    let teams = input
        .resumes
        .iter()
        .zip(evidence)
        .map(|(r, e)| (&r.program_id, (r, e)))
        .collect::<BTreeMap<_, _>>();
    Ok(selection.decisions.iter().map(|d| {
        let id = &d.program_id;
        let (r,e) = &teams[id];
        let seed = seeds.get(id);
        let bid = match d.status {
            SelectionStatus::AutomaticBid if clinched.contains(id) => "clinched",
            SelectionStatus::AutomaticBid => "projected",
            SelectionStatus::AtLarge => "atLarge",
            _ if !r.eligible => "ineligible",
            _ => "out",
        };
        let bubble = if selection.last_four_in.contains(id) { Some("in") } else if selection.first_four_out.contains(id) { Some("out") } else { None };
        json!({"programId":id,"bid":bid,"bubble":bubble,"seed":seed.map(|s|s.seed_line),
          "opening":seed.is_some_and(|s|s.preliminary_group.is_some()),"wins":r.wins,"losses":r.losses,
          "rank":r.eligible.then_some(d.committee_rank),"score":d.resume_rating,"sheet":e})
    }).collect())
}

pub(crate) fn forecast(
    season: &SeasonSnapshot,
    seed: &str,
    progress: Option<&PostseasonProgress>,
) -> Result<Value, PostseasonError> {
    let day = progress
        .and_then(|p| p.pending_game.as_ref())
        .map_or(season.current_day, |game| game.day);
    let view = progress
        .map(crate::postseason_progress::conference_results_view)
        .transpose()
        .map_err(|_| PostseasonError::InvalidInput("invalid pending conference result".into()))?;
    let mut teams = if day >= DECEMBER_FIRST {
        project(season, seed, day, view.as_ref())?
    } else {
        vec![]
    };
    // Compare against the last completed week, reconstructed without
    // conference tournament results or today's standings.
    let previous_day = publication_day(day.min(season.current_day))
        .map(|d| d - 1)
        .filter(|&d| d >= DECEMBER_FIRST);
    if let Some(previous) = previous_day {
        let old = project(season, seed, previous, None)?;
        let by_id = old
            .iter()
            .map(|v| (v["programId"].as_str().unwrap(), v))
            .collect::<BTreeMap<_, _>>();
        for row in &mut teams {
            if let Some(before) = by_id.get(row["programId"].as_str().unwrap()) {
                row["previous"] = json!({"rank":before["rank"],"seed":before["seed"],"wins":before["wins"],"losses":before["losses"],"bid":before["bid"],"sheet":before["sheet"]});
            }
        }
    }
    Ok(json!({"day":day,"previousDay":previous_day,"teams":teams}))
}

#[cfg(test)]
mod tests {
    use super::*;
    use sim_models::{GameResult, GameStatus, PollKind};
    use sim_world::{
        create_division_one_world, generate_season_snapshot, rankings::weekly_rankings,
        rollover_world_to_next_season,
    };

    #[test]
    fn projection_replays_across_seasons_and_excludes_future_finals() {
        let mut world = create_division_one_world(8675309).unwrap();
        for year in 0..3 {
            let mut season = generate_season_snapshot(&world).unwrap();
            for (i, g) in season.schedule.games.iter_mut().enumerate() {
                let n = (i * 13 + year * 7) % 29;
                g.status = GameStatus::Final;
                g.result = Some(GameResult {
                    home_score: 63 + n as u16,
                    away_score: if n == 12 { 74 } else { 75 },
                });
            }
            season.current_day = 189;
            assert_eq!(
                forecast(&season, &world.save_seed, None).unwrap()["teams"],
                json!([])
            );
            for day in [190, 242, 286] {
                season.current_day = day;
                let snapshot = forecast(&season, &world.save_seed, None).unwrap();
                assert!(serde_json::to_vec(&snapshot).unwrap().len() < 210_000);
                let teams = snapshot["teams"].as_array().unwrap();
                let count = |k: &str, v: &str| teams.iter().filter(|t| t[k] == v).count();
                assert_eq!(count("bid", "projected"), 32);
                assert_eq!(count("bid", "atLarge"), 44);
                assert_eq!(count("bubble", "in"), 4);
                assert_eq!(count("bubble", "out"), 4);
                assert_eq!(teams.iter().filter(|t| t["opening"] == true).count(), 24);
                assert_eq!(teams.iter().filter(|t| t["seed"].is_number()).count(), 76);
                assert!(
                    teams
                        .iter()
                        .all(|t| t["bid"] != "ineligible" || t["seed"].is_null())
                );
                let mut truncated = season.clone();
                truncated.schedule.games.retain(|g| g.day <= day);
                truncated.schedule.games.reverse();
                assert_eq!(
                    snapshot,
                    forecast(&truncated, &world.save_seed, None).unwrap()
                );
                let monday = publication_day(day).unwrap();
                truncated.schedule.games.retain(|g| g.day < monday);
                let polls = weekly_rankings(&season, monday).0.polls;
                assert_eq!(polls, weekly_rankings(&truncated, monday).0.polls);
                let order = |kind| {
                    polls[&kind]
                        .iter()
                        .map(|e| &e.program_id)
                        .collect::<Vec<_>>()
                };
                assert_ne!(order(PollKind::Media), order(PollKind::Coaches));
                assert_ne!(
                    order(PollKind::Analytics),
                    order(PollKind::TournamentResume)
                );
                let projected = project(&season, &world.save_seed, monday - 1, None).unwrap();
                for (i, id) in order(PollKind::TournamentResume).iter().enumerate() {
                    assert_eq!(projected[i]["programId"], id.as_str());
                }
            }
            world = rollover_world_to_next_season(&world).unwrap();
        }
    }

    #[test]
    #[ignore = "full Division I simulation across three seeds"]
    fn simulated_slates_keep_the_field_and_bubble_consistent() {
        use crate::live_game::{AuthoritativeTeamIndex, build_authoritative_game_input_indexed};
        use sim_world::{
            ScheduledGameResult, create_authoritative_save_snapshot, generate_basketball_snapshot,
            plan_season_advance_with_results,
        };
        for seed in [42, 2026, 8675309] {
            let world = create_division_one_world(seed).unwrap();
            let roster =
                generate_basketball_snapshot(&world.universe, &world.ruleset, seed).unwrap();
            let mut season = generate_season_snapshot(&world).unwrap();
            let mut save = create_authoritative_save_snapshot(world, roster).unwrap();
            for day in [190, 242, 286] {
                loop {
                    let index = AuthoritativeTeamIndex::new(&save);
                    let results = season
                        .schedule
                        .games
                        .iter()
                        .filter(|g| g.day <= day && g.status == GameStatus::Scheduled)
                        .map(|g| {
                            let input =
                                build_authoritative_game_input_indexed(&save, &index, g).unwrap();
                            let game = sim_core::simulate_detailed_game(&input).unwrap();
                            ScheduledGameResult {
                                game_id: g.id.clone(),
                                home_score: game.home.points,
                                away_score: game.away.points,
                            }
                        })
                        .collect::<Vec<_>>();
                    if results.is_empty() {
                        break;
                    }
                    let plan = plan_season_advance_with_results(
                        &save.world,
                        &season,
                        day - season.current_day,
                        &results,
                    )
                    .unwrap();
                    season = plan.season;
                    save.world = plan.world;
                }
                let board = forecast(&season, &save.world.save_seed, None).unwrap();
                let teams = board["teams"].as_array().unwrap();
                assert_eq!(teams.len(), 365);
                let entrants = teams
                    .iter()
                    .filter(|t| t["seed"].is_number())
                    .collect::<Vec<_>>();
                assert_eq!(entrants.len(), 76);
                assert_eq!(
                    entrants.iter().filter(|t| t["bid"] == "projected").count(),
                    32
                );
                assert_eq!(entrants.iter().filter(|t| t["opening"] == true).count(), 24);
                let cut = teams.iter().rfind(|t| t["bubble"] == "in").unwrap();
                let first = teams.iter().find(|t| t["bubble"] == "out").unwrap();
                assert!(cut["rank"].as_u64().unwrap() < first["rank"].as_u64().unwrap());
                let played = season
                    .schedule
                    .games
                    .iter()
                    .filter(|g| g.status == GameStatus::Final)
                    .count();
                assert_eq!(
                    teams
                        .iter()
                        .map(|t| t["wins"].as_u64().unwrap())
                        .sum::<u64>(),
                    played as u64
                );
                eprintln!(
                    "seed {seed} day {day} finals {played} last in {} ({}-{}) first out {} ({}-{})",
                    cut["rank"],
                    cut["wins"],
                    cut["losses"],
                    first["rank"],
                    first["wins"],
                    first["losses"]
                );
            }
        }
    }
}
