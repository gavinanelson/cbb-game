//! A deterministic analogue of the committee's team sheets. NET's exact
//! formula is not public. Estimate opponent strength from the dynasty's own
//! results, then use the men's location-specific quadrant boundaries.
use std::collections::{BTreeMap, BTreeSet};

use crate::{ArchivedGameResult, PostseasonError, Score, TeamResume};
use sim_models::{GameId, ProgramId};

struct ResultLine {
    opponent: usize,
    margin: i32,
    home: i32,
}

fn quadrant(opponent_rank: usize, home: i32) -> usize {
    let limits = match home {
        1 => [30, 75, 160],
        0 => [50, 100, 200],
        _ => [75, 135, 240],
    };
    1 + limits.partition_point(|&cutoff| cutoff < opponent_rank)
}

pub fn national_eligible(id: &ProgramId, season: u16) -> bool {
    match id.as_str() {
        // Detroit Mercy (APR), Mercyhurst and West Georgia (reclassification).
        "prg_00002174" | "prg_00002385" | "prg_00002698" => season >= 2027,
        "prg_00002441" => season >= 2028, // New Haven
        "prg_00002697" => season >= 2029, // West Florida
        _ => true,
    }
}

pub fn update_team_sheets(
    resumes: &mut [TeamResume],
    games: &[ArchivedGameResult],
    neutral: &BTreeSet<GameId>,
    season: u16,
) -> Result<(), PostseasonError> {
    let indices = resumes
        .iter()
        .enumerate()
        .map(|(i, r)| (&r.program_id, i))
        .collect::<BTreeMap<_, _>>();
    let mut results = (0..resumes.len()).map(|_| Vec::new()).collect::<Vec<_>>();
    for game in games {
        let Some((&h, &a)) = indices
            .get(&game.home_program_id)
            .zip(indices.get(&game.away_program_id))
        else {
            return Err(PostseasonError::InvalidInput(
                "unknown team on selection résumé".to_owned(),
            ));
        };
        let home = i32::from(!neutral.contains(&game.game_id));
        let margin = i32::from(game.home_score) - i32::from(game.away_score);
        results[h].push(ResultLine {
            opponent: a,
            margin,
            home,
        });
        results[a].push(ResultLine {
            opponent: h,
            margin: -margin,
            home: -home,
        });
    }

    // Iterate on the previous full pass only. A home win gets a smaller
    // adjustment than the same road win, and 40-point routs are capped.
    let mut ratings = vec![500; resumes.len()];
    for _ in 0..12 {
        ratings = results
            .iter()
            .map(|lines| {
                let sum = lines
                    .iter()
                    .map(|g| {
                        (g.margin - 3 * g.home).clamp(-25, 25) * 15
                            + (ratings[g.opponent] - 500) * 4 / 5
                    })
                    .sum::<i32>();
                (500 + sum / (lines.len().max(1) as i32)).clamp(0, 1000)
            })
            .collect();
    }
    let mut order = (0..resumes.len()).collect::<Vec<_>>();
    order.sort_by_key(|&i| (std::cmp::Reverse(ratings[i]), &resumes[i].program_id));
    let mut rank = vec![0; resumes.len()];
    for (position, i) in order.into_iter().enumerate() {
        rank[i] = position + 1;
    }
    for (i, team) in resumes.iter_mut().enumerate() {
        let mut wins = 0;
        let mut quality = 0;
        let mut bad = 0;
        let mut road_games = 0;
        let mut road_wins = 0;
        let mut strength = 0;
        for result in &results[i] {
            let won = result.margin > 0;
            let q = quadrant(rank[result.opponent], result.home);
            wins += u16::from(won);
            if won {
                quality += match q {
                    1 => 90,
                    2 => 45,
                    3 => 10,
                    _ => 0,
                };
            } else {
                bad += match q {
                    4 => 300,
                    3 => 160,
                    2 => 35,
                    _ => 0,
                };
            }
            if result.home != 1 {
                road_games += 1;
                road_wins += u32::from(won);
            }
            strength += ratings[result.opponent];
        }
        team.wins = wins;
        team.losses = results[i].len() as u16 - wins;
        team.eligible = national_eligible(&team.program_id, season);
        team.adjusted_efficiency = Score::new(ratings[i] as u16)?;
        team.strength_of_schedule = Score::new((strength / results[i].len().max(1) as i32) as u16)?;
        team.quality_wins = Score::new(quality.min(1000))?;
        team.bad_losses = Score::new(bad.min(1000))?;
        team.road_neutral_performance =
            Score::new((1000 * road_wins).checked_div(road_games).unwrap_or(500) as u16)?;
    }
    Ok(())
}
