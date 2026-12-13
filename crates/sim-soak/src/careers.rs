use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Instant;

use serde::{Deserialize, Serialize};
use sim_careers::{
    CAREERS_SCHEMA_VERSION, CareersAction, CareersActionResult, CareersAuthorityMode, CareersError,
    CareersPlan, CareersState, DraftState, FinancialTermsQuote, PortalChoiceOutcome, PortalContact,
    PortalIntent, PortalOffer, PortalState, RetentionActionKind, RetentionProposal,
    ReturnClearanceQuote, initialize_production_careers, production_draft_inputs,
};
use sim_models::{BasketballSnapshot, CalendarState, ProgramId, WorldSnapshot};
use sim_world::{
    BasketballGenerationError, WorldStateError, create_generated_world,
    generate_basketball_snapshot,
};
use thiserror::Error;

pub const CAREERS_SOAK_FORMAT_VERSION: u16 = 2;
const EXPECTED_PROGRAMS: usize = 364;
const EXPECTED_PLAYERS: usize = 4_732;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CareersSoakConfig {
    pub seed: u64,
    pub start_season: u16,
    pub seasons: u16,
    pub programs: usize,
    pub players_per_run: usize,
    pub authority_modes: Vec<String>,
}

impl Default for CareersSoakConfig {
    fn default() -> Self {
        Self {
            seed: 8_675_309,
            start_season: 2026,
            seasons: 3,
            programs: EXPECTED_PROGRAMS,
            players_per_run: EXPECTED_PLAYERS,
            authority_modes: vec!["program".to_owned(), "coach-career".to_owned()],
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CareersMeasurements {
    pub authority_runs: u64,
    pub player_states_initialized: u64,
    pub risk_evaluations: u64,
    pub retention_actions: u64,
    pub portal_stays: u64,
    pub portal_explores: u64,
    pub portal_entries: u64,
    pub portal_contacts: u64,
    pub portal_offers: u64,
    pub portal_commitments: u64,
    pub portal_returns: u64,
    pub transfer_enrollments: u64,
    pub mock_draft_evaluations: u64,
    pub draft_test_declarations: u64,
    pub final_draft_declarations: u64,
    pub draft_withdrawals: u64,
    pub draft_test_finalizations: u64,
    pub drafted_players: u64,
    pub undrafted_players: u64,
    pub player_history_records: u64,
    pub program_history_records: u64,
}

impl CareersMeasurements {
    fn checked_add_assign(&mut self, other: &Self) -> Result<(), CareersSoakError> {
        macro_rules! checked_add {
            ($field:ident) => {
                self.$field = self.$field.checked_add(other.$field).ok_or_else(|| {
                    CareersSoakError::Invariant(format!(
                        "careers measurement {} overflowed",
                        stringify!($field)
                    ))
                })?;
            };
        }
        checked_add!(authority_runs);
        checked_add!(player_states_initialized);
        checked_add!(risk_evaluations);
        checked_add!(retention_actions);
        checked_add!(portal_stays);
        checked_add!(portal_explores);
        checked_add!(portal_entries);
        checked_add!(portal_contacts);
        checked_add!(portal_offers);
        checked_add!(portal_commitments);
        checked_add!(portal_returns);
        checked_add!(transfer_enrollments);
        checked_add!(mock_draft_evaluations);
        checked_add!(draft_test_declarations);
        checked_add!(final_draft_declarations);
        checked_add!(draft_withdrawals);
        checked_add!(draft_test_finalizations);
        checked_add!(drafted_players);
        checked_add!(undrafted_players);
        checked_add!(player_history_records);
        checked_add!(program_history_records);
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CareersRunSummary {
    pub season: u16,
    pub season_id: String,
    pub authority_mode: String,
    pub source_save_id: String,
    pub source_world_revision: u64,
    pub source_basketball_revision: u64,
    pub controlled_program_id: String,
    pub controlled_coach_id: String,
    pub final_state_digest: String,
    pub normalized_state_digest: String,
    pub player_history_digest: String,
    pub program_history_digest: String,
    pub action_receipt_count: u64,
    pub measurements: CareersMeasurements,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CareersExecutionMeasurement {
    pub runtime_milliseconds: u128,
    pub primary_runtime_milliseconds: u128,
    pub replay_runtime_milliseconds: u128,
    pub peak_rss_kib: Option<u64>,
    pub profile: String,
    pub platform: String,
    pub release_target: bool,
    pub note: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CareersSoakReport {
    pub format_version: u16,
    pub status: String,
    pub config: CareersSoakConfig,
    pub primary_digest: String,
    pub replay_digest: String,
    pub exact_replay: bool,
    pub integrity_digest: String,
    pub as10_witness_digest: String,
    pub execution: CareersExecutionMeasurement,
    pub measurements: CareersMeasurements,
    pub runs: Vec<CareersRunSummary>,
    pub reason_factor_counts: BTreeMap<String, u64>,
    pub invariants: BTreeMap<String, bool>,
    pub unapproved_observations: Vec<String>,
    pub explicit_gaps: Vec<String>,
}

impl CareersSoakReport {
    #[must_use]
    pub fn passed(&self) -> bool {
        self.exact_replay && self.invariants.values().all(|passed| *passed)
    }

    pub fn write_to(&self, output: &Path) -> Result<PathBuf, CareersSoakError> {
        self.validate_artifact()?;
        let parent = output.parent().unwrap_or_else(|| Path::new("."));
        fs::create_dir_all(parent)?;
        let pending = output.with_extension("json.pending");
        fs::write(&pending, self.to_json()?)?;
        fs::rename(&pending, output)?;
        Ok(output.to_path_buf())
    }

    pub fn to_json(&self) -> Result<Vec<u8>, CareersSoakError> {
        self.validate_artifact()?;
        Ok(serde_json::to_vec_pretty(self)?)
    }

    pub fn from_json(bytes: &[u8]) -> Result<Self, CareersSoakError> {
        let report = serde_json::from_slice::<Self>(bytes)?;
        report.validate_artifact()?;
        Ok(report)
    }

    pub fn validate_artifact(&self) -> Result<(), CareersSoakError> {
        let required_invariants = required_artifact_invariants();
        if self.format_version != CAREERS_SOAK_FORMAT_VERSION
            || self.status != "measured-baseline"
            || self.config.seasons < 2
            || self
                .config
                .start_season
                .checked_add(self.config.seasons.saturating_sub(1))
                .is_none()
            || self.config.programs != EXPECTED_PROGRAMS
            || self.config.players_per_run != EXPECTED_PLAYERS
            || self.config.authority_modes != ["program", "coach-career"]
            || self.runs.len() != usize::from(self.config.seasons) * 2
            || !self.passed()
            || self.invariants != required_invariants
            || self.primary_digest != self.replay_digest
            || !valid_digest(&self.primary_digest)
            || !valid_digest(&self.as10_witness_digest)
            || !valid_digest(&self.integrity_digest)
            || self.execution.runtime_milliseconds == 0
            || self.execution.primary_runtime_milliseconds == 0
            || self.execution.replay_runtime_milliseconds == 0
            || self.execution.runtime_milliseconds
                < self
                    .execution
                    .primary_runtime_milliseconds
                    .saturating_add(self.execution.replay_runtime_milliseconds)
            || !matches!(self.execution.profile.as_str(), "debug" | "release")
            || self.execution.platform.trim().is_empty()
            || self.execution.note.trim().is_empty()
            || self.execution.peak_rss_kib == Some(0)
            || self.execution.release_target
            || self.unapproved_observations.is_empty()
            || self.explicit_gaps.is_empty()
        {
            return Err(CareersSoakError::Invariant(
                "careers evidence metadata or declared result is inconsistent".to_owned(),
            ));
        }
        validate_run_summaries(&self.config, &self.runs)?;
        let mut aggregate = CareersMeasurements::default();
        for run in &self.runs {
            aggregate.checked_add_assign(&run.measurements)?;
        }
        if aggregate != self.measurements {
            return Err(CareersSoakError::Invariant(
                "aggregate Careers measurements do not equal the authoritative run summaries"
                    .to_owned(),
            ));
        }
        validate_measurements(&self.measurements, u64::from(self.config.seasons) * 2)?;
        validate_reason_factor_counts(&self.measurements, &self.reason_factor_counts)?;
        let mut authoritative_invariants = self.invariants.clone();
        authoritative_invariants.remove("exact-byte-replay");
        let evidence = EvidenceRun {
            measurements: self.measurements.clone(),
            runs: self.runs.clone(),
            reason_factor_counts: self.reason_factor_counts.clone(),
            invariants: authoritative_invariants,
            as10_witness_digest: self.as10_witness_digest.clone(),
        };
        let expected_primary = domain_digest(
            b"cbb-game/careers-soak/v2\0",
            &serde_json::to_vec(&evidence)?,
        );
        if expected_primary != self.primary_digest
            || artifact_integrity_digest(self)? != self.integrity_digest
            || as10_witness()? != self.as10_witness_digest
        {
            return Err(CareersSoakError::Invariant(
                "careers evidence content failed digest validation".to_owned(),
            ));
        }
        Ok(())
    }
}

#[derive(Debug, Error)]
pub enum CareersSoakError {
    #[error("invalid careers soak configuration: {0}")]
    InvalidConfig(String),
    #[error(transparent)]
    World(#[from] WorldStateError),
    #[error(transparent)]
    Basketball(#[from] BasketballGenerationError),
    #[error(transparent)]
    Careers(#[from] CareersError),
    #[error("production careers initialization failed: {0}")]
    Production(String),
    #[error("careers soak invariant failed: {0}")]
    Invariant(String),
    #[error(transparent)]
    Serialization(#[from] serde_json::Error),
    #[error(transparent)]
    Io(#[from] std::io::Error),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct EvidenceRun {
    measurements: CareersMeasurements,
    runs: Vec<CareersRunSummary>,
    reason_factor_counts: BTreeMap<String, u64>,
    invariants: BTreeMap<String, bool>,
    as10_witness_digest: String,
}

fn validate_run_summaries(
    config: &CareersSoakConfig,
    runs: &[CareersRunSummary],
) -> Result<(), CareersSoakError> {
    let mut save_id = None;
    let mut season_ids = BTreeSet::new();
    for (offset, pair) in runs.chunks_exact(2).enumerate() {
        let expected_season = config
            .start_season
            .checked_add(u16::try_from(offset).map_err(|_| {
                CareersSoakError::Invariant("careers run offset overflowed".to_owned())
            })?)
            .ok_or_else(|| {
                CareersSoakError::Invariant("careers run season overflowed".to_owned())
            })?;
        let program = &pair[0];
        let coach = &pair[1];
        for (run, expected_mode) in [(program, "program"), (coach, "coach-career")] {
            if run.season != expected_season
                || run.authority_mode != expected_mode
                || run.source_world_revision != u64::try_from(offset).unwrap_or(u64::MAX)
                || run.source_basketball_revision != run.source_world_revision
                || !valid_boundary_id(&run.season_id)
                || !valid_boundary_id(&run.source_save_id)
                || !valid_boundary_id(&run.controlled_program_id)
                || !valid_boundary_id(&run.controlled_coach_id)
                || !valid_digest(&run.final_state_digest)
                || !valid_digest(&run.normalized_state_digest)
                || !valid_digest(&run.player_history_digest)
                || !valid_digest(&run.program_history_digest)
            {
                return Err(CareersSoakError::Invariant(
                    "Careers run identity, order, source revision, or digest is malformed"
                        .to_owned(),
                ));
            }
            validate_measurements(&run.measurements, 1)?;
            if run.action_receipt_count != expected_action_receipts(&run.measurements)? {
                return Err(CareersSoakError::Invariant(format!(
                    "{} {} action receipts do not reconcile with applied public actions",
                    run.season, run.authority_mode
                )));
            }
            if let Some(expected_save) = save_id {
                if expected_save != run.source_save_id {
                    return Err(CareersSoakError::Invariant(
                        "Careers evidence mixed generated save identities".to_owned(),
                    ));
                }
            } else {
                save_id = Some(run.source_save_id.as_str());
            }
        }
        if program.season_id != coach.season_id
            || program.source_save_id != coach.source_save_id
            || program.controlled_program_id != coach.controlled_program_id
            || program.controlled_coach_id != coach.controlled_coach_id
            || program.measurements != coach.measurements
            || program.normalized_state_digest != coach.normalized_state_digest
            || program.player_history_digest != coach.player_history_digest
            || program.program_history_digest != coach.program_history_digest
            || program.action_receipt_count != coach.action_receipt_count
            || program.final_state_digest == coach.final_state_digest
        {
            return Err(CareersSoakError::Invariant(format!(
                "Program and Coach Career authority diverged for season {expected_season}"
            )));
        }
        if !season_ids.insert(program.season_id.as_str()) {
            return Err(CareersSoakError::Invariant(
                "Careers evidence reused a season identity".to_owned(),
            ));
        }
    }
    Ok(())
}

fn validate_measurements(
    measurements: &CareersMeasurements,
    expected_authority_runs: u64,
) -> Result<(), CareersSoakError> {
    let expected_players = expected_authority_runs
        .checked_mul(u64::try_from(EXPECTED_PLAYERS).unwrap_or(0))
        .ok_or_else(|| CareersSoakError::Invariant("player count overflowed".to_owned()))?;
    let portal_decisions = checked_sum([
        measurements.portal_stays,
        measurements.portal_explores,
        measurements.portal_entries,
    ])?;
    let participants = checked_sum([measurements.portal_explores, measurements.portal_entries])?;
    let portal_terminals = checked_sum([
        measurements.portal_returns,
        measurements.transfer_enrollments,
    ])?;
    let declarations = checked_sum([
        measurements.draft_test_declarations,
        measurements.final_draft_declarations,
    ])?;
    let testing_terminals = checked_sum([
        measurements.draft_withdrawals,
        measurements.draft_test_finalizations,
    ])?;
    let draft_terminals =
        checked_sum([measurements.drafted_players, measurements.undrafted_players])?;
    if measurements.authority_runs != expected_authority_runs
        || measurements.player_states_initialized != expected_players
        || measurements.risk_evaluations != expected_players
        || portal_decisions != expected_players
        || measurements.portal_contacts != participants
        || measurements.portal_offers != participants
        || measurements.portal_commitments != participants
        || portal_terminals != participants
        || !measurements.mock_draft_evaluations.is_multiple_of(2)
        || measurements.mock_draft_evaluations / 2 != declarations
        || testing_terminals != measurements.draft_test_declarations
        || draft_terminals
            != checked_sum([
                measurements.final_draft_declarations,
                measurements.draft_test_finalizations,
            ])?
    {
        return Err(CareersSoakError::Invariant(
            "portal or draft measurements do not reconcile to their state-machine paths".to_owned(),
        ));
    }

    let expected_player_history = checked_sum([
        measurements.retention_actions,
        measurements.player_states_initialized,
        measurements.portal_explores,
        measurements.portal_commitments,
        portal_terminals,
        measurements.mock_draft_evaluations,
        declarations,
        measurements.draft_withdrawals,
        draft_terminals,
    ])?;
    let expected_program_history = checked_sum([
        measurements.retention_actions,
        measurements.player_states_initialized,
        measurements.portal_explores,
        measurements
            .portal_commitments
            .checked_mul(2)
            .ok_or_else(|| {
                CareersSoakError::Invariant("program commitment count overflowed".to_owned())
            })?,
        portal_terminals.checked_mul(2).ok_or_else(|| {
            CareersSoakError::Invariant("program enrollment count overflowed".to_owned())
        })?,
        draft_terminals,
    ])?;
    if measurements.player_history_records != expected_player_history
        || measurements.program_history_records != expected_program_history
    {
        return Err(CareersSoakError::Invariant(
            "reported history counts do not reconcile to authoritative career transitions"
                .to_owned(),
        ));
    }
    Ok(())
}

fn expected_action_receipts(measurements: &CareersMeasurements) -> Result<u64, CareersSoakError> {
    let declarations = checked_sum([
        measurements.draft_test_declarations,
        measurements.final_draft_declarations,
    ])?;
    let draft_terminals =
        checked_sum([measurements.drafted_players, measurements.undrafted_players])?;
    checked_sum([
        measurements
            .authority_runs
            .checked_mul(6)
            .ok_or_else(|| CareersSoakError::Invariant("advance count overflowed".to_owned()))?,
        measurements.retention_actions,
        measurements.player_states_initialized,
        measurements.portal_explores,
        measurements.portal_contacts,
        measurements.portal_contacts,
        measurements.portal_offers,
        measurements.portal_commitments,
        measurements.portal_returns,
        measurements.transfer_enrollments,
        measurements.mock_draft_evaluations,
        declarations,
        measurements.draft_withdrawals,
        measurements.draft_test_finalizations,
        draft_terminals,
    ])
}

fn validate_reason_factor_counts(
    measurements: &CareersMeasurements,
    factors: &BTreeMap<String, u64>,
) -> Result<(), CareersSoakError> {
    let mut expected = BTreeMap::<String, u64>::new();
    for factor in required_risk_factors() {
        expected.insert(factor.to_owned(), measurements.risk_evaluations);
    }
    for factor in [
        "quoted-guarantee",
        "estimated-endorsement",
        "required-buyout",
        "role-fit",
        "system-fit",
        "coach-relationship",
        "location-fit",
        "winning-outlook",
    ] {
        let entry = expected.entry(factor.to_owned()).or_default();
        *entry = entry
            .checked_add(measurements.portal_offers)
            .ok_or_else(|| CareersSoakError::Invariant("factor count overflowed".to_owned()))?;
    }
    if factors != &expected {
        return Err(CareersSoakError::Invariant(
            "reason-factor counts do not reconcile to risk evaluations and stored offers"
                .to_owned(),
        ));
    }
    Ok(())
}

fn checked_sum<const N: usize>(values: [u64; N]) -> Result<u64, CareersSoakError> {
    values.into_iter().try_fold(0_u64, |total, value| {
        total
            .checked_add(value)
            .ok_or_else(|| CareersSoakError::Invariant("Careers count overflowed".to_owned()))
    })
}

fn valid_boundary_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 128
        && value.trim() == value
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b':' | b'.'))
}

pub fn run_careers_soak(config: CareersSoakConfig) -> Result<CareersSoakReport, CareersSoakError> {
    let started = Instant::now();
    if config.seasons < 2
        || config
            .start_season
            .checked_add(config.seasons.saturating_sub(1))
            .is_none()
        || config.programs != EXPECTED_PROGRAMS
        || config.players_per_run != EXPECTED_PLAYERS
        || config.authority_modes != ["program", "coach-career"]
    {
        return Err(CareersSoakError::InvalidConfig(
            "evidence requires a non-overflowing two-or-more-season, 364-program, 4,732-player, Program plus Coach Career profile".to_owned(),
        ));
    }

    let primary_started = Instant::now();
    let primary = run_evidence(&config)?;
    let primary_runtime_milliseconds = primary_started.elapsed().as_millis().max(1);
    let replay_started = Instant::now();
    let replay = run_evidence(&config)?;
    let replay_runtime_milliseconds = replay_started.elapsed().as_millis().max(1);
    let primary_bytes = serde_json::to_vec(&primary)?;
    let replay_bytes = serde_json::to_vec(&replay)?;
    let primary_digest = domain_digest(b"cbb-game/careers-soak/v2\0", &primary_bytes);
    let replay_digest = domain_digest(b"cbb-game/careers-soak/v2\0", &replay_bytes);
    let exact_replay = primary_bytes == replay_bytes && primary_digest == replay_digest;
    let mut invariants = primary.invariants.clone();
    invariants.insert("exact-byte-replay".to_owned(), exact_replay);

    let mut report = CareersSoakReport {
        format_version: CAREERS_SOAK_FORMAT_VERSION,
        status: "measured-baseline".to_owned(),
        config,
        primary_digest,
        replay_digest,
        exact_replay,
        integrity_digest: String::new(),
        as10_witness_digest: primary.as10_witness_digest,
        execution: CareersExecutionMeasurement {
            runtime_milliseconds: started.elapsed().as_millis().max(1),
            primary_runtime_milliseconds,
            replay_runtime_milliseconds,
            peak_rss_kib: linux_peak_rss_kib(),
            profile: if cfg!(debug_assertions) {
                "debug"
            } else {
                "release"
            }
            .to_owned(),
            platform: format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH),
            release_target: false,
            note: "Local uncontrolled development measurement. Total runtime covers the complete primary plus exact replay in one process; primary/replay fields time each authoritative pass. Peak RSS is Linux process VmHWM. None is a reference-machine or release performance target.".to_owned(),
        },
        measurements: primary.measurements,
        runs: primary.runs,
        reason_factor_counts: primary.reason_factor_counts,
        invariants,
        unapproved_observations: vec![
            "Authoritative portal-choice and draft-selection rates are recorded as an initial deterministic baseline; no numeric target, tolerance, or empirical calibration band is approved.".to_owned(),
            "The coverage harness intentionally contacts, offers, and commits every Explore/Enter player, returns half of Explore players, and declares a fixed sampled draft cohort. Those downstream rates are harness policy, not organic AI or player-choice balance.".to_owned(),
            "Production and efficiency inputs for mock drafts are conservative projections because season-stat authority is not yet connected.".to_owned(),
            "The same generated roster is used as a stable cohort in each measured season; this is a domain calibration, not a claim of integrated roster turnover.".to_owned(),
        ],
        explicit_gaps: vec![
            "The next available SQLite current-state/journal schema, migration, backup digest coverage, CAS/idempotent native commands and atomic orchestration are not implemented.".to_owned(),
            "N-API, utility-process, preload, Electron contracts, renderer routes, accessibility and packaged UI evidence are not implemented.".to_owned(),
            "AI roster planning and automated finance authorization are not connected; this runner submits deterministic public actions as a development harness.".to_owned(),
            "Economy remains the sole ledger and buyout authority. Careers stores immutable quote values and source IDs but cannot spend, reserve or settle funds.".to_owned(),
            "Immutable quote IDs are checked for conflicting stored terms inside Careers, but freshness and authenticity are not established until each quote is bound to an exact Economy revision and digest in the atomic persistence transaction.".to_owned(),
            "Program and Coach Career modes share domain outcomes here; caller-specific authorization policies still require orchestration and UI implementation.".to_owned(),
            "Draft declaration/test/withdraw choices are submitted by the harness. Careers does not yet resolve a player decision from professional ambition, compensation, role/development, injury, outlook, trust and retention inputs; professional_ambition is currently only preserved as draft-evaluation input.".to_owned(),
            "Retention attention_cost is validated but not consumed. Attention, credibility, role promises and non-financial opportunity must commit atomically with Careers history at orchestration.".to_owned(),
            "The public Rust result contains exact internal transfer risk for authoritative automation. Renderer contracts must expose only the risk tier, explained estimate/range and confidence unless commissioner/debug policy explicitly authorizes exact probability.".to_owned(),
            "In-state action receipts are intentionally unbounded in this crate-local model; the persistence vertical must move durable idempotency to a validated journal with an explicit retention policy.".to_owned(),
            "Windows and macOS execution evidence is absent; this artifact is a local Rust/Linux measurement.".to_owned(),
        ],
    };
    report.integrity_digest = artifact_integrity_digest(&report)?;
    report.validate_artifact()?;
    Ok(report)
}

fn run_evidence(config: &CareersSoakConfig) -> Result<EvidenceRun, CareersSoakError> {
    let base_world = create_generated_world(config.seed, config.start_season)?;
    let base_basketball =
        generate_basketball_snapshot(&base_world.universe, &base_world.ruleset, config.seed)?;
    if base_world.universe.programs.len() != EXPECTED_PROGRAMS
        || base_basketball.players.len() != EXPECTED_PLAYERS
    {
        return Err(CareersSoakError::Invariant(
            "generated universe does not match the declared full-scale fixture".to_owned(),
        ));
    }

    let mut aggregate = CareersMeasurements::default();
    let mut runs = Vec::new();
    let mut factors = BTreeMap::<String, u64>::new();
    let mut invariants = baseline_invariants();
    let mut parity = BTreeMap::<u16, CareersRunSummary>::new();
    let as10_witness_digest = as10_witness()?;

    for offset in 0..config.seasons {
        let season = config.start_season.saturating_add(offset);
        let (world, basketball) =
            source_for_season(&base_world, &base_basketball, season, u64::from(offset))?;
        let controlled_program =
            &world.universe.programs[usize::from(offset) % world.universe.programs.len()].id;
        for authority_mode in [
            CareersAuthorityMode::Program,
            CareersAuthorityMode::CoachCareer,
        ] {
            let (summary, run_factors) =
                run_authority_cycle(&world, &basketball, controlled_program, authority_mode)?;
            if let Some(expected) = parity.get(&season) {
                invariant(
                    &mut invariants,
                    "program-coach-domain-parity",
                    expected.measurements == summary.measurements
                        && expected.normalized_state_digest == summary.normalized_state_digest
                        && expected.player_history_digest == summary.player_history_digest
                        && expected.program_history_digest == summary.program_history_digest
                        && expected.action_receipt_count == summary.action_receipt_count,
                );
            } else {
                parity.insert(season, summary.clone());
            }
            for (factor, count) in run_factors {
                *factors.entry(factor).or_default() += count;
            }
            aggregate.checked_add_assign(&summary.measurements)?;
            runs.push(summary);
        }
    }

    invariant(
        &mut invariants,
        "full-universe-every-authority-run",
        aggregate.player_states_initialized
            == u64::from(config.seasons) * 2 * u64::try_from(EXPECTED_PLAYERS).unwrap_or(0),
    );
    invariant(
        &mut invariants,
        "all-risk-vectors-explained",
        aggregate.risk_evaluations == aggregate.player_states_initialized
            && required_risk_factors()
                .iter()
                .all(|factor| factors.get(*factor).copied().unwrap_or(0) > 0),
    );
    invariant(
        &mut invariants,
        "portal-state-machine-covered",
        aggregate.portal_stays > 0
            && aggregate.portal_explores > 0
            && aggregate.portal_entries > 0
            && aggregate.portal_returns > 0
            && aggregate.transfer_enrollments > 0,
    );
    invariant(
        &mut invariants,
        "draft-state-machine-covered",
        aggregate.draft_test_declarations > 0
            && aggregate.final_draft_declarations > 0
            && aggregate.draft_withdrawals > 0
            && aggregate.draft_test_finalizations > 0
            && aggregate.drafted_players > 0
            && aggregate.undrafted_players > 0,
    );
    invariant(
        &mut invariants,
        "immutable-finance-quote-as10",
        as10_witness_digest.len() == 64,
    );
    invariant(
        &mut invariants,
        "causal-history-recorded",
        aggregate.player_history_records > 0 && aggregate.program_history_records > 0,
    );

    Ok(EvidenceRun {
        measurements: aggregate,
        runs,
        reason_factor_counts: factors,
        invariants,
        as10_witness_digest,
    })
}

fn run_authority_cycle(
    world: &WorldSnapshot,
    basketball: &BasketballSnapshot,
    controlled_program: &ProgramId,
    authority_mode: CareersAuthorityMode,
) -> Result<(CareersRunSummary, BTreeMap<String, u64>), CareersSoakError> {
    let mut state =
        initialize_production_careers(world, basketball, controlled_program, authority_mode)
            .map_err(|error| CareersSoakError::Production(error.to_string()))?;
    let mut measurements = CareersMeasurements {
        authority_runs: 1,
        player_states_initialized: u64::try_from(state.players.len()).unwrap_or(u64::MAX),
        ..CareersMeasurements::default()
    };
    let mut factors = BTreeMap::<String, u64>::new();
    for player_id in state.players.keys() {
        let evaluation = state.evaluate_transfer_risk(player_id)?;
        measurements.risk_evaluations += 1;
        for contribution in evaluation.contributions {
            *factors.entry(contribution.factor).or_default() += 1;
        }
    }

    apply(
        &mut state,
        vec![CareersAction::AdvanceToDay {
            action_id: action_id(world, "portal-day", "all"),
            day: 10,
        }],
    )?;
    let player_ids = state.players.keys().cloned().collect::<Vec<_>>();
    let retention_actions = player_ids
        .iter()
        .enumerate()
        .filter(|(index, _)| index.is_multiple_of(5))
        .map(|(index, player_id)| CareersAction::ApplyRetention {
            action_id: action_id(world, "retain", player_id),
            player_id: player_id.clone(),
            program_id: state.players[player_id]
                .current_program_id
                .clone()
                .expect("production player is enrolled"),
            proposal: RetentionProposal {
                kind: match index % 4 {
                    0 => RetentionActionKind::DiscussRolePath,
                    1 => RetentionActionKind::ClarifyDevelopmentPlan,
                    2 => RetentionActionKind::PresentDraftFeedback,
                    _ => RetentionActionKind::ResolveConflict,
                },
                quality: 500 + u16::try_from(index % 401).unwrap_or(0),
                attention_cost: 10,
                quoted_terms: None,
                market_reference_guarantee: None,
            },
        })
        .collect::<Vec<_>>();
    measurements.retention_actions = u64::try_from(retention_actions.len()).unwrap_or(u64::MAX);
    apply(&mut state, retention_actions)?;

    let choices = apply(
        &mut state,
        player_ids
            .iter()
            .map(|player_id| CareersAction::ResolvePortalChoice {
                action_id: action_id(world, "portal-choice", player_id),
                player_id: player_id.clone(),
            })
            .collect(),
    )?;
    let mut explores = BTreeSet::new();
    let mut entries = BTreeSet::new();
    for result in choices {
        let CareersActionResult::PortalChoice(decision) = result else {
            return Err(CareersSoakError::Invariant(
                "portal choice returned the wrong public result".to_owned(),
            ));
        };
        match decision.outcome {
            PortalChoiceOutcome::Stay => measurements.portal_stays += 1,
            PortalChoiceOutcome::Explore => {
                measurements.portal_explores += 1;
                explores.insert(decision.player_id);
            }
            PortalChoiceOutcome::Enter => {
                measurements.portal_entries += 1;
                entries.insert(decision.player_id);
            }
        }
    }
    apply(
        &mut state,
        explores
            .iter()
            .map(|player_id| CareersAction::EnterPortal {
                action_id: action_id(world, "explore-enter", player_id),
                player_id: player_id.clone(),
                intent: PortalIntent::ExploreWithReturnPossible,
            })
            .collect(),
    )?;
    let participants = explores.union(&entries).cloned().collect::<BTreeSet<_>>();
    apply(
        &mut state,
        participants
            .iter()
            .map(|player_id| CareersAction::MakeContactable {
                action_id: action_id(world, "contactable", player_id),
                player_id: player_id.clone(),
            })
            .collect(),
    )?;

    let program_ids = world
        .universe
        .programs
        .iter()
        .map(|program| program.id.to_string())
        .collect::<Vec<_>>();
    let program_index = program_ids
        .iter()
        .enumerate()
        .map(|(index, program_id)| (program_id.as_str(), index))
        .collect::<BTreeMap<_, _>>();
    let target_by_player = participants
        .iter()
        .map(|player_id| {
            let original = &state.players[player_id].original_program_id;
            let index = program_index[original.as_str()];
            (
                player_id.clone(),
                program_ids[(index + 1) % program_ids.len()].clone(),
            )
        })
        .collect::<BTreeMap<_, _>>();
    apply(
        &mut state,
        participants
            .iter()
            .map(|player_id| {
                let target = target_by_player[player_id].clone();
                CareersAction::RegisterPortalContact {
                    action_id: action_id(world, "contact", player_id),
                    player_id: player_id.clone(),
                    contact: PortalContact {
                        program_id: target,
                        contacted_day: 10,
                        coach_relationship: 650,
                        role_fit: 780,
                        system_fit: 710,
                        location_fit: 620,
                        winning_outlook: 700,
                    },
                }
            })
            .collect(),
    )?;
    measurements.portal_contacts = u64::try_from(participants.len()).unwrap_or(u64::MAX);
    let offer_actions = participants
        .iter()
        .map(|player_id| {
            let target = target_by_player[player_id].clone();
            CareersAction::SubmitPortalOffer {
                action_id: action_id(world, "offer", player_id),
                player_id: player_id.clone(),
                offer: PortalOffer {
                    schema_version: CAREERS_SCHEMA_VERSION,
                    id: offer_id(world, player_id),
                    program_id: target,
                    player_id: player_id.clone(),
                    quoted_terms: as10_quote(world, player_id),
                    expected_role: "featured-rotation".to_owned(),
                    role_fit: 800,
                    system_fit: 740,
                    relationship_fit: 700,
                    explanation: Vec::new(),
                },
            }
        })
        .collect::<Vec<_>>();
    let offer_results = apply(&mut state, offer_actions)?;
    for result in offer_results {
        let CareersActionResult::PortalOffer(offer) = result else {
            return Err(CareersSoakError::Invariant(
                "portal offer returned the wrong public result".to_owned(),
            ));
        };
        for contribution in offer.explanation {
            *factors.entry(contribution.factor).or_default() += 1;
        }
    }
    measurements.portal_offers = u64::try_from(participants.len()).unwrap_or(u64::MAX);
    apply(
        &mut state,
        participants
            .iter()
            .map(|player_id| CareersAction::CommitToPortalOffer {
                action_id: action_id(world, "commit", player_id),
                player_id: player_id.clone(),
                offer_id: offer_id(world, player_id),
            })
            .collect(),
    )?;
    measurements.portal_commitments = u64::try_from(participants.len()).unwrap_or(u64::MAX);

    let returns = explores
        .iter()
        .enumerate()
        .filter(|(index, _)| index.is_multiple_of(2))
        .map(|(_, player_id)| player_id.clone())
        .collect::<BTreeSet<_>>();
    let original_by_return = returns
        .iter()
        .map(|player_id| {
            (
                player_id.clone(),
                state.players[player_id].original_program_id.clone(),
            )
        })
        .collect::<BTreeMap<_, _>>();
    apply(
        &mut state,
        returns
            .iter()
            .map(|player_id| CareersAction::ReturnToOriginalProgram {
                action_id: action_id(world, "return", player_id),
                player_id: player_id.clone(),
                clearance: ReturnClearanceQuote {
                    schema_version: CAREERS_SCHEMA_VERSION,
                    source_quote_id: clearance_id(world, player_id),
                    original_program_id: original_by_return[player_id].clone(),
                    roster_place_available: true,
                    agreement_status_resolved: true,
                    relationship_viability: 700,
                    valid_through_day: 30,
                },
            })
            .collect(),
    )?;
    measurements.portal_returns = u64::try_from(returns.len()).unwrap_or(u64::MAX);
    let enrollments = participants
        .difference(&returns)
        .cloned()
        .collect::<BTreeSet<_>>();
    apply(
        &mut state,
        enrollments
            .iter()
            .map(|player_id| CareersAction::EnrollAtNewProgram {
                action_id: action_id(world, "enroll", player_id),
                player_id: player_id.clone(),
            })
            .collect(),
    )?;
    measurements.transfer_enrollments = u64::try_from(enrollments.len()).unwrap_or(u64::MAX);

    apply(
        &mut state,
        vec![CareersAction::AdvanceToDay {
            action_id: action_id(world, "mock-day-one", "all"),
            day: 80,
        }],
    )?;
    let players_by_id = basketball
        .players
        .iter()
        .map(|player| (player.id.as_str(), player))
        .collect::<BTreeMap<_, _>>();
    let draft_candidates = player_ids
        .iter()
        .enumerate()
        .filter(|(index, _)| index.is_multiple_of(7))
        .map(|(_, player_id)| player_id.clone())
        .collect::<Vec<_>>();
    apply(
        &mut state,
        draft_candidates
            .iter()
            .map(|player_id| CareersAction::UpdateMockDraft {
                action_id: action_id(world, "mock-one", player_id),
                player_id: player_id.clone(),
                evaluation_id: evaluation_id(world, player_id, 1),
                inputs: production_draft_inputs(players_by_id[player_id.as_str()], 560),
            })
            .collect(),
    )?;
    apply(
        &mut state,
        vec![CareersAction::AdvanceToDay {
            action_id: action_id(world, "mock-day-two", "all"),
            day: 90,
        }],
    )?;
    apply(
        &mut state,
        draft_candidates
            .iter()
            .map(|player_id| CareersAction::UpdateMockDraft {
                action_id: action_id(world, "mock-two", player_id),
                player_id: player_id.clone(),
                evaluation_id: evaluation_id(world, player_id, 2),
                inputs: production_draft_inputs(players_by_id[player_id.as_str()], 610),
            })
            .collect(),
    )?;
    measurements.mock_draft_evaluations =
        u64::try_from(draft_candidates.len() * 2).unwrap_or(u64::MAX);
    let testing = draft_candidates
        .iter()
        .enumerate()
        .filter(|(index, _)| !index.is_multiple_of(3))
        .map(|(_, player_id)| player_id.clone())
        .collect::<BTreeSet<_>>();
    let final_direct = draft_candidates
        .iter()
        .filter(|player_id| !testing.contains(*player_id))
        .cloned()
        .collect::<BTreeSet<_>>();
    apply(
        &mut state,
        draft_candidates
            .iter()
            .map(|player_id| CareersAction::DeclareForDraft {
                action_id: action_id(world, "declare", player_id),
                player_id: player_id.clone(),
                preserve_eligibility: testing.contains(player_id),
            })
            .collect(),
    )?;
    measurements.draft_test_declarations = u64::try_from(testing.len()).unwrap_or(u64::MAX);
    measurements.final_draft_declarations = u64::try_from(final_direct.len()).unwrap_or(u64::MAX);

    apply(
        &mut state,
        vec![CareersAction::AdvanceToDay {
            action_id: action_id(world, "withdraw-day", "all"),
            day: 105,
        }],
    )?;
    let withdrawals = testing
        .iter()
        .enumerate()
        .filter(|(index, _)| index.is_multiple_of(2))
        .map(|(_, player_id)| player_id.clone())
        .collect::<BTreeSet<_>>();
    apply(
        &mut state,
        withdrawals
            .iter()
            .map(|player_id| CareersAction::WithdrawFromDraft {
                action_id: action_id(world, "withdraw", player_id),
                player_id: player_id.clone(),
            })
            .collect(),
    )?;
    measurements.draft_withdrawals = u64::try_from(withdrawals.len()).unwrap_or(u64::MAX);
    let finalizations = testing
        .difference(&withdrawals)
        .cloned()
        .collect::<BTreeSet<_>>();
    apply(
        &mut state,
        vec![CareersAction::AdvanceToDay {
            action_id: action_id(world, "finalize-day", "all"),
            day: 111,
        }],
    )?;
    apply(
        &mut state,
        finalizations
            .iter()
            .map(|player_id| CareersAction::FinalizeDraftDeclaration {
                action_id: action_id(world, "finalize", player_id),
                player_id: player_id.clone(),
            })
            .collect(),
    )?;
    measurements.draft_test_finalizations = u64::try_from(finalizations.len()).unwrap_or(u64::MAX);
    let terminal_candidates = final_direct
        .union(&finalizations)
        .cloned()
        .collect::<BTreeSet<_>>();
    apply(
        &mut state,
        vec![CareersAction::AdvanceToDay {
            action_id: action_id(world, "draft-day", "all"),
            day: 120,
        }],
    )?;
    let outcomes = apply(
        &mut state,
        terminal_candidates
            .iter()
            .map(|player_id| CareersAction::ResolveDraftOutcome {
                action_id: action_id(world, "draft-outcome", player_id),
                player_id: player_id.clone(),
            })
            .collect(),
    )?;
    for result in outcomes {
        let CareersActionResult::Draft(outcome) = result else {
            return Err(CareersSoakError::Invariant(
                "draft resolution returned the wrong public result".to_owned(),
            ));
        };
        if outcome.selected {
            measurements.drafted_players += 1;
        } else {
            measurements.undrafted_players += 1;
        }
    }

    state.validate()?;
    validate_terminal_invariants(&state, &terminal_candidates, &withdrawals)?;
    measurements.player_history_records = state
        .players
        .values()
        .map(|player| u64::try_from(player.history.len()).unwrap_or(u64::MAX))
        .sum();
    measurements.program_history_records = state
        .program_history
        .values()
        .map(|history| u64::try_from(history.len()).unwrap_or(u64::MAX))
        .sum();
    let final_state_digest = state.authoritative_digest()?;
    let production_context = state
        .production_context
        .as_ref()
        .ok_or_else(|| CareersSoakError::Invariant("missing production context".to_owned()))?
        .clone();
    let mut normalized_state = state.clone();
    normalized_state
        .production_context
        .as_mut()
        .expect("production context checked")
        .authority_mode = CareersAuthorityMode::Program;
    let normalized_state_digest = normalized_state.authoritative_digest()?;
    let player_history_digest = domain_digest(
        b"cbb-game/careers-player-history/v1\0",
        &serde_json::to_vec(
            &state
                .players
                .iter()
                .map(|(player_id, player)| (player_id, &player.history))
                .collect::<Vec<_>>(),
        )?,
    );
    let program_history_digest = domain_digest(
        b"cbb-game/careers-program-history/v1\0",
        &serde_json::to_vec(&state.program_history)?,
    );
    Ok((
        CareersRunSummary {
            season: world.calendar.season_year,
            season_id: production_context.season_id,
            authority_mode: match authority_mode {
                CareersAuthorityMode::Program => "program",
                CareersAuthorityMode::CoachCareer => "coach-career",
            }
            .to_owned(),
            source_save_id: production_context.source_save_id,
            source_world_revision: production_context.source_world_revision,
            source_basketball_revision: production_context.source_basketball_revision,
            controlled_program_id: controlled_program.to_string(),
            controlled_coach_id: production_context.controlled_coach_id,
            final_state_digest,
            normalized_state_digest,
            player_history_digest,
            program_history_digest,
            action_receipt_count: u64::try_from(state.action_receipts.len()).map_err(|_| {
                CareersSoakError::Invariant("action receipt count overflowed".to_owned())
            })?,
            measurements,
        },
        factors,
    ))
}

fn source_for_season(
    base_world: &WorldSnapshot,
    base_basketball: &BasketballSnapshot,
    season: u16,
    revision: u64,
) -> Result<(WorldSnapshot, BasketballSnapshot), CareersSoakError> {
    let mut world = base_world.clone();
    world.revision = revision;
    world.calendar = CalendarState::new(season, &world.ruleset)
        .map_err(|error| CareersSoakError::Invariant(error.to_string()))?;
    world
        .validate()
        .map_err(|error| CareersSoakError::Invariant(error.to_string()))?;
    let mut basketball = base_basketball.clone();
    basketball.revision = revision;
    basketball
        .validate(&world.universe, &world.ruleset)
        .map_err(|error| CareersSoakError::Invariant(error.to_string()))?;
    Ok((world, basketball))
}

fn apply(
    state: &mut CareersState,
    actions: Vec<CareersAction>,
) -> Result<Vec<CareersActionResult>, CareersSoakError> {
    if actions.is_empty() {
        return Ok(Vec::new());
    }
    Ok(state.apply_plan(&CareersPlan {
        schema_version: CAREERS_SCHEMA_VERSION,
        actions,
    })?)
}

fn validate_terminal_invariants(
    state: &CareersState,
    terminal_candidates: &BTreeSet<String>,
    withdrawals: &BTreeSet<String>,
) -> Result<(), CareersSoakError> {
    for player_id in terminal_candidates {
        let player = &state.players[player_id];
        if player.current_program_id.is_some()
            || !matches!(player.portal_state, PortalState::DepartedForDraft { .. })
            || !matches!(
                player.draft_state,
                DraftState::Selected { .. } | DraftState::Undrafted { .. }
            )
        {
            return Err(CareersSoakError::Invariant(format!(
                "terminal draft player {player_id} retained inconsistent college state"
            )));
        }
    }
    for player_id in withdrawals {
        let player = &state.players[player_id];
        if player.current_program_id.is_none()
            || !matches!(player.draft_state, DraftState::WithdrawnToCollege { .. })
            || !player.eligibility.college_eligible
        {
            return Err(CareersSoakError::Invariant(format!(
                "draft withdrawal {player_id} did not retain college eligibility"
            )));
        }
    }
    if state.players.len() != EXPECTED_PLAYERS {
        return Err(CareersSoakError::Invariant(
            "career entity count drifted during the state machines".to_owned(),
        ));
    }
    Ok(())
}

fn as10_quote(world: &WorldSnapshot, player_id: &str) -> FinancialTermsQuote {
    FinancialTermsQuote {
        schema_version: CAREERS_SCHEMA_VERSION,
        source_quote_id: quote_id(world, player_id),
        institutional_guarantee: 80_000_000,
        collective_guarantee: 60_000_000,
        estimated_endorsement_opportunity: 20_000_000,
        required_old_program_buyout: 75_000_000,
        term_years: 2,
        valid_through_day: 30,
    }
}

fn as10_witness() -> Result<String, CareersSoakError> {
    let quote = FinancialTermsQuote {
        schema_version: CAREERS_SCHEMA_VERSION,
        source_quote_id: "as10:immutable-economy-quote".to_owned(),
        institutional_guarantee: 80_000_000,
        collective_guarantee: 60_000_000,
        estimated_endorsement_opportunity: 20_000_000,
        required_old_program_buyout: 75_000_000,
        term_years: 2,
        valid_through_day: 30,
    };
    if quote.guaranteed_package() != 140_000_000
        || quote.guaranteed_acquisition_commitment() != 215_000_000
        || quote.expected_presentation_value() != 235_000_000
    {
        return Err(CareersSoakError::Invariant(
            "AS10 acquisition presentation values drifted".to_owned(),
        ));
    }
    Ok(domain_digest(
        b"cbb-game/careers-as10-witness/v1\0",
        &serde_json::to_vec(&quote)?,
    ))
}

fn action_id(world: &WorldSnapshot, domain: &str, entity: &str) -> String {
    compact_id("act", world, domain, entity)
}

fn offer_id(world: &WorldSnapshot, player_id: &str) -> String {
    compact_id("off", world, "portal", player_id)
}

fn quote_id(world: &WorldSnapshot, player_id: &str) -> String {
    compact_id("eco", world, "quote", player_id)
}

fn clearance_id(world: &WorldSnapshot, player_id: &str) -> String {
    compact_id("eco", world, "clear", player_id)
}

fn evaluation_id(world: &WorldSnapshot, player_id: &str, sequence: u8) -> String {
    compact_id("eval", world, &format!("mock{sequence}"), player_id)
}

fn compact_id(prefix: &str, world: &WorldSnapshot, domain: &str, entity: &str) -> String {
    let digest = blake3::hash(
        format!(
            "cbb-game/careers-soak-id/v1|{}|{}|{domain}|{entity}",
            world.calendar.season_id, world.revision
        )
        .as_bytes(),
    );
    format!("{prefix}:{}", &digest.to_hex().as_str()[..24])
}

fn required_risk_factors() -> [&'static str; 13] {
    [
        "role-satisfaction",
        "coach-trust",
        "team-outlook",
        "compensation-market-gap",
        "development-confidence",
        "teammate-relationships",
        "system-fit",
        "location",
        "discipline-academics",
        "outside-interest",
        "stability",
        "buyout-friction",
        "retention-credit",
    ]
}

fn baseline_invariants() -> BTreeMap<String, bool> {
    [
        ("full-universe-every-authority-run", true),
        ("all-risk-vectors-explained", true),
        ("portal-state-machine-covered", true),
        ("draft-state-machine-covered", true),
        ("immutable-finance-quote-as10", true),
        ("causal-history-recorded", true),
        ("program-coach-domain-parity", true),
    ]
    .into_iter()
    .map(|(name, value)| (name.to_owned(), value))
    .collect()
}

fn required_artifact_invariants() -> BTreeMap<String, bool> {
    let mut invariants = baseline_invariants();
    invariants.insert("exact-byte-replay".to_owned(), true);
    invariants
}

fn invariant(invariants: &mut BTreeMap<String, bool>, name: &str, condition: bool) {
    invariants
        .entry(name.to_owned())
        .and_modify(|passed| *passed &= condition)
        .or_insert(condition);
}

fn domain_digest(domain: &[u8], bytes: &[u8]) -> String {
    let mut hasher = blake3::Hasher::new();
    hasher.update(domain);
    hasher.update(bytes);
    hasher.finalize().to_hex().to_string()
}

fn artifact_integrity_digest(report: &CareersSoakReport) -> Result<String, CareersSoakError> {
    let bytes = serde_json::to_vec(&(
        "cbb-game/careers-soak-artifact/v2",
        report.format_version,
        &report.status,
        &report.config,
        &report.primary_digest,
        &report.replay_digest,
        report.exact_replay,
        &report.as10_witness_digest,
        &report.execution,
        &report.measurements,
        &report.runs,
        &report.reason_factor_counts,
        &report.invariants,
        &report.unapproved_observations,
        &report.explicit_gaps,
    ))?;
    Ok(domain_digest(
        b"cbb-game/careers-soak-artifact/v2\0",
        &bytes,
    ))
}

fn valid_digest(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn linux_peak_rss_kib() -> Option<u64> {
    if std::env::consts::OS != "linux" {
        return None;
    }
    let status = fs::read_to_string("/proc/self/status").ok()?;
    status.lines().find_map(|line| {
        let value = line.strip_prefix("VmHWM:")?.trim();
        value
            .strip_suffix("kB")
            .unwrap_or(value)
            .trim()
            .parse()
            .ok()
    })
}
