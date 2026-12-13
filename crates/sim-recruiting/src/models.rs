use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use sim_models::{PlayerId, ProgramId, SeasonId};

use crate::RECRUITING_SCHEMA_VERSION;

pub type Score = i32;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum RecruitingPool {
    HighSchool,
    TransferPortal,
    JuniorCollege,
    International,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct PoolProfile {
    pub cycle_length: u16,
    pub development_uncertainty: u16,
    pub initial_information_quality: u16,
    pub immediate_readiness_emphasis: u16,
}

impl RecruitingPool {
    pub const ALL: [Self; 4] = [
        Self::HighSchool,
        Self::TransferPortal,
        Self::JuniorCollege,
        Self::International,
    ];

    pub const fn profile(self) -> PoolProfile {
        match self {
            Self::HighSchool => PoolProfile {
                cycle_length: 100,
                development_uncertainty: 90,
                initial_information_quality: 35,
                immediate_readiness_emphasis: 35,
            },
            Self::TransferPortal => PoolProfile {
                cycle_length: 30,
                development_uncertainty: 25,
                initial_information_quality: 85,
                immediate_readiness_emphasis: 95,
            },
            Self::JuniorCollege => PoolProfile {
                cycle_length: 50,
                development_uncertainty: 50,
                initial_information_quality: 70,
                immediate_readiness_emphasis: 90,
            },
            Self::International => PoolProfile {
                cycle_length: 65,
                development_uncertainty: 75,
                initial_information_quality: 45,
                immediate_readiness_emphasis: 65,
            },
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum InterestDimension {
    Compensation,
    PlayingTime,
    StartingOpportunity,
    OffensiveRole,
    Winning,
    CoachRelationship,
    Development,
    Prestige,
    SystemFit,
    Location,
    Exposure,
    Stability,
    Academics,
    Teammates,
}

impl InterestDimension {
    pub const ALL: [Self; 14] = [
        Self::Compensation,
        Self::PlayingTime,
        Self::StartingOpportunity,
        Self::OffensiveRole,
        Self::Winning,
        Self::CoachRelationship,
        Self::Development,
        Self::Prestige,
        Self::SystemFit,
        Self::Location,
        Self::Exposure,
        Self::Stability,
        Self::Academics,
        Self::Teammates,
    ];
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InterestVector {
    pub compensation: Score,
    pub playing_time: Score,
    pub starting_opportunity: Score,
    pub offensive_role: Score,
    pub winning: Score,
    pub coach_relationship: Score,
    pub development: Score,
    pub prestige: Score,
    pub system_fit: Score,
    pub location: Score,
    pub exposure: Score,
    pub stability: Score,
    pub academics: Score,
    pub teammates: Score,
}

impl Default for InterestVector {
    fn default() -> Self {
        Self {
            compensation: 500,
            playing_time: 500,
            starting_opportunity: 500,
            offensive_role: 500,
            winning: 500,
            coach_relationship: 500,
            development: 500,
            prestige: 500,
            system_fit: 500,
            location: 500,
            exposure: 500,
            stability: 500,
            academics: 500,
            teammates: 500,
        }
    }
}

impl InterestVector {
    pub fn get(&self, dimension: InterestDimension) -> Score {
        match dimension {
            InterestDimension::Compensation => self.compensation,
            InterestDimension::PlayingTime => self.playing_time,
            InterestDimension::StartingOpportunity => self.starting_opportunity,
            InterestDimension::OffensiveRole => self.offensive_role,
            InterestDimension::Winning => self.winning,
            InterestDimension::CoachRelationship => self.coach_relationship,
            InterestDimension::Development => self.development,
            InterestDimension::Prestige => self.prestige,
            InterestDimension::SystemFit => self.system_fit,
            InterestDimension::Location => self.location,
            InterestDimension::Exposure => self.exposure,
            InterestDimension::Stability => self.stability,
            InterestDimension::Academics => self.academics,
            InterestDimension::Teammates => self.teammates,
        }
    }

    pub fn set(&mut self, dimension: InterestDimension, value: Score) {
        match dimension {
            InterestDimension::Compensation => self.compensation = value,
            InterestDimension::PlayingTime => self.playing_time = value,
            InterestDimension::StartingOpportunity => self.starting_opportunity = value,
            InterestDimension::OffensiveRole => self.offensive_role = value,
            InterestDimension::Winning => self.winning = value,
            InterestDimension::CoachRelationship => self.coach_relationship = value,
            InterestDimension::Development => self.development = value,
            InterestDimension::Prestige => self.prestige = value,
            InterestDimension::SystemFit => self.system_fit = value,
            InterestDimension::Location => self.location = value,
            InterestDimension::Exposure => self.exposure = value,
            InterestDimension::Stability => self.stability = value,
            InterestDimension::Academics => self.academics = value,
            InterestDimension::Teammates => self.teammates = value,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PriorityVector {
    pub compensation: u16,
    pub playing_time: u16,
    pub starting_opportunity: u16,
    pub offensive_role: u16,
    pub winning: u16,
    pub coach_relationship: u16,
    pub development: u16,
    pub prestige: u16,
    pub system_fit: u16,
    pub location: u16,
    pub exposure: u16,
    pub stability: u16,
    pub academics: u16,
    pub teammates: u16,
}

impl Default for PriorityVector {
    fn default() -> Self {
        Self {
            compensation: 50,
            playing_time: 50,
            starting_opportunity: 50,
            offensive_role: 50,
            winning: 50,
            coach_relationship: 50,
            development: 50,
            prestige: 50,
            system_fit: 50,
            location: 50,
            exposure: 50,
            stability: 50,
            academics: 50,
            teammates: 50,
        }
    }
}

impl PriorityVector {
    pub fn get(&self, dimension: InterestDimension) -> u16 {
        match dimension {
            InterestDimension::Compensation => self.compensation,
            InterestDimension::PlayingTime => self.playing_time,
            InterestDimension::StartingOpportunity => self.starting_opportunity,
            InterestDimension::OffensiveRole => self.offensive_role,
            InterestDimension::Winning => self.winning,
            InterestDimension::CoachRelationship => self.coach_relationship,
            InterestDimension::Development => self.development,
            InterestDimension::Prestige => self.prestige,
            InterestDimension::SystemFit => self.system_fit,
            InterestDimension::Location => self.location,
            InterestDimension::Exposure => self.exposure,
            InterestDimension::Stability => self.stability,
            InterestDimension::Academics => self.academics,
            InterestDimension::Teammates => self.teammates,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TalentProfile {
    pub current_ability: u16,
    pub potential: u16,
    pub physical_profile: u16,
    pub production: u16,
    pub competition: u16,
    pub immediate_readiness: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CompositeRanking {
    pub schema_version: u16,
    pub national_rank: u16,
    pub position_rank: u16,
    pub geographic_rank: u16,
    pub stars: u8,
    pub public_grade: u16,
    pub confidence: u16,
    pub last_updated_week: u16,
}

impl CompositeRanking {
    pub fn new(
        national_rank: u16,
        position_rank: u16,
        geographic_rank: u16,
        stars: u8,
        public_grade: u16,
    ) -> Self {
        Self {
            schema_version: RECRUITING_SCHEMA_VERSION,
            national_rank,
            position_rank,
            geographic_rank,
            stars,
            public_grade,
            confidence: 60,
            last_updated_week: 0,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Prospect {
    pub schema_version: u16,
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub canonical_player_id: Option<PlayerId>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub identity: Option<RecruitingProspectIdentity>,
    pub pool: RecruitingPool,
    pub position: String,
    pub origin_region: String,
    pub truth: TalentProfile,
    pub public_composite: CompositeRanking,
    pub priorities: PriorityVector,
    pub stability: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecruitingProspectIdentity {
    pub first_name: String,
    pub last_name: String,
    pub height_inches: u8,
    pub weight_pounds: u16,
    pub class_label: String,
    pub archetype: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ScoutingEvidence {
    Public,
    Film,
    Live,
    Data,
    Relationship,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ScoutedValue {
    pub estimate: u16,
    pub low: u16,
    pub high: u16,
    pub confidence: u16,
    pub last_updated_week: u16,
    pub evidence_type: ScoutingEvidence,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ScoutedTalentProfile {
    pub current_ability: ScoutedValue,
    pub potential: ScoutedValue,
    pub physical_profile: ScoutedValue,
    pub production: ScoutedValue,
    pub competition: ScoutedValue,
    pub immediate_readiness: ScoutedValue,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ScoutingExplanation {
    pub evaluator_skill: u16,
    pub sample_quality: u16,
    pub competition_translation: u16,
    pub access: u16,
    pub resulting_confidence: u16,
    pub range_width: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ScoutingReport {
    pub schema_version: u16,
    pub prospect_id: String,
    pub values: ScoutedTalentProfile,
    pub evidence: Vec<ScoutingEvidence>,
    pub explanation: ScoutingExplanation,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BoardPriority {
    Watch,
    Backup,
    Priority,
    MustHave,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BoardEntry {
    pub prospect_id: String,
    pub priority: BoardPriority,
    pub active: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub replacement_for: Option<String>,
    pub attention_this_week: u16,
    pub total_attention: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecruitingBoard {
    pub schema_version: u16,
    pub program_id: String,
    pub weekly_attention_budget: u16,
    pub visits_remaining: u16,
    pub entries: BTreeMap<String, BoardEntry>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum BuyoutTerm {
    None,
    RemainingPercent(u16),
    Fixed(u64),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CompensationOfferTerms {
    pub institutional_guarantee_annual: u64,
    pub collective_guarantee_annual: u64,
    pub estimated_independent_endorsement: u64,
    pub term_years: u8,
    pub buyout: BuyoutTerm,
    pub coach_change_protection: bool,
}

impl CompensationOfferTerms {
    pub fn guaranteed_annual(&self) -> u64 {
        self.institutional_guarantee_annual
            .saturating_add(self.collective_guarantee_annual)
    }

    pub fn presentation_annual(&self) -> u64 {
        self.guaranteed_annual()
            .saturating_add(self.estimated_independent_endorsement)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ExpectedRole {
    Reserve,
    Rotation,
    SixthPlayer,
    Starter,
    FeaturedStarter,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PromiseImportance {
    Supporting,
    Important,
    Central,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case", tag = "kind")]
pub enum PromiseKind {
    StartingRole { position: String },
    PlayingTime { minimum_minutes: u16 },
    DevelopmentPlan { focus: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case", tag = "status")]
pub enum PromiseStatus {
    Active,
    AtRisk { reason: String },
    Broken { reason: String },
    ResolvedHonestly { resolution: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecruitingPromise {
    pub id: String,
    pub importance: PromiseImportance,
    pub kind: PromiseKind,
    pub status: PromiseStatus,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecruitingOffer {
    pub schema_version: u16,
    pub program_id: String,
    pub roster_place: bool,
    pub funded_roster: bool,
    pub expected_role: ExpectedRole,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub court_role: Option<crate::CourtRole>,
    pub playing_time_low: u16,
    pub playing_time_high: u16,
    pub compensation: CompensationOfferTerms,
    pub promises: Vec<RecruitingPromise>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VisitOutcome {
    pub visit_id: String,
    pub week: u16,
    pub themes: Vec<InterestDimension>,
    pub presentation_quality: u16,
    pub coach_involvement: u16,
    pub impact: Score,
    pub confidence: u16,
    pub reasons: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ScheduledVisit {
    pub visit_id: String,
    pub scheduled_week: u16,
    pub themes: Vec<InterestDimension>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PitchCoach {
    HeadCoach,
    Assistant,
}

impl PitchCoach {
    pub fn specializes_in(&self, theme: InterestDimension) -> bool {
        use InterestDimension::*;
        match self {
            Self::HeadCoach => matches!(
                theme,
                CoachRelationship
                    | PlayingTime
                    | StartingOpportunity
                    | Compensation
                    | OffensiveRole
            ),
            Self::Assistant => matches!(theme, Development | SystemFit | Teammates | Academics),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecruitingPitch {
    pub week: u16,
    pub points: u16,
    pub coach: PitchCoach,
    pub theme: InterestDimension,
    pub impact: Score,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecruitingWeekChange {
    pub week: u16,
    pub previous_standing: u16,
    pub standing: u16,
    pub previous_score: Score,
    pub score: Score,
    pub previous_commitment: CommitmentState,
    pub commitment: CommitmentState,
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct PendingAttention {
    pub momentum: Score,
    pub relationship: Score,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProgramCourtship {
    // Older saves already applied their attention. Never infer a pending
    // increase from points spent or the last pitch on those saves.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) pending_attention: Option<PendingAttention>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_pitch: Option<RecruitingPitch>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_week: Option<Box<RecruitingWeekChange>>,
    // Preserve the four terms changed by the pending offer. Visits remain effective on withdrawal.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pre_offer_fit: Option<Box<InterestVector>>,
    pub program_id: String,
    pub fit: InterestVector,
    pub relationship: Score,
    pub visit_impact: Score,
    pub momentum: Score,
    pub teammate_influence: Score,
    pub risk_penalty: Score,
    pub trust: Score,
    pub offer: Option<RecruitingOffer>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub scheduled_visits: Vec<ScheduledVisit>,
    pub visits: Vec<VisitOutcome>,
    pub promises: Vec<RecruitingPromise>,
    pub broken_promise_impact: Score,
    pub coach_change_impact: Score,
}

impl ProgramCourtship {
    pub fn new(program_id: impl Into<String>, fit: InterestVector) -> Self {
        Self {
            program_id: program_id.into(),
            pending_attention: None,
            last_pitch: None,
            last_week: None,
            pre_offer_fit: None,
            fit,
            relationship: 0,
            visit_impact: 0,
            momentum: 0,
            teammate_influence: 0,
            risk_penalty: 0,
            trust: 0,
            offer: None,
            scheduled_visits: Vec::new(),
            visits: Vec::new(),
            promises: Vec::new(),
            broken_promise_impact: 0,
            coach_change_impact: 0,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InterestContribution {
    pub dimension: InterestDimension,
    pub priority_weight: u16,
    pub program_fit: Score,
    pub contribution: Score,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NamedContribution {
    pub factor: String,
    pub contribution: Score,
    pub explanation: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InterestEvaluation {
    pub program_id: String,
    pub dimensions: Vec<InterestContribution>,
    pub modifiers: Vec<NamedContribution>,
    pub total: Score,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct CommitmentReasonVector {
    pub compensation: u16,
    pub coach_relationship: u16,
    pub playing_time: u16,
    pub role: u16,
    pub prestige: u16,
    pub winning: u16,
    pub development: u16,
    pub location: u16,
    pub exposure: u16,
    pub teammates: u16,
    pub academics: u16,
    pub stability: u16,
}

impl CommitmentReasonVector {
    pub fn total(&self) -> u32 {
        u32::from(self.compensation)
            + u32::from(self.coach_relationship)
            + u32::from(self.playing_time)
            + u32::from(self.role)
            + u32::from(self.prestige)
            + u32::from(self.winning)
            + u32::from(self.development)
            + u32::from(self.location)
            + u32::from(self.exposure)
            + u32::from(self.teammates)
            + u32::from(self.academics)
            + u32::from(self.stability)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case", tag = "state")]
pub enum CommitmentState {
    Open,
    Interested {
        program_ids: Vec<String>,
    },
    TopGroup {
        program_ids: Vec<String>,
    },
    Finalist {
        program_ids: Vec<String>,
    },
    SoftVerbal {
        program_id: String,
        reasons: CommitmentReasonVector,
        security: Score,
        reopened: bool,
    },
    FirmVerbal {
        program_id: String,
        reasons: CommitmentReasonVector,
        security: Score,
        reopened: bool,
    },
    Signed {
        program_id: String,
        reasons: CommitmentReasonVector,
        signed_week: u16,
    },
    Enrolled {
        program_id: String,
        enrolled_season: u16,
    },
}

impl CommitmentState {
    pub fn committed_program(&self) -> Option<&str> {
        match self {
            Self::SoftVerbal { program_id, .. }
            | Self::FirmVerbal { program_id, .. }
            | Self::Signed { program_id, .. }
            | Self::Enrolled { program_id, .. } => Some(program_id),
            Self::Open
            | Self::Interested { .. }
            | Self::TopGroup { .. }
            | Self::Finalist { .. } => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CommitmentHistoryEntry {
    pub week: u16,
    pub from: String,
    pub to: String,
    pub explanations: Vec<NamedContribution>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProspectRecruitment {
    pub prospect: Prospect,
    pub scouting_reports: BTreeMap<String, ScoutingReport>,
    pub courtships: BTreeMap<String, ProgramCourtship>,
    pub commitment: CommitmentState,
    pub commitment_history: Vec<CommitmentHistoryEntry>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CommitmentLevel {
    Soft,
    Firm,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ConsiderationStage {
    Interested,
    TopGroup,
    Finalist,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SigningException {
    Release,
    CoachChange,
    FailedAdmission,
    EligibilityEvent,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ChallengeTrigger {
    WeeklyCheckpoint,
    MaterialOffer,
    DecisiveOffer,
    StrongVisit,
    BrokenPromise,
    CoachChange,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ChallengeOutcome {
    Blocked,
    Resisted,
    Reopened,
    DowngradedToSoft,
    Flipped,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FlipDecision {
    pub prospect_id: String,
    pub incumbent_program_id: String,
    pub challenger_program_id: String,
    pub outcome: ChallengeOutcome,
    pub incumbent_utility: Score,
    pub challenger_utility: Score,
    pub flip_pressure: Score,
    pub threshold: Score,
    pub explanations: Vec<NamedContribution>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecruitingAuditEvent {
    pub week: u16,
    pub event: String,
    pub prospect_id: Option<String>,
    pub program_id: Option<String>,
    pub explanations: Vec<NamedContribution>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecruitingCycleContext {
    pub season_id: SeasonId,
    pub season_year: u16,
    pub user_program_id: ProgramId,
    pub anchor_day: u16,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub offseason_end_day: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub legacy_resume_week: Option<u16>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub offenses: BTreeMap<String, sim_models::OffensiveSystem>,
    #[serde(default)]
    pub projected_vacancies: BTreeMap<String, u8>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecruitingState {
    pub schema_version: u16,
    pub simulation_version: String,
    pub cycle_id: String,
    pub seed: u64,
    #[serde(default, skip_serializing_if = "is_zero_revision")]
    pub revision: u64,
    pub week: u16,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub production_context: Option<RecruitingCycleContext>,
    pub prospects: BTreeMap<String, ProspectRecruitment>,
    pub boards: BTreeMap<String, RecruitingBoard>,
    pub audit: Vec<RecruitingAuditEvent>,
}

const fn is_zero_revision(revision: &u64) -> bool {
    *revision == 0
}
