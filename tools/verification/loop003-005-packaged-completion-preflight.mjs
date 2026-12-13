import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import {
  assertPathInsideRepo,
  sha256File,
  treeDigest
} from "../quality/lib/common.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPOSITORY_ROOT = resolve(HERE, "../..");
export const SCENARIO_PATH = join(
  REPOSITORY_ROOT,
  "quality/scenarios/loop003-005-combined-completion-preflight.json"
);
export const ACCEPTANCE_ROOT = join(REPOSITORY_ROOT, "artifacts/acceptance");

const SHA256 = /^[a-f0-9]{64}$/;
const MODES = Object.freeze(["instant", "watch", "liveCoach"]);
const MODE_TASKS = Object.freeze({
  instant: "LOOP-003",
  watch: "LOOP-004",
  liveCoach: "LOOP-005"
});
const MODE_HARNESSES = Object.freeze({
  instant: "tools/verification/loop003-packaged-instant-harness.mjs",
  watch: "tools/verification/loop004-packaged-watch-harness.mjs",
  liveCoach: "tools/verification/loop005-packaged-live-coach-harness.mjs"
});
const DIAGNOSTIC_CHANNELS = Object.freeze([
  "consoleMessages",
  "pageErrors",
  "failedRequests",
  "errorResponses",
  "crashes"
]);
const SHORTCUT_FIELDS = Object.freeze([
  "directMutationCalls",
  "directStateInjections",
  "directNativeCommandCalls",
  "directBridgeCalls",
  "shortcutCalls",
  "databaseMutationsWhileRunning",
  "browserStorageInjections"
]);

const now = () => new Date().toISOString();
const timestamp = (date = new Date()) =>
  date.toISOString().replace(/[-:.]/g, "").toLowerCase();

function isWithin(parent, child) {
  const normalizedParent = resolve(parent);
  const normalizedChild = resolve(child);
  const suffix = normalizedParent.endsWith(sep) ? "" : sep;
  return (
    normalizedChild === normalizedParent ||
    normalizedChild.startsWith(`${normalizedParent}${suffix}`)
  );
}

function check(condition, code, failures) {
  if (!condition) failures.push(code);
}

function sameScore(left, right) {
  return (
    Number.isInteger(left?.home) &&
    Number.isInteger(left?.away) &&
    left.home === right?.home &&
    left.away === right?.away
  );
}

function strictProgress(before, after) {
  if (!before || !after) return false;
  if (after.period > before.period) return true;
  return (
    after.period === before.period &&
    after.clockSecondsRemaining < before.clockSecondsRemaining
  );
}

function nondecreasing(before, after, fields) {
  return fields.every(
    (field) =>
      Number.isFinite(before?.[field]) &&
      Number.isFinite(after?.[field]) &&
      after[field] >= before[field]
  );
}

export function preflightRunId(date = new Date()) {
  return `loop003-005-preflight-${timestamp(date)}`;
}

export function validateScenario(scenario) {
  assert.equal(scenario?.schemaVersion, 1);
  assert.equal(
    scenario?.scenarioId,
    "loop003-005-combined-mode-completion-preflight"
  );
  assert.deepEqual(scenario?.taskIds, ["LOOP-003", "LOOP-004", "LOOP-005"]);
  assert.equal(scenario?.stage, "development-preflight-only");
  assert.equal(scenario?.acceptanceClaim, false);
  assert.equal(scenario?.executionContract?.buildInvocationCount, 0);
  assert.equal(scenario?.executionContract?.packageCopyCount, 0);
  assert.equal(scenario?.executionContract?.packageDigestComputationCount, 1);
  assert.match(
    scenario?.executionContract?.outputRule ?? "",
    /Never create manifest\.json or any file beneath artifacts\/acceptance/i
  );
  assert.deepEqual(Object.keys(scenario?.fixtureContract?.modes ?? {}), MODES);
  assert.deepEqual(Object.keys(scenario?.modeContracts ?? {}), MODES);
  assert.deepEqual(
    scenario?.diagnosticContract?.requiredChannels,
    DIAGNOSTIC_CHANNELS
  );
  assert.equal(
    scenario?.shortcutContract?.inputMode,
    "playwright-visible-control-over-packaged-electron-cdp"
  );
  for (const field of SHORTCUT_FIELDS) {
    assert.equal(scenario?.shortcutContract?.[field], 0);
  }
  assert.deepEqual(
    scenario?.visualCaptureRouting?.zoomPercents,
    [100, 125, 150, 200]
  );
  assert.equal(scenario?.visualCaptureRouting?.viewports?.length, 5);
  assert.match(
    scenario?.visualCaptureRouting?.preflightRule ?? "",
    /manualAcceptance false/i
  );
  assert.ok(
    scenario?.requiredContractRejections?.some((item) =>
      /direct bridge\/native\/state/i.test(item)
    )
  );
  assert.ok(
    scenario?.requiredContractRejections?.some((item) =>
      /Standings.*Statistics.*History/i.test(item)
    )
  );
  return scenario;
}

export function parseArguments(argv) {
  const values = {};
  for (const argument of argv) {
    assert.match(
      argument,
      /^--[a-z0-9-]+(?:=.*)?$/,
      `Invalid argument: ${argument}`
    );
    const [key, ...rest] = argument.slice(2).split("=");
    values[key] = rest.length === 0 ? true : rest.join("=");
  }
  const allowed = new Set([
    "mode",
    "executable",
    "package-root",
    "package-sha256",
    "scratch-root",
    "run-id"
  ]);
  for (const key of Object.keys(values)) {
    assert.ok(allowed.has(key), `Unknown argument: --${key}`);
  }
  assert.equal(values.mode ?? "preflight", "preflight");
  for (const key of ["executable", "package-root", "scratch-root"]) {
    assert.equal(
      typeof values[key],
      "string",
      `--${key}=<absolute path> is required`
    );
    assert.ok(isAbsolute(values[key]), `--${key} must be absolute`);
  }
  assert.match(
    values["package-sha256"] ?? "",
    SHA256,
    "--package-sha256 is required and must be a SHA-256 digest"
  );
  if (values["run-id"] !== undefined) {
    assert.match(values["run-id"], /^loop003-005-preflight-[a-z0-9]+$/);
  }
  return values;
}

export function resolvePreflightLayout({ scratchRoot, runId }) {
  assert.ok(isAbsolute(scratchRoot), "Scratch root must be absolute");
  assert.equal(
    isWithin(ACCEPTANCE_ROOT, scratchRoot),
    false,
    "Disposable preflight cannot run beneath artifacts/acceptance"
  );
  const selectedRunId = runId ?? preflightRunId();
  assert.match(selectedRunId, /^loop003-005-preflight-[a-z0-9]+$/);
  const runRoot = join(resolve(scratchRoot), selectedRunId);
  assert.equal(isWithin(ACCEPTANCE_ROOT, runRoot), false);
  return {
    runId: selectedRunId,
    runRoot,
    summaryPath: join(runRoot, "combined-preflight-summary.json"),
    modeRoot: join(runRoot, "mode-lanes")
  };
}

export function createModeExecutionPlan({
  executable,
  packageRoot,
  packageSha256,
  layout
}) {
  assert.ok(isAbsolute(executable));
  assert.ok(isAbsolute(packageRoot));
  assert.match(packageSha256, SHA256);
  const lanes = MODES.map((mode) => {
    const scratchRoot = join(layout.modeRoot, mode);
    const harness = join(REPOSITORY_ROOT, MODE_HARNESSES[mode]);
    return {
      mode,
      taskId: MODE_TASKS[mode],
      harness,
      packageRoot,
      packageSha256,
      scratchRoot,
      command: process.execPath,
      args: [
        harness,
        "--mode=preflight",
        `--executable=${executable}`,
        `--package-root=${packageRoot}`,
        `--package-sha256=${packageSha256}`,
        `--scratch-root=${scratchRoot}`
      ]
    };
  });
  return {
    stage: "development-preflight",
    scheduling: "parallel-disjoint-mode-lanes",
    buildInvocationCount: 0,
    packageCopyCount: 0,
    packageDigestComputationCount: 1,
    package: { root: packageRoot, sha256: packageSha256 },
    lanes
  };
}

export function evaluateExecutionPlan(plan) {
  const failures = [];
  check(plan?.stage === "development-preflight", "NOT_PREFLIGHT", failures);
  check(plan?.buildInvocationCount === 0, "PACKAGE_BUILD_REQUESTED", failures);
  check(plan?.packageCopyCount === 0, "PACKAGE_COPY_REQUESTED", failures);
  check(
    plan?.packageDigestComputationCount === 1,
    "PACKAGE_DIGEST_COUNT_NOT_ONE",
    failures
  );
  check(
    SHA256.test(plan?.package?.sha256 ?? ""),
    "INVALID_PACKAGE_DIGEST",
    failures
  );
  check(plan?.lanes?.length === 3, "MODE_LANE_COUNT_NOT_THREE", failures);
  check(
    new Set((plan?.lanes ?? []).map((lane) => lane.mode)).size === 3 &&
      MODES.every((mode) => plan?.lanes?.some((lane) => lane.mode === mode)),
    "MODE_LANE_SET_MISMATCH",
    failures
  );
  const scratchRoots = new Set();
  for (const lane of plan?.lanes ?? []) {
    check(
      lane.taskId === MODE_TASKS[lane.mode],
      `TASK_MISMATCH:${lane.mode}`,
      failures
    );
    check(
      lane.packageRoot === plan.package.root,
      `PACKAGE_PATH_MISMATCH:${lane.mode}`,
      failures
    );
    check(
      lane.packageSha256 === plan.package.sha256,
      `PACKAGE_DIGEST_MISMATCH:${lane.mode}`,
      failures
    );
    check(
      !scratchRoots.has(lane.scratchRoot),
      `PROFILE_ROOT_REUSED:${lane.mode}`,
      failures
    );
    scratchRoots.add(lane.scratchRoot);
    const commandText = [lane.command, ...(lane.args ?? [])].join(" ");
    check(
      !/(?:npm|pnpm|yarn)\s+(?:run\s+)?package|electron-builder|package:dir/.test(
        commandText
      ),
      `PACKAGE_BUILD_COMMAND:${lane.mode}`,
      failures
    );
    check(
      commandText.includes("--mode=preflight") &&
        commandText.includes(`--package-root=${plan.package.root}`) &&
        commandText.includes(`--package-sha256=${plan.package.sha256}`),
      `MODE_COMMAND_NOT_PINNED:${lane.mode}`,
      failures
    );
  }
  return { passed: failures.length === 0, failures };
}

export function evaluateIdentity(identity) {
  const failures = [];
  const fields = [
    "selectedGameId",
    "requestedGameId",
    "sessionGameId",
    "finalGameId",
    "boxScoreGameId",
    "scheduleGameId",
    "historyGameId",
    "relaunchGameId"
  ];
  const values = fields.map((field) => identity?.[field]);
  check(
    values.every((value) => typeof value === "string" && value.length > 0),
    "MISSING_EXACT_GAME_ID",
    failures
  );
  check(new Set(values).size === 1, "EXACT_GAME_ID_MISMATCH", failures);
  return { passed: failures.length === 0, failures, gameId: values[0] };
}

export function evaluateFinal(final, gameId) {
  const failures = [];
  check(final?.gameId === gameId, "FINAL_GAME_ID_MISMATCH", failures);
  check(final?.state === "complete", "FINAL_NOT_COMPLETE", failures);
  check(final?.official === true, "FINAL_NOT_OFFICIAL", failures);
  check(
    Number.isInteger(final?.score?.home) &&
      Number.isInteger(final?.score?.away) &&
      final.score.home !== final.score.away,
    "INVALID_FINAL_SCORE",
    failures
  );
  check(final?.teamBoxCount === 2, "TEAM_BOX_SCORE_INCOMPLETE", failures);
  check(final?.playerLineCount > 0, "PLAYER_BOX_SCORE_EMPTY", failures);
  check(
    final?.boxScoreTotalsMatch === true,
    "BOX_SCORE_TOTAL_MISMATCH",
    failures
  );
  return { passed: failures.length === 0, failures };
}

export function evaluatePersistence(persistence) {
  const failures = [];
  for (const phase of ["before", "after", "relaunch"]) {
    check(
      SHA256.test(persistence?.[phase]?.sha256 ?? ""),
      `MISSING_${phase.toUpperCase()}_DIGEST`,
      failures
    );
    check(
      persistence?.[phase]?.processFullyStopped === true,
      `PROCESS_RUNNING_AT_${phase.toUpperCase()}_DIGEST`,
      failures
    );
  }
  check(
    persistence?.before?.sha256 !== persistence?.after?.sha256,
    "SAVE_DID_NOT_CHANGE",
    failures
  );
  check(
    persistence?.after?.sha256 === persistence?.relaunch?.sha256,
    "RELAUNCH_SAVE_DRIFT",
    failures
  );
  return { passed: failures.length === 0, failures };
}

function evaluateRecordDelta(record, label) {
  const failures = [];
  const before = record?.before;
  const after = record?.after;
  const relaunch = record?.relaunch;
  check(
    after?.games === before?.games + 1,
    `${label}_GAMES_NOT_PLUS_ONE`,
    failures
  );
  const winDelta = after?.wins - before?.wins;
  const lossDelta = after?.losses - before?.losses;
  check(
    (winDelta === 1 && lossDelta === 0) || (winDelta === 0 && lossDelta === 1),
    `${label}_RESULT_DELTA_INVALID`,
    failures
  );
  check(
    JSON.stringify(after) === JSON.stringify(relaunch),
    `${label}_RELAUNCH_MISMATCH`,
    failures
  );
  return failures;
}

export function evaluateDownstream(downstream, gameId, finalScore) {
  const failures = [];
  const exactSurface = (name) => {
    const surface = downstream?.[name];
    check(
      surface?.visible === true,
      `${name.toUpperCase()}_NOT_VISIBLE`,
      failures
    );
    check(
      surface?.gameId === gameId,
      `${name.toUpperCase()}_GAME_ID_MISMATCH`,
      failures
    );
    check(
      sameScore(finalScore, surface?.score),
      `${name.toUpperCase()}_SCORE_MISMATCH`,
      failures
    );
  };
  exactSurface("recap");
  exactSurface("boxScore");
  exactSurface("schedule");
  exactSurface("history");
  check(
    downstream?.schedule?.status === "final",
    "SCHEDULE_NOT_FINAL",
    failures
  );
  check(
    downstream?.schedule?.rowsForGame === 1,
    "SCHEDULE_FINAL_COUNT_NOT_ONE",
    failures
  );
  check(
    downstream?.history?.rowsForGame === 1,
    "HISTORY_FINAL_COUNT_NOT_ONE",
    failures
  );
  failures.push(...evaluateRecordDelta(downstream?.record, "RECORD"));
  failures.push(...evaluateRecordDelta(downstream?.standings, "STANDINGS"));
  check(
    downstream?.record?.after?.games === downstream?.standings?.after?.games &&
      downstream?.record?.after?.wins === downstream?.standings?.after?.wins &&
      downstream?.record?.after?.losses ===
        downstream?.standings?.after?.losses,
    "RECORD_STANDINGS_MISMATCH",
    failures
  );
  for (const name of ["teamStatistics", "playerStatistics"]) {
    const witness = downstream?.[name];
    check(
      witness?.visible === true,
      `${name.toUpperCase()}_NOT_VISIBLE`,
      failures
    );
    check(
      witness?.exactControlledProgram === true,
      `${name.toUpperCase()}_WRONG_PROGRAM`,
      failures
    );
    check(
      witness?.gamesDelta === 1,
      `${name.toUpperCase()}_GAMES_NOT_PLUS_ONE`,
      failures
    );
    check(
      witness?.boxScoreTotalsApplied === true,
      `${name.toUpperCase()}_BOX_TOTALS_MISSING`,
      failures
    );
    check(
      witness?.afterEqualsRelaunch === true,
      `${name.toUpperCase()}_RELAUNCH_MISMATCH`,
      failures
    );
  }
  check(
    downstream?.playerStatistics?.participantCount > 0,
    "PLAYER_STAT_PARTICIPANTS_EMPTY",
    failures
  );
  check(
    downstream?.relaunch?.recapGameId === gameId &&
      downstream?.relaunch?.boxScoreGameId === gameId &&
      sameScore(finalScore, downstream?.relaunch?.score),
    "RELAUNCH_RECAP_MISMATCH",
    failures
  );
  check(
    downstream?.navigationUsedVisibleControls === true,
    "DOWNSTREAM_SHORTCUT",
    failures
  );
  return { passed: failures.length === 0, failures };
}

export function evaluateDiagnostics(phases) {
  const failures = [];
  check(
    Array.isArray(phases) && phases.length > 0,
    "DIAGNOSTIC_PHASES_MISSING",
    failures
  );
  for (const [index, phase] of (phases ?? []).entries()) {
    for (const channel of DIAGNOSTIC_CHANNELS) {
      check(
        Array.isArray(phase?.[channel]),
        `DIAGNOSTIC_CHANNEL_MISSING:${index}:${channel}`,
        failures
      );
    }
    const consoleErrors = (phase?.consoleMessages ?? []).filter(
      (item) => item?.type === "error"
    );
    check(consoleErrors.length === 0, `CONSOLE_ERROR:${index}`, failures);
    for (const channel of DIAGNOSTIC_CHANNELS.slice(1)) {
      check(
        (phase?.[channel] ?? []).length === 0,
        `DIRTY_${channel.toUpperCase()}:${index}`,
        failures
      );
    }
  }
  return { passed: failures.length === 0, failures };
}

export function evaluateShortcuts(trace) {
  const failures = [];
  check(
    trace?.inputMode ===
      "playwright-visible-control-over-packaged-electron-cdp",
    "NON_PACKAGED_VISIBLE_INPUT",
    failures
  );
  for (const field of SHORTCUT_FIELDS) {
    check(trace?.[field] === 0, `SHORTCUT:${field}`, failures);
  }
  return { passed: failures.length === 0, failures };
}

export function evaluateCleanup(cleanup, runRoot) {
  const failures = [];
  check(
    (cleanup?.launches ?? []).length >= 2,
    "PROCESS_LIFECYCLE_INCOMPLETE",
    failures
  );
  const profiles = new Set();
  for (const [index, launch] of (cleanup?.launches ?? []).entries()) {
    check(
      launch?.processExited === true,
      `PROCESS_STILL_RUNNING:${index}`,
      failures
    );
    check(launch?.portClosed === true, `DEBUG_PORT_OPEN:${index}`, failures);
    check(launch?.forced === false, `FORCED_TERMINATION:${index}`, failures);
    check(
      launch?.forwardingProcessesStarted === 0,
      `FORWARDING_PROCESS:${index}`,
      failures
    );
    check(
      typeof launch?.profilePath === "string" &&
        isWithin(runRoot, launch.profilePath),
      `PROFILE_OUTSIDE_RUN_ROOT:${index}`,
      failures
    );
    profiles.add(launch?.profilePath);
  }
  check(
    profiles.size === (cleanup?.launches ?? []).length / 2,
    "PROFILE_LAUNCH_PAIRING_INVALID",
    failures
  );
  check(
    cleanup?.ownedProcessesRemaining === 0,
    "OWNED_PROCESS_REMAINS",
    failures
  );
  check(cleanup?.ownedPortsOpen === 0, "OWNED_PORT_REMAINS", failures);
  return { passed: failures.length === 0, failures };
}

export function evaluateRapidActivation(actual, expected) {
  const failures = [];
  const actualByAction = new Map(
    (actual ?? []).map((item) => [item.action, item])
  );
  for (const contract of expected ?? []) {
    const witness = actualByAction.get(contract.action);
    check(
      Boolean(witness),
      `RAPID_WITNESS_MISSING:${contract.action}`,
      failures
    );
    if (!witness) continue;
    check(
      witness.attempts === contract.attempts,
      `RAPID_ATTEMPTS:${contract.action}`,
      failures
    );
    for (const field of [
      "acceptedStarts",
      "acceptedTransitions",
      "acceptedCommands",
      "acceptedFinishes",
      "duplicateFinals",
      "lateErrorOverwrite"
    ]) {
      if (contract[field] !== undefined) {
        check(
          witness[field] === contract[field],
          `RAPID_${field}:${contract.action}`,
          failures
        );
      }
    }
    check(
      witness.settled === true,
      `RAPID_NOT_SETTLED:${contract.action}`,
      failures
    );
  }
  return { passed: failures.length === 0, failures };
}

function evaluateCompletedBranch(branch, runRoot) {
  const identity = evaluateIdentity(branch?.identity);
  const checks = {
    identity,
    final: evaluateFinal(branch?.final, identity.gameId),
    persistence: evaluatePersistence(branch?.persistence),
    downstream: evaluateDownstream(
      branch?.downstream,
      identity.gameId,
      branch?.final?.score
    ),
    diagnostics: evaluateDiagnostics(branch?.diagnostics),
    shortcuts: evaluateShortcuts(branch?.shortcuts),
    cleanup: evaluateCleanup(branch?.cleanup, runRoot)
  };
  const failures = Object.entries(checks).flatMap(([name, result]) =>
    result.passed ? [] : result.failures.map((failure) => `${name}:${failure}`)
  );
  return { passed: failures.length === 0, failures, checks };
}

export function evaluateInstantLane(lane, scenario, runRoot) {
  const checks = { branch: evaluateCompletedBranch(lane?.branch, runRoot) };
  const failures = checks.branch.passed
    ? []
    : checks.branch.failures.map((failure) => `branch:${failure}`);
  const entries = new Set(lane?.entries?.map((item) => item.entry));
  check(
    entries.has("Home") && entries.has("Schedule"),
    "EXACT_ENTRY_COVERAGE_MISSING",
    failures
  );
  check(
    (lane?.entries ?? []).every(
      (item) =>
        item.gameId === lane?.branch?.identity?.selectedGameId &&
        item.openedExactPreview === true
    ),
    "ENTRY_EXACT_GAME_MISMATCH",
    failures
  );
  check(
    lane?.oneVisibleAction === true,
    "INSTANT_NOT_ONE_VISIBLE_ACTION",
    failures
  );
  check(
    lane?.separateSaveFinalVisible === false,
    "SEPARATE_SAVE_FINAL_REQUIRED",
    failures
  );
  const rapid = evaluateRapidActivation(lane?.rapidActivation, [
    scenario.modeContracts.instant.rapidActivation
  ]);
  if (!rapid.passed) failures.push(...rapid.failures);
  return {
    passed: failures.length === 0,
    failures,
    checks: { ...checks, rapid }
  };
}

export function evaluateWatchLane(lane, scenario, runRoot) {
  const branch = evaluateCompletedBranch(lane?.branch, runRoot);
  const failures = branch.passed
    ? []
    : branch.failures.map((failure) => `branch:${failure}`);
  check(lane?.segments?.length >= 3, "WATCH_TWO_SEGMENTS_MISSING", failures);
  for (let index = 1; index < (lane?.segments ?? []).length; index += 1) {
    const before = lane.segments[index - 1];
    const after = lane.segments[index];
    check(
      strictProgress(before, after),
      `WATCH_PROGRESS_NOT_MONOTONIC:${index}`,
      failures
    );
    check(
      nondecreasing(before, after, [
        "homeScore",
        "awayScore",
        "homePossessions",
        "awayPossessions",
        "playLogCount"
      ]),
      `WATCH_STATE_REGRESSION:${index}`,
      failures
    );
    check(
      before?.gameId === after?.gameId,
      `WATCH_GAME_ID_CHANGED:${index}`,
      failures
    );
    check(
      before?.latestPlay !== after?.latestPlay ||
        after?.playLogCount > before?.playLogCount,
      `WATCH_PLAY_LOG_STALLED:${index}`,
      failures
    );
  }
  check(
    lane?.simToFinalVisible === true,
    "WATCH_SIM_TO_FINAL_NOT_VISIBLE",
    failures
  );
  check(
    lane?.simToFinalActivated === true,
    "WATCH_SIM_TO_FINAL_NOT_ACTIVATED",
    failures
  );
  const rapid = evaluateRapidActivation(
    lane?.rapidActivation,
    scenario.modeContracts.watch.rapidActivation
  );
  if (!rapid.passed) failures.push(...rapid.failures);
  return { passed: failures.length === 0, failures, checks: { branch, rapid } };
}

export function evaluateLiveCoachLane(lane, scenario, runRoot) {
  const failures = [];
  const baseline = evaluateCompletedBranch(lane?.branches?.baseline, runRoot);
  const tactical = evaluateCompletedBranch(lane?.branches?.tactical, runRoot);
  if (!baseline.passed)
    failures.push(...baseline.failures.map((item) => `baseline:${item}`));
  if (!tactical.passed)
    failures.push(...tactical.failures.map((item) => `tactical:${item}`));
  check(
    lane?.source?.baselineSha256 === lane?.source?.tacticalSha256 &&
      SHA256.test(lane?.source?.baselineSha256 ?? "") &&
      lane?.source?.baselineBytes === lane?.source?.tacticalBytes,
    "LIVE_COACH_SOURCE_CLONES_DIFFER",
    failures
  );
  const checkpoint = lane?.checkpoint;
  for (const field of [
    "gameId",
    "snapshotDigest",
    "revealedEventCount",
    "commandCount",
    "checkpointText",
    "scoreClock",
    "prefixDigest"
  ]) {
    check(
      checkpoint?.baseline?.[field] === checkpoint?.tactical?.[field],
      `CHECKPOINT_MISMATCH:${field}`,
      failures
    );
  }
  check(
    checkpoint?.baseline?.state === "awaitingCommand",
    "BASELINE_NOT_AWAITING_COMMAND",
    failures
  );
  check(
    checkpoint?.tactical?.state === "awaitingCommand",
    "TACTICAL_NOT_AWAITING_COMMAND",
    failures
  );
  check(
    JSON.stringify(checkpoint?.baseline?.strategy) ===
      JSON.stringify(checkpoint?.tactical?.strategy),
    "CHECKPOINT_STRATEGY_MISMATCH",
    failures
  );
  const tactic = lane?.tactic;
  check(
    tactic?.visibleControl === "Change tempo",
    "TACTIC_CONTROL_MISMATCH",
    failures
  );
  check(
    tactic?.requestSessionId === tactic?.before?.sessionId,
    "TACTIC_SESSION_MISMATCH",
    failures
  );
  check(
    tactic?.requestSnapshotDigest === tactic?.before?.snapshotDigest,
    "TACTIC_REQUEST_SNAPSHOT_MISMATCH",
    failures
  );
  check(
    tactic?.after?.sessionId === tactic?.before?.sessionId,
    "TACTIC_SESSION_CHANGED",
    failures
  );
  check(
    tactic?.after?.snapshotDigest !== tactic?.before?.snapshotDigest,
    "TACTIC_SNAPSHOT_UNCHANGED",
    failures
  );
  check(
    tactic?.after?.commandCount === tactic?.before?.commandCount + 1,
    "TACTIC_COMMAND_COUNT_INVALID",
    failures
  );
  check(
    tactic?.after?.revealedEventCount === tactic?.before?.revealedEventCount,
    "TACTIC_REVEALED_COUNT_CHANGED",
    failures
  );
  check(
    tactic?.afterPrefixDigest === tactic?.beforePrefixDigest,
    "TACTIC_REWROTE_REVEALED_PREFIX",
    failures
  );
  check(
    JSON.stringify(tactic?.afterStrategy) !==
      JSON.stringify(tactic?.beforeStrategy),
    "TACTIC_VISIBLE_STRATEGY_UNCHANGED",
    failures
  );
  check(
    tactic?.appliedStatusVisible === true,
    "TACTIC_APPLIED_STATUS_MISSING",
    failures
  );
  check(
    lane?.subsequent?.baseline?.nonCommandCount > 0,
    "BASELINE_SUBSEQUENT_PLAY_EMPTY",
    failures
  );
  check(
    lane?.subsequent?.tactical?.nonCommandCount > 0,
    "TACTICAL_SUBSEQUENT_PLAY_EMPTY",
    failures
  );
  check(
    lane?.subsequent?.baseline?.digest !== lane?.subsequent?.tactical?.digest,
    "TACTICAL_SUBSEQUENT_BRANCH_UNCHANGED",
    failures
  );
  const rapid = evaluateRapidActivation(
    lane?.rapidActivation,
    scenario.modeContracts.liveCoach.rapidActivation
  );
  if (!rapid.passed) failures.push(...rapid.failures);
  return {
    passed: failures.length === 0,
    failures,
    checks: { baseline, tactical, rapid }
  };
}

export function buildVisualCaptureRoutePlan(scenario) {
  const sentinel = [];
  const certificationQueue = [];
  const target = { width: 1280, height: 800 };
  for (const [mode, states] of Object.entries(
    scenario.visualCaptureRouting.modeStates
  )) {
    for (const state of states) {
      sentinel.push({
        mode,
        state,
        viewport: target,
        zoomPercent: 100,
        fullPage: true,
        executionStage: "development-preflight",
        captureStatus: "routed",
        reviewStatus: "pending-independent-review",
        manualAcceptance: false,
        evidenceCode: null,
        certificationClaim: false
      });
      for (const viewport of scenario.visualCaptureRouting.viewports) {
        for (const zoomPercent of scenario.visualCaptureRouting.zoomPercents) {
          certificationQueue.push({
            mode,
            state,
            viewport,
            zoomPercent,
            executionStage: "certification-only",
            captured: false,
            manualReviewRequired: true
          });
        }
      }
    }
    for (const state of scenario.visualCaptureRouting.additionalStates) {
      certificationQueue.push({
        mode,
        state,
        viewport: target,
        zoomPercent: 100,
        executionStage: "certification-only",
        captured: false,
        manualReviewRequired: true
      });
    }
  }
  return {
    preflightSentinels: sentinel,
    certificationQueue,
    manualAcceptance: false,
    evidenceCodesClaimed: [],
    certificationClaim: false
  };
}

export function evaluateVisualRouting(routing, scenario) {
  const failures = [];
  const expectedStates = Object.values(
    scenario.visualCaptureRouting.modeStates
  ).reduce((total, states) => total + states.length, 0);
  check(
    routing?.preflightSentinels?.length === expectedStates,
    "PREFLIGHT_VISUAL_ROUTE_COUNT",
    failures
  );
  for (const item of routing?.preflightSentinels ?? []) {
    check(
      item?.viewport?.width === 1280 && item?.viewport?.height === 800,
      "PREFLIGHT_VISUAL_VIEWPORT",
      failures
    );
    check(item?.zoomPercent === 100, "PREFLIGHT_VISUAL_ZOOM", failures);
    check(item?.fullPage === true, "PREFLIGHT_VISUAL_NOT_FULL_PAGE", failures);
    check(
      item?.reviewStatus === "pending-independent-review",
      "PREFLIGHT_VISUAL_REVIEW_CLAIM",
      failures
    );
    check(
      item?.manualAcceptance === false,
      "PREFLIGHT_MANUAL_ACCEPTANCE_CLAIM",
      failures
    );
    check(
      item?.evidenceCode === null,
      "PREFLIGHT_VISUAL_EVIDENCE_CLAIM",
      failures
    );
    check(
      item?.certificationClaim === false,
      "PREFLIGHT_CERTIFICATION_CLAIM",
      failures
    );
  }
  const matrixCount =
    expectedStates *
      scenario.visualCaptureRouting.viewports.length *
      scenario.visualCaptureRouting.zoomPercents.length +
    MODES.length * scenario.visualCaptureRouting.additionalStates.length;
  check(
    routing?.certificationQueue?.length === matrixCount,
    "CERTIFICATION_VISUAL_QUEUE_INCOMPLETE",
    failures
  );
  check(
    routing?.manualAcceptance === false,
    "COMBINED_MANUAL_ACCEPTANCE_CLAIM",
    failures
  );
  check(
    (routing?.evidenceCodesClaimed ?? []).length === 0,
    "COMBINED_EVIDENCE_CODE_CLAIM",
    failures
  );
  check(
    routing?.certificationClaim === false,
    "COMBINED_CERTIFICATION_CLAIM",
    failures
  );
  return { passed: failures.length === 0, failures };
}

export function evaluateCombinedCandidate(observation, scenario) {
  const checks = {
    executionPlan: evaluateExecutionPlan(observation?.executionPlan),
    instant: evaluateInstantLane(
      observation?.lanes?.instant,
      scenario,
      observation?.runRoot
    ),
    watch: evaluateWatchLane(
      observation?.lanes?.watch,
      scenario,
      observation?.runRoot
    ),
    liveCoach: evaluateLiveCoachLane(
      observation?.lanes?.liveCoach,
      scenario,
      observation?.runRoot
    ),
    visuals: evaluateVisualRouting(observation?.visualRouting, scenario)
  };
  const failures = Object.entries(checks).flatMap(([name, result]) =>
    result.passed ? [] : result.failures.map((failure) => `${name}:${failure}`)
  );
  for (const mode of MODES) {
    check(
      observation?.exitCodes?.[mode] === 0,
      `MODE_PROCESS_FAILED:${mode}`,
      failures
    );
  }
  const packageDigests = new Set(
    Object.values(observation?.lanes ?? {}).map((lane) => lane?.packageSha256)
  );
  check(
    packageDigests.size === 1 &&
      packageDigests.has(observation?.executionPlan?.package?.sha256),
    "MODE_PACKAGE_DIGEST_MISMATCH",
    failures
  );
  const profilePaths = [
    ...(observation?.lanes?.instant?.profiles ?? []),
    ...(observation?.lanes?.watch?.profiles ?? []),
    ...(observation?.lanes?.liveCoach?.profiles ?? [])
  ];
  check(
    new Set(profilePaths).size === profilePaths.length,
    "CROSS_MODE_PROFILE_REUSE",
    failures
  );
  check(
    profilePaths.every((profile) => isWithin(observation?.runRoot, profile)),
    "CROSS_MODE_PROFILE_OUTSIDE_RUN_ROOT",
    failures
  );
  check(
    observation?.acceptanceArtifactsWritten === false,
    "ACCEPTANCE_ARTIFACT_WRITTEN",
    failures
  );
  check(observation?.manifestWritten === false, "MANIFEST_WRITTEN", failures);
  check(
    observation?.certificationClaim === false,
    "CERTIFICATION_CLAIMED",
    failures
  );
  check(observation?.taskPassClaim === false, "TASK_PASS_CLAIMED", failures);
  return { passed: failures.length === 0, failures, checks };
}

function executeProcess(command, args, options = {}) {
  return new Promise((resolveProcess) => {
    const child = spawn(command, args, {
      cwd: options.cwd ?? REPOSITORY_ROOT,
      env: options.env ?? process.env,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.once("error", (error) =>
      resolveProcess({ exitCode: null, stdout, stderr, error: String(error) })
    );
    child.once("close", (exitCode, signal) =>
      resolveProcess({ exitCode, signal, stdout, stderr })
    );
  });
}

export async function executeModeLanes(plan, executor = executeProcess) {
  const startedAt = now();
  const results = await Promise.all(
    plan.lanes.map(async (lane) => ({
      mode: lane.mode,
      taskId: lane.taskId,
      ...(await executor(lane.command, lane.args, { cwd: REPOSITORY_ROOT }))
    }))
  );
  return {
    scheduling: plan.scheduling,
    startedAt,
    completedAt: now(),
    results
  };
}

export function childSummaryPath(stdout) {
  const value = stdout.trim();
  assert.ok(value, "Mode harness returned no summary path");
  try {
    const parsed = JSON.parse(value);
    const path = parsed.output ?? parsed.resultPath;
    assert.equal(typeof path, "string", "Mode JSON output omitted result path");
    return path;
  } catch (error) {
    if (value.startsWith("{") || value.startsWith("[")) throw error;
    return value.split(/\r?\n/).at(-1);
  }
}

export function completionContractFromSummary(summary) {
  return summary?.combinedCompletionContract ?? summary?.completionContract;
}

export async function runCombinedPreflight(
  argv,
  { executor = executeProcess, packageDigester = treeDigest } = {}
) {
  const args = parseArguments(argv);
  const scenario = validateScenario(
    JSON.parse(await readFile(SCENARIO_PATH, "utf8"))
  );
  const packageRoot = await assertPathInsideRepo(args["package-root"]);
  const executable = await assertPathInsideRepo(args.executable);
  assert.ok(
    isWithin(packageRoot, executable),
    "Executable must be inside package root"
  );
  const layout = resolvePreflightLayout({
    scratchRoot: args["scratch-root"],
    runId: args["run-id"]
  });
  await mkdir(dirname(layout.runRoot), { recursive: true });
  await mkdir(layout.runRoot);
  await mkdir(layout.modeRoot, { recursive: true });
  const packageTree = await packageDigester(packageRoot);
  assert.equal(
    packageTree.sha256,
    args["package-sha256"],
    "Package digest mismatch"
  );
  const executionPlan = createModeExecutionPlan({
    executable,
    packageRoot,
    packageSha256: packageTree.sha256,
    layout
  });
  assert.equal(evaluateExecutionPlan(executionPlan).passed, true);
  const modeExecutions = await executeModeLanes(executionPlan, executor);
  const lanes = {};
  const childSummaries = {};
  for (const result of modeExecutions.results) {
    try {
      const path = resolve(childSummaryPath(result.stdout));
      assert.ok(
        isWithin(layout.runRoot, path),
        "Mode summary escaped combined run root"
      );
      const summary = JSON.parse(await readFile(path, "utf8"));
      childSummaries[result.mode] = {
        path: relative(layout.runRoot, path),
        sha256: await sha256File(path),
        exitCode: result.exitCode,
        stderr: result.stderr
      };
      lanes[result.mode] = completionContractFromSummary(summary) ?? {
        mode: result.mode,
        packageSha256: packageTree.sha256,
        contractMissing: true
      };
    } catch (error) {
      childSummaries[result.mode] = {
        exitCode: result.exitCode,
        stderr: result.stderr,
        loadError: error instanceof Error ? error.message : String(error)
      };
      lanes[result.mode] = {
        mode: result.mode,
        packageSha256: packageTree.sha256,
        contractMissing: true
      };
    }
  }
  const observation = {
    schemaVersion: 1,
    scenarioId: scenario.scenarioId,
    runRoot: layout.runRoot,
    executionPlan,
    exitCodes: Object.fromEntries(
      modeExecutions.results.map(({ mode, exitCode }) => [mode, exitCode])
    ),
    lanes,
    visualRouting: buildVisualCaptureRoutePlan(scenario),
    acceptanceArtifactsWritten: false,
    manifestWritten: false,
    certificationClaim: false,
    taskPassClaim: false
  };
  const candidate = evaluateCombinedCandidate(observation, scenario);
  const summary = {
    schemaVersion: 1,
    scenarioId: scenario.scenarioId,
    taskIds: scenario.taskIds,
    stage: "development-preflight",
    classification: candidate.passed
      ? "PASS_CANDIDATE_NOT_ACCEPTANCE"
      : "PREFLIGHT_FAIL",
    passed: candidate.passed,
    generatedAt: now(),
    runRoot: layout.runRoot,
    package: { root: packageRoot, ...packageTree },
    scenarioSha256: await sha256File(SCENARIO_PATH),
    harnessSha256: await sha256File(fileURLToPath(import.meta.url)),
    modeExecutions,
    childSummaries,
    observation,
    candidate,
    acceptanceArtifactsWritten: false,
    manifestWritten: false,
    certificationClaim: false,
    taskPassClaim: false
  };
  await writeFile(layout.summaryPath, `${JSON.stringify(summary, null, 2)}\n`, {
    flag: "wx"
  });
  return { summaryPath: layout.summaryPath, summary };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  runCombinedPreflight(process.argv.slice(2))
    .then(({ summaryPath, summary }) => {
      process.stdout.write(
        `${JSON.stringify(
          {
            summaryPath,
            passed: summary.passed,
            classification: summary.classification
          },
          null,
          2
        )}\n`
      );
      if (!summary.passed) process.exitCode = 1;
    })
    .catch((error) => {
      process.stderr.write(
        `${error instanceof Error ? error.stack : String(error)}\n`
      );
      process.exitCode = 1;
    });
}
