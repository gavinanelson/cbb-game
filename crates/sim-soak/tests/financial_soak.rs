use sim_soak::{
    FINANCIAL_SOAK_FORMAT_VERSION, FinancialSoakConfig, FinancialSoakReport, run_financial_soak,
};

#[test]
fn as20_full_universe_financial_soak_passes_and_replays() {
    let report = run_financial_soak(FinancialSoakConfig::default()).expect("financial soak");

    assert!(report.passed());
    assert_eq!(report.config.programs, 364);
    assert_eq!(report.config.seasons, 12);
    assert_eq!(report.annual_checkpoints.len(), 12);
    assert_eq!(report.tier_distributions.len(), 5);
    assert_eq!(report.primary_digest, report.same_seed_replay_digest);
    assert_eq!(report.format_version, FINANCIAL_SOAK_FORMAT_VERSION);
    assert_eq!(report.program_authority_digests.len(), 364);
    report.validate_artifact().expect("valid evidence artifact");
    assert_eq!(
        report.counts.program_season_checkpoints,
        u64::from(report.config.programs) * u64::from(report.config.seasons)
    );
    assert!(report.counts.ai_plans_validated >= 4_368);
    assert!(report.counts.agreements_signed > 4_368);
    assert!(report.counts.transfers_completed > 0);
    assert!(report.counts.buyouts_paid > 0);
    assert!(report.counts.cuts_with_liability_preserved > 0);
    assert!(report.counts.coach_change_signals > 0);
    assert!(report.invariants.iter().all(|invariant| invariant.passed));

    let bytes = report.to_json().expect("serialize evidence");
    assert_eq!(
        FinancialSoakReport::from_json(&bytes)
            .expect("read intact evidence")
            .primary_digest,
        report.primary_digest
    );
    assert!(
        FinancialSoakReport::from_json(&bytes[..bytes.len() / 2]).is_err(),
        "truncated evidence must fail"
    );

    for (field, replacement) in [
        (
            "formatVersion",
            serde_json::json!(FINANCIAL_SOAK_FORMAT_VERSION + 1),
        ),
        (
            "programSeasonCheckpoints",
            serde_json::json!(report.counts.program_season_checkpoints + 1),
        ),
    ] {
        let mut tampered: serde_json::Value =
            serde_json::from_slice(&bytes).expect("JSON evidence");
        if field == "formatVersion" {
            tampered[field] = replacement;
        } else {
            tampered["counts"][field] = replacement;
        }
        let tampered = serde_json::to_vec(&tampered).expect("tampered JSON");
        assert!(
            FinancialSoakReport::from_json(&tampered).is_err(),
            "{field} drift must fail validation"
        );
    }

    let mut tampered: serde_json::Value = serde_json::from_slice(&bytes).expect("JSON evidence");
    tampered["unsupportedDynamics"][0] = serde_json::json!("silently altered limitation");
    assert!(
        FinancialSoakReport::from_json(&serde_json::to_vec(&tampered).expect("tampered JSON"))
            .is_err(),
        "content tampering must fail the integrity digest"
    );
}

#[test]
fn as20_config_rejects_partial_universe_or_short_horizon() {
    let partial = FinancialSoakConfig {
        programs: 20,
        ..FinancialSoakConfig::default()
    };
    assert!(run_financial_soak(partial).is_err());

    let short = FinancialSoakConfig {
        seasons: 9,
        ..FinancialSoakConfig::default()
    };
    assert!(run_financial_soak(short).is_err());

    let overflow = FinancialSoakConfig {
        start_season: u16::MAX - 10,
        ..FinancialSoakConfig::default()
    };
    assert!(run_financial_soak(overflow).is_err());
}

#[test]
#[ignore = "nightly extended financial evidence run"]
fn twenty_season_full_universe_financial_soak() {
    let report = run_financial_soak(FinancialSoakConfig {
        seasons: 20,
        ..FinancialSoakConfig::default()
    })
    .expect("extended financial soak");
    assert!(report.passed());
    assert_eq!(report.config.programs, 364);
    assert_eq!(report.config.seasons, 20);
    assert_eq!(report.program_authority_digests.len(), 364);
    assert!(
        report
            .unsupported_dynamics
            .iter()
            .any(|limitation| limitation.contains("always-solvent survivor path"))
    );
}
