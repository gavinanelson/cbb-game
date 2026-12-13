use std::collections::BTreeMap;

use sim_models::{GameId, ProgramId, SeasonSnapshot, WorldSnapshot};
use sim_postseason::{
    ArchivedGameResult, CommitteeCriteria, ConferenceAutoBid, FactKind, HistoricalEntity,
    POSTSEASON_SCHEMA_VERSION, PostseasonBracket, ProgramSeasonAggregate, Score,
    SeasonArchiveInput, SelectionInput, SelectionSnapshot, StoredFact, TeamResume,
    TournamentGameResult, TournamentKind, TournamentStatus, apply_tournament_results,
    build_national_bracket, build_secondary_bracket, ready_games, resolved_participants,
    run_selection,
};

use crate::SoakError;

pub(crate) struct CompletedPostseason {
    pub selection: SelectionSnapshot,
    pub national: PostseasonBracket,
    pub secondary: PostseasonBracket,
    pub games: Vec<ArchivedGameResult>,
    pub facts: Vec<StoredFact>,
}

pub(crate) fn build_completed_postseason(
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    year_index: u16,
) -> Result<CompletedPostseason, SoakError> {
    let (selection_input, mut facts) = selection_input(world, season)?;
    let selection = run_selection(&selection_input)?;
    let national = build_national_bracket(&selection)?;
    let secondary = build_secondary_bracket(&selection)?;
    let mut game_counter = 0_u16;
    let (national, mut national_games, mut national_facts) =
        complete_bracket(national, year_index, &mut game_counter)?;
    let (secondary, mut secondary_games, mut secondary_facts) =
        complete_bracket(secondary, year_index, &mut game_counter)?;
    national_games.append(&mut secondary_games);
    facts.append(&mut national_facts);
    facts.append(&mut secondary_facts);
    for bracket in [&national, &secondary] {
        let champion = bracket.champion_id.clone().ok_or_else(|| {
            SoakError::Invariant("completed postseason bracket has no champion".to_owned())
        })?;
        let tournament = match bracket.kind {
            TournamentKind::National => "national",
            TournamentKind::Secondary => "secondary",
        };
        facts.push(StoredFact {
            fact_id: format!("fact-{tournament}-{year_index:02}-champion"),
            season_id: season.season_id.clone(),
            kind: FactKind::TournamentChampion,
            subjects: vec![HistoricalEntity::Program(champion.clone())],
            numeric_value: None,
            summary: format!("{champion} won the {tournament} tournament."),
        });
    }
    Ok(CompletedPostseason {
        selection,
        national,
        secondary,
        games: national_games,
        facts,
    })
}

pub(crate) fn archive_input(
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    postseason: CompletedPostseason,
    mut regular_games: Vec<ArchivedGameResult>,
    mut regular_facts: Vec<StoredFact>,
) -> SeasonArchiveInput {
    regular_games.extend(postseason.games);
    regular_facts.extend(postseason.facts);
    regular_games.sort_by(|left, right| left.game_id.cmp(&right.game_id));
    regular_facts.sort_by(|left, right| left.fact_id.cmp(&right.fact_id));
    let expected_aggregates = aggregate_games(&regular_games);
    SeasonArchiveInput {
        schema_version: POSTSEASON_SCHEMA_VERSION,
        season_id: season.season_id.clone(),
        season_year: season.season_year,
        ruleset_id: world.ruleset.id.clone(),
        era: "Generated ruleset v1".to_owned(),
        game_results: regular_games,
        expected_aggregates,
        selection: postseason.selection,
        national_bracket: postseason.national,
        secondary_bracket: postseason.secondary,
        awards: Vec::new(),
        record_candidates: Vec::new(),
        facts: regular_facts,
    }
}

pub(crate) fn regular_archive_evidence(
    season: &SeasonSnapshot,
) -> (Vec<ArchivedGameResult>, Vec<StoredFact>) {
    let mut games = Vec::with_capacity(season.schedule.games.len());
    let mut facts = Vec::with_capacity(season.schedule.games.len());
    for game in &season.schedule.games {
        let result = game
            .result
            .as_ref()
            .expect("final audited season has every scheduled result");
        let fact_id = format!("fact-regular-{}", game.id.as_str());
        games.push(ArchivedGameResult {
            game_id: game.id.clone(),
            home_program_id: game.home_program_id.clone(),
            away_program_id: game.away_program_id.clone(),
            home_score: result.home_score,
            away_score: result.away_score,
            source_fact_id: fact_id.clone(),
        });
        facts.push(StoredFact {
            fact_id,
            season_id: season.season_id.clone(),
            kind: FactKind::GameResult,
            subjects: vec![
                HistoricalEntity::Program(game.home_program_id.clone()),
                HistoricalEntity::Program(game.away_program_id.clone()),
            ],
            numeric_value: Some(
                (i64::from(result.home_score) - i64::from(result.away_score)).abs(),
            ),
            summary: format!(
                "{} and {} completed {} with a {}-{} final.",
                game.home_program_id,
                game.away_program_id,
                game.id,
                result.home_score,
                result.away_score
            ),
        });
    }
    (games, facts)
}

pub(crate) fn aggregate_games(games: &[ArchivedGameResult]) -> Vec<ProgramSeasonAggregate> {
    let mut by_program = BTreeMap::<ProgramId, ProgramSeasonAggregate>::new();
    for game in games {
        let home_won = game.home_score > game.away_score;
        let home =
            by_program
                .entry(game.home_program_id.clone())
                .or_insert(ProgramSeasonAggregate {
                    program_id: game.home_program_id.clone(),
                    wins: 0,
                    losses: 0,
                    points_for: 0,
                    points_against: 0,
                });
        home.wins += u16::from(home_won);
        home.losses += u16::from(!home_won);
        home.points_for += u32::from(game.home_score);
        home.points_against += u32::from(game.away_score);
        let away =
            by_program
                .entry(game.away_program_id.clone())
                .or_insert(ProgramSeasonAggregate {
                    program_id: game.away_program_id.clone(),
                    wins: 0,
                    losses: 0,
                    points_for: 0,
                    points_against: 0,
                });
        away.wins += u16::from(!home_won);
        away.losses += u16::from(home_won);
        away.points_for += u32::from(game.away_score);
        away.points_against += u32::from(game.home_score);
    }
    by_program.into_values().collect()
}

fn selection_input(
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
) -> Result<(SelectionInput, Vec<StoredFact>), SoakError> {
    let standings = season
        .standings
        .entries
        .iter()
        .map(|standing| (standing.program_id.clone(), standing))
        .collect::<BTreeMap<_, _>>();
    let programs = world
        .universe
        .programs
        .iter()
        .map(|program| (program.id.clone(), program))
        .collect::<BTreeMap<_, _>>();
    let resumes = world
        .universe
        .programs
        .iter()
        .map(|program| {
            let standing = standings
                .get(&program.id)
                .expect("validated season has one standing per program");
            let total = standing.wins.saturating_add(standing.losses).max(1);
            let win_rate = u32::from(standing.wins) * 1_000 / u32::from(total);
            let differential = standing.point_differential().clamp(-500, 500) + 500;
            Ok(TeamResume {
                program_id: program.id.clone(),
                conference_id: program.conference_id.clone(),
                wins: standing.wins,
                losses: standing.losses,
                adjusted_efficiency: score(u16::try_from(differential).unwrap_or(500))?,
                strength_of_schedule: score(600)?,
                quality_wins: score(u16::try_from(win_rate).unwrap_or(1_000))?,
                bad_losses: score(1_000_u16.saturating_sub(standing.losses.saturating_mul(25)))?,
                road_neutral_performance: score(u16::try_from(win_rate).unwrap_or(1_000))?,
                conference_performance: score(
                    standing.conference_wins.saturating_mul(1_000)
                        / standing
                            .conference_wins
                            .saturating_add(standing.conference_losses)
                            .max(1),
                )?,
                availability_context: score(500)?,
                eligible: true,
            })
        })
        .collect::<Result<Vec<_>, SoakError>>()?;

    let mut facts = Vec::new();
    let automatic_bids = world
        .universe
        .conferences
        .iter()
        .map(|conference| {
            let champion = sim_world::conference_standings(season, &conference.id)
                .into_iter()
                .next()
                .expect("generated conference has members");
            let fact_id = format!("fact-auto-{}", conference.id.as_str());
            facts.push(StoredFact {
                fact_id: fact_id.clone(),
                season_id: season.season_id.clone(),
                kind: FactKind::ConferenceChampion,
                subjects: vec![HistoricalEntity::Program(champion.program_id.clone())],
                numeric_value: None,
                summary: format!(
                    "{} won the {} automatic bid.",
                    programs
                        .get(&champion.program_id)
                        .expect("champion program exists")
                        .display_name,
                    conference.display_name
                ),
            });
            ConferenceAutoBid {
                conference_id: conference.id.clone(),
                champion_id: champion.program_id.clone(),
                source_fact_id: fact_id,
            }
        })
        .collect();
    Ok((
        SelectionInput {
            schema_version: POSTSEASON_SCHEMA_VERSION,
            save_seed: world.save_seed.clone(),
            season_id: season.season_id.clone(),
            national_field_size: 68,
            secondary_field_size: 32,
            criteria: CommitteeCriteria {
                adjusted_efficiency_weight: 250,
                strength_of_schedule_weight: 150,
                quality_wins_weight: 200,
                bad_losses_weight: 100,
                road_neutral_weight: 100,
                conference_performance_weight: 200,
                availability_context_weight: 0,
                include_availability_context: false,
            },
            resumes,
            automatic_bids,
        },
        facts,
    ))
}

fn complete_bracket(
    mut bracket: PostseasonBracket,
    year_index: u16,
    game_counter: &mut u16,
) -> Result<(PostseasonBracket, Vec<ArchivedGameResult>, Vec<StoredFact>), SoakError> {
    let mut games = Vec::new();
    let mut facts = Vec::new();
    while bracket.status != TournamentStatus::Complete {
        let ready = ready_games(&bracket)?;
        if ready.is_empty() {
            return Err(SoakError::Invariant(
                "postseason bracket has no resolvable game".to_owned(),
            ));
        }
        let results = ready
            .iter()
            .map(|game| {
                *game_counter = game_counter.saturating_add(1);
                let participants = resolved_participants(&bracket, &game.game_id)?
                    .ok_or_else(|| SoakError::Invariant("ready game has no teams".to_owned()))?;
                let (winner, loser, home_won) = if participants[0] < participants[1] {
                    (participants[0].clone(), participants[1].clone(), true)
                } else {
                    (participants[1].clone(), participants[0].clone(), false)
                };
                let source_game_id =
                    GameId::new(format!("gam_ps{year_index:02}{:06}", *game_counter))?;
                let fact_id = format!(
                    "fact-{}-{year_index:02}-{:04}",
                    match bracket.kind {
                        TournamentKind::National => "national",
                        TournamentKind::Secondary => "secondary",
                    },
                    *game_counter
                );
                games.push(ArchivedGameResult {
                    game_id: source_game_id.clone(),
                    home_program_id: participants[0].clone(),
                    away_program_id: participants[1].clone(),
                    home_score: if home_won { 80 } else { 70 },
                    away_score: if home_won { 70 } else { 80 },
                    source_fact_id: fact_id.clone(),
                });
                facts.push(StoredFact {
                    fact_id: fact_id.clone(),
                    season_id: bracket.season_id.clone(),
                    kind: FactKind::GameResult,
                    subjects: vec![
                        HistoricalEntity::Program(participants[0].clone()),
                        HistoricalEntity::Program(participants[1].clone()),
                    ],
                    numeric_value: Some(10),
                    summary: format!("{winner} defeated {loser} 80-70."),
                });
                Ok(TournamentGameResult {
                    game_id: game.game_id.clone(),
                    winner_id: winner,
                    loser_id: loser,
                    winner_score: 80,
                    loser_score: 70,
                    source_game_id,
                    fact_id,
                })
            })
            .collect::<Result<Vec<_>, SoakError>>()?;
        bracket = apply_tournament_results(&bracket, &results)?;
    }
    Ok((bracket, games, facts))
}

fn score(value: u16) -> Result<Score, SoakError> {
    Ok(Score::new(value.min(Score::MAX))?)
}
