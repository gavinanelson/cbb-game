use std::collections::{BTreeMap, BTreeSet};

use sim_models::{ConferenceId, GameId, ProgramId, SeasonId};
use sim_postseason::{
    ArchivedGameResult, CommitteeCriteria, ConferenceAutoBid, ConferenceTournamentBracket,
    ConferenceTournamentFormat, ConferenceTournamentInput, ConferenceTournamentSeed,
    ExplanationFactor, FactKind, HistoricalEntity, HistoryStore, POSTSEASON_SCHEMA_VERSION,
    PostseasonBracket, ProgramSeasonAggregate, Score, SeasonArchiveInput, SelectionInput,
    StoredFact, TeamResume, TournamentGameResult, TournamentStatus,
    apply_conference_tournament_results, apply_tournament_results, archive_season,
    build_conference_tournament, build_national_bracket, build_secondary_bracket,
    ready_conference_games, ready_games, resolved_conference_participants, resolved_participants,
    run_selection, verify_history_digest,
};

#[derive(Debug, Clone, PartialEq, Eq)]
struct ProductionRun {
    history: HistoryStore,
    conference_digests: Vec<String>,
    conference_entrants: BTreeSet<ProgramId>,
    automatic_bids: Vec<ConferenceAutoBid>,
    national_field: BTreeSet<ProgramId>,
    secondary_field: BTreeSet<ProgramId>,
}

#[test]
fn generated_364_program_universe_completes_and_archives_exactly() {
    let first = run_production_universe();
    let replay = run_production_universe();
    assert_eq!(first, replay, "same generated state replays byte-exactly");
    assert_eq!(first.conference_digests.len(), 28);
    assert_eq!(first.conference_entrants.len(), 364);
    assert_eq!(first.automatic_bids.len(), 28);
    assert_eq!(
        first
            .automatic_bids
            .iter()
            .map(|bid| &bid.conference_id)
            .collect::<BTreeSet<_>>()
            .len(),
        28
    );
    assert_eq!(
        first
            .automatic_bids
            .iter()
            .map(|bid| &bid.champion_id)
            .collect::<BTreeSet<_>>()
            .len(),
        28
    );
    assert_eq!(first.national_field.len(), 76);
    assert_eq!(first.secondary_field.len(), 64);
    assert!(first.national_field.is_disjoint(&first.secondary_field));
    assert!(verify_history_digest(&first.history));
    assert_eq!(first.history.archives.len(), 1);
    assert_eq!(first.history.archives[0].game_results.len(), 474);
    let witness = blake3::hash(
        &serde_json::to_vec(&(
            &first.history.authoritative_digest,
            &first.conference_digests,
            &first.automatic_bids,
            &first.national_field,
            &first.secondary_field,
        ))
        .expect("serializable production witness"),
    )
    .to_hex()
    .to_string();
    assert_eq!(
        witness,
        "9d445b19720164879b1328b090b6ff4e7defd33d8d0cb48e75c7ce3ed574a24d"
    );
}

fn run_production_universe() -> ProductionRun {
    let world =
        sim_world::create_generated_world(36_428, 2027).expect("production generated universe");
    assert_eq!(world.universe.programs.len(), 364);
    assert_eq!(world.universe.conferences.len(), 28);
    let season_id = SeasonId::new("ssn_00002027").expect("valid season");
    let mut members = BTreeMap::<ConferenceId, Vec<ProgramId>>::new();
    for program in &world.universe.programs {
        members
            .entry(program.conference_id.clone())
            .or_default()
            .push(program.id.clone());
    }
    assert_eq!(members.len(), 28);
    assert!(members.values().all(|programs| programs.len() == 13));

    let mut game_counter = 0_u16;
    let mut archived_games = Vec::new();
    let mut facts = Vec::new();
    let mut conference_digests = Vec::new();
    let mut conference_entrants = BTreeSet::new();
    let mut automatic_bids = Vec::new();
    for (conference_id, programs) in &members {
        let input = ConferenceTournamentInput {
            schema_version: POSTSEASON_SCHEMA_VERSION,
            season_id: season_id.clone(),
            conference_id: conference_id.clone(),
            format: ConferenceTournamentFormat {
                participant_limit: u8::try_from(programs.len()).expect("bounded conference"),
                neutral_site: true,
                automatic_bid: true,
            },
            seeds: programs
                .iter()
                .enumerate()
                .map(|(index, program_id)| ConferenceTournamentSeed {
                    program_id: program_id.clone(),
                    regular_season_rank: u8::try_from(index + 1).expect("bounded seed"),
                    conference_wins: 20_u16
                        .saturating_sub(u16::try_from(index).expect("bounded seed")),
                    conference_losses: u16::try_from(index).expect("bounded seed"),
                    tiebreak_score: score(
                        950_u16.saturating_sub(u16::try_from(index).expect("bounded seed") * 25),
                    ),
                    tiebreak_explanations: vec![ExplanationFactor {
                        code: "standings-tiebreak".to_owned(),
                        impact: 0,
                        summary:
                            "Conference record and configured tiebreakers determine this seed."
                                .to_owned(),
                    }],
                })
                .collect(),
        };
        let bracket = build_conference_tournament(&input).expect("valid conference tournament");
        assert_eq!(
            bracket
                .entrants
                .iter()
                .map(|entrant| &entrant.program_id)
                .collect::<BTreeSet<_>>()
                .len(),
            programs.len()
        );
        for entrant in &bracket.entrants {
            assert!(
                conference_entrants.insert(entrant.program_id.clone()),
                "program cannot appear in two conference fields"
            );
        }
        let completed =
            complete_conference(bracket, &mut game_counter, &mut archived_games, &mut facts);
        conference_digests.push(completed.authoritative_digest.clone());
        let bid = completed
            .automatic_bid
            .clone()
            .expect("configured conference automatic bid");
        facts.push(StoredFact {
            fact_id: bid.source_fact_id.clone(),
            season_id: season_id.clone(),
            kind: FactKind::ConferenceChampion,
            subjects: vec![HistoricalEntity::Program(bid.champion_id.clone())],
            numeric_value: None,
            summary: format!(
                "{} won the {} conference tournament.",
                bid.champion_id, bid.conference_id
            ),
        });
        automatic_bids.push(bid);
    }
    conference_digests.sort();
    automatic_bids.sort_by(|left, right| left.conference_id.cmp(&right.conference_id));

    let resume_order = world
        .universe
        .programs
        .iter()
        .enumerate()
        .map(|(index, program)| {
            let index = u16::try_from(index).expect("bounded program index");
            let strength = 1_000_u16.saturating_sub(index.saturating_mul(2));
            TeamResume {
                program_id: program.id.clone(),
                conference_id: program.conference_id.clone(),
                wins: 34_u16.saturating_sub(index / 16),
                losses: 2 + index / 24,
                adjusted_efficiency: score(strength),
                strength_of_schedule: score(strength.saturating_sub(20)),
                quality_wins: score(strength.saturating_sub(30)),
                bad_losses: score(index.saturating_mul(2).min(1_000)),
                road_neutral_performance: score(strength.saturating_sub(40)),
                conference_performance: score(strength.saturating_sub(10)),
                availability_context: score(700),
                eligible: true,
            }
        })
        .collect::<Vec<_>>();
    let selection = run_selection(&SelectionInput {
        schema_version: POSTSEASON_SCHEMA_VERSION,
        save_seed: world.save_seed.clone(),
        season_id: season_id.clone(),
        national_field_size: 76,
        secondary_field_size: 64,
        criteria: CommitteeCriteria {
            adjusted_efficiency_weight: 250,
            strength_of_schedule_weight: 200,
            quality_wins_weight: 200,
            bad_losses_weight: 100,
            road_neutral_weight: 100,
            conference_performance_weight: 150,
            availability_context_weight: 0,
            include_availability_context: false,
        },
        resumes: resume_order,
        automatic_bids: automatic_bids.clone(),
    })
    .expect("production selection");
    let national_field = selection
        .national_field
        .iter()
        .cloned()
        .collect::<BTreeSet<_>>();
    let secondary_field = selection
        .secondary_field
        .iter()
        .cloned()
        .collect::<BTreeSet<_>>();
    assert!(national_field.is_disjoint(&secondary_field));

    let national = complete_tournament(
        build_national_bracket(&selection).expect("national bracket"),
        &mut game_counter,
        &mut archived_games,
        &mut facts,
    );
    let secondary = complete_tournament(
        build_secondary_bracket(&selection).expect("secondary bracket"),
        &mut game_counter,
        &mut archived_games,
        &mut facts,
    );
    for bracket in [&national, &secondary] {
        let champion = bracket.champion_id.clone().expect("completed champion");
        facts.push(StoredFact {
            fact_id: format!("fact-{:?}-champion", bracket.kind).to_ascii_lowercase(),
            season_id: season_id.clone(),
            kind: FactKind::TournamentChampion,
            subjects: vec![HistoricalEntity::Program(champion.clone())],
            numeric_value: None,
            summary: format!("{champion} won the {:?} tournament.", bracket.kind),
        });
    }
    let expected_aggregates = aggregate(&archived_games);
    let history = archive_season(
        &HistoryStore::default(),
        &SeasonArchiveInput {
            schema_version: POSTSEASON_SCHEMA_VERSION,
            season_id,
            season_year: 2027,
            ruleset_id: world.ruleset.id,
            era: "generated-modern-2027".to_owned(),
            game_results: archived_games,
            expected_aggregates,
            selection,
            national_bracket: national,
            secondary_bracket: secondary,
            awards: Vec::new(),
            record_candidates: Vec::new(),
            facts,
        },
    )
    .expect("production archive provenance reconciles");

    ProductionRun {
        history,
        conference_digests,
        conference_entrants,
        automatic_bids,
        national_field,
        secondary_field,
    }
}

fn complete_conference(
    mut bracket: ConferenceTournamentBracket,
    game_counter: &mut u16,
    archived_games: &mut Vec<ArchivedGameResult>,
    facts: &mut Vec<StoredFact>,
) -> ConferenceTournamentBracket {
    while bracket.status != TournamentStatus::Complete {
        let ready = ready_conference_games(&bracket).expect("ready conference games");
        let results = ready
            .iter()
            .map(|game| {
                let participants = resolved_conference_participants(&bracket, &game.game_id)
                    .expect("valid conference bracket")
                    .expect("ready conference participants");
                make_result(
                    game.game_id.clone(),
                    participants,
                    &bracket.season_id,
                    game_counter,
                    archived_games,
                    facts,
                )
            })
            .collect::<Vec<_>>();
        bracket = apply_conference_tournament_results(&bracket, &results)
            .expect("valid conference results");
    }
    bracket
}

fn complete_tournament(
    mut bracket: PostseasonBracket,
    game_counter: &mut u16,
    archived_games: &mut Vec<ArchivedGameResult>,
    facts: &mut Vec<StoredFact>,
) -> PostseasonBracket {
    while bracket.status != TournamentStatus::Complete {
        let ready = ready_games(&bracket).expect("ready tournament games");
        let results = ready
            .iter()
            .map(|game| {
                let participants = resolved_participants(&bracket, &game.game_id)
                    .expect("valid tournament bracket")
                    .expect("ready tournament participants");
                make_result(
                    game.game_id.clone(),
                    participants,
                    &bracket.season_id,
                    game_counter,
                    archived_games,
                    facts,
                )
            })
            .collect::<Vec<_>>();
        bracket = apply_tournament_results(&bracket, &results).expect("valid tournament results");
    }
    bracket
}

fn make_result(
    bracket_game_id: String,
    participants: [ProgramId; 2],
    season_id: &SeasonId,
    game_counter: &mut u16,
    archived_games: &mut Vec<ArchivedGameResult>,
    facts: &mut Vec<StoredFact>,
) -> TournamentGameResult {
    *game_counter += 1;
    let source_game_id = GameId::new(format!("gam_{game_counter:08}")).expect("valid game ID");
    let fact_id = format!("fact-game-{game_counter:08}");
    let (winner, loser, home_won) = if participants[0] < participants[1] {
        (participants[0].clone(), participants[1].clone(), true)
    } else {
        (participants[1].clone(), participants[0].clone(), false)
    };
    archived_games.push(ArchivedGameResult {
        game_id: source_game_id.clone(),
        home_program_id: participants[0].clone(),
        away_program_id: participants[1].clone(),
        home_score: if home_won { 80 } else { 70 },
        away_score: if home_won { 70 } else { 80 },
        source_fact_id: fact_id.clone(),
    });
    facts.push(StoredFact {
        fact_id: fact_id.clone(),
        season_id: season_id.clone(),
        kind: FactKind::GameResult,
        subjects: vec![
            HistoricalEntity::Program(participants[0].clone()),
            HistoricalEntity::Program(participants[1].clone()),
        ],
        numeric_value: Some(10),
        summary: format!("{winner} defeated {loser} 80-70."),
    });
    TournamentGameResult {
        game_id: bracket_game_id,
        winner_id: winner,
        loser_id: loser,
        winner_score: 80,
        loser_score: 70,
        source_game_id,
        fact_id,
    }
}

fn aggregate(games: &[ArchivedGameResult]) -> Vec<ProgramSeasonAggregate> {
    let mut aggregates = BTreeMap::<ProgramId, ProgramSeasonAggregate>::new();
    for game in games {
        let home_won = game.home_score > game.away_score;
        let home = aggregates
            .entry(game.home_program_id.clone())
            .or_insert_with(|| ProgramSeasonAggregate {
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
        let away = aggregates
            .entry(game.away_program_id.clone())
            .or_insert_with(|| ProgramSeasonAggregate {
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
    aggregates.into_values().collect()
}

fn score(value: u16) -> Score {
    Score::new(value).expect("bounded score")
}
