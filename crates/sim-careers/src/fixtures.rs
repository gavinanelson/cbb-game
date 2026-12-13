//! Canonical deterministic fixtures for portal, retention, and draft cycles.

use std::collections::BTreeMap;

use crate::CAREERS_SCHEMA_VERSION;
use crate::engine::{CareersAction, CareersError};
use crate::models::{
    CareerCalendar, CareersState, DraftEvaluationInputs, DraftState, EligibilityState,
    FinancialTermsQuote, PlayerCareer, PortalContact, PortalIntent, PortalOffer, PortalState,
    RetentionActionKind, RetentionProposal, ReturnClearanceQuote, TransferRiskInputs,
};

pub fn canonical_calendar() -> CareerCalendar {
    CareerCalendar {
        portal_open_day: 10,
        portal_close_day: 20,
        portal_commitment_deadline: 25,
        enrollment_deadline: 30,
        draft_declaration_deadline: 100,
        draft_withdrawal_deadline: 110,
        draft_day: 120,
    }
}

pub fn canonical_player(
    player_id: &str,
    program_id: &str,
    risk_inputs: TransferRiskInputs,
) -> PlayerCareer {
    PlayerCareer {
        schema_version: CAREERS_SCHEMA_VERSION,
        player_id: player_id.to_owned(),
        original_program_id: program_id.to_owned(),
        current_program_id: Some(program_id.to_owned()),
        eligibility: EligibilityState {
            remaining_seasons: 2,
            academically_eligible: true,
            transfer_eligible: true,
            draft_test_return_available: true,
            college_eligible: true,
        },
        transfer_risk_inputs: risk_inputs,
        retention_credit: 0,
        portal_state: PortalState::NotInPortal,
        contacts: BTreeMap::new(),
        offers: BTreeMap::new(),
        mock_draft: None,
        mock_draft_history: Vec::new(),
        draft_state: DraftState::CollegeEligible,
        history: Vec::new(),
    }
}

pub fn at_risk_inputs() -> TransferRiskInputs {
    TransferRiskInputs {
        role_dissatisfaction: 900,
        coach_trust_deficit: 800,
        team_outlook_deficit: 600,
        compensation_market_gap: 800,
        development_confidence_deficit: 700,
        teammate_conflict: 300,
        system_mismatch: 700,
        location_pressure: 500,
        discipline_academic_pressure: 100,
        outside_interest: 900,
        stability: 200,
        buyout_friction: 100,
        staff_information_confidence: 600,
    }
}

pub fn canonical_financial_quote(quote_id: &str, valid_through_day: u16) -> FinancialTermsQuote {
    FinancialTermsQuote {
        schema_version: CAREERS_SCHEMA_VERSION,
        source_quote_id: quote_id.to_owned(),
        institutional_guarantee: 80_000_000,
        collective_guarantee: 60_000_000,
        estimated_endorsement_opportunity: 20_000_000,
        required_old_program_buyout: 75_000_000,
        term_years: 2,
        valid_through_day,
    }
}

pub fn canonical_portal_return_fixture()
-> Result<(CareersState, ReturnClearanceQuote), CareersError> {
    let mut state = CareersState::new("portal-fixture-v1", 88, 10, canonical_calendar())?;
    apply(
        &mut state,
        CareersAction::AddPlayer {
            action_id: "portal:add-player".to_owned(),
            player: canonical_player("at-risk-player", "old-program", at_risk_inputs()),
        },
    )?;
    apply(
        &mut state,
        CareersAction::ApplyRetention {
            action_id: "portal:retention".to_owned(),
            player_id: "at-risk-player".to_owned(),
            program_id: "old-program".to_owned(),
            proposal: RetentionProposal {
                kind: RetentionActionKind::DiscussRolePath,
                quality: 900,
                attention_cost: 20,
                quoted_terms: None,
                market_reference_guarantee: None,
            },
        },
    )?;
    apply(
        &mut state,
        CareersAction::EnterPortal {
            action_id: "portal:enter".to_owned(),
            player_id: "at-risk-player".to_owned(),
            intent: PortalIntent::ExploreWithReturnPossible,
        },
    )?;
    apply(
        &mut state,
        CareersAction::MakeContactable {
            action_id: "portal:contactable".to_owned(),
            player_id: "at-risk-player".to_owned(),
        },
    )?;
    apply(
        &mut state,
        CareersAction::RegisterPortalContact {
            action_id: "portal:contact".to_owned(),
            player_id: "at-risk-player".to_owned(),
            contact: PortalContact {
                program_id: "new-program".to_owned(),
                contacted_day: 10,
                coach_relationship: 800,
                role_fit: 900,
                system_fit: 850,
                location_fit: 650,
                winning_outlook: 800,
            },
        },
    )?;
    apply(
        &mut state,
        CareersAction::SubmitPortalOffer {
            action_id: "portal:offer".to_owned(),
            player_id: "at-risk-player".to_owned(),
            offer: PortalOffer {
                schema_version: CAREERS_SCHEMA_VERSION,
                id: "new-program-offer".to_owned(),
                program_id: "new-program".to_owned(),
                player_id: "at-risk-player".to_owned(),
                quoted_terms: canonical_financial_quote("economy-quote-1", 30),
                expected_role: "featured-starter".to_owned(),
                role_fit: 900,
                system_fit: 850,
                relationship_fit: 800,
                explanation: Vec::new(),
            },
        },
    )?;
    apply(
        &mut state,
        CareersAction::CommitToPortalOffer {
            action_id: "portal:commit".to_owned(),
            player_id: "at-risk-player".to_owned(),
            offer_id: "new-program-offer".to_owned(),
        },
    )?;
    Ok((
        state,
        ReturnClearanceQuote {
            schema_version: CAREERS_SCHEMA_VERSION,
            source_quote_id: "return-clearance-1".to_owned(),
            original_program_id: "old-program".to_owned(),
            roster_place_available: true,
            agreement_status_resolved: true,
            relationship_viability: 700,
            valid_through_day: 30,
        },
    ))
}

pub fn canonical_draft_inputs() -> DraftEvaluationInputs {
    DraftEvaluationInputs {
        age: 20,
        measurements: 800,
        current_ability: 850,
        projected_ceiling: 900,
        production: 820,
        efficiency: 800,
        competition: 850,
        exposure_performance: 780,
        medical_durability: 800,
        work_reputation: 850,
        positional_scarcity: 700,
        draft_class_strength: 550,
        professional_ambition: 900,
        injury_risk: 150,
    }
}

pub fn canonical_full_draft_cycle_fixture(seed: u64) -> Result<CareersState, CareersError> {
    let mut state = CareersState::new("draft-fixture-v1", seed, 80, canonical_calendar())?;
    apply(
        &mut state,
        CareersAction::AddPlayer {
            action_id: "draft:add-player".to_owned(),
            player: canonical_player("draft-player", "draft-program", at_risk_inputs()),
        },
    )?;
    apply(
        &mut state,
        CareersAction::UpdateMockDraft {
            action_id: "draft:mock".to_owned(),
            player_id: "draft-player".to_owned(),
            evaluation_id: "consensus-1".to_owned(),
            inputs: canonical_draft_inputs(),
        },
    )?;
    apply(
        &mut state,
        CareersAction::AdvanceToDay {
            action_id: "draft:advance-declare".to_owned(),
            day: 95,
        },
    )?;
    apply(
        &mut state,
        CareersAction::DeclareForDraft {
            action_id: "draft:declare".to_owned(),
            player_id: "draft-player".to_owned(),
            preserve_eligibility: true,
        },
    )?;
    apply(
        &mut state,
        CareersAction::AdvanceToDay {
            action_id: "draft:advance-final".to_owned(),
            day: 111,
        },
    )?;
    apply(
        &mut state,
        CareersAction::FinalizeDraftDeclaration {
            action_id: "draft:final".to_owned(),
            player_id: "draft-player".to_owned(),
        },
    )?;
    apply(
        &mut state,
        CareersAction::AdvanceToDay {
            action_id: "draft:advance-outcome".to_owned(),
            day: 120,
        },
    )?;
    apply(
        &mut state,
        CareersAction::ResolveDraftOutcome {
            action_id: "draft:resolve".to_owned(),
            player_id: "draft-player".to_owned(),
        },
    )?;
    Ok(state)
}

fn apply(state: &mut CareersState, action: CareersAction) -> Result<(), CareersError> {
    state.apply_action(action).map(|_| ())
}
