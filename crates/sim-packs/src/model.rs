use std::io;
use std::path::PathBuf;

use serde::{Deserialize, Deserializer, Serialize, Serializer};
use sim_models::{ArenaId, ConferenceId, ProgramId, RivalryId, UniverseSnapshot, WorldModelError};
use thiserror::Error;

pub const DATA_PACK_SCHEMA_VERSION: u16 = 1;
pub const RESOLVED_PACK_SCHEMA_VERSION: u16 = 1;
pub const PRESENTATION_METADATA_SCHEMA_VERSION: u16 = 1;
pub const PACK_IMPORT_SCHEMA_VERSION: u16 = 1;
pub const STARTER_GENERATOR_VERSION: &str = "fictional-starter-v2";
pub const STARTER_GENERATOR_SEED: u64 = 42;
pub const PROGRAM_MARK_SYSTEM_VERSION: &str = "initials-roundel-v1";
pub const PROGRAM_MARK_VIEW_BOX: &str = "0 0 128 128";
pub const PROGRAM_MARK_MINIMUM_DISPLAY_PX: u16 = 24;
pub const PROGRAM_MARK_FAMILIES: [&str; 1] = ["initials-roundel"];
pub const STARTER_BASE_PACK_ID: &str = "pack-fictional-national-starter";
pub const STARTER_IDENTITY_PACK_ID: &str = "pack-fictional-signal-identity";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum BasePackKind {
    #[serde(rename = "base")]
    Base,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum IdentityOverridePackKind {
    #[serde(rename = "identity-override")]
    IdentityOverride,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SourceLayerKind {
    #[serde(rename = "base")]
    Base,
    #[serde(rename = "identity-override")]
    IdentityOverride,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AssetKind {
    Logo,
    Portrait,
    Court,
    Other,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BasePackManifest {
    pub schema_version: u16,
    pub pack_id: String,
    pub pack_version: String,
    pub display_name: String,
    pub author: String,
    pub description: String,
    pub compatible_game_version: String,
    pub kind: BasePackKind,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct IdentityOverridePackManifest {
    pub schema_version: u16,
    pub pack_id: String,
    pub pack_version: String,
    pub display_name: String,
    pub author: String,
    pub description: String,
    pub compatible_game_version: String,
    pub kind: IdentityOverridePackKind,
    pub parent_pack_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AssetReference {
    pub id: String,
    pub kind: AssetKind,
    pub path: String,
    pub sha256: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackConference {
    pub id: ConferenceId,
    pub display_name: String,
    pub short_name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackArena {
    pub id: ArenaId,
    pub display_name: String,
    pub location_name: String,
    pub capacity: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackProgram {
    pub id: ProgramId,
    pub location_name: String,
    pub display_name: String,
    pub short_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nickname: Option<String>,
    pub conference_id: ConferenceId,
    pub arena_id: ArenaId,
    pub primary_color: String,
    pub secondary_color: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub logo_asset_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackRivalry {
    pub id: RivalryId,
    pub display_name: String,
    pub program_ids: [ProgramId; 2],
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BaseDataPack {
    pub manifest: BasePackManifest,
    pub programs: Vec<PackProgram>,
    pub conferences: Vec<PackConference>,
    pub arenas: Vec<PackArena>,
    pub rivalries: Vec<PackRivalry>,
    pub assets: Vec<AssetReference>,
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub enum NullableField<T> {
    #[default]
    Missing,
    Null,
    Value(T),
}

impl<T> NullableField<T> {
    #[must_use]
    pub fn is_missing(&self) -> bool {
        matches!(self, Self::Missing)
    }
}

impl<T: Serialize> Serialize for NullableField<T> {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        match self {
            Self::Missing | Self::Null => serializer.serialize_none(),
            Self::Value(value) => serializer.serialize_some(value),
        }
    }
}

fn deserialize_nullable_field<'de, D, T>(deserializer: D) -> Result<NullableField<T>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    Ok(match Option::<T>::deserialize(deserializer)? {
        Some(value) => NullableField::Value(value),
        None => NullableField::Null,
    })
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProgramIdentityOverride {
    pub id: ProgramId,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub location_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub short_name: Option<String>,
    #[serde(
        default,
        skip_serializing_if = "NullableField::is_missing",
        deserialize_with = "deserialize_nullable_field"
    )]
    pub nickname: NullableField<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub primary_color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub secondary_color: Option<String>,
    #[serde(
        default,
        skip_serializing_if = "NullableField::is_missing",
        deserialize_with = "deserialize_nullable_field"
    )]
    pub logo_asset_id: NullableField<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ConferenceIdentityOverride {
    pub id: ConferenceId,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub short_name: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ArenaIdentityOverride {
    pub id: ArenaId,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub location_name: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RivalryIdentityOverride {
    pub id: RivalryId,
    pub display_name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct IdentityOverrideDataPack {
    pub manifest: IdentityOverridePackManifest,
    pub programs: Vec<ProgramIdentityOverride>,
    pub conferences: Vec<ConferenceIdentityOverride>,
    pub arenas: Vec<ArenaIdentityOverride>,
    pub rivalries: Vec<RivalryIdentityOverride>,
    pub assets: Vec<AssetReference>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StarterHashManifest {
    pub schema_version: u16,
    pub generator_version: String,
    pub generator_seed: u64,
    pub base_manifest_sha256: String,
    pub base_layer_sha256: String,
    pub base_snapshot_sha256: String,
    pub identity_manifest_sha256: String,
    pub identity_layer_sha256: String,
    pub identity_snapshot_sha256: String,
    pub metadata_sha256: String,
    pub assets_sha256: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RustGeneratorAlignment {
    pub source: String,
    pub stable_ids_and_counts: bool,
    pub conference_assignment_and_rivalry_topology: bool,
    pub location_vocabulary: bool,
    pub exact_cha_cha8_identity_mapping: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PresentationProgramMetadata {
    pub id: ProgramId,
    pub slug: String,
    pub code_mark: String,
    pub mark_monogram: String,
    pub mark_family: String,
    pub region: String,
    pub time_zone: String,
    pub market_score: u8,
    pub prestige_score: u8,
    pub facility_score: u8,
    pub conference_id: ConferenceId,
    pub arena_id: ArenaId,
    pub protected_rivalry_ids: Vec<RivalryId>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PresentationConferenceMetadata {
    pub id: ConferenceId,
    pub region: String,
    pub time_zone: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PresentationArenaMetadata {
    pub id: ArenaId,
    pub owner_program_id: ProgramId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PresentationMarkSystemMetadata {
    pub version: String,
    pub families: Vec<String>,
    pub view_box: String,
    pub minimum_display_size_px: u16,
    pub background_support: Vec<String>,
    pub validation: Vec<String>,
}

/// Presentation-only generator information. Nothing in this structure is
/// authoritative simulation or historical state.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NonAuthoritativePresentationMetadata {
    pub schema_version: u16,
    pub generator_version: String,
    pub generator_seed: u64,
    pub authority: String,
    pub mark_system: PresentationMarkSystemMetadata,
    pub schema_limitations: Vec<String>,
    pub rust_generator_alignment: RustGeneratorAlignment,
    pub programs: Vec<PresentationProgramMetadata>,
    pub conferences: Vec<PresentationConferenceMetadata>,
    pub arenas: Vec<PresentationArenaMetadata>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ResolvedSourceLayer {
    pub kind: SourceLayerKind,
    pub pack_id: String,
    pub pack_version: String,
    pub layer_hash: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ResolvedPackSnapshot {
    pub schema_version: u16,
    pub source_layers: Vec<ResolvedSourceLayer>,
    pub programs: Vec<PackProgram>,
    pub conferences: Vec<PackConference>,
    pub arenas: Vec<PackArena>,
    pub rivalries: Vec<PackRivalry>,
    pub assets: Vec<AssetReference>,
    pub snapshot_hash: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HistoricalProgramIdentity {
    pub id: ProgramId,
    pub conference_id: ConferenceId,
    pub arena_id: ArenaId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HistoricalRivalryIdentity {
    pub id: RivalryId,
    pub program_ids: [ProgramId; 2],
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AuthoritativeHistoryBoundary {
    pub schema_version: u16,
    pub programs: Vec<HistoricalProgramIdentity>,
    pub conference_ids: Vec<ConferenceId>,
    pub arena_ids: Vec<ArenaId>,
    pub rivalries: Vec<HistoricalRivalryIdentity>,
    pub digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct IdentityApplicationPreview {
    pub compatible: bool,
    pub stable_ids_preserved: bool,
    pub layer_pack_ids: Vec<String>,
    pub changed_program_ids: Vec<ProgramId>,
    pub changed_conference_ids: Vec<ConferenceId>,
    pub changed_arena_ids: Vec<ArenaId>,
    pub changed_rivalry_ids: Vec<RivalryId>,
    pub authoritative_history_digest_before: String,
    pub authoritative_history_digest_after: String,
    pub presentation_digest_before: String,
    pub presentation_digest_after: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PackApplicationBoundary {
    /// Base-pack projection used to create authoritative world state.
    pub authoritative_universe: UniverseSnapshot,
    /// Identity-layer projection for current display only.
    pub presentation_universe: UniverseSnapshot,
    /// Stable topology used by historical results; identity layers do not alter it.
    pub authoritative_history: AuthoritativeHistoryBoundary,
    pub preview: IdentityApplicationPreview,
    pub import_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ImportedStarterPack {
    pub base_pack: BaseDataPack,
    pub identity_override: IdentityOverrideDataPack,
    pub presentation_metadata: NonAuthoritativePresentationMetadata,
    pub hash_manifest: StarterHashManifest,
    pub base_snapshot: ResolvedPackSnapshot,
    pub resolved_snapshot: ResolvedPackSnapshot,
    pub application: PackApplicationBoundary,
}

#[derive(Debug, Error)]
pub enum PackImportError {
    #[error("cannot read {path}: {source}")]
    Io {
        path: PathBuf,
        #[source]
        source: io::Error,
    },
    #[error("invalid JSON in {path}: {source}")]
    Json {
        path: PathBuf,
        #[source]
        source: serde_json::Error,
    },
    #[error("cannot serialize canonical pack JSON: {0}")]
    Serialization(#[from] serde_json::Error),
    #[error("unsupported {artifact} schema or generator version: {found}")]
    UnsupportedVersion {
        artifact: &'static str,
        found: String,
    },
    #[error("invalid {artifact}: {message}")]
    InvalidPack {
        artifact: &'static str,
        message: String,
    },
    #[error("unsafe asset path {path}: {reason}")]
    UnsafeAssetPath { path: String, reason: String },
    #[error("symbolic links are forbidden in pack bundles: {0}")]
    Symlink(PathBuf),
    #[error("invalid SVG asset payload {path}: {reason}")]
    InvalidAssetPayload { path: String, reason: String },
    #[error("{subject} SHA-256 mismatch: expected {expected}, found {actual}")]
    HashMismatch {
        subject: String,
        expected: String,
        actual: String,
    },
    #[error("identity layer conflict: {0}")]
    LayerConflict(String),
    #[error("pack cannot project into sim-models: {0}")]
    WorldModel(#[from] WorldModelError),
}
