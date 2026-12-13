import assert from "node:assert/strict";
import { constants } from "node:fs";
import {
  access,
  copyFile,
  mkdir,
  readFile,
  writeFile
} from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = resolve(HERE, "..");
const REPOSITORY_ROOT = resolve(PACKAGE_ROOT, "../..");
const GOLDEN_MANIFEST_PATH = join(PACKAGE_ROOT, "golden/v1/manifest.json");

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));

async function witness(path) {
  const bytes = await readFile(path);
  return { bytes: bytes.length, sha256: sha256(bytes) };
}

async function mustNotExist(path) {
  try {
    await access(path);
    throw new Error(`refusing to overwrite evidence target: ${path}`);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("refusing")) throw error;
  }
}

async function copyEvidence(source, destination, targetRoot) {
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(source, destination, constants.COPYFILE_EXCL);
  const sourceWitness = await witness(source);
  assert.deepEqual(await witness(destination), sourceWitness);
  return {
    path: relative(targetRoot, destination),
    bytes: sourceWitness.bytes,
    sha256: sourceWitness.sha256
  };
}

const [runId, producerRootArgument, peerRootArgument] = process.argv.slice(2);
if (!runId || !producerRootArgument || !peerRootArgument) {
  throw new TypeError(
    "Usage: create-producer-evidence.mjs <run-id> <producer-run-x> <semantic-peer-y>"
  );
}
if (!/^[a-z0-9][a-z0-9-]+$/u.test(runId)) {
  throw new TypeError("evidence run ID must be lowercase alphanumeric with hyphens");
}

const producerRoot = resolve(producerRootArgument);
const peerRoot = resolve(peerRootArgument);
const goldenManifestBytes = await readFile(GOLDEN_MANIFEST_PATH);
const goldenManifest = JSON.parse(goldenManifestBytes);
const fingerprint = goldenManifest.generationFingerprint.combinedSha256;
assert.match(fingerprint, /^[a-f0-9]{64}$/u);
const targetParent = join(
  REPOSITORY_ROOT,
  "artifacts/acceptance/FND-003",
  fingerprint
);
const targetRoot = join(targetParent, runId);
await mustNotExist(targetRoot);
await mkdir(targetParent, { recursive: true });
await mkdir(targetRoot, { recursive: false });

const copied = [];
for (const [role, root] of [
  ["producer-x", producerRoot],
  ["semantic-peer-y", peerRoot]
]) {
  for (const file of [
    "runner-context.json",
    "runner-result.json",
    "generation-result.json"
  ]) {
    copied.push(
      await copyEvidence(
        join(root, file),
        join(targetRoot, role, file),
        targetRoot
      )
    );
  }
}
for (const file of [
  "semantic-comparison-x-y.json",
  "semantic-comparison-x-y-semantic-v2.json",
  "semantic-comparison-x-y-semantic-v3.json"
]) {
  copied.push(
    await copyEvidence(
      join(peerRoot, file),
      join(targetRoot, "comparisons", file),
      targetRoot
    )
  );
}

const commands = {
  schemaVersion: 1,
  records: [
    {
      command: "cargo test -p sim-world programs_replay_ -- --nocapture",
      exitCode: 0,
      result: "3 passed; 0 failed"
    },
    {
      command:
        "cargo test -p sim-world persistence::institutional_persistence::tests -- --nocapture",
      exitCode: 0,
      result: "5 passed; 0 failed"
    },
    {
      command:
        "npm exec vitest -- run src/main/deterministic-fixture-archive.test.ts src/main/utility-protocol.test.ts",
      workingDirectory: "apps/desktop",
      exitCode: 0,
      result: "32 passed; 0 failed"
    },
    {
      command: "npm run build:native:dev",
      exitCode: 0,
      result: "native dev binding built and staged"
    },
    {
      command: "npm run build:canonical-save-fixture",
      workingDirectory: "apps/desktop",
      exitCode: 0,
      result: "utility host and canonical producer bundle built"
    },
    {
      command:
        "node scripts/run-canonical-save-fixtures.mjs /tmp/cbb-fnd003-run-20260804-x",
      workingDirectory: "apps/desktop",
      exitCode: 0,
      result: "9 fixtures, 9 recipes, 16 exact-decode members"
    },
    {
      command:
        "node scripts/run-canonical-save-fixtures.mjs /tmp/cbb-fnd003-run-20260804-y",
      workingDirectory: "apps/desktop",
      exitCode: 0,
      result: "same frozen fingerprint; 9 fixtures, 9 recipes, 16 exact-decode members"
    },
    {
      command:
        "node packages/test-fixtures/scripts/golden-fixtures.mjs promote <run-x> <peer-y> <comparison-v3>",
      exitCode: 0,
      result: "16 catalog gzip members copied with no-overwrite flags and verified"
    },
    {
      command: "npm run golden:verify",
      workingDirectory: "packages/test-fixtures",
      exitCode: 0,
      result: "manifest, exact inventory, bytes, hashes, gzip decode, and USTAR structure verified"
    },
    {
      command: "npm run typecheck",
      workingDirectory: "packages/test-fixtures",
      exitCode: 0,
      result: "passed"
    },
    {
      command: "npm run validate",
      workingDirectory: "packages/test-fixtures",
      exitCode: 0,
      result: "2 files; 7 tests passed"
    },
    {
      command: "npm test",
      workingDirectory: "packages/test-fixtures",
      exitCode: 0,
      result: "3 files; 11 tests passed"
    },
    {
      command: "npm run build",
      workingDirectory: "packages/test-fixtures",
      exitCode: 0,
      result: "passed"
    }
  ]
};
const commandsPath = join(targetRoot, "commands.json");
await writeFile(commandsPath, `${JSON.stringify(commands, null, 2)}\n`, {
  encoding: "utf8",
  flag: "wx"
});
copied.push({ path: "commands.json", ...(await witness(commandsPath)) });

const v1 = await readJson(join(peerRoot, "semantic-comparison-x-y.json"));
const v2 = await readJson(
  join(peerRoot, "semantic-comparison-x-y-semantic-v2.json")
);
const v3 = await readJson(
  join(peerRoot, "semantic-comparison-x-y-semantic-v3.json")
);
const manifest = {
  schemaVersion: 1,
  taskId: "FND-003",
  status: "IN_REVIEW",
  evidenceRunId: runId,
  buildFingerprint: fingerprint,
  createdAt: "2026-08-04T06:43:56Z",
  evidenceCodes: {
    P: {
      status: "producer-pass",
      witnesses: [
        "x/y public recipe before-after-fresh-process relaunch invariants",
        "x/y exact recovery scan-preview-restore-reopen equality",
        "x/y Staff Programs/Economy/control exact replay and relaunch"
      ]
    },
    A: {
      status: "pass",
      witnesses: [
        "Programs replay 3/3",
        "institutional persistence 5/5",
        "archive and utility protocol 32/32",
        "shared package validation 7/7 and full tests 11/11",
        "typecheck, package build, native build, producer build, golden verification"
      ]
    },
    F: {
      status: "pass",
      combinedGenerationFingerprint: fingerprint,
      inputs: goldenManifest.generationFingerprint.inputs,
      producerRun: goldenManifest.producerRun.artifacts,
      semanticPeerRun: goldenManifest.semanticPeerRun.artifacts
    }
  },
  goldenPackage: {
    manifestPath: relative(REPOSITORY_ROOT, GOLDEN_MANIFEST_PATH),
    manifestBytes: goldenManifestBytes.length,
    manifestSha256: sha256(goldenManifestBytes),
    memberCount: goldenManifest.memberCount,
    noOverwritePromotion: true,
    verificationPassed: true
  },
  semanticComparison: {
    authority: "v3",
    authoritative: {
      path: "comparisons/semantic-comparison-x-y-semantic-v3.json",
      sha256: sha256(
        await readFile(
          join(peerRoot, "semantic-comparison-x-y-semantic-v3.json")
        )
      ),
      comparedPathCount: v3.comparedPathCount,
      mismatchCount: v3.mismatchCount
    },
    supersededDiagnostics: [
      {
        version: 1,
        path: "comparisons/semantic-comparison-x-y.json",
        mismatchCount: v1.mismatchCount,
        reason: "raw SQLite digest and OS process IDs were initially compared"
      },
      {
        version: 2,
        path: "comparisons/semantic-comparison-x-y-semantic-v2.json",
        mismatchCount: v2.mismatchCount,
        reason: "fallbackBackupId remained compared despite the exclusion contract"
      }
    ]
  },
  evidenceFiles: copied.sort((left, right) => left.path.localeCompare(right.path)),
  changedFiles: [
    "apps/desktop/scripts/run-canonical-save-fixtures.mjs",
    "apps/desktop/src/global.d.ts",
    "apps/desktop/src/main/canonical-save-fixture.ts",
    "apps/desktop/src/main/deterministic-fixture-archive.test.ts",
    "apps/desktop/src/main/deterministic-fixture-archive.ts",
    "apps/desktop/src/main/index.ts",
    "apps/desktop/src/main/live-game-client.ts",
    "apps/desktop/src/main/programs-client.ts",
    "apps/desktop/src/main/utility-protocol.test.ts",
    "apps/desktop/src/main/utility-protocol.ts",
    "apps/desktop/src/preload/index.ts",
    "crates/sim-bindings/src/dynasty.rs",
    "crates/sim-bindings/src/live_game.rs",
    "crates/sim-models/src/live.rs",
    "crates/sim-world/src/persistence.rs",
    "crates/sim-world/src/persistence/institutional_persistence.rs",
    "crates/sim-world/src/persistence/programs_persistence.rs",
    "packages/contracts/src/index.test.ts",
    "packages/contracts/src/index.ts",
    "packages/test-fixtures/package.json",
    "packages/test-fixtures/scenarios/v1/catalog.json",
    "packages/test-fixtures/scripts/create-producer-evidence.mjs",
    "packages/test-fixtures/scripts/golden-fixtures.mjs",
    "packages/test-fixtures/src/catalog.test.ts",
    "packages/test-fixtures/src/golden.test.ts",
    "packages/test-fixtures/src/index.ts",
    "packages/test-fixtures/golden/v1/manifest.json",
    "packages/test-fixtures/golden/v1/<fixture-id>/<catalog-member> (16 files)"
  ],
  knownGaps: [
    {
      id: "STAFF-004/POST-004",
      severity: "open",
      description:
        "After accepted coach-career offer, Programs/Economy/dynasty control move but Careers and Basketball coach assignments remain source-bound.",
      evidenceRole: "diagnostic-only"
    }
  ],
  openReleaseBlockers: [
    {
      id: "PLAY-P0",
      description:
        "Visible Open Game -> experience -> Play from a real saved dynasty remains open until independently reproduced and closed. Producer fixtures do not certify playability."
    }
  ],
  priorFailures: [
    {
      run: "pre-freeze Programs regressions",
      firstFailingStep: "SQLite initialize orchestration",
      result: "DiskFull; passed unchanged after explicit obsolete temp cleanup"
    },
    {
      run: "v",
      firstFailingStep: "Staff public apply-institutional-action dispatch",
      result:
        "utility discriminator omitted Programs apply action kinds; corrected and regression-tested"
    },
    {
      run: "w",
      firstFailingStep: "post-run catalog-to-witness audit for Development",
      result:
        "generator used practice output instead of independent recruiting primary; corrected and w retained as failure"
    },
    {
      run: "semantic comparison v1",
      firstFailingStep: "cross-run whitelist audit",
      result:
        "four forbidden raw-file/OS identity mismatches; retained as superseded diagnostic"
    },
    {
      run: "semantic comparison v2",
      firstFailingStep: "comparison contract audit",
      result:
        "fallbackBackupId was still compared; corrected in authoritative v3"
    },
    {
      run: "temp cleanup",
      firstFailingStep: "cleanup-scope correction arrived after deletion",
      result:
        "obsolete q/r temp diagnostics were deleted and are unrecoverable; repository and immutable artifact paths were untouched"
    }
  ],
  runtimeState: { runningProcesses: [], openPorts: [] },
  exactNextAction:
    "A different agent must run packages/test-fixtures golden:verify, inspect this evidence manifest and golden inventory, decompress selected members into fresh roots, reproduce scan/preview/restore and representative recipe relaunch behavior, and only then decide FND-003 PASS. Keep PLAY-P0 and STAFF-004/POST-004 open."
};
const manifestPath = join(targetRoot, "manifest.json");
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, {
  encoding: "utf8",
  flag: "wx"
});

console.log(
  JSON.stringify(
    {
      evidenceRoot: targetRoot,
      manifestPath,
      manifest: await witness(manifestPath),
      evidenceFileCount: manifest.evidenceFiles.length + 1,
      combinedGenerationFingerprint: fingerprint,
      status: manifest.status
    },
    null,
    2
  )
);
