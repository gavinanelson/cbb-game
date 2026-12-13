use serde::{Deserialize, Serialize};
use sim_development::DevelopmentAuthorityIndex;
use sim_economy::EconomyState;
use sim_models::{SeasonPhase, SeasonSnapshot, WorldSnapshot};
use sim_recruiting::RecruitingState;
use sim_world::{CareersAuthorityIndex, ProgramsAuthorityIndex};

use crate::{
    CanonicalEntityId, CanonicalSeasonClock, DomainKind, DomainStateReference,
    ORCHESTRATOR_ENGINE_VERSION, ORCHESTRATOR_SCHEMA_VERSION, OrchestrationError,
    ProgramsStateReferenceSource, TypedIdRegistry, WorkflowPhase, careers_state_reference,
    development_state_reference, programs_state_reference, recruiting_state_reference,
    world_state_reference,
};

const PERSISTED_BOUNDARY_DIGEST_DOMAIN: &str =
    "cbb-dynasty/orchestrator-persisted-season-boundary/v1";
pub const DEVELOPMENT_UNINITIALIZED_BLOCKER: &str =
    "Development persistence and mutation are not initialized for this save";
pub const CAREERS_UNINTEGRATED_BLOCKER: &str =
    "Careers persistence and mutation are not integrated into the supported world-calendar window";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DomainResumeBoundary {
    pub domain: DomainKind,
    pub state_reference: Option<DomainStateReference>,
    pub blocker: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PersistedSeasonBoundary {
    pub schema_version: u16,
    pub engine_version: String,
    pub sequence: u64,
    pub previous_checkpoint_digest: Option<String>,
    pub id_registry: TypedIdRegistry,
    pub clock: CanonicalSeasonClock,
    pub domain_boundaries: Vec<DomainResumeBoundary>,
    pub source_world_revision: u64,
    pub source_season_revision: u64,
    pub source_world_digest: String,
    pub source_season_digest: String,
    pub authoritative_digest: String,
}

pub fn workflow_phase_for_world_phase(phase: SeasonPhase) -> WorkflowPhase {
    match phase {
        SeasonPhase::Offseason => WorkflowPhase::OffseasonReview,
        SeasonPhase::Preseason => WorkflowPhase::Preseason,
        SeasonPhase::NonConference => WorkflowPhase::NonConference,
        SeasonPhase::Conference => WorkflowPhase::Conference,
        SeasonPhase::ConferenceTournament => WorkflowPhase::ConferenceTournament,
        SeasonPhase::NationalPostseason => WorkflowPhase::NationalPostseason,
        SeasonPhase::SeasonArchive => WorkflowPhase::ArchiveRollover,
    }
}

pub fn create_persisted_season_boundary(
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    sequence: u64,
    previous_checkpoint_digest: Option<String>,
) -> Result<PersistedSeasonBoundary, OrchestrationError> {
    create_persisted_season_boundary_internal(
        world,
        season,
        None,
        None,
        None,
        None,
        sequence,
        previous_checkpoint_digest,
    )
}

pub fn advance_persisted_season_boundary_preserving_supplemental(
    previous: &PersistedSeasonBoundary,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
) -> Result<PersistedSeasonBoundary, OrchestrationError> {
    advance_persisted_season_boundary_with_programs(previous, world, season, None)
}

/// Install the transaction's validated Programs index before checking the new
/// clock. Earlier rotation writes could leave its observation one edit behind.
/// Preserve the actual parent digest and verify both original seals first.
pub fn advance_persisted_season_boundary_with_programs(
    previous: &PersistedSeasonBoundary,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    programs: Option<&ProgramsAuthorityIndex>,
) -> Result<PersistedSeasonBoundary, OrchestrationError> {
    if previous.schema_version != ORCHESTRATOR_SCHEMA_VERSION
        || previous.engine_version != ORCHESTRATOR_ENGINE_VERSION
        || previous.authoritative_digest != persisted_season_boundary_digest(previous)?
    {
        return Err(OrchestrationError::InvalidInput(
            "previous persisted boundary failed integrity validation".to_owned(),
        ));
    }
    previous.clock.verify_authoritative_digest()?;
    let sequence = previous.sequence.checked_add(1).ok_or_else(|| {
        OrchestrationError::InvalidInput("persisted boundary sequence overflow".to_owned())
    })?;
    let mut next = create_persisted_season_boundary(
        world,
        season,
        sequence,
        Some(previous.authoritative_digest.clone()),
    )?;
    next.id_registry = previous.id_registry.clone();
    for next_domain in &mut next.domain_boundaries {
        if next_domain.domain == DomainKind::World {
            continue;
        }
        let previous_domain = previous
            .domain_boundaries
            .iter()
            .find(|candidate| candidate.domain == next_domain.domain)
            .ok_or_else(|| {
                OrchestrationError::InvalidInput(
                    "previous persisted boundary omits a required domain".to_owned(),
                )
            })?;
        *next_domain = previous_domain.clone();
    }
    next.clock.observations.extend(
        previous
            .clock
            .observations
            .iter()
            .filter(|observation| observation.domain != DomainKind::World)
            .cloned(),
    );
    next.clock
        .observations
        .sort_by_key(|observation| observation.domain);
    next.clock.reseal()?;
    next.authoritative_digest = persisted_season_boundary_digest(&next)?;
    if let Some(programs) = programs {
        validate_programs_source(programs, world, season)?;
        refresh_persisted_programs_boundary(&mut next, programs)?;
    }
    validate_persisted_season_boundary(&next, world, season)?;
    Ok(next)
}

pub fn create_persisted_season_boundary_with_recruiting(
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    recruiting: &RecruitingState,
    sequence: u64,
    previous_checkpoint_digest: Option<String>,
) -> Result<PersistedSeasonBoundary, OrchestrationError> {
    create_persisted_season_boundary_internal(
        world,
        season,
        Some(recruiting),
        None,
        None,
        None,
        sequence,
        previous_checkpoint_digest,
    )
}

pub fn create_persisted_season_boundary_with_recruiting_and_economy(
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    recruiting: &RecruitingState,
    economy: &EconomyState,
    sequence: u64,
    previous_checkpoint_digest: Option<String>,
) -> Result<PersistedSeasonBoundary, OrchestrationError> {
    create_persisted_season_boundary_internal(
        world,
        season,
        Some(recruiting),
        Some(economy),
        None,
        None,
        sequence,
        previous_checkpoint_digest,
    )
}

pub fn create_persisted_season_boundary_with_recruiting_economy_and_development(
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    recruiting: &RecruitingState,
    economy: &EconomyState,
    development: &DevelopmentAuthorityIndex,
    sequence: u64,
    previous_checkpoint_digest: Option<String>,
) -> Result<PersistedSeasonBoundary, OrchestrationError> {
    create_persisted_season_boundary_internal(
        world,
        season,
        Some(recruiting),
        Some(economy),
        Some(development),
        None,
        sequence,
        previous_checkpoint_digest,
    )
}

#[allow(clippy::too_many_arguments)]
fn create_persisted_season_boundary_internal(
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    recruiting: Option<&RecruitingState>,
    economy: Option<&EconomyState>,
    development: Option<&DevelopmentAuthorityIndex>,
    programs: Option<&ProgramsAuthorityIndex>,
    sequence: u64,
    previous_checkpoint_digest: Option<String>,
) -> Result<PersistedSeasonBoundary, OrchestrationError> {
    if sequence == 0 && previous_checkpoint_digest.is_some()
        || sequence > 0 && previous_checkpoint_digest.is_none()
    {
        return Err(OrchestrationError::InvalidInput(
            "persisted boundary sequence and previous digest disagree".to_owned(),
        ));
    }
    if let Some(digest) = &previous_checkpoint_digest {
        validate_digest("previous checkpoint digest", digest)?;
    }

    let world_reference = world_state_reference(world, season)?;
    let source_world_digest = sim_world::authoritative_world_digest(world)
        .map_err(|error| adapter_error(DomainKind::World, error))?;
    let source_season_digest = sim_world::season_snapshot_digest(season, world)
        .map_err(|error| adapter_error(DomainKind::World, error))?;
    let mut clock = CanonicalSeasonClock::from_world(
        world,
        season,
        workflow_phase_for_world_phase(world.calendar.phase),
    )?;
    let mut id_registry = TypedIdRegistry::default();
    id_registry.register(
        DomainKind::World,
        "season",
        season.season_id.as_str(),
        CanonicalEntityId::Season(season.season_id.clone()),
    )?;
    for program in &world.universe.programs {
        id_registry.register(
            DomainKind::World,
            "program",
            program.id.as_str(),
            CanonicalEntityId::Program(program.id.clone()),
        )?;
        if recruiting.is_some() {
            id_registry.register(
                DomainKind::Recruiting,
                "program",
                program.id.as_str(),
                CanonicalEntityId::Program(program.id.clone()),
            )?;
        }
        if economy.is_some() {
            id_registry.register(
                DomainKind::Economy,
                "program",
                program.id.as_str(),
                CanonicalEntityId::Program(program.id.clone()),
            )?;
        }
        if development.is_some() {
            id_registry.register(
                DomainKind::Development,
                "program",
                program.id.as_str(),
                CanonicalEntityId::Program(program.id.clone()),
            )?;
        }
    }
    if let Some(recruiting) = recruiting {
        validate_recruiting_source(recruiting, world, season)?;
        for recruitment in recruiting.prospects.values() {
            let player_id = recruitment
                .prospect
                .canonical_player_id
                .as_ref()
                .ok_or_else(|| {
                    OrchestrationError::InvalidInput(format!(
                        "production prospect {} lacks a canonical player ID",
                        recruitment.prospect.id
                    ))
                })?;
            id_registry.register(
                DomainKind::Recruiting,
                "prospect",
                &recruitment.prospect.id,
                CanonicalEntityId::Player(player_id.clone()),
            )?;
        }
        clock.observe_recruiting(recruiting)?;
    }
    if let Some(economy) = economy {
        validate_economy_source(economy, world, season)?;
    }
    if let Some(development) = development {
        validate_development_source(development, world, season)?;
    }

    let recruiting_reference = recruiting.map(recruiting_state_reference).transpose()?;
    let economy_reference = economy
        .map(|state| crate::economy_state_reference(state, state.revision))
        .transpose()?;
    let development_reference = development.map(development_state_reference).transpose()?;
    let programs_reference = programs.map(programs_state_reference).transpose()?;
    let mut domain_boundaries = DomainKind::ALL
        .into_iter()
        .map(|domain| {
            if domain == DomainKind::World {
                DomainResumeBoundary {
                    domain,
                    state_reference: Some(world_reference.clone()),
                    blocker: None,
                }
            } else if domain == DomainKind::Recruiting {
                if let Some(state_reference) = &recruiting_reference {
                    DomainResumeBoundary {
                        domain,
                        state_reference: Some(state_reference.clone()),
                        blocker: None,
                    }
                } else {
                    DomainResumeBoundary {
                        domain,
                        state_reference: None,
                        blocker: Some(
                            "Recruiting persistence and mutation are not initialized for this save"
                                .to_owned(),
                        ),
                    }
                }
            } else if domain == DomainKind::Economy {
                if let Some(state_reference) = &economy_reference {
                    DomainResumeBoundary {
                        domain,
                        state_reference: Some(state_reference.clone()),
                        blocker: None,
                    }
                } else {
                    DomainResumeBoundary {
                        domain,
                        state_reference: None,
                        blocker: Some(
                            "Economy persistence and mutation are not initialized for this save"
                                .to_owned(),
                        ),
                    }
                }
            } else if domain == DomainKind::Development {
                if let Some(state_reference) = &development_reference {
                    DomainResumeBoundary {
                        domain,
                        state_reference: Some(state_reference.clone()),
                        blocker: None,
                    }
                } else {
                    DomainResumeBoundary {
                        domain,
                        state_reference: None,
                        blocker: Some(DEVELOPMENT_UNINITIALIZED_BLOCKER.to_owned()),
                    }
                }
            } else if domain == DomainKind::Programs {
                if let Some(state_reference) = &programs_reference {
                    DomainResumeBoundary {
                        domain,
                        state_reference: Some(state_reference.clone()),
                        blocker: None,
                    }
                } else {
                    DomainResumeBoundary {
                        domain,
                        state_reference: None,
                        blocker: Some(
                            "Programs persistence and mutation are not initialized for this save"
                                .to_owned(),
                        ),
                    }
                }
            } else if domain == DomainKind::Careers {
                DomainResumeBoundary {
                    domain,
                    state_reference: None,
                    blocker: Some(CAREERS_UNINTEGRATED_BLOCKER.to_owned()),
                }
            } else {
                DomainResumeBoundary {
                    domain,
                    state_reference: None,
                    blocker: Some(format!(
                        "{domain:?} persistence and mutation are not integrated into the supported world-calendar window"
                    )),
                }
            }
        })
        .collect::<Vec<_>>();
    domain_boundaries.sort_by_key(|boundary| boundary.domain);

    let mut boundary = PersistedSeasonBoundary {
        schema_version: ORCHESTRATOR_SCHEMA_VERSION,
        engine_version: ORCHESTRATOR_ENGINE_VERSION.to_owned(),
        sequence,
        previous_checkpoint_digest,
        id_registry,
        clock,
        domain_boundaries,
        source_world_revision: world.revision,
        source_season_revision: season.revision,
        source_world_digest,
        source_season_digest,
        authoritative_digest: String::new(),
    };
    boundary.authoritative_digest = persisted_season_boundary_digest(&boundary)?;
    validate_persisted_season_boundary_internal(
        &boundary,
        world,
        season,
        recruiting,
        economy,
        development,
        programs,
    )?;
    Ok(boundary)
}

pub fn validate_persisted_season_boundary(
    boundary: &PersistedSeasonBoundary,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
) -> Result<(), OrchestrationError> {
    validate_persisted_season_boundary_internal(boundary, world, season, None, None, None, None)
}

pub fn validate_persisted_season_boundary_with_programs(
    boundary: &PersistedSeasonBoundary,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    programs: &ProgramsAuthorityIndex,
) -> Result<(), OrchestrationError> {
    validate_persisted_season_boundary_internal(
        boundary,
        world,
        season,
        None,
        None,
        None,
        Some(programs),
    )
}

/// Refreshes Recruiting's reference and clock observation on a boundary whose
/// canonical World/Season clock has already advanced. The typed ID registry is
/// intentionally retained by the preserving advance that precedes this call.
pub fn refresh_persisted_recruiting_boundary(
    boundary: &mut PersistedSeasonBoundary,
    recruiting: &RecruitingState,
) -> Result<(), OrchestrationError> {
    if boundary.schema_version != ORCHESTRATOR_SCHEMA_VERSION
        || boundary.engine_version != ORCHESTRATOR_ENGINE_VERSION
        || boundary.authoritative_digest != persisted_season_boundary_digest(boundary)?
    {
        return Err(OrchestrationError::InvalidInput(
            "persisted boundary failed integrity validation before Recruiting refresh".to_owned(),
        ));
    }
    let mut next = boundary.clone();
    next.clock.observe_recruiting(recruiting)?;
    let recruiting_boundary = next
        .domain_boundaries
        .iter_mut()
        .find(|candidate| candidate.domain == DomainKind::Recruiting)
        .ok_or_else(|| {
            OrchestrationError::InvalidInput(
                "persisted boundary omits Recruiting domain".to_owned(),
            )
        })?;
    recruiting_boundary.state_reference = Some(recruiting_state_reference(recruiting)?);
    recruiting_boundary.blocker = None;
    next.authoritative_digest = persisted_season_boundary_digest(&next)?;
    *boundary = next;
    Ok(())
}

pub fn attach_persisted_programs_boundary<T: ProgramsStateReferenceSource + ?Sized>(
    boundary: &mut PersistedSeasonBoundary,
    programs: &T,
) -> Result<(), OrchestrationError> {
    if boundary.schema_version != ORCHESTRATOR_SCHEMA_VERSION
        || boundary.engine_version != ORCHESTRATOR_ENGINE_VERSION
        || boundary.authoritative_digest != persisted_season_boundary_digest(boundary)?
    {
        return Err(OrchestrationError::InvalidInput(
            "persisted boundary failed integrity validation before Programs attachment".to_owned(),
        ));
    }
    let programs_boundary = boundary
        .domain_boundaries
        .iter_mut()
        .find(|candidate| candidate.domain == DomainKind::Programs)
        .ok_or_else(|| {
            OrchestrationError::InvalidInput("persisted boundary omits Programs domain".to_owned())
        })?;
    programs_boundary.state_reference = Some(programs_state_reference(programs)?);
    programs_boundary.blocker = None;
    boundary.authoritative_digest = persisted_season_boundary_digest(boundary)?;
    Ok(())
}

pub fn refresh_persisted_programs_boundary(
    boundary: &mut PersistedSeasonBoundary,
    programs: &ProgramsAuthorityIndex,
) -> Result<(), OrchestrationError> {
    attach_persisted_programs_boundary(boundary, programs)?;
    let mut next = boundary.clone();
    next.clock.observe_programs_reference(
        programs.season,
        programs.day,
        programs.revision,
        programs.authoritative_digest.clone(),
    )?;
    next.authoritative_digest = persisted_season_boundary_digest(&next)?;
    *boundary = next;
    Ok(())
}

pub fn attach_persisted_economy_boundary(
    boundary: &mut PersistedSeasonBoundary,
    economy: &EconomyState,
) -> Result<(), OrchestrationError> {
    if boundary.schema_version != ORCHESTRATOR_SCHEMA_VERSION
        || boundary.engine_version != ORCHESTRATOR_ENGINE_VERSION
        || boundary.authoritative_digest != persisted_season_boundary_digest(boundary)?
    {
        return Err(OrchestrationError::InvalidInput(
            "persisted boundary failed integrity validation before Economy attachment".to_owned(),
        ));
    }
    economy
        .validate()
        .map_err(|error| adapter_error(DomainKind::Economy, error))?;
    let context = economy.production_context.as_ref().ok_or_else(|| {
        OrchestrationError::InvalidInput(
            "persisted economy state must have production context".to_owned(),
        )
    })?;
    if context.season_id.as_str() != boundary.clock.season_id.as_str()
        || context.season_year != boundary.clock.season_year
        || economy.current_season != boundary.clock.season_year
    {
        return Err(OrchestrationError::InvalidInput(
            "Economy attachment does not match the persisted season clock".to_owned(),
        ));
    }
    let bindings = economy
        .programs
        .keys()
        .map(|program_id| {
            let canonical = boundary.id_registry.resolve(
                DomainKind::World,
                "program",
                program_id,
                crate::CanonicalIdKind::Program,
            )?;
            Ok((program_id.clone(), canonical.clone()))
        })
        .collect::<Result<Vec<_>, OrchestrationError>>()?;
    for (program_id, canonical) in bindings {
        boundary
            .id_registry
            .register(DomainKind::Economy, "program", program_id, canonical)?;
    }
    let economy_boundary = boundary
        .domain_boundaries
        .iter_mut()
        .find(|candidate| candidate.domain == DomainKind::Economy)
        .ok_or_else(|| {
            OrchestrationError::InvalidInput("persisted boundary omits Economy domain".to_owned())
        })?;
    economy_boundary.state_reference =
        Some(crate::economy_state_reference(economy, economy.revision)?);
    economy_boundary.blocker = None;
    boundary.authoritative_digest = persisted_season_boundary_digest(boundary)?;
    Ok(())
}

pub fn attach_persisted_development_boundary(
    boundary: &mut PersistedSeasonBoundary,
    development: &DevelopmentAuthorityIndex,
) -> Result<(), OrchestrationError> {
    if boundary.schema_version != ORCHESTRATOR_SCHEMA_VERSION
        || boundary.engine_version != ORCHESTRATOR_ENGINE_VERSION
        || boundary.authoritative_digest != persisted_season_boundary_digest(boundary)?
    {
        return Err(OrchestrationError::InvalidInput(
            "persisted boundary failed integrity validation before Development attachment"
                .to_owned(),
        ));
    }
    development
        .verify_authoritative_digest()
        .map_err(|error| adapter_error(DomainKind::Development, error))?;
    let context = &development.production_context;
    if context.season_id != boundary.clock.season_id.as_str()
        || context.season_year != boundary.clock.season_year
    {
        return Err(OrchestrationError::InvalidInput(
            "Development attachment does not match the persisted season clock".to_owned(),
        ));
    }
    let mut next = boundary.clone();
    for program_id in development.programs.keys() {
        let world = next.id_registry.resolve(
            DomainKind::World,
            "program",
            program_id.as_str(),
            crate::CanonicalIdKind::Program,
        )?;
        if world != &CanonicalEntityId::Program(program_id.clone()) {
            return Err(OrchestrationError::InvalidInput(
                "Development attachment does not match the persisted World registry".to_owned(),
            ));
        }
        next.id_registry.register(
            DomainKind::Development,
            "program",
            program_id.as_str(),
            CanonicalEntityId::Program(program_id.clone()),
        )?;
    }
    let development_boundary = next
        .domain_boundaries
        .iter_mut()
        .find(|candidate| candidate.domain == DomainKind::Development)
        .ok_or_else(|| {
            OrchestrationError::InvalidInput(
                "persisted boundary omits Development domain".to_owned(),
            )
        })?;
    development_boundary.state_reference = Some(development_state_reference(development)?);
    development_boundary.blocker = None;
    next.authoritative_digest = persisted_season_boundary_digest(&next)?;
    *boundary = next;
    Ok(())
}

pub fn attach_persisted_careers_boundary(
    boundary: &mut PersistedSeasonBoundary,
    careers: &CareersAuthorityIndex,
) -> Result<(), OrchestrationError> {
    if boundary.schema_version != ORCHESTRATOR_SCHEMA_VERSION
        || boundary.engine_version != ORCHESTRATOR_ENGINE_VERSION
        || boundary.authoritative_digest != persisted_season_boundary_digest(boundary)?
    {
        return Err(OrchestrationError::InvalidInput(
            "persisted boundary failed integrity validation before Careers attachment".to_owned(),
        ));
    }
    careers
        .verify_authoritative_digest()
        .map_err(|error| adapter_error(DomainKind::Careers, error))?;
    if careers.production_context.season_id != boundary.clock.season_id.as_str()
        || careers.production_context.season_year != boundary.clock.season_year
    {
        return Err(OrchestrationError::InvalidInput(
            "Careers attachment does not match the persisted season clock".to_owned(),
        ));
    }
    let controlled_program = boundary.id_registry.resolve(
        DomainKind::World,
        "program",
        careers.production_context.controlled_program_id.as_str(),
        crate::CanonicalIdKind::Program,
    )?;
    if controlled_program.as_str() != careers.production_context.controlled_program_id {
        return Err(OrchestrationError::InvalidInput(
            "Careers attachment does not match the persisted World registry".to_owned(),
        ));
    }
    let careers_boundary = boundary
        .domain_boundaries
        .iter_mut()
        .find(|candidate| candidate.domain == DomainKind::Careers)
        .ok_or_else(|| {
            OrchestrationError::InvalidInput("persisted boundary omits Careers domain".to_owned())
        })?;
    careers_boundary.state_reference = Some(careers_state_reference(careers)?);
    careers_boundary.blocker = None;
    boundary.authoritative_digest = persisted_season_boundary_digest(boundary)?;
    Ok(())
}

pub fn refresh_persisted_careers_boundary(
    boundary: &mut PersistedSeasonBoundary,
    careers: &CareersAuthorityIndex,
) -> Result<(), OrchestrationError> {
    attach_persisted_careers_boundary(boundary, careers)?;
    let mut next = boundary.clone();
    next.clock.observe_careers_reference(
        careers.day,
        careers.revision,
        careers.authoritative_digest.clone(),
    )?;
    next.authoritative_digest = persisted_season_boundary_digest(&next)?;
    *boundary = next;
    Ok(())
}

pub fn validate_persisted_season_boundary_with_recruiting(
    boundary: &PersistedSeasonBoundary,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    recruiting: &RecruitingState,
) -> Result<(), OrchestrationError> {
    validate_persisted_season_boundary_internal(
        boundary,
        world,
        season,
        Some(recruiting),
        None,
        None,
        None,
    )
}

pub fn validate_persisted_season_boundary_with_recruiting_and_programs(
    boundary: &PersistedSeasonBoundary,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    recruiting: &RecruitingState,
    programs: &ProgramsAuthorityIndex,
) -> Result<(), OrchestrationError> {
    validate_persisted_season_boundary_internal(
        boundary,
        world,
        season,
        Some(recruiting),
        None,
        None,
        Some(programs),
    )
}

pub fn validate_persisted_season_boundary_with_recruiting_and_economy(
    boundary: &PersistedSeasonBoundary,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    recruiting: &RecruitingState,
    economy: &EconomyState,
) -> Result<(), OrchestrationError> {
    validate_persisted_season_boundary_internal(
        boundary,
        world,
        season,
        Some(recruiting),
        Some(economy),
        None,
        None,
    )
}

pub fn validate_persisted_season_boundary_with_economy(
    boundary: &PersistedSeasonBoundary,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    economy: &EconomyState,
) -> Result<(), OrchestrationError> {
    validate_persisted_season_boundary_internal(
        boundary,
        world,
        season,
        None,
        Some(economy),
        None,
        None,
    )
}

pub fn validate_persisted_season_boundary_with_economy_and_programs(
    boundary: &PersistedSeasonBoundary,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    economy: &EconomyState,
    programs: &ProgramsAuthorityIndex,
) -> Result<(), OrchestrationError> {
    validate_persisted_season_boundary_internal(
        boundary,
        world,
        season,
        None,
        Some(economy),
        None,
        Some(programs),
    )
}

pub fn validate_persisted_season_boundary_with_recruiting_economy_and_programs(
    boundary: &PersistedSeasonBoundary,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    recruiting: &RecruitingState,
    economy: &EconomyState,
    programs: &ProgramsAuthorityIndex,
) -> Result<(), OrchestrationError> {
    validate_persisted_season_boundary_internal(
        boundary,
        world,
        season,
        Some(recruiting),
        Some(economy),
        None,
        Some(programs),
    )
}

pub fn validate_persisted_season_boundary_with_recruiting_economy_and_development(
    boundary: &PersistedSeasonBoundary,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    recruiting: &RecruitingState,
    economy: &EconomyState,
    development: &DevelopmentAuthorityIndex,
) -> Result<(), OrchestrationError> {
    validate_persisted_season_boundary_internal(
        boundary,
        world,
        season,
        Some(recruiting),
        Some(economy),
        Some(development),
        None,
    )
}

pub fn advance_persisted_development_boundary(
    previous: &PersistedSeasonBoundary,
    development: &DevelopmentAuthorityIndex,
) -> Result<PersistedSeasonBoundary, OrchestrationError> {
    if previous.schema_version != ORCHESTRATOR_SCHEMA_VERSION
        || previous.engine_version != ORCHESTRATOR_ENGINE_VERSION
        || previous.authoritative_digest != persisted_season_boundary_digest(previous)?
    {
        return Err(OrchestrationError::InvalidInput(
            "previous persisted boundary failed integrity validation".to_owned(),
        ));
    }
    development
        .verify_authoritative_digest()
        .map_err(|error| adapter_error(DomainKind::Development, error))?;
    let mut next = previous.clone();
    for program_id in development.programs.keys() {
        let resolved = previous.id_registry.resolve(
            DomainKind::World,
            "program",
            program_id.as_str(),
            crate::CanonicalIdKind::Program,
        )?;
        if resolved != &CanonicalEntityId::Program(program_id.clone()) {
            return Err(OrchestrationError::InvalidInput(
                "development program authority does not match the previous World registry"
                    .to_owned(),
            ));
        }
        next.id_registry.register(
            DomainKind::Development,
            "program",
            program_id.as_str(),
            CanonicalEntityId::Program(program_id.clone()),
        )?;
    }
    next.sequence = next.sequence.checked_add(1).ok_or_else(|| {
        OrchestrationError::InvalidInput("persisted boundary sequence overflow".to_owned())
    })?;
    next.previous_checkpoint_digest = Some(previous.authoritative_digest.clone());
    let development_boundary = next
        .domain_boundaries
        .iter_mut()
        .find(|boundary| boundary.domain == DomainKind::Development)
        .ok_or_else(|| {
            OrchestrationError::InvalidInput(
                "persisted boundary omits development domain".to_owned(),
            )
        })?;
    development_boundary.state_reference = Some(development_state_reference(development)?);
    development_boundary.blocker = None;
    next.authoritative_digest = persisted_season_boundary_digest(&next)?;
    Ok(next)
}

pub fn advance_persisted_careers_boundary(
    previous: &PersistedSeasonBoundary,
    careers: &CareersAuthorityIndex,
) -> Result<PersistedSeasonBoundary, OrchestrationError> {
    if previous.schema_version != ORCHESTRATOR_SCHEMA_VERSION
        || previous.engine_version != ORCHESTRATOR_ENGINE_VERSION
        || previous.authoritative_digest != persisted_season_boundary_digest(previous)?
    {
        return Err(OrchestrationError::InvalidInput(
            "previous persisted boundary failed integrity validation".to_owned(),
        ));
    }
    careers
        .verify_authoritative_digest()
        .map_err(|error| adapter_error(DomainKind::Careers, error))?;
    let season = previous.id_registry.resolve(
        DomainKind::World,
        "season",
        careers.production_context.season_id.as_str(),
        crate::CanonicalIdKind::Season,
    )?;
    if season.as_str() != careers.production_context.season_id {
        return Err(OrchestrationError::InvalidInput(
            "Careers season witness does not match the previous boundary".to_owned(),
        ));
    }
    let program = previous.id_registry.resolve(
        DomainKind::World,
        "program",
        careers.production_context.controlled_program_id.as_str(),
        crate::CanonicalIdKind::Program,
    )?;
    if program.as_str() != careers.production_context.controlled_program_id {
        return Err(OrchestrationError::InvalidInput(
            "Careers controlled program does not match the previous boundary".to_owned(),
        ));
    }
    let mut next = previous.clone();
    next.sequence = next.sequence.checked_add(1).ok_or_else(|| {
        OrchestrationError::InvalidInput("persisted boundary sequence overflow".to_owned())
    })?;
    next.previous_checkpoint_digest = Some(previous.authoritative_digest.clone());
    let careers_boundary = next
        .domain_boundaries
        .iter_mut()
        .find(|boundary| boundary.domain == DomainKind::Careers)
        .ok_or_else(|| {
            OrchestrationError::InvalidInput("persisted boundary omits Careers domain".to_owned())
        })?;
    careers_boundary.state_reference = Some(careers_state_reference(careers)?);
    careers_boundary.blocker = None;
    next.authoritative_digest = persisted_season_boundary_digest(&next)?;
    Ok(next)
}

fn validate_persisted_season_boundary_internal(
    boundary: &PersistedSeasonBoundary,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    recruiting: Option<&RecruitingState>,
    economy: Option<&EconomyState>,
    development: Option<&DevelopmentAuthorityIndex>,
    programs: Option<&ProgramsAuthorityIndex>,
) -> Result<(), OrchestrationError> {
    if boundary.schema_version != ORCHESTRATOR_SCHEMA_VERSION {
        return Err(OrchestrationError::UnsupportedSchema(
            boundary.schema_version,
        ));
    }
    if boundary.engine_version != ORCHESTRATOR_ENGINE_VERSION
        || boundary.authoritative_digest != persisted_season_boundary_digest(boundary)?
    {
        return Err(OrchestrationError::InvalidInput(
            "persisted boundary engine version or digest is invalid".to_owned(),
        ));
    }
    if boundary.sequence == 0 && boundary.previous_checkpoint_digest.is_some()
        || boundary.sequence > 0 && boundary.previous_checkpoint_digest.is_none()
    {
        return Err(OrchestrationError::InvalidInput(
            "persisted boundary checkpoint chain is invalid".to_owned(),
        ));
    }
    if let Some(digest) = &boundary.previous_checkpoint_digest {
        validate_digest("previous checkpoint digest", digest)?;
    }

    let expected_world_digest = sim_world::authoritative_world_digest(world)
        .map_err(|error| adapter_error(DomainKind::World, error))?;
    let expected_season_digest = sim_world::season_snapshot_digest(season, world)
        .map_err(|error| adapter_error(DomainKind::World, error))?;
    if boundary.source_world_revision != world.revision
        || boundary.source_season_revision != season.revision
        || boundary.source_world_digest != expected_world_digest
        || boundary.source_season_digest != expected_season_digest
    {
        return Err(OrchestrationError::InvalidInput(
            "persisted boundary source revisions or digests do not match the save".to_owned(),
        ));
    }

    let mut expected_clock = CanonicalSeasonClock::from_world(
        world,
        season,
        workflow_phase_for_world_phase(world.calendar.phase),
    )?;
    if let Some(recruiting) = recruiting {
        validate_recruiting_source(recruiting, world, season)?;
        expected_clock.observe_recruiting(recruiting)?;
    }
    if let Some(economy) = economy {
        validate_economy_source(economy, world, season)?;
    }
    if let Some(development) = development {
        validate_development_source(development, world, season)?;
    }
    if let Some(programs) = programs {
        validate_programs_source(programs, world, season)?;
    }
    validate_clock_with_supplemental_observations(
        &boundary.clock,
        &expected_clock,
        &boundary.domain_boundaries,
    )?;
    let resolved_season = boundary.id_registry.resolve(
        DomainKind::World,
        "season",
        season.season_id.as_str(),
        crate::CanonicalIdKind::Season,
    )?;
    if resolved_season != &CanonicalEntityId::Season(season.season_id.clone()) {
        return Err(OrchestrationError::InvalidInput(
            "persisted season ID translation does not round-trip".to_owned(),
        ));
    }
    for program in &world.universe.programs {
        let resolved = boundary.id_registry.resolve(
            DomainKind::World,
            "program",
            program.id.as_str(),
            crate::CanonicalIdKind::Program,
        )?;
        if resolved != &CanonicalEntityId::Program(program.id.clone()) {
            return Err(OrchestrationError::InvalidInput(
                "persisted program ID translation does not round-trip".to_owned(),
            ));
        }
        if recruiting.is_some() {
            let resolved = boundary.id_registry.resolve(
                DomainKind::Recruiting,
                "program",
                program.id.as_str(),
                crate::CanonicalIdKind::Program,
            )?;
            if resolved != &CanonicalEntityId::Program(program.id.clone()) {
                return Err(OrchestrationError::InvalidInput(
                    "persisted recruiting program ID translation does not round-trip".to_owned(),
                ));
            }
        }
        if economy.is_some() {
            let resolved = boundary.id_registry.resolve(
                DomainKind::Economy,
                "program",
                program.id.as_str(),
                crate::CanonicalIdKind::Program,
            )?;
            if resolved != &CanonicalEntityId::Program(program.id.clone()) {
                return Err(OrchestrationError::InvalidInput(
                    "persisted economy program ID translation does not round-trip".to_owned(),
                ));
            }
        }
        if development.is_some() {
            let resolved = boundary.id_registry.resolve(
                DomainKind::Development,
                "program",
                program.id.as_str(),
                crate::CanonicalIdKind::Program,
            )?;
            if resolved != &CanonicalEntityId::Program(program.id.clone()) {
                return Err(OrchestrationError::InvalidInput(
                    "persisted development program ID translation does not round-trip".to_owned(),
                ));
            }
        }
    }
    if let Some(recruiting) = recruiting {
        for recruitment in recruiting.prospects.values() {
            let player_id = recruitment
                .prospect
                .canonical_player_id
                .as_ref()
                .ok_or_else(|| {
                    OrchestrationError::InvalidInput(format!(
                        "production prospect {} lacks a canonical player ID",
                        recruitment.prospect.id
                    ))
                })?;
            let resolved = boundary.id_registry.resolve(
                DomainKind::Recruiting,
                "prospect",
                &recruitment.prospect.id,
                crate::CanonicalIdKind::Player,
            )?;
            if resolved != &CanonicalEntityId::Player(player_id.clone()) {
                return Err(OrchestrationError::InvalidInput(
                    "persisted recruiting prospect ID translation does not round-trip".to_owned(),
                ));
            }
        }
    }
    let expected_binding_count = world.universe.programs.len()
        + 1
        + recruiting.map_or(0, |state| {
            world.universe.programs.len() + state.prospects.len()
        })
        + economy.map_or(0, |_| world.universe.programs.len());
    let expected_binding_count =
        expected_binding_count + development.map_or(0, |_| world.universe.programs.len());
    let has_unvalidated_integrated_domain = boundary.domain_boundaries.iter().any(|candidate| {
        candidate.state_reference.is_some()
            && candidate.domain != DomainKind::World
            && !(candidate.domain == DomainKind::Recruiting && recruiting.is_some())
            && !(candidate.domain == DomainKind::Economy && economy.is_some())
            && !(candidate.domain == DomainKind::Development && development.is_some())
            && !(candidate.domain == DomainKind::Programs && programs.is_some())
    });
    if boundary.id_registry.bindings().len() < expected_binding_count
        || (!has_unvalidated_integrated_domain
            && boundary.id_registry.bindings().len() != expected_binding_count)
    {
        return Err(OrchestrationError::InvalidInput(
            "persisted ID registry contains unexpected entries".to_owned(),
        ));
    }

    let expected_world_reference = world_state_reference(world, season)?;
    let expected_recruiting_reference = recruiting.map(recruiting_state_reference).transpose()?;
    let expected_economy_reference = economy
        .map(|state| crate::economy_state_reference(state, state.revision))
        .transpose()?;
    let expected_development_reference =
        development.map(development_state_reference).transpose()?;
    let expected_programs_reference = programs.map(programs_state_reference).transpose()?;
    if boundary.domain_boundaries.len() != DomainKind::ALL.len() {
        return Err(OrchestrationError::InvalidInput(
            "persisted boundary must account for every orchestration domain".to_owned(),
        ));
    }
    for (expected_domain, domain_boundary) in
        DomainKind::ALL.into_iter().zip(&boundary.domain_boundaries)
    {
        if domain_boundary.domain != expected_domain {
            return Err(OrchestrationError::InvalidInput(
                "persisted domain boundaries are not canonical".to_owned(),
            ));
        }
        if expected_domain == DomainKind::World {
            if domain_boundary.state_reference.as_ref() != Some(&expected_world_reference)
                || domain_boundary.blocker.is_some()
            {
                return Err(OrchestrationError::InvalidInput(
                    "world resume boundary is not authoritative".to_owned(),
                ));
            }
        } else if expected_domain == DomainKind::Recruiting
            && let Some(expected_reference) = &expected_recruiting_reference
        {
            if domain_boundary.state_reference.as_ref() != Some(expected_reference)
                || domain_boundary.blocker.is_some()
            {
                return Err(OrchestrationError::InvalidInput(
                    "recruiting resume boundary is not authoritative".to_owned(),
                ));
            }
        } else if expected_domain == DomainKind::Economy
            && let Some(expected_reference) = &expected_economy_reference
        {
            if domain_boundary.state_reference.as_ref() != Some(expected_reference)
                || domain_boundary.blocker.is_some()
            {
                return Err(OrchestrationError::InvalidInput(
                    "economy resume boundary is not authoritative".to_owned(),
                ));
            }
        } else if expected_domain == DomainKind::Development
            && let Some(expected_reference) = &expected_development_reference
        {
            if domain_boundary.state_reference.as_ref() != Some(expected_reference)
                || domain_boundary.blocker.is_some()
            {
                return Err(OrchestrationError::InvalidInput(
                    "development resume boundary is not authoritative".to_owned(),
                ));
            }
        } else if expected_domain == DomainKind::Programs
            && let Some(expected_reference) = &expected_programs_reference
        {
            if domain_boundary.state_reference.as_ref() != Some(expected_reference)
                || domain_boundary.blocker.is_some()
            {
                return Err(OrchestrationError::InvalidInput(
                    "programs resume boundary is not authoritative".to_owned(),
                ));
            }
        } else if let Some(state_reference) = &domain_boundary.state_reference {
            if state_reference.domain != expected_domain
                || state_reference.schema_version == 0
                || state_reference.state_version.trim().is_empty()
                || domain_boundary.blocker.is_some()
            {
                return Err(OrchestrationError::InvalidInput(format!(
                    "{expected_domain:?} supplemental resume boundary is invalid"
                )));
            }
            validate_digest(
                &format!("{expected_domain:?} supplemental state digest"),
                &state_reference.authoritative_digest,
            )?;
        } else if domain_boundary
            .blocker
            .as_ref()
            .is_none_or(|blocker| blocker.is_empty() || blocker.len() > 240)
        {
            return Err(OrchestrationError::InvalidInput(format!(
                "{expected_domain:?} must remain an explicit persistence blocker"
            )));
        }
    }
    Ok(())
}

fn validate_clock_with_supplemental_observations(
    clock: &CanonicalSeasonClock,
    expected: &CanonicalSeasonClock,
    domain_boundaries: &[DomainResumeBoundary],
) -> Result<(), OrchestrationError> {
    clock.verify_authoritative_digest()?;
    if clock.schema_version != expected.schema_version
        || clock.season_id != expected.season_id
        || clock.season_year != expected.season_year
        || clock.day != expected.day
        || clock.world_phase != expected.world_phase
        || clock.workflow_phase != expected.workflow_phase
        || expected
            .observations
            .iter()
            .any(|observation| !clock.observations.contains(observation))
        || clock
            .observations
            .windows(2)
            .any(|pair| pair[0].domain >= pair[1].domain)
    {
        return Err(OrchestrationError::InvalidInput(
            "persisted canonical clock does not match the save".to_owned(),
        ));
    }
    for observation in &clock.observations {
        if expected.observations.contains(observation) {
            continue;
        }
        if observation.domain == DomainKind::World
            || observation
                .observed_season_id
                .as_ref()
                .is_some_and(|season_id| season_id != &clock.season_id)
            || observation
                .observed_season_year
                .is_some_and(|season_year| season_year != clock.season_year)
            || observation.observed_day.is_some_and(|day| day > clock.day)
        {
            return Err(OrchestrationError::InvalidInput(
                "supplemental canonical clock observation does not match the save".to_owned(),
            ));
        }
        let state_reference = domain_boundaries
            .iter()
            .find(|boundary| boundary.domain == observation.domain)
            .and_then(|boundary| {
                if boundary.blocker.is_none() {
                    boundary.state_reference.as_ref()
                } else {
                    None
                }
            })
            .ok_or_else(|| {
                OrchestrationError::InvalidInput(
                    "supplemental clock observation lacks an authoritative domain reference"
                        .to_owned(),
                )
            })?;
        if observation.source_revision != state_reference.revision
            || observation.source_digest != state_reference.authoritative_digest
        {
            return Err(OrchestrationError::InvalidInput(
                "supplemental clock observation does not match its domain reference".to_owned(),
            ));
        }
    }
    Ok(())
}

fn validate_programs_source(
    programs: &ProgramsAuthorityIndex,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
) -> Result<(), OrchestrationError> {
    if programs.season != season.season_year
        || programs.day > world.calendar.day_of_season
        || programs.program_count
            != u32::try_from(world.universe.programs.len()).map_err(|_| {
                OrchestrationError::InvalidInput(
                    "world program count exceeds Programs persistence capacity".to_owned(),
                )
            })?
        || programs.production_context.season_id != season.season_id.as_str()
        || programs.production_context.season_year != season.season_year
        || !world
            .universe
            .programs
            .iter()
            .any(|program| program.id.as_str() == programs.production_context.controlled_program_id)
    {
        return Err(OrchestrationError::InvalidInput(
            "programs source identity does not match the loaded world and season".to_owned(),
        ));
    }
    programs_state_reference(programs)?;
    Ok(())
}

fn validate_development_source(
    development: &DevelopmentAuthorityIndex,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
) -> Result<(), OrchestrationError> {
    development
        .verify_authoritative_digest()
        .map_err(|error| adapter_error(DomainKind::Development, error))?;
    let context = &development.production_context;
    if context.season_id != season.season_id.as_str()
        || context.season_year != season.season_year
        || development.programs.len() != world.universe.programs.len()
        || !world
            .universe
            .programs
            .iter()
            .any(|program| program.id == context.user_program_id)
        || world
            .universe
            .programs
            .iter()
            .any(|program| !development.programs.contains_key(&program.id))
    {
        return Err(OrchestrationError::InvalidInput(
            "development source identity does not match the loaded world and season".to_owned(),
        ));
    }
    Ok(())
}

fn validate_economy_source(
    economy: &EconomyState,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
) -> Result<(), OrchestrationError> {
    economy
        .validate()
        .map_err(|error| adapter_error(DomainKind::Economy, error))?;
    let context = economy.production_context.as_ref().ok_or_else(|| {
        OrchestrationError::InvalidInput(
            "persisted economy state must have production context".to_owned(),
        )
    })?;
    if context.season_id != season.season_id
        || context.season_year != season.season_year
        || economy.current_season != season.season_year
        || !world
            .universe
            .programs
            .iter()
            .any(|program| program.id == context.user_program_id)
        || economy.programs.len() != world.universe.programs.len()
        || world
            .universe
            .programs
            .iter()
            .any(|program| !economy.programs.contains_key(program.id.as_str()))
    {
        return Err(OrchestrationError::InvalidInput(
            "economy source identity does not match the loaded world and season".to_owned(),
        ));
    }
    Ok(())
}

fn validate_recruiting_source(
    recruiting: &RecruitingState,
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
) -> Result<(), OrchestrationError> {
    recruiting
        .validate()
        .map_err(|error| adapter_error(DomainKind::Recruiting, error))?;
    let context = recruiting.production_context.as_ref().ok_or_else(|| {
        OrchestrationError::InvalidInput(
            "persisted recruiting state must have production cycle context".to_owned(),
        )
    })?;
    let observed_day = context
        .anchor_day
        .saturating_add(recruiting.week.saturating_mul(7));
    if context.season_id != season.season_id
        || context.season_year != season.season_year
        || observed_day > season.current_day
        || season.current_day >= observed_day.saturating_add(7)
        || !world
            .universe
            .programs
            .iter()
            .any(|program| program.id == context.user_program_id)
    {
        return Err(OrchestrationError::InvalidInput(
            "recruiting cycle source identity does not match the loaded world and season"
                .to_owned(),
        ));
    }
    Ok(())
}

pub fn persisted_season_boundary_digest(
    boundary: &PersistedSeasonBoundary,
) -> Result<String, OrchestrationError> {
    let bytes = serde_json::to_vec(&(
        PERSISTED_BOUNDARY_DIGEST_DOMAIN,
        boundary.schema_version,
        &boundary.engine_version,
        boundary.sequence,
        &boundary.previous_checkpoint_digest,
        &boundary.id_registry,
        &boundary.clock,
        &boundary.domain_boundaries,
        boundary.source_world_revision,
        boundary.source_season_revision,
        &boundary.source_world_digest,
        &boundary.source_season_digest,
    ))
    .map_err(|error| OrchestrationError::Serialization(error.to_string()))?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

fn validate_digest(label: &str, value: &str) -> Result<(), OrchestrationError> {
    if value.len() != 64
        || !value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
    {
        return Err(OrchestrationError::InvalidInput(format!(
            "{label} must be a lowercase hexadecimal digest"
        )));
    }
    Ok(())
}

fn adapter_error(domain: DomainKind, error: impl std::fmt::Display) -> OrchestrationError {
    OrchestrationError::DomainAdapter {
        domain,
        message: error.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn world_successor_preserves_every_supplemental_resume_shape() {
        let world = sim_world::create_generated_world(9_101, 2026).expect("world");
        let season = sim_world::generate_season_snapshot(&world).expect("season");
        let mut previous =
            create_persisted_season_boundary(&world, &season, 0, None).expect("boundary");
        for resume in &mut previous.domain_boundaries {
            if resume.domain == DomainKind::World {
                continue;
            }
            resume.state_reference = Some(DomainStateReference {
                domain: resume.domain,
                schema_version: 1,
                state_version: "test-state-v1".to_owned(),
                revision: 7,
                authoritative_digest: "a".repeat(64),
            });
            resume.blocker = None;
        }
        previous.authoritative_digest =
            persisted_season_boundary_digest(&previous).expect("reseal previous");
        validate_persisted_season_boundary(&previous, &world, &season).expect("validate previous");

        let mut next_season = season.clone();
        next_season.revision += 1;
        let next = advance_persisted_season_boundary_preserving_supplemental(
            &previous,
            &world,
            &next_season,
        )
        .expect("advance boundary");
        assert_eq!(next.sequence, 1);
        assert_eq!(
            next.previous_checkpoint_digest.as_deref(),
            Some(previous.authoritative_digest.as_str())
        );
        assert_eq!(
            next.domain_boundaries
                .iter()
                .filter(|resume| resume.domain != DomainKind::World)
                .collect::<Vec<_>>(),
            previous
                .domain_boundaries
                .iter()
                .filter(|resume| resume.domain != DomainKind::World)
                .collect::<Vec<_>>()
        );
        validate_persisted_season_boundary(&next, &world, &next_season)
            .expect("validate successor");
    }

    #[test]
    fn economy_attachment_requires_the_exact_persisted_season_clock() {
        let world = sim_world::create_generated_world(9_102, 2026).expect("world");
        let season = sim_world::generate_season_snapshot(&world).expect("season");
        let program_id = world.universe.programs[0].id.clone();
        let economy = sim_economy::initialize_production_economy(&world, &season, &program_id)
            .expect("economy");
        let mut boundary =
            create_persisted_season_boundary(&world, &season, 0, None).expect("boundary");

        attach_persisted_economy_boundary(&mut boundary, &economy).expect("attach economy");
        let reference = boundary
            .domain_boundaries
            .iter()
            .find(|candidate| candidate.domain == DomainKind::Economy)
            .expect("economy boundary");
        assert_eq!(
            reference.state_reference.as_ref(),
            Some(&crate::economy_state_reference(&economy, economy.revision).expect("reference"))
        );
        assert_eq!(reference.blocker, None);
        validate_persisted_season_boundary(&boundary, &world, &season)
            .expect("attached boundary validates");

        let mut wrong_season = economy;
        wrong_season.current_season += 1;
        let context = wrong_season
            .production_context
            .as_mut()
            .expect("production context");
        context.season_year += 1;
        context.season_id =
            sim_models::SeasonId::new("ssn_00002027").expect("next season identity");
        assert!(attach_persisted_economy_boundary(&mut boundary, &wrong_season).is_err());
    }

    #[test]
    fn development_attachment_registers_exact_programs_and_is_atomic_on_conflict() {
        let world = sim_world::create_generated_world(9_103, 2026).expect("world");
        let season = sim_world::generate_season_snapshot(&world).expect("season");
        let basketball =
            sim_world::generate_basketball_snapshot(&world.universe, &world.ruleset, 9_103)
                .expect("basketball");
        let program_id = world.universe.programs[0].id.clone();
        let development = sim_development::initialize_production_development(
            &world,
            &season,
            &basketball,
            &program_id,
        )
        .expect("development");
        let mut boundary =
            create_persisted_season_boundary(&world, &season, 0, None).expect("boundary");
        attach_persisted_development_boundary(&mut boundary, &development.index)
            .expect("attach Development");
        let reference = boundary
            .domain_boundaries
            .iter()
            .find(|candidate| candidate.domain == DomainKind::Development)
            .expect("Development boundary");
        assert_eq!(
            reference.state_reference.as_ref(),
            Some(&development_state_reference(&development.index).expect("reference"))
        );
        assert_eq!(reference.blocker, None);
        for program_id in development.index.programs.keys() {
            assert_eq!(
                boundary
                    .id_registry
                    .resolve(
                        DomainKind::Development,
                        "program",
                        program_id.as_str(),
                        crate::CanonicalIdKind::Program,
                    )
                    .expect("Development program mapping"),
                &CanonicalEntityId::Program(program_id.clone())
            );
        }

        let mut conflicting =
            create_persisted_season_boundary(&world, &season, 0, None).expect("conflict boundary");
        conflicting
            .id_registry
            .register(
                DomainKind::Development,
                "program",
                program_id.as_str(),
                CanonicalEntityId::Program(world.universe.programs[1].id.clone()),
            )
            .expect("conflicting seed mapping");
        conflicting.authoritative_digest =
            persisted_season_boundary_digest(&conflicting).expect("conflict digest");
        let before = conflicting.clone();
        assert!(
            attach_persisted_development_boundary(&mut conflicting, &development.index).is_err()
        );
        assert_eq!(conflicting, before);
    }
}
