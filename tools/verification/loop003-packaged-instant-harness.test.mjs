import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { gunzipSync } from "node:zlib";

import {
  REPOSITORY_ROOT,
  SCENARIO_PATH,
  addZeroShortcutFingerprintClaims,
  buildCombinedCompletionContract,
  buildCertificationBundle,
  certificationRunId,
  evaluateCaseResult,
  evaluateCleanup,
  evaluateDiagnostics,
  evaluateExactIdentity,
  evaluateOnePlayObservation,
  evaluatePersistenceWitnesses,
  parseArguments,
  prepareRunDirectory,
  readPersistenceWitness,
  resolveRunLayout,
  validateCertificationBundleContract,
  validateScenario,
  writeRunResult
} from "./loop003-packaged-instant-harness.mjs";

const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);
const SHA_C = "c".repeat(64);
const SHA_D = "d".repeat(64);
const GAME_ID = "game-due-001";
const SEASON_ID = "season-2026";

const cleanDiagnostics = () => ({
  consoleMessages: [],
  pageErrors: [],
  failedRequests: [],
  errorResponses: [],
  crashes: []
});

const cleanCleanup = (phase) => ({
  phase,
  pid: phase === "initial" ? 101 : 102,
  port: phase === "initial" ? 9101 : 9102,
  profilePath: "/tmp/loop003-combined/profile",
  processExited: true,
  portClosed: true,
  profileInsideRunRoot: true,
  forwardingProcessesStarted: 0,
  forced: false
});

function combinedCompletionWitness() {
  const exactSurface = {
    visible: true,
    gameId: GAME_ID,
    score: { home: 77, away: 71 }
  };
  const record = {
    before: { games: 10, wins: 6, losses: 4 },
    after: { games: 11, wins: 7, losses: 4 },
    relaunch: { games: 11, wins: 7, losses: 4 }
  };
  return {
    final: {
      gameId: GAME_ID,
      state: "complete",
      official: true,
      score: { home: 77, away: 71 },
      teamBoxCount: 2,
      playerLineCount: 18,
      boxScoreTotalsMatch: true
    },
    persistence: {
      before: { sha256: SHA_A, processFullyStopped: true },
      after: { sha256: SHA_B, processFullyStopped: true },
      relaunch: { sha256: SHA_B, processFullyStopped: true }
    },
    downstream: {
      recap: { ...exactSurface },
      boxScore: { ...exactSurface },
      schedule: {
        ...exactSurface,
        status: "final",
        rowsForGame: 1
      },
      record,
      standings: structuredClone(record),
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
      history: { ...exactSurface, rowsForGame: 1 },
      relaunch: {
        recapGameId: GAME_ID,
        boxScoreGameId: GAME_ID,
        score: { home: 77, away: 71 }
      },
      navigationUsedVisibleControls: true
    },
    rapidActivation: [
      {
        action: "Start Instant or Play Instant",
        attempts: 2,
        acceptedStarts: 1,
        acceptedFinishes: 1,
        duplicateFinals: 0,
        lateErrorOverwrite: false,
        settled: true
      }
    ],
    shortcuts: {
      inputMode: "playwright-visible-control-over-packaged-electron-cdp",
      directMutationCalls: 0,
      directStateInjections: 0,
      directNativeCommandCalls: 0,
      directBridgeCalls: 0,
      shortcutCalls: 0,
      databaseMutationsWhileRunning: 0,
      browserStorageInjections: 0
    }
  };
}

const identityObservation = (activationKind = "single-pointer") => ({
  activationKind,
  activationAttemptCount: activationKind === "rapid-keyboard-repeat" ? 2 : 1,
  startRequestCount: 1,
  finishRequestCount: 1,
  selectedGameId: GAME_ID,
  requestedGameId: GAME_ID,
  sessionGameId: GAME_ID,
  analyticsGameId: GAME_ID,
  finalScoreboardGameId: GAME_ID,
  storedGameDestination: `recap:${SEASON_ID}:${GAME_ID}`,
  officialFinalVisible: true,
  boxScoreVisible: true,
  separateSaveFinalVisible: false,
  lateErrorVisible: false
});

const witnesses = () => ({
  before: {
    logicalDigest: SHA_A,
    resultCount: 4,
    controlledRecordGames: 10,
    resultGameIds: ["older-game"]
  },
  after: {
    logicalDigest: SHA_B,
    resultCount: 5,
    controlledRecordGames: 11,
    resultGameIds: ["older-game", GAME_ID],
    selectedResultRows: 1,
    selectedGame: {
      gameId: GAME_ID,
      status: "final",
      result: { winner: "home" }
    },
    selectedResult: { authoritativeDigest: SHA_C, analyticsDigest: SHA_D }
  },
  relaunch: {
    logicalDigest: SHA_B,
    resultCount: 5,
    controlledRecordGames: 11,
    resultGameIds: ["older-game", GAME_ID],
    selectedResultRows: 1,
    selectedGame: {
      gameId: GAME_ID,
      status: "final",
      result: { winner: "home" }
    },
    selectedResult: { authoritativeDigest: SHA_C, analyticsDigest: SHA_D }
  }
});

const resultFor = (contract) => {
  const observation = identityObservation(contract.activation);
  const persistence = witnesses();
  const flowEvaluation = evaluateOnePlayObservation(observation);
  const persistenceEvaluation = evaluatePersistenceWitnesses({
    ...persistence,
    gameId: GAME_ID
  });
  const diagnostics = cleanDiagnostics();
  const diagnosticsEvaluation = evaluateDiagnostics(diagnostics);
  const provisional = {
    caseId: contract.caseId,
    entry: contract.entry,
    mode: "instant",
    activation: contract.activation,
    fixture: { sourceSha256: SHA_C },
    selected: { selectedGameId: GAME_ID },
    flow: observation,
    flowEvaluation,
    persistence,
    persistenceEvaluation,
    relaunch: { exactScheduleFinal: true, exactRecapOpened: true },
    diagnostics,
    diagnosticsEvaluation,
    cleanup: [cleanCleanup("initial"), cleanCleanup("relaunch")],
    captures: []
  };
  const evaluation = evaluateCaseResult(provisional);
  return { ...provisional, passed: evaluation.passed, evaluation };
};

async function loadScenario() {
  return validateScenario(JSON.parse(await readFile(SCENARIO_PATH, "utf8")));
}

function certificationFixtures(scenario, role = "producer") {
  const packagePath = "output/loop003/CBB Dynasty.app";
  const runId = certificationRunId(role, new Date("2026-08-04T17:00:00.000Z"));
  const layout = resolveRunLayout({
    mode: "certification",
    repositoryRoot: REPOSITORY_ROOT,
    sourceFrozen: true,
    buildFingerprint: SHA_B,
    evidenceFingerprint: SHA_C,
    packageSha256: SHA_D,
    runId
  });
  const fingerprints = {
    schemaVersion: 1,
    generatedAt: "2026-08-04T17:00:00.000Z",
    source: { sha256: SHA_A },
    build: {
      sha256: SHA_B,
      toolchain: { node: "24.1.0" },
      outputs: [{ path: packagePath, kind: "tree-sha256", sha256: SHA_D }]
    },
    evidence: {
      sha256: SHA_C,
      fixture: { path: scenario.fixture.goldenManifest, sha256: SHA_A },
      scenario: { path: SCENARIO_PATH, sha256: SHA_B },
      environment: {
        viewport: "packaged-electron-native-window",
        inputMode: "playwright-visible-control-over-packaged-electron-cdp",
        evidenceSchemaVersion: 2,
        directMutationCalls: 0,
        directStateInjections: 0,
        directNativeCommandCalls: 0,
        shortcutCalls: 0
      }
    }
  };
  const results = scenario.cases.map(resultFor);
  const bundle = buildCertificationBundle({
    layout,
    scenario,
    results,
    fingerprints,
    packageDescriptor: {
      path: packagePath,
      digestKind: "tree-sha256",
      sha256: SHA_D
    },
    executablePath: `${packagePath}/Contents/MacOS/CBB Dynasty`,
    registryTask: {
      id: "LOOP-003",
      dependencies: ["LOOP-002"],
      requiredEvidence: ["R", "P", "A", "C", "F", "M"],
      scope: { owned: ["app://games/instant"], dependent: ["app://schedule"] }
    },
    dependencyReference: {
      taskId: "LOOP-002",
      ledgerId: "loop002-current-acceptance",
      manifestSha256: SHA_A
    },
    implementer: "loop003-implementer",
    reviewer: role === "producer" ? null : "loop003-independent-reviewer"
  });
  return { layout, fingerprints, results, bundle };
}

test("scenario declares the complete bounded LOOP-003 Instant slice", async () => {
  const scenario = await loadScenario();
  assert.deepEqual(scenario.requiredEvidence, ["R", "P", "A", "C", "F", "M"]);
  assert.deepEqual(
    scenario.cases.map(({ entry, activation }) => [entry, activation]),
    [
      ["Home", "single-pointer"],
      ["Schedule", "single-pointer"],
      ["Home", "rapid-keyboard-repeat"]
    ]
  );
  assert.equal(
    scenario.cases.every(
      (item) =>
        item.goldenMember === "regular-season-due-game/mode-instant.sqlite.gz"
    ),
    true
  );
});

test("combined completion output maps only observed Instant witnesses and fails closed when any required class is absent", async () => {
  const scenario = await loadScenario();
  const results = scenario.cases.map(resultFor);
  const rapid = results.find(
    (result) => result.activation === "rapid-keyboard-repeat"
  );
  rapid.combinedCompletionWitness = combinedCompletionWitness();
  const complete = buildCombinedCompletionContract({
    results,
    packageSha256: SHA_D,
    runRoot: "/tmp/loop003-combined"
  });
  assert.equal(
    complete.evaluation.passed,
    true,
    complete.evaluation.failures.join("\n")
  );
  assert.equal(complete.contract.mode, "instant");
  assert.equal(complete.contract.branch.identity.historyGameId, GAME_ID);
  assert.equal(complete.contract.rapidActivation[0].acceptedFinishes, 1);

  for (const field of [
    "final",
    "persistence",
    "downstream",
    "rapidActivation",
    "shortcuts"
  ]) {
    const missing = scenario.cases.map(resultFor);
    const missingRapid = missing.find(
      (result) => result.activation === "rapid-keyboard-repeat"
    );
    missingRapid.combinedCompletionWitness = combinedCompletionWitness();
    delete missingRapid.combinedCompletionWitness[field];
    const result = buildCombinedCompletionContract({
      results: missing,
      packageSha256: SHA_D,
      runRoot: "/tmp/loop003-combined"
    });
    assert.equal(result.evaluation.passed, false, field);
  }
});

test("the declared exact-decode golden member supports the stopped-process P witness", async () => {
  const scenario = await loadScenario();
  const goldenRoot = join(REPOSITORY_ROOT, "packages/test-fixtures/golden/v1");
  const manifest = JSON.parse(
    await readFile(join(goldenRoot, "manifest.json"), "utf8")
  );
  const member = manifest.members.find(
    (item) => item.relativePath === scenario.fixture.goldenMember
  );
  assert.ok(member);
  assert.equal(member.format, "gzip");
  assert.equal(member.exactDecode, true);

  const scratchRoot = await mkdtemp(join(tmpdir(), "loop003-golden-"));
  try {
    const databasePath = join(scratchRoot, "cbb-dynasty.sqlite");
    await writeFile(
      databasePath,
      gunzipSync(await readFile(join(goldenRoot, member.relativePath)))
    );
    const witness = readPersistenceWitness(databasePath);
    assert.match(witness.logicalDigest, /^[a-f0-9]{64}$/);
    assert.equal(Number.isInteger(witness.resultCount), true);
    assert.equal(Number.isInteger(witness.controlledRecordGames), true);
  } finally {
    await rm(scratchRoot, { recursive: true, force: true });
  }
});

test("identity contract requires every selected/request/session/analytics/scoreboard/recap ID", () => {
  assert.equal(evaluateExactIdentity(identityObservation()).passed, true);
  for (const field of [
    "selectedGameId",
    "requestedGameId",
    "sessionGameId",
    "analyticsGameId",
    "finalScoreboardGameId",
    "storedGameDestination"
  ]) {
    const observation = identityObservation();
    delete observation[field];
    assert.equal(evaluateExactIdentity(observation).passed, false, field);
  }
  const mismatch = identityObservation();
  mismatch.analyticsGameId = "wrong-game";
  assert.match(
    evaluateExactIdentity(mismatch).failures.join("\n"),
    /IDENTITY_MISMATCH/
  );
});

test("one visible Instant action rejects an extra start, finish, save, or late overwrite", () => {
  assert.equal(evaluateOnePlayObservation(identityObservation()).passed, true);
  assert.equal(
    evaluateOnePlayObservation(identityObservation("rapid-keyboard-repeat"))
      .passed,
    true
  );
  for (const mutation of [
    (item) => (item.startRequestCount = 2),
    (item) => (item.finishRequestCount = 2),
    (item) => (item.activationAttemptCount = 3),
    (item) => (item.separateSaveFinalVisible = true),
    (item) => (item.lateErrorVisible = true)
  ]) {
    const observation = identityObservation();
    mutation(observation);
    assert.equal(evaluateOnePlayObservation(observation).passed, false);
  }
});

test("P witnesses require one result, one record game, one final row, and a stable full relaunch", () => {
  const valid = witnesses();
  assert.equal(
    evaluatePersistenceWitnesses({ ...valid, gameId: GAME_ID }).passed,
    true
  );
  const mutations = [
    (item) => delete item.after.logicalDigest,
    (item) => (item.after.resultCount = item.before.resultCount + 2),
    (item) =>
      (item.after.controlledRecordGames =
        item.before.controlledRecordGames + 2),
    (item) => (item.after.selectedResultRows = 0),
    (item) => (item.relaunch.logicalDigest = SHA_D),
    (item) => (item.relaunch.resultCount += 1),
    (item) => (item.after.selectedGame.status = "scheduled")
  ];
  for (const mutation of mutations) {
    const invalid = witnesses();
    mutation(invalid);
    assert.equal(
      evaluatePersistenceWitnesses({ ...invalid, gameId: GAME_ID }).passed,
      false
    );
  }
});

test("diagnostic and teardown contracts fail closed", () => {
  assert.equal(evaluateDiagnostics(cleanDiagnostics()).passed, true);
  for (const field of Object.keys(cleanDiagnostics())) {
    const missing = cleanDiagnostics();
    delete missing[field];
    assert.equal(evaluateDiagnostics(missing).passed, false, field);
  }
  const dirty = cleanDiagnostics();
  dirty.consoleMessages.push({ type: "error", text: "boom" });
  assert.equal(evaluateDiagnostics(dirty).passed, false);

  assert.equal(evaluateCleanup(cleanCleanup("initial")).passed, true);
  for (const mutation of [
    (item) => (item.processExited = false),
    (item) => (item.portClosed = false),
    (item) => (item.profileInsideRunRoot = false),
    (item) => (item.forwardingProcessesStarted = 1),
    (item) => (item.forced = true)
  ]) {
    const cleanup = cleanCleanup("initial");
    mutation(cleanup);
    assert.equal(evaluateCleanup(cleanup).passed, false);
  }
});

test("case result requires two clean process lifecycles and exact relaunch navigation", async () => {
  const scenario = await loadScenario();
  const valid = resultFor(scenario.cases[0]);
  assert.equal(valid.passed, true);

  const oneCleanup = structuredClone(valid);
  oneCleanup.cleanup.pop();
  assert.equal(evaluateCaseResult(oneCleanup).passed, false);

  const wrongRecap = structuredClone(valid);
  wrongRecap.relaunch.exactRecapOpened = false;
  assert.equal(evaluateCaseResult(wrongRecap).passed, false);
});

test("preflight layout stays disposable and certification layout is fingerprinted and immutable", async () => {
  const scratchRoot = await mkdtemp(join(tmpdir(), "loop003-contract-"));
  try {
    const preflight = resolveRunLayout({
      mode: "preflight",
      repositoryRoot: REPOSITORY_ROOT,
      scratchRoot,
      runId: "preflight-20260804t170000000z"
    });
    assert.equal(preflight.resultName, "preflight-summary.json");
    assert.equal(preflight.runDirectory.startsWith(resolve(scratchRoot)), true);
    assert.equal(
      preflight.runDirectory.includes("artifacts/acceptance"),
      false
    );
    await prepareRunDirectory(preflight);
    await writeRunResult(preflight, { verdict: "PASS_CANDIDATE" });
    await assert.rejects(() =>
      writeRunResult(preflight, { verdict: "PASS_CANDIDATE" })
    );

    const certification = resolveRunLayout({
      mode: "certification",
      repositoryRoot: REPOSITORY_ROOT,
      sourceFrozen: true,
      buildFingerprint: SHA_B,
      evidenceFingerprint: SHA_C,
      packageSha256: SHA_D,
      runId: "producer-certification-20260804t170000000z"
    });
    assert.equal(
      certification.runDirectory.endsWith(
        join("artifacts", "acceptance", "LOOP-003", SHA_C, certification.runId)
      ),
      true
    );
    assert.throws(() =>
      resolveRunLayout({
        mode: "certification",
        repositoryRoot: REPOSITORY_ROOT,
        sourceFrozen: false,
        buildFingerprint: SHA_B,
        evidenceFingerprint: SHA_C,
        packageSha256: SHA_D,
        runId: certification.runId
      })
    );
  } finally {
    await rm(scratchRoot, { recursive: true, force: true });
  }
});

test("schema-v2 certification bundle fails on missing P, shortcuts, extra counts, dirty diagnostics, or teardown", async () => {
  const scenario = await loadScenario();
  const { layout, bundle } = certificationFixtures(scenario);
  assert.equal(bundle.manifest.verdict, "IN_REVIEW");
  assert.doesNotThrow(() =>
    validateCertificationBundleContract(layout, bundle)
  );

  const mutations = [
    (item) => (item.manifest.evidence.P = []),
    (item) =>
      (item.supportingFiles["evidence/ui-action-trace.json"].shortcutCalls = 1),
    (item) =>
      (item.supportingFiles[
        "evidence/ui-action-trace.json"
      ].cases[0].startRequestCount = 2),
    (item) => item.manifest.console.errors.push({ text: "dirty" }),
    (item) => item.manifest.processLifecycle.remaining.push({ pid: 999 })
  ];
  for (const mutation of mutations) {
    const invalid = structuredClone(bundle);
    mutation(invalid);
    assert.throws(() => validateCertificationBundleContract(layout, invalid));
  }
});

test("independent-review bundle can reach PASS only with a different reviewer", async () => {
  const scenario = await loadScenario();
  const { layout, bundle } = certificationFixtures(
    scenario,
    "independent-review"
  );
  assert.equal(bundle.manifest.verdict, "PASS");
  assert.equal(
    bundle.manifest.review.independentReviewer,
    "loop003-independent-reviewer"
  );
  assert.doesNotThrow(() =>
    validateCertificationBundleContract(layout, bundle)
  );
});

test("argument and fingerprint helpers reject undeclared shortcuts", () => {
  assert.deepEqual(
    parseArguments([
      "--mode=preflight",
      "--source-frozen",
      "--scratch-root=/tmp/loop003"
    ]),
    { mode: "preflight", "source-frozen": true, "scratch-root": "/tmp/loop003" }
  );
  assert.throws(() => parseArguments(["--direct-state-injection=true"]));

  const withClaims = addZeroShortcutFingerprintClaims({
    evidence: {
      environment: { evidenceSchemaVersion: 2 },
      sha256: SHA_A
    },
    build: { sha256: SHA_B }
  });
  assert.deepEqual(
    {
      directMutationCalls: withClaims.evidence.environment.directMutationCalls,
      directStateInjections:
        withClaims.evidence.environment.directStateInjections,
      directNativeCommandCalls:
        withClaims.evidence.environment.directNativeCommandCalls,
      shortcutCalls: withClaims.evidence.environment.shortcutCalls
    },
    {
      directMutationCalls: 0,
      directStateInjections: 0,
      directNativeCommandCalls: 0,
      shortcutCalls: 0
    }
  );
});

test("harness source uses semantic visible controls and stopped-process read-only SQLite", async () => {
  const source = await readFile(
    join(
      dirname(SCENARIO_PATH),
      "../../tools/verification/loop003-packaged-instant-harness.mjs"
    ),
    "utf8"
  );
  assert.match(source, /getByRole\("button"/);
  assert.match(source, /getByRole\("radio"/);
  assert.match(source, /keyboard\.press\("Enter"\)/);
  assert.match(
    source,
    /new DatabaseSync\(databasePath, \{ readOnly: true \}\)/
  );
  assert.doesNotMatch(source, /\.run\s*\(/);
  assert.doesNotMatch(source, /\.exec\s*\(/);
  assert.doesNotMatch(
    source,
    /window\.cbb|invokeApi|localStorage|sessionStorage/
  );
  assert.doesNotMatch(source, /force:\s*true|mouse\.click/);
});
