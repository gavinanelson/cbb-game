use sim_development::{
    DevelopmentStateAction, Score, TrainingPlan, initialize_production_development,
    project_development_program_onto_basketball, rollover_production_development,
};
use sim_models::ClassYear;
use sim_world::{
    create_generated_world, generate_basketball_snapshot, generate_season_snapshot,
    rollover_basketball_snapshot, rollover_world_to_next_season,
};

#[test]
fn development_rollover_preserves_returning_history_and_reconciles_next_rosters() {
    let world = create_generated_world(90_012, 2026).expect("world");
    let season = generate_season_snapshot(&world).expect("season");
    let basketball =
        generate_basketball_snapshot(&world.universe, &world.ruleset, 90_012).expect("basketball");
    let program_id = world.universe.programs[0].id.clone();
    let mut current = initialize_production_development(&world, &season, &basketball, &program_id)
        .expect("development");
    let program = current.programs.get_mut(&program_id).expect("program");
    let returning_id = program
        .roster_player_ids
        .iter()
        .find(|player_id| program.players[*player_id].class_year == ClassYear::Freshman)
        .expect("returning freshman")
        .clone();
    let departed_ids = program
        .roster_player_ids
        .iter()
        .filter(|player_id| {
            matches!(
                program.players[*player_id].class_year,
                ClassYear::Senior | ClassYear::Graduate
            )
        })
        .cloned()
        .collect::<Vec<_>>();
    let training_plan = TrainingPlan {
        intensity: Score::new(777).expect("score"),
        ..program.players[&returning_id].training_plan.clone()
    };
    program
        .apply_action(DevelopmentStateAction::SetTrainingPlan {
            player_id: returning_id.clone(),
            plan: training_plan.clone(),
        })
        .expect("training plan");
    current
        .index
        .apply_program_update(program)
        .expect("index update");

    let projected = project_development_program_onto_basketball(&basketball, program)
        .expect("basketball projection");
    let next_world = rollover_world_to_next_season(&world).expect("next world");
    let next_season = generate_season_snapshot(&next_world).expect("next season");
    let next_basketball = rollover_basketball_snapshot(
        &projected,
        &next_world.universe,
        &next_world.ruleset,
        90_012,
        next_world.calendar.season_year,
        None,
    )
    .expect("next basketball");
    let next =
        rollover_production_development(&current, &next_world, &next_season, &next_basketball)
            .expect("development rollover");

    let carried = &next.programs[&program_id];
    assert_eq!(carried.players[&returning_id].training_plan, training_plan);
    assert_eq!(
        carried.players[&returning_id].class_year,
        ClassYear::Sophomore
    );
    assert_eq!(
        carried.players[&returning_id].player.attributes,
        next_basketball
            .players
            .iter()
            .find(|player| player.id == returning_id)
            .expect("returning basketball player")
            .attributes
    );
    assert!(
        departed_ids
            .iter()
            .all(|player_id| !carried.players.contains_key(player_id))
    );
    assert!(
        carried
            .players
            .values()
            .any(|record| record.class_year == ClassYear::Freshman)
    );
    assert_eq!(next.index.revision, current.index.revision + 1);
    assert_eq!(next.index.production_context.season_year, 2027);
    assert_eq!(
        next.index.production_context.source_basketball_revision,
        next_basketball.revision
    );
    next.index
        .verify_authoritative_digest()
        .expect("next index digest");
    for (id, state) in &next.programs {
        state.verify_authoritative_digest().expect("program digest");
        assert_eq!(
            next.index.programs[id].authoritative_digest,
            state.authoritative_digest
        );
    }
}

#[test]
fn development_rollover_fails_closed_on_tampered_authority_or_nonsequential_year() {
    let world = create_generated_world(90_013, 2026).expect("world");
    let season = generate_season_snapshot(&world).expect("season");
    let basketball =
        generate_basketball_snapshot(&world.universe, &world.ruleset, 90_013).expect("basketball");
    let program_id = world.universe.programs[0].id.clone();
    let current = initialize_production_development(&world, &season, &basketball, &program_id)
        .expect("development");
    let next_world = rollover_world_to_next_season(&world).expect("next world");
    let next_season = generate_season_snapshot(&next_world).expect("next season");
    let next_basketball = rollover_basketball_snapshot(
        &basketball,
        &next_world.universe,
        &next_world.ruleset,
        90_013,
        2027,
        None,
    )
    .expect("next basketball");

    let mut tampered = current.clone();
    tampered.index.authoritative_digest = "0".repeat(64);
    assert!(
        rollover_production_development(&tampered, &next_world, &next_season, &next_basketball)
            .is_err()
    );

    let wrong_year_world = rollover_world_to_next_season(&next_world).expect("year three world");
    let wrong_year_season = generate_season_snapshot(&wrong_year_world).expect("year three season");
    assert!(
        rollover_production_development(
            &current,
            &wrong_year_world,
            &wrong_year_season,
            &next_basketball
        )
        .is_err()
    );
}
