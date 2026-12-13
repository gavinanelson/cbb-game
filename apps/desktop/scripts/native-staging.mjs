import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";

export const NATIVE_BUILD_MANIFEST = "native-build-profile.json";
const NATIVE_BUILD_MANIFEST_SCHEMA_VERSION = 1;
const NATIVE_BUILD_PROFILES = Object.freeze({
  dev: "native-dev",
  release: "release"
});

export function parseNativeBuildProfile(value) {
  if (value !== "dev" && value !== "release") {
    throw new TypeError(
      `Native build profile must be "dev" or "release"; received ${JSON.stringify(value)}`
    );
  }
  return value;
}

function bindingForPlatform(files, platform, architecture) {
  const bindings = files.filter((file) => /^index\..+\.node$/.test(file));
  const expectedIdentity = `${platform}-${architecture}`;
  const binding = bindings.find((file) =>
    file.includes(`.${expectedIdentity}`)
  );

  if (binding === undefined) {
    throw new Error(
      `Native output does not contain an ${expectedIdentity} addon; found ${bindings.join(", ") || "none"}`
    );
  }
  return binding;
}

export async function findPackagedNativeLoader(root) {
  const pending = [root];
  while (pending.length > 0) {
    const current = pending.shift();
    if (current === undefined) {
      break;
    }
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const candidate = join(current, entry.name);
      if (entry.isDirectory()) {
        pending.push(candidate);
        continue;
      }
      const nativeDirectory = dirname(candidate);
      const resourcesDirectory = dirname(nativeDirectory);
      if (
        entry.name === "index.cjs" &&
        basename(nativeDirectory) === "native" &&
        basename(resourcesDirectory).toLowerCase() === "resources"
      ) {
        return candidate;
      }
    }
  }
  throw new Error(`No packaged resources/native/index.cjs found under ${root}`);
}

export async function stageNativeBuild({
  architecture = process.arch,
  desktopRoot,
  platform = process.platform,
  profile
}) {
  const validatedProfile = parseNativeBuildProfile(profile);
  const source = resolve(
    desktopRoot,
    "../../target",
    NATIVE_BUILD_PROFILES[validatedProfile]
  );
  const destination = resolve(desktopRoot, "build/native");
  const files = await readdir(source);
  const binding = bindingForPlatform(files, platform, architecture);

  if (!files.includes("index.cjs")) {
    throw new Error(`Native output in ${source} does not contain index.cjs`);
  }

  await rm(destination, { recursive: true, force: true });
  await mkdir(destination, { recursive: true });
  for (const file of ["index.cjs", binding]) {
    await copyFile(resolve(source, file), resolve(destination, basename(file)));
  }
  await writeFile(
    resolve(destination, NATIVE_BUILD_MANIFEST),
    `${JSON.stringify(
      {
        architecture,
        binding,
        platform,
        profile: validatedProfile,
        schemaVersion: NATIVE_BUILD_MANIFEST_SCHEMA_VERSION
      },
      null,
      2
    )}\n`,
    "utf8"
  );

  return { binding, destination, profile: validatedProfile, source };
}

export async function validateStagedNativeBuild({
  architecture = process.arch,
  expectedProfile,
  nativeDirectory,
  platform = process.platform
}) {
  const validatedExpectedProfile = parseNativeBuildProfile(expectedProfile);
  const files = await readdir(nativeDirectory);
  const bindings = files.filter((file) => /^index\..+\.node$/.test(file));
  const expectedIdentity = `${platform}-${architecture}`;

  if (
    !files.includes("index.cjs") ||
    bindings.length !== 1 ||
    !bindings[0]?.includes(expectedIdentity)
  ) {
    throw new Error(
      `Expected index.cjs and exactly one ${expectedIdentity} native addon in ${nativeDirectory}; found ${bindings.join(", ") || "none"}`
    );
  }

  let manifest;
  try {
    manifest = JSON.parse(
      await readFile(resolve(nativeDirectory, NATIVE_BUILD_MANIFEST), "utf8")
    );
  } catch (error) {
    throw new Error(
      `Native build profile manifest is missing or invalid in ${nativeDirectory}`,
      { cause: error }
    );
  }

  const binding = bindings[0];
  if (
    manifest?.schemaVersion !== NATIVE_BUILD_MANIFEST_SCHEMA_VERSION ||
    manifest.profile !== validatedExpectedProfile ||
    manifest.platform !== platform ||
    manifest.architecture !== architecture ||
    manifest.binding !== binding
  ) {
    throw new Error(
      `Expected a staged ${validatedExpectedProfile} native addon for ${expectedIdentity}; manifest was ${JSON.stringify(manifest)}`
    );
  }

  return { binding, manifest };
}
