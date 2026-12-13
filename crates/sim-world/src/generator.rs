use rand::{RngCore, SeedableRng};
use rand_chacha::ChaCha8Rng;
use sim_models::{
    ArenaId, ArenaIdentity, ConferenceId, ConferenceIdentity, ProgramId, ProgramIdentity,
    RNG_VERSION, RivalryId, RivalryIdentity, UNIVERSE_GENERATOR_VERSION, UNIVERSE_SCHEMA_VERSION,
    UniverseSnapshot, WorldModelError, canonical_seed,
};

pub const DEFAULT_PROGRAM_COUNT: usize = 364;
pub const DEFAULT_CONFERENCE_COUNT: usize = 28;
const PROGRAMS_PER_CONFERENCE: usize = 13;

const LOCATION_ROOTS: [&str; 28] = [
    "Alder",
    "Amber",
    "Bracken",
    "Cedar",
    "Copper",
    "Dawn",
    "Ember",
    "Fern",
    "Flint",
    "Frost",
    "Granite",
    "Hazel",
    "Iron",
    "Juniper",
    "Laurel",
    "Maple",
    "Moss",
    "Northstar",
    "Oak",
    "Pine",
    "Quartz",
    "River",
    "Silver",
    "Stone",
    "Timber",
    "Willow",
    "Wind",
    "Zephyr",
];

const LOCATION_SUFFIXES: [&str; 13] = [
    "Bay", "Bend", "Crossing", "Falls", "Grove", "Harbor", "Heights", "Junction", "Mesa", "Point",
    "Ridge", "Springs", "Vale",
];

const CONFERENCE_NAMES: [&str; 28] = [
    "Aster Circuit",
    "Beacon Circuit",
    "Briar Circuit",
    "Cobalt Circuit",
    "Drift Circuit",
    "Ember Circuit",
    "Flint Circuit",
    "Forge Circuit",
    "Grove Circuit",
    "Harbor Circuit",
    "Indigo Circuit",
    "Juniper Circuit",
    "Kestrel Circuit",
    "Lantern Circuit",
    "Meridian Circuit",
    "Mosaic Circuit",
    "Nimbus Circuit",
    "Orchard Circuit",
    "Pioneer Circuit",
    "Quartz Circuit",
    "Relay Circuit",
    "Timber Circuit",
    "Umber Circuit",
    "Vantage Circuit",
    "Waypoint Circuit",
    "Willow Circuit",
    "Yonder Circuit",
    "Zephyr Circuit",
];

const COLOR_PAIRS: [(&str, &str); 16] = [
    ("#315E4A", "#D8C48C"),
    ("#7A3F32", "#E4CFA7"),
    ("#284B63", "#B8D8D8"),
    ("#3D5A3A", "#C88A54"),
    ("#473C6B", "#D3C7ED"),
    ("#725A2A", "#E0CA87"),
    ("#2F5B68", "#A8D0D8"),
    ("#6B3D52", "#D7B5C1"),
    ("#3B4968", "#C2CCE3"),
    ("#69553A", "#DBC49F"),
    ("#385E62", "#B6D6D4"),
    ("#68432F", "#D9B28F"),
    ("#4F5F36", "#CED8A4"),
    ("#59446A", "#D1BFDA"),
    ("#36566A", "#B7CDD9"),
    ("#6E4E3A", "#D7B99F"),
];

pub fn generate_fictional_universe(seed: u64) -> Result<UniverseSnapshot, WorldModelError> {
    let mut random = ChaCha8Rng::seed_from_u64(seed);
    let mut locations = LOCATION_ROOTS
        .iter()
        .flat_map(|root| {
            LOCATION_SUFFIXES
                .iter()
                .map(move |suffix| format!("{root} {suffix}"))
        })
        .collect::<Vec<_>>();
    deterministic_shuffle(&mut locations, &mut random);

    let conferences = CONFERENCE_NAMES
        .iter()
        .enumerate()
        .map(|(index, name)| {
            Ok(ConferenceIdentity {
                id: ConferenceId::new(format!("cnf_{:08}", index + 1))?,
                display_name: (*name).to_owned(),
                short_name: name
                    .strip_suffix(" Circuit")
                    .expect("built-in conference suffix")
                    .to_owned(),
            })
        })
        .collect::<Result<Vec<_>, WorldModelError>>()?;

    let mut programs = Vec::with_capacity(DEFAULT_PROGRAM_COUNT);
    let mut arenas = Vec::with_capacity(DEFAULT_PROGRAM_COUNT);
    for (index, location_name) in locations.into_iter().enumerate() {
        let program_id = ProgramId::new(format!("prg_{:08}", index + 1))?;
        let arena_id = ArenaId::new(format!("arn_{:08}", index + 1))?;
        let conference_index = index / PROGRAMS_PER_CONFERENCE;
        let conference_id = conferences
            .get(conference_index)
            .expect("program count matches conference capacity")
            .id
            .clone();
        let color_index = (random.next_u32() as usize) % COLOR_PAIRS.len();
        let (primary_color, secondary_color) = COLOR_PAIRS[color_index];
        let capacity = 4_000 + (random.next_u32() % 281) * 50;

        arenas.push(ArenaIdentity {
            id: arena_id.clone(),
            display_name: format!("{location_name} Fieldhouse"),
            location_name: location_name.clone(),
            capacity,
        });
        programs.push(ProgramIdentity {
            id: program_id,
            location_name: location_name.clone(),
            display_name: location_name.clone(),
            short_name: location_name,
            conference_id,
            arena_id,
            primary_color: primary_color.to_owned(),
            secondary_color: secondary_color.to_owned(),
        });
    }

    let mut rivalries = Vec::with_capacity(DEFAULT_CONFERENCE_COUNT * 6);
    for conference_programs in programs.chunks_exact(PROGRAMS_PER_CONFERENCE) {
        for pair in conference_programs.chunks_exact(2) {
            let left = &pair[0];
            let right = &pair[1];
            rivalries.push(RivalryIdentity {
                id: RivalryId::new(format!("rvl_{:08}", rivalries.len() + 1))?,
                display_name: format!("{} and {} Series", left.location_name, right.location_name),
                program_ids: [left.id.clone(), right.id.clone()],
            });
        }
    }

    let universe = UniverseSnapshot {
        schema_version: UNIVERSE_SCHEMA_VERSION,
        generator_version: UNIVERSE_GENERATOR_VERSION.to_owned(),
        rng_version: RNG_VERSION.to_owned(),
        generator_seed: canonical_seed(seed),
        programs,
        conferences,
        arenas,
        rivalries,
    }
    .canonicalize();
    universe.validate()?;
    Ok(universe)
}

fn deterministic_shuffle<T>(items: &mut [T], random: &mut impl RngCore) {
    for index in (1..items.len()).rev() {
        let swap_index = (random.next_u64() % (index as u64 + 1)) as usize;
        items.swap(index, swap_index);
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::{DEFAULT_CONFERENCE_COUNT, DEFAULT_PROGRAM_COUNT, generate_fictional_universe};

    #[test]
    fn builds_a_full_scale_reference_universe() {
        let universe = generate_fictional_universe(42).expect("generated universe");

        assert_eq!(universe.programs.len(), DEFAULT_PROGRAM_COUNT);
        assert_eq!(universe.conferences.len(), DEFAULT_CONFERENCE_COUNT);
        assert_eq!(universe.arenas.len(), DEFAULT_PROGRAM_COUNT);
        assert_eq!(universe.rivalries.len(), DEFAULT_CONFERENCE_COUNT * 6);
        assert!(
            universe
                .programs
                .iter()
                .all(|program| program.display_name == program.location_name)
        );
        assert_eq!(
            universe
                .programs
                .iter()
                .map(|program| &program.display_name)
                .collect::<BTreeSet<_>>()
                .len(),
            DEFAULT_PROGRAM_COUNT
        );
    }

    #[test]
    fn same_seed_is_exact_and_different_seed_keeps_ids_stable() {
        let first = generate_fictional_universe(8_675_309).expect("first universe");
        let repeated = generate_fictional_universe(8_675_309).expect("repeated universe");
        let different = generate_fictional_universe(8_675_310).expect("different universe");

        assert_eq!(first, repeated);
        assert_ne!(first, different);
        assert_eq!(
            first
                .programs
                .iter()
                .map(|program| &program.id)
                .collect::<Vec<_>>(),
            different
                .programs
                .iter()
                .map(|program| &program.id)
                .collect::<Vec<_>>()
        );
    }

    #[test]
    fn representative_seed_boundaries_are_deterministic_and_valid() {
        for seed in [0, 1, 2, 42, u32::MAX as u64, u64::MAX] {
            let first = generate_fictional_universe(seed).expect("generated universe");
            let second = generate_fictional_universe(seed).expect("repeated universe");

            assert_eq!(first, second);
            first.validate().expect("valid generated universe");
        }
    }

    #[test]
    fn generated_names_avoid_known_reference_branding() {
        let universe = generate_fictional_universe(42).expect("generated universe");
        let prohibited = [
            "Auburn",
            "Alabama",
            "Duke",
            "Georgia",
            "North Carolina",
            "NCAA",
            "SEC",
            "ACC",
            "Big Ten",
            "Big 12",
            "March Madness",
        ];

        for name in universe
            .programs
            .iter()
            .map(|program| &program.display_name)
            .chain(
                universe
                    .conferences
                    .iter()
                    .map(|conference| &conference.display_name),
            )
        {
            assert!(
                prohibited
                    .iter()
                    .all(|term| !name.eq_ignore_ascii_case(term)),
                "generated identity must not use reference branding: {name}"
            );
        }
    }
}
