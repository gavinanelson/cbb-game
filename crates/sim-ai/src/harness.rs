use std::collections::BTreeMap;

use crate::AI_SCHEMA_VERSION;
use crate::engine::{AiError, StrategicAiPlanner, plan_digest};
use crate::fixtures::synthetic_program_snapshot;
use crate::models::{AiRecommendedAction, StrategyIdentity, SyntheticSoakReport};

pub fn run_synthetic_soak(
    seed: u64,
    seasons: u16,
    programs_per_season: u16,
) -> Result<SyntheticSoakReport, AiError> {
    if seasons < 10 {
        return Err(AiError::InvalidSnapshot(
            "synthetic milestone soak requires at least ten seasons".to_owned(),
        ));
    }
    if programs_per_season < 10 {
        return Err(AiError::InvalidSnapshot(
            "synthetic milestone soak requires at least ten programs per season".to_owned(),
        ));
    }
    let mut report = SyntheticSoakReport {
        schema_version: AI_SCHEMA_VERSION,
        seasons,
        programs_per_season,
        plans_validated: 0,
        solvent_plans: 0,
        champions: BTreeMap::new(),
        strategies: BTreeMap::new(),
        recruiting_offers: 0,
        retention_priorities: 0,
        portal_offers: 0,
        exploit_violations: Vec::new(),
        fixture_scope: "Synthetic versioned AI-boundary fixtures only; this is not a full-universe season simulation, persistence soak, ledger reconciliation, or game-engine balance claim.".to_owned(),
        digest: String::new(),
    };

    for season_offset in 0..seasons {
        let season = 2026_u16.saturating_add(season_offset);
        let mut champion: Option<(String, i32)> = None;
        for program_index in 0..programs_per_season {
            let fixture_seed = seed
                .wrapping_add(u64::from(season_offset).wrapping_mul(10_007))
                .wrapping_add(u64::from(program_index).wrapping_mul(101));
            let snapshot = synthetic_program_snapshot(fixture_seed, season, program_index);
            let planner = StrategicAiPlanner::new(
                seed.wrapping_add(u64::from(program_index)),
                "synthetic-soak/v1",
            )?;
            let plan = planner.plan(&snapshot)?;
            let digest = plan_digest(&plan)?;
            if digest.len() != 64 || !plan.validation.valid {
                report.exploit_violations.push(format!(
                    "invalid plan digest or validation for {}",
                    snapshot.program_id
                ));
            }
            if plan.strategy.priority_needs.is_empty()
                || !plan.recommendations.iter().any(|recommendation| {
                    matches!(
                        recommendation.action,
                        AiRecommendedAction::SetRotation { .. }
                    )
                })
            {
                report.exploit_violations.push(format!(
                    "plan for {} lacked a roster need or legal rotation",
                    snapshot.program_id
                ));
            }
            report.plans_validated = report.plans_validated.saturating_add(1);
            if plan.validation.account_usage.iter().all(|usage| {
                usage
                    .planned_commitment_cents
                    .checked_add(usage.planned_reserve_cents)
                    .is_some_and(|total| total <= usage.available_uncommitted_cents)
            }) {
                report.solvent_plans = report.solvent_plans.saturating_add(1);
            }
            *report.strategies.entry(plan.strategy.identity).or_default() += 1;
            for recommendation in &plan.recommendations {
                match recommendation.action {
                    AiRecommendedAction::RecommendRecruitingOffer { .. } => {
                        report.recruiting_offers = report.recruiting_offers.saturating_add(1);
                    }
                    AiRecommendedAction::PrioritizeRetention { .. } => {
                        report.retention_priorities = report.retention_priorities.saturating_add(1);
                    }
                    AiRecommendedAction::RecommendPortalOffer { .. } => {
                        report.portal_offers = report.portal_offers.saturating_add(1);
                    }
                    _ => {}
                }
            }
            let strategy_bonus = match plan.strategy.identity {
                StrategyIdentity::ContendNow => 400,
                StrategyIdentity::DevelopAndRetain => 250,
                StrategyIdentity::MarketOpportunist => 200,
                StrategyIdentity::SustainableGrowth => 100,
                StrategyIdentity::RosterRebuild => 0,
            };
            let contender_score = i32::from(snapshot.outlook.projected_returning_talent) * 3
                + i32::from(snapshot.outlook.prestige)
                + i32::from(snapshot.outlook.momentum)
                + strategy_bonus
                + i32::from(soak_roll(seed, season, &snapshot.program_id, 2_500));
            if champion
                .as_ref()
                .is_none_or(|(_, current_score)| contender_score > *current_score)
            {
                champion = Some((snapshot.program_id, contender_score));
            }
        }
        if let Some((champion_id, _)) = champion {
            *report.champions.entry(champion_id).or_default() += 1;
        }
    }

    let expected_plans = u32::from(seasons).saturating_mul(u32::from(programs_per_season));
    if report.plans_validated != expected_plans || report.solvent_plans != expected_plans {
        report
            .exploit_violations
            .push("not every synthetic plan remained valid and solvent".to_owned());
    }
    if report.strategies.len() < 4 {
        report
            .exploit_violations
            .push("synthetic strategies did not remain varied".to_owned());
    }
    if report
        .strategies
        .values()
        .max()
        .copied()
        .is_some_and(|count| count.saturating_mul(100) > expected_plans.saturating_mul(70))
    {
        report
            .exploit_violations
            .push("one strategy dominated more than 70% of synthetic plans".to_owned());
    }
    if report.champions.len() < 3 {
        report
            .exploit_violations
            .push("synthetic champions lacked variety".to_owned());
    }
    if report
        .champions
        .values()
        .max()
        .copied()
        .is_some_and(|titles| u32::from(titles).saturating_mul(100) > u32::from(seasons) * 60)
    {
        report
            .exploit_violations
            .push("one synthetic champion won more than 60% of seasons".to_owned());
    }
    if report.recruiting_offers < expected_plans / 2
        || report.recruiting_offers > expected_plans.saturating_mul(3)
        || report.retention_priorities < expected_plans / 2
        || report.retention_priorities > expected_plans.saturating_mul(3)
        || report.portal_offers < expected_plans / 4
        || report.portal_offers > expected_plans
    {
        report.exploit_violations.push(
            "synthetic recruiting, retention, or portal activity left the declared plausibility bands"
                .to_owned(),
        );
    }
    let mut digest_source = report.clone();
    digest_source.digest.clear();
    let bytes = serde_json::to_vec(&digest_source)
        .map_err(|error| AiError::Serialization(error.to_string()))?;
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/ai-synthetic-soak/v1\0");
    hasher.update(&bytes);
    report.digest = hasher.finalize().to_hex().to_string();
    Ok(report)
}

fn soak_roll(seed: u64, season: u16, program_id: &str, upper: u16) -> u16 {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"cbb-game/ai-soak-roll/v1\0");
    hasher.update(&seed.to_le_bytes());
    hasher.update(&season.to_le_bytes());
    hasher.update(program_id.as_bytes());
    let bytes = hasher.finalize();
    u16::from_le_bytes([bytes.as_bytes()[0], bytes.as_bytes()[1]]) % upper
}
