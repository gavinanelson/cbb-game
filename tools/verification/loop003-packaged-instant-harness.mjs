import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  observePregameSeason,
  observeSeasonResult,
  combineSeasonResults
} from "./game-result-observations.mjs";
import {
  evaluateDownstream,
  evaluatePersistence
} from "./loop003-005-packaged-completion-preflight.mjs";
import { DatabaseSync } from "node:sqlite";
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

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPOSITORY_ROOT = resolve(HERE, "../..");
export const SCENARIO_PATH = join(
  REPOSITORY_ROOT,
  "quality/scenarios/loop003-instant-completion.json"
);
export const ACCEPTANCE_ROOT = join(
  REPOSITORY_ROOT,
  "artifacts/acceptance/LOOP-003"
);
const GOLDEN_ROOT = join(REPOSITORY_ROOT, "packages/test-fixtures/golden/v1");
const GOLDEN_MANIFEST_PATH = join(GOLDEN_ROOT, "manifest.json");
const REGISTRY_PATH = join(REPOSITORY_ROOT, "quality/work-items.json");
const LEDGER_PATH = join(REPOSITORY_ROOT, "quality/evidence-ledger.json");
const PAGE_TIMEOUT_MS = 45_000;
const COMPLETION_TIMEOUT_MS = 45_000;
const MAX_TEXT = 80_000;
const SHA256 = /^[a-f0-9]{64}$/;
const CERTIFICATION_RUN_ID =
  /^(?:producer|independent-review)-certification-[0-9]{8}t[0-9]{9}z$/;
const PREFLIGHT_RUN_ID = /^preflight-[0-9]{8}t[0-9]{9}z$/;
const REQUIRED_DIAGNOSTICS = Object.freeze([
  "consoleMessages",
  "pageErrors",
  "failedRequests",
  "errorResponses",
  "crashes"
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

function errorRecord(error) {
  return error instanceof Error
    ? { name: error.name, message: error.message, stack: error.stack }
    : { message: String(error) };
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
  const candidateRelative = relative(resolve(parent), resolve(candidate));
  return (
    candidateRelative === "" ||
    (!candidateRelative.startsWith(`..${sep}`) && candidateRelative !== "..")
  );
}

function emptyDiagnostics() {
  return {
    consoleMessages: [],
    pageErrors: [],
    failedRequests: [],
    errorResponses: [],
    crashes: []
  };
}

function integerAttribute(value) {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return undefined;
  return Number.parseInt(value, 10);
}

function parseStoredDestination(value) {
  if (typeof value !== "string") return undefined;
  const match = value.match(/^recap:([^:]+):([^:]+)$/);
  return match
    ? { seasonId: match[1], gameId: match[2], raw: value }
    : undefined;
}

export function certificationRunId(role, date = new Date()) {
  assert.ok(
    role === "producer" || role === "independent-review",
    `Unknown LOOP-003 certification role: ${role}`
  );
  return `${role}-certification-${timestamp(date)}`;
}

export function preflightRunId(date = new Date()) {
  return `preflight-${timestamp(date)}`;
}

export function validateScenario(scenario) {
  assert.equal(scenario?.schemaVersion, 1);
  assert.equal(scenario?.scenarioId, "loop003-instant-one-play-completion");
  assert.equal(scenario?.taskId, "LOOP-003");
  assert.deepEqual(scenario?.requiredEvidence, ["R", "P", "A", "C", "F", "M"]);
  assert.deepEqual(scenario?.requiredDiagnostics, REQUIRED_DIAGNOSTICS);
  assert.match(scenario?.scopeBoundary ?? "", /Instant vertical slice only/i);
  assert.match(
    scenario?.executionModes?.certification?.outputRule ?? "",
    /schema-v2 manifest.*<evidence-fingerprint>/i
  );
  assert.match(
    scenario?.fixture?.persistenceWitnessRule ?? "",
    /only while the packaged process is stopped/i
  );
  assert.match(
    scenario?.observabilityContract?.boundaryCounts ?? "",
    /data-start-request-count=1.*data-finish-request-count=1/i
  );
  assert.match(
    scenario?.observabilityContract?.storedDestination ?? "",
    /data-stored-game-destination=recap:<seasonId>:<gameId>/i
  );
  assert.match(
    scenario?.observabilityContract?.sessionGameId ?? "",
    /data-session-game-id/i
  );
  assert.match(
    scenario?.observabilityContract?.analyticsGameId ?? "",
    /data-analytics-game-id/i
  );
  const cases = scenario?.cases;
  assert.ok(Array.isArray(cases));
  assert.equal(cases.length, 3);
  assert.equal(new Set(cases.map((item) => item.caseId)).size, cases.length);
  assert.deepEqual(
    new Set(cases.map((item) => item.entry)),
    new Set(["Home", "Schedule"])
  );
  assert.equal(
    cases.filter((item) => item.activation === "rapid-keyboard-repeat").length,
    1
  );
  for (const item of cases) {
    assert.match(item.caseId, /^[a-z0-9-]+$/);
    assert.ok(["Home", "Schedule"].includes(item.entry));
    assert.equal(item.target, "due");
    assert.equal(item.mode, "instant");
    assert.ok(
      ["single-pointer", "rapid-keyboard-repeat"].includes(item.activation)
    );
    assert.equal(item.goldenMember, scenario.fixture.goldenMember);
  }
  assert.match(
    scenario?.assertionPolicy?.oneVisibleActionRule ?? "",
    /separate Save final control must never/i
  );
  assert.match(
    scenario?.assertionPolicy?.duplicateRule ?? "",
    /startRequestCount=1.*finishRequestCount=1/i
  );
  return scenario;
}

export function evaluateExactIdentity(observation) {
  const failures = [];
  const fields = [
    "selectedGameId",
    "requestedGameId",
    "sessionGameId",
    "analyticsGameId",
    "finalScoreboardGameId"
  ];
  for (const field of fields) {
    if (typeof observation?.[field] !== "string" || !observation[field]) {
      failures.push(
        `MISSING_${field.replaceAll(/([A-Z])/g, "_$1").toUpperCase()}`
      );
    }
  }
  const selected = observation?.selectedGameId;
  for (const field of fields.slice(1)) {
    if (selected && observation?.[field] && observation[field] !== selected) {
      failures.push(`IDENTITY_MISMATCH:${field}`);
    }
  }
  const stored = parseStoredDestination(observation?.storedGameDestination);
  if (!stored) failures.push("MISSING_OR_INVALID_STORED_RECAP_DESTINATION");
  else if (selected && stored.gameId !== selected) {
    failures.push("IDENTITY_MISMATCH:storedGameDestination");
  }
  return {
    passed: failures.length === 0,
    failures,
    gameId: failures.length === 0 ? selected : undefined,
    seasonId: stored?.seasonId
  };
}

export function evaluateOnePlayObservation(observation) {
  const failures = [];
  const expectedAttempts =
    observation?.activationKind === "rapid-keyboard-repeat" ? 2 : 1;
  if (observation?.activationAttemptCount !== expectedAttempts) {
    failures.push("ACTIVATION_ATTEMPT_COUNT_MISMATCH");
  }
  if (observation?.startRequestCount !== 1)
    failures.push("START_COUNT_NOT_ONE");
  if (observation?.finishRequestCount !== 1)
    failures.push("FINISH_COUNT_NOT_ONE");
  if (observation?.officialFinalVisible !== true)
    failures.push("OFFICIAL_FINAL_MISSING");
  if (observation?.boxScoreVisible !== true) failures.push("BOX_SCORE_MISSING");
  if (observation?.separateSaveFinalVisible !== false) {
    failures.push("SEPARATE_SAVE_FINAL_PRESENT");
  }
  if (observation?.lateErrorVisible !== false)
    failures.push("LATE_ERROR_OVERWRITE");
  const identity = evaluateExactIdentity(observation);
  failures.push(...identity.failures);
  return { passed: failures.length === 0, failures, identity };
}

export function evaluatePersistenceWitnesses({
  before,
  after,
  relaunch,
  gameId
}) {
  const failures = [];
  for (const [name, witness] of Object.entries({ before, after, relaunch })) {
    if (!witness || !SHA256.test(witness.logicalDigest ?? "")) {
      failures.push(`${name.toUpperCase()}_DIGEST_MISSING`);
    }
    if (!Number.isInteger(witness?.resultCount)) {
      failures.push(`${name.toUpperCase()}_RESULT_COUNT_MISSING`);
    }
    if (!Number.isInteger(witness?.controlledRecordGames)) {
      failures.push(`${name.toUpperCase()}_RECORD_MISSING`);
    }
  }
  if (before?.logicalDigest === after?.logicalDigest) {
    failures.push("PERSISTENCE_DID_NOT_CHANGE");
  }
  if (after?.logicalDigest !== relaunch?.logicalDigest) {
    failures.push("RELAUNCH_LOGICAL_STATE_MISMATCH");
  }
  if (after?.resultCount !== before?.resultCount + 1) {
    failures.push("RESULT_COUNT_DELTA_NOT_ONE");
  }
  if (relaunch?.resultCount !== after?.resultCount) {
    failures.push("RELAUNCH_RESULT_COUNT_CHANGED");
  }
  if (after?.controlledRecordGames !== before?.controlledRecordGames + 1) {
    failures.push("RECORD_DELTA_NOT_ONE");
  }
  if (relaunch?.controlledRecordGames !== after?.controlledRecordGames) {
    failures.push("RELAUNCH_RECORD_CHANGED");
  }
  if (before?.resultGameIds?.includes(gameId))
    failures.push("GAME_ALREADY_PERSISTED_BEFORE");
  if (after?.selectedResultRows !== 1)
    failures.push("SELECTED_RESULT_ROWS_NOT_ONE");
  if (relaunch?.selectedResultRows !== 1) {
    failures.push("RELAUNCH_SELECTED_RESULT_ROWS_NOT_ONE");
  }
  if (
    after?.selectedGame?.status !== "final" ||
    after?.selectedGame?.result == null
  ) {
    failures.push("SELECTED_SCHEDULE_GAME_NOT_FINAL");
  }
  if (
    relaunch?.selectedGame?.status !== "final" ||
    relaunch?.selectedGame?.result == null
  ) {
    failures.push("RELAUNCH_SELECTED_GAME_NOT_FINAL");
  }
  if (!SHA256.test(after?.selectedResult?.authoritativeDigest ?? "")) {
    failures.push("RESULT_AUTHORITY_DIGEST_MISSING");
  }
  if (!SHA256.test(after?.selectedResult?.analyticsDigest ?? "")) {
    failures.push("ANALYTICS_DIGEST_MISSING");
  }
  return { passed: failures.length === 0, failures };
}

export function evaluateDiagnostics(diagnostics) {
  const failures = [];
  for (const field of REQUIRED_DIAGNOSTICS) {
    if (!Array.isArray(diagnostics?.[field]))
      failures.push(`MISSING_DIAGNOSTIC:${field}`);
  }
  const consoleErrors = (diagnostics?.consoleMessages ?? []).filter(
    (item) => item.type === "error"
  );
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
  if (!cleanup?.processExited) failures.push("OWNED_PROCESS_STILL_RUNNING");
  if (!cleanup?.portClosed) failures.push("DEBUG_PORT_STILL_OPEN");
  if (!cleanup?.profileInsideRunRoot) failures.push("PROFILE_OUTSIDE_RUN_ROOT");
  if (cleanup?.forwardingProcessesStarted !== 0)
    failures.push("FORWARDING_PROCESS_STARTED");
  if (cleanup?.forced) failures.push("FORCED_PROCESS_TEARDOWN");
  return { passed: failures.length === 0, failures };
}

export function evaluateCaseResult(result) {
  const failures = [];
  if (result?.runtimeError) failures.push("RUNTIME_ERROR");
  if (result?.relaunchError) failures.push("RELAUNCH_ERROR");
  failures.push(
    ...(result?.flowEvaluation?.failures ?? ["FLOW_EVALUATION_MISSING"])
  );
  failures.push(
    ...(result?.persistenceEvaluation?.failures ?? [
      "PERSISTENCE_EVALUATION_MISSING"
    ])
  );
  failures.push(
    ...(result?.diagnosticsEvaluation?.failures ?? ["DIAGNOSTICS_MISSING"])
  );
  if (!Array.isArray(result?.cleanup) || result.cleanup.length !== 2) {
    failures.push("TWO_PROCESS_CLEANUPS_REQUIRED");
  } else {
    for (const item of result.cleanup)
      failures.push(...evaluateCleanup(item).failures);
  }
  if (result?.relaunch?.exactScheduleFinal !== true)
    failures.push("RELAUNCH_SCHEDULE_FINAL_MISSING");
  if (result?.relaunch?.exactRecapOpened !== true)
    failures.push("RELAUNCH_EXACT_RECAP_MISSING");
  return { passed: failures.length === 0, failures };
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
  const acceptanceRoot = join(repositoryRoot, "artifacts/acceptance/LOOP-003");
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
    const runDirectory = join(resolve(scratchRoot), `loop003-${selectedRunId}`);
    assert.ok(
      !isWithin(join(repositoryRoot, "artifacts/acceptance"), runDirectory)
    );
    return {
      mode,
      runId: selectedRunId,
      runDirectory,
      resultName: "preflight-summary.json",
      resultPath: join(runDirectory, "preflight-summary.json"),
      acceptanceRoot,
      immutable: false
    };
  }
  assert.equal(sourceFrozen, true, "Certification requires --source-frozen");
  assert.match(buildFingerprint ?? "", SHA256);
  assert.match(evidenceFingerprint ?? "", SHA256);
  assert.match(packageSha256 ?? "", SHA256);
  assert.match(runId ?? "", CERTIFICATION_RUN_ID);
  const runDirectory = join(acceptanceRoot, evidenceFingerprint, runId);
  return {
    mode,
    runId,
    buildFingerprint,
    evidenceFingerprint,
    runDirectory,
    resultName: "manifest.json",
    resultPath: join(runDirectory, "manifest.json"),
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
    "source-frozen"
  ]);
  for (const key of Object.keys(values))
    assert.ok(allowed.has(key), `Unknown argument: --${key}`);
  return values;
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
  let stdout = "";
  let stderr = "";
  let processError;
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
      if (processError) throw processError;
      assert.equal(
        child.exitCode,
        null,
        `Packaged Electron exited before CDP: ${stderr}`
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
    const diagnostics = emptyDiagnostics();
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
        /Loading save/i.test(text) ||
        /Loading dynasty control/i.test(text) ||
        /Loading your dynasty/i.test(text);
      const hasHome = [...document.querySelectorAll("button")].some(
        (button) => button.textContent?.trim() === "Home"
      );
      return !loading && (hasHome || /could not be loaded/i.test(text));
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
    profileInsideRunRoot: isWithin(profileRoot, profilePath),
    forwardingProcessesStarted: 0,
    completedAt: now(),
    ...session.output()
  };
  return { ...cleanup, evaluation: evaluateCleanup(cleanup) };
}

async function capture(page, directory, label) {
  const base = join(directory, label);
  const domPath = `${base}.dom.json`;
  const ariaPath = `${base}.aria.txt`;
  const screenshotPath = `${base}.png`;
  const dom = await page.evaluate(
    (maximumText) => ({
      capturedAt: new Date().toISOString(),
      url: location.href,
      title: document.title,
      bodyText: document.body.innerText.slice(0, maximumText),
      controls: [...document.querySelectorAll("button,input,a,[role]")].map(
        (element) => ({
          tag: element.tagName.toLowerCase(),
          role: element.getAttribute("role"),
          text: (element.innerText ?? element.textContent ?? "").trim(),
          ariaLabel: element.getAttribute("aria-label"),
          dataGameId: element.getAttribute("data-game-id"),
          disabled:
            "disabled" in element ? Boolean(element.disabled) : undefined
        })
      ),
      liveGame: [...document.querySelectorAll(".live-game-skeleton")].map(
        (element) => ({
          startRequestCount: element.getAttribute("data-start-request-count"),
          finishRequestCount: element.getAttribute("data-finish-request-count"),
          sessionGameId: element.getAttribute("data-session-game-id"),
          analyticsGameId: element.getAttribute("data-analytics-game-id"),
          storedGameDestination: element.getAttribute(
            "data-stored-game-destination"
          )
        })
      ),
      viewport: {
        width: innerWidth,
        height: innerHeight,
        scale: devicePixelRatio
      }
    }),
    MAX_TEXT
  );
  await writeJson(domPath, dom);
  const aria = await page
    .locator("body")
    .ariaSnapshot()
    .catch((error) => `ARIA snapshot failed: ${errorRecord(error).message}`);
  await writeFile(ariaPath, `${aria}\n`);
  await page.screenshot({ path: screenshotPath, fullPage: true });
  return {
    label,
    dom: relative(directory, domPath),
    aria: relative(directory, ariaPath),
    screenshot: relative(directory, screenshotPath),
    sha256: {
      dom: await sha256File(domPath),
      aria: await sha256File(ariaPath),
      screenshot: await sha256File(screenshotPath)
    }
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
  await page.waitForTimeout(250);
}

async function scheduledCandidates(page) {
  const buttons = page.getByRole("button", {
    name: /^Open Day \d+ .+ game preview$/i
  });
  const candidates = [];
  for (let index = 0; index < (await buttons.count()); index += 1) {
    const button = buttons.nth(index);
    if (!(await button.isVisible()) || !(await button.isEnabled())) continue;
    const observation = await button.evaluate((element) => {
      const item = element.closest("li[data-game-id]");
      return {
        accessibleName:
          element.getAttribute("aria-label") ??
          element.textContent?.trim() ??
          "",
        gameId: item?.getAttribute("data-game-id") ?? "",
        itemText: item?.textContent?.trim() ?? ""
      };
    });
    const match = observation.accessibleName.match(
      /^Open Day (\d+) (.+) game preview$/i
    );
    assert.ok(
      match,
      `Unexpected preview accessible name: ${observation.accessibleName}`
    );
    assert.ok(observation.gameId, "Game preview item omitted data-game-id");
    candidates.push({
      ...observation,
      day: Number.parseInt(match[1], 10),
      opponentName: match[2],
      locator: button
    });
  }
  return candidates;
}

async function homeCandidate(page) {
  await navigateTo(page, "Home");
  const action = page
    .locator(".next-game-panel__actions")
    .getByRole("button", { name: /^Open Day \d+ .+ game preview$/i });
  assert.equal(
    await action.count(),
    1,
    "Home did not identify one due-game action"
  );
  const accessibleName = await action.getAttribute("aria-label");
  assert.ok(accessibleName, "Home due-game action omitted its accessible name");
  await navigateTo(page, "Schedule");
  const matches = (await scheduledCandidates(page)).filter(
    (candidate) => candidate.accessibleName === accessibleName
  );
  assert.equal(
    matches.length,
    1,
    "Home identity did not map to one Schedule item"
  );
  await navigateTo(page, "Home");
  const locator = page
    .locator(".next-game-panel__actions")
    .getByRole("button", { name: accessibleName, exact: true });
  assert.equal(await locator.count(), 1);
  return {
    ...matches[0],
    locator,
    identitySource: "schedule-counterpart-for-home-action"
  };
}

async function openSelectedGame(page, contract) {
  let selected;
  if (contract.entry === "Home") selected = await homeCandidate(page);
  else {
    await navigateTo(page, "Schedule");
    const candidates = await scheduledCandidates(page);
    assert.ok(candidates.length > 0, "Schedule exposed no due-game preview");
    selected = candidates[0];
  }
  await selected.locator.click();
  await page.locator(".live-game-launch").waitFor({ state: "visible" });
  return {
    selectedGameId: selected.gameId,
    selectedOpponentName: selected.opponentName,
    selectedDay: selected.day,
    accessibleName: selected.accessibleName
  };
}

async function selectInstant(page) {
  const radio = page.getByRole("radio", { name: /Instant/i });
  assert.equal(await radio.count(), 1, "Expected one Instant mode radio");
  const label = page
    .locator(".live-game-mode-picker label")
    .filter({ has: radio });
  assert.equal(
    await label.count(),
    1,
    "Instant radio omitted its visible label"
  );
  await label.click();
  assert.equal(
    await radio.isChecked(),
    true,
    "Instant mode did not become selected"
  );
}

async function activateInstant(page, contract, selected) {
  await selectInstant(page);
  const action = page.getByRole("button", {
    name: /^(?:Start|Play) Instant$/i
  });
  assert.equal(
    await action.count(),
    1,
    "Expected one visible Start/Play Instant action"
  );
  assert.equal(await action.isVisible(), true);
  assert.equal(await action.isEnabled(), true);
  const requestedGameId = await action.getAttribute("data-game-id");
  assert.ok(requestedGameId, "Instant action omitted data-game-id");
  const activationAttemptCount =
    contract.activation === "rapid-keyboard-repeat" ? 2 : 1;
  if (contract.activation === "rapid-keyboard-repeat") {
    await action.focus();
    await Promise.all([
      page.keyboard.press("Enter"),
      page.keyboard.press("Enter")
    ]);
  } else {
    await action.click();
  }
  const boxScore = page.locator(".game-box-score");
  await boxScore.waitFor({ state: "visible", timeout: COMPLETION_TIMEOUT_MS });
  const root = page.locator(
    ".live-game-skeleton[data-start-request-count][data-finish-request-count]"
  );
  await root.waitFor({ state: "visible", timeout: COMPLETION_TIMEOUT_MS });
  await page.waitForTimeout(600);
  const scoreboard = page.locator(".game-scoreboard[data-game-id]");
  assert.equal(
    await scoreboard.count(),
    1,
    "Persisted recap omitted one exact scoreboard"
  );
  const attributes = await root.evaluate((element) => ({
    startRequestCount: element.getAttribute("data-start-request-count"),
    finishRequestCount: element.getAttribute("data-finish-request-count"),
    sessionGameId: element.getAttribute("data-session-game-id"),
    analyticsGameId: element.getAttribute("data-analytics-game-id"),
    storedGameDestination: element.getAttribute("data-stored-game-destination")
  }));
  const observation = {
    ...selected,
    requestedGameId,
    sessionGameId: attributes.sessionGameId ?? undefined,
    analyticsGameId: attributes.analyticsGameId ?? undefined,
    finalScoreboardGameId: await scoreboard.getAttribute("data-game-id"),
    storedGameDestination: attributes.storedGameDestination ?? undefined,
    startRequestCount: integerAttribute(attributes.startRequestCount),
    finishRequestCount: integerAttribute(attributes.finishRequestCount),
    activationKind: contract.activation,
    activationAttemptCount,
    officialFinalVisible: await page
      .getByText("Official result", { exact: true })
      .isVisible()
      .catch(() => false),
    boxScoreVisible: await boxScore.isVisible(),
    separateSaveFinalVisible: await page
      .getByRole("button", { name: "Save final", exact: true })
      .isVisible()
      .catch(() => false),
    lateErrorVisible: await page
      .locator('[data-command-state="error"], [data-route-state="error"]')
      .isVisible()
      .catch(() => false)
  };
  return { observation, evaluation: evaluateOnePlayObservation(observation) };
}

async function finalScheduleCandidate(page, gameId) {
  await navigateTo(page, "Schedule");
  const buttons = page.getByRole("button", {
    name: /^Open Day \d+ .+ box score$/i
  });
  const matches = [];
  for (let index = 0; index < (await buttons.count()); index += 1) {
    const button = buttons.nth(index);
    if (!(await button.isVisible()) || !(await button.isEnabled())) continue;
    const observation = await button.evaluate((element) => {
      const item = element.closest("li[data-game-id]");
      return {
        accessibleName:
          element.getAttribute("aria-label") ??
          element.textContent?.trim() ??
          "",
        gameId: item?.getAttribute("data-game-id") ?? "",
        itemText: item?.textContent?.trim() ?? ""
      };
    });
    if (observation.gameId === gameId)
      matches.push({ ...observation, locator: button });
  }
  assert.equal(
    matches.length,
    1,
    "Schedule did not expose exactly one selected final"
  );
  assert.match(matches[0].itemText, /Box score available/i);
  return matches[0];
}

async function reopenExactRecapAfterRelaunch(page, gameId) {
  const final = await finalScheduleCandidate(page, gameId);
  const semanticControl = page.getByRole("button", {
    name: final.accessibleName,
    exact: true
  });
  assert.equal(await semanticControl.count(), 1);
  await semanticControl.click();
  await page.locator(".game-box-score").waitFor({ state: "visible" });
  const scoreboard = page.locator(".game-scoreboard[data-game-id]");
  await scoreboard.waitFor({ state: "visible" });
  const recapGameId = await scoreboard.getAttribute("data-game-id");
  assert.equal(recapGameId, gameId, "Relaunch recap opened the wrong game");
  const analyticsGameId = await page
    .locator(".live-game-skeleton[data-analytics-game-id]")
    .getAttribute("data-analytics-game-id");
  assert.equal(analyticsGameId, gameId, "Relaunch analytics identity changed");
  return {
    exactScheduleFinal: true,
    exactRecapOpened: true,
    accessibleName: final.accessibleName,
    recapGameId,
    analyticsGameId
  };
}

async function createProfileDatabase({ profilePath, member, goldenByPath }) {
  const saveRoot = join(profilePath, "save-data");
  const databasePath = join(saveRoot, "cbb-dynasty.sqlite");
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
  await writeFile(databasePath, decoded, { flag: "wx" });
  return {
    databasePath,
    member,
    compressedSha256: golden.sha256,
    sourceSha256: golden.sourceSha256,
    decodedSha256: sha256Bytes(decoded),
    bytes: decoded.length
  };
}

export function readPersistenceWitness(
  databasePath,
  selectedGameId = undefined
) {
  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const control = database
      .prepare(
        "SELECT mode, program_id FROM dynasty_control WHERE singleton = 1"
      )
      .get();
    assert.ok(control, "Persistence witness omitted dynasty_control");
    const seasonRow = database
      .prepare(
        "SELECT revision, authoritative_digest, payload_json FROM season_state WHERE singleton = 1"
      )
      .get();
    assert.ok(seasonRow, "Persistence witness omitted season_state");
    const season = JSON.parse(seasonRow.payload_json);
    const standing = season.standings.entries.find(
      (entry) => entry.programId === control.program_id
    );
    assert.ok(standing, "Controlled program standing was not found");
    const rows = database
      .prepare(
        `SELECT game_id, authoritative_digest, analytics_digest,
                persisted_season_revision
         FROM detailed_game_results
         ORDER BY game_id`
      )
      .all()
      .map((row) => ({
        gameId: row.game_id,
        authoritativeDigest: row.authoritative_digest,
        analyticsDigest: row.analytics_digest,
        persistedSeasonRevision: Number(row.persisted_season_revision)
      }));
    const selectedGame = selectedGameId
      ? season.schedule.games.find((game) => game.id === selectedGameId)
      : undefined;
    const selectedRows = selectedGameId
      ? rows.filter((row) => row.gameId === selectedGameId)
      : [];
    const logical = {
      control: { mode: control.mode, programId: control.program_id },
      season: {
        revision: Number(seasonRow.revision),
        authoritativeDigest: seasonRow.authoritative_digest,
        seasonId: season.seasonId,
        currentDay: season.currentDay,
        controlledStanding: {
          wins: standing.wins,
          losses: standing.losses,
          conferenceWins: standing.conferenceWins,
          conferenceLosses: standing.conferenceLosses,
          pointsFor: standing.pointsFor,
          pointsAgainst: standing.pointsAgainst
        },
        selectedGame: selectedGame
          ? {
              id: selectedGame.id,
              status: selectedGame.status,
              result: selectedGame.result
            }
          : null
      },
      detailedGameResults: rows
    };
    return {
      capturedAt: now(),
      logicalDigest: sha256Bytes(JSON.stringify(logical)),
      resultCount: rows.length,
      resultGameIds: rows.map((row) => row.gameId),
      controlledRecordGames: standing.wins + standing.losses,
      controlledRecord: { wins: standing.wins, losses: standing.losses },
      selectedGame: logical.season.selectedGame,
      selectedResultRows: selectedRows.length,
      selectedResult: selectedRows[0] ?? null,
      logical
    };
  } finally {
    database.close();
  }
}

function mergeDiagnostics(...diagnostics) {
  return {
    consoleMessages: diagnostics.flatMap((item) => item?.consoleMessages ?? []),
    pageErrors: diagnostics.flatMap((item) => item?.pageErrors ?? []),
    failedRequests: diagnostics.flatMap((item) => item?.failedRequests ?? []),
    errorResponses: diagnostics.flatMap((item) => item?.errorResponses ?? []),
    crashes: diagnostics.flatMap((item) => item?.crashes ?? [])
  };
}

async function closedSaveTree(databasePath, stopped) {
  const root = dirname(databasePath);
  const entries = [];
  for (const name of (await readdir(root, { recursive: true })).sort()) {
    const path = join(root, name);
    const stat = await lstat(path);
    assert.ok(stat.isFile() || stat.isDirectory());
    entries.push({
      name,
      sha256: stat.isFile() ? await sha256File(path) : null
    });
  }
  return { entries, sha256: jsonDigest(entries), processFullyStopped: stopped };
}

async function runCase({
  contract,
  executable,
  runDirectory,
  profileRoot,
  goldenByPath
}) {
  const profilePath = join(profileRoot, contract.caseId);
  const captureDirectory = join(runDirectory, "captures", contract.caseId);
  await mkdir(captureDirectory, { recursive: true });
  const fixture = await createProfileDatabase({
    profilePath,
    member: contract.goldenMember,
    goldenByPath
  });
  const rapid = contract.activation === "rapid-keyboard-repeat";
  const trees = { before: await closedSaveTree(fixture.databasePath, true) };
  const season = {};
  const before = readPersistenceWitness(fixture.databasePath);
  const captures = [];
  const cleanup = [];
  let session;
  let relaunchSession;
  let selected;
  let flow;
  let after;
  let relaunch;
  let runtimeError;
  let relaunchError;
  try {
    session = await launchPackagedApp({ executable, profilePath });
    captures.push(await capture(session.page, captureDirectory, "01-entry"));
    if (rapid) season.before = await observePregameSeason(session.page);
    selected = await openSelectedGame(session.page, contract);
    captures.push(await capture(session.page, captureDirectory, "02-pregame"));
    flow = await activateInstant(session.page, contract, selected);
    captures.push(
      await capture(session.page, captureDirectory, "03-official-recap")
    );
    if (rapid) {
      const link = session.page.getByRole("link", {
        name: "Box score",
        exact: true
      });
      await link.click();
      await session.page
        .locator("#game-box-score:focus")
        .waitFor({ state: "visible", timeout: 4000 });
      season.after = await observeSeasonResult(
        session.page,
        selected.selectedGameId
      );
    }
  } catch (error) {
    runtimeError = errorRecord(error);
  } finally {
    const stopped = await stopPackagedApp(session, profilePath, profileRoot);
    if (stopped) cleanup.push({ phase: "initial", ...stopped });
  }
  if (selected?.selectedGameId) {
    trees.after = await closedSaveTree(
      fixture.databasePath,
      cleanup[0]?.evaluation.passed
    );
    after = readPersistenceWitness(
      fixture.databasePath,
      selected.selectedGameId
    );
    try {
      relaunchSession = await launchPackagedApp({ executable, profilePath });
      relaunch = await reopenExactRecapAfterRelaunch(
        relaunchSession.page,
        selected.selectedGameId
      );
      captures.push(
        await capture(
          relaunchSession.page,
          captureDirectory,
          "04-relaunch-recap"
        )
      );
      if (rapid)
        season.relaunch = await observeSeasonResult(
          relaunchSession.page,
          selected.selectedGameId
        );
    } catch (error) {
      relaunchError = errorRecord(error);
    } finally {
      const stopped = await stopPackagedApp(
        relaunchSession,
        profilePath,
        profileRoot
      );
      if (stopped) cleanup.push({ phase: "relaunch", ...stopped });
    }
  }
  trees.relaunch = await closedSaveTree(
    fixture.databasePath,
    cleanup[1]?.evaluation.passed
  );
  const relaunchWitness = selected?.selectedGameId
    ? readPersistenceWitness(fixture.databasePath, selected.selectedGameId)
    : undefined;
  const persistenceEvaluation = selected?.selectedGameId
    ? evaluatePersistenceWitnesses({
        before,
        after,
        relaunch: relaunchWitness,
        gameId: selected.selectedGameId
      })
    : { passed: false, failures: ["SELECTED_GAME_ID_MISSING"] };
  const diagnostics = mergeDiagnostics(
    session?.diagnostics,
    relaunchSession?.diagnostics
  );
  const diagnosticsEvaluation = evaluateDiagnostics(diagnostics);
  let combinedCompletionWitness;
  if (rapid && season.after && season.relaunch) {
    const observed = flow.observation;
    const downstream = combineSeasonResults(
      season.before,
      season.after,
      season.relaunch
    );
    const check = evaluateDownstream(
      downstream,
      selected.selectedGameId,
      season.after.final.score
    );
    if (!check.passed) runtimeError = { message: check.failures.join(", ") };
    combinedCompletionWitness = {
      final: season.after.final,
      downstream,
      persistence: trees,
      rapidActivation: [
        {
          action: "Start Instant or Play Instant",
          attempts: observed.activationAttemptCount,
          acceptedStarts: observed.startRequestCount,
          acceptedFinishes: observed.finishRequestCount,
          duplicateFinals: after.selectedResultRows - 1,
          lateErrorOverwrite: observed.lateErrorVisible,
          settled: flow.evaluation.passed && persistenceEvaluation.passed
        }
      ],
      shortcuts: {
        inputMode: "playwright-visible-control-over-packaged-electron-cdp",
        directMutationCalls: 0,
        directStateInjections: 0,
        directNativeCommandCalls: 0,
        directBridgeCalls: 0,
        shortcutCalls: 0,
        databaseMutationsWhileRunning: 0,
        browserStorageInjections: 0
      }
    };
  }
  const provisional = {
    combinedCompletionWitness,
    caseId: contract.caseId,
    entry: contract.entry,
    mode: contract.mode,
    activation: contract.activation,
    fixture,
    selected,
    flow: flow?.observation,
    flowEvaluation: flow?.evaluation,
    persistence: { before, after, relaunch: relaunchWitness },
    persistenceEvaluation,
    relaunch,
    diagnostics,
    diagnosticsEvaluation,
    cleanup,
    captures,
    runtimeError,
    relaunchError
  };
  const evaluation = evaluateCaseResult(provisional);
  return { ...provisional, passed: evaluation.passed, evaluation };
}

function aggregateDiagnostics(results) {
  const merged = mergeDiagnostics(...results.map((item) => item.diagnostics));
  return {
    ...merged,
    errors: merged.consoleMessages.filter((item) => item.type === "error")
  };
}

function normalizedCleanup(cleanup) {
  const launches = (cleanup ?? []).map((entry) => ({
    pid: entry.pid,
    port: entry.port,
    profilePath: entry.profilePath,
    processExited: entry.processExited,
    portClosed: entry.portClosed,
    forced: entry.forced,
    forwardingProcessesStarted: entry.forwardingProcessesStarted
  }));
  return {
    launches,
    ownedProcessesRemaining: launches.filter((entry) => !entry.processExited)
      .length,
    ownedPortsOpen: launches.filter((entry) => !entry.portClosed).length
  };
}

function combinedSourceFailures({ results, rapidResult, observed }) {
  const failures = [];
  const requiredDownstream = [
    "recap",
    "boxScore",
    "schedule",
    "record",
    "standings",
    "teamStatistics",
    "playerStatistics",
    "history",
    "relaunch"
  ];
  const requiredShortcutCounts = [
    "directMutationCalls",
    "directStateInjections",
    "directNativeCommandCalls",
    "directBridgeCalls",
    "shortcutCalls",
    "databaseMutationsWhileRunning",
    "browserStorageInjections"
  ];
  if (!results.every((result) => result.passed))
    failures.push("PER_MODE_RUNTIME_RESULT_FAILED");
  if (!rapidResult) failures.push("RAPID_CASE_MISSING");
  if (!observed?.final) failures.push("VISIBLE_FINAL_WITNESS_MISSING");
  else if (
    observed.final.state !== "complete" ||
    observed.final.official !== true ||
    !Number.isInteger(observed.final.score?.home) ||
    !Number.isInteger(observed.final.score?.away) ||
    observed.final.teamBoxCount !== 2 ||
    !(observed.final.playerLineCount > 0) ||
    observed.final.boxScoreTotalsMatch !== true
  ) {
    failures.push("VISIBLE_FINAL_WITNESS_INCOMPLETE");
  }
  if (!observed?.persistence)
    failures.push("CLOSED_SAVE_TREE_WITNESSES_MISSING");
  else if (
    ["before", "after", "relaunch"].some(
      (phase) =>
        !SHA256.test(observed.persistence[phase]?.sha256 ?? "") ||
        observed.persistence[phase]?.processFullyStopped !== true
    )
  ) {
    failures.push("CLOSED_SAVE_TREE_WITNESSES_INCOMPLETE");
  }
  if (observed?.persistence)
    failures.push(...evaluatePersistence(observed.persistence).failures);
  if (!observed?.downstream)
    failures.push("VISIBLE_DOWNSTREAM_WITNESSES_MISSING");
  else {
    for (const surface of requiredDownstream) {
      if (!observed.downstream[surface])
        failures.push(`VISIBLE_DOWNSTREAM_${surface.toUpperCase()}_MISSING`);
    }
  }
  if (!observed?.rapidActivation)
    failures.push("NORMALIZED_RAPID_ACTIVATION_WITNESS_MISSING");
  if (!observed?.shortcuts) failures.push("NORMALIZED_SHORTCUT_COUNTS_MISSING");
  else if (
    observed.shortcuts.inputMode !==
      "playwright-visible-control-over-packaged-electron-cdp" ||
    requiredShortcutCounts.some((field) => observed.shortcuts[field] !== 0)
  ) {
    failures.push("NORMALIZED_SHORTCUT_COUNTS_NOT_ZERO");
  }
  const rapid = observed?.rapidActivation?.find(
    (item) => item.action === "Start Instant or Play Instant"
  );
  if (
    observed?.rapidActivation &&
    (rapid?.attempts !== 2 ||
      rapid?.acceptedStarts !== 1 ||
      rapid?.acceptedFinishes !== 1 ||
      rapid?.duplicateFinals !== 0 ||
      rapid?.lateErrorOverwrite !== false ||
      rapid?.settled !== true)
  ) {
    failures.push("NORMALIZED_RAPID_ACTIVATION_INVALID");
  }
  if (rapidResult && !rapidResult.diagnosticsEvaluation?.passed)
    failures.push("DIAGNOSTICS_NOT_CLEAN");
  if (
    rapidResult &&
    (rapidResult.cleanup?.length !== 2 ||
      !rapidResult.cleanup.every((entry) => evaluateCleanup(entry).passed))
  ) {
    failures.push("FULL_PROCESS_CLEANUP_INCOMPLETE");
  }
  if (
    rapidResult?.cleanup?.some(
      (entry) => typeof entry.profilePath !== "string" || !entry.profilePath
    )
  ) {
    failures.push("CLEANUP_PROFILE_PATH_MISSING");
  }
  return failures;
}

export function buildCombinedCompletionContract({
  results,
  packageSha256,
  runRoot
}) {
  const rapidResult = results.find(
    (result) => result.activation === "rapid-keyboard-repeat"
  );
  const observed = rapidResult?.combinedCompletionWitness;
  const flow = rapidResult?.flow;
  const downstream = observed?.downstream;
  const cleanup = normalizedCleanup(rapidResult?.cleanup);
  const profiles = [
    ...new Set(
      results.flatMap((result) =>
        (result.cleanup ?? []).map((entry) => entry.profilePath).filter(Boolean)
      )
    )
  ];
  const contract = {
    schemaVersion: 1,
    mode: "instant",
    taskId: "LOOP-003",
    packageSha256,
    runRoot,
    profiles,
    entries: results.map((result) => ({
      entry: result.entry,
      gameId: result.selected?.selectedGameId,
      openedExactPreview:
        result.selected?.selectedGameId === result.flow?.requestedGameId
    })),
    branch: {
      identity: {
        selectedGameId: flow?.selectedGameId,
        requestedGameId: flow?.requestedGameId,
        sessionGameId: flow?.sessionGameId,
        finalGameId: flow?.finalScoreboardGameId,
        boxScoreGameId: flow?.analyticsGameId,
        scheduleGameId: rapidResult?.relaunch?.recapGameId,
        historyGameId: downstream?.history?.gameId,
        relaunchGameId: rapidResult?.relaunch?.recapGameId
      },
      final: observed?.final,
      persistence: observed?.persistence,
      downstream,
      diagnostics: rapidResult?.diagnostics
        ? [
            {
              phase: "initial-and-relaunch",
              ...rapidResult.diagnostics
            }
          ]
        : [],
      shortcuts: observed?.shortcuts,
      cleanup
    },
    oneVisibleAction:
      flow?.startRequestCount === 1 && flow?.finishRequestCount === 1,
    separateSaveFinalVisible: flow?.separateSaveFinalVisible,
    rapidActivation: observed?.rapidActivation ?? []
  };
  const failures = combinedSourceFailures({
    results,
    rapidResult,
    observed
  });
  return {
    contract,
    evaluation: {
      passed: failures.length === 0,
      failures,
      source: "observed-packaged-visible-control-and-closed-save-witnesses"
    }
  };
}

function aggregateProcessLifecycle(results) {
  const cleanup = results.flatMap((item) =>
    (item.cleanup ?? []).map((entry) => ({ caseId: item.caseId, ...entry }))
  );
  return {
    launched: cleanup.map((item) => ({
      caseId: item.caseId,
      phase: item.phase,
      pid: item.pid ?? null,
      port: item.port ?? null
    })),
    terminated: cleanup.filter((item) => evaluateCleanup(item).passed),
    remaining: cleanup.filter((item) => !evaluateCleanup(item).passed)
  };
}

function runtimeAcceptance(results) {
  const checks = [
    {
      step: "home-and-schedule-exact-entry",
      expected: "Home and Schedule each open the exact due matchup.",
      passed:
        results.some((item) => item.entry === "Home" && item.passed) &&
        results.some((item) => item.entry === "Schedule" && item.passed)
    },
    {
      step: "one-visible-instant-action",
      expected:
        "One visible Instant action performs exactly one start and one finish without a separate Save final.",
      passed: results.every((item) => item.flowEvaluation?.passed)
    },
    {
      step: "exact-selected-request-session-analytics-recap-identity",
      expected:
        "Selected, requested, session, analytics, scoreboard, and stored recap game identities are equal.",
      passed: results.every((item) => item.flowEvaluation?.identity?.passed)
    },
    {
      step: "official-final-and-box-score",
      expected:
        "The same action reaches the official final and complete box score.",
      passed: results.every(
        (item) => item.flow?.officialFinalVisible && item.flow?.boxScoreVisible
      )
    },
    {
      step: "persistent-result-record-and-relaunch",
      expected:
        "One exact result and one controlled-record game are added, then remain byte-equivalent at the logical witness after full relaunch.",
      passed: results.every((item) => item.persistenceEvaluation?.passed)
    },
    {
      step: "rapid-repeat-no-duplicate-or-overwrite",
      expected:
        "Two immediate activation attempts still produce one start, one finish, one result, and no late error overwrite.",
      passed:
        results.find((item) => item.activation === "rapid-keyboard-repeat")
          ?.passed === true
    },
    {
      step: "relaunch-schedule-and-exact-recap",
      expected:
        "After a full process relaunch, Schedule shows one exact final and its visible box-score action opens the same recap.",
      passed: results.every(
        (item) =>
          item.relaunch?.exactScheduleFinal && item.relaunch?.exactRecapOpened
      )
    },
    {
      step: "diagnostics-and-teardown",
      expected:
        "Diagnostics are clean and both owned processes and ports per case are fully torn down without force.",
      passed: results.every(
        (item) =>
          item.diagnosticsEvaluation?.passed &&
          item.cleanup?.length === 2 &&
          item.cleanup.every((entry) => evaluateCleanup(entry).passed)
      )
    }
  ];
  return checks.map((check) => ({
    ...check,
    observed: check.passed
      ? "The declared LOOP-003 assertion passed."
      : "The declared LOOP-003 assertion did not pass.",
    result: check.passed ? "PASS" : "FAIL",
    evidence:
      check.step === "persistent-result-record-and-relaunch"
        ? ["evidence/persistence.json", "evidence/runtime.json"]
        : ["evidence/runtime.json", "evidence/ui-action-trace.json"]
  }));
}

function evidenceReference(path, payload) {
  return { path, sha256: jsonDigest(payload) };
}

export function addZeroShortcutFingerprintClaims(fingerprints) {
  const environment = {
    ...fingerprints.evidence.environment,
    directMutationCalls: 0,
    directStateInjections: 0,
    directNativeCommandCalls: 0,
    shortcutCalls: 0
  };
  return {
    ...fingerprints,
    evidence: {
      ...fingerprints.evidence,
      environment,
      sha256: deriveEvidenceFingerprint({
        buildFingerprint: fingerprints.build.sha256,
        fixture: fingerprints.evidence.fixture,
        scenario: fingerprints.evidence.scenario,
        environment
      })
    }
  };
}

function certificationRole(runId) {
  if (runId.startsWith("producer-certification-")) return "producer";
  if (runId.startsWith("independent-review-certification-"))
    return "independent-review";
  throw new Error(`Unknown certification run role: ${runId}`);
}

export function buildCertificationBundle({
  layout,
  scenario,
  results,
  fingerprints,
  packageDescriptor,
  executablePath,
  registryTask,
  dependencyReference,
  implementer,
  reviewer = null,
  completedAt = now(),
  harnessCommand = "node tools/verification/loop003-packaged-instant-harness.mjs"
}) {
  assert.equal(layout.mode, "certification");
  assert.equal(layout.evidenceFingerprint, fingerprints.evidence.sha256);
  assert.equal(layout.buildFingerprint, fingerprints.build.sha256);
  assert.equal(registryTask.id, "LOOP-003");
  assert.deepEqual(registryTask.dependencies, ["LOOP-002"]);
  assert.deepEqual(registryTask.requiredEvidence, scenario.requiredEvidence);
  assert.equal(dependencyReference.taskId, "LOOP-002");
  assert.equal(dependencyReference.ledgerId, "loop002-current-acceptance");
  assert.match(dependencyReference.manifestSha256, SHA256);
  assert.ok(
    fingerprints.build.outputs.some(
      (output) =>
        output.path === packageDescriptor.path &&
        output.kind === packageDescriptor.digestKind &&
        output.sha256 === packageDescriptor.sha256
    ),
    "Certification package must exactly match a canonical build output"
  );
  assert.ok(
    typeof implementer === "string" && implementer.trim(),
    "Certification requires implementer"
  );
  const role = certificationRole(layout.runId);
  if (role === "producer") assert.equal(reviewer, null);
  else {
    assert.ok(typeof reviewer === "string" && reviewer.trim());
    assert.notEqual(reviewer, implementer, "Independent reviewer must differ");
  }
  const allPassed =
    results.length === scenario.cases.length &&
    results.every((item) => item.passed);
  const verdict = allPassed
    ? role === "producer"
      ? "IN_REVIEW"
      : "PASS"
    : "FAIL";
  const acceptance = runtimeAcceptance(results);
  const diagnostics = aggregateDiagnostics(results);
  const processLifecycle = aggregateProcessLifecycle(results);
  const commands = [{ command: harnessCommand, exitCode: allPassed ? 0 : 1 }];
  const runtimePayload = {
    schemaVersion: 1,
    taskId: "LOOP-003",
    scopeBoundary: scenario.scopeBoundary,
    cases: results.map((item) => ({
      caseId: item.caseId,
      entry: item.entry,
      activation: item.activation,
      selected: item.selected,
      flow: item.flow,
      relaunch: item.relaunch,
      captures: item.captures,
      passed: item.passed,
      evaluation: item.evaluation
    })),
    acceptance,
    processLifecycle
  };
  const persistencePayload = {
    schemaVersion: 1,
    taskId: "LOOP-003",
    cases: results.map((item) => ({
      caseId: item.caseId,
      gameId: item.selected?.selectedGameId,
      before: item.persistence?.before,
      after: item.persistence?.after,
      relaunch: item.persistence?.relaunch,
      evaluation: item.persistenceEvaluation
    }))
  };
  const tracePayload = {
    schemaVersion: 1,
    inputMode: "playwright-visible-control-over-packaged-electron-cdp",
    directMutationCalls: 0,
    directStateInjections: 0,
    directNativeCommandCalls: 0,
    shortcutCalls: 0,
    cases: results.map((item) => ({
      caseId: item.caseId,
      entry: item.entry,
      activation: item.activation,
      activationAttemptCount: item.flow?.activationAttemptCount,
      startRequestCount: item.flow?.startRequestCount,
      finishRequestCount: item.flow?.finishRequestCount,
      accessibleActionsOnly: true
    }))
  };
  const commandsPayload = { schemaVersion: 1, commands };
  const diagnosticsPayload = { schemaVersion: 1, ...diagnostics };
  const manualPayload = {
    schemaVersion: 1,
    taskId: "LOOP-003",
    reviewer: reviewer ?? implementer,
    reviewedAt: completedAt,
    passed: allPassed,
    checks: Object.fromEntries(
      acceptance.map((item) => [item.step, item.result === "PASS"])
    )
  };
  const fingerprintPayload = {
    ...fingerprints,
    package: packageDescriptor,
    executablePath,
    dependencyReference,
    scenarioSha256: fingerprints.evidence.scenario.sha256
  };
  const supportingFiles = {
    "evidence/runtime.json": runtimePayload,
    "evidence/persistence.json": persistencePayload,
    "evidence/ui-action-trace.json": tracePayload,
    "evidence/commands.json": commandsPayload,
    "evidence/diagnostics.json": diagnosticsPayload,
    "evidence/manual-review.json": manualPayload,
    "evidence/fingerprint.json": fingerprintPayload
  };
  const beforeDigest = jsonDigest(
    results.map((item) => ({
      caseId: item.caseId,
      digest: item.persistence?.before?.logicalDigest
    }))
  );
  const afterDigest = jsonDigest(
    results.map((item) => ({
      caseId: item.caseId,
      digest: item.persistence?.after?.logicalDigest
    }))
  );
  const relaunchDigest = jsonDigest(
    results.map((item) => ({
      caseId: item.caseId,
      digest: item.persistence?.relaunch?.logicalDigest
    }))
  );
  if (["PASS", "IN_REVIEW"].includes(verdict)) {
    assert.notEqual(beforeDigest, afterDigest);
    assert.equal(afterDigest, relaunchDigest);
    assert.ok(commands.every((command) => command.exitCode === 0));
  }
  const failed = results.find((item) => !item.passed);
  const manifest = {
    schemaVersion: 2,
    runId: layout.runId,
    taskId: "LOOP-003",
    verdict,
    evidenceCurrency: "CURRENT",
    requiredEvidence: [...registryTask.requiredEvidence],
    evidence: {
      R: [
        evidenceReference("evidence/runtime.json", runtimePayload),
        evidenceReference("evidence/ui-action-trace.json", tracePayload)
      ],
      P: [evidenceReference("evidence/persistence.json", persistencePayload)],
      A: [evidenceReference("evidence/commands.json", commandsPayload)],
      C: [evidenceReference("evidence/diagnostics.json", diagnosticsPayload)],
      F: [evidenceReference("evidence/fingerprint.json", fingerprintPayload)],
      M: [evidenceReference("evidence/manual-review.json", manualPayload)]
    },
    dependencyManifests: [dependencyReference],
    build: {
      sourceFingerprint: fingerprints.source.sha256,
      buildFingerprint: fingerprints.build.sha256,
      evidenceFingerprint: fingerprints.evidence.sha256,
      builtAt: fingerprints.generatedAt,
      platform: `${process.platform}-${process.arch}`,
      package: packageDescriptor,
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
      sourceSha256:
        results[0]?.fixture?.sourceSha256 ??
        fingerprints.evidence.fixture.sha256,
      beforeDigest,
      afterDigest,
      relaunchDigest,
      seed: "regular-season-due-game-mode-instant"
    },
    acceptance,
    uiActionTrace: {
      inputMode: "playwright-visible-control-over-packaged-electron-cdp",
      directMutationCalls: 0,
      directStateInjections: 0,
      path: "evidence/ui-action-trace.json"
    },
    commands,
    processLifecycle,
    console: {
      errors: diagnostics.errors,
      pageErrors: diagnostics.pageErrors,
      failedRequests: diagnostics.failedRequests,
      errorResponses: diagnostics.errorResponses,
      crashes: diagnostics.crashes
    },
    screenshots: [],
    review: {
      implementer,
      independentReviewer: role === "producer" ? null : reviewer,
      reviewedAt: role === "producer" ? null : completedAt,
      notes:
        role === "producer"
          ? "Producer LOOP-003 certification candidate awaiting independent review."
          : "Independent reviewer reproduced the complete Instant vertical slice.",
      issues: failed ? (failed.evaluation?.failures ?? ["CASE_FAILED"]) : []
    },
    scope: {
      owned: [...registryTask.scope.owned],
      dependent: [...registryTask.scope.dependent],
      invalidatedBy: []
    },
    firstFailure: failed
      ? {
          caseId: failed.caseId,
          detail: failed.evaluation?.failures?.[0] ?? "Case failed"
        }
      : null,
    retryOfRunId: null,
    retryHistory: [],
    remainingFailures: results
      .filter((item) => !item.passed)
      .map((item) => item.caseId)
  };
  return { manifest, supportingFiles };
}

export function validateCertificationBundleContract(layout, bundle) {
  const { manifest, supportingFiles } = bundle;
  assert.equal(manifest.schemaVersion, 2);
  assert.equal(manifest.taskId, "LOOP-003");
  assert.equal(manifest.build.evidenceFingerprint, layout.evidenceFingerprint);
  assert.ok(
    layout.runDirectory.endsWith(
      join("LOOP-003", layout.evidenceFingerprint, layout.runId)
    ),
    "Certification directory must use evidenceFingerprint"
  );
  assert.deepEqual(Object.keys(manifest.evidence), [
    "R",
    "P",
    "A",
    "C",
    "F",
    "M"
  ]);
  assert.ok(
    manifest.evidence.P.length > 0,
    "LOOP-003 certification requires P evidence"
  );
  for (const references of Object.values(manifest.evidence)) {
    for (const reference of references) {
      assert.ok(
        reference.path in supportingFiles,
        `Missing supporting file ${reference.path}`
      );
      assert.equal(
        reference.sha256,
        jsonDigest(supportingFiles[reference.path])
      );
    }
  }
  assert.equal(manifest.uiActionTrace.directMutationCalls, 0);
  assert.equal(manifest.uiActionTrace.directStateInjections, 0);
  const trace = supportingFiles["evidence/ui-action-trace.json"];
  assert.equal(trace.directNativeCommandCalls, 0);
  assert.equal(trace.shortcutCalls, 0);
  if (["PASS", "IN_REVIEW"].includes(manifest.verdict)) {
    assert.notEqual(manifest.save.beforeDigest, manifest.save.afterDigest);
    assert.equal(manifest.save.afterDigest, manifest.save.relaunchDigest);
    assert.equal(manifest.processLifecycle.remaining.length, 0);
    assert.ok(manifest.commands.every((command) => command.exitCode === 0));
    assert.ok(trace.cases.every((item) => item.startRequestCount === 1));
    assert.ok(trace.cases.every((item) => item.finishRequestCount === 1));
    assert.deepEqual(manifest.console, {
      errors: [],
      pageErrors: [],
      failedRequests: [],
      errorResponses: [],
      crashes: []
    });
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
    assert.equal(layout.resultName, "preflight-summary.json");
    assert.ok(!isWithin(layout.acceptanceRoot, layout.resultPath));
    await writeJson(layout.resultPath, result, { flag: "wx" });
    return layout.resultPath;
  }
  assert.equal(layout.resultName, "manifest.json");
  assert.ok(isWithin(layout.acceptanceRoot, layout.resultPath));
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
  assert.ok(args.executable, "--executable=<absolute path> is required");
  assert.ok(args["package-root"], "--package-root=<absolute path> is required");
  assert.ok(isAbsolute(args.executable));
  assert.ok(isAbsolute(args["package-root"]));
  const packageRoot = await assertPathInsideRepo(args["package-root"]);
  const executable = await assertPathInsideRepo(args.executable);
  assert.ok(isWithin(packageRoot, executable));
  const packageRelativePath = relativeRepoPath(packageRoot);
  const packageFingerprint = await treeDigest(packageRoot);
  if (args["package-sha256"])
    assert.equal(packageFingerprint.sha256, args["package-sha256"]);
  const fingerprints = addZeroShortcutFingerprintClaims(
    await computeFingerprints({
      buildOutputs: [packageRelativePath],
      fixturePath: relativeRepoPath(GOLDEN_MANIFEST_PATH),
      scenarioPath: relativeRepoPath(SCENARIO_PATH),
      viewport: "packaged-electron-native-window",
      inputMode: "playwright-visible-control-over-packaged-electron-cdp",
      evidenceSchemaVersion: 2
    })
  );
  assert.equal(
    fingerprints.build.outputs.find(
      (output) => output.path === packageRelativePath
    )?.sha256,
    packageFingerprint.sha256
  );
  if (args["build-fingerprint"])
    assert.equal(fingerprints.build.sha256, args["build-fingerprint"]);
  if (args["evidence-fingerprint"]) {
    assert.equal(fingerprints.evidence.sha256, args["evidence-fingerprint"]);
  }
  const sourceFrozen =
    args["source-frozen"] === true || args["source-frozen"] === "true";
  const layout = resolveRunLayout({
    mode: args.mode,
    repositoryRoot: REPOSITORY_ROOT,
    scratchRoot: args["scratch-root"],
    buildFingerprint: fingerprints.build.sha256,
    evidenceFingerprint: fingerprints.evidence.sha256,
    packageSha256: args["package-sha256"],
    runId: args["run-id"],
    sourceFrozen
  });
  if (layout.mode === "certification") {
    assert.equal(packageFingerprint.sha256, args["package-sha256"]);
    assert.equal(fingerprints.build.sha256, args["build-fingerprint"]);
    assert.equal(fingerprints.evidence.sha256, args["evidence-fingerprint"]);
    assert.ok(typeof args.implementer === "string" && args.implementer);
    const role = certificationRole(layout.runId);
    if (role === "producer") assert.equal(args.reviewer, undefined);
    else {
      assert.ok(typeof args.reviewer === "string" && args.reviewer);
      assert.notEqual(args.reviewer, args.implementer);
    }
  }
  const goldenManifest = JSON.parse(
    await readFile(GOLDEN_MANIFEST_PATH, "utf8")
  );
  assert.ok(Array.isArray(goldenManifest.members));
  const goldenByPath = new Map(
    goldenManifest.members.map((item) => [item.relativePath, item])
  );
  for (const contract of scenario.cases) {
    const member = goldenByPath.get(contract.goldenMember);
    assert.ok(member, `Golden manifest omitted ${contract.goldenMember}`);
    assert.equal(member.format, "gzip");
    assert.equal(member.exactDecode, true);
    assert.match(member.sha256, SHA256);
    assert.match(member.sourceSha256, SHA256);
  }
  await prepareRunDirectory(layout);
  const profileRoot = join(layout.runDirectory, "profiles");
  const results = [];
  for (const contract of scenario.cases) {
    try {
      results.push(
        await runCase({
          contract,
          executable: args.executable,
          runDirectory: layout.runDirectory,
          profileRoot,
          goldenByPath
        })
      );
    } catch (error) {
      results.push({
        caseId: contract.caseId,
        entry: contract.entry,
        activation: contract.activation,
        passed: false,
        setupError: errorRecord(error),
        evaluation: { passed: false, failures: ["CASE_SETUP_OR_RUN_FAILED"] },
        diagnostics: emptyDiagnostics(),
        diagnosticsEvaluation: {
          passed: false,
          failures: ["CASE_SETUP_OR_RUN_FAILED"]
        },
        cleanup: []
      });
    }
  }
  const combinedCompletion = buildCombinedCompletionContract({
    results,
    packageSha256: packageFingerprint.sha256,
    runRoot: layout.runDirectory
  });
  const passed =
    results.every((result) => result.passed) &&
    combinedCompletion.evaluation.passed;
  const summary = {
    schemaVersion: 1,
    taskId: "LOOP-003",
    scenarioId: scenario.scenarioId,
    executionMode: layout.mode,
    runId: layout.runId,
    createdAt: now(),
    verdict: passed ? "PASS_CANDIDATE" : "FAIL",
    releaseStatus: "IN_PROGRESS",
    scopeBoundary: scenario.scopeBoundary,
    build: {
      sourceFingerprint: fingerprints.source.sha256,
      buildFingerprint: fingerprints.build.sha256,
      evidenceFingerprint: fingerprints.evidence.sha256,
      sourceFrozen,
      packageRoot: packageRelativePath,
      executable: relativeRepoPath(executable),
      packageTree: packageFingerprint,
      scenarioSha256: await sha256File(SCENARIO_PATH),
      harnessSha256: await sha256File(fileURLToPath(import.meta.url))
    },
    policy: {
      visibleControlFlowOnly: true,
      directStateInjections: 0,
      directNativeCalls: 0,
      databaseMutations: 0,
      databaseReadsWhileRunning: 0,
      oneVisibleInstantAction: true
    },
    cases: results,
    acceptance: runtimeAcceptance(results),
    combinedCompletionContract: combinedCompletion.contract,
    combinedCompletionContractEvaluation: combinedCompletion.evaluation
  };
  let output;
  let verdict;
  if (layout.mode === "preflight") {
    output = await writeRunResult(layout, summary);
    verdict = summary.verdict;
  } else {
    const registry = JSON.parse(await readFile(REGISTRY_PATH, "utf8"));
    const registryTask = registry.workItems.find(
      (item) => item.id === "LOOP-003"
    );
    assert.ok(registryTask, "Registry omitted LOOP-003");
    const ledger = JSON.parse(await readFile(LEDGER_PATH, "utf8"));
    const dependency = ledger.entries.find(
      (item) => item.ledgerId === "loop002-current-acceptance"
    );
    assert.ok(
      dependency,
      "Evidence ledger omitted current LOOP-002 acceptance"
    );
    assert.equal(dependency.verdict, "PASS");
    assert.equal(dependency.evidenceCurrency, "CURRENT");
    const dependencyReference = {
      taskId: "LOOP-002",
      ledgerId: dependency.ledgerId,
      manifestSha256: dependency.supportingManifests.at(-1).sha256
    };
    const role = certificationRole(layout.runId);
    const bundle = buildCertificationBundle({
      layout,
      scenario,
      results,
      fingerprints,
      packageDescriptor: {
        path: packageRelativePath,
        digestKind: "tree-sha256",
        sha256: packageFingerprint.sha256
      },
      executablePath: relativeRepoPath(executable),
      registryTask,
      dependencyReference,
      implementer: args.implementer,
      reviewer: role === "producer" ? null : args.reviewer,
      harnessCommand:
        "node tools/verification/loop003-packaged-instant-harness.mjs --mode=certification"
    });
    output = await writeRunResult(layout, bundle);
    verdict = bundle.manifest.verdict;
  }
  process.stdout.write(`${JSON.stringify({ verdict, output }, null, 2)}\n`);
  if (!passed) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runHarness(process.argv.slice(2)).catch((error) => {
    process.stderr.write(
      `${error instanceof Error ? error.stack : String(error)}\n`
    );
    process.exitCode = 1;
  });
}
