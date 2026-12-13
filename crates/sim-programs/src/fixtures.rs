use std::collections::BTreeMap;

use crate::PROGRAMS_SCHEMA_VERSION;
use crate::engine::{ProgramsAction, ProgramsError, resource_quote_payload_hash};
use crate::models::{
    AttachedExpectation, AuthorityActor, BoosterPurpose, BoosterRequest, CoachAbilities,
    CoachContract, CoachContractStatus, CoachProfile, DynastyMode, ExpectationMetric,
    FacilityCategory, FacilityState, JobOpportunityInput, ProgramInstitution, ProgramReputation,
    ProgramsState, ResourceAuthorizationQuote, UserControl,
};

#[must_use]
pub fn canonical_resource_quote(
    quote_id: &str,
    amount: i64,
    purpose: &str,
    valid_through_day: u16,
) -> ResourceAuthorizationQuote {
    let mut quote = ResourceAuthorizationQuote {
        schema_version: PROGRAMS_SCHEMA_VERSION,
        source_quote_id: quote_id.to_owned(),
        source_revision: 0,
        source_state_digest: blake3::hash(
            format!("cbb-game/programs-fixture-source/v1\0{quote_id}").as_bytes(),
        )
        .to_hex()
        .to_string(),
        payload_hash: String::new(),
        amount,
        purpose: purpose.to_owned(),
        valid_through_day,
    };
    quote.payload_hash = resource_quote_payload_hash(&quote);
    quote
}

#[must_use]
pub fn canonical_program(program_id: &str, region: &str) -> ProgramInstitution {
    let facilities = [
        FacilityCategory::TrainingStrength,
        FacilityCategory::SportsMedicine,
        FacilityCategory::DevelopmentAnalytics,
        FacilityCategory::RecruitingHospitality,
        FacilityCategory::AcademicSupport,
        FacilityCategory::ArenaAtmosphere,
        FacilityCategory::ScoutingVideo,
        FacilityCategory::MarketingMedia,
    ]
    .into_iter()
    .map(|category| {
        (
            category,
            FacilityState {
                category,
                level: 3,
                condition: 850,
                annual_operating_cost_quote: 25_000_000,
            },
        )
    })
    .collect();
    ProgramInstitution {
        schema_version: PROGRAMS_SCHEMA_VERSION,
        id: program_id.to_owned(),
        region: region.to_owned(),
        preferred_style: "pace-and-space".to_owned(),
        head_coach_id: None,
        active_contract_id: None,
        reputation: ProgramReputation {
            historical_prestige: 650,
            momentum: 80,
            donor_confidence: 800,
            institutional_reputation: 700,
            financial_consequence_points: 0,
        },
        facilities,
        projects: BTreeMap::new(),
        facility_maintenance: BTreeMap::new(),
        booster_requests: BTreeMap::new(),
        coach_relationships: BTreeMap::new(),
        external_resource_quotes: Vec::new(),
        season_evaluations: BTreeMap::new(),
        history: Vec::new(),
    }
}

#[must_use]
pub fn canonical_coach(coach_id: &str) -> CoachProfile {
    CoachProfile {
        schema_version: PROGRAMS_SCHEMA_VERSION,
        id: coach_id.to_owned(),
        current_program_id: None,
        abilities: CoachAbilities {
            recruiting: 82,
            evaluation: 79,
            development: 84,
            offense: 88,
            defense: 76,
            game_management: 81,
            adaptability: 85,
            motivation_culture: 83,
            fundraising: 90,
            media_management: 78,
        },
        reputation: 825,
        donor_reputation: 850,
        preferred_style: "pace-and-space".to_owned(),
        preferred_region: "midwest".to_owned(),
        career_history: Vec::new(),
    }
}

#[must_use]
pub fn canonical_contract(
    contract_id: &str,
    coach_id: &str,
    program_id: &str,
    status: CoachContractStatus,
) -> CoachContract {
    CoachContract {
        schema_version: PROGRAMS_SCHEMA_VERSION,
        id: contract_id.to_owned(),
        coach_id: coach_id.to_owned(),
        program_id: program_id.to_owned(),
        start_season: 2026,
        term_years: 5,
        annual_salary_quote: 350_000_000,
        buyout_quote: 900_000_000,
        baseline_job_security: 700,
        expectations: vec![
            AttachedExpectation {
                metric: ExpectationMetric::Wins,
                target: 22,
                promise_weight: 500,
                explanation: "Win at least 22 games.".to_owned(),
            },
            AttachedExpectation {
                metric: ExpectationMetric::PostseasonRound,
                target: 2,
                promise_weight: 650,
                explanation: "Reach the second postseason round.".to_owned(),
            },
        ],
        resource_commitments: Vec::new(),
        status,
    }
}

pub fn as21_booster_hotseat_fixture(with_support: bool) -> Result<ProgramsState, ProgramsError> {
    let mut state = ProgramsState::new(
        "fixture-as21",
        0,
        2026,
        40,
        UserControl {
            mode: DynastyMode::CoachCareer,
            anchor_program_id: "central".to_owned(),
            user_coach_id: Some("coach-user".to_owned()),
        },
    )?;
    state.apply_action(ProgramsAction::AddProgram {
        action_id: "setup-program".to_owned(),
        program: canonical_program("central", "midwest"),
    })?;
    state.apply_action(ProgramsAction::AddCoach {
        action_id: "setup-coach".to_owned(),
        coach: canonical_coach("coach-user"),
    })?;
    state.apply_action(ProgramsAction::EmployCoach {
        action_id: "setup-employment".to_owned(),
        actor: AuthorityActor::Institution,
        contract: canonical_contract(
            "contract-central",
            "coach-user",
            "central",
            CoachContractStatus::Active,
        ),
    })?;
    if with_support {
        state.apply_action(ProgramsAction::SubmitBoosterRequest {
            action_id: "submit-postseason-support".to_owned(),
            actor: AuthorityActor::User,
            request: BoosterRequest {
                schema_version: PROGRAMS_SCHEMA_VERSION,
                id: "postseason-support".to_owned(),
                program_id: "central".to_owned(),
                requesting_coach_id: Some("coach-user".to_owned()),
                requested_amount: 300_000_000,
                purpose: BoosterPurpose::RetainRoster,
                coach_credibility: 850,
                fundraising_ability: 90,
                estimated_probability_low_basis_points: 6_500,
                estimated_probability_high_basis_points: 8_500,
                expectation: AttachedExpectation {
                    metric: ExpectationMetric::PostseasonRound,
                    target: 2,
                    promise_weight: 900,
                    explanation: "Retain the veteran core in exchange for a second-round run."
                        .to_owned(),
                },
                submitted_day: 40,
                resolution_day: 40,
            },
        })?;
        state.apply_action(ProgramsAction::ResolveBoosterRequest {
            action_id: "resolve-postseason-support".to_owned(),
            program_id: "central".to_owned(),
            request_id: "postseason-support".to_owned(),
        })?;
    }
    Ok(state)
}

pub fn as22_program_mode_fixture() -> Result<ProgramsState, ProgramsError> {
    let mut state = ProgramsState::new(
        "fixture-as22",
        22_022,
        2026,
        60,
        UserControl {
            mode: DynastyMode::Program,
            anchor_program_id: "anchor".to_owned(),
            user_coach_id: None,
        },
    )?;
    state.apply_action(ProgramsAction::AddProgram {
        action_id: "setup-program".to_owned(),
        program: canonical_program("anchor", "midwest"),
    })?;
    state.apply_action(ProgramsAction::AddCoach {
        action_id: "setup-coach".to_owned(),
        coach: canonical_coach("employed-coach"),
    })?;
    state.apply_action(ProgramsAction::EmployCoach {
        action_id: "setup-employment".to_owned(),
        actor: AuthorityActor::User,
        contract: canonical_contract(
            "anchor-contract",
            "employed-coach",
            "anchor",
            CoachContractStatus::Active,
        ),
    })?;
    Ok(state)
}

pub fn as23_carousel_fixture(seed: u64) -> Result<ProgramsState, ProgramsError> {
    let mut state = ProgramsState::new(
        "fixture-as23",
        seed,
        2026,
        80,
        UserControl {
            mode: DynastyMode::CoachCareer,
            anchor_program_id: "current".to_owned(),
            user_coach_id: Some("rising-coach".to_owned()),
        },
    )?;
    state.apply_action(ProgramsAction::AddProgram {
        action_id: "setup-current-program".to_owned(),
        program: canonical_program("current", "south"),
    })?;
    let mut destination = canonical_program("destination", "midwest");
    destination.reputation.historical_prestige = 850;
    destination.reputation.momentum = 240;
    state.apply_action(ProgramsAction::AddProgram {
        action_id: "setup-destination-program".to_owned(),
        program: destination,
    })?;
    state.apply_action(ProgramsAction::AddCoach {
        action_id: "setup-coach".to_owned(),
        coach: canonical_coach("rising-coach"),
    })?;
    state.apply_action(ProgramsAction::EmployCoach {
        action_id: "setup-current-employment".to_owned(),
        actor: AuthorityActor::Institution,
        contract: canonical_contract(
            "current-contract",
            "rising-coach",
            "current",
            CoachContractStatus::Active,
        ),
    })?;
    let resource_commitment = canonical_resource_quote(
        "destination-resources",
        500_000_000,
        "roster-and-staff",
        120,
    );
    let mut offered_contract = canonical_contract(
        "destination-contract",
        "rising-coach",
        "destination",
        CoachContractStatus::Offered,
    );
    offered_contract.annual_salary_quote = 600_000_000;
    offered_contract.buyout_quote = 1_200_000_000;
    offered_contract.baseline_job_security = 800;
    state.apply_action(ProgramsAction::CreateJobOffer {
        action_id: "create-destination-offer".to_owned(),
        input: JobOpportunityInput {
            offer_id: "destination-offer".to_owned(),
            coach_id: "rising-coach".to_owned(),
            program_id: "destination".to_owned(),
            contract: offered_contract,
            resource_commitment,
            style_fit: 900,
            region_fit: 900,
            program_reputation_fit: 900,
            coach_interest: 850,
            cost_fit: 780,
            valid_through_day: 120,
        },
    })?;
    Ok(state)
}
