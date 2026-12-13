import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

import {
  addZeroShortcutFingerprintClaims,
  assertExactIdentity,
  buildCertificationBundle,
  certificationRunId,
  evaluateBlockedObservation,
  evaluateCleanup,
  parseArguments,
  prepareRunDirectory,
  resolveRunLayout,
  validateScenario,
  validateCertificationBundleContract,
  validateStaleProof,
  writeRunResult
} from "./loop002-packaged-pregame-harness.mjs";
import {
  deriveBuildFingerprint,
  deriveEvidenceFingerprint
} from "../quality/lib/fingerprint.mjs";
import { sha256Bytes } from "../quality/lib/common.mjs";
import { validateManifest } from "../quality/lib/validator.mjs";

const REPOSITORY_ROOT = resolve(import.meta.dirname, "../..");
const SCENARIO_PATH = join(
  REPOSITORY_ROOT,
  "quality/scenarios/loop002-pregame-launch.json"
);
const HARNESS_PATH = join(
  REPOSITORY_ROOT,
  "tools/verification/loop002-packaged-pregame-harness.mjs"
);

async function temporaryRoot(t) {
  const root = await mkdtemp(join(tmpdir(), "cbb-loop002-contract-"));
  t.after(async () => rm(root, { recursive: true, force: true }));
  return root;
}

function syntheticFingerprints() {
  const sourceFingerprint = "1".repeat(64);
  const toolchain = {
    node: process.version,
    npm: "11.16.0",
    rustc: "rustc 1.97.1",
    cargo: "cargo 1.97.1",
    platform: `${process.platform}-${process.arch}`
  };
  const outputs = [
    {
      path: "synthetic/package.app",
      kind: "tree-sha256",
      sha256: "2".repeat(64),
      entryCount: 1,
      byteCount: 1
    }
  ];
  const buildFingerprint = deriveBuildFingerprint({
    sourceFingerprint,
    toolchain,
    outputs
  });
  const fixture = {
    path: "packages/test-fixtures/golden/v1/manifest.json",
    sha256: "3".repeat(64)
  };
  const scenario = {
    path: "quality/scenarios/loop002-pregame-launch.json",
    sha256: "4".repeat(64)
  };
  const environment = {
    viewport: "packaged-electron-native-window",
    inputMode: "playwright-visible-control-over-packaged-electron-cdp",
    evidenceSchemaVersion: 2
  };
  const fingerprints = {
    schemaVersion: 2,
    generatedAt: "2026-08-04T12:01:02.003Z",
    source: { sha256: sourceFingerprint },
    build: {
      sha256: buildFingerprint,
      toolchain,
      outputs
    },
    evidence: {
      sha256: deriveEvidenceFingerprint({
        buildFingerprint,
        fixture,
        scenario,
        environment
      }),
      fixture,
      scenario,
      environment
    }
  };
  return addZeroShortcutFingerprintClaims(fingerprints);
}

function syntheticResults({ reviewer = "implementer-agent" } = {}) {
  const cleanDiagnostics = {
    consoleMessages: [],
    pageErrors: [],
    failedRequests: [],
    errorResponses: [],
    crashes: []
  };
  const runtime = [
    ["due-home-instant", "start", "Home", "instant"],
    ["due-schedule-watch", "start", "Schedule", "watch"],
    ["due-home-live-coach", "start", "Home", "liveCoach"],
    ["future-home-no-blocker", "blocked", "Home", undefined],
    ["later-schedule-while-due", "blocked", "Schedule", undefined]
  ].map(([caseId, kind, entry, mode]) => ({
    caseId,
    kind,
    entry,
    mode,
    passed: true,
    fixture: { decodedSha256: "5".repeat(64), bytes: 42 },
    flow:
      kind === "start"
        ? { identity: { passed: true, gameId: "gam_00000001" } }
        : { blocked: { passed: true, failures: [] } },
    diagnostics: cleanDiagnostics,
    diagnosticsResult: { passed: true, failures: [], consoleErrors: [] },
    cleanup: {
      pid: 101,
      port: 9222,
      processExited: true,
      portClosed: true,
      evaluation: { passed: true, failures: [] }
    },
    captures: []
  }));
  return [
    ...runtime,
    {
      caseId: "stale-schedule-selection",
      kind: "contract",
      entry: "Schedule",
      passed: true,
      proof: {
        sha256: "6".repeat(64),
        content: {
          automated: {
            command: "node --test stale-contract.test.mjs",
            commandExitCode: 0
          },
          manual: {
            reviewer,
            reviewedAt: "2026-08-04T12:00:00.000Z",
            checks: {
              noFallbackToNextGame: true,
              adjacentDescribedReason: true,
              returnPath: true,
              zeroStartRequests: true
            }
          }
        }
      },
      diagnostics: cleanDiagnostics,
      diagnosticsResult: { passed: true, failures: [], consoleErrors: [] },
      cleanup: { notApplicable: true }
    }
  ];
}

describe("LOOP-002 packaged pregame harness contract", () => {
  it("accepts every declared digest-bearing CLI option", () => {
    assert.deepEqual(
      parseArguments([
        "--mode=preflight",
        "--package-sha256=" + "a".repeat(64),
        "--build-fingerprint=" + "b".repeat(64),
        "--evidence-fingerprint=" + "c".repeat(64),
        "--implementer=/root",
        "--source-frozen"
      ]),
      {
        mode: "preflight",
        "package-sha256": "a".repeat(64),
        "build-fingerprint": "b".repeat(64),
        "evidence-fingerprint": "c".repeat(64),
        implementer: "/root",
        "source-frozen": true
      }
    );
  });

  it("validates the complete scenario matrix and start-only boundary", async () => {
    const scenario = validateScenario(
      JSON.parse(await readFile(SCENARIO_PATH, "utf8"))
    );
    assert.equal(scenario.cases.length, 6);
    assert.deepEqual(
      scenario.cases
        .filter((item) => item.kind === "start")
        .map((item) => item.mode),
      ["instant", "watch", "liveCoach"]
    );
    assert.deepEqual(
      new Set(
        scenario.cases
          .filter((item) => item.kind === "start")
          .map((item) => item.entry)
      ),
      new Set(["Home", "Schedule"])
    );
    const stale = scenario.cases.find(
      (item) => item.caseId === "stale-schedule-selection"
    );
    assert.equal(stale.kind, "contract");
    assert.equal(stale.runtimeReachableWithoutInjection, false);
    assert.deepEqual(stale.evidenceClasses, ["A", "M"]);
    assert.match(scenario.scopeBoundary, /Start-session only/);
    assert.match(scenario.scopeBoundary, /later game-loop tasks/);
  });

  it("references only immutable members present in the golden manifest", async () => {
    const [scenario, goldenManifest] = await Promise.all([
      readFile(SCENARIO_PATH, "utf8").then(JSON.parse),
      readFile(
        join(REPOSITORY_ROOT, "packages/test-fixtures/golden/v1/manifest.json"),
        "utf8"
      ).then(JSON.parse)
    ]);
    assert.ok(Array.isArray(goldenManifest.members));
    const members = new Map(
      goldenManifest.members.map((item) => [item.relativePath, item])
    );
    for (const contract of scenario.cases) {
      for (const member of [contract.goldenMember].filter(Boolean)) {
        const golden = members.get(member);
        assert.ok(golden, `Golden manifest omitted ${member}`);
        assert.equal(golden.format, "gzip");
        assert.equal(golden.exactDecode, true);
        assert.match(golden.sha256, /^[a-f0-9]{64}$/);
        assert.match(golden.sourceSha256, /^[a-f0-9]{64}$/);
      }
    }
  });

  it("standardizes exact identity on the selected item, visible Start, and returned scoreboard", async () => {
    const scenario = JSON.parse(await readFile(SCENARIO_PATH, "utf8"));
    assert.match(
      scenario.observabilityContract.selectedGameId,
      /li\[data-game-id\]/
    );
    assert.match(
      scenario.observabilityContract.requestedGameId,
      /Start button/
    );
    assert.match(
      scenario.observabilityContract.requestedGameId,
      /data-game-id/
    );
    assert.match(
      scenario.observabilityContract.sessionGameId,
      /\.game-scoreboard\[data-game-id\]/
    );
    assert.match(
      scenario.observabilityContract.locatorRule,
      /accessible roles\/names/
    );
    assert.match(
      scenario.observabilityContract.locatorRule,
      /never the click locator/
    );
  });

  it("accepts only one click with equal selected, requested, and session game IDs", () => {
    assert.deepEqual(
      assertExactIdentity({
        selectedGameId: "gam_exact_42",
        requestedGameId: "gam_exact_42",
        sessionGameId: "gam_exact_42",
        startClickCount: 1,
        sessionStarted: true
      }),
      { passed: true, gameId: "gam_exact_42" }
    );
    assert.throws(
      () =>
        assertExactIdentity({
          selectedGameId: "gam_selected",
          requestedGameId: "gam_other",
          sessionGameId: "gam_selected",
          startClickCount: 1,
          sessionStarted: true
        }),
      /request identity did not match/
    );
    assert.throws(
      () =>
        assertExactIdentity({
          selectedGameId: "gam_selected",
          requestedGameId: "gam_selected",
          sessionGameId: "gam_other",
          startClickCount: 1,
          sessionStarted: true
        }),
      /session identity did not match/
    );
    assert.throws(
      () =>
        assertExactIdentity({
          selectedGameId: "gam_selected",
          requestedGameId: "gam_selected",
          sessionGameId: "gam_selected",
          startClickCount: 2,
          sessionStarted: true
        }),
      /exactly once/
    );
    assert.throws(
      () =>
        assertExactIdentity({
          selectedGameId: "gam_selected",
          requestedGameId: undefined,
          sessionGameId: "gam_selected",
          startClickCount: 1,
          sessionStarted: true
        }),
      /requires observable requestedGameId/
    );
  });

  it("requires adjacent described reasons and zero starts for blocked or stale selections", () => {
    const accepted = evaluateBlockedObservation({
      startClickCount: 0,
      sessionStarted: false,
      sessionGameId: undefined,
      controlVisible: true,
      controlDisabled: true,
      ariaDescribedBy: "live-game-launch-block-reason",
      descriptionAdjacent: true,
      descriptionText:
        "Pine Tech is not the matchup at tipoff. Open Coastal State from Home or Schedule to play the game currently due.",
      requiredText: [
        "Pine Tech",
        "Coastal State",
        "from Home or Schedule",
        "currently due"
      ]
    });
    assert.deepEqual(accepted, { passed: true, failures: [] });

    const rejected = evaluateBlockedObservation({
      startClickCount: 1,
      sessionStarted: true,
      sessionGameId: "gam_fallback",
      controlVisible: true,
      controlDisabled: false,
      ariaDescribedBy: undefined,
      descriptionAdjacent: false,
      descriptionText: "Unavailable",
      requiredText: ["Pine Tech", "Advance the calendar to day"]
    });
    assert.equal(rejected.passed, false);
    assert.ok(rejected.failures.includes("START_CLICKED"));
    assert.ok(rejected.failures.includes("SESSION_STARTED"));
    assert.ok(rejected.failures.includes("SESSION_ID_PRESENT"));
    assert.ok(rejected.failures.includes("CONTROL_NOT_DISABLED"));
    assert.ok(rejected.failures.includes("MISSING_ARIA_DESCRIBEDBY"));
    assert.ok(rejected.failures.includes("REASON_NOT_ADJACENT"));
    assert.ok(rejected.failures.includes("REASON_OMITS:Pine Tech"));
  });

  it("binds stale A+M proof to the frozen build/package and complete checklist", () => {
    const buildFingerprint = "a".repeat(64);
    const packageSha256 = "b".repeat(64);
    const proof = {
      schemaVersion: 1,
      taskId: "LOOP-002",
      buildFingerprint,
      packageSha256,
      automated: {
        passed: true,
        command: "node --test stale-contract.test.mjs",
        commandExitCode: 0,
        checks: [
          "explicit-stale-selection-does-not-fallback-to-next-game",
          "stale-selection-has-no-playable-game-id",
          "stale-selection-gives-return-to-home-or-schedule-reason"
        ]
      },
      manual: {
        passed: true,
        reviewer: "independent-reviewer",
        reviewedAt: "2026-08-04T12:00:00.000Z",
        checks: {
          noFallbackToNextGame: true,
          adjacentDescribedReason: true,
          returnPath: true,
          zeroStartRequests: true
        }
      }
    };
    assert.equal(
      validateStaleProof(proof, { buildFingerprint, packageSha256 }),
      proof
    );
    assert.throws(
      () =>
        validateStaleProof(
          {
            ...proof,
            manual: {
              ...proof.manual,
              checks: { ...proof.manual.checks, zeroStartRequests: false }
            }
          },
          { buildFingerprint, packageSha256 }
        ),
      /zeroStartRequests/
    );
    assert.throws(
      () =>
        validateStaleProof(proof, {
          buildFingerprint,
          packageSha256: "c".repeat(64)
        }),
      /strictly equal/
    );
  });

  it("keeps preflight in disposable scratch and never creates an acceptance manifest", async (t) => {
    const root = await temporaryRoot(t);
    const repositoryRoot = join(root, "repository");
    const scratchRoot = join(root, "scratch");
    const layout = resolveRunLayout({
      mode: "preflight",
      repositoryRoot,
      scratchRoot,
      runId: "preflight-20260804t120102003z"
    });
    assert.equal(layout.resultName, "preflight-summary.json");
    assert.doesNotMatch(layout.resultPath, /artifacts\/acceptance/);
    await prepareRunDirectory(layout);
    await writeRunResult(layout, {
      taskId: "LOOP-002",
      executionMode: "preflight",
      verdict: "FAIL"
    });
    assert.equal(
      JSON.parse(await readFile(layout.resultPath, "utf8")).executionMode,
      "preflight"
    );
    await assert.rejects(
      readFile(
        join(
          repositoryRoot,
          "artifacts/acceptance/LOOP-002",
          "preflight-20260804t120102003z",
          "manifest.json"
        )
      ),
      { code: "ENOENT" }
    );
    assert.throws(
      () =>
        resolveRunLayout({
          mode: "preflight",
          repositoryRoot,
          scratchRoot: join(repositoryRoot, "artifacts/acceptance/debug")
        }),
      /false|assert/i
    );
  });

  it("uses exact immutable certification naming and refuses reuse", async (t) => {
    const root = await temporaryRoot(t);
    const repositoryRoot = join(root, "repository");
    const runId = certificationRunId(
      "producer",
      new Date("2026-08-04T12:01:02.003Z")
    );
    assert.equal(runId, "producer-certification-20260804t120102003z");
    const layout = resolveRunLayout({
      mode: "certification",
      repositoryRoot,
      buildFingerprint: "a".repeat(64),
      evidenceFingerprint: "c".repeat(64),
      packageSha256: "b".repeat(64),
      runId,
      sourceFrozen: true
    });
    assert.equal(
      layout.resultPath,
      join(
        repositoryRoot,
        "artifacts/acceptance/LOOP-002",
        "c".repeat(64),
        runId,
        "manifest.json"
      )
    );
    assert.doesNotMatch(
      layout.resultPath,
      new RegExp(`/LOOP-002/${"a".repeat(64)}/`)
    );
    assert.throws(
      () =>
        validateCertificationBundleContract(layout, {
          manifest: { schemaVersion: 1 }
        }),
      /strictly equal/
    );
    await prepareRunDirectory(layout);
    await assert.rejects(prepareRunDirectory(layout), { code: "EEXIST" });
    assert.throws(
      () =>
        resolveRunLayout({
          mode: "certification",
          repositoryRoot,
          buildFingerprint: "a".repeat(64),
          evidenceFingerprint: "c".repeat(64),
          packageSha256: "b".repeat(64),
          runId: "retry-1",
          sourceFrozen: true
        }),
      /regular expression/
    );
    assert.throws(
      () =>
        resolveRunLayout({
          mode: "certification",
          repositoryRoot,
          buildFingerprint: "a".repeat(64),
          evidenceFingerprint: "c".repeat(64),
          packageSha256: "b".repeat(64),
          runId,
          sourceFrozen: false
        }),
      /source-frozen/
    );
  });

  it("builds validator-compatible schema-v2 producer and reviewer manifests with hashed supporting files", async (t) => {
    const root = await temporaryRoot(t);
    const repositoryRoot = join(root, "repository");
    const [scenario, registry, ledger] = await Promise.all([
      readFile(SCENARIO_PATH, "utf8").then(JSON.parse),
      readFile(join(REPOSITORY_ROOT, "quality/work-items.json"), "utf8").then(
        JSON.parse
      ),
      readFile(
        join(REPOSITORY_ROOT, "quality/evidence-ledger.json"),
        "utf8"
      ).then(JSON.parse)
    ]);
    const registryTask = registry.workItems.find(
      (item) => item.id === "LOOP-002"
    );
    const dependency = ledger.entries.find(
      (item) => item.taskId === "LOOP-001"
    );
    const dependencyReference = {
      taskId: "LOOP-001",
      ledgerId: dependency.ledgerId,
      manifestSha256: dependency.supportingManifests.at(-1).sha256
    };
    const fingerprints = syntheticFingerprints();
    const producerLayout = resolveRunLayout({
      mode: "certification",
      repositoryRoot,
      buildFingerprint: fingerprints.build.sha256,
      evidenceFingerprint: fingerprints.evidence.sha256,
      packageSha256: "2".repeat(64),
      runId: "producer-certification-20260804t120102003z",
      sourceFrozen: true
    });
    const producerBundle = buildCertificationBundle({
      layout: producerLayout,
      scenario,
      results: syntheticResults(),
      fingerprints,
      packageDescriptor: {
        path: "synthetic/package.app",
        digestKind: "tree-sha256",
        sha256: "2".repeat(64)
      },
      executablePath: "synthetic/package.app/Contents/MacOS/cbb-dynasty",
      registryTask,
      dependencyReference,
      implementer: "implementer-agent",
      reviewer: null
    });
    assert.equal(producerBundle.manifest.schemaVersion, 2);
    assert.equal(producerBundle.manifest.verdict, "IN_REVIEW");
    assert.equal(producerBundle.manifest.review.independentReviewer, null);
    assert.equal(producerBundle.manifest.review.reviewedAt, null);
    assert.deepEqual(producerBundle.manifest.scope, {
      owned: registryTask.scope.owned,
      dependent: registryTask.scope.dependent,
      invalidatedBy: []
    });
    assert.deepEqual(producerBundle.manifest.dependencyManifests, [
      dependencyReference
    ]);
    assert.deepEqual(producerBundle.manifest.requiredEvidence, [
      "R",
      "A",
      "C",
      "M",
      "F"
    ]);
    assert.equal(producerBundle.manifest.screenshots.length, 0);
    assert.match(
      producerBundle.manifest.save.notApplicableReason,
      /not persistence evidence \(P\)/
    );
    assert.ok(
      producerBundle.manifest.commands.every(
        (command) => command.exitCode === 0
      )
    );
    const producerValidation = await validateManifest(producerBundle.manifest, {
      registry,
      ledger,
      sampleMode: true,
      currentSourceFingerprint: fingerprints.source.sha256
    });
    assert.equal(
      producerValidation.valid,
      true,
      JSON.stringify(producerValidation.issues)
    );
    await prepareRunDirectory(producerLayout);
    await writeRunResult(producerLayout, producerBundle);
    const writtenManifest = JSON.parse(
      await readFile(producerLayout.resultPath, "utf8")
    );
    assert.equal(writtenManifest.schemaVersion, 2);
    for (const references of Object.values(writtenManifest.evidence)) {
      for (const reference of references) {
        const bytes = await readFile(
          join(producerLayout.runDirectory, reference.path)
        );
        assert.equal(sha256Bytes(bytes), reference.sha256);
      }
    }
    await assert.rejects(
      writeRunResult(producerLayout, producerBundle),
      /already exists/
    );

    const reviewer = "independent-reviewer";
    const reviewerLayout = resolveRunLayout({
      mode: "certification",
      repositoryRoot,
      buildFingerprint: fingerprints.build.sha256,
      evidenceFingerprint: fingerprints.evidence.sha256,
      packageSha256: "2".repeat(64),
      runId: "independent-review-certification-20260804t130102003z",
      sourceFrozen: true
    });
    const reviewerBundle = buildCertificationBundle({
      layout: reviewerLayout,
      scenario,
      results: syntheticResults({ reviewer }),
      fingerprints,
      packageDescriptor: {
        path: "synthetic/package.app",
        digestKind: "tree-sha256",
        sha256: "2".repeat(64)
      },
      executablePath: "synthetic/package.app/Contents/MacOS/cbb-dynasty",
      registryTask,
      dependencyReference,
      implementer: "implementer-agent",
      reviewer
    });
    assert.equal(reviewerBundle.manifest.verdict, "PASS");
    assert.equal(reviewerBundle.manifest.review.independentReviewer, reviewer);
    assert.notEqual(
      reviewerBundle.manifest.review.independentReviewer,
      reviewerBundle.manifest.review.implementer
    );
    const reviewerValidation = await validateManifest(reviewerBundle.manifest, {
      registry,
      ledger,
      sampleMode: true,
      currentSourceFingerprint: fingerprints.source.sha256
    });
    assert.equal(
      reviewerValidation.valid,
      true,
      JSON.stringify(reviewerValidation.issues)
    );
  });

  it("fails cleanup when an owned process, port, or profile escapes its contract", () => {
    assert.deepEqual(
      evaluateCleanup({
        processExited: true,
        portClosed: true,
        profileInsideRunRoot: true,
        forwardingProcessesStarted: 0
      }),
      { passed: true, failures: [] }
    );
    assert.deepEqual(
      evaluateCleanup({
        processExited: false,
        portClosed: false,
        profileInsideRunRoot: false,
        forwardingProcessesStarted: 1
      }),
      {
        passed: false,
        failures: [
          "OWNED_PROCESS_STILL_RUNNING",
          "DEBUG_PORT_STILL_OPEN",
          "PROFILE_OUTSIDE_RUN_ROOT",
          "FORWARDING_PROCESS_STARTED"
        ]
      }
    );
  });

  it("keeps user-flow actions semantic and forbids bridge/state shortcuts", async () => {
    const [scenarioText, harnessText] = await Promise.all([
      readFile(SCENARIO_PATH, "utf8"),
      readFile(HARNESS_PATH, "utf8")
    ]);
    assert.doesNotMatch(harnessText, /window\.cbb|__cbb-preview-api/);
    assert.doesNotMatch(harnessText, /force\s*:\s*true/);
    assert.doesNotMatch(harnessText, /localStorage|sessionStorage/);
    assert.match(harnessText, /getByRole\("button"/);
    assert.match(harnessText, /getByRole\("radio"/);
    assert.match(harnessText, /\.next-game-panel__actions/);
    assert.match(harnessText, /schedule-counterpart-for-home-action/);
    assert.match(
      harnessText,
      /\.live-game-mode-picker label.*filter\(\{ has: radio \}\)/s
    );
    assert.match(harnessText, /getAttribute\("data-game-id"\)/);
    assert.match(harnessText, /\.game-scoreboard\[data-game-id\]/);
    assert.match(harnessText, /assertPathInsideRepo\(args\["package-root"\]\)/);
    assert.match(harnessText, /computeFingerprints\(/);
    assert.match(harnessText, /treeDigest\(packageRoot\)/);
    assert.match(
      harnessText,
      /catch \(error\) \{[\s\S]*terminateOwnedProcess\(child\)[\s\S]*waitForPortClosed\(port\)/
    );
    assert.match(scenarioText, /direct state injection/);
    assert.match(
      scenarioText,
      /writing a preflight result beneath artifacts\/acceptance/
    );
  });
});
