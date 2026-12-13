//! Deterministic construction of the careers authority from generated save identities.
//!
//! This adapter deliberately stores only stable player, program, coach, save, and season
//! identifiers. Display names remain owned by the generated world. Financial values are not
//! inferred here: retention and portal actions consume immutable quotes from the economy
//! authority at their public action boundary.

use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};
use sim_models::{
    BasketballSnapshot, EligibilityStatus, Player, ProgramId, RotationPlan, WorldSnapshot,
};
use thiserror::Error;

use crate::{
    CAREERS_SCHEMA_VERSION, CareerCalendar, CareersCompletedSeasonArchive, CareersError,
    CareersState, DraftEvaluationInputs, DraftState, EligibilityState, PlayerCareer, PortalState,
    TransferRiskInputs, engine::completed_season_archive_digest,
};

const PRODUCTION_SIMULATION_VERSION: &str = "careers-production-v1";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CareersAuthorityMode {
    Program,
    CoachCareer,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CareersProductionContext {
    pub source_save_id: String,
    pub source_world_revision: u64,
    pub source_basketball_revision: u64,
    pub season_id: String,
    pub season_year: u16,
    pub controlled_program_id: String,
    pub controlled_coach_id: String,
    pub authority_mode: CareersAuthorityMode,
}

#[derive(Debug, Error)]
pub enum ProductionCareersError {
    #[error("invalid generated source: {0}")]
    InvalidSource(String),
    #[error("controlled program not found: {0}")]
    ProgramNotFound(String),
    #[error("controlled program has no generated coach: {0}")]
    CoachNotFound(String),
    #[error(transparent)]
    Careers(#[from] CareersError),
}

/// Creates one career record for every generated rostered player.
///
/// The caller chooses Program or Coach Career authority, but both modes use the same Rust rules.
/// Authorization of user-controlled mutations remains an orchestration concern: Coach Career
/// mode does not gain ownership of institutional accounts or program identity through this state.
pub fn initialize_production_careers(
    world: &WorldSnapshot,
    basketball: &BasketballSnapshot,
    controlled_program_id: &ProgramId,
    authority_mode: CareersAuthorityMode,
) -> Result<CareersState, ProductionCareersError> {
    world
        .validate()
        .map_err(|error| ProductionCareersError::InvalidSource(error.to_string()))?;
    basketball
        .validate(&world.universe, &world.ruleset)
        .map_err(|error| ProductionCareersError::InvalidSource(error.to_string()))?;
    if !world
        .universe
        .programs
        .iter()
        .any(|program| &program.id == controlled_program_id)
    {
        return Err(ProductionCareersError::ProgramNotFound(
            controlled_program_id.to_string(),
        ));
    }

    let roster_by_program = basketball
        .rosters
        .iter()
        .map(|roster| (roster.program_id.as_str(), roster))
        .collect::<BTreeMap<_, _>>();
    let controlled_roster = roster_by_program
        .get(controlled_program_id.as_str())
        .ok_or_else(|| {
            ProductionCareersError::ProgramNotFound(controlled_program_id.to_string())
        })?;
    let controlled_coach_id = controlled_roster.head_coach_id.to_string();
    if !basketball
        .coaches
        .iter()
        .any(|coach| coach.id == controlled_roster.head_coach_id)
    {
        return Err(ProductionCareersError::CoachNotFound(
            controlled_program_id.to_string(),
        ));
    }

    let seed = production_seed(world, basketball);
    let calendar = production_calendar(world.ruleset.scheduling.season_length_days)?;
    let mut state = CareersState::new(
        PRODUCTION_SIMULATION_VERSION,
        seed,
        world.calendar.day_of_season,
        calendar,
    )?;
    state.production_context = Some(CareersProductionContext {
        source_save_id: world.save_id.to_string(),
        source_world_revision: world.revision,
        source_basketball_revision: basketball.revision,
        season_id: world.calendar.season_id.to_string(),
        season_year: world.calendar.season_year,
        controlled_program_id: controlled_program_id.to_string(),
        controlled_coach_id,
        authority_mode,
    });

    let players_by_id = basketball
        .players
        .iter()
        .map(|player| (player.id.as_str(), player))
        .collect::<BTreeMap<_, _>>();
    let coaches_by_id = basketball
        .coaches
        .iter()
        .map(|coach| (coach.id.as_str(), coach))
        .collect::<BTreeMap<_, _>>();
    let rotations_by_program = basketball
        .rotations
        .iter()
        .map(|rotation| (rotation.program_id.as_str(), rotation))
        .collect::<BTreeMap<_, _>>();
    let program_ids = world
        .universe
        .programs
        .iter()
        .map(|program| program.id.as_str())
        .collect::<BTreeSet<_>>();
    let program_locations = world
        .universe
        .programs
        .iter()
        .map(|program| (program.id.as_str(), program.location_name.as_str()))
        .collect::<BTreeMap<_, _>>();

    for roster in &basketball.rosters {
        let program_id = roster.program_id.to_string();
        let program_location = program_locations
            .get(roster.program_id.as_str())
            .ok_or_else(|| {
                ProductionCareersError::InvalidSource(format!(
                    "roster {} references a missing program",
                    roster.program_id
                ))
            })?;
        let coach = coaches_by_id
            .get(roster.head_coach_id.as_str())
            .ok_or_else(|| ProductionCareersError::CoachNotFound(program_id.clone()))?;
        let rotation = rotations_by_program
            .get(roster.program_id.as_str())
            .ok_or_else(|| {
                ProductionCareersError::InvalidSource(format!(
                    "program {} has no rotation",
                    roster.program_id
                ))
            })?;
        state.program_history.entry(program_id.clone()).or_default();
        for player_id in &roster.player_ids {
            let player = players_by_id.get(player_id.as_str()).ok_or_else(|| {
                ProductionCareersError::InvalidSource(format!(
                    "roster {} references missing player {}",
                    roster.program_id, player_id
                ))
            })?;
            let career = production_player(player, &program_id, program_location, coach, rotation);
            if state
                .players
                .insert(player_id.to_string(), career)
                .is_some()
            {
                return Err(ProductionCareersError::InvalidSource(format!(
                    "duplicate generated player {}",
                    player_id
                )));
            }
        }
    }

    if state.program_history.len() != program_ids.len()
        || state
            .program_history
            .keys()
            .any(|program_id| !program_ids.contains(program_id.as_str()))
    {
        return Err(ProductionCareersError::InvalidSource(
            "career program authority does not match the generated universe".to_owned(),
        ));
    }
    state.validate()?;
    Ok(state)
}

/// Preview the same staff estimates as initialization, using only the supplied
/// roster from a validated save. This snapshot has no persistence authority.
pub fn preview_roster_careers(
    world: &WorldSnapshot,
    basketball: &BasketballSnapshot,
    roster: &sim_models::ProgramRoster,
) -> Result<CareersState, ProductionCareersError> {
    let id = &roster.program_id;
    let program = world
        .universe
        .programs
        .iter()
        .find(|program| &program.id == id)
        .ok_or_else(|| ProductionCareersError::ProgramNotFound(id.to_string()))?;
    let coach = basketball
        .coaches
        .iter()
        .find(|coach| coach.id == roster.head_coach_id)
        .ok_or_else(|| ProductionCareersError::CoachNotFound(id.to_string()))?;
    let rotation = basketball
        .rotations
        .iter()
        .find(|rotation| &rotation.program_id == id)
        .ok_or_else(|| {
            ProductionCareersError::InvalidSource(format!("missing rotation for {id}"))
        })?;
    let mut state = CareersState::new(
        PRODUCTION_SIMULATION_VERSION,
        production_seed(world, basketball),
        world.calendar.day_of_season,
        production_calendar(world.ruleset.scheduling.season_length_days)?,
    )?;
    state.program_history.insert(id.to_string(), Vec::new());
    let members = roster.player_ids.iter().collect::<BTreeSet<_>>();
    for player in basketball
        .players
        .iter()
        .filter(|p| members.contains(&p.id))
    {
        let career =
            production_player(player, id.as_str(), &program.location_name, coach, rotation);
        state.players.insert(player.id.to_string(), career);
    }
    if state.players.len() != roster.player_ids.len() {
        return Err(ProductionCareersError::InvalidSource(format!(
            "incomplete roster for {id}"
        )));
    }
    state.validate()?;
    Ok(state)
}

pub fn rollover_production_careers(
    current: &CareersState,
    current_world: &WorldSnapshot,
    current_basketball: &BasketballSnapshot,
    next_world: &WorldSnapshot,
    next_basketball: &BasketballSnapshot,
) -> Result<CareersState, ProductionCareersError> {
    rollover_production_careers_at_checkpoint(
        current,
        current_world,
        current_basketball,
        next_world,
        next_basketball,
        current_world.revision,
    )
}

/// The production context records the immutable initialization revision.
/// Persisted campaigns prove it against their first journal checkpoint, and
/// prove the current world against the latest one before calling this function.
pub fn rollover_production_careers_at_checkpoint(
    current: &CareersState,
    current_world: &WorldSnapshot,
    current_basketball: &BasketballSnapshot,
    next_world: &WorldSnapshot,
    next_basketball: &BasketballSnapshot,
    initial_world_revision: u64,
) -> Result<CareersState, ProductionCareersError> {
    validate_rollover_source(
        current,
        current_world,
        current_basketball,
        initial_world_revision,
    )?;
    validate_next_rollover_witness(
        current_world,
        current_basketball,
        next_world,
        next_basketball,
    )?;
    let context = current
        .production_context
        .as_ref()
        .ok_or_else(|| invalid_source("Careers rollover requires production context"))?;
    let controlled_program_id = match context.authority_mode {
        CareersAuthorityMode::Program => next_world
            .universe
            .programs
            .iter()
            .find(|program| program.id.as_str() == context.controlled_program_id)
            .map(|program| program.id.clone())
            .ok_or_else(|| {
                ProductionCareersError::ProgramNotFound(context.controlled_program_id.clone())
            })?,
        CareersAuthorityMode::CoachCareer => {
            let assignments = next_basketball
                .rosters
                .iter()
                .filter(|roster| roster.head_coach_id.as_str() == context.controlled_coach_id)
                .collect::<Vec<_>>();
            if assignments.len() != 1 {
                return Err(invalid_source(
                    "Coach Career rollover requires exactly one next-season assignment proven by Basketball",
                ));
            }
            assignments[0].program_id.clone()
        }
    };

    let mut next = initialize_production_careers(
        next_world,
        next_basketball,
        &controlled_program_id,
        context.authority_mode,
    )?;
    let source_state_digest = current.authoritative_digest()?;
    let mut archive = CareersCompletedSeasonArchive {
        schema_version: CAREERS_SCHEMA_VERSION,
        season_id: context.season_id.clone(),
        season_year: context.season_year,
        completed_day: current.day,
        calendar: current.calendar.clone(),
        source_world_revision: context.source_world_revision,
        source_basketball_revision: context.source_basketball_revision,
        source_state_digest,
        players: current.players.clone(),
        program_history: current.program_history.clone(),
        archive_digest: String::new(),
    };
    archive.archive_digest = completed_season_archive_digest(&archive)?;

    for (player_id, next_player) in &mut next.players {
        let Some(previous) = current.players.get(player_id) else {
            continue;
        };
        next_player.original_program_id = previous.original_program_id.clone();
        next_player.retention_credit = previous.retention_credit;
    }
    next.schema_version = current.schema_version;
    next.simulation_version = current.simulation_version.clone();
    next.seed = current.seed;
    next.completed_season_archives = current.completed_season_archives.clone();
    next.completed_season_archives.push(archive);
    next.action_receipts.clear();
    next.validate()?;
    Ok(next)
}

fn validate_rollover_source(
    current: &CareersState,
    world: &WorldSnapshot,
    basketball: &BasketballSnapshot,
    initial_world_revision: u64,
) -> Result<(), ProductionCareersError> {
    current.validate()?;
    world
        .validate()
        .map_err(|error| ProductionCareersError::InvalidSource(error.to_string()))?;
    basketball
        .validate(&world.universe, &world.ruleset)
        .map_err(|error| ProductionCareersError::InvalidSource(error.to_string()))?;
    let context = current
        .production_context
        .as_ref()
        .ok_or_else(|| invalid_source("Careers rollover requires production context"))?;
    let rostered_player_ids = basketball
        .rosters
        .iter()
        .flat_map(|roster| roster.player_ids.iter().map(ToString::to_string))
        .collect::<BTreeSet<_>>();
    let basketball_player_ids = basketball
        .players
        .iter()
        .map(|player| player.id.to_string())
        .collect::<BTreeSet<_>>();
    let program_ids = world
        .universe
        .programs
        .iter()
        .map(|program| program.id.to_string())
        .collect::<BTreeSet<_>>();
    let controlled_roster = basketball
        .rosters
        .iter()
        .find(|roster| roster.program_id.as_str() == context.controlled_program_id)
        .ok_or_else(|| {
            ProductionCareersError::ProgramNotFound(context.controlled_program_id.clone())
        })?;
    if context.source_save_id != world.save_id.as_str()
        || context.source_world_revision != initial_world_revision
        || initial_world_revision > world.revision
        || context.source_basketball_revision != basketball.revision
        || context.season_id != world.calendar.season_id.as_str()
        || context.season_year != world.calendar.season_year
        || current.day != world.calendar.day_of_season
        || controlled_roster.head_coach_id.as_str() != context.controlled_coach_id
        || current.players.keys().cloned().collect::<BTreeSet<_>>() != basketball_player_ids
        || basketball_player_ids != rostered_player_ids
        || current
            .program_history
            .keys()
            .cloned()
            .collect::<BTreeSet<_>>()
            != program_ids
    {
        return Err(invalid_source(
            "current Careers authority does not exactly match its World and Basketball witnesses",
        ));
    }
    Ok(())
}

fn validate_next_rollover_witness(
    current_world: &WorldSnapshot,
    current_basketball: &BasketballSnapshot,
    next_world: &WorldSnapshot,
    next_basketball: &BasketballSnapshot,
) -> Result<(), ProductionCareersError> {
    next_world
        .validate()
        .map_err(|error| ProductionCareersError::InvalidSource(error.to_string()))?;
    next_basketball
        .validate(&next_world.universe, &next_world.ruleset)
        .map_err(|error| ProductionCareersError::InvalidSource(error.to_string()))?;
    let expected_world_revision = current_world
        .revision
        .checked_add(1)
        .ok_or_else(|| invalid_source("World revision overflow during Careers rollover"))?;
    let expected_basketball_revision = current_basketball
        .revision
        .checked_add(1)
        .ok_or_else(|| invalid_source("Basketball revision overflow during Careers rollover"))?;
    let expected_year = current_world
        .calendar
        .season_year
        .checked_add(1)
        .ok_or_else(|| invalid_source("season year overflow during Careers rollover"))?;
    if next_world.save_id != current_world.save_id
        || next_world.save_seed != current_world.save_seed
        || next_world.revision != expected_world_revision
        || next_world.universe != current_world.universe
        || next_world.ruleset != current_world.ruleset
        || next_world.rules_hash != current_world.rules_hash
        || next_world.calendar.season_year != expected_year
        || next_world.calendar.day_of_season != 0
        || next_world.calendar.season_id == current_world.calendar.season_id
        || next_basketball.revision != expected_basketball_revision
        || next_basketball.schema_version != current_basketball.schema_version
        || next_basketball.generator_version != current_basketball.generator_version
        || next_basketball.rng_version != current_basketball.rng_version
        || next_basketball.generator_seed != current_basketball.generator_seed
    {
        return Err(invalid_source(
            "next Careers witnesses must be the strict sequential World and Basketball authority",
        ));
    }
    Ok(())
}

fn invalid_source(message: impl Into<String>) -> ProductionCareersError {
    ProductionCareersError::InvalidSource(message.into())
}

/// Applies persisted Careers eligibility and departure decisions to the
/// Basketball view used by roster screens, live games, and season rollover.
///
/// Portal destinations are not invented here: until enrollment has a
/// cross-domain roster-placement commit, an active portal participant becomes
/// unavailable on the current roster. Final professional departures are marked
/// exhausted so the Basketball rollover cannot silently return them.
pub fn project_careers_status_onto_basketball(
    basketball: &BasketballSnapshot,
    careers: &CareersState,
) -> Result<BasketballSnapshot, ProductionCareersError> {
    careers.validate()?;
    let context = careers.production_context.as_ref().ok_or_else(|| {
        ProductionCareersError::InvalidSource(
            "Careers projection requires production context".to_owned(),
        )
    })?;
    if context.source_basketball_revision > basketball.revision {
        return Err(ProductionCareersError::InvalidSource(
            "Careers projection is newer than the Basketball authority".to_owned(),
        ));
    }
    let players = careers.players.values().cloned().collect::<Vec<_>>();
    project_player_careers_onto_basketball(basketball, &players)
}

/// Projects a validated, bounded set of player-career shards. This is the
/// efficient production path for the controlled roster.
pub fn project_player_careers_onto_basketball(
    basketball: &BasketballSnapshot,
    careers: &[PlayerCareer],
) -> Result<BasketballSnapshot, ProductionCareersError> {
    let mut career_ids = BTreeSet::new();
    for career in careers {
        if !career_ids.insert(career.player_id.as_str()) {
            return Err(ProductionCareersError::InvalidSource(
                "Careers projection contains duplicate player shards".to_owned(),
            ));
        }
    }
    let mut projected = basketball.clone();
    for career in careers {
        let player = projected
            .players
            .iter_mut()
            .find(|player| player.id.as_str() == career.player_id)
            .ok_or_else(|| {
                ProductionCareersError::InvalidSource(format!(
                    "Careers player {} is missing from Basketball",
                    career.player_id
                ))
            })?;
        player.eligibility.remaining_seasons = career.eligibility.remaining_seasons;
        player.eligibility.academic_eligible = career.eligibility.academically_eligible;
        player.eligibility.transfer_eligible = career.eligibility.transfer_eligible;

        let professional_departure = !career.eligibility.college_eligible
            || career.current_program_id.is_none()
            || matches!(
                career.draft_state,
                DraftState::DeclaredFinal { .. }
                    | DraftState::Selected { .. }
                    | DraftState::Undrafted { .. }
            );
        let active_portal_departure = matches!(
            career.portal_state,
            PortalState::Exploring { .. }
                | PortalState::Entered { .. }
                | PortalState::Contactable { .. }
                | PortalState::Committed { .. }
                | PortalState::Enrolled { .. }
        );
        player.eligibility.status = if professional_departure {
            player.eligibility.remaining_seasons = 0;
            EligibilityStatus::Exhausted
        } else if active_portal_departure || !career.eligibility.academically_eligible {
            EligibilityStatus::Ineligible
        } else if player.eligibility.status == EligibilityStatus::Ineligible {
            EligibilityStatus::Eligible
        } else {
            player.eligibility.status
        };
    }
    Ok(projected)
}

/// Produces a draft-evaluation input vector from authoritative generated basketball data.
///
/// Production and efficiency are conservative projections until season statistics become an
/// input to schema-v10 orchestration. This function never invents a second player identity.
pub fn production_draft_inputs(player: &Player, class_strength: u16) -> DraftEvaluationInputs {
    let ability = u16::from(player.attributes.average()) * 10;
    let measurements = measurement_score(player);
    let health = u16::from(player.health.durability.value()) * 10;
    let work = (u16::from(player.personality.drive.value())
        + u16::from(player.personality.coachability.value()))
        / 2
        * 10;
    let ambition = u16::from(player.personality.drive.value()) * 10;
    let exposure = ability.saturating_add(u16::from(player.personality.presence.value()) * 10) / 2;
    DraftEvaluationInputs {
        age: 18_u8.saturating_add(player.eligibility.seasons_played),
        measurements,
        current_ability: ability,
        projected_ceiling: ability
            .saturating_add(u16::from(player.eligibility.remaining_seasons) * 55)
            .min(1_000),
        production: ability.saturating_sub(35),
        efficiency: ability
            .saturating_add(u16::from(player.attributes.basketball_iq.value()) * 2)
            .min(1_000),
        competition: 650,
        exposure_performance: exposure,
        medical_durability: health,
        work_reputation: work,
        positional_scarcity: positional_scarcity(player),
        draft_class_strength: class_strength.min(1_000),
        professional_ambition: ambition,
        injury_risk: 1_000_u16.saturating_sub(health),
    }
}

fn production_player(
    player: &Player,
    program_id: &str,
    program_location: &str,
    coach: &sim_models::Coach,
    rotation: &RotationPlan,
) -> PlayerCareer {
    let minutes = rotation
        .assignments
        .iter()
        .find(|assignment| assignment.player_id == player.id)
        .map_or(0, |assignment| assignment.total_minutes);
    let ability = u16::from(player.attributes.average()) * 10;
    let stability = u16::from(player.personality.stability.value()) * 10;
    let team_orientation = u16::from(player.personality.team_orientation.value()) * 10;
    let coachability = u16::from(player.personality.coachability.value()) * 10;
    let coach_development = u16::from(coach.attributes.player_development.value()) * 10;
    let staff_information = u16::from(coach.attributes.talent_evaluation.value()) * 10;
    let risk_inputs = TransferRiskInputs {
        role_dissatisfaction: 900_u16.saturating_sub(minutes.min(40) * 22),
        coach_trust_deficit: 1_000_u16.saturating_sub(coachability),
        team_outlook_deficit: 450,
        // The economy authority replaces this neutral projection with a quoted market gap.
        compensation_market_gap: 500,
        development_confidence_deficit: 1_000_u16.saturating_sub(coach_development),
        teammate_conflict: 1_000_u16.saturating_sub(team_orientation) / 2,
        system_mismatch: deterministic_projection(player.id.as_str(), program_id, 480),
        location_pressure: if player.identity.home_region == program_location {
            50
        } else {
            180
        },
        discipline_academic_pressure: if player.eligibility.academic_eligible {
            50
        } else {
            850
        },
        outside_interest: ability.saturating_sub(350).min(650)
            + (900_u16.saturating_sub(minutes.min(40) * 20) / 3),
        stability,
        // Buyout friction remains neutral until an immutable economy quote is supplied.
        buyout_friction: 0,
        staff_information_confidence: staff_information,
    };
    let college_eligible = player.eligibility.status != EligibilityStatus::Exhausted
        && player.eligibility.remaining_seasons > 0;
    PlayerCareer {
        schema_version: CAREERS_SCHEMA_VERSION,
        player_id: player.id.to_string(),
        original_program_id: program_id.to_owned(),
        current_program_id: Some(program_id.to_owned()),
        eligibility: EligibilityState {
            remaining_seasons: player.eligibility.remaining_seasons,
            academically_eligible: player.eligibility.academic_eligible,
            transfer_eligible: player.eligibility.transfer_eligible,
            draft_test_return_available: college_eligible,
            college_eligible,
        },
        transfer_risk_inputs: risk_inputs,
        retention_credit: 0,
        portal_state: PortalState::NotInPortal,
        contacts: BTreeMap::new(),
        offers: BTreeMap::new(),
        mock_draft: None,
        mock_draft_history: Vec::new(),
        draft_state: DraftState::CollegeEligible,
        history: Vec::new(),
    }
}

fn production_calendar(season_length_days: u16) -> Result<CareerCalendar, ProductionCareersError> {
    if season_length_days <= 120 {
        return Err(ProductionCareersError::InvalidSource(
            "production season is too short for the career calendar".to_owned(),
        ));
    }
    Ok(CareerCalendar {
        portal_open_day: 10,
        portal_close_day: 20,
        portal_commitment_deadline: 25,
        enrollment_deadline: 30,
        draft_declaration_deadline: 100,
        draft_withdrawal_deadline: 110,
        draft_day: 120,
    })
}

fn production_seed(world: &WorldSnapshot, basketball: &BasketballSnapshot) -> u64 {
    let bytes = serde_json::to_vec(&(
        "cbb-game/careers-production/v1",
        &world.save_id,
        world.revision,
        basketball.revision,
        &world.calendar.season_id,
    ))
    .expect("typed careers seed serializes");
    let digest = blake3::hash(&bytes);
    u64::from_le_bytes(digest.as_bytes()[..8].try_into().expect("digest width"))
}

fn deterministic_projection(player_id: &str, program_id: &str, width: u16) -> u16 {
    let digest = blake3::hash(
        format!("cbb-game/careers-production-projection/v1|{player_id}|{program_id}").as_bytes(),
    );
    let raw = u16::from_le_bytes([digest.as_bytes()[0], digest.as_bytes()[1]]);
    260 + raw % width
}

fn measurement_score(player: &Player) -> u16 {
    let height = u16::from(player.measurements.height_inches).saturating_sub(60) * 20;
    let wingspan = u16::from(player.measurements.wingspan_inches)
        .saturating_sub(u16::from(player.measurements.height_inches))
        * 35;
    height.saturating_add(wingspan).min(1_000)
}

fn positional_scarcity(player: &Player) -> u16 {
    use sim_models::Position;
    match player.positions.primary {
        Position::PointGuard | Position::Center => 700,
        Position::ShootingGuard | Position::PowerForward => 570,
        Position::SmallForward => 640,
    }
}
