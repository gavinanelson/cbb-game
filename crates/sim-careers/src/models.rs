use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::{CAREERS_SCHEMA_VERSION, production::CareersProductionContext};

pub type Day = u16;
/// Quoted integer cents. This crate never books or mutates financial ledgers.
pub type QuotedMoney = i64;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CareerCalendar {
    pub portal_open_day: Day,
    pub portal_close_day: Day,
    pub portal_commitment_deadline: Day,
    pub enrollment_deadline: Day,
    pub draft_declaration_deadline: Day,
    pub draft_withdrawal_deadline: Day,
    pub draft_day: Day,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EligibilityState {
    pub remaining_seasons: u8,
    pub academically_eligible: bool,
    pub transfer_eligible: bool,
    pub draft_test_return_available: bool,
    pub college_eligible: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TransferRiskInputs {
    pub role_dissatisfaction: u16,
    pub coach_trust_deficit: u16,
    pub team_outlook_deficit: u16,
    pub compensation_market_gap: u16,
    pub development_confidence_deficit: u16,
    pub teammate_conflict: u16,
    pub system_mismatch: u16,
    pub location_pressure: u16,
    pub discipline_academic_pressure: u16,
    pub outside_interest: u16,
    pub stability: u16,
    pub buyout_friction: u16,
    pub staff_information_confidence: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RiskContribution {
    pub factor: String,
    pub input: u16,
    pub weight_basis_points: i16,
    pub contribution: i32,
    pub explanation: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum TransferRiskTier {
    Low,
    Watch,
    Elevated,
    High,
    Critical,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TransferRiskEvaluation {
    pub exact_internal_risk: u16,
    pub displayed_estimate: u16,
    pub displayed_low: u16,
    pub displayed_high: u16,
    pub information_confidence: u16,
    pub tier: TransferRiskTier,
    pub retention_credit: u16,
    pub contributions: Vec<RiskContribution>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FinancialTermsQuote {
    pub schema_version: u16,
    pub source_quote_id: String,
    pub institutional_guarantee: QuotedMoney,
    pub collective_guarantee: QuotedMoney,
    pub estimated_endorsement_opportunity: QuotedMoney,
    pub required_old_program_buyout: QuotedMoney,
    pub term_years: u8,
    pub valid_through_day: Day,
}

impl FinancialTermsQuote {
    pub fn guaranteed_package(&self) -> QuotedMoney {
        self.institutional_guarantee
            .saturating_add(self.collective_guarantee)
    }

    pub fn guaranteed_acquisition_commitment(&self) -> QuotedMoney {
        self.required_old_program_buyout
            .saturating_add(self.guaranteed_package())
    }

    pub fn expected_presentation_value(&self) -> QuotedMoney {
        self.guaranteed_acquisition_commitment()
            .saturating_add(self.estimated_endorsement_opportunity)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum RetentionActionKind {
    DiscussRolePath,
    ClarifyDevelopmentPlan,
    RenegotiateCompensation,
    AddCoachChangeProtection,
    OfferLeadershipRole,
    PresentDraftFeedback,
    ResolveConflict,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum RenegotiationDecision {
    NotApplicable,
    AcceptedForConsideration,
    Countered,
    Declined,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RetentionProposal {
    pub kind: RetentionActionKind,
    pub quality: u16,
    pub attention_cost: u16,
    pub quoted_terms: Option<FinancialTermsQuote>,
    pub market_reference_guarantee: Option<QuotedMoney>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RetentionOutcome {
    pub player_id: String,
    pub improvement: u16,
    pub risk_before: u16,
    pub risk_after: u16,
    pub renegotiation_decision: RenegotiationDecision,
    pub staying_guaranteed: bool,
    pub explanations: Vec<RiskContribution>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PortalIntent {
    ExploreWithReturnPossible,
    IntendsToLeave,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case", tag = "state")]
pub enum PortalState {
    NotInPortal,
    Exploring {
        entered_day: Day,
        return_possible: bool,
    },
    Entered {
        entered_day: Day,
        intent: PortalIntent,
    },
    Contactable {
        entered_day: Day,
        intent: PortalIntent,
    },
    Committed {
        program_id: String,
        offer_id: String,
        committed_day: Day,
        #[serde(default)]
        return_possible: bool,
    },
    Withdrawn {
        returned_to_original: bool,
        program_id: Option<String>,
        withdrawal_day: Day,
    },
    Enrolled {
        program_id: String,
        enrollment_day: Day,
    },
    DepartedForDraft {
        program_id: String,
        draft_day: Day,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PortalContact {
    pub program_id: String,
    pub contacted_day: Day,
    pub coach_relationship: u16,
    pub role_fit: u16,
    pub system_fit: u16,
    pub location_fit: u16,
    pub winning_outlook: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PortalOffer {
    pub schema_version: u16,
    pub id: String,
    pub program_id: String,
    pub player_id: String,
    pub quoted_terms: FinancialTermsQuote,
    pub expected_role: String,
    pub role_fit: u16,
    pub system_fit: u16,
    pub relationship_fit: u16,
    pub explanation: Vec<RiskContribution>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReturnClearanceQuote {
    pub schema_version: u16,
    pub source_quote_id: String,
    pub original_program_id: String,
    pub roster_place_available: bool,
    pub agreement_status_resolved: bool,
    pub relationship_viability: u16,
    pub valid_through_day: Day,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PortalChoiceOutcome {
    Stay,
    Explore,
    Enter,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PortalChoiceDecision {
    pub player_id: String,
    pub outcome: PortalChoiceOutcome,
    pub risk: u16,
    pub enter_probability_basis_points: u16,
    pub deterministic_roll: u16,
    pub explanations: Vec<RiskContribution>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CareerHistoryRecord {
    pub sequence: u32,
    pub day: Day,
    pub player_id: String,
    pub program_id: String,
    pub counterparty_program_id: Option<String>,
    pub event: String,
    pub explanations: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DraftEvaluationInputs {
    pub age: u8,
    pub measurements: u16,
    pub current_ability: u16,
    pub projected_ceiling: u16,
    pub production: u16,
    pub efficiency: u16,
    pub competition: u16,
    pub exposure_performance: u16,
    pub medical_durability: u16,
    pub work_reputation: u16,
    pub positional_scarcity: u16,
    pub draft_class_strength: u16,
    pub professional_ambition: u16,
    pub injury_risk: u16,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DraftProjectionTier {
    Lottery,
    FirstRound,
    SecondRound,
    Fringe,
    ReturnRecommended,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DraftContribution {
    pub factor: String,
    pub contribution: i32,
    pub explanation: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MockDraftEvaluation {
    pub evaluation_id: String,
    pub player_id: String,
    pub board_estimate: u16,
    pub board_low: u16,
    pub board_high: u16,
    pub draft_probability_basis_points: u16,
    pub tier: DraftProjectionTier,
    pub confidence: u16,
    pub expected_return_value: u16,
    pub strengths: Vec<String>,
    pub concerns: Vec<String>,
    pub contributions: Vec<DraftContribution>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case", tag = "state")]
pub enum DraftState {
    CollegeEligible,
    Testing {
        declaration_day: Day,
        preserve_eligibility: bool,
    },
    DeclaredFinal {
        declaration_day: Day,
    },
    WithdrawnToCollege {
        withdrawal_day: Day,
    },
    Selected {
        pick: u16,
        draft_day: Day,
    },
    Undrafted {
        draft_day: Day,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DraftOutcome {
    pub player_id: String,
    pub selected: bool,
    pub pick: Option<u16>,
    pub probability_basis_points: u16,
    pub deterministic_roll: u16,
    pub explanations: Vec<DraftContribution>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlayerCareer {
    pub schema_version: u16,
    pub player_id: String,
    pub original_program_id: String,
    pub current_program_id: Option<String>,
    pub eligibility: EligibilityState,
    pub transfer_risk_inputs: TransferRiskInputs,
    pub retention_credit: u16,
    pub portal_state: PortalState,
    pub contacts: BTreeMap<String, PortalContact>,
    pub offers: BTreeMap<String, PortalOffer>,
    pub mock_draft: Option<MockDraftEvaluation>,
    pub mock_draft_history: Vec<MockDraftEvaluation>,
    pub draft_state: DraftState,
    pub history: Vec<CareerHistoryRecord>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
#[repr(u8)]
pub enum ActionReceiptKind {
    AddPlayer,
    AdvanceDay,
    Retention,
    PortalChoice,
    EnterPortal,
    Contactable,
    Contact,
    Offer,
    Commit,
    Return,
    Enroll,
    MockDraft,
    DeclareDraft,
    WithdrawDraft,
    FinalizeDraft,
    DraftOutcome,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ActionReceipt {
    pub action_kind: ActionReceiptKind,
    pub subject_id: Option<String>,
    pub action_digest: String,
    pub result_json: String,
    pub result_digest: String,
    pub receipt_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CareersCompletedSeasonArchive {
    pub schema_version: u16,
    pub season_id: String,
    pub season_year: u16,
    pub completed_day: Day,
    pub calendar: CareerCalendar,
    pub source_world_revision: u64,
    pub source_basketball_revision: u64,
    pub source_state_digest: String,
    pub players: BTreeMap<String, PlayerCareer>,
    pub program_history: BTreeMap<String, Vec<CareerHistoryRecord>>,
    pub archive_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CareersState {
    pub schema_version: u16,
    pub simulation_version: String,
    pub seed: u64,
    pub day: Day,
    pub calendar: CareerCalendar,
    #[serde(default)]
    pub production_context: Option<CareersProductionContext>,
    pub players: BTreeMap<String, PlayerCareer>,
    pub program_history: BTreeMap<String, Vec<CareerHistoryRecord>>,
    pub action_receipts: BTreeMap<String, ActionReceipt>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub completed_season_archives: Vec<CareersCompletedSeasonArchive>,
}

impl CareersState {
    pub fn schema_version() -> u16 {
        CAREERS_SCHEMA_VERSION
    }
}
