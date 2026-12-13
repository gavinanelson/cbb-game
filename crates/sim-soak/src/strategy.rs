use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Instant;

use serde::{Deserialize, Serialize};
use sim_ai::{
    AiBoundarySnapshot, AiRecommendedAction, PortalRiskSnapshot, ProgramGoal, ProgramGoalKind,
    RosterNeed, RosterPlayerSnapshot, StrategicAiPlanner, StrategyIdentity, plan_digest,
    synthetic_program_snapshot,
};
use sim_models::{
    BasketballSnapshot, Player, Position, ProgramId, RotationPlan, SeasonSnapshot, WorldSnapshot,
};
use thiserror::Error;

use crate::SoakError;
use crate::harness::{apply_regular_results, simulate_regular_season};
use crate::postseason::build_completed_postseason;

pub const PRODUCTION_STRATEGY_SOAK_FORMAT_VERSION: u16 = 1;
const DEFAULT_PROGRAMS: u16 = 364;
const DEFAULT_SEASONS: u16 = 12;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProductionStrategySoakConfig {
    pub seed: u64,
    pub start_season: u16,
    pub seasons: u16,
    pub programs: u16,
}

impl Default for ProductionStrategySoakConfig {
    fn default() -> Self {
        Self {
            seed: 0xA112_0364_0012,
            start_season: 2026,
            seasons: DEFAULT_SEASONS,
            programs: DEFAULT_PROGRAMS,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ObservedDistribution {
    pub samples: u64,
    pub minimum: i64,
    pub median: i64,
    pub p90: i64,
    pub maximum: i64,
    pub total: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StrategySeasonObservation {
    pub season: u16,
    pub national_champion_id: String,
    pub strategies: BTreeMap<StrategyIdentity, u32>,
    pub recruiting_offers: u32,
    pub retention_priorities: u32,
    pub portal_offers: u32,
    pub valid_plans: u32,
    pub solvent_plans: u32,
    pub production_season_digest: String,
    pub observation_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProductionStrategySoakReport {
    pub format_version: u16,
    pub config: ProductionStrategySoakConfig,
    pub plans_observed: u32,
    pub valid_plans: u32,
    pub solvent_plans: u32,
    pub champions: BTreeMap<String, u16>,
    pub unique_champion_count: u16,
    pub strategies: BTreeMap<StrategyIdentity, u32>,
    pub recruiting_offers_per_plan: BTreeMap<u16, u32>,
    pub retention_priorities_per_plan: BTreeMap<u16, u32>,
    pub portal_offers_per_plan: BTreeMap<u16, u32>,
    pub rotation_depth_per_plan: BTreeMap<u16, u32>,
    pub planned_commitment_cents: ObservedDistribution,
    pub planned_reserve_cents: ObservedDistribution,
    pub seasons: Vec<StrategySeasonObservation>,
    pub primary_digest: String,
    pub replay_digest: String,
    pub primary_simulation_millis: u128,
    pub replay_simulation_millis: u128,
    pub peak_memory_proxy_bytes: u64,
    pub exploit_candidates: Vec<String>,
    pub limitations: Vec<String>,
    pub artifact_digest: String,
}

impl ProductionStrategySoakReport {
    pub fn validate_artifact(&self) -> Result<(), ProductionStrategySoakError> {
        validate_config(&self.config)?;
        let expected_plans =
            u32::from(self.config.programs).saturating_mul(u32::from(self.config.seasons));
        let champion_seasons = self
            .champions
            .values()
            .map(|titles| u32::from(*titles))
            .sum::<u32>();
        let strategy_plans = self.strategies.values().copied().sum::<u32>();
        let expected_samples = u64::from(expected_plans);
        let histogram_plans = [
            &self.recruiting_offers_per_plan,
            &self.retention_priorities_per_plan,
            &self.portal_offers_per_plan,
            &self.rotation_depth_per_plan,
        ]
        .into_iter()
        .all(|histogram| histogram.values().copied().sum::<u32>() == expected_plans);
        let seasons_reconcile = self.seasons.iter().enumerate().all(|(offset, season)| {
            season.season
                == self
                    .config
                    .start_season
                    .saturating_add(u16::try_from(offset).unwrap_or(u16::MAX))
                && self.champions.contains_key(&season.national_champion_id)
                && season.valid_plans == u32::from(self.config.programs)
                && season.solvent_plans == u32::from(self.config.programs)
                && season.strategies.values().copied().sum::<u32>()
                    == u32::from(self.config.programs)
                && is_digest(&season.production_season_digest)
                && is_digest(&season.observation_digest)
        });
        let season_recruiting = self
            .seasons
            .iter()
            .map(|season| u64::from(season.recruiting_offers))
            .sum::<u64>();
        let season_retention = self
            .seasons
            .iter()
            .map(|season| u64::from(season.retention_priorities))
            .sum::<u64>();
        let season_portal = self
            .seasons
            .iter()
            .map(|season| u64::from(season.portal_offers))
            .sum::<u64>();
        if self.format_version != PRODUCTION_STRATEGY_SOAK_FORMAT_VERSION
            || self.plans_observed != expected_plans
            || self.valid_plans != expected_plans
            || self.solvent_plans != expected_plans
            || champion_seasons != u32::from(self.config.seasons)
            || usize::from(self.unique_champion_count) != self.champions.len()
            || strategy_plans != expected_plans
            || !histogram_plans
            || self.seasons.len() != usize::from(self.config.seasons)
            || !seasons_reconcile
            || histogram_action_total(&self.recruiting_offers_per_plan) != season_recruiting
            || histogram_action_total(&self.retention_priorities_per_plan) != season_retention
            || histogram_action_total(&self.portal_offers_per_plan) != season_portal
            || !distribution_reconciles(&self.planned_commitment_cents, expected_samples)
            || !distribution_reconciles(&self.planned_reserve_cents, expected_samples)
            || self.peak_memory_proxy_bytes == 0
            || self.primary_digest != self.replay_digest
            || !is_digest(&self.primary_digest)
            || !is_digest(&self.artifact_digest)
            || self.computed_artifact_digest()? != self.artifact_digest
        {
            return Err(ProductionStrategySoakError::InvalidArtifact(
                "strategy observation artifact does not reconcile its hard invariants".to_owned(),
            ));
        }
        Ok(())
    }

    pub fn to_json(&self) -> Result<Vec<u8>, ProductionStrategySoakError> {
        self.validate_artifact()?;
        let mut bytes = serde_json::to_vec_pretty(self)?;
        bytes.push(b'\n');
        Ok(bytes)
    }

    pub fn write_to(&self, path: &Path) -> Result<PathBuf, ProductionStrategySoakError> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|source| ProductionStrategySoakError::Io {
                path: parent.to_path_buf(),
                source,
            })?;
        }
        let pending = path.with_extension("json.pending");
        fs::write(&pending, self.to_json()?).map_err(|source| ProductionStrategySoakError::Io {
            path: pending.clone(),
            source,
        })?;
        fs::rename(&pending, path).map_err(|source| ProductionStrategySoakError::Io {
            path: path.to_path_buf(),
            source,
        })?;
        Ok(path.to_path_buf())
    }

    fn computed_artifact_digest(&self) -> Result<String, ProductionStrategySoakError> {
        let mut canonical = self.clone();
        canonical.artifact_digest.clear();
        digest(b"cbb-game/production-strategy-artifact/v1\0", &canonical)
    }
}

#[derive(Debug, Error)]
pub enum ProductionStrategySoakError {
    #[error(transparent)]
    Ai(#[from] sim_ai::AiError),
    #[error(transparent)]
    Soak(#[from] SoakError),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
    #[error("invalid production strategy soak configuration: {0}")]
    InvalidConfig(String),
    #[error("production strategy soak invariant failed: {0}")]
    Invariant(String),
    #[error("invalid production strategy soak artifact: {0}")]
    InvalidArtifact(String),
    #[error("I/O failure for {path}: {source}")]
    Io {
        path: PathBuf,
        #[source]
        source: std::io::Error,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
struct StrategyWitness {
    plans_observed: u32,
    valid_plans: u32,
    solvent_plans: u32,
    champions: BTreeMap<String, u16>,
    strategies: BTreeMap<StrategyIdentity, u32>,
    recruiting_offers_per_plan: BTreeMap<u16, u32>,
    retention_priorities_per_plan: BTreeMap<u16, u32>,
    portal_offers_per_plan: BTreeMap<u16, u32>,
    rotation_depth_per_plan: BTreeMap<u16, u32>,
    planned_commitments: Vec<i64>,
    planned_reserves: Vec<i64>,
    seasons: Vec<StrategySeasonObservation>,
    peak_memory_proxy_bytes: u64,
    digest: String,
}

pub fn run_production_strategy_soak(
    config: ProductionStrategySoakConfig,
) -> Result<ProductionStrategySoakReport, ProductionStrategySoakError> {
    validate_config(&config)?;
    let primary_started = Instant::now();
    let primary = simulate(&config)?;
    let primary_simulation_millis = primary_started.elapsed().as_millis();
    let replay_started = Instant::now();
    let replay = simulate(&config)?;
    let replay_simulation_millis = replay_started.elapsed().as_millis();
    if primary != replay {
        return Err(ProductionStrategySoakError::Invariant(
            "same-seed production strategy replay diverged".to_owned(),
        ));
    }
    let exploit_candidates = exploit_candidates(&primary);
    let mut report = ProductionStrategySoakReport {
        format_version: PRODUCTION_STRATEGY_SOAK_FORMAT_VERSION,
        config,
        plans_observed: primary.plans_observed,
        valid_plans: primary.valid_plans,
        solvent_plans: primary.solvent_plans,
        unique_champion_count: u16::try_from(primary.champions.len()).map_err(|_| {
            ProductionStrategySoakError::Invariant("unique champion count overflow".to_owned())
        })?,
        champions: primary.champions,
        strategies: primary.strategies,
        recruiting_offers_per_plan: primary.recruiting_offers_per_plan,
        retention_priorities_per_plan: primary.retention_priorities_per_plan,
        portal_offers_per_plan: primary.portal_offers_per_plan,
        rotation_depth_per_plan: primary.rotation_depth_per_plan,
        planned_commitment_cents: distribution(primary.planned_commitments)?,
        planned_reserve_cents: distribution(primary.planned_reserves)?,
        seasons: primary.seasons,
        primary_digest: primary.digest.clone(),
        replay_digest: replay.digest,
        primary_simulation_millis,
        replay_simulation_millis,
        peak_memory_proxy_bytes: primary.peak_memory_proxy_bytes,
        exploit_candidates,
        limitations: vec![
            "Champion observations execute the generated production world, real generated rosters, complete regular-season schedule, selection, and national bracket; AI recommendations are not fed back into later game results.".to_owned(),
            "Each observed season regenerates the production world from the configured seed and season year; roster recommendations are not rolled into a continuous multiyear career state.".to_owned(),
            "Recruiting and portal counts are recommendation distributions over deterministic boundary candidates. They are not authoritative commitments, enrollment, roster turnover, or player-market calibration.".to_owned(),
            "Financial values are validated plan reservations and commitments over quoted boundary accounts. The separate AS20 economy soak owns ledger execution; this runner does not claim insolvency/crisis coverage or annual revenue dynamics.".to_owned(),
            "Program goals, quotes, and market candidates are deterministic scenario overlays adapted to production program and roster facts because the production world does not yet expose those cross-domain snapshots.".to_owned(),
            "Distribution concentrations are observations, not pass thresholds. Exploit candidates require tuning review and cannot verify M12.".to_owned(),
            "The memory field is a serialized live-state-plus-plan proxy, not process RSS or allocator telemetry.".to_owned(),
        ],
        artifact_digest: String::new(),
    };
    report.artifact_digest = report.computed_artifact_digest()?;
    report.validate_artifact()?;
    Ok(report)
}

fn simulate(
    config: &ProductionStrategySoakConfig,
) -> Result<StrategyWitness, ProductionStrategySoakError> {
    let planner = StrategicAiPlanner::new(config.seed, "production-strategy-soak/v1")?;
    let mut witness = StrategyWitness {
        plans_observed: 0,
        valid_plans: 0,
        solvent_plans: 0,
        champions: BTreeMap::new(),
        strategies: BTreeMap::new(),
        recruiting_offers_per_plan: BTreeMap::new(),
        retention_priorities_per_plan: BTreeMap::new(),
        portal_offers_per_plan: BTreeMap::new(),
        rotation_depth_per_plan: BTreeMap::new(),
        planned_commitments: Vec::new(),
        planned_reserves: Vec::new(),
        seasons: Vec::with_capacity(usize::from(config.seasons)),
        peak_memory_proxy_bytes: 0,
        digest: String::new(),
    };

    for offset in 0..config.seasons {
        let year = config
            .start_season
            .checked_add(offset)
            .ok_or_else(|| ProductionStrategySoakError::Invariant("season overflow".to_owned()))?;
        let mut world =
            sim_world::create_generated_world(config.seed, year).map_err(SoakError::World)?;
        let basketball =
            sim_world::generate_basketball_snapshot(&world.universe, &world.ruleset, config.seed)
                .map_err(SoakError::Basketball)?;
        let season =
            sim_world::generate_season_snapshot(&world).map_err(SoakError::SeasonGeneration)?;
        let results = simulate_regular_season(&world, &basketball, &season, 512)?;
        let final_season = apply_regular_results(&mut world, season, &results)?;
        let postseason = build_completed_postseason(&world, &final_season, offset)?;
        let champion = postseason
            .national
            .champion_id
            .as_ref()
            .ok_or_else(|| {
                ProductionStrategySoakError::Invariant(
                    "completed national bracket has no champion".to_owned(),
                )
            })?
            .to_string();
        *witness.champions.entry(champion.clone()).or_default() += 1;

        let mut season_observation = StrategySeasonObservation {
            season: year,
            national_champion_id: champion,
            strategies: BTreeMap::new(),
            recruiting_offers: 0,
            retention_priorities: 0,
            portal_offers: 0,
            valid_plans: 0,
            solvent_plans: 0,
            production_season_digest: sim_world::season_snapshot_digest(&final_season, &world)
                .map_err(SoakError::SeasonState)?,
            observation_digest: String::new(),
        };
        let mut largest_plan_bytes = 0_u64;
        for (program_index, program) in world
            .universe
            .programs
            .iter()
            .take(usize::from(config.programs))
            .enumerate()
        {
            let program_index = u16::try_from(program_index).map_err(|_| {
                ProductionStrategySoakError::Invariant("program index overflow".to_owned())
            })?;
            let snapshot = production_ai_snapshot(
                config,
                &world,
                &basketball,
                &final_season,
                year,
                program_index,
                &program.id,
            )?;
            let plan = planner.plan(&snapshot)?;
            witness.plans_observed = witness.plans_observed.saturating_add(1);
            if plan.validation.valid {
                witness.valid_plans = witness.valid_plans.saturating_add(1);
                season_observation.valid_plans = season_observation.valid_plans.saturating_add(1);
            }
            let solvent = plan.validation.account_usage.iter().all(|usage| {
                usage
                    .planned_commitment_cents
                    .checked_add(usage.planned_reserve_cents)
                    .is_some_and(|planned| planned <= usage.available_uncommitted_cents)
            });
            if solvent {
                witness.solvent_plans = witness.solvent_plans.saturating_add(1);
                season_observation.solvent_plans =
                    season_observation.solvent_plans.saturating_add(1);
            }
            *witness
                .strategies
                .entry(plan.strategy.identity)
                .or_default() += 1;
            *season_observation
                .strategies
                .entry(plan.strategy.identity)
                .or_default() += 1;

            let recruiting_offers = action_count(&plan, |action| {
                matches!(action, AiRecommendedAction::RecommendRecruitingOffer { .. })
            });
            let retention_priorities = action_count(&plan, |action| {
                matches!(action, AiRecommendedAction::PrioritizeRetention { .. })
            });
            let portal_offers = action_count(&plan, |action| {
                matches!(action, AiRecommendedAction::RecommendPortalOffer { .. })
            });
            let rotation_depth = plan
                .recommendations
                .iter()
                .find_map(|recommendation| match &recommendation.action {
                    AiRecommendedAction::SetRotation { assignments } => {
                        u16::try_from(assignments.len()).ok()
                    }
                    _ => None,
                })
                .unwrap_or(0);
            increment_histogram(&mut witness.recruiting_offers_per_plan, recruiting_offers);
            increment_histogram(
                &mut witness.retention_priorities_per_plan,
                retention_priorities,
            );
            increment_histogram(&mut witness.portal_offers_per_plan, portal_offers);
            increment_histogram(&mut witness.rotation_depth_per_plan, rotation_depth);
            season_observation.recruiting_offers = season_observation
                .recruiting_offers
                .saturating_add(u32::from(recruiting_offers));
            season_observation.retention_priorities = season_observation
                .retention_priorities
                .saturating_add(u32::from(retention_priorities));
            season_observation.portal_offers = season_observation
                .portal_offers
                .saturating_add(u32::from(portal_offers));

            let commitment = checked_sum(
                plan.validation
                    .account_usage
                    .iter()
                    .map(|usage| usage.planned_commitment_cents),
            )?;
            let reserve = checked_sum(
                plan.validation
                    .account_usage
                    .iter()
                    .map(|usage| usage.planned_reserve_cents),
            )?;
            witness.planned_commitments.push(commitment);
            witness.planned_reserves.push(reserve);
            let plan_bytes = u64::try_from(serde_json::to_vec(&plan)?.len()).unwrap_or(u64::MAX);
            largest_plan_bytes = largest_plan_bytes.max(plan_bytes);
            let _ = plan_digest(&plan)?;
        }
        season_observation.observation_digest = digest(
            b"cbb-game/production-strategy-season/v1\0",
            &season_observation,
        )?;
        witness.seasons.push(season_observation);
        let state_bytes = u64::try_from(
            serde_json::to_vec(&(&world, &basketball, &final_season, &results))?.len(),
        )
        .unwrap_or(u64::MAX);
        witness.peak_memory_proxy_bytes = witness
            .peak_memory_proxy_bytes
            .max(state_bytes.saturating_add(largest_plan_bytes));
    }

    witness.digest.clear();
    witness.digest = digest(b"cbb-game/production-strategy-witness/v1\0", &witness)?;
    Ok(witness)
}

fn production_ai_snapshot(
    config: &ProductionStrategySoakConfig,
    world: &WorldSnapshot,
    basketball: &BasketballSnapshot,
    final_season: &SeasonSnapshot,
    season: u16,
    program_index: u16,
    program_id: &ProgramId,
) -> Result<AiBoundarySnapshot, ProductionStrategySoakError> {
    let mut snapshot = synthetic_program_snapshot(
        config
            .seed
            .wrapping_add(u64::from(season))
            .wrapping_add(u64::from(program_index) * 101),
        season,
        program_index,
    );
    let roster = basketball
        .rosters
        .iter()
        .find(|roster| &roster.program_id == program_id)
        .ok_or_else(|| {
            ProductionStrategySoakError::Invariant(format!(
                "production program {program_id} has no roster"
            ))
        })?;
    let program = world
        .universe
        .programs
        .iter()
        .find(|program| &program.id == program_id)
        .ok_or_else(|| {
            ProductionStrategySoakError::Invariant(format!(
                "production world is missing program {program_id}"
            ))
        })?;
    let arena = world
        .universe
        .arenas
        .iter()
        .find(|arena| arena.id == program.arena_id)
        .ok_or_else(|| {
            ProductionStrategySoakError::Invariant(format!(
                "production program {program_id} references a missing arena"
            ))
        })?;
    let standing = final_season
        .standings
        .entries
        .iter()
        .find(|standing| &standing.program_id == program_id)
        .ok_or_else(|| {
            ProductionStrategySoakError::Invariant(format!(
                "production season is missing standing for {program_id}"
            ))
        })?;
    let rotation = basketball
        .rotations
        .iter()
        .find(|rotation| &rotation.program_id == program_id)
        .ok_or_else(|| {
            ProductionStrategySoakError::Invariant(format!(
                "production program {program_id} has no rotation"
            ))
        })?;
    let players_by_id = basketball
        .players
        .iter()
        .map(|player| (&player.id, player))
        .collect::<BTreeMap<_, _>>();
    let mut players = roster
        .player_ids
        .iter()
        .map(|player_id| {
            players_by_id.get(player_id).copied().ok_or_else(|| {
                ProductionStrategySoakError::Invariant(format!(
                    "production roster references missing player {player_id}"
                ))
            })
        })
        .collect::<Result<Vec<_>, _>>()?;
    players.sort_by(|left, right| {
        right
            .attributes
            .average()
            .cmp(&left.attributes.average())
            .then_with(|| left.id.cmp(&right.id))
    });
    let roster_players = players
        .iter()
        .enumerate()
        .map(|(index, player)| production_roster_player(player, rotation, index == 0))
        .collect::<Vec<_>>();
    let occupied_roster_slots = u8::try_from(roster_players.len()).map_err(|_| {
        ProductionStrategySoakError::Invariant("production roster size overflow".to_owned())
    })?;
    let projected_departures = u8::try_from(
        players
            .iter()
            .filter(|player| player.eligibility.remaining_seasons == 1)
            .count(),
    )
    .unwrap_or(occupied_roster_slots)
    .min(occupied_roster_slots);
    let max_roster_slots = world
        .ruleset
        .roster
        .maximum_players
        .max(occupied_roster_slots);
    let game_rotation_minutes = rotation.regulation_minutes;
    let returning_values = players
        .iter()
        .filter(|player| player.eligibility.remaining_seasons > 1)
        .take(8)
        .map(|player| u16::from(player.attributes.average()) * 10)
        .collect::<Vec<_>>();
    let returning_talent = average(&returning_values).unwrap_or(0);
    let leadership = average(
        &players
            .iter()
            .map(|player| u16::from(player.personality.presence.value()) * 10)
            .collect::<Vec<_>>(),
    )
    .unwrap_or(0);
    let chemistry = average(
        &players
            .iter()
            .map(|player| u16::from(player.personality.team_orientation.value()) * 10)
            .collect::<Vec<_>>(),
    )
    .unwrap_or(0);
    let coach = basketball
        .coaches
        .iter()
        .find(|coach| coach.id == roster.head_coach_id)
        .ok_or_else(|| {
            ProductionStrategySoakError::Invariant(format!(
                "production roster {program_id} references missing coach"
            ))
        })?;
    let games_played = standing.games_played().max(1);
    let win_rate =
        u16::try_from(u32::from(standing.wins).saturating_mul(1_000) / u32::from(games_played))
            .unwrap_or(1_000)
            .min(1_000);
    let point_differential_per_game = standing.point_differential() / i64::from(games_played);

    snapshot.program_id = program_id.to_string();
    snapshot.simulation_version = "production-world-strategy-boundary-v1".to_owned();
    snapshot.outlook.projected_returning_talent = returning_talent;
    snapshot.outlook.prestige = average(&[returning_talent, leadership, win_rate]).unwrap_or(0);
    snapshot.outlook.momentum = i16::try_from(
        (i32::from(win_rate) * 2 - 1_000
            + i32::try_from(point_differential_per_game.clamp(-100, 100)).unwrap_or(0))
        .clamp(-1_000, 1_000),
    )
    .unwrap_or(0);
    snapshot.outlook.leadership = leadership;
    snapshot.outlook.chemistry = chemistry;
    snapshot.roster.max_roster_slots = max_roster_slots;
    snapshot.roster.occupied_roster_slots = occupied_roster_slots;
    snapshot.roster.projected_departures = projected_departures;
    snapshot.roster.game_rotation_minutes = game_rotation_minutes;
    snapshot.roster.players = roster_players;
    snapshot.roster.needs = production_needs(season, &players);
    adapt_boundary_ids(&mut snapshot, &players);
    snapshot.coach.evaluation_ability = u16::from(coach.attributes.talent_evaluation.value()) * 10;
    snapshot.coach.recruiting_aggression =
        u16::from(coach.attributes.recruiting_relationships.value()) * 10;
    snapshot.coach.development_priority =
        u16::from(coach.attributes.player_development.value()) * 10;
    snapshot.coach.financial_risk_tolerance = u16::from(coach.risk_tolerance.value()) * 10;
    snapshot.coach.rotation_stability = u16::from(coach.attributes.game_management.value()) * 10;
    snapshot.coach.pace_preference = match coach.pace_preference {
        sim_models::PacePreference::Deliberate => 300,
        sim_models::PacePreference::Balanced => 600,
        sim_models::PacePreference::Fast => 900,
    };
    apply_production_context(
        &mut snapshot,
        arena.capacity,
        win_rate,
        returning_talent,
        projected_departures,
    )?;
    Ok(snapshot)
}

fn production_roster_player(
    player: &Player,
    rotation: &RotationPlan,
    has_retention_quote: bool,
) -> RosterPlayerSnapshot {
    let requested_minutes = rotation
        .assignments
        .iter()
        .find(|assignment| assignment.player_id == player.id)
        .map_or(0, |assignment| assignment.total_minutes.min(40));
    let stability = u16::from(player.personality.stability.value()) * 10;
    let value = u16::from(player.attributes.average()) * 10;
    RosterPlayerSnapshot {
        player_id: player.id.to_string(),
        positions: std::iter::once(position_name(player.positions.primary).to_owned())
            .chain(
                player
                    .positions
                    .secondary
                    .iter()
                    .map(|position| position_name(*position).to_owned()),
            )
            .collect(),
        eligible: player.eligibility.can_compete() && player.health.can_compete(),
        estimated_value: value,
        development_upside: (u16::from(player.eligibility.remaining_seasons) * 175)
            .saturating_add(u16::from(player.personality.drive.value()) * 3)
            .min(1_000),
        leadership: u16::from(player.personality.presence.value()) * 10,
        chemistry_fit: u16::from(player.personality.team_orientation.value()) * 10,
        requested_minutes,
        fatigue: u16::from(player.health.short_term_fatigue.value()) * 10,
        transfer_risk: 1_000_u16.saturating_sub(stability),
        draft_risk: if value >= 800 && player.eligibility.remaining_seasons <= 2 {
            800
        } else {
            250
        },
        remaining_seasons: player.eligibility.remaining_seasons.max(1),
        retention_quote_id: has_retention_quote.then(|| "retain-core".to_owned()),
    }
}

fn production_needs(season: u16, players: &[&Player]) -> Vec<RosterNeed> {
    let mut counts = Position::ALL
        .into_iter()
        .map(|position| (position, 0_u8))
        .collect::<BTreeMap<_, _>>();
    for player in players
        .iter()
        .filter(|player| player.eligibility.remaining_seasons > 1)
    {
        *counts.entry(player.positions.primary).or_default() += 1;
    }
    let mut needs = counts
        .into_iter()
        .map(|(position, count)| RosterNeed {
            role: position_name(position).to_owned(),
            target_season: season,
            urgency: 900_u16.saturating_sub(u16::from(count) * 200).max(200),
            slots: 1,
            explanation: "Production-roster returning depth by primary position.".to_owned(),
        })
        .collect::<Vec<_>>();
    needs.sort_by(|left, right| {
        right
            .urgency
            .cmp(&left.urgency)
            .then_with(|| left.role.cmp(&right.role))
    });
    needs
}

fn adapt_boundary_ids(snapshot: &mut AiBoundarySnapshot, players: &[&Player]) {
    for candidate in &mut snapshot.recruiting.candidates {
        candidate.prospect_id = format!(
            "{}-{}",
            snapshot.program_id,
            candidate
                .prospect_id
                .rsplit('-')
                .next()
                .unwrap_or("prospect")
        );
    }
    if let Some(first) = players.first() {
        snapshot.portal.retention_risks[0] = PortalRiskSnapshot {
            player_id: first.id.to_string(),
            risk: snapshot.roster.players[0].transfer_risk.max(350),
            roster_value: snapshot.roster.players[0].estimated_value,
            relationship_value: snapshot.roster.players[0].chemistry_fit,
            deadline_day: 80,
            retention_quote_id: Some("retain-core".to_owned()),
        };
    }
    if let Some(second) = players.get(1) {
        snapshot.portal.retention_risks[1] = PortalRiskSnapshot {
            player_id: second.id.to_string(),
            risk: snapshot.roster.players[1].transfer_risk.max(250),
            roster_value: snapshot.roster.players[1].estimated_value,
            relationship_value: snapshot.roster.players[1].chemistry_fit,
            deadline_day: 80,
            retention_quote_id: None,
        };
    } else {
        snapshot.portal.retention_risks.truncate(1);
    }
    snapshot.portal.available_targets[0].player_id =
        format!("{}-portal-scenario-target", snapshot.program_id);
}

fn apply_production_context(
    snapshot: &mut AiBoundarySnapshot,
    arena_capacity: u32,
    win_rate: u16,
    returning_talent: u16,
    projected_departures: u8,
) -> Result<(), ProductionStrategySoakError> {
    let projected_slots = snapshot
        .roster
        .max_roster_slots
        .saturating_sub(snapshot.roster.occupied_roster_slots)
        .saturating_add(projected_departures)
        .min(snapshot.roster.max_roster_slots);
    let recruiting_priority = 550_u16
        .saturating_add(u16::from(projected_slots) * 55)
        .saturating_add(snapshot.coach.recruiting_aggression / 8)
        .min(980);
    let financial_priority = 500_u16
        .saturating_add(1_000_u16.saturating_sub(snapshot.coach.financial_risk_tolerance) / 3)
        .min(980);
    snapshot.goals = vec![
        ProgramGoal {
            kind: ProgramGoalKind::Recruiting,
            priority: recruiting_priority,
            horizon_seasons: 3,
            progress: 1_000_u16.saturating_sub(u16::from(projected_slots) * 100),
            explanation:
                "Recruiting priority follows production-roster vacancies and coach recruiting skill."
                    .to_owned(),
        },
        ProgramGoal {
            kind: ProgramGoalKind::FinancialStability,
            priority: financial_priority,
            horizon_seasons: 3,
            progress: snapshot.coach.financial_risk_tolerance,
            explanation:
                "Financial stability priority follows the production coach's risk tolerance."
                    .to_owned(),
        },
    ];
    let high_retention_risks = snapshot
        .portal
        .retention_risks
        .iter()
        .filter(|risk| risk.risk >= 650)
        .count();
    if high_retention_risks >= 2 {
        snapshot.goals.push(ProgramGoal {
            kind: ProgramGoalKind::Retention,
            priority: 900_u16
                .saturating_add(u16::try_from(high_retention_risks).unwrap_or(10) * 25)
                .min(980),
            horizon_seasons: 2,
            progress: 350,
            explanation:
                "Retention priority follows multiple high-risk players on the production roster."
                    .to_owned(),
        });
    } else if win_rate >= 600 && returning_talent >= 700 {
        snapshot.goals.push(ProgramGoal {
            kind: ProgramGoalKind::Championship,
            priority: 850_u16.saturating_add(win_rate / 5).min(990),
            horizon_seasons: 2,
            progress: win_rate,
            explanation:
                "Championship priority follows production wins and high returning roster talent."
                    .to_owned(),
        });
    } else if projected_slots >= 4 || returning_talent < 500 {
        snapshot.goals.push(ProgramGoal {
            kind: ProgramGoalKind::RosterDevelopment,
            priority: 900,
            horizon_seasons: 4,
            progress: returning_talent,
            explanation:
                "Development priority follows production vacancies or low returning roster talent."
                    .to_owned(),
        });
    }

    let arena_market_cents = i64::from(arena_capacity.min(50_000)).saturating_mul(10_000);
    let account_values = [
        (
            "institutional",
            250_000_000_i64.saturating_add(arena_market_cents),
        ),
        (
            "collective",
            125_000_000_i64
                .saturating_add(arena_market_cents / 2)
                .saturating_add(i64::from(win_rate) * 150_000),
        ),
        (
            "operating",
            150_000_000_i64.saturating_add(arena_market_cents / 4),
        ),
        (
            "capital",
            200_000_000_i64.saturating_add(arena_market_cents),
        ),
    ];
    for (account_id, available) in account_values {
        let account = snapshot
            .resources
            .accounts
            .get_mut(account_id)
            .ok_or_else(|| {
                ProductionStrategySoakError::Invariant(format!(
                    "scenario boundary is missing {account_id} account"
                ))
            })?;
        account.available_uncommitted_cents = available;
        account.already_reserved_cents = account.already_reserved_cents.min(available);
    }
    let total_available = checked_sum(
        snapshot
            .resources
            .accounts
            .values()
            .map(|account| account.available_uncommitted_cents),
    )?;
    snapshot.resources.minimum_reserve_cents = total_available / 5;

    let quote_basis_points = 7_000_i64
        .saturating_add(i64::from(returning_talent) * 3)
        .saturating_add(i64::from(snapshot.coach.recruiting_aggression) * 2);
    for quote in snapshot.resources.quotes.values_mut() {
        quote.current_due_cents =
            quote.current_due_cents.saturating_mul(quote_basis_points) / 10_000;
        quote.future_guaranteed_cents = quote
            .future_guaranteed_cents
            .saturating_mul(quote_basis_points)
            / 10_000;
        quote.buyout_due_cents = quote.buyout_due_cents.saturating_mul(quote_basis_points) / 10_000;
        let controlled = quote
            .current_due_cents
            .saturating_add(quote.future_guaranteed_cents)
            .saturating_add(quote.buyout_due_cents);
        if let Some(allocation) = quote.allocations.first_mut() {
            allocation.amount_cents = controlled;
        }
    }
    snapshot.recruiting.active_offer_slots = projected_slots.clamp(1, 5);
    snapshot.recruiting.used_offer_slots = 0;
    if projected_slots == 0 {
        snapshot.portal.available_targets.clear();
    }
    snapshot.facilities.clear();
    snapshot.jobs.clear();
    snapshot.schedule.target_strength = average(&[win_rate, returning_talent]).unwrap_or(0);
    Ok(())
}

fn position_name(position: Position) -> &'static str {
    match position {
        Position::PointGuard => "point-guard",
        Position::ShootingGuard => "shooting-guard",
        Position::SmallForward => "small-forward",
        Position::PowerForward => "power-forward",
        Position::Center => "center",
    }
}

fn action_count(
    plan: &sim_ai::AiActionPlan,
    predicate: impl Fn(&AiRecommendedAction) -> bool,
) -> u16 {
    u16::try_from(
        plan.recommendations
            .iter()
            .filter(|recommendation| predicate(&recommendation.action))
            .count(),
    )
    .unwrap_or(u16::MAX)
}

fn increment_histogram(histogram: &mut BTreeMap<u16, u32>, value: u16) {
    *histogram.entry(value).or_default() += 1;
}

fn histogram_action_total(histogram: &BTreeMap<u16, u32>) -> u64 {
    histogram
        .iter()
        .map(|(actions, plans)| u64::from(*actions) * u64::from(*plans))
        .sum()
}

fn distribution_reconciles(distribution: &ObservedDistribution, expected_samples: u64) -> bool {
    if distribution.samples != expected_samples
        || distribution.minimum < 0
        || distribution.minimum > distribution.median
        || distribution.median > distribution.p90
        || distribution.p90 > distribution.maximum
    {
        return false;
    }
    let samples = i128::from(distribution.samples);
    let total = i128::from(distribution.total);
    let minimum_total = i128::from(distribution.minimum) * samples;
    let maximum_total = i128::from(distribution.maximum) * samples;
    (minimum_total..=maximum_total).contains(&total)
}

fn distribution(mut values: Vec<i64>) -> Result<ObservedDistribution, ProductionStrategySoakError> {
    if values.is_empty() {
        return Err(ProductionStrategySoakError::Invariant(
            "observed distribution is empty".to_owned(),
        ));
    }
    values.sort_unstable();
    let total = checked_sum(values.iter().copied())?;
    let median = values[(values.len() - 1) / 2];
    let p90 = values[(values.len() - 1) * 9 / 10];
    Ok(ObservedDistribution {
        samples: u64::try_from(values.len()).unwrap_or(u64::MAX),
        minimum: values[0],
        median,
        p90,
        maximum: values[values.len() - 1],
        total,
    })
}

fn checked_sum(values: impl IntoIterator<Item = i64>) -> Result<i64, ProductionStrategySoakError> {
    values.into_iter().try_fold(0_i64, |total, value| {
        total.checked_add(value).ok_or_else(|| {
            ProductionStrategySoakError::Invariant("observed money total overflow".to_owned())
        })
    })
}

fn average(values: &[u16]) -> Option<u16> {
    let total = values.iter().map(|value| u64::from(*value)).sum::<u64>();
    (!values.is_empty()).then(|| {
        u16::try_from(total / u64::try_from(values.len()).unwrap_or(1)).unwrap_or(u16::MAX)
    })
}

fn exploit_candidates(witness: &StrategyWitness) -> Vec<String> {
    let mut candidates = Vec::new();
    if witness.strategies.len() == 1 {
        candidates.push(
            "strategy monoculture: every observed plan selected the same strategy".to_owned(),
        );
    }
    if witness.champions.len() == 1 {
        candidates.push(
            "champion monopoly: one program won every observed national tournament".to_owned(),
        );
    }
    if witness
        .recruiting_offers_per_plan
        .iter()
        .all(|(offers, _)| *offers == 0)
    {
        candidates.push("recruiting inactivity: no plan recommended a recruiting offer".to_owned());
    }
    if witness
        .portal_offers_per_plan
        .iter()
        .all(|(offers, _)| *offers == 0)
    {
        candidates.push("portal inactivity: no plan recommended a portal offer".to_owned());
    }
    if witness
        .retention_priorities_per_plan
        .iter()
        .all(|(actions, _)| *actions == 0)
    {
        candidates.push("retention inactivity: no plan prioritized retention".to_owned());
    }
    if witness
        .rotation_depth_per_plan
        .keys()
        .max()
        .is_some_and(|maximum| *maximum <= 5)
    {
        candidates.push(
            "rotation concentration: no observed plan used more than five players".to_owned(),
        );
    }
    for (label, histogram) in [
        ("recruiting offers", &witness.recruiting_offers_per_plan),
        ("portal offers", &witness.portal_offers_per_plan),
        (
            "retention priorities",
            &witness.retention_priorities_per_plan,
        ),
        ("rotation depth", &witness.rotation_depth_per_plan),
    ] {
        if histogram.len() == 1 {
            candidates.push(format!(
                "homogeneity review (observation only): every plan produced the same {label} count"
            ));
        }
    }
    if witness
        .planned_commitments
        .iter()
        .min()
        .zip(witness.planned_commitments.iter().max())
        .is_some_and(|(minimum, maximum)| minimum == maximum)
    {
        candidates.push(
            "financial homogeneity review (observation only): every plan committed the same amount"
                .to_owned(),
        );
    }
    if witness.valid_plans != witness.plans_observed {
        candidates.push("invalid-plan exploit: at least one plan failed validation".to_owned());
    }
    if witness.solvent_plans != witness.plans_observed {
        candidates.push("solvency exploit: at least one plan overspent quoted accounts".to_owned());
    }
    if let Some((identity, count)) = witness
        .strategies
        .iter()
        .max_by_key(|(identity, count)| (**count, std::cmp::Reverse(**identity)))
    {
        candidates.push(format!(
            "concentration review (observation only): {identity:?} was the most common strategy in {count}/{} plans",
            witness.plans_observed
        ));
    }
    if let Some((program, titles)) = witness
        .champions
        .iter()
        .max_by_key(|(program, titles)| (**titles, std::cmp::Reverse(program.as_str())))
    {
        candidates.push(format!(
            "champion concentration review (observation only): {program} won {titles}/{} seasons",
            witness.seasons.len()
        ));
    }
    candidates
}

fn validate_config(
    config: &ProductionStrategySoakConfig,
) -> Result<(), ProductionStrategySoakError> {
    if config.programs != DEFAULT_PROGRAMS || !(10..=20).contains(&config.seasons) {
        return Err(ProductionStrategySoakError::InvalidConfig(
            "the production gate requires exactly 364 programs and 10..=20 seasons".to_owned(),
        ));
    }
    config
        .start_season
        .checked_add(config.seasons - 1)
        .ok_or_else(|| {
            ProductionStrategySoakError::InvalidConfig("season range overflows".to_owned())
        })?;
    Ok(())
}

fn digest(domain: &[u8], value: &impl Serialize) -> Result<String, ProductionStrategySoakError> {
    let bytes = serde_json::to_vec(value)?;
    let mut hasher = blake3::Hasher::new();
    hasher.update(domain);
    hasher.update(&bytes);
    Ok(hasher.finalize().to_hex().to_string())
}

fn is_digest(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}
