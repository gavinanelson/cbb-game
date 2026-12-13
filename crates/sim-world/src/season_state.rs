use std::cmp::Ordering;
use std::collections::BTreeMap;

use sim_models::{
    BracketEntrant, BracketGame, BracketKind, BracketStatus, CalendarAdvance, ConferenceId, GameId,
    GameResult, GameStatus, PollKind, ProgramId, RANKINGS_SCHEMA_VERSION, RankingEntry,
    RankingsSnapshot, SeasonModelError, SeasonPhase, SeasonSnapshot, StandingEntry,
    StandingsSnapshot, TournamentBracket, WorldModelError, WorldSnapshot,
};
use thiserror::Error;

use crate::{WorldStateError, validate_authoritative_world};

const SEASON_DIGEST_DOMAIN: &str = "cbb-dynasty-season-v1";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SeasonAdvanceCheckpoint {
    BeforeDay(u16),
    BeforeCommit,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SeasonAdvancePlan {
    pub calendar: CalendarAdvance,
    pub world: WorldSnapshot,
    pub season: SeasonSnapshot,
    pub authoritative_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScheduledGameResult {
    pub game_id: GameId,
    pub home_score: u16,
    pub away_score: u16,
}

#[derive(Debug, Error)]
pub enum SeasonStateError {
    #[error(transparent)]
    World(#[from] WorldStateError),
    #[error(transparent)]
    WorldModel(#[from] WorldModelError),
    #[error(transparent)]
    SeasonModel(#[from] SeasonModelError),
    #[error(transparent)]
    Serialization(#[from] serde_json::Error),
    #[error("season and world calendar state are inconsistent")]
    CalendarMismatch,
    #[error("game {0} is not scheduled on or before the current day")]
    GameNotDue(GameId),
    #[error("game {0} is already final")]
    GameAlreadyFinal(GameId),
    #[error("scheduled game {0} was not found")]
    GameNotFound(GameId),
    #[error("scheduled game result batch is empty")]
    EmptyGameResultBatch,
    #[error("scheduled game result batch contains duplicate game {0}")]
    DuplicateGameResult(GameId),
    #[error("basketball games cannot end in a tie")]
    TiedGame,
    #[error("season advancement was cancelled at a safe checkpoint")]
    Cancelled,
    #[error("season revision overflow")]
    RevisionOverflow,
}

pub fn season_snapshot_digest(
    season: &SeasonSnapshot,
    world: &WorldSnapshot,
) -> Result<String, SeasonStateError> {
    validate_season_state(season, world)?;
    let mut hasher = blake3::Hasher::new();
    serde_json::to_writer(&mut hasher, &(SEASON_DIGEST_DOMAIN, season))?;
    Ok(hasher.finalize().to_hex().to_string())
}

pub fn validate_season_state(
    season: &SeasonSnapshot,
    world: &WorldSnapshot,
) -> Result<(), SeasonStateError> {
    validate_authoritative_world(world)?;
    season.validate(&world.universe, &world.ruleset)?;
    if season.current_day != world.calendar.day_of_season
        || season.season_id != world.calendar.season_id
        || season.season_year != world.calendar.season_year
    {
        return Err(SeasonStateError::CalendarMismatch);
    }
    Ok(())
}

pub fn record_game_result(
    season: &SeasonSnapshot,
    world: &WorldSnapshot,
    game_id: &GameId,
    home_score: u16,
    away_score: u16,
) -> Result<SeasonSnapshot, SeasonStateError> {
    record_game_results(
        season,
        world,
        &[ScheduledGameResult {
            game_id: game_id.clone(),
            home_score,
            away_score,
        }],
    )
}

pub fn record_game_results(
    season: &SeasonSnapshot,
    world: &WorldSnapshot,
    results: &[ScheduledGameResult],
) -> Result<SeasonSnapshot, SeasonStateError> {
    validate_season_state(season, world)?;
    if results.is_empty() {
        return Err(SeasonStateError::EmptyGameResultBatch);
    }
    apply_game_results(season, world, results, true)
}

fn apply_game_results(
    season: &SeasonSnapshot,
    world: &WorldSnapshot,
    results: &[ScheduledGameResult],
    advance_revision: bool,
) -> Result<SeasonSnapshot, SeasonStateError> {
    let mut canonical_results = BTreeMap::new();
    for result in results {
        if canonical_results
            .insert(result.game_id.clone(), result.clone())
            .is_some()
        {
            return Err(SeasonStateError::DuplicateGameResult(
                result.game_id.clone(),
            ));
        }
    }

    for result in canonical_results.values() {
        let game = season
            .schedule
            .games
            .iter()
            .find(|game| game.id == result.game_id)
            .ok_or_else(|| SeasonStateError::GameNotFound(result.game_id.clone()))?;
        if game.day > season.current_day {
            return Err(SeasonStateError::GameNotDue(result.game_id.clone()));
        }
        if game.status == GameStatus::Final {
            return Err(SeasonStateError::GameAlreadyFinal(result.game_id.clone()));
        }
        if result.home_score == result.away_score {
            return Err(SeasonStateError::TiedGame);
        }
    }

    let mut updated = season.clone();
    for game in &mut updated.schedule.games {
        let Some(result) = canonical_results.get(&game.id) else {
            continue;
        };
        game.status = GameStatus::Final;
        game.result = Some(GameResult {
            home_score: result.home_score,
            away_score: result.away_score,
        });
    }
    crate::season_generator::advance_invitational_rounds(&mut updated, world)?;
    if advance_revision {
        updated.revision = updated
            .revision
            .checked_add(1)
            .ok_or(SeasonStateError::RevisionOverflow)?;
    }
    updated.standings = reconcile_standings(&updated);
    if world.ruleset.id.as_str() == crate::division_one::RULESET {
        update_weekly_polls(&mut updated);
    } else {
        updated.rankings = calculate_rankings(&updated);
    }
    validate_season_state(&updated, world)?;
    Ok(updated)
}

pub fn plan_season_advance_with_results(
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    days: u16,
    results: &[ScheduledGameResult],
) -> Result<SeasonAdvancePlan, SeasonStateError> {
    if days == 0 {
        let updated_season = record_game_results(season, world, results)?;
        let authoritative_digest = season_snapshot_digest(&updated_season, world)?;
        return Ok(SeasonAdvancePlan {
            calendar: CalendarAdvance {
                from_day: world.calendar.day_of_season,
                to_day: world.calendar.day_of_season,
                from_phase: world.calendar.phase,
                to_phase: world.calendar.phase,
                crossed_phases: Vec::new(),
            },
            world: world.clone(),
            season: updated_season,
            authoritative_digest,
        });
    }

    let mut plan = plan_season_advance(world, season, days, |_| false)?;
    if !results.is_empty() {
        plan.season = apply_game_results(&plan.season, &plan.world, results, false)?;
        if world.calendar.phase != SeasonPhase::ConferenceTournament
            && plan.world.calendar.phase == SeasonPhase::ConferenceTournament
        {
            seed_conference_brackets(&mut plan.season);
        }
        plan.authoritative_digest = season_snapshot_digest(&plan.season, &plan.world)?;
    }
    Ok(plan)
}

pub fn conference_standings<'a>(
    season: &'a SeasonSnapshot,
    conference_id: &ConferenceId,
) -> Vec<&'a StandingEntry> {
    let Some(format) = season
        .conference_formats
        .iter()
        .find(|format| &format.conference_id == conference_id)
    else {
        return Vec::new();
    };
    let entries = season
        .standings
        .entries
        .iter()
        .map(|entry| (entry.program_id.clone(), entry))
        .collect::<BTreeMap<_, _>>();
    let mut standings = format
        .member_ids
        .iter()
        .filter_map(|program_id| entries.get(program_id).copied())
        .collect::<Vec<_>>();
    standings.sort_by(|left, right| compare_standings(season, left, right));
    standings
}

pub fn plan_season_advance(
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
    days: u16,
    mut should_cancel: impl FnMut(SeasonAdvanceCheckpoint) -> bool,
) -> Result<SeasonAdvancePlan, SeasonStateError> {
    validate_season_state(season, world)?;
    if days == 0 {
        return Err(WorldModelError::InvalidCalendar(
            "advance requires at least one day".to_owned(),
        )
        .into());
    }
    let from_day = world.calendar.day_of_season;
    let from_phase = world.calendar.phase;
    let mut next_world = world.clone();
    let mut next_season = season.clone();
    let mut crossed_phases = Vec::new();
    for _ in 0..days {
        let next_day = next_world
            .calendar
            .day_of_season
            .checked_add(1)
            .ok_or_else(|| WorldModelError::InvalidCalendar("calendar day overflow".to_owned()))?;
        if should_cancel(SeasonAdvanceCheckpoint::BeforeDay(next_day)) {
            return Err(SeasonStateError::Cancelled);
        }
        let previous_phase = next_world.calendar.phase;
        next_world.calendar.advance_days(1, &next_world.ruleset)?;
        next_season.current_day = next_world.calendar.day_of_season;
        if next_world.calendar.phase != previous_phase {
            crossed_phases.push(next_world.calendar.phase);
        }
        if next_world.calendar.phase == SeasonPhase::ConferenceTournament
            && previous_phase != SeasonPhase::ConferenceTournament
        {
            seed_conference_brackets(&mut next_season);
        }
    }
    // Only the destination poll is observable when moving several days.
    if world.ruleset.id.as_str() == crate::division_one::RULESET {
        update_weekly_polls(&mut next_season);
    } else {
        next_season.rankings = calculate_rankings(&next_season);
    }
    if should_cancel(SeasonAdvanceCheckpoint::BeforeCommit) {
        return Err(SeasonStateError::Cancelled);
    }
    next_world.revision = next_world
        .revision
        .checked_add(1)
        .ok_or(SeasonStateError::RevisionOverflow)?;
    next_season.revision = next_season
        .revision
        .checked_add(1)
        .ok_or(SeasonStateError::RevisionOverflow)?;
    validate_season_state(&next_season, &next_world)?;
    let authoritative_digest = season_snapshot_digest(&next_season, &next_world)?;
    Ok(SeasonAdvancePlan {
        calendar: CalendarAdvance {
            from_day,
            to_day: next_world.calendar.day_of_season,
            from_phase,
            to_phase: next_world.calendar.phase,
            crossed_phases,
        },
        world: next_world,
        season: next_season,
        authoritative_digest,
    })
}

pub fn plan_season_week_advance(
    world: &WorldSnapshot,
    season: &SeasonSnapshot,
) -> Result<SeasonAdvancePlan, SeasonStateError> {
    plan_season_advance(world, season, 7, |_| false)
}

fn reconcile_standings(season: &SeasonSnapshot) -> StandingsSnapshot {
    let mut entries = season
        .standings
        .entries
        .iter()
        .map(|entry| {
            (
                entry.program_id.clone(),
                StandingEntry::empty(entry.program_id.clone()),
            )
        })
        .collect::<BTreeMap<_, _>>();
    for game in season
        .schedule
        .games
        .iter()
        .filter(|game| game.status == GameStatus::Final)
    {
        let result = game.result.as_ref().expect("final game has result");
        let conference = u16::from(game.is_conference_game());
        let home_won = result.home_score > result.away_score;
        {
            let home = entries
                .get_mut(&game.home_program_id)
                .expect("schedule program standing");
            home.points_for += u32::from(result.home_score);
            home.points_against += u32::from(result.away_score);
            if home_won {
                home.wins += 1;
                home.conference_wins += conference;
            } else {
                home.losses += 1;
                home.conference_losses += conference;
            }
        }
        {
            let away = entries
                .get_mut(&game.away_program_id)
                .expect("schedule program standing");
            away.points_for += u32::from(result.away_score);
            away.points_against += u32::from(result.home_score);
            if home_won {
                away.losses += 1;
                away.conference_losses += conference;
            } else {
                away.wins += 1;
                away.conference_wins += conference;
            }
        }
    }
    StandingsSnapshot {
        schema_version: sim_models::STANDINGS_SCHEMA_VERSION,
        entries: entries.into_values().collect(),
    }
}

fn compare_standings(
    season: &SeasonSnapshot,
    left: &StandingEntry,
    right: &StandingEntry,
) -> Ordering {
    compare_percentage(
        right.conference_wins,
        right.conference_games_played(),
        left.conference_wins,
        left.conference_games_played(),
    )
    .then_with(|| {
        let (left_head_to_head, right_head_to_head) =
            head_to_head_wins(season, &left.program_id, &right.program_id);
        right_head_to_head.cmp(&left_head_to_head)
    })
    .then_with(|| {
        compare_percentage(
            right.wins,
            right.games_played(),
            left.wins,
            left.games_played(),
        )
    })
    .then_with(|| right.point_differential().cmp(&left.point_differential()))
    .then_with(|| left.program_id.cmp(&right.program_id))
}

fn compare_percentage(
    left_wins: u16,
    left_games: u16,
    right_wins: u16,
    right_games: u16,
) -> Ordering {
    match (left_games, right_games) {
        (0, 0) => Ordering::Equal,
        (0, _) => Ordering::Less,
        (_, 0) => Ordering::Greater,
        _ => (u32::from(left_wins) * u32::from(right_games))
            .cmp(&(u32::from(right_wins) * u32::from(left_games))),
    }
}

fn head_to_head_wins(season: &SeasonSnapshot, left: &ProgramId, right: &ProgramId) -> (u16, u16) {
    let mut wins = (0, 0);
    for game in season.schedule.games.iter().filter(|game| {
        game.status == GameStatus::Final
            && ((&game.home_program_id == left && &game.away_program_id == right)
                || (&game.home_program_id == right && &game.away_program_id == left))
    }) {
        let result = game.result.as_ref().expect("final result");
        let home_won = result.home_score > result.away_score;
        let left_won = (&game.home_program_id == left && home_won)
            || (&game.away_program_id == left && !home_won);
        if left_won {
            wins.0 += 1;
        } else {
            wins.1 += 1;
        }
    }
    wins
}

/// Latest Division I publication (None for preseason), and the following
/// scheduled release. The regular-season calendar stops at the bracket.
pub fn weekly_poll_days(day: u16) -> (Option<u16>, u16) {
    const FIRST: u16 = 168;
    match day.checked_sub(FIRST) {
        None => (None, FIRST),
        Some(elapsed) => {
            let latest = day - elapsed % 7;
            (Some(latest), latest.saturating_add(7))
        }
    }
}

// Use only games completed before the latest Monday. A multi-day advance
// may persist several days of scores in one transaction, including Monday.
fn update_weekly_polls(season: &mut SeasonSnapshot) {
    season.rankings.as_of_day = season.current_day;
    let (Some(cutoff), _) = weekly_poll_days(season.current_day) else {
        return;
    };
    let mut records = BTreeMap::new();
    for team in crate::division_one::TEAMS.iter() {
        let prior = if season.season_year == 2026 {
            (team.strength * 100.0).round() as i64
        } else {
            0
        };
        records.insert(team.id, (prior, Vec::new()));
    }
    let team_key = |id: &ProgramId| {
        id.as_str()
            .strip_prefix("prg_")
            .and_then(|suffix| suffix.parse::<u32>().ok())
    };
    for game in season.schedule.games.iter().filter(|g| g.day < cutoff) {
        let (Some(result), Some(home), Some(away)) = (
            &game.result,
            team_key(&game.home_program_id),
            team_key(&game.away_program_id),
        ) else {
            continue;
        };
        let margin = i64::from(result.home_score) - i64::from(result.away_score);
        let venue = if game.venue_type == sim_models::VenueType::Neutral {
            0
        } else {
            3
        };
        for (team, opponent, diff, adjustment) in
            [(home, away, margin, venue), (away, home, -margin, -venue)]
        {
            if let Some((_, results)) = records.get_mut(&team) {
                results.push((opponent, diff.signum(), (diff - adjustment).clamp(-25, 25)));
            }
        }
    }
    if records.values().all(|(_, games)| games.is_empty()) {
        return;
    }
    // Shrink early samples toward preseason strength, then let the opponents
    // and results of the simulated season take over.
    let mut ratings = records
        .iter()
        .map(|(&id, (prior, _))| (id, *prior))
        .collect::<BTreeMap<_, _>>();
    for _ in 0..6 {
        ratings = records
            .iter()
            .map(|(&id, (prior, games))| {
                let n = games.len() as i64;
                let weight = (6 - n / 2).max(0);
                let total = games
                    .iter()
                    .map(|(opponent, _, margin)| {
                        margin * 100 + ratings.get(opponent).copied().unwrap_or_default() * 3 / 4
                    })
                    .sum::<i64>();
                (id, (total + prior * weight) / (weight + n))
            })
            .collect();
    }
    for (kind, entries) in &mut season.rankings.polls {
        let mut scores = season
            .standings
            .entries
            .iter()
            .filter_map(|entry| {
                let id = team_key(&entry.program_id)?;
                let (_, games) = records.get(&id)?;
                let balance = games.iter().map(|(_, result, _)| result).sum::<i64>();
                let weight = match kind {
                    PollKind::Media => 60,
                    PollKind::Coaches => 70,
                    PollKind::Analytics => 0,
                    PollKind::TournamentResume => 90,
                };
                let score = ratings[&id] + weight * balance;
                Some((score, entry.program_id.clone()))
            })
            .collect::<Vec<_>>();
        scores.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
        *entries = scores
            .into_iter()
            .take(25)
            .enumerate()
            .map(|(i, (score, program_id))| RankingEntry {
                rank: i as u16 + 1,
                program_id,
                score_basis_points: score as i32,
            })
            .collect();
    }
}

fn calculate_rankings(season: &SeasonSnapshot) -> RankingsSnapshot {
    let polls = PollKind::ALL
        .into_iter()
        .map(|kind| {
            let mut scored = season
                .standings
                .entries
                .iter()
                .map(|standing| {
                    let games = i64::from(standing.games_played().max(1));
                    let win_rate = i64::from(standing.wins) * 10_000 / games;
                    let conference_games = i64::from(standing.conference_games_played().max(1));
                    let conference_rate =
                        i64::from(standing.conference_wins) * 10_000 / conference_games;
                    let differential = standing.point_differential() * 100 / games;
                    let score = match kind {
                        PollKind::Media => win_rate * 3 + conference_rate,
                        PollKind::Coaches => win_rate * 2 + conference_rate * 2,
                        PollKind::Analytics => win_rate * 2 + differential,
                        PollKind::TournamentResume => {
                            i64::from(standing.wins) * 1_000
                                + i64::from(standing.conference_wins) * 300
                                + differential
                        }
                    };
                    (score, standing.program_id.clone())
                })
                .collect::<Vec<_>>();
            scored.sort_by(|left, right| right.0.cmp(&left.0).then_with(|| left.1.cmp(&right.1)));
            let entries = scored
                .into_iter()
                .take(25)
                .enumerate()
                .map(|(index, (score, program_id))| RankingEntry {
                    rank: index as u16 + 1,
                    program_id,
                    score_basis_points: score.clamp(i64::from(i32::MIN), i64::from(i32::MAX))
                        as i32,
                })
                .collect();
            (kind, entries)
        })
        .collect();
    RankingsSnapshot {
        schema_version: RANKINGS_SCHEMA_VERSION,
        as_of_day: season.current_day,
        polls,
    }
}

fn seed_conference_brackets(season: &mut SeasonSnapshot) {
    let bracket_seeds = season
        .conference_formats
        .iter()
        .map(|format| {
            (
                format.conference_id.clone(),
                conference_standings(season, &format.conference_id)
                    .into_iter()
                    .filter(|standing| {
                        sim_models::conference_eligible(
                            &format.conference_id,
                            &standing.program_id,
                            season.season_year,
                        )
                    })
                    .take(usize::from(format.tournament.field_size))
                    .map(|standing| standing.program_id.clone())
                    .collect::<Vec<_>>(),
            )
        })
        .collect::<BTreeMap<_, _>>();
    for bracket in &mut season.conference_brackets {
        let BracketKind::Conference { conference_id } = &bracket.kind else {
            continue;
        };
        let seeds = bracket_seeds
            .get(conference_id)
            .expect("conference bracket format");
        bracket.status = BracketStatus::Seeded;
        bracket.entrants = seeds
            .iter()
            .enumerate()
            .map(|(index, program_id)| BracketEntrant {
                seed: index as u16 + 1,
                program_id: program_id.clone(),
            })
            .collect();
        bracket.games = first_round_games(bracket);
    }
}

fn first_round_games(bracket: &TournamentBracket) -> Vec<BracketGame> {
    let bracket_size = match &bracket.kind {
        BracketKind::Conference { conference_id } => sim_models::division_one_rounds(conference_id)
            .and_then(|rounds| rounds.get(1))
            .map_or_else(
                || bracket.field_size.next_power_of_two(),
                |remaining| remaining * 2,
            ),
        BracketKind::National => bracket.field_size.next_power_of_two(),
    };
    let bye_count = bracket_size - bracket.field_size;
    let first_playing_seed = bye_count + 1;
    (first_playing_seed..=bracket_size / 2)
        .enumerate()
        .map(|(slot, seed)| BracketGame {
            round: 1,
            slot: slot as u16,
            program_ids: [
                bracket
                    .entrants
                    .get(usize::from(seed - 1))
                    .map(|entrant| entrant.program_id.clone()),
                bracket
                    .entrants
                    .get(usize::from(bracket_size - seed))
                    .map(|entrant| entrant.program_id.clone()),
            ],
            winner_id: None,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use sim_models::{BracketStatus, GameStatus, SeasonPhase};

    use crate::{create_generated_world, generate_season_snapshot};

    use super::{
        ScheduledGameResult, SeasonAdvanceCheckpoint, SeasonStateError, conference_standings,
        plan_season_advance, plan_season_week_advance, record_game_result, record_game_results,
        season_snapshot_digest,
    };

    #[test]
    fn result_updates_and_reconciles_standings_with_stable_tiebreaks() {
        let world = create_generated_world(42, 2026).expect("world");
        let season = generate_season_snapshot(&world).expect("season");
        let advanced =
            plan_season_advance(&world, &season, 160, |_| false).expect("advance to games");
        let game = advanced
            .season
            .schedule
            .games
            .iter()
            .find(|game| game.day == 160)
            .expect("opening game");
        let updated = record_game_result(&advanced.season, &advanced.world, &game.id, 81, 70)
            .expect("record result");
        let home = updated
            .standings
            .entries
            .iter()
            .find(|entry| entry.program_id == game.home_program_id)
            .expect("home standing");
        let away = updated
            .standings
            .entries
            .iter()
            .find(|entry| entry.program_id == game.away_program_id)
            .expect("away standing");

        assert_eq!((home.wins, home.losses, home.points_for), (1, 0, 81));
        assert_eq!((away.wins, away.losses, away.points_for), (0, 1, 70));
        updated
            .validate(&advanced.world.universe, &advanced.world.ruleset)
            .expect("standings reconcile");
        let conference_id = &advanced.world.universe.programs[0].conference_id;
        let first_order = conference_standings(&updated, conference_id);
        let second_order = conference_standings(&updated, conference_id);
        assert_eq!(
            first_order
                .iter()
                .map(|entry| &entry.program_id)
                .collect::<Vec<_>>(),
            second_order
                .iter()
                .map(|entry| &entry.program_id)
                .collect::<Vec<_>>()
        );
    }

    #[test]
    fn result_batch_is_canonical_and_advances_revision_exactly_once() {
        let world = create_generated_world(42, 2026).expect("world");
        let season = generate_season_snapshot(&world).expect("season");
        let advanced =
            plan_season_advance(&world, &season, 160, |_| false).expect("advance to games");
        let results = advanced
            .season
            .schedule
            .games
            .iter()
            .filter(|game| game.day == 160)
            .take(3)
            .enumerate()
            .map(|(index, game)| ScheduledGameResult {
                game_id: game.id.clone(),
                home_score: 80 + index as u16,
                away_score: 70 + index as u16,
            })
            .collect::<Vec<_>>();
        let mut reversed = results.clone();
        reversed.reverse();

        let forward = record_game_results(&advanced.season, &advanced.world, &results)
            .expect("forward batch");
        let backward = record_game_results(&advanced.season, &advanced.world, &reversed)
            .expect("reversed batch");

        assert_eq!(forward, backward);
        assert_eq!(forward.revision, advanced.season.revision + 1);
        assert_eq!(
            season_snapshot_digest(&forward, &advanced.world).expect("forward digest"),
            season_snapshot_digest(&backward, &advanced.world).expect("backward digest")
        );
        assert_eq!(
            forward
                .schedule
                .games
                .iter()
                .filter(|game| game.status == GameStatus::Final)
                .count(),
            results.len()
        );
        assert_eq!(
            forward
                .standings
                .entries
                .iter()
                .map(|standing| u32::from(standing.wins))
                .sum::<u32>(),
            results.len() as u32
        );
        assert_eq!(
            forward
                .standings
                .entries
                .iter()
                .map(|standing| u32::from(standing.losses))
                .sum::<u32>(),
            results.len() as u32
        );
    }

    #[test]
    fn calendar_and_result_batch_share_one_season_revision() {
        let world = create_generated_world(42, 2026).expect("world");
        let season = generate_season_snapshot(&world).expect("season");
        let game_day = season
            .schedule
            .games
            .iter()
            .map(|game| game.day)
            .min()
            .expect("scheduled games");
        let results = season
            .schedule
            .games
            .iter()
            .filter(|game| game.day == game_day)
            .take(3)
            .enumerate()
            .map(|(index, game)| ScheduledGameResult {
                game_id: game.id.clone(),
                home_score: 81 + index as u16,
                away_score: 70 + index as u16,
            })
            .collect::<Vec<_>>();

        let plan = super::plan_season_advance_with_results(&world, &season, game_day, &results)
            .expect("combined plan");

        assert_eq!(plan.world.revision, world.revision + 1);
        assert_eq!(plan.season.revision, season.revision + 1);
        assert_eq!(plan.calendar.to_day, game_day);
        assert_eq!(
            plan.season
                .schedule
                .games
                .iter()
                .filter(|game| game.status == GameStatus::Final)
                .count(),
            results.len()
        );
        assert_eq!(
            plan.season
                .standings
                .entries
                .iter()
                .map(|standing| standing.games_played())
                .sum::<u16>(),
            (results.len() * 2) as u16
        );
    }

    #[test]
    fn result_batch_rejects_duplicates_and_invalid_members_before_applying_any_result() {
        let world = create_generated_world(42, 2026).expect("world");
        let season = generate_season_snapshot(&world).expect("season");
        let advanced =
            plan_season_advance(&world, &season, 160, |_| false).expect("advance to games");
        let games = advanced
            .season
            .schedule
            .games
            .iter()
            .filter(|game| game.day == 160)
            .take(2)
            .collect::<Vec<_>>();
        let valid = ScheduledGameResult {
            game_id: games[0].id.clone(),
            home_score: 81,
            away_score: 70,
        };
        let tied = ScheduledGameResult {
            game_id: games[1].id.clone(),
            home_score: 75,
            away_score: 75,
        };

        assert!(matches!(
            record_game_results(
                &advanced.season,
                &advanced.world,
                &[valid.clone(), valid.clone()]
            ),
            Err(SeasonStateError::DuplicateGameResult(game_id))
                if game_id == valid.game_id
        ));
        assert!(matches!(
            record_game_results(&advanced.season, &advanced.world, &[valid, tied]),
            Err(SeasonStateError::TiedGame)
        ));
        assert!(matches!(
            record_game_results(&advanced.season, &advanced.world, &[]),
            Err(SeasonStateError::EmptyGameResultBatch)
        ));
        assert_eq!(advanced.season.revision, 1);
        assert!(
            advanced
                .season
                .schedule
                .games
                .iter()
                .all(|game| game.status == GameStatus::Scheduled)
        );
        assert!(
            advanced
                .season
                .standings
                .entries
                .iter()
                .all(|standing| standing.games_played() == 0)
        );
    }

    #[test]
    fn day_and_week_advancement_cross_phases_and_seed_conference_brackets() {
        let world = create_generated_world(42, 2026).expect("world");
        let season = generate_season_snapshot(&world).expect("season");
        let week = plan_season_week_advance(&world, &season).expect("week");
        assert_eq!(week.calendar.to_day, 7);

        let tournament = plan_season_advance(&world, &season, 300, |_| false).expect("tournament");
        assert_eq!(
            tournament.world.calendar.phase,
            SeasonPhase::ConferenceTournament
        );
        assert!(
            tournament
                .season
                .conference_brackets
                .iter()
                .all(|bracket| bracket.status == BracketStatus::Seeded
                    && bracket.entrants.len() == 13
                    && bracket.games.len() == 5)
        );
    }

    #[test]
    fn cancellation_returns_no_partial_domain_state() {
        let world = create_generated_world(42, 2026).expect("world");
        let season = generate_season_snapshot(&world).expect("season");
        let result = plan_season_advance(&world, &season, 30, |checkpoint| {
            checkpoint == SeasonAdvanceCheckpoint::BeforeDay(12)
        });

        assert!(matches!(result, Err(SeasonStateError::Cancelled)));
        assert_eq!(world.calendar.day_of_season, 0);
        assert_eq!(season.current_day, 0);
        assert_eq!(world.revision, 0);
        assert_eq!(season.revision, 0);
    }
}
