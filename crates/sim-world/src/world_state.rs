use sim_models::{
    CalendarState, SaveId, WORLD_SCHEMA_VERSION, WorldModelError, WorldSnapshot, canonical_seed,
    default_ruleset_v1, parse_canonical_seed,
};
use thiserror::Error;

use crate::generator::generate_fictional_universe;
use crate::pack_state::{PackStateError, validate_imported_candidate};

#[derive(Debug, Error)]
pub enum WorldStateError {
    #[error(transparent)]
    Model(#[from] WorldModelError),
    #[error(transparent)]
    Serialization(#[from] serde_json::Error),
    #[error("rules snapshot hash does not match the stored rules")]
    RulesHashMismatch,
    #[error("save ID is not derived from the stored seed and generator version")]
    SaveIdentityMismatch,
    #[error(transparent)]
    Pack(#[from] PackStateError),
}

pub fn create_generated_world(
    seed: u64,
    start_season: u16,
) -> Result<WorldSnapshot, WorldStateError> {
    let universe = generate_fictional_universe(seed)?;
    initial_world(seed, universe, default_ruleset_v1(start_season))
}

pub fn create_division_one_world(seed: u64) -> Result<WorldSnapshot, WorldStateError> {
    let mut rules = default_ruleset_v1(2026);
    rules.id =
        sim_models::RulesetId::new(crate::division_one::RULESET).map_err(WorldModelError::from)?;
    rules.roster.maximum_players = 25;
    rules.scheduling.regular_season_games = 32;
    rules.scheduling.conference_games = 20;
    for phase in &mut rules.scheduling.phase_starts {
        phase.start_day = match phase.phase {
            sim_models::SeasonPhase::Conference => 221,
            sim_models::SeasonPhase::ConferenceTournament => 287,
            sim_models::SeasonPhase::NationalPostseason => 295,
            sim_models::SeasonPhase::SeasonArchive => 316,
            _ => phase.start_day,
        };
    }
    initial_world(seed, crate::division_one::universe(seed)?, rules)
}

fn initial_world(
    seed: u64,
    universe: sim_models::UniverseSnapshot,
    ruleset: sim_models::RulesetSnapshot,
) -> Result<WorldSnapshot, WorldStateError> {
    let start_season = ruleset.effective_season;
    let rules_hash = rules_snapshot_hash(&ruleset)?;
    let calendar = CalendarState::new(start_season, &ruleset)?;
    let snapshot = WorldSnapshot {
        schema_version: WORLD_SCHEMA_VERSION,
        save_id: derived_save_id(seed)?,
        save_seed: canonical_seed(seed),
        revision: 0,
        universe,
        ruleset,
        rules_hash,
        calendar,
    };
    validate_authoritative_world(&snapshot)?;
    Ok(snapshot)
}

pub fn create_world_from_imported_pack(
    imported: &sim_packs::ImportedStarterPack,
    start_season: u16,
) -> Result<WorldSnapshot, WorldStateError> {
    let validated = validate_imported_candidate(imported)?;
    let ruleset = default_ruleset_v1(start_season);
    let rules_hash = rules_snapshot_hash(&ruleset)?;
    let calendar = CalendarState::new(start_season, &ruleset)?;
    let snapshot = WorldSnapshot {
        schema_version: WORLD_SCHEMA_VERSION,
        save_id: derived_save_id(validated.generator_seed)?,
        save_seed: canonical_seed(validated.generator_seed),
        revision: 0,
        universe: validated.authoritative_universe,
        ruleset,
        rules_hash,
        calendar,
    };
    validate_authoritative_world(&snapshot)?;
    Ok(snapshot)
}

/// The regular-season snapshot is frozen while the separate postseason
/// journal advances. Its digest anchors every round and the offseason review.
pub fn postseason_checkpoint(world: &WorldSnapshot) -> u16 {
    let calendar = &world.ruleset.scheduling;
    if world.ruleset.id.as_str() == crate::division_one::RULESET
        && let Some(start) = calendar
            .phase_starts
            .iter()
            .find(|p| p.phase == sim_models::SeasonPhase::ConferenceTournament)
    {
        return start.start_day;
    }
    calendar.season_length_days.saturating_sub(1)
}

pub fn rollover_world_to_next_season(
    current: &WorldSnapshot,
) -> Result<WorldSnapshot, WorldStateError> {
    validate_authoritative_world(current)?;
    let next_year = current
        .calendar
        .season_year
        .checked_add(1)
        .ok_or_else(|| WorldModelError::InvalidCalendar("season year overflow".to_owned()))?;
    let mut next = current.clone();
    next.revision = next.revision.checked_add(1).ok_or_else(|| {
        WorldModelError::InvalidWorld("world revision overflow during rollover".to_owned())
    })?;
    next.calendar = CalendarState::new(next_year, &next.ruleset)?;
    validate_authoritative_world(&next)?;
    Ok(next)
}

pub fn rules_snapshot_hash(
    ruleset: &sim_models::RulesetSnapshot,
) -> Result<String, WorldStateError> {
    ruleset.validate()?;
    let mut hasher = blake3::Hasher::new();
    serde_json::to_writer(&mut hasher, ruleset)?;
    Ok(hasher.finalize().to_hex().to_string())
}

pub fn authoritative_world_digest(snapshot: &WorldSnapshot) -> Result<String, WorldStateError> {
    validate_authoritative_world(snapshot)?;
    let mut hasher = blake3::Hasher::new();
    serde_json::to_writer(&mut hasher, snapshot)?;
    Ok(hasher.finalize().to_hex().to_string())
}

pub fn validate_authoritative_world(snapshot: &WorldSnapshot) -> Result<(), WorldStateError> {
    snapshot.validate()?;
    if snapshot.rules_hash != rules_snapshot_hash(&snapshot.ruleset)? {
        return Err(WorldStateError::RulesHashMismatch);
    }
    let seed = parse_canonical_seed(&snapshot.save_seed)?;
    if snapshot.save_id != derived_save_id(seed)? {
        return Err(WorldStateError::SaveIdentityMismatch);
    }
    Ok(())
}

fn derived_save_id(seed: u64) -> Result<SaveId, WorldModelError> {
    let digest = blake3::hash(
        format!(
            "cbb-dynasty|{}|{}",
            sim_models::UNIVERSE_GENERATOR_VERSION,
            canonical_seed(seed)
        )
        .as_bytes(),
    )
    .to_hex()
    .to_string();
    SaveId::new(format!("sav_{}", &digest[..16])).map_err(WorldModelError::from)
}

#[cfg(test)]
mod tests {
    use super::{
        WorldStateError, authoritative_world_digest, create_generated_world, rules_snapshot_hash,
        validate_authoritative_world,
    };

    #[test]
    fn rules_and_world_digests_survive_json_round_trip() {
        let world = create_generated_world(42, 2026).expect("generated world");
        let rules_hash = rules_snapshot_hash(&world.ruleset).expect("rules hash");
        let digest = authoritative_world_digest(&world).expect("world digest");
        let serialized = serde_json::to_vec(&world).expect("serialize world");
        let restored = serde_json::from_slice(&serialized).expect("deserialize world");

        assert_eq!(rules_hash, world.rules_hash);
        assert_eq!(
            authoritative_world_digest(&restored).expect("restored digest"),
            digest
        );
        assert_eq!(restored, world);
    }

    #[test]
    fn changing_rules_without_the_hash_is_rejected() {
        let mut world = create_generated_world(42, 2026).expect("generated world");
        world.ruleset.game.shot_clock_seconds = 35;

        assert!(matches!(
            validate_authoritative_world(&world),
            Err(WorldStateError::RulesHashMismatch)
        ));
    }

    #[test]
    fn changing_the_seed_without_the_save_identity_is_rejected() {
        let mut world = create_generated_world(42, 2026).expect("generated world");
        world.save_seed = "43".to_owned();
        world.universe.generator_seed = "43".to_owned();

        assert!(matches!(
            validate_authoritative_world(&world),
            Err(WorldStateError::SaveIdentityMismatch)
        ));
    }
}
