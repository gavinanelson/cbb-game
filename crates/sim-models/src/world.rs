use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::{
    ArenaId, ConferenceId, ProgramId, RivalryId, RulesetId, SaveId, SeasonId, StableIdError,
};

pub const WORLD_SCHEMA_VERSION: u16 = 1;
pub const UNIVERSE_SCHEMA_VERSION: u16 = 1;
pub const RULESET_SCHEMA_VERSION: u16 = 1;
pub const CALENDAR_SCHEMA_VERSION: u16 = 1;
pub const UNIVERSE_GENERATOR_VERSION: &str = "generator-v1";
pub const DEFAULT_RULESET_VERSION: &str = "ruleset-v1";
pub const RNG_VERSION: &str = "chacha8-v1";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ConferenceIdentity {
    pub id: ConferenceId,
    pub display_name: String,
    pub short_name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ArenaIdentity {
    pub id: ArenaId,
    pub display_name: String,
    pub location_name: String,
    pub capacity: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProgramIdentity {
    pub id: ProgramId,
    pub location_name: String,
    pub display_name: String,
    pub short_name: String,
    pub conference_id: ConferenceId,
    pub arena_id: ArenaId,
    pub primary_color: String,
    pub secondary_color: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RivalryIdentity {
    pub id: RivalryId,
    pub display_name: String,
    pub program_ids: [ProgramId; 2],
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UniverseSnapshot {
    pub schema_version: u16,
    pub generator_version: String,
    pub rng_version: String,
    pub generator_seed: String,
    pub programs: Vec<ProgramIdentity>,
    pub conferences: Vec<ConferenceIdentity>,
    pub arenas: Vec<ArenaIdentity>,
    pub rivalries: Vec<RivalryIdentity>,
}

impl UniverseSnapshot {
    #[must_use]
    pub fn canonicalize(mut self) -> Self {
        self.programs.sort_by(|left, right| left.id.cmp(&right.id));
        self.conferences
            .sort_by(|left, right| left.id.cmp(&right.id));
        self.arenas.sort_by(|left, right| left.id.cmp(&right.id));
        for rivalry in &mut self.rivalries {
            rivalry.program_ids.sort();
        }
        self.rivalries.sort_by(|left, right| left.id.cmp(&right.id));
        self
    }

    pub fn validate(&self) -> Result<(), WorldModelError> {
        if self.schema_version != UNIVERSE_SCHEMA_VERSION {
            return Err(WorldModelError::UnsupportedSchema {
                model: "universe",
                found: self.schema_version,
            });
        }
        if self.generator_version != UNIVERSE_GENERATOR_VERSION || self.rng_version != RNG_VERSION {
            return Err(WorldModelError::InvalidUniverse(
                "unsupported generator or RNG version".to_owned(),
            ));
        }
        parse_canonical_seed(&self.generator_seed)?;
        if self.programs.len() < 2 || self.conferences.is_empty() {
            return Err(WorldModelError::InvalidUniverse(
                "a universe requires at least two programs and one conference".to_owned(),
            ));
        }
        if !strictly_sorted_by(&self.programs, |program| &program.id)
            || !strictly_sorted_by(&self.conferences, |conference| &conference.id)
            || !strictly_sorted_by(&self.arenas, |arena| &arena.id)
            || !strictly_sorted_by(&self.rivalries, |rivalry| &rivalry.id)
        {
            return Err(WorldModelError::InvalidUniverse(
                "entity collections must use canonical stable-ID order".to_owned(),
            ));
        }

        let conference_ids = self
            .conferences
            .iter()
            .map(|conference| conference.id.clone())
            .collect::<BTreeSet<_>>();
        let arena_ids = self
            .arenas
            .iter()
            .map(|arena| arena.id.clone())
            .collect::<BTreeSet<_>>();
        let program_ids = self
            .programs
            .iter()
            .map(|program| program.id.clone())
            .collect::<BTreeSet<_>>();

        if conference_ids.len() != self.conferences.len()
            || arena_ids.len() != self.arenas.len()
            || program_ids.len() != self.programs.len()
        {
            return Err(WorldModelError::InvalidUniverse(
                "stable entity IDs must be unique".to_owned(),
            ));
        }

        let mut conference_members = BTreeMap::<ConferenceId, usize>::new();
        for conference in &self.conferences {
            validate_text(&conference.display_name, 120)?;
            validate_text(&conference.short_name, 24)?;
            conference_members.insert(conference.id.clone(), 0);
        }
        for arena in &self.arenas {
            validate_text(&arena.display_name, 120)?;
            validate_text(&arena.location_name, 120)?;
            if !(100..=150_000).contains(&arena.capacity) {
                return Err(WorldModelError::InvalidUniverse(format!(
                    "arena {} has invalid capacity",
                    arena.id
                )));
            }
        }
        for program in &self.programs {
            validate_text(&program.location_name, 120)?;
            validate_text(&program.display_name, 120)?;
            validate_text(&program.short_name, 24)?;
            validate_hex_color(&program.primary_color)?;
            validate_hex_color(&program.secondary_color)?;
            if !conference_ids.contains(&program.conference_id) {
                return Err(WorldModelError::InvalidUniverse(format!(
                    "program {} references unknown conference {}",
                    program.id, program.conference_id
                )));
            }
            if !arena_ids.contains(&program.arena_id) {
                return Err(WorldModelError::InvalidUniverse(format!(
                    "program {} references unknown arena {}",
                    program.id, program.arena_id
                )));
            }
            *conference_members
                .get_mut(&program.conference_id)
                .expect("conference existence checked") += 1;
        }
        if conference_members.values().any(|count| *count == 0) {
            return Err(WorldModelError::InvalidUniverse(
                "every conference must contain at least one program".to_owned(),
            ));
        }

        let mut rivalry_pairs = BTreeSet::new();
        for rivalry in &self.rivalries {
            validate_text(&rivalry.display_name, 120)?;
            if rivalry.program_ids[0] >= rivalry.program_ids[1] {
                return Err(WorldModelError::InvalidUniverse(format!(
                    "rivalry {} must contain two distinct programs in canonical order",
                    rivalry.id
                )));
            }
            if rivalry
                .program_ids
                .iter()
                .any(|program_id| !program_ids.contains(program_id))
            {
                return Err(WorldModelError::InvalidUniverse(format!(
                    "rivalry {} references an unknown program",
                    rivalry.id
                )));
            }
            if !rivalry_pairs.insert(rivalry.program_ids.clone()) {
                return Err(WorldModelError::InvalidUniverse(
                    "a program pair cannot have duplicate rivalries".to_owned(),
                ));
            }
        }
        Ok(())
    }
}

fn strictly_sorted_by<T, K: Ord>(items: &[T], key: impl Fn(&T) -> &K) -> bool {
    items
        .windows(2)
        .all(|window| key(&window[0]) < key(&window[1]))
}

fn validate_text(value: &str, max_length: usize) -> Result<(), WorldModelError> {
    if value.trim().is_empty() || value.len() > max_length || value.chars().any(char::is_control) {
        return Err(WorldModelError::InvalidUniverse(
            "identity text is empty, too long, or contains control characters".to_owned(),
        ));
    }
    Ok(())
}

fn validate_hex_color(value: &str) -> Result<(), WorldModelError> {
    if value.len() != 7
        || !value.starts_with('#')
        || !value[1..].bytes().all(|byte| byte.is_ascii_hexdigit())
    {
        return Err(WorldModelError::InvalidUniverse(format!(
            "{value} is not a six-digit hexadecimal color"
        )));
    }
    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SeasonPhase {
    Offseason,
    Preseason,
    NonConference,
    Conference,
    ConferenceTournament,
    NationalPostseason,
    SeasonArchive,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SeasonPhaseStart {
    pub phase: SeasonPhase,
    pub start_day: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RosterRules {
    pub maximum_players: u8,
    pub minimum_players: u8,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GameRules {
    pub regulation_periods: u8,
    pub period_minutes: u8,
    pub overtime_minutes: u8,
    pub shot_clock_seconds: u8,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SchedulingRules {
    pub regular_season_games: u8,
    pub conference_games: u8,
    pub season_length_days: u16,
    pub phase_starts: Vec<SeasonPhaseStart>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RulesetSnapshot {
    pub schema_version: u16,
    pub id: RulesetId,
    pub version: String,
    pub effective_season: u16,
    pub roster: RosterRules,
    pub game: GameRules,
    pub scheduling: SchedulingRules,
}

impl RulesetSnapshot {
    pub fn validate(&self) -> Result<(), WorldModelError> {
        if self.schema_version != RULESET_SCHEMA_VERSION {
            return Err(WorldModelError::UnsupportedSchema {
                model: "ruleset",
                found: self.schema_version,
            });
        }
        if self.version != DEFAULT_RULESET_VERSION || self.effective_season < 1900 {
            return Err(WorldModelError::InvalidRules(
                "unsupported ruleset version or effective season".to_owned(),
            ));
        }
        if self.roster.minimum_players < 5
            || self.roster.maximum_players < self.roster.minimum_players
            || self.roster.maximum_players > 30
        {
            return Err(WorldModelError::InvalidRules(
                "roster bounds are invalid".to_owned(),
            ));
        }
        if self.game.regulation_periods == 0
            || self.game.period_minutes == 0
            || self.game.overtime_minutes == 0
            || !(20..=60).contains(&self.game.shot_clock_seconds)
        {
            return Err(WorldModelError::InvalidRules(
                "game timing values are invalid".to_owned(),
            ));
        }
        if self.scheduling.regular_season_games == 0
            || self.scheduling.conference_games > self.scheduling.regular_season_games
            || !(180..=500).contains(&self.scheduling.season_length_days)
        {
            return Err(WorldModelError::InvalidRules(
                "schedule size or season length is invalid".to_owned(),
            ));
        }

        let phases = &self.scheduling.phase_starts;
        if phases.first()
            != Some(&SeasonPhaseStart {
                phase: SeasonPhase::Offseason,
                start_day: 0,
            })
            || phases.last().map(|phase| phase.phase) != Some(SeasonPhase::SeasonArchive)
            || phases
                .windows(2)
                .any(|window| window[0].start_day >= window[1].start_day)
            || phases
                .iter()
                .any(|phase| phase.start_day >= self.scheduling.season_length_days)
        {
            return Err(WorldModelError::InvalidRules(
                "season phases must begin at day zero and increase through archive".to_owned(),
            ));
        }
        let unique_phases = phases
            .iter()
            .map(|phase| phase.phase)
            .collect::<BTreeSet<_>>();
        if unique_phases.len() != phases.len() {
            return Err(WorldModelError::InvalidRules(
                "season phases cannot repeat".to_owned(),
            ));
        }
        Ok(())
    }

    pub fn phase_for_day(&self, day: u16) -> Result<SeasonPhase, WorldModelError> {
        self.validate()?;
        if day >= self.scheduling.season_length_days {
            return Err(WorldModelError::InvalidCalendar(format!(
                "day {day} exceeds the season length"
            )));
        }
        self.scheduling
            .phase_starts
            .iter()
            .rev()
            .find(|phase| phase.start_day <= day)
            .map(|phase| phase.phase)
            .ok_or_else(|| {
                WorldModelError::InvalidCalendar("calendar has no active phase".to_owned())
            })
    }
}

#[must_use]
pub fn default_ruleset_v1(effective_season: u16) -> RulesetSnapshot {
    RulesetSnapshot {
        schema_version: RULESET_SCHEMA_VERSION,
        id: RulesetId::new("rul_00000001").expect("built-in ruleset ID is valid"),
        version: DEFAULT_RULESET_VERSION.to_owned(),
        effective_season,
        roster: RosterRules {
            maximum_players: 15,
            minimum_players: 5,
        },
        game: GameRules {
            regulation_periods: 2,
            period_minutes: 20,
            overtime_minutes: 5,
            shot_clock_seconds: 30,
        },
        scheduling: SchedulingRules {
            regular_season_games: 31,
            conference_games: 20,
            season_length_days: 365,
            phase_starts: vec![
                SeasonPhaseStart {
                    phase: SeasonPhase::Offseason,
                    start_day: 0,
                },
                SeasonPhaseStart {
                    phase: SeasonPhase::Preseason,
                    start_day: 120,
                },
                SeasonPhaseStart {
                    phase: SeasonPhase::NonConference,
                    start_day: 160,
                },
                SeasonPhaseStart {
                    phase: SeasonPhase::Conference,
                    start_day: 220,
                },
                SeasonPhaseStart {
                    phase: SeasonPhase::ConferenceTournament,
                    start_day: 300,
                },
                SeasonPhaseStart {
                    phase: SeasonPhase::NationalPostseason,
                    start_day: 315,
                },
                SeasonPhaseStart {
                    phase: SeasonPhase::SeasonArchive,
                    start_day: 350,
                },
            ],
        },
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CalendarState {
    pub schema_version: u16,
    pub season_id: SeasonId,
    pub season_year: u16,
    pub day_of_season: u16,
    pub phase: SeasonPhase,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CalendarAdvance {
    pub from_day: u16,
    pub to_day: u16,
    pub from_phase: SeasonPhase,
    pub to_phase: SeasonPhase,
    pub crossed_phases: Vec<SeasonPhase>,
}

impl CalendarState {
    pub fn new(season_year: u16, ruleset: &RulesetSnapshot) -> Result<Self, WorldModelError> {
        ruleset.validate()?;
        if season_year < ruleset.effective_season {
            return Err(WorldModelError::InvalidCalendar(
                "season year predates the ruleset".to_owned(),
            ));
        }
        let season_id = SeasonId::new(format!("ssn_{season_year:08}"))?;
        Ok(Self {
            schema_version: CALENDAR_SCHEMA_VERSION,
            season_id,
            season_year,
            day_of_season: 0,
            phase: ruleset.phase_for_day(0)?,
        })
    }

    pub fn validate(&self, ruleset: &RulesetSnapshot) -> Result<(), WorldModelError> {
        if self.schema_version != CALENDAR_SCHEMA_VERSION {
            return Err(WorldModelError::UnsupportedSchema {
                model: "calendar",
                found: self.schema_version,
            });
        }
        let expected_id = SeasonId::new(format!("ssn_{:08}", self.season_year))?;
        if self.season_id != expected_id
            || self.season_year < ruleset.effective_season
            || self.phase != ruleset.phase_for_day(self.day_of_season)?
        {
            return Err(WorldModelError::InvalidCalendar(
                "calendar identity, year, day, and phase are inconsistent".to_owned(),
            ));
        }
        Ok(())
    }

    pub fn advance_days(
        &mut self,
        days: u16,
        ruleset: &RulesetSnapshot,
    ) -> Result<CalendarAdvance, WorldModelError> {
        self.validate(ruleset)?;
        if days == 0 {
            return Err(WorldModelError::InvalidCalendar(
                "advance requires at least one day".to_owned(),
            ));
        }
        let to_day = self
            .day_of_season
            .checked_add(days)
            .filter(|day| *day < ruleset.scheduling.season_length_days)
            .ok_or_else(|| {
                WorldModelError::InvalidCalendar(
                    "advance would move beyond the current season".to_owned(),
                )
            })?;
        let from_day = self.day_of_season;
        let from_phase = self.phase;
        let to_phase = ruleset.phase_for_day(to_day)?;
        let crossed_phases = ruleset
            .scheduling
            .phase_starts
            .iter()
            .filter(|phase| phase.start_day > from_day && phase.start_day <= to_day)
            .map(|phase| phase.phase)
            .collect();

        self.day_of_season = to_day;
        self.phase = to_phase;

        Ok(CalendarAdvance {
            from_day,
            to_day,
            from_phase,
            to_phase,
            crossed_phases,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WorldSnapshot {
    pub schema_version: u16,
    pub save_id: SaveId,
    pub save_seed: String,
    pub revision: u64,
    pub universe: UniverseSnapshot,
    pub ruleset: RulesetSnapshot,
    pub rules_hash: String,
    pub calendar: CalendarState,
}

impl WorldSnapshot {
    pub fn validate(&self) -> Result<(), WorldModelError> {
        if self.schema_version != WORLD_SCHEMA_VERSION {
            return Err(WorldModelError::UnsupportedSchema {
                model: "world",
                found: self.schema_version,
            });
        }
        parse_canonical_seed(&self.save_seed)?;
        if self.universe.generator_seed != self.save_seed {
            return Err(WorldModelError::InvalidWorld(
                "world and universe seeds must match".to_owned(),
            ));
        }
        self.universe.validate()?;
        self.ruleset.validate()?;
        self.calendar.validate(&self.ruleset)?;
        if self.rules_hash.len() != 64
            || !self
                .rules_hash
                .bytes()
                .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
        {
            return Err(WorldModelError::InvalidWorld(
                "rules hash must be a 64-character lowercase hexadecimal digest".to_owned(),
            ));
        }
        Ok(())
    }
}

#[must_use]
pub fn canonical_seed(seed: u64) -> String {
    seed.to_string()
}

pub fn parse_canonical_seed(value: &str) -> Result<u64, WorldModelError> {
    if value.is_empty()
        || value.len() > 20
        || (value != "0" && value.starts_with('0'))
        || !value.bytes().all(|byte| byte.is_ascii_digit())
    {
        return Err(WorldModelError::InvalidSeed);
    }
    value.parse().map_err(|_| WorldModelError::InvalidSeed)
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum WorldModelError {
    #[error("unsupported {model} schema version {found}")]
    UnsupportedSchema { model: &'static str, found: u16 },
    #[error("save seed must be a canonical unsigned 64-bit decimal string")]
    InvalidSeed,
    #[error("universe is invalid: {0}")]
    InvalidUniverse(String),
    #[error("ruleset is invalid: {0}")]
    InvalidRules(String),
    #[error("calendar is invalid: {0}")]
    InvalidCalendar(String),
    #[error("world is invalid: {0}")]
    InvalidWorld(String),
    #[error(transparent)]
    InvalidStableId(#[from] StableIdError),
}

#[cfg(test)]
mod tests {
    use super::{
        CalendarState, SeasonPhase, WorldModelError, canonical_seed, default_ruleset_v1,
        parse_canonical_seed,
    };

    #[test]
    fn canonical_seed_round_trips_boundaries() {
        for seed in [0, 1, 42, u64::MAX] {
            let encoded = canonical_seed(seed);
            assert_eq!(parse_canonical_seed(&encoded), Ok(seed));
        }
        assert_eq!(
            parse_canonical_seed("01"),
            Err(WorldModelError::InvalidSeed)
        );
        assert_eq!(
            parse_canonical_seed("-1"),
            Err(WorldModelError::InvalidSeed)
        );
    }

    #[test]
    fn default_ruleset_has_deterministic_phase_boundaries() {
        let rules = default_ruleset_v1(2026);
        rules.validate().expect("default ruleset should validate");

        assert_eq!(
            rules.phase_for_day(0).expect("day zero"),
            SeasonPhase::Offseason
        );
        assert_eq!(
            rules.phase_for_day(159).expect("preseason end"),
            SeasonPhase::Preseason
        );
        assert_eq!(
            rules.phase_for_day(160).expect("nonconference start"),
            SeasonPhase::NonConference
        );
        assert_eq!(
            rules.phase_for_day(350).expect("archive start"),
            SeasonPhase::SeasonArchive
        );
    }

    #[test]
    fn calendar_reports_every_crossed_phase_in_order() {
        let rules = default_ruleset_v1(2026);
        let mut calendar = CalendarState::new(2026, &rules).expect("calendar");
        let advance = calendar.advance_days(320, &rules).expect("advance");

        assert_eq!(advance.from_day, 0);
        assert_eq!(advance.to_day, 320);
        assert_eq!(
            advance.crossed_phases,
            [
                SeasonPhase::Preseason,
                SeasonPhase::NonConference,
                SeasonPhase::Conference,
                SeasonPhase::ConferenceTournament,
                SeasonPhase::NationalPostseason,
            ]
        );
        calendar.validate(&rules).expect("advanced calendar");
    }

    #[test]
    fn failed_calendar_advance_does_not_mutate_state() {
        let rules = default_ruleset_v1(2026);
        let mut calendar = CalendarState::new(2026, &rules).expect("calendar");
        let original = calendar.clone();

        assert!(calendar.advance_days(365, &rules).is_err());
        assert_eq!(calendar, original);
    }
}
