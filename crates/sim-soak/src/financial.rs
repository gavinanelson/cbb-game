use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Instant;

use serde::{Deserialize, Serialize};
use sim_ai::{AiRecommendedAction, FinanceQuote, StrategicAiPlanner, synthetic_program_snapshot};
use sim_economy::{
    AgreementStatus, AgreementTerms, BudgetPurpose, BuyoutClause, CoachChangeClause,
    DealPortability, ECONOMY_SCHEMA_VERSION, EconomyAction, EconomyActionResult, EconomyError,
    EconomyRules, EconomyState, EndorsementDeal, EndorsementDrivers, Money,
    PlayerCompensationAgreement, PlayerMarketability, ProgramFinance, ResourceSource, SeasonBudget,
    SponsorCategory, TransferRequest, transfer_acquisition_quote,
};
use thiserror::Error;

pub const FINANCIAL_SOAK_FORMAT_VERSION: u16 = 2;
const DEFAULT_PROGRAMS: u16 = 364;
const DEFAULT_SEASONS: u16 = 12;
const CENTS_PER_DOLLAR: Money = 100;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FinancialSoakConfig {
    pub seed: u64,
    pub start_season: u16,
    pub seasons: u16,
    pub programs: u16,
}

impl Default for FinancialSoakConfig {
    fn default() -> Self {
        Self {
            seed: 0xA520_3640_0010,
            start_season: 2026,
            seasons: DEFAULT_SEASONS,
            programs: DEFAULT_PROGRAMS,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FinancialToolchain {
    pub rust: String,
    pub target: String,
    pub sim_economy_schema: u16,
    pub sim_soak_version: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FinancialEventCounts {
    pub program_season_checkpoints: u64,
    pub ai_plans_validated: u64,
    pub ai_financial_actions_translated: u64,
    pub ai_financial_actions_rejected: u64,
    pub agreements_signed: u64,
    pub guarantees_paid: u64,
    pub duplicate_payments_rejected: u64,
    pub transfers_completed: u64,
    pub buyouts_paid: u64,
    pub cuts_with_liability_preserved: u64,
    pub coach_departures: u64,
    pub coach_change_signals: u64,
    pub endorsement_market_advances: u64,
    pub endorsement_deals_signed: u64,
    pub endorsement_estimates: u64,
    pub transactional_rejections: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FinancialInvariant {
    pub id: String,
    pub passed: bool,
    pub checks: u64,
    pub detail: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FinancialAnnualCheckpoint {
    pub season: u16,
    pub total_cash_cents: Money,
    pub total_liability_cents: Money,
    pub total_endorsement_potential_cents: Money,
    pub total_unused_endorsement_opportunity_cents: Money,
    pub active_agreements: u64,
    pub released_agreements: u64,
    pub cumulative_buyouts: u64,
    pub digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FinancialTierDistribution {
    pub tier: u8,
    pub programs: u16,
    pub opening_cash_cents: Money,
    pub final_cash_cents: Money,
    pub opening_endorsement_potential_cents: Money,
    pub final_endorsement_potential_cents: Money,
    pub final_liability_cents: Money,
    pub signed_agreements: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FinancialTimings {
    pub primary_simulation_millis: u128,
    pub same_seed_replay_millis: u128,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FinancialScenarioObservations {
    pub as01_gradual_growth_steps: u16,
    pub as02_saturated_market_estimates: u16,
    pub as03_exact_transfers: u16,
    pub as04_exact_liability_preserving_cuts: u16,
    pub as05_exact_no_buyout_coach_transfers: u16,
    pub as10_exact_cost_presentations: u16,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FinancialSoakReport {
    pub format_version: u16,
    pub config: FinancialSoakConfig,
    pub toolchain: FinancialToolchain,
    pub counts: FinancialEventCounts,
    pub invariants: Vec<FinancialInvariant>,
    pub annual_checkpoints: Vec<FinancialAnnualCheckpoint>,
    pub tier_distributions: Vec<FinancialTierDistribution>,
    pub scenario_observations: FinancialScenarioObservations,
    pub scenario_coverage: BTreeMap<String, String>,
    pub unsupported_dynamics: Vec<String>,
    pub program_authority_digests: BTreeMap<String, String>,
    pub primary_digest: String,
    pub same_seed_replay_digest: String,
    pub timings: FinancialTimings,
    pub artifact_digest: String,
}

impl FinancialSoakReport {
    #[must_use]
    pub fn passed(&self) -> bool {
        self.invariants.iter().all(|invariant| invariant.passed)
            && self.primary_digest == self.same_seed_replay_digest
    }

    pub fn to_json(&self) -> Result<Vec<u8>, FinancialSoakError> {
        self.validate_artifact()?;
        let mut bytes = serde_json::to_vec_pretty(self)?;
        bytes.push(b'\n');
        Ok(bytes)
    }

    pub fn from_json(bytes: &[u8]) -> Result<Self, FinancialSoakError> {
        let report: Self = serde_json::from_slice(bytes)?;
        report.validate_artifact()?;
        Ok(report)
    }

    pub fn validate_artifact(&self) -> Result<(), FinancialSoakError> {
        if self.format_version != FINANCIAL_SOAK_FORMAT_VERSION {
            return Err(FinancialSoakError::InvalidArtifact(format!(
                "format version {} is unsupported; expected {FINANCIAL_SOAK_FORMAT_VERSION}",
                self.format_version
            )));
        }
        validate_config(&self.config)?;
        if self.toolchain.sim_economy_schema != ECONOMY_SCHEMA_VERSION
            || self.toolchain.rust.is_empty()
            || self.toolchain.target.is_empty()
            || self.toolchain.sim_soak_version.is_empty()
        {
            return Err(FinancialSoakError::InvalidArtifact(
                "toolchain identity is incomplete or incompatible".to_owned(),
            ));
        }
        if !self.passed() {
            return Err(FinancialSoakError::InvalidArtifact(
                "artifact contains a failed invariant or divergent replay digest".to_owned(),
            ));
        }
        let expected_program_seasons =
            u64::from(self.config.programs) * u64::from(self.config.seasons);
        if self.counts.program_season_checkpoints != expected_program_seasons
            || self.counts.ai_plans_validated != expected_program_seasons
            || self.counts.endorsement_market_advances != expected_program_seasons
            || self.counts.endorsement_estimates != expected_program_seasons
            || self.counts.buyouts_paid > self.counts.transfers_completed
            || self.counts.transactional_rejections < self.counts.duplicate_payments_rejected
        {
            return Err(FinancialSoakError::InvalidArtifact(
                "event counts do not reconcile to the configured program-season run".to_owned(),
            ));
        }
        let expected_invariants = [
            "aggregate-acceptance-scenarios",
            "artifact-counts-reconcile",
            "buyouts-booked-separately",
            "cut-guarantees-survive",
            "distinct-program-authority",
            "endorsement-opportunity-is-not-cash",
            "endorsement-saturation-coherent",
            "financial-tiers-bounded",
            "guarantees-funded-or-crisis",
            "ledgers-and-liabilities-reconcile",
            "no-double-spending",
            "nonnegative-overflow-safe",
            "outcomes-varied-but-bounded",
            "same-seed-deterministic",
        ];
        let invariant_ids = self
            .invariants
            .iter()
            .map(|invariant| invariant.id.as_str())
            .collect::<Vec<_>>();
        if invariant_ids != expected_invariants {
            return Err(FinancialSoakError::InvalidArtifact(
                "invariant set is missing, duplicated, or reordered".to_owned(),
            ));
        }
        if self.annual_checkpoints.len() != usize::from(self.config.seasons)
            || self
                .annual_checkpoints
                .iter()
                .enumerate()
                .any(|(offset, checkpoint)| {
                    u16::try_from(offset)
                        .ok()
                        .and_then(|offset| self.config.start_season.checked_add(offset))
                        != Some(checkpoint.season)
                        || !is_digest(&checkpoint.digest)
                })
        {
            return Err(FinancialSoakError::InvalidArtifact(
                "annual checkpoints are incomplete, non-sequential, or malformed".to_owned(),
            ));
        }
        if self.annual_checkpoints.windows(2).any(|window| {
            window[1].total_cash_cents > window[0].total_cash_cents
                || window[1].cumulative_buyouts < window[0].cumulative_buyouts
        }) || self
            .annual_checkpoints
            .last()
            .is_none_or(|checkpoint| checkpoint.cumulative_buyouts != self.counts.buyouts_paid)
        {
            return Err(FinancialSoakError::InvalidArtifact(
                "annual cash or cumulative-buyout checkpoints do not reconcile".to_owned(),
            ));
        }
        if self.tier_distributions.len() != 5
            || self
                .tier_distributions
                .iter()
                .enumerate()
                .any(|(tier, summary)| usize::from(summary.tier) != tier)
            || self
                .tier_distributions
                .iter()
                .map(|summary| u64::from(summary.programs))
                .sum::<u64>()
                != u64::from(self.config.programs)
        {
            return Err(FinancialSoakError::InvalidArtifact(
                "financial tier distribution does not cover the configured universe".to_owned(),
            ));
        }
        let final_checkpoint = self
            .annual_checkpoints
            .last()
            .ok_or_else(|| FinancialSoakError::InvalidArtifact("missing checkpoint".to_owned()))?;
        let tier_final_cash = checked_artifact_sum(
            self.tier_distributions
                .iter()
                .map(|summary| summary.final_cash_cents),
        )?;
        let tier_final_liability = checked_artifact_sum(
            self.tier_distributions
                .iter()
                .map(|summary| summary.final_liability_cents),
        )?;
        let tier_final_endorsement = checked_artifact_sum(
            self.tier_distributions
                .iter()
                .map(|summary| summary.final_endorsement_potential_cents),
        )?;
        let tier_agreements = self
            .tier_distributions
            .iter()
            .try_fold(0_u64, |total, summary| {
                total.checked_add(summary.signed_agreements)
            })
            .ok_or_else(|| {
                FinancialSoakError::InvalidArtifact("tier agreement count overflow".to_owned())
            })?;
        if tier_final_cash != final_checkpoint.total_cash_cents
            || tier_final_liability != final_checkpoint.total_liability_cents
            || tier_final_endorsement != final_checkpoint.total_endorsement_potential_cents
            || tier_agreements != self.counts.agreements_signed
        {
            return Err(FinancialSoakError::InvalidArtifact(
                "tier totals do not reconcile to final checkpoint and journal-derived counts"
                    .to_owned(),
            ));
        }
        if self.program_authority_digests.len() != usize::from(self.config.programs)
            || (0..self.config.programs).any(|index| {
                self.program_authority_digests
                    .get(&program_id(index))
                    .is_none_or(|digest| !is_digest(digest))
            })
        {
            return Err(FinancialSoakError::InvalidArtifact(
                "program-owned authority digest map is incomplete or malformed".to_owned(),
            ));
        }
        if !is_digest(&self.primary_digest)
            || !is_digest(&self.same_seed_replay_digest)
            || !is_digest(&self.artifact_digest)
            || self.computed_artifact_digest()? != self.artifact_digest
        {
            return Err(FinancialSoakError::InvalidArtifact(
                "artifact integrity digest does not match its canonical contents".to_owned(),
            ));
        }
        Ok(())
    }

    fn computed_artifact_digest(&self) -> Result<String, FinancialSoakError> {
        let mut canonical = self.clone();
        canonical.artifact_digest.clear();
        let bytes = serde_json::to_vec(&canonical)?;
        let mut hasher = blake3::Hasher::new();
        hasher.update(b"cbb-game/as20-financial-artifact/v2\0");
        hasher.update(&bytes);
        Ok(hasher.finalize().to_hex().to_string())
    }

    pub fn write_to(&self, path: &Path) -> Result<PathBuf, FinancialSoakError> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|source| FinancialSoakError::Io {
                path: parent.to_path_buf(),
                source,
            })?;
        }
        let pending = path.with_extension("json.pending");
        fs::write(&pending, self.to_json()?).map_err(|source| FinancialSoakError::Io {
            path: pending.clone(),
            source,
        })?;
        fs::rename(&pending, path).map_err(|source| FinancialSoakError::Io {
            path: path.to_path_buf(),
            source,
        })?;
        Ok(path.to_path_buf())
    }
}

#[derive(Debug, Error)]
pub enum FinancialSoakError {
    #[error(transparent)]
    Economy(#[from] EconomyError),
    #[error(transparent)]
    Ai(#[from] sim_ai::AiError),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
    #[error("invalid financial soak configuration: {0}")]
    InvalidConfig(String),
    #[error("financial soak invariant failed: {0}")]
    Invariant(String),
    #[error("invalid financial soak artifact: {0}")]
    InvalidArtifact(String),
    #[error("I/O failure for {path}: {source}")]
    Io {
        path: PathBuf,
        #[source]
        source: std::io::Error,
    },
}

#[derive(Debug, Clone)]
struct SimulationResult {
    counts: FinancialEventCounts,
    annual_checkpoints: Vec<FinancialAnnualCheckpoint>,
    tier_distributions: Vec<FinancialTierDistribution>,
    scenario_observations: FinancialScenarioObservations,
    invariant_checks: InvariantChecks,
    program_authority_digests: BTreeMap<String, String>,
    witness_bytes: Vec<u8>,
    digest: String,
}

#[derive(Debug, Clone, Default)]
struct InvariantChecks {
    ledger_reconciliations: u64,
    funding_checks: u64,
    duplicate_event_checks: u64,
    buyout_separation_checks: u64,
    endorsement_cash_checks: u64,
    endorsement_saturation_checks: u64,
    cut_liability_checks: u64,
    nonnegative_checks: u64,
    bounded_market_checks: u64,
    varied_outcome_checks: u64,
    journal_fact_reconciliations: u64,
}

#[derive(Debug, Clone)]
struct OpeningProgram {
    tier: u8,
    cash: Money,
    endorsement_potential: Money,
}

pub fn run_financial_soak(
    config: FinancialSoakConfig,
) -> Result<FinancialSoakReport, FinancialSoakError> {
    validate_config(&config)?;
    let primary_started = Instant::now();
    let primary = simulate(&config)?;
    let primary_simulation_millis = primary_started.elapsed().as_millis();

    let replay_started = Instant::now();
    let replay = simulate(&config)?;
    let same_seed_replay_millis = replay_started.elapsed().as_millis();
    if primary.digest != replay.digest || primary.witness_bytes != replay.witness_bytes {
        return Err(FinancialSoakError::Invariant(
            "same seed and action policy produced different authoritative bytes or digests"
                .to_owned(),
        ));
    }

    let mut invariants = vec![
        invariant(
            "aggregate-acceptance-scenarios",
            primary.scenario_observations.as01_gradual_growth_steps == config.seasons
                && primary
                    .scenario_observations
                    .as02_saturated_market_estimates
                    == config.seasons
                && primary.scenario_observations.as03_exact_transfers == 1
                && primary
                    .scenario_observations
                    .as04_exact_liability_preserving_cuts
                    == 1
                && primary
                    .scenario_observations
                    .as05_exact_no_buyout_coach_transfers
                    == 1
                && primary.scenario_observations.as10_exact_cost_presentations == 1,
            u64::from(primary.scenario_observations.as01_gradual_growth_steps)
                + u64::from(
                    primary
                        .scenario_observations
                        .as02_saturated_market_estimates,
                )
                + u64::from(primary.scenario_observations.as03_exact_transfers)
                + u64::from(
                    primary
                        .scenario_observations
                        .as04_exact_liability_preserving_cuts,
                )
                + u64::from(
                    primary
                        .scenario_observations
                        .as05_exact_no_buyout_coach_transfers,
                )
                + u64::from(primary.scenario_observations.as10_exact_cost_presentations),
            "AS01-AS05 and AS10 are exercised inside the 364-program run, including exact AS03 and AS10 money values.",
        ),
        invariant(
            "artifact-counts-reconcile",
            primary.invariant_checks.journal_fact_reconciliations == 9,
            primary.invariant_checks.journal_fact_reconciliations,
            "Reported agreement, payment, transfer, buyout, cut, coach-signal, endorsement, and AI-action counts reconcile to final authoritative journal facts.",
        ),
        invariant(
            "no-double-spending",
            primary.counts.duplicate_payments_rejected > 0
                && primary.invariant_checks.duplicate_event_checks
                    >= primary.counts.duplicate_payments_rejected,
            primary.invariant_checks.duplicate_event_checks,
            "Every replayed payment was rejected transactionally and every ledger event key remained unique.",
        ),
        invariant(
            "guarantees-funded-or-crisis",
            primary.invariant_checks.funding_checks
                == u64::from(config.programs) * u64::from(config.seasons) * 2,
            primary.invariant_checks.funding_checks,
            "Every institutional and collective liability checkpoint was covered by source cash; no insolvency crisis occurred.",
        ),
        invariant(
            "buyouts-booked-separately",
            primary.counts.transfers_completed > 0
                && primary.counts.buyouts_paid > 0
                && primary.invariant_checks.buyout_separation_checks == primary.counts.buyouts_paid,
            primary.invariant_checks.buyout_separation_checks,
            "Every nonzero transfer buyout had distinct payer expense and recipient income entries, separate from the new agreement.",
        ),
        invariant(
            "distinct-program-authority",
            primary.program_authority_digests.len() == usize::from(config.programs)
                && primary.program_authority_digests == replay.program_authority_digests,
            u64::try_from(primary.program_authority_digests.len()).unwrap_or(0),
            "Each of the 364 program-owned ledgers, liabilities, markets, cap charges, and agreements has a separately keyed authoritative digest; the two-program transfer pods are not duplicated projections.",
        ),
        invariant(
            "endorsement-opportunity-is-not-cash",
            primary.invariant_checks.endorsement_cash_checks
                == primary.counts.endorsement_market_advances
                    + primary.counts.endorsement_estimates
                    + primary.counts.endorsement_deals_signed,
            primary.invariant_checks.endorsement_cash_checks,
            "Market advances, opportunity estimates, and independent deal signings never changed program cash.",
        ),
        invariant(
            "ledgers-and-liabilities-reconcile",
            primary.invariant_checks.ledger_reconciliations
                == u64::from(config.programs) * u64::from(config.seasons),
            primary.invariant_checks.ledger_reconciliations,
            "Every program ledger and aggregate source liability reconciled at every annual checkpoint.",
        ),
        invariant(
            "cut-guarantees-survive",
            primary.counts.cuts_with_liability_preserved > 0
                && primary.invariant_checks.cut_liability_checks
                    == primary.counts.cuts_with_liability_preserved,
            primary.invariant_checks.cut_liability_checks,
            "Released players retained their unpaid liability and locked cap charges.",
        ),
        invariant(
            "endorsement-saturation-coherent",
            primary.invariant_checks.endorsement_saturation_checks
                >= primary.counts.endorsement_estimates,
            primary.invariant_checks.endorsement_saturation_checks,
            "Unused opportunity always equaled max(potential minus signed occupancy, zero), with overlap saturation observed.",
        ),
        invariant(
            "nonnegative-overflow-safe",
            primary.invariant_checks.nonnegative_checks
                == u64::from(config.programs) * u64::from(config.seasons) * 5,
            primary.invariant_checks.nonnegative_checks,
            "All source cash, liabilities, cap charges, and market amounts stayed nonnegative; checked domain arithmetic raised no overflow.",
        ),
        invariant(
            "financial-tiers-bounded",
            primary.invariant_checks.bounded_market_checks
                == u64::from(config.programs) * u64::from(config.seasons),
            primary.invariant_checks.bounded_market_checks,
            "Universe cash did not inflate and every program endorsement market stayed at or below twice its base potential.",
        ),
        invariant(
            "outcomes-varied-but-bounded",
            primary.invariant_checks.varied_outcome_checks >= 2,
            primary.invariant_checks.varied_outcome_checks,
            "The five input tiers remained represented and final cash/market outcomes were not uniform.",
        ),
        invariant(
            "same-seed-deterministic",
            primary.digest == replay.digest,
            1,
            "A complete second 364-program replay produced the identical normalized authoritative digest.",
        ),
    ];
    invariants.sort_by(|left, right| left.id.cmp(&right.id));

    let mut report = FinancialSoakReport {
        format_version: FINANCIAL_SOAK_FORMAT_VERSION,
        config,
        toolchain: FinancialToolchain {
            rust: "1.97.1 (workspace pin)".to_owned(),
            target: format!("{}-{}", std::env::consts::ARCH, std::env::consts::OS),
            sim_economy_schema: ECONOMY_SCHEMA_VERSION,
            sim_soak_version: env!("CARGO_PKG_VERSION").to_owned(),
        },
        counts: primary.counts,
        invariants,
        annual_checkpoints: primary.annual_checkpoints,
        tier_distributions: primary.tier_distributions,
        scenario_observations: primary.scenario_observations,
        scenario_coverage: BTreeMap::from([
            (
                "AS01".to_owned(),
                "12-step gradual market movement, retained signed deals, explained drivers, opportunity/cash separation.".to_owned(),
            ),
            (
                "AS02".to_owned(),
                "Overlapping signed sponsor categories produced bounded marginal saturation without rewriting deals.".to_owned(),
            ),
            (
                "AS03".to_owned(),
                "Multi-year agreements transferred after paid seasons with remaining-value buyouts and separate new guarantees.".to_owned(),
            ),
            (
                "AS04".to_owned(),
                "Underperformer cuts retained unpaid liabilities and locked flexibility charges.".to_owned(),
            ),
            (
                "AS05".to_owned(),
                "Named-coach departures activated contract history and causal transfer-risk signals.".to_owned(),
            ),
            (
                "AS10".to_owned(),
                "Acquisition execution and report accounting keep buyouts, guarantees, and endorsement opportunity separate.".to_owned(),
            ),
            (
                "AS20".to_owned(),
                "364 programs, 12 seasons, authoritative economy commands, constrained AI plans, and annual invariant checkpoints.".to_owned(),
            ),
        ]),
        unsupported_dynamics: vec![
            "The economy domain has no annual revenue/allocation amendment command; the soak uses approved multi-season budgets and opening restricted cash, so booster/institutional inflow feedback is not exercised.".to_owned(),
            "The economy domain has no explicit insolvency/crisis state. This deliberately cash-rich run accepted every AI financial proposal, so its funded-or-crisis checkpoint is an always-solvent survivor path rather than crisis coverage; isolated domain tests cover transactional unaffordability rejection.".to_owned(),
            "EndorsementDeal.term_years is persisted but deal expiry/renewal is not an authoritative action, so signed occupancy remains attached throughout the run.".to_owned(),
            "Released guaranteed agreements preserve liabilities and cap charges, but the current payment command accepts only Active agreements; later settlement of released guarantees is not represented.".to_owned(),
            "The AI-to-economy adapter executes validated retention/recruiting recommendations only. Facility, coach-employment, attention, and rotation recommendations remain outside economy authority.".to_owned(),
            "The AI boundary supplies one current-due amount plus one aggregate future-guarantee amount, not an annual schedule. This canonical harness maps the future aggregate to year two; a production-general adapter requires source-domain annual terms rather than inferring them.".to_owned(),
        ],
        program_authority_digests: primary.program_authority_digests,
        primary_digest: primary.digest,
        same_seed_replay_digest: replay.digest,
        timings: FinancialTimings {
            primary_simulation_millis,
            same_seed_replay_millis,
        },
        artifact_digest: String::new(),
    };
    report.artifact_digest = report.computed_artifact_digest()?;
    report.validate_artifact()?;
    Ok(report)
}

fn simulate(config: &FinancialSoakConfig) -> Result<SimulationResult, FinancialSoakError> {
    let planner = StrategicAiPlanner::new(config.seed, "as20-authoritative-finance-v1")?;
    let mut opening = BTreeMap::new();
    let mut pods = Vec::with_capacity(usize::from(config.programs.div_ceil(2)));
    for pair_index in 0..config.programs.div_ceil(2) {
        let mut state = EconomyState::new(
            "as20-full-universe-v1",
            config.seed ^ u64::from(pair_index),
            config.start_season,
            EconomyRules::default(),
        );
        for program_index in [pair_index * 2, pair_index * 2 + 1] {
            if program_index >= config.programs {
                break;
            }
            let program_id = program_id(program_index);
            let program = build_program(config, program_index)?;
            opening.insert(
                program_id,
                OpeningProgram {
                    tier: tier(program_index),
                    cash: total_cash(&program)?,
                    endorsement_potential: program.endorsement_market.base_annual_potential,
                },
            );
            state.apply_action(EconomyAction::AddProgram { program })?;
        }
        pods.push(state);
    }

    let opening_universe_cash = opening
        .values()
        .try_fold(0, |total, program| checked_add(total, program.cash))?;
    let mut counts = FinancialEventCounts::default();
    let mut checks = InvariantChecks::default();
    let mut scenario_observations = FinancialScenarioObservations::default();
    seed_aggregate_acceptance_scenarios(&mut pods, config, &mut counts, &mut checks)?;
    let mut annual_checkpoints = Vec::with_capacity(usize::from(config.seasons));
    let mut last_universe_cash = opening_universe_cash;
    let mut duplicate_payment_programs = BTreeSet::new();

    for offset in 0..config.seasons {
        let season = config
            .start_season
            .checked_add(offset)
            .ok_or_else(|| FinancialSoakError::Invariant("season overflow".to_owned()))?;
        if offset > 0 {
            for state in &mut pods {
                state.apply_action(EconomyAction::AdvanceSeason { season })?;
            }
        }
        run_aggregate_acceptance_events(
            &mut pods,
            season,
            offset,
            &mut counts,
            &mut checks,
            &mut scenario_observations,
        )?;

        for (pair_index, state) in pods.iter_mut().enumerate() {
            if offset == 5 {
                apply_coach_departures(state, &mut counts)?;
            }
            if matches!(offset, 2 | 6 | 10) && pair_index % 7 == usize::from(offset % 3) {
                try_transfer(state, season, pair_index, &mut counts, &mut checks)?;
            }

            let program_ids = state.programs.keys().cloned().collect::<Vec<_>>();
            for program_id in program_ids {
                let program_index = parse_program_index(&program_id)?;
                advance_market_and_estimate(
                    state,
                    config,
                    season,
                    offset,
                    program_index,
                    &program_id,
                    &mut counts,
                    &mut checks,
                    &mut scenario_observations,
                )?;
                execute_ai_financial_action(
                    state,
                    &planner,
                    config,
                    season,
                    offset,
                    program_index,
                    &program_id,
                    &mut counts,
                )?;
                pay_due_guarantees(
                    state,
                    season,
                    &program_id,
                    &mut counts,
                    &mut checks,
                    &mut duplicate_payment_programs,
                )?;
                if matches!(offset, 3 | 7) && program_index % 23 == offset % 2 {
                    try_cut_underperformer(state, &program_id, &mut counts, &mut checks)?;
                }
                counts.program_season_checkpoints += 1;
            }
        }

        let checkpoint = audit_checkpoint(
            &pods,
            config,
            season,
            opening_universe_cash,
            last_universe_cash,
            &counts,
            &mut checks,
        )?;
        last_universe_cash = checkpoint.total_cash_cents;
        annual_checkpoints.push(checkpoint);
    }

    let tier_distributions = build_tier_distributions(&pods, &opening)?;
    let unique_cash = pods
        .iter()
        .flat_map(|state| state.programs.values())
        .map(total_cash)
        .collect::<Result<BTreeSet<_>, _>>()?;
    if tier_distributions.len() == 5 {
        checks.varied_outcome_checks += 1;
    }
    if unique_cash.len() >= 20 {
        checks.varied_outcome_checks += 1;
    }

    reconcile_counts_with_authority(&pods, &counts, &mut checks)?;
    let program_authority_digests = build_program_authority_digests(&pods)?;
    let (witness_bytes, digest) = simulation_digest(
        &pods,
        &counts,
        &annual_checkpoints,
        &tier_distributions,
        &scenario_observations,
        &program_authority_digests,
    )?;
    Ok(SimulationResult {
        counts,
        annual_checkpoints,
        tier_distributions,
        scenario_observations,
        invariant_checks: checks,
        program_authority_digests,
        witness_bytes,
        digest,
    })
}

fn validate_config(config: &FinancialSoakConfig) -> Result<(), FinancialSoakError> {
    if config.seasons < 10 {
        return Err(FinancialSoakError::InvalidConfig(
            "AS20 evidence requires at least 10 seasons".to_owned(),
        ));
    }
    if config.programs != DEFAULT_PROGRAMS {
        return Err(FinancialSoakError::InvalidConfig(format!(
            "AS20 evidence requires exactly {DEFAULT_PROGRAMS} programs"
        )));
    }
    config
        .start_season
        .checked_add(config.seasons)
        .and_then(|season| season.checked_add(2))
        .ok_or_else(|| FinancialSoakError::InvalidConfig("season range overflows".to_owned()))?;
    Ok(())
}

fn build_program(
    config: &FinancialSoakConfig,
    program_index: u16,
) -> Result<ProgramFinance, FinancialSoakError> {
    let tier = Money::from(tier(program_index));
    let institutional_allocation = dollars(3_500_000 + tier * 1_750_000)?;
    let collective_allocation = dollars(2_500_000 + tier * 1_250_000)?;
    let budget_years = config
        .seasons
        .checked_add(3)
        .ok_or_else(|| FinancialSoakError::Invariant("budget term overflow".to_owned()))?;
    let budgets = (0..budget_years)
        .map(|offset| {
            let season = config.start_season.checked_add(offset).ok_or_else(|| {
                FinancialSoakError::Invariant("program budget season overflow".to_owned())
            })?;
            Ok(SeasonBudget {
                season,
                institutional_allocation,
                collective_allocation,
                recruiting_reserve: institutional_allocation / 8,
                retention_reserve: collective_allocation / 8,
            })
        })
        .collect::<Result<Vec<_>, FinancialSoakError>>()?;
    let cash_years = Money::from(config.seasons) + 3;
    let institutional_cash = institutional_allocation
        .checked_mul(cash_years)
        .ok_or_else(|| FinancialSoakError::Invariant("institutional cash overflow".to_owned()))?;
    let collective_cash = collective_allocation
        .checked_mul(cash_years)
        .ok_or_else(|| FinancialSoakError::Invariant("collective cash overflow".to_owned()))?;
    let operating_cash = dollars(8_000_000 + tier * 2_000_000)?;
    let base_endorsement =
        dollars(650_000 + tier * 825_000 + Money::from(program_index % 11) * 15_000)?;
    ProgramFinance::new(
        program_id(program_index),
        config.start_season,
        operating_cash,
        institutional_cash,
        collective_cash,
        budgets,
        base_endorsement,
        EndorsementDrivers::default(),
    )
    .map_err(Into::into)
}

fn seed_aggregate_acceptance_scenarios(
    pods: &mut [EconomyState],
    config: &FinancialSoakConfig,
    counts: &mut FinancialEventCounts,
    checks: &mut InvariantChecks,
) -> Result<(), FinancialSoakError> {
    for agreement in [
        scenario_agreement(
            "as03-exact-old",
            "as03-player",
            0,
            config.start_season,
            vec![dollars(2_000_000)?; 3],
            vec![0; 3],
            BuyoutClause::RemainingPercent {
                basis_points: 5_000,
            },
            CoachChangeClause::None,
        ),
        scenario_agreement(
            "as04-exact-developmental",
            "as04-player",
            2,
            config.start_season,
            vec![dollars(1_000_000)?; 4],
            vec![0; 4],
            BuyoutClause::RemainingPercent {
                basis_points: 5_000,
            },
            CoachChangeClause::None,
        ),
        scenario_agreement(
            "as05-exact-coach",
            "as05-player",
            4,
            config.start_season,
            vec![dollars(1_500_000)?; 3],
            vec![0; 3],
            BuyoutClause::RemainingPercent {
                basis_points: 5_000,
            },
            CoachChangeClause::EliminateIfNamedCoachLeaves {
                coach_id: "coach-program-004".to_owned(),
            },
        ),
        scenario_agreement(
            "as10-exact-old",
            "as10-player",
            10,
            config.start_season,
            vec![dollars(1_000_000)?; 2],
            vec![0; 2],
            BuyoutClause::Fixed {
                amount: dollars(750_000)?,
            },
            CoachChangeClause::None,
        ),
    ] {
        let program_index = parse_program_index(&agreement.program_id)?;
        pods[usize::from(program_index / 2)].apply_action(EconomyAction::SignAgreement {
            agreement,
            purpose: BudgetPurpose::Acquisition,
        })?;
        counts.agreements_signed += 1;
    }

    for (program_index, deals) in [(7_u16, 1_u8), (8_u16, 3_u8)] {
        let program_id = program_id(program_index);
        let state = &mut pods[usize::from(program_index / 2)];
        for deal_index in 0..deals {
            let before = cash_snapshot(state, &program_id)?;
            state.apply_action(EconomyAction::SignEndorsementDeal {
                program_id: program_id.clone(),
                deal: EndorsementDeal {
                    schema_version: ECONOMY_SCHEMA_VERSION,
                    id: format!("as0{}-seeded-deal-{deal_index}", program_index - 6),
                    player_id: format!("{program_id}-seeded-star-{deal_index}"),
                    category: SponsorCategory::SocialContent,
                    annual_value: dollars(200_000 + Money::from(deal_index) * 75_000)?,
                    term_years: 2,
                    portability: DealPortability::ProgramMarketDependent,
                    signed: true,
                },
            })?;
            ensure_cash_unchanged(state, &program_id, before, "seeded endorsement signing")?;
            counts.endorsement_deals_signed += 1;
            checks.endorsement_cash_checks += 1;
        }
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn scenario_agreement(
    id: &str,
    player_id: &str,
    program_index: u16,
    start_season: u16,
    institutional_annual: Vec<Money>,
    collective_annual: Vec<Money>,
    buyout: BuyoutClause,
    coach_change_clause: CoachChangeClause,
) -> PlayerCompensationAgreement {
    PlayerCompensationAgreement {
        schema_version: ECONOMY_SCHEMA_VERSION,
        id: id.to_owned(),
        player_id: player_id.to_owned(),
        program_id: program_id(program_index),
        start_season,
        terms: AgreementTerms {
            institutional_annual,
            collective_annual,
        },
        guaranteed: true,
        buyout,
        coach_change_clause,
        status: AgreementStatus::Offered,
        paid_year_indices: BTreeSet::new(),
        liability_suspended_on_transfer: 0,
        history: Vec::new(),
    }
}

fn run_aggregate_acceptance_events(
    pods: &mut [EconomyState],
    season: u16,
    offset: u16,
    counts: &mut FinancialEventCounts,
    checks: &mut InvariantChecks,
    observations: &mut FinancialScenarioObservations,
) -> Result<(), FinancialSoakError> {
    if offset != 1 {
        return Ok(());
    }

    {
        let state = &mut pods[0];
        let quote = state.quote_buyout("as03-exact-old", 1)?;
        if quote.remaining_guaranteed_value != dollars(4_000_000)?
            || quote.effective_buyout != dollars(2_000_000)?
        {
            return Err(FinancialSoakError::Invariant(
                "embedded AS03 quote did not retain exact $4M/$2M values".to_owned(),
            ));
        }
        let new = scenario_agreement(
            "as03-exact-new",
            "as03-player",
            1,
            season,
            vec![dollars(500_000)?],
            vec![0],
            BuyoutClause::None,
            CoachChangeClause::None,
        );
        let result = state.apply_action(EconomyAction::CompleteTransfer {
            request: TransferRequest {
                old_agreement_id: "as03-exact-old".to_owned(),
                completed_years: 1,
                new_agreement: new,
                payer_source: ResourceSource::Institutional,
                recipient_source: ResourceSource::Institutional,
            },
        })?;
        let EconomyActionResult::Transfer(outcome) = result else {
            return Err(FinancialSoakError::Invariant(
                "embedded AS03 transfer returned wrong result".to_owned(),
            ));
        };
        register_transfer(
            state,
            "program-000",
            "program-001",
            "as03-exact-old",
            &outcome,
            counts,
            checks,
        )?;
        observations.as03_exact_transfers += 1;
    }

    {
        let state = &mut pods[1];
        let program_id = "program-002";
        let before_liability =
            state.programs[program_id].liability_balance(ResourceSource::Institutional)?;
        let before_charges = state.programs[program_id].cap_charges.clone();
        let result = state.apply_action(EconomyAction::CutPlayer {
            agreement_id: "as04-exact-developmental".to_owned(),
        })?;
        let EconomyActionResult::ContractExit(outcome) = result else {
            return Err(FinancialSoakError::Invariant(
                "embedded AS04 cut returned wrong result".to_owned(),
            ));
        };
        if outcome.remaining_program_liability != dollars(3_000_000)?
            || state.programs[program_id].liability_balance(ResourceSource::Institutional)?
                != before_liability
            || state.programs[program_id].cap_charges != before_charges
        {
            return Err(FinancialSoakError::Invariant(
                "embedded AS04 cut did not preserve exact remaining guarantee".to_owned(),
            ));
        }
        counts.cuts_with_liability_preserved += 1;
        checks.cut_liability_checks += 1;
        observations.as04_exact_liability_preserving_cuts += 1;
    }

    {
        let state = &mut pods[2];
        let before = state.quote_buyout("as05-exact-coach", 1)?;
        let before_liability = [
            state.programs["program-004"].liability_balance(ResourceSource::Institutional)?,
            state.programs["program-004"].liability_balance(ResourceSource::Collective)?,
        ];
        let before_charges = state.programs["program-004"].cap_charges.clone();
        let departure = state.apply_action(EconomyAction::RecordCoachDeparture {
            program_id: "program-004".to_owned(),
            coach_id: "coach-program-004".to_owned(),
        })?;
        let EconomyActionResult::CoachDeparture { signals } = departure else {
            return Err(FinancialSoakError::Invariant(
                "embedded AS05 coach event returned wrong result".to_owned(),
            ));
        };
        let after = state.quote_buyout("as05-exact-coach", 1)?;
        if before.effective_buyout != dollars(1_500_000)?
            || after.effective_buyout != 0
            || signals.len() != 1
            || before_liability
                != [
                    state.programs["program-004"]
                        .liability_balance(ResourceSource::Institutional)?,
                    state.programs["program-004"].liability_balance(ResourceSource::Collective)?,
                ]
            || before_charges != state.programs["program-004"].cap_charges
        {
            return Err(FinancialSoakError::Invariant(
                "embedded AS05 coach clause did not eliminate the exact buyout while preserving liability and cap charges".to_owned(),
            ));
        }
        counts.coach_departures += 1;
        counts.coach_change_signals += 1;
        let new = scenario_agreement(
            "as05-exact-new",
            "as05-player",
            5,
            season,
            vec![dollars(500_000)?],
            vec![0],
            BuyoutClause::None,
            CoachChangeClause::None,
        );
        let result = state.apply_action(EconomyAction::CompleteTransfer {
            request: TransferRequest {
                old_agreement_id: "as05-exact-coach".to_owned(),
                completed_years: 1,
                new_agreement: new,
                payer_source: ResourceSource::Institutional,
                recipient_source: ResourceSource::Institutional,
            },
        })?;
        let EconomyActionResult::Transfer(outcome) = result else {
            return Err(FinancialSoakError::Invariant(
                "embedded AS05 transfer returned wrong result".to_owned(),
            ));
        };
        if outcome.required_buyout != 0 {
            return Err(FinancialSoakError::Invariant(
                "embedded AS05 transfer unexpectedly booked a buyout".to_owned(),
            ));
        }
        register_transfer(
            state,
            "program-004",
            "program-005",
            "as05-exact-coach",
            &outcome,
            counts,
            checks,
        )?;
        observations.as05_exact_no_buyout_coach_transfers += 1;
    }

    {
        let state = &mut pods[5];
        let presentation = transfer_acquisition_quote(
            dollars(750_000)?,
            dollars(800_000)?,
            dollars(600_000)?,
            dollars(200_000)?,
        )?;
        if presentation.guaranteed_acquisition_commitment != dollars(2_150_000)?
            || presentation.expected_total_player_value != dollars(2_350_000)?
        {
            return Err(FinancialSoakError::Invariant(
                "embedded AS10 presentation did not preserve exact separated totals".to_owned(),
            ));
        }
        let new = scenario_agreement(
            "as10-exact-new",
            "as10-player",
            11,
            season,
            vec![dollars(800_000)?],
            vec![dollars(600_000)?],
            BuyoutClause::None,
            CoachChangeClause::None,
        );
        let result = state.apply_action(EconomyAction::CompleteTransfer {
            request: TransferRequest {
                old_agreement_id: "as10-exact-old".to_owned(),
                completed_years: 1,
                new_agreement: new,
                payer_source: ResourceSource::Institutional,
                recipient_source: ResourceSource::Institutional,
            },
        })?;
        let EconomyActionResult::Transfer(outcome) = result else {
            return Err(FinancialSoakError::Invariant(
                "embedded AS10 transfer returned wrong result".to_owned(),
            ));
        };
        if outcome.required_buyout != dollars(750_000)?
            || outcome.new_guarantee != dollars(1_400_000)?
        {
            return Err(FinancialSoakError::Invariant(
                "embedded AS10 execution did not preserve exact buyout/guarantee separation"
                    .to_owned(),
            ));
        }
        register_transfer(
            state,
            "program-010",
            "program-011",
            "as10-exact-old",
            &outcome,
            counts,
            checks,
        )?;
        observations.as10_exact_cost_presentations += 1;
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn advance_market_and_estimate(
    state: &mut EconomyState,
    config: &FinancialSoakConfig,
    season: u16,
    offset: u16,
    program_index: u16,
    program_id: &str,
    counts: &mut FinancialEventCounts,
    checks: &mut InvariantChecks,
    scenario_observations: &mut FinancialScenarioObservations,
) -> Result<(), FinancialSoakError> {
    let before = cash_snapshot(state, program_id)?;
    let drivers = if program_index == 7 {
        EndorsementDrivers {
            fan_engagement: 650,
            exposure: 850,
            recent_success: 900,
            marketing_quality: 650,
            reputation: 650,
            star_power: 950,
        }
    } else {
        deterministic_drivers(config.seed, program_index, season)
    };
    let result = state.apply_action(EconomyAction::AdvanceEndorsementMarket {
        program_id: program_id.to_owned(),
        drivers,
    })?;
    let EconomyActionResult::MarketCheckpoint(checkpoint) = result else {
        return Err(FinancialSoakError::Invariant(
            "market action returned the wrong result type".to_owned(),
        ));
    };
    counts.endorsement_market_advances += 1;
    ensure_cash_unchanged(state, program_id, before, "market advance")?;
    checks.endorsement_cash_checks += 1;
    let market = &state.programs[program_id].endorsement_market;
    if checkpoint.unused_opportunity != market.unused_opportunity() {
        return Err(FinancialSoakError::Invariant(format!(
            "{program_id} market checkpoint has incoherent unused opportunity"
        )));
    }
    checks.endorsement_saturation_checks += 1;
    if program_index == 7
        && checkpoint.resulting_potential > checkpoint.previous_potential
        && checkpoint.resulting_potential - checkpoint.previous_potential
            <= market.base_annual_potential / 20
        && checkpoint
            .contributions
            .iter()
            .any(|item| item.factor == "star-power" && item.amount > 0)
    {
        scenario_observations.as01_gradual_growth_steps += 1;
    }

    let marketability = PlayerMarketability {
        performance: 500 + score(config.seed, program_index, season, 1) % 451,
        projected_role: 550 + score(config.seed, program_index, season, 2) % 401,
        popularity: 400 + score(config.seed, program_index, season, 3) % 501,
        media_appeal: 425 + score(config.seed, program_index, season, 4) % 476,
        draft_attention: 300 + score(config.seed, program_index, season, 5) % 601,
        local_connection: 350 + score(config.seed, program_index, season, 6) % 551,
        conversion_confidence: 500 + score(config.seed, program_index, season, 7) % 401,
        categories: vec![SponsorCategory::SocialContent],
    };
    let estimate = state.estimate_endorsement_opportunity(
        program_id,
        &format!("{program_id}-market-star-{season}"),
        &marketability,
    )?;
    counts.endorsement_estimates += 1;
    ensure_cash_unchanged(state, program_id, before, "opportunity estimate")?;
    checks.endorsement_cash_checks += 1;
    if program_index == 8 && estimate.saturation_basis_points > 0 {
        scenario_observations.as02_saturated_market_estimates += 1;
    }

    if matches!(offset, 0 | 4) {
        let market = &state.programs[program_id].endorsement_market;
        let annual_value = estimate
            .estimated_annual_opportunity
            .min(market.current_annual_potential / 5)
            .max(dollars(10_000)?);
        state.apply_action(EconomyAction::SignEndorsementDeal {
            program_id: program_id.to_owned(),
            deal: EndorsementDeal {
                schema_version: ECONOMY_SCHEMA_VERSION,
                id: format!("{program_id}-endorsement-{season}"),
                player_id: format!("{program_id}-market-star-{season}"),
                category: SponsorCategory::SocialContent,
                annual_value,
                term_years: 2,
                portability: DealPortability::ProgramMarketDependent,
                signed: true,
            },
        })?;
        counts.endorsement_deals_signed += 1;
        ensure_cash_unchanged(state, program_id, before, "endorsement signing")?;
        checks.endorsement_cash_checks += 1;
    }
    let market = &state.programs[program_id].endorsement_market;
    if market.unused_opportunity()
        != market
            .current_annual_potential
            .saturating_sub(market.signed_occupied())
            .max(0)
    {
        return Err(FinancialSoakError::Invariant(format!(
            "{program_id} endorsement saturation is incoherent"
        )));
    }
    checks.endorsement_saturation_checks += 1;
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn execute_ai_financial_action(
    state: &mut EconomyState,
    planner: &StrategicAiPlanner,
    config: &FinancialSoakConfig,
    season: u16,
    offset: u16,
    program_index: u16,
    program_id: &str,
    counts: &mut FinancialEventCounts,
) -> Result<(), FinancialSoakError> {
    let mut snapshot = synthetic_program_snapshot(config.seed, season, program_index);
    snapshot.program_id = program_id.to_owned();
    snapshot.simulation_version = "as20-economy-boundary-v1".to_owned();
    snapshot.resources.minimum_reserve_cents = 0;
    snapshot.resources.endorsement_opportunity_estimate_cents = state.programs[program_id]
        .endorsement_market
        .unused_opportunity();
    for (account_id, source) in [
        ("institutional", ResourceSource::Institutional),
        ("collective", ResourceSource::Collective),
        ("operating", ResourceSource::Operating),
    ] {
        let cash = state.programs[program_id].cash_balance(source)?;
        if let Some(account) = snapshot.resources.accounts.get_mut(account_id) {
            account.available_uncommitted_cents = cash;
            account.already_reserved_cents = 0;
        }
    }
    for quote in snapshot.resources.quotes.values_mut() {
        quote.affordable_at_quote_time = quote_is_affordable(state, program_id, season, quote)?;
    }
    let plan = planner.plan(&snapshot)?;
    if !plan.validation.valid {
        return Err(FinancialSoakError::Invariant(format!(
            "AI plan for {program_id} was not validated"
        )));
    }
    counts.ai_plans_validated += 1;

    let preferred = plan.recommendations.iter().find(|recommendation| {
        if offset.is_multiple_of(2) {
            matches!(
                recommendation.action,
                AiRecommendedAction::PrioritizeRetention {
                    quote_id: Some(_),
                    ..
                }
            )
        } else {
            matches!(
                recommendation.action,
                AiRecommendedAction::RecommendRecruitingOffer { .. }
            )
        }
    });
    let fallback = plan.recommendations.iter().find(|recommendation| {
        matches!(
            recommendation.action,
            AiRecommendedAction::PrioritizeRetention {
                quote_id: Some(_),
                ..
            } | AiRecommendedAction::RecommendRecruitingOffer { .. }
        )
    });
    let Some(recommendation) = preferred.or(fallback) else {
        return Ok(());
    };
    let (player_key, quote_id, purpose) = match &recommendation.action {
        AiRecommendedAction::PrioritizeRetention {
            player_id,
            quote_id: Some(quote_id),
            ..
        } => (
            player_id.as_str(),
            quote_id.as_str(),
            BudgetPurpose::Retention,
        ),
        AiRecommendedAction::RecommendRecruitingOffer {
            prospect_id,
            quote_id,
            ..
        } => (
            prospect_id.as_str(),
            quote_id.as_str(),
            BudgetPurpose::Acquisition,
        ),
        _ => return Ok(()),
    };
    let quote = snapshot
        .resources
        .quotes
        .get(quote_id)
        .ok_or_else(|| FinancialSoakError::Invariant(format!("missing AI quote {quote_id}")))?;
    match translate_quote(
        state,
        program_id,
        program_index,
        season,
        player_key,
        quote,
        purpose,
    )? {
        Some(action) => {
            state.apply_action(action)?;
            counts.ai_financial_actions_translated += 1;
            counts.agreements_signed += 1;
        }
        None => counts.ai_financial_actions_rejected += 1,
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn translate_quote(
    state: &EconomyState,
    program_id: &str,
    program_index: u16,
    season: u16,
    player_key: &str,
    quote: &FinanceQuote,
    purpose: BudgetPurpose,
) -> Result<Option<EconomyAction>, FinancialSoakError> {
    if !quote.includes_all_guarantees
        || !quote.affordable_at_quote_time
        || quote.valid_through_day < 40
        || quote.buyout_due_cents != 0
    {
        return Ok(None);
    }
    let Some(allocation) = quote.allocations.first() else {
        return Ok(None);
    };
    if quote.allocations.len() != 1 {
        return Ok(None);
    }
    let source = match allocation.account_id.as_str() {
        "institutional" => ResourceSource::Institutional,
        "collective" => ResourceSource::Collective,
        _ => return Ok(None),
    };
    let total_guarantee = quote
        .current_due_cents
        .checked_add(quote.future_guaranteed_cents)
        .ok_or_else(|| FinancialSoakError::Invariant("AI quote overflow".to_owned()))?;
    if total_guarantee != allocation.amount_cents || total_guarantee <= 0 {
        return Ok(None);
    }
    let annual = if quote.future_guaranteed_cents > 0 {
        vec![quote.current_due_cents, quote.future_guaranteed_cents]
    } else {
        vec![quote.current_due_cents]
    };
    for (year_index, amount) in annual.iter().enumerate() {
        let agreement_season = season
            .checked_add(
                u16::try_from(year_index).map_err(|_| {
                    FinancialSoakError::Invariant("AI quote term overflow".to_owned())
                })?,
            )
            .ok_or_else(|| FinancialSoakError::Invariant("AI quote season overflow".to_owned()))?;
        if !state
            .affordability(program_id, agreement_season, source, purpose, *amount)?
            .affordable
        {
            return Ok(None);
        }
    }
    let zeros = vec![0; annual.len()];
    let (institutional_annual, collective_annual) = match source {
        ResourceSource::Institutional => (annual, zeros),
        ResourceSource::Collective => (zeros, annual),
        ResourceSource::Operating => unreachable!(),
    };
    let named_coach = format!("coach-{program_id}");
    let coach_change_clause = if program_index.is_multiple_of(17) {
        CoachChangeClause::EliminateIfNamedCoachLeaves {
            coach_id: named_coach,
        }
    } else if program_index.is_multiple_of(19) {
        CoachChangeClause::SetPercentIfNamedCoachLeaves {
            coach_id: named_coach,
            basis_points: 2_500,
        }
    } else {
        CoachChangeClause::None
    };
    let agreement_id = format!(
        "{program_id}-{}-{season}",
        match purpose {
            BudgetPurpose::Retention => "retention",
            BudgetPurpose::Acquisition => "acquisition",
            BudgetPurpose::ExistingObligation => "obligation",
        }
    );
    Ok(Some(EconomyAction::SignAgreement {
        agreement: PlayerCompensationAgreement {
            schema_version: ECONOMY_SCHEMA_VERSION,
            id: agreement_id,
            player_id: format!("{player_key}-{season}"),
            program_id: program_id.to_owned(),
            start_season: season,
            terms: AgreementTerms {
                institutional_annual,
                collective_annual,
            },
            guaranteed: true,
            buyout: BuyoutClause::RemainingPercent {
                basis_points: 5_000,
            },
            coach_change_clause,
            status: AgreementStatus::Offered,
            paid_year_indices: BTreeSet::new(),
            liability_suspended_on_transfer: 0,
            history: Vec::new(),
        },
        purpose,
    }))
}

fn quote_is_affordable(
    state: &EconomyState,
    program_id: &str,
    season: u16,
    quote: &FinanceQuote,
) -> Result<bool, FinancialSoakError> {
    if !quote.includes_all_guarantees || quote.allocations.len() != 1 {
        return Ok(false);
    }
    let allocation = &quote.allocations[0];
    let source = match allocation.account_id.as_str() {
        "institutional" => ResourceSource::Institutional,
        "collective" => ResourceSource::Collective,
        _ => return Ok(true),
    };
    for (year_offset, amount) in [quote.current_due_cents, quote.future_guaranteed_cents]
        .into_iter()
        .enumerate()
    {
        if amount == 0 {
            continue;
        }
        let requested_season =
            season
                .checked_add(u16::try_from(year_offset).map_err(|_| {
                    FinancialSoakError::Invariant("quote season overflow".to_owned())
                })?)
                .ok_or_else(|| FinancialSoakError::Invariant("quote season overflow".to_owned()))?;
        if !state
            .affordability(
                program_id,
                requested_season,
                source,
                BudgetPurpose::Acquisition,
                amount,
            )?
            .affordable
        {
            return Ok(false);
        }
    }
    Ok(state.programs[program_id].cash_balance(source)? >= allocation.amount_cents)
}

fn pay_due_guarantees(
    state: &mut EconomyState,
    season: u16,
    program_id: &str,
    counts: &mut FinancialEventCounts,
    checks: &mut InvariantChecks,
    duplicate_payment_programs: &mut BTreeSet<String>,
) -> Result<(), FinancialSoakError> {
    let due = state
        .agreements
        .values()
        .filter(|agreement| {
            agreement.program_id == program_id
                && agreement.status == AgreementStatus::Active
                && season >= agreement.start_season
        })
        .filter_map(|agreement| {
            let year_index = season - agreement.start_season;
            let year_index = u8::try_from(year_index).ok()?;
            (usize::from(year_index) < agreement.terms.term_years()
                && !agreement.paid_year_indices.contains(&year_index))
            .then(|| (agreement.id.clone(), year_index))
        })
        .collect::<Vec<_>>();
    for (agreement_id, year_index) in due {
        let action = EconomyAction::PayAgreementYear {
            agreement_id: agreement_id.clone(),
            year_index,
        };
        state.apply_action(action.clone()).map_err(|error| {
            FinancialSoakError::Invariant(format!(
                "failed to pay {agreement_id} year {year_index} for {program_id} in {season}: {error}"
            ))
        })?;
        counts.guarantees_paid += 1;
        if !duplicate_payment_programs.contains(program_id) {
            let before = state.authoritative_digest()?;
            match state.apply_action(action) {
                Err(
                    EconomyError::DuplicateJournalEvent(_) | EconomyError::InvalidTransition(_),
                ) => {}
                Err(error) => return Err(error.into()),
                Ok(_) => {
                    return Err(FinancialSoakError::Invariant(format!(
                        "duplicate payment for {agreement_id} was accepted"
                    )));
                }
            }
            if before != state.authoritative_digest()? {
                return Err(FinancialSoakError::Invariant(format!(
                    "rejected duplicate payment changed state for {agreement_id}"
                )));
            }
            counts.duplicate_payments_rejected += 1;
            counts.transactional_rejections += 1;
            checks.duplicate_event_checks += 1;
            duplicate_payment_programs.insert(program_id.to_owned());
        }
    }
    Ok(())
}

fn try_transfer(
    state: &mut EconomyState,
    season: u16,
    pair_index: usize,
    counts: &mut FinancialEventCounts,
    checks: &mut InvariantChecks,
) -> Result<(), FinancialSoakError> {
    if state.programs.len() != 2 {
        return Ok(());
    }
    let program_ids = state.programs.keys().cloned().collect::<Vec<_>>();
    let old_program_id = &program_ids[(pair_index + usize::from(season)) % 2];
    let new_program_id = &program_ids[(pair_index + usize::from(season) + 1) % 2];
    let candidate = state
        .agreements
        .values()
        .find(|agreement| {
            agreement.program_id == *old_program_id
                && agreement.status == AgreementStatus::Active
                && agreement.start_season < season
                && usize::from(season - agreement.start_season) < agreement.terms.term_years()
        })
        .cloned();
    let Some(old) = candidate else {
        return Ok(());
    };
    let completed_years = u8::try_from(season - old.start_season)
        .map_err(|_| FinancialSoakError::Invariant("transfer term overflow".to_owned()))?;
    if !(0..completed_years).all(|year| old.paid_year_indices.contains(&year)) {
        return Ok(());
    }
    let pair_profile = Money::try_from(pair_index % 5)
        .map_err(|_| FinancialSoakError::Invariant("pair profile overflow".to_owned()))?;
    let amount = dollars(350_000 + pair_profile * 75_000)?;
    let new_agreement = PlayerCompensationAgreement {
        schema_version: ECONOMY_SCHEMA_VERSION,
        id: format!("{}-transfer-{season}", old.id),
        player_id: old.player_id.clone(),
        program_id: new_program_id.clone(),
        start_season: season,
        terms: AgreementTerms {
            institutional_annual: vec![amount],
            collective_annual: vec![0],
        },
        guaranteed: true,
        buyout: BuyoutClause::RemainingPercent {
            basis_points: 5_000,
        },
        coach_change_clause: CoachChangeClause::None,
        status: AgreementStatus::Offered,
        paid_year_indices: BTreeSet::new(),
        liability_suspended_on_transfer: 0,
        history: Vec::new(),
    };
    let result = state.apply_action(EconomyAction::CompleteTransfer {
        request: TransferRequest {
            old_agreement_id: old.id.clone(),
            completed_years,
            new_agreement,
            payer_source: ResourceSource::Institutional,
            recipient_source: ResourceSource::Institutional,
        },
    })?;
    let EconomyActionResult::Transfer(outcome) = result else {
        return Err(FinancialSoakError::Invariant(
            "transfer returned wrong result type".to_owned(),
        ));
    };
    register_transfer(
        state,
        old_program_id,
        new_program_id,
        &old.id,
        &outcome,
        counts,
        checks,
    )?;
    Ok(())
}

fn register_transfer(
    state: &EconomyState,
    old_program_id: &str,
    new_program_id: &str,
    old_agreement_id: &str,
    outcome: &sim_economy::TransferOutcome,
    counts: &mut FinancialEventCounts,
    checks: &mut InvariantChecks,
) -> Result<(), FinancialSoakError> {
    counts.transfers_completed += 1;
    counts.agreements_signed += 1;
    if outcome.required_buyout > 0 {
        counts.buyouts_paid += 1;
        let payer = &state.programs[new_program_id];
        let recipient = &state.programs[old_program_id];
        let paid = payer
            .ledger
            .entries
            .iter()
            .find(|entry| entry.id == format!("buyout-paid:{old_agreement_id}"));
        let received = recipient
            .ledger
            .entries
            .iter()
            .find(|entry| entry.id == format!("buyout-received:{old_agreement_id}"));
        let separate_agreement = payer
            .ledger
            .entries
            .iter()
            .find(|entry| entry.id == format!("agreement-sign:{}", outcome.new_agreement_id));
        if paid.is_none_or(|entry| {
            !entry_has_exact_posting(
                entry,
                "expense:buyouts",
                sim_economy::PostingSide::Debit,
                outcome.required_buyout,
            ) || !entry_has_exact_cash_posting(
                entry,
                sim_economy::PostingSide::Credit,
                outcome.required_buyout,
            )
        }) || received.is_none_or(|entry| {
            !entry_has_exact_posting(
                entry,
                "income:buyouts",
                sim_economy::PostingSide::Credit,
                outcome.required_buyout,
            ) || !entry_has_exact_cash_posting(
                entry,
                sim_economy::PostingSide::Debit,
                outcome.required_buyout,
            )
        }) || separate_agreement.is_none_or(|entry| {
            !entry_has_exact_posting(
                entry,
                "expense:guarantees",
                sim_economy::PostingSide::Debit,
                outcome.new_guarantee,
            )
        }) {
            return Err(FinancialSoakError::Invariant(format!(
                "transfer {old_agreement_id} did not book the exact buyout and new guarantee in separate entries"
            )));
        }
        checks.buyout_separation_checks += 1;
    }
    Ok(())
}

fn try_cut_underperformer(
    state: &mut EconomyState,
    program_id: &str,
    counts: &mut FinancialEventCounts,
    checks: &mut InvariantChecks,
) -> Result<(), FinancialSoakError> {
    let candidate = state
        .agreements
        .values()
        .find(|agreement| {
            agreement.program_id == program_id
                && agreement.status == AgreementStatus::Active
                && agreement
                    .terms
                    .term_years()
                    .saturating_sub(agreement.paid_year_indices.len())
                    > 0
        })
        .map(|agreement| agreement.id.clone());
    let Some(agreement_id) = candidate else {
        return Ok(());
    };
    let expected_remaining = state.agreements[&agreement_id]
        .terms
        .institutional_annual
        .iter()
        .zip(&state.agreements[&agreement_id].terms.collective_annual)
        .enumerate()
        .filter(|(index, _)| {
            u8::try_from(*index).ok().is_some_and(|index| {
                !state.agreements[&agreement_id]
                    .paid_year_indices
                    .contains(&index)
            })
        })
        .try_fold(0_i64, |total, (_, (institutional, collective))| {
            checked_add(total, checked_add(*institutional, *collective)?)
        })?;
    let before_liability = [ResourceSource::Institutional, ResourceSource::Collective]
        .into_iter()
        .map(|source| state.programs[program_id].liability_balance(source))
        .collect::<Result<Vec<_>, _>>()?;
    let before_charges = state.programs[program_id].cap_charges.clone();
    let result = state.apply_action(EconomyAction::CutPlayer {
        agreement_id: agreement_id.clone(),
    })?;
    let EconomyActionResult::ContractExit(outcome) = result else {
        return Err(FinancialSoakError::Invariant(
            "cut returned wrong result type".to_owned(),
        ));
    };
    let after_liability = [ResourceSource::Institutional, ResourceSource::Collective]
        .into_iter()
        .map(|source| state.programs[program_id].liability_balance(source))
        .collect::<Result<Vec<_>, _>>()?;
    if outcome.remaining_program_liability <= 0
        || expected_remaining != outcome.remaining_program_liability
        || before_liability != after_liability
        || before_charges != state.programs[program_id].cap_charges
    {
        return Err(FinancialSoakError::Invariant(format!(
            "cut {agreement_id} did not preserve liability and cap charges"
        )));
    }
    counts.cuts_with_liability_preserved += 1;
    checks.cut_liability_checks += 1;
    Ok(())
}

fn apply_coach_departures(
    state: &mut EconomyState,
    counts: &mut FinancialEventCounts,
) -> Result<(), FinancialSoakError> {
    let program_ids = state.programs.keys().cloned().collect::<Vec<_>>();
    for program_id in program_ids {
        let program_index = parse_program_index(&program_id)?;
        if program_index % 17 != 0 && program_index % 19 != 0 {
            continue;
        }
        let before_liability = [
            state.programs[&program_id].liability_balance(ResourceSource::Institutional)?,
            state.programs[&program_id].liability_balance(ResourceSource::Collective)?,
        ];
        let before_charges = state.programs[&program_id].cap_charges.clone();
        let result = state.apply_action(EconomyAction::RecordCoachDeparture {
            program_id: program_id.clone(),
            coach_id: format!("coach-{program_id}"),
        })?;
        let EconomyActionResult::CoachDeparture { signals } = result else {
            return Err(FinancialSoakError::Invariant(
                "coach departure returned wrong result type".to_owned(),
            ));
        };
        let after_liability = [
            state.programs[&program_id].liability_balance(ResourceSource::Institutional)?,
            state.programs[&program_id].liability_balance(ResourceSource::Collective)?,
        ];
        if before_liability != after_liability
            || before_charges != state.programs[&program_id].cap_charges
        {
            return Err(FinancialSoakError::Invariant(format!(
                "coach clause changed guarantee liability or cap charges for {program_id}"
            )));
        }
        counts.coach_departures += 1;
        counts.coach_change_signals += u64::try_from(signals.len())
            .map_err(|_| FinancialSoakError::Invariant("signal count overflow".to_owned()))?;
    }
    Ok(())
}

fn audit_checkpoint(
    pods: &[EconomyState],
    config: &FinancialSoakConfig,
    season: u16,
    opening_universe_cash: Money,
    previous_universe_cash: Money,
    counts: &FinancialEventCounts,
    checks: &mut InvariantChecks,
) -> Result<FinancialAnnualCheckpoint, FinancialSoakError> {
    let mut total_cash_cents = 0;
    let mut total_liability_cents = 0;
    let mut total_endorsement_potential_cents = 0;
    let mut total_unused_endorsement_opportunity_cents = 0;
    let mut active_agreements = 0_u64;
    let mut released_agreements = 0_u64;
    let mut audited_programs = 0_u16;
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/as20-financial-checkpoint/v1\0");
    hasher.update(&season.to_le_bytes());

    for state in pods {
        state.validate()?;
        hasher.update(state.authoritative_digest()?.as_bytes());
        for program in state.programs.values() {
            audited_programs = audited_programs.checked_add(1).ok_or_else(|| {
                FinancialSoakError::Invariant("program count overflow".to_owned())
            })?;
            program.ledger.validate()?;
            checks.ledger_reconciliations += 1;
            let cash = total_cash(program)?;
            total_cash_cents = checked_add(total_cash_cents, cash)?;
            let institutional_liability =
                program.liability_balance(ResourceSource::Institutional)?;
            let collective_liability = program.liability_balance(ResourceSource::Collective)?;
            total_liability_cents = checked_add(
                total_liability_cents,
                checked_add(institutional_liability, collective_liability)?,
            )?;
            for (source, liability) in [
                (ResourceSource::Institutional, institutional_liability),
                (ResourceSource::Collective, collective_liability),
            ] {
                if program.cash_balance(source)? < liability {
                    return Err(FinancialSoakError::Invariant(format!(
                        "{} {:?} guarantee liability is not cash-covered in {season}",
                        program.program_id, source
                    )));
                }
                checks.funding_checks += 1;
            }
            let market = &program.endorsement_market;
            total_endorsement_potential_cents = checked_add(
                total_endorsement_potential_cents,
                market.current_annual_potential,
            )?;
            total_unused_endorsement_opportunity_cents = checked_add(
                total_unused_endorsement_opportunity_cents,
                market.unused_opportunity(),
            )?;
            if market.current_annual_potential
                > market.base_annual_potential.checked_mul(2).ok_or_else(|| {
                    FinancialSoakError::Invariant("market bound overflow".to_owned())
                })?
            {
                return Err(FinancialSoakError::Invariant(format!(
                    "{} endorsement market inflated above 2x base",
                    program.program_id
                )));
            }
            checks.bounded_market_checks += 1;
            for amount in [
                program.cash_balance(ResourceSource::Operating)?,
                program.cash_balance(ResourceSource::Institutional)?,
                program.cash_balance(ResourceSource::Collective)?,
                institutional_liability,
                collective_liability,
            ] {
                if amount < 0 {
                    return Err(FinancialSoakError::Invariant(format!(
                        "{} has negative financial arithmetic",
                        program.program_id
                    )));
                }
                checks.nonnegative_checks += 1;
            }
            let unique_events = program
                .ledger
                .entries
                .iter()
                .map(|entry| &entry.event_key)
                .collect::<BTreeSet<_>>();
            if unique_events.len() != program.ledger.entries.len() {
                return Err(FinancialSoakError::Invariant(format!(
                    "{} contains duplicate ledger events",
                    program.program_id
                )));
            }
            checks.duplicate_event_checks += 1;
        }
        for agreement in state.agreements.values() {
            match agreement.status {
                AgreementStatus::Active => active_agreements += 1,
                AgreementStatus::Released => released_agreements += 1,
                _ => {}
            }
        }
    }
    if audited_programs != config.programs {
        return Err(FinancialSoakError::Invariant(format!(
            "checkpoint audited {audited_programs} programs, expected {}",
            config.programs
        )));
    }
    if total_cash_cents > opening_universe_cash || total_cash_cents > previous_universe_cash {
        return Err(FinancialSoakError::Invariant(format!(
            "universe cash inflated in {season}: {total_cash_cents} > previous {previous_universe_cash}"
        )));
    }
    Ok(FinancialAnnualCheckpoint {
        season,
        total_cash_cents,
        total_liability_cents,
        total_endorsement_potential_cents,
        total_unused_endorsement_opportunity_cents,
        active_agreements,
        released_agreements,
        cumulative_buyouts: counts.buyouts_paid,
        digest: hasher.finalize().to_hex().to_string(),
    })
}

fn build_tier_distributions(
    pods: &[EconomyState],
    opening: &BTreeMap<String, OpeningProgram>,
) -> Result<Vec<FinancialTierDistribution>, FinancialSoakError> {
    let mut tiers = (0_u8..5)
        .map(|tier| {
            (
                tier,
                FinancialTierDistribution {
                    tier,
                    programs: 0,
                    opening_cash_cents: 0,
                    final_cash_cents: 0,
                    opening_endorsement_potential_cents: 0,
                    final_endorsement_potential_cents: 0,
                    final_liability_cents: 0,
                    signed_agreements: 0,
                },
            )
        })
        .collect::<BTreeMap<_, _>>();
    for state in pods {
        for program in state.programs.values() {
            let initial = &opening[&program.program_id];
            let summary = tiers
                .get_mut(&initial.tier)
                .expect("all program tiers are initialized");
            summary.programs = summary
                .programs
                .checked_add(1)
                .ok_or_else(|| FinancialSoakError::Invariant("tier count overflow".to_owned()))?;
            summary.opening_cash_cents = checked_add(summary.opening_cash_cents, initial.cash)?;
            summary.final_cash_cents = checked_add(summary.final_cash_cents, total_cash(program)?)?;
            summary.opening_endorsement_potential_cents = checked_add(
                summary.opening_endorsement_potential_cents,
                initial.endorsement_potential,
            )?;
            summary.final_endorsement_potential_cents = checked_add(
                summary.final_endorsement_potential_cents,
                program.endorsement_market.current_annual_potential,
            )?;
            summary.final_liability_cents = checked_add(
                summary.final_liability_cents,
                checked_add(
                    program.liability_balance(ResourceSource::Institutional)?,
                    program.liability_balance(ResourceSource::Collective)?,
                )?,
            )?;
            summary.signed_agreements += u64::try_from(
                state
                    .agreements
                    .values()
                    .filter(|agreement| agreement.program_id == program.program_id)
                    .count(),
            )
            .map_err(|_| FinancialSoakError::Invariant("agreement count overflow".to_owned()))?;
        }
    }
    let distributions = tiers.into_values().collect::<Vec<_>>();
    if distributions.iter().any(|summary| {
        summary.final_cash_cents > summary.opening_cash_cents
            || summary.final_endorsement_potential_cents
                > summary
                    .opening_endorsement_potential_cents
                    .saturating_mul(2)
    }) || distributions.windows(2).any(|window| {
        window[0].opening_cash_cents >= window[1].opening_cash_cents
            || window[0].final_cash_cents >= window[1].final_cash_cents
            || window[0].opening_endorsement_potential_cents
                >= window[1].opening_endorsement_potential_cents
            || window[0].final_endorsement_potential_cents
                >= window[1].final_endorsement_potential_cents
    }) {
        return Err(FinancialSoakError::Invariant(
            "tier ordering collapsed or a tier inflated beyond its cash/market bound".to_owned(),
        ));
    }
    Ok(distributions)
}

fn reconcile_counts_with_authority(
    pods: &[EconomyState],
    counts: &FinancialEventCounts,
    checks: &mut InvariantChecks,
) -> Result<(), FinancialSoakError> {
    let programs = pods
        .iter()
        .flat_map(|state| state.programs.values())
        .collect::<Vec<_>>();
    let agreements = pods
        .iter()
        .flat_map(|state| state.agreements.values())
        .collect::<Vec<_>>();
    let ledger_entries = programs
        .iter()
        .flat_map(|program| program.ledger.entries.iter())
        .collect::<Vec<_>>();
    let agreement_count = count_u64(agreements.iter().copied())?;
    if agreement_count != counts.agreements_signed {
        return Err(count_reconciliation_error(
            "agreements",
            agreement_count,
            counts.agreements_signed,
        ));
    }
    checks.journal_fact_reconciliations += 1;

    let agreement_sign_entries = count_u64(
        ledger_entries
            .iter()
            .copied()
            .filter(|entry| entry.id.starts_with("agreement-sign:")),
    )?;
    if agreement_sign_entries != counts.agreements_signed {
        return Err(count_reconciliation_error(
            "agreement-sign journal entries",
            agreement_sign_entries,
            counts.agreements_signed,
        ));
    }
    checks.journal_fact_reconciliations += 1;

    let paid_years = agreements.iter().try_fold(0_u64, |total, agreement| {
        total
            .checked_add(
                u64::try_from(agreement.paid_year_indices.len()).map_err(|_| {
                    FinancialSoakError::Invariant("paid-year count overflow".to_owned())
                })?,
            )
            .ok_or_else(|| FinancialSoakError::Invariant("paid-year count overflow".to_owned()))
    })?;
    let payment_entries = count_u64(
        ledger_entries
            .iter()
            .copied()
            .filter(|entry| entry.id.starts_with("agreement-pay:")),
    )?;
    if paid_years != counts.guarantees_paid || payment_entries != counts.guarantees_paid {
        return Err(FinancialSoakError::Invariant(format!(
            "guarantee count does not reconcile: paid years {paid_years}, journal entries {payment_entries}, reported {}",
            counts.guarantees_paid
        )));
    }
    checks.journal_fact_reconciliations += 1;

    let transferred = count_u64(
        agreements
            .iter()
            .copied()
            .filter(|agreement| agreement.status == AgreementStatus::Transferred),
    )?;
    if transferred != counts.transfers_completed {
        return Err(count_reconciliation_error(
            "transferred agreements",
            transferred,
            counts.transfers_completed,
        ));
    }
    checks.journal_fact_reconciliations += 1;

    let paid_buyout_entries = count_u64(
        ledger_entries
            .iter()
            .copied()
            .filter(|entry| entry.id.starts_with("buyout-paid:")),
    )?;
    let received_buyout_entries = count_u64(
        ledger_entries
            .iter()
            .copied()
            .filter(|entry| entry.id.starts_with("buyout-received:")),
    )?;
    if paid_buyout_entries != counts.buyouts_paid || received_buyout_entries != counts.buyouts_paid
    {
        return Err(FinancialSoakError::Invariant(format!(
            "buyout count does not reconcile: payer entries {paid_buyout_entries}, recipient entries {received_buyout_entries}, reported {}",
            counts.buyouts_paid
        )));
    }
    checks.journal_fact_reconciliations += 1;

    let released = count_u64(
        agreements
            .iter()
            .copied()
            .filter(|agreement| agreement.status == AgreementStatus::Released),
    )?;
    if released != counts.cuts_with_liability_preserved {
        return Err(count_reconciliation_error(
            "released agreements",
            released,
            counts.cuts_with_liability_preserved,
        ));
    }
    checks.journal_fact_reconciliations += 1;

    let coach_signals = programs.iter().try_fold(0_u64, |total, program| {
        total
            .checked_add(
                u64::try_from(program.transfer_risk_signals.len()).map_err(|_| {
                    FinancialSoakError::Invariant("coach-signal count overflow".to_owned())
                })?,
            )
            .ok_or_else(|| FinancialSoakError::Invariant("coach-signal count overflow".to_owned()))
    })?;
    if coach_signals != counts.coach_change_signals
        || counts.coach_departures != counts.coach_change_signals
    {
        return Err(FinancialSoakError::Invariant(format!(
            "coach event count does not reconcile: signals {coach_signals}, departures {}, reported signals {}",
            counts.coach_departures, counts.coach_change_signals
        )));
    }
    checks.journal_fact_reconciliations += 1;

    let endorsement_deals = programs.iter().try_fold(0_u64, |total, program| {
        total
            .checked_add(
                u64::try_from(program.endorsement_market.signed_deals.len()).map_err(|_| {
                    FinancialSoakError::Invariant("endorsement count overflow".to_owned())
                })?,
            )
            .ok_or_else(|| FinancialSoakError::Invariant("endorsement count overflow".to_owned()))
    })?;
    if endorsement_deals != counts.endorsement_deals_signed {
        return Err(count_reconciliation_error(
            "signed endorsement deals",
            endorsement_deals,
            counts.endorsement_deals_signed,
        ));
    }
    checks.journal_fact_reconciliations += 1;

    let ai_agreements = count_u64(
        agreements
            .iter()
            .copied()
            .filter(|agreement| is_ai_agreement_id(&agreement.id, &agreement.program_id)),
    )?;
    if ai_agreements != counts.ai_financial_actions_translated {
        return Err(count_reconciliation_error(
            "AI-translated agreements",
            ai_agreements,
            counts.ai_financial_actions_translated,
        ));
    }
    checks.journal_fact_reconciliations += 1;
    Ok(())
}

fn build_program_authority_digests(
    pods: &[EconomyState],
) -> Result<BTreeMap<String, String>, FinancialSoakError> {
    let mut digests = BTreeMap::new();
    for state in pods {
        for program in state.programs.values() {
            let owned_agreements = state
                .agreements
                .values()
                .filter(|agreement| agreement.program_id == program.program_id)
                .collect::<Vec<_>>();
            let bytes = serde_json::to_vec(&(
                "cbb-game/as20-program-authority/v1",
                program,
                owned_agreements,
            ))?;
            let digest = blake3::hash(&bytes).to_hex().to_string();
            if digests.insert(program.program_id.clone(), digest).is_some() {
                return Err(FinancialSoakError::Invariant(format!(
                    "duplicate program authority projection for {}",
                    program.program_id
                )));
            }
        }
    }
    Ok(digests)
}

fn simulation_digest(
    pods: &[EconomyState],
    counts: &FinancialEventCounts,
    annual: &[FinancialAnnualCheckpoint],
    tiers: &[FinancialTierDistribution],
    scenario_observations: &FinancialScenarioObservations,
    program_authority_digests: &BTreeMap<String, String>,
) -> Result<(Vec<u8>, String), FinancialSoakError> {
    let state_digests = pods
        .iter()
        .map(EconomyState::authoritative_digest)
        .collect::<Result<Vec<_>, _>>()?;
    let normalized_annual = annual
        .iter()
        .map(|checkpoint| {
            (
                checkpoint.season,
                checkpoint.total_cash_cents,
                checkpoint.total_liability_cents,
                checkpoint.total_endorsement_potential_cents,
                checkpoint.total_unused_endorsement_opportunity_cents,
                checkpoint.active_agreements,
                checkpoint.released_agreements,
                checkpoint.cumulative_buyouts,
                &checkpoint.digest,
            )
        })
        .collect::<Vec<_>>();
    let bytes = serde_json::to_vec(&(
        "cbb-game/as20-financial-soak/v1",
        state_digests,
        counts,
        normalized_annual,
        tiers,
        scenario_observations,
        program_authority_digests,
    ))?;
    let digest = blake3::hash(&bytes).to_hex().to_string();
    Ok((bytes, digest))
}

fn invariant(id: &str, passed: bool, checks: u64, detail: &str) -> FinancialInvariant {
    FinancialInvariant {
        id: id.to_owned(),
        passed,
        checks,
        detail: detail.to_owned(),
    }
}

fn deterministic_drivers(seed: u64, program_index: u16, season: u16) -> EndorsementDrivers {
    EndorsementDrivers {
        fan_engagement: 350 + score(seed, program_index, season, 11) % 601,
        exposure: 300 + score(seed, program_index, season, 12) % 651,
        recent_success: 250 + score(seed, program_index, season, 13) % 701,
        marketing_quality: 350 + score(seed, program_index, season, 14) % 551,
        reputation: 300 + u16::from(tier(program_index)) * 140,
        star_power: 200 + score(seed, program_index, season, 15) % 751,
    }
}

fn score(seed: u64, program_index: u16, season: u16, stream: u64) -> u16 {
    let mixed = mix64(seed ^ (u64::from(program_index) << 32) ^ (u64::from(season) << 8) ^ stream);
    u16::try_from(mixed % 1_000).unwrap_or(0)
}

fn mix64(mut value: u64) -> u64 {
    value ^= value >> 30;
    value = value.wrapping_mul(0xbf58_476d_1ce4_e5b9);
    value ^= value >> 27;
    value = value.wrapping_mul(0x94d0_49bb_1331_11eb);
    value ^ (value >> 31)
}

fn program_id(program_index: u16) -> String {
    format!("program-{program_index:03}")
}

fn parse_program_index(program_id: &str) -> Result<u16, FinancialSoakError> {
    program_id
        .strip_prefix("program-")
        .ok_or_else(|| FinancialSoakError::Invariant(format!("invalid program id {program_id}")))?
        .parse()
        .map_err(|_| FinancialSoakError::Invariant(format!("invalid program id {program_id}")))
}

fn tier(program_index: u16) -> u8 {
    u8::try_from(program_index % 5).unwrap_or(0)
}

fn dollars(amount: Money) -> Result<Money, FinancialSoakError> {
    amount
        .checked_mul(CENTS_PER_DOLLAR)
        .ok_or_else(|| FinancialSoakError::Invariant("dollar conversion overflow".to_owned()))
}

fn total_cash(program: &ProgramFinance) -> Result<Money, EconomyError> {
    [
        ResourceSource::Operating,
        ResourceSource::Institutional,
        ResourceSource::Collective,
    ]
    .into_iter()
    .try_fold(0_i64, |total, source| {
        total
            .checked_add(program.cash_balance(source)?)
            .ok_or(EconomyError::MoneyOverflow)
    })
}

fn cash_snapshot(state: &EconomyState, program_id: &str) -> Result<[Money; 3], FinancialSoakError> {
    let program = &state.programs[program_id];
    Ok([
        program.cash_balance(ResourceSource::Operating)?,
        program.cash_balance(ResourceSource::Institutional)?,
        program.cash_balance(ResourceSource::Collective)?,
    ])
}

fn ensure_cash_unchanged(
    state: &EconomyState,
    program_id: &str,
    before: [Money; 3],
    operation: &str,
) -> Result<(), FinancialSoakError> {
    if cash_snapshot(state, program_id)? != before {
        return Err(FinancialSoakError::Invariant(format!(
            "{operation} incorrectly changed cash for {program_id}"
        )));
    }
    Ok(())
}

fn entry_has_exact_posting(
    entry: &sim_economy::JournalEntry,
    account_id: &str,
    side: sim_economy::PostingSide,
    amount: Money,
) -> bool {
    entry.postings.iter().any(|posting| {
        posting.account_id == account_id && posting.side == side && posting.amount == amount
    })
}

fn entry_has_exact_cash_posting(
    entry: &sim_economy::JournalEntry,
    side: sim_economy::PostingSide,
    amount: Money,
) -> bool {
    entry.postings.iter().any(|posting| {
        posting.account_id.starts_with("cash:") && posting.side == side && posting.amount == amount
    })
}

fn is_ai_agreement_id(agreement_id: &str, program_id: &str) -> bool {
    ["retention", "acquisition"].into_iter().any(|purpose| {
        agreement_id
            .strip_prefix(&format!("{program_id}-{purpose}-"))
            .is_some_and(|season| season.parse::<u16>().is_ok())
    })
}

fn count_u64<T>(items: impl IntoIterator<Item = T>) -> Result<u64, FinancialSoakError> {
    items.into_iter().try_fold(0_u64, |count, _| {
        count
            .checked_add(1)
            .ok_or_else(|| FinancialSoakError::Invariant("fact count overflow".to_owned()))
    })
}

fn count_reconciliation_error(fact: &str, authoritative: u64, reported: u64) -> FinancialSoakError {
    FinancialSoakError::Invariant(format!(
        "{fact} count does not reconcile: authoritative {authoritative}, reported {reported}"
    ))
}

fn checked_artifact_sum(
    values: impl IntoIterator<Item = Money>,
) -> Result<Money, FinancialSoakError> {
    values.into_iter().try_fold(0_i64, |total, value| {
        total.checked_add(value).ok_or_else(|| {
            FinancialSoakError::InvalidArtifact("artifact money sum overflow".to_owned())
        })
    })
}

fn is_digest(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn checked_add(left: Money, right: Money) -> Result<Money, FinancialSoakError> {
    left.checked_add(right)
        .ok_or_else(|| FinancialSoakError::Invariant("money sum overflow".to_owned()))
}
