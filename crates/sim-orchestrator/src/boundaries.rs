use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use sim_ai::{
    AiActionPlan, AiBoundarySnapshot, AiRecommendedAction, JobDecisionKind, plan_digest,
    snapshot_digest, validate_action_plan,
};
use sim_careers::CareersState;
use sim_economy::EconomyState;
use sim_models::{
    ArenaId, CoachId, ConferenceId, GameId, GameStatus, PlayerId, ProgramId, RulesetId, SeasonId,
    SeasonPhase, SeasonSnapshot, WorldSnapshot,
};
use sim_postseason::{
    ArchivedGameResult, CommitteeCriteria, ConferenceAutoBid, FactKind, HistoricalEntity,
    POSTSEASON_SCHEMA_VERSION, ProgramSeasonAggregate, Score, SelectionInput, StoredFact,
    TeamResume,
};
use sim_programs::ProgramsState;
use sim_recruiting::RecruitingState;

use crate::{DomainKind, ORCHESTRATOR_SCHEMA_VERSION, OrchestrationError, WorkflowPhase};

const BOUNDARY_DIGEST_DOMAIN: &str = "cbb-dynasty/orchestrator-boundary/v1";

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CanonicalIdKind {
    Program,
    Player,
    Coach,
    Game,
    Season,
    Conference,
    Arena,
    Ruleset,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "entityType", content = "entityId")]
pub enum CanonicalEntityId {
    Program(ProgramId),
    Player(PlayerId),
    Coach(CoachId),
    Game(GameId),
    Season(SeasonId),
    Conference(ConferenceId),
    Arena(ArenaId),
    Ruleset(RulesetId),
}

impl CanonicalEntityId {
    #[must_use]
    pub const fn kind(&self) -> CanonicalIdKind {
        match self {
            Self::Program(_) => CanonicalIdKind::Program,
            Self::Player(_) => CanonicalIdKind::Player,
            Self::Coach(_) => CanonicalIdKind::Coach,
            Self::Game(_) => CanonicalIdKind::Game,
            Self::Season(_) => CanonicalIdKind::Season,
            Self::Conference(_) => CanonicalIdKind::Conference,
            Self::Arena(_) => CanonicalIdKind::Arena,
            Self::Ruleset(_) => CanonicalIdKind::Ruleset,
        }
    }

    #[must_use]
    pub fn as_str(&self) -> &str {
        match self {
            Self::Program(id) => id.as_str(),
            Self::Player(id) => id.as_str(),
            Self::Coach(id) => id.as_str(),
            Self::Game(id) => id.as_str(),
            Self::Season(id) => id.as_str(),
            Self::Conference(id) => id.as_str(),
            Self::Arena(id) => id.as_str(),
            Self::Ruleset(id) => id.as_str(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DomainIdSource {
    pub domain: DomainKind,
    pub namespace: String,
    pub raw_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CanonicalIdBinding {
    pub source: DomainIdSource,
    pub canonical_id: CanonicalEntityId,
}

/// A boundary-owned translation table. It never creates domain IDs: callers must
/// supply an already validated `sim-models` ID for each free-string source ID.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TypedIdRegistry {
    bindings: Vec<CanonicalIdBinding>,
}

impl TypedIdRegistry {
    pub fn register(
        &mut self,
        domain: DomainKind,
        namespace: impl Into<String>,
        raw_id: impl Into<String>,
        canonical_id: CanonicalEntityId,
    ) -> Result<(), OrchestrationError> {
        let namespace = namespace.into();
        let raw_id = raw_id.into();
        validate_namespace(&namespace)?;
        validate_free_id(&raw_id)?;
        let source = DomainIdSource {
            domain,
            namespace,
            raw_id,
        };

        if let Some(existing) = self.bindings.iter().find(|binding| {
            binding.source.domain == source.domain
                && binding.source.namespace == source.namespace
                && binding.source.raw_id == source.raw_id
        }) {
            if existing.canonical_id == canonical_id {
                return Ok(());
            }
            return Err(OrchestrationError::InvalidInput(format!(
                "{:?}:{}:{} is already registered as {:?}",
                source.domain,
                source.namespace,
                source.raw_id,
                existing.canonical_id.kind()
            )));
        }

        if let Some(existing) = self.bindings.iter().find(|binding| {
            binding.source.domain == source.domain
                && binding.source.namespace == source.namespace
                && binding.canonical_id == canonical_id
                && binding.source.raw_id != source.raw_id
        }) {
            return Err(OrchestrationError::InvalidInput(format!(
                "canonical {} collides with source IDs {} and {} in namespace {}",
                canonical_id.as_str(),
                existing.source.raw_id,
                source.raw_id,
                source.namespace
            )));
        }

        self.bindings.push(CanonicalIdBinding {
            source,
            canonical_id,
        });
        self.bindings.sort();
        Ok(())
    }

    pub fn resolve(
        &self,
        domain: DomainKind,
        namespace: &str,
        raw_id: &str,
        expected_kind: CanonicalIdKind,
    ) -> Result<&CanonicalEntityId, OrchestrationError> {
        validate_namespace(namespace)?;
        validate_free_id(raw_id)?;
        let binding = self
            .bindings
            .iter()
            .find(|binding| {
                binding.source.domain == domain
                    && binding.source.namespace == namespace
                    && binding.source.raw_id == raw_id
            })
            .ok_or_else(|| {
                OrchestrationError::InvalidInput(format!(
                    "unregistered {domain:?} ID {namespace}:{raw_id}"
                ))
            })?;
        if binding.canonical_id.kind() != expected_kind {
            return Err(OrchestrationError::InvalidInput(format!(
                "{domain:?} ID {namespace}:{raw_id} has type {:?}, expected {expected_kind:?}",
                binding.canonical_id.kind()
            )));
        }
        Ok(&binding.canonical_id)
    }

    pub fn source_for(
        &self,
        domain: DomainKind,
        namespace: &str,
        canonical_id: &CanonicalEntityId,
    ) -> Result<&DomainIdSource, OrchestrationError> {
        self.bindings
            .iter()
            .find(|binding| {
                binding.source.domain == domain
                    && binding.source.namespace == namespace
                    && &binding.canonical_id == canonical_id
            })
            .map(|binding| &binding.source)
            .ok_or_else(|| {
                OrchestrationError::InvalidInput(format!(
                    "canonical {} has no {domain:?} source in namespace {namespace}",
                    canonical_id.as_str()
                ))
            })
    }

    #[must_use]
    pub fn bindings(&self) -> &[CanonicalIdBinding] {
        &self.bindings
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ClockPrecision {
    ExactDay,
    Week,
    Season,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DomainClockObservation {
    pub domain: DomainKind,
    pub precision: ClockPrecision,
    pub observed_season_id: Option<SeasonId>,
    pub observed_season_year: Option<u16>,
    pub observed_day: Option<u16>,
    pub observed_week: Option<u16>,
    pub source_revision: u64,
    pub source_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CanonicalSeasonClock {
    pub schema_version: u16,
    pub season_id: SeasonId,
    pub season_year: u16,
    pub day: u16,
    pub world_phase: SeasonPhase,
    pub workflow_phase: WorkflowPhase,
    pub observations: Vec<DomainClockObservation>,
    pub authoritative_digest: String,
}

impl CanonicalSeasonClock {
    pub fn from_world(
        world: &WorldSnapshot,
        season: &SeasonSnapshot,
        workflow_phase: WorkflowPhase,
    ) -> Result<Self, OrchestrationError> {
        sim_world::validate_season_state(season, world)
            .map_err(|error| domain_error(DomainKind::World, error))?;
        if workflow_phase.world_phase() != world.calendar.phase {
            return Err(OrchestrationError::InvalidInput(format!(
                "workflow phase {workflow_phase:?} does not match world phase {:?}",
                world.calendar.phase
            )));
        }
        let world_digest = sim_world::authoritative_world_digest(world)
            .map_err(|error| domain_error(DomainKind::World, error))?;
        let season_digest = sim_world::season_snapshot_digest(season, world)
            .map_err(|error| domain_error(DomainKind::World, error))?;
        let mut clock = Self {
            schema_version: ORCHESTRATOR_SCHEMA_VERSION,
            season_id: season.season_id.clone(),
            season_year: season.season_year,
            day: season.current_day,
            world_phase: world.calendar.phase,
            workflow_phase,
            observations: vec![DomainClockObservation {
                domain: DomainKind::World,
                precision: ClockPrecision::ExactDay,
                observed_season_id: Some(season.season_id.clone()),
                observed_season_year: Some(season.season_year),
                observed_day: Some(season.current_day),
                observed_week: None,
                source_revision: world.revision.max(season.revision),
                source_digest: boundary_digest(&("world-clock", world_digest, season_digest))?,
            }],
            authoritative_digest: String::new(),
        };
        clock.reseal()?;
        Ok(clock)
    }

    pub fn observe_recruiting(
        &mut self,
        state: &RecruitingState,
    ) -> Result<(), OrchestrationError> {
        state
            .validate()
            .map_err(|error| domain_error(DomainKind::Recruiting, error))?;
        let (observed_season_id, observed_season_year, observed_day, latest_possible_day) =
            if let Some(context) = &state.production_context {
                ensure_season_year(
                    DomainKind::Recruiting,
                    context.season_year,
                    self.season_year,
                )?;
                if context.season_id != self.season_id {
                    return Err(OrchestrationError::InvalidInput(
                        "Recruiting season ID does not match the canonical clock".to_owned(),
                    ));
                }
                let day = context
                    .anchor_day
                    .saturating_add(state.week.saturating_mul(7));
                (
                    Some(context.season_id.clone()),
                    Some(context.season_year),
                    Some(day),
                    day,
                )
            } else {
                (None, None, None, state.week.saturating_mul(7))
            };
        if latest_possible_day > self.day {
            return Err(clock_ahead(
                DomainKind::Recruiting,
                latest_possible_day,
                self.day,
            ));
        }
        let digest = state
            .authoritative_digest()
            .map_err(|error| domain_error(DomainKind::Recruiting, error))?;
        self.replace_observation(DomainClockObservation {
            domain: DomainKind::Recruiting,
            precision: ClockPrecision::Week,
            observed_season_id,
            observed_season_year,
            observed_day,
            observed_week: Some(state.week),
            source_revision: if state.production_context.is_some() {
                state.revision
            } else {
                u64::from(state.week)
            },
            source_digest: digest,
        })
    }

    pub fn observe_economy(&mut self, state: &EconomyState) -> Result<(), OrchestrationError> {
        state
            .validate()
            .map_err(|error| domain_error(DomainKind::Economy, error))?;
        ensure_season_year(DomainKind::Economy, state.current_season, self.season_year)?;
        let digest = state
            .authoritative_digest()
            .map_err(|error| domain_error(DomainKind::Economy, error))?;
        self.replace_observation(DomainClockObservation {
            domain: DomainKind::Economy,
            precision: ClockPrecision::Season,
            observed_season_id: None,
            observed_season_year: Some(state.current_season),
            observed_day: None,
            observed_week: None,
            source_revision: 0,
            source_digest: digest,
        })
    }

    pub fn observe_careers(&mut self, state: &CareersState) -> Result<(), OrchestrationError> {
        state
            .validate()
            .map_err(|error| domain_error(DomainKind::Careers, error))?;
        ensure_day_not_ahead(DomainKind::Careers, state.day, self.day)?;
        let digest = state
            .authoritative_digest()
            .map_err(|error| domain_error(DomainKind::Careers, error))?;
        self.replace_observation(DomainClockObservation {
            domain: DomainKind::Careers,
            precision: ClockPrecision::ExactDay,
            observed_season_id: None,
            observed_season_year: None,
            observed_day: Some(state.day),
            observed_week: None,
            source_revision: u64::from(state.day),
            source_digest: digest,
        })
    }

    pub fn observe_careers_reference(
        &mut self,
        day: u16,
        source_revision: u64,
        source_digest: impl Into<String>,
    ) -> Result<(), OrchestrationError> {
        ensure_day_not_ahead(DomainKind::Careers, day, self.day)?;
        let source_digest = source_digest.into();
        validate_digest("Careers clock source", &source_digest)?;
        self.replace_observation(DomainClockObservation {
            domain: DomainKind::Careers,
            precision: ClockPrecision::ExactDay,
            observed_season_id: None,
            observed_season_year: None,
            observed_day: Some(day),
            observed_week: None,
            source_revision,
            source_digest,
        })
    }

    pub fn observe_development(
        &mut self,
        season_id: &SeasonId,
        day: u16,
        source_revision: u64,
        source_digest: impl Into<String>,
    ) -> Result<(), OrchestrationError> {
        if season_id != &self.season_id {
            return Err(OrchestrationError::InvalidInput(format!(
                "Development season {} does not match canonical season {}",
                season_id, self.season_id
            )));
        }
        ensure_day_not_ahead(DomainKind::Development, day, self.day)?;
        let source_digest = source_digest.into();
        validate_digest("development clock source", &source_digest)?;
        self.replace_observation(DomainClockObservation {
            domain: DomainKind::Development,
            precision: ClockPrecision::ExactDay,
            observed_season_id: Some(season_id.clone()),
            observed_season_year: None,
            observed_day: Some(day),
            observed_week: None,
            source_revision,
            source_digest,
        })
    }

    pub fn observe_programs(&mut self, state: &ProgramsState) -> Result<(), OrchestrationError> {
        state
            .validate()
            .map_err(|error| domain_error(DomainKind::Programs, error))?;
        ensure_season_year(DomainKind::Programs, state.season, self.season_year)?;
        ensure_day_not_ahead(DomainKind::Programs, state.day, self.day)?;
        let digest = state
            .authoritative_digest()
            .map_err(|error| domain_error(DomainKind::Programs, error))?;
        self.replace_observation(DomainClockObservation {
            domain: DomainKind::Programs,
            precision: ClockPrecision::ExactDay,
            observed_season_id: None,
            observed_season_year: Some(state.season),
            observed_day: Some(state.day),
            observed_week: None,
            source_revision: u64::from(state.day),
            source_digest: digest,
        })
    }

    pub fn observe_programs_reference(
        &mut self,
        season: u16,
        day: u16,
        source_revision: u64,
        source_digest: impl Into<String>,
    ) -> Result<(), OrchestrationError> {
        ensure_season_year(DomainKind::Programs, season, self.season_year)?;
        ensure_day_not_ahead(DomainKind::Programs, day, self.day)?;
        let source_digest = source_digest.into();
        validate_digest("Programs clock source", &source_digest)?;
        self.replace_observation(DomainClockObservation {
            domain: DomainKind::Programs,
            precision: ClockPrecision::ExactDay,
            observed_season_id: None,
            observed_season_year: Some(season),
            observed_day: Some(day),
            observed_week: None,
            source_revision,
            source_digest,
        })
    }

    pub fn observe_postseason(
        &mut self,
        season_id: &SeasonId,
        source_revision: u64,
        source_digest: impl Into<String>,
    ) -> Result<(), OrchestrationError> {
        if season_id != &self.season_id {
            return Err(OrchestrationError::InvalidInput(format!(
                "Postseason season {} does not match canonical season {}",
                season_id, self.season_id
            )));
        }
        let source_digest = source_digest.into();
        validate_digest("postseason clock source", &source_digest)?;
        self.replace_observation(DomainClockObservation {
            domain: DomainKind::Postseason,
            precision: ClockPrecision::Season,
            observed_season_id: Some(season_id.clone()),
            observed_season_year: Some(self.season_year),
            observed_day: None,
            observed_week: None,
            source_revision,
            source_digest,
        })
    }

    pub fn validate_successor(&self, next: &Self) -> Result<(), OrchestrationError> {
        if self.season_id != next.season_id || self.season_year != next.season_year {
            return Err(OrchestrationError::InvalidInput(
                "clock successor must remain in the same season; rollover requires a new chain"
                    .to_owned(),
            ));
        }
        if next.day < self.day || next.workflow_phase < self.workflow_phase {
            return Err(OrchestrationError::InvalidInput(format!(
                "clock moved backward from day {} {:?} to day {} {:?}",
                self.day, self.workflow_phase, next.day, next.workflow_phase
            )));
        }
        if next.world_phase != next.workflow_phase.world_phase() {
            return Err(OrchestrationError::InvalidInput(
                "successor workflow and world phases disagree".to_owned(),
            ));
        }
        Ok(())
    }

    pub fn verify_authoritative_digest(&self) -> Result<(), OrchestrationError> {
        if self.schema_version != ORCHESTRATOR_SCHEMA_VERSION
            || self.world_phase != self.workflow_phase.world_phase()
            || self.authoritative_digest
                != boundary_digest(&(
                    "season-clock",
                    self.schema_version,
                    &self.season_id,
                    self.season_year,
                    self.day,
                    self.world_phase,
                    self.workflow_phase,
                    &self.observations,
                ))?
        {
            return Err(OrchestrationError::InvalidInput(
                "canonical season clock failed integrity validation".to_owned(),
            ));
        }
        Ok(())
    }

    fn replace_observation(
        &mut self,
        observation: DomainClockObservation,
    ) -> Result<(), OrchestrationError> {
        if observation.domain == DomainKind::World {
            return Err(OrchestrationError::InvalidInput(
                "world clock observation can only be created by from_world".to_owned(),
            ));
        }
        self.observations
            .retain(|existing| existing.domain != observation.domain);
        self.observations.push(observation);
        self.observations.sort_by_key(|value| value.domain);
        self.reseal()
    }

    pub(crate) fn reseal(&mut self) -> Result<(), OrchestrationError> {
        self.authoritative_digest = boundary_digest(&(
            "season-clock",
            self.schema_version,
            &self.season_id,
            self.season_year,
            self.day,
            self.world_phase,
            self.workflow_phase,
            &self.observations,
        ))?;
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PostseasonBoundaryInput {
    pub schema_version: u16,
    pub selection: SelectionInput,
    pub game_results: Vec<ArchivedGameResult>,
    pub expected_aggregates: Vec<ProgramSeasonAggregate>,
    pub facts: Vec<StoredFact>,
    pub source_world_digest: String,
    pub source_season_digest: String,
    pub authoritative_digest: String,
}

pub fn build_postseason_boundary_input(
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
) -> Result<PostseasonBoundaryInput, OrchestrationError> {
    sim_world::validate_season_state(season, world)
        .map_err(|error| domain_error(DomainKind::World, error))?;
    if world.calendar.phase < SeasonPhase::ConferenceTournament {
        return Err(OrchestrationError::InvalidInput(
            "postseason boundary cannot be built before the conference tournament phase".to_owned(),
        ));
    }

    let source_world_digest = sim_world::authoritative_world_digest(world)
        .map_err(|error| domain_error(DomainKind::World, error))?;
    let source_season_digest = sim_world::season_snapshot_digest(season, world)
        .map_err(|error| domain_error(DomainKind::World, error))?;
    let programs = world
        .universe
        .programs
        .iter()
        .map(|program| (program.id.clone(), program.conference_id.clone()))
        .collect::<BTreeMap<_, _>>();
    let standings = season
        .standings
        .entries
        .iter()
        .map(|entry| (entry.program_id.clone(), entry))
        .collect::<BTreeMap<_, _>>();
    let tournament_rank = season
        .rankings
        .polls
        .get(&sim_models::PollKind::TournamentResume)
        .into_iter()
        .flatten()
        .map(|entry| (entry.program_id.clone(), entry.rank))
        .collect::<BTreeMap<_, _>>();

    let mut resumes = programs
        .iter()
        .map(|(program_id, conference_id)| {
            let standing = standings.get(program_id).ok_or_else(|| {
                OrchestrationError::InvalidInput(format!(
                    "postseason resume source is missing standings for {program_id}"
                ))
            })?;
            let rank = tournament_rank.get(program_id).copied().unwrap_or(u16::MAX);
            let rank_score = 1_000_u16.saturating_sub(rank.saturating_sub(1).min(1_000));
            let games = standing.games_played().max(1);
            let conference_games = standing.conference_games_played().max(1);
            let point_differential = standing.point_differential().clamp(-500, 500);
            Ok(TeamResume {
                program_id: program_id.clone(),
                conference_id: conference_id.clone(),
                wins: standing.wins,
                losses: standing.losses,
                adjusted_efficiency: Score::new(i64_to_score(
                    500_i64.saturating_add(point_differential),
                ))
                .map_err(|error| domain_error(DomainKind::Postseason, error))?,
                strength_of_schedule: Score::new(rank_score)
                    .map_err(|error| domain_error(DomainKind::Postseason, error))?,
                quality_wins: Score::new(u32_to_score(
                    u32::from(standing.wins).saturating_mul(1_000) / u32::from(games),
                ))
                .map_err(|error| domain_error(DomainKind::Postseason, error))?,
                bad_losses: Score::new(1_000_u16.saturating_sub(u32_to_score(
                    u32::from(standing.losses).saturating_mul(1_000) / u32::from(games),
                )))
                .map_err(|error| domain_error(DomainKind::Postseason, error))?,
                road_neutral_performance: Score::new(500)
                    .map_err(|error| domain_error(DomainKind::Postseason, error))?,
                conference_performance: Score::new(u32_to_score(
                    u32::from(standing.conference_wins).saturating_mul(1_000)
                        / u32::from(conference_games),
                ))
                .map_err(|error| domain_error(DomainKind::Postseason, error))?,
                availability_context: Score::new(500)
                    .map_err(|error| domain_error(DomainKind::Postseason, error))?,
                eligible: true,
            })
        })
        .collect::<Result<Vec<_>, OrchestrationError>>()?;

    let mut facts = Vec::new();
    let mut game_results = Vec::new();
    for game in &season.schedule.games {
        if game.status != GameStatus::Final {
            continue;
        }
        let result = game.result.as_ref().ok_or_else(|| {
            OrchestrationError::InvalidInput(format!(
                "final game {} is missing its result",
                game.id
            ))
        })?;
        let fact_id = format!("world-game-result:{}", game.id);
        facts.push(StoredFact {
            fact_id: fact_id.clone(),
            season_id: season.season_id.clone(),
            kind: FactKind::GameResult,
            subjects: vec![
                HistoricalEntity::Program(game.home_program_id.clone()),
                HistoricalEntity::Program(game.away_program_id.clone()),
            ],
            numeric_value: Some(
                (i64::from(result.home_score) - i64::from(result.away_score)).abs(),
            ),
            summary: format!(
                "{} {}-{} {}",
                game.home_program_id, result.home_score, result.away_score, game.away_program_id
            ),
        });
        game_results.push(ArchivedGameResult {
            game_id: game.id.clone(),
            home_program_id: game.home_program_id.clone(),
            away_program_id: game.away_program_id.clone(),
            home_score: result.home_score,
            away_score: result.away_score,
            source_fact_id: fact_id,
        });
    }

    let division_one = world.ruleset.id.as_str() == "rul_20262027";
    if division_one {
        let neutral = season
            .schedule
            .games
            .iter()
            .filter(|g| g.venue_type == sim_models::VenueType::Neutral)
            .map(|g| g.id.clone())
            .collect();
        sim_postseason::update_team_sheets(
            &mut resumes,
            &game_results,
            &neutral,
            season.season_year,
        )
        .map_err(|error| domain_error(DomainKind::Postseason, error))?;
    }

    let mut automatic_bids = Vec::new();
    for format in &season.conference_formats {
        if !format.tournament.automatic_bid {
            continue;
        }
        let champion = format
            .member_ids
            .iter()
            .filter(|id| !division_one || sim_postseason::national_eligible(id, season.season_year))
            .min_by(|left, right| {
                let left_standing = standings.get(*left);
                let right_standing = standings.get(*right);
                compare_champion_candidates(left, left_standing, right, right_standing)
            })
            .ok_or_else(|| {
                OrchestrationError::InvalidInput(format!(
                    "conference {} has no automatic-bid candidates",
                    format.conference_id
                ))
            })?
            .clone();
        let source_fact_id = format!("world-conference-champion:{}", format.conference_id);
        facts.push(StoredFact {
            fact_id: source_fact_id.clone(),
            season_id: season.season_id.clone(),
            kind: FactKind::ConferenceChampion,
            subjects: vec![HistoricalEntity::Program(champion.clone())],
            numeric_value: None,
            summary: format!(
                "{} receives {}'s automatic bid from canonical standings",
                champion, format.conference_id
            ),
        });
        automatic_bids.push(ConferenceAutoBid {
            conference_id: format.conference_id.clone(),
            champion_id: champion,
            source_fact_id,
        });
    }

    let expected_aggregates = season
        .standings
        .entries
        .iter()
        .map(|standing| ProgramSeasonAggregate {
            program_id: standing.program_id.clone(),
            wins: standing.wins,
            losses: standing.losses,
            points_for: standing.points_for,
            points_against: standing.points_against,
        })
        .collect::<Vec<_>>();
    let selection = SelectionInput {
        schema_version: POSTSEASON_SCHEMA_VERSION,
        save_seed: world.save_seed.clone(),
        season_id: season.season_id.clone(),
        national_field_size: season.national_bracket.field_size,
        secondary_field_size: 32,
        criteria: if division_one {
            sim_postseason::division_one_criteria()
        } else {
            CommitteeCriteria {
                adjusted_efficiency_weight: 250,
                strength_of_schedule_weight: 200,
                quality_wins_weight: 175,
                bad_losses_weight: 100,
                road_neutral_weight: 100,
                conference_performance_weight: 125,
                availability_context_weight: 50,
                include_availability_context: true,
            }
        },
        resumes,
        automatic_bids,
    };
    let mut boundary = PostseasonBoundaryInput {
        schema_version: ORCHESTRATOR_SCHEMA_VERSION,
        selection,
        game_results,
        expected_aggregates,
        facts,
        source_world_digest,
        source_season_digest,
        authoritative_digest: String::new(),
    };
    boundary.authoritative_digest = boundary_digest(&(
        "postseason-input",
        boundary.schema_version,
        &boundary.selection,
        &boundary.game_results,
        &boundary.expected_aggregates,
        &boundary.facts,
        &boundary.source_world_digest,
        &boundary.source_season_digest,
    ))?;
    Ok(boundary)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RequestExecutionBoundary {
    RecommendationOnlyDomainEngineRequired,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "requestType")]
pub enum TranslatedActionRequest {
    RecruitingAttention {
        program_id: ProgramId,
        prospect_id: PlayerId,
        attention_points: u16,
    },
    RecruitingOffer {
        program_id: ProgramId,
        prospect_id: PlayerId,
        quote_id: String,
        uses_roster_slot: bool,
    },
    EconomyReserve {
        program_id: ProgramId,
        account_id: String,
        amount_cents: i64,
        purpose: String,
    },
    CareersRetention {
        program_id: ProgramId,
        player_id: PlayerId,
        quote_id: Option<String>,
        priority: u16,
    },
    CareersPortalOffer {
        program_id: ProgramId,
        player_id: PlayerId,
        offer_quote_id: String,
        buyout_quote_id: Option<String>,
        uses_roster_slot: bool,
    },
    ProgramsFacilityProject {
        program_id: ProgramId,
        project_id: String,
        quote_id: String,
    },
    ProgramsJobDecision {
        current_program_id: ProgramId,
        offered_program_id: ProgramId,
        offer_id: String,
        decision: JobDecisionKind,
        contract_quote_id: String,
        departure_buyout_quote_id: Option<String>,
    },
}

impl TranslatedActionRequest {
    #[must_use]
    pub const fn target_domain(&self) -> DomainKind {
        match self {
            Self::RecruitingAttention { .. } | Self::RecruitingOffer { .. } => {
                DomainKind::Recruiting
            }
            Self::EconomyReserve { .. } => DomainKind::Economy,
            Self::CareersRetention { .. } | Self::CareersPortalOffer { .. } => DomainKind::Careers,
            Self::ProgramsFacilityProject { .. } | Self::ProgramsJobDecision { .. } => {
                DomainKind::Programs
            }
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SourcedActionRequest {
    pub recommendation_rank: u16,
    pub source_snapshot_digest: String,
    pub source_plan_digest: String,
    pub execution_boundary: RequestExecutionBoundary,
    pub request: TranslatedActionRequest,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RecommendationBlocker {
    pub recommendation_rank: u16,
    pub action_kind: String,
    pub reason: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AiRequestTranslation {
    pub schema_version: u16,
    pub source_snapshot_digest: String,
    pub source_plan_digest: String,
    pub requests: Vec<SourcedActionRequest>,
    pub blockers: Vec<RecommendationBlocker>,
    pub authoritative_digest: String,
}

pub fn translate_ai_recommendations(
    snapshot: &AiBoundarySnapshot,
    plan: &AiActionPlan,
    registry: &TypedIdRegistry,
) -> Result<AiRequestTranslation, OrchestrationError> {
    let validation = validate_action_plan(snapshot, plan)
        .map_err(|error| domain_error(DomainKind::Ai, error))?;
    if !validation.valid || !plan.validation.valid {
        return Err(OrchestrationError::InvalidInput(format!(
            "AI plan is not valid: {}",
            validation.violations.join("; ")
        )));
    }
    let source_snapshot_digest =
        snapshot_digest(snapshot).map_err(|error| domain_error(DomainKind::Ai, error))?;
    let source_plan_digest =
        plan_digest(plan).map_err(|error| domain_error(DomainKind::Ai, error))?;
    let program_id = resolved_program(registry, DomainKind::Ai, "program", &snapshot.program_id)?;
    let mut requests = Vec::new();
    let mut blockers = Vec::new();
    for recommendation in &plan.recommendations {
        let translated = translate_recommendation(
            snapshot,
            registry,
            program_id.clone(),
            &recommendation.action,
        )?;
        match translated {
            Ok(request) => requests.push(SourcedActionRequest {
                recommendation_rank: recommendation.rank,
                source_snapshot_digest: source_snapshot_digest.clone(),
                source_plan_digest: source_plan_digest.clone(),
                execution_boundary:
                    RequestExecutionBoundary::RecommendationOnlyDomainEngineRequired,
                request,
            }),
            Err((action_kind, reason)) => blockers.push(RecommendationBlocker {
                recommendation_rank: recommendation.rank,
                action_kind,
                reason,
            }),
        }
    }
    requests.sort_by_key(|request| request.recommendation_rank);
    blockers.sort_by_key(|blocker| blocker.recommendation_rank);
    let mut translation = AiRequestTranslation {
        schema_version: ORCHESTRATOR_SCHEMA_VERSION,
        source_snapshot_digest,
        source_plan_digest,
        requests,
        blockers,
        authoritative_digest: String::new(),
    };
    translation.authoritative_digest = boundary_digest(&(
        "ai-request-translation",
        translation.schema_version,
        &translation.source_snapshot_digest,
        &translation.source_plan_digest,
        &translation.requests,
        &translation.blockers,
    ))?;
    Ok(translation)
}

fn translate_recommendation(
    snapshot: &AiBoundarySnapshot,
    registry: &TypedIdRegistry,
    program_id: ProgramId,
    action: &AiRecommendedAction,
) -> Result<Result<TranslatedActionRequest, (String, String)>, OrchestrationError> {
    let request = match action {
        AiRecommendedAction::ReserveFunds {
            account_id,
            amount_cents,
            purpose,
        } => TranslatedActionRequest::EconomyReserve {
            program_id,
            account_id: account_id.clone(),
            amount_cents: *amount_cents,
            purpose: purpose.clone(),
        },
        AiRecommendedAction::AllocateRecruitingAttention {
            prospect_id,
            attention_points,
        } => TranslatedActionRequest::RecruitingAttention {
            program_id,
            prospect_id: resolved_player(
                registry,
                DomainKind::Ai,
                "recruiting-prospect",
                prospect_id,
            )?,
            attention_points: *attention_points,
        },
        AiRecommendedAction::RecommendRecruitingOffer {
            prospect_id,
            quote_id,
            uses_roster_slot,
        } => TranslatedActionRequest::RecruitingOffer {
            program_id,
            prospect_id: resolved_player(
                registry,
                DomainKind::Ai,
                "recruiting-prospect",
                prospect_id,
            )?,
            quote_id: quote_id.clone(),
            uses_roster_slot: *uses_roster_slot,
        },
        AiRecommendedAction::PrioritizeRetention {
            player_id,
            quote_id,
            priority,
        } => TranslatedActionRequest::CareersRetention {
            program_id,
            player_id: resolved_player(registry, DomainKind::Ai, "roster-player", player_id)?,
            quote_id: quote_id.clone(),
            priority: *priority,
        },
        AiRecommendedAction::RecommendPortalOffer {
            player_id,
            offer_quote_id,
            buyout_quote_id,
            uses_roster_slot,
        } => TranslatedActionRequest::CareersPortalOffer {
            program_id,
            player_id: resolved_player(registry, DomainKind::Ai, "portal-player", player_id)?,
            offer_quote_id: offer_quote_id.clone(),
            buyout_quote_id: buyout_quote_id.clone(),
            uses_roster_slot: *uses_roster_slot,
        },
        AiRecommendedAction::RecommendFacilityProject {
            project_id,
            quote_id,
        } => TranslatedActionRequest::ProgramsFacilityProject {
            program_id,
            project_id: project_id.clone(),
            quote_id: quote_id.clone(),
        },
        AiRecommendedAction::RecommendJobDecision {
            offer_id,
            decision,
            contract_quote_id,
            departure_buyout_quote_id,
        } => {
            let offered_program = snapshot
                .jobs
                .iter()
                .find(|job| job.offer_id == *offer_id)
                .ok_or_else(|| {
                    OrchestrationError::InvalidInput(format!(
                        "AI job recommendation references missing offer {offer_id}"
                    ))
                })?;
            TranslatedActionRequest::ProgramsJobDecision {
                current_program_id: program_id,
                offered_program_id: resolved_program(
                    registry,
                    DomainKind::Ai,
                    "job-program",
                    &offered_program.program_id,
                )?,
                offer_id: offer_id.clone(),
                decision: *decision,
                contract_quote_id: contract_quote_id.clone(),
                departure_buyout_quote_id: departure_buyout_quote_id.clone(),
            }
        }
        AiRecommendedAction::SetRotation { .. } => {
            return Ok(Err((
                "set-rotation".to_owned(),
                "basketball rotation execution has no orchestration request adapter".to_owned(),
            )));
        }
        AiRecommendedAction::RecommendScheduleProfile { .. } => {
            return Ok(Err((
                "recommend-schedule-profile".to_owned(),
                "world scheduling execution has no orchestration request adapter".to_owned(),
            )));
        }
    };
    Ok(Ok(request))
}

fn resolved_program(
    registry: &TypedIdRegistry,
    domain: DomainKind,
    namespace: &str,
    raw_id: &str,
) -> Result<ProgramId, OrchestrationError> {
    match registry.resolve(domain, namespace, raw_id, CanonicalIdKind::Program)? {
        CanonicalEntityId::Program(id) => Ok(id.clone()),
        _ => unreachable!("kind checked by registry"),
    }
}

fn resolved_player(
    registry: &TypedIdRegistry,
    domain: DomainKind,
    namespace: &str,
    raw_id: &str,
) -> Result<PlayerId, OrchestrationError> {
    match registry.resolve(domain, namespace, raw_id, CanonicalIdKind::Player)? {
        CanonicalEntityId::Player(id) => Ok(id.clone()),
        _ => unreachable!("kind checked by registry"),
    }
}

fn compare_champion_candidates(
    left_id: &ProgramId,
    left: Option<&&sim_models::StandingEntry>,
    right_id: &ProgramId,
    right: Option<&&sim_models::StandingEntry>,
) -> std::cmp::Ordering {
    let left = left.copied();
    let right = right.copied();
    right
        .map(|standing| standing.conference_wins)
        .unwrap_or_default()
        .cmp(
            &left
                .map(|standing| standing.conference_wins)
                .unwrap_or_default(),
        )
        .then_with(|| {
            right
                .map(|standing| standing.wins)
                .unwrap_or_default()
                .cmp(&left.map(|standing| standing.wins).unwrap_or_default())
        })
        .then_with(|| {
            right
                .map(|standing| standing.point_differential())
                .unwrap_or_default()
                .cmp(
                    &left
                        .map(|standing| standing.point_differential())
                        .unwrap_or_default(),
                )
        })
        .then_with(|| left_id.cmp(right_id))
}

fn i64_to_score(value: i64) -> u16 {
    u16::try_from(value.clamp(0, 1_000)).expect("clamped postseason score")
}

fn u32_to_score(value: u32) -> u16 {
    u16::try_from(value.min(1_000)).expect("clamped postseason score")
}

fn validate_namespace(namespace: &str) -> Result<(), OrchestrationError> {
    if namespace.is_empty()
        || namespace.len() > 48
        || namespace.starts_with('-')
        || namespace.ends_with('-')
        || !namespace
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
    {
        return Err(OrchestrationError::InvalidInput(format!(
            "invalid ID namespace {namespace:?}"
        )));
    }
    Ok(())
}

fn validate_free_id(raw_id: &str) -> Result<(), OrchestrationError> {
    if raw_id.is_empty() || raw_id.trim() != raw_id || raw_id.len() > 128 {
        return Err(OrchestrationError::InvalidInput(
            "domain ID must be non-empty, trimmed, and at most 128 bytes".to_owned(),
        ));
    }
    Ok(())
}

fn validate_digest(label: &str, digest: &str) -> Result<(), OrchestrationError> {
    if digest.len() != 64
        || !digest
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
    {
        return Err(OrchestrationError::InvalidInput(format!(
            "{label} must be a lowercase hexadecimal digest"
        )));
    }
    Ok(())
}

fn ensure_season_year(
    domain: DomainKind,
    observed: u16,
    canonical: u16,
) -> Result<(), OrchestrationError> {
    if observed != canonical {
        return Err(OrchestrationError::InvalidInput(format!(
            "{domain:?} season {observed} does not match canonical season {canonical}"
        )));
    }
    Ok(())
}

fn ensure_day_not_ahead(
    domain: DomainKind,
    observed: u16,
    canonical: u16,
) -> Result<(), OrchestrationError> {
    if observed > canonical {
        return Err(clock_ahead(domain, observed, canonical));
    }
    Ok(())
}

fn clock_ahead(domain: DomainKind, observed: u16, canonical: u16) -> OrchestrationError {
    OrchestrationError::InvalidInput(format!(
        "{domain:?} clock day {observed} is ahead of canonical day {canonical}"
    ))
}

fn boundary_digest(value: &impl Serialize) -> Result<String, OrchestrationError> {
    let bytes = serde_json::to_vec(&(BOUNDARY_DIGEST_DOMAIN, value))
        .map_err(|error| OrchestrationError::Serialization(error.to_string()))?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

fn domain_error(domain: DomainKind, error: impl std::fmt::Display) -> OrchestrationError {
    OrchestrationError::DomainAdapter {
        domain,
        message: error.to_string(),
    }
}
