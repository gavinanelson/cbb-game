//! Estimate each program's pitch from the actual opening roster and coach.
use std::collections::BTreeMap;

use sim_models::{
    BasketballSnapshot, ClassYear, OffensiveSystem, Position, SeasonSnapshot, WorldSnapshot,
};

use crate::{RecruitingError, RecruitingState};

fn region(city: &str) -> &str {
    match city.rsplit_once(", ").map(|(_, state)| state) {
        Some("NJ" | "PA" | "NY" | "MD" | "DC" | "DE" | "VA" | "WV") => "mid-atlantic",
        Some("IL" | "IN" | "MI" | "MN" | "OH" | "WI") => "great-lakes",
        Some("CT" | "MA" | "ME" | "NH" | "RI" | "VT") => "new-england",
        Some("AL" | "AR" | "GA" | "KY" | "NC" | "SC" | "TN") => "deep-south",
        Some("FL" | "LA" | "MS") => "gulf-coast",
        Some("IA" | "KS" | "MO" | "ND" | "NE" | "OK" | "SD") => "great-plains",
        Some("AZ" | "CO" | "ID" | "MT" | "NM" | "NV" | "UT" | "WY") => "mountain-west",
        Some("WA" | "OR") => "pacific-northwest",
        Some("CA") => "southern-california",
        Some("TX") => "texas",
        _ => city,
    }
}

pub(super) fn apply_program_fit(
    state: &mut RecruitingState,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    basketball: &BasketballSnapshot,
) -> Result<(), RecruitingError> {
    let players = basketball
        .players
        .iter()
        .map(|p| (&p.id, p))
        .collect::<BTreeMap<_, _>>();
    for roster in &basketball.rosters {
        let program = world
            .universe
            .programs
            .iter()
            .find(|p| p.id == roster.program_id)
            .ok_or_else(|| RecruitingError::ProgramNotFound(roster.program_id.to_string()))?;
        let arena = world
            .universe
            .arenas
            .iter()
            .find(|a| a.id == program.arena_id)
            .ok_or_else(|| RecruitingError::InvalidModel("Program has no arena".to_owned()))?;
        let head_coach = basketball
            .coaches
            .iter()
            .find(|c| c.id == roster.head_coach_id)
            .ok_or_else(|| RecruitingError::InvalidModel("Program has no head coach".to_owned()))?;
        if let Some(context) = &mut state.production_context {
            context
                .offenses
                .insert(program.id.to_string(), head_coach.preferred_offense);
        }
        let coach = &head_coach.attributes;
        let mut returning = BTreeMap::<Position, i32>::new();
        let mut home_regions = BTreeMap::<&str, i32>::new();
        let mut overall = 0;
        for id in &roster.player_ids {
            let player = players[id];
            overall += i32::from(player.attributes.average()) * 10;
            if player.eligibility.remaining_seasons > 1
                && !matches!(
                    player.eligibility.class_year,
                    ClassYear::Senior | ClassYear::Graduate
                )
            {
                *returning.entry(player.positions.primary).or_insert(0) += 1;
                *home_regions
                    .entry(region(&player.identity.home_region))
                    .or_insert(0) += 1;
            }
        }
        let ability = overall / (roster.player_ids.len().max(1) as i32);
        let winning = season
            .standings
            .entries
            .iter()
            .find(|entry| entry.program_id == program.id && entry.games_played() > 0)
            .map_or(ability, |entry| {
                i32::from(entry.wins) * 1_000 / i32::from(entry.games_played())
            });
        let reach = (arena.capacity.min(20_000) / 20) as i32;
        let reputation = i32::from(coach.media_and_reputation_management.value()) * 10;
        for id in state.boards[program.id.as_str()].entries.keys() {
            let recruit = state.prospects.get_mut(id).expect("validated roster board");
            let prospect = &recruit.prospect;
            let position = match prospect.position.as_str() {
                "PG" => Position::PointGuard,
                "SG" => Position::ShootingGuard,
                "SF" => Position::SmallForward,
                "PF" => Position::PowerForward,
                _ => Position::Center,
            };
            let depth = returning.get(&position).copied().unwrap_or_default();
            let teammates = home_regions
                .get(prospect.origin_region.as_str())
                .copied()
                .unwrap_or_default();
            let fit = &mut recruit
                .courtships
                .get_mut(program.id.as_str())
                .expect("validated program")
                .fit;
            fit.playing_time = (900 - 140 * depth).max(150);
            fit.starting_opportunity = (950 - 220 * depth).max(100);
            fit.offensive_role =
                (fit.playing_time + i32::from(coach.offensive_coaching.value()) * 10) / 2;
            fit.coach_relationship = i32::from(coach.recruiting_relationships.value()) * 10;
            fit.development = i32::from(coach.player_development.value()) * 10;
            fit.winning = winning;
            fit.prestige = (reputation + reach + ability) / 3;
            fit.exposure = (reputation + reach) / 2;
            fit.stability = i32::from(coach.motivation_and_culture.value()) * 10;
            fit.teammates = (450 + 100 * teammates).min(950);
            fit.location = if region(&arena.location_name) == prospect.origin_region {
                950
            } else {
                (400 + 75 * teammates).min(750)
            };
            let archetype = prospect
                .identity
                .as_ref()
                .map_or("", |identity| identity.archetype.as_str());
            fit.system_fit = system_fit(
                head_coach.preferred_offense,
                archetype,
                coach.adaptability.value(),
            );
            // No authenticated academics rating in the opening universe.
            fit.academics = 500;
            fit.compensation = 0;
        }
    }
    Ok(())
}

fn system_fit(system: OffensiveSystem, archetype: &str, adaptability: u8) -> i32 {
    use OffensiveSystem::*;
    let featured = match system {
        Balanced => false,
        Motion | PrincetonStyle => matches!(
            archetype,
            "Floor General" | "Point Forward" | "Movement Shooter"
        ),
        FiveOut | FourOutOneIn => matches!(
            archetype,
            "Stretch Big" | "Movement Shooter" | "Slashing Wing"
        ),
        PickAndRollHeavy => matches!(archetype, "Floor General" | "Rim Runner" | "Stretch Big"),
        PostFocused => matches!(archetype, "Interior Anchor" | "Rim Runner"),
        TransitionHeavy => matches!(
            archetype,
            "Switch Defender" | "Two-Way Guard" | "Slashing Wing" | "Rim Runner"
        ),
        IsolationHeavy | DriveAndKick => matches!(
            archetype,
            "Shot Creator" | "Slashing Wing" | "Movement Shooter"
        ),
    };
    let base = if featured {
        700
    } else if system == Balanced {
        500
    } else {
        400
    };
    base + 3 * i32::from(adaptability)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn real_campus_and_offensive_system_change_the_pitch() {
        assert_eq!(region("Auburn, AL"), "deep-south");
        assert_eq!(region("Austin, TX"), "texas");
        assert!(
            system_fit(OffensiveSystem::FiveOut, "Stretch Big", 60)
                > system_fit(OffensiveSystem::PostFocused, "Stretch Big", 60)
        );
        assert!(
            system_fit(OffensiveSystem::PostFocused, "Interior Anchor", 60)
                > system_fit(OffensiveSystem::FiveOut, "Interior Anchor", 60)
        );
    }
}
