import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { gunzipSync } from "node:zlib";

import Ajv2020 from "ajv/dist/2020.js";

import {
  REPOSITORY_ROOT,
  SCENARIO_PATH,
  buildCertificationBundle,
  buildWatchCompletionContract,
  certificationRunId,
  evaluateCleanup,
  evaluateDiagnostics,
  evaluateExactIdentity,
  evaluatePersistence,
  evaluateRapidActivation,
  evaluateSegmentProgression,
  evaluateShortcutClaims,
  evaluateVisualWitnesses,
  evaluateWatchCandidate,
  evaluateWatchPreflight,
  evaluateWatchFinal,
  parseWatchPhase,
  watchZoomMetrics,
  indexGoldenMembers,
  parseArguments,
  preflightRunId,
  resolveRunLayout,
  validateCertificationBundleContract,
  validateScenario
} from "./loop004-packaged-watch-harness.mjs";

const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);
const SHA_C = "c".repeat(64);
const SHA_D = "d".repeat(64);

async function scenarioContract() {
  return validateScenario(JSON.parse(await readFile(SCENARIO_PATH, "utf8")));
}

function identity(gameId = "gam_watch_001") {
  return {
    homeSelectedGameId: gameId,
    homeRequestedGameId: gameId,
    scheduleSelectedGameId: gameId,
    scheduleRequestedGameId: gameId,
    sessionGameId: gameId,
    scheduleFinalGameId: gameId,
    reopenedRecapGameId: gameId,
    relaunchRecapGameId: gameId,
    startClickCount: 1
  };
}

function snapshot(overrides = {}) {
  return {
    gameId: "gam_watch_001",
    period: 1,
    clockSecondsRemaining: 1_080,
    homeScore: 4,
    awayScore: 2,
    homePossessions: 3,
    awayPossessions: 3,
    playLogCount: 4,
    latestPlay: "18:00 Home makes two",
    visibleError: undefined,
    revealEnabled: true,
    ...overrides
  };
}

function persistence() {
  return {
    before: { sha256: SHA_A, entryCount: 1, byteCount: 10 },
    after: { sha256: SHA_B, entryCount: 3, byteCount: 20 },
    afterRelaunch: { sha256: SHA_B, entryCount: 3, byteCount: 20 },
    firstProcessFullyStopped: true,
    relaunchProcessFullyStopped: true
  };
}

function cleanDiagnostics() {
  return {
    consoleMessages: [],
    pageErrors: [],
    failedRequests: [],
    errorResponses: [],
    crashes: []
  };
}

function cleanCleanup() {
  return {
    launches: [1, 2].map((pid) => ({
      pid,
      processExited: true,
      portClosed: true,
      profileInsideRunRoot: true,
      forced: false,
      forwardingProcessesStarted: 0
    }))
  };
}

function cleanTrace() {
  return {
    inputMode: "playwright-visible-control-over-packaged-electron-cdp",
    directMutationCalls: 0,
    directStateInjections: 0,
    directNativeCommandCalls: 0,
    shortcutCalls: 0
  };
}

function approvedVisuals(scenario, reviewer = "independent-visual-reviewer") {
  const witnesses = [];
  let index = 0;
  for (const state of scenario.visualMatrix.states) {
    for (const viewport of scenario.visualMatrix.viewports) {
      for (const zoomPercent of scenario.visualMatrix.zoomPercents) {
        index += 1;
        const { width, height, deviceScaleFactor } = watchZoomMetrics(
          viewport,
          zoomPercent
        );
        witnesses.push({
          imageSize: { ...viewport },
          cssViewport: { width, height },
          deviceScaleFactor,
          path: `captures/${state}-${viewport.width}x${viewport.height}-z${zoomPercent}.png`,
          sha256: index.toString(16).padStart(64, "0"),
          state,
          viewport,
          zoomPercent,
          fullPage: true,
          captureStatus: "COMPLETE",
          reviewStatus: "APPROVED",
          reviewer,
          reviewerVerdict: "PASS",
          issues: []
        });
      }
    }
  }
  return witnesses;
}

function completeCandidateInput(scenario) {
  const exact = {
    visible: true,
    gameId: "gam_watch_001",
    score: { home: 78, away: 71 }
  };
  const beforeRecord = { games: 0, wins: 0, losses: 0 };
  const afterRecord = { games: 1, wins: 1, losses: 0 };
  const record = {
    before: beforeRecord,
    after: afterRecord,
    relaunch: afterRecord
  };
  const stats = {
    visible: true,
    exactControlledProgram: true,
    gamesDelta: 1,
    boxScoreTotalsApplied: true,
    afterEqualsRelaunch: true
  };
  const before = snapshot();
  const afterFirst = snapshot({
    clockSecondsRemaining: 960,
    homeScore: 6,
    homePossessions: 5,
    awayPossessions: 5,
    playLogCount: 8,
    latestPlay: "16:00 Home defensive rebound"
  });
  const rapidAfter = snapshot({
    clockSecondsRemaining: 840,
    homeScore: 8,
    awayScore: 5,
    homePossessions: 7,
    awayPossessions: 7,
    playLogCount: 12,
    latestPlay: "14:00 Away makes three"
  });
  return {
    scenario,
    identity: identity(),
    segments: { before, afterFirst },
    rapidActivation: {
      before: afterFirst,
      after: rapidAfter,
      settled: rapidAfter,
      gestureClickCount: 2,
      acceptedTransitions: 1,
      stableAfterSettlement: true,
      expectedPossessionDelta: 4,
      observedPossessionDelta: 4
    },
    controls: {
      revealVisible: true,
      finishVisible: true,
      cancelVisible: true,
      prohibitedVisibleCount: 0
    },
    final: {
      gameId: "gam_watch_001",
      dataFlowStep: "recap",
      dataGameState: "persisted",
      playerLineCount: 24,
      boxScoreTotalsMatch: true,
      latestPlay: "Game ended 78-71.",
      gestureClickCount: 2,
      finishRequestCount: 1,
      lateErrorVisible: false,
      teamBoxCount: 2,
      homeScore: 78,
      awayScore: 71,
      scheduleScoreMatches: true,
      relaunchScoreMatches: true
    },
    downstream: {
      recap: exact,
      boxScore: exact,
      schedule: { ...exact, status: "final", rowsForGame: 1 },
      record,
      standings: record,
      teamStatistics: stats,
      playerStatistics: { ...stats, participantCount: 24 },
      history: { ...exact, rowsForGame: 1 },
      relaunch: {
        recapGameId: exact.gameId,
        boxScoreGameId: exact.gameId,
        score: exact.score
      },
      navigationUsedVisibleControls: true
    },
    persistence: persistence(),
    visuals: approvedVisuals(scenario),
    diagnostics: cleanDiagnostics(),
    cleanup: cleanCleanup(),
    trace: cleanTrace(),
    implementer: "implementation-agent"
  };
}

function syntheticFingerprints() {
  return {
    schemaVersion: 2,
    generatedAt: "2026-08-04T12:00:00.000Z",
    source: { sha256: SHA_A },
    build: {
      sha256: SHA_B,
      toolchain: { node: process.version },
      outputs: [
        {
          path: "synthetic/CBB.app",
          kind: "tree-sha256",
          sha256: SHA_C,
          entryCount: 10,
          byteCount: 100
        }
      ]
    },
    evidence: {
      sha256: SHA_D,
      fixture: {
        path: "packages/test-fixtures/golden/v1/manifest.json",
        sha256: SHA_A
      },
      scenario: {
        path: "quality/scenarios/loop004-watch-completion.json",
        sha256: SHA_B
      },
      environment: {
        viewport: "loop004-five-viewports-four-zooms-four-states",
        inputMode: "playwright-visible-control-over-packaged-electron-cdp",
        evidenceSchemaVersion: 2
      }
    }
  };
}

describe("LOOP-004 packaged Watch harness contract", () => {
  it("validates the canonical Watch journey, evidence set, and visual matrix", async () => {
    const scenario = await scenarioContract();
    assert.equal(scenario.journey.length, 7);
    assert.deepEqual(scenario.requiredEvidence, [
      "R",
      "P",
      "A",
      "C",
      "V",
      "F",
      "M"
    ]);
    assert.equal(
      scenario.visualMatrix.states.length *
        scenario.visualMatrix.viewports.length *
        scenario.visualMatrix.zoomPercents.length,
      80
    );
  });

  it("indexes and exactly decodes the Watch fixture from the real canonical members manifest", async () => {
    const scenario = await scenarioContract();
    const goldenRoot = join(
      REPOSITORY_ROOT,
      "packages/test-fixtures/golden/v1"
    );
    const manifest = JSON.parse(
      await readFile(join(goldenRoot, "manifest.json"), "utf8")
    );
    assert.equal(manifest.files, undefined);
    assert.ok(Array.isArray(manifest.members));
    const member = indexGoldenMembers(manifest).get(
      scenario.fixture.goldenMember
    );
    assert.ok(member);
    assert.equal(member.relativePath, scenario.fixture.goldenMember);
    assert.equal(member.format, "gzip");
    assert.equal(member.exactDecode, true);
    const compressed = await readFile(join(goldenRoot, member.relativePath));
    assert.equal(
      createHash("sha256").update(compressed).digest("hex"),
      member.sha256
    );
    assert.equal(
      createHash("sha256").update(gunzipSync(compressed)).digest("hex"),
      member.sourceSha256
    );
  });

  it("parses only declared options and keeps preflight outside immutable acceptance", () => {
    assert.deepEqual(
      parseArguments([
        "--mode=preflight",
        "--scratch-root=/tmp/loop004",
        "--full-visual-matrix",
        `--package-sha256=${SHA_A}`
      ]),
      {
        mode: "preflight",
        "scratch-root": "/tmp/loop004",
        "full-visual-matrix": true,
        "package-sha256": SHA_A
      }
    );
    assert.throws(
      () => parseArguments(["--direct-native-command"]),
      /Unknown argument/
    );
    const layout = resolveRunLayout({
      mode: "preflight",
      scratchRoot: "/tmp/loop004",
      runId: "preflight-20260804t120102003z"
    });
    assert.equal(layout.resultName, "loop004-preflight-summary.json");
    assert.equal(layout.immutable, false);
    assert.ok(!layout.runDirectory.includes("artifacts/acceptance"));
    assert.throws(
      () =>
        resolveRunLayout({
          mode: "preflight",
          scratchRoot: join(REPOSITORY_ROOT, "artifacts/acceptance/scratch")
        }),
      /false|assert/i
    );
  });

  it("creates stable producer/reviewer IDs and requires frozen certification coordinates", () => {
    const date = new Date("2026-08-04T12:01:02.003Z");
    assert.equal(preflightRunId(date), "preflight-20260804t120102003z");
    const runId = certificationRunId("producer", date);
    const layout = resolveRunLayout({
      mode: "certification",
      buildFingerprint: SHA_B,
      evidenceFingerprint: SHA_D,
      packageSha256: SHA_C,
      runId,
      sourceFrozen: true
    });
    assert.equal(layout.immutable, true);
    assert.ok(layout.runDirectory.endsWith(`LOOP-004/${SHA_D}/${runId}`));
    assert.throws(
      () =>
        resolveRunLayout({
          mode: "certification",
          buildFingerprint: SHA_B,
          evidenceFingerprint: SHA_D,
          packageSha256: SHA_C,
          runId,
          sourceFrozen: false
        }),
      /source-frozen/
    );
  });

  it("fails closed on every missing or mismatched exact-game identity", () => {
    assert.equal(evaluateExactIdentity(identity()).passed, true);
    for (const field of [
      "homeSelectedGameId",
      "homeRequestedGameId",
      "scheduleSelectedGameId",
      "scheduleRequestedGameId",
      "sessionGameId",
      "scheduleFinalGameId",
      "reopenedRecapGameId",
      "relaunchRecapGameId"
    ]) {
      assert.equal(
        evaluateExactIdentity({ ...identity(), [field]: "" }).passed,
        false,
        field
      );
    }
    assert.equal(
      evaluateExactIdentity({ ...identity(), relaunchRecapGameId: "gam_wrong" })
        .passed,
      false
    );
    assert.equal(
      evaluateExactIdentity({ ...identity(), startClickCount: 2 }).passed,
      false
    );
  });

  it("requires monotonic clock, score, possessions, and visible play-log evidence", () => {
    const before = snapshot();
    const after = snapshot({
      clockSecondsRemaining: 960,
      homeScore: 7,
      homePossessions: 5,
      awayPossessions: 5,
      playLogCount: 8,
      latestPlay: "16:00 Home makes three"
    });
    assert.equal(evaluateSegmentProgression(before, after).passed, true);
    assert.equal(
      evaluateSegmentProgression(before, {
        ...after,
        clockSecondsRemaining: 1_080
      }).passed,
      false
    );
    assert.equal(
      evaluateSegmentProgression(before, { ...after, homeScore: 3 }).passed,
      false
    );
    assert.equal(
      evaluateSegmentProgression(before, { ...after, awayPossessions: 2 })
        .passed,
      false
    );
    assert.equal(
      evaluateSegmentProgression(before, {
        ...after,
        playLogCount: before.playLogCount,
        latestPlay: before.latestPlay
      }).passed,
      false
    );
    assert.equal(
      evaluateSegmentProgression(before, { ...after, visibleError: "Conflict" })
        .passed,
      false
    );
  });

  it("rejects double-accepted or unsettled rapid activation", () => {
    const before = snapshot();
    const after = snapshot({
      clockSecondsRemaining: 960,
      playLogCount: 8,
      latestPlay: "16:00 turnover",
      homePossessions: 5,
      awayPossessions: 5
    });
    const witness = {
      before,
      after,
      gestureClickCount: 2,
      acceptedTransitions: 1,
      stableAfterSettlement: true,
      expectedPossessionDelta: 4,
      observedPossessionDelta: 4
    };
    assert.equal(evaluateRapidActivation(witness).passed, true);
    assert.equal(
      evaluateRapidActivation({ ...witness, acceptedTransitions: 2 }).passed,
      false
    );
    assert.equal(
      evaluateRapidActivation({ ...witness, stableAfterSettlement: false })
        .passed,
      false
    );
    assert.equal(
      evaluateRapidActivation({ ...witness, observedPossessionDelta: 8 })
        .passed,
      false
    );
  });

  it("treats Ready as pre-tip and requires strictly advancing regulation play", () => {
    assert.equal(parseWatchPhase("READY"), 0);
    assert.equal(parseWatchPhase("Period 1"), 1);
    assert.equal(parseWatchPhase("PERIOD 2"), 2);
    for (const phase of [
      "",
      "Period 0",
      "Final",
      "Loading Period 1",
      "Ready to load"
    ]) {
      assert.throws(() => parseWatchPhase(phase));
    }
    const ready = snapshot({
      period: 0,
      clockSecondsRemaining: 0,
      homeScore: 0,
      awayScore: 0,
      homePossessions: 0,
      awayPossessions: 0,
      playLogCount: 0,
      latestPlay: ""
    });
    assert.equal(evaluateSegmentProgression(ready, snapshot()).passed, true);
    assert.equal(evaluateSegmentProgression(ready, ready).passed, false);
  });

  it("requires a persisted recap, terminal play, exact game, reconciled box and one successful finish", async () => {
    const { identity: game, final } = completeCandidateInput(
      await scenarioContract()
    );
    assert.equal(evaluateWatchFinal(final, game.sessionGameId).passed, true);
    for (const override of [
      { gameId: "other" },
      { dataGameState: "complete" },
      { dataGameState: "complete-unpersisted" },
      { latestPlay: "Game ended 71-78." },
      { finishRequestCount: 2 },
      { lateErrorVisible: true },
      { playerLineCount: 0 },
      { boxScoreTotalsMatch: false },
      { homeScore: NaN }
    ]) {
      assert.equal(
        evaluateWatchFinal({ ...final, ...override }, game.sessionGameId)
          .passed,
        false
      );
    }
  });

  it("reflows the effective CSS viewport at zoom and rejects reused image bytes", async () => {
    assert.deepEqual(watchZoomMetrics({ width: 1280, height: 800 }, 200), {
      width: 640,
      height: 400,
      deviceScaleFactor: 2,
      mobile: false
    });
    const scenario = await scenarioContract();
    const visuals = approvedVisuals(scenario);
    const clipped = structuredClone(visuals);
    clipped[1].imageSize.width = 640;
    assert.equal(
      evaluateVisualWitnesses(scenario, clipped, "implementation-agent").passed,
      false
    );
    const unscaled = structuredClone(visuals);
    unscaled[1].deviceScaleFactor = 1;
    assert.equal(
      evaluateVisualWitnesses(scenario, unscaled, "implementation-agent")
        .passed,
      false
    );
    visuals[1].sha256 = visuals[0].sha256;
    assert.ok(
      evaluateVisualWitnesses(
        scenario,
        visuals,
        "implementation-agent"
      ).failures.some((failure) => failure.startsWith("DUPLICATE_ZOOM_IMAGE:"))
    );
  });

  it("requires before/after/relaunch P witnesses after complete process shutdown", () => {
    assert.equal(evaluatePersistence(persistence()).passed, true);
    assert.equal(
      evaluatePersistence({
        ...persistence(),
        after: { sha256: SHA_A, entryCount: 1, byteCount: 10 }
      }).passed,
      false
    );
    assert.equal(
      evaluatePersistence({
        ...persistence(),
        afterRelaunch: { sha256: SHA_C, entryCount: 3, byteCount: 20 }
      }).passed,
      false
    );
    assert.equal(
      evaluatePersistence({ ...persistence(), firstProcessFullyStopped: false })
        .passed,
      false
    );
    assert.equal(
      evaluatePersistence({ ...persistence(), afterRelaunch: undefined })
        .passed,
      false
    );
  });

  it("requires all 80 manually approved visual witnesses and rejects self-review", async () => {
    const scenario = await scenarioContract();
    const visuals = approvedVisuals(scenario);
    assert.deepEqual(
      evaluateVisualWitnesses(scenario, visuals, "implementation-agent"),
      {
        passed: true,
        failures: [],
        expectedCount: 80,
        actualCount: 80
      }
    );
    assert.equal(
      evaluateVisualWitnesses(
        scenario,
        visuals.slice(1),
        "implementation-agent"
      ).passed,
      false
    );
    const selfReviewed = structuredClone(visuals);
    for (const witness of selfReviewed)
      witness.reviewer = "implementation-agent";
    assert.equal(
      evaluateVisualWitnesses(scenario, selfReviewed, "implementation-agent")
        .passed,
      false
    );
    const pendingReview = structuredClone(visuals);
    pendingReview[0].reviewStatus = "PENDING";
    pendingReview[0].reviewerVerdict = null;
    assert.equal(
      evaluateVisualWitnesses(scenario, pendingReview, "implementation-agent")
        .passed,
      false
    );
  });

  it("fails dirty diagnostics, shortcuts, and incomplete or forced teardown", () => {
    assert.equal(evaluateDiagnostics(cleanDiagnostics()).passed, true);
    assert.equal(
      evaluateDiagnostics({
        ...cleanDiagnostics(),
        consoleMessages: [{ type: "error", text: "boom" }]
      }).passed,
      false
    );
    assert.equal(evaluateShortcutClaims(cleanTrace()).passed, true);
    assert.equal(
      evaluateShortcutClaims({ ...cleanTrace(), directNativeCommandCalls: 1 })
        .passed,
      false
    );
    assert.equal(evaluateCleanup(cleanCleanup()).passed, true);
    assert.equal(
      evaluateCleanup({ launches: cleanCleanup().launches.slice(0, 1) }).passed,
      false
    );
    const forcedCleanup = cleanCleanup();
    forcedCleanup.launches[0].forced = true;
    forcedCleanup.launches[0].portClosed = false;
    assert.equal(evaluateCleanup(forcedCleanup).passed, false);
  });

  it("maps the attached Watch observations without certifying a preflight capture", async () => {
    const scenario = await scenarioContract();
    const input = completeCandidateInput(scenario);
    const contract = buildWatchCompletionContract(input, SHA_A);
    assert.equal(contract.packageSha256, SHA_A);
    assert.equal(
      contract.branch.identity.historyGameId,
      input.downstream.history.gameId
    );
    assert.equal(
      contract.branch.persistence.relaunch.sha256,
      input.persistence.afterRelaunch.sha256
    );
    assert.equal(contract.segments[2], input.rapidActivation.settled);
    assert.equal(contract.rapidActivation[1].acceptedFinishes, 1);
    const visuals = input.visuals.filter(
      (v) =>
        v.viewport.width === 1280 &&
        v.viewport.height === 800 &&
        v.zoomPercent === 100
    );
    for (const visual of visuals) {
      visual.reviewStatus = "PENDING";
      visual.reviewer = null;
      visual.reviewerVerdict = null;
    }
    const preflight = {
      ...input,
      preflight: true,
      fullVisualMatrix: false,
      visuals
    };
    assert.equal(evaluateWatchPreflight(preflight).passed, true);
    assert.equal(evaluateWatchCandidate(preflight).passed, false);
    assert.equal(
      evaluateWatchPreflight({ ...preflight, fullVisualMatrix: true }).passed,
      false
    );
    assert.equal(
      evaluateWatchPreflight({ ...preflight, visuals: visuals.slice(1) })
        .passed,
      false
    );
    assert.equal(
      evaluateWatchPreflight({ ...preflight, downstream: undefined }).passed,
      false
    );
    input.downstream.history.gameId = "wrong-game";
    assert.equal(evaluateWatchPreflight(preflight).passed, false);
    assert.equal(
      buildWatchCompletionContract(input, SHA_A).branch.identity.historyGameId,
      "wrong-game"
    );
  });

  it("accepts only a complete candidate and rejects an inapplicable Watch coaching control", async () => {
    const scenario = await scenarioContract();
    const input = completeCandidateInput(scenario);
    assert.equal(evaluateWatchCandidate(input).passed, true);
    assert.equal(
      evaluateWatchCandidate({
        ...input,
        controls: { ...input.controls, prohibitedVisibleCount: 1 }
      }).passed,
      false
    );
    assert.equal(
      evaluateWatchCandidate({
        ...input,
        final: { ...input.final, relaunchScoreMatches: false }
      }).passed,
      false
    );
  });

  it("assembles a strict schema-v2 producer bundle with all R/P/A/C/V/M/F references", async () => {
    const scenario = await scenarioContract();
    const candidateInput = completeCandidateInput(scenario);
    const candidate = evaluateWatchCandidate(candidateInput);
    const fingerprints = syntheticFingerprints();
    const runId = "producer-certification-20260804t120102003z";
    const layout = resolveRunLayout({
      mode: "certification",
      buildFingerprint: fingerprints.build.sha256,
      evidenceFingerprint: fingerprints.evidence.sha256,
      packageSha256: SHA_C,
      runId,
      sourceFrozen: true
    });
    const result = {
      fixture: {
        member: scenario.fixture.goldenMember,
        decodedSha256: SHA_A,
        bytes: 10
      },
      identity: candidateInput.identity,
      controls: candidateInput.controls,
      segments: candidateInput.segments,
      rapidActivation: candidateInput.rapidActivation,
      final: candidateInput.final,
      downstream: candidateInput.downstream,
      persistence: candidateInput.persistence,
      visuals: candidateInput.visuals,
      semanticSnapshots: [],
      diagnostics: candidateInput.diagnostics,
      cleanup: candidateInput.cleanup,
      trace: candidateInput.trace
    };
    const packageDescriptor = {
      path: "synthetic/CBB.app",
      digestKind: "tree-sha256",
      sha256: SHA_C,
      entryCount: 10,
      byteCount: 100
    };
    const bundle = buildCertificationBundle({
      layout,
      scenario,
      result,
      candidate,
      fingerprints,
      packageDescriptor,
      executablePath: "synthetic/CBB.app/Contents/MacOS/CBB",
      registryTask: {
        id: "LOOP-004",
        dependencies: ["LOOP-002"],
        requiredEvidence: ["R", "P", "A", "C", "V", "F", "M"],
        scope: {
          owned: ["task://LOOP-004"],
          dependent: ["task://LOOP-002"]
        }
      },
      dependencyReference: {
        taskId: "LOOP-002",
        ledgerId: "loop002-current-acceptance",
        manifestSha256: SHA_A
      },
      implementer: "implementation-agent"
    });
    assert.equal(bundle.manifest.verdict, "IN_REVIEW");
    assert.deepEqual(Object.keys(bundle.manifest.evidence), [
      "R",
      "P",
      "A",
      "C",
      "V",
      "F",
      "M"
    ]);
    assert.equal(validateCertificationBundleContract(layout, bundle), bundle);
    const schema = JSON.parse(
      await readFile(
        join(REPOSITORY_ROOT, "quality/schemas/evidence-manifest.schema.json"),
        "utf8"
      )
    );
    const schemaValidator = new Ajv2020({
      allErrors: true,
      strict: false,
      validateFormats: false
    }).compile(schema);
    assert.equal(
      schemaValidator(bundle.manifest),
      true,
      JSON.stringify(schemaValidator.errors)
    );
    const tampered = structuredClone(bundle);
    tampered.manifest.evidence.P[0].sha256 = SHA_C;
    assert.throws(() => validateCertificationBundleContract(layout, tampered));
  });

  it("keeps the executable journey on semantic visible controls without bridge shortcuts", async () => {
    const source = await readFile(
      join(
        REPOSITORY_ROOT,
        "tools/verification/loop004-packaged-watch-harness.mjs"
      ),
      "utf8"
    );
    for (const visibleControl of [
      "Home exact game preview",
      "Schedule exact game preview",
      "Start Watch",
      "Reveal next segment",
      "Sim to final",
      "Save final when presented",
      "Open exact box score"
    ]) {
      assert.match(source, new RegExp(visibleControl));
    }
    assert.match(source, /click\(\{ clickCount: 2, delay: 0 \}\)/);
    assert.doesNotMatch(source, /window\.cbb|preview\/api|nativeCommand\s*\(/);
    assert.doesNotMatch(source, /mouse\.click|force:\s*true/);
  });
});
