use std::collections::{BTreeMap, BTreeSet};

use sim_recruiting::{
    ActionResult, AiRecruitingStrategy, BoardPriority, ChallengeOutcome, ChallengeTrigger,
    CommitmentState, ConsiderationStage, ExpectedRole, InterestDimension, PriorityVector,
    PromiseStatus, RECRUITING_SCHEMA_VERSION, RecruitingAction, RecruitingError, RecruitingPlan,
    RecruitingPool, RecruitingState, SigningException, as06_compensation_led_soft_fixture,
    as07_relationship_led_firm_fixture, as08_role_promise_fixture, as09_signed_lock_fixture,
    build_ai_allocation_plan, canonical_offer, canonical_prospect, uniform_fit,
};

#[test]
fn as06_compensation_led_soft_flips_after_offer_visit_and_sustained_attention() {
    let mut fixture = as06_compensation_led_soft_fixture().expect("fixture");
    let result = fixture
        .state
        .apply_action(RecruitingAction::Challenge {
            prospect_id: fixture.prospect_id.clone(),
            challenger_program_id: fixture.challenger_program_id.clone(),
            trigger: ChallengeTrigger::DecisiveOffer,
            signing_exception: None,
        })
        .expect("challenge");
    let ActionResult::Challenge(decision) = result else {
        panic!("expected challenge result");
    };

    assert_eq!(decision.outcome, ChallengeOutcome::Flipped);
    assert!(decision.challenger_utility > decision.incumbent_utility);
    assert!(factor(&decision.explanations, "interest:compensation") > 0);
    assert!(factor(&decision.explanations, "new-visit") > 0);
    assert!(factor(&decision.explanations, "trigger") > 0);
    assert!(matches!(
        &fixture.state.prospects[&fixture.prospect_id].commitment,
        CommitmentState::SoftVerbal {
            program_id,
            reopened: true,
            ..
        } if program_id == &fixture.challenger_program_id
    ));
}

#[test]
fn as07_relationship_location_and_role_led_firm_resists_moderate_money() {
    let mut fixture = as07_relationship_led_firm_fixture().expect("fixture");
    let first = attention(
        fixture
            .state
            .apply_action(RecruitingAction::AllocateAttention {
                program_id: fixture.challenger_program_id.clone(),
                prospect_id: fixture.prospect_id.clone(),
                points: 10,
            })
            .expect("first attention"),
    );
    let second = attention(
        fixture
            .state
            .apply_action(RecruitingAction::AllocateAttention {
                program_id: fixture.challenger_program_id.clone(),
                prospect_id: fixture.prospect_id.clone(),
                points: 10,
            })
            .expect("second attention"),
    );
    assert!(first.marginal_impact > second.marginal_impact);
    assert!(
        second
            .explanations
            .iter()
            .any(|item| item.factor == "diminishing-returns")
    );

    let result = fixture
        .state
        .apply_action(RecruitingAction::Challenge {
            prospect_id: fixture.prospect_id.clone(),
            challenger_program_id: fixture.challenger_program_id.clone(),
            trigger: ChallengeTrigger::MaterialOffer,
            signing_exception: None,
        })
        .expect("challenge");
    let ActionResult::Challenge(decision) = result else {
        panic!("expected challenge result");
    };
    assert_eq!(decision.outcome, ChallengeOutcome::Resisted);
    assert!(factor(&decision.explanations, "relationship-lock") < 0);
    assert!(factor(&decision.explanations, "player-stability") < 0);
    assert!(matches!(
        fixture.state.prospects[&fixture.prospect_id].commitment,
        CommitmentState::FirmVerbal { .. }
    ));
}

#[test]
fn as08_higher_rated_same_role_signing_puts_central_promise_at_risk() {
    let mut fixture = as08_role_promise_fixture().expect("fixture");
    let before = courtship_snapshot(
        &fixture.state,
        &fixture.prospect_id,
        &fixture.incumbent_program_id,
    );
    let before_security = security(&fixture.state, &fixture.prospect_id);
    let result = fixture
        .state
        .apply_action(RecruitingAction::RecordCompetingSigning {
            prospect_id: fixture.prospect_id.clone(),
            program_id: fixture.incumbent_program_id.clone(),
            competing_position: "C".to_owned(),
            competing_public_grade: 900,
        })
        .expect("promise impact");
    let ActionResult::PromiseImpact(impact) = result else {
        panic!("expected promise impact");
    };
    let after = courtship_snapshot(
        &fixture.state,
        &fixture.prospect_id,
        &fixture.incumbent_program_id,
    );

    assert_eq!(impact.affected_promises, vec!["start-c"]);
    assert!(after.0 < before.0, "starting-role fit should fall");
    assert!(after.1 < before.1, "trust should fall");
    assert!(security(&fixture.state, &fixture.prospect_id) < before_security);
    assert!(matches!(
        fixture.state.prospects[&fixture.prospect_id].courtships[&fixture.incumbent_program_id]
            .promises[0]
            .status,
        PromiseStatus::AtRisk { .. }
    ));

    fixture
        .state
        .apply_action(RecruitingAction::ResolvePromiseHonestly {
            prospect_id: fixture.prospect_id.clone(),
            program_id: fixture.incumbent_program_id.clone(),
            promise_id: "start-c".to_owned(),
            resolution: "Reframed as a transparent competition with a sixth-player floor."
                .to_owned(),
        })
        .expect("honest resolution");
    assert!(matches!(
        fixture.state.prospects[&fixture.prospect_id].courtships[&fixture.incumbent_program_id]
            .promises[0]
            .status,
        PromiseStatus::ResolvedHonestly { .. }
    ));
    assert!(
        fixture.state.prospects[&fixture.prospect_id].courtships[&fixture.incumbent_program_id]
            .trust
            > after.1
    );
}

#[test]
fn as09_signed_commitment_blocks_ordinary_flip_but_recognizes_exception() {
    let mut fixture = as09_signed_lock_fixture().expect("fixture");
    let blocked = fixture
        .state
        .apply_action(RecruitingAction::Challenge {
            prospect_id: fixture.prospect_id.clone(),
            challenger_program_id: fixture.challenger_program_id.clone(),
            trigger: ChallengeTrigger::DecisiveOffer,
            signing_exception: None,
        })
        .expect("ordinary challenge");
    let ActionResult::Challenge(blocked) = blocked else {
        panic!("expected challenge result");
    };
    assert_eq!(blocked.outcome, ChallengeOutcome::Blocked);
    assert!(
        blocked
            .explanations
            .iter()
            .any(|item| item.factor == "signed-lock")
    );
    assert!(matches!(
        fixture.state.prospects[&fixture.prospect_id].commitment,
        CommitmentState::Signed { .. }
    ));

    let released = fixture
        .state
        .apply_action(RecruitingAction::Challenge {
            prospect_id: fixture.prospect_id.clone(),
            challenger_program_id: fixture.challenger_program_id.clone(),
            trigger: ChallengeTrigger::CoachChange,
            signing_exception: Some(SigningException::CoachChange),
        })
        .expect("exception challenge");
    let ActionResult::Challenge(released) = released else {
        panic!("expected challenge result");
    };
    assert_eq!(released.outcome, ChallengeOutcome::Reopened);
    assert!(matches!(
        fixture.state.prospects[&fixture.prospect_id].commitment,
        CommitmentState::Interested { .. }
    ));
}

#[test]
fn four_pools_have_distinct_timeline_information_and_uncertainty_profiles() {
    let profiles = RecruitingPool::ALL
        .into_iter()
        .map(|pool| pool.profile())
        .collect::<Vec<_>>();
    let distinct = profiles.iter().collect::<BTreeSet<_>>();
    assert_eq!(distinct.len(), 4);
    assert!(
        RecruitingPool::HighSchool.profile().cycle_length
            > RecruitingPool::TransferPortal.profile().cycle_length
    );
    assert!(
        RecruitingPool::TransferPortal
            .profile()
            .initial_information_quality
            > RecruitingPool::International
                .profile()
                .initial_information_quality
    );
    assert!(
        RecruitingPool::JuniorCollege
            .profile()
            .immediate_readiness_emphasis
            > RecruitingPool::HighSchool
                .profile()
                .immediate_readiness_emphasis
    );
}

#[test]
fn scouting_changes_information_not_underlying_truth() {
    let mut fixture = as08_role_promise_fixture().expect("fixture");
    let truth_before = fixture.state.prospects[&fixture.prospect_id]
        .prospect
        .truth
        .clone();
    let public_before = fixture.state.prospects[&fixture.prospect_id]
        .prospect
        .public_composite
        .clone();
    let result = fixture
        .state
        .apply_action(RecruitingAction::Scout {
            program_id: fixture.incumbent_program_id.clone(),
            prospect_id: fixture.prospect_id.clone(),
            evaluator_skill: 80,
            sample_quality: 70,
            competition_translation: 65,
            access: 75,
            evidence: vec![
                sim_recruiting::ScoutingEvidence::Film,
                sim_recruiting::ScoutingEvidence::Live,
            ],
        })
        .expect("scouting");
    let ActionResult::Scouting(report) = result else {
        panic!("expected scouting result");
    };
    let recruitment = &fixture.state.prospects[&fixture.prospect_id];

    assert_eq!(recruitment.prospect.truth, truth_before);
    assert_eq!(recruitment.prospect.public_composite, public_before);
    assert_eq!(
        report.values.current_ability.confidence,
        report.explanation.resulting_confidence
    );
    assert!(
        report.values.current_ability.low <= report.values.current_ability.estimate
            && report.values.current_ability.estimate <= report.values.current_ability.high
    );
    assert_ne!(
        report.values.current_ability.estimate,
        report.values.potential.estimate
    );
}

#[test]
fn attention_and_visit_budgets_are_transactional_invariants() {
    let mut fixture = as06_compensation_led_soft_fixture().expect("fixture");
    let before = fixture.state.authoritative_digest().expect("digest");
    let error = fixture
        .state
        .apply_action(RecruitingAction::AllocateAttention {
            program_id: fixture.challenger_program_id.clone(),
            prospect_id: fixture.prospect_id.clone(),
            points: 1,
        })
        .expect_err("budget must reject");
    assert!(matches!(
        error,
        RecruitingError::AttentionBudgetExceeded { .. }
    ));
    assert_eq!(
        fixture.state.authoritative_digest().expect("digest"),
        before
    );

    fixture
        .state
        .apply_action(RecruitingAction::CompleteVisit {
            program_id: fixture.challenger_program_id.clone(),
            prospect_id: fixture.prospect_id.clone(),
            visit_id: "last-visit".to_owned(),
            themes: vec![InterestDimension::Academics],
            presentation_quality: 50,
            coach_involvement: 50,
        })
        .expect("last available visit");
    let before_rejected_visit = fixture.state.authoritative_digest().expect("digest");
    assert!(matches!(
        fixture
            .state
            .apply_action(RecruitingAction::CompleteVisit {
                program_id: fixture.challenger_program_id.clone(),
                prospect_id: fixture.prospect_id.clone(),
                visit_id: "impossible-visit".to_owned(),
                themes: vec![InterestDimension::Winning],
                presentation_quality: 100,
                coach_involvement: 100,
            })
            .expect_err("visit budget must reject"),
        RecruitingError::VisitBudgetExceeded(_)
    ));
    assert_eq!(
        fixture.state.authoritative_digest().expect("digest"),
        before_rejected_visit
    );
}

#[test]
fn same_seed_state_and_action_sequence_produce_the_same_digest() {
    let left = as06_compensation_led_soft_fixture()
        .expect("left fixture")
        .state;
    let right = as06_compensation_led_soft_fixture()
        .expect("right fixture")
        .state;
    assert_eq!(
        left.authoritative_digest().expect("left digest"),
        right.authoritative_digest().expect("right digest")
    );

    let mut left = left;
    let mut right = right;
    let plan = RecruitingPlan {
        schema_version: RECRUITING_SCHEMA_VERSION,
        actions: vec![RecruitingAction::AdvanceWeek],
    };
    left.apply_plan(&plan).expect("left plan");
    right.apply_plan(&plan).expect("right plan");
    assert_eq!(
        left.authoritative_digest().expect("left digest"),
        right.authoritative_digest().expect("right digest")
    );
}

#[test]
fn deterministic_ai_uses_same_budgeted_attention_actions_and_reserve() {
    let fixture = as07_relationship_led_firm_fixture().expect("fixture");
    let strategy = AiRecruitingStrategy {
        schema_version: RECRUITING_SCHEMA_VERSION,
        reserve_attention: 3,
        maximum_attention_per_target: 20,
        maximum_guaranteed_annual: 600_000,
        roster_need_by_position: BTreeMap::from([("W".to_owned(), 100)]),
    };
    let left = build_ai_allocation_plan(&fixture.state, &fixture.challenger_program_id, &strategy)
        .expect("left plan");
    let right = build_ai_allocation_plan(&fixture.state, &fixture.challenger_program_id, &strategy)
        .expect("right plan");
    assert_eq!(left, right);
    assert_eq!(left.attention_available, 17);
    assert_eq!(left.attention_reserved, 3);
    let allocated = left
        .actions
        .iter()
        .map(|action| match action {
            RecruitingAction::AllocateAttention { points, .. } => *points,
            _ => 0,
        })
        .sum::<u16>();
    assert_eq!(allocated, 17);

    let mut applied = fixture.state.clone();
    applied
        .apply_plan(&RecruitingPlan {
            schema_version: RECRUITING_SCHEMA_VERSION,
            actions: left.actions,
        })
        .expect("AI actions use normal budget enforcement");
    applied.validate().expect("valid state");
}

#[test]
fn signed_prospect_never_ordinary_flips_across_offer_sizes() {
    for guarantee in (250_000..=2_000_000).step_by(250_000) {
        let mut fixture = as09_signed_lock_fixture().expect("fixture");
        fixture
            .state
            .apply_action(RecruitingAction::SubmitOffer {
                prospect_id: fixture.prospect_id.clone(),
                offer: canonical_offer(
                    &fixture.challenger_program_id,
                    guarantee,
                    ExpectedRole::FeaturedStarter,
                    vec![],
                ),
            })
            .expect("replacement offer");
        let result = fixture
            .state
            .apply_action(RecruitingAction::Challenge {
                prospect_id: fixture.prospect_id.clone(),
                challenger_program_id: fixture.challenger_program_id.clone(),
                trigger: ChallengeTrigger::DecisiveOffer,
                signing_exception: None,
            })
            .expect("challenge");
        assert!(matches!(
            result,
            ActionResult::Challenge(sim_recruiting::FlipDecision {
                outcome: ChallengeOutcome::Blocked,
                ..
            })
        ));
        assert!(matches!(
            fixture.state.prospects[&fixture.prospect_id].commitment,
            CommitmentState::Signed { .. }
        ));
    }
}

#[test]
fn consideration_stages_progress_explicitly_and_signed_prospect_can_enroll() {
    let mut state = RecruitingState::new("state-machine-v1", "cycle-stage", 42);
    state
        .apply_plan(&RecruitingPlan {
            schema_version: RECRUITING_SCHEMA_VERSION,
            actions: vec![
                RecruitingAction::AddProspect {
                    prospect: canonical_prospect(
                        "stage-prospect",
                        RecruitingPool::HighSchool,
                        "G",
                        700,
                        PriorityVector::default(),
                        50,
                    ),
                },
                RecruitingAction::ConfigureProgram {
                    program_id: "alpha".to_owned(),
                    weekly_attention_budget: 10,
                    visit_budget: 1,
                },
                RecruitingAction::AddToBoard {
                    program_id: "alpha".to_owned(),
                    prospect_id: "stage-prospect".to_owned(),
                    priority: BoardPriority::Priority,
                },
                RecruitingAction::SetProgramFit {
                    program_id: "alpha".to_owned(),
                    prospect_id: "stage-prospect".to_owned(),
                    fit: uniform_fit(600),
                },
            ],
        })
        .expect("setup");
    for stage in [
        ConsiderationStage::Interested,
        ConsiderationStage::TopGroup,
        ConsiderationStage::Finalist,
    ] {
        state
            .apply_action(RecruitingAction::UpdateConsideration {
                prospect_id: "stage-prospect".to_owned(),
                stage,
                program_ids: vec!["alpha".to_owned()],
            })
            .expect("forward stage transition");
    }
    assert!(matches!(
        state.prospects["stage-prospect"].commitment,
        CommitmentState::Finalist { .. }
    ));

    let mut signed = as09_signed_lock_fixture().expect("signed fixture");
    signed
        .state
        .apply_action(RecruitingAction::Enroll {
            prospect_id: signed.prospect_id.clone(),
            season: 2027,
        })
        .expect("enroll");
    assert!(matches!(
        signed.state.prospects[&signed.prospect_id].commitment,
        CommitmentState::Enrolled {
            enrolled_season: 2027,
            ..
        }
    ));
}

fn factor(explanations: &[sim_recruiting::NamedContribution], name: &str) -> i32 {
    explanations
        .iter()
        .find(|item| item.factor == name)
        .unwrap_or_else(|| panic!("missing explanation factor {name}"))
        .contribution
}

fn attention(result: ActionResult) -> sim_recruiting::AttentionOutcome {
    let ActionResult::Attention(outcome) = result else {
        panic!("expected attention result");
    };
    outcome
}

fn courtship_snapshot(
    state: &sim_recruiting::RecruitingState,
    prospect_id: &str,
    program_id: &str,
) -> (i32, i32) {
    let courtship = &state.prospects[prospect_id].courtships[program_id];
    (courtship.fit.starting_opportunity, courtship.trust)
}

fn security(state: &sim_recruiting::RecruitingState, prospect_id: &str) -> i32 {
    match &state.prospects[prospect_id].commitment {
        CommitmentState::SoftVerbal { security, .. }
        | CommitmentState::FirmVerbal { security, .. } => *security,
        other => panic!("expected verbal security, got {other:?}"),
    }
}
