import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, extname, join, relative, resolve } from "node:path";
import { promisify } from "node:util";

import { auditTraceability, parseProgressDocument } from "./lib/auditor.mjs";
import { renderEvidenceMarkdown } from "./lib/manifest.mjs";

const execFileAsync = promisify(execFile);
const ROOT = resolve(import.meta.dirname, "../..");
const PROGRESS_PATH = join(ROOT, "docs/progress.md");
const TESTING_PATH = join(ROOT, "docs/testing.md");
const OUTPUT_DIRECTORY = resolve(
  ROOT,
  process.env.CBB_TRACEABILITY_OUTPUT_DIR ?? "artifacts/traceability"
);
const MARKER_PATTERN =
  /\b(TODO|FIXME|HACK|placeholder|skeleton|unverified|not implemented|stub)\b/i;
const SCANNED_EXTENSIONS = new Set([
  ".cjs",
  ".js",
  ".json",
  ".md",
  ".mjs",
  ".rs",
  ".toml",
  ".ts",
  ".tsx",
  ".yaml",
  ".yml"
]);
const EXCLUDED_DIRECTORIES = new Set([
  ".git",
  "artifacts",
  "build",
  "coverage",
  "dist",
  "node_modules",
  "out",
  "release",
  "target"
]);

const progressText = await readFile(PROGRESS_PATH, "utf8");
const testingText = await readFile(TESTING_PATH, "utf8");
const parsed = parseProgressDocument(progressText);
const artifactReferences = [
  ...new Set(parsed.evidence.flatMap(({ artifacts }) => artifacts))
].sort();
const artifactRecords = new Map();
for (const reference of artifactReferences) {
  artifactRecords.set(reference, await inspectArtifact(reference));
}
const markerFindings = await scanKnownMarkers();
const audit = auditTraceability({
  artifactRecords,
  markerFindings,
  progressText
});
const manifest = await buildManifest({
  artifactRecords,
  audit,
  markerFindings,
  progressText,
  testingText
});
const json = `${JSON.stringify(manifest, null, 2)}\n`;
const markdown = renderEvidenceMarkdown(manifest);
await mkdir(OUTPUT_DIRECTORY, { recursive: true });
const jsonPath = join(OUTPUT_DIRECTORY, "requirements-evidence.json");
const markdownPath = join(OUTPUT_DIRECTORY, "requirements-evidence.md");
await writeFile(jsonPath, json, "utf8");
await writeFile(markdownPath, markdown, "utf8");

console.log(`Claim integrity: ${manifest.claimIntegrity.toUpperCase()}`);
console.log(`Release readiness: ${manifest.releaseReadiness.toUpperCase()}`);
console.log(
  `Requirements: ${manifest.summary.requirements}; errors: ${manifest.summary.errors}; warnings: ${manifest.summary.warnings}`
);
console.log(`JSON evidence: ${relative(ROOT, jsonPath)}`);
console.log(`Markdown evidence: ${relative(ROOT, markdownPath)}`);
if (manifest.releaseReadiness === "red") {
  console.log("Release gates remain incomplete; see the generated manifest.");
}
if (manifest.claimIntegrity === "red") {
  process.exitCode = 1;
}

async function buildManifest({
  artifactRecords: records,
  audit: auditResult,
  markerFindings: markers,
  progressText: progressDocument,
  testingText: testingDocument
}) {
  const evidenceCounts = new Map();
  for (const row of auditResult.evidence) {
    for (const id of row.requirementIds) {
      evidenceCounts.set(id, (evidenceCounts.get(id) ?? 0) + 1);
    }
  }
  const requirements = auditResult.requirements.map((requirement) => ({
    evidenceRows: evidenceCounts.get(requirement.id) ?? 0,
    id: requirement.id,
    kind: requirement.kind,
    status: requirement.status
  }));
  const sourceFiles = [
    "docs/progress.md",
    "docs/testing.md",
    "package-lock.json",
    "Cargo.lock",
    ...(await collectFiles(join(ROOT, "tools/traceability"))).map((path) =>
      repositoryPath(path)
    )
  ].sort();
  const sourceHashes = [];
  for (const path of sourceFiles) {
    sourceHashes.push({
      path,
      sha256: await hashFile(join(ROOT, path))
    });
  }
  const sourceDigest = hashText(
    sourceHashes.map(({ path, sha256 }) => `${path}\0${sha256}`).join("\0")
  );
  const toolchain = await toolchainMetadata();
  const toolchainFindings = toolchain
    .filter(
      ({ expected, observed }) =>
        expected &&
        observed &&
        !String(observed).replace(/^v/, "").includes(String(expected))
    )
    .map(({ expected, name, observed }) => ({
      code: "toolchain-mismatch",
      message: `${name} expected ${expected} but observed ${observed}`,
      severity: "warning"
    }));
  const findings = [...auditResult.findings, ...toolchainFindings];
  const verified = requirements.filter(
    ({ status }) => status === "Verified"
  ).length;
  const implemented = requirements.filter(
    ({ status }) => status === "Implemented"
  ).length;
  return {
    artifacts: [...records.values()].sort((left, right) =>
      left.reference.localeCompare(right.reference)
    ),
    claimIntegrity: auditResult.claimIntegrity,
    evidence: auditResult.evidence,
    findings,
    knownMarkers: markers,
    releaseGatesRemaining: releaseGates(
      requirements,
      markers,
      toolchainFindings,
      records
    ),
    releaseReadiness: auditResult.releaseReadiness,
    repository: await repositoryMetadata(),
    requirements,
    schemaVersion: 1,
    sourceDigest,
    sourceHashes,
    summary: {
      errors: findings.filter(({ severity }) => severity === "error").length,
      implemented,
      requirements: requirements.length,
      verified,
      warnings: findings.filter(({ severity }) => severity === "warning").length
    },
    toolchain,
    traceabilitySources: {
      progressSha256: hashText(progressDocument),
      testingSha256: hashText(testingDocument)
    }
  };
}

async function inspectArtifact(reference) {
  if (/^https?:\/\//.test(reference)) {
    return {
      committed: false,
      exists: true,
      external: true,
      reference,
      sha256: null
    };
  }
  const cleanReference = reference.split("#", 1)[0];
  const absolutePath = resolve(dirname(PROGRESS_PATH), cleanReference);
  const path = repositoryPath(absolutePath);
  const exists = await fileExists(absolutePath);
  return {
    committed: exists ? await isCommitted(path) : false,
    exists,
    external: false,
    path,
    reference,
    sha256: exists ? await hashFile(absolutePath) : null
  };
}

async function scanKnownMarkers() {
  const roots = ["apps", "packages", "crates", "tools/verification"];
  const findings = [];
  for (const root of roots) {
    for (const path of await collectFiles(join(ROOT, root))) {
      if (
        !SCANNED_EXTENSIONS.has(extname(path)) ||
        path.includes(".test.") ||
        path.split(/[\\/]/).includes("tests")
      ) {
        continue;
      }
      const content = await readFile(path, "utf8");
      for (const [index, line] of content.split(/\r?\n/).entries()) {
        const match = MARKER_PATTERN.exec(line);
        if (match) {
          findings.push({
            line: index + 1,
            marker: match[1].toLowerCase(),
            path: repositoryPath(path)
          });
        }
      }
    }
  }
  return findings.sort(
    (left, right) =>
      left.path.localeCompare(right.path) || left.line - right.line
  );
}

async function collectFiles(directory) {
  if (!(await pathExists(directory))) {
    return [];
  }
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && EXCLUDED_DIRECTORIES.has(entry.name)) {
      continue;
    }
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(path)));
    } else if (entry.isFile()) {
      files.push(path);
    }
  }
  return files.sort();
}

async function repositoryMetadata() {
  const head = await commandOutput("git", ["rev-parse", "HEAD"], "unborn");
  const status = await commandOutput("git", ["status", "--porcelain"], "");
  return {
    dirty: status.length > 0,
    head
  };
}

async function toolchainMetadata() {
  const packageJson = JSON.parse(
    await readFile(join(ROOT, "package.json"), "utf8")
  );
  const rustToolchain = await readFile(
    join(ROOT, "rust-toolchain.toml"),
    "utf8"
  );
  const expectedRust =
    rustToolchain.match(/channel\s*=\s*"([^"]+)"/)?.[1] ?? "unknown";
  return [
    {
      expected: packageJson.engines.node,
      name: "node",
      observed: process.version,
      sha256: null
    },
    {
      expected: packageJson.engines.npm,
      name: "npm",
      observed: await commandOutput("npm", ["--version"], "unavailable"),
      sha256: null
    },
    {
      expected: expectedRust,
      name: "rustc",
      observed: await commandOutput("rustc", ["--version"], "unavailable"),
      sha256: null
    },
    {
      expected: null,
      name: "package-lock.json",
      observed: null,
      sha256: await hashFile(join(ROOT, "package-lock.json"))
    },
    {
      expected: null,
      name: "Cargo.lock",
      observed: null,
      sha256: await hashFile(join(ROOT, "Cargo.lock"))
    }
  ];
}

function releaseGates(requirements, markers, toolchainFindings, records) {
  const gates = [];
  const incompleteMilestones = requirements
    .filter(({ id, status }) => id.startsWith("M") && status !== "Verified")
    .map(({ id }) => id);
  const incompleteScenarios = requirements
    .filter(({ id, status }) => id.startsWith("AS") && status !== "Verified")
    .map(({ id }) => id);
  if (incompleteMilestones.length > 0) {
    gates.push(`Milestones not Verified: ${incompleteMilestones.join(", ")}.`);
  }
  if (incompleteScenarios.length > 0) {
    gates.push(
      `Acceptance scenarios not Verified: ${incompleteScenarios.join(", ")}.`
    );
  }
  gates.push(
    "Committed Windows, macOS, and Linux packaged-journey evidence is required."
  );
  gates.push(
    "Reference performance, long-horizon memory, accessibility, keyboard, recovery, signing, notarization, installer, and update evidence is required."
  );
  if (markers.length > 0) {
    gates.push(
      `${markers.length} known incomplete markers require disposition before M14 verification.`
    );
  }
  if (toolchainFindings.length > 0) {
    gates.push(
      `${toolchainFindings.length} local toolchain mismatches prevent this run from serving as accepted gate evidence.`
    );
  }
  const uncommittedArtifacts = [...records.values()].filter(
    ({ committed, exists }) => exists && !committed
  ).length;
  if (uncommittedArtifacts > 0) {
    gates.push(
      `${uncommittedArtifacts} referenced evidence artifacts are uncommitted and cannot support Verified claims.`
    );
  }
  return gates;
}

async function isCommitted(path) {
  try {
    await execFileAsync("git", ["ls-files", "--error-unmatch", "--", path], {
      cwd: ROOT
    });
    return true;
  } catch {
    return false;
  }
}

async function commandOutput(command, arguments_, fallback) {
  try {
    const { stdout } = await execFileAsync(command, arguments_, { cwd: ROOT });
    return stdout.trim();
  } catch {
    return fallback;
  }
}

async function pathExists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function fileExists(path) {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

async function hashFile(path) {
  return hashText(await readFile(path));
}

function hashText(value) {
  return createHash("sha256").update(value).digest("hex");
}

function repositoryPath(path) {
  return relative(ROOT, path).replaceAll("\\", "/");
}
