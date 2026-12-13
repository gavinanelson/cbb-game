mod basketball;
mod game;
mod ids;
mod live;
mod rotation;
mod season;
pub use rotation::{RotationCoaching, RotationGroup, RotationGroupKind, RotationPriority};
mod tournament;
mod world;

use serde::{Deserialize, Serialize};
use thiserror::Error;

pub use basketball::{
    Availability, BASKETBALL_GENERATOR_VERSION, BASKETBALL_SCHEMA_VERSION, BasketballModelError,
    BasketballNewcomerRecord, BasketballNewcomerSource, BasketballRecruitingPool,
    BasketballSnapshot, COACH_SCHEMA_VERSION, ClassYear, Coach, CoachAttributes, DefensiveSystem,
    DominantHand, EligibilityStatus, Injury, InjuryBodyArea, OffensiveSystem,
    PLAYER_SCHEMA_VERSION, PacePreference, PersonalityArchetype, Player, PlayerAttributes,
    PlayerEligibility, PlayerHealth, PlayerIdentity, PlayerMeasurements, PlayerPersonality,
    PlayerPositions, PlayerTendencies, Position, PositionMinutes, ProgramRoster,
    ROSTER_SCHEMA_VERSION, ROTATION_SCHEMA_VERSION, Rating, RotationAssignment, RotationPlan,
    Scale100, SkillArchetype,
};
pub use game::{
    DETAILED_GAME_SCHEMA_VERSION, DetailedGameInput, DetailedGameModelError, DetailedGameResult,
    DetailedTeamBoxScore, GAME_ENGINE_VERSION, GameEvent, GameEventKind, GamePlayerInput,
    GameStrategy, GameTeamInput, LEGACY_GAME_ENGINE_VERSION, OffensiveAction, PlayerGameBoxScore,
    ShotZone, TurnoverType,
};
pub use ids::{
    ArenaId, BracketId, CoachId, ConferenceId, GameId, PlayerId, ProgramId, RivalryId, RulesetId,
    SaveId, SeasonId, StableIdError,
};
pub use live::{
    ANALYTICS_PACKAGE_VERSION, ANALYTICS_SCHEMA_VERSION, GameCheckpoint, GameCommand,
    GameCommandKind, GameExperienceMode, GameRecap, LIVE_GAME_SCHEMA_VERSION,
    LIVE_GAME_SESSION_VERSION, LineupStatistics, LiveGameChunk, LiveGameSessionSnapshot,
    LiveGameSessionStatus, LiveGameStateSnapshot, LivePlayerState, LiveTeamState, PlayByPlayEntry,
    PlayerAdvancedMetrics, PostgameAnalyticsPackage, ScheduledGameCommand, ShotChartFilter,
    ShotChartPoint, TeamAdvancedMetrics,
};
pub use season::{
    BRACKET_SCHEMA_VERSION, BracketEntrant, BracketGame, BracketKind, BracketStatus,
    CONFERENCE_FORMAT_SCHEMA_VERSION, ConferenceFormat, ConferenceTournamentFormat, GameResult,
    GameStatus, PollKind, RANKINGS_SCHEMA_VERSION, RankingEntry, RankingsSnapshot,
    SCHEDULE_SCHEMA_VERSION, SEASON_GENERATOR_VERSION, SEASON_SCHEMA_VERSION,
    STANDINGS_SCHEMA_VERSION, ScheduleSnapshot, ScheduledGame, SeasonModelError, SeasonSnapshot,
    StandingEntry, StandingsSnapshot, TournamentBracket, VenueType,
};
pub use tournament::{conference_eligible, division_one_rounds, division_one_tournament};
pub use world::{
    ArenaIdentity, CALENDAR_SCHEMA_VERSION, CalendarAdvance, CalendarState, ConferenceIdentity,
    DEFAULT_RULESET_VERSION, GameRules, ProgramIdentity, RNG_VERSION, RULESET_SCHEMA_VERSION,
    RivalryIdentity, RosterRules, RulesetSnapshot, SchedulingRules, SeasonPhase, SeasonPhaseStart,
    UNIVERSE_GENERATOR_VERSION, UNIVERSE_SCHEMA_VERSION, UniverseSnapshot, WORLD_SCHEMA_VERSION,
    WorldModelError, WorldSnapshot, canonical_seed, default_ruleset_v1, parse_canonical_seed,
};

pub const CONTRACT_VERSION: u16 = 1;
pub const SIMULATION_VERSION: &str = "0.1.0";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TeamInput {
    pub id: String,
    pub name: String,
    pub strength: u8,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GameInput {
    pub game_id: String,
    pub season_id: String,
    pub scheduled_possessions: u16,
    pub home: TeamInput,
    pub away: TeamInput,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SimulateGameRequest {
    pub contract_version: u16,
    pub request_id: String,
    pub save_seed: String,
    pub game: GameInput,
}

impl SimulateGameRequest {
    pub fn validate(&self) -> Result<u64, ModelError> {
        if self.contract_version != CONTRACT_VERSION {
            return Err(ModelError::UnsupportedContractVersion(
                self.contract_version,
            ));
        }
        if !valid_boundary_id(&self.request_id, 128) {
            return Err(ModelError::InvalidRequestId);
        }
        if !valid_boundary_id(&self.game.game_id, 128)
            || !valid_boundary_id(&self.game.season_id, 64)
        {
            return Err(ModelError::InvalidGameIdentity);
        }
        if !(40..=240).contains(&self.game.scheduled_possessions) {
            return Err(ModelError::InvalidPossessionCount(
                self.game.scheduled_possessions,
            ));
        }
        if self.game.home.id == self.game.away.id {
            return Err(ModelError::DuplicateTeam);
        }
        for team in [&self.game.home, &self.game.away] {
            if !valid_boundary_id(&team.id, 64)
                || !valid_team_name(&team.name)
                || !(1..=100).contains(&team.strength)
            {
                return Err(ModelError::InvalidTeam(team.id.clone()));
            }
        }

        if self.save_seed != "0" && self.save_seed.starts_with('0') {
            return Err(ModelError::InvalidSaveSeed);
        }
        if self.save_seed.is_empty()
            || self.save_seed.len() > 20
            || !self.save_seed.bytes().all(|byte| byte.is_ascii_digit())
        {
            return Err(ModelError::InvalidSaveSeed);
        }
        self.save_seed
            .parse()
            .map_err(|_| ModelError::InvalidSaveSeed)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TeamBoxScore {
    pub team_id: String,
    pub points: u16,
    pub possessions: u16,
    pub field_goals_made: u16,
    pub field_goals_attempted: u16,
    pub three_pointers_made: u16,
    pub turnovers: u16,
}

impl TeamBoxScore {
    #[must_use]
    pub fn empty(team_id: String) -> Self {
        Self {
            team_id,
            points: 0,
            possessions: 0,
            field_goals_made: 0,
            field_goals_attempted: 0,
            three_pointers_made: 0,
            turnovers: 0,
        }
    }

    fn validate(&self) -> Result<(), ModelError> {
        let field_goal_points =
            u32::from(self.field_goals_made) * 2 + u32::from(self.three_pointers_made);
        if !valid_boundary_id(&self.team_id, 64)
            || self.field_goals_made > self.field_goals_attempted
            || self.three_pointers_made > self.field_goals_made
            || self.turnovers > self.possessions
            || u32::from(self.points) < field_goal_points
            || u32::from(self.points) > u32::from(self.possessions) * 3
        {
            return Err(ModelError::InvalidBoxScore(self.team_id.clone()));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SimulateGameResult {
    pub contract_version: u16,
    pub request_id: String,
    pub simulation_version: String,
    pub game_id: String,
    pub home: TeamBoxScore,
    pub away: TeamBoxScore,
    pub overtime_periods: u8,
    pub checksum: String,
}

impl SimulateGameResult {
    pub fn validate(&self) -> Result<(), ModelError> {
        if self.contract_version != CONTRACT_VERSION {
            return Err(ModelError::UnsupportedContractVersion(
                self.contract_version,
            ));
        }
        if !valid_boundary_id(&self.request_id, 128)
            || !valid_boundary_id(&self.game_id, 128)
            || self.simulation_version != SIMULATION_VERSION
            || self.overtime_periods > 12
            || self.checksum.len() != 64
            || !self
                .checksum
                .bytes()
                .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
        {
            return Err(ModelError::InvalidResultEnvelope);
        }
        self.home.validate()?;
        self.away.validate()?;
        if self.home.team_id == self.away.team_id || self.home.possessions != self.away.possessions
        {
            return Err(ModelError::InvalidResultEnvelope);
        }
        Ok(())
    }
}

fn valid_boundary_id(value: &str, max_length: usize) -> bool {
    let mut bytes = value.bytes();
    let Some(first) = bytes.next() else {
        return false;
    };
    value.len() <= max_length
        && (first.is_ascii_lowercase() || first.is_ascii_digit())
        && bytes.all(|byte| {
            byte.is_ascii_lowercase()
                || byte.is_ascii_digit()
                || matches!(byte, b'.' | b'_' | b':' | b'-')
        })
}

fn valid_team_name(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 120
        && value.bytes().all(|byte| {
            byte.is_ascii_alphanumeric()
                || matches!(byte, b' ' | b'.' | b'&' | b'\'' | b'(' | b')' | b'-')
        })
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum ModelError {
    #[error("unsupported contract version {0}")]
    UnsupportedContractVersion(u16),
    #[error("requestId must contain between 1 and 128 characters")]
    InvalidRequestId,
    #[error("gameId and seasonId are required")]
    InvalidGameIdentity,
    #[error("scheduled possessions {0} is outside the supported 40..=240 range")]
    InvalidPossessionCount(u16),
    #[error("home and away team must differ")]
    DuplicateTeam,
    #[error("team input is invalid for {0}")]
    InvalidTeam(String),
    #[error("saveSeed must be an unsigned 64-bit decimal string")]
    InvalidSaveSeed,
    #[error("box score is invalid for {0}")]
    InvalidBoxScore(String),
    #[error("simulation result envelope is invalid")]
    InvalidResultEnvelope,
}

#[cfg(test)]
mod tests {
    use super::{SimulateGameRequest, SimulateGameResult};

    const REQUEST_FIXTURE: &str =
        include_str!("../../../packages/contracts/fixtures/simulate-game-request.v1.json");
    const RESULT_FIXTURE: &str =
        include_str!("../../../packages/contracts/fixtures/simulate-game-result.v1.json");

    #[test]
    fn reads_the_canonical_typescript_request_fixture() {
        let request: SimulateGameRequest =
            serde_json::from_str(REQUEST_FIXTURE).expect("request fixture should deserialize");

        assert_eq!(request.validate(), Ok(8_675_309));
        assert_eq!(request.game.home.id, "north-harbor");
    }

    #[test]
    fn reads_the_canonical_typescript_result_fixture() {
        let result: SimulateGameResult =
            serde_json::from_str(RESULT_FIXTURE).expect("result fixture should deserialize");

        assert_eq!(result.game_id, "2026-11-09-north-harbor-redwood-state");
        assert_eq!(result.away.points, 81);
        assert!(result.validate().is_ok());
    }
}
