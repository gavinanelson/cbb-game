use std::collections::{BTreeMap, BTreeSet};

use sim_models::{
    DetailedGameInput, DetailedGameResult, GameCheckpoint, GameCommand, GameCommandKind, GameEvent,
    GameEventKind, GameExperienceMode, GameTeamInput, LIVE_GAME_SCHEMA_VERSION,
    LIVE_GAME_SESSION_VERSION, LiveGameChunk, LiveGameSessionSnapshot, LiveGameSessionStatus,
    LiveGameStateSnapshot, LivePlayerState, LiveTeamState, PlayerId, ProgramId,
    ScheduledGameCommand,
};
use thiserror::Error;

use crate::{DetailedSimulationError, detailed::simulate_version, workload::Workload};

const LEGACY_SESSION: &str = "live-game-session-v1";

#[derive(Debug, Error)]
pub enum LiveGameError {
    #[error(transparent)]
    Simulation(#[from] DetailedSimulationError),
    #[error(transparent)]
    Serialization(#[from] serde_json::Error),
    #[error("live game session is cancelled")]
    Cancelled,
    #[error("live game session is already complete")]
    Complete,
    #[error("only Live Coach sessions accept tactical commands")]
    CommandsNotAllowed,
    #[error("a tactical command requires an active declared checkpoint")]
    NoActiveCheckpoint,
    #[error("the requested playback chunk size must be greater than zero")]
    InvalidChunkSize,
    #[error("a command branch attempted to alter revealed authoritative history")]
    HistoryChanged,
    #[error("live game checkpoint is invalid: {0}")]
    InvalidCheckpoint(String),
}

#[derive(Debug, Clone)]
pub struct LiveGameSession {
    input: DetailedGameInput,
    mode: GameExperienceMode,
    status: LiveGameSessionStatus,
    result: DetailedGameResult,
    cursor: usize,
    checkpoint: Option<GameCheckpoint>,
    passed_checkpoints: BTreeSet<GameCheckpoint>,
    commands: Vec<ScheduledGameCommand>,
    session_id: String,
    legacy: bool,
}

impl LiveGameSession {
    pub fn create(
        input: DetailedGameInput,
        mode: GameExperienceMode,
    ) -> Result<Self, LiveGameError> {
        Self::create_version(input, mode, false)
    }

    pub(crate) fn create_version(
        input: DetailedGameInput,
        mode: GameExperienceMode,
        legacy: bool,
    ) -> Result<Self, LiveGameError> {
        let result = simulate_version(&input, &[], legacy)?;
        let session_id = live_session_id(&input, mode, legacy)?;
        Ok(Self {
            input,
            mode,
            status: LiveGameSessionStatus::Ready,
            result,
            cursor: 0,
            checkpoint: None,
            passed_checkpoints: BTreeSet::new(),
            commands: Vec::new(),
            session_id,
            legacy,
        })
    }

    /// Reconstructs a live session from its canonical input and public
    /// checkpoint. The authoritative game is re-simulated rather than
    /// deserializing private engine state, then the complete public snapshot is
    /// required to match before the session can be used.
    pub fn restore(
        input: DetailedGameInput,
        checkpoint: LiveGameSessionSnapshot,
    ) -> Result<Self, LiveGameError> {
        if checkpoint.schema_version != LIVE_GAME_SCHEMA_VERSION
            || !matches!(
                checkpoint.session_version.as_str(),
                LIVE_GAME_SESSION_VERSION | LEGACY_SESSION
            )
            || !verify_live_snapshot_digest(&checkpoint)
        {
            return Err(LiveGameError::InvalidCheckpoint(
                "schema, session version, or snapshot digest does not match".to_owned(),
            ));
        }
        if checkpoint.status == LiveGameSessionStatus::Cancelled {
            return Err(LiveGameError::InvalidCheckpoint(
                "cancelled sessions cannot be resumed".to_owned(),
            ));
        }
        for (index, command) in checkpoint.commands.iter().enumerate() {
            if command.schema_version != LIVE_GAME_SCHEMA_VERSION
                || usize::from(command.sequence) != index
            {
                return Err(LiveGameError::InvalidCheckpoint(
                    "scheduled command history is not canonical".to_owned(),
                ));
            }
        }

        let mut restored = Self::create_version(
            input,
            checkpoint.mode,
            checkpoint.session_version == LEGACY_SESSION,
        )?;
        if restored.session_id != checkpoint.session_id {
            return Err(LiveGameError::InvalidCheckpoint(
                "session identity does not match the canonical input".to_owned(),
            ));
        }
        restored.result = simulate_version(&restored.input, &checkpoint.commands, restored.legacy)?;
        restored.cursor = usize::try_from(checkpoint.revealed_event_count).map_err(|_| {
            LiveGameError::InvalidCheckpoint("revealed event count overflowed".to_owned())
        })?;
        if restored.cursor > restored.result.events.len() {
            return Err(LiveGameError::InvalidCheckpoint(
                "revealed event count exceeds the deterministic result".to_owned(),
            ));
        }
        restored.passed_checkpoints = checkpoint_boundaries(&restored.result.events)
            .into_iter()
            .filter_map(|(end, boundary)| (end <= restored.cursor).then_some(boundary))
            .collect();
        restored.commands = checkpoint.commands.clone();
        restored.status = checkpoint.status;
        restored.checkpoint = checkpoint.checkpoint;

        let cursor_is_complete = restored.cursor == restored.result.events.len();
        if cursor_is_complete != (restored.status == LiveGameSessionStatus::Complete) {
            return Err(LiveGameError::InvalidCheckpoint(
                "status and revealed event count disagree".to_owned(),
            ));
        }
        match restored.status {
            LiveGameSessionStatus::AwaitingCommand => {
                let active = restored.checkpoint.ok_or_else(|| {
                    LiveGameError::InvalidCheckpoint(
                        "awaiting-command checkpoint is missing".to_owned(),
                    )
                })?;
                if !restored.passed_checkpoints.contains(&active) {
                    return Err(LiveGameError::InvalidCheckpoint(
                        "active checkpoint has not been revealed".to_owned(),
                    ));
                }
            }
            LiveGameSessionStatus::Ready | LiveGameSessionStatus::Complete => {
                if restored.checkpoint.is_some() {
                    return Err(LiveGameError::InvalidCheckpoint(
                        "non-awaiting session carries an active checkpoint".to_owned(),
                    ));
                }
            }
            LiveGameSessionStatus::Cancelled => unreachable!("rejected above"),
        }

        if restored.snapshot()? != checkpoint {
            return Err(LiveGameError::InvalidCheckpoint(
                "reconstructed snapshot does not match persisted state".to_owned(),
            ));
        }
        Ok(restored)
    }

    #[must_use]
    pub fn status(&self) -> LiveGameSessionStatus {
        self.status
    }

    #[must_use]
    pub fn result(&self) -> &DetailedGameResult {
        &self.result
    }

    pub fn advance(&mut self, chunk_size: u16) -> Result<LiveGameChunk, LiveGameError> {
        if self.status == LiveGameSessionStatus::Cancelled {
            return Err(LiveGameError::Cancelled);
        }
        if self.status == LiveGameSessionStatus::Complete {
            return Err(LiveGameError::Complete);
        }
        if chunk_size == 0 {
            return Err(LiveGameError::InvalidChunkSize);
        }
        self.status = LiveGameSessionStatus::Ready;
        self.checkpoint = None;
        let from = self.cursor;
        match self.mode {
            GameExperienceMode::Instant => {
                self.cursor = self.result.events.len();
            }
            GameExperienceMode::Watch => {
                self.cursor = watch_chunk_end(&self.result.events, self.cursor, chunk_size);
            }
            GameExperienceMode::LiveCoach => {
                if let Some((end, checkpoint)) = checkpoint_boundaries(&self.result.events)
                    .into_iter()
                    .find(|(end, checkpoint)| {
                        *end > self.cursor && !self.passed_checkpoints.contains(checkpoint)
                    })
                {
                    self.cursor = end;
                    self.checkpoint = Some(checkpoint);
                    self.passed_checkpoints.insert(checkpoint);
                    self.status = LiveGameSessionStatus::AwaitingCommand;
                } else {
                    self.cursor = self.result.events.len();
                }
            }
        }
        if self.cursor >= self.result.events.len() {
            self.cursor = self.result.events.len();
            self.status = LiveGameSessionStatus::Complete;
            self.checkpoint = None;
        }
        let events = self.result.events[from..self.cursor].to_vec();
        let final_result =
            (self.status == LiveGameSessionStatus::Complete).then(|| self.result.clone());
        Ok(LiveGameChunk {
            session: self.snapshot()?,
            events,
            final_result,
        })
    }

    pub fn submit_command(&mut self, command: GameCommand) -> Result<(), LiveGameError> {
        if self.mode != GameExperienceMode::LiveCoach {
            return Err(LiveGameError::CommandsNotAllowed);
        }
        if self.status == LiveGameSessionStatus::Cancelled {
            return Err(LiveGameError::Cancelled);
        }
        if self.status == LiveGameSessionStatus::Complete {
            return Err(LiveGameError::Complete);
        }
        let checkpoint = self.checkpoint.ok_or(LiveGameError::NoActiveCheckpoint)?;
        let mut candidate_commands = self.commands.clone();
        candidate_commands.push(ScheduledGameCommand {
            schema_version: LIVE_GAME_SCHEMA_VERSION,
            sequence: candidate_commands.len() as u16,
            checkpoint,
            command,
        });
        let candidate = simulate_version(&self.input, &candidate_commands, self.legacy)?;
        if candidate.events.get(..self.cursor) != self.result.events.get(..self.cursor) {
            return Err(LiveGameError::HistoryChanged);
        }
        self.commands = candidate_commands;
        self.result = candidate;
        Ok(())
    }

    pub fn cancel(&mut self) {
        if self.status != LiveGameSessionStatus::Complete {
            self.status = LiveGameSessionStatus::Cancelled;
            self.checkpoint = None;
        }
    }

    pub fn snapshot(&self) -> Result<LiveGameSessionSnapshot, LiveGameError> {
        let mut snapshot = LiveGameSessionSnapshot {
            schema_version: LIVE_GAME_SCHEMA_VERSION,
            session_version: session_version(self.legacy).to_owned(),
            session_id: self.session_id.clone(),
            mode: self.mode,
            status: self.status,
            revealed_event_count: self.cursor as u32,
            checkpoint: self.checkpoint,
            state: state_after_events(&self.input, &self.result.events[..self.cursor], self.legacy),
            commands: self.commands.clone(),
            snapshot_digest: String::new(),
        };
        snapshot.snapshot_digest = live_snapshot_digest(&snapshot)?;
        Ok(snapshot)
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct SnapshotDigest<'a> {
    schema_version: u16,
    session_version: &'a str,
    session_id: &'a str,
    mode: GameExperienceMode,
    status: LiveGameSessionStatus,
    revealed_event_count: u32,
    checkpoint: Option<GameCheckpoint>,
    state: &'a LiveGameStateSnapshot,
    commands: &'a [ScheduledGameCommand],
}

pub fn live_snapshot_digest(
    snapshot: &LiveGameSessionSnapshot,
) -> Result<String, serde_json::Error> {
    let canonical = SnapshotDigest {
        schema_version: snapshot.schema_version,
        session_version: &snapshot.session_version,
        session_id: &snapshot.session_id,
        mode: snapshot.mode,
        status: snapshot.status,
        revealed_event_count: snapshot.revealed_event_count,
        checkpoint: snapshot.checkpoint,
        state: &snapshot.state,
        commands: &snapshot.commands,
    };
    Ok(blake3::hash(&serde_json::to_vec(&canonical)?)
        .to_hex()
        .to_string())
}

pub fn verify_live_snapshot_digest(snapshot: &LiveGameSessionSnapshot) -> bool {
    live_snapshot_digest(snapshot).is_ok_and(|digest| digest == snapshot.snapshot_digest)
}

fn session_version(legacy: bool) -> &'static str {
    if legacy {
        LEGACY_SESSION
    } else {
        LIVE_GAME_SESSION_VERSION
    }
}

fn live_session_id(
    input: &DetailedGameInput,
    mode: GameExperienceMode,
    legacy: bool,
) -> Result<String, serde_json::Error> {
    let bytes = serde_json::to_vec(&(
        "cbb-dynasty/live-session-id/v1",
        session_version(legacy),
        input,
        mode,
    ))?;
    Ok(format!("lgs_{}", blake3::hash(&bytes).to_hex()))
}

fn watch_chunk_end(events: &[GameEvent], cursor: usize, chunk_size: u16) -> usize {
    checkpoint_boundaries(events)
        .into_iter()
        .filter(|(end, _)| *end > cursor)
        .nth(usize::from(chunk_size - 1))
        .map_or(events.len(), |(end, _)| end)
}

fn checkpoint_boundaries(events: &[GameEvent]) -> Vec<(usize, GameCheckpoint)> {
    let mut boundaries = Vec::new();
    let mut possession: Option<(u16, u16)> = None;
    for (index, event) in events.iter().enumerate() {
        match &event.kind {
            GameEventKind::ActionSelected { possession_id, .. } => {
                possession = Some((*possession_id, event.game_clock_seconds));
            }
            GameEventKind::CommandApplied { checkpoint, .. } => {
                if let (
                    GameCheckpoint::AfterPossession { possession_id },
                    Some((current_id, clock)),
                ) = (checkpoint, possession)
                {
                    if possession_id == &current_id && clock > 0 {
                        boundaries.push((index, *checkpoint));
                    }
                    possession = None;
                }
            }
            GameEventKind::PossessionStarted { .. } | GameEventKind::PeriodEnded => {
                if let Some((possession_id, clock)) = possession.take()
                    && clock > 0
                {
                    boundaries.push((index, GameCheckpoint::AfterPossession { possession_id }));
                }
                if matches!(event.kind, GameEventKind::PeriodEnded)
                    && events
                        .get(index + 1)
                        .is_some_and(|next| !matches!(next.kind, GameEventKind::GameEnded { .. }))
                {
                    boundaries.push((
                        index + 1,
                        GameCheckpoint::PeriodBreak {
                            completed_period: event.period,
                        },
                    ));
                }
            }
            _ => {}
        }
    }
    boundaries.sort_by_key(|(end, _)| *end);
    boundaries.dedup();
    boundaries
}

fn starting_team(input: &GameTeamInput) -> LiveTeamState {
    LiveTeamState {
        program_id: input.program_id.clone(),
        lineup: input.starters.clone(),
        strategy: input.strategy.clone(),
        points: 0,
        possessions: 0,
        current_period_fouls: 0,
    }
}

/// The persisted state records only revealed events. Commands at the current
/// checkpoint are already accepted, but their events arrive on the next advance.
/// Project those decisions in order without changing the replay or its digest.
pub fn active_live_teams(snapshot: &LiveGameSessionSnapshot) -> (LiveTeamState, LiveTeamState) {
    let mut home = snapshot.state.home.clone();
    let mut away = snapshot.state.away.clone();
    if let Some(checkpoint) = snapshot.checkpoint {
        for scheduled in &snapshot.commands {
            if scheduled.checkpoint == checkpoint {
                apply_snapshot_command(&mut home, &mut away, &scheduled.command);
            }
        }
    }
    (home, away)
}

fn state_after_events(
    input: &DetailedGameInput,
    events: &[GameEvent],
    legacy: bool,
) -> LiveGameStateSnapshot {
    let mut home = starting_team(&input.home);
    let mut away = starting_team(&input.away);
    let mut home_load = Workload::new(&input.home);
    let mut away_load = Workload::new(&input.away);
    let mut personal_fouls = input
        .home
        .players
        .iter()
        .chain(&input.away.players)
        .map(|p| (p.id.clone(), 0_u16))
        .collect::<BTreeMap<_, _>>();
    let mut period = 0;
    let mut game_clock_seconds = 0;
    let mut shot_clock_seconds = 0;
    let mut possession_team_id = None;
    for event in events {
        period = event.period;
        game_clock_seconds = event.game_clock_seconds;
        shot_clock_seconds = event.shot_clock_seconds;
        match &event.kind {
            GameEventKind::PeriodStarted { overtime } => {
                if period > 1 && !legacy {
                    home_load.recover(*overtime);
                    away_load.recover(*overtime);
                }
                if legacy || !overtime {
                    home.current_period_fouls = 0;
                    away.current_period_fouls = 0;
                }
            }
            GameEventKind::PossessionStarted {
                offense_id,
                offense_lineup,
                defense_lineup,
                duration_seconds,
                ..
            } => {
                possession_team_id = Some(offense_id.clone());
                if offense_id == &home.program_id {
                    home.lineup = offense_lineup.clone();
                    away.lineup = defense_lineup.clone();
                    home.possessions += 1;
                } else {
                    away.lineup = offense_lineup.clone();
                    home.lineup = defense_lineup.clone();
                    away.possessions += 1;
                }
                home_load.accrue(
                    &input.home,
                    &home.lineup,
                    &home.strategy,
                    *duration_seconds,
                    legacy,
                );
                away_load.accrue(
                    &input.away,
                    &away.lineup,
                    &away.strategy,
                    *duration_seconds,
                    legacy,
                );
            }
            GameEventKind::Foul {
                team_id, player_id, ..
            } => {
                state_team_mut(&mut home, &mut away, team_id).current_period_fouls += 1;
                *personal_fouls.entry(player_id.clone()).or_default() += 1;
            }
            GameEventKind::FreeThrow { team_id, made, .. } => {
                if *made {
                    state_team_mut(&mut home, &mut away, team_id).points += 1;
                }
            }
            GameEventKind::Shot {
                team_id,
                made,
                points,
                ..
            } => {
                if *made {
                    state_team_mut(&mut home, &mut away, team_id).points += u16::from(*points);
                }
            }
            GameEventKind::Substitution {
                team_id,
                player_out_id,
                player_in_id,
            } => {
                apply_snapshot_substitution(
                    state_team_mut(&mut home, &mut away, team_id),
                    player_out_id,
                    player_in_id,
                );
            }
            GameEventKind::CommandApplied { command, .. } => {
                apply_snapshot_command(&mut home, &mut away, command);
            }
            GameEventKind::ActionSelected { .. }
            | GameEventKind::Turnover { .. }
            | GameEventKind::Rebound { .. }
            | GameEventKind::PeriodEnded
            | GameEventKind::GameEnded { .. } => {}
        }
    }
    let players = personal_fouls
        .into_iter()
        .map(|(player_id, personal_fouls)| {
            let load = if input.home.players.iter().any(|p| p.id == player_id) {
                &home_load
            } else {
                &away_load
            };
            LivePlayerState {
                personal_fouls,
                fatigue: load.level(&player_id),
                player_id,
            }
        })
        .collect();
    LiveGameStateSnapshot {
        schema_version: LIVE_GAME_SCHEMA_VERSION,
        period,
        game_clock_seconds,
        shot_clock_seconds,
        possession_team_id,
        home,
        away,
        players,
    }
}

fn state_team_mut<'a>(
    home: &'a mut LiveTeamState,
    away: &'a mut LiveTeamState,
    team_id: &ProgramId,
) -> &'a mut LiveTeamState {
    if &home.program_id == team_id {
        home
    } else {
        away
    }
}

fn apply_snapshot_substitution(
    team: &mut LiveTeamState,
    player_out_id: &PlayerId,
    player_in_id: &PlayerId,
) {
    if let Some(slot) = team
        .lineup
        .iter()
        .position(|player_id| player_id == player_out_id)
    {
        team.lineup[slot] = player_in_id.clone();
    }
}

fn apply_snapshot_command(
    home: &mut LiveTeamState,
    away: &mut LiveTeamState,
    command: &GameCommand,
) {
    let team = state_team_mut(home, away, &command.team_id);
    match &command.kind {
        GameCommandKind::Substitute {
            player_out_id,
            player_in_id,
        } => apply_snapshot_substitution(team, player_out_id, player_in_id),
        GameCommandKind::SetTempo { pace } => team.strategy.pace = *pace,
        GameCommandKind::SetOffensiveSystem { offense } => team.strategy.offense = *offense,
        GameCommandKind::SetOffensiveFocus {
            three_point_emphasis,
            rim_pressure,
        } => {
            team.strategy.three_point_emphasis = *three_point_emphasis;
            team.strategy.rim_pressure = *rim_pressure;
        }
        GameCommandKind::SetDefensiveCoverage { defense } => team.strategy.defense = *defense,
        GameCommandKind::SetDefensivePressure { pressure } => {
            team.strategy.defensive_pressure = *pressure;
        }
    }
}
