import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DESKTOP_ROOT = resolve(HERE, "..");
const ARTIFACT_DIRECTORY = resolve(DESKTOP_ROOT, "artifacts", "verification");
const EVIDENCE_PATH = join(
  ARTIFACT_DIRECTORY,
  "game-plan-browser-lifecycle.json"
);
const BASE_URL =
  process.argv[2] ??
  process.env.CBB_PREVIEW_BASE_URL ??
  "http://127.0.0.1:5173/";
const API_URL = new URL("/__cbb-preview-api", BASE_URL);
const PAGE_TIMEOUT_MILLISECONDS = 120_000;
const CLEANUP_MAX_ATTEMPTS = 2;

function loadPlaywright() {
  const localRequire = createRequire(import.meta.url);
  try {
    return localRequire("playwright");
  } catch {
    const globalRoot = execFileSync("npm", ["root", "-g"], {
      encoding: "utf8"
    }).trim();
    return createRequire(join(globalRoot, "package.json"))("playwright");
  }
}

function errorRecord(error) {
  return error instanceof Error
    ? { message: error.message, name: error.name, stack: error.stack }
    : { message: String(error) };
}

function requestMethod(request) {
  try {
    return request.postDataJSON()?.method;
  } catch {
    return undefined;
  }
}

async function invoke(method, request) {
  const response = await fetch(API_URL, {
    body: JSON.stringify({
      method,
      request
    }),
    headers: { "content-type": "application/json" },
    method: "POST",
    signal: AbortSignal.timeout(PAGE_TIMEOUT_MILLISECONDS)
  });
  const body = await response.json();
  assert.equal(body?.ok, true, body?.error?.message ?? `${method} failed`);
  return body.result;
}

async function loadDynastySummary(scope) {
  return invoke("loadDynastySummary", {
    contractVersion: 1,
    requestId: `browser-summary-${scope}-${Date.now().toString(36)}`
  });
}

async function loadAuthoritativeStrategy(programId, gameId, scope) {
  const body = await invoke("loadGamePlan", {
    contractVersion: 1,
    gameId,
    programId,
    requestId: `browser-plan-${scope}-${Date.now().toString(36)}`
  });
  return body.gamePlan;
}

async function loadSeasonDefault(programId, scope) {
  const body = await invoke("loadGamePlan", {
    contractVersion: 1,
    programId,
    requestId: `browser-season-plan-${scope}-${Date.now().toString(36)}`
  });
  return body.gamePlan;
}

async function clearExistingOverride(programId, gamePlan, scope) {
  if (gamePlan.strategySource !== "game-override") return gamePlan;
  const body = await invoke("saveGamePlan", {
    contractVersion: 1,
    disposition: "apply",
    expectedRevision: gamePlan.revision,
    gameId: gamePlan.gameId,
    operation: "clear",
    programId,
    requestId: `browser-clear-existing-${scope}-${Date.now().toString(36)}`,
    seasonId: gamePlan.seasonId
  });
  return body.gamePlan;
}

function cleanupStrategyEvidence(gamePlan) {
  return {
    gameId: gamePlan.gameId,
    revision: gamePlan.revision,
    seasonId: gamePlan.seasonId,
    strategySource: gamePlan.strategySource
  };
}

export async function cleanupHarnessCreatedOverride({
  clearOverride = clearExistingOverride,
  gameId,
  loadStrategy = loadAuthoritativeStrategy,
  maximumAttempts = CLEANUP_MAX_ATTEMPTS,
  programId
}) {
  assert.ok(Number.isInteger(maximumAttempts) && maximumAttempts > 0);
  const attempts = [];
  let lastError;

  for (let attempt = 1; attempt <= maximumAttempts; attempt += 1) {
    const record = { attempt };
    try {
      const before = await loadStrategy(
        programId,
        gameId,
        `cleanup-${attempt}-before`
      );
      record.before = cleanupStrategyEvidence(before);
      if (before.strategySource !== "game-override") {
        attempts.push(record);
        return {
          action: attempt === 1 ? "already-inherited" : "cleared",
          after: cleanupStrategyEvidence(before),
          attempts,
          status: "passed"
        };
      }

      record.expectedRevision = before.revision;
      await clearOverride(programId, before, `cleanup-${attempt}`);
      const after = await loadStrategy(
        programId,
        gameId,
        `cleanup-${attempt}-verify`
      );
      record.after = cleanupStrategyEvidence(after);
      attempts.push(record);
      if (after.strategySource !== "game-override") {
        return {
          action: "cleared",
          after: cleanupStrategyEvidence(after),
          attempts,
          status: "passed"
        };
      }
      lastError = new Error(
        "Authoritative game plan remained overridden after cleanup"
      );
    } catch (error) {
      lastError = error;
      record.error = errorRecord(error);
      attempts.push(record);
    }
  }

  return {
    action: "clear-failed",
    attempts,
    error: errorRecord(
      lastError ?? new Error("Authoritative game-plan cleanup failed")
    ),
    status: "failed"
  };
}

export function preserveLifecycleFailure(originalFailure, cleanup) {
  if (originalFailure !== undefined || cleanup.status !== "failed") {
    return originalFailure;
  }
  return {
    message: `Authoritative cleanup failed: ${cleanup.error.message}`,
    name: "HarnessCleanupError",
    stack: cleanup.error.stack
  };
}

export async function openSidebarRoute(page, label) {
  const route = page
    .locator(`nav[aria-label="Primary"] .sidebar-link[data-tooltip="${label}"]`)
    .first();
  await route.click();
  await page.waitForFunction(
    (expected) =>
      Array.from(document.querySelectorAll(".sidebar-link")).some(
        (element) =>
          element.getAttribute("data-tooltip") === expected &&
          element.getAttribute("aria-current") === "page"
      ),
    label
  );
  if (label === "Game Plan") {
    const workspace = page.locator(
      'main [aria-label="Game plan and schemes workspace"]'
    );
    await page
      .getByRole("heading", { exact: true, level: 1, name: "Game Plan" })
      .waitFor();
    await workspace
      .getByRole("button", { exact: true, name: "Save game plan" })
      .waitFor();
  }
}

async function strategySnapshot(page) {
  const workspace = page.locator(
    'main [aria-label="Game plan and schemes workspace"]'
  );
  await workspace.waitFor();
  const source = await workspace
    .locator(".strategy-source-ledger dd")
    .allTextContents();
  const revision = source.find((value) => /^r\d+$/.test(value.trim()));
  const checkedPaceLocator = workspace.locator(
    '.strategy-pace input[type="radio"]:checked'
  );
  const checkedPace =
    (await checkedPaceLocator.count()) === 0
      ? undefined
      : await checkedPaceLocator.inputValue();
  return {
    checkedPace,
    mainText: (await workspace.innerText()).replace(/\s+/g, " ").trim(),
    revision,
    source
  };
}

async function main() {
  const { chromium } = loadPlaywright();
  await mkdir(ARTIFACT_DIRECTORY, { recursive: true });
  const browser = await chromium.launch({
    executablePath:
      process.env.CBB_CHROMIUM_EXECUTABLE ??
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true
  });
  const context = await browser.newContext({
    colorScheme: "dark",
    viewport: { height: 900, width: 1440 }
  });
  const page = await context.newPage();
  page.setDefaultTimeout(PAGE_TIMEOUT_MILLISECONDS);

  const consoleMessages = [];
  const httpFailures = [];
  const pageErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") {
      consoleMessages.push({
        location: message.location(),
        text: message.text().slice(0, 2_000),
        type: message.type()
      });
    }
  });
  page.on("pageerror", (error) => pageErrors.push(errorRecord(error)));
  page.on("response", (response) => {
    if (response.status() >= 400) {
      httpFailures.push({
        apiMethod: requestMethod(response.request()),
        method: response.request().method(),
        status: response.status(),
        url: response.url()
      });
    }
  });

  const checkpoints = [];
  let finalError;
  let cleanupTarget;
  let cleanup = {
    action: "not-armed",
    attempts: [],
    status: "skipped"
  };
  try {
    const response = await page.goto(BASE_URL, {
      waitUntil: "domcontentloaded",
      timeout: PAGE_TIMEOUT_MILLISECONDS
    });
    assert.ok(response?.ok(), `Preview returned HTTP ${response?.status()}`);
    console.log(`Loaded ${page.url()} (${response.status()})`);
    await page.locator('nav[aria-label="Primary"]').waitFor();
    await page
      .locator(".rail-status strong")
      .filter({ hasText: "Authoritative save" })
      .waitFor();
    console.log("Authoritative browser profile ready");

    await openSidebarRoute(page, "Game Plan");
    console.log("Game Plan route active");
    let before = await strategySnapshot(page);
    assert.ok(
      before.checkedPace !== undefined,
      "Loaded plan has no tempo choice"
    );
    const summary = await loadDynastySummary("before");
    const programId = summary.summary.control.programId;
    assert.ok(
      programId !== undefined,
      "Dynasty summary omitted its program ID"
    );
    const gameId = before.source.find((value) => /^gam_/.test(value.trim()));
    assert.ok(
      gameId !== undefined,
      "Game plan source omitted its matchup game ID"
    );
    let authoritativeBefore = await loadAuthoritativeStrategy(
      programId,
      gameId,
      "before"
    );
    if (authoritativeBefore.strategySource === "game-override") {
      authoritativeBefore = await clearExistingOverride(
        programId,
        authoritativeBefore,
        "before"
      );
      await page.reload({ waitUntil: "domcontentloaded" });
      await page
        .locator(".rail-status strong")
        .filter({ hasText: "Authoritative save" })
        .waitFor();
      await openSidebarRoute(page, "Game Plan");
      before = await strategySnapshot(page);
    }
    const seasonDefaultBefore = await loadSeasonDefault(programId, "before");
    assert.notEqual(authoritativeBefore.strategySource, "game-override");
    assert.deepEqual(
      authoritativeBefore.strategy,
      seasonDefaultBefore.strategy
    );
    assert.equal(authoritativeBefore.strategy.pace, before.checkedPace);
    cleanupTarget = { gameId, programId };
    console.log(`Strategy loaded (${before.revision ?? "no revision"})`);
    checkpoints.push({
      authoritativeStrategy: authoritativeBefore.strategy,
      id: "loaded",
      snapshot: before,
      status: "passed"
    });

    const paceChoices = page.locator('main .strategy-pace input[type="radio"]');
    assert.ok((await paceChoices.count()) >= 2, "Tempo choices are missing");
    let alternateValue;
    for (let index = 0; index < (await paceChoices.count()); index += 1) {
      const candidate = paceChoices.nth(index);
      if (
        (await candidate.inputValue()) !== before.checkedPace &&
        alternateValue === undefined
      ) {
        alternateValue = await candidate.inputValue();
      }
    }
    assert.ok(alternateValue !== undefined, "No alternate tempo choice exists");
    await page
      .locator(
        `main .strategy-pace label:has(input[value="${alternateValue}"])`
      )
      .click();
    console.log(
      `Tempo changed from ${before.checkedPace} to ${alternateValue}`
    );
    assert.equal(
      await page
        .locator('main .strategy-pace input[type="radio"]:checked')
        .inputValue(),
      alternateValue,
      "Tempo change did not reach the strategy draft"
    );
    const save = page
      .locator("main")
      .getByRole("button", { exact: true, name: "Save game plan" });
    const saveEnabled = await save.isEnabled();
    console.log(`Save control ready: ${saveEnabled}`);
    assert.equal(saveEnabled, true, "Dirty strategy cannot be saved");
    await save.click({ force: true, timeout: 15_000 });
    console.log("Save control invoked");
    await page.waitForTimeout(1_000);
    console.log(
      `Save deck: ${(await page.locator("main .strategy-command-deck").innerText()).replace(/\s+/g, " ")}`
    );
    if (httpFailures.length > 0) {
      console.log(`HTTP failures: ${JSON.stringify(httpFailures)}`);
    }
    await page
      .locator("main")
      .getByText(
        /Opponent override revision \d+ saved and ready for this live game\./
      )
      .waitFor();
    console.log("Strategy save acknowledged");
    const saved = await strategySnapshot(page);
    const authoritativeSaved = await loadAuthoritativeStrategy(
      programId,
      gameId,
      "saved"
    );
    assert.notEqual(saved.revision, before.revision);
    assert.ok(saved.mainText.includes("Opponent override"));
    assert.equal(authoritativeSaved.strategySource, "game-override");
    assert.notDeepEqual(
      authoritativeSaved.strategy,
      authoritativeBefore.strategy,
      "The saved strategy did not change"
    );
    assert.equal(authoritativeSaved.strategy.pace, alternateValue);
    assert.deepEqual(
      (await loadSeasonDefault(programId, "after-matchup-save")).strategy,
      seasonDefaultBefore.strategy,
      "Saving the matchup override changed the independent season default"
    );
    checkpoints.push({
      authoritativeStrategy: authoritativeSaved.strategy,
      id: "saved",
      snapshot: saved,
      status: "passed"
    });
    await page.screenshot({
      fullPage: true,
      path: join(ARTIFACT_DIRECTORY, "game-plan-browser-saved.png")
    });

    await page.reload({ waitUntil: "domcontentloaded" });
    console.log("Browser reloaded");
    await page
      .locator(".rail-status strong")
      .filter({ hasText: "Authoritative save" })
      .waitFor();
    await openSidebarRoute(page, "Game Plan");
    const reloaded = await strategySnapshot(page);
    const authoritativeReloaded = await loadAuthoritativeStrategy(
      programId,
      gameId,
      "reloaded"
    );
    console.log(`Strategy reopened (${reloaded.revision ?? "no revision"})`);
    assert.equal(reloaded.revision, saved.revision);
    assert.equal(reloaded.checkedPace, alternateValue);
    assert.ok(reloaded.mainText.includes("Opponent override"));
    assert.deepEqual(
      authoritativeReloaded.strategy,
      authoritativeSaved.strategy
    );
    checkpoints.push({
      authoritativeStrategy: authoritativeReloaded.strategy,
      id: "reloaded",
      snapshot: reloaded,
      status: "passed"
    });

    await openSidebarRoute(page, "Schemes");
    const schemes = await strategySnapshot(page);
    console.log("Schemes route shares the persisted strategy");
    assert.equal(schemes.revision, saved.revision);
    assert.match(schemes.mainText, /Installed system/);
    assert.match(schemes.mainText, /Offensive library/);
    assert.match(schemes.mainText, /Defensive library/);
    checkpoints.push({
      authoritativeStrategy: authoritativeReloaded.strategy,
      id: "schemes",
      snapshot: schemes,
      status: "passed"
    });
    await page.screenshot({
      fullPage: true,
      path: join(ARTIFACT_DIRECTORY, "schemes-browser-reloaded.png")
    });

    await openSidebarRoute(page, "Game Plan");
    const clear = page
      .locator("main")
      .getByRole("button", { exact: true, name: "Use season default" });
    assert.equal(await clear.isEnabled(), true);
    await clear.click();
    await page
      .locator("main")
      .getByRole("button", { exact: true, name: "Keep override" })
      .waitFor();
    await page
      .locator("main")
      .getByRole("button", { exact: true, name: "Confirm clear" })
      .click();
    await page
      .locator("main")
      .getByText(/Matchup override cleared at scope revision \d+/)
      .waitFor();
    const cleared = await strategySnapshot(page);
    const authoritativeCleared = await loadAuthoritativeStrategy(
      programId,
      gameId,
      "cleared"
    );
    assert.deepEqual(
      authoritativeCleared.strategy,
      seasonDefaultBefore.strategy
    );
    assert.notEqual(authoritativeCleared.strategySource, "game-override");
    assert.equal(cleared.checkedPace, before.checkedPace);
    checkpoints.push({
      authoritativeStrategy: authoritativeCleared.strategy,
      id: "cleared",
      snapshot: cleared,
      status: "passed"
    });
  } catch (error) {
    finalError = errorRecord(error);
  } finally {
    if (cleanupTarget !== undefined) {
      cleanup = await cleanupHarnessCreatedOverride(cleanupTarget);
      finalError = preserveLifecycleFailure(finalError, cleanup);
    }
    await browser.close();
  }

  const evidence = {
    baseUrl: BASE_URL,
    checkpoints,
    cleanup,
    completedAt: new Date().toISOString(),
    consoleMessages,
    finalError,
    httpFailures,
    mutability:
      "The harness starts from an inherited season plan, saves a matchup-only override, proves the season default is unchanged, reloads exact equality, then clears the override through the inline confirmation. A bounded authoritative finally-path reloads the matchup and CAS-clears any harness-created override.",
    pageErrors,
    status:
      finalError === undefined &&
      cleanup.status === "passed" &&
      checkpoints.length === 5 &&
      checkpoints.every((checkpoint) => checkpoint.status === "passed") &&
      httpFailures.length === 0 &&
      pageErrors.length === 0
        ? "passed"
        : "failed"
  };
  await writeFile(EVIDENCE_PATH, `${JSON.stringify(evidence, null, 2)}\n`);

  if (evidence.status !== "passed") {
    console.error(`FAIL game-plan browser lifecycle: ${EVIDENCE_PATH}`);
    if (finalError !== undefined) {
      console.error(finalError.message);
    }
    process.exitCode = 1;
  } else {
    console.log("PASS game-plan matchup save/reload/clear + schemes");
    console.log(`Evidence: ${EVIDENCE_PATH}`);
  }
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  await main();
}
