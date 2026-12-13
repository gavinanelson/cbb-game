import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const REQUIRED_WORKLOADS = [
  "single_detailed_game",
  "national_game_day",
  "live_game_chunk_and_command",
  "world_day_364_programs",
  "world_week_364_programs",
  "complete_regular_season",
  "persistence_create_and_reopen",
  "persistence_reopen",
  "history_build_30_year_proxy",
  "history_query_30_year_proxy",
  "history_build_100_year_proxy",
  "history_query_100_year_proxy"
];

export function evidenceIntegrityDigest(evidence) {
  const unsigned = structuredClone(evidence);
  unsigned.integrityDigest = "";
  return createHash("sha256").update(JSON.stringify(unsigned)).digest("hex");
}

export function validatePerformanceEvidence(evidence, expectedProfile) {
  assertObject(evidence, "evidence");
  assert(
    evidence.schemaVersion === 1,
    "unsupported performance evidence schema"
  );
  assert(
    evidence.evidenceKind === "simulation-performance",
    "unexpected evidence kind"
  );
  assert(
    evidence.profile === expectedProfile,
    `expected ${expectedProfile} profile, got ${String(evidence.profile)}`
  );
  assert(
    evidence.integrityDigest === evidenceIntegrityDigest(evidence),
    "performance evidence integrity digest is invalid"
  );
  assert(
    evidence.scope?.releaseGateEligible === false,
    "local evidence cannot be release-gate eligible"
  );
  assert(
    evidence.scope?.referenceProfileAccepted === false,
    "no accepted reference desktop is recorded"
  );
  assert(
    evidence.overall?.releasePerformanceVerified === false,
    "local evidence cannot claim release performance verification"
  );
  assert(
    evidence.overall?.specificationTimingGatesEnforced === false,
    "local timing thresholds cannot be enforced"
  );
  assert(evidence.protocol?.warmups >= 1, "canonical protocol needs a warmup");
  assert(
    evidence.protocol?.samples >= 5,
    "canonical protocol needs five samples"
  );
  assert(
    evidence.fixture?.programCount >= 360,
    "benchmark fixture must represent a Division I-sized universe"
  );
  assert(
    evidence.fixture?.scheduledGameCount >= 5_000,
    "benchmark fixture schedule is unexpectedly small"
  );
  assert(
    evidence.boundary?.productNapiPathExercised === false,
    "Rust evidence must not imply that it exercised the product NAPI path"
  );
  assert(
    evidence.boundary?.observedNativeCallsPerPossession === 0,
    "benchmark runner made per-possession native calls"
  );
  assert(
    evidence.boundary?.prohibitedPerPossessionExportFound === false,
    "source audit found a prohibited per-possession NAPI export"
  );
  assert(Array.isArray(evidence.workloads), "workloads must be an array");
  const workloads = new Map(
    evidence.workloads.map((workload) => [workload.id, workload])
  );
  for (const id of REQUIRED_WORKLOADS) {
    assert(workloads.has(id), `missing workload ${id}`);
  }
  for (const workload of workloads.values()) {
    validateWorkload(workload);
  }
  validateThreshold(workloads.get("national_game_day"), 1_000_000_000);
  validateThreshold(workloads.get("complete_regular_season"), 5_000_000_000);
  const completeSeason = workloads.get("complete_regular_season");
  if (expectedProfile === "reference") {
    assert(
      completeSeason.fixtureCounts.gamesMeasured ===
        completeSeason.fixtureCounts.gamesRequiredForReference,
      "reference profile did not execute the complete regular season"
    );
    for (const id of REQUIRED_WORKLOADS.filter((workloadId) =>
      workloadId.startsWith("history_")
    )) {
      assert(
        workloads.get(id).assessment.outcome !== "notRun",
        `reference profile skipped ${id}`
      );
    }
  } else {
    assert(
      completeSeason.fixtureCounts.gamesMeasured <
        completeSeason.fixtureCounts.gamesRequiredForReference,
      "smoke profile must remain the short feedback workload"
    );
    for (const id of REQUIRED_WORKLOADS.filter((workloadId) =>
      workloadId.startsWith("history_")
    )) {
      assert(
        workloads.get(id).assessment.outcome === "notRun",
        `smoke profile unexpectedly executed ${id}`
      );
    }
  }
  assert(
    evidence.overall?.exactDeterminismPassed === true,
    "an executed workload failed exact determinism"
  );
  return evidence;
}

function validateWorkload(workload) {
  assertObject(workload, "workload");
  const notRun = workload.assessment?.outcome === "notRun";
  assert(
    notRun === (workload.timing === null),
    `${workload.id} timing disagrees with not-run status`
  );
  if (notRun) {
    return;
  }
  const timing = workload.timing;
  assert(
    Array.isArray(timing.rawSamples),
    `${workload.id} raw samples missing`
  );
  assert(
    timing.samples === timing.rawSamples.length && timing.samples >= 1,
    `${workload.id} sample count is invalid`
  );
  assert(
    timing.min <= timing.median &&
      timing.median <= timing.p95 &&
      timing.p95 <= timing.max,
    `${workload.id} percentile ordering is invalid`
  );
  assert(
    workload.authority?.sourceInputUnchanged === true,
    `${workload.id} mutated its source fixture`
  );
  assert(
    workload.authority?.deterministicRepeatExact === true,
    `${workload.id} repeat digest changed`
  );
  assert(
    workload.authority?.authoritativeOutputValid === true,
    `${workload.id} produced invalid authoritative output`
  );
}

function validateThreshold(workload, valueNanoseconds) {
  const threshold = workload.assessment?.threshold;
  assertObject(threshold, `${workload.id} threshold`);
  assert(
    threshold.valueNanoseconds === valueNanoseconds,
    `${workload.id} threshold drifted from the addendum`
  );
  assert(
    threshold.enforcedOnThisRun === false,
    `${workload.id} improperly enforced a reference-only threshold`
  );
}

function assertObject(value, label) {
  assert(
    value !== null && typeof value === "object" && !Array.isArray(value),
    `${label} must be an object`
  );
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function main() {
  const [path, expectedProfile = "smoke"] = process.argv.slice(2);
  if (!path) {
    throw new Error(
      "Usage: node tools/verification/performance-evidence.mjs PATH smoke|reference"
    );
  }
  const evidence = JSON.parse(await readFile(path, "utf8"));
  validatePerformanceEvidence(evidence, expectedProfile);
  process.stdout.write(
    `performance evidence valid: ${evidence.workloads.length} workloads, ` +
      `${evidence.fixture.programCount} programs, profile ${expectedProfile}\n`
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await main();
}
