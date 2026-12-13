"use strict";

const isLocalDirectoryBuild =
  process.platform === "darwin" && process.argv.includes("--dir");

/** @type {import("electron-builder").Configuration} */
const configuration = {
  appId: "com.cbbdynasty.desktop",
  productName: "CBB Dynasty",
  executableName: "cbb-dynasty",
  asar: true,
  forceCodeSigning: false,
  npmRebuild: false,
  artifactName: "${productName}-${version}-${os}-${arch}.${ext}",
  electronFuses: {
    enableCookieEncryption: true,
    enableEmbeddedAsarIntegrityValidation: true,
    enableNodeCliInspectArguments: false,
    enableNodeOptionsEnvironmentVariable: false,
    grantFileProtocolExtraPrivileges: true,
    loadBrowserProcessSpecificV8Snapshot: false,
    onlyLoadAppFromAsar: true,
    runAsNode: false
  },
  directories: {
    output: "release"
  },
  files: ["dist/**/*", "dist-electron/**/*", "package.json", "!**/*.map"],
  extraResources: [
    {
      from: "build/native",
      to: "native",
      filter: ["index.cjs", "index.*.node", "native-build-profile.json"]
    }
  ],
  extraMetadata: {
    main: "dist-electron/main.cjs",
    dependencies: {}
  },
  linux: {
    category: "Game;Simulation",
    icon: "assets/brand/platform/linux",
    syncDesktopName: true,
    target: [
      {
        arch: ["x64"],
        target: "AppImage"
      }
    ]
  },
  mac: {
    category: "public.app-category.games",
    hardenedRuntime: !isLocalDirectoryBuild,
    icon: "assets/brand/platform/mac/icon.icns",
    identity: isLocalDirectoryBuild ? "-" : null,
    notarize: false,
    target: [
      {
        arch: ["arm64"],
        target: "dmg"
      },
      {
        arch: ["arm64"],
        target: "zip"
      }
    ]
  },
  win: {
    icon: "assets/brand/platform/windows/icon.ico",
    // Embed the application icon while keeping the package unsigned.
    signExecutable: false,
    target: [
      {
        arch: ["x64"],
        target: "nsis"
      },
      {
        arch: ["x64"],
        target: "zip"
      }
    ]
  },
  nsis: {
    oneClick: false,
    allowToChangeInstallationDirectory: true
  }
};

module.exports = configuration;
