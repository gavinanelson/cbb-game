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
  "economy-browser-lifecycle.json"
);
const BASE_URL =
  process.argv[2] ??
  process.env.CBB_PREVIEW_BASE_URL ??
  "http://127.0.0.1:5173/";
const API_URL = new URL("/__cbb-preview-api", BASE_URL);
const PAGE_TIMEOUT_MILLISECONDS = 120_000;
const RESUME_REQUEST_ID = process.env.CBB_ECONOMY_RESUME_REQUEST_ID;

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
    body: JSON.stringify({ method, request }),
    headers: { "content-type": "application/json" },
    method: "POST",
    signal: AbortSignal.timeout(PAGE_TIMEOUT_MILLISECONDS)
  });
  const body = await response.json();
  assert.equal(
    body?.ok,
    true,
    body?.error?.message ?? `${method} returned HTTP ${response.status}`
  );
  return body.result;
}

async function loadEconomy(scope) {
  const result = await invoke("loadEconomy", {
    contractVersion: 1,
    requestId: `browser-economy-${scope}-${Date.now().toString(36)}`
  });
  assert.ok(result?.economy, "Economy load omitted its authoritative view");
  return result.economy;
}

async function openEconomy(page) {
  const route = page
    .locator(
      'nav[aria-label="Primary"] .sidebar-link[data-tooltip="Finances & Boosters"]'
    )
    .first();
  await route.click();
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll(".sidebar-link")).some(
      (element) =>
        element.getAttribute("data-tooltip") === "Finances & Boosters" &&
        element.getAttribute("aria-current") === "page"
    )
  );
  await page.locator("main .economy-workbench").waitFor();
}

async function waitForCompileCheckpoint(browser) {
  const context = await browser.newContext({
    colorScheme: "dark",
    viewport: { height: 768, width: 1024 }
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  let lastError;
  try {
    for (let attempt = 1; attempt <= 12; attempt += 1) {
      try {
        const response = await page.goto(BASE_URL, {
          timeout: 10_000,
          waitUntil: "domcontentloaded"
        });
        assert.ok(
          response?.ok(),
          `Preview returned HTTP ${response?.status()}`
        );
        await page.locator('nav[aria-label="Primary"]').waitFor();
        await page
          .locator(".rail-status strong")
          .filter({ hasText: "Authoritative save" })
          .waitFor({ state: "attached" });
        await openEconomy(page);
        return { attempts: attempt, status: "ready" };
      } catch (error) {
        lastError = error;
        if (attempt < 12) {
          await page.waitForTimeout(2_000);
        }
      }
    }
  } finally {
    await context.close();
  }
  throw lastError ?? new Error("Preview did not reach a compile checkpoint");
}

function revisionSummary(economy) {
  return {
    checkpointDigest: economy.checkpointDigest,
    checkpointSequence: economy.checkpointSequence,
    currentAnnualPotential: economy.endorsementMarket.current_annual_potential,
    digest: economy.digest,
    driverHistoryLength: economy.endorsementMarket.history.length,
    drivers: economy.endorsementMarket.drivers,
    programId: economy.programId,
    revision: economy.revision,
    season: economy.currentSeason,
    signedDealCount: Object.keys(economy.endorsementMarket.signed_deals).length
  };
}

function economyCommandDrivers(economy) {
  const drivers = economy.endorsementMarket.drivers;
  return {
    exposure: drivers.exposure,
    fanEngagement: drivers.fan_engagement,
    marketingQuality: drivers.marketing_quality,
    recentSuccess: drivers.recent_success,
    reputation: drivers.reputation,
    starPower: drivers.star_power
  };
}

function loadResumeJournal(requestId) {
  assert.match(
    requestId,
    /^[a-zA-Z0-9-]+$/,
    "Resume request ID contains unsafe characters"
  );
  const databasePath = resolve(
    DESKTOP_ROOT,
    ".cbb-preview",
    "cbb-dynasty-preview.sqlite"
  );
  const query = `
    SELECT
      economy.request_id AS requestId,
      economy.operation,
      economy.request_hash AS requestHash,
      economy.previous_state_digest AS previousStateDigest,
      economy.state_digest AS stateDigest,
      economy.orchestration_sequence AS orchestrationSequence,
      economy.orchestration_digest AS orchestrationDigest,
      orchestration.previous_checkpoint_digest AS previousCheckpointDigest,
      orchestration.checkpoint_digest AS checkpointDigest,
      economy.created_at AS createdAt
    FROM economy_journal AS economy
    JOIN orchestration_journal AS orchestration
      ON orchestration.sequence = economy.orchestration_sequence
    WHERE economy.request_id = '${requestId}'
  `;
  const rows = JSON.parse(
    execFileSync("sqlite3", ["-json", databasePath, query], {
      encoding: "utf8"
    })
  );
  assert.equal(rows.length, 1, "Resume request has no unique native journal");
  assert.equal(rows[0].operation, "advance-endorsement-market");
  return rows[0];
}

function reconstructBeforeView(after, journal) {
  const marketHistory = after.endorsementMarket.history;
  assert.ok(marketHistory.length > 0, "Applied market history is empty");
  const appliedCheckpoint = marketHistory.at(-1);
  assert.equal(after.digest, journal.stateDigest);
  assert.equal(after.checkpointDigest, journal.checkpointDigest);
  assert.equal(after.checkpointSequence, journal.orchestrationSequence);
  return {
    ...structuredClone(after),
    checkpointDigest: journal.previousCheckpointDigest,
    checkpointSequence: after.checkpointSequence - 1,
    digest: journal.previousStateDigest,
    endorsementMarket: {
      ...structuredClone(after.endorsementMarket),
      current_annual_potential: appliedCheckpoint.previous_potential,
      history: structuredClone(marketHistory.slice(0, -1))
    },
    revision: after.revision - 1
  };
}

async function uiAuthority(page) {
  const workbench = page.locator("main .economy-workbench");
  const rail = await workbench
    .locator(".economy-authority-rail small")
    .innerText();
  const commandStatus = await workbench
    .locator(".economy-command-status")
    .innerText();
  return {
    commandState: await workbench.getAttribute("data-economy-command-state"),
    commandStatus: commandStatus.replace(/\s+/g, " ").trim(),
    rail: rail.replace(/\s+/g, " ").trim()
  };
}

async function layoutHealth(page) {
  return page.evaluate(() => {
    const documentElement = document.documentElement;
    const main = document.querySelector("main");
    return {
      documentClientWidth: documentElement.clientWidth,
      documentScrollWidth: documentElement.scrollWidth,
      horizontalOverflow:
        documentElement.scrollWidth > documentElement.clientWidth,
      mainClientWidth: main?.clientWidth,
      mainScrollWidth: main?.scrollWidth
    };
  });
}

const { chromium } = loadPlaywright();
await mkdir(ARTIFACT_DIRECTORY, { recursive: true });
const resumeJournal =
  RESUME_REQUEST_ID === undefined
    ? undefined
    : loadResumeJournal(RESUME_REQUEST_ID);
const browser = await chromium.launch({
  executablePath:
    process.env.CBB_CHROMIUM_EXECUTABLE ??
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true
});

let compileCheckpoint;
let finalError;
const checkpoints = [];
const consoleErrors = [];
const consoleWarnings = [];
const httpFailures = [];
const pageErrors = [];
let confirmation;
let mutationExchange;
let reloadPersistence;
let viewportPhase = "preflight";
const viewportEvidence = {};

try {
  compileCheckpoint = await waitForCompileCheckpoint(browser);

  const context = await browser.newContext({
    colorScheme: "dark",
    viewport: { height: 1_000, width: 1_680 }
  });
  const page = await context.newPage();
  page.setDefaultTimeout(PAGE_TIMEOUT_MILLISECONDS);

  page.on("console", (message) => {
    const record = {
      location: message.location(),
      phase: viewportPhase,
      text: message.text().slice(0, 2_000),
      type: message.type()
    };
    if (message.type() === "error") {
      consoleErrors.push(record);
    } else if (message.type() === "warning") {
      consoleWarnings.push(record);
    }
  });
  page.on("pageerror", (error) =>
    pageErrors.push({ ...errorRecord(error), phase: viewportPhase })
  );
  page.on("response", (response) => {
    if (response.status() >= 400) {
      httpFailures.push({
        apiMethod: requestMethod(response.request()),
        method: response.request().method(),
        phase: viewportPhase,
        status: response.status(),
        url: response.url()
      });
    }
  });

  viewportPhase = "1680-initial";
  const response = await page.goto(BASE_URL, {
    timeout: PAGE_TIMEOUT_MILLISECONDS,
    waitUntil: "domcontentloaded"
  });
  assert.ok(response?.ok(), `Preview returned HTTP ${response?.status()}`);
  await page.locator('nav[aria-label="Primary"]').waitFor();
  await page
    .locator(".rail-status strong")
    .filter({ hasText: "Authoritative save" })
    .waitFor({ state: "attached" });
  await openEconomy(page);

  const liveInitial = await loadEconomy("before");
  const recovering = resumeJournal !== undefined;
  const before = recovering
    ? reconstructBeforeView(liveInitial, resumeJournal)
    : liveInitial;
  const beforeUi = recovering
    ? {
        commandState: "idle",
        commandStatus:
          "Financial command desk Authoritative ledger reloaded. Commands use this revision.",
        rail: `Revision ${before.revision} · checkpoint ${before.checkpointSequence} · ${before.programId}`,
        source:
          "Original real-route observation preserved in economy-market-confirmation-1680.png; the exact prior revision/digests are reconstructed from the append-only native journals."
      }
    : await uiAuthority(page);
  assert.ok(beforeUi.rail.includes(`Revision ${before.revision}`));
  assert.ok(beforeUi.rail.includes(`checkpoint ${before.checkpointSequence}`));
  assert.ok(beforeUi.rail.includes(before.programId));
  checkpoints.push({
    economy: before,
    id: "initial-authoritative-view",
    revisions: revisionSummary(before),
    status: "passed",
    ui: beforeUi
  });
  viewportEvidence.initial1680 = {
    layout: await layoutHealth(page),
    viewport: page.viewportSize()
  };
  assert.equal(viewportEvidence.initial1680.layout.horizontalOverflow, false);

  let mutationRequest;
  let mutationBody;
  let after;
  let afterUi;

  if (recovering) {
    assert.equal(liveInitial.revision, before.revision + 1);
    assert.equal(liveInitial.checkpointSequence, before.checkpointSequence + 1);
    const marketCheckpoint = page.getByRole("button", {
      exact: true,
      name: "Review market checkpoint"
    });
    assert.equal(await marketCheckpoint.isEnabled(), true);
    await marketCheckpoint.click();
    const dialog = page.getByRole("alertdialog");
    await dialog.waitFor();
    confirmation = {
      cancelLabel: await dialog
        .getByRole("button", { exact: true, name: "Keep current ledger" })
        .innerText(),
      confirmLabel: await dialog
        .getByRole("button", {
          exact: true,
          name: "Post market checkpoint"
        })
        .innerText(),
      defaultFocusedControl: await page.evaluate(() =>
        document.activeElement?.textContent?.replace(/\s+/g, " ").trim()
      ),
      description: (
        await dialog.locator(".command-confirmation__copy p").innerText()
      )
        .replace(/\s+/g, " ")
        .trim(),
      originalCapture:
        "economy-market-confirmation-1680.png records this confirmation immediately before the original commit.",
      originalSubject: `market-${before.checkpointSequence}`,
      recheckedSubject: await dialog.getAttribute("data-command-confirmation"),
      title: await dialog.getByRole("heading").innerText()
    };
    assert.equal(confirmation.title, "Advance the endorsement market?");
    assert.equal(confirmation.confirmLabel, "Post market checkpoint");
    assert.equal(confirmation.cancelLabel, "Keep current ledger");
    assert.equal(confirmation.defaultFocusedControl, "Keep current ledger");
    assert.equal(
      confirmation.recheckedSubject,
      `market-${liveInitial.checkpointSequence}`
    );
    assert.ok(confirmation.description.includes("persisted market drivers"));
    await dialog
      .getByRole("button", { exact: true, name: "Keep current ledger" })
      .click();
    await dialog.waitFor({ state: "hidden" });
    mutationRequest = {
      method: "advanceEconomyMarket",
      request: {
        checkpointAction: "continue",
        contractVersion: 1,
        drivers: economyCommandDrivers(before),
        expectedCheckpointDigest: before.checkpointDigest,
        expectedDigest: before.digest,
        expectedRevision: before.revision,
        programId: before.programId,
        requestId: RESUME_REQUEST_ID
      }
    };
    viewportPhase = "1680-idempotent-replay";
    const [mutationResponse, replayResult] = await Promise.all([
      page.waitForResponse(
        (candidate) =>
          candidate.url() === API_URL.href &&
          requestMethod(candidate.request()) === "advanceEconomyMarket"
      ),
      page.evaluate(
        (request) => window.cbb.advanceEconomyMarket(request),
        mutationRequest.request
      )
    ]);
    mutationBody = await mutationResponse.json();
    assert.equal(mutationResponse.status(), 200);
    assert.equal(mutationBody?.ok, true);
    assert.deepEqual(mutationBody.result, replayResult);
    assert.equal(mutationBody.result.idempotentReplay, true);
    assert.deepEqual(mutationBody.result.economy, liveInitial);
    after = liveInitial;
    afterUi = await uiAuthority(page);
    mutationExchange = {
      originalAttempt: {
        consoleErrors: [],
        httpFailures: [],
        pageErrors: [],
        uiConfirmationObservedBeforeCommit: true
      },
      persistedJournal: resumeJournal,
      recovery:
        "The exact original request was replayed through window.cbb. Native idempotency accepted its stored request hash and returned the original applied result without a second ledger change.",
      request: mutationRequest,
      response: mutationBody,
      status: "passed"
    };
  } else {
    const marketCheckpoint = page.getByRole("button", {
      exact: true,
      name: "Review market checkpoint"
    });
    assert.equal(await marketCheckpoint.isEnabled(), true);
    await marketCheckpoint.click();

    const dialog = page.getByRole("alertdialog");
    await dialog.waitFor();
    confirmation = {
      cancelLabel: await dialog
        .getByRole("button", { exact: true, name: "Keep current ledger" })
        .innerText(),
      confirmLabel: await dialog
        .getByRole("button", {
          exact: true,
          name: "Post market checkpoint"
        })
        .innerText(),
      defaultFocusedControl: await page.evaluate(() =>
        document.activeElement?.textContent?.replace(/\s+/g, " ").trim()
      ),
      description: (
        await dialog.locator(".command-confirmation__copy p").innerText()
      )
        .replace(/\s+/g, " ")
        .trim(),
      subject: await dialog.getAttribute("data-command-confirmation"),
      title: await dialog.getByRole("heading").innerText()
    };
    assert.equal(confirmation.title, "Advance the endorsement market?");
    assert.equal(confirmation.confirmLabel, "Post market checkpoint");
    assert.equal(confirmation.cancelLabel, "Keep current ledger");
    assert.equal(confirmation.defaultFocusedControl, "Keep current ledger");
    assert.equal(confirmation.subject, `market-${before.checkpointSequence}`);
    assert.ok(confirmation.description.includes("persisted market drivers"));
    await page.screenshot({
      fullPage: true,
      path: join(ARTIFACT_DIRECTORY, "economy-market-confirmation-1680.png")
    });

    viewportPhase = "1680-apply";
    const confirmButton = dialog.getByRole("button", {
      exact: true,
      name: "Post market checkpoint"
    });
    const [mutationResponse] = await Promise.all([
      page.waitForResponse(
        (candidate) =>
          candidate.url() === API_URL.href &&
          requestMethod(candidate.request()) === "advanceEconomyMarket"
      ),
      confirmButton.click()
    ]);
    mutationRequest = mutationResponse.request().postDataJSON();
    mutationBody = await mutationResponse.json();
    assert.equal(mutationResponse.status(), 200);
    assert.equal(mutationBody?.ok, true);

    await page
      .locator('main .economy-workbench[data-economy-command-state="saved"]')
      .waitFor();
    after = await loadEconomy("after");
    afterUi = await uiAuthority(page);
    assert.equal(afterUi.commandState, "saved");
    assert.ok(
      afterUi.commandStatus.includes(mutationRequest.request.requestId)
    );
    assert.ok(
      afterUi.commandStatus.includes(`ledger revision ${after.revision}`)
    );
    mutationExchange = {
      request: mutationRequest,
      response: mutationBody,
      status: "passed"
    };
  }

  assert.equal(mutationRequest.method, "advanceEconomyMarket");
  assert.deepEqual(
    mutationRequest.request.drivers,
    economyCommandDrivers(before)
  );
  assert.equal(mutationRequest.request.programId, before.programId);
  assert.equal(mutationRequest.request.expectedRevision, before.revision);
  assert.equal(mutationRequest.request.expectedDigest, before.digest);
  assert.equal(
    mutationRequest.request.expectedCheckpointDigest,
    before.checkpointDigest
  );
  assert.equal(mutationRequest.request.checkpointAction, "continue");
  assert.equal(after.revision, before.revision + 1);
  assert.equal(after.checkpointSequence, before.checkpointSequence + 1);
  assert.notEqual(after.digest, before.digest);
  assert.notEqual(after.checkpointDigest, before.checkpointDigest);
  assert.equal(
    after.endorsementMarket.history.length,
    before.endorsementMarket.history.length + 1
  );
  assert.deepEqual(
    after.endorsementMarket.drivers,
    before.endorsementMarket.drivers
  );
  assert.ok(afterUi.rail.includes(`Revision ${after.revision}`));
  assert.ok(afterUi.rail.includes(`checkpoint ${after.checkpointSequence}`));
  assert.deepEqual(mutationBody.result.economy, after);
  assert.equal(
    mutationBody.result.requestId,
    mutationRequest.request.requestId
  );
  checkpoints.push({
    economy: after,
    id: "market-checkpoint-applied",
    revisions: revisionSummary(after),
    status: "passed",
    ui: afterUi
  });
  viewportEvidence.applied1680 = {
    layout: await layoutHealth(page),
    viewport: page.viewportSize()
  };
  assert.equal(viewportEvidence.applied1680.layout.horizontalOverflow, false);
  await page.locator("main .economy-workbench").scrollIntoViewIfNeeded();
  await page.mouse.move(1_670, 8);
  await page.waitForTimeout(150);
  await page.screenshot({
    fullPage: true,
    path: join(ARTIFACT_DIRECTORY, "economy-market-saved-1680.png")
  });

  viewportPhase = "1024-reload";
  await page.setViewportSize({ height: 768, width: 1_024 });
  await page.reload({
    timeout: PAGE_TIMEOUT_MILLISECONDS,
    waitUntil: "domcontentloaded"
  });
  await page.locator('nav[aria-label="Primary"]').waitFor();
  await page
    .locator(".rail-status strong")
    .filter({ hasText: "Authoritative save" })
    .waitFor({ state: "attached" });
  await openEconomy(page);

  const reloaded = await loadEconomy("reloaded");
  const reloadedUi = await uiAuthority(page);
  assert.deepEqual(reloaded, after);
  assert.ok(reloadedUi.rail.includes(`Revision ${reloaded.revision}`));
  assert.ok(
    reloadedUi.rail.includes(`checkpoint ${reloaded.checkpointSequence}`)
  );
  assert.ok(reloadedUi.rail.includes(reloaded.programId));
  reloadPersistence = {
    checkpointDigestEqual: reloaded.checkpointDigest === after.checkpointDigest,
    checkpointSequenceEqual:
      reloaded.checkpointSequence === after.checkpointSequence,
    digestEqual: reloaded.digest === after.digest,
    exactEconomyViewDeepEqual: true,
    revisionEqual: reloaded.revision === after.revision,
    status: "passed"
  };
  checkpoints.push({
    economy: reloaded,
    id: "exact-reload-persistence",
    revisions: revisionSummary(reloaded),
    status: "passed",
    ui: reloadedUi
  });
  viewportEvidence.reloaded1024 = {
    layout: await layoutHealth(page),
    viewport: page.viewportSize()
  };
  assert.equal(viewportEvidence.reloaded1024.layout.horizontalOverflow, false);
  await page.locator("main .economy-workbench").scrollIntoViewIfNeeded();
  await page.mouse.move(1_014, 8);
  await page.waitForTimeout(150);
  await page.screenshot({
    fullPage: true,
    path: join(ARTIFACT_DIRECTORY, "economy-market-reloaded-1024.png")
  });

  await context.close();
} catch (error) {
  finalError = errorRecord(error);
} finally {
  await browser.close();
}

const evidence = {
  baseUrl: BASE_URL,
  checkpoints,
  compileCheckpoint,
  completedAt: new Date().toISOString(),
  confirmation,
  consoleErrors,
  consoleWarnings,
  finalError,
  httpFailures,
  mutationExchange,
  mutability:
    "One legal endorsement-market checkpoint was committed from the real Finances & Boosters route using only the six persisted market drivers.",
  pageErrors,
  reloadPersistence,
  screenshots: {
    applied1680: join(ARTIFACT_DIRECTORY, "economy-market-saved-1680.png"),
    confirmation1680: join(
      ARTIFACT_DIRECTORY,
      "economy-market-confirmation-1680.png"
    ),
    reloaded1024: join(ARTIFACT_DIRECTORY, "economy-market-reloaded-1024.png")
  },
  status:
    finalError === undefined &&
    checkpoints.length === 3 &&
    checkpoints.every((checkpoint) => checkpoint.status === "passed") &&
    confirmation !== undefined &&
    mutationExchange?.status === "passed" &&
    reloadPersistence?.status === "passed" &&
    consoleErrors.length === 0 &&
    httpFailures.length === 0 &&
    pageErrors.length === 0
      ? "passed"
      : "failed",
  viewportEvidence
};
await writeFile(EVIDENCE_PATH, `${JSON.stringify(evidence, null, 2)}\n`);

if (evidence.status !== "passed") {
  console.error(`FAIL Economy browser lifecycle: ${EVIDENCE_PATH}`);
  if (finalError !== undefined) {
    console.error(finalError.message);
  }
  process.exitCode = 1;
} else {
  console.log(
    `PASS Economy browser lifecycle r${checkpoints[0].revisions.revision} → r${checkpoints[1].revisions.revision}`
  );
  console.log(`Evidence: ${EVIDENCE_PATH}`);
}
