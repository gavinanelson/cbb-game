use sim_economy::{
    CoachEmploymentAuthorizationRequest, CoachEmploymentPaymentRequest, CoachEmploymentStatus,
    CoachSeparationSettlementRequest, ECONOMY_SCHEMA_VERSION, EconomyAction, EconomyActionResult,
    EconomyError, EconomyPlan, EconomyProductionContext, EconomyRules, EconomyState,
    FacilityCapitalAuthorizationRequest, ResourceSource, canonical_program,
    coach_employment_authorization_digest, coach_employment_payment_digest,
    coach_employment_quote_payload_hash, coach_separation_quote_payload_hash,
    coach_separation_settlement_digest, dollars, rollover_production_economy,
};
use sim_models::{ProgramId, SeasonId};

const PROGRAM_ID: &str = "prg_00000099";
const COACH_ID: &str = "coach_staff";
const CONTRACT_ID: &str = "contract_staff";
const EMPLOYMENT_QUOTE_ID: &str = "coach-employment-staff";
const SEPARATION_QUOTE_ID: &str = "coach-separation-staff";
const SEPARATION_EVENT_ID: &str = "coach-separation-event-staff";

fn production_state() -> EconomyState {
    let mut state = EconomyState::new("staff-finance-test-v1", 99, 2026, EconomyRules::default());
    state
        .apply_action(EconomyAction::AddProgram {
            program: canonical_program(PROGRAM_ID, 2026, dollars(1_000_000)).expect("program"),
        })
        .expect("add program");
    state.production_context = Some(EconomyProductionContext {
        season_id: SeasonId::new("ssn_00002026").expect("season id"),
        season_year: 2026,
        user_program_id: ProgramId::new(PROGRAM_ID).expect("program id"),
    });
    state.revision = 11;
    state.validate().expect("production state");
    state
}

fn employment_request(
    source_quote_id: &str,
    contract_id: &str,
) -> CoachEmploymentAuthorizationRequest {
    CoachEmploymentAuthorizationRequest {
        source_quote_id: source_quote_id.to_owned(),
        program_id: PROGRAM_ID.to_owned(),
        coach_id: COACH_ID.to_owned(),
        contract_id: contract_id.to_owned(),
        resource_source: ResourceSource::Institutional,
        contract_start_season: 2026,
        term_years: 4,
        annual_salary_quote: dollars(2_000_000),
        buyout_quote: dollars(1_000_000),
        purpose: "coach-employment".to_owned(),
        authorization_day: 40,
        valid_through_day: 45,
    }
}

fn separation_request(
    source_quote_id: &str,
    event_id: &str,
    contract_id: &str,
) -> CoachSeparationSettlementRequest {
    CoachSeparationSettlementRequest {
        source_quote_id: source_quote_id.to_owned(),
        settlement_event_id: event_id.to_owned(),
        employment_source_quote_id: EMPLOYMENT_QUOTE_ID.to_owned(),
        program_id: PROGRAM_ID.to_owned(),
        coach_id: COACH_ID.to_owned(),
        contract_id: contract_id.to_owned(),
        resource_source: ResourceSource::Institutional,
        contract_start_season: 2026,
        term_years: 4,
        annual_salary_quote: dollars(2_000_000),
        buyout_quote: dollars(1_000_000),
        purpose: "coach-separation-buyout".to_owned(),
        settlement_day: 80,
        valid_through_day: 85,
    }
}

fn salary_request(season: u16) -> CoachEmploymentPaymentRequest {
    CoachEmploymentPaymentRequest {
        payment_event_id: format!("coach-salary-{season}"),
        employment_source_quote_id: EMPLOYMENT_QUOTE_ID.to_owned(),
        program_id: PROGRAM_ID.to_owned(),
        coach_id: COACH_ID.to_owned(),
        contract_id: CONTRACT_ID.to_owned(),
        season,
        payment_day: 30,
    }
}

fn apply_employment(state: &mut EconomyState) {
    state
        .apply_action(EconomyAction::AuthorizeCoachEmployment {
            request: employment_request(EMPLOYMENT_QUOTE_ID, CONTRACT_ID),
        })
        .expect("employment authorization");
}

fn assert_atomic_failure(state: &mut EconomyState, action: EconomyAction) -> EconomyError {
    let before = state.clone();
    let error = state.apply_action(action).expect_err("action must fail");
    assert_eq!(
        state, &before,
        "failure must preserve exact Economy authority"
    );
    error
}

fn programs_quote_hash(
    schema_version: u16,
    source_quote_id: &str,
    source_revision: u64,
    source_state_digest: &str,
    amount: i64,
    purpose: &str,
    valid_through_day: u16,
) -> String {
    let payload = (
        schema_version,
        source_quote_id,
        source_revision,
        source_state_digest,
        amount,
        purpose,
        valid_through_day,
    );
    let bytes = serde_json::to_vec(&payload).expect("quote payload");
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/programs-resource-quote/v1\0");
    hasher.update(&bytes);
    hasher.finalize().to_hex().to_string()
}

#[test]
fn employment_authorization_binds_exact_contract_and_spends_budgeted_cash() {
    let mut state = production_state();
    let source_revision = state.revision;
    let source_digest = state.authoritative_digest().expect("source digest");
    let cash_before = state.programs[PROGRAM_ID]
        .cash_balance(ResourceSource::Institutional)
        .expect("cash");
    let request = employment_request(EMPLOYMENT_QUOTE_ID, CONTRACT_ID);

    let result = state
        .apply_action(EconomyAction::AuthorizeCoachEmployment {
            request: request.clone(),
        })
        .expect("authorize employment");
    let EconomyActionResult::CoachEmploymentAuthorization(receipt) = result else {
        panic!("expected employment authorization");
    };

    assert_eq!(receipt.schema_version, ECONOMY_SCHEMA_VERSION);
    assert_eq!(receipt.source_quote_id, EMPLOYMENT_QUOTE_ID);
    assert_eq!(receipt.source_revision, source_revision);
    assert_eq!(receipt.source_state_digest, source_digest);
    assert_eq!(receipt.amount, request.annual_salary_quote);
    assert_eq!(receipt.program_id, PROGRAM_ID);
    assert_eq!(receipt.coach_id, COACH_ID);
    assert_eq!(receipt.contract_id, CONTRACT_ID);
    assert_eq!(receipt.term_years, 4);
    assert_eq!(receipt.annual_salary_quote, dollars(2_000_000));
    assert_eq!(receipt.buyout_quote, dollars(1_000_000));
    assert_eq!(
        receipt.payload_hash,
        programs_quote_hash(
            receipt.schema_version,
            &receipt.source_quote_id,
            receipt.source_revision,
            &receipt.source_state_digest,
            receipt.amount,
            &receipt.purpose,
            receipt.valid_through_day,
        )
    );
    assert_eq!(
        receipt.payload_hash,
        coach_employment_quote_payload_hash(&receipt)
    );
    assert_eq!(
        receipt.authorization_digest,
        coach_employment_authorization_digest(&receipt)
    );
    assert_eq!(state.revision, source_revision + 1);
    assert_eq!(
        state.programs[PROGRAM_ID]
            .cash_balance(ResourceSource::Institutional)
            .expect("cash after"),
        cash_before - request.annual_salary_quote
    );
    let entry = state.programs[PROGRAM_ID]
        .ledger
        .entries
        .last()
        .expect("employment entry");
    assert_eq!(
        entry.event_key,
        format!("coach-employment:{EMPLOYMENT_QUOTE_ID}")
    );
    assert_eq!(entry.postings[0].account_id, "expense:coach-employment");
    assert_eq!(entry.postings[0].amount, request.annual_salary_quote);
    assert_eq!(entry.postings[1].account_id, "cash:institutional");
    assert_eq!(entry.postings[1].amount, request.annual_salary_quote);
    let affordability = state
        .affordability(
            PROGRAM_ID,
            2026,
            ResourceSource::Institutional,
            sim_economy::BudgetPurpose::ExistingObligation,
            0,
        )
        .expect("post-employment affordability");
    assert_eq!(affordability.charged, request.annual_salary_quote);
    state.validate().expect("employment state");
}

#[test]
fn separation_settlement_requires_employment_and_spends_the_exact_buyout_once() {
    let mut state = production_state();
    apply_employment(&mut state);
    let source_revision = state.revision;
    let source_digest = state.authoritative_digest().expect("source digest");
    let cash_before = state.programs[PROGRAM_ID]
        .cash_balance(ResourceSource::Institutional)
        .expect("cash");
    let request = separation_request(SEPARATION_QUOTE_ID, SEPARATION_EVENT_ID, CONTRACT_ID);

    let result = state
        .apply_action(EconomyAction::SettleCoachSeparation {
            request: request.clone(),
        })
        .expect("settle separation");
    let EconomyActionResult::CoachSeparationSettlement(receipt) = result else {
        panic!("expected separation settlement");
    };

    assert_eq!(receipt.source_revision, source_revision);
    assert_eq!(receipt.source_state_digest, source_digest);
    assert_eq!(receipt.source_quote_id, SEPARATION_QUOTE_ID);
    assert_eq!(receipt.settlement_event_id, SEPARATION_EVENT_ID);
    assert_eq!(receipt.employment_source_quote_id, EMPLOYMENT_QUOTE_ID);
    assert_eq!(receipt.amount, request.buyout_quote);
    assert_eq!(
        receipt.payload_hash,
        programs_quote_hash(
            receipt.schema_version,
            &receipt.source_quote_id,
            receipt.source_revision,
            &receipt.source_state_digest,
            receipt.amount,
            &receipt.purpose,
            receipt.valid_through_day,
        )
    );
    assert_eq!(
        receipt.payload_hash,
        coach_separation_quote_payload_hash(&receipt)
    );
    assert_eq!(
        receipt.settlement_digest,
        coach_separation_settlement_digest(&receipt)
    );
    assert_eq!(
        state.programs[PROGRAM_ID]
            .cash_balance(ResourceSource::Institutional)
            .expect("cash after"),
        cash_before - request.buyout_quote
    );
    let entry = state.programs[PROGRAM_ID]
        .ledger
        .entries
        .last()
        .expect("separation entry");
    assert_eq!(
        entry.event_key,
        format!("coach-separation:{SEPARATION_EVENT_ID}")
    );
    assert_eq!(entry.postings[0].account_id, "expense:coach-separation");
    assert_eq!(entry.postings[0].amount, request.buyout_quote);
    assert_eq!(entry.postings[1].amount, request.buyout_quote);
    let affordability = state
        .affordability(
            PROGRAM_ID,
            2026,
            ResourceSource::Institutional,
            sim_economy::BudgetPurpose::ExistingObligation,
            0,
        )
        .expect("post-separation affordability");
    assert_eq!(
        affordability.charged,
        dollars(2_000_000) + dollars(1_000_000)
    );
    state.validate().expect("settled state");
}

#[test]
fn zero_buyout_separation_records_the_exit_without_a_cash_posting() {
    let mut state = production_state();
    let mut employment = employment_request(EMPLOYMENT_QUOTE_ID, CONTRACT_ID);
    employment.buyout_quote = 0;
    state
        .apply_action(EconomyAction::AuthorizeCoachEmployment {
            request: employment,
        })
        .expect("zero-buyout employment authorization");
    let cash_before = state.programs[PROGRAM_ID]
        .cash_balance(ResourceSource::Institutional)
        .expect("cash before separation");
    let ledger_entries_before = state.programs[PROGRAM_ID].ledger.entries.len();
    let mut request = separation_request(
        "zero-buyout-separation-quote",
        "zero-buyout-separation-event",
        CONTRACT_ID,
    );
    request.buyout_quote = 0;

    let result = state
        .apply_action(EconomyAction::SettleCoachSeparation { request })
        .expect("record zero-buyout separation");
    let EconomyActionResult::CoachSeparationSettlement(receipt) = result else {
        panic!("expected zero-buyout separation receipt");
    };

    assert_eq!(receipt.amount, 0);
    assert_eq!(receipt.buyout_quote, 0);
    assert_eq!(
        state.programs[PROGRAM_ID]
            .cash_balance(ResourceSource::Institutional)
            .expect("cash after separation"),
        cash_before
    );
    assert_eq!(
        state.programs[PROGRAM_ID].ledger.entries.len(),
        ledger_entries_before
    );
    assert_eq!(
        state.programs[PROGRAM_ID].coach_employment_authorizations[EMPLOYMENT_QUOTE_ID].status,
        CoachEmploymentStatus::Separated
    );
    assert!(
        state.programs[PROGRAM_ID]
            .coach_separation_settlements
            .contains_key("zero-buyout-separation-event")
    );
    state.validate().expect("zero-buyout settled state");
}

#[test]
fn staff_finance_rejects_expired_invalid_unaffordable_and_cash_short_requests_atomically() {
    let base = production_state();

    let mut expired = employment_request("employment-expired", "contract-expired");
    expired.authorization_day = expired.valid_through_day + 1;
    let mut state = base.clone();
    assert!(matches!(
        assert_atomic_failure(
            &mut state,
            EconomyAction::AuthorizeCoachEmployment { request: expired }
        ),
        EconomyError::InvalidTransition(_)
    ));

    let mut wrong_source = employment_request("employment-operating", "contract-operating");
    wrong_source.resource_source = ResourceSource::Operating;
    let mut state = base.clone();
    assert!(matches!(
        assert_atomic_failure(
            &mut state,
            EconomyAction::AuthorizeCoachEmployment {
                request: wrong_source
            }
        ),
        EconomyError::InvalidModel(_)
    ));

    let mut unaffordable = employment_request("employment-over-budget", "contract-over-budget");
    unaffordable.annual_salary_quote = dollars(12_000_001);
    let mut state = base.clone();
    assert!(matches!(
        assert_atomic_failure(
            &mut state,
            EconomyAction::AuthorizeCoachEmployment {
                request: unaffordable
            }
        ),
        EconomyError::Unaffordable { .. }
    ));

    let mut state = base;
    state
        .programs
        .get_mut(PROGRAM_ID)
        .expect("program")
        .budgets
        .get_mut(&2026)
        .expect("budget")
        .institutional_allocation = dollars(30_000_000);
    state.validate().expect("expanded budget");
    let cash = state.programs[PROGRAM_ID]
        .cash_balance(ResourceSource::Institutional)
        .expect("cash");
    let mut cash_short = employment_request("employment-cash-short", "contract-cash-short");
    cash_short.annual_salary_quote = cash + 1;
    assert!(matches!(
        assert_atomic_failure(
            &mut state,
            EconomyAction::AuthorizeCoachEmployment {
                request: cash_short
            }
        ),
        EconomyError::InsufficientCash { .. }
    ));
}

#[test]
fn quote_contract_and_settlement_identities_are_globally_one_use() {
    let mut state = production_state();
    state
        .apply_action(EconomyAction::AddProgram {
            program: canonical_program("prg_00000100", 2026, dollars(1_000_000))
                .expect("second program"),
        })
        .expect("second program");
    let employment = employment_request(EMPLOYMENT_QUOTE_ID, CONTRACT_ID);
    state
        .apply_action(EconomyAction::AuthorizeCoachEmployment {
            request: employment.clone(),
        })
        .expect("employment");
    let after_employment = state.clone();

    assert!(matches!(
        assert_atomic_failure(
            &mut state,
            EconomyAction::AuthorizeCoachEmployment {
                request: employment
            }
        ),
        EconomyError::DuplicateJournalEvent(_)
    ));

    let same_contract = employment_request("different-employment-quote", CONTRACT_ID);
    assert!(matches!(
        assert_atomic_failure(
            &mut state,
            EconomyAction::AuthorizeCoachEmployment {
                request: same_contract
            }
        ),
        EconomyError::Duplicate { .. }
    ));

    assert!(matches!(
        assert_atomic_failure(
            &mut state,
            EconomyAction::AuthorizeFacilityCapital {
                request: FacilityCapitalAuthorizationRequest {
                    source_quote_id: EMPLOYMENT_QUOTE_ID.to_owned(),
                    program_id: "prg_00000100".to_owned(),
                    resource_source: ResourceSource::Institutional,
                    amount: dollars(100_000),
                    purpose: "capital-project".to_owned(),
                    valid_through_day: 250,
                }
            }
        ),
        EconomyError::DuplicateJournalEvent(_)
    ));
    assert_eq!(state, after_employment);

    state
        .apply_action(EconomyAction::SettleCoachSeparation {
            request: separation_request(SEPARATION_QUOTE_ID, SEPARATION_EVENT_ID, CONTRACT_ID),
        })
        .expect("separation");

    let repeated_event = separation_request(
        "different-separation-quote",
        SEPARATION_EVENT_ID,
        "different-contract",
    );
    assert!(matches!(
        assert_atomic_failure(
            &mut state,
            EconomyAction::SettleCoachSeparation {
                request: repeated_event
            }
        ),
        EconomyError::DuplicateJournalEvent(_)
    ));

    let repeated_contract = separation_request(
        "another-separation-quote",
        "another-separation-event",
        CONTRACT_ID,
    );
    assert!(matches!(
        assert_atomic_failure(
            &mut state,
            EconomyAction::SettleCoachSeparation {
                request: repeated_contract
            }
        ),
        EconomyError::Duplicate { .. }
    ));
}

#[test]
fn separation_rejects_missing_mismatched_or_expired_employment_authority() {
    let mut state = production_state();
    let missing = separation_request(SEPARATION_QUOTE_ID, SEPARATION_EVENT_ID, CONTRACT_ID);
    assert!(matches!(
        assert_atomic_failure(
            &mut state,
            EconomyAction::SettleCoachSeparation { request: missing }
        ),
        EconomyError::InvalidTransition(_)
    ));

    apply_employment(&mut state);
    let mut mismatched = separation_request(SEPARATION_QUOTE_ID, SEPARATION_EVENT_ID, CONTRACT_ID);
    mismatched.coach_id = "coach_forged".to_owned();
    assert!(matches!(
        assert_atomic_failure(
            &mut state,
            EconomyAction::SettleCoachSeparation {
                request: mismatched
            }
        ),
        EconomyError::InvalidTransition(_)
    ));

    let mut expired = separation_request(SEPARATION_QUOTE_ID, SEPARATION_EVENT_ID, CONTRACT_ID);
    expired.settlement_day = expired.valid_through_day + 1;
    assert!(matches!(
        assert_atomic_failure(
            &mut state,
            EconomyAction::SettleCoachSeparation { request: expired }
        ),
        EconomyError::InvalidTransition(_)
    ));
}

#[test]
fn multiyear_salary_pays_each_contract_season_once_and_completes_exactly() {
    let mut state = production_state();
    let cash_before = state.programs[PROGRAM_ID]
        .cash_balance(ResourceSource::Institutional)
        .expect("cash before contract");
    apply_employment(&mut state);
    assert_eq!(
        state.programs[PROGRAM_ID].coach_employment_authorizations[EMPLOYMENT_QUOTE_ID].status,
        CoachEmploymentStatus::Active
    );

    for year in 2027..=2029 {
        state = rollover_production_economy(
            &state,
            &SeasonId::new(format!("ssn_0000{year}")).expect("next season id"),
            year,
        )
        .expect("rollover");
        let source_revision = state.revision;
        let source_digest = state.authoritative_digest().expect("source digest");

        if year == 2027 {
            let mut skipped = salary_request(2028);
            skipped.payment_event_id = "coach-salary-skipped".to_owned();
            assert!(matches!(
                assert_atomic_failure(
                    &mut state,
                    EconomyAction::PayCoachContractSeason { request: skipped }
                ),
                EconomyError::InvalidTransition(_)
            ));
        }

        let result = state
            .apply_action(EconomyAction::PayCoachContractSeason {
                request: salary_request(year),
            })
            .expect("pay exact contract season");
        let EconomyActionResult::CoachEmploymentPayment(receipt) = result else {
            panic!("expected coach salary payment");
        };
        assert_eq!(receipt.source_revision, source_revision);
        assert_eq!(receipt.source_state_digest, source_digest);
        assert_eq!(receipt.season, year);
        assert_eq!(receipt.amount, dollars(2_000_000));
        assert_eq!(
            receipt.contract_completed,
            year == 2029,
            "only the final term season completes the contract"
        );
        assert_eq!(
            receipt.payment_digest,
            coach_employment_payment_digest(&receipt)
        );
        let affordability = state
            .affordability(
                PROGRAM_ID,
                year,
                ResourceSource::Institutional,
                sim_economy::BudgetPurpose::ExistingObligation,
                0,
            )
            .expect("salary affordability");
        assert_eq!(affordability.charged, dollars(2_000_000));

        if year == 2027 {
            let mut duplicate_season = salary_request(year);
            duplicate_season.payment_event_id = "coach-salary-2027-again".to_owned();
            assert!(matches!(
                assert_atomic_failure(
                    &mut state,
                    EconomyAction::PayCoachContractSeason {
                        request: duplicate_season
                    }
                ),
                EconomyError::InvalidTransition(_)
            ));
        }
    }

    let employment =
        &state.programs[PROGRAM_ID].coach_employment_authorizations[EMPLOYMENT_QUOTE_ID];
    assert_eq!(employment.status, CoachEmploymentStatus::Completed);
    assert_eq!(
        employment.paid_seasons,
        [2026, 2027, 2028, 2029].into_iter().collect()
    );
    assert_eq!(
        state.programs[PROGRAM_ID].coach_employment_payments.len(),
        3
    );
    assert_eq!(
        state.programs[PROGRAM_ID]
            .cash_balance(ResourceSource::Institutional)
            .expect("cash after term"),
        cash_before - dollars(8_000_000)
    );

    let mut after_completion = salary_request(2029);
    after_completion.payment_event_id = "coach-salary-after-completion".to_owned();
    assert!(matches!(
        assert_atomic_failure(
            &mut state,
            EconomyAction::PayCoachContractSeason {
                request: after_completion
            }
        ),
        EconomyError::InvalidTransition(_)
    ));
    assert!(matches!(
        assert_atomic_failure(
            &mut state,
            EconomyAction::SettleCoachSeparation {
                request: separation_request(
                    "coach-separation-after-completion",
                    "coach-separation-event-after-completion",
                    CONTRACT_ID,
                )
            }
        ),
        EconomyError::InvalidTransition(_)
    ));
    state.validate().expect("completed coach contract");
}

#[test]
fn separated_coach_cannot_receive_later_contract_salary() {
    let mut state = production_state();
    apply_employment(&mut state);
    state
        .apply_action(EconomyAction::SettleCoachSeparation {
            request: separation_request(SEPARATION_QUOTE_ID, SEPARATION_EVENT_ID, CONTRACT_ID),
        })
        .expect("separate coach");
    assert_eq!(
        state.programs[PROGRAM_ID].coach_employment_authorizations[EMPLOYMENT_QUOTE_ID].status,
        CoachEmploymentStatus::Separated
    );
    state = rollover_production_economy(
        &state,
        &SeasonId::new("ssn_00002027").expect("next season"),
        2027,
    )
    .expect("rollover");
    assert!(matches!(
        assert_atomic_failure(
            &mut state,
            EconomyAction::PayCoachContractSeason {
                request: salary_request(2027)
            }
        ),
        EconomyError::InvalidTransition(_)
    ));
}

#[test]
fn receipt_and_balanced_ledger_tampering_fail_validation() {
    let mut state = production_state();
    apply_employment(&mut state);
    state
        .apply_action(EconomyAction::SettleCoachSeparation {
            request: separation_request(SEPARATION_QUOTE_ID, SEPARATION_EVENT_ID, CONTRACT_ID),
        })
        .expect("separation");

    let mut tampered = state.clone();
    tampered
        .programs
        .get_mut(PROGRAM_ID)
        .expect("program")
        .coach_employment_authorizations
        .get_mut(EMPLOYMENT_QUOTE_ID)
        .expect("employment")
        .buyout_quote += 1;
    assert!(tampered.validate().is_err());

    let mut tampered = state.clone();
    tampered
        .programs
        .get_mut(PROGRAM_ID)
        .expect("program")
        .coach_employment_authorizations
        .get_mut(EMPLOYMENT_QUOTE_ID)
        .expect("employment")
        .paid_seasons
        .clear();
    assert!(tampered.validate().is_err());

    let mut tampered = state.clone();
    tampered
        .programs
        .get_mut(PROGRAM_ID)
        .expect("program")
        .coach_separation_settlements
        .get_mut(SEPARATION_EVENT_ID)
        .expect("settlement")
        .source_state_digest = "forged".to_owned();
    assert!(tampered.validate().is_err());

    let mut tampered = state.clone();
    tampered
        .programs
        .get_mut(PROGRAM_ID)
        .expect("program")
        .coach_separation_settlements
        .remove(SEPARATION_EVENT_ID);
    assert!(tampered.validate().is_err());

    let mut tampered = state;
    let entry = tampered
        .programs
        .get_mut(PROGRAM_ID)
        .expect("program")
        .ledger
        .entries
        .iter_mut()
        .find(|entry| entry.event_key == format!("coach-separation:{SEPARATION_EVENT_ID}"))
        .expect("entry");
    entry.postings[0].amount += 1;
    entry.postings[1].amount += 1;
    assert!(tampered.validate().is_err());
}

#[test]
fn staff_finance_actions_are_standalone_and_empty_legacy_json_is_stable() {
    let state = production_state();
    let digest = state.authoritative_digest().expect("legacy digest");
    let value = serde_json::to_value(&state).expect("legacy json");
    assert!(
        value["programs"][PROGRAM_ID]
            .get("coach_employment_authorizations")
            .is_none()
    );
    assert!(
        value["programs"][PROGRAM_ID]
            .get("coach_separation_settlements")
            .is_none()
    );
    assert!(
        value["programs"][PROGRAM_ID]
            .get("coach_employment_payments")
            .is_none()
    );
    let decoded: EconomyState = serde_json::from_value(value.clone()).expect("legacy decode");
    assert_eq!(serde_json::to_value(&decoded).expect("re-encode"), value);
    assert_eq!(decoded.authoritative_digest().expect("digest"), digest);

    let mut state = state;
    let before = state.clone();
    let error = state
        .apply_plan(&EconomyPlan {
            schema_version: ECONOMY_SCHEMA_VERSION,
            actions: vec![EconomyAction::AuthorizeCoachEmployment {
                request: employment_request(EMPLOYMENT_QUOTE_ID, CONTRACT_ID),
            }],
        })
        .expect_err("authorization cannot use an unpublished plan intermediate");
    assert!(matches!(error, EconomyError::InvalidTransition(_)));
    assert_eq!(state, before);
}

#[test]
fn employment_and_separation_financial_history_survive_rollover_exactly() {
    let mut current = production_state();
    apply_employment(&mut current);
    current
        .apply_action(EconomyAction::SettleCoachSeparation {
            request: separation_request(SEPARATION_QUOTE_ID, SEPARATION_EVENT_ID, CONTRACT_ID),
        })
        .expect("separation");
    let program_before = current.programs[PROGRAM_ID].clone();

    let next = rollover_production_economy(
        &current,
        &SeasonId::new("ssn_00002027").expect("next season"),
        2027,
    )
    .expect("rollover");

    assert_eq!(next.programs[PROGRAM_ID], program_before);
    assert_eq!(
        next.programs[PROGRAM_ID].coach_employment_authorizations[EMPLOYMENT_QUOTE_ID].contract_id,
        CONTRACT_ID
    );
    assert_eq!(
        next.programs[PROGRAM_ID].coach_separation_settlements[SEPARATION_EVENT_ID].contract_id,
        CONTRACT_ID
    );
    assert_eq!(next.revision, current.revision + 1);
    next.validate().expect("rolled staff history");
}
