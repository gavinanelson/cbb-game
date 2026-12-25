use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    path::Path,
};

use crate::Result as BoundaryResult;
#[cfg(not(target_os = "android"))]
use napi::{Env, Task, bindgen_prelude::AsyncTask};
#[cfg(not(target_os = "android"))]
use napi_derive::napi;
use serde::{Deserialize, Serialize};
use sim_models::{
    DetailedGameResult, DetailedTeamBoxScore, GameEventKind, GameStatus, OffensiveAction, Player,
    PlayerGameBoxScore, Position, ShotZone, TurnoverType,
};
use sim_storage::DatabaseLease;
use sim_world::{DetailedGameRecord, PersistenceError, SaveStore};

use crate::{boundary_error, validate_database_path, validate_json_size};

const CONTRACT_VERSION: u16 = 1;

#[cfg(not(target_os = "android"))]
#[napi(js_name = "executePlayerStatisticsCommand")]
pub fn execute_player_statistics_command(
    input_json: String,
    database_path: String,
) -> AsyncTask<ExecutePlayerStatisticsTask> {
    AsyncTask::new(ExecutePlayerStatisticsTask {
        input_json,
        database_path,
    })
}

#[cfg(not(target_os = "android"))]
pub struct ExecutePlayerStatisticsTask {
    input_json: String,
    database_path: String,
}

#[cfg(not(target_os = "android"))]
impl Task for ExecutePlayerStatisticsTask {
    type Output = String;
    type JsValue = String;

    fn compute(&mut self) -> BoundaryResult<Self::Output> {
        run(&self.input_json, &self.database_path)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> BoundaryResult<Self::JsValue> {
        Ok(output)
    }
}

pub(crate) fn run(input_json: &str, database_path: &str) -> BoundaryResult<String> {
    validate_json_size(input_json)?;
    validate_database_path(database_path)?;
    let command = serde_json::from_str::<PlayerStatisticsCommand>(input_json)
        .map_err(|error| boundary_error("Invalid player statistics command", error))?;
    let _lease = DatabaseLease::acquire_authorized(Path::new(database_path))
        .map_err(|error| boundary_error("Could not lease save database", error))?;
    let response = match execute(command, Path::new(database_path)) {
        Ok(result) => NativeOutcome::success(result),
        Err(error) => NativeOutcome::failure(error.code()),
    };
    let output = serde_json::to_string(&response)
        .map_err(|error| boundary_error("Could not encode player statistics result", error))?;
    validate_json_size(&output)?;
    Ok(output)
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
enum PlayerStatisticsCommand {
    LoadPlayerSeasonStatistics {
        #[serde(rename = "contractVersion")]
        contract_version: u16,
        request: LoadPlayerSeasonStatisticsRequest,
    },
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
enum PlayerStatisticsScope {
    Current,
    Archived,
}

impl PlayerStatisticsScope {
    const fn label(self) -> &'static str {
        match self {
            Self::Current => "current",
            Self::Archived => "archived",
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct LoadPlayerSeasonStatisticsRequest {
    contract_version: u16,
    request_id: String,
    season: u16,
    scope: PlayerStatisticsScope,
    minimum_games: u16,
    program_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeOutcome {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    result: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    code: Option<&'static str>,
}

impl NativeOutcome {
    fn success(result: serde_json::Value) -> Self {
        Self {
            ok: true,
            result: Some(result),
            code: None,
        }
    }

    const fn failure(code: &'static str) -> Self {
        Self {
            ok: false,
            result: None,
            code: Some(code),
        }
    }
}

#[derive(Debug)]
enum PlayerStatisticsBoundaryError {
    NotFound,
    Validation,
    FutureSchema,
    Native,
}

impl PlayerStatisticsBoundaryError {
    const fn code(&self) -> &'static str {
        match self {
            Self::NotFound => "not-found",
            Self::Validation => "validation-failed",
            Self::FutureSchema => "future-schema",
            Self::Native => "native-failure",
        }
    }
}

impl From<PersistenceError> for PlayerStatisticsBoundaryError {
    fn from(error: PersistenceError) -> Self {
        match error {
            PersistenceError::WorldNotFound
            | PersistenceError::BasketballNotFound
            | PersistenceError::SeasonNotFound
            | PersistenceError::OrchestrationNotFound => Self::NotFound,
            PersistenceError::FutureSchema(_) => Self::FutureSchema,
            PersistenceError::InvalidBasketballState(_)
            | PersistenceError::InvalidSeasonState(_)
            | PersistenceError::DetailedGameDigestMismatch(_)
            | PersistenceError::AnalyticsDigestMismatch(_)
            | PersistenceError::InvalidMigrationHistory => Self::Validation,
            _ => Self::Native,
        }
    }
}

#[derive(Debug, Default)]
struct PlayerTotals {
    program_id: String,
    games: u64,
    minutes_seconds: u64,
    points: u64,
    field_goals_made: u64,
    field_goals_attempted: u64,
    three_pointers_made: u64,
    three_pointers_attempted: u64,
    free_throws_made: u64,
    free_throws_attempted: u64,
    rebounds: u64,
    assists: u64,
    steals: u64,
    blocks: u64,
    turnovers: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProgramIdentityView {
    display_name: String,
    program_id: String,
    short_name: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PlayerSeasonStatisticsRow {
    assists: u64,
    blocks: u64,
    field_goals_attempted: u64,
    field_goals_made: u64,
    free_throws_attempted: u64,
    free_throws_made: u64,
    games: u64,
    minutes: f64,
    player_id: String,
    player_name: String,
    points: u64,
    position: &'static str,
    program: ProgramIdentityView,
    rebounds: u64,
    steals: u64,
    three_pointers_attempted: u64,
    three_pointers_made: u64,
    turnovers: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PlayerStatisticsProvenance {
    as_of_day: u16,
    authority: &'static str,
    checkpoint_sequence: u64,
    dataset_id: String,
    revision: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PlayerSeasonStatisticsView {
    minimum_games: u16,
    players: Vec<PlayerSeasonStatisticsRow>,
    provenance: PlayerStatisticsProvenance,
    scope: PlayerStatisticsScope,
    season: u16,
}

fn execute(
    command: PlayerStatisticsCommand,
    database_path: &Path,
) -> Result<serde_json::Value, PlayerStatisticsBoundaryError> {
    match command {
        PlayerStatisticsCommand::LoadPlayerSeasonStatistics {
            contract_version,
            request,
        } => load_player_season_statistics(contract_version, request, database_path),
    }
}

fn load_player_season_statistics(
    boundary_contract_version: u16,
    request: LoadPlayerSeasonStatisticsRequest,
    database_path: &Path,
) -> Result<serde_json::Value, PlayerStatisticsBoundaryError> {
    validate_request(boundary_contract_version, &request)?;
    let store = SaveStore::open(database_path)?;
    let season_id = format!("ssn_{:08}", request.season);
    let context = match request.scope {
        PlayerStatisticsScope::Current => {
            let (save, season) = store.load_authoritative_save_and_season()?;
            if season.season_year != request.season {
                return Err(PlayerStatisticsBoundaryError::NotFound);
            }
            sim_world::ArchivedGameSeasonContext { save, season }
        }
        PlayerStatisticsScope::Archived => {
            let current_season = store
                .load_season_snapshot()?
                .ok_or(PlayerStatisticsBoundaryError::NotFound)?;
            if current_season.season_year == request.season {
                return Err(PlayerStatisticsBoundaryError::NotFound);
            }
            store
                .load_game_season_context(&season_id)?
                .ok_or(PlayerStatisticsBoundaryError::NotFound)?
        }
    };
    if context.season.season_year != request.season
        || context.season.season_id.as_str() != season_id
    {
        return Err(PlayerStatisticsBoundaryError::Validation);
    }
    if let Some(program_id) = request.program_id.as_deref()
        && !context
            .save
            .world
            .universe
            .programs
            .iter()
            .any(|program| program.id.as_str() == program_id)
    {
        return Err(PlayerStatisticsBoundaryError::NotFound);
    }

    let detailed_game_ids = store.load_detailed_game_ids(match request.scope {
        PlayerStatisticsScope::Current => None,
        PlayerStatisticsScope::Archived => Some(season_id.as_str()),
    })?;
    let detailed_game_id_set = detailed_game_ids
        .iter()
        .map(String::as_str)
        .collect::<BTreeSet<_>>();
    let mut totals = BTreeMap::<String, PlayerTotals>::new();
    let mut protected_player_ids = BTreeSet::<String>::new();
    if let Ok(Some(control)) = store.load_dynasty_control()
        && let Some(controlled_roster) = context
            .save
            .basketball
            .rosters
            .iter()
            .find(|roster| roster.program_id.as_str() == control.program_id.as_str())
    {
        for player_id in &controlled_roster.player_ids {
            protected_player_ids.insert(player_id.to_string());
        }
    }
    for game_id in &detailed_game_ids {
        let record = match request.scope {
            PlayerStatisticsScope::Current => store.load_detailed_game(game_id)?,
            PlayerStatisticsScope::Archived => {
                store.load_detailed_game_for_season(&season_id, game_id)?
            }
        }
        .ok_or(PlayerStatisticsBoundaryError::Validation)?;
        aggregate_record(
            &mut totals,
            &mut protected_player_ids,
            &record,
            request.program_id.as_deref(),
        )?;
    }

    let players_by_id = context
        .save
        .basketball
        .players
        .iter()
        .map(|player| (player.id.as_str(), player))
        .collect::<HashMap<_, _>>();
    let programs_by_id = context
        .save
        .world
        .universe
        .programs
        .iter()
        .map(|program| (program.id.as_str(), program))
        .collect::<HashMap<_, _>>();

    // Synthesize exact-score-reconciled player box-score totals for completed
    // score-only games so league-wide leaders, award races, and scouted rosters
    // include all programs rather than only the user's detailed games.
    let mut rotations_by_program = HashMap::<&str, Vec<&Player>>::new();
    for roster in &context.save.basketball.rosters {
        if let Some(filter) = request.program_id.as_deref()
            && roster.program_id.as_str() != filter
        {
            continue;
        }
        let mut active = roster
            .player_ids
            .iter()
            .filter_map(|pid| players_by_id.get(pid.as_str()).copied())
            .collect::<Vec<_>>();
        active.sort_by(|left, right| {
            right
                .attributes
                .average()
                .cmp(&left.attributes.average())
                .then_with(|| left.id.as_str().cmp(right.id.as_str()))
        });
        active.truncate(9);
        rotations_by_program.insert(roster.program_id.as_str(), active);
    }
    let save_seed = u64::from_str_radix(
        context
            .save
            .world
            .save_seed
            .trim_start_matches("0x")
            .trim_start_matches("0X"),
        16,
    )
    .unwrap_or(0);
    for scheduled in &context.season.schedule.games {
        if scheduled.status != GameStatus::Final
            || detailed_game_id_set.contains(scheduled.id.as_str())
        {
            continue;
        }
        let Some(result) = scheduled.result.as_ref() else {
            continue;
        };
        for (program_id, team_points) in [
            (scheduled.home_program_id.as_str(), result.home_score),
            (scheduled.away_program_id.as_str(), result.away_score),
        ] {
            if request
                .program_id
                .as_deref()
                .is_some_and(|filter| filter != program_id)
            {
                continue;
            }
            if let Some(rotation) = rotations_by_program.get(program_id)
                && !rotation.is_empty()
            {
                synthesize_score_only_team_game(
                    &mut totals,
                    save_seed,
                    scheduled.id.as_str(),
                    program_id,
                    team_points,
                    rotation,
                );
            }
        }
    }

    let mut rows = if totals.is_empty() {
        Vec::new()
    } else {
        totals
            .into_iter()
            .filter(|(_, totals)| totals.games > 0)
            .map(|(player_id, totals)| {
                let player = players_by_id
                    .get(player_id.as_str())
                    .ok_or(PlayerStatisticsBoundaryError::Validation)?;
                let program = programs_by_id
                    .get(totals.program_id.as_str())
                    .ok_or(PlayerStatisticsBoundaryError::Validation)?;
                Ok(PlayerSeasonStatisticsRow {
                    assists: totals.assists,
                    blocks: totals.blocks,
                    field_goals_attempted: totals.field_goals_attempted,
                    field_goals_made: totals.field_goals_made,
                    free_throws_attempted: totals.free_throws_attempted,
                    free_throws_made: totals.free_throws_made,
                    games: totals.games,
                    minutes: totals.minutes_seconds as f64 / 60.0,
                    player_id,
                    player_name: format!(
                        "{} {}",
                        player.identity.first_name, player.identity.last_name
                    ),
                    points: totals.points,
                    position: position_label(player.positions.primary),
                    program: ProgramIdentityView {
                        display_name: program.display_name.clone(),
                        program_id: program.id.to_string(),
                        short_name: program.short_name.clone(),
                    },
                    rebounds: totals.rebounds,
                    steals: totals.steals,
                    three_pointers_attempted: totals.three_pointers_attempted,
                    three_pointers_made: totals.three_pointers_made,
                    turnovers: totals.turnovers,
                })
            })
            .collect::<Result<Vec<_>, PlayerStatisticsBoundaryError>>()?
    };

    if request.program_id.is_none() && rows.len() > 380 {
        rows = select_national_leaderboard_rows(rows, &protected_player_ids, request.minimum_games);
    }
    let checkpoint_sequence = store
        .load_orchestration_checkpoint()?
        .map_or(0, |checkpoint| checkpoint.sequence);
    let view = PlayerSeasonStatisticsView {
        minimum_games: request.minimum_games,
        players: rows,
        provenance: PlayerStatisticsProvenance {
            as_of_day: context.season.current_day,
            authority: "basketball",
            checkpoint_sequence,
            dataset_id: format!(
                "player-season-statistics:{}:{season_id}",
                request.scope.label()
            ),
            revision: context.season.revision,
        },
        scope: request.scope,
        season: request.season,
    };
    Ok(serde_json::json!({
        "contractVersion": CONTRACT_VERSION,
        "requestId": request.request_id,
        "statistics": view
    }))
}

fn validate_request(
    boundary_contract_version: u16,
    request: &LoadPlayerSeasonStatisticsRequest,
) -> Result<(), PlayerStatisticsBoundaryError> {
    if boundary_contract_version != CONTRACT_VERSION
        || request.contract_version != CONTRACT_VERSION
        || !(2020..=9_999).contains(&request.season)
        || !(1..=64).contains(&request.minimum_games)
        || !valid_boundary_id(&request.request_id, 128)
        || request
            .program_id
            .as_deref()
            .is_some_and(|program_id| !valid_boundary_id(program_id, 64))
    {
        return Err(PlayerStatisticsBoundaryError::Validation);
    }
    Ok(())
}

fn valid_boundary_id(value: &str, maximum_length: usize) -> bool {
    !value.is_empty()
        && value.len() <= maximum_length
        && value.bytes().enumerate().all(|(index, byte)| match byte {
            b'a'..=b'z' | b'0'..=b'9' => true,
            b'.' | b'_' | b':' | b'-' => index > 0,
            _ => false,
        })
}

fn aggregate_record(
    totals: &mut BTreeMap<String, PlayerTotals>,
    detailed_player_ids: &mut BTreeSet<String>,
    record: &DetailedGameRecord,
    program_filter: Option<&str>,
) -> Result<(), PlayerStatisticsBoundaryError> {
    verify_analytics_box_scores(record)?;
    let steals = credited_steals(&record.result);
    let blocks = credited_blocks(&record.result);
    for team in [&record.result.home, &record.result.away] {
        if program_filter.is_none_or(|program_id| team.program_id.as_str() == program_id) {
            for box_score in &team.players {
                if box_score.minutes_seconds > 0 {
                    detailed_player_ids.insert(box_score.player_id.to_string());
                }
            }
            aggregate_team(totals, team, &steals, &blocks)?;
        }
    }
    Ok(())
}

fn splitmix64(mut x: u64) -> u64 {
    x = x.wrapping_add(0x9e37_79b9_7f4a_7c15);
    x = (x ^ (x >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    x = (x ^ (x >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    x ^ (x >> 31)
}

fn hash_str_u64(seed: u64, text: &str) -> u64 {
    let mut h = seed ^ 0xcbf2_9ce4_8422_2325;
    for byte in text.as_bytes() {
        h ^= u64::from(*byte);
        h = h.wrapping_mul(0x0000_0100_0000_01b3);
    }
    splitmix64(h)
}

fn unit_f64(seed: u64) -> f64 {
    ((splitmix64(seed) >> 11) as f64) / ((1_u64 << 53) as f64)
}

fn synthesize_score_only_team_game(
    totals: &mut BTreeMap<String, PlayerTotals>,
    save_seed: u64,
    game_id: &str,
    program_id: &str,
    team_points: u16,
    rotation: &[&Player],
) {
    const BASE_MINUTES: [u64; 9] = [34, 32, 30, 28, 26, 18, 14, 11, 7];
    let game_seed = hash_str_u64(hash_str_u64(save_seed, game_id), program_id);
    let count = rotation.len().min(BASE_MINUTES.len());
    if count == 0 {
        return;
    }

    // Normalize rotation minutes to 200 team minutes (12,000 player-seconds).
    let raw_min_sum: u64 = BASE_MINUTES[..count].iter().sum();
    let mut minutes_secs = vec![0_u64; count];
    let mut assigned_secs = 0_u64;
    for (slot, &base) in minutes_secs.iter_mut().zip(&BASE_MINUTES[..count]) {
        let secs = (base * 12_000) / raw_min_sum.max(1);
        *slot = secs;
        assigned_secs += secs;
    }
    minutes_secs[0] += 12_000_u64.saturating_sub(assigned_secs);

    // Weight scoring shares by player offensive ratings, minutes, and per-game variance.
    let mut score_weights = Vec::with_capacity(count);
    let mut total_score_weight = 0.0_f64;
    for (i, player) in rotation[..count].iter().enumerate() {
        let a = &player.attributes;
        let off = f64::from(a.finishing.value()) * 1.1
            + f64::from(a.midrange.value()) * 0.9
            + f64::from(a.three_point.value()) * 1.15
            + f64::from(a.free_throw.value()) * 0.45
            + f64::from(a.basketball_iq.value()) * 0.35;
        let p_seed = hash_str_u64(game_seed ^ (i as u64), player.id.as_str());
        let variance = 0.68 + unit_f64(p_seed) * 0.68;
        let star_curve = (off / 250.0).powf(2.4);
        let weight = star_curve * (minutes_secs[i] as f64 / 1_800.0) * variance;
        score_weights.push((weight.max(0.05), p_seed));
        total_score_weight += weight.max(0.05);
    }

    // Allocate exact team_points so sum(player_points) == team_points.
    let target_pts = u64::from(team_points);
    let mut player_pts = vec![0_u64; count];
    let mut assigned_pts = 0_u64;
    let mut remainders = Vec::with_capacity(count);
    for (i, &(weight, _)) in score_weights.iter().enumerate() {
        let exact = (target_pts as f64) * (weight / total_score_weight.max(0.001));
        let floor = exact.floor() as u64;
        player_pts[i] = floor;
        assigned_pts += floor;
        remainders.push((exact - floor as f64, i));
    }
    remainders.sort_by(|a, b| b.0.total_cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
    let rem = target_pts.saturating_sub(assigned_pts) as usize;
    for &(_, idx) in remainders.iter().take(rem) {
        player_pts[idx] += 1;
    }

    // Team counting targets (rebounds ~35, assists ~14, steals ~6.5, blocks ~3.8, TO ~12).
    let team_reb = 31 + (splitmix64(game_seed ^ 11) % 11);
    let team_ast = ((target_pts * 55) / 280).clamp(8, 22);
    let team_stl = 4 + (splitmix64(game_seed ^ 19) % 6);
    let team_blk = 2 + (splitmix64(game_seed ^ 29) % 5);
    let team_to = 9 + (splitmix64(game_seed ^ 37) % 7);

    let distribute = |total: u64, weights: &[f64]| -> Vec<u64> {
        let sum: f64 = weights.iter().sum::<f64>().max(0.001);
        let mut out = vec![0_u64; weights.len()];
        let mut used = 0_u64;
        let mut frac = Vec::with_capacity(weights.len());
        for (i, &w) in weights.iter().enumerate() {
            let exact = (total as f64) * (w / sum);
            let fl = exact.floor() as u64;
            out[i] = fl;
            used += fl;
            frac.push((exact - fl as f64, i));
        }
        frac.sort_by(|a, b| b.0.total_cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
        for &(_, idx) in frac.iter().take(total.saturating_sub(used) as usize) {
            out[idx] += 1;
        }
        out
    };

    let mut reb_w = Vec::with_capacity(count);
    let mut ast_w = Vec::with_capacity(count);
    let mut stl_w = Vec::with_capacity(count);
    let mut blk_w = Vec::with_capacity(count);
    let mut to_w = Vec::with_capacity(count);
    for (i, player) in rotation[..count].iter().enumerate() {
        let a = &player.attributes;
        let min_f = minutes_secs[i] as f64 / 1_800.0;
        let p_seed = score_weights[i].1;
        let pos_reb = match player.positions.primary {
            Position::Center => 1.65,
            Position::PowerForward => 1.4,
            Position::SmallForward => 1.05,
            Position::ShootingGuard => 0.72,
            Position::PointGuard => 0.62,
        };
        let pos_ast = match player.positions.primary {
            Position::PointGuard => 1.85,
            Position::ShootingGuard => 1.15,
            Position::SmallForward => 0.9,
            Position::PowerForward => 0.6,
            Position::Center => 0.45,
        };
        let pos_blk = match player.positions.primary {
            Position::Center => 2.2,
            Position::PowerForward => 1.55,
            Position::SmallForward => 0.85,
            Position::ShootingGuard => 0.35,
            Position::PointGuard => 0.2,
        };
        let reb_skill = (f64::from(a.defensive_rebounding.value())
            + f64::from(a.offensive_rebounding.value()))
            / 120.0;
        let ast_skill =
            (f64::from(a.passing.value()) * 1.2 + f64::from(a.ball_handling.value()) * 0.8) / 120.0;
        let stl_skill = (f64::from(a.perimeter_defense.value()) * 1.15
            + f64::from(a.speed.value()) * 0.6
            + f64::from(a.basketball_iq.value()) * 0.45)
            / 130.0;
        let blk_skill = (f64::from(a.interior_defense.value()) * 1.3
            + f64::from(a.athleticism.value()) * 0.7)
            / 120.0;

        reb_w.push(reb_skill.powf(1.8) * pos_reb * min_f * (0.65 + unit_f64(p_seed ^ 101) * 0.7));
        ast_w.push(ast_skill.powf(2.0) * pos_ast * min_f * (0.65 + unit_f64(p_seed ^ 202) * 0.7));
        stl_w.push(stl_skill.powf(2.1) * min_f * (0.55 + unit_f64(p_seed ^ 303) * 0.9));
        blk_w.push(blk_skill.powf(2.2) * pos_blk * min_f * (0.55 + unit_f64(p_seed ^ 404) * 0.9));
        to_w.push((player_pts[i] as f64 + 4.0) * min_f * (0.7 + unit_f64(p_seed ^ 505) * 0.6));
    }

    let rebs = distribute(team_reb, &reb_w);
    let asts = distribute(team_ast, &ast_w);
    let stls = distribute(team_stl, &stl_w);
    let blks = distribute(team_blk, &blk_w);
    let tos = distribute(team_to, &to_w);

    for (i, player) in rotation[..count].iter().enumerate() {
        let a = &player.attributes;
        let p_seed = score_weights[i].1;
        let pts = player_pts[i];
        // Split points into exact FTM, 3PM, and 2PM so 2*2PM + 3*3PM + FTM == pts.
        let ft_share = 0.16 + (f64::from(a.finishing.value()) / 500.0) * 0.12;
        let mut ftm = ((pts as f64 * ft_share).round() as u64).min(pts);
        let after_ft = pts - ftm;
        let three_rate = match player.positions.primary {
            Position::Center => 0.08,
            Position::PowerForward => 0.18,
            _ => 0.32,
        } * (f64::from(a.three_point.value()) / 68.0).clamp(0.3, 1.5);
        let max_threes = after_ft / 3;
        let mut tpm = (((after_ft as f64 * three_rate) / 3.0).round() as u64).min(max_threes);
        let rem_for_twos = after_ft - tpm * 3;
        if rem_for_twos % 2 == 1 {
            if ftm < pts {
                ftm += 1;
            } else if tpm > 0 {
                tpm -= 1;
                ftm += 1;
            }
        }
        let two_pts = pts.saturating_sub(ftm + tpm * 3);
        let twom = two_pts / 2;
        // Adjust ftm by any leftover 1-point parity so exact points always reconcile.
        ftm += pts.saturating_sub(ftm + tpm * 3 + twom * 2);
        let fgm = twom + tpm;

        let three_pct = (0.28 + f64::from(a.three_point.value()) / 550.0).clamp(0.24, 0.46);
        let two_pct = (0.41
            + (f64::from(a.finishing.value()) + f64::from(a.midrange.value())) / 900.0)
            .clamp(0.38, 0.64);
        let ft_pct = (0.58 + f64::from(a.free_throw.value()) / 330.0).clamp(0.55, 0.91);

        let tpa = if tpm > 0 {
            ((tpm as f64 / three_pct).round() as u64).max(tpm)
        } else if unit_f64(p_seed ^ 601) < three_rate {
            1
        } else {
            0
        };
        let twoa = if twom > 0 {
            ((twom as f64 / two_pct).round() as u64).max(twom)
        } else if minutes_secs[i] >= 900 && unit_f64(p_seed ^ 607) < 0.55 {
            1
        } else {
            0
        };
        let fga = (twoa + tpa).max(fgm);
        let fta = if ftm > 0 {
            ((ftm as f64 / ft_pct).round() as u64).max(ftm)
        } else {
            0
        };

        let entry = totals
            .entry(player.id.to_string())
            .or_insert_with(|| PlayerTotals {
                program_id: program_id.to_owned(),
                ..PlayerTotals::default()
            });
        entry.games += 1;
        entry.minutes_seconds += minutes_secs[i];
        entry.points += pts;
        entry.field_goals_made += fgm;
        entry.field_goals_attempted += fga;
        entry.three_pointers_made += tpm;
        entry.three_pointers_attempted += tpa;
        entry.free_throws_made += ftm;
        entry.free_throws_attempted += fta;
        entry.rebounds += rebs[i];
        entry.assists += asts[i];
        entry.steals += stls[i];
        entry.blocks += blks[i];
        entry.turnovers += tos[i];
    }
}

fn select_national_leaderboard_rows(
    rows: Vec<PlayerSeasonStatisticsRow>,
    detailed_player_ids: &BTreeSet<String>,
    minimum_games: u16,
) -> Vec<PlayerSeasonStatisticsRow> {
    let max_games = rows.iter().map(|row| row.games).max().unwrap_or(1);
    let qualifier = u64::from(minimum_games).max(if max_games >= 4 {
        (max_games * 6).div_ceil(10)
    } else {
        1
    });
    let mut keep_ids = BTreeSet::<String>::new();
    for id in detailed_player_ids {
        keep_ids.insert(id.clone());
    }
    let qualified_indices: Vec<usize> = rows
        .iter()
        .enumerate()
        .filter(|(_, row)| row.games >= qualifier)
        .map(|(index, _)| index)
        .collect();
    let pool: Vec<usize> = if qualified_indices.is_empty() {
        (0..rows.len()).collect()
    } else {
        qualified_indices
    };

    let mut add_top = |limit: usize, metric: fn(&PlayerSeasonStatisticsRow) -> f64| {
        let mut sorted = pool.clone();
        sorted.sort_by(|&a, &b| {
            metric(&rows[b])
                .total_cmp(&metric(&rows[a]))
                .then_with(|| rows[a].player_id.cmp(&rows[b].player_id))
        });
        for idx in sorted.into_iter().take(limit) {
            keep_ids.insert(rows[idx].player_id.clone());
        }
    };

    add_top(60, |r| r.points as f64 / r.games.max(1) as f64);
    add_top(35, |r| r.rebounds as f64 / r.games.max(1) as f64);
    add_top(35, |r| r.assists as f64 / r.games.max(1) as f64);
    add_top(35, |r| r.steals as f64 / r.games.max(1) as f64);
    add_top(35, |r| r.blocks as f64 / r.games.max(1) as f64);
    add_top(65, |r| {
        let g = r.games.max(1) as f64;
        (r.points as f64 * 1.15
            + r.rebounds as f64 * 0.72
            + r.assists as f64 * 1.1
            + r.steals as f64 * 1.45
            + r.blocks as f64 * 1.35
            - r.turnovers as f64 * 0.65)
            / g
    });
    add_top(50, |r| {
        let g = r.games.max(1) as f64;
        (r.steals as f64 * 4.2 + r.blocks as f64 * 3.8 + r.rebounds as f64 * 0.85) / g
    });

    let mut selected: Vec<PlayerSeasonStatisticsRow> = rows
        .into_iter()
        .filter(|row| keep_ids.contains(&row.player_id))
        .collect();
    if selected.len() > 380 {
        selected.sort_by(|a, b| {
            let a_det = detailed_player_ids.contains(&a.player_id);
            let b_det = detailed_player_ids.contains(&b.player_id);
            b_det
                .cmp(&a_det)
                .then_with(|| {
                    (b.points as f64 / b.games.max(1) as f64)
                        .total_cmp(&(a.points as f64 / a.games.max(1) as f64))
                })
                .then_with(|| a.player_id.cmp(&b.player_id))
        });
        selected.truncate(380);
    }
    selected
}

fn verify_analytics_box_scores(
    record: &DetailedGameRecord,
) -> Result<(), PlayerStatisticsBoundaryError> {
    let analytics = record
        .analytics
        .players
        .iter()
        .map(|player| (player.player_id.as_str(), &player.box_score))
        .collect::<BTreeMap<_, _>>();
    let result_players = record
        .result
        .home
        .players
        .iter()
        .chain(record.result.away.players.iter())
        .collect::<Vec<_>>();
    if analytics.len() != result_players.len()
        || result_players.iter().any(|box_score| {
            analytics.get(box_score.player_id.as_str()).copied() != Some(*box_score)
        })
    {
        return Err(PlayerStatisticsBoundaryError::Validation);
    }
    Ok(())
}

pub(crate) fn credited_steals(result: &DetailedGameResult) -> BTreeMap<String, u64> {
    let mut defender_by_possession = BTreeMap::new();
    let mut steals = BTreeMap::new();
    for event in &result.events {
        match &event.kind {
            GameEventKind::ActionSelected {
                possession_id,
                primary_defender_id,
                ..
            } => {
                defender_by_possession.insert(*possession_id, primary_defender_id.to_string());
            }
            GameEventKind::Turnover {
                possession_id,
                turnover_type: TurnoverType::Steal,
                ..
            } => {
                if let Some(defender_id) = defender_by_possession.get(possession_id) {
                    *steals.entry(defender_id.clone()).or_insert(0) += 1;
                }
            }
            _ => {}
        }
    }
    steals
}

pub(crate) fn credited_blocks(result: &DetailedGameResult) -> BTreeMap<String, u64> {
    let mut blocks = BTreeMap::new();
    for event in &result.events {
        if let GameEventKind::Shot {
            possession_id,
            primary_defender_id,
            action,
            zone,
            contest,
            expected_points_milli,
            made: false,
            ..
        } = &event.kind
            && is_blocked_miss(
                event.sequence,
                *possession_id,
                *action,
                *zone,
                *contest,
                *expected_points_milli,
            )
        {
            *blocks.entry(primary_defender_id.to_string()).or_insert(0) += 1;
        }
    }
    blocks
}

fn is_blocked_miss(
    sequence: u32,
    possession_id: u16,
    action: OffensiveAction,
    zone: ShotZone,
    contest: u8,
    expected_points_milli: u16,
) -> bool {
    let threshold_permille: i32 = match zone {
        ShotZone::Rim => {
            if contest < 42 {
                0
            } else {
                let interior_bonus = match action {
                    OffensiveAction::PostUp | OffensiveAction::Cut => 65,
                    _ => 0,
                };
                // Strong rim protection lowers expected_points_milli on rim attempts
                // via interior_defense, so difficult contested rim misses produce the
                // bulk of blocks and credit interior defenders naturally.
                (260 + (i32::from(contest) - 50) * 14
                    + (1_100 - i32::from(expected_points_milli)) / 3
                    + interior_bonus)
                    .clamp(40, 750)
            }
        }
        ShotZone::Midrange => {
            if contest < 54 {
                0
            } else {
                (75 + (i32::from(contest) - 54) * 18
                    + (740 - i32::from(expected_points_milli)).max(0) / 4)
                    .clamp(0, 320)
            }
        }
        ShotZone::ThreePoint => {
            if contest < 62 {
                0
            } else {
                (35 + (i32::from(contest) - 62) * 14).clamp(0, 160)
            }
        }
    };
    if threshold_permille <= 0 {
        return false;
    }
    let mut hash = u64::from(sequence).wrapping_mul(0x9e37_79b9_7f4a_7c15)
        ^ (u64::from(possession_id) << 32)
        ^ (u64::from(expected_points_milli) << 16)
        ^ u64::from(contest);
    hash ^= hash >> 30;
    hash = hash.wrapping_mul(0xbf58_476d_1ce4_e5b9);
    hash ^= hash >> 27;
    hash = hash.wrapping_mul(0x94d0_49bb_1331_11eb);
    hash ^= hash >> 31;
    (hash % 1_000) < (threshold_permille as u64)
}

fn aggregate_team(
    totals: &mut BTreeMap<String, PlayerTotals>,
    team: &DetailedTeamBoxScore,
    steals: &BTreeMap<String, u64>,
    blocks: &BTreeMap<String, u64>,
) -> Result<(), PlayerStatisticsBoundaryError> {
    let mut player_ids = BTreeSet::new();
    for box_score in &team.players {
        if !player_ids.insert(box_score.player_id.as_str()) {
            return Err(PlayerStatisticsBoundaryError::Validation);
        }
        apply_box_score(
            totals
                .entry(box_score.player_id.to_string())
                .or_insert_with(|| PlayerTotals {
                    program_id: team.program_id.to_string(),
                    ..PlayerTotals::default()
                }),
            team.program_id.as_str(),
            box_score,
            steals
                .get(box_score.player_id.as_str())
                .copied()
                .unwrap_or(0),
            blocks
                .get(box_score.player_id.as_str())
                .copied()
                .unwrap_or(0),
        )?;
    }
    Ok(())
}

fn apply_box_score(
    totals: &mut PlayerTotals,
    program_id: &str,
    box_score: &PlayerGameBoxScore,
    steals: u64,
    blocks: u64,
) -> Result<(), PlayerStatisticsBoundaryError> {
    if totals.program_id != program_id {
        return Err(PlayerStatisticsBoundaryError::Validation);
    }
    if box_score.minutes_seconds > 0 {
        totals.games += 1;
    }
    totals.minutes_seconds += u64::from(box_score.minutes_seconds);
    totals.points += u64::from(box_score.points);
    totals.field_goals_made += u64::from(box_score.field_goals_made);
    totals.field_goals_attempted += u64::from(box_score.field_goals_attempted);
    totals.three_pointers_made += u64::from(box_score.three_pointers_made);
    totals.three_pointers_attempted += u64::from(box_score.three_pointers_attempted);
    totals.free_throws_made += u64::from(box_score.free_throws_made);
    totals.free_throws_attempted += u64::from(box_score.free_throws_attempted);
    totals.rebounds +=
        u64::from(box_score.offensive_rebounds) + u64::from(box_score.defensive_rebounds);
    totals.assists += u64::from(box_score.assists);
    totals.steals += steals;
    totals.blocks += blocks;
    totals.turnovers += u64::from(box_score.turnovers);
    Ok(())
}

const fn position_label(position: Position) -> &'static str {
    match position {
        Position::PointGuard => "PG",
        Position::ShootingGuard => "SG",
        Position::SmallForward => "SF",
        Position::PowerForward => "PF",
        Position::Center => "C",
    }
}

#[cfg(test)]
mod tests {
    use sim_core::{build_postgame_analytics, simulate_detailed_game};
    use sim_models::{PlayerGameBoxScore, PlayerId};
    use tempfile::tempdir;

    use super::{
        LoadPlayerSeasonStatisticsRequest, PlayerStatisticsBoundaryError, PlayerStatisticsCommand,
        PlayerStatisticsScope, PlayerTotals, apply_box_score, credited_blocks, credited_steals,
        execute,
    };

    fn box_score(minutes_seconds: u32) -> PlayerGameBoxScore {
        PlayerGameBoxScore {
            player_id: PlayerId::new("ply_00000001").expect("player id"),
            minutes_seconds,
            points: 19,
            field_goals_made: 7,
            field_goals_attempted: 13,
            three_pointers_made: 3,
            three_pointers_attempted: 6,
            free_throws_made: 2,
            free_throws_attempted: 3,
            offensive_rebounds: 2,
            defensive_rebounds: 5,
            assists: 4,
            turnovers: 2,
            personal_fouls: 1,
            final_fatigue: 24,
        }
    }

    #[test]
    fn aggregates_persisted_box_totals_with_credited_steals_and_blocks() {
        let mut totals = PlayerTotals {
            program_id: "prg_00000001".to_owned(),
            ..PlayerTotals::default()
        };
        apply_box_score(&mut totals, "prg_00000001", &box_score(1_875), 2, 1).expect("first box");
        apply_box_score(&mut totals, "prg_00000001", &box_score(0), 0, 0).expect("did not play");

        assert_eq!(totals.games, 1);
        assert_eq!(totals.minutes_seconds, 1_875);
        assert_eq!(totals.points, 38);
        assert_eq!(totals.rebounds, 14);
        assert_eq!(totals.assists, 8);
        assert_eq!(totals.steals, 2);
        assert_eq!(totals.blocks, 1);
        assert_eq!(totals.turnovers, 4);
        assert_eq!(totals.field_goals_made, 14);
        assert_eq!(totals.field_goals_attempted, 26);
    }

    #[test]
    fn credited_blocks_and_steals_produce_realistic_deterministic_game_totals() {
        let directory = tempdir().expect("temporary directory");
        let database = directory
            .path()
            .join("statistics-blocks-calibration.sqlite");
        let mut store = sim_world::SaveStore::open(&database).expect("store");
        store
            .create_generated_world(97, 2026)
            .expect("generated save");
        let save = store
            .load_authoritative_save_snapshot()
            .expect("authoritative save");
        let season = store
            .load_season_snapshot()
            .expect("season")
            .expect("season exists");
        let position_by_player = save
            .basketball
            .players
            .iter()
            .map(|p| (p.id.as_str(), p.positions.primary))
            .collect::<std::collections::HashMap<_, _>>();
        let mut total_blocks = 0_u64;
        let mut frontcourt_blocks = 0_u64;
        let mut total_steals = 0_u64;
        let sample_games = 16usize.min(season.schedule.games.len());
        for scheduled in season.schedule.games.iter().take(sample_games) {
            let input = crate::live_game::build_authoritative_game_input(&save, scheduled)
                .expect("detailed input");
            let result = simulate_detailed_game(&input).expect("detailed result");
            let blocks = credited_blocks(&result);
            assert_eq!(
                blocks,
                credited_blocks(&result),
                "blocks must be deterministic"
            );
            let steals = credited_steals(&result);
            for (player_id, count) in &blocks {
                total_blocks += *count;
                if matches!(
                    position_by_player.get(player_id.as_str()),
                    Some(
                        sim_models::Position::PowerForward
                            | sim_models::Position::Center
                            | sim_models::Position::SmallForward
                    )
                ) {
                    frontcourt_blocks += *count;
                }
            }
            total_steals += steals.values().sum::<u64>();
        }
        let team_games = (sample_games * 2) as f64;
        let blocks_per_team = total_blocks as f64 / team_games;
        let steals_per_team = total_steals as f64 / team_games;
        let frontcourt_share = if total_blocks > 0 {
            100.0 * frontcourt_blocks as f64 / total_blocks as f64
        } else {
            0.0
        };
        eprintln!(
            "Calibration ({sample_games} games / {team_games:.0} team-games): blocks/team={blocks_per_team:.2}, steals/team={steals_per_team:.2}, SF/PF/C block share={frontcourt_share:.1}%"
        );
        assert!(
            (2.8..=4.8).contains(&blocks_per_team),
            "expected realistic NCAA blocks per team (2.8-4.8), got {blocks_per_team:.2}"
        );
        assert!(
            steals_per_team >= 3.0,
            "expected realistic steals per team, got {steals_per_team:.2}"
        );

        // Verify GetGameAnalytics and LoadPlayerSeasonStatistics both expose matching steals & blocks.
        let scheduled = season.schedule.games[0].clone();
        if scheduled.day > 0 {
            store
                .advance_season_days(scheduled.day)
                .expect("advance to first game");
        }
        let save_at_game = store
            .load_authoritative_save_snapshot()
            .expect("authoritative save at game");
        let season_at_game = store
            .load_season_snapshot()
            .expect("season at game")
            .expect("season exists");
        let input = crate::live_game::build_authoritative_game_input(&save_at_game, &scheduled)
            .expect("detailed input");
        let result = simulate_detailed_game(&input).expect("detailed result");
        let expected_steals = credited_steals(&result);
        let expected_blocks = credited_blocks(&result);
        let analytics = build_postgame_analytics(&input, &result).expect("analytics");
        store
            .persist_detailed_game(season_at_game.revision, input, result, analytics)
            .expect("persist detailed game");
        drop(store);

        let analytics_view = crate::live_game::execute_test_command(
            "get-game-analytics",
            serde_json::json!({
                "contractVersion": 1,
                "requestId": "analytics-steals-blocks-check",
                "gameId": scheduled.id,
                "playByPlayOffset": 0,
                "playByPlayLimit": 20,
            }),
            &database,
        )
        .expect("game analytics");
        for side in ["home", "away"] {
            let players = analytics_view["analytics"][side]["players"]
                .as_array()
                .expect("box score players");
            for row in players {
                let player_id = row["playerId"].as_str().expect("player id");
                assert_eq!(
                    row["steals"].as_u64(),
                    Some(expected_steals.get(player_id).copied().unwrap_or(0))
                );
                assert_eq!(
                    row["blocks"].as_u64(),
                    Some(expected_blocks.get(player_id).copied().unwrap_or(0))
                );
            }
        }
    }

    #[test]
    fn current_scope_returns_an_empty_authoritative_dataset_without_game_rows() {
        let directory = tempdir().expect("temporary directory");
        let database = directory.path().join("statistics.sqlite");
        let mut store = sim_world::SaveStore::open(&database).expect("store");
        store
            .create_generated_world(81, 2026)
            .expect("generated save");
        drop(store);

        let result = execute(
            PlayerStatisticsCommand::LoadPlayerSeasonStatistics {
                contract_version: 1,
                request: LoadPlayerSeasonStatisticsRequest {
                    contract_version: 1,
                    request_id: "statistics-current-test".to_owned(),
                    season: 2026,
                    scope: PlayerStatisticsScope::Current,
                    minimum_games: 1,
                    program_id: Some("prg_00000001".to_owned()),
                },
            },
            &database,
        )
        .expect("statistics view");

        assert_eq!(result["statistics"]["players"], serde_json::json!([]));
        assert_eq!(result["statistics"]["scope"], "current");
        assert_eq!(result["statistics"]["season"], 2026);
        assert_eq!(
            result["statistics"]["provenance"]["authority"],
            "basketball"
        );
    }

    #[test]
    fn reads_persisted_detailed_results_and_analytics_into_player_totals() {
        let directory = tempdir().expect("temporary directory");
        let database = directory.path().join("statistics-detailed.sqlite");
        let mut store = sim_world::SaveStore::open(&database).expect("store");
        store
            .create_generated_world(83, 2026)
            .expect("generated save");
        let initial_season = store
            .load_season_snapshot()
            .expect("season")
            .expect("season exists");
        let scheduled = initial_season.schedule.games[0].clone();
        if scheduled.day > 0 {
            store
                .advance_season_days(scheduled.day)
                .expect("advance to scheduled game");
        }
        let save = store
            .load_authoritative_save_snapshot()
            .expect("authoritative save");
        let season = store
            .load_season_snapshot()
            .expect("season")
            .expect("season exists");
        let input = crate::live_game::build_authoritative_game_input(&save, &scheduled)
            .expect("detailed input");
        let result = simulate_detailed_game(&input).expect("detailed result");
        let analytics = build_postgame_analytics(&input, &result).expect("analytics");
        let home_program_id = result.home.program_id.to_string();
        let expected_points = result
            .home
            .players
            .iter()
            .filter(|player| player.minutes_seconds > 0)
            .map(|player| u64::from(player.points))
            .sum::<u64>();
        store
            .persist_detailed_game(season.revision, input, result, analytics)
            .expect("persist detailed game");
        drop(store);

        let loaded = execute(
            PlayerStatisticsCommand::LoadPlayerSeasonStatistics {
                contract_version: 1,
                request: LoadPlayerSeasonStatisticsRequest {
                    contract_version: 1,
                    request_id: "statistics-detailed-test".to_owned(),
                    season: 2026,
                    scope: PlayerStatisticsScope::Current,
                    minimum_games: 1,
                    program_id: Some(home_program_id.clone()),
                },
            },
            &database,
        )
        .expect("statistics view");
        let rows = loaded["statistics"]["players"]
            .as_array()
            .expect("player rows");
        assert!(!rows.is_empty());
        assert_eq!(
            rows.iter()
                .map(|row| row["points"].as_u64().expect("points"))
                .sum::<u64>(),
            expected_points
        );
        assert!(
            rows.iter()
                .all(|row| row["games"] == 1 && row["program"]["programId"] == home_program_id)
        );
    }

    #[test]
    fn scope_and_program_mismatches_fail_without_fallback_rows() {
        let directory = tempdir().expect("temporary directory");
        let database = directory.path().join("statistics-mismatch.sqlite");
        let mut store = sim_world::SaveStore::open(&database).expect("store");
        store
            .create_generated_world(82, 2026)
            .expect("generated save");
        drop(store);

        for (scope, season, program_id) in [
            (PlayerStatisticsScope::Archived, 2026, None),
            (
                PlayerStatisticsScope::Current,
                2026,
                Some("prg_missing".to_owned()),
            ),
        ] {
            let result = execute(
                PlayerStatisticsCommand::LoadPlayerSeasonStatistics {
                    contract_version: 1,
                    request: LoadPlayerSeasonStatisticsRequest {
                        contract_version: 1,
                        request_id: "statistics-mismatch-test".to_owned(),
                        season,
                        scope,
                        minimum_games: 1,
                        program_id,
                    },
                },
                &database,
            );
            assert!(matches!(
                result,
                Err(PlayerStatisticsBoundaryError::NotFound)
            ));
        }
    }

    #[test]
    fn score_only_synthesis_reconciles_team_points_and_leaderboard_keeps_all_categories() {
        use super::{
            BTreeMap, BTreeSet, HashMap, Player, PlayerSeasonStatisticsRow, ProgramIdentityView,
            select_national_leaderboard_rows, synthesize_score_only_team_game,
        };
        let directory = tempdir().expect("temporary directory");
        let database = directory.path().join("statistics-synth.sqlite");
        let mut store = sim_world::SaveStore::open(&database).expect("store");
        store
            .create_generated_world(91, 2026)
            .expect("generated save");
        let (save, _season) = store
            .load_authoritative_save_and_season()
            .expect("load authoritative save");
        let players_by_id = save
            .basketball
            .players
            .iter()
            .map(|p| (p.id.as_str(), p))
            .collect::<HashMap<_, _>>();
        let roster = &save.basketball.rosters[0];
        let rotation: Vec<&Player> = roster
            .player_ids
            .iter()
            .filter_map(|id| players_by_id.get(id.as_str()).copied())
            .take(9)
            .collect();

        let mut totals = BTreeMap::new();
        synthesize_score_only_team_game(
            &mut totals,
            0x1234_5678,
            "gm_0001",
            roster.program_id.as_str(),
            84,
            &rotation,
        );
        let sum_pts: u64 = totals.values().map(|t| t.points).sum();
        let sum_secs: u64 = totals.values().map(|t| t.minutes_seconds).sum();
        assert_eq!(sum_pts, 84);
        assert_eq!(sum_secs, 12_000);
        for t in totals.values() {
            let twom = t.field_goals_made - t.three_pointers_made;
            assert_eq!(
                twom * 2 + t.three_pointers_made * 3 + t.free_throws_made,
                t.points
            );
            assert!(t.field_goals_attempted >= t.field_goals_made);
            assert!(t.three_pointers_attempted >= t.three_pointers_made);
            assert!(t.free_throws_attempted >= t.free_throws_made);
        }

        // Verify national leaderboard cap preserves protected players and category leaders across programs.
        let mut many_rows = Vec::new();
        for idx in 0..500_u64 {
            let program_id = format!("prg_{:03}", idx % 50);
            many_rows.push(PlayerSeasonStatisticsRow {
                assists: if idx == 495 { 120 } else { 10 },
                blocks: if idx == 496 { 55 } else { 2 },
                field_goals_attempted: 100,
                field_goals_made: 50,
                free_throws_attempted: 20,
                free_throws_made: 15,
                games: 10,
                minutes: 250.0,
                player_id: format!("ply_{idx:04}"),
                player_name: format!("Player {idx}"),
                points: if idx == 497 { 290 } else { 80 + (idx % 40) },
                position: "PG",
                program: ProgramIdentityView {
                    display_name: format!("School {}", idx % 50),
                    program_id,
                    short_name: format!("S{}", idx % 50),
                },
                rebounds: if idx == 498 { 140 } else { 30 },
                steals: if idx == 499 { 45 } else { 5 },
                three_pointers_attempted: 20,
                three_pointers_made: 8,
                turnovers: 15,
            });
        }
        let mut protected = BTreeSet::new();
        protected.insert("ply_0000".to_owned());
        let selected = select_national_leaderboard_rows(many_rows, &protected, 1);
        assert!(selected.len() <= 380);
        let ids: BTreeSet<&str> = selected.iter().map(|r| r.player_id.as_str()).collect();
        for expected in [
            "ply_0000", "ply_0495", "ply_0496", "ply_0497", "ply_0498", "ply_0499",
        ] {
            assert!(ids.contains(expected), "missing expected leader {expected}");
        }
    }
}
