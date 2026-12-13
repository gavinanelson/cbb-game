use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::{
    DefensiveSystem, DetailedGameResult, GameEvent, GameStrategy, OffensiveAction, OffensiveSystem,
    PacePreference, PlayerGameBoxScore, PlayerId, ProgramId, Scale100, ShotZone,
};

pub const LIVE_GAME_SCHEMA_VERSION: u16 = 1;
pub const ANALYTICS_SCHEMA_VERSION: u16 = 1;
pub const LIVE_GAME_SESSION_VERSION: &str = "live-game-session-v2";
pub const ANALYTICS_PACKAGE_VERSION: &str = "game-analytics-v1";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum GameExperienceMode {
    Instant,
    Watch,
    LiveCoach,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum GameCheckpoint {
    AfterPossession { possession_id: u16 },
    PeriodBreak { completed_period: u8 },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GameCommand {
    pub team_id: ProgramId,
    pub kind: GameCommandKind,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum GameCommandKind {
    Substitute {
        player_out_id: PlayerId,
        player_in_id: PlayerId,
    },
    SetTempo {
        pace: PacePreference,
    },
    SetOffensiveSystem {
        offense: OffensiveSystem,
    },
    SetOffensiveFocus {
        three_point_emphasis: Scale100,
        rim_pressure: Scale100,
    },
    SetDefensiveCoverage {
        defense: DefensiveSystem,
    },
    SetDefensivePressure {
        pressure: Scale100,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ScheduledGameCommand {
    pub schema_version: u16,
    pub sequence: u16,
    pub checkpoint: GameCheckpoint,
    pub command: GameCommand,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum LiveGameSessionStatus {
    Ready,
    AwaitingCommand,
    Complete,
    Cancelled,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LiveTeamState {
    pub program_id: ProgramId,
    pub points: u16,
    pub possessions: u16,
    pub current_period_fouls: u16,
    pub lineup: [PlayerId; 5],
    pub strategy: GameStrategy,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LivePlayerState {
    pub player_id: PlayerId,
    pub fatigue: u8,
    pub personal_fouls: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LiveGameStateSnapshot {
    pub schema_version: u16,
    pub period: u8,
    pub game_clock_seconds: u16,
    pub shot_clock_seconds: u8,
    pub possession_team_id: Option<ProgramId>,
    pub home: LiveTeamState,
    pub away: LiveTeamState,
    pub players: Vec<LivePlayerState>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LiveGameSessionSnapshot {
    pub schema_version: u16,
    pub session_version: String,
    pub session_id: String,
    pub mode: GameExperienceMode,
    pub status: LiveGameSessionStatus,
    pub revealed_event_count: u32,
    pub checkpoint: Option<GameCheckpoint>,
    pub state: LiveGameStateSnapshot,
    pub commands: Vec<ScheduledGameCommand>,
    pub snapshot_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LiveGameChunk {
    pub session: LiveGameSessionSnapshot,
    pub events: Vec<GameEvent>,
    pub final_result: Option<DetailedGameResult>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ShotChartFilter {
    pub team_id: Option<ProgramId>,
    pub player_id: Option<PlayerId>,
    pub action: Option<OffensiveAction>,
    pub zone: Option<ShotZone>,
    pub made: Option<bool>,
    pub lineup_contains: Vec<PlayerId>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ShotChartPoint {
    pub event_sequence: u32,
    pub possession_id: u16,
    pub team_id: ProgramId,
    pub player_id: PlayerId,
    pub action: OffensiveAction,
    pub zone: ShotZone,
    pub x_tenths: i16,
    pub y_tenths: i16,
    pub made: bool,
    pub points: u8,
    pub lineup: [PlayerId; 5],
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TeamAdvancedMetrics {
    pub program_id: ProgramId,
    pub possessions: u16,
    pub offensive_rating_milli: u32,
    pub defensive_rating_milli: u32,
    pub net_rating_milli: i32,
    pub effective_field_goal_permille: u16,
    pub true_shooting_permille: u16,
    pub turnover_rate_permille: u16,
    pub offensive_rebound_rate_permille: u16,
    pub free_throw_rate_permille: u16,
    pub assist_rate_permille: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlayerAdvancedMetrics {
    pub player_id: PlayerId,
    pub box_score: PlayerGameBoxScore,
    pub effective_field_goal_permille: u16,
    pub true_shooting_permille: u16,
    pub assist_turnover_ratio_milli: u32,
    pub plus_minus: i16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LineupStatistics {
    pub team_id: ProgramId,
    pub player_ids: [PlayerId; 5],
    pub seconds: u32,
    pub offensive_possessions: u16,
    pub defensive_possessions: u16,
    pub points_for: u16,
    pub points_against: u16,
    pub field_goals_attempted: u16,
    pub field_goals_made: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlayByPlayEntry {
    pub event_sequence: u32,
    pub period: u8,
    pub game_clock_seconds: u16,
    pub description: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GameRecap {
    pub winner_id: ProgramId,
    pub home_score: u16,
    pub away_score: u16,
    pub overtime_periods: u8,
    pub lead_changes: u16,
    pub largest_home_lead: i16,
    pub largest_away_lead: i16,
    pub top_scorer_id: PlayerId,
    pub top_scorer_points: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PostgameAnalyticsPackage {
    pub schema_version: u16,
    pub package_version: String,
    pub game_digest: String,
    pub teams: [TeamAdvancedMetrics; 2],
    pub players: Vec<PlayerAdvancedMetrics>,
    pub shot_chart: Vec<ShotChartPoint>,
    pub lineup_statistics: Vec<LineupStatistics>,
    pub play_by_play: Vec<PlayByPlayEntry>,
    pub recap: GameRecap,
    pub summary_counts: BTreeMap<String, u32>,
    pub package_digest: String,
}
