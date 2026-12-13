use sim_careers::{
    CAREERS_SCHEMA_VERSION, CareerHistoryRecord, CareersAction, CareersAuthorityMode, DraftState,
    PortalContact, PortalIntent, PortalState, initialize_production_careers,
    production_draft_inputs, project_careers_status_onto_basketball, rollover_production_careers,
};
use sim_world::{
    create_generated_world, generate_basketball_snapshot, rollover_basketball_snapshot,
    rollover_world_to_next_season, solve_rotation,
};

fn generated_source(seed: u64) -> (sim_models::WorldSnapshot, sim_models::BasketballSnapshot) {
    let world = create_generated_world(seed, 2026).expect("world");
    let basketball =
        generate_basketball_snapshot(&world.universe, &world.ruleset, seed).expect("basketball");
    (world, basketball)
}

fn next_witnesses(
    seed: u64,
    world: &sim_models::WorldSnapshot,
    basketball: &sim_models::BasketballSnapshot,
) -> (sim_models::WorldSnapshot, sim_models::BasketballSnapshot) {
    let next_world = rollover_world_to_next_season(world).expect("next world");
    let next_basketball = rollover_basketball_snapshot(
        basketball,
        &next_world.universe,
        &next_world.ruleset,
        seed,
        next_world.calendar.season_year,
        None,
    )
    .expect("next basketball");
    (next_world, next_basketball)
}

#[test]
fn returning_history_and_credit_are_archived_while_newcomers_seed_canonically() {
    let seed = 301;
    let (world, basketball) = generated_source(seed);
    let controlled = world.universe.programs[0].id.clone();
    let mut current = initialize_production_careers(
        &world,
        &basketball,
        &controlled,
        CareersAuthorityMode::Program,
    )
    .expect("current Careers");
    let (next_world, next_basketball) = next_witnesses(seed, &world, &basketball);
    let returning_id = basketball
        .players
        .iter()
        .find(|player| {
            next_basketball
                .players
                .iter()
                .any(|next| next.id == player.id)
        })
        .expect("returning player")
        .id
        .to_string();
    let returning_program = current.players[&returning_id]
        .current_program_id
        .clone()
        .expect("returning program");
    let history = CareerHistoryRecord {
        sequence: 0,
        day: 0,
        player_id: returning_id.clone(),
        program_id: returning_program.clone(),
        counterparty_program_id: None,
        event: "season-longitudinal-proof".to_owned(),
        explanations: vec!["Completed-season history must survive rollover.".to_owned()],
    };
    current
        .players
        .get_mut(&returning_id)
        .expect("player")
        .history = vec![history.clone()];
    current
        .program_history
        .get_mut(&returning_program)
        .expect("program history")
        .push(history.clone());
    current
        .players
        .get_mut(&returning_id)
        .expect("player")
        .retention_credit = 177;
    let source_player = basketball
        .players
        .iter()
        .find(|player| player.id.as_str() == returning_id)
        .expect("Basketball player");
    current
        .apply_action(CareersAction::UpdateMockDraft {
            action_id: "rollover:mock".to_owned(),
            player_id: returning_id.clone(),
            evaluation_id: "rollover:evaluation".to_owned(),
            inputs: production_draft_inputs(source_player, 600),
        })
        .expect("mock draft");
    let current_digest = current.authoritative_digest().expect("current digest");
    let full_program_history = current.program_history.clone();

    let next =
        rollover_production_careers(&current, &world, &basketball, &next_world, &next_basketball)
            .expect("rollover Careers");
    let returning = &next.players[&returning_id];
    assert_eq!(returning.retention_credit, 177);
    assert!(returning.history.is_empty());
    assert!(returning.contacts.is_empty());
    assert!(returning.offers.is_empty());
    assert!(returning.mock_draft.is_none());
    assert!(returning.mock_draft_history.is_empty());
    assert_eq!(returning.portal_state, PortalState::NotInPortal);
    assert_eq!(returning.draft_state, DraftState::CollegeEligible);
    assert!(next.action_receipts.is_empty());

    let archive = next
        .completed_season_archives
        .last()
        .expect("completed-season archive");
    assert_eq!(archive.source_state_digest, current_digest);
    assert_eq!(
        archive.players[&returning_id].history,
        current.players[&returning_id].history
    );
    assert_eq!(archive.program_history, full_program_history);
    assert_eq!(archive.season_year, 2026);
    assert_eq!(
        next.production_context
            .as_ref()
            .expect("context")
            .season_year,
        2027
    );

    let newcomer_id = next_basketball
        .players
        .iter()
        .find(|player| !current.players.contains_key(player.id.as_str()))
        .expect("newcomer")
        .id
        .to_string();
    let canonical_next = initialize_production_careers(
        &next_world,
        &next_basketball,
        &controlled,
        CareersAuthorityMode::Program,
    )
    .expect("canonical next Careers");
    assert_eq!(
        next.players[&newcomer_id],
        canonical_next.players[&newcomer_id]
    );
    next.validate().expect("valid carried Careers");
}

#[test]
fn portal_and_draft_departures_are_archived_without_inventing_destinations() {
    let seed = 302;
    let (mut world, basketball) = generated_source(seed);
    world
        .calendar
        .advance_days(120, &world.ruleset)
        .expect("advance to draft day");
    let controlled = world.universe.programs[0].id.clone();
    let mut current = initialize_production_careers(
        &world,
        &basketball,
        &controlled,
        CareersAuthorityMode::Program,
    )
    .expect("current Careers");
    let portal_id = basketball
        .players
        .iter()
        .find(|player| player.eligibility.remaining_seasons > 1)
        .expect("portal departure")
        .id
        .to_string();
    let draft_id = basketball
        .players
        .iter()
        .find(|player| player.id.as_str() != portal_id && player.eligibility.remaining_seasons <= 1)
        .expect("draft departure")
        .id
        .to_string();
    let portal_program = current.players[&portal_id].original_program_id.clone();
    let contact_program = world
        .universe
        .programs
        .iter()
        .find(|program| program.id.as_str() != portal_program)
        .expect("contact program")
        .id
        .to_string();
    {
        let portal = current.players.get_mut(&portal_id).expect("portal player");
        portal.portal_state = PortalState::Contactable {
            entered_day: 10,
            intent: PortalIntent::IntendsToLeave,
        };
        portal.eligibility.remaining_seasons = 0;
        portal.contacts.insert(
            contact_program.clone(),
            PortalContact {
                program_id: contact_program,
                contacted_day: 10,
                coach_relationship: 700,
                role_fit: 710,
                system_fit: 720,
                location_fit: 730,
                winning_outlook: 740,
            },
        );
    }
    {
        let draft = current.players.get_mut(&draft_id).expect("draft player");
        let final_program = draft.current_program_id.take().expect("final program");
        draft.eligibility.remaining_seasons = 0;
        draft.eligibility.college_eligible = false;
        draft.draft_state = DraftState::Undrafted { draft_day: 120 };
        draft.portal_state = PortalState::DepartedForDraft {
            program_id: final_program,
            draft_day: 120,
        };
    }
    current.validate().expect("valid terminal decisions");
    let mut projected =
        project_careers_status_onto_basketball(&basketball, &current).expect("project Careers");
    projected.rotations = projected
        .rosters
        .iter()
        .map(|roster| solve_rotation(roster, &projected.players, &world.ruleset))
        .collect::<Result<Vec<_>, _>>()
        .expect("re-solve projected rotations");
    projected
        .validate(&world.universe, &world.ruleset)
        .expect("valid projected Basketball");
    let (next_world, next_basketball) = next_witnesses(seed, &world, &projected);
    assert!(
        !next_basketball
            .players
            .iter()
            .any(|player| player.id.as_str() == portal_id)
    );
    assert!(
        !next_basketball
            .players
            .iter()
            .any(|player| player.id.as_str() == draft_id)
    );

    let next =
        rollover_production_careers(&current, &world, &projected, &next_world, &next_basketball)
            .expect("rollover departures");
    assert!(!next.players.contains_key(&portal_id));
    assert!(!next.players.contains_key(&draft_id));
    let archive = next.completed_season_archives.last().expect("archive");
    assert_eq!(
        archive.players[&portal_id].portal_state,
        current.players[&portal_id].portal_state
    );
    assert_eq!(
        archive.players[&draft_id].draft_state,
        current.players[&draft_id].draft_state
    );
    assert!(
        next.players.values().all(|player| {
            player
                .current_program_id
                .as_ref()
                .is_some_and(|program_id| {
                    next_basketball.rosters.iter().any(|roster| {
                        roster.program_id.as_str() == program_id
                            && roster
                                .player_ids
                                .iter()
                                .any(|player_id| player_id.as_str() == player.player_id)
                    })
                })
        }),
        "active Careers destinations must be proven by next Basketball rosters"
    );
}

#[test]
fn exact_replay_and_program_control_preserve_the_authenticated_chain() {
    let seed = 303;
    let (world, basketball) = generated_source(seed);
    let controlled = world.universe.programs[5].id.clone();
    let current = initialize_production_careers(
        &world,
        &basketball,
        &controlled,
        CareersAuthorityMode::Program,
    )
    .expect("current Careers");
    let (next_world, mut next_basketball) = next_witnesses(seed, &world, &basketball);
    let controlled_index = next_basketball
        .rosters
        .iter()
        .position(|roster| roster.program_id == controlled)
        .expect("controlled roster");
    let other_index = (controlled_index + 1) % next_basketball.rosters.len();
    let controlled_coach = next_basketball.rosters[controlled_index]
        .head_coach_id
        .clone();
    let other_coach = next_basketball.rosters[other_index].head_coach_id.clone();
    next_basketball.rosters[controlled_index].head_coach_id = other_coach.clone();
    next_basketball.rosters[other_index].head_coach_id = controlled_coach;
    next_basketball
        .validate(&next_world.universe, &next_world.ruleset)
        .expect("valid coach reassignment");

    let left =
        rollover_production_careers(&current, &world, &basketball, &next_world, &next_basketball)
            .expect("left replay");
    let right =
        rollover_production_careers(&current, &world, &basketball, &next_world, &next_basketball)
            .expect("right replay");
    assert_eq!(left, right);
    assert_eq!(
        left.authoritative_digest().expect("left digest"),
        right.authoritative_digest().expect("right digest")
    );
    let context = left.production_context.as_ref().expect("context");
    assert_eq!(context.authority_mode, CareersAuthorityMode::Program);
    assert_eq!(context.controlled_program_id, controlled.to_string());
    assert_eq!(context.controlled_coach_id, other_coach.to_string());
}

#[test]
fn coach_career_follows_only_a_basketball_proven_assignment() {
    let seed = 304;
    let (world, basketball) = generated_source(seed);
    let controlled = world.universe.programs[9].id.clone();
    let current = initialize_production_careers(
        &world,
        &basketball,
        &controlled,
        CareersAuthorityMode::CoachCareer,
    )
    .expect("current Careers");
    let controlled_coach = current
        .production_context
        .as_ref()
        .expect("context")
        .controlled_coach_id
        .clone();
    let (next_world, mut next_basketball) = next_witnesses(seed, &world, &basketball);
    let controlled_index = next_basketball
        .rosters
        .iter()
        .position(|roster| roster.program_id == controlled)
        .expect("controlled roster");
    let destination_index = (controlled_index + 7) % next_basketball.rosters.len();
    let destination_program = next_basketball.rosters[destination_index]
        .program_id
        .clone();
    let destination_coach = next_basketball.rosters[destination_index]
        .head_coach_id
        .clone();
    next_basketball.rosters[controlled_index].head_coach_id = destination_coach;
    next_basketball.rosters[destination_index].head_coach_id =
        sim_models::CoachId::new(controlled_coach.clone()).expect("coach id");
    next_basketball
        .validate(&next_world.universe, &next_world.ruleset)
        .expect("valid coach assignment");

    let next =
        rollover_production_careers(&current, &world, &basketball, &next_world, &next_basketball)
            .expect("Coach Career rollover");
    let context = next.production_context.as_ref().expect("next context");
    assert_eq!(context.authority_mode, CareersAuthorityMode::CoachCareer);
    assert_eq!(context.controlled_coach_id, controlled_coach);
    assert_eq!(
        context.controlled_program_id,
        destination_program.to_string()
    );

    let (next_world, mut unassigned_basketball) = next_witnesses(seed, &world, &basketball);
    let controlled_coach_id =
        sim_models::CoachId::new(controlled_coach).expect("controlled coach id");
    let replacement_coach_id =
        sim_models::CoachId::new("coa_careerreplacementproof").expect("replacement coach id");
    let coach = unassigned_basketball
        .coaches
        .iter_mut()
        .find(|coach| coach.id == controlled_coach_id)
        .expect("controlled coach in next authority");
    coach.id = replacement_coach_id.clone();
    let roster = unassigned_basketball
        .rosters
        .iter_mut()
        .find(|roster| roster.head_coach_id == controlled_coach_id)
        .expect("controlled coach assignment");
    roster.head_coach_id = replacement_coach_id;
    unassigned_basketball = unassigned_basketball.canonicalize();
    unassigned_basketball
        .validate(&next_world.universe, &next_world.ruleset)
        .expect("valid authority without the controlled coach");
    assert!(
        rollover_production_careers(
            &current,
            &world,
            &basketball,
            &next_world,
            &unassigned_basketball,
        )
        .is_err()
    );
}

#[test]
fn tampered_context_archive_and_nonsequential_witnesses_fail_closed() {
    let seed = 305;
    let (world, basketball) = generated_source(seed);
    let controlled = world.universe.programs[0].id.clone();
    let current = initialize_production_careers(
        &world,
        &basketball,
        &controlled,
        CareersAuthorityMode::Program,
    )
    .expect("current Careers");
    let (next_world, next_basketball) = next_witnesses(seed, &world, &basketball);

    let mut bad_context = current.clone();
    bad_context
        .production_context
        .as_mut()
        .expect("context")
        .source_basketball_revision += 1;
    assert!(
        rollover_production_careers(
            &bad_context,
            &world,
            &basketball,
            &next_world,
            &next_basketball,
        )
        .is_err()
    );
    let mut nonsequential_world = next_world.clone();
    nonsequential_world.revision += 1;
    assert!(
        rollover_production_careers(
            &current,
            &world,
            &basketball,
            &nonsequential_world,
            &next_basketball,
        )
        .is_err()
    );
    let mut nonsequential_basketball = next_basketball.clone();
    nonsequential_basketball.revision += 1;
    assert!(
        rollover_production_careers(
            &current,
            &world,
            &basketball,
            &next_world,
            &nonsequential_basketball,
        )
        .is_err()
    );

    let mut carried =
        rollover_production_careers(&current, &world, &basketball, &next_world, &next_basketball)
            .expect("valid rollover");
    carried.completed_season_archives[0].completed_day += 1;
    assert!(carried.validate().is_err());
}

#[test]
fn archive_field_is_serde_defaulted_for_pre_rollover_states() {
    let (world, basketball) = generated_source(306);
    let state = initialize_production_careers(
        &world,
        &basketball,
        &world.universe.programs[0].id,
        CareersAuthorityMode::Program,
    )
    .expect("Careers");
    let mut value = serde_json::to_value(&state).expect("serialize");
    value
        .as_object_mut()
        .expect("state object")
        .remove("completed_season_archives");
    let decoded: sim_careers::CareersState =
        serde_json::from_value(value).expect("deserialize old state");
    assert!(decoded.completed_season_archives.is_empty());
    assert_eq!(decoded.schema_version, CAREERS_SCHEMA_VERSION);
}

#[test]
fn rollover_preserves_the_initial_careers_witness_after_calendar_advances() {
    use sim_careers::production::rollover_production_careers_at_checkpoint;
    let (mut world, basketball) = generated_source(8675309);
    let current = initialize_production_careers(
        &world,
        &basketball,
        &world.universe.programs[0].id,
        CareersAuthorityMode::Program,
    )
    .unwrap();
    let initial_revision = world.revision;
    world.revision += 35;
    let (next_world, next_basketball) = next_witnesses(8675309, &world, &basketball);
    let rollover = |initial| {
        rollover_production_careers_at_checkpoint(
            &current,
            &world,
            &basketball,
            &next_world,
            &next_basketball,
            initial,
        )
    };
    assert!(rollover(initial_revision + 1).is_err());
    let carried = rollover(initial_revision).expect("authenticated calendar carry");
    let archive = &carried.completed_season_archives[0];
    assert_eq!(archive.source_world_revision, initial_revision);
    assert_eq!(
        archive.source_state_digest,
        current.authoritative_digest().unwrap()
    );
    assert_eq!(
        carried
            .production_context
            .as_ref()
            .unwrap()
            .source_world_revision,
        next_world.revision
    );
}
