import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  lstat,
  mkdir,
  readFile,
  readdir,
  readlink,
  writeFile
} from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

import {
  assertPathInsideRepo,
  relativeRepoPath,
  treeDigest
} from "../quality/lib/common.mjs";
import {
  computeFingerprints,
  deriveEvidenceFingerprint
} from "../quality/lib/fingerprint.mjs";

import {
  observePregameSeason,
  observeSeasonResult,
  combineSeasonResults
} from "./game-result-observations.mjs";
import { evaluateDownstream } from "./loop003-005-packaged-completion-preflight.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPOSITORY_ROOT = resolve(HERE, "../..");
export const SCENARIO_PATH = join(
  REPOSITORY_ROOT,
  "quality/scenarios/loop004-watch-completion.json"
);
export const ACCEPTANCE_ROOT = join(
  REPOSITORY_ROOT,
  "artifacts/acceptance/LOOP-004"
);
const GOLDEN_ROOT = join(REPOSITORY_ROOT, "packages/test-fixtures/golden/v1");
const GOLDEN_MANIFEST_PATH = join(GOLDEN_ROOT, "manifest.json");
const REGISTRY_PATH = join(REPOSITORY_ROOT, "quality/work-items.json");
const LEDGER_PATH = join(REPOSITORY_ROOT, "quality/evidence-ledger.json");
const PAGE_TIMEOUT_MS = 45_000;
const START_TIMEOUT_MS = 20_000;
const SETTLEMENT_WINDOW_MS = 1_000;
const MAX_TEXT = 80_000;
const SHA256 = /^[a-f0-9]{64}$/;
const PREFLIGHT_RUN_ID = /^preflight-[0-9]{8}t[0-9]{9}z$/;
const CERTIFICATION_RUN_ID =
  /^(?:producer|independent-review)-certification-[0-9]{8}t[0-9]{9}z$/;
const REQUIRED_EVIDENCE = Object.freeze(["R", "P", "A", "C", "V", "F", "M"]);
const REQUIRED_DIAGNOSTICS = Object.freeze([
  "consoleMessages",
  "pageErrors",
  "failedRequests",
  "errorResponses",
  "crashes"
]);
const PROHIBITED_WATCH_CONTROLS = Object.freeze([
  /^Substitute$/i,
  /^Sub .+ for .+$/i,
  /^Change coverage$/i,
  /^Change tempo$/i,
  /^Next checkpoint$/i
]);

function now() {
  return new Date().toISOString();
}

function timestamp(date = new Date()) {
  return date
    .toISOString()
    .replaceAll("-", "")
    .replaceAll(":", "")
    .replace(".", "")
    .toLowerCase();
}

function sha256Bytes(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function sha256File(path) {
  return sha256Bytes(await readFile(path));
}

function jsonText(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function jsonDigest(value) {
  return sha256Bytes(jsonText(value));
}

async function writeJson(path, value, options = undefined) {
  await writeFile(path, jsonText(value), options);
}

async function exists(path) {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}

function isWithin(parent, candidate) {
  const path = relative(resolve(parent), resolve(candidate));
  return path === "" || (!path.startsWith(`..${sep}`) && path !== "..");
}

function errorRecord(error) {
  return error instanceof Error
    ? { name: error.name, message: error.message, stack: error.stack }
    : { message: String(error) };
}

export function preflightRunId(date = new Date()) {
  return `preflight-${timestamp(date)}`;
}

export function certificationRunId(role, date = new Date()) {
  assert.ok(
    role === "producer" || role === "independent-review",
    `Unknown LOOP-004 certification role: ${role}`
  );
  return `${role}-certification-${timestamp(date)}`;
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
    "build-fingerprint",
    "evidence-fingerprint",
    "implementer",
    "reviewer",
    "run-id",
    "source-frozen",
    "full-visual-matrix",
    "visual-review"
  ]);
  for (const key of Object.keys(values)) {
    assert.ok(allowed.has(key), `Unknown argument: --${key}`);
  }
  return values;
}

export function validateScenario(scenario) {
  assert.equal(scenario?.schemaVersion, 1);
  assert.equal(scenario?.taskId, "LOOP-004");
  assert.equal(scenario?.scenarioId, "loop004-watch-completion");
  assert.deepEqual(scenario?.requiredEvidence, REQUIRED_EVIDENCE);
  assert.deepEqual(scenario?.requiredDiagnostics, REQUIRED_DIAGNOSTICS);
  assert.equal(
    scenario?.fixture?.goldenMember,
    "regular-season-due-game/mode-watch.sqlite.gz"
  );
  assert.equal(scenario?.journey?.length, 7);
  assert.deepEqual(scenario?.visualMatrix?.zoomPercents, [100, 125, 150, 200]);
  assert.deepEqual(scenario?.visualMatrix?.states, [
    "watch-started",
    "watch-after-segment",
    "watch-final-recap",
    "watch-relaunch-final"
  ]);
  assert.equal(scenario?.visualMatrix?.viewports?.length, 5);
  assert.match(
    scenario?.observabilityContract?.exactGameIdentity ?? "",
    /identical non-empty game ID/i
  );
  assert.match(
    scenario?.observabilityContract?.rapidActivationRule ?? "",
    /one accepted segment transition/i
  );
  assert.match(
    scenario?.observabilityContract?.watchControlRule ?? "",
    /absent rather than permanently disabled/i
  );
  assert.match(
    scenario?.observabilityContract?.finalRule ?? "",
    /data-game-state=persisted/
  );
  assert.match(
    scenario?.executionModes?.preflight?.outputRule ?? "",
    /Never create artifacts\/acceptance/i
  );
  assert.match(
    scenario?.executionModes?.certification?.outputRule ?? "",
    /schema-v2 manifest/i
  );
  return scenario;
}

export function indexGoldenMembers(manifest) {
  assert.equal(manifest?.schemaVersion, 1);
  assert.ok(
    Array.isArray(manifest?.members),
    "Golden manifest must expose canonical members"
  );
  const goldenByPath = new Map();
  for (const member of manifest.members) {
    assert.ok(
      typeof member?.relativePath === "string" &&
        member.relativePath.length > 0,
      "Golden member omitted relativePath"
    );
    assert.match(member?.sha256 ?? "", SHA256);
    assert.match(member?.sourceSha256 ?? "", SHA256);
    assert.equal(
      goldenByPath.has(member.relativePath),
      false,
      `Duplicate golden member ${member.relativePath}`
    );
    goldenByPath.set(member.relativePath, member);
  }
  return goldenByPath;
}

export function resolveRunLayout({
  mode,
  repositoryRoot = REPOSITORY_ROOT,
  scratchRoot,
  buildFingerprint,
  evidenceFingerprint,
  packageSha256,
  runId,
  sourceFrozen = false
}) {
  assert.ok(
    mode === "preflight" || mode === "certification",
    `Unknown mode: ${mode}`
  );
  const acceptanceRoot = join(repositoryRoot, "artifacts/acceptance/LOOP-004");
  if (mode === "preflight") {
    assert.ok(
      scratchRoot,
      "Preflight requires an explicit disposable --scratch-root"
    );
    assert.ok(
      isAbsolute(scratchRoot),
      "Preflight scratch root must be absolute"
    );
    assert.ok(
      !isWithin(join(repositoryRoot, "artifacts/acceptance"), scratchRoot)
    );
    const selectedRunId = runId ?? preflightRunId();
    assert.match(selectedRunId, PREFLIGHT_RUN_ID);
    const runDirectory = join(resolve(scratchRoot), `loop004-${selectedRunId}`);
    return {
      mode,
      runId: selectedRunId,
      runDirectory,
      resultName: "loop004-preflight-summary.json",
      resultPath: join(runDirectory, "loop004-preflight-summary.json"),
      acceptanceRoot,
      immutable: false
    };
  }
  assert.equal(sourceFrozen, true, "Certification requires --source-frozen");
  assert.match(buildFingerprint ?? "", SHA256);
  assert.match(evidenceFingerprint ?? "", SHA256);
  assert.match(packageSha256 ?? "", SHA256);
  assert.match(runId ?? "", CERTIFICATION_RUN_ID);
  return {
    mode,
    runId,
    buildFingerprint,
    evidenceFingerprint,
    runDirectory: join(acceptanceRoot, evidenceFingerprint, runId),
    resultName: "manifest.json",
    resultPath: join(
      acceptanceRoot,
      evidenceFingerprint,
      runId,
      "manifest.json"
    ),
    acceptanceRoot,
    immutable: true
  };
}

export async function prepareRunDirectory(layout) {
  if (layout.mode === "preflight") {
    assert.ok(!isWithin(layout.acceptanceRoot, layout.runDirectory));
    await mkdir(layout.runDirectory, { recursive: true });
  } else {
    assert.ok(isWithin(layout.acceptanceRoot, layout.runDirectory));
    await mkdir(dirname(layout.runDirectory), { recursive: true });
    await mkdir(layout.runDirectory);
  }
  await mkdir(join(layout.runDirectory, "profiles"), { recursive: true });
  await mkdir(join(layout.runDirectory, "captures"), { recursive: true });
  await mkdir(join(layout.runDirectory, "evidence"), { recursive: true });
  return layout;
}

function failureList(checks) {
  return checks.filter(([, passed]) => !passed).map(([name]) => name);
}

export function evaluateExactIdentity(identity) {
  const fields = [
    "homeSelectedGameId",
    "homeRequestedGameId",
    "scheduleSelectedGameId",
    "scheduleRequestedGameId",
    "sessionGameId",
    "scheduleFinalGameId",
    "reopenedRecapGameId",
    "relaunchRecapGameId"
  ];
  const values = fields.map((field) => identity?.[field]);
  const failures = [];
  if (identity?.startClickCount !== 1)
    failures.push("START_CLICK_COUNT_NOT_ONE");
  for (let index = 0; index < fields.length; index += 1) {
    if (typeof values[index] !== "string" || values[index].length === 0) {
      failures.push(`MISSING_IDENTITY:${fields[index]}`);
    }
  }
  if (values.some((value) => value !== values[0]))
    failures.push("IDENTITY_MISMATCH");
  return { passed: failures.length === 0, failures, gameId: values[0] };
}

function progressOrdinal(observation) {
  if (
    !Number.isInteger(observation?.period) ||
    !Number.isInteger(observation?.clockSecondsRemaining)
  ) {
    return Number.NaN;
  }
  return (
    (observation.period - 1) * 1_200 +
    (1_200 - observation.clockSecondsRemaining)
  );
}

export function evaluateSegmentProgression(before, after) {
  const checks = [
    [
      "MISSING_GAME_ID",
      typeof before?.gameId === "string" && before.gameId.length > 0
    ],
    ["GAME_ID_CHANGED", before?.gameId === after?.gameId],
    ["CLOCK_DID_NOT_ADVANCE", progressOrdinal(after) > progressOrdinal(before)],
    ["HOME_SCORE_REGRESSED", after?.homeScore >= before?.homeScore],
    ["AWAY_SCORE_REGRESSED", after?.awayScore >= before?.awayScore],
    [
      "HOME_POSSESSIONS_REGRESSED",
      after?.homePossessions >= before?.homePossessions
    ],
    [
      "AWAY_POSSESSIONS_REGRESSED",
      after?.awayPossessions >= before?.awayPossessions
    ],
    ["PLAY_LOG_REGRESSED", after?.playLogCount >= before?.playLogCount],
    [
      "PLAY_LOG_DID_NOT_ADVANCE",
      after?.playLogCount > before?.playLogCount ||
        after?.latestPlay !== before?.latestPlay
    ],
    ["VISIBLE_ERROR", !after?.visibleError],
    ["REVEAL_NOT_REENABLED", after?.revealEnabled === true]
  ];
  const failures = failureList(checks);
  return {
    passed: failures.length === 0,
    failures,
    progressDelta: progressOrdinal(after) - progressOrdinal(before)
  };
}

export function evaluateRapidActivation(witness) {
  const progression = evaluateSegmentProgression(
    witness?.before,
    witness?.after
  );
  const failures = [...progression.failures];
  if (witness?.gestureClickCount !== 2)
    failures.push("RAPID_GESTURE_NOT_DOUBLE_ACTIVATION");
  if (witness?.acceptedTransitions !== 1)
    failures.push("RAPID_ACTIVATION_ACCEPTED_MULTIPLE_TRANSITIONS");
  if (witness?.stableAfterSettlement !== true)
    failures.push("STATE_CHANGED_AFTER_SETTLEMENT");
  if (!(witness?.expectedPossessionDelta > 0))
    failures.push("MISSING_EXPECTED_SEGMENT_DELTA");
  if (witness?.observedPossessionDelta !== witness?.expectedPossessionDelta)
    failures.push("RAPID_ACTIVATION_POSSESSION_DELTA_MISMATCH");
  return { passed: failures.length === 0, failures, progression };
}

export function evaluatePersistence(persistence) {
  const failures = [];
  for (const field of ["before", "after", "afterRelaunch"]) {
    const witness = persistence?.[field];
    if (!SHA256.test(witness?.sha256 ?? ""))
      failures.push(`MISSING_DIGEST:${field}`);
    if (!(witness?.entryCount > 0)) failures.push(`EMPTY_TREE:${field}`);
    if (!(witness?.byteCount > 0)) failures.push(`EMPTY_BYTES:${field}`);
  }
  if (persistence?.before?.sha256 === persistence?.after?.sha256)
    failures.push("SAVE_DID_NOT_CHANGE");
  if (persistence?.after?.sha256 !== persistence?.afterRelaunch?.sha256)
    failures.push("RELAUNCH_DIGEST_MISMATCH");
  if (persistence?.firstProcessFullyStopped !== true)
    failures.push("HASHED_BEFORE_FIRST_PROCESS_STOPPED");
  if (persistence?.relaunchProcessFullyStopped !== true)
    failures.push("HASHED_BEFORE_RELAUNCH_PROCESS_STOPPED");
  return { passed: failures.length === 0, failures };
}

function visualKey(witness) {
  return `${witness.state}:${witness.viewport.width}x${witness.viewport.height}:${witness.zoomPercent}`;
}

export function evaluateVisualWitnesses(
  scenario,
  witnesses,
  implementer,
  { captureOnly = false } = {}
) {
  const expected = new Set();
  for (const state of scenario.visualMatrix.states) {
    for (const viewport of scenario.visualMatrix.viewports) {
      for (const zoomPercent of scenario.visualMatrix.zoomPercents) {
        expected.add(
          `${state}:${viewport.width}x${viewport.height}:${zoomPercent}`
        );
      }
    }
  }
  const failures = [];
  const actual = new Map();
  const captures = new Set();
  for (const witness of witnesses ?? []) {
    const key = visualKey(witness);
    if (actual.has(key)) failures.push(`DUPLICATE_VISUAL:${key}`);
    const imageKey = [
      witness.state,
      witness.viewport.width,
      witness.viewport.height,
      witness.sha256
    ].join(":");
    if (captures.has(imageKey)) failures.push(`DUPLICATE_ZOOM_IMAGE:${key}`);
    captures.add(imageKey);
    actual.set(key, witness);
  }
  for (const key of expected) {
    const witness = actual.get(key);
    if (!witness) {
      failures.push(`MISSING_VISUAL:${key}`);
      continue;
    }
    if (!witness.path?.trim()) failures.push(`MISSING_VISUAL_PATH:${key}`);
    if (!SHA256.test(witness.sha256 ?? ""))
      failures.push(`MISSING_VISUAL_DIGEST:${key}`);
    if (witness.fullPage !== true) failures.push(`VISUAL_NOT_FULL_PAGE:${key}`);
    const metrics = watchZoomMetrics(witness.viewport, witness.zoomPercent);
    if (
      witness.cssViewport?.width !== metrics.width ||
      witness.cssViewport?.height !== metrics.height ||
      witness.deviceScaleFactor !== metrics.deviceScaleFactor
    ) {
      failures.push(`VISUAL_ZOOM_MISMATCH:${key}`);
    }
    if (!(
      witness.imageSize?.width >= witness.viewport.width - 1 &&
      witness.imageSize?.height >= witness.viewport.height - 1
    )) {
      failures.push(`CLIPPED_VISUAL:${key}`);
    }
    if (witness.captureStatus !== "COMPLETE")
      failures.push(`VISUAL_CAPTURE_INCOMPLETE:${key}`);
    if (captureOnly) {
      if (
        witness.reviewStatus !== "PENDING" ||
        witness.reviewerVerdict !== null ||
        witness.reviewer !== null
      )
        failures.push(`PREFLIGHT_REVIEW_CLAIM:${key}`);
      if (!Array.isArray(witness.issues) || witness.issues.length > 0)
        failures.push(`VISUAL_HAS_ISSUES:${key}`);
      continue;
    }
    if (
      witness.reviewStatus !== "APPROVED" ||
      witness.reviewerVerdict !== "PASS"
    ) {
      failures.push(`VISUAL_NOT_APPROVED:${key}`);
    }
    if (!witness.reviewer?.trim())
      failures.push(`MISSING_VISUAL_REVIEWER:${key}`);
    if (witness.reviewer === implementer)
      failures.push(`VISUAL_SELF_REVIEW:${key}`);
    if (!Array.isArray(witness.issues) || witness.issues.length > 0)
      failures.push(`VISUAL_HAS_ISSUES:${key}`);
  }
  for (const key of actual.keys()) {
    if (!expected.has(key)) failures.push(`UNDECLARED_VISUAL:${key}`);
  }
  return {
    passed: failures.length === 0,
    failures,
    expectedCount: expected.size,
    actualCount: actual.size
  };
}

export function evaluateDiagnostics(diagnostics) {
  const consoleErrors = (diagnostics?.consoleMessages ?? []).filter(
    (item) => item.type === "error"
  );
  const failures = [];
  if (consoleErrors.length > 0) failures.push("CONSOLE_ERROR");
  if ((diagnostics?.pageErrors ?? []).length > 0) failures.push("PAGE_ERROR");
  if ((diagnostics?.failedRequests ?? []).length > 0)
    failures.push("FAILED_REQUEST");
  if ((diagnostics?.errorResponses ?? []).length > 0)
    failures.push("ERROR_RESPONSE");
  if ((diagnostics?.crashes ?? []).length > 0) failures.push("RENDERER_CRASH");
  return { passed: failures.length === 0, failures, consoleErrors };
}

export function evaluateCleanup(cleanup) {
  const failures = [];
  for (const [index, launch] of (cleanup?.launches ?? []).entries()) {
    if (!launch.processExited)
      failures.push(`OWNED_PROCESS_STILL_RUNNING:${index}`);
    if (!launch.portClosed) failures.push(`DEBUG_PORT_STILL_OPEN:${index}`);
    if (!launch.profileInsideRunRoot)
      failures.push(`PROFILE_OUTSIDE_RUN_ROOT:${index}`);
    if (launch.forced) failures.push(`FORCED_TERMINATION:${index}`);
    if (launch.forwardingProcessesStarted !== 0)
      failures.push(`FORWARDING_PROCESS_STARTED:${index}`);
  }
  if ((cleanup?.launches ?? []).length !== 2)
    failures.push("MISSING_PROCESS_LIFECYCLE");
  return { passed: failures.length === 0, failures };
}

export function evaluateShortcutClaims(trace) {
  const failures = [];
  if (
    trace?.inputMode !== "playwright-visible-control-over-packaged-electron-cdp"
  )
    failures.push("NON_PACKAGED_VISIBLE_INPUT");
  for (const field of [
    "directMutationCalls",
    "directStateInjections",
    "directNativeCommandCalls",
    "shortcutCalls"
  ]) {
    if (trace?.[field] !== 0) failures.push(`SHORTCUT:${field}`);
  }
  return { passed: failures.length === 0, failures };
}

export function evaluateWatchFinal(final, sessionGameId) {
  const failures = failureList([
    [
      "FINAL_IDENTITY_MISMATCH",
      Boolean(sessionGameId) && final?.gameId === sessionGameId
    ],
    ["FINAL_FLOW_NOT_RECAP", final?.dataFlowStep === "recap"],
    ["FINAL_STATE_NOT_PERSISTED", final?.dataGameState === "persisted"],
    [
      "BOX_SCORE_INCOMPLETE",
      final?.teamBoxCount === 2 && final?.playerLineCount > 0
    ],
    ["BOX_SCORE_MISMATCH", final?.boxScoreTotalsMatch === true],
    [
      "INVALID_FINAL_SCORE",
      Number.isInteger(final?.homeScore) &&
        Number.isInteger(final?.awayScore) &&
        final.homeScore !== final.awayScore
    ],
    [
      "FINAL_PLAY_MISMATCH",
      final?.latestPlay ===
        `Game ended ${final?.homeScore}-${final?.awayScore}.`
    ],
    ["MISSING_RAPID_FINISH", final?.gestureClickCount === 2],
    ["FINISH_REQUEST_COUNT_NOT_ONE", final?.finishRequestCount === 1],
    ["LATE_FINISH_ERROR", final?.lateErrorVisible === false],
    ["SCHEDULE_FINAL_MISMATCH", final?.scheduleScoreMatches === true],
    ["RELAUNCH_FINAL_MISMATCH", final?.relaunchScoreMatches === true]
  ]);
  return { passed: failures.length === 0, failures };
}

export function evaluateWatchCandidate(input) {
  return evaluateWatchRun({
    ...input,
    preflight: false,
    fullVisualMatrix: true
  });
}

export function evaluateWatchPreflight(input) {
  return evaluateWatchRun({ ...input, preflight: true });
}

function evaluateWatchRun({
  scenario,
  identity,
  segments,
  rapidActivation,
  controls,
  final,
  persistence,
  visuals,
  diagnostics,
  cleanup,
  trace,
  implementer,
  downstream,
  preflight = false,
  fullVisualMatrix = true
}) {
  const captureScenario =
    preflight && !fullVisualMatrix
      ? {
          ...scenario,
          visualMatrix: {
            ...scenario.visualMatrix,
            viewports: [{ width: 1280, height: 800 }],
            zoomPercents: [100]
          }
        }
      : scenario;
  const checks = {
    identity: evaluateExactIdentity(identity),
    firstSegment: evaluateSegmentProgression(
      segments?.before,
      segments?.afterFirst
    ),
    rapidActivation: evaluateRapidActivation(rapidActivation),
    controls: {
      passed:
        controls?.revealVisible === true &&
        controls?.finishVisible === true &&
        controls?.cancelVisible === true &&
        controls?.prohibitedVisibleCount === 0,
      failures: failureList([
        ["MISSING_REVEAL_CONTROL", controls?.revealVisible === true],
        ["MISSING_FINISH_CONTROL", controls?.finishVisible === true],
        ["MISSING_CANCEL_CONTROL", controls?.cancelVisible === true],
        [
          "INAPPLICABLE_COACHING_CONTROL_VISIBLE",
          controls?.prohibitedVisibleCount === 0
        ]
      ])
    },
    final: evaluateWatchFinal(final, identity?.sessionGameId),
    persistence: evaluatePersistence(persistence),
    downstream: evaluateDownstream(downstream, identity?.sessionGameId, {
      home: final?.homeScore,
      away: final?.awayScore
    }),
    visuals: evaluateVisualWitnesses(captureScenario, visuals, implementer, {
      captureOnly: preflight
    }),
    diagnostics: evaluateDiagnostics(diagnostics),
    cleanup: evaluateCleanup(cleanup),
    shortcuts: evaluateShortcutClaims(trace)
  };
  const failures = Object.entries(checks).flatMap(([name, check]) =>
    check.passed ? [] : check.failures.map((failure) => `${name}:${failure}`)
  );
  return { passed: failures.length === 0, failures, checks };
}

async function digestExternalTree(root) {
  const entries = [];
  let byteCount = 0;
  async function visit(directory) {
    const children = await readdir(directory, { withFileTypes: true });
    children.sort((left, right) => left.name.localeCompare(right.name));
    for (const child of children) {
      const path = join(directory, child.name);
      const relativePath = relative(root, path).split(sep).join("/");
      const stat = await lstat(path);
      if (child.isDirectory()) {
        entries.push({
          path: `${relativePath}/`,
          kind: "directory",
          mode: stat.mode
        });
        await visit(path);
      } else if (child.isSymbolicLink()) {
        entries.push({
          path: relativePath,
          kind: "symlink",
          target: await readlink(path),
          mode: stat.mode
        });
      } else if (child.isFile()) {
        const bytes = await readFile(path);
        byteCount += bytes.length;
        entries.push({
          path: relativePath,
          kind: "file",
          mode: stat.mode,
          bytes: bytes.length,
          sha256: sha256Bytes(bytes)
        });
      }
    }
  }
  await visit(root);
  return {
    sha256: sha256Bytes(jsonText(entries)),
    entryCount: entries.length,
    byteCount,
    entries
  };
}

async function reservePort() {
  const server = createServer();
  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  await new Promise((resolveClose, rejectClose) =>
    server.close((error) => (error ? rejectClose(error) : resolveClose()))
  );
  return address.port;
}

async function portIsClosed(port) {
  try {
    await fetch(`http://127.0.0.1:${port}/json/version`, {
      signal: AbortSignal.timeout(500)
    });
    return false;
  } catch {
    return true;
  }
}

async function waitForPortClosed(port, timeoutMs = 8_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await portIsClosed(port)) return true;
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  return portIsClosed(port);
}

async function waitForExit(child, timeoutMs = 8_000) {
  if (child.exitCode !== null || child.signalCode !== null) return true;
  await Promise.race([
    new Promise((resolveExit) => child.once("exit", resolveExit)),
    new Promise((resolveTimeout) =>
      setTimeout(resolveTimeout, timeoutMs).unref()
    )
  ]);
  return child.exitCode !== null || child.signalCode !== null;
}

async function terminateOwnedProcess(child) {
  let forced = false;
  if (child.exitCode === null && child.signalCode === null) {
    // Let Electron close its owned services before touching the process group.
    child.kill("SIGTERM");
    await waitForExit(child);
  }
  if (child.exitCode === null && child.signalCode === null) {
    forced = true;
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
    await waitForExit(child);
  }
  return forced;
}

async function launchPackagedApp({ executable, profilePath }) {
  const { chromium } = await import("playwright-core");
  const port = await reservePort();
  let stdout = "";
  let stderr = "";
  let processError;
  const child = spawn(
    executable,
    [
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profilePath}`,
      "--no-first-run"
    ],
    {
      cwd: dirname(executable),
      detached: true,
      env: { ...process.env, NODE_ENV: "production" },
      shell: false,
      stdio: ["ignore", "pipe", "pipe"]
    }
  );
  child.stdout.on("data", (chunk) => {
    stdout = `${stdout}${String(chunk)}`.slice(-256 * 1024);
  });
  child.stderr.on("data", (chunk) => {
    stderr = `${stderr}${String(chunk)}`.slice(-256 * 1024);
  });
  child.on("error", (error) => {
    processError = error;
  });
  let browser;
  try {
    const deadline = Date.now() + PAGE_TIMEOUT_MS;
    let cdpReady = false;
    while (Date.now() < deadline) {
      if (processError !== undefined) throw processError;
      assert.equal(
        child.exitCode,
        null,
        `Packaged Electron exited before CDP was ready: ${stderr}`
      );
      try {
        const response = await fetch(`http://127.0.0.1:${port}/json/list`);
        if (
          response.ok &&
          (await response.json()).some((item) => item.type === "page")
        ) {
          cdpReady = true;
          break;
        }
      } catch {
        // The owned renderer is still starting.
      }
      await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    }
    assert.equal(cdpReady, true, "Packaged Electron CDP readiness timed out");
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, {
      timeout: PAGE_TIMEOUT_MS
    });
    const page = browser.contexts().flatMap((context) => context.pages())[0];
    assert.ok(page, "Packaged Electron exposed no renderer page");
    page.setDefaultTimeout(PAGE_TIMEOUT_MS);
    const diagnostics = Object.fromEntries(
      REQUIRED_DIAGNOSTICS.map((key) => [key, []])
    );
    page.on("console", (message) =>
      diagnostics.consoleMessages.push({
        at: now(),
        type: message.type(),
        text: message.text()
      })
    );
    page.on("pageerror", (error) =>
      diagnostics.pageErrors.push({ at: now(), ...errorRecord(error) })
    );
    page.on("requestfailed", (request) =>
      diagnostics.failedRequests.push({
        at: now(),
        method: request.method(),
        url: request.url(),
        failure: request.failure()
      })
    );
    page.on("response", (response) => {
      if (response.status() >= 400) {
        diagnostics.errorResponses.push({
          at: now(),
          status: response.status(),
          url: response.url()
        });
      }
    });
    page.on("crash", () => diagnostics.crashes.push({ at: now() }));
    await page.locator("body").waitFor({ state: "visible" });
    await page.waitForFunction(() => {
      const text = document.body.innerText;
      const loading =
        /Loading save|Loading dynasty control|Loading your dynasty/i.test(text);
      return (
        !loading &&
        [...document.querySelectorAll("button")].some(
          (button) => button.textContent?.trim() === "Home"
        )
      );
    });
    return {
      browser,
      child,
      diagnostics,
      page,
      port,
      startedAt: now(),
      output: () => ({ stdout, stderr })
    };
  } catch (error) {
    await browser?.close().catch(() => undefined);
    await terminateOwnedProcess(child);
    await waitForPortClosed(port);
    throw error;
  }
}

async function stopPackagedApp(session, profilePath, profileRoot) {
  if (!session) return undefined;
  await session.browser.close().catch(() => undefined);
  const forced = await terminateOwnedProcess(session.child);
  return {
    pid: session.child.pid,
    processExited:
      session.child.exitCode !== null || session.child.signalCode !== null,
    exitCode: session.child.exitCode,
    signal: session.child.signalCode,
    forced,
    port: session.port,
    portClosed: await waitForPortClosed(session.port),
    profilePath,
    profileInsideRunRoot: isWithin(profileRoot, profilePath),
    forwardingProcessesStarted: 0,
    completedAt: now(),
    ...session.output()
  };
}

async function createProfileDatabase({ profilePath, member, goldenByPath }) {
  const saveRoot = join(profilePath, "save-data");
  await mkdir(saveRoot, { recursive: true });
  const compressed = await readFile(join(GOLDEN_ROOT, member));
  const golden = goldenByPath.get(member);
  assert.ok(golden, `Golden manifest omitted ${member}`);
  assert.equal(
    sha256Bytes(compressed),
    golden.sha256,
    `${member} compressed digest changed`
  );
  const decoded = gunzipSync(compressed);
  assert.equal(
    sha256Bytes(decoded),
    golden.sourceSha256,
    `${member} decoded digest changed`
  );
  await writeFile(join(saveRoot, "cbb-dynasty.sqlite"), decoded, {
    flag: "wx"
  });
  return {
    saveRoot,
    decodedSha256: sha256Bytes(decoded),
    bytes: decoded.length
  };
}

async function navigateTo(page, entry) {
  const control = page.getByRole("button", { name: entry, exact: true });
  assert.equal(
    await control.count(),
    1,
    `Expected one visible ${entry} destination`
  );
  await control.click();
  if (entry === "Schedule") {
    await page
      .locator("li[data-game-id]")
      .first()
      .waitFor({ state: "visible" });
  } else if (entry === "Home") {
    await page
      .locator(".next-game-panel__actions")
      .waitFor({ state: "visible" });
  }
}

async function scheduledCandidates(page, final = false) {
  const suffix = final ? "box score" : "game preview";
  const buttons = page.getByRole("button", {
    name: new RegExp(`^Open Day \\d+ .+ ${suffix}$`, "i")
  });
  const candidates = [];
  for (let index = 0; index < (await buttons.count()); index += 1) {
    const locator = buttons.nth(index);
    if (!(await locator.isVisible()) || !(await locator.isEnabled())) continue;
    const observation = await locator.evaluate((element) => {
      const item = element.closest("li[data-game-id]");
      return {
        accessibleName:
          element.getAttribute("aria-label") ??
          element.textContent?.trim() ??
          "",
        gameId: item?.getAttribute("data-game-id") ?? "",
        itemText: item?.textContent?.trim() ?? "",
        scoreText:
          item?.querySelector(".season-game-score")?.textContent?.trim() ?? ""
      };
    });
    const match = observation.accessibleName.match(
      new RegExp(`^Open Day (\\d+) (.+) ${suffix}$`, "i")
    );
    assert.ok(
      match,
      `Unexpected Schedule accessible name: ${observation.accessibleName}`
    );
    assert.ok(observation.gameId, "Schedule item omitted data-game-id");
    candidates.push({
      ...observation,
      day: Number.parseInt(match[1], 10),
      opponentName: match[2],
      locator
    });
  }
  return candidates;
}

async function selectWatch(page) {
  const radio = page.getByRole("radio", { name: /Watch/i });
  assert.equal(await radio.count(), 1, "Expected one Watch radio");
  const label = page
    .locator(".live-game-mode-picker label")
    .filter({ has: radio });
  assert.equal(
    await label.count(),
    1,
    "Expected a label associated with Watch"
  );
  await label.click();
  assert.equal(await radio.isChecked(), true, "Watch did not become checked");
  const start = page.getByRole("button", { name: /^Start Watch$/i });
  assert.equal(await start.count(), 1, "Expected one Start Watch control");
  assert.equal(await start.isVisible(), true);
  assert.equal(await start.isEnabled(), true);
  const requestedGameId = await start.getAttribute("data-game-id");
  assert.ok(requestedGameId, "Start Watch omitted data-game-id");
  return { start, requestedGameId };
}

async function openHomeExactPreview(page) {
  await navigateTo(page, "Home");
  const homeAction = page
    .locator(".next-game-panel__actions")
    .getByRole("button", { name: /^Open Day \d+ .+ game preview$/i });
  assert.equal(
    await homeAction.count(),
    1,
    "Home did not expose exactly one next-game action"
  );
  const accessibleName = await homeAction.getAttribute("aria-label");
  assert.ok(
    accessibleName,
    "Home next-game action omitted its accessible name"
  );
  await navigateTo(page, "Schedule");
  const counterparts = (await scheduledCandidates(page)).filter(
    (candidate) => candidate.accessibleName === accessibleName
  );
  assert.equal(
    counterparts.length,
    1,
    "Home identity did not map to one Schedule row"
  );
  await navigateTo(page, "Home");
  const exact = page
    .locator(".next-game-panel__actions")
    .getByRole("button", { name: accessibleName, exact: true });
  await exact.click();
  await page.locator(".live-game-launch").waitFor({ state: "visible" });
  const watch = await selectWatch(page);
  return { selected: counterparts[0], ...watch };
}

async function closePreview(page, entry) {
  const close = page.getByRole("button", {
    name: new RegExp(`^Return to ${entry}$`, "i")
  });
  assert.equal(
    await close.count(),
    1,
    `Expected one Return to ${entry} control`
  );
  await close.click();
  await page.locator(".live-game-launch").waitFor({ state: "hidden" });
}

function parseClock(clockText) {
  const match = clockText.match(/^(\d+):(\d{2})$/);
  assert.ok(match, `Unexpected visible game clock: ${clockText}`);
  return Number.parseInt(match[1], 10) * 60 + Number.parseInt(match[2], 10);
}

export function parseWatchPhase(phase) {
  if (/^ready$/i.test(phase)) return 0;
  const match = phase.match(/^Period\s+([1-9]\d*)$/i);
  assert.ok(match, `Unexpected Watch phase: ${phase}`);
  return Number.parseInt(match[1], 10);
}

async function readWatchSnapshot(page) {
  const scoreboard = page.locator(".game-scoreboard[data-game-id]");
  await scoreboard.waitFor({ state: "visible", timeout: START_TIMEOUT_MS });
  const phase = (
    await scoreboard.locator(".game-scoreboard__phase").innerText()
  ).trim();
  const period = parseWatchPhase(phase);
  const scores = await scoreboard
    .locator(".game-scoreboard__team > strong")
    .allInnerTexts();
  assert.equal(scores.length, 2, "Scoreboard did not expose two scores");
  const possessionRow = page.locator(".gamecast-preview dl > div").filter({
    has: page.locator("dt", { hasText: /^Possessions$/ })
  });
  assert.equal(
    await possessionRow.count(),
    1,
    "Gamecast did not expose one Possessions row"
  );
  const possessionText = (await possessionRow.locator("dd").innerText()).trim();
  const possessionMatch = possessionText.match(/^(\d+)\s*\/\s*(\d+)$/);
  assert.ok(possessionMatch, `Unexpected possessions value: ${possessionText}`);
  const playItems = page.locator(".play-by-play-preview ol li");
  const playLogCount = await playItems.count();
  const latestPlay =
    playLogCount > 0 ? (await playItems.first().innerText()).trim() : "";
  const visibleErrors = await page
    .locator("[role='alert'], .live-game-command-status")
    .filter({ hasText: /failed|error|conflict|stale/i })
    .allInnerTexts();
  const reveal = page.getByRole("button", { name: /^Reveal next segment$/i });
  return {
    capturedAt: now(),
    gameId: await scoreboard.getAttribute("data-game-id"),
    period,
    clockSecondsRemaining: parseClock(
      (
        await scoreboard.locator(".game-scoreboard__clock > strong").innerText()
      ).trim()
    ),
    homeScore: Number.parseInt(scores[0].trim(), 10),
    awayScore: Number.parseInt(scores[1].trim(), 10),
    homePossessions: Number.parseInt(possessionMatch[1], 10),
    awayPossessions: Number.parseInt(possessionMatch[2], 10),
    playLogCount,
    latestPlay,
    visibleError: visibleErrors.join("\n").trim() || undefined,
    revealEnabled: (await reveal.count()) === 1 && (await reveal.isEnabled())
  };
}

async function waitForSegmentProgress(page, before) {
  await page.waitForFunction(
    ({ beforePeriod, beforeClock, beforeGameId }) => {
      const scoreboard = document.querySelector(
        ".game-scoreboard[data-game-id]"
      );
      const phase =
        scoreboard?.querySelector(".game-scoreboard__phase")?.textContent ?? "";
      const period = Number.parseInt(
        phase.match(/Period\s+(\d+)/i)?.[1] ?? "0",
        10
      );
      const clockText =
        scoreboard
          ?.querySelector(".game-scoreboard__clock > strong")
          ?.textContent?.trim() ?? "";
      const match = clockText.match(/^(\d+):(\d{2})$/);
      const clock = match
        ? Number.parseInt(match[1], 10) * 60 + Number.parseInt(match[2], 10)
        : 1_200;
      const beforeOrdinal = (beforePeriod - 1) * 1_200 + (1_200 - beforeClock);
      const afterOrdinal = (period - 1) * 1_200 + (1_200 - clock);
      const reveal = [...document.querySelectorAll("button")].find(
        (button) => button.textContent?.trim() === "Reveal next segment"
      );
      return (
        scoreboard?.getAttribute("data-game-id") === beforeGameId &&
        afterOrdinal > beforeOrdinal &&
        reveal instanceof HTMLButtonElement &&
        !reveal.disabled
      );
    },
    {
      beforePeriod: before.period,
      beforeClock: before.clockSecondsRemaining,
      beforeGameId: before.gameId
    }
  );
  return readWatchSnapshot(page);
}

async function observeWatchControls(page) {
  const reveal = page.getByRole("button", { name: /^Reveal next segment$/i });
  const finish = page.getByRole("button", {
    name: /^(?:Sim to final|Save final)$/i
  });
  const cancel = page.getByRole("button", { name: /^Cancel session$/i });
  let prohibitedVisibleCount = 0;
  for (const name of PROHIBITED_WATCH_CONTROLS) {
    const controls = page.getByRole("button", { name });
    for (let index = 0; index < (await controls.count()); index += 1) {
      if (await controls.nth(index).isVisible()) prohibitedVisibleCount += 1;
    }
  }
  return {
    revealVisible: (await reveal.count()) === 1 && (await reveal.isVisible()),
    finishVisible: (await finish.count()) === 1 && (await finish.isVisible()),
    cancelVisible: (await cancel.count()) === 1 && (await cancel.isVisible()),
    prohibitedVisibleCount
  };
}

// Browser zoom reduces the CSS viewport and scales layout pixels. Pinch zoom
// via setPageScaleFactor leaves Playwright full-page captures unchanged.
export function watchZoomMetrics(viewport, zoomPercent) {
  const deviceScaleFactor = zoomPercent / 100;
  return {
    width: Math.round(viewport.width / deviceScaleFactor),
    height: Math.round(viewport.height / deviceScaleFactor),
    deviceScaleFactor,
    mobile: false
  };
}

async function captureVisualMatrix({
  page,
  browser,
  captureRoot,
  state,
  scenario,
  fullMatrix
}) {
  const viewports = fullMatrix
    ? scenario.visualMatrix.viewports
    : [{ width: 1280, height: 800 }];
  const zoomPercents = fullMatrix ? scenario.visualMatrix.zoomPercents : [100];
  const witnesses = [];
  const cdp = await browser.contexts()[0].newCDPSession(page);
  try {
    for (const viewport of viewports) {
      for (const zoomPercent of zoomPercents) {
        const metrics = watchZoomMetrics(viewport, zoomPercent);
        await cdp.send("Emulation.setDeviceMetricsOverride", metrics);
        await page.waitForFunction(
          ({ width, height, deviceScaleFactor }) =>
            window.innerWidth === width &&
            window.innerHeight === height &&
            window.devicePixelRatio === deviceScaleFactor,
          metrics
        );
        await page.evaluate(async () => {
          await document.fonts.ready;
          await new Promise((onPaint) =>
            requestAnimationFrame(() => requestAnimationFrame(onPaint))
          );
        });
        const label = `${state}-${viewport.width}x${viewport.height}-z${zoomPercent}`;
        const screenshotPath = join(captureRoot, `${label}.png`);
        // Use the same CDP session for layout and capture. Playwright's
        // screenshot viewport reset otherwise crops later high-zoom captures.
        const { cssContentSize } = await cdp.send("Page.getLayoutMetrics");
        const { data } = await cdp.send("Page.captureScreenshot", {
          format: "png",
          captureBeyondViewport: true,
          clip: { ...cssContentSize, scale: 1 }
        });
        const png = Buffer.from(data, "base64");
        const imageSize = {
          width: png.readUInt32BE(16),
          height: png.readUInt32BE(20)
        };
        await writeFile(screenshotPath, png, { flag: "wx" });
        assert.ok(
          imageSize.width >= viewport.width - 1 &&
            imageSize.height >= viewport.height - 1,
          `Clipped ${label} capture: ${imageSize.width}x${imageSize.height}`
        );
        witnesses.push({
          path: relative(dirname(captureRoot), screenshotPath)
            .split(sep)
            .join("/"),
          sha256: await sha256File(screenshotPath),
          state,
          viewport,
          zoomPercent,
          imageSize,
          cssViewport: { width: metrics.width, height: metrics.height },
          deviceScaleFactor: metrics.deviceScaleFactor,
          fullPage: true,
          captureStatus: "COMPLETE",
          reviewStatus: "PENDING",
          reviewer: null,
          reviewerVerdict: null,
          issues: []
        });
      }
    }
  } finally {
    await cdp.send("Emulation.clearDeviceMetricsOverride");
    await page.setViewportSize({ width: 1280, height: 800 });
    await cdp.detach();
  }
  return witnesses;
}

async function captureSemanticSnapshot(page, captureRoot, label) {
  const body = page.locator("body");
  const path = join(captureRoot, `${label}.semantic.json`);
  const content = {
    capturedAt: now(),
    bodyText: (await body.innerText()).slice(0, MAX_TEXT),
    aria: await body.ariaSnapshot(),
    controls: await page
      .locator("button,input,a,[role]")
      .evaluateAll((elements) =>
        elements.map((element) => ({
          role: element.getAttribute("role"),
          text: (element.textContent ?? "").trim(),
          ariaLabel: element.getAttribute("aria-label"),
          dataGameId: element.getAttribute("data-game-id"),
          disabled:
            "disabled" in element ? Boolean(element.disabled) : undefined
        }))
      )
  };
  await writeJson(path, content, { flag: "wx" });
  return {
    path: relative(dirname(captureRoot), path).split(sep).join("/"),
    sha256: await sha256File(path)
  };
}

async function readFinal(page) {
  const spine = page.locator(
    ".live-game-possession-spine[data-flow-step='recap']"
  );
  await spine.waitFor({ state: "attached", timeout: PAGE_TIMEOUT_MS });
  await page
    .locator(".game-box-score")
    .waitFor({ state: "visible", timeout: PAGE_TIMEOUT_MS });
  const scoreboard = page.locator(
    ".game-scoreboard[data-game-id][data-game-state='persisted']"
  );
  await scoreboard.waitFor({ state: "visible" });
  const scores = await scoreboard
    .locator(".game-scoreboard__team > strong")
    .allInnerTexts();
  assert.equal(scores.length, 2);
  const homeScore = Number(scores[0]);
  const awayScore = Number(scores[1]);
  // A newly opened recap can initially show the first page of plays.
  // Wait for the exact terminal event before reading scores or quitting.
  const terminalPlay = page
    .locator(".play-by-play-preview li[aria-current='true']")
    .getByText(`Game ended ${homeScore}-${awayScore}.`, { exact: true });
  await terminalPlay.waitFor({ state: "visible", timeout: PAGE_TIMEOUT_MS });
  const lines = await page
    .locator(".live-game-team-box:visible")
    .evaluateAll((boxes) =>
      boxes.map((box) => ({
        total: Number(box.querySelector("tfoot .is-points")?.textContent),
        points: [...box.querySelectorAll("tbody .is-points")].map((point) =>
          Number(point.textContent)
        )
      }))
    );
  const boxScoreTotalsMatch =
    lines.length === 2 &&
    lines.every(
      ({ total, points }, index) =>
        points.length > 0 &&
        total === Number(scores[index]) &&
        total === points.reduce((sum, point) => sum + point, 0)
    );
  assert.ok(
    boxScoreTotalsMatch,
    "Visible player totals must reconcile with both team scores"
  );
  return {
    gameId: await scoreboard.getAttribute("data-game-id"),
    dataFlowStep: await spine.getAttribute("data-flow-step"),
    dataGameState: await scoreboard.getAttribute("data-game-state"),
    teamBoxCount: await page.locator(".live-game-team-box").count(),
    homeScore,
    awayScore,
    boxScoreTotalsMatch,
    playerLineCount: lines.reduce(
      (count, line) => count + line.points.length,
      0
    ),
    latestPlay: await terminalPlay.innerText()
  };
}

async function finishThroughVisibleControl(page) {
  const sim = page.getByRole("button", { name: /^Sim to final$/i });
  assert.equal(await sim.count(), 1, "Watch did not expose Sim to final");
  await sim.click({ clickCount: 2, delay: 0 });
  const recap = page.locator(".game-box-score");
  const reachedRecap = await recap
    .waitFor({ state: "visible", timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  if (!reachedRecap) {
    const save = page.getByRole("button", { name: /^Save final$/i });
    assert.equal(
      await save.count(),
      1,
      "Sim completed without recap or visible Save final"
    );
    assert.equal(await save.isEnabled(), true, "Save final remained disabled");
    await save.click();
  }
  const final = await readFinal(page);
  const root = page.locator(".live-game-skeleton[data-finish-request-count]");
  await page.waitForTimeout(SETTLEMENT_WINDOW_MS);
  return {
    ...final,
    gestureClickCount: 2,
    finishRequestCount: Number(
      await root.getAttribute("data-finish-request-count")
    ),
    lateErrorVisible:
      (await page
        .locator(
          '[data-command-state="error"]:visible,[data-route-state="error"]:visible'
        )
        .count()) > 0
  };
}

async function openExactFinalFromSchedule(page, selected, expectedFinal) {
  await navigateTo(page, "Schedule");
  const accessibleName = `Open Day ${selected.day} ${selected.opponentName} box score`;
  const matches = (await scheduledCandidates(page, true)).filter(
    (candidate) => candidate.accessibleName === accessibleName
  );
  assert.equal(
    matches.length,
    1,
    "Exact persisted final did not map to one Schedule row"
  );
  const row = matches[0];
  const scoreNumbers = row.scoreText.match(/\d+/g)?.map(Number) ?? [];
  const scheduleScoreMatches =
    scoreNumbers.length === 2 &&
    scoreNumbers.includes(expectedFinal.homeScore) &&
    scoreNumbers.includes(expectedFinal.awayScore);
  await row.locator.click();
  const reopened = await readFinal(page);
  return { row, reopened, scheduleScoreMatches };
}

function mergeDiagnostics(...diagnostics) {
  return Object.fromEntries(
    REQUIRED_DIAGNOSTICS.map((key) => [
      key,
      diagnostics.flatMap((item) => item?.[key] ?? [])
    ])
  );
}

function applyVisualReview(witnesses, review) {
  if (review === undefined) return witnesses;
  assert.equal(review?.schemaVersion, 1);
  assert.equal(review?.taskId, "LOOP-004");
  assert.ok(Array.isArray(review?.witnesses));
  const approvals = new Map(
    review.witnesses.map((item) => [visualKey(item), item])
  );
  return witnesses.map((witness) => {
    const approval = approvals.get(visualKey(witness));
    assert.ok(approval, `Visual review omitted ${visualKey(witness)}`);
    assert.equal(approval.path, witness.path);
    assert.equal(approval.sha256, witness.sha256);
    return {
      ...witness,
      reviewStatus: approval.reviewStatus,
      reviewer: approval.reviewer,
      reviewerVerdict: approval.reviewerVerdict,
      issues: approval.issues
    };
  });
}

async function runVisibleWatchFlow({
  executable,
  layout,
  scenario,
  fullVisualMatrix
}) {
  const profileRoot = join(layout.runDirectory, "profiles");
  const profilePath = join(profileRoot, "canonical-watch");
  const captureRoot = join(layout.runDirectory, "captures");
  await mkdir(profilePath, { recursive: true });
  const goldenManifest = JSON.parse(
    await readFile(GOLDEN_MANIFEST_PATH, "utf8")
  );
  const goldenByPath = indexGoldenMembers(goldenManifest);
  assert.ok(
    goldenByPath.has(scenario.fixture.goldenMember),
    `Golden manifest omitted ${scenario.fixture.goldenMember}`
  );
  const fixture = await createProfileDatabase({
    profilePath,
    member: scenario.fixture.goldenMember,
    goldenByPath
  });
  const persistence = { before: await digestExternalTree(fixture.saveRoot) };
  const launches = [];
  const visuals = [];
  const semanticSnapshots = [];
  const season = {};
  let firstSession;
  let secondSession;
  let selected;
  let identity;
  let controls;
  let segments;
  let rapidActivation;
  let final;
  let firstDiagnostics;
  let secondDiagnostics;
  try {
    firstSession = await launchPackagedApp({ executable, profilePath });
    firstDiagnostics = firstSession.diagnostics;
    const { page, browser } = firstSession;
    semanticSnapshots.push(
      await captureSemanticSnapshot(page, captureRoot, "home-before-selection")
    );
    season.before = await observePregameSeason(page);
    const home = await openHomeExactPreview(page);
    await closePreview(page, "Home");

    await navigateTo(page, "Schedule");
    const scheduleMatches = (await scheduledCandidates(page)).filter(
      (candidate) => candidate.accessibleName === home.selected.accessibleName
    );
    assert.equal(
      scheduleMatches.length,
      1,
      "Schedule did not preserve the exact Home selection"
    );
    selected = scheduleMatches[0];
    await selected.locator.click();
    await page.locator(".live-game-launch").waitFor({ state: "visible" });
    const scheduleWatch = await selectWatch(page);
    await scheduleWatch.start.click();
    const scoreboard = page.locator(".game-scoreboard[data-game-id]");
    await scoreboard.waitFor({ state: "visible", timeout: START_TIMEOUT_MS });
    const sessionGameId = await scoreboard.getAttribute("data-game-id");
    identity = {
      homeSelectedGameId: home.selected.gameId,
      homeRequestedGameId: home.requestedGameId,
      scheduleSelectedGameId: selected.gameId,
      scheduleRequestedGameId: scheduleWatch.requestedGameId,
      sessionGameId,
      startClickCount: Number(
        await page
          .locator(".live-game-skeleton[data-start-request-count]")
          .getAttribute("data-start-request-count")
      )
    };
    controls = await observeWatchControls(page);
    semanticSnapshots.push(
      await captureSemanticSnapshot(page, captureRoot, "watch-started")
    );
    visuals.push(
      ...(await captureVisualMatrix({
        page,
        browser,
        captureRoot,
        state: "watch-started",
        scenario,
        fullMatrix: fullVisualMatrix
      }))
    );

    const before = await readWatchSnapshot(page);
    const reveal = page.getByRole("button", { name: /^Reveal next segment$/i });
    assert.equal(await reveal.count(), 1);
    assert.equal(await reveal.isEnabled(), true);
    await reveal.click();
    const afterFirst = await waitForSegmentProgress(page, before);
    semanticSnapshots.push(
      await captureSemanticSnapshot(page, captureRoot, "watch-after-segment")
    );
    visuals.push(
      ...(await captureVisualMatrix({
        page,
        browser,
        captureRoot,
        state: "watch-after-segment",
        scenario,
        fullMatrix: fullVisualMatrix
      }))
    );
    segments = { before, afterFirst };

    await reveal.click({ clickCount: 2, delay: 0 });
    const rapidAfter = await waitForSegmentProgress(page, afterFirst);
    await page.waitForTimeout(SETTLEMENT_WINDOW_MS);
    const settled = await readWatchSnapshot(page);
    const expectedPossessionDelta =
      afterFirst.homePossessions +
      afterFirst.awayPossessions -
      before.homePossessions -
      before.awayPossessions;
    const observedPossessionDelta =
      rapidAfter.homePossessions +
      rapidAfter.awayPossessions -
      afterFirst.homePossessions -
      afterFirst.awayPossessions;
    const stableAfterSettlement =
      progressOrdinal(settled) === progressOrdinal(rapidAfter) &&
      settled.homeScore === rapidAfter.homeScore &&
      settled.awayScore === rapidAfter.awayScore &&
      settled.homePossessions === rapidAfter.homePossessions &&
      settled.awayPossessions === rapidAfter.awayPossessions &&
      settled.playLogCount === rapidAfter.playLogCount &&
      settled.latestPlay === rapidAfter.latestPlay &&
      settled.gameId === rapidAfter.gameId &&
      settled.revealEnabled &&
      !settled.visibleError;
    rapidActivation = {
      gestureClickCount: 2,
      acceptedTransitions:
        stableAfterSettlement &&
        observedPossessionDelta === expectedPossessionDelta
          ? 1
          : 2,
      stableAfterSettlement,
      expectedPossessionDelta,
      observedPossessionDelta,
      before: afterFirst,
      after: rapidAfter,
      settled
    };

    const persistedFinal = await finishThroughVisibleControl(page);
    semanticSnapshots.push(
      await captureSemanticSnapshot(page, captureRoot, "watch-final-recap")
    );
    visuals.push(
      ...(await captureVisualMatrix({
        page,
        browser,
        captureRoot,
        state: "watch-final-recap",
        scenario,
        fullMatrix: fullVisualMatrix
      }))
    );
    const returnSchedule = page.getByRole("button", {
      name: /^Return to Schedule$/i
    });
    assert.equal(
      await returnSchedule.count(),
      1,
      "Recap omitted Return to Schedule"
    );
    await returnSchedule.click();
    const scheduleFinal = await openExactFinalFromSchedule(
      page,
      selected,
      persistedFinal
    );
    identity.scheduleFinalGameId = scheduleFinal.row.gameId;
    identity.reopenedRecapGameId = scheduleFinal.reopened.gameId;
    final = {
      ...persistedFinal,
      scheduleScoreMatches:
        scheduleFinal.scheduleScoreMatches &&
        scheduleFinal.reopened.homeScore === persistedFinal.homeScore &&
        scheduleFinal.reopened.awayScore === persistedFinal.awayScore
    };
    season.after = await observeSeasonResult(page, selected.gameId);
    await readFinal(page);
  } finally {
    if (firstSession)
      launches.push(
        await stopPackagedApp(firstSession, profilePath, profileRoot)
      );
  }
  persistence.firstProcessFullyStopped = launches[0]?.processExited === true;
  persistence.after = await digestExternalTree(fixture.saveRoot);

  try {
    secondSession = await launchPackagedApp({ executable, profilePath });
    secondDiagnostics = secondSession.diagnostics;
    const { page, browser } = secondSession;
    const relaunched = await openExactFinalFromSchedule(page, selected, final);
    identity.relaunchRecapGameId = relaunched.reopened.gameId;
    final.relaunchScoreMatches =
      relaunched.scheduleScoreMatches &&
      relaunched.reopened.homeScore === final.homeScore &&
      relaunched.reopened.awayScore === final.awayScore;
    semanticSnapshots.push(
      await captureSemanticSnapshot(page, captureRoot, "watch-relaunch-final")
    );
    visuals.push(
      ...(await captureVisualMatrix({
        page,
        browser,
        captureRoot,
        state: "watch-relaunch-final",
        scenario,
        fullMatrix: fullVisualMatrix
      }))
    );
    season.relaunch = await observeSeasonResult(page, selected.gameId);
    await readFinal(page);
  } finally {
    if (secondSession)
      launches.push(
        await stopPackagedApp(secondSession, profilePath, profileRoot)
      );
  }
  persistence.relaunchProcessFullyStopped = launches[1]?.processExited === true;
  persistence.afterRelaunch = await digestExternalTree(fixture.saveRoot);

  return {
    fixture: {
      member: scenario.fixture.goldenMember,
      decodedSha256: fixture.decodedSha256,
      bytes: fixture.bytes
    },
    identity,
    controls,
    segments,
    rapidActivation,
    final,
    season,
    downstream: combineSeasonResults(
      season.before,
      season.after,
      season.relaunch
    ),
    persistence,
    visuals,
    semanticSnapshots,
    diagnostics: mergeDiagnostics(firstDiagnostics, secondDiagnostics),
    cleanup: {
      launches,
      ownedProcessesRemaining: launches.filter((entry) => !entry.processExited)
        .length,
      ownedPortsOpen: launches.filter((entry) => !entry.portClosed).length
    },
    trace: {
      inputMode: "playwright-visible-control-over-packaged-electron-cdp",
      directMutationCalls: 0,
      directStateInjections: 0,
      directNativeCommandCalls: 0,
      directBridgeCalls: 0,
      databaseMutationsWhileRunning: 0,
      browserStorageInjections: 0,
      shortcutCalls: 0,
      visibleActions: [
        "Home exact game preview",
        "Return to Home",
        "Schedule exact game preview",
        "Watch mode label",
        "Start Watch",
        "Reveal next segment",
        "Rapid Reveal next segment pointer activation",
        "Sim to final",
        "Save final when presented",
        "Return to Schedule",
        "Open exact box score",
        "Inspect record, standings, team and player statistics and reopen exact History game",
        "Relaunch and open exact box score",
        "Repeat season checks and reopen exact History game"
      ]
    }
  };
}

export function buildWatchCompletionContract(result, packageSha256) {
  const {
    identity,
    final,
    segments,
    rapidActivation,
    downstream,
    persistence,
    cleanup
  } = result;
  const {
    before,
    after,
    afterRelaunch,
    firstProcessFullyStopped,
    relaunchProcessFullyStopped
  } = persistence;
  const official =
    final.dataGameState === "persisted" && final.dataFlowStep === "recap";
  return {
    schemaVersion: 1,
    taskId: "LOOP-004",
    mode: "watch",
    packageSha256,
    profiles: [
      ...new Set(cleanup.launches.map((launch) => launch.profilePath))
    ],
    branch: {
      identity: {
        selectedGameId: identity.scheduleSelectedGameId,
        requestedGameId: identity.scheduleRequestedGameId,
        sessionGameId: identity.sessionGameId,
        finalGameId: final.gameId,
        boxScoreGameId: downstream.boxScore.gameId,
        scheduleGameId: identity.scheduleFinalGameId,
        historyGameId: downstream.history.gameId,
        relaunchGameId: identity.relaunchRecapGameId
      },
      final: {
        gameId: final.gameId,
        state: official ? "complete" : final.dataGameState,
        official,
        score: { home: final.homeScore, away: final.awayScore },
        teamBoxCount: final.teamBoxCount,
        playerLineCount: final.playerLineCount,
        boxScoreTotalsMatch: final.boxScoreTotalsMatch
      },
      persistence: {
        before: { sha256: before.sha256, processFullyStopped: true },
        after: {
          sha256: after.sha256,
          processFullyStopped: firstProcessFullyStopped
        },
        relaunch: {
          sha256: afterRelaunch.sha256,
          processFullyStopped: relaunchProcessFullyStopped
        }
      },
      downstream,
      diagnostics: [result.diagnostics],
      shortcuts: result.trace,
      cleanup
    },
    segments: [segments.before, segments.afterFirst, rapidActivation.settled],
    simToFinalVisible: result.controls.finishVisible,
    simToFinalActivated: final.finishRequestCount > 0,
    rapidActivation: [
      {
        action: "Reveal next segment",
        attempts: rapidActivation.gestureClickCount,
        acceptedTransitions: rapidActivation.acceptedTransitions,
        settled: rapidActivation.stableAfterSettlement,
        lateErrorOverwrite: Boolean(rapidActivation.settled.visibleError)
      },
      {
        action: "Sim to final",
        attempts: final.gestureClickCount,
        acceptedFinishes: final.finishRequestCount,
        settled: official && final.relaunchScoreMatches,
        duplicateFinals: downstream.schedule.rowsForGame - 1,
        lateErrorOverwrite: final.lateErrorVisible
      }
    ]
  };
}

function evidenceReference(path, payload) {
  return [{ path, sha256: jsonDigest(payload) }];
}

function certificationRole(runId) {
  return runId.startsWith("producer-") ? "producer" : "independent-review";
}

export function buildCertificationBundle({
  layout,
  scenario,
  result,
  candidate,
  fingerprints,
  packageDescriptor,
  executablePath,
  registryTask,
  dependencyReference,
  implementer,
  reviewer = null,
  completedAt = now(),
  harnessCommand = "node tools/verification/loop004-packaged-watch-harness.mjs"
}) {
  assert.equal(layout.mode, "certification");
  assert.equal(layout.evidenceFingerprint, fingerprints.evidence.sha256);
  assert.equal(layout.buildFingerprint, fingerprints.build.sha256);
  assert.equal(scenario.taskId, "LOOP-004");
  assert.equal(registryTask?.id, "LOOP-004");
  assert.deepEqual(registryTask?.dependencies, ["LOOP-002"]);
  assert.deepEqual(registryTask?.requiredEvidence, REQUIRED_EVIDENCE);
  assert.equal(dependencyReference?.taskId, "LOOP-002");
  assert.equal(dependencyReference?.ledgerId, "loop002-current-acceptance");
  assert.match(dependencyReference?.manifestSha256 ?? "", SHA256);
  assert.ok(typeof implementer === "string" && implementer.trim().length > 0);
  const role = certificationRole(layout.runId);
  if (role === "producer") assert.equal(reviewer, null);
  else {
    assert.ok(typeof reviewer === "string" && reviewer.trim().length > 0);
    assert.notEqual(reviewer, implementer);
  }
  assert.ok(
    fingerprints.build.outputs.some(
      (output) =>
        output.path === packageDescriptor.path &&
        output.sha256 === packageDescriptor.sha256
    ),
    "Certification package must match a canonical build output"
  );
  if (candidate.passed)
    assert.ok(
      evaluateWatchCandidate({ scenario, ...result, implementer }).passed,
      "Certification requires complete runtime witnesses and independent visual approval"
    );
  const verdict = candidate.passed
    ? role === "producer"
      ? "IN_REVIEW"
      : "PASS"
    : "FAIL";
  const runtimePayload = {
    schemaVersion: 1,
    taskId: "LOOP-004",
    ...result,
    candidate
  };
  const persistencePayload = { schemaVersion: 1, ...result.persistence };
  const diagnosticsPayload = { schemaVersion: 1, ...result.diagnostics };
  const visualsPayload = { schemaVersion: 1, screenshots: result.visuals };
  const tracePayload = { schemaVersion: 1, ...result.trace };
  const manualPayload = {
    schemaVersion: 1,
    role,
    implementer,
    reviewer,
    visualReviewers: [...new Set(result.visuals.map((item) => item.reviewer))],
    completedAt
  };
  const fingerprintPayload = {
    ...fingerprints,
    package: packageDescriptor,
    executablePath,
    scenarioSha256: fingerprints.evidence.scenario.sha256
  };
  const commandsPayload = {
    schemaVersion: 1,
    commands: [{ command: harnessCommand, exitCode: candidate.passed ? 0 : 1 }]
  };
  const supportingFiles = {
    "evidence/runtime.json": runtimePayload,
    "evidence/persistence.json": persistencePayload,
    "evidence/diagnostics.json": diagnosticsPayload,
    "evidence/visuals.json": visualsPayload,
    "evidence/ui-action-trace.json": tracePayload,
    "evidence/manual-review.json": manualPayload,
    "evidence/fingerprints.json": fingerprintPayload,
    "evidence/commands.json": commandsPayload
  };
  const evidence = {
    R: evidenceReference("evidence/runtime.json", runtimePayload),
    P: evidenceReference("evidence/persistence.json", persistencePayload),
    A: evidenceReference("evidence/commands.json", commandsPayload),
    C: evidenceReference("evidence/diagnostics.json", diagnosticsPayload),
    V: evidenceReference("evidence/visuals.json", visualsPayload),
    F: evidenceReference("evidence/fingerprints.json", fingerprintPayload),
    M: evidenceReference("evidence/manual-review.json", manualPayload)
  };
  const acceptance = Object.entries(candidate.checks).map(([step, check]) => ({
    step,
    expected: `LOOP-004 ${step} acceptance passes on the exact selected Watch game.`,
    observed: check.passed
      ? "The task-local evaluator reproduced the required witness without failures."
      : `Failures: ${check.failures.join(", ")}`,
    result: check.passed ? "PASS" : "FAIL",
    evidence: REQUIRED_EVIDENCE.filter((code) => code in evidence)
  }));
  const approvedScreenshots = result.visuals.filter(
    (item) =>
      item.captureStatus === "COMPLETE" &&
      item.reviewStatus === "APPROVED" &&
      item.reviewerVerdict === "PASS" &&
      item.reviewer?.trim()
  );
  const packageDigest = {
    path: packageDescriptor.path,
    digestKind: packageDescriptor.digestKind,
    sha256: packageDescriptor.sha256
  };
  const consoleErrors = result.diagnostics.consoleMessages.filter(
    (item) => item.type === "error"
  );
  const manifest = {
    schemaVersion: 2,
    runId: layout.runId,
    taskId: "LOOP-004",
    verdict,
    evidenceCurrency: "CURRENT",
    requiredEvidence: [...REQUIRED_EVIDENCE],
    evidence,
    dependencyManifests: [dependencyReference],
    build: {
      sourceFingerprint: fingerprints.source.sha256,
      buildFingerprint: fingerprints.build.sha256,
      evidenceFingerprint: fingerprints.evidence.sha256,
      builtAt: fingerprints.generatedAt,
      platform:
        fingerprints.build.toolchain.platform ??
        `${process.platform}-${process.arch}`,
      package: packageDigest,
      fingerprintInputs: {
        toolchain: fingerprints.build.toolchain,
        outputs: fingerprints.build.outputs,
        fixture: fingerprints.evidence.fixture,
        scenario: fingerprints.evidence.scenario,
        environment: fingerprints.evidence.environment
      }
    },
    save: {
      fixture: scenario.fixture.goldenMember,
      sourceSha256: result.fixture.decodedSha256,
      beforeDigest: result.persistence.before.sha256,
      afterDigest: result.persistence.after.sha256,
      relaunchDigest: result.persistence.afterRelaunch.sha256,
      seed: "canonical-watch-due-game"
    },
    acceptance,
    uiActionTrace: {
      inputMode: result.trace.inputMode,
      directMutationCalls: result.trace.directMutationCalls,
      directStateInjections: result.trace.directStateInjections,
      path: "evidence/ui-action-trace.json"
    },
    commands: commandsPayload.commands,
    processLifecycle: {
      launches: result.cleanup.launches,
      remaining: [],
      forwardingProcessesStarted: 0
    },
    console: {
      errors: consoleErrors,
      pageErrors: result.diagnostics.pageErrors,
      failedRequests: result.diagnostics.failedRequests,
      errorResponses: result.diagnostics.errorResponses,
      crashes: result.diagnostics.crashes
    },
    screenshots: approvedScreenshots,
    review: {
      implementer,
      independentReviewer: role === "independent-review" ? reviewer : null,
      reviewedAt: role === "independent-review" ? completedAt : null,
      notes:
        role === "producer"
          ? "Producer certification candidate awaiting independent runtime review. Every screenshot was separately reviewed by a named non-implementer."
          : "Independent reviewer reproduced the exact Watch completion and persistence journey on the frozen package.",
      issues: candidate.failures
    },
    scope: {
      owned: [...registryTask.scope.owned],
      dependent: [...registryTask.scope.dependent],
      invalidatedBy: []
    },
    firstFailure:
      candidate.failures.length === 0
        ? null
        : { caseId: "watch-completion", detail: candidate.failures[0] },
    retryOfRunId: null,
    retryHistory: [],
    remainingFailures: candidate.failures
  };
  return { manifest, supportingFiles };
}

export function validateCertificationBundleContract(layout, bundle) {
  assert.equal(bundle.manifest.schemaVersion, 2);
  assert.equal(bundle.manifest.taskId, "LOOP-004");
  assert.equal(
    bundle.manifest.build.evidenceFingerprint,
    layout.evidenceFingerprint
  );
  assert.ok(
    layout.runDirectory.endsWith(
      join("LOOP-004", layout.evidenceFingerprint, layout.runId)
    )
  );
  assert.deepEqual(Object.keys(bundle.manifest.evidence), REQUIRED_EVIDENCE);
  for (const references of Object.values(bundle.manifest.evidence)) {
    for (const reference of references) {
      assert.ok(reference.path in bundle.supportingFiles);
      assert.equal(
        reference.sha256,
        jsonDigest(bundle.supportingFiles[reference.path])
      );
    }
  }
  assert.equal(bundle.manifest.uiActionTrace.directMutationCalls, 0);
  assert.equal(bundle.manifest.uiActionTrace.directStateInjections, 0);
  assert.equal(
    bundle.supportingFiles["evidence/ui-action-trace.json"]
      .directNativeCommandCalls,
    0
  );
  assert.equal(
    bundle.supportingFiles["evidence/ui-action-trace.json"].shortcutCalls,
    0
  );
  assert.match(bundle.manifest.dependencyManifests[0].manifestSha256, SHA256);
  assert.ok(Array.isArray(bundle.manifest.acceptance));
  assert.ok(bundle.manifest.acceptance.length > 0);
  assert.ok(
    bundle.manifest.acceptance.every((item) => item.evidence.length > 0)
  );
  if (["PASS", "IN_REVIEW"].includes(bundle.manifest.verdict)) {
    assert.ok(
      bundle.manifest.commands.every((command) => command.exitCode === 0)
    );
    assert.ok(bundle.manifest.screenshots.length > 0);
    assert.ok(
      bundle.manifest.screenshots.every(
        (item) => item.reviewStatus === "APPROVED"
      )
    );
    assert.notEqual(
      bundle.manifest.save.beforeDigest,
      bundle.manifest.save.afterDigest
    );
    assert.equal(
      bundle.manifest.save.afterDigest,
      bundle.manifest.save.relaunchDigest
    );
    assert.ok(
      bundle.manifest.processLifecycle.launches.every(
        (item) => item.processExited && item.portClosed && !item.forced
      )
    );
  }
  return bundle;
}

export async function writeRunResult(layout, result) {
  assert.equal(
    await exists(layout.resultPath),
    false,
    "Run result already exists"
  );
  if (layout.mode === "preflight") {
    assert.equal(layout.resultName, "loop004-preflight-summary.json");
    assert.ok(!isWithin(layout.acceptanceRoot, layout.resultPath));
    await writeJson(layout.resultPath, result, { flag: "wx" });
    return layout.resultPath;
  }
  validateCertificationBundleContract(layout, result);
  for (const [relativePath, payload] of Object.entries(
    result.supportingFiles
  ).toSorted(([left], [right]) => left.localeCompare(right))) {
    assert.match(relativePath, /^evidence\/[a-z0-9][a-z0-9._-]*\.json$/);
    await writeJson(join(layout.runDirectory, relativePath), payload, {
      flag: "wx"
    });
  }
  await writeJson(layout.resultPath, result.manifest, { flag: "wx" });
  return layout.resultPath;
}

async function runHarness(argv) {
  const args = parseArguments(argv);
  const scenario = validateScenario(
    JSON.parse(await readFile(SCENARIO_PATH, "utf8"))
  );
  const mode = args.mode ?? "preflight";
  assert.ok(args.executable, "--executable=<absolute path> is required");
  assert.ok(args["package-root"], "--package-root=<absolute path> is required");
  assert.ok(isAbsolute(args.executable));
  assert.ok(isAbsolute(args["package-root"]));
  const packageRoot = await assertPathInsideRepo(args["package-root"]);
  const executable = await assertPathInsideRepo(args.executable);
  assert.ok(
    isWithin(packageRoot, executable),
    "Executable must be inside the frozen package root"
  );
  const packageRelativePath = relativeRepoPath(packageRoot);
  const packageFingerprint = await treeDigest(packageRoot);
  if (args["package-sha256"] !== undefined) {
    assert.equal(packageFingerprint.sha256, args["package-sha256"]);
  }
  const fingerprints = await computeFingerprints({
    buildOutputs: [packageRelativePath],
    fixturePath: relativeRepoPath(GOLDEN_MANIFEST_PATH),
    scenarioPath: relativeRepoPath(SCENARIO_PATH),
    viewport: "loop004-five-viewports-four-zooms-four-states",
    inputMode: "playwright-visible-control-over-packaged-electron-cdp",
    evidenceSchemaVersion: 2
  });
  fingerprints.evidence.environment = {
    ...fingerprints.evidence.environment,
    directMutationCalls: 0,
    directStateInjections: 0,
    directNativeCommandCalls: 0,
    shortcutCalls: 0
  };
  fingerprints.evidence.sha256 = deriveEvidenceFingerprint({
    buildFingerprint: fingerprints.build.sha256,
    fixture: fingerprints.evidence.fixture,
    scenario: fingerprints.evidence.scenario,
    environment: fingerprints.evidence.environment
  });
  if (args["build-fingerprint"] !== undefined) {
    assert.equal(fingerprints.build.sha256, args["build-fingerprint"]);
  }
  if (args["evidence-fingerprint"] !== undefined) {
    assert.equal(fingerprints.evidence.sha256, args["evidence-fingerprint"]);
  }
  const layout = resolveRunLayout({
    mode,
    scratchRoot: args["scratch-root"],
    buildFingerprint: fingerprints.build.sha256,
    evidenceFingerprint: fingerprints.evidence.sha256,
    packageSha256: packageFingerprint.sha256,
    runId: args["run-id"],
    sourceFrozen: args["source-frozen"] === true
  });
  if (mode === "certification") {
    assert.equal(
      args["full-visual-matrix"],
      true,
      "Certification requires --full-visual-matrix"
    );
    assert.ok(
      args["visual-review"],
      "Certification requires --visual-review=<path>"
    );
    assert.ok(args.implementer, "Certification requires --implementer");
  }
  await prepareRunDirectory(layout);
  const result = await runVisibleWatchFlow({
    executable,
    layout,
    scenario,
    fullVisualMatrix: args["full-visual-matrix"] === true
  });
  const visualReview = args["visual-review"]
    ? JSON.parse(await readFile(resolve(args["visual-review"]), "utf8"))
    : undefined;
  result.visuals = applyVisualReview(result.visuals, visualReview);
  const implementer = String(args.implementer ?? "development-preflight");
  const evaluateRun =
    mode === "preflight" ? evaluateWatchPreflight : evaluateWatchCandidate;
  const candidate = evaluateRun({
    scenario,
    ...result,
    implementer,
    fullVisualMatrix: args["full-visual-matrix"] === true
  });
  if (mode === "preflight") {
    const summary = {
      schemaVersion: 1,
      taskId: "LOOP-004",
      stage: "development-preflight",
      generatedAt: now(),
      package: {
        path: packageRelativePath,
        sha256: packageFingerprint.sha256,
        entryCount: packageFingerprint.entryCount,
        byteCount: packageFingerprint.byteCount
      },
      fingerprints,
      result,
      candidate,
      combinedCompletionContract: buildWatchCompletionContract(
        result,
        packageFingerprint.sha256
      ),
      manualAcceptance: false,
      certificationClaim: false
    };
    const output = await writeRunResult(layout, summary);
    process.stdout.write(`${output}\n`);
    process.exitCode = candidate.passed ? 0 : 1;
    return;
  }
  const packageDescriptor = {
    path: packageRelativePath,
    digestKind: "tree-sha256",
    sha256: packageFingerprint.sha256,
    entryCount: packageFingerprint.entryCount,
    byteCount: packageFingerprint.byteCount
  };
  const registry = JSON.parse(await readFile(REGISTRY_PATH, "utf8"));
  const registryTask = registry.tasks.find((item) => item.id === "LOOP-004");
  assert.ok(registryTask, "Quality registry omitted LOOP-004");
  const ledger = JSON.parse(await readFile(LEDGER_PATH, "utf8"));
  const dependencyEntry = ledger.entries.find(
    (item) => item.ledgerId === "loop002-current-acceptance"
  );
  assert.equal(dependencyEntry?.taskId, "LOOP-002");
  assert.equal(dependencyEntry?.verdict, "PASS");
  assert.equal(dependencyEntry?.evidenceCurrency, "CURRENT");
  const dependencyManifest = dependencyEntry.supportingManifests.find(
    (item) => item.role === "independent-review"
  );
  assert.match(dependencyManifest?.sha256 ?? "", SHA256);
  const dependencyReference = {
    taskId: "LOOP-002",
    ledgerId: dependencyEntry.ledgerId,
    manifestSha256: dependencyManifest.sha256
  };
  const bundle = buildCertificationBundle({
    layout,
    scenario,
    result,
    candidate,
    fingerprints,
    packageDescriptor,
    executablePath: relativeRepoPath(executable),
    registryTask,
    dependencyReference,
    implementer,
    reviewer: args.reviewer ?? null
  });
  const output = await writeRunResult(layout, bundle);
  process.stdout.write(`${output}\n`);
  process.exitCode = candidate.passed ? 0 : 1;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  runHarness(process.argv.slice(2)).catch((error) => {
    process.stderr.write(
      `${error instanceof Error ? error.stack : String(error)}\n`
    );
    process.exitCode = 1;
  });
}
