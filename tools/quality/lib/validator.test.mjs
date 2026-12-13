import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  symlink,
  writeFile
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { readJson } from "./common.mjs";
import {
  deriveBuildFingerprint,
  deriveEvidenceFingerprint
} from "./fingerprint.mjs";
import { REASON_CODES } from "./reason-codes.mjs";
import {
  INPUT_MODE_COMPATIBILITY,
  retrovalidateAcceptedEvidence,
  resolveContainedPath,
  validateEvidenceLedger,
  validateInputModeContract,
  validateManifest,
  validateOrchestrationState,
  validateRepository,
  validateSamples,
  validateWorkItems
} from "./validator.mjs";

test("canonical registry contains exactly 87 acyclic tasks", async () => {
  const registry = await readJson("quality/work-items.json");
  const result = validateWorkItems(registry);
  assert.equal(result.valid, true);
  assert.equal(result.taskCount, 87);

  const cyclic = structuredClone(registry);
  cyclic.workItems
    .find((item) => item.id === "FND-001")
    .dependencies.push("REL-007");
  const rejected = validateWorkItems(cyclic);
  assert.equal(rejected.valid, false);
  assert.ok(
    rejected.reasonCodes.includes(REASON_CODES.REGISTRY_DEPENDENCY_CYCLE)
  );
});

test("PASS state rejects missing immutable evidence and unsatisfied dependencies", async () => {
  const registry = await readJson("quality/work-items.json");
  const ledger = await readJson("quality/evidence-ledger.json");
  const state = await readJson("quality/orchestration-state.json");
  const fnd005 = state.tasks.find((entry) => entry.taskId === "FND-005");
  fnd005.status = "PASS";
  fnd005.evidenceCurrency = "CURRENT";
  fnd005.currentEvidenceLedgerId = "missing-fnd005-evidence";
  const result = validateOrchestrationState(state, registry, ledger);
  assert.equal(result.valid, false);
  assert.ok(
    result.reasonCodes.includes(REASON_CODES.REGISTRY_IMMUTABLE_ENTRY_MISSING)
  );

  const dependencyState = structuredClone(state);
  dependencyState.tasks.find((entry) => entry.taskId === "FND-004").status =
    "REVERIFY";
  dependencyState.tasks.find(
    (entry) => entry.taskId === "FND-004"
  ).evidenceCurrency = "SCOPE_INVALIDATED";
  const dependencyResult = validateOrchestrationState(
    dependencyState,
    registry,
    ledger
  );
  assert.ok(
    dependencyResult.reasonCodes.includes(
      REASON_CODES.STATE_DEPENDENCY_UNSATISFIED
    )
  );
});

test("accepted and deliberately rejected manifests emit exact reason codes", async () => {
  const result = await validateSamples();
  assert.equal(result.valid, true);
  assert.equal(result.results.filter((entry) => entry.expectValid).length, 1);
  assert.equal(result.results.filter((entry) => !entry.expectValid).length, 20);
  assert.ok(
    result.results.every((entry) =>
      entry.expectValid
        ? entry.actual.reasonCodes.includes(REASON_CODES.ACCEPTED)
        : entry.expectedReasonCodes.every((code) =>
            entry.actual.reasonCodes.includes(code)
          )
    )
  );
});

test("all five committed schemas compile and accept their canonical documents", async () => {
  const result = await validateRepository();
  assert.equal(result.valid, true);
  const schemaResults = result.results.filter((entry) =>
    entry.subject.startsWith("schema:")
  );
  assert.equal(schemaResults.length, 5);
  assert.ok(schemaResults.every((entry) => entry.valid));
  const inventory = await readJson("quality/interaction-inventory.json");
  assert.equal(
    inventory.records.filter((record) => record.route === null).length,
    118
  );

  const invalidInventory = structuredClone(inventory);
  invalidInventory.records[0].route = 42;
  const rejected = await validateRepository({
    interactionInventory: invalidInventory
  });
  assert.equal(rejected.valid, false);
  assert.ok(
    rejected.reasonCodes.includes(REASON_CODES.SCHEMA_VALIDATION_FAILED)
  );
});

test("all ten committed adversarial attacks reject without throwing", async () => {
  const result = await validateSamples();
  const attacks = result.results.filter((entry) => entry.subject);
  assert.equal(attacks.length, 10);
  assert.ok(attacks.every((entry) => entry.expectationMet));
  assert.deepEqual(attacks.map((entry) => entry.mutation).sort(), [
    "contradictory-environment-input-mode",
    "direct-input-mode",
    "duplicate-dependency",
    "failed-command",
    "noncurrent-source",
    "outside-package",
    "outside-package",
    "unsupported-digest",
    "unsupported-package-digest",
    "weakened-dependencies"
  ]);
});

test("input mode compatibility accepts only aliases in the same execution class", () => {
  for (const entry of INPUT_MODE_COMPATIBILITY) {
    for (const environmentMode of entry.modes) {
      for (const actionMode of entry.modes) {
        assert.equal(
          validateInputModeContract(
            { inputMode: environmentMode },
            {
              inputMode: actionMode,
              directMutationCalls: 0,
              directStateInjections: 0
            }
          ).valid,
          true,
          `${environmentMode} -> ${actionMode}`
        );
      }
    }
  }
  for (const [environmentMode, actionMode] of [
    ["non-ui-command", "packaged-visible-control"],
    ["packaged-visible-control", "browser-dev-diagnostic"],
    ["unknown-diagnostic-mode", "unknown-diagnostic-mode"]
  ]) {
    assert.equal(
      validateInputModeContract(
        { inputMode: environmentMode },
        {
          inputMode: actionMode,
          directMutationCalls: 0,
          directStateInjections: 0
        }
      ).valid,
      false,
      `${environmentMode} -> ${actionMode}`
    );
  }
});

test("fresh-temp self-consistent mode and direct-count contradictions reject without throwing", async () => {
  const registry = await readJson("quality/work-items.json");
  const ledger = await readJson("quality/evidence-ledger.json");
  const accepted = await readJson(
    "quality/samples/evidence/accepted-complete.json"
  );
  const root = await mkdtemp(
    path.join(os.tmpdir(), "cbb-quality-input-contract-")
  );
  const cases = [
    {
      name: "environment-direct-trace-non-ui",
      mutate(manifest) {
        manifest.build.fingerprintInputs.environment.inputMode =
          "direct-native-command";
      }
    },
    {
      name: "environment-non-ui-trace-direct",
      mutate(manifest) {
        manifest.uiActionTrace.inputMode = "direct-native-command";
      }
    },
    {
      name: "environment-direct-count-trace-zero",
      mutate(manifest) {
        manifest.build.fingerprintInputs.environment.directNativeCommandCalls = 1;
      }
    }
  ];
  try {
    for (const testCase of cases) {
      const manifest = structuredClone(accepted);
      testCase.mutate(manifest);
      const inputs = manifest.build.fingerprintInputs;
      manifest.build.evidenceFingerprint = deriveEvidenceFingerprint({
        buildFingerprint: manifest.build.buildFingerprint,
        fixture: inputs.fixture,
        scenario: inputs.scenario,
        environment: inputs.environment
      });
      const filePath = path.join(root, `${testCase.name}.json`);
      await writeFile(filePath, `${JSON.stringify(manifest, null, 2)}\n`);
      const freshManifest = JSON.parse(await readFile(filePath, "utf8"));
      assert.equal(
        deriveEvidenceFingerprint({
          buildFingerprint: freshManifest.build.buildFingerprint,
          fixture: freshManifest.build.fingerprintInputs.fixture,
          scenario: freshManifest.build.fingerprintInputs.scenario,
          environment: freshManifest.build.fingerprintInputs.environment
        }),
        freshManifest.build.evidenceFingerprint,
        testCase.name
      );
      const result = await validateManifest(freshManifest, {
        registry,
        ledger,
        sampleMode: true
      });
      assert.equal(result.valid, false, testCase.name);
      assert.ok(
        result.reasonCodes.includes(REASON_CODES.DIRECT_MUTATION_SHORTCUT),
        testCase.name
      );
    }
  } finally {
    await rm(root, { recursive: true });
  }
});

test("path audit rejects traversal, absolute paths, normalization aliases, and escaping symlinks", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "cbb-quality-root-"));
  const outside = await mkdtemp(path.join(os.tmpdir(), "cbb-quality-outside-"));
  try {
    await writeFile(path.join(root, "inside.json"), "{}\n");
    await writeFile(path.join(outside, "outside.json"), "{}\n");
    await symlink(
      path.join(outside, "outside.json"),
      path.join(root, "escape.json")
    );
    assert.equal(
      (await resolveContainedPath(root, "inside.json", "file")).valid,
      true
    );
    for (const candidate of [
      "../outside.json",
      path.join(outside, "outside.json"),
      "nested/../inside.json",
      "./inside.json",
      "escape.json"
    ]) {
      const result = await resolveContainedPath(root, candidate, "file");
      assert.equal(result.valid, false, candidate);
      assert.equal(result.code, REASON_CODES.MANIFEST_PATH_INVALID, candidate);
    }
  } finally {
    await rm(root, { recursive: true });
    await rm(outside, { recursive: true });
  }
});
test("evidence path aliases and conflicting duplicate hashes are rejected", async () => {
  const registry = await readJson("quality/work-items.json");
  const ledger = await readJson("quality/evidence-ledger.json");
  const manifest = await readJson(
    "quality/samples/evidence/accepted-complete.json"
  );
  manifest.evidence.A.push({
    path: "nested/../commands.json",
    sha256: "a".repeat(64)
  });
  manifest.evidence.A.push({
    path: "commands.json",
    sha256: "f".repeat(64)
  });
  const result = await validateManifest(manifest, {
    registry,
    ledger,
    sampleMode: true
  });
  assert.equal(result.valid, false);
  assert.ok(result.reasonCodes.includes(REASON_CODES.MANIFEST_PATH_INVALID));
  assert.ok(result.reasonCodes.includes(REASON_CODES.EVIDENCE_HASH_MISMATCH));
});

test("expanded independent matrix rejects all 49 malicious and contradictory probes without throws", async () => {
  const registry = await readJson("quality/work-items.json");
  const ledger = await readJson("quality/evidence-ledger.json");
  const accepted = await readJson(
    "quality/samples/evidence/accepted-complete.json"
  );
  const checks = [];
  const recalculateManifestIdentities = (manifest) => {
    const inputs = manifest.build.fingerprintInputs;
    manifest.build.buildFingerprint = deriveBuildFingerprint({
      sourceFingerprint: manifest.build.sourceFingerprint,
      toolchain: inputs.toolchain,
      outputs: inputs.outputs
    });
    manifest.build.evidenceFingerprint = deriveEvidenceFingerprint({
      buildFingerprint: manifest.build.buildFingerprint,
      fixture: inputs.fixture,
      scenario: inputs.scenario,
      environment: inputs.environment
    });
  };
  const probe = async (
    name,
    kind,
    mutate,
    expectedReasonCodes,
    options = {}
  ) => {
    const input = structuredClone(kind === "manifest" ? accepted : ledger);
    await mutate(input);
    let result;
    let exception;
    try {
      result =
        kind === "manifest"
          ? await validateManifest(input, {
              registry,
              ledger,
              sampleMode: true,
              currentSourceFingerprint: options.currentSourceFingerprint
            })
          : await validateEvidenceLedger(input, registry, {
              sampleMode: options.full !== true
            });
    } catch (error) {
      exception = String(error.stack ?? error);
    }
    checks.push({
      name,
      passed:
        exception === undefined &&
        result?.valid === false &&
        expectedReasonCodes.every((code) => result.reasonCodes.includes(code)),
      exception,
      reasonCodes: result?.reasonCodes ?? []
    });
  };
  await probe(
    "duplicate-dependency",
    "manifest",
    (manifest) =>
      manifest.dependencyManifests.push(
        structuredClone(manifest.dependencyManifests[0])
      ),
    [REASON_CODES.DEPENDENCY_MANIFEST_CONFLICT]
  );
  await probe(
    "extra-dependency",
    "manifest",
    (manifest) =>
      manifest.dependencyManifests.push({
        taskId: "FND-006",
        ledgerId: "fnd004-current-acceptance",
        manifestSha256: "a".repeat(64)
      }),
    [REASON_CODES.DEPENDENCY_MANIFEST_CONFLICT]
  );
  await probe(
    "missing-dependency",
    "manifest",
    (manifest) => manifest.dependencyManifests.shift(),
    [REASON_CODES.DEPENDENCY_MANIFEST_MISSING]
  );
  await probe(
    "unsatisfied-dependency",
    "manifest",
    (manifest) =>
      (manifest.dependencyManifests[0].manifestSha256 = "a".repeat(64)),
    [REASON_CODES.DEPENDENCY_MANIFEST_UNSATISFIED]
  );
  await probe(
    "direct-ui-input",
    "manifest",
    (manifest) => (manifest.uiActionTrace.inputMode = "direct-native-command"),
    [REASON_CODES.DIRECT_MUTATION_SHORTCUT]
  );
  await probe(
    "direct-mutation-count",
    "manifest",
    (manifest) => (manifest.uiActionTrace.directMutationCalls = 1),
    [REASON_CODES.DIRECT_MUTATION_SHORTCUT]
  );
  await probe(
    "contradictory-environment-input-mode",
    "manifest",
    (manifest) => {
      manifest.build.fingerprintInputs.environment.inputMode =
        "direct-native-command";
      recalculateManifestIdentities(manifest);
    },
    [REASON_CODES.DIRECT_MUTATION_SHORTCUT]
  );
  await probe(
    "reverse-cross-class-input-mode",
    "manifest",
    (manifest) =>
      (manifest.uiActionTrace.inputMode = "packaged-visible-control"),
    [REASON_CODES.DIRECT_MUTATION_SHORTCUT]
  );
  await probe(
    "contradictory-environment-direct-count",
    "manifest",
    (manifest) => {
      manifest.build.fingerprintInputs.environment.directNativeCommandCalls = 1;
      recalculateManifestIdentities(manifest);
    },
    [REASON_CODES.DIRECT_MUTATION_SHORTCUT]
  );
  await probe(
    "failed-command",
    "manifest",
    (manifest) => (manifest.commands[0].exitCode = 1),
    [REASON_CODES.ACCEPTANCE_FAILED]
  );
  await probe(
    "noncurrent-source",
    "manifest",
    (manifest) => {
      manifest.build.sourceFingerprint = "e".repeat(64);
      recalculateManifestIdentities(manifest);
    },
    [REASON_CODES.FINGERPRINT_MISMATCH, REASON_CODES.EVIDENCE_STALE],
    { currentSourceFingerprint: accepted.build.sourceFingerprint }
  );
  await probe(
    "unsupported-package-digest",
    "manifest",
    (manifest) => (manifest.build.package.digestKind = "evil-tree-sha256"),
    [REASON_CODES.PACKAGE_DIGEST_MISSING]
  );
  for (const [name, candidate] of [
    ["absolute-package", "/tmp/evil"],
    ["traversal-package", "../evil"],
    ["normalized-package", "./tools/quality"]
  ]) {
    await probe(
      name,
      "manifest",
      (manifest) => (manifest.build.package.path = candidate),
      [REASON_CODES.MANIFEST_PATH_INVALID]
    );
  }
  for (const [name, candidate] of [
    ["absolute-evidence", "/tmp/evil"],
    ["traversal-evidence", "../evil"],
    ["normalized-evidence", "./commands.json"]
  ]) {
    await probe(
      name,
      "manifest",
      (manifest) => (manifest.evidence.A[0].path = candidate),
      [REASON_CODES.MANIFEST_PATH_INVALID]
    );
  }
  await probe(
    "duplicate-evidence-same-code",
    "manifest",
    (manifest) =>
      manifest.evidence.A.push(structuredClone(manifest.evidence.A[0])),
    [REASON_CODES.MANIFEST_PATH_INVALID]
  );
  await probe(
    "conflicting-evidence-hash",
    "manifest",
    (manifest) =>
      manifest.evidence.A.push({
        path: manifest.evidence.A[0].path,
        sha256: "f".repeat(64)
      }),
    [REASON_CODES.EVIDENCE_HASH_MISMATCH]
  );
  await probe(
    "self-review",
    "manifest",
    (manifest) =>
      (manifest.review.independentReviewer = manifest.review.implementer),
    [REASON_CODES.REVIEWER_NOT_INDEPENDENT]
  );
  await probe(
    "missing-required-evidence",
    "manifest",
    (manifest) => {
      manifest.requiredEvidence = manifest.requiredEvidence.filter(
        (code) => code !== "M"
      );
      delete manifest.evidence.M;
    },
    [REASON_CODES.REQUIRED_EVIDENCE_MISSING]
  );
  await probe(
    "acceptance-failure",
    "manifest",
    (manifest) => (manifest.acceptance[0].result = "FAIL"),
    [REASON_CODES.ACCEPTANCE_FAILED]
  );
  await probe(
    "unapproved-screenshot",
    "manifest",
    (manifest) =>
      manifest.screenshots.push({
        path: "x.png",
        sha256: "a".repeat(64),
        captureStatus: "COMPLETE",
        reviewStatus: "PENDING",
        reviewer: "/root/other",
        reviewerVerdict: "FAIL"
      }),
    [REASON_CODES.SCREENSHOT_NOT_APPROVED]
  );
  await probe(
    "self-approved-screenshot",
    "manifest",
    (manifest) =>
      manifest.screenshots.push({
        path: "x.png",
        sha256: "a".repeat(64),
        captureStatus: "COMPLETE",
        reviewStatus: "APPROVED",
        reviewer: manifest.review.implementer,
        reviewerVerdict: "PASS"
      }),
    [REASON_CODES.SCREENSHOT_SELF_APPROVED]
  );
  await probe(
    "scope-invalidated",
    "manifest",
    (manifest) => manifest.scope.invalidatedBy.push("tools/quality"),
    [REASON_CODES.SCOPE_INVALIDATED]
  );
  await probe(
    "ledger-unsupported-digest",
    "ledger",
    (input) => (input.entries.at(-1).package.digestKind = "evil-tree-sha256"),
    [REASON_CODES.EVIDENCE_LEDGER_INVALID]
  );
  await probe(
    "ledger-weakened-dependency-chain",
    "ledger",
    (input) => (input.entries.at(-1).dependencyLedgerIds = []),
    [REASON_CODES.DEPENDENCY_MANIFEST_MISSING]
  );
  await probe(
    "ledger-extra-dependency-chain",
    "ledger",
    (input) =>
      input.entries
        .at(-1)
        .dependencyLedgerIds.push("fnd001-current-acceptance"),
    [REASON_CODES.DEPENDENCY_MANIFEST_CONFLICT]
  );
  for (const [name, candidate] of [
    ["ledger-absolute-package", "/tmp/evil"],
    ["ledger-traversal-package", "../evil"]
  ]) {
    await probe(
      name,
      "ledger",
      (input) => (input.entries.at(-1).package.path = candidate),
      [REASON_CODES.MANIFEST_PATH_INVALID]
    );
  }
  await probe(
    "ledger-tampered-package-hash",
    "ledger",
    (input) => (input.entries.at(-1).package.sha256 = "f".repeat(64)),
    [REASON_CODES.EVIDENCE_HASH_MISMATCH],
    { full: true }
  );
  await probe(
    "ledger-package-type-mismatch",
    "ledger",
    (input) => (input.entries.at(-1).package.digestKind = "file-sha256"),
    [REASON_CODES.MANIFEST_PATH_INVALID],
    { full: true }
  );
  await probe(
    "ledger-duplicate-id",
    "ledger",
    (input) => (input.entries[1].ledgerId = input.entries[0].ledgerId),
    [REASON_CODES.EVIDENCE_LEDGER_DUPLICATE]
  );
  await probe(
    "ledger-duplicate-supporting-manifest",
    "ledger",
    (input) =>
      input.entries
        .at(-1)
        .supportingManifests.push(
          structuredClone(input.entries.at(-1).supportingManifests[0])
        ),
    [REASON_CODES.MANIFEST_PATH_INVALID]
  );
  await probe(
    "ledger-tampered-supporting-hash",
    "ledger",
    (input) =>
      (input.entries.at(-1).supportingManifests[0].sha256 = "f".repeat(64)),
    [REASON_CODES.EVIDENCE_HASH_MISMATCH],
    { full: true }
  );
  await probe(
    "ledger-self-review",
    "ledger",
    (input) =>
      (input.entries.at(-1).independentReviewer =
        input.entries.at(-1).implementer),
    [REASON_CODES.REVIEWER_NOT_INDEPENDENT]
  );
  await probe(
    "ledger-acceptance-failure",
    "ledger",
    (input) => (input.entries.at(-1).acceptanceResults[0].result = "FAIL"),
    [REASON_CODES.ACCEPTANCE_FAILED]
  );
  await probe(
    "ledger-required-evidence-missing",
    "ledger",
    (input) =>
      (input.entries.at(-1).requiredEvidence = input.entries
        .at(-1)
        .requiredEvidence.filter((code) => code !== "M")),
    [REASON_CODES.REQUIRED_EVIDENCE_MISSING]
  );

  const tempRoot = await mkdtemp(
    path.join(os.tmpdir(), "cbb-fnd005-matrix-root-")
  );
  const outsideRoot = await mkdtemp(
    path.join(os.tmpdir(), "cbb-fnd005-matrix-outside-")
  );
  try {
    await writeFile(path.join(tempRoot, "inside.json"), "{}\n");
    await writeFile(path.join(outsideRoot, "outside.json"), "{}\n");
    await symlink(
      path.join(outsideRoot, "outside.json"),
      path.join(tempRoot, "escape.json")
    );
    await mkdir(path.join(tempRoot, "directory"));
    const pathProbes = [
      ["contained", "inside.json", "file", true, null],
      [
        "traversal",
        "../outside.json",
        "file",
        false,
        REASON_CODES.MANIFEST_PATH_INVALID
      ],
      [
        "absolute",
        path.join(outsideRoot, "outside.json"),
        "file",
        false,
        REASON_CODES.MANIFEST_PATH_INVALID
      ],
      [
        "normalization-dot",
        "./inside.json",
        "file",
        false,
        REASON_CODES.MANIFEST_PATH_INVALID
      ],
      [
        "normalization-parent",
        "directory/../inside.json",
        "file",
        false,
        REASON_CODES.MANIFEST_PATH_INVALID
      ],
      [
        "symlink-escape",
        "escape.json",
        "file",
        false,
        REASON_CODES.MANIFEST_PATH_INVALID
      ],
      [
        "type-mismatch",
        "directory",
        "file",
        false,
        REASON_CODES.MANIFEST_PATH_INVALID
      ]
    ];
    for (const [
      name,
      candidate,
      expectedType,
      expectedValid,
      expectedCode
    ] of pathProbes) {
      let result;
      let exception;
      try {
        result = await resolveContainedPath(tempRoot, candidate, expectedType);
      } catch (error) {
        exception = String(error.stack ?? error);
      }
      checks.push({
        name: `fresh-temp-path-${name}`,
        passed:
          exception === undefined &&
          result?.valid === expectedValid &&
          (expectedValid || result.code === expectedCode),
        exception,
        reasonCodes: result?.code ? [result.code] : []
      });
    }
  } finally {
    await rm(tempRoot, { recursive: true });
    await rm(outsideRoot, { recursive: true });
  }

  const historicalManifestPath =
    "artifacts/acceptance/FND-005/a3ffb2f5aeda038591f97b04499b5ce20d0b68ec1ef96f010dd336d26cec01d4/producer-20260804t100133000z/manifest.json";
  const historicalManifest = await readJson(historicalManifestPath);
  for (const [name, mutate, expectedReasonCode] of [
    [
      "full-manifest-package-file-kind-on-directory",
      (manifest) => (manifest.build.package.digestKind = "file-sha256"),
      REASON_CODES.MANIFEST_PATH_INVALID
    ],
    [
      "full-manifest-output-file-kind-on-directory",
      (manifest) =>
        (manifest.build.fingerprintInputs.outputs[0].kind = "file-sha256"),
      REASON_CODES.MANIFEST_PATH_INVALID
    ],
    [
      "full-manifest-output-unsupported-kind",
      (manifest) =>
        (manifest.build.fingerprintInputs.outputs[0].kind = "evil-tree-sha256"),
      REASON_CODES.PACKAGE_DIGEST_MISSING
    ]
  ]) {
    const manifest = structuredClone(historicalManifest);
    mutate(manifest);
    let result;
    let exception;
    try {
      result = await validateManifest(manifest, {
        registry,
        ledger,
        manifestPath: historicalManifestPath,
        currentSourceFingerprint: manifest.build.sourceFingerprint
      });
    } catch (error) {
      exception = String(error.stack ?? error);
    }
    checks.push({
      name,
      passed:
        exception === undefined &&
        result?.valid === false &&
        result.reasonCodes.includes(expectedReasonCode),
      exception,
      reasonCodes: result?.reasonCodes ?? []
    });
  }
  assert.equal(checks.length, 49);
  assert.deepEqual(
    checks.filter((entry) => !entry.passed),
    []
  );
});

test("FND-001 through FND-004 accepted manifests and package identities retrovalidate", async () => {
  const result = await retrovalidateAcceptedEvidence();
  assert.equal(result.valid, true);
  assert.deepEqual(result.taskIds, [
    "FND-001",
    "FND-002",
    "FND-003",
    "FND-004"
  ]);
});

test("strict manifest rejects an unknown task before any ledger promotion", async () => {
  const registry = await readJson("quality/work-items.json");
  const ledger = await readJson("quality/evidence-ledger.json");
  const manifest = await readJson(
    "quality/samples/evidence/accepted-complete.json"
  );
  manifest.taskId = "UNKNOWN-999";
  const result = await validateManifest(manifest, {
    registry,
    ledger,
    sampleMode: true
  });
  assert.equal(result.valid, false);
  assert.ok(result.reasonCodes.includes(REASON_CODES.MANIFEST_TASK_UNKNOWN));
});
