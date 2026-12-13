import { createHash } from "node:crypto";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";

import { writeEvidence } from "../../../tools/verification/lib/evidence.mjs";
import {
  findPackagedNativeLoader,
  validateStagedNativeBuild
} from "./native-staging.mjs";

const require = createRequire(import.meta.url);
const [releaseArgument, fixtureArgument] = process.argv.slice(2);
if (releaseArgument === undefined || fixtureArgument === undefined) {
  throw new Error(
    "Usage: smoke-packaged-native.mjs <release-dir> <request-fixture>"
  );
}

const releaseRoot = resolve(releaseArgument);
const loaderPath = await findPackagedNativeLoader(releaseRoot);
const nativeDirectory = dirname(loaderPath);
const nativeBuild = await validateStagedNativeBuild({
  expectedProfile: "release",
  nativeDirectory
});
const binding = nativeBuild.binding;

const addon = require(loaderPath);
if (
  typeof addon.simulateGame !== "function" ||
  typeof addon.simulateGameAndPersist !== "function"
) {
  throw new Error("Packaged native loader has unexpected exports");
}

const fixture = await readFile(resolve(fixtureArgument), "utf8");
const scratch = await realpath(
  await mkdtemp(join(tmpdir(), "cbb-package-smoke-"))
);
try {
  const databasePath = join(scratch, "smoke.sqlite");
  const encoded = await addon.simulateGameAndPersist(fixture, databasePath);
  const result = JSON.parse(encoded);
  if (
    result.contractVersion !== 1 ||
    typeof result.checksum !== "string" ||
    result.checksum.length !== 64
  ) {
    throw new Error("Packaged native result failed smoke validation");
  }
  console.log(
    `Packaged native smoke passed: ${binding} checksum=${result.checksum}`
  );
  const loaderSha256 = createHash("sha256")
    .update(await readFile(loaderPath))
    .digest("hex");
  const bindingSha256 = createHash("sha256")
    .update(await readFile(join(nativeDirectory, binding)))
    .digest("hex");
  const evidencePath = await writeEvidence("package-native-smoke.json", {
    checksum: result.checksum,
    generatedAt: new Date().toISOString(),
    loaderSha256,
    nativeBinding: binding,
    nativeBindingSha256: bindingSha256,
    platform: { arch: process.arch, os: process.platform },
    status: "passed"
  });
  if (evidencePath) {
    console.log(`Evidence: ${evidencePath}`);
  }
} finally {
  await rm(scratch, { recursive: true, force: true });
}
