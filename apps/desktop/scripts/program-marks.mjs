import { createHash } from "node:crypto";
import {
  copyFile,
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  unlink,
  writeFile
} from "node:fs/promises";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DESKTOP_ROOT = resolve(HERE, "..");
const REPOSITORY_ROOT = resolve(DESKTOP_ROOT, "../..");
const DATA_ROOT = resolve(
  REPOSITORY_ROOT,
  "packages/data-packs/fixtures/fictional-starter-production"
);
const LOGO_ROOT = resolve(DATA_ROOT, "assets/logos");
const STAGING_ROOT = resolve(DESKTOP_ROOT, "public/program-marks");
const DIST_ROOT = resolve(DESKTOP_ROOT, "dist/program-marks");
const CATALOG_PATH = resolve(
  DESKTOP_ROOT,
  "src/renderer/generated/program-mark-catalog.ts"
);
const EXPECTED_PROGRAM_COUNT = 364;
const DIGEST_PATTERN = /^[0-9a-f]{64}$/;
const PROGRAM_ID_PATTERN = /^prg_[a-z0-9]{8,32}$/;
const ASSET_ID_PATTERN = /^ast_[a-z0-9]{8,32}$/;
const SAFE_LOGO_PATH_PATTERN = /^assets\/logos\/[a-z0-9]+(?:-[a-z0-9]+)*\.svg$/;
const SAFE_STAGED_FILE_PATTERN = /^[0-9a-f]{64}\.svg$/;

function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

function relativeLuminance(color) {
  assert(/^#[0-9A-F]{6}$/.test(color), "Program color must be uppercase hex");
  const channels = [1, 3, 5].map((offset) => {
    const channel = Number.parseInt(color.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

export function colorContrastRatio(left, right) {
  const leftLuminance = relativeLuminance(left);
  const rightLuminance = relativeLuminance(right);
  return (
    (Math.max(leftLuminance, rightLuminance) + 0.05) /
    (Math.min(leftLuminance, rightLuminance) + 0.05)
  );
}

function canonicalize(value) {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .filter((key) => value[key] !== undefined)
      .map((key) => [key, canonicalize(value[key])])
  );
}

function canonicalHash(value) {
  return sha256(JSON.stringify(canonicalize(value)));
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function isWithin(root, candidate) {
  const pathFromRoot = relative(root, candidate);
  return (
    pathFromRoot !== "" &&
    pathFromRoot !== ".." &&
    !pathFromRoot.startsWith(`..${sep}`) &&
    !pathFromRoot.startsWith(sep)
  );
}

export function validateRuntimeProgramMarkSvg(source) {
  const sourceWithoutNamespace = source.replace(
    'xmlns="http://www.w3.org/2000/svg"',
    ""
  );
  assert(Buffer.byteLength(source, "utf8") <= 16 * 1024, "SVG is too large");
  assert(
    /^<svg\b[\s\S]*<\/svg>\s*$/.test(source),
    "SVG must be one complete document"
  );
  assert(
    /\bxmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(source) &&
      /\bviewBox="0 0 128 128"/.test(source) &&
      /\brole="img"/.test(source),
    "SVG is missing its fixed namespace, view box, or role"
  );
  assert(
    /<title\b[^>]*>[^<]{3,160}<\/title>/.test(source) &&
      /<desc\b[^>]*>[^<]{8,320}<\/desc>/.test(source),
    "SVG is missing its accessible title or description"
  );
  assert(
    !/<[!?]|<!\[CDATA\[|<!--|&#(?:x[0-9a-f]+|[0-9]+);/i.test(source) &&
      !/\bstyle\s*=/i.test(source),
    "SVG contains declarations, encoded markup, or inline styling"
  );
  assert(
    !/<(?:script|style|foreignObject|iframe|image|use|a|audio|video|object|embed)\b/i.test(
      source
    ) &&
      !/\b(?:href|xlink:href)\s*=/i.test(source) &&
      !/\bon[a-z]+\s*=/i.test(source) &&
      !/\burl\s*\(/i.test(source) &&
      !/(?:https?:|file:|data:|javascript:)/i.test(sourceWithoutNamespace),
    "SVG contains executable, embedded, or external content"
  );
}

async function readJson(relativePath) {
  return JSON.parse(await readFile(resolve(DATA_ROOT, relativePath), "utf8"));
}

async function collectSourceProgramMarks() {
  const [basePack, metadata, hashes, realLogoRoot] = await Promise.all([
    readJson("base-pack.v1.json"),
    readJson("metadata.v1.json"),
    readJson("hashes.v1.json"),
    realpath(LOGO_ROOT)
  ]);

  assert(
    basePack?.manifest?.packId === "pack-fictional-national-starter" &&
      basePack?.manifest?.kind === "base",
    "Program-mark source pack identity is invalid"
  );
  assert(
    metadata?.markSystem?.version === "initials-roundel-v1",
    "Program-mark generator metadata is invalid"
  );
  assert(
    Array.isArray(basePack.programs) &&
      basePack.programs.length === EXPECTED_PROGRAM_COUNT &&
      Array.isArray(basePack.assets) &&
      basePack.assets.length === EXPECTED_PROGRAM_COUNT &&
      Array.isArray(metadata.programs) &&
      metadata.programs.length === EXPECTED_PROGRAM_COUNT,
    "Program-mark source must contain exactly 364 programs and assets"
  );

  const assets = new Map();
  for (const asset of basePack.assets) {
    assert(
      ASSET_ID_PATTERN.test(asset.id) &&
        asset.kind === "logo" &&
        SAFE_LOGO_PATH_PATTERN.test(asset.path) &&
        DIGEST_PATTERN.test(asset.sha256),
      "Program-mark asset metadata is malformed"
    );
    assert(!assets.has(asset.id), "Program-mark asset IDs must be unique");
    assets.set(asset.id, asset);
  }

  const metadataByProgram = new Map();
  for (const entry of metadata.programs) {
    assert(
      PROGRAM_ID_PATTERN.test(entry.id) &&
        /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry.slug) &&
        /^[A-Z]{2}$/.test(entry.markMonogram),
      "Program-mark generator entry is malformed"
    );
    assert(
      !metadataByProgram.has(entry.id),
      "Program-mark metadata IDs must be unique"
    );
    metadataByProgram.set(entry.id, entry);
  }

  const programIds = new Set();
  const programDisplayNames = new Set();
  const assetDigests = new Set();
  const files = [];
  const contrast = {
    darkestPrimary: undefined,
    lightestSecondary: undefined,
    minimumColorPair: undefined,
    minimumPrimaryOnLight: undefined,
    minimumSecondaryOnDark: undefined
  };
  for (const program of basePack.programs) {
    assert(
      PROGRAM_ID_PATTERN.test(program.id) &&
        ASSET_ID_PATTERN.test(program.logoAssetId),
      "Program identity is missing a stable logo reference"
    );
    assert(!programIds.has(program.id), "Program IDs must be unique");
    programIds.add(program.id);
    const normalizedDisplayName = program.displayName
      .trim()
      .replaceAll(/\s+/g, " ")
      .toLocaleLowerCase("en-US");
    assert(
      normalizedDisplayName.length > 0 &&
        !programDisplayNames.has(normalizedDisplayName),
      "Program display names must be unique for exact-name runtime fallback"
    );
    programDisplayNames.add(normalizedDisplayName);

    const asset = assets.get(program.logoAssetId);
    const meta = metadataByProgram.get(program.id);
    assert(
      asset !== undefined && meta !== undefined,
      "Program mark is orphaned"
    );
    assert(
      asset.path === `assets/logos/${meta.slug}.svg`,
      "Program mark path does not match its generator identity"
    );
    assert(
      program.locationName === program.displayName &&
        program.locationName.toLowerCase().replaceAll(" ", "-") === meta.slug,
      "Program display identity does not match its generated mark"
    );
    const primaryLuminance = relativeLuminance(program.primaryColor);
    const secondaryLuminance = relativeLuminance(program.secondaryColor);
    const primaryOnLight = colorContrastRatio(program.primaryColor, "#FFFFFF");
    const colorPair = colorContrastRatio(
      program.primaryColor,
      program.secondaryColor
    );
    const secondaryOnDark = colorContrastRatio(
      program.secondaryColor,
      "#050B12"
    );
    assert(
      colorPair >= 4.5 && primaryOnLight >= 4.5 && secondaryOnDark >= 4.5,
      "Program brand colors do not meet their fixed light/dark surface contracts"
    );
    if (
      contrast.darkestPrimary === undefined ||
      primaryLuminance < contrast.darkestPrimary.luminance
    ) {
      contrast.darkestPrimary = {
        color: program.primaryColor,
        luminance: primaryLuminance,
        programId: program.id
      };
    }
    if (
      contrast.lightestSecondary === undefined ||
      secondaryLuminance > contrast.lightestSecondary.luminance
    ) {
      contrast.lightestSecondary = {
        color: program.secondaryColor,
        luminance: secondaryLuminance,
        programId: program.id
      };
    }
    if (
      contrast.minimumColorPair === undefined ||
      colorPair < contrast.minimumColorPair.ratio
    ) {
      contrast.minimumColorPair = {
        primaryColor: program.primaryColor,
        programId: program.id,
        ratio: colorPair,
        secondaryColor: program.secondaryColor
      };
    }
    if (
      contrast.minimumPrimaryOnLight === undefined ||
      primaryOnLight < contrast.minimumPrimaryOnLight.ratio
    ) {
      contrast.minimumPrimaryOnLight = {
        color: program.primaryColor,
        programId: program.id,
        ratio: primaryOnLight
      };
    }
    if (
      contrast.minimumSecondaryOnDark === undefined ||
      secondaryOnDark < contrast.minimumSecondaryOnDark.ratio
    ) {
      contrast.minimumSecondaryOnDark = {
        color: program.secondaryColor,
        programId: program.id,
        ratio: secondaryOnDark
      };
    }
    assert(
      !assetDigests.has(asset.sha256),
      "Each program must have a unique content-addressed mark"
    );
    assetDigests.add(asset.sha256);

    const sourcePath = resolve(DATA_ROOT, asset.path);
    const [sourceMetadata, resolvedSourcePath] = await Promise.all([
      lstat(sourcePath),
      realpath(sourcePath)
    ]);
    assert(
      sourceMetadata.isFile() &&
        !sourceMetadata.isSymbolicLink() &&
        isWithin(realLogoRoot, resolvedSourcePath),
      "Program-mark source escaped its fixed local asset root"
    );
    const source = await readFile(resolvedSourcePath);
    assert(
      sha256(source) === asset.sha256,
      "Program-mark source digest does not match the pack manifest"
    );
    validateRuntimeProgramMarkSvg(source.toString("utf8"));
    files.push({
      digest: asset.sha256,
      displayName: program.displayName,
      monogram: meta.markMonogram,
      programId: program.id,
      sourcePath: resolvedSourcePath
    });
  }

  files.sort((left, right) => left.programId.localeCompare(right.programId));
  const sortedAssetHashes = [...basePack.assets]
    .sort((left, right) => left.path.localeCompare(right.path))
    .map((asset) => ({ path: asset.path, sha256: asset.sha256 }));
  assert(
    canonicalHash(sortedAssetHashes) === hashes.assetsSha256,
    "Program-mark asset-set digest does not match hashes.v1.json"
  );
  assert(
    contrast.darkestPrimary !== undefined &&
      contrast.lightestSecondary !== undefined &&
      contrast.minimumColorPair !== undefined &&
      contrast.minimumPrimaryOnLight !== undefined &&
      contrast.minimumSecondaryOnDark !== undefined,
    "Program brand contrast summary is incomplete"
  );
  return { assetSetDigest: hashes.assetsSha256, contrast, files };
}

async function readSchools() {
  const teams = JSON.parse(
    await readFile(
      resolve(REPOSITORY_ROOT, "crates/sim-world/data/division1-2026.json"),
      "utf8"
    )
  );
  assert(teams.length === 365, "Expected the full Division I membership");
  return teams;
}

async function validateDivisionOneLogos(root) {
  const dir = resolve(root, "../division-one");
  const required = new Set((await readSchools()).map(({ id }) => `${id}.png`));
  const manifest = await readFile(
    resolve(DESKTOP_ROOT, "assets/division-one-logos.tsv"),
    "utf8"
  );
  const seen = new Set();
  const digests = new Set();
  for (const line of manifest.trim().split(/\r?\n/)) {
    const [name, digest] = line.split("\t");
    assert(
      /^[a-z0-9-]+\.png$/.test(name) && !seen.has(name),
      "Invalid Division I logo name"
    );
    seen.add(name);
    required.delete(name);
    const path = resolve(dir, name);
    assert((await lstat(path)).isFile(), "Expected a local logo file");
    const data = await readFile(path);
    assert(
      data.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" &&
        sha256(data) === digest,
      `Invalid Division I logo: ${name}`
    );
    digests.add(digest);
  }
  assert(
    !required.size &&
      digests.size === 397 &&
      (await readdir(dir)).length === 397,
    "Expected distinct logos for every school and conference"
  );
}

async function catalogSource(assetSetDigest, files) {
  const teams = await readSchools();
  const schools = teams
    .map(({ id, display, name, abbr, colors, coach }) => {
      const primary = colors[0];
      const foreground =
        colorContrastRatio(primary, "#FFFFFF") >= 4.5 ? "#FFFFFF" : "#000000";
      return (
        "  prg_" +
        String(id).padStart(8, "0") +
        ": " +
        JSON.stringify([
          name,
          display,
          abbr,
          primary,
          foreground,
          coach.join(" ")
        ])
      );
    })
    .join(",\n");
  const entries = files
    .map(
      (file, index) =>
        `  ${file.programId}: {
    digest: ${JSON.stringify(file.digest)},
    displayName: ${JSON.stringify(file.displayName)},
    monogram: ${JSON.stringify(file.monogram)}
  }${index === files.length - 1 ? "" : ","}`
    )
    .join("\n");
  return `/* This file is generated by scripts/program-marks.mjs. Do not edit. */
export interface ProgramMarkCatalogEntry {
  readonly digest: string;
  readonly displayName: string;
  readonly monogram: string;
}

export const PROGRAM_MARK_ASSET_SET_SHA256 =
  ${JSON.stringify(assetSetDigest)} as const;

export const PROGRAM_MARK_CATALOG: Readonly<
  Record<string, ProgramMarkCatalogEntry>
> = Object.freeze({
${entries}
});

// School, team, abbreviation, primary, text and opening head coach.
// Require a name match as legacy worlds share some numeric program IDs.
// prettier-ignore
export const DIVISION_ONE: Readonly<Record<string, readonly string[]>> = {
${schools}
};
`;
}

async function validateRuntimeDirectory(directory, files) {
  const expectedNames = new Set(files.map((file) => `${file.digest}.svg`));
  const actualNames = (await readdir(directory)).sort();
  assert(
    actualNames.length === expectedNames.size &&
      actualNames.every(
        (name) => SAFE_STAGED_FILE_PATTERN.test(name) && expectedNames.has(name)
      ),
    "Runtime program-mark directory does not match the validated catalog"
  );
  for (const file of files) {
    const runtimePath = resolve(directory, `${file.digest}.svg`);
    const metadata = await lstat(runtimePath);
    assert(
      metadata.isFile() && !metadata.isSymbolicLink(),
      "Runtime program mark must be a regular local file"
    );
    const content = await readFile(runtimePath);
    assert(
      sha256(content) === file.digest,
      "Runtime program-mark digest does not match its content address"
    );
  }
}

export async function stageProgramMarks() {
  const source = await collectSourceProgramMarks();
  await Promise.all([
    mkdir(STAGING_ROOT, { recursive: true }),
    mkdir(dirname(CATALOG_PATH), { recursive: true })
  ]);

  const allowedNames = new Set(
    source.files.map((file) => `${file.digest}.svg`)
  );
  for (const name of await readdir(STAGING_ROOT)) {
    assert(
      SAFE_STAGED_FILE_PATTERN.test(name),
      "Refusing to clean an unexpected entry from program-mark staging"
    );
    if (!allowedNames.has(name)) {
      await unlink(resolve(STAGING_ROOT, name));
    }
  }
  await Promise.all(
    source.files.map((file) =>
      copyFile(file.sourcePath, resolve(STAGING_ROOT, `${file.digest}.svg`))
    )
  );
  await writeFile(
    CATALOG_PATH,
    await catalogSource(source.assetSetDigest, source.files),
    "utf8"
  );
  await validateRuntimeDirectory(STAGING_ROOT, source.files);
  await validateDivisionOneLogos(STAGING_ROOT);
  return {
    assetSetDigest: source.assetSetDigest,
    contrast: source.contrast,
    files: source.files.length,
    interactionContrast: {
      default: colorContrastRatio("#F06418", "#050B12"),
      hover: colorContrastRatio("#FF7530", "#050B12")
    },
    status: "passed"
  };
}

export async function validatePackagedProgramMarks() {
  const source = await collectSourceProgramMarks();
  await validateRuntimeDirectory(DIST_ROOT, source.files);
  await validateDivisionOneLogos(DIST_ROOT);
  return {
    assetSetDigest: source.assetSetDigest,
    contrast: source.contrast,
    files: source.files.length,
    interactionContrast: {
      default: colorContrastRatio("#F06418", "#050B12"),
      hover: colorContrastRatio("#FF7530", "#050B12")
    },
    status: "passed"
  };
}

export async function validateStagedProgramMarks() {
  const source = await collectSourceProgramMarks();
  await validateRuntimeDirectory(STAGING_ROOT, source.files);
  await validateDivisionOneLogos(STAGING_ROOT);
  const actualCatalog = await readFile(CATALOG_PATH, "utf8");
  assert(
    actualCatalog ===
      (await catalogSource(source.assetSetDigest, source.files)),
    "Renderer program-mark catalog is not deterministic or current"
  );
  return {
    assetSetDigest: source.assetSetDigest,
    contrast: source.contrast,
    files: source.files.length,
    interactionContrast: {
      default: colorContrastRatio("#F06418", "#050B12"),
      hover: colorContrastRatio("#FF7530", "#050B12")
    },
    status: "passed"
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const command = process.argv[2] ?? "validate";
  const result =
    command === "stage"
      ? await stageProgramMarks()
      : command === "validate-package"
        ? await validatePackagedProgramMarks()
        : command === "validate"
          ? await validateStagedProgramMarks()
          : undefined;
  if (result === undefined) {
    throw new Error(`Unknown program-mark command: ${command}`);
  }
  console.log(
    `Program marks ${command} passed: ${result.files} assets · ${result.assetSetDigest}`
  );
  console.log(
    `Contrast: mark ${result.contrast.minimumColorPair.ratio.toFixed(
      2
    )}:1 · brand surfaces ${result.contrast.minimumPrimaryOnLight.ratio.toFixed(
      2
    )}:1 / ${result.contrast.minimumSecondaryOnDark.ratio.toFixed(
      2
    )}:1 · interaction ${result.interactionContrast.default.toFixed(
      2
    )}:1 / ${result.interactionContrast.hover.toFixed(2)}:1`
  );
}
