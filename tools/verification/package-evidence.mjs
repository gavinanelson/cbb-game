import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, readdir, stat } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { writeEvidence } from "./lib/evidence.mjs";
import { extractSemanticVersion, runCommand } from "./lib/process.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const BUILDER_OS = new Map([
  ["darwin", "mac"],
  ["linux", "linux"],
  ["win32", "win"]
]);

export function parseArguments(arguments_) {
  const values = new Map();
  for (let index = 0; index < arguments_.length; index += 2) {
    const key = arguments_[index];
    const value = arguments_[index + 1];
    if (!key?.startsWith("--") || value === undefined) {
      throw new Error(
        "Usage: package-evidence.mjs --release <dir> --expected-os <linux|mac|win> --expected-arch <x64|arm64> --targets <comma-separated extensions>"
      );
    }
    values.set(key.slice(2), value);
  }
  const release = values.get("release");
  const expectedOs = values.get("expected-os");
  const expectedArch = values.get("expected-arch");
  const targets = values
    .get("targets")
    ?.split(",")
    .map((target) => target.trim().replace(/^\./, "").toLowerCase())
    .filter(Boolean);
  if (
    release === undefined ||
    !["linux", "mac", "win"].includes(expectedOs ?? "") ||
    !["x64", "arm64"].includes(expectedArch ?? "") ||
    targets === undefined ||
    targets.length === 0
  ) {
    throw new Error("Package evidence arguments are incomplete or unsupported");
  }
  return { expectedArch, expectedOs, release, targets };
}

async function sha256(path) {
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(path)) {
    digest.update(chunk);
  }
  return digest.digest("hex");
}

async function describeFile(path) {
  const metadata = await stat(path);
  return {
    bytes: metadata.size,
    file: path.slice(ROOT.length + 1).replaceAll("\\", "/"),
    sha256: await sha256(path)
  };
}

export async function collectPackageEvidence(options, env = process.env) {
  const actualOs = BUILDER_OS.get(process.platform);
  if (
    actualOs !== options.expectedOs ||
    process.arch !== options.expectedArch
  ) {
    throw new Error(
      `Package evidence expected ${options.expectedOs}-${options.expectedArch}, running on ${actualOs ?? process.platform}-${process.arch}`
    );
  }
  if (env.CBB_PACKAGE_MODE !== "unsigned") {
    throw new Error("Only the explicit unsigned package evidence lane exists");
  }
  if (env.CSC_IDENTITY_AUTO_DISCOVERY !== "false") {
    throw new Error(
      "Unsigned packages must disable signing identity discovery"
    );
  }

  const releaseRoot = resolve(ROOT, options.release);
  const entries = await readdir(releaseRoot, { withFileTypes: true });
  const artifacts = [];
  const artifactArchitectures =
    options.expectedOs === "linux" && options.expectedArch === "x64"
      ? ["x64", "x86_64"]
      : [options.expectedArch];
  for (const target of options.targets) {
    const matches = entries.filter(
      (entry) =>
        entry.isFile() &&
        extname(entry.name).slice(1).toLowerCase() === target &&
        artifactArchitectures.some((architecture) =>
          entry.name.includes(`-${options.expectedOs}-${architecture}.`)
        )
    );
    if (matches.length !== 1) {
      throw new Error(
        `Expected one ${options.expectedOs}-${options.expectedArch} .${target} artifact; found ${matches.map(({ name }) => name).join(", ") || "none"}`
      );
    }
    artifacts.push(await describeFile(resolve(releaseRoot, matches[0].name)));
  }

  const nativeRoot = resolve(ROOT, "apps/desktop/build/native");
  const nativeFiles = (await readdir(nativeRoot))
    .filter(
      (file) =>
        file === "index.cjs" ||
        (file.endsWith(".node") &&
          file.includes(`${process.platform}-${process.arch}`))
    )
    .sort();
  if (
    nativeFiles.length !== 2 ||
    nativeFiles.filter((file) => file.endsWith(".node")).length !== 1
  ) {
    throw new Error("Staged native resources are incomplete or ambiguous");
  }

  const evidenceDirectory = env.CBB_VERIFICATION_EVIDENCE_DIR;
  if (!evidenceDirectory) {
    throw new Error("CBB_VERIFICATION_EVIDENCE_DIR is required");
  }
  const smoke = JSON.parse(
    await readFile(
      resolve(evidenceDirectory, "package-native-smoke.json"),
      "utf8"
    )
  );
  if (
    smoke.status !== "passed" ||
    smoke.platform?.os !== process.platform ||
    smoke.platform?.arch !== process.arch
  ) {
    throw new Error("Packaged native smoke evidence is absent or mismatched");
  }

  const brandAssetPaths = [
    "apps/desktop/assets/brand/source/app-icon.svg",
    "apps/desktop/assets/brand/platform/linux/512x512.png",
    "apps/desktop/assets/brand/platform/windows/icon.ico",
    "apps/desktop/assets/brand/platform/mac/icon.icns",
    "apps/desktop/assets/brand/brand-assets.json",
    "apps/desktop/assets/brand/evidence/contact-sheet.png"
  ];

  const evidence = {
    applicationBrand: {
      artistReviewed: false,
      assets: await Promise.all(
        brandAssetPaths.map((path) => describeFile(resolve(ROOT, path)))
      ),
      source: "original-system-generated-vector",
      thirdPartySportsMarks: false
    },
    artifacts: artifacts.sort((left, right) =>
      left.file.localeCompare(right.file)
    ),
    commit: env.GITHUB_SHA ?? null,
    generatedAt: new Date().toISOString(),
    nativeResources: await Promise.all(
      nativeFiles.map((file) => describeFile(resolve(nativeRoot, file)))
    ),
    packagePolicy: {
      codeSigned: false,
      identityAutoDiscovery: false,
      notarized: false,
      published: false
    },
    platform: {
      arch: process.arch,
      builderOs: actualOs,
      nodeOs: process.platform,
      runnerArch: env.RUNNER_ARCH ?? null,
      runnerOs: env.RUNNER_OS ?? null
    },
    smoke: {
      checksum: smoke.checksum,
      nativeBinding: smoke.nativeBinding,
      status: smoke.status
    },
    status: "passed",
    toolchains: {
      cargo: extractSemanticVersion(
        runCommand("cargo", ["--version"], { cwd: ROOT }).stdout
      ),
      node: process.version.slice(1),
      npm: extractSemanticVersion(
        runCommand("npm", ["--version"], { cwd: ROOT }).stdout
      ),
      rustc: extractSemanticVersion(
        runCommand("rustc", ["--version"], { cwd: ROOT }).stdout
      )
    }
  };
  return evidence;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const options = parseArguments(process.argv.slice(2));
  const evidence = await collectPackageEvidence(options);
  const evidencePath = await writeEvidence("package-artifacts.json", evidence);
  console.log(
    `Package evidence passed for ${evidence.platform.builderOs}-${evidence.platform.arch}: ${evidence.artifacts.length} artifact(s)`
  );
  console.log(`Evidence: ${evidencePath}`);
}
