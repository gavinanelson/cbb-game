use std::collections::{BTreeMap, BTreeSet};

use rand::{RngCore, SeedableRng};
use rand_chacha::ChaCha8Rng;
use sim_models::{
    Availability, BASKETBALL_GENERATOR_VERSION, BASKETBALL_SCHEMA_VERSION, BasketballModelError,
    BasketballNewcomerRecord, BasketballNewcomerSource, BasketballRecruitingPool,
    BasketballSnapshot, COACH_SCHEMA_VERSION, ClassYear, Coach, CoachAttributes, CoachId,
    DefensiveSystem, DominantHand, EligibilityStatus, OffensiveSystem, PLAYER_SCHEMA_VERSION,
    PacePreference, PersonalityArchetype, Player, PlayerAttributes, PlayerEligibility,
    PlayerHealth, PlayerId, PlayerIdentity, PlayerMeasurements, PlayerPersonality, PlayerPositions,
    PlayerTendencies, Position, ProgramRoster, RNG_VERSION, ROSTER_SCHEMA_VERSION, Rating,
    RulesetSnapshot, Scale100, SkillArchetype, UniverseSnapshot, canonical_seed,
};
use sim_recruiting::{CommitmentState, Prospect, RecruitingPool, RecruitingState};
use thiserror::Error;

use crate::{RotationSolveError, solve_rotation};

pub const GENERATED_ROSTER_SIZE: usize = 13;

const FIRST_NAMES: [&str; 24] = [
    "Ari", "Bennett", "Caleb", "Darius", "Ellis", "Felix", "Gavin", "Hollis", "Isaac", "Jonah",
    "Kellan", "Luca", "Micah", "Nolan", "Owen", "Parker", "Quentin", "Rowan", "Silas", "Tobias",
    "Uri", "Vaughn", "Wesley", "Zane",
];

const LAST_NAMES: [&str; 24] = [
    "Alden", "Bell", "Calder", "Dunn", "Ellery", "Farrow", "Grant", "Hale", "Irwin", "Jensen",
    "Keats", "Lang", "Mercer", "Nash", "Ortega", "Pryor", "Quill", "Reeve", "Sloan", "Turner",
    "Ulmer", "Vale", "Ward", "York",
];

const ROSTER_POSITIONS: [Position; GENERATED_ROSTER_SIZE] = [
    Position::PointGuard,
    Position::PointGuard,
    Position::PointGuard,
    Position::ShootingGuard,
    Position::ShootingGuard,
    Position::ShootingGuard,
    Position::SmallForward,
    Position::SmallForward,
    Position::SmallForward,
    Position::PowerForward,
    Position::PowerForward,
    Position::Center,
    Position::Center,
];

#[derive(Debug, Error)]
pub enum BasketballGenerationError {
    #[error(transparent)]
    Model(#[from] BasketballModelError),
    #[error(transparent)]
    Rotation(#[from] RotationSolveError),
    #[error(transparent)]
    StableId(#[from] sim_models::StableIdError),
}

pub fn generate_basketball_snapshot(
    universe: &UniverseSnapshot,
    ruleset: &RulesetSnapshot,
    save_seed: u64,
) -> Result<BasketballSnapshot, BasketballGenerationError> {
    universe
        .validate()
        .map_err(|error| BasketballModelError::InvalidSnapshot(error.to_string()))?;
    ruleset
        .validate()
        .map_err(|error| BasketballModelError::InvalidSnapshot(error.to_string()))?;
    let mut random = ChaCha8Rng::seed_from_u64(domain_seed(save_seed));
    let mut players = Vec::with_capacity(universe.programs.len() * GENERATED_ROSTER_SIZE);
    let mut coaches = Vec::with_capacity(universe.programs.len());
    let mut rosters = Vec::with_capacity(universe.programs.len());

    for (program_index, program) in universe.programs.iter().enumerate() {
        let coach_id = CoachId::new(format!("coa_{:08}", program_index + 1))?;
        let mut coach = generate_coach(program_index, coach_id.clone(), &mut random)?;
        let team = if ruleset.id.as_str() == crate::division_one::RULESET {
            let team = crate::division_one::TEAMS
                .get(program_index)
                .filter(|team| program.id.as_str() == format!("prg_{:08}", team.id))
                .ok_or_else(|| BasketballModelError::InvalidRoster(program.id.clone()))?;
            [coach.first_name, coach.last_name] = team.coach.clone();
            Some(team)
        } else {
            None
        };
        coaches.push(coach);
        let size = team.map_or(GENERATED_ROSTER_SIZE, |t| t.players.len());
        let mut player_ids = Vec::with_capacity(size);
        for (roster_index, fallback) in ROSTER_POSITIONS
            .iter()
            .copied()
            .cycle()
            .take(size)
            .enumerate()
        {
            let athlete = team.map(|t| &t.players[roster_index]);
            let player_index = players.len();
            let (player_id, position) = if let Some(p) = athlete {
                (PlayerId::new(format!("ply_e{:08}", p.id))?, p.position())
            } else {
                (
                    PlayerId::new(format!("ply_{:08}", player_index + 1))?,
                    fallback,
                )
            };
            player_ids.push(player_id.clone());
            let mut player = generate_player(
                player_index,
                roster_index,
                player_id,
                &program.location_name,
                position,
                &mut random,
            )?;
            if let (Some(t), Some(p)) = (team, athlete) {
                p.apply(&mut player, t.strength)?;
                player.archetype = derive_skill_archetype(position, &player.attributes);
            }
            players.push(player);
        }
        player_ids.sort();
        rosters.push(ProgramRoster {
            schema_version: ROSTER_SCHEMA_VERSION,
            program_id: program.id.clone(),
            head_coach_id: coach_id,
            player_ids,
        });
    }

    // Roster members are contiguous here, before canonical sorting. Some
    // schools list only guards and forwards. Let the most suitable remaining
    // forward cover center when the normal depth chart cannot fill 40 minutes.
    let mut rotations = Vec::with_capacity(rosters.len());
    let mut offset = 0;
    for roster in &rosters {
        let end = offset + roster.player_ids.len();
        let squad = &mut players[offset..end];
        loop {
            match solve_rotation(roster, squad, ruleset) {
                Ok(plan) => {
                    rotations.push(plan);
                    break;
                }
                Err(error @ RotationSolveError::MissingPositionCoverage { position, .. })
                    if ruleset.id.as_str() == crate::division_one::RULESET =>
                {
                    let candidate = squad
                        .iter_mut()
                        .filter(|p| !p.positions.can_play(position))
                        .max_by_key(|p| position_suitability(p, position))
                        .ok_or(error)?;
                    candidate.positions.secondary.push(position);
                    candidate.positions.secondary.sort();
                }
                Err(error) => return Err(error.into()),
            }
        }
        offset = end;
    }
    let snapshot = BasketballSnapshot {
        schema_version: BASKETBALL_SCHEMA_VERSION,
        generator_version: BASKETBALL_GENERATOR_VERSION.to_owned(),
        rng_version: RNG_VERSION.to_owned(),
        generator_seed: canonical_seed(save_seed),
        revision: 0,
        players,
        coaches,
        rosters,
        rotations,
        newcomer_records: Vec::new(),
    }
    .canonicalize();
    snapshot.validate(universe, ruleset)?;
    Ok(snapshot)
}

pub fn rollover_basketball_snapshot(
    current: &BasketballSnapshot,
    universe: &UniverseSnapshot,
    ruleset: &RulesetSnapshot,
    save_seed: u64,
    next_season_year: u16,
    recruiting: Option<&RecruitingState>,
) -> Result<BasketballSnapshot, BasketballGenerationError> {
    current.validate(universe, ruleset)?;
    let newcomer_templates =
        generate_newcomer_templates(universe, &current.rosters, save_seed, next_season_year)?;
    let current_players = current
        .players
        .iter()
        .map(|player| (player.id.clone(), player))
        .collect::<BTreeMap<_, _>>();
    let previous_class = current
        .newcomer_records
        .iter()
        .map(|record| &record.player_id)
        .collect::<BTreeSet<_>>();
    let mut players = Vec::with_capacity(current.players.len());
    let mut rosters = current.rosters.clone();
    let mut global_slot = 0_usize;
    let mut recruits_by_program = signed_recruits_by_program(recruiting)?;
    let mut newcomer_records = Vec::new();

    for roster in &mut rosters {
        let mut next_ids = Vec::with_capacity(roster.player_ids.len());
        let recruits = recruits_by_program
            .remove(roster.program_id.as_str())
            .unwrap_or_default();
        let departure_count = roster
            .player_ids
            .iter()
            .filter(|player_id| {
                current_players.get(player_id).is_some_and(|player| {
                    player.eligibility.remaining_seasons <= 1
                        || matches!(
                            player.eligibility.class_year,
                            ClassYear::Senior | ClassYear::Graduate
                        )
                })
            })
            .count();
        if recruits.len() > departure_count {
            return Err(BasketballModelError::InvalidSnapshot(format!(
                "program {} has {} signed recruits for {departure_count} authenticated vacancies",
                roster.program_id,
                recruits.len()
            ))
            .into());
        }
        let mut recruits = recruits.into_iter();
        for player_id in &roster.player_ids {
            let current_player = current_players
                .get(player_id)
                .copied()
                .ok_or_else(|| BasketballModelError::InvalidRoster(roster.program_id.clone()))?;
            let next_player = if current_player.eligibility.remaining_seasons <= 1
                || matches!(
                    current_player.eligibility.class_year,
                    ClassYear::Senior | ClassYear::Graduate
                ) {
                let mut newcomer =
                    newcomer_templates
                        .get(global_slot)
                        .cloned()
                        .ok_or_else(|| {
                            BasketballModelError::InvalidRoster(roster.program_id.clone())
                        })?;
                normalize_generic_newcomer_eligibility(&mut newcomer);
                if let Some(prospect) = recruits.next() {
                    materialize_recruit(&mut newcomer, prospect)?;
                    if let Some(role) = recruiting
                        .and_then(|cycle| cycle.prospects.get(&prospect.id))
                        .and_then(|race| race.courtships.get(roster.program_id.as_str()))
                        .and_then(|school| school.offer.as_ref())
                        .and_then(|offer| offer.court_role)
                    {
                        apply_recruited_role(&mut newcomer.tendencies, role)?;
                    }
                    newcomer_records.push(BasketballNewcomerRecord {
                        player_id: newcomer.id.clone(),
                        program_id: roster.program_id.clone(),
                        season_year: next_season_year,
                        source: BasketballNewcomerSource::Recruited {
                            prospect_id: prospect.id.clone(),
                            pool: basketball_recruiting_pool(prospect.pool),
                        },
                    });
                } else {
                    if recruiting.is_some() {
                        // A vacancy does not confer rotation-caliber ability on a walk-on.
                        let slot = format!("walk-on/{save_seed}/{next_season_year}/{global_slot}");
                        let variation = blake3::hash(slot.as_bytes()).as_bytes()[0];
                        let ability = 300 + u16::from(variation) * 3 / 4;
                        calibrate_attributes(&mut newcomer.attributes, ability)?;
                        newcomer.archetype = derive_skill_archetype(
                            newcomer.positions.primary,
                            &newcomer.attributes,
                        );
                    }
                    newcomer.id =
                        PlayerId::new(format!("ply_w{next_season_year:04}{:08}", global_slot + 1))?;
                    newcomer_records.push(BasketballNewcomerRecord {
                        player_id: newcomer.id.clone(),
                        program_id: roster.program_id.clone(),
                        season_year: next_season_year,
                        source: BasketballNewcomerSource::WalkOnContingency {
                            vacated_by: current_player.id.clone(),
                        },
                    });
                }
                if recruiting.is_some() && newcomer.eligibility.class_year == ClassYear::Freshman {
                    // Creation skill already increases touches in the possession engine.
                    // Ease first-year players into their role without counting talent twice.
                    let role = u16::from(newcomer.tendencies.usage.value());
                    newcomer.tendencies.usage = Scale100::new(((role + 110) / 4) as u8)?;
                }
                newcomer
            } else {
                let mut returning = current_player.clone();
                returning.eligibility.class_year = match returning.eligibility.class_year {
                    ClassYear::Freshman => ClassYear::Sophomore,
                    ClassYear::Sophomore => ClassYear::Junior,
                    ClassYear::Junior => ClassYear::Senior,
                    ClassYear::Senior | ClassYear::Graduate => {
                        unreachable!("terminal eligibility classes are materialized as newcomers")
                    }
                };
                // Give returning freshmen more responsibility once they know
                // the system. Leave the opening roster's measured usage alone.
                if returning.eligibility.class_year == ClassYear::Sophomore
                    && previous_class.contains(player_id)
                {
                    let usage = returning.tendencies.usage.value();
                    returning.tendencies.usage = Scale100::new(usage.saturating_add(10).min(100))?;
                }
                returning.eligibility.seasons_played =
                    returning.eligibility.seasons_played.saturating_add(1);
                returning.eligibility.remaining_seasons =
                    returning.eligibility.remaining_seasons.saturating_sub(1);
                returning.eligibility.status = EligibilityStatus::Eligible;
                returning.eligibility.academic_eligible = true;
                returning.eligibility.transfer_eligible = true;
                returning
            };
            next_ids.push(next_player.id.clone());
            players.push(next_player);
            global_slot = global_slot.saturating_add(1);
        }
        debug_assert!(recruits.next().is_none());
        next_ids.sort();
        roster.player_ids = next_ids;
    }
    if !recruits_by_program.is_empty() {
        return Err(BasketballModelError::InvalidSnapshot(
            "signed recruits reference programs outside the authenticated universe".to_owned(),
        )
        .into());
    }

    ensure_roster_position_coverage(&rosters, &mut players)?;
    players.sort_by(|left, right| left.id.cmp(&right.id));
    let mut rotations = Vec::with_capacity(rosters.len());
    for roster in &rosters {
        match crate::rotation::next_season_rotation(roster, &players, ruleset) {
            Ok(rotation) => rotations.push(rotation),
            Err(RotationSolveError::MissingPositionCoverage { .. }) => {
                make_roster_position_flexible(roster, &mut players);
                rotations.push(crate::rotation::next_season_rotation(
                    roster, &players, ruleset,
                )?);
            }
            Err(error) => return Err(error.into()),
        }
    }
    let snapshot = BasketballSnapshot {
        schema_version: current.schema_version,
        generator_version: current.generator_version.clone(),
        rng_version: current.rng_version.clone(),
        generator_seed: universe.generator_seed.clone(),
        revision: current.revision.saturating_add(1),
        players,
        coaches: current.coaches.clone(),
        rosters,
        rotations,
        newcomer_records,
    }
    .canonicalize();
    snapshot.validate(universe, ruleset)?;
    Ok(snapshot)
}

fn ensure_roster_position_coverage(
    rosters: &[ProgramRoster],
    players: &mut [Player],
) -> Result<(), BasketballGenerationError> {
    for roster in rosters {
        let roster_ids = roster
            .player_ids
            .iter()
            .collect::<std::collections::BTreeSet<_>>();
        for position in Position::ALL {
            // A lone eligible player would be forced to play all 40 minutes.
            // Find the best available emergency backup in thin position groups.
            let covered = players
                .iter()
                .filter(|player| roster_ids.contains(&player.id) && player.can_play(position))
                .take(2)
                .count();
            for _ in covered..2 {
                let candidate = players
                    .iter_mut()
                    .filter(|player| roster_ids.contains(&player.id) && !player.can_play(position))
                    .max_by(|left, right| {
                        position_suitability(left, position)
                            .cmp(&position_suitability(right, position))
                            .then_with(|| right.id.cmp(&left.id))
                    })
                    .ok_or_else(|| {
                        BasketballModelError::InvalidRoster(roster.program_id.clone())
                    })?;
                candidate.positions.secondary.push(position);
                candidate.positions.secondary.sort();
            }
        }
    }
    Ok(())
}

fn position_suitability(player: &Player, position: Position) -> u32 {
    let rating = |value: Rating| u32::from(value.value());
    match position {
        Position::PointGuard => {
            rating(player.attributes.ball_handling) * 3
                + rating(player.attributes.passing) * 3
                + rating(player.attributes.speed)
        }
        Position::ShootingGuard => {
            rating(player.attributes.three_point) * 3
                + rating(player.attributes.perimeter_defense) * 2
                + rating(player.attributes.speed)
        }
        Position::SmallForward => {
            rating(player.attributes.athleticism) * 2
                + rating(player.attributes.perimeter_defense) * 2
                + u32::from(player.measurements.height_inches)
        }
        Position::PowerForward => {
            rating(player.attributes.strength) * 2
                + rating(player.attributes.interior_defense) * 2
                + rating(player.attributes.defensive_rebounding) * 2
                + u32::from(player.measurements.height_inches)
        }
        Position::Center => {
            u32::from(player.measurements.height_inches) * 3
                + rating(player.attributes.interior_defense) * 2
                + rating(player.attributes.defensive_rebounding) * 2
                + rating(player.attributes.strength)
        }
    }
}

fn make_roster_position_flexible(roster: &ProgramRoster, players: &mut [Player]) {
    let roster_ids = roster
        .player_ids
        .iter()
        .collect::<std::collections::BTreeSet<_>>();
    for player in players
        .iter_mut()
        .filter(|player| roster_ids.contains(&player.id))
    {
        player.positions.secondary = Position::ALL
            .into_iter()
            .filter(|position| *position != player.positions.primary)
            .collect();
    }
}

fn normalize_generic_newcomer_eligibility(player: &mut Player) {
    player.eligibility = PlayerEligibility {
        class_year: ClassYear::Freshman,
        seasons_played: 0,
        remaining_seasons: 4,
        redshirt_used: false,
        academic_eligible: true,
        transfer_eligible: true,
        status: EligibilityStatus::Eligible,
    };
}

fn signed_recruits_by_program(
    recruiting: Option<&RecruitingState>,
) -> Result<BTreeMap<String, Vec<&Prospect>>, BasketballGenerationError> {
    let mut recruits = BTreeMap::<String, Vec<&Prospect>>::new();
    let Some(recruiting) = recruiting else {
        return Ok(recruits);
    };
    for recruitment in recruiting.prospects.values() {
        let program_id = match &recruitment.commitment {
            CommitmentState::Signed { program_id, .. }
            | CommitmentState::Enrolled { program_id, .. } => program_id,
            _ => continue,
        };
        if recruitment.prospect.canonical_player_id.is_none() {
            return Err(BasketballModelError::InvalidPlayer(format!(
                "signed prospect {} has no canonical basketball player identity",
                recruitment.prospect.id
            ))
            .into());
        }
        recruits
            .entry(program_id.clone())
            .or_default()
            .push(&recruitment.prospect);
    }
    for prospects in recruits.values_mut() {
        prospects.sort_by(|left, right| {
            left.canonical_player_id
                .cmp(&right.canonical_player_id)
                .then_with(|| left.id.cmp(&right.id))
        });
    }
    Ok(recruits)
}

const fn basketball_recruiting_pool(pool: RecruitingPool) -> BasketballRecruitingPool {
    match pool {
        RecruitingPool::HighSchool => BasketballRecruitingPool::HighSchool,
        RecruitingPool::TransferPortal => BasketballRecruitingPool::TransferPortal,
        RecruitingPool::JuniorCollege => BasketballRecruitingPool::JuniorCollege,
        RecruitingPool::International => BasketballRecruitingPool::International,
    }
}

fn materialize_recruit(
    player: &mut Player,
    prospect: &Prospect,
) -> Result<(), BasketballGenerationError> {
    player.id = prospect
        .canonical_player_id
        .clone()
        .ok_or_else(|| BasketballModelError::InvalidPlayer(prospect.id.clone()))?;
    if let Some(identity) = &prospect.identity {
        player.identity = PlayerIdentity {
            first_name: identity.first_name.clone(),
            last_name: identity.last_name.clone(),
            home_region: prospect.origin_region.clone(),
            country: if prospect.pool == RecruitingPool::International {
                "International".to_owned()
            } else {
                "United States".to_owned()
            },
        };
        player.measurements.height_inches = identity.height_inches;
        player.measurements.weight_pounds = identity.weight_pounds;
        player.measurements.wingspan_inches = identity.height_inches.saturating_add(3);
    }
    let primary = match prospect.position.as_str() {
        "PG" => Position::PointGuard,
        "SG" => Position::ShootingGuard,
        "SF" => Position::SmallForward,
        "PF" => Position::PowerForward,
        "C" => Position::Center,
        _ => {
            return Err(BasketballModelError::InvalidPlayer(format!(
                "{} has an unsupported recruiting position",
                prospect.id
            ))
            .into());
        }
    };
    let height = player.measurements.height_inches;
    let plays_up = match primary {
        Position::ShootingGuard => height >= 77,
        Position::SmallForward => height >= 80,
        Position::PowerForward => height >= 82,
        _ => false,
    };
    player.positions = PlayerPositions {
        primary,
        secondary: vec![secondary_position(primary, usize::from(plays_up))],
    };
    // A guard should not inherit the departing center's post touches or
    // interior skills. Use the prospect's identity, independent of roster slot.
    let mut random = ChaCha8Rng::from_seed(*blake3::hash(player.id.as_str().as_bytes()).as_bytes());
    player.attributes = generate_attributes(primary, false, &mut random)?;
    player.tendencies = generate_tendencies(primary, &mut random)?;
    if let Some(identity) = &prospect.identity {
        let a = &mut player.attributes;
        let strengths = match identity.archetype.as_str() {
            "Floor General" | "Point Forward" => Some((&mut a.passing, &mut a.ball_handling)),
            "Shot Creator" => Some((&mut a.ball_handling, &mut a.midrange)),
            "Movement Shooter" | "Stretch Big" => Some((&mut a.three_point, &mut a.free_throw)),
            "Two-Way Guard" | "Switch Defender" => Some((&mut a.perimeter_defense, &mut a.speed)),
            "Slashing Wing" | "Rim Runner" => Some((&mut a.finishing, &mut a.athleticism)),
            "Interior Anchor" => Some((&mut a.interior_defense, &mut a.defensive_rebounding)),
            _ => None,
        };
        if let Some((first, second)) = strengths {
            for rating in [first, second] {
                *rating = Rating::new(rating.value().max(78).saturating_add(6).min(99))?;
            }
        }
    }
    calibrate_attributes(&mut player.attributes, prospect.truth.current_ability)?;
    player.archetype = derive_skill_archetype(primary, &player.attributes);
    player.eligibility = match prospect.pool {
        RecruitingPool::HighSchool | RecruitingPool::International => PlayerEligibility {
            class_year: ClassYear::Freshman,
            seasons_played: 0,
            remaining_seasons: 4,
            redshirt_used: false,
            academic_eligible: true,
            transfer_eligible: true,
            status: EligibilityStatus::Eligible,
        },
        RecruitingPool::TransferPortal | RecruitingPool::JuniorCollege => PlayerEligibility {
            class_year: ClassYear::Junior,
            seasons_played: 2,
            remaining_seasons: 2,
            redshirt_used: false,
            academic_eligible: true,
            transfer_eligible: true,
            status: EligibilityStatus::Eligible,
        },
    };
    Ok(())
}

// Change how the newcomer plays, never his skill ratings. Blend with personal
// tendencies so two recruits with the same job still make different decisions.
fn apply_recruited_role(
    t: &mut sim_models::PlayerTendencies,
    role: sim_recruiting::CourtRole,
) -> Result<(), BasketballGenerationError> {
    use sim_recruiting::CourtRole::*;
    let lean = |current: Scale100, target: u16| {
        Scale100::new(((u16::from(current.value()) + target * 3) / 4) as u8)
    };
    match role {
        LeadGuard => {
            t.usage = lean(t.usage, 85)?;
            t.pick_and_roll_handler = lean(t.pick_and_roll_handler, 95)?;
            t.pass_versus_shoot = lean(t.pass_versus_shoot, 90)?;
        }
        CornerShooter => {
            t.three_point_frequency = lean(t.three_point_frequency, 98)?;
            t.catch_and_shoot = lean(t.catch_and_shoot, 98)?;
            t.drive_frequency = lean(t.drive_frequency, 15)?;
            t.rim_frequency = lean(t.rim_frequency, 15)?;
            t.midrange_frequency = lean(t.midrange_frequency, 10)?;
        }
        ShotCreator => {
            t.usage = lean(t.usage, 95)?;
            t.isolation_frequency = lean(t.isolation_frequency, 90)?;
            t.pull_up = lean(t.pull_up, 90)?;
        }
        Slasher => {
            t.drive_frequency = lean(t.drive_frequency, 95)?;
            t.rim_frequency = lean(t.rim_frequency, 95)?;
            t.transition_aggression = lean(t.transition_aggression, 90)?;
        }
        WingStopper => {
            t.on_ball_pressure = lean(t.on_ball_pressure, 95)?;
            t.usage = lean(t.usage, 35)?;
            t.transition_aggression = lean(t.transition_aggression, 80)?;
        }
        StretchBig => {
            t.three_point_frequency = lean(t.three_point_frequency, 85)?;
            t.pick_and_roll_screener = lean(t.pick_and_roll_screener, 90)?;
            t.catch_and_shoot = lean(t.catch_and_shoot, 85)?;
        }
        RollMan => {
            t.pick_and_roll_screener = lean(t.pick_and_roll_screener, 98)?;
            t.rim_frequency = lean(t.rim_frequency, 95)?;
            t.three_point_frequency = lean(t.three_point_frequency, 5)?;
        }
        PaintAnchor => {
            t.rebounding_commitment = lean(t.rebounding_commitment, 98)?;
            t.post_up_frequency = lean(t.post_up_frequency, 90)?;
            t.rim_frequency = lean(t.rim_frequency, 95)?;
        }
    }
    Ok(())
}

fn calibrate_attributes(
    attributes: &mut PlayerAttributes,
    current_ability: u16,
) -> Result<(), BasketballGenerationError> {
    let target = (sim_recruiting::roster_grade(current_ability) / 10) as i16;
    let delta = target - i16::from(attributes.average());
    let shift = |rating: Rating| {
        Rating::new(
            (i16::from(rating.value()) + delta)
                .clamp(25, 99)
                .try_into()
                .expect("clamped recruit rating fits u8"),
        )
    };
    attributes.finishing = shift(attributes.finishing)?;
    attributes.midrange = shift(attributes.midrange)?;
    attributes.three_point = shift(attributes.three_point)?;
    attributes.free_throw = shift(attributes.free_throw)?;
    attributes.ball_handling = shift(attributes.ball_handling)?;
    attributes.passing = shift(attributes.passing)?;
    attributes.perimeter_defense = shift(attributes.perimeter_defense)?;
    attributes.interior_defense = shift(attributes.interior_defense)?;
    attributes.offensive_rebounding = shift(attributes.offensive_rebounding)?;
    attributes.defensive_rebounding = shift(attributes.defensive_rebounding)?;
    attributes.speed = shift(attributes.speed)?;
    attributes.strength = shift(attributes.strength)?;
    attributes.athleticism = shift(attributes.athleticism)?;
    attributes.stamina = shift(attributes.stamina)?;
    attributes.basketball_iq = shift(attributes.basketball_iq)?;
    Ok(())
}

fn generate_newcomer_templates(
    universe: &UniverseSnapshot,
    rosters: &[ProgramRoster],
    save_seed: u64,
    next_season_year: u16,
) -> Result<Vec<Player>, BasketballGenerationError> {
    let digest =
        blake3::hash(format!("basketball-newcomers-v1|{save_seed}|{next_season_year}").as_bytes());
    let mut seed_bytes = [0_u8; 8];
    seed_bytes.copy_from_slice(&digest.as_bytes()[..8]);
    let mut random = ChaCha8Rng::seed_from_u64(u64::from_le_bytes(seed_bytes));
    let mut players = Vec::with_capacity(universe.programs.len() * GENERATED_ROSTER_SIZE);
    let cohort_offset = usize::from(next_season_year)
        .saturating_mul(universe.programs.len())
        .saturating_mul(GENERATED_ROSTER_SIZE);
    for (program, roster) in universe.programs.iter().zip(rosters) {
        for (roster_index, position) in ROSTER_POSITIONS
            .iter()
            .copied()
            .cycle()
            .take(roster.player_ids.len())
            .enumerate()
        {
            let player_index = players.len();
            players.push(generate_player(
                cohort_offset.saturating_add(player_index),
                roster_index,
                PlayerId::new(format!("ply_{:08}", player_index + 1))?,
                &program.location_name,
                position,
                &mut random,
            )?);
        }
    }
    Ok(players)
}

fn domain_seed(save_seed: u64) -> u64 {
    let digest = blake3::hash(format!("basketball-generator-v1|{save_seed}").as_bytes());
    let mut bytes = [0_u8; 8];
    bytes.copy_from_slice(&digest.as_bytes()[..8]);
    u64::from_le_bytes(bytes)
}

fn generate_player(
    player_index: usize,
    roster_index: usize,
    id: PlayerId,
    home_region: &str,
    primary_position: Position,
    random: &mut impl RngCore,
) -> Result<Player, BasketballGenerationError> {
    let elite = player_index.is_multiple_of(997);
    let attributes = generate_attributes(primary_position, elite, random)?;
    let tendencies = generate_tendencies(primary_position, random)?;
    let personality = generate_personality(random)?;
    let class_year = match player_index % 4 {
        0 => ClassYear::Freshman,
        1 => ClassYear::Sophomore,
        2 => ClassYear::Junior,
        _ => ClassYear::Senior,
    };
    let (seasons_played, remaining_seasons) = match class_year {
        ClassYear::Freshman => (0, 4),
        ClassYear::Sophomore => (1, 3),
        ClassYear::Junior => (2, 2),
        ClassYear::Senior => (3, 1),
        ClassYear::Graduate => (4, 1),
    };
    let secondary = secondary_position(primary_position, roster_index);
    let (height_inches, weight_pounds) = measurements_for(primary_position, random);
    let wingspan_inches = height_inches + 2 + (random.next_u32() % 7) as u8;

    Ok(Player {
        schema_version: PLAYER_SCHEMA_VERSION,
        id,
        identity: generated_identity(player_index, home_region),
        measurements: PlayerMeasurements {
            height_inches,
            weight_pounds,
            wingspan_inches,
            dominant_hand: if random.next_u32().is_multiple_of(8) {
                DominantHand::Left
            } else {
                DominantHand::Right
            },
        },
        positions: PlayerPositions {
            primary: primary_position,
            secondary: vec![secondary],
        },
        archetype: derive_skill_archetype(primary_position, &attributes),
        attributes,
        tendencies,
        personality,
        eligibility: PlayerEligibility {
            class_year,
            seasons_played,
            remaining_seasons,
            redshirt_used: false,
            academic_eligible: true,
            transfer_eligible: true,
            status: EligibilityStatus::Eligible,
        },
        health: PlayerHealth {
            availability: Availability::Available,
            durability: scale_between(random, 35, 95)?,
            short_term_fatigue: Scale100::new(0)?,
            long_term_workload: Scale100::new(0)?,
            injury: None,
        },
    })
}

fn generated_identity(player_index: usize, home_region: &str) -> PlayerIdentity {
    let first_index = player_index % FIRST_NAMES.len();
    let last_index = (player_index / FIRST_NAMES.len()) % LAST_NAMES.len();
    let middle_index =
        (player_index / (FIRST_NAMES.len() * LAST_NAMES.len())) % usize::from(b'Z' - b'A' + 1);
    let middle_initial = char::from(b'A' + middle_index as u8);
    PlayerIdentity {
        first_name: format!("{} {middle_initial}.", FIRST_NAMES[first_index]),
        last_name: LAST_NAMES[last_index].to_owned(),
        home_region: home_region.to_owned(),
        country: "United States".to_owned(),
    }
}

fn secondary_position(primary: Position, roster_index: usize) -> Position {
    match primary {
        Position::PointGuard => Position::ShootingGuard,
        Position::ShootingGuard if roster_index.is_multiple_of(2) => Position::PointGuard,
        Position::ShootingGuard => Position::SmallForward,
        Position::SmallForward if roster_index.is_multiple_of(2) => Position::ShootingGuard,
        Position::SmallForward => Position::PowerForward,
        Position::PowerForward if roster_index.is_multiple_of(2) => Position::SmallForward,
        Position::PowerForward => Position::Center,
        Position::Center => Position::PowerForward,
    }
}

fn measurements_for(primary: Position, random: &mut impl RngCore) -> (u8, u16) {
    let (minimum_height, height_range, base_weight) = match primary {
        Position::PointGuard => (70, 6, 165),
        Position::ShootingGuard => (73, 7, 180),
        Position::SmallForward => (76, 7, 200),
        Position::PowerForward => (79, 6, 220),
        Position::Center => (81, 7, 235),
    };
    let height = minimum_height + (random.next_u32() % height_range) as u8;
    let weight = base_weight + (random.next_u32() % 46) as u16;
    (height, weight)
}

fn generate_attributes(
    position: Position,
    elite: bool,
    random: &mut impl RngCore,
) -> Result<PlayerAttributes, BasketballGenerationError> {
    let bias = |target: Position, amount: i16| if position == target { amount } else { 0 };
    Ok(PlayerAttributes {
        finishing: generated_rating(
            random,
            bias(Position::SmallForward, 5)
                + bias(Position::PowerForward, 7)
                + bias(Position::Center, 8),
            elite,
        )?,
        midrange: generated_rating(random, bias(Position::ShootingGuard, 4), elite)?,
        three_point: generated_rating(
            random,
            bias(Position::PointGuard, 3) + bias(Position::ShootingGuard, 8),
            elite,
        )?,
        free_throw: generated_rating(
            random,
            bias(Position::PointGuard, 4) + bias(Position::ShootingGuard, 5),
            elite,
        )?,
        ball_handling: generated_rating(
            random,
            bias(Position::PointGuard, 10) + bias(Position::ShootingGuard, 4),
            elite,
        )?,
        passing: generated_rating(
            random,
            bias(Position::PointGuard, 10) + bias(Position::SmallForward, 2),
            elite,
        )?,
        perimeter_defense: generated_rating(
            random,
            bias(Position::ShootingGuard, 5) + bias(Position::SmallForward, 5),
            elite,
        )?,
        interior_defense: generated_rating(
            random,
            bias(Position::PowerForward, 7) + bias(Position::Center, 10),
            elite,
        )?,
        offensive_rebounding: generated_rating(
            random,
            bias(Position::PowerForward, 7) + bias(Position::Center, 10),
            elite,
        )?,
        defensive_rebounding: generated_rating(
            random,
            bias(Position::PowerForward, 8) + bias(Position::Center, 10),
            elite,
        )?,
        speed: generated_rating(
            random,
            bias(Position::PointGuard, 8) + bias(Position::ShootingGuard, 5),
            elite,
        )?,
        strength: generated_rating(
            random,
            bias(Position::PowerForward, 7) + bias(Position::Center, 10),
            elite,
        )?,
        athleticism: generated_rating(random, 2, elite)?,
        stamina: generated_rating(random, 3, elite)?,
        basketball_iq: generated_rating(random, 2, elite)?,
    })
}

fn generated_rating(
    random: &mut impl RngCore,
    bias: i16,
    elite: bool,
) -> Result<Rating, BasketballGenerationError> {
    let base = if elite {
        90 + (random.next_u32() % 7) as i16
    } else if random.next_u32() % 1_000 < 8 {
        88 + (random.next_u32() % 10) as i16
    } else {
        48 + (random.next_u32() % 39) as i16
    };
    Ok(Rating::new((base + bias).clamp(25, 99) as u8)?)
}

fn generate_tendencies(
    position: Position,
    random: &mut impl RngCore,
) -> Result<PlayerTendencies, BasketballGenerationError> {
    let tendency = |random: &mut dyn RngCore, center: u8| {
        let variance = (random.next_u32() % 31) as i16 - 15;
        Scale100::new((i16::from(center) + variance).clamp(0, 100) as u8)
    };
    let (rim, three, post, handler, screener, rebound) = match position {
        Position::PointGuard => (55, 55, 5, 85, 5, 15),
        Position::ShootingGuard => (50, 70, 5, 55, 5, 20),
        Position::SmallForward => (60, 55, 20, 30, 20, 40),
        Position::PowerForward => (70, 35, 55, 10, 65, 75),
        Position::Center => (85, 15, 75, 5, 85, 90),
    };
    Ok(PlayerTendencies {
        usage: tendency(random, 50)?,
        pass_versus_shoot: tendency(
            random,
            if position == Position::PointGuard {
                65
            } else {
                40
            },
        )?,
        rim_frequency: tendency(random, rim)?,
        midrange_frequency: tendency(random, 35)?,
        three_point_frequency: tendency(random, three)?,
        catch_and_shoot: tendency(
            random,
            if position == Position::PointGuard {
                40
            } else {
                65
            },
        )?,
        pull_up: tendency(
            random,
            if position <= Position::ShootingGuard {
                65
            } else {
                25
            },
        )?,
        drive_frequency: tendency(random, rim.saturating_sub(5))?,
        post_up_frequency: tendency(random, post)?,
        pick_and_roll_handler: tendency(random, handler)?,
        pick_and_roll_screener: tendency(random, screener)?,
        isolation_frequency: tendency(random, 35)?,
        off_ball_movement: tendency(random, 55)?,
        transition_aggression: tendency(random, 55)?,
        offensive_rebound_aggression: tendency(random, rebound)?,
        on_ball_pressure: tendency(
            random,
            if position <= Position::SmallForward {
                60
            } else {
                35
            },
        )?,
        help_aggression: tendency(
            random,
            if position >= Position::PowerForward {
                70
            } else {
                50
            },
        )?,
        steal_attempts: tendency(random, 45)?,
        block_attempts: tendency(random, if position == Position::Center { 80 } else { 35 })?,
        foul_aggression: tendency(random, 45)?,
        rebounding_commitment: tendency(random, rebound)?,
        switching_comfort: tendency(random, 50)?,
    })
}

fn generate_personality(
    random: &mut impl RngCore,
) -> Result<PlayerPersonality, BasketballGenerationError> {
    let drive = scale_between(random, 15, 95)?;
    let team_orientation = scale_between(random, 15, 95)?;
    let stability = scale_between(random, 15, 95)?;
    let coachability = scale_between(random, 15, 95)?;
    let presence = scale_between(random, 15, 95)?;
    let archetype = if presence.value() >= 78 && team_orientation.value() >= 65 {
        PersonalityArchetype::CultureSetter
    } else if presence.value() >= 80 && team_orientation.value() < 50 {
        PersonalityArchetype::VocalAlpha
    } else if stability.value() >= 78 && coachability.value() >= 65 {
        PersonalityArchetype::LoyalDeveloper
    } else if drive.value() >= 82 && team_orientation.value() < 45 {
        PersonalityArchetype::IndependentStar
    } else if stability.value() < 30 && drive.value() >= 70 {
        PersonalityArchetype::VolatileCompetitor
    } else if team_orientation.value() >= 75 {
        PersonalityArchetype::TeamFirstVeteran
    } else if presence.value() < 35 {
        PersonalityArchetype::ReservedSpecialist
    } else {
        PersonalityArchetype::LowMaintenanceRolePlayer
    };
    Ok(PlayerPersonality {
        drive,
        team_orientation,
        stability,
        coachability,
        presence,
        archetype,
    })
}

fn scale_between(
    random: &mut impl RngCore,
    minimum: u8,
    maximum: u8,
) -> Result<Scale100, BasketballGenerationError> {
    let width = u32::from(maximum - minimum) + 1;
    Ok(Scale100::new(minimum + (random.next_u32() % width) as u8)?)
}

fn derive_skill_archetype(position: Position, attributes: &PlayerAttributes) -> SkillArchetype {
    match position {
        Position::PointGuard if attributes.passing > attributes.three_point => {
            SkillArchetype::FloorGeneral
        }
        Position::PointGuard => SkillArchetype::ShotCreatingGuard,
        Position::ShootingGuard
            if attributes.perimeter_defense.value() + attributes.three_point.value() >= 150 =>
        {
            SkillArchetype::ThreeAndDGuard
        }
        Position::ShootingGuard => SkillArchetype::MovementShooter,
        Position::SmallForward
            if attributes.perimeter_defense.value() + attributes.three_point.value() >= 145 =>
        {
            SkillArchetype::ThreeAndDWing
        }
        Position::SmallForward if attributes.passing.value() >= 75 => SkillArchetype::PointForward,
        Position::SmallForward => SkillArchetype::SlashingWing,
        Position::PowerForward if attributes.three_point.value() >= 72 => {
            SkillArchetype::StretchForward
        }
        Position::PowerForward => SkillArchetype::Connector,
        Position::Center if attributes.interior_defense.value() >= 78 => {
            SkillArchetype::RimProtector
        }
        Position::Center if attributes.defensive_rebounding.value() >= 78 => {
            SkillArchetype::ReboundingBig
        }
        Position::Center => SkillArchetype::InteriorScorer,
    }
}

fn generate_coach(
    coach_index: usize,
    id: CoachId,
    random: &mut impl RngCore,
) -> Result<Coach, BasketballGenerationError> {
    Ok(Coach {
        schema_version: COACH_SCHEMA_VERSION,
        id,
        first_name: FIRST_NAMES[coach_index % FIRST_NAMES.len()].to_owned(),
        last_name: LAST_NAMES[(coach_index / FIRST_NAMES.len()) % LAST_NAMES.len()].to_owned(),
        attributes: CoachAttributes {
            recruiting_relationships: generated_rating(random, 0, false)?,
            talent_evaluation: generated_rating(random, 0, false)?,
            player_development: generated_rating(random, 0, false)?,
            offensive_coaching: generated_rating(random, 0, false)?,
            defensive_coaching: generated_rating(random, 0, false)?,
            game_management: generated_rating(random, 0, false)?,
            adaptability: generated_rating(random, 0, false)?,
            motivation_and_culture: generated_rating(random, 0, false)?,
            fundraising_and_donor_influence: generated_rating(random, 0, false)?,
            media_and_reputation_management: generated_rating(random, 0, false)?,
        },
        preferred_offense: match random.next_u32() % 10 {
            0 => OffensiveSystem::Balanced,
            1 => OffensiveSystem::Motion,
            2 => OffensiveSystem::FiveOut,
            3 => OffensiveSystem::FourOutOneIn,
            4 => OffensiveSystem::PickAndRollHeavy,
            5 => OffensiveSystem::PostFocused,
            6 => OffensiveSystem::TransitionHeavy,
            7 => OffensiveSystem::PrincetonStyle,
            8 => OffensiveSystem::IsolationHeavy,
            _ => OffensiveSystem::DriveAndKick,
        },
        preferred_defense: match random.next_u32() % 10 {
            0 => DefensiveSystem::StandardMan,
            1 => DefensiveSystem::SwitchHeavyMan,
            2 => DefensiveSystem::DropCoverage,
            3 => DefensiveSystem::AggressiveHedge,
            4 => DefensiveSystem::PackLine,
            5 => DefensiveSystem::TwoThreeZone,
            6 => DefensiveSystem::ThreeTwoZone,
            7 => DefensiveSystem::OneThreeOneZone,
            8 => DefensiveSystem::MatchupZone,
            _ => DefensiveSystem::FullCourtPressure,
        },
        pace_preference: match random.next_u32() % 3 {
            0 => PacePreference::Deliberate,
            1 => PacePreference::Balanced,
            _ => PacePreference::Fast,
        },
        risk_tolerance: scale_between(random, 10, 90)?,
    })
}

#[cfg(test)]
mod tests {
    use std::collections::{BTreeMap, BTreeSet};

    use sim_models::{
        BasketballModelError, BasketballNewcomerSource, ClassYear, EligibilityStatus, Position,
        default_ruleset_v1,
    };
    use sim_recruiting::{CommitmentState, initialize_production_recruiting};

    use crate::{generate_fictional_universe, generate_season_snapshot};

    use super::{
        GENERATED_ROSTER_SIZE, generate_basketball_snapshot, rollover_basketball_snapshot,
    };

    #[test]
    fn generated_full_universe_rosters_satisfy_domain_invariants() {
        let universe = generate_fictional_universe(42).expect("universe");
        let rules = default_ruleset_v1(2026);
        let basketball =
            generate_basketball_snapshot(&universe, &rules, 42).expect("basketball snapshot");

        assert_eq!(basketball.coaches.len(), universe.programs.len());
        assert_eq!(basketball.rosters.len(), universe.programs.len());
        assert_eq!(basketball.rotations.len(), universe.programs.len());
        assert_eq!(
            basketball.players.len(),
            universe.programs.len() * GENERATED_ROSTER_SIZE
        );
        assert!(
            basketball
                .rosters
                .iter()
                .all(|roster| roster.player_ids.len() == GENERATED_ROSTER_SIZE)
        );
        basketball
            .validate(&universe, &rules)
            .expect("generated basketball state validates");
    }

    #[test]
    fn ratings_positions_classes_and_archetypes_have_varied_distributions() {
        let universe = generate_fictional_universe(9).expect("universe");
        let rules = default_ruleset_v1(2026);
        let basketball =
            generate_basketball_snapshot(&universe, &rules, 9).expect("basketball snapshot");
        let ratings = basketball
            .players
            .iter()
            .flat_map(|player| player.attributes.values())
            .map(sim_models::Rating::value)
            .collect::<Vec<_>>();
        let average =
            ratings.iter().map(|rating| u64::from(*rating)).sum::<u64>() / ratings.len() as u64;

        assert!(ratings.iter().all(|rating| (25..=99).contains(rating)));
        assert!(ratings.iter().any(|rating| *rating >= 95));
        assert!((55..=82).contains(&average));
        assert_eq!(
            basketball
                .players
                .iter()
                .map(|player| player.positions.primary)
                .collect::<BTreeSet<_>>(),
            Position::ALL.into_iter().collect()
        );
        assert_eq!(
            basketball
                .players
                .iter()
                .map(|player| player.eligibility.class_year)
                .collect::<BTreeSet<_>>(),
            [
                ClassYear::Freshman,
                ClassYear::Sophomore,
                ClassYear::Junior,
                ClassYear::Senior,
            ]
            .into_iter()
            .collect()
        );
        assert!(
            basketball
                .players
                .iter()
                .filter(|player| player.eligibility.class_year == ClassYear::Freshman)
                .any(|player| player.attributes.average() >= 90),
            "rare elite freshmen must be possible"
        );
        assert!(
            basketball
                .players
                .iter()
                .map(|player| player.archetype)
                .collect::<BTreeSet<_>>()
                .len()
                >= 8
        );
    }

    #[test]
    fn rotation_minutes_reconcile_by_program_and_position() {
        let universe = generate_fictional_universe(42).expect("universe");
        let rules = default_ruleset_v1(2026);
        let basketball =
            generate_basketball_snapshot(&universe, &rules, 42).expect("basketball snapshot");
        let expected_minutes =
            u16::from(rules.game.regulation_periods) * u16::from(rules.game.period_minutes);

        for rotation in &basketball.rotations {
            let mut by_position = BTreeMap::<Position, u16>::new();
            for assignment in &rotation.assignments {
                assert!(assignment.total_minutes <= expected_minutes);
                for minutes in &assignment.position_minutes {
                    *by_position.entry(minutes.position).or_default() += minutes.minutes;
                }
            }
            assert!(
                Position::ALL
                    .iter()
                    .all(|position| by_position.get(position) == Some(&expected_minutes))
            );
            assert_eq!(
                rotation
                    .assignments
                    .iter()
                    .map(|assignment| assignment.total_minutes)
                    .sum::<u16>(),
                expected_minutes * 5
            );
        }
    }

    #[test]
    fn snapshot_validation_rejects_roster_and_eligibility_tampering() {
        let universe = generate_fictional_universe(42).expect("universe");
        let rules = default_ruleset_v1(2026);
        let basketball =
            generate_basketball_snapshot(&universe, &rules, 42).expect("basketball snapshot");

        let mut duplicate_roster = basketball.clone();
        duplicate_roster.rosters[0].player_ids[1] =
            duplicate_roster.rosters[0].player_ids[0].clone();
        duplicate_roster.rosters[0].player_ids.sort();
        assert!(matches!(
            duplicate_roster.validate(&universe, &rules),
            Err(BasketballModelError::InvalidRoster(_))
        ));

        let mut ineligible_rotation = basketball;
        let assigned_id = ineligible_rotation.rotations[0].assignments[0]
            .player_id
            .clone();
        ineligible_rotation
            .players
            .iter_mut()
            .find(|player| player.id == assigned_id)
            .expect("assigned player")
            .eligibility
            .status = EligibilityStatus::Ineligible;
        assert!(matches!(
            ineligible_rotation.validate(&universe, &rules),
            Err(BasketballModelError::InvalidRotation(_))
        ));
    }

    #[test]
    fn same_seed_round_trips_exactly_and_other_seed_keeps_stable_ids() {
        let universe = generate_fictional_universe(42).expect("universe");
        let rules = default_ruleset_v1(2026);
        let first = generate_basketball_snapshot(&universe, &rules, 42).expect("first basketball");
        let repeated =
            generate_basketball_snapshot(&universe, &rules, 42).expect("repeated basketball");
        let serialized = serde_json::to_vec(&first).expect("serialize");
        let restored = serde_json::from_slice(&serialized).expect("deserialize");
        let different_universe = generate_fictional_universe(43).expect("different universe");
        let different = generate_basketball_snapshot(&different_universe, &rules, 43)
            .expect("different basketball");

        assert_eq!(first, repeated);
        assert_eq!(first, restored);
        assert_ne!(first, different);
        assert_eq!(
            first
                .players
                .iter()
                .map(|player| &player.id)
                .collect::<Vec<_>>(),
            different
                .players
                .iter()
                .map(|player| &player.id)
                .collect::<Vec<_>>()
        );
    }

    #[test]
    fn rollover_ages_returners_materializes_recruits_and_generates_true_freshmen() {
        let universe = generate_fictional_universe(42).expect("universe");
        let rules = default_ruleset_v1(2026);
        let world = crate::create_generated_world(42, 2026).expect("world");
        let season = generate_season_snapshot(&world).expect("season");
        let basketball =
            generate_basketball_snapshot(&universe, &rules, 42).expect("basketball snapshot");
        let program_id = universe.programs[0].id.clone();
        let roster = basketball
            .rosters
            .iter()
            .find(|roster| roster.program_id == program_id)
            .expect("program roster");
        let roster_players = roster
            .player_ids
            .iter()
            .map(|player_id| {
                basketball
                    .players
                    .iter()
                    .find(|player| &player.id == player_id)
                    .expect("rostered player")
            })
            .collect::<Vec<_>>();
        let returning = roster_players
            .iter()
            .find(|player| player.eligibility.class_year == ClassYear::Freshman)
            .expect("returning freshman");
        let departed_identities = roster_players
            .iter()
            .filter(|player| player.eligibility.class_year == ClassYear::Senior)
            .map(|player| player.identity.clone())
            .collect::<Vec<_>>();

        let mut recruiting =
            initialize_production_recruiting(&world, &season, &program_id).expect("recruiting");
        let recruitment = recruiting
            .prospects
            .values_mut()
            .find(|recruitment| recruitment.prospect.canonical_player_id.is_some())
            .expect("canonical recruit");
        let recruit_id = recruitment
            .prospect
            .canonical_player_id
            .clone()
            .expect("recruit player id");
        let mut offer = sim_recruiting::canonical_offer(
            program_id.as_str(),
            10_000_000,
            sim_recruiting::ExpectedRole::Rotation,
            vec![],
        );
        offer.court_role = Some(sim_recruiting::CourtRole::CornerShooter);
        recruitment
            .courtships
            .get_mut(program_id.as_str())
            .unwrap()
            .offer = Some(offer);
        recruitment.commitment = CommitmentState::Enrolled {
            program_id: program_id.to_string(),
            enrolled_season: 2027,
        };

        let rolled = rollover_basketball_snapshot(
            &basketball,
            &universe,
            &rules,
            42,
            2027,
            Some(&recruiting),
        )
        .expect("roll over basketball");
        let aged_returner = rolled
            .players
            .iter()
            .find(|player| player.id == returning.id)
            .expect("aged returner");
        assert_eq!(aged_returner.eligibility.class_year, ClassYear::Sophomore);
        assert_eq!(aged_returner.tendencies.usage, returning.tendencies.usage);
        assert_eq!(aged_returner.eligibility.seasons_played, 1);
        assert_eq!(aged_returner.eligibility.remaining_seasons, 3);
        assert!(
            rolled.players.iter().any(|player| player.id == recruit_id),
            "enrolled recruit must reach the destination roster"
        );
        let shooter = rolled.players.iter().find(|p| p.id == recruit_id).unwrap();
        let prospect = &recruiting.prospects[recruit_id.as_str()].prospect;
        let expected = sim_recruiting::roster_grade(prospect.truth.current_ability) / 10;
        assert!(u16::from(shooter.attributes.average()).abs_diff(expected) <= 3);
        let mut other = aged_returner.clone();
        super::materialize_recruit(&mut other, prospect).unwrap();
        assert_eq!(other.attributes, shooter.attributes);
        assert!(shooter.tendencies.three_point_frequency.value() >= 73);
        assert!(shooter.tendencies.catch_and_shoot.value() >= 73);
        assert!(shooter.tendencies.rim_frequency.value() <= 36);
        let fallback_newcomers = rolled
            .players
            .iter()
            .filter(|player| player.id.as_str().starts_with("ply_w2027"))
            .collect::<Vec<_>>();
        assert!(!fallback_newcomers.is_empty());
        let next = rollover_basketball_snapshot(&rolled, &universe, &rules, 42, 2028, None)
            .expect("returning class");
        let rookie = fallback_newcomers[0];
        let sophomore = next.players.iter().find(|p| p.id == rookie.id).unwrap();
        assert_eq!(
            sophomore.tendencies.usage.value(),
            rookie.tendencies.usage.value() + 10
        );
        assert!(fallback_newcomers.iter().all(|player| {
            player.eligibility.class_year == ClassYear::Freshman
                && player.eligibility.seasons_played == 0
                && player.eligibility.remaining_seasons == 4
                && !departed_identities.contains(&player.identity)
        }));
        assert_eq!(
            rolled
                .newcomer_records
                .iter()
                .filter(|record| matches!(
                    &record.source,
                    BasketballNewcomerSource::Recruited { .. }
                ))
                .count(),
            1,
            "the exact signed prospect must have one recruited provenance record"
        );
        assert_eq!(
            rolled
                .newcomer_records
                .iter()
                .filter(|record| matches!(
                    &record.source,
                    BasketballNewcomerSource::WalkOnContingency { .. }
                ))
                .count(),
            fallback_newcomers.len(),
            "every fabricated fallback must be an explicit walk-on contingency"
        );
        assert!(rolled.newcomer_records.iter().any(|record| {
            record.player_id == recruit_id
                && record.program_id == program_id
                && matches!(&record.source, BasketballNewcomerSource::Recruited { .. })
        }));
        assert_eq!(rolled.generator_seed, universe.generator_seed);
        rolled.validate(&universe, &rules).expect("valid rollover");
    }
}
