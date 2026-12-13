import { createHash } from "node:crypto";
import {
  lstat,
  mkdtemp,
  readFile,
  readdir,
  readlink,
  rm
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { validateBrandAssets } from "../../apps/desktop/scripts/brand-assets.mjs";
import { writeEvidence } from "./lib/evidence.mjs";
import { runCommand } from "./lib/process.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DESKTOP_ROOT = resolve(ROOT, "apps/desktop");
const DEFAULT_RELEASE_ROOT = resolve(DESKTOP_ROOT, "release");
const ICON_SIZES = [16, 24, 32, 48, 64, 128, 256, 512, 1024];

function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

export function parseDesktopEntry(source) {
  const values = {};
  for (const line of source.split(/\r?\n/)) {
    if (!line || line.startsWith("[") || line.startsWith("#")) {
      continue;
    }
    const separator = line.indexOf("=");
    if (separator > 0) {
      values[line.slice(0, separator)] = line.slice(separator + 1);
    }
  }
  return values;
}

async function findSoleAppImage(releaseRoot) {
  const matches = (await readdir(releaseRoot))
    .filter((name) => name.endsWith(".AppImage"))
    .sort();
  if (matches.length !== 1) {
    throw new Error(
      `Expected exactly one Linux AppImage; found ${matches.join(", ") || "none"}`
    );
  }
  return resolve(releaseRoot, matches[0]);
}

export async function collectLinuxBrandPackageEvidence(
  releaseRoot = DEFAULT_RELEASE_ROOT
) {
  if (process.platform !== "linux" || process.arch !== "x64") {
    throw new Error(
      "Packaged brand inspection currently supports Linux x64 only"
    );
  }
  const brandValidation = await validateBrandAssets();
  const brandManifest = JSON.parse(
    await readFile(
      resolve(DESKTOP_ROOT, "assets/brand/brand-assets.json"),
      "utf8"
    )
  );
  const appImage = await findSoleAppImage(resolve(releaseRoot));
  const temporaryRoot = await mkdtemp(join(tmpdir(), "cbb-brand-package-"));

  try {
    runCommand(appImage, ["--appimage-extract"], { cwd: temporaryRoot });
    const extractedRoot = resolve(temporaryRoot, "squashfs-root");
    const desktopFiles = (await readdir(extractedRoot))
      .filter((name) => name.endsWith(".desktop"))
      .sort();
    if (desktopFiles.length !== 1) {
      throw new Error(
        `Expected one packaged desktop entry; found ${desktopFiles.join(", ") || "none"}`
      );
    }
    const desktop = parseDesktopEntry(
      await readFile(resolve(extractedRoot, desktopFiles[0]), "utf8")
    );
    if (
      desktop.Name !== "CBB Dynasty" ||
      desktop.Icon !== "cbb-dynasty" ||
      desktop.Type !== "Application" ||
      !desktop.Categories?.split(";").includes("Game")
    ) {
      throw new Error(
        "Packaged desktop identity is incomplete or inconsistent"
      );
    }

    const icons = [];
    for (const size of ICON_SIZES) {
      const packagedPath = resolve(
        extractedRoot,
        `usr/share/icons/hicolor/${size}x${size}/apps/cbb-dynasty.png`
      );
      const data = await readFile(packagedPath);
      const digest = sha256(data);
      const sourcePath = `assets/brand/platform/linux/${size}x${size}.png`;
      const expected = brandManifest.files[sourcePath];
      if (
        expected?.dimensions !== `${size}x${size}` ||
        expected.sha256 !== digest
      ) {
        throw new Error(
          `Packaged ${size}px icon does not match the reviewed source asset`
        );
      }
      icons.push({
        bytes: data.length,
        dimensions: expected.dimensions,
        packagedPath: relative(extractedRoot, packagedPath).replaceAll(
          "\\",
          "/"
        ),
        sha256: digest,
        sourcePath
      });
    }

    const rootIconPath = resolve(extractedRoot, "cbb-dynasty.png");
    const rootIconMetadata = await lstat(rootIconPath);
    if (!rootIconMetadata.isSymbolicLink()) {
      throw new Error("Packaged root icon must be a symbolic launcher alias");
    }
    const rootIconTarget = await readlink(rootIconPath);
    if (
      rootIconTarget !==
      "usr/share/icons/hicolor/1024x1024/apps/cbb-dynasty.png"
    ) {
      throw new Error("Packaged root icon alias targets an unexpected asset");
    }

    const appImageData = await readFile(appImage);
    return {
      appImage: {
        bytes: appImageData.length,
        file: relative(ROOT, appImage).replaceAll("\\", "/"),
        sha256: sha256(appImageData)
      },
      applicationBrand: {
        artistReviewed: false,
        generatorVersion: brandManifest.generatorVersion,
        status: brandValidation.status,
        thirdPartySportsMarks: false
      },
      desktopEntry: {
        categories: desktop.Categories,
        file: desktopFiles[0],
        icon: desktop.Icon,
        name: desktop.Name,
        startupWmClass: desktop.StartupWMClass
      },
      generatedAt: new Date().toISOString(),
      icons,
      launcherAlias: {
        file: "cbb-dynasty.png",
        target: rootIconTarget
      },
      platform: {
        arch: process.arch,
        os: process.platform
      },
      scope: {
        macRuntimeInspected: false,
        windowsRuntimeInspected: false
      },
      status: "passed"
    };
  } finally {
    await rm(temporaryRoot, { force: true, recursive: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const releaseRoot =
    process.argv[2] === undefined
      ? DEFAULT_RELEASE_ROOT
      : resolve(process.argv[2]);
  const evidence = await collectLinuxBrandPackageEvidence(releaseRoot);
  const evidencePath = await writeEvidence(
    "application-brand-linux.json",
    evidence
  );
  console.log(
    `Packaged application brand passed: ${evidence.icons.length} Linux icon sizes`
  );
  console.log(
    evidencePath === null
      ? "Evidence path not configured"
      : `Evidence: ${evidencePath}`
  );
}
