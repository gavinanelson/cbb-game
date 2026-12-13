use sim_models::{BasketballModelError, BasketballSnapshot, WorldSnapshot};
use thiserror::Error;

use crate::{WorldStateError, validate_authoritative_world};

const BASKETBALL_DIGEST_DOMAIN: &str = "cbb-dynasty-basketball-v1";
const AUTHORITATIVE_SAVE_DIGEST_DOMAIN: &str = "cbb-dynasty-authoritative-save-v1";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AuthoritativeSaveSnapshot {
    pub world: WorldSnapshot,
    pub basketball: BasketballSnapshot,
    pub authoritative_digest: String,
}

#[derive(Debug, Error)]
pub enum BasketballStateError {
    #[error(transparent)]
    World(#[from] WorldStateError),
    #[error(transparent)]
    Basketball(#[from] BasketballModelError),
    #[error(transparent)]
    Serialization(#[from] serde_json::Error),
}

pub fn basketball_snapshot_digest(
    basketball: &BasketballSnapshot,
    world: &WorldSnapshot,
) -> Result<String, BasketballStateError> {
    validate_basketball_state(basketball, world)?;
    digest(&(BASKETBALL_DIGEST_DOMAIN, basketball))
}

pub fn authoritative_save_digest(
    world: &WorldSnapshot,
    basketball: &BasketballSnapshot,
) -> Result<String, BasketballStateError> {
    validate_basketball_state(basketball, world)?;
    digest(&(AUTHORITATIVE_SAVE_DIGEST_DOMAIN, world, basketball))
}

pub fn create_authoritative_save_snapshot(
    world: WorldSnapshot,
    basketball: BasketballSnapshot,
) -> Result<AuthoritativeSaveSnapshot, BasketballStateError> {
    let authoritative_digest = authoritative_save_digest(&world, &basketball)?;
    Ok(AuthoritativeSaveSnapshot {
        world,
        basketball,
        authoritative_digest,
    })
}

pub fn validate_basketball_state(
    basketball: &BasketballSnapshot,
    world: &WorldSnapshot,
) -> Result<(), BasketballStateError> {
    validate_authoritative_world(world)?;
    basketball.validate(&world.universe, &world.ruleset)?;
    Ok(())
}

pub(crate) fn authoritative_save_digest_from_verified(
    world: &WorldSnapshot,
    basketball: &BasketballSnapshot,
) -> Result<String, BasketballStateError> {
    digest(&(AUTHORITATIVE_SAVE_DIGEST_DOMAIN, world, basketball))
}

fn digest<T: serde::Serialize>(value: &T) -> Result<String, BasketballStateError> {
    let mut hasher = blake3::Hasher::new();
    serde_json::to_writer(&mut hasher, value)?;
    Ok(hasher.finalize().to_hex().to_string())
}

#[cfg(test)]
mod tests {
    use crate::{create_generated_world, generate_basketball_snapshot};

    use super::{
        authoritative_save_digest, basketball_snapshot_digest, create_authoritative_save_snapshot,
    };

    #[test]
    fn basketball_and_combined_digests_are_exact_across_json_round_trips() {
        let world = create_generated_world(42, 2026).expect("world");
        let basketball =
            generate_basketball_snapshot(&world.universe, &world.ruleset, 42).expect("basketball");
        let component_digest =
            basketball_snapshot_digest(&basketball, &world).expect("basketball digest");
        let save = create_authoritative_save_snapshot(world, basketball).expect("save");
        let world_json = serde_json::to_vec(&save.world).expect("world JSON");
        let basketball_json = serde_json::to_vec(&save.basketball).expect("basketball JSON");
        let restored_world = serde_json::from_slice(&world_json).expect("restored world");
        let restored_basketball =
            serde_json::from_slice(&basketball_json).expect("restored basketball");

        assert_eq!(
            basketball_snapshot_digest(&restored_basketball, &restored_world)
                .expect("restored basketball digest"),
            component_digest
        );
        assert_eq!(
            authoritative_save_digest(&restored_world, &restored_basketball)
                .expect("restored save digest"),
            save.authoritative_digest
        );
    }

    #[test]
    fn empty_newcomer_provenance_preserves_legacy_json_and_digest() {
        let world = create_generated_world(7_031, 2026).expect("world");
        let basketball = generate_basketball_snapshot(&world.universe, &world.ruleset, 7_031)
            .expect("basketball");
        assert!(basketball.newcomer_records.is_empty());
        let legacy_json = serde_json::to_vec(&basketball).expect("legacy basketball JSON");
        assert!(
            !legacy_json
                .windows(b"newcomerRecords".len())
                .any(|window| window == b"newcomerRecords"),
            "empty provenance must serialize byte-for-byte like a pre-provenance payload"
        );
        let stored_digest = basketball_snapshot_digest(&basketball, &world).expect("stored digest");
        let restored: sim_models::BasketballSnapshot =
            serde_json::from_slice(&legacy_json).expect("open legacy basketball payload");
        assert!(restored.newcomer_records.is_empty());
        assert_eq!(
            serde_json::to_vec(&restored).expect("reserialized legacy basketball"),
            legacy_json
        );
        assert_eq!(
            basketball_snapshot_digest(&restored, &world).expect("recomputed digest"),
            stored_digest,
            "opening a schema-19 legacy payload must not rewrite its authoritative digest"
        );
    }

    #[test]
    fn authoritative_save_digest_covers_world_and_basketball_changes() {
        let mut world = create_generated_world(42, 2026).expect("world");
        let mut basketball =
            generate_basketball_snapshot(&world.universe, &world.ruleset, 42).expect("basketball");
        let original = authoritative_save_digest(&world, &basketball).expect("original digest");

        basketball.revision += 1;
        let basketball_changed =
            authoritative_save_digest(&world, &basketball).expect("basketball changed");
        assert_ne!(basketball_changed, original);

        basketball.revision -= 1;
        world.revision += 1;
        let world_changed = authoritative_save_digest(&world, &basketball).expect("world changed");
        assert_ne!(world_changed, original);
    }
}
