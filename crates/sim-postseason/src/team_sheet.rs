//! A deterministic analogue of the committee's team sheets. NET's exact
//! formula is not public. Estimate opponent strength from the dynasty's own
//! results, then use the men's location-specific quadrant boundaries.
use std::collections::{BTreeMap, BTreeSet};

use crate::{ArchivedGameResult, CommitteeCriteria, PostseasonError, Score, TeamResume};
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

/// Context for the rendered team sheet. Each pair is [wins, losses].
#[derive(Clone, Debug, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetEvidence {
    pub quadrants: [[u16; 2]; 4],
    pub away_neutral: [u16; 2],
    pub power_rank: usize,
    pub schedule_rank: usize,
    pub bubble_tenths: i32,
}

pub fn division_one_criteria() -> CommitteeCriteria {
    CommitteeCriteria {
        adjusted_efficiency_weight: 200,
        strength_of_schedule_weight: 150,
        quality_wins_weight: 400,
        bad_losses_weight: 100,
        road_neutral_weight: 100,
        conference_performance_weight: 50,
        availability_context_weight: 0,
        include_availability_context: false,
    }
}

pub fn update_team_sheets(
    resumes: &mut [TeamResume],
    games: &[ArchivedGameResult],
    neutral: &BTreeSet<GameId>,
    season: u16,
) -> Result<(), PostseasonError> {
    evaluate_team_sheets(resumes, games, neutral, season).map(drop)
}

pub fn evaluate_team_sheets(
    resumes: &mut [TeamResume],
    games: &[ArchivedGameResult],
    neutral: &BTreeSet<GameId>,
    season: u16,
) -> Result<Vec<SheetEvidence>, PostseasonError> {
    if resumes.is_empty() {
        return Ok(Vec::new());
    }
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
                (500 + sum / (lines.len() as i32 + 2)).clamp(0, 1000)
            })
            .collect();
    }
    let mut order = (0..resumes.len()).collect::<Vec<_>>();
    order.sort_by_key(|&i| (std::cmp::Reverse(ratings[i]), &resumes[i].program_id));
    let mut rank = vec![0; resumes.len()];
    for (position, i) in order.into_iter().enumerate() {
        rank[i] = position + 1;
    }
    // Estimate an at-large contender by the strength at the national cut.
    // One point of spread is 15 rating units. The smooth probability curve
    // has even odds at zero and about 76% at a ten-point advantage.
    let bubble = ratings[rank.iter().position(|&r| r == 52).unwrap_or(0)];
    let mut evidence = vec![SheetEvidence::default(); resumes.len()];
    for (i, team) in resumes.iter_mut().enumerate() {
        let sheet = &mut evidence[i];
        sheet.power_rank = rank[i];
        let mut above = 0;
        let mut wins = 0;
        let mut quality = 0_i32;
        let mut bad = 0;
        let mut road_games = 0;
        let mut road_wins = 0;
        let mut strength = 0;
        for result in &results[i] {
            let won = result.margin > 0;
            let q = quadrant(rank[result.opponent], result.home);
            sheet.quadrants[q - 1][usize::from(!won)] += 1;
            let spread = bubble - ratings[result.opponent] + 45 * result.home;
            let expected = 500 + 500 * spread / (150 + spread.abs());
            above += 1000 * i32::from(won) - expected;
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
                sheet.away_neutral[usize::from(!won)] += 1;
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
        sheet.bubble_tenths = above / 100;
        // Blend quality wins with wins above expectation. This rewards a
        // difficult win even when it falls just outside a quadrant boundary.
        team.quality_wins =
            Score::new(((quality.min(1000) + 2 * (500 + above / 16).clamp(0, 1000)) / 3) as u16)?;
        team.bad_losses = Score::new(bad.min(1000))?;
        team.road_neutral_performance =
            Score::new((1000 * road_wins).checked_div(road_games).unwrap_or(500) as u16)?;
    }
    let mut order = (0..resumes.len()).collect::<Vec<_>>();
    order.sort_by_key(|&i| {
        (
            std::cmp::Reverse(resumes[i].strength_of_schedule),
            &resumes[i].program_id,
        )
    });
    for (position, index) in order.into_iter().enumerate() {
        evidence[index].schedule_rank = position + 1;
    }
    Ok(evidence)
}

#[cfg(test)]
mod tests {
    use super::quadrant;

    #[test]
    fn mens_quadrants_include_each_venue_boundary() {
        for (venue, limits) in [
            (1, [30, 75, 160]),
            (0, [50, 100, 200]),
            (-1, [75, 135, 240]),
        ] {
            for (i, limit) in limits.into_iter().enumerate() {
                assert_eq!(quadrant(limit, venue), i + 1);
                assert_eq!(quadrant(limit + 1, venue), i + 2);
            }
        }
    }
}
