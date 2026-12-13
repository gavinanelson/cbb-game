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
  "careers-browser-lifecycle.json"
);
const BASE_URL =
  process.argv[2] ??
  process.env.CBB_PREVIEW_BASE_URL ??
  "http://127.0.0.1:5173/";
const API_URL = new URL("/__cbb-preview-api", BASE_URL);
const PAGE_TIMEOUT_MILLISECONDS = 120_000;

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

async function loadCareer(playerId, scope) {
  const result = await invoke("loadCareers", {
    contractVersion: 1,
    playerId,
    requestId: `browser-careers-${scope}-${Date.now().toString(36)}`
  });
  assert.ok(result?.careers?.index, "Careers load omitted the index");
  assert.ok(
    result?.careers?.player,
    "Careers load omitted the selected player"
  );
  return result.careers;
}

async function openCareers(page) {
  const route = page
    .locator(
      'nav[aria-label="Primary"] .sidebar-link[data-tooltip="NIL & Retention"]'
    )
    .first();
  await route.click();
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll(".sidebar-link")).some(
      (element) =>
        element.getAttribute("data-tooltip") === "NIL & Retention" &&
        element.getAttribute("aria-current") === "page"
    )
  );
  await page
    .locator('main .careers-workspace[data-careers-authority="production"]')
    .waitFor();
}

function revisionSummary(careers) {
  return {
    checkpointDigest: careers.checkpointDigest,
    checkpointSequence: careers.checkpointSequence,
    indexRevision: careers.index.revision,
    playerId: careers.player.player_id,
    playerRevision: careers.player.player_revision,
    retentionCredit: careers.player.retention_credit
  };
}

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
let departureConfirmation;
let finalError;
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
  await openCareers(page);
  console.log("Careers workspace ready");

  const selected = page.locator(
    'main .careers-player-button[aria-pressed="true"]'
  );
  const playerId = await selected.getAttribute("data-careers-player");
  assert.ok(playerId !== null, "Selected Careers player has no stable ID");
  const before = await loadCareer(playerId, "before");
  const uiBefore = await page
    .locator("main .careers-decisions__heading small")
    .innerText();
  assert.ok(
    uiBefore.includes(`r${before.player.player_revision}`),
    "UI player revision disagrees with Careers authority"
  );
  checkpoints.push({
    careers: before,
    id: "loaded",
    revisions: revisionSummary(before),
    status: "passed"
  });

  const retention = page.locator("main").getByRole("button", {
    exact: true,
    name: "Hold retention conversation"
  });
  assert.equal(await retention.isEnabled(), true);
  await retention.click();
  await page
    .locator('main .careers-workspace[data-careers-command-state="saved"]')
    .waitFor();
  await page
    .locator("main")
    .getByText(
      "Retention conversation committed to the authoritative player career.",
      { exact: true }
    )
    .waitFor();
  const after = await loadCareer(playerId, "after");
  assert.ok(after.index.revision > before.index.revision);
  assert.ok(after.player.player_revision > before.player.player_revision);
  const uiAfter = await page
    .locator("main .careers-decisions__heading small")
    .innerText();
  assert.ok(uiAfter.includes(`r${after.player.player_revision}`));
  checkpoints.push({
    careers: after,
    id: "retention-saved",
    revisions: revisionSummary(after),
    status: "passed"
  });
  await page.screenshot({
    fullPage: true,
    path: join(ARTIFACT_DIRECTORY, "careers-retention-saved.png")
  });

  await page.reload({ waitUntil: "domcontentloaded" });
  await page
    .locator(".rail-status strong")
    .filter({ hasText: "Authoritative save" })
    .waitFor();
  await openCareers(page);
  const reloaded = await loadCareer(playerId, "reloaded");
  assert.deepEqual(reloaded.index, after.index);
  assert.deepEqual(reloaded.player, after.player);
  assert.equal(reloaded.checkpointDigest, after.checkpointDigest);
  assert.equal(reloaded.checkpointSequence, after.checkpointSequence);
  const uiReloaded = await page
    .locator("main .careers-decisions__heading small")
    .innerText();
  assert.ok(uiReloaded.includes(`r${reloaded.player.player_revision}`));
  checkpoints.push({
    careers: reloaded,
    id: "reloaded",
    revisions: revisionSummary(reloaded),
    status: "passed"
  });
  console.log(
    `Careers revisions ${before.index.revision}/${before.player.player_revision} → ${after.index.revision}/${after.player.player_revision} survived reload`
  );

  const departureLabels = [
    "Enter transfer portal",
    "Declare permanently",
    "Test the draft process"
  ];
  let departure;
  let departureLabel;
  for (const label of departureLabels) {
    const candidate = page.locator("main button").filter({ hasText: label });
    if (
      (await candidate.count()) > 0 &&
      (await candidate.first().isVisible()) &&
      (await candidate.first().isEnabled())
    ) {
      departure = candidate.first();
      departureLabel = label;
      break;
    }
  }
  assert.ok(departure !== undefined, "No legal departure confirmation exists");
  await departure.click();
  const dialog = page.getByRole("alertdialog");
  await dialog.waitFor();
  const dialogTitle = await dialog.getByRole("heading").innerText();
  await dialog
    .getByRole("button", { exact: true, name: "Keep current career state" })
    .click();
  await dialog.waitFor({ state: "hidden" });
  const afterCancel = await loadCareer(playerId, "after-cancel");
  assert.deepEqual(afterCancel.index, reloaded.index);
  assert.deepEqual(afterCancel.player, reloaded.player);
  assert.equal(afterCancel.checkpointDigest, reloaded.checkpointDigest);
  assert.equal(afterCancel.checkpointSequence, reloaded.checkpointSequence);
  departureConfirmation = {
    cancelledWithoutMutation: true,
    control: departureLabel,
    dialogTitle,
    revisionsAfterCancel: revisionSummary(afterCancel),
    status: "passed"
  };
  await page.screenshot({
    fullPage: true,
    path: join(ARTIFACT_DIRECTORY, "careers-reloaded-after-cancel.png")
  });
} catch (error) {
  finalError = errorRecord(error);
} finally {
  await browser.close();
}

const evidence = {
  baseUrl: BASE_URL,
  checkpoints,
  completedAt: new Date().toISOString(),
  consoleMessages,
  departureConfirmation,
  finalError,
  httpFailures,
  mutability:
    "One legal retention conversation is committed. One legal departure action is opened to its irreversible confirmation and cancelled without mutation.",
  pageErrors,
  status:
    finalError === undefined &&
    checkpoints.length === 3 &&
    checkpoints.every((checkpoint) => checkpoint.status === "passed") &&
    departureConfirmation?.status === "passed" &&
    httpFailures.length === 0 &&
    pageErrors.length === 0
      ? "passed"
      : "failed"
};
await writeFile(EVIDENCE_PATH, `${JSON.stringify(evidence, null, 2)}\n`);

if (evidence.status !== "passed") {
  console.error(`FAIL Careers browser lifecycle: ${EVIDENCE_PATH}`);
  if (finalError !== undefined) {
    console.error(finalError.message);
  }
  process.exitCode = 1;
} else {
  console.log("PASS Careers retention/reload/departure-cancel lifecycle");
  console.log(`Evidence: ${EVIDENCE_PATH}`);
}
