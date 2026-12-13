use std::collections::BTreeSet;

use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64_STANDARD};
use serde::{Deserialize, Serialize, de::DeserializeOwned};

use super::*;

pub const POSTSEASON_PROGRESS_SCHEMA_VERSION: u16 = 1;
const POSTSEASON_PROGRESS_STATE_VERSION: &str = "postseason-progress-v1";
const REPLAY_ENVELOPE_VERSION: u16 = 1;
const REPLAY_CODEC: &str = "zstd";
const REPLAY_CODEC_VERSION: &str = "zstd-1.5.7-level-3";
const REPLAY_COMPRESSION_LEVEL: i32 = 3;
const MAX_REPLAY_UNCOMPRESSED_BYTES: usize = 8 * 1024 * 1024;
const MAX_REPLAY_STORED_BYTES: usize = 4 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PostseasonPendingGameRecord {
    pub game_id: String,
    pub home_program_id: String,
    pub away_program_id: String,
    pub result_digest: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PostseasonProgressRecord {
    pub progress_schema_version: u16,
    pub revision: u64,
    pub season_id: String,
    pub season_year: u16,
    pub controlled_program_id: String,
    pub authoritative_digest: String,
    pub payload_json: String,
    pub pending_game: Option<PostseasonPendingGameRecord>,
}

impl PostseasonProgressRecord {
    pub fn new(
        revision: u64,
        season_id: String,
        season_year: u16,
        controlled_program_id: String,
        payload_json: String,
        pending_game: Option<PostseasonPendingGameRecord>,
    ) -> Result<Self, PersistenceError> {
        let mut record = Self {
            progress_schema_version: POSTSEASON_PROGRESS_SCHEMA_VERSION,
            revision,
            season_id,
            season_year,
            controlled_program_id,
            authoritative_digest: String::new(),
            payload_json,
            pending_game,
        };
        validate_progress_shape(&record)?;
        record.authoritative_digest = progress_digest(&record)?;
        Ok(record)
    }

    pub fn verify_authoritative_digest(&self) -> Result<(), PersistenceError> {
        validate_progress_record(self)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PostseasonProgressPersistenceResult {
    pub record: PostseasonProgressRecord,
    pub checkpoint: OrchestrationCheckpointRecord,
    pub idempotent_replay: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PostseasonDetailedGamePersistenceResult {
    pub game: DetailedGameRecord,
    pub progress: PostseasonProgressRecord,
    pub checkpoint: OrchestrationCheckpointRecord,
    pub idempotent_replay: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ReplayCheckpoint {
    boundary_schema_version: u16,
    engine_version: String,
    sequence: u64,
    request_id: String,
    world_revision: u64,
    season_revision: u64,
    world_digest: String,
    season_digest: String,
    previous_checkpoint_digest: Option<String>,
    checkpoint_digest: String,
    payload_json: String,
}

impl From<&OrchestrationCheckpointRecord> for ReplayCheckpoint {
    fn from(value: &OrchestrationCheckpointRecord) -> Self {
        Self {
            boundary_schema_version: value.boundary_schema_version,
            engine_version: value.engine_version.clone(),
            sequence: value.sequence,
            request_id: value.request_id.clone(),
            world_revision: value.world_revision,
            season_revision: value.season_revision,
            world_digest: value.world_digest.clone(),
            season_digest: value.season_digest.clone(),
            previous_checkpoint_digest: value.previous_checkpoint_digest.clone(),
            checkpoint_digest: value.checkpoint_digest.clone(),
            payload_json: value.payload_json.clone(),
        }
    }
}

impl From<ReplayCheckpoint> for OrchestrationCheckpointRecord {
    fn from(value: ReplayCheckpoint) -> Self {
        Self {
            boundary_schema_version: value.boundary_schema_version,
            engine_version: value.engine_version,
            sequence: value.sequence,
            request_id: value.request_id,
            world_revision: value.world_revision,
            season_revision: value.season_revision,
            world_digest: value.world_digest,
            season_digest: value.season_digest,
            previous_checkpoint_digest: value.previous_checkpoint_digest,
            checkpoint_digest: value.checkpoint_digest,
            payload_json: value.payload_json,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ReplayResult {
    record: PostseasonProgressRecord,
    checkpoint: ReplayCheckpoint,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ReplayEnvelope {
    envelope_version: u16,
    codec: String,
    codec_version: String,
    uncompressed_length: u32,
    uncompressed_hash: String,
    stored_length: u32,
    stored_hash: String,
    data: String,
}

impl SaveStore {
    pub fn load_postseason_progress(
        &self,
    ) -> Result<Option<PostseasonProgressRecord>, PersistenceError> {
        let record = load_progress_record(&self.connection)?;
        validate_progress_journal(&self.connection, record.as_ref())?;
        Ok(record)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn persist_postseason_progress_with_orchestration(
        &mut self,
        request_id: &str,
        operation: &str,
        request_hash: &str,
        expected_revision: Option<u64>,
        expected_digest: Option<&str>,
        expected_checkpoint_digest: &str,
        next: PostseasonProgressRecord,
        cancel_before_persist: bool,
    ) -> Result<PostseasonProgressPersistenceResult, PersistenceError> {
        validate_request(request_id, operation, request_hash)?;
        validate_progress_record(&next)?;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;

        if let Some(replay) = load_replay(&transaction, request_id, operation, request_hash)? {
            return Ok(replay);
        }

        let save = load_authoritative_save_snapshot(&transaction)?;
        let season_record =
            load_season_record(&transaction)?.ok_or(PersistenceError::SeasonNotFound)?;
        let season = decode_season_record(season_record, &save.world)?;
        let control = load_dynasty_control_record(&transaction)?.ok_or(
            PersistenceError::InvalidPostseasonProgress(
                "postseason progress requires an active controlled program".to_owned(),
            ),
        )?;
        let previous_checkpoint = load_orchestration_record(&transaction)?
            .ok_or(PersistenceError::OrchestrationNotFound)?;
        validate_orchestration_record(&previous_checkpoint, &save.world, &season)?;
        validate_orchestration_payload_projection(&previous_checkpoint)?;
        if previous_checkpoint.checkpoint_digest != expected_checkpoint_digest {
            return Err(PersistenceError::OrchestrationRevisionConflict);
        }
        validate_source_authority(&next, &season, &control)?;

        let previous = load_progress_record(&transaction)?;
        validate_progress_journal(&transaction, previous.as_ref())?;
        match (&previous, expected_revision, expected_digest) {
            (None, None, None) if next.revision == 0 => {}
            (Some(current), Some(revision), Some(digest))
                if current.revision == revision
                    && current.authoritative_digest == digest
                    && next.revision
                        == current.revision.checked_add(1).ok_or_else(|| {
                            PersistenceError::InvalidPostseasonProgress(
                                "postseason progress revision overflow".to_owned(),
                            )
                        })? => {}
            (None, _, _) => return Err(PersistenceError::PostseasonProgressRevisionConflict),
            (Some(_), _, _) => {
                return Err(PersistenceError::PostseasonProgressRevisionConflict);
            }
        }

        let checkpoint = advance_postseason_checkpoint(
            &previous_checkpoint,
            request_id,
            next.revision,
            &next.authoritative_digest,
        )?;
        validate_next_recruiting_checkpoint(
            &checkpoint,
            &previous_checkpoint,
            &save.world,
            &season,
        )?;

        if cancel_before_persist {
            return Err(PersistenceError::PostseasonProgressCancelled);
        }

        let previous_digest = previous
            .as_ref()
            .map(|record| record.authoritative_digest.as_str());
        persist_progress_row(&transaction, previous.as_ref(), &next)?;
        insert_journal(
            &transaction,
            request_id,
            operation,
            request_hash,
            previous_digest,
            &next,
            &checkpoint,
        )?;
        replace_orchestration_checkpoint(&transaction, &previous_checkpoint, &checkpoint)?;
        transaction.commit()?;

        Ok(PostseasonProgressPersistenceResult {
            record: next,
            checkpoint,
            idempotent_replay: false,
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub fn persist_postseason_detailed_game_with_orchestration(
        &mut self,
        request_id: &str,
        request_hash: &str,
        expected_progress_revision: u64,
        expected_progress_digest: &str,
        expected_checkpoint_digest: &str,
        input: DetailedGameInput,
        result: DetailedGameResult,
        analytics: PostgameAnalyticsPackage,
        next: PostseasonProgressRecord,
        cancel_before_persist: bool,
    ) -> Result<PostseasonDetailedGamePersistenceResult, PersistenceError> {
        const OPERATION: &str = "persist-detailed-game";
        validate_request(request_id, OPERATION, request_hash)?;
        reconcile_detailed_game(&input, &result)?;
        if !verify_detailed_game_digest(&result) {
            return Err(PersistenceError::DetailedGameDigestMismatch(
                result.game_id.to_string(),
            ));
        }
        if analytics.game_digest != result.authoritative_digest
            || !verify_postgame_analytics_digest(&analytics)
        {
            return Err(PersistenceError::AnalyticsDigestMismatch(
                result.game_id.to_string(),
            ));
        }
        validate_progress_record(&next)?;

        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let current = load_progress_record(&transaction)?
            .ok_or(PersistenceError::PostseasonProgressRevisionConflict)?;
        validate_progress_journal(&transaction, Some(&current))?;
        if let Some(replay) = load_replay(&transaction, request_id, OPERATION, request_hash)? {
            let game_id = replay
                .record
                .pending_game
                .as_ref()
                .ok_or(PersistenceError::PostseasonProgressDigestMismatch)?
                .game_id
                .clone();
            let game =
                decode_detailed_game_row(load_active_detailed_game_row(&transaction, &game_id)?)?
                    .ok_or(PersistenceError::PostseasonProgressDigestMismatch)?;
            return Ok(PostseasonDetailedGamePersistenceResult {
                game,
                progress: replay.record,
                checkpoint: replay.checkpoint,
                idempotent_replay: true,
            });
        }

        let save = load_authoritative_save_snapshot(&transaction)?;
        let season_record =
            load_season_record(&transaction)?.ok_or(PersistenceError::SeasonNotFound)?;
        let season = decode_season_record(season_record, &save.world)?;
        let control = load_dynasty_control_record(&transaction)?.ok_or(
            PersistenceError::InvalidPostseasonProgress(
                "postseason progress requires an active controlled program".to_owned(),
            ),
        )?;
        let previous_checkpoint = load_orchestration_record(&transaction)?
            .ok_or(PersistenceError::OrchestrationNotFound)?;
        validate_orchestration_record(&previous_checkpoint, &save.world, &season)?;
        validate_orchestration_payload_projection(&previous_checkpoint)?;
        if previous_checkpoint.checkpoint_digest != expected_checkpoint_digest {
            return Err(PersistenceError::OrchestrationRevisionConflict);
        }
        validate_source_authority(&current, &season, &control)?;
        validate_source_authority(&next, &season, &control)?;
        if current.revision != expected_progress_revision
            || current.authoritative_digest != expected_progress_digest
            || next.revision != current.revision.saturating_add(1)
        {
            return Err(PersistenceError::PostseasonProgressRevisionConflict);
        }
        let current_pending = current
            .pending_game
            .as_ref()
            .ok_or(PersistenceError::PostseasonProgressDigestMismatch)?;
        let next_pending = next
            .pending_game
            .as_ref()
            .ok_or(PersistenceError::PostseasonProgressDigestMismatch)?;
        if current_pending.result_digest.is_some()
            || next_pending.game_id != current_pending.game_id
            || next_pending.home_program_id != current_pending.home_program_id
            || next_pending.away_program_id != current_pending.away_program_id
            || next_pending.result_digest.as_deref() != Some(result.authoritative_digest.as_str())
            || result.game_id.as_str() != current_pending.game_id
            || input.home.program_id.as_str() != current_pending.home_program_id
            || input.away.program_id.as_str() != current_pending.away_program_id
            || season
                .schedule
                .games
                .iter()
                .any(|game| game.id == result.game_id)
        {
            return Err(PersistenceError::DetailedGameProgramMismatch(
                result.game_id.to_string(),
            ));
        }
        if transaction
            .query_row(
                "SELECT 1 FROM detailed_game_results WHERE game_id = ?1",
                [result.game_id.as_str()],
                |row| row.get::<_, i64>(0),
            )
            .optional()?
            .is_some()
        {
            return Err(PersistenceError::DetailedGameConflict(
                result.game_id.to_string(),
            ));
        }
        let checkpoint = advance_postseason_checkpoint(
            &previous_checkpoint,
            request_id,
            next.revision,
            &next.authoritative_digest,
        )?;
        validate_next_recruiting_checkpoint(
            &checkpoint,
            &previous_checkpoint,
            &save.world,
            &season,
        )?;
        if cancel_before_persist {
            return Err(PersistenceError::PostseasonProgressCancelled);
        }

        transaction.execute(
            "INSERT INTO detailed_game_results (
                game_id, engine_version, authoritative_digest, analytics_digest,
                persisted_season_revision, input_json, result_json, analytics_json
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                result.game_id.as_str(),
                result.engine_version,
                result.authoritative_digest,
                analytics.package_digest,
                sqlite_season_revision(season.revision)?,
                serde_json::to_string(&input)?,
                serde_json::to_string(&result)?,
                serde_json::to_string(&analytics)?,
            ],
        )?;
        persist_progress_row(&transaction, Some(&current), &next)?;
        insert_journal(
            &transaction,
            request_id,
            OPERATION,
            request_hash,
            Some(&current.authoritative_digest),
            &next,
            &checkpoint,
        )?;
        replace_orchestration_checkpoint(&transaction, &previous_checkpoint, &checkpoint)?;
        transaction.commit()?;

        Ok(PostseasonDetailedGamePersistenceResult {
            game: DetailedGameRecord {
                input,
                result,
                analytics,
                persisted_season_revision: season.revision,
            },
            progress: next,
            checkpoint,
            idempotent_replay: false,
        })
    }
}

fn validate_source_authority(
    record: &PostseasonProgressRecord,
    season: &SeasonSnapshot,
    control: &DynastyControlRecord,
) -> Result<(), PersistenceError> {
    if record.season_id != season.season_id.as_str()
        || record.season_year != season.season_year
        || record.controlled_program_id != control.program_id
    {
        return Err(PersistenceError::InvalidPostseasonProgress(
            "postseason progress does not match the current season and controlled program"
                .to_owned(),
        ));
    }
    Ok(())
}

fn validate_request(
    request_id: &str,
    operation: &str,
    request_hash: &str,
) -> Result<(), PersistenceError> {
    validate_identifier(request_id, "request ID", 128)?;
    validate_identifier(operation, "operation", 64)?;
    if !valid_digest(request_hash) {
        return Err(PersistenceError::InvalidPostseasonProgress(
            "postseason progress request hash is malformed".to_owned(),
        ));
    }
    Ok(())
}

fn validate_identifier(
    value: &str,
    label: &str,
    maximum_length: usize,
) -> Result<(), PersistenceError> {
    if value.is_empty()
        || value.len() > maximum_length
        || value.bytes().any(|byte| byte.is_ascii_control())
    {
        return Err(PersistenceError::InvalidPostseasonProgress(format!(
            "postseason progress {label} is malformed"
        )));
    }
    Ok(())
}

fn validate_progress_shape(record: &PostseasonProgressRecord) -> Result<(), PersistenceError> {
    if record.progress_schema_version != POSTSEASON_PROGRESS_SCHEMA_VERSION {
        return Err(PersistenceError::InvalidPostseasonProgress(
            "unsupported postseason progress schema version".to_owned(),
        ));
    }
    validate_identifier(&record.season_id, "season ID", 64)?;
    validate_identifier(&record.controlled_program_id, "controlled program ID", 64)?;
    if record.season_year < 1900 {
        return Err(PersistenceError::InvalidPostseasonProgress(
            "postseason progress season year is out of range".to_owned(),
        ));
    }
    if record.payload_json.is_empty() {
        return Err(PersistenceError::InvalidPostseasonProgress(
            "postseason progress payload is empty".to_owned(),
        ));
    }
    serde_json::from_str::<serde_json::Value>(&record.payload_json)?;
    if let Some(pending) = &record.pending_game {
        validate_identifier(&pending.game_id, "pending game ID", 160)?;
        validate_identifier(&pending.home_program_id, "pending home program ID", 64)?;
        validate_identifier(&pending.away_program_id, "pending away program ID", 64)?;
        if pending.home_program_id == pending.away_program_id {
            return Err(PersistenceError::InvalidPostseasonProgress(
                "pending postseason participants must be distinct".to_owned(),
            ));
        }
        if pending
            .result_digest
            .as_deref()
            .is_some_and(|digest| !valid_digest(digest))
        {
            return Err(PersistenceError::InvalidPostseasonProgress(
                "pending postseason result digest is malformed".to_owned(),
            ));
        }
    }
    Ok(())
}

fn validate_progress_record(record: &PostseasonProgressRecord) -> Result<(), PersistenceError> {
    validate_progress_shape(record)?;
    if !valid_digest(&record.authoritative_digest)
        || progress_digest(record)? != record.authoritative_digest
    {
        return Err(PersistenceError::PostseasonProgressDigestMismatch);
    }
    Ok(())
}

pub(super) fn is_offseason_review_record(record: &PostseasonProgressRecord) -> bool {
    record.pending_game.is_none()
        && serde_json::from_str::<serde_json::Value>(&record.payload_json)
            .ok()
            .and_then(|payload| {
                payload
                    .get("phase")
                    .and_then(|phase| phase.get("phase"))
                    .and_then(serde_json::Value::as_str)
                    .map(str::to_owned)
            })
            .as_deref()
            == Some("offseasonReview")
}

fn progress_digest(record: &PostseasonProgressRecord) -> Result<String, PersistenceError> {
    let pending = record.pending_game.as_ref().map(|game| {
        (
            &game.game_id,
            &game.home_program_id,
            &game.away_program_id,
            &game.result_digest,
        )
    });
    let bytes = serde_json::to_vec(&(
        "cbb-dynasty/postseason-progress/v1",
        record.progress_schema_version,
        record.revision,
        &record.season_id,
        record.season_year,
        &record.controlled_program_id,
        payload_hash(&record.payload_json),
        pending,
    ))?;
    Ok(domain_hash(b"cbb-game/postseason-progress/v1\0", &bytes))
}

fn load_progress_record(
    connection: &Connection,
) -> Result<Option<PostseasonProgressRecord>, PersistenceError> {
    let row = connection
        .query_row(
            "SELECT
                progress_schema_version, revision, season_id, season_year,
                controlled_program_id, authoritative_digest, payload_hash, payload_json,
                pending_game_id, pending_home_program_id, pending_away_program_id,
                pending_result_digest
             FROM postseason_progress WHERE singleton = 1",
            [],
            |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, i64>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, String>(5)?,
                    row.get::<_, String>(6)?,
                    row.get::<_, String>(7)?,
                    row.get::<_, Option<String>>(8)?,
                    row.get::<_, Option<String>>(9)?,
                    row.get::<_, Option<String>>(10)?,
                    row.get::<_, Option<String>>(11)?,
                ))
            },
        )
        .optional()?;
    row.map(decode_progress_row).transpose()
}

#[allow(clippy::type_complexity)]
fn decode_progress_row(
    row: (
        i64,
        i64,
        String,
        i64,
        String,
        String,
        String,
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
    ),
) -> Result<PostseasonProgressRecord, PersistenceError> {
    let (
        schema_version,
        revision,
        season_id,
        season_year,
        controlled_program_id,
        authoritative_digest,
        stored_payload_hash,
        payload_json,
        pending_game_id,
        pending_home_program_id,
        pending_away_program_id,
        pending_result_digest,
    ) = row;
    if stored_payload_hash != payload_hash(&payload_json) {
        return Err(PersistenceError::PostseasonProgressDigestMismatch);
    }
    let pending_game = match (
        pending_game_id,
        pending_home_program_id,
        pending_away_program_id,
    ) {
        (None, None, None) if pending_result_digest.is_none() => None,
        (Some(game_id), Some(home_program_id), Some(away_program_id)) => {
            Some(PostseasonPendingGameRecord {
                game_id,
                home_program_id,
                away_program_id,
                result_digest: pending_result_digest,
            })
        }
        _ => return Err(PersistenceError::PostseasonProgressDigestMismatch),
    };
    let record = PostseasonProgressRecord {
        progress_schema_version: u16::try_from(schema_version)
            .map_err(|_| PersistenceError::PostseasonProgressDigestMismatch)?,
        revision: u64::try_from(revision)
            .map_err(|_| PersistenceError::PostseasonProgressDigestMismatch)?,
        season_id,
        season_year: u16::try_from(season_year)
            .map_err(|_| PersistenceError::PostseasonProgressDigestMismatch)?,
        controlled_program_id,
        authoritative_digest,
        payload_json,
        pending_game,
    };
    validate_progress_record(&record)?;
    Ok(record)
}

fn persist_progress_row(
    transaction: &Transaction<'_>,
    previous: Option<&PostseasonProgressRecord>,
    next: &PostseasonProgressRecord,
) -> Result<(), PersistenceError> {
    let pending_game_id = next.pending_game.as_ref().map(|game| game.game_id.as_str());
    let pending_home_program_id = next
        .pending_game
        .as_ref()
        .map(|game| game.home_program_id.as_str());
    let pending_away_program_id = next
        .pending_game
        .as_ref()
        .map(|game| game.away_program_id.as_str());
    let pending_result_digest = next
        .pending_game
        .as_ref()
        .and_then(|game| game.result_digest.as_deref());
    let revision = sqlite_progress_revision(next.revision)?;
    match previous {
        None => {
            transaction.execute(
                "INSERT INTO postseason_progress (
                    singleton, progress_schema_version, revision, season_id, season_year,
                    controlled_program_id, authoritative_digest, payload_hash, payload_json,
                    pending_game_id, pending_home_program_id, pending_away_program_id,
                    pending_result_digest
                 ) VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                params![
                    next.progress_schema_version,
                    revision,
                    next.season_id,
                    next.season_year,
                    next.controlled_program_id,
                    next.authoritative_digest,
                    payload_hash(&next.payload_json),
                    next.payload_json,
                    pending_game_id,
                    pending_home_program_id,
                    pending_away_program_id,
                    pending_result_digest,
                ],
            )?;
        }
        Some(previous) => {
            let updated = transaction.execute(
                "UPDATE postseason_progress
                 SET progress_schema_version = ?1,
                     revision = ?2,
                     season_id = ?3,
                     season_year = ?4,
                     controlled_program_id = ?5,
                     authoritative_digest = ?6,
                     payload_hash = ?7,
                     payload_json = ?8,
                     pending_game_id = ?9,
                     pending_home_program_id = ?10,
                     pending_away_program_id = ?11,
                     pending_result_digest = ?12,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE singleton = 1
                   AND revision = ?13
                   AND authoritative_digest = ?14",
                params![
                    next.progress_schema_version,
                    revision,
                    next.season_id,
                    next.season_year,
                    next.controlled_program_id,
                    next.authoritative_digest,
                    payload_hash(&next.payload_json),
                    next.payload_json,
                    pending_game_id,
                    pending_home_program_id,
                    pending_away_program_id,
                    pending_result_digest,
                    sqlite_progress_revision(previous.revision)?,
                    previous.authoritative_digest,
                ],
            )?;
            if updated != 1 {
                return Err(PersistenceError::PostseasonProgressRevisionConflict);
            }
        }
    }
    Ok(())
}

fn insert_journal(
    transaction: &Transaction<'_>,
    request_id: &str,
    operation: &str,
    request_hash: &str,
    previous_state_digest: Option<&str>,
    record: &PostseasonProgressRecord,
    checkpoint: &OrchestrationCheckpointRecord,
) -> Result<(), PersistenceError> {
    let replay = ReplayResult {
        record: record.clone(),
        checkpoint: checkpoint.into(),
    };
    let replay_payload_json = encode_replay(&replay)?;
    transaction.execute(
        "INSERT INTO postseason_progress_journal (
            revision, request_id, operation, request_hash, previous_state_digest,
            state_digest, replay_payload_hash, replay_payload_json,
            orchestration_sequence, orchestration_digest
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            sqlite_progress_revision(record.revision)?,
            request_id,
            operation,
            request_hash,
            previous_state_digest,
            record.authoritative_digest,
            payload_hash(&replay_payload_json),
            replay_payload_json,
            sqlite_orchestration_sequence(checkpoint.sequence)?,
            checkpoint.checkpoint_digest,
        ],
    )?;
    Ok(())
}

fn load_replay(
    connection: &Connection,
    request_id: &str,
    operation: &str,
    request_hash: &str,
) -> Result<Option<PostseasonProgressPersistenceResult>, PersistenceError> {
    let row = connection
        .query_row(
            "SELECT
                operation, request_hash, state_digest, replay_payload_hash,
                replay_payload_json, orchestration_sequence, orchestration_digest
             FROM postseason_progress_journal WHERE request_id = ?1",
            [request_id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, i64>(5)?,
                    row.get::<_, String>(6)?,
                ))
            },
        )
        .optional()?;
    let Some((
        stored_operation,
        stored_request_hash,
        state_digest,
        replay_hash,
        replay_payload,
        orchestration_sequence,
        orchestration_digest,
    )) = row
    else {
        return Ok(None);
    };
    if stored_operation != operation || stored_request_hash != request_hash {
        return Err(PersistenceError::PostseasonProgressRequestConflict);
    }
    if replay_hash != payload_hash(&replay_payload) {
        return Err(PersistenceError::PostseasonProgressDigestMismatch);
    }
    let replay: ReplayResult = decode_replay(&replay_payload)?;
    validate_progress_record(&replay.record)?;
    let checkpoint: OrchestrationCheckpointRecord = replay.checkpoint.into();
    if replay.record.authoritative_digest != state_digest
        || checkpoint.sequence
            != u64::try_from(orchestration_sequence)
                .map_err(|_| PersistenceError::PostseasonProgressDigestMismatch)?
        || checkpoint.checkpoint_digest != orchestration_digest
    {
        return Err(PersistenceError::PostseasonProgressDigestMismatch);
    }
    Ok(Some(PostseasonProgressPersistenceResult {
        record: replay.record,
        checkpoint,
        idempotent_replay: true,
    }))
}

type ProgressJournalDigest = (
    u64,
    String,
    String,
    String,
    Option<String>,
    String,
    String,
    u64,
    String,
);

pub(super) fn validate_postseason_progress_history(
    connection: &Connection,
) -> Result<(Option<PostseasonProgressRecord>, Vec<ProgressJournalDigest>), PersistenceError> {
    let record = load_progress_record(connection)?;
    let journal = validate_progress_journal(connection, record.as_ref())?;
    Ok((record, journal))
}

fn validate_progress_journal(
    connection: &Connection,
    current: Option<&PostseasonProgressRecord>,
) -> Result<Vec<ProgressJournalDigest>, PersistenceError> {
    let mut statement = connection.prepare(
        "SELECT
            revision, request_id, operation, request_hash, previous_state_digest,
            state_digest, replay_payload_hash, replay_payload_json,
            orchestration_sequence, orchestration_digest
         FROM postseason_progress_journal ORDER BY revision",
    )?;
    let rows = statement.query_map([], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, String>(3)?,
            row.get::<_, Option<String>>(4)?,
            row.get::<_, String>(5)?,
            row.get::<_, String>(6)?,
            row.get::<_, String>(7)?,
            row.get::<_, i64>(8)?,
            row.get::<_, String>(9)?,
        ))
    })?;
    let mut journal = Vec::new();
    let mut previous_digest: Option<String> = None;
    for (expected_revision, row) in rows.enumerate() {
        let (
            revision,
            request_id,
            operation,
            request_hash,
            stored_previous_digest,
            state_digest,
            replay_hash,
            replay_payload,
            orchestration_sequence,
            orchestration_digest,
        ) = row?;
        let revision = u64::try_from(revision)
            .map_err(|_| PersistenceError::PostseasonProgressDigestMismatch)?;
        let orchestration_sequence = u64::try_from(orchestration_sequence)
            .map_err(|_| PersistenceError::PostseasonProgressDigestMismatch)?;
        if revision
            != u64::try_from(expected_revision)
                .map_err(|_| PersistenceError::PostseasonProgressDigestMismatch)?
            || stored_previous_digest != previous_digest
            || !valid_digest(&request_hash)
            || !valid_digest(&state_digest)
            || !valid_digest(&orchestration_digest)
            || replay_hash != payload_hash(&replay_payload)
        {
            return Err(PersistenceError::PostseasonProgressDigestMismatch);
        }
        validate_request(&request_id, &operation, &request_hash)?;
        let replay: ReplayResult = decode_replay(&replay_payload)?;
        validate_progress_record(&replay.record)?;
        let checkpoint: OrchestrationCheckpointRecord = replay.checkpoint.into();
        if replay.record.revision != revision
            || replay.record.authoritative_digest != state_digest
            || checkpoint.sequence != orchestration_sequence
            || checkpoint.checkpoint_digest != orchestration_digest
        {
            return Err(PersistenceError::PostseasonProgressDigestMismatch);
        }
        previous_digest = Some(state_digest.clone());
        journal.push((
            revision,
            request_id,
            operation,
            request_hash,
            stored_previous_digest,
            state_digest,
            replay_hash,
            orchestration_sequence,
            orchestration_digest,
        ));
    }
    match (current, journal.last()) {
        (None, None) => {}
        (Some(current), Some(last))
            if usize::try_from(current.revision)
                .ok()
                .and_then(|revision| revision.checked_add(1))
                == Some(journal.len())
                && last.5 == current.authoritative_digest => {}
        _ => return Err(PersistenceError::PostseasonProgressDigestMismatch),
    }
    Ok(journal)
}

fn encode_replay(value: &impl Serialize) -> Result<String, PersistenceError> {
    let raw = serde_json::to_vec(value)?;
    if raw.len() > MAX_REPLAY_UNCOMPRESSED_BYTES {
        return Err(PersistenceError::InvalidPostseasonProgress(
            "postseason progress replay exceeds the uncompressed payload limit".to_owned(),
        ));
    }
    let compressed = zstd::bulk::compress(&raw, REPLAY_COMPRESSION_LEVEL).map_err(|error| {
        PersistenceError::InvalidPostseasonProgress(format!(
            "postseason progress replay compression failed: {error}"
        ))
    })?;
    if compressed.len() > MAX_REPLAY_STORED_BYTES {
        return Err(PersistenceError::InvalidPostseasonProgress(
            "postseason progress replay exceeds the stored payload limit".to_owned(),
        ));
    }
    let envelope = ReplayEnvelope {
        envelope_version: REPLAY_ENVELOPE_VERSION,
        codec: REPLAY_CODEC.to_owned(),
        codec_version: REPLAY_CODEC_VERSION.to_owned(),
        uncompressed_length: u32::try_from(raw.len()).map_err(|_| {
            PersistenceError::InvalidPostseasonProgress(
                "postseason progress replay length overflow".to_owned(),
            )
        })?,
        uncompressed_hash: payload_hash_bytes(&raw),
        stored_length: u32::try_from(compressed.len()).map_err(|_| {
            PersistenceError::InvalidPostseasonProgress(
                "postseason progress replay length overflow".to_owned(),
            )
        })?,
        stored_hash: payload_hash_bytes(&compressed),
        data: BASE64_STANDARD.encode(compressed),
    };
    Ok(serde_json::to_string(&envelope)?)
}

fn decode_replay<T: DeserializeOwned>(payload: &str) -> Result<T, PersistenceError> {
    let envelope: ReplayEnvelope = serde_json::from_str(payload)?;
    if envelope.envelope_version != REPLAY_ENVELOPE_VERSION
        || envelope.codec != REPLAY_CODEC
        || envelope.codec_version != REPLAY_CODEC_VERSION
    {
        return Err(PersistenceError::PostseasonProgressDigestMismatch);
    }
    let compressed = BASE64_STANDARD
        .decode(envelope.data)
        .map_err(|_| PersistenceError::PostseasonProgressDigestMismatch)?;
    if compressed.len()
        != usize::try_from(envelope.stored_length)
            .map_err(|_| PersistenceError::PostseasonProgressDigestMismatch)?
        || compressed.len() > MAX_REPLAY_STORED_BYTES
        || payload_hash_bytes(&compressed) != envelope.stored_hash
    {
        return Err(PersistenceError::PostseasonProgressDigestMismatch);
    }
    let expected_length = usize::try_from(envelope.uncompressed_length)
        .map_err(|_| PersistenceError::PostseasonProgressDigestMismatch)?;
    if expected_length > MAX_REPLAY_UNCOMPRESSED_BYTES {
        return Err(PersistenceError::PostseasonProgressDigestMismatch);
    }
    let raw = zstd::bulk::decompress(&compressed, expected_length)
        .map_err(|_| PersistenceError::PostseasonProgressDigestMismatch)?;
    if raw.len() != expected_length || payload_hash_bytes(&raw) != envelope.uncompressed_hash {
        return Err(PersistenceError::PostseasonProgressDigestMismatch);
    }
    serde_json::from_slice(&raw).map_err(PersistenceError::from)
}

fn advance_postseason_checkpoint(
    previous: &OrchestrationCheckpointRecord,
    request_id: &str,
    progress_revision: u64,
    progress_digest: &str,
) -> Result<OrchestrationCheckpointRecord, PersistenceError> {
    let sequence = previous.sequence.checked_add(1).ok_or_else(|| {
        PersistenceError::InvalidOrchestrationBoundary(
            "postseason checkpoint sequence overflow".to_owned(),
        )
    })?;
    let mut payload: serde_json::Value = serde_json::from_str(&previous.payload_json)?;
    let object = payload
        .as_object_mut()
        .ok_or(PersistenceError::OrchestrationDigestMismatch)?;
    object.insert("sequence".to_owned(), serde_json::json!(sequence));
    object.insert(
        "previousCheckpointDigest".to_owned(),
        serde_json::json!(previous.checkpoint_digest),
    );
    let boundaries = object
        .get_mut("domainBoundaries")
        .and_then(serde_json::Value::as_array_mut)
        .ok_or(PersistenceError::OrchestrationDigestMismatch)?;
    let postseason_boundary = serde_json::json!({
        "domain": "postseason",
        "stateReference": {
            "domain": "postseason",
            "schemaVersion": POSTSEASON_PROGRESS_SCHEMA_VERSION,
            "stateVersion": POSTSEASON_PROGRESS_STATE_VERSION,
            "revision": progress_revision,
            "authoritativeDigest": progress_digest,
        },
        "blocker": null
    });
    if let Some(existing) = boundaries.iter_mut().find(|boundary| {
        boundary.get("domain").and_then(serde_json::Value::as_str) == Some("postseason")
    }) {
        *existing = postseason_boundary;
    } else {
        boundaries.push(postseason_boundary);
    }
    let mut seen = BTreeSet::new();
    if boundaries.iter().any(|boundary| {
        boundary
            .get("domain")
            .and_then(serde_json::Value::as_str)
            .is_none_or(|domain| !seen.insert(domain.to_owned()))
    }) {
        return Err(PersistenceError::InvalidOrchestrationBoundary(
            "orchestration checkpoint contains duplicate domains".to_owned(),
        ));
    }
    let checkpoint_digest = canonical_orchestration_boundary_digest(&payload)?;
    payload
        .as_object_mut()
        .ok_or(PersistenceError::OrchestrationDigestMismatch)?
        .insert(
            "authoritativeDigest".to_owned(),
            serde_json::json!(checkpoint_digest),
        );
    let checkpoint = OrchestrationCheckpointRecord {
        boundary_schema_version: previous.boundary_schema_version,
        engine_version: previous.engine_version.clone(),
        sequence,
        request_id: request_id.to_owned(),
        world_revision: previous.world_revision,
        season_revision: previous.season_revision,
        world_digest: previous.world_digest.clone(),
        season_digest: previous.season_digest.clone(),
        previous_checkpoint_digest: Some(previous.checkpoint_digest.clone()),
        checkpoint_digest,
        payload_json: serde_json::to_string(&payload)?,
    };
    validate_orchestration_payload_projection(&checkpoint)?;
    Ok(checkpoint)
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BoundaryDigestPayload {
    schema_version: u16,
    engine_version: String,
    sequence: u64,
    previous_checkpoint_digest: Option<String>,
    id_registry: BoundaryIdRegistry,
    clock: BoundaryClock,
    domain_boundaries: Vec<BoundaryResume>,
    source_world_revision: u64,
    source_season_revision: u64,
    source_world_digest: String,
    source_season_digest: String,
}

#[derive(Serialize, Deserialize)]
struct BoundaryIdRegistry {
    bindings: Vec<BoundaryIdBinding>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BoundaryIdBinding {
    source: BoundaryIdSource,
    canonical_id: BoundaryCanonicalId,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BoundaryIdSource {
    domain: String,
    namespace: String,
    raw_id: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BoundaryCanonicalId {
    entity_type: String,
    entity_id: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BoundaryClock {
    schema_version: u16,
    season_id: String,
    season_year: u16,
    day: u16,
    world_phase: String,
    workflow_phase: String,
    observations: Vec<BoundaryClockObservation>,
    authoritative_digest: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BoundaryClockObservation {
    domain: String,
    precision: String,
    observed_season_id: Option<String>,
    observed_season_year: Option<u16>,
    observed_day: Option<u16>,
    observed_week: Option<u16>,
    source_revision: u64,
    source_digest: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BoundaryResume {
    domain: String,
    state_reference: Option<BoundaryStateReference>,
    blocker: Option<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BoundaryStateReference {
    domain: String,
    schema_version: u16,
    state_version: String,
    revision: u64,
    authoritative_digest: String,
}

fn canonical_orchestration_boundary_digest(
    payload: &serde_json::Value,
) -> Result<String, PersistenceError> {
    let boundary: BoundaryDigestPayload = serde_json::from_value(payload.clone())?;
    let digest_input = serde_json::to_vec(&(
        "cbb-dynasty/orchestrator-persisted-season-boundary/v1",
        boundary.schema_version,
        &boundary.engine_version,
        boundary.sequence,
        &boundary.previous_checkpoint_digest,
        &boundary.id_registry,
        &boundary.clock,
        &boundary.domain_boundaries,
        boundary.source_world_revision,
        boundary.source_season_revision,
        &boundary.source_world_digest,
        &boundary.source_season_digest,
    ))?;
    Ok(blake3::hash(&digest_input).to_hex().to_string())
}

fn payload_hash(payload: &str) -> String {
    payload_hash_bytes(payload.as_bytes())
}

fn payload_hash_bytes(payload: &[u8]) -> String {
    blake3::hash(payload).to_hex().to_string()
}

fn domain_hash(domain: &[u8], payload: &[u8]) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(domain);
    hasher.update(payload);
    hasher.finalize().to_hex().to_string()
}

fn sqlite_progress_revision(revision: u64) -> Result<i64, PersistenceError> {
    i64::try_from(revision).map_err(|_| {
        PersistenceError::InvalidPostseasonProgress(
            "postseason progress revision exceeds the SQLite integer range".to_owned(),
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TestSave {
        _directory: tempfile::TempDir,
        path: PathBuf,
        store: SaveStore,
        season: SeasonSnapshot,
        control: DynastyControlRecord,
        root_checkpoint: OrchestrationCheckpointRecord,
    }

    fn test_save() -> TestSave {
        let directory = tempfile::tempdir().expect("temporary save");
        let path = directory.path().join("postseason-progress-v16.sqlite");
        let mut store = SaveStore::open(&path).expect("open save");
        let world = store
            .create_generated_world(16_016, 2026)
            .expect("generated world");
        let season = store
            .load_season_snapshot()
            .expect("load season")
            .expect("season");
        let control = DynastyControlRecord {
            mode: "program".to_owned(),
            program_id: world.universe.programs[0].id.to_string(),
        };
        store
            .persist_dynasty_control(&control)
            .expect("persist control");
        let root_checkpoint = root_checkpoint(&world, &season);
        store
            .initialize_orchestration_checkpoint(root_checkpoint.clone())
            .expect("initialize orchestration");
        TestSave {
            _directory: directory,
            path,
            store,
            season,
            control,
            root_checkpoint,
        }
    }

    fn root_checkpoint(
        world: &WorldSnapshot,
        season: &SeasonSnapshot,
    ) -> OrchestrationCheckpointRecord {
        let world_digest = authoritative_world_digest(world).expect("world digest");
        let season_digest = season_snapshot_digest(season, world).expect("season digest");
        let boundaries = [
            "world",
            "basketball",
            "recruiting",
            "economy",
            "careers",
            "development",
            "postseason",
            "ai",
            "editor",
        ]
        .into_iter()
        .enumerate()
        .map(|(revision, domain)| {
            serde_json::json!({
                "domain": domain,
                "stateReference": {
                    "domain": domain,
                    "schemaVersion": 1,
                    "stateVersion": "postseason-progress-test",
                    "revision": revision,
                    "authoritativeDigest": domain_hash(
                        b"cbb-game/postseason-progress-test-domain/v1\0",
                        domain.as_bytes()
                    ),
                },
                "blocker": null
            })
        })
        .collect::<Vec<_>>();
        let checkpoint_digest = domain_hash(
            b"cbb-game/postseason-progress-test-root/v1\0",
            world_digest.as_bytes(),
        );
        let payload_json = serde_json::json!({
            "schemaVersion": 1,
            "engineVersion": "postseason-progress-test",
            "sequence": 0,
            "previousCheckpointDigest": null,
            "idRegistry": {"bindings": []},
            "clock": {
                "schemaVersion": 1,
                "seasonId": season.season_id,
                "seasonYear": season.season_year,
                "day": season.current_day,
                "worldPhase": "offseason",
                "workflowPhase": "offseasonReview",
                "observations": [],
                "authoritativeDigest": domain_hash(
                    b"cbb-game/postseason-progress-test-clock/v1\0",
                    season.season_id.as_str().as_bytes()
                ),
            },
            "domainBoundaries": boundaries,
            "sourceWorldRevision": world.revision,
            "sourceSeasonRevision": season.revision,
            "sourceWorldDigest": world_digest,
            "sourceSeasonDigest": season_digest,
            "authoritativeDigest": checkpoint_digest,
        })
        .to_string();
        OrchestrationCheckpointRecord {
            boundary_schema_version: 1,
            engine_version: "postseason-progress-test".to_owned(),
            sequence: 0,
            request_id: "postseason-progress-root".to_owned(),
            world_revision: world.revision,
            season_revision: season.revision,
            world_digest,
            season_digest,
            previous_checkpoint_digest: None,
            checkpoint_digest,
            payload_json,
        }
    }

    fn progress(
        fixture: &TestSave,
        revision: u64,
        phase: &str,
        result_digest: Option<String>,
    ) -> PostseasonProgressRecord {
        let opponent = fixture
            .store
            .load_world_snapshot()
            .expect("load world")
            .expect("world")
            .universe
            .programs[1]
            .id
            .to_string();
        PostseasonProgressRecord::new(
            revision,
            fixture.season.season_id.to_string(),
            fixture.season.season_year,
            fixture.control.program_id.clone(),
            serde_json::json!({
                "phase": phase,
                "gameCounter": 0,
                "regularGameCount": fixture.season.schedule.games.len(),
            })
            .to_string(),
            Some(PostseasonPendingGameRecord {
                game_id: "gam_20260001".to_owned(),
                home_program_id: fixture.control.program_id.clone(),
                away_program_id: opponent,
                result_digest,
            }),
        )
        .expect("valid progress")
    }

    #[test]
    fn v15_migration_adds_empty_progress_authority_without_rewriting_the_season() {
        let mut fixture = test_save();
        let expected_season = fixture.season.clone();
        drop(fixture.store);
        let connection = Connection::open(&fixture.path).expect("open downgrade fixture");
        connection
            .execute_batch(
                "DROP TABLE editor_pack_receipts;
                 DROP TABLE editor_pack_audit;
                 DROP TABLE editor_pack_state;
                 DROP TABLE game_plan_override_journal;
                 DROP TABLE game_plan_overrides;
                 DROP TABLE league_memory_events;
                 DROP TABLE league_memory_journal;
                 DROP TABLE league_memory_state;
                 DROP TABLE careers_completed_season_archive;
                 DROP TABLE postseason_progress_journal;
                 DROP TABLE postseason_progress;
                 DROP TABLE live_game_session_checkpoint;
                 DELETE FROM schema_migrations WHERE version IN (16, 17, 18, 19, 20, 21);
                 UPDATE save_metadata SET schema_version = 15 WHERE singleton = 1;
                 PRAGMA user_version = 15;",
            )
            .expect("downgrade to v15");
        drop(connection);

        fixture.store = SaveStore::open(&fixture.path).expect("migrate to current schema");
        assert_eq!(
            SaveStore::inspect_schema_version(&fixture.path).expect("schema version"),
            SAVE_SCHEMA_VERSION
        );
        assert_eq!(
            fixture
                .store
                .load_season_snapshot()
                .expect("load season")
                .expect("season"),
            expected_season
        );
        assert!(
            fixture
                .store
                .load_postseason_progress()
                .expect("load progress")
                .is_none()
        );
    }

    #[test]
    fn progress_is_atomic_replayable_cancel_safe_and_relaunch_stable() {
        let mut fixture = test_save();
        let original_season = fixture.season.clone();
        let initial = progress(&fixture, 0, "conference", None);
        let initialized = fixture
            .store
            .persist_postseason_progress_with_orchestration(
                "postseason-init",
                "initialize",
                &"a".repeat(64),
                None,
                None,
                &fixture.root_checkpoint.checkpoint_digest,
                initial.clone(),
                false,
            )
            .expect("initialize progress");
        assert!(!initialized.idempotent_replay);
        assert_eq!(initialized.record, initial);
        assert_eq!(initialized.checkpoint.sequence, 1);
        assert_eq!(
            fixture
                .store
                .load_season_snapshot()
                .expect("load season")
                .expect("season"),
            original_season
        );

        let replay = fixture
            .store
            .persist_postseason_progress_with_orchestration(
                "postseason-init",
                "initialize",
                &"a".repeat(64),
                None,
                None,
                &fixture.root_checkpoint.checkpoint_digest,
                initial,
                false,
            )
            .expect("exact replay");
        assert!(replay.idempotent_replay);
        assert_eq!(replay.record, initialized.record);
        assert_eq!(replay.checkpoint, initialized.checkpoint);
        assert!(matches!(
            fixture
                .store
                .persist_postseason_progress_with_orchestration(
                    "postseason-init",
                    "initialize",
                    &"b".repeat(64),
                    None,
                    None,
                    &fixture.root_checkpoint.checkpoint_digest,
                    initialized.record.clone(),
                    false,
                ),
            Err(PersistenceError::PostseasonProgressRequestConflict)
        ));

        let completed_digest = "c".repeat(64);
        let next = progress(&fixture, 1, "national", Some(completed_digest));
        assert!(matches!(
            fixture
                .store
                .persist_postseason_progress_with_orchestration(
                    "postseason-cancel",
                    "resume",
                    &"d".repeat(64),
                    Some(initialized.record.revision),
                    Some(&initialized.record.authoritative_digest),
                    &initialized.checkpoint.checkpoint_digest,
                    next.clone(),
                    true,
                ),
            Err(PersistenceError::PostseasonProgressCancelled)
        ));
        assert_eq!(
            fixture
                .store
                .load_postseason_progress()
                .expect("load after cancel")
                .expect("progress"),
            initialized.record
        );
        assert_eq!(
            fixture
                .store
                .load_orchestration_checkpoint()
                .expect("load checkpoint")
                .expect("checkpoint"),
            initialized.checkpoint
        );

        let advanced = fixture
            .store
            .persist_postseason_progress_with_orchestration(
                "postseason-resume",
                "resume",
                &"e".repeat(64),
                Some(initialized.record.revision),
                Some(&initialized.record.authoritative_digest),
                &initialized.checkpoint.checkpoint_digest,
                next,
                false,
            )
            .expect("advance progress");
        assert_eq!(advanced.record.revision, 1);
        assert_eq!(advanced.checkpoint.sequence, 2);
        assert!(matches!(
            fixture
                .store
                .persist_postseason_progress_with_orchestration(
                    "postseason-stale",
                    "resume",
                    &"f".repeat(64),
                    Some(initialized.record.revision),
                    Some(&initialized.record.authoritative_digest),
                    &advanced.checkpoint.checkpoint_digest,
                    progress(&fixture, 1, "secondary", None),
                    false,
                ),
            Err(PersistenceError::PostseasonProgressRevisionConflict)
        ));

        drop(fixture.store);
        fixture.store = SaveStore::open(&fixture.path).expect("reopen save");
        assert_eq!(
            fixture
                .store
                .load_postseason_progress()
                .expect("load after relaunch")
                .expect("progress"),
            advanced.record
        );
        assert_eq!(
            SaveStore::backup_authoritative_digest(&fixture.store.connection, 16)
                .expect("verified v16 backup digest"),
            SaveStore::backup_authoritative_digest(&fixture.store.connection, 16)
                .expect("repeat backup digest")
        );
    }

    #[test]
    fn row_and_replay_tampering_fail_closed() {
        let mut fixture = test_save();
        let initial = progress(&fixture, 0, "conference", None);
        let initialized = fixture
            .store
            .persist_postseason_progress_with_orchestration(
                "postseason-tamper",
                "initialize",
                &"1".repeat(64),
                None,
                None,
                &fixture.root_checkpoint.checkpoint_digest,
                initial,
                false,
            )
            .expect("initialize progress");
        fixture
            .store
            .connection
            .execute(
                "UPDATE postseason_progress SET payload_json = '{\"phase\":\"tampered\"}'
                 WHERE singleton = 1",
                [],
            )
            .expect("tamper progress");
        assert!(matches!(
            fixture.store.load_postseason_progress(),
            Err(PersistenceError::PostseasonProgressDigestMismatch)
        ));
        fixture
            .store
            .connection
            .execute(
                "UPDATE postseason_progress
                 SET payload_json = ?1, payload_hash = ?2
                 WHERE singleton = 1",
                params![
                    initialized.record.payload_json,
                    payload_hash(&initialized.record.payload_json)
                ],
            )
            .expect("restore progress");
        fixture
            .store
            .connection
            .execute(
                "UPDATE postseason_progress_journal
                 SET replay_payload_json = replay_payload_json || 'x'
                 WHERE revision = 0",
                [],
            )
            .expect("tamper replay");
        assert!(matches!(
            SaveStore::backup_authoritative_digest(&fixture.store.connection, 16),
            Err(PersistenceError::PostseasonProgressDigestMismatch)
        ));
    }
}
