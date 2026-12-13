use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};
use sim_models::{
    ArenaId, ConferenceId, GameId, GameStatus, ProgramId, ScheduledGame, SeasonId, SeasonSnapshot,
    VenueType,
};
use sim_orchestrator::{PostseasonBoundaryInput, build_postseason_boundary_input};
use sim_postseason::{
    ArchivedGameResult, ConferenceAutoBid, ConferenceTournamentBracket, ConferenceTournamentFormat,
    ConferenceTournamentInput, ConferenceTournamentSeed, ExplanationFactor, FactKind,
    HistoricalEntity, HistoryStore, POSTSEASON_SCHEMA_VERSION, PostseasonBracket,
    ProgramSeasonAggregate, Score as PostseasonScore, SeasonArchiveInput, SelectionInput,
    SelectionSnapshot, StoredFact, TournamentGameResult, TournamentKind, TournamentStatus,
    apply_conference_tournament_results, apply_tournament_results, archive_season,
    build_conference_tournament, build_national_bracket, build_secondary_bracket,
    ready_conference_games, ready_games, resolved_conference_participants, resolved_participants,
    run_selection, verify_bracket_digest, verify_conference_bracket_digest, verify_history_digest,
    verify_selection_digest,
};
use sim_world::{
    AuthoritativeSaveSnapshot, PostseasonPendingGameRecord, PostseasonProgressRecord,
    authoritative_world_digest, conference_standings, season_snapshot_digest,
};

use crate::{
    live_game::build_authoritative_game_input,
    season_awards::{SeasonAwardContext, build_season_awards},
    season_records::build_season_records,
};

pub(crate) const POSTSEASON_RESUME_SCHEMA_VERSION: u16 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "phase")]
pub(crate) enum PostseasonPhase {
    Conference { next_index: usize },
    National,
    Secondary,
    Finalize,
    OffseasonReview,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum PendingTournamentKind {
    Conference,
    National,
    Secondary,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct PendingPostseasonResult {
    pub home_score: u16,
    pub away_score: u16,
    pub detailed_result_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct PendingPostseasonGame {
    pub tournament_kind: PendingTournamentKind,
    pub conference_id: Option<ConferenceId>,
    pub bracket_game_id: String,
    pub source_game_id: GameId,
    pub fact_id: String,
    pub participants: [ProgramId; 2],
    pub arena_id: ArenaId,
    pub day: u16,
    pub result: Option<PendingPostseasonResult>,
}

fn tournament_venue(conference: Option<&ConferenceId>) -> VenueType {
    if conference.is_some_and(|id| !sim_models::division_one_tournament(id, 0).neutral_site) {
        VenueType::Home
    } else {
        VenueType::Neutral
    }
}

impl PendingPostseasonGame {
    pub(crate) fn scheduled_game(&self, season_id: &SeasonId) -> ScheduledGame {
        ScheduledGame {
            id: self.source_game_id.clone(),
            season_id: season_id.clone(),
            day: self.day,
            home_program_id: self.participants[0].clone(),
            away_program_id: self.participants[1].clone(),
            arena_id: self.arena_id.clone(),
            venue_type: tournament_venue(self.conference_id.as_ref()),
            conference_id: self.conference_id.clone(),
            status: GameStatus::Scheduled,
            result: None,
        }
    }
}

// The history table owns the archive. Repeating it in every journal replay
// would exceed the bounded replay envelope as soon as a second season starts.
// Accept the original inline representation for checkpoints already on disk.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
enum HistoryWitness {
    Digest(String),
    Inline(Box<HistoryStore>),
}

impl HistoryWitness {
    fn new(history: &HistoryStore) -> Self {
        if history.archives.is_empty() {
            Self::Inline(Box::new(history.clone()))
        } else {
            Self::Digest(history.authoritative_digest.clone())
        }
    }

    fn valid(&self) -> bool {
        match self {
            Self::Digest(digest) => valid_digest(digest),
            Self::Inline(history) => {
                **history == HistoryStore::default() || verify_history_digest(history)
            }
        }
    }

    fn matches(&self, history: &HistoryStore) -> bool {
        match self {
            Self::Digest(digest) => {
                digest == &history.authoritative_digest && verify_history_digest(history)
            }
            Self::Inline(inline) => **inline == *history,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct PostseasonProgress {
    pub schema_version: u16,
    pub season_id: SeasonId,
    pub season_year: u16,
    pub controlled_program_id: ProgramId,
    pub source_world_digest: String,
    pub source_season_digest: String,
    pub phase: PostseasonPhase,
    pub conference_brackets: Vec<ConferenceTournamentBracket>,
    pub automatic_bids: Vec<ConferenceAutoBid>,
    pub selection_input: SelectionInput,
    pub selection: Option<SelectionSnapshot>,
    pub national_bracket: Option<PostseasonBracket>,
    pub secondary_bracket: Option<PostseasonBracket>,
    pub game_counter: u16,
    pub regular_game_count: usize,
    pub ready_game_ids: Vec<String>,
    pub games: Vec<ArchivedGameResult>,
    pub facts: Vec<StoredFact>,
    previous_history: HistoryWitness,
    pub pending_game: Option<PendingPostseasonGame>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct CompletedPostseason {
    pub history: HistoryStore,
    pub archive_digest: String,
    pub national_champion_id: ProgramId,
    pub secondary_champion_id: ProgramId,
    pub postseason_games_simulated: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum PostseasonAdvance {
    Pending(PostseasonProgress),
    OffseasonReview(PostseasonProgress),
    Complete(CompletedPostseason),
}

#[derive(Debug)]
pub(crate) enum PostseasonProgressError {
    Validation,
    Native,
    Serialization(serde_json::Error),
    Persistence(sim_world::PersistenceError),
}

impl From<serde_json::Error> for PostseasonProgressError {
    fn from(error: serde_json::Error) -> Self {
        Self::Serialization(error)
    }
}

impl From<sim_world::PersistenceError> for PostseasonProgressError {
    fn from(error: sim_world::PersistenceError) -> Self {
        Self::Persistence(error)
    }
}

// Tournament games are persisted separately from the regular season. Project
// the controlled schedule from the bracket, including the small window between
// a saved final and the next calendar advance consuming that result.
pub(crate) fn controlled_postseason_games(
    progress: &PostseasonProgress,
    save: &AuthoritativeSaveSnapshot,
) -> Result<Vec<ScheduledGame>, PostseasonProgressError> {
    let mut games: Vec<_> = progress
        .controlled_finals(save)?
        .into_iter()
        .map(|(_, game)| game)
        .collect();
    if let Some(pending) = &progress.pending_game {
        let mut game = pending.scheduled_game(&progress.season_id);
        if let Some(result) = &pending.result {
            game.status = GameStatus::Final;
            game.result = Some(sim_models::GameResult {
                home_score: result.home_score,
                away_score: result.away_score,
            });
        }
        games.push(game);
    }
    Ok(games)
}

pub(crate) fn archived_tournament_final(
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
    archive: &sim_postseason::SeasonArchive,
    result: &ArchivedGameResult,
) -> Result<ScheduledGame, PostseasonProgressError> {
    let played = |game: &&sim_postseason::BracketGame| {
        game.result
            .as_ref()
            .is_some_and(|r| r.source_game_id == result.game_id)
    };
    let division_one = save.world.ruleset.id.as_str() == sim_world::DIVISION_ONE_RULESET;
    let (conference_id, day) =
        if let Some(game) = archive.national_bracket.games.iter().find(played) {
            (
                None,
                sim_postseason::national_game_day(&archive.national_bracket, game),
            )
        } else if let Some(game) = archive.secondary_bracket.games.iter().find(played) {
            (None, secondary_day(game.round))
        } else {
            let id = save
                .world
                .universe
                .programs
                .iter()
                .find(|p| p.id == result.home_program_id)
                .ok_or(PostseasonProgressError::Validation)?
                .conference_id
                .clone();
            let day = if division_one {
                // Conference draws are not stored in SeasonArchive. reserve_game
                // numbers these games first, in conference and round order.
                let index = result
                    .game_id
                    .as_str()
                    .strip_prefix(&format!("gam_{:04}", season.season_year))
                    .and_then(|n| n.parse::<usize>().ok())
                    .and_then(|n| n.checked_sub(1))
                    .ok_or(PostseasonProgressError::Validation)?;
                let draws = conference_draws(season)?;
                let game = draws
                    .iter()
                    .flat_map(|draw| {
                        draw.games
                            .iter()
                            .map(move |game| (&draw.conference_id, game))
                    })
                    .nth(index)
                    .filter(|(conference, _)| **conference == id)
                    .ok_or(PostseasonProgressError::Validation)?
                    .1;
                sim_postseason::conference_game_day(&id, game)
            } else {
                tournament_day(true)
            };
            (Some(id), day)
        };
    let arena_id = save
        .world
        .universe
        .programs
        .iter()
        .find(|p| p.id == result.home_program_id)
        .ok_or(PostseasonProgressError::Validation)?
        .arena_id
        .clone();
    Ok(ScheduledGame {
        id: result.game_id.clone(),
        season_id: save.world.calendar.season_id.clone(),
        day: if division_one {
            day
        } else {
            tournament_day(conference_id.is_some())
        },
        home_program_id: result.home_program_id.clone(),
        away_program_id: result.away_program_id.clone(),
        arena_id,
        venue_type: tournament_venue(conference_id.as_ref()),
        conference_id,
        status: GameStatus::Final,
        result: Some(sim_models::GameResult {
            home_score: result.home_score,
            away_score: result.away_score,
        }),
    })
}

fn tournament_day(conference: bool) -> u16 {
    if conference { 300 } else { 315 }
}

pub(crate) fn initialize_postseason_progress(
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
    previous_history: &HistoryStore,
    controlled_program_id: &ProgramId,
) -> Result<PostseasonProgress, PostseasonProgressError> {
    if (!previous_history.archives.is_empty() && !verify_history_digest(previous_history))
        || season
            .schedule
            .games
            .iter()
            .any(|game| game.status != GameStatus::Final)
        || !save
            .world
            .universe
            .programs
            .iter()
            .any(|program| &program.id == controlled_program_id)
    {
        return Err(PostseasonProgressError::Validation);
    }
    let boundary = build_postseason_boundary_input(&save.world, season)
        .map_err(|_| PostseasonProgressError::Validation)?;
    build_initial_progress(
        save,
        season,
        previous_history,
        controlled_program_id,
        boundary,
    )
}

fn conference_draws(
    season: &SeasonSnapshot,
) -> Result<Vec<ConferenceTournamentBracket>, PostseasonProgressError> {
    let mut conference_brackets = Vec::with_capacity(season.conference_formats.len());
    for format in &season.conference_formats {
        let standings = conference_standings(season, &format.conference_id);
        let input = ConferenceTournamentInput {
            schema_version: POSTSEASON_SCHEMA_VERSION,
            season_id: season.season_id.clone(),
            conference_id: format.conference_id.clone(),
            format: ConferenceTournamentFormat {
                participant_limit: u8::try_from(format.tournament.field_size)
                    .map_err(|_| PostseasonProgressError::Validation)?,
                neutral_site: format.tournament.neutral_site,
                automatic_bid: format.tournament.automatic_bid,
            },
            seeds: standings
                .iter()
                .filter(|standing| {
                    sim_models::conference_eligible(
                        &format.conference_id,
                        &standing.program_id,
                        season.season_year,
                    )
                })
                .take(usize::from(format.tournament.field_size))
                .enumerate()
                .map(|(index, standing)| {
                    let rank =
                        u8::try_from(index + 1).map_err(|_| PostseasonProgressError::Validation)?;
                    let tiebreak = 1_000_u16.saturating_sub(
                        u16::try_from(index)
                            .map_err(|_| PostseasonProgressError::Validation)?
                            .saturating_mul(25),
                    );
                    Ok(ConferenceTournamentSeed {
                        program_id: standing.program_id.clone(),
                        regular_season_rank: rank,
                        conference_wins: standing.conference_wins,
                        conference_losses: standing.conference_losses,
                        tiebreak_score: postseason_score(tiebreak)?,
                        tiebreak_explanations: vec![ExplanationFactor {
                            code: "standings-tiebreak".to_owned(),
                            impact: 0,
                            summary:
                                "Conference record and configured tiebreakers determine this seed."
                                    .to_owned(),
                        }],
                    })
                })
                .collect::<Result<Vec<_>, PostseasonProgressError>>()?,
        };
        conference_brackets.push(
            build_conference_tournament(&input).map_err(|_| PostseasonProgressError::Validation)?,
        );
    }
    Ok(conference_brackets)
}

fn build_initial_progress(
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
    previous_history: &HistoryStore,
    controlled_program_id: &ProgramId,
    boundary: PostseasonBoundaryInput,
) -> Result<PostseasonProgress, PostseasonProgressError> {
    let conference_brackets = conference_draws(season)?;
    let facts = boundary
        .facts
        .into_iter()
        .filter(|fact| fact.kind == FactKind::GameResult)
        .collect::<Vec<_>>();
    let progress = PostseasonProgress {
        schema_version: POSTSEASON_RESUME_SCHEMA_VERSION,
        season_id: season.season_id.clone(),
        season_year: season.season_year,
        controlled_program_id: controlled_program_id.clone(),
        source_world_digest: boundary.source_world_digest,
        source_season_digest: boundary.source_season_digest,
        phase: PostseasonPhase::Conference { next_index: 0 },
        conference_brackets,
        automatic_bids: Vec::new(),
        selection_input: boundary.selection,
        selection: None,
        national_bracket: None,
        secondary_bracket: None,
        game_counter: 0,
        regular_game_count: boundary.game_results.len(),
        ready_game_ids: Vec::new(),
        games: boundary.game_results,
        facts,
        previous_history: HistoryWitness::new(previous_history),
        pending_game: None,
    };
    validate_progress(&progress, save, season)?;
    Ok(progress)
}

pub(crate) fn advance_postseason_progress(
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
    mut progress: PostseasonProgress,
    previous_history: &HistoryStore,
    commit_offseason_review: bool,
) -> Result<PostseasonAdvance, PostseasonProgressError> {
    validate_progress(&progress, save, season)?;
    if !progress.previous_history.matches(previous_history) {
        return Err(PostseasonProgressError::Validation);
    }
    loop {
        if progress
            .pending_game
            .as_ref()
            .is_some_and(|pending| pending.result.is_none())
        {
            return Ok(PostseasonAdvance::Pending(progress));
        }
        if progress.pending_game.is_some() {
            consume_pending_result(&mut progress)?;
            continue;
        }
        match progress.phase {
            PostseasonPhase::Conference { next_index } => {
                if next_index >= progress.conference_brackets.len() {
                    begin_national_phase(&mut progress, season)?;
                    continue;
                }
                if progress.conference_brackets[next_index].status == TournamentStatus::Complete {
                    finish_conference(&mut progress, next_index)?;
                    continue;
                }
                if progress.ready_game_ids.is_empty() {
                    progress.ready_game_ids =
                        ready_conference_games(&progress.conference_brackets[next_index])
                            .map_err(|_| PostseasonProgressError::Validation)?
                            .iter()
                            .map(|game| game.game_id.clone())
                            .collect();
                }
                let game_id = progress
                    .ready_game_ids
                    .first()
                    .cloned()
                    .ok_or(PostseasonProgressError::Validation)?;
                progress.ready_game_ids.remove(0);
                let participants = resolved_conference_participants(
                    &progress.conference_brackets[next_index],
                    &game_id,
                )
                .map_err(|_| PostseasonProgressError::Validation)?
                .ok_or(PostseasonProgressError::Validation)?;
                let conference_id = progress.conference_brackets[next_index]
                    .conference_id
                    .clone();
                reserve_game(
                    save,
                    &mut progress,
                    PendingTournamentKind::Conference,
                    Some(conference_id),
                    game_id,
                    participants,
                )?;
            }
            PostseasonPhase::National => {
                let bracket = progress
                    .national_bracket
                    .as_ref()
                    .ok_or(PostseasonProgressError::Validation)?;
                if bracket.status == TournamentStatus::Complete {
                    if !progress.ready_game_ids.is_empty() {
                        return Err(PostseasonProgressError::Validation);
                    }
                    progress.phase = PostseasonPhase::Secondary;
                    continue;
                }
                if progress.ready_game_ids.is_empty() {
                    let mut ready =
                        ready_games(bracket).map_err(|_| PostseasonProgressError::Validation)?;
                    if bracket.entrants.len() == 76 {
                        ready.sort_by_key(|game| sim_postseason::national_game_day(bracket, game));
                    }
                    progress.ready_game_ids = ready.into_iter().map(|game| game.game_id).collect();
                }
                let game_id = progress
                    .ready_game_ids
                    .first()
                    .cloned()
                    .ok_or(PostseasonProgressError::Validation)?;
                progress.ready_game_ids.remove(0);
                let participants = resolved_participants(bracket, &game_id)
                    .map_err(|_| PostseasonProgressError::Validation)?
                    .ok_or(PostseasonProgressError::Validation)?;
                reserve_game(
                    save,
                    &mut progress,
                    PendingTournamentKind::National,
                    None,
                    game_id,
                    participants,
                )?;
            }
            PostseasonPhase::Secondary => {
                let bracket = progress
                    .secondary_bracket
                    .as_ref()
                    .ok_or(PostseasonProgressError::Validation)?;
                if bracket.status == TournamentStatus::Complete {
                    if !progress.ready_game_ids.is_empty() {
                        return Err(PostseasonProgressError::Validation);
                    }
                    progress.phase = PostseasonPhase::Finalize;
                    continue;
                }
                if progress.ready_game_ids.is_empty() {
                    progress.ready_game_ids = ready_games(bracket)
                        .map_err(|_| PostseasonProgressError::Validation)?
                        .iter()
                        .map(|game| game.game_id.clone())
                        .collect();
                }
                let game_id = progress
                    .ready_game_ids
                    .first()
                    .cloned()
                    .ok_or(PostseasonProgressError::Validation)?;
                progress.ready_game_ids.remove(0);
                let participants = resolved_participants(bracket, &game_id)
                    .map_err(|_| PostseasonProgressError::Validation)?
                    .ok_or(PostseasonProgressError::Validation)?;
                reserve_game(
                    save,
                    &mut progress,
                    PendingTournamentKind::Secondary,
                    None,
                    game_id,
                    participants,
                )?;
            }
            PostseasonPhase::Finalize => {
                if !progress.ready_game_ids.is_empty() {
                    return Err(PostseasonProgressError::Validation);
                }
                progress.phase = PostseasonPhase::OffseasonReview;
                return Ok(PostseasonAdvance::OffseasonReview(progress));
            }
            PostseasonPhase::OffseasonReview => {
                if !progress.ready_game_ids.is_empty() || progress.pending_game.is_some() {
                    return Err(PostseasonProgressError::Validation);
                }
                if !commit_offseason_review {
                    return Ok(PostseasonAdvance::OffseasonReview(progress));
                }
                return finalize_postseason(save, &progress, previous_history)
                    .map(PostseasonAdvance::Complete);
            }
        }
        let controlled = progress.pending_game.as_ref().is_some_and(|pending| {
            pending
                .participants
                .contains(&progress.controlled_program_id)
        });
        if controlled {
            validate_progress(&progress, save, season)?;
            return Ok(PostseasonAdvance::Pending(progress));
        }
        simulate_pending_game(save, &mut progress)?;
    }
}

pub(crate) fn attach_controlled_result(
    progress: &mut PostseasonProgress,
    game_id: &GameId,
    home_score: u16,
    away_score: u16,
    detailed_result_digest: String,
) -> Result<(), PostseasonProgressError> {
    let pending = progress
        .pending_game
        .as_mut()
        .ok_or(PostseasonProgressError::Validation)?;
    if &pending.source_game_id != game_id
        || pending.result.is_some()
        || home_score == away_score
        || !valid_digest(&detailed_result_digest)
    {
        return Err(PostseasonProgressError::Validation);
    }
    pending.result = Some(PendingPostseasonResult {
        home_score,
        away_score,
        detailed_result_digest,
    });
    Ok(())
}

pub(crate) fn progress_to_record(
    progress: &PostseasonProgress,
    revision: u64,
) -> Result<PostseasonProgressRecord, PostseasonProgressError> {
    let pending_game = progress
        .pending_game
        .as_ref()
        .map(|pending| PostseasonPendingGameRecord {
            game_id: pending.source_game_id.to_string(),
            home_program_id: pending.participants[0].to_string(),
            away_program_id: pending.participants[1].to_string(),
            result_digest: pending
                .result
                .as_ref()
                .map(|result| result.detailed_result_digest.clone()),
        });
    Ok(PostseasonProgressRecord::new(
        revision,
        progress.season_id.to_string(),
        progress.season_year,
        progress.controlled_program_id.to_string(),
        serde_json::to_string(progress)?,
        pending_game,
    )?)
}

pub(crate) fn progress_from_record(
    record: &PostseasonProgressRecord,
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
) -> Result<PostseasonProgress, PostseasonProgressError> {
    record.verify_authoritative_digest()?;
    let progress: PostseasonProgress = serde_json::from_str(&record.payload_json)?;
    validate_progress(&progress, save, season)?;
    if record.season_id != progress.season_id.as_str()
        || record.season_year != progress.season_year
        || record.controlled_program_id != progress.controlled_program_id.as_str()
        || record.pending_game != progress_to_record(&progress, record.revision)?.pending_game
    {
        return Err(PostseasonProgressError::Validation);
    }
    Ok(progress)
}

fn validate_progress(
    progress: &PostseasonProgress,
    save: &AuthoritativeSaveSnapshot,
    season: &SeasonSnapshot,
) -> Result<(), PostseasonProgressError> {
    if progress.schema_version != POSTSEASON_RESUME_SCHEMA_VERSION
        || progress.season_id != season.season_id
        || progress.season_year != season.season_year
        || progress.source_world_digest
            != authoritative_world_digest(&save.world)
                .map_err(|_| PostseasonProgressError::Validation)?
        || progress.source_season_digest
            != season_snapshot_digest(season, &save.world)
                .map_err(|_| PostseasonProgressError::Validation)?
        || progress.regular_game_count > progress.games.len()
        || !progress.previous_history.valid()
        || progress
            .conference_brackets
            .iter()
            .any(|bracket| !verify_conference_bracket_digest(bracket))
        || progress
            .selection
            .as_ref()
            .is_some_and(|selection| !verify_selection_digest(selection))
        || progress
            .national_bracket
            .as_ref()
            .is_some_and(|bracket| !verify_bracket_digest(bracket))
        || progress
            .secondary_bracket
            .as_ref()
            .is_some_and(|bracket| !verify_bracket_digest(bracket))
    {
        return Err(PostseasonProgressError::Validation);
    }
    let reserved = progress
        .games
        .len()
        .checked_sub(progress.regular_game_count)
        .and_then(|count| count.checked_add(usize::from(progress.pending_game.is_some())))
        .ok_or(PostseasonProgressError::Validation)?;
    if reserved != usize::from(progress.game_counter) {
        return Err(PostseasonProgressError::Validation);
    }
    let mut game_ids = BTreeSet::new();
    if progress
        .games
        .iter()
        .any(|game| !game_ids.insert(&game.game_id))
    {
        return Err(PostseasonProgressError::Validation);
    }
    let mut fact_ids = BTreeSet::new();
    if progress
        .facts
        .iter()
        .any(|fact| !fact_ids.insert(fact.fact_id.as_str()))
    {
        return Err(PostseasonProgressError::Validation);
    }
    if let Some(pending) = &progress.pending_game {
        if !pending
            .participants
            .contains(&progress.controlled_program_id)
            && pending.result.is_none()
        {
            return Err(PostseasonProgressError::Validation);
        }
        if pending.participants[0] == pending.participants[1]
            || pending.result.as_ref().is_some_and(|result| {
                result.home_score == result.away_score
                    || !valid_digest(&result.detailed_result_digest)
            })
        {
            return Err(PostseasonProgressError::Validation);
        }
    }
    let mut ready_ids = BTreeSet::new();
    if progress
        .ready_game_ids
        .iter()
        .any(|game_id| !ready_ids.insert(game_id))
    {
        return Err(PostseasonProgressError::Validation);
    }
    Ok(())
}

fn secondary_day(round: sim_postseason::TournamentRound) -> u16 {
    use sim_postseason::TournamentRound::*;
    match round {
        FirstFour | RoundOf64 | RoundOf32 => 295,
        Sweet16 => 300,
        Elite8 => 303,
        FinalFour => 309,
        Championship => 311,
    }
}

impl PostseasonProgress {
    /// Resolve finals from the same bracket and score records used by the archive.
    /// The current game only enters games when Advance consumes the result.
    pub(crate) fn controlled_finals(
        &self,
        save: &AuthoritativeSaveSnapshot,
    ) -> Result<Vec<(PendingTournamentKind, ScheduledGame)>, PostseasonProgressError> {
        let mut finals = Vec::new();
        for score in self
            .games
            .iter()
            .skip(self.regular_game_count)
            .filter(|game| {
                game.home_program_id == self.controlled_program_id
                    || game.away_program_id == self.controlled_program_id
            })
        {
            let matches = |g: &&sim_postseason::BracketGame| {
                g.result
                    .as_ref()
                    .is_some_and(|r| r.source_game_id == score.game_id)
            };
            let (kind, conference_id, day) = if let Some((id, game)) =
                self.conference_brackets.iter().find_map(|b| {
                    b.games
                        .iter()
                        .find(matches)
                        .map(|game| (&b.conference_id, game))
                }) {
                (
                    PendingTournamentKind::Conference,
                    Some(id.clone()),
                    sim_postseason::conference_game_day(id, game),
                )
            } else if let Some((bracket, game)) = self
                .national_bracket
                .as_ref()
                .and_then(|b| b.games.iter().find(matches).map(|game| (b, game)))
            {
                (
                    PendingTournamentKind::National,
                    None,
                    sim_postseason::national_game_day(bracket, game),
                )
            } else if let Some(game) = self
                .secondary_bracket
                .as_ref()
                .and_then(|b| b.games.iter().find(matches))
            {
                (
                    PendingTournamentKind::Secondary,
                    None,
                    secondary_day(game.round),
                )
            } else {
                return Err(PostseasonProgressError::Validation);
            };
            let host = save
                .world
                .universe
                .programs
                .iter()
                .find(|p| p.id == score.home_program_id)
                .ok_or(PostseasonProgressError::Validation)?;
            let venue_type = tournament_venue(conference_id.as_ref());
            finals.push((
                kind,
                ScheduledGame {
                    id: score.game_id.clone(),
                    season_id: self.season_id.clone(),
                    day: if save.world.ruleset.id.as_str() == sim_world::DIVISION_ONE_RULESET {
                        day
                    } else {
                        tournament_day(conference_id.is_some())
                    },
                    home_program_id: score.home_program_id.clone(),
                    away_program_id: score.away_program_id.clone(),
                    arena_id: host.arena_id.clone(),
                    venue_type,
                    conference_id,
                    status: GameStatus::Final,
                    result: Some(sim_models::GameResult {
                        home_score: score.home_score,
                        away_score: score.away_score,
                    }),
                },
            ));
        }
        Ok(finals)
    }
}

fn reserve_game(
    save: &AuthoritativeSaveSnapshot,
    progress: &mut PostseasonProgress,
    tournament_kind: PendingTournamentKind,
    conference_id: Option<ConferenceId>,
    bracket_game_id: String,
    participants: [ProgramId; 2],
) -> Result<(), PostseasonProgressError> {
    progress.game_counter = progress
        .game_counter
        .checked_add(1)
        .ok_or(PostseasonProgressError::Validation)?;
    let source_game_id = GameId::new(format!(
        "gam_{:04}{:04}",
        progress.season_year, progress.game_counter
    ))
    .map_err(|_| PostseasonProgressError::Validation)?;
    let arena_id = save
        .world
        .universe
        .programs
        .iter()
        .find(|program| program.id == participants[0])
        .map(|program| program.arena_id.clone())
        .ok_or(PostseasonProgressError::Validation)?;
    let day = if progress.selection_input.national_field_size != 76 {
        tournament_day(conference_id.is_some())
    } else {
        match tournament_kind {
            PendingTournamentKind::Conference => {
                let id = conference_id
                    .as_ref()
                    .ok_or(PostseasonProgressError::Validation)?;
                let game = progress
                    .conference_brackets
                    .iter()
                    .find(|b| &b.conference_id == id)
                    .and_then(|b| b.games.iter().find(|g| g.game_id == bracket_game_id))
                    .ok_or(PostseasonProgressError::Validation)?;
                sim_postseason::conference_game_day(id, game)
            }
            PendingTournamentKind::National => {
                let bracket = progress
                    .national_bracket
                    .as_ref()
                    .ok_or(PostseasonProgressError::Validation)?;
                let game = bracket
                    .games
                    .iter()
                    .find(|g| g.game_id == bracket_game_id)
                    .ok_or(PostseasonProgressError::Validation)?;
                sim_postseason::national_game_day(bracket, game)
            }
            PendingTournamentKind::Secondary => {
                let game = progress
                    .secondary_bracket
                    .as_ref()
                    .and_then(|b| b.games.iter().find(|g| g.game_id == bracket_game_id))
                    .ok_or(PostseasonProgressError::Validation)?;
                secondary_day(game.round)
            }
        }
    };
    progress.pending_game = Some(PendingPostseasonGame {
        tournament_kind,
        conference_id: conference_id.clone(),
        bracket_game_id,
        source_game_id,
        fact_id: format!(
            "fact-postseason-{}-{:04}",
            progress.season_year, progress.game_counter
        ),
        participants,
        arena_id,
        day,
        result: None,
    });
    Ok(())
}

fn simulate_pending_game(
    save: &AuthoritativeSaveSnapshot,
    progress: &mut PostseasonProgress,
) -> Result<(), PostseasonProgressError> {
    let pending = progress
        .pending_game
        .as_ref()
        .ok_or(PostseasonProgressError::Validation)?;
    let scheduled = pending.scheduled_game(&progress.season_id);
    let input = build_authoritative_game_input(save, &scheduled)
        .map_err(|_| PostseasonProgressError::Validation)?;
    let result =
        sim_core::simulate_detailed_game(&input).map_err(|_| PostseasonProgressError::Native)?;
    attach_controlled_result(
        progress,
        &result.game_id,
        result.home.points,
        result.away.points,
        result.authoritative_digest,
    )?;
    Ok(())
}

// Reflect an attached final before the next advance, without mutating
// the saved checkpoint or simulating another game.
pub(crate) fn conference_results_view(
    progress: &PostseasonProgress,
) -> Result<PostseasonProgress, PostseasonProgressError> {
    let mut view = progress.clone();
    if view
        .pending_game
        .as_ref()
        .is_some_and(|game| game.result.is_some())
    {
        consume_pending_result(&mut view)?;
        if let PostseasonPhase::Conference { next_index } = view.phase
            && view.conference_brackets[next_index].status == TournamentStatus::Complete
        {
            finish_conference(&mut view, next_index)?;
        }
    }
    Ok(view)
}

fn consume_pending_result(
    progress: &mut PostseasonProgress,
) -> Result<(), PostseasonProgressError> {
    let pending = progress
        .pending_game
        .take()
        .ok_or(PostseasonProgressError::Validation)?;
    let result = pending.result.ok_or(PostseasonProgressError::Validation)?;
    let home_won = result.home_score > result.away_score;
    let (winner_id, loser_id, winner_score, loser_score) = if home_won {
        (
            pending.participants[0].clone(),
            pending.participants[1].clone(),
            result.home_score,
            result.away_score,
        )
    } else {
        (
            pending.participants[1].clone(),
            pending.participants[0].clone(),
            result.away_score,
            result.home_score,
        )
    };
    progress.games.push(ArchivedGameResult {
        game_id: pending.source_game_id.clone(),
        home_program_id: pending.participants[0].clone(),
        away_program_id: pending.participants[1].clone(),
        home_score: result.home_score,
        away_score: result.away_score,
        source_fact_id: pending.fact_id.clone(),
    });
    progress.facts.push(StoredFact {
        fact_id: pending.fact_id.clone(),
        season_id: progress.season_id.clone(),
        kind: FactKind::GameResult,
        subjects: vec![
            HistoricalEntity::Program(pending.participants[0].clone()),
            HistoricalEntity::Program(pending.participants[1].clone()),
        ],
        numeric_value: Some((i64::from(result.home_score) - i64::from(result.away_score)).abs()),
        summary: format!(
            "{} defeated {} {}-{}.",
            winner_id, loser_id, winner_score, loser_score
        ),
    });
    let tournament_result = TournamentGameResult {
        game_id: pending.bracket_game_id,
        winner_id,
        loser_id,
        winner_score,
        loser_score,
        source_game_id: pending.source_game_id,
        fact_id: pending.fact_id,
    };
    match pending.tournament_kind {
        PendingTournamentKind::Conference => {
            let PostseasonPhase::Conference { next_index } = progress.phase else {
                return Err(PostseasonProgressError::Validation);
            };
            let bracket = progress
                .conference_brackets
                .get(next_index)
                .ok_or(PostseasonProgressError::Validation)?;
            if pending.conference_id.as_ref() != Some(&bracket.conference_id) {
                return Err(PostseasonProgressError::Validation);
            }
            progress.conference_brackets[next_index] =
                apply_conference_tournament_results(bracket, &[tournament_result])
                    .map_err(|_| PostseasonProgressError::Validation)?;
        }
        PendingTournamentKind::National => {
            if progress.phase != PostseasonPhase::National || pending.conference_id.is_some() {
                return Err(PostseasonProgressError::Validation);
            }
            let bracket = progress
                .national_bracket
                .as_ref()
                .ok_or(PostseasonProgressError::Validation)?;
            progress.national_bracket = Some(
                apply_tournament_results(bracket, &[tournament_result])
                    .map_err(|_| PostseasonProgressError::Validation)?,
            );
        }
        PendingTournamentKind::Secondary => {
            if progress.phase != PostseasonPhase::Secondary || pending.conference_id.is_some() {
                return Err(PostseasonProgressError::Validation);
            }
            let bracket = progress
                .secondary_bracket
                .as_ref()
                .ok_or(PostseasonProgressError::Validation)?;
            progress.secondary_bracket = Some(
                apply_tournament_results(bracket, &[tournament_result])
                    .map_err(|_| PostseasonProgressError::Validation)?,
            );
        }
    }
    Ok(())
}

fn finish_conference(
    progress: &mut PostseasonProgress,
    next_index: usize,
) -> Result<(), PostseasonProgressError> {
    if !progress.ready_game_ids.is_empty() {
        return Err(PostseasonProgressError::Validation);
    }
    let bracket = progress
        .conference_brackets
        .get(next_index)
        .ok_or(PostseasonProgressError::Validation)?;
    if let Some(earned_bid) = &bracket.automatic_bid {
        let mut bid = earned_bid.clone();
        if progress.selection_input.national_field_size == 76
            && !sim_postseason::national_eligible(&bid.champion_id, progress.season_year)
        {
            // A transitioning school may win the league but not receive its
            // national berth. Use the highest eligible regular-season seed.
            bid.champion_id = bracket
                .entrants
                .iter()
                .find(|seed| {
                    sim_postseason::national_eligible(&seed.program_id, progress.season_year)
                })
                .ok_or(PostseasonProgressError::Validation)?
                .program_id
                .clone();
        }
        if progress
            .automatic_bids
            .iter()
            .any(|existing| existing.conference_id == bid.conference_id)
        {
            return Err(PostseasonProgressError::Validation);
        }
        progress.facts.push(StoredFact {
            fact_id: bid.source_fact_id.clone(),
            season_id: progress.season_id.clone(),
            kind: FactKind::ConferenceChampion,
            subjects: vec![HistoricalEntity::Program(bid.champion_id.clone())],
            numeric_value: None,
            summary: if bid.champion_id == earned_bid.champion_id {
                format!("{} won the {} conference tournament.", bid.champion_id, bid.conference_id)
            } else {
                format!("{} won the {} tournament. {} receives the automatic bid as the highest eligible seed.", earned_bid.champion_id, bid.conference_id, bid.champion_id)
            },
        });
        progress.automatic_bids.push(bid);
    }
    progress.phase = PostseasonPhase::Conference {
        next_index: next_index.saturating_add(1),
    };
    Ok(())
}

pub(crate) fn neutral_sites(
    season: &SeasonSnapshot,
    progress: &PostseasonProgress,
) -> BTreeSet<GameId> {
    let mut neutral = season
        .schedule
        .games
        .iter()
        .filter(|g| g.venue_type == VenueType::Neutral)
        .map(|g| g.id.clone())
        .collect::<BTreeSet<_>>();
    for bracket in progress
        .conference_brackets
        .iter()
        .filter(|bracket| bracket.format.neutral_site)
    {
        neutral.extend(
            bracket
                .games
                .iter()
                .filter_map(|g| g.result.as_ref().map(|r| r.source_game_id.clone())),
        );
    }
    neutral
}

fn begin_national_phase(
    progress: &mut PostseasonProgress,
    season: &SeasonSnapshot,
) -> Result<(), PostseasonProgressError> {
    if !progress.ready_game_ids.is_empty() {
        return Err(PostseasonProgressError::Validation);
    }
    progress
        .automatic_bids
        .sort_by(|left, right| left.conference_id.cmp(&right.conference_id));
    let mut input = progress.selection_input.clone();
    input.automatic_bids = progress.automatic_bids.clone();
    if input.national_field_size == 76 {
        let neutral = neutral_sites(season, progress);
        sim_postseason::update_team_sheets(
            &mut input.resumes,
            &progress.games,
            &neutral,
            season.season_year,
        )
        .map_err(|_| PostseasonProgressError::Validation)?;
    }
    let selection = run_selection(&input).map_err(|_| PostseasonProgressError::Validation)?;
    let national =
        build_national_bracket(&selection).map_err(|_| PostseasonProgressError::Validation)?;
    let secondary =
        build_secondary_bracket(&selection).map_err(|_| PostseasonProgressError::Validation)?;
    progress.selection = Some(selection);
    progress.national_bracket = Some(national);
    progress.secondary_bracket = Some(secondary);
    progress.phase = PostseasonPhase::National;
    Ok(())
}

fn finalize_postseason(
    save: &AuthoritativeSaveSnapshot,
    progress: &PostseasonProgress,
    previous_history: &HistoryStore,
) -> Result<CompletedPostseason, PostseasonProgressError> {
    let selection = progress
        .selection
        .clone()
        .ok_or(PostseasonProgressError::Validation)?;
    let national = progress
        .national_bracket
        .clone()
        .filter(|bracket| bracket.status == TournamentStatus::Complete)
        .ok_or(PostseasonProgressError::Validation)?;
    let secondary = progress
        .secondary_bracket
        .clone()
        .filter(|bracket| bracket.status == TournamentStatus::Complete)
        .ok_or(PostseasonProgressError::Validation)?;
    let mut facts = progress.facts.clone();
    for bracket in [&national, &secondary] {
        let champion = bracket
            .champion_id
            .clone()
            .ok_or(PostseasonProgressError::Validation)?;
        let tournament = match bracket.kind {
            TournamentKind::National => "national",
            TournamentKind::Secondary => "secondary",
        };
        facts.push(StoredFact {
            fact_id: format!("fact-{tournament}-{}-champion", progress.season_year),
            season_id: progress.season_id.clone(),
            kind: FactKind::TournamentChampion,
            subjects: vec![HistoricalEntity::Program(champion.clone())],
            numeric_value: None,
            summary: format!("{champion} won the {tournament} tournament."),
        });
    }
    let mut games = progress.games.clone();
    games.sort_by(|left, right| left.game_id.cmp(&right.game_id));
    let aggregates = aggregate_archived_games(&games);
    let national_champion_id = national
        .champion_id
        .as_ref()
        .ok_or(PostseasonProgressError::Validation)?;
    let secondary_champion_id = secondary
        .champion_id
        .as_ref()
        .ok_or(PostseasonProgressError::Validation)?;
    let conference_champions = progress
        .automatic_bids
        .iter()
        .map(|bid| (bid.conference_id.clone(), bid.champion_id.clone()))
        .collect::<BTreeMap<_, _>>();
    let season_awards = build_season_awards(SeasonAwardContext {
        universe: &save.world.universe,
        basketball: &save.basketball,
        aggregates: &aggregates,
        season_id: &progress.season_id,
        season_year: progress.season_year,
        national_champion_id,
        secondary_champion_id,
        conference_champions: &conference_champions,
    })
    .map_err(|_| PostseasonProgressError::Validation)?;
    facts.extend(season_awards.supporting_facts);
    let awards = season_awards.awards;
    for award in &awards {
        facts.push(StoredFact {
            fact_id: format!("fact-{}-place-{}", award.award_id, award.place),
            season_id: progress.season_id.clone(),
            kind: FactKind::Award,
            subjects: vec![award.winner.clone()],
            numeric_value: Some(i64::from(award.vote_score.value())),
            summary: format!("{:?} won {:?}.", award.winner, award.kind),
        });
    }
    let season_records = build_season_records(
        &games,
        &aggregates,
        &progress.season_id,
        progress.season_year,
    )
    .ok_or(PostseasonProgressError::Validation)?;
    facts.extend(season_records.facts);
    let record_candidates = season_records.candidates;
    facts.sort_by(|left, right| left.fact_id.cmp(&right.fact_id));
    let history = archive_season(
        previous_history,
        &SeasonArchiveInput {
            schema_version: POSTSEASON_SCHEMA_VERSION,
            season_id: progress.season_id.clone(),
            season_year: progress.season_year,
            ruleset_id: save.world.ruleset.id.clone(),
            era: format!("generated-modern-{}", progress.season_year),
            expected_aggregates: aggregates,
            game_results: games,
            selection,
            national_bracket: national.clone(),
            secondary_bracket: secondary.clone(),
            awards,
            record_candidates,
            facts,
        },
    )
    .map_err(|_| PostseasonProgressError::Validation)?;
    let archive_digest = history
        .archives
        .last()
        .ok_or(PostseasonProgressError::Validation)?
        .authoritative_digest
        .clone();
    Ok(CompletedPostseason {
        archive_digest,
        national_champion_id: national
            .champion_id
            .ok_or(PostseasonProgressError::Validation)?,
        secondary_champion_id: secondary
            .champion_id
            .ok_or(PostseasonProgressError::Validation)?,
        postseason_games_simulated: history
            .archives
            .last()
            .and_then(|archive| {
                archive
                    .game_results
                    .len()
                    .checked_sub(progress.regular_game_count)
            })
            .ok_or(PostseasonProgressError::Validation)?,
        history,
    })
}

fn aggregate_archived_games(games: &[ArchivedGameResult]) -> Vec<ProgramSeasonAggregate> {
    let mut aggregates = BTreeMap::<ProgramId, ProgramSeasonAggregate>::new();
    for game in games {
        let home_won = game.home_score > game.away_score;
        let home = aggregates
            .entry(game.home_program_id.clone())
            .or_insert_with(|| ProgramSeasonAggregate {
                program_id: game.home_program_id.clone(),
                wins: 0,
                losses: 0,
                points_for: 0,
                points_against: 0,
            });
        home.wins += u16::from(home_won);
        home.losses += u16::from(!home_won);
        home.points_for += u32::from(game.home_score);
        home.points_against += u32::from(game.away_score);
        let away = aggregates
            .entry(game.away_program_id.clone())
            .or_insert_with(|| ProgramSeasonAggregate {
                program_id: game.away_program_id.clone(),
                wins: 0,
                losses: 0,
                points_for: 0,
                points_against: 0,
            });
        away.wins += u16::from(!home_won);
        away.losses += u16::from(home_won);
        away.points_for += u32::from(game.away_score);
        away.points_against += u32::from(game.home_score);
    }
    aggregates.into_values().collect()
}

fn postseason_score(value: u16) -> Result<PostseasonScore, PostseasonProgressError> {
    PostseasonScore::new(value).map_err(|_| PostseasonProgressError::Validation)
}

fn valid_digest(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

#[cfg(test)]
mod history_witness_tests {
    use super::*;

    #[test]
    fn history_witness_reads_inline_saves_and_checks_references() {
        let empty = HistoryStore::default();
        let inline = serde_json::to_string(&empty).unwrap();
        let witness: HistoryWitness = serde_json::from_str(&inline).unwrap();
        assert_eq!(witness, HistoryWitness::new(&empty));
        assert_eq!(serde_json::to_string(&witness).unwrap(), inline);
        assert!(witness.valid() && witness.matches(&empty));
        let mut history = empty.clone();
        history.authoritative_digest = sim_postseason::history_digest(&history).unwrap();
        let reference = HistoryWitness::Digest(history.authoritative_digest.clone());
        assert!(reference.valid() && reference.matches(&history));
        assert_eq!(serde_json::to_string(&reference).unwrap().len(), 66);
        assert!(!reference.matches(&empty));
        history.schema_version += 1;
        assert!(!reference.matches(&history));
        assert!(!HistoryWitness::Digest(String::new()).valid());
    }
}
