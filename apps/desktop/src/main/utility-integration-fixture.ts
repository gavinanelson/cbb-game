import {
  CONTRACT_VERSION,
  type LiveGameEventView,
  type LiveGameSessionView,
  type RotationAssignmentInput,
  type SimulateGameBatchRequest,
  type SimulateGameRequest,
  type SimulationProgress
} from "@cbb/contracts";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { app } from "electron";

import { SimulationBoundaryError } from "./operation-client.js";
import { CareersClient } from "./careers-client.js";
import { DynastyClient } from "./dynasty-client.js";
import { EditorPackClient } from "./editor-pack-client.js";
import { DevelopmentClient } from "./development-client.js";
import { EconomyClient } from "./economy-client.js";
import { LiveGameClient } from "./live-game-client.js";
import { RecruitingClient } from "./recruiting-client.js";
import { SaveBackupClient } from "./save-backup-client.js";
import { SimulationClient } from "./simulation-client.js";
import { assertUtilityIntegrationControlAllowed } from "./utility-integration-guard.js";
import { UtilityProcessManager } from "./utility-process-manager.js";

const SCENARIO_TIMEOUT_MILLISECONDS = 30_000;
let activeScenario = "initialization";

function requiredAbsolutePath(name: string): string {
  const value = process.env[name];
  if (value === undefined || !isAbsolute(value)) {
    throw new Error(`${name} must be an absolute path`);
  }
  return value;
}

function gameRequest(
  scope: string,
  index: number,
  scheduledPossessions = 72
): SimulateGameRequest {
  const suffix = String(index).padStart(2, "0");
  return {
    contractVersion: CONTRACT_VERSION,
    requestId: `utility-${scope}-request-${suffix}`,
    saveSeed: String(8_675_309 + index),
    game: {
      gameId: `utility-${scope}-game-${suffix}`,
      seasonId: "2026",
      scheduledPossessions,
      home: {
        id: "north-harbor",
        name: "North Harbor",
        strength: 88
      },
      away: {
        id: "redwood-state",
        name: "Redwood State",
        strength: 86
      }
    }
  };
}

function batchRequest(
  scope: string,
  gameCount: number,
  scheduledPossessions = 72
): SimulateGameBatchRequest {
  return {
    contractVersion: CONTRACT_VERSION,
    requestId: `utility-${scope}-batch`,
    games: Array.from({ length: gameCount }, (_, index) =>
      gameRequest(scope, index + 1, scheduledPossessions)
    )
  };
}

async function withTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${label} exceeded the integration timeout`)),
      SCENARIO_TIMEOUT_MILLISECONDS
    );
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

async function expectedBoundaryError(
  promise: Promise<unknown>,
  expectedCode: SimulationBoundaryError["code"],
  label: string
): Promise<SimulationBoundaryError> {
  try {
    await withTimeout(promise, label);
  } catch (error) {
    assert.ok(
      error instanceof SimulationBoundaryError,
      `${label} did not reject with a SimulationBoundaryError`
    );
    assert.equal(error.code, expectedCode);
    return error;
  }
  throw new Error(`${label} unexpectedly completed`);
}

function persistedRequestIds(
  databasePath: string,
  requestPrefix: string
): string[] {
  const database = new DatabaseSync(databasePath);
  try {
    return database
      .prepare(
        "SELECT request_id FROM game_results WHERE request_id LIKE ? ORDER BY request_id"
      )
      .all(`${requestPrefix}%`)
      .map((row) => String(row.request_id));
  } finally {
    database.close();
  }
}

function databaseSummary(databasePath: string): {
  journalMode: string;
  persistedGames: number;
  schemaVersion: number;
} {
  const database = new DatabaseSync(databasePath);
  try {
    const journalRow = database.prepare("PRAGMA journal_mode").get();
    const countRow = database
      .prepare("SELECT COUNT(*) AS count FROM game_results")
      .get();
    const schemaRow = database.prepare("PRAGMA user_version").get();
    assert.ok(journalRow);
    assert.ok(countRow);
    assert.ok(schemaRow);
    return {
      journalMode: String(journalRow.journal_mode),
      persistedGames: Number(countRow.count),
      schemaVersion: Number(schemaRow.user_version)
    };
  } finally {
    database.close();
  }
}

async function corruptOwnedBackup(
  applicationRoot: string,
  backupId: string
): Promise<void> {
  const backupDirectory = join(applicationRoot, "backups");
  const catalog = JSON.parse(
    await readFile(join(backupDirectory, "backup-catalog.json"), "utf8")
  ) as {
    entries?: Array<{ sequence?: number; file_name?: string }>;
  };
  const record = catalog.entries?.find(
    (entry) => String(entry.sequence) === backupId
  );
  assert.ok(record);
  const fileName = record.file_name;
  if (typeof fileName !== "string") {
    throw new Error("Backup catalog record omitted its managed file name");
  }
  assert.ok(!fileName.includes("/") && !fileName.includes("\\"));
  await writeFile(join(backupDirectory, fileName), "corrupt", "utf8");
}

function progressEvidence(progress: SimulationProgress[]): {
  checkpoints: number[];
  count: number;
  phases: string[];
} {
  return {
    checkpoints: progress.flatMap((update) =>
      update.checkpoint === undefined ? [] : [update.checkpoint]
    ),
    count: progress.length,
    phases: [...new Set(progress.map((update) => update.phase))]
  };
}

function assertNoCareersHiddenTruth(payload: unknown): void {
  const forbiddenKeys = new Set([
    "transfer_risk_inputs",
    "transferRiskInputs",
    "exact_internal_risk",
    "exactInternalRisk",
    "seed",
    "authoritativeDigest",
    "initialAuthorityDigest",
    "sourceWorldDigest",
    "sourceSeasonDigest",
    "playerDigest",
    "checkpointDigest",
    "payloadHash",
    "payloadJson",
    "requestHash",
    "input",
    "weight",
    "contribution"
  ]);
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (value === null || typeof value !== "object") return;
    for (const [key, nested] of Object.entries(value)) {
      assert.equal(
        forbiddenKeys.has(key),
        false,
        `serialized Careers renderer payload exposed ${key}`
      );
      visit(nested);
    }
  };
  visit(JSON.parse(JSON.stringify(payload)));
}

async function advanceToDueGame(
  dynastyClient: DynastyClient,
  programId: string,
  scope: string
): Promise<string> {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const result = await withTimeout(
      dynastyClient.advanceCalendar({
        contractVersion: CONTRACT_VERSION,
        requestId: `${scope}-calendar-${String(attempt).padStart(2, "0")}`,
        programId
      }),
      `${scope} calendar advance`
    );
    if (
      result.blockedByGameId !== undefined &&
      result.dashboard.advanceBlockedByGameId === result.blockedByGameId
    ) {
      return result.blockedByGameId;
    }
  }
  throw new Error(`${scope} did not reach a scheduled game`);
}

async function advanceLiveCoachToHalftime(
  client: LiveGameClient,
  initial: LiveGameSessionView
): Promise<{
  events: LiveGameEventView[];
  session: LiveGameSessionView;
}> {
  const events: LiveGameEventView[] = [];
  let session = initial;
  for (let attempt = 0; attempt < 500; attempt += 1) {
    const advanced = await withTimeout(
      client.advanceSession({
        contractVersion: CONTRACT_VERSION,
        requestId: `live-halftime-advance-${String(attempt).padStart(3, "0")}`,
        sessionId: session.sessionId,
        expectedSnapshotDigest: session.snapshotDigest,
        checkpointBatches: 1
      }),
      "live coach halftime advance"
    );
    session = advanced.session;
    events.push(...advanced.events);
    if (
      session.checkpoint?.kind === "periodBreak" &&
      session.checkpoint.completedPeriod === 1
    ) {
      return { events, session };
    }
    assert.notEqual(session.status, "complete", "game ended before halftime");
  }
  throw new Error("live coach session never reached halftime");
}

async function advanceWatchToComplete(
  client: LiveGameClient,
  initial: LiveGameSessionView
): Promise<LiveGameSessionView> {
  let session = initial;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (session.status === "complete") {
      return session;
    }
    const advanced = await withTimeout(
      client.advanceSession({
        contractVersion: CONTRACT_VERSION,
        requestId: `watch-equivalence-advance-${String(attempt).padStart(3, "0")}`,
        sessionId: session.sessionId,
        expectedSnapshotDigest: session.snapshotDigest,
        checkpointBatches: 16
      }),
      "watch equivalence advance"
    );
    session = advanced.session;
  }
  throw new Error("watch session did not complete");
}

async function runDesktopJourneyScenario(): Promise<Record<string, unknown>> {
  assertUtilityIntegrationControlAllowed({
    enabled: process.env.CBB_UTILITY_PROCESS_INTEGRATION,
    isPackaged: app.isPackaged,
    nodeEnvironment: process.env.NODE_ENV
  });

  const userDataPath = requiredAbsolutePath("CBB_UTILITY_TEST_USER_DATA");
  const databasePath = requiredAbsolutePath("CBB_UTILITY_TEST_DATABASE");
  const utilityHostPath = requiredAbsolutePath("CBB_UTILITY_TEST_HOST");
  app.setPath("userData", userDataPath);
  await app.whenReady();

  const utilityManager = new UtilityProcessManager({ utilityHostPath });
  const dynastyClient = new DynastyClient(databasePath, { utilityManager });
  const liveGameClient = new LiveGameClient(databasePath, { utilityManager });
  let reloadedDynastyClient: DynastyClient | undefined;

  try {
    activeScenario = "journey create dynasty";
    const created = await withTimeout(
      dynastyClient.createDynasty({
        contractVersion: CONTRACT_VERSION,
        requestId: "journey-create-001",
        mode: "program",
        seed: "8675309",
        rules: {
          preset: "coastline-v1",
          startSeason: 2026
        }
      }),
      "journey create dynasty"
    );
    const programId = created.summary.defaultProgramId;

    activeScenario = "journey initial dashboard and roster load";
    const [initialSummary, initialDashboard, initialRoster, initialLeague] =
      await Promise.all([
        dynastyClient.loadSummary({
          contractVersion: CONTRACT_VERSION,
          requestId: "journey-summary-initial-001"
        }),
        dynastyClient.loadWeekDashboard({
          contractVersion: CONTRACT_VERSION,
          requestId: "journey-dashboard-initial-001",
          programId
        }),
        dynastyClient.getProgramRoster({
          contractVersion: CONTRACT_VERSION,
          requestId: "journey-roster-initial-001",
          programId
        }),
        dynastyClient.loadLeagueSnapshot({
          contractVersion: CONTRACT_VERSION,
          requestId: "journey-league-initial-001"
        })
      ]);
    assert.equal(
      initialSummary.summary.authoritativeDigest,
      created.summary.authoritativeDigest
    );
    assert.equal(initialDashboard.dashboard.program.id, programId);
    assert.equal(initialRoster.roster.program.id, programId);
    assert.equal(
      initialLeague.league.summary.seasonRevision,
      initialSummary.summary.seasonRevision
    );
    assert.equal(initialLeague.league.polls.media.length, 25);
    assert.equal(initialLeague.league.polls.coaches.length, 25);
    assert.equal(initialLeague.league.polls.analytics.length, 25);
    assert.equal(initialLeague.league.polls.tournamentResume.length, 25);

    activeScenario = "journey advance to controlled game";
    const dueGameId = await advanceToDueGame(
      dynastyClient,
      programId,
      "journey"
    );
    const dueDashboard = await withTimeout(
      dynastyClient.loadWeekDashboard({
        contractVersion: CONTRACT_VERSION,
        requestId: "journey-dashboard-due-001",
        programId
      }),
      "journey due-game dashboard"
    );
    assert.equal(dueDashboard.dashboard.advanceBlockedByGameId, dueGameId);
    assert.equal(dueDashboard.dashboard.nextGame?.gameId, dueGameId);
    const recordBefore =
      dueDashboard.dashboard.wins + dueDashboard.dashboard.losses;

    activeScenario = "journey instant simulation";
    const instant = await withTimeout(
      liveGameClient.startSession({
        contractVersion: CONTRACT_VERSION,
        requestId: "journey-instant-start-001",
        programId,
        gameId: dueGameId,
        mode: "instant"
      }),
      "journey instant simulation"
    );
    assert.equal(instant.session.game.gameId, dueGameId);
    assert.equal(instant.session.mode, "instant");
    assert.equal(instant.session.status, "complete");
    assert.equal(instant.session.persisted, false);
    assert.match(instant.session.finalGameDigest ?? "", /^[0-9a-f]{64}$/);

    activeScenario = "journey finish and persist instant simulation";
    const finished = await withTimeout(
      liveGameClient.finishSession({
        contractVersion: CONTRACT_VERSION,
        requestId: "journey-instant-finish-001",
        sessionId: instant.session.sessionId,
        expectedSnapshotDigest: instant.session.snapshotDigest
      }),
      "journey finish instant simulation"
    );
    assert.equal(finished.session.persisted, true);
    assert.equal(finished.session.game.gameId, dueGameId);
    assert.equal(finished.analytics.game.gameId, dueGameId);
    assert.equal(
      finished.analytics.gameDigest,
      instant.session.finalGameDigest
    );
    await withTimeout(
      liveGameClient.closeSession({
        contractVersion: CONTRACT_VERSION,
        requestId: "journey-instant-close-001",
        sessionId: finished.session.sessionId,
        expectedSnapshotDigest: finished.session.snapshotDigest,
        disposition: "close"
      }),
      "journey close persisted instant session"
    );

    activeScenario = "journey reconstruct client and reload";
    dynastyClient.dispose();
    reloadedDynastyClient = new DynastyClient(databasePath, { utilityManager });
    const [reloadedSummary, reloadedDashboard, reloadedRoster, reloadedLeague] =
      await Promise.all([
        reloadedDynastyClient.loadSummary({
          contractVersion: CONTRACT_VERSION,
          requestId: "journey-summary-reload-001"
        }),
        reloadedDynastyClient.loadWeekDashboard({
          contractVersion: CONTRACT_VERSION,
          requestId: "journey-dashboard-reload-001",
          programId
        }),
        reloadedDynastyClient.getProgramRoster({
          contractVersion: CONTRACT_VERSION,
          requestId: "journey-roster-reload-001",
          programId
        }),
        reloadedDynastyClient.loadLeagueSnapshot({
          contractVersion: CONTRACT_VERSION,
          requestId: "journey-league-reload-001"
        })
      ]);
    const persistedGame = reloadedDashboard.dashboard.recentGames.find(
      (game) => game.gameId === dueGameId
    );
    assert.equal(persistedGame?.status, "final");
    assert.equal(
      reloadedDashboard.dashboard.wins + reloadedDashboard.dashboard.losses,
      recordBefore + 1
    );
    assert.notEqual(
      reloadedDashboard.dashboard.advanceBlockedByGameId,
      dueGameId
    );
    assert.equal(
      reloadedSummary.summary.seasonRevision,
      finished.analytics.persistedSeasonRevision
    );
    assert.equal(reloadedRoster.roster.program.id, programId);
    assert.equal(
      reloadedLeague.league.summary.seasonRevision,
      reloadedSummary.summary.seasonRevision
    );
    assert.equal(
      reloadedLeague.league.asOfDay,
      reloadedDashboard.dashboard.summary.day
    );
    const reloadedStanding = reloadedLeague.league.conferences
      .flatMap((conference) => conference.entries)
      .find((entry) => entry.programId === programId);
    assert.ok(reloadedStanding);
    assert.equal(reloadedStanding.wins, reloadedDashboard.dashboard.wins);
    assert.equal(reloadedStanding.losses, reloadedDashboard.dashboard.losses);
    assert.equal(
      reloadedRoster.roster.players.length,
      initialRoster.roster.players.length
    );

    const utilityProcessId = utilityManager.processId();
    assert.equal(typeof utilityProcessId, "number");
    reloadedDynastyClient.dispose();
    reloadedDynastyClient = undefined;
    liveGameClient.dispose();
    utilityManager.dispose();
    assert.equal(utilityManager.processId(), undefined);

    return {
      scenarios: {
        desktopJourney: {
          createdSaveId: created.summary.saveId,
          dashboardReloadFinal: persistedGame?.status === "final",
          dueGameId,
          finalOpponentScore: persistedGame?.opponentScore,
          finalTeamScore: persistedGame?.teamScore,
          instantDigest: instant.session.finalGameDigest,
          instantPersisted: finished.session.persisted,
          leagueAsOfDay: reloadedLeague.league.asOfDay,
          leagueConferenceCount: reloadedLeague.league.conferences.length,
          programId,
          recordAfter:
            reloadedDashboard.dashboard.wins +
            reloadedDashboard.dashboard.losses,
          recordBefore,
          reloadedRosterPlayers: reloadedRoster.roster.players.length,
          seasonRevision: reloadedSummary.summary.seasonRevision,
          utilityDisposed: utilityManager.processId() === undefined,
          utilityProcessId
        }
      },
      scope: "desktop-journey",
      status: "passed"
    };
  } finally {
    reloadedDynastyClient?.dispose();
    dynastyClient.dispose();
    liveGameClient.dispose();
    utilityManager.dispose();
  }
}

async function runFirstRunBoundaryScenario(): Promise<Record<string, unknown>> {
  assertUtilityIntegrationControlAllowed({
    enabled: process.env.CBB_UTILITY_PROCESS_INTEGRATION,
    isPackaged: app.isPackaged,
    nodeEnvironment: process.env.NODE_ENV
  });

  const userDataPath = requiredAbsolutePath("CBB_UTILITY_TEST_USER_DATA");
  const databasePath = requiredAbsolutePath("CBB_UTILITY_TEST_DATABASE");
  const utilityHostPath = requiredAbsolutePath("CBB_UTILITY_TEST_HOST");
  app.setPath("userData", userDataPath);
  await app.whenReady();

  const utilityManager = new UtilityProcessManager({ utilityHostPath });
  const dynastyClient = new DynastyClient(databasePath, { utilityManager });
  try {
    activeScenario = "first-run boundary create without program";
    const created = await withTimeout(
      dynastyClient.createDynasty({
        contractVersion: CONTRACT_VERSION,
        requestId: "first-run-boundary-create",
        mode: "coach",
        seed: "8675309",
        rules: {
          preset: "coastline-v1",
          startSeason: 2026
        }
      }),
      activeScenario
    );
    assert.equal(created.summary.control.configured, false);

    activeScenario = "first-run boundary summary";
    const summary = await withTimeout(
      dynastyClient.loadSummary({
        contractVersion: CONTRACT_VERSION,
        requestId: "first-run-boundary-summary"
      }),
      activeScenario
    );
    assert.equal(summary.summary.control.configured, false);

    activeScenario = "first-run boundary programs";
    const programs = await withTimeout(
      dynastyClient.listPrograms({
        contractVersion: CONTRACT_VERSION,
        requestId: "first-run-boundary-programs"
      }),
      activeScenario
    );
    assert.equal(programs.programs.length, 364);

    return {
      scenarios: {
        firstRunBoundary: {
          createdControlConfigured: created.summary.control.configured,
          loadedControlConfigured: summary.summary.control.configured,
          programCount: programs.programs.length,
          saveId: summary.summary.saveId,
          utilityProcessId: utilityManager.processId()
        }
      },
      scope: "first-run-boundary",
      status: "passed"
    };
  } finally {
    dynastyClient.dispose();
    utilityManager.dispose();
  }
}

async function runScenarios(): Promise<Record<string, unknown>> {
  assertUtilityIntegrationControlAllowed({
    enabled: process.env.CBB_UTILITY_PROCESS_INTEGRATION,
    isPackaged: app.isPackaged,
    nodeEnvironment: process.env.NODE_ENV
  });

  const userDataPath = requiredAbsolutePath("CBB_UTILITY_TEST_USER_DATA");
  const databasePath = requiredAbsolutePath("CBB_UTILITY_TEST_DATABASE");
  const utilityHostPath = requiredAbsolutePath("CBB_UTILITY_TEST_HOST");
  app.setPath("userData", userDataPath);
  await app.whenReady();

  const applicationRoot = dirname(databasePath);
  const utilityManager = new UtilityProcessManager({ utilityHostPath });
  const client = new SimulationClient(databasePath, { utilityManager });
  const dynastyClient = new DynastyClient(databasePath, { utilityManager });
  const editorPackClient = new EditorPackClient(databasePath, {
    utilityManager
  });
  const liveGameClient = new LiveGameClient(databasePath, { utilityManager });
  const saveBackupClient = new SaveBackupClient(applicationRoot, databasePath, {
    utilityManager
  });
  const mainProcessId = process.pid;
  let orchestrationEvidence:
    | {
        advancedDigest: string;
        blockerCount: number;
        cancelledUnchanged: boolean;
        reopenedEquivalent: boolean;
      }
    | undefined;
  let recruitingEvidence:
    | {
        deterministicDigest: string;
        economyAgreementPersisted: boolean;
        offerBlockedWithoutMutation: boolean;
        offerCommittedAtomically: boolean;
        prospectCount: number;
        reopenedAfterUtilityRestart: boolean;
        restartedUtilityProcessId: number | undefined;
      }
    | undefined;
  let developmentEvidence:
    | {
        initializedPlayers: number;
        mutationPersisted: boolean;
        reopenedAfterUtilityRestart: boolean;
        revision: number;
      }
    | undefined;
  let careersEvidence:
    | {
        indexRevision: number;
        playerId: string;
        playerProjectionReopenedExactly: boolean;
        riskProjectionReopenedExactly: boolean;
        hiddenTruthExcluded: boolean;
        restartedUtilityProcessId: number | undefined;
      }
    | undefined;
  try {
    activeScenario = "startup recovery scan";
    const startupRecovery = await withTimeout(
      saveBackupClient.scanRecovery({
        contractVersion: CONTRACT_VERSION,
        requestId: "save-recovery-startup-001"
      }),
      "startup recovery scan"
    );
    assert.ok(
      startupRecovery.primaryStatus === "missing" ||
        startupRecovery.primaryStatus === "valid"
    );

    activeScenario = "single simulation";
    const singleProgress: SimulationProgress[] = [];
    const singleRequest = gameRequest("single", 1);
    const singleResult = await withTimeout(
      client.simulateGame(singleRequest, (update) =>
        singleProgress.push(update)
      ),
      "single simulation"
    );
    assert.equal(singleResult.requestId, singleRequest.requestId);
    assert.equal(singleResult.gameId, singleRequest.game.gameId);
    assert.deepEqual(
      persistedRequestIds(databasePath, "utility-single-request-"),
      [singleRequest.requestId]
    );
    const originalUtilityProcessId =
      client.utilityProcessIdForIntegrationTest();
    assert.equal(typeof originalUtilityProcessId, "number");

    activeScenario = "completed batch";
    const completedBatchProgress: SimulationProgress[] = [];
    const completedBatch = batchRequest("complete", 4);
    const completedBatchResult = await withTimeout(
      client.simulateGameBatch(completedBatch, (update) =>
        completedBatchProgress.push(update)
      ),
      "completed batch"
    );
    assert.equal(completedBatchResult.requestId, completedBatch.requestId);
    assert.deepEqual(
      completedBatchResult.results.map((result) => result.requestId),
      completedBatch.games.map((game) => game.requestId)
    );
    assert.equal(
      persistedRequestIds(databasePath, "utility-complete-request-").length,
      completedBatch.games.length
    );

    activeScenario = "cooperative cancellation";
    const cancellationProgress: SimulationProgress[] = [];
    const cancellableBatch = batchRequest("cancel", 64, 240);
    let cancellationAccepted = false;
    const cancellation = client.simulateGameBatch(
      cancellableBatch,
      (update) => {
        cancellationProgress.push(update);
        if (
          !cancellationAccepted &&
          update.phase === "persisting" &&
          update.completed > 0
        ) {
          cancellationAccepted = client.cancel({
            contractVersion: CONTRACT_VERSION,
            requestId: cancellableBatch.requestId
          });
        }
      }
    );
    const cancellationError = await expectedBoundaryError(
      cancellation,
      "cancelled",
      "cooperative cancellation"
    );
    assert.equal(cancellationAccepted, true);
    const checkpointMatch = cancellationError.message.match(
      /checkpoint (\d+) of (\d+)/
    );
    assert.ok(checkpointMatch, "cancellation error omitted its checkpoint");
    const cancelledCheckpoint = Number(checkpointMatch[1]);
    const cancelledTotal = Number(checkpointMatch[2]);
    assert.equal(cancelledTotal, cancellableBatch.games.length);
    assert.ok(cancelledCheckpoint > 0);
    assert.ok(cancelledCheckpoint < cancelledTotal);
    const cancelledPersistedRequestIds = persistedRequestIds(
      databasePath,
      "utility-cancel-request-"
    );
    assert.equal(cancelledPersistedRequestIds.length, cancelledCheckpoint);

    activeScenario = "utility termination";
    const crashProgress: SimulationProgress[] = [];
    const crashBatch = batchRequest("crash", 64, 240);
    let termination: { killed: boolean; pid: number | undefined } | undefined;
    const crashing = client.simulateGameBatch(crashBatch, (update) => {
      crashProgress.push(update);
      if (termination === undefined && update.phase === "queued") {
        termination = client.terminateUtilityForIntegrationTest();
      }
    });
    const crashError = await expectedBoundaryError(
      crashing,
      "utility-exited",
      "utility termination"
    );
    assert.equal(termination?.killed, true);
    assert.equal(termination?.pid, originalUtilityProcessId);
    assert.equal(process.pid, mainProcessId);

    activeScenario = "post-crash restart";
    const restartProgress: SimulationProgress[] = [];
    const restartRequest = gameRequest("restart", 1);
    const restartResult = await withTimeout(
      client.simulateGame(restartRequest, (update) =>
        restartProgress.push(update)
      ),
      "post-crash restart"
    );
    const restartedUtilityProcessId =
      client.utilityProcessIdForIntegrationTest();
    assert.equal(restartResult.requestId, restartRequest.requestId);
    assert.equal(restartResult.gameId, restartRequest.game.gameId);
    assert.equal(typeof restartedUtilityProcessId, "number");
    assert.notEqual(restartedUtilityProcessId, originalUtilityProcessId);
    assert.equal(process.pid, mainProcessId);

    const database = databaseSummary(databasePath);
    assert.equal(database.journalMode.toLowerCase(), "wal");

    activeScenario = "dynasty create";
    const createdDynasty = await withTimeout(
      dynastyClient.createDynasty({
        contractVersion: CONTRACT_VERSION,
        requestId: "dynasty-create-001",
        mode: "program",
        seed: "8675309",
        rules: {
          preset: "coastline-v1",
          startSeason: 2026
        }
      }),
      "dynasty create"
    );
    assert.equal(
      dynastyClient.utilityProcessIdForIntegrationTest(),
      restartedUtilityProcessId
    );
    const programId = createdDynasty.summary.defaultProgramId;

    activeScenario = "editor pack authority";
    const editorPackAuthority = await withTimeout(
      editorPackClient.loadAuthority({
        contractVersion: CONTRACT_VERSION,
        requestId: "editor-pack-authority-001"
      }),
      "editor pack authority"
    );
    assert.equal(editorPackAuthority.authority.revision, 0);
    assert.equal(editorPackAuthority.authority.receiptCount, 0);
    assert.equal(
      editorPackAuthority.authority.currentParentPackId,
      "pck_generateduniverse"
    );
    assert.deepEqual(editorPackAuthority.authority.appliedPackIds, [
      "pck_generateduniverse"
    ]);

    activeScenario = "orchestration checkpoint vertical";
    const orchestrationDatabasePath = join(
      applicationRoot,
      "orchestration-fixture.sqlite"
    );
    const orchestrationClient = new DynastyClient(orchestrationDatabasePath, {
      utilityManager
    });
    await withTimeout(
      orchestrationClient.createDynasty({
        contractVersion: CONTRACT_VERSION,
        requestId: "orchestration-create-001",
        mode: "program",
        seed: "424242",
        rules: {
          preset: "coastline-v1",
          startSeason: 2026
        }
      }),
      "orchestration dynasty create"
    );
    const initializedOrchestration = await withTimeout(
      orchestrationClient.initializeOrchestration({
        contractVersion: CONTRACT_VERSION,
        requestId: "orchestration-initialize-001"
      }),
      "orchestration initialize"
    );
    const cancelledOrchestration = await withTimeout(
      orchestrationClient.advanceOrchestrationWindow({
        contractVersion: CONTRACT_VERSION,
        requestId: "orchestration-cancel-001",
        expectedCheckpointDigest:
          initializedOrchestration.boundary.checkpointDigest,
        days: 7,
        checkpointAction: "cancel"
      }),
      "orchestration cancellation"
    );
    assert.equal(cancelledOrchestration.status, "cancelled");
    assert.deepEqual(
      cancelledOrchestration.boundary,
      initializedOrchestration.boundary
    );
    const advancedOrchestration = await withTimeout(
      orchestrationClient.advanceOrchestrationWindow({
        contractVersion: CONTRACT_VERSION,
        requestId: "orchestration-advance-001",
        expectedCheckpointDigest:
          initializedOrchestration.boundary.checkpointDigest,
        days: 7,
        checkpointAction: "continue"
      }),
      "orchestration advance"
    );
    assert.equal(advancedOrchestration.status, "applied");
    assert.equal(advancedOrchestration.fromDay, 0);
    assert.equal(advancedOrchestration.toDay, 7);
    orchestrationClient.dispose();
    const reopenedOrchestrationClient = new DynastyClient(
      orchestrationDatabasePath,
      { utilityManager }
    );
    const reopenedOrchestration = await withTimeout(
      reopenedOrchestrationClient.loadOrchestration({
        contractVersion: CONTRACT_VERSION,
        requestId: "orchestration-reopen-001"
      }),
      "orchestration reopen"
    );
    reopenedOrchestrationClient.dispose();
    orchestrationEvidence = {
      advancedDigest: advancedOrchestration.boundary.checkpointDigest,
      blockerCount: advancedOrchestration.boundary.blockers.length,
      cancelledUnchanged:
        cancelledOrchestration.boundary.checkpointDigest ===
        initializedOrchestration.boundary.checkpointDigest,
      reopenedEquivalent:
        reopenedOrchestration.boundary.checkpointDigest ===
        advancedOrchestration.boundary.checkpointDigest
    };

    activeScenario = "dynasty load and roster";
    const loadedDynasty = await withTimeout(
      dynastyClient.loadSummary({
        contractVersion: CONTRACT_VERSION,
        requestId: "dynasty-load-001"
      }),
      "dynasty load"
    );
    assert.equal(
      loadedDynasty.summary.authoritativeDigest,
      createdDynasty.summary.authoritativeDigest
    );
    const roster = await withTimeout(
      dynastyClient.getProgramRoster({
        contractVersion: CONTRACT_VERSION,
        requestId: "dynasty-roster-001",
        programId
      }),
      "dynasty roster"
    );

    activeScenario = "live WAL backup";
    const baseBackup = await withTimeout(
      saveBackupClient.create({
        contractVersion: CONTRACT_VERSION,
        requestId: "save-backup-create-base-001"
      }),
      "create live WAL backup"
    );
    assert.equal(
      saveBackupClient.utilityProcessIdForIntegrationTest(),
      restartedUtilityProcessId
    );
    assert.match(baseBackup.backup.authoritativeDigest, /^[0-9a-f]{64}$/);
    const verifiedBaseBackup = await withTimeout(
      saveBackupClient.verify({
        contractVersion: CONTRACT_VERSION,
        requestId: "save-backup-verify-base-001",
        backupId: baseBackup.backup.backupId
      }),
      "verify live WAL backup"
    );
    assert.equal(
      verifiedBaseBackup.backup.fileDigest,
      baseBackup.backup.fileDigest
    );
    const listedBaseBackups = await withTimeout(
      saveBackupClient.list({
        contractVersion: CONTRACT_VERSION,
        requestId: "save-backup-list-base-001"
      }),
      "list live WAL backups"
    );
    assert.ok(
      listedBaseBackups.backups.some(
        (backup) => backup.backupId === baseBackup.backup.backupId
      )
    );

    activeScenario = "post-backup result mutation";
    const backupMutationRequest = gameRequest("backup-mutation", 1);
    await withTimeout(
      client.simulateGame(backupMutationRequest, () => {}),
      "post-backup result mutation"
    );
    assert.deepEqual(
      persistedRequestIds(databasePath, "utility-backup-mutation-request-"),
      [backupMutationRequest.requestId]
    );

    activeScenario = "invalid rotation rollback";
    const validAssignments: RotationAssignmentInput[] =
      roster.roster.assignments.map((assignment) => ({
        playerId: assignment.playerId,
        positionMinutes: assignment.positionMinutes.map((minutes) => ({
          position: minutes.position,
          minutes: minutes.minutes
        }))
      }));
    const invalidAssignments = validAssignments.map((assignment, index) =>
      index === 0 ? { ...assignment, playerId: "ply_00000000" } : assignment
    );
    const invalidRotationError = await expectedBoundaryError(
      dynastyClient.updateProgramRotation({
        contractVersion: CONTRACT_VERSION,
        requestId: "dynasty-rotation-invalid-001",
        programId,
        expectedRevision: roster.roster.basketballRevision,
        assignments: invalidAssignments
      }),
      "validation-failed",
      "invalid rotation rollback"
    );
    const afterInvalid = await dynastyClient.loadSummary({
      contractVersion: CONTRACT_VERSION,
      requestId: "dynasty-load-after-invalid-001"
    });
    assert.equal(
      afterInvalid.summary.authoritativeDigest,
      loadedDynasty.summary.authoritativeDigest
    );
    assert.equal(
      afterInvalid.summary.basketballRevision,
      loadedDynasty.summary.basketballRevision
    );

    activeScenario = "valid rotation save";
    const savedRotation = await withTimeout(
      dynastyClient.updateProgramRotation({
        contractVersion: CONTRACT_VERSION,
        requestId: "dynasty-rotation-valid-001",
        programId,
        expectedRevision: roster.roster.basketballRevision,
        assignments: validAssignments
      }),
      "valid rotation save"
    );
    assert.equal(
      savedRotation.roster.basketballRevision,
      roster.roster.basketballRevision + 1
    );
    assert.notEqual(
      savedRotation.roster.summary.authoritativeDigest,
      loadedDynasty.summary.authoritativeDigest
    );

    activeScenario = "corrupt newest backup fallback";
    const newestBackup = await withTimeout(
      saveBackupClient.create({
        contractVersion: CONTRACT_VERSION,
        requestId: "save-backup-create-newest-001"
      }),
      "create newest backup"
    );
    assert.notEqual(
      newestBackup.backup.authoritativeDigest,
      baseBackup.backup.authoritativeDigest
    );
    await corruptOwnedBackup(applicationRoot, newestBackup.backup.backupId);
    await expectedBoundaryError(
      saveBackupClient.verify({
        contractVersion: CONTRACT_VERSION,
        requestId: "save-backup-verify-corrupt-001",
        backupId: newestBackup.backup.backupId
      }),
      "backup-invalid",
      "verify corrupt newest backup"
    );
    const restorePreview = await withTimeout(
      saveBackupClient.previewRestore({
        contractVersion: CONTRACT_VERSION,
        requestId: "save-backup-preview-base-001",
        backupId: baseBackup.backup.backupId
      }),
      "preview base restore"
    );
    assert.equal(restorePreview.alreadyRestored, false);
    assert.equal(restorePreview.targetExists, true);
    const restoredBackup = await withTimeout(
      saveBackupClient.restoreLatest({
        contractVersion: CONTRACT_VERSION,
        requestId: "save-backup-restore-latest-001"
      }),
      "restore latest valid backup"
    );
    assert.equal(restoredBackup.backup.backupId, baseBackup.backup.backupId);
    assert.equal(
      restoredBackup.authoritativeDigest,
      baseBackup.backup.authoritativeDigest
    );
    assert.deepEqual(
      persistedRequestIds(databasePath, "utility-backup-mutation-request-"),
      []
    );
    const afterBackupRestore = await withTimeout(
      dynastyClient.loadSummary({
        contractVersion: CONTRACT_VERSION,
        requestId: "dynasty-load-after-backup-restore-001"
      }),
      "reopen exact backed-up dynasty"
    );
    assert.equal(
      afterBackupRestore.summary.authoritativeDigest,
      loadedDynasty.summary.authoritativeDigest
    );

    activeScenario = "live game malformed command";
    assert.throws(() =>
      liveGameClient.startSession({
        contractVersion: CONTRACT_VERSION,
        requestId: "live-malformed-start-001",
        programId,
        gameId: "game-malformed",
        mode: "arcade"
      })
    );

    activeScenario = "live coach start and halftime branch";
    const firstLiveGameId = await advanceToDueGame(
      dynastyClient,
      programId,
      "live-first"
    );
    const liveCoach = await withTimeout(
      liveGameClient.startSession({
        contractVersion: CONTRACT_VERSION,
        requestId: "live-coach-start-001",
        programId,
        gameId: firstLiveGameId,
        mode: "liveCoach"
      }),
      "live coach start"
    );
    assert.equal(
      liveGameClient.utilityProcessIdForIntegrationTest(),
      restartedUtilityProcessId
    );
    assert.equal(liveCoach.session.game.gameId, firstLiveGameId);
    await expectedBoundaryError(
      saveBackupClient.restoreLatest({
        contractVersion: CONTRACT_VERSION,
        requestId: "save-backup-restore-while-live-001"
      }),
      "save-open",
      "restore while live session owns save"
    );
    const halftime = await advanceLiveCoachToHalftime(
      liveGameClient,
      liveCoach.session
    );
    const halftimeDigest = halftime.session.snapshotDigest;
    const applied = await withTimeout(
      liveGameClient.applyCommand({
        contractVersion: CONTRACT_VERSION,
        requestId: "live-halftime-command-001",
        sessionId: halftime.session.sessionId,
        expectedSnapshotDigest: halftimeDigest,
        commandId: "halftime-tempo-001",
        command: { kind: "setTempo", pace: "fast" }
      }),
      "live coach halftime command"
    );
    assert.equal(applied.session.commandCount, 1);
    await expectedBoundaryError(
      liveGameClient.applyCommand({
        contractVersion: CONTRACT_VERSION,
        requestId: "live-halftime-command-duplicate-001",
        sessionId: applied.session.sessionId,
        expectedSnapshotDigest: applied.session.snapshotDigest,
        commandId: "halftime-tempo-001",
        command: { kind: "setTempo", pace: "deliberate" }
      }),
      "conflict",
      "duplicate halftime command"
    );
    await expectedBoundaryError(
      liveGameClient.applyCommand({
        contractVersion: CONTRACT_VERSION,
        requestId: "live-halftime-command-late-001",
        sessionId: applied.session.sessionId,
        expectedSnapshotDigest: halftimeDigest,
        commandId: "halftime-tempo-late-001",
        command: { kind: "setTempo", pace: "balanced" }
      }),
      "conflict",
      "late halftime command"
    );
    const controlledLineup =
      applied.session.home.programId === programId
        ? applied.session.home.lineup
        : applied.session.away.lineup;
    const controlledBench = applied.session.players.find(
      (player) => player.programId === programId && !player.onFloor
    );
    assert.ok(controlledBench);
    await expectedBoundaryError(
      liveGameClient.applyCommand({
        contractVersion: CONTRACT_VERSION,
        requestId: "live-halftime-command-invalid-001",
        sessionId: applied.session.sessionId,
        expectedSnapshotDigest: applied.session.snapshotDigest,
        commandId: "halftime-substitution-invalid-001",
        command: {
          kind: "substitute",
          playerOutId: controlledBench.playerId,
          playerInId: controlledLineup[0]!
        }
      }),
      "validation-failed",
      "invalid halftime substitution"
    );
    const finishedLiveCoach = await withTimeout(
      liveGameClient.finishSession({
        contractVersion: CONTRACT_VERSION,
        requestId: "live-coach-finish-001",
        sessionId: applied.session.sessionId,
        expectedSnapshotDigest: applied.session.snapshotDigest
      }),
      "live coach finish"
    );
    assert.equal(finishedLiveCoach.session.persisted, true);
    assert.equal(finishedLiveCoach.analytics.game.gameId, firstLiveGameId);
    assert.deepEqual(
      finishedLiveCoach.analytics.playByPlay
        .slice(0, Math.min(halftime.events.length, 40))
        .map((entry) => entry.eventSequence),
      halftime.events
        .slice(0, Math.min(halftime.events.length, 40))
        .map((event) => event.sequence)
    );
    await liveGameClient.closeSession({
      contractVersion: CONTRACT_VERSION,
      requestId: "live-coach-close-001",
      sessionId: finishedLiveCoach.session.sessionId,
      expectedSnapshotDigest: finishedLiveCoach.session.snapshotDigest,
      disposition: "close"
    });

    activeScenario = "instant and watch equivalence";
    const equivalentGameId = await advanceToDueGame(
      dynastyClient,
      programId,
      "live-equivalent"
    );
    const dueGameDashboard = await withTimeout(
      dynastyClient.loadWeekDashboard({
        contractVersion: CONTRACT_VERSION,
        requestId: "live-instant-dashboard-before-001",
        programId
      }),
      "instant journey dashboard before game"
    );
    assert.equal(
      dueGameDashboard.dashboard.advanceBlockedByGameId,
      equivalentGameId
    );
    assert.equal(dueGameDashboard.dashboard.nextGame?.gameId, equivalentGameId);
    const recordBeforeInstant =
      dueGameDashboard.dashboard.wins + dueGameDashboard.dashboard.losses;
    const watch = await withTimeout(
      liveGameClient.startSession({
        contractVersion: CONTRACT_VERSION,
        requestId: "live-watch-start-001",
        programId,
        gameId: equivalentGameId,
        mode: "watch"
      }),
      "watch equivalence start"
    );
    assert.equal(watch.session.game.gameId, equivalentGameId);
    await expectedBoundaryError(
      liveGameClient.applyCommand({
        contractVersion: CONTRACT_VERSION,
        requestId: "live-watch-command-001",
        sessionId: watch.session.sessionId,
        expectedSnapshotDigest: watch.session.snapshotDigest,
        commandId: "watch-command-001",
        command: { kind: "setTempo", pace: "fast" }
      }),
      "validation-failed",
      "watch tactical command"
    );
    const completedWatch = await advanceWatchToComplete(
      liveGameClient,
      watch.session
    );
    await liveGameClient.closeSession({
      contractVersion: CONTRACT_VERSION,
      requestId: "live-watch-cancel-001",
      sessionId: completedWatch.sessionId,
      expectedSnapshotDigest: completedWatch.snapshotDigest,
      disposition: "cancel"
    });
    const instant = await withTimeout(
      liveGameClient.startSession({
        contractVersion: CONTRACT_VERSION,
        requestId: "live-instant-start-001",
        programId,
        gameId: equivalentGameId,
        mode: "instant"
      }),
      "instant equivalence start"
    );
    assert.equal(instant.session.game.gameId, equivalentGameId);
    assert.equal(instant.session.status, "complete");
    assert.equal(instant.session.persisted, false);
    assert.equal(
      completedWatch.finalGameDigest,
      instant.session.finalGameDigest
    );
    const finishedInstant = await withTimeout(
      liveGameClient.finishSession({
        contractVersion: CONTRACT_VERSION,
        requestId: "live-instant-finish-001",
        sessionId: instant.session.sessionId,
        expectedSnapshotDigest: instant.session.snapshotDigest
      }),
      "instant finish and persist"
    );
    assert.equal(finishedInstant.session.persisted, true);
    assert.equal(finishedInstant.session.game.gameId, equivalentGameId);
    assert.equal(
      finishedInstant.analytics.gameDigest,
      instant.session.finalGameDigest
    );
    await liveGameClient.closeSession({
      contractVersion: CONTRACT_VERSION,
      requestId: "live-instant-close-001",
      sessionId: finishedInstant.session.sessionId,
      expectedSnapshotDigest: finishedInstant.session.snapshotDigest,
      disposition: "close"
    });

    activeScenario = "instant persisted dashboard and roster reload";
    const journeyReloadClient = new DynastyClient(databasePath, {
      utilityManager
    });
    const [journeySummary, journeyDashboard, journeyRoster] = await Promise.all(
      [
        journeyReloadClient.loadSummary({
          contractVersion: CONTRACT_VERSION,
          requestId: "live-instant-summary-reload-001"
        }),
        journeyReloadClient.loadWeekDashboard({
          contractVersion: CONTRACT_VERSION,
          requestId: "live-instant-dashboard-reload-001",
          programId
        }),
        journeyReloadClient.getProgramRoster({
          contractVersion: CONTRACT_VERSION,
          requestId: "live-instant-roster-reload-001",
          programId
        })
      ]
    );
    journeyReloadClient.dispose();
    const persistedRecentGame = journeyDashboard.dashboard.recentGames.find(
      (game) => game.gameId === equivalentGameId
    );
    assert.equal(persistedRecentGame?.status, "final");
    assert.equal(
      journeyDashboard.dashboard.wins + journeyDashboard.dashboard.losses,
      recordBeforeInstant + 1
    );
    assert.notEqual(
      journeyDashboard.dashboard.advanceBlockedByGameId,
      equivalentGameId
    );
    assert.equal(
      journeySummary.summary.seasonRevision,
      finishedInstant.analytics.persistedSeasonRevision
    );
    assert.equal(journeyRoster.roster.program.id, programId);

    activeScenario = "live utility exit cleanup and analytics reopen";
    const cleanupGameId = await advanceToDueGame(
      dynastyClient,
      programId,
      "live-cleanup"
    );
    const cleanupSession = await withTimeout(
      liveGameClient.startSession({
        contractVersion: CONTRACT_VERSION,
        requestId: "live-cleanup-start-001",
        programId,
        gameId: cleanupGameId,
        mode: "liveCoach"
      }),
      "utility cleanup session"
    );
    assert.equal(cleanupSession.session.game.gameId, cleanupGameId);
    const liveUtilityProcessId =
      liveGameClient.utilityProcessIdForIntegrationTest();
    assert.equal(typeof liveUtilityProcessId, "number");
    liveGameClient.terminateUtilityForIntegrationTest();
    const reopenedLiveGameClient = new LiveGameClient(databasePath, {
      utilityManager
    });
    await expectedBoundaryError(
      reopenedLiveGameClient.advanceSession({
        contractVersion: CONTRACT_VERSION,
        requestId: "live-cleanup-advance-001",
        sessionId: cleanupSession.session.sessionId,
        expectedSnapshotDigest: cleanupSession.session.snapshotDigest,
        checkpointBatches: 1
      }),
      "not-found",
      "utility exit session cleanup"
    );
    const reopenedAnalytics = await withTimeout(
      reopenedLiveGameClient.getAnalytics({
        contractVersion: CONTRACT_VERSION,
        requestId: "live-analytics-reopen-001",
        gameId: equivalentGameId,
        playByPlayOffset: 0,
        playByPlayLimit: 100
      }),
      "persisted analytics reopen"
    );
    reopenedLiveGameClient.dispose();
    assert.equal(
      reopenedAnalytics.analytics.packageDigest,
      finishedInstant.analytics.packageDigest
    );

    activeScenario = "recruiting deterministic restart journey";
    const recruitingDatabasePath = join(
      applicationRoot,
      "recruiting-fixture.sqlite"
    );
    const recruitingTwinDatabasePath = join(
      applicationRoot,
      "recruiting-twin-fixture.sqlite"
    );
    const recruitingDynastyClient = new DynastyClient(recruitingDatabasePath, {
      utilityManager
    });
    const recruitingTwinDynastyClient = new DynastyClient(
      recruitingTwinDatabasePath,
      { utilityManager }
    );
    const recruitingClient = new RecruitingClient(recruitingDatabasePath, {
      utilityManager
    });
    const recruitingEconomyClient = new EconomyClient(recruitingDatabasePath, {
      utilityManager
    });
    const recruitingDevelopmentClient = new DevelopmentClient(
      recruitingDatabasePath,
      { utilityManager }
    );
    const recruitingTwinClient = new RecruitingClient(
      recruitingTwinDatabasePath,
      { utilityManager }
    );
    const recruitingDynasty = await withTimeout(
      recruitingDynastyClient.createDynasty({
        contractVersion: CONTRACT_VERSION,
        requestId: "recruiting-dynasty-create-001",
        mode: "program",
        seed: "313377",
        rules: {
          preset: "coastline-v1",
          startSeason: 2026
        }
      }),
      "recruiting dynasty create"
    );
    const recruitingTwinDynasty = await withTimeout(
      recruitingTwinDynastyClient.createDynasty({
        contractVersion: CONTRACT_VERSION,
        requestId: "recruiting-dynasty-create-001",
        mode: "program",
        seed: "313377",
        rules: {
          preset: "coastline-v1",
          startSeason: 2026
        }
      }),
      "recruiting twin dynasty create"
    );
    assert.equal(
      recruitingDynasty.summary.defaultProgramId,
      recruitingTwinDynasty.summary.defaultProgramId
    );
    const recruitingProgramId = recruitingDynasty.summary.defaultProgramId;
    const initializedRecruiting = await withTimeout(
      recruitingClient.initialize({
        contractVersion: CONTRACT_VERSION,
        requestId: "recruiting-initialize-001",
        programId: recruitingProgramId,
        checkpointAction: "continue"
      }),
      "recruiting initialize"
    );
    const initializedRecruitingTwin = await withTimeout(
      recruitingTwinClient.initialize({
        contractVersion: CONTRACT_VERSION,
        requestId: "recruiting-initialize-001",
        programId: recruitingProgramId,
        checkpointAction: "continue"
      }),
      "recruiting twin initialize"
    );
    assert.ok(initializedRecruiting.board);
    assert.ok(initializedRecruitingTwin.board);
    assert.equal(
      initializedRecruiting.board.digest,
      initializedRecruitingTwin.board.digest
    );
    assert.deepEqual(
      initializedRecruiting.board.prospects,
      initializedRecruitingTwin.board.prospects
    );
    assert.equal(initializedRecruiting.board.pageLimit, 20);
    assert.equal(
      initializedRecruiting.board.prospects.length,
      initializedRecruiting.board.pageLimit
    );
    assert.ok(initializedRecruiting.board.totalProspectCount > 96);
    assert.equal(
      new Set(
        initializedRecruiting.board.prospects.map((prospect) => prospect.pool)
      ).size,
      4
    );
    const recruitingProspect = initializedRecruiting.board.prospects.find(
      (prospect) => prospect.onBoard
    );
    assert.ok(recruitingProspect);
    const scoutedRecruiting = await withTimeout(
      recruitingClient.scout({
        contractVersion: CONTRACT_VERSION,
        requestId: "recruiting-scout-001",
        expectedRevision: initializedRecruiting.board.revision,
        expectedDigest: initializedRecruiting.board.digest,
        expectedCheckpointDigest: initializedRecruiting.board.checkpointDigest,
        checkpointAction: "continue",
        playerId: recruitingProspect.playerId
      }),
      "recruiting scout"
    );
    assert.ok(scoutedRecruiting.board);
    assert.equal(
      scoutedRecruiting.board.revision,
      initializedRecruiting.board.revision + 1
    );
    const blockedOffer = await withTimeout(
      recruitingClient.requestOffer({
        contractVersion: CONTRACT_VERSION,
        requestId: "recruiting-offer-001",
        expectedRevision: scoutedRecruiting.board.revision,
        expectedDigest: scoutedRecruiting.board.digest,
        expectedCheckpointDigest: scoutedRecruiting.board.checkpointDigest,
        checkpointAction: "continue",
        playerId: recruitingProspect.playerId
      }),
      "recruiting blocked offer"
    );
    assert.ok(blockedOffer.board);
    assert.equal(blockedOffer.status, "blocked");
    assert.equal(blockedOffer.blocker?.code, "economy-ledger-required");
    assert.equal(blockedOffer.board.digest, scoutedRecruiting.board.digest);
    assert.equal(
      blockedOffer.board.checkpointDigest,
      scoutedRecruiting.board.checkpointDigest
    );
    const initializedEconomy = await withTimeout(
      recruitingEconomyClient.initialize({
        contractVersion: CONTRACT_VERSION,
        requestId: "economy-initialize-001",
        programId: recruitingProgramId,
        expectedCheckpointDigest: scoutedRecruiting.board.checkpointDigest,
        checkpointAction: "continue"
      }),
      "economy initialize"
    );
    assert.ok(initializedEconomy.economy);
    const economyBackedBoard = await withTimeout(
      recruitingClient.loadBoard({
        contractVersion: CONTRACT_VERSION,
        requestId: "recruiting-load-after-economy-001"
      }),
      "recruiting load after economy"
    );
    assert.ok(economyBackedBoard.board);
    assert.equal(economyBackedBoard.blocker, undefined);
    const atomicOffer = await withTimeout(
      recruitingClient.requestOffer({
        contractVersion: CONTRACT_VERSION,
        requestId: "recruiting-offer-atomic-001",
        expectedRevision: economyBackedBoard.board.revision,
        expectedDigest: economyBackedBoard.board.digest,
        expectedCheckpointDigest: economyBackedBoard.board.checkpointDigest,
        checkpointAction: "continue",
        playerId: recruitingProspect.playerId,
        expectedEconomyRevision: initializedEconomy.economy.revision,
        expectedEconomyDigest: initializedEconomy.economy.digest,
        offer: {
          agreementId: "agreement-utility-atomic-001",
          institutionalAnnual: [170_000_000, 170_000_000],
          collectiveAnnual: [85_000_000, 85_000_000],
          estimatedIndependentEndorsement: 2_500_000,
          expectedRole: "starter",
          playingTimeLow: 24,
          playingTimeHigh: 32,
          purpose: "acquisition",
          guaranteed: true,
          buyout: { kind: "remaining-percent", basisPoints: 2_500 },
          coachChangeClause: { kind: "none" }
        }
      }),
      "atomic recruiting economy offer"
    );
    assert.ok(atomicOffer.board);
    assert.equal(atomicOffer.status, "applied");
    assert.equal(atomicOffer.blocker, undefined);
    const economyAfterOffer = await withTimeout(
      recruitingEconomyClient.load({
        contractVersion: CONTRACT_VERSION,
        requestId: "economy-load-after-offer-001"
      }),
      "economy load after offer"
    );
    assert.ok(economyAfterOffer.economy);
    assert.equal(
      economyAfterOffer.economy.agreements.some(
        (agreement) => agreement.id === "agreement-utility-atomic-001"
      ),
      true
    );
    activeScenario = "recruiting utility restart";
    const recruitingUtilityProcessId =
      client.utilityProcessIdForIntegrationTest();
    assert.equal(typeof recruitingUtilityProcessId, "number");
    liveGameClient.terminateUtilityForIntegrationTest();
    recruitingClient.dispose();
    const reopenedRecruitingClient = new RecruitingClient(
      recruitingDatabasePath,
      { utilityManager }
    );
    const reopenedRecruiting = await withTimeout(
      reopenedRecruitingClient.loadBoard({
        contractVersion: CONTRACT_VERSION,
        requestId: "recruiting-reopen-after-crash-001"
      }),
      "recruiting reopen after utility restart"
    );
    assert.ok(reopenedRecruiting.board);
    assert.equal(reopenedRecruiting.board.digest, atomicOffer.board.digest);
    const recruitingRestartedUtilityProcessId =
      client.utilityProcessIdForIntegrationTest();
    assert.equal(typeof recruitingRestartedUtilityProcessId, "number");
    assert.notEqual(
      recruitingRestartedUtilityProcessId,
      recruitingUtilityProcessId
    );

    activeScenario = "development initialize";
    const initializedDevelopment = await withTimeout(
      recruitingDevelopmentClient.initialize({
        contractVersion: CONTRACT_VERSION,
        requestId: "development-initialize-001",
        programId: recruitingProgramId,
        expectedCheckpointDigest: economyAfterOffer.economy.checkpointDigest,
        checkpointAction: "continue"
      }),
      "development initialize"
    );
    assert.ok(initializedDevelopment.development);
    assert.ok(initializedDevelopment.development.players.length > 0);
    const developmentPlayer = initializedDevelopment.development.players[0]!;
    activeScenario = "development mutation";
    const updatedDevelopment = await withTimeout(
      recruitingDevelopmentClient.setTrainingPlan({
        base: {
          contractVersion: CONTRACT_VERSION,
          requestId: "development-plan-001",
          expectedRevision: initializedDevelopment.development.revision,
          expectedDigest: initializedDevelopment.development.digest,
          expectedCheckpointDigest:
            initializedDevelopment.development.checkpointDigest,
          checkpointAction: "continue"
        },
        playerId: developmentPlayer.playerId,
        plan: {
          ...developmentPlayer.trainingPlan,
          skillFocus: "basketballIq",
          intensity: 730
        }
      }),
      "development training plan"
    );
    assert.ok(updatedDevelopment.development);
    assert.equal(
      updatedDevelopment.development.revision,
      initializedDevelopment.development.revision + 1
    );
    assert.equal(
      updatedDevelopment.development.players.find(
        (player) => player.playerId === developmentPlayer.playerId
      )?.trainingPlan.skillFocus,
      "basketballIq"
    );
    const developmentUtilityProcessId =
      client.utilityProcessIdForIntegrationTest();
    assert.equal(
      developmentUtilityProcessId,
      recruitingRestartedUtilityProcessId
    );
    activeScenario = "development utility restart";
    liveGameClient.terminateUtilityForIntegrationTest();
    recruitingDevelopmentClient.dispose();
    const reopenedDevelopmentClient = new DevelopmentClient(
      recruitingDatabasePath,
      { utilityManager }
    );
    const reopenedDevelopment = await withTimeout(
      reopenedDevelopmentClient.load({
        contractVersion: CONTRACT_VERSION,
        requestId: "development-reopen-after-crash-001"
      }),
      "development reopen after utility restart"
    );
    assert.ok(reopenedDevelopment.development);
    assert.equal(
      reopenedDevelopment.development.digest,
      updatedDevelopment.development.digest
    );
    const developmentRestartedUtilityProcessId =
      client.utilityProcessIdForIntegrationTest();
    assert.equal(typeof developmentRestartedUtilityProcessId, "number");
    assert.notEqual(
      developmentRestartedUtilityProcessId,
      developmentUtilityProcessId
    );
    recruitingEvidence = {
      deterministicDigest: initializedRecruiting.board.digest,
      economyAgreementPersisted: economyAfterOffer.economy.agreements.some(
        (agreement) => agreement.id === "agreement-utility-atomic-001"
      ),
      offerBlockedWithoutMutation:
        blockedOffer.board.digest === scoutedRecruiting.board.digest &&
        blockedOffer.board.checkpointDigest ===
          scoutedRecruiting.board.checkpointDigest,
      offerCommittedAtomically:
        atomicOffer.board.revision === economyBackedBoard.board.revision + 1 &&
        economyAfterOffer.economy.revision ===
          initializedEconomy.economy.revision + 1,
      prospectCount: initializedRecruiting.board.prospects.length,
      reopenedAfterUtilityRestart:
        reopenedRecruiting.board.digest === atomicOffer.board.digest,
      restartedUtilityProcessId: recruitingRestartedUtilityProcessId
    };
    developmentEvidence = {
      initializedPlayers: initializedDevelopment.development.players.length,
      mutationPersisted:
        updatedDevelopment.development.revision ===
          initializedDevelopment.development.revision + 1 &&
        updatedDevelopment.development.players.find(
          (player) => player.playerId === developmentPlayer.playerId
        )?.trainingPlan.skillFocus === "basketballIq",
      reopenedAfterUtilityRestart:
        reopenedDevelopment.development.digest ===
        updatedDevelopment.development.digest,
      revision: updatedDevelopment.development.revision
    };
    reopenedDevelopmentClient.dispose();
    reopenedRecruitingClient.dispose();
    recruitingEconomyClient.dispose();
    recruitingTwinClient.dispose();
    recruitingDynastyClient.dispose();
    recruitingTwinDynastyClient.dispose();

    activeScenario = "careers initialize load and risk";
    const careersDatabasePath = join(applicationRoot, "careers-fixture.sqlite");
    const careersDynastyClient = new DynastyClient(careersDatabasePath, {
      utilityManager
    });
    const careersClient = new CareersClient(careersDatabasePath, {
      utilityManager
    });
    const careersDynasty = await withTimeout(
      careersDynastyClient.createDynasty({
        contractVersion: CONTRACT_VERSION,
        requestId: "careers-dynasty-create-001",
        mode: "program",
        seed: "884422",
        rules: {
          preset: "coastline-v1",
          startSeason: 2026
        }
      }),
      "careers dynasty create"
    );
    const careersProgramId = careersDynasty.summary.defaultProgramId;
    const careersRoster = await withTimeout(
      careersDynastyClient.getProgramRoster({
        contractVersion: CONTRACT_VERSION,
        requestId: "careers-roster-001",
        programId: careersProgramId
      }),
      "careers roster"
    );
    const careersPlayerId = careersRoster.roster.players[0]?.id;
    assert.ok(careersPlayerId);
    const careersOrchestration = await withTimeout(
      careersDynastyClient.initializeOrchestration({
        contractVersion: CONTRACT_VERSION,
        requestId: "careers-orchestration-initialize-001"
      }),
      "careers orchestration initialize"
    );
    const initializedCareers = await withTimeout(
      careersClient.initialize({
        contractVersion: CONTRACT_VERSION,
        requestId: "careers-initialize-001",
        programId: careersProgramId,
        authorityMode: "program",
        expectedCheckpointDigest:
          careersOrchestration.boundary.checkpointDigest,
        checkpointAction: "continue"
      }),
      "careers initialize"
    );
    assert.equal(initializedCareers.status, "applied");
    const loadedCareers = await withTimeout(
      careersClient.load({
        contractVersion: CONTRACT_VERSION,
        requestId: "careers-load-player-001",
        playerId: careersPlayerId
      }),
      "careers player load"
    );
    const evaluatedCareersRisk = await withTimeout(
      careersClient.evaluateRisk({
        contractVersion: CONTRACT_VERSION,
        requestId: "careers-risk-player-001",
        playerId: careersPlayerId
      }),
      "careers transfer risk"
    );
    assert.ok(loadedCareers.careers?.player);
    assert.ok(evaluatedCareersRisk.risk);
    const serializedRendererPayload = JSON.parse(
      JSON.stringify({
        careers: loadedCareers.careers,
        risk: evaluatedCareersRisk.risk
      })
    );
    assertNoCareersHiddenTruth(serializedRendererPayload);
    const careersUtilityProcessId = client.utilityProcessIdForIntegrationTest();
    assert.equal(typeof careersUtilityProcessId, "number");

    activeScenario = "careers utility restart and exact reopen";
    liveGameClient.terminateUtilityForIntegrationTest();
    const reopenedCareersClient = new CareersClient(careersDatabasePath, {
      utilityManager
    });
    const reopenedCareers = await withTimeout(
      reopenedCareersClient.load({
        contractVersion: CONTRACT_VERSION,
        requestId: "careers-reopen-player-001",
        playerId: careersPlayerId
      }),
      "careers player reopen"
    );
    const reopenedCareersRisk = await withTimeout(
      reopenedCareersClient.evaluateRisk({
        contractVersion: CONTRACT_VERSION,
        requestId: "careers-reopen-risk-001",
        playerId: careersPlayerId
      }),
      "careers transfer risk reopen"
    );
    assert.deepEqual(reopenedCareers.careers, loadedCareers.careers);
    assert.deepEqual(reopenedCareersRisk.risk, evaluatedCareersRisk.risk);
    assertNoCareersHiddenTruth({
      careers: reopenedCareers.careers,
      risk: reopenedCareersRisk.risk
    });
    const careersRestartedUtilityProcessId =
      client.utilityProcessIdForIntegrationTest();
    assert.equal(typeof careersRestartedUtilityProcessId, "number");
    assert.notEqual(careersRestartedUtilityProcessId, careersUtilityProcessId);
    careersEvidence = {
      indexRevision: reopenedCareers.careers?.index.revision ?? -1,
      playerId: careersPlayerId,
      playerProjectionReopenedExactly:
        JSON.stringify(reopenedCareers.careers) ===
        JSON.stringify(loadedCareers.careers),
      riskProjectionReopenedExactly:
        JSON.stringify(reopenedCareersRisk.risk) ===
        JSON.stringify(evaluatedCareersRisk.risk),
      hiddenTruthExcluded: true,
      restartedUtilityProcessId: careersRestartedUtilityProcessId
    };
    reopenedCareersClient.dispose();
    careersClient.dispose();
    careersDynastyClient.dispose();

    activeScenario = "close and reopen dynasty";
    const savedDigest = savedRotation.roster.summary.authoritativeDigest;
    const preReopenSummary = await withTimeout(
      dynastyClient.loadSummary({
        contractVersion: CONTRACT_VERSION,
        requestId: "dynasty-pre-reopen-001"
      }),
      "load dynasty before reopen"
    );
    const expectedReopenDigest = preReopenSummary.summary.authoritativeDigest;
    dynastyClient.dispose();
    const reopenedDynastyClient = new DynastyClient(databasePath, {
      utilityManager
    });
    const reopened = await withTimeout(
      reopenedDynastyClient.loadSummary({
        contractVersion: CONTRACT_VERSION,
        requestId: "dynasty-reopen-001"
      }),
      "close and reopen dynasty"
    );
    reopenedDynastyClient.dispose();
    assert.equal(reopened.summary.authoritativeDigest, expectedReopenDigest);

    activeScenario = "future schema recovery rejection";
    const futureSchemaDatabase = new DatabaseSync(databasePath);
    try {
      futureSchemaDatabase.exec("PRAGMA user_version = 99");
    } finally {
      futureSchemaDatabase.close();
    }
    const futureSchemaError = await expectedBoundaryError(
      saveBackupClient.scanRecovery({
        contractVersion: CONTRACT_VERSION,
        requestId: "save-recovery-future-schema-001"
      }),
      "future-schema",
      "future schema recovery scan"
    );
    const supportedSchemaDatabase = new DatabaseSync(databasePath);
    try {
      supportedSchemaDatabase.exec(
        `PRAGMA user_version = ${database.schemaVersion}`
      );
    } finally {
      supportedSchemaDatabase.close();
    }
    const afterFutureSchema = await withTimeout(
      saveBackupClient.scanRecovery({
        contractVersion: CONTRACT_VERSION,
        requestId: "save-recovery-after-future-schema-001"
      }),
      "recovery scan after restoring supported schema marker"
    );
    assert.equal(afterFutureSchema.primaryStatus, "valid");

    return {
      database,
      process: {
        architecture: process.arch,
        chrome: process.versions.chrome,
        electron: process.versions.electron,
        mainProcessId,
        node: process.versions.node,
        platform: process.platform
      },
      scenarios: {
        editorPack: {
          auditDigest: editorPackAuthority.authority.auditDigest,
          currentParentPackId:
            editorPackAuthority.authority.currentParentPackId,
          receiptCount: editorPackAuthority.authority.receiptCount,
          revision: editorPackAuthority.authority.revision,
          stateDigest: editorPackAuthority.authority.stateDigest
        },
        dynasty: {
          createdSaveId: createdDynasty.summary.saveId,
          invalidRotationErrorCode: invalidRotationError.code,
          invalidRollbackDigest:
            afterInvalid.summary.authoritativeDigest ===
            loadedDynasty.summary.authoritativeDigest,
          programId,
          reopenedDigest: reopened.summary.authoritativeDigest,
          rosterPlayers: roster.roster.players.length,
          savedBasketballRevision: savedRotation.roster.basketballRevision,
          savedDigest
        },
        orchestration: orchestrationEvidence,
        recruiting: recruitingEvidence,
        development: developmentEvidence,
        careers: careersEvidence,
        liveGame: {
          analyticsReopenDigest: reopenedAnalytics.analytics.packageDigest,
          dashboardReloadFinal: persistedRecentGame?.status === "final",
          equivalenceDigest: completedWatch.finalGameDigest,
          firstGameId: firstLiveGameId,
          halftimeCommandCount: applied.session.commandCount,
          halftimePrefixEvents: Math.min(halftime.events.length, 40),
          instantMatchesWatch:
            completedWatch.finalGameDigest === instant.session.finalGameDigest,
          instantPersisted: finishedInstant.session.persisted,
          persistedGameId: equivalentGameId,
          recordAfterInstant:
            journeyDashboard.dashboard.wins + journeyDashboard.dashboard.losses,
          recordBeforeInstant,
          reloadedRosterPlayers: journeyRoster.roster.players.length,
          utilityExitCleanup: true,
          utilityProcessId: liveUtilityProcessId
        },
        batch: {
          progress: progressEvidence(completedBatchProgress),
          requestId: completedBatch.requestId,
          resultRequestIds: completedBatchResult.results.map(
            (result) => result.requestId
          )
        },
        cancellation: {
          accepted: cancellationAccepted,
          errorCode: cancellationError.code,
          persistedCheckpoint: cancelledCheckpoint,
          persistedRequestIds: cancelledPersistedRequestIds,
          progress: progressEvidence(cancellationProgress),
          total: cancelledTotal
        },
        crashRecovery: {
          errorCode: crashError.code,
          mainProcessSurvived: process.pid === mainProcessId,
          originalUtilityProcessId,
          progress: progressEvidence(crashProgress),
          restartedUtilityProcessId,
          restartRequestId: restartResult.requestId,
          restartSucceeded: true,
          terminatedUtilityProcessId: termination.pid
        },
        saveBackup: {
          baseBackupId: baseBackup.backup.backupId,
          corruptNewestBackupId: newestBackup.backup.backupId,
          exactDigestRestored:
            afterBackupRestore.summary.authoritativeDigest ===
              loadedDynasty.summary.authoritativeDigest &&
            restoredBackup.authoritativeDigest ===
              baseBackup.backup.authoritativeDigest,
          futureSchemaErrorCode: futureSchemaError.code,
          liveLeaseBlockedRestore: true,
          restoredBackupId: restoredBackup.backup.backupId,
          startupPrimaryStatus: startupRecovery.primaryStatus
        },
        single: {
          checksum: singleResult.checksum,
          gameId: singleResult.gameId,
          progress: progressEvidence(singleProgress),
          requestId: singleResult.requestId
        }
      },
      status: "passed"
    };
  } finally {
    client.dispose();
    dynastyClient.dispose();
    editorPackClient.dispose();
    liveGameClient.dispose();
    saveBackupClient.dispose();
    utilityManager.dispose();
  }
}

async function main(): Promise<void> {
  const resultPath = requiredAbsolutePath("CBB_UTILITY_TEST_RESULT");
  let result: Record<string, unknown>;
  let exitCode = 0;
  try {
    const scope = process.env.CBB_UTILITY_TEST_SCOPE;
    result = {
      generatedAt: new Date().toISOString(),
      ...(scope === "desktop-journey"
        ? await runDesktopJourneyScenario()
        : scope === "first-run-boundary"
          ? await runFirstRunBoundaryScenario()
          : await runScenarios())
    };
  } catch (error) {
    exitCode = 1;
    result = {
      activeScenario,
      boundaryError:
        error instanceof SimulationBoundaryError ? error.envelope : undefined,
      error:
        error instanceof Error
          ? { message: error.message, name: error.name, stack: error.stack }
          : String(error),
      generatedAt: new Date().toISOString(),
      status: "failed"
    };
  }

  await writeFile(resultPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  app.exit(exitCode);
}

void main().catch((error: unknown) => {
  console.error(error);
  app.exit(1);
});
