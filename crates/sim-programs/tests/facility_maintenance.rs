use sim_programs::engine::resource_quote_payload_hash;
use sim_programs::{
    AuthorityActor, FacilityCategory, FacilityMaintenanceAction, FacilityMaintenanceStage,
    FacilityProject, ProgramsAction, ProgramsError, ProgramsState, ProjectStage,
    as21_booster_hotseat_fixture, as22_program_mode_fixture, canonical_program,
    canonical_resource_quote,
};

fn maintenance_action(
    action_id: &str,
    maintenance_id: &str,
    program_id: &str,
    category: FacilityCategory,
    quote_id: &str,
    amount: i64,
    valid_through_day: u16,
) -> FacilityMaintenanceAction {
    FacilityMaintenanceAction {
        action_id: action_id.to_owned(),
        maintenance_id: maintenance_id.to_owned(),
        actor: AuthorityActor::User,
        program_id: program_id.to_owned(),
        category,
        authorization: canonical_resource_quote(
            quote_id,
            amount,
            "facility-maintenance",
            valid_through_day,
        ),
    }
}

fn assert_atomic_failure(
    state: &mut ProgramsState,
    action: FacilityMaintenanceAction,
) -> ProgramsError {
    let before = state.clone();
    let error = state
        .apply_facility_maintenance(action)
        .expect_err("maintenance must be rejected");
    assert_eq!(state, &before, "rejected maintenance must be atomic");
    error
}

#[test]
fn maintenance_restores_condition_deterministically_without_changing_level() {
    let mut state = as22_program_mode_fixture().expect("program fixture");
    let before = state.programs["anchor"].facilities[&FacilityCategory::TrainingStrength].clone();
    let action = maintenance_action(
        "maintain-training-action",
        "maintain-training",
        "anchor",
        FacilityCategory::TrainingStrength,
        "maintain-training-quote",
        before.annual_operating_cost_quote / 2,
        state.day,
    );

    let record = state
        .apply_facility_maintenance(action.clone())
        .expect("maintenance");
    let after = &state.programs["anchor"].facilities[&FacilityCategory::TrainingStrength];

    assert_eq!(record.condition_before, 850);
    assert_eq!(record.condition_restored, 125);
    assert_eq!(record.condition_after, 975);
    assert_eq!(after.condition, 975);
    assert_eq!(after.level, before.level);
    assert_eq!(record.facility_level, before.level);
    assert_eq!(record.source_operating_cost_quote, 25_000_000);
    assert_eq!(record.history.len(), 2);
    assert_eq!(
        record.history[0].stage,
        FacilityMaintenanceStage::Authorized
    );
    assert_eq!(record.history[1].stage, FacilityMaintenanceStage::Completed);
    assert_eq!(
        state.programs["anchor"]
            .history
            .last()
            .expect("program history")
            .event,
        "facility-maintenance-completed"
    );
    state.validate().expect("valid maintenance authority");

    let before_replay = state.clone();
    assert_eq!(
        state
            .apply_facility_maintenance(action)
            .expect("exact replay"),
        record
    );
    assert_eq!(state, before_replay, "exact replay must not restore twice");
}

#[test]
fn maintenance_enforces_mode_anchor_day_and_global_action_identity() {
    let mut coach_career = as21_booster_hotseat_fixture(false).expect("coach fixture");
    let coach_day = coach_career.day;
    let error = assert_atomic_failure(
        &mut coach_career,
        maintenance_action(
            "coach-user-maintenance-action",
            "coach-user-maintenance",
            "central",
            FacilityCategory::TrainingStrength,
            "coach-user-maintenance-quote",
            5_000_000,
            coach_day,
        ),
    );
    assert!(matches!(error, ProgramsError::AuthorityDenied(_)));

    let mut state = as22_program_mode_fixture().expect("program fixture");
    state
        .apply_action(ProgramsAction::AddProgram {
            action_id: "add-other".to_owned(),
            program: canonical_program("other", "south"),
        })
        .expect("other program");

    let error = assert_atomic_failure(
        &mut state,
        maintenance_action(
            "maintain-other-action",
            "maintain-other",
            "other",
            FacilityCategory::TrainingStrength,
            "maintain-other-quote",
            5_000_000,
            60,
        ),
    );
    assert!(matches!(error, ProgramsError::AuthorityDenied(_)));

    let first = maintenance_action(
        "maintain-anchor-action",
        "maintain-anchor",
        "anchor",
        FacilityCategory::TrainingStrength,
        "maintain-anchor-quote",
        5_000_000,
        60,
    );
    state
        .apply_facility_maintenance(first.clone())
        .expect("first maintenance");

    let mut repeated = maintenance_action(
        "maintain-anchor-again-action",
        "maintain-anchor-again",
        "anchor",
        FacilityCategory::TrainingStrength,
        "maintain-anchor-again-quote",
        5_000_000,
        60,
    );
    repeated.actor = AuthorityActor::Institution;
    let error = assert_atomic_failure(&mut state, repeated);
    assert!(matches!(error, ProgramsError::InvalidTransition(_)));

    let mut conflict = first;
    conflict.maintenance_id = "changed-maintenance".to_owned();
    let error = assert_atomic_failure(&mut state, conflict);
    assert!(matches!(error, ProgramsError::ActionIdConflict(_)));

    let error = state
        .apply_action(ProgramsAction::AdvanceToDay {
            action_id: "maintain-anchor-action".to_owned(),
            day: 61,
        })
        .expect_err("generic actions cannot collide with durable maintenance identities");
    assert!(matches!(error, ProgramsError::ActionIdConflict(_)));
}

#[test]
fn maintenance_rejects_expired_forged_and_reused_resource_authorizations_atomically() {
    let mut state = as22_program_mode_fixture().expect("program fixture");

    let expired = maintenance_action(
        "expired-action",
        "expired-maintenance",
        "anchor",
        FacilityCategory::SportsMedicine,
        "expired-quote",
        5_000_000,
        state.day - 1,
    );
    let error = assert_atomic_failure(&mut state, expired);
    assert!(matches!(error, ProgramsError::DeadlineViolation(_)));

    let mut forged_payload = maintenance_action(
        "forged-payload-action",
        "forged-payload-maintenance",
        "anchor",
        FacilityCategory::SportsMedicine,
        "forged-payload-quote",
        5_000_000,
        state.day,
    );
    forged_payload.authorization.amount += 1;
    let error = assert_atomic_failure(&mut state, forged_payload);
    assert!(matches!(error, ProgramsError::InvalidModel(_)));

    let mut forged_source = maintenance_action(
        "forged-source-action",
        "forged-source-maintenance",
        "anchor",
        FacilityCategory::SportsMedicine,
        "forged-source-quote",
        5_000_000,
        state.day,
    );
    forged_source.authorization.source_state_digest = "forged".to_owned();
    forged_source.authorization.payload_hash =
        resource_quote_payload_hash(&forged_source.authorization);
    let error = assert_atomic_failure(&mut state, forged_source);
    assert!(matches!(error, ProgramsError::InvalidModel(_)));

    let first = maintenance_action(
        "one-use-action",
        "one-use-maintenance",
        "anchor",
        FacilityCategory::SportsMedicine,
        "one-use-quote",
        5_000_000,
        state.day,
    );
    state
        .apply_facility_maintenance(first)
        .expect("consume quote");
    let current_day = state.day;
    let error = assert_atomic_failure(
        &mut state,
        maintenance_action(
            "reused-quote-action",
            "reused-quote-maintenance",
            "anchor",
            FacilityCategory::DevelopmentAnalytics,
            "one-use-quote",
            5_000_000,
            current_day,
        ),
    );
    assert!(matches!(error, ProgramsError::InvalidTransition(_)));
}

#[test]
fn malformed_costs_conflicting_projects_and_fully_maintained_facilities_are_rejected() {
    let mut state = as22_program_mode_fixture().expect("program fixture");

    let too_large = maintenance_action(
        "too-large-action",
        "too-large-maintenance",
        "anchor",
        FacilityCategory::AcademicSupport,
        "too-large-quote",
        25_000_001,
        state.day,
    );
    assert!(matches!(
        assert_atomic_failure(&mut state, too_large),
        ProgramsError::InvalidModel(_)
    ));

    state
        .programs
        .get_mut("anchor")
        .expect("anchor")
        .facilities
        .get_mut(&FacilityCategory::AcademicSupport)
        .expect("facility")
        .condition = 1_000;
    state
        .validate()
        .expect("fully maintained facility is valid");
    let full = maintenance_action(
        "full-action",
        "full-maintenance",
        "anchor",
        FacilityCategory::AcademicSupport,
        "full-quote",
        5_000_000,
        state.day,
    );
    assert!(matches!(
        assert_atomic_failure(&mut state, full),
        ProgramsError::InvalidModel(_)
    ));

    let facility = state.programs["anchor"].facilities[&FacilityCategory::MarketingMedia].clone();
    state
        .apply_action(ProgramsAction::StartFacilityProject {
            action_id: "start-marketing-project".to_owned(),
            actor: AuthorityActor::User,
            project: FacilityProject {
                schema_version: sim_programs::PROGRAMS_SCHEMA_VERSION,
                id: "marketing-project".to_owned(),
                program_id: "anchor".to_owned(),
                category: FacilityCategory::MarketingMedia,
                from_level: facility.level,
                target_level: facility.level + 1,
                stage: ProjectStage::Planning,
                authorization: canonical_resource_quote(
                    "marketing-project-quote",
                    100_000_000,
                    "facility-capital",
                    state.day,
                ),
                stage_started_day: state.day,
                minimum_stage_days: 10,
                history: Vec::new(),
            },
        })
        .expect("active project");
    let overlap = maintenance_action(
        "overlap-action",
        "overlap-maintenance",
        "anchor",
        FacilityCategory::MarketingMedia,
        "overlap-quote",
        5_000_000,
        state.day,
    );
    assert!(matches!(
        assert_atomic_failure(&mut state, overlap),
        ProgramsError::InvalidTransition(_)
    ));
}

#[test]
fn maintenance_history_and_provenance_tampering_fail_validation() {
    let mut state = as22_program_mode_fixture().expect("program fixture");
    state
        .apply_facility_maintenance(maintenance_action(
            "tamper-action",
            "tamper-maintenance",
            "anchor",
            FacilityCategory::RecruitingHospitality,
            "tamper-quote",
            10_000_000,
            state.day,
        ))
        .expect("maintenance");

    let mut tampered = state.clone();
    tampered
        .programs
        .get_mut("anchor")
        .expect("anchor")
        .facility_maintenance
        .get_mut("tamper-maintenance")
        .expect("maintenance")
        .condition_restored += 1;
    assert!(tampered.validate().is_err());

    let mut tampered = state.clone();
    tampered
        .programs
        .get_mut("anchor")
        .expect("anchor")
        .facility_maintenance
        .get_mut("tamper-maintenance")
        .expect("maintenance")
        .history[1]
        .explanation = "rewritten".to_owned();
    assert!(tampered.validate().is_err());

    let mut tampered = state.clone();
    tampered
        .programs
        .get_mut("anchor")
        .expect("anchor")
        .facility_maintenance
        .get_mut("tamper-maintenance")
        .expect("maintenance")
        .authorization
        .payload_hash = "0".repeat(64);
    assert!(tampered.validate().is_err());

    let mut tampered = state.clone();
    tampered
        .programs
        .get_mut("anchor")
        .expect("anchor")
        .history
        .retain(|entry| entry.event != "facility-maintenance-completed");
    assert!(tampered.validate().is_err());

    let mut tampered = state;
    tampered
        .programs
        .get_mut("anchor")
        .expect("anchor")
        .facility_maintenance
        .get_mut("tamper-maintenance")
        .expect("maintenance")
        .action_id = "setup-program".to_owned();
    assert!(tampered.validate().is_err());
}

#[test]
fn empty_maintenance_history_is_backward_compatible_with_legacy_json() {
    let state = as22_program_mode_fixture().expect("program fixture");
    let digest = state.authoritative_digest().expect("digest");
    let json = serde_json::to_value(&state).expect("serialize");
    assert!(
        json["programs"]["anchor"]
            .get("facility_maintenance")
            .is_none()
    );

    let restored: ProgramsState = serde_json::from_value(json).expect("legacy-compatible decode");
    assert!(restored.programs["anchor"].facility_maintenance.is_empty());
    assert_eq!(
        restored.authoritative_digest().expect("restored digest"),
        digest
    );
}
