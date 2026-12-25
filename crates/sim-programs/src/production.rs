//! Deterministic construction of program authority from generated save identities.
//!
//! This adapter owns institutional and coach-career state, but it does not copy
//! display identity or settle money. Contract cents are quoted terms; facility,
//! booster, and carousel mutations consume provenance-bound external quotes.

use std::collections::{BTreeMap, BTreeSet};

use sim_models::{
    BasketballSnapshot, Coach, DefensiveSystem, OffensiveSystem, PacePreference, ProgramId,
    SeasonSnapshot, WorldSnapshot,
};
use thiserror::Error;

use crate::engine::{PROJECT_CARRY_FORWARD_PREFIX, production_context_payload_hash};
use crate::{
    AttachedExpectation, CoachAbilities, CoachCareerHistoryEntry, CoachContract,
    CoachContractStatus, CoachProfile, DynastyMode, ExpectationMetric, FacilityCategory,
    FacilityState, PROGRAMS_SCHEMA_VERSION, ProgramHistoryRecord, ProgramInstitution,
    ProgramReputation, ProgramsProductionContext, ProgramsState, ProjectHistoryEntry, UserControl,
};

const PRODUCTION_INITIALIZER_VERSION: &str = "programs-production-v1";

#[derive(Debug, Error)]
pub enum ProductionProgramsError {
    #[error("invalid generated source: {0}")]
    InvalidSource(String),
    #[error("controlled program not found: {0}")]
    ProgramNotFound(String),
    #[error("program has no generated coach: {0}")]
    CoachNotFound(String),
    #[error("incompatible Programs rollover authority: {0}")]
    IncompatibleAuthority(String),
    #[error(transparent)]
    Programs(#[from] crate::ProgramsError),
}

/// Carries validated institutional authority into the next generated season.
///
/// The rollover is deliberately pure: it validates every source witness,
/// clones the prior authority, advances only season-scoped context, and returns
/// a candidate without mutating the prior state. Institutional facilities,
/// projects, evaluations, coaching records, contracts, job security, and
/// history remain authoritative across the boundary.
pub fn rollover_production_programs(
    prior: &ProgramsState,
    next_world: &WorldSnapshot,
    next_basketball: &BasketballSnapshot,
    next_season: &SeasonSnapshot,
) -> Result<ProgramsState, ProductionProgramsError> {
    prior.validate()?;
    next_world
        .validate()
        .map_err(|error| ProductionProgramsError::InvalidSource(error.to_string()))?;
    next_basketball
        .validate(&next_world.universe, &next_world.ruleset)
        .map_err(|error| ProductionProgramsError::InvalidSource(error.to_string()))?;
    next_season
        .validate(&next_world.universe, &next_world.ruleset)
        .map_err(|error| ProductionProgramsError::InvalidSource(error.to_string()))?;

    let prior_context = prior.production_context.as_ref().ok_or_else(|| {
        incompatible("prior authority lacks its authenticated production context")
    })?;
    let next_year = prior
        .season
        .checked_add(1)
        .ok_or_else(|| incompatible("Programs season overflows during rollover"))?;
    if prior_context.initializer_version != PRODUCTION_INITIALIZER_VERSION
        || prior.simulation_version != PRODUCTION_INITIALIZER_VERSION
        || prior_context.source_save_id != next_world.save_id.as_str()
        || prior_context.season_year != prior.season
        || next_world.calendar.season_year != next_year
        || next_world.calendar.day_of_season != 0
        || next_season.season_id != next_world.calendar.season_id
        || next_season.season_year != next_year
        || next_season.current_day != next_world.calendar.day_of_season
        || next_season.revision != 0
        || next_world.revision != prior_context.source_world_revision.saturating_add(1)
        || next_basketball.revision != prior_context.source_basketball_revision.saturating_add(1)
    {
        return Err(incompatible(
            "source save, revision chain, or next-season clock does not continue prior authority",
        ));
    }

    validate_rollover_identities(prior, next_world, next_basketball, next_year)?;

    let mut next = prior.clone();
    next.season = next_year;
    next.day = next_world.calendar.day_of_season;
    // Request receipts are season-scoped idempotency keys. Durable domain
    // histories remain on their owning entities, while old command keys cannot
    // collide with legitimate commands in the new season.
    next.action_receipts.clear();
    for program in next.programs.values_mut() {
        for project in program.projects.values_mut() {
            project.stage_started_day = 0;
            project.history.push(ProjectHistoryEntry {
                sequence: u32::try_from(project.history.len()).map_err(|_| {
                    incompatible("facility project history overflows during rollover")
                })?,
                day: 0,
                stage: project.stage,
                explanation: format!(
                    "{PROJECT_CARRY_FORWARD_PREFIX} {next_year} at stage {:?}.",
                    project.stage
                ),
            });
        }
        program.history.push(ProgramHistoryRecord {
            sequence: u32::try_from(program.history.len())
                .map_err(|_| incompatible("program history overflows during rollover"))?,
            season: next_year,
            day: 0,
            event: "production-authority-carried-forward".to_owned(),
            coach_id: program.head_coach_id.clone(),
            counterparty_program_id: None,
            explanations: vec![
                "Facilities, projects, coaching authority, and institutional history carried into the generated season."
                    .to_owned(),
            ],
        });
    }
    let source_world_digest = source_digest(b"cbb-game/programs-source-world/v1\0", next_world)?;
    let source_basketball_digest =
        source_digest(b"cbb-game/programs-source-basketball/v1\0", next_basketball)?;
    let context = next
        .production_context
        .as_mut()
        .ok_or_else(|| incompatible("candidate authority lost its production context"))?;
    context.source_world_revision = next_world.revision;
    context.source_basketball_revision = next_basketball.revision;
    context.source_world_digest = source_world_digest;
    context.source_basketball_digest = source_basketball_digest;
    context.season_id = next_world.calendar.season_id.to_string();
    context.season_year = next_year;
    context.controlled_program_id = next.control.anchor_program_id.clone();
    context.controlled_coach_id = next.control.user_coach_id.clone();
    context.mode = next.control.mode;
    context.payload_hash = production_context_payload_hash(context);
    next.validate()?;
    Ok(next)
}

fn validate_rollover_identities(
    prior: &ProgramsState,
    next_world: &WorldSnapshot,
    next_basketball: &BasketballSnapshot,
    next_year: u16,
) -> Result<(), ProductionProgramsError> {
    let world_program_ids = next_world
        .universe
        .programs
        .iter()
        .map(|program| program.id.to_string())
        .collect::<BTreeSet<_>>();
    let authority_program_ids = prior.programs.keys().cloned().collect::<BTreeSet<_>>();
    let basketball_coach_ids = next_basketball
        .coaches
        .iter()
        .map(|coach| coach.id.to_string())
        .collect::<BTreeSet<_>>();
    let authority_coach_ids = prior.coaches.keys().cloned().collect::<BTreeSet<_>>();
    if world_program_ids != authority_program_ids {
        return Err(incompatible(
            "next World program identities do not exactly match Programs authority",
        ));
    }
    if basketball_coach_ids != authority_coach_ids
        || prior
            .coach_security
            .keys()
            .cloned()
            .collect::<BTreeSet<_>>()
            != authority_coach_ids
    {
        return Err(incompatible(
            "next Basketball coach identities or job-security authority are incomplete",
        ));
    }
    let rosters = next_basketball
        .rosters
        .iter()
        .map(|roster| (roster.program_id.as_str(), roster.head_coach_id.as_str()))
        .collect::<BTreeMap<_, _>>();
    if rosters.len() != authority_program_ids.len() {
        return Err(incompatible(
            "next Basketball roster identities do not exactly match Programs authority",
        ));
    }
    for (program_id, program) in &prior.programs {
        let coach_id = program.head_coach_id.as_deref().ok_or_else(|| {
            incompatible(format!(
                "program {program_id} has no resolved head coach at rollover"
            ))
        })?;
        let contract_id = program.active_contract_id.as_deref().ok_or_else(|| {
            incompatible(format!(
                "program {program_id} has no active contract at rollover"
            ))
        })?;
        let contract = prior.contracts.get(contract_id).ok_or_else(|| {
            incompatible(format!(
                "program {program_id} references missing active contract {contract_id}"
            ))
        })?;
        let contract_end = contract
            .start_season
            .checked_add(u16::from(contract.term_years))
            .ok_or_else(|| incompatible(format!("contract {contract_id} term overflows")))?;
        if rosters.get(program_id.as_str()).copied() != Some(coach_id)
            || contract.coach_id != coach_id
            || contract.program_id != *program_id
            || contract.status != CoachContractStatus::Active
            || next_year >= contract_end
        {
            return Err(incompatible(format!(
                "program {program_id} coaching assignment or contract is incompatible with the next season"
            )));
        }
    }
    Ok(())
}

fn incompatible(message: impl Into<String>) -> ProductionProgramsError {
    ProductionProgramsError::IncompatibleAuthority(message.into())
}

/// Initializes one institutional record and one active head-coach contract for
/// every generated program.
///
/// Program and Coach Career modes receive identical institutional and coach
/// outcomes. The mode changes only who the user controls and which commands
/// they may authorize.
pub fn initialize_production_programs(
    world: &WorldSnapshot,
    basketball: &BasketballSnapshot,
    controlled_program_id: &ProgramId,
    mode: DynastyMode,
) -> Result<ProgramsState, ProductionProgramsError> {
    world
        .validate()
        .map_err(|error| ProductionProgramsError::InvalidSource(error.to_string()))?;
    basketball
        .validate(&world.universe, &world.ruleset)
        .map_err(|error| ProductionProgramsError::InvalidSource(error.to_string()))?;

    let controlled_program = world
        .universe
        .programs
        .iter()
        .find(|program| &program.id == controlled_program_id)
        .ok_or_else(|| {
            ProductionProgramsError::ProgramNotFound(controlled_program_id.to_string())
        })?;
    let rosters = basketball
        .rosters
        .iter()
        .map(|roster| (roster.program_id.as_str(), roster))
        .collect::<BTreeMap<_, _>>();
    let generated_coaches = basketball
        .coaches
        .iter()
        .map(|coach| (coach.id.as_str(), coach))
        .collect::<BTreeMap<_, _>>();
    let controlled_roster = rosters
        .get(controlled_program.id.as_str())
        .ok_or_else(|| ProductionProgramsError::CoachNotFound(controlled_program_id.to_string()))?;
    let controlled_coach_id =
        (mode == DynastyMode::CoachCareer).then(|| controlled_roster.head_coach_id.to_string());
    let seed = production_seed(world, basketball);
    let source_world_digest = source_digest(b"cbb-game/programs-source-world/v1\0", world)?;
    let source_basketball_digest =
        source_digest(b"cbb-game/programs-source-basketball/v1\0", basketball)?;
    let control = UserControl {
        mode,
        anchor_program_id: controlled_program_id.to_string(),
        user_coach_id: controlled_coach_id.clone(),
    };
    let mut state = ProgramsState::new(
        PRODUCTION_INITIALIZER_VERSION,
        seed,
        world.calendar.season_year,
        world.calendar.day_of_season,
        control,
    )?;
    let mut production_context = ProgramsProductionContext {
        initializer_version: PRODUCTION_INITIALIZER_VERSION.to_owned(),
        source_save_id: world.save_id.to_string(),
        source_world_revision: world.revision,
        source_basketball_revision: basketball.revision,
        source_world_digest,
        source_basketball_digest,
        payload_hash: String::new(),
        season_id: world.calendar.season_id.to_string(),
        season_year: world.calendar.season_year,
        controlled_program_id: controlled_program_id.to_string(),
        controlled_coach_id,
        mode,
    };
    production_context.payload_hash = production_context_payload_hash(&production_context);
    state.production_context = Some(production_context);

    let arena_capacities = world
        .universe
        .arenas
        .iter()
        .map(|arena| (arena.id.as_str(), arena.capacity))
        .collect::<BTreeMap<_, _>>();
    let conferences = world
        .universe
        .conferences
        .iter()
        .map(|conference| (conference.id.as_str(), conference))
        .collect::<BTreeMap<_, _>>();
    let player_overalls = basketball
        .players
        .iter()
        .map(|player| (player.id.as_str(), player.attributes.average()))
        .collect::<BTreeMap<_, _>>();
    for (program_index, program_identity) in world.universe.programs.iter().enumerate() {
        let roster = rosters.get(program_identity.id.as_str()).ok_or_else(|| {
            ProductionProgramsError::CoachNotFound(program_identity.id.to_string())
        })?;
        let generated_coach = generated_coaches
            .get(roster.head_coach_id.as_str())
            .ok_or_else(|| {
                ProductionProgramsError::CoachNotFound(program_identity.id.to_string())
            })?;
        let capacity = arena_capacities
            .get(program_identity.arena_id.as_str())
            .copied()
            .ok_or_else(|| {
                ProductionProgramsError::InvalidSource(format!(
                    "program {} references a missing arena",
                    program_identity.id
                ))
            })?;
        let conference = conferences
            .get(program_identity.conference_id.as_str())
            .copied()
            .ok_or_else(|| {
                ProductionProgramsError::InvalidSource(format!(
                    "program {} references a missing conference",
                    program_identity.id
                ))
            })?;
        let roster_top8_average_x10 = roster_top8_overall_x10(&roster.player_ids, &player_overalls);
        let program_id = program_identity.id.to_string();
        let coach_id = generated_coach.id.to_string();
        let contract_id = format!("program-contract:{coach_id}:{}", world.calendar.season_year);
        let style = coach_style(generated_coach);
        let coach_profile = production_coach(
            generated_coach,
            &program_id,
            &contract_id,
            program_identity.conference_id.as_ref(),
            &style,
            world.calendar.season_year,
        );
        let contract = production_contract(
            &contract_id,
            &coach_profile,
            &program_id,
            world.calendar.season_year,
        );
        let program = production_program(ProductionProgramInput {
            program_id: &program_id,
            region: program_identity.conference_id.as_ref(),
            conference_display_name: &conference.display_name,
            conference_short_name: &conference.short_name,
            style: &style,
            coach_id: &coach_id,
            contract_id: &contract_id,
            roster_top8_average_x10,
            arena_capacity: capacity,
            seed,
            program_index,
            season: world.calendar.season_year,
            day: world.calendar.day_of_season,
        });
        if state.programs.insert(program_id.clone(), program).is_some()
            || state
                .coaches
                .insert(coach_id.clone(), coach_profile)
                .is_some()
            || state
                .contracts
                .insert(contract_id, contract.clone())
                .is_some()
            || state
                .coach_security
                .insert(coach_id, contract.baseline_job_security)
                .is_some()
        {
            return Err(ProductionProgramsError::InvalidSource(
                "generated program, coach, or contract identity is duplicated".to_owned(),
            ));
        }
    }
    state.validate()?;
    Ok(state)
}

struct ProductionProgramInput<'a> {
    program_id: &'a str,
    region: &'a str,
    conference_display_name: &'a str,
    conference_short_name: &'a str,
    style: &'a str,
    coach_id: &'a str,
    contract_id: &'a str,
    roster_top8_average_x10: u16,
    arena_capacity: u32,
    seed: u64,
    program_index: usize,
    season: u16,
    day: u16,
}

fn roster_top8_overall_x10(
    player_ids: &[sim_models::PlayerId],
    player_overalls: &BTreeMap<&str, u8>,
) -> u16 {
    let mut ratings = player_ids
        .iter()
        .filter_map(|player_id| player_overalls.get(player_id.as_str()).copied())
        .collect::<Vec<_>>();
    if ratings.is_empty() {
        return 650;
    }
    ratings.sort_unstable_by(|left, right| right.cmp(left));
    let count = ratings.len().min(8);
    let total = ratings[..count]
        .iter()
        .map(|rating| u32::from(*rating))
        .sum::<u32>();
    u16::try_from((total * 10) / u32::try_from(count).unwrap_or(1)).unwrap_or(650)
}

fn conference_prestige_base(display_name: &str, short_name: &str) -> i32 {
    for candidate in [short_name, display_name] {
        match candidate.trim().to_ascii_lowercase().as_str() {
            "sec"
            | "southeastern"
            | "southeastern conference"
            | "big ten"
            | "big 10"
            | "big 12"
            | "big twelve"
            | "acc"
            | "atlantic coast"
            | "atlantic coast conference"
            | "big east" => return 360,
            "pac-12" | "pac 12" => return 290,
            "wcc"
            | "west coast"
            | "west coast conference"
            | "mountain west"
            | "mwc"
            | "a10"
            | "a-10"
            | "atlantic 10"
            | "american"
            | "aac"
            | "american athletic"
            | "mvc"
            | "missouri valley" => return 275,
            "sun belt"
            | "caa"
            | "coastal athletic"
            | "cusa"
            | "c-usa"
            | "conference usa"
            | "mac"
            | "mid-american"
            | "socon"
            | "southern"
            | "southern conference"
            | "big west"
            | "ivy"
            | "ivy league"
            | "horizon"
            | "horizon league"
            | "summit"
            | "summit league"
            | "wac"
            | "uac"
            | "asun"
            | "atlantic sun" => return 190,
            "america east"
            | "big sky"
            | "big south"
            | "maac"
            | "metro atlantic"
            | "ovc"
            | "ohio valley"
            | "patriot"
            | "patriot league"
            | "southland"
            | "meac"
            | "nec"
            | "northeast"
            | "northeast conference"
            | "swac" => return 120,
            _ => {}
        }
    }
    240
}

fn initial_program_prestige(
    conference_display_name: &str,
    conference_short_name: &str,
    roster_top8_average_x10: u16,
    arena_capacity: u32,
    variation: i32,
) -> u16 {
    let conference_base = conference_prestige_base(conference_display_name, conference_short_name);
    let roster_score = (((i32::from(roster_top8_average_x10) - 525) * 19) / 10).clamp(0, 560);
    let capped_capacity = i32::try_from(arena_capacity.min(25_000)).unwrap_or(25_000);
    let arena_score = ((capped_capacity - 3_000) / 340).clamp(0, 55);
    clamp_score((conference_base + roster_score + arena_score + variation).clamp(150, 965))
}

/// Computes the deterministic initial historical prestige (0..=1000) for every
/// program in `world` before the institutional Programs domain is initialized.
#[must_use]
pub fn initial_program_prestige_map(
    world: &WorldSnapshot,
    basketball: &BasketballSnapshot,
) -> BTreeMap<String, u16> {
    let seed = u64::from_str_radix(
        world
            .save_seed
            .trim_start_matches("0x")
            .trim_start_matches("0X"),
        16,
    )
    .unwrap_or(0);
    let conferences_by_id = world
        .universe
        .conferences
        .iter()
        .map(|conference| (conference.id.as_str(), conference))
        .collect::<BTreeMap<_, _>>();
    let arenas_by_id = world
        .universe
        .arenas
        .iter()
        .map(|arena| (arena.id.as_str(), arena))
        .collect::<BTreeMap<_, _>>();
    let player_overalls = basketball
        .players
        .iter()
        .map(|player| (player.id.as_str(), player.attributes.average()))
        .collect::<BTreeMap<_, _>>();
    let rosters_by_program = basketball
        .rosters
        .iter()
        .map(|roster| (roster.program_id.as_str(), roster.player_ids.as_slice()))
        .collect::<BTreeMap<_, _>>();

    world
        .universe
        .programs
        .iter()
        .enumerate()
        .map(|(program_index, program)| {
            let conference = conferences_by_id.get(program.conference_id.as_str());
            let arena_capacity = arenas_by_id
                .get(program.arena_id.as_str())
                .map_or(7_500, |arena| arena.capacity);
            let roster_top8_average_x10 = rosters_by_program
                .get(program.id.as_str())
                .map_or(650, |player_ids| {
                    roster_top8_overall_x10(player_ids, &player_overalls)
                });
            let variation = stable_variation(seed, program_index, 0);
            let prestige = initial_program_prestige(
                conference.map_or("", |entry| entry.display_name.as_str()),
                conference.map_or("", |entry| entry.short_name.as_str()),
                roster_top8_average_x10,
                arena_capacity,
                variation,
            );
            (program.id.to_string(), prestige)
        })
        .collect()
}

fn production_program(input: ProductionProgramInput<'_>) -> ProgramInstitution {
    let variation = stable_variation(input.seed, input.program_index, 0);
    let prestige = initial_program_prestige(
        input.conference_display_name,
        input.conference_short_name,
        input.roster_top8_average_x10,
        input.arena_capacity,
        variation,
    );
    let donor_confidence = clamp_score(220 + (i32::from(prestige) * 7) / 10 + variation);
    let institutional_reputation =
        clamp_score(250 + (i32::from(prestige) * 7) / 10 + variation / 2);
    let facilities = FacilityCategory::ALL
        .into_iter()
        .enumerate()
        .map(|(category_index, category)| {
            let category_variation =
                stable_variation(input.seed, input.program_index, category_index + 1);
            let level = u8::try_from(
                (1 + i32::from(prestige) / 150 + category_variation.signum()).clamp(1, 7),
            )
            .unwrap_or(3);
            let condition =
                u16::try_from((875 + category_variation * 3).clamp(700, 1_000)).unwrap_or(875);
            (
                category,
                FacilityState {
                    category,
                    level,
                    condition,
                    annual_operating_cost_quote: i64::from(level) * 25_000_000,
                },
            )
        })
        .collect();
    ProgramInstitution {
        schema_version: PROGRAMS_SCHEMA_VERSION,
        id: input.program_id.to_owned(),
        region: input.region.to_owned(),
        preferred_style: input.style.to_owned(),
        head_coach_id: Some(input.coach_id.to_owned()),
        active_contract_id: Some(input.contract_id.to_owned()),
        reputation: ProgramReputation {
            historical_prestige: prestige,
            momentum: i16::try_from(variation * 4).unwrap_or(0),
            donor_confidence,
            institutional_reputation,
            financial_consequence_points: 0,
        },
        facilities,
        projects: BTreeMap::new(),
        facility_maintenance: BTreeMap::new(),
        booster_requests: BTreeMap::new(),
        coach_relationships: BTreeMap::from([(input.coach_id.to_owned(), 600)]),
        external_resource_quotes: Vec::new(),
        season_evaluations: BTreeMap::new(),
        history: vec![ProgramHistoryRecord {
            sequence: 0,
            season: input.season,
            day: input.day,
            event: "production-authority-initialized".to_owned(),
            coach_id: Some(input.coach_id.to_owned()),
            counterparty_program_id: None,
            explanations: vec![
                "Generated program and head-coach identities were linked without copying display identity."
                    .to_owned(),
            ],
        }],
    }
}

fn production_coach(
    coach: &Coach,
    program_id: &str,
    contract_id: &str,
    region: &str,
    style: &str,
    season: u16,
) -> CoachProfile {
    let abilities = CoachAbilities {
        recruiting: coach.attributes.recruiting_relationships.value(),
        evaluation: coach.attributes.talent_evaluation.value(),
        development: coach.attributes.player_development.value(),
        offense: coach.attributes.offensive_coaching.value(),
        defense: coach.attributes.defensive_coaching.value(),
        game_management: coach.attributes.game_management.value(),
        adaptability: coach.attributes.adaptability.value(),
        motivation_culture: coach.attributes.motivation_and_culture.value(),
        fundraising: coach.attributes.fundraising_and_donor_influence.value(),
        media_management: coach.attributes.media_and_reputation_management.value(),
    };
    let reputation = ability_average(&abilities).saturating_mul(10).min(1_000);
    let donor_reputation =
        (u16::from(abilities.fundraising) + u16::from(abilities.media_management)) * 5;
    CoachProfile {
        schema_version: PROGRAMS_SCHEMA_VERSION,
        id: coach.id.to_string(),
        current_program_id: Some(program_id.to_owned()),
        abilities,
        reputation,
        donor_reputation,
        preferred_style: style.to_owned(),
        preferred_region: region.to_owned(),
        career_history: vec![CoachCareerHistoryEntry {
            sequence: 0,
            program_id: program_id.to_owned(),
            start_season: season,
            end_season: None,
            contract_id: contract_id.to_owned(),
            exit_reason: None,
        }],
    }
}

fn production_contract(
    contract_id: &str,
    coach: &CoachProfile,
    program_id: &str,
    season: u16,
) -> CoachContract {
    let annual_salary_quote = 100_000_000_i64.saturating_add(i64::from(coach.reputation) * 300_000);
    let expected_wins = 16_u16.saturating_add(coach.reputation / 100).min(28);
    CoachContract {
        schema_version: PROGRAMS_SCHEMA_VERSION,
        id: contract_id.to_owned(),
        coach_id: coach.id.clone(),
        program_id: program_id.to_owned(),
        start_season: season,
        term_years: 4,
        annual_salary_quote,
        buyout_quote: annual_salary_quote.saturating_mul(2),
        baseline_job_security: 600,
        expectations: vec![
            AttachedExpectation {
                metric: ExpectationMetric::Wins,
                target: expected_wins,
                promise_weight: 500,
                explanation: format!("Win at least {expected_wins} games."),
            },
            AttachedExpectation {
                metric: ExpectationMetric::PostseasonRound,
                target: 1,
                promise_weight: 500,
                explanation: "Reach the national postseason.".to_owned(),
            },
        ],
        resource_commitments: Vec::new(),
        status: CoachContractStatus::Active,
    }
}

fn coach_style(coach: &Coach) -> String {
    let offense = match coach.preferred_offense {
        OffensiveSystem::Balanced => "balanced",
        OffensiveSystem::Motion => "motion",
        OffensiveSystem::FiveOut => "five-out",
        OffensiveSystem::FourOutOneIn => "four-out-one-in",
        OffensiveSystem::PickAndRollHeavy => "pick-and-roll",
        OffensiveSystem::PostFocused => "post-focused",
        OffensiveSystem::TransitionHeavy => "transition",
        OffensiveSystem::PrincetonStyle => "princeton",
        OffensiveSystem::IsolationHeavy => "isolation",
        OffensiveSystem::DriveAndKick => "drive-and-kick",
    };
    let defense = match coach.preferred_defense {
        DefensiveSystem::StandardMan => "standard-man",
        DefensiveSystem::SwitchHeavyMan => "switch-heavy",
        DefensiveSystem::DropCoverage => "drop",
        DefensiveSystem::AggressiveHedge => "hedge",
        DefensiveSystem::PackLine => "pack-line",
        DefensiveSystem::TwoThreeZone => "two-three-zone",
        DefensiveSystem::ThreeTwoZone => "three-two-zone",
        DefensiveSystem::OneThreeOneZone => "one-three-one-zone",
        DefensiveSystem::MatchupZone => "matchup-zone",
        DefensiveSystem::FullCourtPressure => "pressure",
    };
    let pace = match coach.pace_preference {
        PacePreference::Deliberate => "deliberate",
        PacePreference::Balanced => "balanced",
        PacePreference::Fast => "fast",
    };
    format!("{pace}:{offense}:{defense}")
}

fn ability_average(abilities: &CoachAbilities) -> u16 {
    [
        abilities.recruiting,
        abilities.evaluation,
        abilities.development,
        abilities.offense,
        abilities.defense,
        abilities.game_management,
        abilities.adaptability,
        abilities.motivation_culture,
        abilities.fundraising,
        abilities.media_management,
    ]
    .into_iter()
    .map(u16::from)
    .sum::<u16>()
        / 10
}

fn production_seed(world: &WorldSnapshot, basketball: &BasketballSnapshot) -> u64 {
    let bytes = serde_json::to_vec(&(
        "cbb-game/programs-production-seed/v1",
        &world.save_id,
        world.revision,
        &world.calendar.season_id,
        world.calendar.season_year,
        basketball.revision,
    ))
    .expect("typed programs production seed serializes");
    let digest = blake3::hash(&bytes);
    u64::from_le_bytes(digest.as_bytes()[..8].try_into().expect("digest width"))
}

fn source_digest(
    domain: &[u8],
    value: &impl serde::Serialize,
) -> Result<String, ProductionProgramsError> {
    let bytes = serde_json::to_vec(value)
        .map_err(|error| ProductionProgramsError::InvalidSource(error.to_string()))?;
    let mut hasher = blake3::Hasher::new();
    hasher.update(domain);
    hasher.update(&bytes);
    Ok(hasher.finalize().to_hex().to_string())
}

fn stable_variation(seed: u64, program_index: usize, category_index: usize) -> i32 {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/programs-production-variation/v1\0");
    hasher.update(&seed.to_le_bytes());
    hasher.update(&program_index.to_le_bytes());
    hasher.update(&category_index.to_le_bytes());
    let digest = hasher.finalize();
    i32::from(digest.as_bytes()[0] % 17) - 8
}

fn clamp_score(value: i32) -> u16 {
    u16::try_from(value.clamp(0, 1_000)).unwrap_or(0)
}
