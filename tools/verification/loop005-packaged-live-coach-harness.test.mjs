import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";

import {
  HOME_NEXT_GAME_ACTIONS_SELECTOR,
  REPOSITORY_ROOT,
  SCENARIO_PATH,
  SUBSTITUTION_LABEL,
  subsequentWitness,
  VISUAL_STATES,
  VISUAL_VIEWPORTS,
  VISUAL_ZOOMS,
  ZERO_SHORTCUTS,
  assertCheckpointEquivalence,
  assertExactIdentity,
  assertPersistence,
  assertSubsequentEffect,
  assertTacticTransition,
  assertVisualCoverage,
  combinedLiveCoachContract,
  assertZeroShortcuts,
  evaluateCleanup,
  evaluateDiagnostics,
  evaluateReadyControls,
  exactHomeReentryAction,
  liveCoachZoomMetrics,
  parseArguments,
  validatePreflightSummary,
  validateScenario
} from "./loop005-packaged-live-coach-harness.mjs";

import {
  evaluateLiveCoachLane,
  SCENARIO_PATH as COMBINED_SCENARIO_PATH
} from "./loop003-005-packaged-completion-preflight.mjs";

const A = "a".repeat(64);
const B = "b".repeat(64);
const C = "c".repeat(64);
const D = "d".repeat(64);

function diagnostics() {
  return {
    consoleMessages: [],
    pageErrors: [],
    failedRequests: [],
    errorResponses: [],
    crashes: []
  };
}

function cleanup(profilePath) {
  return {
    processExited: true,
    portClosed: true,
    forced: false,
    profileInsideRunRoot: true,
    profilePath,
    forwardingProcessesStarted: 0
  };
}

function controls(enabledTactics) {
  return {
    Substitute: enabledTactics,
    "Change coverage": enabledTactics,
    "Change tempo": enabledTactics,
    "Next checkpoint": true,
    "Sim to final": true
  };
}

function checkpoint() {
  return {
    gameId: "gam_00000001",
    gameState: "awaitingCommand",
    sessionId: "session_1",
    snapshotDigest: A,
    commandCount: 0,
    revealedEventCount: 20,
    checkpointText: "Halftime",
    scoreClock: "Home 34 Halftime 00:00 Away 30",
    strategy: { Pace: "Deliberate", Offense: "Motion", Coverage: "Man" },
    prefixDigest: B,
    controls: controls(true)
  };
}

function ready() {
  return {
    gameState: "ready",
    controls: {
      "Next checkpoint": true,
      "Sim to final": true,
      "Cancel session": true,
      "Change coverage": false,
      "Change tempo": false,
      Substitute: false
    },
    reasonText:
      "Playback state Ready for tipoff Use Next checkpoint to reach a coaching decision."
  };
}

function tactic() {
  return {
    transitions: [
      {
        requestSessionId: "session_1",
        requestSnapshotDigest: A,
        before: {
          sessionId: "session_1",
          snapshotDigest: A,
          commandCount: 0,
          prefixDigest: B,
          strategy: { Pace: "Deliberate", Offense: "Motion", Coverage: "Man" },
          revealedEventCount: 20
        },
        after: {
          sessionId: "session_1",
          snapshotDigest: C,
          commandCount: 1,
          prefixDigest: B,
          strategy: { Pace: "Balanced", Offense: "Motion", Coverage: "Man" },
          revealedEventCount: 20
        }
      },
      {
        requestSessionId: "session_1",
        requestSnapshotDigest: C,
        before: {
          sessionId: "session_1",
          snapshotDigest: C,
          commandCount: 1,
          prefixDigest: B,
          strategy: { Pace: "Balanced", Offense: "Motion", Coverage: "Man" },
          revealedEventCount: 20
        },
        after: {
          sessionId: "session_1",
          snapshotDigest: D,
          commandCount: 2,
          prefixDigest: B,
          strategy: { Pace: "Fast", Offense: "Motion", Coverage: "Man" },
          revealedEventCount: 20
        }
      }
    ],
    beforeStrategy: {
      Pace: "Deliberate",
      Offense: "Motion",
      Coverage: "Man"
    },
    afterStrategy: { Pace: "Fast", Offense: "Motion", Coverage: "Man" },
    beforePrefixDigest: B,
    afterPrefixDigest: B,
    statusText: "Applied tempo to fast."
  };
}

function recap() {
  return {
    gameId: "gam_00000001",
    scoreboardText: "Home 72 Final 00:00 Away 68",
    scoreDigest: C,
    recapDigest: D,
    teamBoxCount: 2,
    scoreboardScores: [72, 68],
    playerPoints: [72, 68],
    boxHeaderScores: [72, 68],
    boxTotalScores: [72, 68]
  };
}

function visual() {
  const records = [];
  for (const state of VISUAL_STATES) {
    for (const viewport of VISUAL_VIEWPORTS) {
      for (const zoomPercent of VISUAL_ZOOMS) {
        records.push({
          state,
          viewport,
          zoomPercent,
          scrolledControls:
            state === "checkpoint-enabled" && zoomPercent === 200
              ? { screenshot: "controls.png", sha256: A, tempoReachable: true }
              : undefined,
          fullPage: true,
          sha256: A,
          gameId: "gam_00000001",
          route: "/",
          overflow: { horizontal: false },
          reviewStatus: "pending-independent-review"
        });
      }
    }
  }
  records.push(
    {
      state: "keyboard-focus",
      viewport: { width: 1280, height: 800 },
      zoomPercent: 100,
      fullPage: true,
      sha256: B,
      gameId: "gam_00000001",
      route: "/",
      overflow: { horizontal: false },
      reviewStatus: "pending-independent-review"
    },
    {
      state: "reduced-motion",
      viewport: { width: 1280, height: 800 },
      zoomPercent: 100,
      fullPage: true,
      sha256: C,
      gameId: "gam_00000001",
      route: "/",
      overflow: { horizontal: false },
      reviewStatus: "pending-independent-review"
    }
  );
  return {
    viewports: VISUAL_VIEWPORTS,
    zoomPercents: VISUAL_ZOOMS,
    states: VISUAL_STATES,
    records
  };
}

function seasonResult() {
  const gameId = "gam_00000001";
  const score = { home: 72, away: 68 };
  const surface = { visible: true, gameId, score };
  const record = {
    before: { games: 0, wins: 0, losses: 0 },
    after: { games: 1, wins: 1, losses: 0 },
    relaunch: { games: 1, wins: 1, losses: 0 }
  };
  const statistics = {
    visible: true,
    exactControlledProgram: true,
    gamesDelta: 1,
    boxScoreTotalsApplied: true,
    afterEqualsRelaunch: true
  };
  return {
    recap: { ...surface },
    boxScore: { ...surface },
    schedule: { ...surface, status: "final", rowsForGame: 1 },
    history: { ...surface, rowsForGame: 1 },
    record,
    standings: structuredClone(record),
    teamStatistics: { ...statistics },
    playerStatistics: { ...statistics, participantCount: 10 },
    relaunch: { recapGameId: gameId, boxScoreGameId: gameId, score },
    navigationUsedVisibleControls: true
  };
}

function branch(branchId) {
  const profilePath = `/tmp/loop005-run/profiles/${branchId}`;
  return {
    branchId,
    profilePath,
    fixture: { decodedSha256: A, bytes: 100 },
    identity: {
      selectedGameId: "gam_00000001",
      requestedGameId: "gam_00000001",
      sessionGameId: "gam_00000001",
      finalGameId: "gam_00000001",
      scheduleGameId: "gam_00000001",
      relaunchGameId: "gam_00000001",
      startClickCount: 1
    },
    ready: ready(),
    checkpoint: checkpoint(),
    tactic: branchId === "tactical" ? tactic() : undefined,
    subsequent: {
      nonCommandCount: 22,
      digest: branchId === "tactical" ? D : C
    },
    finalRecap: recap(),
    downstream: seasonResult(),
    schedule: {
      gameId: "gam_00000001",
      isFinal: true,
      boxActionCount: 1
    },
    relaunchRecap: recap(),
    persistence: {
      before: { sha256: A, entryCount: 1, byteCount: 100 },
      after: { sha256: B, entryCount: 1, byteCount: 101 },
      relaunch: { sha256: B, entryCount: 1, byteCount: 101 }
    },
    diagnostics: diagnostics(),
    relaunchDiagnostics: diagnostics(),
    cleanup: cleanup(profilePath),
    relaunchCleanup: cleanup(profilePath),
    shortcuts: { ...ZERO_SHORTCUTS }
  };
}

function validSummary() {
  return {
    schemaVersion: 1,
    taskId: "LOOP-005",
    mode: "preflight",
    outputName: "loop005-preflight-summary.json",
    manifestWritten: false,
    acceptanceArtifactsWritten: false,
    runRoot: "/tmp/loop005-run",
    branches: [branch("baseline"), branch("tactical")],
    visual: visual()
  };
}

test("rapid activation is separately witnessed against the matched tactical game", async () => {
  const summary = validSummary();
  const scenario = JSON.parse(await readFile(COMBINED_SCENARIO_PATH, "utf8"));
  summary.package = { sha256: A };
  for (const item of summary.branches) {
    item.season = {
      after: {
        final: {
          gameId: item.identity.selectedGameId,
          state: "complete",
          official: true,
          score: item.downstream.recap.score,
          teamBoxCount: 2,
          playerLineCount: 20,
          boxScoreTotalsMatch: true
        }
      }
    };
  }
  const rapid = structuredClone(summary.branches[1]);
  rapid.branchId = "rapid";
  rapid.profilePath = join(summary.runRoot, "profiles/rapid");
  rapid.cleanup = cleanup(rapid.profilePath);
  rapid.relaunchCleanup = cleanup(rapid.profilePath);
  rapid.identity.startClickCount = 2;
  const stable = { settled: true, lateErrorOverwrite: false };
  rapid.rapid = {
    start: { ...stable, starts: 1 },
    advance: { ...stable, snapshot: A, checkpoint: "Possession 1 checkpoint" },
    finish: { ...stable, finishes: 1 }
  };
  rapid.tactic.transitions[0].rapid = { ...stable, snapshot: C, commands: 1 };
  rapid.tactic.transitions[0].clickCount = 2;
  summary.rapid = rapid;
  const evaluate = () =>
    evaluateLiveCoachLane(
      combinedLiveCoachContract(summary),
      scenario,
      summary.runRoot
    );
  assert.deepEqual(evaluate().failures, []);
  for (const mutate of [
    (copy) => {
      copy.rapid.start.starts = 2;
    },
    (copy) => {
      copy.rapid.advance.checkpoint = "Possession 2 checkpoint";
    },
    (copy) => {
      copy.tactic.transitions[0].rapid.commands = 2;
    },
    (copy) => {
      copy.rapid.finish.finishes = 2;
    },
    (copy) => {
      copy.rapid.finish.lateErrorOverwrite = true;
    }
  ]) {
    summary.rapid = structuredClone(rapid);
    mutate(summary.rapid);
    assert.equal(evaluate().passed, false);
  }
  summary.rapid.profilePath = summary.branches[1].profilePath;
  assert.throws(evaluate);
});

test("the checked-in LOOP-005 scenario is strict and valid", async () => {
  const scenario = JSON.parse(await readFile(SCENARIO_PATH, "utf8"));
  assert.equal(validateScenario(scenario), scenario);

  for (const mutation of [
    (copy) => {
      copy.fixture.goldenMember = "primary.sqlite.gz";
    },
    (copy) => {
      copy.fixture.branches.pop();
    },
    (copy) => {
      copy.entry.mode = "watch";
    },
    (copy) => {
      copy.tacticContract.maximumClicks = 3;
    },
    (copy) => {
      copy.requiredEvidence = ["A"];
    },
    (copy) => {
      copy.shortcutPolicy.directNativeCommandCalls = 1;
    },
    (copy) => {
      delete copy.observabilityContract.homeReentryLocator;
    },
    (copy) => {
      copy.observabilityContract.homeReentryLocator =
        "Use a page-wide getByRole lookup.";
    }
  ]) {
    const copy = structuredClone(scenario);
    mutation(copy);
    assert.throws(() => validateScenario(copy));
  }
});

test("argument parsing is preflight-only and requires explicit absolute inputs", () => {
  const parsed = parseArguments([
    "--mode=preflight",
    "--executable=/repo/package/CBB Dynasty",
    "--package-root=/repo/package",
    "--scratch-root=/tmp/loop005"
  ]);
  assert.equal(parsed.mode, "preflight");
  assert.throws(() =>
    parseArguments([
      "--mode=certification",
      "--executable=/x",
      "--package-root=/x",
      "--scratch-root=/tmp/x"
    ])
  );
  assert.throws(() =>
    parseArguments([
      "--executable=relative",
      "--package-root=/x",
      "--scratch-root=/tmp/x"
    ])
  );
  assert.throws(() => parseArguments(["--executable=/x", "--package-root=/x"]));
  assert.throws(() =>
    parseArguments([
      "--executable=/x",
      "--package-root=/x",
      "--scratch-root=/tmp/x",
      "--run-id=nope"
    ])
  );
});

test("Home re-entry resolves the exact game action only inside the canonical next-game panel", () => {
  const accessibleName = "Open Day 12 North Harbor game preview";
  const sentinel = { kind: "scoped-home-action" };
  const calls = [];
  const scopedLocator = {
    getByRole(role, options) {
      calls.push({ method: "scoped.getByRole", role, options });
      return sentinel;
    }
  };
  const page = {
    locator(selector) {
      calls.push({ method: "page.locator", selector });
      return scopedLocator;
    },
    getByRole() {
      throw new Error(
        "An unscoped page-wide accessible-name lookup is ambiguous on Home"
      );
    }
  };

  assert.equal(exactHomeReentryAction(page, accessibleName), sentinel);
  assert.deepEqual(calls, [
    {
      method: "page.locator",
      selector: HOME_NEXT_GAME_ACTIONS_SELECTOR
    },
    {
      method: "scoped.getByRole",
      role: "button",
      options: { name: accessibleName, exact: true }
    }
  ]);
  assert.throws(() => exactHomeReentryAction(page, ""));
});

test("substitution locator accepts the displayed player pair or generic fallback only", () => {
  assert.match("Substitute", SUBSTITUTION_LABEL);
  assert.match("Sub Luca H. Ward for Gavin A. Alden", SUBSTITUTION_LABEL);
  for (const label of [
    "Sub",
    "Sub for Gavin",
    "Cancel substitution",
    "Substitute now"
  ]) {
    assert.doesNotMatch(label, SUBSTITUTION_LABEL);
  }
});

test("a top-of-page capture cannot stand in for zoomed coaching controls", () => {
  const matrix = visual();
  const zoomedRecord = matrix.records.find((item) => item.scrolledControls);
  zoomedRecord.scrolledControls.tempoReachable = false;
  assert.throws(() => assertVisualCoverage(matrix), /obscured/);
  delete zoomedRecord.scrolledControls;
  assert.throws(() => assertVisualCoverage(matrix), /obscured/);
});

test("zoom changes the CSS breakpoint and scales the display together", () => {
  const viewport = { width: 1280, height: 800 };
  assert.deepEqual(liveCoachZoomMetrics(viewport, 200), {
    width: 640,
    height: 400,
    deviceScaleFactor: 2,
    mobile: false
  });
  assert.deepEqual(liveCoachZoomMetrics(viewport, 125), {
    width: 1024,
    height: 640,
    deviceScaleFactor: 1.25,
    mobile: false
  });
});

test("the recent-play window excludes old events displaced by new commands", () => {
  const possession = {
    text: "Pine Grove began a possession",
    label: "Possession"
  };
  const old = { text: "Prior shot", label: "Shot" };
  const command = { text: "Tempo changed", label: "Command" };
  const baseline = subsequentWitness([possession, old], 4, 5);
  const tactical = subsequentWitness([possession, command], 4, 6);
  assert.deepEqual(baseline, tactical);
  assert.throws(() => assertSubsequentEffect(baseline, tactical));
  assert.equal(subsequentWitness([command, old], 4, 5).nonCommandCount, 0);
  assert.throws(() => subsequentWitness([possession], 4, 4));
});

test("pure runtime contracts accept a complete matched branch pair", () => {
  const summary = validSummary();
  const [baseline, tactical] = summary.branches;
  assert.equal(assertExactIdentity(baseline.identity).passed, true);
  assert.equal(evaluateReadyControls(baseline.ready).passed, true);
  assert.equal(
    assertCheckpointEquivalence(baseline.checkpoint, tactical.checkpoint)
      .passed,
    true
  );
  assert.equal(assertTacticTransition(tactical.tactic).passed, true);
  assert.equal(
    assertSubsequentEffect(baseline.subsequent, tactical.subsequent).passed,
    true
  );
  assert.equal(
    assertPersistence(
      tactical.persistence,
      tactical.finalRecap,
      tactical.relaunchRecap
    ).passed,
    true
  );
  assert.equal(evaluateDiagnostics(tactical.diagnostics).passed, true);
  assert.equal(evaluateCleanup(tactical.cleanup).passed, true);
  assert.equal(assertZeroShortcuts(tactical.shortcuts).passed, true);
  assert.equal(assertVisualCoverage(summary.visual).passed, true);
  assert.equal(validatePreflightSummary(summary).passed, true);
});

test("identity, branch isolation, ready-state, and checkpoint mismatches are rejected", () => {
  for (const mutation of [
    (copy) => {
      copy.branches[1].profilePath = copy.branches[0].profilePath;
    },
    (copy) => {
      copy.branches[1].fixture.bytes += 1;
    },
    (copy) => {
      copy.branches[0].identity.requestedGameId = "wrong-game";
    },
    (copy) => {
      copy.branches[0].identity.startClickCount = 2;
    },
    (copy) => {
      copy.branches[0].ready.controls["Change tempo"] = true;
    },
    (copy) => {
      copy.branches[0].ready.reasonText = "Ready for tipoff";
    },
    (copy) => {
      copy.branches[1].checkpoint.sessionId = "different-session";
    },
    (copy) => {
      copy.branches[1].checkpoint.snapshotDigest = B;
    },
    (copy) => {
      copy.branches[1].checkpoint.prefixDigest = D;
    },
    (copy) => {
      copy.branches[1].checkpoint.controls["Change tempo"] = false;
    },
    (copy) => {
      copy.runRoot = join(REPOSITORY_ROOT, "artifacts/acceptance/LOOP-005/bad");
    },
    (copy) => {
      copy.branches[0].runtimeError = { message: "late runtime failure" };
    },
    (copy) => {
      copy.branches[1].relaunchError = { message: "relaunch failure" };
    }
  ]) {
    const copy = validSummary();
    mutation(copy);
    assert.throws(() => validatePreflightSummary(copy));
  }
});

test("every declared tactic witness failure is rejected", () => {
  for (const mutation of [
    (value) => {
      value.transitions = [];
    },
    (value) => {
      value.transitions[0].requestSessionId = "wrong";
    },
    (value) => {
      value.transitions[0].requestSnapshotDigest = B;
    },
    (value) => {
      value.transitions[0].after.sessionId = "wrong";
    },
    (value) => {
      value.transitions[0].after.snapshotDigest = A;
    },
    (value) => {
      value.transitions[0].after.commandCount = 2;
    },
    (value) => {
      value.transitions[0].after.revealedEventCount = 21;
    },
    (value) => {
      value.transitions[0].after.strategy.Pace = "Deliberate";
      value.transitions[1].before.strategy.Pace = "Deliberate";
    },
    (value) => {
      value.transitions[0].after.prefixDigest = C;
      value.transitions[1].before.prefixDigest = C;
    },
    (value) => {
      value.transitions[1].before.commandCount = 9;
    },
    (value) => {
      value.afterStrategy = structuredClone(value.beforeStrategy);
    },
    (value) => {
      value.afterStrategy.Pace = "Balanced";
    },
    (value) => {
      value.afterPrefixDigest = C;
    },
    (value) => {
      value.statusText = "No visible confirmation";
    },
    (value) => {
      value.transitions.push(structuredClone(value.transitions[0]));
      value.transitions.push(structuredClone(value.transitions[0]));
    }
  ]) {
    const value = tactic();
    mutation(value);
    assert.throws(() => assertTacticTransition(value));
  }
});

test("command-only, unchanged, or empty subsequent play cannot prove tactical effect", () => {
  assert.throws(() =>
    assertSubsequentEffect(
      { nonCommandCount: 0, digest: A },
      { nonCommandCount: 1, digest: B }
    )
  );
  assert.throws(() =>
    assertSubsequentEffect(
      { nonCommandCount: 1, digest: A },
      { nonCommandCount: 0, digest: B }
    )
  );
  assert.throws(() =>
    assertSubsequentEffect(
      { nonCommandCount: 1, digest: A },
      { nonCommandCount: 1, digest: A }
    )
  );
});

test("both Live Coach branches require downstream season reconciliation", () => {
  for (const branchIndex of [0, 1]) {
    for (const mutation of [
      (result) => {
        result.record.after.games = 2;
      },
      (result) => {
        result.standings.relaunch.wins = 0;
      },
      (result) => {
        result.playerStatistics.boxScoreTotalsApplied = false;
      },
      (result) => {
        result.teamStatistics.afterEqualsRelaunch = false;
      },
      (result) => {
        result.history.gameId = "another-game";
      },
      (result) => {
        result.schedule.rowsForGame = 2;
      },
      (result) => {
        result.navigationUsedVisibleControls = false;
      }
    ]) {
      const copy = validSummary();
      mutation(copy.branches[branchIndex].downstream);
      assert.throws(
        () => validatePreflightSummary(copy),
        /downstream evidence/
      );
    }
  }
});

test("incomplete final, Schedule, persistence, and relaunch proof is rejected", () => {
  for (const mutation of [
    (copy) => {
      copy.branches[0].schedule.isFinal = false;
    },
    (copy) => {
      copy.branches[0].schedule.boxActionCount = 0;
    },
    (copy) => {
      copy.branches[0].finalRecap.playerPoints[0] = 99;
    },
    (copy) => {
      copy.branches[0].finalRecap.teamBoxCount = 1;
    },
    (copy) => {
      copy.branches[0].persistence.before = structuredClone(
        copy.branches[0].persistence.after
      );
    },
    (copy) => {
      copy.branches[0].persistence.relaunch.sha256 = C;
    },
    (copy) => {
      copy.branches[0].relaunchRecap.scoreDigest = A;
    },
    (copy) => {
      copy.branches[0].relaunchRecap.recapDigest = A;
    },
    (copy) => {
      copy.branches[0].finalRecap.boxHeaderScores = [72, 67];
    },
    (copy) => {
      copy.branches[0].relaunchRecap.boxTotalScores = [71, 68];
    },
    (copy) => {
      copy.branches[0].identity.relaunchGameId = "wrong";
    }
  ]) {
    const copy = validSummary();
    mutation(copy);
    assert.throws(() => validatePreflightSummary(copy));
  }
});

test("visual matrix omissions and producer-only certification captures are rejected", () => {
  const missing = visual();
  missing.records.shift();
  assert.throws(() => assertVisualCoverage(missing));

  const duplicate = visual();
  duplicate.records.push(structuredClone(duplicate.records[0]));
  assert.throws(() => assertVisualCoverage(duplicate));

  const noKeyboard = visual();
  noKeyboard.records = noKeyboard.records.filter(
    (record) => record.state !== "keyboard-focus"
  );
  assert.throws(() => assertVisualCoverage(noKeyboard));

  const noIdentity = visual();
  noIdentity.records[0].gameId = "";
  assert.throws(() => assertVisualCoverage(noIdentity));

  const wrongIdentity = validSummary();
  wrongIdentity.visual.records[0].gameId = "wrong-game";
  assert.throws(() => validatePreflightSummary(wrongIdentity));

  assert.throws(() => assertVisualCoverage(visual(), { certification: true }));
  const approved = visual();
  for (const record of approved.records)
    record.reviewStatus = "approved-independent";
  assert.equal(
    assertVisualCoverage(approved, { certification: true }).passed,
    true
  );
});

test("dirty diagnostics and every teardown/shortcut violation are rejected", () => {
  for (const mutation of [
    (copy) =>
      copy.branches[0].diagnostics.consoleMessages.push({
        type: "error",
        text: "boom"
      }),
    (copy) => copy.branches[0].diagnostics.pageErrors.push({ message: "boom" }),
    (copy) => copy.branches[0].diagnostics.failedRequests.push({ url: "x" }),
    (copy) => copy.branches[0].diagnostics.errorResponses.push({ status: 500 }),
    (copy) => copy.branches[0].diagnostics.crashes.push({ at: "now" }),
    (copy) => {
      copy.branches[0].cleanup.processExited = false;
    },
    (copy) => {
      copy.branches[0].cleanup.portClosed = false;
    },
    (copy) => {
      copy.branches[0].cleanup.forced = true;
    },
    (copy) => {
      copy.branches[0].cleanup.profileInsideRunRoot = false;
    },
    (copy) => {
      copy.branches[0].cleanup.forwardingProcessesStarted = 1;
    },
    (copy) => {
      copy.branches[0].shortcuts.directNativeCommandCalls = 1;
    }
  ]) {
    const copy = validSummary();
    mutation(copy);
    assert.throws(() => validatePreflightSummary(copy));
  }
});

test("harness source uses visible controls and cannot write certification artifacts", async () => {
  const harnessPath = join(
    REPOSITORY_ROOT,
    "tools/verification/loop005-packaged-live-coach-harness.mjs"
  );
  const source = await readFile(harnessPath, "utf8");
  assert.match(
    source,
    /getByRole\("button",\s*\{\s*name: "Change tempo",\s*exact: true\s*\}\)/
  );
  assert.match(
    source,
    /getByRole\("button",\s*\{\s*name: "Next checkpoint",\s*exact: true\s*\}\)/
  );
  assert.match(
    source,
    /getByRole\("button",\s*\{\s*name: "Sim to final",\s*exact: true\s*\}\)/
  );
  assert.match(
    source,
    /await navigateTo\(page, "Home"\);\s*const exactHomeAction = exactHomeReentryAction\(page, accessibleName\);/
  );
  assert.doesNotMatch(
    source,
    /const exactHomeAction = page\.getByRole\("button"/
  );
  assert.doesNotMatch(source, /\.applyLiveGameCommand\s*\(/);
  assert.doesNotMatch(source, /\.startLiveGameSession\s*\(/);
  assert.doesNotMatch(source, /\.finishLiveGameSession\s*\(/);
  assert.doesNotMatch(
    source,
    /localStorage\.(?:setItem|clear|removeItem)\s*\(/
  );
  assert.doesNotMatch(
    source,
    /sessionStorage\.(?:setItem|clear|removeItem)\s*\(/
  );
  assert.doesNotMatch(
    source,
    /INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM/i
  );
  assert.doesNotMatch(source, /artifacts\/acceptance\/LOOP-005/);
  assert.doesNotMatch(source, /writeJson\([^)]*manifest/i);
});
