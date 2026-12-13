import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import {
  REPO_ROOT,
  relativeRepoPath,
  resolveRepoPath,
  sha256File,
  stableStringify,
  treeDigest
} from "./common.mjs";

const EXCLUDED_SEGMENTS = new Set([
  ".git",
  ".cbb-preview",
  ".playwright-cli",
  ".turbo",
  "artifacts",
  "build",
  "captures",
  "coverage",
  "dist",
  "node_modules",
  "output",
  "release",
  "target"
]);

const EXCLUDED_SUFFIXES = [".log", ".sqlite", ".sqlite-shm", ".sqlite-wal"];

function shouldInclude(relativePath) {
  const normalized = relativePath.split(path.sep).join("/");
  const segments = normalized.split("/");
  if (segments.some((segment) => EXCLUDED_SEGMENTS.has(segment))) {
    return false;
  }
  return !EXCLUDED_SUFFIXES.some((suffix) => normalized.endsWith(suffix));
}

function commandOutput(command, arguments_) {
  const result = spawnSync(command, arguments_, {
    cwd: REPO_ROOT,
    encoding: "utf8",
    env: process.env
  });
  return result.status === 0
    ? result.stdout.trim()
    : `unavailable:${result.status ?? "spawn"}`;
}

export function deriveBuildFingerprint({
  sourceFingerprint: source,
  toolchain,
  outputs
}) {
  return createHash("sha256")
    .update(
      stableStringify({ sourceFingerprint: source, toolchain, outputs }, 0)
    )
    .digest("hex");
}

export function deriveEvidenceFingerprint({
  buildFingerprint,
  fixture,
  scenario,
  environment
}) {
  return createHash("sha256")
    .update(
      stableStringify({ buildFingerprint, fixture, scenario, environment }, 0)
    )
    .digest("hex");
}

export async function sourceFingerprint() {
  const inventory = spawnSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
    { cwd: REPO_ROOT, encoding: "buffer" }
  );
  if (inventory.status !== 0) {
    throw new Error(`git inventory failed with exit ${inventory.status}`);
  }
  const files = inventory.stdout
    .toString("utf8")
    .split("\0")
    .filter(Boolean)
    .filter(shouldInclude)
    .sort();
  const hash = createHash("sha256");
  let byteCount = 0;
  for (const relativePath of files) {
    const bytes = await readFile(resolveRepoPath(relativePath));
    hash.update(relativePath);
    hash.update("\0");
    hash.update(bytes);
    hash.update("\0");
    byteCount += bytes.byteLength;
  }
  return {
    algorithm: "sha256(path\\0bytes\\0)",
    sha256: hash.digest("hex"),
    fileCount: files.length,
    byteCount,
    exclusions: [...EXCLUDED_SEGMENTS].sort()
  };
}

async function digestBuildOutput(outputPath) {
  const absolutePath = resolveRepoPath(outputPath);
  const metadata = await lstat(absolutePath);
  if (metadata.isDirectory()) {
    const digest = await treeDigest(absolutePath);
    return {
      path: relativeRepoPath(absolutePath),
      kind: "tree-sha256",
      ...digest
    };
  }
  return {
    path: relativeRepoPath(absolutePath),
    kind: "file-sha256",
    sha256: await sha256File(absolutePath),
    byteCount: metadata.size,
    entryCount: 1
  };
}

export async function computeFingerprints(options = {}) {
  const source = await sourceFingerprint();
  const toolchain = {
    node: process.version,
    npm: commandOutput("npm", ["--version"]),
    rustc: commandOutput("rustc", ["--version"]),
    cargo: commandOutput("cargo", ["--version"]),
    platform: `${process.platform}-${process.arch}`
  };
  const outputs = [];
  for (const outputPath of [...(options.buildOutputs ?? [])].sort()) {
    outputs.push(await digestBuildOutput(outputPath));
  }
  const buildPayload = { sourceFingerprint: source.sha256, toolchain, outputs };
  const build = {
    sha256: deriveBuildFingerprint(buildPayload),
    toolchain,
    outputs
  };

  const fixturePath =
    options.fixturePath ?? "quality/fixtures/catalog-pointer.json";
  const scenarioPath =
    options.scenarioPath ?? "quality/scenarios/fnd005-registry-validation.json";
  const fixture = {
    path: relativeRepoPath(resolveRepoPath(fixturePath)),
    sha256: await sha256File(resolveRepoPath(fixturePath))
  };
  const scenario = {
    path: relativeRepoPath(resolveRepoPath(scenarioPath)),
    sha256: await sha256File(resolveRepoPath(scenarioPath))
  };
  const environment = {
    viewport: options.viewport ?? "non-ui",
    inputMode: options.inputMode ?? "non-ui-command",
    evidenceSchemaVersion: options.evidenceSchemaVersion ?? 2
  };
  const evidencePayload = {
    buildFingerprint: build.sha256,
    fixture,
    scenario,
    environment
  };
  const evidence = {
    sha256: deriveEvidenceFingerprint(evidencePayload),
    fixture,
    scenario,
    environment
  };

  return {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    source,
    build,
    evidence
  };
}
