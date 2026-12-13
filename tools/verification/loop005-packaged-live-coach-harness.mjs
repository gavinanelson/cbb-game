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

import { assertPathInsideRepo, treeDigest } from "../quality/lib/common.mjs";
import {
  evaluateDownstream,
  evaluateLiveCoachLane,
  SCENARIO_PATH as COMBINED_SCENARIO_PATH
} from "./loop003-005-packaged-completion-preflight.mjs";
import {
  combineSeasonResults,
  observeSeasonResult,
  observePregameSeason
} from "./game-result-observations.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPOSITORY_ROOT = resolve(HERE, "../..");
export const SCENARIO_PATH = join(
  REPOSITORY_ROOT,
  "quality/scenarios/loop005-live-coach-completion.json"
);
const GOLDEN_ROOT = join(REPOSITORY_ROOT, "packages/test-fixtures/golden/v1");
const GOLDEN_MANIFEST_PATH = join(GOLDEN_ROOT, "manifest.json");
const PAGE_TIMEOUT_MS = 45_000;
const SHA256 = /^[a-f0-9]{64}$/;

export const VISUAL_VIEWPORTS = Object.freeze([
  Object.freeze({ width: 1280, height: 720 }),
  Object.freeze({ width: 1280, height: 800 }),
  Object.freeze({ width: 1440, height: 900 }),
  Object.freeze({ width: 1680, height: 1050 }),
  Object.freeze({ width: 1920, height: 1080 })
]);
export const VISUAL_ZOOMS = Object.freeze([100, 125, 150, 200]);
export const VISUAL_STATES = Object.freeze([
  "ready-disabled",
  "checkpoint-enabled",
  "tactic-applied",
  "subsequent-play",
  "final-recap",
  "schedule-final",
  "relaunch-recap"
]);
export const HOME_NEXT_GAME_ACTIONS_SELECTOR = ".next-game-panel__actions";
export const ZERO_SHORTCUTS = Object.freeze({
  directMutationCalls: 0,
  directStateInjections: 0,
  directNativeCommandCalls: 0,
  shortcutCalls: 0,
  databaseMutationsWhileRunning: 0,
  browserStorageInjections: 0
});

export function exactHomeReentryAction(page, accessibleName) {
  assert.ok(
    typeof accessibleName === "string" && accessibleName.length > 0,
    "Home re-entry requires the exact accessible name proven on Schedule"
  );
  return page
    .locator(HOME_NEXT_GAME_ACTIONS_SELECTOR)
    .getByRole("button", { name: accessibleName, exact: true });
}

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

async function writeJson(path, value) {
  await writeFile(path, jsonText(value), { flag: "wx" });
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

function normalizeText(value) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function assertSha(value, label) {
  assert.match(value ?? "", SHA256, `${label} must be a SHA-256 digest`);
}

export function preflightRunId(date = new Date()) {
  return `loop005-preflight-${timestamp(date)}`;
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
    "scratch-root"
  ]);
  for (const key of Object.keys(values)) {
    assert.ok(allowed.has(key), `Unknown argument: --${key}`);
  }
  assert.equal(
    values.mode ?? "preflight",
    "preflight",
    "LOOP-005 harness currently permits preflight only"
  );
  assert.equal(typeof values.executable, "string", "--executable is required");
  assert.equal(
    typeof values["package-root"],
    "string",
    "--package-root is required"
  );
  assert.equal(
    typeof values["scratch-root"],
    "string",
    "--scratch-root is required"
  );
  assert.ok(isAbsolute(values.executable), "--executable must be absolute");
  assert.ok(
    isAbsolute(values["package-root"]),
    "--package-root must be absolute"
  );
  assert.ok(
    isAbsolute(values["scratch-root"]),
    "--scratch-root must be absolute"
  );
  if (values["package-sha256"] !== undefined) {
    assertSha(values["package-sha256"], "--package-sha256");
  }
  return values;
}

export function validateScenario(scenario) {
  assert.equal(scenario?.schemaVersion, 1);
  assert.equal(scenario?.scenarioId, "loop005-live-coach-completion");
  assert.equal(scenario?.taskId, "LOOP-005");
  assert.equal(
    scenario?.fixture?.goldenMember,
    "regular-season-due-game/mode-live-coach.sqlite.gz"
  );
  assert.deepEqual(
    scenario?.fixture?.branches?.map((item) => item.branchId),
    ["baseline", "tactical"]
  );
  assert.equal(scenario?.entry?.route, "Home");
  assert.equal(scenario?.entry?.target, "due");
  assert.equal(scenario?.entry?.mode, "liveCoach");
  assert.equal(scenario?.entry?.modeLabel, "Live Coach");
  assert.deepEqual(scenario?.checkpointContract?.readyState?.expectedDisabled, [
    "Change coverage",
    "Change tempo",
    "Substitute"
  ]);
  assert.equal(
    scenario?.checkpointContract?.matchedCheckpoint?.expectedGameState,
    "awaitingCommand"
  );
  assert.equal(scenario?.tacticContract?.buttonName, "Change tempo");
  assert.equal(scenario?.tacticContract?.targetVisiblePace, "Fast");
  assert.equal(scenario?.tacticContract?.maximumClicks, 2);
  assert.deepEqual(scenario?.requiredEvidence, [
    "R",
    "P",
    "A",
    "C",
    "V",
    "F",
    "M"
  ]);
  assert.deepEqual(scenario?.requiredDiagnostics, [
    "consoleMessages",
    "pageErrors",
    "failedRequests",
    "errorResponses",
    "crashes"
  ]);
  assert.deepEqual(scenario?.visualContract?.viewports, VISUAL_VIEWPORTS);
  assert.deepEqual(scenario?.visualContract?.zoomPercents, VISUAL_ZOOMS);
  assert.deepEqual(scenario?.visualContract?.requiredStates, VISUAL_STATES);
  assert.deepEqual(scenario?.shortcutPolicy, {
    inputMode: "playwright-visible-control-over-packaged-electron-cdp",
    ...ZERO_SHORTCUTS
  });
  assert.match(
    scenario?.executionModes?.preflight?.outputRule ?? "",
    /never write artifacts\/acceptance/i
  );
  assert.match(
    scenario?.observabilityContract?.homeReentryLocator ?? "",
    /only inside \.next-game-panel__actions/i
  );
  assert.match(
    scenario?.observabilityContract?.homeReentryLocator ?? "",
    /page-wide getByRole lookup is invalid/i
  );
  return scenario;
}

export function assertExactIdentity(identity) {
  const values = [
    identity?.selectedGameId,
    identity?.requestedGameId,
    identity?.sessionGameId,
    identity?.finalGameId,
    identity?.scheduleGameId,
    identity?.relaunchGameId
  ];
  assert.ok(
    values.every((value) => typeof value === "string" && value.length > 0),
    "Every identity witness must be non-empty"
  );
  assert.equal(
    new Set(values).size,
    1,
    "Selected, requested, session, final, Schedule, and relaunch identities must match exactly"
  );
  assert.equal(
    identity.startClickCount,
    1,
    "The visible Start control must be clicked exactly once"
  );
  return { passed: true, gameId: values[0] };
}

export function evaluateReadyControls(ready) {
  assert.equal(
    ready?.gameState,
    "ready",
    "Initial Live Coach state must be ready"
  );
  for (const name of ["Next checkpoint", "Sim to final", "Cancel session"]) {
    assert.equal(
      ready?.controls?.[name],
      true,
      `${name} must be enabled in ready state`
    );
  }
  for (const name of ["Change coverage", "Change tempo", "Substitute"]) {
    assert.equal(
      ready?.controls?.[name],
      false,
      `${name} must be disabled in ready state`
    );
  }
  assert.match(ready?.reasonText ?? "", /Ready for tipoff/i);
  assert.match(ready?.reasonText ?? "", /Next checkpoint/i);
  return { passed: true };
}

export function assertCheckpointEquivalence(baseline, tactical) {
  for (const [label, checkpoint] of [
    ["baseline", baseline],
    ["tactical", tactical]
  ]) {
    assert.equal(
      checkpoint?.gameState,
      "awaitingCommand",
      `${label} must reach awaitingCommand`
    );
    assert.ok(
      checkpoint?.sessionId,
      `${label} checkpoint must expose session ID`
    );
    assertSha(checkpoint?.snapshotDigest, `${label} checkpoint snapshot`);
    assert.ok(Number.isInteger(checkpoint?.revealedEventCount));
    assert.ok(Number.isInteger(checkpoint?.commandCount));
    assertSha(checkpoint?.prefixDigest, `${label} revealed-prefix digest`);
    assert.equal(checkpoint?.controls?.Substitute, true);
    assert.equal(checkpoint?.controls?.["Change coverage"], true);
    assert.equal(checkpoint?.controls?.["Change tempo"], true);
    assert.equal(checkpoint?.controls?.["Next checkpoint"], true);
    assert.equal(checkpoint?.controls?.["Sim to final"], true);
  }
  for (const key of [
    "gameId",
    "sessionId",
    "snapshotDigest",
    "revealedEventCount",
    "commandCount",
    "checkpointText",
    "scoreClock",
    "prefixDigest"
  ]) {
    assert.deepEqual(
      tactical[key],
      baseline[key],
      `Matched checkpoint differs at ${key}`
    );
  }
  assert.deepEqual(
    tactical.strategy,
    baseline.strategy,
    "Matched checkpoint visible strategy differs"
  );
  return { passed: true, snapshotDigest: baseline.snapshotDigest };
}

export function assertTacticTransition(tactic) {
  assert.ok(
    Array.isArray(tactic?.transitions) && tactic.transitions.length > 0,
    "At least one visible tactic click is required"
  );
  assert.ok(
    tactic.transitions.length <= 2,
    "Change tempo exceeded the declared click bound"
  );
  for (const [index, transition] of tactic.transitions.entries()) {
    assert.ok(
      transition.before.sessionId,
      `Tactic ${index + 1} omitted its session`
    );
    assertSha(
      transition.before.snapshotDigest,
      `Tactic ${index + 1} before snapshot`
    );
    assertSha(
      transition.after.snapshotDigest,
      `Tactic ${index + 1} after snapshot`
    );
    assert.equal(
      transition.requestSessionId,
      transition.before.sessionId,
      `Tactic ${index + 1} request session mismatch`
    );
    assert.equal(
      transition.requestSnapshotDigest,
      transition.before.snapshotDigest,
      `Tactic ${index + 1} request snapshot mismatch`
    );
    assert.equal(
      transition.after.sessionId,
      transition.before.sessionId,
      `Tactic ${index + 1} changed session identity`
    );
    assert.notEqual(
      transition.after.snapshotDigest,
      transition.before.snapshotDigest,
      `Tactic ${index + 1} did not advance snapshot`
    );
    assert.equal(
      transition.after.commandCount,
      transition.before.commandCount + 1,
      `Tactic ${index + 1} did not increment command count exactly once`
    );
    assert.equal(
      transition.after.revealedEventCount,
      transition.before.revealedEventCount,
      `Tactic ${index + 1} changed revealed event count`
    );
    const nextPace = { Deliberate: "Balanced", Balanced: "Fast" }[
      transition.before.strategy.Pace
    ];
    assert.ok(nextPace, "Unexpected starting Pace");
    assert.deepEqual(
      transition.after.strategy,
      { ...transition.before.strategy, Pace: nextPace },
      `Tactic ${index + 1} did not visibly advance Pace to ${nextPace}`
    );
    assert.equal(
      transition.after.prefixDigest,
      transition.before.prefixDigest,
      `Tactic ${index + 1} changed revealed play`
    );
    if (index > 0) {
      const previous = tactic.transitions[index - 1].after;
      assert.deepEqual(
        transition.before,
        previous,
        `Tactic ${index + 1} did not continue from the prior returned witness`
      );
    }
  }
  assert.deepEqual(
    tactic.beforeStrategy,
    tactic.transitions[0].before.strategy
  );
  assert.deepEqual(
    tactic.afterStrategy,
    tactic.transitions.at(-1).after.strategy
  );
  assertSha(tactic.beforePrefixDigest, "before tactic prefix");
  assert.equal(
    tactic.beforePrefixDigest,
    tactic.transitions[0].before.prefixDigest
  );
  assert.notDeepEqual(
    tactic.beforeStrategy,
    tactic.afterStrategy,
    "Visible strategy did not change"
  );
  assert.equal(
    tactic.afterStrategy?.Pace,
    "Fast",
    "Visible Pace did not reach Fast"
  );
  assert.equal(
    tactic.beforePrefixDigest,
    tactic.afterPrefixDigest,
    "Tactic rewrote the visible revealed prefix"
  );
  assert.match(
    tactic.statusText ?? "",
    /applied/i,
    "Visible tactic status did not report application"
  );
  return { passed: true };
}

export function assertSubsequentEffect(baseline, tactical) {
  assert.ok(
    baseline?.nonCommandCount > 0,
    "Baseline revealed no non-command play after the checkpoint"
  );
  assert.ok(
    tactical?.nonCommandCount > 0,
    "Tactical branch revealed no non-command play after the checkpoint"
  );
  assertSha(baseline?.digest, "baseline subsequent-play digest");
  assertSha(tactical?.digest, "tactical subsequent-play digest");
  assert.notEqual(
    tactical.digest,
    baseline.digest,
    "Visible subsequent non-command play did not differ"
  );
  return { passed: true };
}

export function assertPersistence(persistence, finalRecap, relaunchRecap) {
  assertSha(persistence?.before?.sha256, "before save bundle");
  assertSha(persistence?.after?.sha256, "after save bundle");
  assertSha(persistence?.relaunch?.sha256, "relaunch save bundle");
  assert.notEqual(
    persistence.before.sha256,
    persistence.after.sha256,
    "Visible completion did not change the closed save bundle"
  );
  assert.deepEqual(
    persistence.relaunch,
    persistence.after,
    "Closed save bundle changed merely by recap relaunch"
  );
  assert.equal(
    finalRecap?.gameId,
    relaunchRecap?.gameId,
    "Relaunch recap game changed"
  );
  assert.equal(
    finalRecap?.scoreDigest,
    relaunchRecap?.scoreDigest,
    "Relaunch final score changed"
  );
  assert.equal(
    finalRecap?.recapDigest,
    relaunchRecap?.recapDigest,
    "Relaunch recap changed"
  );
  assert.equal(
    finalRecap?.teamBoxCount,
    2,
    "Completion must show two team box-score surfaces"
  );
  assert.equal(
    relaunchRecap?.teamBoxCount,
    2,
    "Relaunch must show two team box-score surfaces"
  );
  for (const [label, recap] of [
    ["completion", finalRecap],
    ["relaunch", relaunchRecap]
  ]) {
    assert.equal(
      recap?.scoreboardScores?.length,
      2,
      `${label} scoreboard scores are incomplete`
    );
    assert.ok(
      recap.scoreboardScores.every(
        (value) => Number.isInteger(value) && value >= 0
      ),
      `${label} final scores must be integers`
    );
    assert.notEqual(
      recap.scoreboardScores[0],
      recap.scoreboardScores[1],
      `${label} final score is tied`
    );
    assert.deepEqual(
      recap.playerPoints,
      recap.scoreboardScores,
      `${label} player totals do not reconcile`
    );
    assert.deepEqual(
      recap?.boxHeaderScores,
      recap?.scoreboardScores,
      `${label} box headers do not reconcile to the scoreboard`
    );
    assert.deepEqual(
      recap?.boxTotalScores,
      recap?.scoreboardScores,
      `${label} team totals do not reconcile to the scoreboard`
    );
  }
  return { passed: true };
}

export function evaluateDiagnostics(diagnostics) {
  const consoleErrors =
    diagnostics?.consoleMessages?.filter((item) => item.type === "error") ?? [];
  const failures = [];
  if (consoleErrors.length > 0) failures.push("CONSOLE_ERROR");
  if ((diagnostics?.pageErrors?.length ?? 0) > 0) failures.push("PAGE_ERROR");
  if ((diagnostics?.failedRequests?.length ?? 0) > 0)
    failures.push("FAILED_REQUEST");
  if ((diagnostics?.errorResponses?.length ?? 0) > 0)
    failures.push("ERROR_RESPONSE");
  if ((diagnostics?.crashes?.length ?? 0) > 0) failures.push("RENDERER_CRASH");
  return { passed: failures.length === 0, failures, consoleErrors };
}

export function evaluateCleanup(cleanup) {
  const failures = [];
  if (cleanup?.processExited !== true) failures.push("OWNED_PROCESS_RUNNING");
  if (cleanup?.portClosed !== true) failures.push("DEBUG_PORT_OPEN");
  if (cleanup?.forced !== false) failures.push("FORCED_TERMINATION");
  if (cleanup?.profileInsideRunRoot !== true)
    failures.push("PROFILE_OUTSIDE_RUN_ROOT");
  if (cleanup?.forwardingProcessesStarted !== 0)
    failures.push("FORWARDING_PROCESS_STARTED");
  return { passed: failures.length === 0, failures };
}

export function assertZeroShortcuts(shortcuts) {
  assert.deepEqual(
    shortcuts,
    ZERO_SHORTCUTS,
    "Runtime proof used or failed to exclude a forbidden shortcut"
  );
  return { passed: true };
}

export function assertVisualCoverage(
  visual,
  { certification = false, expectedGameId } = {}
) {
  assert.deepEqual(visual?.viewports, VISUAL_VIEWPORTS);
  assert.deepEqual(visual?.zoomPercents, VISUAL_ZOOMS);
  assert.deepEqual(visual?.states, VISUAL_STATES);
  const records = visual?.records ?? [];
  for (const state of VISUAL_STATES) {
    for (const viewport of VISUAL_VIEWPORTS) {
      for (const zoomPercent of VISUAL_ZOOMS) {
        const matches = records.filter(
          (record) =>
            record.state === state &&
            record.viewport?.width === viewport.width &&
            record.viewport?.height === viewport.height &&
            record.zoomPercent === zoomPercent
        );
        assert.equal(
          matches.length,
          1,
          `Visual matrix must contain exactly one ${state} ${viewport.width}x${viewport.height} ${zoomPercent}% capture`
        );
        assertSha(matches[0].sha256, "visual capture");
        assert.equal(matches[0].fullPage, true);
        assert.equal(typeof matches[0].overflow?.horizontal, "boolean");
        assert.ok(
          matches[0].gameId,
          "Visual capture omitted exact game identity"
        );
        if (expectedGameId !== undefined) {
          assert.equal(
            matches[0].gameId,
            expectedGameId,
            "Visual capture recorded the wrong game identity"
          );
        }
        assert.equal(typeof matches[0].route, "string");
        if (state === "checkpoint-enabled" && zoomPercent === 200) {
          const controls = matches[0].scrolledControls;
          assert.equal(
            controls?.tempoReachable,
            true,
            "Zoomed coaching controls are obscured"
          );
          assertSha(controls.sha256, "scrolled controls capture");
          assert.ok(controls.screenshot);
        }
        if (certification)
          assert.equal(matches[0].reviewStatus, "approved-independent");
      }
    }
  }
  for (const additionalState of ["keyboard-focus", "reduced-motion"]) {
    assert.equal(
      records.filter((record) => record.state === additionalState).length,
      1,
      `Missing ${additionalState} visual hook`
    );
  }
  return { passed: true };
}

export function validatePreflightSummary(summary) {
  assert.equal(summary?.schemaVersion, 1);
  assert.equal(summary?.taskId, "LOOP-005");
  assert.equal(summary?.mode, "preflight");
  assert.equal(summary?.outputName, "loop005-preflight-summary.json");
  assert.equal(summary?.manifestWritten, false);
  assert.equal(summary?.acceptanceArtifactsWritten, false);
  assert.equal(
    isWithin(
      join(REPOSITORY_ROOT, "artifacts/acceptance"),
      summary?.runRoot ?? ""
    ),
    false,
    "Preflight result may not live under artifacts/acceptance"
  );
  assert.equal(summary?.branches?.length, 2);
  const baseline = summary.branches.find(
    (item) => item.branchId === "baseline"
  );
  const tactical = summary.branches.find(
    (item) => item.branchId === "tactical"
  );
  assert.ok(baseline && tactical, "Both isolated branches are required");
  assert.notEqual(
    baseline.profilePath,
    tactical.profilePath,
    "Branches must use isolated profiles"
  );
  assert.ok(isWithin(summary.runRoot, baseline.profilePath));
  assert.ok(isWithin(summary.runRoot, tactical.profilePath));
  assert.deepEqual(
    baseline.fixture,
    tactical.fixture,
    "Branches must decode identical source bytes"
  );
  for (const branch of [baseline, tactical]) {
    assert.equal(
      branch.runtimeError,
      undefined,
      `${branch.branchId} runtime failed: ${branch.runtimeError?.message}`
    );
    assert.equal(
      branch.relaunchError,
      undefined,
      `${branch.branchId} relaunch failed: ${branch.relaunchError?.message}`
    );
  }
  assertExactIdentity(baseline.identity);
  assertExactIdentity(tactical.identity);
  evaluateReadyControls(baseline.ready);
  evaluateReadyControls(tactical.ready);
  assertCheckpointEquivalence(baseline.checkpoint, tactical.checkpoint);
  assertTacticTransition(tactical.tactic);
  assertSubsequentEffect(baseline.subsequent, tactical.subsequent);
  for (const branch of [baseline, tactical]) {
    assert.equal(branch.schedule?.gameId, branch.identity.selectedGameId);
    assert.equal(branch.schedule?.isFinal, true);
    assert.equal(branch.schedule?.boxActionCount, 1);
    assertPersistence(
      branch.persistence,
      branch.finalRecap,
      branch.relaunchRecap
    );
    const [home, away] = branch.finalRecap.scoreboardScores;
    const downstream = evaluateDownstream(
      branch.downstream,
      branch.identity.selectedGameId,
      { home, away }
    );
    assert.deepEqual(
      downstream.failures,
      [],
      `${branch.branchId} downstream evidence: ${downstream.failures.join(", ")}`
    );
    assert.equal(
      evaluateDiagnostics(branch.diagnostics).passed,
      true,
      `${branch.branchId} diagnostics are dirty`
    );
    assert.equal(
      evaluateDiagnostics(branch.relaunchDiagnostics).passed,
      true,
      `${branch.branchId} relaunch diagnostics are dirty`
    );
    assert.equal(
      evaluateCleanup(branch.cleanup).passed,
      true,
      `${branch.branchId} cleanup failed`
    );
    assert.equal(
      evaluateCleanup(branch.relaunchCleanup).passed,
      true,
      `${branch.branchId} relaunch cleanup failed`
    );
    assertZeroShortcuts(branch.shortcuts);
  }
  assertVisualCoverage(summary.visual, {
    expectedGameId: tactical.identity.selectedGameId
  });
  return { passed: true };
}

async function digestDirectory(root) {
  const entries = [];
  async function visit(path, relativePath) {
    const metadata = await lstat(path);
    if (metadata.isDirectory()) {
      for (const child of (await readdir(path)).sort()) {
        await visit(
          join(path, child),
          relativePath ? `${relativePath}/${child}` : child
        );
      }
      return;
    }
    if (metadata.isSymbolicLink()) {
      entries.push({
        path: relativePath,
        type: "link",
        bytes: Buffer.from(await readlink(path))
      });
      return;
    }
    if (metadata.isFile())
      entries.push({
        path: relativePath,
        type: "file",
        bytes: await readFile(path)
      });
  }
  await visit(root, "");
  const hash = createHash("sha256");
  let byteCount = 0;
  for (const entry of entries) {
    hash.update(`${entry.type}\0${entry.path}\0${entry.bytes.length}\0`);
    hash.update(entry.bytes);
    hash.update("\0");
    byteCount += entry.bytes.length;
  }
  return { sha256: hash.digest("hex"), entryCount: entries.length, byteCount };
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
    new Promise((resolveTimeout) => setTimeout(resolveTimeout, timeoutMs))
  ]);
  return child.exitCode !== null || child.signalCode !== null;
}

async function terminateOwnedProcess(child) {
  let forced = false;
  if (child.exitCode === null && child.signalCode === null) {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      child.kill("SIGTERM");
    }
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
    let ready = false;
    while (Date.now() < deadline) {
      if (processError) throw processError;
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
          ready = true;
          break;
        }
      } catch {
        // The owned renderer is still starting.
      }
      await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    }
    assert.equal(ready, true, "Packaged Electron CDP readiness timed out");
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, {
      timeout: PAGE_TIMEOUT_MS
    });
    const page = browser.contexts().flatMap((context) => context.pages())[0];
    assert.ok(page, "Packaged Electron exposed no renderer page");
    page.setDefaultTimeout(PAGE_TIMEOUT_MS);
    const diagnostics = {
      consoleMessages: [],
      pageErrors: [],
      failedRequests: [],
      errorResponses: [],
      crashes: []
    };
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
      if (response.status() >= 400)
        diagnostics.errorResponses.push({
          at: now(),
          status: response.status(),
          url: response.url()
        });
    });
    page.on("crash", () => diagnostics.crashes.push({ at: now() }));
    await page.locator("body").waitFor({ state: "visible" });
    await page.waitForFunction(() => {
      const text = document.body.innerText;
      return (
        !/Loading save|Loading dynasty control|Loading your dynasty/i.test(
          text
        ) &&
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
      output: () => ({ stdout, stderr })
    };
  } catch (error) {
    await browser?.close().catch(() => undefined);
    await terminateOwnedProcess(child);
    await waitForPortClosed(port);
    throw error;
  }
}

async function stopPackagedApp(session, profilePath, runRoot) {
  if (!session) return undefined;
  await session.browser.close().catch(() => undefined);
  const forced = await terminateOwnedProcess(session.child);
  const cleanup = {
    pid: session.child.pid,
    processExited:
      session.child.exitCode !== null || session.child.signalCode !== null,
    exitCode: session.child.exitCode,
    signal: session.child.signalCode,
    forced,
    port: session.port,
    portClosed: await waitForPortClosed(session.port),
    profilePath,
    profileInsideRunRoot: isWithin(runRoot, profilePath),
    forwardingProcessesStarted: 0,
    completedAt: now(),
    ...session.output()
  };
  return cleanup;
}

async function createProfileDatabase(profilePath, goldenMember, golden) {
  const saveRoot = join(profilePath, "save-data");
  const databasePath = join(saveRoot, "cbb-dynasty.sqlite");
  await mkdir(saveRoot, { recursive: true });
  const compressed = await readFile(join(GOLDEN_ROOT, goldenMember));
  assert.equal(
    sha256Bytes(compressed),
    golden.sha256,
    "Compressed golden member digest changed"
  );
  const decoded = gunzipSync(compressed);
  assert.equal(
    sha256Bytes(decoded),
    golden.sourceSha256,
    "Decoded golden member digest changed"
  );
  await writeFile(databasePath, decoded, { flag: "wx" });
  return {
    saveRoot,
    fixture: { decodedSha256: sha256Bytes(decoded), bytes: decoded.length }
  };
}

async function navigateTo(page, label) {
  const button = page.getByRole("button", { name: label, exact: true });
  assert.equal(
    await button.count(),
    1,
    `Expected one visible ${label} destination`
  );
  await button.click();
}

async function homeDueGame(page) {
  await navigateTo(page, "Home");
  const homeAction = page
    .locator(".next-game-panel__actions")
    .getByRole("button", { name: /^Open Day \d+ .+ game preview$/i });
  assert.equal(
    await homeAction.count(),
    1,
    "Home must expose exactly one due-game action"
  );
  const accessibleName = await homeAction.getAttribute("aria-label");
  assert.ok(accessibleName);
  const match = accessibleName.match(/^Open Day (\d+) (.+) game preview$/i);
  assert.ok(match, "Home due-game action name is malformed");
  await navigateTo(page, "Schedule");
  const scheduleAction = page.getByRole("button", {
    name: accessibleName,
    exact: true
  });
  assert.equal(
    await scheduleAction.count(),
    1,
    "Home due game did not map to one exact Schedule action"
  );
  const gameId = await scheduleAction.evaluate(
    (element) =>
      element.closest("li[data-game-id]")?.getAttribute("data-game-id") ?? ""
  );
  assert.ok(gameId, "Exact Schedule row omitted data-game-id");
  await navigateTo(page, "Home");
  const exactHomeAction = exactHomeReentryAction(page, accessibleName);
  assert.equal(await exactHomeAction.count(), 1);
  return {
    gameId,
    accessibleName,
    day: Number.parseInt(match[1], 10),
    opponent: match[2],
    locator: exactHomeAction
  };
}

// Exercise repeated pointer input on a third clean save. Keep the two
// matched branches single-click so fast input cannot mask a normal failure.
async function rapidState(page) {
  const root = page.locator(".live-game-skeleton");
  await page
    .locator('.live-game-skeleton[aria-busy="false"]')
    .waitFor({ state: "visible" });
  const read = () =>
    root.evaluate((element) => ({
      starts: Number(element.dataset.startRequestCount),
      finishes: Number(element.dataset.finishRequestCount),
      snapshot: element.dataset.snapshotDigest,
      commands: Number(element.dataset.commandCount || 0),
      checkpoint: element.querySelector(".game-scoreboard__state")?.textContent
    }));
  const before = await read();
  await page.waitForTimeout(600);
  const after = await read();
  assert.deepEqual(
    after,
    before,
    "A second operation replaced the settled game"
  );
  const errors = await page
    .locator(
      '[data-command-state="error"]:visible, [data-route-state="error"]:visible'
    )
    .allInnerTexts();
  assert.deepEqual(errors, [], "Late error appeared after rapid activation");
  return { ...after, settled: true, lateErrorOverwrite: errors.length > 0 };
}

async function openLiveCoach(page, attempts) {
  const selected = await homeDueGame(page);
  await selected.locator.click();
  await page.locator(".live-game-launch").waitFor({ state: "visible" });
  const radio = page.getByRole("radio", { name: /Live Coach/i });
  assert.equal(await radio.count(), 1);
  await page
    .locator(".live-game-mode-picker label")
    .filter({ has: radio })
    .click();
  assert.equal(await radio.isChecked(), true);
  const start = page.getByRole("button", { name: /^Start Live Coach$/i });
  assert.equal(await start.count(), 1);
  assert.equal(await start.isEnabled(), true);
  const requestedGameId = await start.getAttribute("data-game-id");
  assert.ok(requestedGameId);
  await start.click({ clickCount: attempts, delay: 0 });
  const scoreboard = page.locator(".game-scoreboard[data-game-id]");
  await scoreboard.waitFor({ state: "visible" });
  return {
    ...selected,
    requestedGameId,
    sessionGameId: await scoreboard.getAttribute("data-game-id"),
    startClickCount: attempts
  };
}

export const SUBSTITUTION_LABEL = /^(?:Substitute|Sub .+ for .+)$/;

async function controlStates(page, names) {
  return Object.fromEntries(
    await Promise.all(
      names.map(async (name) => {
        const button = page.getByRole(
          "button",
          name === "Substitute"
            ? { name: SUBSTITUTION_LABEL }
            : { name, exact: true }
        );
        assert.equal(await button.count(), 1, `Expected one ${name} control`);
        return [name, await button.isEnabled()];
      })
    )
  );
}

async function visibleStrategy(page) {
  const region = page.locator(
    '[aria-label="Current controlled-team strategy"]'
  );
  assert.equal(await region.count(), 1);
  return region.evaluate((element) =>
    Object.fromEntries(
      [...element.querySelectorAll("div")].map((row) => [
        row.querySelector("dt")?.textContent?.trim() ?? "",
        row.querySelector("dd")?.textContent?.trim() ?? ""
      ])
    )
  );
}

async function playRows(page) {
  const list = page.locator(
    'ol[aria-label="Recent play-by-play, latest first"]'
  );
  if ((await list.count()) === 0) return [];
  return list.locator("li").evaluateAll((items) =>
    items.map((item) => ({
      text: (item.textContent ?? "").replace(/\s+/g, " ").trim(),
      label: item.querySelector("b")?.textContent?.trim() ?? ""
    }))
  );
}

function playWitness(rows, { excludeCommands = false } = {}) {
  const normalized = rows
    .filter((row) => !excludeCommands || !/command/i.test(row.label))
    .map((row) => ({
      text: normalizeText(row.text),
      label: normalizeText(row.label)
    }));
  return {
    rows: normalized,
    nonCommandCount: normalized.length,
    digest: jsonDigest(normalized)
  };
}

async function liveWitness(page) {
  const root = page.locator(
    ".live-game-skeleton[data-session-id][data-snapshot-digest][data-command-count][data-revealed-event-count]"
  );
  assert.equal(
    await root.count(),
    1,
    "Authoritative live-game root witness must be unique"
  );
  const scoreboard = page.locator(".game-scoreboard[data-game-id]");
  const attributes = await root.evaluate((element) => ({
    sessionId: element.getAttribute("data-session-id") ?? "",
    snapshotDigest: element.getAttribute("data-snapshot-digest") ?? "",
    commandCount: Number.parseInt(
      element.getAttribute("data-command-count") ?? "",
      10
    ),
    revealedEventCount: Number.parseInt(
      element.getAttribute("data-revealed-event-count") ?? "",
      10
    )
  }));
  const rows = await playRows(page);
  return {
    ...attributes,
    gameId: await scoreboard.getAttribute("data-game-id"),
    gameState: await scoreboard.getAttribute("data-game-state"),
    checkpointText: normalizeText(
      await page.locator(".game-scoreboard__state").textContent()
    ),
    scoreClock: normalizeText(await scoreboard.textContent()),
    strategy: await visibleStrategy(page),
    prefixDigest: playWitness(rows).digest,
    controls: await controlStates(page, [
      "Substitute",
      "Change coverage",
      "Change tempo",
      "Next checkpoint",
      "Sim to final"
    ])
  };
}

async function readyObservation(page) {
  const scoreboard = page.locator(".game-scoreboard[data-game-id]");
  return {
    gameState: await scoreboard.getAttribute("data-game-state"),
    controls: await controlStates(page, [
      "Next checkpoint",
      "Sim to final",
      "Cancel session",
      "Change coverage",
      "Change tempo",
      "Substitute"
    ]),
    reasonText: normalizeText(
      await page.locator(".game-controls-preview").textContent()
    )
  };
}

// Model browser zoom by shrinking the effective viewport. CSS zoom alone
// leaves media queries at the unscaled size and clips the desktop shell.
export function liveCoachZoomMetrics(viewport, zoomPercent) {
  const deviceScaleFactor = zoomPercent / 100;
  return {
    width: Math.round(viewport.width / deviceScaleFactor),
    height: Math.round(viewport.height / deviceScaleFactor),
    deviceScaleFactor,
    mobile: false
  };
}

// Full-page CDP screenshots stop at the edge of the workspace scrollport.
// Capture the actual button at high zoom and verify that it receives input.
async function captureScrolledControls(page, cdp, directory, label, metrics) {
  const tempo = page.getByRole("button", { name: "Change tempo", exact: true });
  await tempo.scrollIntoViewIfNeeded();
  await tempo.hover();
  const tempoReachable = await tempo.evaluate((button) => {
    const rect = button.getBoundingClientRect();
    return button.contains(
      document.elementFromPoint(
        rect.x + rect.width / 2,
        rect.y + rect.height / 2
      )
    );
  });
  assert.equal(tempoReachable, true, `Change tempo is covered at ${label}`);
  const screenshot = `${label}-controls.png`;
  const path = join(directory, screenshot);
  // Playwright page.screenshot restores the unzoomed viewport. Stay on the
  // CDP session that owns the device metrics for this supplemental image.
  const { data } = await cdp.send("Page.captureScreenshot", {
    format: "png",
    fromSurface: true,
    captureBeyondViewport: false
  });
  const png = Buffer.from(data, "base64");
  const { width, height, deviceScaleFactor } = metrics;
  assert.equal(png.readUInt32BE(16), width * deviceScaleFactor);
  assert.equal(png.readUInt32BE(20), height * deviceScaleFactor);
  assert.deepEqual(
    await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]),
    [width, height, deviceScaleFactor]
  );
  await writeFile(path, png, { flag: "wx" });
  await page.locator(".game-scoreboard").scrollIntoViewIfNeeded();
  return { screenshot, sha256: await sha256File(path), tempoReachable };
}

async function captureMatrix(page, directory, state, records, expectedGameId) {
  assert.ok(VISUAL_STATES.includes(state));
  const cdp = await page.context().newCDPSession(page);
  try {
    for (const viewport of VISUAL_VIEWPORTS) {
      for (const zoomPercent of VISUAL_ZOOMS) {
        const metrics = liveCoachZoomMetrics(viewport, zoomPercent);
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
          await new Promise((resolveFrame) =>
            requestAnimationFrame(() => requestAnimationFrame(resolveFrame))
          );
        });
        const label = `${state}-${viewport.width}x${viewport.height}-z${zoomPercent}`;
        const screenshotPath = join(directory, `${label}.png`);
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
        assert.ok(
          imageSize.width >= viewport.width - 1 &&
            imageSize.height >= viewport.height - 1,
          `Clipped ${label}`
        );
        await writeFile(screenshotPath, png, { flag: "wx" });
        const measurements = await page.evaluate(() => ({
          route: location.hash || location.pathname,
          scoreboardGameId:
            document
              .querySelector(".game-scoreboard[data-game-id]")
              ?.getAttribute("data-game-id") ?? "",
          scheduleGameIds: [
            ...document.querySelectorAll("li[data-game-id]")
          ].map((element) => element.getAttribute("data-game-id") ?? ""),
          horizontal:
            document.documentElement.scrollWidth >
            document.documentElement.clientWidth + 1,
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          scrollHeight: document.documentElement.scrollHeight,
          clientHeight: document.documentElement.clientHeight
        }));
        const scrolledControls =
          state === "checkpoint-enabled" && zoomPercent === 200
            ? await captureScrolledControls(
                page,
                cdp,
                directory,
                label,
                metrics
              )
            : undefined;
        records.push({
          scrolledControls,
          state,
          viewport,
          zoomPercent,
          imageSize,
          cssViewport: { width: metrics.width, height: metrics.height },
          deviceScaleFactor: metrics.deviceScaleFactor,
          fullPage: true,
          screenshot: relative(directory, screenshotPath),
          sha256: await sha256File(screenshotPath),
          capturedAt: now(),
          route: measurements.route,
          gameId: expectedGameId,
          identityWitness: {
            scoreboardGameId: measurements.scoreboardGameId,
            scheduleContainsGameId:
              measurements.scheduleGameIds.includes(expectedGameId)
          },
          overflow: {
            horizontal: measurements.horizontal,
            scrollWidth: measurements.scrollWidth,
            clientWidth: measurements.clientWidth,
            scrollHeight: measurements.scrollHeight,
            clientHeight: measurements.clientHeight
          },
          reviewStatus: "pending-independent-review"
        });
        assert.equal(
          measurements.scoreboardGameId === expectedGameId ||
            measurements.scheduleGameIds.includes(expectedGameId),
          true,
          `${state} capture does not visibly contain exact game ${expectedGameId}`
        );
      }
    }
  } finally {
    await cdp.send("Emulation.clearDeviceMetricsOverride");
    await page.setViewportSize({ width: 1280, height: 800 });
    await cdp.detach();
  }
}

async function captureAccessibilityHooks(
  page,
  directory,
  records,
  expectedGameId
) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.keyboard.press("Tab");
  for (const state of ["keyboard-focus", "reduced-motion"]) {
    if (state === "reduced-motion")
      await page.emulateMedia({ reducedMotion: "reduce" });
    const screenshotPath = join(directory, `${state}.png`);
    await page.screenshot({ path: screenshotPath, fullPage: true });
    records.push({
      state,
      viewport: { width: 1280, height: 800 },
      zoomPercent: 100,
      fullPage: true,
      screenshot: relative(directory, screenshotPath),
      sha256: await sha256File(screenshotPath),
      capturedAt: now(),
      route: await page.evaluate(() => location.hash || location.pathname),
      gameId: expectedGameId,
      overflow: {
        horizontal: await page.evaluate(
          () =>
            document.documentElement.scrollWidth >
            document.documentElement.clientWidth + 1
        )
      },
      reviewStatus: "pending-independent-review"
    });
  }
  await page.emulateMedia({ reducedMotion: "no-preference" });
}

async function advanceToCheckpoint(page, attempts) {
  await page
    .getByRole("button", { name: "Next checkpoint", exact: true })
    .click({ clickCount: attempts, delay: 0 });
  await page
    .locator('.game-scoreboard[data-game-state="awaitingCommand"]')
    .waitFor({ state: "visible" });
  return liveWitness(page);
}

async function applyTempo(page, attempts) {
  const before = await liveWitness(page);
  const beforeStrategy = before.strategy;
  const beforePrefixDigest = before.prefixDigest;
  const transitions = [];
  let current = before;
  while (current.strategy.Pace !== "Fast" && transitions.length < 2) {
    const button = page.getByRole("button", {
      name: "Change tempo",
      exact: true
    });
    const requestSessionId = await button.getAttribute("data-session-id");
    const requestSnapshotDigest = await button.getAttribute(
      "data-expected-snapshot-digest"
    );
    assert.equal(requestSessionId, current.sessionId);
    assert.equal(requestSnapshotDigest, current.snapshotDigest);
    const clickCount = transitions.length === 0 ? attempts : 1;
    await button.click({ clickCount, delay: 0 });
    await page.waitForFunction(
      ({ snapshotDigest }) =>
        document
          .querySelector(".live-game-skeleton")
          ?.getAttribute("data-snapshot-digest") !== snapshotDigest,
      { snapshotDigest: current.snapshotDigest }
    );
    const after = await liveWitness(page);
    transitions.push({
      clickCount,
      rapid: clickCount === 2 ? await rapidState(page) : undefined,
      requestSessionId,
      requestSnapshotDigest,
      before: current,
      after
    });
    current = after;
  }
  const statusText = normalizeText(
    await page.locator(".live-game-command-status").textContent()
  );
  const tactic = {
    transitions,
    beforeStrategy,
    afterStrategy: current.strategy,
    beforePrefixDigest,
    afterPrefixDigest: current.prefixDigest,
    statusText
  };
  return tactic;
}

// The latest-first list holds eight rows. Commands can push an old row
// out of that window even when the following possession is identical.
export function subsequentWitness(rows, beforeCount, afterCount) {
  const delta = afterCount - beforeCount;
  assert.ok(Number.isInteger(delta) && delta > 0, "No newly revealed events");
  return playWitness(rows.slice(0, delta), { excludeCommands: true });
}

async function subsequentPlay(page) {
  const before = await liveWitness(page);
  await page
    .getByRole("button", { name: "Next checkpoint", exact: true })
    .click();
  await page.waitForFunction(
    ({ revealedEventCount, snapshotDigest }) => {
      const root = document.querySelector(".live-game-skeleton");
      return (
        root?.getAttribute("data-snapshot-digest") !== snapshotDigest &&
        Number(root?.getAttribute("data-revealed-event-count") ?? 0) >
          revealedEventCount
      );
    },
    {
      revealedEventCount: before.revealedEventCount,
      snapshotDigest: before.snapshotDigest
    }
  );
  const after = await liveWitness(page);
  assert.equal(after.gameId, before.gameId);
  assert.equal(after.sessionId, before.sessionId);
  assert.equal(after.gameState, "awaitingCommand");
  assert.deepEqual(
    after.strategy,
    before.strategy,
    "Active strategy changed on advance"
  );
  return subsequentWitness(
    await playRows(page),
    before.revealedEventCount,
    after.revealedEventCount
  );
}

async function recapWitness(page) {
  // Persistence publishes the official box score before hydration releases
  // the live session. Wait for the recap to shed transient possession text.
  const scoreboard = page.locator(
    '.live-game-skeleton[aria-busy="false"]:not([data-session-id]) .game-scoreboard[data-game-id][data-game-state="persisted"]'
  );
  await scoreboard.waitFor({ state: "visible" });
  await page
    .getByText("Official result", { exact: true })
    .waitFor({ state: "visible" });
  await page
    .getByText("Final saved to schedule", { exact: true })
    .waitFor({ state: "visible" });
  await page
    .getByText("Official game book", { exact: true })
    .waitFor({ state: "visible" });
  await page
    .getByRole("heading", { name: "Box score", exact: true })
    .waitFor({ state: "visible" });
  const scoreboardText = normalizeText(await scoreboard.textContent());
  const recapText = normalizeText(
    await page.locator(".game-box-score").textContent()
  );
  const scoreboardScores = await page
    .locator(".game-scoreboard__team > strong")
    .evaluateAll((items) =>
      items.map((item) => Number.parseInt(item.textContent?.trim() ?? "", 10))
    );
  const boxHeaderScores = await page
    .locator(".live-game-team-box > header > b")
    .evaluateAll((items) =>
      items.map((item) => Number.parseInt(item.textContent?.trim() ?? "", 10))
    );
  const boxTotalScores = await page
    .locator(".live-game-team-box tfoot .is-points")
    .evaluateAll((items) =>
      items.map((item) => Number.parseInt(item.textContent?.trim() ?? "", 10))
    );
  const playerPoints = await page
    .locator(".live-game-team-box tbody")
    .evaluateAll((bodies) =>
      bodies.map((body) =>
        [...body.querySelectorAll("tr")].reduce(
          (sum, row) =>
            sum + Number(row.querySelector(".is-points")?.textContent),
          0
        )
      )
    );
  assert.deepEqual(playerPoints, scoreboardScores);
  assert.deepEqual(boxHeaderScores, scoreboardScores);
  assert.deepEqual(boxTotalScores, scoreboardScores);
  return {
    gameId: await scoreboard.getAttribute("data-game-id"),
    scoreboardText,
    scoreDigest: jsonDigest(scoreboardText),
    recapDigest: jsonDigest(recapText),
    teamBoxCount: await page
      .locator(".game-box-score .live-game-team-box")
      .count(),
    scoreboardScores,
    playerPoints,
    boxHeaderScores,
    boxTotalScores
  };
}

async function exactScheduleFinal(page, launch, scores) {
  const exactAction = page.getByRole("button", {
    name: `Open Day ${launch.day} ${launch.opponent} box score`,
    exact: true
  });
  await exactAction.waitFor({ state: "visible" });
  const boxActionCount = await exactAction.count();
  assert.equal(
    boxActionCount,
    1,
    "Schedule must offer exactly one matching box score"
  );
  const row = await exactAction.evaluate((element) => {
    const item = element.closest("li[data-game-id]");
    return {
      gameId: item?.getAttribute("data-game-id"),
      rowText: item?.textContent ?? "",
      venue: item?.querySelector(".season-game-opponent span")?.textContent,
      score: item?.querySelector(".season-game-score")?.textContent
    };
  });
  assert.equal(row.gameId, launch.gameId);
  assert.match(row.rowText, /Final|Box score available/i);
  assert.match(row.venue, /^(Home|Away)$/);
  const [team, opponent] =
    row.venue === "Home" ? scores : [...scores].reverse();
  assert.equal(row.score, `${team > opponent ? "W" : "L"} ${team}–${opponent}`);
  return { exactAction, schedule: { ...row, isFinal: true, boxActionCount } };
}

async function finishAndSchedule(page, launch, attempts) {
  await page
    .getByRole("button", { name: "Sim to final", exact: true })
    .click({ clickCount: attempts, delay: 0 });
  const finalRecap = await recapWitness(page);
  assert.equal(finalRecap.gameId, launch.gameId);
  const rapid = attempts === 2 ? await rapidState(page) : undefined;
  const returnHome = page.getByRole("button", {
    name: "Return to Home",
    exact: true
  });
  assert.equal(await returnHome.count(), 1);
  await returnHome.click();
  await navigateTo(page, "Schedule");
  return {
    finalRecap,
    rapid,
    ...(await exactScheduleFinal(page, launch, finalRecap.scoreboardScores))
  };
}

async function openPersistedRecap(page, flow) {
  await navigateTo(page, "Schedule");
  const { exactAction, schedule } = await exactScheduleFinal(
    page,
    flow.launch,
    flow.finalRecap.scoreboardScores
  );
  assert.deepEqual(schedule, flow.schedule);
  await exactAction.click();
  const recap = await recapWitness(page);
  assert.equal(recap.gameId, flow.launch.gameId);
  return recap;
}

async function captureBranchState(page, directory, label) {
  const snapshot = await page.locator("body").ariaSnapshot({ timeout: 5000 });
  await writeFile(join(directory, `${label}.aria.txt`), snapshot, {
    flag: "wx"
  });
  if (label.endsWith("-failure")) {
    await page.screenshot({
      path: join(directory, `${label}.png`),
      fullPage: true,
      timeout: 5000
    });
  }
}

async function runBranch({
  branchId,
  executable,
  golden,
  goldenMember,
  runRoot,
  visualDirectory,
  visualRecords
}) {
  const profilePath = join(runRoot, "profiles", branchId);
  const { saveRoot, fixture } = await createProfileDatabase(
    profilePath,
    goldenMember,
    golden
  );
  const before = await digestDirectory(saveRoot);
  let session;
  let cleanup;
  let relaunch;
  let relaunchCleanup;
  const flow = {};
  const attempts = branchId === "rapid" ? 2 : 1;
  const rapid = {};
  const season = {};
  let runtimeError;
  try {
    session = await launchPackagedApp({ executable, profilePath });
    await captureBranchState(
      session.page,
      visualDirectory,
      `${branchId}-entry`
    );
    season.before = await observePregameSeason(session.page);
    const launch = await openLiveCoach(session.page, attempts);
    if (attempts === 2) rapid.start = await rapidState(session.page);
    flow.launch = launch;
    const ready = await readyObservation(session.page);
    flow.ready = ready;
    evaluateReadyControls(ready);
    if (branchId === "tactical")
      await captureMatrix(
        session.page,
        visualDirectory,
        "ready-disabled",
        visualRecords,
        launch.gameId
      );
    const checkpoint = await advanceToCheckpoint(session.page, attempts);
    if (attempts === 2) rapid.advance = await rapidState(session.page);
    flow.checkpoint = checkpoint;
    if (branchId === "tactical")
      await captureMatrix(
        session.page,
        visualDirectory,
        "checkpoint-enabled",
        visualRecords,
        launch.gameId
      );
    if (branchId !== "baseline") {
      flow.tactic = await applyTempo(session.page, attempts);
      assertTacticTransition(flow.tactic);
    }
    if (branchId === "tactical") {
      await captureMatrix(
        session.page,
        visualDirectory,
        "tactic-applied",
        visualRecords,
        launch.gameId
      );
      await captureAccessibilityHooks(
        session.page,
        visualDirectory,
        visualRecords,
        launch.gameId
      );
    }
    flow.subsequent = await subsequentPlay(session.page);
    if (branchId === "tactical")
      await captureMatrix(
        session.page,
        visualDirectory,
        "subsequent-play",
        visualRecords,
        launch.gameId
      );
    const completion = await finishAndSchedule(session.page, launch, attempts);
    if (attempts === 2) rapid.finish = completion.rapid;
    flow.finalRecap = completion.finalRecap;
    flow.schedule = completion.schedule;
    if (branchId === "tactical") {
      await captureMatrix(
        session.page,
        visualDirectory,
        "schedule-final",
        visualRecords,
        launch.gameId
      );
    }
    await completion.exactAction.click();
    assert.deepEqual(
      await recapWitness(session.page),
      completion.finalRecap,
      "Schedule reopened the wrong recap"
    );
    if (branchId === "tactical") {
      await captureMatrix(
        session.page,
        visualDirectory,
        "final-recap",
        visualRecords,
        launch.gameId
      );
    }
    await session.page
      .getByRole("button", { name: "Return to Schedule", exact: true })
      .click();
    const reopened = await exactScheduleFinal(
      session.page,
      launch,
      flow.finalRecap.scoreboardScores
    );
    assert.deepEqual(reopened.schedule, flow.schedule);
    await reopened.exactAction.click();
    assert.deepEqual(await recapWitness(session.page), flow.finalRecap);
    season.after = await observeSeasonResult(session.page, launch.gameId);
    assert.deepEqual(
      await recapWitness(session.page),
      flow.finalRecap,
      "History reopened the wrong final"
    );
  } catch (error) {
    runtimeError = errorRecord(error);
    if (session)
      await captureBranchState(
        session.page,
        visualDirectory,
        `${branchId}-failure`
      ).catch((captureError) => {
        runtimeError.captureFailure = errorRecord(captureError);
      });
  } finally {
    cleanup = await stopPackagedApp(session, profilePath, runRoot);
  }
  const after = await digestDirectory(saveRoot);
  let relaunchError;
  let relaunchRecap;
  if (!runtimeError) {
    try {
      relaunch = await launchPackagedApp({ executable, profilePath });
      relaunchRecap = await openPersistedRecap(relaunch.page, flow);
      if (branchId === "tactical")
        await captureMatrix(
          relaunch.page,
          visualDirectory,
          "relaunch-recap",
          visualRecords,
          flow.launch.gameId
        );
      season.relaunch = await observeSeasonResult(
        relaunch.page,
        flow.launch.gameId
      );
      assert.deepEqual(
        await recapWitness(relaunch.page),
        flow.finalRecap,
        "History reopened the wrong final after relaunch"
      );
      flow.downstream = combineSeasonResults(
        season.before,
        season.after,
        season.relaunch
      );
    } catch (error) {
      relaunchError = errorRecord(error);
      if (relaunch)
        await captureBranchState(
          relaunch.page,
          visualDirectory,
          `${branchId}-relaunch-failure`
        ).catch((captureError) => {
          relaunchError.captureFailure = errorRecord(captureError);
        });
    } finally {
      relaunchCleanup = await stopPackagedApp(relaunch, profilePath, runRoot);
    }
  }
  const relaunchDigest = await digestDirectory(saveRoot);
  return {
    branchId,
    profilePath,
    fixture,
    identity: flow.launch
      ? {
          selectedGameId: flow.launch.gameId,
          requestedGameId: flow.launch.requestedGameId,
          sessionGameId: flow.launch.sessionGameId,
          finalGameId: flow.finalRecap?.gameId,
          scheduleGameId: flow.schedule?.gameId,
          relaunchGameId: relaunchRecap?.gameId,
          startClickCount: flow.launch.startClickCount
        }
      : undefined,
    rapid: attempts === 2 ? rapid : undefined,
    ready: flow.ready,
    checkpoint: flow.checkpoint,
    tactic: flow.tactic,
    subsequent: flow.subsequent,
    finalRecap: flow.finalRecap,
    schedule: flow.schedule,
    season,
    downstream: flow.downstream,
    relaunchRecap,
    persistence: { before, after, relaunch: relaunchDigest },
    diagnostics: session?.diagnostics,
    diagnosticsResult: evaluateDiagnostics(session?.diagnostics),
    relaunchDiagnostics: relaunch?.diagnostics,
    relaunchDiagnosticsResult: evaluateDiagnostics(relaunch?.diagnostics),
    cleanup,
    relaunchCleanup,
    runtimeError,
    relaunchError,
    shortcuts: { ...ZERO_SHORTCUTS }
  };
}

function completedBranch(result) {
  const launches = [result.cleanup, result.relaunchCleanup];
  return {
    identity: {
      ...result.identity,
      boxScoreGameId: result.downstream.boxScore.gameId,
      historyGameId: result.downstream.history.gameId
    },
    final: result.season.after.final,
    persistence: {
      before: { ...result.persistence.before, processFullyStopped: true },
      after: {
        ...result.persistence.after,
        processFullyStopped: result.cleanup.processExited
      },
      relaunch: {
        ...result.persistence.relaunch,
        processFullyStopped: result.relaunchCleanup.processExited
      }
    },
    downstream: result.downstream,
    diagnostics: [result.diagnostics, result.relaunchDiagnostics],
    shortcuts: {
      ...result.shortcuts,
      directBridgeCalls: 0,
      inputMode: "playwright-visible-control-over-packaged-electron-cdp"
    },
    cleanup: {
      launches,
      ownedProcessesRemaining: launches.filter((item) => !item.processExited)
        .length,
      ownedPortsOpen: launches.filter((item) => !item.portClosed).length
    }
  };
}

export function combinedLiveCoachContract(summary) {
  const [baseline, tactical] = summary.branches;
  const rapid = summary.rapid;
  assert.equal(rapid.runtimeError, undefined, rapid.runtimeError?.message);
  assert.equal(rapid.relaunchError, undefined, rapid.relaunchError?.message);
  assert.equal(rapid.identity.startClickCount, 2);
  assert.deepEqual(rapid.fixture, tactical.fixture);
  assert.deepEqual(rapid.ready, tactical.ready);
  assertCheckpointEquivalence(tactical.checkpoint, rapid.checkpoint);
  assertTacticTransition(rapid.tactic);
  assert.deepEqual(rapid.subsequent, tactical.subsequent);
  assert.deepEqual(rapid.finalRecap, tactical.finalRecap);
  assert.deepEqual(rapid.downstream, tactical.downstream);
  assertPersistence(rapid.persistence, rapid.finalRecap, rapid.relaunchRecap);
  assertZeroShortcuts(rapid.shortcuts);
  for (const phase of [rapid.diagnostics, rapid.relaunchDiagnostics])
    assert.ok(evaluateDiagnostics(phase).passed);
  for (const launch of [rapid.cleanup, rapid.relaunchCleanup])
    assert.ok(evaluateCleanup(launch).passed);
  const profiles = [
    baseline.profilePath,
    tactical.profilePath,
    rapid.profilePath
  ];
  assert.equal(new Set(profiles).size, 3);
  const transition = tactical.tactic.transitions.at(-1);
  const repeated = rapid.tactic.transitions[0];
  const { start, advance, finish } = rapid.rapid;
  assert.equal(advance.snapshot, tactical.checkpoint.snapshotDigest);
  assert.equal(repeated.rapid.snapshot, repeated.after.snapshotDigest);
  const attempts = rapid.identity.startClickCount;
  return {
    mode: "liveCoach",
    taskId: "LOOP-005",
    packageSha256: summary.package.sha256,
    profiles,
    branches: {
      baseline: completedBranch(baseline),
      tactical: completedBranch(tactical)
    },
    source: {
      baselineSha256: baseline.fixture.decodedSha256,
      tacticalSha256: tactical.fixture.decodedSha256,
      baselineBytes: baseline.fixture.bytes,
      tacticalBytes: tactical.fixture.bytes
    },
    checkpoint: {
      baseline: {
        ...baseline.checkpoint,
        state: baseline.checkpoint.gameState
      },
      tactical: { ...tactical.checkpoint, state: tactical.checkpoint.gameState }
    },
    tactic: {
      ...transition,
      visibleControl: "Change tempo",
      beforeStrategy: transition.before.strategy,
      afterStrategy: transition.after.strategy,
      beforePrefixDigest: transition.before.prefixDigest,
      afterPrefixDigest: transition.after.prefixDigest,
      appliedStatusVisible: /applied/i.test(tactical.tactic.statusText)
    },
    subsequent: {
      baseline: baseline.subsequent,
      tactical: tactical.subsequent
    },
    rapidActivation: [
      {
        ...start,
        action: "Start Live coach",
        attempts,
        acceptedStarts: start.starts
      },
      {
        ...advance,
        action: "Next checkpoint",
        attempts,
        acceptedTransitions: Number(
          advance.checkpoint.match(/Possession (\d+) checkpoint/)[1]
        )
      },
      {
        ...repeated.rapid,
        action: "Change tempo",
        attempts: repeated.clickCount,
        acceptedCommands: repeated.rapid.commands - repeated.before.commandCount
      },
      {
        ...finish,
        action: "Sim to final",
        attempts,
        acceptedFinishes: finish.finishes,
        duplicateFinals: rapid.downstream.schedule.rowsForGame - 1
      }
    ]
  };
}

async function main() {
  const args = parseArguments(process.argv.slice(2));
  const scenario = validateScenario(
    JSON.parse(await readFile(SCENARIO_PATH, "utf8"))
  );
  const executable = resolve(args.executable);
  const packageRoot = await assertPathInsideRepo(args["package-root"]);
  assert.ok(
    isWithin(packageRoot, executable),
    "Executable must be inside --package-root"
  );
  assert.equal(
    (await lstat(executable)).isFile(),
    true,
    "--executable must name the packaged Electron executable file"
  );
  const scratchRoot = resolve(args["scratch-root"]);
  assert.equal(
    isWithin(join(REPOSITORY_ROOT, "artifacts/acceptance"), scratchRoot),
    false,
    "Preflight scratch root may not be inside artifacts/acceptance"
  );
  const runRoot = join(scratchRoot, preflightRunId());
  await mkdir(join(runRoot, "profiles"), { recursive: true });
  const visualDirectory = join(runRoot, "visual");
  await mkdir(visualDirectory, { recursive: true });
  const packageDigest = await treeDigest(packageRoot);
  if (args["package-sha256"])
    assert.equal(
      packageDigest.sha256,
      args["package-sha256"],
      "Package tree digest does not match --package-sha256"
    );
  const goldenManifest = JSON.parse(
    await readFile(GOLDEN_MANIFEST_PATH, "utf8")
  );
  const golden = goldenManifest.members.find(
    (item) => item.relativePath === scenario.fixture.goldenMember
  );
  assert.ok(golden, "Golden manifest omitted LOOP-005 member");
  const visualRecords = [];
  const executeBranch = (branchId) =>
    runBranch({
      branchId,
      executable,
      golden,
      goldenMember: scenario.fixture.goldenMember,
      runRoot,
      visualDirectory,
      visualRecords
    });
  const rapid = await executeBranch("rapid");
  const branches = [];
  for (const branch of scenario.fixture.branches)
    branches.push(await executeBranch(branch.branchId));
  const summary = {
    schemaVersion: 1,
    taskId: "LOOP-005",
    scenarioId: scenario.scenarioId,
    mode: "preflight",
    outputName: "loop005-preflight-summary.json",
    manifestWritten: false,
    acceptanceArtifactsWritten: false,
    startedFrom: process.cwd(),
    completedAt: now(),
    runRoot,
    package: { root: packageRoot, executable, ...packageDigest },
    fixture: {
      manifest: GOLDEN_MANIFEST_PATH,
      member: scenario.fixture.goldenMember,
      compressedSha256: golden.sha256
    },
    branches,
    rapid,
    visual: {
      viewports: VISUAL_VIEWPORTS,
      zoomPercents: VISUAL_ZOOMS,
      states: VISUAL_STATES,
      records: visualRecords
    }
  };
  try {
    validatePreflightSummary(summary);
    const combinedScenario = JSON.parse(
      await readFile(COMBINED_SCENARIO_PATH, "utf8")
    );
    summary.combinedCompletionContract = combinedLiveCoachContract(summary);
    summary.combinedEvaluation = evaluateLiveCoachLane(
      summary.combinedCompletionContract,
      combinedScenario,
      runRoot
    );
    assert.deepEqual(summary.combinedEvaluation.failures, []);
    summary.passed = true;
    summary.classification = "PREFLIGHT_PASS_NOT_ACCEPTANCE";
  } catch (error) {
    summary.passed = false;
    summary.classification = "PREFLIGHT_FAIL";
    summary.validationError = errorRecord(error);
  }
  const resultPath = join(runRoot, summary.outputName);
  await writeJson(resultPath, summary);
  process.stdout.write(
    `${jsonText({ resultPath, passed: summary.passed, classification: summary.classification })}`
  );
  if (!summary.passed) process.exitCode = 1;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await main();
}
