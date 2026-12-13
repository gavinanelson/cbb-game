import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

import {
  NATIVE_BUILD_MANIFEST,
  findPackagedNativeLoader,
  parseNativeBuildProfile,
  stageNativeBuild,
  validateStagedNativeBuild
} from "./native-staging.mjs";

test("desktop packaging keeps V8 snapshots supported and macOS directory builds runnable", () => {
  const configPath = resolve(
    import.meta.dirname,
    "../electron-builder.config.cjs"
  );
  const probe = spawnSync(
    process.execPath,
    [
      "-e",
      `const config = require(${JSON.stringify(configPath)}); process.stdout.write(JSON.stringify({ fuses: config.electronFuses, mac: config.mac }));`,
      "--",
      "--dir"
    ],
    { encoding: "utf8" }
  );

  assert.equal(probe.status, 0, probe.stderr);
  const config = JSON.parse(probe.stdout);
  assert.equal(config.fuses.loadBrowserProcessSpecificV8Snapshot, false);
  if (process.platform === "darwin") {
    assert.equal(config.mac.identity, "-");
    assert.equal(config.mac.hardenedRuntime, false);
  } else {
    assert.equal(config.mac.identity, null);
    assert.equal(config.mac.hardenedRuntime, true);
  }
});

test("native staging accepts only explicit dev and release profiles", () => {
  assert.equal(parseNativeBuildProfile("dev"), "dev");
  assert.equal(parseNativeBuildProfile("release"), "release");
  assert.throws(() => parseNativeBuildProfile(undefined), /must be/);
  assert.throws(() => parseNativeBuildProfile("debug"), /must be/);
});

test("packaged loader discovery accepts macOS Resources casing", async () => {
  const root = await mkdtemp(join(tmpdir(), "cbb-packaged-loader-"));
  const nativeDirectory = resolve(
    root,
    "CBB Dynasty.app/Contents/Resources/native"
  );
  const loader = resolve(nativeDirectory, "index.cjs");

  try {
    await mkdir(nativeDirectory, { recursive: true });
    await writeFile(loader, "packaged loader", "utf8");
    assert.equal(await findPackagedNativeLoader(root), loader);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("release staging clears stale addons and writes deterministic profile evidence", async () => {
  const root = await mkdtemp(join(tmpdir(), "cbb-native-staging-"));
  const desktopRoot = resolve(root, "apps/desktop");
  const source = resolve(root, "target/release");
  const destination = resolve(desktopRoot, "build/native");
  const binding = "index.testos-testarch.node";

  try {
    await mkdir(source, { recursive: true });
    await mkdir(destination, { recursive: true });
    await writeFile(resolve(source, "index.cjs"), "release loader", "utf8");
    await writeFile(resolve(source, binding), "release addon", "utf8");
    await writeFile(
      resolve(destination, "index.stale-platform.node"),
      "stale",
      "utf8"
    );

    const staged = await stageNativeBuild({
      architecture: "testarch",
      desktopRoot,
      platform: "testos",
      profile: "release"
    });

    assert.equal(staged.binding, binding);
    await assert.rejects(
      access(resolve(destination, "index.stale-platform.node"))
    );
    assert.equal(
      await readFile(resolve(destination, "index.cjs"), "utf8"),
      "release loader"
    );
    assert.deepEqual(
      JSON.parse(
        await readFile(resolve(destination, NATIVE_BUILD_MANIFEST), "utf8")
      ),
      {
        architecture: "testarch",
        binding,
        platform: "testos",
        profile: "release",
        schemaVersion: 1
      }
    );

    await validateStagedNativeBuild({
      architecture: "testarch",
      expectedProfile: "release",
      nativeDirectory: destination,
      platform: "testos"
    });
    await assert.rejects(
      validateStagedNativeBuild({
        architecture: "testarch",
        expectedProfile: "dev",
        nativeDirectory: destination,
        platform: "testos"
      }),
      /Expected a staged dev native addon/
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
