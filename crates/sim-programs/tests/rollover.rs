use sim_models::{BasketballSnapshot, ProgramId, SeasonSnapshot, WorldSnapshot};
use sim_programs::engine::production_context_payload_hash;
use sim_programs::{
    AuthorityActor, DynastyMode, FacilityCategory, FacilityMaintenanceAction, FacilityProject,
    ProgramsAction, ProgramsState, ProjectHistoryEntry, ProjectStage, canonical_resource_quote,
    initialize_production_programs, rollover_production_programs,
};
use sim_world::{
    create_generated_world, generate_basketball_snapshot, generate_season_snapshot,
    rollover_basketball_snapshot, rollover_world_to_next_season,
};

struct ProductionSources {
    world: WorldSnapshot,
    basketball: BasketballSnapshot,
    controlled_program_id: ProgramId,
    seed: u64,
}

fn sources(seed: u64) -> ProductionSources {
    let world = create_generated_world(seed, 2026).expect("generated world");
    let basketball =
        generate_basketball_snapshot(&world.universe, &world.ruleset, seed).expect("basketball");
    let controlled_program_id = world.universe.programs[0].id.clone();
    ProductionSources {
        world,
        basketball,
        controlled_program_id,
        seed,
    }
}

fn next_sources(source: &ProductionSources) -> (WorldSnapshot, BasketballSnapshot, SeasonSnapshot) {
    let world = rollover_world_to_next_season(&source.world).expect("next world");
    let basketball = rollover_basketball_snapshot(
        &source.basketball,
        &world.universe,
        &world.ruleset,
        source.seed,
        world.calendar.season_year,
        None,
    )
    .expect("next basketball");
    let season = generate_season_snapshot(&world).expect("next season");
    (world, basketball, season)
}

fn authority(source: &ProductionSources) -> ProgramsState {
    initialize_production_programs(
        &source.world,
        &source.basketball,
        &source.controlled_program_id,
        DynastyMode::Program,
    )
    .expect("Programs authority")
}

fn project(state: &ProgramsState, id: &str, category: FacilityCategory) -> FacilityProject {
    let program_id = state.control.anchor_program_id.clone();
    let from_level = state.programs[&program_id].facilities[&category].level;
    FacilityProject {
        schema_version: sim_programs::PROGRAMS_SCHEMA_VERSION,
        id: id.to_owned(),
        program_id,
        category,
        from_level,
        target_level: from_level.saturating_add(1),
        stage: ProjectStage::Planning,
        authorization: canonical_resource_quote(
            &format!("quote-{id}"),
            500_000_000,
            "cross-year-facility",
            350,
        ),
        stage_started_day: state.day,
        minimum_stage_days: 10,
        history: Vec::new(),
    }
}

fn start_project(state: &mut ProgramsState, id: &str, category: FacilityCategory) {
    let project = project(state, id, category);
    state
        .apply_action(ProgramsAction::StartFacilityProject {
            action_id: format!("start-{id}"),
            actor: AuthorityActor::User,
            project,
        })
        .expect("start project");
}

#[test]
fn exact_institutional_and_coaching_authority_carries_into_next_year() {
    let source = sources(21_001);
    let prior = authority(&source);
    let (world, basketball, season) = next_sources(&source);

    let carried = rollover_production_programs(&prior, &world, &basketball, &season)
        .expect("carry authority");

    assert_eq!(carried.season, 2027);
    assert_eq!(carried.day, 0);
    assert_eq!(carried.seed, prior.seed);
    assert_eq!(carried.control, prior.control);
    assert_eq!(carried.coaches, prior.coaches);
    assert_eq!(carried.contracts, prior.contracts);
    assert_eq!(carried.coach_security, prior.coach_security);
    assert_eq!(carried.job_offers, prior.job_offers);
    assert!(carried.action_receipts.is_empty());
    for (program_id, before) in &prior.programs {
        let after = &carried.programs[program_id];
        assert_eq!(after.facilities, before.facilities);
        assert_eq!(after.projects, before.projects);
        assert_eq!(after.facility_maintenance, before.facility_maintenance);
        assert_eq!(after.reputation, before.reputation);
        assert_eq!(after.season_evaluations, before.season_evaluations);
        assert_eq!(after.coach_relationships, before.coach_relationships);
        assert_eq!(
            &after.history[..before.history.len()],
            before.history.as_slice()
        );
        assert_eq!(
            after.history.last().expect("rollover history").event,
            "production-authority-carried-forward"
        );
    }
    let context = carried.production_context.as_ref().expect("context");
    assert_eq!(context.season_id, world.calendar.season_id.as_str());
    assert_eq!(context.season_year, 2027);
    assert_eq!(context.source_world_revision, world.revision);
    assert_eq!(context.source_basketball_revision, basketball.revision);
    assert_eq!(
        context.payload_hash,
        production_context_payload_hash(context)
    );
    carried.validate().expect("carried authority validates");
}

#[test]
fn completed_maintenance_and_its_idempotency_identity_survive_rollover() {
    let source = sources(21_005);
    let mut prior = authority(&source);
    let program_id = prior.control.anchor_program_id.clone();
    let category = FacilityCategory::SportsMedicine;
    let facility = prior.programs[&program_id].facilities[&category].clone();
    prior
        .programs
        .get_mut(&program_id)
        .expect("program")
        .facilities
        .get_mut(&category)
        .expect("facility")
        .condition = 600;
    let action = FacilityMaintenanceAction {
        action_id: "rollover-maintenance-action".to_owned(),
        maintenance_id: "rollover-maintenance".to_owned(),
        actor: AuthorityActor::User,
        program_id: program_id.clone(),
        category,
        authorization: canonical_resource_quote(
            "rollover-maintenance-quote",
            facility.annual_operating_cost_quote / 2,
            "facility-maintenance",
            prior.day,
        ),
    };
    let record = prior
        .apply_facility_maintenance(action.clone())
        .expect("maintenance");
    assert_eq!(record.condition_before, 600);
    assert_eq!(record.condition_restored, 125);
    assert_eq!(record.condition_after, 725);
    assert_eq!(record.facility_level, facility.level);

    let (world, basketball, season) = next_sources(&source);
    let mut carried = rollover_production_programs(&prior, &world, &basketball, &season)
        .expect("carry maintenance");

    assert_eq!(
        carried.programs[&program_id].facility_maintenance["rollover-maintenance"],
        record
    );
    assert_eq!(
        carried.programs[&program_id].facilities[&category].condition,
        725
    );
    assert_eq!(
        carried.programs[&program_id].facilities[&category].level,
        facility.level
    );
    assert!(carried.action_receipts.is_empty());

    let before_replay = carried.clone();
    assert_eq!(
        carried
            .apply_facility_maintenance(action)
            .expect("exact cross-season replay"),
        record
    );
    assert_eq!(carried, before_replay);
}

#[test]
fn active_project_stage_and_history_survive_and_its_gate_restarts_at_day_zero() {
    let source = sources(21_002);
    let mut prior = authority(&source);
    start_project(
        &mut prior,
        "active-training",
        FacilityCategory::TrainingStrength,
    );
    prior
        .apply_action(ProgramsAction::AdvanceToDay {
            action_id: "active-day-10".to_owned(),
            day: 10,
        })
        .expect("advance prior clock");
    let program_id = prior.control.anchor_program_id.clone();
    prior
        .apply_action(ProgramsAction::AdvanceFacilityProject {
            action_id: "active-to-fundraising".to_owned(),
            program_id: program_id.clone(),
            project_id: "active-training".to_owned(),
        })
        .expect("advance active project");
    let before = prior.programs[&program_id].projects["active-training"].clone();
    let (world, basketball, season) = next_sources(&source);

    let mut carried = rollover_production_programs(&prior, &world, &basketball, &season)
        .expect("carry authority");
    let after = &carried.programs[&program_id].projects["active-training"];
    assert_eq!(after.stage, ProjectStage::Fundraising);
    assert_eq!(&after.history[..before.history.len()], before.history);
    assert_eq!(after.stage_started_day, 0);
    assert_eq!(after.history.last().expect("carry marker").day, 0);
    assert_eq!(
        after.history.last().expect("carry marker").stage,
        ProjectStage::Fundraising
    );

    carried
        .apply_action(ProgramsAction::AdvanceToDay {
            action_id: "carried-day-10".to_owned(),
            day: 10,
        })
        .expect("advance carried clock");
    carried
        .apply_action(ProgramsAction::AdvanceFacilityProject {
            action_id: "carried-to-construction".to_owned(),
            program_id: program_id.clone(),
            project_id: "active-training".to_owned(),
        })
        .expect("advance carried project after one new-season gate");
    assert_eq!(
        carried.programs[&program_id].projects["active-training"].stage,
        ProjectStage::Construction
    );
}

#[test]
fn completed_and_cancelled_projects_remain_terminal_with_exact_history_prefixes() {
    let source = sources(21_003);
    let mut prior = authority(&source);
    let program_id = prior.control.anchor_program_id.clone();
    start_project(
        &mut prior,
        "completed-training",
        FacilityCategory::TrainingStrength,
    );
    for (day, action_id) in [
        (10, "completed-fundraising"),
        (20, "completed-construction"),
        (30, "completed-commissioning"),
        (40, "completed-finished"),
    ] {
        prior
            .apply_action(ProgramsAction::AdvanceToDay {
                action_id: format!("completed-day-{day}"),
                day,
            })
            .expect("advance completion clock");
        prior
            .apply_action(ProgramsAction::AdvanceFacilityProject {
                action_id: action_id.to_owned(),
                program_id: program_id.clone(),
                project_id: "completed-training".to_owned(),
            })
            .expect("advance completed project");
    }
    start_project(
        &mut prior,
        "cancelled-medicine",
        FacilityCategory::SportsMedicine,
    );
    prior
        .apply_action(ProgramsAction::AdvanceToDay {
            action_id: "cancelled-day-50".to_owned(),
            day: 50,
        })
        .expect("advance cancellation clock");
    {
        let cancelled = prior
            .programs
            .get_mut(&program_id)
            .expect("program")
            .projects
            .get_mut("cancelled-medicine")
            .expect("cancelled project");
        cancelled.stage = ProjectStage::Cancelled;
        cancelled.stage_started_day = prior.day;
        cancelled.history.push(ProjectHistoryEntry {
            sequence: 1,
            day: prior.day,
            stage: ProjectStage::Cancelled,
            explanation: "Institution cancelled the project before rollover.".to_owned(),
        });
    }
    prior.validate().expect("terminal project authority");
    let completed_before = prior.programs[&program_id].projects["completed-training"].clone();
    let cancelled_before = prior.programs[&program_id].projects["cancelled-medicine"].clone();
    let facilities_before = prior.programs[&program_id].facilities.clone();
    let (world, basketball, season) = next_sources(&source);

    let carried = rollover_production_programs(&prior, &world, &basketball, &season)
        .expect("carry authority");
    let completed = &carried.programs[&program_id].projects["completed-training"];
    let cancelled = &carried.programs[&program_id].projects["cancelled-medicine"];
    assert_eq!(completed.stage, ProjectStage::Completed);
    assert_eq!(cancelled.stage, ProjectStage::Cancelled);
    assert_eq!(
        &completed.history[..completed_before.history.len()],
        completed_before.history
    );
    assert_eq!(
        &cancelled.history[..cancelled_before.history.len()],
        cancelled_before.history
    );
    assert_eq!(carried.programs[&program_id].facilities, facilities_before);
}

#[test]
fn coach_and_program_identity_must_match_next_basketball_authority() {
    let source = sources(21_004);
    let prior = authority(&source);
    let (world, mut basketball, season) = next_sources(&source);
    let first = basketball.rosters[0].head_coach_id.clone();
    let second = basketball.rosters[1].head_coach_id.clone();
    basketball.rosters[0].head_coach_id = second;
    basketball.rosters[1].head_coach_id = first;
    basketball
        .validate(&world.universe, &world.ruleset)
        .expect("swapped source remains structurally valid");

    let error = rollover_production_programs(&prior, &world, &basketball, &season)
        .expect_err("crossed coaching authority must fail closed");
    assert!(error.to_string().contains("coaching assignment"));
}

#[test]
fn relaunch_serialization_and_digest_are_deterministic() {
    let source = sources(21_005);
    let prior = authority(&source);
    let serialized = serde_json::to_string(&prior).expect("serialize prior");
    let relaunched: ProgramsState = serde_json::from_str(&serialized).expect("relaunch prior");
    let (world, basketball, season) = next_sources(&source);

    let first =
        rollover_production_programs(&prior, &world, &basketball, &season).expect("first carry");
    let replay = rollover_production_programs(&relaunched, &world, &basketball, &season)
        .expect("replayed carry");
    assert_eq!(first, replay);
    assert_eq!(
        serde_json::to_string(&first).expect("first serialization"),
        serde_json::to_string(&replay).expect("replay serialization")
    );
    assert_eq!(
        first.authoritative_digest().expect("first digest"),
        replay.authoritative_digest().expect("replay digest")
    );
}

#[test]
fn malformed_prior_context_and_missing_next_ids_fail_without_a_candidate() {
    let source = sources(21_006);
    let prior = authority(&source);
    let (world, basketball, season) = next_sources(&source);

    let mut bad_context = prior.clone();
    let context = bad_context.production_context.as_mut().expect("context");
    context.source_world_revision = context.source_world_revision.saturating_add(1);
    context.payload_hash = production_context_payload_hash(context);
    bad_context
        .validate()
        .expect("self-consistent tampered context");
    let error = rollover_production_programs(&bad_context, &world, &basketball, &season)
        .expect_err("broken revision chain must fail");
    assert!(error.to_string().contains("revision chain"));

    let mut missing_coach = basketball;
    missing_coach.coaches.pop();
    let error = rollover_production_programs(&prior, &world, &missing_coach, &season)
        .expect_err("missing generated coach must fail");
    assert!(error.to_string().contains("invalid generated source"));
}
