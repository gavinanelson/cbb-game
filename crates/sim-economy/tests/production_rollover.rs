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
