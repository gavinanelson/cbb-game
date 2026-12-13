use serde::{Deserialize, Deserializer, Serialize};
use sim_models::{CoachId, ConferenceId, GameId, PlayerId, ProgramId, RulesetId, SeasonId};
use thiserror::Error;

use crate::POSTSEASON_SCHEMA_VERSION;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(transparent)]
pub struct Score(u16);

impl Score {
    pub const MAX: u16 = 1_000;

    pub fn new(value: u16) -> Result<Self, PostseasonError> {
        if value > Self::MAX {
            return Err(PostseasonError::OutOfRange("score", i64::from(value)));
        }
        Ok(Self(value))
    }

    #[must_use]
    pub const fn value(self) -> u16 {
        self.0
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

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TeamResume {
    pub program_id: ProgramId,
    pub conference_id: ConferenceId,
    pub wins: u16,
    pub losses: u16,
    pub adjusted_efficiency: Score,
    pub strength_of_schedule: Score,
    pub quality_wins: Score,
    pub bad_losses: Score,
    pub road_neutral_performance: Score,
    pub conference_performance: Score,
    pub availability_context: Score,
    pub eligible: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ConferenceAutoBid {
    pub conference_id: ConferenceId,
    pub champion_id: ProgramId,
    pub source_fact_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CommitteeCriteria {
    pub adjusted_efficiency_weight: u16,
    pub strength_of_schedule_weight: u16,
    pub quality_wins_weight: u16,
    pub bad_losses_weight: u16,
    pub road_neutral_weight: u16,
    pub conference_performance_weight: u16,
    pub availability_context_weight: u16,
    pub include_availability_context: bool,
}

impl CommitteeCriteria {
    #[must_use]
    pub const fn weight_total(&self) -> u32 {
        self.adjusted_efficiency_weight as u32
            + self.strength_of_schedule_weight as u32
            + self.quality_wins_weight as u32
            + self.bad_losses_weight as u32
            + self.road_neutral_weight as u32
            + self.conference_performance_weight as u32
            + self.availability_context_weight as u32
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SelectionInput {
    pub schema_version: u16,
    pub save_seed: String,
    pub season_id: SeasonId,
    pub national_field_size: u16,
    pub secondary_field_size: u16,
    pub criteria: CommitteeCriteria,
    pub resumes: Vec<TeamResume>,
    pub automatic_bids: Vec<ConferenceAutoBid>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SelectionStatus {
    AutomaticBid,
    AtLarge,
    Secondary,
    Out,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SelectionDecision {
    pub program_id: ProgramId,
    pub conference_id: ConferenceId,
    pub status: SelectionStatus,
    pub resume_rating: Score,
    pub committee_rank: u16,
    pub explanations: Vec<ExplanationFactor>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SelectionSnapshot {
    pub schema_version: u16,
    pub season_id: SeasonId,
    pub criteria: CommitteeCriteria,
    pub source_resumes: Vec<TeamResume>,
    pub automatic_bids: Vec<ConferenceAutoBid>,
    pub decisions: Vec<SelectionDecision>,
    pub national_field: Vec<ProgramId>,
    pub secondary_field: Vec<ProgramId>,
    pub last_four_in: Vec<ProgramId>,
    pub first_four_out: Vec<ProgramId>,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Region {
    East,
    West,
    South,
    Midwest,
}

impl Region {
    pub const ALL: [Self; 4] = [Self::East, Self::West, Self::South, Self::Midwest];
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SeededTeam {
    pub program_id: ProgramId,
    pub conference_id: ConferenceId,
    pub qualification: SelectionStatus,
    pub overall_rank: u16,
    pub seed_line: u8,
    pub region: Region,
    pub preliminary_group: Option<u8>,
    pub resume_rating: Score,
    pub seed_explanations: Vec<ExplanationFactor>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TournamentKind {
    National,
    Secondary,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TournamentRound {
    FirstFour,
    RoundOf64,
    RoundOf32,
    Sweet16,
    Elite8,
    FinalFour,
    Championship,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "source", content = "value")]
pub enum SlotSource {
    Team(ProgramId),
    Winner(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TournamentGameResult {
    pub game_id: String,
    pub winner_id: ProgramId,
    pub loser_id: ProgramId,
    pub winner_score: u16,
    pub loser_score: u16,
    pub source_game_id: GameId,
    pub fact_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BracketGame {
    pub game_id: String,
    pub round: TournamentRound,
    pub ordinal: u16,
    pub region: Option<Region>,
    pub sources: [SlotSource; 2],
    pub result: Option<TournamentGameResult>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TournamentStatus {
    Seeded,
    InProgress,
    Complete,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PostseasonBracket {
    pub schema_version: u16,
    pub bracket_id: String,
    pub season_id: SeasonId,
    pub kind: TournamentKind,
    pub entrants: Vec<SeededTeam>,
    pub games: Vec<BracketGame>,
    pub status: TournamentStatus,
    pub champion_id: Option<ProgramId>,
    pub placement_explanations: Vec<ExplanationFactor>,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "entityType", content = "entityId")]
pub enum HistoricalEntity {
    Program(ProgramId),
    Player(PlayerId),
    Coach(CoachId),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AwardKind {
    NationalPlayerOfYear,
    FreshmanOfYear,
    DefensivePlayerOfYear,
    CoachOfYear,
    AllAmericaFirstTeam,
    AllAmericaSecondTeam,
    AllAmericaThirdTeam,
    ConferencePlayerOfYear,
    ConferenceFreshmanOfYear,
    ConferenceDefensivePlayerOfYear,
    AllConferenceFirstTeam,
    AllConferenceSecondTeam,
    TournamentMostOutstandingPlayer,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AwardCandidate {
    pub subject: HistoricalEntity,
    pub production: Score,
    pub efficiency: Score,
    pub team_success: Score,
    pub role: Score,
    pub defense: Score,
    pub reputation: Score,
    pub eligible_freshman: bool,
    pub supporting_fact_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AwardBallot {
    pub award_id: String,
    pub kind: AwardKind,
    pub winner_count: u8,
    pub candidates: Vec<AwardCandidate>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AwardResult {
    pub award_id: String,
    pub kind: AwardKind,
    pub place: u8,
    pub winner: HistoricalEntity,
    pub vote_score: Score,
    pub explanations: Vec<ExplanationFactor>,
    pub supporting_fact_ids: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FactKind {
    GameResult,
    ConferenceChampion,
    TournamentChampion,
    Award,
    Record,
    Ranking,
    Milestone,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StoredFact {
    pub fact_id: String,
    pub season_id: SeasonId,
    pub kind: FactKind,
    pub subjects: Vec<HistoricalEntity>,
    pub numeric_value: Option<i64>,
    pub summary: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RecordScope {
    SingleGame,
    Season,
    Career,
    Program,
    Conference,
    National,
    Coaching,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RecordCandidate {
    pub record_id: String,
    pub category: String,
    pub scope: RecordScope,
    pub holder: HistoricalEntity,
    pub value: i64,
    pub higher_is_better: bool,
    pub source_fact_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RecordEntry {
    pub record_id: String,
    pub category: String,
    pub scope: RecordScope,
    pub holder: HistoricalEntity,
    pub value: i64,
    pub higher_is_better: bool,
    pub source_fact_id: String,
    pub season_id: SeasonId,
    pub ruleset_id: RulesetId,
    pub era: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewsClaim {
    pub text: String,
    pub supporting_fact_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewsItem {
    pub news_id: String,
    pub season_id: SeasonId,
    pub headline: String,
    pub claims: Vec<NewsClaim>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ArchivedGameResult {
    pub game_id: GameId,
    pub home_program_id: ProgramId,
    pub away_program_id: ProgramId,
    pub home_score: u16,
    pub away_score: u16,
    pub source_fact_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProgramSeasonAggregate {
    pub program_id: ProgramId,
    pub wins: u16,
    pub losses: u16,
    pub points_for: u32,
    pub points_against: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SeasonArchiveInput {
    pub schema_version: u16,
    pub season_id: SeasonId,
    pub season_year: u16,
    pub ruleset_id: RulesetId,
    pub era: String,
    pub game_results: Vec<ArchivedGameResult>,
    pub expected_aggregates: Vec<ProgramSeasonAggregate>,
    pub selection: SelectionSnapshot,
    pub national_bracket: PostseasonBracket,
    pub secondary_bracket: PostseasonBracket,
    pub awards: Vec<AwardResult>,
    pub record_candidates: Vec<RecordCandidate>,
    pub facts: Vec<StoredFact>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SeasonArchive {
    pub schema_version: u16,
    pub season_id: SeasonId,
    pub season_year: u16,
    pub ruleset_id: RulesetId,
    pub era: String,
    pub game_results: Vec<ArchivedGameResult>,
    pub aggregates: Vec<ProgramSeasonAggregate>,
    pub selection: SelectionSnapshot,
    pub national_bracket: PostseasonBracket,
    pub secondary_bracket: PostseasonBracket,
    pub awards: Vec<AwardResult>,
    pub records: Vec<RecordEntry>,
    pub facts: Vec<StoredFact>,
    pub news: Vec<NewsItem>,
    pub source_digest: String,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProgramHistoryAggregate {
    pub program_id: ProgramId,
    pub seasons: u16,
    pub wins: u32,
    pub losses: u32,
    pub national_titles: u16,
    pub secondary_titles: u16,
    pub award_count: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HistoryStore {
    pub schema_version: u16,
    pub archives: Vec<SeasonArchive>,
    pub records: Vec<RecordEntry>,
    pub program_index: Vec<ProgramHistoryAggregate>,
    pub authoritative_digest: String,
}

impl Default for HistoryStore {
    fn default() -> Self {
        Self {
            schema_version: POSTSEASON_SCHEMA_VERSION,
            archives: Vec::new(),
            records: Vec::new(),
            program_index: Vec::new(),
            authoritative_digest: String::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SeasonRollover {
    pub schema_version: u16,
    pub next_season_id: SeasonId,
    pub next_season_year: u16,
    pub archived_season_count: u16,
    pub defending_national_champion: ProgramId,
    pub defending_secondary_champion: ProgramId,
    pub history_digest: String,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HistoryQuery {
    pub entity: Option<HistoricalEntity>,
    pub season_id: Option<SeasonId>,
    pub award_kind: Option<AwardKind>,
    pub record_scope: Option<RecordScope>,
    pub text: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum HistoryHitKind {
    Season,
    Award,
    Record,
    Game,
    News,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HistoryHit {
    pub kind: HistoryHitKind,
    pub season_id: SeasonId,
    pub reference_id: String,
    pub summary: String,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum PostseasonError {
    #[error("{0} value {1} is outside its supported range")]
    OutOfRange(&'static str, i64),
    #[error("unsupported postseason schema version {0}")]
    UnsupportedSchema(u16),
    #[error("invalid postseason input: {0}")]
    InvalidInput(String),
    #[error("selection field cannot be completed: {0}")]
    IncompleteField(String),
    #[error("bracket invariant failed: {0}")]
    InvalidBracket(String),
    #[error("tournament result conflict: {0}")]
    ResultConflict(String),
    #[error("archive reconciliation failed: {0}")]
    Reconciliation(String),
    #[error("duplicate archive conflicts with stored season {0}")]
    ConflictingArchive(String),
    #[error("serialization failed: {0}")]
    Serialization(String),
}

pub(crate) fn validate_schema(schema_version: u16) -> Result<(), PostseasonError> {
    if schema_version == POSTSEASON_SCHEMA_VERSION {
        Ok(())
    } else {
        Err(PostseasonError::UnsupportedSchema(schema_version))
    }
}

pub(crate) fn validate_text(
    value: &str,
    field: &'static str,
    max: usize,
) -> Result<(), PostseasonError> {
    if value.trim().is_empty() || value.len() > max {
        Err(PostseasonError::InvalidInput(format!(
            "{field} must contain 1-{max} characters"
        )))
    } else {
        Ok(())
    }
}

pub(crate) fn validate_explanations(
    explanations: &[ExplanationFactor],
) -> Result<(), PostseasonError> {
    if explanations.is_empty()
        || explanations.len() > 16
        || explanations.iter().any(|factor| {
            factor.code.trim().is_empty()
                || factor.code.len() > 80
                || factor.summary.trim().is_empty()
                || factor.summary.len() > 240
                || factor.impact.abs() > 1_000
        })
    {
        Err(PostseasonError::InvalidInput(
            "explanations violate count, text, or impact bounds".to_owned(),
        ))
    } else {
        Ok(())
    }
}

pub(crate) fn digest(value: &impl Serialize) -> Result<String, PostseasonError> {
    let bytes = serde_json::to_vec(value)
        .map_err(|error| PostseasonError::Serialization(error.to_string()))?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}
