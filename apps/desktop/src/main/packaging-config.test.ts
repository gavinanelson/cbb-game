import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

interface PackagingConfiguration {
  artifactName?: string;
  asar?: boolean;
  electronFuses?: {
    enableCookieEncryption?: boolean;
    enableEmbeddedAsarIntegrityValidation?: boolean;
    enableNodeCliInspectArguments?: boolean;
    enableNodeOptionsEnvironmentVariable?: boolean;
    grantFileProtocolExtraPrivileges?: boolean;
    loadBrowserProcessSpecificV8Snapshot?: boolean;
    onlyLoadAppFromAsar?: boolean;
    runAsNode?: boolean;
  };
  extraResources?: Array<{
    filter?: string[];
    from?: string;
    to?: string;
  }>;
  forceCodeSigning?: boolean;
  linux?: { icon?: string; target?: TargetConfiguration[] };
  mac?: {
    hardenedRuntime?: boolean;
    icon?: string;
    identity?: string | null;
    notarize?: boolean;
    target?: TargetConfiguration[];
  };
  win?: {
    icon?: string;
    signAndEditExecutable?: boolean;
    signExecutable?: boolean;
    target?: TargetConfiguration[];
  };
}

interface TargetConfiguration {
  arch?: string[];
  target?: string;
}

const require = createRequire(import.meta.url);
const configPath = fileURLToPath(
  new URL("../../electron-builder.config.cjs", import.meta.url)
);
const configuration = require(configPath) as PackagingConfiguration;

describe("production package configuration", () => {
  it("copies the staged loader and sole platform addon outside ASAR", () => {
    expect(configuration.asar).toBe(true);
    expect(configuration.extraResources).toEqual([
      {
        from: "build/native",
        to: "native",
        filter: ["index.cjs", "index.*.node", "native-build-profile.json"]
      }
    ]);
  });

  it("declares native targets for every supported desktop family", () => {
    expect(configuration.linux?.target).toEqual([
      { arch: ["x64"], target: "AppImage" }
    ]);
    expect(configuration.mac?.target).toEqual([
      { arch: ["arm64"], target: "dmg" },
      { arch: ["arm64"], target: "zip" }
    ]);
    expect(configuration.win?.target).toEqual([
      { arch: ["x64"], target: "nsis" },
      { arch: ["x64"], target: "zip" }
    ]);
    expect(configuration.artifactName).toBe(
      "${productName}-${version}-${os}-${arch}.${ext}"
    );
  });

  it("uses the reviewed deterministic brand assets for every platform", () => {
    expect(configuration.linux?.icon).toBe("assets/brand/platform/linux");
    expect(configuration.mac?.icon).toBe("assets/brand/platform/mac/icon.icns");
    expect(configuration.win?.icon).toBe(
      "assets/brand/platform/windows/icon.ico"
    );
    expect(configuration.win?.signAndEditExecutable).not.toBe(false);
  });

  it("fails closed to unsigned artifacts until a separate credentialed release lane exists", () => {
    expect(configuration.forceCodeSigning).toBe(false);
    expect(configuration.mac).toMatchObject({
      hardenedRuntime: true,
      identity: null,
      notarize: false
    });
    expect(configuration.win?.signExecutable).toBe(false);
  });

  it("locks packaged Electron to the embedded ASAR without unsupported V8 or Node controls", () => {
    expect(configuration.electronFuses).toEqual({
      enableCookieEncryption: true,
      enableEmbeddedAsarIntegrityValidation: true,
      enableNodeCliInspectArguments: false,
      enableNodeOptionsEnvironmentVariable: false,
      grantFileProtocolExtraPrivileges: true,
      loadBrowserProcessSpecificV8Snapshot: false,
      onlyLoadAppFromAsar: true,
      runAsNode: false
    });
  });

  it("keeps native staging and application builds ahead of public package scripts", async () => {
    const rootPackagePath = fileURLToPath(
      new URL("../../../../package.json", import.meta.url)
    );
    const packageWorkflowPath = fileURLToPath(
      new URL("../../../../.github/workflows/package.yml", import.meta.url)
    );
    const rootPackage = JSON.parse(await readFile(rootPackagePath, "utf8")) as {
      scripts: Record<string, string>;
    };
    const packageWorkflow = await readFile(packageWorkflowPath, "utf8");

    for (const name of [
      "package",
      "package:dir",
      "package:linux",
      "package:mac",
      "package:win",
      "package:ci:linux",
      "package:ci:mac",
      "package:ci:win"
    ]) {
      expect(rootPackage.scripts[name]).toMatch(
        /^npm run build:native:release && npm run build && /
      );
    }
    expect(rootPackage.scripts["build:native"]).toBe(
      "npm run build:native:dev"
    );
    expect(rootPackage.scripts["build:native:dev"]).toContain(
      "--profile native-dev"
    );
    expect(rootPackage.scripts["build:native:dev"]).toMatch(
      /stage:native --workspace @cbb\/desktop -- dev$/
    );
    expect(rootPackage.scripts["build:native:release"]).toContain("--release");
    expect(rootPackage.scripts["build:native:release"]).toMatch(
      /stage:native --workspace @cbb\/desktop -- release$/
    );
    expect(packageWorkflow).toMatch(
      /name: Build the host-native NAPI addon\s+run: npm run build:native:release/
    );
  });
});
