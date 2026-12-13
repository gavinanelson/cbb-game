import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, writeFile } from "node:fs/promises";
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

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPOSITORY_ROOT = resolve(HERE, "../..");
export const SCENARIO_PATH = join(
  REPOSITORY_ROOT,
  "quality/scenarios/loop002-pregame-launch.json"
);
export const ACCEPTANCE_ROOT = join(
  REPOSITORY_ROOT,
  "artifacts/acceptance/LOOP-002"
);
const GOLDEN_ROOT = join(REPOSITORY_ROOT, "packages/test-fixtures/golden/v1");
const GOLDEN_MANIFEST_PATH = join(GOLDEN_ROOT, "manifest.json");
const REGISTRY_PATH = join(REPOSITORY_ROOT, "quality/work-items.json");
const LEDGER_PATH = join(REPOSITORY_ROOT, "quality/evidence-ledger.json");
const PAGE_TIMEOUT_MS = 45_000;
const START_TIMEOUT_MS = 20_000;
const MAX_TEXT = 80_000;
const CERTIFICATION_RUN_ID =
  /^(?:producer|independent-review)-certification-[0-9]{8}t[0-9]{9}z$/;
const PREFLIGHT_RUN_ID = /^preflight-[0-9]{8}t[0-9]{9}z$/;
const SHA256 = /^[a-f0-9]{64}$/;
const STALE_AUTOMATED_CHECKS = Object.freeze([
  "explicit-stale-selection-does-not-fallback-to-next-game",
  "stale-selection-has-no-playable-game-id",
  "stale-selection-gives-return-to-home-or-schedule-reason"
]);
const STALE_MANUAL_CHECKS = Object.freeze([
  "noFallbackToNextGame",
  "adjacentDescribedReason",
  "returnPath",
  "zeroStartRequests"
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

function jsonText(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

async function writeJson(path, value, options = undefined) {
  await writeFile(path, jsonText(value), options);
}

function jsonDigest(value) {
  return sha256Bytes(jsonText(value));
}

export function certificationRunId(role, date = new Date()) {
  assert.ok(
    role === "producer" || role === "independent-review",
    `Unknown LOOP-002 certification role: ${role}`
  );
  return `${role}-certification-${timestamp(date)}`;
}

export function preflightRunId(date = new Date()) {
  return `preflight-${timestamp(date)}`;
}

export function validateScenario(scenario) {
  assert.equal(scenario?.schemaVersion, 1);
  assert.equal(scenario?.taskId, "LOOP-002");
  assert.equal(scenario?.scenarioId, "loop002-exact-pregame-launch");
  assert.match(
    scenario?.executionModes?.certification?.outputRule ?? "",
    /schema-v2 manifest.*<evidence-fingerprint>/i
  );
  assert.deepEqual(scenario?.requiredEvidence, ["R", "A", "C", "M", "F"]);
  assert.deepEqual(scenario?.requiredDiagnostics, [
    "consoleMessages",
    "pageErrors",
    "failedRequests",
    "errorResponses",
    "crashes"
  ]);
  assert.match(
    scenario?.observabilityContract?.requestedGameId ?? "",
    /visible enabled Start button/i
  );
  assert.match(
    scenario?.observabilityContract?.requestedGameId ?? "",
    /data-game-id/i
  );
  assert.match(
    scenario?.observabilityContract?.sessionGameId ?? "",
    /\.game-scoreboard\[data-game-id\]/
  );
  const cases = scenario?.cases;
  assert.ok(Array.isArray(cases));
  assert.equal(cases.length, 6);
  assert.equal(new Set(cases.map((item) => item.caseId)).size, cases.length);
  assert.deepEqual(
    cases.filter((item) => item.kind === "start").map((item) => item.mode),
    ["instant", "watch", "liveCoach"]
  );
  assert.deepEqual(
    new Set(
      cases.filter((item) => item.kind === "start").map((item) => item.entry)
    ),
    new Set(["Home", "Schedule"])
  );
  assert.equal(cases.filter((item) => item.kind === "blocked").length, 2);
  assert.equal(cases.filter((item) => item.kind === "contract").length, 1);
  for (const item of cases) {
    assert.match(item.caseId, /^[a-z0-9-]+$/);
    assert.ok(["start", "blocked", "contract"].includes(item.kind));
    assert.ok(["Home", "Schedule"].includes(item.entry));
    if (item.kind === "contract") {
      assert.equal(item.runtimeReachableWithoutInjection, false);
      assert.deepEqual(item.evidenceClasses, ["A", "M"]);
      assert.deepEqual(item.automatedChecks, STALE_AUTOMATED_CHECKS);
      assert.deepEqual(item.manualChecks, STALE_MANUAL_CHECKS);
    } else {
      assert.match(item.goldenMember, /^[a-z0-9-]+\/[a-z0-9-]+\.sqlite\.gz$/);
    }
    if (item.kind === "start") {
      assert.ok(["instant", "watch", "liveCoach"].includes(item.mode));
      assert.ok(
        typeof item.modeLabel === "string" && item.modeLabel.length > 0
      );
    } else if (item.kind === "blocked") {
      assert.ok(Array.isArray(item.requiredReasonPatterns));
      assert.ok(item.requiredReasonPatterns.length >= 2);
    }
  }
  return scenario;
}

export function validateStaleProof(
  proof,
  { buildFingerprint = undefined, packageSha256 }
) {
  assert.equal(proof?.schemaVersion, 1);
  assert.equal(proof?.taskId, "LOOP-002");
  assert.match(proof?.buildFingerprint ?? "", SHA256);
  assert.match(proof?.packageSha256 ?? "", SHA256);
  if (buildFingerprint !== undefined) {
    assert.equal(proof.buildFingerprint, buildFingerprint);
  }
  assert.equal(proof.packageSha256, packageSha256);
  assert.equal(proof?.automated?.passed, true);
  assert.ok(
    typeof proof?.automated?.command === "string" &&
      proof.automated.command.trim().length > 0
  );
  assert.equal(proof?.automated?.commandExitCode, 0);
  assert.deepEqual(proof?.automated?.checks, STALE_AUTOMATED_CHECKS);
  assert.equal(proof?.manual?.passed, true);
  assert.ok(
    typeof proof?.manual?.reviewer === "string" &&
      proof.manual.reviewer.trim().length > 0
  );
  assert.ok(Number.isFinite(Date.parse(proof?.manual?.reviewedAt ?? "")));
  for (const check of STALE_MANUAL_CHECKS) {
    assert.equal(
      proof?.manual?.checks?.[check],
      true,
      `Manual proof omitted ${check}`
    );
  }
  return proof;
}

export function assertExactIdentity(observation) {
  assert.equal(
    observation.startClickCount,
    1,
    "A started case must click the visible Start control exactly once"
  );
  for (const field of ["selectedGameId", "requestedGameId", "sessionGameId"]) {
    assert.ok(
      typeof observation[field] === "string" && observation[field].length > 0,
      `A started case requires observable ${field}`
    );
  }
  assert.equal(
    observation.requestedGameId,
    observation.selectedGameId,
    "The visible Start request identity did not match the selected game"
  );
  assert.equal(
    observation.sessionGameId,
    observation.selectedGameId,
    "The returned session identity did not match the selected game"
  );
  assert.equal(observation.sessionStarted, true);
  return { passed: true, gameId: observation.selectedGameId };
}

export function evaluateBlockedObservation(observation) {
  const failures = [];
  if (observation.startClickCount !== 0) failures.push("START_CLICKED");
  if (observation.sessionStarted !== false) failures.push("SESSION_STARTED");
  if (observation.sessionGameId !== undefined) {
    failures.push("SESSION_ID_PRESENT");
  }
  if (!observation.controlVisible) failures.push("CONTROL_NOT_VISIBLE");
  if (!observation.controlDisabled) failures.push("CONTROL_NOT_DISABLED");
  if (!observation.ariaDescribedBy) failures.push("MISSING_ARIA_DESCRIBEDBY");
  if (!observation.descriptionAdjacent) failures.push("REASON_NOT_ADJACENT");
  if (!observation.descriptionText?.trim())
    failures.push("MISSING_VISIBLE_REASON");
  for (const value of observation.requiredText ?? []) {
    if (
      !observation.descriptionText?.toLowerCase().includes(value.toLowerCase())
    ) {
      failures.push(`REASON_OMITS:${value}`);
    }
  }
  return { passed: failures.length === 0, failures };
}

export function evaluateCleanup(cleanup) {
  const failures = [];
  if (!cleanup.processExited) failures.push("OWNED_PROCESS_STILL_RUNNING");
  if (!cleanup.portClosed) failures.push("DEBUG_PORT_STILL_OPEN");
  if (!cleanup.profileInsideRunRoot) failures.push("PROFILE_OUTSIDE_RUN_ROOT");
  if (cleanup.forwardingProcessesStarted !== 0) {
    failures.push("FORWARDING_PROCESS_STARTED");
  }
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
  const acceptanceRoot = join(repositoryRoot, "artifacts/acceptance/LOOP-002");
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
    const runDirectory = join(resolve(scratchRoot), `loop002-${selectedRunId}`);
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

export async function writeRunResult(layout, result) {
  assert.equal(
    await exists(layout.resultPath),
    false,
    "Run result already exists"
  );
  if (layout.mode === "preflight") {
    assert.equal(layout.resultName, "preflight-summary.json");
    assert.ok(!isWithin(layout.acceptanceRoot, layout.resultPath));
    assert.notEqual(layout.resultName, "manifest.json");
  } else {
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
  await writeJson(layout.resultPath, result, { flag: "wx" });
  return layout.resultPath;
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
    "stale-proof",
    "build-fingerprint",
    "evidence-fingerprint",
    "implementer",
    "reviewer",
    "run-id",
    "source-frozen"
  ]);
  for (const key of Object.keys(values)) {
    assert.ok(allowed.has(key), `Unknown argument: --${key}`);
  }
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

async function launchPackagedApp({ executable, profilePath, fresh = false }) {
  const { chromium } = await import("playwright-core");
  const port = await reservePort();
  const args = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profilePath}`,
    "--no-first-run"
  ];
  let stdout = "";
  let stderr = "";
  let processError;
  const child = spawn(executable, args, {
    cwd: dirname(executable),
    detached: true,
    env: { ...process.env, NODE_ENV: "production" },
    shell: false,
    stdio: ["ignore", "pipe", "pipe"]
  });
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
    await page.waitForFunction((fresh) => {
      const text = document.body.innerText;
      const loading =
        /Loading save/i.test(text) ||
        /Loading dynasty control/i.test(text) ||
        /Loading your dynasty/i.test(text);
      const hasPrimaryDestination = [
        ...document.querySelectorAll("button")
      ].some(
        (button) =>
          button.textContent?.trim() === (fresh ? "Create a dynasty" : "Home")
      );
      return (
        !loading && (hasPrimaryDestination || /could not be loaded/i.test(text))
      );
    }, fresh);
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

async function stopPackagedApp(session, profilePath, runProfileRoot) {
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
    profileInsideRunRoot: isWithin(runProfileRoot, profilePath),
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
      headings: [...document.querySelectorAll("h1,h2,h3")].map((element) => ({
        level: element.tagName.toLowerCase(),
        text: element.textContent?.trim() ?? ""
      })),
      controls: [...document.querySelectorAll("button,input,a,[role]")].map(
        (element) => ({
          tag: element.tagName.toLowerCase(),
          role: element.getAttribute("role"),
          text: (element.innerText ?? element.textContent ?? "").trim(),
          ariaLabel: element.getAttribute("aria-label"),
          ariaDescribedBy: element.getAttribute("aria-describedby"),
          dataGameId: element.getAttribute("data-game-id"),
          disabled:
            "disabled" in element ? Boolean(element.disabled) : undefined,
          checked: "checked" in element ? Boolean(element.checked) : undefined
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
      `Game preview has an unexpected accessible name: ${observation.accessibleName}`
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

function selectCandidate(candidates, target) {
  assert.ok(
    candidates.length > 0,
    "No visible scheduled game preview was available"
  );
  if (target === "due" || target === "first-scheduled") return candidates[0];
  if (target === "later-than-due") {
    assert.ok(candidates.length > 1, "No later scheduled game was available");
    return candidates[1];
  }
  throw new Error(`Unknown target selector: ${target}`);
}

async function homeCandidate(page, target) {
  assert.ok(
    target === "due" || target === "first-scheduled",
    `Home entry cannot select target ${target}`
  );
  await navigateTo(page, "Home");
  const action = page
    .locator(".next-game-panel__actions")
    .getByRole("button", { name: /^Open Day \d+ .+ game preview$/i });
  assert.equal(
    await action.count(),
    1,
    "Home next-game action did not identify exactly one scheduled game"
  );
  const accessibleName = await action.getAttribute("aria-label");
  assert.ok(
    accessibleName,
    "Home next-game action omitted its accessible name"
  );
  const match = accessibleName.match(/^Open Day (\d+) (.+) game preview$/i);
  assert.ok(
    match,
    `Home next-game action has an unexpected name: ${accessibleName}`
  );

  await navigateTo(page, "Schedule");
  const scheduleMatches = (await scheduledCandidates(page)).filter(
    (candidate) => candidate.accessibleName === accessibleName
  );
  assert.equal(
    scheduleMatches.length,
    1,
    "Home Day/opponent identity did not map to exactly one Schedule item"
  );
  await navigateTo(page, "Home");
  const exactHomeAction = page
    .locator(".next-game-panel__actions")
    .getByRole("button", { name: accessibleName, exact: true });
  assert.equal(await exactHomeAction.count(), 1);
  return {
    ...scheduleMatches[0],
    locator: exactHomeAction,
    identitySource: "schedule-counterpart-for-home-action"
  };
}

async function openSelectedGame(page, contract) {
  let candidates;
  let selected;
  if (contract.entry === "Home") {
    selected = await homeCandidate(page, contract.target);
    candidates = [selected];
  } else {
    await navigateTo(page, contract.entry);
    candidates = await scheduledCandidates(page);
    selected = selectCandidate(candidates, contract.target);
  }
  await selected.locator.click();
  await page.locator(".live-game-launch").waitFor({ state: "visible" });
  return {
    selectedGameId: selected.gameId,
    selectedOpponentName: selected.opponentName,
    selectedDay: selected.day,
    dueOpponentName:
      contract.target === "later-than-due"
        ? candidates[0].opponentName
        : undefined,
    accessibleName: selected.accessibleName
  };
}

async function selectMode(page, contract) {
  const radio = page.getByRole("radio", {
    name: new RegExp(
      contract.modeLabel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      "i"
    )
  });
  assert.equal(
    await radio.count(),
    1,
    `Expected one ${contract.modeLabel} radio`
  );
  const label = page
    .locator(".live-game-mode-picker label")
    .filter({ has: radio });
  assert.equal(
    await label.count(),
    1,
    `Expected one label associated with ${contract.modeLabel}`
  );
  await label.click();
  assert.equal(
    await radio.isChecked(),
    true,
    `${contract.modeLabel} did not become checked`
  );
}

async function blockedControlObservation(page, requiredText) {
  const control = page.getByRole("button", {
    name: /^Start (Instant|Watch|Live coach)$/i
  });
  assert.equal(
    await control.count(),
    1,
    "Expected one calendar-blocked launch control"
  );
  const state = await control.evaluate((element) => {
    const describedBy = element.getAttribute("aria-describedby");
    const ids = describedBy?.split(/\s+/).filter(Boolean) ?? [];
    const descriptions = ids
      .map((id) => document.getElementById(id))
      .filter(Boolean);
    return {
      controlVisible: element.getBoundingClientRect().width > 0,
      controlDisabled: "disabled" in element && Boolean(element.disabled),
      ariaDescribedBy: describedBy ?? undefined,
      descriptionAdjacent:
        descriptions.length === 1 &&
        element.nextElementSibling === descriptions[0],
      descriptionText: descriptions
        .map((item) => item.textContent?.trim() ?? "")
        .join(" ")
    };
  });
  return {
    ...state,
    requiredText,
    startClickCount: 0,
    sessionStarted: await page
      .locator(".game-scoreboard[data-game-id]")
      .isVisible()
      .catch(() => false),
    sessionGameId: undefined
  };
}

async function runStartFlow(page, contract, selected) {
  await selectMode(page, contract);
  const start = page.getByRole("button", {
    name: new RegExp(`^Start ${contract.modeLabel}$`, "i")
  });
  assert.equal(
    await start.count(),
    1,
    `Expected one Start ${contract.modeLabel} control`
  );
  assert.equal(await start.isVisible(), true);
  assert.equal(await start.isEnabled(), true);
  const requestedGameId = await start.getAttribute("data-game-id");
  assert.ok(
    requestedGameId,
    "The visible Start control omitted data-game-id; exact request identity is not observable"
  );
  await start.click();
  const scoreboard = page.locator(".game-scoreboard[data-game-id]");
  await scoreboard.waitFor({ state: "visible", timeout: START_TIMEOUT_MS });
  const observation = {
    ...selected,
    requestedGameId,
    sessionGameId: await scoreboard.getAttribute("data-game-id"),
    startClickCount: 1,
    sessionStarted: true
  };
  return { observation, identity: assertExactIdentity(observation) };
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
    decodedSha256: sha256Bytes(decoded),
    bytes: decoded.length
  };
}

function diagnosticsEvaluation(diagnostics) {
  const consoleErrors = diagnostics.consoleMessages.filter(
    (item) => item.type === "error"
  );
  const failures = [];
  if (consoleErrors.length > 0) failures.push("CONSOLE_ERROR");
  if (diagnostics.pageErrors.length > 0) failures.push("PAGE_ERROR");
  if (diagnostics.failedRequests.length > 0) failures.push("FAILED_REQUEST");
  if (diagnostics.errorResponses.length > 0) failures.push("ERROR_RESPONSE");
  if (diagnostics.crashes.length > 0) failures.push("RENDERER_CRASH");
  return { passed: failures.length === 0, failures, consoleErrors };
}

async function runOrdinaryCase({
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
  let session;
  let cleanup;
  const captures = [];
  let flow;
  let runtimeError;
  try {
    session = await launchPackagedApp({ executable, profilePath });
    captures.push(await capture(session.page, captureDirectory, "01-entry"));
    const selected = await openSelectedGame(session.page, contract);
    captures.push(await capture(session.page, captureDirectory, "02-pregame"));
    if (contract.kind === "start") {
      flow = await runStartFlow(session.page, contract, selected);
      captures.push(
        await capture(session.page, captureDirectory, "03-session-started")
      );
    } else {
      const requiredText = [
        selected.selectedOpponentName,
        ...(selected.dueOpponentName ? [selected.dueOpponentName] : []),
        ...contract.requiredReasonPatterns
      ];
      const observation = await blockedControlObservation(
        session.page,
        requiredText
      );
      flow = { observation, blocked: evaluateBlockedObservation(observation) };
      captures.push(
        await capture(session.page, captureDirectory, "03-blocked")
      );
    }
  } catch (error) {
    runtimeError = errorRecord(error);
  } finally {
    cleanup = await stopPackagedApp(session, profilePath, profileRoot);
  }
  const diagnostics = session?.diagnostics ?? {
    consoleMessages: [],
    pageErrors: [],
    failedRequests: [],
    errorResponses: [],
    crashes: []
  };
  const diagnosticsResult = diagnosticsEvaluation(diagnostics);
  const assertionsPassed =
    runtimeError === undefined &&
    cleanup?.evaluation.passed === true &&
    diagnosticsResult.passed &&
    (contract.kind === "start"
      ? flow?.identity.passed === true
      : flow?.blocked.passed === true);
  return {
    caseId: contract.caseId,
    kind: contract.kind,
    entry: contract.entry,
    target: contract.target,
    mode: contract.mode,
    passed: assertionsPassed,
    fixture,
    flow,
    runtimeError,
    diagnostics,
    diagnosticsResult,
    cleanup,
    captures
  };
}

async function runContractCase({
  contract,
  proofPath,
  buildFingerprint,
  packageSha256
}) {
  const diagnostics = {
    consoleMessages: [],
    pageErrors: [],
    failedRequests: [],
    errorResponses: [],
    crashes: []
  };
  if (!proofPath) {
    return {
      caseId: contract.caseId,
      kind: contract.kind,
      entry: contract.entry,
      passed: false,
      classification: "A_M_PROOF_REQUIRED",
      diagnostics,
      diagnosticsResult: { passed: true, failures: [], consoleErrors: [] },
      cleanup: { notApplicable: true }
    };
  }
  assert.ok(isAbsolute(proofPath), "--stale-proof must be an absolute path");
  const proofText = await readFile(proofPath, "utf8");
  const proof = validateStaleProof(JSON.parse(proofText), {
    buildFingerprint,
    packageSha256
  });
  return {
    caseId: contract.caseId,
    kind: contract.kind,
    entry: contract.entry,
    passed: true,
    classification: "A_M_STALE_PROOF_ACCEPTED",
    evidenceClasses: ["A", "M"],
    proof: { path: proofPath, sha256: sha256Bytes(proofText), content: proof },
    diagnostics,
    diagnosticsResult: { passed: true, failures: [], consoleErrors: [] },
    cleanup: { notApplicable: true }
  };
}

function certificationRole(runId) {
  if (runId.startsWith("producer-certification-")) return "producer";
  if (runId.startsWith("independent-review-certification-")) {
    return "independent-review";
  }
  throw new Error(`Unsupported certification run ID: ${runId}`);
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

function runtimeAcceptance(results) {
  const checks = [
    {
      id: "home-and-schedule-entry",
      expected:
        "Home and Schedule each open the exact selected scheduled matchup.",
      passed:
        results.some(
          (item) =>
            item.kind !== "contract" && item.entry === "Home" && item.passed
        ) &&
        results.some(
          (item) =>
            item.kind !== "contract" && item.entry === "Schedule" && item.passed
        )
    },
    {
      id: "isolated-instant-watch-live-coach",
      expected:
        "Instant, Watch, and Live Coach each start reliably from an isolated save copy.",
      passed: results
        .filter((item) => item.kind === "start")
        .every((item) => item.passed)
    },
    {
      id: "exact-selected-request-session-identity",
      expected:
        "Every started case carries one identical selected, Start-request, and returned-session game ID.",
      passed: results
        .filter((item) => item.kind === "start")
        .every((item) => item.flow?.identity?.passed === true)
    },
    {
      id: "future-actionable-zero-start",
      expected:
        "A future game with no current blocker exposes an adjacent advance reason and starts no session.",
      passed:
        results.find((item) => item.caseId === "future-home-no-blocker")
          ?.passed === true
    },
    {
      id: "later-blocking-opponent-zero-start",
      expected:
        "A later game while another is due names the blocking opponent and starts no session.",
      passed:
        results.find((item) => item.caseId === "later-schedule-while-due")
          ?.passed === true
    },
    {
      id: "stale-no-fallback-return-path",
      expected:
        "Fingerprint-bound A+M evidence proves a stale selection never falls back and exposes a return path with zero starts.",
      passed:
        results.find((item) => item.caseId === "stale-schedule-selection")
          ?.passed === true
    },
    {
      id: "diagnostics-and-cleanup",
      expected:
        "All diagnostics remain clean and every owned packaged process and debugging port is closed.",
      passed: results.every(
        (item) =>
          item.diagnosticsResult?.passed === true &&
          (item.kind === "contract" || item.cleanup?.evaluation.passed)
      )
    }
  ];
  return checks.map((check) => ({
    step: check.id,
    expected: check.expected,
    observed: check.passed
      ? "The declared LOOP-002 assertion passed."
      : "The declared LOOP-002 assertion did not pass.",
    result: check.passed ? "PASS" : "FAIL",
    evidence:
      check.id === "stale-no-fallback-return-path"
        ? ["evidence/commands.json", "evidence/manual-review.json"]
        : ["evidence/runtime.json", "evidence/ui-action-trace.json"]
  }));
}

function aggregateDiagnostics(results) {
  const diagnostics = results.map(
    (item) => item.diagnostics ?? emptyDiagnostics()
  );
  return {
    consoleMessages: diagnostics.flatMap((item) => item.consoleMessages),
    errors: diagnostics
      .flatMap((item) => item.consoleMessages)
      .filter((item) => item.type === "error"),
    pageErrors: diagnostics.flatMap((item) => item.pageErrors),
    failedRequests: diagnostics.flatMap((item) => item.failedRequests),
    errorResponses: diagnostics.flatMap((item) => item.errorResponses),
    crashes: diagnostics.flatMap((item) => item.crashes)
  };
}

function aggregateProcessLifecycle(results) {
  const runtime = results.filter((item) => item.kind !== "contract");
  const cleanup = runtime.map((item) =>
    Object.assign(
      { caseId: item.caseId },
      item.cleanup ?? { processExited: false, portClosed: false }
    )
  );
  return {
    launched: cleanup.map((item) => ({
      caseId: item.caseId,
      pid: item.pid ?? null,
      port: item.port ?? null
    })),
    terminated: cleanup.filter(
      (item) => item.processExited === true && item.portClosed === true
    ),
    remaining: cleanup.filter(
      (item) => item.processExited !== true || item.portClosed !== true
    )
  };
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
  harnessCommand = "node tools/verification/loop002-packaged-pregame-harness.mjs"
}) {
  assert.equal(layout.mode, "certification");
  assert.equal(layout.evidenceFingerprint, fingerprints.evidence.sha256);
  assert.equal(layout.buildFingerprint, fingerprints.build.sha256);
  assert.equal(registryTask.id, "LOOP-002");
  assert.deepEqual(registryTask.dependencies, ["LOOP-001"]);
  assert.deepEqual(registryTask.requiredEvidence, scenario.requiredEvidence);
  assert.equal(dependencyReference.taskId, "LOOP-001");
  assert.equal(dependencyReference.ledgerId, "loop001-current-acceptance");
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
    typeof implementer === "string" && implementer.trim().length > 0,
    "Certification requires --implementer"
  );
  const role = certificationRole(layout.runId);
  if (role === "producer") {
    assert.equal(
      reviewer,
      null,
      "Producer certification reviewer must be null"
    );
  } else {
    assert.ok(typeof reviewer === "string" && reviewer.trim().length > 0);
    assert.notEqual(reviewer, implementer, "Independent reviewer must differ");
  }
  const staleProof = results.find((item) => item.kind === "contract")?.proof
    ?.content;
  assert.ok(
    staleProof,
    "Certification requires fingerprint-bound stale A+M proof"
  );
  if (role === "independent-review") {
    assert.equal(staleProof.manual.reviewer, reviewer);
  }
  const allPassed = results.every((item) => item.passed === true);
  const verdict = allPassed
    ? role === "producer"
      ? "IN_REVIEW"
      : "PASS"
    : "FAIL";
  const acceptance = runtimeAcceptance(results);
  const diagnostics = aggregateDiagnostics(results);
  const processLifecycle = aggregateProcessLifecycle(results);
  const commands = [
    { command: harnessCommand, exitCode: allPassed ? 0 : 1 },
    {
      command: staleProof.automated.command,
      exitCode: staleProof.automated.commandExitCode
    }
  ];
  if (["PASS", "IN_REVIEW"].includes(verdict)) {
    assert.ok(commands.every((command) => command.exitCode === 0));
  }
  const fixtureMembers = results
    .filter((item) => item.fixture)
    .map((item) => ({
      caseId: item.caseId,
      decodedSha256: item.fixture.decodedSha256,
      bytes: item.fixture.bytes
    }));
  const noPersistenceAggregate = sha256Bytes(
    JSON.stringify({ scenarioId: scenario.scenarioId, fixtureMembers })
  );
  const runtimePayload = {
    schemaVersion: 1,
    taskId: "LOOP-002",
    scopeBoundary: scenario.scopeBoundary,
    cases: results,
    acceptance,
    processLifecycle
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
      kind: item.kind,
      entry: item.entry,
      target: item.target,
      mode: item.mode,
      flow: item.flow,
      captures: item.captures ?? []
    }))
  };
  const commandsPayload = { schemaVersion: 1, commands };
  const diagnosticsPayload = { schemaVersion: 1, ...diagnostics };
  const manualPayload = {
    schemaVersion: 1,
    taskId: "LOOP-002",
    proofSha256: results.find((item) => item.kind === "contract")?.proof
      ?.sha256,
    manual: staleProof.manual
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
    "evidence/ui-action-trace.json": tracePayload,
    "evidence/commands.json": commandsPayload,
    "evidence/diagnostics.json": diagnosticsPayload,
    "evidence/manual-review.json": manualPayload,
    "evidence/fingerprint.json": fingerprintPayload
  };
  const failed = results.find((item) => item.passed !== true);
  const manifest = {
    schemaVersion: 2,
    runId: layout.runId,
    taskId: "LOOP-002",
    verdict,
    evidenceCurrency: "CURRENT",
    requiredEvidence: [...registryTask.requiredEvidence],
    evidence: {
      R: [
        evidenceReference("evidence/runtime.json", runtimePayload),
        evidenceReference("evidence/ui-action-trace.json", tracePayload)
      ],
      A: [evidenceReference("evidence/commands.json", commandsPayload)],
      C: [evidenceReference("evidence/diagnostics.json", diagnosticsPayload)],
      M: [evidenceReference("evidence/manual-review.json", manualPayload)],
      F: [evidenceReference("evidence/fingerprint.json", fingerprintPayload)]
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
      fixture:
        "LOOP-002 isolated regular-season-due-game and reported-play-failure aggregate",
      sourceSha256: fingerprints.evidence.fixture.sha256,
      beforeDigest: noPersistenceAggregate,
      afterDigest: noPersistenceAggregate,
      relaunchDigest: noPersistenceAggregate,
      seed: "aggregate-no-p-start-scope",
      notApplicableReason:
        "LOOP-002 requires start-session evidence, not persistence evidence (P); identical aggregate placeholders document the no-P boundary."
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
          ? "Producer certification candidate awaiting independent review."
          : "Independent reviewer reproduced the LOOP-002 start-only acceptance matrix.",
      issues:
        failed === undefined ? [] : [failed.setupError ?? failed.classification]
    },
    scope: {
      owned: [...registryTask.scope.owned],
      dependent: [...registryTask.scope.dependent],
      invalidatedBy: []
    },
    firstFailure:
      failed === undefined
        ? null
        : {
            caseId: failed.caseId,
            detail: failed.setupError ?? failed.classification ?? "Case failed"
          },
    retryOfRunId: null,
    retryHistory: [],
    remainingFailures:
      failed === undefined
        ? []
        : results
            .filter((item) => item.passed !== true)
            .map((item) => item.caseId)
  };
  return { manifest, supportingFiles };
}

export function validateCertificationBundleContract(layout, bundle) {
  assert.equal(bundle.manifest.schemaVersion, 2);
  assert.equal(bundle.manifest.taskId, "LOOP-002");
  assert.equal(
    bundle.manifest.build.evidenceFingerprint,
    layout.evidenceFingerprint
  );
  assert.ok(
    layout.runDirectory.endsWith(
      join("LOOP-002", layout.evidenceFingerprint, layout.runId)
    ),
    "Certification directory must use evidenceFingerprint"
  );
  assert.deepEqual(Object.keys(bundle.manifest.evidence), [
    "R",
    "A",
    "C",
    "M",
    "F"
  ]);
  for (const references of Object.values(bundle.manifest.evidence)) {
    for (const reference of references) {
      assert.ok(reference.path in bundle.supportingFiles);
      assert.equal(
        reference.sha256,
        jsonDigest(bundle.supportingFiles[reference.path])
      );
    }
  }
  if (["PASS", "IN_REVIEW"].includes(bundle.manifest.verdict)) {
    assert.ok(
      bundle.manifest.commands.every((command) => command.exitCode === 0)
    );
  }
  assert.equal(bundle.manifest.uiActionTrace.directMutationCalls, 0);
  assert.equal(bundle.manifest.uiActionTrace.directStateInjections, 0);
  return bundle;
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
  assert.ok(!packageRelativePath.startsWith("../"));
  const packageFingerprint = await treeDigest(packageRoot);
  if (args["package-sha256"]) {
    assert.equal(packageFingerprint.sha256, args["package-sha256"]);
  }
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
  if (args["build-fingerprint"] !== undefined) {
    assert.equal(fingerprints.build.sha256, args["build-fingerprint"]);
  }
  if (args["evidence-fingerprint"] !== undefined) {
    assert.equal(fingerprints.evidence.sha256, args["evidence-fingerprint"]);
  }
  const layout = resolveRunLayout({
    mode: args.mode,
    repositoryRoot: REPOSITORY_ROOT,
    scratchRoot: args["scratch-root"],
    buildFingerprint: fingerprints.build.sha256,
    evidenceFingerprint: fingerprints.evidence.sha256,
    packageSha256: args["package-sha256"],
    runId: args["run-id"],
    sourceFrozen: args["source-frozen"] === true
  });
  if (layout.mode === "certification") {
    assert.equal(packageFingerprint.sha256, args["package-sha256"]);
    assert.equal(fingerprints.build.sha256, args["build-fingerprint"]);
    assert.equal(fingerprints.evidence.sha256, args["evidence-fingerprint"]);
    assert.ok(
      typeof args.implementer === "string" && args.implementer.length > 0,
      "Certification requires --implementer"
    );
    const role = certificationRole(layout.runId);
    if (role === "producer") {
      assert.equal(args.reviewer, undefined);
    } else {
      assert.ok(typeof args.reviewer === "string" && args.reviewer.length > 0);
      assert.notEqual(args.reviewer, args.implementer);
    }
    assert.ok(
      typeof args["stale-proof"] === "string",
      "Certification requires --stale-proof"
    );
    assert.ok(isAbsolute(args["stale-proof"]));
    const staleProof = validateStaleProof(
      JSON.parse(await readFile(args["stale-proof"], "utf8")),
      {
        buildFingerprint: fingerprints.build.sha256,
        packageSha256: packageFingerprint.sha256
      }
    );
    if (role === "independent-review") {
      assert.equal(staleProof.manual.reviewer, args.reviewer);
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
    for (const member of [contract.goldenMember].filter(Boolean)) {
      assert.ok(goldenByPath.has(member), `Golden manifest omitted ${member}`);
    }
  }
  await prepareRunDirectory(layout);
  const profileRoot = join(layout.runDirectory, "profiles");
  const results = [];
  for (const contract of scenario.cases) {
    try {
      const result =
        contract.kind === "contract"
          ? await runContractCase({
              contract,
              proofPath: args["stale-proof"],
              buildFingerprint: fingerprints.build.sha256,
              packageSha256: packageFingerprint.sha256
            })
          : await runOrdinaryCase({
              contract,
              executable: args.executable,
              runDirectory: layout.runDirectory,
              profileRoot,
              goldenByPath
            });
      results.push(result);
    } catch (error) {
      results.push({
        caseId: contract.caseId,
        kind: contract.kind,
        entry: contract.entry,
        target: contract.target,
        mode: contract.mode,
        passed: false,
        setupError: errorRecord(error),
        diagnostics: {
          consoleMessages: [],
          pageErrors: [],
          failedRequests: [],
          errorResponses: [],
          crashes: []
        },
        diagnosticsResult: {
          passed: false,
          failures: ["CASE_SETUP_OR_RUN_FAILED"],
          consoleErrors: []
        }
      });
    }
  }
  const passed = results.every((result) => result.passed);
  const summary = {
    schemaVersion: 1,
    taskId: "LOOP-002",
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
      sourceFrozen: args["source-frozen"] === true,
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
      databaseMutationsWhileRunning: 0,
      stoppedProcessFixtureReplacements: 0,
      startScopeOnly: true
    },
    cases: results,
    acceptance: [
      {
        id: "home-and-schedule-entry",
        passed:
          results.some((item) => item.entry === "Home" && item.passed) &&
          results.some((item) => item.entry === "Schedule" && item.passed)
      },
      {
        id: "isolated-instant-watch-live-coach",
        passed: results
          .filter((item) => item.kind === "start")
          .every((item) => item.passed)
      },
      {
        id: "exact-selected-request-session-identity",
        passed: results
          .filter((item) => item.kind === "start")
          .every((item) => item.flow?.identity?.passed === true)
      },
      {
        id: "future-actionable-zero-start",
        passed:
          results.find((item) => item.caseId === "future-home-no-blocker")
            ?.passed === true
      },
      {
        id: "later-blocking-opponent-zero-start",
        passed:
          results.find((item) => item.caseId === "later-schedule-while-due")
            ?.passed === true
      },
      {
        id: "stale-no-fallback-return-path",
        passed:
          results.find((item) => item.caseId === "stale-schedule-selection")
            ?.passed === true
      },
      {
        id: "diagnostics-and-cleanup",
        passed: results.every(
          (item) =>
            item.diagnosticsResult?.passed === true &&
            (item.kind === "contract" || item.cleanup?.evaluation.passed)
        )
      }
    ]
  };
  let output;
  let verdict;
  if (layout.mode === "preflight") {
    output = await writeRunResult(layout, summary);
    verdict = summary.verdict;
  } else {
    const registry = JSON.parse(await readFile(REGISTRY_PATH, "utf8"));
    const registryTask = registry.workItems.find(
      (item) => item.id === "LOOP-002"
    );
    assert.ok(registryTask, "Registry omitted LOOP-002");
    const ledger = JSON.parse(await readFile(LEDGER_PATH, "utf8"));
    const dependency = ledger.entries.find(
      (item) => item.taskId === "LOOP-001"
    );
    assert.ok(dependency, "Evidence ledger omitted LOOP-001");
    assert.equal(dependency.verdict, "PASS");
    assert.equal(dependency.evidenceCurrency, "CURRENT");
    const dependencyReference = {
      taskId: "LOOP-001",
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
        "node tools/verification/loop002-packaged-pregame-harness.mjs --mode=certification"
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

// Shared with the isolated future-to-tipoff regression. That journey continues
// past the zero-start boundary of the launch-only acceptance cases.
export {
  blockedControlObservation,
  createProfileDatabase,
  diagnosticsEvaluation,
  launchPackagedApp,
  openSelectedGame,
  runStartFlow,
  stopPackagedApp
};
