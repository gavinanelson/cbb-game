import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";

import {
  SCENARIO_PATH,
  buildVisualCaptureRoutePlan,
  childSummaryPath,
  createModeExecutionPlan,
  evaluateCombinedCandidate,
  evaluateExecutionPlan,
  evaluateVisualRouting,
  executeModeLanes,
  parseArguments,
  resolvePreflightLayout,
  validateScenario
} from "./loop003-005-packaged-completion-preflight.mjs";

const A = "a".repeat(64);
const B = "b".repeat(64);
const C = "c".repeat(64);
const D = "d".repeat(64);
const GAME_ID = "gam_due_001";
const RUN_ROOT = "/tmp/cbb-combined-preflight/loop003-005-preflight-test";
const PACKAGE_ROOT = "/tmp/repository/output/cbb-dynasty.app";
const PACKAGE_EXECUTABLE = `${PACKAGE_ROOT}/Contents/MacOS/cbb-dynasty`;

const cleanDiagnostics = () => [
  {
    phase: "initial-and-downstream",
    consoleMessages: [],
    pageErrors: [],
    failedRequests: [],
    errorResponses: [],
    crashes: []
  },
  {
    phase: "relaunch",
    consoleMessages: [],
    pageErrors: [],
    failedRequests: [],
    errorResponses: [],
    crashes: []
  }
];

const zeroShortcuts = () => ({
  inputMode: "playwright-visible-control-over-packaged-electron-cdp",
  directMutationCalls: 0,
  directStateInjections: 0,
  directNativeCommandCalls: 0,
  directBridgeCalls: 0,
  shortcutCalls: 0,
  databaseMutationsWhileRunning: 0,
  browserStorageInjections: 0
});

function identity() {
  return Object.fromEntries(
    [
      "selectedGameId",
      "requestedGameId",
      "sessionGameId",
      "finalGameId",
      "boxScoreGameId",
      "scheduleGameId",
      "historyGameId",
      "relaunchGameId"
    ].map((field) => [field, GAME_ID])
  );
}

function final() {
  return {
    gameId: GAME_ID,
    state: "complete",
    official: true,
    score: { home: 77, away: 71 },
    teamBoxCount: 2,
    playerLineCount: 18,
    boxScoreTotalsMatch: true
  };
}

function persistence(before = A, after = B) {
  return {
    before: { sha256: before, processFullyStopped: true },
    after: { sha256: after, processFullyStopped: true },
    relaunch: { sha256: after, processFullyStopped: true }
  };
}

function record() {
  return {
    before: { games: 10, wins: 6, losses: 4 },
    after: { games: 11, wins: 7, losses: 4 },
    relaunch: { games: 11, wins: 7, losses: 4 }
  };
}

function downstream() {
  const exactSurface = {
    visible: true,
    gameId: GAME_ID,
    score: { home: 77, away: 71 }
  };
  return {
    recap: { ...exactSurface },
    boxScore: { ...exactSurface },
    schedule: {
      ...exactSurface,
      status: "final",
      rowsForGame: 1
    },
    history: { ...exactSurface, rowsForGame: 1 },
    record: record(),
    standings: record(),
    teamStatistics: {
      visible: true,
      exactControlledProgram: true,
      gamesDelta: 1,
      boxScoreTotalsApplied: true,
      afterEqualsRelaunch: true
    },
    playerStatistics: {
      visible: true,
      exactControlledProgram: true,
      gamesDelta: 1,
      boxScoreTotalsApplied: true,
      afterEqualsRelaunch: true,
      participantCount: 9
    },
    relaunch: {
      recapGameId: GAME_ID,
      boxScoreGameId: GAME_ID,
      score: { home: 77, away: 71 }
    },
    navigationUsedVisibleControls: true
  };
}

function cleanup(profilePath) {
  return {
    launches: [9201, 9202].map((port, index) => ({
      pid: 101 + index,
      port,
      profilePath,
      processExited: true,
      portClosed: true,
      forced: false,
      forwardingProcessesStarted: 0
    })),
    ownedProcessesRemaining: 0,
    ownedPortsOpen: 0
  };
}

function branch(profilePath, before = A, after = B) {
  return {
    identity: identity(),
    final: final(),
    persistence: persistence(before, after),
    downstream: downstream(),
    diagnostics: cleanDiagnostics(),
    shortcuts: zeroShortcuts(),
    cleanup: cleanup(profilePath)
  };
}

function rapid(action, field, value = 1) {
  return {
    action,
    attempts: 2,
    [field]: value,
    duplicateFinals: field === "acceptedFinishes" ? 0 : undefined,
    lateErrorOverwrite: false,
    settled: true
  };
}

function validObservation(scenario) {
  const layout = resolvePreflightLayout({
    scratchRoot: "/tmp/cbb-combined-preflight",
    runId: "loop003-005-preflight-test"
  });
  const executionPlan = createModeExecutionPlan({
    executable: PACKAGE_EXECUTABLE,
    packageRoot: PACKAGE_ROOT,
    packageSha256: A,
    layout
  });
  const instantProfile = join(RUN_ROOT, "mode-lanes/instant/profile");
  const watchProfile = join(RUN_ROOT, "mode-lanes/watch/profile");
  const baselineProfile = join(
    RUN_ROOT,
    "mode-lanes/liveCoach/profiles/baseline"
  );
  const tacticalProfile = join(
    RUN_ROOT,
    "mode-lanes/liveCoach/profiles/tactical"
  );
  const segment = (clockSecondsRemaining, overrides = {}) => ({
    gameId: GAME_ID,
    period: 1,
    clockSecondsRemaining,
    homeScore: 4,
    awayScore: 2,
    homePossessions: 3,
    awayPossessions: 3,
    playLogCount: 4,
    latestPlay: `Play at ${clockSecondsRemaining}`,
    ...overrides
  });
  return {
    schemaVersion: 1,
    scenarioId: scenario.scenarioId,
    runRoot: RUN_ROOT,
    executionPlan,
    exitCodes: { instant: 0, watch: 0, liveCoach: 0 },
    lanes: {
      instant: {
        mode: "instant",
        packageSha256: A,
        profiles: [instantProfile],
        branch: branch(instantProfile),
        entries: [
          { entry: "Home", gameId: GAME_ID, openedExactPreview: true },
          { entry: "Schedule", gameId: GAME_ID, openedExactPreview: true }
        ],
        oneVisibleAction: true,
        separateSaveFinalVisible: false,
        rapidActivation: [
          {
            ...rapid("Start Instant or Play Instant", "acceptedStarts"),
            acceptedFinishes: 1,
            duplicateFinals: 0
          }
        ]
      },
      watch: {
        mode: "watch",
        packageSha256: A,
        profiles: [watchProfile],
        branch: branch(watchProfile, B, C),
        segments: [
          segment(1_080),
          segment(960, {
            homeScore: 6,
            homePossessions: 5,
            awayPossessions: 5,
            playLogCount: 8
          }),
          segment(840, {
            homeScore: 8,
            awayScore: 5,
            homePossessions: 7,
            awayPossessions: 7,
            playLogCount: 12
          })
        ],
        simToFinalVisible: true,
        simToFinalActivated: true,
        rapidActivation: [
          rapid("Reveal next segment", "acceptedTransitions"),
          rapid("Sim to final", "acceptedFinishes")
        ]
      },
      liveCoach: {
        mode: "liveCoach",
        packageSha256: A,
        profiles: [baselineProfile, tacticalProfile],
        branches: {
          baseline: branch(baselineProfile, C, D),
          tactical: branch(tacticalProfile, C, B)
        },
        source: {
          baselineSha256: C,
          tacticalSha256: C,
          baselineBytes: 100,
          tacticalBytes: 100
        },
        checkpoint: {
          baseline: {
            gameId: GAME_ID,
            state: "awaitingCommand",
            snapshotDigest: A,
            revealedEventCount: 20,
            commandCount: 0,
            checkpointText: "Halftime",
            scoreClock: "Home 34 Halftime Away 30",
            prefixDigest: B,
            strategy: { pace: "Deliberate", coverage: "Man" }
          },
          tactical: {
            gameId: GAME_ID,
            state: "awaitingCommand",
            snapshotDigest: A,
            revealedEventCount: 20,
            commandCount: 0,
            checkpointText: "Halftime",
            scoreClock: "Home 34 Halftime Away 30",
            prefixDigest: B,
            strategy: { pace: "Deliberate", coverage: "Man" }
          }
        },
        tactic: {
          visibleControl: "Change tempo",
          requestSessionId: "session-1",
          requestSnapshotDigest: A,
          before: {
            sessionId: "session-1",
            snapshotDigest: A,
            commandCount: 0,
            revealedEventCount: 20
          },
          after: {
            sessionId: "session-1",
            snapshotDigest: C,
            commandCount: 1,
            revealedEventCount: 20
          },
          beforePrefixDigest: B,
          afterPrefixDigest: B,
          beforeStrategy: { pace: "Deliberate", coverage: "Man" },
          afterStrategy: { pace: "Fast", coverage: "Man" },
          appliedStatusVisible: true
        },
        subsequent: {
          baseline: { nonCommandCount: 4, digest: C },
          tactical: { nonCommandCount: 4, digest: D }
        },
        rapidActivation: [
          rapid("Start Live coach", "acceptedStarts"),
          rapid("Next checkpoint", "acceptedTransitions"),
          rapid("Change tempo", "acceptedCommands"),
          rapid("Sim to final", "acceptedFinishes")
        ]
      }
    },
    visualRouting: buildVisualCaptureRoutePlan(scenario),
    acceptanceArtifactsWritten: false,
    manifestWritten: false,
    certificationClaim: false,
    taskPassClaim: false
  };
}

async function loadScenario() {
  return validateScenario(JSON.parse(await readFile(SCENARIO_PATH, "utf8")));
}

test("combined scenario declares one-package, visible-control, downstream, visual-routing, and cleanup boundaries", async () => {
  const scenario = await loadScenario();
  assert.deepEqual(scenario.taskIds, ["LOOP-003", "LOOP-004", "LOOP-005"]);
  assert.equal(scenario.executionContract.buildInvocationCount, 0);
  assert.equal(scenario.executionContract.packageCopyCount, 0);
  assert.deepEqual(scenario.downstreamContract.requiredSurfaces, [
    "recap",
    "boxScore",
    "schedule",
    "record",
    "standings",
    "teamStatistics",
    "playerStatistics",
    "history"
  ]);
  assert.equal(scenario.visualCaptureRouting.viewports.length, 5);
  assert.equal(scenario.acceptanceClaim, false);
});

test("a complete combined packaged-visible-control observation is a preflight candidate only", async () => {
  const scenario = await loadScenario();
  const observation = validObservation(scenario);
  const result = evaluateCombinedCandidate(observation, scenario);
  assert.equal(result.passed, true, result.failures.join("\n"));
  assert.equal(observation.certificationClaim, false);
  assert.equal(observation.taskPassClaim, false);
});

test("execution plan rejects package builds, copies, digest duplication, and lane package drift", async () => {
  const scenario = await loadScenario();
  const base = validObservation(scenario).executionPlan;
  for (const mutate of [
    (plan) => (plan.buildInvocationCount = 1),
    (plan) => (plan.packageCopyCount = 1),
    (plan) => (plan.packageDigestComputationCount = 2),
    (plan) => (plan.lanes[1].packageSha256 = B),
    (plan) => plan.lanes[2].args.push("npm run package:dir")
  ]) {
    const plan = structuredClone(base);
    mutate(plan);
    assert.equal(evaluateExecutionPlan(plan).passed, false);
  }
});

test("every direct bridge, native, state, database, and browser-storage shortcut fails", async () => {
  const scenario = await loadScenario();
  for (const field of [
    "directMutationCalls",
    "directStateInjections",
    "directNativeCommandCalls",
    "directBridgeCalls",
    "shortcutCalls",
    "databaseMutationsWhileRunning",
    "browserStorageInjections"
  ]) {
    const observation = validObservation(scenario);
    observation.lanes.instant.branch.shortcuts[field] = 1;
    assert.equal(
      evaluateCombinedCandidate(observation, scenario).passed,
      false,
      field
    );
  }
});

test("missing exact downstream witnesses fail independently for every completed mode branch", async () => {
  const scenario = await loadScenario();
  const branchPaths = [
    ["instant", "branch"],
    ["watch", "branch"],
    ["liveCoach", "branches", "baseline"],
    ["liveCoach", "branches", "tactical"]
  ];
  for (const path of branchPaths) {
    for (const surface of [
      "schedule",
      "record",
      "standings",
      "teamStatistics",
      "playerStatistics",
      "history"
    ]) {
      const observation = validObservation(scenario);
      let value = observation.lanes;
      for (const part of path) value = value[part];
      delete value.downstream[surface];
      assert.equal(
        evaluateCombinedCandidate(observation, scenario).passed,
        false,
        `${path.join(".")}:${surface}`
      );
    }
  }
});

test("rapid repeated activation fails on every mode-local mutation boundary", async () => {
  const scenario = await loadScenario();
  const cases = [
    ["instant", "Start Instant or Play Instant", "acceptedStarts"],
    ["watch", "Reveal next segment", "acceptedTransitions"],
    ["watch", "Sim to final", "acceptedFinishes"],
    ["liveCoach", "Start Live coach", "acceptedStarts"],
    ["liveCoach", "Next checkpoint", "acceptedTransitions"],
    ["liveCoach", "Change tempo", "acceptedCommands"],
    ["liveCoach", "Sim to final", "acceptedFinishes"]
  ];
  for (const [mode, action, field] of cases) {
    const observation = validObservation(scenario);
    const witness = observation.lanes[mode].rapidActivation.find(
      (item) => item.action === action
    );
    witness[field] = 2;
    assert.equal(
      evaluateCombinedCandidate(observation, scenario).passed,
      false,
      `${mode}:${action}`
    );
  }
});

test("Watch requires two monotonic segment advances and visible sim-to-final", async () => {
  const scenario = await loadScenario();
  const missing = validObservation(scenario);
  missing.lanes.watch.segments.pop();
  assert.equal(evaluateCombinedCandidate(missing, scenario).passed, false);
  const regressed = validObservation(scenario);
  regressed.lanes.watch.segments[2].clockSecondsRemaining = 1_000;
  assert.equal(evaluateCombinedCandidate(regressed, scenario).passed, false);
  const hiddenFinish = validObservation(scenario);
  hiddenFinish.lanes.watch.simToFinalVisible = false;
  assert.equal(evaluateCombinedCandidate(hiddenFinish, scenario).passed, false);
});

test("Live Coach rejects unmatched checkpoints, rewritten prefix, unchanged tactic, and unchanged future branch", async () => {
  const scenario = await loadScenario();
  for (const mutate of [
    (lane) => (lane.checkpoint.tactical.scoreClock = "different"),
    (lane) => (lane.tactic.afterPrefixDigest = C),
    (lane) => (lane.tactic.afterStrategy = lane.tactic.beforeStrategy),
    (lane) =>
      (lane.subsequent.tactical.digest = lane.subsequent.baseline.digest)
  ]) {
    const observation = validObservation(scenario);
    mutate(observation.lanes.liveCoach);
    assert.equal(
      evaluateCombinedCandidate(observation, scenario).passed,
      false
    );
  }
});

test("preflight visual routing cannot impersonate manual V/M acceptance", async () => {
  const scenario = await loadScenario();
  const routing = buildVisualCaptureRoutePlan(scenario);
  assert.equal(evaluateVisualRouting(routing, scenario).passed, true);
  assert.equal(routing.preflightSentinels.length, 14);
  assert.equal(routing.certificationQueue.length, 286);
  for (const mutate of [
    (value) => (value.preflightSentinels[0].reviewStatus = "approved"),
    (value) => (value.preflightSentinels[0].manualAcceptance = true),
    (value) => (value.preflightSentinels[0].evidenceCode = "V"),
    (value) => (value.certificationClaim = true),
    (value) => value.certificationQueue.pop()
  ]) {
    const invalid = structuredClone(routing);
    mutate(invalid);
    assert.equal(evaluateVisualRouting(invalid, scenario).passed, false);
  }
});

test("cleanup rejects surviving processes, open ports, forced exits, forwarding, and profile reuse", async () => {
  const scenario = await loadScenario();
  for (const mutate of [
    (cleanupValue) => (cleanupValue.launches[0].processExited = false),
    (cleanupValue) => (cleanupValue.launches[0].portClosed = false),
    (cleanupValue) => (cleanupValue.launches[0].forced = true),
    (cleanupValue) => (cleanupValue.launches[0].forwardingProcessesStarted = 1),
    (cleanupValue) => (cleanupValue.ownedProcessesRemaining = 1),
    (cleanupValue) => (cleanupValue.ownedPortsOpen = 1)
  ]) {
    const observation = validObservation(scenario);
    mutate(observation.lanes.instant.branch.cleanup);
    assert.equal(
      evaluateCombinedCandidate(observation, scenario).passed,
      false
    );
  }
  const reused = validObservation(scenario);
  reused.lanes.watch.profiles[0] = reused.lanes.instant.profiles[0];
  assert.equal(evaluateCombinedCandidate(reused, scenario).passed, false);
});

test("the coordinator schedules all three disjoint lanes before awaiting any result", async () => {
  const scenario = await loadScenario();
  const plan = validObservation(scenario).executionPlan;
  const started = [];
  let release;
  const gate = new Promise((resolveGate) => {
    release = resolveGate;
  });
  const execution = executeModeLanes(plan, async (_command, args) => {
    const harness = args[0];
    started.push(harness);
    if (started.length === 3) release();
    await gate;
    return { exitCode: 0, stdout: "/tmp/summary.json\n", stderr: "" };
  });
  await gate;
  assert.equal(started.length, 3);
  const result = await execution;
  assert.equal(result.results.length, 3);
  assert.equal(result.scheduling, "parallel-disjoint-mode-lanes");
});

test("CLI parsing is preflight-only and requires one pinned package digest", () => {
  const parsed = parseArguments([
    "--mode=preflight",
    `--executable=${PACKAGE_EXECUTABLE}`,
    `--package-root=${PACKAGE_ROOT}`,
    `--package-sha256=${A}`,
    "--scratch-root=/tmp/cbb-combined-preflight"
  ]);
  assert.equal(parsed.mode, "preflight");
  assert.throws(() =>
    parseArguments([
      "--mode=certification",
      `--executable=${PACKAGE_EXECUTABLE}`,
      `--package-root=${PACKAGE_ROOT}`,
      `--package-sha256=${A}`,
      "--scratch-root=/tmp/cbb-combined-preflight"
    ])
  );
  assert.throws(() =>
    parseArguments([
      `--executable=${PACKAGE_EXECUTABLE}`,
      `--package-root=${PACKAGE_ROOT}`,
      "--scratch-root=/tmp/cbb-combined-preflight"
    ])
  );
});

test("mode harness stdout resolves only explicit summary paths", () => {
  assert.equal(
    childSummaryPath(
      '{"verdict":"PASS_CANDIDATE","output":"/tmp/instant.json"}'
    ),
    "/tmp/instant.json"
  );
  assert.equal(
    childSummaryPath('{"resultPath":"/tmp/live-coach.json","passed":true}'),
    "/tmp/live-coach.json"
  );
  assert.equal(childSummaryPath("/tmp/watch.json\n"), "/tmp/watch.json");
  assert.throws(() => childSummaryPath("{}"));
});

test("a nonzero or interrupted child cannot be certified by a valid partial summary", async () => {
  const scenario = await loadScenario();
  for (const code of [1, null, undefined]) {
    const observation = validObservation(scenario);
    observation.exitCodes.liveCoach = code;
    const result = evaluateCombinedCandidate(observation, scenario);
    assert.equal(result.passed, false);
    assert.ok(result.failures.includes("MODE_PROCESS_FAILED:liveCoach"));
  }
});
