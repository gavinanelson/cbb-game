import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { writeEvidence } from "./lib/evidence.mjs";
import {
  exactVersion,
  extractSemanticVersion,
  runCommand
} from "./lib/process.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");
const require = createRequire(import.meta.url);

const EXPECTED = {
  node: "24.18.0",
  npm: "11.16.0",
  rustc: "1.97.1",
  cargo: "1.97.1",
  dependencies: {
    "@napi-rs/cli": "3.8.0",
    electron: "43.9.2",
    oxlint: "1.76.0",
    prettier: "3.9.6"
  },
  typescript: "7.0.2"
};

async function installedPackageVersion(packageName, searchRoot = ROOT) {
  const packageJsonPath = require.resolve(`${packageName}/package.json`, {
    paths: [searchRoot]
  });
  const packageJson = JSON.parse(await readFile(packageJsonPath, "utf8"));
  return packageJson.version;
}

function addVersionCheck(checks, name, output, expected) {
  let actual;
  let error;
  try {
    actual = extractSemanticVersion(output);
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught);
  }
  checks.push({
    actual: actual ?? output,
    error,
    expected,
    name,
    passed: !error && exactVersion(output, expected)
  });
}

function addTextCheck(checks, name, actual, expected) {
  checks.push({ actual, expected, name, passed: actual === expected });
}

async function main() {
  const checks = [];
  const packageJson = JSON.parse(
    await readFile(resolve(ROOT, "package.json"), "utf8")
  );
  const npmrc = await readFile(resolve(ROOT, ".npmrc"), "utf8");
  const cargoToml = await readFile(resolve(ROOT, "Cargo.toml"), "utf8");

  addVersionCheck(checks, "Node.js", process.version, EXPECTED.node);

  for (const [name, command, args, expected] of [
    ["npm", "npm", ["--version"], EXPECTED.npm],
    ["rustc", "rustc", ["--version"], EXPECTED.rustc],
    ["Cargo", "cargo", ["--version"], EXPECTED.cargo]
  ]) {
    try {
      const { stdout } = runCommand(command, args, { cwd: ROOT });
      addVersionCheck(checks, name, stdout, expected);
    } catch (caught) {
      checks.push({
        actual: null,
        error: caught instanceof Error ? caught.message : String(caught),
        expected,
        name,
        passed: false
      });
    }
  }

  for (const [name, command, args] of [
    ["rustfmt available", "rustfmt", ["--version"]],
    ["Clippy available", "cargo", ["clippy", "--version"]]
  ]) {
    try {
      const { stdout } = runCommand(command, args, { cwd: ROOT });
      checks.push({
        actual: stdout,
        expected: "available",
        name,
        passed: stdout.length > 0
      });
    } catch (caught) {
      checks.push({
        actual: null,
        error: caught instanceof Error ? caught.message : String(caught),
        expected: "available",
        name,
        passed: false
      });
    }
  }

  for (const [packageName, expected] of Object.entries(EXPECTED.dependencies)) {
    try {
      const actual = await installedPackageVersion(packageName);
      addTextCheck(checks, `${packageName} package`, actual, expected);
    } catch (caught) {
      checks.push({
        actual: null,
        error: caught instanceof Error ? caught.message : String(caught),
        expected,
        name: `${packageName} package`,
        passed: false
      });
    }
  }
  for (const workspace of [
    "apps/desktop",
    "packages/contracts",
    "packages/data-packs"
  ]) {
    try {
      const actual = await installedPackageVersion(
        "typescript",
        resolve(ROOT, workspace)
      );
      addTextCheck(
        checks,
        `TypeScript package (${workspace})`,
        actual,
        EXPECTED.typescript
      );
    } catch (caught) {
      checks.push({
        actual: null,
        error: caught instanceof Error ? caught.message : String(caught),
        expected: EXPECTED.typescript,
        name: `TypeScript package (${workspace})`,
        passed: false
      });
    }
  }

  addTextCheck(
    checks,
    "packageManager pin",
    packageJson.packageManager,
    `npm@${EXPECTED.npm}`
  );
  addTextCheck(
    checks,
    "Node engine pin",
    packageJson.engines?.node,
    EXPECTED.node
  );
  addTextCheck(
    checks,
    "npm engine pin",
    packageJson.engines?.npm,
    EXPECTED.npm
  );
  addTextCheck(
    checks,
    "strict install-script policy",
    /^strict-allow-scripts=true$/m.test(npmrc),
    true
  );
  for (const [dependency, allowed] of Object.entries({
    "electron-winstaller": false,
    "electron@43.9.2": true,
    "esbuild@0.28.1": true,
    fsevents: false
  })) {
    addTextCheck(
      checks,
      `install-script decision: ${dependency}`,
      packageJson.allowScripts?.[dependency],
      allowed
    );
  }

  for (const [name, pattern] of [
    [
      "napi exact pin, dynamic symbol loading, and N-API 8 feature",
      /napi\s*=\s*\{\s*version\s*=\s*"=3\.12\.0"[^}]*features\s*=\s*\[\s*"dyn-symbols"\s*,\s*"napi8"\s*\][^}]*\}/s
    ],
    ["napi-build exact pin", /napi-build\s*=\s*"=2\.4\.0"/],
    ["napi-derive exact pin", /napi-derive\s*=\s*"=3\.6\.1"/]
  ]) {
    addTextCheck(checks, name, pattern.test(cargoToml), true);
  }

  const failed = checks.filter((check) => !check.passed);
  const evidence = {
    checks,
    generatedAt: new Date().toISOString(),
    platform: { arch: process.arch, os: process.platform },
    status: failed.length === 0 ? "passed" : "failed"
  };
  const evidencePath = await writeEvidence("environment.json", evidence);

  for (const check of checks) {
    const marker = check.passed ? "PASS" : "FAIL";
    console.log(`${marker} ${check.name}: ${JSON.stringify(check.actual)}`);
    if (check.error) {
      console.error(`     ${check.error}`);
    }
  }
  if (evidencePath) {
    console.log(`Evidence: ${evidencePath}`);
  }
  if (failed.length > 0) {
    throw new Error(`${failed.length} environment/toolchain check(s) failed`);
  }
}

await main();
