use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};

use crate::AI_SCHEMA_VERSION;

pub type Day = u16;
pub type Season = u16;
/// Immutable quoted integer cents. Ledger ownership remains in the economy domain.
pub type QuotedMoney = i64;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AiActionKind {
    ReserveFunds,
    RecruitingAttention,
    RecruitingOffer,
    SetRotation,
    RetentionOffer,
    PortalOffer,
    FacilityProject,
    CoachJob,
    SchedulePreference,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AiAuthoritySnapshot {
    pub allowed_actions: BTreeSet<AiActionKind>,
    pub explanation: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DifficultyTier {
    Accessible,
    Standard,
    Expert,
    Custom,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum HandicapKind {
    FinancialCapacity,
    RecruitingInterest,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ExplicitHandicap {
    pub kind: HandicapKind,
    pub label: String,
    pub enabled: bool,
    pub value_basis_points: u16,
    pub disableable: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DifficultySettings {
    pub tier: DifficultyTier,
    pub information_quality: u16,
    pub decision_quality: u16,
    pub planning_depth_seasons: u8,
    pub negotiation_skill: u16,
    pub adaptation_speed: u16,
    pub market_opportunity_awareness: u16,
    pub forgiveness: u16,
    pub user_scouting_uncertainty: u16,
    pub explicit_handicaps: Vec<ExplicitHandicap>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DifficultyEffect {
    pub setting: String,
    pub value: u16,
    pub explanation: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ProgramGoalKind {
    Championship,
    Postseason,
    RosterDevelopment,
    Recruiting,
    Retention,
    FinancialStability,
    FacilityGrowth,
    CoachContinuity,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProgramGoal {
    pub kind: ProgramGoalKind,
    pub priority: u16,
    pub horizon_seasons: u8,
    pub progress: u16,
    pub explanation: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProgramOutlook {
    pub prestige: u16,
    pub momentum: i16,
    pub projected_returning_talent: u16,
    pub leadership: u16,
    pub chemistry: u16,
    pub job_security: u16,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ResourceAccountKind {
    Institutional,
    Collective,
    Operating,
    Capital,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ResourceAccountSnapshot {
    pub id: String,
    pub kind: ResourceAccountKind,
    pub available_uncommitted_cents: QuotedMoney,
    pub already_reserved_cents: QuotedMoney,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AccountAllocation {
    pub account_id: String,
    pub amount_cents: QuotedMoney,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FinanceQuote {
    pub schema_version: u16,
    pub id: String,
    pub purpose: String,
    pub current_due_cents: QuotedMoney,
    pub future_guaranteed_cents: QuotedMoney,
    pub buyout_due_cents: QuotedMoney,
    pub endorsement_estimate_cents: QuotedMoney,
    pub allocations: Vec<AccountAllocation>,
    pub valid_through_day: Day,
    pub affordable_at_quote_time: bool,
    pub includes_all_guarantees: bool,
    pub source_domain_version: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ResourceBoundarySnapshot {
    pub accounts: BTreeMap<String, ResourceAccountSnapshot>,
    pub quotes: BTreeMap<String, FinanceQuote>,
    pub minimum_reserve_cents: QuotedMoney,
    /// Market opportunity only. This value is never an account or plan funding source.
    pub endorsement_opportunity_estimate_cents: QuotedMoney,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RosterPlayerSnapshot {
    pub player_id: String,
    pub positions: Vec<String>,
    pub eligible: bool,
    pub estimated_value: u16,
    pub development_upside: u16,
    pub leadership: u16,
    pub chemistry_fit: u16,
    pub requested_minutes: u16,
    #[serde(default)]
    pub fatigue: u16,
    pub transfer_risk: u16,
    pub draft_risk: u16,
    pub remaining_seasons: u8,
    pub retention_quote_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RosterNeed {
    pub role: String,
    pub target_season: Season,
    pub urgency: u16,
    pub slots: u8,
    pub explanation: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RosterBoundarySnapshot {
    pub max_roster_slots: u8,
    pub occupied_roster_slots: u8,
    pub projected_departures: u8,
    pub game_rotation_minutes: u16,
    pub players: Vec<RosterPlayerSnapshot>,
    pub needs: Vec<RosterNeed>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecruitCandidateSnapshot {
    pub prospect_id: String,
    pub positions: Vec<String>,
    pub scouted_value: u16,
    pub scouting_uncertainty: u16,
    pub system_fit: u16,
    pub role_fit: u16,
    pub commitment_probability_basis_points: u16,
    pub relationship: u16,
    pub attention_cost: u16,
    pub deadline_day: Day,
    pub offer_quote_id: Option<String>,
    pub fallback_rank: u16,
    pub already_committed: bool,
    pub signed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecruitingBoundarySnapshot {
    pub attention_available: u16,
    pub active_offer_slots: u8,
    pub used_offer_slots: u8,
    pub candidates: Vec<RecruitCandidateSnapshot>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PortalRiskSnapshot {
    pub player_id: String,
    pub risk: u16,
    pub roster_value: u16,
    pub relationship_value: u16,
    pub deadline_day: Day,
    pub retention_quote_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PortalTargetSnapshot {
    pub player_id: String,
    pub scouted_value: u16,
    pub system_fit: u16,
    pub role_fit: u16,
    pub deadline_day: Day,
    pub offer_quote_id: String,
    pub required_buyout_quote_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PortalBoundarySnapshot {
    pub retention_risks: Vec<PortalRiskSnapshot>,
    pub available_targets: Vec<PortalTargetSnapshot>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ScheduleBoundarySnapshot {
    pub games_scheduled: u16,
    pub games_required: u16,
    pub current_strength: u16,
    pub target_strength: u16,
    pub rivalry_games: u8,
    pub home_games: u8,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CoachTendenciesSnapshot {
    pub evaluation_ability: u16,
    pub recruiting_aggression: u16,
    pub retention_priority: u16,
    pub development_priority: u16,
    pub financial_risk_tolerance: u16,
    pub rotation_stability: u16,
    pub pace_preference: u16,
    pub loyalty: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FacilityOpportunitySnapshot {
    pub project_id: String,
    pub category: String,
    pub strategic_fit: u16,
    pub marginal_benefit: u16,
    pub quote_id: String,
    pub deadline_day: Day,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct JobOpportunitySnapshot {
    pub offer_id: String,
    pub program_id: String,
    pub fit: u16,
    pub reputation_value: u16,
    pub coach_interest: u16,
    pub contract_quote_id: String,
    pub required_departure_buyout_quote_id: Option<String>,
    pub deadline_day: Day,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AiBoundarySnapshot {
    pub schema_version: u16,
    pub simulation_version: String,
    pub program_id: String,
    pub season: Season,
    pub day: Day,
    pub authority: AiAuthoritySnapshot,
    pub difficulty: DifficultySettings,
    pub outlook: ProgramOutlook,
    pub goals: Vec<ProgramGoal>,
    pub resources: ResourceBoundarySnapshot,
    pub roster: RosterBoundarySnapshot,
    pub recruiting: RecruitingBoundarySnapshot,
    pub portal: PortalBoundarySnapshot,
    pub schedule: ScheduleBoundarySnapshot,
    pub coach: CoachTendenciesSnapshot,
    pub facilities: Vec<FacilityOpportunitySnapshot>,
    pub jobs: Vec<JobOpportunitySnapshot>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum StrategyIdentity {
    ContendNow,
    SustainableGrowth,
    DevelopAndRetain,
    RosterRebuild,
    MarketOpportunist,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StrategyAllocation {
    pub purpose: String,
    pub target_cents: QuotedMoney,
    pub explanation: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MultiYearStrategy {
    pub identity: StrategyIdentity,
    pub horizon_seasons: u8,
    pub allocations: Vec<StrategyAllocation>,
    pub priority_needs: Vec<String>,
    pub explanations: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RotationAssignment {
    pub player_id: String,
    pub minutes: u16,
    pub role: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum JobDecisionKind {
    Accept,
    Decline,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case", tag = "kind")]
pub enum AiRecommendedAction {
    ReserveFunds {
        account_id: String,
        amount_cents: QuotedMoney,
        purpose: String,
    },
    AllocateRecruitingAttention {
        prospect_id: String,
        attention_points: u16,
    },
    RecommendRecruitingOffer {
        prospect_id: String,
        quote_id: String,
        uses_roster_slot: bool,
    },
    SetRotation {
        assignments: Vec<RotationAssignment>,
    },
    PrioritizeRetention {
        player_id: String,
        quote_id: Option<String>,
        priority: u16,
    },
    RecommendPortalOffer {
        player_id: String,
        offer_quote_id: String,
        buyout_quote_id: Option<String>,
        uses_roster_slot: bool,
    },
    RecommendFacilityProject {
        project_id: String,
        quote_id: String,
    },
    RecommendJobDecision {
        offer_id: String,
        decision: JobDecisionKind,
        contract_quote_id: String,
        departure_buyout_quote_id: Option<String>,
    },
    RecommendScheduleProfile {
        target_strength: u16,
    },
}

impl AiRecommendedAction {
    #[must_use]
    pub fn authority_kind(&self) -> AiActionKind {
        match self {
            Self::ReserveFunds { .. } => AiActionKind::ReserveFunds,
            Self::AllocateRecruitingAttention { .. } => AiActionKind::RecruitingAttention,
            Self::RecommendRecruitingOffer { .. } => AiActionKind::RecruitingOffer,
            Self::SetRotation { .. } => AiActionKind::SetRotation,
            Self::PrioritizeRetention { .. } => AiActionKind::RetentionOffer,
            Self::RecommendPortalOffer { .. } => AiActionKind::PortalOffer,
            Self::RecommendFacilityProject { .. } => AiActionKind::FacilityProject,
            Self::RecommendJobDecision { .. } => AiActionKind::CoachJob,
            Self::RecommendScheduleProfile { .. } => AiActionKind::SchedulePreference,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ActionRecommendation {
    pub rank: u16,
    pub score: i32,
    pub action: AiRecommendedAction,
    pub explanations: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AccountBudgetUsage {
    pub account_id: String,
    pub planned_commitment_cents: QuotedMoney,
    pub planned_reserve_cents: QuotedMoney,
    pub available_uncommitted_cents: QuotedMoney,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlanValidation {
    pub valid: bool,
    pub account_usage: Vec<AccountBudgetUsage>,
    pub attention_used: u16,
    pub recruiting_offer_slots_used: u8,
    pub roster_slots_used: u8,
    pub violations: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AiActionPlan {
    pub schema_version: u16,
    pub planner_version: String,
    pub snapshot_digest: String,
    pub strategy: MultiYearStrategy,
    pub recommendations: Vec<ActionRecommendation>,
    pub difficulty_effects: Vec<DifficultyEffect>,
    pub validation: PlanValidation,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SyntheticSoakReport {
    pub schema_version: u16,
    pub seasons: u16,
    pub programs_per_season: u16,
    pub plans_validated: u32,
    pub solvent_plans: u32,
    pub champions: BTreeMap<String, u16>,
    pub strategies: BTreeMap<StrategyIdentity, u32>,
    pub recruiting_offers: u32,
    pub retention_priorities: u32,
    pub portal_offers: u32,
    pub exploit_violations: Vec<String>,
    pub fixture_scope: String,
    pub digest: String,
}

impl AiBoundarySnapshot {
    #[must_use]
    pub fn schema_version() -> u16 {
        AI_SCHEMA_VERSION
    }
}
