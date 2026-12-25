use std::collections::BTreeMap;

use sim_models::{ProgramId, SeasonSnapshot, WorldSnapshot};

use crate::engine::expire_portal_offer_authorizations;
use crate::{
    ECONOMY_SCHEMA_VERSION, EconomyAction, EconomyError, EconomyProductionContext, EconomyRules,
    EconomyState, EndorsementDrivers, Money, ProgramFinance, SeasonBudget,
};

const LEGACY_ECONOMY: &str = "production-economy-v1";
const PRODUCTION_ECONOMY: &str = "production-economy-v2";

// A 37.5% larger collective leaves roughly 45–46% more recruiting room
// after protecting the same retention dollars at every tier.
fn expanded_collective(base: Money) -> Result<Money, EconomyError> {
    Money::try_from(i128::from(base) * 11 / 8).map_err(|_| EconomyError::MoneyOverflow)
}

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
    let conferences = world
        .universe
        .conferences
        .iter()
        .map(|conference| (conference.id.clone(), conference.display_name.as_str()))
        .collect::<BTreeMap<_, _>>();
    let seed = production_seed(world, season);
    let mut state = EconomyState::new(
        PRODUCTION_ECONOMY,
        seed,
        season.season_year,
        EconomyRules::default(),
    );
    for (program_index, program) in world.universe.programs.iter().enumerate() {
        let capacity = arenas.get(&program.arena_id).copied().unwrap_or(8_000);
        let conference_name = conferences
            .get(&program.conference_id)
            .copied()
            .unwrap_or("");
        let tier = conference_financial_tier(
            conference_name,
            capacity,
            program_index,
            world.universe.programs.len(),
        );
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
    let legacy = current.simulation_version == LEGACY_ECONOMY;
    if legacy {
        next.simulation_version = PRODUCTION_ECONOMY.to_owned();
    }
    for program in next.programs.values_mut() {
        let mut contribution: Money = 0;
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
            // Opening cash only covers the original eight-year schedule.
            if next.simulation_version == PRODUCTION_ECONOMY {
                contribution = contribution
                    .checked_add(budget.collective_allocation)
                    .ok_or(EconomyError::MoneyOverflow)?;
            }
            program.budgets.insert(year, budget);
        }
        // Leave the class just signed and the loaded save unchanged. Apply the
        // increase once to the new recruiting cycle and approved future years.
        if legacy {
            for (_, budget) in program.budgets.range_mut(incoming_year..) {
                let expanded = expanded_collective(budget.collective_allocation)?;
                contribution = contribution
                    .checked_add(expanded - budget.collective_allocation)
                    .ok_or(EconomyError::MoneyOverflow)?;
                budget.collective_allocation = expanded;
            }
        }
        if contribution > 0 {
            program.fund_collective_budgets(next_season_year, contribution)?;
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

/// Conference-aware NIL financial tier. Power-conference schools (SEC, Big Ten,
/// Big 12, ACC, Big East) always qualify for Power NIL resources even when
/// playing in cozy historic arenas (e.g., Auburn's 9,121-seat Neville Arena or
/// Duke's 9,314-seat Cameron Indoor Stadium). Fictional / custom conferences
/// fall back to `financial_tier`.
pub fn conference_financial_tier(
    conference_name: &str,
    arena_capacity: u32,
    program_index: usize,
    program_count: usize,
) -> ProgramFinancialTier {
    let normalized = conference_name.trim().to_ascii_lowercase();
    let conference_tier = match normalized.as_str() {
        "sec"
        | "southeastern"
        | "southeastern conference"
        | "big ten"
        | "big ten conference"
        | "big 12"
        | "big 12 conference"
        | "acc"
        | "atlantic coast"
        | "atlantic coast conference"
        | "big east"
        | "big east conference" => Some(ProgramFinancialTier::Power),

        "mountain west"
        | "mountain west conference"
        | "wcc"
        | "west coast"
        | "west coast conference"
        | "a10"
        | "a-10"
        | "atlantic 10"
        | "atlantic 10 conference"
        | "american"
        | "aac"
        | "american athletic"
        | "american athletic conference"
        | "pac-12"
        | "pac 12"
        | "pac-12 conference"
        | "mvc"
        | "missouri valley"
        | "missouri valley conference" => Some(if arena_capacity >= 15_000 {
            ProgramFinancialTier::Power
        } else {
            ProgramFinancialTier::National
        }),

        "ivy"
        | "ivy league"
        | "caa"
        | "coastal athletic association"
        | "cusa"
        | "conference usa"
        | "mac"
        | "mid-american"
        | "mid-american conference"
        | "sun belt"
        | "sun belt conference"
        | "socon"
        | "southern conference"
        | "big west"
        | "big west conference"
        | "horizon"
        | "horizon league"
        | "uac"
        | "wac"
        | "western athletic conference" => Some(if arena_capacity >= 12_000 {
            ProgramFinancialTier::National
        } else {
            ProgramFinancialTier::Established
        }),

        "asun" | "atlantic sun" | "america east" | "big sky" | "big south" | "maac" | "ovc"
        | "ohio valley" | "patriot" | "patriot league" | "southland" | "summit"
        | "summit league" => Some(if arena_capacity >= 10_000 {
            ProgramFinancialTier::Established
        } else {
            ProgramFinancialTier::Regional
        }),

        "meac" | "nec" | "northeast" | "swac" => Some(ProgramFinancialTier::Developing),

        _ => None,
    };

    conference_tier.unwrap_or_else(|| financial_tier(arena_capacity, program_index, program_count))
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
    let collective_base = dollars(2_000_000 + tier * 1_550_000 + variation * 20_000)?;
    let collective_allocation = expanded_collective(collective_base)?;
    let budgets = (0_u16..8)
        .map(|offset| SeasonBudget {
            season: opening_season.saturating_add(offset),
            institutional_allocation,
            collective_allocation,
            recruiting_reserve: collective_base / 8,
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ResourceSource;

    #[test]
    fn every_tier_has_more_recruiting_room_backed_by_restricted_cash() {
        for tier in [
            ProgramFinancialTier::Developing,
            ProgramFinancialTier::Regional,
            ProgramFinancialTier::Established,
            ProgramFinancialTier::National,
            ProgramFinancialTier::Power,
        ] {
            for variation in -4..=4 {
                let program =
                    production_program("prg_home", 2026, tier, 10_000, variation).unwrap();
                let old =
                    dollars(2_000_000 + tier.index() * 1_550_000 + variation * 20_000).unwrap();
                let budget = &program.budgets[&2027];
                assert_eq!(
                    budget.retention_reserve,
                    budget.institutional_allocation / 8
                );
                assert_eq!(budget.recruiting_reserve, old / 8);
                let before = old - budget.retention_reserve;
                let after = budget.collective_allocation - budget.retention_reserve;
                assert!((before * 144..=before * 147).contains(&(after * 100)));
                assert_eq!(
                    program.cash_balance(ResourceSource::Collective).unwrap(),
                    program
                        .budgets
                        .values()
                        .map(|b| b.collective_allocation)
                        .sum::<i64>()
                );
            }
        }
    }

    #[test]
    fn power_conference_program_with_cozy_arena_receives_power_nil_budget() {
        // Auburn plays in 9,121-seat Neville Arena in the SEC.
        let auburn_tier = conference_financial_tier("SEC", 9_121, 180, 365);
        assert_eq!(auburn_tier, ProgramFinancialTier::Power);
        assert_eq!(
            conference_financial_tier("ACC", 9_314, 150, 365),
            ProgramFinancialTier::Power
        );
        assert_eq!(
            conference_financial_tier("Big 12", 7_100, 248, 365),
            ProgramFinancialTier::Power
        );
        assert_eq!(
            conference_financial_tier("Big Ten", 10_000, 200, 365),
            ProgramFinancialTier::Power
        );
        assert_eq!(
            conference_financial_tier("Big East", 6_501, 222, 365),
            ProgramFinancialTier::Power
        );
        assert_eq!(
            conference_financial_tier("WCC", 6_000, 250, 365),
            ProgramFinancialTier::National
        );
        assert_eq!(
            conference_financial_tier("Mountain West", 12_414, 120, 365),
            ProgramFinancialTier::National
        );
        assert_eq!(
            conference_financial_tier("SWAC", 5_000, 340, 365),
            ProgramFinancialTier::Developing
        );

        let auburn = production_program("prg_00000002", 2026, auburn_tier, 9_121, 0).unwrap();
        let mut state =
            EconomyState::new("production-economy-v2", 42, 2026, EconomyRules::default());
        state
            .apply_action(EconomyAction::AddProgram { program: auburn })
            .unwrap();
        let (recruiting_cents, reserved_cents) = state.recruiting_budget("prg_00000002").unwrap();
        assert_eq!(reserved_cents, 0);
        // Power tier has ~$10.0M spendable recruiting NIL, comfortably funding
        // a top-tier class (e.g. a 5-star ~$2.2M + three 4-stars ~$3.0M + portal ~$1.5M = $6.7M).
        assert_eq!(recruiting_cents, dollars(10_000_000).unwrap());
        let realistic_power_class_cost = dollars(2_200_000 + 3 * 1_000_000 + 1_500_000).unwrap();
        assert!(recruiting_cents >= realistic_power_class_cost);
    }
}
