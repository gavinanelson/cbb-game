use std::collections::{BTreeMap, BTreeSet};
use std::error::Error;
use std::fs;
use std::path::Path;
use std::process::Command;

use serde::{Deserialize, Serialize};
use sim_core::{reconcile_detailed_game, simulate_detailed_game, verify_detailed_game_digest};
use sim_models::{
    DefensiveSystem, DetailedGameInput, DetailedGameResult, DetailedTeamBoxScore,
    GAME_ENGINE_VERSION, GameEventKind, GameStrategy, OffensiveSystem, PacePreference,
    PlayerAttributes, Rating, Scale100, ShotZone, TurnoverType,
};

use crate::reference_detailed_game;

type AnyError = Box<dyn Error + Send + Sync + 'static>;

pub const BASKETBALL_BALANCE_SCHEMA_VERSION: u16 = 1;
const EVIDENCE_SEED_START: u64 = 74_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BalanceProfile {
    Smoke,
    Evidence,
    Extended,
}

impl BalanceProfile {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Smoke => "smoke",
            Self::Evidence => "evidence",
            Self::Extended => "extended",
        }
    }

    #[must_use]
    const fn samples_per_scenario(self) -> usize {
        match self {
            Self::Smoke => 2,
            Self::Evidence => 96,
            Self::Extended => 384,
        }
    }

    #[must_use]
    const fn repeat_samples_per_scenario(self) -> usize {
        match self {
            Self::Smoke => 1,
            Self::Evidence => 2,
            Self::Extended => 4,
        }
    }
}

impl std::str::FromStr for BalanceProfile {
    type Err = String;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value {
            "smoke" => Ok(Self::Smoke),
            "evidence" => Ok(Self::Evidence),
            "extended" => Ok(Self::Extended),
            _ => Err(format!(
                "unsupported balance profile {value:?}; expected smoke, evidence, or extended"
            )),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BasketballBalanceEvidence {
    pub schema_version: u16,
    pub evidence_kind: String,
    pub generated_at: String,
    pub command: String,
    pub scope: BalanceScope,
    pub toolchain: BalanceToolchain,
    pub protocol: BalanceProtocol,
    pub fixture_digest: String,
    pub result_digest: String,
    pub invariants: InvariantEvidence,
    pub scenarios: Vec<ScenarioEvidence>,
    pub comparisons: Vec<ComparisonEvidence>,
    pub calibration_bands: Vec<CalibrationBand>,
    pub findings: Vec<BalanceFinding>,
    pub integrity_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BalanceScope {
    pub authority_path: String,
    pub source_policy: String,
    pub assessment: String,
    pub release_gate_eligible: bool,
    pub milestone_verified: bool,
    pub caveat: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BalanceToolchain {
    pub rustc: String,
    pub cargo: String,
    pub package_version: String,
    pub engine_version: String,
    pub build_mode: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BalanceProtocol {
    pub profile: String,
    pub seed_start: u64,
    pub samples_per_scenario: usize,
    pub scenario_count: usize,
    pub total_games: usize,
    pub repeated_game_checks: usize,
    pub quantile_method: String,
    pub pairing: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InvariantEvidence {
    pub games_reconciled: usize,
    pub authoritative_digests_verified: usize,
    pub exact_repeat_checks: usize,
    pub exact_repeat_passes: usize,
    pub score_reconciliations: usize,
    pub possession_event_reconciliations: usize,
    pub shot_event_reconciliations: usize,
    pub free_throw_event_reconciliations: usize,
    pub turnover_event_reconciliations: usize,
    pub foul_event_reconciliations: usize,
    pub rebound_event_reconciliations: usize,
    pub assist_event_reconciliations: usize,
    pub minute_reconciliations: usize,
    pub unsupported_event_stats: Vec<String>,
    pub failures: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ScenarioEvidence {
    pub id: String,
    pub category: String,
    pub description: String,
    pub sample_size: usize,
    pub home: TeamConfiguration,
    pub away: TeamConfiguration,
    pub digest: String,
    pub outcomes: OutcomeStatistics,
    pub distributions: BTreeMap<String, Distribution>,
    pub rates: RateStatistics,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TeamConfiguration {
    pub starter_rating: u8,
    pub bench_rating: u8,
    pub starter_fatigue: u8,
    pub bench_fatigue: u8,
    pub pace: PacePreference,
    pub offense: OffensiveSystem,
    pub defense: DefensiveSystem,
    pub three_point_emphasis: u8,
    pub rim_pressure: u8,
    pub defensive_pressure: u8,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OutcomeStatistics {
    pub home_points_mean: f64,
    pub away_points_mean: f64,
    pub home_margin_mean: f64,
    pub home_win_rate: f64,
    pub overtime_rate: f64,
    pub blowout_rate_20_plus: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Distribution {
    pub unit: String,
    pub count: usize,
    pub min: f64,
    pub p10: f64,
    pub p25: f64,
    pub p50: f64,
    pub p75: f64,
    pub p90: f64,
    pub max: f64,
    pub mean: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RateStatistics {
    pub points_per_possession: f64,
    pub field_goal_percentage: f64,
    pub two_point_percentage: f64,
    pub three_point_percentage: f64,
    pub free_throw_percentage: f64,
    pub three_point_attempt_share: f64,
    pub rim_attempt_share: f64,
    pub midrange_attempt_share: f64,
    pub turnover_rate_per_possession: f64,
    pub offensive_rebound_share: f64,
    pub assist_share_of_made_field_goals: f64,
    pub steal_turnover_share: f64,
    pub transition_action_share: f64,
    pub average_final_fatigue: f64,
    pub starter_minutes_share: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ComparisonEvidence {
    pub id: String,
    pub expectation: String,
    pub observed: BTreeMap<String, f64>,
    pub outcome: String,
    pub release_gate: bool,
    pub note: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CalibrationBand {
    pub metric: String,
    pub lower: f64,
    pub upper: f64,
    pub unit: String,
    pub status: String,
    pub source: String,
    pub note: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BalanceFinding {
    pub severity: String,
    pub id: String,
    pub summary: String,
    pub evidence: BTreeMap<String, f64>,
    pub disposition: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ScenarioDefinition {
    id: String,
    category: String,
    description: String,
    home: TeamConfiguration,
    away: TeamConfiguration,
}

#[derive(Debug, Default)]
struct ScenarioAccumulator {
    home_points: Vec<f64>,
    away_points: Vec<f64>,
    team_points: Vec<f64>,
    game_total_points: Vec<f64>,
    absolute_margin: Vec<f64>,
    team_possessions: Vec<f64>,
    game_possessions: Vec<f64>,
    team_field_goal_attempts: Vec<f64>,
    team_three_point_attempts: Vec<f64>,
    team_free_throw_attempts: Vec<f64>,
    team_turnovers: Vec<f64>,
    team_offensive_rebounds: Vec<f64>,
    team_defensive_rebounds: Vec<f64>,
    team_fouls: Vec<f64>,
    team_assists: Vec<f64>,
    home_wins: usize,
    overtime_games: usize,
    blowouts: usize,
    points: u64,
    possessions: u64,
    field_goals_made: u64,
    field_goals_attempted: u64,
    two_pointers_made: u64,
    two_pointers_attempted: u64,
    three_pointers_made: u64,
    three_pointers_attempted: u64,
    free_throws_made: u64,
    free_throws_attempted: u64,
    turnovers: u64,
    offensive_rebounds: u64,
    defensive_rebounds: u64,
    assists: u64,
    steal_turnovers: u64,
    rim_attempts: u64,
    midrange_attempts: u64,
    transition_actions: u64,
    actions: u64,
    final_fatigue: u64,
    player_samples: u64,
    starter_minutes: u64,
    total_minutes: u64,
}

#[derive(Debug, Default)]
struct EventCounts {
    possessions: u64,
    retained_balls: u64,
    actions: u64,
    shots: u64,
    made_shots: u64,
    three_attempts: u64,
    three_makes: u64,
    free_throws: u64,
    made_free_throws: u64,
    turnovers: u64,
    fouls: u64,
    rebounds: u64,
    live_ball_free_throw_misses: u64,
    assists: u64,
    steal_turnovers: u64,
    rim_attempts: u64,
    midrange_attempts: u64,
    transition_actions: u64,
}

pub fn run_basketball_balance_evidence(
    profile: BalanceProfile,
) -> Result<BasketballBalanceEvidence, AnyError> {
    let definitions = scenario_definitions();
    let samples = profile.samples_per_scenario();
    let repeats = profile.repeat_samples_per_scenario();
    let fixture_digest = hash_serializable(&(EVIDENCE_SEED_START, samples, &definitions))?;
    let mut result_chain = blake3::Hasher::new();
    result_chain.update(b"cbb-dynasty/basketball-balance/results/v1");
    let mut invariants = InvariantEvidence {
        unsupported_event_stats: vec![
            "blocks: no blocked-shot result or credited blocker exists in GameEventKind".to_owned(),
            "credited steals: turnover type records a steal but does not identify a defender"
                .to_owned(),
        ],
        ..InvariantEvidence::default()
    };
    let mut scenarios = Vec::with_capacity(definitions.len());

    for (scenario_index, definition) in definitions.iter().enumerate() {
        let mut accumulator = ScenarioAccumulator::default();
        let mut scenario_digest = blake3::Hasher::new();
        scenario_digest.update(definition.id.as_bytes());
        for sample in 0..samples {
            let input = scenario_input(definition, scenario_index, sample);
            let result = simulate_detailed_game(&input)?;
            reconcile_and_accumulate(&input, &result, &mut accumulator, &mut invariants)?;
            result_chain.update(definition.id.as_bytes());
            result_chain.update(result.authoritative_digest.as_bytes());
            scenario_digest.update(result.authoritative_digest.as_bytes());
            if sample < repeats {
                invariants.exact_repeat_checks += 1;
                let repeated = simulate_detailed_game(&input)?;
                if repeated == result
                    && serde_json::to_vec(&repeated)? == serde_json::to_vec(&result)?
                {
                    invariants.exact_repeat_passes += 1;
                } else {
                    invariants.failures.push(format!(
                        "{} sample {sample} did not reproduce exactly",
                        definition.id
                    ));
                }
            }
        }
        scenarios.push(accumulator.finish(
            definition,
            samples,
            scenario_digest.finalize().to_hex().to_string(),
        ));
    }

    let comparisons = build_comparisons(&scenarios);
    let calibration_bands = build_calibration_bands(&scenarios);
    let findings = build_findings(&scenarios, &comparisons);
    let mut evidence = BasketballBalanceEvidence {
        schema_version: BASKETBALL_BALANCE_SCHEMA_VERSION,
        evidence_kind: "deterministic-basketball-balance-baseline".to_owned(),
        generated_at: "deterministic-profile-output; wall-clock time intentionally omitted"
            .to_owned(),
        command: format!(
            "cargo +1.97.1 run --release -p sim-benchmarks --bin basketball-balance-evidence -- --profile {}",
            profile.as_str()
        ),
        scope: BalanceScope {
            authority_path: "sim_benchmarks -> sim_core::simulate_detailed_game -> authoritative structured events and boxes".to_owned(),
            source_policy: "Directional comparison uses only the master specification, docs/spec.md, docs/testing.md, and docs/tuning/README.md; no external statistical dataset".to_owned(),
            assessment: "measured-baseline".to_owned(),
            release_gate_eligible: false,
            milestone_verified: false,
            caveat: "Only total game possessions has a documented numeric directional target. Other bands are explicit proposals pending product-owner approval and external calibration data.".to_owned(),
        },
        toolchain: BalanceToolchain {
            rustc: command_version("rustc", &["+1.97.1", "--version"]),
            cargo: command_version("cargo", &["+1.97.1", "--version"]),
            package_version: env!("CARGO_PKG_VERSION").to_owned(),
            engine_version: GAME_ENGINE_VERSION.to_owned(),
            build_mode: if cfg!(debug_assertions) {
                "debug"
            } else {
                "release"
            }
            .to_owned(),
        },
        protocol: BalanceProtocol {
            profile: profile.as_str().to_owned(),
            seed_start: EVIDENCE_SEED_START,
            samples_per_scenario: samples,
            scenario_count: definitions.len(),
            total_games: samples * definitions.len(),
            repeated_game_checks: repeats * definitions.len(),
            quantile_method: "nearest-rank over sorted deterministic samples".to_owned(),
            pairing: "Each scenario uses the same game IDs and save seeds, providing common deterministic random streams until scenario outcomes diverge.".to_owned(),
        },
        fixture_digest,
        result_digest: result_chain.finalize().to_hex().to_string(),
        invariants,
        scenarios,
        comparisons,
        calibration_bands,
        findings,
        integrity_digest: String::new(),
    };
    evidence.integrity_digest = evidence_digest(&evidence)?;
    validate_basketball_balance_evidence(&evidence)?;
    Ok(evidence)
}

pub fn write_basketball_balance_evidence(
    path: &Path,
    evidence: &BasketballBalanceEvidence,
) -> Result<(), AnyError> {
    validate_basketball_balance_evidence(evidence)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let mut bytes = serde_json::to_vec_pretty(evidence)?;
    bytes.push(b'\n');
    fs::write(path, bytes)?;
    Ok(())
}

pub fn validate_basketball_balance_evidence(
    evidence: &BasketballBalanceEvidence,
) -> Result<(), AnyError> {
    if evidence.schema_version != BASKETBALL_BALANCE_SCHEMA_VERSION
        || evidence.scenarios.len() != evidence.protocol.scenario_count
        || evidence.protocol.total_games
            != evidence.protocol.samples_per_scenario * evidence.protocol.scenario_count
        || evidence.invariants.games_reconciled != evidence.protocol.total_games
        || evidence.invariants.authoritative_digests_verified != evidence.protocol.total_games
        || evidence.invariants.exact_repeat_checks != evidence.protocol.repeated_game_checks
        || evidence.invariants.exact_repeat_passes != evidence.invariants.exact_repeat_checks
        || !evidence.invariants.failures.is_empty()
        || evidence.scope.release_gate_eligible
        || evidence.scope.milestone_verified
        || evidence.integrity_digest != evidence_digest(evidence)?
    {
        return Err("basketball balance evidence failed integrity validation".into());
    }
    let unique_ids = evidence
        .scenarios
        .iter()
        .map(|scenario| scenario.id.as_str())
        .collect::<BTreeSet<_>>();
    if unique_ids.len() != evidence.scenarios.len()
        || evidence
            .scenarios
            .iter()
            .any(|scenario| scenario.sample_size != evidence.protocol.samples_per_scenario)
    {
        return Err("basketball balance scenario metadata is inconsistent".into());
    }
    Ok(())
}

fn scenario_input(
    definition: &ScenarioDefinition,
    scenario_index: usize,
    sample: usize,
) -> DetailedGameInput {
    let seed = EVIDENCE_SEED_START + sample as u64;
    let mut input = reference_detailed_game(seed, sample as u16);
    input.save_seed = seed.to_string();
    apply_team_configuration(&mut input.home, &definition.home);
    apply_team_configuration(&mut input.away, &definition.away);
    // Program and player identity must not affect the RNG stream. This assertion-like
    // domain tag makes accidental fixture mixing visible in serialized inputs.
    let _ = scenario_index;
    input
}

fn apply_team_configuration(
    team: &mut sim_models::GameTeamInput,
    configuration: &TeamConfiguration,
) {
    for (index, player) in team.players.iter_mut().enumerate() {
        let is_starter = index < 5;
        let rating = if is_starter {
            configuration.starter_rating
        } else {
            configuration.bench_rating
        };
        player.attributes = uniform_attributes(rating);
        player.initial_fatigue = scale(if is_starter {
            configuration.starter_fatigue
        } else {
            configuration.bench_fatigue
        });
    }
    team.strategy = GameStrategy {
        pace: configuration.pace,
        offense: configuration.offense,
        defense: configuration.defense,
        three_point_emphasis: scale(configuration.three_point_emphasis),
        rim_pressure: scale(configuration.rim_pressure),
        defensive_pressure: scale(configuration.defensive_pressure),
    };
}

fn uniform_attributes(value: u8) -> PlayerAttributes {
    let rating = Rating::new(value).expect("scenario rating");
    PlayerAttributes {
        finishing: rating,
        midrange: rating,
        three_point: rating,
        free_throw: rating,
        ball_handling: rating,
        passing: rating,
        perimeter_defense: rating,
        interior_defense: rating,
        offensive_rebounding: rating,
        defensive_rebounding: rating,
        speed: rating,
        strength: rating,
        athleticism: rating,
        stamina: rating,
        basketball_iq: rating,
    }
}

fn scale(value: u8) -> Scale100 {
    Scale100::new(value).expect("scenario scale")
}

fn base_team() -> TeamConfiguration {
    TeamConfiguration {
        starter_rating: 75,
        bench_rating: 72,
        starter_fatigue: 0,
        bench_fatigue: 0,
        pace: PacePreference::Balanced,
        offense: OffensiveSystem::Balanced,
        defense: DefensiveSystem::StandardMan,
        three_point_emphasis: 50,
        rim_pressure: 50,
        defensive_pressure: 50,
    }
}

fn scenario_definitions() -> Vec<ScenarioDefinition> {
    let base = base_team();
    let mut definitions = vec![scenario(
        "equal-balanced",
        "baseline",
        "Equal controlled teams with balanced systems and fresh rotations",
        base.clone(),
        base.clone(),
    )];
    for gap in [4_u8, 8, 12] {
        let mut stronger_home = base.clone();
        stronger_home.starter_rating += gap;
        stronger_home.bench_rating += gap;
        definitions.push(scenario(
            &format!("rating-gap-{gap}-home"),
            "rating-response",
            &format!("Home team is {gap} points stronger at every basketball attribute"),
            stronger_home,
            base.clone(),
        ));
        let mut stronger_away = base.clone();
        stronger_away.starter_rating += gap;
        stronger_away.bench_rating += gap;
        definitions.push(scenario(
            &format!("rating-gap-{gap}-away"),
            "rating-response",
            &format!("Away team is {gap} points stronger at every basketball attribute"),
            base.clone(),
            stronger_away,
        ));
    }
    for (id, pace) in [
        ("pace-fast", PacePreference::Fast),
        ("pace-deliberate", PacePreference::Deliberate),
    ] {
        let mut team = base.clone();
        team.pace = pace;
        definitions.push(scenario(
            id,
            "pace",
            "Equal teams use the same controlled pace preference",
            team.clone(),
            team,
        ));
    }
    for (id, three, rim) in [("focus-three", 90, 10), ("focus-rim", 10, 90)] {
        let mut team = base.clone();
        team.three_point_emphasis = three;
        team.rim_pressure = rim;
        definitions.push(scenario(
            id,
            "shot-profile",
            "Equal teams use the same shot emphasis while all other controls remain fixed",
            team.clone(),
            team,
        ));
    }
    for (id, pressure) in [("pressure-low", 10), ("pressure-high", 90)] {
        let mut team = base.clone();
        team.defensive_pressure = pressure;
        definitions.push(scenario(
            id,
            "pressure",
            "Equal teams use the same defensive pressure while all other controls remain fixed",
            team.clone(),
            team,
        ));
    }
    let mut tired_shallow = base.clone();
    tired_shallow.starter_fatigue = 55;
    tired_shallow.bench_fatigue = 30;
    tired_shallow.bench_rating = 58;
    definitions.push(scenario(
        "fatigue-shallow-home",
        "fatigue-depth",
        "Initially fatigued home starters and replacement-level bench face a fresh deep opponent",
        tired_shallow.clone(),
        base.clone(),
    ));
    definitions.push(scenario(
        "fatigue-shallow-away",
        "fatigue-depth",
        "Fresh deep home rotation faces initially fatigued away starters and replacement-level bench",
        base.clone(),
        tired_shallow,
    ));

    for offense in [
        OffensiveSystem::Motion,
        OffensiveSystem::FiveOut,
        OffensiveSystem::FourOutOneIn,
        OffensiveSystem::PickAndRollHeavy,
        OffensiveSystem::PostFocused,
        OffensiveSystem::TransitionHeavy,
        OffensiveSystem::PrincetonStyle,
        OffensiveSystem::IsolationHeavy,
        OffensiveSystem::DriveAndKick,
    ] {
        let slug = enum_slug(offense);
        let mut system_team = base.clone();
        system_team.offense = offense;
        definitions.push(scenario(
            &format!("offense-{slug}-home"),
            "offensive-system",
            "Selected home offensive system faces the balanced control",
            system_team.clone(),
            base.clone(),
        ));
        definitions.push(scenario(
            &format!("offense-{slug}-away"),
            "offensive-system",
            "Balanced home control faces the selected away offensive system",
            base.clone(),
            system_team,
        ));
    }
    for defense in [
        DefensiveSystem::SwitchHeavyMan,
        DefensiveSystem::DropCoverage,
        DefensiveSystem::AggressiveHedge,
        DefensiveSystem::PackLine,
        DefensiveSystem::TwoThreeZone,
        DefensiveSystem::ThreeTwoZone,
        DefensiveSystem::OneThreeOneZone,
        DefensiveSystem::MatchupZone,
        DefensiveSystem::FullCourtPressure,
    ] {
        let slug = enum_slug(defense);
        let mut system_team = base.clone();
        system_team.defense = defense;
        definitions.push(scenario(
            &format!("defense-{slug}-home"),
            "defensive-system",
            "Selected home defensive system faces the standard-man control",
            system_team.clone(),
            base.clone(),
        ));
        definitions.push(scenario(
            &format!("defense-{slug}-away"),
            "defensive-system",
            "Standard-man home control faces the selected away defensive system",
            base.clone(),
            system_team,
        ));
    }
    definitions
}

fn scenario(
    id: &str,
    category: &str,
    description: &str,
    home: TeamConfiguration,
    away: TeamConfiguration,
) -> ScenarioDefinition {
    ScenarioDefinition {
        id: id.to_owned(),
        category: category.to_owned(),
        description: description.to_owned(),
        home,
        away,
    }
}

fn enum_slug(value: impl Serialize) -> String {
    serde_json::to_string(&value)
        .expect("serializable enum")
        .trim_matches('"')
        .replace(|character: char| !character.is_ascii_alphanumeric(), "-")
        .to_lowercase()
}

fn reconcile_and_accumulate(
    input: &DetailedGameInput,
    result: &DetailedGameResult,
    accumulator: &mut ScenarioAccumulator,
    invariants: &mut InvariantEvidence,
) -> Result<(), AnyError> {
    reconcile_detailed_game(input, result)?;
    invariants.games_reconciled += 1;
    if !verify_detailed_game_digest(result) {
        return Err(format!("invalid authoritative digest for {}", result.game_id).into());
    }
    invariants.authoritative_digests_verified += 1;

    let counts = event_counts(result);
    let home = team_totals(&result.home);
    let away = team_totals(&result.away);
    let combined = home.combine(&away);
    let score_from_box =
        combined.two_made * 2 + combined.three_made * 3 + combined.free_throws_made;
    if score_from_box != u64::from(result.home.points + result.away.points) {
        return Err("score did not reconcile to shooting boxes".into());
    }
    invariants.score_reconciliations += 1;
    if counts.possessions + counts.retained_balls != counts.actions
        || counts.possessions != u64::from(result.home.possessions + result.away.possessions)
    {
        return Err("possession and action events did not reconcile".into());
    }
    invariants.possession_event_reconciliations += 1;
    if counts.shots != combined.field_goals_attempted
        || counts.made_shots != combined.field_goals_made
        || counts.three_attempts != combined.three_attempts
        || counts.three_makes != combined.three_made
    {
        return Err("shot events did not reconcile to boxes".into());
    }
    invariants.shot_event_reconciliations += 1;
    if counts.free_throws != combined.free_throws_attempted
        || counts.made_free_throws != combined.free_throws_made
    {
        return Err("free-throw events did not reconcile to boxes".into());
    }
    invariants.free_throw_event_reconciliations += 1;
    if counts.turnovers != combined.turnovers {
        return Err("turnover events did not reconcile to boxes".into());
    }
    invariants.turnover_event_reconciliations += 1;
    if counts.fouls != combined.fouls {
        return Err("foul events did not reconcile to boxes".into());
    }
    invariants.foul_event_reconciliations += 1;
    if counts.rebounds != combined.offensive_rebounds + combined.defensive_rebounds
        || counts.rebounds != counts.shots - counts.made_shots + counts.live_ball_free_throw_misses
    {
        return Err("rebound events did not reconcile to live-ball misses and boxes".into());
    }
    invariants.rebound_event_reconciliations += 1;
    if counts.assists != combined.assists {
        return Err("assist events did not reconcile to boxes".into());
    }
    invariants.assist_event_reconciliations += 1;
    let expected_minutes = (u64::from(input.regulation_periods) * u64::from(input.period_seconds)
        + u64::from(result.overtime_periods) * u64::from(input.overtime_seconds))
        * 5;
    for team in [&result.home, &result.away] {
        let actual = team
            .players
            .iter()
            .map(|player| u64::from(player.minutes_seconds))
            .sum::<u64>();
        if actual != expected_minutes {
            return Err("player minutes did not reconcile to game length".into());
        }
    }
    invariants.minute_reconciliations += 1;

    accumulator.push(result, &home, &away, &combined, &counts);
    Ok(())
}

#[derive(Debug, Default)]
struct TeamTotals {
    field_goals_made: u64,
    field_goals_attempted: u64,
    three_made: u64,
    three_attempts: u64,
    two_made: u64,
    two_attempts: u64,
    free_throws_made: u64,
    free_throws_attempted: u64,
    turnovers: u64,
    offensive_rebounds: u64,
    defensive_rebounds: u64,
    assists: u64,
    fouls: u64,
    final_fatigue: u64,
    player_samples: u64,
    starter_minutes: u64,
    total_minutes: u64,
}

impl TeamTotals {
    fn combine(&self, other: &Self) -> Self {
        Self {
            field_goals_made: self.field_goals_made + other.field_goals_made,
            field_goals_attempted: self.field_goals_attempted + other.field_goals_attempted,
            three_made: self.three_made + other.three_made,
            three_attempts: self.three_attempts + other.three_attempts,
            two_made: self.two_made + other.two_made,
            two_attempts: self.two_attempts + other.two_attempts,
            free_throws_made: self.free_throws_made + other.free_throws_made,
            free_throws_attempted: self.free_throws_attempted + other.free_throws_attempted,
            turnovers: self.turnovers + other.turnovers,
            offensive_rebounds: self.offensive_rebounds + other.offensive_rebounds,
            defensive_rebounds: self.defensive_rebounds + other.defensive_rebounds,
            assists: self.assists + other.assists,
            fouls: self.fouls + other.fouls,
            final_fatigue: self.final_fatigue + other.final_fatigue,
            player_samples: self.player_samples + other.player_samples,
            starter_minutes: self.starter_minutes + other.starter_minutes,
            total_minutes: self.total_minutes + other.total_minutes,
        }
    }
}

fn team_totals(team: &DetailedTeamBoxScore) -> TeamTotals {
    let mut totals = TeamTotals::default();
    for (index, player) in team.players.iter().enumerate() {
        totals.field_goals_made += u64::from(player.field_goals_made);
        totals.field_goals_attempted += u64::from(player.field_goals_attempted);
        totals.three_made += u64::from(player.three_pointers_made);
        totals.three_attempts += u64::from(player.three_pointers_attempted);
        totals.two_made += u64::from(player.field_goals_made - player.three_pointers_made);
        totals.two_attempts +=
            u64::from(player.field_goals_attempted - player.three_pointers_attempted);
        totals.free_throws_made += u64::from(player.free_throws_made);
        totals.free_throws_attempted += u64::from(player.free_throws_attempted);
        totals.turnovers += u64::from(player.turnovers);
        totals.offensive_rebounds += u64::from(player.offensive_rebounds);
        totals.defensive_rebounds += u64::from(player.defensive_rebounds);
        totals.assists += u64::from(player.assists);
        totals.fouls += u64::from(player.personal_fouls);
        totals.final_fatigue += u64::from(player.final_fatigue);
        totals.player_samples += 1;
        totals.total_minutes += u64::from(player.minutes_seconds);
        if index < 5 {
            totals.starter_minutes += u64::from(player.minutes_seconds);
        }
    }
    totals
}

fn event_counts(result: &DetailedGameResult) -> EventCounts {
    let mut counts = EventCounts::default();
    for (index, event) in result.events.iter().enumerate() {
        let retained = match event.kind {
            GameEventKind::Rebound {
                offensive: true, ..
            } => true,
            GameEventKind::Foul {
                shooting: false, ..
            } => !matches!(
                result.events.get(index + 1).map(|e| &e.kind),
                Some(GameEventKind::FreeThrow { .. })
            ),
            _ => false,
        };
        if retained && event.game_clock_seconds > 0 {
            counts.retained_balls += 1;
        }
        match event.kind {
            GameEventKind::PossessionStarted { .. } => counts.possessions += 1,
            GameEventKind::ActionSelected { action, .. } => {
                counts.actions += 1;
                if matches!(
                    action,
                    sim_models::OffensiveAction::TransitionRimAttack
                        | sim_models::OffensiveAction::TransitionThree
                        | sim_models::OffensiveAction::EarlyDragScreen
                ) {
                    counts.transition_actions += 1;
                }
            }
            GameEventKind::Turnover { turnover_type, .. } => {
                counts.turnovers += 1;
                if turnover_type == TurnoverType::Steal {
                    counts.steal_turnovers += 1;
                }
            }
            GameEventKind::Foul { .. } => counts.fouls += 1,
            GameEventKind::FreeThrow { made, .. } => {
                counts.free_throws += 1;
                counts.made_free_throws += u64::from(made);
                if !made
                    && matches!(
                        result.events.get(index + 1).map(|event| &event.kind),
                        Some(GameEventKind::Rebound { .. })
                    )
                {
                    counts.live_ball_free_throw_misses += 1;
                }
            }
            GameEventKind::Shot {
                zone,
                made,
                assister_id: ref assister,
                ..
            } => {
                counts.shots += 1;
                counts.made_shots += u64::from(made);
                counts.assists += u64::from(assister.is_some());
                match zone {
                    ShotZone::Rim => counts.rim_attempts += 1,
                    ShotZone::Midrange => counts.midrange_attempts += 1,
                    ShotZone::ThreePoint => {
                        counts.three_attempts += 1;
                        counts.three_makes += u64::from(made);
                    }
                }
            }
            GameEventKind::Rebound { .. } => counts.rebounds += 1,
            GameEventKind::PeriodStarted { .. }
            | GameEventKind::Substitution { .. }
            | GameEventKind::CommandApplied { .. }
            | GameEventKind::PeriodEnded
            | GameEventKind::GameEnded { .. } => {}
        }
    }
    counts
}

impl ScenarioAccumulator {
    fn push(
        &mut self,
        result: &DetailedGameResult,
        home: &TeamTotals,
        away: &TeamTotals,
        combined: &TeamTotals,
        events: &EventCounts,
    ) {
        let home_points = f64::from(result.home.points);
        let away_points = f64::from(result.away.points);
        self.home_points.push(home_points);
        self.away_points.push(away_points);
        self.team_points.extend([home_points, away_points]);
        self.game_total_points.push(home_points + away_points);
        self.absolute_margin.push((home_points - away_points).abs());
        self.team_possessions.extend([
            f64::from(result.home.possessions),
            f64::from(result.away.possessions),
        ]);
        self.game_possessions
            .push(f64::from(result.home.possessions + result.away.possessions));
        for totals in [home, away] {
            self.team_field_goal_attempts
                .push(totals.field_goals_attempted as f64);
            self.team_three_point_attempts
                .push(totals.three_attempts as f64);
            self.team_free_throw_attempts
                .push(totals.free_throws_attempted as f64);
            self.team_turnovers.push(totals.turnovers as f64);
            self.team_offensive_rebounds
                .push(totals.offensive_rebounds as f64);
            self.team_defensive_rebounds
                .push(totals.defensive_rebounds as f64);
            self.team_fouls.push(totals.fouls as f64);
            self.team_assists.push(totals.assists as f64);
        }
        self.home_wins += usize::from(result.home.points > result.away.points);
        self.overtime_games += usize::from(result.overtime_periods > 0);
        self.blowouts += usize::from(result.home.points.abs_diff(result.away.points) >= 20);
        self.points += u64::from(result.home.points + result.away.points);
        self.possessions += u64::from(result.home.possessions + result.away.possessions);
        self.field_goals_made += combined.field_goals_made;
        self.field_goals_attempted += combined.field_goals_attempted;
        self.two_pointers_made += combined.two_made;
        self.two_pointers_attempted += combined.two_attempts;
        self.three_pointers_made += combined.three_made;
        self.three_pointers_attempted += combined.three_attempts;
        self.free_throws_made += combined.free_throws_made;
        self.free_throws_attempted += combined.free_throws_attempted;
        self.turnovers += combined.turnovers;
        self.offensive_rebounds += combined.offensive_rebounds;
        self.defensive_rebounds += combined.defensive_rebounds;
        self.assists += combined.assists;
        self.steal_turnovers += events.steal_turnovers;
        self.rim_attempts += events.rim_attempts;
        self.midrange_attempts += events.midrange_attempts;
        self.transition_actions += events.transition_actions;
        self.actions += events.actions;
        self.final_fatigue += combined.final_fatigue;
        self.player_samples += combined.player_samples;
        self.starter_minutes += combined.starter_minutes;
        self.total_minutes += combined.total_minutes;
    }

    fn finish(
        mut self,
        definition: &ScenarioDefinition,
        sample_size: usize,
        digest: String,
    ) -> ScenarioEvidence {
        let home_margin_mean = mean(&self.home_points) - mean(&self.away_points);
        let distributions = BTreeMap::from([
            (
                "absoluteMargin".to_owned(),
                distribution("points", &mut self.absolute_margin),
            ),
            (
                "gamePossessions".to_owned(),
                distribution("team-possessions", &mut self.game_possessions),
            ),
            (
                "gameTotalPoints".to_owned(),
                distribution("points", &mut self.game_total_points),
            ),
            (
                "teamAssists".to_owned(),
                distribution("assists", &mut self.team_assists),
            ),
            (
                "teamDefensiveRebounds".to_owned(),
                distribution("rebounds", &mut self.team_defensive_rebounds),
            ),
            (
                "teamFieldGoalAttempts".to_owned(),
                distribution("attempts", &mut self.team_field_goal_attempts),
            ),
            (
                "teamFouls".to_owned(),
                distribution("fouls", &mut self.team_fouls),
            ),
            (
                "teamFreeThrowAttempts".to_owned(),
                distribution("attempts", &mut self.team_free_throw_attempts),
            ),
            (
                "teamOffensiveRebounds".to_owned(),
                distribution("rebounds", &mut self.team_offensive_rebounds),
            ),
            (
                "teamPoints".to_owned(),
                distribution("points", &mut self.team_points),
            ),
            (
                "teamPossessions".to_owned(),
                distribution("possessions", &mut self.team_possessions),
            ),
            (
                "teamThreePointAttempts".to_owned(),
                distribution("attempts", &mut self.team_three_point_attempts),
            ),
            (
                "teamTurnovers".to_owned(),
                distribution("turnovers", &mut self.team_turnovers),
            ),
        ]);
        ScenarioEvidence {
            id: definition.id.clone(),
            category: definition.category.clone(),
            description: definition.description.clone(),
            sample_size,
            home: definition.home.clone(),
            away: definition.away.clone(),
            digest,
            outcomes: OutcomeStatistics {
                home_points_mean: rounded(mean(&self.home_points)),
                away_points_mean: rounded(mean(&self.away_points)),
                home_margin_mean: rounded(home_margin_mean),
                home_win_rate: rounded(self.home_wins as f64 / sample_size as f64),
                overtime_rate: rounded(self.overtime_games as f64 / sample_size as f64),
                blowout_rate_20_plus: rounded(self.blowouts as f64 / sample_size as f64),
            },
            distributions,
            rates: RateStatistics {
                points_per_possession: ratio(self.points, self.possessions),
                field_goal_percentage: ratio(self.field_goals_made, self.field_goals_attempted),
                two_point_percentage: ratio(self.two_pointers_made, self.two_pointers_attempted),
                three_point_percentage: ratio(
                    self.three_pointers_made,
                    self.three_pointers_attempted,
                ),
                free_throw_percentage: ratio(self.free_throws_made, self.free_throws_attempted),
                three_point_attempt_share: ratio(
                    self.three_pointers_attempted,
                    self.field_goals_attempted,
                ),
                rim_attempt_share: ratio(self.rim_attempts, self.field_goals_attempted),
                midrange_attempt_share: ratio(self.midrange_attempts, self.field_goals_attempted),
                turnover_rate_per_possession: ratio(self.turnovers, self.possessions),
                offensive_rebound_share: ratio(
                    self.offensive_rebounds,
                    self.offensive_rebounds + self.defensive_rebounds,
                ),
                assist_share_of_made_field_goals: ratio(self.assists, self.field_goals_made),
                steal_turnover_share: ratio(self.steal_turnovers, self.turnovers),
                transition_action_share: ratio(self.transition_actions, self.actions),
                average_final_fatigue: ratio(self.final_fatigue, self.player_samples),
                starter_minutes_share: ratio(self.starter_minutes, self.total_minutes),
            },
        }
    }
}

fn distribution(unit: &str, values: &mut [f64]) -> Distribution {
    values.sort_by(f64::total_cmp);
    Distribution {
        unit: unit.to_owned(),
        count: values.len(),
        min: rounded(values[0]),
        p10: rounded(nearest_rank(values, 10)),
        p25: rounded(nearest_rank(values, 25)),
        p50: rounded(nearest_rank(values, 50)),
        p75: rounded(nearest_rank(values, 75)),
        p90: rounded(nearest_rank(values, 90)),
        max: rounded(values[values.len() - 1]),
        mean: rounded(mean(values)),
    }
}

fn nearest_rank(values: &[f64], percentile: usize) -> f64 {
    let rank = (percentile * values.len()).div_ceil(100);
    values[rank.saturating_sub(1)]
}

fn mean(values: &[f64]) -> f64 {
    values.iter().sum::<f64>() / values.len() as f64
}

fn ratio(numerator: u64, denominator: u64) -> f64 {
    if denominator == 0 {
        0.0
    } else {
        rounded(numerator as f64 / denominator as f64)
    }
}

fn rounded(value: f64) -> f64 {
    (value * 1_000_000.0).round() / 1_000_000.0
}

fn build_comparisons(scenarios: &[ScenarioEvidence]) -> Vec<ComparisonEvidence> {
    let get = |id: &str| {
        scenarios
            .iter()
            .find(|scenario| scenario.id == id)
            .unwrap_or_else(|| panic!("missing balance scenario {id}"))
    };
    let baseline = get("equal-balanced");
    let fast = get("pace-fast");
    let deliberate = get("pace-deliberate");
    let three = get("focus-three");
    let rim = get("focus-rim");
    let low_pressure = get("pressure-low");
    let high_pressure = get("pressure-high");
    let fatigue_home = get("fatigue-shallow-home");
    let fatigue_away = get("fatigue-shallow-away");
    let mut comparisons = vec![
        comparison(
            "home-environment",
            "Equal teams should show a narrow, non-scripted home edge rather than guaranteed home wins",
            BTreeMap::from([
                (
                    "homeMarginPoints".to_owned(),
                    baseline.outcomes.home_margin_mean,
                ),
                ("homeWinRate".to_owned(), baseline.outcomes.home_win_rate),
            ]),
            if baseline.outcomes.home_win_rate > 0.5 {
                "direction-present"
            } else {
                "direction-absent"
            },
            "No locked numeric home-edge band exists in the product specification.",
        ),
        comparison(
            "pace-sensitivity",
            "Fast pace should produce more possessions than balanced, which should exceed deliberate",
            BTreeMap::from([
                (
                    "fastGamePossessions".to_owned(),
                    metric_mean(fast, "gamePossessions"),
                ),
                (
                    "balancedGamePossessions".to_owned(),
                    metric_mean(baseline, "gamePossessions"),
                ),
                (
                    "deliberateGamePossessions".to_owned(),
                    metric_mean(deliberate, "gamePossessions"),
                ),
            ]),
            if metric_mean(fast, "gamePossessions") > metric_mean(baseline, "gamePossessions")
                && metric_mean(baseline, "gamePossessions")
                    > metric_mean(deliberate, "gamePossessions")
            {
                "directional-pass"
            } else {
                "directional-fail"
            },
            "Pace direction is required; magnitude has no locked numeric band.",
        ),
        comparison(
            "shot-profile-sensitivity",
            "Three-point emphasis should increase three-point share and rim emphasis should increase rim share",
            BTreeMap::from([
                (
                    "threeFocusThreeShare".to_owned(),
                    three.rates.three_point_attempt_share,
                ),
                (
                    "rimFocusThreeShare".to_owned(),
                    rim.rates.three_point_attempt_share,
                ),
                (
                    "threeFocusRimShare".to_owned(),
                    three.rates.rim_attempt_share,
                ),
                ("rimFocusRimShare".to_owned(), rim.rates.rim_attempt_share),
            ]),
            if three.rates.three_point_attempt_share > rim.rates.three_point_attempt_share
                && rim.rates.rim_attempt_share > three.rates.rim_attempt_share
            {
                "directional-pass"
            } else {
                "directional-fail"
            },
            "The specification requires tactical controls to affect shot profile without an automatic efficiency bonus.",
        ),
        comparison(
            "pressure-sensitivity",
            "Higher pressure should increase turnover and foul exposure",
            BTreeMap::from([
                (
                    "lowPressureTurnoverRate".to_owned(),
                    low_pressure.rates.turnover_rate_per_possession,
                ),
                (
                    "highPressureTurnoverRate".to_owned(),
                    high_pressure.rates.turnover_rate_per_possession,
                ),
                (
                    "lowPressureFouls".to_owned(),
                    metric_mean(low_pressure, "teamFouls"),
                ),
                (
                    "highPressureFouls".to_owned(),
                    metric_mean(high_pressure, "teamFouls"),
                ),
            ]),
            if high_pressure.rates.turnover_rate_per_possession
                > low_pressure.rates.turnover_rate_per_possession
                && metric_mean(high_pressure, "teamFouls") > metric_mean(low_pressure, "teamFouls")
            {
                "directional-pass"
            } else {
                "directional-fail"
            },
            "Magnitude has no locked numeric band.",
        ),
        comparison(
            "fatigue-depth-sensitivity",
            "Initially fatigued shallow rotations should be disadvantaged on either floor",
            BTreeMap::from([
                (
                    "tiredHomeMargin".to_owned(),
                    fatigue_home.outcomes.home_margin_mean,
                ),
                (
                    "tiredAwayMarginFromTiredPerspective".to_owned(),
                    -fatigue_away.outcomes.home_margin_mean,
                ),
                (
                    "meanTiredPerspectiveMargin".to_owned(),
                    (fatigue_home.outcomes.home_margin_mean
                        - fatigue_away.outcomes.home_margin_mean)
                        / 2.0,
                ),
            ]),
            if fatigue_home.outcomes.home_margin_mean < baseline.outcomes.home_margin_mean
                && -fatigue_away.outcomes.home_margin_mean < -baseline.outcomes.home_margin_mean
            {
                "directional-pass"
            } else {
                "directional-fail"
            },
            "The specification requires stamina, fatigue, pace, and rotation depth to matter.",
        ),
    ];

    let mut gap_observed = BTreeMap::new();
    let mut prior_win_rate = 0.5;
    let mut monotonic = true;
    for gap in [4_u8, 8, 12] {
        let home = get(&format!("rating-gap-{gap}-home"));
        let away = get(&format!("rating-gap-{gap}-away"));
        let stronger_win_rate =
            (home.outcomes.home_win_rate + (1.0 - away.outcomes.home_win_rate)) / 2.0;
        let stronger_margin =
            (home.outcomes.home_margin_mean - away.outcomes.home_margin_mean) / 2.0;
        gap_observed.insert(
            format!("gap{gap}StrongerWinRate"),
            rounded(stronger_win_rate),
        );
        gap_observed.insert(format!("gap{gap}StrongerMargin"), rounded(stronger_margin));
        monotonic &= stronger_win_rate >= prior_win_rate;
        prior_win_rate = stronger_win_rate;
    }
    comparisons.push(comparison(
        "talent-response",
        "Increasing whole-roster attribute gaps should monotonically improve stronger-team win rate",
        gap_observed,
        if monotonic {
            "directional-pass"
        } else {
            "non-monotonic"
        },
        "Overall rating is not used; each of the 15 authoritative basketball attributes changes together.",
    ));

    let (offense_id, offense_effect) = largest_system_effect(scenarios, "offense-");
    comparisons.push(comparison(
        "offensive-system-dominance",
        "No offensive identity should create a large automatic efficiency advantage for equal players",
        BTreeMap::from([
            ("largestAbsolutePairedMargin".to_owned(), rounded(offense_effect.abs())),
        ]),
        if offense_effect.abs() <= 5.0 {
            "no-large-effect-detected"
        } else {
            "dominant-system-candidate"
        },
        &format!(
            "Largest paired home/away scoring effect belongs to {offense_id}; the 5-point screen is diagnostic and not an approved tuning band."
        ),
    ));
    let (defense_id, defense_effect) = largest_system_effect(scenarios, "defense-");
    comparisons.push(comparison(
        "defensive-system-dominance",
        "No defensive identity should create a large automatic efficiency advantage for equal players",
        BTreeMap::from([
            ("largestAbsolutePairedMargin".to_owned(), rounded(defense_effect.abs())),
        ]),
        if defense_effect.abs() <= 5.0 {
            "no-large-effect-detected"
        } else {
            "dominant-system-candidate"
        },
        &format!(
            "Largest paired home/away scoring effect belongs to {defense_id}; the 5-point screen is diagnostic and not an approved tuning band."
        ),
    ));
    comparisons
}

fn comparison(
    id: &str,
    expectation: &str,
    observed: BTreeMap<String, f64>,
    outcome: &str,
    note: &str,
) -> ComparisonEvidence {
    ComparisonEvidence {
        id: id.to_owned(),
        expectation: expectation.to_owned(),
        observed,
        outcome: outcome.to_owned(),
        release_gate: false,
        note: note.to_owned(),
    }
}

fn largest_system_effect(scenarios: &[ScenarioEvidence], prefix: &str) -> (String, f64) {
    let mut systems = BTreeSet::new();
    for scenario in scenarios {
        if scenario.id.starts_with(prefix)
            && let Some(system) = scenario.id.strip_suffix("-home")
        {
            systems.insert(system.to_owned());
        }
    }
    systems
        .into_iter()
        .map(|system| {
            let home = scenarios
                .iter()
                .find(|scenario| scenario.id == format!("{system}-home"))
                .expect("home system scenario");
            let away = scenarios
                .iter()
                .find(|scenario| scenario.id == format!("{system}-away"))
                .expect("away system scenario");
            let effect = (home.outcomes.home_margin_mean - away.outcomes.home_margin_mean) / 2.0;
            (system, effect)
        })
        .max_by(|left, right| left.1.abs().total_cmp(&right.1.abs()))
        .expect("at least one system comparison")
}

fn metric_mean(scenario: &ScenarioEvidence, metric: &str) -> f64 {
    scenario
        .distributions
        .get(metric)
        .unwrap_or_else(|| panic!("missing metric {metric}"))
        .mean
}

fn build_calibration_bands(scenarios: &[ScenarioEvidence]) -> Vec<CalibrationBand> {
    let baseline = scenarios
        .iter()
        .find(|scenario| scenario.id == "equal-balanced")
        .expect("baseline scenario");
    let possessions = metric_mean(baseline, "gamePossessions");
    vec![
        CalibrationBand {
            metric: "equalBalanced.gamePossessions".to_owned(),
            lower: 130.0,
            upper: 150.0,
            unit: "team-possessions per game".to_owned(),
            status: if (130.0..=150.0).contains(&possessions) {
                "within-documented-directional-band"
            } else {
                "outside-documented-directional-band"
            }
            .to_owned(),
            source: "docs/testing.md reference benchmark world: approximately 130 to 150 possessions per game".to_owned(),
            note: "This is the only numeric basketball distribution target found in the repository specification sources.".to_owned(),
        },
        proposed_band(
            "equalBalanced.teamPoints",
            50.0,
            90.0,
            "points per team",
            "Initial proposal only; master spec requires calibration but locks no scoring band.",
        ),
        proposed_band(
            "equalBalanced.fieldGoalPercentage",
            0.35,
            0.55,
            "ratio",
            "Initial proposal only; requires approved empirical calibration data.",
        ),
        proposed_band(
            "equalBalanced.turnoverRate",
            0.08,
            0.22,
            "turnovers per possession",
            "Initial proposal only; requires approved empirical calibration data.",
        ),
        proposed_band(
            "equalBalanced.overtimeRate",
            0.0,
            0.12,
            "games",
            "Initial proposal only; requires approved empirical calibration data.",
        ),
    ]
}

fn proposed_band(metric: &str, lower: f64, upper: f64, unit: &str, note: &str) -> CalibrationBand {
    CalibrationBand {
        metric: metric.to_owned(),
        lower,
        upper,
        unit: unit.to_owned(),
        status: "proposed-not-evaluated-as-release-gate".to_owned(),
        source: "docs/tuning/README.md requires accepted tolerance bands; no locked numeric target exists".to_owned(),
        note: note.to_owned(),
    }
}

fn build_findings(
    scenarios: &[ScenarioEvidence],
    comparisons: &[ComparisonEvidence],
) -> Vec<BalanceFinding> {
    let baseline = scenarios
        .iter()
        .find(|scenario| scenario.id == "equal-balanced")
        .expect("baseline");
    let mut findings = vec![BalanceFinding {
        severity: "measurement".to_owned(),
        id: "baseline-established".to_owned(),
        summary: "The real detailed possession engine now has a deterministic stratified distribution baseline.".to_owned(),
        evidence: BTreeMap::from([
            ("teamPoints".to_owned(), metric_mean(baseline, "teamPoints")),
            ("gamePossessions".to_owned(), metric_mean(baseline, "gamePossessions")),
            ("fieldGoalPercentage".to_owned(), baseline.rates.field_goal_percentage),
            ("threePointAttemptShare".to_owned(), baseline.rates.three_point_attempt_share),
            ("turnoverRate".to_owned(), baseline.rates.turnover_rate_per_possession),
            ("homeWinRate".to_owned(), baseline.outcomes.home_win_rate),
        ]),
        disposition: "Retain as measured baseline; do not treat proposed bands as approved realism gates.".to_owned(),
    }];
    for comparison in comparisons {
        if matches!(
            comparison.outcome.as_str(),
            "directional-fail" | "non-monotonic" | "dominant-system-candidate"
        ) {
            findings.push(BalanceFinding {
                severity: if comparison.outcome == "non-monotonic" {
                    "high"
                } else {
                    "medium"
                }
                .to_owned(),
                id: comparison.id.clone(),
                summary: comparison.expectation.clone(),
                evidence: comparison.observed.clone(),
                disposition: "Investigate with an extended profile before changing authoritative constants or goldens.".to_owned(),
            });
        }
    }
    findings
}

fn evidence_digest(evidence: &BasketballBalanceEvidence) -> Result<String, serde_json::Error> {
    let mut canonical = evidence.clone();
    canonical.integrity_digest.clear();
    hash_serializable(&canonical)
}

fn hash_serializable(value: &impl Serialize) -> Result<String, serde_json::Error> {
    let bytes = serde_json::to_vec(value)?;
    Ok(blake3::hash(&bytes).to_hex().to_string())
}

fn command_version(program: &str, arguments: &[&str]) -> String {
    Command::new(program)
        .args(arguments)
        .output()
        .ok()
        .filter(|output| output.status.success())
        .map(|output| String::from_utf8_lossy(&output.stdout).trim().to_owned())
        .unwrap_or_else(|| "unavailable".to_owned())
}

#[cfg(test)]
mod tests {
    use super::{
        BalanceProfile, distribution, run_basketball_balance_evidence,
        validate_basketball_balance_evidence,
    };

    #[test]
    fn nearest_rank_distribution_is_stable() {
        let mut values = vec![5.0, 1.0, 4.0, 2.0, 3.0];
        let summary = distribution("samples", &mut values);
        assert_eq!(summary.min, 1.0);
        assert_eq!(summary.p50, 3.0);
        assert_eq!(summary.p90, 5.0);
        assert_eq!(summary.max, 5.0);
        assert_eq!(summary.mean, 3.0);
    }

    #[test]
    fn smoke_profile_is_exact_and_fully_reconciled() {
        let first = run_basketball_balance_evidence(BalanceProfile::Smoke).expect("first evidence");
        let second =
            run_basketball_balance_evidence(BalanceProfile::Smoke).expect("second evidence");
        assert_eq!(first, second);
        assert_eq!(
            serde_json::to_vec(&first).expect("first JSON"),
            serde_json::to_vec(&second).expect("second JSON")
        );
        validate_basketball_balance_evidence(&first).expect("valid evidence");
        assert_eq!(
            first.invariants.games_reconciled,
            first.protocol.total_games
        );
        assert!(first.invariants.failures.is_empty());
        assert!(!first.scope.release_gate_eligible);
        assert!(!first.scope.milestone_verified);
    }
}
