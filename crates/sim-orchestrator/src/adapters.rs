use serde::Serialize;
use sim_ai::{AiActionPlan, AiBoundarySnapshot};
use sim_careers::CareersState;
use sim_development::{
    DevelopmentAuthorityIndex, DevelopmentCheckpointResult, PairFamiliarity,
    PeopleCheckpointResult, RecoveryCheckpointResult,
};
use sim_economy::EconomyState;
use sim_editor::{ResolvedPackState, SavePackSnapshot};
use sim_models::{DetailedGameResult, SeasonSnapshot, WorldSnapshot};
use sim_postseason::{HistoryStore, PostseasonBracket, SeasonRollover, SelectionSnapshot};
use sim_programs::ProgramsState;
use sim_recruiting::RecruitingState;
use sim_world::{CareersAuthorityIndex, ProgramsAuthorityIndex};

use crate::{DomainKind, DomainStateReference, OrchestrationError};

pub fn world_state_reference(
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
) -> Result<DomainStateReference, OrchestrationError> {
    sim_world::validate_season_state(season, world)
        .map_err(|error| adapter(DomainKind::World, error))?;
    let world_digest = sim_world::authoritative_world_digest(world)
        .map_err(|error| adapter(DomainKind::World, error))?;
    let season_digest = sim_world::season_snapshot_digest(season, world)
        .map_err(|error| adapter(DomainKind::World, error))?;
    domain_reference(
        DomainKind::World,
        sim_models::WORLD_SCHEMA_VERSION,
        sim_models::SIMULATION_VERSION,
        world.revision.max(season.revision),
        &("world-and-season", world_digest, season_digest),
    )
}

pub fn recruiting_state_reference(
    state: &RecruitingState,
) -> Result<DomainStateReference, OrchestrationError> {
    state
        .validate()
        .map_err(|error| adapter(DomainKind::Recruiting, error))?;
    let authoritative_digest = state
        .authoritative_digest()
        .map_err(|error| adapter(DomainKind::Recruiting, error))?;
    checked_reference(
        DomainKind::Recruiting,
        state.schema_version,
        state.simulation_version.clone(),
        if state.production_context.is_some() {
            state.revision
        } else {
            u64::from(state.week)
        },
        authoritative_digest,
    )
}

pub fn economy_state_reference(
    state: &EconomyState,
    revision: u64,
) -> Result<DomainStateReference, OrchestrationError> {
    state
        .validate()
        .map_err(|error| adapter(DomainKind::Economy, error))?;
    let authoritative_digest = state
        .authoritative_digest()
        .map_err(|error| adapter(DomainKind::Economy, error))?;
    checked_reference(
        DomainKind::Economy,
        state.schema_version,
        state.simulation_version.clone(),
        revision,
        authoritative_digest,
    )
}

pub trait CareersStateReferenceSource {
    fn careers_state_reference(&self) -> Result<DomainStateReference, OrchestrationError>;
}

impl CareersStateReferenceSource for CareersState {
    fn careers_state_reference(&self) -> Result<DomainStateReference, OrchestrationError> {
        self.validate()
            .map_err(|error| adapter(DomainKind::Careers, error))?;
        let authoritative_digest = self
            .authoritative_digest()
            .map_err(|error| adapter(DomainKind::Careers, error))?;
        checked_reference(
            DomainKind::Careers,
            self.schema_version,
            self.simulation_version.clone(),
            u64::from(self.day),
            authoritative_digest,
        )
    }
}

impl CareersStateReferenceSource for CareersAuthorityIndex {
    fn careers_state_reference(&self) -> Result<DomainStateReference, OrchestrationError> {
        self.verify_authoritative_digest()
            .map_err(|error| adapter(DomainKind::Careers, error))?;
        checked_reference(
            DomainKind::Careers,
            self.schema_version,
            self.simulation_version.clone(),
            self.revision,
            self.authoritative_digest.clone(),
        )
    }
}

pub fn careers_state_reference<T: CareersStateReferenceSource + ?Sized>(
    state: &T,
) -> Result<DomainStateReference, OrchestrationError> {
    state.careers_state_reference()
}

pub trait ProgramsStateReferenceSource {
    fn programs_state_reference(&self) -> Result<DomainStateReference, OrchestrationError>;
}

impl ProgramsStateReferenceSource for ProgramsState {
    fn programs_state_reference(&self) -> Result<DomainStateReference, OrchestrationError> {
        self.validate()
            .map_err(|error| adapter(DomainKind::Programs, error))?;
        let authoritative_digest = self
            .authoritative_digest()
            .map_err(|error| adapter(DomainKind::Programs, error))?;
        checked_reference(
            DomainKind::Programs,
            self.schema_version,
            self.simulation_version.clone(),
            u64::from(self.day),
            authoritative_digest,
        )
    }
}

impl ProgramsStateReferenceSource for ProgramsAuthorityIndex {
    fn programs_state_reference(&self) -> Result<DomainStateReference, OrchestrationError> {
        checked_reference(
            DomainKind::Programs,
            self.schema_version,
            self.simulation_version.clone(),
            self.revision,
            self.authoritative_digest.clone(),
        )
    }
}

pub fn programs_state_reference<T: ProgramsStateReferenceSource + ?Sized>(
    state: &T,
) -> Result<DomainStateReference, OrchestrationError> {
    state.programs_state_reference()
}

pub fn people_checkpoint_reference(
    result: &PeopleCheckpointResult,
    revision: u64,
) -> Result<DomainStateReference, OrchestrationError> {
    if !sim_development::verify_people_checkpoint_digest(result) {
        return Err(adapter_message(
            DomainKind::Development,
            "people checkpoint digest does not verify",
        ));
    }
    checked_reference(
        DomainKind::Development,
        result.schema_version,
        sim_development::DEVELOPMENT_ENGINE_VERSION.to_owned(),
        revision,
        result.authoritative_digest.clone(),
    )
}

pub fn pair_familiarity_reference(
    familiarity: &PairFamiliarity,
    revision: u64,
) -> Result<DomainStateReference, OrchestrationError> {
    let recalculated = sim_development::recalculate_pair_familiarity(familiarity.clone())
        .map_err(|error| adapter(DomainKind::Development, error))?;
    if recalculated != *familiarity {
        return Err(adapter_message(
            DomainKind::Development,
            "pair familiarity is not the canonical public calculation",
        ));
    }
    domain_reference(
        DomainKind::Development,
        familiarity.schema_version,
        sim_development::DEVELOPMENT_ENGINE_VERSION,
        revision,
        &("pair-familiarity", familiarity),
    )
}

pub fn development_checkpoint_reference(
    result: &DevelopmentCheckpointResult,
    revision: u64,
) -> Result<DomainStateReference, OrchestrationError> {
    if !sim_development::verify_development_checkpoint_digest(result) {
        return Err(adapter_message(
            DomainKind::Development,
            "development checkpoint digest does not verify",
        ));
    }
    checked_reference(
        DomainKind::Development,
        result.schema_version,
        sim_development::DEVELOPMENT_ENGINE_VERSION.to_owned(),
        revision,
        result.authoritative_digest.clone(),
    )
}

pub fn development_state_reference(
    state: &DevelopmentAuthorityIndex,
) -> Result<DomainStateReference, OrchestrationError> {
    state
        .verify_authoritative_digest()
        .map_err(|error| adapter(DomainKind::Development, error))?;
    let authoritative_digest = state
        .authoritative_digest()
        .map_err(|error| adapter(DomainKind::Development, error))?;
    checked_reference(
        DomainKind::Development,
        state.schema_version,
        sim_development::DEVELOPMENT_ENGINE_VERSION.to_owned(),
        state.revision,
        authoritative_digest,
    )
}

pub fn recovery_checkpoint_reference(
    result: &RecoveryCheckpointResult,
    revision: u64,
) -> Result<DomainStateReference, OrchestrationError> {
    if !sim_development::verify_recovery_checkpoint_digest(result) {
        return Err(adapter_message(
            DomainKind::Development,
            "recovery checkpoint digest does not verify",
        ));
    }
    checked_reference(
        DomainKind::Development,
        result.schema_version,
        sim_development::DEVELOPMENT_ENGINE_VERSION.to_owned(),
        revision,
        result.authoritative_digest.clone(),
    )
}

pub fn selection_state_reference(
    selection: &SelectionSnapshot,
    revision: u64,
) -> Result<DomainStateReference, OrchestrationError> {
    sim_postseason::validate_selection_snapshot(selection)
        .map_err(|error| adapter(DomainKind::Postseason, error))?;
    checked_reference(
        DomainKind::Postseason,
        selection.schema_version,
        sim_postseason::POSTSEASON_ENGINE_VERSION.to_owned(),
        revision,
        selection.authoritative_digest.clone(),
    )
}

pub fn bracket_state_reference(
    bracket: &PostseasonBracket,
    revision: u64,
) -> Result<DomainStateReference, OrchestrationError> {
    sim_postseason::validate_bracket(bracket)
        .map_err(|error| adapter(DomainKind::Postseason, error))?;
    checked_reference(
        DomainKind::Postseason,
        bracket.schema_version,
        sim_postseason::POSTSEASON_ENGINE_VERSION.to_owned(),
        revision,
        bracket.authoritative_digest.clone(),
    )
}

pub fn history_state_reference(
    history: &HistoryStore,
) -> Result<DomainStateReference, OrchestrationError> {
    let authoritative_digest = sim_postseason::history_digest(history)
        .map_err(|error| adapter(DomainKind::Postseason, error))?;
    if !history.archives.is_empty() && !sim_postseason::verify_history_digest(history) {
        return Err(adapter_message(
            DomainKind::Postseason,
            "history digest does not verify",
        ));
    }
    checked_reference(
        DomainKind::Postseason,
        history.schema_version,
        sim_postseason::POSTSEASON_ENGINE_VERSION.to_owned(),
        u64::try_from(history.archives.len()).unwrap_or(u64::MAX),
        authoritative_digest,
    )
}

pub fn rollover_state_reference(
    rollover: &SeasonRollover,
) -> Result<DomainStateReference, OrchestrationError> {
    if !sim_postseason::verify_rollover_digest(rollover) {
        return Err(adapter_message(
            DomainKind::Postseason,
            "rollover digest does not verify",
        ));
    }
    checked_reference(
        DomainKind::Postseason,
        rollover.schema_version,
        sim_postseason::POSTSEASON_ENGINE_VERSION.to_owned(),
        u64::from(rollover.archived_season_count),
        rollover.authoritative_digest.clone(),
    )
}

pub fn ai_plan_reference(
    snapshot: &AiBoundarySnapshot,
    plan: &AiActionPlan,
    revision: u64,
) -> Result<DomainStateReference, OrchestrationError> {
    sim_ai::validate_snapshot(snapshot).map_err(|error| adapter(DomainKind::Ai, error))?;
    let validation = sim_ai::validate_action_plan(snapshot, plan)
        .map_err(|error| adapter(DomainKind::Ai, error))?;
    if validation != plan.validation {
        return Err(adapter_message(
            DomainKind::Ai,
            "AI plan validation does not match its boundary snapshot",
        ));
    }
    let authoritative_digest =
        sim_ai::plan_digest(plan).map_err(|error| adapter(DomainKind::Ai, error))?;
    checked_reference(
        DomainKind::Ai,
        plan.schema_version,
        plan.planner_version.clone(),
        revision,
        authoritative_digest,
    )
}

pub fn editor_snapshot_reference(
    snapshot: &SavePackSnapshot,
    revision: u64,
) -> Result<DomainStateReference, OrchestrationError> {
    sim_editor::validate_save_snapshot(snapshot)
        .map_err(|error| adapter(DomainKind::Editor, error))?;
    checked_reference(
        DomainKind::Editor,
        snapshot.schema_version,
        sim_editor::EDITOR_ENGINE_VERSION.to_owned(),
        revision,
        snapshot.authoritative_digest.clone(),
    )
}

pub fn editor_resolved_state_reference(
    state: &ResolvedPackState,
    revision: u64,
) -> Result<DomainStateReference, OrchestrationError> {
    if !sim_editor::verify_resolved_state_digest(state) {
        return Err(adapter_message(
            DomainKind::Editor,
            "resolved editor state digest does not verify",
        ));
    }
    checked_reference(
        DomainKind::Editor,
        state.schema_version,
        sim_editor::EDITOR_ENGINE_VERSION.to_owned(),
        revision,
        state.authoritative_digest.clone(),
    )
}

pub fn detailed_game_effect_digest(
    result: &DetailedGameResult,
) -> Result<String, OrchestrationError> {
    if !sim_core::verify_detailed_game_digest(result) {
        return Err(adapter_message(
            DomainKind::World,
            "detailed game result digest does not verify",
        ));
    }
    Ok(result.authoritative_digest.clone())
}

fn domain_reference(
    domain: DomainKind,
    schema_version: u16,
    state_version: impl Into<String>,
    revision: u64,
    value: &impl Serialize,
) -> Result<DomainStateReference, OrchestrationError> {
    let bytes = serde_json::to_vec(&(domain, value))
        .map_err(|error| OrchestrationError::Serialization(error.to_string()))?;
    checked_reference(
        domain,
        schema_version,
        state_version.into(),
        revision,
        blake3::hash(&bytes).to_hex().to_string(),
    )
}

fn checked_reference(
    domain: DomainKind,
    schema_version: u16,
    state_version: String,
    revision: u64,
    authoritative_digest: String,
) -> Result<DomainStateReference, OrchestrationError> {
    if schema_version == 0
        || state_version.trim().is_empty()
        || authoritative_digest.len() != 64
        || !authoritative_digest
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
    {
        return Err(adapter_message(domain, "domain reference is invalid"));
    }
    Ok(DomainStateReference {
        domain,
        schema_version,
        state_version,
        revision,
        authoritative_digest,
    })
}

fn adapter(domain: DomainKind, error: impl std::fmt::Display) -> OrchestrationError {
    adapter_message(domain, error.to_string())
}

fn adapter_message(domain: DomainKind, message: impl Into<String>) -> OrchestrationError {
    OrchestrationError::DomainAdapter {
        domain,
        message: message.into(),
    }
}
