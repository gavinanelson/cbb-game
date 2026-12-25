use sim_models::{ProgramId, Rating};
use sim_programs::engine::production_context_payload_hash;
use sim_programs::{
    AuthorityActor, CoachContractStatus, DynastyMode, FacilityCategory, JobOpportunityInput,
    ProgramsAction, canonical_contract, canonical_resource_quote, initialize_production_programs,
};
use sim_world::{
    DEFAULT_PROGRAM_COUNT, create_division_one_world, create_generated_world,
    generate_basketball_snapshot,
};

fn generated_sources(
    seed: u64,
) -> (
    sim_models::WorldSnapshot,
    sim_models::BasketballSnapshot,
    ProgramId,
) {
    let world = create_generated_world(seed, 2026).expect("generated world");
    let basketball =
        generate_basketball_snapshot(&world.universe, &world.ruleset, seed).expect("basketball");
    let controlled_program_id = world.universe.programs[0].id.clone();
    (world, basketball, controlled_program_id)
}

#[test]
fn full_universe_initialization_is_complete_and_exactly_replayable() {
    let (world, basketball, controlled_program_id) = generated_sources(10_010);
    let first = initialize_production_programs(
        &world,
        &basketball,
        &controlled_program_id,
        DynastyMode::CoachCareer,
    )
    .expect("first authority");
    let replay = initialize_production_programs(
        &world,
        &basketball,
        &controlled_program_id,
        DynastyMode::CoachCareer,
    )
    .expect("replayed authority");

    assert_eq!(first, replay);
    let witness_digest = first.authoritative_digest().expect("first digest");
    assert_eq!(
        witness_digest,
        replay.authoritative_digest().expect("replay digest")
    );
    println!("programs-production-witness={witness_digest}");
    assert_eq!(first.programs.len(), DEFAULT_PROGRAM_COUNT);
    assert_eq!(DEFAULT_PROGRAM_COUNT, 364);
    assert_eq!(first.coaches.len(), DEFAULT_PROGRAM_COUNT);
    assert_eq!(first.contracts.len(), DEFAULT_PROGRAM_COUNT);
    assert_eq!(first.coach_security.len(), DEFAULT_PROGRAM_COUNT);
    assert!(first.action_receipts.is_empty());
    assert!(first.programs.values().all(|program| {
        program.facilities.len() == FacilityCategory::ALL.len()
            && program.head_coach_id.is_some()
            && program.active_contract_id.is_some()
            && program.history.len() == 1
    }));
    let context = first.production_context.as_ref().expect("context");
    assert_eq!(context.source_world_revision, world.revision);
    assert_eq!(context.source_basketball_revision, basketball.revision);
    assert_eq!(
        context.controlled_coach_id.as_deref(),
        first.control.user_coach_id.as_deref()
    );
    first.validate().expect("production authority validates");
}

#[test]
fn production_context_binds_source_revisions_digests_and_control_selection() {
    let (world, basketball, controlled_program_id) = generated_sources(10_013);
    let state = initialize_production_programs(
        &world,
        &basketball,
        &controlled_program_id,
        DynastyMode::CoachCareer,
    )
    .expect("authority");

    let mut revision_tamper = state.clone();
    revision_tamper
        .production_context
        .as_mut()
        .expect("context")
        .source_world_revision += 1;
    assert!(revision_tamper.validate().is_err());

    let mut digest_tamper = state.clone();
    digest_tamper
        .production_context
        .as_mut()
        .expect("context")
        .source_basketball_digest = "a".repeat(64);
    assert!(digest_tamper.validate().is_err());

    let alternate_program = world.universe.programs[1].id.to_string();
    let mut control_tamper = state;
    control_tamper.control.anchor_program_id = alternate_program.clone();
    let context = control_tamper.production_context.as_mut().expect("context");
    context.controlled_program_id = alternate_program;
    context.payload_hash = production_context_payload_hash(context);
    assert!(
        control_tamper.validate().is_err(),
        "even a re-hashed context cannot move a Coach Career anchor away from its coach"
    );
}

#[test]
fn production_coach_career_control_context_follows_a_valid_job_change() {
    let (world, basketball, controlled_program_id) = generated_sources(10_014);
    let mut state = initialize_production_programs(
        &world,
        &basketball,
        &controlled_program_id,
        DynastyMode::CoachCareer,
    )
    .expect("authority");
    let coach_id = state
        .control
        .user_coach_id
        .clone()
        .expect("controlled coach");
    let destination_id = world.universe.programs[1].id.to_string();
    state
        .apply_action(ProgramsAction::FireCoach {
            action_id: "vacate-production-destination".to_owned(),
            actor: AuthorityActor::Institution,
            program_id: destination_id.clone(),
            reason: "Open the destination for the production carousel.".to_owned(),
        })
        .expect("vacancy");
    let contract = canonical_contract(
        "production-destination-contract",
        &coach_id,
        &destination_id,
        CoachContractStatus::Offered,
    );
    let valid_through_day = state.day.checked_add(30).expect("fixture day");
    state
        .apply_action(ProgramsAction::CreateJobOffer {
            action_id: "production-destination-offer".to_owned(),
            input: JobOpportunityInput {
                offer_id: "production-offer".to_owned(),
                coach_id: coach_id.clone(),
                program_id: destination_id.clone(),
                contract,
                resource_commitment: canonical_resource_quote(
                    "production-destination-resources",
                    500_000_000,
                    "roster-and-staff",
                    valid_through_day,
                ),
                style_fit: 800,
                region_fit: 800,
                program_reputation_fit: 800,
                coach_interest: 800,
                cost_fit: 800,
                valid_through_day,
            },
        })
        .expect("offer");
    state
        .apply_action(ProgramsAction::AcceptJobOffer {
            action_id: "accept-production-destination".to_owned(),
            actor: AuthorityActor::User,
            offer_id: "production-offer".to_owned(),
        })
        .expect("accept");

    assert_eq!(state.control.anchor_program_id, destination_id);
    let context = state.production_context.as_ref().expect("context");
    assert_eq!(
        context.controlled_program_id,
        state.control.anchor_program_id
    );
    assert_eq!(
        context.payload_hash,
        production_context_payload_hash(context)
    );
    state
        .validate()
        .expect("moved production control validates");
}

#[test]
fn authority_mode_changes_control_but_not_generated_program_or_coach_outcomes() {
    let (world, basketball, controlled_program_id) = generated_sources(10_011);
    let program_mode = initialize_production_programs(
        &world,
        &basketball,
        &controlled_program_id,
        DynastyMode::Program,
    )
    .expect("Program Mode");
    let coach_mode = initialize_production_programs(
        &world,
        &basketball,
        &controlled_program_id,
        DynastyMode::CoachCareer,
    )
    .expect("Coach Career");

    assert_eq!(program_mode.programs, coach_mode.programs);
    assert_eq!(program_mode.coaches, coach_mode.coaches);
    assert_eq!(program_mode.contracts, coach_mode.contracts);
    assert_eq!(program_mode.coach_security, coach_mode.coach_security);
    assert_eq!(program_mode.seed, coach_mode.seed);
    assert!(program_mode.control.user_coach_id.is_none());
    assert!(coach_mode.control.user_coach_id.is_some());
}

#[test]
fn initializer_rejects_a_controlled_program_outside_the_generated_universe() {
    let (world, basketball, _) = generated_sources(10_012);
    let missing = ProgramId::new("prg_99999999").expect("valid stable id");
    let error = initialize_production_programs(&world, &basketball, &missing, DynastyMode::Program)
        .expect_err("unknown controlled program");
    assert!(error.to_string().contains("controlled program not found"));
}

#[test]
fn small_arena_power_team_with_strong_roster_receives_high_initial_prestige() {
    let (mut world, mut basketball, controlled_program_id) = generated_sources(10_015);
    let target_program = world.universe.programs[0].clone();
    let target_conference = world
        .universe
        .conferences
        .iter_mut()
        .find(|conference| conference.id == target_program.conference_id)
        .expect("target conference");
    target_conference.display_name = "SEC".to_owned();
    target_conference.short_name = "SEC".to_owned();
    let target_arena = world
        .universe
        .arenas
        .iter_mut()
        .find(|arena| arena.id == target_program.arena_id)
        .expect("target arena");
    target_arena.capacity = 9_121;

    let target_roster_players = basketball
        .rosters
        .iter()
        .find(|roster| roster.program_id == target_program.id)
        .expect("target roster")
        .player_ids
        .clone();
    let strong_rating = Rating::new(80).expect("valid rating");
    for player in &mut basketball.players {
        if target_roster_players.contains(&player.id) {
            player.attributes.finishing = strong_rating;
            player.attributes.midrange = strong_rating;
            player.attributes.three_point = strong_rating;
            player.attributes.free_throw = strong_rating;
            player.attributes.ball_handling = strong_rating;
            player.attributes.passing = strong_rating;
            player.attributes.perimeter_defense = strong_rating;
            player.attributes.interior_defense = strong_rating;
            player.attributes.offensive_rebounding = strong_rating;
            player.attributes.defensive_rebounding = strong_rating;
            player.attributes.speed = strong_rating;
            player.attributes.strength = strong_rating;
            player.attributes.athleticism = strong_rating;
            player.attributes.stamina = strong_rating;
            player.attributes.basketball_iq = strong_rating;
        }
    }

    let state = initialize_production_programs(
        &world,
        &basketball,
        &controlled_program_id,
        DynastyMode::Program,
    )
    .expect("production state");
    let program = &state.programs[target_program.id.as_str()];
    assert!(
        program.reputation.historical_prestige >= 750,
        "small-arena SEC powerhouse should have prestige >= 750, got {}",
        program.reputation.historical_prestige
    );
    assert!(
        program.reputation.donor_confidence >= 700,
        "donor confidence should track real prestige, got {}",
        program.reputation.donor_confidence
    );
    assert!(
        program.reputation.institutional_reputation >= 700,
        "institutional reputation should track real prestige, got {}",
        program.reputation.institutional_reputation
    );
    state.validate().expect("state validates");
}

#[test]
fn division_one_initial_prestige_stratifies_powerhouses_mid_majors_and_rebuilds() {
    let world = create_division_one_world(2026).expect("division one world");
    let basketball =
        generate_basketball_snapshot(&world.universe, &world.ruleset, 2026).expect("basketball");
    let controlled_program_id = world.universe.programs[0].id.clone();
    let state = initialize_production_programs(
        &world,
        &basketball,
        &controlled_program_id,
        DynastyMode::Program,
    )
    .expect("division one programs");

    let prestige_by_short_name = |short_name: &str| -> u16 {
        let identity = world
            .universe
            .programs
            .iter()
            .find(|program| program.short_name == short_name)
            .unwrap_or_else(|| panic!("missing D1 program {short_name}"));
        state.programs[identity.id.as_str()]
            .reputation
            .historical_prestige
    };

    for powerhouse in [
        "Duke",
        "Auburn",
        "Kansas",
        "Kentucky",
        "North Carolina",
        "Gonzaga",
        "UConn",
        "Houston",
    ] {
        let prestige = prestige_by_short_name(powerhouse);
        assert!(
            (780..=965).contains(&prestige),
            "{powerhouse} should land in 780..=965, got {prestige}"
        );
    }

    for mid_major in ["Dayton", "Drake"] {
        let prestige = prestige_by_short_name(mid_major);
        assert!(
            (450..=680).contains(&prestige),
            "{mid_major} should land in 450..=680, got {prestige}"
        );
    }

    for rebuild in ["Coppin State", "Alcorn State", "Chicago State"] {
        let prestige = prestige_by_short_name(rebuild);
        assert!(
            (150..=420).contains(&prestige),
            "{rebuild} should land in 150..=420, got {prestige}"
        );
    }

    state.validate().expect("division one authority validates");
}
