use sim_soak::{
    CAREERS_SOAK_FORMAT_VERSION, CareersSoakConfig, CareersSoakReport, run_careers_soak,
};

#[test]
#[ignore = "release-only full-universe Careers evidence run"]
fn full_universe_careers_calibration_replays_and_reconciles() {
    let report = run_careers_soak(CareersSoakConfig {
        seasons: 2,
        ..CareersSoakConfig::default()
    })
    .expect("careers evidence");

    assert!(report.passed());
    assert_eq!(report.format_version, CAREERS_SOAK_FORMAT_VERSION);
    assert_eq!(report.config.programs, 364);
    assert_eq!(report.config.players_per_run, 4_732);
    assert_eq!(report.measurements.authority_runs, 4);
    assert_eq!(report.measurements.player_states_initialized, 18_928);
    assert_eq!(report.primary_digest, report.replay_digest);
    assert!(report.invariants.values().all(|passed| *passed));
    assert!(report.measurements.portal_returns > 0);
    assert!(report.measurements.transfer_enrollments > 0);
    assert!(report.measurements.drafted_players > 0);
    assert!(report.measurements.undrafted_players > 0);
    assert!(!report.execution.release_target);
    report.validate_artifact().expect("valid artifact");

    let bytes = report.to_json().expect("report bytes");
    let restored = CareersSoakReport::from_json(&bytes).expect("restored");
    restored.validate_artifact().expect("restored artifact");

    let mut tampered: serde_json::Value = serde_json::from_slice(&bytes).expect("JSON");
    tampered["measurements"]["portal_returns"] =
        serde_json::json!(report.measurements.portal_returns + 1);
    let tampered: CareersSoakReport =
        serde_json::from_value(tampered).expect("structurally valid tamper");
    assert!(tampered.validate_artifact().is_err());
}

#[test]
fn careers_evidence_rejects_a_single_season_profile() {
    assert!(
        run_careers_soak(CareersSoakConfig {
            seasons: 1,
            ..CareersSoakConfig::default()
        })
        .is_err()
    );
}

#[test]
fn careers_evidence_rejects_partial_overflowing_or_relabelled_profiles() {
    assert!(
        run_careers_soak(CareersSoakConfig {
            programs: 20,
            ..CareersSoakConfig::default()
        })
        .is_err()
    );
    assert!(
        run_careers_soak(CareersSoakConfig {
            start_season: u16::MAX,
            seasons: 2,
            ..CareersSoakConfig::default()
        })
        .is_err()
    );
    assert!(
        run_careers_soak(CareersSoakConfig {
            authority_modes: vec!["program".to_owned(), "program".to_owned()],
            ..CareersSoakConfig::default()
        })
        .is_err()
    );
}

#[test]
fn canonical_careers_artifact_rejects_truncation_reordering_count_and_metadata_tampering() {
    // Exercise the reader without requiring a local release calibration run.
    let bytes = include_bytes!("fixtures/careers-balance-v2.json");
    let report = CareersSoakReport::from_json(bytes).expect("strict canonical artifact");
    assert_eq!(report.format_version, CAREERS_SOAK_FORMAT_VERSION);

    assert!(
        CareersSoakReport::from_json(&bytes[..bytes.len() / 2]).is_err(),
        "truncated evidence must fail"
    );

    let mut reordered = report.clone();
    reordered.runs.swap(0, 1);
    assert!(reordered.validate_artifact().is_err());

    let mut aggregate_drift = report.clone();
    aggregate_drift.measurements.portal_returns += 1;
    assert!(aggregate_drift.validate_artifact().is_err());

    let mut run_drift = report.clone();
    run_drift.runs[0].measurements.player_history_records += 1;
    assert!(run_drift.validate_artifact().is_err());

    let mut missing_invariant = report.clone();
    missing_invariant
        .invariants
        .remove("causal-history-recorded");
    assert!(missing_invariant.validate_artifact().is_err());

    let mut digest_drift = report.clone();
    let changed = if report.primary_digest.starts_with('0') {
        "1"
    } else {
        "0"
    };
    digest_drift.primary_digest.replace_range(..1, changed);
    assert!(digest_drift.validate_artifact().is_err());

    let mut unknown_field: serde_json::Value = serde_json::from_slice(bytes).expect("JSON");
    unknown_field["forgedVerification"] = serde_json::json!(true);
    assert!(
        CareersSoakReport::from_json(
            &serde_json::to_vec(&unknown_field).expect("tampered evidence")
        )
        .is_err()
    );
}
