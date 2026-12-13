use serde::{Deserialize, Serialize};
use sim_models::{
    ArenaId, BasketballSnapshot, ConferenceId, ProgramId, RivalryId, SeasonSnapshot,
    UniverseSnapshot, WorldSnapshot,
};
use sim_packs::{
    AssetReference, BaseDataPack, HistoricalProgramIdentity, HistoricalRivalryIdentity,
    IdentityOverrideDataPack, ImportedStarterPack, NonAuthoritativePresentationMetadata, PackArena,
    PackConference, PackImportError, PackProgram, PackRivalry, ResolvedPackSnapshot,
    ResolvedSourceLayer, StarterHashManifest, canonical_sha256, resolve_identity_layers,
    to_universe_snapshot, validate_base_pack, validate_hash_manifest,
    validate_identity_override_pack, validate_presentation_metadata, validate_resolved_snapshot,
};
use thiserror::Error;

pub const PACK_SAVE_STATE_SCHEMA_VERSION: u16 = 1;
const PACK_STATE_DIGEST_DOMAIN: &str = "cbb-dynasty/imported-pack-save-state/v1";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ImportedPackSaveState {
    pub schema_version: u16,
    pub revision: u64,
    pub pack_schema_version: u16,
    pub base_pack_id: String,
    pub base_pack_version: String,
    pub base_snapshot: ResolvedPackSnapshot,
    pub base_snapshot_hash: String,
    pub active_identity_pack_id: String,
    pub active_identity_pack_version: String,
    pub presentation_snapshot: ResolvedPackSnapshot,
    pub presentation_snapshot_hash: String,
    pub compatibility_digest: String,
    pub authoritative_history_digest: String,
    pub combined_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LegacyGeneratedProvenance {
    pub revision: u64,
    pub generated_universe_version: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind", content = "state")]
pub enum PackProvenance {
    LegacyGenerated(LegacyGeneratedProvenance),
    ImportedDataPack(Box<ImportedPackSaveState>),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ImportedPackSaveSnapshot {
    pub world: WorldSnapshot,
    pub basketball: BasketballSnapshot,
    pub season: SeasonSnapshot,
    pub pack: ImportedPackSaveState,
    pub combined_digest: String,
}

#[derive(Debug, Error)]
pub enum PackStateError {
    #[error(transparent)]
    Pack(#[from] PackImportError),
    #[error(transparent)]
    Serialization(#[from] serde_json::Error),
    #[error("unsupported imported pack save schema {0}")]
    UnsupportedSaveSchema(u16),
    #[error("unsupported imported data-pack schema {0}")]
    UnsupportedPackSchema(u16),
    #[error("imported pack candidate is internally inconsistent: {0}")]
    InvalidCandidate(String),
    #[error("identity pack is incompatible with the authoritative base: {0}")]
    IncompatibleIdentity(String),
    #[error("stored imported pack state failed digest verification")]
    DigestMismatch,
    #[error("imported pack state revision overflow")]
    RevisionOverflow,
}

#[derive(Debug, Clone)]
pub(crate) struct ValidatedImportedPack {
    pub base_snapshot: ResolvedPackSnapshot,
    pub presentation_snapshot: ResolvedPackSnapshot,
    pub authoritative_universe: UniverseSnapshot,
    pub generator_seed: u64,
    pub pack_schema_version: u16,
    pub base_pack_id: String,
    pub base_pack_version: String,
    pub active_identity_pack_id: String,
    pub active_identity_pack_version: String,
    pub compatibility_digest: String,
    pub authoritative_history_digest: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ResolvedSnapshotPayload<'a> {
    schema_version: u16,
    source_layers: &'a [ResolvedSourceLayer],
    programs: &'a [PackProgram],
    conferences: &'a [PackConference],
    arenas: &'a [PackArena],
    rivalries: &'a [PackRivalry],
    assets: &'a [AssetReference],
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HistoryBoundaryPayload<'a> {
    schema_version: u16,
    programs: &'a [HistoricalProgramIdentity],
    conference_ids: &'a [ConferenceId],
    arena_ids: &'a [ArenaId],
    rivalries: &'a [HistoricalRivalryIdentity],
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AssetDigestEntry<'a> {
    path: &'a str,
    sha256: &'a str,
}

#[derive(Serialize)]
struct PackStateDigestPayload<'a> {
    domain: &'static str,
    schema_version: u16,
    revision: u64,
    pack_schema_version: u16,
    base_pack_id: &'a str,
    base_pack_version: &'a str,
    base_snapshot_hash: &'a str,
    active_identity_pack_id: &'a str,
    active_identity_pack_version: &'a str,
    presentation_snapshot_hash: &'a str,
    compatibility_digest: &'a str,
    authoritative_history_digest: &'a str,
}

pub(crate) fn validate_imported_candidate(
    imported: &ImportedStarterPack,
) -> Result<ValidatedImportedPack, PackStateError> {
    validate_base_pack(&imported.base_pack)?;
    validate_identity_override_pack(&imported.identity_override)?;
    validate_hash_manifest(&imported.hash_manifest)?;
    validate_presentation_metadata(&imported.presentation_metadata, &imported.base_pack)?;

    let base_snapshot = resolve_identity_layers(&imported.base_pack, &[])?;
    let presentation_snapshot = resolve_identity_layers(
        &imported.base_pack,
        std::slice::from_ref(&imported.identity_override),
    )?;
    if base_snapshot != imported.base_snapshot
        || presentation_snapshot != imported.resolved_snapshot
    {
        return Err(PackStateError::InvalidCandidate(
            "resolved snapshots do not match the source layers".to_owned(),
        ));
    }
    verify_candidate_hashes(
        &imported.base_pack,
        &imported.identity_override,
        &imported.presentation_metadata,
        &imported.hash_manifest,
        &base_snapshot,
        &presentation_snapshot,
    )?;

    let generator_seed = imported.presentation_metadata.generator_seed;
    let authoritative_universe = to_universe_snapshot(&base_snapshot, generator_seed)?;
    let presentation_universe = to_universe_snapshot(&presentation_snapshot, generator_seed)?;
    let history_digest = authoritative_history_digest(&base_snapshot)?;
    if imported.application.authoritative_universe != authoritative_universe
        || imported.application.presentation_universe != presentation_universe
        || imported.application.authoritative_history.digest != history_digest
        || !imported.application.preview.compatible
        || !imported.application.preview.stable_ids_preserved
        || imported
            .application
            .preview
            .authoritative_history_digest_before
            != history_digest
        || imported
            .application
            .preview
            .authoritative_history_digest_after
            != history_digest
        || imported.application.preview.presentation_digest_before != base_snapshot.snapshot_hash
        || imported.application.preview.presentation_digest_after
            != presentation_snapshot.snapshot_hash
        || !valid_sha256(&imported.application.import_digest)
    {
        return Err(PackStateError::InvalidCandidate(
            "compatibility boundary does not match the resolved pack".to_owned(),
        ));
    }

    Ok(ValidatedImportedPack {
        pack_schema_version: imported.base_pack.manifest.schema_version,
        base_pack_id: imported.base_pack.manifest.pack_id.clone(),
        base_pack_version: imported.base_pack.manifest.pack_version.clone(),
        active_identity_pack_id: imported.identity_override.manifest.pack_id.clone(),
        active_identity_pack_version: imported.identity_override.manifest.pack_version.clone(),
        compatibility_digest: imported.application.import_digest.clone(),
        authoritative_history_digest: history_digest,
        base_snapshot,
        presentation_snapshot,
        authoritative_universe,
        generator_seed,
    })
}

pub(crate) fn imported_pack_save_state(
    imported: &ImportedStarterPack,
    revision: u64,
) -> Result<ImportedPackSaveState, PackStateError> {
    let validated = validate_imported_candidate(imported)?;
    imported_pack_save_state_from_validated(validated, revision)
}

pub(crate) fn imported_pack_save_state_from_validated(
    validated: ValidatedImportedPack,
    revision: u64,
) -> Result<ImportedPackSaveState, PackStateError> {
    let mut state = ImportedPackSaveState {
        schema_version: PACK_SAVE_STATE_SCHEMA_VERSION,
        revision,
        pack_schema_version: validated.pack_schema_version,
        base_pack_id: validated.base_pack_id,
        base_pack_version: validated.base_pack_version,
        base_snapshot_hash: validated.base_snapshot.snapshot_hash.clone(),
        base_snapshot: validated.base_snapshot,
        active_identity_pack_id: validated.active_identity_pack_id,
        active_identity_pack_version: validated.active_identity_pack_version,
        presentation_snapshot_hash: validated.presentation_snapshot.snapshot_hash.clone(),
        presentation_snapshot: validated.presentation_snapshot,
        compatibility_digest: validated.compatibility_digest,
        authoritative_history_digest: validated.authoritative_history_digest,
        combined_digest: String::new(),
    };
    state.combined_digest = pack_state_combined_digest(&state)?;
    validate_imported_pack_save_state(&state)?;
    Ok(state)
}

pub fn pack_state_combined_digest(state: &ImportedPackSaveState) -> Result<String, PackStateError> {
    Ok(blake3::hash(&serde_json::to_vec(&PackStateDigestPayload {
        domain: PACK_STATE_DIGEST_DOMAIN,
        schema_version: state.schema_version,
        revision: state.revision,
        pack_schema_version: state.pack_schema_version,
        base_pack_id: &state.base_pack_id,
        base_pack_version: &state.base_pack_version,
        base_snapshot_hash: &state.base_snapshot_hash,
        active_identity_pack_id: &state.active_identity_pack_id,
        active_identity_pack_version: &state.active_identity_pack_version,
        presentation_snapshot_hash: &state.presentation_snapshot_hash,
        compatibility_digest: &state.compatibility_digest,
        authoritative_history_digest: &state.authoritative_history_digest,
    })?)
    .to_hex()
    .to_string())
}

pub fn validate_imported_pack_save_state(
    state: &ImportedPackSaveState,
) -> Result<(), PackStateError> {
    if state.schema_version != PACK_SAVE_STATE_SCHEMA_VERSION {
        return Err(PackStateError::UnsupportedSaveSchema(state.schema_version));
    }
    if state.pack_schema_version != sim_packs::DATA_PACK_SCHEMA_VERSION {
        return Err(PackStateError::UnsupportedPackSchema(
            state.pack_schema_version,
        ));
    }
    validate_resolved_snapshot(&state.base_snapshot)?;
    validate_resolved_snapshot(&state.presentation_snapshot)?;
    if state.base_snapshot_hash != resolved_snapshot_hash(&state.base_snapshot)?
        || state.presentation_snapshot_hash != resolved_snapshot_hash(&state.presentation_snapshot)?
        || state.base_snapshot.snapshot_hash != state.base_snapshot_hash
        || state.presentation_snapshot.snapshot_hash != state.presentation_snapshot_hash
        || state
            .base_snapshot
            .source_layers
            .first()
            .is_none_or(|layer| {
                layer.pack_id != state.base_pack_id || layer.pack_version != state.base_pack_version
            })
        || state
            .presentation_snapshot
            .source_layers
            .last()
            .is_none_or(|layer| {
                layer.pack_id != state.active_identity_pack_id
                    || layer.pack_version != state.active_identity_pack_version
            })
        || authoritative_history_digest(&state.base_snapshot)? != state.authoritative_history_digest
        || authoritative_history_digest(&state.presentation_snapshot)?
            != state.authoritative_history_digest
        || !valid_sha256(&state.compatibility_digest)
        || !valid_blake3(&state.combined_digest)
        || state.combined_digest != pack_state_combined_digest(state)?
    {
        return Err(PackStateError::DigestMismatch);
    }
    Ok(())
}

pub(crate) fn validate_compatible_replacement(
    existing: &ImportedPackSaveState,
    candidate: &ImportedStarterPack,
) -> Result<ImportedPackSaveState, PackStateError> {
    validate_imported_pack_save_state(existing)?;
    let validated = validate_imported_candidate(candidate)?;
    if validated.pack_schema_version != existing.pack_schema_version
        || validated.base_pack_id != existing.base_pack_id
        || validated.base_pack_version != existing.base_pack_version
        || validated.base_snapshot.snapshot_hash != existing.base_snapshot_hash
        || validated.authoritative_history_digest != existing.authoritative_history_digest
    {
        return Err(PackStateError::IncompatibleIdentity(
            "base identity, schema, or authoritative topology changed".to_owned(),
        ));
    }
    if validated.presentation_snapshot.snapshot_hash == existing.presentation_snapshot_hash {
        return Err(PackStateError::IncompatibleIdentity(
            "replacement produces no presentation change".to_owned(),
        ));
    }
    let revision = existing
        .revision
        .checked_add(1)
        .ok_or(PackStateError::RevisionOverflow)?;
    imported_pack_save_state_from_validated(validated, revision)
}

fn verify_candidate_hashes(
    base: &BaseDataPack,
    identity: &IdentityOverrideDataPack,
    metadata: &NonAuthoritativePresentationMetadata,
    hashes: &StarterHashManifest,
    base_snapshot: &ResolvedPackSnapshot,
    presentation_snapshot: &ResolvedPackSnapshot,
) -> Result<(), PackStateError> {
    let checks = [
        (
            "base manifest",
            &hashes.base_manifest_sha256,
            canonical_sha256(&base.manifest)?,
        ),
        (
            "base layer",
            &hashes.base_layer_sha256,
            base_snapshot.source_layers[0].layer_hash.clone(),
        ),
        (
            "base snapshot",
            &hashes.base_snapshot_sha256,
            base_snapshot.snapshot_hash.clone(),
        ),
        (
            "identity manifest",
            &hashes.identity_manifest_sha256,
            canonical_sha256(&identity.manifest)?,
        ),
        (
            "identity layer",
            &hashes.identity_layer_sha256,
            presentation_snapshot.source_layers[1].layer_hash.clone(),
        ),
        (
            "identity snapshot",
            &hashes.identity_snapshot_sha256,
            presentation_snapshot.snapshot_hash.clone(),
        ),
        (
            "presentation metadata",
            &hashes.metadata_sha256,
            canonical_sha256(metadata)?,
        ),
        (
            "assets",
            &hashes.assets_sha256,
            asset_set_digest(&presentation_snapshot.assets)?,
        ),
    ];
    for (subject, expected, actual) in checks {
        if expected != &actual {
            return Err(PackStateError::InvalidCandidate(format!(
                "{subject} hash does not match"
            )));
        }
    }
    Ok(())
}

fn resolved_snapshot_hash(snapshot: &ResolvedPackSnapshot) -> Result<String, PackStateError> {
    Ok(canonical_sha256(&ResolvedSnapshotPayload {
        schema_version: snapshot.schema_version,
        source_layers: &snapshot.source_layers,
        programs: &snapshot.programs,
        conferences: &snapshot.conferences,
        arenas: &snapshot.arenas,
        rivalries: &snapshot.rivalries,
        assets: &snapshot.assets,
    })?)
}

fn authoritative_history_digest(snapshot: &ResolvedPackSnapshot) -> Result<String, PackStateError> {
    let programs = snapshot
        .programs
        .iter()
        .map(|program| HistoricalProgramIdentity {
            id: program.id.clone(),
            conference_id: program.conference_id.clone(),
            arena_id: program.arena_id.clone(),
        })
        .collect::<Vec<_>>();
    let conference_ids = snapshot
        .conferences
        .iter()
        .map(|conference| conference.id.clone())
        .collect::<Vec<_>>();
    let arena_ids = snapshot
        .arenas
        .iter()
        .map(|arena| arena.id.clone())
        .collect::<Vec<_>>();
    let rivalries = snapshot
        .rivalries
        .iter()
        .map(|rivalry| HistoricalRivalryIdentity {
            id: rivalry.id.clone(),
            program_ids: rivalry.program_ids.clone(),
        })
        .collect::<Vec<_>>();
    Ok(canonical_sha256(&HistoryBoundaryPayload {
        schema_version: sim_packs::PACK_IMPORT_SCHEMA_VERSION,
        programs: &programs,
        conference_ids: &conference_ids,
        arena_ids: &arena_ids,
        rivalries: &rivalries,
    })?)
}

fn asset_set_digest(assets: &[AssetReference]) -> Result<String, PackStateError> {
    let mut entries = assets
        .iter()
        .map(|asset| AssetDigestEntry {
            path: &asset.path,
            sha256: &asset.sha256,
        })
        .collect::<Vec<_>>();
    entries.sort_by(|left, right| left.path.cmp(right.path));
    Ok(canonical_sha256(&entries)?)
}

fn valid_sha256(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn valid_blake3(value: &str) -> bool {
    valid_sha256(value)
}

pub(crate) fn stable_ids(
    snapshot: &ResolvedPackSnapshot,
) -> (
    Vec<ProgramId>,
    Vec<ConferenceId>,
    Vec<ArenaId>,
    Vec<RivalryId>,
) {
    (
        snapshot
            .programs
            .iter()
            .map(|item| item.id.clone())
            .collect(),
        snapshot
            .conferences
            .iter()
            .map(|item| item.id.clone())
            .collect(),
        snapshot.arenas.iter().map(|item| item.id.clone()).collect(),
        snapshot
            .rivalries
            .iter()
            .map(|item| item.id.clone())
            .collect(),
    )
}
