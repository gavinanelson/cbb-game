use sim_economy::{
    AgreementStatus, BudgetPurpose, BuyoutClause, CoachChangeClause, ECONOMY_SCHEMA_VERSION,
    EconomyAction, EconomyActionResult, EconomyError, EconomyPlan, EconomyProductionContext,
    EconomyRules, EconomyState, PortalOfferAuthorizationRequest, PortalOfferAuthorizationStatus,
    PortalOfferSettlementRequest, ResourceSource, canonical_agreement, canonical_program, dollars,
    portal_offer_authorization_digest, portal_offer_settlement_digest, rollover_production_economy,
};
use sim_models::{ProgramId, SeasonId};

const ORIGIN_ID: &str = "prg_00000201";
const DESTINATION_ID: &str = "prg_00000202";
const PLAYER_ID: &str = "player_portal";
const OLD_AGREEMENT_ID: &str = "agreement_old_portal";
const NEW_AGREEMENT_ID: &str = "agreement_new_portal";
const QUOTE_ID: &str = "portal-financial-quote";
const OFFER_ID: &str = "portal-offer";
const SETTLEMENT_ID: &str = "portal-settlement";

fn production_state() -> EconomyState {
    let mut state = EconomyState::new("portal-finance-test-v1", 121, 2026, EconomyRules::default());
    for program_id in [ORIGIN_ID, DESTINATION_ID] {
        state
            .apply_action(EconomyAction::AddProgram {
                program: canonical_program(program_id, 2026, dollars(1_000_000)).expect("program"),
            })
            .expect("add program");
    }
    state
        .apply_action(EconomyAction::SignAgreement {
            agreement: canonical_agreement(
                OLD_AGREEMENT_ID,
                PLAYER_ID,
                ORIGIN_ID,
                2026,
                vec![dollars(2_000_000), dollars(2_000_000)],
                vec![dollars(1_000_000), dollars(1_000_000)],
                BuyoutClause::Fixed {
                    amount: dollars(750_000),
                },
                CoachChangeClause::None,
            ),
            purpose: BudgetPurpose::Retention,
        })
        .expect("old agreement");
    state.production_context = Some(EconomyProductionContext {
        season_id: SeasonId::new("ssn_00002026").expect("season id"),
        season_year: 2026,
        user_program_id: ProgramId::new(DESTINATION_ID).expect("program id"),
    });
    state.revision = 20;
    state.validate().expect("production state");
    state
}

fn destination_agreement(
    agreement_id: &str,
    player_id: &str,
    institutional_annual: Vec<i64>,
    collective_annual: Vec<i64>,
) -> sim_economy::PlayerCompensationAgreement {
    canonical_agreement(
        agreement_id,
        player_id,
        DESTINATION_ID,
        2026,
        institutional_annual,
        collective_annual,
        BuyoutClause::RemainingPercent {
            basis_points: 5_000,
        },
        CoachChangeClause::None,
    )
}

fn transfer_offer() -> PortalOfferAuthorizationRequest {
    PortalOfferAuthorizationRequest {
        source_quote_id: QUOTE_ID.to_owned(),
        offer_id: OFFER_ID.to_owned(),
        player_id: PLAYER_ID.to_owned(),
        origin_program_id: ORIGIN_ID.to_owned(),
        destination_program_id: DESTINATION_ID.to_owned(),
        destination_agreement: destination_agreement(
            NEW_AGREEMENT_ID,
            PLAYER_ID,
            vec![dollars(3_000_000), dollars(3_000_000)],
            vec![dollars(2_000_000), dollars(2_000_000)],
        ),
        old_agreement_id: Some(OLD_AGREEMENT_ID.to_owned()),
        completed_years: Some(0),
        institutional_guarantee: dollars(6_000_000),
        collective_guarantee: dollars(4_000_000),
        estimated_endorsement_opportunity: dollars(1_000_000),
        required_old_program_buyout: dollars(750_000),
        term_years: 2,
        authorization_day: 40,
        valid_through_day: 60,
    }
}

fn no_old_offer(
    suffix: &str,
    institutional_annual: i64,
    collective_annual: i64,
) -> PortalOfferAuthorizationRequest {
    let player_id = format!("player-{suffix}");
    PortalOfferAuthorizationRequest {
        source_quote_id: format!("portal-quote-{suffix}"),
        offer_id: format!("portal-offer-{suffix}"),
        player_id: player_id.clone(),
        origin_program_id: ORIGIN_ID.to_owned(),
        destination_program_id: DESTINATION_ID.to_owned(),
        destination_agreement: destination_agreement(
            &format!("portal-agreement-{suffix}"),
            &player_id,
            vec![institutional_annual, institutional_annual],
            vec![collective_annual, collective_annual],
        ),
        old_agreement_id: None,
        completed_years: None,
        institutional_guarantee: institutional_annual * 2,
        collective_guarantee: collective_annual * 2,
        estimated_endorsement_opportunity: dollars(500_000),
        required_old_program_buyout: 0,
        term_years: 2,
        authorization_day: 40,
        valid_through_day: 60,
    }
}

fn authorize_transfer(state: &mut EconomyState) {
    state
        .apply_action(EconomyAction::AuthorizePortalOffer {
            request: transfer_offer(),
        })
        .expect("portal authorization");
}

fn assert_atomic_failure(state: &mut EconomyState, action: EconomyAction) -> EconomyError {
    let before = state.clone();
    let error = state.apply_action(action).expect_err("action must fail");
    assert_eq!(state, &before, "failure must preserve exact Economy state");
    error
}

#[test]
fn portal_authorization_maps_losslessly_to_careers_terms_and_reserves_capacity() {
    let mut state = production_state();
    let source_revision = state.revision;
    let source_digest = state.authoritative_digest().expect("source digest");
    let cash_before = state.programs[DESTINATION_ID]
        .cash_balance(ResourceSource::Institutional)
        .expect("cash");
    let request = transfer_offer();

    let result = state
        .apply_action(EconomyAction::AuthorizePortalOffer {
            request: request.clone(),
        })
        .expect("authorize portal offer");
    let EconomyActionResult::PortalOfferAuthorization(receipt) = result else {
        panic!("expected portal authorization");
    };

    let careers_quote_shape = serde_json::json!({
        "schema_version": ECONOMY_SCHEMA_VERSION,
        "source_quote_id": QUOTE_ID,
        "institutional_guarantee": request.institutional_guarantee,
        "collective_guarantee": request.collective_guarantee,
        "estimated_endorsement_opportunity": request.estimated_endorsement_opportunity,
        "required_old_program_buyout": request.required_old_program_buyout,
        "term_years": request.term_years,
        "valid_through_day": request.valid_through_day,
    });
    let receipt_quote_shape = serde_json::json!({
        "schema_version": receipt.schema_version,
        "source_quote_id": receipt.source_quote_id,
        "institutional_guarantee": receipt.institutional_guarantee,
        "collective_guarantee": receipt.collective_guarantee,
        "estimated_endorsement_opportunity": receipt.estimated_endorsement_opportunity,
        "required_old_program_buyout": receipt.required_old_program_buyout,
        "term_years": receipt.term_years,
        "valid_through_day": receipt.valid_through_day,
    });
    assert_eq!(receipt_quote_shape, careers_quote_shape);
    assert_eq!(receipt.source_revision, source_revision);
    assert_eq!(receipt.source_state_digest, source_digest);
    assert_eq!(receipt.offer_id, OFFER_ID);
    assert_eq!(receipt.player_id, PLAYER_ID);
    assert_eq!(receipt.origin_program_id, ORIGIN_ID);
    assert_eq!(receipt.destination_program_id, DESTINATION_ID);
    assert_eq!(receipt.destination_agreement_id, NEW_AGREEMENT_ID);
    assert_eq!(receipt.status, PortalOfferAuthorizationStatus::Open);
    assert_eq!(
        receipt.authorization_digest,
        portal_offer_authorization_digest(&receipt)
    );
    assert_eq!(
        state.programs[DESTINATION_ID]
            .cash_balance(ResourceSource::Institutional)
            .expect("escrowed cash"),
        cash_before - request.required_old_program_buyout
    );
    assert_eq!(
        state.programs[DESTINATION_ID]
            .ledger
            .account_balance("asset:portal-guarantee-reserve")
            .expect("guarantee reserve"),
        request.institutional_guarantee + request.collective_guarantee
    );
    assert_eq!(
        state.programs[DESTINATION_ID]
            .ledger
            .account_balance("asset:portal-buyout-escrow")
            .expect("buyout escrow"),
        request.required_old_program_buyout
    );
    let institutional = state
        .affordability(
            DESTINATION_ID,
            2026,
            ResourceSource::Institutional,
            BudgetPurpose::Acquisition,
            0,
        )
        .expect("institutional affordability");
    assert_eq!(institutional.charged, dollars(3_000_000) + dollars(750_000));
    let collective = state
        .affordability(
            DESTINATION_ID,
            2026,
            ResourceSource::Collective,
            BudgetPurpose::Acquisition,
            0,
        )
        .expect("collective affordability");
    assert_eq!(collective.charged, dollars(2_000_000));
    state.validate().expect("reserved authority");
}

#[test]
fn exact_transfer_settlement_consumes_reservation_through_existing_transfer_mechanics() {
    let mut state = production_state();
    let destination_cash_before = state.programs[DESTINATION_ID]
        .cash_balance(ResourceSource::Institutional)
        .expect("destination cash");
    let origin_cash_before = state.programs[ORIGIN_ID]
        .cash_balance(ResourceSource::Institutional)
        .expect("origin cash");
    authorize_transfer(&mut state);
    let source_revision = state.revision;
    let source_digest = state.authoritative_digest().expect("source digest");

    let result = state
        .apply_action(EconomyAction::SettlePortalOffer {
            request: PortalOfferSettlementRequest {
                settlement_event_id: SETTLEMENT_ID.to_owned(),
                source_quote_id: QUOTE_ID.to_owned(),
                settlement_day: 50,
            },
        })
        .expect("settle transfer");
    let EconomyActionResult::PortalOfferSettlement(receipt) = result else {
        panic!("expected portal settlement");
    };

    assert_eq!(receipt.source_revision, source_revision);
    assert_eq!(receipt.source_state_digest, source_digest);
    assert_eq!(receipt.source_quote_id, QUOTE_ID);
    assert_eq!(receipt.settlement_event_id, SETTLEMENT_ID);
    assert_eq!(
        receipt.settlement_digest,
        portal_offer_settlement_digest(&receipt)
    );
    let transfer = receipt.transfer_outcome.expect("transfer outcome");
    assert_eq!(transfer.old_agreement_id, OLD_AGREEMENT_ID);
    assert_eq!(transfer.new_agreement_id, NEW_AGREEMENT_ID);
    assert_eq!(transfer.required_buyout, dollars(750_000));
    assert_eq!(transfer.new_guarantee, dollars(10_000_000));
    assert_eq!(
        state.programs[DESTINATION_ID].portal_offer_authorizations[QUOTE_ID].status,
        PortalOfferAuthorizationStatus::Settled
    );
    assert_eq!(
        state.agreements[OLD_AGREEMENT_ID].status,
        AgreementStatus::Transferred
    );
    assert_eq!(
        state.agreements[NEW_AGREEMENT_ID].status,
        AgreementStatus::Active
    );
    assert_eq!(
        state.programs[DESTINATION_ID]
            .ledger
            .account_balance("asset:portal-guarantee-reserve")
            .expect("reserve released"),
        0
    );
    assert_eq!(
        state.programs[DESTINATION_ID]
            .ledger
            .account_balance("asset:portal-buyout-escrow")
            .expect("escrow released"),
        0
    );
    assert_eq!(
        state.programs[DESTINATION_ID]
            .cash_balance(ResourceSource::Institutional)
            .expect("destination cash after"),
        destination_cash_before - dollars(750_000)
    );
    assert_eq!(
        state.programs[ORIGIN_ID]
            .cash_balance(ResourceSource::Institutional)
            .expect("origin cash after"),
        origin_cash_before + dollars(750_000)
    );
    state.validate().expect("settled transfer");
}

#[test]
fn no_old_agreement_offer_settles_as_an_exact_new_agreement() {
    let mut state = production_state();
    let request = no_old_offer("fresh", dollars(2_000_000), dollars(1_000_000));
    let quote_id = request.source_quote_id.clone();
    let agreement_id = request.destination_agreement.id.clone();
    state
        .apply_action(EconomyAction::AuthorizePortalOffer { request })
        .expect("authorize fresh player");
    let result = state
        .apply_action(EconomyAction::SettlePortalOffer {
            request: PortalOfferSettlementRequest {
                settlement_event_id: "portal-settlement-fresh".to_owned(),
                source_quote_id: quote_id,
                settlement_day: 50,
            },
        })
        .expect("settle fresh player");
    let EconomyActionResult::PortalOfferSettlement(receipt) = result else {
        panic!("expected settlement");
    };
    assert!(receipt.transfer_outcome.is_none());
    assert!(receipt.old_agreement_id.is_none());
    assert_eq!(
        state.agreements[&agreement_id].status,
        AgreementStatus::Active
    );
    state.validate().expect("fresh settlement");
}

#[test]
fn concurrent_open_offers_cannot_oversubscribe_guarantee_budget() {
    let mut state = production_state();
    for suffix in ["one", "two"] {
        state
            .apply_action(EconomyAction::AuthorizePortalOffer {
                request: no_old_offer(suffix, dollars(5_000_000), 0),
            })
            .expect("offer within capacity");
    }
    let error = assert_atomic_failure(
        &mut state,
        EconomyAction::AuthorizePortalOffer {
            request: no_old_offer("three", dollars(5_000_000), 0),
        },
    );
    assert!(matches!(error, EconomyError::Unaffordable { .. }));
    assert_eq!(
        state.programs[DESTINATION_ID]
            .portal_offer_authorizations
            .len(),
        2
    );
}

#[test]
fn forged_expired_reused_and_double_settled_portal_authority_fails_atomically() {
    let mut state = production_state();

    let mut forged = transfer_offer();
    forged.institutional_guarantee += 1;
    assert!(matches!(
        assert_atomic_failure(
            &mut state,
            EconomyAction::AuthorizePortalOffer { request: forged }
        ),
        EconomyError::InvalidModel(_)
    ));

    let mut forged = transfer_offer();
    forged.required_old_program_buyout += 1;
    assert!(matches!(
        assert_atomic_failure(
            &mut state,
            EconomyAction::AuthorizePortalOffer { request: forged }
        ),
        EconomyError::InvalidTransition(_)
    ));

    let mut expired = transfer_offer();
    expired.authorization_day = expired.valid_through_day + 1;
    assert!(matches!(
        assert_atomic_failure(
            &mut state,
            EconomyAction::AuthorizePortalOffer { request: expired }
        ),
        EconomyError::InvalidTransition(_)
    ));

    authorize_transfer(&mut state);
    let duplicate = transfer_offer();
    assert!(matches!(
        assert_atomic_failure(
            &mut state,
            EconomyAction::AuthorizePortalOffer { request: duplicate }
        ),
        EconomyError::DuplicateJournalEvent(_)
    ));
    state
        .apply_action(EconomyAction::SettlePortalOffer {
            request: PortalOfferSettlementRequest {
                settlement_event_id: SETTLEMENT_ID.to_owned(),
                source_quote_id: QUOTE_ID.to_owned(),
                settlement_day: 50,
            },
        })
        .expect("first settlement");
    assert!(matches!(
        assert_atomic_failure(
            &mut state,
            EconomyAction::SettlePortalOffer {
                request: PortalOfferSettlementRequest {
                    settlement_event_id: "portal-settlement-again".to_owned(),
                    source_quote_id: QUOTE_ID.to_owned(),
                    settlement_day: 51,
                }
            }
        ),
        EconomyError::InvalidTransition(_)
    ));
}

#[test]
fn portal_receipt_and_reservation_tampering_fail_validation() {
    let mut state = production_state();
    authorize_transfer(&mut state);

    let mut tampered = state.clone();
    tampered
        .programs
        .get_mut(DESTINATION_ID)
        .expect("destination")
        .portal_offer_authorizations
        .get_mut(QUOTE_ID)
        .expect("authorization")
        .player_id = "forged-player".to_owned();
    assert!(tampered.validate().is_err());

    let mut tampered = state.clone();
    let entry = tampered
        .programs
        .get_mut(DESTINATION_ID)
        .expect("destination")
        .ledger
        .entries
        .iter_mut()
        .find(|entry| entry.event_key == format!("portal-offer-reserve:{QUOTE_ID}"))
        .expect("reserve entry");
    entry.postings[0].amount += 1;
    entry.postings[1].amount += 1;
    assert!(tampered.validate().is_err());

    let mut tampered = state;
    tampered
        .programs
        .get_mut(DESTINATION_ID)
        .expect("destination")
        .portal_offer_authorizations
        .remove(QUOTE_ID);
    assert!(tampered.validate().is_err());
}

#[test]
fn portal_actions_are_standalone_and_empty_legacy_json_keeps_its_digest() {
    let state = production_state();
    let digest = state.authoritative_digest().expect("legacy digest");
    let value = serde_json::to_value(&state).expect("legacy json");
    assert!(
        value["programs"][DESTINATION_ID]
            .get("portal_offer_authorizations")
            .is_none()
    );
    assert!(
        value["programs"][DESTINATION_ID]
            .get("portal_offer_settlements")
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
            actions: vec![EconomyAction::AuthorizePortalOffer {
                request: transfer_offer(),
            }],
        })
        .expect_err("portal authorization cannot use an unpublished intermediate");
    assert!(matches!(error, EconomyError::InvalidTransition(_)));
    assert_eq!(state, before);
}

#[test]
fn rollover_expires_open_offer_and_releases_exact_reservations_without_losing_history() {
    let mut current = production_state();
    authorize_transfer(&mut current);
    let cash_before_authorization = current.programs[DESTINATION_ID]
        .cash_balance(ResourceSource::Institutional)
        .expect("escrowed cash")
        + dollars(750_000);
    let authorization =
        current.programs[DESTINATION_ID].portal_offer_authorizations[QUOTE_ID].clone();

    let next = rollover_production_economy(
        &current,
        &SeasonId::new("ssn_00002027").expect("next season"),
        2027,
    )
    .expect("rollover");

    let expired = &next.programs[DESTINATION_ID].portal_offer_authorizations[QUOTE_ID];
    assert_eq!(
        expired.authorization_digest,
        authorization.authorization_digest
    );
    assert_eq!(expired.status, PortalOfferAuthorizationStatus::Expired);
    assert!(
        next.programs[DESTINATION_ID]
            .portal_offer_settlements
            .is_empty()
    );
    assert_eq!(
        next.programs[DESTINATION_ID]
            .cash_balance(ResourceSource::Institutional)
            .expect("cash restored"),
        cash_before_authorization
    );
    assert_eq!(
        next.programs[DESTINATION_ID]
            .ledger
            .account_balance("asset:portal-guarantee-reserve")
            .expect("reserve released"),
        0
    );
    assert!(
        next.programs[DESTINATION_ID]
            .ledger
            .event_keys
            .contains(&format!("portal-offer-expire:{QUOTE_ID}"))
    );
    next.validate().expect("expired rollover authority");
}

#[test]
fn settled_portal_receipts_and_agreements_survive_rollover_exactly() {
    let mut current = production_state();
    authorize_transfer(&mut current);
    current
        .apply_action(EconomyAction::SettlePortalOffer {
            request: PortalOfferSettlementRequest {
                settlement_event_id: SETTLEMENT_ID.to_owned(),
                source_quote_id: QUOTE_ID.to_owned(),
                settlement_day: 50,
            },
        })
        .expect("settlement");
    let destination_before = current.programs[DESTINATION_ID].clone();
    let new_agreement_before = current.agreements[NEW_AGREEMENT_ID].clone();

    let next = rollover_production_economy(
        &current,
        &SeasonId::new("ssn_00002027").expect("next season"),
        2027,
    )
    .expect("rollover");

    assert_eq!(next.programs[DESTINATION_ID], destination_before);
    assert_eq!(next.agreements[NEW_AGREEMENT_ID], new_agreement_before);
    assert_eq!(
        next.programs[DESTINATION_ID].portal_offer_authorizations[QUOTE_ID].status,
        PortalOfferAuthorizationStatus::Settled
    );
    assert!(
        next.programs[DESTINATION_ID]
            .portal_offer_settlements
            .contains_key(SETTLEMENT_ID)
    );
    next.validate().expect("settled rollover authority");
}
