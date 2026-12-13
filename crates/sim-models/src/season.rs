use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::{
    ArenaId, BracketId, ConferenceId, GameId, ProgramId, RNG_VERSION, RulesetSnapshot, SeasonId,
    SeasonPhase, StableIdError, UniverseSnapshot, parse_canonical_seed,
};

pub const CONFERENCE_FORMAT_SCHEMA_VERSION: u16 = 1;
pub const SCHEDULE_SCHEMA_VERSION: u16 = 1;
pub const STANDINGS_SCHEMA_VERSION: u16 = 1;
pub const RANKINGS_SCHEMA_VERSION: u16 = 1;
pub const BRACKET_SCHEMA_VERSION: u16 = 1;
pub const SEASON_SCHEMA_VERSION: u16 = 1;
pub const SEASON_GENERATOR_VERSION: &str = "season-generator-v1";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ConferenceTournamentFormat {
    pub field_size: u16,
    pub single_elimination: bool,
    pub bye_count: u16,
    pub double_bye_count: u16,
    pub neutral_site: bool,
    pub automatic_bid: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ConferenceFormat {
    pub schema_version: u16,
    pub conference_id: ConferenceId,
    pub member_ids: Vec<ProgramId>,
    pub division_names: Vec<String>,
    pub conference_games_per_team: u8,
    pub home_and_home_opponents: Vec<[ProgramId; 2]>,
    pub protected_rivalries: Vec<[ProgramId; 2]>,
    pub tournament: ConferenceTournamentFormat,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum VenueType {
    Home,
    Neutral,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum GameStatus {
    Scheduled,
    Final,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GameResult {
    pub home_score: u16,
    pub away_score: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ScheduledGame {
    pub id: GameId,
    pub season_id: SeasonId,
    pub day: u16,
    pub home_program_id: ProgramId,
    pub away_program_id: ProgramId,
    pub arena_id: ArenaId,
    pub venue_type: VenueType,
    pub conference_id: Option<ConferenceId>,
    pub status: GameStatus,
    pub result: Option<GameResult>,
}

impl ScheduledGame {
    #[must_use]
    pub fn is_conference_game(&self) -> bool {
        self.conference_id.is_some()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ScheduleSnapshot {
    pub schema_version: u16,
    pub season_id: SeasonId,
    pub games: Vec<ScheduledGame>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StandingEntry {
    pub program_id: ProgramId,
    pub wins: u16,
    pub losses: u16,
    pub conference_wins: u16,
    pub conference_losses: u16,
    pub points_for: u32,
    pub points_against: u32,
}

impl StandingEntry {
    #[must_use]
    pub const fn games_played(&self) -> u16 {
        self.wins + self.losses
    }

    #[must_use]
    pub const fn conference_games_played(&self) -> u16 {
        self.conference_wins + self.conference_losses
    }

    #[must_use]
    pub fn point_differential(&self) -> i64 {
        i64::from(self.points_for) - i64::from(self.points_against)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StandingsSnapshot {
    pub schema_version: u16,
    pub entries: Vec<StandingEntry>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PollKind {
    Media,
    Coaches,
    Analytics,
    TournamentResume,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RankingEntry {
    pub rank: u16,
    pub program_id: ProgramId,
    pub score_basis_points: i32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RankingsSnapshot {
    pub schema_version: u16,
    pub as_of_day: u16,
    pub polls: BTreeMap<PollKind, Vec<RankingEntry>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum BracketKind {
    Conference { conference_id: ConferenceId },
    National,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum BracketStatus {
    Pending,
    Seeded,
    InProgress,
    Complete,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BracketEntrant {
    pub seed: u16,
    pub program_id: ProgramId,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BracketGame {
    pub round: u8,
    pub slot: u16,
    pub program_ids: [Option<ProgramId>; 2],
    pub winner_id: Option<ProgramId>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TournamentBracket {
    pub schema_version: u16,
    pub id: BracketId,
    pub kind: BracketKind,
    pub field_size: u16,
    pub status: BracketStatus,
    pub neutral_site: bool,
    pub entrants: Vec<BracketEntrant>,
    pub games: Vec<BracketGame>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SeasonSnapshot {
    pub schema_version: u16,
    pub generator_version: String,
    pub rng_version: String,
    pub generator_seed: String,
    pub revision: u64,
    pub season_id: SeasonId,
    pub season_year: u16,
    pub current_day: u16,
    pub conference_formats: Vec<ConferenceFormat>,
    pub schedule: ScheduleSnapshot,
    pub standings: StandingsSnapshot,
    pub rankings: RankingsSnapshot,
    pub conference_brackets: Vec<TournamentBracket>,
    pub national_bracket: TournamentBracket,
}

impl SeasonSnapshot {
    #[must_use]
    pub fn canonicalize(mut self) -> Self {
        for format in &mut self.conference_formats {
            format.member_ids.sort();
            format.home_and_home_opponents.sort();
            format.protected_rivalries.sort();
        }
        self.conference_formats
            .sort_by(|left, right| left.conference_id.cmp(&right.conference_id));
        self.schedule
            .games
            .sort_by(|left, right| left.id.cmp(&right.id));
        self.standings
            .entries
            .sort_by(|left, right| left.program_id.cmp(&right.program_id));
        for entries in self.rankings.polls.values_mut() {
            entries.sort_by_key(|entry| entry.rank);
        }
        for bracket in &mut self.conference_brackets {
            bracket.entrants.sort_by_key(|entrant| entrant.seed);
            bracket.games.sort_by_key(|game| (game.round, game.slot));
        }
        self.conference_brackets
            .sort_by(|left, right| left.id.cmp(&right.id));
        self.national_bracket
            .entrants
            .sort_by_key(|entrant| entrant.seed);
        self.national_bracket
            .games
            .sort_by_key(|game| (game.round, game.slot));
        self
    }

    pub fn validate(
        &self,
        universe: &UniverseSnapshot,
        ruleset: &RulesetSnapshot,
    ) -> Result<(), SeasonModelError> {
        if self.schema_version != SEASON_SCHEMA_VERSION
            || self.generator_version != SEASON_GENERATOR_VERSION
            || self.rng_version != RNG_VERSION
            || parse_canonical_seed(&self.generator_seed).is_err()
            || self.generator_seed != universe.generator_seed
            || self.season_id != self.schedule.season_id
            || self.current_day >= ruleset.scheduling.season_length_days
        {
            return Err(SeasonModelError::InvalidSeason(
                "season envelope is inconsistent".to_owned(),
            ));
        }
        universe
            .validate()
            .map_err(|error| SeasonModelError::InvalidSeason(error.to_string()))?;
        ruleset
            .validate()
            .map_err(|error| SeasonModelError::InvalidSeason(error.to_string()))?;
        if self.conference_formats.len() != universe.conferences.len()
            || self.conference_brackets.len() != universe.conferences.len()
            || !strictly_sorted_by(&self.conference_formats, |format| &format.conference_id)
            || !strictly_sorted_by(&self.schedule.games, |game| &game.id)
            || !strictly_sorted_by(&self.standings.entries, |entry| &entry.program_id)
            || !strictly_sorted_by(&self.conference_brackets, |bracket| &bracket.id)
        {
            return Err(SeasonModelError::InvalidSeason(
                "season collections must be complete and canonical".to_owned(),
            ));
        }

        let mut programs = HashMap::with_capacity(universe.programs.len());
        for program in &universe.programs {
            programs.insert(&program.id, program);
        }
        let conferences = universe
            .conferences
            .iter()
            .map(|conference| &conference.id)
            .collect::<HashSet<_>>();
        let arenas = universe
            .arenas
            .iter()
            .map(|arena| &arena.id)
            .collect::<HashSet<_>>();

        validate_conference_formats(&self.conference_formats, &programs, &conferences, ruleset)?;
        validate_schedule(
            &self.schedule,
            &programs,
            &arenas,
            ruleset,
            &self.conference_formats,
        )?;
        if ruleset.id.as_str() == "rul_20262027" && self.national_bracket.field_size != 76 {
            return Err(SeasonModelError::InvalidBracket(
                self.national_bracket.id.clone(),
            ));
        }
        validate_standings(&self.standings, &programs, &self.schedule)?;
        validate_rankings(&self.rankings, &programs, self.current_day)?;
        validate_brackets(
            &self.conference_brackets,
            &self.national_bracket,
            &self.conference_formats,
            &programs,
        )?;
        Ok(())
    }
}

fn validate_conference_formats(
    formats: &[ConferenceFormat],
    programs: &HashMap<&ProgramId, &crate::ProgramIdentity>,
    conferences: &HashSet<&ConferenceId>,
    ruleset: &RulesetSnapshot,
) -> Result<(), SeasonModelError> {
    let mut assigned_members = HashSet::with_capacity(programs.len());
    for format in formats {
        let invalid_format = if ruleset.id.as_str() == "rul_20262027" {
            !matches!(format.conference_games_per_team, 14 | 16 | 18 | 20 | 22)
                || format.tournament
                    != crate::division_one_tournament(
                        &format.conference_id,
                        format.member_ids.len() as u16,
                    )
        } else {
            format.conference_games_per_team != ruleset.scheduling.conference_games
                || format.tournament.field_size.next_power_of_two()
                    != format.tournament.field_size + format.tournament.bye_count
        };
        if invalid_format
            || format.schema_version != CONFERENCE_FORMAT_SCHEMA_VERSION
            || !conferences.contains(&format.conference_id)
            || !strictly_sorted(&format.member_ids)
            || !strictly_sorted(&format.home_and_home_opponents)
            || (!format.protected_rivalries.is_empty()
                && !strictly_sorted(&format.protected_rivalries))
            || usize::from(format.tournament.field_size) > format.member_ids.len()
            || !format.tournament.single_elimination
            || format.tournament.double_bye_count > format.tournament.bye_count
            || format
                .protected_rivalries
                .iter()
                .any(|pair| !format.home_and_home_opponents.contains(pair))
        {
            return Err(SeasonModelError::InvalidConferenceFormat(
                format.conference_id.clone(),
            ));
        }
        for member_id in &format.member_ids {
            let Some(program) = programs.get(member_id) else {
                return Err(SeasonModelError::InvalidConferenceFormat(
                    format.conference_id.clone(),
                ));
            };
            if program.conference_id != format.conference_id || !assigned_members.insert(member_id)
            {
                return Err(SeasonModelError::InvalidConferenceFormat(
                    format.conference_id.clone(),
                ));
            }
        }
        for pair in format
            .home_and_home_opponents
            .iter()
            .chain(&format.protected_rivalries)
        {
            if pair[0] >= pair[1]
                || pair
                    .iter()
                    .any(|program_id| !format.member_ids.contains(program_id))
            {
                return Err(SeasonModelError::InvalidConferenceFormat(
                    format.conference_id.clone(),
                ));
            }
        }
    }
    if assigned_members.len() != programs.len() {
        return Err(SeasonModelError::InvalidSeason(
            "every program requires one conference format membership".to_owned(),
        ));
    }
    Ok(())
}

fn validate_schedule(
    schedule: &ScheduleSnapshot,
    programs: &HashMap<&ProgramId, &crate::ProgramIdentity>,
    arenas: &HashSet<&ArenaId>,
    ruleset: &RulesetSnapshot,
    formats: &[ConferenceFormat],
) -> Result<(), SeasonModelError> {
    let division_one = ruleset.id.as_str() == "rul_20262027";
    if schedule.schema_version != SCHEDULE_SCHEMA_VERSION {
        return Err(SeasonModelError::UnsupportedSchema {
            model: "schedule",
            found: schedule.schema_version,
        });
    }
    let mut per_program =
        HashMap::<&ProgramId, (u16, u16, u16, u16)>::with_capacity(programs.len());
    let mut day_programs = HashSet::with_capacity(schedule.games.len() * 2);
    let mut day_arenas = HashSet::with_capacity(schedule.games.len());
    for game in &schedule.games {
        if game.season_id != schedule.season_id
            || game.day >= ruleset.scheduling.season_length_days
            || game.home_program_id == game.away_program_id
            || !programs.contains_key(&game.home_program_id)
            || !programs.contains_key(&game.away_program_id)
            || !arenas.contains(&game.arena_id)
            || (game.status == GameStatus::Scheduled && game.result.is_some())
            || (game.status == GameStatus::Final && game.result.is_none())
        {
            return Err(SeasonModelError::InvalidGame(game.id.clone()));
        }
        let home = programs
            .get(&game.home_program_id)
            .expect("program existence checked");
        let away = programs
            .get(&game.away_program_id)
            .expect("program existence checked");
        if game.venue_type == VenueType::Home && game.arena_id != home.arena_id {
            return Err(SeasonModelError::InvalidGame(game.id.clone()));
        }
        // D-I league games can start in December, and nonleague events
        // can involve members of the same league. The competition designation,
        // not the current calendar phase, determines the standings impact.
        let phase = ruleset.phase_for_day(game.day);
        let valid_game = match &game.conference_id {
            Some(id) => {
                home.conference_id == *id
                    && away.conference_id == *id
                    && (phase == Ok(SeasonPhase::Conference)
                        || (division_one && phase == Ok(SeasonPhase::NonConference)))
            }
            None if division_one => matches!(
                phase,
                Ok(SeasonPhase::NonConference | SeasonPhase::Conference)
            ),
            None => {
                home.conference_id != away.conference_id && phase == Ok(SeasonPhase::NonConference)
            }
        };
        if !valid_game {
            return Err(SeasonModelError::InvalidGame(game.id.clone()));
        }
        if !day_programs.insert((game.day, &game.home_program_id))
            || !day_programs.insert((game.day, &game.away_program_id))
            || !day_arenas.insert((game.day, &game.arena_id))
        {
            return Err(SeasonModelError::ScheduleConflict(game.day));
        }
        let conference_game = u16::from(game.is_conference_game());
        {
            let home_counts = per_program.entry(&game.home_program_id).or_default();
            home_counts.0 += 1;
            home_counts.1 += conference_game;
            if !game.is_conference_game() {
                home_counts.3 += 1;
            }
        }
        {
            let away_counts = per_program.entry(&game.away_program_id).or_default();
            away_counts.0 += 1;
            away_counts.2 += conference_game;
        }
    }
    for &program_id in programs.keys() {
        let (games, conference_home, conference_away, nonconference_home) =
            per_program.get(program_id).copied().unwrap_or_default();
        if division_one {
            let league = &programs[program_id].conference_id;
            let games_per_team = formats
                .iter()
                .find(|format| &format.conference_id == league)
                .expect("conference membership validated")
                .conference_games_per_team;
            // D-I-only totals vary with non-D-I opponents and qualification
            // for later invitational rounds. League counts remain exact.
            if !(24..=33).contains(&games)
                || conference_home + conference_away != u16::from(games_per_team)
                || conference_home.abs_diff(conference_away) > 2
            {
                return Err(SeasonModelError::InvalidProgramSchedule(program_id.clone()));
            }
            continue;
        }
        if games != u16::from(ruleset.scheduling.regular_season_games)
            || conference_home + conference_away != u16::from(ruleset.scheduling.conference_games)
            || conference_home.abs_diff(conference_away) > 1
        {
            return Err(SeasonModelError::InvalidProgramSchedule(program_id.clone()));
        }
        let nonconference_games = games - conference_home - conference_away;
        if nonconference_home.abs_diff(nonconference_games - nonconference_home) > 1 {
            return Err(SeasonModelError::InvalidProgramSchedule(program_id.clone()));
        }
    }
    Ok(())
}

fn validate_standings(
    standings: &StandingsSnapshot,
    programs: &HashMap<&ProgramId, &crate::ProgramIdentity>,
    schedule: &ScheduleSnapshot,
) -> Result<(), SeasonModelError> {
    if standings.schema_version != STANDINGS_SCHEMA_VERSION
        || standings.entries.len() != programs.len()
    {
        return Err(SeasonModelError::InvalidStandings);
    }
    let mut expected = HashMap::with_capacity(programs.len());
    for &program_id in programs.keys() {
        expected.insert(program_id, StandingEntry::empty(program_id.clone()));
    }
    for game in schedule
        .games
        .iter()
        .filter(|game| game.status == GameStatus::Final)
    {
        let result = game.result.as_ref().expect("final result checked");
        apply_result(&mut expected, game, result)?;
    }
    if standings
        .entries
        .iter()
        .any(|entry| expected.get(&entry.program_id) != Some(entry))
    {
        return Err(SeasonModelError::InvalidStandings);
    }
    Ok(())
}

fn validate_rankings(
    rankings: &RankingsSnapshot,
    programs: &HashMap<&ProgramId, &crate::ProgramIdentity>,
    current_day: u16,
) -> Result<(), SeasonModelError> {
    if rankings.schema_version != RANKINGS_SCHEMA_VERSION
        || rankings.as_of_day != current_day
        || rankings.polls.keys().copied().collect::<BTreeSet<_>>()
            != PollKind::ALL.into_iter().collect()
    {
        return Err(SeasonModelError::InvalidRankings);
    }
    for entries in rankings.polls.values() {
        if entries.len() != 25
            || entries.iter().enumerate().any(|(index, entry)| {
                entry.rank != index as u16 + 1 || !programs.contains_key(&entry.program_id)
            })
            || entries
                .iter()
                .map(|entry| &entry.program_id)
                .collect::<HashSet<_>>()
                .len()
                != entries.len()
        {
            return Err(SeasonModelError::InvalidRankings);
        }
    }
    Ok(())
}

fn validate_brackets(
    conference_brackets: &[TournamentBracket],
    national_bracket: &TournamentBracket,
    formats: &[ConferenceFormat],
    programs: &HashMap<&ProgramId, &crate::ProgramIdentity>,
) -> Result<(), SeasonModelError> {
    let mut format_map = HashMap::with_capacity(formats.len());
    for format in formats {
        format_map.insert(&format.conference_id, format);
    }
    for bracket in conference_brackets {
        let BracketKind::Conference { conference_id } = &bracket.kind else {
            return Err(SeasonModelError::InvalidBracket(bracket.id.clone()));
        };
        let Some(format) = format_map.get(conference_id) else {
            return Err(SeasonModelError::InvalidBracket(bracket.id.clone()));
        };
        if bracket.schema_version != BRACKET_SCHEMA_VERSION
            || bracket.field_size != format.tournament.field_size
            || bracket.neutral_site != format.tournament.neutral_site
        {
            return Err(SeasonModelError::InvalidBracket(bracket.id.clone()));
        }
        validate_bracket_entries(bracket, programs, Some(&format.member_ids))?;
    }
    if national_bracket.schema_version != BRACKET_SCHEMA_VERSION
        || national_bracket.kind != BracketKind::National
        || !national_bracket.neutral_site
    {
        return Err(SeasonModelError::InvalidBracket(
            national_bracket.id.clone(),
        ));
    }
    validate_bracket_entries(national_bracket, programs, None)
}

fn validate_bracket_entries(
    bracket: &TournamentBracket,
    programs: &HashMap<&ProgramId, &crate::ProgramIdentity>,
    eligible_members: Option<&[ProgramId]>,
) -> Result<(), SeasonModelError> {
    if bracket.status == BracketStatus::Pending {
        if !bracket.entrants.is_empty() || !bracket.games.is_empty() {
            return Err(SeasonModelError::InvalidBracket(bracket.id.clone()));
        }
        return Ok(());
    }
    if bracket.entrants.len() != usize::from(bracket.field_size)
        || bracket.entrants.iter().enumerate().any(|(index, entrant)| {
            entrant.seed != index as u16 + 1
                || !programs.contains_key(&entrant.program_id)
                || eligible_members.is_some_and(|members| !members.contains(&entrant.program_id))
        })
        || bracket
            .entrants
            .iter()
            .map(|entrant| &entrant.program_id)
            .collect::<BTreeSet<_>>()
            .len()
            != bracket.entrants.len()
    {
        return Err(SeasonModelError::InvalidBracket(bracket.id.clone()));
    }
    let entrant_ids = bracket
        .entrants
        .iter()
        .map(|entrant| &entrant.program_id)
        .collect::<BTreeSet<_>>();
    let mut game_slots = BTreeSet::new();
    for game in &bracket.games {
        if game.round == 0
            || !game_slots.insert((game.round, game.slot))
            || game.program_ids[0].is_some() && game.program_ids[0] == game.program_ids[1]
            || game
                .program_ids
                .iter()
                .flatten()
                .any(|program_id| !entrant_ids.contains(program_id))
            || game.winner_id.as_ref().is_some_and(|winner| {
                !game
                    .program_ids
                    .iter()
                    .any(|program| program.as_ref() == Some(winner))
            })
            || (bracket.status == BracketStatus::Seeded && game.winner_id.is_some())
        {
            return Err(SeasonModelError::InvalidBracket(bracket.id.clone()));
        }
    }
    Ok(())
}

fn apply_result(
    standings: &mut HashMap<&ProgramId, StandingEntry>,
    game: &ScheduledGame,
    result: &GameResult,
) -> Result<(), SeasonModelError> {
    if result.home_score == result.away_score {
        return Err(SeasonModelError::InvalidGame(game.id.clone()));
    }
    let conference = game.is_conference_game();
    {
        let home = standings
            .get_mut(&game.home_program_id)
            .ok_or_else(|| SeasonModelError::InvalidGame(game.id.clone()))?;
        home.points_for += u32::from(result.home_score);
        home.points_against += u32::from(result.away_score);
        if result.home_score > result.away_score {
            home.wins += 1;
            home.conference_wins += u16::from(conference);
        } else {
            home.losses += 1;
            home.conference_losses += u16::from(conference);
        }
    }
    {
        let away = standings
            .get_mut(&game.away_program_id)
            .ok_or_else(|| SeasonModelError::InvalidGame(game.id.clone()))?;
        away.points_for += u32::from(result.away_score);
        away.points_against += u32::from(result.home_score);
        if result.away_score > result.home_score {
            away.wins += 1;
            away.conference_wins += u16::from(conference);
        } else {
            away.losses += 1;
            away.conference_losses += u16::from(conference);
        }
    }
    Ok(())
}

impl StandingEntry {
    #[must_use]
    pub fn empty(program_id: ProgramId) -> Self {
        Self {
            program_id,
            wins: 0,
            losses: 0,
            conference_wins: 0,
            conference_losses: 0,
            points_for: 0,
            points_against: 0,
        }
    }
}

impl PollKind {
    pub const ALL: [Self; 4] = [
        Self::Media,
        Self::Coaches,
        Self::Analytics,
        Self::TournamentResume,
    ];
}

fn strictly_sorted<T: Ord>(items: &[T]) -> bool {
    items.windows(2).all(|window| window[0] < window[1])
}

fn strictly_sorted_by<T, K: Ord>(items: &[T], key: impl for<'a> Fn(&'a T) -> &'a K) -> bool {
    items
        .windows(2)
        .all(|window| key(&window[0]) < key(&window[1]))
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum SeasonModelError {
    #[error("unsupported {model} schema version {found}")]
    UnsupportedSchema { model: &'static str, found: u16 },
    #[error("season is invalid: {0}")]
    InvalidSeason(String),
    #[error("conference format is invalid for {0}")]
    InvalidConferenceFormat(ConferenceId),
    #[error("scheduled game is invalid: {0}")]
    InvalidGame(GameId),
    #[error("program schedule is invalid: {0}")]
    InvalidProgramSchedule(ProgramId),
    #[error("schedule conflict on day {0}")]
    ScheduleConflict(u16),
    #[error("standings do not reconcile with final results")]
    InvalidStandings,
    #[error("rankings are incomplete or inconsistent")]
    InvalidRankings,
    #[error("bracket is invalid: {0}")]
    InvalidBracket(BracketId),
    #[error(transparent)]
    StableId(#[from] StableIdError),
}
