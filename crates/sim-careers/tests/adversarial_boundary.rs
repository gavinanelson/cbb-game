use sim_careers::{
    ActionReceiptKind, CAREERS_SCHEMA_VERSION, CareersAction, CareersActionResult, CareersError,
    CareersPlan, CareersState, DraftOutcome, DraftState, PortalContact, PortalIntent, PortalState,
    at_risk_inputs, canonical_calendar, canonical_draft_inputs, canonical_full_draft_cycle_fixture,
    canonical_player, canonical_portal_return_fixture,
};

fn one_player(day: u16) -> CareersState {
    let mut state = CareersState::new("boundary-v1", 71, day, canonical_calendar()).expect("state");
    state
        .apply_action(CareersAction::AddPlayer {
            action_id: "boundary:add".to_owned(),
            player: canonical_player("boundary-player", "old-program", at_risk_inputs()),
        })
        .expect("player");
    state
}

#[test]
fn transactional_bulk_plan_rolls_back_and_replays_without_per_action_state_clones() {
    let mut state = one_player(10);
    let before = state.authoritative_digest().expect("before");
    let plan = CareersPlan {
        schema_version: CAREERS_SCHEMA_VERSION,
        actions: vec![
            CareersAction::EnterPortal {
                action_id: "bulk:enter".to_owned(),
                player_id: "boundary-player".to_owned(),
                intent: PortalIntent::ExploreWithReturnPossible,
            },
            CareersAction::RegisterPortalContact {
                action_id: "bulk:illegal-contact".to_owned(),
                player_id: "boundary-player".to_owned(),
                contact: PortalContact {
                    program_id: "new-program".to_owned(),
                    contacted_day: 10,
                    coach_relationship: 700,
                    role_fit: 700,
                    system_fit: 700,
                    location_fit: 700,
                    winning_outlook: 700,
                },
            },
        ],
    };
    assert!(matches!(
        state.apply_plan(&plan),
        Err(CareersError::InvalidTransition(_))
    ));
    assert_eq!(state.authoritative_digest().expect("after"), before);

    let valid = CareersPlan {
        schema_version: CAREERS_SCHEMA_VERSION,
        actions: vec![
            CareersAction::EnterPortal {
                action_id: "bulk:enter".to_owned(),
                player_id: "boundary-player".to_owned(),
                intent: PortalIntent::ExploreWithReturnPossible,
            },
            CareersAction::MakeContactable {
                action_id: "bulk:contactable".to_owned(),
                player_id: "boundary-player".to_owned(),
            },
        ],
    };
    let first = state.apply_plan(&valid).expect("first");
    let digest = state.authoritative_digest().expect("digest");
    let replay = state.apply_plan(&valid).expect("replay");
    assert_eq!(first, replay);
    assert_eq!(state.authoritative_digest().expect("replay digest"), digest);
}

#[test]
fn original_program_cannot_recruit_its_own_portal_player() {
    let mut state = one_player(10);
    state
        .apply_plan(&CareersPlan {
            schema_version: CAREERS_SCHEMA_VERSION,
            actions: vec![
                CareersAction::EnterPortal {
                    action_id: "self:enter".to_owned(),
                    player_id: "boundary-player".to_owned(),
                    intent: PortalIntent::ExploreWithReturnPossible,
                },
                CareersAction::MakeContactable {
                    action_id: "self:contactable".to_owned(),
                    player_id: "boundary-player".to_owned(),
                },
            ],
        })
        .expect("contactable");
    let before = state.authoritative_digest().expect("before");
    assert!(matches!(
        state.apply_action(CareersAction::RegisterPortalContact {
            action_id: "self:contact".to_owned(),
            player_id: "boundary-player".to_owned(),
            contact: PortalContact {
                program_id: "old-program".to_owned(),
                contacted_day: 10,
                coach_relationship: 900,
                role_fit: 900,
                system_fit: 900,
                location_fit: 900,
                winning_outlook: 900,
            },
        }),
        Err(CareersError::InvalidTransition(_))
    ));
    assert_eq!(state.authoritative_digest().expect("after"), before);
}

#[test]
fn intended_departure_does_not_silently_gain_return_rights() {
    let mut state = one_player(10);
    state
        .apply_action(CareersAction::EnterPortal {
            action_id: "leave:enter".to_owned(),
            player_id: "boundary-player".to_owned(),
            intent: PortalIntent::IntendsToLeave,
        })
        .expect("enter");
    let clearance = sim_careers::ReturnClearanceQuote {
        schema_version: CAREERS_SCHEMA_VERSION,
        source_quote_id: "clearance:leave".to_owned(),
        original_program_id: "old-program".to_owned(),
        roster_place_available: true,
        agreement_status_resolved: true,
        relationship_viability: 1_000,
        valid_through_day: 30,
    };
    let before = state.authoritative_digest().expect("before");
    assert!(matches!(
        state.apply_action(CareersAction::ReturnToOriginalProgram {
            action_id: "leave:return".to_owned(),
            player_id: "boundary-player".to_owned(),
            clearance,
        }),
        Err(CareersError::InvalidTransition(_))
    ));
    assert_eq!(state.authoritative_digest().expect("after"), before);
}

#[test]
fn draft_terminal_state_clears_college_enrollment_and_obeys_exact_day() {
    let mut state =
        CareersState::new("draft-boundary-v1", 17, 90, canonical_calendar()).expect("state");
    state
        .apply_plan(&CareersPlan {
            schema_version: CAREERS_SCHEMA_VERSION,
            actions: vec![
                CareersAction::AddPlayer {
                    action_id: "draft-boundary:add".to_owned(),
                    player: canonical_player(
                        "draft-boundary-player",
                        "draft-program",
                        at_risk_inputs(),
                    ),
                },
                CareersAction::UpdateMockDraft {
                    action_id: "draft-boundary:mock".to_owned(),
                    player_id: "draft-boundary-player".to_owned(),
                    evaluation_id: "draft-boundary:evaluation".to_owned(),
                    inputs: canonical_draft_inputs(),
                },
                CareersAction::DeclareForDraft {
                    action_id: "draft-boundary:declare".to_owned(),
                    player_id: "draft-boundary-player".to_owned(),
                    preserve_eligibility: false,
                },
                CareersAction::AdvanceToDay {
                    action_id: "draft-boundary:late".to_owned(),
                    day: 121,
                },
            ],
        })
        .expect("prepared");
    let before = state.authoritative_digest().expect("before");
    assert!(matches!(
        state.apply_action(CareersAction::ResolveDraftOutcome {
            action_id: "draft-boundary:resolve-late".to_owned(),
            player_id: "draft-boundary-player".to_owned(),
        }),
        Err(CareersError::DeadlineViolation(_))
    ));
    assert_eq!(state.authoritative_digest().expect("after"), before);

    let mut on_time =
        CareersState::new("draft-boundary-v1", 17, 90, canonical_calendar()).expect("state");
    on_time
        .apply_plan(&CareersPlan {
            schema_version: CAREERS_SCHEMA_VERSION,
            actions: vec![
                CareersAction::AddPlayer {
                    action_id: "draft-on-time:add".to_owned(),
                    player: canonical_player(
                        "draft-on-time-player",
                        "draft-program",
                        at_risk_inputs(),
                    ),
                },
                CareersAction::UpdateMockDraft {
                    action_id: "draft-on-time:mock".to_owned(),
                    player_id: "draft-on-time-player".to_owned(),
                    evaluation_id: "draft-on-time:evaluation".to_owned(),
                    inputs: canonical_draft_inputs(),
                },
                CareersAction::DeclareForDraft {
                    action_id: "draft-on-time:declare".to_owned(),
                    player_id: "draft-on-time-player".to_owned(),
                    preserve_eligibility: false,
                },
                CareersAction::AdvanceToDay {
                    action_id: "draft-on-time:day".to_owned(),
                    day: 120,
                },
                CareersAction::ResolveDraftOutcome {
                    action_id: "draft-on-time:resolve".to_owned(),
                    player_id: "draft-on-time-player".to_owned(),
                },
            ],
        })
        .expect("outcome");
    let player = &on_time.players["draft-on-time-player"];
    assert!(matches!(
        player.draft_state,
        DraftState::Selected { .. } | DraftState::Undrafted { .. }
    ));
    assert!(player.current_program_id.is_none());
    assert!(matches!(
        player.portal_state,
        PortalState::DepartedForDraft { .. }
    ));
}

#[test]
fn oversized_public_identifiers_are_rejected_without_mutation() {
    let mut state = one_player(10);
    let before = state.authoritative_digest().expect("before");
    let oversized = "x".repeat(129);
    assert!(matches!(
        state.apply_action(CareersAction::AdvanceToDay {
            action_id: oversized,
            day: 11,
        }),
        Err(CareersError::InvalidModel(_))
    ));
    assert_eq!(state.authoritative_digest().expect("after"), before);
}

#[test]
fn portal_contacts_cannot_be_backdated_before_entry() {
    let mut state = one_player(10);
    state
        .apply_plan(&CareersPlan {
            schema_version: CAREERS_SCHEMA_VERSION,
            actions: vec![
                CareersAction::EnterPortal {
                    action_id: "backdate:enter".to_owned(),
                    player_id: "boundary-player".to_owned(),
                    intent: PortalIntent::ExploreWithReturnPossible,
                },
                CareersAction::MakeContactable {
                    action_id: "backdate:contactable".to_owned(),
                    player_id: "boundary-player".to_owned(),
                },
            ],
        })
        .expect("contactable");
    let before = state.authoritative_digest().expect("before");
    assert!(matches!(
        state.apply_action(CareersAction::RegisterPortalContact {
            action_id: "backdate:contact".to_owned(),
            player_id: "boundary-player".to_owned(),
            contact: PortalContact {
                program_id: "new-program".to_owned(),
                contacted_day: 9,
                coach_relationship: 700,
                role_fit: 700,
                system_fit: 700,
                location_fit: 700,
                winning_outlook: 700,
            },
        }),
        Err(CareersError::InvalidTransition(_))
    ));
    assert_eq!(state.authoritative_digest().expect("after"), before);
}

#[test]
fn tampered_histories_future_transitions_and_forged_draft_picks_fail_validation() {
    let (state, _) = canonical_portal_return_fixture().expect("portal fixture");

    let mut wrong_player = state.clone();
    wrong_player
        .players
        .get_mut("at-risk-player")
        .expect("player")
        .history[0]
        .player_id = "forged-player".to_owned();
    assert!(matches!(
        wrong_player.validate(),
        Err(CareersError::InvalidModel(_))
    ));

    let mut future_program_history = state.clone();
    future_program_history
        .program_history
        .get_mut("old-program")
        .expect("history")[0]
        .day = state.day + 1;
    assert!(matches!(
        future_program_history.validate(),
        Err(CareersError::InvalidModel(_))
    ));

    let mut early_portal = state.clone();
    let player = early_portal
        .players
        .get_mut("at-risk-player")
        .expect("player");
    player.portal_state = PortalState::Contactable {
        entered_day: 9,
        intent: PortalIntent::ExploreWithReturnPossible,
    };
    assert!(matches!(
        early_portal.validate(),
        Err(CareersError::InvalidModel(_))
    ));

    let mut invalid_pick = canonical_full_draft_cycle_fixture(5).expect("draft fixture");
    let draft_day = invalid_pick.calendar.draft_day;
    let player = invalid_pick
        .players
        .get_mut("draft-player")
        .expect("draft player");
    player.draft_state = DraftState::Selected { pick: 0, draft_day };
    assert!(matches!(
        invalid_pick.validate(),
        Err(CareersError::InvalidModel(_))
    ));
}

#[test]
fn immutable_quote_ids_and_current_mock_projection_reject_tampering() {
    let (state, _) = canonical_portal_return_fixture().expect("portal fixture");
    let mut quote_collision = state.clone();
    let player = quote_collision
        .players
        .get_mut("at-risk-player")
        .expect("player");
    let mut forged = player.offers["new-program-offer"].clone();
    forged.id = "forged-offer".to_owned();
    forged.quoted_terms.institutional_guarantee += 1;
    player.offers.insert(forged.id.clone(), forged);
    assert!(matches!(
        quote_collision.validate(),
        Err(CareersError::InvalidModel(_))
    ));

    let mut draft = canonical_full_draft_cycle_fixture(8).expect("draft fixture");
    draft
        .players
        .get_mut("draft-player")
        .expect("player")
        .mock_draft = None;
    assert!(matches!(
        draft.validate(),
        Err(CareersError::InvalidModel(_))
    ));
}

#[test]
fn forged_receipt_identity_and_semantically_wrong_result_are_rejected() {
    let state = one_player(10);

    let mut wrong_identity = state.clone();
    let receipt = wrong_identity.action_receipts["boundary:add"].clone();
    wrong_identity
        .action_receipts
        .insert("forged:receipt-id".to_owned(), receipt);
    assert!(matches!(
        wrong_identity.validate(),
        Err(CareersError::InvalidModel(_))
    ));

    let mut wrong_result = state;
    let receipt = wrong_result
        .action_receipts
        .get_mut("boundary:add")
        .expect("receipt");
    receipt.result_json = serde_json::to_string(&CareersActionResult::Draft(DraftOutcome {
        player_id: "boundary-player".to_owned(),
        selected: false,
        pick: None,
        probability_basis_points: 0,
        deterministic_roll: 0,
        explanations: Vec::new(),
    }))
    .expect("result JSON");
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/careers-action-result/v1\0");
    hasher.update(receipt.result_json.as_bytes());
    receipt.result_digest = hasher.finalize().to_hex().to_string();
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/careers-action-receipt/v2\0");
    hasher.update(b"boundary:add");
    hasher.update(&[0, receipt.action_kind as u8]);
    hasher.update(&[0]);
    hasher.update(receipt.action_digest.as_bytes());
    hasher.update(&[0]);
    hasher.update(receipt.result_digest.as_bytes());
    receipt.receipt_digest = hasher.finalize().to_hex().to_string();
    assert!(matches!(
        wrong_result.validate(),
        Err(CareersError::InvalidModel(_))
    ));
}

#[test]
fn compact_receipt_shape_round_trips_and_rejects_legacy_full_action_payloads() {
    let state = one_player(10);
    let bytes = serde_json::to_vec(&state).expect("state JSON");
    let restored: CareersState = serde_json::from_slice(&bytes).expect("restored state");
    restored.validate().expect("valid compact receipts");
    let receipt = &restored.action_receipts["boundary:add"];
    assert_eq!(receipt.action_kind, ActionReceiptKind::AddPlayer);
    assert_eq!(receipt.subject_id, None);
    assert_eq!(receipt.action_digest.len(), 64);
    assert_eq!(receipt.result_digest.len(), 64);
    assert_eq!(receipt.receipt_digest.len(), 64);

    let mut legacy: serde_json::Value = serde_json::from_slice(&bytes).expect("state value");
    legacy["action_receipts"]["boundary:add"]["action_json"] =
        serde_json::json!("{\"forged\":\"full-action-payload\"}");
    assert!(
        serde_json::from_value::<CareersState>(legacy).is_err(),
        "strict compact receipt reader must reject the abandoned full-action shape"
    );
}

#[test]
fn receipt_growth_and_conflicts_remain_deterministic_pending_durable_compaction() {
    let mut state = one_player(10);
    let plan = CareersPlan {
        schema_version: CAREERS_SCHEMA_VERSION,
        actions: (0..512)
            .map(|index| CareersAction::AdvanceToDay {
                action_id: format!("receipt-growth:{index}"),
                day: 10,
            })
            .collect(),
    };
    state.apply_plan(&plan).expect("growth plan");
    let receipt_count = state.action_receipts.len();
    let digest = state.authoritative_digest().expect("digest");
    state.apply_plan(&plan).expect("exact replay");
    assert_eq!(state.action_receipts.len(), receipt_count);
    assert_eq!(state.authoritative_digest().expect("replay digest"), digest);

    let conflict = CareersPlan {
        schema_version: CAREERS_SCHEMA_VERSION,
        actions: vec![CareersAction::AdvanceToDay {
            action_id: "receipt-growth:0".to_owned(),
            day: 11,
        }],
    };
    assert!(matches!(
        state.apply_plan(&conflict),
        Err(CareersError::ActionIdConflict(_))
    ));
    assert_eq!(
        state.authoritative_digest().expect("conflict digest"),
        digest
    );
}
