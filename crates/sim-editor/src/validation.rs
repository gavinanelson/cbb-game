use std::collections::{BTreeMap, BTreeSet};

use serde::Serialize;

use crate::{
    AssetDescriptor, AssetObservation, AssetReference, BasePackContent, ConferenceDefinition,
    EditorError, MigrationDeclaration, OverlayPackContent, PackBundle, PackContent, PackKind,
    ProgramDefinition, ProgramPatch, RivalryDefinition,
};

const PACK_HASH_DOMAIN: &str = "cbb-dynasty/editor-pack/v1";
const MIGRATION_HASH_DOMAIN: &str = "cbb-dynasty/editor-migration/v1";
const MAX_ASSET_PATH_COMPONENTS: usize = 18;

pub fn seal_pack(mut bundle: PackBundle) -> Result<PackBundle, EditorError> {
    bundle = canonicalize_pack(bundle);
    bundle.manifest.declared_content_hash.clear();
    bundle.manifest.declared_content_hash = pack_content_hash(&bundle)?;
    Ok(bundle)
}

pub fn validate_pack(
    bundle: &PackBundle,
    observations: &[AssetObservation],
) -> Result<(), EditorError> {
    if bundle.manifest.schema_version != crate::PACK_SCHEMA_VERSION {
        return Err(EditorError::UnsupportedSchema(
            bundle.manifest.schema_version,
        ));
    }
    validate_pack_id(&bundle.manifest.pack_id)?;
    if let Some(parent) = &bundle.manifest.parent_pack_id {
        validate_pack_id(parent)?;
    }
    validate_text(&bundle.manifest.pack_version, "pack version", 40)?;
    validate_text(&bundle.manifest.author, "pack author", 120)?;
    validate_text(&bundle.manifest.attribution, "pack attribution", 500)?;
    if bundle.manifest.compatible_game_versions.is_empty()
        || bundle.manifest.compatible_game_versions.len() > 32
        || bundle.manifest.categories.is_empty()
        || bundle.manifest.categories.len() > 32
    {
        return Err(EditorError::InvalidPack(
            "manifest versions or categories have invalid counts".to_owned(),
        ));
    }
    for version in &bundle.manifest.compatible_game_versions {
        validate_text(version, "compatible game version", 40)?;
    }
    let versions = bundle
        .manifest
        .compatible_game_versions
        .iter()
        .collect::<BTreeSet<_>>();
    if versions.len() != bundle.manifest.compatible_game_versions.len() {
        return Err(EditorError::InvalidPack(
            "manifest contains duplicate compatible game versions".to_owned(),
        ));
    }
    let categories = bundle.manifest.categories.iter().collect::<BTreeSet<_>>();
    if categories.len() != bundle.manifest.categories.len() {
        return Err(EditorError::InvalidPack(
            "manifest contains duplicate categories".to_owned(),
        ));
    }
    match bundle.manifest.kind {
        PackKind::Base
            if !matches!(
                bundle.manifest.layer,
                crate::PackLayer::EngineBaseline | crate::PackLayer::DefaultUniverse
            ) || bundle.manifest.parent_pack_id.is_some() =>
        {
            return Err(EditorError::InvalidPack(
                "base packs require a base layer and no parent".to_owned(),
            ));
        }
        PackKind::Identity
            if bundle.manifest.layer != crate::PackLayer::IdentityHistory
                || bundle.manifest.parent_pack_id.is_none() =>
        {
            return Err(EditorError::InvalidPack(
                "identity packs require the identity-history layer and a parent".to_owned(),
            ));
        }
        PackKind::Override
            if !matches!(
                bundle.manifest.layer,
                crate::PackLayer::RosterCoach | crate::PackLayer::UserOverride
            ) || bundle.manifest.parent_pack_id.is_none() =>
        {
            return Err(EditorError::InvalidPack(
                "override packs require an override layer and a parent".to_owned(),
            ));
        }
        _ => {}
    }
    if bundle.manifest.parent_pack_id.as_deref() == Some(&bundle.manifest.pack_id) {
        return Err(EditorError::InvalidPack(
            "pack cannot declare itself as its parent".to_owned(),
        ));
    }
    validate_assets(&bundle.manifest.assets, observations)?;
    match (&bundle.manifest.kind, &bundle.content) {
        (PackKind::Base, PackContent::Base(content)) => validate_base_content(content)?,
        (PackKind::Identity, PackContent::Overlay(content)) => {
            validate_overlay_content(content, true)?
        }
        (PackKind::Override, PackContent::Overlay(content)) => {
            validate_overlay_content(content, false)?
        }
        _ => {
            return Err(EditorError::InvalidPack(
                "pack kind does not match its content envelope".to_owned(),
            ));
        }
    }
    validate_asset_references(bundle)?;
    let expected_hash = pack_content_hash(bundle)?;
    if !valid_hash(&bundle.manifest.declared_content_hash)
        || bundle.manifest.declared_content_hash != expected_hash
    {
        return Err(EditorError::HashMismatch(format!(
            "declared {} does not match canonical {expected_hash}",
            bundle.manifest.declared_content_hash
        )));
    }
    Ok(())
}

pub fn pack_content_hash(bundle: &PackBundle) -> Result<String, EditorError> {
    let canonical = canonicalize_pack(bundle.clone());
    digest(&(
        PACK_HASH_DOMAIN,
        canonical.manifest.schema_version,
        &canonical.manifest.pack_id,
        &canonical.manifest.pack_version,
        canonical.manifest.kind,
        canonical.manifest.layer,
        &canonical.manifest.compatible_game_versions,
        &canonical.manifest.parent_pack_id,
        &canonical.manifest.author,
        &canonical.manifest.attribution,
        &canonical.manifest.categories,
        &canonical.manifest.assets,
        &canonical.content,
    ))
}

pub fn canonical_pack_json(bundle: &PackBundle) -> Result<String, EditorError> {
    serde_json::to_string(&canonicalize_pack(bundle.clone()))
        .map_err(|error| EditorError::Serialization(error.to_string()))
}

#[must_use]
pub fn canonicalize_pack(mut bundle: PackBundle) -> PackBundle {
    bundle.manifest.compatible_game_versions.sort();
    bundle.manifest.compatible_game_versions.dedup();
    bundle.manifest.categories.sort();
    bundle.manifest.assets.sort_by(|left, right| {
        left.relative_path
            .cmp(&right.relative_path)
            .then_with(|| left.content_hash.cmp(&right.content_hash))
    });
    match &mut bundle.content {
        PackContent::Base(content) => canonicalize_base(content),
        PackContent::Overlay(content) => canonicalize_overlay(content),
    }
    bundle
}

pub fn seal_migration(
    mut migration: MigrationDeclaration,
) -> Result<MigrationDeclaration, EditorError> {
    migration.allowed_change_kinds.sort();
    migration.allowed_change_kinds.dedup();
    migration.declaration_digest.clear();
    migration.declaration_digest = migration_digest(&migration)?;
    Ok(migration)
}

pub fn validate_migration(migration: &MigrationDeclaration) -> Result<(), EditorError> {
    validate_text(&migration.migration_id, "migration ID", 128)?;
    validate_pack_id(&migration.to_pack_id)?;
    if !valid_hash(&migration.from_state_digest)
        || !valid_hash(&migration.implementation_digest)
        || migration.allowed_change_kinds.is_empty()
        || migration.allowed_change_kinds.len() > 16
        || migration.declaration_digest != migration_digest(migration)?
    {
        return Err(EditorError::InvalidPack(
            "migration declaration has invalid digests or change coverage".to_owned(),
        ));
    }
    let unique = migration
        .allowed_change_kinds
        .iter()
        .collect::<BTreeSet<_>>();
    if unique.len() != migration.allowed_change_kinds.len() {
        return Err(EditorError::InvalidPack(
            "migration declaration duplicates change kinds".to_owned(),
        ));
    }
    Ok(())
}

pub fn migration_digest(migration: &MigrationDeclaration) -> Result<String, EditorError> {
    let mut change_kinds = migration.allowed_change_kinds.clone();
    change_kinds.sort();
    change_kinds.dedup();
    digest(&(
        MIGRATION_HASH_DOMAIN,
        &migration.migration_id,
        &migration.from_state_digest,
        &migration.to_pack_id,
        &change_kinds,
        migration.preserves_historical_ids,
        &migration.implementation_digest,
    ))
}

pub(crate) fn validate_text(
    value: &str,
    field: &'static str,
    max: usize,
) -> Result<(), EditorError> {
    if value.trim().is_empty()
        || value.trim() != value
        || value.len() > max
        || value.chars().any(char::is_control)
    {
        Err(EditorError::InvalidPack(format!(
            "{field} must contain 1-{max} printable characters"
        )))
    } else {
        Ok(())
    }
}

pub(crate) fn validate_pack_id(value: &str) -> Result<(), EditorError> {
    let Some(suffix) = value.strip_prefix("pck_") else {
        return Err(EditorError::InvalidPack(
            "pack ID must start with pck_".to_owned(),
        ));
    };
    if !(8..=32).contains(&suffix.len())
        || !suffix
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
    {
        return Err(EditorError::InvalidPack(
            "pack ID suffix must be 8-32 lowercase ASCII letters or digits".to_owned(),
        ));
    }
    Ok(())
}

pub(crate) fn valid_hash(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

pub(crate) fn digest(value: &impl Serialize) -> Result<String, EditorError> {
    let bytes =
        serde_json::to_vec(value).map_err(|error| EditorError::Serialization(error.to_string()))?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

fn validate_assets(
    assets: &[AssetDescriptor],
    observations: &[AssetObservation],
) -> Result<(), EditorError> {
    if assets.len() > 10_000 || observations.len() != assets.len() {
        return Err(EditorError::InvalidAsset(
            "asset observations must match the manifest asset count".to_owned(),
        ));
    }
    let expected = assets
        .iter()
        .map(|asset| (asset.relative_path.as_str(), asset))
        .collect::<BTreeMap<_, _>>();
    let observed = observations
        .iter()
        .map(|asset| (asset.relative_path.as_str(), asset))
        .collect::<BTreeMap<_, _>>();
    if expected.len() != assets.len() || observed.len() != observations.len() {
        return Err(EditorError::InvalidAsset(
            "asset paths must be unique".to_owned(),
        ));
    }
    for asset in assets {
        validate_relative_asset_path(&asset.relative_path)?;
        if !valid_hash(&asset.content_hash) {
            return Err(EditorError::InvalidAsset(format!(
                "{} has an invalid hash",
                asset.relative_path
            )));
        }
        let observation = observed.get(asset.relative_path.as_str()).ok_or_else(|| {
            EditorError::InvalidAsset(format!("{} was not observed", asset.relative_path))
        })?;
        validate_relative_asset_path(&observation.relative_path)?;
        if !valid_hash(&observation.observed_hash)
            || observation.observed_hash != asset.content_hash
        {
            return Err(EditorError::HashMismatch(format!(
                "asset {} does not match its manifest hash",
                asset.relative_path
            )));
        }
    }
    Ok(())
}

fn validate_relative_asset_path(path: &str) -> Result<(), EditorError> {
    let components = path.split('/').collect::<Vec<_>>();
    if path.is_empty()
        || path.len() > 240
        || components.len() > MAX_ASSET_PATH_COMPONENTS
        || path.starts_with('/')
        || path.ends_with('/')
        || path.contains('\\')
        || components.iter().any(|component| {
            component.is_empty()
                || *component == "."
                || *component == ".."
                || !component
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-' | b'.'))
        })
    {
        return Err(EditorError::InvalidAsset(format!(
            "{path:?} is not a safe normalized relative asset path"
        )));
    }
    Ok(())
}

fn validate_base_content(content: &BasePackContent) -> Result<(), EditorError> {
    if content.programs.len() < 2
        || content.programs.len() > 1_000
        || content.conferences.is_empty()
        || content.conferences.len() > 200
        || content.arenas.is_empty()
        || content.arenas.len() > 1_000
        || content.rivalries.len() > 2_000
    {
        return Err(EditorError::InvalidPack(
            "base content entity counts are invalid".to_owned(),
        ));
    }
    validate_unique(&content.programs, |item| &item.id, "program")?;
    validate_unique(&content.conferences, |item| &item.id, "conference")?;
    validate_unique(&content.arenas, |item| &item.id, "arena")?;
    validate_unique(&content.rivalries, |item| &item.id, "rivalry")?;
    let conferences = content
        .conferences
        .iter()
        .map(|conference| &conference.id)
        .collect::<BTreeSet<_>>();
    let arenas = content
        .arenas
        .iter()
        .map(|arena| &arena.id)
        .collect::<BTreeSet<_>>();
    let programs = content
        .programs
        .iter()
        .map(|program| &program.id)
        .collect::<BTreeSet<_>>();
    for conference in &content.conferences {
        validate_conference(conference)?;
    }
    for arena in &content.arenas {
        validate_arena(arena)?;
    }
    for program in &content.programs {
        validate_program(program)?;
        if !conferences.contains(&program.conference_id) || !arenas.contains(&program.arena_id) {
            return Err(EditorError::ReferentialIntegrity(format!(
                "program {} references a missing conference or arena",
                program.id
            )));
        }
    }
    for rivalry in &content.rivalries {
        validate_rivalry(rivalry)?;
        if rivalry.program_ids[0] == rivalry.program_ids[1]
            || rivalry
                .program_ids
                .iter()
                .any(|program_id| !programs.contains(program_id))
        {
            return Err(EditorError::ReferentialIntegrity(format!(
                "rivalry {} references invalid programs",
                rivalry.id
            )));
        }
    }
    validate_unique_rivalry_pairs(&content.rivalries)?;
    Ok(())
}

fn validate_overlay_content(
    content: &OverlayPackContent,
    identity_only: bool,
) -> Result<(), EditorError> {
    if content.program_patches.len() > 1_000
        || content.conference_patches.len() > 200
        || content.added_programs.len() > 1_000
        || content.added_conferences.len() > 200
        || content.added_arenas.len() > 1_000
        || content.added_rivalries.len() > 2_000
        || content.removed_program_ids.len() > 1_000
        || content.removed_conference_ids.len() > 200
        || content.removed_arena_ids.len() > 1_000
        || content.removed_rivalry_ids.len() > 2_000
    {
        return Err(EditorError::InvalidPack(
            "overlay content exceeds supported bounds".to_owned(),
        ));
    }
    validate_unique(
        &content.program_patches,
        |item| &item.program_id,
        "program patch",
    )?;
    validate_unique(
        &content.conference_patches,
        |item| &item.conference_id,
        "conference patch",
    )?;
    validate_unique(&content.added_programs, |item| &item.id, "added program")?;
    validate_unique(
        &content.added_conferences,
        |item| &item.id,
        "added conference",
    )?;
    validate_unique(&content.added_arenas, |item| &item.id, "added arena")?;
    validate_unique(&content.added_rivalries, |item| &item.id, "added rivalry")?;
    validate_unique_values(&content.removed_program_ids, "removed program")?;
    validate_unique_values(&content.removed_conference_ids, "removed conference")?;
    validate_unique_values(&content.removed_arena_ids, "removed arena")?;
    validate_unique_values(&content.removed_rivalry_ids, "removed rivalry")?;
    validate_disjoint(
        content
            .program_patches
            .iter()
            .map(|patch| &patch.program_id),
        content.added_programs.iter().map(|program| &program.id),
        "program patch",
        "added program",
    )?;
    validate_disjoint(
        content
            .program_patches
            .iter()
            .map(|patch| &patch.program_id),
        content.removed_program_ids.iter(),
        "program patch",
        "removed program",
    )?;
    validate_disjoint(
        content.added_programs.iter().map(|program| &program.id),
        content.removed_program_ids.iter(),
        "added program",
        "removed program",
    )?;
    validate_disjoint(
        content
            .conference_patches
            .iter()
            .map(|patch| &patch.conference_id),
        content
            .added_conferences
            .iter()
            .map(|conference| &conference.id),
        "conference patch",
        "added conference",
    )?;
    validate_disjoint(
        content
            .conference_patches
            .iter()
            .map(|patch| &patch.conference_id),
        content.removed_conference_ids.iter(),
        "conference patch",
        "removed conference",
    )?;
    validate_disjoint(
        content
            .added_conferences
            .iter()
            .map(|conference| &conference.id),
        content.removed_conference_ids.iter(),
        "added conference",
        "removed conference",
    )?;
    validate_disjoint(
        content.added_arenas.iter().map(|arena| &arena.id),
        content.removed_arena_ids.iter(),
        "added arena",
        "removed arena",
    )?;
    validate_disjoint(
        content.added_rivalries.iter().map(|rivalry| &rivalry.id),
        content.removed_rivalry_ids.iter(),
        "added rivalry",
        "removed rivalry",
    )?;
    if identity_only
        && (!content.added_programs.is_empty()
            || !content.added_conferences.is_empty()
            || !content.added_arenas.is_empty()
            || !content.added_rivalries.is_empty()
            || !content.removed_program_ids.is_empty()
            || !content.removed_conference_ids.is_empty()
            || !content.removed_arena_ids.is_empty()
            || !content.removed_rivalry_ids.is_empty()
            || content
                .program_patches
                .iter()
                .any(|patch| patch.conference_id.is_some() || patch.arena_id.is_some()))
    {
        return Err(EditorError::InvalidPack(
            "identity packs may change display identity, colors, and assets only".to_owned(),
        ));
    }
    for patch in &content.program_patches {
        validate_program_patch(patch)?;
    }
    for patch in &content.conference_patches {
        if patch.display_name.is_none() && patch.short_name.is_none() {
            return Err(EditorError::InvalidPack(format!(
                "conference patch {} changes no fields",
                patch.conference_id
            )));
        }
        if let Some(value) = &patch.display_name {
            validate_text(value, "conference display name", 120)?;
        }
        if let Some(value) = &patch.short_name {
            validate_text(value, "conference short name", 24)?;
        }
    }
    for conference in &content.added_conferences {
        validate_conference(conference)?;
    }
    for arena in &content.added_arenas {
        validate_arena(arena)?;
    }
    for program in &content.added_programs {
        validate_program(program)?;
    }
    for rivalry in &content.added_rivalries {
        validate_rivalry(rivalry)?;
    }
    validate_unique_rivalry_pairs(&content.added_rivalries)?;
    Ok(())
}

fn validate_disjoint<'a, T: Ord + std::fmt::Display + 'a>(
    left: impl IntoIterator<Item = &'a T>,
    right: impl IntoIterator<Item = &'a T>,
    left_label: &'static str,
    right_label: &'static str,
) -> Result<(), EditorError> {
    let left = left.into_iter().collect::<BTreeSet<_>>();
    if let Some(id) = right.into_iter().find(|id| left.contains(id)) {
        return Err(EditorError::InvalidPack(format!(
            "{left_label} and {right_label} operations overlap for {id}"
        )));
    }
    Ok(())
}

fn validate_asset_references(bundle: &PackBundle) -> Result<(), EditorError> {
    let assets = bundle
        .manifest
        .assets
        .iter()
        .map(|asset| (asset.relative_path.as_str(), asset))
        .collect::<BTreeMap<_, _>>();
    for reference in asset_references(bundle) {
        validate_asset_reference(reference)?;
        let Some(asset) = assets.get(reference.relative_path.as_str()) else {
            return Err(EditorError::ReferentialIntegrity(format!(
                "asset reference {} is absent from the manifest",
                reference.relative_path
            )));
        };
        if asset.content_hash != reference.expected_hash {
            return Err(EditorError::ReferentialIntegrity(format!(
                "asset reference {} has a different manifest hash",
                reference.relative_path
            )));
        }
        if asset.kind != crate::AssetKind::Logo {
            return Err(EditorError::ReferentialIntegrity(format!(
                "program logo reference {} does not bind a Logo asset",
                reference.relative_path
            )));
        }
    }
    Ok(())
}

fn asset_references(bundle: &PackBundle) -> Vec<&AssetReference> {
    let mut references = Vec::new();
    match &bundle.content {
        PackContent::Base(content) => {
            references.extend(
                content
                    .programs
                    .iter()
                    .filter_map(|program| program.logo.as_ref()),
            );
        }
        PackContent::Overlay(content) => {
            references.extend(
                content
                    .program_patches
                    .iter()
                    .filter_map(|patch| patch.logo.as_ref())
                    .filter_map(|logo| logo.as_ref()),
            );
            references.extend(
                content
                    .added_programs
                    .iter()
                    .filter_map(|program| program.logo.as_ref()),
            );
        }
    }
    references
}

fn validate_asset_reference(reference: &AssetReference) -> Result<(), EditorError> {
    validate_relative_asset_path(&reference.relative_path)?;
    if !valid_hash(&reference.expected_hash) {
        return Err(EditorError::InvalidAsset(format!(
            "{} has an invalid expected hash",
            reference.relative_path
        )));
    }
    Ok(())
}

fn validate_program(program: &ProgramDefinition) -> Result<(), EditorError> {
    validate_text(&program.location_name, "program location name", 120)?;
    validate_text(&program.display_name, "program display name", 120)?;
    validate_text(&program.short_name, "program short name", 24)?;
    if let Some(nickname) = &program.nickname {
        validate_text(nickname, "program nickname", 80)?;
    }
    validate_color(&program.primary_color)?;
    validate_color(&program.secondary_color)?;
    if let Some(logo) = &program.logo {
        validate_asset_reference(logo)?;
    }
    Ok(())
}

fn validate_program_patch(patch: &ProgramPatch) -> Result<(), EditorError> {
    let changes = [
        patch.location_name.is_some(),
        patch.display_name.is_some(),
        patch.short_name.is_some(),
        patch.nickname.is_some(),
        patch.conference_id.is_some(),
        patch.arena_id.is_some(),
        patch.primary_color.is_some(),
        patch.secondary_color.is_some(),
        patch.logo.is_some(),
    ];
    if !changes.into_iter().any(|change| change) {
        return Err(EditorError::InvalidPack(format!(
            "program patch {} changes no fields",
            patch.program_id
        )));
    }
    for (value, field, max) in [
        (patch.location_name.as_ref(), "program location name", 120),
        (patch.display_name.as_ref(), "program display name", 120),
        (patch.short_name.as_ref(), "program short name", 24),
    ] {
        if let Some(value) = value {
            validate_text(value, field, max)?;
        }
    }
    if let Some(Some(nickname)) = &patch.nickname {
        validate_text(nickname, "program nickname", 80)?;
    }
    if let Some(color) = &patch.primary_color {
        validate_color(color)?;
    }
    if let Some(color) = &patch.secondary_color {
        validate_color(color)?;
    }
    if let Some(Some(logo)) = &patch.logo {
        validate_asset_reference(logo)?;
    }
    Ok(())
}

fn validate_conference(conference: &ConferenceDefinition) -> Result<(), EditorError> {
    validate_text(&conference.display_name, "conference display name", 120)?;
    validate_text(&conference.short_name, "conference short name", 24)
}

fn validate_arena(arena: &crate::ArenaDefinition) -> Result<(), EditorError> {
    validate_text(&arena.display_name, "arena display name", 120)?;
    validate_text(&arena.location_name, "arena location name", 120)?;
    if !(100..=150_000).contains(&arena.capacity) {
        return Err(EditorError::InvalidPack(format!(
            "arena {} has invalid capacity",
            arena.id
        )));
    }
    Ok(())
}

fn validate_rivalry(rivalry: &RivalryDefinition) -> Result<(), EditorError> {
    validate_text(&rivalry.display_name, "rivalry display name", 120)
}

fn validate_unique_rivalry_pairs(rivalries: &[RivalryDefinition]) -> Result<(), EditorError> {
    let mut pairs = BTreeSet::new();
    for rivalry in rivalries {
        let mut pair = rivalry.program_ids.clone();
        pair.sort();
        if !pairs.insert(pair) {
            return Err(EditorError::ReferentialIntegrity(
                "rivalry program pairs must be unique".to_owned(),
            ));
        }
    }
    Ok(())
}

fn validate_color(value: &str) -> Result<(), EditorError> {
    if value.len() == 7
        && value.starts_with('#')
        && value[1..].bytes().all(|byte| byte.is_ascii_hexdigit())
    {
        Ok(())
    } else {
        Err(EditorError::InvalidPack(format!(
            "{value:?} is not a #RRGGBB color"
        )))
    }
}

fn validate_unique<T, K: Ord>(
    values: &[T],
    key: impl Fn(&T) -> &K,
    label: &'static str,
) -> Result<(), EditorError> {
    let unique = values.iter().map(key).collect::<BTreeSet<_>>();
    if unique.len() == values.len() {
        Ok(())
    } else {
        Err(EditorError::InvalidPack(format!(
            "{label} IDs must be unique"
        )))
    }
}

fn validate_unique_values<T: Ord>(values: &[T], label: &'static str) -> Result<(), EditorError> {
    let unique = values.iter().collect::<BTreeSet<_>>();
    if unique.len() == values.len() {
        Ok(())
    } else {
        Err(EditorError::InvalidPack(format!(
            "{label} IDs must be unique"
        )))
    }
}

fn canonicalize_base(content: &mut BasePackContent) {
    content
        .programs
        .sort_by(|left, right| left.id.cmp(&right.id));
    content
        .conferences
        .sort_by(|left, right| left.id.cmp(&right.id));
    content.arenas.sort_by(|left, right| left.id.cmp(&right.id));
    for rivalry in &mut content.rivalries {
        rivalry.program_ids.sort();
    }
    content
        .rivalries
        .sort_by(|left, right| left.id.cmp(&right.id));
}

fn canonicalize_overlay(content: &mut OverlayPackContent) {
    content
        .program_patches
        .sort_by(|left, right| left.program_id.cmp(&right.program_id));
    content
        .conference_patches
        .sort_by(|left, right| left.conference_id.cmp(&right.conference_id));
    content
        .added_programs
        .sort_by(|left, right| left.id.cmp(&right.id));
    content
        .added_conferences
        .sort_by(|left, right| left.id.cmp(&right.id));
    content
        .added_arenas
        .sort_by(|left, right| left.id.cmp(&right.id));
    for rivalry in &mut content.added_rivalries {
        rivalry.program_ids.sort();
    }
    content
        .added_rivalries
        .sort_by(|left, right| left.id.cmp(&right.id));
    content.removed_program_ids.sort();
    content.removed_conference_ids.sort();
    content.removed_arena_ids.sort();
    content.removed_rivalry_ids.sort();
}
