use sim_economy::{
    BudgetPurpose, BuyoutClause, CoachChangeClause, EconomyAction, EconomyProductionContext,
    EconomyRules, EconomyState, canonical_agreement, canonical_program, dollars,
    rollover_production_economy,
};
use sim_models::{ProgramId, SeasonId};

fn production_state() -> EconomyState {
    let mut state = EconomyState::new(
        "production-rollover-test-v1",
        77,
        2026,
        EconomyRules::default(),
    );
    state
        .apply_action(EconomyAction::AddProgram {
            program: canonical_program("prg_rollover", 2026, dollars(1_200_000)).expect("program"),
        })
        .expect("add program");
    state
        .apply_action(EconomyAction::SignAgreement {
            agreement: canonical_agreement(
                "agr_rollover",
                "ply_rollover",
                "prg_rollover",
                2026,
                vec![dollars(600_000), dollars(700_000)],
                vec![dollars(400_000), dollars(450_000)],
                BuyoutClause::Fixed {
                    amount: dollars(300_000),
                },
                CoachChangeClause::None,
            ),
            purpose: BudgetPurpose::Retention,
        })
        .expect("sign agreement");
    state.production_context = Some(EconomyProductionContext {
        season_id: SeasonId::new("ssn_00002026").expect("season id"),
        season_year: 2026,
        user_program_id: ProgramId::new("prg_rollover").expect("program id"),
    });
    state.revision = 9;
    state.validate().expect("production state");
    state
}

#[test]
fn production_rollover_preserves_financial_authority_and_advances_context_once() {
    let current = production_state();
    let next_season_id = SeasonId::new("ssn_00002027").expect("next season");
    let next =
        rollover_production_economy(&current, &next_season_id, 2027).expect("rollover economy");

    assert_eq!(next.current_season, 2027);
    assert_eq!(next.revision, current.revision + 1);
    assert_eq!(
        next.production_context,
        Some(EconomyProductionContext {
            season_id: next_season_id,
            season_year: 2027,
            user_program_id: ProgramId::new("prg_rollover").expect("program id"),
        })
    );
    assert_eq!(next.seed, current.seed);
    assert_eq!(next.rules, current.rules);
    assert_eq!(next.programs, current.programs);
    assert_eq!(next.agreements, current.agreements);
    assert_eq!(
        next.programs["prg_rollover"]
            .ledger
            .account_balance("cash:institutional")
            .expect("institutional cash"),
        current.programs["prg_rollover"]
            .ledger
            .account_balance("cash:institutional")
            .expect("institutional cash")
    );
    next.validate().expect("rolled authority validates");
}

#[test]
fn legacy_funding_starts_with_the_next_recruiting_cycle_and_never_compounds() {
    use sim_economy::ResourceSource;
    let team = "prg_rollover";
    let mut legacy = production_state();
    legacy.simulation_version = "production-economy-v1".into();
    let original = legacy.authoritative_digest().unwrap();
    let year = SeasonId::new("ssn_00002027").unwrap();
    let rolled = rollover_production_economy(&legacy, &year, 2027).unwrap();
    assert_eq!(legacy.authoritative_digest().unwrap(), original);
    assert_eq!(
        rolled,
        rollover_production_economy(&legacy, &year, 2027).unwrap()
    );
    assert_eq!(rolled.agreements, legacy.agreements);
    let before = &legacy.programs[team];
    let after = &rolled.programs[team];
    assert_eq!(after.cap_charges, before.cap_charges);
    assert_eq!(after.budgets[&2026], before.budgets[&2026]);
    assert_eq!(after.budgets[&2027], before.budgets[&2027]);
    // $12M + 37.5% for each of 2028 and 2029, with $500k still set aside.
    assert_eq!(
        rolled.recruiting_budget(team).unwrap(),
        (dollars(16_000_000), 0)
    );
    assert_eq!(after.ledger.entries.len(), before.ledger.entries.len() + 1);
    assert_eq!(
        after.cash_balance(ResourceSource::Collective).unwrap(),
        before.cash_balance(ResourceSource::Collective).unwrap() + dollars(9_000_000)
    );
    let reopened: EconomyState =
        serde_json::from_slice(&serde_json::to_vec(&rolled).unwrap()).unwrap();
    assert_eq!(
        reopened.authoritative_digest().unwrap(),
        rolled.authoritative_digest().unwrap()
    );
    let next =
        rollover_production_economy(&reopened, &SeasonId::new("ssn_00002028").unwrap(), 2028)
            .unwrap();
    assert_eq!(&next.programs[team], after);
    let extended =
        rollover_production_economy(&next, &SeasonId::new("ssn_00002029").unwrap(), 2029).unwrap();
    assert_eq!(
        extended.recruiting_budget(team).unwrap(),
        (dollars(16_000_000), 0)
    );
    assert_eq!(
        extended.programs[team]
            .cash_balance(ResourceSource::Collective)
            .unwrap(),
        after.cash_balance(ResourceSource::Collective).unwrap() + dollars(16_500_000)
    );
}

#[test]
fn production_rollover_fails_closed_on_wrong_year_context_or_missing_budget() {
    let current = production_state();
    let next_season_id = SeasonId::new("ssn_00002027").expect("next season");

    assert!(rollover_production_economy(&current, &next_season_id, 2028).is_err());
    assert!(
        rollover_production_economy(
            &current,
            &SeasonId::new("ssn_00002026").expect("same season"),
            2027
        )
        .is_err()
    );

    let mut missing_budget = current;
    missing_budget
        .programs
        .get_mut("prg_rollover")
        .expect("program")
        .budgets
        .remove(&2027);
    assert!(rollover_production_economy(&missing_budget, &next_season_id, 2027).is_err());
}

#[test]
fn rollover_keeps_the_incoming_class_funded_beyond_the_original_schedule() {
    let mut state = production_state();
    let team = "prg_rollover";
    let ledger = state.programs[team].ledger.clone();
    let budgets = &mut state.programs.get_mut(team).unwrap().budgets;
    let mut last = budgets[&2029].clone();
    last.collective_allocation = dollars(9_000_000);
    budgets.insert(2029, last.clone());
    for year in 2027..=2039 {
        let id = SeasonId::new(format!("ssn_{year:08}")).unwrap();
        state = rollover_production_economy(&state, &id, year).unwrap();
        let (available, reserved) = state.recruiting_budget(team).unwrap();
        assert_eq!(reserved, 0);
        if year >= 2028 {
            last.season = year + 1;
            assert_eq!(state.programs[team].budgets[&(year + 1)], last);
            assert_eq!(
                available,
                last.collective_allocation - last.retention_reserve
            );
        }
        assert_eq!(state.programs[team].ledger, ledger);
    }
}

#[test]
fn rollover_can_resume_a_legacy_save_on_its_last_budgeted_season() {
    let mut state = production_state();
    let team = "prg_rollover";
    let year = SeasonId::new("ssn_00002027").unwrap();
    state = rollover_production_economy(&state, &year, 2027).unwrap();
    state
        .programs
        .get_mut(team)
        .unwrap()
        .budgets
        .retain(|year, _| *year <= 2027);
    let next = rollover_production_economy(&state, &SeasonId::new("ssn_00002028").unwrap(), 2028)
        .expect("resume legacy save");
    assert!(next.recruiting_budget(team).unwrap().0 > 0);
    assert_eq!(next.programs[team].ledger, state.programs[team].ledger);
}

#[test]
fn production_rollover_does_not_post_or_settle_money_implicitly() {
    let current = production_state();
    let next = rollover_production_economy(
        &current,
        &SeasonId::new("ssn_00002027").expect("next season"),
        2027,
    )
    .expect("rollover economy");

    let agreement = &next.agreements["agr_rollover"];
    assert!(agreement.paid_year_indices.is_empty());
    assert_eq!(
        next.programs["prg_rollover"]
            .ledger
            .account_balance("cash:collective")
            .expect("collective cash"),
        current.programs["prg_rollover"]
            .ledger
            .account_balance("cash:collective")
            .expect("collective cash")
    );
}

#[test]
fn recruiting_reserves_future_funds_without_a_liability_until_signed_or_withdrawn() {
    use sim_economy::{AgreementStatus, EconomyPlan, ResourceSource};
    let mut state = production_state();
    let team = "prg_rollover";
    let available = state.recruiting_budget(team).expect("incoming budget").0;
    let original_program = state.programs[team].clone();
    let agreement = canonical_agreement(
        "agr_prospect",
        "ply_prospect",
        team,
        2027,
        vec![dollars(100_000), dollars(150_000)],
        vec![available, dollars(80_000)],
        BuyoutClause::None,
        CoachChangeClause::None,
    );
    let reserve = EconomyAction::ReserveRecruitingOffer {
        agreement: agreement.clone(),
    };
    state.apply_action(reserve.clone()).expect("hold funds");
    assert_eq!(state.recruiting_budget(team).unwrap(), (0, available));
    assert_eq!(state.programs[team], original_program);
    assert_eq!(
        state.agreements[&agreement.id].status,
        AgreementStatus::Offered
    );
    assert_eq!(
        state
            .affordability(
                team,
                2028,
                ResourceSource::Collective,
                BudgetPurpose::Acquisition,
                0
            )
            .unwrap()
            .charged,
        dollars(80_000)
    );
    let mut extra = agreement.clone();
    extra.id = "agr_extra".into();
    extra.player_id = "ply_extra".into();
    extra.terms.collective_annual[0] = 1;
    let previous = state.clone();
    assert!(
        state
            .apply_action(EconomyAction::ReserveRecruitingOffer { agreement: extra })
            .is_err()
    );
    assert_eq!(state, previous);
    let rolled =
        rollover_production_economy(&state, &SeasonId::new("ssn_00002027").unwrap(), 2027).unwrap();
    assert!(!rolled.agreements.contains_key(&agreement.id));
    let withdraw = EconomyAction::WithdrawRecruitingOffer {
        program_id: team.to_owned(),
        player_id: agreement.player_id.clone(),
    };
    state.apply_action(withdraw.clone()).expect("release funds");
    assert_eq!(state.recruiting_budget(team).unwrap(), (available, 0));
    assert!(!state.agreements.contains_key(&agreement.id));
    assert_eq!(state.programs[team], original_program);
    state.apply_action(reserve).expect("re-offer");
    state
        .apply_plan(&EconomyPlan {
            schema_version: sim_economy::ECONOMY_SCHEMA_VERSION,
            actions: vec![
                withdraw.clone(),
                EconomyAction::SignAgreement {
                    agreement: agreement.clone(),
                    purpose: BudgetPurpose::Acquisition,
                },
            ],
        })
        .expect("sign original terms once");
    assert_eq!(
        state.agreements[&agreement.id].status,
        AgreementStatus::Active
    );
    assert_eq!(state.recruiting_budget(team).unwrap(), (0, 0));
    assert_eq!(
        state.programs[team].ledger.entries.len(),
        original_program.ledger.entries.len() + 1
    );
    assert!(state.apply_action(withdraw).is_err());
}
