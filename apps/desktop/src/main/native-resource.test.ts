import { describe, expect, it } from "vitest";

import {
  buildUtilityProcessEnvironment,
  nativeLoaderCandidates,
  packagedNativeLoaderPath
} from "./native-resource.js";

describe("native resource resolution", () => {
  it("resolves production only through Electron resources/native", () => {
    expect(packagedNativeLoaderPath("/opt/CBB Dynasty/resources")).toBe(
      "/opt/CBB Dynasty/resources/native/index.cjs"
    );
    expect(
      nativeLoaderCandidates({
        bundleDirectory: "/workspace/apps/desktop/dist-electron",
        configuredDevelopmentPath: "/tmp/untrusted.node",
        isPackaged: true,
        mode: "production",
        resourcesPath: "/opt/CBB Dynasty/resources"
      })
    ).toEqual(["/opt/CBB Dynasty/resources/native/index.cjs"]);
  });

  it("adds explicit development overrides after the packaged location", () => {
    expect(
      nativeLoaderCandidates({
        bundleDirectory: "/workspace/apps/desktop/dist-electron",
        configuredDevelopmentPath: "/workspace/native/custom.cjs",
        isPackaged: false,
        mode: "test",
        resourcesPath: "/workspace/apps/desktop"
      })
    ).toEqual([
      "/workspace/apps/desktop/native/index.cjs",
      "/workspace/native/custom.cjs",
      "/workspace/target/debug/index.cjs"
    ]);
  });

  it("ignores development addon overrides in a packaged runtime even when its environment says development", () => {
    expect(
      nativeLoaderCandidates({
        bundleDirectory: "/workspace/apps/desktop/dist-electron",
        configuredDevelopmentPath: "/tmp/untrusted.cjs",
        isPackaged: true,
        mode: "development",
        resourcesPath: "/opt/CBB Dynasty/resources"
      })
    ).toEqual(["/opt/CBB Dynasty/resources/native/index.cjs"]);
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
