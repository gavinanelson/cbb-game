use sim_economy::{
    ECONOMY_SCHEMA_VERSION, EconomyAction, EconomyActionResult, EconomyError, EconomyPlan,
    EconomyProductionContext, EconomyRules, EconomyState, FacilityCapitalAuthorizationRequest,
    ResourceSource, canonical_program, dollars, facility_capital_authorization_digest,
    facility_capital_quote_payload_hash, rollover_production_economy,
};
use sim_models::{ProgramId, SeasonId};

const PROGRAM_ID: &str = "prg_facility";
const QUOTE_ID: &str = "facility-training-level-two";

fn facility_request(
    source_quote_id: &str,
    source: ResourceSource,
    amount: i64,
) -> FacilityCapitalAuthorizationRequest {
    FacilityCapitalAuthorizationRequest {
        source_quote_id: source_quote_id.to_owned(),
        program_id: PROGRAM_ID.to_owned(),
        resource_source: source,
        amount,
        purpose: "capital-project".to_owned(),
        valid_through_day: 250,
    }
}

fn production_state() -> EconomyState {
    let mut state = EconomyState::new(
        "facility-capital-test-v1",
        88,
        2026,
        EconomyRules::default(),
    );
    state
        .apply_action(EconomyAction::AddProgram {
            program: canonical_program(PROGRAM_ID, 2026, dollars(1_200_000)).expect("program"),
        })
        .expect("add program");
    state.production_context = Some(EconomyProductionContext {
        season_id: SeasonId::new("ssn_00002026").expect("season id"),
        season_year: 2026,
        user_program_id: ProgramId::new(PROGRAM_ID).expect("program id"),
    });
    state.revision = 7;
    state.validate().expect("production state");
    state
}

#[test]
fn facility_authorization_spends_exact_restricted_cash_and_returns_programs_quote_witness() {
    let mut state = production_state();
    let amount = dollars(1_250_000);
    let source_revision = state.revision;
    let source_state_digest = state.authoritative_digest().expect("source digest");
    let operating_before = state.programs[PROGRAM_ID]
        .cash_balance(ResourceSource::Operating)
        .expect("operating cash");
    let institutional_before = state.programs[PROGRAM_ID]
        .cash_balance(ResourceSource::Institutional)
        .expect("institutional cash");
    let collective_before = state.programs[PROGRAM_ID]
        .cash_balance(ResourceSource::Collective)
        .expect("collective cash");

    let result = state
        .apply_action(EconomyAction::AuthorizeFacilityCapital {
            request: facility_request(QUOTE_ID, ResourceSource::Institutional, amount),
        })
        .expect("authorize facility capital");
    let EconomyActionResult::FacilityCapitalAuthorization(receipt) = result else {
        panic!("expected facility authorization receipt");
    };

    assert_eq!(receipt.schema_version, ECONOMY_SCHEMA_VERSION);
    assert_eq!(receipt.source_quote_id, QUOTE_ID);
    assert_eq!(receipt.source_revision, source_revision);
    assert_eq!(receipt.source_state_digest, source_state_digest);
    assert_eq!(receipt.amount, amount);
    assert_eq!(receipt.purpose, "capital-project");
    assert_eq!(receipt.valid_through_day, 250);
    assert_eq!(receipt.program_id, PROGRAM_ID);
    assert_eq!(receipt.resource_source, ResourceSource::Institutional);
    assert_eq!(receipt.season, 2026);
    assert_eq!(
        receipt.payload_hash,
        facility_capital_quote_payload_hash(&receipt),
        "the common fields use Programs' ResourceAuthorizationQuote hash contract"
    );
    assert_eq!(
        receipt.authorization_digest,
        facility_capital_authorization_digest(&receipt)
    );
    assert_eq!(state.revision, source_revision + 1);
    assert_eq!(
        state.programs[PROGRAM_ID]
            .cash_balance(ResourceSource::Institutional)
            .expect("institutional cash after authorization"),
        institutional_before - amount
    );
    assert_eq!(
        state.programs[PROGRAM_ID]
            .cash_balance(ResourceSource::Operating)
            .expect("operating cash after authorization"),
        operating_before
    );
    assert_eq!(
        state.programs[PROGRAM_ID]
            .cash_balance(ResourceSource::Collective)
            .expect("collective cash after authorization"),
        collective_before
    );
    let entry = state.programs[PROGRAM_ID]
        .ledger
        .entries
        .last()
        .expect("facility ledger entry");
    assert_eq!(entry.id, format!("facility-capital:{QUOTE_ID}"));
    assert_eq!(entry.event_key, entry.id);
    assert_eq!(entry.postings.len(), 2);
    assert_eq!(entry.postings[0].account_id, "expense:facility-capital");
    assert_eq!(entry.postings[0].amount, amount);
    assert_eq!(entry.postings[1].account_id, "cash:institutional");
    assert_eq!(entry.postings[1].amount, amount);
    state.validate().expect("authorized state validates");
}

#[test]
fn facility_maintenance_authorization_preserves_exact_quote_fields_and_books_maintenance() {
    let mut state = production_state();
    let source_revision = state.revision;
    let source_state_digest = state.authoritative_digest().expect("source digest");
    let amount = dollars(125_000);
    let operating_before = state.programs[PROGRAM_ID]
        .cash_balance(ResourceSource::Operating)
        .expect("operating cash");
    let request = FacilityCapitalAuthorizationRequest {
        source_quote_id: "facility-maintenance-training-2026".to_owned(),
        program_id: PROGRAM_ID.to_owned(),
        resource_source: ResourceSource::Operating,
        amount,
        purpose: "facility-maintenance".to_owned(),
        valid_through_day: 90,
    };

    let result = state
        .apply_action(EconomyAction::AuthorizeFacilityCapital { request })
        .expect("authorize facility maintenance");
    let EconomyActionResult::FacilityCapitalAuthorization(receipt) = result else {
        panic!("expected facility authorization receipt");
    };

    assert_eq!(receipt.source_revision, source_revision);
    assert_eq!(receipt.source_state_digest, source_state_digest);
    assert_eq!(receipt.purpose, "facility-maintenance");
    assert_eq!(receipt.amount, amount);
    assert_eq!(
        receipt.payload_hash,
        facility_capital_quote_payload_hash(&receipt)
    );
    assert_eq!(
        state.programs[PROGRAM_ID]
            .cash_balance(ResourceSource::Operating)
            .expect("operating cash after maintenance funding"),
        operating_before - amount
    );
    let entry = state.programs[PROGRAM_ID]
        .ledger
        .entries
        .last()
        .expect("maintenance ledger entry");
    assert_eq!(
        entry.event_key,
        "facility-maintenance:facility-maintenance-training-2026"
    );
    assert_eq!(entry.postings[0].account_id, "expense:facility-maintenance");
    state.validate().expect("maintenance funding validates");
}

#[test]
fn facility_authorization_rejects_invalid_or_unaffordable_requests_atomically() {
    let base = production_state();
    let institutional_cash = base.programs[PROGRAM_ID]
        .cash_balance(ResourceSource::Institutional)
        .expect("institutional cash");
    for (label, request) in [
        (
            "zero",
            facility_request("facility-zero", ResourceSource::Institutional, 0),
        ),
        (
            "negative",
            facility_request("facility-negative", ResourceSource::Institutional, -1),
        ),
        (
            "collective",
            facility_request(
                "facility-collective",
                ResourceSource::Collective,
                dollars(100_000),
            ),
        ),
        (
            "malformed-id",
            facility_request(
                "Facility Capital",
                ResourceSource::Institutional,
                dollars(100_000),
            ),
        ),
    ] {
        let mut state = base.clone();
        assert!(
            state
                .apply_action(EconomyAction::AuthorizeFacilityCapital { request })
                .is_err(),
            "{label} request must fail"
        );
        assert_eq!(state, base, "{label} failure must not mutate authority");
    }

    let mut state = base.clone();
    let error = state
        .apply_action(EconomyAction::AuthorizeFacilityCapital {
            request: facility_request(
                "facility-unaffordable",
                ResourceSource::Institutional,
                institutional_cash + 1,
            ),
        })
        .expect_err("unaffordable request");
    assert!(matches!(
        error,
        EconomyError::InsufficientCash {
            resource_source: ResourceSource::Institutional,
            requested,
            available,
            ..
        } if requested == institutional_cash + 1 && available == institutional_cash
    ));
    assert_eq!(state, base, "unaffordable failure must be atomic");

    let mut state = base.clone();
    let error = state
        .apply_plan(&EconomyPlan {
            schema_version: ECONOMY_SCHEMA_VERSION,
            actions: vec![EconomyAction::AuthorizeFacilityCapital {
                request: facility_request(
                    "facility-plan-intermediate",
                    ResourceSource::Operating,
                    dollars(100_000),
                ),
            }],
        })
        .expect_err("facility authorization cannot use an unpublished plan intermediate");
    assert!(matches!(error, EconomyError::InvalidTransition(_)));
    assert_eq!(state, base, "rejected plan must be atomic");
}

#[test]
fn facility_authorization_identity_is_global_and_cannot_double_spend_on_replay() {
    let mut state = production_state();
    state
        .apply_action(EconomyAction::AddProgram {
            program: canonical_program("prg_facility_two", 2026, dollars(1_000_000))
                .expect("second program"),
        })
        .expect("add second program");
    let request = facility_request(
        "facility-one-use",
        ResourceSource::Operating,
        dollars(500_000),
    );
    state
        .apply_action(EconomyAction::AuthorizeFacilityCapital {
            request: request.clone(),
        })
        .expect("first authorization");
    let after_first = state.clone();

    assert!(matches!(
        state.apply_action(EconomyAction::AuthorizeFacilityCapital {
            request: request.clone()
        }),
        Err(EconomyError::DuplicateJournalEvent(_))
    ));
    assert_eq!(state, after_first, "exact replay cannot double-spend");

    let mut conflicting = request;
    conflicting.amount += 1;
    assert!(matches!(
        state.apply_action(EconomyAction::AuthorizeFacilityCapital {
            request: conflicting
        }),
        Err(EconomyError::DuplicateJournalEvent(_))
    ));
    assert_eq!(state, after_first, "conflicting replay cannot mutate state");

    let mut cross_program = facility_request(
        "facility-one-use",
        ResourceSource::Institutional,
        dollars(100_000),
    );
    cross_program.program_id = "prg_facility_two".to_owned();
    assert!(matches!(
        state.apply_action(EconomyAction::AuthorizeFacilityCapital {
            request: cross_program
        }),
        Err(EconomyError::DuplicateJournalEvent(_))
    ));
    assert_eq!(
        state, after_first,
        "quote identity is globally one-use across programs"
    );
}

#[test]
fn facility_receipt_and_ledger_tampering_fail_closed() {
    let mut state = production_state();
    state
        .apply_action(EconomyAction::AuthorizeFacilityCapital {
            request: facility_request(QUOTE_ID, ResourceSource::Institutional, dollars(750_000)),
        })
        .expect("authorization");

    let mut receipt_tamper = state.clone();
    receipt_tamper
        .programs
        .get_mut(PROGRAM_ID)
        .expect("program")
        .facility_capital_authorizations
        .get_mut(QUOTE_ID)
        .expect("receipt")
        .amount += 1;
    assert!(receipt_tamper.validate().is_err());

    let mut missing_receipt = state.clone();
    missing_receipt
        .programs
        .get_mut(PROGRAM_ID)
        .expect("program")
        .facility_capital_authorizations
        .remove(QUOTE_ID);
    assert!(missing_receipt.validate().is_err());

    let mut missing_ledger = state.clone();
    let program = missing_ledger
        .programs
        .get_mut(PROGRAM_ID)
        .expect("program");
    program
        .ledger
        .entries
        .retain(|entry| entry.event_key != format!("facility-capital:{QUOTE_ID}"));
    program
        .ledger
        .event_keys
        .remove(&format!("facility-capital:{QUOTE_ID}"));
    assert!(missing_ledger.validate().is_err());

    let mut balanced_amount_tamper = state;
    let program = balanced_amount_tamper
        .programs
        .get_mut(PROGRAM_ID)
        .expect("program");
    let entry = program
        .ledger
        .entries
        .iter_mut()
        .find(|entry| entry.event_key == format!("facility-capital:{QUOTE_ID}"))
        .expect("facility entry");
    entry.postings[0].amount += 1;
    entry.postings[1].amount += 1;
    assert!(
        balanced_amount_tamper.validate().is_err(),
        "even a balanced posting tamper must disagree with its receipt"
    );
}

#[test]
fn legacy_empty_state_round_trips_without_new_fields_or_digest_changes() {
    let state = production_state();
    let digest = state.authoritative_digest().expect("legacy digest");
    let value = serde_json::to_value(&state).expect("legacy json");
    assert!(
        value["programs"][PROGRAM_ID]
            .get("facility_capital_authorizations")
            .is_none(),
        "empty compatibility collection stays absent"
    );
    let decoded: EconomyState = serde_json::from_value(value.clone()).expect("legacy decode");
    assert_eq!(
        serde_json::to_value(&decoded).expect("re-encode legacy state"),
        value
    );
    assert_eq!(
        decoded.authoritative_digest().expect("decoded digest"),
        digest
    );
}

#[test]
fn facility_authorization_survives_validation_and_season_rollover_exactly() {
    let mut current = production_state();
    current
        .apply_action(EconomyAction::AuthorizeFacilityCapital {
            request: facility_request(QUOTE_ID, ResourceSource::Operating, dollars(600_000)),
        })
        .expect("facility authorization");
    let receipt = current.programs[PROGRAM_ID].facility_capital_authorizations[QUOTE_ID].clone();
    let program_before = current.programs[PROGRAM_ID].clone();

    let next = rollover_production_economy(
        &current,
        &SeasonId::new("ssn_00002027").expect("next season"),
        2027,
    )
    .expect("roll over Economy");

    assert_eq!(
        next.programs[PROGRAM_ID].facility_capital_authorizations[QUOTE_ID],
        receipt
    );
    assert_eq!(next.programs[PROGRAM_ID], program_before);
    assert_eq!(next.revision, current.revision + 1);
    next.validate().expect("rolled receipt validates");
}
