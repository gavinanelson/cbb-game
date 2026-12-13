use std::collections::BTreeMap;
use std::error::Error;
use std::fs;
use std::path::Path;
use std::process::Command;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sim_core::{LiveGameSession, simulate_detailed_game};
use sim_models::{
    BasketballSnapshot, DETAILED_GAME_SCHEMA_VERSION, DetailedGameInput, DetailedGameResult,
    GameCommand, GameCommandKind, GameEventKind, GameExperienceMode, GamePlayerInput, GameStrategy,
    GameTeamInput, LiveGameSessionStatus, PacePreference, ProgramId, Scale100, SeasonSnapshot,
    WorldSnapshot,
};
#[cfg(feature = "reference")]
use sim_postseason::{
    HistoricalEntity, HistoryQuery, HistoryStore, SeasonArchiveInput, archive_season,
    search_history, verify_history_digest,
};
#[cfg(feature = "reference")]
use sim_soak::{HistoryDeltaManifest, SoakConfig, run_soak};
use sim_world::{
    SaveStore, authoritative_save_digest, create_generated_world, generate_basketball_snapshot,
    generate_season_snapshot, plan_season_advance, plan_season_week_advance,
};

type AnyError = Box<dyn Error + Send + Sync + 'static>;

pub const PERFORMANCE_EVIDENCE_SCHEMA_VERSION: u16 = 1;
pub const PERFORMANCE_SEED: u64 = 42_026;
pub const PERFORMANCE_START_SEASON: u16 = 2026;
const REFERENCE_GAME_DAY_GAMES: usize = 180;
const SMOKE_SEASON_GAMES: usize = 180;
const DEFAULT_WARMUPS: usize = 1;
const DEFAULT_SAMPLES: usize = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BenchmarkProfile {
    Smoke,
    Reference,
}

impl BenchmarkProfile {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Smoke => "smoke",
            Self::Reference => "reference",
        }
    }
}

impl std::str::FromStr for BenchmarkProfile {
    type Err = String;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value {
            "smoke" => Ok(Self::Smoke),
            "reference" => Ok(Self::Reference),
            _ => Err(format!(
                "unsupported benchmark profile {value:?}; expected smoke or reference"
            )),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PerformanceEvidence {
    pub schema_version: u16,
    pub evidence_kind: String,
    pub generated_at: String,
    pub profile: String,
    pub command: String,
    pub scope: EvidenceScope,
    pub machine: MachineMetadata,
    pub toolchain: ToolchainMetadata,
    pub protocol: MeasurementProtocol,
    pub fixture: FixtureMetadata,
    pub boundary: BoundaryEvidence,
    pub workloads: Vec<WorkloadEvidence>,
    pub overall: OverallAssessment,
    pub integrity_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EvidenceScope {
    pub environment_class: String,
    pub reference_profile_accepted: bool,
    pub release_gate_eligible: bool,
    pub note: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MachineMetadata {
    pub operating_system: String,
    pub architecture: String,
    pub cpu_model: String,
    pub logical_cpu_count: usize,
    pub total_memory_bytes: Option<u64>,
    pub peak_rss_source: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ToolchainMetadata {
    pub rustc: String,
    pub cargo: String,
    pub package_version: String,
    pub git_commit: String,
    pub git_worktree_clean: bool,
    pub build_mode: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MeasurementProtocol {
    pub warmups: usize,
    pub samples: usize,
    pub percentile_method: String,
    pub clock: String,
    pub worker_count: usize,
    pub raw_samples_embedded: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FixtureMetadata {
    pub seed: u64,
    pub start_season: u16,
    pub generator_version: String,
    pub rng_version: String,
    pub ruleset_version: String,
    pub simulation_version: String,
    pub program_count: usize,
    pub conference_count: usize,
    pub player_count: usize,
    pub coach_count: usize,
    pub scheduled_game_count: usize,
    pub players_per_roster: usize,
    pub regulation_possessions_range: String,
    pub fixture_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BoundaryEvidence {
    pub benchmark_execution_path: String,
    pub product_napi_path_exercised: bool,
    pub observed_native_calls_per_possession: u64,
    pub source_audit_performed: bool,
    pub prohibited_per_possession_export_found: bool,
    pub napi_exports: Vec<String>,
    pub audited_source_digest: Option<String>,
    pub caveat: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WorkloadEvidence {
    pub id: String,
    pub label: String,
    pub coverage: String,
    pub fixture_counts: BTreeMap<String, u64>,
    pub timing: Option<TimingStatistics>,
    pub memory: MemoryObservation,
    pub authority: AuthorityEvidence,
    pub assessment: WorkloadAssessment,
    pub notes: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TimingStatistics {
    pub unit: String,
    pub warmups: usize,
    pub samples: usize,
    pub raw_samples: Vec<u64>,
    pub min: u64,
    pub median: u64,
    pub p95: u64,
    pub max: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MemoryObservation {
    pub process_peak_rss_bytes_after: Option<u64>,
    pub serialized_output_bytes: Option<u64>,
    pub retained_memory_proxy_series_bytes: Vec<u64>,
    pub caveat: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AuthorityEvidence {
    pub source_input_digest_before: String,
    pub source_input_digest_after: String,
    pub source_input_unchanged: bool,
    pub output_digest: String,
    pub repeated_output_digest: String,
    pub deterministic_repeat_exact: bool,
    pub authoritative_output_valid: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WorkloadAssessment {
    pub outcome: String,
    pub gate: String,
    pub threshold: Option<Threshold>,
    pub rationale: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Threshold {
    pub statistic: String,
    pub operator: String,
    pub value_nanoseconds: u64,
    pub specification_source: String,
    pub enforced_on_this_run: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OverallAssessment {
    pub executed_workload_count: usize,
    pub not_run_workload_count: usize,
    pub exact_determinism_passed: bool,
    pub specification_timing_gates_enforced: bool,
    pub release_performance_verified: bool,
    pub incomplete_evidence: Vec<String>,
}

#[derive(Debug, Clone)]
struct OperationResult {
    digest: String,
    output_bytes: u64,
    valid: bool,
}

#[derive(Debug)]
struct SampledOperation {
    timing: TimingStatistics,
    first: OperationResult,
    last: OperationResult,
    all_digests_exact: bool,
    all_outputs_valid: bool,
}

struct ExecutedWorkloadSpec<'a> {
    id: &'a str,
    label: &'a str,
    coverage: &'a str,
    fixture_counts: BTreeMap<String, u64>,
    threshold: Option<Threshold>,
    notes: Vec<String>,
}

#[derive(Debug, Clone)]
struct FullWorldFixture {
    world: WorldSnapshot,
    basketball: BasketballSnapshot,
    season: SeasonSnapshot,
    teams: BTreeMap<ProgramId, GameTeamInput>,
    fixture_digest: String,
}

impl FullWorldFixture {
    fn generate() -> Result<Self, AnyError> {
        let world = create_generated_world(PERFORMANCE_SEED, PERFORMANCE_START_SEASON)?;
        let basketball =
            generate_basketball_snapshot(&world.universe, &world.ruleset, PERFORMANCE_SEED)?;
        let season = generate_season_snapshot(&world)?;
        let players = basketball
            .players
            .iter()
            .map(|player| (player.id.clone(), player))
            .collect::<BTreeMap<_, _>>();
        let coaches = basketball
            .coaches
            .iter()
            .map(|coach| (coach.id.clone(), coach))
            .collect::<BTreeMap<_, _>>();
        let mut teams = BTreeMap::new();
        for roster in &basketball.rosters {
            let coach = coaches
                .get(&roster.head_coach_id)
                .ok_or_else(|| format!("benchmark roster {} has no coach", roster.program_id))?;
            let game_players = roster
                .player_ids
                .iter()
                .map(|player_id| {
                    let player = players.get(player_id).ok_or_else(|| {
                        format!("benchmark roster references missing player {player_id}")
                    })?;
                    Ok(GamePlayerInput {
                        id: player.id.clone(),
                        positions: player.positions.clone(),
                        attributes: player.attributes.clone(),
                        tendencies: player.tendencies.clone(),
                        initial_fatigue: Scale100::new(0)?,
                    })
                })
                .collect::<Result<Vec<_>, AnyError>>()?;
            let starters = std::array::from_fn(|index| game_players[index].id.clone());
            teams.insert(
                roster.program_id.clone(),
                GameTeamInput {
                    rotation: None,
                    program_id: roster.program_id.clone(),
                    players: game_players,
                    starters,
                    strategy: GameStrategy {
                        pace: coach.pace_preference,
                        offense: coach.preferred_offense,
                        defense: coach.preferred_defense,
                        three_point_emphasis: Scale100::new(50)?,
                        rim_pressure: Scale100::new(50)?,
                        defensive_pressure: Scale100::new(50)?,
                    },
                },
            );
        }
        let fixture_digest = digest_json(&(
            "cbb-dynasty/performance-fixture/v1",
            &world,
            &basketball,
            &season,
        ))?;
        Ok(Self {
            world,
            basketball,
            season,
            teams,
            fixture_digest,
        })
    }

    fn detailed_input(&self, index: usize) -> Result<DetailedGameInput, AnyError> {
        let game = self
            .season
            .schedule
            .games
            .get(index)
            .ok_or_else(|| format!("benchmark game index {index} is out of range"))?;
        Ok(DetailedGameInput {
            schema_version: DETAILED_GAME_SCHEMA_VERSION,
            game_id: game.id.clone(),
            save_seed: self.world.save_seed.clone(),
            regulation_periods: self.world.ruleset.game.regulation_periods,
            period_seconds: u16::from(self.world.ruleset.game.period_minutes) * 60,
            overtime_seconds: u16::from(self.world.ruleset.game.overtime_minutes) * 60,
            shot_clock_seconds: self.world.ruleset.game.shot_clock_seconds,
            home: self
                .teams
                .get(&game.home_program_id)
                .ok_or_else(|| format!("missing home benchmark team {}", game.home_program_id))?
                .clone(),
            away: self
                .teams
                .get(&game.away_program_id)
                .ok_or_else(|| format!("missing away benchmark team {}", game.away_program_id))?
                .clone(),
        })
    }
}

pub fn run_performance_evidence(
    profile: BenchmarkProfile,
) -> Result<PerformanceEvidence, AnyError> {
    let fixture = FullWorldFixture::generate()?;
    let fixture_metadata = fixture_metadata(&fixture);
    let mut workloads = vec![
        one_game_workload(&fixture)?,
        national_day_workload(&fixture)?,
        live_game_workload(&fixture)?,
        world_advance_workload(&fixture, 1)?,
        world_advance_workload(&fixture, 7)?,
        regular_season_workload(&fixture, profile)?,
        persistence_workload()?,
        reopen_workload()?,
    ];
    match profile {
        BenchmarkProfile::Smoke => {
            workloads.extend(history_not_run_records());
        }
        BenchmarkProfile::Reference => {
            workloads.extend(history_reference_workloads()?);
        }
    }
    let boundary = audit_native_boundary(Path::new("crates/sim-bindings/src"))?;
    let exact_determinism_passed = workloads
        .iter()
        .filter(|workload| workload.assessment.outcome != "notRun")
        .all(|workload| workload.authority.deterministic_repeat_exact);
    let not_run_workload_count = workloads
        .iter()
        .filter(|workload| workload.assessment.outcome == "notRun")
        .count();
    let executed_workload_count = workloads.len() - not_run_workload_count;
    let scope = EvidenceScope {
        environment_class: "local-uncontrolled-development-host".to_owned(),
        reference_profile_accepted: false,
        release_gate_eligible: false,
        note: "The repository has no accepted reference-desktop record. Absolute addendum timing targets are recorded but are not enforced on this host.".to_owned(),
    };
    let incomplete_evidence = vec![
        "No agreed reference desktop, fixed power profile, or idle-host attestation exists."
            .to_owned(),
        "The product NAPI/utility-process and renderer-responsiveness paths are outside this Rust-only benchmark process."
            .to_owned(),
        "Windows and macOS runtime measurements are absent.".to_owned(),
        "The 100-year history workload is a current isolated soak proxy and does not yet advance every authoritative domain."
            .to_owned(),
    ];
    let mut evidence = PerformanceEvidence {
        schema_version: PERFORMANCE_EVIDENCE_SCHEMA_VERSION,
        evidence_kind: "simulation-performance".to_owned(),
        generated_at: generated_at(),
        profile: profile.as_str().to_owned(),
        command: format!(
            "cargo run --release -p sim-benchmarks --bin performance-evidence -- --profile {}",
            profile.as_str()
        ),
        scope,
        machine: machine_metadata(),
        toolchain: toolchain_metadata(),
        protocol: MeasurementProtocol {
            warmups: DEFAULT_WARMUPS,
            samples: DEFAULT_SAMPLES,
            percentile_method: "nearest-rank over monotonically timed nanosecond samples"
                .to_owned(),
            clock: "std::time::Instant".to_owned(),
            worker_count: 1,
            raw_samples_embedded: true,
        },
        fixture: fixture_metadata,
        boundary,
        workloads,
        overall: OverallAssessment {
            executed_workload_count,
            not_run_workload_count,
            exact_determinism_passed,
            specification_timing_gates_enforced: false,
            release_performance_verified: false,
            incomplete_evidence,
        },
        integrity_digest: String::new(),
    };
    validate_evidence(&evidence)?;
    evidence.integrity_digest = evidence_integrity_digest(&evidence)?;
    Ok(evidence)
}

pub fn write_performance_evidence(
    evidence: &PerformanceEvidence,
    path: &Path,
) -> Result<(), AnyError> {
    validate_evidence(evidence)?;
    if evidence_integrity_digest(evidence)? != evidence.integrity_digest {
        return Err("performance evidence integrity digest is invalid".into());
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let pending = path.with_extension("json.pending");
    let mut bytes = serde_json::to_vec_pretty(evidence)?;
    bytes.push(b'\n');
    fs::write(&pending, bytes)?;
    fs::rename(pending, path)?;
    Ok(())
}

pub fn validate_evidence(evidence: &PerformanceEvidence) -> Result<(), AnyError> {
    if evidence.schema_version != PERFORMANCE_EVIDENCE_SCHEMA_VERSION
        || evidence.evidence_kind != "simulation-performance"
    {
        return Err("unsupported performance evidence envelope".into());
    }
    if evidence.protocol.samples < 5 || evidence.protocol.warmups == 0 {
        return Err(
            "the canonical performance protocol requires one warmup and five samples".into(),
        );
    }
    let required_ids = [
        "single_detailed_game",
        "national_game_day",
        "live_game_chunk_and_command",
        "world_day_364_programs",
        "world_week_364_programs",
        "complete_regular_season",
        "persistence_create_and_reopen",
        "persistence_reopen",
        "history_build_30_year_proxy",
        "history_query_30_year_proxy",
        "history_build_100_year_proxy",
        "history_query_100_year_proxy",
    ];
    for id in required_ids {
        if evidence.workloads.iter().all(|workload| workload.id != id) {
            return Err(format!("performance evidence is missing workload {id}").into());
        }
    }
    for workload in &evidence.workloads {
        let not_run = workload.assessment.outcome == "notRun";
        if not_run != workload.timing.is_none() {
            return Err(format!(
                "workload {} timing and not-run status disagree",
                workload.id
            )
            .into());
        }
        if let Some(timing) = &workload.timing
            && (timing.samples != timing.raw_samples.len()
                || timing.raw_samples.is_empty()
                || timing.min > timing.median
                || timing.median > timing.p95
                || timing.p95 > timing.max)
        {
            return Err(format!("workload {} has invalid timing statistics", workload.id).into());
        }
        if !not_run
            && (!workload.authority.source_input_unchanged
                || !workload.authority.deterministic_repeat_exact
                || !workload.authority.authoritative_output_valid)
        {
            return Err(format!(
                "workload {} failed authority or determinism evidence",
                workload.id
            )
            .into());
        }
        if workload
            .assessment
            .threshold
            .as_ref()
            .is_some_and(|threshold| threshold.enforced_on_this_run)
        {
            return Err("local evidence cannot enforce reference-desktop timing thresholds".into());
        }
    }
    if evidence.scope.release_gate_eligible
        || evidence.overall.specification_timing_gates_enforced
        || evidence.overall.release_performance_verified
    {
        return Err("local performance evidence cannot claim release verification".into());
    }
    Ok(())
}

fn one_game_workload(fixture: &FullWorldFixture) -> Result<WorkloadEvidence, AnyError> {
    let input = fixture.detailed_input(0)?;
    let input_before = digest_json(&input)?;
    let sampled = sample_operation(DEFAULT_WARMUPS, DEFAULT_SAMPLES, || {
        detailed_operation(&input)
    })?;
    let input_after = digest_json(&input)?;
    Ok(executed_workload(
        ExecutedWorkloadSpec {
            id: "single_detailed_game",
            label: "One authoritative detailed game",
            coverage: "full-feature-fixture",
            fixture_counts: counts([
                ("programs", 2),
                ("games", 1),
                (
                    "players",
                    (input.home.players.len() + input.away.players.len()) as u64,
                ),
                (
                    "regulationPeriods",
                    u64::from(input.regulation_periods),
                ),
            ]),
            threshold: None,
            notes: vec![
                "Includes substitutions, fatigue, fouls, box score, shot coordinates, and configured overtime support.".to_owned(),
                "The addendum describes this target qualitatively as effectively instant; no numeric local pass threshold is invented.".to_owned(),
            ],
        },
        sampled,
        input_before,
        input_after,
    ))
}

fn national_day_workload(fixture: &FullWorldFixture) -> Result<WorkloadEvidence, AnyError> {
    let game_count = REFERENCE_GAME_DAY_GAMES.min(fixture.season.schedule.games.len());
    let input_before = fixture.fixture_digest.clone();
    let sampled = sample_operation(DEFAULT_WARMUPS, DEFAULT_SAMPLES, || {
        detailed_games_operation(fixture, game_count)
    })?;
    let input_after = digest_json(&(
        "cbb-dynasty/performance-fixture/v1",
        &fixture.world,
        &fixture.basketball,
        &fixture.season,
    ))?;
    Ok(executed_workload(
        ExecutedWorkloadSpec {
            id: "national_game_day",
            label: "Full national game day",
            coverage: "full-universe-180-game-day",
            fixture_counts: counts([
                (
                    "programs",
                    fixture.world.universe.programs.len() as u64,
                ),
                ("games", game_count as u64),
                (
                    "scheduledSeasonGames",
                    fixture.season.schedule.games.len() as u64,
                ),
            ]),
            threshold: Some(Threshold {
                statistic: "median".to_owned(),
                operator: "lessThan".to_owned(),
                value_nanoseconds: 1_000_000_000,
                specification_source: "Technical Architecture Addendum v0.2 §10".to_owned(),
                enforced_on_this_run: false,
            }),
            notes: vec![
                "Independent games are executed serially to establish a conservative one-worker baseline.".to_owned(),
                "Renderer responsiveness is not measured in this Rust-only process.".to_owned(),
            ],
        },
        sampled,
        input_before,
        input_after,
    ))
}

fn live_game_workload(fixture: &FullWorldFixture) -> Result<WorkloadEvidence, AnyError> {
    let input = fixture.detailed_input(1)?;
    let input_before = digest_json(&input)?;
    let sampled = sample_operation(DEFAULT_WARMUPS, DEFAULT_SAMPLES, || {
        live_game_operation(&input)
    })?;
    let input_after = digest_json(&input)?;
    Ok(executed_workload(
        ExecutedWorkloadSpec {
            id: "live_game_chunk_and_command",
            label: "Live game chunk and coaching command path",
            coverage: "full-feature-fixture",
            fixture_counts: counts([
                ("programs", 2),
                ("games", 1),
                ("coachingCommands", 1),
            ]),
            threshold: None,
            notes: vec![
                "Creates an authoritative Live Coach session, advances to a safe checkpoint, applies one tempo command, and consumes chunks to completion.".to_owned(),
                "This measures the Rust session path, not Electron IPC or NAPI serialization.".to_owned(),
            ],
        },
        sampled,
        input_before,
        input_after,
    ))
}

fn world_advance_workload(
    fixture: &FullWorldFixture,
    days: u16,
) -> Result<WorkloadEvidence, AnyError> {
    let input_before = digest_json(&(&fixture.world, &fixture.season))?;
    let sampled = sample_operation(DEFAULT_WARMUPS, DEFAULT_SAMPLES, || {
        let plan = if days == 7 {
            plan_season_week_advance(&fixture.world, &fixture.season)?
        } else {
            plan_season_advance(&fixture.world, &fixture.season, days, |_| false)?
        };
        Ok(OperationResult {
            output_bytes: serde_json::to_vec(&(&plan.world, &plan.season))?.len() as u64,
            digest: plan.authoritative_digest,
            valid: true,
        })
    })?;
    let input_after = digest_json(&(&fixture.world, &fixture.season))?;
    let (id, label) = if days == 7 {
        (
            "world_week_364_programs",
            "Advance a 364-program world week",
        )
    } else {
        ("world_day_364_programs", "Advance a 364-program world day")
    };
    Ok(executed_workload(
        ExecutedWorkloadSpec {
            id,
            label,
            coverage: "full-universe-calendar-proxy",
            fixture_counts: counts([
                (
                    "programs",
                    fixture.world.universe.programs.len() as u64,
                ),
                ("days", u64::from(days)),
                (
                    "scheduledSeasonGames",
                    fixture.season.schedule.games.len() as u64,
                ),
            ]),
            threshold: None,
            notes: vec![
                "Measures the current authoritative calendar/standings/rankings advance API without changing sim-world implementation.".to_owned(),
                "Recruiting, economy, portal, and development orchestration are not included in this proxy.".to_owned(),
            ],
        },
        sampled,
        input_before,
        input_after,
    ))
}

fn regular_season_workload(
    fixture: &FullWorldFixture,
    profile: BenchmarkProfile,
) -> Result<WorkloadEvidence, AnyError> {
    let required_games = fixture.season.schedule.games.len();
    let measured_games = match profile {
        BenchmarkProfile::Smoke => SMOKE_SEASON_GAMES.min(required_games),
        BenchmarkProfile::Reference => required_games,
    };
    let input_before = fixture.fixture_digest.clone();
    let sampled = sample_operation(DEFAULT_WARMUPS, DEFAULT_SAMPLES, || {
        detailed_games_operation(fixture, measured_games)
    })?;
    let input_after = digest_json(&(
        "cbb-dynasty/performance-fixture/v1",
        &fixture.world,
        &fixture.basketball,
        &fixture.season,
    ))?;
    let coverage = if measured_games == required_games {
        "full-universe-complete-regular-season"
    } else {
        "reduced-smoke-season-slice"
    };
    Ok(executed_workload(
        ExecutedWorkloadSpec {
            id: "complete_regular_season",
            label: "Complete regular season of detailed games",
            coverage,
            fixture_counts: counts([
                (
                    "programs",
                    fixture.world.universe.programs.len() as u64,
                ),
                ("gamesMeasured", measured_games as u64),
                ("gamesRequiredForReference", required_games as u64),
            ]),
            threshold: Some(Threshold {
                statistic: "median".to_owned(),
                operator: "lessThan".to_owned(),
                value_nanoseconds: 5_000_000_000,
                specification_source: "Technical Architecture Addendum v0.2 §10".to_owned(),
                enforced_on_this_run: false,
            }),
            notes: vec![
                if measured_games == required_games {
                    "All generated regular-season games use full roster, coach-strategy, fatigue, foul, substitution, shot-location, and overtime-capable inputs.".to_owned()
                } else {
                    "Smoke intentionally runs only 180 detailed games; use benchmark:reference for the complete 5,642-game fixture.".to_owned()
                },
                "The addendum also requires investigation above 10 seconds on an accepted reference profile; this local host is not that profile.".to_owned(),
            ],
        },
        sampled,
        input_before,
        input_after,
    ))
}

fn persistence_workload() -> Result<WorkloadEvidence, AnyError> {
    let source_world = create_generated_world(PERFORMANCE_SEED, PERFORMANCE_START_SEASON)?;
    let source_basketball = generate_basketball_snapshot(
        &source_world.universe,
        &source_world.ruleset,
        PERFORMANCE_SEED,
    )?;
    let expected_digest = authoritative_save_digest(&source_world, &source_basketball)?;
    let input_before = digest_json(&(&source_world, &source_basketball))?;
    let directory = tempfile::tempdir()?;
    let mut sequence = 0_u16;
    let sampled = sample_operation(DEFAULT_WARMUPS, DEFAULT_SAMPLES, || {
        sequence = sequence.saturating_add(1);
        let path = directory.path().join(format!("create-{sequence}.sqlite"));
        let mut store = SaveStore::open(&path)?;
        store.create_generated_world(PERFORMANCE_SEED, PERFORMANCE_START_SEASON)?;
        if !store.journal_mode()?.eq_ignore_ascii_case("wal") {
            return Err("benchmark save is not using WAL".into());
        }
        drop(store);
        let reopened = SaveStore::open(&path)?;
        let snapshot = reopened.load_authoritative_save_snapshot()?;
        let valid = snapshot.authoritative_digest == expected_digest;
        Ok(OperationResult {
            digest: snapshot.authoritative_digest,
            output_bytes: fs::metadata(&path)?.len(),
            valid,
        })
    })?;
    let input_after = digest_json(&(&source_world, &source_basketball))?;
    Ok(executed_workload(
        ExecutedWorkloadSpec {
            id: "persistence_create_and_reopen",
            label: "Persist and reopen a full generated save",
            coverage: "full-universe-sqlite-wal-proxy",
            fixture_counts: counts([
                ("programs", source_world.universe.programs.len() as u64),
                ("players", source_basketball.players.len() as u64),
                ("reopensPerSample", 1),
            ]),
            threshold: None,
            notes: vec![
                "Uses the existing public SaveStore API and WAL configuration; no sim-world persistence implementation was changed.".to_owned(),
                "This is an in-process SQLite proxy, not the Electron utility-process persistence journey.".to_owned(),
            ],
        },
        sampled,
        input_before,
        input_after,
    ))
}

fn reopen_workload() -> Result<WorkloadEvidence, AnyError> {
    let directory = tempfile::tempdir()?;
    let path = directory.path().join("reopen.sqlite");
    let mut store = SaveStore::open(&path)?;
    let world = store.create_generated_world(PERFORMANCE_SEED, PERFORMANCE_START_SEASON)?;
    let expected = store
        .load_authoritative_save_snapshot()?
        .authoritative_digest;
    drop(store);
    let input_before = digest_json(&world)?;
    let sampled = sample_operation(DEFAULT_WARMUPS, DEFAULT_SAMPLES, || {
        let reopened = SaveStore::open(&path)?;
        let snapshot = reopened.load_authoritative_save_snapshot()?;
        Ok(OperationResult {
            digest: snapshot.authoritative_digest.clone(),
            output_bytes: serde_json::to_vec(&(&snapshot.world, &snapshot.basketball))?.len()
                as u64,
            valid: snapshot.authoritative_digest == expected,
        })
    })?;
    let input_after = digest_json(&world)?;
    Ok(executed_workload(
        ExecutedWorkloadSpec {
            id: "persistence_reopen",
            label: "Reopen and validate a full generated save",
            coverage: "full-universe-sqlite-wal-proxy",
            fixture_counts: counts([
                ("programs", world.universe.programs.len() as u64),
                ("reopensPerSample", 1),
            ]),
            threshold: None,
            notes: vec![
                "The measured operation opens SQLite, validates migrations and authoritative payloads, and materializes the world and basketball snapshots.".to_owned(),
            ],
        },
        sampled,
        input_before,
        input_after,
    ))
}

fn detailed_operation(input: &DetailedGameInput) -> Result<OperationResult, AnyError> {
    let result = simulate_detailed_game(input)?;
    detailed_result_operation(input, &result)
}

fn detailed_result_operation(
    input: &DetailedGameInput,
    result: &DetailedGameResult,
) -> Result<OperationResult, AnyError> {
    Ok(OperationResult {
        digest: result.authoritative_digest.clone(),
        output_bytes: serde_json::to_vec(result)?.len() as u64,
        valid: sim_core::verify_detailed_game_digest(result)
            && sim_core::reconcile_detailed_game(input, result).is_ok(),
    })
}

fn detailed_games_operation(
    fixture: &FullWorldFixture,
    game_count: usize,
) -> Result<OperationResult, AnyError> {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-dynasty/performance-detailed-games/v1");
    let mut output_bytes = 0_u64;
    let mut valid = true;
    for index in 0..game_count {
        let input = fixture.detailed_input(index)?;
        let result = simulate_detailed_game(&input)?;
        valid &= sim_core::verify_detailed_game_digest(&result)
            && sim_core::reconcile_detailed_game(&input, &result).is_ok();
        update_digest_component(&mut hasher, result.authoritative_digest.as_bytes());
        output_bytes = output_bytes.saturating_add(serde_json::to_vec(&result)?.len() as u64);
    }
    Ok(OperationResult {
        digest: hasher.finalize().to_hex().to_string(),
        output_bytes,
        valid,
    })
}

fn live_game_operation(input: &DetailedGameInput) -> Result<OperationResult, AnyError> {
    let mut session = LiveGameSession::create(input.clone(), GameExperienceMode::LiveCoach)?;
    loop {
        let chunk = session.advance(8)?;
        if chunk.session.status == LiveGameSessionStatus::AwaitingCommand {
            session.submit_command(GameCommand {
                team_id: input.home.program_id.clone(),
                kind: GameCommandKind::SetTempo {
                    pace: PacePreference::Fast,
                },
            })?;
            break;
        }
        if chunk.session.status == LiveGameSessionStatus::Complete {
            return Err("live benchmark completed before exposing a command checkpoint".into());
        }
    }
    let result = loop {
        let chunk = session.advance(8)?;
        if let Some(result) = chunk.final_result {
            break result;
        }
    };
    let command_events = result
        .events
        .iter()
        .filter(|event| matches!(event.kind, GameEventKind::CommandApplied { .. }))
        .count();
    let operation = detailed_result_operation(input, &result)?;
    Ok(OperationResult {
        valid: operation.valid && command_events == 1,
        ..operation
    })
}

fn sample_operation(
    warmups: usize,
    samples: usize,
    mut operation: impl FnMut() -> Result<OperationResult, AnyError>,
) -> Result<SampledOperation, AnyError> {
    for _ in 0..warmups {
        let warmed = operation()?;
        if !warmed.valid {
            return Err("benchmark warmup produced invalid authoritative output".into());
        }
    }
    let mut raw = Vec::with_capacity(samples);
    let mut results = Vec::with_capacity(samples);
    for _ in 0..samples {
        let started = Instant::now();
        let result = operation()?;
        let nanos = u64::try_from(started.elapsed().as_nanos()).unwrap_or(u64::MAX);
        raw.push(nanos);
        results.push(result);
    }
    let first = results
        .first()
        .ok_or("benchmark protocol requires at least one sample")?
        .clone();
    let last = results
        .last()
        .ok_or("benchmark protocol requires at least one sample")?
        .clone();
    let all_digests_exact = results.iter().all(|result| result.digest == first.digest);
    let all_outputs_valid = results.iter().all(|result| result.valid);
    Ok(SampledOperation {
        timing: timing_statistics(warmups, raw),
        first,
        last,
        all_digests_exact,
        all_outputs_valid,
    })
}

fn executed_workload(
    spec: ExecutedWorkloadSpec<'_>,
    sampled: SampledOperation,
    input_before: String,
    input_after: String,
) -> WorkloadEvidence {
    let source_input_unchanged = input_before == input_after;
    let deterministic_repeat_exact =
        sampled.all_digests_exact && sampled.first.digest == sampled.last.digest;
    WorkloadEvidence {
        id: spec.id.to_owned(),
        label: spec.label.to_owned(),
        coverage: spec.coverage.to_owned(),
        fixture_counts: spec.fixture_counts,
        timing: Some(sampled.timing),
        memory: MemoryObservation {
            process_peak_rss_bytes_after: process_peak_rss_bytes(),
            serialized_output_bytes: Some(sampled.last.output_bytes),
            retained_memory_proxy_series_bytes: Vec::new(),
            caveat: "Linux VmHWM, when available, is the cumulative process high-water mark after this workload; it is not an isolated allocator peak.".to_owned(),
        },
        authority: AuthorityEvidence {
            source_input_digest_before: input_before,
            source_input_digest_after: input_after,
            source_input_unchanged,
            output_digest: sampled.first.digest,
            repeated_output_digest: sampled.last.digest,
            deterministic_repeat_exact,
            authoritative_output_valid: sampled.all_outputs_valid,
        },
        assessment: WorkloadAssessment {
            outcome: "measuredBaseline".to_owned(),
            gate: if spec.threshold.is_some() {
                "specifiedReferenceTimingTarget".to_owned()
            } else {
                "noNumericSpecificationThreshold".to_owned()
            },
            threshold: spec.threshold,
            rationale: "Recorded on an uncontrolled local development host; absolute timing cannot satisfy or fail the agreed-reference-desktop gate.".to_owned(),
        },
        notes: spec.notes,
    }
}

fn history_not_run_records() -> Vec<WorkloadEvidence> {
    [
        (
            "history_build_30_year_proxy",
            "Build optimized 30-year history proxy",
            30_u64,
        ),
        (
            "history_query_30_year_proxy",
            "Query optimized 30-year history proxy",
            30_u64,
        ),
        (
            "history_build_100_year_proxy",
            "Build optimized 100-year history proxy",
            100_u64,
        ),
        (
            "history_query_100_year_proxy",
            "Query optimized 100-year history proxy",
            100_u64,
        ),
    ]
    .into_iter()
    .map(|(id, label, years)| WorkloadEvidence {
        id: id.to_owned(),
        label: label.to_owned(),
        coverage: "not-run-in-smoke-profile".to_owned(),
        fixture_counts: counts([("logicalYears", years), ("programsPerYear", 364)]),
        timing: None,
        memory: MemoryObservation {
            process_peak_rss_bytes_after: process_peak_rss_bytes(),
            serialized_output_bytes: None,
            retained_memory_proxy_series_bytes: Vec::new(),
            caveat: "The short smoke profile does not execute long-horizon workloads.".to_owned(),
        },
        authority: AuthorityEvidence {
            source_input_digest_before: String::new(),
            source_input_digest_after: String::new(),
            source_input_unchanged: false,
            output_digest: String::new(),
            repeated_output_digest: String::new(),
            deterministic_repeat_exact: false,
            authoritative_output_valid: false,
        },
        assessment: WorkloadAssessment {
            outcome: "notRun".to_owned(),
            gate: "optInReferenceWorkload".to_owned(),
            threshold: None,
            rationale: "Run npm run benchmark:reference to execute this expensive workload."
                .to_owned(),
        },
        notes: vec![
            "Absence from the smoke run is explicit and cannot be interpreted as a pass."
                .to_owned(),
        ],
    })
    .collect()
}

#[cfg(feature = "reference")]
fn history_reference_workloads() -> Result<Vec<WorkloadEvidence>, AnyError> {
    let config_digest = digest_json(&(
        "cbb-dynasty/performance-history-config/v1",
        PERFORMANCE_SEED,
        PERFORMANCE_START_SEASON,
        [30_u16, 100_u16],
        sim_world::DEFAULT_PROGRAM_COUNT,
    ))?;
    let overall_started = Instant::now();
    let mut history = HistoryStore::default();
    let mut archive_inputs = Vec::<SeasonArchiveInput>::new();
    let mut memory_proxy_series = Vec::<u64>::new();
    let mut records = Vec::new();
    let cohorts = [
        (PERFORMANCE_START_SEASON, 30_u16),
        (2056, 30),
        (2086, 30),
        (2116, 10),
    ];
    let mut completed_years = 0_u16;
    for (start_season, years) in cohorts {
        let temporary = tempfile::tempdir()?;
        let config = SoakConfig {
            schema_version: 1,
            seed: PERFORMANCE_SEED,
            start_season,
            years,
            expected_programs: sim_world::DEFAULT_PROGRAM_COUNT,
            result_batch_size: 256,
            detailed_games_per_year: 1,
        };
        let report = run_soak(config, temporary.path(), |_| {})?;
        memory_proxy_series.extend(report.years.iter().map(|year| year.memory_proxy_bytes));
        for year in start_season..start_season.saturating_add(years) {
            let delta_path = temporary
                .path()
                .join(format!("history/history-delta-{year}.json"));
            let manifest = HistoryDeltaManifest::read_from(&delta_path)?;
            archive_inputs.push(manifest.archive_input.clone());
            history = archive_season(&history, &manifest.archive_input)?;
            completed_years = completed_years.saturating_add(1);
            if completed_years == 30 {
                records.extend(history_checkpoint_records(
                    30,
                    overall_started.elapsed(),
                    &history,
                    &archive_inputs,
                    &memory_proxy_series,
                    &config_digest,
                )?);
            }
        }
    }
    if completed_years != 100 {
        return Err(
            format!("history reference built {completed_years} years, expected 100").into(),
        );
    }
    records.extend(history_checkpoint_records(
        100,
        overall_started.elapsed(),
        &history,
        &archive_inputs,
        &memory_proxy_series,
        &config_digest,
    )?);
    Ok(records)
}

#[cfg(not(feature = "reference"))]
fn history_reference_workloads() -> Result<Vec<WorkloadEvidence>, AnyError> {
    Err("the reference profile requires cargo feature `reference`".into())
}

#[cfg(feature = "reference")]
fn history_checkpoint_records(
    years: u16,
    build_elapsed: std::time::Duration,
    history: &HistoryStore,
    archive_inputs: &[SeasonArchiveInput],
    memory_proxy_series: &[u64],
    config_digest: &str,
) -> Result<Vec<WorkloadEvidence>, AnyError> {
    if history.archives.len() != usize::from(years) || !verify_history_digest(history) {
        return Err(format!("invalid {years}-year history checkpoint").into());
    }
    let replayed = archive_inputs
        .iter()
        .take(usize::from(years))
        .try_fold(HistoryStore::default(), |current, input| {
            archive_season(&current, input)
        })?;
    if replayed.authoritative_digest != history.authoritative_digest {
        return Err(format!("{years}-year optimized history replay is not exact").into());
    }
    let serialized_bytes = serde_json::to_vec(history)?.len() as u64;
    let build_timing = timing_statistics(
        0,
        vec![u64::try_from(build_elapsed.as_nanos()).unwrap_or(u64::MAX)],
    );
    let build = WorkloadEvidence {
        id: format!("history_build_{years}_year_proxy"),
        label: format!("Build optimized {years}-year history proxy"),
        coverage: "full-universe-isolated-soak-proxy".to_owned(),
        fixture_counts: counts([
            ("logicalYears", u64::from(years)),
            ("programsPerYear", sim_world::DEFAULT_PROGRAM_COUNT as u64),
            ("archives", history.archives.len() as u64),
        ]),
        timing: Some(build_timing),
        memory: MemoryObservation {
            process_peak_rss_bytes_after: process_peak_rss_bytes(),
            serialized_output_bytes: Some(serialized_bytes),
            retained_memory_proxy_series_bytes: memory_proxy_series
                .iter()
                .copied()
                .take(usize::from(years))
                .collect(),
            caveat: "The series is sim-soak serialized live-state size per year; VmHWM is only the cumulative process high-water mark. No allocator ceiling ADR exists yet.".to_owned(),
        },
        authority: AuthorityEvidence {
            source_input_digest_before: config_digest.to_owned(),
            source_input_digest_after: config_digest.to_owned(),
            source_input_unchanged: true,
            output_digest: history.authoritative_digest.clone(),
            repeated_output_digest: replayed.authoritative_digest,
            deterministic_repeat_exact: true,
            authoritative_output_valid: true,
        },
        assessment: WorkloadAssessment {
            outcome: "measuredBaseline".to_owned(),
            gate: if years == 100 {
                "specifiedQualitativeMemoryAndValidityGate".to_owned()
            } else {
                "AS25ProxyNotAcceptance".to_owned()
            },
            threshold: None,
            rationale: "The current isolated soak/history chain is valid and exactly replayable, but it omits some authoritative domains and lacks per-year allocator/RSS sampling; it cannot establish the no-unbounded-growth release gate.".to_owned(),
        },
        notes: vec![
            "Build timing is one expensive unattended observation (zero warmups), an explicit exception to the five-sample latency protocol.".to_owned(),
            "Annual delta manifests are replayed into one canonical history and temporary bulk artifacts are discarded.".to_owned(),
        ],
    };
    let entity = history
        .program_index
        .first()
        .map(|entry| HistoricalEntity::Program(entry.program_id.clone()));
    let query = HistoryQuery {
        entity,
        season_id: None,
        award_kind: None,
        record_scope: None,
        text: None,
    };
    let query_input_before = digest_json(&(history.authoritative_digest.as_str(), &query))?;
    let sampled = sample_operation(DEFAULT_WARMUPS, DEFAULT_SAMPLES, || {
        let hits = search_history(history, &query)?;
        Ok(OperationResult {
            digest: digest_json(&hits)?,
            output_bytes: serde_json::to_vec(&hits)?.len() as u64,
            valid: !hits.is_empty() && verify_history_digest(history),
        })
    })?;
    let query_input_after = digest_json(&(history.authoritative_digest.as_str(), &query))?;
    let query_record = executed_workload(
        ExecutedWorkloadSpec {
            id: &format!("history_query_{years}_year_proxy"),
            label: &format!("Query optimized {years}-year history proxy"),
            coverage: "full-universe-isolated-history-query-proxy",
            fixture_counts: counts([
                ("logicalYears", u64::from(years)),
                ("archives", history.archives.len() as u64),
                (
                    "programIndexEntries",
                    history.program_index.len() as u64,
                ),
            ]),
            threshold: None,
            notes: vec![
                "Uses the public validated history query API against the optimized annual-delta reconstruction.".to_owned(),
                "No accepted history-query latency threshold exists; this is a measured baseline.".to_owned(),
            ],
        },
        sampled,
        query_input_before,
        query_input_after,
    );
    Ok(vec![build, query_record])
}

fn timing_statistics(warmups: usize, raw_samples: Vec<u64>) -> TimingStatistics {
    let mut sorted = raw_samples.clone();
    sorted.sort_unstable();
    let count = sorted.len();
    let median = sorted[(count - 1) / 2];
    let p95_index = (95 * count).div_ceil(100).saturating_sub(1);
    TimingStatistics {
        unit: "nanoseconds".to_owned(),
        warmups,
        samples: raw_samples.len(),
        min: sorted[0],
        median,
        p95: sorted[p95_index],
        max: sorted[count - 1],
        raw_samples,
    }
}

fn fixture_metadata(fixture: &FullWorldFixture) -> FixtureMetadata {
    let players_per_roster = fixture
        .basketball
        .rosters
        .first()
        .map_or(0, |roster| roster.player_ids.len());
    FixtureMetadata {
        seed: PERFORMANCE_SEED,
        start_season: PERFORMANCE_START_SEASON,
        generator_version: fixture.world.universe.generator_version.clone(),
        rng_version: fixture.world.universe.rng_version.clone(),
        ruleset_version: fixture.world.ruleset.version.clone(),
        simulation_version: sim_models::SIMULATION_VERSION.to_owned(),
        program_count: fixture.world.universe.programs.len(),
        conference_count: fixture.world.universe.conferences.len(),
        player_count: fixture.basketball.players.len(),
        coach_count: fixture.basketball.coaches.len(),
        scheduled_game_count: fixture.season.schedule.games.len(),
        players_per_roster,
        regulation_possessions_range: "approximately 130–150 combined possessions".to_owned(),
        fixture_digest: fixture.fixture_digest.clone(),
    }
}

fn machine_metadata() -> MachineMetadata {
    MachineMetadata {
        operating_system: operating_system(),
        architecture: std::env::consts::ARCH.to_owned(),
        cpu_model: cpu_model(),
        logical_cpu_count: std::thread::available_parallelism().map_or(1, usize::from),
        total_memory_bytes: total_memory_bytes(),
        peak_rss_source: if cfg!(target_os = "linux") {
            "/proc/self/status VmHWM".to_owned()
        } else {
            "unavailable on this platform".to_owned()
        },
    }
}

fn toolchain_metadata() -> ToolchainMetadata {
    let git_commit = command_output("git", &["rev-parse", "HEAD"])
        .unwrap_or_else(|| "uncommitted-no-head".to_owned());
    let git_worktree_clean = Command::new("git")
        .args(["status", "--porcelain"])
        .output()
        .is_ok_and(|output| output.status.success() && output.stdout.is_empty());
    ToolchainMetadata {
        rustc: command_output("rustc", &["-Vv"]).unwrap_or_else(|| "unknown".to_owned()),
        cargo: command_output("cargo", &["-V"]).unwrap_or_else(|| "unknown".to_owned()),
        package_version: env!("CARGO_PKG_VERSION").to_owned(),
        git_commit,
        git_worktree_clean,
        build_mode: if cfg!(debug_assertions) {
            "debug".to_owned()
        } else {
            "release".to_owned()
        },
    }
}

fn operating_system() -> String {
    let release = fs::read_to_string("/etc/os-release").unwrap_or_default();
    release
        .lines()
        .find_map(|line| line.strip_prefix("PRETTY_NAME="))
        .map(|value| value.trim_matches('"').to_owned())
        .unwrap_or_else(|| std::env::consts::OS.to_owned())
}

fn cpu_model() -> String {
    let cpuinfo = fs::read_to_string("/proc/cpuinfo").unwrap_or_default();
    cpuinfo
        .lines()
        .find_map(|line| line.strip_prefix("model name"))
        .and_then(|value| {
            value
                .split_once(':')
                .map(|(_, model)| model.trim().to_owned())
        })
        .unwrap_or_else(|| "unknown".to_owned())
}

fn total_memory_bytes() -> Option<u64> {
    let meminfo = fs::read_to_string("/proc/meminfo").ok()?;
    let kib = meminfo
        .lines()
        .find_map(|line| line.strip_prefix("MemTotal:"))?
        .split_whitespace()
        .next()?
        .parse::<u64>()
        .ok()?;
    kib.checked_mul(1024)
}

fn process_peak_rss_bytes() -> Option<u64> {
    let status = fs::read_to_string("/proc/self/status").ok()?;
    let kib = status
        .lines()
        .find_map(|line| line.strip_prefix("VmHWM:"))?
        .split_whitespace()
        .next()?
        .parse::<u64>()
        .ok()?;
    kib.checked_mul(1024)
}

fn audit_native_boundary(directory: &Path) -> Result<BoundaryEvidence, AnyError> {
    let mut files = fs::read_dir(directory)?
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|extension| extension == "rs"))
        .collect::<Vec<_>>();
    files.sort();
    let mut source_hasher = Sha256::new();
    let mut exports = Vec::new();
    for path in &files {
        let source = fs::read_to_string(path)?;
        source_hasher.update(path.to_string_lossy().as_bytes());
        source_hasher.update([0]);
        source_hasher.update(source.as_bytes());
        let lines = source.lines().collect::<Vec<_>>();
        for (index, line) in lines.iter().enumerate() {
            if line.contains("#[napi") {
                let window = lines
                    .iter()
                    .skip(index)
                    .take(4)
                    .copied()
                    .collect::<Vec<_>>()
                    .join(" ");
                if let Some(name) = extract_napi_name(&window) {
                    exports.push(name);
                }
            }
        }
    }
    exports.sort();
    exports.dedup();
    let prohibited_per_possession_export_found = exports.iter().any(|export| {
        let lower = export.to_ascii_lowercase();
        ["possession", "shot", "rebound", "pass", "movement"]
            .iter()
            .any(|term| lower.contains(term))
    });
    Ok(BoundaryEvidence {
        benchmark_execution_path: "direct coarse Rust APIs".to_owned(),
        product_napi_path_exercised: false,
        observed_native_calls_per_possession: 0,
        source_audit_performed: true,
        prohibited_per_possession_export_found,
        napi_exports: exports,
        audited_source_digest: Some(format!("{:x}", source_hasher.finalize())),
        caveat: "The source audit proves that current NAPI exports are coarse by name and that this runner makes no NAPI calls. It does not measure Electron IPC, serialization, or renderer responsiveness.".to_owned(),
    })
}

fn extract_napi_name(window: &str) -> Option<String> {
    if let Some(start) = window.find("js_name = \"") {
        let value = &window[start + "js_name = \"".len()..];
        return value.split('"').next().map(str::to_owned);
    }
    let marker = "pub fn ";
    let start = window.find(marker)?;
    let value = &window[start + marker.len()..];
    Some(
        value
            .split(|character: char| !(character.is_ascii_alphanumeric() || character == '_'))
            .next()?
            .to_owned(),
    )
}

fn command_output(program: &str, arguments: &[&str]) -> Option<String> {
    let output = Command::new(program).args(arguments).output().ok()?;
    if !output.status.success() {
        return None;
    }
    Some(String::from_utf8_lossy(&output.stdout).trim().to_owned())
}

fn generated_at() -> String {
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |duration| duration.as_secs());
    format!("unix:{seconds}")
}

fn counts<const N: usize>(values: [(&str, u64); N]) -> BTreeMap<String, u64> {
    values
        .into_iter()
        .map(|(name, value)| (name.to_owned(), value))
        .collect()
}

fn digest_json(value: &impl Serialize) -> Result<String, AnyError> {
    Ok(blake3::hash(&serde_json::to_vec(value)?)
        .to_hex()
        .to_string())
}

fn update_digest_component(hasher: &mut blake3::Hasher, bytes: &[u8]) {
    hasher.update(&(bytes.len() as u64).to_le_bytes());
    hasher.update(bytes);
}

fn evidence_integrity_digest(evidence: &PerformanceEvidence) -> Result<String, AnyError> {
    let mut unsigned = evidence.clone();
    unsigned.integrity_digest.clear();
    Ok(format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(&unsigned)?)
    ))
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use super::{
        AuthorityEvidence, BoundaryEvidence, EvidenceScope, FixtureMetadata, MachineMetadata,
        MeasurementProtocol, MemoryObservation, OverallAssessment,
        PERFORMANCE_EVIDENCE_SCHEMA_VERSION, PerformanceEvidence, TimingStatistics,
        ToolchainMetadata, WorkloadAssessment, WorkloadEvidence, evidence_integrity_digest,
        extract_napi_name, timing_statistics, validate_evidence,
    };

    // Sample the actual generator, including its minute plans and opposing
    // coaching schemes, alongside the uniform-roster balance experiments.
    #[test]
    fn generated_rotations_produce_college_scores() {
        let fixture = super::FullWorldFixture::generate().unwrap();
        let mut trips = 0u32;
        let mut points = 0u32;
        let mut seconds = 0u32;
        let mut games = 0;
        for index in (0..fixture.season.schedule.games.len()).step_by(17) {
            let mut input = fixture.detailed_input(index).unwrap();
            for team in [&mut input.home, &mut input.away] {
                let plan = fixture
                    .basketball
                    .rotations
                    .iter()
                    .find(|r| r.program_id == team.program_id)
                    .unwrap();
                team.starters = plan.opening_five().unwrap();
                team.rotation = Some(plan.clone());
            }
            let result = super::simulate_detailed_game(&input).unwrap();
            trips += u32::from(result.home.possessions + result.away.possessions);
            points += u32::from(result.home.points + result.away.points);
            seconds += 2400 + u32::from(result.overtime_periods) * 300;
            games += 1;
        }
        let pace = 1200.0 * f64::from(trips) / f64::from(seconds);
        let efficiency = 100.0 * f64::from(points) / f64::from(trips);
        eprintln!(
            "generated games {games}, pace {pace:.2}, efficiency {efficiency:.2}, team points {:.2}",
            f64::from(points) / f64::from(games * 2)
        );
        assert!((62.0..=72.0).contains(&pace));
        assert!((100.0..=114.0).contains(&efficiency));
    }

    #[test]
    fn nearest_rank_statistics_are_stable() {
        let timing = timing_statistics(1, vec![50, 10, 30, 20, 40]);
        assert_eq!(timing.min, 10);
        assert_eq!(timing.median, 30);
        assert_eq!(timing.p95, 50);
        assert_eq!(timing.max, 50);
    }

    #[test]
    fn napi_export_names_are_extracted_without_a_parser_dependency() {
        assert_eq!(
            extract_napi_name(
                "#[napi(js_name = \"simulateGame\")] pub fn simulate_game(input: String)"
            )
            .as_deref(),
            Some("simulateGame")
        );
    }

    #[test]
    fn evidence_schema_and_integrity_are_self_consistent() {
        let mut evidence = schema_fixture();
        evidence.integrity_digest = evidence_integrity_digest(&evidence).expect("integrity digest");
        assert_eq!(evidence.schema_version, PERFORMANCE_EVIDENCE_SCHEMA_VERSION);
        validate_evidence(&evidence).expect("valid evidence");
        assert_eq!(
            evidence_integrity_digest(&evidence).expect("integrity digest"),
            evidence.integrity_digest
        );
        let json = serde_json::to_vec(&evidence).expect("serialize evidence");
        let restored: PerformanceEvidence =
            serde_json::from_slice(&json).expect("strict evidence round trip");
        assert_eq!(restored, evidence);
        assert!(!evidence.scope.release_gate_eligible);
        assert!(!evidence.overall.release_performance_verified);
    }

    fn schema_fixture() -> PerformanceEvidence {
        let ids = [
            "single_detailed_game",
            "national_game_day",
            "live_game_chunk_and_command",
            "world_day_364_programs",
            "world_week_364_programs",
            "complete_regular_season",
            "persistence_create_and_reopen",
            "persistence_reopen",
            "history_build_30_year_proxy",
            "history_query_30_year_proxy",
            "history_build_100_year_proxy",
            "history_query_100_year_proxy",
        ];
        let workloads = ids
            .into_iter()
            .map(|id| WorkloadEvidence {
                id: id.to_owned(),
                label: id.to_owned(),
                coverage: "fixture".to_owned(),
                fixture_counts: BTreeMap::new(),
                timing: Some(TimingStatistics {
                    unit: "nanoseconds".to_owned(),
                    warmups: 1,
                    samples: 5,
                    raw_samples: vec![1, 2, 3, 4, 5],
                    min: 1,
                    median: 3,
                    p95: 5,
                    max: 5,
                }),
                memory: MemoryObservation {
                    process_peak_rss_bytes_after: None,
                    serialized_output_bytes: Some(1),
                    retained_memory_proxy_series_bytes: Vec::new(),
                    caveat: "fixture".to_owned(),
                },
                authority: AuthorityEvidence {
                    source_input_digest_before: "a".repeat(64),
                    source_input_digest_after: "a".repeat(64),
                    source_input_unchanged: true,
                    output_digest: "b".repeat(64),
                    repeated_output_digest: "b".repeat(64),
                    deterministic_repeat_exact: true,
                    authoritative_output_valid: true,
                },
                assessment: WorkloadAssessment {
                    outcome: "measuredBaseline".to_owned(),
                    gate: "fixture".to_owned(),
                    threshold: None,
                    rationale: "fixture".to_owned(),
                },
                notes: Vec::new(),
            })
            .collect();
        PerformanceEvidence {
            schema_version: PERFORMANCE_EVIDENCE_SCHEMA_VERSION,
            evidence_kind: "simulation-performance".to_owned(),
            generated_at: "unix:0".to_owned(),
            profile: "smoke".to_owned(),
            command: "fixture".to_owned(),
            scope: EvidenceScope {
                environment_class: "local-uncontrolled-development-host".to_owned(),
                reference_profile_accepted: false,
                release_gate_eligible: false,
                note: "fixture".to_owned(),
            },
            machine: MachineMetadata {
                operating_system: "fixture".to_owned(),
                architecture: "fixture".to_owned(),
                cpu_model: "fixture".to_owned(),
                logical_cpu_count: 1,
                total_memory_bytes: None,
                peak_rss_source: "fixture".to_owned(),
            },
            toolchain: ToolchainMetadata {
                rustc: "fixture".to_owned(),
                cargo: "fixture".to_owned(),
                package_version: "0.1.0".to_owned(),
                git_commit: "fixture".to_owned(),
                git_worktree_clean: false,
                build_mode: "release".to_owned(),
            },
            protocol: MeasurementProtocol {
                warmups: 1,
                samples: 5,
                percentile_method: "fixture".to_owned(),
                clock: "fixture".to_owned(),
                worker_count: 1,
                raw_samples_embedded: true,
            },
            fixture: FixtureMetadata {
                seed: 1,
                start_season: 2026,
                generator_version: "fixture".to_owned(),
                rng_version: "fixture".to_owned(),
                ruleset_version: "fixture".to_owned(),
                simulation_version: "fixture".to_owned(),
                program_count: 364,
                conference_count: 28,
                player_count: 4_732,
                coach_count: 364,
                scheduled_game_count: 5_642,
                players_per_roster: 13,
                regulation_possessions_range: "fixture".to_owned(),
                fixture_digest: "c".repeat(64),
            },
            boundary: BoundaryEvidence {
                benchmark_execution_path: "direct coarse Rust APIs".to_owned(),
                product_napi_path_exercised: false,
                observed_native_calls_per_possession: 0,
                source_audit_performed: true,
                prohibited_per_possession_export_found: false,
                napi_exports: vec!["simulateGame".to_owned()],
                audited_source_digest: Some("d".repeat(64)),
                caveat: "fixture".to_owned(),
            },
            workloads,
            overall: OverallAssessment {
                executed_workload_count: 12,
                not_run_workload_count: 0,
                exact_determinism_passed: true,
                specification_timing_gates_enforced: false,
                release_performance_verified: false,
                incomplete_evidence: vec!["fixture".to_owned()],
            },
            integrity_digest: String::new(),
        }
    }
}
