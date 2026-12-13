use std::collections::BTreeSet;

use sim_careers::{
    CAREERS_SCHEMA_VERSION, CareersAction, CareersActionResult, CareersError, CareersState,
    DraftState, FinancialTermsQuote, PortalChoiceOutcome, PortalState, RenegotiationDecision,
    RetentionActionKind, RetentionProposal, ReturnClearanceQuote, TransferRiskTier, at_risk_inputs,
    canonical_calendar, canonical_draft_inputs, canonical_financial_quote,
    canonical_full_draft_cycle_fixture, canonical_player, canonical_portal_return_fixture,
};

#[test]
fn transfer_risk_is_factorized_and_staff_uncertainty_is_visible() {
    let mut state = CareersState::new("risk-v1", 1, 10, canonical_calendar()).expect("state");
    state
        .apply_action(CareersAction::AddPlayer {
            action_id: "risk:add".to_owned(),
            player: canonical_player("risk-player", "old-program", at_risk_inputs()),
        })
        .expect("add player");
    let evaluation = state
        .evaluate_transfer_risk("risk-player")
        .expect("risk evaluation");

    assert!(evaluation.exact_internal_risk >= 600);
    assert!(matches!(
        evaluation.tier,
        TransferRiskTier::High | TransferRiskTier::Critical
    ));
    assert!(evaluation.displayed_low <= evaluation.displayed_estimate);
    assert!(evaluation.displayed_estimate <= evaluation.displayed_high);
    assert!(evaluation.displayed_high > evaluation.displayed_low);
    let factors = evaluation
        .contributions
        .iter()
        .map(|item| item.factor.as_str())
        .collect::<BTreeSet<_>>();
    for required in [
        "role-satisfaction",
        "coach-trust",
        "compensation-market-gap",
        "development-confidence",
        "outside-interest",
        "stability",
        "buyout-friction",
    ] {
        assert!(factors.contains(required), "missing factor {required}");
    }
}

#[test]
fn retention_and_renegotiation_improve_but_never_guarantee_staying() {
    let mut state = CareersState::new("retention-v1", 2, 10, canonical_calendar()).expect("state");
    state
        .apply_action(CareersAction::AddPlayer {
            action_id: "retention:add".to_owned(),
            player: canonical_player("retention-player", "old-program", at_risk_inputs()),
        })
        .expect("add");
    let risk_before = state
        .evaluate_transfer_risk("retention-player")
        .expect("risk")
        .exact_internal_risk;
    let result = state
        .apply_action(CareersAction::ApplyRetention {
            action_id: "retention:renegotiate".to_owned(),
            player_id: "retention-player".to_owned(),
            program_id: "old-program".to_owned(),
            proposal: RetentionProposal {
                kind: RetentionActionKind::RenegotiateCompensation,
                quality: 900,
                attention_cost: 20,
                quoted_terms: Some(canonical_financial_quote("retention-quote", 30)),
                market_reference_guarantee: Some(140_000_000),
            },
        })
        .expect("retention");
    let CareersActionResult::Retention(outcome) = result else {
        panic!("expected retention outcome");
    };

    assert_eq!(
        outcome.renegotiation_decision,
        RenegotiationDecision::AcceptedForConsideration
    );
    assert!(outcome.improvement > 0);
    assert!(outcome.risk_after < risk_before);
    assert!(outcome.risk_after > 0);
    assert!(!outcome.staying_guaranteed);
    assert!(
        outcome
            .explanations
            .iter()
            .any(|item| item.factor == "remaining-uncertainty")
    );
}

#[test]
fn canonical_portal_path_can_return_or_complete_new_enrollment_with_bilateral_history() {
    let (state, clearance) = canonical_portal_return_fixture().expect("fixture");
    assert!(matches!(
        state.players["at-risk-player"].portal_state,
        PortalState::Committed { .. }
    ));
    let offer = &state.players["at-risk-player"].offers["new-program-offer"];
    assert_eq!(offer.quoted_terms.source_quote_id, "economy-quote-1");
    assert!(offer.explanation.iter().any(
        |item| item.factor == "estimated-endorsement" && item.explanation.contains("not cash")
    ));

    let mut returned = state.clone();
    returned
        .apply_action(CareersAction::ReturnToOriginalProgram {
            action_id: "portal:return".to_owned(),
            player_id: "at-risk-player".to_owned(),
            clearance,
        })
        .expect("return");
    assert!(matches!(
        returned.players["at-risk-player"].portal_state,
        PortalState::Withdrawn {
            returned_to_original: true,
            ..
        }
    ));
    assert_eq!(
        returned.players["at-risk-player"]
            .current_program_id
            .as_deref(),
        Some("old-program")
    );
    assert!(
        returned.program_history["old-program"]
            .iter()
            .any(|record| record.event == "player-returned")
    );
    assert!(
        returned.program_history["new-program"]
            .iter()
            .any(|record| record.event == "portal-commitment-withdrawn")
    );

    let mut enrolled = state;
    enrolled
        .apply_action(CareersAction::EnrollAtNewProgram {
            action_id: "portal:enroll".to_owned(),
            player_id: "at-risk-player".to_owned(),
        })
        .expect("enroll");
    assert!(matches!(
        enrolled.players["at-risk-player"].portal_state,
        PortalState::Enrolled {
            ref program_id,
            ..
        } if program_id == "new-program"
    ));
    assert_eq!(
        enrolled.players["at-risk-player"]
            .current_program_id
            .as_deref(),
        Some("new-program")
    );
    assert!(
        enrolled.program_history["old-program"]
            .iter()
            .any(|record| record.event == "outgoing-transfer-enrolled")
    );
    assert!(
        enrolled.program_history["new-program"]
            .iter()
            .any(|record| record.event == "incoming-transfer-enrolled")
    );
}

#[test]
fn full_draft_cycle_records_mock_declaration_and_terminal_outcome() {
    let state = canonical_full_draft_cycle_fixture(5).expect("draft fixture");
    let player = &state.players["draft-player"];
    assert_eq!(player.mock_draft_history.len(), 1);
    assert!(player.mock_draft.is_some());
    assert!(matches!(
        player.draft_state,
        DraftState::Selected { .. } | DraftState::Undrafted { .. }
    ));
    assert!(!player.eligibility.college_eligible);
    assert!(
        player
            .history
            .iter()
            .any(|record| record.event == "mock-draft-updated")
    );
    assert!(
        player
            .history
            .iter()
            .any(|record| record.event == "draft-declared")
    );
    assert!(
        player.history.iter().any(|record| {
            record.event == "draft-selected" || record.event == "draft-undrafted"
        })
    );
    assert!(state.program_history["draft-program"].iter().any(|record| {
        record.event == "former-player-drafted" || record.event == "former-player-undrafted"
    }));
}

#[test]
fn testing_player_can_withdraw_before_deadline_and_return_to_college() {
    let mut state = CareersState::new("withdraw-v1", 7, 90, canonical_calendar()).expect("state");
    state
        .apply_action(CareersAction::AddPlayer {
            action_id: "withdraw:add".to_owned(),
            player: canonical_player("withdraw-player", "program", at_risk_inputs()),
        })
        .expect("add");
    state
        .apply_action(CareersAction::UpdateMockDraft {
            action_id: "withdraw:mock".to_owned(),
            player_id: "withdraw-player".to_owned(),
            evaluation_id: "withdraw-evaluation".to_owned(),
            inputs: canonical_draft_inputs(),
        })
        .expect("mock");
    state
        .apply_action(CareersAction::DeclareForDraft {
            action_id: "withdraw:declare".to_owned(),
            player_id: "withdraw-player".to_owned(),
            preserve_eligibility: true,
        })
        .expect("declare");
    state
        .apply_action(CareersAction::AdvanceToDay {
            action_id: "withdraw:advance".to_owned(),
            day: 105,
        })
        .expect("advance");
    state
        .apply_action(CareersAction::WithdrawFromDraft {
            action_id: "withdraw:return".to_owned(),
            player_id: "withdraw-player".to_owned(),
        })
        .expect("withdraw");

    let player = &state.players["withdraw-player"];
    assert!(matches!(
        player.draft_state,
        DraftState::WithdrawnToCollege { .. }
    ));
    assert!(player.eligibility.college_eligible);
    assert!(!player.eligibility.draft_test_return_available);
}

#[test]
fn invalid_transitions_and_deadlines_are_transactional() {
    let mut state = CareersState::new("invalid-v1", 9, 10, canonical_calendar()).expect("state");
    state
        .apply_action(CareersAction::AddPlayer {
            action_id: "invalid:add".to_owned(),
            player: canonical_player("invalid-player", "old-program", at_risk_inputs()),
        })
        .expect("add");
    let before = state.authoritative_digest().expect("digest");
    assert!(matches!(
        state
            .apply_action(CareersAction::MakeContactable {
                action_id: "invalid:contactable".to_owned(),
                player_id: "invalid-player".to_owned(),
            })
            .expect_err("cannot skip portal entry"),
        CareersError::InvalidTransition(_)
    ));
    assert_eq!(state.authoritative_digest().expect("digest"), before);

    state
        .apply_action(CareersAction::AdvanceToDay {
            action_id: "invalid:advance".to_owned(),
            day: 21,
        })
        .expect("advance");
    let after_advance = state.authoritative_digest().expect("digest");
    assert!(matches!(
        state
            .apply_action(CareersAction::EnterPortal {
                action_id: "invalid:late-enter".to_owned(),
                player_id: "invalid-player".to_owned(),
                intent: sim_careers::PortalIntent::IntendsToLeave,
            })
            .expect_err("portal closed"),
        CareersError::DeadlineViolation(_)
    ));
    assert_eq!(state.authoritative_digest().expect("digest"), after_advance);
}

#[test]
fn draft_withdrawal_after_deadline_and_ineligible_portal_entry_are_blocked() {
    let mut state = CareersState::new("deadline-v1", 10, 95, canonical_calendar()).expect("state");
    let mut player = canonical_player("deadline-player", "program", at_risk_inputs());
    player.eligibility.transfer_eligible = false;
    state
        .apply_action(CareersAction::AddPlayer {
            action_id: "deadline:add".to_owned(),
            player,
        })
        .expect("add");
    state
        .apply_action(CareersAction::DeclareForDraft {
            action_id: "deadline:declare".to_owned(),
            player_id: "deadline-player".to_owned(),
            preserve_eligibility: true,
        })
        .expect("declare");
    state
        .apply_action(CareersAction::AdvanceToDay {
            action_id: "deadline:advance".to_owned(),
            day: 111,
        })
        .expect("advance");
    assert!(matches!(
        state
            .apply_action(CareersAction::WithdrawFromDraft {
                action_id: "deadline:late-withdraw".to_owned(),
                player_id: "deadline-player".to_owned(),
            })
            .expect_err("withdrawal closed"),
        CareersError::DeadlineViolation(_)
    ));

    let mut portal =
        CareersState::new("eligibility-v1", 11, 10, canonical_calendar()).expect("state");
    let mut ineligible = canonical_player("ineligible", "program", at_risk_inputs());
    ineligible.eligibility.remaining_seasons = 0;
    portal
        .apply_action(CareersAction::AddPlayer {
            action_id: "eligibility:add".to_owned(),
            player: ineligible,
        })
        .expect("add");
    assert!(matches!(
        portal
            .apply_action(CareersAction::EnterPortal {
                action_id: "eligibility:enter".to_owned(),
                player_id: "ineligible".to_owned(),
                intent: sim_careers::PortalIntent::IntendsToLeave,
            })
            .expect_err("no remaining eligibility"),
        CareersError::EligibilityViolation(_)
    ));
}

#[test]
fn repeated_identical_action_is_idempotent_and_conflicting_reuse_is_rejected() {
    let mut state =
        CareersState::new("idempotent-v1", 12, 10, canonical_calendar()).expect("state");
    let action = CareersAction::AddPlayer {
        action_id: "idempotent:add".to_owned(),
        player: canonical_player("idempotent-player", "program", at_risk_inputs()),
    };
    let first = state.apply_action(action.clone()).expect("first");
    let digest = state.authoritative_digest().expect("digest");
    let second = state.apply_action(action).expect("idempotent replay");
    assert_eq!(first, second);
    assert_eq!(state.authoritative_digest().expect("digest"), digest);
    assert_eq!(state.players.len(), 1);

    let conflict = CareersAction::AddPlayer {
        action_id: "idempotent:add".to_owned(),
        player: canonical_player("different-player", "program", at_risk_inputs()),
    };
    assert!(matches!(
        state
            .apply_action(conflict)
            .expect_err("same id with different payload must fail"),
        CareersError::ActionIdConflict(_)
    ));
    assert_eq!(state.authoritative_digest().expect("digest"), digest);
}

#[test]
fn same_seed_state_and_actions_produce_identical_digest() {
    let (left, _) = canonical_portal_return_fixture().expect("left");
    let (right, _) = canonical_portal_return_fixture().expect("right");
    assert_eq!(
        left.authoritative_digest().expect("left digest"),
        right.authoritative_digest().expect("right digest")
    );
}

#[test]
fn representative_seeds_produce_stay_explore_and_enter_portal_outcomes() {
    let mut outcomes = BTreeSet::new();
    for seed in 0..128 {
        let mut state = CareersState::new("portal-distribution-v1", seed, 10, canonical_calendar())
            .expect("state");
        state
            .apply_action(CareersAction::AddPlayer {
                action_id: "distribution:add".to_owned(),
                player: canonical_player("distribution-player", "program", at_risk_inputs()),
            })
            .expect("add");
        let result = state
            .apply_action(CareersAction::ResolvePortalChoice {
                action_id: "distribution:resolve".to_owned(),
                player_id: "distribution-player".to_owned(),
            })
            .expect("resolve");
        let CareersActionResult::PortalChoice(decision) = result else {
            panic!("expected portal choice");
        };
        outcomes.insert(decision.outcome);
    }
    assert!(outcomes.contains(&PortalChoiceOutcome::Stay));
    assert!(outcomes.contains(&PortalChoiceOutcome::Explore));
    assert!(outcomes.contains(&PortalChoiceOutcome::Enter));
}

#[test]
fn representative_seeds_produce_selected_and_undrafted_terminal_outcomes() {
    let mut selected = 0;
    let mut undrafted = 0;
    for seed in 0..96 {
        let state = canonical_full_draft_cycle_fixture(seed).expect("cycle");
        match state.players["draft-player"].draft_state {
            DraftState::Selected { .. } => selected += 1,
            DraftState::Undrafted { .. } => undrafted += 1,
            ref other => panic!("unexpected terminal draft state {other:?}"),
        }
    }
    assert!(selected > 0);
    assert!(undrafted > 0);
}

#[test]
fn quoted_financial_terms_are_preserved_without_ledger_authority() {
    let (state, _) = canonical_portal_return_fixture().expect("fixture");
    let quote = &state.players["at-risk-player"].offers["new-program-offer"].quoted_terms;
    assert_eq!(
        quote,
        &FinancialTermsQuote {
            schema_version: CAREERS_SCHEMA_VERSION,
            source_quote_id: "economy-quote-1".to_owned(),
            institutional_guarantee: 80_000_000,
            collective_guarantee: 60_000_000,
            estimated_endorsement_opportunity: 20_000_000,
            required_old_program_buyout: 75_000_000,
            term_years: 2,
            valid_through_day: 30,
        }
    );
    assert_eq!(quote.guaranteed_package(), 140_000_000);
    assert_eq!(quote.guaranteed_acquisition_commitment(), 215_000_000);
    assert_eq!(quote.expected_presentation_value(), 235_000_000);
}

#[test]
fn return_clearance_requires_roster_agreement_and_relationship_viability() {
    let (mut state, _) = canonical_portal_return_fixture().expect("fixture");
    let digest = state.authoritative_digest().expect("digest");
    let invalid = ReturnClearanceQuote {
        schema_version: CAREERS_SCHEMA_VERSION,
        source_quote_id: "invalid-clearance".to_owned(),
        original_program_id: "old-program".to_owned(),
        roster_place_available: false,
        agreement_status_resolved: true,
        relationship_viability: 900,
        valid_through_day: 30,
    };
    assert!(matches!(
        state
            .apply_action(CareersAction::ReturnToOriginalProgram {
                action_id: "return:invalid".to_owned(),
                player_id: "at-risk-player".to_owned(),
                clearance: invalid,
            })
            .expect_err("missing roster place"),
        CareersError::InvalidTransition(_)
    ));
    assert_eq!(state.authoritative_digest().expect("digest"), digest);
}
