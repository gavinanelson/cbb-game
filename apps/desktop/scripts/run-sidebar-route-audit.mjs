import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DESKTOP_ROOT = resolve(HERE, "..");
const ARTIFACT_DIRECTORY = resolve(DESKTOP_ROOT, "artifacts", "verification");
const EVIDENCE_PATH = join(ARTIFACT_DIRECTORY, "sidebar-route-audit.json");
const BASE_URL =
  process.argv[2] ??
  process.env.CBB_PREVIEW_BASE_URL ??
  "http://127.0.0.1:5173/";
const PAGE_TIMEOUT_MILLISECONDS = 120_000;
const SCREENSHOT_ROUTES = new Set([
  "Facilities",
  "Game Plan",
  "Leaderboards",
  "NIL & Retention",
  "Schemes",
  "Staff",
  "Statistics"
]);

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

function slug(value) {
  return value
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function conciseText(value, maximum = 6_000) {
  return value.replace(/\s+/g, " ").trim().slice(0, maximum);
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
const controlChecks = [];
page.on("console", (message) => {
  if (message.type() === "error" || message.type() === "warning") {
    consoleMessages.push({
      location: message.location(),
      text: message.text().slice(0, 2_000),
      type: message.type()
    });
  }
});
page.on("response", (response) => {
  if (response.status() < 400) {
    return;
  }
  const request = response.request();
  let apiMethod;
  try {
    apiMethod = request.postDataJSON()?.method;
  } catch {
    // The failed request did not contain JSON evidence.
  }
  httpFailures.push({
    apiMethod,
    method: request.method(),
    status: response.status(),
    url: response.url()
  });
});
page.on("pageerror", (error) => {
  pageErrors.push({ message: error.message, name: error.name });
});

let finalError;
const routes = [];
try {
  const response = await page.goto(BASE_URL, {
    waitUntil: "domcontentloaded",
    timeout: PAGE_TIMEOUT_MILLISECONDS
  });
  assert.ok(response?.ok(), `Preview returned HTTP ${response?.status()}`);
  console.log(`Loaded ${page.url()} (${response.status()})`);
  await page.locator('nav[aria-label="Primary"]').waitFor();
  console.log(
    `Renderer shell ready: ${conciseText(await page.locator(".rail-status").innerText(), 500)}`
  );
  await page
    .locator(".rail-status strong")
    .filter({ hasText: "Authoritative save" })
    .waitFor({ timeout: PAGE_TIMEOUT_MILLISECONDS });
  console.log("Authoritative browser profile ready");

  const sidebarLabels = await page
    .locator('nav[aria-label="Primary"] .sidebar-link, .sidebar-settings')
    .evaluateAll((elements) =>
      elements.map((element) => ({
        ariaLabel: element.getAttribute("aria-label") ?? "",
        disabled:
          element instanceof HTMLButtonElement ? element.disabled : false,
        label:
          element.getAttribute("data-tooltip") ??
          element.textContent?.trim() ??
          ""
      }))
    );

  for (const sidebar of sidebarLabels) {
    const locator = page
      .locator(
        `nav[aria-label="Primary"] .sidebar-link[data-tooltip="${sidebar.label}"], .sidebar-settings[data-tooltip="${sidebar.label}"]`
      )
      .first();
    const beforeConsoleCount = consoleMessages.length;
    const beforeHttpFailureCount = httpFailures.length;
    const beforePageErrorCount = pageErrors.length;
    if (!sidebar.disabled) {
      await locator.click();
      await locator.waitFor({ state: "visible" });
      await page.waitForFunction(
        (label) =>
          Array.from(document.querySelectorAll(".sidebar-link")).some(
            (element) =>
              element.getAttribute("data-tooltip") === label &&
              element.getAttribute("aria-current") === "page"
          ),
        sidebar.label
      );
      await page.waitForTimeout(1_000);
    }

    const route = await page.locator("main").evaluate((main) => {
      const visible = (element) => {
        const style = window.getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return (
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          rect.width > 0 &&
          rect.height > 0
        );
      };
      const controlLabel = (element) =>
        (
          element.getAttribute("aria-label") ??
          element.textContent ??
          element.getAttribute("name") ??
          element.getAttribute("placeholder") ??
          ""
        )
          .replace(/\s+/g, " ")
          .trim();
      const controls = Array.from(
        main.querySelectorAll("button, input, select, textarea")
      )
        .filter(visible)
        .map((element) => ({
          disabled:
            "disabled" in element ? Boolean(element.disabled) : undefined,
          label: controlLabel(element),
          tag: element.tagName.toLowerCase(),
          type:
            element instanceof HTMLInputElement ||
            element instanceof HTMLButtonElement
              ? element.type
              : undefined
        }));
      return {
        controls,
        headings: Array.from(main.querySelectorAll("h1, h2, h3"))
          .filter(visible)
          .map((element) => element.textContent?.replace(/\s+/g, " ").trim())
          .filter(Boolean),
        informationalShell: main.querySelector(".informational-route") !== null,
        loading: /\bloading\b/i.test(main.textContent ?? ""),
        mainText: main.textContent ?? "",
        routeState:
          main.querySelector(".route-state")?.textContent ??
          main.querySelector('[role="alert"]')?.textContent ??
          undefined,
        strategyWorkspace:
          main.querySelector(
            '[aria-label="Game plan and schemes workspace"]'
          ) !== null,
        tables: Array.from(main.querySelectorAll("table")).map((table) => ({
          caption: table.querySelector("caption")?.textContent?.trim(),
          rows: table.querySelectorAll("tbody tr").length
        }))
      };
    });

    const activeSidebar = await page
      .locator(".sidebar-link[aria-current='page']")
      .evaluateAll((elements) =>
        elements.map(
          (element) =>
            element.getAttribute("data-tooltip") ??
            element.textContent?.trim() ??
            ""
        )
      );
    let screenshot;
    if (SCREENSHOT_ROUTES.has(sidebar.label)) {
      screenshot = join(
        ARTIFACT_DIRECTORY,
        `sidebar-route-${slug(sidebar.label)}.png`
      );
      await page.screenshot({ fullPage: true, path: screenshot });
    }
    routes.push({
      activeSidebar,
      ariaLabel: sidebar.ariaLabel,
      consoleMessages: consoleMessages.slice(beforeConsoleCount),
      controls: route.controls,
      disabled: sidebar.disabled,
      headings: route.headings,
      httpFailures: httpFailures.slice(beforeHttpFailureCount),
      informationalShell: route.informationalShell,
      label: sidebar.label,
      lifecycleGapSignals: [
        "future",
        "not exposed",
        "not yet",
        "no commands exposed",
        "read-only",
        "contract required",
        "unavailable"
      ].filter((signal) => route.mainText.toLowerCase().includes(signal)),
      loading: route.loading,
      mainText: conciseText(route.mainText),
      pageErrors: pageErrors.slice(beforePageErrorCount),
      routeState:
        route.routeState === undefined
          ? undefined
          : conciseText(route.routeState, 2_000),
      screenshot,
      strategyWorkspace: route.strategyWorkspace,
      tables: route.tables
    });
  }

  for (const check of [
    {
      control: "Open game plan",
      destination: "Game Plan",
      origin: "Week Dashboard",
      shellExpected: false
    }
  ]) {
    const origin = page
      .locator(
        `nav[aria-label="Primary"] .sidebar-link[data-tooltip="${check.origin}"], .sidebar-settings[data-tooltip="${check.origin}"]`
      )
      .first();
    await origin.click();
    await page.waitForFunction(
      (label) =>
        Array.from(document.querySelectorAll(".sidebar-link")).some(
          (element) =>
            element.getAttribute("data-tooltip") === label &&
            element.getAttribute("aria-current") === "page"
        ),
      check.origin
    );
    await page
      .locator("main")
      .getByRole("button", { exact: true, name: check.control })
      .click({ timeout: 15_000 });
    await page.waitForFunction(
      (label) =>
        Array.from(document.querySelectorAll(".sidebar-link")).some(
          (element) =>
            element.getAttribute("data-tooltip") === label &&
            element.getAttribute("aria-current") === "page"
        ),
      check.destination
    );
    const shellObserved =
      (await page.locator("main .informational-route").count()) > 0;
    controlChecks.push({
      ...check,
      shellObserved,
      status:
        shellObserved === check.shellExpected ? "passed" : "unexpected-result"
    });
  }

  const leaderboards = page
    .locator(
      'nav[aria-label="Primary"] .sidebar-link[data-tooltip="Leaderboards"]'
    )
    .first();
  await leaderboards.click();
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll(".sidebar-link")).some(
      (element) =>
        element.getAttribute("data-tooltip") === "Leaderboards" &&
        element.getAttribute("aria-current") === "page"
    )
  );
  const teamRecordBook = page
    .locator("main")
    .getByRole("tab", { name: /^Teams/ });
  if ((await teamRecordBook.count()) > 0) {
    await teamRecordBook.click();
  }
  const defenseMetric = page
    .locator("main")
    .getByRole("button", { exact: true, name: "Defense" });
  await defenseMetric.click();
  const defensePressed = await defenseMetric.getAttribute("aria-pressed");
  const leaderboardHeading = await page
    .locator("main #team-statistics-title")
    .innerText();
  controlChecks.push({
    control: "Defense",
    destination: "Leaderboards",
    observedHeading: leaderboardHeading,
    origin: "Leaderboards",
    status:
      defensePressed === "true" &&
      leaderboardHeading === "Points allowed per game"
        ? "passed"
        : "unexpected-result"
  });
} catch (error) {
  finalError =
    error instanceof Error
      ? { message: error.message, name: error.name, stack: error.stack }
      : { message: String(error) };
} finally {
  await browser.close();
}

const expectedLabels = [
  "Week Dashboard",
  "Inbox & News",
  "Recruiting",
  "Live Game",
  "My Team",
  "Rotations",
  "Game Plan",
  "Practice & Development",
  "Schemes",
  "Staff",
  "NIL & Retention",
  "Program Overview",
  "Facilities",
  "Finances & Boosters",
  "Schedule",
  "League Overview",
  "Scores",
  "Standings",
  "Rankings",
  "Statistics",
  "National Tournament",
  "History",
  "Leaderboards",
  "Settings"
];
const visitedLabels = routes.map((route) => route.label);
const connectedLeagueRouteChecks = ["Statistics", "Leaderboards"].map(
  (label) => {
    const route = routes.find((candidate) => candidate.label === label);
    return {
      authoritativeCurrentSeason:
        route?.mainText.includes("Authoritative save · current season") ??
        false,
      informationalShell: route?.informationalShell,
      label,
      status:
        route !== undefined &&
        !route.informationalShell &&
        route.mainText.includes("Authoritative save · current season") &&
        route.tables.some((table) => table.rows === 364)
          ? "passed"
          : "failed",
      tables: route?.tables ?? []
    };
  }
);
const connectedStrategyRouteChecks = ["Game Plan", "Schemes"].map((label) => {
  const route = routes.find((candidate) => candidate.label === label);
  return {
    informationalShell: route?.informationalShell,
    label,
    status:
      route !== undefined &&
      !route.informationalShell &&
      route.strategyWorkspace &&
      route.httpFailures.length === 0 &&
      route.pageErrors.length === 0
        ? "passed"
        : "failed",
    strategyWorkspace: route?.strategyWorkspace ?? false
  };
});
const evidence = {
  baseUrl: BASE_URL,
  completedAt: new Date().toISOString(),
  connectedLeagueRouteChecks,
  connectedStrategyRouteChecks,
  controlChecks,
  enabledShellDestinations: routes
    .filter((route) => !route.disabled && route.informationalShell)
    .map((route) => route.label),
  expectedLabels,
  finalError,
  missingLabels: expectedLabels.filter(
    (label) => !visitedLabels.includes(label)
  ),
  routes,
  status:
    finalError === undefined &&
    expectedLabels.every((label) => visitedLabels.includes(label)) &&
    controlChecks.every((check) => check.status === "passed") &&
    connectedLeagueRouteChecks.every((check) => check.status === "passed") &&
    connectedStrategyRouteChecks.every((check) => check.status === "passed") &&
    routes.every(
      (route) =>
        route.disabled ||
        (route.activeSidebar.length === 1 &&
          route.activeSidebar[0] === route.label)
    )
      ? "passed"
      : "failed"
};
await writeFile(EVIDENCE_PATH, `${JSON.stringify(evidence, null, 2)}\n`);

if (evidence.status !== "passed") {
  console.error(`FAIL sidebar route audit: ${EVIDENCE_PATH}`);
  if (finalError !== undefined) {
    console.error(finalError.message);
  }
  process.exitCode = 1;
} else {
  console.log(`PASS sidebar route audit (${routes.length} routes)`);
  console.log(`Evidence: ${EVIDENCE_PATH}`);
}
