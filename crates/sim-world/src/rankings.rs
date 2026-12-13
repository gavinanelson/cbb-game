//! Reconstruct any published Monday directly from finals. Never use the
//! destination standings for a past week, even during a multi-week advance.
use sim_models::{GameStatus, PollKind, RankingEntry, RankingsSnapshot, SeasonSnapshot, VenueType};
use sim_postseason::{
    ArchivedGameResult, Score, SheetEvidence, TeamResume, division_one_criteria,
    evaluate_team_sheets, resume_rating,
};
use std::cmp::Reverse;
use std::collections::{BTreeMap, BTreeSet};

pub fn publication_day(day: u16) -> Option<u16> {
    crate::weekly_poll_days(day).0
}

pub struct TeamSheet {
    pub resume: TeamResume,
    pub evidence: SheetEvidence,
    pub conference: [u16; 2],
    pub week: [u16; 2],
}

pub fn season_sheets(season: &SeasonSnapshot, through: u16) -> Vec<TeamSheet> {
    let mut games = Vec::new();
    let mut neutral = BTreeSet::new();
    let mut records = BTreeMap::new();
    for game in season
        .schedule
        .games
        .iter()
        .filter(|g| g.status == GameStatus::Final && g.day <= through.min(season.current_day))
    {
        let result = game.result.as_ref().expect("validated final");
        if game.venue_type == VenueType::Neutral {
            neutral.insert(game.id.clone());
        }
        let home_won = result.home_score > result.away_score;
        for (id, won) in [
            (&game.home_program_id, home_won),
            (&game.away_program_id, !home_won),
        ] {
            let (conference, week) = records.entry(id).or_insert(([0_u16; 2], [0_u16; 2]));
            if game.is_conference_game() {
                conference[usize::from(!won)] += 1;
            }
            if game.day + 7 > through {
                week[usize::from(!won)] += 1;
            }
        }
        games.push(ArchivedGameResult {
            game_id: game.id.clone(),
            home_program_id: game.home_program_id.clone(),
            away_program_id: game.away_program_id.clone(),
            home_score: result.home_score,
            away_score: result.away_score,
            source_fact_id: String::new(),
        });
    }
    let baseline = Score::new(500).unwrap();
    let mut resumes = season
        .conference_formats
        .iter()
        .flat_map(|format| {
            format.member_ids.iter().map(|id| {
                let ([wins, losses], _) = records.get(id).copied().unwrap_or_default();
                TeamResume {
                    program_id: id.clone(),
                    conference_id: format.conference_id.clone(),
                    wins: 0,
                    losses: 0,
                    adjusted_efficiency: baseline,
                    strength_of_schedule: baseline,
                    quality_wins: baseline,
                    bad_losses: baseline,
                    road_neutral_performance: baseline,
                    conference_performance: Score::new(
                        (u32::from(wins) * 1000 / u32::from((wins + losses).max(1))) as u16,
                    )
                    .unwrap(),
                    availability_context: baseline,
                    eligible: true,
                }
            })
        })
        .collect::<Vec<_>>();
    let evidence = evaluate_team_sheets(&mut resumes, &games, &neutral, season.season_year)
        .expect("validated Division I participants and bounded ratings");
    resumes
        .into_iter()
        .zip(evidence)
        .map(|(resume, evidence)| {
            let (conference, week) = records.get(&resume.program_id).copied().unwrap_or_default();
            TeamSheet {
                resume,
                evidence,
                conference,
                week,
            }
        })
        .collect()
}

pub fn weekly_rankings(season: &SeasonSnapshot, monday: u16) -> (RankingsSnapshot, Vec<TeamSheet>) {
    let mut snapshot = season.rankings.clone();
    crate::season_generator::division_one::opening_polls(&mut snapshot, season.season_year)
        .expect("published preseason identities");
    let sheets = season_sheets(season, monday.saturating_sub(1));
    if monday < 168 || sheets.iter().all(|s| s.resume.wins == 0) {
        return (snapshot, sheets);
    }
    let criteria = division_one_criteria();
    for (kind, entries) in &mut snapshot.polls {
        let preseason = entries
            .iter()
            .map(|e| (&e.program_id, 26 - i32::from(e.rank)))
            .collect::<BTreeMap<_, _>>();
        let mut scored = Vec::new();
        for team in &sheets {
            let r = &team.resume;
            if *kind == PollKind::TournamentResume && !r.eligible {
                continue;
            }
            let power = i32::from(r.adjusted_efficiency.value());
            let merit = i32::from(resume_rating(r, &criteria).value());
            let games = i32::from(r.wins + r.losses);
            let record = 1000 * (1 + i32::from(r.wins)) / (games + 2);
            let prior = preseason.get(&r.program_id).copied().unwrap_or(0);
            let recent = i32::from(team.week[0]) - i32::from(team.week[1]);
            // Media reacts faster to this week's results. Coaches lean more
            // on adjusted strength and retain preseason confidence longer.
            let score = match kind {
                PollKind::Media => {
                    (4 * record + 4 * merit + 2 * power) / 10
                        + 15 * recent
                        + prior * (10 - games).max(0)
                }
                PollKind::Coaches => {
                    (3 * record + 2 * merit + 5 * power) / 10
                        + 6 * recent
                        + prior * (14 - games).max(0)
                }
                PollKind::Analytics => power,
                PollKind::TournamentResume => merit,
            };
            let (wins, losses) = if *kind == PollKind::Analytics {
                (0, 0)
            } else {
                (r.wins, r.losses)
            };
            scored.push((Reverse(score), Reverse(wins), losses, &r.program_id));
        }
        scored.sort_unstable();
        let top = scored
            .into_iter()
            .take(25)
            .enumerate()
            .map(|(i, (Reverse(score), _, _, id))| RankingEntry {
                rank: i as u16 + 1,
                program_id: id.clone(),
                score_basis_points: score,
            })
            .collect();
        *entries = top;
    }
    (snapshot, sheets)
}
