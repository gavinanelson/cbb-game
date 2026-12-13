use serde::{Deserialize, Deserializer, Serialize};
use sim_models::{
    PlayerAttributes, PlayerId, PlayerPersonality, PlayerTendencies, Rating, Scale100,
};
use thiserror::Error;

use crate::DEVELOPMENT_SCHEMA_VERSION;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(transparent)]
pub struct Score(u16);

impl Score {
    pub const MAX: u16 = 1_000;

    pub fn new(value: u16) -> Result<Self, DevelopmentError> {
        if value > Self::MAX {
            return Err(DevelopmentError::OutOfRange("score", i32::from(value)));
        }
        Ok(Self(value))
    }

    #[must_use]
    pub const fn value(self) -> u16 {
        self.0
    }

    #[must_use]
    pub fn adjusted(self, delta: i32) -> Self {
        Self((i32::from(self.0) + delta).clamp(0, i32::from(Self::MAX)) as u16)
    }
}

impl<'de> Deserialize<'de> for Score {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        let value = u16::deserialize(deserializer)?;
        Self::new(value).map_err(serde::de::Error::custom)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExplanationFactor {
    pub code: String,
    pub impact: i16,
    pub summary: String,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PairKey {
    pub first: PlayerId,
    pub second: PlayerId,
}

impl PairKey {
    pub fn new(first: PlayerId, second: PlayerId) -> Result<Self, DevelopmentError> {
        if first == second {
            return Err(DevelopmentError::InvalidPair);
        }
        if first < second {
            Ok(Self { first, second })
        } else {
            Ok(Self {
                first: second,
                second: first,
            })
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PairFamiliarity {
    pub schema_version: u16,
    pub pair: PairKey,
    pub shared_possessions: u32,
    pub shared_practices: u16,
    pub shared_seasons: u8,
    pub tactical_familiarity: Score,
    pub role_compatibility: Score,
    pub personal_affinity: Score,
    pub communication_trust: Score,
    pub familiarity: Score,
    pub explanations: Vec<ExplanationFactor>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum LeadershipStyle {
    VocalOrganizer,
    QuietExampleSetter,
    EmotionalStabilizer,
    CompetitiveEnforcer,
    SocialConnector,
    TacticalCommunicator,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LeadershipProfile {
    pub player_id: PlayerId,
    pub style: LeadershipStyle,
    pub influence: Score,
    pub presence: Scale100,
    pub team_orientation: Scale100,
    pub role_satisfaction: Score,
    pub alpha_status: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LeadershipContext {
    pub team_success: Score,
    pub usage_conflict: Score,
    pub recent_adversity: Score,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LeadershipAssessment {
    pub schema_version: u16,
    pub organization: Score,
    pub emotional_stability: Score,
    pub conflict_recovery: Score,
    pub late_game_composure: Score,
    pub alpha_tension_risk: Score,
    pub explanations: Vec<ExplanationFactor>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChemistryContext {
    pub players: [PlayerId; 5],
    pub pair_familiarity: Vec<PairFamiliarity>,
    pub system_familiarity: Score,
    pub role_clarity: Score,
    pub usage_compatibility: Score,
    pub defensive_communication: Score,
    pub current_morale: Score,
    pub coach_trust: Score,
    pub leadership: LeadershipAssessment,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChemistryEffects {
    pub turnover_risk_basis_points: i16,
    pub off_ball_timing_basis_points: i16,
    pub help_rotation_basis_points: i16,
    pub switching_basis_points: i16,
    pub transition_organization_basis_points: i16,
    pub late_game_composure_basis_points: i16,
}

impl ChemistryEffects {
    pub const MAX_ABSOLUTE_EFFECT_BASIS_POINTS: i16 = 250;

    pub fn validate(&self) -> Result<(), DevelopmentError> {
        let values = [
            self.turnover_risk_basis_points,
            self.off_ball_timing_basis_points,
            self.help_rotation_basis_points,
            self.switching_basis_points,
            self.transition_organization_basis_points,
            self.late_game_composure_basis_points,
        ];
        if values
            .iter()
            .any(|value| value.abs() > Self::MAX_ABSOLUTE_EFFECT_BASIS_POINTS)
        {
            return Err(DevelopmentError::ChemistryEffectTooLarge);
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LineupChemistry {
    pub schema_version: u16,
    pub players: [PlayerId; 5],
    pub chemistry: Score,
    pub weighted_pair_familiarity: Score,
    pub effects: ChemistryEffects,
    pub explanations: Vec<ExplanationFactor>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PromiseKind {
    StartingRole,
    PlayingTime,
    OffensiveUsage,
    DevelopmentFocus,
    PositionRole,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PromiseStatus {
    PendingSample,
    OnTrack,
    AtRisk,
    Broken,
    Fulfilled,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RolePromise {
    pub promise_id: String,
    pub kind: PromiseKind,
    pub expected_minimum: Score,
    pub observed: Score,
    pub minimum_sample: u16,
    pub current_sample: u16,
    pub importance: Score,
    pub status: PromiseStatus,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MoraleState {
    pub schema_version: u16,
    pub player_id: PlayerId,
    pub morale: Score,
    pub coach_trust: Score,
    pub role_satisfaction: Score,
    pub team_outlook: Score,
    pub teammate_connection: Score,
    pub agreement_satisfaction: Score,
    pub draft_outlook: Score,
    pub location_fit: Score,
    pub portal_risk: Score,
    pub explanations: Vec<ExplanationFactor>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum InteractionTopic {
    RoutineCheckIn,
    Role,
    Promise,
    Transfer,
    Leadership,
    Academics,
    Discipline,
    InjuryRecovery,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PassiveInteraction {
    pub topic: InteractionTopic,
    pub trust_change: i16,
    pub morale_change: i16,
    pub explanation: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DecisionKind {
    RolePromiseAtRisk,
    TransferWarning,
    LeadershipDispute,
    AcademicEligibility,
    DisciplineResponse,
    InjuryReturn,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ActionableDecision {
    pub decision_id: String,
    pub player_id: PlayerId,
    pub kind: DecisionKind,
    pub urgency: Score,
    pub causes: Vec<ExplanationFactor>,
    pub available_actions: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AcademicState {
    pub standing: Score,
    pub support_level: Score,
    pub eligibility_risk: Score,
    pub eligible: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DisciplineState {
    pub conduct: Score,
    pub incident_risk: Score,
    pub active_suspension_games: u8,
    pub incident_count: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InjuryState {
    pub body_area: String,
    pub severity: u8,
    pub days_remaining: u16,
    pub medical_confidence: Score,
    pub recurrence_risk: Score,
    pub playing_through: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AvailabilityState {
    pub short_term_fatigue: Score,
    pub long_term_workload: Score,
    pub injury: Option<InjuryState>,
    pub available: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PeopleCheckpointInput {
    pub schema_version: u16,
    pub save_seed: String,
    pub season_id: String,
    pub checkpoint_id: String,
    pub state: MoraleState,
    pub promises: Vec<RolePromise>,
    pub team_success: Score,
    pub individual_performance: Score,
    pub recent_role: Score,
    pub relationship_events: Vec<ExplanationFactor>,
    pub leadership_tension: Score,
    pub academics: AcademicState,
    pub discipline: DisciplineState,
    pub availability: AvailabilityState,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PeopleCheckpointResult {
    pub schema_version: u16,
    pub state: MoraleState,
    pub promises: Vec<RolePromise>,
    pub passive_interactions: Vec<PassiveInteraction>,
    pub inbox: Vec<ActionableDecision>,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SkillFocus {
    Finishing,
    Midrange,
    ThreePoint,
    BallHandling,
    Passing,
    PerimeterDefense,
    InteriorDefense,
    OffensiveRebounding,
    DefensiveRebounding,
    Athleticism,
    Strength,
    Stamina,
    BasketballIq,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TendencyFocus {
    MoreThreePointAttempts,
    FewerThreePointAttempts,
    MorePassing,
    LessMidrange,
    MoreRimPressure,
    LessDefensiveAggression,
    MoreTransition,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TrainingPlan {
    pub skill_focus: Option<SkillFocus>,
    pub tendency_focus: Option<TendencyFocus>,
    pub intensity: Score,
    pub conditioning_emphasis: Score,
    pub recovery_emphasis: Score,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PotentialProfile {
    pub true_ceiling: u8,
    pub staff_range: [u8; 2],
    pub confidence: Score,
    pub late_bloomer: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DevelopmentPlayer {
    pub schema_version: u16,
    pub player_id: PlayerId,
    pub age: u8,
    pub attributes: PlayerAttributes,
    pub tendencies: PlayerTendencies,
    pub personality: PlayerPersonality,
    pub potential: PotentialProfile,
    pub availability: AvailabilityState,
    pub academics: AcademicState,
    pub discipline: DisciplineState,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DevelopmentCheckpointInput {
    pub schema_version: u16,
    pub save_seed: String,
    pub season_id: String,
    pub checkpoint_id: String,
    pub player: DevelopmentPlayer,
    pub plan: TrainingPlan,
    pub coach_development: Rating,
    pub practice_quality: Score,
    pub facility_quality: Score,
    pub game_experience: Score,
    pub morale: Score,
    pub coach_trust: Score,
    pub days: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DevelopmentDelta {
    pub field: String,
    pub before: u8,
    pub after: u8,
    pub reason: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DevelopmentCheckpointResult {
    pub schema_version: u16,
    pub player: DevelopmentPlayer,
    pub deltas: Vec<DevelopmentDelta>,
    pub explanations: Vec<ExplanationFactor>,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RecoveryCheckpointInput {
    pub schema_version: u16,
    pub save_seed: String,
    pub player_id: PlayerId,
    pub checkpoint_id: String,
    pub days: u16,
    pub minutes_load: Score,
    pub travel_load: Score,
    pub recovery_emphasis: Score,
    pub sports_medicine: Score,
    pub academic_load: Score,
    pub academic_support: Score,
    pub team_culture: Score,
    pub availability: AvailabilityState,
    pub academics: AcademicState,
    pub discipline: DisciplineState,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RecoveryCheckpointResult {
    pub schema_version: u16,
    pub availability: AvailabilityState,
    pub academics: AcademicState,
    pub discipline: DisciplineState,
    pub decisions: Vec<ActionableDecision>,
    pub explanations: Vec<ExplanationFactor>,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProductionProjection {
    pub minutes_per_game: u8,
    pub usage: u8,
    pub scoring_efficiency: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GeneratedFreshman {
    pub schema_version: u16,
    pub player_id: PlayerId,
    pub attributes: PlayerAttributes,
    pub tendencies: PlayerTendencies,
    pub overall: u8,
    pub potential_ceiling: u8,
    pub production_projection: ProductionProjection,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FreshmanClassInput {
    pub schema_version: u16,
    pub save_seed: String,
    pub class_id: String,
    pub size: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FreshmanClass {
    pub schema_version: u16,
    pub players: Vec<GeneratedFreshman>,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ScoutedAttribute {
    pub attribute: String,
    pub estimated_range: [u8; 2],
    pub confidence: Score,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DevelopmentScoutingReport {
    pub schema_version: u16,
    pub player_id: PlayerId,
    pub evaluation_sequence: u16,
    pub attributes: Vec<ScoutedAttribute>,
    pub potential_range: [u8; 2],
    pub overall_confidence: Score,
    pub truth_digest: String,
    pub report_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ScoutingRequest {
    pub schema_version: u16,
    pub save_seed: String,
    pub report_id: String,
    pub truth: GeneratedFreshman,
    pub evaluator_skill: Score,
    pub film_quality: Score,
    pub competition_translation: Score,
    pub prior_evaluations: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ThreePointProjection {
    pub attempts_per_100_possessions: u16,
    pub make_percentage_permille: u16,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum DevelopmentError {
    #[error("{0} value {1} is outside its supported range")]
    OutOfRange(&'static str, i32),
    #[error("pair familiarity requires two distinct players")]
    InvalidPair,
    #[error("unsupported schema version {0}")]
    UnsupportedSchema(u16),
    #[error("development input is invalid: {0}")]
    InvalidInput(String),
    #[error("chemistry effect exceeds the narrower-than-talent bound")]
    ChemistryEffectTooLarge,
    #[error("serialization failed: {0}")]
    Serialization(String),
}

pub(crate) fn validate_schema(schema_version: u16) -> Result<(), DevelopmentError> {
    if schema_version == DEVELOPMENT_SCHEMA_VERSION {
        Ok(())
    } else {
        Err(DevelopmentError::UnsupportedSchema(schema_version))
    }
}

pub(crate) fn validate_text(value: &str, field: &'static str) -> Result<(), DevelopmentError> {
    if value.trim().is_empty() || value.len() > 160 {
        Err(DevelopmentError::InvalidInput(format!(
            "{field} must contain 1-160 characters"
        )))
    } else {
        Ok(())
    }
}

pub(crate) fn validate_explanations(
    explanations: &[ExplanationFactor],
) -> Result<(), DevelopmentError> {
    if explanations.len() > 24
        || explanations.iter().any(|factor| {
            factor.code.trim().is_empty()
                || factor.summary.trim().is_empty()
                || factor.code.len() > 80
                || factor.summary.len() > 240
                || factor.impact.abs() > 1_000
        })
    {
        return Err(DevelopmentError::InvalidInput(
            "explanation vector exceeds count, text, or impact bounds".to_owned(),
        ));
    }
    Ok(())
}
