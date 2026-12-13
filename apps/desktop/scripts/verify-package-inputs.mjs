import { access } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { validateBrandAssets } from "./brand-assets.mjs";
import {
  NATIVE_BUILD_MANIFEST,
  validateStagedNativeBuild
} from "./native-staging.mjs";
import { validatePackagedProgramMarks } from "./program-marks.mjs";

const desktopRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const requiredFiles = [
  "dist/index.html",
  "dist-electron/main.cjs",
  "dist-electron/preload.cjs",
  "dist-electron/utility-host.cjs",
  "build/native/index.cjs",
  `build/native/${NATIVE_BUILD_MANIFEST}`
];

await Promise.all(
  requiredFiles.map(async (relativePath) => {
    await access(resolve(desktopRoot, relativePath));
  })
);
const brandEvidence = await validateBrandAssets();
const programMarkEvidence = await validatePackagedProgramMarks();

const nativeDirectory = resolve(desktopRoot, "build/native");
const expectedIdentity = `${process.platform}-${process.arch}`;
const nativeBuild = await validateStagedNativeBuild({
  expectedProfile: "release",
  nativeDirectory
});

console.log(
  `Packaging inputs verified for ${expectedIdentity}: release index.cjs + ${nativeBuild.binding}`
);
console.log(
  `Application brand verified: ${brandEvidence.files} deterministic assets`
);
console.log(
  `Program identity verified: ${programMarkEvidence.files} content-addressed marks · ${programMarkEvidence.assetSetDigest}`
);
