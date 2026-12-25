use crate::PROGRAMS_SCHEMA_VERSION;
use crate::engine::{ProgramsAction, ProgramsActionResult, ProgramsError, authority_decision};
use crate::fixtures::{
    as21_booster_hotseat_fixture, as22_program_mode_fixture, as23_carousel_fixture,
    canonical_resource_quote,
};
use crate::models::{
    AuthorityAction, AuthorityActor, BoosterRequestStatus, DynastyMode, FacilityCategory,
    FacilityProject, JobOfferStatus, ProjectStage, SeasonOutcome,
};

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

#[test]
fn as21_booster_promise_magnifies_hotseat_and_donor_damage() {
    let mut supported = as21_booster_hotseat_fixture(true).expect("supported fixture");
    let mut baseline = as21_booster_hotseat_fixture(false).expect("baseline fixture");
    let record = &supported.programs["central"].booster_requests["postseason-support"];
    assert!(matches!(
        record.status,
        BoosterRequestStatus::Funded | BoosterRequestStatus::PartiallyFunded
    ));

    let supported_result = supported
        .apply_action(ProgramsAction::EvaluateSeason {
            action_id: "evaluate-supported".to_owned(),
            program_id: "central".to_owned(),
            outcome: underperformance(),
            base_plan_quality: 600,
            user_override: true,
        })
        .expect("supported season evaluation");
    let baseline_result = baseline
        .apply_action(ProgramsAction::EvaluateSeason {
            action_id: "evaluate-baseline".to_owned(),
            program_id: "central".to_owned(),
            outcome: underperformance(),
            base_plan_quality: 600,
            user_override: true,
        })
        .expect("baseline season evaluation");
    let ProgramsActionResult::Season {
        security: supported_security,
        ..
    } = supported_result
    else {
        panic!("expected supported season result");
    };
    let ProgramsActionResult::Season {
        security: baseline_security,
        ..
    } = baseline_result
    else {
        panic!("expected baseline season result");
    };

    assert!(supported_security.security_after < baseline_security.security_after);
    assert!(supported_security.donor_confidence_after < baseline_security.donor_confidence_after);
    assert!(supported_security.factors.iter().any(|factor| {
        factor.factor == "booster-promise-underperformance"
            && factor.contribution < 0
            && factor.explanation.contains("magnifies")
    }));
}

#[test]
fn as22_program_mode_authority_and_coach_execution_remain_distinct() {
    for action in [
        AuthorityAction::HireHeadCoach,
        AuthorityAction::FireHeadCoach,
        AuthorityAction::OverrideBasketballOperations,
        AuthorityAction::StartCapitalProject,
        AuthorityAction::RequestInstitutionalResources,
    ] {
        assert!(authority_decision(DynastyMode::Program, AuthorityActor::User, action).allowed);
    }
    assert!(
        !authority_decision(
            DynastyMode::Program,
            AuthorityActor::User,
            AuthorityAction::ChangeSchools
        )
        .allowed
    );
    assert!(
        !authority_decision(
            DynastyMode::Program,
            AuthorityActor::User,
            AuthorityAction::FireUser
        )
        .allowed
    );

    let mut program_mode = as22_program_mode_fixture().expect("program mode fixture");
    let execution = program_mode
        .evaluate_execution("anchor", 600, true)
        .expect("execution evaluation");
    assert!(execution.coach_execution_contribution > 0);
    assert_eq!(execution.override_contribution, 20);
    assert!(execution.factors.iter().any(|factor| {
        factor.factor == "head-coach-execution"
            && factor.explanation.contains("even when the user overrides")
    }));

    let result = program_mode
        .apply_action(ProgramsAction::EvaluateSeason {
            action_id: "evaluate-program-mode".to_owned(),
            program_id: "anchor".to_owned(),
            outcome: underperformance(),
            base_plan_quality: 600,
            user_override: true,
        })
        .expect("program mode season evaluation");
    let ProgramsActionResult::Season { security, .. } = result else {
        panic!("expected season result");
    };
    assert!(!security.institution_fireable);
    assert!(
        program_mode.programs["anchor"]
            .reputation
            .financial_consequence_points
            > 0
    );
    assert!(program_mode.programs["anchor"].reputation.donor_confidence < 800);

    program_mode
        .apply_action(ProgramsAction::FireCoach {
            action_id: "program-user-fires-coach".to_owned(),
            actor: AuthorityActor::User,
            program_id: "anchor".to_owned(),
            reason: "Results fell well below expectations.".to_owned(),
        })
        .expect("Program Mode user controls coach employment");
    assert!(program_mode.programs["anchor"].head_coach_id.is_none());
    assert!(
        program_mode.coaches["employed-coach"]
            .current_program_id
            .is_none()
    );
}

#[test]
fn same_outcome_model_drives_both_modes() {
    let mut program_mode = as22_program_mode_fixture().expect("program mode fixture");
    let mut coach_mode = as21_booster_hotseat_fixture(false).expect("coach mode fixture");
    let program_result = program_mode
        .apply_action(ProgramsAction::EvaluateSeason {
            action_id: "program-evaluation".to_owned(),
            program_id: "anchor".to_owned(),
            outcome: underperformance(),
            base_plan_quality: 575,
            user_override: true,
        })
        .expect("program result");
    let coach_result = coach_mode
        .apply_action(ProgramsAction::EvaluateSeason {
            action_id: "coach-evaluation".to_owned(),
            program_id: "central".to_owned(),
            outcome: underperformance(),
            base_plan_quality: 575,
            user_override: true,
        })
        .expect("coach result");
    let (
        ProgramsActionResult::Season {
            security: program_security,
            execution: program_execution,
        },
        ProgramsActionResult::Season {
            security: coach_security,
            execution: coach_execution,
        },
    ) = (program_result, coach_result)
    else {
        panic!("expected season results");
    };
    assert_eq!(
        program_security.security_after,
        coach_security.security_after
    );
    assert_eq!(
        program_execution.resulting_execution_quality,
        coach_execution.resulting_execution_quality
    );
}

#[test]
fn as23_offer_fit_and_acceptance_preserve_continuous_history() {
    let mut state = as23_carousel_fixture(23_023).expect("carousel fixture");
    let offer = &state.job_offers["destination-offer"];
    for name in [
        "style-fit",
        "region-fit",
        "program-reputation",
        "coach-reputation",
        "contract-cost",
        "coach-interest",
    ] {
        assert!(offer.factors.iter().any(|factor| factor.factor == name));
    }
    let old_history_len = state.programs["current"].history.len();
    state
        .apply_action(ProgramsAction::AcceptJobOffer {
            action_id: "accept-destination-offer".to_owned(),
            actor: AuthorityActor::User,
            offer_id: "destination-offer".to_owned(),
        })
        .expect("accept destination offer");

    assert_eq!(
        state.coaches["rising-coach"].current_program_id.as_deref(),
        Some("destination")
    );
    assert_eq!(state.control.anchor_program_id, "destination");
    assert_eq!(
        state.programs["destination"].active_contract_id.as_deref(),
        Some("destination-contract")
    );
    assert_eq!(
        state.contracts["current-contract"].status,
        crate::models::CoachContractStatus::Departed
    );
    assert_eq!(
        state.contracts["destination-contract"].status,
        crate::models::CoachContractStatus::Active
    );
    assert_eq!(
        state.job_offers["destination-offer"].status,
        JobOfferStatus::Accepted
    );
    assert_eq!(
        state.programs["destination"].external_resource_quotes[0].amount,
        500_000_000
    );
    assert!(state.programs["current"].history.len() > old_history_len);
    assert!(
        state.programs["current"]
            .history
            .iter()
            .any(|entry| entry.event == "coach-departed-carousel")
    );
    assert!(
        state.programs["destination"]
            .history
            .iter()
            .any(|entry| entry.event == "coach-arrived-carousel")
    );
    let history = &state.coaches["rising-coach"].career_history;
    assert_eq!(history.len(), 2);
    assert_eq!(history[0].end_season, Some(2026));
    assert_eq!(
        history[0].exit_reason.as_deref(),
        Some("accepted-new-position")
    );
    assert_eq!(history[1].program_id, "destination");
    assert!(history[1].end_season.is_none());
    state.validate().expect("carousel state remains valid");
}

#[test]
fn facilities_advance_through_gated_stages_and_update_only_the_category() {
    let mut state = as22_program_mode_fixture().expect("program mode fixture");
    state
        .programs
        .get_mut("anchor")
        .expect("anchor program")
        .facilities
        .get_mut(&FacilityCategory::TrainingStrength)
        .expect("training facility")
        .condition = 1_000;
    let impact_before = state
        .facility_impact("anchor", FacilityCategory::TrainingStrength)
        .expect("facility impact");
    assert_eq!(
        impact_before.affected_outcomes,
        ["physical-development", "fatigue-resilience"]
    );
    let original_medicine =
        state.programs["anchor"].facilities[&FacilityCategory::SportsMedicine].clone();
    state
        .apply_action(ProgramsAction::StartFacilityProject {
            action_id: "start-training-project".to_owned(),
            actor: AuthorityActor::User,
            project: FacilityProject {
                schema_version: PROGRAMS_SCHEMA_VERSION,
                id: "training-upgrade".to_owned(),
                program_id: "anchor".to_owned(),
                category: FacilityCategory::TrainingStrength,
                from_level: 3,
                target_level: 4,
                stage: ProjectStage::Planning,
                authorization: canonical_resource_quote(
                    "capital-authorization",
                    1_500_000_000,
                    "training-strength-upgrade",
                    200,
                ),
                stage_started_day: 0,
                minimum_stage_days: 10,
                history: Vec::new(),
            },
        })
        .expect("start facility project");
    let digest_before = state.authoritative_digest().expect("digest");
    let error = state
        .apply_action(ProgramsAction::AdvanceFacilityProject {
            action_id: "advance-too-early".to_owned(),
            program_id: "anchor".to_owned(),
            project_id: "training-upgrade".to_owned(),
        })
        .expect_err("stage gate must reject early advancement");
    assert!(matches!(error, ProgramsError::DeadlineViolation(_)));
    assert_eq!(
        state.authoritative_digest().expect("unchanged digest"),
        digest_before
    );

    for (day, action_id) in [
        (70, "advance-fundraising"),
        (80, "advance-construction"),
        (90, "advance-commissioning"),
        (100, "advance-completed"),
    ] {
        state
            .apply_action(ProgramsAction::AdvanceToDay {
                action_id: format!("day-{day}"),
                day,
            })
            .expect("advance calendar");
        state
            .apply_action(ProgramsAction::AdvanceFacilityProject {
                action_id: action_id.to_owned(),
                program_id: "anchor".to_owned(),
                project_id: "training-upgrade".to_owned(),
            })
            .expect("advance facility project");
    }
    assert_eq!(
        state.programs["anchor"].projects["training-upgrade"].stage,
        ProjectStage::Completed
    );
    assert_eq!(
        state.programs["anchor"].facilities[&FacilityCategory::TrainingStrength].level,
        4
    );
    assert_eq!(
        state.programs["anchor"].facilities[&FacilityCategory::SportsMedicine],
        original_medicine
    );
    let impact_after = state
        .facility_impact("anchor", FacilityCategory::TrainingStrength)
        .expect("facility impact after upgrade");
    assert!(impact_after.effective_score > impact_before.effective_score);
    assert!(impact_after.marginal_next_level_benefit < impact_before.marginal_next_level_benefit);
}

#[test]
fn coach_career_requests_resources_but_cannot_direct_capital_or_fire_self() {
    let mut state = as21_booster_hotseat_fixture(false).expect("coach career fixture");
    let error = state
        .apply_action(ProgramsAction::StartFacilityProject {
            action_id: "coach-direct-capital".to_owned(),
            actor: AuthorityActor::User,
            project: FacilityProject {
                schema_version: PROGRAMS_SCHEMA_VERSION,
                id: "forbidden-project".to_owned(),
                program_id: "central".to_owned(),
                category: FacilityCategory::MarketingMedia,
                from_level: 3,
                target_level: 4,
                stage: ProjectStage::Planning,
                authorization: canonical_resource_quote(
                    "forbidden-quote",
                    100_000_000,
                    "marketing",
                    200,
                ),
                stage_started_day: 0,
                minimum_stage_days: 10,
                history: Vec::new(),
            },
        })
        .expect_err("coach cannot direct capital");
    assert!(matches!(error, ProgramsError::AuthorityDenied(_)));
    let error = state
        .apply_action(ProgramsAction::FireCoach {
            action_id: "coach-fires-self".to_owned(),
            actor: AuthorityActor::User,
            program_id: "central".to_owned(),
            reason: "Self dismissal.".to_owned(),
        })
        .expect_err("coach cannot fire self");
    assert!(matches!(error, ProgramsError::AuthorityDenied(_)));
    state
        .apply_action(ProgramsAction::FireCoach {
            action_id: "institution-fires-user".to_owned(),
            actor: AuthorityActor::Institution,
            program_id: "central".to_owned(),
            reason: "Institutional performance decision.".to_owned(),
        })
        .expect("institution may fire Coach Career user");
}

#[test]
fn actions_are_idempotent_and_conflicting_ids_are_transactional() {
    let mut state = as22_program_mode_fixture().expect("fixture");
    let action = ProgramsAction::AdvanceToDay {
        action_id: "advance-once".to_owned(),
        day: 75,
    };
    let first = state.apply_action(action.clone()).expect("first apply");
    let digest = state.authoritative_digest().expect("digest");
    let second = state.apply_action(action).expect("idempotent replay");
    assert_eq!(first, second);
    assert_eq!(state.authoritative_digest().expect("same digest"), digest);

    let error = state
        .apply_action(ProgramsAction::AdvanceToDay {
            action_id: "advance-once".to_owned(),
            day: 76,
        })
        .expect_err("conflicting action id");
    assert!(matches!(error, ProgramsError::ActionIdConflict(_)));
    assert_eq!(state.day, 75);
    assert_eq!(state.authoritative_digest().expect("unchanged"), digest);
}

#[test]
fn identical_inputs_produce_identical_digests() {
    let left = as23_carousel_fixture(123_456).expect("left fixture");
    let right = as23_carousel_fixture(123_456).expect("right fixture");
    assert_eq!(
        left.authoritative_digest().expect("left digest"),
        right.authoritative_digest().expect("right digest")
    );
}

#[test]
fn representative_carousel_seeds_cover_acceptance_and_decline() {
    let mut accepted_seed = None;
    let mut declined_seed = None;
    for seed in 0..128 {
        let mut state = as23_carousel_fixture(seed).expect("carousel fixture");
        state.control.mode = DynastyMode::Program;
        state.control.user_coach_id = None;
        state.validate().expect("AI carousel authority");
        let result = state
            .apply_action(ProgramsAction::ResolveCarouselDecision {
                action_id: "resolve-carousel".to_owned(),
                offer_id: "destination-offer".to_owned(),
            })
            .expect("resolve carousel");
        let ProgramsActionResult::Carousel(decision) = result else {
            panic!("expected carousel result");
        };
        if decision.accepted {
            accepted_seed.get_or_insert(seed);
        } else {
            declined_seed.get_or_insert(seed);
        }
        if accepted_seed.is_some() && declined_seed.is_some() {
            break;
        }
    }
    assert!(
        accepted_seed.is_some(),
        "expected a representative accept seed"
    );
    assert!(
        declined_seed.is_some(),
        "expected a representative decline seed"
    );
}

#[test]
fn season_evaluation_moves_prestige_meaningfully_for_title_runs_and_slumps() {
    let mut champion_state = as22_program_mode_fixture().expect("program mode fixture");
    let prestige_before = champion_state.programs["anchor"]
        .reputation
        .historical_prestige;
    let champion_outcome = SeasonOutcome {
        season: 2026,
        wins: 29,
        losses: 6,
        postseason_round: 6,
        rivalry_wins: 2,
        rivalry_losses: 0,
        recruiting_score: 720,
        retention_score: 700,
        development_score: 680,
        conduct_score: 800,
        financial_efficiency: 700,
    };
    let result = champion_state
        .apply_action(ProgramsAction::EvaluateSeason {
            action_id: "evaluate-title-run".to_owned(),
            program_id: "anchor".to_owned(),
            outcome: champion_outcome,
            base_plan_quality: 700,
            user_override: false,
        })
        .expect("championship evaluation");
    let ProgramsActionResult::Season { security, .. } = result else {
        panic!("expected season result");
    };
    let prestige_gain = i32::from(security.prestige_after) - i32::from(prestige_before);
    assert!(
        (35..=45).contains(&prestige_gain),
        "national title run should lift prestige by 35..=45, got {prestige_gain}"
    );
    assert_eq!(
        champion_state.programs["anchor"]
            .reputation
            .historical_prestige,
        security.prestige_after
    );
    assert!(
        champion_state.programs["anchor"]
            .history
            .last()
            .expect("history entry")
            .explanations
            .iter()
            .any(|line| {
                line == &format!(
                    "Program prestige moved from {prestige_before} to {} ({prestige_gain:+}).",
                    security.prestige_after
                )
            })
    );
    champion_state
        .validate()
        .expect("championship evaluation state validates");

    let mut slump_state = as22_program_mode_fixture().expect("program mode fixture");
    let slump_before = slump_state.programs["anchor"]
        .reputation
        .historical_prestige;
    let slump_result = slump_state
        .apply_action(ProgramsAction::EvaluateSeason {
            action_id: "evaluate-slump".to_owned(),
            program_id: "anchor".to_owned(),
            outcome: underperformance(),
            base_plan_quality: 500,
            user_override: false,
        })
        .expect("slump evaluation");
    let ProgramsActionResult::Season {
        security: slump_security,
        ..
    } = slump_result
    else {
        panic!("expected season result");
    };
    let prestige_drop = i32::from(slump_security.prestige_after) - i32::from(slump_before);
    assert!(
        (-35..=-15).contains(&prestige_drop),
        "bad underperformance should drop prestige by -15..-35, got {prestige_drop}"
    );
    assert!(
        slump_state.programs["anchor"]
            .history
            .last()
            .expect("history entry")
            .explanations
            .iter()
            .any(|line| {
                line == &format!(
                    "Program prestige moved from {slump_before} to {} ({prestige_drop:+}).",
                    slump_security.prestige_after
                )
            })
    );
    slump_state
        .validate()
        .expect("slump evaluation state validates");
}
