use std::collections::BTreeSet;

use sim_models::{ConferenceId, GameId, ProgramId, SeasonId};
use sim_postseason::{
    CommitteeCriteria, ConferenceAutoBid, ConferenceTournamentFormat, ConferenceTournamentInput,
    ConferenceTournamentSeed, ExplanationFactor, POSTSEASON_SCHEMA_VERSION, RankingInput,
    RankingKind, RankingTeamProfile, Score, SelectionInput, SelectionStatus, TeamResume,
    TournamentGameResult, TournamentStatus, apply_conference_tournament_results,
    apply_tournament_results, bracket_digest, build_conference_tournament, build_national_bracket,
    build_secondary_bracket, conference_bracket_digest, publish_ranking, ranking_digest,
    ready_conference_games, resolved_conference_participants, run_selection, selection_digest,
    validate_bracket, validate_conference_bracket, validate_ranking_snapshot,
    validate_selection_snapshot, verify_conference_bracket_digest, verify_ranking_digest,
};

fn program(index: u16) -> ProgramId {
    ProgramId::new(format!("prg_{index:08}")).expect("valid program")
}

fn conference(index: u16) -> ConferenceId {
    ConferenceId::new(format!("cnf_{index:08}")).expect("valid conference")
}

fn season(index: u16) -> SeasonId {
    SeasonId::new(format!("ssn_{index:08}")).expect("valid season")
}

fn score(value: u16) -> Score {
    Score::new(value).expect("bounded score")
}

fn explanation(code: &str, summary: &str) -> Vec<ExplanationFactor> {
    vec![ExplanationFactor {
        code: code.to_owned(),
        impact: 0,
        summary: summary.to_owned(),
    }]
}

fn selection_input(national_field_size: u16, secondary_field_size: u16) -> SelectionInput {
    let resumes = (0_u16..180)
        .map(|index| {
            let strength = 980_u16.saturating_sub(index.saturating_mul(4));
            TeamResume {
                program_id: program(index),
                conference_id: conference(index % 32),
                wins: 34_u16.saturating_sub(index / 7),
                losses: 2 + index / 9,
                adjusted_efficiency: score(strength),
                strength_of_schedule: score(strength.saturating_sub(20)),
                quality_wins: score(strength.saturating_sub(30)),
                bad_losses: score(20 + index.saturating_mul(3)),
                road_neutral_performance: score(strength.saturating_sub(40)),
                conference_performance: score(strength.saturating_sub(10)),
                availability_context: score(700),
                eligible: true,
            }
        })
        .collect();
    let automatic_bids = (0..32)
        .map(|index| ConferenceAutoBid {
            conference_id: conference(index),
            champion_id: program(96 + index),
            source_fact_id: format!("fact-conference-{index:02}"),
        })
        .collect();
    SelectionInput {
        schema_version: POSTSEASON_SCHEMA_VERSION,
        save_seed: "991701".to_owned(),
        season_id: season(2027),
        national_field_size,
        secondary_field_size,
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

fn conference_input(participant_count: u8, automatic_bid: bool) -> ConferenceTournamentInput {
    ConferenceTournamentInput {
        schema_version: POSTSEASON_SCHEMA_VERSION,
        season_id: season(2027),
        conference_id: conference(4),
        format: ConferenceTournamentFormat {
            participant_limit: participant_count,
            neutral_site: true,
            automatic_bid,
        },
        seeds: (0..participant_count)
            .map(|index| ConferenceTournamentSeed {
                program_id: program(u16::from(index)),
                regular_season_rank: index + 1,
                conference_wins: 20_u16.saturating_sub(u16::from(index)),
                conference_losses: u16::from(index),
                tiebreak_score: score(900_u16.saturating_sub(u16::from(index) * 20)),
                tiebreak_explanations: explanation(
                    "standings-tiebreak",
                    "Conference record and configured tiebreakers determine this seed.",
                ),
            })
            .collect(),
    }
}

#[test]
fn rankings_keep_polls_analytics_and_resume_models_distinct_and_replayable() {
    let teams = (0..40)
        .map(|index| RankingTeamProfile {
            program_id: program(index),
            results: score(800),
            reputation: score(if index == 1 { 1_000 } else { 400 }),
            analytics: score(if index == 2 { 1_000 } else { 400 }),
            tournament_resume: score(if index == 3 { 1_000 } else { 400 }),
            previous_rank: Some(index + 1),
        })
        .collect::<Vec<_>>();
    let publish = |kind| {
        publish_ranking(&RankingInput {
            schema_version: POSTSEASON_SCHEMA_VERSION,
            season_id: season(2027),
            kind,
            published_limit: 25,
            teams: teams.clone(),
        })
        .expect("valid ranking")
    };
    let media = publish(RankingKind::MediaPoll);
    let analytics = publish(RankingKind::Analytics);
    let resume = publish(RankingKind::TournamentResume);
    assert!(verify_ranking_digest(&media));
    assert_eq!(publish(RankingKind::MediaPoll), media);
    assert_eq!(media.entries[0].program_id, program(1));
    assert_eq!(analytics.entries[0].program_id, program(2));
    assert_eq!(resume.entries[0].program_id, program(3));
    assert_ne!(media.authoritative_digest, analytics.authoritative_digest);

    let tied_profiles = (0..25)
        .rev()
        .map(|index| RankingTeamProfile {
            program_id: program(index),
            results: score(700),
            reputation: score(700),
            analytics: score(700),
            tournament_resume: score(700),
            previous_rank: None,
        })
        .collect::<Vec<_>>();
    let tied = publish_ranking(&RankingInput {
        schema_version: POSTSEASON_SCHEMA_VERSION,
        season_id: season(2027),
        kind: RankingKind::MediaPoll,
        published_limit: 25,
        teams: tied_profiles,
    })
    .expect("deterministic tied ranking");
    assert!(
        tied.entries
            .windows(2)
            .all(|window| window[0].program_id < window[1].program_id)
    );

    let mut re_signed_tamper = media.clone();
    re_signed_tamper.entries.swap(0, 1);
    re_signed_tamper.authoritative_digest =
        ranking_digest(&re_signed_tamper).expect("serializable tamper");
    assert!(validate_ranking_snapshot(&re_signed_tamper).is_err());

    let mut source_tamper = media;
    source_tamper.source_profiles[0].results = score(0);
    source_tamper.authoritative_digest =
        ranking_digest(&source_tamper).expect("serializable tamper");
    assert!(validate_ranking_snapshot(&source_tamper).is_err());
}

#[test]
fn conference_formats_support_selected_fields_byes_and_exact_advancement() {
    for participant_count in 2..=32 {
        let initial = build_conference_tournament(&conference_input(participant_count, true))
            .expect("valid conference bracket");
        assert_eq!(initial.games.len(), usize::from(participant_count) - 1);
        assert!(verify_conference_bracket_digest(&initial));
        let bracket_size = usize::from(participant_count).next_power_of_two();
        let bye_count = bracket_size - usize::from(participant_count);
        let opening_round = match bracket_size {
            2 => sim_postseason::TournamentRound::Championship,
            4 => sim_postseason::TournamentRound::FinalFour,
            8 => sim_postseason::TournamentRound::Elite8,
            16 => sim_postseason::TournamentRound::Sweet16,
            32 => sim_postseason::TournamentRound::RoundOf32,
            _ => unreachable!("bounded field"),
        };
        let bye_programs = initial
            .entrants
            .iter()
            .filter(|entrant| {
                initial.games.iter().any(|game| {
                    game.round > opening_round
                        && game.sources.iter().any(
                            |source| matches!(source, sim_postseason::SlotSource::Team(program_id) if program_id == &entrant.program_id),
                        )
                })
            })
            .map(|entrant| entrant.regular_season_rank)
            .collect::<BTreeSet<_>>();
        assert_eq!(bye_programs.len(), bye_count);
        assert_eq!(
            bye_programs,
            (1..=u8::try_from(bye_count).expect("bounded byes")).collect()
        );
        let first_wave = ready_conference_games(&initial).expect("ready games");
        assert!(!first_wave.is_empty());
        assert!(
            first_wave.len() <= usize::from(participant_count).div_ceil(2),
            "dependency-ready games remain bounded by the field"
        );

        let mut bracket = initial;
        let mut game_index = 0_u16;
        while bracket.status != TournamentStatus::Complete {
            let ready = ready_conference_games(&bracket).expect("ready wave");
            assert!(!ready.is_empty());
            let results = ready
                .iter()
                .map(|game| {
                    game_index += 1;
                    let participants = resolved_conference_participants(&bracket, &game.game_id)
                        .expect("valid bracket")
                        .expect("ready participants");
                    TournamentGameResult {
                        game_id: game.game_id.clone(),
                        winner_id: participants[0].clone(),
                        loser_id: participants[1].clone(),
                        winner_score: 80,
                        loser_score: 70,
                        source_game_id: GameId::new(format!("gam_{game_index:08}"))
                            .expect("valid game"),
                        fact_id: format!("fact-game-{game_index:08}"),
                    }
                })
                .collect::<Vec<_>>();
            bracket =
                apply_conference_tournament_results(&bracket, &results).expect("valid result wave");
        }
        assert_eq!(bracket.champion_id, Some(program(0)));
        assert_eq!(
            bracket
                .automatic_bid
                .as_ref()
                .expect("configured automatic bid")
                .champion_id,
            program(0)
        );
        validate_conference_bracket(&bracket).expect("complete bracket validates");

        let all_results = bracket
            .games
            .iter()
            .filter_map(|game| game.result.clone())
            .collect::<Vec<_>>();
        assert_eq!(
            apply_conference_tournament_results(&bracket, &all_results).expect("idempotent replay"),
            bracket
        );

        let mut champion_tamper = bracket.clone();
        champion_tamper.champion_id = Some(program(99));
        champion_tamper.authoritative_digest =
            conference_bracket_digest(&champion_tamper).expect("serializable tamper");
        assert!(validate_conference_bracket(&champion_tamper).is_err());

        let mut topology_tamper = bracket;
        topology_tamper.games[0].sources.swap(0, 1);
        topology_tamper.authoritative_digest =
            conference_bracket_digest(&topology_tamper).expect("serializable tamper");
        assert!(validate_conference_bracket(&topology_tamper).is_err());
    }
}

#[test]
fn selection_and_brackets_support_76_team_national_and_configurable_secondary_fields() {
    for secondary_size in [16, 32, 64] {
        let selection =
            run_selection(&selection_input(76, secondary_size)).expect("valid selection");
        let national = build_national_bracket(&selection).expect("valid 76-team bracket");
        let secondary = build_secondary_bracket(&selection).expect("valid secondary bracket");
        assert_eq!(national.entrants.len(), 76);
        assert_eq!(national.games.len(), 75);
        assert_eq!(
            national
                .games
                .iter()
                .filter(|game| { game.round == sim_postseason::TournamentRound::FirstFour })
                .count(),
            12
        );
        assert_eq!(secondary.entrants.len(), usize::from(secondary_size));
        assert_eq!(secondary.games.len(), usize::from(secondary_size) - 1);
        validate_bracket(&national).expect("national invariants");
        validate_bracket(&secondary).expect("secondary invariants");
    }
}

#[test]
fn re_signed_selection_and_bracket_tampering_fails_structural_reconciliation() {
    let selection = run_selection(&selection_input(68, 32)).expect("valid selection");

    let mut extra_automatic = selection.clone();
    let changed = extra_automatic
        .decisions
        .iter_mut()
        .find(|decision| decision.status == SelectionStatus::AtLarge)
        .expect("at-large team");
    changed.status = SelectionStatus::AutomaticBid;
    changed.explanations[0].impact = 500;
    changed.explanations[0].summary =
        "Conference championship secured an automatic national-tournament place.".to_owned();
    extra_automatic.authoritative_digest =
        selection_digest(&extra_automatic).expect("serializable tamper");
    assert!(validate_selection_snapshot(&extra_automatic).is_err());

    let mut duplicate_rank = selection.clone();
    duplicate_rank.decisions[1].committee_rank = duplicate_rank.decisions[0].committee_rank;
    duplicate_rank.authoritative_digest =
        selection_digest(&duplicate_rank).expect("serializable tamper");
    assert!(validate_selection_snapshot(&duplicate_rank).is_err());

    let mut resume_explanation_tamper = selection.clone();
    let strength = resume_explanation_tamper.decisions[0]
        .explanations
        .iter_mut()
        .find(|factor| factor.code == "resume-strength")
        .expect("resume strength factor");
    strength.impact = strength.impact.saturating_sub(1);
    resume_explanation_tamper.authoritative_digest =
        selection_digest(&resume_explanation_tamper).expect("serializable tamper");
    assert!(validate_selection_snapshot(&resume_explanation_tamper).is_err());

    let bracket = build_national_bracket(&selection).expect("valid bracket");
    let ready = sim_postseason::ready_games(&bracket).expect("opening games");
    let results = ready
        .iter()
        .take(2)
        .enumerate()
        .map(|(index, game)| {
            let participants = sim_postseason::resolved_participants(&bracket, &game.game_id)
                .expect("valid bracket")
                .expect("ready participants");
            TournamentGameResult {
                game_id: game.game_id.clone(),
                winner_id: participants[0].clone(),
                loser_id: participants[1].clone(),
                winner_score: 75,
                loser_score: 70,
                source_game_id: GameId::new("gam_90000000").expect("valid game"),
                fact_id: format!("fact-duplicate-source-{index}"),
            }
        })
        .collect::<Vec<_>>();
    assert_eq!(results.len(), 2);
    assert!(apply_tournament_results(&bracket, &results).is_err());

    let mut seeded_status_tamper = bracket.clone();
    seeded_status_tamper.status = TournamentStatus::InProgress;
    seeded_status_tamper.authoritative_digest =
        bracket_digest(&seeded_status_tamper).expect("serializable tamper");
    assert!(validate_bracket(&seeded_status_tamper).is_err());

    let mut seed_explanation_tamper = bracket;
    seed_explanation_tamper.entrants[0]
        .seed_explanations
        .clear();
    seed_explanation_tamper.authoritative_digest =
        bracket_digest(&seed_explanation_tamper).expect("serializable tamper");
    assert!(validate_bracket(&seed_explanation_tamper).is_err());

    let bracket = build_national_bracket(&selection).expect("valid bracket");
    let mut placement_tamper = bracket.clone();
    placement_tamper.placement_explanations[0].summary =
        "A plausible but invented placement explanation.".to_owned();
    placement_tamper.authoritative_digest =
        bracket_digest(&placement_tamper).expect("serializable tamper");
    assert!(validate_bracket(&placement_tamper).is_err());

    let ready = sim_postseason::ready_games(&bracket).expect("opening games");
    let participants = sim_postseason::resolved_participants(&bracket, &ready[0].game_id)
        .expect("valid bracket")
        .expect("ready participants");
    let wrong_winner = TournamentGameResult {
        game_id: ready[0].game_id.clone(),
        winner_id: program(999),
        loser_id: participants[1].clone(),
        winner_score: 80,
        loser_score: 70,
        source_game_id: GameId::new("gam_99999997").expect("valid game"),
        fact_id: "fact-wrong-winner".to_owned(),
    };
    assert!(apply_tournament_results(&bracket, &[wrong_winner]).is_err());
    let unknown_game = TournamentGameResult {
        game_id: "national-unknown-game".to_owned(),
        winner_id: participants[0].clone(),
        loser_id: participants[1].clone(),
        winner_score: 80,
        loser_score: 70,
        source_game_id: GameId::new("gam_99999998").expect("valid game"),
        fact_id: "fact-unknown-game".to_owned(),
    };
    assert!(apply_tournament_results(&bracket, &[unknown_game]).is_err());
    let impossible_score = TournamentGameResult {
        game_id: ready[0].game_id.clone(),
        winner_id: participants[0].clone(),
        loser_id: participants[1].clone(),
        winner_score: 65_535,
        loser_score: 70,
        source_game_id: GameId::new("gam_99999999").expect("valid game"),
        fact_id: "fact-impossible-score".to_owned(),
    };
    assert!(apply_tournament_results(&bracket, &[impossible_score]).is_err());

    let mut wrong_round = bracket;
    wrong_round.games[0].round = sim_postseason::TournamentRound::Championship;
    wrong_round.authoritative_digest =
        bracket_digest(&wrong_round).expect("serializable round tamper");
    assert!(validate_bracket(&wrong_round).is_err());
}

#[test]
fn conference_input_rejects_duplicate_teams_and_unexplained_tiebreaks() {
    let mut duplicate = conference_input(11, true);
    duplicate.seeds[1].program_id = duplicate.seeds[0].program_id.clone();
    assert!(build_conference_tournament(&duplicate).is_err());

    let mut unexplained = conference_input(11, true);
    unexplained.seeds[3].tiebreak_explanations.clear();
    assert!(build_conference_tournament(&unexplained).is_err());

    let no_bid =
        build_conference_tournament(&conference_input(8, false)).expect("valid no-bid conference");
    assert!(no_bid.automatic_bid.is_none());
    assert_eq!(
        no_bid
            .entrants
            .iter()
            .map(|entrant| &entrant.program_id)
            .collect::<BTreeSet<_>>()
            .len(),
        8
    );

    let mut format_tamper =
        build_conference_tournament(&conference_input(13, true)).expect("valid bracket");
    format_tamper.format_explanations[1].impact = 99;
    format_tamper.authoritative_digest =
        conference_bracket_digest(&format_tamper).expect("serializable tamper");
    assert!(validate_conference_bracket(&format_tamper).is_err());

    let mut site_tamper =
        build_conference_tournament(&conference_input(13, true)).expect("valid bracket");
    site_tamper.format.neutral_site = false;
    site_tamper.authoritative_digest =
        conference_bracket_digest(&site_tamper).expect("serializable site tamper");
    assert!(validate_conference_bracket(&site_tamper).is_err());

    let mut wrong_tie_order = conference_input(4, true);
    for seed in &mut wrong_tie_order.seeds {
        seed.conference_wins = 10;
        seed.conference_losses = 10;
    }
    wrong_tie_order.seeds[0].tiebreak_score = score(700);
    wrong_tie_order.seeds[1].tiebreak_score = score(900);
    assert!(build_conference_tournament(&wrong_tie_order).is_err());

    let mut explanation_tamper = conference_input(4, true);
    explanation_tamper.seeds[0].tiebreak_explanations[0].summary =
        "An invented tiebreak account.".to_owned();
    assert!(build_conference_tournament(&explanation_tamper).is_err());

    let mut duplicate_bid_fact = selection_input(68, 32);
    duplicate_bid_fact.automatic_bids[1].source_fact_id =
        duplicate_bid_fact.automatic_bids[0].source_fact_id.clone();
    assert!(run_selection(&duplicate_bid_fact).is_err());
}

#[test]
fn selection_rejects_unknown_duplicate_ineligible_and_mismatched_authority() {
    let mut duplicate_resume = selection_input(68, 32);
    duplicate_resume
        .resumes
        .push(duplicate_resume.resumes[0].clone());
    assert!(run_selection(&duplicate_resume).is_err());

    let mut unknown_champion = selection_input(68, 32);
    unknown_champion.automatic_bids[0].champion_id = program(999);
    assert!(run_selection(&unknown_champion).is_err());

    let mut ineligible_champion = selection_input(68, 32);
    let champion = ineligible_champion.automatic_bids[0].champion_id.clone();
    ineligible_champion
        .resumes
        .iter_mut()
        .find(|resume| resume.program_id == champion)
        .expect("champion resume")
        .eligible = false;
    assert!(run_selection(&ineligible_champion).is_err());

    let mut wrong_conference = selection_input(68, 32);
    wrong_conference.automatic_bids[0].conference_id = conference(31);
    assert!(run_selection(&wrong_conference).is_err());

    let mut unsupported_field = selection_input(68, 32);
    unsupported_field.national_field_size = 70;
    assert!(run_selection(&unsupported_field).is_err());

    let mut insufficient_field = selection_input(76, 64);
    for resume in insufficient_field.resumes.iter_mut().skip(100) {
        resume.eligible = false;
    }
    assert!(run_selection(&insufficient_field).is_err());
}

#[test]
fn division_one_fields_advance_one_round_at_a_time() {
    use sim_postseason::{TournamentRound, conference_game_day};
    for number in 1..=32 {
        let id = ConferenceId::new(format!("cnf_2026{number:04}")).unwrap();
        let rounds = sim_models::division_one_rounds(&id).unwrap();
        let format = sim_models::division_one_tournament(&id, 18);
        let mut input = conference_input(format.field_size as u8, true);
        input.conference_id = id.clone();
        input.format.neutral_site = format.neutral_site;
        let mut bracket = build_conference_tournament(&input).unwrap();
        let mut last_day = 0;
        let mut counter = 0;
        for (i, before) in rounds.iter().enumerate() {
            let wave = ready_conference_games(&bracket).unwrap();
            let after = rounds.get(i + 1).copied().unwrap_or(1);
            assert_eq!(wave.len(), usize::from(before - after));
            let day = conference_game_day(&id, &wave[0]);
            assert!(day > last_day && day <= 293);
            last_day = day;
            if number == 25 {
                assert_eq!(day, 289 + i as u16);
                assert_eq!(wave.len(), [4, 4, 4, 2, 1][i]);
                if i == 0 {
                    assert_eq!(
                        resolved_conference_participants(&bracket, &wave[0].game_id).unwrap(),
                        Some([program(8), program(15)])
                    );
                }
                if i == 2 {
                    assert_eq!(wave[0].round, TournamentRound::Elite8);
                    assert_eq!(
                        resolved_conference_participants(&bracket, &wave[0].game_id).unwrap(),
                        Some([program(0), program(7)])
                    );
                }
            }
            let results = wave
                .iter()
                .map(|game| {
                    counter += 1;
                    let [winner_id, loser_id] =
                        resolved_conference_participants(&bracket, &game.game_id)
                            .unwrap()
                            .unwrap();
                    TournamentGameResult {
                        game_id: game.game_id.clone(),
                        winner_id,
                        loser_id,
                        winner_score: 75,
                        loser_score: 70,
                        source_game_id: GameId::new(format!("gam_{counter:08}")).unwrap(),
                        fact_id: format!("result-{counter}"),
                    }
                })
                .collect::<Vec<_>>();
            bracket = apply_conference_tournament_results(&bracket, &results).unwrap();
        }
        assert_eq!(bracket.status, TournamentStatus::Complete);
        assert_eq!(bracket.automatic_bid.unwrap().champion_id, program(0));
    }
}

#[test]
fn division_one_opening_round_and_national_calendar() {
    use sim_postseason::{national_game_day, ready_games, resolved_participants};
    let mut input = selection_input(76, 32);
    for (index, team) in input.resumes.iter_mut().enumerate() {
        team.conference_id = ConferenceId::new(format!("cnf_2026{:04}", 1 + index % 32)).unwrap();
    }
    for (index, bid) in input.automatic_bids.iter_mut().enumerate() {
        bid.conference_id = input.resumes[index].conference_id.clone();
    }
    let selection = run_selection(&input).unwrap();
    let mut bracket = build_national_bracket(&selection).unwrap();
    for path in [SelectionStatus::AtLarge, SelectionStatus::AutomaticBid] {
        let last_twelve = selection
            .decisions
            .iter()
            .rev()
            .filter(|d| d.status == path)
            .take(12)
            .map(|d| &d.program_id)
            .collect::<BTreeSet<_>>();
        let actual = bracket
            .entrants
            .iter()
            .filter(|e| e.qualification == path && e.preliminary_group.is_some())
            .map(|e| &e.program_id)
            .collect::<BTreeSet<_>>();
        assert_eq!(actual, last_twelve);
    }
    let mut days = std::collections::BTreeMap::new();
    let mut played = std::collections::BTreeMap::new();
    let mut counter = 0;
    for games in [12, 32, 16, 8, 4, 2, 1] {
        let wave = ready_games(&bracket).unwrap();
        assert_eq!(wave.len(), games);
        let results = wave
            .iter()
            .map(|game| {
                counter += 1;
                let day = national_game_day(&bracket, game);
                *days.entry(day).or_insert(0) += 1;
                let [winner_id, loser_id] = resolved_participants(&bracket, &game.game_id)
                    .unwrap()
                    .unwrap();
                for team in [&winner_id, &loser_id] {
                    assert!(
                        played
                            .insert(team.clone(), day)
                            .is_none_or(|prior| prior + 2 <= day)
                    );
                }
                TournamentGameResult {
                    game_id: game.game_id.clone(),
                    winner_id,
                    loser_id,
                    winner_score: 77,
                    loser_score: 66,
                    source_game_id: GameId::new(format!("gam_{counter:08}")).unwrap(),
                    fact_id: format!("result-{counter}"),
                }
            })
            .collect::<Vec<_>>();
        bracket = apply_tournament_results(&bracket, &results).unwrap();
    }
    assert_eq!(bracket.status, TournamentStatus::Complete);
    assert_eq!(
        days.into_iter().collect::<Vec<_>>(),
        [
            (295, 6),
            (296, 6),
            (297, 16),
            (298, 16),
            (299, 8),
            (300, 8),
            (304, 4),
            (305, 4),
            (306, 2),
            (307, 2),
            (313, 2),
            (315, 1)
        ]
    );
}

#[test]
fn division_one_team_sheets_use_venue_and_eligibility() {
    use sim_postseason::{ArchivedGameResult, national_eligible, update_team_sheets};
    let mut input = selection_input(76, 32);
    let game = ArchivedGameResult {
        game_id: GameId::new("gam_12345678").unwrap(),
        home_program_id: program(0),
        away_program_id: program(1),
        home_score: 80,
        away_score: 71,
        source_fact_id: "game-1".to_owned(),
    };
    let games = [game];
    update_team_sheets(&mut input.resumes, &games, &BTreeSet::new(), 2026).unwrap();
    let home = input.resumes[0].clone();
    assert_eq!((home.wins, home.losses), (1, 0));
    assert_eq!(input.resumes[1].losses, 1);
    let neutral = BTreeSet::from([games[0].game_id.clone()]);
    update_team_sheets(&mut input.resumes, &games, &neutral, 2026).unwrap();
    assert_eq!(input.resumes[0].road_neutral_performance, score(1000));
    assert!(input.resumes[0].adjusted_efficiency > home.adjusted_efficiency);
    assert!(!national_eligible(&program(2174), 2026));
    assert!(national_eligible(&program(2174), 2027));
    assert!(!national_eligible(&program(2441), 2027));
    assert!(national_eligible(&program(2441), 2028));
}

#[test]
fn division_one_season_uses_the_qualifying_fields_at_the_phase_boundary() {
    let mut world = sim_world::create_division_one_world(2026).unwrap();
    let mut season = sim_world::generate_season_snapshot(&world).unwrap();
    let first_day = world
        .ruleset
        .scheduling
        .phase_starts
        .iter()
        .find(|p| p.phase == sim_models::SeasonPhase::ConferenceTournament)
        .unwrap()
        .start_day;
    world
        .calendar
        .advance_days(first_day - 1, &world.ruleset)
        .unwrap();
    season.current_day = first_day - 1;
    season.rankings.as_of_day = first_day - 1;
    let plan = sim_world::plan_season_advance(&world, &season, 1, |_| false).unwrap();
    assert_eq!(plan.season.conference_brackets.len(), 32);
    for bracket in &plan.season.conference_brackets {
        let sim_models::BracketKind::Conference { conference_id } = &bracket.kind else {
            panic!("expected a conference bracket");
        };
        let rounds = sim_models::division_one_rounds(conference_id).unwrap();
        assert_eq!(bracket.entrants.len(), usize::from(rounds[0]));
        assert_eq!(bracket.games.len(), usize::from(rounds[0] - rounds[1]));
        assert!(
            bracket
                .entrants
                .iter()
                .all(|entrant| entrant.program_id != program(2174))
        );
    }
}
