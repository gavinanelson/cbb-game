use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};
use sim_models::{
    Availability, BasketballSnapshot, ClassYear, EligibilityStatus, Player, PlayerId, ProgramId,
    Scale100, SeasonSnapshot, WorldSnapshot,
};

use crate::{
    AcademicState, AvailabilityState, DEVELOPMENT_SCHEMA_VERSION, DevelopmentCheckpointInput,
    DevelopmentCheckpointResult, DevelopmentError, DevelopmentPlayer, DisciplineState, InjuryState,
    MoraleState, PairFamiliarity, PairKey, PeopleCheckpointInput, PeopleCheckpointResult,
    PotentialProfile, RecoveryCheckpointInput, RecoveryCheckpointResult, RolePromise, Score,
    SkillFocus, TendencyFocus, TrainingPlan, resolve_development_checkpoint,
    resolve_people_checkpoint, resolve_recovery_checkpoint,
};

// Empty maps retain their original JSON representation and digest. Nonempty
// maps serialize as ordered values because JSON object keys cannot be structs.
mod pair_map {
    use crate::{PairFamiliarity, PairKey};
    use serde::ser::{SerializeMap, SerializeSeq};
    use serde::{Deserialize, Deserializer, Serialize, Serializer};
    use std::collections::BTreeMap;

    pub struct Serializable<'a>(pub &'a BTreeMap<PairKey, PairFamiliarity>);
    impl Serialize for Serializable<'_> {
        fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
            if self.0.is_empty() {
                return serializer.serialize_map(Some(0))?.end();
            }
            let mut seq = serializer.serialize_seq(Some(self.0.len()))?;
            for value in self.0.values() {
                seq.serialize_element(value)?;
            }
            seq.end()
        }
    }
    pub fn serialize<S: Serializer>(
        value: &BTreeMap<PairKey, PairFamiliarity>,
        serializer: S,
    ) -> Result<S::Ok, S::Error> {
        Serializable(value).serialize(serializer)
    }
    pub fn deserialize<'de, D: Deserializer<'de>>(
        deserializer: D,
    ) -> Result<BTreeMap<PairKey, PairFamiliarity>, D::Error> {
        #[derive(Deserialize)]
        #[serde(untagged)]
        enum Representation {
            Entries(Vec<PairFamiliarity>),
            Empty(BTreeMap<String, serde::de::IgnoredAny>),
        }
        match Representation::deserialize(deserializer)? {
            Representation::Empty(map) if map.is_empty() => Ok(BTreeMap::new()),
            Representation::Empty(_) => Err(serde::de::Error::custom("invalid pair map")),
            Representation::Entries(entries) => {
                let mut result = BTreeMap::new();
                for entry in entries {
                    if result.insert(entry.pair.clone(), entry).is_some() {
                        return Err(serde::de::Error::custom("duplicate pair"));
                    }
                }
                Ok(result)
            }
        }
    }
}

const DEVELOPMENT_INDEX_DIGEST_DOMAIN: &str = "cbb-dynasty/development-authority-index/v1";
const DEVELOPMENT_PROGRAM_DIGEST_DOMAIN: &str = "cbb-dynasty/development-program-state/v1";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DevelopmentProductionContext {
    pub save_seed: String,
    pub season_id: String,
    pub season_year: u16,
    pub user_program_id: ProgramId,
    pub source_basketball_revision: u64,
    pub source_basketball_generator_version: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlayerDevelopmentRecord {
    pub first_name: String,
    pub last_name: String,
    pub class_year: ClassYear,
    pub primary_position: sim_models::Position,
    pub archetype: sim_models::SkillArchetype,
    pub player: DevelopmentPlayer,
    pub training_plan: TrainingPlan,
    pub morale: MoraleState,
    pub promises: Vec<RolePromise>,
    pub latest_development: Option<DevelopmentCheckpointResult>,
    pub latest_people: Option<PeopleCheckpointResult>,
    pub latest_recovery: Option<RecoveryCheckpointResult>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DevelopmentProgramReference {
    pub program_revision: u64,
    pub player_count: u16,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DevelopmentAuthorityIndex {
    pub schema_version: u16,
    pub revision: u64,
    pub production_context: DevelopmentProductionContext,
    pub programs: BTreeMap<ProgramId, DevelopmentProgramReference>,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DevelopmentProgramState {
    pub schema_version: u16,
    pub program_revision: u64,
    pub production_context: DevelopmentProductionContext,
    pub program_id: ProgramId,
    pub roster_player_ids: Vec<PlayerId>,
    pub players: BTreeMap<PlayerId, PlayerDevelopmentRecord>,
    #[serde(with = "pair_map")]
    pub pair_familiarity: BTreeMap<PairKey, PairFamiliarity>,
    pub authoritative_digest: String,
}

pub type DevelopmentProgramSnapshot = DevelopmentProgramState;

/// Builds the Basketball view consumed by roster screens, live games, and
/// season rollover after applying the controlled program's latest persisted
/// Development outcomes.
///
/// Development remains its own CAS-protected authority during the season. This
/// projection prevents that authority from becoming a disconnected side game:
/// skill/tendency gains, academic eligibility, fatigue, workload, and injury
/// recovery all reach the Basketball model that drives actual competition.
pub fn project_development_program_onto_basketball(
    basketball: &BasketballSnapshot,
    program: &DevelopmentProgramState,
) -> Result<BasketballSnapshot, DevelopmentError> {
    program.verify_authoritative_digest()?;
    if program.production_context.source_basketball_revision > basketball.revision
        || program
            .production_context
            .source_basketball_generator_version
            != basketball.generator_version
    {
        return Err(DevelopmentError::InvalidInput(
            "development projection source does not match the Basketball authority".to_owned(),
        ));
    }
    let roster = basketball
        .rosters
        .iter()
        .find(|roster| roster.program_id == program.program_id)
        .ok_or_else(|| {
            DevelopmentError::InvalidInput(format!(
                "development program {} is missing from Basketball rosters",
                program.program_id
            ))
        })?;
    let roster_ids = roster.player_ids.iter().collect::<BTreeSet<_>>();
    let development_ids = program.roster_player_ids.iter().collect::<BTreeSet<_>>();
    if roster_ids != development_ids {
        return Err(DevelopmentError::InvalidInput(
            "development projection roster does not match Basketball".to_owned(),
        ));
    }

    let mut projected = basketball.clone();
    for player in projected
        .players
        .iter_mut()
        .filter(|player| roster_ids.contains(&player.id))
    {
        let record = program.players.get(&player.id).ok_or_else(|| {
            DevelopmentError::InvalidInput(format!(
                "development projection is missing player {}",
                player.id
            ))
        })?;
        player.attributes = record.player.attributes.clone();
        player.tendencies = record.player.tendencies.clone();
        player.health.short_term_fatigue =
            score_to_scale(record.player.availability.short_term_fatigue)?;
        player.health.long_term_workload =
            score_to_scale(record.player.availability.long_term_workload)?;
        player.eligibility.academic_eligible = record.player.academics.eligible;
        player.eligibility.status =
            match (record.player.academics.eligible, player.eligibility.status) {
                (false, EligibilityStatus::Eligible | EligibilityStatus::Ineligible) => {
                    EligibilityStatus::Ineligible
                }
                (true, EligibilityStatus::Ineligible) => EligibilityStatus::Eligible,
                (_, status) => status,
            };

        player.health.injury = match &record.player.availability.injury {
            None => None,
            Some(injury) if injury.days_remaining == 0 => None,
            Some(injury) => {
                let mut projected_injury = player.health.injury.clone().ok_or_else(|| {
                    DevelopmentError::InvalidInput(format!(
                        "development injury for player {} has no Basketball source injury",
                        player.id
                    ))
                })?;
                projected_injury.severity = injury.severity;
                projected_injury.estimated_return_days =
                    [injury.days_remaining, injury.days_remaining];
                projected_injury.recurrence_risk = score_to_scale(injury.recurrence_risk)?;
                Some(projected_injury)
            }
        };
        player.health.availability = match (
            player.health.injury.is_some(),
            record.player.availability.available,
        ) {
            (true, false) => Availability::Out,
            (true, true) | (false, false) => Availability::Limited,
            (false, true) => Availability::Available,
        };
    }
    Ok(projected)
}

fn score_to_scale(score: Score) -> Result<Scale100, DevelopmentError> {
    let value = u8::try_from((score.value() + 5) / 10).map_err(|_| {
        DevelopmentError::InvalidInput("development score cannot project to Scale100".to_owned())
    })?;
    Scale100::new(value).map_err(|error| DevelopmentError::InvalidInput(error.to_string()))
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DevelopmentAuthorityBundle {
    pub index: DevelopmentAuthorityIndex,
    pub programs: BTreeMap<ProgramId, DevelopmentProgramState>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DevelopmentStateAction {
    SetTrainingPlan {
        player_id: PlayerId,
        plan: TrainingPlan,
    },
    RunDevelopmentCheckpoint {
        player_id: PlayerId,
        checkpoint_id: String,
        days: u16,
        coach_development: sim_models::Rating,
        practice_quality: Score,
        facility_quality: Score,
        game_experience: Score,
    },
    RecordSharedFloor {
        first_player_id: PlayerId,
        second_player_id: PlayerId,
        shared_possessions: u32,
        shared_practices: u16,
        shared_seasons: u8,
    },
    RunPeopleCheckpoint {
        player_id: PlayerId,
        checkpoint_id: String,
        team_success: Score,
        individual_performance: Score,
        recent_role: Score,
        relationship_events: Vec<crate::ExplanationFactor>,
        leadership_tension: Score,
    },
    RunRecoveryCheckpoint {
        player_id: PlayerId,
        checkpoint_id: String,
        days: u16,
        minutes_load: Score,
        travel_load: Score,
        recovery_emphasis: Score,
        sports_medicine: Score,
        academic_load: Score,
        academic_support: Score,
        team_culture: Score,
    },
}

impl DevelopmentAuthorityIndex {
    pub fn validate(&self) -> Result<(), DevelopmentError> {
        if self.schema_version != DEVELOPMENT_SCHEMA_VERSION {
            return Err(DevelopmentError::UnsupportedSchema(self.schema_version));
        }
        if self.production_context.season_id.trim().is_empty() || self.programs.is_empty() {
            return Err(DevelopmentError::InvalidInput(
                "development authority index lacks production identity".to_owned(),
            ));
        }
        if self.programs.values().any(|reference| {
            reference.player_count == 0 || !valid_digest(&reference.authoritative_digest)
        }) {
            return Err(DevelopmentError::InvalidInput(
                "development program reference is invalid".to_owned(),
            ));
        }
        Ok(())
    }

    pub fn authoritative_digest(&self) -> Result<String, DevelopmentError> {
        self.validate()?;
        if !valid_digest(&self.authoritative_digest) {
            return Err(DevelopmentError::InvalidInput(
                "development authority index digest is malformed".to_owned(),
            ));
        }
        Ok(self.authoritative_digest.clone())
    }

    pub fn verify_authoritative_digest(&self) -> Result<(), DevelopmentError> {
        self.validate()?;
        if self.authoritative_digest != self.calculate_authoritative_digest()? {
            return Err(DevelopmentError::InvalidInput(
                "development authority index digest does not match its program references"
                    .to_owned(),
            ));
        }
        Ok(())
    }

    pub fn apply_program_update(
        &mut self,
        program: &DevelopmentProgramState,
    ) -> Result<(), DevelopmentError> {
        program.verify_authoritative_digest()?;
        if program.production_context != self.production_context {
            return Err(DevelopmentError::InvalidInput(
                "program development source differs from its authority index".to_owned(),
            ));
        }
        let reference = self.programs.get_mut(&program.program_id).ok_or_else(|| {
            DevelopmentError::InvalidInput(format!(
                "program {} is missing from development authority",
                program.program_id
            ))
        })?;
        if program.program_revision != reference.program_revision.saturating_add(1) {
            return Err(DevelopmentError::InvalidInput(
                "program development revision must advance exactly once".to_owned(),
            ));
        }
        reference.program_revision = program.program_revision;
        reference.player_count = u16::try_from(program.players.len()).map_err(|_| {
            DevelopmentError::InvalidInput(
                "program development roster exceeds supported size".to_owned(),
            )
        })?;
        reference.authoritative_digest = program.authoritative_digest.clone();
        self.revision = self.revision.checked_add(1).ok_or_else(|| {
            DevelopmentError::InvalidInput("development authority revision overflow".to_owned())
        })?;
        self.refresh_authoritative_digest()
    }

    fn calculate_authoritative_digest(&self) -> Result<String, DevelopmentError> {
        let bytes = serde_json::to_vec(&(
            DEVELOPMENT_INDEX_DIGEST_DOMAIN,
            self.schema_version,
            self.revision,
            &self.production_context,
            &self.programs,
        ))
        .map_err(|error| DevelopmentError::Serialization(error.to_string()))?;
        Ok(blake3::hash(&bytes).to_hex().to_string())
    }

    fn refresh_authoritative_digest(&mut self) -> Result<(), DevelopmentError> {
        self.authoritative_digest = self.calculate_authoritative_digest()?;
        Ok(())
    }
}

impl DevelopmentProgramState {
    pub fn validate(&self) -> Result<(), DevelopmentError> {
        if self.schema_version != DEVELOPMENT_SCHEMA_VERSION {
            return Err(DevelopmentError::UnsupportedSchema(self.schema_version));
        }
        let player_ids = self
            .roster_player_ids
            .iter()
            .cloned()
            .collect::<BTreeSet<_>>();
        if self.roster_player_ids.is_empty()
            || player_ids.len() != self.roster_player_ids.len()
            || self.players.len() != self.roster_player_ids.len()
            || self.players.iter().any(|(player_id, record)| {
                !player_ids.contains(player_id)
                    || &record.player.player_id != player_id
                    || &record.morale.player_id != player_id
                    || record.player.schema_version != DEVELOPMENT_SCHEMA_VERSION
                    || record.morale.schema_version != DEVELOPMENT_SCHEMA_VERSION
            })
        {
            return Err(DevelopmentError::InvalidInput(
                "program development roster registry is inconsistent".to_owned(),
            ));
        }
        for (pair, familiarity) in &self.pair_familiarity {
            if pair != &familiarity.pair
                || !player_ids.contains(&pair.first)
                || !player_ids.contains(&pair.second)
            {
                return Err(DevelopmentError::InvalidInput(
                    "pair familiarity references a player outside the program roster".to_owned(),
                ));
            }
        }
        Ok(())
    }

    pub fn authoritative_digest(&self) -> Result<String, DevelopmentError> {
        self.validate()?;
        if !valid_digest(&self.authoritative_digest) {
            return Err(DevelopmentError::InvalidInput(
                "program development digest is malformed".to_owned(),
            ));
        }
        Ok(self.authoritative_digest.clone())
    }

    pub fn verify_authoritative_digest(&self) -> Result<(), DevelopmentError> {
        self.validate()?;
        if self.authoritative_digest != self.calculate_authoritative_digest()? {
            return Err(DevelopmentError::InvalidInput(
                "program development digest does not match its state".to_owned(),
            ));
        }
        Ok(())
    }

    pub fn apply_action(&mut self, action: DevelopmentStateAction) -> Result<(), DevelopmentError> {
        let save_seed = self.production_context.save_seed.clone();
        match action {
            DevelopmentStateAction::SetTrainingPlan { player_id, plan } => {
                self.player_mut(&player_id)?.training_plan = plan;
            }
            DevelopmentStateAction::RunDevelopmentCheckpoint {
                player_id,
                checkpoint_id,
                days,
                coach_development,
                practice_quality,
                facility_quality,
                game_experience,
            } => {
                let season_id = self.production_context.season_id.clone();
                let record = self.player_mut(&player_id)?;
                let result = resolve_development_checkpoint(&DevelopmentCheckpointInput {
                    schema_version: DEVELOPMENT_SCHEMA_VERSION,
                    save_seed: save_seed.clone(),
                    season_id,
                    checkpoint_id,
                    player: record.player.clone(),
                    plan: record.training_plan.clone(),
                    coach_development,
                    practice_quality,
                    facility_quality,
                    game_experience,
                    morale: record.morale.morale,
                    coach_trust: record.morale.coach_trust,
                    days,
                })?;
                record.player = result.player.clone();
                record.latest_development = Some(result);
            }
            DevelopmentStateAction::RecordSharedFloor {
                first_player_id,
                second_player_id,
                shared_possessions,
                shared_practices,
                shared_seasons,
            } => {
                if !self.players.contains_key(&first_player_id)
                    || !self.players.contains_key(&second_player_id)
                {
                    return Err(DevelopmentError::InvalidInput(
                        "shared-floor familiarity requires current teammates".to_owned(),
                    ));
                }
                let pair = PairKey::new(first_player_id, second_player_id)?;
                let existing = self.pair_familiarity.remove(&pair);
                let base = existing.unwrap_or(PairFamiliarity {
                    schema_version: DEVELOPMENT_SCHEMA_VERSION,
                    pair: pair.clone(),
                    shared_possessions: 0,
                    shared_practices: 0,
                    shared_seasons: 0,
                    tactical_familiarity: Score::new(250)?,
                    role_compatibility: Score::new(500)?,
                    personal_affinity: Score::new(500)?,
                    communication_trust: Score::new(500)?,
                    familiarity: Score::new(0)?,
                    explanations: Vec::new(),
                });
                let updated = crate::recalculate_pair_familiarity(PairFamiliarity {
                    shared_possessions: base
                        .shared_possessions
                        .checked_add(shared_possessions)
                        .ok_or_else(|| {
                            DevelopmentError::InvalidInput(
                                "shared possessions exceed supported range".to_owned(),
                            )
                        })?,
                    shared_practices: base.shared_practices.saturating_add(shared_practices),
                    shared_seasons: base.shared_seasons.saturating_add(shared_seasons),
                    ..base
                })?;
                self.pair_familiarity.insert(pair, updated);
            }
            DevelopmentStateAction::RunPeopleCheckpoint {
                player_id,
                checkpoint_id,
                team_success,
                individual_performance,
                recent_role,
                relationship_events,
                leadership_tension,
            } => {
                let season_id = self.production_context.season_id.clone();
                let record = self.player_mut(&player_id)?;
                let result = resolve_people_checkpoint(&PeopleCheckpointInput {
                    schema_version: DEVELOPMENT_SCHEMA_VERSION,
                    save_seed: save_seed.clone(),
                    season_id,
                    checkpoint_id,
                    state: record.morale.clone(),
                    promises: record.promises.clone(),
                    team_success,
                    individual_performance,
                    recent_role,
                    relationship_events,
                    leadership_tension,
                    academics: record.player.academics.clone(),
                    discipline: record.player.discipline.clone(),
                    availability: record.player.availability.clone(),
                })?;
                record.morale = result.state.clone();
                record.promises = result.promises.clone();
                record.latest_people = Some(result);
            }
            DevelopmentStateAction::RunRecoveryCheckpoint {
                player_id,
                checkpoint_id,
                days,
                minutes_load,
                travel_load,
                recovery_emphasis,
                sports_medicine,
                academic_load,
                academic_support,
                team_culture,
            } => {
                let record = self.player_mut(&player_id)?;
                let result = resolve_recovery_checkpoint(&RecoveryCheckpointInput {
                    schema_version: DEVELOPMENT_SCHEMA_VERSION,
                    save_seed,
                    player_id: player_id.clone(),
                    checkpoint_id,
                    days,
                    minutes_load,
                    travel_load,
                    recovery_emphasis,
                    sports_medicine,
                    academic_load,
                    academic_support,
                    team_culture,
                    availability: record.player.availability.clone(),
                    academics: record.player.academics.clone(),
                    discipline: record.player.discipline.clone(),
                })?;
                record.player.availability = result.availability.clone();
                record.player.academics = result.academics.clone();
                record.player.discipline = result.discipline.clone();
                record.latest_recovery = Some(result);
            }
        }
        self.program_revision = self.program_revision.checked_add(1).ok_or_else(|| {
            DevelopmentError::InvalidInput("program development revision overflow".to_owned())
        })?;
        self.validate()?;
        self.refresh_authoritative_digest()
    }

    fn player_mut(
        &mut self,
        player_id: &PlayerId,
    ) -> Result<&mut PlayerDevelopmentRecord, DevelopmentError> {
        self.players.get_mut(player_id).ok_or_else(|| {
            DevelopmentError::InvalidInput(format!(
                "player {player_id} is not registered for program {}",
                self.program_id
            ))
        })
    }

    fn calculate_authoritative_digest(&self) -> Result<String, DevelopmentError> {
        let bytes = serde_json::to_vec(&(
            DEVELOPMENT_PROGRAM_DIGEST_DOMAIN,
            self.schema_version,
            self.program_revision,
            &self.production_context,
            &self.program_id,
            &self.roster_player_ids,
            &self.players,
            pair_map::Serializable(&self.pair_familiarity),
        ))
        .map_err(|error| DevelopmentError::Serialization(error.to_string()))?;
        Ok(blake3::hash(&bytes).to_hex().to_string())
    }

    fn refresh_authoritative_digest(&mut self) -> Result<(), DevelopmentError> {
        self.authoritative_digest = self.calculate_authoritative_digest()?;
        Ok(())
    }
}

pub fn initialize_production_development(
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    basketball: &BasketballSnapshot,
    user_program_id: &ProgramId,
) -> Result<DevelopmentAuthorityBundle, DevelopmentError> {
    world
        .validate()
        .map_err(|error| DevelopmentError::InvalidInput(error.to_string()))?;
    season
        .validate(&world.universe, &world.ruleset)
        .map_err(|error| DevelopmentError::InvalidInput(error.to_string()))?;
    basketball
        .validate(&world.universe, &world.ruleset)
        .map_err(|error| DevelopmentError::InvalidInput(error.to_string()))?;
    if !world
        .universe
        .programs
        .iter()
        .any(|program| &program.id == user_program_id)
    {
        return Err(DevelopmentError::InvalidInput(format!(
            "program {user_program_id} was not found"
        )));
    }
    let source_context = DevelopmentProductionContext {
        save_seed: world.save_seed.clone(),
        season_id: season.season_id.to_string(),
        season_year: season.season_year,
        user_program_id: user_program_id.clone(),
        source_basketball_revision: basketball.revision,
        source_basketball_generator_version: basketball.generator_version.clone(),
    };
    let players_by_id = basketball
        .players
        .iter()
        .map(|player| (player.id.clone(), player))
        .collect::<BTreeMap<_, _>>();
    let mut programs = BTreeMap::new();
    let mut seen_players = BTreeSet::new();
    for roster in &basketball.rosters {
        let mut players = BTreeMap::new();
        for player_id in &roster.player_ids {
            if !seen_players.insert(player_id.clone()) {
                return Err(DevelopmentError::InvalidInput(format!(
                    "player {player_id} appears on multiple rosters"
                )));
            }
            let source = players_by_id.get(player_id).ok_or_else(|| {
                DevelopmentError::InvalidInput(format!(
                    "roster references missing player {player_id}"
                ))
            })?;
            players.insert(
                player_id.clone(),
                production_player_record(world, season, source)?,
            );
        }
        let mut program = DevelopmentProgramState {
            schema_version: DEVELOPMENT_SCHEMA_VERSION,
            program_revision: 0,
            production_context: source_context.clone(),
            program_id: roster.program_id.clone(),
            roster_player_ids: roster.player_ids.clone(),
            players,
            pair_familiarity: BTreeMap::new(),
            authoritative_digest: String::new(),
        };
        program.refresh_authoritative_digest()?;
        program.verify_authoritative_digest()?;
        programs.insert(roster.program_id.clone(), program);
    }
    if seen_players.len() != basketball.players.len()
        || programs.len() != world.universe.programs.len()
    {
        return Err(DevelopmentError::InvalidInput(
            "development initialization did not exactly cover the loaded basketball authority"
                .to_owned(),
        ));
    }
    let references = programs
        .iter()
        .map(|(program_id, state)| {
            Ok((
                program_id.clone(),
                DevelopmentProgramReference {
                    program_revision: state.program_revision,
                    player_count: u16::try_from(state.players.len()).map_err(|_| {
                        DevelopmentError::InvalidInput(
                            "program development roster exceeds supported size".to_owned(),
                        )
                    })?,
                    authoritative_digest: state.authoritative_digest.clone(),
                },
            ))
        })
        .collect::<Result<BTreeMap<_, _>, DevelopmentError>>()?;
    let mut index = DevelopmentAuthorityIndex {
        schema_version: DEVELOPMENT_SCHEMA_VERSION,
        revision: 0,
        production_context: source_context,
        programs: references,
        authoritative_digest: String::new(),
    };
    index.refresh_authoritative_digest()?;
    index.verify_authoritative_digest()?;
    Ok(DevelopmentAuthorityBundle { index, programs })
}

pub fn rollover_production_development(
    current: &DevelopmentAuthorityBundle,
    next_world: &WorldSnapshot,
    next_season: &SeasonSnapshot,
    next_basketball: &BasketballSnapshot,
) -> Result<DevelopmentAuthorityBundle, DevelopmentError> {
    current.index.verify_authoritative_digest()?;
    next_world
        .validate()
        .map_err(|error| DevelopmentError::InvalidInput(error.to_string()))?;
    next_season
        .validate(&next_world.universe, &next_world.ruleset)
        .map_err(|error| DevelopmentError::InvalidInput(error.to_string()))?;
    next_basketball
        .validate(&next_world.universe, &next_world.ruleset)
        .map_err(|error| DevelopmentError::InvalidInput(error.to_string()))?;
    let previous_context = &current.index.production_context;
    let expected_year = previous_context
        .season_year
        .checked_add(1)
        .ok_or_else(|| DevelopmentError::InvalidInput("season year overflow".to_owned()))?;
    if next_season.season_year != expected_year
        || next_world.calendar.season_year != expected_year
        || next_world.calendar.season_id != next_season.season_id
        || next_world.save_seed != previous_context.save_seed
        || next_basketball.revision <= previous_context.source_basketball_revision
        || next_basketball.generator_version != previous_context.source_basketball_generator_version
    {
        return Err(DevelopmentError::InvalidInput(
            "next-season Development sources do not continue the current authority".to_owned(),
        ));
    }
    if current.programs.len() != current.index.programs.len() {
        return Err(DevelopmentError::InvalidInput(
            "development authority bundle omits persisted program shards".to_owned(),
        ));
    }
    for (program_id, reference) in &current.index.programs {
        let program = current.programs.get(program_id).ok_or_else(|| {
            DevelopmentError::InvalidInput(format!(
                "development authority bundle omits program {program_id}"
            ))
        })?;
        program.verify_authoritative_digest()?;
        if program.production_context != *previous_context
            || program.program_revision != reference.program_revision
            || program.players.len() != usize::from(reference.player_count)
            || program.authoritative_digest != reference.authoritative_digest
        {
            return Err(DevelopmentError::InvalidInput(format!(
                "development program {program_id} does not match its authority reference"
            )));
        }
    }

    let next_program_ids = next_world
        .universe
        .programs
        .iter()
        .map(|program| program.id.clone())
        .collect::<BTreeSet<_>>();
    if next_program_ids != current.programs.keys().cloned().collect()
        || next_program_ids
            != next_basketball
                .rosters
                .iter()
                .map(|roster| roster.program_id.clone())
                .collect()
    {
        return Err(DevelopmentError::InvalidInput(
            "next-season Development program registry is not continuous".to_owned(),
        ));
    }
    let next_context = DevelopmentProductionContext {
        save_seed: next_world.save_seed.clone(),
        season_id: next_season.season_id.to_string(),
        season_year: next_season.season_year,
        user_program_id: previous_context.user_program_id.clone(),
        source_basketball_revision: next_basketball.revision,
        source_basketball_generator_version: next_basketball.generator_version.clone(),
    };
    let players_by_id = next_basketball
        .players
        .iter()
        .map(|player| (player.id.clone(), player))
        .collect::<BTreeMap<_, _>>();
    let mut programs = BTreeMap::new();
    let mut seen_players = BTreeSet::new();
    for roster in &next_basketball.rosters {
        let previous = current.programs.get(&roster.program_id).ok_or_else(|| {
            DevelopmentError::InvalidInput(format!(
                "next roster references unknown development program {}",
                roster.program_id
            ))
        })?;
        let roster_ids = roster.player_ids.iter().cloned().collect::<BTreeSet<_>>();
        let mut players = BTreeMap::new();
        for player_id in &roster.player_ids {
            if !seen_players.insert(player_id.clone()) {
                return Err(DevelopmentError::InvalidInput(format!(
                    "player {player_id} appears on multiple next-season rosters"
                )));
            }
            let source = players_by_id.get(player_id).ok_or_else(|| {
                DevelopmentError::InvalidInput(format!(
                    "next-season roster references missing player {player_id}"
                ))
            })?;
            let mut record = production_player_record(next_world, next_season, source)?;
            if let Some(prior) = previous.players.get(player_id) {
                record.player.potential = prior.player.potential.clone();
                record.player.discipline = prior.player.discipline.clone();
                record.training_plan = prior.training_plan.clone();
                record.morale = prior.morale.clone();
                record.promises = prior.promises.clone();
                record.latest_development = prior.latest_development.clone();
                record.latest_people = prior.latest_people.clone();
                record.latest_recovery = prior.latest_recovery.clone();
            }
            players.insert(player_id.clone(), record);
        }
        let pair_familiarity = previous
            .pair_familiarity
            .iter()
            .filter(|(pair, _)| {
                roster_ids.contains(&pair.first) && roster_ids.contains(&pair.second)
            })
            .map(|(pair, familiarity)| (pair.clone(), familiarity.clone()))
            .collect();
        let mut program = DevelopmentProgramState {
            schema_version: DEVELOPMENT_SCHEMA_VERSION,
            program_revision: previous.program_revision.checked_add(1).ok_or_else(|| {
                DevelopmentError::InvalidInput(
                    "development program revision overflow during rollover".to_owned(),
                )
            })?,
            production_context: next_context.clone(),
            program_id: roster.program_id.clone(),
            roster_player_ids: roster.player_ids.clone(),
            players,
            pair_familiarity,
            authoritative_digest: String::new(),
        };
        program.refresh_authoritative_digest()?;
        program.verify_authoritative_digest()?;
        programs.insert(roster.program_id.clone(), program);
    }
    if seen_players.len() != next_basketball.players.len() {
        return Err(DevelopmentError::InvalidInput(
            "next-season Development authority does not exactly cover Basketball players"
                .to_owned(),
        ));
    }
    let references = programs
        .iter()
        .map(|(program_id, state)| {
            Ok((
                program_id.clone(),
                DevelopmentProgramReference {
                    program_revision: state.program_revision,
                    player_count: u16::try_from(state.players.len()).map_err(|_| {
                        DevelopmentError::InvalidInput(
                            "program development roster exceeds supported size".to_owned(),
                        )
                    })?,
                    authoritative_digest: state.authoritative_digest.clone(),
                },
            ))
        })
        .collect::<Result<BTreeMap<_, _>, DevelopmentError>>()?;
    let mut index = DevelopmentAuthorityIndex {
        schema_version: DEVELOPMENT_SCHEMA_VERSION,
        revision: current.index.revision.checked_add(1).ok_or_else(|| {
            DevelopmentError::InvalidInput(
                "development authority revision overflow during rollover".to_owned(),
            )
        })?,
        production_context: next_context,
        programs: references,
        authoritative_digest: String::new(),
    };
    index.refresh_authoritative_digest()?;
    index.verify_authoritative_digest()?;
    Ok(DevelopmentAuthorityBundle { index, programs })
}

fn production_player_record(
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    source: &Player,
) -> Result<PlayerDevelopmentRecord, DevelopmentError> {
    let overall = source.attributes.average();
    let variation = stable_variation(world, season, &source.id);
    let ceiling = overall
        .saturating_add(5 + variation % 10)
        .min(99)
        .max(overall);
    let confidence = Score::new(560 + u16::from(variation) * 20)?;
    let fatigue = Score::new(u16::from(source.health.short_term_fatigue.value()) * 10)?;
    let workload = Score::new(u16::from(source.health.long_term_workload.value()) * 10)?;
    let injury = source.health.injury.as_ref().map(|injury| InjuryState {
        body_area: format!("{:?}", injury.body_area),
        severity: injury.severity,
        days_remaining: injury.estimated_return_days[1],
        medical_confidence: Score::new(650).expect("constant score"),
        recurrence_risk: Score::new(u16::from(injury.recurrence_risk.value()) * 10)
            .expect("scale converts to score"),
        playing_through: source.health.availability == Availability::Limited,
    });
    let standing = if source.eligibility.academic_eligible {
        760
    } else {
        180
    };
    let academics = AcademicState {
        standing: Score::new(standing)?,
        support_level: Score::new(600)?,
        eligibility_risk: Score::new(1_000 - standing)?,
        eligible: source.eligibility.academic_eligible,
    };
    let player = DevelopmentPlayer {
        schema_version: DEVELOPMENT_SCHEMA_VERSION,
        player_id: source.id.clone(),
        age: class_age(source.eligibility.class_year),
        attributes: source.attributes.clone(),
        tendencies: source.tendencies.clone(),
        personality: source.personality.clone(),
        potential: PotentialProfile {
            true_ceiling: ceiling,
            staff_range: [
                ceiling.saturating_sub(6 + variation % 4).max(overall),
                ceiling,
            ],
            confidence,
            late_bloomer: variation == 9,
        },
        availability: AvailabilityState {
            short_term_fatigue: fatigue,
            long_term_workload: workload,
            injury,
            available: source.health.availability != Availability::Out,
        },
        academics: academics.clone(),
        discipline: DisciplineState {
            conduct: Score::new(780)?,
            incident_risk: Score::new(
                380_u16.saturating_sub(u16::from(source.personality.stability.value()) * 2),
            )?,
            active_suspension_games: 0,
            incident_count: 0,
        },
    };
    let morale = MoraleState {
        schema_version: DEVELOPMENT_SCHEMA_VERSION,
        player_id: source.id.clone(),
        morale: Score::new(650 + u16::from(source.personality.stability.value()))?,
        coach_trust: Score::new(620 + u16::from(source.personality.coachability.value()))?,
        role_satisfaction: Score::new(650)?,
        team_outlook: Score::new(600)?,
        teammate_connection: Score::new(
            600 + u16::from(source.personality.team_orientation.value()),
        )?,
        agreement_satisfaction: Score::new(600)?,
        draft_outlook: Score::new(u16::from(overall.saturating_sub(25)) * 10)?,
        location_fit: Score::new(650)?,
        portal_risk: Score::new(220)?,
        explanations: Vec::new(),
    };
    Ok(PlayerDevelopmentRecord {
        first_name: source.identity.first_name.clone(),
        last_name: source.identity.last_name.clone(),
        class_year: source.eligibility.class_year,
        primary_position: source.positions.primary,
        archetype: source.archetype,
        player,
        training_plan: TrainingPlan {
            skill_focus: Some(default_skill_focus(source)),
            tendency_focus: Some(default_tendency_focus(source)),
            intensity: Score::new(600)?,
            conditioning_emphasis: Score::new(500)?,
            recovery_emphasis: Score::new(500)?,
        },
        morale,
        promises: Vec::new(),
        latest_development: None,
        latest_people: None,
        latest_recovery: None,
    })
}

fn class_age(class_year: ClassYear) -> u8 {
    match class_year {
        ClassYear::Freshman => 18,
        ClassYear::Sophomore => 19,
        ClassYear::Junior => 20,
        ClassYear::Senior => 21,
        ClassYear::Graduate => 22,
    }
}

fn default_skill_focus(player: &Player) -> SkillFocus {
    let choices = [
        (player.attributes.finishing.value(), SkillFocus::Finishing),
        (
            player.attributes.three_point.value(),
            SkillFocus::ThreePoint,
        ),
        (player.attributes.passing.value(), SkillFocus::Passing),
        (
            player.attributes.perimeter_defense.value(),
            SkillFocus::PerimeterDefense,
        ),
        (
            player.attributes.interior_defense.value(),
            SkillFocus::InteriorDefense,
        ),
        (
            player.attributes.defensive_rebounding.value(),
            SkillFocus::DefensiveRebounding,
        ),
    ];
    choices
        .into_iter()
        .min_by_key(|(rating, _)| *rating)
        .map(|(_, focus)| focus)
        .expect("development focus choices are nonempty")
}

fn default_tendency_focus(player: &Player) -> TendencyFocus {
    if player.tendencies.three_point_frequency.value() < 40
        && player.attributes.three_point.value() >= 70
    {
        TendencyFocus::MoreThreePointAttempts
    } else if player.tendencies.pass_versus_shoot.value() < 45 {
        TendencyFocus::MorePassing
    } else {
        TendencyFocus::MoreTransition
    }
}

fn stable_variation(world: &WorldSnapshot, season: &SeasonSnapshot, player_id: &PlayerId) -> u8 {
    let bytes = serde_json::to_vec(&(
        "cbb-dynasty/development-production-player/v1",
        &world.save_id,
        &world.universe.generator_seed,
        &season.season_id,
        player_id,
    ))
    .expect("typed development seed serializes");
    blake3::hash(&bytes).as_bytes()[0] % 10
}

fn valid_digest(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}
