//! Canonical deterministic fixtures for recruiting acceptance scenarios.

use crate::RECRUITING_SCHEMA_VERSION;
use crate::engine::{RecruitingAction, RecruitingError};
use crate::models::{
    BoardPriority, BuyoutTerm, CommitmentLevel, CompensationOfferTerms, CompositeRanking,
    ExpectedRole, InterestDimension, InterestVector, PriorityVector, PromiseImportance,
    PromiseKind, PromiseStatus, Prospect, RecruitingOffer, RecruitingPool, RecruitingPromise,
    RecruitingState, TalentProfile,
};

#[derive(Debug, Clone)]
pub struct CanonicalRecruitingFixture {
    pub state: RecruitingState,
    pub prospect_id: String,
    pub incumbent_program_id: String,
    pub challenger_program_id: String,
}

pub fn canonical_prospect(
    id: &str,
    pool: RecruitingPool,
    position: &str,
    public_grade: u16,
    priorities: PriorityVector,
    stability: u16,
) -> Prospect {
    Prospect {
        schema_version: RECRUITING_SCHEMA_VERSION,
        id: id.to_owned(),
        canonical_player_id: None,
        identity: None,
        pool,
        position: position.to_owned(),
        origin_region: "mid-atlantic".to_owned(),
        truth: TalentProfile {
            current_ability: public_grade.saturating_sub(40),
            potential: public_grade.saturating_add(70).min(1_000),
            physical_profile: public_grade.saturating_add(20).min(1_000),
            production: public_grade.saturating_sub(10),
            competition: public_grade.saturating_sub(80),
            immediate_readiness: public_grade.saturating_sub(30),
        },
        public_composite: CompositeRanking::new(40, 8, 5, 4, public_grade),
        priorities,
        stability,
    }
}

pub fn uniform_fit(value: i32) -> InterestVector {
    InterestVector {
        compensation: value,
        playing_time: value,
        starting_opportunity: value,
        offensive_role: value,
        winning: value,
        coach_relationship: value,
        development: value,
        prestige: value,
        system_fit: value,
        location: value,
        exposure: value,
        stability: value,
        academics: value,
        teammates: value,
    }
}

pub fn canonical_offer(
    program_id: &str,
    guaranteed_annual: u64,
    expected_role: ExpectedRole,
    promises: Vec<RecruitingPromise>,
) -> RecruitingOffer {
    RecruitingOffer {
        schema_version: RECRUITING_SCHEMA_VERSION,
        program_id: program_id.to_owned(),
        roster_place: true,
        funded_roster: true,
        expected_role,
        court_role: None,
        playing_time_low: 22,
        playing_time_high: 32,
        compensation: CompensationOfferTerms {
            institutional_guarantee_annual: guaranteed_annual / 2,
            collective_guarantee_annual: guaranteed_annual - guaranteed_annual / 2,
            estimated_independent_endorsement: 0,
            term_years: 2,
            buyout: BuyoutTerm::None,
            coach_change_protection: true,
        },
        promises,
    }
}

pub fn central_starting_promise(id: &str, position: &str) -> RecruitingPromise {
    RecruitingPromise {
        id: id.to_owned(),
        importance: PromiseImportance::Central,
        kind: PromiseKind::StartingRole {
            position: position.to_owned(),
        },
        status: PromiseStatus::Active,
    }
}

pub fn as06_compensation_led_soft_fixture() -> Result<CanonicalRecruitingFixture, RecruitingError> {
    let mut priorities = low_priorities();
    priorities.compensation = 100;
    priorities.playing_time = 20;
    let mut state = base_two_program_state(
        6,
        canonical_prospect(
            "as06-guard",
            RecruitingPool::TransferPortal,
            "G",
            760,
            priorities,
            25,
        ),
        uniform_fit(400),
        uniform_fit(450),
    )?;
    apply(
        &mut state,
        RecruitingAction::AllocateAttention {
            program_id: "incumbent".to_owned(),
            prospect_id: "as06-guard".to_owned(),
            points: 5,
        },
    )?;
    apply(
        &mut state,
        RecruitingAction::SubmitOffer {
            prospect_id: "as06-guard".to_owned(),
            offer: canonical_offer("incumbent", 150_000, ExpectedRole::Rotation, vec![]),
        },
    )?;
    apply(
        &mut state,
        RecruitingAction::Commit {
            prospect_id: "as06-guard".to_owned(),
            program_id: "incumbent".to_owned(),
            level: CommitmentLevel::Soft,
        },
    )?;
    apply(
        &mut state,
        RecruitingAction::AllocateAttention {
            program_id: "challenger".to_owned(),
            prospect_id: "as06-guard".to_owned(),
            points: 20,
        },
    )?;
    apply(&mut state, RecruitingAction::AdvanceWeek)?;
    apply(
        &mut state,
        RecruitingAction::AllocateAttention {
            program_id: "challenger".to_owned(),
            prospect_id: "as06-guard".to_owned(),
            points: 20,
        },
    )?;
    apply(
        &mut state,
        RecruitingAction::CompleteVisit {
            program_id: "challenger".to_owned(),
            prospect_id: "as06-guard".to_owned(),
            visit_id: "as06-visit".to_owned(),
            themes: vec![
                InterestDimension::Compensation,
                InterestDimension::CoachRelationship,
                InterestDimension::Exposure,
            ],
            presentation_quality: 95,
            coach_involvement: 95,
        },
    )?;
    apply(
        &mut state,
        RecruitingAction::SubmitOffer {
            prospect_id: "as06-guard".to_owned(),
            offer: canonical_offer("challenger", 900_000, ExpectedRole::Starter, vec![]),
        },
    )?;
    Ok(CanonicalRecruitingFixture {
        state,
        prospect_id: "as06-guard".to_owned(),
        incumbent_program_id: "incumbent".to_owned(),
        challenger_program_id: "challenger".to_owned(),
    })
}

pub fn as07_relationship_led_firm_fixture() -> Result<CanonicalRecruitingFixture, RecruitingError> {
    let priorities = PriorityVector {
        compensation: 15,
        coach_relationship: 100,
        location: 100,
        starting_opportunity: 90,
        offensive_role: 80,
        system_fit: 90,
        ..PriorityVector::default()
    };
    let mut incumbent_fit = uniform_fit(600);
    incumbent_fit.coach_relationship = 950;
    incumbent_fit.location = 950;
    incumbent_fit.starting_opportunity = 900;
    incumbent_fit.offensive_role = 900;
    incumbent_fit.system_fit = 900;
    let mut challenger_fit = uniform_fit(580);
    challenger_fit.coach_relationship = 650;
    challenger_fit.location = 600;
    challenger_fit.starting_opportunity = 700;
    challenger_fit.offensive_role = 650;
    challenger_fit.system_fit = 650;
    let mut state = base_two_program_state(
        7,
        canonical_prospect(
            "as07-wing",
            RecruitingPool::HighSchool,
            "W",
            820,
            priorities,
            90,
        ),
        incumbent_fit,
        challenger_fit,
    )?;
    for _ in 0..2 {
        apply(
            &mut state,
            RecruitingAction::AllocateAttention {
                program_id: "incumbent".to_owned(),
                prospect_id: "as07-wing".to_owned(),
                points: 20,
            },
        )?;
        apply(&mut state, RecruitingAction::AdvanceWeek)?;
    }
    apply(
        &mut state,
        RecruitingAction::SubmitOffer {
            prospect_id: "as07-wing".to_owned(),
            offer: canonical_offer("incumbent", 250_000, ExpectedRole::FeaturedStarter, vec![]),
        },
    )?;
    apply(
        &mut state,
        RecruitingAction::Commit {
            prospect_id: "as07-wing".to_owned(),
            program_id: "incumbent".to_owned(),
            level: CommitmentLevel::Firm,
        },
    )?;
    apply(
        &mut state,
        RecruitingAction::SubmitOffer {
            prospect_id: "as07-wing".to_owned(),
            offer: canonical_offer("challenger", 500_000, ExpectedRole::Starter, vec![]),
        },
    )?;
    Ok(CanonicalRecruitingFixture {
        state,
        prospect_id: "as07-wing".to_owned(),
        incumbent_program_id: "incumbent".to_owned(),
        challenger_program_id: "challenger".to_owned(),
    })
}

pub fn as08_role_promise_fixture() -> Result<CanonicalRecruitingFixture, RecruitingError> {
    let priorities = PriorityVector {
        starting_opportunity: 100,
        offensive_role: 90,
        stability: 80,
        ..PriorityVector::default()
    };
    let mut state = base_two_program_state(
        8,
        canonical_prospect(
            "as08-center",
            RecruitingPool::JuniorCollege,
            "C",
            780,
            priorities,
            65,
        ),
        uniform_fit(700),
        uniform_fit(500),
    )?;
    apply(
        &mut state,
        RecruitingAction::SubmitOffer {
            prospect_id: "as08-center".to_owned(),
            offer: canonical_offer(
                "incumbent",
                300_000,
                ExpectedRole::Starter,
                vec![central_starting_promise("start-c", "C")],
            ),
        },
    )?;
    apply(
        &mut state,
        RecruitingAction::Commit {
            prospect_id: "as08-center".to_owned(),
            program_id: "incumbent".to_owned(),
            level: CommitmentLevel::Firm,
        },
    )?;
    Ok(CanonicalRecruitingFixture {
        state,
        prospect_id: "as08-center".to_owned(),
        incumbent_program_id: "incumbent".to_owned(),
        challenger_program_id: "challenger".to_owned(),
    })
}

pub fn as09_signed_lock_fixture() -> Result<CanonicalRecruitingFixture, RecruitingError> {
    let mut priorities = low_priorities();
    priorities.compensation = 100;
    let mut state = base_two_program_state(
        9,
        canonical_prospect(
            "as09-forward",
            RecruitingPool::International,
            "F",
            800,
            priorities,
            30,
        ),
        uniform_fit(450),
        uniform_fit(600),
    )?;
    apply(
        &mut state,
        RecruitingAction::SubmitOffer {
            prospect_id: "as09-forward".to_owned(),
            offer: canonical_offer("incumbent", 200_000, ExpectedRole::Rotation, vec![]),
        },
    )?;
    apply(
        &mut state,
        RecruitingAction::Commit {
            prospect_id: "as09-forward".to_owned(),
            program_id: "incumbent".to_owned(),
            level: CommitmentLevel::Soft,
        },
    )?;
    apply(
        &mut state,
        RecruitingAction::AllocateAttention {
            program_id: "challenger".to_owned(),
            prospect_id: "as09-forward".to_owned(),
            points: 20,
        },
    )?;
    apply(
        &mut state,
        RecruitingAction::CompleteVisit {
            program_id: "challenger".to_owned(),
            prospect_id: "as09-forward".to_owned(),
            visit_id: "as09-visit".to_owned(),
            themes: vec![InterestDimension::Compensation, InterestDimension::Exposure],
            presentation_quality: 100,
            coach_involvement: 100,
        },
    )?;
    apply(
        &mut state,
        RecruitingAction::SubmitOffer {
            prospect_id: "as09-forward".to_owned(),
            offer: canonical_offer(
                "challenger",
                1_000_000,
                ExpectedRole::FeaturedStarter,
                vec![],
            ),
        },
    )?;
    apply(
        &mut state,
        RecruitingAction::Sign {
            prospect_id: "as09-forward".to_owned(),
        },
    )?;
    Ok(CanonicalRecruitingFixture {
        state,
        prospect_id: "as09-forward".to_owned(),
        incumbent_program_id: "incumbent".to_owned(),
        challenger_program_id: "challenger".to_owned(),
    })
}

fn base_two_program_state(
    seed: u64,
    prospect: Prospect,
    incumbent_fit: InterestVector,
    challenger_fit: InterestVector,
) -> Result<RecruitingState, RecruitingError> {
    let prospect_id = prospect.id.clone();
    let mut state = RecruitingState::new("fixture-v1", format!("cycle-{seed}"), seed);
    apply(&mut state, RecruitingAction::AddProspect { prospect })?;
    for program_id in ["incumbent", "challenger"] {
        apply(
            &mut state,
            RecruitingAction::ConfigureProgram {
                program_id: program_id.to_owned(),
                weekly_attention_budget: 20,
                visit_budget: 2,
            },
        )?;
        apply(
            &mut state,
            RecruitingAction::AddToBoard {
                program_id: program_id.to_owned(),
                prospect_id: prospect_id.clone(),
                priority: BoardPriority::Priority,
            },
        )?;
        apply(
            &mut state,
            RecruitingAction::SetProgramFit {
                program_id: program_id.to_owned(),
                prospect_id: prospect_id.clone(),
                fit: if program_id == "incumbent" {
                    incumbent_fit.clone()
                } else {
                    challenger_fit.clone()
                },
            },
        )?;
    }
    Ok(state)
}

fn low_priorities() -> PriorityVector {
    PriorityVector {
        compensation: 10,
        playing_time: 10,
        starting_opportunity: 10,
        offensive_role: 10,
        winning: 10,
        coach_relationship: 10,
        development: 10,
        prestige: 10,
        system_fit: 10,
        location: 10,
        exposure: 10,
        stability: 10,
        academics: 10,
        teammates: 10,
    }
}

fn apply(state: &mut RecruitingState, action: RecruitingAction) -> Result<(), RecruitingError> {
    state.apply_action(action).map(|_| ())
}
