use std::collections::BTreeMap;

use sim_models::{ProgramId, SeasonSnapshot, WorldSnapshot};

use crate::engine::expire_portal_offer_authorizations;
use crate::{
    ECONOMY_SCHEMA_VERSION, EconomyAction, EconomyError, EconomyProductionContext, EconomyRules,
    EconomyState, EndorsementDrivers, ProgramFinance, SeasonBudget,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProgramFinancialTier {
    Developing,
    Regional,
    Established,
    National,
    Power,
}

impl ProgramFinancialTier {
    const fn index(self) -> i64 {
        match self {
            Self::Developing => 0,
            Self::Regional => 1,
            Self::Established => 2,
            Self::National => 3,
            Self::Power => 4,
        }
    }
}

pub fn initialize_production_economy(
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    user_program_id: &ProgramId,
) -> Result<EconomyState, EconomyError> {
    world
        .validate()
        .map_err(|error| EconomyError::InvalidModel(error.to_string()))?;
    season
        .validate(&world.universe, &world.ruleset)
        .map_err(|error| EconomyError::InvalidModel(error.to_string()))?;
    if !world
        .universe
        .programs
        .iter()
        .any(|program| &program.id == user_program_id)
    {
        return Err(EconomyError::ProgramNotFound(user_program_id.to_string()));
    }
    let arenas = world
        .universe
        .arenas
        .iter()
        .map(|arena| (arena.id.clone(), arena.capacity))
        .collect::<BTreeMap<_, _>>();
    let seed = production_seed(world, season);
    let mut state = EconomyState::new(
        "production-economy-v1",
        seed,
        season.season_year,
        EconomyRules::default(),
    );
    for (program_index, program) in world.universe.programs.iter().enumerate() {
        let capacity = arenas.get(&program.arena_id).copied().unwrap_or(8_000);
        let tier = financial_tier(capacity, program_index, world.universe.programs.len());
        let finance = production_program(
            program.id.as_str(),
            season.season_year,
            tier,
            capacity,
            stable_variation(seed, program_index),
        )?;
        state.apply_action(EconomyAction::AddProgram { program: finance })?;
    }
    state.revision = 0;
    state.production_context = Some(EconomyProductionContext {
        season_id: season.season_id.clone(),
        season_year: season.season_year,
        user_program_id: user_program_id.clone(),
    });
    state.validate()?;
    if state.schema_version != ECONOMY_SCHEMA_VERSION {
        return Err(EconomyError::SchemaMismatch {
            expected: ECONOMY_SCHEMA_VERSION,
            actual: state.schema_version,
        });
    }
    Ok(state)
}

pub fn rollover_production_economy(
    current: &EconomyState,
    next_season_id: &sim_models::SeasonId,
    next_season_year: u16,
) -> Result<EconomyState, EconomyError> {
    current.validate()?;
    let context = current.production_context.as_ref().ok_or_else(|| {
        EconomyError::InvalidTransition(
            "production economy rollover requires an authenticated production context".to_owned(),
        )
    })?;
    let expected_year = current
        .current_season
        .checked_add(1)
        .ok_or(EconomyError::MoneyOverflow)?;
    if context.season_year != current.current_season
        || next_season_year != expected_year
        || next_season_id == &context.season_id
    {
        return Err(EconomyError::InvalidTransition(format!(
            "production economy must advance exactly once from season {} to {expected_year}",
            current.current_season
        )));
    }
    let mut next = current.clone();
    let incoming_year = next_season_year
        .checked_add(1)
        .ok_or(EconomyError::MoneyOverflow)?;
    for program in next.programs.values_mut() {
        // Extend the end of the approved schedule without filling a gap in it.
        // Older saves can already be on their final budgeted season.
        for year in [next_season_year, incoming_year] {
            if program.budgets.contains_key(&year) {
                continue;
            }
            let (_, previous) = program
                .budgets
                .last_key_value()
                .filter(|(last, _)| last.checked_add(1) == Some(year))
                .ok_or_else(|| {
                    EconomyError::InvalidTransition(format!(
                        "program {} has no approved budget for season {year}",
                        program.program_id
                    ))
                })?;
            let budget = SeasonBudget {
                season: year,
                ..previous.clone()
            };
            program.budgets.insert(year, budget);
        }
    }
    // Unaccepted offers belong to the prior recruiting cycle. No liability was posted.
    next.agreements
        .retain(|_, agreement| agreement.status != crate::AgreementStatus::Offered);
    next.current_season = next_season_year;
    expire_portal_offer_authorizations(&mut next, next_season_year)?;
    next.production_context = Some(EconomyProductionContext {
        season_id: next_season_id.clone(),
        season_year: next_season_year,
        user_program_id: context.user_program_id.clone(),
    });
    next.revision = next
        .revision
        .checked_add(1)
        .ok_or(EconomyError::MoneyOverflow)?;
    next.validate()?;
    Ok(next)
}

pub fn financial_tier(
    arena_capacity: u32,
    program_index: usize,
    program_count: usize,
) -> ProgramFinancialTier {
    let percentile = if program_count > 1 {
        program_index.saturating_mul(100) / program_count
    } else {
        50
    };
    match (arena_capacity, percentile) {
        (20_000.., _) | (16_000.., 0..=20) => ProgramFinancialTier::Power,
        (14_000.., _) | (12_000.., 0..=35) => ProgramFinancialTier::National,
        (10_000.., _) | (_, 0..=50) => ProgramFinancialTier::Established,
        (7_000.., _) | (_, 0..=75) => ProgramFinancialTier::Regional,
        _ => ProgramFinancialTier::Developing,
    }
}

fn production_program(
    program_id: &str,
    opening_season: u16,
    tier: ProgramFinancialTier,
    arena_capacity: u32,
    variation: i64,
) -> Result<ProgramFinance, EconomyError> {
    let tier = tier.index();
    let institutional_allocation = dollars(3_000_000 + tier * 1_800_000 + variation * 25_000)?;
    let collective_allocation = dollars(2_000_000 + tier * 1_350_000 + variation * 20_000)?;
    let budgets = (0_u16..8)
        .map(|offset| SeasonBudget {
            season: opening_season.saturating_add(offset),
            institutional_allocation,
            collective_allocation,
            recruiting_reserve: collective_allocation / 8,
            retention_reserve: institutional_allocation / 8,
        })
        .collect();
    let endorsement_base = dollars(
        450_000 + tier * 800_000 + i64::from(arena_capacity.min(25_000)) * 25 + variation * 10_000,
    )?;
    ProgramFinance::new(
        program_id,
        opening_season,
        dollars(6_000_000 + tier * 1_500_000)?,
        institutional_allocation
            .checked_mul(8)
            .ok_or(EconomyError::MoneyOverflow)?,
        collective_allocation
            .checked_mul(8)
            .ok_or(EconomyError::MoneyOverflow)?,
        budgets,
        endorsement_base,
        EndorsementDrivers {
            fan_engagement: u16::try_from(420 + tier * 90 + variation * 3)
                .unwrap_or(500)
                .min(1_000),
            exposure: u16::try_from(400 + tier * 100 + variation * 2)
                .unwrap_or(500)
                .min(1_000),
            recent_success: 500,
            marketing_quality: u16::try_from(450 + tier * 75).unwrap_or(500).min(1_000),
            reputation: u16::try_from(400 + tier * 110).unwrap_or(500).min(1_000),
            star_power: 0,
        },
    )
}

fn production_seed(world: &WorldSnapshot, season: &SeasonSnapshot) -> u64 {
    let bytes = serde_json::to_vec(&(
        "cbb-game/production-economy-seed/v1",
        &world.save_id,
        &world.universe.generator_seed,
        &season.season_id,
        season.season_year,
    ))
    .expect("typed production economy seed serializes");
    let digest = blake3::hash(&bytes);
    u64::from_le_bytes(digest.as_bytes()[..8].try_into().expect("digest width"))
}

fn stable_variation(seed: u64, program_index: usize) -> i64 {
    let mut value = seed ^ u64::try_from(program_index).unwrap_or(0);
    value ^= value >> 30;
    value = value.wrapping_mul(0xbf58_476d_1ce4_e5b9);
    value ^= value >> 27;
    value = value.wrapping_mul(0x94d0_49bb_1331_11eb);
    value ^= value >> 31;
    i64::try_from(value % 9).unwrap_or(0) - 4
}

fn dollars(amount: i64) -> Result<i64, EconomyError> {
    amount.checked_mul(100).ok_or(EconomyError::MoneyOverflow)
}
