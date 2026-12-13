use std::collections::BTreeMap;
use std::error::Error;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde::Serialize;
use sim_development::{
    AcademicState, ActionableDecision, AvailabilityState, ChemistryContext,
    DEVELOPMENT_ENGINE_VERSION, DEVELOPMENT_SCHEMA_VERSION, DecisionKind,
    DevelopmentCheckpointInput, DevelopmentPlayer, DisciplineState, ExplanationFactor,
    FreshmanClassInput, InjuryState, LeadershipAssessment, LeadershipContext, LeadershipProfile,
    LeadershipStyle, MoraleState, PairFamiliarity, PairKey, PeopleCheckpointInput,
    PotentialProfile, PromiseKind, PromiseStatus, RecoveryCheckpointInput, RolePromise, Score,
    ScoutingRequest, SkillFocus, TendencyFocus, TrainingPlan, assess_leadership,
    calculate_lineup_chemistry, generate_freshman_class, project_three_point_profile,
    recalculate_pair_familiarity, resolve_development_checkpoint, resolve_people_checkpoint,
    resolve_recovery_checkpoint, scout_development_player, scouting_truth_digest,
    verify_development_checkpoint_digest, verify_freshman_class_digest,
    verify_people_checkpoint_digest, verify_recovery_checkpoint_digest,
    verify_scouting_report_digest,
};
use sim_models::{
    PersonalityArchetype, PlayerAttributes, PlayerId, PlayerPersonality, PlayerTendencies, Rating,
    Scale100,
};

type AnyError = Box<dyn Error + Send + Sync + 'static>;

const EVIDENCE_SCHEMA_VERSION: u16 = 1;
const SEED_START: u64 = 91_000;
const CHECKPOINTS_PER_SEASON: usize = 4;
const MODELED_SEASONS: usize = 4;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Profile {
    Smoke,
    Evidence,
    Extended,
}

impl Profile {
    const fn as_str(self) -> &'static str {
        match self {
            Self::Smoke => "smoke",
            Self::Evidence => "evidence",
            Self::Extended => "extended",
        }
    }

    const fn samples_per_stratum(self) -> usize {
        match self {
            Self::Smoke => 1,
            Self::Evidence => 12,
            Self::Extended => 48,
        }
    }

    const fn freshman_classes(self) -> usize {
        match self {
            Self::Smoke => 4,
            Self::Evidence => 40,
            Self::Extended => 160,
        }
    }

    const fn scouting_samples(self) -> usize {
        match self {
            Self::Smoke => 16,
            Self::Evidence => 128,
            Self::Extended => 480,
        }
    }

    const fn people_samples(self) -> usize {
        match self {
            Self::Smoke => 24,
            Self::Evidence => 256,
            Self::Extended => 1_024,
        }
    }

    const fn recovery_samples(self) -> usize {
        match self {
            Self::Smoke => 128,
            Self::Evidence => 1_000,
            Self::Extended => 10_000,
        }
    }
}

impl std::str::FromStr for Profile {
    type Err = String;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        match value {
            "smoke" => Ok(Self::Smoke),
            "evidence" => Ok(Self::Evidence),
            "extended" => Ok(Self::Extended),
            _ => Err(format!(
                "unsupported profile {value:?}; expected smoke, evidence, or extended"
            )),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Evidence {
    schema_version: u16,
    evidence_kind: String,
    generated_at: String,
    command: String,
    scope: Scope,
    toolchain: Toolchain,
    protocol: Protocol,
    result_digest: String,
    replay_digest: String,
    exact_replay: bool,
    invariants: Invariants,
    development: DevelopmentEvidence,
    generation: GenerationEvidence,
    scouting: ScoutingEvidence,
    familiarity: FamiliarityEvidence,
    leadership_and_chemistry: LeadershipChemistryEvidence,
    people: PeopleEvidence,
    recovery: RecoveryEvidence,
    proposed_baseline_bands: Vec<ProposedBand>,
    findings: Vec<Finding>,
    unsupported_dynamics: Vec<String>,
    integration_gaps: Vec<String>,
    integrity_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Scope {
    authority_path: String,
    source_policy: String,
    assessment: String,
    release_gate_eligible: bool,
    milestone_verified: bool,
    caveat: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Toolchain {
    rustc: String,
    cargo: String,
    package_version: String,
    engine_version: String,
    build_mode: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Protocol {
    profile: String,
    seed_start: u64,
    class_bands: usize,
    talent_bands: usize,
    environment_bands: usize,
    archetypes: usize,
    samples_per_stratum: usize,
    modeled_seasons: usize,
    checkpoints_per_season: usize,
    career_trajectories: usize,
    development_checkpoints: usize,
    generated_freshmen: usize,
    scouting_pairs: usize,
    people_checkpoints: usize,
    recovery_checkpoints: usize,
    quantile_method: String,
    pairing: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Invariants {
    checks: usize,
    passes: usize,
    digest_checks: usize,
    explanation_vectors_checked: usize,
    nested_schema_rejections: usize,
    duplicate_leadership_rejections: usize,
    forged_familiarity_rejections: usize,
    locked_requirement_checks: usize,
    locked_requirement_passes: usize,
    failures: Vec<String>,
}

impl Invariants {
    fn check(&mut self, condition: bool, failure: impl Into<String>) {
        self.checks += 1;
        if condition {
            self.passes += 1;
        } else {
            self.failures.push(failure.into());
        }
    }

    fn locked(&mut self, condition: bool, failure: impl Into<String>) {
        self.locked_requirement_checks += 1;
        if condition {
            self.locked_requirement_passes += 1;
        } else {
            self.failures.push(failure.into());
        }
    }

    fn digest(&mut self, condition: bool, failure: impl Into<String>) {
        self.digest_checks += 1;
        self.check(condition, failure);
    }

    fn explanations(&mut self, factors: &[ExplanationFactor], context: &str) {
        self.explanation_vectors_checked += 1;
        self.check(
            !factors.is_empty()
                && factors.iter().all(|factor| {
                    !factor.code.trim().is_empty() && !factor.summary.trim().is_empty()
                }),
            format!("{context} omitted a usable explanation vector"),
        );
    }

    fn decision(&mut self, decision: &ActionableDecision, context: &str) {
        self.explanations(&decision.causes, context);
        self.check(
            !decision.available_actions.is_empty(),
            format!("{context} omitted available actions"),
        );
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Distribution {
    count: usize,
    min: f64,
    p10: f64,
    p25: f64,
    p50: f64,
    p75: f64,
    p90: f64,
    max: f64,
    mean: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct DevelopmentEvidence {
    trajectories: usize,
    checkpoints: usize,
    focused_opportunities: usize,
    ability_gain_per_trajectory: Distribution,
    overall_gain_per_trajectory: Distribution,
    focused_gain_per_checkpoint: Distribution,
    quality_signal: Distribution,
    regressions: usize,
    ceiling_violations: usize,
    rating_bound_violations: usize,
    capped_skill_events: usize,
    visible_overall_increase_trajectories: usize,
    by_starting_class: Vec<GroupSummary>,
    by_talent_band: Vec<GroupSummary>,
    by_environment: Vec<GroupSummary>,
    by_archetype: Vec<GroupSummary>,
    class_talent_environment_strata: Vec<GroupSummary>,
    high_minus_low_mean_ability_gain: f64,
    tendency_ability_independence_checks: usize,
    tendency_ability_independence_passes: usize,
    tendency_step_distribution: Distribution,
    projection_witness: ProjectionWitness,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct GroupSummary {
    group: String,
    sample_size: usize,
    ability_gain: Distribution,
    overall_gain: Distribution,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProjectionWitness {
    high_ability_low_tendency_make_permille: u16,
    high_ability_low_tendency_attempts_per_100: u16,
    average_ability_high_tendency_make_permille: u16,
    average_ability_high_tendency_attempts_per_100: u16,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct GenerationEvidence {
    classes: usize,
    players: usize,
    overall_distribution: Distribution,
    potential_distribution: Distribution,
    elite_above_90: usize,
    historic_above_95: usize,
    elite_rate: f64,
    historic_rate: f64,
    classes_with_elite: usize,
    classes_with_historic: usize,
    maximum_overall: u8,
    attribute_average_mismatches: usize,
    invalid_projections: usize,
    class_digest_chain: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct ScoutingEvidence {
    paired_players: usize,
    weak_early_width: Distribution,
    strong_later_width: Distribution,
    weak_early_midpoint_error: Distribution,
    strong_later_midpoint_error: Distribution,
    weak_early_confidence: Distribution,
    strong_later_confidence: Distribution,
    narrower_reports: usize,
    truth_containment_checks: usize,
    truth_containment_passes: usize,
    unchanged_truth_checks: usize,
    unchanged_truth_passes: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct FamiliarityEvidence {
    samples: Vec<FamiliaritySample>,
    shared_floor_800: u16,
    practice_only_20: u16,
    shared_floor_advantage: i32,
    possession_increment_0_to_800: i32,
    possession_increment_800_to_1600: i32,
    possession_increment_1600_to_3200: i32,
    diminishing_returns: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
struct FamiliaritySample {
    shared_possessions: u32,
    shared_practices: u16,
    familiarity: u16,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct LeadershipChemistryEvidence {
    no_leader: LeadershipSnapshot,
    complementary: LeadershipSnapshot,
    alpha_conflict_low_success: LeadershipSnapshot,
    alpha_conflict_high_success: LeadershipSnapshot,
    low_chemistry: ChemistrySnapshot,
    high_chemistry: ChemistrySnapshot,
    maximum_absolute_chemistry_effect_basis_points: i16,
    chemistry_effect_cap_basis_points: i16,
    talent_relative_effect_status: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
struct LeadershipSnapshot {
    organization: u16,
    emotional_stability: u16,
    conflict_recovery: u16,
    late_game_composure: u16,
    alpha_tension_risk: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
struct ChemistrySnapshot {
    chemistry: u16,
    weighted_pair_familiarity: u16,
    effects_basis_points: BTreeMap<String, i16>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct PeopleEvidence {
    checkpoints: usize,
    stable_checkpoints: usize,
    stable_actionable_decisions: usize,
    stable_passive_interactions: usize,
    endangered_checkpoints: usize,
    endangered_actionable_decisions: usize,
    promise_status_counts: BTreeMap<String, usize>,
    decision_kind_counts: BTreeMap<String, usize>,
    passive_topic_counts: BTreeMap<String, usize>,
    morale_distribution: Distribution,
    portal_risk_distribution: Distribution,
    role_satisfaction_distribution: Distribution,
    coach_trust_distribution: Distribution,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct RecoveryEvidence {
    checkpoints: usize,
    discipline_incidents: usize,
    discipline_incident_rate: f64,
    academic_risk_low_support: u16,
    academic_risk_high_support: u16,
    injury_days_before: u16,
    injury_days_after: u16,
    injury_return_decisions: usize,
    academic_decisions: usize,
    fatigue_distribution: Distribution,
    workload_distribution: Distribution,
    eligibility_risk_distribution: Distribution,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProposedBand {
    metric: String,
    observed: String,
    proposed_lower: f64,
    proposed_upper: f64,
    unit: String,
    status: String,
    source: String,
    note: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Finding {
    severity: String,
    id: String,
    summary: String,
    disposition: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Measurement {
    development: DevelopmentEvidence,
    generation: GenerationEvidence,
    scouting: ScoutingEvidence,
    familiarity: FamiliarityEvidence,
    leadership_and_chemistry: LeadershipChemistryEvidence,
    people: PeopleEvidence,
    recovery: RecoveryEvidence,
    invariants: Invariants,
}

#[derive(Debug, Clone)]
struct TrajectoryObservation {
    starting_class: &'static str,
    talent_band: &'static str,
    environment: &'static str,
    archetype: &'static str,
    ability_gain: f64,
    overall_gain: f64,
}

fn main() -> Result<(), AnyError> {
    let mut profile = Profile::Evidence;
    let mut output = PathBuf::from("artifacts/verification/development-balance.json");
    let mut arguments = std::env::args().skip(1);
    while let Some(argument) = arguments.next() {
        match argument.as_str() {
            "--profile" => {
                profile = arguments
                    .next()
                    .ok_or("--profile requires a value")?
                    .parse()?;
            }
            "--output" => {
                output = PathBuf::from(arguments.next().ok_or("--output requires a value")?);
            }
            "--help" | "-h" => {
                println!(
                    "Usage: development_balance_evidence [--profile smoke|evidence|extended] [--output PATH]"
                );
                return Ok(());
            }
            _ => return Err(format!("unknown argument {argument:?}").into()),
        }
    }

    let evidence = run_evidence(profile)?;
    write_evidence(&output, &evidence)?;
    println!(
        "wrote {} trajectories, {} development checkpoints and {} freshmen to {} ({})",
        evidence.development.trajectories,
        evidence.development.checkpoints,
        evidence.generation.players,
        output.display(),
        evidence.integrity_digest
    );
    Ok(())
}

fn run_evidence(profile: Profile) -> Result<Evidence, AnyError> {
    let first = measure(profile)?;
    let second = measure(profile)?;
    let first_bytes = serde_json::to_vec(&first)?;
    let second_bytes = serde_json::to_vec(&second)?;
    let result_digest = blake3::hash(&first_bytes).to_hex().to_string();
    let replay_digest = blake3::hash(&second_bytes).to_hex().to_string();
    let exact_replay = first_bytes == second_bytes;
    let mut invariants = first.invariants.clone();
    invariants.check(
        exact_replay,
        "full calibration measurement did not replay byte-exactly",
    );

    let trajectories = 4 * 3 * 2 * 4 * profile.samples_per_stratum();
    let protocol = Protocol {
        profile: profile.as_str().to_owned(),
        seed_start: SEED_START,
        class_bands: 4,
        talent_bands: 3,
        environment_bands: 2,
        archetypes: 4,
        samples_per_stratum: profile.samples_per_stratum(),
        modeled_seasons: MODELED_SEASONS,
        checkpoints_per_season: CHECKPOINTS_PER_SEASON,
        career_trajectories: trajectories,
        development_checkpoints: trajectories * MODELED_SEASONS * CHECKPOINTS_PER_SEASON,
        generated_freshmen: profile.freshman_classes() * 500,
        scouting_pairs: profile.scouting_samples(),
        people_checkpoints: profile.people_samples(),
        recovery_checkpoints: profile.recovery_samples() + 3,
        quantile_method: "nearest-rank over sorted deterministic samples".to_owned(),
        pairing: "High/low conditions, scouting quality, leadership context and recovery support reuse identical identities and deterministic input streams until public authoritative actions diverge.".to_owned(),
    };
    invariants.check(
        first.development.trajectories == protocol.career_trajectories
            && first.development.checkpoints == protocol.development_checkpoints
            && first.generation.players == protocol.generated_freshmen
            && first.scouting.paired_players == protocol.scouting_pairs
            && first.people.checkpoints == protocol.people_checkpoints
            && first.recovery.checkpoints == protocol.recovery_checkpoints,
        "measurement sample counts did not match the declared protocol",
    );

    let proposed_baseline_bands = proposed_bands(&first);
    let findings = build_findings(&first);
    let unsupported_dynamics = vec![
        "Development checkpoints do not model age/class regression, offseason aging, eligibility exhaustion, redshirt progression, or player departure; the harness advances the fixture age only.".to_owned(),
        "Potential late-bloomer status and personality archetype labels have no direct development effect; only modeled personality dimensions contribute.".to_owned(),
        "The development action cannot train free-throw or speed ratings and does not model broad multi-attribute training plans.".to_owned(),
        "Injuries can rehabilitate through recovery checkpoints, but this crate does not generate new basketball injuries or recurrence events.".to_owned(),
        "Academics and discipline resolve at isolated checkpoints; no calendar, course load, team policy, suspension schedule, or season eligibility lifecycle is present.".to_owned(),
        "Chemistry emits bounded coordination basis-point projections but is not consumed by the current possession engine, so chemistry-versus-talent outcome magnitude cannot be measured end to end.".to_owned(),
        "Pair familiarity has no authoritative season-decay, relationship-event history, practice-schedule allocator, or persistence lifecycle in this crate.".to_owned(),
        "Routine interactions are policy summaries rather than a scheduled dialogue-frequency model, and people checkpoints do not apply chosen inbox actions.".to_owned(),
        "Scouting ranges always contain truth; the model produces midpoint error and uncertainty but cannot produce a range that excludes the true value.".to_owned(),
    ];
    let integration_gaps = vec![
        "No sim-world season advancement or SQLite persistence is exercised.".to_owned(),
        "No recruiting, portal, economy, AI action execution, or roster acquisition is exercised.".to_owned(),
        "No NAPI, Electron utility process, renderer, inbox UI, development UI, or packaged application path is exercised.".to_owned(),
        "No cross-platform or committed CI evidence exists; M9 remains In progress.".to_owned(),
    ];

    let mut evidence = Evidence {
        schema_version: EVIDENCE_SCHEMA_VERSION,
        evidence_kind: "deterministic-player-development-balance-baseline".to_owned(),
        generated_at: "deterministic-profile-output; wall-clock time intentionally omitted"
            .to_owned(),
        command: format!(
            "cargo +1.97.1 run --release -p sim-development --bin development_balance_evidence -- --profile {}",
            profile.as_str()
        ),
        scope: Scope {
            authority_path: "development_balance_evidence -> public sim_development actions -> authoritative results and digests".to_owned(),
            source_policy: "Locked comparisons use only the master specification and repository authority; numeric bands are explicitly unapproved proposals derived from this deterministic baseline.".to_owned(),
            assessment: "measured-baseline".to_owned(),
            release_gate_eligible: false,
            milestone_verified: false,
            caveat: "This is a crate-local aggregate calibration and invariant run. It does not prove world lifecycle, persistence, AI, UI, package, or cross-platform behavior.".to_owned(),
        },
        toolchain: Toolchain {
            rustc: command_version("rustc", &["+1.97.1", "--version"]),
            cargo: command_version("cargo", &["+1.97.1", "--version"]),
            package_version: env!("CARGO_PKG_VERSION").to_owned(),
            engine_version: DEVELOPMENT_ENGINE_VERSION.to_owned(),
            build_mode: if cfg!(debug_assertions) {
                "debug"
            } else {
                "release"
            }
            .to_owned(),
        },
        protocol,
        result_digest,
        replay_digest,
        exact_replay,
        invariants,
        development: first.development,
        generation: first.generation,
        scouting: first.scouting,
        familiarity: first.familiarity,
        leadership_and_chemistry: first.leadership_and_chemistry,
        people: first.people,
        recovery: first.recovery,
        proposed_baseline_bands,
        findings,
        unsupported_dynamics,
        integration_gaps,
        integrity_digest: String::new(),
    };
    evidence.integrity_digest = evidence_digest(&evidence)?;
    validate_evidence(&evidence)?;
    Ok(evidence)
}

fn measure(profile: Profile) -> Result<Measurement, AnyError> {
    let mut invariants = Invariants::default();
    let development = measure_development(profile, &mut invariants)?;
    let generation = measure_generation(profile, &mut invariants)?;
    let scouting = measure_scouting(profile, &mut invariants)?;
    let familiarity = measure_familiarity(&mut invariants)?;
    let leadership_and_chemistry = measure_leadership_chemistry(&mut invariants)?;
    let people = measure_people(profile, &mut invariants)?;
    let recovery = measure_recovery(profile, &mut invariants)?;
    exercise_public_boundary_rejections(&mut invariants)?;
    Ok(Measurement {
        development,
        generation,
        scouting,
        familiarity,
        leadership_and_chemistry,
        people,
        recovery,
        invariants,
    })
}

fn measure_development(
    profile: Profile,
    invariants: &mut Invariants,
) -> Result<DevelopmentEvidence, AnyError> {
    let classes = [
        ("freshman", 18_u8),
        ("sophomore", 19),
        ("junior", 20),
        ("senior", 21),
    ];
    let talents = [
        ("developmental", 55_u8, 78_u8),
        ("starter", 70, 88),
        ("elite", 84, 96),
    ];
    let environments = ["low", "high"];
    let archetypes = [
        ("loyalDeveloper", PersonalityArchetype::LoyalDeveloper),
        ("quietLeader", PersonalityArchetype::QuietLeader),
        ("independentStar", PersonalityArchetype::IndependentStar),
        (
            "volatileCompetitor",
            PersonalityArchetype::VolatileCompetitor,
        ),
    ];
    let focuses = [
        SkillFocus::Finishing,
        SkillFocus::Midrange,
        SkillFocus::ThreePoint,
        SkillFocus::BallHandling,
        SkillFocus::Passing,
        SkillFocus::PerimeterDefense,
        SkillFocus::InteriorDefense,
        SkillFocus::OffensiveRebounding,
        SkillFocus::DefensiveRebounding,
        SkillFocus::Athleticism,
        SkillFocus::Strength,
        SkillFocus::Stamina,
        SkillFocus::BasketballIq,
    ];
    let tendency_focuses = [
        TendencyFocus::MoreThreePointAttempts,
        TendencyFocus::MorePassing,
        TendencyFocus::MoreRimPressure,
        TendencyFocus::LessMidrange,
    ];

    let mut observations = Vec::new();
    let mut checkpoint_gains = Vec::new();
    let mut quality_signals = Vec::new();
    let mut regressions = 0;
    let mut ceiling_violations = 0;
    let mut rating_bound_violations = 0;
    let mut capped_skill_events = 0;
    let mut checkpoints = 0;

    for (class_index, (class_name, starting_age)) in classes.iter().enumerate() {
        for (talent_index, (talent_name, start, ceiling)) in talents.iter().enumerate() {
            for environment in &environments {
                for (archetype_name, archetype) in &archetypes {
                    for sample in 0..profile.samples_per_stratum() {
                        let trajectory_index = observations.len();
                        let identity_index = class_index * 100_000 + talent_index * 1_000 + sample;
                        let mut player = development_player(
                            &stable_player_id(identity_index),
                            *starting_age,
                            *start,
                            *ceiling,
                            *archetype,
                            environment,
                        )?;
                        let before_sum = attribute_sum(&player.attributes);
                        let before_overall = player.attributes.average();

                        for season in 0..MODELED_SEASONS {
                            player.age = starting_age.saturating_add(season as u8);
                            for checkpoint in 0..CHECKPOINTS_PER_SEASON {
                                let sequence = season * CHECKPOINTS_PER_SEASON + checkpoint;
                                let before_checkpoint_sum = attribute_sum(&player.attributes);
                                let input = DevelopmentCheckpointInput {
                                    schema_version: DEVELOPMENT_SCHEMA_VERSION,
                                    save_seed: (SEED_START + sample as u64).to_string(),
                                    season_id: format!("ssn_balance{season:02}"),
                                    checkpoint_id: format!(
                                        "dev{class_index:01}{talent_index:01}{sample:03}{sequence:02}"
                                    ),
                                    player,
                                    plan: TrainingPlan {
                                        skill_focus: Some(focuses[sequence % focuses.len()]),
                                        tendency_focus: Some(
                                            tendency_focuses[sequence % tendency_focuses.len()],
                                        ),
                                        intensity: score(650),
                                        conditioning_emphasis: score(600),
                                        recovery_emphasis: score(700),
                                    },
                                    coach_development: rating(if *environment == "high" {
                                        90
                                    } else {
                                        45
                                    }),
                                    practice_quality: score(if *environment == "high" {
                                        900
                                    } else {
                                        400
                                    }),
                                    facility_quality: score(if *environment == "high" {
                                        900
                                    } else {
                                        350
                                    }),
                                    game_experience: score(if *environment == "high" {
                                        800
                                    } else {
                                        250
                                    }),
                                    morale: score(if *environment == "high" { 800 } else { 450 }),
                                    coach_trust: score(if *environment == "high" {
                                        800
                                    } else {
                                        400
                                    }),
                                    days: 45,
                                };
                                let result = resolve_development_checkpoint(&input)?;
                                checkpoints += 1;
                                invariants.digest(
                                    verify_development_checkpoint_digest(&result),
                                    "development checkpoint digest failed",
                                );
                                invariants
                                    .explanations(&result.explanations, "development checkpoint");
                                let repeated = resolve_development_checkpoint(&input)?;
                                invariants.check(
                                    result == repeated,
                                    "development checkpoint did not replay exactly",
                                );
                                let after_sum = attribute_sum(&result.player.attributes);
                                if after_sum < before_checkpoint_sum {
                                    regressions += 1;
                                }
                                checkpoint_gains.push(f64::from(
                                    after_sum.saturating_sub(before_checkpoint_sum),
                                ));
                                if let Some(quality) = result
                                    .explanations
                                    .iter()
                                    .find(|factor| factor.code == "development-quality")
                                {
                                    quality_signals.push(f64::from(quality.impact));
                                }
                                ceiling_violations += result
                                    .player
                                    .attributes
                                    .values()
                                    .iter()
                                    .filter(|value| {
                                        value.value() > result.player.potential.true_ceiling
                                    })
                                    .count();
                                rating_bound_violations += result
                                    .player
                                    .attributes
                                    .values()
                                    .iter()
                                    .filter(|value| !(25..=99).contains(&value.value()))
                                    .count();
                                capped_skill_events += result
                                    .player
                                    .attributes
                                    .values()
                                    .iter()
                                    .filter(|value| {
                                        value.value() == result.player.potential.true_ceiling
                                    })
                                    .count();
                                player = result.player;
                            }
                        }
                        let after_sum = attribute_sum(&player.attributes);
                        observations.push(TrajectoryObservation {
                            starting_class: class_name,
                            talent_band: talent_name,
                            environment,
                            archetype: archetype_name,
                            ability_gain: f64::from(after_sum.saturating_sub(before_sum)),
                            overall_gain: f64::from(
                                player.attributes.average().saturating_sub(before_overall),
                            ),
                        });
                        let _ = trajectory_index;
                    }
                }
            }
        }
    }

    let ability_gains = observations
        .iter()
        .map(|observation| observation.ability_gain)
        .collect::<Vec<_>>();
    let overall_gains = observations
        .iter()
        .map(|observation| observation.overall_gain)
        .collect::<Vec<_>>();
    let visible_overall_increase_trajectories =
        overall_gains.iter().filter(|gain| **gain > 0.0).count();
    let by_starting_class = classes
        .iter()
        .map(|(name, _)| {
            summarize_group(&observations, format!("class:{name}"), |item| {
                item.starting_class == *name
            })
        })
        .collect();
    let by_talent_band = talents
        .iter()
        .map(|(name, _, _)| {
            summarize_group(&observations, format!("talent:{name}"), |item| {
                item.talent_band == *name
            })
        })
        .collect();
    let by_environment = environments
        .iter()
        .map(|name| {
            summarize_group(&observations, format!("environment:{name}"), |item| {
                item.environment == *name
            })
        })
        .collect::<Vec<_>>();
    let by_archetype = archetypes
        .iter()
        .map(|(name, _)| {
            summarize_group(&observations, format!("archetype:{name}"), |item| {
                item.archetype == *name
            })
        })
        .collect();
    let mut class_talent_environment_strata = Vec::new();
    for (class_name, _) in classes {
        for (talent_name, _, _) in talents {
            for environment in environments {
                class_talent_environment_strata.push(summarize_group(
                    &observations,
                    format!("{class_name}/{talent_name}/{environment}"),
                    |item| {
                        item.starting_class == class_name
                            && item.talent_band == talent_name
                            && item.environment == environment
                    },
                ));
            }
        }
    }
    let high_mean = by_environment
        .iter()
        .find(|group| group.group == "environment:high")
        .map_or(0.0, |group| group.ability_gain.mean);
    let low_mean = by_environment
        .iter()
        .find(|group| group.group == "environment:low")
        .map_or(0.0, |group| group.ability_gain.mean);
    invariants.locked(
        high_mean > low_mean,
        "high drive/coaching/facilities did not outperform low conditions",
    );
    invariants.check(regressions == 0, "development action regressed an ability");
    invariants.check(
        ceiling_violations == 0 && rating_bound_violations == 0,
        "development crossed a potential or rating bound",
    );

    let (independence_checks, independence_passes, tendency_steps, projection_witness) =
        measure_tendency_independence(profile, invariants)?;

    Ok(DevelopmentEvidence {
        trajectories: observations.len(),
        checkpoints,
        focused_opportunities: checkpoint_gains.len(),
        ability_gain_per_trajectory: distribution(&ability_gains),
        overall_gain_per_trajectory: distribution(&overall_gains),
        focused_gain_per_checkpoint: distribution(&checkpoint_gains),
        quality_signal: distribution(&quality_signals),
        regressions,
        ceiling_violations,
        rating_bound_violations,
        capped_skill_events,
        visible_overall_increase_trajectories,
        by_starting_class,
        by_talent_band,
        by_environment,
        by_archetype,
        class_talent_environment_strata,
        high_minus_low_mean_ability_gain: round6(high_mean - low_mean),
        tendency_ability_independence_checks: independence_checks,
        tendency_ability_independence_passes: independence_passes,
        tendency_step_distribution: distribution(&tendency_steps),
        projection_witness,
    })
}

fn measure_tendency_independence(
    profile: Profile,
    invariants: &mut Invariants,
) -> Result<(usize, usize, Vec<f64>, ProjectionWitness), AnyError> {
    let samples = profile.scouting_samples();
    let mut checks = 0;
    let mut passes = 0;
    let mut steps = Vec::new();
    for sample in 0..samples {
        let player = development_player(
            &stable_player_id(8_000_000 + sample),
            19,
            72,
            90,
            PersonalityArchetype::LoyalDeveloper,
            "high",
        )?;
        let tendency_before = player.tendencies.clone();
        let attributes_before = player.attributes.clone();
        let tendency_input = DevelopmentCheckpointInput {
            schema_version: DEVELOPMENT_SCHEMA_VERSION,
            save_seed: (SEED_START + sample as u64).to_string(),
            season_id: "ssn_tendency".to_owned(),
            checkpoint_id: format!("tendency{sample:05}"),
            player: player.clone(),
            plan: TrainingPlan {
                skill_focus: None,
                tendency_focus: Some(TendencyFocus::MoreThreePointAttempts),
                intensity: score(650),
                conditioning_emphasis: score(500),
                recovery_emphasis: score(650),
            },
            coach_development: rating(80),
            practice_quality: score(800),
            facility_quality: score(750),
            game_experience: score(600),
            morale: score(750),
            coach_trust: score(750),
            days: 30,
        };
        let tendency_result = resolve_development_checkpoint(&tendency_input)?;
        checks += 1;
        if tendency_result.player.attributes == attributes_before {
            passes += 1;
        }
        steps.push(f64::from(
            tendency_result
                .player
                .tendencies
                .three_point_frequency
                .value()
                .saturating_sub(tendency_before.three_point_frequency.value()),
        ));

        let ability_input = DevelopmentCheckpointInput {
            checkpoint_id: format!("ability{sample:05}"),
            player,
            plan: TrainingPlan {
                skill_focus: Some(SkillFocus::ThreePoint),
                tendency_focus: None,
                intensity: score(650),
                conditioning_emphasis: score(500),
                recovery_emphasis: score(650),
            },
            ..tendency_input
        };
        let ability_result = resolve_development_checkpoint(&ability_input)?;
        checks += 1;
        if ability_result.player.tendencies == tendency_before {
            passes += 1;
        }
    }
    invariants.locked(
        checks == passes,
        "ability and tendency training mutated the other state family",
    );
    invariants.locked(
        steps.iter().all(|step| (1.0..=4.0).contains(step)),
        "tendency training did not change gradually in the observed checkpoint",
    );

    let selective = development_player(
        &stable_player_id(8_900_001),
        20,
        70,
        95,
        PersonalityArchetype::ReservedSpecialist,
        "high",
    )?;
    let mut selective = selective;
    selective.attributes.three_point = rating(92);
    selective.tendencies.three_point_frequency = scale(20);
    let frequent = development_player(
        &stable_player_id(8_900_002),
        20,
        70,
        90,
        PersonalityArchetype::OpportunitySeeker,
        "high",
    )?;
    let mut frequent = frequent;
    frequent.attributes.three_point = rating(65);
    frequent.tendencies.three_point_frequency = scale(90);
    let selective_projection = project_three_point_profile(&selective);
    let frequent_projection = project_three_point_profile(&frequent);
    invariants.locked(
        selective_projection.make_percentage_permille
            > frequent_projection.make_percentage_permille
            && selective_projection.attempts_per_100_possessions
                < frequent_projection.attempts_per_100_possessions,
        "three-point ability and tendency did not control separate projection dimensions",
    );
    Ok((
        checks,
        passes,
        steps,
        ProjectionWitness {
            high_ability_low_tendency_make_permille: selective_projection.make_percentage_permille,
            high_ability_low_tendency_attempts_per_100: selective_projection
                .attempts_per_100_possessions,
            average_ability_high_tendency_make_permille: frequent_projection
                .make_percentage_permille,
            average_ability_high_tendency_attempts_per_100: frequent_projection
                .attempts_per_100_possessions,
        },
    ))
}

fn measure_generation(
    profile: Profile,
    invariants: &mut Invariants,
) -> Result<GenerationEvidence, AnyError> {
    let mut overalls = Vec::new();
    let mut potentials = Vec::new();
    let mut elite = 0;
    let mut historic = 0;
    let mut classes_with_elite = 0;
    let mut classes_with_historic = 0;
    let mut maximum_overall = 0;
    let mut attribute_average_mismatches = 0;
    let mut invalid_projections = 0;
    let mut digest_chain = blake3::Hasher::new();
    digest_chain.update(b"cbb-dynasty/development-balance/classes/v1");

    for class_index in 0..profile.freshman_classes() {
        let input = FreshmanClassInput {
            schema_version: DEVELOPMENT_SCHEMA_VERSION,
            save_seed: (SEED_START + 10_000 + class_index as u64).to_string(),
            class_id: format!("balanceclass{class_index:04}"),
            size: 500,
        };
        let class = generate_freshman_class(&input)?;
        invariants.digest(
            verify_freshman_class_digest(&class),
            "freshman class digest failed",
        );
        invariants.check(
            generate_freshman_class(&input)? == class,
            "freshman class did not replay exactly",
        );
        digest_chain.update(class.authoritative_digest.as_bytes());
        let mut class_elite = false;
        let mut class_historic = false;
        for player in class.players {
            overalls.push(f64::from(player.overall));
            potentials.push(f64::from(player.potential_ceiling));
            maximum_overall = maximum_overall.max(player.overall);
            if player.overall > 90 {
                elite += 1;
                class_elite = true;
            }
            if player.overall > 95 {
                historic += 1;
                class_historic = true;
            }
            attribute_average_mismatches +=
                usize::from(player.overall != player.attributes.average());
            invalid_projections += usize::from(
                player.potential_ceiling < player.overall
                    || !(4..=32).contains(&player.production_projection.minutes_per_game)
                    || !(8..=32).contains(&player.production_projection.usage),
            );
        }
        classes_with_elite += usize::from(class_elite);
        classes_with_historic += usize::from(class_historic);
    }
    invariants.locked(
        elite > 0,
        "generated batches contained no freshman above 90",
    );
    invariants.locked(
        historic > 0,
        "generated batches contained no historic freshman above 95",
    );
    invariants.locked(
        elite > historic,
        "historic freshman were not scarcer than the broader elite tier",
    );
    invariants.locked(
        attribute_average_mismatches == 0 && invalid_projections == 0,
        "generated elite ratings were not supported by attributes and projection bounds",
    );
    Ok(GenerationEvidence {
        classes: profile.freshman_classes(),
        players: overalls.len(),
        overall_distribution: distribution(&overalls),
        potential_distribution: distribution(&potentials),
        elite_above_90: elite,
        historic_above_95: historic,
        elite_rate: round6(elite as f64 / overalls.len() as f64),
        historic_rate: round6(historic as f64 / overalls.len() as f64),
        classes_with_elite,
        classes_with_historic,
        maximum_overall,
        attribute_average_mismatches,
        invalid_projections,
        class_digest_chain: digest_chain.finalize().to_hex().to_string(),
    })
}

fn measure_scouting(
    profile: Profile,
    invariants: &mut Invariants,
) -> Result<ScoutingEvidence, AnyError> {
    let class = generate_freshman_class(&FreshmanClassInput {
        schema_version: DEVELOPMENT_SCHEMA_VERSION,
        save_seed: (SEED_START + 20_000).to_string(),
        class_id: "scoutingbalance".to_owned(),
        size: profile.scouting_samples() as u16,
    })?;
    let mut weak_widths = Vec::new();
    let mut strong_widths = Vec::new();
    let mut weak_errors = Vec::new();
    let mut strong_errors = Vec::new();
    let mut weak_confidences = Vec::new();
    let mut strong_confidences = Vec::new();
    let mut narrower = 0;
    let mut containment_checks = 0;
    let mut containment_passes = 0;
    let mut unchanged_checks = 0;
    let mut unchanged_passes = 0;

    for (index, truth) in class.players.into_iter().enumerate() {
        let original_digest = scouting_truth_digest(&truth)?;
        let weak = scout_development_player(&ScoutingRequest {
            schema_version: DEVELOPMENT_SCHEMA_VERSION,
            save_seed: (SEED_START + 20_000).to_string(),
            report_id: format!("weakreport{index:04}"),
            truth: truth.clone(),
            evaluator_skill: score(250),
            film_quality: score(200),
            competition_translation: score(150),
            prior_evaluations: 0,
        })?;
        let strong = scout_development_player(&ScoutingRequest {
            schema_version: DEVELOPMENT_SCHEMA_VERSION,
            save_seed: (SEED_START + 20_000).to_string(),
            report_id: format!("strongreport{index:04}"),
            truth: truth.clone(),
            evaluator_skill: score(900),
            film_quality: score(900),
            competition_translation: score(850),
            prior_evaluations: 8,
        })?;
        invariants.digest(
            verify_scouting_report_digest(&weak) && verify_scouting_report_digest(&strong),
            "scouting report digest failed",
        );
        let truth_values = truth
            .attributes
            .values()
            .into_iter()
            .map(|value| value.value())
            .collect::<Vec<_>>();
        let weak_width = report_width(&weak);
        let strong_width = report_width(&strong);
        weak_widths.push(weak_width);
        strong_widths.push(strong_width);
        weak_errors.push(report_midpoint_error(&weak, &truth_values));
        strong_errors.push(report_midpoint_error(&strong, &truth_values));
        weak_confidences.push(f64::from(weak.overall_confidence.value()));
        strong_confidences.push(f64::from(strong.overall_confidence.value()));
        narrower += usize::from(strong_width < weak_width);
        for (report, values) in [(&weak, &truth_values), (&strong, &truth_values)] {
            for (attribute, truth_value) in report.attributes.iter().zip(values) {
                containment_checks += 1;
                containment_passes += usize::from(
                    attribute.estimated_range[0] <= *truth_value
                        && *truth_value <= attribute.estimated_range[1],
                );
            }
        }
        unchanged_checks += 2;
        unchanged_passes += usize::from(weak.truth_digest == original_digest);
        unchanged_passes += usize::from(strong.truth_digest == original_digest);
    }
    invariants.locked(
        narrower == profile.scouting_samples()
            && mean(&strong_confidences) > mean(&weak_confidences),
        "better repeated scouting did not narrow every report and raise confidence",
    );
    invariants.locked(
        unchanged_checks == unchanged_passes,
        "scouting changed or misidentified authoritative player truth",
    );
    invariants.check(
        containment_checks == containment_passes,
        "a scouting range did not contain the true value",
    );
    Ok(ScoutingEvidence {
        paired_players: profile.scouting_samples(),
        weak_early_width: distribution(&weak_widths),
        strong_later_width: distribution(&strong_widths),
        weak_early_midpoint_error: distribution(&weak_errors),
        strong_later_midpoint_error: distribution(&strong_errors),
        weak_early_confidence: distribution(&weak_confidences),
        strong_later_confidence: distribution(&strong_confidences),
        narrower_reports: narrower,
        truth_containment_checks: containment_checks,
        truth_containment_passes: containment_passes,
        unchanged_truth_checks: unchanged_checks,
        unchanged_truth_passes: unchanged_passes,
    })
}

fn measure_familiarity(invariants: &mut Invariants) -> Result<FamiliarityEvidence, AnyError> {
    let mut samples = Vec::new();
    for possessions in [0_u32, 200, 800, 1_600, 3_200] {
        for practices in [0_u16, 20, 80] {
            let result = recalculate_pair_familiarity(pair(1, 2, possessions, practices)?)?;
            invariants.explanations(&result.explanations, "pair familiarity");
            samples.push(FamiliaritySample {
                shared_possessions: possessions,
                shared_practices: practices,
                familiarity: result.familiarity.value(),
            });
        }
    }
    let at = |possessions, practices| {
        samples
            .iter()
            .find(|sample| {
                sample.shared_possessions == possessions && sample.shared_practices == practices
            })
            .map_or(0, |sample| sample.familiarity)
    };
    let shared_800 = at(800, 0);
    let practice_20 = at(0, 20);
    let gain_0_800 = i32::from(shared_800) - i32::from(at(0, 0));
    let gain_800_1600 = i32::from(at(1_600, 0)) - i32::from(shared_800);
    let gain_1600_3200 = i32::from(at(3_200, 0)) - i32::from(at(1_600, 0));
    let diminishing = gain_0_800 > gain_800_1600 && gain_800_1600 > gain_1600_3200;
    invariants.locked(
        shared_800 > practice_20,
        "800 shared possessions did not outweigh limited practice-only familiarity",
    );
    invariants.locked(
        diminishing,
        "shared-possession familiarity did not show diminishing returns",
    );
    Ok(FamiliarityEvidence {
        samples,
        shared_floor_800: shared_800,
        practice_only_20: practice_20,
        shared_floor_advantage: i32::from(shared_800) - i32::from(practice_20),
        possession_increment_0_to_800: gain_0_800,
        possession_increment_800_to_1600: gain_800_1600,
        possession_increment_1600_to_3200: gain_1600_3200,
        diminishing_returns: diminishing,
    })
}

fn measure_leadership_chemistry(
    invariants: &mut Invariants,
) -> Result<LeadershipChemistryEvidence, AnyError> {
    let neutral = LeadershipContext {
        team_success: score(650),
        usage_conflict: score(250),
        recent_adversity: score(300),
    };
    let no_leader = assess_leadership(&[], &neutral)?;
    let complementary = assess_leadership(
        &[
            leader(20, LeadershipStyle::VocalOrganizer, 820, 80, 85, 800, false),
            leader(
                21,
                LeadershipStyle::EmotionalStabilizer,
                780,
                70,
                90,
                850,
                false,
            ),
        ],
        &neutral,
    )?;
    let alpha_profiles = [
        leader(22, LeadershipStyle::VocalOrganizer, 850, 90, 40, 300, true),
        leader(
            23,
            LeadershipStyle::CompetitiveEnforcer,
            800,
            88,
            45,
            350,
            true,
        ),
        leader(
            24,
            LeadershipStyle::TacticalCommunicator,
            780,
            85,
            55,
            400,
            true,
        ),
    ];
    let alpha_low = assess_leadership(
        &alpha_profiles,
        &LeadershipContext {
            team_success: score(250),
            usage_conflict: score(900),
            recent_adversity: score(700),
        },
    )?;
    let alpha_high = assess_leadership(
        &alpha_profiles,
        &LeadershipContext {
            team_success: score(900),
            usage_conflict: score(150),
            recent_adversity: score(150),
        },
    )?;
    for (name, assessment) in [
        ("no leader", &no_leader),
        ("complementary leadership", &complementary),
        ("alpha conflict low success", &alpha_low),
        ("alpha conflict high success", &alpha_high),
    ] {
        invariants.explanations(&assessment.explanations, name);
    }
    invariants.locked(
        complementary.organization > no_leader.organization
            && complementary.emotional_stability > no_leader.emotional_stability
            && complementary.conflict_recovery > no_leader.conflict_recovery,
        "complementary leadership did not improve stabilization over a leadership void",
    );
    invariants.locked(
        alpha_low.alpha_tension_risk > alpha_high.alpha_tension_risk
            && alpha_low.alpha_tension_risk.value() >= 850,
        "alpha tension was not severe and conditional on role/usage/team context",
    );

    let low_context = chemistry_context(false, &no_leader)?;
    let high_context = chemistry_context(true, &complementary)?;
    let low_chemistry = calculate_lineup_chemistry(&low_context)?;
    let high_chemistry = calculate_lineup_chemistry(&high_context)?;
    invariants.explanations(&low_chemistry.explanations, "low lineup chemistry");
    invariants.explanations(&high_chemistry.explanations, "high lineup chemistry");
    let max_effect = low_chemistry
        .effects
        .values()
        .into_iter()
        .chain(high_chemistry.effects.values())
        .map(i16::abs)
        .max()
        .unwrap_or(0);
    invariants.locked(
        high_chemistry.chemistry > low_chemistry.chemistry,
        "shared floor/system/role/leadership inputs did not improve lineup chemistry",
    );
    invariants.locked(
        max_effect <= sim_development::ChemistryEffects::MAX_ABSOLUTE_EFFECT_BASIS_POINTS,
        "chemistry effect crossed the explicit narrow coordination cap",
    );
    Ok(LeadershipChemistryEvidence {
        no_leader: leadership_snapshot(&no_leader),
        complementary: leadership_snapshot(&complementary),
        alpha_conflict_low_success: leadership_snapshot(&alpha_low),
        alpha_conflict_high_success: leadership_snapshot(&alpha_high),
        low_chemistry: chemistry_snapshot(&low_chemistry),
        high_chemistry: chemistry_snapshot(&high_chemistry),
        maximum_absolute_chemistry_effect_basis_points: max_effect,
        chemistry_effect_cap_basis_points:
            sim_development::ChemistryEffects::MAX_ABSOLUTE_EFFECT_BASIS_POINTS,
        talent_relative_effect_status: "not measurable: sim-development emits coordination projections, but sim-core does not consume them as game inputs".to_owned(),
    })
}

fn measure_people(
    profile: Profile,
    invariants: &mut Invariants,
) -> Result<PeopleEvidence, AnyError> {
    let samples = profile.people_samples();
    let stable_samples = samples / 2;
    let mut stable_decisions = 0;
    let mut stable_passive = 0;
    let mut endangered_decisions = 0;
    let mut promise_status_counts = BTreeMap::new();
    let mut decision_kind_counts = BTreeMap::new();
    let mut passive_topic_counts = BTreeMap::new();
    let mut morale_values = Vec::new();
    let mut portal_values = Vec::new();
    let mut role_values = Vec::new();
    let mut trust_values = Vec::new();

    for sample in 0..samples {
        let stable = sample < stable_samples;
        let input = if stable {
            people_input(sample, true)?
        } else {
            people_input(sample, false)?
        };
        let result = resolve_people_checkpoint(&input)?;
        invariants.digest(
            verify_people_checkpoint_digest(&result),
            "people checkpoint digest failed",
        );
        invariants.check(
            resolve_people_checkpoint(&input)? == result,
            "people checkpoint did not replay exactly",
        );
        invariants.explanations(&result.state.explanations, "people checkpoint state");
        for decision in &result.inbox {
            invariants.decision(decision, "people checkpoint inbox decision");
            *decision_kind_counts
                .entry(enum_name(decision.kind))
                .or_insert(0) += 1;
        }
        for interaction in &result.passive_interactions {
            *passive_topic_counts
                .entry(enum_name(interaction.topic))
                .or_insert(0) += 1;
        }
        for promise in &result.promises {
            *promise_status_counts
                .entry(enum_name(promise.status))
                .or_insert(0) += 1;
        }
        if stable {
            stable_decisions += result.inbox.len();
            stable_passive += result.passive_interactions.len();
        } else {
            endangered_decisions += result.inbox.len();
        }
        morale_values.push(f64::from(result.state.morale.value()));
        portal_values.push(f64::from(result.state.portal_risk.value()));
        role_values.push(f64::from(result.state.role_satisfaction.value()));
        trust_values.push(f64::from(result.state.coach_trust.value()));
    }
    invariants.locked(
        stable_decisions == 0,
        "stable routine people checkpoints created mandatory actionable dialogue",
    );
    invariants.locked(
        endangered_decisions == samples - stable_samples,
        "endangered high-importance role promises did not create exactly one action per checkpoint",
    );
    Ok(PeopleEvidence {
        checkpoints: samples,
        stable_checkpoints: stable_samples,
        stable_actionable_decisions: stable_decisions,
        stable_passive_interactions: stable_passive,
        endangered_checkpoints: samples - stable_samples,
        endangered_actionable_decisions: endangered_decisions,
        promise_status_counts,
        decision_kind_counts,
        passive_topic_counts,
        morale_distribution: distribution(&morale_values),
        portal_risk_distribution: distribution(&portal_values),
        role_satisfaction_distribution: distribution(&role_values),
        coach_trust_distribution: distribution(&trust_values),
    })
}

fn measure_recovery(
    profile: Profile,
    invariants: &mut Invariants,
) -> Result<RecoveryEvidence, AnyError> {
    let mut incidents = 0;
    let mut fatigue = Vec::new();
    let mut workload = Vec::new();
    let mut eligibility_risk = Vec::new();
    for sample in 0..profile.recovery_samples() {
        let input = recovery_input(sample, 650, 750, None)?;
        let result = resolve_recovery_checkpoint(&input)?;
        invariants.digest(
            verify_recovery_checkpoint_digest(&result),
            "recovery checkpoint digest failed",
        );
        invariants.check(
            resolve_recovery_checkpoint(&input)? == result,
            "recovery checkpoint did not replay exactly",
        );
        invariants.explanations(&result.explanations, "recovery checkpoint");
        for decision in &result.decisions {
            invariants.decision(decision, "recovery checkpoint decision");
        }
        incidents += usize::from(result.discipline.incident_count > 0);
        fatigue.push(f64::from(result.availability.short_term_fatigue.value()));
        workload.push(f64::from(result.availability.long_term_workload.value()));
        eligibility_risk.push(f64::from(result.academics.eligibility_risk.value()));
    }
    let low_support = resolve_recovery_checkpoint(&recovery_input(20_001, 200, 100, None)?)?;
    let high_support = resolve_recovery_checkpoint(&recovery_input(20_001, 200, 900, None)?)?;
    invariants.locked(
        high_support.academics.eligibility_risk < low_support.academics.eligibility_risk,
        "higher academic support did not reduce eligibility risk",
    );
    let injury = InjuryState {
        body_area: "ankle".to_owned(),
        severity: 2,
        days_remaining: 10,
        medical_confidence: score(600),
        recurrence_risk: score(300),
        playing_through: false,
    };
    let injury_input = recovery_input(20_002, 500, 750, Some(injury.clone()))?;
    let injury_result = resolve_recovery_checkpoint(&injury_input)?;
    let injury_after = injury_result
        .availability
        .injury
        .as_ref()
        .map_or(0, |state| state.days_remaining);
    let injury_return_decisions = injury_result
        .decisions
        .iter()
        .filter(|decision| decision.kind == DecisionKind::InjuryReturn)
        .count();
    let academic_decisions = low_support
        .decisions
        .iter()
        .filter(|decision| decision.kind == DecisionKind::AcademicEligibility)
        .count();
    invariants.locked(
        injury_after < injury.days_remaining && injury_return_decisions == 1,
        "injury rehabilitation did not reduce days and surface the return window",
    );
    Ok(RecoveryEvidence {
        checkpoints: profile.recovery_samples() + 3,
        discipline_incidents: incidents,
        discipline_incident_rate: round6(incidents as f64 / profile.recovery_samples() as f64),
        academic_risk_low_support: low_support.academics.eligibility_risk.value(),
        academic_risk_high_support: high_support.academics.eligibility_risk.value(),
        injury_days_before: injury.days_remaining,
        injury_days_after: injury_after,
        injury_return_decisions,
        academic_decisions,
        fatigue_distribution: distribution(&fatigue),
        workload_distribution: distribution(&workload),
        eligibility_risk_distribution: distribution(&eligibility_risk),
    })
}

fn exercise_public_boundary_rejections(invariants: &mut Invariants) -> Result<(), AnyError> {
    let mut people = people_input(99_001, true)?;
    people.state.schema_version += 1;
    let nested_rejected = resolve_people_checkpoint(&people).is_err();
    invariants.nested_schema_rejections += usize::from(nested_rejected);
    invariants.check(
        nested_rejected,
        "people checkpoint accepted an unsupported nested state schema",
    );

    let profile = leader(90, LeadershipStyle::VocalOrganizer, 800, 80, 80, 800, false);
    let duplicate_rejected = assess_leadership(
        &[profile.clone(), profile],
        &LeadershipContext {
            team_success: score(500),
            usage_conflict: score(500),
            recent_adversity: score(500),
        },
    )
    .is_err();
    invariants.duplicate_leadership_rejections += usize::from(duplicate_rejected);
    invariants.check(
        duplicate_rejected,
        "leadership assessment accepted duplicate player identities",
    );

    let leadership = assess_leadership(
        &[],
        &LeadershipContext {
            team_success: score(500),
            usage_conflict: score(500),
            recent_adversity: score(500),
        },
    )?;
    let mut forged = pair(91, 92, 0, 0)?;
    forged.familiarity = score(1_000);
    let context = ChemistryContext {
        players: [
            stable_player_id(91),
            stable_player_id(92),
            stable_player_id(93),
            stable_player_id(94),
            stable_player_id(95),
        ],
        pair_familiarity: vec![forged],
        system_familiarity: score(500),
        role_clarity: score(500),
        usage_compatibility: score(500),
        defensive_communication: score(500),
        current_morale: score(500),
        coach_trust: score(500),
        leadership,
    };
    let forged_rejected = calculate_lineup_chemistry(&context).is_err();
    invariants.forged_familiarity_rejections += usize::from(forged_rejected);
    invariants.check(
        forged_rejected,
        "lineup chemistry accepted caller-forged pair familiarity",
    );
    Ok(())
}

fn development_player(
    id: &PlayerId,
    age: u8,
    ability: u8,
    ceiling: u8,
    archetype: PersonalityArchetype,
    environment: &str,
) -> Result<DevelopmentPlayer, AnyError> {
    let high = environment == "high";
    Ok(DevelopmentPlayer {
        schema_version: DEVELOPMENT_SCHEMA_VERSION,
        player_id: id.clone(),
        age,
        attributes: attributes(ability),
        tendencies: tendencies(50),
        personality: PlayerPersonality {
            drive: scale(if high { 90 } else { 35 }),
            team_orientation: scale(70),
            stability: scale(65),
            coachability: scale(if high { 90 } else { 35 }),
            presence: scale(60),
            archetype,
        },
        potential: PotentialProfile {
            true_ceiling: ceiling,
            staff_range: [ceiling.saturating_sub(8).max(25), ceiling.min(99)],
            confidence: score(500),
            late_bloomer: matches!(archetype, PersonalityArchetype::LoyalDeveloper),
        },
        availability: availability(None),
        academics: academics(750, 200),
        discipline: discipline(150),
    })
}

fn people_input(index: usize, stable: bool) -> Result<PeopleCheckpointInput, AnyError> {
    let baseline = if stable { 800 } else { 100 };
    Ok(PeopleCheckpointInput {
        schema_version: DEVELOPMENT_SCHEMA_VERSION,
        save_seed: (SEED_START + index as u64).to_string(),
        season_id: "ssn_people".to_owned(),
        checkpoint_id: format!("people{index:06}"),
        state: morale_state(&stable_player_id(3_000_000 + index), baseline),
        promises: if stable {
            vec![RolePromise {
                promise_id: format!("stablepromise{index:06}"),
                kind: PromiseKind::PlayingTime,
                expected_minimum: score(650),
                observed: score(700),
                minimum_sample: 5,
                current_sample: 12,
                importance: score(500),
                status: PromiseStatus::PendingSample,
            }]
        } else {
            vec![RolePromise {
                promise_id: format!("endangeredpromise{index:06}"),
                kind: PromiseKind::StartingRole,
                expected_minimum: score(850),
                observed: score(100),
                minimum_sample: 5,
                current_sample: 12,
                importance: score(1_000),
                status: PromiseStatus::OnTrack,
            }]
        },
        team_success: score(if stable { 750 } else { 150 }),
        individual_performance: score(if stable { 700 } else { 200 }),
        recent_role: score(if stable { 800 } else { 50 }),
        relationship_events: Vec::new(),
        leadership_tension: score(100),
        academics: academics(850, 100),
        discipline: discipline(100),
        availability: availability(None),
    })
}

fn recovery_input(
    index: usize,
    standing: u16,
    support: u16,
    injury: Option<InjuryState>,
) -> Result<RecoveryCheckpointInput, AnyError> {
    let mut available = availability(injury);
    available.available = available.injury.is_none();
    Ok(RecoveryCheckpointInput {
        schema_version: DEVELOPMENT_SCHEMA_VERSION,
        save_seed: (SEED_START + index as u64).to_string(),
        player_id: stable_player_id(4_000_000 + index),
        checkpoint_id: format!("recovery{index:06}"),
        days: 7,
        minutes_load: score(650),
        travel_load: score(500),
        recovery_emphasis: score(700),
        sports_medicine: score(800),
        academic_load: score(650),
        academic_support: score(support),
        team_culture: score(800),
        availability: available,
        academics: academics(standing, 250),
        discipline: discipline(300),
    })
}

fn chemistry_context(
    high: bool,
    leadership: &LeadershipAssessment,
) -> Result<ChemistryContext, AnyError> {
    let players = [
        stable_player_id(100),
        stable_player_id(101),
        stable_player_id(102),
        stable_player_id(103),
        stable_player_id(104),
    ];
    let mut pairs = Vec::new();
    for first in 0..players.len() {
        for second in (first + 1)..players.len() {
            let mut pair = PairFamiliarity {
                schema_version: DEVELOPMENT_SCHEMA_VERSION,
                pair: PairKey::new(players[first].clone(), players[second].clone())?,
                shared_possessions: if high { 1_200 } else { 25 },
                shared_practices: if high { 60 } else { 5 },
                shared_seasons: if high { 2 } else { 0 },
                tactical_familiarity: score(if high { 850 } else { 250 }),
                role_compatibility: score(if high { 850 } else { 300 }),
                personal_affinity: score(if high { 750 } else { 350 }),
                communication_trust: score(if high { 850 } else { 300 }),
                familiarity: score(0),
                explanations: Vec::new(),
            };
            pair = recalculate_pair_familiarity(pair)?;
            pairs.push(pair);
        }
    }
    Ok(ChemistryContext {
        players,
        pair_familiarity: pairs,
        system_familiarity: score(if high { 900 } else { 250 }),
        role_clarity: score(if high { 850 } else { 250 }),
        usage_compatibility: score(if high { 800 } else { 250 }),
        defensive_communication: score(if high { 825 } else { 250 }),
        current_morale: score(if high { 750 } else { 300 }),
        coach_trust: score(if high { 800 } else { 300 }),
        leadership: leadership.clone(),
    })
}

fn pair(
    first: usize,
    second: usize,
    shared_possessions: u32,
    shared_practices: u16,
) -> Result<PairFamiliarity, AnyError> {
    Ok(PairFamiliarity {
        schema_version: DEVELOPMENT_SCHEMA_VERSION,
        pair: PairKey::new(stable_player_id(first), stable_player_id(second))?,
        shared_possessions,
        shared_practices,
        shared_seasons: 0,
        tactical_familiarity: score(300),
        role_compatibility: score(500),
        personal_affinity: score(500),
        communication_trust: score(500),
        familiarity: score(0),
        explanations: Vec::new(),
    })
}

fn leader(
    index: usize,
    style: LeadershipStyle,
    influence: u16,
    presence: u8,
    team_orientation: u8,
    role: u16,
    alpha_status: bool,
) -> LeadershipProfile {
    LeadershipProfile {
        player_id: stable_player_id(index),
        style,
        influence: score(influence),
        presence: scale(presence),
        team_orientation: scale(team_orientation),
        role_satisfaction: score(role),
        alpha_status,
    }
}

fn morale_state(player_id: &PlayerId, value: u16) -> MoraleState {
    MoraleState {
        schema_version: DEVELOPMENT_SCHEMA_VERSION,
        player_id: player_id.clone(),
        morale: score(value),
        coach_trust: score(value),
        role_satisfaction: score(value),
        team_outlook: score(value),
        teammate_connection: score(value),
        agreement_satisfaction: score(value),
        draft_outlook: score(value),
        location_fit: score(value),
        portal_risk: score(1_000 - value),
        explanations: vec![ExplanationFactor {
            code: "calibration-fixture".to_owned(),
            impact: 0,
            summary: "Deterministic calibration fixture baseline.".to_owned(),
        }],
    }
}

fn availability(injury: Option<InjuryState>) -> AvailabilityState {
    AvailabilityState {
        short_term_fatigue: score(250),
        long_term_workload: score(300),
        available: injury.is_none(),
        injury,
    }
}

fn academics(standing: u16, risk: u16) -> AcademicState {
    AcademicState {
        standing: score(standing),
        support_level: score(700),
        eligibility_risk: score(risk),
        eligible: risk < 850,
    }
}

fn discipline(risk: u16) -> DisciplineState {
    DisciplineState {
        conduct: score(800),
        incident_risk: score(risk),
        active_suspension_games: 0,
        incident_count: 0,
    }
}

fn attributes(value: u8) -> PlayerAttributes {
    PlayerAttributes {
        finishing: rating(value),
        midrange: rating(value),
        three_point: rating(value),
        free_throw: rating(value),
        ball_handling: rating(value),
        passing: rating(value),
        perimeter_defense: rating(value),
        interior_defense: rating(value),
        offensive_rebounding: rating(value),
        defensive_rebounding: rating(value),
        speed: rating(value),
        strength: rating(value),
        athleticism: rating(value),
        stamina: rating(value),
        basketball_iq: rating(value),
    }
}

fn tendencies(value: u8) -> PlayerTendencies {
    let value = scale(value);
    PlayerTendencies {
        usage: value,
        pass_versus_shoot: value,
        rim_frequency: value,
        midrange_frequency: value,
        three_point_frequency: value,
        catch_and_shoot: value,
        pull_up: value,
        drive_frequency: value,
        post_up_frequency: value,
        pick_and_roll_handler: value,
        pick_and_roll_screener: value,
        isolation_frequency: value,
        off_ball_movement: value,
        transition_aggression: value,
        offensive_rebound_aggression: value,
        on_ball_pressure: value,
        help_aggression: value,
        steal_attempts: value,
        block_attempts: value,
        foul_aggression: value,
        rebounding_commitment: value,
        switching_comfort: value,
    }
}

fn summarize_group(
    observations: &[TrajectoryObservation],
    group: String,
    include: impl Fn(&TrajectoryObservation) -> bool,
) -> GroupSummary {
    let selected = observations
        .iter()
        .filter(|observation| include(observation))
        .collect::<Vec<_>>();
    GroupSummary {
        group,
        sample_size: selected.len(),
        ability_gain: distribution(
            &selected
                .iter()
                .map(|observation| observation.ability_gain)
                .collect::<Vec<_>>(),
        ),
        overall_gain: distribution(
            &selected
                .iter()
                .map(|observation| observation.overall_gain)
                .collect::<Vec<_>>(),
        ),
    }
}

fn report_width(report: &sim_development::DevelopmentScoutingReport) -> f64 {
    report
        .attributes
        .iter()
        .map(|attribute| f64::from(attribute.estimated_range[1] - attribute.estimated_range[0]))
        .sum::<f64>()
        / report.attributes.len() as f64
}

fn report_midpoint_error(report: &sim_development::DevelopmentScoutingReport, truth: &[u8]) -> f64 {
    report
        .attributes
        .iter()
        .zip(truth)
        .map(|(attribute, truth)| {
            let midpoint = (f64::from(attribute.estimated_range[0])
                + f64::from(attribute.estimated_range[1]))
                / 2.0;
            (midpoint - f64::from(*truth)).abs()
        })
        .sum::<f64>()
        / report.attributes.len() as f64
}

fn leadership_snapshot(assessment: &LeadershipAssessment) -> LeadershipSnapshot {
    LeadershipSnapshot {
        organization: assessment.organization.value(),
        emotional_stability: assessment.emotional_stability.value(),
        conflict_recovery: assessment.conflict_recovery.value(),
        late_game_composure: assessment.late_game_composure.value(),
        alpha_tension_risk: assessment.alpha_tension_risk.value(),
    }
}

fn chemistry_snapshot(chemistry: &sim_development::LineupChemistry) -> ChemistrySnapshot {
    let mut effects = BTreeMap::new();
    effects.insert(
        "turnoverRisk".to_owned(),
        chemistry.effects.turnover_risk_basis_points,
    );
    effects.insert(
        "offBallTiming".to_owned(),
        chemistry.effects.off_ball_timing_basis_points,
    );
    effects.insert(
        "helpRotation".to_owned(),
        chemistry.effects.help_rotation_basis_points,
    );
    effects.insert(
        "switching".to_owned(),
        chemistry.effects.switching_basis_points,
    );
    effects.insert(
        "transitionOrganization".to_owned(),
        chemistry.effects.transition_organization_basis_points,
    );
    effects.insert(
        "lateGameComposure".to_owned(),
        chemistry.effects.late_game_composure_basis_points,
    );
    ChemistrySnapshot {
        chemistry: chemistry.chemistry.value(),
        weighted_pair_familiarity: chemistry.weighted_pair_familiarity.value(),
        effects_basis_points: effects,
    }
}

trait ChemistryEffectValues {
    fn values(&self) -> [i16; 6];
}

impl ChemistryEffectValues for sim_development::ChemistryEffects {
    fn values(&self) -> [i16; 6] {
        [
            self.turnover_risk_basis_points,
            self.off_ball_timing_basis_points,
            self.help_rotation_basis_points,
            self.switching_basis_points,
            self.transition_organization_basis_points,
            self.late_game_composure_basis_points,
        ]
    }
}

fn build_findings(measurement: &Measurement) -> Vec<Finding> {
    let mut findings = Vec::new();
    if measurement
        .development
        .visible_overall_increase_trajectories
        * 10
        < measurement.development.trajectories
        && measurement.development.ability_gain_per_trajectory.mean > 0.0
    {
        findings.push(Finding {
            severity: "material-observation".to_owned(),
            id: "visible-overall-does-not-move".to_owned(),
            summary: format!(
                "Production overall floors the sum of 15 attributes divided by 15; only {} of {} four-season trajectories reached a visible increase despite mean focused ability gain of {:.3} points.",
                measurement.development.visible_overall_increase_trajectories,
                measurement.development.trajectories,
                measurement.development.ability_gain_per_trajectory.mean
            ),
            disposition: "Do not tune from one local baseline. Review the progression cadence and overall presentation with product-approved development targets.".to_owned(),
        });
    }
    if measurement
        .development
        .by_archetype
        .windows(2)
        .all(|pair| pair[0].ability_gain == pair[1].ability_gain)
    {
        findings.push(Finding {
            severity: "scope-gap".to_owned(),
            id: "archetype-label-has-no-direct-development-effect".to_owned(),
            summary: "Paired archetype strata were byte-equivalent when personality dimensions and RNG identity were held fixed.".to_owned(),
            disposition: "Keep as an explicit unsupported dynamic until an approved archetype-specific rule is designed; do not add a hidden modifier.".to_owned(),
        });
    }
    findings.push(Finding {
        severity: "measured-baseline".to_owned(),
        id: "environment-causal-response".to_owned(),
        summary: format!(
            "Paired high drive/coaching/facilities conditions added {:.3} more focused ability points per four-season trajectory than low conditions.",
            measurement.development.high_minus_low_mean_ability_gain
        ),
        disposition: "Directional locked behavior passed; the magnitude has no approved numeric band.".to_owned(),
    });
    findings.push(Finding {
        severity: "measured-baseline".to_owned(),
        id: "elite-scarcity".to_owned(),
        summary: format!(
            "{} of {} freshmen ({:.4}%) exceeded 90; {} ({:.4}%) exceeded 95.",
            measurement.generation.elite_above_90,
            measurement.generation.players,
            measurement.generation.elite_rate * 100.0,
            measurement.generation.historic_above_95,
            measurement.generation.historic_rate * 100.0
        ),
        disposition: "The qualitative scarcity requirement passed. Numeric drift bands remain unapproved proposals.".to_owned(),
    });
    findings.push(Finding {
        severity: "scope-gap".to_owned(),
        id: "chemistry-talent-comparison-unavailable".to_owned(),
        summary: measurement
            .leadership_and_chemistry
            .talent_relative_effect_status
            .clone(),
        disposition: "Do not claim the M9 talent-relative gate end to end until sim-core consumes the authoritative chemistry projection.".to_owned(),
    });
    findings
}

fn proposed_bands(measurement: &Measurement) -> Vec<ProposedBand> {
    let development = &measurement.development.ability_gain_per_trajectory;
    let generation = &measurement.generation;
    let recovery = &measurement.recovery;
    vec![
        proposed_band(
            "four-season focused ability-point gain",
            development,
            (development.p10 - 2.0).max(0.0),
            development.p90 + 2.0,
            "sum-of-attribute points per trajectory",
            "No locked numeric progression band exists; padding the observed p10-p90 by two points is a review proposal, not a gate.",
        ),
        ProposedBand {
            metric: "freshmen above 90 overall".to_owned(),
            observed: format!("{:.6}", generation.elite_rate),
            proposed_lower: (generation.elite_rate * 0.70).max(0.0),
            proposed_upper: (generation.elite_rate * 1.30).min(1.0),
            unit: "share of generated freshmen".to_owned(),
            status: "proposed-unapproved".to_owned(),
            source: "local deterministic evidence profile".to_owned(),
            note: "The specification requires a small elite group but locks no percentage; this ±30% envelope is only a drift-review proposal.".to_owned(),
        },
        ProposedBand {
            metric: "freshmen above 95 overall".to_owned(),
            observed: format!("{:.6}", generation.historic_rate),
            proposed_lower: (generation.historic_rate * 0.50).max(0.0),
            proposed_upper: (generation.historic_rate * 1.50).min(1.0),
            unit: "share of generated freshmen".to_owned(),
            status: "proposed-unapproved".to_owned(),
            source: "local deterministic evidence profile".to_owned(),
            note: "The specification says historic prospects are rare but provides no numeric frequency; this wider envelope is only a review proposal.".to_owned(),
        },
        ProposedBand {
            metric: "discipline incident frequency".to_owned(),
            observed: format!("{:.6}", recovery.discipline_incident_rate),
            proposed_lower: (recovery.discipline_incident_rate * 0.50).max(0.0),
            proposed_upper: (recovery.discipline_incident_rate * 1.50).min(1.0),
            unit: "incidents per recovery checkpoint".to_owned(),
            status: "proposed-unapproved".to_owned(),
            source: "local deterministic evidence profile".to_owned(),
            note: "The domain describes incidents as uncommon but no approved frequency exists.".to_owned(),
        },
    ]
}

fn proposed_band(
    metric: &str,
    observed: &Distribution,
    lower: f64,
    upper: f64,
    unit: &str,
    note: &str,
) -> ProposedBand {
    ProposedBand {
        metric: metric.to_owned(),
        observed: format!(
            "p10={:.3}, p50={:.3}, p90={:.3}",
            observed.p10, observed.p50, observed.p90
        ),
        proposed_lower: round6(lower),
        proposed_upper: round6(upper),
        unit: unit.to_owned(),
        status: "proposed-unapproved".to_owned(),
        source: "local deterministic evidence profile".to_owned(),
        note: note.to_owned(),
    }
}

fn distribution(values: &[f64]) -> Distribution {
    if values.is_empty() {
        return Distribution {
            count: 0,
            min: 0.0,
            p10: 0.0,
            p25: 0.0,
            p50: 0.0,
            p75: 0.0,
            p90: 0.0,
            max: 0.0,
            mean: 0.0,
        };
    }
    let mut sorted = values.to_vec();
    sorted.sort_by(f64::total_cmp);
    Distribution {
        count: sorted.len(),
        min: round6(sorted[0]),
        p10: round6(nearest_rank(&sorted, 10)),
        p25: round6(nearest_rank(&sorted, 25)),
        p50: round6(nearest_rank(&sorted, 50)),
        p75: round6(nearest_rank(&sorted, 75)),
        p90: round6(nearest_rank(&sorted, 90)),
        max: round6(*sorted.last().expect("nonempty distribution")),
        mean: round6(mean(&sorted)),
    }
}

fn nearest_rank(values: &[f64], percentile: usize) -> f64 {
    let rank = (percentile * values.len()).div_ceil(100).max(1);
    values[rank.saturating_sub(1).min(values.len() - 1)]
}

fn mean(values: &[f64]) -> f64 {
    if values.is_empty() {
        0.0
    } else {
        values.iter().sum::<f64>() / values.len() as f64
    }
}

fn round6(value: f64) -> f64 {
    (value * 1_000_000.0).round() / 1_000_000.0
}

fn stable_player_id(index: usize) -> PlayerId {
    PlayerId::new(format!("ply_{index:032}")).expect("32-digit calibration player ID")
}

fn attribute_sum(attributes: &PlayerAttributes) -> u16 {
    attributes
        .values()
        .iter()
        .map(|rating| u16::from(rating.value()))
        .sum()
}

fn score(value: u16) -> Score {
    Score::new(value).expect("bounded calibration score")
}

fn rating(value: u8) -> Rating {
    Rating::new(value).expect("bounded calibration rating")
}

fn scale(value: u8) -> Scale100 {
    Scale100::new(value).expect("bounded calibration scale")
}

fn enum_name(value: impl Serialize) -> String {
    serde_json::to_string(&value)
        .expect("serializable enum")
        .trim_matches('"')
        .to_owned()
}

fn command_version(command: &str, arguments: &[&str]) -> String {
    Command::new(command)
        .args(arguments)
        .output()
        .ok()
        .filter(|output| output.status.success())
        .map(|output| String::from_utf8_lossy(&output.stdout).trim().to_owned())
        .unwrap_or_else(|| format!("{command} version unavailable"))
}

fn write_evidence(path: &Path, evidence: &Evidence) -> Result<(), AnyError> {
    validate_evidence(evidence)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let mut bytes = serde_json::to_vec_pretty(evidence)?;
    bytes.push(b'\n');
    fs::write(path, bytes)?;
    Ok(())
}

fn evidence_digest(evidence: &Evidence) -> Result<String, AnyError> {
    let mut copy = evidence.clone();
    copy.integrity_digest.clear();
    Ok(blake3::hash(&serde_json::to_vec(&copy)?)
        .to_hex()
        .to_string())
}

fn validate_evidence(evidence: &Evidence) -> Result<(), AnyError> {
    if evidence.schema_version != EVIDENCE_SCHEMA_VERSION
        || evidence.scope.release_gate_eligible
        || evidence.scope.milestone_verified
        || !evidence.exact_replay
        || evidence.result_digest != evidence.replay_digest
        || evidence.invariants.checks != evidence.invariants.passes
        || evidence.invariants.locked_requirement_checks
            != evidence.invariants.locked_requirement_passes
        || !evidence.invariants.failures.is_empty()
        || evidence.integrity_digest != evidence_digest(evidence)?
    {
        return Err("development balance evidence failed integrity validation".into());
    }
    if evidence.development.trajectories != evidence.protocol.career_trajectories
        || evidence.development.checkpoints != evidence.protocol.development_checkpoints
        || evidence.generation.players != evidence.protocol.generated_freshmen
        || evidence.scouting.paired_players != evidence.protocol.scouting_pairs
        || evidence.people.checkpoints != evidence.protocol.people_checkpoints
        || evidence.recovery.checkpoints != evidence.protocol.recovery_checkpoints
        || evidence.development.ceiling_violations != 0
        || evidence.development.rating_bound_violations != 0
        || evidence.development.tendency_ability_independence_checks
            != evidence.development.tendency_ability_independence_passes
    {
        return Err("development balance sample or domain invariants are inconsistent".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{Profile, run_evidence, validate_evidence};

    #[test]
    fn smoke_profile_replays_and_validates() {
        let evidence = run_evidence(Profile::Smoke).expect("valid smoke evidence");
        validate_evidence(&evidence).expect("self-validating evidence");
        assert!(evidence.invariants.failures.is_empty());
        assert_eq!(evidence.result_digest, evidence.replay_digest);
    }

    #[test]
    #[ignore = "extended profile is an opt-in calibration investigation"]
    fn extended_profile_replays_and_validates() {
        let evidence = run_evidence(Profile::Extended).expect("valid extended evidence");
        validate_evidence(&evidence).expect("self-validating evidence");
    }
}
