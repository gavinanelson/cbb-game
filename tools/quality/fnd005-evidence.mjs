#!/usr/bin/env node
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  REPO_ROOT,
  relativeRepoPath,
  resolveRepoPath,
  sha256File,
  stableStringify
} from "./lib/common.mjs";
import { computeFingerprints } from "./lib/fingerprint.mjs";

const now = () => new Date().toISOString();
const runId = `producer-${now().replaceAll(/[-:.]/g, "").replace("Z", "z").toLowerCase()}`;

async function runCommand({ name, command, args, outputDirectory }) {
  const startedAt = now();
  const child = spawn(command, args, {
    cwd: REPO_ROOT,
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"]
  });
  const stdoutChunks = [];
  const stderrChunks = [];
  child.stdout.on("data", (chunk) => stdoutChunks.push(chunk));
  child.stderr.on("data", (chunk) => stderrChunks.push(chunk));
  const exitCode = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code) => resolve(code ?? 1));
  });
  const stdout = Buffer.concat(stdoutChunks);
  const stderr = Buffer.concat(stderrChunks);
  const stdoutPath = path.join(outputDirectory, `${name}.stdout.log`);
  const stderrPath = path.join(outputDirectory, `${name}.stderr.log`);
  await Promise.all([
    writeFile(stdoutPath, stdout),
    writeFile(stderrPath, stderr)
  ]);
  return {
    name,
    command: [command, ...args].join(" "),
    workingDirectory: ".",
    startedAt,
    completedAt: now(),
    exitCode,
    stdoutPath: path.basename(stdoutPath),
    stdoutSha256: createHash("sha256").update(stdout).digest("hex"),
    stderrPath: path.basename(stderrPath),
    stderrSha256: createHash("sha256").update(stderr).digest("hex")
  };
}

const fingerprints = await computeFingerprints({
  buildOutputs: ["tools/quality"],
  fixturePath: "quality/fixtures/catalog-pointer.json",
  scenarioPath: "quality/scenarios/fnd005-registry-validation.json",
  viewport: "non-ui",
  inputMode: "non-ui-command"
});
const runDirectory = resolveRepoPath(
  `artifacts/acceptance/FND-005/${fingerprints.evidence.sha256}/${runId}`
);
await mkdir(path.dirname(runDirectory), { recursive: true });
await mkdir(runDirectory);

const commandSpecifications = [
  {
    name: "01-node-tests",
    command: process.execPath,
    args: [
      "--test",
      "tools/quality/lib/fingerprint.test.mjs",
      "tools/quality/lib/status.test.mjs",
      "tools/quality/lib/validator.test.mjs"
    ]
  },
  {
    name: "02-repository-validation",
    command: process.execPath,
    args: ["tools/quality/cli.mjs", "validate"]
  },
  {
    name: "03-sample-validation",
    command: process.execPath,
    args: ["tools/quality/cli.mjs", "samples"]
  },
  {
    name: "04-retrovalidation",
    command: process.execPath,
    args: ["tools/quality/cli.mjs", "retrovalidate"]
  },
  {
    name: "05-status",
    command: process.execPath,
    args: ["tools/quality/cli.mjs", "status", "--json"]
  },
  {
    name: "06-resume",
    command: process.execPath,
    args: ["tools/quality/cli.mjs", "resume"]
  },
  {
    name: "07-format",
    command: "npx",
    args: [
      "prettier",
      "--config",
      "tools/verification/prettier.config.mjs",
      "--check",
      "tools/quality/**/*.mjs",
      "quality/evidence-ledger.json",
      "quality/interaction-inventory.json",
      "quality/orchestration-state.json",
      "quality/samples/adversarial/*.json",
      "quality/samples/evidence/*.json",
      "quality/scenarios/fnd005-registry-validation.json",
      "quality/schemas/*.json",
      "quality/work-items.json",
      "package-lock.json",
      "package.json"
    ]
  },
  {
    name: "08-lint",
    command: "npx",
    args: [
      "oxlint",
      "--config",
      "tools/verification/oxlint.json",
      "--disable-unicorn-plugin",
      "tools/quality"
    ]
  },
  {
    name: "09-typecheck",
    command: "npm",
    args: ["run", "typecheck"]
  }
];

const commands = [];
for (const specification of commandSpecifications) {
  commands.push(
    await runCommand({ ...specification, outputDirectory: runDirectory })
  );
}
await writeFile(
  path.join(runDirectory, "commands.json"),
  stableStringify(commands)
);
await writeFile(
  path.join(runDirectory, "fingerprint.json"),
  stableStringify(fingerprints)
);

const deliveredFiles = [
  "package-lock.json",
  "package.json",
  "quality/README.md",
  "quality/evidence-ledger.json",
  "quality/interaction-inventory.json",
  "quality/orchestration-state.json",
  "quality/scenarios/fnd005-registry-validation.json",
  "quality/work-items.json",
  ...[
    "quality/schemas/evidence-ledger.schema.json",
    "quality/schemas/evidence-manifest.schema.json",
    "quality/schemas/interaction-inventory.schema.json",
    "quality/schemas/orchestration-state.schema.json",
    "quality/schemas/work-items.schema.json"
  ],
  ...[
    "quality/samples/adversarial/index.json",
    "quality/samples/adversarial/ledger-outside-package.json",
    "quality/samples/adversarial/ledger-unsupported-digest.json",
    "quality/samples/adversarial/ledger-weakened-dependencies.json",
    "quality/samples/adversarial/manifest-contradictory-environment-input-mode.json",
    "quality/samples/adversarial/manifest-direct-input-mode.json",
    "quality/samples/adversarial/manifest-duplicate-dependency.json",
    "quality/samples/adversarial/manifest-failed-command.json",
    "quality/samples/adversarial/manifest-noncurrent-source.json",
    "quality/samples/adversarial/manifest-outside-package.json",
    "quality/samples/adversarial/manifest-unsupported-package-digest.json",
    "quality/samples/evidence/accepted-complete.json",
    "quality/samples/evidence/index.json",
    "quality/samples/evidence/rejected-acceptance-failure.json",
    "quality/samples/evidence/rejected-direct-mutation.json",
    "quality/samples/evidence/rejected-fingerprint-mismatch.json",
    "quality/samples/evidence/rejected-missing-dependency.json",
    "quality/samples/evidence/rejected-missing-package-digest.json",
    "quality/samples/evidence/rejected-required-evidence.json",
    "quality/samples/evidence/rejected-self-review.json",
    "quality/samples/evidence/rejected-stale-scope.json",
    "quality/samples/evidence/rejected-unapproved-screenshot.json",
    "quality/samples/evidence/rejected-unsatisfied-dependency.json"
  ],
  ...[
    "tools/quality/cli.mjs",
    "tools/quality/fnd005-evidence.mjs",
    "tools/quality/lib/common.mjs",
    "tools/quality/lib/fingerprint.mjs",
    "tools/quality/lib/fingerprint.test.mjs",
    "tools/quality/lib/reason-codes.mjs",
    "tools/quality/lib/status.mjs",
    "tools/quality/lib/status.test.mjs",
    "tools/quality/lib/validator.mjs",
    "tools/quality/lib/validator.test.mjs"
  ]
];
const changedFiles = [];
for (const file of deliveredFiles.sort()) {
  const bytes = await readFile(resolveRepoPath(file));
  changedFiles.push({
    path: file,
    bytes: bytes.byteLength,
    sha256: await sha256File(file)
  });
}
await writeFile(
  path.join(runDirectory, "changed-files.json"),
  stableStringify(changedFiles)
);

const commandFailures = commands.filter((command) => command.exitCode !== 0);
const evidenceReferences = async (names) =>
  Promise.all(
    names.map(async (file) => ({
      path: file,
      sha256: await sha256File(path.join(runDirectory, file))
    }))
  );
const automationFiles = [
  "commands.json",
  "changed-files.json",
  ...commands.flatMap((command) => [command.stdoutPath, command.stderrPath])
];
const manifest = {
  schemaVersion: 2,
  runId,
  taskId: "FND-005",
  verdict: commandFailures.length === 0 ? "IN_REVIEW" : "FAIL",
  evidenceCurrency: "CURRENT",
  requiredEvidence: ["A", "F"],
  evidence: {
    A: await evidenceReferences(automationFiles),
    F: await evidenceReferences(["fingerprint.json", "changed-files.json"])
  },
  dependencyManifests: [
    {
      taskId: "FND-001",
      ledgerId: "fnd001-current-acceptance",
      manifestSha256:
        "08ba0207772ccd8ec114d988dc056786a5175b3b0f1ee0cbdec890f9afca31e1"
    },
    {
      taskId: "FND-002",
      ledgerId: "fnd002-current-acceptance",
      manifestSha256:
        "a19e74098908c8ccd96283812c148e33f93fa94a04ee4395fd37e601318f64e0"
    },
    {
      taskId: "FND-003",
      ledgerId: "fnd003-current-acceptance",
      manifestSha256:
        "1c06d699536e2078ea305361421baf5c2f6af3c7d5f7957b193562365fa27a67"
    },
    {
      taskId: "FND-004",
      ledgerId: "fnd004-current-acceptance",
      manifestSha256:
        "d5fd3ae42e85c24e6101db1ad8472a4f6197deae1623ca3a37915dc31cdc038c"
    }
  ],
  build: {
    sourceFingerprint: fingerprints.source.sha256,
    buildFingerprint: fingerprints.build.sha256,
    evidenceFingerprint: fingerprints.evidence.sha256,
    builtAt: fingerprints.generatedAt,
    platform: fingerprints.build.toolchain.platform,
    package: {
      path: fingerprints.build.outputs[0].path,
      digestKind: fingerprints.build.outputs[0].kind,
      sha256: fingerprints.build.outputs[0].sha256
    },
    fingerprintInputs: {
      toolchain: fingerprints.build.toolchain,
      outputs: fingerprints.build.outputs,
      fixture: fingerprints.evidence.fixture,
      scenario: fingerprints.evidence.scenario,
      environment: fingerprints.evidence.environment
    }
  },
  save: {
    fixture: "quality-registry-static-inputs",
    seed: "not-applicable-static-validation",
    sourceSha256: fingerprints.evidence.fixture.sha256,
    beforeDigest: fingerprints.evidence.fixture.sha256,
    afterDigest: fingerprints.evidence.fixture.sha256,
    relaunchDigest: fingerprints.evidence.fixture.sha256,
    notApplicableReason:
      "FND-005 validates static registries and does not mutate a dynasty save."
  },
  acceptance: [
    {
      step: "Validate the exact 87-task dependency graph and seven-state orchestration ledger.",
      expected:
        "Registry and state validation pass without weakening dependencies.",
      observed:
        commandFailures.length === 0
          ? "Passed."
          : "One or more command gates failed.",
      result: commandFailures.length === 0 ? "PASS" : "FAIL",
      evidence: [
        "02-repository-validation.stdout.log",
        "05-status.stdout.log",
        "06-resume.stdout.log"
      ]
    },
    {
      step: "Retrovalidate accepted FND-001 through FND-004 evidence and exact package identities.",
      expected:
        "All four accepted migrations pass immutable hash, package/save, dependency, and reviewer checks.",
      observed:
        commandFailures.length === 0
          ? "Passed."
          : "One or more command gates failed.",
      result: commandFailures.length === 0 ? "PASS" : "FAIL",
      evidence: ["04-retrovalidation.stdout.log"]
    },
    {
      step: "Exercise accepted and deliberately rejected schema-v2 manifests.",
      expected:
        "The accepted sample passes and every rejected sample emits every declared QEV reason code.",
      observed:
        commandFailures.length === 0
          ? "Passed."
          : "One or more command gates failed.",
      result: commandFailures.length === 0 ? "PASS" : "FAIL",
      evidence: ["03-sample-validation.stdout.log"]
    }
  ],
  uiActionTrace: {
    inputMode: "non-ui-command",
    directMutationCalls: 0,
    directStateInjections: 0,
    path: "commands.json"
  },
  commands,
  processLifecycle: {
    startedProcesses: commands.map((command) => command.command),
    remainingOwnedProcesses: [],
    remainingOwnedPorts: []
  },
  console: { errors: [], pageErrors: [], failedRequests: [] },
  screenshots: [],
  review: {
    implementer: "/root/fnd005_registry_validator",
    independentReviewer: null,
    reviewedAt: null,
    notes:
      "Producer evidence is complete; independent review remains mandatory before PASS.",
    issues: []
  },
  scope: {
    owned: ["task://FND-005"],
    dependent: [
      "task://FND-001",
      "task://FND-002",
      "task://FND-003",
      "task://FND-004"
    ],
    invalidatedBy: []
  },
  handoff: {
    changedFiles,
    firstFailure: commandFailures[0] ?? null,
    unresolvedDefects: commandFailures.map(
      (command) => `${command.name} exited ${command.exitCode}`
    ),
    openProductFailures: [
      "P0-GAME-START remains open; FND-005 does not repair product behavior.",
      "STAFF-004/POST-004 source binding and postseason loadGamePlan gaps remain open."
    ],
    exactNextAction:
      "Assign a different agent to reproduce the FND-005 commands, inspect schemas/reason codes, and create an immutable independent certification."
  },
  firstFailure: commandFailures[0] ?? null,
  retryOfRunId: null,
  retryHistory: [],
  remainingFailures:
    commandFailures.length === 0
      ? ["Independent review pending."]
      : commandFailures
};
await writeFile(
  path.join(runDirectory, "manifest.json"),
  stableStringify(manifest)
);
process.stdout.write(
  `${relativeRepoPath(path.join(runDirectory, "manifest.json"))}\n`
);
if (commandFailures.length > 0) process.exitCode = 1;
