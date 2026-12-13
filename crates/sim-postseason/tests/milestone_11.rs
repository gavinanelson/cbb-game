use std::collections::{BTreeMap, BTreeSet};

use sim_models::{CoachId, ConferenceId, GameId, PlayerId, ProgramId, RulesetId, SeasonId};
use sim_postseason::{
    ArchivedGameResult, AwardBallot, AwardCandidate, AwardKind, CommitteeCriteria,
    ConferenceAutoBid, FactKind, HistoricalEntity, HistoryQuery, HistoryStore,
    POSTSEASON_SCHEMA_VERSION, PostseasonBracket, ProgramSeasonAggregate, RecordCandidate,
    RecordScope, Region, Score, SeasonArchiveInput, SelectionInput, SelectionStatus, StoredFact,
    TeamResume, TournamentGameResult, TournamentKind, TournamentStatus, apply_tournament_results,
    archive_season, begin_next_season, bracket_digest, build_national_bracket,
    build_secondary_bracket, history_digest, ready_games, resolved_participants, run_selection,
    search_history, season_archive_digest, select_awards, validate_bracket, validate_news_items,
    verify_bracket_digest, verify_history_digest, verify_rollover_digest,
    verify_season_archive_digest, verify_selection_digest,
};

fn score(value: u16) -> Score {
    Score::new(value).expect("bounded score")
}

fn program(index: u16) -> ProgramId {
    ProgramId::new(format!("prg_{index:08}")).expect("valid program ID")
}

fn conference(index: u16) -> ConferenceId {
    ConferenceId::new(format!("cnf_{index:08}")).expect("valid conference ID")
}

fn player(index: u16) -> PlayerId {
    PlayerId::new(format!("ply_{index:08}")).expect("valid player ID")
}

fn coach(index: u16) -> CoachId {
    CoachId::new(format!("coa_{index:08}")).expect("valid coach ID")
}

fn season(index: u16) -> SeasonId {
    SeasonId::new(format!("ssn_{index:08}")).expect("valid season ID")
}

fn ruleset(index: u16) -> RulesetId {
    RulesetId::new(format!("rul_{index:08}")).expect("valid ruleset ID")
}

fn selection_input(seed: u64) -> SelectionInput {
    let resumes = (0..120)
        .map(|index| {
            let strength = 950_u16.saturating_sub(index * 5);
            TeamResume {
                program_id: program(index),
                conference_id: conference(index % 32),
                wins: 31_u16.saturating_sub(index / 6),
                losses: 3 + index / 8,
                adjusted_efficiency: score(strength),
                strength_of_schedule: score(strength.saturating_sub(20)),
                quality_wins: score(strength.saturating_sub(30)),
                bad_losses: score(40 + index * 4),
                road_neutral_performance: score(strength.saturating_sub(40)),
                conference_performance: score(strength.saturating_sub(10)),
                availability_context: score(700),
                eligible: true,
            }
        })
        .collect();
    let automatic_bids = (0..32)
        .map(|conference_index| ConferenceAutoBid {
            conference_id: conference(conference_index),
            champion_id: program(64 + conference_index),
            source_fact_id: format!("fact-auto-{conference_index:02}"),
        })
        .collect();
    SelectionInput {
        schema_version: POSTSEASON_SCHEMA_VERSION,
        save_seed: seed.to_string(),
        season_id: season(2026),
        national_field_size: 68,
        secondary_field_size: 32,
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
        resumes,
        automatic_bids,
    }
}

fn complete_bracket(
    mut bracket: PostseasonBracket,
    game_counter: &mut u16,
) -> (PostseasonBracket, Vec<ArchivedGameResult>, Vec<StoredFact>) {
    let mut games = Vec::new();
    let mut facts = Vec::new();
    while bracket.status != TournamentStatus::Complete {
        let ready = ready_games(&bracket).expect("valid ready games");
        assert!(!ready.is_empty());
        let results = ready
            .iter()
            .map(|game| {
                *game_counter += 1;
                let participants = resolved_participants(&bracket, &game.game_id)
                    .expect("valid bracket")
                    .expect("ready participants");
                let (winner, loser, home_won) = if participants[0] < participants[1] {
                    (participants[0].clone(), participants[1].clone(), true)
                } else {
                    (participants[1].clone(), participants[0].clone(), false)
                };
                let source_game_id =
                    GameId::new(format!("gam_{:08}", *game_counter)).expect("valid game ID");
                let fact_id = format!(
                    "fact-{}-{:04}",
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
                TournamentGameResult {
                    game_id: game.game_id.clone(),
                    winner_id: winner,
                    loser_id: loser,
                    winner_score: 80,
                    loser_score: 70,
                    source_game_id,
                    fact_id,
                }
            })
            .collect::<Vec<_>>();
        bracket = apply_tournament_results(&bracket, &results).expect("valid result batch");
    }
    (bracket, games, facts)
}

fn aggregate(games: &[ArchivedGameResult]) -> Vec<ProgramSeasonAggregate> {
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

fn award_candidate(
    subject: HistoricalEntity,
    production: u16,
    defense: u16,
    freshman: bool,
    fact_id: &str,
) -> AwardCandidate {
    AwardCandidate {
        subject,
        production: score(production),
        efficiency: score(production.saturating_sub(20)),
        team_success: score(850),
        role: score(900),
        defense: score(defense),
        reputation: score(700),
        eligible_freshman: freshman,
        supporting_fact_ids: vec![fact_id.to_owned()],
    }
}

struct CanonicalSeason {
    selection: sim_postseason::SelectionSnapshot,
    national: PostseasonBracket,
    secondary: PostseasonBracket,
    games: Vec<ArchivedGameResult>,
    facts: Vec<StoredFact>,
}

fn canonical_season() -> CanonicalSeason {
    let selection = run_selection(&selection_input(99_001)).expect("valid selection");
    let national = build_national_bracket(&selection).expect("valid national bracket");
    let secondary = build_secondary_bracket(&selection).expect("valid secondary bracket");
    let mut game_counter = 0;
    let (national, mut national_games, mut national_facts) =
        complete_bracket(national, &mut game_counter);
    let (secondary, mut secondary_games, mut secondary_facts) =
        complete_bracket(secondary, &mut game_counter);
    national_games.append(&mut secondary_games);
    national_facts.append(&mut secondary_facts);
    national_facts.extend(selection.automatic_bids.iter().map(|bid| StoredFact {
        fact_id: bid.source_fact_id.clone(),
        season_id: selection.season_id.clone(),
        kind: FactKind::ConferenceChampion,
        subjects: vec![HistoricalEntity::Program(bid.champion_id.clone())],
        numeric_value: None,
        summary: format!(
            "{} won the {} conference tournament.",
            bid.champion_id, bid.conference_id
        ),
    }));
    CanonicalSeason {
        selection,
        national,
        secondary,
        games: national_games,
        facts: national_facts,
    }
}

#[test]
fn selection_is_explainable_and_bubble_snapshots_are_stable() {
    let selection = run_selection(&selection_input(99_001)).expect("valid selection");
    assert!(verify_selection_digest(&selection));
    assert_eq!(
        selection.authoritative_digest,
        "4332b9f72a4770643223a1a1f9f1b222b533ee1826e0495313dafd48f43d4fc0"
    );
    assert_eq!(selection.national_field.len(), 68);
    assert_eq!(selection.secondary_field.len(), 32);
    assert_eq!(
        selection
            .national_field
            .iter()
            .collect::<BTreeSet<_>>()
            .len(),
        68
    );
    assert_eq!(
        selection.last_four_in,
        vec![program(32), program(33), program(34), program(35)]
    );
    assert_eq!(
        selection.first_four_out,
        vec![program(36), program(37), program(38), program(39)]
    );
    let bubble = selection
        .decisions
        .iter()
        .find(|decision| decision.program_id == program(35))
        .expect("bubble decision");
    assert_eq!(bubble.status, SelectionStatus::AtLarge);
    assert_eq!(bubble.explanations.len(), 4);
    assert!(
        bubble
            .explanations
            .iter()
            .any(|factor| factor.code == "resume-weakness")
    );
}

#[test]
fn bracket_graphs_have_no_duplicate_or_orphan_slots_and_progress_idempotently() {
    let fixture = canonical_season();
    assert_eq!(fixture.national.entrants.len(), 68);
    assert_eq!(fixture.national.games.len(), 67);
    assert_eq!(
        fixture
            .national
            .games
            .iter()
            .filter(|game| game.round == sim_postseason::TournamentRound::FirstFour)
            .count(),
        4
    );
    assert_eq!(fixture.secondary.entrants.len(), 32);
    assert_eq!(fixture.secondary.games.len(), 31);
    assert_eq!(fixture.national.status, TournamentStatus::Complete);
    assert_eq!(fixture.secondary.status, TournamentStatus::Complete);
    validate_bracket(&fixture.national).expect("valid national bracket");
    validate_bracket(&fixture.secondary).expect("valid secondary bracket");
    assert!(verify_bracket_digest(&fixture.national));
    assert!(verify_bracket_digest(&fixture.secondary));
    assert_eq!(
        fixture.national.authoritative_digest,
        "3bf4a6c3c72acf8f3ebfb2ab25e1d111e93b48fd539c0b3336c9c9d62914ffef"
    );
    assert_eq!(
        fixture.secondary.authoritative_digest,
        "5e1eaaa870609750a8db9e877eac7714ca8c7cdf88763724590432181011d01e"
    );
    assert_eq!(fixture.national.champion_id, Some(program(0)));
    assert_eq!(fixture.secondary.champion_id, Some(program(36)));
    for region in Region::ALL {
        for (left_seed, right_seed) in [
            (1, 16),
            (2, 15),
            (3, 14),
            (4, 13),
            (5, 12),
            (6, 11),
            (7, 10),
            (8, 9),
        ] {
            let left = fixture
                .national
                .entrants
                .iter()
                .filter(|entrant| entrant.region == region && entrant.seed_line == left_seed)
                .map(|entrant| &entrant.conference_id)
                .collect::<BTreeSet<_>>();
            let right = fixture
                .national
                .entrants
                .iter()
                .filter(|entrant| entrant.region == region && entrant.seed_line == right_seed)
                .map(|entrant| &entrant.conference_id)
                .collect::<BTreeSet<_>>();
            assert!(left.is_disjoint(&right));
        }
    }

    let all_results = fixture
        .national
        .games
        .iter()
        .filter_map(|game| game.result.clone())
        .collect::<Vec<_>>();
    let idempotent =
        apply_tournament_results(&fixture.national, &all_results).expect("idempotent results");
    assert_eq!(idempotent, fixture.national);
    assert_eq!(
        bracket_digest(&idempotent).expect("serializable bracket"),
        fixture.national.authoritative_digest
    );
}

#[test]
fn full_postseason_awards_records_archive_news_and_rollover_reconcile() {
    let mut fixture = canonical_season();
    let season_id = season(2026);
    let poy_fact = StoredFact {
        fact_id: "fact-player-production".to_owned(),
        season_id: season_id.clone(),
        kind: FactKind::Milestone,
        subjects: vec![HistoricalEntity::Player(player(1))],
        numeric_value: Some(900),
        summary: "Player 1 completed an elite production season.".to_owned(),
    };
    let challenger_fact = StoredFact {
        fact_id: "fact-player-challenger".to_owned(),
        season_id: season_id.clone(),
        kind: FactKind::Milestone,
        subjects: vec![HistoricalEntity::Player(player(2))],
        numeric_value: Some(820),
        summary: "Player 2 completed a strong production season.".to_owned(),
    };
    let coach_fact = StoredFact {
        fact_id: "fact-coach-season".to_owned(),
        season_id: season_id.clone(),
        kind: FactKind::Milestone,
        subjects: vec![HistoricalEntity::Coach(coach(1))],
        numeric_value: Some(880),
        summary: "Coach 1 led a high-success season.".to_owned(),
    };
    fixture.facts.extend([
        poy_fact.clone(),
        challenger_fact.clone(),
        coach_fact.clone(),
    ]);
    let awards = select_awards(
        &[
            AwardBallot {
                award_id: "award-national-player".to_owned(),
                kind: AwardKind::NationalPlayerOfYear,
                winner_count: 1,
                candidates: vec![
                    award_candidate(
                        HistoricalEntity::Player(player(1)),
                        950,
                        650,
                        false,
                        &poy_fact.fact_id,
                    ),
                    award_candidate(
                        HistoricalEntity::Player(player(2)),
                        820,
                        800,
                        false,
                        &challenger_fact.fact_id,
                    ),
                ],
            },
            AwardBallot {
                award_id: "award-coach".to_owned(),
                kind: AwardKind::CoachOfYear,
                winner_count: 1,
                candidates: vec![award_candidate(
                    HistoricalEntity::Coach(coach(1)),
                    800,
                    700,
                    false,
                    &coach_fact.fact_id,
                )],
            },
        ],
        &fixture.facts,
    )
    .expect("valid awards");
    assert_eq!(awards[1].winner, HistoricalEntity::Player(player(1)));
    for award in &awards {
        fixture.facts.push(StoredFact {
            fact_id: format!("fact-award-{}", award.award_id),
            season_id: season_id.clone(),
            kind: FactKind::Award,
            subjects: vec![award.winner.clone()],
            numeric_value: Some(i64::from(award.vote_score.value())),
            summary: format!("{:?} won {:?}.", award.winner, award.kind),
        });
    }
    fixture.facts.push(StoredFact {
        fact_id: "fact-national-champion".to_owned(),
        season_id: season_id.clone(),
        kind: FactKind::TournamentChampion,
        subjects: vec![HistoricalEntity::Program(
            fixture
                .national
                .champion_id
                .clone()
                .expect("national champion"),
        )],
        numeric_value: None,
        summary: format!(
            "{} won the national tournament.",
            fixture.national.champion_id.as_ref().expect("champion")
        ),
    });
    fixture.facts.push(StoredFact {
        fact_id: "fact-secondary-champion".to_owned(),
        season_id: season_id.clone(),
        kind: FactKind::TournamentChampion,
        subjects: vec![HistoricalEntity::Program(
            fixture
                .secondary
                .champion_id
                .clone()
                .expect("secondary champion"),
        )],
        numeric_value: None,
        summary: format!(
            "{} won the secondary tournament.",
            fixture.secondary.champion_id.as_ref().expect("champion")
        ),
    });
    fixture.facts.push(StoredFact {
        fact_id: "fact-record-margin".to_owned(),
        season_id: season_id.clone(),
        kind: FactKind::Record,
        subjects: vec![HistoricalEntity::Program(program(0))],
        numeric_value: Some(10),
        summary: "Program 0 set the postseason victory margin record at 10.".to_owned(),
    });
    let input = SeasonArchiveInput {
        schema_version: POSTSEASON_SCHEMA_VERSION,
        season_id: season_id.clone(),
        season_year: 2026,
        ruleset_id: ruleset(1),
        era: "modern-2026".to_owned(),
        expected_aggregates: aggregate(&fixture.games),
        game_results: fixture.games,
        selection: fixture.selection,
        national_bracket: fixture.national,
        secondary_bracket: fixture.secondary,
        awards,
        record_candidates: vec![RecordCandidate {
            record_id: "record-postseason-margin".to_owned(),
            category: "postseason victory margin".to_owned(),
            scope: RecordScope::National,
            holder: HistoricalEntity::Program(program(0)),
            value: 10,
            higher_is_better: true,
            source_fact_id: "fact-record-margin".to_owned(),
        }],
        facts: fixture.facts,
    };
    let history = archive_season(&HistoryStore::default(), &input).expect("valid archive");
    assert!(verify_history_digest(&history));
    assert_eq!(history.archives.len(), 1);
    assert!(verify_season_archive_digest(&history.archives[0]));
    assert_eq!(history.archives[0].game_results.len(), 98);
    assert_eq!(history.archives[0].records.len(), 1);
    assert!(history.archives[0].news.len() >= 5);
    let archived_record = &history.archives[0].records[0];
    let record_fact = history.archives[0]
        .facts
        .iter()
        .find(|fact| fact.fact_id == archived_record.source_fact_id)
        .expect("record source fact");
    assert!(
        record_fact
            .summary
            .to_ascii_lowercase()
            .contains(&archived_record.category.to_ascii_lowercase())
    );
    assert_eq!(
        history.archives[0].authoritative_digest,
        "ab6c110bb22ba91047ea17d7e8810ff1cac13d6286fca3a240e6405610ca30ba"
    );
    assert_eq!(
        history.authoritative_digest,
        "a4debce2c1d99213550643ddaa13b59062a0ad05e918ae6866775412d95f454e"
    );
    validate_news_items(&history.archives[0].news, &history.archives[0].facts)
        .expect("fact-grounded news");

    let mut re_signed_result_tamper = history.clone();
    let game = &mut re_signed_result_tamper.archives[0].game_results[0];
    let home_program_id = game.home_program_id.clone();
    let away_program_id = game.away_program_id.clone();
    let source_fact_id = game.source_fact_id.clone();
    let home_won = game.home_score > game.away_score;
    if home_won {
        game.home_score += 1;
    } else {
        game.away_score += 1;
    }
    let changed_game = game.clone();
    for aggregate in &mut re_signed_result_tamper.archives[0].aggregates {
        if aggregate.program_id == home_program_id {
            if home_won {
                aggregate.points_for += 1;
            } else {
                aggregate.points_against += 1;
            }
        } else if aggregate.program_id == away_program_id {
            if home_won {
                aggregate.points_against += 1;
            } else {
                aggregate.points_for += 1;
            }
        }
    }
    let fact = re_signed_result_tamper.archives[0]
        .facts
        .iter_mut()
        .find(|fact| fact.fact_id == source_fact_id)
        .expect("game fact");
    fact.numeric_value =
        Some((i64::from(changed_game.home_score) - i64::from(changed_game.away_score)).abs());
    re_signed_result_tamper.archives[0].authoritative_digest =
        season_archive_digest(&re_signed_result_tamper.archives[0])
            .expect("serializable archive tamper");
    re_signed_result_tamper.authoritative_digest =
        history_digest(&re_signed_result_tamper).expect("serializable history tamper");
    assert!(
        search_history(
            &re_signed_result_tamper,
            &HistoryQuery {
                entity: None,
                season_id: None,
                award_kind: None,
                record_scope: None,
                text: None,
            },
        )
        .is_err(),
        "re-signed archive scores must still reconcile to bracket results"
    );

    let mut re_signed_award_tamper = history.clone();
    re_signed_award_tamper.archives[0].awards[0].vote_score = score(
        re_signed_award_tamper.archives[0].awards[0]
            .vote_score
            .value()
            .saturating_add(1),
    );
    re_signed_award_tamper.archives[0].authoritative_digest =
        season_archive_digest(&re_signed_award_tamper.archives[0])
            .expect("serializable award tamper");
    re_signed_award_tamper.authoritative_digest =
        history_digest(&re_signed_award_tamper).expect("serializable history tamper");
    assert!(
        search_history(
            &re_signed_award_tamper,
            &HistoryQuery {
                entity: None,
                season_id: None,
                award_kind: None,
                record_scope: None,
                text: None,
            },
        )
        .is_err(),
        "award vote score must bind its exact award fact"
    );

    let mut re_signed_record_tamper = history.clone();
    re_signed_record_tamper.archives[0].records[0].category =
        "invented postseason category".to_owned();
    re_signed_record_tamper.records[0].category = "invented postseason category".to_owned();
    re_signed_record_tamper.archives[0].authoritative_digest =
        season_archive_digest(&re_signed_record_tamper.archives[0])
            .expect("serializable record tamper");
    re_signed_record_tamper.authoritative_digest =
        history_digest(&re_signed_record_tamper).expect("serializable history tamper");
    assert!(
        search_history(
            &re_signed_record_tamper,
            &HistoryQuery {
                entity: None,
                season_id: None,
                award_kind: None,
                record_scope: None,
                text: None,
            },
        )
        .is_err(),
        "record category must remain grounded in its source fact"
    );

    let idempotent = archive_season(&history, &input).expect("idempotent archive");
    assert_eq!(idempotent, history);
    let mut conflicting = input.clone();
    conflicting.era = "different-era".to_owned();
    assert!(archive_season(&history, &conflicting).is_err());

    let rollover = begin_next_season(&history, season(2027), 2027).expect("valid rollover");
    assert!(verify_rollover_digest(&rollover));
    assert_eq!(rollover.archived_season_count, 1);
    assert_eq!(rollover.history_digest, history.authoritative_digest);
    assert_eq!(rollover.defending_national_champion, program(0));
    assert_eq!(
        rollover.authoritative_digest,
        "c451bdd2439fdcf5a7390f673f297bf42df1950db3349cfa15eb39bcffb151c5"
    );
    assert_eq!(
        begin_next_season(&history, season(2027), 2027).expect("repeatable rollover"),
        rollover
    );
    assert!(begin_next_season(&history, season(2026), 2027).is_err());

    let champion_hits = search_history(
        &history,
        &HistoryQuery {
            entity: Some(HistoricalEntity::Program(program(0))),
            season_id: None,
            award_kind: None,
            record_scope: None,
            text: None,
        },
    )
    .expect("searchable program history");
    assert!(!champion_hits.is_empty());
    let award_hits = search_history(
        &history,
        &HistoryQuery {
            entity: Some(HistoricalEntity::Player(player(1))),
            season_id: Some(season_id),
            award_kind: Some(AwardKind::NationalPlayerOfYear),
            record_scope: None,
            text: None,
        },
    )
    .expect("searchable award history");
    assert_eq!(award_hits.len(), 1);

    let mut invented = history.archives[0].news.clone();
    invented[0].claims[0].text = "An unsupported motive was invented.".to_owned();
    assert!(validate_news_items(&invented, &history.archives[0].facts).is_err());
    let mut invented_headline = history.archives[0].news.clone();
    invented_headline[0].headline = "Unsupported headline claim.".to_owned();
    assert!(validate_news_items(&invented_headline, &history.archives[0].facts).is_err());

    let mut bad_aggregates = input.clone();
    bad_aggregates.expected_aggregates[0].wins += 1;
    assert!(archive_season(&HistoryStore::default(), &bad_aggregates).is_err());

    let mut missing_bid_provenance = input.clone();
    let bid_fact = missing_bid_provenance.selection.automatic_bids[0]
        .source_fact_id
        .clone();
    missing_bid_provenance
        .facts
        .retain(|fact| fact.fact_id != bid_fact);
    assert!(archive_season(&HistoryStore::default(), &missing_bid_provenance).is_err());

    let mut re_signed_seed_mismatch = input.clone();
    re_signed_seed_mismatch.national_bracket.entrants[0].overall_rank += 1;
    re_signed_seed_mismatch
        .national_bracket
        .authoritative_digest = bracket_digest(&re_signed_seed_mismatch.national_bracket)
        .expect("serializable bracket tamper");
    assert!(archive_season(&HistoryStore::default(), &re_signed_seed_mismatch).is_err());

    let mut unsupported_award = input.clone();
    let production_fact = unsupported_award
        .facts
        .iter_mut()
        .find(|fact| fact.fact_id == "fact-player-production")
        .expect("award support fact");
    production_fact.subjects = vec![HistoricalEntity::Player(player(99))];
    assert!(archive_season(&HistoryStore::default(), &unsupported_award).is_err());

    let mut duplicate_game_provenance = input.clone();
    duplicate_game_provenance.game_results[1].source_fact_id = duplicate_game_provenance
        .game_results[0]
        .source_fact_id
        .clone();
    assert!(archive_season(&HistoryStore::default(), &duplicate_game_provenance).is_err());

    let mut duplicate_record_provenance = input.clone();
    duplicate_record_provenance
        .record_candidates
        .push(RecordCandidate {
            record_id: "record-postseason-margin-copy".to_owned(),
            category: "postseason victory margin copy".to_owned(),
            scope: RecordScope::Program,
            holder: HistoricalEntity::Program(program(0)),
            value: 10,
            higher_is_better: true,
            source_fact_id: "fact-record-margin".to_owned(),
        });
    assert!(archive_season(&HistoryStore::default(), &duplicate_record_provenance).is_err());

    let mut unsupported_record = input;
    let record_fact = unsupported_record
        .facts
        .iter_mut()
        .find(|fact| fact.fact_id == "fact-record-margin")
        .expect("record support fact");
    record_fact.subjects = vec![HistoricalEntity::Program(program(99))];
    assert!(archive_season(&HistoryStore::default(), &unsupported_record).is_err());
}

#[test]
fn bracket_and_selection_invariants_hold_across_representative_seeds() {
    let mut digests = BTreeSet::new();
    for seed in [0, 1, 7, 42, 9_999, u64::MAX] {
        let selection = run_selection(&selection_input(seed)).expect("valid selection");
        let national = build_national_bracket(&selection).expect("valid bracket");
        validate_bracket(&national).expect("bracket invariants");
        assert_eq!(
            national
                .entrants
                .iter()
                .map(|entrant| &entrant.program_id)
                .collect::<BTreeSet<_>>()
                .len(),
            68
        );
        digests.insert((
            selection.authoritative_digest,
            national.authoritative_digest,
        ));
    }
    assert_eq!(
        digests.len(),
        1,
        "committee results must not depend on irrelevant RNG"
    );
}
