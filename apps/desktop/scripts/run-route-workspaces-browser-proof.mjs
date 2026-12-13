import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DESKTOP_ROOT = resolve(HERE, "..");
const ARTIFACT_DIRECTORY = resolve(DESKTOP_ROOT, "artifacts", "verification");
const EVIDENCE_PATH = join(ARTIFACT_DIRECTORY, "route-workspaces-browser.json");
const BASE_URL =
  process.argv[2] ??
  process.env.CBB_PREVIEW_BASE_URL ??
  "http://127.0.0.1:5173/";

const routes = {
  finance: {
    child: ".economy-workbench",
    marker: ".economy-authority-rail small",
    screenshotDesktop: "finance-workspace-ledger-1680.png",
    screenshotCompact: "finance-workspace-ledger-1024.png",
    secondaryTab: "Booster operations",
    secondaryView: ".programs-operations",
    tab: "Player ledger",
    tooltip: "Finances & Boosters"
  },
  statistics: {
    child: ".player-statistics",
    marker: ".player-statistics__provenance small",
    screenshotDesktop: "statistics-workspace-players-1680.png",
    screenshotCompact: "statistics-workspace-players-1024.png",
    secondaryTab: "Teams",
    secondaryView: ".team-statistics",
    tab: "Players",
    tooltip: "Statistics"
  }
};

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

function normalizeText(text) {
  return text.replace(/\s+/g, " ").trim();
}

async function waitForAuthority(page) {
  await page.locator('nav[aria-label="Primary"]').waitFor();
  await page
    .locator(".rail-status strong")
    .filter({ hasText: "Authoritative save" })
    .waitFor({ state: "attached" });
}

async function openWorkspace(page, workspace) {
  const route = routes[workspace];
  await page
    .locator(
      `nav[aria-label="Primary"] .sidebar-link[data-tooltip="${route.tooltip}"]`
    )
    .click();
  await page.locator(`[data-route-workspace="${workspace}"]`).waitFor();
  await page
    .locator(`[data-route-workspace="${workspace}"] ${route.child}`)
    .waitFor({ state: "visible" });
  await page
    .locator(`[data-route-workspace="${workspace}"] ${route.marker}`)
    .waitFor({ state: "visible" });
}

async function selectedTab(page, workspace) {
  return page.locator(
    `[data-route-workspace="${workspace}"] > .route-workspace__switcher .route-workspace__tabs > [role="tab"][aria-selected="true"]`
  );
}

async function workspaceEvidence(page, workspace) {
  const route = routes[workspace];
  return page.evaluate(
    ({ child, marker, secondaryView, workspaceName }) => {
      const clean = (text) => text.replace(/\s+/g, " ").trim();
      const workspaceRoot = document.querySelector(
        `[data-route-workspace="${workspaceName}"]`
      );
      const switcher = workspaceRoot?.querySelector(
        ".route-workspace__switcher"
      );
      const activeTab = workspaceRoot?.querySelector(
        ":scope > .route-workspace__switcher .route-workspace__tabs > [role='tab'][aria-selected='true']"
      );
      const primaryView = workspaceRoot?.querySelector(child);
      const secondary = workspaceRoot?.querySelector(secondaryView);
      const main = document.querySelector("main");
      const switcherRect = switcher?.getBoundingClientRect();
      return {
        authorityMarker: clean(
          workspaceRoot?.querySelector(marker)?.textContent ?? ""
        ),
        documentHorizontalOverflow:
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
        mainHorizontalOverflow:
          main === null ? null : main.scrollWidth > main.clientWidth,
        primaryViewTop: primaryView?.getBoundingClientRect().top ?? null,
        secondaryPanelHidden:
          secondary?.closest("[role='tabpanel']")?.hasAttribute("hidden") ??
          null,
        selectedTab: clean(activeTab?.textContent ?? ""),
        switcher: {
          height: switcherRect?.height ?? null,
          width: switcherRect?.width ?? null,
          x: switcherRect?.x ?? null,
          y: switcherRect?.y ?? null
        },
        viewport: { height: innerHeight, width: innerWidth },
        workspaceTop: workspaceRoot?.getBoundingClientRect().top ?? null
      };
    },
    {
      child: route.child,
      marker: route.marker,
      secondaryView: route.secondaryView,
      workspaceName: workspace
    }
  );
}

async function verifyKeyboardTabs(page, workspace) {
  const route = routes[workspace];
  const initial = await selectedTab(page, workspace);
  await initial.focus();
  await initial.press("End");
  await page
    .locator(`[data-route-workspace="${workspace}"] ${route.secondaryView}`)
    .waitFor({ state: "visible" });
  const afterEnd = await page.evaluate(
    ({ child, workspaceName }) => {
      const clean = (text) => text.replace(/\s+/g, " ").trim();
      const workspaceRoot = document.querySelector(
        `[data-route-workspace="${workspaceName}"]`
      );
      const activeTab = workspaceRoot?.querySelector(
        ":scope > .route-workspace__switcher .route-workspace__tabs > [role='tab'][aria-selected='true']"
      );
      const primaryView = workspaceRoot?.querySelector(child);
      return {
        focusedTab: clean(document.activeElement?.textContent ?? ""),
        primaryPanelHidden:
          primaryView?.closest("[role='tabpanel']")?.hasAttribute("hidden") ??
          null,
        selectedTab: clean(activeTab?.textContent ?? "")
      };
    },
    { child: route.child, workspaceName: workspace }
  );
  assert.match(afterEnd.focusedTab, new RegExp(`^${route.secondaryTab}`));
  assert.match(afterEnd.selectedTab, new RegExp(`^${route.secondaryTab}`));
  assert.equal(afterEnd.primaryPanelHidden, true);

  const secondary = await selectedTab(page, workspace);
  await secondary.press("Home");
  await page
    .locator(`[data-route-workspace="${workspace}"] ${route.child}`)
    .waitFor({ state: "visible" });
  const restored = normalizeText(
    await (await selectedTab(page, workspace)).innerText()
  );
  assert.match(restored, new RegExp(`^${route.tab}`));

  return { afterEnd, homeRestoredDefault: true };
}

await mkdir(ARTIFACT_DIRECTORY, { recursive: true });

const evidence = {
  authority: "Authoritative save",
  baseUrl: BASE_URL,
  completedAt: undefined,
  consoleErrors: [],
  consoleWarnings: [],
  finalError: null,
  httpFailures: [],
  pageErrors: [],
  requestFailures: [],
  routes: {},
  screenshots: Object.fromEntries(
    Object.entries(routes).flatMap(([workspace, route]) => [
      [
        `${workspace}Desktop`,
        join(ARTIFACT_DIRECTORY, route.screenshotDesktop)
      ],
      [`${workspace}Compact`, join(ARTIFACT_DIRECTORY, route.screenshotCompact)]
    ])
  ),
  status: "running"
};

let browser;
let phase = "launch";

try {
  const { chromium } = loadPlaywright();
  browser = await chromium.launch({
    executablePath:
      process.env.CBB_CHROME_PATH ??
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true
  });
  const page = await browser.newPage({
    colorScheme: "dark",
    viewport: { height: 1000, width: 1680 }
  });
  page.setDefaultTimeout(30_000);
  page.on("console", (message) => {
    const record = { phase, text: message.text() };
    if (message.type() === "error") evidence.consoleErrors.push(record);
    if (message.type() === "warning") evidence.consoleWarnings.push(record);
  });
  page.on("pageerror", (error) => {
    evidence.pageErrors.push({ phase, ...errorRecord(error) });
  });
  page.on("requestfailed", (request) => {
    evidence.requestFailures.push({
      failure: request.failure()?.errorText ?? "unknown request failure",
      method: request.method(),
      phase,
      url: request.url()
    });
  });
  page.on("response", (response) => {
    if (response.status() >= 400) {
      evidence.httpFailures.push({
        phase,
        status: response.status(),
        url: response.url()
      });
    }
  });

  phase = "initial-authority";
  const response = await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
  assert.ok(response?.ok(), `Preview returned HTTP ${response?.status()}`);
  await waitForAuthority(page);

  for (const workspace of ["statistics", "finance"]) {
    const route = routes[workspace];
    phase = `${workspace}-desktop`;
    await page.setViewportSize({ height: 1000, width: 1680 });
    await openWorkspace(page, workspace);
    const desktop = await workspaceEvidence(page, workspace);
    assert.match(desktop.selectedTab, new RegExp(`^${route.tab}`));
    assert.equal(desktop.secondaryPanelHidden, true);
    assert.equal(desktop.documentHorizontalOverflow, false);
    assert.equal(desktop.mainHorizontalOverflow, false);
    await page.mouse.move(1670, 8);
    await page.waitForTimeout(150);
    await page.screenshot({
      path: evidence.screenshots[`${workspace}Desktop`]
    });

    phase = `${workspace}-keyboard`;
    const keyboard = await verifyKeyboardTabs(page, workspace);

    phase = `${workspace}-reload`;
    await page.setViewportSize({ height: 900, width: 1024 });
    await page.reload({ waitUntil: "domcontentloaded" });
    await waitForAuthority(page);
    await openWorkspace(page, workspace);
    const compact = await workspaceEvidence(page, workspace);
    assert.match(compact.selectedTab, new RegExp(`^${route.tab}`));
    assert.equal(compact.secondaryPanelHidden, true);
    assert.equal(compact.documentHorizontalOverflow, false);
    assert.equal(compact.mainHorizontalOverflow, false);
    assert.deepEqual(
      compact.authorityMarker,
      desktop.authorityMarker,
      `${workspace} authority marker changed across reload`
    );
    await page.mouse.move(1014, 8);
    await page.waitForTimeout(150);
    await page.screenshot({
      path: evidence.screenshots[`${workspace}Compact`]
    });

    evidence.routes[workspace] = {
      compact,
      defaultTab: route.tab,
      desktop,
      keyboard,
      reload: {
        authorityMarkerDeepEqual: true,
        defaultTabRestored: true
      }
    };
  }

  phase = "diagnostics";
  await page.waitForTimeout(1_000);
  assert.deepEqual(evidence.consoleErrors, [], "Console errors were recorded");
  assert.deepEqual(evidence.pageErrors, [], "Page errors were recorded");
  assert.deepEqual(evidence.httpFailures, [], "HTTP failures were recorded");
  assert.deepEqual(
    evidence.requestFailures,
    [],
    "Network request failures were recorded"
  );
  evidence.status = "passed";
} catch (error) {
  evidence.status = "failed";
  evidence.finalError = { phase, ...errorRecord(error) };
  process.exitCode = 1;
} finally {
  evidence.completedAt = new Date().toISOString();
  await browser?.close();
  await writeFile(EVIDENCE_PATH, `${JSON.stringify(evidence, null, 2)}\n`);
}

if (evidence.status === "passed") {
  console.log(`PASS Route workspace browser proof on ${BASE_URL}`);
  console.log(`Evidence: ${EVIDENCE_PATH}`);
} else {
  console.error(`FAIL Route workspace browser proof: ${EVIDENCE_PATH}`);
  console.error(evidence.finalError?.message ?? "Unknown failure");
}
