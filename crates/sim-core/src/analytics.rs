use std::collections::BTreeMap;

use sim_models::{
    ANALYTICS_PACKAGE_VERSION, ANALYTICS_SCHEMA_VERSION, DetailedGameInput, DetailedGameResult,
    DetailedTeamBoxScore, GameEvent, GameEventKind, GameRecap, LineupStatistics, PlayByPlayEntry,
    PlayerAdvancedMetrics, PlayerGameBoxScore, PlayerId, PostgameAnalyticsPackage, ProgramId,
    ShotChartFilter, ShotChartPoint, TeamAdvancedMetrics,
};
use thiserror::Error;

use crate::{DetailedSimulationError, reconcile_detailed_game};

#[derive(Debug, Error)]
pub enum AnalyticsError {
    #[error(transparent)]
    Simulation(#[from] DetailedSimulationError),
    #[error(transparent)]
    Serialization(#[from] serde_json::Error),
    #[error("postgame analytics do not reconcile: {0}")]
    Reconciliation(String),
}

pub fn build_postgame_analytics(
    input: &DetailedGameInput,
    result: &DetailedGameResult,
) -> Result<PostgameAnalyticsPackage, AnalyticsError> {
    reconcile_detailed_game(input, result)?;
    let home_totals = TeamTotals::from_box(&result.home);
    let away_totals = TeamTotals::from_box(&result.away);
    let home_metrics = team_metrics(
        &result.home,
        &home_totals,
        &away_totals,
        result.away.points,
        result.away.possessions,
    );
    let away_metrics = team_metrics(
        &result.away,
        &away_totals,
        &home_totals,
        result.home.points,
        result.home.possessions,
    );
    let derived = derive_event_analytics(input, result);
    let players = result
        .home
        .players
        .iter()
        .chain(&result.away.players)
        .map(|box_score| player_metrics(box_score, derived.plus_minus[&box_score.player_id]))
        .collect::<Vec<_>>();
    let recap = build_recap(result, &derived.score_progression);
    let mut summary_counts = BTreeMap::new();
    summary_counts.insert(
        "fieldGoalAttempts".to_owned(),
        u32::from(home_totals.field_goals_attempted + away_totals.field_goals_attempted),
    );
    summary_counts.insert(
        "fieldGoalsMade".to_owned(),
        u32::from(home_totals.field_goals_made + away_totals.field_goals_made),
    );
    summary_counts.insert(
        "threePointAttempts".to_owned(),
        u32::from(home_totals.three_pointers_attempted + away_totals.three_pointers_attempted),
    );
    summary_counts.insert(
        "freeThrowAttempts".to_owned(),
        u32::from(home_totals.free_throws_attempted + away_totals.free_throws_attempted),
    );
    summary_counts.insert(
        "turnovers".to_owned(),
        u32::from(home_totals.turnovers + away_totals.turnovers),
    );
    summary_counts.insert(
        "possessions".to_owned(),
        u32::from(result.home.possessions + result.away.possessions),
    );
    let mut package = PostgameAnalyticsPackage {
        schema_version: ANALYTICS_SCHEMA_VERSION,
        package_version: ANALYTICS_PACKAGE_VERSION.to_owned(),
        game_digest: result.authoritative_digest.clone(),
        teams: [home_metrics, away_metrics],
        players,
        shot_chart: derived.shots,
        lineup_statistics: derived.lineups.into_values().collect(),
        play_by_play: result.events.iter().map(play_by_play_entry).collect(),
        recap,
        summary_counts,
        package_digest: String::new(),
    };
    package.package_digest = postgame_analytics_digest(&package)?;
    validate_postgame_analytics(result, &package)?;
    Ok(package)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct AnalyticsDigest<'a> {
    schema_version: u16,
    package_version: &'a str,
    game_digest: &'a str,
    teams: &'a [TeamAdvancedMetrics; 2],
    players: &'a [PlayerAdvancedMetrics],
    shot_chart: &'a [ShotChartPoint],
    lineup_statistics: &'a [LineupStatistics],
    play_by_play: &'a [PlayByPlayEntry],
    recap: &'a GameRecap,
    summary_counts: &'a BTreeMap<String, u32>,
}

pub fn postgame_analytics_digest(
    package: &PostgameAnalyticsPackage,
) -> Result<String, serde_json::Error> {
    let canonical = AnalyticsDigest {
        schema_version: package.schema_version,
        package_version: &package.package_version,
        game_digest: &package.game_digest,
        teams: &package.teams,
        players: &package.players,
        shot_chart: &package.shot_chart,
        lineup_statistics: &package.lineup_statistics,
        play_by_play: &package.play_by_play,
        recap: &package.recap,
        summary_counts: &package.summary_counts,
    };
    Ok(blake3::hash(&serde_json::to_vec(&canonical)?)
        .to_hex()
        .to_string())
}

pub fn verify_postgame_analytics_digest(package: &PostgameAnalyticsPackage) -> bool {
    postgame_analytics_digest(package).is_ok_and(|digest| digest == package.package_digest)
}

pub fn filter_shot_chart(
    shots: &[ShotChartPoint],
    filter: &ShotChartFilter,
) -> Vec<ShotChartPoint> {
    shots
        .iter()
        .filter(|shot| {
            filter
                .team_id
                .as_ref()
                .is_none_or(|team_id| &shot.team_id == team_id)
                && filter
                    .player_id
                    .as_ref()
                    .is_none_or(|player_id| &shot.player_id == player_id)
                && filter.action.is_none_or(|action| shot.action == action)
                && filter.zone.is_none_or(|zone| shot.zone == zone)
                && filter.made.is_none_or(|made| shot.made == made)
                && filter
                    .lineup_contains
                    .iter()
                    .all(|player_id| shot.lineup.contains(player_id))
        })
        .cloned()
        .collect()
}

fn validate_postgame_analytics(
    result: &DetailedGameResult,
    package: &PostgameAnalyticsPackage,
) -> Result<(), AnalyticsError> {
    let players = result
        .home
        .players
        .iter()
        .chain(&result.away.players)
        .collect::<Vec<_>>();
    let attempted = players
        .iter()
        .map(|player| usize::from(player.field_goals_attempted))
        .sum::<usize>();
    let made = players
        .iter()
        .map(|player| usize::from(player.field_goals_made))
        .sum::<usize>();
    if package.schema_version != ANALYTICS_SCHEMA_VERSION
        || package.package_version != ANALYTICS_PACKAGE_VERSION
        || package.game_digest != result.authoritative_digest
        || package.shot_chart.len() != attempted
        || package.shot_chart.iter().filter(|shot| shot.made).count() != made
        || package.play_by_play.len() != result.events.len()
        || !verify_postgame_analytics_digest(package)
    {
        return Err(AnalyticsError::Reconciliation(
            "package envelope, shots, or play-by-play disagree with the game".to_owned(),
        ));
    }
    for player in players {
        let player_shots = filter_shot_chart(
            &package.shot_chart,
            &ShotChartFilter {
                player_id: Some(player.player_id.clone()),
                ..ShotChartFilter::default()
            },
        );
        if player_shots.len() != usize::from(player.field_goals_attempted)
            || player_shots.iter().filter(|shot| shot.made).count()
                != usize::from(player.field_goals_made)
        {
            return Err(AnalyticsError::Reconciliation(format!(
                "shot chart does not reconcile for {}",
                player.player_id
            )));
        }
    }
    Ok(())
}

#[derive(Default)]
struct TeamTotals {
    field_goals_made: u16,
    field_goals_attempted: u16,
    three_pointers_made: u16,
    three_pointers_attempted: u16,
    free_throws_attempted: u16,
    offensive_rebounds: u16,
    defensive_rebounds: u16,
    assists: u16,
    turnovers: u16,
}

impl TeamTotals {
    fn from_box(team: &DetailedTeamBoxScore) -> Self {
        let mut totals = Self::default();
        for player in &team.players {
            totals.field_goals_made += player.field_goals_made;
            totals.field_goals_attempted += player.field_goals_attempted;
            totals.three_pointers_made += player.three_pointers_made;
            totals.three_pointers_attempted += player.three_pointers_attempted;
            totals.free_throws_attempted += player.free_throws_attempted;
            totals.offensive_rebounds += player.offensive_rebounds;
            totals.defensive_rebounds += player.defensive_rebounds;
            totals.assists += player.assists;
            totals.turnovers += player.turnovers;
        }
        totals
    }
}

fn team_metrics(
    team: &DetailedTeamBoxScore,
    totals: &TeamTotals,
    opponent: &TeamTotals,
    opponent_points: u16,
    opponent_possessions: u16,
) -> TeamAdvancedMetrics {
    let offensive_rating_milli = ratio_u32(
        u32::from(team.points) * 100_000,
        u32::from(team.possessions),
    );
    let defensive_rating_milli = ratio_u32(
        u32::from(opponent_points) * 100_000,
        u32::from(opponent_possessions),
    );
    TeamAdvancedMetrics {
        program_id: team.program_id.clone(),
        possessions: team.possessions,
        offensive_rating_milli,
        defensive_rating_milli,
        net_rating_milli: offensive_rating_milli as i32 - defensive_rating_milli as i32,
        effective_field_goal_permille: ratio_u16(
            u32::from(2 * totals.field_goals_made + totals.three_pointers_made) * 500,
            u32::from(totals.field_goals_attempted),
        ),
        true_shooting_permille: ratio_u16(
            u32::from(team.points) * 500_000,
            u32::from(totals.field_goals_attempted) * 1_000
                + u32::from(totals.free_throws_attempted) * 440,
        ),
        turnover_rate_permille: ratio_u16(
            u32::from(totals.turnovers) * 1_000,
            u32::from(team.possessions),
        ),
        offensive_rebound_rate_permille: ratio_u16(
            u32::from(totals.offensive_rebounds) * 1_000,
            u32::from(totals.offensive_rebounds + opponent.defensive_rebounds),
        ),
        free_throw_rate_permille: ratio_u16(
            u32::from(totals.free_throws_attempted) * 1_000,
            u32::from(totals.field_goals_attempted),
        ),
        assist_rate_permille: ratio_u16(
            u32::from(totals.assists) * 1_000,
            u32::from(totals.field_goals_made),
        ),
    }
}

fn player_metrics(box_score: &PlayerGameBoxScore, plus_minus: i16) -> PlayerAdvancedMetrics {
    PlayerAdvancedMetrics {
        player_id: box_score.player_id.clone(),
        effective_field_goal_permille: ratio_u16(
            u32::from(2 * box_score.field_goals_made + box_score.three_pointers_made) * 500,
            u32::from(box_score.field_goals_attempted),
        ),
        true_shooting_permille: ratio_u16(
            u32::from(box_score.points) * 500_000,
            u32::from(box_score.field_goals_attempted) * 1_000
                + u32::from(box_score.free_throws_attempted) * 440,
        ),
        assist_turnover_ratio_milli: u32::from(box_score.assists) * 1_000
            / u32::from(box_score.turnovers.max(1)),
        box_score: box_score.clone(),
        plus_minus,
    }
}

fn ratio_u16(numerator: u32, denominator: u32) -> u16 {
    numerator
        .checked_div(denominator)
        .unwrap_or(0)
        .min(u32::from(u16::MAX)) as u16
}

fn ratio_u32(numerator: u32, denominator: u32) -> u32 {
    numerator.checked_div(denominator).unwrap_or(0)
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
struct LineupKey {
    team_id: ProgramId,
    players: [PlayerId; 5],
}

struct DerivedAnalytics {
    shots: Vec<ShotChartPoint>,
    lineups: BTreeMap<LineupKey, LineupStatistics>,
    plus_minus: BTreeMap<PlayerId, i16>,
    score_progression: Vec<(u16, u16)>,
}

fn derive_event_analytics(
    input: &DetailedGameInput,
    result: &DetailedGameResult,
) -> DerivedAnalytics {
    let mut lineups = BTreeMap::new();
    let mut plus_minus = input
        .home
        .players
        .iter()
        .chain(&input.away.players)
        .map(|player| (player.id.clone(), 0_i16))
        .collect::<BTreeMap<_, _>>();
    let mut home_lineup = input.home.starters.clone();
    let mut away_lineup = input.away.starters.clone();
    let mut current_home_key = lineup_key(&input.home.program_id, &home_lineup);
    let mut current_away_key = lineup_key(&input.away.program_id, &away_lineup);
    let mut home_score = 0_u16;
    let mut away_score = 0_u16;
    let mut score_progression = Vec::new();
    let mut shots = Vec::new();
    for event in &result.events {
        match &event.kind {
            GameEventKind::PossessionStarted {
                offense_id,
                offense_lineup,
                defense_lineup,
                duration_seconds,
                ..
            } => {
                if offense_id == &input.home.program_id {
                    home_lineup = offense_lineup.clone();
                    away_lineup = defense_lineup.clone();
                } else {
                    away_lineup = offense_lineup.clone();
                    home_lineup = defense_lineup.clone();
                }
                current_home_key = lineup_key(&input.home.program_id, &home_lineup);
                current_away_key = lineup_key(&input.away.program_id, &away_lineup);
                lineup_entry(&mut lineups, &current_home_key, *duration_seconds);
                lineup_entry(&mut lineups, &current_away_key, *duration_seconds);
                if offense_id == &input.home.program_id {
                    lineups
                        .get_mut(&current_home_key)
                        .expect("home lineup")
                        .offensive_possessions += 1;
                    lineups
                        .get_mut(&current_away_key)
                        .expect("away lineup")
                        .defensive_possessions += 1;
                } else {
                    lineups
                        .get_mut(&current_away_key)
                        .expect("away lineup")
                        .offensive_possessions += 1;
                    lineups
                        .get_mut(&current_home_key)
                        .expect("home lineup")
                        .defensive_possessions += 1;
                }
            }
            GameEventKind::Shot {
                possession_id,
                team_id,
                player_id,
                action,
                zone,
                x_tenths,
                y_tenths,
                made,
                points,
                ..
            } => {
                let (offense_key, defense_key, lineup) = if team_id == &input.home.program_id {
                    (&current_home_key, &current_away_key, home_lineup.clone())
                } else {
                    (&current_away_key, &current_home_key, away_lineup.clone())
                };
                let offense_stats = lineups.get_mut(offense_key).expect("offense lineup");
                offense_stats.field_goals_attempted += 1;
                if *made {
                    offense_stats.field_goals_made += 1;
                    apply_points(
                        input,
                        team_id,
                        u16::from(*points),
                        offense_key,
                        defense_key,
                        &mut lineups,
                        &mut plus_minus,
                        &mut home_score,
                        &mut away_score,
                        &mut score_progression,
                    );
                }
                shots.push(ShotChartPoint {
                    event_sequence: event.sequence,
                    possession_id: *possession_id,
                    team_id: team_id.clone(),
                    player_id: player_id.clone(),
                    action: *action,
                    zone: *zone,
                    x_tenths: *x_tenths,
                    y_tenths: *y_tenths,
                    made: *made,
                    points: *points,
                    lineup,
                });
            }
            GameEventKind::FreeThrow { team_id, made, .. } if *made => {
                let (offense_key, defense_key) = if team_id == &input.home.program_id {
                    (&current_home_key, &current_away_key)
                } else {
                    (&current_away_key, &current_home_key)
                };
                apply_points(
                    input,
                    team_id,
                    1,
                    offense_key,
                    defense_key,
                    &mut lineups,
                    &mut plus_minus,
                    &mut home_score,
                    &mut away_score,
                    &mut score_progression,
                );
            }
            _ => {}
        }
    }
    DerivedAnalytics {
        shots,
        lineups,
        plus_minus,
        score_progression,
    }
}

fn lineup_key(team_id: &ProgramId, lineup: &[PlayerId; 5]) -> LineupKey {
    let mut players = lineup.clone();
    players.sort();
    LineupKey {
        team_id: team_id.clone(),
        players,
    }
}

fn lineup_entry<'a>(
    lineups: &'a mut BTreeMap<LineupKey, LineupStatistics>,
    key: &LineupKey,
    seconds: u16,
) -> &'a mut LineupStatistics {
    let entry = lineups
        .entry(key.clone())
        .or_insert_with(|| LineupStatistics {
            team_id: key.team_id.clone(),
            player_ids: key.players.clone(),
            seconds: 0,
            offensive_possessions: 0,
            defensive_possessions: 0,
            points_for: 0,
            points_against: 0,
            field_goals_attempted: 0,
            field_goals_made: 0,
        });
    entry.seconds += u32::from(seconds);
    entry
}

#[allow(clippy::too_many_arguments)]
fn apply_points(
    input: &DetailedGameInput,
    team_id: &ProgramId,
    points: u16,
    offense_key: &LineupKey,
    defense_key: &LineupKey,
    lineups: &mut BTreeMap<LineupKey, LineupStatistics>,
    plus_minus: &mut BTreeMap<PlayerId, i16>,
    home_score: &mut u16,
    away_score: &mut u16,
    score_progression: &mut Vec<(u16, u16)>,
) {
    lineups
        .get_mut(offense_key)
        .expect("scoring lineup")
        .points_for += points;
    lineups
        .get_mut(defense_key)
        .expect("defending lineup")
        .points_against += points;
    for player_id in &offense_key.players {
        *plus_minus.get_mut(player_id).expect("offense plus-minus") += points as i16;
    }
    for player_id in &defense_key.players {
        *plus_minus.get_mut(player_id).expect("defense plus-minus") -= points as i16;
    }
    if team_id == &input.home.program_id {
        *home_score += points;
    } else {
        *away_score += points;
    }
    score_progression.push((*home_score, *away_score));
}

fn build_recap(result: &DetailedGameResult, progression: &[(u16, u16)]) -> GameRecap {
    let mut last_leader = 0_i8;
    let mut lead_changes = 0_u16;
    let mut largest_home_lead = 0_i16;
    let mut largest_away_lead = 0_i16;
    for (home, away) in progression {
        let lead = *home as i16 - *away as i16;
        largest_home_lead = largest_home_lead.max(lead);
        largest_away_lead = largest_away_lead.max(-lead);
        let leader = lead.signum() as i8;
        if leader != 0 {
            if last_leader != 0 && leader != last_leader {
                lead_changes += 1;
            }
            last_leader = leader;
        }
    }
    let top_scorer = result
        .home
        .players
        .iter()
        .chain(&result.away.players)
        .min_by(|left, right| {
            right
                .points
                .cmp(&left.points)
                .then_with(|| left.player_id.cmp(&right.player_id))
        })
        .expect("validated game roster");
    GameRecap {
        winner_id: if result.home.points > result.away.points {
            result.home.program_id.clone()
        } else {
            result.away.program_id.clone()
        },
        home_score: result.home.points,
        away_score: result.away.points,
        overtime_periods: result.overtime_periods,
        lead_changes,
        largest_home_lead,
        largest_away_lead,
        top_scorer_id: top_scorer.player_id.clone(),
        top_scorer_points: top_scorer.points,
    }
}

fn play_by_play_entry(event: &GameEvent) -> PlayByPlayEntry {
    let description = match &event.kind {
        GameEventKind::PeriodStarted { overtime } => {
            if *overtime {
                format!("Overtime period {} started.", event.period)
            } else {
                format!("Period {} started.", event.period)
            }
        }
        GameEventKind::PossessionStarted { offense_id, .. } => {
            format!("{offense_id} began a possession.")
        }
        GameEventKind::ActionSelected {
            primary_actor_id,
            action,
            ..
        } => format!("{primary_actor_id} initiated {action:?}."),
        GameEventKind::Turnover {
            player_id,
            turnover_type,
            ..
        } => format!("{player_id} committed a {turnover_type:?} turnover."),
        GameEventKind::Foul {
            player_id,
            shooting,
            ..
        } => format!(
            "{player_id} committed a {}foul.",
            if *shooting { "shooting " } else { "" }
        ),
        GameEventKind::FreeThrow {
            player_id,
            attempt,
            attempts,
            made,
            ..
        } => format!(
            "{player_id} {} free throw {attempt} of {attempts}.",
            if *made { "made" } else { "missed" }
        ),
        GameEventKind::Shot {
            player_id,
            zone,
            made,
            points,
            ..
        } => format!(
            "{player_id} {} a {points}-point {zone:?} shot.",
            if *made { "made" } else { "missed" }
        ),
        GameEventKind::Rebound {
            player_id,
            offensive,
            ..
        } => format!(
            "{player_id} secured an {} rebound.",
            if *offensive { "offensive" } else { "defensive" }
        ),
        GameEventKind::Substitution {
            player_out_id,
            player_in_id,
            ..
        } => format!("{player_in_id} replaced {player_out_id}."),
        GameEventKind::CommandApplied { command, .. } => {
            format!("{} applied a tactical command.", command.team_id)
        }
        GameEventKind::PeriodEnded => format!("Period {} ended.", event.period),
        GameEventKind::GameEnded {
            home_score,
            away_score,
        } => format!("Game ended {home_score}-{away_score}."),
    };
    PlayByPlayEntry {
        event_sequence: event.sequence,
        period: event.period,
        game_clock_seconds: event.game_clock_seconds,
        description,
    }
}
