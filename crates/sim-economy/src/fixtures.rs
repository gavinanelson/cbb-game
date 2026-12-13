//! Canonical headless fixtures for economy acceptance scenarios.

use std::collections::BTreeSet;

use crate::ECONOMY_SCHEMA_VERSION;
use crate::engine::{EconomyAction, EconomyError};
use crate::models::{
    AgreementStatus, AgreementTerms, BudgetPurpose, BuyoutClause, CoachChangeClause,
    DealPortability, EconomyRules, EconomyState, EndorsementDeal, EndorsementDrivers,
    PlayerCompensationAgreement, ProgramFinance, ResourceSource, Season, SeasonBudget,
    SponsorCategory, TransferRequest,
};

pub const fn dollars(amount: i64) -> i64 {
    amount * 100
}

pub fn canonical_program(
    program_id: &str,
    opening_season: Season,
    endorsement_potential: i64,
) -> Result<ProgramFinance, EconomyError> {
    ProgramFinance::new(
        program_id,
        opening_season,
        dollars(5_000_000),
        dollars(20_000_000),
        dollars(20_000_000),
        (opening_season..opening_season.saturating_add(4))
            .map(|season| SeasonBudget {
                season,
                institutional_allocation: dollars(12_000_000),
                collective_allocation: dollars(12_000_000),
                recruiting_reserve: dollars(500_000),
                retention_reserve: dollars(500_000),
            })
            .collect(),
        endorsement_potential,
        EndorsementDrivers::default(),
    )
}

#[allow(clippy::too_many_arguments)]
pub fn canonical_agreement(
    agreement_id: &str,
    player_id: &str,
    program_id: &str,
    start_season: Season,
    institutional_annual: Vec<i64>,
    collective_annual: Vec<i64>,
    buyout: BuyoutClause,
    coach_change_clause: CoachChangeClause,
) -> PlayerCompensationAgreement {
    PlayerCompensationAgreement {
        schema_version: ECONOMY_SCHEMA_VERSION,
        id: agreement_id.to_owned(),
        player_id: player_id.to_owned(),
        program_id: program_id.to_owned(),
        start_season,
        terms: AgreementTerms {
            institutional_annual,
            collective_annual,
        },
        guaranteed: true,
        buyout,
        coach_change_clause,
        status: AgreementStatus::Offered,
        paid_year_indices: BTreeSet::new(),
        liability_suspended_on_transfer: 0,
        history: Vec::new(),
    }
}

pub fn canonical_endorsement_deal(
    deal_id: &str,
    player_id: &str,
    category: SponsorCategory,
    annual_value: i64,
) -> EndorsementDeal {
    EndorsementDeal {
        schema_version: ECONOMY_SCHEMA_VERSION,
        id: deal_id.to_owned(),
        player_id: player_id.to_owned(),
        category,
        annual_value,
        term_years: 1,
        portability: DealPortability::ProgramMarketDependent,
        signed: true,
    }
}

pub fn as01_endorsement_growth_fixture() -> Result<EconomyState, EconomyError> {
    let mut state = EconomyState::new("as01-v1", 1, 2026, EconomyRules::default());
    apply(
        &mut state,
        EconomyAction::AddProgram {
            program: canonical_program("mid-tier", 2026, dollars(1_200_000))?,
        },
    )?;
    apply(
        &mut state,
        EconomyAction::SignEndorsementDeal {
            program_id: "mid-tier".to_owned(),
            deal: canonical_endorsement_deal(
                "existing-local-deal",
                "existing-star",
                SponsorCategory::LocalAdvertising,
                dollars(200_000),
            ),
        },
    )?;
    Ok(state)
}

pub fn as02_saturation_fixture(saturated: bool) -> Result<EconomyState, EconomyError> {
    let mut state = EconomyState::new("as02-v1", 2, 2026, EconomyRules::default());
    apply(
        &mut state,
        EconomyAction::AddProgram {
            program: canonical_program("strong-market", 2026, dollars(3_000_000))?,
        },
    )?;
    if saturated {
        for index in 0..3 {
            apply(
                &mut state,
                EconomyAction::SignEndorsementDeal {
                    program_id: "strong-market".to_owned(),
                    deal: canonical_endorsement_deal(
                        &format!("similar-star-{index}"),
                        &format!("player-{index}"),
                        SponsorCategory::SocialContent,
                        dollars(700_000),
                    ),
                },
            )?;
        }
    }
    Ok(state)
}

pub fn as03_multiyear_buyout_fixture() -> Result<(EconomyState, TransferRequest), EconomyError> {
    let mut state = EconomyState::new("as03-v1", 3, 2027, EconomyRules::default());
    for program_id in ["old-program", "new-program"] {
        apply(
            &mut state,
            EconomyAction::AddProgram {
                program: canonical_program(program_id, 2026, dollars(2_000_000))?,
            },
        )?;
    }
    let old_agreement = canonical_agreement(
        "old-3yr-2m",
        "transfer-player",
        "old-program",
        2026,
        vec![dollars(2_000_000); 3],
        vec![0; 3],
        BuyoutClause::RemainingPercent {
            basis_points: 5_000,
        },
        CoachChangeClause::None,
    );
    apply(
        &mut state,
        EconomyAction::SignAgreement {
            agreement: old_agreement,
            purpose: BudgetPurpose::Acquisition,
        },
    )?;
    apply(
        &mut state,
        EconomyAction::PayAgreementYear {
            agreement_id: "old-3yr-2m".to_owned(),
            year_index: 0,
        },
    )?;
    let request = TransferRequest {
        old_agreement_id: "old-3yr-2m".to_owned(),
        completed_years: 1,
        new_agreement: canonical_agreement(
            "new-separate-deal",
            "transfer-player",
            "new-program",
            2027,
            vec![dollars(2_500_000)],
            vec![0],
            BuyoutClause::RemainingPercent {
                basis_points: 5_000,
            },
            CoachChangeClause::None,
        ),
        payer_source: ResourceSource::Institutional,
        recipient_source: ResourceSource::Institutional,
    };
    Ok((state, request))
}

pub fn as04_long_term_downside_fixture() -> Result<EconomyState, EconomyError> {
    let mut state = EconomyState::new("as04-v1", 4, 2026, EconomyRules::default());
    apply(
        &mut state,
        EconomyAction::AddProgram {
            program: canonical_program("development-program", 2026, dollars(1_000_000))?,
        },
    )?;
    apply(
        &mut state,
        EconomyAction::SignAgreement {
            agreement: canonical_agreement(
                "developmental-4yr",
                "developmental-player",
                "development-program",
                2026,
                vec![dollars(1_000_000); 4],
                vec![0; 4],
                BuyoutClause::RemainingPercent {
                    basis_points: 5_000,
                },
                CoachChangeClause::None,
            ),
            purpose: BudgetPurpose::Acquisition,
        },
    )?;
    Ok(state)
}

pub fn as05_coach_change_fixture() -> Result<(EconomyState, TransferRequest), EconomyError> {
    let mut state = EconomyState::new("as05-v1", 5, 2026, EconomyRules::default());
    for program_id in ["coach-old", "coach-new"] {
        apply(
            &mut state,
            EconomyAction::AddProgram {
                program: canonical_program(program_id, 2026, dollars(1_500_000))?,
            },
        )?;
    }
    apply(
        &mut state,
        EconomyAction::SignAgreement {
            agreement: canonical_agreement(
                "named-coach-deal",
                "coach-linked-player",
                "coach-old",
                2026,
                vec![dollars(1_000_000); 3],
                vec![0; 3],
                BuyoutClause::RemainingPercent {
                    basis_points: 5_000,
                },
                CoachChangeClause::EliminateIfNamedCoachLeaves {
                    coach_id: "coach-smith".to_owned(),
                },
            ),
            purpose: BudgetPurpose::Acquisition,
        },
    )?;
    let request = TransferRequest {
        old_agreement_id: "named-coach-deal".to_owned(),
        completed_years: 0,
        new_agreement: canonical_agreement(
            "post-coach-change-deal",
            "coach-linked-player",
            "coach-new",
            2026,
            vec![dollars(1_200_000)],
            vec![0],
            BuyoutClause::None,
            CoachChangeClause::None,
        ),
        payer_source: ResourceSource::Institutional,
        recipient_source: ResourceSource::Institutional,
    };
    Ok((state, request))
}

fn apply(state: &mut EconomyState, action: EconomyAction) -> Result<(), EconomyError> {
    state.apply_action(action).map(|_| ())
}
