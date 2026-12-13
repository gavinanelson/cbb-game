use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};

const VERIFIED_DECODE_CACHE_CAPACITY: usize = 2;

struct BoundedDecodeCache<K, V> {
    entries: Mutex<Vec<(K, Arc<V>)>>,
}

impl<K: PartialEq, V> BoundedDecodeCache<K, V> {
    fn new() -> Self {
        Self {
            entries: Mutex::new(Vec::with_capacity(VERIFIED_DECODE_CACHE_CAPACITY)),
        }
    }

    fn get(&self, key: &K) -> Option<Arc<V>> {
        let entries = self.entries.lock().ok()?;
        entries
            .iter()
            .find(|(existing, _)| existing == key)
            .map(|(_, value)| Arc::clone(value))
    }

    fn insert(&self, key: K, value: Arc<V>) {
        if let Ok(mut entries) = self.entries.lock() {
            if let Some(position) = entries.iter().position(|(existing, _)| existing == &key) {
                entries[position].1 = value;
                return;
            }
            if entries.len() >= VERIFIED_DECODE_CACHE_CAPACITY {
                entries.remove(0);
            }
            entries.push((key, value));
        }
    }
}

type WorldCacheKey = (i64, i64, [u8; 32], [u8; 32]);
type DependentSnapshotCacheKey = (i64, i64, [u8; 32], [u8; 32], [u8; 32]);
type DomainPayloadCacheKey = ([u8; 32], [u8; 32]);

fn world_decode_cache() -> &'static BoundedDecodeCache<WorldCacheKey, WorldSnapshot> {
    static CACHE: OnceLock<BoundedDecodeCache<WorldCacheKey, WorldSnapshot>> = OnceLock::new();
    CACHE.get_or_init(BoundedDecodeCache::new)
}

fn basketball_decode_cache()
-> &'static BoundedDecodeCache<DependentSnapshotCacheKey, BasketballSnapshot> {
    static CACHE: OnceLock<BoundedDecodeCache<DependentSnapshotCacheKey, BasketballSnapshot>> =
        OnceLock::new();
    CACHE.get_or_init(BoundedDecodeCache::new)
}

fn season_decode_cache() -> &'static BoundedDecodeCache<DependentSnapshotCacheKey, SeasonSnapshot> {
    static CACHE: OnceLock<BoundedDecodeCache<DependentSnapshotCacheKey, SeasonSnapshot>> =
        OnceLock::new();
    CACHE.get_or_init(BoundedDecodeCache::new)
}

fn save_digest_cache() -> &'static BoundedDecodeCache<DomainPayloadCacheKey, String> {
    static CACHE: OnceLock<BoundedDecodeCache<DomainPayloadCacheKey, String>> = OnceLock::new();
    CACHE.get_or_init(BoundedDecodeCache::new)
}

fn recruiting_decode_cache() -> &'static BoundedDecodeCache<DomainPayloadCacheKey, RecruitingState>
{
    static CACHE: OnceLock<BoundedDecodeCache<DomainPayloadCacheKey, RecruitingState>> =
        OnceLock::new();
    CACHE.get_or_init(BoundedDecodeCache::new)
}

fn economy_decode_cache() -> &'static BoundedDecodeCache<DomainPayloadCacheKey, EconomyState> {
    static CACHE: OnceLock<BoundedDecodeCache<DomainPayloadCacheKey, EconomyState>> =
        OnceLock::new();
    CACHE.get_or_init(BoundedDecodeCache::new)
}

fn hash_bytes(bytes: &[u8]) -> [u8; 32] {
    *blake3::hash(bytes).as_bytes()
}

fn cached_authoritative_save_digest(
    world: &WorldSnapshot,
    world_digest: &str,
    basketball: &BasketballSnapshot,
    basketball_digest: &str,
) -> Result<String, PersistenceError> {
    let key = (
        hash_bytes(world_digest.as_bytes()),
        hash_bytes(basketball_digest.as_bytes()),
    );
    if let Some(cached) = save_digest_cache().get(&key) {
        return Ok((*cached).clone());
    }
    let digest =
        crate::basketball_state::authoritative_save_digest_from_verified(world, basketball)?;
    save_digest_cache().insert(key, Arc::new(digest.clone()));
    Ok(digest)
}

use rusqlite::{
    Connection, OpenFlags, OptionalExtension, Transaction, TransactionBehavior, params,
};
use serde::{Deserialize, Serialize};
use sim_core::{
    reconcile_detailed_game, verify_authoritative_digest, verify_detailed_game_digest,
    verify_postgame_analytics_digest,
};
use sim_development::DevelopmentAuthorityBundle;
use sim_economy::{ECONOMY_SCHEMA_VERSION, EconomyState, rollover_production_economy};
use sim_models::{
    BASKETBALL_SCHEMA_VERSION, BasketballSnapshot, CONTRACT_VERSION, CalendarAdvance,
    DEFAULT_RULESET_VERSION, DetailedGameInput, DetailedGameResult, GameStrategy, ModelError,
    PostgameAnalyticsPackage, RNG_VERSION, ROTATION_SCHEMA_VERSION, RotationPlan,
    SEASON_SCHEMA_VERSION, SIMULATION_VERSION, SeasonSnapshot, SimulateGameResult,
    UNIVERSE_GENERATOR_VERSION, WORLD_SCHEMA_VERSION, WorldModelError, WorldSnapshot,
};
use sim_packs::{ImportedStarterPack, ResolvedPackSnapshot};
use sim_programs::ProgramsState;
use sim_recruiting::{
    RECRUITING_SCHEMA_VERSION, RecruitingAction, RecruitingPlan, RecruitingState,
};
use sim_storage::{BackupOptions, StorageCoordinator};
use thiserror::Error;

use crate::basketball_generator::{BasketballGenerationError, generate_basketball_snapshot};
use crate::basketball_state::{
    AuthoritativeSaveSnapshot, BasketballStateError, basketball_snapshot_digest,
    create_authoritative_save_snapshot,
};
use crate::pack_state::{
    ImportedPackSaveSnapshot, ImportedPackSaveState, LegacyGeneratedProvenance, PackProvenance,
    PackStateError, imported_pack_save_state, stable_ids, validate_compatible_replacement,
    validate_imported_candidate, validate_imported_pack_save_state,
};
use crate::season_generator::{SeasonGenerationError, generate_season_snapshot};
use crate::season_state::{
    ScheduledGameResult, SeasonAdvanceCheckpoint, SeasonAdvancePlan, SeasonStateError,
    plan_season_advance, plan_season_advance_with_results, record_game_results,
    season_snapshot_digest,
};
use crate::world_state::{
    WorldStateError, authoritative_world_digest, create_generated_world as build_generated_world,
    create_world_from_imported_pack as build_imported_world, validate_authoritative_world,
};

mod development_persistence;
pub use development_persistence::{DevelopmentLoadedState, DevelopmentPersistenceResult};
mod careers_persistence;
pub use careers_persistence::{
    CareersAuthorityIndex, CareersLoadedPlayer, CareersPersistenceResult,
    CareersSeasonRolloverPreview, PortalOfferPublication, PortalOfferPublicationPersistenceResult,
    PortalTransferAcceptance, PortalTransferPersistenceResult,
    classify_careers_action_for_persistence,
};
mod programs_persistence;
pub use programs_persistence::{
    CoachIdentityProjection, ProgramsAuthorityIndex, ProgramsPersistenceClass,
    ProgramsPersistenceResult, ProgramsProjection, classify_programs_action_for_persistence,
};
mod institutional_persistence;
pub use institutional_persistence::{
    InstitutionalAction, InstitutionalActionResult, InstitutionalPersistenceResult,
};
mod postseason_progress_persistence;
pub use postseason_progress_persistence::{
    POSTSEASON_PROGRESS_SCHEMA_VERSION, PostseasonDetailedGamePersistenceResult,
    PostseasonPendingGameRecord, PostseasonProgressPersistenceResult, PostseasonProgressRecord,
};
mod league_memory_persistence;
pub use league_memory_persistence::{
    LEAGUE_MEMORY_SCHEMA_VERSION, LeagueMemoryAuthority, LeagueMemoryEvent, LeagueMemoryEventKind,
    LeagueMemoryPage, LeagueMemoryPersistenceResult, LeagueMemorySeasonSummary, LeagueMemoryState,
    league_memory_authority, league_memory_state_digest,
};
mod editor_pack_persistence;
pub use editor_pack_persistence::{
    EditorPackAuthority, EditorPackDecision, EditorPackDecisionRequest, EditorPackDecisionResult,
    EditorPackPresentation, EditorPackPreview,
};

pub const SAVE_SCHEMA_VERSION: u32 = 21;
const LATEST_SCHEMA_VERSION: i64 = SAVE_SCHEMA_VERSION as i64;
const BACKUP_DIRECTORY: &str = "backups";
const BACKUP_RETENTION_LIMIT: usize = 5;
const MIGRATION_1: &str = "
CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS save_metadata (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    schema_version INTEGER NOT NULL,
    contract_version INTEGER NOT NULL,
    simulation_version TEXT NOT NULL,
    ruleset_version TEXT NOT NULL,
    rng_version TEXT NOT NULL,
    pack_schema_version INTEGER NOT NULL,
    generated_universe_version TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS game_results (
    game_id TEXT PRIMARY KEY,
    request_id TEXT NOT NULL,
    contract_version INTEGER NOT NULL,
    simulation_version TEXT NOT NULL,
    home_score INTEGER NOT NULL,
    away_score INTEGER NOT NULL,
    overtime_periods INTEGER NOT NULL,
    checksum TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS game_results_simulation_version_idx
    ON game_results(simulation_version);
";
const MIGRATION_2: &str = "
CREATE TABLE world_state (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    world_schema_version INTEGER NOT NULL,
    revision INTEGER NOT NULL CHECK (revision >= 0),
    authoritative_digest TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
";
const MIGRATION_3: &str = "
CREATE TABLE basketball_state (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    basketball_schema_version INTEGER NOT NULL,
    revision INTEGER NOT NULL CHECK (revision >= 0),
    authoritative_digest TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
";
const MIGRATION_4: &str = "
CREATE TABLE season_state (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    season_schema_version INTEGER NOT NULL,
    revision INTEGER NOT NULL CHECK (revision >= 0),
    authoritative_digest TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
";
const MIGRATION_5: &str = "
CREATE TABLE detailed_game_results (
    game_id TEXT PRIMARY KEY,
    engine_version TEXT NOT NULL,
    authoritative_digest TEXT NOT NULL,
    analytics_digest TEXT NOT NULL,
    persisted_season_revision INTEGER NOT NULL CHECK (persisted_season_revision >= 0),
    input_json TEXT NOT NULL,
    result_json TEXT NOT NULL,
    analytics_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX detailed_game_results_engine_version_idx
    ON detailed_game_results(engine_version);
";
const MIGRATION_6: &str = "
CREATE TABLE pack_state (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    provenance_kind TEXT NOT NULL
        CHECK (provenance_kind IN ('legacy-generated', 'imported-data-pack')),
    revision INTEGER NOT NULL CHECK (revision >= 0),
    pack_schema_version INTEGER,
    base_pack_id TEXT,
    base_pack_version TEXT,
    base_snapshot_hash TEXT,
    base_snapshot_json TEXT,
    active_identity_pack_id TEXT,
    active_identity_pack_version TEXT,
    presentation_snapshot_hash TEXT,
    presentation_snapshot_json TEXT,
    compatibility_digest TEXT,
    authoritative_history_digest TEXT,
    combined_digest TEXT,
    legacy_generated_universe_version TEXT,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (
        (
            provenance_kind = 'legacy-generated'
            AND legacy_generated_universe_version IS NOT NULL
            AND pack_schema_version IS NULL
            AND base_pack_id IS NULL
            AND base_pack_version IS NULL
            AND base_snapshot_hash IS NULL
            AND base_snapshot_json IS NULL
            AND active_identity_pack_id IS NULL
            AND active_identity_pack_version IS NULL
            AND presentation_snapshot_hash IS NULL
            AND presentation_snapshot_json IS NULL
            AND compatibility_digest IS NULL
            AND authoritative_history_digest IS NULL
            AND combined_digest IS NULL
        )
        OR
        (
            provenance_kind = 'imported-data-pack'
            AND legacy_generated_universe_version IS NULL
            AND pack_schema_version IS NOT NULL
            AND base_pack_id IS NOT NULL
            AND base_pack_version IS NOT NULL
            AND base_snapshot_hash IS NOT NULL
            AND base_snapshot_json IS NOT NULL
            AND active_identity_pack_id IS NOT NULL
            AND active_identity_pack_version IS NOT NULL
            AND presentation_snapshot_hash IS NOT NULL
            AND presentation_snapshot_json IS NOT NULL
            AND compatibility_digest IS NOT NULL
            AND authoritative_history_digest IS NOT NULL
            AND combined_digest IS NOT NULL
        )
    )
);
";
const MIGRATION_7: &str = "
CREATE TABLE orchestration_state (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    boundary_schema_version INTEGER NOT NULL CHECK (boundary_schema_version > 0),
    engine_version TEXT NOT NULL,
    sequence INTEGER NOT NULL CHECK (sequence >= 0),
    request_id TEXT NOT NULL,
    world_revision INTEGER NOT NULL CHECK (world_revision >= 0),
    season_revision INTEGER NOT NULL CHECK (season_revision >= 0),
    world_digest TEXT NOT NULL,
    season_digest TEXT NOT NULL,
    previous_checkpoint_digest TEXT,
    checkpoint_digest TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE orchestration_journal (
    sequence INTEGER PRIMARY KEY CHECK (sequence >= 0),
    request_id TEXT NOT NULL UNIQUE,
    world_revision INTEGER NOT NULL CHECK (world_revision >= 0),
    season_revision INTEGER NOT NULL CHECK (season_revision >= 0),
    previous_checkpoint_digest TEXT,
    checkpoint_digest TEXT NOT NULL UNIQUE,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
";
const MIGRATION_8: &str = "
CREATE TABLE recruiting_state (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    recruiting_schema_version INTEGER NOT NULL CHECK (recruiting_schema_version > 0),
    revision INTEGER NOT NULL CHECK (revision >= 0),
    authoritative_digest TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    season_id TEXT NOT NULL,
    user_program_id TEXT NOT NULL,
    source_world_revision INTEGER NOT NULL CHECK (source_world_revision >= 0),
    source_season_revision INTEGER NOT NULL CHECK (source_season_revision >= 0),
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE recruiting_journal (
    revision INTEGER PRIMARY KEY CHECK (revision >= 0),
    request_id TEXT NOT NULL UNIQUE,
    operation TEXT NOT NULL,
    request_hash TEXT NOT NULL,
    previous_state_digest TEXT,
    state_digest TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    orchestration_sequence INTEGER NOT NULL CHECK (orchestration_sequence >= 0),
    orchestration_digest TEXT NOT NULL,
    source_world_revision INTEGER NOT NULL CHECK (source_world_revision >= 0),
    source_season_revision INTEGER NOT NULL CHECK (source_season_revision >= 0),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
";
const MIGRATION_9: &str = "
CREATE TABLE economy_state (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    economy_schema_version INTEGER NOT NULL CHECK (economy_schema_version > 0),
    revision INTEGER NOT NULL CHECK (revision >= 0),
    authoritative_digest TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    season_id TEXT NOT NULL,
    user_program_id TEXT NOT NULL,
    source_world_revision INTEGER NOT NULL CHECK (source_world_revision >= 0),
    source_season_revision INTEGER NOT NULL CHECK (source_season_revision >= 0),
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE economy_journal (
    revision INTEGER PRIMARY KEY CHECK (revision >= 0),
    request_id TEXT NOT NULL UNIQUE,
    operation TEXT NOT NULL,
    request_hash TEXT NOT NULL,
    previous_state_digest TEXT,
    state_digest TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    orchestration_sequence INTEGER NOT NULL CHECK (orchestration_sequence >= 0),
    orchestration_digest TEXT NOT NULL,
    source_world_revision INTEGER NOT NULL CHECK (source_world_revision >= 0),
    source_season_revision INTEGER NOT NULL CHECK (source_season_revision >= 0),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
";
const MIGRATION_10: &str = "
CREATE TABLE development_state (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    development_schema_version INTEGER NOT NULL CHECK (development_schema_version > 0),
    revision INTEGER NOT NULL CHECK (revision >= 0),
    authoritative_digest TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    season_id TEXT NOT NULL,
    user_program_id TEXT NOT NULL,
    source_world_revision INTEGER NOT NULL CHECK (source_world_revision >= 0),
    source_season_revision INTEGER NOT NULL CHECK (source_season_revision >= 0),
    source_basketball_revision INTEGER NOT NULL CHECK (source_basketball_revision >= 0),
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE development_program_state (
    program_id TEXT PRIMARY KEY,
    program_revision INTEGER NOT NULL CHECK (program_revision >= 0),
    authoritative_digest TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE development_journal (
    revision INTEGER PRIMARY KEY CHECK (revision >= 0),
    program_id TEXT NOT NULL,
    program_revision INTEGER NOT NULL CHECK (program_revision >= 0),
    request_id TEXT NOT NULL UNIQUE,
    operation TEXT NOT NULL,
    request_hash TEXT NOT NULL,
    previous_state_digest TEXT,
    state_digest TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    orchestration_sequence INTEGER NOT NULL CHECK (orchestration_sequence >= 0),
    orchestration_digest TEXT NOT NULL,
    source_world_revision INTEGER NOT NULL CHECK (source_world_revision >= 0),
    source_season_revision INTEGER NOT NULL CHECK (source_season_revision >= 0),
    source_basketball_revision INTEGER NOT NULL CHECK (source_basketball_revision >= 0),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
";
const MIGRATION_11: &str = "
CREATE TABLE careers_state (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    careers_schema_version INTEGER NOT NULL CHECK (careers_schema_version > 0),
    revision INTEGER NOT NULL CHECK (revision >= 0),
    authoritative_digest TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    initial_authority_digest TEXT NOT NULL,
    identity_registry_digest TEXT NOT NULL,
    player_root_digest TEXT NOT NULL,
    program_root_digest TEXT NOT NULL,
    player_count INTEGER NOT NULL CHECK (player_count >= 0),
    program_count INTEGER NOT NULL CHECK (program_count >= 0),
    source_save_id TEXT NOT NULL,
    season_id TEXT NOT NULL,
    initial_world_revision INTEGER NOT NULL CHECK (initial_world_revision >= 0),
    initial_world_digest TEXT NOT NULL,
    initial_basketball_revision INTEGER NOT NULL CHECK (initial_basketball_revision >= 0),
    initial_basketball_digest TEXT NOT NULL,
    controlled_program_id TEXT NOT NULL,
    controlled_coach_id TEXT NOT NULL,
    authority_mode TEXT NOT NULL CHECK (authority_mode IN ('program', 'coach-career')),
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE careers_player_state (
    player_id TEXT PRIMARY KEY,
    bucket INTEGER NOT NULL CHECK (bucket >= 0 AND bucket < 256),
    player_revision INTEGER NOT NULL CHECK (player_revision >= 0),
    authoritative_digest TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX careers_player_state_bucket_idx
    ON careers_player_state(bucket, player_id);

CREATE TABLE careers_program_state (
    program_id TEXT PRIMARY KEY,
    bucket INTEGER NOT NULL CHECK (bucket >= 0 AND bucket < 256),
    program_revision INTEGER NOT NULL CHECK (program_revision >= 0),
    event_count INTEGER NOT NULL CHECK (event_count >= 0),
    last_event_day INTEGER,
    history_digest TEXT NOT NULL,
    authoritative_digest TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX careers_program_state_bucket_idx
    ON careers_program_state(bucket, program_id);

CREATE TABLE careers_program_history (
    program_id TEXT NOT NULL,
    sequence INTEGER NOT NULL CHECK (sequence >= 0),
    player_id TEXT NOT NULL,
    counterparty_program_id TEXT,
    event_digest TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (program_id, sequence),
    FOREIGN KEY (program_id) REFERENCES careers_program_state(program_id),
    FOREIGN KEY (player_id) REFERENCES careers_player_state(player_id),
    FOREIGN KEY (counterparty_program_id) REFERENCES careers_program_state(program_id)
);

CREATE INDEX careers_program_history_player_idx
    ON careers_program_history(player_id, program_id, sequence);

CREATE TABLE careers_merkle_bucket (
    shard_kind TEXT NOT NULL CHECK (shard_kind IN ('player', 'program')),
    bucket INTEGER NOT NULL CHECK (bucket >= 0 AND bucket < 256),
    leaf_count INTEGER NOT NULL CHECK (leaf_count >= 0),
    root_digest TEXT NOT NULL,
    PRIMARY KEY (shard_kind, bucket)
);

CREATE TABLE careers_journal (
    revision INTEGER PRIMARY KEY CHECK (revision >= 0),
    request_id TEXT NOT NULL UNIQUE,
    operation TEXT NOT NULL,
    request_hash TEXT NOT NULL,
    previous_state_digest TEXT,
    state_digest TEXT NOT NULL,
    result_hash TEXT NOT NULL,
    replay_envelope_version INTEGER NOT NULL CHECK (replay_envelope_version > 0),
    replay_payload_hash TEXT NOT NULL,
    replay_payload_json TEXT NOT NULL,
    projection_version INTEGER NOT NULL CHECK (projection_version > 0),
    projection_hash TEXT NOT NULL,
    projection_json TEXT NOT NULL,
    orchestration_sequence INTEGER NOT NULL CHECK (orchestration_sequence >= 0),
    orchestration_digest TEXT NOT NULL,
    external_authorization_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
";
const MIGRATION_12: &str = "
CREATE TABLE programs_state (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    programs_schema_version INTEGER NOT NULL CHECK (programs_schema_version > 0),
    revision INTEGER NOT NULL CHECK (revision >= 0),
    authoritative_digest TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    program_root_digest TEXT NOT NULL,
    coach_root_digest TEXT NOT NULL,
    contract_root_digest TEXT NOT NULL,
    offer_root_digest TEXT NOT NULL,
    security_root_digest TEXT NOT NULL,
    program_count INTEGER NOT NULL CHECK (program_count >= 0),
    coach_count INTEGER NOT NULL CHECK (coach_count >= 0),
    contract_count INTEGER NOT NULL CHECK (contract_count >= 0),
    offer_count INTEGER NOT NULL CHECK (offer_count >= 0),
    security_count INTEGER NOT NULL CHECK (security_count >= 0),
    source_save_id TEXT NOT NULL,
    season_id TEXT NOT NULL,
    source_world_revision INTEGER NOT NULL CHECK (source_world_revision >= 0),
    source_world_digest TEXT NOT NULL,
    source_basketball_revision INTEGER NOT NULL CHECK (source_basketball_revision >= 0),
    source_basketball_digest TEXT NOT NULL,
    controlled_program_id TEXT NOT NULL,
    controlled_coach_id TEXT,
    authority_mode TEXT NOT NULL CHECK (authority_mode IN ('program', 'coach-career')),
    orchestration_refs_hash TEXT NOT NULL,
    orchestration_refs_json TEXT NOT NULL,
    journal_count INTEGER NOT NULL CHECK (journal_count >= 0),
    audit_digest TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE programs_program_state (
    program_id TEXT PRIMARY KEY,
    bucket INTEGER NOT NULL CHECK (bucket >= 0 AND bucket < 256),
    entity_revision INTEGER NOT NULL CHECK (entity_revision >= 0),
    authoritative_digest TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX programs_program_state_bucket_idx
    ON programs_program_state(bucket, program_id);

CREATE TABLE programs_coach_state (
    coach_id TEXT PRIMARY KEY,
    bucket INTEGER NOT NULL CHECK (bucket >= 0 AND bucket < 256),
    entity_revision INTEGER NOT NULL CHECK (entity_revision >= 0),
    authoritative_digest TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX programs_coach_state_bucket_idx
    ON programs_coach_state(bucket, coach_id);

CREATE TABLE programs_contract_state (
    contract_id TEXT PRIMARY KEY,
    bucket INTEGER NOT NULL CHECK (bucket >= 0 AND bucket < 256),
    entity_revision INTEGER NOT NULL CHECK (entity_revision >= 0),
    authoritative_digest TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX programs_contract_state_bucket_idx
    ON programs_contract_state(bucket, contract_id);

CREATE TABLE programs_job_offer_state (
    offer_id TEXT PRIMARY KEY,
    bucket INTEGER NOT NULL CHECK (bucket >= 0 AND bucket < 256),
    entity_revision INTEGER NOT NULL CHECK (entity_revision >= 0),
    authoritative_digest TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX programs_job_offer_state_bucket_idx
    ON programs_job_offer_state(bucket, offer_id);

CREATE TABLE programs_security_state (
    coach_id TEXT PRIMARY KEY,
    bucket INTEGER NOT NULL CHECK (bucket >= 0 AND bucket < 256),
    entity_revision INTEGER NOT NULL CHECK (entity_revision >= 0),
    authoritative_digest TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX programs_security_state_bucket_idx
    ON programs_security_state(bucket, coach_id);

CREATE TABLE programs_merkle_bucket (
    shard_kind TEXT NOT NULL
        CHECK (shard_kind IN ('program', 'coach', 'contract', 'offer', 'security')),
    bucket INTEGER NOT NULL CHECK (bucket >= 0 AND bucket < 256),
    leaf_count INTEGER NOT NULL CHECK (leaf_count >= 0),
    root_digest TEXT NOT NULL,
    PRIMARY KEY (shard_kind, bucket)
);

CREATE TABLE programs_season_evaluation (
    program_id TEXT NOT NULL,
    season INTEGER NOT NULL CHECK (season >= 0),
    request_id TEXT NOT NULL,
    input_hash TEXT NOT NULL,
    result_hash TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (program_id, season),
    UNIQUE (request_id)
);

CREATE TABLE programs_journal (
    revision INTEGER PRIMARY KEY CHECK (revision >= 0),
    request_id TEXT NOT NULL UNIQUE,
    operation TEXT NOT NULL,
    request_hash TEXT NOT NULL,
    action_digest TEXT NOT NULL,
    previous_state_digest TEXT,
    state_digest TEXT NOT NULL,
    result_hash TEXT NOT NULL,
    replay_envelope_version INTEGER NOT NULL CHECK (replay_envelope_version > 0),
    replay_payload_hash TEXT NOT NULL,
    replay_payload_json TEXT NOT NULL,
    projection_version INTEGER NOT NULL CHECK (projection_version > 0),
    projection_hash TEXT NOT NULL,
    projection_json TEXT NOT NULL,
    orchestration_refs_hash TEXT NOT NULL,
    orchestration_refs_json TEXT NOT NULL,
    previous_audit_digest TEXT,
    audit_digest TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
";
const MIGRATION_13: &str = "
CREATE TABLE postseason_history (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    history_schema_version INTEGER NOT NULL CHECK (history_schema_version > 0),
    revision INTEGER NOT NULL CHECK (revision >= 0),
    completed_season_year INTEGER NOT NULL CHECK (completed_season_year >= 1900),
    authoritative_digest TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE dynasty_control (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    mode TEXT NOT NULL CHECK (mode IN ('program', 'coach-career')),
    program_id TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO dynasty_control (singleton, mode, program_id)
SELECT 1, authority_mode, controlled_program_id
FROM programs_state
WHERE singleton = 1
ON CONFLICT(singleton) DO NOTHING;
";
const MIGRATION_14: &str = "
CREATE TABLE archived_season_game_context (
    season_id TEXT PRIMARY KEY,
    season_year INTEGER NOT NULL CHECK (season_year >= 1900),
    world_schema_version INTEGER NOT NULL CHECK (world_schema_version > 0),
    world_revision INTEGER NOT NULL CHECK (world_revision >= 0),
    world_digest TEXT NOT NULL,
    world_payload_hash TEXT NOT NULL,
    world_payload_json TEXT NOT NULL,
    basketball_schema_version INTEGER NOT NULL CHECK (basketball_schema_version > 0),
    basketball_revision INTEGER NOT NULL CHECK (basketball_revision >= 0),
    basketball_digest TEXT NOT NULL,
    basketball_payload_hash TEXT NOT NULL,
    basketball_payload_json TEXT NOT NULL,
    season_schema_version INTEGER NOT NULL CHECK (season_schema_version > 0),
    season_revision INTEGER NOT NULL CHECK (season_revision >= 0),
    season_digest TEXT NOT NULL,
    season_payload_hash TEXT NOT NULL,
    season_payload_json TEXT NOT NULL,
    archived_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE archived_game_results (
    season_id TEXT NOT NULL,
    game_id TEXT NOT NULL,
    request_id TEXT NOT NULL,
    contract_version INTEGER NOT NULL,
    simulation_version TEXT NOT NULL,
    home_score INTEGER NOT NULL,
    away_score INTEGER NOT NULL,
    overtime_periods INTEGER NOT NULL,
    checksum TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    archived_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (season_id, game_id)
);

CREATE INDEX archived_game_results_game_id_idx
    ON archived_game_results(game_id);

CREATE TABLE archived_detailed_game_results (
    season_id TEXT NOT NULL,
    game_id TEXT NOT NULL,
    engine_version TEXT NOT NULL,
    authoritative_digest TEXT NOT NULL,
    analytics_digest TEXT NOT NULL,
    persisted_season_revision INTEGER NOT NULL CHECK (persisted_season_revision >= 0),
    input_json TEXT NOT NULL,
    result_json TEXT NOT NULL,
    analytics_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    archived_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (season_id, game_id),
    FOREIGN KEY (season_id) REFERENCES archived_season_game_context(season_id)
);

CREATE INDEX archived_detailed_game_results_game_id_idx
    ON archived_detailed_game_results(game_id);
";
const MIGRATION_15: &str = "
CREATE TABLE game_plans (
    season_id TEXT NOT NULL,
    program_id TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision > 0),
    request_id TEXT NOT NULL,
    strategy_digest TEXT NOT NULL,
    strategy_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (season_id, program_id)
);

CREATE TABLE game_plan_journal (
    season_id TEXT NOT NULL,
    program_id TEXT NOT NULL,
    revision INTEGER NOT NULL CHECK (revision > 0),
    request_id TEXT NOT NULL UNIQUE,
    expected_revision INTEGER NOT NULL CHECK (expected_revision >= 0),
    request_hash TEXT NOT NULL,
    strategy_digest TEXT NOT NULL,
    strategy_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (season_id, program_id, revision)
);
";
const MIGRATION_16: &str = "
CREATE TABLE postseason_progress (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    progress_schema_version INTEGER NOT NULL CHECK (progress_schema_version > 0),
    revision INTEGER NOT NULL CHECK (revision >= 0),
    season_id TEXT NOT NULL,
    season_year INTEGER NOT NULL CHECK (season_year >= 1900),
    controlled_program_id TEXT NOT NULL,
    authoritative_digest TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    pending_game_id TEXT,
    pending_home_program_id TEXT,
    pending_away_program_id TEXT,
    pending_result_digest TEXT,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (
        (
            pending_game_id IS NULL
            AND pending_home_program_id IS NULL
            AND pending_away_program_id IS NULL
            AND pending_result_digest IS NULL
        )
        OR (
            pending_game_id IS NOT NULL
            AND pending_home_program_id IS NOT NULL
            AND pending_away_program_id IS NOT NULL
        )
    )
);

CREATE TABLE postseason_progress_journal (
    revision INTEGER PRIMARY KEY CHECK (revision >= 0),
    request_id TEXT NOT NULL UNIQUE,
    operation TEXT NOT NULL,
    request_hash TEXT NOT NULL,
    previous_state_digest TEXT,
    state_digest TEXT NOT NULL,
    replay_payload_hash TEXT NOT NULL,
    replay_payload_json TEXT NOT NULL,
    orchestration_sequence INTEGER NOT NULL CHECK (orchestration_sequence >= 0),
    orchestration_digest TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
";
const MIGRATION_17: &str = "
CREATE TABLE careers_completed_season_archive (
    season_year INTEGER PRIMARY KEY CHECK (season_year >= 1900 AND season_year <= 9999),
    season_id TEXT NOT NULL UNIQUE,
    archive_schema_version INTEGER NOT NULL CHECK (archive_schema_version > 0),
    source_world_revision INTEGER NOT NULL CHECK (source_world_revision >= 0),
    source_basketball_revision INTEGER NOT NULL CHECK (source_basketball_revision >= 0),
    archive_digest TEXT NOT NULL,
    uncompressed_length INTEGER NOT NULL
        CHECK (uncompressed_length > 0 AND uncompressed_length <= 33554432),
    uncompressed_hash TEXT NOT NULL,
    stored_length INTEGER NOT NULL
        CHECK (stored_length > 0 AND stored_length <= 8388608),
    stored_hash TEXT NOT NULL,
    payload_zstd BLOB NOT NULL,
    storage_digest TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
";
const MIGRATION_18: &str = "
CREATE TABLE league_memory_state (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    schema_version INTEGER NOT NULL CHECK (schema_version > 0),
    revision INTEGER NOT NULL CHECK (revision >= 0),
    authoritative_digest TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    journal_count INTEGER NOT NULL DEFAULT 0 CHECK (journal_count >= 0),
    audit_digest TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE league_memory_journal (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    state_revision INTEGER NOT NULL CHECK (state_revision >= 0),
    request_id TEXT NOT NULL UNIQUE,
    operation TEXT NOT NULL,
    request_hash TEXT NOT NULL,
    previous_state_digest TEXT,
    state_digest TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    previous_audit_digest TEXT,
    audit_digest TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE league_memory_events (
    event_id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    season_id TEXT NOT NULL,
    season_year INTEGER NOT NULL CHECK (season_year >= 2020),
    day INTEGER NOT NULL CHECK (day >= 0 AND day <= 365),
    source_id TEXT NOT NULL,
    source_digest TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1))
);

CREATE INDEX league_memory_events_page_idx
ON league_memory_events(season_id, kind, day DESC, event_id DESC);

CREATE INDEX league_memory_events_unread_idx
ON league_memory_events(season_id, kind, is_read);
";
const MIGRATION_19: &str = "
CREATE TABLE game_plan_overrides (
    season_id TEXT NOT NULL,
    program_id TEXT NOT NULL,
    game_id TEXT NOT NULL CHECK (length(game_id) > 0 AND length(game_id) <= 128),
    revision INTEGER NOT NULL CHECK (revision > 0),
    request_id TEXT NOT NULL CHECK (length(request_id) > 0 AND length(request_id) <= 128),
    strategy_digest TEXT NOT NULL,
    strategy_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (season_id, program_id, game_id)
);

CREATE TABLE game_plan_override_journal (
    season_id TEXT NOT NULL,
    program_id TEXT NOT NULL,
    game_id TEXT NOT NULL CHECK (length(game_id) > 0 AND length(game_id) <= 128),
    revision INTEGER NOT NULL CHECK (revision > 0),
    request_id TEXT NOT NULL UNIQUE
        CHECK (length(request_id) > 0 AND length(request_id) <= 128),
    operation TEXT NOT NULL CHECK (operation IN ('save', 'clear')),
    expected_revision INTEGER NOT NULL CHECK (expected_revision >= 0),
    request_hash TEXT NOT NULL,
    strategy_digest TEXT NOT NULL,
    strategy_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (season_id, program_id, game_id, revision)
);
";
const MIGRATION_20: &str = "
CREATE TABLE IF NOT EXISTS editor_pack_state (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    editor_schema_version INTEGER NOT NULL CHECK (editor_schema_version > 0),
    revision INTEGER NOT NULL CHECK (revision > 0),
    source_topology_digest TEXT NOT NULL,
    resolved_state_digest TEXT NOT NULL,
    asset_catalog_digest TEXT NOT NULL,
    authoritative_digest TEXT NOT NULL,
    resolved_state_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS editor_pack_audit (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    receipt_count INTEGER NOT NULL CHECK (receipt_count >= 0),
    audit_digest TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO editor_pack_audit(singleton, receipt_count, audit_digest)
VALUES (1, 0, '');

CREATE TABLE IF NOT EXISTS editor_pack_receipts (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    request_id TEXT NOT NULL UNIQUE
        CHECK (length(request_id) > 0 AND length(request_id) <= 128),
    decision TEXT NOT NULL CHECK (decision IN ('apply', 'reject')),
    request_hash TEXT NOT NULL,
    source_revision INTEGER NOT NULL CHECK (source_revision >= 0),
    source_state_digest TEXT NOT NULL,
    source_history_digest TEXT NOT NULL,
    source_asset_catalog_digest TEXT NOT NULL,
    pack_id TEXT NOT NULL,
    pack_version TEXT NOT NULL,
    pack_content_hash TEXT NOT NULL,
    preview_digest TEXT NOT NULL,
    plan_digest TEXT NOT NULL,
    outcome TEXT NOT NULL CHECK (outcome IN ('applied', 'rejected')),
    resulting_revision INTEGER NOT NULL CHECK (resulting_revision >= 0),
    resulting_state_digest TEXT NOT NULL,
    result_hash TEXT NOT NULL,
    result_json TEXT NOT NULL,
    previous_receipt_digest TEXT NOT NULL,
    receipt_digest TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
";
const MIGRATION_21: &str = "
CREATE TABLE live_game_session_checkpoint (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    checkpoint_schema_version INTEGER NOT NULL CHECK (checkpoint_schema_version > 0),
    session_version TEXT NOT NULL,
    session_id TEXT NOT NULL UNIQUE,
    game_id TEXT NOT NULL UNIQUE,
    program_id TEXT NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('watch', 'liveCoach')),
    snapshot_digest TEXT NOT NULL,
    authority_kind TEXT NOT NULL CHECK (authority_kind IN ('regularSeason', 'postseason')),
    authority_revision INTEGER NOT NULL CHECK (authority_revision >= 0),
    authority_digest TEXT,
    payload_digest TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (
        (authority_kind = 'regularSeason' AND authority_digest IS NULL)
        OR
        (authority_kind = 'postseason' AND authority_digest IS NOT NULL)
    )
);
";

#[derive(Debug, Error)]
pub enum PersistenceError {
    #[error(transparent)]
    Database(#[from] rusqlite::Error),
    #[error(transparent)]
    Serialization(#[from] serde_json::Error),
    #[error(transparent)]
    InvalidResult(#[from] ModelError),
    #[error(transparent)]
    InvalidWorldModel(#[from] WorldModelError),
    #[error(transparent)]
    InvalidWorldState(#[from] WorldStateError),
    #[error(transparent)]
    BasketballGeneration(#[from] BasketballGenerationError),
    #[error(transparent)]
    InvalidBasketballState(#[from] BasketballStateError),
    #[error(transparent)]
    SeasonGeneration(#[from] SeasonGenerationError),
    #[error(transparent)]
    InvalidSeasonState(#[from] SeasonStateError),
    #[error(transparent)]
    InvalidPackState(#[from] PackStateError),
    #[error("editor pack validation failed: {0}")]
    InvalidEditorPack(String),
    #[error("the stored editor pack projection or receipt chain failed integrity validation")]
    EditorPackDigestMismatch,
    #[error("the editor pack authority changed after preview")]
    EditorPackRevisionConflict,
    #[error("the editor pack request ID conflicts with an earlier request")]
    EditorPackRequestConflict,
    #[error("the editor pack preview is stale or does not match the decision")]
    EditorPackStalePreview,
    #[error(transparent)]
    Storage(#[from] sim_storage::StorageError),
    #[error("the save database path has no file name: {0:?}")]
    InvalidSavePath(PathBuf),
    #[error("the save database parent directory could not be resolved: {path:?}: {source}")]
    SavePathResolution {
        path: PathBuf,
        source: std::io::Error,
    },
    #[error("save schema version {0} is newer than this application supports")]
    FutureSchema(i64),
    #[error("save migration history is missing, out of order, or inconsistent")]
    InvalidMigrationHistory,
    #[error("authoritative digest verification failed for game {0}")]
    DigestMismatch(String),
    #[error("finalized game {0} conflicts with an existing authoritative result")]
    FinalizedGameConflict(String),
    #[error("the save already contains an authoritative world")]
    WorldAlreadyExists,
    #[error("the save does not contain an authoritative world")]
    WorldNotFound,
    #[error("the stored world digest does not match its authoritative payload")]
    WorldDigestMismatch,
    #[error("the save does not contain authoritative basketball state")]
    BasketballNotFound,
    #[error("basketball state exists without an authoritative world")]
    OrphanedBasketballState,
    #[error("the stored basketball digest does not match its authoritative payload")]
    BasketballDigestMismatch,
    #[error("the save does not contain authoritative season state")]
    SeasonNotFound,
    #[error("season state exists without an authoritative world")]
    OrphanedSeasonState,
    #[error("the stored season digest does not match its authoritative payload")]
    SeasonDigestMismatch,
    #[error("the save does not contain pack provenance")]
    PackProvenanceNotFound,
    #[error("the save uses legacy generated provenance, not an imported data pack")]
    ImportedPackStateRequired,
    #[error("the stored imported pack revision changed during an update")]
    PackRevisionConflict,
    #[error("the stored world revision changed during an update")]
    WorldRevisionConflict,
    #[error("world revision exceeds the supported SQLite integer range")]
    WorldRevisionOverflow,
    #[error("basketball revision exceeds the supported SQLite integer range")]
    BasketballRevisionOverflow,
    #[error("the stored basketball revision changed during an update")]
    BasketballRevisionConflict,
    #[error("rotation program {0} was not found in the authoritative basketball state")]
    RotationProgramNotFound(String),
    #[error("the stored season revision changed during an update")]
    SeasonRevisionConflict,
    #[error("season revision exceeds the supported SQLite integer range")]
    SeasonRevisionOverflow,
    #[error("the save does not contain an orchestration checkpoint")]
    OrchestrationNotFound,
    #[error("the stored orchestration checkpoint failed integrity validation")]
    OrchestrationDigestMismatch,
    #[error("the stored orchestration checkpoint changed during an update")]
    OrchestrationRevisionConflict,
    #[error("the orchestration checkpoint boundary was cancelled")]
    OrchestrationCancelled,
    #[error("orchestration boundary validation failed: {0}")]
    InvalidOrchestrationBoundary(String),
    #[error("the save does not contain recruiting state")]
    RecruitingNotFound,
    #[error("the save already contains recruiting state")]
    RecruitingAlreadyExists,
    #[error("the stored recruiting state failed integrity validation")]
    RecruitingDigestMismatch,
    #[error("the stored recruiting state changed during an update")]
    RecruitingRevisionConflict,
    #[error("the recruiting command request ID conflicts with an earlier request")]
    RecruitingRequestConflict,
    #[error("the recruiting mutation was cancelled")]
    RecruitingCancelled,
    #[error("recruiting state validation failed: {0}")]
    InvalidRecruitingState(String),
    #[error("the save does not contain economy state")]
    EconomyNotFound,
    #[error("the save already contains economy state")]
    EconomyAlreadyExists,
    #[error("the stored economy state failed integrity validation")]
    EconomyDigestMismatch,
    #[error("the stored economy state changed during an update")]
    EconomyRevisionConflict,
    #[error("the economy command request ID conflicts with an earlier request")]
    EconomyRequestConflict,
    #[error("the economy mutation was cancelled")]
    EconomyCancelled,
    #[error("economy state validation failed: {0}")]
    InvalidEconomyState(String),
    #[error("the recruiting and economy mutation was cancelled")]
    RecruitingEconomyCancelled,
    #[error("the save does not contain development state")]
    DevelopmentNotFound,
    #[error("the save already contains development state")]
    DevelopmentAlreadyExists,
    #[error("the stored development state failed integrity validation")]
    DevelopmentDigestMismatch,
    #[error("the stored development state changed during an update")]
    DevelopmentRevisionConflict,
    #[error("the development command request ID conflicts with an earlier request")]
    DevelopmentRequestConflict,
    #[error("the development mutation was cancelled")]
    DevelopmentCancelled,
    #[error("development state validation failed: {0}")]
    InvalidDevelopmentState(String),
    #[error("the save does not contain careers state")]
    CareersNotFound,
    #[error("the save already contains careers state")]
    CareersAlreadyExists,
    #[error("the stored careers state failed integrity validation")]
    CareersDigestMismatch,
    #[error("the stored careers state changed during an update")]
    CareersRevisionConflict,
    #[error("the careers command request ID conflicts with an earlier request")]
    CareersRequestConflict,
    #[error("the careers command was cancelled")]
    CareersCancelled,
    #[error("careers state validation failed: {0}")]
    InvalidCareersState(String),
    #[error("careers operation requires an unavailable atomic authority: {0}")]
    CareersAtomicAuthorityUnavailable(String),
    #[error("the save does not contain programs state")]
    ProgramsNotFound,
    #[error("the save already contains programs state")]
    ProgramsAlreadyExists,
    #[error("the stored programs state failed integrity validation")]
    ProgramsDigestMismatch,
    #[error("the stored programs state changed during an update")]
    ProgramsRevisionConflict,
    #[error("the programs command request ID conflicts with an earlier request")]
    ProgramsRequestConflict,
    #[error("the programs command was cancelled")]
    ProgramsCancelled,
    #[error("programs state validation failed: {0}")]
    InvalidProgramsState(String),
    #[error("programs operation requires an unavailable atomic authority: {0}")]
    ProgramsAtomicAuthorityUnavailable(String),
    #[error("the save does not contain league-memory state")]
    LeagueMemoryNotFound,
    #[error("the stored league-memory projection failed integrity validation")]
    LeagueMemoryDigestMismatch,
    #[error("the stored league-memory projection changed before the command committed")]
    LeagueMemoryRevisionConflict,
    #[error("the league-memory request ID conflicts with an earlier request")]
    LeagueMemoryRequestConflict,
    #[error("league-memory state validation failed: {0}")]
    InvalidLeagueMemoryState(String),
    #[error("the stored postseason history failed integrity validation")]
    PostseasonHistoryDigestMismatch,
    #[error("the stored postseason history changed during season rollover")]
    PostseasonHistoryRevisionConflict,
    #[error("the stored postseason progress failed integrity validation")]
    PostseasonProgressDigestMismatch,
    #[error("the stored postseason progress changed during an update")]
    PostseasonProgressRevisionConflict,
    #[error("the postseason progress request ID conflicts with an earlier request")]
    PostseasonProgressRequestConflict,
    #[error("the postseason progress mutation was cancelled")]
    PostseasonProgressCancelled,
    #[error("postseason progress validation failed: {0}")]
    InvalidPostseasonProgress(String),
    #[error("the stored game plan failed integrity validation")]
    GamePlanDigestMismatch,
    #[error("the stored game plan changed during an update")]
    GamePlanRevisionConflict,
    #[error("the game plan command request ID conflicts with an earlier request")]
    GamePlanRequestConflict,
    #[error("game plans can only be saved for the controlled program and current season")]
    InvalidGamePlanAuthority,
    #[error(
        "season rollover requires a completed current season and the immediately following year"
    )]
    InvalidSeasonRollover,
    #[error("season rollover was cancelled before its atomic commit")]
    SeasonRolloverCancelled,
    #[error(transparent)]
    InvalidDetailedGame(#[from] sim_core::DetailedSimulationError),
    #[error("detailed game {0} failed authoritative digest verification")]
    DetailedGameDigestMismatch(String),
    #[error("analytics for detailed game {0} failed digest verification")]
    AnalyticsDigestMismatch(String),
    #[error("detailed game {0} conflicts with an existing authoritative result")]
    DetailedGameConflict(String),
    #[error("detailed game {0} does not match the scheduled home and away programs")]
    DetailedGameProgramMismatch(String),
    #[error("the stored live game checkpoint failed integrity validation")]
    LiveSessionCheckpointDigestMismatch,
    #[error("the live game checkpoint changed during an update")]
    LiveSessionCheckpointConflict,
    #[error("live game checkpoint validation failed: {0}")]
    InvalidLiveSessionCheckpoint(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorldAdvanceResult {
    pub calendar: CalendarAdvance,
    pub snapshot: WorldSnapshot,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DetailedGameRecord {
    pub input: DetailedGameInput,
    pub result: DetailedGameResult,
    pub analytics: PostgameAnalyticsPackage,
    pub persisted_season_revision: u64,
}

pub const LIVE_SESSION_CHECKPOINT_SCHEMA_VERSION: u16 = 1;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LiveSessionCheckpointRecord {
    pub checkpoint_schema_version: u16,
    pub session_version: String,
    pub session_id: String,
    pub game_id: String,
    pub program_id: String,
    pub mode: String,
    pub snapshot_digest: String,
    pub authority_kind: String,
    pub authority_revision: u64,
    pub authority_digest: Option<String>,
    pub payload_digest: String,
    pub payload_json: String,
}

impl LiveSessionCheckpointRecord {
    pub fn computed_payload_digest(&self) -> Result<String, PersistenceError> {
        let bytes = serde_json::to_vec(&(
            "cbb-dynasty/live-session-checkpoint-record/v1",
            self.checkpoint_schema_version,
            &self.session_version,
            &self.session_id,
            &self.game_id,
            &self.program_id,
            &self.mode,
            &self.snapshot_digest,
            &self.authority_kind,
            self.authority_revision,
            &self.authority_digest,
            &self.payload_json,
        ))?;
        Ok(blake3::hash(&bytes).to_hex().to_string())
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ArchivedGameSeasonContext {
    pub save: AuthoritativeSaveSnapshot,
    pub season: SeasonSnapshot,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OrchestrationCheckpointRecord {
    pub boundary_schema_version: u16,
    pub engine_version: String,
    pub sequence: u64,
    pub request_id: String,
    pub world_revision: u64,
    pub season_revision: u64,
    pub world_digest: String,
    pub season_digest: String,
    pub previous_checkpoint_digest: Option<String>,
    pub checkpoint_digest: String,
    pub payload_json: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PostseasonHistoryRecord {
    pub history_schema_version: u16,
    pub revision: u64,
    pub completed_season_year: u16,
    pub authoritative_digest: String,
    pub payload_json: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DynastyControlRecord {
    pub mode: String,
    pub program_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GamePlanRecord {
    pub season_id: String,
    pub program_id: String,
    pub revision: u64,
    pub strategy_digest: String,
    pub strategy: GameStrategy,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GamePlanOverrideRecord {
    pub season_id: String,
    pub program_id: String,
    pub game_id: String,
    pub revision: u64,
    pub strategy_digest: String,
    pub strategy: GameStrategy,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum GamePlanStrategySource {
    GeneratedDefault,
    SeasonDefault,
    GameOverride,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GamePlanSelection {
    pub season_id: String,
    pub program_id: String,
    pub game_id: Option<String>,
    /// Revision of the exact scope that a subsequent save must compare.
    pub revision: u64,
    pub persisted: bool,
    pub strategy_source: GamePlanStrategySource,
    pub strategy: Option<GameStrategy>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GamePlanPersistenceResult {
    pub record: GamePlanRecord,
    pub idempotent_replay: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GamePlanOverridePersistenceResult {
    pub record: GamePlanOverrideRecord,
    pub idempotent_replay: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GamePlanOverrideClearResult {
    pub selection: GamePlanSelection,
    pub idempotent_replay: bool,
    pub cancelled: bool,
}

type OrchestrationCheckpointBuilder<'a> = Box<
    dyn FnOnce(
            &WorldSnapshot,
            &SeasonSnapshot,
            &OrchestrationCheckpointRecord,
        ) -> Result<OrchestrationCheckpointRecord, String>
        + 'a,
>;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecruitingPersistenceResult {
    pub state: RecruitingState,
    pub checkpoint: OrchestrationCheckpointRecord,
    pub idempotent_replay: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EconomyPersistenceResult {
    pub state: EconomyState,
    pub checkpoint: OrchestrationCheckpointRecord,
    pub idempotent_replay: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecruitingEconomyPersistenceResult {
    pub recruiting: RecruitingState,
    pub economy: EconomyState,
    pub checkpoint: OrchestrationCheckpointRecord,
    pub idempotent_replay: bool,
}

/// Owns SQLite connection, migration, WAL, and transaction boundaries.
///
/// The Electron main process chooses the save path and passes it to the isolated
/// utility process. Only this Rust layer opens the database. A completed
/// in-memory simulation is persisted as one controlled batch; the renderer
/// never receives a database path and no possession performs an individual
/// write.
pub struct SaveStore {
    connection: Connection,
}

const SAVE_DATABASE_BUSY_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(30);

fn secure_database_path(path: &Path) -> Result<PathBuf, PersistenceError> {
    let file_name = path
        .file_name()
        .ok_or_else(|| PersistenceError::InvalidSavePath(path.to_path_buf()))?;
    let parent = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let canonical_parent =
        parent
            .canonicalize()
            .map_err(|source| PersistenceError::SavePathResolution {
                path: parent.to_path_buf(),
                source,
            })?;
    Ok(canonical_parent.join(file_name))
}

impl SaveStore {
    pub fn inspect_schema_version(path: &Path) -> Result<u32, PersistenceError> {
        if !path.exists() {
            return Ok(0);
        }
        let secure_path = secure_database_path(path)?;
        let connection = Connection::open_with_flags(
            secure_path,
            OpenFlags::SQLITE_OPEN_READ_ONLY
                | OpenFlags::SQLITE_OPEN_NO_MUTEX
                | OpenFlags::SQLITE_OPEN_NOFOLLOW,
        )?;
        let raw: i64 = connection.pragma_query_value(None, "user_version", |row| row.get(0))?;
        u32::try_from(raw).map_err(|_| PersistenceError::InvalidMigrationHistory)
    }

    pub fn load_live_session_checkpoint(
        &self,
    ) -> Result<Option<LiveSessionCheckpointRecord>, PersistenceError> {
        let record = self
            .connection
            .query_row(
                "SELECT
                    checkpoint_schema_version,
                    session_version,
                    session_id,
                    game_id,
                    program_id,
                    mode,
                    snapshot_digest,
                    authority_kind,
                    authority_revision,
                    authority_digest,
                    payload_digest,
                    payload_json
                 FROM live_game_session_checkpoint
                 WHERE singleton = 1",
                [],
                |row| {
                    Ok(LiveSessionCheckpointRecord {
                        checkpoint_schema_version: row.get(0)?,
                        session_version: row.get(1)?,
                        session_id: row.get(2)?,
                        game_id: row.get(3)?,
                        program_id: row.get(4)?,
                        mode: row.get(5)?,
                        snapshot_digest: row.get(6)?,
                        authority_kind: row.get(7)?,
                        authority_revision: row.get(8)?,
                        authority_digest: row.get(9)?,
                        payload_digest: row.get(10)?,
                        payload_json: row.get(11)?,
                    })
                },
            )
            .optional()?;
        record
            .map(|record| {
                validate_live_session_checkpoint_record(&record)?;
                Ok(record)
            })
            .transpose()
    }

    /// Creates or compare-and-swap replaces the one active live session.
    /// `expected` is `(session_id, snapshot_digest, payload_digest)`.
    pub fn replace_live_session_checkpoint(
        &mut self,
        expected: Option<(&str, &str, &str)>,
        record: &LiveSessionCheckpointRecord,
    ) -> Result<(), PersistenceError> {
        validate_live_session_checkpoint_record(record)?;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        match expected {
            None => {
                let exists = transaction.query_row(
                    "SELECT EXISTS (
                        SELECT 1 FROM live_game_session_checkpoint WHERE singleton = 1
                    )",
                    [],
                    |row| row.get::<_, bool>(0),
                )?;
                if exists {
                    return Err(PersistenceError::LiveSessionCheckpointConflict);
                }
                transaction.execute(
                    "INSERT INTO live_game_session_checkpoint (
                        singleton,
                        checkpoint_schema_version,
                        session_version,
                        session_id,
                        game_id,
                        program_id,
                        mode,
                        snapshot_digest,
                        authority_kind,
                        authority_revision,
                        authority_digest,
                        payload_digest,
                        payload_json
                    ) VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                    params![
                        record.checkpoint_schema_version,
                        record.session_version,
                        record.session_id,
                        record.game_id,
                        record.program_id,
                        record.mode,
                        record.snapshot_digest,
                        record.authority_kind,
                        record.authority_revision,
                        record.authority_digest,
                        record.payload_digest,
                        record.payload_json,
                    ],
                )?;
            }
            Some((expected_session_id, expected_snapshot_digest, expected_payload_digest)) => {
                let changed = transaction.execute(
                    "UPDATE live_game_session_checkpoint
                     SET checkpoint_schema_version = ?1,
                         session_version = ?2,
                         session_id = ?3,
                         game_id = ?4,
                         program_id = ?5,
                         mode = ?6,
                         snapshot_digest = ?7,
                         authority_kind = ?8,
                         authority_revision = ?9,
                         authority_digest = ?10,
                         payload_digest = ?11,
                         payload_json = ?12,
                         updated_at = CURRENT_TIMESTAMP
                     WHERE singleton = 1
                       AND session_id = ?13
                       AND snapshot_digest = ?14
                       AND payload_digest = ?15",
                    params![
                        record.checkpoint_schema_version,
                        record.session_version,
                        record.session_id,
                        record.game_id,
                        record.program_id,
                        record.mode,
                        record.snapshot_digest,
                        record.authority_kind,
                        record.authority_revision,
                        record.authority_digest,
                        record.payload_digest,
                        record.payload_json,
                        expected_session_id,
                        expected_snapshot_digest,
                        expected_payload_digest,
                    ],
                )?;
                if changed != 1 {
                    return Err(PersistenceError::LiveSessionCheckpointConflict);
                }
            }
        }
        transaction.commit()?;
        Ok(())
    }

    pub fn delete_live_session_checkpoint(
        &mut self,
        expected_session_id: &str,
        expected_snapshot_digest: &str,
        expected_payload_digest: &str,
    ) -> Result<(), PersistenceError> {
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let deleted = transaction.execute(
            "DELETE FROM live_game_session_checkpoint
             WHERE singleton = 1
               AND session_id = ?1
               AND snapshot_digest = ?2
               AND payload_digest = ?3",
            params![
                expected_session_id,
                expected_snapshot_digest,
                expected_payload_digest
            ],
        )?;
        if deleted != 1 {
            return Err(PersistenceError::LiveSessionCheckpointConflict);
        }
        transaction.commit()?;
        Ok(())
    }

    pub fn open(path: &Path) -> Result<Self, PersistenceError> {
        let secure_path = secure_database_path(path)?;
        let connection = Connection::open_with_flags(
            secure_path,
            OpenFlags::SQLITE_OPEN_READ_WRITE
                | OpenFlags::SQLITE_OPEN_CREATE
                | OpenFlags::SQLITE_OPEN_NOFOLLOW,
        )?;
        connection.busy_timeout(SAVE_DATABASE_BUSY_TIMEOUT)?;
        let schema_version: i64 =
            connection.pragma_query_value(None, "user_version", |row| row.get(0))?;
        if schema_version > LATEST_SCHEMA_VERSION {
            return Err(PersistenceError::FutureSchema(schema_version));
        }
        if (1..LATEST_SCHEMA_VERSION).contains(&schema_version) {
            create_automatic_backup(&connection)?;
        }
        let current_journal_mode: String =
            connection.pragma_query_value(None, "journal_mode", |row| row.get(0))?;
        if !current_journal_mode.eq_ignore_ascii_case("wal") {
            connection.pragma_update(None, "journal_mode", "WAL")?;
        }
        connection.pragma_update(None, "synchronous", "NORMAL")?;
        connection.pragma_update(None, "foreign_keys", "ON")?;
        connection.pragma_update(None, "temp_store", "MEMORY")?;
        connection.pragma_update(None, "cache_size", -16_000)?;

        let mut store = Self { connection };
        store.migrate(schema_version)?;
        store.verify_migration_history()?;
        Ok(store)
    }

    fn migrate(&mut self, from_version: i64) -> Result<(), PersistenceError> {
        if !(0..=LATEST_SCHEMA_VERSION).contains(&from_version) {
            return Err(PersistenceError::InvalidMigrationHistory);
        }

        if from_version < 1 {
            let transaction = self
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            transaction.execute_batch(MIGRATION_1)?;
            transaction.execute(
                "INSERT OR IGNORE INTO schema_migrations(version) VALUES (1)",
                [],
            )?;
            transaction.execute(
                "INSERT INTO save_metadata (
                    singleton,
                    schema_version,
                    contract_version,
                    simulation_version,
                    ruleset_version,
                    rng_version,
                    pack_schema_version,
                    generated_universe_version
                ) VALUES (1, 1, ?1, ?2, ?3, ?4, 1, ?5)",
                params![
                    CONTRACT_VERSION,
                    SIMULATION_VERSION,
                    DEFAULT_RULESET_VERSION,
                    RNG_VERSION,
                    UNIVERSE_GENERATOR_VERSION
                ],
            )?;
            transaction.pragma_update(None, "user_version", 1)?;
            transaction.commit()?;
        }

        if from_version < 2 {
            let transaction = self
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            transaction.execute_batch(MIGRATION_2)?;
            transaction.execute(
                "INSERT OR IGNORE INTO schema_migrations(version) VALUES (2)",
                [],
            )?;
            transaction.execute(
                "UPDATE save_metadata
                 SET schema_version = 2,
                     ruleset_version = ?1,
                     rng_version = ?2,
                     generated_universe_version = ?3,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE singleton = 1",
                params![
                    DEFAULT_RULESET_VERSION,
                    RNG_VERSION,
                    UNIVERSE_GENERATOR_VERSION
                ],
            )?;
            transaction.pragma_update(None, "user_version", 2)?;
            transaction.commit()?;
        }

        if from_version < 3 {
            let transaction = self
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            transaction.execute_batch(MIGRATION_3)?;
            transaction.execute(
                "INSERT OR IGNORE INTO schema_migrations(version) VALUES (3)",
                [],
            )?;
            transaction.execute(
                "UPDATE save_metadata
                 SET schema_version = 3,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE singleton = 1",
                [],
            )?;
            transaction.pragma_update(None, "user_version", 3)?;
            transaction.commit()?;
        }

        if from_version < 4 {
            let transaction = self
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            transaction.execute_batch(MIGRATION_4)?;
            transaction.execute(
                "INSERT OR IGNORE INTO schema_migrations(version) VALUES (4)",
                [],
            )?;
            transaction.execute(
                "UPDATE save_metadata
                 SET schema_version = 4,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE singleton = 1",
                [],
            )?;
            transaction.pragma_update(None, "user_version", 4)?;
            transaction.commit()?;
        }
        if from_version < 5 {
            let transaction = self
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            transaction.execute_batch(MIGRATION_5)?;
            transaction.execute(
                "INSERT OR IGNORE INTO schema_migrations(version) VALUES (5)",
                [],
            )?;
            transaction.execute(
                "UPDATE save_metadata
                 SET schema_version = 5,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE singleton = 1",
                [],
            )?;
            transaction.pragma_update(None, "user_version", 5)?;
            transaction.commit()?;
        }
        if from_version < 6 {
            let transaction = self
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            transaction.execute_batch(MIGRATION_6)?;
            transaction.execute(
                "INSERT INTO pack_state (
                    singleton,
                    provenance_kind,
                    revision,
                    legacy_generated_universe_version
                )
                SELECT
                    1,
                    'legacy-generated',
                    world_state.revision,
                    save_metadata.generated_universe_version
                FROM world_state
                JOIN save_metadata ON save_metadata.singleton = 1
                WHERE world_state.singleton = 1",
                [],
            )?;
            transaction.execute(
                "INSERT OR IGNORE INTO schema_migrations(version) VALUES (6)",
                [],
            )?;
            transaction.execute(
                "UPDATE save_metadata
                 SET schema_version = 6,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE singleton = 1",
                [],
            )?;
            transaction.pragma_update(None, "user_version", 6)?;
            transaction.commit()?;
        }
        if from_version < 7 {
            let transaction = self
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            transaction.execute_batch(MIGRATION_7)?;
            transaction.execute(
                "INSERT OR IGNORE INTO schema_migrations(version) VALUES (7)",
                [],
            )?;
            transaction.execute(
                "UPDATE save_metadata
                 SET schema_version = 7,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE singleton = 1",
                [],
            )?;
            transaction.pragma_update(None, "user_version", 7)?;
            transaction.commit()?;
        }
        if from_version < 8 {
            let transaction = self
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            transaction.execute_batch(MIGRATION_8)?;
            transaction.execute(
                "INSERT OR IGNORE INTO schema_migrations(version) VALUES (8)",
                [],
            )?;
            transaction.execute(
                "UPDATE save_metadata
                 SET schema_version = 8,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE singleton = 1",
                [],
            )?;
            transaction.pragma_update(None, "user_version", 8)?;
            transaction.commit()?;
        }
        if from_version < 9 {
            let transaction = self
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            transaction.execute_batch(MIGRATION_9)?;
            transaction.execute(
                "INSERT OR IGNORE INTO schema_migrations(version) VALUES (9)",
                [],
            )?;
            transaction.execute(
                "UPDATE save_metadata
                 SET schema_version = 9,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE singleton = 1",
                [],
            )?;
            transaction.pragma_update(None, "user_version", 9)?;
            transaction.commit()?;
        }
        if from_version < 10 {
            let transaction = self
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            transaction.execute_batch(MIGRATION_10)?;
            transaction.execute(
                "INSERT OR IGNORE INTO schema_migrations(version) VALUES (10)",
                [],
            )?;
            transaction.execute(
                "UPDATE save_metadata
                 SET schema_version = 10,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE singleton = 1",
                [],
            )?;
            transaction.pragma_update(None, "user_version", 10)?;
            transaction.commit()?;
        }
        if from_version < 11 {
            let transaction = self
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            transaction.execute_batch(MIGRATION_11)?;
            transaction.execute(
                "INSERT OR IGNORE INTO schema_migrations(version) VALUES (11)",
                [],
            )?;
            transaction.execute(
                "UPDATE save_metadata
                 SET schema_version = 11,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE singleton = 1",
                [],
            )?;
            transaction.pragma_update(None, "user_version", 11)?;
            transaction.commit()?;
        }
        if from_version < 12 {
            let transaction = self
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            transaction.execute_batch(MIGRATION_12)?;
            transaction.execute(
                "INSERT OR IGNORE INTO schema_migrations(version) VALUES (12)",
                [],
            )?;
            transaction.execute(
                "UPDATE save_metadata
                 SET schema_version = 12,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE singleton = 1",
                [],
            )?;
            transaction.pragma_update(None, "user_version", 12)?;
            transaction.commit()?;
        }
        if from_version < 13 {
            let transaction = self
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            transaction.execute_batch(MIGRATION_13)?;
            transaction.execute(
                "INSERT OR IGNORE INTO schema_migrations(version) VALUES (13)",
                [],
            )?;
            transaction.execute(
                "UPDATE save_metadata
                 SET schema_version = 13,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE singleton = 1",
                [],
            )?;
            transaction.pragma_update(None, "user_version", 13)?;
            transaction.commit()?;
        }
        if from_version < 14 {
            let transaction = self
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            transaction.execute_batch(MIGRATION_14)?;
            transaction.execute(
                "INSERT OR IGNORE INTO schema_migrations(version) VALUES (14)",
                [],
            )?;
            transaction.execute(
                "UPDATE save_metadata
                 SET schema_version = 14,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE singleton = 1",
                [],
            )?;
            transaction.pragma_update(None, "user_version", 14)?;
            transaction.commit()?;
        }
        if from_version < 15 {
            let transaction = self
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            transaction.execute_batch(MIGRATION_15)?;
            transaction.execute(
                "INSERT OR IGNORE INTO schema_migrations(version) VALUES (15)",
                [],
            )?;
            transaction.execute(
                "UPDATE save_metadata
                 SET schema_version = 15,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE singleton = 1",
                [],
            )?;
            transaction.pragma_update(None, "user_version", 15)?;
            transaction.commit()?;
        }
        if from_version < 16 {
            let transaction = self
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            transaction.execute_batch(MIGRATION_16)?;
            transaction.execute(
                "INSERT OR IGNORE INTO schema_migrations(version) VALUES (16)",
                [],
            )?;
            transaction.execute(
                "UPDATE save_metadata
                 SET schema_version = 16,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE singleton = 1",
                [],
            )?;
            transaction.pragma_update(None, "user_version", 16)?;
            transaction.commit()?;
        }
        if from_version < 17 {
            let transaction = self
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            let archive_column_count = transaction.query_row(
                "SELECT count(*)
                 FROM pragma_table_info('careers_state')
                 WHERE name IN (
                    'completed_archive_count',
                    'completed_archive_root_digest'
                 )",
                [],
                |row| row.get::<_, u8>(0),
            )?;
            if archive_column_count == 0 {
                transaction.execute_batch(
                    "ALTER TABLE careers_state
                         ADD COLUMN completed_archive_count INTEGER NOT NULL DEFAULT 0
                         CHECK (
                             completed_archive_count >= 0
                             AND completed_archive_count <= 128
                         );
                     ALTER TABLE careers_state
                         ADD COLUMN completed_archive_root_digest TEXT NOT NULL DEFAULT '';",
                )?;
            } else if archive_column_count != 2 {
                return Err(PersistenceError::InvalidMigrationHistory);
            }
            transaction.execute_batch(MIGRATION_17)?;
            transaction.execute(
                "UPDATE careers_state
                 SET completed_archive_root_digest = ?1
                 WHERE completed_archive_count = 0
                   AND completed_archive_root_digest = ''",
                [careers_persistence::empty_careers_completed_season_archive_root()],
            )?;
            transaction.execute(
                "INSERT OR IGNORE INTO schema_migrations(version) VALUES (17)",
                [],
            )?;
            transaction.execute(
                "UPDATE save_metadata
                 SET schema_version = 17,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE singleton = 1",
                [],
            )?;
            transaction.pragma_update(None, "user_version", 17)?;
            transaction.commit()?;
        }
        if from_version < 18 {
            let transaction = self
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            transaction.execute_batch(MIGRATION_18)?;
            transaction.execute(
                "INSERT OR IGNORE INTO schema_migrations(version) VALUES (18)",
                [],
            )?;
            transaction.execute(
                "UPDATE save_metadata
                 SET schema_version = 18,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE singleton = 1",
                [],
            )?;
            transaction.pragma_update(None, "user_version", 18)?;
            transaction.commit()?;
        }
        if from_version < 19 {
            let transaction = self
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            transaction.execute_batch(MIGRATION_19)?;
            transaction.execute(
                "INSERT OR IGNORE INTO schema_migrations(version) VALUES (19)",
                [],
            )?;
            transaction.execute(
                "UPDATE save_metadata
                 SET schema_version = 19,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE singleton = 1",
                [],
            )?;
            transaction.pragma_update(None, "user_version", 19)?;
            transaction.commit()?;
        }
        if from_version < 20 {
            let transaction = self
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            transaction.execute_batch(MIGRATION_20)?;
            transaction.execute(
                "INSERT OR IGNORE INTO schema_migrations(version) VALUES (20)",
                [],
            )?;
            transaction.execute(
                "UPDATE save_metadata
                 SET schema_version = 20,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE singleton = 1",
                [],
            )?;
            transaction.pragma_update(None, "user_version", 20)?;
            transaction.commit()?;
        }
        if from_version < 21 {
            let transaction = self
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            transaction.execute_batch(MIGRATION_21)?;
            transaction.execute(
                "INSERT OR IGNORE INTO schema_migrations(version) VALUES (21)",
                [],
            )?;
            transaction.execute(
                "UPDATE save_metadata
                 SET schema_version = 21,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE singleton = 1",
                [],
            )?;
            transaction.pragma_update(None, "user_version", 21)?;
            transaction.commit()?;
        }
        Ok(())
    }

    fn verify_migration_history(&self) -> Result<(), PersistenceError> {
        verify_migration_history(&self.connection)
    }

    pub(crate) fn backup_metadata(
        connection: &Connection,
    ) -> Result<serde_json::Value, PersistenceError> {
        let metadata = connection.query_row(
            "SELECT
                schema_version,
                contract_version,
                simulation_version,
                ruleset_version,
                rng_version,
                pack_schema_version,
                generated_universe_version
             FROM save_metadata WHERE singleton = 1",
            [],
            |row| {
                Ok(serde_json::json!({
                    "schemaVersion": row.get::<_, u32>(0)?,
                    "contractVersion": row.get::<_, u16>(1)?,
                    "simulationVersion": row.get::<_, String>(2)?,
                    "rulesetVersion": row.get::<_, String>(3)?,
                    "rngVersion": row.get::<_, String>(4)?,
                    "packSchemaVersion": row.get::<_, u16>(5)?,
                    "generatedUniverseVersion": row.get::<_, String>(6)?,
                }))
            },
        )?;
        Ok(metadata)
    }

    pub(crate) fn backup_authoritative_digest(
        connection: &Connection,
        user_version: u32,
    ) -> Result<String, PersistenceError> {
        if user_version >= 7 {
            return current_save_backup_digest(connection);
        }
        if user_version >= 3 {
            return Ok(load_authoritative_save_snapshot(connection)?.authoritative_digest);
        }
        if user_version == 2 {
            let world = load_world_snapshot(connection)?.ok_or(PersistenceError::WorldNotFound)?;
            return Ok(authoritative_world_digest(&world)?);
        }

        let mut statement =
            connection.prepare("SELECT payload_json FROM game_results ORDER BY game_id")?;
        let rows = statement.query_map([], |row| row.get::<_, String>(0))?;
        let mut results = Vec::new();
        for row in rows {
            let result = serde_json::from_str::<SimulateGameResult>(&row?)?;
            if !verify_authoritative_digest(&result) {
                return Err(PersistenceError::DigestMismatch(result.game_id.to_string()));
            }
            results.push(result);
        }
        let bytes = serde_json::to_vec(&("cbb-dynasty-schema-v1-backup-v1", results))?;
        Ok(blake3::hash(&bytes).to_hex().to_string())
    }

    pub(crate) fn verify_backup_schema(
        connection: &Connection,
        user_version: u32,
    ) -> Result<(), PersistenceError> {
        if !(1..=SAVE_SCHEMA_VERSION).contains(&user_version) {
            return Err(PersistenceError::InvalidMigrationHistory);
        }
        let versions = {
            let mut statement =
                connection.prepare("SELECT version FROM schema_migrations ORDER BY version")?;
            statement
                .query_map([], |row| row.get::<_, u32>(0))?
                .collect::<Result<Vec<_>, _>>()?
        };
        if versions != (1..=user_version).collect::<Vec<_>>() {
            return Err(PersistenceError::InvalidMigrationHistory);
        }
        let metadata = connection.query_row(
            "SELECT
                schema_version,
                contract_version,
                simulation_version,
                ruleset_version,
                rng_version,
                pack_schema_version,
                generated_universe_version
             FROM save_metadata WHERE singleton = 1",
            [],
            |row| {
                Ok((
                    row.get::<_, u32>(0)?,
                    row.get::<_, u16>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, u16>(5)?,
                    row.get::<_, String>(6)?,
                ))
            },
        )?;
        if metadata
            != (
                user_version,
                CONTRACT_VERSION,
                SIMULATION_VERSION.to_owned(),
                DEFAULT_RULESET_VERSION.to_owned(),
                RNG_VERSION.to_owned(),
                1,
                UNIVERSE_GENERATOR_VERSION.to_owned(),
            )
        {
            return Err(PersistenceError::InvalidMigrationHistory);
        }
        for (minimum_version, table) in [
            (1, "schema_migrations"),
            (1, "save_metadata"),
            (1, "game_results"),
            (2, "world_state"),
            (3, "basketball_state"),
            (4, "season_state"),
            (5, "detailed_game_results"),
            (6, "pack_state"),
            (7, "orchestration_state"),
            (7, "orchestration_journal"),
            (8, "recruiting_state"),
            (8, "recruiting_journal"),
            (9, "economy_state"),
            (9, "economy_journal"),
            (10, "development_state"),
            (10, "development_program_state"),
            (10, "development_journal"),
            (11, "careers_state"),
            (11, "careers_player_state"),
            (11, "careers_program_state"),
            (11, "careers_program_history"),
            (11, "careers_merkle_bucket"),
            (11, "careers_journal"),
            (12, "programs_state"),
            (12, "programs_program_state"),
            (12, "programs_coach_state"),
            (12, "programs_contract_state"),
            (12, "programs_job_offer_state"),
            (12, "programs_security_state"),
            (12, "programs_merkle_bucket"),
            (12, "programs_season_evaluation"),
            (12, "programs_journal"),
            (13, "postseason_history"),
            (13, "dynasty_control"),
            (14, "archived_season_game_context"),
            (14, "archived_game_results"),
            (14, "archived_detailed_game_results"),
            (15, "game_plans"),
            (15, "game_plan_journal"),
            (16, "postseason_progress"),
            (16, "postseason_progress_journal"),
            (17, "careers_completed_season_archive"),
            (18, "league_memory_state"),
            (18, "league_memory_journal"),
            (18, "league_memory_events"),
            (19, "game_plan_overrides"),
            (19, "game_plan_override_journal"),
            (20, "editor_pack_state"),
            (20, "editor_pack_audit"),
            (20, "editor_pack_receipts"),
            (21, "live_game_session_checkpoint"),
        ] {
            if user_version < minimum_version {
                continue;
            }
            let exists = connection
                .query_row(
                    "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?1",
                    [table],
                    |_| Ok(()),
                )
                .optional()?
                .is_some();
            if !exists {
                return Err(PersistenceError::InvalidMigrationHistory);
            }
        }
        Ok(())
    }

    pub fn persist_game_results(
        &mut self,
        results: &[SimulateGameResult],
    ) -> Result<(), PersistenceError> {
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;

        {
            let mut insert = transaction.prepare_cached(
                "INSERT INTO game_results (
                    game_id,
                    request_id,
                    contract_version,
                    simulation_version,
                    home_score,
                    away_score,
                    overtime_periods,
                    checksum,
                    payload_json
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            )?;

            for result in results {
                result.validate()?;
                if !verify_authoritative_digest(result) {
                    return Err(PersistenceError::DigestMismatch(result.game_id.clone()));
                }
                let existing = transaction
                    .query_row(
                        "SELECT simulation_version, checksum
                         FROM game_results WHERE game_id = ?1",
                        [&result.game_id],
                        |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
                    )
                    .optional()?;
                if let Some((simulation_version, checksum)) = existing {
                    if simulation_version == result.simulation_version
                        && checksum == result.checksum
                    {
                        continue;
                    }
                    return Err(PersistenceError::FinalizedGameConflict(
                        result.game_id.clone(),
                    ));
                }

                let payload = serde_json::to_string(result)?;
                insert.execute(params![
                    result.game_id,
                    result.request_id,
                    result.contract_version,
                    result.simulation_version,
                    result.home.points,
                    result.away.points,
                    result.overtime_periods,
                    result.checksum,
                    payload,
                ])?;
            }
        }

        transaction.commit()?;
        Ok(())
    }

    pub fn load_game_result(
        &self,
        game_id: &str,
    ) -> Result<Option<SimulateGameResult>, PersistenceError> {
        decode_simple_game_result(
            self.connection
                .query_row(
                    "SELECT payload_json FROM game_results WHERE game_id = ?1",
                    [game_id],
                    |row| row.get::<_, String>(0),
                )
                .optional()?,
        )
    }

    pub fn load_game_result_for_season(
        &self,
        season_id: &str,
        game_id: &str,
    ) -> Result<Option<SimulateGameResult>, PersistenceError> {
        let current_season = self
            .load_season_snapshot()?
            .ok_or(PersistenceError::SeasonNotFound)?;
        if current_season.season_id.as_str() == season_id {
            return self.load_game_result(game_id);
        }
        decode_simple_game_result(
            self.connection
                .query_row(
                    "SELECT payload_json
                     FROM archived_game_results
                     WHERE season_id = ?1 AND game_id = ?2",
                    params![season_id, game_id],
                    |row| row.get::<_, String>(0),
                )
                .optional()?,
        )
    }

    pub fn create_division_one_world(
        &mut self,
        save_seed: u64,
    ) -> Result<WorldSnapshot, PersistenceError> {
        self.create_generated_world_internal(
            save_seed,
            crate::create_division_one_world(save_seed)?,
            |_, _| Ok(None),
        )
        .map(|(world, _)| world)
    }

    pub fn create_generated_world(
        &mut self,
        save_seed: u64,
        start_season: u16,
    ) -> Result<WorldSnapshot, PersistenceError> {
        self.create_generated_world_internal(
            save_seed,
            build_generated_world(save_seed, start_season)?,
            |_, _| Ok(None),
        )
        .map(|(world, _)| world)
    }

    pub fn create_generated_world_with_orchestration(
        &mut self,
        save_seed: u64,
        start_season: u16,
        build_checkpoint: impl FnOnce(
            &WorldSnapshot,
            &SeasonSnapshot,
        ) -> Result<OrchestrationCheckpointRecord, String>,
    ) -> Result<(WorldSnapshot, OrchestrationCheckpointRecord), PersistenceError> {
        let (world, checkpoint) = self.create_generated_world_internal(
            save_seed,
            build_generated_world(save_seed, start_season)?,
            |world, season| build_checkpoint(world, season).map(Some),
        )?;
        Ok((
            world,
            checkpoint.ok_or_else(|| {
                PersistenceError::InvalidOrchestrationBoundary(
                    "checkpoint builder returned no checkpoint".to_owned(),
                )
            })?,
        ))
    }

    fn create_generated_world_internal(
        &mut self,
        save_seed: u64,
        snapshot: WorldSnapshot,
        build_checkpoint: impl FnOnce(
            &WorldSnapshot,
            &SeasonSnapshot,
        ) -> Result<Option<OrchestrationCheckpointRecord>, String>,
    ) -> Result<(WorldSnapshot, Option<OrchestrationCheckpointRecord>), PersistenceError> {
        let basketball =
            generate_basketball_snapshot(&snapshot.universe, &snapshot.ruleset, save_seed)?;
        let season = generate_season_snapshot(&snapshot)?;
        let world_digest = authoritative_world_digest(&snapshot)?;
        let world_payload = serde_json::to_string(&snapshot)?;
        let world_revision = sqlite_world_revision(snapshot.revision)?;
        let basketball_digest = basketball_snapshot_digest(&basketball, &snapshot)?;
        let basketball_payload = serde_json::to_string(&basketball)?;
        let basketball_revision = sqlite_basketball_revision(basketball.revision)?;
        let season_digest = season_snapshot_digest(&season, &snapshot)?;
        let season_payload = serde_json::to_string(&season)?;
        let season_revision = sqlite_season_revision(season.revision)?;
        let checkpoint = build_checkpoint(&snapshot, &season)
            .map_err(PersistenceError::InvalidOrchestrationBoundary)?;
        if let Some(checkpoint) = &checkpoint {
            validate_orchestration_record(checkpoint, &snapshot, &season)?;
            if checkpoint.sequence != 0 || checkpoint.previous_checkpoint_digest.is_some() {
                return Err(PersistenceError::InvalidOrchestrationBoundary(
                    "initial checkpoint must start sequence zero without a predecessor".to_owned(),
                ));
            }
        }
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let existing = transaction
            .query_row("SELECT 1 FROM world_state WHERE singleton = 1", [], |row| {
                row.get::<_, i64>(0)
            })
            .optional()?;
        if existing.is_some() {
            return Err(PersistenceError::WorldAlreadyExists);
        }
        transaction.execute(
            "INSERT INTO world_state (
                singleton,
                world_schema_version,
                revision,
                authoritative_digest,
                payload_json
            ) VALUES (1, ?1, ?2, ?3, ?4)",
            params![
                WORLD_SCHEMA_VERSION,
                world_revision,
                world_digest,
                world_payload
            ],
        )?;
        transaction.execute(
            "INSERT INTO basketball_state (
                singleton,
                basketball_schema_version,
                revision,
                authoritative_digest,
                payload_json
            ) VALUES (1, ?1, ?2, ?3, ?4)",
            params![
                BASKETBALL_SCHEMA_VERSION,
                basketball_revision,
                basketball_digest,
                basketball_payload
            ],
        )?;
        transaction.execute(
            "INSERT INTO season_state (
                singleton,
                season_schema_version,
                revision,
                authoritative_digest,
                payload_json
            ) VALUES (1, ?1, ?2, ?3, ?4)",
            params![
                SEASON_SCHEMA_VERSION,
                season_revision,
                season_digest,
                season_payload
            ],
        )?;
        insert_legacy_generated_provenance(
            &transaction,
            snapshot.revision,
            UNIVERSE_GENERATOR_VERSION,
        )?;
        if let Some(checkpoint) = &checkpoint {
            insert_orchestration_checkpoint(&transaction, checkpoint)?;
        }
        transaction.commit()?;
        Ok((snapshot, checkpoint))
    }

    pub fn create_world_from_imported_pack(
        &mut self,
        imported: &ImportedStarterPack,
        start_season: u16,
    ) -> Result<ImportedPackSaveSnapshot, PersistenceError> {
        let validated = validate_imported_candidate(imported)?;
        let world = build_imported_world(imported, start_season)?;
        if world.universe != validated.authoritative_universe {
            return Err(PackStateError::InvalidCandidate(
                "world projection differs from the authoritative base".to_owned(),
            )
            .into());
        }
        let basketball = generate_basketball_snapshot(
            &world.universe,
            &world.ruleset,
            validated.generator_seed,
        )?;
        let season = generate_season_snapshot(&world)?;
        let pack = imported_pack_save_state(imported, 0)?;

        let world_digest = authoritative_world_digest(&world)?;
        let world_payload = serde_json::to_string(&world)?;
        let world_revision = sqlite_world_revision(world.revision)?;
        let basketball_digest = basketball_snapshot_digest(&basketball, &world)?;
        let basketball_payload = serde_json::to_string(&basketball)?;
        let basketball_revision = sqlite_basketball_revision(basketball.revision)?;
        let season_digest = season_snapshot_digest(&season, &world)?;
        let season_payload = serde_json::to_string(&season)?;
        let season_revision = sqlite_season_revision(season.revision)?;

        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let existing = transaction
            .query_row("SELECT 1 FROM world_state WHERE singleton = 1", [], |row| {
                row.get::<_, i64>(0)
            })
            .optional()?;
        if existing.is_some() {
            return Err(PersistenceError::WorldAlreadyExists);
        }
        transaction.execute(
            "INSERT INTO world_state (
                singleton,
                world_schema_version,
                revision,
                authoritative_digest,
                payload_json
            ) VALUES (1, ?1, ?2, ?3, ?4)",
            params![
                WORLD_SCHEMA_VERSION,
                world_revision,
                world_digest,
                world_payload
            ],
        )?;
        transaction.execute(
            "INSERT INTO basketball_state (
                singleton,
                basketball_schema_version,
                revision,
                authoritative_digest,
                payload_json
            ) VALUES (1, ?1, ?2, ?3, ?4)",
            params![
                BASKETBALL_SCHEMA_VERSION,
                basketball_revision,
                basketball_digest,
                basketball_payload
            ],
        )?;
        transaction.execute(
            "INSERT INTO season_state (
                singleton,
                season_schema_version,
                revision,
                authoritative_digest,
                payload_json
            ) VALUES (1, ?1, ?2, ?3, ?4)",
            params![
                SEASON_SCHEMA_VERSION,
                season_revision,
                season_digest,
                season_payload
            ],
        )?;
        insert_imported_pack_state(&transaction, &pack)?;
        transaction.commit()?;
        let combined_digest = pack.combined_digest.clone();
        Ok(ImportedPackSaveSnapshot {
            world,
            basketball,
            season,
            pack,
            combined_digest,
        })
    }

    pub fn load_pack_provenance(&self) -> Result<Option<PackProvenance>, PersistenceError> {
        load_pack_provenance(&self.connection)
    }

    pub fn load_imported_pack_save_snapshot(
        &self,
    ) -> Result<ImportedPackSaveSnapshot, PersistenceError> {
        let world = self
            .load_world_snapshot()?
            .ok_or(PersistenceError::WorldNotFound)?;
        let basketball = self
            .load_basketball_snapshot()?
            .ok_or(PersistenceError::BasketballNotFound)?;
        let season = self
            .load_season_snapshot()?
            .ok_or(PersistenceError::SeasonNotFound)?;
        let pack = match self
            .load_pack_provenance()?
            .ok_or(PersistenceError::PackProvenanceNotFound)?
        {
            PackProvenance::LegacyGenerated(_) => {
                return Err(PersistenceError::ImportedPackStateRequired);
            }
            PackProvenance::ImportedDataPack(pack) => *pack,
        };
        let seed = sim_models::parse_canonical_seed(&world.save_seed)?;
        let authoritative_universe = sim_packs::to_universe_snapshot(&pack.base_snapshot, seed)
            .map_err(PackStateError::from)?;
        if authoritative_universe != world.universe
            || stable_ids(&pack.base_snapshot) != stable_ids(&pack.presentation_snapshot)
        {
            return Err(PackStateError::DigestMismatch.into());
        }
        let combined_digest = pack.combined_digest.clone();
        Ok(ImportedPackSaveSnapshot {
            world,
            basketball,
            season,
            pack,
            combined_digest,
        })
    }

    pub fn apply_compatible_identity_pack(
        &mut self,
        imported: &ImportedStarterPack,
    ) -> Result<ImportedPackSaveState, PersistenceError> {
        let existing = match self
            .load_pack_provenance()?
            .ok_or(PersistenceError::PackProvenanceNotFound)?
        {
            PackProvenance::LegacyGenerated(_) => {
                return Err(PersistenceError::ImportedPackStateRequired);
            }
            PackProvenance::ImportedDataPack(pack) => *pack,
        };
        let replacement = validate_compatible_replacement(&existing, imported)?;
        let base_snapshot_json = serde_json::to_string(&replacement.base_snapshot)?;
        let presentation_snapshot_json = serde_json::to_string(&replacement.presentation_snapshot)?;
        create_automatic_backup(&self.connection)?;
        let stored_revision = sqlite_pack_revision(existing.revision)?;
        let new_revision = sqlite_pack_revision(replacement.revision)?;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let updated = transaction.execute(
            "UPDATE pack_state
             SET revision = ?1,
                 pack_schema_version = ?2,
                 base_pack_id = ?3,
                 base_pack_version = ?4,
                 base_snapshot_hash = ?5,
                 base_snapshot_json = ?6,
                 active_identity_pack_id = ?7,
                 active_identity_pack_version = ?8,
                 presentation_snapshot_hash = ?9,
                 presentation_snapshot_json = ?10,
                 compatibility_digest = ?11,
                 authoritative_history_digest = ?12,
                 combined_digest = ?13,
                 updated_at = CURRENT_TIMESTAMP
             WHERE singleton = 1
               AND provenance_kind = 'imported-data-pack'
               AND revision = ?14
               AND combined_digest = ?15",
            params![
                new_revision,
                replacement.pack_schema_version,
                replacement.base_pack_id,
                replacement.base_pack_version,
                replacement.base_snapshot_hash,
                base_snapshot_json,
                replacement.active_identity_pack_id,
                replacement.active_identity_pack_version,
                replacement.presentation_snapshot_hash,
                presentation_snapshot_json,
                replacement.compatibility_digest,
                replacement.authoritative_history_digest,
                replacement.combined_digest,
                stored_revision,
                existing.combined_digest
            ],
        )?;
        if updated != 1 {
            return Err(PersistenceError::PackRevisionConflict);
        }
        transaction.commit()?;
        Ok(replacement)
    }

    pub fn load_world_snapshot(&self) -> Result<Option<WorldSnapshot>, PersistenceError> {
        load_world_snapshot(&self.connection)
    }

    pub fn load_basketball_snapshot(&self) -> Result<Option<BasketballSnapshot>, PersistenceError> {
        let world_record = load_world_record(&self.connection)?;
        let record = load_basketball_record(&self.connection)?;
        match (world_record, record) {
            (None, None) | (Some(_), None) => Ok(None),
            (None, Some(_)) => Err(PersistenceError::OrphanedBasketballState),
            (Some(world_record), Some(record)) => {
                let world_digest = world_record.2.clone();
                let world = decode_world_record(world_record)?;
                decode_basketball_record_with_world_digest(record, &world, &world_digest).map(Some)
            }
        }
    }

    pub fn load_authoritative_save_snapshot(
        &self,
    ) -> Result<AuthoritativeSaveSnapshot, PersistenceError> {
        load_authoritative_save_snapshot(&self.connection)
    }

    pub fn load_authoritative_save_and_season(
        &self,
    ) -> Result<(AuthoritativeSaveSnapshot, SeasonSnapshot), PersistenceError> {
        load_authoritative_save_and_season(&self.connection)
    }

    pub fn load_detailed_game_ids(
        &self,
        archived_season_id: Option<&str>,
    ) -> Result<Vec<String>, PersistenceError> {
        match archived_season_id {
            None => {
                let mut statement = self
                    .connection
                    .prepare("SELECT game_id FROM detailed_game_results ORDER BY game_id")?;
                let rows = statement
                    .query_map([], |row| row.get::<_, String>(0))?
                    .collect::<Result<Vec<_>, _>>()?;
                Ok(rows)
            }
            Some(season_id) => {
                let mut statement = self.connection.prepare(
                    "SELECT game_id
                     FROM archived_detailed_game_results
                     WHERE season_id = ?1
                     ORDER BY game_id",
                )?;
                let rows = statement
                    .query_map(params![season_id], |row| row.get::<_, String>(0))?
                    .collect::<Result<Vec<_>, _>>()?;
                Ok(rows)
            }
        }
    }

    pub fn update_program_rotation(
        &mut self,
        expected_revision: u64,
        mut rotation: RotationPlan,
    ) -> Result<AuthoritativeSaveSnapshot, PersistenceError> {
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let world_record = transaction
            .query_row(
                "SELECT
                    world_schema_version,
                    revision,
                    authoritative_digest,
                    payload_json
                 FROM world_state WHERE singleton = 1",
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
            .ok_or(PersistenceError::WorldNotFound)?;
        let basketball_record = transaction
            .query_row(
                "SELECT
                    basketball_schema_version,
                    revision,
                    authoritative_digest,
                    payload_json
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
        let world_digest = world_record.2.clone();
        let stored_revision = basketball_record.1;
        let stored_digest = basketball_record.2.clone();
        let world = decode_world_record(world_record)?;
        let mut basketball =
            decode_basketball_record_with_world_digest(basketball_record, &world, &world_digest)?;
        if basketball.revision != expected_revision {
            return Err(PersistenceError::BasketballRevisionConflict);
        }
        let before_digest =
            cached_authoritative_save_digest(&world, &world_digest, &basketball, &stored_digest)?;
        let before = AuthoritativeSaveSnapshot {
            world: world.clone(),
            basketball: basketball.clone(),
            authoritative_digest: before_digest,
        };
        rotation.schema_version = ROTATION_SCHEMA_VERSION;
        let existing = basketball
            .rotations
            .iter_mut()
            .find(|existing| existing.program_id == rotation.program_id)
            .ok_or_else(|| {
                PersistenceError::RotationProgramNotFound(rotation.program_id.to_string())
            })?;
        *existing = rotation;
        basketball.revision = basketball
            .revision
            .checked_add(1)
            .ok_or(PersistenceError::BasketballRevisionOverflow)?;
        basketball = basketball.canonicalize();
        let basketball_digest = basketball_snapshot_digest(&basketball, &world)?;
        let basketball_payload = serde_json::to_string(&basketball)?;
        let basketball_revision = sqlite_basketball_revision(basketball.revision)?;
        let updated = transaction.execute(
            "UPDATE basketball_state
             SET basketball_schema_version = ?1,
                 revision = ?2,
                 authoritative_digest = ?3,
                 payload_json = ?4,
                 updated_at = CURRENT_TIMESTAMP
             WHERE singleton = 1
               AND revision = ?5
               AND authoritative_digest = ?6",
            params![
                BASKETBALL_SCHEMA_VERSION,
                basketball_revision,
                basketball_digest,
                basketball_payload,
                stored_revision,
                stored_digest
            ],
        )?;
        if updated != 1 {
            return Err(PersistenceError::BasketballRevisionConflict);
        }
        let after_digest = cached_authoritative_save_digest(
            &world,
            &world_digest,
            &basketball,
            &basketball_digest,
        )?;
        let after = AuthoritativeSaveSnapshot {
            world,
            basketball,
            authoritative_digest: after_digest,
        };
        programs_persistence::bind_programs_rotation(&transaction, &before, &after, &world_digest)?;
        transaction.commit()?;
        let cache_key = (
            i64::from(BASKETBALL_SCHEMA_VERSION),
            basketball_revision,
            hash_bytes(basketball_digest.as_bytes()),
            hash_bytes(basketball_payload.as_bytes()),
            hash_bytes(world_digest.as_bytes()),
        );
        basketball_decode_cache().insert(cache_key, Arc::new(after.basketball.clone()));
        Ok(after)
    }

    pub fn load_season_snapshot(&self) -> Result<Option<SeasonSnapshot>, PersistenceError> {
        let world_record = load_world_record(&self.connection)?;
        let record = load_season_record(&self.connection)?;
        match (world_record, record) {
            (None, None) | (Some(_), None) => Ok(None),
            (None, Some(_)) => Err(PersistenceError::OrphanedSeasonState),
            (Some(world_record), Some(record)) => {
                let world_digest = world_record.2.clone();
                let world = decode_world_record(world_record)?;
                decode_season_record_with_world_digest(record, &world, &world_digest).map(Some)
            }
        }
    }

    pub fn load_postseason_history(
        &self,
    ) -> Result<Option<PostseasonHistoryRecord>, PersistenceError> {
        load_postseason_history_record(&self.connection)
    }

    pub fn load_dynasty_control(&self) -> Result<Option<DynastyControlRecord>, PersistenceError> {
        load_dynasty_control_record(&self.connection)
    }

    pub fn persist_dynasty_control(
        &mut self,
        control: &DynastyControlRecord,
    ) -> Result<(), PersistenceError> {
        if !matches!(control.mode.as_str(), "program" | "coach-career")
            || control.program_id.is_empty()
            || control.program_id.len() > 64
        {
            return Err(PersistenceError::InvalidMigrationHistory);
        }
        self.connection.execute(
            "INSERT INTO dynasty_control (singleton, mode, program_id)
             VALUES (1, ?1, ?2)
             ON CONFLICT(singleton) DO UPDATE SET
                 mode = excluded.mode,
                 program_id = excluded.program_id,
                 updated_at = CURRENT_TIMESTAMP",
            params![control.mode, control.program_id],
        )?;
        Ok(())
    }

    pub fn load_controlled_game_plan(
        &self,
        season_id: &str,
        program_id: &str,
    ) -> Result<Option<GamePlanRecord>, PersistenceError> {
        validate_game_plan_authority(&self.connection, season_id, program_id)?;
        load_game_plan_record(&self.connection, season_id, program_id)
    }

    pub fn persist_controlled_game_plan(
        &mut self,
        season_id: &str,
        program_id: &str,
        expected_revision: u64,
        request_id: &str,
        strategy: &GameStrategy,
    ) -> Result<GamePlanPersistenceResult, PersistenceError> {
        if request_id.is_empty() || request_id.len() > 128 {
            return Err(PersistenceError::GamePlanRequestConflict);
        }
        let strategy_json = serde_json::to_string(strategy)?;
        let request_hash =
            game_plan_request_hash(season_id, program_id, expected_revision, &strategy_json);
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        validate_game_plan_authority(&transaction, season_id, program_id)?;

        if transaction
            .query_row(
                "SELECT 1 FROM game_plan_override_journal WHERE request_id = ?1",
                [request_id],
                |_| Ok(()),
            )
            .optional()?
            .is_some()
        {
            return Err(PersistenceError::GamePlanRequestConflict);
        }

        let replay = transaction
            .query_row(
                "SELECT
                    season_id,
                    program_id,
                    revision,
                    expected_revision,
                    request_hash,
                    strategy_digest,
                    strategy_json
                 FROM game_plan_journal WHERE request_id = ?1",
                [request_id],
                |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, i64>(2)?,
                        row.get::<_, i64>(3)?,
                        row.get::<_, String>(4)?,
                        row.get::<_, String>(5)?,
                        row.get::<_, String>(6)?,
                    ))
                },
            )
            .optional()?;
        if let Some((
            stored_season_id,
            stored_program_id,
            revision,
            stored_expected_revision,
            stored_request_hash,
            strategy_digest,
            stored_strategy_json,
        )) = replay
        {
            if stored_season_id != season_id
                || stored_program_id != program_id
                || stored_expected_revision
                    != i64::try_from(expected_revision)
                        .map_err(|_| PersistenceError::GamePlanRevisionConflict)?
                || stored_request_hash != request_hash
            {
                return Err(PersistenceError::GamePlanRequestConflict);
            }
            let record = decode_game_plan_record((
                stored_season_id,
                stored_program_id,
                revision,
                strategy_digest,
                stored_strategy_json,
            ))?;
            transaction.commit()?;
            return Ok(GamePlanPersistenceResult {
                record,
                idempotent_replay: true,
            });
        }

        let current_revision = load_game_plan_record(&transaction, season_id, program_id)?
            .map_or(0, |record| record.revision);
        if current_revision != expected_revision {
            return Err(PersistenceError::GamePlanRevisionConflict);
        }
        let revision = expected_revision
            .checked_add(1)
            .ok_or(PersistenceError::GamePlanRevisionConflict)?;
        let sqlite_revision =
            i64::try_from(revision).map_err(|_| PersistenceError::GamePlanRevisionConflict)?;
        let sqlite_expected_revision = i64::try_from(expected_revision)
            .map_err(|_| PersistenceError::GamePlanRevisionConflict)?;
        let strategy_digest = game_plan_digest(season_id, program_id, revision, &strategy_json);

        transaction.execute(
            "INSERT INTO game_plans (
                season_id,
                program_id,
                revision,
                request_id,
                strategy_digest,
                strategy_json
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(season_id, program_id) DO UPDATE SET
                revision = excluded.revision,
                request_id = excluded.request_id,
                strategy_digest = excluded.strategy_digest,
                strategy_json = excluded.strategy_json,
                updated_at = CURRENT_TIMESTAMP",
            params![
                season_id,
                program_id,
                sqlite_revision,
                request_id,
                strategy_digest,
                strategy_json
            ],
        )?;
        transaction.execute(
            "INSERT INTO game_plan_journal (
                season_id,
                program_id,
                revision,
                request_id,
                expected_revision,
                request_hash,
                strategy_digest,
                strategy_json
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                season_id,
                program_id,
                sqlite_revision,
                request_id,
                sqlite_expected_revision,
                request_hash,
                strategy_digest,
                strategy_json
            ],
        )?;
        transaction.commit()?;
        Ok(GamePlanPersistenceResult {
            record: GamePlanRecord {
                season_id: season_id.to_owned(),
                program_id: program_id.to_owned(),
                revision,
                strategy_digest,
                strategy: strategy.clone(),
            },
            idempotent_replay: false,
        })
    }

    pub fn load_controlled_game_plan_for_game(
        &self,
        season_id: &str,
        program_id: &str,
        game_id: &str,
    ) -> Result<GamePlanSelection, PersistenceError> {
        validate_game_plan_game_authority(&self.connection, season_id, program_id, game_id)?;
        load_game_plan_selection(&self.connection, season_id, program_id, game_id)
    }

    pub fn persist_controlled_game_plan_for_game(
        &mut self,
        season_id: &str,
        program_id: &str,
        game_id: &str,
        expected_revision: u64,
        request_id: &str,
        strategy: &GameStrategy,
    ) -> Result<GamePlanOverridePersistenceResult, PersistenceError> {
        if request_id.is_empty() || request_id.len() > 128 {
            return Err(PersistenceError::GamePlanRequestConflict);
        }
        let strategy_json = serde_json::to_string(strategy)?;
        let request_hash = game_plan_override_request_hash(
            season_id,
            program_id,
            game_id,
            expected_revision,
            &strategy_json,
        );
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        validate_game_plan_game_authority(&transaction, season_id, program_id, game_id)?;

        if transaction
            .query_row(
                "SELECT 1 FROM game_plan_journal WHERE request_id = ?1",
                [request_id],
                |_| Ok(()),
            )
            .optional()?
            .is_some()
        {
            return Err(PersistenceError::GamePlanRequestConflict);
        }

        let replay = transaction
            .query_row(
                "SELECT
                    season_id,
                    program_id,
                    game_id,
                    revision,
                    operation,
                    expected_revision,
                    request_hash,
                    strategy_digest,
                    strategy_json
                 FROM game_plan_override_journal WHERE request_id = ?1",
                [request_id],
                |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                        row.get::<_, i64>(3)?,
                        row.get::<_, String>(4)?,
                        row.get::<_, i64>(5)?,
                        row.get::<_, String>(6)?,
                        row.get::<_, String>(7)?,
                        row.get::<_, String>(8)?,
                    ))
                },
            )
            .optional()?;
        if let Some((
            stored_season_id,
            stored_program_id,
            stored_game_id,
            revision,
            stored_operation,
            stored_expected_revision,
            stored_request_hash,
            strategy_digest,
            stored_strategy_json,
        )) = replay
        {
            if stored_season_id != season_id
                || stored_program_id != program_id
                || stored_game_id != game_id
                || stored_operation != "save"
                || stored_expected_revision
                    != i64::try_from(expected_revision)
                        .map_err(|_| PersistenceError::GamePlanRevisionConflict)?
                || stored_request_hash != request_hash
            {
                return Err(PersistenceError::GamePlanRequestConflict);
            }
            let record = decode_game_plan_override_record((
                stored_season_id,
                stored_program_id,
                stored_game_id,
                revision,
                strategy_digest,
                stored_strategy_json,
            ))?;
            transaction.commit()?;
            return Ok(GamePlanOverridePersistenceResult {
                record,
                idempotent_replay: true,
            });
        }

        let current_revision =
            load_game_plan_override_revision(&transaction, season_id, program_id, game_id)?;
        if current_revision != expected_revision {
            return Err(PersistenceError::GamePlanRevisionConflict);
        }
        let revision = expected_revision
            .checked_add(1)
            .ok_or(PersistenceError::GamePlanRevisionConflict)?;
        let sqlite_revision =
            i64::try_from(revision).map_err(|_| PersistenceError::GamePlanRevisionConflict)?;
        let sqlite_expected_revision = i64::try_from(expected_revision)
            .map_err(|_| PersistenceError::GamePlanRevisionConflict)?;
        let strategy_digest =
            game_plan_override_digest(season_id, program_id, game_id, revision, &strategy_json);

        transaction.execute(
            "INSERT INTO game_plan_overrides (
                season_id,
                program_id,
                game_id,
                revision,
                request_id,
                strategy_digest,
                strategy_json
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(season_id, program_id, game_id) DO UPDATE SET
                revision = excluded.revision,
                request_id = excluded.request_id,
                strategy_digest = excluded.strategy_digest,
                strategy_json = excluded.strategy_json,
                updated_at = CURRENT_TIMESTAMP",
            params![
                season_id,
                program_id,
                game_id,
                sqlite_revision,
                request_id,
                strategy_digest,
                strategy_json
            ],
        )?;
        transaction.execute(
            "INSERT INTO game_plan_override_journal (
                season_id,
                program_id,
                game_id,
                revision,
                request_id,
                operation,
                expected_revision,
                request_hash,
                strategy_digest,
                strategy_json
             ) VALUES (?1, ?2, ?3, ?4, ?5, 'save', ?6, ?7, ?8, ?9)",
            params![
                season_id,
                program_id,
                game_id,
                sqlite_revision,
                request_id,
                sqlite_expected_revision,
                request_hash,
                strategy_digest,
                strategy_json
            ],
        )?;
        transaction.commit()?;
        Ok(GamePlanOverridePersistenceResult {
            record: GamePlanOverrideRecord {
                season_id: season_id.to_owned(),
                program_id: program_id.to_owned(),
                game_id: game_id.to_owned(),
                revision,
                strategy_digest,
                strategy: strategy.clone(),
            },
            idempotent_replay: false,
        })
    }

    pub fn clear_controlled_game_plan_for_game(
        &mut self,
        season_id: &str,
        program_id: &str,
        game_id: &str,
        expected_revision: u64,
        request_id: &str,
        apply: bool,
    ) -> Result<GamePlanOverrideClearResult, PersistenceError> {
        if request_id.is_empty() || request_id.len() > 128 {
            return Err(PersistenceError::GamePlanRequestConflict);
        }
        if !apply {
            validate_game_plan_game_authority(&self.connection, season_id, program_id, game_id)?;
            let selection =
                load_game_plan_selection(&self.connection, season_id, program_id, game_id)?;
            return Ok(GamePlanOverrideClearResult {
                selection,
                idempotent_replay: false,
                cancelled: true,
            });
        }

        let request_hash = game_plan_override_clear_request_hash(
            season_id,
            program_id,
            game_id,
            expected_revision,
        );
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        validate_game_plan_game_authority(&transaction, season_id, program_id, game_id)?;
        if transaction
            .query_row(
                "SELECT 1 FROM game_plan_journal WHERE request_id = ?1",
                [request_id],
                |_| Ok(()),
            )
            .optional()?
            .is_some()
        {
            return Err(PersistenceError::GamePlanRequestConflict);
        }

        let replay = transaction
            .query_row(
                "SELECT
                    season_id,
                    program_id,
                    game_id,
                    revision,
                    operation,
                    expected_revision,
                    request_hash
                 FROM game_plan_override_journal WHERE request_id = ?1",
                [request_id],
                |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                        row.get::<_, i64>(3)?,
                        row.get::<_, String>(4)?,
                        row.get::<_, i64>(5)?,
                        row.get::<_, String>(6)?,
                    ))
                },
            )
            .optional()?;
        if let Some((
            stored_season_id,
            stored_program_id,
            stored_game_id,
            revision,
            operation,
            stored_expected_revision,
            stored_request_hash,
        )) = replay
        {
            if stored_season_id != season_id
                || stored_program_id != program_id
                || stored_game_id != game_id
                || revision <= 0
                || operation != "clear"
                || stored_expected_revision
                    != i64::try_from(expected_revision)
                        .map_err(|_| PersistenceError::GamePlanRevisionConflict)?
                || stored_request_hash != request_hash
            {
                return Err(PersistenceError::GamePlanRequestConflict);
            }
            let selection = load_game_plan_selection(&transaction, season_id, program_id, game_id)?;
            if selection.revision != revision as u64 || selection.persisted {
                return Err(PersistenceError::GamePlanDigestMismatch);
            }
            transaction.commit()?;
            return Ok(GamePlanOverrideClearResult {
                selection,
                idempotent_replay: true,
                cancelled: false,
            });
        }

        let current_revision =
            load_game_plan_override_revision(&transaction, season_id, program_id, game_id)?;
        let active = load_game_plan_override_record(&transaction, season_id, program_id, game_id)?;
        if current_revision != expected_revision
            || active.as_ref().map(|record| record.revision) != Some(expected_revision)
        {
            return Err(PersistenceError::GamePlanRevisionConflict);
        }
        let revision = expected_revision
            .checked_add(1)
            .ok_or(PersistenceError::GamePlanRevisionConflict)?;
        let sqlite_revision =
            i64::try_from(revision).map_err(|_| PersistenceError::GamePlanRevisionConflict)?;
        let sqlite_expected_revision = i64::try_from(expected_revision)
            .map_err(|_| PersistenceError::GamePlanRevisionConflict)?;
        let strategy_digest =
            game_plan_override_clear_digest(season_id, program_id, game_id, revision);
        transaction.execute(
            "DELETE FROM game_plan_overrides
             WHERE season_id = ?1 AND program_id = ?2 AND game_id = ?3",
            params![season_id, program_id, game_id],
        )?;
        transaction.execute(
            "INSERT INTO game_plan_override_journal (
                season_id,
                program_id,
                game_id,
                revision,
                request_id,
                operation,
                expected_revision,
                request_hash,
                strategy_digest,
                strategy_json
             ) VALUES (?1, ?2, ?3, ?4, ?5, 'clear', ?6, ?7, ?8, 'null')",
            params![
                season_id,
                program_id,
                game_id,
                sqlite_revision,
                request_id,
                sqlite_expected_revision,
                request_hash,
                strategy_digest
            ],
        )?;
        let selection = load_game_plan_selection(&transaction, season_id, program_id, game_id)?;
        if selection.revision != revision || selection.persisted {
            return Err(PersistenceError::GamePlanDigestMismatch);
        }
        transaction.commit()?;
        Ok(GamePlanOverrideClearResult {
            selection,
            idempotent_replay: false,
            cancelled: false,
        })
    }

    pub fn load_orchestration_checkpoint(
        &self,
    ) -> Result<Option<OrchestrationCheckpointRecord>, PersistenceError> {
        let Some(record) = load_orchestration_record(&self.connection)? else {
            return Ok(None);
        };
        let world_record =
            load_world_record(&self.connection)?.ok_or(PersistenceError::WorldNotFound)?;
        let world_digest = world_record.2.clone();
        let world = decode_world_record(world_record)?;
        let season_record =
            load_season_record(&self.connection)?.ok_or(PersistenceError::SeasonNotFound)?;
        let season_digest = season_record.2.clone();
        let season = decode_season_record_with_world_digest(season_record, &world, &world_digest)?;
        validate_orchestration_record_with_digests(
            &record,
            world.revision,
            &world_digest,
            season.revision,
            &season_digest,
        )?;
        Ok(Some(record))
    }

    /// Appends a checkpoint-only orchestration transition without changing any
    /// authoritative domain state. The caller must derive `checkpoint` from the
    /// current boundary and provide the digest it observed. This is intended for
    /// reconciling a valid persisted domain authority row with a legacy boundary
    /// that still carries that domain's explicit initialization blocker.
    pub fn append_orchestration_checkpoint(
        &mut self,
        expected_previous_digest: &str,
        checkpoint: OrchestrationCheckpointRecord,
    ) -> Result<OrchestrationCheckpointRecord, PersistenceError> {
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let previous = load_orchestration_record(&transaction)?
            .ok_or(PersistenceError::OrchestrationNotFound)?;
        let world = load_world_snapshot(&transaction)?.ok_or(PersistenceError::WorldNotFound)?;
        let season_record =
            load_season_record(&transaction)?.ok_or(PersistenceError::SeasonNotFound)?;
        let season = decode_season_record(season_record, &world)?;
        validate_orchestration_record(&previous, &world, &season)?;
        validate_orchestration_journal(&transaction, Some(&previous))?;
        if previous.checkpoint_digest != expected_previous_digest {
            return Err(PersistenceError::OrchestrationRevisionConflict);
        }
        validate_next_recruiting_checkpoint(&checkpoint, &previous, &world, &season)?;
        replace_orchestration_checkpoint(&transaction, &previous, &checkpoint)?;
        transaction.commit()?;
        Ok(checkpoint)
    }

    pub fn initialize_orchestration_checkpoint(
        &mut self,
        checkpoint: OrchestrationCheckpointRecord,
    ) -> Result<OrchestrationCheckpointRecord, PersistenceError> {
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        if load_orchestration_record(&transaction)?.is_some() {
            return Err(PersistenceError::OrchestrationRevisionConflict);
        }
        let world = load_world_snapshot(&transaction)?.ok_or(PersistenceError::WorldNotFound)?;
        let season_record =
            load_season_record(&transaction)?.ok_or(PersistenceError::SeasonNotFound)?;
        let season = decode_season_record(season_record, &world)?;
        validate_orchestration_record(&checkpoint, &world, &season)?;
        if checkpoint.sequence != 0 || checkpoint.previous_checkpoint_digest.is_some() {
            return Err(PersistenceError::InvalidOrchestrationBoundary(
                "initial checkpoint must start sequence zero without a predecessor".to_owned(),
            ));
        }
        insert_orchestration_checkpoint(&transaction, &checkpoint)?;
        transaction.commit()?;
        Ok(checkpoint)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn complete_season_rollover(
        &mut self,
        next_world: WorldSnapshot,
        next_basketball: BasketballSnapshot,
        next_season: SeasonSnapshot,
        history: PostseasonHistoryRecord,
        checkpoint: OrchestrationCheckpointRecord,
        programs: ProgramsState,
        economy: Option<EconomyState>,
        development: Option<DevelopmentAuthorityBundle>,
        careers: Option<CareersSeasonRolloverPreview>,
        cancel_before_commit: bool,
    ) -> Result<ProgramsAuthorityIndex, PersistenceError> {
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let current_world =
            load_world_snapshot(&transaction)?.ok_or(PersistenceError::WorldNotFound)?;
        let current_season_record =
            load_season_record(&transaction)?.ok_or(PersistenceError::SeasonNotFound)?;
        let current_season = decode_season_record(current_season_record, &current_world)?;
        let current_save = load_authoritative_save_snapshot(&transaction)?;
        let current_basketball = &current_save.basketball;
        let previous_checkpoint = load_orchestration_record(&transaction)?
            .ok_or(PersistenceError::OrchestrationNotFound)?;
        validate_orchestration_record(&previous_checkpoint, &current_world, &current_season)?;

        let season_end = crate::postseason_checkpoint(&current_world);
        let next_year = current_world
            .calendar
            .season_year
            .checked_add(1)
            .ok_or(PersistenceError::InvalidSeasonRollover)?;
        if current_world.calendar.day_of_season != season_end
            || current_season
                .schedule
                .games
                .iter()
                .any(|game| game.status != sim_models::GameStatus::Final)
            || history.completed_season_year != current_world.calendar.season_year
            || next_world.calendar.season_year != next_year
            || next_world.calendar.day_of_season != 0
            || next_world.revision != current_world.revision.saturating_add(1)
            || next_world.save_id != current_world.save_id
            || next_world.save_seed != current_world.save_seed
            || next_world.universe != current_world.universe
            || next_world.ruleset != current_world.ruleset
            || next_world.rules_hash != current_world.rules_hash
            || next_basketball.revision != current_basketball.revision.saturating_add(1)
            || next_season.season_id != next_world.calendar.season_id
            || next_season.season_year != next_year
            || next_season.revision != 0
            || next_season
                .schedule
                .games
                .iter()
                .any(|game| game.status != sim_models::GameStatus::Scheduled)
        {
            return Err(PersistenceError::InvalidSeasonRollover);
        }
        validate_authoritative_world(&next_world)?;
        next_basketball
            .validate(&next_world.universe, &next_world.ruleset)
            .map_err(|_| PersistenceError::InvalidSeasonRollover)?;
        next_season
            .validate(&next_world.universe, &next_world.ruleset)
            .map_err(|_| PersistenceError::InvalidSeasonRollover)?;
        let carried_programs = programs_persistence::carry_programs_for_season_rollover(
            &transaction,
            &current_save,
            &current_season,
            &next_world,
            &next_basketball,
            &next_season,
        )?;
        if programs != carried_programs {
            return Err(PersistenceError::InvalidProgramsState(
                "season rollover Programs candidate does not exactly replay stored authority"
                    .to_owned(),
            ));
        }
        let carried_economy = prepare_economy_season_rollover(
            &transaction,
            &current_world,
            &current_season,
            &next_world,
            &next_season,
        )?;
        if economy != carried_economy.as_ref().map(|carry| carry.state.clone()) {
            return Err(PersistenceError::InvalidEconomyState(
                "season rollover Economy candidate does not exactly replay stored authority"
                    .to_owned(),
            ));
        }
        let carried_development = development_persistence::prepare_development_season_rollover(
            &transaction,
            &current_world,
            &current_season,
            current_basketball,
            &next_world,
            &next_season,
            &next_basketball,
        )?;
        if development
            != carried_development
                .as_ref()
                .map(|carry| carry.authority.clone())
        {
            return Err(PersistenceError::InvalidDevelopmentState(
                "season rollover Development candidate does not exactly replay stored authority"
                    .to_owned(),
            ));
        }
        let carried_careers = careers_persistence::prepare_careers_season_rollover(
            &transaction,
            &current_world,
            &current_season,
            current_basketball,
            &next_world,
            &next_season,
            &next_basketball,
        )?;
        if careers != carried_careers.as_ref().map(|carry| carry.preview.clone()) {
            return Err(PersistenceError::InvalidCareersState(
                "season rollover Careers candidate does not exactly replay stored authority"
                    .to_owned(),
            ));
        }

        let previous_history = load_postseason_history_record(&transaction)?;
        let (postseason_progress, _) =
            postseason_progress_persistence::validate_postseason_progress_history(&transaction)?;
        if !postseason_progress.as_ref().is_some_and(|progress| {
            progress.season_id == current_season.season_id.as_str()
                && progress.season_year == current_season.season_year
                && postseason_progress_persistence::is_offseason_review_record(progress)
        }) {
            return Err(PersistenceError::PostseasonProgressDigestMismatch);
        }
        let expected_history_revision = previous_history
            .as_ref()
            .map_or(0, |record| record.revision.saturating_add(1));
        if history.history_schema_version == 0
            || history.revision != expected_history_revision
            || previous_history.as_ref().is_some_and(|record| {
                record.completed_season_year.saturating_add(1) != history.completed_season_year
            })
            || !valid_digest(&history.authoritative_digest)
            || serde_json::from_str::<serde_json::Value>(&history.payload_json).is_err()
        {
            return Err(PersistenceError::PostseasonHistoryDigestMismatch);
        }

        let next_world_digest = authoritative_world_digest(&next_world)?;
        let next_basketball_digest = basketball_snapshot_digest(&next_basketball, &next_world)?;
        let next_season_digest = season_snapshot_digest(&next_season, &next_world)?;
        validate_orchestration_record(&checkpoint, &next_world, &next_season)?;
        if checkpoint.sequence != previous_checkpoint.sequence.saturating_add(1)
            || checkpoint.previous_checkpoint_digest.as_deref()
                != Some(previous_checkpoint.checkpoint_digest.as_str())
        {
            return Err(PersistenceError::InvalidOrchestrationBoundary(
                "rollover checkpoint must continue the prior season chain".to_owned(),
            ));
        }
        validate_economy_rollover_checkpoint(
            &checkpoint,
            carried_economy.as_ref().map(|carry| &carry.state),
        )?;
        development_persistence::validate_development_rollover_checkpoint(
            &checkpoint,
            carried_development
                .as_ref()
                .map(|carry| &carry.authority.index),
        )?;
        careers_persistence::validate_careers_rollover_checkpoint(
            &checkpoint,
            carried_careers.as_ref().map(|carry| &carry.preview.index),
        )?;

        archive_completed_season_games(
            &transaction,
            &current_world,
            current_basketball,
            &current_season,
        )?;

        let updated_world = transaction.execute(
            "UPDATE world_state
             SET world_schema_version = ?1,
                 revision = ?2,
                 authoritative_digest = ?3,
                 payload_json = ?4,
                 updated_at = CURRENT_TIMESTAMP
             WHERE singleton = 1
               AND revision = ?5
               AND authoritative_digest = ?6",
            params![
                WORLD_SCHEMA_VERSION,
                sqlite_world_revision(next_world.revision)?,
                next_world_digest,
                serde_json::to_string(&next_world)?,
                sqlite_world_revision(current_world.revision)?,
                authoritative_world_digest(&current_world)?,
            ],
        )?;
        if updated_world != 1 {
            return Err(PersistenceError::WorldRevisionConflict);
        }
        let updated_basketball = transaction.execute(
            "UPDATE basketball_state
             SET basketball_schema_version = ?1,
                 revision = ?2,
                 authoritative_digest = ?3,
                 payload_json = ?4,
                 updated_at = CURRENT_TIMESTAMP
             WHERE singleton = 1
               AND revision = ?5
               AND authoritative_digest = ?6",
            params![
                BASKETBALL_SCHEMA_VERSION,
                sqlite_basketball_revision(next_basketball.revision)?,
                next_basketball_digest,
                serde_json::to_string(&next_basketball)?,
                sqlite_basketball_revision(current_basketball.revision)?,
                basketball_snapshot_digest(current_basketball, &current_world)?,
            ],
        )?;
        if updated_basketball != 1 {
            return Err(PersistenceError::BasketballRevisionConflict);
        }
        let updated_season = transaction.execute(
            "UPDATE season_state
             SET season_schema_version = ?1,
                 revision = ?2,
                 authoritative_digest = ?3,
                 payload_json = ?4,
                 updated_at = CURRENT_TIMESTAMP
             WHERE singleton = 1",
            params![
                SEASON_SCHEMA_VERSION,
                sqlite_season_revision(next_season.revision)?,
                next_season_digest,
                serde_json::to_string(&next_season)?,
            ],
        )?;
        if updated_season != 1 {
            return Err(PersistenceError::SeasonRevisionConflict);
        }

        let history_payload_hash = postseason_payload_hash(&history.payload_json);
        let history_rows = if let Some(previous) = previous_history {
            transaction.execute(
                "UPDATE postseason_history
                 SET history_schema_version = ?1,
                     revision = ?2,
                     completed_season_year = ?3,
                     authoritative_digest = ?4,
                     payload_hash = ?5,
                     payload_json = ?6,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE singleton = 1
                   AND revision = ?7
                   AND authoritative_digest = ?8",
                params![
                    history.history_schema_version,
                    sqlite_world_revision(history.revision)?,
                    history.completed_season_year,
                    history.authoritative_digest,
                    history_payload_hash,
                    history.payload_json,
                    sqlite_world_revision(previous.revision)?,
                    previous.authoritative_digest,
                ],
            )?
        } else {
            transaction.execute(
                "INSERT INTO postseason_history (
                    singleton,
                    history_schema_version,
                    revision,
                    completed_season_year,
                    authoritative_digest,
                    payload_hash,
                    payload_json
                 ) VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    history.history_schema_version,
                    sqlite_world_revision(history.revision)?,
                    history.completed_season_year,
                    history.authoritative_digest,
                    history_payload_hash,
                    history.payload_json,
                ],
            )?
        };
        if history_rows != 1 {
            return Err(PersistenceError::PostseasonHistoryRevisionConflict);
        }

        transaction.execute_batch(
            "DELETE FROM game_results;
             DELETE FROM detailed_game_results;
             DELETE FROM recruiting_journal;
             DELETE FROM recruiting_state;
             DELETE FROM postseason_progress_journal;
             DELETE FROM postseason_progress;
             DELETE FROM programs_journal;
             DELETE FROM programs_season_evaluation;
             DELETE FROM programs_merkle_bucket;
             DELETE FROM programs_security_state;
             DELETE FROM programs_job_offer_state;
             DELETE FROM programs_contract_state;
             DELETE FROM programs_coach_state;
             DELETE FROM programs_program_state;
             DELETE FROM programs_state;",
        )?;
        let programs_index = programs_persistence::replace_programs_for_season_rollover(
            &transaction,
            &next_world,
            &next_basketball,
            &next_season,
            &checkpoint,
            carried_programs,
        )?;
        if let Some(carry) = carried_economy {
            update_economy_state(
                &transaction,
                &carry.state,
                &next_world,
                &next_season,
                carry.stored_revision,
                &carry.stored_digest,
            )?;
            let request_hash = economy_season_rollover_request_hash(
                &carry.stored_digest,
                &carry.state,
                &next_world,
                &next_season,
            )?;
            insert_economy_journal(
                &transaction,
                &checkpoint.request_id,
                "season-rollover",
                &request_hash,
                Some(&carry.stored_digest),
                &carry.state,
                &next_world,
                &next_season,
                &checkpoint,
            )?;
        }
        if let Some(carry) = carried_development {
            development_persistence::replace_development_for_season_rollover(
                &transaction,
                &next_world,
                &next_season,
                &next_basketball,
                &checkpoint,
                carry,
            )?;
        }
        if let Some(carry) = carried_careers {
            careers_persistence::replace_careers_for_season_rollover(
                &transaction,
                &next_world,
                &next_season,
                &next_basketball,
                &checkpoint,
                carry,
            )?;
        }

        let updated_checkpoint = transaction.execute(
            "UPDATE orchestration_state
             SET boundary_schema_version = ?1,
                 engine_version = ?2,
                 sequence = ?3,
                 request_id = ?4,
                 world_revision = ?5,
                 season_revision = ?6,
                 world_digest = ?7,
                 season_digest = ?8,
                 previous_checkpoint_digest = ?9,
                 checkpoint_digest = ?10,
                 payload_hash = ?11,
                 payload_json = ?12,
                 updated_at = CURRENT_TIMESTAMP
             WHERE singleton = 1
               AND sequence = ?13
               AND checkpoint_digest = ?14",
            params![
                checkpoint.boundary_schema_version,
                checkpoint.engine_version,
                sqlite_orchestration_sequence(checkpoint.sequence)?,
                checkpoint.request_id,
                sqlite_world_revision(checkpoint.world_revision)?,
                sqlite_season_revision(checkpoint.season_revision)?,
                checkpoint.world_digest,
                checkpoint.season_digest,
                checkpoint.previous_checkpoint_digest,
                checkpoint.checkpoint_digest,
                orchestration_payload_hash(&checkpoint.payload_json),
                checkpoint.payload_json,
                sqlite_orchestration_sequence(previous_checkpoint.sequence)?,
                previous_checkpoint.checkpoint_digest,
            ],
        )?;
        if updated_checkpoint != 1 {
            return Err(PersistenceError::OrchestrationRevisionConflict);
        }
        insert_orchestration_journal(&transaction, &checkpoint)?;
        if cancel_before_commit {
            return Err(PersistenceError::SeasonRolloverCancelled);
        }
        transaction.commit()?;
        Ok(programs_index)
    }

    pub fn load_recruiting_state(&self) -> Result<Option<RecruitingState>, PersistenceError> {
        let world_record =
            load_world_record(&self.connection)?.ok_or(PersistenceError::WorldNotFound)?;
        let world_digest = world_record.2.clone();
        let world = decode_world_record(world_record)?;
        let season_record =
            load_season_record(&self.connection)?.ok_or(PersistenceError::SeasonNotFound)?;
        let season = decode_season_record_with_world_digest(season_record, &world, &world_digest)?;
        load_recruiting_record(&self.connection, &world, &season)
    }

    pub fn load_economy_state(&self) -> Result<Option<EconomyState>, PersistenceError> {
        let world_record =
            load_world_record(&self.connection)?.ok_or(PersistenceError::WorldNotFound)?;
        let world_digest = world_record.2.clone();
        let world = decode_world_record(world_record)?;
        let season_record =
            load_season_record(&self.connection)?.ok_or(PersistenceError::SeasonNotFound)?;
        let season = decode_season_record_with_world_digest(season_record, &world, &world_digest)?;
        load_economy_record(&self.connection, &world, &season)
    }

    /// Repairs source-revision metadata left behind by an older calendar
    /// checkpoint bug. Authoritative payloads and digests are verified against
    /// the current same-season save before only the stale bindings are changed.
    pub fn repair_stale_management_source_bindings(&mut self) -> Result<bool, PersistenceError> {
        // Fast read-only check before acquiring a write transaction or decoding
        // full snapshots. Only fall through to full verification/repair when a
        // binding row exists and differs from the current world/season revision.
        let world_rev = self
            .connection
            .query_row(
                "SELECT revision FROM world_state WHERE singleton = 1",
                [],
                |row| row.get::<_, i64>(0),
            )
            .optional()?;
        let season_rev = self
            .connection
            .query_row(
                "SELECT revision FROM season_state WHERE singleton = 1",
                [],
                |row| row.get::<_, i64>(0),
            )
            .optional()?;
        if let (Some(world_rev), Some(season_rev)) = (world_rev, season_rev)
            && world_rev >= 0
            && season_rev >= 0
        {
            let economy_revs = self
                .connection
                .query_row(
                    "SELECT source_world_revision, source_season_revision
                     FROM economy_state WHERE singleton = 1",
                    [],
                    |row| Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?)),
                )
                .optional()?;
            let development_revs = self
                .connection
                .query_row(
                    "SELECT source_world_revision, source_season_revision
                     FROM development_state WHERE singleton = 1",
                    [],
                    |row| Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?)),
                )
                .optional()?;
            let economy_fresh = economy_revs.is_none_or(|(w, s)| w == world_rev && s == season_rev);
            let development_fresh =
                development_revs.is_none_or(|(w, s)| w == world_rev && s == season_rev);
            if economy_fresh && development_fresh {
                return Ok(false);
            }
        }
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let (save, season) = load_authoritative_save_and_season(&transaction)?;
        let mut repaired = false;

        if let Some(row) = load_economy_row(&transaction)? {
            let stored_revision = row.1;
            let stored_digest = row.2.clone();
            let source_world_revision =
                u64::try_from(row.7).map_err(|_| PersistenceError::EconomyDigestMismatch)?;
            let source_season_revision =
                u64::try_from(row.8).map_err(|_| PersistenceError::EconomyDigestMismatch)?;
            if source_world_revision != save.world.revision
                || source_season_revision != season.revision
            {
                let state = decode_current_economy_record(row)?;
                validate_economy_source(&state, &save.world, &season)?;
                rebind_economy_source(
                    &transaction,
                    stored_revision,
                    &stored_digest,
                    &save.world,
                    &season,
                )?;
                repaired = true;
            }
        }

        repaired |= development_persistence::repair_stale_development_source(
            &transaction,
            &save.world,
            &season,
            &save.basketball,
        )?;
        transaction.commit()?;
        Ok(repaired)
    }

    pub fn preview_economy_season_rollover(
        &self,
        next_world: &WorldSnapshot,
        next_season: &SeasonSnapshot,
    ) -> Result<Option<EconomyState>, PersistenceError> {
        let current_world = self
            .load_world_snapshot()?
            .ok_or(PersistenceError::WorldNotFound)?;
        let current_season = self
            .load_season_snapshot()?
            .ok_or(PersistenceError::SeasonNotFound)?;
        Ok(prepare_economy_season_rollover(
            &self.connection,
            &current_world,
            &current_season,
            next_world,
            next_season,
        )?
        .map(|carry| carry.state))
    }

    #[allow(clippy::too_many_arguments)]
    pub fn initialize_economy_with_orchestration(
        &mut self,
        request_id: &str,
        request_hash: &str,
        expected_checkpoint_digest: &str,
        state: EconomyState,
        cancel_before_persist: bool,
        build_checkpoint: impl FnOnce(
            &WorldSnapshot,
            &SeasonSnapshot,
            &RecruitingState,
            &EconomyState,
            &OrchestrationCheckpointRecord,
        ) -> Result<OrchestrationCheckpointRecord, String>,
    ) -> Result<EconomyPersistenceResult, PersistenceError> {
        validate_economy_request(request_id, "initialize", request_hash)?;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        if let Some(replay) =
            load_economy_idempotent_result(&transaction, request_id, "initialize", request_hash)?
        {
            return Ok(replay);
        }
        if load_economy_row(&transaction)?.is_some() {
            return Err(PersistenceError::EconomyAlreadyExists);
        }
        let world = load_world_snapshot(&transaction)?.ok_or(PersistenceError::WorldNotFound)?;
        let season_record =
            load_season_record(&transaction)?.ok_or(PersistenceError::SeasonNotFound)?;
        let season = decode_season_record(season_record, &world)?;
        let recruiting = load_recruiting_record(&transaction, &world, &season)?
            .ok_or(PersistenceError::RecruitingNotFound)?;
        let previous = load_orchestration_record(&transaction)?
            .ok_or(PersistenceError::OrchestrationNotFound)?;
        validate_orchestration_record(&previous, &world, &season)?;
        if previous.checkpoint_digest != expected_checkpoint_digest {
            return Err(PersistenceError::OrchestrationRevisionConflict);
        }
        if state.revision != 0 {
            return Err(PersistenceError::InvalidEconomyState(
                "initial economy revision must be zero".to_owned(),
            ));
        }
        validate_economy_source(&state, &world, &season)?;
        let checkpoint = build_checkpoint(&world, &season, &recruiting, &state, &previous)
            .map_err(PersistenceError::InvalidOrchestrationBoundary)?;
        validate_next_recruiting_checkpoint(&checkpoint, &previous, &world, &season)?;
        if cancel_before_persist {
            return Err(PersistenceError::EconomyCancelled);
        }
        insert_economy_state(&transaction, &state, &world, &season)?;
        insert_economy_journal(
            &transaction,
            request_id,
            "initialize",
            request_hash,
            None,
            &state,
            &world,
            &season,
            &checkpoint,
        )?;
        replace_orchestration_checkpoint(&transaction, &previous, &checkpoint)?;
        transaction.commit()?;
        Ok(EconomyPersistenceResult {
            state,
            checkpoint,
            idempotent_replay: false,
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub fn mutate_economy_with_orchestration(
        &mut self,
        request_id: &str,
        operation: &str,
        request_hash: &str,
        expected_revision: u64,
        expected_state_digest: &str,
        expected_checkpoint_digest: &str,
        cancel_before_persist: bool,
        mutate: impl FnOnce(&mut EconomyState) -> Result<(), String>,
        build_checkpoint: impl FnOnce(
            &WorldSnapshot,
            &SeasonSnapshot,
            Option<&RecruitingState>,
            &EconomyState,
            &OrchestrationCheckpointRecord,
        ) -> Result<OrchestrationCheckpointRecord, String>,
    ) -> Result<EconomyPersistenceResult, PersistenceError> {
        validate_economy_request(request_id, operation, request_hash)?;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        if let Some(replay) =
            load_economy_idempotent_result(&transaction, request_id, operation, request_hash)?
        {
            return Ok(replay);
        }
        let world = load_world_snapshot(&transaction)?.ok_or(PersistenceError::WorldNotFound)?;
        let season_record =
            load_season_record(&transaction)?.ok_or(PersistenceError::SeasonNotFound)?;
        let season = decode_season_record(season_record, &world)?;
        let recruiting = load_recruiting_record(&transaction, &world, &season)?;
        let previous = load_orchestration_record(&transaction)?
            .ok_or(PersistenceError::OrchestrationNotFound)?;
        validate_orchestration_record(&previous, &world, &season)?;
        if previous.checkpoint_digest != expected_checkpoint_digest {
            return Err(PersistenceError::OrchestrationRevisionConflict);
        }
        let stored_row =
            load_economy_row(&transaction)?.ok_or(PersistenceError::EconomyNotFound)?;
        let stored_revision = stored_row.1;
        let stored_digest = stored_row.2.clone();
        let mut state = decode_economy_record(stored_row, &world, &season)?;
        if state.revision != expected_revision || stored_digest != expected_state_digest {
            return Err(PersistenceError::EconomyRevisionConflict);
        }
        let previous_state_digest = stored_digest;
        mutate(&mut state).map_err(PersistenceError::InvalidEconomyState)?;
        if state.revision != expected_revision.saturating_add(1) {
            return Err(PersistenceError::InvalidEconomyState(
                "an authoritative economy mutation must advance exactly one revision".to_owned(),
            ));
        }
        validate_economy_source(&state, &world, &season)?;
        let checkpoint = build_checkpoint(&world, &season, recruiting.as_ref(), &state, &previous)
            .map_err(PersistenceError::InvalidOrchestrationBoundary)?;
        validate_next_recruiting_checkpoint(&checkpoint, &previous, &world, &season)?;
        if cancel_before_persist {
            return Err(PersistenceError::EconomyCancelled);
        }
        update_economy_state(
            &transaction,
            &state,
            &world,
            &season,
            stored_revision,
            &previous_state_digest,
        )?;
        insert_economy_journal(
            &transaction,
            request_id,
            operation,
            request_hash,
            Some(&previous_state_digest),
            &state,
            &world,
            &season,
            &checkpoint,
        )?;
        replace_orchestration_checkpoint(&transaction, &previous, &checkpoint)?;
        transaction.commit()?;
        Ok(EconomyPersistenceResult {
            state,
            checkpoint,
            idempotent_replay: false,
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub fn mutate_recruiting_and_economy_with_orchestration(
        &mut self,
        request_id: &str,
        operation: &str,
        request_hash: &str,
        expected_recruiting_revision: u64,
        expected_recruiting_digest: &str,
        expected_economy_revision: u64,
        expected_economy_digest: &str,
        expected_checkpoint_digest: &str,
        cancel_before_persist: bool,
        mutate: impl FnOnce(&mut RecruitingState, &mut EconomyState) -> Result<(), String>,
        build_checkpoint: impl FnOnce(
            &WorldSnapshot,
            &SeasonSnapshot,
            &RecruitingState,
            &EconomyState,
            &OrchestrationCheckpointRecord,
        ) -> Result<OrchestrationCheckpointRecord, String>,
    ) -> Result<RecruitingEconomyPersistenceResult, PersistenceError> {
        validate_recruiting_request(request_id, operation, request_hash)?;
        validate_economy_request(request_id, operation, request_hash)?;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let recruiting_replay =
            load_recruiting_idempotent_result(&transaction, request_id, operation, request_hash)?;
        let economy_replay =
            load_economy_idempotent_result(&transaction, request_id, operation, request_hash)?;
        match (recruiting_replay, economy_replay) {
            (Some(recruiting), Some(economy)) => {
                if recruiting.checkpoint != economy.checkpoint {
                    return Err(PersistenceError::OrchestrationDigestMismatch);
                }
                return Ok(RecruitingEconomyPersistenceResult {
                    recruiting: recruiting.state,
                    economy: economy.state,
                    checkpoint: recruiting.checkpoint,
                    idempotent_replay: true,
                });
            }
            (Some(_), None) | (None, Some(_)) => {
                return Err(PersistenceError::OrchestrationDigestMismatch);
            }
            (None, None) => {}
        }

        let world = load_world_snapshot(&transaction)?.ok_or(PersistenceError::WorldNotFound)?;
        let season_record =
            load_season_record(&transaction)?.ok_or(PersistenceError::SeasonNotFound)?;
        let season = decode_season_record(season_record, &world)?;
        let previous = load_orchestration_record(&transaction)?
            .ok_or(PersistenceError::OrchestrationNotFound)?;
        validate_orchestration_record(&previous, &world, &season)?;
        if previous.checkpoint_digest != expected_checkpoint_digest {
            return Err(PersistenceError::OrchestrationRevisionConflict);
        }

        let recruiting_row =
            load_recruiting_row(&transaction)?.ok_or(PersistenceError::RecruitingNotFound)?;
        let stored_recruiting_revision = recruiting_row.1;
        let stored_recruiting_digest = recruiting_row.2.clone();
        let mut recruiting = decode_recruiting_record(recruiting_row, &world, &season)?;
        if recruiting.revision != expected_recruiting_revision
            || stored_recruiting_digest != expected_recruiting_digest
        {
            return Err(PersistenceError::RecruitingRevisionConflict);
        }

        let economy_row =
            load_economy_row(&transaction)?.ok_or(PersistenceError::EconomyNotFound)?;
        let stored_economy_revision = economy_row.1;
        let stored_economy_digest = economy_row.2.clone();
        let mut economy = decode_economy_record(economy_row, &world, &season)?;
        if economy.revision != expected_economy_revision
            || stored_economy_digest != expected_economy_digest
        {
            return Err(PersistenceError::EconomyRevisionConflict);
        }

        mutate(&mut recruiting, &mut economy).map_err(|message| {
            PersistenceError::InvalidEconomyState(format!(
                "atomic recruiting/economy mutation failed: {message}"
            ))
        })?;
        if recruiting.revision != expected_recruiting_revision.saturating_add(1) {
            return Err(PersistenceError::InvalidRecruitingState(
                "an atomic recruiting offer must advance recruiting exactly one revision"
                    .to_owned(),
            ));
        }
        if economy.revision != expected_economy_revision.saturating_add(1) {
            return Err(PersistenceError::InvalidEconomyState(
                "an atomic recruiting offer must advance economy exactly one revision".to_owned(),
            ));
        }
        validate_recruiting_source(&recruiting, &world, &season)?;
        validate_economy_source(&economy, &world, &season)?;
        let checkpoint = build_checkpoint(&world, &season, &recruiting, &economy, &previous)
            .map_err(PersistenceError::InvalidOrchestrationBoundary)?;
        validate_next_recruiting_checkpoint(&checkpoint, &previous, &world, &season)?;
        if cancel_before_persist {
            return Err(PersistenceError::RecruitingEconomyCancelled);
        }

        update_recruiting_state(
            &transaction,
            &recruiting,
            &world,
            &season,
            stored_recruiting_revision,
            &stored_recruiting_digest,
        )?;
        update_economy_state(
            &transaction,
            &economy,
            &world,
            &season,
            stored_economy_revision,
            &stored_economy_digest,
        )?;
        insert_recruiting_journal(
            &transaction,
            request_id,
            operation,
            request_hash,
            Some(&stored_recruiting_digest),
            &recruiting,
            &world,
            &season,
            &checkpoint,
        )?;
        insert_economy_journal(
            &transaction,
            request_id,
            operation,
            request_hash,
            Some(&stored_economy_digest),
            &economy,
            &world,
            &season,
            &checkpoint,
        )?;
        replace_orchestration_checkpoint(&transaction, &previous, &checkpoint)?;
        transaction.commit()?;
        Ok(RecruitingEconomyPersistenceResult {
            recruiting,
            economy,
            checkpoint,
            idempotent_replay: false,
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub fn advance_recruiting_week_with_economy_orchestration(
        &mut self,
        request_id: &str,
        request_hash: &str,
        expected_recruiting_revision: u64,
        expected_recruiting_digest: &str,
        expected_economy_revision: u64,
        expected_economy_digest: &str,
        expected_checkpoint_digest: &str,
        cancel_before_persist: bool,
        mutate: impl FnOnce(
            &WorldSnapshot,
            &BasketballSnapshot,
            &SeasonSnapshot,
            &mut RecruitingState,
            &mut EconomyState,
        ) -> Result<(), String>,
        build_checkpoint: impl FnOnce(
            &WorldSnapshot,
            &SeasonSnapshot,
            &RecruitingState,
            &EconomyState,
            Option<&ProgramsAuthorityIndex>,
            Option<&CareersAuthorityIndex>,
            &OrchestrationCheckpointRecord,
        ) -> Result<OrchestrationCheckpointRecord, String>,
    ) -> Result<RecruitingEconomyPersistenceResult, PersistenceError> {
        const OPERATION: &str = "advance-recruiting-week";
        validate_recruiting_request(request_id, OPERATION, request_hash)?;
        validate_economy_request(request_id, OPERATION, request_hash)?;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let recruiting_replay =
            load_recruiting_idempotent_result(&transaction, request_id, OPERATION, request_hash)?;
        let economy_replay =
            load_economy_idempotent_result(&transaction, request_id, OPERATION, request_hash)?;
        match (recruiting_replay, economy_replay) {
            (Some(recruiting), Some(economy)) => {
                if recruiting.checkpoint != economy.checkpoint {
                    return Err(PersistenceError::OrchestrationDigestMismatch);
                }
                return Ok(RecruitingEconomyPersistenceResult {
                    recruiting: recruiting.state,
                    economy: economy.state,
                    checkpoint: recruiting.checkpoint,
                    idempotent_replay: true,
                });
            }
            (Some(_), None) | (None, Some(_)) => {
                return Err(PersistenceError::OrchestrationDigestMismatch);
            }
            (None, None) => {}
        }

        let world_record =
            load_world_record(&transaction)?.ok_or(PersistenceError::WorldNotFound)?;
        let season_record =
            load_season_record(&transaction)?.ok_or(PersistenceError::SeasonNotFound)?;
        let stored_world_revision = world_record.1;
        let stored_world_digest = world_record.2.clone();
        let stored_season_revision = season_record.1;
        let stored_season_digest = season_record.2.clone();
        let world = decode_world_record(world_record)?;
        let season = decode_season_record(season_record, &world)?;
        let save = load_authoritative_save_snapshot(&transaction)?;
        let previous = load_orchestration_record(&transaction)?
            .ok_or(PersistenceError::OrchestrationNotFound)?;
        validate_orchestration_record(&previous, &world, &season)?;
        if previous.checkpoint_digest != expected_checkpoint_digest {
            return Err(PersistenceError::OrchestrationRevisionConflict);
        }

        let recruiting_row =
            load_recruiting_row(&transaction)?.ok_or(PersistenceError::RecruitingNotFound)?;
        let stored_recruiting_revision = recruiting_row.1;
        let stored_recruiting_digest = recruiting_row.2.clone();
        let mut recruiting = decode_recruiting_record(recruiting_row, &world, &season)?;
        if recruiting.revision != expected_recruiting_revision
            || stored_recruiting_digest != expected_recruiting_digest
        {
            return Err(PersistenceError::RecruitingRevisionConflict);
        }
        let economy_row =
            load_economy_row(&transaction)?.ok_or(PersistenceError::EconomyNotFound)?;
        let stored_economy_revision = economy_row.1;
        let stored_economy_digest = economy_row.2.clone();
        let mut economy = decode_economy_record(economy_row, &world, &season)?;
        if economy.revision != expected_economy_revision
            || stored_economy_digest != expected_economy_digest
        {
            return Err(PersistenceError::EconomyRevisionConflict);
        }
        if world.calendar.phase != sim_models::SeasonPhase::Offseason {
            return Err(PersistenceError::InvalidRecruitingState(
                "recruiting week advancement is only safe during the offseason".to_owned(),
            ));
        }
        let plan = plan_season_advance(&world, &season, 7, |_| false)?;
        if plan.calendar.to_day.saturating_sub(plan.calendar.from_day) != 7
            || plan.calendar.to_phase != sim_models::SeasonPhase::Offseason
        {
            return Err(PersistenceError::InvalidRecruitingState(
                "recruiting week advancement would cross a calendar safety boundary".to_owned(),
            ));
        }
        if cancel_before_persist {
            return Err(PersistenceError::RecruitingEconomyCancelled);
        }

        mutate(
            &world,
            &save.basketball,
            &season,
            &mut recruiting,
            &mut economy,
        )
        .map_err(|message| {
            PersistenceError::InvalidRecruitingState(format!(
                "production recruiting week failed: {message}"
            ))
        })?;
        if recruiting.revision != expected_recruiting_revision.saturating_add(1) {
            return Err(PersistenceError::InvalidRecruitingState(
                "a recruiting week must advance Recruiting exactly one revision".to_owned(),
            ));
        }
        if economy.revision != expected_economy_revision.saturating_add(1) {
            return Err(PersistenceError::InvalidEconomyState(
                "a recruiting week must advance Economy exactly one revision".to_owned(),
            ));
        }

        validate_recruiting_source(&recruiting, &plan.world, &plan.season)?;
        validate_economy_source(&economy, &plan.world, &plan.season)?;
        let clock = ManagementClockAdvance::prepare(
            &transaction,
            &save,
            &season,
            &plan,
            request_id,
            Some(&recruiting),
            Some(&economy),
        )?;
        let checkpoint = build_checkpoint(
            &plan.world,
            &plan.season,
            &recruiting,
            &economy,
            clock.programs.as_ref().map(|prepared| &prepared.next),
            clock.careers.as_ref().map(|prepared| &prepared.next),
            &previous,
        )
        .map_err(PersistenceError::InvalidOrchestrationBoundary)?;
        validate_next_recruiting_checkpoint(&checkpoint, &previous, &plan.world, &plan.season)?;
        update_world_and_season_records(
            &transaction,
            &plan,
            stored_world_revision,
            &stored_world_digest,
            stored_season_revision,
            &stored_season_digest,
        )?;
        update_recruiting_state(
            &transaction,
            &recruiting,
            &plan.world,
            &plan.season,
            stored_recruiting_revision,
            &stored_recruiting_digest,
        )?;
        update_economy_state(
            &transaction,
            &economy,
            &plan.world,
            &plan.season,
            stored_economy_revision,
            &stored_economy_digest,
        )?;
        insert_recruiting_journal(
            &transaction,
            request_id,
            OPERATION,
            request_hash,
            Some(&stored_recruiting_digest),
            &recruiting,
            &plan.world,
            &plan.season,
            &checkpoint,
        )?;
        insert_economy_journal(
            &transaction,
            request_id,
            OPERATION,
            request_hash,
            Some(&stored_economy_digest),
            &economy,
            &plan.world,
            &plan.season,
            &checkpoint,
        )?;
        clock.persist(
            &transaction,
            &world,
            &season,
            &plan,
            request_id,
            &previous,
            &checkpoint,
        )?;
        replace_orchestration_checkpoint(&transaction, &previous, &checkpoint)?;
        transaction.commit()?;
        Ok(RecruitingEconomyPersistenceResult {
            recruiting,
            economy,
            checkpoint,
            idempotent_replay: false,
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub fn initialize_recruiting_with_orchestration(
        &mut self,
        request_id: &str,
        request_hash: &str,
        expected_checkpoint_digest: &str,
        state: RecruitingState,
        cancel_before_persist: bool,
        build_checkpoint: impl FnOnce(
            &WorldSnapshot,
            &SeasonSnapshot,
            &RecruitingState,
            &OrchestrationCheckpointRecord,
        ) -> Result<OrchestrationCheckpointRecord, String>,
    ) -> Result<RecruitingPersistenceResult, PersistenceError> {
        validate_recruiting_request(request_id, "initialize", request_hash)?;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        if let Some(replay) =
            load_recruiting_idempotent_result(&transaction, request_id, "initialize", request_hash)?
        {
            return Ok(replay);
        }
        if load_recruiting_row(&transaction)?.is_some() {
            return Err(PersistenceError::RecruitingAlreadyExists);
        }
        let world = load_world_snapshot(&transaction)?.ok_or(PersistenceError::WorldNotFound)?;
        let season_record =
            load_season_record(&transaction)?.ok_or(PersistenceError::SeasonNotFound)?;
        let season = decode_season_record(season_record, &world)?;
        let previous = load_orchestration_record(&transaction)?
            .ok_or(PersistenceError::OrchestrationNotFound)?;
        validate_orchestration_record(&previous, &world, &season)?;
        if previous.checkpoint_digest != expected_checkpoint_digest {
            return Err(PersistenceError::OrchestrationRevisionConflict);
        }
        if state.revision != 0 {
            return Err(PersistenceError::InvalidRecruitingState(
                "initial recruiting revision must be zero".to_owned(),
            ));
        }
        validate_recruiting_source(&state, &world, &season)?;
        let checkpoint = build_checkpoint(&world, &season, &state, &previous)
            .map_err(PersistenceError::InvalidOrchestrationBoundary)?;
        validate_next_recruiting_checkpoint(&checkpoint, &previous, &world, &season)?;
        if cancel_before_persist {
            return Err(PersistenceError::RecruitingCancelled);
        }

        insert_recruiting_state(&transaction, &state, &world, &season)?;
        insert_recruiting_journal(
            &transaction,
            request_id,
            "initialize",
            request_hash,
            None,
            &state,
            &world,
            &season,
            &checkpoint,
        )?;
        replace_orchestration_checkpoint(&transaction, &previous, &checkpoint)?;
        transaction.commit()?;
        Ok(RecruitingPersistenceResult {
            state,
            checkpoint,
            idempotent_replay: false,
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub fn mutate_recruiting_with_orchestration(
        &mut self,
        request_id: &str,
        operation: &str,
        request_hash: &str,
        expected_revision: u64,
        expected_state_digest: &str,
        expected_checkpoint_digest: &str,
        advance_days: u16,
        cancel_before_persist: bool,
        mutate: impl FnOnce(&mut RecruitingState) -> Result<(), String>,
        build_checkpoint: impl FnOnce(
            &WorldSnapshot,
            &SeasonSnapshot,
            &RecruitingState,
            &OrchestrationCheckpointRecord,
        ) -> Result<OrchestrationCheckpointRecord, String>,
    ) -> Result<RecruitingPersistenceResult, PersistenceError> {
        validate_recruiting_request(request_id, operation, request_hash)?;
        if !matches!(advance_days, 0 | 7) {
            return Err(PersistenceError::InvalidRecruitingState(
                "recruiting mutations may advance zero days or one week".to_owned(),
            ));
        }
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        if let Some(replay) =
            load_recruiting_idempotent_result(&transaction, request_id, operation, request_hash)?
        {
            return Ok(replay);
        }
        let world_record =
            load_world_record(&transaction)?.ok_or(PersistenceError::WorldNotFound)?;
        let season_record =
            load_season_record(&transaction)?.ok_or(PersistenceError::SeasonNotFound)?;
        let stored_world_revision = world_record.1;
        let stored_world_digest = world_record.2.clone();
        let stored_season_revision = season_record.1;
        let stored_season_digest = season_record.2.clone();
        let world = decode_world_record(world_record)?;
        let season = decode_season_record(season_record, &world)?;
        let previous = load_orchestration_record(&transaction)?
            .ok_or(PersistenceError::OrchestrationNotFound)?;
        validate_orchestration_record(&previous, &world, &season)?;
        if previous.checkpoint_digest != expected_checkpoint_digest {
            return Err(PersistenceError::OrchestrationRevisionConflict);
        }
        let stored_row =
            load_recruiting_row(&transaction)?.ok_or(PersistenceError::RecruitingNotFound)?;
        let stored_revision = stored_row.1;
        let stored_digest = stored_row.2.clone();
        let mut state = decode_recruiting_record(stored_row, &world, &season)?;
        if state.revision != expected_revision || stored_digest != expected_state_digest {
            return Err(PersistenceError::RecruitingRevisionConflict);
        }
        let previous_state_digest = stored_digest;
        mutate(&mut state).map_err(PersistenceError::InvalidRecruitingState)?;
        if state.revision != expected_revision.saturating_add(1) {
            return Err(PersistenceError::InvalidRecruitingState(
                "an authoritative recruiting mutation must advance exactly one revision".to_owned(),
            ));
        }

        let (next_world, next_season, calendar_plan) = if advance_days == 0 {
            (world.clone(), season.clone(), None)
        } else {
            if world.calendar.phase != sim_models::SeasonPhase::Offseason {
                return Err(PersistenceError::InvalidRecruitingState(
                    "recruiting week advancement is only safe during the offseason".to_owned(),
                ));
            }
            let plan = plan_season_advance(&world, &season, advance_days, |_| false)?;
            if plan.calendar.to_day.saturating_sub(plan.calendar.from_day) != advance_days
                || plan.calendar.to_phase != sim_models::SeasonPhase::Offseason
            {
                return Err(PersistenceError::InvalidRecruitingState(
                    "recruiting week advancement would cross a calendar safety boundary".to_owned(),
                ));
            }
            (plan.world.clone(), plan.season.clone(), Some(plan))
        };
        validate_recruiting_source(&state, &next_world, &next_season)?;
        let checkpoint = build_checkpoint(&next_world, &next_season, &state, &previous)
            .map_err(PersistenceError::InvalidOrchestrationBoundary)?;
        validate_next_recruiting_checkpoint(&checkpoint, &previous, &next_world, &next_season)?;
        if cancel_before_persist {
            return Err(PersistenceError::RecruitingCancelled);
        }

        if let Some(plan) = calendar_plan {
            update_world_and_season_records(
                &transaction,
                &plan,
                stored_world_revision,
                &stored_world_digest,
                stored_season_revision,
                &stored_season_digest,
            )?;
        }
        update_recruiting_state(
            &transaction,
            &state,
            &next_world,
            &next_season,
            stored_revision,
            &previous_state_digest,
        )?;
        insert_recruiting_journal(
            &transaction,
            request_id,
            operation,
            request_hash,
            Some(&previous_state_digest),
            &state,
            &next_world,
            &next_season,
            &checkpoint,
        )?;
        replace_orchestration_checkpoint(&transaction, &previous, &checkpoint)?;
        transaction.commit()?;
        Ok(RecruitingPersistenceResult {
            state,
            checkpoint,
            idempotent_replay: false,
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub fn mutate_recruiting_with_economy_orchestration(
        &mut self,
        request_id: &str,
        operation: &str,
        request_hash: &str,
        expected_revision: u64,
        expected_state_digest: &str,
        expected_checkpoint_digest: &str,
        advance_days: u16,
        cancel_before_persist: bool,
        mutate: impl FnOnce(&mut RecruitingState) -> Result<(), String>,
        build_checkpoint: impl FnOnce(
            &WorldSnapshot,
            &SeasonSnapshot,
            &RecruitingState,
            &EconomyState,
            &OrchestrationCheckpointRecord,
        ) -> Result<OrchestrationCheckpointRecord, String>,
    ) -> Result<RecruitingPersistenceResult, PersistenceError> {
        validate_recruiting_request(request_id, operation, request_hash)?;
        if !matches!(advance_days, 0 | 7) {
            return Err(PersistenceError::InvalidRecruitingState(
                "recruiting mutations may advance zero days or one week".to_owned(),
            ));
        }
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        if let Some(replay) =
            load_recruiting_idempotent_result(&transaction, request_id, operation, request_hash)?
        {
            return Ok(replay);
        }
        let world_record =
            load_world_record(&transaction)?.ok_or(PersistenceError::WorldNotFound)?;
        let season_record =
            load_season_record(&transaction)?.ok_or(PersistenceError::SeasonNotFound)?;
        let stored_world_revision = world_record.1;
        let stored_world_digest = world_record.2.clone();
        let stored_season_revision = season_record.1;
        let stored_season_digest = season_record.2.clone();
        let world = decode_world_record(world_record)?;
        let season = decode_season_record(season_record, &world)?;
        let previous = load_orchestration_record(&transaction)?
            .ok_or(PersistenceError::OrchestrationNotFound)?;
        validate_orchestration_record(&previous, &world, &season)?;
        if previous.checkpoint_digest != expected_checkpoint_digest {
            return Err(PersistenceError::OrchestrationRevisionConflict);
        }
        let stored_row =
            load_recruiting_row(&transaction)?.ok_or(PersistenceError::RecruitingNotFound)?;
        let stored_revision = stored_row.1;
        let stored_digest = stored_row.2.clone();
        let mut state = decode_recruiting_record(stored_row, &world, &season)?;
        if state.revision != expected_revision || stored_digest != expected_state_digest {
            return Err(PersistenceError::RecruitingRevisionConflict);
        }
        let economy_row =
            load_economy_row(&transaction)?.ok_or(PersistenceError::EconomyNotFound)?;
        let economy_revision = economy_row.1;
        let economy_digest = economy_row.2.clone();
        let economy = decode_economy_record(economy_row, &world, &season)?;
        let previous_state_digest = stored_digest;
        mutate(&mut state).map_err(PersistenceError::InvalidRecruitingState)?;
        if state.revision != expected_revision.saturating_add(1) {
            return Err(PersistenceError::InvalidRecruitingState(
                "an authoritative recruiting mutation must advance exactly one revision".to_owned(),
            ));
        }

        let (next_world, next_season, calendar_plan) = if advance_days == 0 {
            (world.clone(), season.clone(), None)
        } else {
            if world.calendar.phase != sim_models::SeasonPhase::Offseason {
                return Err(PersistenceError::InvalidRecruitingState(
                    "recruiting week advancement is only safe during the offseason".to_owned(),
                ));
            }
            let plan = plan_season_advance(&world, &season, advance_days, |_| false)?;
            if plan.calendar.to_day.saturating_sub(plan.calendar.from_day) != advance_days
                || plan.calendar.to_phase != sim_models::SeasonPhase::Offseason
            {
                return Err(PersistenceError::InvalidRecruitingState(
                    "recruiting week advancement would cross a calendar safety boundary".to_owned(),
                ));
            }
            (plan.world.clone(), plan.season.clone(), Some(plan))
        };
        validate_recruiting_source(&state, &next_world, &next_season)?;
        validate_economy_source(&economy, &next_world, &next_season)?;
        let checkpoint = build_checkpoint(&next_world, &next_season, &state, &economy, &previous)
            .map_err(PersistenceError::InvalidOrchestrationBoundary)?;
        validate_next_recruiting_checkpoint(&checkpoint, &previous, &next_world, &next_season)?;
        if cancel_before_persist {
            return Err(PersistenceError::RecruitingCancelled);
        }

        if let Some(plan) = calendar_plan {
            update_world_and_season_records(
                &transaction,
                &plan,
                stored_world_revision,
                &stored_world_digest,
                stored_season_revision,
                &stored_season_digest,
            )?;
            rebind_economy_source(
                &transaction,
                economy_revision,
                &economy_digest,
                &next_world,
                &next_season,
            )?;
        }
        update_recruiting_state(
            &transaction,
            &state,
            &next_world,
            &next_season,
            stored_revision,
            &previous_state_digest,
        )?;
        insert_recruiting_journal(
            &transaction,
            request_id,
            operation,
            request_hash,
            Some(&previous_state_digest),
            &state,
            &next_world,
            &next_season,
            &checkpoint,
        )?;
        replace_orchestration_checkpoint(&transaction, &previous, &checkpoint)?;
        transaction.commit()?;
        Ok(RecruitingPersistenceResult {
            state,
            checkpoint,
            idempotent_replay: false,
        })
    }

    pub fn advance_season_days(
        &mut self,
        days: u16,
    ) -> Result<SeasonAdvancePlan, PersistenceError> {
        self.advance_season_days_cancelable(days, |_| false)
    }

    pub fn advance_season_week(&mut self) -> Result<SeasonAdvancePlan, PersistenceError> {
        self.advance_season_days(7)
    }

    pub fn advance_season_days_cancelable(
        &mut self,
        days: u16,
        should_cancel: impl FnMut(SeasonAdvanceCheckpoint) -> bool,
    ) -> Result<SeasonAdvancePlan, PersistenceError> {
        if load_orchestration_record(&self.connection)?.is_some() {
            return Err(PersistenceError::InvalidOrchestrationBoundary(
                "an orchestrated save must advance through the orchestration checkpoint API"
                    .to_owned(),
            ));
        }
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let world_record = transaction
            .query_row(
                "SELECT
                    world_schema_version,
                    revision,
                    authoritative_digest,
                    payload_json
                 FROM world_state WHERE singleton = 1",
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
            .ok_or(PersistenceError::WorldNotFound)?;
        let season_record = transaction
            .query_row(
                "SELECT
                    season_schema_version,
                    revision,
                    authoritative_digest,
                    payload_json
                 FROM season_state WHERE singleton = 1",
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
            .ok_or(PersistenceError::SeasonNotFound)?;
        let stored_world_revision = world_record.1;
        let stored_world_digest = world_record.2.clone();
        let stored_season_revision = season_record.1;
        let stored_season_digest = season_record.2.clone();
        let world = decode_world_record(world_record)?;
        let season = decode_season_record(season_record, &world)?;
        let plan = plan_season_advance(&world, &season, days, should_cancel)?;

        let world_digest = authoritative_world_digest(&plan.world)?;
        let world_payload = serde_json::to_string(&plan.world)?;
        let world_revision = sqlite_world_revision(plan.world.revision)?;
        let season_payload = serde_json::to_string(&plan.season)?;
        let season_revision = sqlite_season_revision(plan.season.revision)?;
        let world_updated = transaction.execute(
            "UPDATE world_state
             SET world_schema_version = ?1,
                 revision = ?2,
                 authoritative_digest = ?3,
                 payload_json = ?4,
                 updated_at = CURRENT_TIMESTAMP
             WHERE singleton = 1
               AND revision = ?5
               AND authoritative_digest = ?6",
            params![
                WORLD_SCHEMA_VERSION,
                world_revision,
                world_digest,
                world_payload,
                stored_world_revision,
                stored_world_digest
            ],
        )?;
        if world_updated != 1 {
            return Err(PersistenceError::WorldRevisionConflict);
        }
        let season_updated = transaction.execute(
            "UPDATE season_state
             SET season_schema_version = ?1,
                 revision = ?2,
                 authoritative_digest = ?3,
                 payload_json = ?4,
                 updated_at = CURRENT_TIMESTAMP
             WHERE singleton = 1
               AND revision = ?5
               AND authoritative_digest = ?6",
            params![
                SEASON_SCHEMA_VERSION,
                season_revision,
                plan.authoritative_digest,
                season_payload,
                stored_season_revision,
                stored_season_digest
            ],
        )?;
        if season_updated != 1 {
            return Err(PersistenceError::SeasonRevisionConflict);
        }
        transaction.commit()?;
        Ok(plan)
    }

    pub fn advance_season_days_with_orchestration(
        &mut self,
        days: u16,
        expected_checkpoint_digest: &str,
        cancel_before_persist: bool,
        build_checkpoint: impl FnOnce(
            &WorldSnapshot,
            &SeasonSnapshot,
            &OrchestrationCheckpointRecord,
        ) -> Result<OrchestrationCheckpointRecord, String>,
    ) -> Result<(SeasonAdvancePlan, OrchestrationCheckpointRecord), PersistenceError> {
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let world_record =
            load_world_record(&transaction)?.ok_or(PersistenceError::WorldNotFound)?;
        let season_record =
            load_season_record(&transaction)?.ok_or(PersistenceError::SeasonNotFound)?;
        let stored_world_revision = world_record.1;
        let stored_world_digest = world_record.2.clone();
        let stored_season_revision = season_record.1;
        let stored_season_digest = season_record.2.clone();
        let world = decode_world_record(world_record)?;
        let season = decode_season_record(season_record, &world)?;
        let previous = load_orchestration_record(&transaction)?
            .ok_or(PersistenceError::OrchestrationNotFound)?;
        validate_orchestration_record(&previous, &world, &season)?;
        if previous.checkpoint_digest != expected_checkpoint_digest {
            return Err(PersistenceError::OrchestrationRevisionConflict);
        }

        let plan = plan_season_advance(&world, &season, days, |_| false)?;
        let checkpoint = build_checkpoint(&plan.world, &plan.season, &previous)
            .map_err(PersistenceError::InvalidOrchestrationBoundary)?;
        validate_orchestration_record(&checkpoint, &plan.world, &plan.season)?;
        if checkpoint.sequence != previous.sequence.saturating_add(1)
            || checkpoint.previous_checkpoint_digest.as_deref()
                != Some(previous.checkpoint_digest.as_str())
        {
            return Err(PersistenceError::InvalidOrchestrationBoundary(
                "orchestration checkpoint sequence or predecessor is invalid".to_owned(),
            ));
        }
        if cancel_before_persist {
            return Err(PersistenceError::OrchestrationCancelled);
        }

        let world_digest = authoritative_world_digest(&plan.world)?;
        let world_payload = serde_json::to_string(&plan.world)?;
        let world_revision = sqlite_world_revision(plan.world.revision)?;
        let season_payload = serde_json::to_string(&plan.season)?;
        let season_revision = sqlite_season_revision(plan.season.revision)?;
        let world_updated = transaction.execute(
            "UPDATE world_state
             SET world_schema_version = ?1,
                 revision = ?2,
                 authoritative_digest = ?3,
                 payload_json = ?4,
                 updated_at = CURRENT_TIMESTAMP
             WHERE singleton = 1
               AND revision = ?5
               AND authoritative_digest = ?6",
            params![
                WORLD_SCHEMA_VERSION,
                world_revision,
                world_digest,
                world_payload,
                stored_world_revision,
                stored_world_digest
            ],
        )?;
        if world_updated != 1 {
            return Err(PersistenceError::WorldRevisionConflict);
        }
        let season_updated = transaction.execute(
            "UPDATE season_state
             SET season_schema_version = ?1,
                 revision = ?2,
                 authoritative_digest = ?3,
                 payload_json = ?4,
                 updated_at = CURRENT_TIMESTAMP
             WHERE singleton = 1
               AND revision = ?5
               AND authoritative_digest = ?6",
            params![
                SEASON_SCHEMA_VERSION,
                season_revision,
                plan.authoritative_digest,
                season_payload,
                stored_season_revision,
                stored_season_digest
            ],
        )?;
        if season_updated != 1 {
            return Err(PersistenceError::SeasonRevisionConflict);
        }
        let checkpoint_sequence = sqlite_orchestration_sequence(checkpoint.sequence)?;
        let checkpoint_world_revision = sqlite_world_revision(checkpoint.world_revision)?;
        let checkpoint_season_revision = sqlite_season_revision(checkpoint.season_revision)?;
        let payload_hash = orchestration_payload_hash(&checkpoint.payload_json);
        let previous_sequence = sqlite_orchestration_sequence(previous.sequence)?;
        let updated = transaction.execute(
            "UPDATE orchestration_state
             SET boundary_schema_version = ?1,
                 engine_version = ?2,
                 sequence = ?3,
                 request_id = ?4,
                 world_revision = ?5,
                 season_revision = ?6,
                 world_digest = ?7,
                 season_digest = ?8,
                 previous_checkpoint_digest = ?9,
                 checkpoint_digest = ?10,
                 payload_hash = ?11,
                 payload_json = ?12,
                 updated_at = CURRENT_TIMESTAMP
             WHERE singleton = 1
               AND sequence = ?13
               AND checkpoint_digest = ?14",
            params![
                checkpoint.boundary_schema_version,
                checkpoint.engine_version,
                checkpoint_sequence,
                checkpoint.request_id,
                checkpoint_world_revision,
                checkpoint_season_revision,
                checkpoint.world_digest,
                checkpoint.season_digest,
                checkpoint.previous_checkpoint_digest,
                checkpoint.checkpoint_digest,
                payload_hash,
                checkpoint.payload_json,
                previous_sequence,
                previous.checkpoint_digest,
            ],
        )?;
        if updated != 1 {
            return Err(PersistenceError::OrchestrationRevisionConflict);
        }
        insert_orchestration_journal(&transaction, &checkpoint)?;
        transaction.commit()?;
        Ok((plan, checkpoint))
    }

    pub fn advance_world_days(
        &mut self,
        days: u16,
    ) -> Result<WorldAdvanceResult, PersistenceError> {
        let has_season = self
            .connection
            .query_row(
                "SELECT 1 FROM season_state WHERE singleton = 1",
                [],
                |row| row.get::<_, i64>(0),
            )
            .optional()?
            .is_some();
        if has_season {
            let plan = self.advance_season_days(days)?;
            let authoritative_digest = authoritative_world_digest(&plan.world)?;
            return Ok(WorldAdvanceResult {
                calendar: plan.calendar,
                snapshot: plan.world,
                authoritative_digest,
            });
        }
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let record = transaction
            .query_row(
                "SELECT
                    world_schema_version,
                    revision,
                    authoritative_digest,
                    payload_json
                 FROM world_state WHERE singleton = 1",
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
            .ok_or(PersistenceError::WorldNotFound)?;
        let stored_revision = record.1;
        let stored_digest = record.2.clone();
        let mut snapshot = decode_world_record(record)?;
        let calendar = snapshot.calendar.advance_days(days, &snapshot.ruleset)?;
        snapshot.revision = snapshot
            .revision
            .checked_add(1)
            .ok_or(PersistenceError::WorldRevisionOverflow)?;
        validate_authoritative_world(&snapshot)?;
        let authoritative_digest = authoritative_world_digest(&snapshot)?;
        let payload = serde_json::to_string(&snapshot)?;
        let new_revision = sqlite_world_revision(snapshot.revision)?;
        let updated = transaction.execute(
            "UPDATE world_state
             SET world_schema_version = ?1,
                 revision = ?2,
                 authoritative_digest = ?3,
                 payload_json = ?4,
                 updated_at = CURRENT_TIMESTAMP
             WHERE singleton = 1
               AND revision = ?5
               AND authoritative_digest = ?6",
            params![
                WORLD_SCHEMA_VERSION,
                new_revision,
                authoritative_digest,
                payload,
                stored_revision,
                stored_digest
            ],
        )?;
        if updated != 1 {
            return Err(PersistenceError::WorldRevisionConflict);
        }
        transaction.commit()?;
        Ok(WorldAdvanceResult {
            calendar,
            snapshot,
            authoritative_digest,
        })
    }

    pub fn persist_scheduled_game_results(
        &mut self,
        expected_season_revision: u64,
        results: &[ScheduledGameResult],
    ) -> Result<SeasonSnapshot, PersistenceError> {
        if load_orchestration_record(&self.connection)?.is_some() {
            return Err(PersistenceError::InvalidOrchestrationBoundary(
                "an orchestrated save must persist scheduled results through an orchestration checkpoint"
                    .to_owned(),
            ));
        }
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let world_record =
            load_world_record(&transaction)?.ok_or(PersistenceError::WorldNotFound)?;
        let season_record =
            load_season_record(&transaction)?.ok_or(PersistenceError::SeasonNotFound)?;
        let stored_season_revision = season_record.1;
        let stored_season_digest = season_record.2.clone();
        let world = decode_world_record(world_record)?;
        let season = decode_season_record(season_record, &world)?;
        if season.revision != expected_season_revision {
            return Err(PersistenceError::SeasonRevisionConflict);
        }

        let updated_season = record_game_results(&season, &world, results)?;
        let season_digest = season_snapshot_digest(&updated_season, &world)?;
        let season_payload = serde_json::to_string(&updated_season)?;
        let season_revision = sqlite_season_revision(updated_season.revision)?;
        let updated = transaction.execute(
            "UPDATE season_state
             SET season_schema_version = ?1,
                 revision = ?2,
                 authoritative_digest = ?3,
                 payload_json = ?4,
                 updated_at = CURRENT_TIMESTAMP
             WHERE singleton = 1
               AND revision = ?5
               AND authoritative_digest = ?6",
            params![
                SEASON_SCHEMA_VERSION,
                season_revision,
                season_digest,
                season_payload,
                stored_season_revision,
                stored_season_digest
            ],
        )?;
        if updated != 1 {
            return Err(PersistenceError::SeasonRevisionConflict);
        }
        transaction.commit()?;
        Ok(updated_season)
    }

    pub fn advance_season_days_with_scheduled_game_results(
        &mut self,
        expected_world_revision: u64,
        expected_season_revision: u64,
        days: u16,
        results: &[ScheduledGameResult],
    ) -> Result<SeasonAdvancePlan, PersistenceError> {
        if load_orchestration_record(&self.connection)?.is_some() {
            return Err(PersistenceError::InvalidOrchestrationBoundary(
                "an orchestrated save must advance and persist scheduled results through an orchestration checkpoint"
                    .to_owned(),
            ));
        }
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let world_record =
            load_world_record(&transaction)?.ok_or(PersistenceError::WorldNotFound)?;
        let season_record =
            load_season_record(&transaction)?.ok_or(PersistenceError::SeasonNotFound)?;
        let stored_world_revision = world_record.1;
        let stored_world_digest = world_record.2.clone();
        let stored_season_revision = season_record.1;
        let stored_season_digest = season_record.2.clone();
        let world = decode_world_record(world_record)?;
        let season = decode_season_record(season_record, &world)?;
        if world.revision != expected_world_revision {
            return Err(PersistenceError::WorldRevisionConflict);
        }
        if season.revision != expected_season_revision {
            return Err(PersistenceError::SeasonRevisionConflict);
        }

        let plan = plan_season_advance_with_results(&world, &season, days, results)?;
        update_world_and_season_records(
            &transaction,
            &plan,
            stored_world_revision,
            &stored_world_digest,
            stored_season_revision,
            &stored_season_digest,
        )?;
        transaction.commit()?;
        Ok(plan)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn advance_season_days_with_scheduled_game_results_and_orchestration(
        &mut self,
        expected_world_revision: u64,
        expected_season_revision: u64,
        days: u16,
        expected_checkpoint_digest: &str,
        request_id: &str,
        results: &[ScheduledGameResult],
        build_checkpoint: impl FnOnce(
            &WorldSnapshot,
            &SeasonSnapshot,
            Option<&RecruitingState>,
            Option<&EconomyState>,
            Option<&ProgramsAuthorityIndex>,
            Option<&CareersAuthorityIndex>,
            &OrchestrationCheckpointRecord,
        ) -> Result<OrchestrationCheckpointRecord, String>,
    ) -> Result<(SeasonAdvancePlan, OrchestrationCheckpointRecord), PersistenceError> {
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let world_record =
            load_world_record(&transaction)?.ok_or(PersistenceError::WorldNotFound)?;
        let season_record =
            load_season_record(&transaction)?.ok_or(PersistenceError::SeasonNotFound)?;
        let stored_world_revision = world_record.1;
        let stored_world_digest = world_record.2.clone();
        let stored_season_revision = season_record.1;
        let stored_season_digest = season_record.2.clone();
        let world = decode_world_record(world_record)?;
        let season = decode_season_record(season_record, &world)?;
        if world.revision != expected_world_revision {
            return Err(PersistenceError::WorldRevisionConflict);
        }
        if season.revision != expected_season_revision {
            return Err(PersistenceError::SeasonRevisionConflict);
        }
        let previous = load_orchestration_record(&transaction)?
            .ok_or(PersistenceError::OrchestrationNotFound)?;
        validate_orchestration_record(&previous, &world, &season)?;
        if previous.checkpoint_digest != expected_checkpoint_digest {
            return Err(PersistenceError::OrchestrationRevisionConflict);
        }

        let save = load_authoritative_save_snapshot(&transaction)?;
        let economy_row = load_economy_row(&transaction)?;
        let mut economy = economy_row
            .clone()
            .map(|row| decode_economy_record(row, &world, &season))
            .transpose()?;
        let recruiting_row = load_recruiting_row(&transaction)?;
        let mut recruiting = recruiting_row
            .clone()
            .map(|row| decode_recruiting_record(row, &world, &season))
            .transpose()?;
        let plan = plan_season_advance_with_results(&world, &season, days, results)?;
        let mut economy_advanced = false;
        let recruiting_advanced = if let Some(state) = recruiting.as_mut() {
            let before = state.week;
            economy_advanced = resolve_calendar_recruiting(
                state,
                economy.as_mut(),
                &save,
                &season,
                plan.season.current_day,
            )?;
            validate_recruiting_source(state, &plan.world, &plan.season)?;
            state.week != before
        } else {
            false
        };
        if let Some(state) = economy.as_ref() {
            validate_economy_source(state, &plan.world, &plan.season)?;
        }
        let clock = ManagementClockAdvance::prepare(
            &transaction,
            &save,
            &season,
            &plan,
            request_id,
            recruiting.as_ref(),
            economy.as_ref(),
        )?;
        let checkpoint = build_checkpoint(
            &plan.world,
            &plan.season,
            recruiting.as_ref(),
            economy.as_ref(),
            clock.programs.as_ref().map(|prepared| &prepared.next),
            clock.careers.as_ref().map(|prepared| &prepared.next),
            &previous,
        )
        .map_err(PersistenceError::InvalidOrchestrationBoundary)?;
        validate_next_recruiting_checkpoint(&checkpoint, &previous, &plan.world, &plan.season)?;
        update_world_and_season_records(
            &transaction,
            &plan,
            stored_world_revision,
            &stored_world_digest,
            stored_season_revision,
            &stored_season_digest,
        )?;
        if let (Some(row), Some(state)) = (recruiting_row.as_ref(), recruiting.as_ref()) {
            if recruiting_advanced {
                let request_hash = calendar_request_hash(
                    b"cbb-game/recruiting-calendar-request/v1\0",
                    &serde_json::to_vec(&(
                        request_id,
                        world.revision,
                        season.revision,
                        plan.season.current_day,
                    ))?,
                );
                update_recruiting_state(
                    &transaction,
                    state,
                    &plan.world,
                    &plan.season,
                    row.1,
                    &row.2,
                )?;
                insert_recruiting_journal(
                    &transaction,
                    request_id,
                    "calendar-advance",
                    &request_hash,
                    Some(&row.2),
                    state,
                    &plan.world,
                    &plan.season,
                    &checkpoint,
                )?;
            } else {
                rebind_recruiting_source(&transaction, row.1, &row.2, &plan.world, &plan.season)?;
            }
        }
        if let (Some(row), Some(state)) = (economy_row.as_ref(), economy.as_ref()) {
            if economy_advanced {
                let request_hash = calendar_request_hash(
                    b"cbb-game/economy-calendar-request/v1\0",
                    &serde_json::to_vec(&(
                        request_id,
                        world.revision,
                        season.revision,
                        plan.season.current_day,
                    ))?,
                );
                update_economy_state(
                    &transaction,
                    state,
                    &plan.world,
                    &plan.season,
                    row.1,
                    &row.2,
                )?;
                insert_economy_journal(
                    &transaction,
                    request_id,
                    "calendar-advance",
                    &request_hash,
                    Some(&row.2),
                    state,
                    &plan.world,
                    &plan.season,
                    &checkpoint,
                )?;
            } else {
                rebind_economy_source(&transaction, row.1, &row.2, &plan.world, &plan.season)?;
            }
        }
        clock.persist(
            &transaction,
            &world,
            &season,
            &plan,
            request_id,
            &previous,
            &checkpoint,
        )?;
        replace_orchestration_checkpoint(&transaction, &previous, &checkpoint)?;
        transaction.commit()?;
        Ok((plan, checkpoint))
    }

    pub fn persist_detailed_game(
        &mut self,
        expected_season_revision: u64,
        input: DetailedGameInput,
        result: DetailedGameResult,
        analytics: PostgameAnalyticsPackage,
    ) -> Result<DetailedGameRecord, PersistenceError> {
        self.persist_detailed_game_internal(
            expected_season_revision,
            input,
            result,
            analytics,
            None,
            None,
        )
    }

    pub fn persist_detailed_game_with_orchestration(
        &mut self,
        expected_season_revision: u64,
        input: DetailedGameInput,
        result: DetailedGameResult,
        analytics: PostgameAnalyticsPackage,
        expected_checkpoint_digest: &str,
        build_checkpoint: impl FnOnce(
            &WorldSnapshot,
            &SeasonSnapshot,
            &OrchestrationCheckpointRecord,
        ) -> Result<OrchestrationCheckpointRecord, String>,
    ) -> Result<DetailedGameRecord, PersistenceError> {
        self.persist_detailed_game_internal(
            expected_season_revision,
            input,
            result,
            analytics,
            Some(expected_checkpoint_digest),
            Some(Box::new(build_checkpoint)),
        )
    }

    #[allow(clippy::too_many_arguments)]
    fn persist_detailed_game_internal<'a>(
        &mut self,
        expected_season_revision: u64,
        input: DetailedGameInput,
        result: DetailedGameResult,
        analytics: PostgameAnalyticsPackage,
        expected_checkpoint_digest: Option<&str>,
        build_checkpoint: Option<OrchestrationCheckpointBuilder<'a>>,
    ) -> Result<DetailedGameRecord, PersistenceError> {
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

        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let world_record = transaction
            .query_row(
                "SELECT
                    world_schema_version,
                    revision,
                    authoritative_digest,
                    payload_json
                 FROM world_state WHERE singleton = 1",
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
            .ok_or(PersistenceError::WorldNotFound)?;
        let season_record = transaction
            .query_row(
                "SELECT
                    season_schema_version,
                    revision,
                    authoritative_digest,
                    payload_json
                 FROM season_state WHERE singleton = 1",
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
            .ok_or(PersistenceError::SeasonNotFound)?;
        let stored_season_revision = season_record.1;
        let stored_season_digest = season_record.2.clone();
        let world = decode_world_record(world_record)?;
        let season = decode_season_record(season_record, &world)?;
        if season.revision != expected_season_revision {
            return Err(PersistenceError::SeasonRevisionConflict);
        }
        let recruiting_source = load_recruiting_row(&transaction)?;
        if let Some(row) = recruiting_source.clone() {
            decode_recruiting_record(row, &world, &season)?;
        }
        let economy_source = load_economy_row(&transaction)?;
        if let Some(row) = economy_source.clone() {
            decode_economy_record(row, &world, &season)?;
        }
        let previous_checkpoint = load_orchestration_record(&transaction)?;
        match (&previous_checkpoint, expected_checkpoint_digest) {
            (Some(previous), Some(expected)) => {
                validate_orchestration_record(previous, &world, &season)?;
                if previous.checkpoint_digest != expected {
                    return Err(PersistenceError::OrchestrationRevisionConflict);
                }
            }
            (Some(_), None) => {
                return Err(PersistenceError::InvalidOrchestrationBoundary(
                    "an orchestrated save must persist a detailed game through an orchestration checkpoint"
                        .to_owned(),
                ));
            }
            (None, Some(_)) => return Err(PersistenceError::OrchestrationNotFound),
            (None, None) => {}
        }
        let scheduled = season
            .schedule
            .games
            .iter()
            .find(|game| game.id == result.game_id)
            .ok_or_else(|| {
                PersistenceError::InvalidSeasonState(crate::SeasonStateError::GameNotFound(
                    result.game_id.clone(),
                ))
            })?;
        if scheduled.home_program_id != input.home.program_id
            || scheduled.away_program_id != input.away.program_id
        {
            return Err(PersistenceError::DetailedGameProgramMismatch(
                result.game_id.to_string(),
            ));
        }
        let existing = transaction
            .query_row(
                "SELECT authoritative_digest
                 FROM detailed_game_results WHERE game_id = ?1",
                [result.game_id.as_str()],
                |row| row.get::<_, String>(0),
            )
            .optional()?;
        if existing.is_some() {
            return Err(PersistenceError::DetailedGameConflict(
                result.game_id.to_string(),
            ));
        }

        let updated_season = crate::record_game_result(
            &season,
            &world,
            &result.game_id,
            result.home.points,
            result.away.points,
        )?;
        let season_digest = season_snapshot_digest(&updated_season, &world)?;
        let season_payload = serde_json::to_string(&updated_season)?;
        let persisted_season_revision = updated_season.revision;
        let season_revision = sqlite_season_revision(persisted_season_revision)?;
        let input_json = serde_json::to_string(&input)?;
        let result_json = serde_json::to_string(&result)?;
        let analytics_json = serde_json::to_string(&analytics)?;
        let checkpoint_update = match (previous_checkpoint, build_checkpoint) {
            (Some(previous), Some(build)) => {
                let checkpoint = build(&world, &updated_season, &previous)
                    .map_err(PersistenceError::InvalidOrchestrationBoundary)?;
                validate_next_recruiting_checkpoint(
                    &checkpoint,
                    &previous,
                    &world,
                    &updated_season,
                )?;
                Some((previous, checkpoint))
            }
            (None, None) => None,
            _ => {
                return Err(PersistenceError::InvalidOrchestrationBoundary(
                    "detailed game checkpoint state is incomplete".to_owned(),
                ));
            }
        };

        transaction.execute(
            "INSERT INTO detailed_game_results (
                game_id,
                engine_version,
                authoritative_digest,
                analytics_digest,
                persisted_season_revision,
                input_json,
                result_json,
                analytics_json
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                result.game_id.as_str(),
                result.engine_version,
                result.authoritative_digest,
                analytics.package_digest,
                season_revision,
                input_json,
                result_json,
                analytics_json
            ],
        )?;
        let updated = transaction.execute(
            "UPDATE season_state
             SET season_schema_version = ?1,
                 revision = ?2,
                 authoritative_digest = ?3,
                 payload_json = ?4,
                 updated_at = CURRENT_TIMESTAMP
             WHERE singleton = 1
               AND revision = ?5
               AND authoritative_digest = ?6",
            params![
                SEASON_SCHEMA_VERSION,
                season_revision,
                season_digest,
                season_payload,
                stored_season_revision,
                stored_season_digest
            ],
        )?;
        if updated != 1 {
            return Err(PersistenceError::SeasonRevisionConflict);
        }
        if let Some(row) = &recruiting_source {
            rebind_recruiting_source(&transaction, row.1, &row.2, &world, &updated_season)?;
        }
        if let Some(row) = &economy_source {
            rebind_economy_source(&transaction, row.1, &row.2, &world, &updated_season)?;
        }
        development_persistence::rebind_development_source(
            &transaction,
            &world,
            &season,
            &world,
            &updated_season,
        )?;
        if let Some((previous, checkpoint)) = &checkpoint_update {
            replace_orchestration_checkpoint(&transaction, previous, checkpoint)?;
        }
        transaction.commit()?;
        Ok(DetailedGameRecord {
            input,
            result,
            analytics,
            persisted_season_revision,
        })
    }

    pub fn load_detailed_game(
        &self,
        game_id: &str,
    ) -> Result<Option<DetailedGameRecord>, PersistenceError> {
        decode_detailed_game_row(load_active_detailed_game_row(&self.connection, game_id)?)
    }

    pub fn load_detailed_game_for_season(
        &self,
        season_id: &str,
        game_id: &str,
    ) -> Result<Option<DetailedGameRecord>, PersistenceError> {
        let current_season = self
            .load_season_snapshot()?
            .ok_or(PersistenceError::SeasonNotFound)?;
        if current_season.season_id.as_str() == season_id {
            return self.load_detailed_game(game_id);
        }
        decode_detailed_game_row(load_archived_detailed_game_row(
            &self.connection,
            season_id,
            game_id,
        )?)
    }

    pub fn load_game_season_context(
        &self,
        season_id: &str,
    ) -> Result<Option<ArchivedGameSeasonContext>, PersistenceError> {
        let (save, season) = self.load_authoritative_save_and_season()?;
        if season.season_id.as_str() == season_id {
            return Ok(Some(ArchivedGameSeasonContext { save, season }));
        }
        load_archived_game_season_context(&self.connection, season_id)
    }

    pub fn journal_mode(&self) -> Result<String, PersistenceError> {
        Ok(self
            .connection
            .pragma_query_value(None, "journal_mode", |row| row.get(0))?)
    }
}

type StoredDetailedGameRow = (i64, String, String, String);

fn decode_simple_game_result(
    payload: Option<String>,
) -> Result<Option<SimulateGameResult>, PersistenceError> {
    let Some(payload) = payload else {
        return Ok(None);
    };
    let result: SimulateGameResult = serde_json::from_str(&payload)?;
    result.validate()?;
    if !verify_authoritative_digest(&result) {
        return Err(PersistenceError::DigestMismatch(result.game_id));
    }
    Ok(Some(result))
}

fn load_active_detailed_game_row(
    connection: &Connection,
    game_id: &str,
) -> Result<Option<StoredDetailedGameRow>, PersistenceError> {
    connection
        .query_row(
            "SELECT
                persisted_season_revision,
                input_json,
                result_json,
                analytics_json
             FROM detailed_game_results WHERE game_id = ?1",
            [game_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .optional()
        .map_err(PersistenceError::from)
}

fn load_archived_detailed_game_row(
    connection: &Connection,
    season_id: &str,
    game_id: &str,
) -> Result<Option<StoredDetailedGameRow>, PersistenceError> {
    connection
        .query_row(
            "SELECT
                persisted_season_revision,
                input_json,
                result_json,
                analytics_json
             FROM archived_detailed_game_results
             WHERE season_id = ?1 AND game_id = ?2",
            params![season_id, game_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .optional()
        .map_err(PersistenceError::from)
}

fn decode_detailed_game_row(
    record: Option<StoredDetailedGameRow>,
) -> Result<Option<DetailedGameRecord>, PersistenceError> {
    let Some((persisted_season_revision, input_json, result_json, analytics_json)) = record else {
        return Ok(None);
    };
    if persisted_season_revision < 0 {
        return Err(PersistenceError::InvalidMigrationHistory);
    }
    let input: DetailedGameInput = serde_json::from_str(&input_json)?;
    let result: DetailedGameResult = serde_json::from_str(&result_json)?;
    let analytics: PostgameAnalyticsPackage = serde_json::from_str(&analytics_json)?;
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
    Ok(Some(DetailedGameRecord {
        input,
        result,
        analytics,
        persisted_season_revision: persisted_season_revision as u64,
    }))
}

fn archived_game_payload_hash(domain: &[u8], payload: &str) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(domain);
    hasher.update(payload.as_bytes());
    hasher.finalize().to_hex().to_string()
}

#[allow(clippy::type_complexity)]
fn load_archived_game_season_context(
    connection: &Connection,
    season_id: &str,
) -> Result<Option<ArchivedGameSeasonContext>, PersistenceError> {
    let stored = connection
        .query_row(
            "SELECT
                season_year,
                world_schema_version,
                world_revision,
                world_digest,
                world_payload_hash,
                world_payload_json,
                basketball_schema_version,
                basketball_revision,
                basketball_digest,
                basketball_payload_hash,
                basketball_payload_json,
                season_schema_version,
                season_revision,
                season_digest,
                season_payload_hash,
                season_payload_json
             FROM archived_season_game_context
             WHERE season_id = ?1",
            [season_id],
            |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    (
                        row.get::<_, i64>(1)?,
                        row.get::<_, i64>(2)?,
                        row.get::<_, String>(3)?,
                        row.get::<_, String>(4)?,
                        row.get::<_, String>(5)?,
                    ),
                    (
                        row.get::<_, i64>(6)?,
                        row.get::<_, i64>(7)?,
                        row.get::<_, String>(8)?,
                        row.get::<_, String>(9)?,
                        row.get::<_, String>(10)?,
                    ),
                    (
                        row.get::<_, i64>(11)?,
                        row.get::<_, i64>(12)?,
                        row.get::<_, String>(13)?,
                        row.get::<_, String>(14)?,
                        row.get::<_, String>(15)?,
                    ),
                ))
            },
        )
        .optional()?;
    let Some((season_year, world_row, basketball_row, season_row)) = stored else {
        return Ok(None);
    };
    if world_row.3 != archived_game_payload_hash(b"cbb-game/archive-world/v1\0", &world_row.4)
        || basketball_row.3
            != archived_game_payload_hash(b"cbb-game/archive-basketball/v1\0", &basketball_row.4)
        || season_row.3
            != archived_game_payload_hash(b"cbb-game/archive-season/v1\0", &season_row.4)
    {
        return Err(PersistenceError::InvalidMigrationHistory);
    }
    let world = decode_world_record((world_row.0, world_row.1, world_row.2, world_row.4))?;
    let basketball = decode_basketball_record(
        (
            basketball_row.0,
            basketball_row.1,
            basketball_row.2,
            basketball_row.4,
        ),
        &world,
    )?;
    let season = decode_season_record(
        (season_row.0, season_row.1, season_row.2, season_row.4),
        &world,
    )?;
    if season.season_id.as_str() != season_id
        || world.calendar.season_id.as_str() != season_id
        || i64::from(season.season_year) != season_year
        || i64::from(world.calendar.season_year) != season_year
    {
        return Err(PersistenceError::InvalidMigrationHistory);
    }
    Ok(Some(ArchivedGameSeasonContext {
        save: create_authoritative_save_snapshot(world, basketball)?,
        season,
    }))
}

fn archive_completed_season_games(
    transaction: &Transaction<'_>,
    world: &WorldSnapshot,
    basketball: &BasketballSnapshot,
    season: &SeasonSnapshot,
) -> Result<(), PersistenceError> {
    if season.season_id != world.calendar.season_id
        || season.season_year != world.calendar.season_year
    {
        return Err(PersistenceError::InvalidSeasonRollover);
    }
    let detailed_game_count =
        transaction.query_row("SELECT COUNT(*) FROM detailed_game_results", [], |row| {
            row.get::<_, u64>(0)
        })?;
    if detailed_game_count > 0 {
        let world_payload = serde_json::to_string(world)?;
        let basketball_payload = serde_json::to_string(basketball)?;
        let season_payload = serde_json::to_string(season)?;
        transaction.execute(
            "INSERT INTO archived_season_game_context (
            season_id,
            season_year,
            world_schema_version,
            world_revision,
            world_digest,
            world_payload_hash,
            world_payload_json,
            basketball_schema_version,
            basketball_revision,
            basketball_digest,
            basketball_payload_hash,
            basketball_payload_json,
            season_schema_version,
            season_revision,
            season_digest,
            season_payload_hash,
            season_payload_json
         ) VALUES (
            ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9,
            ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17
         )",
            params![
                season.season_id.as_str(),
                season.season_year,
                WORLD_SCHEMA_VERSION,
                sqlite_world_revision(world.revision)?,
                authoritative_world_digest(world)?,
                archived_game_payload_hash(b"cbb-game/archive-world/v1\0", &world_payload),
                world_payload,
                BASKETBALL_SCHEMA_VERSION,
                sqlite_basketball_revision(basketball.revision)?,
                basketball_snapshot_digest(basketball, world)?,
                archived_game_payload_hash(
                    b"cbb-game/archive-basketball/v1\0",
                    &basketball_payload,
                ),
                basketball_payload,
                SEASON_SCHEMA_VERSION,
                sqlite_season_revision(season.revision)?,
                season_snapshot_digest(season, world)?,
                archived_game_payload_hash(b"cbb-game/archive-season/v1\0", &season_payload),
                season_payload,
            ],
        )?;
    }
    transaction.execute(
        "INSERT INTO archived_game_results (
            season_id,
            game_id,
            request_id,
            contract_version,
            simulation_version,
            home_score,
            away_score,
            overtime_periods,
            checksum,
            payload_json,
            created_at,
            updated_at
         )
         SELECT ?1,
                game_id,
                request_id,
                contract_version,
                simulation_version,
                home_score,
                away_score,
                overtime_periods,
                checksum,
                payload_json,
                created_at,
                updated_at
         FROM game_results",
        [season.season_id.as_str()],
    )?;
    transaction.execute(
        "INSERT INTO archived_detailed_game_results (
            season_id,
            game_id,
            engine_version,
            authoritative_digest,
            analytics_digest,
            persisted_season_revision,
            input_json,
            result_json,
            analytics_json,
            created_at
         )
         SELECT ?1,
                game_id,
                engine_version,
                authoritative_digest,
                analytics_digest,
                persisted_season_revision,
                input_json,
                result_json,
                analytics_json,
                created_at
         FROM detailed_game_results",
        [season.season_id.as_str()],
    )?;
    Ok(())
}

fn create_automatic_backup(connection: &Connection) -> Result<(), PersistenceError> {
    let connected_path: String = connection.query_row(
        "SELECT file FROM pragma_database_list WHERE name = 'main'",
        [],
        |row| row.get(0),
    )?;
    let database_path = PathBuf::from(connected_path);
    let application_root = database_path
        .parent()
        .ok_or(PersistenceError::InvalidMigrationHistory)?;
    let coordinator = StorageCoordinator::new(application_root, BACKUP_DIRECTORY)?;
    let created_at: String =
        connection.query_row("SELECT strftime('%Y-%m-%dT%H:%M:%SZ', 'now')", [], |row| {
            row.get(0)
        })?;
    coordinator.create_backup_from_connection(
        connection,
        &database_path,
        &BackupOptions::new(created_at, BACKUP_RETENTION_LIMIT),
        crate::SAVE_SCHEMA_SUPPORT,
        &crate::SaveBackupVerifier,
        None,
    )?;
    Ok(())
}

fn verify_migration_history(connection: &Connection) -> Result<(), PersistenceError> {
    let versions = {
        let mut statement =
            connection.prepare("SELECT version FROM schema_migrations ORDER BY version")?;
        statement
            .query_map([], |row| row.get::<_, i64>(0))?
            .collect::<Result<Vec<_>, _>>()?
    };
    if versions != (1..=LATEST_SCHEMA_VERSION).collect::<Vec<_>>() {
        return Err(PersistenceError::InvalidMigrationHistory);
    }

    let metadata = connection.query_row(
        "SELECT
            schema_version,
            contract_version,
            simulation_version,
            ruleset_version,
            rng_version,
            pack_schema_version,
            generated_universe_version
         FROM save_metadata WHERE singleton = 1",
        [],
        |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, u16>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, u16>(5)?,
                row.get::<_, String>(6)?,
            ))
        },
    )?;
    if metadata
        != (
            LATEST_SCHEMA_VERSION,
            CONTRACT_VERSION,
            SIMULATION_VERSION.to_owned(),
            DEFAULT_RULESET_VERSION.to_owned(),
            RNG_VERSION.to_owned(),
            1,
            UNIVERSE_GENERATOR_VERSION.to_owned(),
        )
    {
        return Err(PersistenceError::InvalidMigrationHistory);
    }
    Ok(())
}

fn load_world_record(
    connection: &Connection,
) -> Result<Option<(i64, i64, String, String)>, PersistenceError> {
    Ok(connection
        .query_row(
            "SELECT
                world_schema_version,
                revision,
                authoritative_digest,
                payload_json
             FROM world_state WHERE singleton = 1",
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
        .optional()?)
}

fn load_season_record(
    connection: &Connection,
) -> Result<Option<(i64, i64, String, String)>, PersistenceError> {
    Ok(connection
        .query_row(
            "SELECT
                season_schema_version,
                revision,
                authoritative_digest,
                payload_json
             FROM season_state WHERE singleton = 1",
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
        .optional()?)
}

fn load_world_snapshot(connection: &Connection) -> Result<Option<WorldSnapshot>, PersistenceError> {
    load_world_record(connection)?
        .map(decode_world_record)
        .transpose()
}

fn load_postseason_history_record(
    connection: &Connection,
) -> Result<Option<PostseasonHistoryRecord>, PersistenceError> {
    let record = connection
        .query_row(
            "SELECT
                history_schema_version,
                revision,
                completed_season_year,
                authoritative_digest,
                payload_hash,
                payload_json
             FROM postseason_history WHERE singleton = 1",
            [],
            |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, String>(5)?,
                ))
            },
        )
        .optional()?;
    let Some((schema_version, revision, completed_year, digest, payload_hash, payload_json)) =
        record
    else {
        return Ok(None);
    };
    if schema_version <= 0
        || revision < 0
        || !(1900..=i64::from(u16::MAX)).contains(&completed_year)
        || !valid_digest(&digest)
        || payload_hash != postseason_payload_hash(&payload_json)
        || serde_json::from_str::<serde_json::Value>(&payload_json).is_err()
    {
        return Err(PersistenceError::PostseasonHistoryDigestMismatch);
    }
    Ok(Some(PostseasonHistoryRecord {
        history_schema_version: u16::try_from(schema_version)
            .map_err(|_| PersistenceError::PostseasonHistoryDigestMismatch)?,
        revision: revision as u64,
        completed_season_year: completed_year as u16,
        authoritative_digest: digest,
        payload_json,
    }))
}

fn load_dynasty_control_record(
    connection: &Connection,
) -> Result<Option<DynastyControlRecord>, PersistenceError> {
    Ok(connection
        .query_row(
            "SELECT mode, program_id FROM dynasty_control WHERE singleton = 1",
            [],
            |row| {
                Ok(DynastyControlRecord {
                    mode: row.get(0)?,
                    program_id: row.get(1)?,
                })
            },
        )
        .optional()?)
}

fn validate_game_plan_authority(
    connection: &Connection,
    season_id: &str,
    program_id: &str,
) -> Result<(), PersistenceError> {
    let current_season_payload = connection
        .query_row(
            "SELECT payload_json FROM season_state WHERE singleton = 1",
            [],
            |row| row.get::<_, String>(0),
        )
        .optional()?;
    let current_season_id = current_season_payload
        .as_deref()
        .map(serde_json::from_str::<SeasonSnapshot>)
        .transpose()?
        .map(|season| season.season_id.to_string());
    let control = load_dynasty_control_record(connection)?;
    if current_season_id.as_deref() != Some(season_id)
        || control.as_ref().map(|value| value.program_id.as_str()) != Some(program_id)
    {
        return Err(PersistenceError::InvalidGamePlanAuthority);
    }
    Ok(())
}

fn validate_game_plan_game_authority(
    connection: &Connection,
    season_id: &str,
    program_id: &str,
    game_id: &str,
) -> Result<(), PersistenceError> {
    validate_game_plan_authority(connection, season_id, program_id)?;
    if game_id.is_empty() || game_id.len() > 128 {
        return Err(PersistenceError::InvalidGamePlanAuthority);
    }
    let season_payload = connection
        .query_row(
            "SELECT payload_json FROM season_state WHERE singleton = 1",
            [],
            |row| row.get::<_, String>(0),
        )
        .optional()?
        .ok_or(PersistenceError::SeasonNotFound)?;
    let season = serde_json::from_str::<SeasonSnapshot>(&season_payload)?;
    if season.season_id.as_str() != season_id
        || !season.schedule.games.iter().any(|game| {
            game.id.as_str() == game_id
                && game.status == sim_models::GameStatus::Scheduled
                && (game.home_program_id.as_str() == program_id
                    || game.away_program_id.as_str() == program_id)
        })
    {
        return Err(PersistenceError::InvalidGamePlanAuthority);
    }
    Ok(())
}

fn load_game_plan_record(
    connection: &Connection,
    season_id: &str,
    program_id: &str,
) -> Result<Option<GamePlanRecord>, PersistenceError> {
    let row = connection
        .query_row(
            "SELECT
                season_id,
                program_id,
                revision,
                strategy_digest,
                strategy_json
             FROM game_plans
             WHERE season_id = ?1 AND program_id = ?2",
            params![season_id, program_id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                ))
            },
        )
        .optional()?;
    row.map(decode_game_plan_record).transpose()
}

fn decode_game_plan_record(
    row: (String, String, i64, String, String),
) -> Result<GamePlanRecord, PersistenceError> {
    let (season_id, program_id, revision, strategy_digest, strategy_json) = row;
    if revision <= 0
        || !valid_digest(&strategy_digest)
        || game_plan_digest(&season_id, &program_id, revision as u64, &strategy_json)
            != strategy_digest
    {
        return Err(PersistenceError::GamePlanDigestMismatch);
    }
    let strategy = serde_json::from_str::<GameStrategy>(&strategy_json)
        .map_err(|_| PersistenceError::GamePlanDigestMismatch)?;
    Ok(GamePlanRecord {
        season_id,
        program_id,
        revision: revision as u64,
        strategy_digest,
        strategy,
    })
}

fn load_game_plan_override_record(
    connection: &Connection,
    season_id: &str,
    program_id: &str,
    game_id: &str,
) -> Result<Option<GamePlanOverrideRecord>, PersistenceError> {
    let row = connection
        .query_row(
            "SELECT
                season_id,
                program_id,
                game_id,
                revision,
                strategy_digest,
                strategy_json
             FROM game_plan_overrides
             WHERE season_id = ?1 AND program_id = ?2 AND game_id = ?3",
            params![season_id, program_id, game_id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, i64>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, String>(5)?,
                ))
            },
        )
        .optional()?;
    row.map(decode_game_plan_override_record).transpose()
}

fn load_game_plan_selection(
    connection: &Connection,
    season_id: &str,
    program_id: &str,
    game_id: &str,
) -> Result<GamePlanSelection, PersistenceError> {
    let scope_revision =
        load_game_plan_override_revision(connection, season_id, program_id, game_id)?;
    if let Some(record) =
        load_game_plan_override_record(connection, season_id, program_id, game_id)?
    {
        if record.revision != scope_revision {
            return Err(PersistenceError::GamePlanDigestMismatch);
        }
        return Ok(GamePlanSelection {
            season_id: record.season_id,
            program_id: record.program_id,
            game_id: Some(record.game_id),
            revision: record.revision,
            persisted: true,
            strategy_source: GamePlanStrategySource::GameOverride,
            strategy: Some(record.strategy),
        });
    }
    let season_default = load_game_plan_record(connection, season_id, program_id)?;
    Ok(GamePlanSelection {
        season_id: season_id.to_owned(),
        program_id: program_id.to_owned(),
        game_id: Some(game_id.to_owned()),
        revision: scope_revision,
        persisted: false,
        strategy_source: if season_default.is_some() {
            GamePlanStrategySource::SeasonDefault
        } else {
            GamePlanStrategySource::GeneratedDefault
        },
        strategy: season_default.map(|record| record.strategy),
    })
}

fn load_game_plan_override_revision(
    connection: &Connection,
    season_id: &str,
    program_id: &str,
    game_id: &str,
) -> Result<u64, PersistenceError> {
    let revision = connection.query_row(
        "SELECT COALESCE(MAX(revision), 0)
         FROM game_plan_override_journal
         WHERE season_id = ?1 AND program_id = ?2 AND game_id = ?3",
        params![season_id, program_id, game_id],
        |row| row.get::<_, i64>(0),
    )?;
    if revision < 0 {
        return Err(PersistenceError::GamePlanDigestMismatch);
    }
    Ok(revision as u64)
}

fn decode_game_plan_override_record(
    row: (String, String, String, i64, String, String),
) -> Result<GamePlanOverrideRecord, PersistenceError> {
    let (season_id, program_id, game_id, revision, strategy_digest, strategy_json) = row;
    if revision <= 0
        || game_id.is_empty()
        || game_id.len() > 128
        || !valid_digest(&strategy_digest)
        || game_plan_override_digest(
            &season_id,
            &program_id,
            &game_id,
            revision as u64,
            &strategy_json,
        ) != strategy_digest
    {
        return Err(PersistenceError::GamePlanDigestMismatch);
    }
    let strategy = serde_json::from_str::<GameStrategy>(&strategy_json)
        .map_err(|_| PersistenceError::GamePlanDigestMismatch)?;
    Ok(GamePlanOverrideRecord {
        season_id,
        program_id,
        game_id,
        revision: revision as u64,
        strategy_digest,
        strategy,
    })
}

fn load_basketball_record(
    connection: &Connection,
) -> Result<Option<(i64, i64, String, String)>, PersistenceError> {
    Ok(connection
        .query_row(
            "SELECT
                basketball_schema_version,
                revision,
                authoritative_digest,
                payload_json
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
        .optional()?)
}

fn load_authoritative_save_snapshot(
    connection: &Connection,
) -> Result<AuthoritativeSaveSnapshot, PersistenceError> {
    let world_record = load_world_record(connection)?.ok_or(PersistenceError::WorldNotFound)?;
    let world_digest = world_record.2.clone();
    let world = decode_world_record(world_record)?;
    let basketball_record =
        load_basketball_record(connection)?.ok_or(PersistenceError::BasketballNotFound)?;
    let basketball_digest = basketball_record.2.clone();
    let basketball =
        decode_basketball_record_with_world_digest(basketball_record, &world, &world_digest)?;
    let authoritative_digest =
        cached_authoritative_save_digest(&world, &world_digest, &basketball, &basketball_digest)?;
    Ok(AuthoritativeSaveSnapshot {
        world,
        basketball,
        authoritative_digest,
    })
}

fn load_authoritative_save_and_season(
    connection: &Connection,
) -> Result<(AuthoritativeSaveSnapshot, SeasonSnapshot), PersistenceError> {
    let world_record = load_world_record(connection)?.ok_or(PersistenceError::WorldNotFound)?;
    let world_digest = world_record.2.clone();
    let world = decode_world_record(world_record)?;
    let basketball_record =
        load_basketball_record(connection)?.ok_or(PersistenceError::BasketballNotFound)?;
    let basketball_digest = basketball_record.2.clone();
    let basketball =
        decode_basketball_record_with_world_digest(basketball_record, &world, &world_digest)?;
    let authoritative_digest =
        cached_authoritative_save_digest(&world, &world_digest, &basketball, &basketball_digest)?;
    let season_record = load_season_record(connection)?.ok_or(PersistenceError::SeasonNotFound)?;
    let season = decode_season_record_with_world_digest(season_record, &world, &world_digest)?;
    Ok((
        AuthoritativeSaveSnapshot {
            world,
            basketball,
            authoritative_digest,
        },
        season,
    ))
}

struct StoredPackStateRecord {
    provenance_kind: String,
    revision: i64,
    pack_schema_version: Option<i64>,
    base_pack_id: Option<String>,
    base_pack_version: Option<String>,
    base_snapshot_hash: Option<String>,
    base_snapshot_json: Option<String>,
    active_identity_pack_id: Option<String>,
    active_identity_pack_version: Option<String>,
    presentation_snapshot_hash: Option<String>,
    presentation_snapshot_json: Option<String>,
    compatibility_digest: Option<String>,
    authoritative_history_digest: Option<String>,
    combined_digest: Option<String>,
    legacy_generated_universe_version: Option<String>,
}

fn load_pack_provenance(
    connection: &Connection,
) -> Result<Option<PackProvenance>, PersistenceError> {
    let record = connection
        .query_row(
            "SELECT
                provenance_kind,
                revision,
                pack_schema_version,
                base_pack_id,
                base_pack_version,
                base_snapshot_hash,
                base_snapshot_json,
                active_identity_pack_id,
                active_identity_pack_version,
                presentation_snapshot_hash,
                presentation_snapshot_json,
                compatibility_digest,
                authoritative_history_digest,
                combined_digest,
                legacy_generated_universe_version
             FROM pack_state WHERE singleton = 1",
            [],
            |row| {
                Ok(StoredPackStateRecord {
                    provenance_kind: row.get(0)?,
                    revision: row.get(1)?,
                    pack_schema_version: row.get(2)?,
                    base_pack_id: row.get(3)?,
                    base_pack_version: row.get(4)?,
                    base_snapshot_hash: row.get(5)?,
                    base_snapshot_json: row.get(6)?,
                    active_identity_pack_id: row.get(7)?,
                    active_identity_pack_version: row.get(8)?,
                    presentation_snapshot_hash: row.get(9)?,
                    presentation_snapshot_json: row.get(10)?,
                    compatibility_digest: row.get(11)?,
                    authoritative_history_digest: row.get(12)?,
                    combined_digest: row.get(13)?,
                    legacy_generated_universe_version: row.get(14)?,
                })
            },
        )
        .optional()?;
    record.map(decode_pack_state_record).transpose()
}

type ArchivedGameHistoryDigest = (
    Vec<(String, u16, String, String)>,
    Vec<(String, String, String)>,
    Vec<(String, String, String, String, u64)>,
);

fn validate_archived_game_history(
    connection: &Connection,
) -> Result<ArchivedGameHistoryDigest, PersistenceError> {
    let season_ids = {
        let mut statement = connection.prepare(
            "SELECT season_id
             FROM archived_season_game_context
             ORDER BY season_year, season_id",
        )?;
        statement
            .query_map([], |row| row.get::<_, String>(0))?
            .collect::<Result<Vec<_>, _>>()?
    };
    let mut contexts = Vec::with_capacity(season_ids.len());
    for season_id in &season_ids {
        let context = load_archived_game_season_context(connection, season_id)?
            .ok_or(PersistenceError::InvalidMigrationHistory)?;
        contexts.push((
            season_id.clone(),
            context.season.season_year,
            context.save.authoritative_digest,
            season_snapshot_digest(&context.season, &context.save.world)?,
        ));
    }

    let simple_rows = {
        let mut statement = connection.prepare(
            "SELECT season_id, game_id, payload_json
             FROM archived_game_results
             ORDER BY season_id, game_id",
        )?;
        statement
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?
    };
    let mut simple = Vec::with_capacity(simple_rows.len());
    for (season_id, game_id, payload) in simple_rows {
        let result: SimulateGameResult = serde_json::from_str(&payload)?;
        result.validate()?;
        if result.game_id != game_id || !verify_authoritative_digest(&result) {
            return Err(PersistenceError::DigestMismatch(game_id));
        }
        simple.push((season_id, game_id, result.checksum));
    }

    let detailed_keys = {
        let mut statement = connection.prepare(
            "SELECT season_id, game_id
             FROM archived_detailed_game_results
             ORDER BY season_id, game_id",
        )?;
        statement
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })?
            .collect::<Result<Vec<_>, _>>()?
    };
    let mut detailed = Vec::with_capacity(detailed_keys.len());
    for (season_id, game_id) in detailed_keys {
        if !season_ids.contains(&season_id) {
            return Err(PersistenceError::InvalidMigrationHistory);
        }
        let record = decode_detailed_game_row(load_archived_detailed_game_row(
            connection, &season_id, &game_id,
        )?)?
        .ok_or(PersistenceError::InvalidMigrationHistory)?;
        if record.result.game_id.as_str() != game_id {
            return Err(PersistenceError::DetailedGameDigestMismatch(game_id));
        }
        detailed.push((
            season_id,
            game_id,
            record.result.authoritative_digest,
            record.analytics.package_digest,
            record.persisted_season_revision,
        ));
    }
    Ok((contexts, simple, detailed))
}

fn current_save_backup_digest(connection: &Connection) -> Result<String, PersistenceError> {
    let user_version =
        connection.pragma_query_value::<i64, _>(None, "user_version", |row| row.get(0))?;
    let save = load_authoritative_save_snapshot(connection)?;
    let season_record = load_season_record(connection)?.ok_or(PersistenceError::SeasonNotFound)?;
    let season = decode_season_record(season_record, &save.world)?;
    let season_digest = season_snapshot_digest(&season, &save.world)?;
    let pack = load_pack_provenance(connection)?.ok_or(PersistenceError::PackProvenanceNotFound)?;
    let detailed_games = validate_detailed_game_rows(connection)?;
    let orchestration = load_orchestration_record(connection)?;
    let orchestration_chain = validate_orchestration_journal(connection, orchestration.as_ref())?;
    let orchestration_projection = if let Some(record) = orchestration {
        validate_orchestration_record(&record, &save.world, &season)?;
        validate_orchestration_payload_projection(&record)?;
        Some((
            record.sequence,
            record.checkpoint_digest,
            orchestration_payload_hash(&record.payload_json),
        ))
    } else {
        None
    };
    let bytes = if user_version == 7 {
        serde_json::to_vec(&(
            "cbb-dynasty/save-backup-v7",
            save.authoritative_digest,
            season_digest,
            pack,
            detailed_games,
            orchestration_projection,
            orchestration_chain,
        ))?
    } else {
        let recruiting = load_recruiting_record(connection, &save.world, &season)?;
        let recruiting_chain = validate_recruiting_journal(connection, recruiting.as_ref())?;
        let recruiting_projection = recruiting
            .as_ref()
            .map(|state| {
                Ok::<_, PersistenceError>((
                    state.revision,
                    state.authoritative_digest().map_err(|error| {
                        PersistenceError::InvalidRecruitingState(error.to_string())
                    })?,
                    recruiting_payload_hash(&serde_json::to_string(state)?),
                    state
                        .production_context
                        .as_ref()
                        .ok_or(PersistenceError::RecruitingDigestMismatch)?
                        .season_id
                        .clone(),
                    state
                        .production_context
                        .as_ref()
                        .ok_or(PersistenceError::RecruitingDigestMismatch)?
                        .user_program_id
                        .clone(),
                ))
            })
            .transpose()?;
        if user_version == 8 {
            serde_json::to_vec(&(
                "cbb-dynasty/save-backup-v8",
                save.authoritative_digest,
                season_digest,
                pack,
                detailed_games,
                orchestration_projection,
                orchestration_chain,
                recruiting_projection,
                recruiting_chain,
            ))?
        } else {
            let economy = load_economy_record(connection, &save.world, &season)?;
            let economy_chain = validate_economy_journal(connection, economy.as_ref())?;
            let economy_projection = economy
                .as_ref()
                .map(|state| {
                    Ok::<_, PersistenceError>((
                        state.revision,
                        state.authoritative_digest().map_err(|error| {
                            PersistenceError::InvalidEconomyState(error.to_string())
                        })?,
                        economy_payload_hash(&serde_json::to_string(state)?),
                        state
                            .production_context
                            .as_ref()
                            .ok_or(PersistenceError::EconomyDigestMismatch)?
                            .season_id
                            .clone(),
                        state
                            .production_context
                            .as_ref()
                            .ok_or(PersistenceError::EconomyDigestMismatch)?
                            .user_program_id
                            .clone(),
                    ))
                })
                .transpose()?;
            if user_version == 9 {
                serde_json::to_vec(&(
                    "cbb-dynasty/save-backup-v9",
                    save.authoritative_digest,
                    season_digest,
                    pack,
                    detailed_games,
                    orchestration_projection,
                    orchestration_chain,
                    recruiting_projection,
                    recruiting_chain,
                    economy_projection,
                    economy_chain,
                ))?
            } else {
                let development = development_persistence::load_development_index(
                    connection,
                    &save.world,
                    &season,
                    &save.basketball,
                )?;
                let development_programs = development
                    .as_ref()
                    .map(|index| {
                        development_persistence::validate_all_development_program_rows(
                            connection,
                            index,
                            &save.basketball,
                        )
                    })
                    .transpose()?
                    .unwrap_or_default();
                let development_chain = development_persistence::validate_development_journal(
                    connection,
                    development.as_ref(),
                )?;
                let development_projection = development
                    .as_ref()
                    .map(|state| {
                        Ok::<_, PersistenceError>((
                            state.revision,
                            state.authoritative_digest().map_err(|error| {
                                PersistenceError::InvalidDevelopmentState(error.to_string())
                            })?,
                            blake3::hash(&serde_json::to_vec(state)?)
                                .to_hex()
                                .to_string(),
                            state.production_context.season_id.clone(),
                            state.production_context.user_program_id.clone(),
                            state.production_context.source_basketball_revision,
                        ))
                    })
                    .transpose()?;
                if user_version == 10 {
                    serde_json::to_vec(&(
                        "cbb-dynasty/save-backup-v10",
                        save.authoritative_digest,
                        season_digest,
                        pack,
                        detailed_games,
                        orchestration_projection,
                        orchestration_chain,
                        recruiting_projection,
                        recruiting_chain,
                        economy_projection,
                        economy_chain,
                        development_projection,
                        development_programs,
                        development_chain,
                    ))?
                } else {
                    let careers = careers_persistence::load_careers_index_for_backup(connection)?;
                    let careers_shards = careers
                        .as_ref()
                        .map(|index| {
                            careers_persistence::validate_all_careers_shards(connection, index)
                        })
                        .transpose()?;
                    let careers_journal = careers_persistence::validate_careers_journal(
                        connection,
                        careers.as_ref(),
                    )?;
                    let careers_projection = careers.as_ref().map(|index| {
                        (
                            index.schema_version,
                            index.revision,
                            index.authoritative_digest.clone(),
                            index.initial_authority_digest.clone(),
                            index.identity_registry_digest.clone(),
                            index.player_root_digest.clone(),
                            index.program_root_digest.clone(),
                            index.player_count,
                            index.program_count,
                            index.completed_archive_count,
                            index.completed_archive_root_digest.clone(),
                            index.production_context.clone(),
                            index.initial_world_digest.clone(),
                            index.initial_basketball_digest.clone(),
                        )
                    });
                    let prior_domains = (
                        save.authoritative_digest,
                        season_digest,
                        pack,
                        detailed_games,
                        orchestration_projection,
                        orchestration_chain,
                        recruiting_projection,
                        recruiting_chain,
                        economy_projection,
                        economy_chain,
                        development_projection,
                        development_programs,
                        development_chain,
                    );
                    if user_version == 11 {
                        serde_json::to_vec(&(
                            "cbb-dynasty/save-backup-v11",
                            &prior_domains,
                            &careers_projection,
                            &careers_shards,
                            &careers_journal,
                        ))?
                    } else {
                        let programs =
                            programs_persistence::load_programs_index_for_backup(connection)?;
                        let programs_shards = programs
                            .as_ref()
                            .map(|index| {
                                programs_persistence::validate_all_programs_shards(
                                    connection, index,
                                )
                            })
                            .transpose()?;
                        let programs_journal = programs_persistence::validate_programs_journal(
                            connection,
                            programs.as_ref(),
                        )?;
                        if user_version == 12 {
                            serde_json::to_vec(&(
                                "cbb-dynasty/save-backup-v12",
                                (
                                    &prior_domains,
                                    &careers_projection,
                                    &careers_shards,
                                    &careers_journal,
                                ),
                                &programs,
                                &programs_shards,
                                &programs_journal,
                            ))?
                        } else {
                            let postseason = load_postseason_history_record(connection)?;
                            let control = load_dynasty_control_record(connection)?;
                            let prior = (
                                (
                                    (
                                        &prior_domains,
                                        &careers_projection,
                                        &careers_shards,
                                        &careers_journal,
                                    ),
                                    &programs,
                                    &programs_shards,
                                    &programs_journal,
                                ),
                                postseason,
                                control,
                            );
                            if user_version == 13 {
                                serde_json::to_vec(&("cbb-dynasty/save-backup-v13", prior))?
                            } else {
                                let archived_games = validate_archived_game_history(connection)?;
                                if user_version == 14 {
                                    serde_json::to_vec(&(
                                        "cbb-dynasty/save-backup-v14",
                                        prior,
                                        archived_games,
                                    ))?
                                } else if user_version == 15 {
                                    let game_plans = validate_game_plan_history(connection)?;
                                    serde_json::to_vec(&(
                                        "cbb-dynasty/save-backup-v15",
                                        prior,
                                        archived_games,
                                        game_plans,
                                    ))?
                                } else {
                                    let game_plans = validate_game_plan_history(connection)?;
                                    let postseason_progress =
                                        postseason_progress_persistence::validate_postseason_progress_history(
                                            connection,
                                        )?;
                                    if user_version == 16 {
                                        serde_json::to_vec(&(
                                            "cbb-dynasty/save-backup-v16",
                                            prior,
                                            archived_games,
                                            game_plans,
                                            postseason_progress,
                                        ))?
                                    } else if user_version == 17 {
                                        let careers_archives =
                                            careers_persistence::validate_careers_completed_season_archives(
                                                connection,
                                            )?;
                                        serde_json::to_vec(&(
                                            "cbb-dynasty/save-backup-v17",
                                            prior,
                                            archived_games,
                                            game_plans,
                                            postseason_progress,
                                            careers_archives,
                                        ))?
                                    } else {
                                        let careers_archives =
                                            careers_persistence::validate_careers_completed_season_archives(
                                                connection,
                                            )?;
                                        let league_memory =
                                            league_memory_persistence::validate_league_memory_backup_history(
                                                connection,
                                            )?;
                                        if user_version == 18 {
                                            serde_json::to_vec(&(
                                                "cbb-dynasty/save-backup-v18",
                                                prior,
                                                archived_games,
                                                game_plans,
                                                postseason_progress,
                                                careers_archives,
                                                league_memory,
                                            ))?
                                        } else {
                                            let game_plan_overrides =
                                                validate_game_plan_override_history(connection)?;
                                            let prior = (
                                                "cbb-dynasty/save-backup-v19",
                                                (
                                                    prior,
                                                    archived_games,
                                                    game_plans,
                                                    postseason_progress,
                                                    careers_archives,
                                                    league_memory,
                                                ),
                                                game_plan_overrides,
                                            );
                                            if user_version == 19 {
                                                serde_json::to_vec(&prior)?
                                            } else {
                                                let editor_packs = editor_pack_persistence::validate_editor_pack_backup_history(
                                                    connection,
                                                )?;
                                                let prior = (
                                                    "cbb-dynasty/save-backup-v20",
                                                    prior,
                                                    editor_packs,
                                                );
                                                if user_version == 20 {
                                                    serde_json::to_vec(&prior)?
                                                } else {
                                                    let live_session_checkpoint = connection
                                                        .query_row(
                                                            "SELECT
                                                                checkpoint_schema_version,
                                                                session_version,
                                                                session_id,
                                                                game_id,
                                                                program_id,
                                                                mode,
                                                                snapshot_digest,
                                                                authority_kind,
                                                                authority_revision,
                                                                authority_digest,
                                                                payload_digest,
                                                                payload_json
                                                             FROM live_game_session_checkpoint
                                                             WHERE singleton = 1",
                                                            [],
                                                            |row| {
                                                                Ok(LiveSessionCheckpointRecord {
                                                                    checkpoint_schema_version: row
                                                                        .get(0)?,
                                                                    session_version: row.get(1)?,
                                                                    session_id: row.get(2)?,
                                                                    game_id: row.get(3)?,
                                                                    program_id: row.get(4)?,
                                                                    mode: row.get(5)?,
                                                                    snapshot_digest: row.get(6)?,
                                                                    authority_kind: row.get(7)?,
                                                                    authority_revision: row
                                                                        .get(8)?,
                                                                    authority_digest: row.get(9)?,
                                                                    payload_digest: row.get(10)?,
                                                                    payload_json: row.get(11)?,
                                                                })
                                                            },
                                                        )
                                                        .optional()?;
                                                    if let Some(record) = &live_session_checkpoint {
                                                        validate_live_session_checkpoint_record(
                                                            record,
                                                        )?;
                                                    }
                                                    serde_json::to_vec(&(
                                                        "cbb-dynasty/save-backup-v21",
                                                        prior,
                                                        live_session_checkpoint,
                                                    ))?
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    };
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

type GamePlanJournalDigest = (String, String, u64, String, u64, String, String);

fn validate_game_plan_history(
    connection: &Connection,
) -> Result<(Vec<GamePlanRecord>, Vec<GamePlanJournalDigest>), PersistenceError> {
    let mut current_statement = connection.prepare(
        "SELECT season_id, program_id, revision, strategy_digest, strategy_json
         FROM game_plans ORDER BY season_id, program_id",
    )?;
    let current_rows = current_statement.query_map([], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, i64>(2)?,
            row.get::<_, String>(3)?,
            row.get::<_, String>(4)?,
        ))
    })?;
    let mut current = Vec::new();
    for row in current_rows {
        current.push(decode_game_plan_record(row?)?);
    }

    let mut journal_statement = connection.prepare(
        "SELECT
            season_id,
            program_id,
            revision,
            request_id,
            expected_revision,
            request_hash,
            strategy_digest,
            strategy_json
         FROM game_plan_journal
         ORDER BY season_id, program_id, revision",
    )?;
    let journal_rows = journal_statement.query_map([], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, i64>(2)?,
            row.get::<_, String>(3)?,
            row.get::<_, i64>(4)?,
            row.get::<_, String>(5)?,
            row.get::<_, String>(6)?,
            row.get::<_, String>(7)?,
        ))
    })?;
    let mut journal = Vec::new();
    for row in journal_rows {
        let (
            season_id,
            program_id,
            revision,
            request_id,
            expected_revision,
            request_hash,
            strategy_digest,
            strategy_json,
        ) = row?;
        if revision <= 0
            || expected_revision < 0
            || revision != expected_revision.saturating_add(1)
            || request_id.is_empty()
            || request_id.len() > 128
            || game_plan_request_hash(
                &season_id,
                &program_id,
                expected_revision as u64,
                &strategy_json,
            ) != request_hash
        {
            return Err(PersistenceError::GamePlanDigestMismatch);
        }
        let decoded = decode_game_plan_record((
            season_id.clone(),
            program_id.clone(),
            revision,
            strategy_digest.clone(),
            strategy_json,
        ))?;
        journal.push((
            season_id,
            program_id,
            decoded.revision,
            request_id,
            expected_revision as u64,
            request_hash,
            strategy_digest,
        ));
    }
    for record in &current {
        let Some(latest) = journal
            .iter()
            .filter(|entry| entry.0 == record.season_id && entry.1 == record.program_id)
            .max_by_key(|entry| entry.2)
        else {
            return Err(PersistenceError::GamePlanDigestMismatch);
        };
        if latest.2 != record.revision || latest.6 != record.strategy_digest {
            return Err(PersistenceError::GamePlanDigestMismatch);
        }
    }
    Ok((current, journal))
}

type GamePlanOverrideJournalDigest = (
    String,
    String,
    String,
    u64,
    String,
    String,
    u64,
    String,
    String,
);

fn validate_game_plan_override_history(
    connection: &Connection,
) -> Result<
    (
        Vec<GamePlanOverrideRecord>,
        Vec<GamePlanOverrideJournalDigest>,
    ),
    PersistenceError,
> {
    let duplicate_request_id = connection.query_row(
        "SELECT EXISTS (
            SELECT 1
            FROM game_plan_override_journal AS override_journal
            INNER JOIN game_plan_journal AS season_journal
                ON season_journal.request_id = override_journal.request_id
        )",
        [],
        |row| row.get::<_, bool>(0),
    )?;
    if duplicate_request_id {
        return Err(PersistenceError::GamePlanDigestMismatch);
    }

    let mut current_statement = connection.prepare(
        "SELECT
            season_id,
            program_id,
            game_id,
            revision,
            request_id,
            strategy_digest,
            strategy_json
         FROM game_plan_overrides
         ORDER BY season_id, program_id, game_id",
    )?;
    let current_rows = current_statement.query_map([], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, i64>(3)?,
            row.get::<_, String>(4)?,
            row.get::<_, String>(5)?,
            row.get::<_, String>(6)?,
        ))
    })?;
    let mut current = Vec::new();
    for row in current_rows {
        let (season_id, program_id, game_id, revision, request_id, digest, strategy_json) = row?;
        if request_id.is_empty() || request_id.len() > 128 {
            return Err(PersistenceError::GamePlanDigestMismatch);
        }
        current.push((
            decode_game_plan_override_record((
                season_id,
                program_id,
                game_id,
                revision,
                digest,
                strategy_json,
            ))?,
            request_id,
        ));
    }

    let mut journal_statement = connection.prepare(
        "SELECT
            season_id,
            program_id,
            game_id,
            revision,
            request_id,
            operation,
            expected_revision,
            request_hash,
            strategy_digest,
            strategy_json
         FROM game_plan_override_journal
         ORDER BY season_id, program_id, game_id, revision",
    )?;
    let journal_rows = journal_statement.query_map([], |row| {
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
            row.get::<_, String>(9)?,
        ))
    })?;
    let mut journal = Vec::new();
    let mut latest_by_scope = std::collections::BTreeMap::new();
    for row in journal_rows {
        let (
            season_id,
            program_id,
            game_id,
            revision,
            request_id,
            operation,
            expected_revision,
            request_hash,
            strategy_digest,
            strategy_json,
        ) = row?;
        if revision <= 0
            || expected_revision < 0
            || revision != expected_revision.saturating_add(1)
            || request_id.is_empty()
            || request_id.len() > 128
            || !matches!(operation.as_str(), "save" | "clear")
        {
            return Err(PersistenceError::GamePlanDigestMismatch);
        }
        if operation == "save" {
            if game_plan_override_request_hash(
                &season_id,
                &program_id,
                &game_id,
                expected_revision as u64,
                &strategy_json,
            ) != request_hash
            {
                return Err(PersistenceError::GamePlanDigestMismatch);
            }
            decode_game_plan_override_record((
                season_id.clone(),
                program_id.clone(),
                game_id.clone(),
                revision,
                strategy_digest.clone(),
                strategy_json,
            ))?;
        } else if strategy_json != "null"
            || game_plan_override_clear_request_hash(
                &season_id,
                &program_id,
                &game_id,
                expected_revision as u64,
            ) != request_hash
            || game_plan_override_clear_digest(&season_id, &program_id, &game_id, revision as u64)
                != strategy_digest
        {
            return Err(PersistenceError::GamePlanDigestMismatch);
        }
        let scope = (season_id.clone(), program_id.clone(), game_id.clone());
        let previous_revision = latest_by_scope
            .get(&scope)
            .map_or(0, |(revision, _, _, _)| *revision);
        if expected_revision as u64 != previous_revision {
            return Err(PersistenceError::GamePlanDigestMismatch);
        }
        let entry = (
            season_id,
            program_id,
            game_id,
            revision as u64,
            request_id,
            operation,
            expected_revision as u64,
            request_hash,
            strategy_digest,
        );
        latest_by_scope.insert(
            scope,
            (entry.3, entry.4.clone(), entry.5.clone(), entry.8.clone()),
        );
        journal.push(entry);
    }
    let mut current_scopes = std::collections::BTreeMap::new();
    for (record, request_id) in &current {
        let scope = (
            record.season_id.clone(),
            record.program_id.clone(),
            record.game_id.clone(),
        );
        let Some((revision, latest_request_id, operation, strategy_digest)) =
            latest_by_scope.get(&scope)
        else {
            return Err(PersistenceError::GamePlanDigestMismatch);
        };
        if *revision != record.revision
            || latest_request_id != request_id
            || operation != "save"
            || strategy_digest != &record.strategy_digest
        {
            return Err(PersistenceError::GamePlanDigestMismatch);
        }
        current_scopes.insert(scope, ());
    }
    for (scope, (_, _, operation, _)) in &latest_by_scope {
        if (operation == "save") != current_scopes.contains_key(scope) {
            return Err(PersistenceError::GamePlanDigestMismatch);
        }
    }
    Ok((
        current.into_iter().map(|(record, _)| record).collect(),
        journal,
    ))
}

type RecruitingJournalDigest = (u64, String, String, String, String, String, u64, String);
type EconomyJournalDigest = (
    u64,
    String,
    String,
    String,
    String,
    String,
    u64,
    String,
    u64,
    u64,
);

fn validate_economy_journal(
    connection: &Connection,
    current: Option<&EconomyState>,
) -> Result<Vec<EconomyJournalDigest>, PersistenceError> {
    let mut statement = connection.prepare(
        "SELECT revision, request_id, operation, request_hash, previous_state_digest,
                state_digest, payload_hash, payload_json, orchestration_sequence,
                orchestration_digest, source_world_revision, source_season_revision
         FROM economy_journal ORDER BY revision",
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
            row.get::<_, i64>(10)?,
            row.get::<_, i64>(11)?,
        ))
    })?;
    let mut chain = Vec::new();
    let mut previous = None;
    for row in rows {
        let (
            revision,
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
        ) = row?;
        if revision < 0
            || orchestration_sequence < 0
            || source_world_revision < 0
            || source_season_revision < 0
            || revision as usize != chain.len()
            || validate_economy_request(&request_id, &operation, &request_hash).is_err()
            || stored_previous != previous
            || !valid_digest(&state_digest)
            || !valid_digest(&orchestration_digest)
            || payload_hash != economy_payload_hash(&payload)
        {
            return Err(PersistenceError::EconomyDigestMismatch);
        }
        let state = decode_economy_payload(&payload, &state_digest)?;
        if state.revision != revision as u64 {
            return Err(PersistenceError::EconomyDigestMismatch);
        }
        let checkpoint =
            load_orchestration_journal_record(connection, orchestration_sequence as u64)?;
        let checkpoint_payload: serde_json::Value = serde_json::from_str(&checkpoint.payload_json)?;
        let checkpoint_season_id = checkpoint_payload
            .get("clock")
            .and_then(|clock| clock.get("seasonId"))
            .and_then(serde_json::Value::as_str);
        let checkpoint_season_year = checkpoint_payload
            .get("clock")
            .and_then(|clock| clock.get("seasonYear"))
            .and_then(serde_json::Value::as_u64);
        let context = state
            .production_context
            .as_ref()
            .ok_or(PersistenceError::EconomyDigestMismatch)?;
        if checkpoint.checkpoint_digest != orchestration_digest
            || checkpoint.world_revision != source_world_revision as u64
            || checkpoint.season_revision != source_season_revision as u64
            || checkpoint_season_id != Some(context.season_id.as_str())
            || checkpoint_season_year != Some(u64::from(context.season_year))
            || state.current_season != context.season_year
        {
            return Err(PersistenceError::EconomyDigestMismatch);
        }
        chain.push((
            revision as u64,
            request_id,
            operation,
            request_hash,
            state_digest.clone(),
            payload_hash,
            orchestration_sequence as u64,
            orchestration_digest,
            source_world_revision as u64,
            source_season_revision as u64,
        ));
        previous = Some(state_digest);
    }
    match (current, chain.last()) {
        (None, None) => {}
        (Some(current), Some((revision, _, _, _, digest, _, _, _, _, _)))
            if *revision == current.revision
                && digest
                    == &current.authoritative_digest().map_err(|error| {
                        PersistenceError::InvalidEconomyState(error.to_string())
                    })? => {}
        _ => return Err(PersistenceError::EconomyDigestMismatch),
    }
    Ok(chain)
}

fn validate_recruiting_journal(
    connection: &Connection,
    current: Option<&RecruitingState>,
) -> Result<Vec<RecruitingJournalDigest>, PersistenceError> {
    let mut statement = connection.prepare(
        "SELECT
            revision,
            request_id,
            operation,
            request_hash,
            previous_state_digest,
            state_digest,
            payload_hash,
            payload_json,
            orchestration_sequence,
            orchestration_digest
         FROM recruiting_journal ORDER BY revision",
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
    let mut chain = Vec::new();
    let mut previous = None;
    for row in rows {
        let (
            revision,
            request_id,
            operation,
            request_hash,
            stored_previous,
            state_digest,
            payload_hash,
            payload,
            orchestration_sequence,
            orchestration_digest,
        ) = row?;
        if revision < 0
            || orchestration_sequence < 0
            || revision as usize != chain.len()
            || validate_recruiting_request(&request_id, &operation, &request_hash).is_err()
            || stored_previous != previous
            || !valid_digest(&state_digest)
            || !valid_digest(&orchestration_digest)
            || payload_hash != recruiting_payload_hash(&payload)
        {
            return Err(PersistenceError::RecruitingDigestMismatch);
        }
        let state = decode_recruiting_payload(&payload, &state_digest)?;
        if state.revision != revision as u64 {
            return Err(PersistenceError::RecruitingDigestMismatch);
        }
        let checkpoint =
            load_orchestration_journal_record(connection, orchestration_sequence as u64)?;
        if checkpoint.checkpoint_digest != orchestration_digest {
            return Err(PersistenceError::RecruitingDigestMismatch);
        }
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
            if *revision == current.revision
                && digest
                    == &current.authoritative_digest().map_err(|error| {
                        PersistenceError::InvalidRecruitingState(error.to_string())
                    })? => {}
        _ => return Err(PersistenceError::RecruitingDigestMismatch),
    }
    Ok(chain)
}

fn validate_detailed_game_rows(
    connection: &Connection,
) -> Result<Vec<(String, String, String, u64)>, PersistenceError> {
    let mut statement = connection.prepare(
        "SELECT
            game_id,
            authoritative_digest,
            analytics_digest,
            persisted_season_revision,
            input_json,
            result_json,
            analytics_json
         FROM detailed_game_results ORDER BY game_id",
    )?;
    let rows = statement.query_map([], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, i64>(3)?,
            row.get::<_, String>(4)?,
            row.get::<_, String>(5)?,
            row.get::<_, String>(6)?,
        ))
    })?;
    let mut digests = Vec::new();
    for row in rows {
        let (
            game_id,
            stored_result_digest,
            stored_analytics_digest,
            persisted_revision,
            input_json,
            result_json,
            analytics_json,
        ) = row?;
        if persisted_revision < 0 {
            return Err(PersistenceError::InvalidMigrationHistory);
        }
        let input: DetailedGameInput = serde_json::from_str(&input_json)?;
        let result: DetailedGameResult = serde_json::from_str(&result_json)?;
        let analytics: PostgameAnalyticsPackage = serde_json::from_str(&analytics_json)?;
        reconcile_detailed_game(&input, &result)?;
        if result.game_id.as_str() != game_id
            || result.authoritative_digest != stored_result_digest
            || !verify_detailed_game_digest(&result)
        {
            return Err(PersistenceError::DetailedGameDigestMismatch(game_id));
        }
        if analytics.package_digest != stored_analytics_digest
            || analytics.game_digest != result.authoritative_digest
            || !verify_postgame_analytics_digest(&analytics)
        {
            return Err(PersistenceError::AnalyticsDigestMismatch(game_id));
        }
        digests.push((
            game_id,
            stored_result_digest,
            stored_analytics_digest,
            persisted_revision as u64,
        ));
    }
    Ok(digests)
}

fn validate_orchestration_payload_projection(
    record: &OrchestrationCheckpointRecord,
) -> Result<(), PersistenceError> {
    let payload: serde_json::Value = serde_json::from_str(&record.payload_json)?;
    let field_matches = payload
        .get("schemaVersion")
        .and_then(serde_json::Value::as_u64)
        == Some(u64::from(record.boundary_schema_version))
        && payload
            .get("engineVersion")
            .and_then(serde_json::Value::as_str)
            == Some(record.engine_version.as_str())
        && payload.get("sequence").and_then(serde_json::Value::as_u64) == Some(record.sequence)
        && payload
            .get("sourceWorldRevision")
            .and_then(serde_json::Value::as_u64)
            == Some(record.world_revision)
        && payload
            .get("sourceSeasonRevision")
            .and_then(serde_json::Value::as_u64)
            == Some(record.season_revision)
        && payload
            .get("sourceWorldDigest")
            .and_then(serde_json::Value::as_str)
            == Some(record.world_digest.as_str())
        && payload
            .get("sourceSeasonDigest")
            .and_then(serde_json::Value::as_str)
            == Some(record.season_digest.as_str())
        && payload
            .get("authoritativeDigest")
            .and_then(serde_json::Value::as_str)
            == Some(record.checkpoint_digest.as_str());
    if !field_matches {
        return Err(PersistenceError::OrchestrationDigestMismatch);
    }
    Ok(())
}

fn validate_orchestration_journal(
    connection: &Connection,
    current: Option<&OrchestrationCheckpointRecord>,
) -> Result<Vec<(u64, String, String)>, PersistenceError> {
    let mut statement = connection.prepare(
        "SELECT
            sequence,
            previous_checkpoint_digest,
            checkpoint_digest,
            payload_hash,
            payload_json
         FROM orchestration_journal ORDER BY sequence",
    )?;
    let rows = statement.query_map([], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, Option<String>>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, String>(3)?,
            row.get::<_, String>(4)?,
        ))
    })?;
    let mut chain = Vec::new();
    let mut previous: Option<String> = None;
    for row in rows {
        let (sequence, stored_previous, checkpoint, payload_hash, payload) = row?;
        if sequence < 0
            || sequence as usize != chain.len()
            || stored_previous != previous
            || !valid_digest(&checkpoint)
            || payload_hash != orchestration_payload_hash(&payload)
        {
            return Err(PersistenceError::OrchestrationDigestMismatch);
        }
        let value = serde_json::from_str::<serde_json::Value>(&payload)?;
        let payload_previous = value
            .get("previousCheckpointDigest")
            .and_then(serde_json::Value::as_str)
            .map(str::to_owned);
        if payload_previous != stored_previous {
            return Err(PersistenceError::OrchestrationDigestMismatch);
        }
        let projection = OrchestrationCheckpointRecord {
            boundary_schema_version: value
                .get("schemaVersion")
                .and_then(serde_json::Value::as_u64)
                .and_then(|value| u16::try_from(value).ok())
                .ok_or(PersistenceError::OrchestrationDigestMismatch)?,
            engine_version: value
                .get("engineVersion")
                .and_then(serde_json::Value::as_str)
                .ok_or(PersistenceError::OrchestrationDigestMismatch)?
                .to_owned(),
            sequence: sequence as u64,
            request_id: "journal-validation".to_owned(),
            world_revision: value
                .get("sourceWorldRevision")
                .and_then(serde_json::Value::as_u64)
                .ok_or(PersistenceError::OrchestrationDigestMismatch)?,
            season_revision: value
                .get("sourceSeasonRevision")
                .and_then(serde_json::Value::as_u64)
                .ok_or(PersistenceError::OrchestrationDigestMismatch)?,
            world_digest: value
                .get("sourceWorldDigest")
                .and_then(serde_json::Value::as_str)
                .ok_or(PersistenceError::OrchestrationDigestMismatch)?
                .to_owned(),
            season_digest: value
                .get("sourceSeasonDigest")
                .and_then(serde_json::Value::as_str)
                .ok_or(PersistenceError::OrchestrationDigestMismatch)?
                .to_owned(),
            previous_checkpoint_digest: stored_previous,
            checkpoint_digest: checkpoint.clone(),
            payload_json: payload,
        };
        validate_orchestration_payload_projection(&projection)?;
        chain.push((sequence as u64, checkpoint.clone(), payload_hash));
        previous = Some(checkpoint);
    }
    match (current, chain.last()) {
        (None, None) => {}
        (Some(current), Some((sequence, digest, _)))
            if *sequence == current.sequence && digest == &current.checkpoint_digest => {}
        _ => return Err(PersistenceError::OrchestrationDigestMismatch),
    }
    Ok(chain)
}

fn insert_legacy_generated_provenance(
    transaction: &Transaction<'_>,
    revision: u64,
    generator_version: &str,
) -> Result<(), PersistenceError> {
    transaction.execute(
        "INSERT INTO pack_state (
            singleton,
            provenance_kind,
            revision,
            legacy_generated_universe_version
        ) VALUES (1, 'legacy-generated', ?1, ?2)",
        params![sqlite_pack_revision(revision)?, generator_version],
    )?;
    Ok(())
}

fn insert_imported_pack_state(
    transaction: &Transaction<'_>,
    state: &ImportedPackSaveState,
) -> Result<(), PersistenceError> {
    validate_imported_pack_save_state(state)?;
    transaction.execute(
        "INSERT INTO pack_state (
            singleton,
            provenance_kind,
            revision,
            pack_schema_version,
            base_pack_id,
            base_pack_version,
            base_snapshot_hash,
            base_snapshot_json,
            active_identity_pack_id,
            active_identity_pack_version,
            presentation_snapshot_hash,
            presentation_snapshot_json,
            compatibility_digest,
            authoritative_history_digest,
            combined_digest
        ) VALUES (
            1,
            'imported-data-pack',
            ?1,
            ?2,
            ?3,
            ?4,
            ?5,
            ?6,
            ?7,
            ?8,
            ?9,
            ?10,
            ?11,
            ?12,
            ?13
        )",
        params![
            sqlite_pack_revision(state.revision)?,
            state.pack_schema_version,
            state.base_pack_id,
            state.base_pack_version,
            state.base_snapshot_hash,
            serde_json::to_string(&state.base_snapshot)?,
            state.active_identity_pack_id,
            state.active_identity_pack_version,
            state.presentation_snapshot_hash,
            serde_json::to_string(&state.presentation_snapshot)?,
            state.compatibility_digest,
            state.authoritative_history_digest,
            state.combined_digest
        ],
    )?;
    Ok(())
}

fn decode_pack_state_record(
    record: StoredPackStateRecord,
) -> Result<PackProvenance, PersistenceError> {
    if record.revision < 0 {
        return Err(PersistenceError::InvalidMigrationHistory);
    }
    if record.provenance_kind == "legacy-generated" {
        let generator_version = record
            .legacy_generated_universe_version
            .ok_or(PersistenceError::InvalidMigrationHistory)?;
        if record.pack_schema_version.is_some()
            || record.base_pack_id.is_some()
            || record.base_pack_version.is_some()
            || record.base_snapshot_hash.is_some()
            || record.base_snapshot_json.is_some()
            || record.active_identity_pack_id.is_some()
            || record.active_identity_pack_version.is_some()
            || record.presentation_snapshot_hash.is_some()
            || record.presentation_snapshot_json.is_some()
            || record.compatibility_digest.is_some()
            || record.authoritative_history_digest.is_some()
            || record.combined_digest.is_some()
        {
            return Err(PersistenceError::InvalidMigrationHistory);
        }
        return Ok(PackProvenance::LegacyGenerated(LegacyGeneratedProvenance {
            revision: record.revision as u64,
            generated_universe_version: generator_version,
        }));
    }
    if record.provenance_kind != "imported-data-pack"
        || record.legacy_generated_universe_version.is_some()
    {
        return Err(PersistenceError::InvalidMigrationHistory);
    }
    let pack_schema_version = record
        .pack_schema_version
        .and_then(|version| u16::try_from(version).ok())
        .ok_or(PersistenceError::InvalidMigrationHistory)?;
    let base_snapshot: ResolvedPackSnapshot = serde_json::from_str(
        &record
            .base_snapshot_json
            .ok_or(PersistenceError::InvalidMigrationHistory)?,
    )?;
    let presentation_snapshot: ResolvedPackSnapshot = serde_json::from_str(
        &record
            .presentation_snapshot_json
            .ok_or(PersistenceError::InvalidMigrationHistory)?,
    )?;
    let state = ImportedPackSaveState {
        schema_version: crate::pack_state::PACK_SAVE_STATE_SCHEMA_VERSION,
        revision: record.revision as u64,
        pack_schema_version,
        base_pack_id: record
            .base_pack_id
            .ok_or(PersistenceError::InvalidMigrationHistory)?,
        base_pack_version: record
            .base_pack_version
            .ok_or(PersistenceError::InvalidMigrationHistory)?,
        base_snapshot,
        base_snapshot_hash: record
            .base_snapshot_hash
            .ok_or(PersistenceError::InvalidMigrationHistory)?,
        active_identity_pack_id: record
            .active_identity_pack_id
            .ok_or(PersistenceError::InvalidMigrationHistory)?,
        active_identity_pack_version: record
            .active_identity_pack_version
            .ok_or(PersistenceError::InvalidMigrationHistory)?,
        presentation_snapshot,
        presentation_snapshot_hash: record
            .presentation_snapshot_hash
            .ok_or(PersistenceError::InvalidMigrationHistory)?,
        compatibility_digest: record
            .compatibility_digest
            .ok_or(PersistenceError::InvalidMigrationHistory)?,
        authoritative_history_digest: record
            .authoritative_history_digest
            .ok_or(PersistenceError::InvalidMigrationHistory)?,
        combined_digest: record
            .combined_digest
            .ok_or(PersistenceError::InvalidMigrationHistory)?,
    };
    validate_imported_pack_save_state(&state)?;
    Ok(PackProvenance::ImportedDataPack(Box::new(state)))
}

type RecruitingRow = (i64, i64, String, String, String, String, String, i64, i64);
type EconomyRow = (i64, i64, String, String, String, String, String, i64, i64);

struct EconomySeasonRolloverCarry {
    state: EconomyState,
    stored_revision: i64,
    stored_digest: String,
}

fn prepare_economy_season_rollover(
    connection: &Connection,
    current_world: &WorldSnapshot,
    current_season: &SeasonSnapshot,
    next_world: &WorldSnapshot,
    next_season: &SeasonSnapshot,
) -> Result<Option<EconomySeasonRolloverCarry>, PersistenceError> {
    let Some(row) = load_economy_row(connection)? else {
        validate_economy_journal(connection, None)?;
        return Ok(None);
    };
    let stored_revision = row.1;
    let stored_digest = row.2.clone();
    let current = decode_economy_record(row, current_world, current_season)?;
    validate_economy_journal(connection, Some(&current))?;
    let next =
        rollover_production_economy(&current, &next_season.season_id, next_season.season_year)
            .map_err(|error| PersistenceError::InvalidEconomyState(error.to_string()))?;
    validate_economy_source(&next, next_world, next_season)?;
    Ok(Some(EconomySeasonRolloverCarry {
        state: next,
        stored_revision,
        stored_digest,
    }))
}

fn load_economy_row(connection: &Connection) -> Result<Option<EconomyRow>, PersistenceError> {
    connection
        .query_row(
            "SELECT
                economy_schema_version,
                revision,
                authoritative_digest,
                payload_hash,
                payload_json,
                season_id,
                user_program_id,
                source_world_revision,
                source_season_revision
             FROM economy_state WHERE singleton = 1",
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
                ))
            },
        )
        .optional()
        .map_err(PersistenceError::from)
}

fn load_economy_record(
    connection: &Connection,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
) -> Result<Option<EconomyState>, PersistenceError> {
    load_economy_row(connection)?
        .map(|row| decode_economy_record(row, world, season))
        .transpose()
}

fn decode_economy_record(
    row: EconomyRow,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
) -> Result<EconomyState, PersistenceError> {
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
    ) = row;
    if schema_version != i64::from(ECONOMY_SCHEMA_VERSION)
        || revision < 0
        || source_world_revision < 0
        || source_season_revision < 0
        || payload_hash != economy_payload_hash(&payload)
    {
        return Err(PersistenceError::EconomyDigestMismatch);
    }
    let state = decode_economy_payload(&payload, &digest)?;
    let context = state
        .production_context
        .as_ref()
        .ok_or(PersistenceError::EconomyDigestMismatch)?;
    if state.revision != revision as u64
        || context.season_id.as_str() != season_id
        || context.user_program_id.as_str() != user_program_id
        || source_world_revision as u64 != world.revision
        || source_season_revision as u64 != season.revision
    {
        return Err(PersistenceError::EconomyDigestMismatch);
    }
    validate_economy_source_links(&state, world, season)?;
    Ok(state)
}

fn decode_current_economy_record(row: EconomyRow) -> Result<EconomyState, PersistenceError> {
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
    ) = row;
    if schema_version != i64::from(ECONOMY_SCHEMA_VERSION)
        || revision < 0
        || source_world_revision < 0
        || source_season_revision < 0
        || payload_hash != economy_payload_hash(&payload)
    {
        return Err(PersistenceError::EconomyDigestMismatch);
    }
    let state = decode_economy_payload(&payload, &digest)?;
    let context = state
        .production_context
        .as_ref()
        .ok_or(PersistenceError::EconomyDigestMismatch)?;
    if state.revision != revision as u64
        || context.season_id.as_str() != season_id
        || context.user_program_id.as_str() != user_program_id
    {
        return Err(PersistenceError::EconomyDigestMismatch);
    }
    Ok(state)
}

fn decode_economy_payload(payload: &str, digest: &str) -> Result<EconomyState, PersistenceError> {
    let cache_key = (
        hash_bytes(digest.as_bytes()),
        hash_bytes(payload.as_bytes()),
    );
    if let Some(cached) = economy_decode_cache().get(&cache_key) {
        return Ok((*cached).clone());
    }
    let state: EconomyState = serde_json::from_str(payload)?;
    state
        .validate()
        .map_err(|error| PersistenceError::InvalidEconomyState(error.to_string()))?;
    if state
        .authoritative_digest()
        .map_err(|error| PersistenceError::InvalidEconomyState(error.to_string()))?
        != digest
    {
        return Err(PersistenceError::EconomyDigestMismatch);
    }
    economy_decode_cache().insert(cache_key, Arc::new(state.clone()));
    Ok(state)
}

fn validate_economy_source(
    state: &EconomyState,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
) -> Result<(), PersistenceError> {
    state
        .validate()
        .map_err(|error| PersistenceError::InvalidEconomyState(error.to_string()))?;
    validate_economy_source_links(state, world, season)
}

fn validate_economy_source_links(
    state: &EconomyState,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
) -> Result<(), PersistenceError> {
    let context = state.production_context.as_ref().ok_or_else(|| {
        PersistenceError::InvalidEconomyState(
            "persisted economy state requires production context".to_owned(),
        )
    })?;
    if context.season_id != season.season_id
        || context.season_year != season.season_year
        || state.current_season != season.season_year
        || state.programs.len() != world.universe.programs.len()
        || !world
            .universe
            .programs
            .iter()
            .any(|program| program.id == context.user_program_id)
        || world
            .universe
            .programs
            .iter()
            .any(|program| !state.programs.contains_key(program.id.as_str()))
    {
        return Err(PersistenceError::InvalidEconomyState(
            "economy source identity does not match the loaded world and season".to_owned(),
        ));
    }
    Ok(())
}

fn validate_economy_rollover_checkpoint(
    checkpoint: &OrchestrationCheckpointRecord,
    economy: Option<&EconomyState>,
) -> Result<(), PersistenceError> {
    let payload: serde_json::Value = serde_json::from_str(&checkpoint.payload_json)?;
    let economy_boundary = payload
        .get("domainBoundaries")
        .and_then(serde_json::Value::as_array)
        .and_then(|boundaries| {
            boundaries.iter().find(|boundary| {
                boundary.get("domain").and_then(serde_json::Value::as_str) == Some("economy")
            })
        })
        .ok_or_else(|| {
            PersistenceError::InvalidOrchestrationBoundary(
                "season rollover checkpoint omits the Economy boundary".to_owned(),
            )
        })?;
    let observed_reference = economy_boundary.get("stateReference");
    let blocker = economy_boundary.get("blocker");
    match economy {
        Some(state) => {
            let expected_digest = state
                .authoritative_digest()
                .map_err(|error| PersistenceError::InvalidEconomyState(error.to_string()))?;
            let reference = observed_reference
                .filter(|reference| !reference.is_null())
                .ok_or_else(|| {
                    PersistenceError::InvalidOrchestrationBoundary(
                        "season rollover checkpoint omits the carried Economy reference".to_owned(),
                    )
                })?;
            let exact = reference.get("domain").and_then(serde_json::Value::as_str)
                == Some("economy")
                && reference
                    .get("schemaVersion")
                    .and_then(serde_json::Value::as_u64)
                    == Some(u64::from(state.schema_version))
                && reference
                    .get("stateVersion")
                    .and_then(serde_json::Value::as_str)
                    == Some(state.simulation_version.as_str())
                && reference
                    .get("revision")
                    .and_then(serde_json::Value::as_u64)
                    == Some(state.revision)
                && reference
                    .get("authoritativeDigest")
                    .and_then(serde_json::Value::as_str)
                    == Some(expected_digest.as_str())
                && blocker.is_some_and(serde_json::Value::is_null);
            if !exact {
                return Err(PersistenceError::InvalidOrchestrationBoundary(
                    "season rollover checkpoint Economy reference is not exact".to_owned(),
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
                    "uninitialized Economy must remain explicitly blocked at rollover".to_owned(),
                ));
            }
        }
    }
    Ok(())
}

fn economy_season_rollover_request_hash(
    previous_digest: &str,
    state: &EconomyState,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
) -> Result<String, PersistenceError> {
    let next_digest = state
        .authoritative_digest()
        .map_err(|error| PersistenceError::InvalidEconomyState(error.to_string()))?;
    let payload = serde_json::to_vec(&(
        "cbb-dynasty/economy-season-rollover/v1",
        previous_digest,
        next_digest,
        world.revision,
        season.revision,
        season.season_id.as_str(),
        season.season_year,
    ))?;
    Ok(calendar_request_hash(
        b"cbb-dynasty/economy-season-rollover-request/v1",
        &payload,
    ))
}

fn insert_economy_state(
    transaction: &Transaction<'_>,
    state: &EconomyState,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
) -> Result<(), PersistenceError> {
    let context = state
        .production_context
        .as_ref()
        .ok_or(PersistenceError::EconomyDigestMismatch)?;
    let digest = state
        .authoritative_digest()
        .map_err(|error| PersistenceError::InvalidEconomyState(error.to_string()))?;
    let payload = serde_json::to_string(state)?;
    transaction.execute(
        "INSERT INTO economy_state (
            singleton, economy_schema_version, revision, authoritative_digest,
            payload_hash, payload_json, season_id, user_program_id,
            source_world_revision, source_season_revision
         ) VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            state.schema_version,
            sqlite_economy_revision(state.revision)?,
            digest,
            economy_payload_hash(&payload),
            payload,
            context.season_id.as_str(),
            context.user_program_id.as_str(),
            sqlite_world_revision(world.revision)?,
            sqlite_season_revision(season.revision)?,
        ],
    )?;
    Ok(())
}

fn update_economy_state(
    transaction: &Transaction<'_>,
    state: &EconomyState,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    stored_revision: i64,
    stored_digest: &str,
) -> Result<(), PersistenceError> {
    let context = state
        .production_context
        .as_ref()
        .ok_or(PersistenceError::EconomyDigestMismatch)?;
    let digest = state
        .authoritative_digest()
        .map_err(|error| PersistenceError::InvalidEconomyState(error.to_string()))?;
    let payload = serde_json::to_string(state)?;
    let updated = transaction.execute(
        "UPDATE economy_state
         SET economy_schema_version = ?1, revision = ?2, authoritative_digest = ?3,
             payload_hash = ?4, payload_json = ?5, season_id = ?6, user_program_id = ?7,
             source_world_revision = ?8, source_season_revision = ?9,
             updated_at = CURRENT_TIMESTAMP
         WHERE singleton = 1 AND revision = ?10 AND authoritative_digest = ?11",
        params![
            state.schema_version,
            sqlite_economy_revision(state.revision)?,
            digest,
            economy_payload_hash(&payload),
            payload,
            context.season_id.as_str(),
            context.user_program_id.as_str(),
            sqlite_world_revision(world.revision)?,
            sqlite_season_revision(season.revision)?,
            stored_revision,
            stored_digest,
        ],
    )?;
    if updated != 1 {
        return Err(PersistenceError::EconomyRevisionConflict);
    }
    Ok(())
}

fn rebind_economy_source(
    transaction: &Transaction<'_>,
    stored_revision: i64,
    stored_digest: &str,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
) -> Result<(), PersistenceError> {
    let updated = transaction.execute(
        "UPDATE economy_state
         SET source_world_revision = ?1, source_season_revision = ?2,
             updated_at = CURRENT_TIMESTAMP
         WHERE singleton = 1 AND revision = ?3 AND authoritative_digest = ?4",
        params![
            sqlite_world_revision(world.revision)?,
            sqlite_season_revision(season.revision)?,
            stored_revision,
            stored_digest,
        ],
    )?;
    if updated != 1 {
        return Err(PersistenceError::EconomyRevisionConflict);
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn insert_economy_journal(
    transaction: &Transaction<'_>,
    request_id: &str,
    operation: &str,
    request_hash: &str,
    previous_state_digest: Option<&str>,
    state: &EconomyState,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    checkpoint: &OrchestrationCheckpointRecord,
) -> Result<(), PersistenceError> {
    let digest = state
        .authoritative_digest()
        .map_err(|error| PersistenceError::InvalidEconomyState(error.to_string()))?;
    let payload = serde_json::to_string(state)?;
    transaction.execute(
        "INSERT INTO economy_journal (
            revision, request_id, operation, request_hash, previous_state_digest,
            state_digest, payload_hash, payload_json, orchestration_sequence,
            orchestration_digest, source_world_revision, source_season_revision
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
        params![
            sqlite_economy_revision(state.revision)?,
            request_id,
            operation,
            request_hash,
            previous_state_digest,
            digest,
            economy_payload_hash(&payload),
            payload,
            sqlite_orchestration_sequence(checkpoint.sequence)?,
            checkpoint.checkpoint_digest,
            sqlite_world_revision(world.revision)?,
            sqlite_season_revision(season.revision)?,
        ],
    )?;
    Ok(())
}

fn load_economy_idempotent_result(
    connection: &Connection,
    request_id: &str,
    operation: &str,
    request_hash: &str,
) -> Result<Option<EconomyPersistenceResult>, PersistenceError> {
    let row = connection
        .query_row(
            "SELECT operation, request_hash, state_digest, payload_hash, payload_json,
                    orchestration_sequence, orchestration_digest,
                    source_world_revision, source_season_revision
             FROM economy_journal WHERE request_id = ?1",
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
                    row.get::<_, i64>(7)?,
                    row.get::<_, i64>(8)?,
                ))
            },
        )
        .optional()?;
    let Some((
        stored_operation,
        stored_request_hash,
        state_digest,
        payload_hash,
        payload,
        orchestration_sequence,
        orchestration_digest,
        source_world_revision,
        source_season_revision,
    )) = row
    else {
        return Ok(None);
    };
    if stored_operation != operation || stored_request_hash != request_hash {
        return Err(PersistenceError::EconomyRequestConflict);
    }
    if orchestration_sequence < 0
        || source_world_revision < 0
        || source_season_revision < 0
        || payload_hash != economy_payload_hash(&payload)
    {
        return Err(PersistenceError::EconomyDigestMismatch);
    }
    let state = decode_economy_payload(&payload, &state_digest)?;
    let checkpoint = load_orchestration_journal_record(connection, orchestration_sequence as u64)?;
    if checkpoint.checkpoint_digest != orchestration_digest
        || checkpoint.world_revision != source_world_revision as u64
        || checkpoint.season_revision != source_season_revision as u64
    {
        return Err(PersistenceError::EconomyDigestMismatch);
    }
    Ok(Some(EconomyPersistenceResult {
        state,
        checkpoint,
        idempotent_replay: true,
    }))
}

fn load_recruiting_row(connection: &Connection) -> Result<Option<RecruitingRow>, PersistenceError> {
    connection
        .query_row(
            "SELECT
                recruiting_schema_version,
                revision,
                authoritative_digest,
                payload_hash,
                payload_json,
                season_id,
                user_program_id,
                source_world_revision,
                source_season_revision
             FROM recruiting_state WHERE singleton = 1",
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
                ))
            },
        )
        .optional()
        .map_err(PersistenceError::from)
}

fn load_recruiting_record(
    connection: &Connection,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
) -> Result<Option<RecruitingState>, PersistenceError> {
    load_recruiting_row(connection)?
        .map(|row| decode_recruiting_record(row, world, season))
        .transpose()
}

fn decode_recruiting_record(
    row: RecruitingRow,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
) -> Result<RecruitingState, PersistenceError> {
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
    ) = row;
    if schema_version != i64::from(RECRUITING_SCHEMA_VERSION)
        || revision < 0
        || source_world_revision < 0
        || source_season_revision < 0
        || payload_hash != recruiting_payload_hash(&payload)
    {
        return Err(PersistenceError::RecruitingDigestMismatch);
    }
    let state = decode_recruiting_payload(&payload, &digest)?;
    let context = state
        .production_context
        .as_ref()
        .ok_or(PersistenceError::RecruitingDigestMismatch)?;
    if state.revision != revision as u64
        || context.season_id.as_str() != season_id
        || context.user_program_id.as_str() != user_program_id
        || source_world_revision as u64 != world.revision
        || source_season_revision as u64 != season.revision
    {
        return Err(PersistenceError::RecruitingDigestMismatch);
    }
    validate_recruiting_source_links(&state, world, season)?;
    Ok(state)
}

fn decode_recruiting_payload(
    payload: &str,
    digest: &str,
) -> Result<RecruitingState, PersistenceError> {
    let cache_key = (
        hash_bytes(digest.as_bytes()),
        hash_bytes(payload.as_bytes()),
    );
    if let Some(cached) = recruiting_decode_cache().get(&cache_key) {
        return Ok((*cached).clone());
    }
    let state: RecruitingState = serde_json::from_str(payload)?;
    state
        .validate()
        .map_err(|error| PersistenceError::InvalidRecruitingState(error.to_string()))?;
    if state
        .authoritative_digest()
        .map_err(|error| PersistenceError::InvalidRecruitingState(error.to_string()))?
        != digest
    {
        return Err(PersistenceError::RecruitingDigestMismatch);
    }
    recruiting_decode_cache().insert(cache_key, Arc::new(state.clone()));
    Ok(state)
}

/// A single calendar command can cross several recruiting weeks. Simulate each
/// one, then journal one aggregate revision per changed domain for this command.
/// Returns whether the funded simulation advanced Economy.
fn resolve_calendar_recruiting(
    state: &mut RecruitingState,
    economy: Option<&mut EconomyState>,
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
    target_day: u16,
) -> Result<bool, PersistenceError> {
    let context = state.production_context.as_ref().ok_or_else(|| {
        PersistenceError::InvalidRecruitingState(
            "persisted recruiting state requires production cycle context".to_owned(),
        )
    })?;
    let target_week = target_day.saturating_sub(context.anchor_day) / 7;
    if target_week < state.week {
        return Err(PersistenceError::InvalidRecruitingState(
            "calendar advancement would move Recruiting backward".to_owned(),
        ));
    }
    if target_week == state.week {
        return Ok(false);
    }
    // A calendar action can cross an entire signing window. Compare the
    // opening standings to the final movement in each race, including recruits
    // who signed and enrolled before the calendar stopped.
    let user = context.user_program_id.to_string();
    let opening_week = state.week;
    let mut recap =
        std::collections::BTreeMap::<String, Box<sim_recruiting::RecruitingWeekChange>>::new();
    let revision = state.revision;
    let mut economy_advanced = false;
    if let Some(economy) = economy {
        let last_enrollment = sim_recruiting::RecruitingPool::ALL
            .into_iter()
            .map(|pool| state.signing_week(pool).saturating_add(1))
            .max()
            .unwrap_or_default();
        let economy_revision = economy.revision;
        for _ in state.week..target_week.min(last_enrollment) {
            crate::execute_production_recruiting_week(
                state,
                economy,
                &save.world,
                &save.basketball,
                season,
            )
            .map_err(|error| PersistenceError::InvalidRecruitingState(error.to_string()))?;
            economy_advanced = true;
            if target_week > opening_week + 1 {
                for (id, recruitment) in &state.prospects {
                    let Some(change) = recruitment
                        .courtships
                        .get(&user)
                        .and_then(|c| c.last_week.as_ref())
                    else {
                        continue;
                    };
                    if let Some(row) = recap.get_mut(id) {
                        row.score = change.score;
                        row.standing = change.standing;
                        row.commitment = change.commitment.clone();
                    } else {
                        recap.insert(id.clone(), change.clone());
                    }
                }
            }
        }
        if economy_advanced {
            economy.revision = economy_revision + 1;
        }
    }
    // Unfunded weeks and weeks after enrollment only move the recruiting clock.
    if state.week < target_week {
        state
            .apply_plan(&RecruitingPlan {
                schema_version: state.schema_version,
                actions: vec![RecruitingAction::AdvanceWeek; usize::from(target_week - state.week)],
            })
            .map_err(|error| PersistenceError::InvalidRecruitingState(error.to_string()))?;
    }
    if target_week > opening_week + 1 || !economy_advanced {
        for (id, recruitment) in &mut state.prospects {
            if let Some(courtship) = recruitment.courtships.get_mut(&user) {
                courtship.last_week = recap.remove(id).map(|mut row| {
                    row.week = target_week;
                    row
                });
            }
        }
        if economy_advanced {
            state.audit.push(sim_recruiting::RecruitingAuditEvent {
                week: target_week,
                program_id: Some(user),
                prospect_id: None,
                event: "calendar-recruiting-recap".to_owned(),
                explanations: vec![sim_recruiting::NamedContribution {
                    factor: "opening-week".to_owned(),
                    contribution: i32::from(opening_week),
                    explanation: format!("Recruiting changes since week {opening_week}."),
                }],
            });
        }
    }
    state.revision = revision + 1;
    Ok(economy_advanced)
}

/// Both an offseason recruiting week and a normal calendar advance move the
/// management domains under the same checkpoint and SQLite transaction.
struct ManagementClockAdvance {
    programs: Option<programs_persistence::PreparedProgramsClockAdvance>,
    careers: Option<careers_persistence::PreparedCareersClockAdvance>,
}

impl ManagementClockAdvance {
    fn prepare(
        transaction: &Transaction<'_>,
        save: &AuthoritativeSaveSnapshot,
        season: &SeasonSnapshot,
        plan: &SeasonAdvancePlan,
        request_id: &str,
        recruiting: Option<&RecruitingState>,
        economy: Option<&EconomyState>,
    ) -> Result<Self, PersistenceError> {
        let careers = careers_persistence::prepare_careers_clock_advance(
            transaction,
            season,
            &plan.world,
            &plan.season,
            request_id,
        )?;
        let recruiting_ref = recruiting
            .map(|state| {
                state
                    .authoritative_digest()
                    .map(|digest| (state.revision, digest))
                    .map_err(|error| PersistenceError::InvalidRecruitingState(error.to_string()))
            })
            .transpose()?;
        let mut programs = programs_persistence::prepare_programs_clock_advance(
            transaction,
            save,
            season,
            &plan.world,
            &plan.season,
            request_id,
            recruiting_ref
                .as_ref()
                .map(|(revision, digest)| (*revision, digest.as_str())),
        )?;
        if let Some(programs) = programs.as_mut() {
            if let Some(economy) = economy {
                programs.next.orchestration_refs.economy =
                    Some(programs_persistence::ProgramsDomainRef {
                        revision: economy.revision,
                        digest: economy.authoritative_digest().map_err(|error| {
                            PersistenceError::InvalidEconomyState(error.to_string())
                        })?,
                    });
            }
            if let Some(careers) = careers.as_ref() {
                programs.next.orchestration_refs.careers =
                    Some(programs_persistence::ProgramsDomainRef {
                        revision: careers.next.revision,
                        digest: careers.next.authoritative_digest.clone(),
                    });
            }
        }
        Ok(Self { programs, careers })
    }

    #[allow(clippy::too_many_arguments)]
    fn persist(
        self,
        transaction: &Transaction<'_>,
        world: &WorldSnapshot,
        season: &SeasonSnapshot,
        plan: &SeasonAdvancePlan,
        request_id: &str,
        previous: &OrchestrationCheckpointRecord,
        checkpoint: &OrchestrationCheckpointRecord,
    ) -> Result<(), PersistenceError> {
        development_persistence::rebind_development_source(
            transaction,
            world,
            season,
            &plan.world,
            &plan.season,
        )?;
        if let Some(careers) = self.careers {
            careers_persistence::validate_careers_clock_checkpoint(
                transaction,
                &careers,
                checkpoint,
                previous,
                &plan.world,
                &plan.season,
            )?;
            careers_persistence::persist_careers_clock_advance(
                transaction,
                careers,
                request_id,
                checkpoint,
            )?;
        }
        if let Some(programs) = self.programs {
            programs_persistence::persist_programs_clock_advance(
                transaction,
                programs,
                request_id,
                checkpoint,
            )?;
        }
        Ok(())
    }
}

fn validate_recruiting_source(
    state: &RecruitingState,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
) -> Result<(), PersistenceError> {
    state
        .validate()
        .map_err(|error| PersistenceError::InvalidRecruitingState(error.to_string()))?;
    validate_recruiting_source_links(state, world, season)
}

fn validate_recruiting_source_links(
    state: &RecruitingState,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
) -> Result<(), PersistenceError> {
    let context = state.production_context.as_ref().ok_or_else(|| {
        PersistenceError::InvalidRecruitingState(
            "persisted recruiting state requires production cycle context".to_owned(),
        )
    })?;
    let observed_day = context
        .anchor_day
        .saturating_add(state.week.saturating_mul(7));
    if context.season_id != season.season_id
        || context.season_year != season.season_year
        || observed_day > season.current_day
        || season.current_day >= observed_day.saturating_add(7)
        || !world
            .universe
            .programs
            .iter()
            .any(|program| program.id == context.user_program_id)
    {
        return Err(PersistenceError::InvalidRecruitingState(
            "recruiting source identity does not match the loaded world and season".to_owned(),
        ));
    }
    Ok(())
}

fn insert_recruiting_state(
    transaction: &Transaction<'_>,
    state: &RecruitingState,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
) -> Result<(), PersistenceError> {
    let context = state.production_context.as_ref().ok_or_else(|| {
        PersistenceError::InvalidRecruitingState(
            "persisted recruiting state requires production cycle context".to_owned(),
        )
    })?;
    let digest = state
        .authoritative_digest()
        .map_err(|error| PersistenceError::InvalidRecruitingState(error.to_string()))?;
    let payload = serde_json::to_string(state)?;
    transaction.execute(
        "INSERT INTO recruiting_state (
            singleton,
            recruiting_schema_version,
            revision,
            authoritative_digest,
            payload_hash,
            payload_json,
            season_id,
            user_program_id,
            source_world_revision,
            source_season_revision
         ) VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            state.schema_version,
            sqlite_recruiting_revision(state.revision)?,
            digest,
            recruiting_payload_hash(&payload),
            payload,
            context.season_id.as_str(),
            context.user_program_id.as_str(),
            sqlite_world_revision(world.revision)?,
            sqlite_season_revision(season.revision)?,
        ],
    )?;
    Ok(())
}

fn update_recruiting_state(
    transaction: &Transaction<'_>,
    state: &RecruitingState,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    stored_revision: i64,
    stored_digest: &str,
) -> Result<(), PersistenceError> {
    let context = state.production_context.as_ref().ok_or_else(|| {
        PersistenceError::InvalidRecruitingState(
            "persisted recruiting state requires production cycle context".to_owned(),
        )
    })?;
    let digest = state
        .authoritative_digest()
        .map_err(|error| PersistenceError::InvalidRecruitingState(error.to_string()))?;
    let payload = serde_json::to_string(state)?;
    let updated = transaction.execute(
        "UPDATE recruiting_state
         SET recruiting_schema_version = ?1,
             revision = ?2,
             authoritative_digest = ?3,
             payload_hash = ?4,
             payload_json = ?5,
             season_id = ?6,
             user_program_id = ?7,
             source_world_revision = ?8,
             source_season_revision = ?9,
             updated_at = CURRENT_TIMESTAMP
         WHERE singleton = 1
           AND revision = ?10
           AND authoritative_digest = ?11",
        params![
            state.schema_version,
            sqlite_recruiting_revision(state.revision)?,
            digest,
            recruiting_payload_hash(&payload),
            payload,
            context.season_id.as_str(),
            context.user_program_id.as_str(),
            sqlite_world_revision(world.revision)?,
            sqlite_season_revision(season.revision)?,
            stored_revision,
            stored_digest,
        ],
    )?;
    if updated != 1 {
        return Err(PersistenceError::RecruitingRevisionConflict);
    }
    Ok(())
}

fn rebind_recruiting_source(
    transaction: &Transaction<'_>,
    stored_revision: i64,
    stored_digest: &str,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
) -> Result<(), PersistenceError> {
    let updated = transaction.execute(
        "UPDATE recruiting_state
         SET source_world_revision = ?1,
             source_season_revision = ?2,
             updated_at = CURRENT_TIMESTAMP
         WHERE singleton = 1
           AND revision = ?3
           AND authoritative_digest = ?4",
        params![
            sqlite_world_revision(world.revision)?,
            sqlite_season_revision(season.revision)?,
            stored_revision,
            stored_digest,
        ],
    )?;
    if updated != 1 {
        return Err(PersistenceError::RecruitingRevisionConflict);
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn insert_recruiting_journal(
    transaction: &Transaction<'_>,
    request_id: &str,
    operation: &str,
    request_hash: &str,
    previous_state_digest: Option<&str>,
    state: &RecruitingState,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    checkpoint: &OrchestrationCheckpointRecord,
) -> Result<(), PersistenceError> {
    let digest = state
        .authoritative_digest()
        .map_err(|error| PersistenceError::InvalidRecruitingState(error.to_string()))?;
    let payload = serde_json::to_string(state)?;
    transaction.execute(
        "INSERT INTO recruiting_journal (
            revision,
            request_id,
            operation,
            request_hash,
            previous_state_digest,
            state_digest,
            payload_hash,
            payload_json,
            orchestration_sequence,
            orchestration_digest,
            source_world_revision,
            source_season_revision
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
        params![
            sqlite_recruiting_revision(state.revision)?,
            request_id,
            operation,
            request_hash,
            previous_state_digest,
            digest,
            recruiting_payload_hash(&payload),
            payload,
            sqlite_orchestration_sequence(checkpoint.sequence)?,
            checkpoint.checkpoint_digest,
            sqlite_world_revision(world.revision)?,
            sqlite_season_revision(season.revision)?,
        ],
    )?;
    Ok(())
}

fn load_recruiting_idempotent_result(
    connection: &Connection,
    request_id: &str,
    operation: &str,
    request_hash: &str,
) -> Result<Option<RecruitingPersistenceResult>, PersistenceError> {
    let row = connection
        .query_row(
            "SELECT
                operation,
                request_hash,
                state_digest,
                payload_hash,
                payload_json,
                orchestration_sequence,
                orchestration_digest,
                source_world_revision,
                source_season_revision
             FROM recruiting_journal WHERE request_id = ?1",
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
                    row.get::<_, i64>(7)?,
                    row.get::<_, i64>(8)?,
                ))
            },
        )
        .optional()?;
    let Some((
        stored_operation,
        stored_request_hash,
        state_digest,
        payload_hash,
        payload,
        orchestration_sequence,
        orchestration_digest,
        source_world_revision,
        source_season_revision,
    )) = row
    else {
        return Ok(None);
    };
    if stored_operation != operation || stored_request_hash != request_hash {
        return Err(PersistenceError::RecruitingRequestConflict);
    }
    if orchestration_sequence < 0
        || source_world_revision < 0
        || source_season_revision < 0
        || payload_hash != recruiting_payload_hash(&payload)
    {
        return Err(PersistenceError::RecruitingDigestMismatch);
    }
    let state = decode_recruiting_payload(&payload, &state_digest)?;
    let checkpoint = load_orchestration_journal_record(connection, orchestration_sequence as u64)?;
    if checkpoint.checkpoint_digest != orchestration_digest
        || checkpoint.world_revision != source_world_revision as u64
        || checkpoint.season_revision != source_season_revision as u64
    {
        return Err(PersistenceError::RecruitingDigestMismatch);
    }
    Ok(Some(RecruitingPersistenceResult {
        state,
        checkpoint,
        idempotent_replay: true,
    }))
}

fn load_orchestration_journal_record(
    connection: &Connection,
    sequence: u64,
) -> Result<OrchestrationCheckpointRecord, PersistenceError> {
    let sequence = sqlite_orchestration_sequence(sequence)?;
    let row = connection
        .query_row(
            "SELECT
                request_id,
                world_revision,
                season_revision,
                previous_checkpoint_digest,
                checkpoint_digest,
                payload_hash,
                payload_json
             FROM orchestration_journal WHERE sequence = ?1",
            [sequence],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, Option<String>>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, String>(5)?,
                    row.get::<_, String>(6)?,
                ))
            },
        )
        .optional()?
        .ok_or(PersistenceError::OrchestrationDigestMismatch)?;
    let (
        request_id,
        world_revision,
        season_revision,
        previous_checkpoint_digest,
        checkpoint_digest,
        payload_hash,
        payload_json,
    ) = row;
    if world_revision < 0
        || season_revision < 0
        || payload_hash != orchestration_payload_hash(&payload_json)
    {
        return Err(PersistenceError::OrchestrationDigestMismatch);
    }
    let value: serde_json::Value = serde_json::from_str(&payload_json)?;
    let record = OrchestrationCheckpointRecord {
        boundary_schema_version: value
            .get("schemaVersion")
            .and_then(serde_json::Value::as_u64)
            .and_then(|value| u16::try_from(value).ok())
            .ok_or(PersistenceError::OrchestrationDigestMismatch)?,
        engine_version: value
            .get("engineVersion")
            .and_then(serde_json::Value::as_str)
            .ok_or(PersistenceError::OrchestrationDigestMismatch)?
            .to_owned(),
        sequence: sequence as u64,
        request_id,
        world_revision: world_revision as u64,
        season_revision: season_revision as u64,
        world_digest: value
            .get("sourceWorldDigest")
            .and_then(serde_json::Value::as_str)
            .ok_or(PersistenceError::OrchestrationDigestMismatch)?
            .to_owned(),
        season_digest: value
            .get("sourceSeasonDigest")
            .and_then(serde_json::Value::as_str)
            .ok_or(PersistenceError::OrchestrationDigestMismatch)?
            .to_owned(),
        previous_checkpoint_digest,
        checkpoint_digest,
        payload_json,
    };
    validate_orchestration_payload_projection(&record)?;
    Ok(record)
}

fn validate_next_recruiting_checkpoint(
    checkpoint: &OrchestrationCheckpointRecord,
    previous: &OrchestrationCheckpointRecord,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
) -> Result<(), PersistenceError> {
    validate_orchestration_record(checkpoint, world, season)?;
    if checkpoint.sequence != previous.sequence.saturating_add(1)
        || checkpoint.previous_checkpoint_digest.as_deref()
            != Some(previous.checkpoint_digest.as_str())
    {
        return Err(PersistenceError::InvalidOrchestrationBoundary(
            "orchestration checkpoint sequence or predecessor is invalid".to_owned(),
        ));
    }
    Ok(())
}

fn replace_orchestration_checkpoint(
    transaction: &Transaction<'_>,
    previous: &OrchestrationCheckpointRecord,
    checkpoint: &OrchestrationCheckpointRecord,
) -> Result<(), PersistenceError> {
    replace_orchestration_checkpoint_with_journal_payload(
        transaction,
        previous,
        checkpoint,
        &checkpoint.payload_json,
    )
}

fn replace_orchestration_checkpoint_with_journal_payload(
    transaction: &Transaction<'_>,
    previous: &OrchestrationCheckpointRecord,
    checkpoint: &OrchestrationCheckpointRecord,
    journal_payload_json: &str,
) -> Result<(), PersistenceError> {
    let journal_projection = OrchestrationCheckpointRecord {
        payload_json: journal_payload_json.to_owned(),
        ..checkpoint.clone()
    };
    validate_orchestration_payload_projection(&journal_projection)?;
    let updated = transaction.execute(
        "UPDATE orchestration_state
         SET boundary_schema_version = ?1,
             engine_version = ?2,
             sequence = ?3,
             request_id = ?4,
             world_revision = ?5,
             season_revision = ?6,
             world_digest = ?7,
             season_digest = ?8,
             previous_checkpoint_digest = ?9,
             checkpoint_digest = ?10,
             payload_hash = ?11,
             payload_json = ?12,
             updated_at = CURRENT_TIMESTAMP
         WHERE singleton = 1
           AND sequence = ?13
           AND checkpoint_digest = ?14",
        params![
            checkpoint.boundary_schema_version,
            checkpoint.engine_version,
            sqlite_orchestration_sequence(checkpoint.sequence)?,
            checkpoint.request_id,
            sqlite_world_revision(checkpoint.world_revision)?,
            sqlite_season_revision(checkpoint.season_revision)?,
            checkpoint.world_digest,
            checkpoint.season_digest,
            checkpoint.previous_checkpoint_digest,
            checkpoint.checkpoint_digest,
            orchestration_payload_hash(&checkpoint.payload_json),
            checkpoint.payload_json,
            sqlite_orchestration_sequence(previous.sequence)?,
            previous.checkpoint_digest,
        ],
    )?;
    if updated != 1 {
        return Err(PersistenceError::OrchestrationRevisionConflict);
    }
    insert_orchestration_journal(transaction, &journal_projection)
}

fn update_world_and_season_records(
    transaction: &Transaction<'_>,
    plan: &SeasonAdvancePlan,
    stored_world_revision: i64,
    stored_world_digest: &str,
    stored_season_revision: i64,
    stored_season_digest: &str,
) -> Result<(), PersistenceError> {
    let world_digest = authoritative_world_digest(&plan.world)?;
    let world_payload = serde_json::to_string(&plan.world)?;
    let world_updated = transaction.execute(
        "UPDATE world_state
         SET world_schema_version = ?1,
             revision = ?2,
             authoritative_digest = ?3,
             payload_json = ?4,
             updated_at = CURRENT_TIMESTAMP
         WHERE singleton = 1
           AND revision = ?5
           AND authoritative_digest = ?6",
        params![
            WORLD_SCHEMA_VERSION,
            sqlite_world_revision(plan.world.revision)?,
            world_digest,
            world_payload,
            stored_world_revision,
            stored_world_digest,
        ],
    )?;
    if world_updated != 1 {
        return Err(PersistenceError::WorldRevisionConflict);
    }
    let season_payload = serde_json::to_string(&plan.season)?;
    let season_updated = transaction.execute(
        "UPDATE season_state
         SET season_schema_version = ?1,
             revision = ?2,
             authoritative_digest = ?3,
             payload_json = ?4,
             updated_at = CURRENT_TIMESTAMP
         WHERE singleton = 1
           AND revision = ?5
           AND authoritative_digest = ?6",
        params![
            SEASON_SCHEMA_VERSION,
            sqlite_season_revision(plan.season.revision)?,
            plan.authoritative_digest,
            season_payload,
            stored_season_revision,
            stored_season_digest,
        ],
    )?;
    if season_updated != 1 {
        return Err(PersistenceError::SeasonRevisionConflict);
    }
    Ok(())
}

fn validate_recruiting_request(
    request_id: &str,
    operation: &str,
    request_hash: &str,
) -> Result<(), PersistenceError> {
    let token_valid = |value: &str, maximum: usize| {
        !value.is_empty()
            && value.len() <= maximum
            && value.bytes().all(|byte| {
                byte.is_ascii_lowercase()
                    || byte.is_ascii_digit()
                    || matches!(byte, b'.' | b'_' | b':' | b'-')
            })
    };
    if !token_valid(request_id, 128) || !token_valid(operation, 64) || !valid_digest(request_hash) {
        return Err(PersistenceError::InvalidRecruitingState(
            "recruiting request metadata is malformed".to_owned(),
        ));
    }
    Ok(())
}

fn validate_economy_request(
    request_id: &str,
    operation: &str,
    request_hash: &str,
) -> Result<(), PersistenceError> {
    validate_recruiting_request(request_id, operation, request_hash).map_err(|error| match error {
        PersistenceError::InvalidRecruitingState(message) => {
            PersistenceError::InvalidEconomyState(message.replace("recruiting", "economy"))
        }
        other => other,
    })
}

fn recruiting_payload_hash(payload: &str) -> String {
    blake3::hash(payload.as_bytes()).to_hex().to_string()
}

fn calendar_request_hash(domain: &[u8], payload: &[u8]) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(domain);
    hasher.update(payload);
    hasher.finalize().to_hex().to_string()
}

fn economy_payload_hash(payload: &str) -> String {
    blake3::hash(payload.as_bytes()).to_hex().to_string()
}

fn postseason_payload_hash(payload: &str) -> String {
    blake3::hash(payload.as_bytes()).to_hex().to_string()
}

fn game_plan_digest(
    season_id: &str,
    program_id: &str,
    revision: u64,
    strategy_json: &str,
) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/game-plan/v1\0");
    hasher.update(season_id.as_bytes());
    hasher.update(&[0]);
    hasher.update(program_id.as_bytes());
    hasher.update(&[0]);
    hasher.update(&revision.to_le_bytes());
    hasher.update(strategy_json.as_bytes());
    hasher.finalize().to_hex().to_string()
}

fn game_plan_request_hash(
    season_id: &str,
    program_id: &str,
    expected_revision: u64,
    strategy_json: &str,
) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/game-plan-request/v1\0");
    hasher.update(season_id.as_bytes());
    hasher.update(&[0]);
    hasher.update(program_id.as_bytes());
    hasher.update(&[0]);
    hasher.update(&expected_revision.to_le_bytes());
    hasher.update(strategy_json.as_bytes());
    hasher.finalize().to_hex().to_string()
}

fn game_plan_override_digest(
    season_id: &str,
    program_id: &str,
    game_id: &str,
    revision: u64,
    strategy_json: &str,
) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/game-plan-override/v1\0");
    hasher.update(season_id.as_bytes());
    hasher.update(&[0]);
    hasher.update(program_id.as_bytes());
    hasher.update(&[0]);
    hasher.update(game_id.as_bytes());
    hasher.update(&[0]);
    hasher.update(&revision.to_le_bytes());
    hasher.update(strategy_json.as_bytes());
    hasher.finalize().to_hex().to_string()
}

fn game_plan_override_request_hash(
    season_id: &str,
    program_id: &str,
    game_id: &str,
    expected_revision: u64,
    strategy_json: &str,
) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/game-plan-override-request/v1\0");
    hasher.update(season_id.as_bytes());
    hasher.update(&[0]);
    hasher.update(program_id.as_bytes());
    hasher.update(&[0]);
    hasher.update(game_id.as_bytes());
    hasher.update(&[0]);
    hasher.update(&expected_revision.to_le_bytes());
    hasher.update(strategy_json.as_bytes());
    hasher.finalize().to_hex().to_string()
}

fn game_plan_override_clear_digest(
    season_id: &str,
    program_id: &str,
    game_id: &str,
    revision: u64,
) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/game-plan-override-clear/v1\0");
    hasher.update(season_id.as_bytes());
    hasher.update(&[0]);
    hasher.update(program_id.as_bytes());
    hasher.update(&[0]);
    hasher.update(game_id.as_bytes());
    hasher.update(&[0]);
    hasher.update(&revision.to_le_bytes());
    hasher.finalize().to_hex().to_string()
}

fn game_plan_override_clear_request_hash(
    season_id: &str,
    program_id: &str,
    game_id: &str,
    expected_revision: u64,
) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/game-plan-override-clear-request/v1\0");
    hasher.update(season_id.as_bytes());
    hasher.update(&[0]);
    hasher.update(program_id.as_bytes());
    hasher.update(&[0]);
    hasher.update(game_id.as_bytes());
    hasher.update(&[0]);
    hasher.update(&expected_revision.to_le_bytes());
    hasher.finalize().to_hex().to_string()
}

fn sqlite_world_revision(revision: u64) -> Result<i64, PersistenceError> {
    i64::try_from(revision).map_err(|_| PersistenceError::WorldRevisionOverflow)
}

fn sqlite_recruiting_revision(revision: u64) -> Result<i64, PersistenceError> {
    i64::try_from(revision).map_err(|_| {
        PersistenceError::InvalidRecruitingState(
            "recruiting revision exceeds the SQLite integer range".to_owned(),
        )
    })
}

fn sqlite_economy_revision(revision: u64) -> Result<i64, PersistenceError> {
    i64::try_from(revision).map_err(|_| {
        PersistenceError::InvalidEconomyState(
            "economy revision exceeds the SQLite integer range".to_owned(),
        )
    })
}

fn sqlite_pack_revision(revision: u64) -> Result<i64, PersistenceError> {
    i64::try_from(revision)
        .map_err(|_| PersistenceError::InvalidPackState(PackStateError::RevisionOverflow))
}

fn sqlite_basketball_revision(revision: u64) -> Result<i64, PersistenceError> {
    i64::try_from(revision).map_err(|_| PersistenceError::BasketballRevisionOverflow)
}

fn sqlite_season_revision(revision: u64) -> Result<i64, PersistenceError> {
    i64::try_from(revision).map_err(|_| PersistenceError::SeasonRevisionOverflow)
}

fn sqlite_orchestration_sequence(sequence: u64) -> Result<i64, PersistenceError> {
    i64::try_from(sequence).map_err(|_| {
        PersistenceError::InvalidOrchestrationBoundary(
            "orchestration sequence exceeds the SQLite integer range".to_owned(),
        )
    })
}

fn orchestration_payload_hash(payload: &str) -> String {
    blake3::hash(payload.as_bytes()).to_hex().to_string()
}

fn valid_digest(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn validate_live_session_checkpoint_record(
    record: &LiveSessionCheckpointRecord,
) -> Result<(), PersistenceError> {
    let valid_id = |value: &str, max: usize| {
        !value.is_empty()
            && value.len() <= max
            && value.bytes().all(|byte| {
                byte.is_ascii_lowercase()
                    || byte.is_ascii_digit()
                    || matches!(byte, b'.' | b'_' | b':' | b'-')
            })
    };
    if record.checkpoint_schema_version != LIVE_SESSION_CHECKPOINT_SCHEMA_VERSION
        || record.session_version.is_empty()
        || record.session_version.len() > 96
        || !valid_id(&record.session_id, 128)
        || !valid_id(&record.game_id, 128)
        || !valid_id(&record.program_id, 64)
        || !matches!(record.mode.as_str(), "watch" | "liveCoach")
        || !valid_digest(&record.snapshot_digest)
        || !matches!(
            record.authority_kind.as_str(),
            "regularSeason" | "postseason"
        )
        || record.payload_json.is_empty()
        || record.payload_json.len() > 16 * 1024 * 1024
        || !valid_digest(&record.payload_digest)
        || record
            .authority_digest
            .as_deref()
            .is_some_and(|digest| !valid_digest(digest))
        || (record.authority_kind == "regularSeason" && record.authority_digest.is_some())
        || (record.authority_kind == "postseason" && record.authority_digest.is_none())
    {
        return Err(PersistenceError::InvalidLiveSessionCheckpoint(
            "checkpoint metadata is malformed".to_owned(),
        ));
    }
    if record.computed_payload_digest()? != record.payload_digest {
        return Err(PersistenceError::LiveSessionCheckpointDigestMismatch);
    }
    Ok(())
}

fn validate_orchestration_record(
    record: &OrchestrationCheckpointRecord,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
) -> Result<(), PersistenceError> {
    let world_digest = authoritative_world_digest(world)?;
    let season_digest = season_snapshot_digest(season, world)?;
    validate_orchestration_record_with_digests(
        record,
        world.revision,
        &world_digest,
        season.revision,
        &season_digest,
    )
}

fn validate_orchestration_record_with_digests(
    record: &OrchestrationCheckpointRecord,
    world_revision: u64,
    world_digest: &str,
    season_revision: u64,
    season_digest: &str,
) -> Result<(), PersistenceError> {
    if record.boundary_schema_version == 0
        || record.engine_version.is_empty()
        || record.engine_version.len() > 64
        || record.request_id.is_empty()
        || record.request_id.len() > 128
        || !record.request_id.bytes().all(|byte| {
            byte.is_ascii_lowercase()
                || byte.is_ascii_digit()
                || matches!(byte, b'.' | b'_' | b':' | b'-')
        })
        || record.payload_json.is_empty()
        || record.payload_json.len() > 4 * 1024 * 1024
        || !valid_digest(&record.world_digest)
        || !valid_digest(&record.season_digest)
        || !valid_digest(&record.checkpoint_digest)
        || record
            .previous_checkpoint_digest
            .as_deref()
            .is_some_and(|digest| !valid_digest(digest))
    {
        return Err(PersistenceError::InvalidOrchestrationBoundary(
            "orchestration checkpoint metadata is malformed".to_owned(),
        ));
    }
    if record.world_revision != world_revision
        || record.season_revision != season_revision
        || record.world_digest != world_digest
        || record.season_digest != season_digest
    {
        return Err(PersistenceError::InvalidOrchestrationBoundary(
            "orchestration checkpoint source does not match world and season state".to_owned(),
        ));
    }
    Ok(())
}

fn load_orchestration_record(
    connection: &Connection,
) -> Result<Option<OrchestrationCheckpointRecord>, PersistenceError> {
    let row = connection
        .query_row(
            "SELECT
                boundary_schema_version,
                engine_version,
                sequence,
                request_id,
                world_revision,
                season_revision,
                world_digest,
                season_digest,
                previous_checkpoint_digest,
                checkpoint_digest,
                payload_hash,
                payload_json
             FROM orchestration_state WHERE singleton = 1",
            [],
            |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, i64>(4)?,
                    row.get::<_, i64>(5)?,
                    row.get::<_, String>(6)?,
                    row.get::<_, String>(7)?,
                    row.get::<_, Option<String>>(8)?,
                    row.get::<_, String>(9)?,
                    row.get::<_, String>(10)?,
                    row.get::<_, String>(11)?,
                ))
            },
        )
        .optional()?;
    let Some((
        boundary_schema_version,
        engine_version,
        sequence,
        request_id,
        world_revision,
        season_revision,
        world_digest,
        season_digest,
        previous_checkpoint_digest,
        checkpoint_digest,
        payload_hash,
        payload_json,
    )) = row
    else {
        return Ok(None);
    };
    if boundary_schema_version <= 0
        || sequence < 0
        || world_revision < 0
        || season_revision < 0
        || payload_hash != orchestration_payload_hash(&payload_json)
    {
        return Err(PersistenceError::OrchestrationDigestMismatch);
    }
    Ok(Some(OrchestrationCheckpointRecord {
        boundary_schema_version: u16::try_from(boundary_schema_version)
            .map_err(|_| PersistenceError::OrchestrationDigestMismatch)?,
        engine_version,
        sequence: sequence as u64,
        request_id,
        world_revision: world_revision as u64,
        season_revision: season_revision as u64,
        world_digest,
        season_digest,
        previous_checkpoint_digest,
        checkpoint_digest,
        payload_json,
    }))
}

fn insert_orchestration_checkpoint(
    transaction: &Transaction<'_>,
    checkpoint: &OrchestrationCheckpointRecord,
) -> Result<(), PersistenceError> {
    let sequence = sqlite_orchestration_sequence(checkpoint.sequence)?;
    let world_revision = sqlite_world_revision(checkpoint.world_revision)?;
    let season_revision = sqlite_season_revision(checkpoint.season_revision)?;
    let payload_hash = orchestration_payload_hash(&checkpoint.payload_json);
    transaction.execute(
        "INSERT INTO orchestration_state (
            singleton,
            boundary_schema_version,
            engine_version,
            sequence,
            request_id,
            world_revision,
            season_revision,
            world_digest,
            season_digest,
            previous_checkpoint_digest,
            checkpoint_digest,
            payload_hash,
            payload_json
         ) VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
        params![
            checkpoint.boundary_schema_version,
            checkpoint.engine_version,
            sequence,
            checkpoint.request_id,
            world_revision,
            season_revision,
            checkpoint.world_digest,
            checkpoint.season_digest,
            checkpoint.previous_checkpoint_digest,
            checkpoint.checkpoint_digest,
            payload_hash,
            checkpoint.payload_json,
        ],
    )?;
    insert_orchestration_journal(transaction, checkpoint)
}

fn insert_orchestration_journal(
    transaction: &Transaction<'_>,
    checkpoint: &OrchestrationCheckpointRecord,
) -> Result<(), PersistenceError> {
    let sequence = sqlite_orchestration_sequence(checkpoint.sequence)?;
    let world_revision = sqlite_world_revision(checkpoint.world_revision)?;
    let season_revision = sqlite_season_revision(checkpoint.season_revision)?;
    let payload_hash = orchestration_payload_hash(&checkpoint.payload_json);
    transaction.execute(
        "INSERT INTO orchestration_journal (
            sequence,
            request_id,
            world_revision,
            season_revision,
            previous_checkpoint_digest,
            checkpoint_digest,
            payload_hash,
            payload_json
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            sequence,
            checkpoint.request_id,
            world_revision,
            season_revision,
            checkpoint.previous_checkpoint_digest,
            checkpoint.checkpoint_digest,
            payload_hash,
            checkpoint.payload_json,
        ],
    )?;
    Ok(())
}

fn decode_world_record(
    record: (i64, i64, String, String),
) -> Result<WorldSnapshot, PersistenceError> {
    let (schema_version, revision, stored_digest, payload) = record;
    if schema_version != i64::from(WORLD_SCHEMA_VERSION) || revision < 0 {
        return Err(PersistenceError::InvalidMigrationHistory);
    }
    let cache_key = (
        schema_version,
        revision,
        hash_bytes(stored_digest.as_bytes()),
        hash_bytes(payload.as_bytes()),
    );
    if let Some(cached) = world_decode_cache().get(&cache_key) {
        return Ok((*cached).clone());
    }
    let snapshot: WorldSnapshot = serde_json::from_str(&payload)?;
    if snapshot.schema_version != WORLD_SCHEMA_VERSION || snapshot.revision != revision as u64 {
        return Err(PersistenceError::InvalidMigrationHistory);
    }
    validate_authoritative_world(&snapshot)?;
    if authoritative_world_digest(&snapshot)? != stored_digest {
        return Err(PersistenceError::WorldDigestMismatch);
    }
    world_decode_cache().insert(cache_key, Arc::new(snapshot.clone()));
    Ok(snapshot)
}

fn decode_basketball_record(
    record: (i64, i64, String, String),
    world: &WorldSnapshot,
) -> Result<BasketballSnapshot, PersistenceError> {
    let world_digest = authoritative_world_digest(world)?;
    decode_basketball_record_with_world_digest(record, world, &world_digest)
}

fn decode_basketball_record_with_world_digest(
    record: (i64, i64, String, String),
    world: &WorldSnapshot,
    world_digest: &str,
) -> Result<BasketballSnapshot, PersistenceError> {
    let (schema_version, revision, stored_digest, payload) = record;
    if schema_version != i64::from(BASKETBALL_SCHEMA_VERSION) || revision < 0 {
        return Err(PersistenceError::InvalidMigrationHistory);
    }
    let cache_key = (
        schema_version,
        revision,
        hash_bytes(stored_digest.as_bytes()),
        hash_bytes(payload.as_bytes()),
        hash_bytes(world_digest.as_bytes()),
    );
    if let Some(cached) = basketball_decode_cache().get(&cache_key) {
        return Ok((*cached).clone());
    }
    let basketball: BasketballSnapshot = serde_json::from_str(&payload)?;
    if basketball.schema_version != BASKETBALL_SCHEMA_VERSION
        || basketball.revision != revision as u64
    {
        return Err(PersistenceError::InvalidMigrationHistory);
    }
    if basketball_snapshot_digest(&basketball, world)? != stored_digest {
        return Err(PersistenceError::BasketballDigestMismatch);
    }
    basketball_decode_cache().insert(cache_key, Arc::new(basketball.clone()));
    Ok(basketball)
}

fn decode_season_record(
    record: (i64, i64, String, String),
    world: &WorldSnapshot,
) -> Result<SeasonSnapshot, PersistenceError> {
    let world_digest = authoritative_world_digest(world)?;
    decode_season_record_with_world_digest(record, world, &world_digest)
}

fn decode_season_record_with_world_digest(
    record: (i64, i64, String, String),
    world: &WorldSnapshot,
    world_digest: &str,
) -> Result<SeasonSnapshot, PersistenceError> {
    let (schema_version, revision, stored_digest, payload) = record;
    if schema_version != i64::from(SEASON_SCHEMA_VERSION) || revision < 0 {
        return Err(PersistenceError::InvalidMigrationHistory);
    }
    let cache_key = (
        schema_version,
        revision,
        hash_bytes(stored_digest.as_bytes()),
        hash_bytes(payload.as_bytes()),
        hash_bytes(world_digest.as_bytes()),
    );
    if let Some(cached) = season_decode_cache().get(&cache_key) {
        return Ok((*cached).clone());
    }
    let season: SeasonSnapshot = serde_json::from_str(&payload)?;
    if season.schema_version != SEASON_SCHEMA_VERSION || season.revision != revision as u64 {
        return Err(PersistenceError::InvalidMigrationHistory);
    }
    if season_snapshot_digest(&season, world)? != stored_digest {
        return Err(PersistenceError::SeasonDigestMismatch);
    }
    season_decode_cache().insert(cache_key, Arc::new(season.clone()));
    Ok(season)
}

#[cfg(test)]
mod tests {
    use std::fs;

    use rusqlite::{Connection, params};
    use sim_core::authoritative_digest;
    use sim_economy::initialize_production_economy;
    use sim_models::{
        GameStatus, SeasonPhase, SimulateGameResult, TeamBoxScore, UNIVERSE_GENERATOR_VERSION,
    };
    use sim_recruiting::initialize_production_recruiting;
    use sim_storage::StorageCoordinator;
    use tempfile::tempdir;

    use crate::{
        LegacyGeneratedProvenance, PackProvenance, SAVE_SCHEMA_SUPPORT, SaveBackupVerifier,
        ScheduledGameResult, SeasonAdvanceCheckpoint, SeasonStateError, authoritative_save_digest,
        authoritative_world_digest, create_generated_world, generate_basketball_snapshot,
        generate_season_snapshot, season_snapshot_digest,
    };

    use super::{
        LIVE_SESSION_CHECKPOINT_SCHEMA_VERSION, LiveSessionCheckpointRecord, MIGRATION_1,
        MIGRATION_2, OrchestrationCheckpointRecord, PersistenceError, SAVE_SCHEMA_VERSION,
        SaveStore, archive_completed_season_games, validate_economy_rollover_checkpoint,
    };

    fn live_session_checkpoint(snapshot_digest: char) -> LiveSessionCheckpointRecord {
        let mut record = LiveSessionCheckpointRecord {
            checkpoint_schema_version: LIVE_SESSION_CHECKPOINT_SCHEMA_VERSION,
            session_version: "live-session-v1".to_owned(),
            session_id: "lgs_test_session".to_owned(),
            game_id: "gam_test_game".to_owned(),
            program_id: "prg_test".to_owned(),
            mode: "watch".to_owned(),
            snapshot_digest: snapshot_digest.to_string().repeat(64),
            authority_kind: "regularSeason".to_owned(),
            authority_revision: 7,
            authority_digest: None,
            payload_digest: String::new(),
            payload_json: serde_json::json!({
                "payloadVersion": 1,
                "witness": snapshot_digest.to_string()
            })
            .to_string(),
        };
        record.payload_digest = record.computed_payload_digest().expect("payload digest");
        record
    }

    fn test_orchestration_checkpoint(
        request_id: &str,
        world: &sim_models::WorldSnapshot,
        season: &sim_models::SeasonSnapshot,
        sequence: u64,
        previous_checkpoint_digest: Option<String>,
        economy: Option<&sim_economy::EconomyState>,
    ) -> OrchestrationCheckpointRecord {
        let checkpoint_digest = format!("{:064x}", sequence.saturating_add(1));
        let economy_reference = economy.map(|state| {
            serde_json::json!({
                "domain": "economy",
                "schemaVersion": state.schema_version,
                "stateVersion": state.simulation_version,
                "revision": state.revision,
                "authoritativeDigest": state.authoritative_digest().expect("Economy digest"),
            })
        });
        let economy_blocker = economy
            .is_none()
            .then_some("Economy persistence and mutation are not initialized for this save");
        let payload_json = serde_json::json!({
            "schemaVersion": 1,
            "engineVersion": "test-boundary-v1",
            "sequence": sequence,
            "previousCheckpointDigest": previous_checkpoint_digest,
            "sourceWorldRevision": world.revision,
            "sourceSeasonRevision": season.revision,
            "sourceWorldDigest": authoritative_world_digest(world).expect("world digest"),
            "sourceSeasonDigest": season_snapshot_digest(season, world).expect("season digest"),
            "clock": {
                "seasonId": season.season_id.as_str(),
                "seasonYear": season.season_year,
            },
            "domainBoundaries": [{
                "domain": "economy",
                "stateReference": economy_reference,
                "blocker": economy_blocker,
            }],
            "authoritativeDigest": checkpoint_digest,
        })
        .to_string();
        OrchestrationCheckpointRecord {
            boundary_schema_version: 1,
            engine_version: "test-boundary-v1".to_owned(),
            sequence,
            request_id: request_id.to_owned(),
            world_revision: world.revision,
            season_revision: season.revision,
            world_digest: authoritative_world_digest(world).expect("world digest"),
            season_digest: season_snapshot_digest(season, world).expect("season digest"),
            previous_checkpoint_digest,
            checkpoint_digest,
            payload_json,
        }
    }

    fn result() -> SimulateGameResult {
        let mut result = SimulateGameResult {
            contract_version: 1,
            request_id: "persist-test".to_owned(),
            simulation_version: "0.1.0".to_owned(),
            game_id: "game-001".to_owned(),
            home: TeamBoxScore {
                team_id: "home".to_owned(),
                points: 80,
                possessions: 70,
                field_goals_made: 30,
                field_goals_attempted: 60,
                three_pointers_made: 8,
                turnovers: 9,
            },
            away: TeamBoxScore {
                team_id: "away".to_owned(),
                points: 76,
                possessions: 70,
                field_goals_made: 28,
                field_goals_attempted: 61,
                three_pointers_made: 7,
                turnovers: 10,
            },
            overtime_periods: 0,
            checksum: String::new(),
        };
        result.checksum = authoritative_digest(&result).expect("digest");
        result
    }

    #[test]
    fn live_session_checkpoint_uses_compare_and_swap_and_detects_corruption() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("live-session-checkpoint.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open save");
        let first = live_session_checkpoint('a');
        store
            .replace_live_session_checkpoint(None, &first)
            .expect("create checkpoint");
        assert_eq!(
            store
                .load_live_session_checkpoint()
                .expect("load checkpoint"),
            Some(first.clone())
        );
        assert!(matches!(
            store.replace_live_session_checkpoint(None, &first),
            Err(PersistenceError::LiveSessionCheckpointConflict)
        ));

        let mut second = first.clone();
        second.snapshot_digest = "b".repeat(64);
        second.payload_json = serde_json::json!({
            "payloadVersion": 1,
            "witness": "b"
        })
        .to_string();
        second.payload_digest = second.computed_payload_digest().expect("payload digest");
        assert!(matches!(
            store.replace_live_session_checkpoint(
                Some((&first.session_id, &"f".repeat(64), &first.payload_digest)),
                &second
            ),
            Err(PersistenceError::LiveSessionCheckpointConflict)
        ));
        store
            .replace_live_session_checkpoint(
                Some((
                    &first.session_id,
                    &first.snapshot_digest,
                    &first.payload_digest,
                )),
                &second,
            )
            .expect("replace checkpoint");
        assert_eq!(
            store
                .load_live_session_checkpoint()
                .expect("load replacement"),
            Some(second.clone())
        );
        drop(store);

        let connection = Connection::open(&database_path).expect("raw connection");
        connection
            .execute(
                "UPDATE live_game_session_checkpoint
                 SET payload_json = payload_json || ' '
                 WHERE singleton = 1",
                [],
            )
            .expect("corrupt payload");
        drop(connection);
        assert!(matches!(
            SaveStore::open(&database_path)
                .expect("reopen save")
                .load_live_session_checkpoint(),
            Err(PersistenceError::LiveSessionCheckpointDigestMismatch)
        ));
    }

    #[test]
    fn migrates_v20_save_and_v21_backup_digest_covers_live_checkpoint() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("version-twenty-live-session.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open save");
        store
            .create_generated_world(6_401, 2026)
            .expect("create world");
        drop(store);

        let connection = Connection::open(&database_path).expect("downgrade connection");
        connection
            .execute_batch(
                "DROP TABLE live_game_session_checkpoint;
                 DELETE FROM schema_migrations WHERE version = 21;
                 UPDATE save_metadata SET schema_version = 20 WHERE singleton = 1;
                 PRAGMA user_version = 20;",
            )
            .expect("downgrade to v20");
        drop(connection);

        let mut migrated = SaveStore::open(&database_path).expect("migrate v20 save");
        assert_eq!(
            SaveStore::inspect_schema_version(&database_path).expect("schema version"),
            21
        );
        assert!(
            migrated
                .load_live_session_checkpoint()
                .expect("empty checkpoint")
                .is_none()
        );
        let without_checkpoint =
            SaveStore::backup_authoritative_digest(&migrated.connection, SAVE_SCHEMA_VERSION)
                .expect("v21 backup digest without checkpoint");
        let checkpoint = live_session_checkpoint('c');
        migrated
            .replace_live_session_checkpoint(None, &checkpoint)
            .expect("create checkpoint");
        let with_checkpoint =
            SaveStore::backup_authoritative_digest(&migrated.connection, SAVE_SCHEMA_VERSION)
                .expect("v21 backup digest with checkpoint");
        assert_ne!(without_checkpoint, with_checkpoint);
        drop(migrated);

        let reopened = SaveStore::open(&database_path).expect("reopen v21 save");
        assert_eq!(
            reopened
                .load_live_session_checkpoint()
                .expect("load checkpoint"),
            Some(checkpoint)
        );
        assert_eq!(
            SaveStore::backup_authoritative_digest(&reopened.connection, SAVE_SCHEMA_VERSION)
                .expect("stable v21 backup digest"),
            with_checkpoint
        );
    }

    #[test]
    fn schema_v21_backup_requires_live_session_checkpoint_table() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("missing-live-session-table.sqlite");
        let store = SaveStore::open(&database_path).expect("open save");
        drop(store);

        let connection = Connection::open(&database_path).expect("open raw database");
        connection
            .execute("DROP TABLE live_game_session_checkpoint", [])
            .expect("drop required schema-v21 table");
        assert!(matches!(
            SaveStore::verify_backup_schema(&connection, SAVE_SCHEMA_VERSION),
            Err(PersistenceError::InvalidMigrationHistory)
        ));
    }

    #[test]
    fn archives_simple_results_without_heavy_context_and_disambiguates_repeated_game_ids() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("simple-archive.sqlite");
        let mut store = SaveStore::open(&database_path).expect("store");
        store
            .create_generated_world(42, 2027)
            .expect("current world");
        let archived_world = create_generated_world(42, 2026).expect("archived world");
        let archived_basketball =
            generate_basketball_snapshot(&archived_world.universe, &archived_world.ruleset, 42)
                .expect("archived basketball");
        let archived_season = generate_season_snapshot(&archived_world).expect("archived season");
        let archived_result = result();
        store
            .persist_game_results(std::slice::from_ref(&archived_result))
            .expect("persist archived result");
        let transaction = store.connection.transaction().expect("archive transaction");
        archive_completed_season_games(
            &transaction,
            &archived_world,
            &archived_basketball,
            &archived_season,
        )
        .expect("archive simple result");
        transaction
            .execute("DELETE FROM game_results", [])
            .expect("clear active result");
        transaction.commit().expect("commit archive");

        let mut current_result = archived_result.clone();
        current_result.request_id = "current-season-request".to_owned();
        current_result.home.points = current_result.home.points.saturating_add(5);
        current_result.checksum = authoritative_digest(&current_result).expect("current digest");
        store
            .persist_game_results(std::slice::from_ref(&current_result))
            .expect("persist repeated current game ID");

        assert_eq!(
            store
                .load_game_result_for_season(
                    archived_season.season_id.as_str(),
                    &archived_result.game_id,
                )
                .expect("load archived result")
                .expect("archived result"),
            archived_result
        );
        assert_eq!(
            store
                .load_game_result(&current_result.game_id)
                .expect("load current result")
                .expect("current result"),
            current_result
        );
        assert_eq!(
            store
                .connection
                .query_row(
                    "SELECT COUNT(*) FROM archived_season_game_context",
                    [],
                    |row| row.get::<_, u64>(0),
                )
                .expect("count heavy contexts"),
            0,
            "simple-only seasons must not retain multi-megabyte presentation context"
        );
    }

    #[test]
    fn detailed_archive_growth_is_linear_after_wal_checkpointing() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("archive-growth.sqlite");
        let mut store = SaveStore::open(&database_path).expect("store");
        store
            .connection
            .execute(
                "INSERT INTO detailed_game_results (
                    game_id,
                    engine_version,
                    authoritative_digest,
                    analytics_digest,
                    persisted_season_revision,
                    input_json,
                    result_json,
                    analytics_json
                 ) VALUES (?1, ?2, ?3, ?4, 0, '{}', '{}', '{}')",
                params![
                    "gam_00000001",
                    "archive-growth-fixture-v1",
                    "a".repeat(64),
                    "b".repeat(64),
                ],
            )
            .expect("seed detailed row");
        store
            .connection
            .query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))
            .expect("checkpoint baseline");
        let baseline_bytes = fs::metadata(&database_path)
            .expect("baseline metadata")
            .len();
        let mut previous_bytes = baseline_bytes;
        let mut measured_growth = Vec::new();
        let mut raw_context_bytes = Vec::new();

        for season_year in 2026..=2028 {
            let world = create_generated_world(8_675_309, season_year).expect("world");
            let basketball =
                generate_basketball_snapshot(&world.universe, &world.ruleset, 8_675_309)
                    .expect("basketball");
            let season = generate_season_snapshot(&world).expect("season");
            let raw_bytes = serde_json::to_vec(&world).expect("world bytes").len()
                + serde_json::to_vec(&basketball)
                    .expect("basketball bytes")
                    .len()
                + serde_json::to_vec(&season).expect("season bytes").len();
            let transaction = store.connection.transaction().expect("archive transaction");
            archive_completed_season_games(&transaction, &world, &basketball, &season)
                .expect("archive season");
            transaction.commit().expect("commit archive");
            store
                .connection
                .query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))
                .expect("checkpoint archived season");
            let wal_path = database_path.with_extension("sqlite-wal");
            assert!(
                !wal_path.exists() || fs::metadata(&wal_path).expect("WAL metadata").len() == 0,
                "growth measurement must exclude transient WAL bytes"
            );
            let database_bytes = fs::metadata(&database_path)
                .expect("database metadata")
                .len();
            let growth = database_bytes.saturating_sub(previous_bytes);
            eprintln!(
                "v14 detailed archive {season_year}: raw_context_bytes={raw_bytes} database_growth_bytes={growth}"
            );
            assert!(
                growth >= raw_bytes as u64,
                "SQLite archive lost bytes for season {season_year}: {growth} < {raw_bytes}"
            );
            assert!(
                growth <= raw_bytes as u64 + 512 * 1024,
                "season {season_year} has unexpected duplicate/blob amplification: {growth} bytes for {raw_bytes} raw bytes"
            );
            measured_growth.push(growth);
            raw_context_bytes.push(raw_bytes as u64);
            previous_bytes = database_bytes;
        }

        assert_eq!(
            store
                .connection
                .query_row(
                    "SELECT COUNT(DISTINCT season_id)
                     FROM archived_detailed_game_results
                     WHERE game_id = 'gam_00000001'",
                    [],
                    |row| row.get::<_, u64>(0),
                )
                .expect("count repeated game ID seasons"),
            3
        );
        assert!(
            measured_growth
                .iter()
                .zip(&raw_context_bytes)
                .all(|(growth, raw)| growth.saturating_sub(*raw) <= 512 * 1024)
        );
        assert_eq!(
            previous_bytes.saturating_sub(baseline_bytes),
            measured_growth.iter().sum::<u64>()
        );
    }

    #[test]
    fn enables_wal_and_round_trips_a_batched_result() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("dynasty.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open save store");
        let expected = result();

        store
            .persist_game_results(std::slice::from_ref(&expected))
            .expect("persist result batch");
        drop(store);

        let reopened = SaveStore::open(&database_path).expect("reopen save store");
        let loaded = reopened
            .load_game_result(&expected.game_id)
            .expect("load result")
            .expect("saved result should exist");

        assert_eq!(reopened.journal_mode().expect("journal mode"), "wal");
        assert_eq!(loaded, expected);
    }

    #[cfg(unix)]
    #[test]
    fn resolves_symlinked_parent_but_rejects_symlinked_database_file() {
        use std::os::unix::fs::symlink;

        let directory = tempdir().expect("temporary directory");
        let real_parent = directory.path().join("real-parent");
        let linked_parent = directory.path().join("linked-parent");
        fs::create_dir(&real_parent).expect("create real parent");
        symlink(&real_parent, &linked_parent).expect("link parent");

        let database_path = linked_parent.join("dynasty.sqlite");
        drop(SaveStore::open(&database_path).expect("open through linked parent"));
        assert!(real_parent.join("dynasty.sqlite").is_file());
        assert_eq!(
            SaveStore::inspect_schema_version(&database_path)
                .expect("inspect through linked parent"),
            SAVE_SCHEMA_VERSION
        );

        let linked_database = real_parent.join("linked-dynasty.sqlite");
        symlink(real_parent.join("dynasty.sqlite"), &linked_database).expect("link database file");
        assert!(SaveStore::open(&linked_database).is_err());
    }

    #[test]
    fn rejects_a_future_schema_without_mutating_it() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("future.sqlite");
        let connection = Connection::open(&database_path).expect("open raw database");
        connection
            .pragma_update(None, "user_version", 99)
            .expect("set future schema");
        drop(connection);

        assert!(matches!(
            SaveStore::open(&database_path),
            Err(PersistenceError::FutureSchema(99))
        ));
    }

    #[test]
    fn conflicting_final_result_rolls_back_the_entire_batch() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("conflict.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open save store");
        let original = result();
        store
            .persist_game_results(std::slice::from_ref(&original))
            .expect("persist original");

        let mut new_game = original.clone();
        new_game.game_id = "game-002".to_owned();
        new_game.checksum = authoritative_digest(&new_game).expect("new digest");

        let mut conflict = original.clone();
        conflict.home.points += 1;
        conflict.checksum = authoritative_digest(&conflict).expect("conflict digest");

        assert!(matches!(
            store.persist_game_results(&[new_game.clone(), conflict]),
            Err(PersistenceError::FinalizedGameConflict(game_id))
                if game_id == original.game_id
        ));
        assert!(
            store
                .load_game_result(&new_game.game_id)
                .expect("load rolled-back game")
                .is_none(),
            "the earlier write in the failed batch must roll back"
        );
    }

    #[test]
    fn creates_advances_closes_and_reopens_an_exact_world() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("world.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open save store");
        let created = store
            .create_generated_world(8_675_309, 2026)
            .expect("create world");
        let created_basketball = store
            .load_basketball_snapshot()
            .expect("load created basketball")
            .expect("basketball exists");
        let created_season = store
            .load_season_snapshot()
            .expect("load created season")
            .expect("season exists");
        let created_season_digest =
            season_snapshot_digest(&created_season, &created).expect("created season digest");
        let created_digest = authoritative_world_digest(&created).expect("created digest");
        let advanced = store.advance_world_days(160).expect("advance world");

        assert_eq!(created.revision, 0);
        assert_eq!(created.calendar.phase, SeasonPhase::Offseason);
        assert_ne!(advanced.authoritative_digest, created_digest);
        assert_eq!(advanced.snapshot.revision, 1);
        assert_eq!(advanced.snapshot.calendar.day_of_season, 160);
        assert_eq!(advanced.snapshot.calendar.phase, SeasonPhase::NonConference);
        drop(store);

        let reopened = SaveStore::open(&database_path).expect("reopen save store");
        let loaded = reopened
            .load_world_snapshot()
            .expect("load world")
            .expect("world exists");
        let authoritative_save = reopened
            .load_authoritative_save_snapshot()
            .expect("load authoritative save");
        let loaded_season = reopened
            .load_season_snapshot()
            .expect("load season")
            .expect("season exists");

        assert_eq!(loaded, advanced.snapshot);
        assert_eq!(authoritative_save.world, advanced.snapshot);
        assert_eq!(authoritative_save.basketball, created_basketball);
        assert_eq!(authoritative_save.basketball.players.len(), 4_732);
        assert_eq!(authoritative_save.basketball.coaches.len(), 364);
        assert_eq!(created_season.current_day, 0);
        assert_eq!(loaded_season.current_day, 160);
        assert_eq!(loaded_season.revision, 1);
        assert_eq!(loaded_season.schedule, created_season.schedule);
        assert_ne!(
            season_snapshot_digest(&loaded_season, &loaded).expect("advanced season digest"),
            created_season_digest
        );
        assert_eq!(
            authoritative_save.authoritative_digest,
            authoritative_save_digest(&authoritative_save.world, &authoritative_save.basketball)
                .expect("combined save digest")
        );
        assert_eq!(
            authoritative_world_digest(&loaded).expect("loaded digest"),
            advanced.authoritative_digest
        );
    }

    #[test]
    fn scheduled_result_batch_persists_atomically_and_reopens_exactly() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("scheduled-result-batch.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open save store");
        store
            .create_generated_world(42, 2026)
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
            .take(3)
            .collect::<Vec<_>>();
        let results = games
            .iter()
            .enumerate()
            .map(|(index, game)| ScheduledGameResult {
                game_id: game.id.clone(),
                home_score: 84 + index as u16,
                away_score: 70 + index as u16,
            })
            .collect::<Vec<_>>();
        let mut invalid = results.clone();
        invalid[2].away_score = invalid[2].home_score;

        assert!(matches!(
            store.persist_scheduled_game_results(before.revision, &invalid),
            Err(PersistenceError::InvalidSeasonState(
                SeasonStateError::TiedGame
            ))
        ));
        assert_eq!(
            store
                .load_season_snapshot()
                .expect("load rolled-back season")
                .expect("season"),
            before
        );

        let mut reversed = results;
        reversed.reverse();
        let persisted = store
            .persist_scheduled_game_results(before.revision, &reversed)
            .expect("persist result batch");
        assert_eq!(persisted.revision, before.revision + 1);
        assert_eq!(
            persisted
                .schedule
                .games
                .iter()
                .filter(|game| game.status == GameStatus::Final)
                .count(),
            reversed.len()
        );
        assert!(matches!(
            store.persist_scheduled_game_results(before.revision, &reversed),
            Err(PersistenceError::SeasonRevisionConflict)
        ));
        drop(store);

        let reopened = SaveStore::open(&database_path).expect("reopen save");
        assert_eq!(
            reopened
                .load_season_snapshot()
                .expect("load reopened season")
                .expect("season"),
            persisted
        );
    }

    #[test]
    fn calendar_and_slate_commit_atomically_or_roll_back_together() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("calendar-slate.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open save store");
        let before_world = store
            .create_generated_world(42, 2026)
            .expect("create world");
        let before_season = store
            .load_season_snapshot()
            .expect("load season")
            .expect("season");
        let game_day = before_season
            .schedule
            .games
            .iter()
            .map(|game| game.day)
            .min()
            .expect("scheduled games");
        let games = before_season
            .schedule
            .games
            .iter()
            .filter(|game| game.day == game_day)
            .take(3)
            .collect::<Vec<_>>();
        let results = games
            .iter()
            .enumerate()
            .map(|(index, game)| ScheduledGameResult {
                game_id: game.id.clone(),
                home_score: 84 + index as u16,
                away_score: 70 + index as u16,
            })
            .collect::<Vec<_>>();
        let mut invalid = results.clone();
        invalid[1].away_score = invalid[1].home_score;

        assert!(matches!(
            store.advance_season_days_with_scheduled_game_results(
                before_world.revision,
                before_season.revision,
                game_day,
                &invalid,
            ),
            Err(PersistenceError::InvalidSeasonState(
                SeasonStateError::TiedGame
            ))
        ));
        assert_eq!(
            store.load_world_snapshot().expect("load rolled-back world"),
            Some(before_world.clone())
        );
        assert_eq!(
            store
                .load_season_snapshot()
                .expect("load rolled-back season"),
            Some(before_season.clone())
        );

        let mut reversed = results;
        reversed.reverse();
        let plan = store
            .advance_season_days_with_scheduled_game_results(
                before_world.revision,
                before_season.revision,
                game_day,
                &reversed,
            )
            .expect("commit calendar and slate");
        assert_eq!(plan.world.revision, before_world.revision + 1);
        assert_eq!(plan.season.revision, before_season.revision + 1);
        assert_eq!(plan.season.current_day, game_day);
        assert_eq!(
            plan.season
                .schedule
                .games
                .iter()
                .filter(|game| game.status == GameStatus::Final)
                .count(),
            reversed.len()
        );
    }

    #[test]
    fn identical_seed_and_commands_produce_identical_reopened_worlds() {
        let directory = tempdir().expect("temporary directory");
        let left_path = directory.path().join("left.sqlite");
        let right_path = directory.path().join("right.sqlite");

        let left_result = {
            let mut store = SaveStore::open(&left_path).expect("open left");
            store.create_generated_world(42, 2026).expect("create left");
            store.advance_world_days(220).expect("advance left")
        };
        let right_result = {
            let mut store = SaveStore::open(&right_path).expect("open right");
            store
                .create_generated_world(42, 2026)
                .expect("create right");
            store.advance_world_days(220).expect("advance right")
        };

        assert_eq!(left_result, right_result);

        let left = SaveStore::open(&left_path)
            .expect("reopen left")
            .load_authoritative_save_snapshot()
            .expect("load left");
        let right = SaveStore::open(&right_path)
            .expect("reopen right")
            .load_authoritative_save_snapshot()
            .expect("load right");
        assert_eq!(left, right);
        let left_season = SaveStore::open(&left_path)
            .expect("reopen left season")
            .load_season_snapshot()
            .expect("load left season");
        let right_season = SaveStore::open(&right_path)
            .expect("reopen right season")
            .load_season_snapshot()
            .expect("load right season");
        assert_eq!(left_season, right_season);
    }

    #[test]
    fn failed_advance_rolls_back_without_changing_digest() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("rollback.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open save store");
        let original = store
            .create_generated_world(42, 2026)
            .expect("create world");
        let original_digest = authoritative_world_digest(&original).expect("digest");

        assert!(matches!(
            store.advance_world_days(365),
            Err(PersistenceError::InvalidSeasonState(
                SeasonStateError::WorldModel(_)
            ))
        ));
        let loaded = store
            .load_world_snapshot()
            .expect("load world")
            .expect("world exists");

        assert_eq!(loaded, original);
        assert_eq!(
            authoritative_world_digest(&loaded).expect("digest after rollback"),
            original_digest
        );
    }

    #[test]
    fn refuses_to_replace_an_existing_world() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("existing.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open save store");
        store
            .create_generated_world(42, 2026)
            .expect("create world");

        assert!(matches!(
            store.create_generated_world(43, 2026),
            Err(PersistenceError::WorldAlreadyExists)
        ));
    }

    #[test]
    fn detects_tampered_authoritative_digest_on_reopen() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("tampered.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open save store");
        store
            .create_generated_world(42, 2026)
            .expect("create world");
        drop(store);

        let connection = Connection::open(&database_path).expect("open raw database");
        connection
            .execute(
                "UPDATE world_state SET authoritative_digest = ?1 WHERE singleton = 1",
                ["0".repeat(64)],
            )
            .expect("tamper digest");
        drop(connection);

        let reopened = SaveStore::open(&database_path).expect("reopen save");
        assert!(matches!(
            reopened.load_world_snapshot(),
            Err(PersistenceError::WorldDigestMismatch)
        ));
    }

    #[test]
    fn detects_tampered_basketball_digest_on_reopen() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("tampered-basketball.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open save store");
        store
            .create_generated_world(42, 2026)
            .expect("create world");
        drop(store);

        let connection = Connection::open(&database_path).expect("open raw database");
        connection
            .execute(
                "UPDATE basketball_state
                 SET authoritative_digest = ?1
                 WHERE singleton = 1",
                ["0".repeat(64)],
            )
            .expect("tamper digest");
        drop(connection);

        let reopened = SaveStore::open(&database_path).expect("reopen save");
        assert!(matches!(
            reopened.load_basketball_snapshot(),
            Err(PersistenceError::BasketballDigestMismatch)
        ));
    }

    #[test]
    fn detects_tampered_season_digest_on_reopen() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("tampered-season.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open save store");
        store
            .create_generated_world(42, 2026)
            .expect("create world");
        drop(store);

        let connection = Connection::open(&database_path).expect("open raw database");
        connection
            .execute(
                "UPDATE season_state
                 SET authoritative_digest = ?1
                 WHERE singleton = 1",
                ["0".repeat(64)],
            )
            .expect("tamper digest");
        drop(connection);

        let reopened = SaveStore::open(&database_path).expect("reopen save");
        assert!(matches!(
            reopened.load_season_snapshot(),
            Err(PersistenceError::SeasonDigestMismatch)
        ));
    }

    #[test]
    fn cancelled_season_advance_rolls_back_world_and_season_atomically() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("cancelled-season.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open save store");
        let original_world = store
            .create_generated_world(42, 2026)
            .expect("create world");
        let original_season = store
            .load_season_snapshot()
            .expect("load season")
            .expect("season exists");

        let result = store.advance_season_days_cancelable(30, |checkpoint| {
            checkpoint == SeasonAdvanceCheckpoint::BeforeDay(12)
        });
        assert!(matches!(
            result,
            Err(PersistenceError::InvalidSeasonState(
                SeasonStateError::Cancelled
            ))
        ));
        assert_eq!(
            store
                .load_world_snapshot()
                .expect("load world")
                .expect("world exists"),
            original_world
        );
        assert_eq!(
            store
                .load_season_snapshot()
                .expect("load season")
                .expect("season exists"),
            original_season
        );
    }

    #[test]
    fn migrates_a_version_one_save_without_rewriting_game_tables() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("version-one.sqlite");
        let connection = Connection::open(&database_path).expect("open raw database");
        connection
            .execute_batch(MIGRATION_1)
            .expect("create version one schema");
        connection
            .execute("INSERT INTO schema_migrations(version) VALUES (1)", [])
            .expect("record version one");
        connection
            .execute(
                "INSERT INTO save_metadata (
                    singleton,
                    schema_version,
                    contract_version,
                    simulation_version,
                    ruleset_version,
                    rng_version,
                    pack_schema_version,
                    generated_universe_version
                ) VALUES (1, 1, 1, '0.1.0', 'ruleset-v1', 'chacha8-v1', 1, 'generator-v1')",
                [],
            )
            .expect("insert version one metadata");
        connection
            .pragma_update(None, "user_version", 1)
            .expect("set version one");
        drop(connection);

        let store = SaveStore::open(&database_path).expect("migrate save");
        let coordinator =
            StorageCoordinator::new(directory.path(), "backups").expect("backup coordinator");
        let catalog = coordinator.load_catalog().expect("pre-migration catalog");
        assert_eq!(catalog.entries.len(), 1);
        assert_eq!(
            catalog.entries[0].user_version, 1,
            "backup must precede migration"
        );
        let verified = coordinator
            .verify_backup(
                &catalog.entries[0],
                SAVE_SCHEMA_SUPPORT,
                &SaveBackupVerifier,
            )
            .expect("verify pre-migration backup");
        assert_eq!(verified.user_version, 1);
        assert!(
            store
                .load_world_snapshot()
                .expect("load optional world")
                .is_none()
        );
        assert!(
            store
                .load_basketball_snapshot()
                .expect("load optional basketball")
                .is_none()
        );
        drop(store);

        let connection = Connection::open(&database_path).expect("inspect migrated database");
        let version: i64 = connection
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .expect("read version");
        assert_eq!(version, i64::from(SAVE_SCHEMA_VERSION));
    }

    #[test]
    fn migrates_a_version_two_world_without_fabricating_basketball_state() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("version-two.sqlite");
        let expected_world = create_generated_world(77, 2026).expect("world");
        let world_digest = authoritative_world_digest(&expected_world).expect("world digest");
        let world_payload = serde_json::to_string(&expected_world).expect("world JSON");
        let connection = Connection::open(&database_path).expect("open raw database");
        connection
            .execute_batch(MIGRATION_1)
            .expect("create version one schema");
        connection
            .execute_batch(MIGRATION_2)
            .expect("create version two schema");
        connection
            .execute("INSERT INTO schema_migrations(version) VALUES (1)", [])
            .expect("record version one");
        connection
            .execute("INSERT INTO schema_migrations(version) VALUES (2)", [])
            .expect("record version two");
        connection
            .execute(
                "INSERT INTO save_metadata (
                    singleton,
                    schema_version,
                    contract_version,
                    simulation_version,
                    ruleset_version,
                    rng_version,
                    pack_schema_version,
                    generated_universe_version
                ) VALUES (1, 2, 1, '0.1.0', 'ruleset-v1', 'chacha8-v1', 1, 'generator-v1')",
                [],
            )
            .expect("insert version two metadata");
        connection
            .execute(
                "INSERT INTO world_state (
                    singleton,
                    world_schema_version,
                    revision,
                    authoritative_digest,
                    payload_json
                ) VALUES (1, ?1, ?2, ?3, ?4)",
                params![1, 0, world_digest, world_payload],
            )
            .expect("insert version two world");
        connection
            .pragma_update(None, "user_version", 2)
            .expect("set version two");
        drop(connection);

        let store = SaveStore::open(&database_path).expect("migrate save");
        assert_eq!(
            store
                .load_world_snapshot()
                .expect("load migrated world")
                .expect("world exists"),
            expected_world
        );
        assert!(
            store
                .load_basketball_snapshot()
                .expect("load optional basketball")
                .is_none()
        );
        assert!(
            store
                .load_season_snapshot()
                .expect("load optional season")
                .is_none()
        );
        assert!(matches!(
            store.load_authoritative_save_snapshot(),
            Err(PersistenceError::BasketballNotFound)
        ));
    }

    #[test]
    fn migrates_a_version_three_save_without_rewriting_world_or_basketball() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("version-three.sqlite");
        let (expected_world, expected_basketball) = {
            let mut store = SaveStore::open(&database_path).expect("open save");
            let world = store
                .create_generated_world(91, 2026)
                .expect("create world");
            let basketball = store
                .load_basketball_snapshot()
                .expect("load basketball")
                .expect("basketball exists");
            (world, basketball)
        };
        let connection = Connection::open(&database_path).expect("open raw database");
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
                 DROP TABLE season_state;
                 DROP TABLE detailed_game_results;
                 DROP TABLE pack_state;
                 DROP TABLE orchestration_state;
                 DROP TABLE orchestration_journal;
                 DROP TABLE recruiting_state;
                 DROP TABLE recruiting_journal;
                 DROP TABLE economy_state;
                 DROP TABLE economy_journal;
                 DROP TABLE development_state;
                 DROP TABLE development_program_state;
                 DROP TABLE development_journal;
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
                 DELETE FROM schema_migrations WHERE version IN (4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21);
                 UPDATE save_metadata SET schema_version = 3 WHERE singleton = 1;",
            )
            .expect("downgrade fixture to version three");
        connection
            .pragma_update(None, "user_version", 3)
            .expect("set version three");
        drop(connection);

        let store = SaveStore::open(&database_path).expect("migrate version three");
        assert_eq!(
            store
                .load_world_snapshot()
                .expect("load world")
                .expect("world exists"),
            expected_world
        );
        assert_eq!(
            store
                .load_basketball_snapshot()
                .expect("load basketball")
                .expect("basketball exists"),
            expected_basketball
        );
        assert!(
            store
                .load_season_snapshot()
                .expect("load optional season")
                .is_none()
        );
    }

    #[test]
    fn migrates_version_four_and_five_worlds_to_explicit_legacy_provenance() {
        for old_version in [4_i64, 5_i64] {
            let directory = tempdir().expect("temporary directory");
            let database_path = directory
                .path()
                .join(format!("version-{old_version}.sqlite"));
            let expected_world = {
                let mut store = SaveStore::open(&database_path).expect("open current save");
                store
                    .create_generated_world(104 + old_version as u64, 2026)
                    .expect("create generated world")
            };
            let connection = Connection::open(&database_path).expect("open raw database");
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
                     DROP TABLE pack_state;
                     DROP TABLE orchestration_state;
                     DROP TABLE orchestration_journal;
                     DROP TABLE recruiting_state;
                     DROP TABLE recruiting_journal;
                     DROP TABLE economy_state;
                     DROP TABLE economy_journal;
                     DROP TABLE development_state;
                     DROP TABLE development_program_state;
                     DROP TABLE development_journal;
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
                     DROP TABLE live_game_session_checkpoint;",
                )
                .expect("drop version six pack table");
            if old_version == 4 {
                connection
                    .execute_batch(
                        "DROP TABLE detailed_game_results;
                         DELETE FROM schema_migrations WHERE version IN (5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21);",
                    )
                    .expect("downgrade to version four");
            } else {
                connection
                    .execute(
                        "DELETE FROM schema_migrations WHERE version IN (6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21)",
                        [],
                    )
                    .expect("downgrade to version five");
            }
            connection
                .execute(
                    "UPDATE save_metadata
                     SET schema_version = ?1
                     WHERE singleton = 1",
                    [old_version],
                )
                .expect("downgrade metadata");
            connection
                .pragma_update(None, "user_version", old_version)
                .expect("downgrade user version");
            drop(connection);

            let store = SaveStore::open(&database_path).expect("migrate legacy save");
            assert_eq!(
                store
                    .load_world_snapshot()
                    .expect("load world")
                    .expect("world exists"),
                expected_world
            );
            assert_eq!(
                store
                    .load_pack_provenance()
                    .expect("load provenance")
                    .expect("provenance"),
                PackProvenance::LegacyGenerated(LegacyGeneratedProvenance {
                    revision: expected_world.revision,
                    generated_universe_version: UNIVERSE_GENERATOR_VERSION.to_owned(),
                })
            );
        }
    }

    #[test]
    fn interrupted_pre_migration_backup_leaves_version_six_save_unchanged() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("version-six.sqlite");
        let (expected_world, expected_season) = {
            let mut store = SaveStore::open(&database_path).expect("open current save");
            let world = store
                .create_generated_world(606, 2026)
                .expect("create generated world");
            let season = store
                .load_season_snapshot()
                .expect("load season")
                .expect("season");
            (world, season)
        };
        let connection = Connection::open(&database_path).expect("open downgrade fixture");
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
                 DROP TABLE orchestration_state;
                 DROP TABLE orchestration_journal;
                 DROP TABLE recruiting_state;
                 DROP TABLE recruiting_journal;
                 DROP TABLE economy_state;
                 DROP TABLE economy_journal;
                 DROP TABLE development_state;
                 DROP TABLE development_program_state;
                 DROP TABLE development_journal;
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
                 DELETE FROM schema_migrations WHERE version IN (7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21);
                 UPDATE save_metadata SET schema_version = 6 WHERE singleton = 1;",
            )
            .expect("downgrade to version six");
        connection
            .pragma_update(None, "user_version", 6)
            .expect("set version six");
        connection
            .pragma_update(None, "journal_mode", "DELETE")
            .expect("checkpoint downgrade fixture");
        drop(connection);

        let bytes_before = fs::read(&database_path).expect("read version-six bytes");
        let backups = directory.path().join("backups");
        fs::create_dir_all(&backups).expect("create backup directory");
        let pending =
            backups.join(".backup-interrupted-00000000000000000001.sqlite.backup.pending");
        fs::write(&pending, b"interrupted backup").expect("write pending backup");

        assert!(matches!(
            SaveStore::open(&database_path),
            Err(PersistenceError::Storage(
                sim_storage::StorageError::InterruptedOperation(_)
            ))
        ));
        assert_eq!(
            fs::read(&database_path).expect("read unchanged version-six bytes"),
            bytes_before
        );
        let connection = Connection::open(&database_path).expect("inspect unchanged fixture");
        assert_eq!(
            connection
                .pragma_query_value(None, "user_version", |row| row.get::<_, u32>(0))
                .expect("read user version"),
            6
        );
        let versions = connection
            .prepare("SELECT version FROM schema_migrations ORDER BY version")
            .expect("prepare migration history")
            .query_map([], |row| row.get::<_, u32>(0))
            .expect("read migration history")
            .collect::<Result<Vec<_>, _>>()
            .expect("collect migration history");
        assert_eq!(versions, (1..=6).collect::<Vec<_>>());
        drop(connection);

        fs::remove_file(pending).expect("clear interrupted backup");
        let migrated = SaveStore::open(&database_path).expect("migrate after cleanup");
        assert_eq!(SAVE_SCHEMA_VERSION, 21);
        assert_eq!(
            migrated
                .load_world_snapshot()
                .expect("load world")
                .expect("world"),
            expected_world
        );
        assert_eq!(
            migrated
                .load_season_snapshot()
                .expect("load season")
                .expect("season"),
            expected_season
        );
        assert!(
            migrated
                .load_orchestration_checkpoint()
                .expect("load optional orchestration")
                .is_none()
        );
    }

    #[test]
    fn migrates_version_fourteen_to_persisted_game_plans() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("version-fourteen.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open save");
        let expected_world = store
            .create_generated_world(58, 2026)
            .expect("create world");
        let expected_season = store
            .load_season_snapshot()
            .expect("load season")
            .expect("season exists");
        drop(store);

        let connection = Connection::open(&database_path).expect("open downgrade fixture");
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
                 DROP TABLE game_plan_journal;
                 DROP TABLE game_plans;
                 DROP TABLE live_game_session_checkpoint;
                 DELETE FROM schema_migrations WHERE version IN (15, 16, 17, 18, 19, 20, 21);
                 UPDATE save_metadata SET schema_version = 14 WHERE singleton = 1;
                 PRAGMA user_version = 14;",
            )
            .expect("downgrade fixture to version fourteen");
        drop(connection);

        let reopened = SaveStore::open(&database_path).expect("migrate version fourteen");
        assert_eq!(
            SaveStore::inspect_schema_version(&database_path).expect("schema version"),
            SAVE_SCHEMA_VERSION
        );
        assert_eq!(
            reopened
                .load_world_snapshot()
                .expect("load world")
                .expect("world exists"),
            expected_world
        );
        assert_eq!(
            reopened
                .load_season_snapshot()
                .expect("load season")
                .expect("season exists"),
            expected_season
        );
        assert_eq!(
            reopened
                .connection
                .query_row("SELECT count(*) FROM game_plans", [], |row| {
                    row.get::<_, i64>(0)
                })
                .expect("game plan count"),
            0
        );
    }

    #[test]
    fn migrates_version_eighteen_to_explicit_game_plan_overrides_without_rewriting_defaults() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("version-eighteen-game-plans.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open save");
        let world = store
            .create_generated_world(5_819, 2026)
            .expect("create world");
        let season = store
            .load_season_snapshot()
            .expect("load season")
            .expect("season exists");
        let program_id = world.universe.programs[0].id.to_string();
        store
            .persist_dynasty_control(&super::DynastyControlRecord {
                mode: "program".to_owned(),
                program_id: program_id.clone(),
            })
            .expect("persist control");
        let strategy = serde_json::from_value::<sim_models::GameStrategy>(serde_json::json!({
            "pace": "fast",
            "offense": "fiveOut",
            "defense": "packLine",
            "threePointEmphasis": 73,
            "rimPressure": 57,
            "defensivePressure": 61
        }))
        .expect("strategy");
        let saved_default = store
            .persist_controlled_game_plan(
                season.season_id.as_str(),
                &program_id,
                0,
                "save-v18-season-default",
                &strategy,
            )
            .expect("persist season default")
            .record;
        drop(store);

        let connection = Connection::open(&database_path).expect("open downgrade fixture");
        connection
            .execute_batch(
                "DROP TABLE game_plan_override_journal;
                 DROP TABLE game_plan_overrides;
                 DROP TABLE live_game_session_checkpoint;
                 DELETE FROM schema_migrations WHERE version IN (19, 20, 21);
                 UPDATE save_metadata SET schema_version = 18 WHERE singleton = 1;
                 PRAGMA user_version = 18;",
            )
            .expect("downgrade fixture to version eighteen");
        SaveStore::backup_authoritative_digest(&connection, 18)
            .expect("version eighteen backup remains verifiable");
        drop(connection);

        let reopened = SaveStore::open(&database_path).expect("migrate version eighteen");
        assert_eq!(
            SaveStore::inspect_schema_version(&database_path).expect("schema version"),
            SAVE_SCHEMA_VERSION
        );
        assert_eq!(
            reopened
                .load_controlled_game_plan(season.season_id.as_str(), &program_id)
                .expect("load migrated season default"),
            Some(saved_default)
        );
        for table in ["game_plan_overrides", "game_plan_override_journal"] {
            assert_eq!(
                reopened
                    .connection
                    .query_row(&format!("SELECT count(*) FROM {table}"), [], |row| {
                        row.get::<_, i64>(0)
                    })
                    .expect("query migrated override table"),
                0
            );
        }
    }

    #[test]
    fn game_plan_override_backup_changes_and_rejects_current_and_journal_tampering() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("game-plan-override-backup.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open save");
        let world = store
            .create_generated_world(5_919, 2026)
            .expect("create world");
        let season = store
            .load_season_snapshot()
            .expect("load season")
            .expect("season exists");
        let program_id = world.universe.programs[0].id.to_string();
        let game_id = season
            .schedule
            .games
            .iter()
            .find(|game| {
                game.home_program_id.as_str() == program_id
                    || game.away_program_id.as_str() == program_id
            })
            .expect("controlled game")
            .id
            .to_string();
        store
            .persist_dynasty_control(&super::DynastyControlRecord {
                mode: "program".to_owned(),
                program_id: program_id.clone(),
            })
            .expect("persist control");
        let before = SaveStore::backup_authoritative_digest(&store.connection, 19)
            .expect("backup before override");
        let strategy = serde_json::from_value::<sim_models::GameStrategy>(serde_json::json!({
            "pace": "deliberate",
            "offense": "postFocused",
            "defense": "twoThreeZone",
            "threePointEmphasis": 19,
            "rimPressure": 86,
            "defensivePressure": 43
        }))
        .expect("strategy");
        let persisted = store
            .persist_controlled_game_plan_for_game(
                season.season_id.as_str(),
                &program_id,
                &game_id,
                0,
                "save-exact-game-override",
                &strategy,
            )
            .expect("persist exact game override");
        assert_eq!(persisted.record.revision, 1);
        let after_save = SaveStore::backup_authoritative_digest(&store.connection, 19)
            .expect("backup after override");
        assert_ne!(before, after_save);
        let journal_count_before_cancel = store
            .connection
            .query_row(
                "SELECT count(*) FROM game_plan_override_journal",
                [],
                |row| row.get::<_, i64>(0),
            )
            .expect("journal count before cancel");
        let cancelled = store
            .clear_controlled_game_plan_for_game(
                season.season_id.as_str(),
                &program_id,
                &game_id,
                1,
                "cancel-clear-exact-game-override",
                false,
            )
            .expect("cancel clear");
        assert!(cancelled.cancelled);
        assert_eq!(cancelled.selection.revision, 1);
        assert_eq!(
            store
                .connection
                .query_row(
                    "SELECT count(*) FROM game_plan_override_journal",
                    [],
                    |row| row.get::<_, i64>(0),
                )
                .expect("journal count after cancel"),
            journal_count_before_cancel
        );
        assert_eq!(
            SaveStore::backup_authoritative_digest(&store.connection, 19)
                .expect("backup after cancel"),
            after_save
        );
        let cleared = store
            .clear_controlled_game_plan_for_game(
                season.season_id.as_str(),
                &program_id,
                &game_id,
                1,
                "clear-exact-game-override",
                true,
            )
            .expect("clear override");
        assert!(!cleared.cancelled);
        assert!(!cleared.idempotent_replay);
        assert_eq!(cleared.selection.revision, 2);
        assert_eq!(cleared.selection.strategy, None);
        assert_eq!(
            cleared.selection.strategy_source,
            super::GamePlanStrategySource::GeneratedDefault
        );
        let after_clear = SaveStore::backup_authoritative_digest(&store.connection, 19)
            .expect("backup after clear");
        assert_ne!(after_clear, after_save);
        let replayed_clear = store
            .clear_controlled_game_plan_for_game(
                season.season_id.as_str(),
                &program_id,
                &game_id,
                1,
                "clear-exact-game-override",
                true,
            )
            .expect("replay clear");
        assert!(replayed_clear.idempotent_replay);
        assert_eq!(replayed_clear.selection, cleared.selection);
        assert!(matches!(
            store.clear_controlled_game_plan_for_game(
                season.season_id.as_str(),
                &program_id,
                &game_id,
                1,
                "stale-clear-exact-game-override",
                true,
            ),
            Err(PersistenceError::GamePlanRevisionConflict)
        ));
        let restored = store
            .persist_controlled_game_plan_for_game(
                season.season_id.as_str(),
                &program_id,
                &game_id,
                2,
                "restore-exact-game-override",
                &strategy,
            )
            .expect("restore override after clear");
        assert_eq!(restored.record.revision, 3);
        let after = SaveStore::backup_authoritative_digest(&store.connection, 19)
            .expect("backup after restored override");
        drop(store);

        let reopened = SaveStore::open(&database_path).expect("reopen save");
        let reloaded = reopened
            .load_controlled_game_plan_for_game(season.season_id.as_str(), &program_id, &game_id)
            .expect("reload override");
        assert_eq!(
            reloaded.strategy_source,
            super::GamePlanStrategySource::GameOverride
        );
        assert_eq!(reloaded.revision, 3);
        assert_eq!(reloaded.strategy, Some(strategy));
        assert_eq!(
            SaveStore::backup_authoritative_digest(&reopened.connection, 19)
                .expect("reopened backup"),
            after
        );

        reopened
            .connection
            .execute(
                "UPDATE game_plan_overrides SET strategy_digest = ?1
                 WHERE season_id = ?2 AND program_id = ?3 AND game_id = ?4",
                params![
                    "0".repeat(64),
                    season.season_id.as_str(),
                    program_id,
                    game_id
                ],
            )
            .expect("tamper current override");
        assert!(matches!(
            SaveStore::backup_authoritative_digest(&reopened.connection, 19),
            Err(PersistenceError::GamePlanDigestMismatch)
        ));
        reopened
            .connection
            .execute(
                "UPDATE game_plan_overrides SET strategy_digest = ?1
                 WHERE season_id = ?2 AND program_id = ?3 AND game_id = ?4",
                params![
                    restored.record.strategy_digest,
                    season.season_id.as_str(),
                    program_id,
                    game_id
                ],
            )
            .expect("restore current override");
        assert_eq!(
            SaveStore::backup_authoritative_digest(&reopened.connection, 19)
                .expect("restored backup"),
            after
        );

        reopened
            .connection
            .execute(
                "UPDATE game_plan_override_journal SET strategy_digest = ?1
                 WHERE request_id = 'clear-exact-game-override'",
                ["e".repeat(64)],
            )
            .expect("tamper clear journal digest");
        assert!(matches!(
            SaveStore::backup_authoritative_digest(&reopened.connection, 19),
            Err(PersistenceError::GamePlanDigestMismatch)
        ));
        reopened
            .connection
            .execute(
                "UPDATE game_plan_override_journal SET strategy_digest = ?1
                 WHERE request_id = 'clear-exact-game-override'",
                [super::game_plan_override_clear_digest(
                    season.season_id.as_str(),
                    &program_id,
                    &game_id,
                    2,
                )],
            )
            .expect("restore clear journal digest");
        assert_eq!(
            SaveStore::backup_authoritative_digest(&reopened.connection, 19)
                .expect("restored clear journal"),
            after
        );

        reopened
            .connection
            .execute(
                "UPDATE game_plan_override_journal SET request_hash = ?1
                 WHERE request_id = 'save-exact-game-override'",
                ["f".repeat(64)],
            )
            .expect("tamper override journal");
        assert!(matches!(
            SaveStore::backup_authoritative_digest(&reopened.connection, 19),
            Err(PersistenceError::GamePlanDigestMismatch)
        ));
    }

    #[test]
    fn version_seven_backup_digest_rejects_tampered_orchestration_bytes() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("orchestration-backup.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open save");
        let world = store
            .create_generated_world(707, 2026)
            .expect("create world");
        let season = store
            .load_season_snapshot()
            .expect("load season")
            .expect("season");
        let world_digest = authoritative_world_digest(&world).expect("world digest");
        let season_digest = season_snapshot_digest(&season, &world).expect("season digest");
        let checkpoint_digest = "a".repeat(64);
        let payload_json = serde_json::json!({
            "schemaVersion": 1,
            "engineVersion": "test-boundary-v1",
            "sequence": 0,
            "sourceWorldRevision": world.revision,
            "sourceSeasonRevision": season.revision,
            "sourceWorldDigest": world_digest,
            "sourceSeasonDigest": season_digest,
            "authoritativeDigest": checkpoint_digest,
        })
        .to_string();
        store
            .initialize_orchestration_checkpoint(OrchestrationCheckpointRecord {
                boundary_schema_version: 1,
                engine_version: "test-boundary-v1".to_owned(),
                sequence: 0,
                request_id: "backup-integrity".to_owned(),
                world_revision: world.revision,
                season_revision: season.revision,
                world_digest,
                season_digest,
                previous_checkpoint_digest: None,
                checkpoint_digest,
                payload_json,
            })
            .expect("initialize checkpoint");
        drop(store);

        let connection = Connection::open(&database_path).expect("open backup verifier");
        let verified = SaveStore::backup_authoritative_digest(&connection, SAVE_SCHEMA_VERSION)
            .expect("verify intact v7 digest");
        assert_eq!(verified.len(), 64);
        connection
            .execute(
                "UPDATE orchestration_state
                 SET payload_json = payload_json || ' ' WHERE singleton = 1",
                [],
            )
            .expect("tamper payload bytes");
        assert!(matches!(
            SaveStore::backup_authoritative_digest(&connection, SAVE_SCHEMA_VERSION),
            Err(PersistenceError::OrchestrationDigestMismatch)
        ));
    }

    #[test]
    fn economy_rollover_preview_preserves_authority_and_rejects_journal_or_reference_tamper() {
        let directory = tempdir().expect("temporary directory");
        let database_path = directory.path().join("economy-rollover-preview.sqlite");
        let mut store = SaveStore::open(&database_path).expect("open save");
        let world = store
            .create_generated_world(818, 2026)
            .expect("create world");
        let season = store
            .load_season_snapshot()
            .expect("load season")
            .expect("season");
        let user_program_id = world.universe.programs[0].id.clone();
        let initial_checkpoint =
            test_orchestration_checkpoint("economy-rollover-root", &world, &season, 0, None, None);
        store
            .initialize_orchestration_checkpoint(initial_checkpoint.clone())
            .expect("initialize orchestration");
        let recruiting = initialize_production_recruiting(&world, &season, &user_program_id)
            .expect("recruiting");
        let recruiting_hash = "b".repeat(64);
        let recruiting_result = store
            .initialize_recruiting_with_orchestration(
                "economy-rollover-recruiting",
                &recruiting_hash,
                &initial_checkpoint.checkpoint_digest,
                recruiting,
                false,
                |world, season, _recruiting, previous| {
                    Ok(test_orchestration_checkpoint(
                        "economy-rollover-recruiting",
                        world,
                        season,
                        previous.sequence + 1,
                        Some(previous.checkpoint_digest.clone()),
                        None,
                    ))
                },
            )
            .expect("persist recruiting");
        let economy =
            initialize_production_economy(&world, &season, &user_program_id).expect("economy");
        let economy_hash = "c".repeat(64);
        let economy_result = store
            .initialize_economy_with_orchestration(
                "economy-rollover-initialize",
                &economy_hash,
                &recruiting_result.checkpoint.checkpoint_digest,
                economy,
                false,
                |world, season, _recruiting, economy, previous| {
                    Ok(test_orchestration_checkpoint(
                        "economy-rollover-initialize",
                        world,
                        season,
                        previous.sequence + 1,
                        Some(previous.checkpoint_digest.clone()),
                        Some(economy),
                    ))
                },
            )
            .expect("persist economy");
        let next_world = create_generated_world(818, 2027).expect("next world");
        let next_season = generate_season_snapshot(&next_world).expect("next season");
        let backup_before =
            SaveStore::backup_authoritative_digest(&store.connection, SAVE_SCHEMA_VERSION)
                .expect("backup digest before preview");
        let carried = store
            .preview_economy_season_rollover(&next_world, &next_season)
            .expect("preview Economy")
            .expect("initialized Economy");
        assert_eq!(carried.revision, economy_result.state.revision + 1);
        assert_eq!(carried.current_season, 2027);
        assert_eq!(carried.programs, economy_result.state.programs);
        assert_eq!(carried.agreements, economy_result.state.agreements);
        assert_eq!(
            SaveStore::backup_authoritative_digest(&store.connection, SAVE_SCHEMA_VERSION)
                .expect("backup digest after preview"),
            backup_before,
            "preview must not write"
        );
        let exact_checkpoint = test_orchestration_checkpoint(
            "economy-rollover-2027",
            &next_world,
            &next_season,
            economy_result.checkpoint.sequence + 1,
            Some(economy_result.checkpoint.checkpoint_digest.clone()),
            Some(&carried),
        );
        validate_economy_rollover_checkpoint(&exact_checkpoint, Some(&carried))
            .expect("exact Economy reference");
        let mut tampered_checkpoint = exact_checkpoint;
        let mut tampered_payload: serde_json::Value =
            serde_json::from_str(&tampered_checkpoint.payload_json).expect("decode checkpoint");
        tampered_payload["domainBoundaries"][0]["stateReference"]["revision"] =
            serde_json::json!(carried.revision + 1);
        tampered_checkpoint.payload_json =
            serde_json::to_string(&tampered_payload).expect("encode checkpoint");
        assert!(matches!(
            validate_economy_rollover_checkpoint(&tampered_checkpoint, Some(&carried)),
            Err(PersistenceError::InvalidOrchestrationBoundary(_))
        ));

        store
            .connection
            .execute(
                "UPDATE economy_journal
                 SET source_world_revision = source_world_revision + 1
                 WHERE revision = ?1",
                [i64::try_from(economy_result.state.revision).expect("SQLite revision")],
            )
            .expect("tamper Economy journal source");
        assert!(matches!(
            store.preview_economy_season_rollover(&next_world, &next_season),
            Err(PersistenceError::EconomyDigestMismatch)
        ));
        assert_eq!(
            store
                .connection
                .query_row("SELECT count(*) FROM economy_journal", [], |row| {
                    row.get::<_, i64>(0)
                })
                .expect("Economy journal count"),
            1,
            "failed preview cannot append a rollover receipt"
        );
        assert_eq!(
            store
                .connection
                .query_row(
                    "SELECT revision FROM economy_state WHERE singleton = 1",
                    [],
                    |row| row.get::<_, i64>(0),
                )
                .expect("Economy revision"),
            i64::try_from(economy_result.state.revision).expect("SQLite revision")
        );
    }
}
