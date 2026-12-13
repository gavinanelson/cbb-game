use sim_careers::{
    CareersAction, CareersAuthorityMode, CareersError, ProductionCareersError,
    initialize_production_careers, production_draft_inputs,
};
use sim_world::{create_generated_world, generate_basketball_snapshot};

fn generated_source(seed: u64) -> (sim_models::WorldSnapshot, sim_models::BasketballSnapshot) {
    let world = create_generated_world(seed, 2026).expect("world");
    let basketball =
        generate_basketball_snapshot(&world.universe, &world.ruleset, seed).expect("basketball");
    (world, basketball)
}

#[test]
fn production_initializer_preserves_every_generated_typed_identity() {
    let (world, basketball) = generated_source(44);
    let controlled = &world.universe.programs[73].id;
    let state = initialize_production_careers(
        &world,
        &basketball,
        controlled,
        CareersAuthorityMode::Program,
    )
    .expect("careers");

    assert_eq!(state.players.len(), 4_732);
    assert_eq!(state.program_history.len(), 364);
    assert_eq!(
        state.players.keys().cloned().collect::<Vec<_>>(),
        basketball
            .players
            .iter()
            .map(|player| player.id.to_string())
            .collect::<Vec<_>>()
    );
    assert_eq!(
        state.program_history.keys().cloned().collect::<Vec<_>>(),
        world
            .universe
            .programs
            .iter()
            .map(|program| program.id.to_string())
            .collect::<Vec<_>>()
    );
    let context = state.production_context.as_ref().expect("context");
    assert_eq!(context.controlled_program_id, controlled.to_string());
    assert_eq!(context.source_save_id, world.save_id.to_string());
    assert_eq!(context.source_world_revision, world.revision);
    assert_eq!(context.source_basketball_revision, basketball.revision);
    assert_eq!(context.season_id, world.calendar.season_id.to_string());
    state.validate().expect("valid");
}

#[test]
fn production_initializer_is_exact_and_records_both_authority_modes() {
    let (world, basketball) = generated_source(91);
    let controlled = &world.universe.programs[0].id;
    let first = initialize_production_careers(
        &world,
        &basketball,
        controlled,
        CareersAuthorityMode::Program,
    )
    .expect("first");
    let repeated = initialize_production_careers(
        &world,
        &basketball,
        controlled,
        CareersAuthorityMode::Program,
    )
    .expect("repeat");
    let coach = initialize_production_careers(
        &world,
        &basketball,
        controlled,
        CareersAuthorityMode::CoachCareer,
    )
    .expect("coach");

    assert_eq!(
        first.authoritative_digest().expect("first digest"),
        repeated.authoritative_digest().expect("repeat digest")
    );
    assert_eq!(
        coach
            .production_context
            .as_ref()
            .expect("coach context")
            .authority_mode,
        CareersAuthorityMode::CoachCareer
    );
    assert_ne!(
        first.authoritative_digest().expect("program digest"),
        coach.authoritative_digest().expect("coach digest"),
        "authority mode is part of the authoritative production context"
    );
    assert_eq!(
        first.seed, coach.seed,
        "control mode must not change domain randomness"
    );
    assert_eq!(
        first.players.keys().collect::<Vec<_>>(),
        coach.players.keys().collect::<Vec<_>>()
    );
    let mut normalized = first.clone();
    normalized
        .production_context
        .as_mut()
        .expect("production context")
        .authority_mode = CareersAuthorityMode::CoachCareer;
    assert_eq!(
        normalized.authoritative_digest().expect("normalized"),
        coach.authoritative_digest().expect("coach"),
        "caller authority mode must be the only production-state difference"
    );
}

#[test]
fn production_initializer_rejects_tampered_or_unknown_authority() {
    let (world, mut basketball) = generated_source(12);
    let missing_program = sim_models::ProgramId::new("prg_deadbeef").expect("typed ID");
    assert!(matches!(
        initialize_production_careers(
            &world,
            &basketball,
            &missing_program,
            CareersAuthorityMode::Program
        ),
        Err(ProductionCareersError::ProgramNotFound(_))
    ));

    basketball.rosters[0].player_ids[0] = basketball.rosters[1].player_ids[0].clone();
    assert!(matches!(
        initialize_production_careers(
            &world,
            &basketball,
            &world.universe.programs[0].id,
            CareersAuthorityMode::Program
        ),
        Err(ProductionCareersError::InvalidSource(_))
    ));
}

#[test]
fn draft_projection_uses_generated_player_truth_without_display_identity_copying() {
    let (world, basketball) = generated_source(85);
    let controlled = &world.universe.programs[0].id;
    let state = initialize_production_careers(
        &world,
        &basketball,
        controlled,
        CareersAuthorityMode::Program,
    )
    .expect("state");
    let player = &basketball.players[0];
    let inputs = production_draft_inputs(player, 610);
    let career = &state.players[player.id.as_str()];

    assert_eq!(inputs.draft_class_strength, 610);
    assert_eq!(
        career.player_id,
        player.id.to_string(),
        "careers references the generated typed ID"
    );
    assert!(
        !serde_json::to_string(career)
            .expect("career JSON")
            .contains(&player.identity.last_name)
    );
    assert!(inputs.current_ability <= 1_000);
    assert!(inputs.projected_ceiling >= inputs.current_ability);
}

#[test]
fn production_authority_rejects_ad_hoc_player_identity_injection() {
    let (world, basketball) = generated_source(103);
    let controlled = &world.universe.programs[0].id;
    let mut state = initialize_production_careers(
        &world,
        &basketball,
        controlled,
        CareersAuthorityMode::Program,
    )
    .expect("state");
    let before = state.authoritative_digest().expect("before");
    let mut forged = state.players.values().next().expect("player").clone();
    forged.player_id = "ply_forged_identity".to_owned();
    forged.history.clear();
    forged.mock_draft = None;
    forged.mock_draft_history.clear();
    forged.contacts.clear();
    forged.offers.clear();

    assert!(matches!(
        state.apply_action(CareersAction::AddPlayer {
            action_id: "production:forged-player".to_owned(),
            player: forged,
        }),
        Err(CareersError::InvalidTransition(_))
    ));
    assert_eq!(state.authoritative_digest().expect("after"), before);
    assert_eq!(state.players.len(), basketball.players.len());
}

#[test]
fn production_seed_and_digest_are_exact_across_seeds_and_source_revisions() {
    for seed in [1, 44, 8_675_309] {
        let (world, basketball) = generated_source(seed);
        let controlled = &world.universe.programs[seed as usize % world.universe.programs.len()].id;
        let left = initialize_production_careers(
            &world,
            &basketball,
            controlled,
            CareersAuthorityMode::Program,
        )
        .expect("left");
        let right = initialize_production_careers(
            &world,
            &basketball,
            controlled,
            CareersAuthorityMode::Program,
        )
        .expect("right");
        assert_eq!(left.seed, right.seed);
        assert_eq!(
            left.authoritative_digest().expect("left digest"),
            right.authoritative_digest().expect("right digest")
        );
    }

    let (world, basketball) = generated_source(55);
    let controlled = &world.universe.programs[0].id;
    let baseline = initialize_production_careers(
        &world,
        &basketball,
        controlled,
        CareersAuthorityMode::Program,
    )
    .expect("baseline");
    let mut revised_world = world.clone();
    revised_world.revision += 1;
    let world_revision = initialize_production_careers(
        &revised_world,
        &basketball,
        controlled,
        CareersAuthorityMode::Program,
    )
    .expect("world revision");
    let mut revised_basketball = basketball.clone();
    revised_basketball.revision += 1;
    let basketball_revision = initialize_production_careers(
        &world,
        &revised_basketball,
        controlled,
        CareersAuthorityMode::Program,
    )
    .expect("basketball revision");

    assert_ne!(baseline.seed, world_revision.seed);
    assert_ne!(baseline.seed, basketball_revision.seed);
    assert_ne!(
        baseline.authoritative_digest().expect("baseline digest"),
        world_revision.authoritative_digest().expect("world digest")
    );
    assert_ne!(
        baseline.authoritative_digest().expect("baseline digest"),
        basketball_revision
            .authoritative_digest()
            .expect("basketball digest")
    );
    assert_eq!(
        world_revision
            .production_context
            .as_ref()
            .expect("context")
            .source_world_revision,
        revised_world.revision
    );
    assert_eq!(
        basketball_revision
            .production_context
            .as_ref()
            .expect("context")
            .source_basketball_revision,
        revised_basketball.revision
    );
}
