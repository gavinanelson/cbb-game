use crate::engine::{StrategicAiPlanner, plan_digest, validate_action_plan, validate_snapshot};
use crate::fixtures::{canonical_difficulty, canonical_snapshot, synthetic_program_snapshot};
use crate::harness::run_synthetic_soak;
use crate::models::{
    ActionRecommendation, AiActionKind, AiActionPlan, AiRecommendedAction, DifficultyTier,
    JobDecisionKind, StrategyIdentity,
};

#[test]
fn planner_is_seeded_deterministic_and_digest_stable() {
    let snapshot = canonical_snapshot();
    let planner = StrategicAiPlanner::new(44, "planner-test/v1").expect("planner");
    let first = planner.plan(&snapshot).expect("first plan");
    let second = planner.plan(&snapshot).expect("second plan");
    assert_eq!(first, second);
    assert_eq!(
        plan_digest(&first).expect("first digest"),
        plan_digest(&second).expect("second digest")
    );
    assert_eq!(first.snapshot_digest.len(), 64);
}

#[test]
fn generated_plan_respects_budgets_slots_deadlines_and_authority() {
    let snapshot = canonical_snapshot();
    let planner = StrategicAiPlanner::new(55, "planner-test/v1").expect("planner");
    let plan = planner.plan(&snapshot).expect("valid plan");
    assert!(plan.validation.valid);
    assert!(plan.validation.violations.is_empty());
    assert!(plan.validation.attention_used <= snapshot.recruiting.attention_available);
    assert!(
        plan.validation.recruiting_offer_slots_used
            <= snapshot
                .recruiting
                .active_offer_slots
                .saturating_sub(snapshot.recruiting.used_offer_slots)
    );
    assert!(plan.validation.roster_slots_used <= 7);
    for usage in &plan.validation.account_usage {
        assert!(
            usage.planned_commitment_cents + usage.planned_reserve_cents
                <= usage.available_uncommitted_cents
        );
    }
    assert!(plan.recommendations.iter().all(|recommendation| {
        snapshot
            .authority
            .allowed_actions
            .contains(&recommendation.action.authority_kind())
    }));
}

#[test]
fn quote_allocations_must_include_future_guarantees_and_buyouts() {
    let mut missing_guarantee = canonical_snapshot();
    missing_guarantee
        .resources
        .quotes
        .get_mut("recruit-alpha")
        .expect("quote")
        .includes_all_guarantees = false;
    let planner = StrategicAiPlanner::new(66, "planner-test/v1").expect("planner");
    let plan = planner
        .plan(&missing_guarantee)
        .expect("planner skips noncompliant quote");
    assert!(!plan.recommendations.iter().any(|recommendation| matches!(
        &recommendation.action,
        AiRecommendedAction::RecommendRecruitingOffer { quote_id, .. }
            if quote_id == "recruit-alpha"
    )));

    let mut unreconciled = canonical_snapshot();
    unreconciled
        .resources
        .quotes
        .get_mut("portal-buyout")
        .expect("buyout quote")
        .allocations[0]
        .amount_cents = 1;
    let error = validate_snapshot(&unreconciled).expect_err("quote must reconcile");
    assert!(error.to_string().contains("allocations must equal"));
}

#[test]
fn endorsement_opportunity_never_becomes_spendable_cash() {
    let mut snapshot = canonical_snapshot();
    snapshot.resources.minimum_reserve_cents = 75_000_000;
    snapshot.resources.endorsement_opportunity_estimate_cents = 50_000_000_000;
    for account in snapshot.resources.accounts.values_mut() {
        account.available_uncommitted_cents = 0;
    }
    for quote in snapshot.resources.quotes.values_mut() {
        quote.affordable_at_quote_time = false;
    }
    let planner = StrategicAiPlanner::new(77, "planner-test/v1").expect("planner");
    let plan = planner.plan(&snapshot).expect("nonspending plan");
    assert!(plan.validation.valid);
    assert!(
        plan.validation.account_usage.iter().all(|usage| {
            usage.planned_commitment_cents == 0 && usage.planned_reserve_cents == 0
        })
    );
    assert!(!plan.recommendations.iter().any(|recommendation| matches!(
        recommendation.action,
        AiRecommendedAction::RecommendRecruitingOffer { .. }
            | AiRecommendedAction::RecommendPortalOffer { .. }
            | AiRecommendedAction::RecommendFacilityProject { .. }
    )));
}

#[test]
fn validator_detects_quote_double_spending() {
    let snapshot = canonical_snapshot();
    let planner = StrategicAiPlanner::new(88, "planner-test/v1").expect("planner");
    let mut plan = planner.plan(&snapshot).expect("plan");
    let duplicate = plan
        .recommendations
        .iter()
        .find(|recommendation| {
            matches!(
                recommendation.action,
                AiRecommendedAction::RecommendRecruitingOffer { .. }
            )
        })
        .cloned()
        .expect("recruiting offer");
    plan.recommendations.push(duplicate);
    let validation = validate_action_plan(&snapshot, &plan).expect("validation result");
    assert!(!validation.valid);
    assert!(
        validation
            .violations
            .iter()
            .any(|violation| violation.contains("consumed more than once"))
    );
}

#[test]
fn validator_detects_omitted_portal_and_job_buyouts() {
    let snapshot = canonical_snapshot();
    let planner = StrategicAiPlanner::new(99, "planner-test/v1").expect("planner");
    let mut portal_plan = planner.plan(&snapshot).expect("plan");
    let portal_action = portal_plan
        .recommendations
        .iter_mut()
        .find(|recommendation| {
            matches!(
                recommendation.action,
                AiRecommendedAction::RecommendPortalOffer { .. }
            )
        })
        .expect("portal recommendation");
    let AiRecommendedAction::RecommendPortalOffer {
        buyout_quote_id, ..
    } = &mut portal_action.action
    else {
        unreachable!();
    };
    *buyout_quote_id = None;
    let portal_validation =
        validate_action_plan(&snapshot, &portal_plan).expect("portal validation");
    assert!(!portal_validation.valid);
    assert!(
        portal_validation
            .violations
            .iter()
            .any(|violation| { violation.contains("portal offer") && violation.contains("omits") })
    );

    let mut job_plan = planner.plan(&snapshot).expect("plan");
    let job_action = job_plan
        .recommendations
        .iter_mut()
        .find(|recommendation| {
            matches!(
                recommendation.action,
                AiRecommendedAction::RecommendJobDecision {
                    decision: JobDecisionKind::Accept,
                    ..
                }
            )
        })
        .expect("accepted job recommendation");
    let AiRecommendedAction::RecommendJobDecision {
        departure_buyout_quote_id,
        ..
    } = &mut job_action.action
    else {
        unreachable!();
    };
    *departure_buyout_quote_id = None;
    let job_validation = validate_action_plan(&snapshot, &job_plan).expect("job validation");
    assert!(!job_validation.valid);
    assert!(
        job_validation
            .violations
            .iter()
            .any(|violation| violation.contains("job decision") && violation.contains("omits"))
    );
}

#[test]
fn validator_rejects_forbidden_authority_and_offer_slot_overrun() {
    let mut no_facility = canonical_snapshot();
    no_facility
        .authority
        .allowed_actions
        .remove(&AiActionKind::FacilityProject);
    let planner = StrategicAiPlanner::new(111, "planner-test/v1").expect("planner");
    let mut plan = planner.plan(&no_facility).expect("plan");
    plan.recommendations.push(ActionRecommendation {
        rank: 999,
        score: 1,
        action: AiRecommendedAction::RecommendFacilityProject {
            project_id: "analytics-upgrade".to_owned(),
            quote_id: "facility-quote".to_owned(),
        },
        explanations: vec!["Injected invalid recommendation.".to_owned()],
    });
    let validation = validate_action_plan(&no_facility, &plan).expect("validation");
    assert!(!validation.valid);
    assert!(
        validation
            .violations
            .iter()
            .any(|violation| violation.contains("authority"))
    );

    let mut no_offer_slots = canonical_snapshot();
    no_offer_slots.recruiting.used_offer_slots = no_offer_slots.recruiting.active_offer_slots;
    let mut plan = planner.plan(&no_offer_slots).expect("plan");
    plan.recommendations.push(ActionRecommendation {
        rank: 999,
        score: 1,
        action: AiRecommendedAction::RecommendRecruitingOffer {
            prospect_id: "program-000-recruit-alpha".to_owned(),
            quote_id: "recruit-alpha".to_owned(),
            uses_roster_slot: true,
        },
        explanations: vec!["Injected invalid offer.".to_owned()],
    });
    let validation = validate_action_plan(&no_offer_slots, &plan).expect("validation");
    assert!(!validation.valid);
    assert!(
        validation
            .violations
            .iter()
            .any(|violation| violation.contains("offer slots"))
    );
}

#[test]
fn difficulty_changes_information_and_decision_quality_not_rules_or_money() {
    let mut accessible = canonical_snapshot();
    accessible.difficulty = canonical_difficulty(DifficultyTier::Accessible);
    let mut expert = canonical_snapshot();
    expert.difficulty = canonical_difficulty(DifficultyTier::Expert);
    let planner = StrategicAiPlanner::new(222, "planner-test/v1").expect("planner");
    let accessible_plan = planner.plan(&accessible).expect("accessible plan");
    let expert_plan = planner.plan(&expert).expect("expert plan");
    assert!(accessible_plan.validation.valid);
    assert!(expert_plan.validation.valid);
    assert_eq!(accessible.resources.accounts, expert.resources.accounts);
    assert_eq!(accessible.resources.quotes, expert.resources.quotes);
    for plan in [&accessible_plan, &expert_plan] {
        assert!(plan.difficulty_effects.iter().any(|effect| {
            effect.setting == "information-quality"
                && effect.explanation.contains("does not expose hidden truth")
        }));
        assert!(plan.difficulty_effects.iter().any(|effect| {
            effect.setting == "decision-quality" && effect.explanation.contains("budgets remain")
        }));
        assert!(
            !plan
                .difficulty_effects
                .iter()
                .any(|effect| effect.setting.starts_with("explicit-handicap"))
        );
    }
}

#[test]
fn enabled_handicaps_must_be_explicit_labeled_and_disableable() {
    let mut snapshot = canonical_snapshot();
    snapshot
        .difficulty
        .explicit_handicaps
        .push(crate::models::ExplicitHandicap {
            kind: crate::models::HandicapKind::FinancialCapacity,
            label: "Visible commissioner financial handicap".to_owned(),
            enabled: true,
            value_basis_points: 500,
            disableable: false,
        });
    assert!(validate_snapshot(&snapshot).is_err());
    snapshot.difficulty.explicit_handicaps[0].disableable = true;
    let planner = StrategicAiPlanner::new(333, "planner-test/v1").expect("planner");
    let plan = planner.plan(&snapshot).expect("explicit handicap plan");
    assert!(plan.difficulty_effects.iter().any(|effect| {
        effect.setting.starts_with("explicit-handicap")
            && effect.explanation.contains("not silently applied")
    }));
}

#[test]
fn planner_emits_rotation_retention_facility_job_and_schedule_reason_vectors() {
    let snapshot = canonical_snapshot();
    let planner = StrategicAiPlanner::new(444, "planner-test/v1").expect("planner");
    let plan = planner.plan(&snapshot).expect("plan");
    assert!(plan.recommendations.iter().any(|recommendation| matches!(
        recommendation.action,
        AiRecommendedAction::SetRotation { .. }
    )));
    assert!(plan.recommendations.iter().any(|recommendation| matches!(
        recommendation.action,
        AiRecommendedAction::PrioritizeRetention { .. }
    )));
    assert!(plan.recommendations.iter().any(|recommendation| matches!(
        recommendation.action,
        AiRecommendedAction::RecommendFacilityProject { .. }
    )));
    assert!(plan.recommendations.iter().any(|recommendation| matches!(
        recommendation.action,
        AiRecommendedAction::RecommendJobDecision { .. }
    )));
    assert!(plan.recommendations.iter().any(|recommendation| matches!(
        recommendation.action,
        AiRecommendedAction::RecommendScheduleProfile { .. }
    )));
    assert!(
        plan.recommendations
            .iter()
            .all(|recommendation| !recommendation.explanations.is_empty())
    );
}

#[test]
fn synthetic_profiles_produce_varied_coherent_multiyear_strategies() {
    let planner = StrategicAiPlanner::new(555, "planner-test/v1").expect("planner");
    let identities = (0..5)
        .map(|index| {
            planner
                .plan(&synthetic_program_snapshot(10, 2026, index))
                .expect("profile plan")
                .strategy
                .identity
        })
        .collect::<std::collections::BTreeSet<_>>();
    assert_eq!(
        identities,
        [
            StrategyIdentity::ContendNow,
            StrategyIdentity::SustainableGrowth,
            StrategyIdentity::DevelopAndRetain,
            StrategyIdentity::RosterRebuild,
            StrategyIdentity::MarketOpportunist,
        ]
        .into_iter()
        .collect()
    );
}

#[test]
fn immediate_contention_and_positive_recruiting_goals_survive_large_roster_turnover() {
    let planner = StrategicAiPlanner::new(556, "planner-test/v1").expect("planner");
    let mut contender = synthetic_program_snapshot(10, 2026, 0);
    contender.roster.projected_departures = 5;
    assert_eq!(
        planner
            .plan(&contender)
            .expect("contender")
            .strategy
            .identity,
        StrategyIdentity::ContendNow
    );

    let mut market = synthetic_program_snapshot(10, 2026, 4);
    market.roster.projected_departures = 5;
    assert_eq!(
        planner.plan(&market).expect("market").strategy.identity,
        StrategyIdentity::MarketOpportunist
    );
}

#[test]
fn twelve_season_synthetic_soak_is_deterministic_solvent_and_varied() {
    let first = run_synthetic_soak(12_345, 12, 20).expect("first soak");
    let second = run_synthetic_soak(12_345, 12, 20).expect("second soak");
    assert_eq!(first, second);
    assert_eq!(first.plans_validated, 240);
    assert_eq!(first.solvent_plans, 240);
    assert!(first.exploit_violations.is_empty());
    assert_eq!(first.strategies.len(), 5);
    assert!(first.champions.len() >= 3);
    assert!(first.recruiting_offers > 0);
    assert!(first.retention_priorities > 0);
    assert!(first.portal_offers > 0);
    assert_eq!(first.digest.len(), 64);
    assert!(first.fixture_scope.contains("not a full-universe"));
}

#[test]
fn roster_boundary_rejects_slot_count_drift_and_cross_channel_duplicates() {
    let mut count_drift = canonical_snapshot();
    count_drift.roster.occupied_roster_slots -= 1;
    assert!(validate_snapshot(&count_drift).is_err());

    let mut duplicate_portal_target = canonical_snapshot();
    duplicate_portal_target.portal.available_targets[0].player_id =
        duplicate_portal_target.roster.players[0].player_id.clone();
    assert!(validate_snapshot(&duplicate_portal_target).is_err());

    let mut mismatched_retention_quote = canonical_snapshot();
    mismatched_retention_quote.portal.retention_risks[0].retention_quote_id =
        Some("recruit-alpha".to_owned());
    assert!(validate_snapshot(&mismatched_retention_quote).is_err());
}

#[test]
fn committed_recruits_consume_capacity_and_cannot_receive_duplicate_actions() {
    let mut snapshot = canonical_snapshot();
    snapshot.roster.max_roster_slots = snapshot.roster.occupied_roster_slots + 1;
    snapshot.recruiting.candidates[0].already_committed = true;
    let committed_id = snapshot.recruiting.candidates[0].prospect_id.clone();
    let planner = StrategicAiPlanner::new(666, "planner-test/v1").expect("planner");
    let plan = planner.plan(&snapshot).expect("capacity-aware plan");
    assert!(!plan.recommendations.iter().any(|recommendation| {
        matches!(
            &recommendation.action,
            AiRecommendedAction::AllocateRecruitingAttention { prospect_id, .. }
                | AiRecommendedAction::RecommendRecruitingOffer { prospect_id, .. }
                if prospect_id == &committed_id
        )
    }));
    assert_eq!(plan.validation.roster_slots_used, 0);
}

#[test]
fn roster_slot_flags_and_recommendation_order_are_validated() {
    let mut snapshot = canonical_snapshot();
    snapshot.roster.max_roster_slots = snapshot.roster.occupied_roster_slots;
    let planner = StrategicAiPlanner::new(777, "planner-test/v1").expect("planner");
    let mut plan = planner.plan(&snapshot).expect("full-roster plan");
    plan.recommendations.push(ActionRecommendation {
        rank: u16::try_from(plan.recommendations.len() + 1).expect("rank"),
        score: -1,
        action: AiRecommendedAction::RecommendRecruitingOffer {
            prospect_id: snapshot.recruiting.candidates[0].prospect_id.clone(),
            quote_id: "recruit-alpha".to_owned(),
            uses_roster_slot: false,
        },
        explanations: vec!["Injected slot-evasion attempt.".to_owned()],
    });
    let validation = validate_action_plan(&snapshot, &plan).expect("validation");
    assert!(!validation.valid);
    assert!(
        validation
            .violations
            .iter()
            .any(|violation| violation.contains("roster slot"))
    );

    let mut reordered = planner.plan(&canonical_snapshot()).expect("ordered plan");
    reordered.recommendations.swap(0, 1);
    let validation = validate_action_plan(&canonical_snapshot(), &reordered).expect("validation");
    assert!(!validation.valid);
    assert!(
        validation
            .violations
            .iter()
            .any(|violation| violation.contains("rank") || violation.contains("sorted"))
    );
}

#[test]
fn rotation_uses_real_depth_and_portal_can_beat_a_weak_recruit_for_the_last_slot() {
    let mut snapshot = canonical_snapshot();
    snapshot.roster.max_roster_slots = snapshot.roster.occupied_roster_slots + 1;
    snapshot.roster.players[0].estimated_value = 1_000;
    snapshot.roster.players[0].fatigue = 1_000;
    for candidate in &mut snapshot.recruiting.candidates {
        candidate.scouted_value = 0;
        candidate.system_fit = 0;
        candidate.role_fit = 0;
        candidate.relationship = 0;
        candidate.commitment_probability_basis_points = 0;
    }
    snapshot.portal.available_targets[0].scouted_value = 1_000;
    snapshot.portal.available_targets[0].system_fit = 1_000;
    snapshot.portal.available_targets[0].role_fit = 1_000;

    let plan = StrategicAiPlanner::new(888, "planner-test/v1")
        .expect("planner")
        .plan(&snapshot)
        .expect("plan");
    let assignments = plan
        .recommendations
        .iter()
        .find_map(|recommendation| match &recommendation.action {
            AiRecommendedAction::SetRotation { assignments } => Some(assignments),
            _ => None,
        })
        .expect("rotation");
    assert_eq!(
        assignments.len(),
        7,
        "the low-fatigue core should use its five-player core plus two-player competitive bench"
    );
    assert!(
        assignments
            .iter()
            .all(|assignment| assignment.player_id != snapshot.roster.players[0].player_id),
        "the nominal star's maximum fatigue should move him out of the active rotation"
    );
    assert_eq!(
        assignments
            .iter()
            .map(|assignment| assignment.minutes)
            .sum::<u16>(),
        snapshot.roster.game_rotation_minutes
    );
    assert!(assignments.iter().all(|assignment| {
        let player = snapshot
            .roster
            .players
            .iter()
            .find(|player| player.player_id == assignment.player_id)
            .expect("assigned player");
        assignment.minutes <= 40_u16.saturating_sub(player.fatigue / 50).max(20)
    }));
    assert!(plan.recommendations.iter().any(|recommendation| matches!(
        recommendation.action,
        AiRecommendedAction::RecommendPortalOffer { .. }
    )));
    assert!(!plan.recommendations.iter().any(|recommendation| matches!(
        recommendation.action,
        AiRecommendedAction::RecommendRecruitingOffer { .. }
    )));
}

#[test]
fn rotation_depth_responds_to_bench_quality_fatigue_and_coach_context() {
    let mut shallow = canonical_snapshot();
    shallow.coach.development_priority = 0;
    shallow.coach.rotation_stability = 1_000;
    for player in &mut shallow.roster.players {
        player.fatigue = 0;
    }
    for player in shallow.roster.players.iter_mut().skip(5) {
        player.estimated_value = 0;
        player.development_upside = 0;
        player.leadership = 0;
        player.chemistry_fit = 0;
        player.requested_minutes = 0;
    }

    let mut deep = canonical_snapshot();
    deep.coach.development_priority = 1_000;
    deep.coach.rotation_stability = 0;
    for player in &mut deep.roster.players {
        player.estimated_value = 800;
        player.development_upside = 800;
        player.leadership = 700;
        player.chemistry_fit = 700;
        player.fatigue = 600;
    }

    let planner = StrategicAiPlanner::new(889, "planner-test/v1").expect("planner");
    let shallow_plan = planner.plan(&shallow).expect("shallow rotation");
    let deep_plan = planner.plan(&deep).expect("deep rotation");
    let rotation = |plan: &AiActionPlan| {
        plan.recommendations
            .iter()
            .find_map(|recommendation| match &recommendation.action {
                AiRecommendedAction::SetRotation { assignments } => Some(assignments.clone()),
                _ => None,
            })
            .expect("rotation recommendation")
    };
    let shallow_rotation = rotation(&shallow_plan);
    let deep_rotation = rotation(&deep_plan);

    assert!(deep_rotation.len() > shallow_rotation.len());
    for (snapshot, assignments) in [(&shallow, shallow_rotation), (&deep, deep_rotation)] {
        assert_eq!(
            assignments
                .iter()
                .map(|assignment| assignment.minutes)
                .sum::<u16>(),
            snapshot.roster.game_rotation_minutes
        );
        assert!(assignments.iter().all(|assignment| {
            let player = snapshot
                .roster
                .players
                .iter()
                .find(|player| player.player_id == assignment.player_id)
                .expect("assigned player");
            assignment.minutes >= 4
                && assignment.minutes <= 40_u16.saturating_sub(player.fatigue / 50).max(20)
        }));
        for need in &snapshot.roster.needs {
            assert!(assignments.iter().any(|assignment| {
                let player = snapshot
                    .roster
                    .players
                    .iter()
                    .find(|player| player.player_id == assignment.player_id)
                    .expect("assigned player");
                player
                    .positions
                    .iter()
                    .any(|position| need.role.contains(position) || position.contains(&need.role))
            }));
        }
    }
}
