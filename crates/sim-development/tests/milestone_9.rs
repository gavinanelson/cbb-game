use sim_development::{
    AcademicState, AvailabilityState, ChemistryContext, DEVELOPMENT_SCHEMA_VERSION, DecisionKind,
    DevelopmentCheckpointInput, DevelopmentPlayer, DisciplineState, ExplanationFactor,
    FreshmanClassInput, LeadershipContext, LeadershipProfile, LeadershipStyle, MoraleState,
    PairFamiliarity, PairKey, PeopleCheckpointInput, PotentialProfile, PromiseKind, PromiseStatus,
    RecoveryCheckpointInput, RolePromise, Score, ScoutingRequest, SkillFocus, TendencyFocus,
    TrainingPlan, assess_leadership, calculate_lineup_chemistry, generate_freshman_class,
    project_three_point_profile, recalculate_pair_familiarity, resolve_development_checkpoint,
    resolve_people_checkpoint, resolve_recovery_checkpoint, scout_development_player,
    scouting_truth_digest, verify_development_checkpoint_digest, verify_freshman_class_digest,
    verify_people_checkpoint_digest, verify_recovery_checkpoint_digest,
    verify_scouting_report_digest,
};
use sim_models::{
    PersonalityArchetype, PlayerAttributes, PlayerId, PlayerPersonality, PlayerTendencies, Rating,
    Scale100,
};

fn score(value: u16) -> Score {
    Score::new(value).expect("bounded score")
}

fn rating(value: u8) -> Rating {
    Rating::new(value).expect("bounded rating")
}

fn scale(value: u8) -> Scale100 {
    Scale100::new(value).expect("bounded tendency")
}

fn player_id(index: u8) -> PlayerId {
    PlayerId::new(format!("ply_{index:08}")).expect("valid player ID")
}

fn attributes(value: u8) -> PlayerAttributes {
    PlayerAttributes {
        finishing: rating(value),
        midrange: rating(value),
        three_point: rating(value),
        free_throw: rating(value),
        ball_handling: rating(value),
        passing: rating(value),
        perimeter_defense: rating(value),
        interior_defense: rating(value),
        offensive_rebounding: rating(value),
        defensive_rebounding: rating(value),
        speed: rating(value),
        strength: rating(value),
        athleticism: rating(value),
        stamina: rating(value),
        basketball_iq: rating(value),
    }
}

fn tendencies(value: u8) -> PlayerTendencies {
    PlayerTendencies {
        usage: scale(value),
        pass_versus_shoot: scale(value),
        rim_frequency: scale(value),
        midrange_frequency: scale(value),
        three_point_frequency: scale(value),
        catch_and_shoot: scale(value),
        pull_up: scale(value),
        drive_frequency: scale(value),
        post_up_frequency: scale(value),
        pick_and_roll_handler: scale(value),
        pick_and_roll_screener: scale(value),
        isolation_frequency: scale(value),
        off_ball_movement: scale(value),
        transition_aggression: scale(value),
        offensive_rebound_aggression: scale(value),
        on_ball_pressure: scale(value),
        help_aggression: scale(value),
        steal_attempts: scale(value),
        block_attempts: scale(value),
        foul_aggression: scale(value),
        rebounding_commitment: scale(value),
        switching_comfort: scale(value),
    }
}

fn academics(standing: u16, risk: u16) -> AcademicState {
    AcademicState {
        standing: score(standing),
        support_level: score(700),
        eligibility_risk: score(risk),
        eligible: risk < 850,
    }
}

fn discipline(risk: u16) -> DisciplineState {
    DisciplineState {
        conduct: score(800),
        incident_risk: score(risk),
        active_suspension_games: 0,
        incident_count: 0,
    }
}

fn availability() -> AvailabilityState {
    AvailabilityState {
        short_term_fatigue: score(250),
        long_term_workload: score(300),
        injury: None,
        available: true,
    }
}

fn development_player(
    index: u8,
    three_point_ability: u8,
    three_point_tendency: u8,
) -> DevelopmentPlayer {
    let mut player_attributes = attributes(65);
    player_attributes.three_point = rating(three_point_ability);
    let mut player_tendencies = tendencies(50);
    player_tendencies.three_point_frequency = scale(three_point_tendency);
    DevelopmentPlayer {
        schema_version: DEVELOPMENT_SCHEMA_VERSION,
        player_id: player_id(index),
        age: 19,
        attributes: player_attributes,
        tendencies: player_tendencies,
        personality: PlayerPersonality {
            drive: scale(80),
            team_orientation: scale(75),
            stability: scale(70),
            coachability: scale(85),
            presence: scale(60),
            archetype: PersonalityArchetype::LoyalDeveloper,
        },
        potential: PotentialProfile {
            true_ceiling: 92,
            staff_range: [82, 94],
            confidence: score(550),
            late_bloomer: false,
        },
        availability: availability(),
        academics: academics(800, 100),
        discipline: discipline(100),
    }
}

fn morale_state(index: u8, value: u16) -> MoraleState {
    MoraleState {
        schema_version: DEVELOPMENT_SCHEMA_VERSION,
        player_id: player_id(index),
        morale: score(value),
        coach_trust: score(value),
        role_satisfaction: score(value),
        team_outlook: score(value),
        teammate_connection: score(value),
        agreement_satisfaction: score(value),
        draft_outlook: score(value),
        location_fit: score(value),
        portal_risk: score(1_000 - value),
        explanations: vec![ExplanationFactor {
            code: "fixture".to_owned(),
            impact: 0,
            summary: "Fixture baseline.".to_owned(),
        }],
    }
}

fn pair(shared_possessions: u32, shared_practices: u16) -> PairFamiliarity {
    PairFamiliarity {
        schema_version: DEVELOPMENT_SCHEMA_VERSION,
        pair: PairKey::new(player_id(1), player_id(2)).expect("distinct pair"),
        shared_possessions,
        shared_practices,
        shared_seasons: 0,
        tactical_familiarity: score(300),
        role_compatibility: score(500),
        personal_affinity: score(500),
        communication_trust: score(500),
        familiarity: score(0),
        explanations: Vec::new(),
    }
}

fn leader(
    index: u8,
    style: LeadershipStyle,
    influence: u16,
    presence: u8,
    team_orientation: u8,
    role: u16,
    alpha_status: bool,
) -> LeadershipProfile {
    LeadershipProfile {
        player_id: player_id(index),
        style,
        influence: score(influence),
        presence: scale(presence),
        team_orientation: scale(team_orientation),
        role_satisfaction: score(role),
        alpha_status,
    }
}

#[test]
fn as11_shared_floor_time_dominates_limited_practice_with_diminishing_returns() {
    let shared_floor = recalculate_pair_familiarity(pair(800, 2)).expect("valid pair");
    let limited_practice = recalculate_pair_familiarity(pair(0, 20)).expect("valid pair");
    let first_800 = recalculate_pair_familiarity(pair(800, 0))
        .expect("valid pair")
        .familiarity
        .value();
    let next_800 = recalculate_pair_familiarity(pair(1_600, 0))
        .expect("valid pair")
        .familiarity
        .value()
        - first_800;

    assert!(shared_floor.familiarity.value() > limited_practice.familiarity.value() + 300);
    assert!(next_800 < first_800);
    assert_eq!(shared_floor.explanations[0].code, "shared-possessions");
}

#[test]
fn as12_leadership_is_dimensional_and_alpha_tension_is_conditional() {
    let neutral_context = LeadershipContext {
        team_success: score(650),
        usage_conflict: score(250),
        recent_adversity: score(300),
    };
    let complementary = assess_leadership(
        &[
            leader(1, LeadershipStyle::VocalOrganizer, 820, 80, 85, 800, false),
            leader(
                2,
                LeadershipStyle::EmotionalStabilizer,
                780,
                70,
                90,
                850,
                false,
            ),
        ],
        &neutral_context,
    )
    .expect("valid leadership");
    let no_leader = assess_leadership(&[], &neutral_context).expect("valid leadership");
    assert!(complementary.organization > no_leader.organization);
    assert!(complementary.emotional_stability > no_leader.emotional_stability);
    assert_eq!(complementary.alpha_tension_risk, score(80));

    let tension = assess_leadership(
        &[
            leader(6, LeadershipStyle::VocalOrganizer, 850, 90, 40, 300, true),
            leader(
                4,
                LeadershipStyle::CompetitiveEnforcer,
                800,
                88,
                45,
                350,
                true,
            ),
            leader(
                5,
                LeadershipStyle::TacticalCommunicator,
                780,
                85,
                55,
                400,
                true,
            ),
        ],
        &LeadershipContext {
            team_success: score(300),
            usage_conflict: score(900),
            recent_adversity: score(700),
        },
    )
    .expect("valid leadership");
    assert!(tension.alpha_tension_risk.value() >= 850);
    assert!(
        tension
            .explanations
            .iter()
            .any(|factor| factor.code == "conditional-alpha-tension")
    );
}

#[test]
fn public_people_and_chemistry_boundaries_reject_inconsistent_derived_state() {
    let mut people = PeopleCheckpointInput {
        schema_version: DEVELOPMENT_SCHEMA_VERSION,
        save_seed: "9001".to_owned(),
        season_id: "ssn-test".to_owned(),
        checkpoint_id: "week-04".to_owned(),
        state: morale_state(1, 800),
        promises: Vec::new(),
        team_success: score(750),
        individual_performance: score(700),
        recent_role: score(800),
        relationship_events: Vec::new(),
        leadership_tension: score(100),
        academics: academics(850, 100),
        discipline: discipline(100),
        availability: availability(),
    };
    people.state.schema_version = DEVELOPMENT_SCHEMA_VERSION + 1;
    assert!(resolve_people_checkpoint(&people).is_err());

    let context = LeadershipContext {
        team_success: score(500),
        usage_conflict: score(500),
        recent_adversity: score(500),
    };
    let duplicate = leader(1, LeadershipStyle::VocalOrganizer, 800, 80, 80, 800, false);
    assert!(assess_leadership(&[duplicate.clone(), duplicate], &context).is_err());

    let leadership = assess_leadership(&[], &context).expect("valid empty leadership roster");
    let mut forged = pair(0, 0);
    forged.familiarity = score(1_000);
    let lineup = ChemistryContext {
        players: [
            player_id(1),
            player_id(2),
            player_id(3),
            player_id(4),
            player_id(5),
        ],
        pair_familiarity: vec![forged],
        system_familiarity: score(500),
        role_clarity: score(500),
        usage_compatibility: score(500),
        defensive_communication: score(500),
        current_morale: score(500),
        coach_trust: score(500),
        leadership,
    };
    assert!(calculate_lineup_chemistry(&lineup).is_err());
}

#[test]
fn chemistry_effects_are_specific_and_narrower_than_talent() {
    let leadership = assess_leadership(
        &[leader(
            1,
            LeadershipStyle::QuietExampleSetter,
            750,
            70,
            90,
            800,
            false,
        )],
        &LeadershipContext {
            team_success: score(600),
            usage_conflict: score(300),
            recent_adversity: score(200),
        },
    )
    .expect("valid leadership");
    let context = ChemistryContext {
        players: [
            player_id(1),
            player_id(2),
            player_id(3),
            player_id(4),
            player_id(5),
        ],
        pair_familiarity: vec![recalculate_pair_familiarity(pair(900, 20)).expect("valid pair")],
        system_familiarity: score(900),
        role_clarity: score(850),
        usage_compatibility: score(800),
        defensive_communication: score(825),
        current_morale: score(700),
        coach_trust: score(750),
        leadership,
    };
    let result = calculate_lineup_chemistry(&context).expect("valid chemistry");
    let effects = [
        result.effects.turnover_risk_basis_points,
        result.effects.off_ball_timing_basis_points,
        result.effects.help_rotation_basis_points,
        result.effects.switching_basis_points,
        result.effects.transition_organization_basis_points,
        result.effects.late_game_composure_basis_points,
    ];
    assert!(effects.iter().all(|effect| effect.abs() <= 250));
    assert!(
        result
            .explanations
            .iter()
            .any(|factor| factor.code == "bounded-specific-effects")
    );
}

#[test]
fn as13_stable_routine_is_passive_but_endangered_promise_creates_one_explained_decision() {
    let stable = PeopleCheckpointInput {
        schema_version: DEVELOPMENT_SCHEMA_VERSION,
        save_seed: "9001".to_owned(),
        season_id: "ssn-test".to_owned(),
        checkpoint_id: "week-04".to_owned(),
        state: morale_state(1, 800),
        promises: Vec::new(),
        team_success: score(750),
        individual_performance: score(700),
        recent_role: score(800),
        relationship_events: Vec::new(),
        leadership_tension: score(100),
        academics: academics(850, 100),
        discipline: discipline(100),
        availability: availability(),
    };
    let stable_result = resolve_people_checkpoint(&stable).expect("valid people checkpoint");
    assert!(stable_result.inbox.is_empty());
    assert_eq!(stable_result.passive_interactions.len(), 1);
    assert!(verify_people_checkpoint_digest(&stable_result));
    assert_eq!(
        stable_result.authoritative_digest,
        "a652213df647fbc2d677832722733385c53a5eac168902ac34756b66ea651213"
    );

    let endangered = PeopleCheckpointInput {
        checkpoint_id: "week-12".to_owned(),
        state: morale_state(2, 100),
        promises: vec![RolePromise {
            promise_id: "promise-start".to_owned(),
            kind: PromiseKind::StartingRole,
            expected_minimum: score(800),
            observed: score(100),
            minimum_sample: 5,
            current_sample: 12,
            importance: score(1_000),
            status: PromiseStatus::OnTrack,
        }],
        team_success: score(150),
        individual_performance: score(200),
        recent_role: score(50),
        ..stable
    };
    let endangered_result =
        resolve_people_checkpoint(&endangered).expect("valid people checkpoint");
    assert_eq!(endangered_result.inbox.len(), 1);
    assert_eq!(
        endangered_result.inbox[0].kind,
        DecisionKind::RolePromiseAtRisk
    );
    assert!(!endangered_result.inbox[0].causes.is_empty());
    assert_eq!(endangered_result.promises[0].status, PromiseStatus::Broken);
    assert!(verify_people_checkpoint_digest(&endangered_result));
    assert_eq!(
        endangered_result.authoritative_digest,
        "fc6890d936cd1a5b065d888bb372dc6756cad18f66fcf589df6e96de306e9861"
    );
}

#[test]
fn recovery_academics_and_discipline_are_deterministic_bounded_checkpoints() {
    let baseline = RecoveryCheckpointInput {
        schema_version: DEVELOPMENT_SCHEMA_VERSION,
        save_seed: "20260315".to_owned(),
        player_id: player_id(6),
        checkpoint_id: "recovery-01".to_owned(),
        days: 7,
        minutes_load: score(650),
        travel_load: score(500),
        recovery_emphasis: score(700),
        sports_medicine: score(800),
        academic_load: score(600),
        academic_support: score(750),
        team_culture: score(800),
        availability: availability(),
        academics: academics(650, 250),
        discipline: discipline(300),
    };
    let first = resolve_recovery_checkpoint(&baseline).expect("valid recovery");
    let second = resolve_recovery_checkpoint(&baseline).expect("valid recovery");
    assert_eq!(first, second);
    assert!(verify_recovery_checkpoint_digest(&first));
    assert!(first.availability.short_term_fatigue.value() <= Score::MAX);
    assert!(first.academics.eligibility_risk.value() <= Score::MAX);
    assert_eq!(
        first.authoritative_digest,
        "aa1b81da22b5ff764c62f22036f06324c6c9095fc1f11d46a6cd015fe2477295"
    );

    let mut incidents = 0;
    for index in 0..1_000 {
        let mut input = baseline.clone();
        input.checkpoint_id = format!("discipline-{index}");
        let result = resolve_recovery_checkpoint(&input).expect("valid recovery");
        if result.discipline.incident_count > 0 {
            incidents += 1;
        }
    }
    assert!((5..=50).contains(&incidents), "incidents={incidents}");
}

#[test]
fn as14_elite_and_historic_freshmen_are_sparse_and_seed_stable() {
    let mut elite = 0_u32;
    let mut historic = 0_u32;
    let mut total = 0_u32;
    let mut batch_hasher = blake3::Hasher::new();
    for class_index in 0..40 {
        let class = generate_freshman_class(&FreshmanClassInput {
            schema_version: DEVELOPMENT_SCHEMA_VERSION,
            save_seed: (80_000 + class_index).to_string(),
            class_id: format!("national-{class_index:02}"),
            size: 500,
        })
        .expect("valid generated class");
        assert!(verify_freshman_class_digest(&class));
        batch_hasher.update(class.authoritative_digest.as_bytes());
        for player in class.players {
            total += 1;
            elite += u32::from(player.overall > 90);
            historic += u32::from(player.overall > 95);
            assert_eq!(player.overall, player.attributes.average());
            assert!(player.potential_ceiling >= player.overall);
        }
    }
    assert_eq!(total, 20_000);
    assert!(
        (120..=320).contains(&elite),
        "elite={elite}, historic={historic}"
    );
    assert!(
        (8..=40).contains(&historic),
        "elite={elite}, historic={historic}"
    );
    assert_eq!(
        batch_hasher.finalize().to_hex().as_str(),
        "2b211b995517aaa14f30ddc2a38debb7ee7d417a3836ff4ea2d6ea2922e5c588"
    );
}

#[test]
fn as15_more_scouting_narrows_information_without_changing_truth() {
    let class = generate_freshman_class(&FreshmanClassInput {
        schema_version: DEVELOPMENT_SCHEMA_VERSION,
        save_seed: "424242".to_owned(),
        class_id: "scouting-fixture".to_owned(),
        size: 12,
    })
    .expect("valid generated class");
    let truth = class.players[3].clone();
    let original_truth_digest = scouting_truth_digest(&truth).expect("serializable truth");
    let early = scout_development_player(&ScoutingRequest {
        schema_version: DEVELOPMENT_SCHEMA_VERSION,
        save_seed: "424242".to_owned(),
        report_id: "early-evaluation".to_owned(),
        truth: truth.clone(),
        evaluator_skill: score(350),
        film_quality: score(300),
        competition_translation: score(250),
        prior_evaluations: 0,
    })
    .expect("valid scouting report");
    let later = scout_development_player(&ScoutingRequest {
        schema_version: DEVELOPMENT_SCHEMA_VERSION,
        save_seed: "424242".to_owned(),
        report_id: "later-evaluation".to_owned(),
        truth: truth.clone(),
        evaluator_skill: score(900),
        film_quality: score(900),
        competition_translation: score(850),
        prior_evaluations: 8,
    })
    .expect("valid scouting report");
    let early_width = early
        .attributes
        .iter()
        .map(|attribute| u32::from(attribute.estimated_range[1] - attribute.estimated_range[0]))
        .sum::<u32>();
    let later_width = later
        .attributes
        .iter()
        .map(|attribute| u32::from(attribute.estimated_range[1] - attribute.estimated_range[0]))
        .sum::<u32>();
    assert!(later_width < early_width);
    assert!(later.overall_confidence > early.overall_confidence);
    assert_eq!(early.truth_digest, original_truth_digest);
    assert_eq!(later.truth_digest, original_truth_digest);
    assert_eq!(
        scouting_truth_digest(&truth).expect("serializable truth"),
        original_truth_digest
    );
    assert!(verify_scouting_report_digest(&early));
    assert!(verify_scouting_report_digest(&later));
    assert_eq!(
        early.report_digest,
        "9b11254d3f219eac83c8004b2052a2d10ccb213a31479c5f91b69069d7a60e8f"
    );
    assert_eq!(
        later.report_digest,
        "03137cbc8d98fafa30321bf42fe787af295fa4ee3c006eedc3e346ee3c5b6d1f"
    );
}

#[test]
fn as16_ability_controls_accuracy_tendency_controls_attempts_and_training_is_gradual() {
    let high_ability_low_tendency = development_player(7, 92, 20);
    let average_ability_high_tendency = development_player(8, 65, 90);
    let efficient_selective = project_three_point_profile(&high_ability_low_tendency);
    let frequent_average = project_three_point_profile(&average_ability_high_tendency);
    assert!(
        efficient_selective.make_percentage_permille > frequent_average.make_percentage_permille
    );
    assert!(
        efficient_selective.attempts_per_100_possessions
            < frequent_average.attempts_per_100_possessions
    );

    let before_ability = high_ability_low_tendency.attributes.three_point;
    let before_attempts = efficient_selective.attempts_per_100_possessions;
    let trained = resolve_development_checkpoint(&DevelopmentCheckpointInput {
        schema_version: DEVELOPMENT_SCHEMA_VERSION,
        save_seed: "314159".to_owned(),
        season_id: "ssn-training".to_owned(),
        checkpoint_id: "month-01".to_owned(),
        player: high_ability_low_tendency,
        plan: TrainingPlan {
            skill_focus: None,
            tendency_focus: Some(TendencyFocus::MoreThreePointAttempts),
            intensity: score(650),
            conditioning_emphasis: score(400),
            recovery_emphasis: score(600),
        },
        coach_development: rating(80),
        practice_quality: score(800),
        facility_quality: score(750),
        game_experience: score(500),
        morale: score(800),
        coach_trust: score(800),
        days: 30,
    })
    .expect("valid development checkpoint");
    let after = project_three_point_profile(&trained.player);
    assert_eq!(trained.player.attributes.three_point, before_ability);
    assert!(after.attempts_per_100_possessions > before_attempts);
    assert!(after.attempts_per_100_possessions <= before_attempts + 2);
    assert!(verify_development_checkpoint_digest(&trained));
    assert_eq!(
        trained.authoritative_digest,
        "a4c585d2cca5ad08fe1f957d8ddb00774c1275a327bcfaf83acf7065bf10e6b3"
    );

    let ability_trained = resolve_development_checkpoint(&DevelopmentCheckpointInput {
        schema_version: DEVELOPMENT_SCHEMA_VERSION,
        save_seed: "271828".to_owned(),
        season_id: "ssn-training".to_owned(),
        checkpoint_id: "month-02".to_owned(),
        player: development_player(9, 70, 55),
        plan: TrainingPlan {
            skill_focus: Some(SkillFocus::ThreePoint),
            tendency_focus: None,
            intensity: score(700),
            conditioning_emphasis: score(400),
            recovery_emphasis: score(550),
        },
        coach_development: rating(85),
        practice_quality: score(850),
        facility_quality: score(800),
        game_experience: score(600),
        morale: score(800),
        coach_trust: score(825),
        days: 45,
    })
    .expect("valid development checkpoint");
    assert_eq!(
        ability_trained.player.tendencies.three_point_frequency,
        scale(55)
    );
    assert_eq!(
        ability_trained.authoritative_digest,
        "cdc6b09b419a0a7ab1d5cd62d96999a26947ce39cc3f962c2fc40341c06968f3"
    );
}
