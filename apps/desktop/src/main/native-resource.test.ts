import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  buildUtilityProcessEnvironment,
  nativeLoaderCandidates,
  packagedNativeLoaderPath
} from "./native-resource.js";

describe("native resource resolution", () => {
  const resourcesPath = resolve("install/CBB Dynasty/resources");
  const packagedLoader = resolve(
    "install/CBB Dynasty/resources/native/index.cjs"
  );
  const bundleDirectory = resolve("workspace/apps/desktop/dist-electron");

  it("resolves production only through Electron resources/native", () => {
    expect(packagedNativeLoaderPath(resourcesPath)).toBe(packagedLoader);
    expect(
      nativeLoaderCandidates({
        bundleDirectory,
        configuredDevelopmentPath: resolve("tmp/untrusted.node"),
        isPackaged: true,
        mode: "production",
        resourcesPath
      })
    ).toEqual([packagedLoader]);
  });

  it("adds explicit development overrides after the packaged location", () => {
    const configuredDevelopmentPath = resolve("workspace/native/custom.cjs");
    expect(
      nativeLoaderCandidates({
        bundleDirectory,
        configuredDevelopmentPath,
        isPackaged: false,
        mode: "test",
        resourcesPath: resolve("workspace/apps/desktop")
      })
    ).toEqual([
      resolve("workspace/apps/desktop/native/index.cjs"),
      configuredDevelopmentPath,
      resolve("workspace/target/debug/index.cjs")
    ]);
  });

  it("ignores development addon overrides in a packaged runtime even when its environment says development", () => {
    expect(
      nativeLoaderCandidates({
        bundleDirectory,
        configuredDevelopmentPath: resolve("tmp/untrusted.cjs"),
        isPackaged: true,
        mode: "development",
        resourcesPath
      })
    ).toEqual([packagedLoader]);
  });

  it("sanitizes inherited Node injection controls and developer overrides for a packaged utility", () => {
    expect(
      buildUtilityProcessEnvironment(
        {
          CBB_RUNTIME_PACKAGED: "0",
          CBB_SIM_BINDINGS_PATH: "/tmp/untrusted.cjs",
          ELECTRON_RUN_AS_NODE: "1",
          NAPI_RS_NATIVE_LIBRARY_PATH: "/tmp/native-override.node",
          NODE_ENV: "development",
          NODE_OPTIONS: "--require=/tmp/inject.cjs",
          NODE_PATH: "/tmp/modules",
          PATH: "/usr/bin"
        },
        true
      )
    ).toEqual({
      CBB_RUNTIME_PACKAGED: "1",
      NODE_ENV: "production",
      PATH: "/usr/bin"
    });
  });
});
