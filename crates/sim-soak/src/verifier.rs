use rusqlite::Connection;
use serde_json::{Value, json};
use sim_models::{BasketballSnapshot, SeasonSnapshot, SimulateGameResult, WorldSnapshot};
use sim_storage::BackupVerifier;

pub(crate) const SAVE_SCHEMA_VERSION: u32 = sim_world::SAVE_SCHEMA_VERSION;

pub(crate) struct SaveCheckpointVerifier;

impl BackupVerifier for SaveCheckpointVerifier {
    fn verify_schema(
        &self,
        connection: &Connection,
        user_version: u32,
    ) -> std::result::Result<(), String> {
        if user_version != SAVE_SCHEMA_VERSION {
            return Err(format!(
                "expected save user_version {SAVE_SCHEMA_VERSION}, got {user_version}"
            ));
        }
        let mut statement = connection
            .prepare("SELECT version FROM schema_migrations ORDER BY version")
            .map_err(|error| error.to_string())?;
        let versions = statement
            .query_map([], |row| row.get::<_, u32>(0))
            .map_err(|error| error.to_string())?
            .collect::<std::result::Result<Vec<_>, _>>()
            .map_err(|error| error.to_string())?;
        if versions != (1..=SAVE_SCHEMA_VERSION).collect::<Vec<_>>() {
            return Err(format!("migration history is not contiguous: {versions:?}"));
        }
        Ok(())
    }

    fn verify_metadata(&self, connection: &Connection) -> std::result::Result<Value, String> {
        connection
            .query_row(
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
                    Ok(json!({
                        "schema_version": row.get::<_, u32>(0)?,
                        "contract_version": row.get::<_, u16>(1)?,
                        "simulation_version": row.get::<_, String>(2)?,
                        "ruleset_version": row.get::<_, String>(3)?,
                        "rng_version": row.get::<_, String>(4)?,
                        "pack_schema_version": row.get::<_, u16>(5)?,
                        "generated_universe_version": row.get::<_, String>(6)?,
                    }))
                },
            )
            .map_err(|error| error.to_string())
    }

    fn verify_authoritative_digest(
        &self,
        connection: &Connection,
        _metadata: &Value,
    ) -> std::result::Result<String, String> {
        let world_json: String = connection
            .query_row(
                "SELECT payload_json FROM world_state WHERE singleton = 1",
                [],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;
        let basketball_json: String = connection
            .query_row(
                "SELECT payload_json FROM basketball_state WHERE singleton = 1",
                [],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;
        let season_json: String = connection
            .query_row(
                "SELECT payload_json FROM season_state WHERE singleton = 1",
                [],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;
        let world: WorldSnapshot =
            serde_json::from_str(&world_json).map_err(|error| error.to_string())?;
        let basketball: BasketballSnapshot =
            serde_json::from_str(&basketball_json).map_err(|error| error.to_string())?;
        let season: SeasonSnapshot =
            serde_json::from_str(&season_json).map_err(|error| error.to_string())?;
        let world_digest =
            sim_world::authoritative_world_digest(&world).map_err(|error| error.to_string())?;
        let basketball_digest = sim_world::basketball_snapshot_digest(&basketball, &world)
            .map_err(|error| error.to_string())?;
        let season_digest = sim_world::season_snapshot_digest(&season, &world)
            .map_err(|error| error.to_string())?;

        let mut hasher = blake3::Hasher::new();
        update_component(&mut hasher, b"domain", b"cbb-dynasty/soak-checkpoint/v1");
        update_component(&mut hasher, b"world", world_digest.as_bytes());
        update_component(&mut hasher, b"basketball", basketball_digest.as_bytes());
        update_component(&mut hasher, b"season", season_digest.as_bytes());

        let mut statement = connection
            .prepare("SELECT payload_json FROM game_results ORDER BY game_id")
            .map_err(|error| error.to_string())?;
        let payloads = statement
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(|error| error.to_string())?;
        for payload in payloads {
            let payload = payload.map_err(|error| error.to_string())?;
            let result: SimulateGameResult =
                serde_json::from_str(&payload).map_err(|error| error.to_string())?;
            result.validate().map_err(|error| error.to_string())?;
            if !sim_core::verify_authoritative_digest(&result) {
                return Err(format!(
                    "stored game {} has an invalid authoritative digest",
                    result.game_id
                ));
            }
            update_component(
                &mut hasher,
                result.game_id.as_bytes(),
                result.checksum.as_bytes(),
            );
        }
        Ok(hasher.finalize().to_hex().to_string())
    }
}

fn update_component(hasher: &mut blake3::Hasher, label: &[u8], value: &[u8]) {
    hasher.update(&(label.len() as u64).to_le_bytes());
    hasher.update(label);
    hasher.update(&(value.len() as u64).to_le_bytes());
    hasher.update(value);
}
