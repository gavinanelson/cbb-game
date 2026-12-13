import { createHash } from "node:crypto";

import { sha256Hex } from "./hash.js";
import {
  PROGRAM_MARK_FAMILIES,
  PROGRAM_MARK_MINIMUM_DISPLAY_PX,
  PROGRAM_MARK_SYSTEM_VERSION,
  PROGRAM_MARK_VIEW_BOX,
  generateProgramMarkSvg,
  selectProgramMarkFamily,
  validateProgramMarkSvg,
  type ProgramMarkFamily
} from "./program-marks.js";
import { resolveDataPackLayers } from "./resolve.js";
import {
  DATA_PACK_SCHEMA_VERSION,
  type BaseDataPack,
  type IdentityOverrideDataPack
} from "./schemas.js";
import {
  parseBaseDataPack,
  parseIdentityOverrideDataPack
} from "./validation.js";
import {
  STARTER_CONFERENCE_COUNT,
  STARTER_GENERATOR_SEED,
  STARTER_GENERATOR_VERSION,
  STARTER_PROGRAM_COUNT,
  STARTER_PROGRAMS_PER_CONFERENCE,
  STARTER_RIVALRY_COUNT
} from "./starter-metadata.js";

export {
  STARTER_CONFERENCE_COUNT,
  STARTER_GENERATOR_SEED,
  STARTER_GENERATOR_VERSION,
  STARTER_PROGRAM_COUNT,
  STARTER_PROGRAMS_PER_CONFERENCE,
  STARTER_RIVALRY_COUNT
} from "./starter-metadata.js";

// The v2 generator upgrades presentation assets without remapping the stable
// v1 fictional universe, its IDs, or its deterministic numeric attributes.
const STARTER_IDENTITY_MAPPING_VERSION = "fictional-starter-v1" as const;

export const LOCATION_ROOTS = [
  "Alder",
  "Amber",
  "Bracken",
  "Cedar",
  "Copper",
  "Dawn",
  "Ember",
  "Fern",
  "Flint",
  "Frost",
  "Granite",
  "Hazel",
  "Iron",
  "Juniper",
  "Laurel",
  "Maple",
  "Moss",
  "Northstar",
  "Oak",
  "Pine",
  "Quartz",
  "River",
  "Silver",
  "Stone",
  "Timber",
  "Willow",
  "Wind",
  "Zephyr"
] as const;

export const LOCATION_SUFFIXES = [
  "Bay",
  "Bend",
  "Crossing",
  "Falls",
  "Grove",
  "Harbor",
  "Heights",
  "Junction",
  "Mesa",
  "Point",
  "Ridge",
  "Springs",
  "Vale"
] as const;

export const CONFERENCE_NAMES = [
  "Aster Circuit",
  "Beacon Circuit",
  "Briar Circuit",
  "Cobalt Circuit",
  "Drift Circuit",
  "Ember Circuit",
  "Flint Circuit",
  "Forge Circuit",
  "Grove Circuit",
  "Harbor Circuit",
  "Indigo Circuit",
  "Juniper Circuit",
  "Kestrel Circuit",
  "Lantern Circuit",
  "Meridian Circuit",
  "Mosaic Circuit",
  "Nimbus Circuit",
  "Orchard Circuit",
  "Pioneer Circuit",
  "Quartz Circuit",
  "Relay Circuit",
  "Timber Circuit",
  "Umber Circuit",
  "Vantage Circuit",
  "Waypoint Circuit",
  "Willow Circuit",
  "Yonder Circuit",
  "Zephyr Circuit"
] as const;

const NICKNAMES = [
  "Auroras",
  "Beacons",
  "Comets",
  "Drifters",
  "Embers",
  "Foxes",
  "Guardians",
  "Harriers",
  "Ironwings",
  "Junipers",
  "Kestrels",
  "Lanterns",
  "Meteors",
  "Navigators",
  "Orchards",
  "Pathfinders",
  "Quarrymen",
  "Rangers",
  "Sentinels",
  "Trailblazers",
  "Voyagers",
  "Wayfarers",
  "Zephyrs"
] as const;

const CONFERENCE_PROFILES = [
  ["Northeast", "America/New_York"],
  ["Mid-Atlantic", "America/New_York"],
  ["Southeast", "America/New_York"],
  ["Great Lakes", "America/Detroit"],
  ["Heartland", "America/Chicago"],
  ["South Central", "America/Chicago"],
  ["Mountain", "America/Denver"],
  ["Pacific", "America/Los_Angeles"]
] as const;

export interface StarterProgramMetadata {
  id: string;
  slug: string;
  codeMark: string;
  markMonogram: string;
  markFamily: ProgramMarkFamily;
  region: string;
  timeZone: string;
  marketScore: number;
  prestigeScore: number;
  facilityScore: number;
  conferenceId: string;
  arenaId: string;
  protectedRivalryIds: string[];
}

export interface StarterArenaMetadata {
  id: string;
  ownerProgramId: string;
}

export interface StarterConferenceMetadata {
  id: string;
  region: string;
  timeZone: string;
}

export interface StarterMetadata {
  schemaVersion: 1;
  generatorVersion: typeof STARTER_GENERATOR_VERSION;
  generatorSeed: typeof STARTER_GENERATOR_SEED;
  authority: "non-authoritative-generator-metadata";
  markSystem: {
    version: typeof PROGRAM_MARK_SYSTEM_VERSION;
    families: readonly ProgramMarkFamily[];
    viewBox: typeof PROGRAM_MARK_VIEW_BOX;
    minimumDisplaySizePx: typeof PROGRAM_MARK_MINIMUM_DISPLAY_PX;
    backgroundSupport: readonly ["light", "dark"];
    validation: readonly [
      "dual-contrast-color-pair",
      "minimum-four-unit-strokes",
      "minimum-thirty-two-unit-lettering",
      "bounded-geometry-complexity"
    ];
  };
  schemaLimitations: string[];
  rustGeneratorAlignment: {
    source: "crates/sim-world/src/generator.rs";
    stableIdsAndCounts: true;
    conferenceAssignmentAndRivalryTopology: true;
    locationVocabulary: true;
    exactChaCha8IdentityMapping: false;
  };
  programs: StarterProgramMetadata[];
  conferences: StarterConferenceMetadata[];
  arenas: StarterArenaMetadata[];
}

export interface StarterHashManifest {
  schemaVersion: 1;
  generatorVersion: typeof STARTER_GENERATOR_VERSION;
  generatorSeed: typeof STARTER_GENERATOR_SEED;
  baseManifestSha256: string;
  baseLayerSha256: string;
  baseSnapshotSha256: string;
  identityManifestSha256: string;
  identityLayerSha256: string;
  identitySnapshotSha256: string;
  metadataSha256: string;
  assetsSha256: string;
}

export interface StarterBundle {
  basePack: BaseDataPack;
  identityOverridePack: IdentityOverrideDataPack;
  metadata: StarterMetadata;
  hashes: StarterHashManifest;
  assetFiles: Record<string, string>;
}

function stableId(
  prefix: "prg" | "cnf" | "arn" | "rvl" | "ast",
  index: number
) {
  return `${prefix}_${String(index + 1).padStart(8, "0")}`;
}

function rawSha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function stableNumber(key: string, minimum: number, maximum: number): number {
  const digest = rawSha256(
    `${STARTER_IDENTITY_MAPPING_VERSION}|${STARTER_GENERATOR_SEED}|${key}`
  );
  const value = Number.parseInt(digest.slice(0, 8), 16);
  return minimum + (value % (maximum - minimum + 1));
}

function slugify(value: string): string {
  return value.toLowerCase().replaceAll(" ", "-");
}

function codeMark(index: number): string {
  const first = Math.floor(index / 26);
  const second = index % 26;
  return String.fromCharCode(65 + first, 65 + second);
}

function markMonogram(locationName: string): string {
  return locationName
    .split(" ")
    .map((word) => word[0]!)
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function componentToHex(component: number): string {
  return Math.round(component).toString(16).padStart(2, "0").toUpperCase();
}

function generatedColors(index: number): [string, string] {
  const permutation = (index * 40_503) % 262_144;
  const red = 20 + (permutation & 63);
  const green = 20 + ((permutation >>> 6) & 63);
  const blue = 20 + ((permutation >>> 12) & 63);
  const primary = `#${componentToHex(red)}${componentToHex(
    green
  )}${componentToHex(blue)}`;
  const secondary = `#${componentToHex(255 - blue / 4)}${componentToHex(
    255 - red / 4
  )}${componentToHex(255 - green / 4)}`;
  return [primary, secondary];
}

function colorChannelToLinear(component: number): number {
  const channel = component / 255;
  return channel <= 0.04045
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4;
}

export function colorContrastRatio(left: string, right: string): number {
  const luminance = (color: string): number => {
    const red = Number.parseInt(color.slice(1, 3), 16);
    const green = Number.parseInt(color.slice(3, 5), 16);
    const blue = Number.parseInt(color.slice(5, 7), 16);
    return (
      0.2126 * colorChannelToLinear(red) +
      0.7152 * colorChannelToLinear(green) +
      0.0722 * colorChannelToLinear(blue)
    );
  };
  const [brighter, darker] = [luminance(left), luminance(right)].sort(
    (a, b) => b - a
  );
  return (brighter! + 0.05) / (darker! + 0.05);
}

function makeLocations(): string[] {
  return LOCATION_ROOTS.flatMap((root) =>
    LOCATION_SUFFIXES.map((suffix) => `${root} ${suffix}`)
  ).sort((left, right) => {
    const leftHash = rawSha256(
      `${STARTER_IDENTITY_MAPPING_VERSION}|${STARTER_GENERATOR_SEED}|${left}`
    );
    const rightHash = rawSha256(
      `${STARTER_IDENTITY_MAPPING_VERSION}|${STARTER_GENERATOR_SEED}|${right}`
    );
    return leftHash.localeCompare(rightHash) || left.localeCompare(right);
  });
}

function assertGeneratorInvariants(bundle: {
  basePack: BaseDataPack;
  metadata: StarterMetadata;
}): void {
  const { basePack, metadata } = bundle;
  if (
    basePack.programs.length !== STARTER_PROGRAM_COUNT ||
    basePack.conferences.length !== STARTER_CONFERENCE_COUNT ||
    basePack.arenas.length !== STARTER_PROGRAM_COUNT ||
    basePack.rivalries.length !== STARTER_RIVALRY_COUNT ||
    basePack.assets.length !== STARTER_PROGRAM_COUNT
  ) {
    throw new Error("Starter generator emitted an unexpected entity count");
  }

  if (
    new Set(metadata.programs.map((program) => program.slug)).size !==
      STARTER_PROGRAM_COUNT ||
    new Set(metadata.programs.map((program) => program.codeMark)).size !==
      STARTER_PROGRAM_COUNT
  ) {
    throw new Error("Starter generator emitted duplicate slugs or code marks");
  }

  for (const program of basePack.programs) {
    if (
      colorContrastRatio(program.primaryColor, program.secondaryColor) < 4.5
    ) {
      throw new Error(`Insufficient identity color contrast for ${program.id}`);
    }
    if (colorContrastRatio(program.primaryColor, "#FFFFFF") < 4.5) {
      throw new Error(
        `Primary identity color does not hold on light surfaces for ${program.id}`
      );
    }
    if (colorContrastRatio(program.secondaryColor, "#050B12") < 4.5) {
      throw new Error(
        `Secondary identity color does not hold on dark surfaces for ${program.id}`
      );
    }
  }
}

export function generateStarterBundle(): StarterBundle {
  const locations = makeLocations();
  const conferences = CONFERENCE_NAMES.map((displayName, index) => ({
    id: stableId("cnf", index),
    displayName,
    shortName: displayName.replace(/ Circuit$/, "")
  }));
  const conferenceMetadata = conferences.map((conference, index) => {
    const profile = CONFERENCE_PROFILES[index % CONFERENCE_PROFILES.length]!;
    return {
      id: conference.id,
      region: profile[0],
      timeZone: profile[1]
    };
  });
  const assetFiles: Record<string, string> = {};
  const programs = locations.map((locationName, index) => {
    const [primaryColor, secondaryColor] = generatedColors(index);
    const slug = slugify(locationName);
    const mark = markMonogram(locationName);
    const path = `assets/logos/${slug}.svg`;
    const identity = {
      programId: stableId("prg", index),
      locationName,
      codeMark: mark,
      primaryColor,
      secondaryColor,
      assetPath: path
    };
    const svg = generateProgramMarkSvg(identity);
    validateProgramMarkSvg(identity, svg);
    assetFiles[path] = svg;
    return {
      id: identity.programId,
      locationName,
      displayName: locationName,
      shortName: locationName,
      nickname:
        NICKNAMES[
          stableNumber(`${locationName}|nickname`, 0, NICKNAMES.length - 1)
        ]!,
      conferenceId: stableId(
        "cnf",
        Math.floor(index / STARTER_PROGRAMS_PER_CONFERENCE)
      ),
      arenaId: stableId("arn", index),
      primaryColor,
      secondaryColor,
      logoAssetId: stableId("ast", index)
    };
  });
  const arenas = programs.map((program, index) => ({
    id: stableId("arn", index),
    displayName: `${program.locationName} Fieldhouse`,
    locationName: program.locationName,
    capacity:
      4_000 + stableNumber(`${program.locationName}|capacity`, 0, 280) * 50
  }));
  const assets = programs.map((program, index) => {
    const path = `assets/logos/${slugify(program.locationName)}.svg`;
    return {
      id: stableId("ast", index),
      kind: "logo" as const,
      path,
      sha256: rawSha256(assetFiles[path]!)
    };
  });
  const rivalries = [];
  for (
    let conferenceStart = 0;
    conferenceStart < programs.length;
    conferenceStart += STARTER_PROGRAMS_PER_CONFERENCE
  ) {
    for (
      let offset = 0;
      offset + 1 < STARTER_PROGRAMS_PER_CONFERENCE;
      offset += 2
    ) {
      const left = programs[conferenceStart + offset]!;
      const right = programs[conferenceStart + offset + 1]!;
      rivalries.push({
        id: stableId("rvl", rivalries.length),
        displayName: `${left.locationName} and ${right.locationName} Series`,
        programIds: [left.id, right.id] as [string, string]
      });
    }
  }

  const basePack = parseBaseDataPack({
    manifest: {
      schemaVersion: DATA_PACK_SCHEMA_VERSION,
      packId: "pack-fictional-national-starter",
      packVersion: "1.0.0",
      displayName: "Fictional National Starter",
      author: "Project CBB Dynasty",
      description:
        "A complete original 364-program fictional starter universe with deterministic collegiate program marks.",
      compatibleGameVersion: ">=0.1.0 <1.0.0",
      kind: "base"
    },
    programs,
    conferences,
    arenas,
    rivalries,
    assets
  });

  const identityOverridePack = parseIdentityOverrideDataPack({
    manifest: {
      schemaVersion: DATA_PACK_SCHEMA_VERSION,
      packId: "pack-fictional-signal-identity",
      packVersion: "1.0.0",
      displayName: "Fictional Signal Identity",
      author: "Project CBB Dynasty",
      description:
        "An example identity-only layer that changes names and colors while retaining every stable structural ID.",
      compatibleGameVersion: ">=0.1.0 <1.0.0",
      kind: "identity-override",
      parentPackId: basePack.manifest.packId
    },
    programs: [
      {
        id: "prg_00000001",
        displayName: "Signal Coast",
        shortName: "Signal Coast",
        nickname: "Radiants",
        primaryColor: "#18324A",
        secondaryColor: "#F7D77A"
      },
      {
        id: "prg_00000002",
        displayName: "Copper Skyline",
        shortName: "Copper Sky",
        nickname: "Skykeepers",
        primaryColor: "#45274A",
        secondaryColor: "#F4D7F0"
      }
    ],
    conferences: [
      {
        id: "cnf_00000001",
        displayName: "Signal Coast Circuit",
        shortName: "Signal Coast"
      }
    ],
    arenas: [],
    rivalries: [],
    assets: []
  });

  const rivalryIdsByProgram = new Map<string, string[]>();
  for (const rivalry of rivalries) {
    for (const programId of rivalry.programIds) {
      const existing = rivalryIdsByProgram.get(programId) ?? [];
      existing.push(rivalry.id);
      rivalryIdsByProgram.set(programId, existing);
    }
  }
  const metadata: StarterMetadata = {
    schemaVersion: 1,
    generatorVersion: STARTER_GENERATOR_VERSION,
    generatorSeed: STARTER_GENERATOR_SEED,
    authority: "non-authoritative-generator-metadata",
    markSystem: {
      version: PROGRAM_MARK_SYSTEM_VERSION,
      families: PROGRAM_MARK_FAMILIES,
      viewBox: PROGRAM_MARK_VIEW_BOX,
      minimumDisplaySizePx: PROGRAM_MARK_MINIMUM_DISPLAY_PX,
      backgroundSupport: ["light", "dark"],
      validation: [
        "dual-contrast-color-pair",
        "minimum-four-unit-strokes",
        "minimum-thirty-two-unit-lettering",
        "bounded-geometry-complexity"
      ]
    },
    schemaLimitations: [
      "Program slug, stable two-letter code, display monogram, and mark family are not fields in data-pack schema v1.",
      "Region, time zone, market, prestige, and facility identity are not fields in data-pack schema v1.",
      "Arena ownership and protected-rivalry flags are inferred from existing references in data-pack schema v1."
    ],
    rustGeneratorAlignment: {
      source: "crates/sim-world/src/generator.rs",
      stableIdsAndCounts: true,
      conferenceAssignmentAndRivalryTopology: true,
      locationVocabulary: true,
      exactChaCha8IdentityMapping: false
    },
    programs: programs.map((program, index) => {
      const conference =
        conferenceMetadata[
          Math.floor(index / STARTER_PROGRAMS_PER_CONFERENCE)
        ]!;
      return {
        id: program.id,
        slug: slugify(program.locationName),
        codeMark: codeMark(index),
        markMonogram: markMonogram(program.locationName),
        markFamily: selectProgramMarkFamily({
          programId: program.id,
          locationName: program.locationName,
          codeMark: markMonogram(program.locationName),
          primaryColor: program.primaryColor,
          secondaryColor: program.secondaryColor,
          assetPath: `assets/logos/${slugify(program.locationName)}.svg`
        }),
        region: conference.region,
        timeZone: conference.timeZone,
        marketScore: stableNumber(`${program.locationName}|market`, 20, 99),
        prestigeScore: stableNumber(`${program.locationName}|prestige`, 15, 95),
        facilityScore: stableNumber(`${program.locationName}|facility`, 20, 98),
        conferenceId: program.conferenceId,
        arenaId: program.arenaId,
        protectedRivalryIds: rivalryIdsByProgram.get(program.id) ?? []
      };
    }),
    conferences: conferenceMetadata,
    arenas: programs.map((program, index) => ({
      id: stableId("arn", index),
      ownerProgramId: program.id
    }))
  };

  assertGeneratorInvariants({ basePack, metadata });

  const baseResolved = resolveDataPackLayers(basePack);
  const identityResolved = resolveDataPackLayers(basePack, [
    identityOverridePack
  ]);
  const sortedAssetHashes = Object.entries(assetFiles)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([path, content]) => ({ path, sha256: rawSha256(content) }));
  const hashes: StarterHashManifest = {
    schemaVersion: 1,
    generatorVersion: STARTER_GENERATOR_VERSION,
    generatorSeed: STARTER_GENERATOR_SEED,
    baseManifestSha256: sha256Hex(basePack.manifest),
    baseLayerSha256: baseResolved.sourceLayers[0]!.layerHash,
    baseSnapshotSha256: baseResolved.snapshotHash,
    identityManifestSha256: sha256Hex(identityOverridePack.manifest),
    identityLayerSha256: identityResolved.sourceLayers[1]!.layerHash,
    identitySnapshotSha256: identityResolved.snapshotHash,
    metadataSha256: sha256Hex(metadata),
    assetsSha256: sha256Hex(sortedAssetHashes)
  };

  return {
    basePack,
    identityOverridePack,
    metadata,
    hashes,
    assetFiles
  };
}
