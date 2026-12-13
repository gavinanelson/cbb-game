use std::collections::{BTreeMap, BTreeSet};
use std::path::{Component, Path};

use sha2::{Digest, Sha256};

use crate::{
    AssetKind, AssetReference, BaseDataPack, DATA_PACK_SCHEMA_VERSION, IdentityOverrideDataPack,
    NonAuthoritativePresentationMetadata, NullableField, PROGRAM_MARK_FAMILIES,
    PROGRAM_MARK_MINIMUM_DISPLAY_PX, PROGRAM_MARK_SYSTEM_VERSION, PROGRAM_MARK_VIEW_BOX, PackArena,
    PackConference, PackImportError, PackProgram, PackRivalry, ResolvedPackSnapshot,
    STARTER_GENERATOR_SEED, STARTER_GENERATOR_VERSION, StarterHashManifest,
    resolved_snapshot_sha256,
};

const MAX_PROGRAMS: usize = 1_000;
const MAX_CONFERENCES: usize = 200;
const MAX_ARENAS: usize = 1_000;
const MAX_RIVALRIES: usize = 2_000;
const MAX_ASSETS: usize = 10_000;
const MAX_SOURCE_LAYERS: usize = 64;
const MAX_ASSET_PATH_COMPONENTS: usize = 18;

struct ManifestFields<'a> {
    schema_version: u16,
    pack_id: &'a str,
    pack_version: &'a str,
    display_name: &'a str,
    author: &'a str,
    description: &'a str,
    compatible_game_version: &'a str,
}

pub fn validate_base_pack(pack: &BaseDataPack) -> Result<(), PackImportError> {
    validate_manifest(
        ManifestFields {
            schema_version: pack.manifest.schema_version,
            pack_id: &pack.manifest.pack_id,
            pack_version: &pack.manifest.pack_version,
            display_name: &pack.manifest.display_name,
            author: &pack.manifest.author,
            description: &pack.manifest.description,
            compatible_game_version: &pack.manifest.compatible_game_version,
        },
        "base pack",
    )?;
    validate_collections(
        &pack.programs,
        &pack.conferences,
        &pack.arenas,
        &pack.rivalries,
        &pack.assets,
        "base pack",
    )
}

pub fn validate_identity_override_pack(
    pack: &IdentityOverrideDataPack,
) -> Result<(), PackImportError> {
    validate_manifest(
        ManifestFields {
            schema_version: pack.manifest.schema_version,
            pack_id: &pack.manifest.pack_id,
            pack_version: &pack.manifest.pack_version,
            display_name: &pack.manifest.display_name,
            author: &pack.manifest.author,
            description: &pack.manifest.description,
            compatible_game_version: &pack.manifest.compatible_game_version,
        },
        "identity override",
    )?;
    validate_pack_id(&pack.manifest.parent_pack_id)?;
    if pack.manifest.parent_pack_id == pack.manifest.pack_id {
        return invalid("identity override", "a layer cannot name itself as parent");
    }
    if pack.programs.len() > MAX_PROGRAMS
        || pack.conferences.len() > MAX_CONFERENCES
        || pack.arenas.len() > MAX_ARENAS
        || pack.rivalries.len() > MAX_RIVALRIES
        || pack.assets.len() > MAX_ASSETS
    {
        return invalid(
            "identity override",
            "identity collections exceed supported bounds",
        );
    }

    ensure_unique(
        pack.programs.iter().map(|item| item.id.as_str()),
        "program",
        "identity override",
    )?;
    ensure_unique(
        pack.conferences.iter().map(|item| item.id.as_str()),
        "conference",
        "identity override",
    )?;
    ensure_unique(
        pack.arenas.iter().map(|item| item.id.as_str()),
        "arena",
        "identity override",
    )?;
    ensure_unique(
        pack.rivalries.iter().map(|item| item.id.as_str()),
        "rivalry",
        "identity override",
    )?;
    ensure_unique(
        pack.assets.iter().map(|item| item.id.as_str()),
        "asset",
        "identity override",
    )?;
    ensure_unique(
        pack.assets.iter().map(|item| item.path.as_str()),
        "asset path",
        "identity override",
    )?;
    for asset in &pack.assets {
        validate_asset_reference(asset)?;
    }

    for patch in &pack.programs {
        if patch.location_name.is_none()
            && patch.display_name.is_none()
            && patch.short_name.is_none()
            && patch.nickname.is_missing()
            && patch.primary_color.is_none()
            && patch.secondary_color.is_none()
            && patch.logo_asset_id.is_missing()
        {
            return invalid(
                "identity override",
                format!("program {} patch changes no identity fields", patch.id),
            );
        }
        if let Some(value) = &patch.location_name {
            validate_text(value, 120, "program location name")?;
        }
        if let Some(value) = &patch.display_name {
            validate_text(value, 120, "program display name")?;
        }
        if let Some(value) = &patch.short_name {
            validate_text(value, 24, "program short name")?;
        }
        if let NullableField::Value(value) = &patch.nickname {
            validate_text(value, 120, "program nickname")?;
        }
        if let Some(value) = &patch.primary_color {
            validate_hex_color(value)?;
        }
        if let Some(value) = &patch.secondary_color {
            validate_hex_color(value)?;
        }
        if let NullableField::Value(value) = &patch.logo_asset_id {
            validate_asset_id(value)?;
        }
    }
    for patch in &pack.conferences {
        if patch.display_name.is_none() && patch.short_name.is_none() {
            return invalid(
                "identity override",
                format!("conference {} patch changes no identity fields", patch.id),
            );
        }
        if let Some(value) = &patch.display_name {
            validate_text(value, 120, "conference display name")?;
        }
        if let Some(value) = &patch.short_name {
            validate_text(value, 24, "conference short name")?;
        }
    }
    for patch in &pack.arenas {
        if patch.display_name.is_none() && patch.location_name.is_none() {
            return invalid(
                "identity override",
                format!("arena {} patch changes no identity fields", patch.id),
            );
        }
        if let Some(value) = &patch.display_name {
            validate_text(value, 120, "arena display name")?;
        }
        if let Some(value) = &patch.location_name {
            validate_text(value, 120, "arena location name")?;
        }
    }
    for patch in &pack.rivalries {
        validate_text(&patch.display_name, 120, "rivalry display name")?;
    }
    Ok(())
}

pub fn validate_resolved_snapshot(snapshot: &ResolvedPackSnapshot) -> Result<(), PackImportError> {
    if snapshot.schema_version != crate::RESOLVED_PACK_SCHEMA_VERSION {
        return Err(PackImportError::UnsupportedVersion {
            artifact: "resolved pack",
            found: snapshot.schema_version.to_string(),
        });
    }
    validate_collections(
        &snapshot.programs,
        &snapshot.conferences,
        &snapshot.arenas,
        &snapshot.rivalries,
        &snapshot.assets,
        "resolved pack",
    )?;
    if snapshot.source_layers.is_empty() || snapshot.source_layers.len() > MAX_SOURCE_LAYERS {
        return invalid(
            "resolved pack",
            "source layer count is outside supported bounds",
        );
    }
    if snapshot.source_layers[0].kind != crate::SourceLayerKind::Base
        || snapshot
            .source_layers
            .iter()
            .skip(1)
            .any(|layer| layer.kind != crate::SourceLayerKind::IdentityOverride)
    {
        return invalid(
            "resolved pack",
            "source layers must begin with one base followed by identity overrides",
        );
    }
    ensure_unique(
        snapshot
            .source_layers
            .iter()
            .map(|layer| layer.pack_id.as_str()),
        "source layer",
        "resolved pack",
    )?;
    for layer in &snapshot.source_layers {
        validate_pack_id(&layer.pack_id)?;
        validate_semver(&layer.pack_version)?;
        validate_hash(&layer.layer_hash, "source layer hash")?;
    }
    validate_hash(&snapshot.snapshot_hash, "resolved snapshot hash")?;
    let actual = resolved_snapshot_sha256(snapshot)?;
    if snapshot.snapshot_hash != actual {
        return Err(PackImportError::HashMismatch {
            subject: "resolved snapshot".to_owned(),
            expected: snapshot.snapshot_hash.clone(),
            actual,
        });
    }
    Ok(())
}

pub fn validate_presentation_metadata(
    metadata: &NonAuthoritativePresentationMetadata,
    base: &BaseDataPack,
) -> Result<(), PackImportError> {
    if metadata.schema_version != crate::PRESENTATION_METADATA_SCHEMA_VERSION
        || metadata.generator_version != STARTER_GENERATOR_VERSION
        || metadata.generator_seed != STARTER_GENERATOR_SEED
    {
        return Err(PackImportError::UnsupportedVersion {
            artifact: "presentation metadata",
            found: format!(
                "{} / {} / {}",
                metadata.schema_version, metadata.generator_version, metadata.generator_seed
            ),
        });
    }
    if metadata.authority != "non-authoritative-generator-metadata" {
        return invalid(
            "presentation metadata",
            "metadata must explicitly declare non-authoritative status",
        );
    }
    if metadata.mark_system.version != PROGRAM_MARK_SYSTEM_VERSION
        || metadata.mark_system.families
            != PROGRAM_MARK_FAMILIES
                .iter()
                .map(ToString::to_string)
                .collect::<Vec<_>>()
        || metadata.mark_system.view_box != PROGRAM_MARK_VIEW_BOX
        || metadata.mark_system.minimum_display_size_px != PROGRAM_MARK_MINIMUM_DISPLAY_PX
        || metadata.mark_system.background_support != ["light", "dark"]
        || metadata.mark_system.validation
            != [
                "dual-contrast-color-pair",
                "minimum-four-unit-strokes",
                "minimum-thirty-two-unit-lettering",
                "bounded-geometry-complexity",
            ]
    {
        return invalid(
            "presentation metadata",
            "program mark-system metadata is unsupported or incomplete",
        );
    }

    ensure_unique(
        metadata.programs.iter().map(|item| item.id.as_str()),
        "program",
        "presentation metadata",
    )?;
    ensure_unique(
        metadata.programs.iter().map(|item| item.slug.as_str()),
        "program slug",
        "presentation metadata",
    )?;
    ensure_unique(
        metadata.programs.iter().map(|item| item.code_mark.as_str()),
        "program code mark",
        "presentation metadata",
    )?;
    ensure_unique(
        metadata.conferences.iter().map(|item| item.id.as_str()),
        "conference",
        "presentation metadata",
    )?;
    ensure_unique(
        metadata.arenas.iter().map(|item| item.id.as_str()),
        "arena",
        "presentation metadata",
    )?;

    let base_programs = base
        .programs
        .iter()
        .map(|item| (&item.id, item))
        .collect::<BTreeMap<_, _>>();
    if metadata.programs.len() != base.programs.len()
        || metadata.conferences.len() != base.conferences.len()
        || metadata.arenas.len() != base.arenas.len()
    {
        return invalid(
            "presentation metadata",
            "metadata must cover every base program, conference, and arena exactly once",
        );
    }
    let rivalry_ids = base
        .rivalries
        .iter()
        .map(|item| &item.id)
        .collect::<BTreeSet<_>>();
    for program in &metadata.programs {
        let Some(base_program) = base_programs.get(&program.id) else {
            return invalid(
                "presentation metadata",
                format!(
                    "program {} is not present in the authoritative base",
                    program.id
                ),
            );
        };
        if program.conference_id != base_program.conference_id
            || program.arena_id != base_program.arena_id
            || !(1..=100).contains(&program.market_score)
            || !(1..=100).contains(&program.prestige_score)
            || !(1..=100).contains(&program.facility_score)
            || program.slug.is_empty()
            || !program
                .slug
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
            || program.code_mark.len() != 2
            || !program
                .code_mark
                .bytes()
                .all(|byte| byte.is_ascii_uppercase())
            || program.mark_monogram.len() != 2
            || !program
                .mark_monogram
                .bytes()
                .all(|byte| byte.is_ascii_uppercase())
            || !PROGRAM_MARK_FAMILIES.contains(&program.mark_family.as_str())
            || program.mark_family != expected_program_mark_family(base_program)
            || program.mark_monogram != expected_program_mark_monogram(&base_program.location_name)
            || program
                .protected_rivalry_ids
                .iter()
                .any(|id| !rivalry_ids.contains(id))
        {
            return invalid(
                "presentation metadata",
                format!("program {} metadata is invalid", program.id),
            );
        }
        validate_text(&program.region, 120, "metadata region")?;
        validate_text(&program.time_zone, 120, "metadata time zone")?;
    }

    let base_conferences = base
        .conferences
        .iter()
        .map(|item| &item.id)
        .collect::<BTreeSet<_>>();
    for conference in &metadata.conferences {
        if !base_conferences.contains(&conference.id) {
            return invalid(
                "presentation metadata",
                format!(
                    "conference {} is not present in the authoritative base",
                    conference.id
                ),
            );
        }
        validate_text(&conference.region, 120, "metadata region")?;
        validate_text(&conference.time_zone, 120, "metadata time zone")?;
    }
    let base_arenas = base
        .arenas
        .iter()
        .map(|item| &item.id)
        .collect::<BTreeSet<_>>();
    let base_program_ids = base_programs.keys().copied().collect::<BTreeSet<_>>();
    for arena in &metadata.arenas {
        if !base_arenas.contains(&arena.id) || !base_program_ids.contains(&arena.owner_program_id) {
            return invalid(
                "presentation metadata",
                format!("arena {} ownership metadata is invalid", arena.id),
            );
        }
    }
    Ok(())
}

fn expected_program_mark_family(program: &PackProgram) -> &'static str {
    let identity_key = format!(
        "{}|{}|{}|{}|{}",
        PROGRAM_MARK_SYSTEM_VERSION,
        program.id.as_str(),
        program.location_name,
        program.primary_color,
        program.secondary_color
    );
    let digest = Sha256::digest(identity_key.as_bytes());
    let index = u32::from_be_bytes([digest[0], digest[1], digest[2], digest[3]]) as usize
        % PROGRAM_MARK_FAMILIES.len();
    PROGRAM_MARK_FAMILIES[index]
}

fn expected_program_mark_monogram(location_name: &str) -> String {
    location_name
        .split_ascii_whitespace()
        .filter_map(|word| word.chars().next())
        .take(2)
        .collect::<String>()
        .to_ascii_uppercase()
}

pub fn validate_hash_manifest(manifest: &StarterHashManifest) -> Result<(), PackImportError> {
    if manifest.schema_version != DATA_PACK_SCHEMA_VERSION
        || manifest.generator_version != STARTER_GENERATOR_VERSION
        || manifest.generator_seed != STARTER_GENERATOR_SEED
    {
        return Err(PackImportError::UnsupportedVersion {
            artifact: "starter hash manifest",
            found: format!(
                "{} / {} / {}",
                manifest.schema_version, manifest.generator_version, manifest.generator_seed
            ),
        });
    }
    for (label, hash) in [
        ("base manifest", &manifest.base_manifest_sha256),
        ("base layer", &manifest.base_layer_sha256),
        ("base snapshot", &manifest.base_snapshot_sha256),
        ("identity manifest", &manifest.identity_manifest_sha256),
        ("identity layer", &manifest.identity_layer_sha256),
        ("identity snapshot", &manifest.identity_snapshot_sha256),
        ("metadata", &manifest.metadata_sha256),
        ("assets", &manifest.assets_sha256),
    ] {
        validate_hash(hash, label)?;
    }
    Ok(())
}

pub fn validate_safe_asset_path(path: &str) -> Result<(), PackImportError> {
    let unsafe_path = |reason: &str| PackImportError::UnsafeAssetPath {
        path: path.to_owned(),
        reason: reason.to_owned(),
    };
    if path.is_empty() || path.len() > 240 || path.chars().any(char::is_control) {
        return Err(unsafe_path(
            "path is empty, too long, or contains control characters",
        ));
    }
    let lowercase = path.to_ascii_lowercase();
    if path.starts_with('/')
        || path.starts_with('\\')
        || path.contains('\\')
        || path.contains(['?', '#', ':'])
        || lowercase.contains("%2e")
        || lowercase.contains("%2f")
        || lowercase.contains("%5c")
    {
        return Err(unsafe_path(
            "path is absolute, encoded, or contains forbidden separators",
        ));
    }
    let parsed = Path::new(path);
    let components = parsed.components().collect::<Vec<_>>();
    if components.len() < 2
        || components.len() > MAX_ASSET_PATH_COMPONENTS
        || components.first() != Some(&Component::Normal("assets".as_ref()))
        || components
            .iter()
            .any(|component| !matches!(component, Component::Normal(_)))
    {
        return Err(unsafe_path(
            "path must contain only normal relative components rooted under assets/",
        ));
    }
    if parsed.extension().and_then(|extension| extension.to_str()) != Some("svg") {
        return Err(unsafe_path("only lowercase .svg assets are supported"));
    }
    Ok(())
}

pub fn validate_svg_payload(path: &str, bytes: &[u8]) -> Result<(), PackImportError> {
    let invalid = |reason: &str| PackImportError::InvalidAssetPayload {
        path: path.to_owned(),
        reason: reason.to_owned(),
    };
    if bytes.is_empty() || bytes.len() > 256 * 1024 {
        return Err(invalid("SVG is empty or exceeds 256 KiB"));
    }
    let text = std::str::from_utf8(bytes).map_err(|_| invalid("SVG is not UTF-8"))?;
    let trimmed = text.trim_start_matches('\u{feff}').trim();
    if !trimmed.starts_with("<svg ") && !trimmed.starts_with("<svg>") {
        return Err(invalid("payload is not an SVG document"));
    }
    if !trimmed.ends_with("</svg>")
        || !trimmed.contains("xmlns=\"http://www.w3.org/2000/svg\"")
        || !trimmed.contains("viewBox=\"0 0 128 128\"")
        || !trimmed.contains("role=\"img\"")
    {
        return Err(invalid(
            "SVG must be a complete accessible 128-by-128 program mark",
        ));
    }
    let lowercase = text.to_ascii_lowercase();
    let lowercase_without_namespace =
        lowercase.replacen("xmlns=\"http://www.w3.org/2000/svg\"", "", 1);
    for token in [
        "<!doctype",
        "<script",
        "<style",
        "<image",
        "<foreignobject",
        "<iframe",
        "<object",
        "<embed",
        "<use",
        "<a ",
        "<!entity",
        "<?xml",
        "<?xml-stylesheet",
        "javascript:",
        "data:",
        "http:",
        "https:",
        "src=",
        "url(",
        "xlink:href",
        "href=",
    ] {
        if lowercase_without_namespace.contains(token) {
            return Err(invalid("SVG contains executable or external content"));
        }
    }
    if contains_svg_event_handler(&lowercase_without_namespace) {
        return Err(invalid("SVG contains an event-handler attribute"));
    }

    let allowed_elements = [
        "svg", "title", "desc", "circle", "rect", "path", "polygon", "text",
    ];
    let mut geometry_elements = 0_usize;
    for segment in text.split('<').skip(1) {
        if segment.starts_with('/') {
            continue;
        }
        let element = segment
            .chars()
            .take_while(|character| character.is_ascii_alphanumeric() || *character == '-')
            .collect::<String>();
        if element.is_empty() || !allowed_elements.contains(&element.as_str()) {
            return Err(invalid("SVG contains unsupported geometry"));
        }
        if !matches!(element.as_str(), "svg" | "title" | "desc") {
            geometry_elements += 1;
        }
    }
    if !(3..=14).contains(&geometry_elements) {
        return Err(invalid("SVG geometry is too sparse or too complex"));
    }

    let ids = svg_attribute_values(text, "id");
    if ids.len() < 3 || ids.iter().collect::<BTreeSet<_>>().len() != ids.len() {
        return Err(invalid(
            "SVG must use unique root, title, and description IDs",
        ));
    }
    let labelled_by = svg_attribute_values(text, "aria-labelledby");
    let Some(labelled_by) = labelled_by.first() else {
        return Err(invalid("SVG title and description are not linked"));
    };
    let label_ids = labelled_by.split_ascii_whitespace().collect::<Vec<_>>();
    if label_ids.len() != 2
        || label_ids
            .iter()
            .any(|id| !ids.iter().any(|value| value == id))
    {
        return Err(invalid("SVG title and description are not linked"));
    }
    let title = svg_element_text(text, "title")
        .ok_or_else(|| invalid("SVG needs a non-empty title and description"))?;
    let description = svg_element_text(text, "desc")
        .ok_or_else(|| invalid("SVG needs a non-empty title and description"))?;
    if title.trim().len() < 8
        || description.trim().len() < 24
        || format!("{title} {description}")
            .to_ascii_lowercase()
            .contains(concat!("place", "holder"))
    {
        return Err(invalid(
            "SVG needs meaningful production title and description text",
        ));
    }

    let families = svg_attribute_values(text, "data-mark-family");
    if families.len() != 1 || !PROGRAM_MARK_FAMILIES.contains(&families[0].as_str()) {
        return Err(invalid("SVG declares an unknown program-mark family"));
    }
    if svg_attribute_values(text, "data-min-display-size") != ["24"] {
        return Err(invalid("SVG minimum display-size contract is missing"));
    }

    let mut colors = svg_attribute_values(text, "fill")
        .into_iter()
        .chain(svg_attribute_values(text, "stroke"))
        .filter(|value| value.starts_with('#'))
        .collect::<BTreeSet<_>>();
    if colors.len() != 2
        || colors
            .iter()
            .any(|color| !is_uppercase_hex_color(color.as_str()))
    {
        return Err(invalid(
            "SVG must use exactly two uppercase hexadecimal program colors",
        ));
    }
    let light = colors.pop_last().expect("two colors");
    let dark = colors.pop_first().expect("two colors");
    let (light, dark) = if relative_luminance(&light) >= relative_luminance(&dark) {
        (light, dark)
    } else {
        (dark, light)
    };
    if contrast_ratio(&light, &dark) < 4.5
        || contrast_ratio(&dark, "#FFFFFF") < 4.5
        || contrast_ratio(&light, "#050B12") < 4.5
    {
        return Err(invalid(
            "SVG colors do not separate from each other and light/dark surfaces",
        ));
    }

    let stroke_widths = svg_attribute_values(text, "stroke-width");
    if stroke_widths.is_empty()
        || stroke_widths
            .iter()
            .any(|value| value.parse::<f64>().map_or(true, |width| width < 4.0))
    {
        return Err(invalid("SVG strokes are too fine for small-size use"));
    }
    let font_sizes = svg_attribute_values(text, "font-size");
    if font_sizes.is_empty()
        || font_sizes
            .iter()
            .any(|value| value.parse::<f64>().map_or(true, |size| size < 32.0))
    {
        return Err(invalid(
            "SVG lettering is too small for the construction grid",
        ));
    }
    Ok(())
}

fn svg_attribute_values(text: &str, attribute: &str) -> Vec<String> {
    let pattern = format!("{attribute}=\"");
    let mut values = Vec::new();
    let mut remaining = text;
    while let Some(index) = remaining.find(&pattern) {
        let boundary_valid = index == 0
            || remaining[..index]
                .chars()
                .next_back()
                .is_some_and(|character| character.is_ascii_whitespace() || character == '<');
        let value_start = index + pattern.len();
        if boundary_valid && let Some(value_end) = remaining[value_start..].find('"') {
            values.push(remaining[value_start..value_start + value_end].to_owned());
        }
        remaining = &remaining[value_start..];
    }
    values
}

fn contains_svg_event_handler(text: &str) -> bool {
    let bytes = text.as_bytes();
    for index in 0..bytes.len().saturating_sub(3) {
        if !bytes[index].is_ascii_whitespace()
            || bytes[index + 1] != b'o'
            || bytes[index + 2] != b'n'
        {
            continue;
        }
        let mut cursor = index + 3;
        while cursor < bytes.len()
            && (bytes[cursor].is_ascii_alphanumeric() || bytes[cursor] == b'-')
        {
            cursor += 1;
        }
        if cursor == index + 3 {
            continue;
        }
        while cursor < bytes.len() && bytes[cursor].is_ascii_whitespace() {
            cursor += 1;
        }
        if bytes.get(cursor) == Some(&b'=') {
            return true;
        }
    }
    false
}

fn svg_element_text<'a>(text: &'a str, element: &str) -> Option<&'a str> {
    let open_start = text.find(&format!("<{element} "))?;
    let content_start = text[open_start..].find('>')? + open_start + 1;
    let content_end = text[content_start..].find(&format!("</{element}>"))? + content_start;
    Some(&text[content_start..content_end])
}

fn is_uppercase_hex_color(value: &str) -> bool {
    value.len() == 7
        && value.starts_with('#')
        && value[1..]
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'A'..=b'F').contains(&byte))
}

fn relative_luminance(value: &str) -> f64 {
    let channel = |start: usize| {
        let component = u8::from_str_radix(&value[start..start + 2], 16)
            .expect("validated hexadecimal color") as f64
            / 255.0;
        if component <= 0.040_45 {
            component / 12.92
        } else {
            ((component + 0.055) / 1.055).powf(2.4)
        }
    };
    0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}

fn contrast_ratio(left: &str, right: &str) -> f64 {
    let (brighter, darker) = {
        let left = relative_luminance(left);
        let right = relative_luminance(right);
        if left >= right {
            (left, right)
        } else {
            (right, left)
        }
    };
    (brighter + 0.05) / (darker + 0.05)
}

fn validate_collections(
    programs: &[PackProgram],
    conferences: &[PackConference],
    arenas: &[PackArena],
    rivalries: &[PackRivalry],
    assets: &[AssetReference],
    artifact: &'static str,
) -> Result<(), PackImportError> {
    if !(2..=MAX_PROGRAMS).contains(&programs.len())
        || !(1..=MAX_CONFERENCES).contains(&conferences.len())
        || !(1..=MAX_ARENAS).contains(&arenas.len())
        || rivalries.len() > MAX_RIVALRIES
        || assets.len() > MAX_ASSETS
    {
        return invalid(
            artifact,
            "entity or asset collections exceed supported bounds",
        );
    }
    ensure_unique(
        programs.iter().map(|item| item.id.as_str()),
        "program",
        artifact,
    )?;
    ensure_unique(
        conferences.iter().map(|item| item.id.as_str()),
        "conference",
        artifact,
    )?;
    ensure_unique(
        arenas.iter().map(|item| item.id.as_str()),
        "arena",
        artifact,
    )?;
    ensure_unique(
        rivalries.iter().map(|item| item.id.as_str()),
        "rivalry",
        artifact,
    )?;
    ensure_unique(
        assets.iter().map(|item| item.id.as_str()),
        "asset",
        artifact,
    )?;
    ensure_unique(
        assets.iter().map(|item| item.path.as_str()),
        "asset path",
        artifact,
    )?;

    let conference_ids = conferences
        .iter()
        .map(|item| &item.id)
        .collect::<BTreeSet<_>>();
    let arena_ids = arenas.iter().map(|item| &item.id).collect::<BTreeSet<_>>();
    let program_ids = programs
        .iter()
        .map(|item| &item.id)
        .collect::<BTreeSet<_>>();
    let assets_by_id = assets
        .iter()
        .map(|item| (item.id.as_str(), item))
        .collect::<BTreeMap<_, _>>();
    for conference in conferences {
        validate_text(&conference.display_name, 120, "conference display name")?;
        validate_text(&conference.short_name, 24, "conference short name")?;
    }
    for arena in arenas {
        validate_text(&arena.display_name, 120, "arena display name")?;
        validate_text(&arena.location_name, 120, "arena location name")?;
        if !(100..=150_000).contains(&arena.capacity) {
            return invalid(artifact, format!("arena {} capacity is invalid", arena.id));
        }
    }
    for asset in assets {
        validate_asset_reference(asset)?;
    }
    for program in programs {
        validate_text(&program.location_name, 120, "program location name")?;
        validate_text(&program.display_name, 120, "program display name")?;
        validate_text(&program.short_name, 24, "program short name")?;
        if let Some(nickname) = &program.nickname {
            validate_text(nickname, 120, "program nickname")?;
        }
        validate_hex_color(&program.primary_color)?;
        validate_hex_color(&program.secondary_color)?;
        if !conference_ids.contains(&program.conference_id) {
            return invalid(
                artifact,
                format!(
                    "program {} references unknown conference {}",
                    program.id, program.conference_id
                ),
            );
        }
        if !arena_ids.contains(&program.arena_id) {
            return invalid(
                artifact,
                format!(
                    "program {} references unknown arena {}",
                    program.id, program.arena_id
                ),
            );
        }
        if let Some(asset_id) = &program.logo_asset_id {
            let Some(asset) = assets_by_id.get(asset_id.as_str()) else {
                return invalid(
                    artifact,
                    format!(
                        "program {} references unknown logo asset {asset_id}",
                        program.id
                    ),
                );
            };
            if asset.kind != AssetKind::Logo {
                return invalid(
                    artifact,
                    format!("program {} logo asset is not a logo", program.id),
                );
            }
        }
    }

    let mut rivalry_pairs = BTreeSet::new();
    for rivalry in rivalries {
        validate_text(&rivalry.display_name, 120, "rivalry display name")?;
        if rivalry.program_ids[0] == rivalry.program_ids[1]
            || rivalry
                .program_ids
                .iter()
                .any(|id| !program_ids.contains(id))
        {
            return invalid(
                artifact,
                format!("rivalry {} has invalid program references", rivalry.id),
            );
        }
        let mut pair = rivalry.program_ids.clone();
        pair.sort();
        if !rivalry_pairs.insert(pair) {
            return invalid(artifact, "duplicate rivalry pair");
        }
    }
    Ok(())
}

fn validate_asset_reference(asset: &AssetReference) -> Result<(), PackImportError> {
    if asset.kind != AssetKind::Logo {
        return invalid(
            "asset reference",
            "schema version 1 supports only logo assets",
        );
    }
    validate_asset_id(&asset.id)?;
    validate_safe_asset_path(&asset.path)?;
    validate_hash(&asset.sha256, "asset hash")
}

fn validate_manifest(
    fields: ManifestFields<'_>,
    artifact: &'static str,
) -> Result<(), PackImportError> {
    if fields.schema_version != DATA_PACK_SCHEMA_VERSION {
        return Err(PackImportError::UnsupportedVersion {
            artifact,
            found: fields.schema_version.to_string(),
        });
    }
    validate_pack_id(fields.pack_id)?;
    validate_semver(fields.pack_version)?;
    validate_text(fields.display_name, 120, "pack display name")?;
    validate_text(fields.author, 120, "pack author")?;
    validate_text(fields.description, 500, "pack description")?;
    if fields.compatible_game_version.is_empty()
        || fields.compatible_game_version.len() > 120
        || !fields.compatible_game_version.bytes().all(|byte| {
            byte.is_ascii_alphanumeric()
                || matches!(
                    byte,
                    b'*' | b'<' | b'>' | b'=' | b'~' | b'^' | b'|' | b'.' | b'-' | b' '
                )
        })
    {
        return invalid(artifact, "compatible game version range is invalid");
    }
    Ok(())
}

fn validate_pack_id(value: &str) -> Result<(), PackImportError> {
    let valid = value.len() <= 80
        && value.strip_prefix("pack-").is_some_and(|suffix| {
            !suffix.is_empty()
                && suffix.split('-').all(|token| {
                    !token.is_empty()
                        && token
                            .bytes()
                            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
                })
        });
    if valid {
        Ok(())
    } else {
        invalid("manifest", format!("invalid pack ID {value}"))
    }
}

fn validate_asset_id(value: &str) -> Result<(), PackImportError> {
    let valid = value.strip_prefix("ast_").is_some_and(|suffix| {
        (8..=32).contains(&suffix.len())
            && suffix
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
    });
    if valid {
        Ok(())
    } else {
        invalid("asset", format!("invalid stable asset ID {value}"))
    }
}

fn validate_semver(value: &str) -> Result<(), PackImportError> {
    let core = value.split_once('-').map_or(value, |(core, _)| core);
    let parts = core.split('.').collect::<Vec<_>>();
    let valid = parts.len() == 3
        && parts.iter().all(|part| {
            !part.is_empty()
                && part.bytes().all(|byte| byte.is_ascii_digit())
                && (part == &"0" || !part.starts_with('0'))
        })
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-'));
    if valid {
        Ok(())
    } else {
        invalid("manifest", format!("invalid semantic version {value}"))
    }
}

fn validate_text(value: &str, max_chars: usize, label: &str) -> Result<(), PackImportError> {
    if value.is_empty()
        || value.trim() != value
        || value.chars().count() > max_chars
        || value.chars().any(char::is_control)
    {
        invalid(
            "identity",
            format!("{label} is empty, untrimmed, too long, or contains controls"),
        )
    } else {
        Ok(())
    }
}

fn validate_hex_color(value: &str) -> Result<(), PackImportError> {
    if value.len() == 7
        && value.starts_with('#')
        && value[1..].bytes().all(|byte| byte.is_ascii_hexdigit())
    {
        Ok(())
    } else {
        invalid(
            "identity",
            format!("{value} is not a six-digit hexadecimal color"),
        )
    }
}

fn validate_hash(value: &str, label: &str) -> Result<(), PackImportError> {
    if value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
    {
        Ok(())
    } else {
        invalid("hash", format!("{label} must be lowercase SHA-256"))
    }
}

fn ensure_unique<'a>(
    values: impl IntoIterator<Item = &'a str>,
    entity: &str,
    artifact: &'static str,
) -> Result<(), PackImportError> {
    let mut seen = BTreeSet::new();
    for value in values {
        if !seen.insert(value) {
            return invalid(artifact, format!("duplicate {entity} {value}"));
        }
    }
    Ok(())
}

fn invalid<T>(artifact: &'static str, message: impl Into<String>) -> Result<T, PackImportError> {
    Err(PackImportError::InvalidPack {
        artifact,
        message: message.into(),
    })
}
