use sim_soak::{ProductionStrategySoakConfig, run_production_strategy_soak};

#[test]
fn production_strategy_config_requires_full_world_and_long_horizon() {
    assert!(
        run_production_strategy_soak(ProductionStrategySoakConfig {
            seasons: 9,
            ..ProductionStrategySoakConfig::default()
        })
        .is_err()
    );
    assert!(
        run_production_strategy_soak(ProductionStrategySoakConfig {
            programs: 363,
            ..ProductionStrategySoakConfig::default()
        })
        .is_err()
    );
}

#[test]
#[ignore = "bounded full-production-world M12 observation gate"]
fn twelve_season_production_strategy_gate_replays_exactly() {
    let report = run_production_strategy_soak(ProductionStrategySoakConfig::default())
        .expect("production strategy report");
    let expected_plans = u32::from(report.config.programs) * u32::from(report.config.seasons);
    assert_eq!(report.plans_observed, expected_plans);
    assert_eq!(report.valid_plans, expected_plans);
    assert_eq!(report.solvent_plans, expected_plans);
    assert_eq!(report.primary_digest, report.replay_digest);
    assert_eq!(
        usize::from(report.unique_champion_count),
        report.champions.len()
    );
    assert_eq!(
        report
            .champions
            .values()
            .map(|titles| u32::from(*titles))
            .sum::<u32>(),
        u32::from(report.config.seasons)
    );
    assert_eq!(
        report.strategies.values().copied().sum::<u32>(),
        expected_plans
    );
    assert_eq!(
        report
            .recruiting_offers_per_plan
            .values()
            .copied()
            .sum::<u32>(),
        expected_plans
    );
    assert_eq!(
        report
            .retention_priorities_per_plan
            .values()
            .copied()
            .sum::<u32>(),
        expected_plans
    );
    assert_eq!(
        report.portal_offers_per_plan.values().copied().sum::<u32>(),
        expected_plans
    );
    assert_eq!(
        report
            .rotation_depth_per_plan
            .values()
            .copied()
            .sum::<u32>(),
        expected_plans
    );
    assert_eq!(
        report.planned_commitment_cents.samples,
        u64::from(expected_plans)
    );
    assert_eq!(
        report.planned_reserve_cents.samples,
        u64::from(expected_plans)
    );
    assert!(report.peak_memory_proxy_bytes > 0);
    assert!(
        report
            .limitations
            .iter()
            .any(|limitation| limitation.contains("not pass thresholds"))
    );
    report.validate_artifact().expect("valid artifact");

    let mut tampered = report.clone();
    tampered.unique_champion_count = tampered.unique_champion_count.saturating_add(1);
    assert!(
        tampered.validate_artifact().is_err(),
        "champion-count drift must fail artifact validation"
    );

    let mut tampered = report;
    *tampered.recruiting_offers_per_plan.entry(99).or_default() += 1;
    assert!(
        tampered.validate_artifact().is_err(),
        "histogram drift must fail artifact validation"
    );
}
