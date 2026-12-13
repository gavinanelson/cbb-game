use std::collections::BTreeMap;

use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64_STANDARD};
use serde::{Deserialize, Serialize};
use sim_development::{
    DEVELOPMENT_ENGINE_VERSION, DEVELOPMENT_SCHEMA_VERSION, DevelopmentAuthorityBundle,
    DevelopmentAuthorityIndex, DevelopmentProgramState, rollover_production_development,
};
use sim_models::ProgramId;

use super::*;

type DevelopmentIndexRow = (
    i64,
    i64,
    String,
    String,
    String,
    String,
    String,
    i64,
    i64,
    i64,
);
type DevelopmentProgramRow = (String, i64, String, String, String);

pub type DevelopmentJournalDigest = (u64, String, String, String, String, String, u64, String);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DevelopmentLoadedState {
    pub index: DevelopmentAuthorityIndex,
    pub program: DevelopmentProgramState,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DevelopmentPersistenceResult {
    pub authority_revision: u64,
    pub authority_digest: String,
    pub snapshot: DevelopmentProgramState,
    pub checkpoint: OrchestrationCheckpointRecord,
    pub idempotent_replay: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct DevelopmentReplaySnapshot {
    authority_revision: u64,
    authority_digest: String,
    program: DevelopmentProgramState,
}

const DEVELOPMENT_REPLAY_ENVELOPE_SCHEMA_VERSION: u16 = 1;
const DEVELOPMENT_REPLAY_CODEC: &str = "zstd";
const DEVELOPMENT_REPLAY_CODEC_VERSION: &str = "zstd-1.5.7-level-3";
const DEVELOPMENT_REPLAY_COMPRESSION_LEVEL: i32 = 3;
const MAX_DEVELOPMENT_REPLAY_UNCOMPRESSED_BYTES: usize = 256 * 1024;
const MAX_DEVELOPMENT_REPLAY_STORED_BYTES: usize = 128 * 1024;
const MAX_DEVELOPMENT_REPLAY_PAYLOAD_BYTES: usize = 384 * 1024;
const DEVELOPMENT_REPLAY_CONTENT_HASH_DOMAIN: &str = "cbb-dynasty/development-replay-canonical/v1";
const DEVELOPMENT_REPLAY_STORED_HASH_DOMAIN: &str = "cbb-dynasty/development-replay-zstd/v1";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct DevelopmentReplayEnvelope {
    envelope_schema_version: u16,
    codec: String,
    codec_version: String,
    uncompressed_length: u32,
    uncompressed_hash: String,
    stored_length: u32,
    stored_hash: String,
    data: String,
}

const DEVELOPMENT_ORCHESTRATION_PROJECTION_SCHEMA_VERSION: u16 = 1;
const DEVELOPMENT_ORCHESTRATION_PROJECTION_KIND: &str = "developmentCommand";
pub(super) const DEVELOPMENT_SEASON_ROLLOVER_OPERATION: &str = "season-rollover-initialize";
const DEVELOPMENT_UNINITIALIZED_BLOCKER: &str =
    "Development persistence and mutation are not initialized for this save";

pub(super) struct DevelopmentSeasonRolloverCarry {
    pub authority: DevelopmentAuthorityBundle,
    current: DevelopmentAuthorityBundle,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct DevelopmentOrchestrationJournalProjection {
    projection_schema_version: u16,
    projection_kind: String,
    request_id: String,
    operation: String,
    request_hash: String,
    schema_version: u16,
    engine_version: String,
    sequence: u64,
    previous_checkpoint_digest: Option<String>,
    domain_boundaries: Vec<serde_json::Value>,
    source_world_revision: u64,
    source_season_revision: u64,
    source_basketball_revision: u64,
    source_world_digest: String,
    source_season_digest: String,
    authoritative_digest: String,
}

impl SaveStore {
    pub fn load_development_state(
        &self,
    ) -> Result<Option<DevelopmentLoadedState>, PersistenceError> {
        let Some(row) = load_development_index_row(&self.connection)? else {
            return Ok(None);
        };
        let index = decode_current_development_index(row)?;
        let program_id = index.production_context.user_program_id.clone();
        let program = load_development_program(&self.connection, &program_id, &index)?
            .ok_or(PersistenceError::DevelopmentDigestMismatch)?;
        Ok(Some(DevelopmentLoadedState { index, program }))
    }

    pub fn load_development_authority_bundle(
        &self,
    ) -> Result<Option<DevelopmentAuthorityBundle>, PersistenceError> {
        let world = self
            .load_world_snapshot()?
            .ok_or(PersistenceError::WorldNotFound)?;
        let season = self
            .load_season_snapshot()?
            .ok_or(PersistenceError::SeasonNotFound)?;
        let basketball = load_basketball_for_development(&self.connection, &world)?;
        load_authenticated_development_bundle(&self.connection, &world, &season, &basketball)
    }

    pub fn preview_development_season_rollover(
        &self,
        next_world: &WorldSnapshot,
        next_season: &SeasonSnapshot,
        next_basketball: &BasketballSnapshot,
    ) -> Result<Option<DevelopmentAuthorityBundle>, PersistenceError> {
        let current_world = self
            .load_world_snapshot()?
            .ok_or(PersistenceError::WorldNotFound)?;
        let current_season = self
            .load_season_snapshot()?
            .ok_or(PersistenceError::SeasonNotFound)?;
        let current_basketball = load_basketball_for_development(&self.connection, &current_world)?;
        Ok(prepare_development_season_rollover(
            &self.connection,
            &current_world,
            &current_season,
            &current_basketball,
            next_world,
            next_season,
            next_basketball,
        )?
        .map(|carry| carry.authority))
    }

    #[allow(clippy::too_many_arguments)]
    pub fn initialize_development_with_orchestration(
        &mut self,
        request_id: &str,
        request_hash: &str,
        expected_checkpoint_digest: &str,
        authority: DevelopmentAuthorityBundle,
        cancel_before_persist: bool,
        build_checkpoint: impl FnOnce(
            &WorldSnapshot,
            &SeasonSnapshot,
            &RecruitingState,
            &EconomyState,
            &DevelopmentAuthorityIndex,
            &OrchestrationCheckpointRecord,
        ) -> Result<OrchestrationCheckpointRecord, String>,
    ) -> Result<DevelopmentPersistenceResult, PersistenceError> {
        validate_development_request(request_id, "initialize", request_hash)?;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        if let Some(replay) = load_development_idempotent_result(
            &transaction,
            request_id,
            "initialize",
            request_hash,
        )? {
            return Ok(replay);
        }
        if load_development_index_row(&transaction)?.is_some() {
            return Err(PersistenceError::DevelopmentAlreadyExists);
        }
        let world = load_world_snapshot(&transaction)?.ok_or(PersistenceError::WorldNotFound)?;
        let season_record =
            load_season_record(&transaction)?.ok_or(PersistenceError::SeasonNotFound)?;
        let season = decode_season_record(season_record, &world)?;
        let basketball = load_basketball_for_development(&transaction, &world)?;
        let recruiting = load_recruiting_record(&transaction, &world, &season)?
            .ok_or(PersistenceError::RecruitingNotFound)?;
        let economy = load_economy_record(&transaction, &world, &season)?
            .ok_or(PersistenceError::EconomyNotFound)?;
        let previous = load_orchestration_record(&transaction)?
            .ok_or(PersistenceError::OrchestrationNotFound)?;
        validate_orchestration_record(&previous, &world, &season)?;
        if previous.checkpoint_digest != expected_checkpoint_digest {
            return Err(PersistenceError::OrchestrationRevisionConflict);
        }
        validate_development_authority(&authority, &world, &season, &basketball)?;
        if authority.index.revision != 0 {
            return Err(PersistenceError::InvalidDevelopmentState(
                "initial development authority revision must be zero".to_owned(),
            ));
        }
        let checkpoint = build_checkpoint(
            &world,
            &season,
            &recruiting,
            &economy,
            &authority.index,
            &previous,
        )
        .map_err(PersistenceError::InvalidOrchestrationBoundary)?;
        validate_next_recruiting_checkpoint(&checkpoint, &previous, &world, &season)?;
        if cancel_before_persist {
            return Err(PersistenceError::DevelopmentCancelled);
        }
        insert_development_index(&transaction, &authority.index, &world, &season, &basketball)?;
        for program in authority.programs.values() {
            insert_development_program(&transaction, program)?;
        }
        let user_program = authority
            .programs
            .get(&authority.index.production_context.user_program_id)
            .ok_or(PersistenceError::DevelopmentDigestMismatch)?;
        insert_development_journal(
            &transaction,
            request_id,
            "initialize",
            request_hash,
            None,
            &authority.index,
            user_program,
            world.revision,
            season.revision,
            &checkpoint,
        )?;
        let journal_projection = development_orchestration_journal_payload(
            &checkpoint,
            request_id,
            "initialize",
            request_hash,
            authority
                .index
                .production_context
                .source_basketball_revision,
        )?;
        replace_orchestration_checkpoint_with_journal_payload(
            &transaction,
            &previous,
            &checkpoint,
            &journal_projection,
        )?;
        let result = persistence_result(&authority.index, user_program.clone(), checkpoint, false)?;
        transaction.commit()?;
        Ok(result)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn mutate_development_with_orchestration(
        &mut self,
        request_id: &str,
        operation: &str,
        request_hash: &str,
        expected_revision: u64,
        expected_state_digest: &str,
        expected_checkpoint_digest: &str,
        cancel_before_persist: bool,
        mutate: impl FnOnce(&mut DevelopmentProgramState) -> Result<(), String>,
        build_checkpoint: impl FnOnce(
            &DevelopmentAuthorityIndex,
            &OrchestrationCheckpointRecord,
        ) -> Result<OrchestrationCheckpointRecord, String>,
    ) -> Result<DevelopmentPersistenceResult, PersistenceError> {
        validate_development_request(request_id, operation, request_hash)?;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        if let Some(replay) =
            load_development_idempotent_result(&transaction, request_id, operation, request_hash)?
        {
            return Ok(replay);
        }
        let previous = load_orchestration_record(&transaction)?
            .ok_or(PersistenceError::OrchestrationNotFound)?;
        validate_orchestration_payload_projection(&previous)?;
        if previous.checkpoint_digest != expected_checkpoint_digest {
            return Err(PersistenceError::OrchestrationRevisionConflict);
        }
        let index_row = load_development_index_row(&transaction)?
            .ok_or(PersistenceError::DevelopmentNotFound)?;
        let mut index = decode_current_development_index(index_row)?;
        if index.revision != expected_revision
            || index.authoritative_digest != expected_state_digest
        {
            return Err(PersistenceError::DevelopmentRevisionConflict);
        }
        let program_id = index.production_context.user_program_id.clone();
        let mut program = load_development_program(&transaction, &program_id, &index)?
            .ok_or(PersistenceError::DevelopmentNotFound)?;
        let previous_state_digest = index.authoritative_digest.clone();
        let stored_program_revision = program.program_revision;
        let stored_program_digest = program.authoritative_digest.clone();
        mutate(&mut program).map_err(PersistenceError::InvalidDevelopmentState)?;
        if program.program_revision != stored_program_revision.saturating_add(1) {
            return Err(PersistenceError::InvalidDevelopmentState(
                "an authoritative program development mutation must advance exactly one revision"
                    .to_owned(),
            ));
        }
        index
            .apply_program_update(&program)
            .map_err(|error| PersistenceError::InvalidDevelopmentState(error.to_string()))?;
        if index.revision != expected_revision.saturating_add(1) {
            return Err(PersistenceError::InvalidDevelopmentState(
                "development authority mutation must advance exactly one revision".to_owned(),
            ));
        }
        let checkpoint = build_checkpoint(&index, &previous)
            .map_err(PersistenceError::InvalidOrchestrationBoundary)?;
        validate_next_development_checkpoint(&checkpoint, &previous, &index)?;
        if cancel_before_persist {
            return Err(PersistenceError::DevelopmentCancelled);
        }
        update_development_index(
            &transaction,
            &index,
            previous.world_revision,
            previous.season_revision,
            expected_revision,
            &previous_state_digest,
        )?;
        update_development_program(
            &transaction,
            &program,
            stored_program_revision,
            &stored_program_digest,
        )?;
        insert_development_journal(
            &transaction,
            request_id,
            operation,
            request_hash,
            Some(&previous_state_digest),
            &index,
            &program,
            previous.world_revision,
            previous.season_revision,
            &checkpoint,
        )?;
        let journal_projection = development_orchestration_journal_payload(
            &checkpoint,
            request_id,
            operation,
            request_hash,
            index.production_context.source_basketball_revision,
        )?;
        replace_orchestration_checkpoint_with_journal_payload(
            &transaction,
            &previous,
            &checkpoint,
            &journal_projection,
        )?;
        let result = persistence_result(&index, program, checkpoint, false)?;
        transaction.commit()?;
        Ok(result)
    }
}

fn load_authenticated_development_bundle(
    connection: &Connection,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    basketball: &BasketballSnapshot,
) -> Result<Option<DevelopmentAuthorityBundle>, PersistenceError> {
    let Some(index) = load_development_index(connection, world, season, basketball)? else {
        let program_count: i64 = connection.query_row(
            "SELECT count(*) FROM development_program_state",
            [],
            |row| row.get(0),
        )?;
        if program_count != 0 {
            return Err(PersistenceError::DevelopmentDigestMismatch);
        }
        validate_development_journal(connection, None)?;
        return Ok(None);
    };
    validate_development_journal(connection, Some(&index))?;
    validate_all_development_program_rows(connection, &index, basketball)?;
    let mut programs = BTreeMap::new();
    for program_id in index.programs.keys() {
        let program = load_development_program(connection, program_id, &index)?
            .ok_or(PersistenceError::DevelopmentDigestMismatch)?;
        programs.insert(program_id.clone(), program);
    }
    let authority = DevelopmentAuthorityBundle { index, programs };
    validate_development_authority(&authority, world, season, basketball)?;
    Ok(Some(authority))
}

pub(super) fn prepare_development_season_rollover(
    connection: &Connection,
    current_world: &WorldSnapshot,
    current_season: &SeasonSnapshot,
    current_basketball: &BasketballSnapshot,
    next_world: &WorldSnapshot,
    next_season: &SeasonSnapshot,
    next_basketball: &BasketballSnapshot,
) -> Result<Option<DevelopmentSeasonRolloverCarry>, PersistenceError> {
    let Some(current) = load_authenticated_development_bundle(
        connection,
        current_world,
        current_season,
        current_basketball,
    )?
    else {
        return Ok(None);
    };
    let authority =
        rollover_production_development(&current, next_world, next_season, next_basketball)
            .map_err(|error| PersistenceError::InvalidDevelopmentState(error.to_string()))?;
    validate_development_authority(&authority, next_world, next_season, next_basketball)?;
    Ok(Some(DevelopmentSeasonRolloverCarry { authority, current }))
}

fn load_basketball_for_development(
    connection: &Connection,
    world: &WorldSnapshot,
) -> Result<BasketballSnapshot, PersistenceError> {
    let record = connection
        .query_row(
            "SELECT basketball_schema_version, revision, authoritative_digest, payload_json
             FROM basketball_state WHERE singleton = 1",
            [],
            |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                ))
            },
        )
        .optional()?
        .ok_or(PersistenceError::BasketballNotFound)?;
    decode_basketball_record(record, world)
}

fn load_development_index_row(
    connection: &Connection,
) -> Result<Option<DevelopmentIndexRow>, PersistenceError> {
    connection
        .query_row(
            "SELECT development_schema_version, revision, authoritative_digest,
                    payload_hash, payload_json, season_id, user_program_id,
                    source_world_revision, source_season_revision,
                    source_basketball_revision
             FROM development_state WHERE singleton = 1",
            [],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                    row.get(6)?,
                    row.get(7)?,
                    row.get(8)?,
                    row.get(9)?,
                ))
            },
        )
        .optional()
        .map_err(PersistenceError::from)
}

pub(super) fn load_development_index(
    connection: &Connection,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    basketball: &BasketballSnapshot,
) -> Result<Option<DevelopmentAuthorityIndex>, PersistenceError> {
    load_development_index_row(connection)?
        .map(|row| decode_development_index(row, world, season, basketball))
        .transpose()
}

pub(super) fn rebind_development_source(
    transaction: &Transaction<'_>,
    previous_world: &WorldSnapshot,
    previous_season: &SeasonSnapshot,
    next_world: &WorldSnapshot,
    next_season: &SeasonSnapshot,
) -> Result<(), PersistenceError> {
    let Some(row) = load_development_index_row(transaction)? else {
        return Ok(());
    };
    let save = load_authoritative_save_snapshot(transaction)?;
    let index = decode_development_index(row, previous_world, previous_season, &save.basketball)?;
    update_development_index(
        transaction,
        &index,
        next_world.revision,
        next_season.revision,
        index.revision,
        &index.authoritative_digest,
    )
}

pub(super) fn repair_stale_development_source(
    transaction: &Transaction<'_>,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    basketball: &BasketballSnapshot,
) -> Result<bool, PersistenceError> {
    let Some(row) = load_development_index_row(transaction)? else {
        return Ok(false);
    };
    let source_world_revision =
        u64::try_from(row.7).map_err(|_| PersistenceError::DevelopmentDigestMismatch)?;
    let source_season_revision =
        u64::try_from(row.8).map_err(|_| PersistenceError::DevelopmentDigestMismatch)?;
    if source_world_revision == world.revision && source_season_revision == season.revision {
        return Ok(false);
    }
    // The source revisions are binding metadata, not part of Development's
    // authoritative digest. Verify the complete payload and its current-season
    // identity before repairing only those stale bindings.
    let index = decode_current_development_index(row)?;
    validate_development_index_source(&index, world, season, basketball)?;
    update_development_index(
        transaction,
        &index,
        world.revision,
        season.revision,
        index.revision,
        &index.authoritative_digest,
    )?;
    Ok(true)
}

fn decode_current_development_index(
    row: DevelopmentIndexRow,
) -> Result<DevelopmentAuthorityIndex, PersistenceError> {
    let (
        schema_version,
        revision,
        digest,
        payload_hash,
        payload,
        season_id,
        user_program_id,
        source_world_revision,
        source_season_revision,
        source_basketball_revision,
    ) = row;
    if schema_version != i64::from(DEVELOPMENT_SCHEMA_VERSION)
        || revision < 0
        || source_world_revision < 0
        || source_season_revision < 0
        || source_basketball_revision < 0
        || payload_hash != development_payload_hash(&payload)
    {
        return Err(PersistenceError::DevelopmentDigestMismatch);
    }
    let index: DevelopmentAuthorityIndex = serde_json::from_str(&payload)?;
    index
        .verify_authoritative_digest()
        .map_err(|error| PersistenceError::InvalidDevelopmentState(error.to_string()))?;
    if index.revision != revision as u64
        || index.authoritative_digest != digest
        || index.production_context.season_id != season_id
        || index.production_context.user_program_id.as_str() != user_program_id
        || index.production_context.source_basketball_revision != source_basketball_revision as u64
    {
        return Err(PersistenceError::DevelopmentDigestMismatch);
    }
    Ok(index)
}

fn decode_development_index(
    row: DevelopmentIndexRow,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    basketball: &BasketballSnapshot,
) -> Result<DevelopmentAuthorityIndex, PersistenceError> {
    let (
        schema_version,
        revision,
        digest,
        payload_hash,
        payload,
        season_id,
        user_program_id,
        source_world_revision,
        source_season_revision,
        source_basketball_revision,
    ) = row;
    if schema_version != i64::from(DEVELOPMENT_SCHEMA_VERSION)
        || revision < 0
        || source_world_revision < 0
        || source_season_revision < 0
        || source_basketball_revision < 0
        || payload_hash != development_payload_hash(&payload)
    {
        return Err(PersistenceError::DevelopmentDigestMismatch);
    }
    let index: DevelopmentAuthorityIndex = serde_json::from_str(&payload)?;
    index
        .verify_authoritative_digest()
        .map_err(|error| PersistenceError::InvalidDevelopmentState(error.to_string()))?;
    let context = &index.production_context;
    if index.revision != revision as u64
        || index.authoritative_digest != digest
        || context.season_id != season_id
        || context.user_program_id.as_str() != user_program_id
        || context.source_basketball_revision != source_basketball_revision as u64
        || source_world_revision as u64 != world.revision
        || source_season_revision as u64 != season.revision
    {
        return Err(PersistenceError::DevelopmentDigestMismatch);
    }
    validate_development_index_source(&index, world, season, basketball)?;
    Ok(index)
}

fn load_development_program_row(
    connection: &Connection,
    program_id: &ProgramId,
) -> Result<Option<DevelopmentProgramRow>, PersistenceError> {
    connection
        .query_row(
            "SELECT program_id, program_revision, authoritative_digest,
                    payload_hash, payload_json
             FROM development_program_state WHERE program_id = ?1",
            [program_id.as_str()],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                ))
            },
        )
        .optional()
        .map_err(PersistenceError::from)
}

fn load_development_program(
    connection: &Connection,
    program_id: &ProgramId,
    index: &DevelopmentAuthorityIndex,
) -> Result<Option<DevelopmentProgramState>, PersistenceError> {
    load_development_program_row(connection, program_id)?
        .map(|row| decode_development_program(row, index))
        .transpose()
}

fn decode_development_program(
    row: DevelopmentProgramRow,
    index: &DevelopmentAuthorityIndex,
) -> Result<DevelopmentProgramState, PersistenceError> {
    let (program_id, revision, digest, payload_hash, payload) = row;
    if revision < 0 || payload_hash != development_payload_hash(&payload) {
        return Err(PersistenceError::DevelopmentDigestMismatch);
    }
    let program: DevelopmentProgramState = serde_json::from_str(&payload)?;
    program
        .verify_authoritative_digest()
        .map_err(|error| PersistenceError::InvalidDevelopmentState(error.to_string()))?;
    let reference = index
        .programs
        .get(&program.program_id)
        .ok_or(PersistenceError::DevelopmentDigestMismatch)?;
    if program.program_id.as_str() != program_id
        || program.program_revision != revision as u64
        || program.authoritative_digest != digest
        || program.production_context != index.production_context
        || reference.program_revision != program.program_revision
        || reference.player_count != u16::try_from(program.players.len()).unwrap_or(u16::MAX)
        || reference.authoritative_digest != program.authoritative_digest
    {
        return Err(PersistenceError::DevelopmentDigestMismatch);
    }
    Ok(program)
}

fn validate_development_index_source(
    index: &DevelopmentAuthorityIndex,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    basketball: &BasketballSnapshot,
) -> Result<(), PersistenceError> {
    let context = &index.production_context;
    if context.season_id != season.season_id.as_str()
        || context.season_year != season.season_year
        // Development records their source at initialization. In-season
        // minute changes advance Basketball without changing the players.
        || context.source_basketball_revision > basketball.revision
        || context.source_basketball_generator_version != basketball.generator_version
        || index.programs.len() != world.universe.programs.len()
        || !world
            .universe
            .programs
            .iter()
            .any(|program| program.id == context.user_program_id)
        || world
            .universe
            .programs
            .iter()
            .any(|program| !index.programs.contains_key(&program.id))
    {
        return Err(PersistenceError::InvalidDevelopmentState(
            "development index source does not match the loaded world, season, and basketball revision"
                .to_owned(),
        ));
    }
    Ok(())
}

fn validate_user_program_source(
    program: &DevelopmentProgramState,
    basketball: &BasketballSnapshot,
) -> Result<(), PersistenceError> {
    let roster = basketball
        .rosters
        .iter()
        .find(|roster| roster.program_id == program.program_id)
        .ok_or(PersistenceError::DevelopmentDigestMismatch)?;
    if program.roster_player_ids != roster.player_ids {
        return Err(PersistenceError::InvalidDevelopmentState(
            "program development roster differs from basketball authority".to_owned(),
        ));
    }
    let basketball_players = basketball
        .players
        .iter()
        .map(|player| (&player.id, player))
        .collect::<BTreeMap<_, _>>();
    for (player_id, record) in &program.players {
        let source = basketball_players
            .get(player_id)
            .ok_or(PersistenceError::DevelopmentDigestMismatch)?;
        if record.first_name != source.identity.first_name
            || record.last_name != source.identity.last_name
            || record.class_year != source.eligibility.class_year
            || record.primary_position != source.positions.primary
            || record.archetype != source.archetype
        {
            return Err(PersistenceError::InvalidDevelopmentState(
                "development presentation snapshot differs from its versioned basketball source"
                    .to_owned(),
            ));
        }
    }
    Ok(())
}

fn validate_development_authority(
    authority: &DevelopmentAuthorityBundle,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    basketball: &BasketballSnapshot,
) -> Result<(), PersistenceError> {
    authority
        .index
        .verify_authoritative_digest()
        .map_err(|error| PersistenceError::InvalidDevelopmentState(error.to_string()))?;
    validate_development_index_source(&authority.index, world, season, basketball)?;
    if authority.programs.len() != authority.index.programs.len() {
        return Err(PersistenceError::DevelopmentDigestMismatch);
    }
    for roster in &basketball.rosters {
        let program = authority
            .programs
            .get(&roster.program_id)
            .ok_or(PersistenceError::DevelopmentDigestMismatch)?;
        program
            .verify_authoritative_digest()
            .map_err(|error| PersistenceError::InvalidDevelopmentState(error.to_string()))?;
        validate_user_program_source(program, basketball)?;
        let reference = authority
            .index
            .programs
            .get(&roster.program_id)
            .ok_or(PersistenceError::DevelopmentDigestMismatch)?;
        if reference.program_revision != program.program_revision
            || reference.authoritative_digest != program.authoritative_digest
            || usize::from(reference.player_count) != program.players.len()
        {
            return Err(PersistenceError::DevelopmentDigestMismatch);
        }
    }
    Ok(())
}

fn insert_development_index(
    transaction: &Transaction<'_>,
    index: &DevelopmentAuthorityIndex,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    basketball: &BasketballSnapshot,
) -> Result<(), PersistenceError> {
    let payload = serde_json::to_string(index)?;
    let context = &index.production_context;
    transaction.execute(
        "INSERT INTO development_state (
            singleton, development_schema_version, revision, authoritative_digest,
            payload_hash, payload_json, season_id, user_program_id,
            source_world_revision, source_season_revision, source_basketball_revision
         ) VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            index.schema_version,
            sqlite_development_revision(index.revision)?,
            index.authoritative_digest,
            development_payload_hash(&payload),
            payload,
            context.season_id,
            context.user_program_id.as_str(),
            sqlite_world_revision(world.revision)?,
            sqlite_season_revision(season.revision)?,
            sqlite_basketball_revision(basketball.revision)?,
        ],
    )?;
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn update_development_index(
    transaction: &Transaction<'_>,
    index: &DevelopmentAuthorityIndex,
    source_world_revision: u64,
    source_season_revision: u64,
    expected_revision: u64,
    expected_digest: &str,
) -> Result<(), PersistenceError> {
    let payload = serde_json::to_string(index)?;
    let context = &index.production_context;
    let updated = transaction.execute(
        "UPDATE development_state
         SET development_schema_version = ?1, revision = ?2, authoritative_digest = ?3,
             payload_hash = ?4, payload_json = ?5, season_id = ?6, user_program_id = ?7,
             source_world_revision = ?8, source_season_revision = ?9,
             source_basketball_revision = ?10, updated_at = CURRENT_TIMESTAMP
         WHERE singleton = 1 AND revision = ?11 AND authoritative_digest = ?12",
        params![
            index.schema_version,
            sqlite_development_revision(index.revision)?,
            index.authoritative_digest,
            development_payload_hash(&payload),
            payload,
            context.season_id,
            context.user_program_id.as_str(),
            sqlite_world_revision(source_world_revision)?,
            sqlite_season_revision(source_season_revision)?,
            sqlite_basketball_revision(index.production_context.source_basketball_revision)?,
            sqlite_development_revision(expected_revision)?,
            expected_digest,
        ],
    )?;
    if updated != 1 {
        return Err(PersistenceError::DevelopmentRevisionConflict);
    }
    Ok(())
}

fn insert_development_program(
    transaction: &Transaction<'_>,
    program: &DevelopmentProgramState,
) -> Result<(), PersistenceError> {
    let payload = serde_json::to_string(program)?;
    transaction.execute(
        "INSERT INTO development_program_state (
            program_id, program_revision, authoritative_digest, payload_hash, payload_json
         ) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![
            program.program_id.as_str(),
            sqlite_development_revision(program.program_revision)?,
            program.authoritative_digest,
            development_payload_hash(&payload),
            payload,
        ],
    )?;
    Ok(())
}

fn update_development_program(
    transaction: &Transaction<'_>,
    program: &DevelopmentProgramState,
    expected_revision: u64,
    expected_digest: &str,
) -> Result<(), PersistenceError> {
    let payload = serde_json::to_string(program)?;
    let updated = transaction.execute(
        "UPDATE development_program_state
         SET program_revision = ?1, authoritative_digest = ?2, payload_hash = ?3,
             payload_json = ?4, updated_at = CURRENT_TIMESTAMP
         WHERE program_id = ?5 AND program_revision = ?6 AND authoritative_digest = ?7",
        params![
            sqlite_development_revision(program.program_revision)?,
            program.authoritative_digest,
            development_payload_hash(&payload),
            payload,
            program.program_id.as_str(),
            sqlite_development_revision(expected_revision)?,
            expected_digest,
        ],
    )?;
    if updated != 1 {
        return Err(PersistenceError::DevelopmentRevisionConflict);
    }
    Ok(())
}

pub(super) fn replace_development_for_season_rollover(
    transaction: &Transaction<'_>,
    next_world: &WorldSnapshot,
    next_season: &SeasonSnapshot,
    next_basketball: &BasketballSnapshot,
    checkpoint: &OrchestrationCheckpointRecord,
    carry: DevelopmentSeasonRolloverCarry,
) -> Result<(), PersistenceError> {
    validate_development_authority(&carry.authority, next_world, next_season, next_basketball)?;
    validate_development_rollover_checkpoint(checkpoint, Some(&carry.authority.index))?;
    let previous_digest = carry.current.index.authoritative_digest.clone();
    update_development_index(
        transaction,
        &carry.authority.index,
        next_world.revision,
        next_season.revision,
        carry.current.index.revision,
        &previous_digest,
    )?;
    for (program_id, next_program) in &carry.authority.programs {
        let previous = carry
            .current
            .programs
            .get(program_id)
            .ok_or(PersistenceError::DevelopmentDigestMismatch)?;
        update_development_program(
            transaction,
            next_program,
            previous.program_revision,
            &previous.authoritative_digest,
        )?;
    }
    let request_hash = development_season_rollover_request_hash(
        &previous_digest,
        &carry.authority.index,
        next_world,
        next_season,
        next_basketball,
    )?;
    validate_development_request(
        &checkpoint.request_id,
        DEVELOPMENT_SEASON_ROLLOVER_OPERATION,
        &request_hash,
    )?;
    let controlled_program = carry
        .authority
        .programs
        .get(&carry.authority.index.production_context.user_program_id)
        .ok_or(PersistenceError::DevelopmentDigestMismatch)?;
    insert_development_journal(
        transaction,
        &checkpoint.request_id,
        DEVELOPMENT_SEASON_ROLLOVER_OPERATION,
        &request_hash,
        Some(&previous_digest),
        &carry.authority.index,
        controlled_program,
        next_world.revision,
        next_season.revision,
        checkpoint,
    )
}

#[allow(clippy::too_many_arguments)]
fn insert_development_journal(
    transaction: &Transaction<'_>,
    request_id: &str,
    operation: &str,
    request_hash: &str,
    previous_state_digest: Option<&str>,
    index: &DevelopmentAuthorityIndex,
    program: &DevelopmentProgramState,
    source_world_revision: u64,
    source_season_revision: u64,
    checkpoint: &OrchestrationCheckpointRecord,
) -> Result<(), PersistenceError> {
    let replay = DevelopmentReplaySnapshot {
        authority_revision: index.revision,
        authority_digest: index.authoritative_digest.clone(),
        program: program.clone(),
    };
    let payload = encode_replay(&replay)?;
    transaction.execute(
        "INSERT INTO development_journal (
            revision, program_id, program_revision, request_id, operation, request_hash,
            previous_state_digest, state_digest, payload_hash, payload_json,
            orchestration_sequence, orchestration_digest, source_world_revision,
            source_season_revision, source_basketball_revision
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
        params![
            sqlite_development_revision(index.revision)?,
            program.program_id.as_str(),
            sqlite_development_revision(program.program_revision)?,
            request_id,
            operation,
            request_hash,
            previous_state_digest,
            index.authoritative_digest,
            development_payload_hash(&payload),
            payload,
            sqlite_orchestration_sequence(checkpoint.sequence)?,
            checkpoint.checkpoint_digest,
            sqlite_world_revision(source_world_revision)?,
            sqlite_season_revision(source_season_revision)?,
            sqlite_basketball_revision(index.production_context.source_basketball_revision)?,
        ],
    )?;
    Ok(())
}

fn development_orchestration_journal_payload(
    checkpoint: &OrchestrationCheckpointRecord,
    request_id: &str,
    operation: &str,
    request_hash: &str,
    source_basketball_revision: u64,
) -> Result<String, PersistenceError> {
    let full_payload: serde_json::Value = serde_json::from_str(&checkpoint.payload_json)?;
    let domain_boundaries = full_payload
        .get("domainBoundaries")
        .and_then(serde_json::Value::as_array)
        .ok_or(PersistenceError::OrchestrationDigestMismatch)?
        .iter()
        .filter(|boundary| {
            boundary
                .get("stateReference")
                .is_some_and(|reference| !reference.is_null())
        })
        .cloned()
        .collect::<Vec<_>>();
    let projection = DevelopmentOrchestrationJournalProjection {
        projection_schema_version: DEVELOPMENT_ORCHESTRATION_PROJECTION_SCHEMA_VERSION,
        projection_kind: DEVELOPMENT_ORCHESTRATION_PROJECTION_KIND.to_owned(),
        request_id: request_id.to_owned(),
        operation: operation.to_owned(),
        request_hash: request_hash.to_owned(),
        schema_version: checkpoint.boundary_schema_version,
        engine_version: checkpoint.engine_version.clone(),
        sequence: checkpoint.sequence,
        previous_checkpoint_digest: checkpoint.previous_checkpoint_digest.clone(),
        domain_boundaries,
        source_world_revision: checkpoint.world_revision,
        source_season_revision: checkpoint.season_revision,
        source_basketball_revision,
        source_world_digest: checkpoint.world_digest.clone(),
        source_season_digest: checkpoint.season_digest.clone(),
        authoritative_digest: checkpoint.checkpoint_digest.clone(),
    };
    let payload = serde_json::to_string(&projection)?;
    let projected_record = OrchestrationCheckpointRecord {
        payload_json: payload.clone(),
        ..checkpoint.clone()
    };
    validate_orchestration_payload_projection(&projected_record)?;
    Ok(payload)
}

pub(super) fn validate_development_rollover_checkpoint(
    checkpoint: &OrchestrationCheckpointRecord,
    development: Option<&DevelopmentAuthorityIndex>,
) -> Result<(), PersistenceError> {
    let payload: serde_json::Value = serde_json::from_str(&checkpoint.payload_json)?;
    let development_boundary = payload
        .get("domainBoundaries")
        .and_then(serde_json::Value::as_array)
        .and_then(|boundaries| {
            let mut matches = boundaries.iter().filter(|boundary| {
                boundary.get("domain").and_then(serde_json::Value::as_str) == Some("development")
            });
            let first = matches.next();
            if matches.next().is_some() {
                None
            } else {
                first
            }
        })
        .ok_or_else(|| {
            PersistenceError::InvalidOrchestrationBoundary(
                "season rollover checkpoint omits a unique Development boundary".to_owned(),
            )
        })?;
    let observed_reference = development_boundary.get("stateReference");
    let blocker = development_boundary.get("blocker");
    match development {
        Some(index) => {
            index
                .verify_authoritative_digest()
                .map_err(|error| PersistenceError::InvalidDevelopmentState(error.to_string()))?;
            let reference = observed_reference
                .filter(|reference| !reference.is_null())
                .ok_or_else(|| {
                    PersistenceError::InvalidOrchestrationBoundary(
                        "season rollover checkpoint omits the carried Development reference"
                            .to_owned(),
                    )
                })?;
            let exact = reference.get("domain").and_then(serde_json::Value::as_str)
                == Some("development")
                && reference
                    .get("schemaVersion")
                    .and_then(serde_json::Value::as_u64)
                    == Some(u64::from(index.schema_version))
                && reference
                    .get("stateVersion")
                    .and_then(serde_json::Value::as_str)
                    == Some(DEVELOPMENT_ENGINE_VERSION)
                && reference
                    .get("revision")
                    .and_then(serde_json::Value::as_u64)
                    == Some(index.revision)
                && reference
                    .get("authoritativeDigest")
                    .and_then(serde_json::Value::as_str)
                    == Some(index.authoritative_digest.as_str())
                && blocker.is_some_and(serde_json::Value::is_null);
            if !exact {
                return Err(PersistenceError::InvalidOrchestrationBoundary(
                    "season rollover checkpoint Development reference is not exact".to_owned(),
                ));
            }
        }
        None => {
            if observed_reference.is_none_or(|reference| !reference.is_null())
                || blocker.and_then(serde_json::Value::as_str)
                    != Some(DEVELOPMENT_UNINITIALIZED_BLOCKER)
            {
                return Err(PersistenceError::InvalidOrchestrationBoundary(
                    "uninitialized Development must remain explicitly blocked at rollover"
                        .to_owned(),
                ));
            }
        }
    }
    Ok(())
}

fn validate_development_orchestration_projection(
    connection: &Connection,
    checkpoint: &OrchestrationCheckpointRecord,
    request_id: &str,
    operation: &str,
    request_hash: &str,
    previous_state_digest: Option<&str>,
    replay: &DevelopmentReplaySnapshot,
) -> Result<(), PersistenceError> {
    if operation == DEVELOPMENT_SEASON_ROLLOVER_OPERATION {
        return validate_development_rollover_journal_projection(
            connection,
            checkpoint,
            request_id,
            request_hash,
            previous_state_digest,
            replay,
        );
    }
    let projection: DevelopmentOrchestrationJournalProjection =
        serde_json::from_str(&checkpoint.payload_json)
            .map_err(|_| PersistenceError::DevelopmentDigestMismatch)?;
    if projection.projection_schema_version != DEVELOPMENT_ORCHESTRATION_PROJECTION_SCHEMA_VERSION
        || projection.projection_kind != DEVELOPMENT_ORCHESTRATION_PROJECTION_KIND
        || projection.request_id != request_id
        || checkpoint.request_id != request_id
        || projection.operation != operation
        || projection.request_hash != request_hash
        || projection.schema_version != checkpoint.boundary_schema_version
        || projection.engine_version != checkpoint.engine_version
        || projection.sequence != checkpoint.sequence
        || projection.previous_checkpoint_digest != checkpoint.previous_checkpoint_digest
        || projection.source_world_revision != checkpoint.world_revision
        || projection.source_season_revision != checkpoint.season_revision
        || projection.source_basketball_revision
            != replay.program.production_context.source_basketball_revision
        || projection.source_world_digest != checkpoint.world_digest
        || projection.source_season_digest != checkpoint.season_digest
        || projection.authoritative_digest != checkpoint.checkpoint_digest
    {
        return Err(PersistenceError::DevelopmentDigestMismatch);
    }
    let development_boundary = projection
        .domain_boundaries
        .iter()
        .find(|boundary| {
            boundary.get("domain").and_then(serde_json::Value::as_str) == Some("development")
        })
        .ok_or(PersistenceError::DevelopmentDigestMismatch)?;
    let development_reference = development_boundary
        .get("stateReference")
        .and_then(serde_json::Value::as_object)
        .ok_or(PersistenceError::DevelopmentDigestMismatch)?;
    if development_boundary
        .get("blocker")
        .is_some_and(|blocker| !blocker.is_null())
        || development_reference
            .get("domain")
            .and_then(serde_json::Value::as_str)
            != Some("development")
        || development_reference
            .get("revision")
            .and_then(serde_json::Value::as_u64)
            != Some(replay.authority_revision)
        || development_reference
            .get("authoritativeDigest")
            .and_then(serde_json::Value::as_str)
            != Some(replay.authority_digest.as_str())
    {
        return Err(PersistenceError::DevelopmentDigestMismatch);
    }

    let previous_sequence = checkpoint
        .sequence
        .checked_sub(1)
        .ok_or(PersistenceError::DevelopmentDigestMismatch)?;
    let previous_checkpoint = load_orchestration_journal_record(connection, previous_sequence)?;
    if checkpoint.previous_checkpoint_digest.as_deref()
        != Some(previous_checkpoint.checkpoint_digest.as_str())
    {
        return Err(PersistenceError::DevelopmentDigestMismatch);
    }
    let previous_payload: serde_json::Value =
        serde_json::from_str(&previous_checkpoint.payload_json)?;
    let previous_boundaries = previous_payload
        .get("domainBoundaries")
        .and_then(serde_json::Value::as_array)
        .ok_or(PersistenceError::DevelopmentDigestMismatch)?;
    let mut seen_domains = std::collections::BTreeSet::new();
    for current_boundary in &projection.domain_boundaries {
        let domain = current_boundary
            .get("domain")
            .and_then(serde_json::Value::as_str)
            .ok_or(PersistenceError::DevelopmentDigestMismatch)?;
        if !seen_domains.insert(domain)
            || current_boundary
                .get("stateReference")
                .is_none_or(serde_json::Value::is_null)
        {
            return Err(PersistenceError::DevelopmentDigestMismatch);
        }
        if domain == "development" {
            continue;
        }
        let previous_boundary = previous_boundaries
            .iter()
            .find(|boundary| {
                boundary.get("domain").and_then(serde_json::Value::as_str) == Some(domain)
            })
            .ok_or(PersistenceError::DevelopmentDigestMismatch)?;
        if previous_boundary != current_boundary {
            return Err(PersistenceError::DevelopmentDigestMismatch);
        }
    }
    for previous_boundary in previous_boundaries.iter().filter(|boundary| {
        boundary
            .get("stateReference")
            .is_some_and(|reference| !reference.is_null())
            && boundary.get("domain").and_then(serde_json::Value::as_str) != Some("development")
    }) {
        let domain = previous_boundary
            .get("domain")
            .and_then(serde_json::Value::as_str)
            .ok_or(PersistenceError::DevelopmentDigestMismatch)?;
        if !projection.domain_boundaries.iter().any(|boundary| {
            boundary.get("domain").and_then(serde_json::Value::as_str) == Some(domain)
        }) {
            return Err(PersistenceError::DevelopmentDigestMismatch);
        }
    }
    Ok(())
}

fn validate_development_rollover_journal_projection(
    connection: &Connection,
    checkpoint: &OrchestrationCheckpointRecord,
    request_id: &str,
    _request_hash: &str,
    previous_state_digest: Option<&str>,
    replay: &DevelopmentReplaySnapshot,
) -> Result<(), PersistenceError> {
    previous_state_digest.ok_or(PersistenceError::DevelopmentDigestMismatch)?;
    let context = &replay.program.production_context;
    let payload: serde_json::Value = serde_json::from_str(&checkpoint.payload_json)?;
    let clock = payload
        .get("clock")
        .and_then(serde_json::Value::as_object)
        .ok_or(PersistenceError::DevelopmentDigestMismatch)?;
    let development_boundary = payload
        .get("domainBoundaries")
        .and_then(serde_json::Value::as_array)
        .and_then(|boundaries| {
            let mut matches = boundaries.iter().filter(|boundary| {
                boundary.get("domain").and_then(serde_json::Value::as_str) == Some("development")
            });
            let first = matches.next();
            if matches.next().is_some() {
                None
            } else {
                first
            }
        })
        .ok_or(PersistenceError::DevelopmentDigestMismatch)?;
    let development_reference = development_boundary
        .get("stateReference")
        .and_then(serde_json::Value::as_object)
        .ok_or(PersistenceError::DevelopmentDigestMismatch)?;
    let previous_checkpoint = checkpoint
        .sequence
        .checked_sub(1)
        .ok_or(PersistenceError::DevelopmentDigestMismatch)
        .and_then(|sequence| load_orchestration_journal_record(connection, sequence))?;
    if checkpoint.request_id != request_id
        || checkpoint.previous_checkpoint_digest.as_deref()
            != Some(previous_checkpoint.checkpoint_digest.as_str())
        || development_boundary
            .get("blocker")
            .is_none_or(|blocker| !blocker.is_null())
        || development_reference
            .get("domain")
            .and_then(serde_json::Value::as_str)
            != Some("development")
        || development_reference
            .get("schemaVersion")
            .and_then(serde_json::Value::as_u64)
            != Some(u64::from(replay.program.schema_version))
        || development_reference
            .get("stateVersion")
            .and_then(serde_json::Value::as_str)
            != Some(DEVELOPMENT_ENGINE_VERSION)
        || development_reference
            .get("revision")
            .and_then(serde_json::Value::as_u64)
            != Some(replay.authority_revision)
        || development_reference
            .get("authoritativeDigest")
            .and_then(serde_json::Value::as_str)
            != Some(replay.authority_digest.as_str())
        || clock.get("seasonId").and_then(serde_json::Value::as_str)
            != Some(context.season_id.as_str())
        || clock.get("seasonYear").and_then(serde_json::Value::as_u64)
            != Some(u64::from(context.season_year))
    {
        return Err(PersistenceError::DevelopmentDigestMismatch);
    }
    Ok(())
}

fn load_development_idempotent_result(
    connection: &Connection,
    request_id: &str,
    operation: &str,
    request_hash: &str,
) -> Result<Option<DevelopmentPersistenceResult>, PersistenceError> {
    let row = connection
        .query_row(
            "SELECT program_id, program_revision, operation, request_hash,
                    previous_state_digest, state_digest, payload_hash, payload_json, orchestration_sequence,
                    orchestration_digest, source_world_revision, source_season_revision,
                    source_basketball_revision
             FROM development_journal WHERE request_id = ?1",
            [request_id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, Option<String>>(4)?,
                    row.get::<_, String>(5)?,
                    row.get::<_, String>(6)?,
                    row.get::<_, String>(7)?,
                    row.get::<_, i64>(8)?,
                    row.get::<_, String>(9)?,
                    row.get::<_, i64>(10)?,
                    row.get::<_, i64>(11)?,
                    row.get::<_, i64>(12)?,
                ))
            },
        )
        .optional()?;
    let Some((
        program_id,
        program_revision,
        stored_operation,
        stored_request_hash,
        previous_state_digest,
        state_digest,
        payload_hash,
        payload,
        orchestration_sequence,
        orchestration_digest,
        source_world_revision,
        source_season_revision,
        source_basketball_revision,
    )) = row
    else {
        return Ok(None);
    };
    if stored_operation != operation || stored_request_hash != request_hash {
        return Err(PersistenceError::DevelopmentRequestConflict);
    }
    if program_revision < 0
        || orchestration_sequence < 0
        || source_world_revision < 0
        || source_season_revision < 0
        || source_basketball_revision < 0
        || payload_hash != development_payload_hash(&payload)
    {
        return Err(PersistenceError::DevelopmentDigestMismatch);
    }
    let replay = decode_replay(&payload, &state_digest)?;
    if replay.program.program_id.as_str() != program_id
        || replay.program.program_revision != program_revision as u64
        || replay.program.production_context.source_basketball_revision
            != source_basketball_revision as u64
    {
        return Err(PersistenceError::DevelopmentDigestMismatch);
    }
    let checkpoint = load_orchestration_journal_record(connection, orchestration_sequence as u64)?;
    if checkpoint.checkpoint_digest != orchestration_digest
        || checkpoint.world_revision != source_world_revision as u64
        || checkpoint.season_revision != source_season_revision as u64
    {
        return Err(PersistenceError::DevelopmentDigestMismatch);
    }
    validate_development_orchestration_projection(
        connection,
        &checkpoint,
        request_id,
        operation,
        request_hash,
        previous_state_digest.as_deref(),
        &replay,
    )?;
    let current_index = decode_current_development_index(
        load_development_index_row(connection)?
            .ok_or(PersistenceError::DevelopmentDigestMismatch)?,
    )?;
    let current_checkpoint = load_orchestration_record(connection)?
        .ok_or(PersistenceError::DevelopmentDigestMismatch)?;
    if current_index.production_context != replay.program.production_context
        || current_index.production_context.user_program_id != replay.program.program_id
        || current_checkpoint.world_revision != checkpoint.world_revision
        || current_checkpoint.season_revision != checkpoint.season_revision
        || current_checkpoint.world_digest != checkpoint.world_digest
        || current_checkpoint.season_digest != checkpoint.season_digest
    {
        return Err(PersistenceError::DevelopmentDigestMismatch);
    }
    Ok(Some(DevelopmentPersistenceResult {
        authority_revision: replay.authority_revision,
        authority_digest: replay.authority_digest,
        snapshot: replay.program,
        checkpoint,
        idempotent_replay: true,
    }))
}

fn decode_replay(
    payload: &str,
    state_digest: &str,
) -> Result<DevelopmentReplaySnapshot, PersistenceError> {
    if payload.len() > MAX_DEVELOPMENT_REPLAY_PAYLOAD_BYTES {
        return Err(PersistenceError::DevelopmentDigestMismatch);
    }
    let value: serde_json::Value = serde_json::from_str(payload)?;
    let replay: DevelopmentReplaySnapshot = if value.get("envelopeSchemaVersion").is_some() {
        let envelope: DevelopmentReplayEnvelope = serde_json::from_value(value)
            .map_err(|_| PersistenceError::DevelopmentDigestMismatch)?;
        decode_replay_envelope(envelope)?
    } else {
        // Schema-v10 development rows created before the compact envelope are retained as a
        // compatibility path. New writes always use the bounded, versioned envelope.
        serde_json::from_value(value).map_err(|_| PersistenceError::DevelopmentDigestMismatch)?
    };
    replay
        .program
        .verify_authoritative_digest()
        .map_err(|error| PersistenceError::InvalidDevelopmentState(error.to_string()))?;
    if replay.authority_digest != state_digest || !valid_digest(&replay.authority_digest) {
        return Err(PersistenceError::DevelopmentDigestMismatch);
    }
    Ok(replay)
}

fn encode_replay(replay: &DevelopmentReplaySnapshot) -> Result<String, PersistenceError> {
    let canonical = serde_json::to_vec(replay)?;
    let envelope = encode_replay_envelope(&canonical)?;
    let payload = serde_json::to_string(&envelope)?;
    if payload.len() > MAX_DEVELOPMENT_REPLAY_PAYLOAD_BYTES {
        return Err(PersistenceError::InvalidDevelopmentState(
            "development replay envelope exceeds the storage cap".to_owned(),
        ));
    }
    Ok(payload)
}

fn encode_replay_envelope(canonical: &[u8]) -> Result<DevelopmentReplayEnvelope, PersistenceError> {
    if canonical.len() > MAX_DEVELOPMENT_REPLAY_UNCOMPRESSED_BYTES {
        return Err(PersistenceError::InvalidDevelopmentState(
            "development replay exceeds the bounded uncompressed envelope".to_owned(),
        ));
    }
    let stored = zstd::bulk::compress(canonical, DEVELOPMENT_REPLAY_COMPRESSION_LEVEL)
        .map_err(|_| PersistenceError::DevelopmentDigestMismatch)?;
    if stored.len() > MAX_DEVELOPMENT_REPLAY_STORED_BYTES {
        return Err(PersistenceError::InvalidDevelopmentState(
            "development replay exceeds the bounded compressed envelope".to_owned(),
        ));
    }
    let envelope = DevelopmentReplayEnvelope {
        envelope_schema_version: DEVELOPMENT_REPLAY_ENVELOPE_SCHEMA_VERSION,
        codec: DEVELOPMENT_REPLAY_CODEC.to_owned(),
        codec_version: DEVELOPMENT_REPLAY_CODEC_VERSION.to_owned(),
        uncompressed_length: u32::try_from(canonical.len())
            .map_err(|_| PersistenceError::DevelopmentDigestMismatch)?,
        uncompressed_hash: replay_content_hash(canonical),
        stored_length: u32::try_from(stored.len())
            .map_err(|_| PersistenceError::DevelopmentDigestMismatch)?,
        stored_hash: replay_stored_hash(&stored),
        data: BASE64_STANDARD.encode(&stored),
    };
    Ok(envelope)
}

fn decode_replay_envelope(
    envelope: DevelopmentReplayEnvelope,
) -> Result<DevelopmentReplaySnapshot, PersistenceError> {
    let canonical = decode_replay_envelope_bytes(envelope)?;
    let replay: DevelopmentReplaySnapshot = serde_json::from_slice(&canonical)
        .map_err(|_| PersistenceError::DevelopmentDigestMismatch)?;
    if serde_json::to_vec(&replay).map_err(|_| PersistenceError::DevelopmentDigestMismatch)?
        != canonical
    {
        return Err(PersistenceError::DevelopmentDigestMismatch);
    }
    Ok(replay)
}

fn decode_replay_envelope_bytes(
    envelope: DevelopmentReplayEnvelope,
) -> Result<Vec<u8>, PersistenceError> {
    let uncompressed_length = usize::try_from(envelope.uncompressed_length)
        .map_err(|_| PersistenceError::DevelopmentDigestMismatch)?;
    let stored_length = usize::try_from(envelope.stored_length)
        .map_err(|_| PersistenceError::DevelopmentDigestMismatch)?;
    if envelope.envelope_schema_version != DEVELOPMENT_REPLAY_ENVELOPE_SCHEMA_VERSION
        || envelope.codec != DEVELOPMENT_REPLAY_CODEC
        || envelope.codec_version != DEVELOPMENT_REPLAY_CODEC_VERSION
        || uncompressed_length == 0
        || uncompressed_length > MAX_DEVELOPMENT_REPLAY_UNCOMPRESSED_BYTES
        || stored_length == 0
        || stored_length > MAX_DEVELOPMENT_REPLAY_STORED_BYTES
        || !valid_digest(&envelope.uncompressed_hash)
        || !valid_digest(&envelope.stored_hash)
        || envelope.data.len() > MAX_DEVELOPMENT_REPLAY_STORED_BYTES.saturating_mul(2)
    {
        return Err(PersistenceError::DevelopmentDigestMismatch);
    }
    let stored = BASE64_STANDARD
        .decode(envelope.data.as_bytes())
        .map_err(|_| PersistenceError::DevelopmentDigestMismatch)?;
    if stored.len() != stored_length
        || replay_stored_hash(&stored) != envelope.stored_hash
        || zstd::zstd_safe::find_frame_compressed_size(&stored)
            .map_err(|_| PersistenceError::DevelopmentDigestMismatch)?
            != stored.len()
    {
        return Err(PersistenceError::DevelopmentDigestMismatch);
    }
    let canonical = zstd::bulk::decompress(&stored, uncompressed_length)
        .map_err(|_| PersistenceError::DevelopmentDigestMismatch)?;
    if canonical.len() != uncompressed_length
        || replay_content_hash(&canonical) != envelope.uncompressed_hash
    {
        return Err(PersistenceError::DevelopmentDigestMismatch);
    }
    Ok(canonical)
}

fn replay_content_hash(bytes: &[u8]) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(DEVELOPMENT_REPLAY_CONTENT_HASH_DOMAIN.as_bytes());
    hasher.update(bytes);
    hasher.finalize().to_hex().to_string()
}

fn replay_stored_hash(bytes: &[u8]) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(DEVELOPMENT_REPLAY_STORED_HASH_DOMAIN.as_bytes());
    hasher.update(bytes);
    hasher.finalize().to_hex().to_string()
}

fn development_season_rollover_request_hash(
    previous_digest: &str,
    index: &DevelopmentAuthorityIndex,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    basketball: &BasketballSnapshot,
) -> Result<String, PersistenceError> {
    let payload = serde_json::to_vec(&(
        "cbb-dynasty/development-season-rollover/v1",
        previous_digest,
        &index.authoritative_digest,
        index.revision,
        &index.production_context,
        world.revision,
        authoritative_world_digest(world)?,
        season.revision,
        season_snapshot_digest(season, world)?,
        basketball.revision,
        basketball_snapshot_digest(basketball, world)?,
    ))?;
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-dynasty/development-season-rollover-request/v1\0");
    hasher.update(&payload);
    Ok(hasher.finalize().to_hex().to_string())
}

fn validate_next_development_checkpoint(
    checkpoint: &OrchestrationCheckpointRecord,
    previous: &OrchestrationCheckpointRecord,
    index: &DevelopmentAuthorityIndex,
) -> Result<(), PersistenceError> {
    validate_orchestration_payload_projection(checkpoint)?;
    if checkpoint.sequence != previous.sequence.saturating_add(1)
        || checkpoint.previous_checkpoint_digest.as_deref()
            != Some(previous.checkpoint_digest.as_str())
        || checkpoint.world_revision != previous.world_revision
        || checkpoint.season_revision != previous.season_revision
        || checkpoint.world_digest != previous.world_digest
        || checkpoint.season_digest != previous.season_digest
    {
        return Err(PersistenceError::InvalidOrchestrationBoundary(
            "development checkpoint changed canonical source identity or chain".to_owned(),
        ));
    }
    let payload: serde_json::Value = serde_json::from_str(&checkpoint.payload_json)?;
    let development_digest = payload
        .get("domainBoundaries")
        .and_then(serde_json::Value::as_array)
        .and_then(|boundaries| {
            boundaries.iter().find(|boundary| {
                boundary.get("domain").and_then(serde_json::Value::as_str) == Some("development")
            })
        })
        .and_then(|boundary| boundary.get("stateReference"))
        .and_then(|reference| reference.get("authoritativeDigest"))
        .and_then(serde_json::Value::as_str);
    if development_digest != Some(index.authoritative_digest.as_str()) {
        return Err(PersistenceError::InvalidOrchestrationBoundary(
            "development checkpoint does not reference the updated authority digest".to_owned(),
        ));
    }
    Ok(())
}

pub(super) fn validate_development_journal(
    connection: &Connection,
    current: Option<&DevelopmentAuthorityIndex>,
) -> Result<Vec<DevelopmentJournalDigest>, PersistenceError> {
    let mut statement = connection.prepare(
        "SELECT revision, program_id, program_revision, request_id, operation, request_hash,
                previous_state_digest, state_digest, payload_hash, payload_json,
                orchestration_sequence, orchestration_digest, source_world_revision,
                source_season_revision, source_basketball_revision
         FROM development_journal ORDER BY revision",
    )?;
    let rows = statement.query_map([], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, i64>(2)?,
            row.get::<_, String>(3)?,
            row.get::<_, String>(4)?,
            row.get::<_, String>(5)?,
            row.get::<_, Option<String>>(6)?,
            row.get::<_, String>(7)?,
            row.get::<_, String>(8)?,
            row.get::<_, String>(9)?,
            row.get::<_, i64>(10)?,
            row.get::<_, String>(11)?,
            row.get::<_, i64>(12)?,
            row.get::<_, i64>(13)?,
            row.get::<_, i64>(14)?,
        ))
    })?;
    let mut chain = Vec::new();
    let mut previous = None;
    for row in rows {
        let (
            revision,
            program_id,
            program_revision,
            request_id,
            operation,
            request_hash,
            stored_previous,
            state_digest,
            payload_hash,
            payload,
            orchestration_sequence,
            orchestration_digest,
            source_world_revision,
            source_season_revision,
            source_basketball_revision,
        ) = row?;
        if revision < 0
            || program_revision < 0
            || orchestration_sequence < 0
            || source_world_revision < 0
            || source_season_revision < 0
            || source_basketball_revision < 0
            || revision as usize != chain.len()
            || validate_development_request(&request_id, &operation, &request_hash).is_err()
            || stored_previous != previous
            || !valid_digest(&state_digest)
            || !valid_digest(&orchestration_digest)
            || payload_hash != development_payload_hash(&payload)
        {
            return Err(PersistenceError::DevelopmentDigestMismatch);
        }
        let replay = decode_replay(&payload, &state_digest)?;
        if replay.authority_revision != revision as u64
            || replay.program.program_id.as_str() != program_id
            || replay.program.program_revision != program_revision as u64
        {
            return Err(PersistenceError::DevelopmentDigestMismatch);
        }
        let checkpoint =
            load_orchestration_journal_record(connection, orchestration_sequence as u64)?;
        if checkpoint.checkpoint_digest != orchestration_digest
            || checkpoint.world_revision != source_world_revision as u64
            || checkpoint.season_revision != source_season_revision as u64
            || replay.program.production_context.source_basketball_revision
                != source_basketball_revision as u64
        {
            return Err(PersistenceError::DevelopmentDigestMismatch);
        }
        validate_development_orchestration_projection(
            connection,
            &checkpoint,
            &request_id,
            &operation,
            &request_hash,
            stored_previous.as_deref(),
            &replay,
        )?;
        chain.push((
            revision as u64,
            request_id,
            operation,
            request_hash,
            state_digest.clone(),
            payload_hash,
            orchestration_sequence as u64,
            orchestration_digest,
        ));
        previous = Some(state_digest);
    }
    match (current, chain.last()) {
        (None, None) => {}
        (Some(current), Some((revision, _, _, _, digest, _, _, _)))
            if *revision == current.revision && digest == &current.authoritative_digest => {}
        _ => return Err(PersistenceError::DevelopmentDigestMismatch),
    }
    Ok(chain)
}

pub(super) fn validate_all_development_program_rows(
    connection: &Connection,
    index: &DevelopmentAuthorityIndex,
    basketball: &BasketballSnapshot,
) -> Result<Vec<(String, u64, String, String)>, PersistenceError> {
    let mut statement = connection.prepare(
        "SELECT program_id, program_revision, authoritative_digest, payload_hash, payload_json
         FROM development_program_state ORDER BY program_id",
    )?;
    let rows = statement.query_map([], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, i64>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, String>(3)?,
            row.get::<_, String>(4)?,
        ))
    })?;
    let mut projections = Vec::new();
    for row in rows {
        let row = row?;
        let program_id = ProgramId::new(row.0.clone())
            .map_err(|_| PersistenceError::DevelopmentDigestMismatch)?;
        let program = decode_development_program(row.clone(), index)?;
        validate_user_program_source(&program, basketball)?;
        projections.push((
            program_id.to_string(),
            program.program_revision,
            program.authoritative_digest,
            row.3,
        ));
    }
    if projections.len() != index.programs.len() {
        return Err(PersistenceError::DevelopmentDigestMismatch);
    }
    Ok(projections)
}

fn persistence_result(
    index: &DevelopmentAuthorityIndex,
    snapshot: DevelopmentProgramState,
    checkpoint: OrchestrationCheckpointRecord,
    idempotent_replay: bool,
) -> Result<DevelopmentPersistenceResult, PersistenceError> {
    index
        .verify_authoritative_digest()
        .map_err(|error| PersistenceError::InvalidDevelopmentState(error.to_string()))?;
    snapshot
        .verify_authoritative_digest()
        .map_err(|error| PersistenceError::InvalidDevelopmentState(error.to_string()))?;
    Ok(DevelopmentPersistenceResult {
        authority_revision: index.revision,
        authority_digest: index.authoritative_digest.clone(),
        snapshot,
        checkpoint,
        idempotent_replay,
    })
}

fn validate_development_request(
    request_id: &str,
    operation: &str,
    request_hash: &str,
) -> Result<(), PersistenceError> {
    if request_id.is_empty()
        || request_id.len() > 96
        || request_id.bytes().any(|byte| {
            !(byte.is_ascii_lowercase() || byte.is_ascii_digit() || matches!(byte, b'-' | b'_'))
        })
        || operation.is_empty()
        || operation.len() > 80
        || operation
            .bytes()
            .any(|byte| !(byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-'))
        || !valid_digest(request_hash)
    {
        return Err(PersistenceError::InvalidDevelopmentState(
            "request identity, operation, or request hash is invalid".to_owned(),
        ));
    }
    Ok(())
}

fn sqlite_development_revision(revision: u64) -> Result<i64, PersistenceError> {
    i64::try_from(revision).map_err(|_| {
        PersistenceError::InvalidDevelopmentState(
            "development revision exceeds the supported SQLite integer range".to_owned(),
        )
    })
}

fn development_payload_hash(payload: &str) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-dynasty/development-payload/v2");
    hasher.update(payload.as_bytes());
    hasher.finalize().to_hex().to_string()
}

#[cfg(test)]
mod replay_envelope_tests {
    use super::*;

    fn sample_bytes() -> Vec<u8> {
        serde_json::to_vec(&serde_json::json!({
            "revision": 42,
            "players": (0..24)
                .map(|index| serde_json::json!({
                    "id": format!("player-{index:02}"),
                    "attributes": [72, 74, 76, 78, 80, 82],
                    "plan": "balanced"
                }))
                .collect::<Vec<_>>()
        }))
        .expect("sample json")
    }

    #[test]
    fn replay_envelope_is_deterministic_and_bounded() {
        let canonical = sample_bytes();
        let first = encode_replay_envelope(&canonical).expect("first envelope");
        let second = encode_replay_envelope(&canonical).expect("second envelope");
        assert_eq!(first, second);
        assert!(usize::try_from(first.stored_length).expect("stored size") < canonical.len());
        assert_eq!(
            decode_replay_envelope_bytes(first).expect("decode envelope"),
            canonical
        );
    }

    #[test]
    fn replay_envelope_rejects_unknown_corrupt_trailing_and_bomb_inputs() {
        let canonical = sample_bytes();
        let envelope = encode_replay_envelope(&canonical).expect("valid envelope");

        let mut unknown = envelope.clone();
        unknown.codec_version = "zstd-unknown".to_owned();
        assert!(decode_replay_envelope_bytes(unknown).is_err());

        let mut corrupt = envelope.clone();
        corrupt.data.replace_range(0..1, "A");
        assert!(decode_replay_envelope_bytes(corrupt).is_err());

        let mut trailing = envelope.clone();
        let mut stored = BASE64_STANDARD
            .decode(trailing.data.as_bytes())
            .expect("stored frame");
        stored.push(0);
        trailing.stored_length = u32::try_from(stored.len()).expect("stored length");
        trailing.stored_hash = replay_stored_hash(&stored);
        trailing.data = BASE64_STANDARD.encode(&stored);
        assert!(decode_replay_envelope_bytes(trailing).is_err());

        let mut bomb = envelope;
        bomb.uncompressed_length =
            u32::try_from(MAX_DEVELOPMENT_REPLAY_UNCOMPRESSED_BYTES + 1).expect("bomb length");
        assert!(decode_replay_envelope_bytes(bomb).is_err());
    }

    #[test]
    fn replay_decoder_accepts_canonical_pre_envelope_schema_v10_rows() {
        let directory = tempfile::tempdir().expect("temporary save");
        let path = directory.path().join("legacy-development-replay.sqlite");
        let mut store = SaveStore::open(&path).expect("open save");
        let world = store
            .create_generated_world(4_732, 2026)
            .expect("production world");
        let season = store
            .load_season_snapshot()
            .expect("load season")
            .expect("season");
        let basketball = store
            .load_basketball_snapshot()
            .expect("load basketball")
            .expect("basketball");
        let program_id = world.universe.programs[0].id.clone();
        let authority = sim_development::initialize_production_development(
            &world,
            &season,
            &basketball,
            &program_id,
        )
        .expect("development authority");
        let replay = DevelopmentReplaySnapshot {
            authority_revision: authority.index.revision,
            authority_digest: authority.index.authoritative_digest.clone(),
            program: authority
                .programs
                .get(&program_id)
                .expect("user program")
                .clone(),
        };
        let legacy_payload = serde_json::to_string(&replay).expect("legacy plain row");
        let decoded = decode_replay(&legacy_payload, &replay.authority_digest)
            .expect("old schema-v10 row remains readable");
        assert_eq!(decoded, replay);

        let previous_digest = "b".repeat(64);
        let checkpoint_digest = "c".repeat(64);
        let world_digest = "d".repeat(64);
        let season_digest = "e".repeat(64);
        let request_hash = "a".repeat(64);
        let world_boundary = serde_json::json!({
            "domain": "world",
            "stateReference": {
                "domain": "world",
                "schemaVersion": 1,
                "stateVersion": "test",
                "revision": 0,
                "authoritativeDigest": world_digest,
            },
            "blocker": null
        });
        let previous_payload = serde_json::json!({
            "schemaVersion": 1,
            "engineVersion": "test",
            "sequence": 0,
            "previousCheckpointDigest": null,
            "domainBoundaries": [world_boundary],
            "sourceWorldRevision": 0,
            "sourceSeasonRevision": 0,
            "sourceWorldDigest": world_digest,
            "sourceSeasonDigest": season_digest,
            "authoritativeDigest": previous_digest,
        })
        .to_string();
        let connection = Connection::open_in_memory().expect("in-memory journal");
        connection
            .execute_batch(
                "CREATE TABLE orchestration_journal (
                    sequence INTEGER PRIMARY KEY,
                    request_id TEXT NOT NULL,
                    world_revision INTEGER NOT NULL,
                    season_revision INTEGER NOT NULL,
                    previous_checkpoint_digest TEXT,
                    checkpoint_digest TEXT NOT NULL,
                    payload_hash TEXT NOT NULL,
                    payload_json TEXT NOT NULL
                 );",
            )
            .expect("journal schema");
        connection
            .execute(
                "INSERT INTO orchestration_journal (
                    sequence, request_id, world_revision, season_revision,
                    previous_checkpoint_digest, checkpoint_digest, payload_hash, payload_json
                 ) VALUES (0, 'previous', 0, 0, NULL, ?1, ?2, ?3)",
                params![
                    previous_digest,
                    orchestration_payload_hash(&previous_payload),
                    previous_payload
                ],
            )
            .expect("previous checkpoint");
        let development_boundary = serde_json::json!({
            "domain": "development",
            "stateReference": {
                "domain": "development",
                "schemaVersion": DEVELOPMENT_SCHEMA_VERSION,
                "stateVersion": "test",
                "revision": replay.authority_revision,
                "authoritativeDigest": replay.authority_digest,
            },
            "blocker": null
        });
        let current_payload = serde_json::json!({
            "schemaVersion": 1,
            "engineVersion": "test",
            "sequence": 1,
            "previousCheckpointDigest": previous_digest,
            "domainBoundaries": [world_boundary, development_boundary],
            "sourceWorldRevision": 0,
            "sourceSeasonRevision": 0,
            "sourceWorldDigest": world_digest,
            "sourceSeasonDigest": season_digest,
            "authoritativeDigest": checkpoint_digest,
        })
        .to_string();
        let current = OrchestrationCheckpointRecord {
            boundary_schema_version: 1,
            engine_version: "test".to_owned(),
            sequence: 1,
            request_id: "development-init".to_owned(),
            world_revision: 0,
            season_revision: 0,
            world_digest,
            season_digest,
            previous_checkpoint_digest: Some(previous_digest),
            checkpoint_digest,
            payload_json: current_payload,
        };
        let compact = development_orchestration_journal_payload(
            &current,
            "development-init",
            "initialize",
            &request_hash,
            replay.program.production_context.source_basketball_revision,
        )
        .expect("compact projection");
        let compact_record = OrchestrationCheckpointRecord {
            payload_json: compact,
            ..current
        };
        validate_development_orchestration_projection(
            &connection,
            &compact_record,
            "development-init",
            "initialize",
            &request_hash,
            None,
            &replay,
        )
        .expect("valid compact projection");

        for (field, tampered) in [
            ("requestId", serde_json::json!("other-request")),
            ("operation", serde_json::json!("other-operation")),
            ("requestHash", serde_json::json!("f".repeat(64))),
            ("sequence", serde_json::json!(2)),
            (
                "previousCheckpointDigest",
                serde_json::json!("1".repeat(64)),
            ),
            ("authoritativeDigest", serde_json::json!("2".repeat(64))),
        ] {
            let mut payload: serde_json::Value =
                serde_json::from_str(&compact_record.payload_json).expect("projection json");
            payload[field] = tampered;
            let tampered_record = OrchestrationCheckpointRecord {
                payload_json: serde_json::to_string(&payload).expect("tampered projection"),
                ..compact_record.clone()
            };
            assert!(
                validate_development_orchestration_projection(
                    &connection,
                    &tampered_record,
                    "development-init",
                    "initialize",
                    &request_hash,
                    None,
                    &replay,
                )
                .is_err(),
                "tampered {field} must fail"
            );
        }
        for (domain, key) in [
            ("world", "authoritativeDigest"),
            ("development", "revision"),
        ] {
            let mut payload: serde_json::Value =
                serde_json::from_str(&compact_record.payload_json).expect("projection json");
            let boundary = payload["domainBoundaries"]
                .as_array_mut()
                .expect("domain boundaries")
                .iter_mut()
                .find(|boundary| boundary["domain"] == domain)
                .expect("domain boundary");
            boundary["stateReference"][key] = if key == "revision" {
                serde_json::json!(99)
            } else {
                serde_json::json!("3".repeat(64))
            };
            let tampered_record = OrchestrationCheckpointRecord {
                payload_json: serde_json::to_string(&payload).expect("tampered domain"),
                ..compact_record.clone()
            };
            assert!(
                validate_development_orchestration_projection(
                    &connection,
                    &tampered_record,
                    "development-init",
                    "initialize",
                    &request_hash,
                    None,
                    &replay,
                )
                .is_err(),
                "tampered {domain} reference must fail"
            );
        }
    }

    #[test]
    fn rollover_checkpoint_preserves_the_exact_uninitialized_development_blocker() {
        let checkpoint = OrchestrationCheckpointRecord {
            boundary_schema_version: 1,
            engine_version: "test".to_owned(),
            sequence: 1,
            request_id: "season-rollover-2027".to_owned(),
            world_revision: 1,
            season_revision: 0,
            world_digest: "a".repeat(64),
            season_digest: "b".repeat(64),
            previous_checkpoint_digest: Some("c".repeat(64)),
            checkpoint_digest: "d".repeat(64),
            payload_json: serde_json::json!({
                "domainBoundaries": [{
                    "domain": "development",
                    "stateReference": null,
                    "blocker": DEVELOPMENT_UNINITIALIZED_BLOCKER,
                }]
            })
            .to_string(),
        };
        validate_development_rollover_checkpoint(&checkpoint, None)
            .expect("uninitialized Development remains explicitly blocked");

        let mut tampered_payload: serde_json::Value =
            serde_json::from_str(&checkpoint.payload_json).expect("checkpoint payload");
        tampered_payload["domainBoundaries"][0]["blocker"] =
            serde_json::json!("Development will be initialized later");
        let tampered = OrchestrationCheckpointRecord {
            payload_json: tampered_payload.to_string(),
            ..checkpoint
        };
        assert!(validate_development_rollover_checkpoint(&tampered, None).is_err());
    }
}
