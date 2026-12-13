use sim_economy::{
    AgreementStatus, BudgetPurpose, BuyoutClause, CoachChangeClause, EconomyAction,
    EconomyActionResult, EconomyError, EconomyRules, EconomyState, EndorsementDrivers,
    PlayerMarketability, ResourceSource, SponsorCategory, as01_endorsement_growth_fixture,
    as02_saturation_fixture, as03_multiyear_buyout_fixture, as04_long_term_downside_fixture,
    as05_coach_change_fixture, canonical_agreement, canonical_endorsement_deal, canonical_program,
    dollars, transfer_acquisition_quote,
};

#[test]
fn as01_endorsement_growth_is_gradual_explainable_and_never_cash() {
    let mut state = as01_endorsement_growth_fixture().expect("fixture");
    let program_id = "mid-tier";
    let initial_potential = state.programs[program_id]
        .endorsement_market
        .current_annual_potential;
    let initial_unused = state.programs[program_id]
        .endorsement_market
        .unused_opportunity();
    let initial_cash = cash_snapshot(&state, program_id);
    let existing_deal =
        state.programs[program_id].endorsement_market.signed_deals["existing-local-deal"].clone();
    let drivers = winning_star_drivers();
    let mut previous = initial_potential;
    let mut final_checkpoint = None;

    for checkpoint_index in 0..12 {
        if checkpoint_index == 5 {
            state
                .apply_action(EconomyAction::SignEndorsementDeal {
                    program_id: program_id.to_owned(),
                    deal: canonical_endorsement_deal(
                        "new-national-deal",
                        "emerging-star",
                        SponsorCategory::NationalSponsorship,
                        dollars(150_000),
                    ),
                })
                .expect("new independent deal");
        }
        let result = state
            .apply_action(EconomyAction::AdvanceEndorsementMarket {
                program_id: program_id.to_owned(),
                drivers: drivers.clone(),
            })
            .expect("market checkpoint");
        let EconomyActionResult::MarketCheckpoint(checkpoint) = result else {
            panic!("expected market checkpoint");
        };
        assert!(checkpoint.resulting_potential > previous);
        assert!(
            checkpoint.resulting_potential - previous <= initial_potential / 20,
            "growth is rate-limited rather than applied as one jump"
        );
        previous = checkpoint.resulting_potential;
        final_checkpoint = Some(checkpoint);
    }

    let market = &state.programs[program_id].endorsement_market;
    let final_checkpoint = final_checkpoint.expect("checkpoint");
    assert!(market.current_annual_potential > initial_potential);
    assert!(money_factor(&final_checkpoint, "exposure") > 0);
    assert!(money_factor(&final_checkpoint, "recent-success") > 0);
    assert!(money_factor(&final_checkpoint, "star-power") > 0);
    assert_eq!(
        market.signed_deals["existing-local-deal"], existing_deal,
        "signed deals remain attached and unchanged"
    );
    assert!(
        market.unused_opportunity() - initial_unused
            < market.current_annual_potential - initial_potential,
        "a newly signed deal occupies some of the growth"
    );
    assert_eq!(cash_snapshot(&state, program_id), initial_cash);
    assert_eq!(
        state.programs[program_id].ledger.entries.len(),
        1,
        "endorsement opportunity and independent deals do not post program cash entries"
    );
}

#[test]
fn as02_saturation_lowers_marginal_similar_star_opportunity() {
    let mut saturated = as02_saturation_fixture(true).expect("saturated fixture");
    let mut unsaturated = as02_saturation_fixture(false).expect("unsaturated fixture");
    let drivers = winning_star_drivers();
    let before = saturated.programs["strong-market"]
        .endorsement_market
        .current_annual_potential;
    let result = saturated
        .apply_action(EconomyAction::AdvanceEndorsementMarket {
            program_id: "strong-market".to_owned(),
            drivers: drivers.clone(),
        })
        .expect("saturated advance");
    unsaturated
        .apply_action(EconomyAction::AdvanceEndorsementMarket {
            program_id: "strong-market".to_owned(),
            drivers,
        })
        .expect("unsaturated advance");
    let EconomyActionResult::MarketCheckpoint(checkpoint) = result else {
        panic!("expected checkpoint");
    };
    assert!(checkpoint.resulting_potential > before);
    assert!(money_factor(&checkpoint, "signed-market-saturation") < 0);

    let marketability = PlayerMarketability {
        performance: 900,
        projected_role: 950,
        popularity: 900,
        media_appeal: 900,
        draft_attention: 850,
        local_connection: 700,
        conversion_confidence: 850,
        categories: vec![SponsorCategory::SocialContent],
    };
    let saturated_estimate = saturated
        .estimate_endorsement_opportunity("strong-market", "new-star", &marketability)
        .expect("saturated estimate");
    let unsaturated_estimate = unsaturated
        .estimate_endorsement_opportunity("strong-market", "new-star", &marketability)
        .expect("unsaturated estimate");

    assert!(saturated_estimate.saturation_basis_points > 0);
    assert_eq!(unsaturated_estimate.saturation_basis_points, 0);
    assert!(
        saturated_estimate.estimated_annual_opportunity
            < unsaturated_estimate.estimated_annual_opportunity
    );
    assert!(
        saturated_estimate
            .explanations
            .iter()
            .any(|item| item.factor == "market-saturation" && item.amount < 0)
    );
    assert_eq!(
        saturated.programs["strong-market"]
            .endorsement_market
            .signed_deals
            .len(),
        3,
        "saturation changes prospective opportunity, not signed guarantees"
    );
}

#[test]
fn as03_three_year_two_million_deal_transfers_with_exact_separate_accounting() {
    let (mut state, request) = as03_multiyear_buyout_fixture().expect("fixture");
    let quote = state.quote_buyout("old-3yr-2m", 1).expect("buyout quote");
    assert_eq!(quote.remaining_guaranteed_value, dollars(4_000_000));
    assert_eq!(quote.effective_buyout, dollars(2_000_000));

    let old_cap_before = state.programs["old-program"].cap_charges.clone();
    let old_cash_before = state.programs["old-program"]
        .cash_balance(ResourceSource::Institutional)
        .expect("old cash");
    let new_cash_before = state.programs["new-program"]
        .cash_balance(ResourceSource::Institutional)
        .expect("new cash");
    let result = state
        .apply_action(EconomyAction::CompleteTransfer { request })
        .expect("transfer");
    let EconomyActionResult::Transfer(outcome) = result else {
        panic!("expected transfer outcome");
    };

    assert_eq!(outcome.remaining_old_guarantee, dollars(4_000_000));
    assert_eq!(outcome.required_buyout, dollars(2_000_000));
    assert_eq!(outcome.old_liability_suspended, dollars(4_000_000));
    assert_eq!(outcome.old_program_cap_restored, 0);
    assert_eq!(outcome.new_guarantee, dollars(2_500_000));
    assert_eq!(
        state.agreements["old-3yr-2m"].status,
        AgreementStatus::Transferred
    );
    assert_eq!(
        state.agreements["new-separate-deal"].status,
        AgreementStatus::Active
    );
    assert_eq!(
        state.programs["old-program"]
            .liability_balance(ResourceSource::Institutional)
            .expect("old liability"),
        0
    );
    assert_eq!(
        state.programs["new-program"]
            .liability_balance(ResourceSource::Institutional)
            .expect("new liability"),
        dollars(2_500_000)
    );
    assert_eq!(
        state.programs["old-program"]
            .cash_balance(ResourceSource::Institutional)
            .expect("old cash"),
        old_cash_before + dollars(2_000_000)
    );
    assert_eq!(
        state.programs["new-program"]
            .cash_balance(ResourceSource::Institutional)
            .expect("new cash"),
        new_cash_before - dollars(2_000_000)
    );
    assert_eq!(
        state.programs["old-program"].cap_charges, old_cap_before,
        "cash receipt does not remove the old program's locked cap charges"
    );
    for program in state.programs.values() {
        program.ledger.validate().expect("balanced program ledger");
    }
    state.validate().expect("state reconciles");
}

#[test]
fn as04_cut_developmental_player_keeps_guaranteed_liability_and_flexibility_charge() {
    let mut state = as04_long_term_downside_fixture().expect("fixture");
    let liability_before = state.programs["development-program"]
        .liability_balance(ResourceSource::Institutional)
        .expect("liability");
    let cap_before = state.programs["development-program"].cap_charges.clone();
    let cash_before = cash_snapshot(&state, "development-program");
    let result = state
        .apply_action(EconomyAction::CutPlayer {
            agreement_id: "developmental-4yr".to_owned(),
        })
        .expect("cut");
    let EconomyActionResult::ContractExit(outcome) = result else {
        panic!("expected contract exit");
    };

    assert_eq!(outcome.player_owed_buyout, 0);
    assert_eq!(outcome.remaining_program_liability, dollars(4_000_000));
    assert_eq!(outcome.flexibility_restored, 0);
    assert_eq!(
        state.agreements["developmental-4yr"].status,
        AgreementStatus::Released
    );
    assert_eq!(
        state.programs["development-program"]
            .liability_balance(ResourceSource::Institutional)
            .expect("liability"),
        liability_before
    );
    assert_eq!(
        state.programs["development-program"].cap_charges,
        cap_before
    );
    assert_eq!(cash_snapshot(&state, "development-program"), cash_before);
}

#[test]
fn as05_named_coach_departure_eliminates_buyout_and_records_causal_risk() {
    let (mut state, request) = as05_coach_change_fixture().expect("fixture");
    let before = state
        .quote_buyout("named-coach-deal", 0)
        .expect("initial quote");
    assert_eq!(before.effective_buyout, dollars(1_500_000));
    let departure = state
        .apply_action(EconomyAction::RecordCoachDeparture {
            program_id: "coach-old".to_owned(),
            coach_id: "coach-smith".to_owned(),
        })
        .expect("coach departure");
    let EconomyActionResult::CoachDeparture { signals } = departure else {
        panic!("expected coach signals");
    };
    assert_eq!(signals.len(), 1);
    assert_eq!(signals[0].factor, "named-coach-departure");
    assert!(signals[0].contribution > 0);
    let after = state
        .quote_buyout("named-coach-deal", 0)
        .expect("adjusted quote");
    assert_eq!(after.base_buyout, dollars(1_500_000));
    assert_eq!(after.effective_buyout, 0);
    assert!(
        state.agreements["named-coach-deal"]
            .history
            .iter()
            .any(|entry| entry.event == "coach-change-clause-activated")
    );

    let new_cash_before = state.programs["coach-new"]
        .cash_balance(ResourceSource::Institutional)
        .expect("cash");
    let result = state
        .apply_action(EconomyAction::CompleteTransfer { request })
        .expect("no-buyout transfer");
    let EconomyActionResult::Transfer(outcome) = result else {
        panic!("expected transfer");
    };
    assert_eq!(outcome.required_buyout, 0);
    assert_eq!(
        state.programs["coach-new"]
            .cash_balance(ResourceSource::Institutional)
            .expect("cash"),
        new_cash_before,
        "no-buyout clause creates no acquisition cash payment"
    );
}

#[test]
fn as10_transfer_cost_presentation_separates_guaranteed_and_expected_value() {
    let quote = transfer_acquisition_quote(
        dollars(750_000),
        dollars(800_000),
        dollars(600_000),
        dollars(200_000),
    )
    .expect("quote");
    assert_eq!(quote.required_buyout, dollars(750_000));
    assert_eq!(
        quote.institutional_guarantee + quote.collective_guarantee,
        dollars(1_400_000)
    );
    assert_eq!(quote.estimated_endorsement_opportunity, dollars(200_000));
    assert_eq!(quote.guaranteed_acquisition_commitment, dollars(2_150_000));
    assert_eq!(quote.expected_total_player_value, dollars(2_350_000));
    assert!(
        quote
            .explanations
            .iter()
            .any(|item| item.factor == "endorsement-opportunity"
                && item.explanation.contains("never cash cost"))
    );
}

#[test]
fn duplicate_payment_and_unaffordable_signing_are_transactional() {
    let (mut paid_state, _) = as03_multiyear_buyout_fixture().expect("fixture");
    let before_duplicate = paid_state.authoritative_digest().expect("digest");
    assert!(matches!(
        paid_state
            .apply_action(EconomyAction::PayAgreementYear {
                agreement_id: "old-3yr-2m".to_owned(),
                year_index: 0,
            })
            .expect_err("duplicate payment must fail"),
        EconomyError::DuplicateJournalEvent(_)
    ));
    assert_eq!(
        paid_state.authoritative_digest().expect("digest"),
        before_duplicate
    );

    let mut state = as04_long_term_downside_fixture().expect("fixture");
    let before_unaffordable = state.authoritative_digest().expect("digest");
    let unaffordable = canonical_agreement(
        "unaffordable",
        "another-player",
        "development-program",
        2026,
        vec![dollars(11_000_000)],
        vec![0],
        BuyoutClause::None,
        CoachChangeClause::None,
    );
    assert!(matches!(
        state
            .apply_action(EconomyAction::SignAgreement {
                agreement: unaffordable,
                purpose: BudgetPurpose::Acquisition,
            })
            .expect_err("reserve-aware affordability must fail"),
        EconomyError::Unaffordable { .. }
    ));
    assert_eq!(
        state.authoritative_digest().expect("digest"),
        before_unaffordable
    );
}

#[test]
fn representative_buyout_rates_reconcile_and_never_exceed_remaining_value() {
    for basis_points in [0, 2_500, 5_000, 7_500, 10_000] {
        let mut state = EconomyState::new(
            format!("property-{basis_points}"),
            u64::from(basis_points),
            2026,
            EconomyRules::default(),
        );
        state
            .apply_action(EconomyAction::AddProgram {
                program: canonical_program("property-program", 2026, dollars(1_000_000))
                    .expect("program"),
            })
            .expect("add program");
        state
            .apply_action(EconomyAction::SignAgreement {
                agreement: canonical_agreement(
                    "property-agreement",
                    "property-player",
                    "property-program",
                    2026,
                    vec![dollars(2_000_000); 3],
                    vec![0; 3],
                    BuyoutClause::RemainingPercent { basis_points },
                    CoachChangeClause::None,
                ),
                purpose: BudgetPurpose::Acquisition,
            })
            .expect("sign");
        let quote = state.quote_buyout("property-agreement", 1).expect("quote");
        assert_eq!(quote.remaining_guaranteed_value, dollars(4_000_000));
        assert_eq!(
            quote.effective_buyout,
            dollars(4_000_000) * i64::from(basis_points) / 10_000
        );
        assert!(quote.effective_buyout <= quote.remaining_guaranteed_value);
        state.validate().expect("reconciled state");
    }
}

#[test]
fn same_seed_state_and_actions_have_identical_authoritative_digest() {
    let mut left = as01_endorsement_growth_fixture().expect("left fixture");
    let mut right = as01_endorsement_growth_fixture().expect("right fixture");
    let action = EconomyAction::AdvanceEndorsementMarket {
        program_id: "mid-tier".to_owned(),
        drivers: winning_star_drivers(),
    };
    left.apply_action(action.clone()).expect("left action");
    right.apply_action(action).expect("right action");
    assert_eq!(
        left.authoritative_digest().expect("left digest"),
        right.authoritative_digest().expect("right digest")
    );
}

#[test]
fn season_advance_is_sequential_budgeted_and_transactional() {
    let mut state = as01_endorsement_growth_fixture().expect("fixture");
    state
        .apply_action(EconomyAction::AdvanceSeason { season: 2027 })
        .expect("next budgeted season");
    assert_eq!(state.current_season, 2027);

    let before_invalid = state.authoritative_digest().expect("digest");
    assert!(matches!(
        state
            .apply_action(EconomyAction::AdvanceSeason { season: 2029 })
            .expect_err("skipped season must fail"),
        EconomyError::InvalidTransition(_)
    ));
    assert_eq!(
        state.authoritative_digest().expect("digest"),
        before_invalid
    );

    assert!(matches!(
        state
            .apply_action(EconomyAction::AdvanceSeason { season: 2027 })
            .expect_err("repeated season must fail"),
        EconomyError::InvalidTransition(_)
    ));
    assert_eq!(
        state.authoritative_digest().expect("digest"),
        before_invalid
    );

    let mut overflow = EconomyState::new("season-overflow", 7, u16::MAX, EconomyRules::default());
    let before_overflow = overflow.authoritative_digest().expect("digest");
    assert_eq!(
        overflow
            .apply_action(EconomyAction::AdvanceSeason { season: 0 })
            .expect_err("overflowing season must fail"),
        EconomyError::MoneyOverflow
    );
    assert_eq!(
        overflow.authoritative_digest().expect("digest"),
        before_overflow
    );
}

#[test]
fn every_representative_journal_entry_is_balanced() {
    let (mut state, request) = as03_multiyear_buyout_fixture().expect("fixture");
    state
        .apply_action(EconomyAction::CompleteTransfer { request })
        .expect("transfer");
    for program in state.programs.values() {
        program.ledger.validate().expect("ledger reconciliation");
        for entry in &program.ledger.entries {
            let debits = entry
                .postings
                .iter()
                .filter(|posting| posting.side == sim_economy::PostingSide::Debit)
                .map(|posting| posting.amount)
                .sum::<i64>();
            let credits = entry
                .postings
                .iter()
                .filter(|posting| posting.side == sim_economy::PostingSide::Credit)
                .map(|posting| posting.amount)
                .sum::<i64>();
            assert_eq!(debits, credits, "entry {} must balance", entry.id);
        }
    }
}

fn winning_star_drivers() -> EndorsementDrivers {
    EndorsementDrivers {
        fan_engagement: 650,
        exposure: 850,
        recent_success: 900,
        marketing_quality: 650,
        reputation: 650,
        star_power: 950,
    }
}

fn cash_snapshot(state: &EconomyState, program_id: &str) -> [i64; 3] {
    [
        state.programs[program_id]
            .cash_balance(ResourceSource::Operating)
            .expect("operating cash"),
        state.programs[program_id]
            .cash_balance(ResourceSource::Institutional)
            .expect("institutional cash"),
        state.programs[program_id]
            .cash_balance(ResourceSource::Collective)
            .expect("collective cash"),
    ]
}

fn money_factor(checkpoint: &sim_economy::EndorsementMarketCheckpoint, factor: &str) -> i64 {
    checkpoint
        .contributions
        .iter()
        .find(|item| item.factor == factor)
        .unwrap_or_else(|| panic!("missing factor {factor}"))
        .amount
}
