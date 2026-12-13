use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Serialize, de::DeserializeOwned};
use serde_json::Value;
use sim_models::{
    ArenaIdentity, ConferenceIdentity, ProgramIdentity, RNG_VERSION, RivalryIdentity,
    UNIVERSE_GENERATOR_VERSION, UNIVERSE_SCHEMA_VERSION, UniverseSnapshot, canonical_seed,
};

use crate::{
    ArenaIdentityOverride, AssetReference, AuthoritativeHistoryBoundary, BaseDataPack,
    ConferenceIdentityOverride, HistoricalProgramIdentity, HistoricalRivalryIdentity,
    IdentityApplicationPreview, IdentityOverrideDataPack, ImportedStarterPack,
    NonAuthoritativePresentationMetadata, NullableField, PackApplicationBoundary, PackArena,
    PackConference, PackImportError, PackProgram, PackRivalry, ProgramIdentityOverride,
    ResolvedPackSnapshot, ResolvedSourceLayer, RivalryIdentityOverride, SourceLayerKind,
    StarterHashManifest, canonical_sha256, resolved_snapshot_sha256, sha256_hex,
    validate_base_pack, validate_hash_manifest, validate_identity_override_pack,
    validate_presentation_metadata, validate_resolved_snapshot, validate_safe_asset_path,
    validate_svg_payload,
};

const MAX_JSON_ARTIFACT_BYTES: u64 = 16 * 1024 * 1024;
const MAX_ASSET_FILES: usize = 10_000;
const MAX_ASSET_DIRECTORY_DEPTH: usize = 16;
const MAX_TOTAL_ASSET_BYTES: u64 = 128 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AssetDigestEntry<'a> {
    path: &'a str,
    sha256: &'a str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HistoryBoundaryPayload<'a> {
    schema_version: u16,
    programs: &'a [HistoricalProgramIdentity],
    conference_ids: &'a [sim_models::ConferenceId],
    arena_ids: &'a [sim_models::ArenaId],
    rivalries: &'a [HistoricalRivalryIdentity],
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportDigestLayer<'a> {
    pack_id: &'a str,
    layer_hash: &'a str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportDigestPayload<'a> {
    schema_version: u16,
    base_pack_id: &'a str,
    base_snapshot_sha256: &'a str,
    identity_layers: Vec<ImportDigestLayer<'a>>,
    resolved_snapshot_sha256: &'a str,
    authoritative_history_sha256: &'a str,
    metadata_sha256: &'a str,
    assets_sha256: &'a str,
}

pub fn read_base_pack(path: impl AsRef<Path>) -> Result<BaseDataPack, PackImportError> {
    let pack = read_json_artifact(path.as_ref(), "base pack", SchemaLocation::Manifest)?;
    validate_base_pack(&pack)?;
    Ok(pack)
}

pub fn read_identity_override_pack(
    path: impl AsRef<Path>,
) -> Result<IdentityOverrideDataPack, PackImportError> {
    let pack = read_json_artifact(path.as_ref(), "identity override", SchemaLocation::Manifest)?;
    validate_identity_override_pack(&pack)?;
    Ok(pack)
}

pub fn read_hash_manifest(path: impl AsRef<Path>) -> Result<StarterHashManifest, PackImportError> {
    let manifest = read_json_artifact(
        path.as_ref(),
        "starter hash manifest",
        SchemaLocation::TopLevel,
    )?;
    validate_hash_manifest(&manifest)?;
    Ok(manifest)
}

pub fn read_presentation_metadata(
    path: impl AsRef<Path>,
    base: &BaseDataPack,
) -> Result<NonAuthoritativePresentationMetadata, PackImportError> {
    let metadata = read_json_artifact(
        path.as_ref(),
        "presentation metadata",
        SchemaLocation::TopLevel,
    )?;
    validate_presentation_metadata(&metadata, base)?;
    Ok(metadata)
}

pub fn import_starter_pack_directory(
    root: impl AsRef<Path>,
) -> Result<ImportedStarterPack, PackImportError> {
    let root = root.as_ref();
    reject_root_symlink(root)?;
    let base_pack = read_base_pack(root.join("base-pack.v1.json"))?;
    let identity_override = read_identity_override_pack(root.join("identity-override.v1.json"))?;
    let presentation_metadata =
        read_presentation_metadata(root.join("metadata.v1.json"), &base_pack)?;
    let hash_manifest = read_hash_manifest(root.join("hashes.v1.json"))?;

    let base_snapshot = resolve_identity_layers(&base_pack, &[])?;
    let resolved_snapshot =
        resolve_identity_layers(&base_pack, std::slice::from_ref(&identity_override))?;
    validate_bundle_assets(root, &resolved_snapshot.assets)?;
    verify_starter_hashes(
        &base_pack,
        &identity_override,
        &presentation_metadata,
        &hash_manifest,
        &base_snapshot,
        &resolved_snapshot,
    )?;
    let application = build_application_boundary(
        &base_snapshot,
        &resolved_snapshot,
        &presentation_metadata,
        &hash_manifest,
    )?;

    Ok(ImportedStarterPack {
        base_pack,
        identity_override,
        presentation_metadata,
        hash_manifest,
        base_snapshot,
        resolved_snapshot,
        application,
    })
}

pub fn resolve_identity_layers(
    base: &BaseDataPack,
    layers: &[IdentityOverrideDataPack],
) -> Result<ResolvedPackSnapshot, PackImportError> {
    validate_base_pack(base)?;
    for layer in layers {
        validate_identity_override_pack(layer)?;
    }
    validate_identity_layer_graph(base, layers)?;
    let normalized_base = normalize_base_pack(base);
    let base_layer_hash = canonical_sha256(&normalized_base)?;
    let mut source_layers = vec![ResolvedSourceLayer {
        kind: SourceLayerKind::Base,
        pack_id: normalized_base.manifest.pack_id.clone(),
        pack_version: normalized_base.manifest.pack_version.clone(),
        layer_hash: base_layer_hash,
    }];
    let mut programs = normalized_base
        .programs
        .into_iter()
        .map(|item| (item.id.clone(), item))
        .collect::<BTreeMap<_, _>>();
    let mut conferences = normalized_base
        .conferences
        .into_iter()
        .map(|item| (item.id.clone(), item))
        .collect::<BTreeMap<_, _>>();
    let mut arenas = normalized_base
        .arenas
        .into_iter()
        .map(|item| (item.id.clone(), item))
        .collect::<BTreeMap<_, _>>();
    let mut rivalries = normalized_base
        .rivalries
        .into_iter()
        .map(|item| (item.id.clone(), item))
        .collect::<BTreeMap<_, _>>();
    let mut assets = normalized_base
        .assets
        .into_iter()
        .map(|item| (item.id.clone(), item))
        .collect::<BTreeMap<_, _>>();
    let mut expected_parent = base.manifest.pack_id.clone();
    let mut layer_ids = BTreeSet::from([expected_parent.clone()]);

    for layer in layers {
        if !layer_ids.insert(layer.manifest.pack_id.clone()) {
            return Err(PackImportError::LayerConflict(format!(
                "duplicate pack layer {}",
                layer.manifest.pack_id
            )));
        }
        if layer.manifest.parent_pack_id != expected_parent {
            return Err(PackImportError::LayerConflict(format!(
                "layer {} expects parent {}, active parent is {}",
                layer.manifest.pack_id, layer.manifest.parent_pack_id, expected_parent
            )));
        }
        let normalized_layer = normalize_identity_layer(layer);
        source_layers.push(ResolvedSourceLayer {
            kind: SourceLayerKind::IdentityOverride,
            pack_id: normalized_layer.manifest.pack_id.clone(),
            pack_version: normalized_layer.manifest.pack_version.clone(),
            layer_hash: canonical_sha256(&normalized_layer)?,
        });
        for asset in normalized_layer.assets {
            assets.insert(asset.id.clone(), asset);
        }
        for patch in normalized_layer.programs {
            let Some(current) = programs.get_mut(&patch.id) else {
                return Err(PackImportError::LayerConflict(format!(
                    "layer {} overrides unknown program {}",
                    layer.manifest.pack_id, patch.id
                )));
            };
            apply_program_patch(current, &patch);
        }
        for patch in normalized_layer.conferences {
            let Some(current) = conferences.get_mut(&patch.id) else {
                return Err(PackImportError::LayerConflict(format!(
                    "layer {} overrides unknown conference {}",
                    layer.manifest.pack_id, patch.id
                )));
            };
            apply_conference_patch(current, &patch);
        }
        for patch in normalized_layer.arenas {
            let Some(current) = arenas.get_mut(&patch.id) else {
                return Err(PackImportError::LayerConflict(format!(
                    "layer {} overrides unknown arena {}",
                    layer.manifest.pack_id, patch.id
                )));
            };
            apply_arena_patch(current, &patch);
        }
        for patch in normalized_layer.rivalries {
            let Some(current) = rivalries.get_mut(&patch.id) else {
                return Err(PackImportError::LayerConflict(format!(
                    "layer {} overrides unknown rivalry {}",
                    layer.manifest.pack_id, patch.id
                )));
            };
            apply_rivalry_patch(current, &patch);
        }
        expected_parent = layer.manifest.pack_id.clone();
    }

    let programs = programs.into_values().collect::<Vec<_>>();
    let conferences = conferences.into_values().collect::<Vec<_>>();
    let arenas = arenas.into_values().collect::<Vec<_>>();
    let mut rivalries = rivalries.into_values().collect::<Vec<_>>();
    for rivalry in &mut rivalries {
        rivalry.program_ids.sort();
    }
    let assets = assets.into_values().collect::<Vec<_>>();
    let mut snapshot = ResolvedPackSnapshot {
        schema_version: crate::RESOLVED_PACK_SCHEMA_VERSION,
        source_layers,
        programs,
        conferences,
        arenas,
        rivalries,
        assets,
        snapshot_hash: String::new(),
    };
    snapshot.snapshot_hash = resolved_snapshot_sha256(&snapshot)?;
    validate_resolved_snapshot(&snapshot)?;
    Ok(snapshot)
}

fn validate_identity_layer_graph(
    base: &BaseDataPack,
    layers: &[IdentityOverrideDataPack],
) -> Result<(), PackImportError> {
    let mut parents = BTreeMap::<&str, Option<&str>>::new();
    parents.insert(base.manifest.pack_id.as_str(), None);
    for layer in layers {
        let pack_id = layer.manifest.pack_id.as_str();
        if parents
            .insert(pack_id, Some(layer.manifest.parent_pack_id.as_str()))
            .is_some()
        {
            return Err(PackImportError::LayerConflict(format!(
                "duplicate pack layer {pack_id}"
            )));
        }
    }
    for (&pack_id, &parent_id) in &parents {
        if let Some(parent_id) = parent_id
            && !parents.contains_key(parent_id)
        {
            return Err(PackImportError::LayerConflict(format!(
                "layer {pack_id} references missing parent {parent_id}"
            )));
        }
    }
    for &start in parents.keys() {
        let mut path = BTreeSet::new();
        let mut current = Some(start);
        while let Some(pack_id) = current {
            if !path.insert(pack_id) {
                return Err(PackImportError::LayerConflict(format!(
                    "identity layer parent cycle detected at {pack_id}"
                )));
            }
            current = parents.get(pack_id).copied().flatten();
        }
    }
    Ok(())
}

pub fn to_universe_snapshot(
    snapshot: &ResolvedPackSnapshot,
    generator_seed: u64,
) -> Result<UniverseSnapshot, PackImportError> {
    validate_resolved_snapshot(snapshot)?;
    let universe = UniverseSnapshot {
        schema_version: UNIVERSE_SCHEMA_VERSION,
        generator_version: UNIVERSE_GENERATOR_VERSION.to_owned(),
        rng_version: RNG_VERSION.to_owned(),
        generator_seed: canonical_seed(generator_seed),
        programs: snapshot
            .programs
            .iter()
            .map(|program| ProgramIdentity {
                id: program.id.clone(),
                location_name: program.location_name.clone(),
                display_name: program.display_name.clone(),
                short_name: program.short_name.clone(),
                conference_id: program.conference_id.clone(),
                arena_id: program.arena_id.clone(),
                primary_color: program.primary_color.clone(),
                secondary_color: program.secondary_color.clone(),
            })
            .collect(),
        conferences: snapshot
            .conferences
            .iter()
            .map(|conference| ConferenceIdentity {
                id: conference.id.clone(),
                display_name: conference.display_name.clone(),
                short_name: conference.short_name.clone(),
            })
            .collect(),
        arenas: snapshot
            .arenas
            .iter()
            .map(|arena| ArenaIdentity {
                id: arena.id.clone(),
                display_name: arena.display_name.clone(),
                location_name: arena.location_name.clone(),
                capacity: arena.capacity,
            })
            .collect(),
        rivalries: snapshot
            .rivalries
            .iter()
            .map(|rivalry| RivalryIdentity {
                id: rivalry.id.clone(),
                display_name: rivalry.display_name.clone(),
                program_ids: rivalry.program_ids.clone(),
            })
            .collect(),
    }
    .canonicalize();
    universe.validate()?;
    Ok(universe)
}

fn build_application_boundary(
    base: &ResolvedPackSnapshot,
    resolved: &ResolvedPackSnapshot,
    metadata: &NonAuthoritativePresentationMetadata,
    hashes: &StarterHashManifest,
) -> Result<PackApplicationBoundary, PackImportError> {
    let authoritative_history = history_boundary(base)?;
    ensure_topology_unchanged(base, resolved)?;
    let changed_program_ids = changed_ids(&base.programs, &resolved.programs, |item| &item.id);
    let changed_conference_ids =
        changed_ids(&base.conferences, &resolved.conferences, |item| &item.id);
    let changed_arena_ids = changed_ids(&base.arenas, &resolved.arenas, |item| &item.id);
    let changed_rivalry_ids = changed_ids(&base.rivalries, &resolved.rivalries, |item| &item.id);
    let layer_pack_ids = resolved
        .source_layers
        .iter()
        .skip(1)
        .map(|layer| layer.pack_id.clone())
        .collect::<Vec<_>>();
    let preview = IdentityApplicationPreview {
        compatible: true,
        stable_ids_preserved: true,
        layer_pack_ids,
        changed_program_ids,
        changed_conference_ids,
        changed_arena_ids,
        changed_rivalry_ids,
        authoritative_history_digest_before: authoritative_history.digest.clone(),
        authoritative_history_digest_after: authoritative_history.digest.clone(),
        presentation_digest_before: base.snapshot_hash.clone(),
        presentation_digest_after: resolved.snapshot_hash.clone(),
    };
    let metadata_hash = canonical_sha256(metadata)?;
    let import_digest = canonical_sha256(&ImportDigestPayload {
        schema_version: crate::PACK_IMPORT_SCHEMA_VERSION,
        base_pack_id: &base.source_layers[0].pack_id,
        base_snapshot_sha256: &base.snapshot_hash,
        identity_layers: resolved
            .source_layers
            .iter()
            .skip(1)
            .map(|layer| ImportDigestLayer {
                pack_id: &layer.pack_id,
                layer_hash: &layer.layer_hash,
            })
            .collect(),
        resolved_snapshot_sha256: &resolved.snapshot_hash,
        authoritative_history_sha256: &authoritative_history.digest,
        metadata_sha256: &metadata_hash,
        assets_sha256: &hashes.assets_sha256,
    })?;

    Ok(PackApplicationBoundary {
        authoritative_universe: to_universe_snapshot(base, metadata.generator_seed)?,
        presentation_universe: to_universe_snapshot(resolved, metadata.generator_seed)?,
        authoritative_history,
        preview,
        import_digest,
    })
}

fn history_boundary(
    snapshot: &ResolvedPackSnapshot,
) -> Result<AuthoritativeHistoryBoundary, PackImportError> {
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
    let payload = HistoryBoundaryPayload {
        schema_version: crate::PACK_IMPORT_SCHEMA_VERSION,
        programs: &programs,
        conference_ids: &conference_ids,
        arena_ids: &arena_ids,
        rivalries: &rivalries,
    };
    let digest = canonical_sha256(&payload)?;
    Ok(AuthoritativeHistoryBoundary {
        schema_version: crate::PACK_IMPORT_SCHEMA_VERSION,
        programs,
        conference_ids,
        arena_ids,
        rivalries,
        digest,
    })
}

fn ensure_topology_unchanged(
    base: &ResolvedPackSnapshot,
    resolved: &ResolvedPackSnapshot,
) -> Result<(), PackImportError> {
    let base_history = history_boundary(base)?;
    let resolved_history = history_boundary(resolved)?;
    if base_history.digest != resolved_history.digest {
        return Err(PackImportError::LayerConflict(
            "identity overrides changed authoritative stable-ID topology".to_owned(),
        ));
    }
    Ok(())
}

fn verify_starter_hashes(
    base: &BaseDataPack,
    identity: &IdentityOverrideDataPack,
    metadata: &NonAuthoritativePresentationMetadata,
    expected: &StarterHashManifest,
    base_snapshot: &ResolvedPackSnapshot,
    resolved_snapshot: &ResolvedPackSnapshot,
) -> Result<(), PackImportError> {
    check_hash(
        "base manifest",
        &expected.base_manifest_sha256,
        canonical_sha256(&base.manifest)?,
    )?;
    check_hash(
        "base layer",
        &expected.base_layer_sha256,
        base_snapshot.source_layers[0].layer_hash.clone(),
    )?;
    check_hash(
        "base snapshot",
        &expected.base_snapshot_sha256,
        base_snapshot.snapshot_hash.clone(),
    )?;
    check_hash(
        "identity manifest",
        &expected.identity_manifest_sha256,
        canonical_sha256(&identity.manifest)?,
    )?;
    check_hash(
        "identity layer",
        &expected.identity_layer_sha256,
        resolved_snapshot
            .source_layers
            .get(1)
            .ok_or_else(|| PackImportError::InvalidPack {
                artifact: "starter bundle",
                message: "identity source layer is missing".to_owned(),
            })?
            .layer_hash
            .clone(),
    )?;
    check_hash(
        "identity snapshot",
        &expected.identity_snapshot_sha256,
        resolved_snapshot.snapshot_hash.clone(),
    )?;
    check_hash(
        "presentation metadata",
        &expected.metadata_sha256,
        canonical_sha256(metadata)?,
    )?;
    check_hash(
        "asset set",
        &expected.assets_sha256,
        asset_set_digest(&resolved_snapshot.assets)?,
    )
}

fn asset_set_digest(assets: &[AssetReference]) -> Result<String, PackImportError> {
    let mut entries = assets
        .iter()
        .map(|asset| AssetDigestEntry {
            path: &asset.path,
            sha256: &asset.sha256,
        })
        .collect::<Vec<_>>();
    entries.sort_by(|left, right| left.path.cmp(right.path));
    canonical_sha256(&entries)
}

fn check_hash(subject: &str, expected: &str, actual: String) -> Result<(), PackImportError> {
    if expected == actual {
        Ok(())
    } else {
        Err(PackImportError::HashMismatch {
            subject: subject.to_owned(),
            expected: expected.to_owned(),
            actual,
        })
    }
}

fn validate_bundle_assets(root: &Path, assets: &[AssetReference]) -> Result<(), PackImportError> {
    let expected_paths = assets
        .iter()
        .map(|asset| asset.path.clone())
        .collect::<BTreeSet<_>>();
    let actual_paths = collect_asset_files(root, &root.join("assets"))?;
    if expected_paths != actual_paths {
        let unexpected = actual_paths
            .difference(&expected_paths)
            .next()
            .cloned()
            .or_else(|| expected_paths.difference(&actual_paths).next().cloned())
            .unwrap_or_else(|| "unknown".to_owned());
        return Err(PackImportError::InvalidPack {
            artifact: "asset bundle",
            message: format!("asset manifest and bundle files differ at {unexpected}"),
        });
    }
    for asset in assets {
        validate_safe_asset_path(&asset.path)?;
        let absolute = root.join(&asset.path);
        reject_relative_symlinks(root, Path::new(&asset.path))?;
        let bytes = fs::read(&absolute).map_err(|source| PackImportError::Io {
            path: absolute.clone(),
            source,
        })?;
        validate_svg_payload(&asset.path, &bytes)?;
        check_hash(
            &format!("asset {}", asset.path),
            &asset.sha256,
            sha256_hex(&bytes),
        )?;
    }
    Ok(())
}

fn collect_asset_files(root: &Path, directory: &Path) -> Result<BTreeSet<String>, PackImportError> {
    let mut files = BTreeSet::new();
    let mut total_bytes = 0_u64;
    collect_asset_files_bounded(root, directory, 0, &mut files, &mut total_bytes)?;
    Ok(files)
}

fn collect_asset_files_bounded(
    root: &Path,
    directory: &Path,
    depth: usize,
    files: &mut BTreeSet<String>,
    total_bytes: &mut u64,
) -> Result<(), PackImportError> {
    if depth > MAX_ASSET_DIRECTORY_DEPTH {
        return Err(PackImportError::InvalidPack {
            artifact: "asset bundle",
            message: format!(
                "{} exceeds the supported directory depth",
                directory.display()
            ),
        });
    }
    let metadata = fs::symlink_metadata(directory).map_err(|source| PackImportError::Io {
        path: directory.to_owned(),
        source,
    })?;
    if metadata.file_type().is_symlink() {
        return Err(PackImportError::Symlink(directory.to_owned()));
    }
    if !metadata.is_dir() {
        return Err(PackImportError::InvalidPack {
            artifact: "asset bundle",
            message: format!("{} is not a directory", directory.display()),
        });
    }
    for entry in fs::read_dir(directory).map_err(|source| PackImportError::Io {
        path: directory.to_owned(),
        source,
    })? {
        let entry = entry.map_err(|source| PackImportError::Io {
            path: directory.to_owned(),
            source,
        })?;
        let path = entry.path();
        let metadata = fs::symlink_metadata(&path).map_err(|source| PackImportError::Io {
            path: path.clone(),
            source,
        })?;
        if metadata.file_type().is_symlink() {
            return Err(PackImportError::Symlink(path));
        }
        if metadata.is_dir() {
            collect_asset_files_bounded(root, &path, depth + 1, files, total_bytes)?;
        } else if metadata.is_file() {
            *total_bytes = total_bytes.saturating_add(metadata.len());
            if files.len() >= MAX_ASSET_FILES || *total_bytes > MAX_TOTAL_ASSET_BYTES {
                return Err(PackImportError::InvalidPack {
                    artifact: "asset bundle",
                    message: "asset file count or total byte size exceeds supported bounds"
                        .to_owned(),
                });
            }
            let relative = path
                .strip_prefix(root)
                .map_err(|_| PackImportError::UnsafeAssetPath {
                    path: path.display().to_string(),
                    reason: "asset escaped bundle root".to_owned(),
                })?
                .to_string_lossy()
                .replace('\\', "/");
            validate_safe_asset_path(&relative)?;
            files.insert(relative);
        } else {
            return Err(PackImportError::InvalidPack {
                artifact: "asset bundle",
                message: format!("{} is not a regular file", path.display()),
            });
        }
    }
    Ok(())
}

#[derive(Clone, Copy)]
enum SchemaLocation {
    TopLevel,
    Manifest,
}

fn read_json_artifact<T: DeserializeOwned>(
    path: &Path,
    artifact: &'static str,
    schema_location: SchemaLocation,
) -> Result<T, PackImportError> {
    let metadata = fs::symlink_metadata(path).map_err(|source| PackImportError::Io {
        path: path.to_owned(),
        source,
    })?;
    if metadata.file_type().is_symlink() {
        return Err(PackImportError::Symlink(path.to_owned()));
    }
    if !metadata.is_file() || metadata.len() > MAX_JSON_ARTIFACT_BYTES {
        return Err(PackImportError::InvalidPack {
            artifact: "JSON artifact",
            message: format!("{} is not a regular file of supported size", path.display()),
        });
    }
    let bytes = fs::read(path).map_err(|source| PackImportError::Io {
        path: path.to_owned(),
        source,
    })?;
    let envelope: Value =
        serde_json::from_slice(&bytes).map_err(|source| PackImportError::Json {
            path: path.to_owned(),
            source,
        })?;
    let schema_value = match schema_location {
        SchemaLocation::TopLevel => envelope.get("schemaVersion"),
        SchemaLocation::Manifest => envelope
            .get("manifest")
            .and_then(|manifest| manifest.get("schemaVersion")),
    };
    let schema_version =
        schema_value
            .and_then(Value::as_u64)
            .ok_or_else(|| PackImportError::InvalidPack {
                artifact,
                message: "schemaVersion must be an unsigned integer".to_owned(),
            })?;
    if schema_version != u64::from(crate::DATA_PACK_SCHEMA_VERSION) {
        return Err(PackImportError::UnsupportedVersion {
            artifact,
            found: schema_version.to_string(),
        });
    }
    serde_json::from_slice(&bytes).map_err(|source| PackImportError::Json {
        path: path.to_owned(),
        source,
    })
}

fn reject_root_symlink(root: &Path) -> Result<(), PackImportError> {
    let metadata = fs::symlink_metadata(root).map_err(|source| PackImportError::Io {
        path: root.to_owned(),
        source,
    })?;
    if metadata.file_type().is_symlink() {
        Err(PackImportError::Symlink(root.to_owned()))
    } else if !metadata.is_dir() {
        Err(PackImportError::InvalidPack {
            artifact: "bundle root",
            message: format!("{} is not a directory", root.display()),
        })
    } else {
        Ok(())
    }
}

fn reject_relative_symlinks(root: &Path, relative: &Path) -> Result<(), PackImportError> {
    let mut current = PathBuf::from(root);
    for component in relative.components() {
        current.push(component.as_os_str());
        let metadata = fs::symlink_metadata(&current).map_err(|source| PackImportError::Io {
            path: current.clone(),
            source,
        })?;
        if metadata.file_type().is_symlink() {
            return Err(PackImportError::Symlink(current));
        }
    }
    Ok(())
}

fn normalize_base_pack(pack: &BaseDataPack) -> BaseDataPack {
    let mut pack = pack.clone();
    pack.programs.sort_by(|left, right| left.id.cmp(&right.id));
    pack.conferences
        .sort_by(|left, right| left.id.cmp(&right.id));
    pack.arenas.sort_by(|left, right| left.id.cmp(&right.id));
    for rivalry in &mut pack.rivalries {
        rivalry.program_ids.sort();
    }
    pack.rivalries.sort_by(|left, right| left.id.cmp(&right.id));
    pack.assets.sort_by(|left, right| left.id.cmp(&right.id));
    pack
}

fn normalize_identity_layer(layer: &IdentityOverrideDataPack) -> IdentityOverrideDataPack {
    let mut layer = layer.clone();
    layer.programs.sort_by(|left, right| left.id.cmp(&right.id));
    layer
        .conferences
        .sort_by(|left, right| left.id.cmp(&right.id));
    layer.arenas.sort_by(|left, right| left.id.cmp(&right.id));
    layer
        .rivalries
        .sort_by(|left, right| left.id.cmp(&right.id));
    layer.assets.sort_by(|left, right| left.id.cmp(&right.id));
    layer
}

fn apply_program_patch(current: &mut PackProgram, patch: &ProgramIdentityOverride) {
    if let Some(value) = &patch.location_name {
        current.location_name.clone_from(value);
    }
    if let Some(value) = &patch.display_name {
        current.display_name.clone_from(value);
    }
    if let Some(value) = &patch.short_name {
        current.short_name.clone_from(value);
    }
    match &patch.nickname {
        NullableField::Missing => {}
        NullableField::Null => current.nickname = None,
        NullableField::Value(value) => current.nickname = Some(value.clone()),
    }
    if let Some(value) = &patch.primary_color {
        current.primary_color.clone_from(value);
    }
    if let Some(value) = &patch.secondary_color {
        current.secondary_color.clone_from(value);
    }
    match &patch.logo_asset_id {
        NullableField::Missing => {}
        NullableField::Null => current.logo_asset_id = None,
        NullableField::Value(value) => current.logo_asset_id = Some(value.clone()),
    }
}

fn apply_conference_patch(current: &mut PackConference, patch: &ConferenceIdentityOverride) {
    if let Some(value) = &patch.display_name {
        current.display_name.clone_from(value);
    }
    if let Some(value) = &patch.short_name {
        current.short_name.clone_from(value);
    }
}

fn apply_arena_patch(current: &mut PackArena, patch: &ArenaIdentityOverride) {
    if let Some(value) = &patch.display_name {
        current.display_name.clone_from(value);
    }
    if let Some(value) = &patch.location_name {
        current.location_name.clone_from(value);
    }
}

fn apply_rivalry_patch(current: &mut PackRivalry, patch: &RivalryIdentityOverride) {
    current.display_name.clone_from(&patch.display_name);
}

fn changed_ids<T, Id: Clone>(before: &[T], after: &[T], id: impl Fn(&T) -> &Id) -> Vec<Id>
where
    T: PartialEq,
{
    before
        .iter()
        .zip(after)
        .filter(|(before, after)| before != after)
        .map(|(_, after)| id(after).clone())
        .collect()
}
