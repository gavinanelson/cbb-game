use std::collections::{BTreeMap, BTreeSet};

use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64_STANDARD};
use serde::{Deserialize, Serialize};
use sim_careers::{
    CAREERS_SCHEMA_VERSION, CareerCalendar, CareerHistoryRecord, CareersAction,
    CareersActionResult, CareersAuthorityMode, CareersCompletedSeasonArchive, CareersPlayerShard,
    CareersProductionContext, CareersShardAction, CareersShardContext, CareersShardPlanRequest,
    CareersState, PlayerCareer, TransferRiskEvaluation, completed_season_archive_digest,
    player_career_digest, production::rollover_production_careers_at_checkpoint,
};

use super::*;

const CAREERS_BUCKET_COUNT: u16 = 256;
const CAREERS_REPLAY_ENVELOPE_VERSION: u16 = 1;
const CAREERS_REPLAY_CODEC: &str = "zstd";
const CAREERS_REPLAY_CODEC_VERSION: &str = "zstd-1.5.7-level-3";
const CAREERS_REPLAY_COMPRESSION_LEVEL: i32 = 3;
const CAREERS_PROJECTION_VERSION: u16 = 1;
const MAX_CAREERS_REPLAY_UNCOMPRESSED_BYTES: usize = 512 * 1024;
const MAX_CAREERS_REPLAY_STORED_BYTES: usize = 256 * 1024;
const MAX_CAREERS_COMPLETED_SEASON_ARCHIVES: usize = 128;
const MAX_CAREERS_ARCHIVE_UNCOMPRESSED_BYTES: usize = 32 * 1024 * 1024;
const MAX_CAREERS_ARCHIVE_STORED_BYTES: usize = 8 * 1024 * 1024;
const CAREERS_ARCHIVE_COMPRESSION_LEVEL: i32 = 3;
const UPDATE_MOCK_DRAFT_OPERATION: &str = "update-mock-draft";
const APPLY_RETENTION_OPERATION: &str = "apply-careers-retention";
const RESOLVE_PORTAL_CHOICE_OPERATION: &str = "resolve-careers-portal-choice";
const ENTER_PORTAL_OPERATION: &str = "enter-careers-portal";
const RETURN_TO_ORIGINAL_PROGRAM_OPERATION: &str = "return-careers-original-program";
const DECLARE_FOR_DRAFT_OPERATION: &str = "declare-careers-draft";
const WITHDRAW_FROM_DRAFT_OPERATION: &str = "withdraw-careers-draft";
const FINALIZE_DRAFT_DECLARATION_OPERATION: &str = "finalize-careers-draft";
const CALENDAR_ADVANCE_OPERATION: &str = "calendar-advance";
pub(super) const PUBLISH_PORTAL_OFFER_OPERATION: &str = "publish-careers-portal-offer";
pub(super) const ACCEPT_PORTAL_OFFER_OPERATION: &str = "accept-careers-portal-offer";

mod portal_persistence;
pub use portal_persistence::{
    PortalOfferPublication, PortalOfferPublicationPersistenceResult, PortalTransferAcceptance,
    PortalTransferPersistenceResult,
};

type CareersIndexRow = (
    i64,
    i64,
    String,
    String,
    String,
    String,
    String,
    String,
    String,
    i64,
    i64,
    String,
    String,
    i64,
    String,
    i64,
    String,
    String,
    String,
    String,
    i64,
    String,
);

type CareersPlayerRow = (String, i64, i64, String, String, String);
type CareersArchiveRow = (
    i64,
    String,
    i64,
    i64,
    i64,
    String,
    i64,
    String,
    i64,
    String,
    Vec<u8>,
    String,
);
type CareersBucketLeaves = Vec<Vec<(String, String)>>;

type CareersArchiveBackupProjection = (u16, String, u64, u64, String, String);

struct EncodedCareersArchive {
    uncompressed_length: u32,
    uncompressed_hash: String,
    stored_length: u32,
    stored_hash: String,
    stored: Vec<u8>,
    storage_digest: String,
}

struct DecodedCareersArchive {
    archive: CareersCompletedSeasonArchive,
    storage_digest: String,
}

struct CareersInitialShardBuckets {
    players: CareersBucketLeaves,
    programs: CareersBucketLeaves,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CareersAuthorityIndex {
    pub schema_version: u16,
    pub simulation_version: String,
    pub revision: u64,
    pub authoritative_digest: String,
    pub seed: u64,
    pub day: u16,
    pub calendar: CareerCalendar,
    pub production_context: CareersProductionContext,
    pub initial_authority_digest: String,
    pub identity_registry_digest: String,
    pub player_root_digest: String,
    pub program_root_digest: String,
    pub player_count: u32,
    pub program_count: u32,
    #[serde(default, skip_serializing_if = "archive_count_is_zero")]
    pub completed_archive_count: u16,
    #[serde(
        default = "empty_careers_completed_season_archive_root",
        skip_serializing_if = "is_empty_careers_completed_season_archive_root"
    )]
    pub completed_archive_root_digest: String,
    pub initial_world_digest: String,
    pub initial_basketball_digest: String,
}

impl CareersAuthorityIndex {
    pub fn verify_authoritative_digest(&self) -> Result<(), PersistenceError> {
        validate_careers_index(self)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CareersLoadedPlayer {
    pub index: CareersAuthorityIndex,
    pub player_revision: u64,
    pub player_digest: String,
    pub player: PlayerCareer,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CareersPersistenceResult {
    pub index: CareersAuthorityIndex,
    pub player: Option<PlayerCareer>,
    pub player_revision: Option<u64>,
    pub player_digest: Option<String>,
    pub result: Option<CareersActionResult>,
    pub checkpoint: OrchestrationCheckpointRecord,
    pub idempotent_replay: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CareersSeasonRolloverPreview {
    pub state: CareersState,
    pub index: CareersAuthorityIndex,
}

pub(super) struct CareersSeasonRolloverCarry {
    pub preview: CareersSeasonRolloverPreview,
    stored_index: CareersAuthorityIndex,
    stored_state_digest: String,
}

pub(super) struct PreparedCareersClockAdvance {
    pub(super) previous: CareersAuthorityIndex,
    pub(super) next: CareersAuthorityIndex,
    request_hash: String,
}

struct DecodedCareersPlayer {
    revision: u64,
    row_digest: String,
    canonical_digest: String,
    player: PlayerCareer,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CareersProgramSummary {
    program_id: String,
    program_revision: u64,
    event_count: u32,
    last_event_day: Option<u16>,
    history_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CareersReplayCheckpoint {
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
    #[serde(default, skip_serializing_if = "String::is_empty")]
    payload_json: String,
}

impl From<&OrchestrationCheckpointRecord> for CareersReplayCheckpoint {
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
            payload_json: String::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind", deny_unknown_fields)]
#[allow(clippy::large_enum_variant)]
enum CareersReplayResult {
    Initialization {
        index: CareersAuthorityIndex,
        checkpoint: CareersReplayCheckpoint,
    },
    PlayerMutation {
        index: CareersAuthorityIndex,
        player: PlayerCareer,
        player_revision: u64,
        player_digest: String,
        result: CareersActionResult,
        checkpoint: CareersReplayCheckpoint,
    },
    ClockAdvance {
        index: CareersAuthorityIndex,
        checkpoint: CareersReplayCheckpoint,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CareersReplayEnvelope {
    envelope_version: u16,
    codec: String,
    codec_version: String,
    uncompressed_length: u32,
    uncompressed_hash: String,
    stored_length: u32,
    stored_hash: String,
    data: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CareersJournalProjection {
    projection_version: u16,
    request_id: String,
    operation: String,
    request_hash: String,
    careers_revision: u64,
    careers_digest: String,
    source_save_id: String,
    season_id: String,
    initial_world_revision: u64,
    initial_world_digest: String,
    initial_basketball_revision: u64,
    initial_basketball_digest: String,
    controlled_program_id: String,
    controlled_coach_id: String,
    authority_mode: CareersAuthorityMode,
    orchestration_sequence: u64,
    orchestration_digest: String,
    #[serde(default = "empty_careers_external_authorization_hash")]
    external_authorization_hash: String,
}

fn empty_careers_external_authorization_hash() -> String {
    careers_external_authorization_hash(&[])
}

impl SaveStore {
    /// Loads only the compact Careers aggregate index.
    ///
    /// This is the read-only route-entry path. It never initializes Careers and
    /// never decodes any player row.
    pub fn load_careers_index(&self) -> Result<Option<CareersAuthorityIndex>, PersistenceError> {
        let Some(row) = load_careers_index_row(&self.connection)? else {
            return Ok(None);
        };
        let index = decode_careers_index(row)?;
        validate_bucket_index_roots(&self.connection, &index)?;
        Ok(Some(index))
    }

    /// Reconstructs and validates the complete active Careers authority,
    /// including separately compressed completed-season archives.
    ///
    /// Route entry points should continue to prefer [`Self::load_careers_index`]
    /// or bounded shard loads. This intentionally expensive path is for
    /// rollover, audit, export, and recovery boundaries.
    pub fn load_careers_state(&self) -> Result<Option<CareersState>, PersistenceError> {
        let Some(index) = self.load_careers_index()? else {
            return Ok(None);
        };
        load_complete_careers_state(&self.connection, &index, None).map(Some)
    }

    pub fn preview_careers_season_rollover(
        &self,
        next_world: &WorldSnapshot,
        next_basketball: &BasketballSnapshot,
        next_season: &SeasonSnapshot,
    ) -> Result<Option<CareersSeasonRolloverPreview>, PersistenceError> {
        let current_save = load_authoritative_save_snapshot(&self.connection)?;
        let current_season_record =
            load_season_record(&self.connection)?.ok_or(PersistenceError::SeasonNotFound)?;
        let current_season = decode_season_record(current_season_record, &current_save.world)?;
        Ok(prepare_careers_season_rollover(
            &self.connection,
            &current_save.world,
            &current_season,
            &current_save.basketball,
            next_world,
            next_season,
            next_basketball,
        )?
        .map(|carry| carry.preview))
    }

    /// Loads one player shard plus the compact index.
    pub fn load_careers_player(
        &self,
        player_id: &str,
    ) -> Result<Option<CareersLoadedPlayer>, PersistenceError> {
        validate_careers_identifier(player_id)?;
        let Some(index) = self.load_careers_index()? else {
            return Ok(None);
        };
        let Some(row) = load_careers_player_row(&self.connection, player_id)? else {
            return Ok(None);
        };
        let player = decode_careers_player(row)?;
        validate_player_bucket(&self.connection, bucket_for_id(player_id), &index)?;
        Ok(Some(CareersLoadedPlayer {
            index,
            player_revision: player.revision,
            player_digest: player.canonical_digest,
            player: player.player,
        }))
    }

    /// Loads a bounded set of Careers player shards while validating each
    /// referenced bucket only once. Roster and live-game projections use this
    /// instead of reconstructing the full national Careers authority.
    pub fn load_careers_players(
        &self,
        player_ids: &[String],
    ) -> Result<Option<Vec<PlayerCareer>>, PersistenceError> {
        if player_ids.len() > 32
            || player_ids
                .iter()
                .any(|player_id| validate_careers_identifier(player_id).is_err())
            || player_ids.iter().collect::<BTreeSet<_>>().len() != player_ids.len()
        {
            return Err(PersistenceError::InvalidCareersState(
                "Careers projection requires at most 32 unique player IDs".to_owned(),
            ));
        }
        let Some(index) = self.load_careers_index()? else {
            return Ok(None);
        };
        let mut players = Vec::with_capacity(player_ids.len());
        let mut buckets = BTreeSet::new();
        for player_id in player_ids {
            let row = load_careers_player_row(&self.connection, player_id)?
                .ok_or(PersistenceError::CareersNotFound)?;
            let player = decode_careers_player(row)?;
            buckets.insert(bucket_for_id(player_id));
            players.push(player.player);
        }
        for bucket in buckets {
            validate_player_bucket(&self.connection, bucket, &index)?;
        }
        Ok(Some(players))
    }

    #[allow(clippy::too_many_arguments)]
    pub fn initialize_careers_with_orchestration(
        &mut self,
        request_id: &str,
        request_hash: &str,
        expected_checkpoint_digest: &str,
        authority: CareersState,
        cancel_before_persist: bool,
        build_checkpoint: impl FnOnce(
            &CareersAuthorityIndex,
            &OrchestrationCheckpointRecord,
        ) -> Result<OrchestrationCheckpointRecord, String>,
    ) -> Result<CareersPersistenceResult, PersistenceError> {
        validate_careers_request(request_id, "initialize", request_hash)?;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        if let Some(replay) =
            load_careers_idempotent_initialization(&transaction, request_id, request_hash)?
        {
            return Ok(replay);
        }
        if load_careers_index_row(&transaction)?.is_some() {
            return Err(PersistenceError::CareersAlreadyExists);
        }
        if cancel_before_persist {
            return Err(PersistenceError::CareersCancelled);
        }

        let save = load_authoritative_save_snapshot(&transaction)?;
        let season_record =
            load_season_record(&transaction)?.ok_or(PersistenceError::SeasonNotFound)?;
        let season = decode_season_record(season_record, &save.world)?;
        let previous = load_orchestration_record(&transaction)?
            .ok_or(PersistenceError::OrchestrationNotFound)?;
        validate_orchestration_record(&previous, &save.world, &season)?;
        if previous.checkpoint_digest != expected_checkpoint_digest {
            return Err(PersistenceError::OrchestrationRevisionConflict);
        }

        let mut index = build_careers_index(&authority, &save.world, &save.basketball, &season)?;
        let buckets = insert_careers_shards(&transaction, &authority)?;
        insert_careers_completed_season_archives(
            &transaction,
            &authority.completed_season_archives,
        )?;
        insert_bucket_roots(&transaction, "player", &buckets.players)?;
        insert_bucket_roots(&transaction, "program", &buckets.programs)?;
        index.player_root_digest = top_root("player", &buckets.players);
        index.program_root_digest = top_root("program", &buckets.programs);
        index.authoritative_digest = careers_index_digest(&index)?;
        insert_careers_index(&transaction, &index)?;

        let checkpoint = build_checkpoint(&index, &previous)
            .map_err(PersistenceError::InvalidOrchestrationBoundary)?;
        validate_next_recruiting_checkpoint(&checkpoint, &previous, &save.world, &season)?;

        insert_careers_authority_journal(
            &transaction,
            request_id,
            "initialize",
            request_hash,
            None,
            &index,
            &checkpoint,
        )?;
        replace_orchestration_checkpoint(&transaction, &previous, &checkpoint)?;
        transaction.commit()?;
        Ok(CareersPersistenceResult {
            index,
            player: None,
            player_revision: None,
            player_digest: None,
            result: None,
            checkpoint,
            idempotent_replay: false,
        })
    }

    pub fn evaluate_careers_transfer_risk(
        &self,
        player_id: &str,
    ) -> Result<TransferRiskEvaluation, PersistenceError> {
        validate_careers_identifier(player_id)?;
        let index = decode_careers_index(
            load_careers_index_row(&self.connection)?.ok_or(PersistenceError::CareersNotFound)?,
        )?;
        validate_bucket_index_roots(&self.connection, &index)?;
        let shard = load_careers_player_shard(&self.connection, &index, player_id)?;
        shard
            .evaluate_transfer_risk()
            .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))
    }

    #[allow(clippy::too_many_arguments)]
    pub fn mutate_careers_mock_draft_with_orchestration(
        &mut self,
        request_id: &str,
        request_hash: &str,
        expected_revision: u64,
        expected_state_digest: &str,
        expected_player_revision: u64,
        expected_player_digest: &str,
        expected_checkpoint_digest: &str,
        canonical_day: u16,
        action: CareersAction,
        cancel_before_persist: bool,
        build_checkpoint: impl FnOnce(
            &CareersAuthorityIndex,
            &OrchestrationCheckpointRecord,
        ) -> Result<OrchestrationCheckpointRecord, String>,
    ) -> Result<CareersPersistenceResult, PersistenceError> {
        const OPERATION: &str = UPDATE_MOCK_DRAFT_OPERATION;
        validate_careers_request(request_id, OPERATION, request_hash)?;
        if action.action_id() != request_id {
            return Err(PersistenceError::InvalidCareersState(
                "Careers action ID must equal the durable request ID".to_owned(),
            ));
        }
        let shard_action = classify_careers_action_for_persistence(&action)?;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        if let Some(replay) = load_careers_idempotent_player_mutation(
            &transaction,
            request_id,
            OPERATION,
            request_hash,
        )? {
            return Ok(replay);
        }
        let previous = load_orchestration_record(&transaction)?
            .ok_or(PersistenceError::OrchestrationNotFound)?;
        validate_orchestration_payload_projection(&previous)?;
        if previous.checkpoint_digest != expected_checkpoint_digest {
            return Err(PersistenceError::OrchestrationRevisionConflict);
        }
        let index_row =
            load_careers_index_row(&transaction)?.ok_or(PersistenceError::CareersNotFound)?;
        let index = decode_careers_index(index_row)?;
        validate_bucket_index_roots(&transaction, &index)?;
        if index.revision != expected_revision
            || index.authoritative_digest != expected_state_digest
        {
            return Err(PersistenceError::CareersRevisionConflict);
        }
        if canonical_day < index.day {
            return Err(PersistenceError::InvalidCareersState(
                "Careers canonical day cannot move backward".to_owned(),
            ));
        }
        let player_id = match &shard_action {
            CareersShardAction::UpdateMockDraft { player_id, .. } => player_id.clone(),
            CareersShardAction::ApplyRetention { .. } => {
                return Err(PersistenceError::CareersAtomicAuthorityUnavailable(
                    "retention requires atomic attention, credibility, role-promise, and optional Economy authority"
                        .to_owned(),
                ));
            }
        };
        let stored_player_row = load_careers_player_row(&transaction, &player_id)?
            .ok_or(PersistenceError::CareersNotFound)?;
        let stored_player = decode_careers_player(stored_player_row)?;
        validate_player_bucket(&transaction, bucket_for_id(&player_id), &index)?;
        if stored_player.revision != expected_player_revision
            || stored_player.canonical_digest != expected_player_digest
        {
            return Err(PersistenceError::CareersRevisionConflict);
        }
        let shard = build_careers_player_shard(&transaction, &index, stored_player.player.clone())?;
        let plan = shard
            .plan_transition(&CareersShardPlanRequest {
                schema_version: CAREERS_SCHEMA_VERSION,
                expected_authority_revision: expected_revision,
                expected_player_revision,
                expected_player_digest: expected_player_digest.to_owned(),
                action: shard_action,
            })
            .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))?;
        if cancel_before_persist {
            return Err(PersistenceError::CareersCancelled);
        }
        update_careers_player(
            &transaction,
            &plan.player,
            plan.player_revision,
            stored_player.revision,
            &stored_player.row_digest,
        )?;
        let player_bucket = bucket_for_id(&player_id);
        recompute_and_store_bucket(&transaction, "player", player_bucket)?;
        let mut next_index = index.clone();
        next_index.day = canonical_day;
        next_index.revision = plan.authority_revision;
        next_index.player_root_digest = load_top_root(&transaction, "player")?;
        next_index.authoritative_digest = careers_index_digest(&next_index)?;
        update_careers_index(&transaction, &next_index, &index)?;
        let checkpoint = build_checkpoint(&next_index, &previous)
            .map_err(PersistenceError::InvalidOrchestrationBoundary)?;
        validate_next_careers_checkpoint_compact(
            &transaction,
            &checkpoint,
            &previous,
            &next_index,
        )?;
        insert_careers_player_mutation_journal(
            &transaction,
            request_id,
            OPERATION,
            request_hash,
            &index.authoritative_digest,
            &next_index,
            &plan.player,
            plan.player_revision,
            &plan.result,
            &checkpoint,
            &[],
        )?;
        replace_orchestration_checkpoint(&transaction, &previous, &checkpoint)?;
        transaction.commit()?;
        let player_digest = player_career_digest(&plan.player)
            .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))?;
        Ok(CareersPersistenceResult {
            index: next_index,
            player: Some(plan.player),
            player_revision: Some(plan.player_revision),
            player_digest: Some(player_digest),
            result: Some(plan.result),
            checkpoint,
            idempotent_replay: false,
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub fn mutate_careers_lifecycle_with_orchestration(
        &mut self,
        request_id: &str,
        request_hash: &str,
        expected_revision: u64,
        expected_state_digest: &str,
        expected_player_revision: u64,
        expected_player_digest: &str,
        expected_checkpoint_digest: &str,
        canonical_day: u16,
        action: CareersAction,
        cancel_before_persist: bool,
        build_checkpoint: impl FnOnce(
            &CareersAuthorityIndex,
            &OrchestrationCheckpointRecord,
        ) -> Result<OrchestrationCheckpointRecord, String>,
    ) -> Result<CareersPersistenceResult, PersistenceError> {
        let (operation, player_id) = careers_lifecycle_operation(&action)?;
        validate_careers_request(request_id, operation, request_hash)?;
        if action.action_id() != request_id {
            return Err(PersistenceError::InvalidCareersState(
                "Careers action ID must equal the durable request ID".to_owned(),
            ));
        }
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        if let Some(replay) = load_careers_idempotent_player_mutation(
            &transaction,
            request_id,
            operation,
            request_hash,
        )? {
            return Ok(replay);
        }
        let previous = load_orchestration_record(&transaction)?
            .ok_or(PersistenceError::OrchestrationNotFound)?;
        validate_orchestration_payload_projection(&previous)?;
        if previous.checkpoint_digest != expected_checkpoint_digest {
            return Err(PersistenceError::OrchestrationRevisionConflict);
        }
        let index_row =
            load_careers_index_row(&transaction)?.ok_or(PersistenceError::CareersNotFound)?;
        let index = decode_careers_index(index_row)?;
        validate_bucket_index_roots(&transaction, &index)?;
        if index.revision != expected_revision
            || index.authoritative_digest != expected_state_digest
        {
            return Err(PersistenceError::CareersRevisionConflict);
        }
        let stored_player_row = load_careers_player_row(&transaction, &player_id)?
            .ok_or(PersistenceError::CareersNotFound)?;
        let stored_player = decode_careers_player(stored_player_row)?;
        validate_player_bucket(&transaction, bucket_for_id(&player_id), &index)?;
        if stored_player.revision != expected_player_revision
            || stored_player.canonical_digest != expected_player_digest
        {
            return Err(PersistenceError::CareersRevisionConflict);
        }

        let mut authority =
            build_careers_lifecycle_state(&transaction, &index, stored_player.player.clone())?;
        if canonical_day < index.day {
            return Err(PersistenceError::InvalidCareersState(
                "Careers canonical day cannot move backward".to_owned(),
            ));
        }
        authority.day = canonical_day;
        authority
            .validate()
            .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))?;
        let previous_history_lengths = authority
            .program_history
            .iter()
            .map(|(program_id, history)| (program_id.clone(), history.len()))
            .collect::<BTreeMap<_, _>>();
        let result = authority
            .apply_action(action)
            .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))?;
        let next_player = authority
            .players
            .remove(&player_id)
            .ok_or(PersistenceError::CareersNotFound)?;
        if cancel_before_persist {
            return Err(PersistenceError::CareersCancelled);
        }
        let player_revision = stored_player
            .revision
            .checked_add(1)
            .ok_or(PersistenceError::CareersRevisionConflict)?;
        update_careers_player(
            &transaction,
            &next_player,
            player_revision,
            stored_player.revision,
            &stored_player.row_digest,
        )?;
        persist_careers_program_history_appends(
            &transaction,
            &authority.program_history,
            &previous_history_lengths,
        )?;
        recompute_and_store_bucket(&transaction, "player", bucket_for_id(&player_id))?;
        let changed_program_buckets = authority
            .program_history
            .iter()
            .filter(|(program_id, history)| {
                previous_history_lengths
                    .get(*program_id)
                    .is_some_and(|length| history.len() > *length)
            })
            .map(|(program_id, _)| bucket_for_id(program_id))
            .collect::<BTreeSet<_>>();
        for bucket in changed_program_buckets {
            recompute_and_store_bucket(&transaction, "program", bucket)?;
        }

        let mut next_index = index.clone();
        next_index.day = authority.day;
        next_index.revision = index
            .revision
            .checked_add(1)
            .ok_or(PersistenceError::CareersRevisionConflict)?;
        next_index.player_root_digest = load_top_root(&transaction, "player")?;
        next_index.program_root_digest = load_top_root(&transaction, "program")?;
        next_index.authoritative_digest = careers_index_digest(&next_index)?;
        update_careers_index(&transaction, &next_index, &index)?;
        let checkpoint = build_checkpoint(&next_index, &previous)
            .map_err(PersistenceError::InvalidOrchestrationBoundary)?;
        validate_next_careers_checkpoint_compact(
            &transaction,
            &checkpoint,
            &previous,
            &next_index,
        )?;
        insert_careers_player_mutation_journal(
            &transaction,
            request_id,
            operation,
            request_hash,
            &index.authoritative_digest,
            &next_index,
            &next_player,
            player_revision,
            &result,
            &checkpoint,
            &[],
        )?;
        replace_orchestration_checkpoint(&transaction, &previous, &checkpoint)?;
        transaction.commit()?;
        let player_digest = player_career_digest(&next_player)
            .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))?;
        Ok(CareersPersistenceResult {
            index: next_index,
            player: Some(next_player),
            player_revision: Some(player_revision),
            player_digest: Some(player_digest),
            result: Some(result),
            checkpoint,
            idempotent_replay: false,
        })
    }
}

pub fn classify_careers_action_for_persistence(
    action: &CareersAction,
) -> Result<CareersShardAction, PersistenceError> {
    match action {
        CareersAction::UpdateMockDraft {
            player_id,
            evaluation_id,
            inputs,
            ..
        } => Ok(CareersShardAction::UpdateMockDraft {
            player_id: player_id.clone(),
            evaluation_id: evaluation_id.clone(),
            inputs: inputs.clone(),
        }),
        CareersAction::AddPlayer { .. } => Err(PersistenceError::CareersAtomicAuthorityUnavailable(
            "production Careers cannot inject ad hoc player identities".to_owned(),
        )),
        CareersAction::AdvanceToDay { .. } => {
            Err(PersistenceError::CareersAtomicAuthorityUnavailable(
                "Careers calendar advancement must commit with canonical world and season clocks"
                    .to_owned(),
            ))
        }
        CareersAction::ApplyRetention { .. } => {
            Err(PersistenceError::CareersAtomicAuthorityUnavailable(
                "retention must commit with attention, credibility, role-promise, and optional Economy authority"
                    .to_owned(),
            ))
        }
        CareersAction::ResolvePortalChoice { .. }
        | CareersAction::EnterPortal { .. }
        | CareersAction::MakeContactable { .. }
        | CareersAction::RegisterPortalContact { .. } => {
            Err(PersistenceError::CareersAtomicAuthorityUnavailable(
                "portal availability and entry status must commit with authoritative Basketball roster status"
                    .to_owned(),
            ))
        }
        CareersAction::SubmitPortalOffer { .. } => {
            Err(PersistenceError::CareersAtomicAuthorityUnavailable(
                "portal offers require an exact current Economy quote authorization envelope"
                    .to_owned(),
            ))
        }
        CareersAction::CommitToPortalOffer { .. } => {
            Err(PersistenceError::CareersAtomicAuthorityUnavailable(
                "portal commitment requires atomic Economy authorization reservation".to_owned(),
            ))
        }
        CareersAction::ReturnToOriginalProgram { .. } => {
            Err(PersistenceError::CareersAtomicAuthorityUnavailable(
                "portal return requires atomic roster-place and Economy agreement resolution"
                    .to_owned(),
            ))
        }
        CareersAction::EnrollAtNewProgram { .. } => {
            Err(PersistenceError::CareersAtomicAuthorityUnavailable(
                "portal enrollment requires atomic Basketball roster movement and Economy settlement"
                    .to_owned(),
            ))
        }
        CareersAction::DeclareForDraft { .. }
        | CareersAction::WithdrawFromDraft { .. }
        | CareersAction::FinalizeDraftDeclaration { .. } => {
            Err(PersistenceError::CareersAtomicAuthorityUnavailable(
                "draft availability changes must commit with authoritative Basketball roster status"
                    .to_owned(),
            ))
        }
        CareersAction::ResolveDraftOutcome { .. } => {
            Err(PersistenceError::CareersAtomicAuthorityUnavailable(
                "terminal draft outcomes require atomic roster departure and Economy transition"
                    .to_owned(),
            ))
        }
    }
}

fn careers_lifecycle_operation(
    action: &CareersAction,
) -> Result<(&'static str, String), PersistenceError> {
    let (operation, player_id) = match action {
        CareersAction::ApplyRetention { player_id, .. } => (APPLY_RETENTION_OPERATION, player_id),
        CareersAction::ResolvePortalChoice { player_id, .. } => {
            (RESOLVE_PORTAL_CHOICE_OPERATION, player_id)
        }
        CareersAction::EnterPortal { player_id, .. } => (ENTER_PORTAL_OPERATION, player_id),
        CareersAction::ReturnToOriginalProgram { player_id, .. } => {
            (RETURN_TO_ORIGINAL_PROGRAM_OPERATION, player_id)
        }
        CareersAction::DeclareForDraft { player_id, .. } => {
            (DECLARE_FOR_DRAFT_OPERATION, player_id)
        }
        CareersAction::WithdrawFromDraft { player_id, .. } => {
            (WITHDRAW_FROM_DRAFT_OPERATION, player_id)
        }
        CareersAction::FinalizeDraftDeclaration { player_id, .. } => {
            (FINALIZE_DRAFT_DECLARATION_OPERATION, player_id)
        }
        CareersAction::AddPlayer { .. }
        | CareersAction::AdvanceToDay { .. }
        | CareersAction::MakeContactable { .. }
        | CareersAction::RegisterPortalContact { .. }
        | CareersAction::SubmitPortalOffer { .. }
        | CareersAction::CommitToPortalOffer { .. }
        | CareersAction::EnrollAtNewProgram { .. }
        | CareersAction::UpdateMockDraft { .. }
        | CareersAction::ResolveDraftOutcome { .. } => {
            return Err(PersistenceError::CareersAtomicAuthorityUnavailable(
                "Careers lifecycle action is not available through player-side authority"
                    .to_owned(),
            ));
        }
    };
    Ok((operation, player_id.clone()))
}

fn is_careers_player_mutation_operation(operation: &str) -> bool {
    matches!(
        operation,
        UPDATE_MOCK_DRAFT_OPERATION
            | APPLY_RETENTION_OPERATION
            | RESOLVE_PORTAL_CHOICE_OPERATION
            | ENTER_PORTAL_OPERATION
            | RETURN_TO_ORIGINAL_PROGRAM_OPERATION
            | DECLARE_FOR_DRAFT_OPERATION
            | WITHDRAW_FROM_DRAFT_OPERATION
            | FINALIZE_DRAFT_DECLARATION_OPERATION
            | PUBLISH_PORTAL_OFFER_OPERATION
            | ACCEPT_PORTAL_OFFER_OPERATION
    )
}

fn build_careers_lifecycle_state(
    connection: &Connection,
    index: &CareersAuthorityIndex,
    expected_player: PlayerCareer,
) -> Result<CareersState, PersistenceError> {
    load_complete_careers_state(connection, index, Some(&expected_player))
}

fn load_complete_careers_state(
    connection: &Connection,
    index: &CareersAuthorityIndex,
    expected_player: Option<&PlayerCareer>,
) -> Result<CareersState, PersistenceError> {
    let mut player_statement = connection.prepare(
        "SELECT player_id, bucket, player_revision, authoritative_digest,
                payload_hash, payload_json
         FROM careers_player_state ORDER BY player_id",
    )?;
    let player_rows = player_statement
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, i64>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, String>(5)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    if player_rows.len()
        != usize::try_from(index.player_count)
            .map_err(|_| PersistenceError::CareersDigestMismatch)?
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    let mut players = BTreeMap::new();
    let mut player_buckets = vec![Vec::new(); usize::from(CAREERS_BUCKET_COUNT)];
    for row in player_rows {
        let player_id = row.0.clone();
        let bucket = row.1;
        let revision = u64::try_from(row.2).map_err(|_| PersistenceError::CareersDigestMismatch)?;
        let row_digest = row.3.clone();
        let decoded = decode_careers_player(row)?;
        let expected_bucket = bucket_for_id(&player_id);
        if bucket != i64::from(expected_bucket)
            || decoded.revision != revision
            || decoded.row_digest != row_digest
        {
            return Err(PersistenceError::CareersDigestMismatch);
        }
        player_buckets[usize::from(expected_bucket)].push((
            player_id.clone(),
            shard_leaf_digest("player", &player_id, revision, &row_digest),
        ));
        if players.insert(player_id, decoded.player).is_some() {
            return Err(PersistenceError::CareersDigestMismatch);
        }
    }
    if let Some(expected_player) = expected_player
        && players.get(&expected_player.player_id) != Some(expected_player)
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }

    let mut program_statement = connection.prepare(
        "SELECT program_id, bucket, program_revision, event_count, last_event_day,
                history_digest, authoritative_digest, payload_hash, payload_json
         FROM careers_program_state ORDER BY program_id",
    )?;
    let program_rows = program_statement
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, i64>(2)?,
                row.get::<_, i64>(3)?,
                row.get::<_, Option<i64>>(4)?,
                row.get::<_, String>(5)?,
                row.get::<_, String>(6)?,
                row.get::<_, String>(7)?,
                row.get::<_, String>(8)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    if program_rows.len()
        != usize::try_from(index.program_count)
            .map_err(|_| PersistenceError::CareersDigestMismatch)?
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    let program_ids = program_rows
        .iter()
        .map(|row| row.0.clone())
        .collect::<BTreeSet<_>>();
    let player_ids = players.keys().cloned().collect::<BTreeSet<_>>();
    let mut program_history = BTreeMap::new();
    let mut program_buckets = vec![Vec::new(); usize::from(CAREERS_BUCKET_COUNT)];
    for row in program_rows {
        let (
            program_id,
            bucket,
            revision,
            event_count,
            last_event_day,
            history_digest,
            row_digest,
            payload_hash,
            payload_json,
        ) = row;
        let revision =
            u64::try_from(revision).map_err(|_| PersistenceError::CareersDigestMismatch)?;
        let summary: CareersProgramSummary = serde_json::from_str(&payload_json)?;
        let expected_bucket = bucket_for_id(&program_id);
        if bucket != i64::from(expected_bucket)
            || summary.program_id != program_id
            || summary.program_revision != revision
            || i64::from(summary.event_count) != event_count
            || summary.last_event_day.map(i64::from) != last_event_day
            || summary.history_digest != history_digest
            || payload_hash != careers_payload_hash(&payload_json)
            || row_digest != careers_program_digest(&program_id, revision, &payload_json)
        {
            return Err(PersistenceError::CareersDigestMismatch);
        }
        let history =
            load_and_validate_program_history(connection, &program_id, &player_ids, &program_ids)?;
        if history.len()
            != usize::try_from(summary.event_count)
                .map_err(|_| PersistenceError::CareersDigestMismatch)?
            || history.last().map(|event| event.day) != summary.last_event_day
            || careers_history_digest(&history)? != summary.history_digest
        {
            return Err(PersistenceError::CareersDigestMismatch);
        }
        program_buckets[usize::from(expected_bucket)].push((
            program_id.clone(),
            shard_leaf_digest("program", &program_id, revision, &row_digest),
        ));
        program_history.insert(program_id, history);
    }
    validate_actual_buckets(
        connection,
        "player",
        &player_buckets,
        &index.player_root_digest,
    )?;
    validate_actual_buckets(
        connection,
        "program",
        &program_buckets,
        &index.program_root_digest,
    )?;
    if identity_registry_digest_from_parts(
        &index.production_context,
        players.keys(),
        program_history.keys(),
    )? != index.identity_registry_digest
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }

    let authority = CareersState {
        schema_version: index.schema_version,
        simulation_version: index.simulation_version.clone(),
        seed: index.seed,
        day: index.day,
        calendar: index.calendar.clone(),
        production_context: Some(index.production_context.clone()),
        players,
        program_history,
        action_receipts: BTreeMap::new(),
        completed_season_archives: load_careers_completed_season_archives_for_index(
            connection, index,
        )?,
    };
    authority
        .validate()
        .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))?;
    Ok(authority)
}

pub(super) fn prepare_careers_clock_advance(
    transaction: &Transaction<'_>,
    current_season: &SeasonSnapshot,
    next_world: &WorldSnapshot,
    next_season: &SeasonSnapshot,
    request_id: &str,
) -> Result<Option<PreparedCareersClockAdvance>, PersistenceError> {
    let Some(row) = load_careers_index_row(transaction)? else {
        return Ok(None);
    };
    let previous = decode_careers_index(row)?;
    validate_bucket_index_roots(transaction, &previous)?;
    if previous.day != current_season.current_day {
        return Err(PersistenceError::InvalidCareersState(
            "Careers persisted day does not match the current canonical season day".to_owned(),
        ));
    }
    if next_season.current_day < previous.day
        || next_world.calendar.day_of_season != next_season.current_day
    {
        return Err(PersistenceError::InvalidCareersState(
            "calendar advancement would move Careers backward or off the canonical clock"
                .to_owned(),
        ));
    }
    let request_hash = blake3::hash(&serde_json::to_vec(&(
        "cbb-dynasty/careers-calendar-request/v1",
        request_id,
        previous.revision,
        &previous.authoritative_digest,
        current_season.revision,
        next_season.revision,
        next_season.current_day,
    ))?)
    .to_hex()
    .to_string();
    validate_careers_request(request_id, CALENDAR_ADVANCE_OPERATION, &request_hash)?;
    let mut next = previous.clone();
    next.day = next_season.current_day;
    next.revision = previous.revision.checked_add(1).ok_or_else(|| {
        PersistenceError::InvalidCareersState("Careers revision overflow".to_owned())
    })?;
    next.authoritative_digest = careers_index_digest(&next)?;
    validate_careers_index(&next)?;
    Ok(Some(PreparedCareersClockAdvance {
        previous,
        next,
        request_hash,
    }))
}

pub(super) fn validate_careers_clock_checkpoint(
    transaction: &Transaction<'_>,
    prepared: &PreparedCareersClockAdvance,
    checkpoint: &OrchestrationCheckpointRecord,
    previous_checkpoint: &OrchestrationCheckpointRecord,
    next_world: &WorldSnapshot,
    next_season: &SeasonSnapshot,
) -> Result<(), PersistenceError> {
    validate_careers_index(&prepared.next)?;
    validate_bucket_index_roots(transaction, &prepared.previous)?;
    validate_orchestration_payload_projection(checkpoint)?;
    if prepared.next.day != next_season.current_day
        || prepared.next.player_root_digest != prepared.previous.player_root_digest
        || prepared.next.program_root_digest != prepared.previous.program_root_digest
        || checkpoint.sequence != previous_checkpoint.sequence.saturating_add(1)
        || checkpoint.previous_checkpoint_digest.as_deref()
            != Some(previous_checkpoint.checkpoint_digest.as_str())
        || checkpoint.world_revision != next_world.revision
        || checkpoint.season_revision != next_season.revision
        || checkpoint.world_digest != authoritative_world_digest(next_world)?
        || checkpoint.season_digest != season_snapshot_digest(next_season, next_world)?
    {
        return Err(PersistenceError::InvalidOrchestrationBoundary(
            "Careers calendar checkpoint does not match the next canonical clock".to_owned(),
        ));
    }
    Ok(())
}

pub(super) fn persist_careers_clock_advance(
    transaction: &Transaction<'_>,
    prepared: PreparedCareersClockAdvance,
    request_id: &str,
    checkpoint: &OrchestrationCheckpointRecord,
) -> Result<(), PersistenceError> {
    update_careers_index(transaction, &prepared.next, &prepared.previous)?;
    insert_careers_clock_journal(
        transaction,
        request_id,
        &prepared.request_hash,
        &prepared.previous.authoritative_digest,
        &prepared.next,
        checkpoint,
    )
}

fn persist_careers_program_history_appends(
    connection: &Connection,
    program_history: &BTreeMap<String, Vec<CareerHistoryRecord>>,
    previous_lengths: &BTreeMap<String, usize>,
) -> Result<(), PersistenceError> {
    for (program_id, history) in program_history {
        let previous_length = previous_lengths
            .get(program_id)
            .copied()
            .ok_or(PersistenceError::CareersDigestMismatch)?;
        if history.len() == previous_length {
            continue;
        }
        if history.len() < previous_length {
            return Err(PersistenceError::CareersDigestMismatch);
        }
        let stored = connection
            .query_row(
                "SELECT program_revision, event_count, authoritative_digest
                 FROM careers_program_state WHERE program_id = ?1",
                [program_id],
                |row| {
                    Ok((
                        row.get::<_, i64>(0)?,
                        row.get::<_, i64>(1)?,
                        row.get::<_, String>(2)?,
                    ))
                },
            )
            .optional()?
            .ok_or(PersistenceError::CareersNotFound)?;
        let previous_revision =
            u64::try_from(stored.0).map_err(|_| PersistenceError::CareersDigestMismatch)?;
        if usize::try_from(stored.1).ok() != Some(previous_length) {
            return Err(PersistenceError::CareersDigestMismatch);
        }
        for event in &history[previous_length..] {
            let payload = serde_json::to_string(event)?;
            let inserted = connection.execute(
                "INSERT INTO careers_program_history (
                    program_id, sequence, player_id, counterparty_program_id,
                    event_digest, payload_hash, payload_json
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    program_id,
                    i64::from(event.sequence),
                    event.player_id,
                    event.counterparty_program_id,
                    careers_event_digest(program_id, event.sequence, &payload),
                    careers_payload_hash(&payload),
                    payload,
                ],
            )?;
            if inserted != 1 {
                return Err(PersistenceError::CareersRevisionConflict);
            }
        }
        let next_revision = previous_revision
            .checked_add(1)
            .ok_or(PersistenceError::CareersRevisionConflict)?;
        let event_count = u32::try_from(history.len()).map_err(|_| {
            PersistenceError::InvalidCareersState("Careers program history exceeds u32".to_owned())
        })?;
        let history_digest = careers_history_digest(history)?;
        let summary = CareersProgramSummary {
            program_id: program_id.clone(),
            program_revision: next_revision,
            event_count,
            last_event_day: history.last().map(|event| event.day),
            history_digest: history_digest.clone(),
        };
        let payload = serde_json::to_string(&summary)?;
        let row_digest = careers_program_digest(program_id, next_revision, &payload);
        let updated = connection.execute(
            "UPDATE careers_program_state
             SET program_revision = ?1, event_count = ?2, last_event_day = ?3,
                 history_digest = ?4, authoritative_digest = ?5,
                 payload_hash = ?6, payload_json = ?7, updated_at = CURRENT_TIMESTAMP
             WHERE program_id = ?8 AND program_revision = ?9 AND authoritative_digest = ?10",
            params![
                sqlite_careers_revision(next_revision)?,
                i64::from(event_count),
                summary.last_event_day.map(i64::from),
                history_digest,
                row_digest,
                careers_payload_hash(&payload),
                payload,
                program_id,
                sqlite_careers_revision(previous_revision)?,
                stored.2,
            ],
        )?;
        if updated != 1 {
            return Err(PersistenceError::CareersRevisionConflict);
        }
    }
    Ok(())
}

fn load_careers_player_shard(
    connection: &Connection,
    index: &CareersAuthorityIndex,
    player_id: &str,
) -> Result<CareersPlayerShard, PersistenceError> {
    let stored = decode_careers_player(
        load_careers_player_row(connection, player_id)?.ok_or(PersistenceError::CareersNotFound)?,
    )?;
    validate_player_bucket(connection, bucket_for_id(player_id), index)?;
    build_careers_player_shard(connection, index, stored.player)
}

fn build_careers_player_shard(
    connection: &Connection,
    index: &CareersAuthorityIndex,
    player: PlayerCareer,
) -> Result<CareersPlayerShard, PersistenceError> {
    let mut statement =
        connection.prepare("SELECT program_id FROM careers_program_state ORDER BY program_id")?;
    let program_ids = statement
        .query_map([], |row| row.get::<_, String>(0))?
        .collect::<Result<BTreeSet<_>, _>>()?;
    if program_ids.len()
        != usize::try_from(index.program_count)
            .map_err(|_| PersistenceError::CareersDigestMismatch)?
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    let stored = decode_careers_player(
        load_careers_player_row(connection, &player.player_id)?
            .ok_or(PersistenceError::CareersNotFound)?,
    )?;
    if stored.player != player {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    let shard = CareersPlayerShard {
        context: CareersShardContext {
            schema_version: index.schema_version,
            simulation_version: index.simulation_version.clone(),
            seed: index.seed,
            day: index.day,
            calendar: index.calendar.clone(),
            production_context: index.production_context.clone(),
            authority_revision: index.revision,
            program_ids,
        },
        player_revision: stored.revision,
        player_digest: stored.canonical_digest,
        player,
        program_cursors: BTreeMap::new(),
    };
    shard
        .validate()
        .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))?;
    Ok(shard)
}

fn update_careers_player(
    connection: &Connection,
    player: &PlayerCareer,
    revision: u64,
    expected_revision: u64,
    expected_row_digest: &str,
) -> Result<(), PersistenceError> {
    let payload = serde_json::to_string(player)?;
    let row_digest = careers_player_digest(&player.player_id, revision, &payload);
    let updated = connection.execute(
        "UPDATE careers_player_state
         SET player_revision = ?1, authoritative_digest = ?2,
             payload_hash = ?3, payload_json = ?4, updated_at = CURRENT_TIMESTAMP
         WHERE player_id = ?5 AND player_revision = ?6 AND authoritative_digest = ?7",
        params![
            sqlite_careers_revision(revision)?,
            row_digest,
            careers_payload_hash(&payload),
            payload,
            player.player_id,
            sqlite_careers_revision(expected_revision)?,
            expected_row_digest,
        ],
    )?;
    if updated != 1 {
        return Err(PersistenceError::CareersRevisionConflict);
    }
    Ok(())
}

fn recompute_and_store_bucket(
    connection: &Connection,
    kind: &str,
    bucket: u16,
) -> Result<(), PersistenceError> {
    let (id_column, revision_column, table) = match kind {
        "player" => ("player_id", "player_revision", "careers_player_state"),
        "program" => ("program_id", "program_revision", "careers_program_state"),
        _ => {
            return Err(PersistenceError::InvalidCareersState(
                "unsupported Careers shard bucket kind".to_owned(),
            ));
        }
    };
    let sql = format!(
        "SELECT {id_column}, {revision_column}, authoritative_digest
         FROM {table} WHERE bucket = ?1 ORDER BY {id_column}"
    );
    let mut statement = connection.prepare(&sql)?;
    let leaves = statement
        .query_map([i64::from(bucket)], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, String>(2)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?
        .into_iter()
        .map(|(id, revision, digest)| {
            let revision =
                u64::try_from(revision).map_err(|_| PersistenceError::CareersDigestMismatch)?;
            let leaf = shard_leaf_digest(kind, &id, revision, &digest);
            Ok((id, leaf))
        })
        .collect::<Result<Vec<_>, PersistenceError>>()?;
    let updated = connection.execute(
        "UPDATE careers_merkle_bucket
         SET leaf_count = ?1, root_digest = ?2
         WHERE shard_kind = ?3 AND bucket = ?4",
        params![
            i64::try_from(leaves.len()).map_err(|_| PersistenceError::CareersDigestMismatch)?,
            bucket_root(kind, bucket, &leaves),
            kind,
            i64::from(bucket),
        ],
    )?;
    if updated != 1 {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    Ok(())
}

fn load_top_root(connection: &Connection, kind: &str) -> Result<String, PersistenceError> {
    let mut statement = connection.prepare(
        "SELECT bucket, leaf_count, root_digest
         FROM careers_merkle_bucket WHERE shard_kind = ?1 ORDER BY bucket",
    )?;
    let rows = statement
        .query_map([kind], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, String>(2)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?
        .into_iter()
        .map(|(bucket, leaf_count, digest)| {
            Ok((
                u16::try_from(bucket).map_err(|_| PersistenceError::CareersDigestMismatch)?,
                u32::try_from(leaf_count).map_err(|_| PersistenceError::CareersDigestMismatch)?,
                digest,
            ))
        })
        .collect::<Result<Vec<_>, PersistenceError>>()?;
    if rows.len() != usize::from(CAREERS_BUCKET_COUNT) {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    Ok(top_root_from_rows(kind, &rows))
}

fn update_careers_index(
    connection: &Connection,
    next: &CareersAuthorityIndex,
    previous: &CareersAuthorityIndex,
) -> Result<(), PersistenceError> {
    let payload = serde_json::to_string(next)?;
    let updated = connection.execute(
        "UPDATE careers_state
         SET careers_schema_version = ?1, revision = ?2, authoritative_digest = ?3,
             payload_hash = ?4, payload_json = ?5,
             player_root_digest = ?6, program_root_digest = ?7,
             updated_at = CURRENT_TIMESTAMP
         WHERE singleton = 1 AND revision = ?8 AND authoritative_digest = ?9",
        params![
            next.schema_version,
            sqlite_careers_revision(next.revision)?,
            next.authoritative_digest,
            careers_payload_hash(&payload),
            payload,
            next.player_root_digest,
            next.program_root_digest,
            sqlite_careers_revision(previous.revision)?,
            previous.authoritative_digest,
        ],
    )?;
    if updated != 1 {
        return Err(PersistenceError::CareersRevisionConflict);
    }
    Ok(())
}

fn validate_next_careers_checkpoint_compact(
    connection: &Connection,
    checkpoint: &OrchestrationCheckpointRecord,
    previous: &OrchestrationCheckpointRecord,
    index: &CareersAuthorityIndex,
) -> Result<(), PersistenceError> {
    validate_careers_index(index)?;
    validate_orchestration_payload_projection(checkpoint)?;
    if checkpoint.boundary_schema_version == 0
        || checkpoint.engine_version.is_empty()
        || checkpoint.engine_version.len() > 64
        || checkpoint.request_id.is_empty()
        || checkpoint.request_id.len() > 128
        || !checkpoint.request_id.bytes().all(|byte| {
            byte.is_ascii_lowercase()
                || byte.is_ascii_digit()
                || matches!(byte, b'.' | b'_' | b':' | b'-')
        })
        || checkpoint.payload_json.is_empty()
        || checkpoint.payload_json.len() > 4 * 1024 * 1024
        || !valid_digest(&checkpoint.world_digest)
        || !valid_digest(&checkpoint.season_digest)
        || !valid_digest(&checkpoint.checkpoint_digest)
        || checkpoint
            .previous_checkpoint_digest
            .as_deref()
            .is_some_and(|digest| !valid_digest(digest))
    {
        return Err(PersistenceError::InvalidOrchestrationBoundary(
            "Careers orchestration checkpoint metadata is malformed".to_owned(),
        ));
    }
    if checkpoint.sequence != previous.sequence.saturating_add(1)
        || checkpoint.previous_checkpoint_digest.as_deref()
            != Some(previous.checkpoint_digest.as_str())
        || checkpoint.world_revision != previous.world_revision
        || checkpoint.season_revision != previous.season_revision
        || checkpoint.world_digest != previous.world_digest
        || checkpoint.season_digest != previous.season_digest
    {
        return Err(PersistenceError::InvalidOrchestrationBoundary(
            "Careers checkpoint must preserve the current world/season source and advance one sequence"
                .to_owned(),
        ));
    }
    let world_source = connection
        .query_row(
            "SELECT revision, authoritative_digest
             FROM world_state WHERE singleton = 1",
            [],
            |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
        )
        .optional()?
        .ok_or(PersistenceError::WorldNotFound)?;
    let season_source = connection
        .query_row(
            "SELECT revision, authoritative_digest
             FROM season_state WHERE singleton = 1",
            [],
            |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
        )
        .optional()?
        .ok_or(PersistenceError::SeasonNotFound)?;
    if world_source.0 < 0
        || season_source.0 < 0
        || u64::try_from(world_source.0).ok() != Some(previous.world_revision)
        || u64::try_from(season_source.0).ok() != Some(previous.season_revision)
        || world_source.1 != previous.world_digest
        || season_source.1 != previous.season_digest
    {
        return Err(PersistenceError::InvalidOrchestrationBoundary(
            "current compact world/season source references do not match orchestration".to_owned(),
        ));
    }
    Ok(())
}

fn build_careers_index(
    authority: &CareersState,
    world: &WorldSnapshot,
    basketball: &BasketballSnapshot,
    season: &SeasonSnapshot,
) -> Result<CareersAuthorityIndex, PersistenceError> {
    authority
        .validate()
        .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))?;
    if !authority.action_receipts.is_empty() {
        return Err(PersistenceError::InvalidCareersState(
            "production initialization cannot persist crate-local action receipts".to_owned(),
        ));
    }
    let context = authority.production_context.clone().ok_or_else(|| {
        PersistenceError::InvalidCareersState(
            "production initialization requires a source context".to_owned(),
        )
    })?;
    let world_digest = authoritative_world_digest(world)?;
    let basketball_digest = basketball_snapshot_digest(basketball, world)?;
    if context.source_save_id != world.save_id.as_str()
        || context.season_id != world.calendar.season_id.as_str()
        || context.season_id != season.season_id.as_str()
        || context.season_year != world.calendar.season_year
        || context.source_world_revision != world.revision
        || context.source_basketball_revision != basketball.revision
    {
        return Err(PersistenceError::InvalidCareersState(
            "Careers immutable initialization witnesses do not match the generated save".to_owned(),
        ));
    }
    let player_count = u32::try_from(authority.players.len()).map_err(|_| {
        PersistenceError::InvalidCareersState("Careers player count exceeds u32".to_owned())
    })?;
    let program_count = u32::try_from(authority.program_history.len()).map_err(|_| {
        PersistenceError::InvalidCareersState("Careers program count exceeds u32".to_owned())
    })?;
    let completed_archive_count = u16::try_from(authority.completed_season_archives.len())
        .map_err(|_| {
            PersistenceError::InvalidCareersState(
                "Careers completed-season archive count exceeds u16".to_owned(),
            )
        })?;
    let completed_archive_root_digest =
        careers_completed_season_archive_root(&authority.completed_season_archives)?;
    let identity_registry_digest = identity_registry_digest(authority)?;
    let initial_authority_digest = authority
        .authoritative_digest()
        .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))?;
    Ok(CareersAuthorityIndex {
        schema_version: authority.schema_version,
        simulation_version: authority.simulation_version.clone(),
        revision: 0,
        authoritative_digest: String::new(),
        seed: authority.seed,
        day: authority.day,
        calendar: authority.calendar.clone(),
        production_context: context,
        initial_authority_digest,
        identity_registry_digest,
        player_root_digest: String::new(),
        program_root_digest: String::new(),
        player_count,
        program_count,
        completed_archive_count,
        completed_archive_root_digest,
        initial_world_digest: world_digest,
        initial_basketball_digest: basketball_digest,
    })
}

pub(super) fn prepare_careers_season_rollover(
    connection: &Connection,
    current_world: &WorldSnapshot,
    current_season: &SeasonSnapshot,
    current_basketball: &BasketballSnapshot,
    next_world: &WorldSnapshot,
    next_season: &SeasonSnapshot,
    next_basketball: &BasketballSnapshot,
) -> Result<Option<CareersSeasonRolloverCarry>, PersistenceError> {
    let Some(index) = load_careers_index_for_backup(connection)? else {
        if load_careers_completed_season_archive_records(connection)?.is_empty() {
            return Ok(None);
        }
        return Err(PersistenceError::CareersDigestMismatch);
    };
    if current_season.season_id != current_world.calendar.season_id
        || current_season.season_year != current_world.calendar.season_year
        || next_season.season_id != next_world.calendar.season_id
        || next_season.season_year != next_world.calendar.season_year
    {
        return Err(PersistenceError::InvalidSeasonRollover);
    }
    let current = load_complete_careers_state(connection, &index, None)?;
    let stored_state_digest = current
        .authoritative_digest()
        .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))?;
    // Calendar writes advance the world while keeping the Careers source
    // immutable. Authenticate both ends before archiving the original state.
    validate_careers_journal(connection, Some(&index))?;
    let checkpoint_at = |revision: u64| -> Result<_, PersistenceError> {
        let sequence: u64 = connection.query_row(
            "SELECT orchestration_sequence FROM careers_journal WHERE revision = ?1",
            [sqlite_careers_revision(revision)?],
            |row| row.get(0),
        )?;
        load_orchestration_journal_record(connection, sequence)
    };
    let initial = checkpoint_at(0)?;
    let latest = checkpoint_at(index.revision)?;
    if initial.world_digest != index.initial_world_digest
        || latest.world_revision != current_world.revision
        || latest.world_digest != authoritative_world_digest(current_world)?
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    let state = rollover_production_careers_at_checkpoint(
        &current,
        current_world,
        current_basketball,
        next_world,
        next_basketball,
        initial.world_revision,
    )
    .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))?;
    let mut next_index = build_careers_index(&state, next_world, next_basketball, next_season)?;
    let buckets = derive_careers_initial_shard_buckets(&state)?;
    next_index.player_root_digest = top_root("player", &buckets.players);
    next_index.program_root_digest = top_root("program", &buckets.programs);
    next_index.authoritative_digest = careers_index_digest(&next_index)?;
    Ok(Some(CareersSeasonRolloverCarry {
        preview: CareersSeasonRolloverPreview {
            state,
            index: next_index,
        },
        stored_index: index,
        stored_state_digest,
    }))
}

pub(super) fn replace_careers_for_season_rollover(
    connection: &Connection,
    next_world: &WorldSnapshot,
    next_season: &SeasonSnapshot,
    next_basketball: &BasketballSnapshot,
    checkpoint: &OrchestrationCheckpointRecord,
    carry: CareersSeasonRolloverCarry,
) -> Result<CareersAuthorityIndex, PersistenceError> {
    let stored_archives = load_careers_completed_season_archive_records(connection)?
        .into_iter()
        .map(|record| record.archive)
        .collect::<Vec<_>>();
    if carry.preview.state.completed_season_archives.len() != stored_archives.len() + 1
        || carry.preview.state.completed_season_archives[..stored_archives.len()] != stored_archives
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    connection.execute_batch(
        "DELETE FROM careers_journal;
         DELETE FROM careers_program_history;
         DELETE FROM careers_program_state;
         DELETE FROM careers_player_state;
         DELETE FROM careers_merkle_bucket;",
    )?;
    let deleted = connection.execute(
        "DELETE FROM careers_state
         WHERE singleton = 1 AND revision = ?1 AND authoritative_digest = ?2",
        params![
            sqlite_careers_revision(carry.stored_index.revision)?,
            carry.stored_index.authoritative_digest,
        ],
    )?;
    if deleted != 1 {
        return Err(PersistenceError::CareersRevisionConflict);
    }

    let mut index = build_careers_index(
        &carry.preview.state,
        next_world,
        next_basketball,
        next_season,
    )?;
    let buckets = insert_careers_shards(connection, &carry.preview.state)?;
    index.player_root_digest = top_root("player", &buckets.players);
    index.program_root_digest = top_root("program", &buckets.programs);
    index.authoritative_digest = careers_index_digest(&index)?;
    if index != carry.preview.index {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    insert_careers_completed_season_archives(
        connection,
        carry
            .preview
            .state
            .completed_season_archives
            .last()
            .map(std::slice::from_ref)
            .ok_or(PersistenceError::CareersDigestMismatch)?,
    )?;
    insert_bucket_roots(connection, "player", &buckets.players)?;
    insert_bucket_roots(connection, "program", &buckets.programs)?;
    insert_careers_index(connection, &index)?;
    let request_hash = careers_season_rollover_request_hash(
        &carry.stored_index,
        &carry.stored_state_digest,
        &carry.preview.state,
        next_world,
        next_season,
        next_basketball,
    )?;
    insert_careers_authority_journal(
        connection,
        &checkpoint.request_id,
        "season-rollover",
        &request_hash,
        Some(&carry.stored_index.authoritative_digest),
        &index,
        checkpoint,
    )?;
    Ok(index)
}

fn derive_careers_initial_shard_buckets(
    authority: &CareersState,
) -> Result<CareersInitialShardBuckets, PersistenceError> {
    let mut players = vec![Vec::new(); usize::from(CAREERS_BUCKET_COUNT)];
    for (player_id, player) in &authority.players {
        let payload = serde_json::to_string(player)?;
        let row_digest = careers_player_digest(player_id, 0, &payload);
        let bucket = bucket_for_id(player_id);
        players[usize::from(bucket)].push((
            player_id.clone(),
            shard_leaf_digest("player", player_id, 0, &row_digest),
        ));
    }
    let mut programs = vec![Vec::new(); usize::from(CAREERS_BUCKET_COUNT)];
    for (program_id, history) in &authority.program_history {
        let summary = CareersProgramSummary {
            program_id: program_id.clone(),
            program_revision: 0,
            event_count: u32::try_from(history.len()).map_err(|_| {
                PersistenceError::InvalidCareersState(
                    "Careers program history exceeds u32".to_owned(),
                )
            })?,
            last_event_day: history.last().map(|event| event.day),
            history_digest: careers_history_digest(history)?,
        };
        let payload = serde_json::to_string(&summary)?;
        let row_digest = careers_program_digest(program_id, 0, &payload);
        let bucket = bucket_for_id(program_id);
        programs[usize::from(bucket)].push((
            program_id.clone(),
            shard_leaf_digest("program", program_id, 0, &row_digest),
        ));
    }
    Ok(CareersInitialShardBuckets { players, programs })
}

fn careers_season_rollover_request_hash(
    previous_index: &CareersAuthorityIndex,
    previous_state_digest: &str,
    next_state: &CareersState,
    next_world: &WorldSnapshot,
    next_season: &SeasonSnapshot,
    next_basketball: &BasketballSnapshot,
) -> Result<String, PersistenceError> {
    let next_state_digest = next_state
        .authoritative_digest()
        .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))?;
    let payload = serde_json::to_vec(&(
        "cbb-dynasty/careers-season-rollover/v1",
        &previous_index.authoritative_digest,
        previous_state_digest,
        next_state_digest,
        next_world.revision,
        next_season.revision,
        next_season.season_id.as_str(),
        next_season.season_year,
        next_basketball.revision,
    ))?;
    Ok(domain_hash(
        b"cbb-dynasty/careers-season-rollover-request/v1\0",
        &[&payload],
    ))
}

fn insert_careers_completed_season_archives(
    connection: &Connection,
    archives: &[CareersCompletedSeasonArchive],
) -> Result<(), PersistenceError> {
    if archives.len() > MAX_CAREERS_COMPLETED_SEASON_ARCHIVES {
        return Err(PersistenceError::InvalidCareersState(
            "Careers completed-season archive count exceeds the storage bound".to_owned(),
        ));
    }
    let mut statement = connection.prepare_cached(
        "INSERT INTO careers_completed_season_archive (
            season_year, season_id, archive_schema_version,
            source_world_revision, source_basketball_revision, archive_digest,
            uncompressed_length, uncompressed_hash, stored_length, stored_hash,
            payload_zstd, storage_digest
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
    )?;
    for archive in archives {
        let encoded = encode_careers_completed_season_archive(archive)?;
        statement.execute(params![
            archive.season_year,
            archive.season_id,
            archive.schema_version,
            sqlite_careers_revision(archive.source_world_revision)?,
            sqlite_careers_revision(archive.source_basketball_revision)?,
            archive.archive_digest,
            encoded.uncompressed_length,
            encoded.uncompressed_hash,
            encoded.stored_length,
            encoded.stored_hash,
            encoded.stored,
            encoded.storage_digest,
        ])?;
    }
    Ok(())
}

fn encode_careers_completed_season_archive(
    archive: &CareersCompletedSeasonArchive,
) -> Result<EncodedCareersArchive, PersistenceError> {
    if completed_season_archive_digest(archive)
        .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))?
        != archive.archive_digest
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    let canonical = serde_json::to_vec(archive)?;
    if canonical.is_empty() || canonical.len() > MAX_CAREERS_ARCHIVE_UNCOMPRESSED_BYTES {
        return Err(PersistenceError::InvalidCareersState(
            "Careers completed-season archive exceeds the uncompressed storage bound".to_owned(),
        ));
    }
    let stored = zstd::bulk::compress(&canonical, CAREERS_ARCHIVE_COMPRESSION_LEVEL)
        .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))?;
    if stored.is_empty() || stored.len() > MAX_CAREERS_ARCHIVE_STORED_BYTES {
        return Err(PersistenceError::InvalidCareersState(
            "Careers completed-season archive exceeds the compressed storage bound".to_owned(),
        ));
    }
    let uncompressed_length = u32::try_from(canonical.len()).map_err(|_| {
        PersistenceError::InvalidCareersState(
            "Careers archive uncompressed length exceeds u32".to_owned(),
        )
    })?;
    let stored_length = u32::try_from(stored.len()).map_err(|_| {
        PersistenceError::InvalidCareersState(
            "Careers archive compressed length exceeds u32".to_owned(),
        )
    })?;
    let uncompressed_hash = domain_hash(
        b"cbb-dynasty/careers-completed-season-canonical/v1\0",
        &[canonical.as_slice()],
    );
    let stored_hash = domain_hash(
        b"cbb-dynasty/careers-completed-season-zstd/v1\0",
        &[stored.as_slice()],
    );
    let storage_digest = careers_completed_season_storage_digest(
        archive,
        uncompressed_length,
        &uncompressed_hash,
        stored_length,
        &stored_hash,
        &stored,
    );
    Ok(EncodedCareersArchive {
        uncompressed_length,
        uncompressed_hash,
        stored_length,
        stored_hash,
        stored,
        storage_digest,
    })
}

fn load_careers_completed_season_archives_for_index(
    connection: &Connection,
    index: &CareersAuthorityIndex,
) -> Result<Vec<CareersCompletedSeasonArchive>, PersistenceError> {
    let records = load_careers_completed_season_archive_records(connection)?;
    if records.len() != usize::from(index.completed_archive_count)
        || careers_completed_season_archive_root_from_records(&records)
            != index.completed_archive_root_digest
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    Ok(records.into_iter().map(|record| record.archive).collect())
}

fn load_careers_completed_season_archive_records(
    connection: &Connection,
) -> Result<Vec<DecodedCareersArchive>, PersistenceError> {
    let user_version =
        connection.pragma_query_value::<u32, _>(None, "user_version", |row| row.get(0))?;
    if user_version < 17 {
        return Ok(Vec::new());
    }
    let mut statement = connection.prepare(
        "SELECT season_year, season_id, archive_schema_version,
                source_world_revision, source_basketball_revision, archive_digest,
                uncompressed_length, uncompressed_hash, stored_length, stored_hash,
                payload_zstd, storage_digest
         FROM careers_completed_season_archive
         ORDER BY season_year",
    )?;
    let rows = statement
        .query_map([], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, i64>(2)?,
                row.get::<_, i64>(3)?,
                row.get::<_, i64>(4)?,
                row.get::<_, String>(5)?,
                row.get::<_, i64>(6)?,
                row.get::<_, String>(7)?,
                row.get::<_, i64>(8)?,
                row.get::<_, String>(9)?,
                row.get::<_, Vec<u8>>(10)?,
                row.get::<_, String>(11)?,
            ))
        })?
        .collect::<Result<Vec<CareersArchiveRow>, _>>()?;
    if rows.len() > MAX_CAREERS_COMPLETED_SEASON_ARCHIVES {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    rows.into_iter()
        .map(decode_careers_completed_season_archive)
        .collect()
}

fn decode_careers_completed_season_archive(
    row: CareersArchiveRow,
) -> Result<DecodedCareersArchive, PersistenceError> {
    let (
        season_year,
        season_id,
        archive_schema_version,
        source_world_revision,
        source_basketball_revision,
        archive_digest,
        uncompressed_length,
        uncompressed_hash,
        stored_length,
        stored_hash,
        stored,
        storage_digest,
    ) = row;
    let season_year =
        u16::try_from(season_year).map_err(|_| PersistenceError::CareersDigestMismatch)?;
    let archive_schema_version = u16::try_from(archive_schema_version)
        .map_err(|_| PersistenceError::CareersDigestMismatch)?;
    let source_world_revision = u64::try_from(source_world_revision)
        .map_err(|_| PersistenceError::CareersDigestMismatch)?;
    let source_basketball_revision = u64::try_from(source_basketball_revision)
        .map_err(|_| PersistenceError::CareersDigestMismatch)?;
    let uncompressed_length =
        u32::try_from(uncompressed_length).map_err(|_| PersistenceError::CareersDigestMismatch)?;
    let stored_length =
        u32::try_from(stored_length).map_err(|_| PersistenceError::CareersDigestMismatch)?;
    if archive_schema_version != CAREERS_SCHEMA_VERSION
        || usize::try_from(uncompressed_length)
            .ok()
            .is_none_or(|length| length == 0 || length > MAX_CAREERS_ARCHIVE_UNCOMPRESSED_BYTES)
        || usize::try_from(stored_length)
            .ok()
            .is_none_or(|length| length == 0 || length > MAX_CAREERS_ARCHIVE_STORED_BYTES)
        || stored.len()
            != usize::try_from(stored_length)
                .map_err(|_| PersistenceError::CareersDigestMismatch)?
        || stored_hash
            != domain_hash(
                b"cbb-dynasty/careers-completed-season-zstd/v1\0",
                &[stored.as_slice()],
            )
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    let canonical = zstd::bulk::decompress(
        &stored,
        usize::try_from(uncompressed_length)
            .map_err(|_| PersistenceError::CareersDigestMismatch)?,
    )
    .map_err(|_| PersistenceError::CareersDigestMismatch)?;
    if canonical.len()
        != usize::try_from(uncompressed_length)
            .map_err(|_| PersistenceError::CareersDigestMismatch)?
        || uncompressed_hash
            != domain_hash(
                b"cbb-dynasty/careers-completed-season-canonical/v1\0",
                &[canonical.as_slice()],
            )
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    let archive: CareersCompletedSeasonArchive = serde_json::from_slice(&canonical)?;
    if serde_json::to_vec(&archive)? != canonical
        || archive.schema_version != archive_schema_version
        || archive.season_year != season_year
        || archive.season_id != season_id
        || archive.source_world_revision != source_world_revision
        || archive.source_basketball_revision != source_basketball_revision
        || archive.archive_digest != archive_digest
        || completed_season_archive_digest(&archive)
            .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))?
            != archive.archive_digest
        || storage_digest
            != careers_completed_season_storage_digest(
                &archive,
                uncompressed_length,
                &uncompressed_hash,
                stored_length,
                &stored_hash,
                &stored,
            )
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    Ok(DecodedCareersArchive {
        archive,
        storage_digest,
    })
}

fn careers_completed_season_storage_digest(
    archive: &CareersCompletedSeasonArchive,
    uncompressed_length: u32,
    uncompressed_hash: &str,
    stored_length: u32,
    stored_hash: &str,
    stored: &[u8],
) -> String {
    domain_hash(
        b"cbb-dynasty/careers-completed-season-storage/v1\0",
        &[
            &archive.schema_version.to_le_bytes(),
            archive.season_id.as_bytes(),
            &archive.season_year.to_le_bytes(),
            &archive.source_world_revision.to_le_bytes(),
            &archive.source_basketball_revision.to_le_bytes(),
            archive.archive_digest.as_bytes(),
            &uncompressed_length.to_le_bytes(),
            uncompressed_hash.as_bytes(),
            &stored_length.to_le_bytes(),
            stored_hash.as_bytes(),
            stored,
        ],
    )
}

fn careers_completed_season_archive_root(
    archives: &[CareersCompletedSeasonArchive],
) -> Result<String, PersistenceError> {
    let mut projections = Vec::with_capacity(archives.len());
    for archive in archives {
        let encoded = encode_careers_completed_season_archive(archive)?;
        projections.push((
            archive.season_year,
            archive.season_id.as_str(),
            encoded.storage_digest,
        ));
    }
    Ok(careers_completed_season_archive_root_from_projections(
        &projections,
    ))
}

fn careers_completed_season_archive_root_from_records(records: &[DecodedCareersArchive]) -> String {
    let projections = records
        .iter()
        .map(|record| {
            (
                record.archive.season_year,
                record.archive.season_id.as_str(),
                record.storage_digest.clone(),
            )
        })
        .collect::<Vec<_>>();
    careers_completed_season_archive_root_from_projections(&projections)
}

fn careers_completed_season_archive_root_from_projections(
    projections: &[(u16, &str, String)],
) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-dynasty/careers-completed-season-root/v1\0");
    hasher.update(&(projections.len() as u64).to_le_bytes());
    for (season_year, season_id, storage_digest) in projections {
        hasher.update(&season_year.to_le_bytes());
        hasher.update(&(season_id.len() as u64).to_le_bytes());
        hasher.update(season_id.as_bytes());
        hasher.update(storage_digest.as_bytes());
    }
    hasher.finalize().to_hex().to_string()
}

pub(super) fn empty_careers_completed_season_archive_root() -> String {
    careers_completed_season_archive_root_from_projections(&[])
}

fn archive_count_is_zero(count: &u16) -> bool {
    *count == 0
}

fn is_empty_careers_completed_season_archive_root(root: &String) -> bool {
    root == &empty_careers_completed_season_archive_root()
}

fn insert_careers_shards(
    connection: &Connection,
    authority: &CareersState,
) -> Result<CareersInitialShardBuckets, PersistenceError> {
    let mut player_buckets = vec![Vec::new(); usize::from(CAREERS_BUCKET_COUNT)];
    let mut player_statement = connection.prepare_cached(
        "INSERT INTO careers_player_state (
            player_id, bucket, player_revision, authoritative_digest, payload_hash, payload_json
         ) VALUES (?1, ?2, 0, ?3, ?4, ?5)",
    )?;
    for (player_id, player) in &authority.players {
        let payload = serde_json::to_string(player)?;
        let digest = careers_player_digest(player_id, 0, &payload);
        let bucket = bucket_for_id(player_id);
        player_statement.execute(params![
            player_id,
            i64::from(bucket),
            digest,
            careers_payload_hash(&payload),
            payload,
        ])?;
        player_buckets[usize::from(bucket)].push((
            player_id.clone(),
            shard_leaf_digest("player", player_id, 0, &digest),
        ));
    }
    drop(player_statement);

    let mut program_buckets = vec![Vec::new(); usize::from(CAREERS_BUCKET_COUNT)];
    let mut program_statement = connection.prepare_cached(
        "INSERT INTO careers_program_state (
            program_id, bucket, program_revision, event_count, last_event_day,
            history_digest, authoritative_digest, payload_hash, payload_json
         ) VALUES (?1, ?2, 0, ?3, ?4, ?5, ?6, ?7, ?8)",
    )?;
    for (program_id, history) in &authority.program_history {
        let event_count = u32::try_from(history.len()).map_err(|_| {
            PersistenceError::InvalidCareersState("Careers program history exceeds u32".to_owned())
        })?;
        let history_digest = careers_history_digest(history)?;
        let summary = CareersProgramSummary {
            program_id: program_id.clone(),
            program_revision: 0,
            event_count,
            last_event_day: history.last().map(|event| event.day),
            history_digest: history_digest.clone(),
        };
        let payload = serde_json::to_string(&summary)?;
        let digest = careers_program_digest(program_id, 0, &payload);
        let bucket = bucket_for_id(program_id);
        program_statement.execute(params![
            program_id,
            i64::from(bucket),
            i64::from(event_count),
            summary.last_event_day.map(i64::from),
            history_digest,
            digest,
            careers_payload_hash(&payload),
            payload,
        ])?;
        program_buckets[usize::from(bucket)].push((
            program_id.clone(),
            shard_leaf_digest("program", program_id, 0, &digest),
        ));
    }
    drop(program_statement);

    let mut history_statement = connection.prepare_cached(
        "INSERT INTO careers_program_history (
            program_id, sequence, player_id, counterparty_program_id,
            event_digest, payload_hash, payload_json
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
    )?;
    for (program_id, history) in &authority.program_history {
        for event in history {
            let payload = serde_json::to_string(event)?;
            history_statement.execute(params![
                program_id,
                i64::from(event.sequence),
                event.player_id,
                event.counterparty_program_id,
                careers_event_digest(program_id, event.sequence, &payload),
                careers_payload_hash(&payload),
                payload,
            ])?;
        }
    }
    Ok(CareersInitialShardBuckets {
        players: player_buckets,
        programs: program_buckets,
    })
}

fn insert_bucket_roots(
    connection: &Connection,
    shard_kind: &str,
    buckets: &[Vec<(String, String)>],
) -> Result<(), PersistenceError> {
    let mut statement = connection.prepare_cached(
        "INSERT INTO careers_merkle_bucket (shard_kind, bucket, leaf_count, root_digest)
         VALUES (?1, ?2, ?3, ?4)",
    )?;
    for (bucket, leaves) in buckets.iter().enumerate() {
        statement.execute(params![
            shard_kind,
            i64::try_from(bucket).map_err(|_| PersistenceError::CareersDigestMismatch)?,
            i64::try_from(leaves.len()).map_err(|_| PersistenceError::CareersDigestMismatch)?,
            bucket_root(
                shard_kind,
                u16::try_from(bucket).unwrap_or(u16::MAX),
                leaves
            ),
        ])?;
    }
    Ok(())
}

fn insert_careers_index(
    connection: &Connection,
    index: &CareersAuthorityIndex,
) -> Result<(), PersistenceError> {
    let payload = serde_json::to_string(index)?;
    connection.execute(
        "INSERT INTO careers_state (
            singleton, careers_schema_version, revision, authoritative_digest,
            payload_hash, payload_json, initial_authority_digest,
            identity_registry_digest, player_root_digest, program_root_digest,
            player_count, program_count, completed_archive_count,
            completed_archive_root_digest, source_save_id, season_id,
            initial_world_revision, initial_world_digest,
            initial_basketball_revision, initial_basketball_digest,
            controlled_program_id, controlled_coach_id, authority_mode
         ) VALUES (
            1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13,
            ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22
         )",
        params![
            index.schema_version,
            sqlite_careers_revision(index.revision)?,
            index.authoritative_digest,
            careers_payload_hash(&payload),
            payload,
            index.initial_authority_digest,
            index.identity_registry_digest,
            index.player_root_digest,
            index.program_root_digest,
            i64::from(index.player_count),
            i64::from(index.program_count),
            i64::from(index.completed_archive_count),
            index.completed_archive_root_digest,
            index.production_context.source_save_id,
            index.production_context.season_id,
            sqlite_careers_revision(index.production_context.source_world_revision)?,
            index.initial_world_digest,
            sqlite_careers_revision(index.production_context.source_basketball_revision)?,
            index.initial_basketball_digest,
            index.production_context.controlled_program_id,
            index.production_context.controlled_coach_id,
            authority_mode_text(index.production_context.authority_mode),
        ],
    )?;
    Ok(())
}

fn insert_careers_authority_journal(
    connection: &Connection,
    request_id: &str,
    operation: &str,
    request_hash: &str,
    previous_state_digest: Option<&str>,
    index: &CareersAuthorityIndex,
    checkpoint: &OrchestrationCheckpointRecord,
) -> Result<(), PersistenceError> {
    let replay = CareersReplayResult::Initialization {
        index: index.clone(),
        checkpoint: CareersReplayCheckpoint::from(checkpoint),
    };
    let result_json = serde_json::to_string(&replay)?;
    let result_hash = careers_result_hash(&result_json);
    let replay_envelope = encode_replay_envelope(result_json.as_bytes())?;
    let replay_payload_json = serde_json::to_string(&replay_envelope)?;
    let projection = CareersJournalProjection {
        projection_version: CAREERS_PROJECTION_VERSION,
        request_id: request_id.to_owned(),
        operation: operation.to_owned(),
        request_hash: request_hash.to_owned(),
        careers_revision: index.revision,
        careers_digest: index.authoritative_digest.clone(),
        source_save_id: index.production_context.source_save_id.clone(),
        season_id: index.production_context.season_id.clone(),
        initial_world_revision: index.production_context.source_world_revision,
        initial_world_digest: index.initial_world_digest.clone(),
        initial_basketball_revision: index.production_context.source_basketball_revision,
        initial_basketball_digest: index.initial_basketball_digest.clone(),
        controlled_program_id: index.production_context.controlled_program_id.clone(),
        controlled_coach_id: index.production_context.controlled_coach_id.clone(),
        authority_mode: index.production_context.authority_mode,
        orchestration_sequence: checkpoint.sequence,
        orchestration_digest: checkpoint.checkpoint_digest.clone(),
        external_authorization_hash: careers_external_authorization_hash(&[]),
    };
    let projection_json = serde_json::to_string(&projection)?;
    connection.execute(
        "INSERT INTO careers_journal (
            revision, request_id, operation, request_hash, previous_state_digest,
            state_digest, result_hash, replay_envelope_version, replay_payload_hash,
            replay_payload_json, projection_version, projection_hash, projection_json,
            orchestration_sequence, orchestration_digest, external_authorization_hash
         ) VALUES (
            0, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12,
            ?13, ?14, ?15
         )",
        params![
            request_id,
            operation,
            request_hash,
            previous_state_digest,
            index.authoritative_digest,
            result_hash,
            CAREERS_REPLAY_ENVELOPE_VERSION,
            careers_payload_hash(&replay_payload_json),
            replay_payload_json,
            CAREERS_PROJECTION_VERSION,
            careers_payload_hash(&projection_json),
            projection_json,
            sqlite_careers_revision(checkpoint.sequence)?,
            checkpoint.checkpoint_digest,
            careers_external_authorization_hash(&[]),
        ],
    )?;
    Ok(())
}

fn insert_careers_clock_journal(
    connection: &Connection,
    request_id: &str,
    request_hash: &str,
    previous_state_digest: &str,
    index: &CareersAuthorityIndex,
    checkpoint: &OrchestrationCheckpointRecord,
) -> Result<(), PersistenceError> {
    let replay = CareersReplayResult::ClockAdvance {
        index: index.clone(),
        checkpoint: CareersReplayCheckpoint::from(checkpoint),
    };
    let result_json = serde_json::to_string(&replay)?;
    let result_hash = careers_result_hash(&result_json);
    let replay_envelope = encode_replay_envelope(result_json.as_bytes())?;
    let replay_payload_json = serde_json::to_string(&replay_envelope)?;
    let projection = CareersJournalProjection {
        projection_version: CAREERS_PROJECTION_VERSION,
        request_id: request_id.to_owned(),
        operation: CALENDAR_ADVANCE_OPERATION.to_owned(),
        request_hash: request_hash.to_owned(),
        careers_revision: index.revision,
        careers_digest: index.authoritative_digest.clone(),
        source_save_id: index.production_context.source_save_id.clone(),
        season_id: index.production_context.season_id.clone(),
        initial_world_revision: index.production_context.source_world_revision,
        initial_world_digest: index.initial_world_digest.clone(),
        initial_basketball_revision: index.production_context.source_basketball_revision,
        initial_basketball_digest: index.initial_basketball_digest.clone(),
        controlled_program_id: index.production_context.controlled_program_id.clone(),
        controlled_coach_id: index.production_context.controlled_coach_id.clone(),
        authority_mode: index.production_context.authority_mode,
        orchestration_sequence: checkpoint.sequence,
        orchestration_digest: checkpoint.checkpoint_digest.clone(),
        external_authorization_hash: careers_external_authorization_hash(&[]),
    };
    let projection_json = serde_json::to_string(&projection)?;
    connection.execute(
        "INSERT INTO careers_journal (
            revision, request_id, operation, request_hash, previous_state_digest,
            state_digest, result_hash, replay_envelope_version, replay_payload_hash,
            replay_payload_json, projection_version, projection_hash, projection_json,
            orchestration_sequence, orchestration_digest, external_authorization_hash
         ) VALUES (
            ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13,
            ?14, ?15, ?16
         )",
        params![
            sqlite_careers_revision(index.revision)?,
            request_id,
            CALENDAR_ADVANCE_OPERATION,
            request_hash,
            previous_state_digest,
            index.authoritative_digest,
            result_hash,
            CAREERS_REPLAY_ENVELOPE_VERSION,
            careers_payload_hash(&replay_payload_json),
            replay_payload_json,
            CAREERS_PROJECTION_VERSION,
            careers_payload_hash(&projection_json),
            projection_json,
            sqlite_careers_revision(checkpoint.sequence)?,
            checkpoint.checkpoint_digest,
            careers_external_authorization_hash(&[]),
        ],
    )?;
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn insert_careers_player_mutation_journal(
    connection: &Connection,
    request_id: &str,
    operation: &str,
    request_hash: &str,
    previous_state_digest: &str,
    index: &CareersAuthorityIndex,
    player: &PlayerCareer,
    player_revision: u64,
    result: &CareersActionResult,
    checkpoint: &OrchestrationCheckpointRecord,
    external_authorization_refs: &[&str],
) -> Result<(), PersistenceError> {
    let external_authorization_hash =
        careers_external_authorization_hash(external_authorization_refs);
    let replay = CareersReplayResult::PlayerMutation {
        index: index.clone(),
        player: player.clone(),
        player_revision,
        player_digest: player_career_digest(player)
            .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))?,
        result: result.clone(),
        checkpoint: CareersReplayCheckpoint::from(checkpoint),
    };
    let result_json = serde_json::to_string(&replay)?;
    let result_hash = careers_result_hash(&result_json);
    let replay_envelope = encode_replay_envelope(result_json.as_bytes())?;
    let replay_payload_json = serde_json::to_string(&replay_envelope)?;
    let projection = CareersJournalProjection {
        projection_version: CAREERS_PROJECTION_VERSION,
        request_id: request_id.to_owned(),
        operation: operation.to_owned(),
        request_hash: request_hash.to_owned(),
        careers_revision: index.revision,
        careers_digest: index.authoritative_digest.clone(),
        source_save_id: index.production_context.source_save_id.clone(),
        season_id: index.production_context.season_id.clone(),
        initial_world_revision: index.production_context.source_world_revision,
        initial_world_digest: index.initial_world_digest.clone(),
        initial_basketball_revision: index.production_context.source_basketball_revision,
        initial_basketball_digest: index.initial_basketball_digest.clone(),
        controlled_program_id: index.production_context.controlled_program_id.clone(),
        controlled_coach_id: index.production_context.controlled_coach_id.clone(),
        authority_mode: index.production_context.authority_mode,
        orchestration_sequence: checkpoint.sequence,
        orchestration_digest: checkpoint.checkpoint_digest.clone(),
        external_authorization_hash: external_authorization_hash.clone(),
    };
    let projection_json = serde_json::to_string(&projection)?;
    connection.execute(
        "INSERT INTO careers_journal (
            revision, request_id, operation, request_hash, previous_state_digest,
            state_digest, result_hash, replay_envelope_version, replay_payload_hash,
            replay_payload_json, projection_version, projection_hash, projection_json,
            orchestration_sequence, orchestration_digest, external_authorization_hash
         ) VALUES (
            ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13,
            ?14, ?15, ?16
         )",
        params![
            sqlite_careers_revision(index.revision)?,
            request_id,
            operation,
            request_hash,
            previous_state_digest,
            index.authoritative_digest,
            result_hash,
            CAREERS_REPLAY_ENVELOPE_VERSION,
            careers_payload_hash(&replay_payload_json),
            replay_payload_json,
            CAREERS_PROJECTION_VERSION,
            careers_payload_hash(&projection_json),
            projection_json,
            sqlite_careers_revision(checkpoint.sequence)?,
            checkpoint.checkpoint_digest,
            external_authorization_hash,
        ],
    )?;
    Ok(())
}

fn hydrate_careers_replay_checkpoint(
    connection: &Connection,
    replay: &CareersReplayCheckpoint,
) -> Result<OrchestrationCheckpointRecord, PersistenceError> {
    let checkpoint = load_orchestration_journal_record(connection, replay.sequence)?;
    if checkpoint.boundary_schema_version != replay.boundary_schema_version
        || checkpoint.engine_version != replay.engine_version
        || checkpoint.request_id != replay.request_id
        || checkpoint.world_revision != replay.world_revision
        || checkpoint.season_revision != replay.season_revision
        || checkpoint.world_digest != replay.world_digest
        || checkpoint.season_digest != replay.season_digest
        || checkpoint.previous_checkpoint_digest != replay.previous_checkpoint_digest
        || checkpoint.checkpoint_digest != replay.checkpoint_digest
        || (!replay.payload_json.is_empty() && checkpoint.payload_json != replay.payload_json)
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    Ok(checkpoint)
}

fn load_careers_idempotent_player_mutation(
    connection: &Connection,
    request_id: &str,
    operation: &str,
    request_hash: &str,
) -> Result<Option<CareersPersistenceResult>, PersistenceError> {
    let row = connection
        .query_row(
            "SELECT operation, request_hash, result_hash, replay_envelope_version,
                    replay_payload_hash, replay_payload_json, projection_version,
                    projection_hash, projection_json, orchestration_sequence,
                    orchestration_digest, external_authorization_hash
             FROM careers_journal WHERE request_id = ?1",
            [request_id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, i64>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, String>(5)?,
                    row.get::<_, i64>(6)?,
                    row.get::<_, String>(7)?,
                    row.get::<_, String>(8)?,
                    row.get::<_, i64>(9)?,
                    row.get::<_, String>(10)?,
                    row.get::<_, String>(11)?,
                ))
            },
        )
        .optional()?;
    let Some((
        stored_operation,
        stored_request_hash,
        result_hash,
        replay_version,
        replay_payload_hash,
        replay_payload_json,
        projection_version,
        projection_hash,
        projection_json,
        orchestration_sequence,
        orchestration_digest,
        external_authorization_hash,
    )) = row
    else {
        return Ok(None);
    };
    if stored_operation != operation || stored_request_hash != request_hash {
        return Err(PersistenceError::CareersRequestConflict);
    }
    if replay_version != i64::from(CAREERS_REPLAY_ENVELOPE_VERSION)
        || projection_version != i64::from(CAREERS_PROJECTION_VERSION)
        || replay_payload_hash != careers_payload_hash(&replay_payload_json)
        || projection_hash != careers_payload_hash(&projection_json)
        || !valid_digest(&external_authorization_hash)
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    let envelope: CareersReplayEnvelope = serde_json::from_str(&replay_payload_json)?;
    let result_json = decode_replay_envelope(&envelope)?;
    if result_hash != careers_result_hash(&result_json) {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    let replay: CareersReplayResult = serde_json::from_str(&result_json)?;
    let CareersReplayResult::PlayerMutation {
        index,
        player,
        player_revision,
        player_digest,
        result,
        checkpoint,
    } = replay
    else {
        return Err(PersistenceError::CareersDigestMismatch);
    };
    validate_careers_index(&index)?;
    if player_digest
        != player_career_digest(&player)
            .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))?
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    let projection: CareersJournalProjection = serde_json::from_str(&projection_json)?;
    if projection.request_id != request_id
        || projection.operation != operation
        || projection.request_hash != request_hash
        || projection.careers_revision != index.revision
        || projection.careers_digest != index.authoritative_digest
        || projection.orchestration_sequence
            != u64::try_from(orchestration_sequence)
                .map_err(|_| PersistenceError::CareersDigestMismatch)?
        || projection.orchestration_digest != orchestration_digest
        || checkpoint.sequence != projection.orchestration_sequence
        || checkpoint.checkpoint_digest != projection.orchestration_digest
        || projection.external_authorization_hash != external_authorization_hash
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    let checkpoint = hydrate_careers_replay_checkpoint(connection, &checkpoint)?;
    let current = decode_careers_index(
        load_careers_index_row(connection)?.ok_or(PersistenceError::CareersNotFound)?,
    )?;
    if current.revision < index.revision
        || current.initial_authority_digest != index.initial_authority_digest
        || current.identity_registry_digest != index.identity_registry_digest
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    load_careers_completed_season_archives_for_index(connection, &current)?;
    Ok(Some(CareersPersistenceResult {
        index,
        player: Some(player),
        player_revision: Some(player_revision),
        player_digest: Some(player_digest),
        result: Some(result),
        checkpoint,
        idempotent_replay: true,
    }))
}

fn load_careers_idempotent_initialization(
    connection: &Connection,
    request_id: &str,
    request_hash: &str,
) -> Result<Option<CareersPersistenceResult>, PersistenceError> {
    let row = connection
        .query_row(
            "SELECT operation, request_hash, result_hash, replay_envelope_version,
                    replay_payload_hash, replay_payload_json, projection_version,
                    projection_hash, projection_json, orchestration_sequence,
                    orchestration_digest, external_authorization_hash
             FROM careers_journal WHERE request_id = ?1",
            [request_id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, i64>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, String>(5)?,
                    row.get::<_, i64>(6)?,
                    row.get::<_, String>(7)?,
                    row.get::<_, String>(8)?,
                    row.get::<_, i64>(9)?,
                    row.get::<_, String>(10)?,
                    row.get::<_, String>(11)?,
                ))
            },
        )
        .optional()?;
    let Some((
        operation,
        stored_request_hash,
        result_hash,
        replay_version,
        replay_payload_hash,
        replay_payload_json,
        projection_version,
        projection_hash,
        projection_json,
        orchestration_sequence,
        orchestration_digest,
        external_authorization_hash,
    )) = row
    else {
        return Ok(None);
    };
    if operation != "initialize" || stored_request_hash != request_hash {
        return Err(PersistenceError::CareersRequestConflict);
    }
    if replay_version != i64::from(CAREERS_REPLAY_ENVELOPE_VERSION)
        || projection_version != i64::from(CAREERS_PROJECTION_VERSION)
        || replay_payload_hash != careers_payload_hash(&replay_payload_json)
        || projection_hash != careers_payload_hash(&projection_json)
        || !valid_digest(&external_authorization_hash)
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    let envelope: CareersReplayEnvelope = serde_json::from_str(&replay_payload_json)?;
    let result_json = decode_replay_envelope(&envelope)?;
    if result_hash != careers_result_hash(&result_json) {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    let replay: CareersReplayResult = serde_json::from_str(&result_json)?;
    let CareersReplayResult::Initialization {
        index: replay_index,
        checkpoint: replay_checkpoint,
    } = replay
    else {
        return Err(PersistenceError::CareersDigestMismatch);
    };
    let projection: CareersJournalProjection = serde_json::from_str(&projection_json)?;
    validate_careers_index(&replay_index)?;
    if projection.request_id != request_id
        || projection.operation != "initialize"
        || projection.request_hash != request_hash
        || projection.careers_revision != replay_index.revision
        || projection.careers_digest != replay_index.authoritative_digest
        || projection.orchestration_sequence
            != u64::try_from(orchestration_sequence)
                .map_err(|_| PersistenceError::CareersDigestMismatch)?
        || projection.orchestration_digest != orchestration_digest
        || replay_checkpoint.sequence != projection.orchestration_sequence
        || replay_checkpoint.checkpoint_digest != projection.orchestration_digest
        || projection.external_authorization_hash != external_authorization_hash
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    let replay_checkpoint = hydrate_careers_replay_checkpoint(connection, &replay_checkpoint)?;
    let current = decode_careers_index(
        load_careers_index_row(connection)?.ok_or(PersistenceError::CareersNotFound)?,
    )?;
    if current.revision < replay_index.revision
        || current.initial_authority_digest != replay_index.initial_authority_digest
        || current.identity_registry_digest != replay_index.identity_registry_digest
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    load_careers_completed_season_archives_for_index(connection, &current)?;
    Ok(Some(CareersPersistenceResult {
        index: replay_index,
        player: None,
        player_revision: None,
        player_digest: None,
        result: None,
        checkpoint: replay_checkpoint,
        idempotent_replay: true,
    }))
}

fn load_careers_index_row(
    connection: &Connection,
) -> Result<Option<CareersIndexRow>, PersistenceError> {
    let user_version =
        connection.pragma_query_value::<u32, _>(None, "user_version", |row| row.get(0))?;
    let archive_projection = if user_version >= 17 {
        "completed_archive_count, completed_archive_root_digest".to_owned()
    } else {
        format!("0, '{}'", empty_careers_completed_season_archive_root())
    };
    let sql = format!(
        "SELECT careers_schema_version, revision, authoritative_digest,
                payload_hash, payload_json, initial_authority_digest,
                identity_registry_digest, player_root_digest, program_root_digest,
                player_count, program_count, source_save_id, season_id,
                initial_world_revision, initial_world_digest,
                initial_basketball_revision, initial_basketball_digest,
                controlled_program_id, controlled_coach_id, authority_mode,
                {archive_projection}
         FROM careers_state WHERE singleton = 1"
    );
    Ok(connection
        .query_row(&sql, [], |row| {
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
                row.get(10)?,
                row.get(11)?,
                row.get(12)?,
                row.get(13)?,
                row.get(14)?,
                row.get(15)?,
                row.get(16)?,
                row.get(17)?,
                row.get(18)?,
                row.get(19)?,
                row.get(20)?,
                row.get(21)?,
            ))
        })
        .optional()?)
}

fn decode_careers_index(row: CareersIndexRow) -> Result<CareersAuthorityIndex, PersistenceError> {
    let (
        schema_version,
        revision,
        authoritative_digest,
        payload_hash,
        payload_json,
        initial_authority_digest,
        identity_registry_digest,
        player_root_digest,
        program_root_digest,
        player_count,
        program_count,
        source_save_id,
        season_id,
        initial_world_revision,
        initial_world_digest,
        initial_basketball_revision,
        initial_basketball_digest,
        controlled_program_id,
        controlled_coach_id,
        authority_mode,
        completed_archive_count,
        completed_archive_root_digest,
    ) = row;
    let index: CareersAuthorityIndex = serde_json::from_str(&payload_json)?;
    if schema_version != i64::from(CAREERS_SCHEMA_VERSION)
        || revision < 0
        || payload_hash != careers_payload_hash(&payload_json)
        || authoritative_digest != index.authoritative_digest
        || initial_authority_digest != index.initial_authority_digest
        || identity_registry_digest != index.identity_registry_digest
        || player_root_digest != index.player_root_digest
        || program_root_digest != index.program_root_digest
        || player_count != i64::from(index.player_count)
        || program_count != i64::from(index.program_count)
        || completed_archive_count != i64::from(index.completed_archive_count)
        || completed_archive_root_digest != index.completed_archive_root_digest
        || source_save_id != index.production_context.source_save_id
        || season_id != index.production_context.season_id
        || u64::try_from(initial_world_revision).ok()
            != Some(index.production_context.source_world_revision)
        || initial_world_digest != index.initial_world_digest
        || u64::try_from(initial_basketball_revision).ok()
            != Some(index.production_context.source_basketball_revision)
        || initial_basketball_digest != index.initial_basketball_digest
        || controlled_program_id != index.production_context.controlled_program_id
        || controlled_coach_id != index.production_context.controlled_coach_id
        || authority_mode != authority_mode_text(index.production_context.authority_mode)
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    validate_careers_index(&index)?;
    Ok(index)
}

fn validate_careers_index(index: &CareersAuthorityIndex) -> Result<(), PersistenceError> {
    if index.schema_version != CAREERS_SCHEMA_VERSION
        || index.simulation_version.is_empty()
        || index.simulation_version.len() > 64
        || index.authoritative_digest.len() != 64
        || index.initial_authority_digest.len() != 64
        || index.identity_registry_digest.len() != 64
        || index.player_root_digest.len() != 64
        || index.program_root_digest.len() != 64
        || index.completed_archive_root_digest.len() != 64
        || index.initial_world_digest.len() != 64
        || index.initial_basketball_digest.len() != 64
        || careers_index_digest(index)? != index.authoritative_digest
        || index.player_count == 0
        || index.program_count == 0
        || usize::from(index.completed_archive_count) > MAX_CAREERS_COMPLETED_SEASON_ARCHIVES
        || index.completed_archive_count == 0
            && index.completed_archive_root_digest != empty_careers_completed_season_archive_root()
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    for value in [
        &index.authoritative_digest,
        &index.initial_authority_digest,
        &index.identity_registry_digest,
        &index.player_root_digest,
        &index.program_root_digest,
        &index.completed_archive_root_digest,
        &index.initial_world_digest,
        &index.initial_basketball_digest,
    ] {
        validate_careers_digest(value)?;
    }
    validate_careers_identifier(&index.production_context.source_save_id)?;
    validate_careers_identifier(&index.production_context.season_id)?;
    validate_careers_identifier(&index.production_context.controlled_program_id)?;
    validate_careers_identifier(&index.production_context.controlled_coach_id)
}

fn load_careers_player_row(
    connection: &Connection,
    player_id: &str,
) -> Result<Option<CareersPlayerRow>, PersistenceError> {
    Ok(connection
        .query_row(
            "SELECT player_id, bucket, player_revision, authoritative_digest,
                    payload_hash, payload_json
             FROM careers_player_state WHERE player_id = ?1",
            [player_id],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                ))
            },
        )
        .optional()?)
}

fn decode_careers_player(row: CareersPlayerRow) -> Result<DecodedCareersPlayer, PersistenceError> {
    let (player_id, bucket, revision, digest, payload_hash, payload_json) = row;
    let player: PlayerCareer = serde_json::from_str(&payload_json)?;
    if player.player_id != player_id
        || player.schema_version != CAREERS_SCHEMA_VERSION
        || bucket != i64::from(bucket_for_id(&player_id))
        || revision < 0
        || payload_hash != careers_payload_hash(&payload_json)
        || digest
            != careers_player_digest(
                &player_id,
                u64::try_from(revision).map_err(|_| PersistenceError::CareersDigestMismatch)?,
                &payload_json,
            )
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    let revision = u64::try_from(revision).map_err(|_| PersistenceError::CareersDigestMismatch)?;
    let canonical_digest = player_career_digest(&player)
        .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))?;
    Ok(DecodedCareersPlayer {
        revision,
        row_digest: digest,
        canonical_digest,
        player,
    })
}

pub(super) fn load_careers_index_for_backup(
    connection: &Connection,
) -> Result<Option<CareersAuthorityIndex>, PersistenceError> {
    let index = load_careers_index_row(connection)?
        .map(decode_careers_index)
        .transpose()?;
    if let Some(index) = &index {
        validate_bucket_index_roots(connection, index)?;
    }
    Ok(index)
}

pub(super) fn validate_all_careers_shards(
    connection: &Connection,
    index: &CareersAuthorityIndex,
) -> Result<String, PersistenceError> {
    let mut player_statement = connection.prepare(
        "SELECT player_id, bucket, player_revision, authoritative_digest,
                payload_hash, payload_json
         FROM careers_player_state ORDER BY player_id",
    )?;
    let player_rows = player_statement
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, i64>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, String>(5)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    if player_rows.len()
        != usize::try_from(index.player_count)
            .map_err(|_| PersistenceError::CareersDigestMismatch)?
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    let mut players = BTreeMap::new();
    let mut player_buckets = vec![Vec::new(); usize::from(CAREERS_BUCKET_COUNT)];
    for row in player_rows {
        let player_id = row.0.clone();
        let revision = u64::try_from(row.2).map_err(|_| PersistenceError::CareersDigestMismatch)?;
        let row_digest = row.3.clone();
        let player = decode_careers_player(row)?;
        if player.revision != revision || player.row_digest != row_digest {
            return Err(PersistenceError::CareersDigestMismatch);
        }
        player_buckets[usize::from(bucket_for_id(&player_id))].push((
            player_id.clone(),
            shard_leaf_digest("player", &player_id, revision, &row_digest),
        ));
        if players.insert(player_id, player.player).is_some() {
            return Err(PersistenceError::CareersDigestMismatch);
        }
    }

    let mut program_statement = connection.prepare(
        "SELECT program_id, bucket, program_revision, event_count, last_event_day,
                history_digest, authoritative_digest, payload_hash, payload_json
         FROM careers_program_state ORDER BY program_id",
    )?;
    let program_rows = program_statement
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, i64>(2)?,
                row.get::<_, i64>(3)?,
                row.get::<_, Option<i64>>(4)?,
                row.get::<_, String>(5)?,
                row.get::<_, String>(6)?,
                row.get::<_, String>(7)?,
                row.get::<_, String>(8)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    if program_rows.len()
        != usize::try_from(index.program_count)
            .map_err(|_| PersistenceError::CareersDigestMismatch)?
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    let program_ids = program_rows
        .iter()
        .map(|row| row.0.clone())
        .collect::<std::collections::BTreeSet<_>>();
    let player_ids = players
        .keys()
        .cloned()
        .collect::<std::collections::BTreeSet<_>>();
    let mut program_history = BTreeMap::new();
    let mut program_buckets = vec![Vec::new(); usize::from(CAREERS_BUCKET_COUNT)];
    for row in program_rows {
        let (
            program_id,
            bucket,
            revision,
            event_count,
            last_event_day,
            history_digest,
            row_digest,
            payload_hash,
            payload_json,
        ) = row;
        let revision =
            u64::try_from(revision).map_err(|_| PersistenceError::CareersDigestMismatch)?;
        let summary: CareersProgramSummary = serde_json::from_str(&payload_json)?;
        let expected_bucket = bucket_for_id(&program_id);
        if bucket != i64::from(expected_bucket)
            || summary.program_id != program_id
            || summary.program_revision != revision
            || i64::from(summary.event_count) != event_count
            || summary.last_event_day.map(i64::from) != last_event_day
            || summary.history_digest != history_digest
            || payload_hash != careers_payload_hash(&payload_json)
            || row_digest != careers_program_digest(&program_id, revision, &payload_json)
        {
            return Err(PersistenceError::CareersDigestMismatch);
        }
        let history =
            load_and_validate_program_history(connection, &program_id, &player_ids, &program_ids)?;
        if history.len()
            != usize::try_from(summary.event_count)
                .map_err(|_| PersistenceError::CareersDigestMismatch)?
            || history.last().map(|event| event.day) != summary.last_event_day
            || careers_history_digest(&history)? != summary.history_digest
        {
            return Err(PersistenceError::CareersDigestMismatch);
        }
        program_buckets[usize::from(expected_bucket)].push((
            program_id.clone(),
            shard_leaf_digest("program", &program_id, revision, &row_digest),
        ));
        program_history.insert(program_id, history);
    }
    validate_actual_buckets(
        connection,
        "player",
        &player_buckets,
        &index.player_root_digest,
    )?;
    validate_actual_buckets(
        connection,
        "program",
        &program_buckets,
        &index.program_root_digest,
    )?;
    if identity_registry_digest_from_parts(
        &index.production_context,
        players.keys(),
        program_history.keys(),
    )? != index.identity_registry_digest
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }

    let authority = CareersState {
        schema_version: index.schema_version,
        simulation_version: index.simulation_version.clone(),
        seed: index.seed,
        day: index.day,
        calendar: index.calendar.clone(),
        production_context: Some(index.production_context.clone()),
        players,
        program_history,
        action_receipts: BTreeMap::new(),
        completed_season_archives: load_careers_completed_season_archives_for_index(
            connection, index,
        )?,
    };
    authority
        .validate()
        .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))?;
    if index.revision == 0
        && authority
            .authoritative_digest()
            .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))?
            != index.initial_authority_digest
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    let bytes = serde_json::to_vec(&(
        "cbb-dynasty/careers-shard-audit/v1",
        index.revision,
        &index.identity_registry_digest,
        &index.player_root_digest,
        &index.program_root_digest,
        index.player_count,
        index.program_count,
    ))?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

pub(super) fn validate_careers_completed_season_archives(
    connection: &Connection,
) -> Result<Vec<CareersArchiveBackupProjection>, PersistenceError> {
    let Some(index) = load_careers_index_for_backup(connection)? else {
        if load_careers_completed_season_archive_records(connection)?.is_empty() {
            return Ok(Vec::new());
        }
        return Err(PersistenceError::CareersDigestMismatch);
    };
    load_complete_careers_state(connection, &index, None)?;
    load_careers_completed_season_archive_records(connection)?
        .into_iter()
        .map(|record| {
            let archive = record.archive;
            Ok((
                archive.schema_version,
                archive.season_id,
                archive.source_world_revision,
                archive.source_basketball_revision,
                archive.archive_digest,
                record.storage_digest,
            ))
        })
        .collect()
}

pub(super) fn validate_careers_rollover_checkpoint(
    checkpoint: &OrchestrationCheckpointRecord,
    careers: Option<&CareersAuthorityIndex>,
) -> Result<(), PersistenceError> {
    let payload: serde_json::Value = serde_json::from_str(&checkpoint.payload_json)?;
    let careers_boundary = payload
        .get("domainBoundaries")
        .and_then(serde_json::Value::as_array)
        .and_then(|boundaries| {
            let mut matches = boundaries.iter().filter(|boundary| {
                boundary.get("domain").and_then(serde_json::Value::as_str) == Some("careers")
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
                "season rollover checkpoint omits a unique Careers boundary".to_owned(),
            )
        })?;
    let observed_reference = careers_boundary.get("stateReference");
    let blocker = careers_boundary.get("blocker");
    match careers {
        Some(index) => {
            index.verify_authoritative_digest()?;
            let reference = observed_reference
                .filter(|reference| !reference.is_null())
                .ok_or_else(|| {
                    PersistenceError::InvalidOrchestrationBoundary(
                        "season rollover checkpoint omits the carried Careers reference".to_owned(),
                    )
                })?;
            let exact = reference.get("domain").and_then(serde_json::Value::as_str)
                == Some("careers")
                && reference
                    .get("schemaVersion")
                    .and_then(serde_json::Value::as_u64)
                    == Some(u64::from(index.schema_version))
                && reference
                    .get("stateVersion")
                    .and_then(serde_json::Value::as_str)
                    == Some(index.simulation_version.as_str())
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
                    "season rollover checkpoint Careers reference is not exact".to_owned(),
                ));
            }
        }
        None => {
            if observed_reference.is_none_or(|reference| !reference.is_null())
                || blocker
                    .and_then(serde_json::Value::as_str)
                    .is_none_or(str::is_empty)
            {
                return Err(PersistenceError::InvalidOrchestrationBoundary(
                    "uninitialized Careers must remain explicitly blocked at rollover".to_owned(),
                ));
            }
        }
    }
    Ok(())
}

pub(super) fn validate_careers_journal(
    connection: &Connection,
    current: Option<&CareersAuthorityIndex>,
) -> Result<String, PersistenceError> {
    let mut statement = connection.prepare(
        "SELECT revision, request_id, operation, request_hash, previous_state_digest,
                state_digest, result_hash, replay_envelope_version, replay_payload_hash,
                replay_payload_json, projection_version, projection_hash, projection_json,
                orchestration_sequence, orchestration_digest, external_authorization_hash
         FROM careers_journal ORDER BY revision",
    )?;
    let rows = statement
        .query_map([], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, Option<String>>(4)?,
                row.get::<_, String>(5)?,
                row.get::<_, String>(6)?,
                row.get::<_, i64>(7)?,
                row.get::<_, String>(8)?,
                row.get::<_, String>(9)?,
                row.get::<_, i64>(10)?,
                row.get::<_, String>(11)?,
                row.get::<_, String>(12)?,
                row.get::<_, i64>(13)?,
                row.get::<_, String>(14)?,
                row.get::<_, String>(15)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    if current.is_none() {
        if rows.is_empty() {
            return Ok(blake3::hash(b"cbb-dynasty/careers-empty-journal/v1")
                .to_hex()
                .to_string());
        }
        return Err(PersistenceError::CareersDigestMismatch);
    }
    let current = current.ok_or(PersistenceError::CareersDigestMismatch)?;
    if rows.is_empty()
        || rows.len()
            != usize::try_from(current.revision.saturating_add(1))
                .map_err(|_| PersistenceError::CareersDigestMismatch)?
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    let mut previous_digest: Option<String> = None;
    let mut audit = Vec::with_capacity(rows.len());
    for row in rows {
        let (
            revision,
            request_id,
            operation,
            request_hash,
            stored_previous,
            state_digest,
            result_hash,
            replay_version,
            replay_payload_hash,
            replay_payload_json,
            projection_version,
            projection_hash,
            projection_json,
            orchestration_sequence,
            orchestration_digest,
            external_authorization_hash,
        ) = row;
        let revision =
            u64::try_from(revision).map_err(|_| PersistenceError::CareersDigestMismatch)?;
        validate_careers_request(&request_id, &operation, &request_hash)?;
        validate_careers_digest(&state_digest)?;
        validate_careers_digest(&result_hash)?;
        validate_careers_digest(&orchestration_digest)?;
        validate_careers_digest(&external_authorization_hash)?;
        let previous_link_is_valid = if revision == 0 {
            operation == "initialize" && stored_previous.is_none()
                || operation == "season-rollover" && stored_previous.is_some()
        } else {
            stored_previous == previous_digest
        };
        if revision != u64::try_from(audit.len()).unwrap_or(u64::MAX)
            || !previous_link_is_valid
            || replay_version != i64::from(CAREERS_REPLAY_ENVELOPE_VERSION)
            || projection_version != i64::from(CAREERS_PROJECTION_VERSION)
            || replay_payload_hash != careers_payload_hash(&replay_payload_json)
            || projection_hash != careers_payload_hash(&projection_json)
        {
            return Err(PersistenceError::CareersDigestMismatch);
        }
        let replay_envelope: CareersReplayEnvelope = serde_json::from_str(&replay_payload_json)?;
        let result_json = decode_replay_envelope(&replay_envelope)?;
        if careers_result_hash(&result_json) != result_hash {
            return Err(PersistenceError::CareersDigestMismatch);
        }
        let projection: CareersJournalProjection = serde_json::from_str(&projection_json)?;
        if projection.request_id != request_id
            || projection.operation != operation
            || projection.request_hash != request_hash
            || projection.careers_revision != revision
            || projection.careers_digest != state_digest
            || projection.orchestration_sequence
                != u64::try_from(orchestration_sequence)
                    .map_err(|_| PersistenceError::CareersDigestMismatch)?
            || projection.orchestration_digest != orchestration_digest
            || projection.external_authorization_hash != external_authorization_hash
        {
            return Err(PersistenceError::CareersDigestMismatch);
        }
        if revision == 0 {
            let replay: CareersReplayResult = serde_json::from_str(&result_json)?;
            let CareersReplayResult::Initialization {
                index: replay_index,
                checkpoint: replay_checkpoint,
            } = replay
            else {
                return Err(PersistenceError::CareersDigestMismatch);
            };
            if !matches!(operation.as_str(), "initialize" | "season-rollover")
                || replay_index.authoritative_digest != state_digest
                || replay_checkpoint.sequence != projection.orchestration_sequence
                || replay_checkpoint.checkpoint_digest != orchestration_digest
            {
                return Err(PersistenceError::CareersDigestMismatch);
            }
            hydrate_careers_replay_checkpoint(connection, &replay_checkpoint)?;
        } else {
            let replay: CareersReplayResult = serde_json::from_str(&result_json)?;
            match replay {
                CareersReplayResult::PlayerMutation {
                    index,
                    player,
                    player_revision: _,
                    player_digest,
                    result: _,
                    checkpoint,
                } => {
                    validate_careers_index(&index)?;
                    if player_digest
                        != player_career_digest(&player).map_err(|error| {
                            PersistenceError::InvalidCareersState(error.to_string())
                        })?
                        || !is_careers_player_mutation_operation(&operation)
                        || index.revision != revision
                        || index.authoritative_digest != state_digest
                        || checkpoint.sequence != projection.orchestration_sequence
                        || checkpoint.checkpoint_digest != orchestration_digest
                    {
                        return Err(PersistenceError::CareersDigestMismatch);
                    }
                    hydrate_careers_replay_checkpoint(connection, &checkpoint)?;
                }
                CareersReplayResult::ClockAdvance { index, checkpoint } => {
                    validate_careers_index(&index)?;
                    if operation != CALENDAR_ADVANCE_OPERATION
                        || index.revision != revision
                        || index.authoritative_digest != state_digest
                        || checkpoint.sequence != projection.orchestration_sequence
                        || checkpoint.checkpoint_digest != orchestration_digest
                    {
                        return Err(PersistenceError::CareersDigestMismatch);
                    }
                    hydrate_careers_replay_checkpoint(connection, &checkpoint)?;
                }
                CareersReplayResult::Initialization { .. } => {
                    return Err(PersistenceError::CareersDigestMismatch);
                }
            }
        }
        audit.push((
            revision,
            request_id,
            operation,
            request_hash,
            stored_previous.clone(),
            state_digest.clone(),
            result_hash,
            orchestration_digest,
        ));
        previous_digest = Some(state_digest);
    }
    if previous_digest.as_deref() != Some(current.authoritative_digest.as_str()) {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    let bytes = serde_json::to_vec(&("cbb-dynasty/careers-journal-audit/v1", audit))?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

fn load_and_validate_program_history(
    connection: &Connection,
    program_id: &str,
    player_ids: &std::collections::BTreeSet<String>,
    program_ids: &std::collections::BTreeSet<String>,
) -> Result<Vec<CareerHistoryRecord>, PersistenceError> {
    let mut statement = connection.prepare(
        "SELECT sequence, player_id, counterparty_program_id, event_digest,
                payload_hash, payload_json
         FROM careers_program_history WHERE program_id = ?1 ORDER BY sequence",
    )?;
    let rows = statement
        .query_map([program_id], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, Option<String>>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, String>(5)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let mut history = Vec::with_capacity(rows.len());
    for row in rows {
        let (sequence, player_id, counterparty, event_digest, payload_hash, payload_json) = row;
        let sequence =
            u32::try_from(sequence).map_err(|_| PersistenceError::CareersDigestMismatch)?;
        let event: CareerHistoryRecord = serde_json::from_str(&payload_json)?;
        if usize::try_from(sequence).ok() != Some(history.len())
            || event.sequence != sequence
            || event.program_id != program_id
            || event.player_id != player_id
            || event.counterparty_program_id != counterparty
            || !player_ids.contains(&player_id)
            || counterparty
                .as_ref()
                .is_some_and(|id| !program_ids.contains(id))
            || payload_hash != careers_payload_hash(&payload_json)
            || event_digest != careers_event_digest(program_id, sequence, &payload_json)
        {
            return Err(PersistenceError::CareersDigestMismatch);
        }
        history.push(event);
    }
    Ok(history)
}

fn validate_actual_buckets(
    connection: &Connection,
    kind: &str,
    buckets: &[Vec<(String, String)>],
    expected_top_root: &str,
) -> Result<(), PersistenceError> {
    for (bucket, leaves) in buckets.iter().enumerate() {
        let bucket = u16::try_from(bucket).map_err(|_| PersistenceError::CareersDigestMismatch)?;
        let stored = connection
            .query_row(
                "SELECT leaf_count, root_digest FROM careers_merkle_bucket
                 WHERE shard_kind = ?1 AND bucket = ?2",
                params![kind, i64::from(bucket)],
                |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
            )
            .optional()?
            .ok_or(PersistenceError::CareersDigestMismatch)?;
        if stored.0
            != i64::try_from(leaves.len()).map_err(|_| PersistenceError::CareersDigestMismatch)?
            || stored.1 != bucket_root(kind, bucket, leaves)
        {
            return Err(PersistenceError::CareersDigestMismatch);
        }
    }
    if top_root(kind, buckets) != expected_top_root {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    Ok(())
}

fn validate_bucket_index_roots(
    connection: &Connection,
    index: &CareersAuthorityIndex,
) -> Result<(), PersistenceError> {
    let mut roots = BTreeMap::<String, Vec<(u16, u32, String)>>::new();
    let mut statement = connection.prepare(
        "SELECT shard_kind, bucket, leaf_count, root_digest
         FROM careers_merkle_bucket ORDER BY shard_kind, bucket",
    )?;
    let rows = statement.query_map([], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, i64>(1)?,
            row.get::<_, i64>(2)?,
            row.get::<_, String>(3)?,
        ))
    })?;
    for row in rows {
        let (kind, bucket, leaf_count, root) = row?;
        let bucket = u16::try_from(bucket).map_err(|_| PersistenceError::CareersDigestMismatch)?;
        let leaf_count =
            u32::try_from(leaf_count).map_err(|_| PersistenceError::CareersDigestMismatch)?;
        if bucket >= CAREERS_BUCKET_COUNT {
            return Err(PersistenceError::CareersDigestMismatch);
        }
        validate_careers_digest(&root)?;
        roots
            .entry(kind)
            .or_default()
            .push((bucket, leaf_count, root));
    }
    for (kind, expected_root, expected_count) in [
        ("player", &index.player_root_digest, index.player_count),
        ("program", &index.program_root_digest, index.program_count),
    ] {
        let rows = roots
            .get(kind)
            .ok_or(PersistenceError::CareersDigestMismatch)?;
        if rows.len() != usize::from(CAREERS_BUCKET_COUNT)
            || rows
                .iter()
                .enumerate()
                .any(|(position, row)| usize::from(row.0) != position)
            || rows
                .iter()
                .map(|row| row.1)
                .try_fold(0_u32, u32::checked_add)
                != Some(expected_count)
            || top_root_from_rows(kind, rows) != *expected_root
        {
            return Err(PersistenceError::CareersDigestMismatch);
        }
    }
    Ok(())
}

fn validate_player_bucket(
    connection: &Connection,
    bucket: u16,
    index: &CareersAuthorityIndex,
) -> Result<(), PersistenceError> {
    let mut statement = connection.prepare(
        "SELECT player_id, player_revision, authoritative_digest
         FROM careers_player_state WHERE bucket = ?1 ORDER BY player_id",
    )?;
    let rows = statement
        .query_map([i64::from(bucket)], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, String>(2)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let leaves = rows
        .into_iter()
        .map(|(id, revision, digest)| {
            let revision =
                u64::try_from(revision).map_err(|_| PersistenceError::CareersDigestMismatch)?;
            validate_careers_digest(&digest)?;
            let leaf_digest = shard_leaf_digest("player", &id, revision, &digest);
            Ok((id, leaf_digest))
        })
        .collect::<Result<Vec<_>, PersistenceError>>()?;
    let stored = connection
        .query_row(
            "SELECT leaf_count, root_digest FROM careers_merkle_bucket
             WHERE shard_kind = 'player' AND bucket = ?1",
            [i64::from(bucket)],
            |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
        )
        .optional()?
        .ok_or(PersistenceError::CareersDigestMismatch)?;
    if stored.0
        != i64::try_from(leaves.len()).map_err(|_| PersistenceError::CareersDigestMismatch)?
        || stored.1 != bucket_root("player", bucket, &leaves)
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    validate_bucket_index_roots(connection, index)
}

fn identity_registry_digest(authority: &CareersState) -> Result<String, PersistenceError> {
    let context = authority
        .production_context
        .as_ref()
        .ok_or(PersistenceError::CareersDigestMismatch)?;
    identity_registry_digest_from_parts(
        context,
        authority.players.keys(),
        authority.program_history.keys(),
    )
}

fn identity_registry_digest_from_parts<'a>(
    context: &CareersProductionContext,
    player_ids: impl Iterator<Item = &'a String>,
    program_ids: impl Iterator<Item = &'a String>,
) -> Result<String, PersistenceError> {
    let player_ids = player_ids.collect::<Vec<_>>();
    let program_ids = program_ids.collect::<Vec<_>>();
    let bytes = serde_json::to_vec(&(
        "cbb-dynasty/careers-identity-registry/v1",
        &context.source_save_id,
        &context.season_id,
        &context.controlled_coach_id,
        player_ids,
        program_ids,
    ))?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

fn careers_history_digest(history: &[CareerHistoryRecord]) -> Result<String, PersistenceError> {
    let bytes = serde_json::to_vec(&("cbb-dynasty/careers-program-history/v1", history))?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

fn careers_index_digest(index: &CareersAuthorityIndex) -> Result<String, PersistenceError> {
    let mut canonical = index.clone();
    canonical.authoritative_digest.clear();
    let bytes = serde_json::to_vec(&("cbb-dynasty/careers-sharded-index/v1", canonical))?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

fn careers_player_digest(player_id: &str, revision: u64, payload: &str) -> String {
    domain_hash(
        b"cbb-dynasty/careers-player-row/v1\0",
        &[
            player_id.as_bytes(),
            &revision.to_le_bytes(),
            payload.as_bytes(),
        ],
    )
}

fn careers_program_digest(program_id: &str, revision: u64, payload: &str) -> String {
    domain_hash(
        b"cbb-dynasty/careers-program-row/v1\0",
        &[
            program_id.as_bytes(),
            &revision.to_le_bytes(),
            payload.as_bytes(),
        ],
    )
}

fn careers_event_digest(program_id: &str, sequence: u32, payload: &str) -> String {
    domain_hash(
        b"cbb-dynasty/careers-program-event/v1\0",
        &[
            program_id.as_bytes(),
            &sequence.to_le_bytes(),
            payload.as_bytes(),
        ],
    )
}

fn shard_leaf_digest(kind: &str, id: &str, revision: u64, row_digest: &str) -> String {
    domain_hash(
        b"cbb-dynasty/careers-shard-leaf/v1\0",
        &[
            kind.as_bytes(),
            id.as_bytes(),
            &revision.to_le_bytes(),
            row_digest.as_bytes(),
        ],
    )
}

fn bucket_for_id(id: &str) -> u16 {
    let digest = blake3::hash(id.as_bytes());
    u16::from(digest.as_bytes()[0])
}

fn bucket_root(kind: &str, bucket: u16, leaves: &[(String, String)]) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-dynasty/careers-shard-bucket/v1\0");
    hasher.update(kind.as_bytes());
    hasher.update(&bucket.to_le_bytes());
    for (id, digest) in leaves {
        hasher.update(&(id.len() as u64).to_le_bytes());
        hasher.update(id.as_bytes());
        hasher.update(digest.as_bytes());
    }
    hasher.finalize().to_hex().to_string()
}

fn top_root(kind: &str, buckets: &[Vec<(String, String)>]) -> String {
    let rows = buckets
        .iter()
        .enumerate()
        .map(|(bucket, leaves)| {
            (
                u16::try_from(bucket).unwrap_or(u16::MAX),
                u32::try_from(leaves.len()).unwrap_or(u32::MAX),
                bucket_root(kind, u16::try_from(bucket).unwrap_or(u16::MAX), leaves),
            )
        })
        .collect::<Vec<_>>();
    top_root_from_rows(kind, &rows)
}

fn top_root_from_rows(kind: &str, rows: &[(u16, u32, String)]) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-dynasty/careers-shard-top/v1\0");
    hasher.update(kind.as_bytes());
    for (bucket, leaf_count, digest) in rows {
        hasher.update(&bucket.to_le_bytes());
        hasher.update(&leaf_count.to_le_bytes());
        hasher.update(digest.as_bytes());
    }
    hasher.finalize().to_hex().to_string()
}

fn encode_replay_envelope(bytes: &[u8]) -> Result<CareersReplayEnvelope, PersistenceError> {
    if bytes.len() > MAX_CAREERS_REPLAY_UNCOMPRESSED_BYTES {
        return Err(PersistenceError::InvalidCareersState(
            "Careers replay result exceeds the uncompressed bound".to_owned(),
        ));
    }
    let stored = zstd::bulk::compress(bytes, CAREERS_REPLAY_COMPRESSION_LEVEL)
        .map_err(|error| PersistenceError::InvalidCareersState(error.to_string()))?;
    if stored.len() > MAX_CAREERS_REPLAY_STORED_BYTES {
        return Err(PersistenceError::InvalidCareersState(
            "Careers replay result exceeds the stored bound".to_owned(),
        ));
    }
    Ok(CareersReplayEnvelope {
        envelope_version: CAREERS_REPLAY_ENVELOPE_VERSION,
        codec: CAREERS_REPLAY_CODEC.to_owned(),
        codec_version: CAREERS_REPLAY_CODEC_VERSION.to_owned(),
        uncompressed_length: u32::try_from(bytes.len()).map_err(|_| {
            PersistenceError::InvalidCareersState("Careers replay length exceeds u32".to_owned())
        })?,
        uncompressed_hash: domain_hash(b"cbb-dynasty/careers-replay-canonical/v1\0", &[bytes]),
        stored_length: u32::try_from(stored.len()).map_err(|_| {
            PersistenceError::InvalidCareersState(
                "Careers stored replay length exceeds u32".to_owned(),
            )
        })?,
        stored_hash: domain_hash(
            b"cbb-dynasty/careers-replay-zstd/v1\0",
            &[stored.as_slice()],
        ),
        data: BASE64_STANDARD.encode(stored),
    })
}

fn decode_replay_envelope(envelope: &CareersReplayEnvelope) -> Result<String, PersistenceError> {
    if envelope.envelope_version != CAREERS_REPLAY_ENVELOPE_VERSION
        || envelope.codec != CAREERS_REPLAY_CODEC
        || envelope.codec_version != CAREERS_REPLAY_CODEC_VERSION
        || usize::try_from(envelope.uncompressed_length)
            .ok()
            .is_none_or(|length| length > MAX_CAREERS_REPLAY_UNCOMPRESSED_BYTES)
        || usize::try_from(envelope.stored_length)
            .ok()
            .is_none_or(|length| length > MAX_CAREERS_REPLAY_STORED_BYTES)
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    let stored = BASE64_STANDARD
        .decode(&envelope.data)
        .map_err(|_| PersistenceError::CareersDigestMismatch)?;
    if stored.len()
        != usize::try_from(envelope.stored_length)
            .map_err(|_| PersistenceError::CareersDigestMismatch)?
        || domain_hash(
            b"cbb-dynasty/careers-replay-zstd/v1\0",
            &[stored.as_slice()],
        ) != envelope.stored_hash
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    let bytes = zstd::bulk::decompress(
        &stored,
        usize::try_from(envelope.uncompressed_length)
            .map_err(|_| PersistenceError::CareersDigestMismatch)?,
    )
    .map_err(|_| PersistenceError::CareersDigestMismatch)?;
    if bytes.len()
        != usize::try_from(envelope.uncompressed_length)
            .map_err(|_| PersistenceError::CareersDigestMismatch)?
        || domain_hash(
            b"cbb-dynasty/careers-replay-canonical/v1\0",
            &[bytes.as_slice()],
        ) != envelope.uncompressed_hash
    {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    String::from_utf8(bytes).map_err(|_| PersistenceError::CareersDigestMismatch)
}

fn validate_careers_request(
    request_id: &str,
    operation: &str,
    request_hash: &str,
) -> Result<(), PersistenceError> {
    validate_careers_identifier(request_id)?;
    if operation.is_empty()
        || operation.len() > 64
        || !operation
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
    {
        return Err(PersistenceError::InvalidCareersState(
            "Careers operation is invalid".to_owned(),
        ));
    }
    validate_careers_digest(request_hash)
}

fn validate_careers_identifier(value: &str) -> Result<(), PersistenceError> {
    if value.is_empty()
        || value.len() > 128
        || !value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b':'))
    {
        return Err(PersistenceError::InvalidCareersState(
            "Careers identifier is invalid".to_owned(),
        ));
    }
    Ok(())
}

fn validate_careers_digest(value: &str) -> Result<(), PersistenceError> {
    if value.len() != 64 || !value.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err(PersistenceError::CareersDigestMismatch);
    }
    Ok(())
}

fn careers_payload_hash(payload: &str) -> String {
    domain_hash(b"cbb-dynasty/careers-payload/v1\0", &[payload.as_bytes()])
}

fn careers_result_hash(payload: &str) -> String {
    domain_hash(
        b"cbb-dynasty/careers-command-result/v1\0",
        &[payload.as_bytes()],
    )
}

fn careers_external_authorization_hash(refs: &[&str]) -> String {
    domain_hash(
        b"cbb-dynasty/careers-external-authorization/v1\0",
        &refs
            .iter()
            .map(|value| value.as_bytes())
            .collect::<Vec<_>>(),
    )
}

fn domain_hash(domain: &[u8], parts: &[&[u8]]) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(domain);
    for part in parts {
        hasher.update(&(part.len() as u64).to_le_bytes());
        hasher.update(part);
    }
    hasher.finalize().to_hex().to_string()
}

fn sqlite_careers_revision(revision: u64) -> Result<i64, PersistenceError> {
    i64::try_from(revision).map_err(|_| {
        PersistenceError::InvalidCareersState(
            "Careers revision exceeds SQLite integer range".to_owned(),
        )
    })
}

fn authority_mode_text(mode: CareersAuthorityMode) -> &'static str {
    match mode {
        CareersAuthorityMode::Program => "program",
        CareersAuthorityMode::CoachCareer => "coach-career",
    }
}

#[cfg(test)]
mod tests {
    use rusqlite::Connection;
    use sim_careers::{
        CareersAuthorityMode, FinancialTermsQuote, PortalContact, PortalIntent, PortalOffer,
        RetentionActionKind, RetentionProposal, ReturnClearanceQuote, canonical_draft_inputs,
        initialize_production_careers,
    };

    use super::*;

    struct CareersTestSave {
        _directory: tempfile::TempDir,
        path: std::path::PathBuf,
        store: SaveStore,
        world: WorldSnapshot,
        basketball: BasketballSnapshot,
        root_checkpoint: OrchestrationCheckpointRecord,
    }

    fn test_save(seed: u64) -> CareersTestSave {
        let directory = tempfile::tempdir().expect("temporary save");
        let path = directory.path().join("careers-v11.sqlite");
        let mut store = SaveStore::open(&path).expect("open schema-v11 save");
        let world = store
            .create_generated_world(seed, 2026)
            .expect("generated world");
        let basketball = store
            .load_basketball_snapshot()
            .expect("load basketball")
            .expect("basketball");
        let season = store
            .load_season_snapshot()
            .expect("load season")
            .expect("season");
        let root_checkpoint = checkpoint(&world, &season, 0, None, "careers-root");
        store
            .initialize_orchestration_checkpoint(root_checkpoint.clone())
            .expect("initialize orchestration");
        CareersTestSave {
            _directory: directory,
            path,
            store,
            world,
            basketball,
            root_checkpoint,
        }
    }

    fn checkpoint(
        world: &WorldSnapshot,
        season: &SeasonSnapshot,
        sequence: u64,
        previous: Option<&str>,
        request_id: &str,
    ) -> OrchestrationCheckpointRecord {
        let world_digest = authoritative_world_digest(world).expect("world digest");
        let season_digest = season_snapshot_digest(season, world).expect("season digest");
        let checkpoint_digest = domain_hash(
            b"cbb-dynasty/careers-test-checkpoint/v1\0",
            &[
                request_id.as_bytes(),
                &sequence.to_le_bytes(),
                previous.unwrap_or_default().as_bytes(),
                world_digest.as_bytes(),
                season_digest.as_bytes(),
            ],
        );
        let payload_json = serde_json::json!({
            "schemaVersion": 1,
            "engineVersion": "careers-test",
            "sequence": sequence,
            "previousCheckpointDigest": previous,
            "domainBoundaries": [],
            "sourceWorldRevision": world.revision,
            "sourceSeasonRevision": season.revision,
            "sourceWorldDigest": world_digest,
            "sourceSeasonDigest": season_digest,
            "authoritativeDigest": checkpoint_digest,
        })
        .to_string();
        OrchestrationCheckpointRecord {
            boundary_schema_version: 1,
            engine_version: "careers-test".to_owned(),
            sequence,
            request_id: request_id.to_owned(),
            world_revision: world.revision,
            season_revision: season.revision,
            world_digest,
            season_digest,
            previous_checkpoint_digest: previous.map(str::to_owned),
            checkpoint_digest,
            payload_json,
        }
    }

    fn next_checkpoint(
        previous: &OrchestrationCheckpointRecord,
        request_id: &str,
    ) -> OrchestrationCheckpointRecord {
        let sequence = previous.sequence.saturating_add(1);
        let checkpoint_digest = domain_hash(
            b"cbb-dynasty/careers-test-checkpoint/v1\0",
            &[
                request_id.as_bytes(),
                &sequence.to_le_bytes(),
                previous.checkpoint_digest.as_bytes(),
                previous.world_digest.as_bytes(),
                previous.season_digest.as_bytes(),
            ],
        );
        let payload_json = serde_json::json!({
            "schemaVersion": previous.boundary_schema_version,
            "engineVersion": previous.engine_version,
            "sequence": sequence,
            "previousCheckpointDigest": previous.checkpoint_digest,
            "domainBoundaries": [],
            "sourceWorldRevision": previous.world_revision,
            "sourceSeasonRevision": previous.season_revision,
            "sourceWorldDigest": previous.world_digest,
            "sourceSeasonDigest": previous.season_digest,
            "authoritativeDigest": checkpoint_digest,
        })
        .to_string();
        OrchestrationCheckpointRecord {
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
            payload_json,
        }
    }

    fn initialize(
        fixture: &mut CareersTestSave,
        request_id: &str,
        request_hash: &str,
        mode: CareersAuthorityMode,
        cancelled: bool,
    ) -> Result<CareersPersistenceResult, PersistenceError> {
        let program_id = fixture.world.universe.programs[0].id.clone();
        let authority =
            initialize_production_careers(&fixture.world, &fixture.basketball, &program_id, mode)
                .expect("production Careers authority");
        let world = fixture.world.clone();
        let season = fixture
            .store
            .load_season_snapshot()
            .expect("load season")
            .expect("season");
        fixture.store.initialize_careers_with_orchestration(
            request_id,
            request_hash,
            &fixture.root_checkpoint.checkpoint_digest,
            authority,
            cancelled,
            move |_index, previous| {
                Ok(checkpoint(
                    &world,
                    &season,
                    previous.sequence.saturating_add(1),
                    Some(&previous.checkpoint_digest),
                    request_id,
                ))
            },
        )
    }

    fn authority_with_completed_archive(fixture: &CareersTestSave) -> CareersState {
        let program_id = fixture.world.universe.programs[0].id.clone();
        let mut authority = initialize_production_careers(
            &fixture.world,
            &fixture.basketball,
            &program_id,
            CareersAuthorityMode::Program,
        )
        .expect("production Careers authority");
        let source_state_digest = authority
            .authoritative_digest()
            .expect("pre-archive authority digest");
        let active_year = authority
            .production_context
            .as_ref()
            .expect("production context")
            .season_year;
        for season_year in [active_year.saturating_sub(2), active_year.saturating_sub(1)] {
            let mut archive = CareersCompletedSeasonArchive {
                schema_version: CAREERS_SCHEMA_VERSION,
                season_id: format!("completed-{season_year}"),
                season_year,
                completed_day: authority.day,
                calendar: authority.calendar.clone(),
                source_world_revision: authority
                    .production_context
                    .as_ref()
                    .expect("production context")
                    .source_world_revision
                    .saturating_sub(1),
                source_basketball_revision: authority
                    .production_context
                    .as_ref()
                    .expect("production context")
                    .source_basketball_revision
                    .saturating_sub(1),
                source_state_digest: source_state_digest.clone(),
                players: authority.players.clone(),
                program_history: authority.program_history.clone(),
                archive_digest: String::new(),
            };
            archive.archive_digest =
                completed_season_archive_digest(&archive).expect("completed archive digest");
            authority.completed_season_archives.push(archive);
        }
        authority.validate().expect("authority with archive");
        authority
    }

    #[allow(clippy::too_many_arguments)]
    fn mutate_mock_draft(
        fixture: &mut CareersTestSave,
        request_id: &str,
        request_hash: &str,
        index: &CareersAuthorityIndex,
        player: &CareersLoadedPlayer,
        expected_checkpoint_digest: &str,
        evaluation_id: &str,
        cancelled: bool,
    ) -> Result<CareersPersistenceResult, PersistenceError> {
        fixture.store.mutate_careers_mock_draft_with_orchestration(
            request_id,
            request_hash,
            index.revision,
            &index.authoritative_digest,
            player.player_revision,
            &player.player_digest,
            expected_checkpoint_digest,
            index.day,
            CareersAction::UpdateMockDraft {
                action_id: request_id.to_owned(),
                player_id: player.player.player_id.clone(),
                evaluation_id: evaluation_id.to_owned(),
                inputs: canonical_draft_inputs(),
            },
            cancelled,
            move |_index, previous| Ok(next_checkpoint(previous, request_id)),
        )
    }

    fn bucket_roots(connection: &Connection, shard_kind: &str) -> Vec<(i64, i64, String)> {
        let mut statement = connection
            .prepare(
                "SELECT bucket, leaf_count, root_digest
                 FROM careers_merkle_bucket
                 WHERE shard_kind = ?1 ORDER BY bucket",
            )
            .expect("prepare bucket root query");
        statement
            .query_map([shard_kind], |row| {
                Ok((row.get(0)?, row.get(1)?, row.get(2)?))
            })
            .expect("query bucket roots")
            .collect::<Result<Vec<_>, _>>()
            .expect("collect bucket roots")
    }

    fn program_rows(connection: &Connection) -> Vec<(String, i64, String)> {
        let mut statement = connection
            .prepare(
                "SELECT program_id, program_revision, authoritative_digest
                 FROM careers_program_state ORDER BY program_id",
            )
            .expect("prepare program rows");
        statement
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
            .expect("query program rows")
            .collect::<Result<Vec<_>, _>>()
            .expect("collect program rows")
    }

    fn blocked_actions(player: &PlayerCareer) -> Vec<CareersAction> {
        let quote = FinancialTermsQuote {
            schema_version: CAREERS_SCHEMA_VERSION,
            source_quote_id: "blocked-quote".to_owned(),
            institutional_guarantee: 100,
            collective_guarantee: 100,
            estimated_endorsement_opportunity: 100,
            required_old_program_buyout: 0,
            term_years: 1,
            valid_through_day: 1,
        };
        let current_program_id = player
            .current_program_id
            .clone()
            .expect("production player has a current program");
        let contact = PortalContact {
            program_id: current_program_id.clone(),
            contacted_day: 1,
            coach_relationship: 500,
            role_fit: 500,
            system_fit: 500,
            location_fit: 500,
            winning_outlook: 500,
        };
        let offer = PortalOffer {
            schema_version: CAREERS_SCHEMA_VERSION,
            id: "blocked-offer".to_owned(),
            program_id: current_program_id.clone(),
            player_id: player.player_id.clone(),
            quoted_terms: quote.clone(),
            expected_role: "rotation".to_owned(),
            role_fit: 500,
            system_fit: 500,
            relationship_fit: 500,
            explanation: Vec::new(),
        };
        let clearance = ReturnClearanceQuote {
            schema_version: CAREERS_SCHEMA_VERSION,
            source_quote_id: "blocked-clearance".to_owned(),
            original_program_id: player.original_program_id.clone(),
            roster_place_available: true,
            agreement_status_resolved: true,
            relationship_viability: 500,
            valid_through_day: 1,
        };
        vec![
            CareersAction::AddPlayer {
                action_id: "blocked-add".to_owned(),
                player: player.clone(),
            },
            CareersAction::AdvanceToDay {
                action_id: "blocked-advance".to_owned(),
                day: 1,
            },
            CareersAction::ApplyRetention {
                action_id: "blocked-retention".to_owned(),
                player_id: player.player_id.clone(),
                program_id: current_program_id,
                proposal: RetentionProposal {
                    kind: RetentionActionKind::DiscussRolePath,
                    quality: 500,
                    attention_cost: 1,
                    quoted_terms: None,
                    market_reference_guarantee: None,
                },
            },
            CareersAction::ResolvePortalChoice {
                action_id: "blocked-choice".to_owned(),
                player_id: player.player_id.clone(),
            },
            CareersAction::EnterPortal {
                action_id: "blocked-enter".to_owned(),
                player_id: player.player_id.clone(),
                intent: PortalIntent::ExploreWithReturnPossible,
            },
            CareersAction::MakeContactable {
                action_id: "blocked-contactable".to_owned(),
                player_id: player.player_id.clone(),
            },
            CareersAction::RegisterPortalContact {
                action_id: "blocked-contact".to_owned(),
                player_id: player.player_id.clone(),
                contact,
            },
            CareersAction::SubmitPortalOffer {
                action_id: "blocked-offer".to_owned(),
                player_id: player.player_id.clone(),
                offer,
            },
            CareersAction::CommitToPortalOffer {
                action_id: "blocked-commit".to_owned(),
                player_id: player.player_id.clone(),
                offer_id: "blocked-offer".to_owned(),
            },
            CareersAction::ReturnToOriginalProgram {
                action_id: "blocked-return".to_owned(),
                player_id: player.player_id.clone(),
                clearance,
            },
            CareersAction::EnrollAtNewProgram {
                action_id: "blocked-enroll".to_owned(),
                player_id: player.player_id.clone(),
            },
            CareersAction::DeclareForDraft {
                action_id: "blocked-declare".to_owned(),
                player_id: player.player_id.clone(),
                preserve_eligibility: true,
            },
            CareersAction::WithdrawFromDraft {
                action_id: "blocked-withdraw".to_owned(),
                player_id: player.player_id.clone(),
            },
            CareersAction::FinalizeDraftDeclaration {
                action_id: "blocked-finalize".to_owned(),
                player_id: player.player_id.clone(),
            },
            CareersAction::ResolveDraftOutcome {
                action_id: "blocked-outcome".to_owned(),
                player_id: player.player_id.clone(),
            },
        ]
    }

    #[test]
    fn current_schema_read_only_entry_and_migration_preserve_v10_state() {
        let mut fixture = test_save(44);
        assert!(
            fixture
                .store
                .load_careers_index()
                .expect("read-only Careers entry")
                .is_none()
        );
        assert_eq!(
            fixture
                .store
                .connection
                .query_row("SELECT count(*) FROM careers_state", [], |row| {
                    row.get::<_, i64>(0)
                })
                .expect("Careers state count"),
            0
        );
        drop(fixture.store);

        let connection = Connection::open(&fixture.path).expect("open downgrade fixture");
        connection
            .execute_batch(
                "DROP TABLE game_plan_override_journal;
                 DROP TABLE game_plan_overrides;
                 DROP TABLE league_memory_events;
                 DROP TABLE league_memory_journal;
                 DROP TABLE league_memory_state;
                 DROP TABLE careers_completed_season_archive;
                 DROP TABLE postseason_progress_journal;
                 DROP TABLE postseason_progress;
                 DROP TABLE programs_journal;
                 DROP TABLE programs_season_evaluation;
                 DROP TABLE programs_merkle_bucket;
                 DROP TABLE programs_security_state;
                 DROP TABLE programs_job_offer_state;
                 DROP TABLE programs_contract_state;
                 DROP TABLE programs_coach_state;
                 DROP TABLE programs_program_state;
                 DROP TABLE programs_state;
                 DROP TABLE careers_journal;
                 DROP TABLE careers_merkle_bucket;
                 DROP TABLE careers_program_history;
                 DROP TABLE careers_program_state;
                 DROP TABLE careers_player_state;
                 DROP TABLE careers_state;
                 DROP TABLE archived_detailed_game_results;
                 DROP TABLE archived_game_results;
                 DROP TABLE archived_season_game_context;
                 DROP TABLE dynasty_control;
                 DROP TABLE postseason_history;
                 DROP TABLE game_plan_journal;
                 DROP TABLE game_plans;
                 DROP TABLE live_game_session_checkpoint;
                 DELETE FROM schema_migrations WHERE version IN (11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21);
                 UPDATE save_metadata SET schema_version = 10 WHERE singleton = 1;
                 PRAGMA user_version = 10;",
            )
            .expect("downgrade schema fixture to v10");
        drop(connection);

        fixture.store = SaveStore::open(&fixture.path).expect("migrate v10 to current schema");
        assert_eq!(
            SaveStore::inspect_schema_version(&fixture.path).expect("schema version"),
            SAVE_SCHEMA_VERSION
        );
        assert!(
            fixture
                .store
                .load_basketball_snapshot()
                .expect("preserved basketball")
                .is_some()
        );
        assert!(
            fixture
                .store
                .load_careers_index()
                .expect("empty Careers after migration")
                .is_none()
        );
        for table in [
            "development_state",
            "development_program_state",
            "development_journal",
            "careers_state",
            "careers_player_state",
            "careers_program_state",
            "careers_program_history",
            "careers_merkle_bucket",
            "careers_journal",
            "careers_completed_season_archive",
        ] {
            assert!(
                fixture
                    .store
                    .connection
                    .query_row(
                        "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?1",
                        [table],
                        |_| Ok(()),
                    )
                    .optional()
                    .expect("schema lookup")
                    .is_some(),
                "current-schema migration must preserve/create {table}"
            );
        }
    }

    #[test]
    fn completed_season_archive_is_compact_sealed_and_survives_relaunch() {
        let mut fixture = test_save(1701);
        let authority = authority_with_completed_archive(&fixture);
        let expected = authority.clone();
        let world = fixture.world.clone();
        let season = fixture
            .store
            .load_season_snapshot()
            .expect("load season")
            .expect("season");
        fixture
            .store
            .initialize_careers_with_orchestration(
                "careers-archive-init",
                &"a".repeat(64),
                &fixture.root_checkpoint.checkpoint_digest,
                authority,
                false,
                move |_index, previous| {
                    Ok(checkpoint(
                        &world,
                        &season,
                        previous.sequence.saturating_add(1),
                        Some(&previous.checkpoint_digest),
                        "careers-archive-init",
                    ))
                },
            )
            .expect("persist Careers authority with archive");

        let (index_mentions_archive, uncompressed_length, stored_length) = fixture
            .store
            .connection
            .query_row(
                "SELECT
                    instr((SELECT payload_json FROM careers_state WHERE singleton = 1),
                          'completed_season_archives'),
                    uncompressed_length,
                    stored_length
                 FROM careers_completed_season_archive",
                [],
                |row| {
                    Ok((
                        row.get::<_, i64>(0)?,
                        row.get::<_, i64>(1)?,
                        row.get::<_, i64>(2)?,
                    ))
                },
            )
            .expect("archive storage projection");
        assert_eq!(index_mentions_archive, 0);
        assert!(uncompressed_length > stored_length);
        assert_eq!(
            fixture
                .store
                .load_careers_state()
                .expect("full Careers load"),
            Some(expected.clone())
        );
        let backup_digest =
            SaveStore::backup_authoritative_digest(&fixture.store.connection, SAVE_SCHEMA_VERSION)
                .expect("archive-covered backup digest");

        drop(fixture.store);
        fixture.store = SaveStore::open(&fixture.path).expect("reopen Careers archive save");
        assert_eq!(
            fixture
                .store
                .load_careers_state()
                .expect("relaunch full Careers load"),
            Some(expected)
        );
        assert_eq!(
            SaveStore::backup_authoritative_digest(&fixture.store.connection, SAVE_SCHEMA_VERSION,)
                .expect("relaunch backup digest"),
            backup_digest
        );

        fixture
            .store
            .connection
            .execute_batch(
                "SAVEPOINT careers_delete_one;
                 DELETE FROM careers_completed_season_archive
                 WHERE season_year = 2024;",
            )
            .expect("delete one archive row");
        assert!(fixture.store.load_careers_state().is_err());
        assert!(
            SaveStore::backup_authoritative_digest(&fixture.store.connection, SAVE_SCHEMA_VERSION,)
                .is_err()
        );
        fixture
            .store
            .connection
            .execute_batch("ROLLBACK TO careers_delete_one; RELEASE careers_delete_one;")
            .expect("restore one archive row");

        fixture
            .store
            .connection
            .execute_batch(
                "SAVEPOINT careers_delete_all;
                 DELETE FROM careers_completed_season_archive;",
            )
            .expect("delete every archive row");
        assert!(fixture.store.load_careers_state().is_err());
        fixture
            .store
            .connection
            .execute_batch("ROLLBACK TO careers_delete_all; RELEASE careers_delete_all;")
            .expect("restore all archive rows");

        fixture
            .store
            .connection
            .execute_batch(
                "SAVEPOINT careers_reorder;
                 UPDATE careers_completed_season_archive
                 SET season_year = 3000 WHERE season_year = 2024;
                 UPDATE careers_completed_season_archive
                 SET season_year = 2024 WHERE season_year = 2025;
                 UPDATE careers_completed_season_archive
                 SET season_year = 2025 WHERE season_year = 3000;",
            )
            .expect("reorder archive rows");
        assert!(fixture.store.load_careers_state().is_err());
        fixture
            .store
            .connection
            .execute_batch("ROLLBACK TO careers_reorder; RELEASE careers_reorder;")
            .expect("restore archive order");

        fixture
            .store
            .connection
            .execute(
                "UPDATE careers_completed_season_archive
                 SET payload_zstd = zeroblob(stored_length)",
                [],
            )
            .expect("tamper compressed archive");
        assert!(fixture.store.load_careers_state().is_err());
        assert!(
            SaveStore::backup_authoritative_digest(&fixture.store.connection, SAVE_SCHEMA_VERSION,)
                .is_err()
        );
    }

    #[test]
    fn schema_sixteen_migrates_to_an_empty_archive_store_without_losing_careers() {
        let mut fixture = test_save(1702);
        initialize(
            &mut fixture,
            "careers-schema-sixteen-init",
            &"b".repeat(64),
            CareersAuthorityMode::Program,
            false,
        )
        .expect("initialize Careers before downgrade");
        let expected = fixture
            .store
            .load_careers_state()
            .expect("load pre-downgrade Careers")
            .expect("Careers");
        drop(fixture.store);

        let connection = Connection::open(&fixture.path).expect("open schema downgrade");
        connection
            .execute_batch(
                "DROP TABLE game_plan_override_journal;
                 DROP TABLE game_plan_overrides;
                 DROP TABLE league_memory_events;
                 DROP TABLE league_memory_journal;
                 DROP TABLE league_memory_state;
                 DROP TABLE careers_completed_season_archive;
                 DROP TABLE live_game_session_checkpoint;
                 DELETE FROM schema_migrations WHERE version IN (17, 18, 19, 20, 21);
                 UPDATE save_metadata SET schema_version = 16 WHERE singleton = 1;
                 PRAGMA user_version = 16;",
            )
            .expect("downgrade to schema sixteen");
        SaveStore::verify_backup_schema(&connection, 16).expect("valid schema-sixteen backup");
        drop(connection);

        fixture.store = SaveStore::open(&fixture.path).expect("migrate schema sixteen");
        assert_eq!(
            SaveStore::inspect_schema_version(&fixture.path).expect("schema version"),
            SAVE_SCHEMA_VERSION
        );
        assert_eq!(
            fixture
                .store
                .connection
                .query_row(
                    "SELECT count(*) FROM careers_completed_season_archive",
                    [],
                    |row| row.get::<_, i64>(0),
                )
                .expect("archive row count"),
            0
        );
        assert_eq!(
            fixture
                .store
                .load_careers_state()
                .expect("migrated full Careers load"),
            Some(expected)
        );
        SaveStore::verify_backup_schema(&fixture.store.connection, SAVE_SCHEMA_VERSION)
            .expect("schema-seventeen backup whitelist");
    }

    #[test]
    fn sharded_initialization_load_replay_cancel_and_source_binding_are_exact() {
        let mut fixture = test_save(8675309);
        let request_hash = "a".repeat(64);
        let initialized = initialize(
            &mut fixture,
            "careers-init-program",
            &request_hash,
            CareersAuthorityMode::Program,
            false,
        )
        .expect("initialize sharded Careers");
        assert!(!initialized.idempotent_replay);
        assert_eq!(initialized.index.player_count, 4_732);
        assert_eq!(initialized.index.program_count, 364);
        assert_eq!(
            initialized.index.production_context.authority_mode,
            CareersAuthorityMode::Program
        );
        let index_payload: String = fixture
            .store
            .connection
            .query_row(
                "SELECT payload_json FROM careers_state WHERE singleton = 1",
                [],
                |row| row.get(0),
            )
            .expect("index payload");
        assert!(index_payload.len() < 8 * 1024);
        assert!(!index_payload.contains("\"players\""));
        let counts = fixture
            .store
            .connection
            .query_row(
                "SELECT
                    (SELECT count(*) FROM careers_player_state),
                    (SELECT count(*) FROM careers_program_state),
                    (SELECT count(*) FROM careers_merkle_bucket),
                    (SELECT count(*) FROM careers_journal)",
                [],
                |row| {
                    Ok((
                        row.get::<_, i64>(0)?,
                        row.get::<_, i64>(1)?,
                        row.get::<_, i64>(2)?,
                        row.get::<_, i64>(3)?,
                    ))
                },
            )
            .expect("shard counts");
        assert_eq!(counts, (4_732, 364, 512, 1));

        let player_id = fixture.basketball.players[0].id.to_string();
        let loaded = fixture
            .store
            .load_careers_player(&player_id)
            .expect("load player shard")
            .expect("player shard");
        assert_eq!(loaded.index, initialized.index);
        assert_eq!(loaded.player.player_id, player_id);

        let replay = initialize(
            &mut fixture,
            "careers-init-program",
            &request_hash,
            CareersAuthorityMode::Program,
            false,
        )
        .expect("exact initialization replay");
        assert!(replay.idempotent_replay);
        assert_eq!(replay.index, initialized.index);
        assert_eq!(replay.checkpoint, initialized.checkpoint);
        assert!(matches!(
            initialize(
                &mut fixture,
                "careers-init-program",
                &"b".repeat(64),
                CareersAuthorityMode::Program,
                false,
            ),
            Err(PersistenceError::CareersRequestConflict)
        ));

        let journal_count = fixture
            .store
            .connection
            .query_row("SELECT count(*) FROM careers_journal", [], |row| {
                row.get::<_, i64>(0)
            })
            .expect("journal count");
        assert_eq!(journal_count, 1);

        let mut cancelled_fixture = test_save(7);
        assert!(matches!(
            initialize(
                &mut cancelled_fixture,
                "careers-init-cancel",
                &"c".repeat(64),
                CareersAuthorityMode::CoachCareer,
                true,
            ),
            Err(PersistenceError::CareersCancelled)
        ));
        assert!(
            cancelled_fixture
                .store
                .load_careers_index()
                .expect("load after cancel")
                .is_none()
        );

        let program_id = cancelled_fixture.world.universe.programs[0].id.clone();
        let mut tampered = initialize_production_careers(
            &cancelled_fixture.world,
            &cancelled_fixture.basketball,
            &program_id,
            CareersAuthorityMode::CoachCareer,
        )
        .expect("authority");
        tampered
            .production_context
            .as_mut()
            .expect("context")
            .source_basketball_revision += 1;
        assert!(matches!(
            cancelled_fixture
                .store
                .initialize_careers_with_orchestration(
                    "careers-init-tampered-source",
                    &"d".repeat(64),
                    &cancelled_fixture.root_checkpoint.checkpoint_digest,
                    tampered,
                    false,
                    |_index, _previous| unreachable!("source mismatch precedes checkpoint"),
                ),
            Err(PersistenceError::InvalidCareersState(_))
        ));
        assert!(
            cancelled_fixture
                .store
                .load_careers_index()
                .expect("load after source rejection")
                .is_none()
        );
    }

    #[test]
    fn read_only_risk_and_mock_draft_persistence_are_sharded_exact_and_atomic() {
        let mut fixture = test_save(2_027);
        let initialized = initialize(
            &mut fixture,
            "careers-init-mock",
            &"1".repeat(64),
            CareersAuthorityMode::Program,
            false,
        )
        .expect("initialize Careers");
        let player_id = fixture.basketball.players[0].id.to_string();
        let player = fixture
            .store
            .load_careers_player(&player_id)
            .expect("load player")
            .expect("player");
        let read_only_before =
            SaveStore::backup_authoritative_digest(&fixture.store.connection, 11)
                .expect("backup digest before risk");
        let risk = fixture
            .store
            .evaluate_careers_transfer_risk(&player_id)
            .expect("evaluate one player risk");
        assert!(risk.displayed_low <= risk.displayed_estimate);
        assert!(risk.displayed_estimate <= risk.displayed_high);
        assert_eq!(
            SaveStore::backup_authoritative_digest(&fixture.store.connection, 11)
                .expect("backup digest after risk"),
            read_only_before,
            "read-only risk evaluation must not mutate any durable row"
        );

        let player_roots_before = bucket_roots(&fixture.store.connection, "player");
        let program_roots_before = bucket_roots(&fixture.store.connection, "program");
        let programs_before = program_rows(&fixture.store.connection);
        let mutation = mutate_mock_draft(
            &mut fixture,
            "careers-mock-1",
            &"2".repeat(64),
            &initialized.index,
            &player,
            &initialized.checkpoint.checkpoint_digest,
            "mock-evaluation-1",
            false,
        )
        .expect("persist one mock draft evaluation");
        assert!(!mutation.idempotent_replay);
        assert_eq!(mutation.index.revision, 1);
        assert_eq!(
            mutation.index.program_root_digest,
            initialized.index.program_root_digest
        );
        assert_ne!(
            mutation.index.player_root_digest,
            initialized.index.player_root_digest
        );
        let persisted_player = fixture
            .store
            .load_careers_player(&player_id)
            .expect("reload player")
            .expect("persisted player");
        assert_eq!(persisted_player.player_revision, 1);
        assert_eq!(
            mutation.player.as_ref(),
            Some(&persisted_player.player),
            "returned player must be the exact durable player"
        );
        assert!(matches!(
            mutation.result,
            Some(CareersActionResult::MockDraft(_))
        ));
        assert_eq!(
            player_roots_before
                .iter()
                .zip(bucket_roots(&fixture.store.connection, "player"))
                .filter(|(before, after)| before != &after)
                .count(),
            1,
            "one local player mutation changes exactly one bucket"
        );
        assert_eq!(
            bucket_roots(&fixture.store.connection, "program"),
            program_roots_before
        );
        assert_eq!(program_rows(&fixture.store.connection), programs_before);
        assert_eq!(
            fixture
                .store
                .connection
                .query_row(
                    "SELECT count(*), sum(player_revision)
                     FROM careers_player_state WHERE player_revision != 0",
                    [],
                    |row| Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?)),
                )
                .expect("changed player count"),
            (1, 1)
        );
        assert_eq!(
            fixture
                .store
                .connection
                .query_row("SELECT count(*) FROM careers_journal", [], |row| {
                    row.get::<_, i64>(0)
                })
                .expect("journal count"),
            2
        );

        let replay = fixture
            .store
            .mutate_careers_mock_draft_with_orchestration(
                "careers-mock-1",
                &"2".repeat(64),
                u64::MAX,
                &"0".repeat(64),
                u64::MAX,
                &"0".repeat(64),
                &"0".repeat(64),
                0,
                CareersAction::UpdateMockDraft {
                    action_id: "careers-mock-1".to_owned(),
                    player_id: player_id.clone(),
                    evaluation_id: "mock-evaluation-1".to_owned(),
                    inputs: canonical_draft_inputs(),
                },
                false,
                |_index, _previous| unreachable!("exact replay precedes every CAS"),
            )
            .expect("exact historical replay with deliberately stale CAS");
        assert!(replay.idempotent_replay);
        assert_eq!(replay.index, mutation.index);
        assert_eq!(replay.player, mutation.player);
        assert_eq!(replay.result, mutation.result);
        assert_eq!(replay.checkpoint, mutation.checkpoint);
        assert!(matches!(
            fixture.store.mutate_careers_mock_draft_with_orchestration(
                "careers-mock-1",
                &"3".repeat(64),
                mutation.index.revision,
                &mutation.index.authoritative_digest,
                persisted_player.player_revision,
                &persisted_player.player_digest,
                &mutation.checkpoint.checkpoint_digest,
                mutation.index.day,
                CareersAction::UpdateMockDraft {
                    action_id: "careers-mock-1".to_owned(),
                    player_id: player_id.clone(),
                    evaluation_id: "conflicting-evaluation".to_owned(),
                    inputs: canonical_draft_inputs(),
                },
                false,
                |_index, _previous| unreachable!("request conflict precedes checkpoint"),
            ),
            Err(PersistenceError::CareersRequestConflict)
        ));
        SaveStore::backup_authoritative_digest(&fixture.store.connection, 11)
            .expect("post-mutation full backup audit");
        drop(fixture.store);
        fixture.store = SaveStore::open(&fixture.path).expect("reopen Careers save");
        assert_eq!(
            fixture
                .store
                .load_careers_player(&player_id)
                .expect("reload after reopen")
                .expect("player after reopen")
                .player,
            persisted_player.player
        );
        SaveStore::backup_authoritative_digest(&fixture.store.connection, 11)
            .expect("reopened backup audit");
    }

    #[test]
    fn legacy_retention_journal_is_backup_valid_and_migrates_from_v15() {
        let mut fixture = test_save(2_035);
        let initialized = initialize(
            &mut fixture,
            "careers-init-legacy-retention",
            &"a".repeat(64),
            CareersAuthorityMode::Program,
            false,
        )
        .expect("initialize Careers");
        let player_id = fixture.basketball.players[0].id.to_string();
        let loaded_player = fixture
            .store
            .load_careers_player(&player_id)
            .expect("load player")
            .expect("player");
        let program_id = loaded_player
            .player
            .current_program_id
            .clone()
            .expect("production player program");
        let mutation = fixture
            .store
            .mutate_careers_lifecycle_with_orchestration(
                "careers-legacy-retention",
                &"b".repeat(64),
                initialized.index.revision,
                &initialized.index.authoritative_digest,
                loaded_player.player_revision,
                &loaded_player.player_digest,
                &initialized.checkpoint.checkpoint_digest,
                initialized.index.day,
                CareersAction::ApplyRetention {
                    action_id: "careers-legacy-retention".to_owned(),
                    player_id,
                    program_id,
                    proposal: RetentionProposal {
                        kind: RetentionActionKind::DiscussRolePath,
                        quality: 900,
                        attention_cost: 20,
                        quoted_terms: None,
                        market_reference_guarantee: None,
                    },
                },
                false,
                |_index, previous| Ok(next_checkpoint(previous, "careers-legacy-retention")),
            )
            .expect("persist historically supported retention");
        assert_eq!(mutation.index.revision, 1);
        assert_eq!(
            fixture
                .store
                .connection
                .query_row(
                    "SELECT operation FROM careers_journal WHERE revision = 1",
                    [],
                    |row| row.get::<_, String>(0),
                )
                .expect("load retention operation"),
            APPLY_RETENTION_OPERATION
        );
        SaveStore::backup_authoritative_digest(&fixture.store.connection, SAVE_SCHEMA_VERSION)
            .expect("legacy retention remains backup-valid");

        let expected_index = mutation.index;
        drop(fixture.store);
        let connection = Connection::open(&fixture.path).expect("open downgrade fixture");
        connection
            .execute_batch(
                "DROP TABLE game_plan_override_journal;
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
            .expect("downgrade legacy retention save to v15");
        drop(connection);

        fixture.store = SaveStore::open(&fixture.path).expect("backup and migrate legacy save");
        assert_eq!(
            SaveStore::inspect_schema_version(&fixture.path).expect("schema version"),
            SAVE_SCHEMA_VERSION
        );
        assert_eq!(
            fixture
                .store
                .load_careers_index()
                .expect("reload Careers index"),
            Some(expected_index)
        );
        SaveStore::backup_authoritative_digest(&fixture.store.connection, SAVE_SCHEMA_VERSION)
            .expect("migrated legacy retention remains backup-valid");

        let coordinator = StorageCoordinator::new(fixture._directory.path(), BACKUP_DIRECTORY)
            .expect("open backup catalog");
        let catalog = coordinator.load_catalog().expect("load backup catalog");
        assert_eq!(catalog.entries.len(), 1);
        assert_eq!(catalog.entries[0].user_version, 15);
        coordinator
            .verify_backup(
                &catalog.entries[0],
                crate::SAVE_SCHEMA_SUPPORT,
                &crate::SaveBackupVerifier,
            )
            .expect("automatic pre-migration backup is verified");
    }

    #[test]
    fn mock_draft_cas_cancel_program_refs_and_blocked_actions_fail_closed_without_writes() {
        let mut fixture = test_save(2_028);
        let initialized = initialize(
            &mut fixture,
            "careers-init-negative",
            &"4".repeat(64),
            CareersAuthorityMode::CoachCareer,
            false,
        )
        .expect("initialize Careers");
        let player_id = fixture.basketball.players[0].id.to_string();
        let player = fixture
            .store
            .load_careers_player(&player_id)
            .expect("load player")
            .expect("player");
        for action in blocked_actions(&player.player) {
            assert!(
                matches!(
                    classify_careers_action_for_persistence(&action),
                    Err(PersistenceError::CareersAtomicAuthorityUnavailable(_))
                ),
                "blocked production action must fail closed: {action:?}"
            );
        }
        assert!(
            classify_careers_action_for_persistence(&CareersAction::UpdateMockDraft {
                action_id: "allowed-mock".to_owned(),
                player_id: player_id.clone(),
                evaluation_id: "allowed-evaluation".to_owned(),
                inputs: canonical_draft_inputs(),
            })
            .is_ok()
        );

        let stable_digest = SaveStore::backup_authoritative_digest(&fixture.store.connection, 11)
            .expect("baseline backup digest");
        let negative_cases = [
            (
                "careers-mock-stale-checkpoint",
                initialized.index.revision,
                initialized.index.authoritative_digest.clone(),
                player.player_revision,
                player.player_digest.clone(),
                "0".repeat(64),
                PersistenceError::OrchestrationRevisionConflict,
                false,
            ),
            (
                "careers-mock-stale-index",
                initialized.index.revision.saturating_add(1),
                initialized.index.authoritative_digest.clone(),
                player.player_revision,
                player.player_digest.clone(),
                initialized.checkpoint.checkpoint_digest.clone(),
                PersistenceError::CareersRevisionConflict,
                false,
            ),
            (
                "careers-mock-stale-player",
                initialized.index.revision,
                initialized.index.authoritative_digest.clone(),
                player.player_revision.saturating_add(1),
                player.player_digest.clone(),
                initialized.checkpoint.checkpoint_digest.clone(),
                PersistenceError::CareersRevisionConflict,
                false,
            ),
            (
                "careers-mock-cancelled",
                initialized.index.revision,
                initialized.index.authoritative_digest.clone(),
                player.player_revision,
                player.player_digest.clone(),
                initialized.checkpoint.checkpoint_digest.clone(),
                PersistenceError::CareersCancelled,
                true,
            ),
        ];
        for (
            request_id,
            expected_revision,
            expected_digest,
            expected_player_revision,
            expected_player_digest,
            expected_checkpoint,
            expected_error,
            cancelled,
        ) in negative_cases
        {
            let result = fixture.store.mutate_careers_mock_draft_with_orchestration(
                request_id,
                &careers_payload_hash(request_id),
                expected_revision,
                &expected_digest,
                expected_player_revision,
                &expected_player_digest,
                &expected_checkpoint,
                initialized.index.day,
                CareersAction::UpdateMockDraft {
                    action_id: request_id.to_owned(),
                    player_id: player_id.clone(),
                    evaluation_id: format!("evaluation-{request_id}"),
                    inputs: canonical_draft_inputs(),
                },
                cancelled,
                |_index, _previous| {
                    Err("checkpoint must not be built for rejected command".to_owned())
                },
            );
            let actual_error = result.expect_err("negative command must fail");
            assert_eq!(
                std::mem::discriminant(&actual_error),
                std::mem::discriminant(&expected_error)
            );
            assert_eq!(
                SaveStore::backup_authoritative_digest(&fixture.store.connection, 11)
                    .expect("backup digest after rejected command"),
                stable_digest,
                "rejected command must leave no durable write"
            );
        }

        let current_program_id = player
            .player
            .current_program_id
            .as_ref()
            .expect("current program")
            .clone();
        fixture
            .store
            .connection
            .execute(
                "DELETE FROM careers_program_state WHERE program_id = ?1",
                [&current_program_id],
            )
            .expect("remove referenced program shard");
        assert!(matches!(
            fixture.store.evaluate_careers_transfer_risk(&player_id),
            Err(PersistenceError::CareersDigestMismatch)
        ));
        assert!(matches!(
            mutate_mock_draft(
                &mut fixture,
                "careers-mock-missing-program",
                &"5".repeat(64),
                &initialized.index,
                &player,
                &initialized.checkpoint.checkpoint_digest,
                "missing-program-evaluation",
                false,
            ),
            Err(PersistenceError::CareersDigestMismatch)
        ));
    }

    #[test]
    fn backup_audit_rejects_player_bucket_and_replay_tampering() {
        let mut fixture = test_save(1234);
        initialize(
            &mut fixture,
            "careers-init-audit",
            &"e".repeat(64),
            CareersAuthorityMode::CoachCareer,
            false,
        )
        .expect("initialize Careers");
        SaveStore::backup_authoritative_digest(&fixture.store.connection, 11)
            .expect("intact schema-v11 backup digest");

        let player_id = fixture.basketball.players[0].id.to_string();
        fixture
            .store
            .connection
            .execute(
                "UPDATE careers_player_state SET payload_json = payload_json || ' '
                 WHERE player_id = ?1",
                [&player_id],
            )
            .expect("tamper player payload");
        assert!(matches!(
            fixture.store.load_careers_player(&player_id),
            Err(PersistenceError::CareersDigestMismatch)
        ));
        assert!(SaveStore::backup_authoritative_digest(&fixture.store.connection, 11).is_err());

        let mut replay_fixture = test_save(1235);
        initialize(
            &mut replay_fixture,
            "careers-init-replay-audit",
            &"f".repeat(64),
            CareersAuthorityMode::Program,
            false,
        )
        .expect("initialize replay fixture");
        replay_fixture
            .store
            .connection
            .execute(
                "UPDATE careers_journal
                 SET replay_payload_json = replay_payload_json || ' '
                 WHERE revision = 0",
                [],
            )
            .expect("tamper replay envelope");
        assert!(
            SaveStore::backup_authoritative_digest(&replay_fixture.store.connection, 11).is_err()
        );
    }

    #[test]
    fn careers_replay_compacts_large_checkpoint_and_hydrates_authoritative_payload() {
        let mut fixture = test_save(8_675_309);
        let request_id = "careers-large-checkpoint-init";
        let request_hash = "9".repeat(64);
        let program_id = fixture.world.universe.programs[0].id.clone();
        let authority = initialize_production_careers(
            &fixture.world,
            &fixture.basketball,
            &program_id,
            CareersAuthorityMode::Program,
        )
        .expect("production Careers authority");
        let expected_checkpoint_digest = fixture.root_checkpoint.checkpoint_digest.clone();
        let initialized = fixture
            .store
            .initialize_careers_with_orchestration(
                request_id,
                &request_hash,
                &expected_checkpoint_digest,
                authority.clone(),
                false,
                |_index, previous| {
                    let mut checkpoint = next_checkpoint(previous, request_id);
                    let mut payload: serde_json::Value =
                        serde_json::from_str(&checkpoint.payload_json)
                            .map_err(|error| error.to_string())?;
                    payload
                        .as_object_mut()
                        .ok_or_else(|| "checkpoint payload must be an object".to_owned())?
                        .insert(
                            "fullUniverseProjection".to_owned(),
                            serde_json::Value::String(
                                "x".repeat(MAX_CAREERS_REPLAY_UNCOMPRESSED_BYTES + 64 * 1024),
                            ),
                        );
                    checkpoint.payload_json =
                        serde_json::to_string(&payload).map_err(|error| error.to_string())?;
                    Ok(checkpoint)
                },
            )
            .expect("persist Careers beside a large orchestration checkpoint");
        assert!(initialized.checkpoint.payload_json.len() > MAX_CAREERS_REPLAY_UNCOMPRESSED_BYTES);

        let replay_payload_json: String = fixture
            .store
            .connection
            .query_row(
                "SELECT replay_payload_json FROM careers_journal WHERE revision = 0",
                [],
                |row| row.get(0),
            )
            .expect("Careers replay envelope");
        let envelope: CareersReplayEnvelope =
            serde_json::from_str(&replay_payload_json).expect("decode replay envelope");
        let result_json = decode_replay_envelope(&envelope).expect("decode replay result");
        assert!(result_json.len() < MAX_CAREERS_REPLAY_UNCOMPRESSED_BYTES);
        let replay: CareersReplayResult =
            serde_json::from_str(&result_json).expect("decode Careers replay result");
        let CareersReplayResult::Initialization { checkpoint, .. } = replay else {
            panic!("expected initialization replay");
        };
        assert!(checkpoint.payload_json.is_empty());
        assert!(!result_json.contains("fullUniverseProjection"));

        let repeated = fixture
            .store
            .initialize_careers_with_orchestration(
                request_id,
                &request_hash,
                &expected_checkpoint_digest,
                authority,
                false,
                |_index, _previous| Err("idempotent replay rebuilt its checkpoint".to_owned()),
            )
            .expect("idempotent Careers initialization");
        assert!(repeated.idempotent_replay);
        assert_eq!(repeated.checkpoint, initialized.checkpoint);

        let mut legacy_reference = CareersReplayCheckpoint::from(&initialized.checkpoint);
        legacy_reference.payload_json = initialized.checkpoint.payload_json.clone();
        let legacy_json =
            serde_json::to_string(&legacy_reference).expect("legacy replay checkpoint JSON");
        assert!(legacy_json.contains("payloadJson"));
        let decoded_legacy: CareersReplayCheckpoint =
            serde_json::from_str(&legacy_json).expect("decode legacy replay checkpoint");
        assert_eq!(
            hydrate_careers_replay_checkpoint(&fixture.store.connection, &decoded_legacy)
                .expect("hydrate legacy replay checkpoint"),
            initialized.checkpoint
        );
        validate_careers_journal(&fixture.store.connection, Some(&initialized.index))
            .expect("validate compact replay journal");
    }

    #[test]
    #[ignore = "release-only full-universe Careers initialization measurement"]
    fn careers_initialization_release_profile_is_bounded_and_root_reconciled() {
        if cfg!(debug_assertions) {
            panic!("run the Careers initialization profile with --release");
        }
        let mut fixture = test_save(8675309);
        let program_id = fixture.world.universe.programs[0].id.clone();
        let authority_started = std::time::Instant::now();
        let authority = initialize_production_careers(
            &fixture.world,
            &fixture.basketball,
            &program_id,
            CareersAuthorityMode::Program,
        )
        .expect("production Careers authority");
        let authority_elapsed = authority_started.elapsed();
        let world = fixture.world.clone();
        let season = fixture
            .store
            .load_season_snapshot()
            .expect("load season")
            .expect("season");
        let persistence_started = std::time::Instant::now();
        let initialized = fixture
            .store
            .initialize_careers_with_orchestration(
                "careers-release-init",
                &"1".repeat(64),
                &fixture.root_checkpoint.checkpoint_digest,
                authority,
                false,
                move |_index, previous| {
                    Ok(checkpoint(
                        &world,
                        &season,
                        previous.sequence.saturating_add(1),
                        Some(&previous.checkpoint_digest),
                        "careers-release-init",
                    ))
                },
            )
            .expect("persist Careers authority");
        let persistence_elapsed = persistence_started.elapsed();
        let index = fixture
            .store
            .load_careers_index()
            .expect("load Careers index")
            .expect("Careers index");
        assert_eq!(index, initialized.index);
        validate_all_careers_shards(&fixture.store.connection, &index)
            .expect("root and row reconciliation");
        validate_careers_journal(&fixture.store.connection, Some(&index))
            .expect("journal reconciliation");

        let counts = fixture
            .store
            .connection
            .query_row(
                "SELECT
                    (SELECT count(*) FROM careers_player_state),
                    (SELECT count(*) FROM careers_program_state),
                    (SELECT count(*) FROM careers_program_history),
                    (SELECT count(*) FROM careers_merkle_bucket),
                    (SELECT count(*) FROM careers_journal)",
                [],
                |row| {
                    Ok((
                        row.get::<_, i64>(0)?,
                        row.get::<_, i64>(1)?,
                        row.get::<_, i64>(2)?,
                        row.get::<_, i64>(3)?,
                        row.get::<_, i64>(4)?,
                    ))
                },
            )
            .expect("table counts");
        assert_eq!(counts, (4_732, 364, 0, 512, 1));
        let sizes = fixture
            .store
            .connection
            .query_row(
                "SELECT
                    (SELECT length(payload_json) FROM careers_state WHERE singleton = 1),
                    (SELECT sum(length(payload_json)) FROM careers_player_state),
                    (SELECT max(length(payload_json)) FROM careers_player_state),
                    (SELECT sum(length(payload_json)) FROM careers_program_state),
                    (SELECT length(replay_payload_json) + length(projection_json)
                     FROM careers_journal WHERE revision = 0)",
                [],
                |row| {
                    Ok((
                        row.get::<_, i64>(0)?,
                        row.get::<_, i64>(1)?,
                        row.get::<_, i64>(2)?,
                        row.get::<_, i64>(3)?,
                        row.get::<_, i64>(4)?,
                    ))
                },
            )
            .expect("payload sizes");
        let page_count: i64 = fixture
            .store
            .connection
            .pragma_query_value(None, "page_count", |row| row.get(0))
            .expect("page count");
        let page_size: i64 = fixture
            .store
            .connection
            .pragma_query_value(None, "page_size", |row| row.get(0))
            .expect("page size");
        let database_bytes = page_count.saturating_mul(page_size);
        assert!(sizes.0 < 8 * 1024, "aggregate index must remain compact");
        assert!(
            sizes.2 < 256 * 1024,
            "one player shard must remain independently bounded"
        );
        assert!(
            sizes.4 < 256 * 1024,
            "initial replay/projection envelope must remain compact"
        );
        assert!(
            database_bytes < 64 * 1024 * 1024,
            "full-universe schema-v11 initialization exceeded the safety ceiling"
        );
        assert!(
            authority_elapsed + persistence_elapsed < std::time::Duration::from_secs(30),
            "full-universe schema-v11 initialization exceeded the local safety ceiling"
        );

        let mut repeat = test_save(8675309);
        let repeated = initialize(
            &mut repeat,
            "careers-release-init",
            &"1".repeat(64),
            CareersAuthorityMode::Program,
            false,
        )
        .expect("repeat deterministic initialization");
        assert_eq!(
            repeated.index.authoritative_digest,
            initialized.index.authoritative_digest
        );
        assert_eq!(
            repeated.index.player_root_digest,
            initialized.index.player_root_digest
        );
        assert_eq!(
            repeated.index.program_root_digest,
            initialized.index.program_root_digest
        );
        eprintln!(
            "careers schema-v11 init: authority={authority_elapsed:?}; persistence={persistence_elapsed:?}; \
             dbBytes={database_bytes}; indexBytes={}; playerPayloadBytes={}; maxPlayerBytes={}; \
             programPayloadBytes={}; replayProjectionBytes={}; root={}",
            sizes.0, sizes.1, sizes.2, sizes.3, sizes.4, initialized.index.authoritative_digest
        );
    }

    #[test]
    #[ignore = "release-only sharded Careers mutation latency and growth gate"]
    fn careers_mock_draft_release_profiles_are_bounded_and_replay_indefinitely() {
        if cfg!(debug_assertions) {
            panic!("run the Careers mutation profile with --release");
        }

        fn sidecar_size(path: &std::path::Path, suffix: &str) -> u64 {
            let sidecar = std::path::PathBuf::from(format!("{}{suffix}", path.display()));
            std::fs::metadata(sidecar).map_or(0, |metadata| metadata.len())
        }

        fn file_sizes(path: &std::path::Path) -> (u64, u64, u64) {
            (
                std::fs::metadata(path).map_or(0, |metadata| metadata.len()),
                sidecar_size(path, "-wal"),
                sidecar_size(path, "-shm"),
            )
        }

        fn logical_careers_bytes(connection: &Connection) -> i64 {
            connection
                .query_row(
                    "SELECT
                        coalesce((SELECT sum(
                            length(payload_json) + length(payload_hash)
                            + length(authoritative_digest)
                         ) FROM careers_state), 0)
                      + coalesce((SELECT sum(
                            length(payload_json) + length(payload_hash)
                            + length(authoritative_digest)
                         ) FROM careers_player_state), 0)
                      + coalesce((SELECT sum(
                            length(payload_json) + length(payload_hash)
                            + length(authoritative_digest) + length(history_digest)
                         ) FROM careers_program_state), 0)
                      + coalesce((SELECT sum(
                            length(payload_json) + length(payload_hash)
                            + length(event_digest)
                         ) FROM careers_program_history), 0)
                      + coalesce((SELECT sum(length(root_digest))
                         FROM careers_merkle_bucket), 0)
                      + coalesce((SELECT sum(
                            length(request_id) + length(request_hash)
                            + length(state_digest) + length(result_hash)
                            + length(replay_payload_json) + length(projection_json)
                         ) FROM careers_journal), 0)",
                    [],
                    |row| row.get(0),
                )
                .expect("logical Careers bytes")
        }

        for command_count in [1_usize, 5, 100] {
            let mut fixture = test_save(
                80_000_u64.saturating_add(u64::try_from(command_count).expect("command count")),
            );
            let initialized = initialize(
                &mut fixture,
                "careers-profile-init",
                &"6".repeat(64),
                CareersAuthorityMode::Program,
                false,
            )
            .expect("initialize profile Careers");
            let files_before = file_sizes(&fixture.path);
            let logical_before = logical_careers_bytes(&fixture.store.connection);
            let player_roots_before = bucket_roots(&fixture.store.connection, "player");
            let program_roots_before = bucket_roots(&fixture.store.connection, "program");
            let program_rows_before = program_rows(&fixture.store.connection);
            let mut index = initialized.index;
            let mut checkpoint_digest = initialized.checkpoint.checkpoint_digest;
            let mut elapsed_micros = Vec::with_capacity(command_count);
            let mut first_result = None;
            let mut first_player_id = String::new();
            let mut first_request_hash = String::new();

            for command in 0..command_count {
                let player_id = fixture.basketball.players[command].id.to_string();
                let player = fixture
                    .store
                    .load_careers_player(&player_id)
                    .expect("load profile player")
                    .expect("profile player");
                let request_id = format!("careers-profile-mock-{command}");
                let request_hash = careers_payload_hash(&request_id);
                let evaluation_id = format!("profile-evaluation-{command}");
                let started = std::time::Instant::now();
                let result = mutate_mock_draft(
                    &mut fixture,
                    &request_id,
                    &request_hash,
                    &index,
                    &player,
                    &checkpoint_digest,
                    &evaluation_id,
                    false,
                )
                .expect("profile mock-draft mutation");
                elapsed_micros
                    .push(u64::try_from(started.elapsed().as_micros()).unwrap_or(u64::MAX));
                assert_eq!(
                    result.index.revision,
                    u64::try_from(command + 1).expect("profile revision")
                );
                if command == 0 {
                    first_result = Some(result.clone());
                    first_player_id = player_id;
                    first_request_hash = request_hash;
                }
                index = result.index;
                checkpoint_digest = result.checkpoint.checkpoint_digest;
            }

            let files_after = file_sizes(&fixture.path);
            let logical_after = logical_careers_bytes(&fixture.store.connection);
            let player_roots_after = bucket_roots(&fixture.store.connection, "player");
            let changed_bucket_count = player_roots_before
                .iter()
                .zip(&player_roots_after)
                .filter(|(before, after)| before != after)
                .count();
            assert!((1..=command_count).contains(&changed_bucket_count));
            assert_eq!(
                bucket_roots(&fixture.store.connection, "program"),
                program_roots_before
            );
            assert_eq!(program_rows(&fixture.store.connection), program_rows_before);
            let counts = fixture
                .store
                .connection
                .query_row(
                    "SELECT
                        (SELECT count(*) FROM careers_player_state
                         WHERE player_revision != 0),
                        (SELECT sum(player_revision) FROM careers_player_state),
                        (SELECT count(*) FROM careers_program_state
                         WHERE program_revision != 0),
                        (SELECT count(*) FROM careers_program_history),
                        (SELECT count(*) FROM careers_journal)",
                    [],
                    |row| {
                        Ok((
                            row.get::<_, i64>(0)?,
                            row.get::<_, i64>(1)?,
                            row.get::<_, i64>(2)?,
                            row.get::<_, i64>(3)?,
                            row.get::<_, i64>(4)?,
                        ))
                    },
                )
                .expect("profile row counts");
            assert_eq!(
                counts,
                (
                    i64::try_from(command_count).expect("commands"),
                    i64::try_from(command_count).expect("commands"),
                    0,
                    0,
                    i64::try_from(command_count + 1).expect("journal rows"),
                )
            );
            let journal_sizes = fixture
                .store
                .connection
                .query_row(
                    "SELECT
                        sum(length(replay_payload_json)),
                        max(length(replay_payload_json)),
                        sum(length(projection_json)),
                        max(length(projection_json))
                     FROM careers_journal WHERE revision > 0",
                    [],
                    |row| {
                        Ok((
                            row.get::<_, i64>(0)?,
                            row.get::<_, i64>(1)?,
                            row.get::<_, i64>(2)?,
                            row.get::<_, i64>(3)?,
                        ))
                    },
                )
                .expect("profile journal sizes");
            let mut statement = fixture
                .store
                .connection
                .prepare(
                    "SELECT replay_payload_json FROM careers_journal
                     WHERE revision > 0 ORDER BY revision",
                )
                .expect("prepare compact replay audit");
            let replay_payloads = statement
                .query_map([], |row| row.get::<_, String>(0))
                .expect("query compact replays")
                .collect::<Result<Vec<_>, _>>()
                .expect("collect compact replays");
            drop(statement);
            for replay_payload in replay_payloads {
                let envelope: CareersReplayEnvelope =
                    serde_json::from_str(&replay_payload).expect("strict replay envelope");
                let result_json =
                    decode_replay_envelope(&envelope).expect("decode compact replay envelope");
                assert!(
                    result_json.len() < 64 * 1024,
                    "one replay must not contain full Careers authority"
                );
                assert!(!result_json.contains("\"actionReceipts\""));
                assert!(matches!(
                    serde_json::from_str::<CareersReplayResult>(&result_json)
                        .expect("strict replay result"),
                    CareersReplayResult::PlayerMutation { .. }
                ));
            }
            validate_all_careers_shards(&fixture.store.connection, &index)
                .expect("profile root/bucket audit");
            validate_careers_journal(&fixture.store.connection, Some(&index))
                .expect("profile journal audit");
            SaveStore::backup_authoritative_digest(&fixture.store.connection, 11)
                .expect("profile full backup audit");

            elapsed_micros.sort_unstable();
            let percentile = |basis_points: usize| {
                let rank = command_count
                    .saturating_mul(basis_points)
                    .saturating_add(99)
                    / 100;
                elapsed_micros[rank.saturating_sub(1).min(command_count - 1)]
            };
            let p50 = percentile(50);
            let p95 = percentile(95);
            let max = *elapsed_micros.last().expect("at least one command");

            let first_result = first_result.expect("first command result");
            drop(fixture.store);
            let files_after_clean_close = file_sizes(&fixture.path);
            fixture.store = SaveStore::open(&fixture.path).expect("reopen profile save");
            let files_after_reopen = file_sizes(&fixture.path);
            let replay = fixture
                .store
                .mutate_careers_mock_draft_with_orchestration(
                    "careers-profile-mock-0",
                    &first_request_hash,
                    u64::MAX,
                    &"0".repeat(64),
                    u64::MAX,
                    &"0".repeat(64),
                    &"0".repeat(64),
                    0,
                    CareersAction::UpdateMockDraft {
                        action_id: "careers-profile-mock-0".to_owned(),
                        player_id: first_player_id,
                        evaluation_id: "profile-evaluation-0".to_owned(),
                        inputs: canonical_draft_inputs(),
                    },
                    false,
                    |_index, _previous| unreachable!("replay precedes CAS after reopen"),
                )
                .expect("indefinite exact replay after reopen");
            assert!(replay.idempotent_replay);
            assert_eq!(replay.index, first_result.index);
            assert_eq!(replay.player, first_result.player);
            assert_eq!(replay.result, first_result.result);
            assert_eq!(replay.checkpoint, first_result.checkpoint);
            assert_eq!(
                fixture
                    .store
                    .connection
                    .query_row("SELECT count(*) FROM careers_journal", [], |row| {
                        row.get::<_, i64>(0)
                    })
                    .expect("journal rows after replay"),
                i64::try_from(command_count + 1).expect("journal count")
            );
            fixture
                .store
                .connection
                .pragma_update(None, "wal_checkpoint", "TRUNCATE")
                .expect("safe truncate WAL checkpoint");
            let files_after_truncate = file_sizes(&fixture.path);

            eprintln!(
                "careers schema-v11 mock profile: commands={command_count}; \
                 p50Micros={p50}; p95Micros={p95}; maxMicros={max}; \
                 mainBefore={}; walBefore={}; shmBefore={}; \
                 mainAfter={}; walAfter={}; shmAfter={}; \
                 mainCleanClose={}; walCleanClose={}; shmCleanClose={}; \
                 mainReopen={}; walReopen={}; shmReopen={}; \
                 mainTruncate={}; walTruncate={}; shmTruncate={}; \
                 logicalBefore={logical_before}; logicalAfter={logical_after}; logicalGrowth={}; \
                 replayBytes={}; maxReplayBytes={}; projectionBytes={}; maxProjectionBytes={}; \
                 playerRowsTouched={}; programRowsTouched={}; historyRows={}; \
                 changedBuckets={changed_bucket_count}; journalRows={}",
                files_before.0,
                files_before.1,
                files_before.2,
                files_after.0,
                files_after.1,
                files_after.2,
                files_after_clean_close.0,
                files_after_clean_close.1,
                files_after_clean_close.2,
                files_after_reopen.0,
                files_after_reopen.1,
                files_after_reopen.2,
                files_after_truncate.0,
                files_after_truncate.1,
                files_after_truncate.2,
                logical_after.saturating_sub(logical_before),
                journal_sizes.0,
                journal_sizes.1,
                journal_sizes.2,
                journal_sizes.3,
                counts.0,
                counts.2,
                counts.3,
                counts.4,
            );
        }
    }
}
