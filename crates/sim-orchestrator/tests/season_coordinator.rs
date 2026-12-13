use std::collections::BTreeMap;

use sim_ai::{DifficultyTier, StrategicAiPlanner, canonical_difficulty, canonical_snapshot};
use sim_careers::canonical_full_draft_cycle_fixture;
use sim_core::LiveGameSession;
use sim_development::{PairFamiliarity, PairKey, Score as DevelopmentScore};
use sim_economy::{EconomyAction, as03_multiyear_buyout_fixture};
use sim_editor::{
    ArenaDefinition, AssetDescriptor, AssetKind, AssetObservation, AssetReference, BasePackContent,
    ConferenceDefinition, ConferencePatch, HistoricalReference, OverlayPackContent,
    PACK_SCHEMA_VERSION, PackBundle, PackCategory, PackContent, PackImport, PackKind, PackLayer,
    PackManifest, ProgramDefinition, ProgramPatch, SavePackSnapshot, TransactionDecision,
    apply_pack_transaction, preview_pack_application, resolve_pack_layers, seal_pack,
    seal_save_snapshot,
};
use sim_models::{
    DefensiveSystem, DetailedGameInput, GameExperienceMode, GameId, GamePlayerInput, GameStrategy,
    GameTeamInput, OffensiveSystem, PacePreference, PlayerAttributes, PlayerId, PlayerPositions,
    PlayerTendencies, Position, ProgramId, Rating, RulesetId, Scale100, SeasonId,
};
use sim_orchestrator::{
    AdvanceKind, ApplyOutcome, AuthorityClaim, CanonicalEntityId, CanonicalIdKind,
    CanonicalSeasonClock, CheckpointKind, CrossDomainInvariantSnapshot, DomainKind,
    DomainStateReference, EntityKey, ExternalActionKind, ExternalActionStatus,
    FinancialInvariantEvidence, GameProgressEvidence, GameProgressStatus, HistoryInvariantEvidence,
    HistoryTransition, ORCHESTRATOR_SCHEMA_VERSION, RequestExecutionBoundary,
    RosterInvariantEvidence, TransitionCommand, TranslatedActionRequest, TypedIdRegistry,
    WorkflowPhase, ai_plan_reference, apply_transition, build_postseason_boundary_input,
    careers_state_reference, create_dynasty_aggregate, detailed_game_effect_digest,
    draft_transition, economy_state_reference, editor_snapshot_reference, history_state_reference,
    pair_familiarity_reference, plan_transition, programs_state_reference,
    recruiting_state_reference, rollover_state_reference, seal_external_action_receipt,
    seal_invariant_snapshot, selection_state_reference, translate_ai_recommendations,
    validate_invariant_snapshot, verify_dynasty_aggregate_digest,
    verify_transition_apply_result_digest, world_state_reference,
};
use sim_postseason::{
    ArchivedGameResult, CommitteeCriteria, ConferenceAutoBid, FactKind, HistoricalEntity,
    HistoryStore, POSTSEASON_SCHEMA_VERSION, PostseasonBracket, ProgramSeasonAggregate,
    Score as PostseasonScore, SeasonArchiveInput, SelectionInput, StoredFact, TeamResume,
    TournamentGameResult, TournamentKind, TournamentStatus, apply_tournament_results,
    archive_season, begin_next_season, build_national_bracket, build_secondary_bracket,
    ready_games, resolved_participants, run_selection,
};
use sim_programs::{ProgramsAction, SeasonOutcome, as21_booster_hotseat_fixture};
use sim_recruiting::{
    ActionResult as RecruitingActionResult, ChallengeOutcome, ChallengeTrigger, RecruitingAction,
    as06_compensation_led_soft_fixture,
};

fn hash(label: &str) -> String {
    blake3::hash(label.as_bytes()).to_hex().to_string()
}

fn ai_id_registry(
    snapshot: &sim_ai::AiBoundarySnapshot,
    canonical_program: ProgramId,
) -> TypedIdRegistry {
    let mut registry = TypedIdRegistry::default();
    registry
        .register(
            DomainKind::Ai,
            "program",
            &snapshot.program_id,
            CanonicalEntityId::Program(canonical_program),
        )
        .expect("AI program binding");
    let mut next_player = 50_000_usize;
    let mut canonical_players = BTreeMap::<String, PlayerId>::new();
    for (namespace, raw_id) in snapshot
        .recruiting
        .candidates
        .iter()
        .map(|candidate| ("recruiting-prospect", candidate.prospect_id.as_str()))
        .chain(
            snapshot
                .roster
                .players
                .iter()
                .map(|player| ("roster-player", player.player_id.as_str())),
        )
        .chain(
            snapshot
                .portal
                .available_targets
                .iter()
                .map(|player| ("portal-player", player.player_id.as_str())),
        )
    {
        let canonical = canonical_players
            .entry(raw_id.to_owned())
            .or_insert_with(|| {
                next_player += 1;
                PlayerId::new(format!("ply_{next_player:08}")).expect("canonical AI player ID")
            })
            .clone();
        registry
            .register(
                DomainKind::Ai,
                namespace,
                raw_id,
                CanonicalEntityId::Player(canonical),
            )
            .expect("AI player binding");
    }
    for (index, job) in snapshot.jobs.iter().enumerate() {
        registry
            .register(
                DomainKind::Ai,
                "job-program",
                &job.program_id,
                CanonicalEntityId::Program(
                    ProgramId::new(format!("prg_{:08}", 80_000 + index))
                        .expect("canonical job program ID"),
                ),
            )
            .expect("AI job-program binding");
    }
    registry
}

fn rating(value: u8) -> Rating {
    Rating::new(value).expect("bounded rating")
}

fn scale(value: u8) -> Scale100 {
    Scale100::new(value).expect("bounded scale")
}

fn game_player(id: usize, base: u8) -> GamePlayerInput {
    let value = rating(base);
    GamePlayerInput {
        id: PlayerId::new(format!("ply_{id:08}")).expect("player ID"),
        positions: PlayerPositions {
            primary: Position::ALL[(id - 1) % 5],
            secondary: Vec::new(),
        },
        attributes: PlayerAttributes {
            finishing: value,
            midrange: value,
            three_point: value,
            free_throw: value,
            ball_handling: value,
            passing: value,
            perimeter_defense: value,
            interior_defense: value,
            offensive_rebounding: value,
            defensive_rebounding: value,
            speed: value,
            strength: value,
            athleticism: value,
            stamina: value,
            basketball_iq: value,
        },
        tendencies: PlayerTendencies {
            usage: scale(50),
            pass_versus_shoot: scale(50),
            rim_frequency: scale(45),
            midrange_frequency: scale(30),
            three_point_frequency: scale(45),
            catch_and_shoot: scale(50),
            pull_up: scale(50),
            drive_frequency: scale(50),
            post_up_frequency: scale(30),
            pick_and_roll_handler: scale(40),
            pick_and_roll_screener: scale(40),
            isolation_frequency: scale(30),
            off_ball_movement: scale(50),
            transition_aggression: scale(50),
            offensive_rebound_aggression: scale(50),
            on_ball_pressure: scale(50),
            help_aggression: scale(50),
            steal_attempts: scale(40),
            block_attempts: scale(40),
            foul_aggression: scale(45),
            rebounding_commitment: scale(60),
            switching_comfort: scale(50),
        },
        initial_fatigue: scale(0),
    }
}

fn game_team(program_id: ProgramId, player_start: usize, base: u8) -> GameTeamInput {
    let players = (player_start..player_start + 9)
        .map(|id| game_player(id, base))
        .collect::<Vec<_>>();
    GameTeamInput {
        rotation: None,
        program_id,
        starters: std::array::from_fn(|index| players[index].id.clone()),
        players,
        strategy: GameStrategy {
            pace: PacePreference::Balanced,
            offense: OffensiveSystem::Motion,
            defense: DefensiveSystem::StandardMan,
            three_point_emphasis: scale(50),
            rim_pressure: scale(50),
            defensive_pressure: scale(50),
        },
    }
}

fn detailed_input(
    game_id: GameId,
    home_program_id: ProgramId,
    away_program_id: ProgramId,
) -> DetailedGameInput {
    DetailedGameInput {
        schema_version: sim_models::DETAILED_GAME_SCHEMA_VERSION,
        game_id,
        save_seed: "424242".to_owned(),
        regulation_periods: 2,
        period_seconds: 1_200,
        overtime_seconds: 300,
        shot_clock_seconds: 30,
        home: game_team(home_program_id, 1, 76),
        away: game_team(away_program_id, 101, 73),
    }
}

fn run_as17(input: &DetailedGameInput) -> sim_models::DetailedGameResult {
    let mut instant =
        LiveGameSession::create(input.clone(), GameExperienceMode::Instant).expect("instant");
    let instant_result = instant
        .advance(1)
        .expect("instant advance")
        .final_result
        .expect("instant final");
    let mut watch =
        LiveGameSession::create(input.clone(), GameExperienceMode::Watch).expect("watch");
    let mut watched_events = Vec::new();
    let watched_result = loop {
        let chunk = watch.advance(7).expect("watch advance");
        watched_events.extend(chunk.events);
        if let Some(result) = chunk.final_result {
            break result;
        }
    };
    assert_eq!(watched_events, instant_result.events);
    assert_eq!(watched_result, instant_result);
    instant_result
}

fn pair(shared_possessions: u32, practices: u16) -> PairFamiliarity {
    PairFamiliarity {
        schema_version: sim_development::DEVELOPMENT_SCHEMA_VERSION,
        pair: PairKey::new(
            PlayerId::new("ply_00000001").expect("player"),
            PlayerId::new("ply_00000002").expect("player"),
        )
        .expect("pair"),
        shared_possessions,
        shared_practices: practices,
        shared_seasons: 0,
        tactical_familiarity: DevelopmentScore::new(400).expect("score"),
        role_compatibility: DevelopmentScore::new(500).expect("score"),
        personal_affinity: DevelopmentScore::new(500).expect("score"),
        communication_trust: DevelopmentScore::new(500).expect("score"),
        familiarity: DevelopmentScore::new(0).expect("score"),
        explanations: Vec::new(),
    }
}

fn underperformance() -> SeasonOutcome {
    SeasonOutcome {
        season: 2026,
        wins: 12,
        losses: 20,
        postseason_round: 0,
        rivalry_wins: 0,
        rivalry_losses: 2,
        recruiting_score: 420,
        retention_score: 400,
        development_score: 460,
        conduct_score: 700,
        financial_efficiency: 300,
    }
}

fn postseason_score(value: u16) -> PostseasonScore {
    PostseasonScore::new(value).expect("bounded score")
}

fn postseason_program(index: u16) -> ProgramId {
    ProgramId::new(format!("prg_{index:08}")).expect("program")
}

fn postseason_conference(index: u16) -> sim_models::ConferenceId {
    sim_models::ConferenceId::new(format!("cnf_{index:08}")).expect("conference")
}

fn postseason_selection_input() -> SelectionInput {
    let resumes = (0..120)
        .map(|index| {
            let strength = 950_u16.saturating_sub(index * 5);
            TeamResume {
                program_id: postseason_program(index),
                conference_id: postseason_conference(index % 32),
                wins: 31_u16.saturating_sub(index / 6),
                losses: 3 + index / 8,
                adjusted_efficiency: postseason_score(strength),
                strength_of_schedule: postseason_score(strength.saturating_sub(20)),
                quality_wins: postseason_score(strength.saturating_sub(30)),
                bad_losses: postseason_score(40 + index * 4),
                road_neutral_performance: postseason_score(strength.saturating_sub(40)),
                conference_performance: postseason_score(strength.saturating_sub(10)),
                availability_context: postseason_score(700),
                eligible: true,
            }
        })
        .collect();
    let automatic_bids = (0..32)
        .map(|index| ConferenceAutoBid {
            conference_id: postseason_conference(index),
            champion_id: postseason_program(64 + index),
            source_fact_id: format!("fact-auto-{index:02}"),
        })
        .collect();
    SelectionInput {
        schema_version: POSTSEASON_SCHEMA_VERSION,
        save_seed: "99001".to_owned(),
        season_id: SeasonId::new("ssn_00002026").expect("season"),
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
        let ready = ready_games(&bracket).expect("ready games");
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
                    GameId::new(format!("gam_{:08}", *game_counter)).expect("game ID");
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
        bracket = apply_tournament_results(&bracket, &results).expect("result batch");
    }
    (bracket, games, facts)
}

fn aggregate_games(games: &[ArchivedGameResult]) -> Vec<ProgramSeasonAggregate> {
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

fn complete_postseason() -> (HistoryStore, sim_postseason::SeasonRollover) {
    let selection = run_selection(&postseason_selection_input()).expect("selection");
    let national = build_national_bracket(&selection).expect("national bracket");
    let secondary = build_secondary_bracket(&selection).expect("secondary bracket");
    let mut game_counter = 0;
    let (national, mut games, mut facts) = complete_bracket(national, &mut game_counter);
    let (secondary, mut secondary_games, mut secondary_facts) =
        complete_bracket(secondary, &mut game_counter);
    games.append(&mut secondary_games);
    facts.append(&mut secondary_facts);
    facts.extend(selection.automatic_bids.iter().map(|bid| StoredFact {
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
    for bracket in [&national, &secondary] {
        let champion = bracket.champion_id.clone().expect("completed champion");
        let tournament = match bracket.kind {
            TournamentKind::National => "national",
            TournamentKind::Secondary => "secondary",
        };
        facts.push(StoredFact {
            fact_id: format!("fact-{tournament}-champion"),
            season_id: selection.season_id.clone(),
            kind: FactKind::TournamentChampion,
            subjects: vec![HistoricalEntity::Program(champion.clone())],
            numeric_value: None,
            summary: format!("{champion} won the {tournament} tournament."),
        });
    }
    let input = SeasonArchiveInput {
        schema_version: POSTSEASON_SCHEMA_VERSION,
        season_id: SeasonId::new("ssn_00002026").expect("season"),
        season_year: 2026,
        ruleset_id: RulesetId::new("rul_00000001").expect("ruleset"),
        era: "modern-2026".to_owned(),
        expected_aggregates: aggregate_games(&games),
        game_results: games,
        selection,
        national_bracket: national,
        secondary_bracket: secondary,
        awards: Vec::new(),
        record_candidates: Vec::new(),
        facts,
    };
    let history = archive_season(&HistoryStore::default(), &input).expect("archive");
    let rollover = begin_next_season(
        &history,
        SeasonId::new("ssn_00002027").expect("next season"),
        2027,
    )
    .expect("rollover");
    (history, rollover)
}

fn empty_overlay() -> OverlayPackContent {
    OverlayPackContent {
        program_patches: Vec::new(),
        conference_patches: Vec::new(),
        added_programs: Vec::new(),
        added_conferences: Vec::new(),
        added_arenas: Vec::new(),
        added_rivalries: Vec::new(),
        removed_program_ids: Vec::new(),
        removed_conference_ids: Vec::new(),
        removed_arena_ids: Vec::new(),
        removed_rivalry_ids: Vec::new(),
    }
}

fn as24_editor_snapshots(
    save_id: sim_models::SaveId,
    result_digest: &str,
    program0: ProgramId,
    program1: ProgramId,
) -> (SavePackSnapshot, SavePackSnapshot) {
    let conference = sim_models::ConferenceId::new("cnf_00000001").expect("conference");
    let arena = sim_models::ArenaId::new("arn_00000001").expect("arena");
    let base = seal_pack(PackBundle {
        manifest: PackManifest {
            schema_version: PACK_SCHEMA_VERSION,
            pack_id: "pck_orchbase1".to_owned(),
            pack_version: "1.0.0".to_owned(),
            kind: PackKind::Base,
            layer: PackLayer::DefaultUniverse,
            compatible_game_versions: vec!["0.1.0".to_owned()],
            parent_pack_id: None,
            author: "Orchestrator fixture".to_owned(),
            attribution: "Synthetic base".to_owned(),
            categories: vec![
                PackCategory::Programs,
                PackCategory::Conferences,
                PackCategory::Arenas,
            ],
            assets: Vec::new(),
            declared_content_hash: String::new(),
        },
        content: PackContent::Base(BasePackContent {
            programs: vec![
                ProgramDefinition {
                    id: program0.clone(),
                    location_name: "Location One".to_owned(),
                    display_name: "Location One".to_owned(),
                    short_name: "One".to_owned(),
                    nickname: None,
                    conference_id: conference.clone(),
                    arena_id: arena.clone(),
                    primary_color: "#112233".to_owned(),
                    secondary_color: "#ddeeff".to_owned(),
                    logo: None,
                },
                ProgramDefinition {
                    id: program1.clone(),
                    location_name: "Location Two".to_owned(),
                    display_name: "Location Two".to_owned(),
                    short_name: "Two".to_owned(),
                    nickname: None,
                    conference_id: conference.clone(),
                    arena_id: arena.clone(),
                    primary_color: "#223344".to_owned(),
                    secondary_color: "#ccddee".to_owned(),
                    logo: None,
                },
            ],
            conferences: vec![ConferenceDefinition {
                id: conference.clone(),
                display_name: "Conference One".to_owned(),
                short_name: "C1".to_owned(),
            }],
            arenas: vec![ArenaDefinition {
                id: arena,
                display_name: "Arena One".to_owned(),
                location_name: "Location One".to_owned(),
                capacity: 10_000,
            }],
            rivalries: Vec::new(),
        }),
    })
    .expect("base pack");
    let base_import = PackImport {
        bundle: base,
        observed_assets: Vec::new(),
    };
    let state = resolve_pack_layers(&base_import, &[]).expect("base state");
    let before = seal_save_snapshot(SavePackSnapshot {
        schema_version: sim_editor::EDITOR_SCHEMA_VERSION,
        save_id,
        resolved_state: state,
        history: vec![HistoricalReference {
            reference_id: "as17-game".to_owned(),
            program_ids: vec![program0.clone(), program1],
            conference_ids: vec![conference.clone()],
            authoritative_result_digest: result_digest.to_owned(),
        }],
        history_digest: String::new(),
        authoritative_digest: String::new(),
    })
    .expect("editor snapshot");
    let logo_hash = hash("identity-logo");
    let mut overlay = empty_overlay();
    overlay.program_patches.push(ProgramPatch {
        program_id: program0,
        location_name: None,
        display_name: Some("Athens Bulldogs".to_owned()),
        short_name: Some("Athens".to_owned()),
        nickname: Some(Some("Bulldogs".to_owned())),
        conference_id: None,
        arena_id: None,
        primary_color: Some("#aa0000".to_owned()),
        secondary_color: None,
        logo: Some(Some(AssetReference {
            relative_path: "logos/athens.svg".to_owned(),
            expected_hash: logo_hash.clone(),
        })),
    });
    overlay.conference_patches.push(ConferencePatch {
        conference_id: conference,
        display_name: Some("Southeastern League".to_owned()),
        short_name: Some("SEL".to_owned()),
    });
    let identity = seal_pack(PackBundle {
        manifest: PackManifest {
            schema_version: PACK_SCHEMA_VERSION,
            pack_id: "pck_orchident1".to_owned(),
            pack_version: "1.0.0".to_owned(),
            kind: PackKind::Identity,
            layer: PackLayer::IdentityHistory,
            compatible_game_versions: vec!["0.1.0".to_owned()],
            parent_pack_id: Some("pck_orchbase1".to_owned()),
            author: "Orchestrator fixture".to_owned(),
            attribution: "AS24 identity".to_owned(),
            categories: vec![
                PackCategory::Programs,
                PackCategory::Conferences,
                PackCategory::Identities,
                PackCategory::Logos,
            ],
            assets: vec![AssetDescriptor {
                relative_path: "logos/athens.svg".to_owned(),
                content_hash: logo_hash.clone(),
                kind: AssetKind::Logo,
            }],
            declared_content_hash: String::new(),
        },
        content: PackContent::Overlay(overlay),
    })
    .expect("identity pack");
    let import = PackImport {
        bundle: identity,
        observed_assets: vec![AssetObservation {
            relative_path: "logos/athens.svg".to_owned(),
            observed_hash: logo_hash,
        }],
    };
    let preview = preview_pack_application(&before, &import, &[]).expect("preview");
    let application =
        apply_pack_transaction(&before, &preview, TransactionDecision::Apply).expect("apply");
    assert_eq!(application.snapshot.history, before.history);
    assert_eq!(application.snapshot.history_digest, before.history_digest);
    (before, application.snapshot)
}

fn state_reference(
    aggregate: &sim_orchestrator::DynastyAggregate,
    domain: DomainKind,
) -> DomainStateReference {
    aggregate
        .domain_states
        .iter()
        .find(|state| state.domain == domain)
        .expect("domain reference")
        .clone()
}

fn invariant_snapshot(
    aggregate: &sim_orchestrator::DynastyAggregate,
    input: &DetailedGameInput,
    scheduled_day: u16,
    final_result: Option<&sim_models::DetailedGameResult>,
    transactions: &[String],
    history_after: &str,
    history_transition: HistoryTransition,
) -> CrossDomainInvariantSnapshot {
    let player_ids = input
        .home
        .players
        .iter()
        .chain(&input.away.players)
        .map(|player| player.id.clone())
        .collect::<Vec<_>>();
    let mut authority_claims = vec![
        AuthorityClaim {
            entity: EntityKey::Season(aggregate.season_id.clone()),
            authoritative_domain: DomainKind::World,
        },
        AuthorityClaim {
            entity: EntityKey::Program(input.home.program_id.clone()),
            authoritative_domain: DomainKind::World,
        },
        AuthorityClaim {
            entity: EntityKey::Program(input.away.program_id.clone()),
            authoritative_domain: DomainKind::World,
        },
        AuthorityClaim {
            entity: EntityKey::Game(input.game_id.clone()),
            authoritative_domain: DomainKind::World,
        },
        AuthorityClaim {
            entity: EntityKey::Coach(sim_models::CoachId::new("coa_00000001").expect("coach")),
            authoritative_domain: DomainKind::Programs,
        },
    ];
    authority_claims.extend(player_ids.into_iter().map(|player_id| AuthorityClaim {
        entity: EntityKey::Player(player_id),
        authoritative_domain: DomainKind::World,
    }));
    let rosters = [&input.home, &input.away]
        .into_iter()
        .map(|team| RosterInvariantEvidence {
            program_id: team.program_id.clone(),
            maximum_slots: 15,
            minimum_eligible_players: 5,
            player_ids: team
                .players
                .iter()
                .map(|player| player.id.clone())
                .collect(),
            eligible_player_ids: team
                .players
                .iter()
                .map(|player| player.id.clone())
                .collect(),
        })
        .collect();
    let games = vec![GameProgressEvidence {
        game_id: input.game_id.clone(),
        scheduled_day,
        status: if final_result.is_some() {
            GameProgressStatus::Final
        } else {
            GameProgressStatus::Scheduled
        },
        home_program_id: input.home.program_id.clone(),
        away_program_id: input.away.program_id.clone(),
        home_score: final_result.map(|result| result.home.points),
        away_score: final_result.map(|result| result.away.points),
        result_digest: final_result.map(|result| result.authoritative_digest.clone()),
    }];
    seal_invariant_snapshot(CrossDomainInvariantSnapshot {
        schema_version: ORCHESTRATOR_SCHEMA_VERSION,
        authority_claims,
        finances: vec![FinancialInvariantEvidence {
            program_id: input.home.program_id.clone(),
            spendable_capacity_cents: 10_000_000,
            guarantee_required_cents: 2_500_000,
            guarantee_reserved_cents: 2_500_000,
            cash_posted_cents: if transactions.is_empty() {
                0
            } else {
                2_000_000
            },
            endorsement_opportunity_cents: 200_000,
            endorsement_cash_applied_cents: 0,
            transaction_ids: transactions.to_vec(),
        }],
        rosters,
        games,
        history: HistoryInvariantEvidence {
            transition: history_transition,
            before_digest: aggregate.history_digest.clone(),
            after_digest: history_after.to_owned(),
            includes_previous_history: history_transition == HistoryTransition::Extended,
        },
        authoritative_digest: String::new(),
    })
    .expect("sealed invariants")
}

#[test]
fn one_season_coordinates_real_domain_effects_without_duplicating_authority() {
    let mut world = sim_world::create_generated_world(424_242, 2026).expect("world");
    let mut season = sim_world::generate_season_snapshot(&world).expect("season");
    let scheduled = season
        .schedule
        .games
        .iter()
        .find(|game| game.day == 160)
        .expect("opening nonconference game")
        .clone();
    let detailed = detailed_input(
        scheduled.id.clone(),
        scheduled.home_program_id.clone(),
        scheduled.away_program_id.clone(),
    );
    let as17_result = run_as17(&detailed);
    // A new game uses v3. The editor also references this game's digest
    // before the first transition, so a new result changes every checkpoint.
    assert_eq!(as17_result.engine_version, "possession-engine-v3");
    assert_eq!((as17_result.home.points, as17_result.away.points), (69, 60));
    let as17_digest = detailed_game_effect_digest(&as17_result).expect("AS17 digest");

    let mut recruiting = as06_compensation_led_soft_fixture().expect("AS06 fixture");
    // Both offers preserve the original fit for withdrawal. These baselines
    // are part of the recruiting state used to initialize the aggregate.
    let courtships = &recruiting.state.prospects[&recruiting.prospect_id].courtships;
    for id in [
        &recruiting.incumbent_program_id,
        &recruiting.challenger_program_id,
    ] {
        assert!(
            courtships[id].pre_offer_fit.is_some(),
            "missing baseline for {id}"
        );
    }
    let recruiting_before = recruiting_state_reference(&recruiting.state).expect("recruiting");
    let challenge = recruiting
        .state
        .apply_action(RecruitingAction::Challenge {
            prospect_id: recruiting.prospect_id.clone(),
            challenger_program_id: recruiting.challenger_program_id.clone(),
            trigger: ChallengeTrigger::DecisiveOffer,
            signing_exception: None,
        })
        .expect("AS06 challenge");
    let RecruitingActionResult::Challenge(challenge) = challenge else {
        panic!("expected challenge");
    };
    assert_eq!(challenge.outcome, ChallengeOutcome::Flipped);
    let recruiting_after = recruiting_state_reference(&recruiting.state).expect("recruiting");

    let (mut economy, transfer_request) = as03_multiyear_buyout_fixture().expect("AS03 fixture");
    let economy_before = economy_state_reference(&economy, 0).expect("economy");
    let transfer = economy
        .apply_action(EconomyAction::CompleteTransfer {
            request: transfer_request,
        })
        .expect("AS03 transfer");
    let sim_economy::EconomyActionResult::Transfer(transfer) = transfer else {
        panic!("expected transfer");
    };
    assert_eq!(transfer.remaining_old_guarantee, 400_000_000);
    assert_eq!(transfer.required_buyout, 200_000_000);
    let economy_after = economy_state_reference(&economy, 1).expect("economy");

    let careers_before =
        sim_careers::CareersState::new("orchestrator-v1", 8, 0, sim_careers::canonical_calendar())
            .expect("careers");
    let careers_before = careers_state_reference(&careers_before).expect("careers");
    let careers = canonical_full_draft_cycle_fixture(5).expect("draft cycle");
    let careers_after = careers_state_reference(&careers).expect("careers");

    let limited_pair =
        sim_development::recalculate_pair_familiarity(pair(0, 20)).expect("practice pair");
    let shared_pair =
        sim_development::recalculate_pair_familiarity(pair(800, 2)).expect("shared-floor pair");
    assert!(shared_pair.familiarity.value() > limited_pair.familiarity.value() + 300);
    let development_before = pair_familiarity_reference(&limited_pair, 0).expect("development");
    let development_after = pair_familiarity_reference(&shared_pair, 1).expect("development");

    let mut programs = as21_booster_hotseat_fixture(true).expect("AS21 fixture");
    let programs_before = programs_state_reference(&programs).expect("programs");
    let evaluation = programs
        .apply_action(ProgramsAction::EvaluateSeason {
            action_id: "orchestrator-as21-evaluation".to_owned(),
            program_id: "central".to_owned(),
            outcome: underperformance(),
            base_plan_quality: 600,
            user_override: true,
        })
        .expect("AS21 evaluation");
    let sim_programs::ProgramsActionResult::Season { security, .. } = evaluation else {
        panic!("expected season evaluation");
    };
    assert!(
        security
            .factors
            .iter()
            .any(|factor| factor.factor == "booster-promise-underperformance")
    );
    let programs_after = programs_state_reference(&programs).expect("programs");

    let ai_snapshot = canonical_snapshot();
    let planner = StrategicAiPlanner::new(17, "orchestrator-ai-v1").expect("planner");
    let ai_plan = planner.plan(&ai_snapshot).expect("AI plan");
    assert!(ai_plan.validation.valid);
    assert_eq!(
        canonical_difficulty(DifficultyTier::Standard),
        ai_snapshot.difficulty
    );
    let ai_reference = ai_plan_reference(&ai_snapshot, &ai_plan, 0).expect("AI");
    let economy_digest_before_translation = economy.authoritative_digest().expect("economy digest");
    let mut id_registry = ai_id_registry(&ai_snapshot, detailed.home.program_id.clone());
    id_registry
        .register(
            DomainKind::World,
            "scheduled-game",
            scheduled.id.as_str(),
            CanonicalEntityId::Game(scheduled.id.clone()),
        )
        .expect("world game binding");
    let resolved_game = id_registry
        .resolve(
            DomainKind::World,
            "scheduled-game",
            scheduled.id.as_str(),
            CanonicalIdKind::Game,
        )
        .expect("resolve world game")
        .clone();
    assert_eq!(
        id_registry
            .source_for(DomainKind::World, "scheduled-game", &resolved_game)
            .expect("round-trip world game")
            .raw_id,
        scheduled.id.as_str()
    );
    assert!(
        id_registry
            .register(
                DomainKind::World,
                "scheduled-game",
                "duplicate-game-alias",
                resolved_game.clone(),
            )
            .is_err(),
        "canonical collisions in one source namespace must be rejected"
    );
    assert!(
        id_registry
            .resolve(
                DomainKind::World,
                "scheduled-game",
                scheduled.id.as_str(),
                CanonicalIdKind::Program,
            )
            .is_err()
    );
    let translation =
        translate_ai_recommendations(&ai_snapshot, &ai_plan, &id_registry).expect("AI translation");
    assert!(!translation.requests.is_empty());
    assert!(translation.requests.iter().all(|request| {
        request.execution_boundary
            == RequestExecutionBoundary::RecommendationOnlyDomainEngineRequired
            && matches!(
                request.request.target_domain(),
                DomainKind::Recruiting
                    | DomainKind::Economy
                    | DomainKind::Careers
                    | DomainKind::Programs
            )
    }));
    assert!(translation.requests.iter().any(|request| matches!(
        request.request,
        TranslatedActionRequest::EconomyReserve { .. }
    )));
    assert!(
        !translation.blockers.is_empty(),
        "unsupported recommendations must remain explicit blockers"
    );
    assert_eq!(
        economy.authoritative_digest().expect("economy digest"),
        economy_digest_before_translation,
        "request translation must not post to the economy ledger"
    );

    let empty_history = HistoryStore::default();
    let postseason_before = history_state_reference(&empty_history).expect("history");
    let selection = run_selection(&postseason_selection_input()).expect("selection");
    let postseason_selection = selection_state_reference(&selection, 1).expect("selection ref");
    let (history, rollover) = complete_postseason();
    assert_eq!(history.archives.len(), 1);
    assert_eq!(rollover.history_digest, history.authoritative_digest);
    let postseason_after = rollover_state_reference(&rollover).expect("rollover ref");

    let (editor_before, editor_after) = as24_editor_snapshots(
        world.save_id.clone(),
        &as17_digest,
        detailed.home.program_id.clone(),
        detailed.away.program_id.clone(),
    );
    assert_eq!(
        editor_before
            .resolved_state
            .programs
            .iter()
            .map(|program| &program.id)
            .collect::<Vec<_>>(),
        editor_after
            .resolved_state
            .programs
            .iter()
            .map(|program| &program.id)
            .collect::<Vec<_>>()
    );
    let editor_before_ref = editor_snapshot_reference(&editor_before, 0).expect("editor");
    let editor_after_ref = editor_snapshot_reference(&editor_after, 1).expect("editor");

    let initial_world = world_state_reference(&world, &season).expect("world ref");
    let mut aggregate = create_dynasty_aggregate(
        world.save_id.clone(),
        world.calendar.season_id.clone(),
        world.calendar.season_year,
        0,
        WorkflowPhase::OffseasonReview,
        vec![
            initial_world,
            recruiting_before,
            economy_before,
            careers_before,
            development_before,
            programs_before,
            postseason_before.clone(),
            ai_reference,
            editor_before_ref,
        ],
        postseason_before.authoritative_digest,
    )
    .expect("aggregate");
    assert!(verify_dynasty_aggregate_digest(&aggregate));

    let phase_days = [
        (WorkflowPhase::DraftRetention, 10),
        (WorkflowPhase::TransferWindow, 30),
        (WorkflowPhase::Recruiting, 60),
        (WorkflowPhase::AgreementsFundraising, 90),
        (WorkflowPhase::RosterFinalization, 110),
        (WorkflowPhase::Preseason, 120),
        (WorkflowPhase::EarlySigning, 140),
        (WorkflowPhase::NonConference, 160),
        (WorkflowPhase::Conference, 220),
        (WorkflowPhase::ConferenceTournament, 300),
        (WorkflowPhase::NationalPostseason, 315),
        (WorkflowPhase::ArchiveRollover, 350),
    ];
    let mut transactions = Vec::<String>::new();
    let mut game_final = false;
    let mut checkpoint_goldens = Vec::new();
    let mut previous_clock: Option<CanonicalSeasonClock> = None;
    for (phase, target_day) in phase_days {
        let command = TransitionCommand {
            request_id: format!("season-2026-{phase:?}").to_lowercase(),
            expected_aggregate_digest: aggregate.authoritative_digest.clone(),
            advance_kind: AdvanceKind::Phase,
            target_season_id: aggregate.season_id.clone(),
            target_season_year: aggregate.season_year,
            target_day,
            target_phase: phase,
            additional_actions: if phase == WorkflowPhase::Preseason {
                vec![ExternalActionKind::PreviewOrApplyIdentityPack]
            } else {
                Vec::new()
            },
        };
        let draft = draft_transition(&aggregate, command).expect("draft");
        let calendar_plan =
            sim_world::plan_season_advance(&world, &season, target_day - aggregate.day, |_| false)
                .expect("world calendar plan");
        let calendar_reference =
            world_state_reference(&calendar_plan.world, &calendar_plan.season).expect("calendar");
        world = calendar_plan.world;
        season = calendar_plan.season;
        let clock =
            CanonicalSeasonClock::from_world(&world, &season, phase).expect("canonical clock");
        if let Some(previous) = &previous_clock {
            previous
                .validate_successor(&clock)
                .expect("monotonic season clock");
        }
        previous_clock = Some(clock);
        let scheduled_reference = if phase == WorkflowPhase::NonConference {
            season = sim_world::record_game_result(
                &season,
                &world,
                &scheduled.id,
                as17_result.home.points,
                as17_result.away.points,
            )
            .expect("record AS17 result");
            game_final = true;
            world_state_reference(&world, &season).expect("recorded game")
        } else {
            calendar_reference.clone()
        };

        let mut domain_outputs = aggregate
            .domain_states
            .iter()
            .map(|state| (state.domain, state.clone()))
            .collect::<BTreeMap<_, _>>();
        let receipts = draft
            .requirements
            .iter()
            .map(|requirement| {
                let output = match requirement.kind {
                    ExternalActionKind::AdvanceCalendar => calendar_reference.clone(),
                    ExternalActionKind::ResolveScheduledGames => scheduled_reference.clone(),
                    ExternalActionKind::PlanAiPrograms => domain_outputs[&DomainKind::Ai].clone(),
                    ExternalActionKind::ResolveRecruitingWindow
                        if phase == WorkflowPhase::Recruiting =>
                    {
                        recruiting_after.clone()
                    }
                    ExternalActionKind::ReconcileContractsAndPayments
                        if phase == WorkflowPhase::TransferWindow =>
                    {
                        if transactions.is_empty() {
                            transactions.push("txn-as03-buyout".to_owned());
                        }
                        economy_after.clone()
                    }
                    ExternalActionKind::ResolvePortalDraftAndEligibility
                        if phase == WorkflowPhase::DraftRetention =>
                    {
                        careers_after.clone()
                    }
                    ExternalActionKind::ResolveDevelopmentRecoveryAcademicsDiscipline
                        if phase == WorkflowPhase::Preseason =>
                    {
                        development_after.clone()
                    }
                    ExternalActionKind::ResolveProgramExpectationsAndJobs
                        if phase == WorkflowPhase::ArchiveRollover =>
                    {
                        programs_after.clone()
                    }
                    ExternalActionKind::SelectArchiveAndRolloverPostseason
                        if phase == WorkflowPhase::NationalPostseason =>
                    {
                        postseason_selection.clone()
                    }
                    ExternalActionKind::SelectArchiveAndRolloverPostseason
                        if phase == WorkflowPhase::ArchiveRollover =>
                    {
                        postseason_after.clone()
                    }
                    ExternalActionKind::PreviewOrApplyIdentityPack => editor_after_ref.clone(),
                    _ => domain_outputs[&requirement.domain].clone(),
                };
                let previous = domain_outputs[&requirement.domain].clone();
                let status = if output == previous {
                    ExternalActionStatus::NoOp
                } else {
                    ExternalActionStatus::Applied
                };
                domain_outputs.insert(requirement.domain, output.clone());
                let effect_digest = if requirement.kind == ExternalActionKind::ResolveScheduledGames
                    && phase == WorkflowPhase::NonConference
                {
                    as17_digest.clone()
                } else if requirement.kind == ExternalActionKind::SelectArchiveAndRolloverPostseason
                    && phase == WorkflowPhase::ArchiveRollover
                {
                    rollover.authoritative_digest.clone()
                } else if status == ExternalActionStatus::Applied {
                    output.authoritative_digest.clone()
                } else {
                    hash(&format!("noop:{}", requirement.action_id))
                };
                seal_external_action_receipt(requirement, status, output, effect_digest)
                    .expect("receipt")
            })
            .collect::<Vec<_>>();
        let history_after = if phase == WorkflowPhase::ArchiveRollover {
            history.authoritative_digest.as_str()
        } else {
            aggregate.history_digest.as_str()
        };
        let invariants = invariant_snapshot(
            &aggregate,
            &detailed,
            scheduled.day,
            game_final.then_some(&as17_result),
            &transactions,
            history_after,
            if phase == WorkflowPhase::ArchiveRollover {
                HistoryTransition::Extended
            } else {
                HistoryTransition::Preserved
            },
        );
        validate_invariant_snapshot(&invariants, &aggregate.history_digest, target_day)
            .expect("invariants");

        if phase == WorkflowPhase::DraftRetention {
            let blocked =
                plan_transition(&aggregate, &draft, &[], &invariants, None).expect("blocker plan");
            assert_eq!(blocked.status, sim_orchestrator::PlanStatus::Blocked);
            assert_eq!(
                apply_transition(&aggregate, &blocked)
                    .expect("blocked apply")
                    .outcome,
                ApplyOutcome::Blocked
            );
            let cancelled = plan_transition(
                &aggregate,
                &draft,
                &[],
                &invariants,
                Some(CheckpointKind::Calendar),
            )
            .expect("cancelled plan");
            let cancellation = apply_transition(&aggregate, &cancelled).expect("cancel");
            assert_eq!(cancellation.outcome, ApplyOutcome::Cancelled);
            assert_eq!(cancellation.aggregate, aggregate);

            let mut invalid_invariants = invariants.clone();
            invalid_invariants.finances[0].endorsement_cash_applied_cents = 1;
            let invalid_invariants =
                seal_invariant_snapshot(invalid_invariants).expect("sealed invalid snapshot");
            assert!(
                plan_transition(&aggregate, &draft, &receipts, &invalid_invariants, None).is_err()
            );

            let assert_invariant_rejected = |candidate: CrossDomainInvariantSnapshot| {
                let candidate =
                    seal_invariant_snapshot(candidate).expect("sealed invalid snapshot");
                assert!(plan_transition(&aggregate, &draft, &receipts, &candidate, None).is_err());
            };
            let mut duplicate_authority = invariants.clone();
            duplicate_authority
                .authority_claims
                .push(duplicate_authority.authority_claims[0].clone());
            assert_invariant_rejected(duplicate_authority);

            let mut duplicated_roster_player = invariants.clone();
            let duplicated_player = duplicated_roster_player.rosters[0].player_ids[0].clone();
            duplicated_roster_player.rosters[1]
                .player_ids
                .push(duplicated_player.clone());
            duplicated_roster_player.rosters[1]
                .eligible_player_ids
                .push(duplicated_player);
            assert_invariant_rejected(duplicated_roster_player);

            let mut unfunded = invariants.clone();
            unfunded.finances[0].guarantee_required_cents = 9_000_000;
            assert_invariant_rejected(unfunded);

            let mut duplicate_transaction = invariants.clone();
            duplicate_transaction.finances[0].transaction_ids =
                vec!["txn-duplicate".to_owned(), "txn-duplicate".to_owned()];
            assert_invariant_rejected(duplicate_transaction);

            let mut premature_result = invariants.clone();
            premature_result.games[0].status = GameProgressStatus::Final;
            premature_result.games[0].home_score = Some(80);
            premature_result.games[0].away_score = Some(70);
            premature_result.games[0].result_digest = Some(hash("premature"));
            assert_invariant_rejected(premature_result);

            let mut lost_history = invariants.clone();
            lost_history.history.after_digest = hash("lost-history");
            assert_invariant_rejected(lost_history);
        }

        let plan =
            plan_transition(&aggregate, &draft, &receipts, &invariants, None).expect("ready plan");
        assert_eq!(plan.status, sim_orchestrator::PlanStatus::Ready);
        let applied = apply_transition(&aggregate, &plan).expect("atomic apply");
        assert_eq!(applied.outcome, ApplyOutcome::Applied);
        assert!(verify_transition_apply_result_digest(&applied));
        let replay = apply_transition(&applied.aggregate, &plan).expect("idempotent replay");
        assert_eq!(replay.outcome, ApplyOutcome::AlreadyApplied);
        assert_eq!(replay.aggregate, applied.aggregate);
        aggregate = applied.aggregate;
        checkpoint_goldens.push(
            aggregate
                .checkpoints
                .last()
                .expect("checkpoint")
                .authoritative_digest
                .clone(),
        );
    }

    assert_eq!(aggregate.phase, WorkflowPhase::ArchiveRollover);
    assert_eq!(aggregate.day, 350);
    assert_eq!(aggregate.revision, 12);
    assert_eq!(aggregate.history_digest, history.authoritative_digest);
    assert_eq!(aggregate.checkpoints.len(), 12);
    assert_eq!(checkpoint_goldens.len(), 12);
    let mut final_clock = previous_clock.expect("final season clock");
    assert_eq!(final_clock.workflow_phase, WorkflowPhase::ArchiveRollover);
    let postseason_boundary =
        build_postseason_boundary_input(&world, &season).expect("postseason boundary");
    final_clock
        .observe_recruiting(&recruiting.state)
        .expect("recruiting clock observation");
    let aligned_economy =
        sim_economy::EconomyState::new("orchestrator-clock-v1", 99, 2026, Default::default());
    final_clock
        .observe_economy(&aligned_economy)
        .expect("economy clock observation");
    final_clock
        .observe_careers(&careers)
        .expect("careers clock observation");
    final_clock
        .observe_development(
            &season.season_id,
            120,
            1,
            development_after.authoritative_digest.clone(),
        )
        .expect("development clock observation");
    final_clock
        .observe_programs(&programs)
        .expect("programs clock observation");
    final_clock
        .observe_postseason(
            &season.season_id,
            1,
            postseason_boundary.authoritative_digest.clone(),
        )
        .expect("postseason clock observation");
    assert_eq!(
        final_clock
            .observations
            .iter()
            .map(|observation| observation.domain)
            .collect::<std::collections::BTreeSet<_>>(),
        [
            DomainKind::World,
            DomainKind::Recruiting,
            DomainKind::Economy,
            DomainKind::Careers,
            DomainKind::Development,
            DomainKind::Programs,
            DomainKind::Postseason,
        ]
        .into_iter()
        .collect()
    );
    let fact_ids = postseason_boundary
        .facts
        .iter()
        .map(|fact| fact.fact_id.as_str())
        .collect::<std::collections::BTreeSet<_>>();
    assert!(
        postseason_boundary
            .game_results
            .iter()
            .all(|game| { fact_ids.contains(game.source_fact_id.as_str()) })
    );
    assert!(
        postseason_boundary
            .selection
            .automatic_bids
            .iter()
            .all(|bid| { fact_ids.contains(bid.source_fact_id.as_str()) })
    );
    for bid in &postseason_boundary.selection.automatic_bids {
        let fact = postseason_boundary
            .facts
            .iter()
            .find(|fact| fact.fact_id == bid.source_fact_id)
            .expect("automatic-bid fact");
        assert_eq!(fact.kind, FactKind::ConferenceChampion);
        assert_eq!(
            fact.subjects,
            [HistoricalEntity::Program(bid.champion_id.clone())]
        );
        assert_eq!(fact.numeric_value, None);
    }
    assert_eq!(
        run_selection(&postseason_boundary.selection)
            .expect("selection from world boundary")
            .national_field
            .len(),
        68
    );
    assert!(aggregate.authority_registry.iter().any(|claim| {
        claim.entity == EntityKey::Game(detailed.game_id.clone())
            && claim.authoritative_domain == DomainKind::World
    }));
    assert_eq!(
        aggregate.observed_financial_transaction_ids,
        vec!["txn-as03-buyout".to_owned()]
    );
    assert_eq!(
        state_reference(&aggregate, DomainKind::Recruiting),
        recruiting_after
    );
    assert_eq!(
        state_reference(&aggregate, DomainKind::Economy),
        economy_after
    );
    assert_eq!(
        state_reference(&aggregate, DomainKind::Careers),
        careers_after
    );
    assert_eq!(
        state_reference(&aggregate, DomainKind::Development),
        development_after
    );
    assert_eq!(
        state_reference(&aggregate, DomainKind::Programs),
        programs_after
    );
    assert_eq!(
        state_reference(&aggregate, DomainKind::Postseason),
        postseason_after
    );
    assert_eq!(
        state_reference(&aggregate, DomainKind::Editor),
        editor_after_ref
    );
    assert_eq!(
        aggregate.authoritative_digest,
        "6943f36e212b6dd894d77fa6f1691adbc53ae3e85defd517ccb98c0f11eb7658"
    );
    assert_eq!(
        checkpoint_goldens,
        [
            "68b69d5e2ff94365e270970793f31fce3ae600ea57ded16b73724c445ba21635",
            "310df9b0033f019c8de048b15b4ba35451729b98c111d31c753ba43acd74b7aa",
            "1a9ed3f3bf104b604735de49700c006f450fc09b8e137e86a82bd971d16d6faa",
            "4009964567b95a29705bfa1d77546dcb01360dd7caa7bfae9d01986754a0d198",
            "d065149e06d73d8c4d9ae8266ba833a9c5a5280c9c184aa84d030dc9f904ea15",
            "9670a6c4074a3e81ec3a3e20e5444a72ff0ad8ca01dab035194a603903ccb3ee",
            "0e74a580252ac3db4b3b1dd53681208bce16d94415dae5cd43ad3ca7b79f11cb",
            "6bf01c43e05cc282908c6630ddbeebe8134cffd6764996231b85c8cc4cc99300",
            "3da1d2810b8ff60d9f4e98275e63619acc85acf8249ff9deb36104ba4bc8ebe6",
            "06dd64e1cfd42c16be058a523efc6be51d17b668865bd24c2cdb73d5107e0e34",
            "ab69f0711aa18402ab6401a6599df52bb0c1b6c643233eea8d78ba8f56d3aee7",
            "fcb0408017b8ffeda66d41fa389ba0ca9ee7244e6cabb3ed5a40c14b5dfdf5f4",
        ]
    );
}
