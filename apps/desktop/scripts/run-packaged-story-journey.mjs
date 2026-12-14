import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  writeFile
} from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describePackagedApiError } from "./packaged-api-error-evidence.mjs";
import {
  assertExactManagementDomainPersistence,
  assertManagementDomainCoherence,
  assertSingleCalendarSuccessor
} from "./packaged-management-domain-evidence.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const DESKTOP_ROOT = resolve(HERE, "..");
const APP_PATH = resolve(
  process.env.CBB_PACKAGED_APP_PATH ??
    join(DESKTOP_ROOT, "release", "mac-arm64", "cbb-dynasty.app")
);
const EXECUTABLE_PATH = join(APP_PATH, "Contents", "MacOS", "cbb-dynasty");
const RESOURCES_PATH = join(APP_PATH, "Contents", "Resources");
const ARTIFACT_DIRECTORY = resolve(DESKTOP_ROOT, "artifacts", "verification");
const EVIDENCE_PATH = join(ARTIFACT_DIRECTORY, "packaged-story-journey.json");
const SAVE_EVIDENCE_PATH = join(
  ARTIFACT_DIRECTORY,
  "packaged-story-save.sqlite"
);
const ALTERNATE_SAVE_EVIDENCE_PATH = join(
  ARTIFACT_DIRECTORY,
  "packaged-story-alternate-save.sqlite"
);
const MAX_CAPTURED_OUTPUT_CHARACTERS = 64 * 1024;
const PAGE_TIMEOUT_MILLISECONDS = 60_000;
const STOP_AFTER_BOUNDARY = process.env.CBB_PACKAGED_STORY_STOP_AFTER;
const CORE_GAME_ONLY = process.env.CBB_PACKAGED_STORY_CORE_GAME_ONLY === "1";

const STORY_BOUNDARIES = [
  ["package-verified", "Signed packaged app and release addon"],
  ["career-created", "Fresh career created"],
  ["program-controlled", "Generated program selected and saved"],
  ["roster-inspected", "Authoritative roster inspected"],
  [
    "management-domains-initialized",
    "Programs, Recruiting, Economy, Development, and Careers initialized"
  ],
  ["recruiting-inspected", "Recruiting board initialized and inspected"],
  ["schedule-inspected", "Authoritative schedule inspected"],
  ["calendar-advanced", "Calendar advanced to the first scheduled game"],
  [
    "management-domains-after-calendar",
    "Five management domains remained coherent after calendar advance"
  ],
  ["instant-game-saved", "First game played instantly and persisted"],
  [
    "management-domains-after-game",
    "Five management domains remained coherent after controlled game save"
  ],
  ["first-relaunch", "First final survived a packaged-app relaunch"],
  ["regular-season-finished", "Regular season completed"],
  ["postseason-entered", "National postseason entered"],
  ["season-finished", "Season archive reached"],
  ["offseason-rollover", "Season rolled into the next offseason"],
  [
    "year-two-identity",
    "Year-two summary, dashboard, league, and roster agree"
  ],
  ["year-two-reload", "Exact year-two identity survived an app relaunch"],
  ["alternate-career-created", "Independent seed and program career created"],
  [
    "alternate-domains-inspected",
    "Independent roster, schedule, and five management domains inspected"
  ],
  [
    "alternate-calendar-advanced",
    "Independent calendar advanced with five coherent management domains"
  ],
  [
    "alternate-watch-game-saved",
    "Independent profile finalized a watch-mode game with analytics"
  ],
  [
    "alternate-domains-after-game",
    "Independent management domains remained coherent after game save"
  ],
  [
    "alternate-watch-game-reload",
    "Watch-mode final and reconciliation survived relaunch"
  ],
  ["alternate-offseason-rollover", "Independent career rolled into year two"],
  [
    "alternate-year-two-reload",
    "Independent year-two identity survived an app relaunch"
  ]
];

if (
  STOP_AFTER_BOUNDARY !== undefined &&
  !STORY_BOUNDARIES.some(([id]) => id === STOP_AFTER_BOUNDARY)
) {
  throw new Error(
    `Unknown CBB_PACKAGED_STORY_STOP_AFTER boundary: ${STOP_AFTER_BOUNDARY}`
  );
}

function loadPlaywright() {
  const localRequire = createRequire(import.meta.url);
  try {
    return localRequire("playwright");
  } catch (playwrightError) {
    try {
      return localRequire("playwright-core");
    } catch {
      const globalRoot = execFileSync("npm", ["root", "-g"], {
        encoding: "utf8"
      }).trim();
      try {
        return createRequire(join(globalRoot, "package.json"))("playwright");
      } catch {
        throw playwrightError;
      }
    }
  }
}

const { chromium } = loadPlaywright();

function delay(milliseconds) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds));
}

function appendOutput(existing, chunk) {
  return `${existing}${String(chunk)}`.slice(-MAX_CAPTURED_OUTPUT_CHARACTERS);
}

function errorRecord(error) {
  if (error instanceof StoryBoundaryError) {
    return {
      message: error.message,
      detail: error.detail,
      stack: error.stack
    };
  }
  return error instanceof Error
    ? { message: error.message, stack: error.stack }
    : { message: String(error) };
}

class StoryBoundaryError extends Error {
  constructor(message, detail) {
    super(message);
    this.name = "StoryBoundaryError";
    this.detail = detail;
  }
}

class StoryStop extends Error {
  constructor(boundary) {
    super(`Packaged story stopped after ${boundary}`);
    this.name = "StoryStop";
    this.boundary = boundary;
  }
}

async function reservePort() {
  const server = createServer();
  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  await new Promise((resolveClose, rejectClose) => {
    server.close((error) =>
      error === undefined ? resolveClose() : rejectClose(error)
    );
  });
  return address.port;
}

async function waitForExit(child, milliseconds = 4_000) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  await Promise.race([
    new Promise((resolveExit) => child.once("exit", resolveExit)),
    delay(milliseconds)
  ]);
}

async function launchPackagedApp(profilePath) {
  const port = await reservePort();
  let stdout = "";
  let stderr = "";
  const child = spawn(
    EXECUTABLE_PATH,
    [
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profilePath}`,
      "--no-first-run"
    ],
    {
      cwd: DESKTOP_ROOT,
      env: { ...process.env, NODE_ENV: "production" },
      shell: false,
      stdio: ["ignore", "pipe", "pipe"]
    }
  );
  child.stdout.on("data", (chunk) => {
    stdout = appendOutput(stdout, chunk);
  });
  child.stderr.on("data", (chunk) => {
    stderr = appendOutput(stderr, chunk);
  });

  let sawPageTarget = false;
  const deadline = Date.now() + PAGE_TIMEOUT_MILLISECONDS;
  while (!sawPageTarget && Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(
        `Packaged app exited before exposing its renderer (${child.exitCode ?? child.signalCode})\n${stderr}`
      );
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (response.ok) {
        const targets = await response.json();
        sawPageTarget = targets.some((target) => target.type === "page");
      }
    } catch {
      // Chromium is still bringing up the packaged renderer.
    }
    if (!sawPageTarget) {
      await delay(100);
    }
  }
  if (!sawPageTarget) {
    child.kill("SIGTERM");
    throw new Error(
      `Packaged renderer did not expose a page target\n${stderr}`
    );
  }

  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  let page;
  while (page === undefined && Date.now() < deadline) {
    page = browser.contexts().flatMap((context) => context.pages())[0];
    if (page === undefined) {
      await delay(100);
    }
  }
  if (page === undefined) {
    await browser.close();
    child.kill("SIGTERM");
    throw new Error("Packaged renderer target had no attachable page");
  }
  page.setDefaultTimeout(PAGE_TIMEOUT_MILLISECONDS);
  const consoleMessages = [];
  const pageErrors = [];
  page.on("console", (message) => {
    consoleMessages.push(`${message.type()}: ${message.text()}`);
    if (consoleMessages.length > 200) {
      consoleMessages.shift();
    }
  });
  page.on("pageerror", (error) => {
    pageErrors.push(errorRecord(error));
    if (pageErrors.length > 50) {
      pageErrors.shift();
    }
  });
  await page.waitForLoadState("domcontentloaded");
  await page.locator("body").waitFor();

  return {
    browser,
    child,
    consoleMessages,
    output: () => ({ stderr, stdout }),
    page,
    pageErrors,
    profilePath
  };
}

async function stopPackagedApp(session) {
  if (session === undefined) {
    return;
  }
  await session.browser.close().catch(() => undefined);
  if (session.child.exitCode === null && session.child.signalCode === null) {
    session.child.kill("SIGTERM");
    await waitForExit(session.child);
  }
  if (session.child.exitCode === null && session.child.signalCode === null) {
    session.child.kill("SIGKILL");
    await waitForExit(session.child);
  }
}

let requestSequence = 0;

function requestId(scope) {
  requestSequence += 1;
  return `packaged-${scope}-${String(requestSequence).padStart(4, "0")}`;
}

async function invokeApi(page, method, request) {
  const response = await page.evaluate(
    async ({ methodName, payload }) => {
      const api = globalThis.cbb;
      const candidate = api?.[methodName];
      if (typeof candidate !== "function") {
        return {
          ok: false,
          error: {
            name: "MissingPackagedApi",
            message: `window.cbb.${methodName} is unavailable`
          }
        };
      }
      try {
        return {
          ok: true,
          value: await candidate.call(api, payload)
        };
      } catch (error) {
        const record = typeof error === "object" && error !== null ? error : {};
        return {
          ok: false,
          error: {
            name: typeof record.name === "string" ? record.name : undefined,
            message:
              typeof record.message === "string" ? record.message : undefined,
            code: typeof record.code === "string" ? record.code : undefined,
            envelope:
              typeof record.envelope === "object" && record.envelope !== null
                ? record.envelope
                : undefined,
            issues: Array.isArray(record.issues) ? record.issues : undefined
          }
        };
      }
    },
    { methodName: method, payload: request }
  );
  if (!response.ok) {
    const error = describePackagedApiError(response.error);
    throw new StoryBoundaryError(
      `Packaged API ${method} rejected: ${error.message}`,
      error
    );
  }
  return response.value;
}

function boundaryCode(error) {
  if (!(error instanceof StoryBoundaryError)) {
    return undefined;
  }
  return error.detail?.code ?? error.detail?.envelope?.code;
}

function requireApiView(result, property, method) {
  const view = result?.[property];
  if (view === undefined) {
    throw new StoryBoundaryError(
      `Packaged API ${method} omitted its required ${property} view`,
      { method, property, result }
    );
  }
  return view;
}

async function loadOrInitializeManagementDomain(
  page,
  { initializeMethod, initializeRequest, loadMethod, property, scope }
) {
  try {
    const loaded = await invokeApi(page, loadMethod, {
      contractVersion: 1,
      requestId: requestId(`${scope}-load`)
    });
    return {
      action: "loaded",
      view: requireApiView(loaded, property, loadMethod)
    };
  } catch (error) {
    if (boundaryCode(error) !== "not-found") {
      throw error;
    }
  }

  const orchestration = await invokeApi(page, "loadOrchestration", {
    contractVersion: 1,
    requestId: requestId(`${scope}-orchestration`)
  });
  try {
    const initialized = await invokeApi(page, initializeMethod, {
      contractVersion: 1,
      requestId: requestId(`${scope}-initialize`),
      expectedCheckpointDigest: orchestration.boundary.checkpointDigest,
      checkpointAction: "continue",
      ...initializeRequest
    });
    return {
      action: "initialized",
      view: requireApiView(initialized, property, initializeMethod)
    };
  } catch (error) {
    if (boundaryCode(error) !== "conflict") {
      throw error;
    }
    const loaded = await invokeApi(page, loadMethod, {
      contractVersion: 1,
      requestId: requestId(`${scope}-conflict-load`)
    });
    return {
      action: "loaded-after-conflict",
      view: requireApiView(loaded, property, loadMethod)
    };
  }
}

async function loadManagementDomainSnapshot(
  page,
  programId,
  authorityMode = "coach-career"
) {
  const [
    summary,
    orchestration,
    programs,
    recruiting,
    economy,
    development,
    careers
  ] = await Promise.all([
    loadSummary(page),
    invokeApi(page, "loadOrchestration", {
      contractVersion: 1,
      requestId: requestId("management-orchestration")
    }),
    invokeApi(page, "loadPrograms", {
      contractVersion: 1,
      requestId: requestId("management-programs")
    }),
    invokeApi(page, "loadRecruitingBoard", {
      contractVersion: 1,
      requestId: requestId("management-recruiting")
    }),
    invokeApi(page, "loadEconomy", {
      contractVersion: 1,
      requestId: requestId("management-economy")
    }),
    invokeApi(page, "loadDevelopment", {
      contractVersion: 1,
      requestId: requestId("management-development")
    }),
    invokeApi(page, "loadCareers", {
      contractVersion: 1,
      requestId: requestId("management-careers")
    })
  ]);

  return assertManagementDomainCoherence({
    authorityMode,
    careers: requireApiView(careers, "careers", "loadCareers"),
    development: requireApiView(development, "development", "loadDevelopment"),
    economy: requireApiView(economy, "economy", "loadEconomy"),
    orchestration,
    programId,
    programs: requireApiView(programs, "programs", "loadPrograms"),
    recruiting: requireApiView(recruiting, "board", "loadRecruitingBoard"),
    summary
  });
}

async function initializeManagementDomains(
  page,
  programId,
  authorityMode = "coach-career"
) {
  const programs = await invokeApi(page, "loadPrograms", {
    contractVersion: 1,
    requestId: requestId("management-programs-initialize")
  });
  const programsView = requireApiView(programs, "programs", "loadPrograms");
  assert.equal(programsView.controlledProgram.id, programId);

  const recruiting = await loadOrInitializeManagementDomain(page, {
    initializeMethod: "initializeRecruiting",
    initializeRequest: { programId },
    loadMethod: "loadRecruitingBoard",
    property: "board",
    scope: "management-recruiting"
  });
  const economy = await loadOrInitializeManagementDomain(page, {
    initializeMethod: "initializeEconomy",
    initializeRequest: { programId },
    loadMethod: "loadEconomy",
    property: "economy",
    scope: "management-economy"
  });
  const development = await loadOrInitializeManagementDomain(page, {
    initializeMethod: "initializeDevelopment",
    initializeRequest: { programId },
    loadMethod: "loadDevelopment",
    property: "development",
    scope: "management-development"
  });
  const careers = await loadOrInitializeManagementDomain(page, {
    initializeMethod: "initializeCareers",
    initializeRequest: { authorityMode, programId },
    loadMethod: "loadCareers",
    property: "careers",
    scope: "management-careers"
  });

  return {
    actions: {
      careers: careers.action,
      development: development.action,
      economy: economy.action,
      programs: "loaded",
      recruiting: recruiting.action
    },
    snapshot: await loadManagementDomainSnapshot(page, programId, authorityMode)
  };
}

async function loadSummary(page) {
  return (
    await invokeApi(page, "loadDynastySummary", {
      contractVersion: 1,
      requestId: requestId("summary")
    })
  ).summary;
}

async function loadDashboard(page, programId) {
  return (
    await invokeApi(page, "loadWeekDashboard", {
      contractVersion: 1,
      requestId: requestId("dashboard"),
      programId
    })
  ).dashboard;
}

function identityDigest(identity) {
  return createHash("sha256").update(JSON.stringify(identity)).digest("hex");
}

async function loadAuthoritativeIdentity(page, programId) {
  const [
    summary,
    dashboardResult,
    leagueResult,
    rosterResult,
    postseasonResult
  ] = await Promise.all([
    loadSummary(page),
    invokeApi(page, "loadWeekDashboard", {
      contractVersion: 1,
      requestId: requestId("identity-dashboard"),
      programId
    }),
    invokeApi(page, "loadLeagueSnapshot", {
      contractVersion: 1,
      requestId: requestId("identity-league")
    }),
    invokeApi(page, "getProgramRoster", {
      contractVersion: 1,
      requestId: requestId("identity-roster"),
      programId
    }),
    invokeApi(page, "loadPostseasonHistory", {
      contractVersion: 1,
      requestId: requestId("identity-postseason-history")
    })
  ]);
  return {
    dashboard: dashboardResult.dashboard,
    history: {
      historyIndex: postseasonResult.historyIndex,
      tournament: postseasonResult.tournament,
      ...(postseasonResult.selectedSeason === undefined
        ? {}
        : { selectedSeason: postseasonResult.selectedSeason })
    },
    league: leagueResult.league,
    roster: rosterResult.roster,
    summary
  };
}

function assertYearTwoIdentity(identity, transition, programId) {
  const { dashboard, history, league, roster, summary } = identity;
  for (const candidate of [dashboard.summary, league.summary, roster.summary]) {
    assert.equal(candidate.seasonId, transition.nextSeasonId);
    assert.equal(candidate.seasonYear, transition.nextSeasonYear);
    assert.equal(candidate.day, 0);
    assert.equal(candidate.phase, "offseason");
    assert.equal(candidate.authoritativeDigest, summary.authoritativeDigest);
  }
  assert.equal(summary.seasonId, transition.nextSeasonId);
  assert.equal(summary.seasonYear, transition.nextSeasonYear);
  assert.equal(summary.day, 0);
  assert.equal(summary.phase, "offseason");
  assert.equal(summary.control.configured, true);
  assert.equal(summary.control.mode, "coach");
  assert.equal(summary.control.programId, programId);
  assert.equal(dashboard.program.id, programId);
  assert.equal(league.asOfDay, 0);
  assert.equal(roster.program.id, programId);
  assert.equal(roster.basketballRevision, summary.basketballRevision);
  assert.ok(roster.players.length >= 13);
  const currentSeason = history.historyIndex.seasons.find(
    (season) => season.status === "current"
  );
  const archivedSeason = history.historyIndex.seasons.find(
    (season) => season.seasonId === transition.completedSeasonId
  );
  assert.equal(currentSeason?.seasonId, transition.nextSeasonId);
  assert.equal(currentSeason?.seasonYear, transition.nextSeasonYear);
  assert.equal(archivedSeason?.status, "archived");
  assert.equal(
    archivedSeason?.championProgramId,
    transition.nationalChampionProgramId
  );
  assert.equal(
    archivedSeason?.secondaryChampionProgramId,
    transition.secondaryChampionProgramId
  );
  assert.equal(history.selectedSeason?.seasonId, transition.completedSeasonId);
  assert.equal(
    history.tournament.bracket?.seasonId,
    transition.completedSeasonId
  );
  assert.equal(history.tournament.bracket?.status, "complete");
  assert.ok((history.tournament.bracket?.games.length ?? 0) > 0);
  assert.ok((history.tournament.selectionSnapshot?.entries.length ?? 0) > 0);
  assert.notEqual(transition.completedSeasonId, transition.nextSeasonId);
  assert.equal(transition.nextSeasonYear, transition.completedSeasonYear + 1);
  return {
    authoritativeDigest: summary.authoritativeDigest,
    basketballRevision: summary.basketballRevision,
    conferenceCount: league.conferences.length,
    digest: identityDigest(identity),
    playerCount: roster.players.length,
    programId,
    seasonId: summary.seasonId,
    seasonYear: summary.seasonYear,
    worldRevision: summary.worldRevision
  };
}

async function screenshot(page, name) {
  const target = join(ARTIFACT_DIRECTORY, `packaged-story-${name}.png`);
  await page.screenshot({ path: target });
  return target;
}

async function clickPrimaryNavigation(page, label) {
  await page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("button", { name: new RegExp(`^${label}(?:,|$)`) })
    .click();
}

async function waitForPackagedSave(page, programId) {
  await page.waitForFunction(
    (expectedProgramId) =>
      document
        .querySelector(".app-shell")
        ?.getAttribute("data-program-theme") === expectedProgramId,
    programId
  );
}

async function createCareerThroughUi(
  page,
  { evidencePrefix = "", programIndex = 1, seed = "20260730" } = {}
) {
  await page
    .locator('[data-route-state="empty"] h2')
    .getByText("No dynasty save exists", { exact: true })
    .waitFor();
  await page.getByRole("button", { name: "Create a dynasty" }).click();
  const coachMode = page.locator('input[name="dynasty-mode"][value="coach"]');
  await coachMode.waitFor();
  await coachMode.click();
  await page
    .getByRole("textbox", { name: "Deterministic universe seed" })
    .fill(seed);
  await page.getByRole("button", { name: "Create dynasty" }).click();

  const cards = page.locator(".dynasty-program-card");
  await page
    .locator(".dynasty-program-picker__count strong")
    .getByText("364", { exact: true })
    .waitFor();
  await cards.nth(programIndex).waitFor();
  const firstProgramId = await cards.nth(0).getAttribute("data-program-id");
  const selectedProgramId = await cards
    .nth(programIndex)
    .getAttribute("data-program-id");
  const selectedProgramName = (
    await cards
      .nth(programIndex)
      .locator(".dynasty-program-card__identity strong")
      .innerText()
  ).trim();
  assert.ok(firstProgramId);
  assert.ok(selectedProgramId);
  assert.notEqual(selectedProgramId, firstProgramId);

  const search = page.locator("#dynasty-program-search");
  await search.fill(selectedProgramName);
  await cards.nth(0).waitFor();
  assert.equal(await cards.count(), 1);
  await cards.nth(0).click();
  const pickerScreenshot = await screenshot(
    page,
    `${evidencePrefix}program-picker`
  );
  await page
    .locator(".dynasty-program-picker__commit")
    .getByRole("button", { name: /^Sign with / })
    .click();
  await page.getByRole("button", { name: "Confirm appointment" }).click();
  await waitForPackagedSave(page, selectedProgramId);
  const summary = await loadSummary(page);
  const dashboard = await loadDashboard(page, selectedProgramId);
  assert.equal(summary.control.configured, true);
  assert.equal(summary.control.mode, "coach");
  assert.equal(summary.control.programId, selectedProgramId);
  assert.equal(summary.defaultProgramId, selectedProgramId);
  assert.equal(summary.seed, seed);
  assert.equal(dashboard.program.id, selectedProgramId);

  return {
    dashboard,
    firstProgramId,
    pickerScreenshot,
    selectedProgramId,
    selectedProgramName,
    summary
  };
}

async function inspectRoster(page, programId, evidencePrefix = "") {
  await clickPrimaryNavigation(page, "Team");
  await page
    .getByRole("heading", { level: 2, name: "Personnel ledger" })
    .waitFor();
  const roster = (
    await invokeApi(page, "getProgramRoster", {
      contractVersion: 1,
      requestId: requestId("roster"),
      programId
    })
  ).roster;
  assert.equal(roster.program.id, programId);
  assert.ok(roster.players.length >= 13);
  assert.ok(roster.players.filter((player) => player.canCompete).length >= 5);
  return {
    availablePlayers: roster.players.filter(
      (player) => player.availability === "available"
    ).length,
    eligiblePlayers: roster.players.filter((player) => player.canCompete)
      .length,
    playerCount: roster.players.length,
    screenshot: await screenshot(page, `${evidencePrefix}roster`)
  };
}

async function inspectRecruiting(page, evidencePrefix = "") {
  await clickPrimaryNavigation(page, "Recruiting");
  const initialize = page.getByRole("button", {
    name: "Initialize recruiting"
  });
  const board = page.locator('section[aria-label="Recruiting board"]');
  await Promise.race([initialize.waitFor(), board.waitFor()]);
  if (await initialize.isVisible().catch(() => false)) {
    await initialize.click();
  }
  await board.waitFor();
  const plan = board.getByRole("button", { name: "Class Plan", exact: true });
  const targets = board.getByRole("button", { name: /^Targets/ });
  await board.getByRole("table", { name: "Next season by position" }).waitFor();
  assert.equal(await plan.getAttribute("aria-pressed"), "true");
  const bodyText = await page.locator("main").innerText();
  assert.match(bodyText, /Weekly points left/i);
  await targets.click();
  assert.equal(await targets.getAttribute("aria-pressed"), "true");
  await plan.click();
  assert.equal(await plan.getAttribute("aria-pressed"), "true");
  return {
    screenshot: await screenshot(page, `${evidencePrefix}recruiting`),
    visibleText: bodyText.slice(0, 1_500)
  };
}

async function inspectSchedule(page, programId, evidencePrefix = "") {
  await clickPrimaryNavigation(page, "Schedule");
  await page.locator(".season-games-view--schedule").waitFor();
  const dashboard = await loadDashboard(page, programId);
  assert.equal(dashboard.program.id, programId);
  assert.ok(dashboard.upcomingGames.length > 0);
  return {
    nextGame: dashboard.nextGame,
    screenshot: await screenshot(page, `${evidencePrefix}schedule`),
    upcomingGames: dashboard.upcomingGames.length
  };
}

async function advanceToFirstGameThroughUi(page, programId) {
  let dashboard = await loadDashboard(page, programId);
  const fromDay = dashboard.summary.day;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    if (dashboard.advanceBlockedByGameId !== undefined) {
      return {
        blockedGameId: dashboard.advanceBlockedByGameId,
        fromDay,
        toDay: dashboard.summary.day
      };
    }
    const previousDay = dashboard.summary.day;
    const advance = page.locator(".season-flow-cta");
    await advance.waitFor();
    await advance.click();
    const deadline = Date.now() + 60_000;
    let calendarStatus = "";
    while (Date.now() < deadline) {
      dashboard = await loadDashboard(page, programId);
      if (
        dashboard.summary.day > previousDay ||
        dashboard.advanceBlockedByGameId !== undefined
      ) {
        break;
      }
      calendarStatus = await page
        .locator(".season-flow-feedback")
        .innerText()
        .catch(() => "");
      if (/did not advance|failed/i.test(calendarStatus)) {
        throw new StoryBoundaryError("UI calendar advance reported an error", {
          calendarStatus,
          dashboard
        });
      }
      await delay(200);
    }
    if (
      dashboard.summary.day <= previousDay &&
      dashboard.advanceBlockedByGameId === undefined
    ) {
      throw new StoryBoundaryError(
        "UI calendar advance did not change the authoritative dashboard",
        {
          calendarStatus,
          dashboard,
          previousDay
        }
      );
    }
  }
  throw new StoryBoundaryError(
    "UI calendar advance did not reach the first scheduled game",
    dashboard
  );
}

async function playFirstInstantGameThroughUi(page, programId) {
  const readyDashboard = await loadDashboard(page, programId);
  assert.ok(readyDashboard.advanceBlockedByGameId);
  const dueGameId = readyDashboard.advanceBlockedByGameId;
  const dueGame =
    readyDashboard.upcomingGames.find((game) => game.gameId === dueGameId) ??
    readyDashboard.nextGame;
  assert.equal(dueGame?.gameId, dueGameId);
  const previewHeading = `${dueGame.opponentName} is ready for tipoff`;
  const previewButtonName = `Open Day ${dueGame.day} ${dueGame.opponentName} game preview`;
  const automaticGamePreview = page.locator(".live-game-launch");
  await automaticGamePreview.waitFor();
  await page.getByRole("button", { name: "Return to Home" }).click();
  await page
    .getByRole("navigation", { name: "Primary" })
    .locator('button[aria-current="page"]')
    .filter({ hasText: "Home" })
    .waitFor();
  await page
    .locator(".next-game-panel__actions")
    .getByRole("button", { name: previewButtonName })
    .click();
  await page.locator(".live-game-launch").waitFor();
  await page.getByRole("heading", { name: previewHeading }).waitFor();
  await page.getByRole("button", { name: "Return to Home" }).click();
  await page
    .getByRole("navigation", { name: "Primary" })
    .locator('button[aria-current="page"]')
    .filter({ hasText: "Home" })
    .waitFor();
  await clickPrimaryNavigation(page, "Schedule");
  await page
    .locator(`[data-game-id="${dueGameId}"]`)
    .getByRole("button", { name: previewButtonName })
    .first()
    .click();
  await page.locator(".live-game-launch").waitFor();
  await page.getByRole("heading", { name: previewHeading }).waitFor();
  await page.locator('[data-mode="instant"]').click();
  await page
    .locator(".live-game-launch__actions")
    .getByRole("button", { name: "Start Instant" })
    .click();
  const saveFinal = page
    .locator(".game-controls-preview")
    .getByRole("button", { name: "Save final" });
  await saveFinal.waitFor();
  await saveFinal.click();
  await page.locator(".game-box-score").waitFor();
  const screenshotPath = await screenshot(page, "first-final");
  await page.getByRole("button", { name: "Return to Schedule" }).click();
  await page.locator(".season-games-view--schedule").waitFor();
  const dashboard = await loadDashboard(page, programId);
  const latest = dashboard.recentGames[0];
  assert.ok(latest);
  assert.equal(latest.status, "final");
  assert.equal(latest.gameId, dueGameId);
  return {
    exactHomeEntry: true,
    exactScheduleEntry: true,
    gameId: latest.gameId,
    opponentName: latest.opponentName,
    opponentScore: latest.opponentScore,
    screenshot: screenshotPath,
    teamScore: latest.teamScore
  };
}

async function resolveInstantGame(page, programId) {
  const gameId = (await loadDashboard(page, programId)).advanceBlockedByGameId;
  assert.ok(gameId);
  const started = await invokeApi(page, "startLiveGameSession", {
    contractVersion: 1,
    requestId: requestId("instant-start"),
    programId,
    gameId,
    mode: "instant"
  });
  assert.equal(started.session.mode, "instant");
  assert.equal(started.session.status, "complete");
  const finished = await invokeApi(page, "finishLiveGameSession", {
    contractVersion: 1,
    requestId: requestId("instant-finish"),
    sessionId: started.session.sessionId,
    expectedSnapshotDigest: started.session.snapshotDigest
  });
  assert.equal(finished.session.persisted, true);
  await invokeApi(page, "closeLiveGameSession", {
    contractVersion: 1,
    requestId: requestId("instant-close"),
    sessionId: finished.session.sessionId,
    expectedSnapshotDigest: finished.session.snapshotDigest,
    disposition: "close"
  });
  return {
    gameId: finished.session.game.gameId,
    homeScore: finished.session.home.points,
    awayScore: finished.session.away.points
  };
}

function assertAnalyticsReconciliation(analytics) {
  assert.equal(analytics.recap.homeScore, analytics.home.points);
  assert.equal(analytics.recap.awayScore, analytics.away.points);
  assert.equal(
    analytics.home.players.reduce((total, player) => total + player.points, 0),
    analytics.home.points
  );
  assert.equal(
    analytics.away.players.reduce((total, player) => total + player.points, 0),
    analytics.away.points
  );
  assert.equal(
    analytics.recap.winnerId,
    analytics.home.points > analytics.away.points
      ? analytics.home.programId
      : analytics.away.programId
  );
  assert.ok(analytics.playByPlayTotal > 0);
  assert.match(analytics.gameDigest, /^[0-9a-f]{64}$/);
  assert.match(analytics.packageDigest, /^[0-9a-f]{64}$/);
}

async function resolveWatchGame(page, programId) {
  const gameId = (await loadDashboard(page, programId)).advanceBlockedByGameId;
  assert.ok(gameId);
  const started = await invokeApi(page, "startLiveGameSession", {
    contractVersion: 1,
    requestId: requestId("watch-start"),
    programId,
    gameId,
    mode: "watch"
  });
  assert.equal(started.session.mode, "watch");
  assert.equal(started.session.persisted, false);
  let session = started.session;
  let revealedEvents = started.events.length;
  for (let advance = 0; session.status !== "complete"; advance += 1) {
    if (advance >= 128) {
      throw new StoryBoundaryError(
        "Watch-mode session exceeded 128 checkpoint advances",
        {
          gameId: session.game.gameId,
          revealedEventCount: session.revealedEventCount,
          status: session.status
        }
      );
    }
    const advanced = await invokeApi(page, "advanceLiveGameSession", {
      contractVersion: 1,
      requestId: requestId("watch-advance"),
      sessionId: session.sessionId,
      expectedSnapshotDigest: session.snapshotDigest,
      checkpointBatches: 16
    });
    session = advanced.session;
    revealedEvents += advanced.events.length;
  }
  assert.equal(session.status, "complete");
  assert.ok(session.finalGameDigest);

  const finished = await invokeApi(page, "finishLiveGameSession", {
    contractVersion: 1,
    requestId: requestId("watch-finish"),
    sessionId: session.sessionId,
    expectedSnapshotDigest: session.snapshotDigest
  });
  assert.equal(finished.session.persisted, true);
  assert.equal(finished.session.status, "complete");
  assert.equal(finished.session.finalGameDigest, finished.analytics.gameDigest);
  assertAnalyticsReconciliation(finished.analytics);

  const persistedAnalytics = (
    await invokeApi(page, "getGameAnalytics", {
      contractVersion: 1,
      requestId: requestId("watch-analytics"),
      gameId: finished.analytics.game.gameId,
      playByPlayOffset: 0,
      playByPlayLimit: 100
    })
  ).analytics;
  assertAnalyticsReconciliation(persistedAnalytics);
  assert.equal(persistedAnalytics.gameDigest, finished.analytics.gameDigest);
  assert.equal(
    persistedAnalytics.packageDigest,
    finished.analytics.packageDigest
  );

  const dashboard = await loadDashboard(page, programId);
  assert.equal(
    dashboard.recentGames.some(
      (game) =>
        game.gameId === persistedAnalytics.game.gameId &&
        game.status === "final" &&
        game.teamScore !== undefined &&
        game.opponentScore !== undefined
    ),
    true
  );
  assert.equal(
    persistedAnalytics.persistedSeasonRevision,
    dashboard.summary.seasonRevision
  );
  await invokeApi(page, "closeLiveGameSession", {
    contractVersion: 1,
    requestId: requestId("watch-close"),
    sessionId: finished.session.sessionId,
    expectedSnapshotDigest: finished.session.snapshotDigest,
    disposition: "close"
  });
  return {
    analytics: persistedAnalytics,
    details: {
      awayScore: persistedAnalytics.away.points,
      finalGameDigest: persistedAnalytics.gameDigest,
      gameId: persistedAnalytics.game.gameId,
      homeScore: persistedAnalytics.home.points,
      mode: finished.session.mode,
      packageDigest: persistedAnalytics.packageDigest,
      persistedSeasonRevision: persistedAnalytics.persistedSeasonRevision,
      revealedEvents
    }
  };
}

async function reloadRenderer(page, programId) {
  await page.reload();
  await page.waitForLoadState("domcontentloaded");
  await waitForPackagedSave(page, programId);
}

async function finishSeason(page, programId, onMilestone, evidencePrefix = "") {
  const gameResults = [];
  const phases = [];
  let previousSummary = await loadSummary(page);
  for (let operation = 0; operation < 256; operation += 1) {
    const dashboard = await loadDashboard(page, programId);
    if (dashboard.advanceBlockedByGameId !== undefined) {
      gameResults.push(await resolveInstantGame(page, programId));
      continue;
    }

    const advanced = await invokeApi(page, "advanceCalendar", {
      contractVersion: 1,
      requestId: requestId("advance"),
      programId
    });
    const nextSummary = advanced.dashboard.summary;
    if (
      nextSummary.phase !== previousSummary.phase ||
      nextSummary.seasonYear !== previousSummary.seasonYear
    ) {
      phases.push({
        day: nextSummary.day,
        phase: nextSummary.phase,
        seasonYear: nextSummary.seasonYear
      });
    }

    if (
      previousSummary.phase !== "conferenceTournament" &&
      nextSummary.phase === "conferenceTournament"
    ) {
      await reloadRenderer(page, programId);
      await onMilestone("regular-season-finished", {
        controlledGamesCompleted: gameResults.length,
        day: nextSummary.day,
        phase: nextSummary.phase,
        screenshot: await screenshot(
          page,
          `${evidencePrefix}conference-tournament`
        )
      });
    }
    if (
      previousSummary.phase !== "nationalPostseason" &&
      nextSummary.phase === "nationalPostseason"
    ) {
      await reloadRenderer(page, programId);
      await onMilestone("postseason-entered", {
        day: nextSummary.day,
        phase: nextSummary.phase,
        screenshot: await screenshot(
          page,
          `${evidencePrefix}national-postseason`
        )
      });
    }
    if (
      advanced.stoppedFor === "season-end" &&
      advanced.advanced &&
      nextSummary.phase === "seasonArchive"
    ) {
      await reloadRenderer(page, programId);
      await onMilestone("season-finished", {
        day: nextSummary.day,
        phase: nextSummary.phase,
        screenshot: await screenshot(page, `${evidencePrefix}season-archive`)
      });
    }

    if (advanced.seasonTransition !== undefined) {
      return {
        gameResults,
        phases,
        transition: advanced.seasonTransition,
        transitionDashboard: advanced.dashboard
      };
    }
    if (!advanced.advanced && advanced.stoppedFor === "season-end") {
      throw new StoryBoundaryError(
        "Season ended without an offseason/year-two transition",
        {
          dashboard: advanced.dashboard,
          fromDay: advanced.fromDay,
          stoppedFor: advanced.stoppedFor,
          toDay: advanced.toDay
        }
      );
    }
    previousSummary = nextSummary;
  }
  throw new StoryBoundaryError(
    "Season journey exceeded 256 authoritative operations",
    { gameResults, phases }
  );
}

async function packageEvidence() {
  execFileSync(
    "codesign",
    ["--verify", "--deep", "--strict", "--verbose=2", APP_PATH],
    { stdio: "pipe" }
  );
  const manifest = JSON.parse(
    await readFile(
      join(RESOURCES_PATH, "native", "native-build-profile.json"),
      "utf8"
    )
  );
  assert.equal(manifest.profile, "release");
  assert.equal(manifest.platform, process.platform);
  assert.equal(manifest.architecture, process.arch);
  const [app, asar, binding] = await Promise.all([
    stat(APP_PATH),
    stat(join(RESOURCES_PATH, "app.asar")),
    stat(join(RESOURCES_PATH, "native", manifest.binding))
  ]);
  return {
    appBytes: app.size,
    appPath: APP_PATH,
    appAsarBytes: asar.size,
    binding: manifest.binding,
    bindingBytes: binding.size,
    codeSignature: "valid",
    manifest
  };
}

async function main() {
  await mkdir(ARTIFACT_DIRECTORY, { recursive: true });
  const temporaryDirectory = await realpath(
    await mkdtemp(join(tmpdir(), "cbb-packaged-story-"))
  );
  const profilePath = join(temporaryDirectory, "profile");
  const alternateProfilePath = join(temporaryDirectory, "alternate-profile");
  await Promise.all([
    mkdir(profilePath, { recursive: true }),
    mkdir(alternateProfilePath, { recursive: true })
  ]);
  const matrix = [];
  const outputs = [];
  let currentBoundary;
  let session;
  let finalError;
  let packageDetails;
  let activeProfile = "primary";

  const recordSessionOutput = (stage) => {
    if (session === undefined) {
      return;
    }
    outputs.push({
      boundary: currentBoundary ?? null,
      profile: activeProfile,
      stage,
      ...session.output()
    });
  };

  const complete = async (id, details) => {
    const definition = STORY_BOUNDARIES.find(([candidate]) => candidate === id);
    matrix.push({
      id,
      label: definition?.[1] ?? id,
      status: "passed",
      details
    });
    console.log(`PASS ${id}`);
  };

  const runBoundary = async (id, operation) => {
    currentBoundary = id;
    try {
      const details = await operation();
      await complete(id, details);
      if (id === STOP_AFTER_BOUNDARY) {
        throw new StoryStop(id);
      }
      return details;
    } catch (error) {
      if (error instanceof StoryStop) {
        throw error;
      }
      const failureScreenshot =
        session?.page === undefined
          ? undefined
          : await screenshot(session.page, `failure-${id}`).catch(
              () => undefined
            );
      matrix.push({
        id,
        label:
          STORY_BOUNDARIES.find(([candidate]) => candidate === id)?.[1] ?? id,
        status: "failed",
        details: {
          error: errorRecord(error),
          failureScreenshot,
          processOutput: session?.output(),
          profile: activeProfile,
          rendererText:
            session?.page === undefined
              ? undefined
              : await session.page
                  .locator("body")
                  .innerText()
                  .then((text) => text.slice(0, 20_000))
                  .catch(() => undefined)
        }
      });
      throw error;
    }
  };

  try {
    packageDetails = await runBoundary("package-verified", packageEvidence);
    session = await launchPackagedApp(profilePath);
    const created = await runBoundary("career-created", async () => {
      const result = await createCareerThroughUi(session.page, {
        programIndex: 1,
        seed: "20260730"
      });
      return {
        firstProgramId: result.firstProgramId,
        mode: result.summary.control.mode,
        programCount: result.summary.programCount,
        programId: result.selectedProgramId,
        programName: result.selectedProgramName,
        programPickerScreenshot: result.pickerScreenshot,
        saveId: result.summary.saveId,
        seed: result.summary.seed,
        seasonYear: result.summary.seasonYear
      };
    });
    const programId = created.programId;
    const summary = await loadSummary(session.page);
    await runBoundary("program-controlled", async () => {
      assert.equal(summary.control.configured, true);
      assert.equal(summary.control.mode, "coach");
      assert.equal(summary.control.programId, programId);
      assert.equal(
        await session.page.locator(".dynasty-program-picker").isVisible(),
        false
      );
      return {
        control: summary.control,
        screenshot: await screenshot(session.page, "created-dashboard")
      };
    });
    let primaryManagement;
    if (!CORE_GAME_ONLY) {
      await runBoundary("roster-inspected", () =>
        inspectRoster(session.page, programId)
      );
      primaryManagement = await runBoundary(
        "management-domains-initialized",
        () => initializeManagementDomains(session.page, programId)
      );
      await runBoundary("recruiting-inspected", () =>
        inspectRecruiting(session.page)
      );
    }
    await runBoundary("schedule-inspected", () =>
      inspectSchedule(session.page, programId)
    );
    await runBoundary("calendar-advanced", () =>
      advanceToFirstGameThroughUi(session.page, programId)
    );
    if (!CORE_GAME_ONLY) {
      await runBoundary("management-domains-after-calendar", async () => {
        const snapshot = await loadManagementDomainSnapshot(
          session.page,
          programId
        );
        assert.ok(primaryManagement);
        assertSingleCalendarSuccessor(primaryManagement.snapshot, snapshot);
        return snapshot;
      });
    }
    const firstFinal = await runBoundary("instant-game-saved", () =>
      playFirstInstantGameThroughUi(session.page, programId)
    );
    const primaryPostGameDomains = CORE_GAME_ONLY
      ? undefined
      : await runBoundary("management-domains-after-game", () =>
          loadManagementDomainSnapshot(session.page, programId)
        );

    recordSessionOutput("before-first-relaunch");
    await stopPackagedApp(session);
    session = await launchPackagedApp(profilePath);
    await runBoundary("first-relaunch", async () => {
      await waitForPackagedSave(session.page, programId);
      const reloadedSummary = await loadSummary(session.page);
      const dashboard = await loadDashboard(session.page, programId);
      assert.equal(reloadedSummary.control.configured, true);
      assert.equal(reloadedSummary.control.mode, "coach");
      assert.equal(reloadedSummary.control.programId, programId);
      assert.equal(
        dashboard.recentGames.some(
          (game) => game.gameId === firstFinal.gameId && game.status === "final"
        ),
        true
      );
      assert.equal(
        await session.page.locator(".dynasty-program-picker").count(),
        0
      );
      const managementDomains = CORE_GAME_ONLY
        ? undefined
        : await loadManagementDomainSnapshot(session.page, programId);
      if (!CORE_GAME_ONLY) {
        assert.ok(primaryPostGameDomains);
        assert.ok(managementDomains);
        assertExactManagementDomainPersistence(
          primaryPostGameDomains,
          managementDomains
        );
      }
      return {
        day: reloadedSummary.day,
        finalGameId: firstFinal.gameId,
        managementDomains,
        mode: reloadedSummary.control.mode,
        programId: reloadedSummary.control.programId,
        screenshot: await screenshot(session.page, "first-relaunch")
      };
    });

    const season = await finishSeason(
      session.page,
      programId,
      async (id, details) => {
        if (!matrix.some((entry) => entry.id === id)) {
          await complete(id, details);
        }
      }
    );
    const primaryRolloverDomains = await runBoundary(
      "offseason-rollover",
      async () => {
        const transition = season.transition;
        assert.ok(transition);
        assert.equal(
          season.transitionDashboard.summary.seasonYear,
          transition.nextSeasonYear
        );
        assert.equal(season.transitionDashboard.summary.day, 0);
        assert.equal(season.transitionDashboard.summary.phase, "offseason");
        assert.equal(
          season.transitionDashboard.summary.control.programId,
          programId
        );
        assert.ok(transition.postseasonGamesSimulated > 0);
        const managementDomains = await loadManagementDomainSnapshot(
          session.page,
          programId
        );
        return {
          ...transition,
          controlledGamesCompleted: season.gameResults.length,
          managementDomains,
          phases: season.phases,
          screenshot: await screenshot(session.page, "year-two-offseason")
        };
      }
    );

    const transition = season.transition;
    let primaryIdentitySnapshot;
    const primaryYearTwoIdentity = await runBoundary(
      "year-two-identity",
      async () => {
        const identity = await loadAuthoritativeIdentity(
          session.page,
          programId
        );
        primaryIdentitySnapshot = identity;
        return {
          ...assertYearTwoIdentity(identity, transition, programId),
          screenshot: await screenshot(session.page, "year-two-identity")
        };
      }
    );
    recordSessionOutput("before-year-two-relaunch");
    await stopPackagedApp(session);
    session = await launchPackagedApp(profilePath);
    await runBoundary("year-two-reload", async () => {
      await waitForPackagedSave(session.page, programId);
      const reloadedIdentity = await loadAuthoritativeIdentity(
        session.page,
        programId
      );
      const reloaded = assertYearTwoIdentity(
        reloadedIdentity,
        transition,
        programId
      );
      assert.equal(reloaded.digest, primaryYearTwoIdentity.digest);
      assert.deepEqual(reloadedIdentity, primaryIdentitySnapshot);
      assert.equal(
        await session.page.locator(".dynasty-program-picker").count(),
        0
      );
      const managementDomains = await loadManagementDomainSnapshot(
        session.page,
        programId
      );
      assertExactManagementDomainPersistence(
        primaryRolloverDomains.managementDomains,
        managementDomains
      );
      return {
        ...reloaded,
        exactRestartPersistence: true,
        managementDomains,
        programId,
        screenshot: await screenshot(session.page, "year-two-relaunch"),
        seasonId: transition.nextSeasonId,
        seasonYear: transition.nextSeasonYear
      };
    });

    recordSessionOutput("primary-complete");
    await stopPackagedApp(session);
    activeProfile = "alternate";
    session = await launchPackagedApp(alternateProfilePath);
    const alternateCreated = await runBoundary(
      "alternate-career-created",
      async () => {
        const result = await createCareerThroughUi(session.page, {
          evidencePrefix: "alternate-",
          programIndex: 7,
          seed: "918273645"
        });
        assert.notEqual(result.summary.saveId, created.saveId);
        assert.notEqual(result.summary.seed, created.seed);
        assert.notEqual(result.selectedProgramId, programId);
        return {
          mode: result.summary.control.mode,
          programId: result.selectedProgramId,
          programName: result.selectedProgramName,
          programPickerScreenshot: result.pickerScreenshot,
          saveId: result.summary.saveId,
          seed: result.summary.seed,
          seasonYear: result.summary.seasonYear
        };
      }
    );
    const alternateProgramId = alternateCreated.programId;
    const alternateDomains = await runBoundary(
      "alternate-domains-inspected",
      async () => {
        const management = await initializeManagementDomains(
          session.page,
          alternateProgramId
        );
        const roster = await inspectRoster(
          session.page,
          alternateProgramId,
          "alternate-"
        );
        const recruiting = await inspectRecruiting(session.page, "alternate-");
        const schedule = await inspectSchedule(
          session.page,
          alternateProgramId,
          "alternate-"
        );
        return { management, recruiting, roster, schedule };
      }
    );

    await runBoundary("alternate-calendar-advanced", async () => {
      const advanced = await advanceToFirstGameThroughUi(
        session.page,
        alternateProgramId
      );
      const managementDomains = await loadManagementDomainSnapshot(
        session.page,
        alternateProgramId
      );
      assertSingleCalendarSuccessor(
        alternateDomains.management.snapshot,
        managementDomains
      );
      return { ...advanced, managementDomains };
    });

    let alternateWatchAnalytics;
    const alternateWatchFinal = await runBoundary(
      "alternate-watch-game-saved",
      async () => {
        const resolved = await resolveWatchGame(
          session.page,
          alternateProgramId
        );
        alternateWatchAnalytics = resolved.analytics;
        await reloadRenderer(session.page, alternateProgramId);
        return {
          ...resolved.details,
          screenshot: await screenshot(
            session.page,
            "alternate-watch-game-final"
          )
        };
      }
    );
    const alternatePostGameDomains = await runBoundary(
      "alternate-domains-after-game",
      () => loadManagementDomainSnapshot(session.page, alternateProgramId)
    );

    recordSessionOutput("before-watch-game-relaunch");
    await stopPackagedApp(session);
    session = await launchPackagedApp(alternateProfilePath);
    await runBoundary("alternate-watch-game-reload", async () => {
      await waitForPackagedSave(session.page, alternateProgramId);
      const reloadedAnalytics = (
        await invokeApi(session.page, "getGameAnalytics", {
          contractVersion: 1,
          requestId: requestId("watch-reload-analytics"),
          gameId: alternateWatchFinal.gameId,
          playByPlayOffset: 0,
          playByPlayLimit: 100
        })
      ).analytics;
      assertAnalyticsReconciliation(reloadedAnalytics);
      assert.deepEqual(reloadedAnalytics, alternateWatchAnalytics);
      const dashboard = await loadDashboard(session.page, alternateProgramId);
      const final = dashboard.recentGames.find(
        (game) => game.gameId === alternateWatchFinal.gameId
      );
      assert.equal(final?.status, "final");
      assert.equal(
        reloadedAnalytics.persistedSeasonRevision,
        dashboard.summary.seasonRevision
      );
      const managementDomains = await loadManagementDomainSnapshot(
        session.page,
        alternateProgramId
      );
      assertExactManagementDomainPersistence(
        alternatePostGameDomains,
        managementDomains
      );
      return {
        analyticsDigest: identityDigest(reloadedAnalytics),
        exactAnalyticsPersistence: true,
        final,
        gameDigest: reloadedAnalytics.gameDigest,
        gameId: reloadedAnalytics.game.gameId,
        managementDomains,
        packageDigest: reloadedAnalytics.packageDigest,
        screenshot: await screenshot(
          session.page,
          "alternate-watch-game-relaunch"
        )
      };
    });

    const alternateSeason = await finishSeason(
      session.page,
      alternateProgramId,
      async () => undefined,
      "alternate-"
    );
    let alternateIdentitySnapshot;
    let alternateRolloverDomains;
    const alternateTransitionIdentity = await runBoundary(
      "alternate-offseason-rollover",
      async () => {
        const alternateTransition = alternateSeason.transition;
        assert.ok(alternateTransition);
        const archivedAnalytics = (
          await invokeApi(session.page, "getGameAnalytics", {
            contractVersion: 1,
            requestId: requestId("watch-archived-analytics"),
            gameId: alternateWatchFinal.gameId,
            seasonId: alternateWatchAnalytics.game.seasonId,
            playByPlayOffset: 0,
            playByPlayLimit: 100
          })
        ).analytics;
        assert.deepEqual(archivedAnalytics, alternateWatchAnalytics);
        assert.equal(
          archivedAnalytics.game.seasonId,
          alternateWatchAnalytics.game.seasonId
        );
        assert.notEqual(
          archivedAnalytics.game.seasonId,
          alternateTransition.nextSeasonId
        );
        const identity = await loadAuthoritativeIdentity(
          session.page,
          alternateProgramId
        );
        alternateRolloverDomains = await loadManagementDomainSnapshot(
          session.page,
          alternateProgramId
        );
        alternateIdentitySnapshot = identity;
        return {
          ...alternateTransition,
          ...assertYearTwoIdentity(
            identity,
            alternateTransition,
            alternateProgramId
          ),
          archivedAnalyticsDigest: identityDigest(archivedAnalytics),
          exactPriorSeasonAnalytics: true,
          managementDomains: alternateRolloverDomains,
          controlledGamesCompleted: alternateSeason.gameResults.length,
          phases: alternateSeason.phases,
          screenshot: await screenshot(
            session.page,
            "alternate-year-two-identity"
          )
        };
      }
    );

    recordSessionOutput("before-alternate-year-two-relaunch");
    await stopPackagedApp(session);
    session = await launchPackagedApp(alternateProfilePath);
    await runBoundary("alternate-year-two-reload", async () => {
      await waitForPackagedSave(session.page, alternateProgramId);
      const reloadedIdentity = await loadAuthoritativeIdentity(
        session.page,
        alternateProgramId
      );
      const reloaded = assertYearTwoIdentity(
        reloadedIdentity,
        alternateSeason.transition,
        alternateProgramId
      );
      assert.equal(reloaded.digest, alternateTransitionIdentity.digest);
      assert.deepEqual(reloadedIdentity, alternateIdentitySnapshot);
      const reloadedArchivedAnalytics = (
        await invokeApi(session.page, "getGameAnalytics", {
          contractVersion: 1,
          requestId: requestId("watch-archived-reload-analytics"),
          gameId: alternateWatchFinal.gameId,
          seasonId: alternateWatchAnalytics.game.seasonId,
          playByPlayOffset: 0,
          playByPlayLimit: 100
        })
      ).analytics;
      assert.deepEqual(reloadedArchivedAnalytics, alternateWatchAnalytics);
      assert.equal(
        await session.page.locator(".dynasty-program-picker").count(),
        0
      );
      const managementDomains = await loadManagementDomainSnapshot(
        session.page,
        alternateProgramId
      );
      assert.ok(alternateRolloverDomains);
      assertExactManagementDomainPersistence(
        alternateRolloverDomains,
        managementDomains
      );
      return {
        ...reloaded,
        archivedAnalyticsDigest: identityDigest(reloadedArchivedAnalytics),
        exactPriorSeasonAnalytics: true,
        exactRestartPersistence: true,
        managementDomains,
        screenshot: await screenshot(
          session.page,
          "alternate-year-two-relaunch"
        )
      };
    });

    return { status: "passed" };
  } catch (error) {
    if (error instanceof StoryStop) {
      return { status: "passed", stoppedAfter: error.boundary };
    }
    finalError = error;
    return { status: "failed" };
  } finally {
    if (session !== undefined) {
      recordSessionOutput(
        finalError === undefined
          ? "acceptance-complete"
          : `failure-${currentBoundary ?? "unknown"}`
      );
      await stopPackagedApp(session);
    }
    const recorded = new Set(matrix.map((entry) => entry.id));
    let blocked = finalError !== undefined;
    for (const [id, label] of STORY_BOUNDARIES) {
      if (recorded.has(id)) {
        continue;
      }
      matrix.push({
        id,
        label,
        status: blocked ? "not-reached" : "not-run"
      });
      if (id === currentBoundary) {
        blocked = true;
      }
    }
    const savedDatabases = [];
    for (const [profile, sourceProfilePath, destinationPath] of [
      ["primary", profilePath, SAVE_EVIDENCE_PATH],
      ["alternate", alternateProfilePath, ALTERNATE_SAVE_EVIDENCE_PATH]
    ]) {
      try {
        await copyFile(
          join(sourceProfilePath, "save-data", "cbb-dynasty.sqlite"),
          destinationPath
        );
        savedDatabases.push({
          bytes: (await stat(destinationPath)).size,
          path: destinationPath,
          profile
        });
      } catch {
        // A profile that was not reached has no database artifact to preserve.
      }
    }
    const evidence = {
      status: finalError === undefined ? "passed" : "failed",
      coreGameOnly: CORE_GAME_ONLY,
      stoppedAfter: STOP_AFTER_BOUNDARY ?? null,
      generatedAt: new Date().toISOString(),
      firstBrokenBoundary:
        matrix.find((entry) => entry.status === "failed")?.id ?? null,
      error: finalError === undefined ? undefined : errorRecord(finalError),
      isolatedProfile: true,
      matrix,
      output: outputs,
      package: packageDetails,
      savedDatabase: savedDatabases[0],
      savedDatabases
    };
    await writeFile(EVIDENCE_PATH, `${JSON.stringify(evidence, null, 2)}\n`);
    await rm(temporaryDirectory, { force: true, recursive: true });
    console.log(`Evidence: ${EVIDENCE_PATH}`);
    if (finalError !== undefined) {
      console.error(errorRecord(finalError));
      process.exitCode = 1;
    }
  }
}

await main();
