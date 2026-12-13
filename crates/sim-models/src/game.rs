use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::{
    DefensiveSystem, GameCheckpoint, GameCommand, GameId, OffensiveSystem, PacePreference,
    PlayerAttributes, PlayerId, PlayerPositions, PlayerTendencies, ProgramId, Scale100,
    parse_canonical_seed,
};

pub const DETAILED_GAME_SCHEMA_VERSION: u16 = 1;
pub const GAME_ENGINE_VERSION: &str = "possession-engine-v3";
pub const LEGACY_GAME_ENGINE_VERSION: &str = "possession-engine-v2";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GameStrategy {
    pub pace: PacePreference,
    pub offense: OffensiveSystem,
    pub defense: DefensiveSystem,
    pub three_point_emphasis: Scale100,
    pub rim_pressure: Scale100,
    pub defensive_pressure: Scale100,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GamePlayerInput {
    pub id: PlayerId,
    pub positions: PlayerPositions,
    pub attributes: PlayerAttributes,
    pub tendencies: PlayerTendencies,
    pub initial_fatigue: Scale100,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GameTeamInput {
    pub program_id: ProgramId,
    pub players: Vec<GamePlayerInput>,
    pub starters: [PlayerId; 5],
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rotation: Option<crate::RotationPlan>,
    pub strategy: GameStrategy,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DetailedGameInput {
    pub schema_version: u16,
    pub game_id: GameId,
    pub save_seed: String,
    pub regulation_periods: u8,
    pub period_seconds: u16,
    pub overtime_seconds: u16,
    pub shot_clock_seconds: u8,
    pub home: GameTeamInput,
    pub away: GameTeamInput,
}

impl DetailedGameInput {
    pub fn validate(&self) -> Result<(), DetailedGameModelError> {
        if self.schema_version != DETAILED_GAME_SCHEMA_VERSION {
            return Err(DetailedGameModelError::UnsupportedSchema(
                self.schema_version,
            ));
        }
        parse_canonical_seed(&self.save_seed).map_err(|_| DetailedGameModelError::InvalidInput)?;
        if self.home.program_id == self.away.program_id
            || self.regulation_periods == 0
            || self.period_seconds == 0
            || self.overtime_seconds == 0
            || !(20..=60).contains(&self.shot_clock_seconds)
        {
            return Err(DetailedGameModelError::InvalidInput);
        }
        let seconds = u32::from(self.period_seconds) * u32::from(self.regulation_periods);
        validate_team(&self.home, seconds)?;
        validate_team(&self.away, seconds)?;
        let home_players = self
            .home
            .players
            .iter()
            .map(|player| &player.id)
            .collect::<BTreeSet<_>>();
        if self
            .away
            .players
            .iter()
            .any(|player| home_players.contains(&player.id))
        {
            return Err(DetailedGameModelError::InvalidInput);
        }
        Ok(())
    }
}

fn validate_team(team: &GameTeamInput, seconds: u32) -> Result<(), DetailedGameModelError> {
    if !(7..=25).contains(&team.players.len()) {
        return Err(DetailedGameModelError::InvalidRoster(
            team.program_id.clone(),
        ));
    }
    let player_ids = team
        .players
        .iter()
        .map(|player| &player.id)
        .collect::<BTreeSet<_>>();
    let starters = team.starters.iter().collect::<BTreeSet<_>>();
    if let Some(plan) = &team.rotation {
        let can_play = |id: &PlayerId, position| {
            team.players
                .iter()
                .any(|p| p.id == *id && p.positions.can_play(position))
        };
        let mut assigned = BTreeSet::new();
        let mut coverage = [0_u32; 5];
        let invalid = plan.assignments.iter().any(|a| {
            let mut positions = BTreeSet::new();
            let mut total = 0_u32;
            for m in &a.position_minutes {
                if m.minutes == 0
                    || !positions.insert(m.position)
                    || !can_play(&a.player_id, m.position)
                {
                    return true;
                }
                coverage[m.position as usize] += u32::from(m.minutes);
                total += u32::from(m.minutes);
            }
            !assigned.insert(&a.player_id)
                || !(1..=plan.regulation_minutes).contains(&a.total_minutes)
                || total != u32::from(a.total_minutes)
        });
        if invalid
            || plan.program_id != team.program_id
            || plan.schema_version != crate::ROTATION_SCHEMA_VERSION
            || u32::from(plan.regulation_minutes) * 60 != seconds
            || coverage != [u32::from(plan.regulation_minutes); 5]
            || !plan.valid_coaching(can_play)
            || plan.opening_five().as_ref() != Some(&team.starters)
        {
            return Err(DetailedGameModelError::InvalidRoster(
                team.program_id.clone(),
            ));
        }
    }
    if player_ids.len() != team.players.len()
        || starters.len() != 5
        || starters
            .iter()
            .any(|player_id| !player_ids.contains(*player_id))
    {
        return Err(DetailedGameModelError::InvalidRoster(
            team.program_id.clone(),
        ));
    }
    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ShotZone {
    Rim,
    Midrange,
    ThreePoint,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum OffensiveAction {
    TransitionRimAttack,
    TransitionThree,
    EarlyDragScreen,
    HighPickAndRoll,
    SidePickAndRoll,
    PickAndPop,
    Handoff,
    DriveAndKick,
    PostUp,
    Isolation,
    OffScreenShot,
    Cut,
    Motion,
    PrincetonAction,
    LateClockCreation,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TurnoverType {
    BadPass,
    LostHandle,
    OffensiveFoul,
    ShotClockViolation,
    Travel,
    Steal,
    Miscommunication,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum GameEventKind {
    PeriodStarted {
        overtime: bool,
    },
    PossessionStarted {
        offense_id: ProgramId,
        defense_id: ProgramId,
        offense_lineup: [PlayerId; 5],
        defense_lineup: [PlayerId; 5],
        duration_seconds: u16,
    },
    ActionSelected {
        possession_id: u16,
        team_id: ProgramId,
        primary_actor_id: PlayerId,
        primary_defender_id: PlayerId,
        action: OffensiveAction,
        advantage: i16,
    },
    Turnover {
        possession_id: u16,
        team_id: ProgramId,
        player_id: PlayerId,
        turnover_type: TurnoverType,
    },
    Foul {
        team_id: ProgramId,
        player_id: PlayerId,
        fouled_player_id: PlayerId,
        shooting: bool,
    },
    FreeThrow {
        team_id: ProgramId,
        player_id: PlayerId,
        attempt: u8,
        attempts: u8,
        made: bool,
    },
    Shot {
        possession_id: u16,
        team_id: ProgramId,
        player_id: PlayerId,
        assister_id: Option<PlayerId>,
        primary_defender_id: PlayerId,
        action: OffensiveAction,
        zone: ShotZone,
        x_tenths: i16,
        y_tenths: i16,
        contest: u8,
        expected_points_milli: u16,
        made: bool,
        points: u8,
    },
    Rebound {
        team_id: ProgramId,
        player_id: PlayerId,
        offensive: bool,
    },
    Substitution {
        team_id: ProgramId,
        player_out_id: PlayerId,
        player_in_id: PlayerId,
    },
    CommandApplied {
        command_sequence: u16,
        checkpoint: GameCheckpoint,
        command: GameCommand,
    },
    PeriodEnded,
    GameEnded {
        home_score: u16,
        away_score: u16,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GameEvent {
    pub sequence: u32,
    pub period: u8,
    pub game_clock_seconds: u16,
    pub shot_clock_seconds: u8,
    pub kind: GameEventKind,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlayerGameBoxScore {
    pub player_id: PlayerId,
    pub minutes_seconds: u32,
    pub points: u16,
    pub field_goals_made: u16,
    pub field_goals_attempted: u16,
    pub three_pointers_made: u16,
    pub three_pointers_attempted: u16,
    pub free_throws_made: u16,
    pub free_throws_attempted: u16,
    pub offensive_rebounds: u16,
    pub defensive_rebounds: u16,
    pub assists: u16,
    pub turnovers: u16,
    pub personal_fouls: u16,
    pub final_fatigue: u8,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DetailedTeamBoxScore {
    pub program_id: ProgramId,
    pub points: u16,
    pub possessions: u16,
    pub team_fouls: Vec<u16>,
    pub players: Vec<PlayerGameBoxScore>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DetailedGameResult {
    pub schema_version: u16,
    pub engine_version: String,
    pub game_id: GameId,
    pub overtime_periods: u8,
    pub events: Vec<GameEvent>,
    pub home: DetailedTeamBoxScore,
    pub away: DetailedTeamBoxScore,
    pub authoritative_digest: String,
}

impl DetailedGameResult {
    pub fn validate_envelope(
        &self,
        input: &DetailedGameInput,
    ) -> Result<(), DetailedGameModelError> {
        if self.schema_version != DETAILED_GAME_SCHEMA_VERSION
            || !matches!(
                self.engine_version.as_str(),
                GAME_ENGINE_VERSION | LEGACY_GAME_ENGINE_VERSION
            )
            || self.game_id != input.game_id
            || self.home.program_id != input.home.program_id
            || self.away.program_id != input.away.program_id
            || self.home.points == self.away.points
            || self.events.is_empty()
            || self.events.iter().enumerate().any(|(index, event)| {
                event.sequence != index as u32
                    || event.period == 0
                    || event.shot_clock_seconds > input.shot_clock_seconds
            })
        {
            return Err(DetailedGameModelError::InvalidResult);
        }
        Ok(())
    }
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum DetailedGameModelError {
    #[error("unsupported detailed game schema {0}")]
    UnsupportedSchema(u16),
    #[error("detailed game input is invalid")]
    InvalidInput,
    #[error("game roster is invalid for {0}")]
    InvalidRoster(ProgramId),
    #[error("detailed game result envelope is invalid")]
    InvalidResult,
}
