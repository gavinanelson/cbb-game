use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::PROGRAMS_SCHEMA_VERSION;

pub type Day = u16;
pub type Season = u16;
/// Immutable quoted integer cents; ledger ownership remains external.
pub type QuotedMoney = i64;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DynastyMode {
    Program,
    CoachCareer,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AuthorityActor {
    User,
    Institution,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AuthorityAction {
    HireHeadCoach,
    FireHeadCoach,
    OverrideBasketballOperations,
    StartCapitalProject,
    MaintainFacility,
    RequestInstitutionalResources,
    ChangeSchools,
    FireUser,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AuthorityDecision {
    pub mode: DynastyMode,
    pub actor: AuthorityActor,
    pub action: AuthorityAction,
    pub allowed: bool,
    pub explanation: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UserControl {
    pub mode: DynastyMode,
    pub anchor_program_id: String,
    pub user_coach_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ResourceAuthorizationQuote {
    pub schema_version: u16,
    pub source_quote_id: String,
    pub source_revision: u64,
    pub source_state_digest: String,
    pub payload_hash: String,
    pub amount: QuotedMoney,
    pub purpose: String,
    pub valid_through_day: Day,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum FacilityCategory {
    TrainingStrength,
    SportsMedicine,
    DevelopmentAnalytics,
    RecruitingHospitality,
    AcademicSupport,
    ArenaAtmosphere,
    ScoutingVideo,
    MarketingMedia,
}

impl FacilityCategory {
    pub const ALL: [Self; 8] = [
        Self::TrainingStrength,
        Self::SportsMedicine,
        Self::DevelopmentAnalytics,
        Self::RecruitingHospitality,
        Self::AcademicSupport,
        Self::ArenaAtmosphere,
        Self::ScoutingVideo,
        Self::MarketingMedia,
    ];
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FacilityState {
    pub category: FacilityCategory,
    pub level: u8,
    pub condition: u16,
    pub annual_operating_cost_quote: QuotedMoney,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FacilityImpact {
    pub category: FacilityCategory,
    pub effective_score: u16,
    pub marginal_next_level_benefit: u16,
    pub affected_outcomes: Vec<String>,
    pub explanation: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ProjectStage {
    Planning,
    Fundraising,
    Construction,
    Commissioning,
    Completed,
    Cancelled,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProjectHistoryEntry {
    pub sequence: u32,
    pub day: Day,
    pub stage: ProjectStage,
    pub explanation: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FacilityProject {
    pub schema_version: u16,
    pub id: String,
    pub program_id: String,
    pub category: FacilityCategory,
    pub from_level: u8,
    pub target_level: u8,
    pub stage: ProjectStage,
    pub authorization: ResourceAuthorizationQuote,
    pub stage_started_day: Day,
    pub minimum_stage_days: u16,
    pub history: Vec<ProjectHistoryEntry>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum FacilityMaintenanceStage {
    Authorized,
    Completed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FacilityMaintenanceHistoryEntry {
    pub sequence: u32,
    pub season: Season,
    pub day: Day,
    pub stage: FacilityMaintenanceStage,
    pub explanation: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FacilityMaintenanceRecord {
    pub schema_version: u16,
    pub id: String,
    pub action_id: String,
    pub actor: AuthorityActor,
    pub program_id: String,
    pub category: FacilityCategory,
    pub facility_level: u8,
    pub condition_before: u16,
    pub condition_restored: u16,
    pub condition_after: u16,
    pub source_operating_cost_quote: QuotedMoney,
    pub authorization: ResourceAuthorizationQuote,
    pub season: Season,
    pub started_day: Day,
    pub completed_day: Day,
    pub history: Vec<FacilityMaintenanceHistoryEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FacilityMaintenanceAction {
    pub action_id: String,
    pub maintenance_id: String,
    pub actor: AuthorityActor,
    pub program_id: String,
    pub category: FacilityCategory,
    pub authorization: ResourceAuthorizationQuote,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BoosterPurpose {
    Recruit,
    RetainRoster,
    AcquisitionBuyout,
    PostseasonPush,
    FacilityProject,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ExpectationMetric {
    PostseasonRound,
    Wins,
    RecruitingClass,
    Retention,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AttachedExpectation {
    pub metric: ExpectationMetric,
    pub target: u16,
    pub promise_weight: u16,
    pub explanation: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BoosterRequest {
    pub schema_version: u16,
    pub id: String,
    pub program_id: String,
    pub requesting_coach_id: Option<String>,
    pub requested_amount: QuotedMoney,
    pub purpose: BoosterPurpose,
    pub coach_credibility: u16,
    pub fundraising_ability: u16,
    pub estimated_probability_low_basis_points: u16,
    pub estimated_probability_high_basis_points: u16,
    pub expectation: AttachedExpectation,
    pub submitted_day: Day,
    pub resolution_day: Day,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BoosterRequestStatus {
    Pending,
    Funded,
    PartiallyFunded,
    Declined,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BoosterResolution {
    pub request_id: String,
    pub status: BoosterRequestStatus,
    pub authorized_support: ResourceAuthorizationQuote,
    pub probability_basis_points: u16,
    pub deterministic_roll: u16,
    pub explanations: Vec<EvaluationFactor>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BoosterExpectationOutcome {
    pub season: Season,
    pub met: bool,
    pub job_security_contribution: i32,
    pub donor_confidence_contribution: i32,
    pub explanation: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BoosterRequestRecord {
    pub request: BoosterRequest,
    pub status: BoosterRequestStatus,
    pub support_quote: Option<ResourceAuthorizationQuote>,
    pub resolution: Option<BoosterResolution>,
    pub expectation_outcome: Option<BoosterExpectationOutcome>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProgramReputation {
    pub historical_prestige: u16,
    pub momentum: i16,
    pub donor_confidence: u16,
    pub institutional_reputation: u16,
    pub financial_consequence_points: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CoachAbilities {
    pub recruiting: u8,
    pub evaluation: u8,
    pub development: u8,
    pub offense: u8,
    pub defense: u8,
    pub game_management: u8,
    pub adaptability: u8,
    pub motivation_culture: u8,
    pub fundraising: u8,
    pub media_management: u8,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CoachProfile {
    pub schema_version: u16,
    pub id: String,
    pub current_program_id: Option<String>,
    pub abilities: CoachAbilities,
    pub reputation: u16,
    pub donor_reputation: u16,
    pub preferred_style: String,
    pub preferred_region: String,
    pub career_history: Vec<CoachCareerHistoryEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CoachCareerHistoryEntry {
    pub sequence: u32,
    pub program_id: String,
    pub start_season: Season,
    pub end_season: Option<Season>,
    pub contract_id: String,
    pub exit_reason: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CoachContractStatus {
    Offered,
    Active,
    Completed,
    Fired,
    Departed,
    BoughtOut,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CoachContract {
    pub schema_version: u16,
    pub id: String,
    pub coach_id: String,
    pub program_id: String,
    pub start_season: Season,
    pub term_years: u8,
    pub annual_salary_quote: QuotedMoney,
    pub buyout_quote: QuotedMoney,
    pub baseline_job_security: u16,
    pub expectations: Vec<AttachedExpectation>,
    pub resource_commitments: Vec<ResourceAuthorizationQuote>,
    pub status: CoachContractStatus,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SeasonOutcome {
    pub season: Season,
    pub wins: u16,
    pub losses: u16,
    pub postseason_round: u16,
    pub rivalry_wins: u16,
    pub rivalry_losses: u16,
    pub recruiting_score: u16,
    pub retention_score: u16,
    pub development_score: u16,
    pub conduct_score: u16,
    pub financial_efficiency: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EvaluationFactor {
    pub factor: String,
    pub contribution: i32,
    pub explanation: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct JobSecurityEvaluation {
    pub coach_id: String,
    pub program_id: String,
    pub season: Season,
    pub security_before: u16,
    pub security_after: u16,
    pub donor_confidence_before: u16,
    pub donor_confidence_after: u16,
    pub prestige_after: u16,
    pub momentum_after: i16,
    pub institution_fireable: bool,
    pub coach_fire_recommended: bool,
    pub factors: Vec<EvaluationFactor>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ExecutionEvaluation {
    pub program_id: String,
    pub coach_id: String,
    pub user_override: bool,
    pub base_plan_quality: u16,
    pub coach_execution_contribution: i32,
    pub override_contribution: i32,
    pub resulting_execution_quality: u16,
    pub factors: Vec<EvaluationFactor>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SeasonEvaluationRecord {
    pub season: Season,
    pub outcome: SeasonOutcome,
    pub base_plan_quality: u16,
    pub user_override: bool,
    pub security: JobSecurityEvaluation,
    pub execution: ExecutionEvaluation,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProgramHistoryRecord {
    pub sequence: u32,
    pub season: Season,
    pub day: Day,
    pub event: String,
    pub coach_id: Option<String>,
    pub counterparty_program_id: Option<String>,
    pub explanations: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProgramInstitution {
    pub schema_version: u16,
    pub id: String,
    pub region: String,
    pub preferred_style: String,
    pub head_coach_id: Option<String>,
    pub active_contract_id: Option<String>,
    pub reputation: ProgramReputation,
    pub facilities: BTreeMap<FacilityCategory, FacilityState>,
    pub projects: BTreeMap<String, FacilityProject>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub facility_maintenance: BTreeMap<String, FacilityMaintenanceRecord>,
    pub booster_requests: BTreeMap<String, BoosterRequestRecord>,
    pub coach_relationships: BTreeMap<String, u16>,
    pub external_resource_quotes: Vec<ResourceAuthorizationQuote>,
    pub season_evaluations: BTreeMap<Season, SeasonEvaluationRecord>,
    pub history: Vec<ProgramHistoryRecord>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct JobOpportunityInput {
    pub offer_id: String,
    pub coach_id: String,
    pub program_id: String,
    pub contract: CoachContract,
    pub resource_commitment: ResourceAuthorizationQuote,
    pub style_fit: u16,
    pub region_fit: u16,
    pub program_reputation_fit: u16,
    pub coach_interest: u16,
    pub cost_fit: u16,
    pub valid_through_day: Day,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum JobOfferStatus {
    Open,
    Accepted,
    Declined,
    Expired,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct JobOffer {
    pub schema_version: u16,
    pub id: String,
    pub coach_id: String,
    pub program_id: String,
    pub contract: CoachContract,
    pub resource_commitment: ResourceAuthorizationQuote,
    pub total_fit: u16,
    pub interest_probability_basis_points: u16,
    pub valid_through_day: Day,
    pub status: JobOfferStatus,
    pub factors: Vec<EvaluationFactor>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CarouselDecision {
    pub offer_id: String,
    pub accepted: bool,
    pub probability_basis_points: u16,
    pub deterministic_roll: u16,
    pub factors: Vec<EvaluationFactor>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ActionReceipt {
    pub action_json: String,
    pub action_digest: String,
    pub result_json: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProgramsProductionContext {
    pub initializer_version: String,
    pub source_save_id: String,
    pub source_world_revision: u64,
    pub source_basketball_revision: u64,
    pub source_world_digest: String,
    pub source_basketball_digest: String,
    pub payload_hash: String,
    pub season_id: String,
    pub season_year: Season,
    pub controlled_program_id: String,
    pub controlled_coach_id: Option<String>,
    pub mode: DynastyMode,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProgramsState {
    pub schema_version: u16,
    pub simulation_version: String,
    pub seed: u64,
    pub season: Season,
    pub day: Day,
    pub control: UserControl,
    pub programs: BTreeMap<String, ProgramInstitution>,
    pub coaches: BTreeMap<String, CoachProfile>,
    pub contracts: BTreeMap<String, CoachContract>,
    pub job_offers: BTreeMap<String, JobOffer>,
    pub coach_security: BTreeMap<String, u16>,
    pub action_receipts: BTreeMap<String, ActionReceipt>,
    pub production_context: Option<ProgramsProductionContext>,
}

impl ProgramsState {
    pub fn schema_version() -> u16 {
        PROGRAMS_SCHEMA_VERSION
    }
}
