use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};

use crate::{
    AssetReference, PackArena, PackConference, PackImportError, PackProgram, PackRivalry,
    ResolvedPackSnapshot, ResolvedSourceLayer,
};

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

pub fn canonical_json<T: Serialize>(value: &T) -> Result<String, PackImportError> {
    let value = serde_json::to_value(value)?;
    let mut output = String::new();
    write_canonical_value(&value, &mut output)?;
    Ok(output)
}

pub fn canonical_sha256<T: Serialize>(value: &T) -> Result<String, PackImportError> {
    Ok(sha256_hex(canonical_json(value)?.as_bytes()))
}

/// Recomputes the content digest used to seal a resolved snapshot.
///
/// The stored `snapshot_hash` is deliberately excluded so callers can verify a
/// snapshot received across a trust boundary instead of merely checking that
/// the field looks like a SHA-256 value.
pub fn resolved_snapshot_sha256(
    snapshot: &ResolvedPackSnapshot,
) -> Result<String, PackImportError> {
    let mut programs = snapshot.programs.clone();
    programs.sort_by(|left, right| left.id.cmp(&right.id));
    let mut conferences = snapshot.conferences.clone();
    conferences.sort_by(|left, right| left.id.cmp(&right.id));
    let mut arenas = snapshot.arenas.clone();
    arenas.sort_by(|left, right| left.id.cmp(&right.id));
    let mut rivalries = snapshot.rivalries.clone();
    for rivalry in &mut rivalries {
        rivalry.program_ids.sort();
    }
    rivalries.sort_by(|left, right| left.id.cmp(&right.id));
    let mut assets = snapshot.assets.clone();
    assets.sort_by(|left, right| left.id.cmp(&right.id));
    canonical_sha256(&ResolvedSnapshotPayload {
        schema_version: snapshot.schema_version,
        source_layers: &snapshot.source_layers,
        programs: &programs,
        conferences: &conferences,
        arenas: &arenas,
        rivalries: &rivalries,
        assets: &assets,
    })
}

#[must_use]
pub fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut output = String::with_capacity(64);
    for byte in digest {
        use std::fmt::Write as _;
        write!(&mut output, "{byte:02x}").expect("writing to String cannot fail");
    }
    output
}

fn write_canonical_value(value: &Value, output: &mut String) -> Result<(), PackImportError> {
    match value {
        Value::Null => output.push_str("null"),
        Value::Bool(value) => output.push_str(if *value { "true" } else { "false" }),
        Value::Number(value) => output.push_str(&value.to_string()),
        Value::String(value) => output.push_str(&serde_json::to_string(value)?),
        Value::Array(values) => {
            output.push('[');
            for (index, value) in values.iter().enumerate() {
                if index > 0 {
                    output.push(',');
                }
                write_canonical_value(value, output)?;
            }
            output.push(']');
        }
        Value::Object(values) => {
            output.push('{');
            let mut keys = values.keys().collect::<Vec<_>>();
            keys.sort_unstable();
            for (index, key) in keys.into_iter().enumerate() {
                if index > 0 {
                    output.push(',');
                }
                output.push_str(&serde_json::to_string(key)?);
                output.push(':');
                write_canonical_value(
                    values
                        .get(key)
                        .expect("key originates from the serialized object"),
                    output,
                )?;
            }
            output.push('}');
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::canonical_json;

    #[test]
    fn recursively_sorts_object_keys_without_reordering_arrays() {
        let value = json!({"z": {"b": 2, "a": 1}, "a": [{"z": 1, "a": 2}, 3]});

        assert_eq!(
            canonical_json(&value).expect("canonical JSON"),
            r#"{"a":[{"a":2,"z":1},3],"z":{"a":1,"b":2}}"#
        );
    }
}
