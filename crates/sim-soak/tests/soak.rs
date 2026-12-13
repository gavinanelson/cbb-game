use std::fs;

use sim_postseason::{FactKind, HistoricalEntity};
use sim_soak::{CheckOutcome, SoakConfig, reconstruct_history_chain, run_soak};

#[test]
fn two_year_full_scale_smoke_emits_honest_evidence() {
    let artifacts = tempfile::tempdir().expect("temporary artifact root");
    let report = run_soak(SoakConfig::smoke(), artifacts.path(), |_| {}).expect("two-year smoke");

    assert_eq!(report.years.len(), 2);
    assert!(report.years.iter().all(|year| year.programs == 364));
    assert!(
        report
            .years
            .iter()
            .all(|year| year.regular_season_games_simulated == year.scheduled_games)
    );
    assert!(!report.has_failed_checks());
    assert!(report.checks.iter().any(|check| {
        check.id == "gap.complete-domain-orchestration" && check.outcome == CheckOutcome::Skipped
    }));
    assert!(report.requirements.iter().all(|requirement| {
        requirement.status == "In progress" && !requirement.incomplete_checks.is_empty()
    }));
    let delta_paths = [2026, 2027]
        .map(|year| {
            artifacts
                .path()
                .join(format!("history/history-delta-{year}.json"))
        })
        .to_vec();
    let reconstructed =
        reconstruct_history_chain(&delta_paths, 2).expect("valid ordered history chain");
    assert_eq!(reconstructed.archives.len(), 2);
    for archive in &reconstructed.archives {
        for bid in &archive.selection.automatic_bids {
            let fact = archive
                .facts
                .iter()
                .find(|fact| fact.fact_id == bid.source_fact_id)
                .expect("automatic-bid fact");
            assert_eq!(fact.kind, FactKind::ConferenceChampion);
            assert_eq!(
                fact.subjects,
                [HistoricalEntity::Program(bid.champion_id.clone())]
            );
            assert_eq!(fact.numeric_value, None);
        }
        for bracket in [&archive.national_bracket, &archive.secondary_bracket] {
            let champion = bracket.champion_id.as_ref().expect("tournament champion");
            let champion_facts = archive
                .facts
                .iter()
                .filter(|fact| {
                    fact.kind == FactKind::TournamentChampion
                        && fact.subjects == [HistoricalEntity::Program(champion.clone())]
                        && fact.numeric_value.is_none()
                })
                .count();
            assert_eq!(champion_facts, 1);
        }
    }
    assert!(
        reconstruct_history_chain(&delta_paths[..1], 2).is_err(),
        "a missing delta must be rejected"
    );
    let mut reordered = delta_paths.clone();
    reordered.reverse();
    assert!(
        reconstruct_history_chain(&reordered, 2).is_err(),
        "reordered deltas must be rejected"
    );
    let tampered_path = artifacts.path().join("history/tampered-delta.json");
    let mut tampered: serde_json::Value =
        serde_json::from_slice(&fs::read(&delta_paths[1]).expect("read second delta"))
            .expect("parse second delta");
    tampered["resultingHistoryDigest"] = serde_json::Value::String("0".repeat(64));
    fs::write(
        &tampered_path,
        serde_json::to_vec(&tampered).expect("serialize tampered delta"),
    )
    .expect("write tampered delta");
    assert!(
        reconstruct_history_chain(&[delta_paths[0].clone(), tampered_path], 2).is_err(),
        "tampered delta must be rejected"
    );
    assert!(
        artifacts
            .path()
            .join("history/history-final.json")
            .is_file()
    );
    assert!(
        !artifacts.path().join("history/history-2026.json").exists(),
        "redundant cumulative annual history must not be emitted"
    );
    let paths = report.write_to(artifacts.path()).expect("write reports");
    assert!(paths.iter().all(|path| path.is_file()));
}

#[test]
fn simulation_evidence_digest_is_repeatable_across_artifact_roots() {
    let first_root = tempfile::tempdir().expect("first artifact root");
    let second_root = tempfile::tempdir().expect("second artifact root");
    let config = SoakConfig {
        years: 1,
        ..SoakConfig::smoke()
    };
    let first = run_soak(config.clone(), first_root.path(), |_| {}).expect("first run");
    let second = run_soak(config, second_root.path(), |_| {}).expect("second run");

    assert_eq!(
        first.deterministic_simulation_digest,
        second.deterministic_simulation_digest
    );
    assert_eq!(
        first
            .years
            .iter()
            .map(|year| (&year.season_digest, &year.archive_digest))
            .collect::<Vec<_>>(),
        second
            .years
            .iter()
            .map(|year| (&year.season_digest, &year.archive_digest))
            .collect::<Vec<_>>()
    );
}

#[test]
#[ignore = "nightly full-scale 30-year evidence run"]
fn thirty_year_full_scale_soak() {
    let artifacts = tempfile::tempdir().expect("temporary artifact root");
    let report = run_soak(SoakConfig::nightly(), artifacts.path(), |_| {}).expect("30-year soak");

    assert_eq!(report.years.len(), 30);
    assert!(!report.has_failed_checks());
    assert!(
        report
            .requirements
            .iter()
            .all(|requirement| requirement.status == "In progress")
    );
}
