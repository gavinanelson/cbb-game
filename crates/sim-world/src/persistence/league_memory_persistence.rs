use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};
use sim_models::{GameStatus, PollKind, SeasonSnapshot, WorldSnapshot};
use sim_programs::ProgramHistoryRecord;

use super::*;

pub const LEAGUE_MEMORY_SCHEMA_VERSION: u16 = 1;
const SYNC_OPERATION: &str = "sync-league-memory";
const SET_READ_OPERATION: &str = "set-league-memory-read";

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum LeagueMemoryEventKind {
    Final,
    Ranking,
    Program,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LeagueMemoryEvent {
    pub event_id: String,
    pub kind: LeagueMemoryEventKind,
    pub season_id: String,
    pub season_year: u16,
    pub day: u16,
    pub source_id: String,
    pub primary_program_id: String,
    pub secondary_program_id: Option<String>,
    pub home_score: Option<u16>,
    pub away_score: Option<u16>,
    pub poll: Option<PollKind>,
    pub rank: Option<u16>,
    pub score_basis_points: Option<i32>,
    pub program_event: Option<String>,
    pub explanations: Vec<String>,
    pub source_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LeagueMemoryState {
    pub schema_version: u16,
    pub revision: u64,
    pub authoritative_digest: String,
    pub current_season_id: String,
    pub current_season_year: u16,
    pub source_season_revision: u64,
    pub source_season_digest: String,
    pub archived_season_ids: BTreeSet<String>,
    pub events: BTreeMap<String, LeagueMemoryEvent>,
    pub read_event_ids: BTreeSet<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct LeagueMemoryIndexState {
    schema_version: u16,
    revision: u64,
    authoritative_digest: String,
    current_season_id: String,
    current_season_year: u16,
    source_season_revision: u64,
    source_season_digest: String,
    archived_season_ids: BTreeSet<String>,
    seasons: BTreeMap<String, LeagueMemorySeasonSummary>,
    event_count: u64,
    event_root_digest: String,
    read_count: u64,
    read_root_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LeagueMemoryPersistenceResult {
    pub authority: LeagueMemoryAuthority,
    pub idempotent_replay: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LeagueMemorySeasonSummary {
    pub season_id: String,
    pub season_year: u16,
    pub total_event_count: u64,
    pub unread_event_count: u64,
    pub final_count: u64,
    pub ranking_count: u64,
    pub program_count: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LeagueMemoryAuthority {
    pub schema_version: u16,
    pub revision: u64,
    pub authoritative_digest: String,
    pub current_season_id: String,
    pub current_season_year: u16,
    pub source_season_revision: u64,
    pub source_season_digest: String,
    pub seasons: Vec<LeagueMemorySeasonSummary>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LeagueMemoryPage {
    pub authority: LeagueMemoryAuthority,
    pub selected_season_id: String,
    pub kind: Option<LeagueMemoryEventKind>,
    pub events: Vec<LeagueMemoryEvent>,
    pub read_event_ids: BTreeSet<String>,
    pub total_event_count: u64,
    pub unread_event_count: u64,
    pub next_cursor: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(super) struct LeagueMemoryJournalDigest {
    sequence: u64,
    state_revision: u64,
    request_id: String,
    operation: String,
    request_hash: String,
    previous_state_digest: Option<String>,
    state_digest: String,
    payload_hash: String,
    previous_audit_digest: Option<String>,
    audit_digest: String,
}

type LeagueMemoryBackupValidation = (
    Option<LeagueMemoryIndexState>,
    Vec<LeagueMemoryJournalDigest>,
    Option<String>,
);

impl SaveStore {
    pub fn load_league_memory_state(&self) -> Result<Option<LeagueMemoryState>, PersistenceError> {
        let (index, _) = validate_league_memory_history(&self.connection)?;
        index
            .as_ref()
            .map(|index| load_full_state(&self.connection, index))
            .transpose()
    }

    pub fn load_league_memory_page(
        &self,
        season_id: Option<&str>,
        kind: Option<LeagueMemoryEventKind>,
        cursor: Option<&str>,
        limit: u16,
    ) -> Result<LeagueMemoryPage, PersistenceError> {
        if limit == 0 || limit > 100 {
            return Err(PersistenceError::InvalidLeagueMemoryState(
                "league-memory page limit must be between 1 and 100".to_owned(),
            ));
        }
        let index = load_index(&self.connection)?.ok_or(PersistenceError::LeagueMemoryNotFound)?;
        validate_journal_tip(&self.connection, &index)?;
        league_memory_page_from_rows(&self.connection, &index, season_id, kind, cursor, limit)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn sync_league_memory(
        &mut self,
        request_id: &str,
        request_hash: &str,
        expected_revision: Option<u64>,
        expected_digest: Option<&str>,
    ) -> Result<LeagueMemoryPersistenceResult, PersistenceError> {
        validate_request(request_id, request_hash)?;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        validate_league_memory_history(&transaction)?;
        if let Some(replay) = load_replay(&transaction, request_id, SYNC_OPERATION, request_hash)? {
            return Ok(replay);
        }
        let save = load_authoritative_save_snapshot(&transaction)?;
        let season_record =
            load_season_record(&transaction)?.ok_or(PersistenceError::SeasonNotFound)?;
        let season = decode_season_record(season_record, &save.world)?;
        let programs_source = programs_persistence::load_programs_projection_from_connection(
            &transaction,
        )?
        .map(|projection| {
            (
                projection.controlled_program.id,
                projection.controlled_program.history,
            )
        });
        let current = load_index(&transaction)?;
        validate_expectation(current.as_ref(), expected_revision, expected_digest)?;
        let mut next = current.clone().unwrap_or_else(|| empty_index(&season));
        prepare_index_season(&mut next, &season)?;
        let mut source = empty_state(&season);
        merge_authoritative_sources(&mut source, &save.world, &season, programs_source.as_ref())?;
        for event in source.events.into_values() {
            insert_normalized_event(&transaction, &mut next, &event)?;
        }
        next.source_season_revision = season.revision;
        next.source_season_digest = season_snapshot_digest(&season, &save.world)?;
        if current.as_ref() == Some(&next) {
            transaction.commit()?;
            return Ok(LeagueMemoryPersistenceResult {
                authority: index_authority(&next),
                idempotent_replay: true,
            });
        }
        next.revision = current
            .as_ref()
            .map_or(0, |state| state.revision.saturating_add(1));
        next.authoritative_digest = league_memory_index_digest(&next)?;
        write_index(&transaction, current.as_ref(), &next)?;
        insert_journal(
            &transaction,
            request_id,
            SYNC_OPERATION,
            request_hash,
            current.as_ref(),
            &next,
        )?;
        transaction.commit()?;
        Ok(LeagueMemoryPersistenceResult {
            authority: index_authority(&next),
            idempotent_replay: false,
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub fn set_league_memory_read(
        &mut self,
        request_id: &str,
        request_hash: &str,
        expected_revision: u64,
        expected_digest: &str,
        event_id: &str,
        read: bool,
    ) -> Result<LeagueMemoryPersistenceResult, PersistenceError> {
        validate_request(request_id, request_hash)?;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        validate_league_memory_history(&transaction)?;
        if let Some(replay) =
            load_replay(&transaction, request_id, SET_READ_OPERATION, request_hash)?
        {
            return Ok(replay);
        }
        let current = load_index(&transaction)?.ok_or(PersistenceError::LeagueMemoryNotFound)?;
        validate_expectation(
            Some(&current),
            Some(expected_revision),
            Some(expected_digest),
        )?;
        let event = load_normalized_event(&transaction, event_id)?.ok_or_else(|| {
            PersistenceError::InvalidLeagueMemoryState(
                "read state references an unknown league-memory event".to_owned(),
            )
        })?;
        let mut next = current.clone();
        if event.1 == read {
            transaction.commit()?;
            return Ok(LeagueMemoryPersistenceResult {
                authority: index_authority(&next),
                idempotent_replay: true,
            });
        }
        set_normalized_event_read(&transaction, event_id, read)?;
        next.read_root_digest = xor_digest(&next.read_root_digest, &read_event_digest(event_id))?;
        let summary = next
            .seasons
            .get_mut(&event.0.season_id)
            .ok_or(PersistenceError::LeagueMemoryDigestMismatch)?;
        if read {
            next.read_count = next.read_count.saturating_add(1);
            summary.unread_event_count = summary.unread_event_count.saturating_sub(1);
        } else {
            next.read_count = next.read_count.saturating_sub(1);
            summary.unread_event_count = summary.unread_event_count.saturating_add(1);
        }
        next.revision = next
            .revision
            .checked_add(1)
            .ok_or(PersistenceError::LeagueMemoryRevisionConflict)?;
        next.authoritative_digest = league_memory_index_digest(&next)?;
        write_index(&transaction, Some(&current), &next)?;
        insert_journal(
            &transaction,
            request_id,
            SET_READ_OPERATION,
            request_hash,
            Some(&current),
            &next,
        )?;
        transaction.commit()?;
        Ok(LeagueMemoryPersistenceResult {
            authority: index_authority(&next),
            idempotent_replay: false,
        })
    }
}

fn empty_state(season: &SeasonSnapshot) -> LeagueMemoryState {
    LeagueMemoryState {
        schema_version: LEAGUE_MEMORY_SCHEMA_VERSION,
        revision: 0,
        authoritative_digest: String::new(),
        current_season_id: season.season_id.to_string(),
        current_season_year: season.season_year,
        source_season_revision: season.revision,
        source_season_digest: String::new(),
        archived_season_ids: BTreeSet::new(),
        events: BTreeMap::new(),
        read_event_ids: BTreeSet::new(),
    }
}

fn empty_index(season: &SeasonSnapshot) -> LeagueMemoryIndexState {
    let season_id = season.season_id.to_string();
    LeagueMemoryIndexState {
        schema_version: LEAGUE_MEMORY_SCHEMA_VERSION,
        revision: 0,
        authoritative_digest: String::new(),
        current_season_id: season_id.clone(),
        current_season_year: season.season_year,
        source_season_revision: season.revision,
        source_season_digest: String::new(),
        archived_season_ids: BTreeSet::new(),
        seasons: BTreeMap::from([(
            season_id.clone(),
            LeagueMemorySeasonSummary {
                season_id,
                season_year: season.season_year,
                total_event_count: 0,
                unread_event_count: 0,
                final_count: 0,
                ranking_count: 0,
                program_count: 0,
            },
        )]),
        event_count: 0,
        event_root_digest: zero_digest(),
        read_count: 0,
        read_root_digest: zero_digest(),
    }
}

fn prepare_index_season(
    index: &mut LeagueMemoryIndexState,
    season: &SeasonSnapshot,
) -> Result<(), PersistenceError> {
    let season_id = season.season_id.to_string();
    if index.current_season_id != season_id {
        if season.season_year != index.current_season_year.saturating_add(1) {
            return Err(PersistenceError::InvalidLeagueMemoryState(
                "league memory can archive only into the immediately following season".to_owned(),
            ));
        }
        index
            .archived_season_ids
            .insert(index.current_season_id.clone());
        index.current_season_id = season_id.clone();
        index.current_season_year = season.season_year;
        index.seasons.insert(
            season_id.clone(),
            LeagueMemorySeasonSummary {
                season_id,
                season_year: season.season_year,
                total_event_count: 0,
                unread_event_count: 0,
                final_count: 0,
                ranking_count: 0,
                program_count: 0,
            },
        );
    }
    Ok(())
}

fn merge_authoritative_sources(
    state: &mut LeagueMemoryState,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    programs_source: Option<&(String, Vec<ProgramHistoryRecord>)>,
) -> Result<(), PersistenceError> {
    let season_id = season.season_id.to_string();
    if state.current_season_id != season_id {
        if season.season_year != state.current_season_year.saturating_add(1) {
            return Err(PersistenceError::InvalidLeagueMemoryState(
                "league memory can archive only into the immediately following season".to_owned(),
            ));
        }
        state
            .archived_season_ids
            .insert(state.current_season_id.clone());
        state.current_season_id = season_id.clone();
        state.current_season_year = season.season_year;
    }
    for game in season
        .schedule
        .games
        .iter()
        .filter(|game| game.status == GameStatus::Final)
    {
        let result = game
            .result
            .as_ref()
            .ok_or(PersistenceError::SeasonDigestMismatch)?;
        let source_id = game.id.to_string();
        let source_digest = blake3::hash(&serde_json::to_vec(game)?)
            .to_hex()
            .to_string();
        let event = LeagueMemoryEvent {
            event_id: stable_event_id("final", &season_id, &source_id),
            kind: LeagueMemoryEventKind::Final,
            season_id: season_id.clone(),
            season_year: season.season_year,
            day: game.day,
            source_id,
            primary_program_id: game.home_program_id.to_string(),
            secondary_program_id: Some(game.away_program_id.to_string()),
            home_score: Some(result.home_score),
            away_score: Some(result.away_score),
            poll: None,
            rank: None,
            score_basis_points: None,
            program_event: None,
            explanations: Vec::new(),
            source_digest,
        };
        insert_exact_event(state, event)?;
    }
    // A calendar snapshot can be read many times between publications.
    // Keep saved legacy events and namespace new weekly IDs separately.
    let weekly = world.ruleset.id.as_str() == crate::division_one::RULESET;
    let day = if weekly {
        crate::rankings::publication_day(season.current_day).unwrap_or(0)
    } else {
        season.rankings.as_of_day
    };
    for (poll, entries) in &season.rankings.polls {
        if weekly && day == 0 && matches!(poll, PollKind::Analytics | PollKind::TournamentResume) {
            continue;
        }
        for entry in entries {
            let source_id = format!(
                "{}:{}:{}:{}",
                day,
                poll_label(*poll),
                entry.program_id,
                entry.rank
            );
            let source_id = if weekly {
                format!("weekly:{source_id}")
            } else {
                source_id
            };
            let source_digest = blake3::hash(&serde_json::to_vec(entry)?)
                .to_hex()
                .to_string();
            let event = LeagueMemoryEvent {
                event_id: stable_event_id("ranking", &season_id, &source_id),
                kind: LeagueMemoryEventKind::Ranking,
                season_id: season_id.clone(),
                season_year: season.season_year,
                day,
                source_id,
                primary_program_id: entry.program_id.to_string(),
                secondary_program_id: None,
                home_score: None,
                away_score: None,
                poll: Some(*poll),
                rank: Some(entry.rank),
                score_basis_points: Some(entry.score_basis_points),
                program_event: None,
                explanations: Vec::new(),
                source_digest,
            };
            insert_exact_event(state, event)?;
        }
    }
    let Some((controlled_program_id, programs_history)) = programs_source else {
        state.source_season_revision = season.revision;
        state.source_season_digest = season_snapshot_digest(season, world)?;
        return validate_state(state);
    };
    for record in programs_history
        .iter()
        .filter(|record| record.season == season.season_year && record.day <= season.current_day)
    {
        let source_id = format!("{}:{}", record.sequence, record.event);
        let source_digest = blake3::hash(&serde_json::to_vec(record)?)
            .to_hex()
            .to_string();
        let event = LeagueMemoryEvent {
            event_id: stable_event_id("program", &season_id, &source_id),
            kind: LeagueMemoryEventKind::Program,
            season_id: season_id.clone(),
            season_year: season.season_year,
            day: record.day,
            source_id,
            primary_program_id: controlled_program_id.clone(),
            secondary_program_id: record.counterparty_program_id.clone(),
            home_score: None,
            away_score: None,
            poll: None,
            rank: None,
            score_basis_points: None,
            program_event: Some(record.event.clone()),
            explanations: record.explanations.clone(),
            source_digest,
        };
        insert_exact_event(state, event)?;
    }
    state.source_season_revision = season.revision;
    state.source_season_digest = season_snapshot_digest(season, world)?;
    validate_state(state)
}

fn insert_exact_event(
    state: &mut LeagueMemoryState,
    event: LeagueMemoryEvent,
) -> Result<(), PersistenceError> {
    if let Some(existing) = state.events.get(&event.event_id) {
        if existing != &event {
            return Err(PersistenceError::LeagueMemoryDigestMismatch);
        }
    } else {
        state.events.insert(event.event_id.clone(), event);
    }
    Ok(())
}

fn insert_normalized_event(
    connection: &Connection,
    index: &mut LeagueMemoryIndexState,
    event: &LeagueMemoryEvent,
) -> Result<(), PersistenceError> {
    if let Some((existing, _)) = load_normalized_event(connection, &event.event_id)? {
        if existing != *event {
            return Err(PersistenceError::LeagueMemoryDigestMismatch);
        }
        return Ok(());
    }
    let payload = serde_json::to_string(event)?;
    let payload_hash = blake3::hash(payload.as_bytes()).to_hex().to_string();
    connection.execute(
        "INSERT INTO league_memory_events (
            event_id, kind, season_id, season_year, day, source_id, source_digest,
            payload_hash, payload_json, is_read
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0)",
        params![
            event.event_id,
            kind_label(event.kind),
            event.season_id,
            event.season_year,
            event.day,
            event.source_id,
            event.source_digest,
            payload_hash,
            payload,
        ],
    )?;
    index.event_count = index.event_count.saturating_add(1);
    index.event_root_digest = xor_digest(&index.event_root_digest, &event_row_digest(event)?)?;
    let summary = index
        .seasons
        .get_mut(&event.season_id)
        .ok_or(PersistenceError::LeagueMemoryDigestMismatch)?;
    summary.total_event_count = summary.total_event_count.saturating_add(1);
    summary.unread_event_count = summary.unread_event_count.saturating_add(1);
    match event.kind {
        LeagueMemoryEventKind::Final => {
            summary.final_count = summary.final_count.saturating_add(1);
        }
        LeagueMemoryEventKind::Ranking => {
            summary.ranking_count = summary.ranking_count.saturating_add(1);
        }
        LeagueMemoryEventKind::Program => {
            summary.program_count = summary.program_count.saturating_add(1);
        }
    }
    Ok(())
}

fn load_normalized_event(
    connection: &Connection,
    event_id: &str,
) -> Result<Option<(LeagueMemoryEvent, bool)>, PersistenceError> {
    let row = connection
        .query_row(
            "SELECT payload_hash, payload_json, is_read
             FROM league_memory_events WHERE event_id = ?1",
            [event_id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, bool>(2)?,
                ))
            },
        )
        .optional()?;
    let Some((payload_hash, payload, is_read)) = row else {
        return Ok(None);
    };
    if payload_hash != blake3::hash(payload.as_bytes()).to_hex().to_string() {
        return Err(PersistenceError::LeagueMemoryDigestMismatch);
    }
    let event: LeagueMemoryEvent = serde_json::from_str(&payload)?;
    if event.event_id != event_id
        || event.event_id
            != stable_event_id(kind_label(event.kind), &event.season_id, &event.source_id)
        || !valid_digest(&event.source_digest)
        || !valid_event_shape(&event)
    {
        return Err(PersistenceError::LeagueMemoryDigestMismatch);
    }
    Ok(Some((event, is_read)))
}

fn set_normalized_event_read(
    connection: &Connection,
    event_id: &str,
    read: bool,
) -> Result<(), PersistenceError> {
    let updated = connection.execute(
        "UPDATE league_memory_events SET is_read = ?1
         WHERE event_id = ?2 AND is_read = ?3",
        params![read, event_id, !read],
    )?;
    if updated != 1 {
        return Err(PersistenceError::LeagueMemoryRevisionConflict);
    }
    Ok(())
}

fn zero_digest() -> String {
    "0".repeat(64)
}

fn event_row_digest(event: &LeagueMemoryEvent) -> Result<String, PersistenceError> {
    let bytes = serde_json::to_vec(&("cbb-dynasty/league-memory-event-row/v1", event))?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

fn read_event_digest(event_id: &str) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-dynasty/league-memory-read/v1\0");
    hasher.update(event_id.as_bytes());
    hasher.finalize().to_hex().to_string()
}

fn xor_digest(left: &str, right: &str) -> Result<String, PersistenceError> {
    if !valid_digest(left) || !valid_digest(right) {
        return Err(PersistenceError::LeagueMemoryDigestMismatch);
    }
    let mut output = String::with_capacity(64);
    for index in (0..64).step_by(2) {
        let left_byte = u8::from_str_radix(&left[index..index + 2], 16)
            .map_err(|_| PersistenceError::LeagueMemoryDigestMismatch)?;
        let right_byte = u8::from_str_radix(&right[index..index + 2], 16)
            .map_err(|_| PersistenceError::LeagueMemoryDigestMismatch)?;
        use std::fmt::Write as _;
        write!(&mut output, "{:02x}", left_byte ^ right_byte)
            .map_err(|_| PersistenceError::LeagueMemoryDigestMismatch)?;
    }
    Ok(output)
}

fn stable_event_id(kind: &str, season_id: &str, source_id: &str) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-dynasty/league-memory-event/v1\0");
    hasher.update(kind.as_bytes());
    hasher.update(&[0]);
    hasher.update(season_id.as_bytes());
    hasher.update(&[0]);
    hasher.update(source_id.as_bytes());
    format!("lm-{}", &hasher.finalize().to_hex()[..32])
}

fn poll_label(poll: PollKind) -> &'static str {
    match poll {
        PollKind::Media => "media",
        PollKind::Coaches => "coaches",
        PollKind::Analytics => "analytics",
        PollKind::TournamentResume => "tournament-resume",
    }
}

pub fn league_memory_state_digest(state: &LeagueMemoryState) -> Result<String, PersistenceError> {
    league_memory_index_digest(&index_from_full_state(state)?)
}

fn league_memory_index_digest(index: &LeagueMemoryIndexState) -> Result<String, PersistenceError> {
    let mut canonical = index.clone();
    canonical.authoritative_digest.clear();
    Ok(blake3::hash(&serde_json::to_vec(&(
        "cbb-dynasty/league-memory-index/v1",
        canonical,
    ))?)
    .to_hex()
    .to_string())
}

fn index_from_full_state(
    state: &LeagueMemoryState,
) -> Result<LeagueMemoryIndexState, PersistenceError> {
    let authority = league_memory_authority(state);
    let mut event_root_digest = zero_digest();
    for event in state.events.values() {
        event_root_digest = xor_digest(&event_root_digest, &event_row_digest(event)?)?;
    }
    let mut read_root_digest = zero_digest();
    for event_id in &state.read_event_ids {
        read_root_digest = xor_digest(&read_root_digest, &read_event_digest(event_id))?;
    }
    Ok(LeagueMemoryIndexState {
        schema_version: state.schema_version,
        revision: state.revision,
        authoritative_digest: state.authoritative_digest.clone(),
        current_season_id: state.current_season_id.clone(),
        current_season_year: state.current_season_year,
        source_season_revision: state.source_season_revision,
        source_season_digest: state.source_season_digest.clone(),
        archived_season_ids: state.archived_season_ids.clone(),
        seasons: authority
            .seasons
            .into_iter()
            .map(|season| (season.season_id.clone(), season))
            .collect(),
        event_count: state.events.len() as u64,
        event_root_digest,
        read_count: state.read_event_ids.len() as u64,
        read_root_digest,
    })
}

pub fn league_memory_authority(state: &LeagueMemoryState) -> LeagueMemoryAuthority {
    let mut summaries = BTreeMap::<String, LeagueMemorySeasonSummary>::new();
    summaries.insert(
        state.current_season_id.clone(),
        LeagueMemorySeasonSummary {
            season_id: state.current_season_id.clone(),
            season_year: state.current_season_year,
            total_event_count: 0,
            unread_event_count: 0,
            final_count: 0,
            ranking_count: 0,
            program_count: 0,
        },
    );
    for season_id in &state.archived_season_ids {
        summaries.insert(
            season_id.clone(),
            LeagueMemorySeasonSummary {
                season_id: season_id.clone(),
                season_year: 0,
                total_event_count: 0,
                unread_event_count: 0,
                final_count: 0,
                ranking_count: 0,
                program_count: 0,
            },
        );
    }
    for event in state.events.values() {
        if let Some(summary) = summaries.get_mut(&event.season_id) {
            summary.season_year = event.season_year;
            summary.total_event_count = summary.total_event_count.saturating_add(1);
            if !state.read_event_ids.contains(&event.event_id) {
                summary.unread_event_count = summary.unread_event_count.saturating_add(1);
            }
            match event.kind {
                LeagueMemoryEventKind::Final => {
                    summary.final_count = summary.final_count.saturating_add(1);
                }
                LeagueMemoryEventKind::Ranking => {
                    summary.ranking_count = summary.ranking_count.saturating_add(1);
                }
                LeagueMemoryEventKind::Program => {
                    summary.program_count = summary.program_count.saturating_add(1);
                }
            }
        }
    }
    let mut seasons = summaries.into_values().collect::<Vec<_>>();
    seasons.sort_by(|left, right| {
        right
            .season_year
            .cmp(&left.season_year)
            .then_with(|| left.season_id.cmp(&right.season_id))
    });
    LeagueMemoryAuthority {
        schema_version: state.schema_version,
        revision: state.revision,
        authoritative_digest: state.authoritative_digest.clone(),
        current_season_id: state.current_season_id.clone(),
        current_season_year: state.current_season_year,
        source_season_revision: state.source_season_revision,
        source_season_digest: state.source_season_digest.clone(),
        seasons,
    }
}

fn index_authority(index: &LeagueMemoryIndexState) -> LeagueMemoryAuthority {
    let mut seasons = index.seasons.values().cloned().collect::<Vec<_>>();
    seasons.sort_by(|left, right| {
        right
            .season_year
            .cmp(&left.season_year)
            .then_with(|| left.season_id.cmp(&right.season_id))
    });
    LeagueMemoryAuthority {
        schema_version: index.schema_version,
        revision: index.revision,
        authoritative_digest: index.authoritative_digest.clone(),
        current_season_id: index.current_season_id.clone(),
        current_season_year: index.current_season_year,
        source_season_revision: index.source_season_revision,
        source_season_digest: index.source_season_digest.clone(),
        seasons,
    }
}

fn validate_authority(authority: &LeagueMemoryAuthority) -> Result<(), PersistenceError> {
    let current = authority
        .seasons
        .iter()
        .find(|season| season.season_id == authority.current_season_id);
    let unique_ids = authority
        .seasons
        .iter()
        .map(|season| &season.season_id)
        .collect::<BTreeSet<_>>();
    if authority.schema_version != LEAGUE_MEMORY_SCHEMA_VERSION
        || !valid_digest(&authority.authoritative_digest)
        || !valid_digest(&authority.source_season_digest)
        || authority.seasons.is_empty()
        || authority.seasons.len() > 512
        || unique_ids.len() != authority.seasons.len()
        || current.is_none_or(|season| season.season_year != authority.current_season_year)
        || authority.seasons.iter().any(|season| {
            season.season_id.is_empty()
                || season.season_year < 2020
                || season.unread_event_count > season.total_event_count
                || season
                    .final_count
                    .saturating_add(season.ranking_count)
                    .saturating_add(season.program_count)
                    != season.total_event_count
        })
    {
        return Err(PersistenceError::LeagueMemoryDigestMismatch);
    }
    Ok(())
}

fn validate_index(index: &LeagueMemoryIndexState) -> Result<(), PersistenceError> {
    validate_authority(&index_authority(index))?;
    let summary_event_count = index
        .seasons
        .values()
        .map(|season| season.total_event_count)
        .sum::<u64>();
    let summary_unread_count = index
        .seasons
        .values()
        .map(|season| season.unread_event_count)
        .sum::<u64>();
    if !valid_digest(&index.event_root_digest)
        || !valid_digest(&index.read_root_digest)
        || summary_event_count != index.event_count
        || index.event_count.saturating_sub(index.read_count) != summary_unread_count
        || index.read_count > index.event_count
        || index.archived_season_ids.len().saturating_add(1) != index.seasons.len()
        || index.seasons.keys().any(|season_id| {
            season_id != &index.current_season_id && !index.archived_season_ids.contains(season_id)
        })
    {
        return Err(PersistenceError::LeagueMemoryDigestMismatch);
    }
    Ok(())
}

fn league_memory_page_from_rows(
    connection: &Connection,
    index: &LeagueMemoryIndexState,
    season_id: Option<&str>,
    kind: Option<LeagueMemoryEventKind>,
    cursor: Option<&str>,
    limit: u16,
) -> Result<LeagueMemoryPage, PersistenceError> {
    let selected_season_id = season_id.unwrap_or(&index.current_season_id);
    let summary = index.seasons.get(selected_season_id).ok_or_else(|| {
        PersistenceError::InvalidLeagueMemoryState(
            "league-memory page requested an unknown season".to_owned(),
        )
    })?;
    let kind_text = kind.map(kind_label);
    let cursor_boundary = cursor
        .map(|cursor| {
            let loaded = load_normalized_event(connection, cursor)?.ok_or_else(|| {
                PersistenceError::InvalidLeagueMemoryState(
                    "league-memory cursor is outside the selected source".to_owned(),
                )
            })?;
            if loaded.0.season_id != selected_season_id
                || kind.is_some_and(|kind| loaded.0.kind != kind)
            {
                return Err(PersistenceError::InvalidLeagueMemoryState(
                    "league-memory cursor is outside the selected source".to_owned(),
                ));
            }
            Ok((loaded.0.day, cursor.to_owned()))
        })
        .transpose()?;
    let mut sql = String::from(
        "SELECT payload_hash, payload_json, is_read FROM league_memory_events
         WHERE season_id = ?",
    );
    let mut values = vec![rusqlite::types::Value::Text(selected_season_id.to_owned())];
    if let Some(kind_text) = kind_text {
        sql.push_str(" AND kind = ?");
        values.push(rusqlite::types::Value::Text(kind_text.to_owned()));
    }
    if let Some((day, event_id)) = cursor_boundary {
        sql.push_str(" AND (day < ? OR (day = ? AND event_id < ?))");
        values.push(rusqlite::types::Value::Integer(i64::from(day)));
        values.push(rusqlite::types::Value::Integer(i64::from(day)));
        values.push(rusqlite::types::Value::Text(event_id));
    }
    sql.push_str(" ORDER BY day DESC, event_id DESC LIMIT ?");
    values.push(rusqlite::types::Value::Integer(i64::from(limit) + 1));
    let mut statement = connection.prepare(&sql)?;
    let rows = statement.query_map(rusqlite::params_from_iter(values), |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, bool>(2)?,
        ))
    })?;
    let mut decoded = Vec::new();
    for row in rows {
        let (payload_hash, payload, is_read) = row?;
        if payload_hash != blake3::hash(payload.as_bytes()).to_hex().to_string() {
            return Err(PersistenceError::LeagueMemoryDigestMismatch);
        }
        let event: LeagueMemoryEvent = serde_json::from_str(&payload)?;
        if event.season_id != selected_season_id
            || kind.is_some_and(|kind| event.kind != kind)
            || event.event_id
                != stable_event_id(kind_label(event.kind), &event.season_id, &event.source_id)
            || !valid_digest(&event.source_digest)
            || !valid_event_shape(&event)
        {
            return Err(PersistenceError::LeagueMemoryDigestMismatch);
        }
        decoded.push((event, is_read));
    }
    let has_more = decoded.len() > usize::from(limit);
    if has_more {
        decoded.pop();
    }
    let read_event_ids = decoded
        .iter()
        .filter(|(_, is_read)| *is_read)
        .map(|(event, _)| event.event_id.clone())
        .collect();
    let events = decoded
        .into_iter()
        .map(|(event, _)| event)
        .collect::<Vec<_>>();
    let total_event_count = match kind {
        None => summary.total_event_count,
        Some(LeagueMemoryEventKind::Final) => summary.final_count,
        Some(LeagueMemoryEventKind::Ranking) => summary.ranking_count,
        Some(LeagueMemoryEventKind::Program) => summary.program_count,
    };
    let unread_event_count = if kind.is_none() {
        summary.unread_event_count
    } else {
        connection.query_row(
            "SELECT COUNT(*) FROM league_memory_events
             WHERE season_id = ?1 AND kind = ?2 AND is_read = 0",
            params![selected_season_id, kind_text],
            |row| row.get::<_, u64>(0),
        )?
    };
    let next_cursor = has_more
        .then(|| events.last().map(|event| event.event_id.clone()))
        .flatten();
    if events.len() > usize::from(limit) {
        return Err(PersistenceError::InvalidLeagueMemoryState(
            "league-memory page exceeded its bounded limit".to_owned(),
        ));
    }
    Ok(LeagueMemoryPage {
        authority: index_authority(index),
        selected_season_id: selected_season_id.to_owned(),
        kind,
        events,
        read_event_ids,
        total_event_count,
        unread_event_count,
        next_cursor,
    })
}

fn load_full_state(
    connection: &Connection,
    index: &LeagueMemoryIndexState,
) -> Result<LeagueMemoryState, PersistenceError> {
    let mut statement = connection.prepare(
        "SELECT event_id, payload_hash, payload_json, is_read
         FROM league_memory_events ORDER BY event_id",
    )?;
    let rows = statement.query_map([], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, bool>(3)?,
        ))
    })?;
    let mut events = BTreeMap::new();
    let mut read_event_ids = BTreeSet::new();
    for row in rows {
        let (event_id, payload_hash, payload, is_read) = row?;
        if payload_hash != blake3::hash(payload.as_bytes()).to_hex().to_string() {
            return Err(PersistenceError::LeagueMemoryDigestMismatch);
        }
        let event: LeagueMemoryEvent = serde_json::from_str(&payload)?;
        if event.event_id != event_id || !valid_event_shape(&event) {
            return Err(PersistenceError::LeagueMemoryDigestMismatch);
        }
        if is_read {
            read_event_ids.insert(event_id.clone());
        }
        events.insert(event_id, event);
    }
    let state = LeagueMemoryState {
        schema_version: index.schema_version,
        revision: index.revision,
        authoritative_digest: index.authoritative_digest.clone(),
        current_season_id: index.current_season_id.clone(),
        current_season_year: index.current_season_year,
        source_season_revision: index.source_season_revision,
        source_season_digest: index.source_season_digest.clone(),
        archived_season_ids: index.archived_season_ids.clone(),
        events,
        read_event_ids,
    };
    validate_state(&state)?;
    if index_from_full_state(&state)? != *index {
        return Err(PersistenceError::LeagueMemoryDigestMismatch);
    }
    Ok(state)
}

fn validate_state(state: &LeagueMemoryState) -> Result<(), PersistenceError> {
    if state.schema_version != LEAGUE_MEMORY_SCHEMA_VERSION
        || state.current_season_id.is_empty()
        || !valid_digest(&state.source_season_digest)
        || state.archived_season_ids.contains(&state.current_season_id)
        || state.archived_season_ids.iter().any(String::is_empty)
        || state
            .read_event_ids
            .iter()
            .any(|event_id| !state.events.contains_key(event_id))
        || state.events.iter().any(|(event_id, event)| {
            event_id != &event.event_id
                || event.event_id
                    != stable_event_id(kind_label(event.kind), &event.season_id, &event.source_id)
                || !valid_digest(&event.source_digest)
                || event.primary_program_id.is_empty()
                || (event.season_id != state.current_season_id
                    && !state.archived_season_ids.contains(&event.season_id))
                || (event.season_id == state.current_season_id
                    && event.season_year != state.current_season_year)
                || !valid_event_shape(event)
        })
    {
        return Err(PersistenceError::InvalidLeagueMemoryState(
            "league-memory projection is malformed".to_owned(),
        ));
    }
    Ok(())
}

fn valid_event_shape(event: &LeagueMemoryEvent) -> bool {
    if event.source_id.is_empty() || event.source_id.len() > 256 || event.day > 365 {
        return false;
    }
    match event.kind {
        LeagueMemoryEventKind::Final => {
            event.secondary_program_id.is_some()
                && event.home_score.is_some_and(|score| score <= 500)
                && event.away_score.is_some_and(|score| score <= 500)
                && event.poll.is_none()
                && event.rank.is_none()
                && event.score_basis_points.is_none()
                && event.program_event.is_none()
                && event.explanations.is_empty()
        }
        LeagueMemoryEventKind::Ranking => {
            event.secondary_program_id.is_none()
                && event.home_score.is_none()
                && event.away_score.is_none()
                && event.poll.is_some()
                && event.rank.is_some_and(|rank| (1..=25).contains(&rank))
                && event.score_basis_points.is_some()
                && event.program_event.is_none()
                && event.explanations.is_empty()
        }
        LeagueMemoryEventKind::Program => {
            event.home_score.is_none()
                && event.away_score.is_none()
                && event.poll.is_none()
                && event.rank.is_none()
                && event.score_basis_points.is_none()
                && event
                    .program_event
                    .as_ref()
                    .is_some_and(|value| !value.is_empty() && value.len() <= 160)
                && event.explanations.len() <= 24
                && event
                    .explanations
                    .iter()
                    .all(|value| !value.is_empty() && value.len() <= 500)
        }
    }
}

fn kind_label(kind: LeagueMemoryEventKind) -> &'static str {
    match kind {
        LeagueMemoryEventKind::Final => "final",
        LeagueMemoryEventKind::Ranking => "ranking",
        LeagueMemoryEventKind::Program => "program",
    }
}

fn load_index(connection: &Connection) -> Result<Option<LeagueMemoryIndexState>, PersistenceError> {
    let row = connection
        .query_row(
            "SELECT schema_version, revision, authoritative_digest, payload_hash, payload_json
             FROM league_memory_state WHERE singleton = 1",
            [],
            |row| {
                Ok((
                    row.get::<_, u16>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                ))
            },
        )
        .optional()?;
    let Some((schema_version, revision, digest, payload_hash, payload)) = row else {
        return Ok(None);
    };
    if revision < 0 || payload_hash != blake3::hash(payload.as_bytes()).to_hex().to_string() {
        return Err(PersistenceError::LeagueMemoryDigestMismatch);
    }
    let index: LeagueMemoryIndexState = serde_json::from_str(&payload)?;
    validate_index(&index)?;
    if index.schema_version != schema_version
        || index.revision != revision as u64
        || index.authoritative_digest != digest
        || league_memory_index_digest(&index)? != digest
    {
        return Err(PersistenceError::LeagueMemoryDigestMismatch);
    }
    Ok(Some(index))
}

fn validate_expectation(
    current: Option<&LeagueMemoryIndexState>,
    expected_revision: Option<u64>,
    expected_digest: Option<&str>,
) -> Result<(), PersistenceError> {
    match (current, expected_revision, expected_digest) {
        (None, None, None) => Ok(()),
        (Some(_), None, None) => Ok(()),
        (Some(state), Some(revision), Some(digest))
            if state.revision == revision && state.authoritative_digest == digest =>
        {
            Ok(())
        }
        _ => Err(PersistenceError::LeagueMemoryRevisionConflict),
    }
}

fn write_index(
    connection: &Connection,
    current: Option<&LeagueMemoryIndexState>,
    next: &LeagueMemoryIndexState,
) -> Result<(), PersistenceError> {
    validate_index(next)?;
    let payload = serde_json::to_string(next)?;
    let payload_hash = blake3::hash(payload.as_bytes()).to_hex().to_string();
    let updated = match current {
        None => connection.execute(
            "INSERT INTO league_memory_state (
                singleton, schema_version, revision, authoritative_digest, payload_hash, payload_json
             ) VALUES (1, ?1, ?2, ?3, ?4, ?5)",
            params![next.schema_version, next.revision as i64, next.authoritative_digest, payload_hash, payload],
        )?,
        Some(current) => connection.execute(
            "UPDATE league_memory_state
             SET schema_version = ?1, revision = ?2, authoritative_digest = ?3,
                 payload_hash = ?4, payload_json = ?5, updated_at = CURRENT_TIMESTAMP
             WHERE singleton = 1 AND revision = ?6 AND authoritative_digest = ?7",
            params![
                next.schema_version,
                next.revision as i64,
                next.authoritative_digest,
                payload_hash,
                payload,
                current.revision as i64,
                current.authoritative_digest,
            ],
        )?,
    };
    if updated != 1 {
        return Err(PersistenceError::LeagueMemoryRevisionConflict);
    }
    Ok(())
}

fn insert_journal(
    connection: &Connection,
    request_id: &str,
    operation: &str,
    request_hash: &str,
    current: Option<&LeagueMemoryIndexState>,
    next: &LeagueMemoryIndexState,
) -> Result<(), PersistenceError> {
    let payload = serde_json::to_string(&index_authority(next))?;
    let payload_hash = blake3::hash(payload.as_bytes()).to_hex().to_string();
    let (journal_count, prior_audit_digest) =
        load_journal_anchor(connection)?.ok_or(PersistenceError::LeagueMemoryNotFound)?;
    let next_journal_count = journal_count
        .checked_add(1)
        .ok_or(PersistenceError::LeagueMemoryRevisionConflict)?;
    let previous_state_digest = current.map(|state| state.authoritative_digest.as_str());
    let previous_audit_digest = (journal_count > 0).then_some(prior_audit_digest.as_str());
    let audit_digest = journal_audit_digest(
        next_journal_count,
        next.revision,
        request_id,
        operation,
        request_hash,
        previous_state_digest,
        &next.authoritative_digest,
        &payload_hash,
        previous_audit_digest,
    )?;
    connection.execute(
        "INSERT INTO league_memory_journal (
            state_revision, request_id, operation, request_hash, previous_state_digest,
            state_digest, payload_hash, payload_json, previous_audit_digest, audit_digest
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            next.revision as i64,
            request_id,
            operation,
            request_hash,
            previous_state_digest,
            next.authoritative_digest,
            payload_hash,
            payload,
            previous_audit_digest,
            audit_digest,
        ],
    )?;
    let updated = connection.execute(
        "UPDATE league_memory_state
         SET journal_count = ?1, audit_digest = ?2, updated_at = CURRENT_TIMESTAMP
         WHERE singleton = 1 AND journal_count = ?3 AND audit_digest = ?4",
        params![
            next_journal_count as i64,
            audit_digest,
            journal_count as i64,
            prior_audit_digest,
        ],
    )?;
    if updated != 1 {
        return Err(PersistenceError::LeagueMemoryRevisionConflict);
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn journal_audit_digest(
    sequence: u64,
    state_revision: u64,
    request_id: &str,
    operation: &str,
    request_hash: &str,
    previous_state_digest: Option<&str>,
    state_digest: &str,
    payload_hash: &str,
    previous_audit_digest: Option<&str>,
) -> Result<String, PersistenceError> {
    let bytes = serde_json::to_vec(&(
        "cbb-dynasty/league-memory-journal/v1",
        sequence,
        state_revision,
        request_id,
        operation,
        request_hash,
        previous_state_digest,
        state_digest,
        payload_hash,
        previous_audit_digest,
    ))?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

fn load_journal_anchor(connection: &Connection) -> Result<Option<(u64, String)>, PersistenceError> {
    let row = connection
        .query_row(
            "SELECT journal_count, audit_digest FROM league_memory_state WHERE singleton = 1",
            [],
            |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
        )
        .optional()?;
    let Some((count, audit_digest)) = row else {
        return Ok(None);
    };
    if count < 0
        || (count == 0 && !audit_digest.is_empty())
        || (count > 0 && !valid_digest(&audit_digest))
    {
        return Err(PersistenceError::LeagueMemoryDigestMismatch);
    }
    Ok(Some((count as u64, audit_digest)))
}

fn validate_journal_tip(
    connection: &Connection,
    index: &LeagueMemoryIndexState,
) -> Result<(), PersistenceError> {
    let (count, audit_digest) =
        load_journal_anchor(connection)?.ok_or(PersistenceError::LeagueMemoryNotFound)?;
    let tip = connection
        .query_row(
            "SELECT sequence, state_digest, audit_digest
             FROM league_memory_journal ORDER BY sequence DESC LIMIT 1",
            [],
            |row| {
                Ok((
                    row.get::<_, u64>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                ))
            },
        )
        .optional()?;
    if !tip.is_some_and(|(sequence, state_digest, tip_audit)| {
        sequence == count && state_digest == index.authoritative_digest && tip_audit == audit_digest
    }) {
        return Err(PersistenceError::LeagueMemoryDigestMismatch);
    }
    Ok(())
}

fn load_replay(
    connection: &Connection,
    request_id: &str,
    operation: &str,
    request_hash: &str,
) -> Result<Option<LeagueMemoryPersistenceResult>, PersistenceError> {
    let row = connection
        .query_row(
            "SELECT operation, request_hash, state_digest, payload_hash, payload_json
             FROM league_memory_journal WHERE request_id = ?1",
            [request_id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                ))
            },
        )
        .optional()?;
    let Some((stored_operation, stored_hash, state_digest, payload_hash, payload)) = row else {
        return Ok(None);
    };
    if stored_operation != operation || stored_hash != request_hash {
        return Err(PersistenceError::LeagueMemoryRequestConflict);
    }
    if payload_hash != blake3::hash(payload.as_bytes()).to_hex().to_string() {
        return Err(PersistenceError::LeagueMemoryDigestMismatch);
    }
    let authority: LeagueMemoryAuthority = serde_json::from_str(&payload)?;
    validate_authority(&authority)?;
    if authority.authoritative_digest != state_digest {
        return Err(PersistenceError::LeagueMemoryDigestMismatch);
    }
    let current = load_index(connection)?.ok_or(PersistenceError::LeagueMemoryNotFound)?;
    if current.revision < authority.revision {
        return Err(PersistenceError::LeagueMemoryDigestMismatch);
    }
    Ok(Some(LeagueMemoryPersistenceResult {
        authority,
        idempotent_replay: true,
    }))
}

fn validate_request(request_id: &str, request_hash: &str) -> Result<(), PersistenceError> {
    if request_id.is_empty()
        || request_id.len() > 128
        || !request_id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b':' | b'.'))
        || !valid_digest(request_hash)
    {
        return Err(PersistenceError::InvalidLeagueMemoryState(
            "league-memory request identity is malformed".to_owned(),
        ));
    }
    Ok(())
}

pub(super) fn validate_league_memory_history(
    connection: &Connection,
) -> Result<
    (
        Option<LeagueMemoryIndexState>,
        Vec<LeagueMemoryJournalDigest>,
    ),
    PersistenceError,
> {
    let current = load_index(connection)?;
    let anchor = load_journal_anchor(connection)?;
    let mut statement = connection.prepare(
        "SELECT sequence, state_revision, request_id, operation, request_hash,
                previous_state_digest, state_digest, payload_hash, payload_json,
                previous_audit_digest, audit_digest
         FROM league_memory_journal ORDER BY sequence",
    )?;
    let rows = statement.query_map([], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, i64>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, String>(3)?,
            row.get::<_, String>(4)?,
            row.get::<_, Option<String>>(5)?,
            row.get::<_, String>(6)?,
            row.get::<_, String>(7)?,
            row.get::<_, String>(8)?,
            row.get::<_, Option<String>>(9)?,
            row.get::<_, String>(10)?,
        ))
    })?;
    let mut journal = Vec::new();
    let mut last_authority = None;
    for row in rows {
        let (
            sequence,
            revision,
            request_id,
            operation,
            request_hash,
            previous_state_digest,
            digest,
            payload_hash,
            payload,
            previous_audit_digest,
            audit_digest,
        ) = row?;
        if sequence <= 0
            || revision < 0
            || sequence as usize != journal.len() + 1
            || !matches!(operation.as_str(), SYNC_OPERATION | SET_READ_OPERATION)
        {
            return Err(PersistenceError::LeagueMemoryDigestMismatch);
        }
        validate_request(&request_id, &request_hash)
            .map_err(|_| PersistenceError::LeagueMemoryDigestMismatch)?;
        let expected_previous_state = journal
            .last()
            .map(|entry: &LeagueMemoryJournalDigest| entry.state_digest.as_str());
        let expected_previous_audit = journal
            .last()
            .map(|entry: &LeagueMemoryJournalDigest| entry.audit_digest.as_str());
        if previous_state_digest.as_deref() != expected_previous_state
            || previous_audit_digest.as_deref() != expected_previous_audit
            || payload_hash != blake3::hash(payload.as_bytes()).to_hex().to_string()
        {
            return Err(PersistenceError::LeagueMemoryDigestMismatch);
        }
        let authority: LeagueMemoryAuthority = serde_json::from_str(&payload)?;
        validate_authority(&authority)?;
        if authority.revision != revision as u64
            || authority.authoritative_digest != digest
            || audit_digest
                != journal_audit_digest(
                    sequence as u64,
                    revision as u64,
                    &request_id,
                    &operation,
                    &request_hash,
                    previous_state_digest.as_deref(),
                    &digest,
                    &payload_hash,
                    previous_audit_digest.as_deref(),
                )?
        {
            return Err(PersistenceError::LeagueMemoryDigestMismatch);
        }
        match journal.last() {
            None if authority.revision == 0 => {}
            Some(previous) if authority.revision == previous.state_revision.saturating_add(1) => {}
            _ => return Err(PersistenceError::LeagueMemoryDigestMismatch),
        }
        journal.push(LeagueMemoryJournalDigest {
            sequence: sequence as u64,
            state_revision: authority.revision,
            request_id,
            operation,
            request_hash,
            previous_state_digest,
            state_digest: digest,
            payload_hash,
            previous_audit_digest,
            audit_digest,
        });
        last_authority = Some(authority);
    }
    match (current.as_ref(), anchor, journal.last(), last_authority) {
        (None, None, None, None) => {}
        (Some(state), Some((count, audit_digest)), Some(last), Some(authority))
            if count == journal.len() as u64
                && audit_digest == last.audit_digest
                && state.revision == last.state_revision
                && state.authoritative_digest == last.state_digest
                && index_authority(state) == authority => {}
        _ => return Err(PersistenceError::LeagueMemoryDigestMismatch),
    }
    Ok((current, journal))
}

pub(super) fn validate_league_memory_backup_history(
    connection: &Connection,
) -> Result<LeagueMemoryBackupValidation, PersistenceError> {
    let (index, journal) = validate_league_memory_history(connection)?;
    let normalized_digest = index
        .as_ref()
        .map(|index| validate_normalized_event_roots(connection, index))
        .transpose()?;
    Ok((index, journal, normalized_digest))
}

fn validate_normalized_event_roots(
    connection: &Connection,
    index: &LeagueMemoryIndexState,
) -> Result<String, PersistenceError> {
    let mut summaries = index
        .seasons
        .values()
        .map(|season| {
            (
                season.season_id.clone(),
                LeagueMemorySeasonSummary {
                    season_id: season.season_id.clone(),
                    season_year: season.season_year,
                    total_event_count: 0,
                    unread_event_count: 0,
                    final_count: 0,
                    ranking_count: 0,
                    program_count: 0,
                },
            )
        })
        .collect::<BTreeMap<_, _>>();
    let mut event_count = 0_u64;
    let mut read_count = 0_u64;
    let mut event_root = zero_digest();
    let mut read_root = zero_digest();
    let mut statement = connection.prepare(
        "SELECT event_id, payload_hash, payload_json, is_read
         FROM league_memory_events ORDER BY event_id",
    )?;
    let rows = statement.query_map([], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, bool>(3)?,
        ))
    })?;
    for row in rows {
        let (event_id, payload_hash, payload, is_read) = row?;
        if payload_hash != blake3::hash(payload.as_bytes()).to_hex().to_string() {
            return Err(PersistenceError::LeagueMemoryDigestMismatch);
        }
        let event: LeagueMemoryEvent = serde_json::from_str(&payload)?;
        if event.event_id != event_id
            || event.event_id
                != stable_event_id(kind_label(event.kind), &event.season_id, &event.source_id)
            || !valid_digest(&event.source_digest)
            || !valid_event_shape(&event)
        {
            return Err(PersistenceError::LeagueMemoryDigestMismatch);
        }
        let summary = summaries
            .get_mut(&event.season_id)
            .ok_or(PersistenceError::LeagueMemoryDigestMismatch)?;
        event_count = event_count.saturating_add(1);
        event_root = xor_digest(&event_root, &event_row_digest(&event)?)?;
        summary.total_event_count = summary.total_event_count.saturating_add(1);
        match event.kind {
            LeagueMemoryEventKind::Final => {
                summary.final_count = summary.final_count.saturating_add(1);
            }
            LeagueMemoryEventKind::Ranking => {
                summary.ranking_count = summary.ranking_count.saturating_add(1);
            }
            LeagueMemoryEventKind::Program => {
                summary.program_count = summary.program_count.saturating_add(1);
            }
        }
        if is_read {
            read_count = read_count.saturating_add(1);
            read_root = xor_digest(&read_root, &read_event_digest(&event_id))?;
        } else {
            summary.unread_event_count = summary.unread_event_count.saturating_add(1);
        }
    }
    if event_count != index.event_count
        || read_count != index.read_count
        || event_root != index.event_root_digest
        || read_root != index.read_root_digest
        || summaries != index.seasons
    {
        return Err(PersistenceError::LeagueMemoryDigestMismatch);
    }
    Ok(blake3::hash(&serde_json::to_vec(&(
        "cbb-dynasty/league-memory-normalized/v1",
        event_count,
        event_root,
        read_count,
        read_root,
    ))?)
    .to_hex()
    .to_string())
}

#[cfg(test)]
mod tests {
    use std::time::Instant;

    use tempfile::tempdir;

    use super::*;

    fn request_hash(label: &str) -> String {
        blake3::hash(label.as_bytes()).to_hex().to_string()
    }

    fn journal_count(store: &SaveStore) -> u64 {
        store
            .connection
            .query_row("SELECT COUNT(*) FROM league_memory_journal", [], |row| {
                row.get::<_, u64>(0)
            })
            .expect("league-memory journal count")
    }

    #[test]
    fn division_one_records_publications_only_once() {
        let directory = tempdir().unwrap();
        let mut store = SaveStore::open(&directory.path().join("polls.sqlite")).unwrap();
        store.create_division_one_world(8675309).unwrap();
        for (day, expected) in [(0, 50), (160, 50), (168, 150), (171, 150), (175, 250)] {
            let season = store.load_season_snapshot().unwrap().unwrap();
            if day > season.current_day {
                store.advance_world_days(day - season.current_day).unwrap();
            }
            let request = format!("rankings-{day}");
            let result = store
                .sync_league_memory(&request, &request_hash(&request), None, None)
                .unwrap();
            assert_eq!(result.authority.seasons[0].ranking_count, expected);
        }
    }

    #[test]
    fn league_memory_is_replay_safe_zero_write_on_reload_and_tamper_evident() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("league-memory.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open save");
        store
            .create_generated_world(4_218, 2026)
            .expect("create world");
        store.advance_world_days(160).expect("advance to games");
        let before = store
            .load_season_snapshot()
            .expect("load season")
            .expect("season");
        let games = before
            .schedule
            .games
            .iter()
            .filter(|game| game.day == before.current_day)
            .take(2)
            .collect::<Vec<_>>();
        let results = games
            .iter()
            .enumerate()
            .map(|(index, game)| ScheduledGameResult {
                game_id: game.id.clone(),
                home_score: 81 + index as u16,
                away_score: 70 + index as u16,
            })
            .collect::<Vec<_>>();
        store
            .persist_scheduled_game_results(before.revision, &results)
            .expect("persist finals");

        let first = store
            .sync_league_memory("memory-sync-1", &request_hash("sync-1"), None, None)
            .expect("initial sync");
        assert!(!first.idempotent_replay);
        assert_eq!(first.authority.revision, 0);
        assert_eq!(journal_count(&store), 1);
        let final_event_id = store
            .load_league_memory_page(None, Some(LeagueMemoryEventKind::Final), None, 100)
            .expect("load finals page")
            .events
            .first()
            .map(|event| event.event_id.clone())
            .expect("league-wide final event");

        let read = store
            .set_league_memory_read(
                "memory-read-1",
                &request_hash("read-1"),
                first.authority.revision,
                &first.authority.authoritative_digest,
                &final_event_id,
                true,
            )
            .expect("mark read");
        assert_eq!(read.authority.revision, 1);
        assert_eq!(journal_count(&store), 2);

        let no_change = store
            .sync_league_memory("memory-sync-2", &request_hash("sync-2"), None, None)
            .expect("zero-write source sync");
        assert!(no_change.idempotent_replay);
        assert_eq!(no_change.authority.revision, read.authority.revision);
        assert_eq!(
            no_change.authority.authoritative_digest,
            read.authority.authoritative_digest
        );
        assert!(
            store
                .load_league_memory_state()
                .expect("load state after no-op")
                .expect("league-memory state")
                .read_event_ids
                .contains(&final_event_id)
        );
        assert_eq!(journal_count(&store), 2);

        assert!(matches!(
            store.set_league_memory_read(
                "memory-stale",
                &request_hash("stale"),
                first.authority.revision,
                &first.authority.authoritative_digest,
                &final_event_id,
                false,
            ),
            Err(PersistenceError::LeagueMemoryRevisionConflict)
        ));
        let replay = store
            .set_league_memory_read(
                "memory-read-1",
                &request_hash("read-1"),
                first.authority.revision,
                &first.authority.authoritative_digest,
                &final_event_id,
                true,
            )
            .expect("read replay");
        assert!(replay.idempotent_replay);
        assert_eq!(replay.authority, read.authority);
        assert!(matches!(
            store.set_league_memory_read(
                "memory-read-1",
                &request_hash("conflicting-read"),
                read.authority.revision,
                &read.authority.authoritative_digest,
                &final_event_id,
                false,
            ),
            Err(PersistenceError::LeagueMemoryRequestConflict)
        ));

        let mut dangling = store
            .load_league_memory_state()
            .expect("load state for dangling-read validation")
            .expect("league-memory state");
        dangling.read_event_ids.insert("lm-dangling".to_owned());
        assert!(matches!(
            validate_state(&dangling),
            Err(PersistenceError::InvalidLeagueMemoryState(_))
        ));

        let persisted_state = store
            .load_league_memory_state()
            .expect("load persisted memory")
            .expect("league-memory state");
        drop(store);
        let reopened = SaveStore::open(&database_path).expect("reopen save");
        assert_eq!(
            reopened
                .load_league_memory_state()
                .expect("reload league memory"),
            Some(persisted_state)
        );
        assert_eq!(journal_count(&reopened), 2);
        assert!(
            SaveStore::backup_authoritative_digest(&reopened.connection, SAVE_SCHEMA_VERSION)
                .is_ok()
        );
        let (stored_payload_hash, stored_payload): (String, String) = reopened
            .connection
            .query_row(
                "SELECT payload_hash, payload_json FROM league_memory_events WHERE event_id = ?1",
                [&final_event_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("load event before tamper");
        let mut rewritten: serde_json::Value =
            serde_json::from_str(&stored_payload).expect("event JSON");
        rewritten["sourceDigest"] = serde_json::Value::String(request_hash("rewritten-source"));
        let rewritten_payload = serde_json::to_string(&rewritten).expect("rewritten event JSON");
        let rewritten_hash = blake3::hash(rewritten_payload.as_bytes())
            .to_hex()
            .to_string();
        reopened
            .connection
            .execute(
                "UPDATE league_memory_events SET payload_hash = ?1, payload_json = ?2
                 WHERE event_id = ?3",
                params![rewritten_hash, rewritten_payload, final_event_id],
            )
            .expect("rewrite self-consistent event row");
        assert!(matches!(
            SaveStore::backup_authoritative_digest(&reopened.connection, SAVE_SCHEMA_VERSION),
            Err(PersistenceError::LeagueMemoryDigestMismatch)
        ));
        reopened
            .connection
            .execute(
                "UPDATE league_memory_events SET payload_hash = ?1, payload_json = ?2
                 WHERE event_id = ?3",
                params![stored_payload_hash, stored_payload, final_event_id],
            )
            .expect("restore event row");
        reopened
            .connection
            .execute(
                "UPDATE league_memory_journal
                 SET previous_state_digest = ?1 WHERE sequence = 2",
                [request_hash("tampered-chain")],
            )
            .expect("tamper journal continuity");
        assert!(matches!(
            reopened.load_league_memory_state(),
            Err(PersistenceError::LeagueMemoryDigestMismatch)
        ));
    }

    #[test]
    fn league_memory_rollover_retains_selectable_archived_events_and_read_state() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("league-memory-rollover.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open save");
        let world = store
            .create_generated_world(8_104, 2026)
            .expect("create world");
        let season = store
            .load_season_snapshot()
            .expect("load season")
            .expect("season");
        let prior_season_id = "ssn_00002025".to_owned();
        let prior_source_id = "day-12:media:prior-program:1";
        let prior_event_id = stable_event_id("ranking", &prior_season_id, prior_source_id);
        let prior_event = LeagueMemoryEvent {
            event_id: prior_event_id.clone(),
            kind: LeagueMemoryEventKind::Ranking,
            season_id: prior_season_id.clone(),
            season_year: 2025,
            day: 12,
            source_id: prior_source_id.to_owned(),
            primary_program_id: season
                .schedule
                .games
                .first()
                .expect("scheduled game")
                .home_program_id
                .to_string(),
            secondary_program_id: None,
            home_score: None,
            away_score: None,
            poll: Some(PollKind::Media),
            rank: Some(1),
            score_basis_points: Some(10_000),
            program_event: None,
            explanations: Vec::new(),
            source_digest: request_hash("prior-source"),
        };
        let mut state = LeagueMemoryState {
            schema_version: LEAGUE_MEMORY_SCHEMA_VERSION,
            revision: 7,
            authoritative_digest: String::new(),
            current_season_id: prior_season_id.clone(),
            current_season_year: 2025,
            source_season_revision: 4,
            source_season_digest: request_hash("prior-season"),
            archived_season_ids: BTreeSet::new(),
            events: BTreeMap::from([(prior_event_id.clone(), prior_event)]),
            read_event_ids: BTreeSet::from([prior_event_id.clone()]),
        };
        merge_authoritative_sources(&mut state, &world, &season, None)
            .expect("roll over projection");
        assert_eq!(state.current_season_id, season.season_id.to_string());
        assert!(state.archived_season_ids.contains(&prior_season_id));
        assert!(state.events.contains_key(&prior_event_id));
        assert!(state.read_event_ids.contains(&prior_event_id));
    }

    #[test]
    fn league_memory_pages_and_journal_remain_bounded_at_thirty_seasons() {
        const SEASONS: u16 = 30;
        const GAMES_PER_SEASON: usize = 5_642;
        const MAX_BOUNDARY_BYTES: usize = 256 * 1024;

        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("league-memory-scale.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open save");
        let transaction = store
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .expect("scale transaction");
        let current_year = 2026 + SEASONS - 1;
        let current_season_id = format!("ssn_{current_year:08}");
        let mut index = LeagueMemoryIndexState {
            schema_version: LEAGUE_MEMORY_SCHEMA_VERSION,
            revision: 0,
            authoritative_digest: String::new(),
            current_season_id: current_season_id.clone(),
            current_season_year: current_year,
            source_season_revision: 1,
            source_season_digest: request_hash("scale-season-source"),
            archived_season_ids: BTreeSet::new(),
            seasons: BTreeMap::new(),
            event_count: 0,
            event_root_digest: zero_digest(),
            read_count: 0,
            read_root_digest: zero_digest(),
        };
        for offset in 0..SEASONS {
            let year = 2026 + offset;
            let season_id = format!("ssn_{year:08}");
            if season_id != current_season_id {
                index.archived_season_ids.insert(season_id.clone());
            }
            index.seasons.insert(
                season_id.clone(),
                LeagueMemorySeasonSummary {
                    season_id,
                    season_year: year,
                    total_event_count: GAMES_PER_SEASON as u64,
                    unread_event_count: GAMES_PER_SEASON as u64,
                    final_count: GAMES_PER_SEASON as u64,
                    ranking_count: 0,
                    program_count: 0,
                },
            );
        }
        {
            let mut insert = transaction
                .prepare(
                    "INSERT INTO league_memory_events (
                        event_id, kind, season_id, season_year, day, source_id,
                        source_digest, payload_hash, payload_json, is_read
                     ) VALUES (?1, 'final', ?2, ?3, ?4, ?5, ?6, ?7, ?8, 0)",
                )
                .expect("prepare scale event insert");
            for offset in 0..SEASONS {
                let year = 2026 + offset;
                let season_id = format!("ssn_{year:08}");
                for sequence in 0..GAMES_PER_SEASON {
                    let source_id = format!("gam_{sequence:08}");
                    let event = LeagueMemoryEvent {
                        event_id: stable_event_id("final", &season_id, &source_id),
                        kind: LeagueMemoryEventKind::Final,
                        season_id: season_id.clone(),
                        season_year: year,
                        day: (sequence % 160 + 1) as u16,
                        source_id,
                        primary_program_id: "prg_00000001".to_owned(),
                        secondary_program_id: Some("prg_00000002".to_owned()),
                        home_score: Some(80 + (sequence % 20) as u16),
                        away_score: Some(60 + (sequence % 20) as u16),
                        poll: None,
                        rank: None,
                        score_basis_points: None,
                        program_event: None,
                        explanations: Vec::new(),
                        source_digest: request_hash(&format!("scale-source-{year}-{sequence}")),
                    };
                    let payload = serde_json::to_string(&event).expect("scale event payload");
                    let payload_hash = blake3::hash(payload.as_bytes()).to_hex().to_string();
                    insert
                        .execute(params![
                            event.event_id,
                            event.season_id,
                            event.season_year,
                            event.day,
                            event.source_id,
                            event.source_digest,
                            payload_hash,
                            payload,
                        ])
                        .expect("insert scale event");
                    index.event_root_digest = xor_digest(
                        &index.event_root_digest,
                        &event_row_digest(&event).expect("scale event digest"),
                    )
                    .expect("accumulate event root");
                    index.event_count = index.event_count.saturating_add(1);
                }
            }
        }
        index.authoritative_digest = league_memory_index_digest(&index).expect("index digest");
        write_index(&transaction, None, &index).expect("write scale index");
        insert_journal(
            &transaction,
            "scale-sync",
            SYNC_OPERATION,
            &request_hash("scale-sync"),
            None,
            &index,
        )
        .expect("write compact scale witness");
        transaction.commit().expect("commit scale authority");

        let singleton_bytes: u64 = store
            .connection
            .query_row(
                "SELECT length(payload_json) FROM league_memory_state WHERE singleton = 1",
                [],
                |row| row.get(0),
            )
            .expect("singleton bytes");
        let journal_bytes: u64 = store
            .connection
            .query_row(
                "SELECT length(payload_json) FROM league_memory_journal WHERE sequence = 1",
                [],
                |row| row.get(0),
            )
            .expect("journal bytes");
        let page_count: u64 = store
            .connection
            .pragma_query_value(None, "page_count", |row| row.get(0))
            .expect("page count");
        let page_size: u64 = store
            .connection
            .pragma_query_value(None, "page_size", |row| row.get(0))
            .expect("page size");
        assert!(singleton_bytes < 32 * 1024);
        assert!(journal_bytes < 32 * 1024);

        let mut latencies = Vec::new();
        for _ in 0..20 {
            let started = Instant::now();
            let page = store
                .load_league_memory_page(
                    Some(&current_season_id),
                    Some(LeagueMemoryEventKind::Final),
                    None,
                    100,
                )
                .expect("load scale page");
            latencies.push(started.elapsed());
            assert!(serde_json::to_vec(&page).expect("page JSON").len() < MAX_BOUNDARY_BYTES);
        }
        latencies.sort();
        let p95 = latencies[18];
        assert!(p95.as_millis() < 1_000, "p95 page load was {p95:?}");

        let mut cursor = None;
        let mut event_ids = BTreeSet::new();
        loop {
            let page = store
                .load_league_memory_page(
                    Some(&current_season_id),
                    Some(LeagueMemoryEventKind::Final),
                    cursor.as_deref(),
                    100,
                )
                .expect("walk scale pages");
            for event in page.events {
                assert!(event_ids.insert(event.event_id), "duplicate page event");
            }
            let Some(next) = page.next_cursor else {
                break;
            };
            cursor = Some(next);
        }
        assert_eq!(event_ids.len(), GAMES_PER_SEASON);
        eprintln!(
            "league-memory scale: events={}, singleton={}B, journal={}B, db={}B, p95={:?}",
            index.event_count,
            singleton_bytes,
            journal_bytes,
            page_count.saturating_mul(page_size),
            p95,
        );
    }
}
