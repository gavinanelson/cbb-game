import assert from "node:assert/strict";
import { test } from "node:test";

import {
  evidenceIntegrityDigest,
  validatePerformanceEvidence
} from "./performance-evidence.mjs";

test("performance evidence validator accepts an honest smoke record", () => {
  const evidence = fixture();
  evidence.integrityDigest = evidenceIntegrityDigest(evidence);
  assert.equal(validatePerformanceEvidence(evidence, "smoke"), evidence);
});

test("performance evidence validator rejects a false release claim", () => {
  const evidence = fixture();
  evidence.scope.releaseGateEligible = true;
  evidence.integrityDigest = evidenceIntegrityDigest(evidence);
  assert.throws(
    () => validatePerformanceEvidence(evidence, "smoke"),
    /release-gate eligible/
  );
});

test("performance evidence validator rejects per-possession NAPI exports", () => {
  const evidence = fixture();
  evidence.boundary.prohibitedPerPossessionExportFound = true;
  evidence.integrityDigest = evidenceIntegrityDigest(evidence);
  assert.throws(
    () => validatePerformanceEvidence(evidence, "smoke"),
    /per-possession NAPI export/
  );
});

function fixture() {
  const executed = [
    "single_detailed_game",
    "national_game_day",
    "live_game_chunk_and_command",
    "world_day_364_programs",
    "world_week_364_programs",
    "complete_regular_season",
    "persistence_create_and_reopen",
    "persistence_reopen"
  ];
  const skipped = [
    "history_build_30_year_proxy",
    "history_query_30_year_proxy",
    "history_build_100_year_proxy",
    "history_query_100_year_proxy"
  ];
  const workload = (id) => ({
    id,
    label: id,
    coverage: "fixture",
    fixtureCounts:
      id === "complete_regular_season"
        ? { gamesMeasured: 180, gamesRequiredForReference: 5_642 }
        : {},
    timing: {
      unit: "nanoseconds",
      warmups: 1,
      samples: 5,
      rawSamples: [1, 2, 3, 4, 5],
      min: 1,
      median: 3,
      p95: 5,
      max: 5
    },
    memory: {
      processPeakRssBytesAfter: null,
      serializedOutputBytes: 1,
      retainedMemoryProxySeriesBytes: [],
      caveat: "fixture"
    },
    authority: {
      sourceInputDigestBefore: "a".repeat(64),
      sourceInputDigestAfter: "a".repeat(64),
      sourceInputUnchanged: true,
      outputDigest: "b".repeat(64),
      repeatedOutputDigest: "b".repeat(64),
      deterministicRepeatExact: true,
      authoritativeOutputValid: true
    },
    assessment: {
      outcome: "measuredBaseline",
      gate: "fixture",
      threshold:
        id === "national_game_day"
          ? threshold(1_000_000_000)
          : id === "complete_regular_season"
            ? threshold(5_000_000_000)
            : null,
      rationale: "fixture"
    },
    notes: []
  });
  const notRun = (id) => ({
    ...workload(id),
    timing: null,
    authority: {
      sourceInputDigestBefore: "",
      sourceInputDigestAfter: "",
      sourceInputUnchanged: false,
      outputDigest: "",
      repeatedOutputDigest: "",
      deterministicRepeatExact: false,
      authoritativeOutputValid: false
    },
    assessment: {
      outcome: "notRun",
      gate: "optInReferenceWorkload",
      threshold: null,
      rationale: "fixture"
    }
  });
  return {
    schemaVersion: 1,
    evidenceKind: "simulation-performance",
    generatedAt: "unix:0",
    profile: "smoke",
    command: "fixture",
    scope: {
      environmentClass: "local-uncontrolled-development-host",
      referenceProfileAccepted: false,
      releaseGateEligible: false,
      note: "fixture"
    },
    machine: {
      operatingSystem: "fixture",
      architecture: "fixture",
      cpuModel: "fixture",
      logicalCpuCount: 1,
      totalMemoryBytes: null,
      peakRssSource: "fixture"
    },
    toolchain: {
      rustc: "fixture",
      cargo: "fixture",
      packageVersion: "0.1.0",
      gitCommit: "fixture",
      gitWorktreeClean: false,
      buildMode: "release"
    },
    protocol: {
      warmups: 1,
      samples: 5,
      percentileMethod: "fixture",
      clock: "fixture",
      workerCount: 1,
      rawSamplesEmbedded: true
    },
    fixture: {
      seed: 42_026,
      startSeason: 2026,
      generatorVersion: "fixture",
      rngVersion: "fixture",
      rulesetVersion: "fixture",
      simulationVersion: "fixture",
      programCount: 364,
      conferenceCount: 28,
      playerCount: 4_732,
      coachCount: 364,
      scheduledGameCount: 5_642,
      playersPerRoster: 13,
      regulationPossessionsRange: "fixture",
      fixtureDigest: "c".repeat(64)
    },
    boundary: {
      benchmarkExecutionPath: "direct coarse Rust APIs",
      productNapiPathExercised: false,
      observedNativeCallsPerPossession: 0,
      sourceAuditPerformed: true,
      prohibitedPerPossessionExportFound: false,
      napiExports: ["simulateGame"],
      auditedSourceDigest: "d".repeat(64),
      caveat: "fixture"
    },
    workloads: [...executed.map(workload), ...skipped.map(notRun)],
    overall: {
      executedWorkloadCount: 8,
      notRunWorkloadCount: 4,
      exactDeterminismPassed: true,
      specificationTimingGatesEnforced: false,
      releasePerformanceVerified: false,
      incompleteEvidence: ["fixture"]
    },
    integrityDigest: ""
  };
}

function threshold(valueNanoseconds) {
  return {
    statistic: "median",
    operator: "lessThan",
    valueNanoseconds,
    specificationSource: "fixture",
    enforcedOnThisRun: false
  };
}
