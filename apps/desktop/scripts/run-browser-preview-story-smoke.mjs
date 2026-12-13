import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DESKTOP_ROOT = resolve(HERE, "..");
const ARTIFACT_DIRECTORY = resolve(DESKTOP_ROOT, "artifacts", "verification");
const EVIDENCE_PATH = join(
  ARTIFACT_DIRECTORY,
  "browser-preview-story-smoke.json"
);
const BASE_URL = new URL(
  process.argv[2] ?? process.env.CBB_PREVIEW_BASE_URL ?? "http://127.0.0.1:5173"
);
const API_URL = new URL("/__cbb-preview-api", BASE_URL);
const REQUEST_TIMEOUT_MILLISECONDS = 60_000;
const RUN_ID =
  `preview-${Date.now().toString(36)}-${process.pid.toString(36)}`.toLowerCase();

const BOUNDARIES = [
  ["preview-reachable", "Browser preview document and API are reachable"],
  ["career-ready", "Existing career loaded or a new career created"],
  ["program-controlled", "A generated program is under coach control"],
  ["summary-loaded", "Controlled dynasty summary loaded"],
  ["dashboard-loaded", "Controlled weekly dashboard loaded"],
  ["league-loaded", "Authoritative league snapshot loaded"],
  ["roster-loaded", "Controlled program roster loaded"],
  ["program-operations-ready", "Institution operations projection loaded"],
  ["recruiting-ready", "Recruiting domain loaded or initialized"],
  ["economy-ready", "Economy domain loaded or initialized"],
  ["development-ready", "Development domain loaded or initialized"],
  ["careers-ready", "Careers domain loaded or initialized"]
];

const NON_DESTRUCTIVE_METHODS = new Set([
  "configureDynastyControl",
  "createDynasty",
  "getProgramRoster",
  "initializeCareers",
  "initializeDevelopment",
  "initializeEconomy",
  "initializeRecruiting",
  "listPrograms",
  "loadCareers",
  "loadDevelopment",
  "loadDynastySummary",
  "loadEconomy",
  "loadLeagueSnapshot",
  "loadPostseasonHistory",
  "loadPlayerSeasonStatistics",
  "loadOrchestration",
  "loadPrograms",
  "loadRecruitingBoard",
  "loadWeekDashboard"
]);

class PreviewBoundaryError extends Error {
  constructor(message, detail) {
    super(message);
    this.name = "PreviewBoundaryError";
    this.detail = detail;
  }
}

function requestId(scope) {
  return `${RUN_ID}-${scope}`;
}

function errorRecord(error) {
  return error instanceof Error
    ? {
        name: error.name,
        message: error.message,
        stack: error.stack,
        ...("code" in error ? { code: error.code } : {}),
        ...("detail" in error ? { detail: error.detail } : {})
      }
    : { message: String(error) };
}

function boundaryCode(error) {
  return error instanceof Error && "code" in error
    ? String(error.code)
    : undefined;
}

async function invoke(method, request) {
  assert.ok(
    NON_DESTRUCTIVE_METHODS.has(method),
    `Preview smoke attempted an unapproved method: ${method}`
  );
  const response = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ method, request }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MILLISECONDS)
  });
  let body;
  try {
    body = await response.json();
  } catch (error) {
    throw new PreviewBoundaryError(
      `Preview API ${method} returned non-JSON (${response.status})`,
      { cause: errorRecord(error), status: response.status }
    );
  }
  if (!response.ok || body?.ok !== true) {
    const error = new PreviewBoundaryError(
      body?.error?.message ??
        `Preview API ${method} rejected with HTTP ${response.status}`,
      { method, response: body, status: response.status }
    );
    Object.assign(error, {
      code: body?.error?.code ?? "preview-api-failure"
    });
    throw error;
  }
  return body.result;
}

async function loadOrInitialize({
  loadMethod,
  initializeMethod,
  initializeRequest,
  requireView,
  viewName
}) {
  try {
    const loaded = await invoke(loadMethod, {
      contractVersion: 1,
      requestId: requestId(`${viewName}-load`)
    });
    const view = requireView(loaded);
    return { action: "loaded", result: loaded, view };
  } catch (error) {
    if (boundaryCode(error) !== "not-found") {
      throw error;
    }
  }

  try {
    const initialized = await invoke(initializeMethod, {
      contractVersion: 1,
      requestId: requestId(`${viewName}-initialize`),
      ...initializeRequest
    });
    const view = requireView(initialized);
    return { action: "initialized", result: initialized, view };
  } catch (error) {
    if (boundaryCode(error) !== "conflict") {
      throw error;
    }
    const loaded = await invoke(loadMethod, {
      contractVersion: 1,
      requestId: requestId(`${viewName}-conflict-load`)
    });
    const view = requireView(loaded);
    return { action: "loaded-after-conflict", result: loaded, view };
  }
}

async function ensureCareer() {
  try {
    const loaded = await invoke("loadDynastySummary", {
      contractVersion: 1,
      requestId: requestId("career-load")
    });
    assert.ok(loaded?.summary);
    return { action: "loaded", summary: loaded.summary };
  } catch (error) {
    if (boundaryCode(error) !== "not-found") {
      throw error;
    }
  }

  const created = await invoke("createDynasty", {
    contractVersion: 1,
    requestId: requestId("career-create"),
    mode: "coach",
    seed: "8675309",
    rules: { preset: "coastline-v1", startSeason: 2026 }
  });
  assert.ok(created?.summary);
  return { action: "created", summary: created.summary };
}

async function ensureControlledProgram(summary) {
  if (summary.control?.configured === true && summary.control.programId) {
    return {
      action: "existing",
      programId: summary.control.programId,
      summary
    };
  }

  const listed = await invoke("listPrograms", {
    contractVersion: 1,
    requestId: requestId("program-list")
  });
  assert.ok(Array.isArray(listed?.programs));
  assert.ok(listed.programs.length >= 2);
  const programId = listed.programs[0].id;
  const configured = await invoke("configureDynastyControl", {
    contractVersion: 1,
    requestId: requestId("program-control"),
    mode: "coach",
    programId
  });
  assert.equal(configured?.summary?.control?.programId, programId);
  return { action: "configured", programId, summary: configured.summary };
}

function requireProperty(result, property) {
  const view = result?.[property];
  if (view === undefined) {
    throw new PreviewBoundaryError(
      `Preview result omitted required ${property} view`,
      { property, result }
    );
  }
  return view;
}

async function main() {
  assert.ok(
    BASE_URL.protocol === "http:" || BASE_URL.protocol === "https:",
    "Preview base URL must use HTTP or HTTPS"
  );
  await mkdir(ARTIFACT_DIRECTORY, { recursive: true });
  const matrix = [];
  let currentBoundary;

  const runBoundary = async (id, operation) => {
    currentBoundary = id;
    try {
      const details = await operation();
      matrix.push({
        id,
        label: BOUNDARIES.find(([candidate]) => candidate === id)?.[1] ?? id,
        status: "passed",
        details
      });
      console.log(`PASS ${id}`);
      return details;
    } catch (error) {
      matrix.push({
        id,
        label: BOUNDARIES.find(([candidate]) => candidate === id)?.[1] ?? id,
        status: "failed",
        details: { error: errorRecord(error) }
      });
      throw error;
    }
  };

  let finalError;
  try {
    await runBoundary("preview-reachable", async () => {
      const response = await fetch(BASE_URL, {
        headers: { Accept: "text/html" },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MILLISECONDS)
      });
      const html = await response.text();
      assert.equal(response.ok, true);
      assert.match(html, /<html[\s>]/i);
      return {
        apiUrl: API_URL.href,
        baseUrl: BASE_URL.href,
        contentType: response.headers.get("content-type"),
        status: response.status
      };
    });

    const career = await runBoundary("career-ready", async () => {
      const ready = await ensureCareer();
      return {
        action: ready.action,
        day: ready.summary.day,
        phase: ready.summary.phase,
        programCount: ready.summary.programCount,
        saveId: ready.summary.saveId,
        seasonYear: ready.summary.seasonYear,
        summary: ready.summary
      };
    });

    const control = await runBoundary("program-controlled", async () => {
      const controlled = await ensureControlledProgram(career.summary);
      return {
        action: controlled.action,
        mode: controlled.summary.control.mode,
        programId: controlled.programId,
        summary: controlled.summary
      };
    });
    const programId = control.programId;

    const summary = await runBoundary("summary-loaded", async () => {
      const loaded = await invoke("loadDynastySummary", {
        contractVersion: 1,
        requestId: requestId("summary")
      });
      assert.equal(loaded.summary.control.configured, true);
      assert.equal(loaded.summary.control.programId, programId);
      return {
        authoritativeDigest: loaded.summary.authoritativeDigest,
        day: loaded.summary.day,
        phase: loaded.summary.phase,
        programId,
        seasonYear: loaded.summary.seasonYear
      };
    });

    await runBoundary("dashboard-loaded", async () => {
      const loaded = await invoke("loadWeekDashboard", {
        contractVersion: 1,
        requestId: requestId("dashboard"),
        programId
      });
      assert.equal(loaded.dashboard.program.id, programId);
      assert.equal(
        loaded.dashboard.summary.authoritativeDigest,
        summary.authoritativeDigest
      );
      return {
        losses: loaded.dashboard.losses,
        nextGameId: loaded.dashboard.nextGame?.gameId,
        programName: loaded.dashboard.program.displayName,
        upcomingGames: loaded.dashboard.upcomingGames.length,
        wins: loaded.dashboard.wins
      };
    });

    await runBoundary("league-loaded", async () => {
      const loaded = await invoke("loadLeagueSnapshot", {
        contractVersion: 1,
        requestId: requestId("league")
      });
      assert.ok(loaded.league.conferences.length > 0);
      assert.equal(loaded.league.polls.media.length, 25);
      return {
        asOfDay: loaded.league.asOfDay,
        conferences: loaded.league.conferences.length,
        rankedPrograms: loaded.league.polls.media.length
      };
    });

    const roster = await runBoundary("roster-loaded", async () => {
      const loaded = await invoke("getProgramRoster", {
        contractVersion: 1,
        requestId: requestId("roster"),
        programId
      });
      assert.equal(loaded.roster.program.id, programId);
      assert.ok(loaded.roster.players.length >= 13);
      return {
        playerCount: loaded.roster.players.length,
        programId,
        rotationAssignments: loaded.roster.assignments.length
      };
    });

    await runBoundary("program-operations-ready", async () => {
      const loaded = await invoke("loadPrograms", {
        contractVersion: 1,
        requestId: requestId("program-operations")
      });
      const view = requireProperty(loaded, "programs");
      assert.equal(view.controlledProgram.id, programId);
      assert.ok(view.revision >= 0);
      assert.ok(view.checkpointSequence >= 0);
      return {
        checkpointSequence: view.checkpointSequence,
        controlledCoachId: view.controlledCoach?.id,
        facilityCount: Object.keys(view.controlledProgram.facilities).length,
        programId,
        revision: view.revision
      };
    });

    const recruiting = await runBoundary("recruiting-ready", async () => {
      const ready = await loadOrInitialize({
        loadMethod: "loadRecruitingBoard",
        initializeMethod: "initializeRecruiting",
        initializeRequest: { programId, checkpointAction: "continue" },
        requireView: (result) => requireProperty(result, "board"),
        viewName: "recruiting"
      });
      assert.equal(ready.view.program.id, programId);
      return {
        action: ready.action,
        checkpointDigest: ready.view.checkpointDigest,
        prospectCount: ready.view.prospects.length,
        revision: ready.view.revision
      };
    });

    const economy = await runBoundary("economy-ready", async () => {
      const ready = await loadOrInitialize({
        loadMethod: "loadEconomy",
        initializeMethod: "initializeEconomy",
        initializeRequest: {
          programId,
          expectedCheckpointDigest: recruiting.checkpointDigest,
          checkpointAction: "continue"
        },
        requireView: (result) => requireProperty(result, "economy"),
        viewName: "economy"
      });
      assert.equal(ready.view.programId, programId);
      return {
        action: ready.action,
        checkpointDigest: ready.view.checkpointDigest,
        revision: ready.view.revision
      };
    });

    await runBoundary("development-ready", async () => {
      const ready = await loadOrInitialize({
        loadMethod: "loadDevelopment",
        initializeMethod: "initializeDevelopment",
        initializeRequest: {
          programId,
          expectedCheckpointDigest: economy.checkpointDigest,
          checkpointAction: "continue"
        },
        requireView: (result) => requireProperty(result, "development"),
        viewName: "development"
      });
      assert.equal(ready.view.programId, programId);
      return {
        action: ready.action,
        checkpointSequence: ready.view.checkpointSequence,
        playerCount: ready.view.players.length,
        revision: ready.view.revision
      };
    });

    await runBoundary("careers-ready", async () => {
      const orchestration = await invoke("loadOrchestration", {
        contractVersion: 1,
        requestId: requestId("careers-orchestration")
      });
      const ready = await loadOrInitialize({
        loadMethod: "loadCareers",
        initializeMethod: "initializeCareers",
        initializeRequest: {
          programId,
          authorityMode: control.mode === "coach" ? "coach-career" : "program",
          expectedCheckpointDigest: orchestration.boundary.checkpointDigest,
          checkpointAction: "continue"
        },
        requireView: (result) => requireProperty(result, "careers"),
        viewName: "careers"
      });
      assert.equal(ready.view.index.controlledProgramId, programId);
      return {
        action: ready.action,
        checkpointSequence: ready.view.checkpointSequence,
        playerCount: roster.playerCount
      };
    });
  } catch (error) {
    finalError = error;
  }

  const completedIds = new Set(matrix.map((entry) => entry.id));
  for (const [id, label] of BOUNDARIES) {
    if (!completedIds.has(id)) {
      matrix.push({ id, label, status: "not-reached" });
    }
  }
  const evidence = {
    apiUrl: API_URL.href,
    baseUrl: BASE_URL.href,
    completedAt: new Date().toISOString(),
    failedBoundary: finalError === undefined ? undefined : currentBoundary,
    matrix,
    mutability:
      "No reset, restore, calendar advance, game simulation, or other destructive endpoint is permitted by this smoke.",
    runId: RUN_ID,
    status: finalError === undefined ? "passed" : "failed"
  };
  await writeFile(EVIDENCE_PATH, `${JSON.stringify(evidence, null, 2)}\n`);

  if (finalError !== undefined) {
    console.error(`FAILED ${currentBoundary}: ${finalError.message}`);
    console.error(`Evidence: ${EVIDENCE_PATH}`);
    process.exitCode = 1;
    return;
  }
  console.log(`PASS browser preview story (${BASE_URL.href})`);
  console.log(`Evidence: ${EVIDENCE_PATH}`);
}

await main();
