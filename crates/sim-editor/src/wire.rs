use serde_json::Value;

use crate::{
    AssetObservation, CompatibilityDiagnostic, DiagnosticSeverity, EditorError,
    JsonCompatibilityStatus, PackBundle, PackImport, PackJsonCompatibilityPreview, validate_pack,
};

pub const MAX_PACK_JSON_BYTES: usize = 8 * 1024 * 1024;
pub const MAX_PACK_JSON_DEPTH: usize = 48;
pub const MAX_PACK_JSON_NODES: usize = 250_000;
pub const MAX_PACK_JSON_STRING_BYTES: usize = 1024 * 1024;

/// Inspects untrusted pack JSON without applying it or mutating editor state.
///
/// Future schemas are intentionally inspected only through their envelope so
/// unknown future fields can be reported as incompatible rather than
/// misclassified as malformed current-schema content.
#[must_use]
pub fn preview_pack_json(bytes: &[u8]) -> PackJsonCompatibilityPreview {
    let payload_bytes = u64::try_from(bytes.len()).unwrap_or(u64::MAX);
    if bytes.len() > MAX_PACK_JSON_BYTES {
        return preview(
            JsonCompatibilityStatus::Oversized,
            None,
            None,
            payload_bytes,
            None,
            diagnostic(
                "pack-payload-oversized",
                "Pack JSON exceeds the supported byte limit.",
            ),
        );
    }
    let payload_digest = Some(blake3::hash(bytes).to_hex().to_string());
    let value = match serde_json::from_slice::<Value>(bytes) {
        Ok(value) => value,
        Err(error) => {
            return preview(
                JsonCompatibilityStatus::Invalid,
                None,
                None,
                payload_bytes,
                payload_digest,
                diagnostic(
                    "pack-json-invalid",
                    &format!("Pack JSON is invalid: {error}"),
                ),
            );
        }
    };
    let mut node_count = 0_usize;
    if let Err(message) = inspect_value_bounds(&value, 0, &mut node_count) {
        return preview(
            JsonCompatibilityStatus::Invalid,
            schema_version(&value),
            pack_id(&value),
            payload_bytes,
            payload_digest,
            diagnostic("pack-json-bounds", &message),
        );
    }
    let declared_schema_version = schema_version(&value);
    let pack_id = pack_id(&value);
    let Some(schema_version) = declared_schema_version else {
        return preview(
            JsonCompatibilityStatus::Invalid,
            None,
            pack_id,
            payload_bytes,
            payload_digest,
            diagnostic(
                "pack-schema-missing",
                "manifest.schemaVersion must be an unsigned 16-bit integer.",
            ),
        );
    };
    if schema_version > crate::PACK_SCHEMA_VERSION {
        return preview(
            JsonCompatibilityStatus::FutureSchema,
            Some(schema_version),
            pack_id,
            payload_bytes,
            payload_digest,
            diagnostic(
                "pack-schema-future",
                "This pack uses a newer schema and can only be previewed by this build.",
            ),
        );
    }
    if schema_version < crate::PACK_SCHEMA_VERSION {
        return preview(
            JsonCompatibilityStatus::LegacySchema,
            Some(schema_version),
            pack_id,
            payload_bytes,
            payload_digest,
            diagnostic(
                "pack-schema-legacy",
                "This pack requires an explicit schema migration before import.",
            ),
        );
    }
    if let Err(error) = serde_json::from_value::<PackBundle>(value) {
        return preview(
            JsonCompatibilityStatus::Invalid,
            Some(schema_version),
            pack_id,
            payload_bytes,
            payload_digest,
            diagnostic(
                "pack-schema-shape-invalid",
                &format!("Current-schema pack contains unknown or invalid fields: {error}"),
            ),
        );
    }
    preview(
        JsonCompatibilityStatus::Supported,
        Some(schema_version),
        pack_id,
        payload_bytes,
        payload_digest,
        CompatibilityDiagnostic {
            severity: DiagnosticSeverity::Warning,
            code: "pack-schema-supported".to_owned(),
            message: "Pack schema is supported; content and assets still require validation."
                .to_owned(),
            entity_ids: Vec::new(),
        },
    )
}

pub fn import_pack_json(
    bytes: &[u8],
    observations: &[AssetObservation],
) -> Result<PackImport, EditorError> {
    let compatibility = preview_pack_json(bytes);
    match compatibility.status {
        JsonCompatibilityStatus::Supported => {}
        JsonCompatibilityStatus::FutureSchema | JsonCompatibilityStatus::LegacySchema => {
            return Err(EditorError::UnsupportedSchema(
                compatibility.declared_schema_version.unwrap_or_default(),
            ));
        }
        JsonCompatibilityStatus::Invalid | JsonCompatibilityStatus::Oversized => {
            let message = compatibility
                .diagnostics
                .first()
                .map_or("pack JSON is invalid", |item| item.message.as_str());
            return Err(EditorError::InvalidPack(message.to_owned()));
        }
    }
    let bundle = serde_json::from_slice::<PackBundle>(bytes)
        .map_err(|error| EditorError::Serialization(error.to_string()))?;
    validate_pack(&bundle, observations)?;
    Ok(PackImport {
        bundle,
        observed_assets: observations.to_vec(),
    })
}

fn preview(
    status: JsonCompatibilityStatus,
    declared_schema_version: Option<u16>,
    pack_id: Option<String>,
    payload_bytes: u64,
    payload_digest: Option<String>,
    diagnostic: CompatibilityDiagnostic,
) -> PackJsonCompatibilityPreview {
    PackJsonCompatibilityPreview {
        status,
        declared_schema_version,
        supported_schema_version: crate::PACK_SCHEMA_VERSION,
        pack_id,
        payload_bytes,
        payload_digest,
        diagnostics: vec![diagnostic],
    }
}

fn diagnostic(code: &str, message: &str) -> CompatibilityDiagnostic {
    CompatibilityDiagnostic {
        severity: DiagnosticSeverity::Error,
        code: code.to_owned(),
        message: message.to_owned(),
        entity_ids: Vec::new(),
    }
}

fn schema_version(value: &Value) -> Option<u16> {
    value
        .get("manifest")
        .and_then(|manifest| manifest.get("schemaVersion"))
        .and_then(Value::as_u64)
        .and_then(|version| u16::try_from(version).ok())
}

fn pack_id(value: &Value) -> Option<String> {
    value
        .get("manifest")
        .and_then(|manifest| manifest.get("packId"))
        .and_then(Value::as_str)
        .map(ToOwned::to_owned)
}

fn inspect_value_bounds(value: &Value, depth: usize, node_count: &mut usize) -> Result<(), String> {
    if depth > MAX_PACK_JSON_DEPTH {
        return Err(format!(
            "Pack JSON exceeds the supported nesting depth of {MAX_PACK_JSON_DEPTH}."
        ));
    }
    *node_count = node_count.saturating_add(1);
    if *node_count > MAX_PACK_JSON_NODES {
        return Err(format!(
            "Pack JSON exceeds the supported node count of {MAX_PACK_JSON_NODES}."
        ));
    }
    match value {
        Value::String(value) if value.len() > MAX_PACK_JSON_STRING_BYTES => Err(format!(
            "Pack JSON contains a string larger than {MAX_PACK_JSON_STRING_BYTES} bytes."
        )),
        Value::Array(values) => {
            for value in values {
                inspect_value_bounds(value, depth + 1, node_count)?;
            }
            Ok(())
        }
        Value::Object(values) => {
            for (key, value) in values {
                if key.len() > MAX_PACK_JSON_STRING_BYTES {
                    return Err("Pack JSON contains an oversized object key.".to_owned());
                }
                inspect_value_bounds(value, depth + 1, node_count)?;
            }
            Ok(())
        }
        _ => Ok(()),
    }
}
