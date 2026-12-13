import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  STARTER_CONFERENCE_COUNT,
  STARTER_PROGRAM_COUNT,
  STARTER_PROGRAMS_PER_CONFERENCE,
  STARTER_RIVALRY_COUNT,
  PROGRAM_MARK_FAMILIES,
  PROGRAM_MARK_MINIMUM_DISPLAY_PX,
  PROGRAM_MARK_SYSTEM_VERSION,
  colorContrastRatio,
  generateStarterBundle,
  parseBaseDataPack,
  parseIdentityOverrideDataPack,
  resolveDataPackLayers,
  safeAssetPathSchema,
  sha256Hex,
  validateProgramMarkSvg,
  type BaseDataPack,
  type IdentityOverrideDataPack,
  type StarterHashManifest,
  type StarterMetadata
} from "./index.js";

const fixtureRoot = fileURLToPath(
  new URL("../fixtures/fictional-starter-production/", import.meta.url)
);

async function loadJson(relativePath: string): Promise<unknown> {
  return JSON.parse(await readFile(join(fixtureRoot, relativePath), "utf8")) as
    object | unknown[];
}

async function loadCommittedBundle(): Promise<{
  basePack: BaseDataPack;
  identityOverridePack: IdentityOverrideDataPack;
  metadata: StarterMetadata;
  hashes: StarterHashManifest;
}> {
  return {
    basePack: parseBaseDataPack(await loadJson("base-pack.v1.json")),
    identityOverridePack: parseIdentityOverrideDataPack(
      await loadJson("identity-override.v1.json")
    ),
    metadata: (await loadJson("metadata.v1.json")) as StarterMetadata,
    hashes: (await loadJson("hashes.v1.json")) as StarterHashManifest
  };
}

function expectUnique(values: readonly string[]): void {
  expect(new Set(values).size).toBe(values.length);
}

describe("production fictional starter generation", () => {
  it("has exact full-scale counts and Rust-aligned stable IDs", async () => {
    const { basePack } = await loadCommittedBundle();

    expect(basePack.programs).toHaveLength(STARTER_PROGRAM_COUNT);
    expect(basePack.conferences).toHaveLength(STARTER_CONFERENCE_COUNT);
    expect(basePack.arenas).toHaveLength(STARTER_PROGRAM_COUNT);
    expect(basePack.rivalries).toHaveLength(STARTER_RIVALRY_COUNT);
    expect(basePack.assets).toHaveLength(STARTER_PROGRAM_COUNT);

    expect(basePack.programs.map(({ id }) => id)).toEqual(
      Array.from(
        { length: STARTER_PROGRAM_COUNT },
        (_, index) => `prg_${String(index + 1).padStart(8, "0")}`
      )
    );
    expect(basePack.conferences.map(({ id }) => id)).toEqual(
      Array.from(
        { length: STARTER_CONFERENCE_COUNT },
        (_, index) => `cnf_${String(index + 1).padStart(8, "0")}`
      )
    );
    expect(basePack.arenas.map(({ id }) => id)).toEqual(
      Array.from(
        { length: STARTER_PROGRAM_COUNT },
        (_, index) => `arn_${String(index + 1).padStart(8, "0")}`
      )
    );
    expect(basePack.rivalries.map(({ id }) => id)).toEqual(
      Array.from(
        { length: STARTER_RIVALRY_COUNT },
        (_, index) => `rvl_${String(index + 1).padStart(8, "0")}`
      )
    );
  });

  it("has no duplicate or dangling references and owns one arena per program", async () => {
    const { basePack, metadata } = await loadCommittedBundle();
    const conferenceIds = new Set(basePack.conferences.map(({ id }) => id));
    const arenaIds = new Set(basePack.arenas.map(({ id }) => id));
    const programIds = new Set(basePack.programs.map(({ id }) => id));
    const assetIds = new Set(basePack.assets.map(({ id }) => id));

    expectUnique(basePack.programs.map(({ id }) => id));
    expectUnique(basePack.conferences.map(({ id }) => id));
    expectUnique(basePack.arenas.map(({ id }) => id));
    expectUnique(basePack.rivalries.map(({ id }) => id));
    expectUnique(basePack.assets.map(({ id }) => id));
    expectUnique(basePack.assets.map(({ path }) => path));
    expectUnique(basePack.programs.map(({ arenaId }) => arenaId));

    for (const program of basePack.programs) {
      expect(conferenceIds.has(program.conferenceId)).toBe(true);
      expect(arenaIds.has(program.arenaId)).toBe(true);
      expect(assetIds.has(program.logoAssetId!)).toBe(true);
    }
    for (const rivalry of basePack.rivalries) {
      expect(programIds.has(rivalry.programIds[0])).toBe(true);
      expect(programIds.has(rivalry.programIds[1])).toBe(true);
    }

    const ownerByArena = new Map(
      metadata.arenas.map(({ id, ownerProgramId }) => [id, ownerProgramId])
    );
    expect(ownerByArena.size).toBe(STARTER_PROGRAM_COUNT);
    for (const program of basePack.programs) {
      expect(ownerByArena.get(program.arenaId)).toBe(program.id);
    }
  });

  it("distributes 13 programs per conference and symmetric protected rivalries", async () => {
    const { basePack, metadata } = await loadCommittedBundle();
    const programById = new Map(
      basePack.programs.map((program) => [program.id, program])
    );
    const conferenceSizes = new Map<string, number>();
    for (const program of basePack.programs) {
      conferenceSizes.set(
        program.conferenceId,
        (conferenceSizes.get(program.conferenceId) ?? 0) + 1
      );
    }
    expect([...conferenceSizes.values()]).toEqual(
      Array.from(
        { length: STARTER_CONFERENCE_COUNT },
        () => STARTER_PROGRAMS_PER_CONFERENCE
      )
    );

    const rivalryIdsByProgram = new Map(
      metadata.programs.map(({ id, protectedRivalryIds }) => [
        id,
        protectedRivalryIds
      ])
    );
    const partnerByProgram = new Map<string, string>();
    for (const rivalry of basePack.rivalries) {
      const [leftId, rightId] = rivalry.programIds;
      expect(programById.get(leftId)!.conferenceId).toBe(
        programById.get(rightId)!.conferenceId
      );
      expect(rivalryIdsByProgram.get(leftId)).toEqual([rivalry.id]);
      expect(rivalryIdsByProgram.get(rightId)).toEqual([rivalry.id]);
      partnerByProgram.set(leftId, rightId);
      partnerByProgram.set(rightId, leftId);
    }
    for (const [programId, partnerId] of partnerByProgram) {
      expect(partnerByProgram.get(partnerId)).toBe(programId);
    }
    expect(
      metadata.programs.filter(
        ({ protectedRivalryIds }) => protectedRivalryIds.length === 0
      )
    ).toHaveLength(STARTER_CONFERENCE_COUNT);
  });

  it("keeps identity marks, slugs, color pairs, and asset paths safe and original", async () => {
    const { basePack, metadata } = await loadCommittedBundle();
    expectUnique(metadata.programs.map(({ slug }) => slug));
    expectUnique(metadata.programs.map(({ codeMark }) => codeMark));
    expectUnique(
      basePack.programs.map(
        ({ primaryColor, secondaryColor }) =>
          `${primaryColor}|${secondaryColor}`
      )
    );
    expect(
      metadata.programs.every(({ codeMark }) => /^[A-Z]{2}$/.test(codeMark))
    ).toBe(true);
    expect(
      basePack.programs.every(
        ({ primaryColor, secondaryColor }) =>
          colorContrastRatio(primaryColor, secondaryColor) >= 4.5 &&
          colorContrastRatio(primaryColor, "#FFFFFF") >= 4.5 &&
          colorContrastRatio(secondaryColor, "#050B12") >= 4.5
      )
    ).toBe(true);
    expect(metadata.markSystem).toMatchObject({
      version: PROGRAM_MARK_SYSTEM_VERSION,
      families: PROGRAM_MARK_FAMILIES,
      viewBox: "0 0 128 128",
      minimumDisplaySizePx: PROGRAM_MARK_MINIMUM_DISPLAY_PX,
      backgroundSupport: ["light", "dark"]
    });
    expect(
      new Set(metadata.programs.map(({ markFamily }) => markFamily))
    ).toEqual(new Set(PROGRAM_MARK_FAMILIES));
    const assetHashes = new Set<string>();

    const prohibitedBranding = [
      "Alabama",
      "Auburn",
      "Duke",
      "Georgia",
      "North Carolina",
      "NCAA",
      "March Madness"
    ];
    for (const name of [
      ...basePack.programs.map(({ displayName }) => displayName),
      ...basePack.conferences.map(({ displayName }) => displayName)
    ]) {
      expect(
        prohibitedBranding.every(
          (term) => name.toLowerCase() !== term.toLowerCase()
        )
      ).toBe(true);
    }

    const metadataById = new Map(
      metadata.programs.map((program) => [program.id, program])
    );
    const programByLogoId = new Map(
      basePack.programs.map((program) => [program.logoAssetId!, program])
    );
    await Promise.all(
      basePack.assets.map(async (asset) => {
        expect(safeAssetPathSchema.parse(asset.path)).toBe(asset.path);
        const svg = await readFile(join(fixtureRoot, asset.path), "utf8");
        const sha256 = createHash("sha256").update(svg).digest("hex");
        expect(sha256).toBe(asset.sha256);
        expect(assetHashes.has(sha256)).toBe(false);
        assetHashes.add(sha256);
        const program = programByLogoId.get(asset.id)!;
        const programMetadata = metadataById.get(program.id)!;
        expect(asset.path).toBe(`assets/logos/${programMetadata.slug}.svg`);
        expect(
          validateProgramMarkSvg(
            {
              programId: program.id,
              locationName: program.locationName,
              codeMark: programMetadata.markMonogram,
              primaryColor: program.primaryColor,
              secondaryColor: program.secondaryColor,
              assetPath: asset.path
            },
            svg
          ).family
        ).toBe(programMetadata.markFamily);
        expect(svg).toMatch(/^<svg /);
        expect(svg).toContain('viewBox="0 0 128 128"');
        expect(svg).toContain("<title ");
        expect(svg).toContain("<desc ");
        expect(svg).not.toMatch(/place(?:holder)/i);
        expect(svg).not.toMatch(
          /<(?:script|image)\b|(?:href|src)=["']https?:/i
        );
      })
    );
    expect(assetHashes.size).toBe(STARTER_PROGRAM_COUNT);
  });

  it("regenerates byte-equivalent data and pinned SHA-256 hashes", async () => {
    const committed = await loadCommittedBundle();
    const first = generateStarterBundle();
    const repeated = generateStarterBundle();

    expect(repeated).toEqual(first);
    expect(committed.basePack).toEqual(first.basePack);
    expect(committed.identityOverridePack).toEqual(first.identityOverridePack);
    expect(committed.metadata).toEqual(first.metadata);
    expect(committed.hashes).toEqual(first.hashes);
    expect(first.hashes).toEqual({
      schemaVersion: 1,
      generatorVersion: "fictional-starter-v2",
      generatorSeed: 42,
      baseManifestSha256:
        "5a73bfe8535748a57dd963368819cdc2dc3cfc14663493e72f1fb7f36bbac4bc",
      baseLayerSha256:
        "a52f554437c43609b25282cab40f26958997de534e74ac648ea3609191784639",
      baseSnapshotSha256:
        "b159fbd45916b79b2ee96b5202c6819810b2f0564a98d6b6ba3bf91eef4d846e",
      identityManifestSha256:
        "d058c3a290f2975be952962d7cd06ed29256d5dbc4c9f38617fe0c3a278ac5c2",
      identityLayerSha256:
        "148305e0a442f644ef735a16739d34c13f19d9d019bdc181d091c7f19dc1958c",
      identitySnapshotSha256:
        "11033bd4172b1fb9bb1d571504cafc76be17843f4ca22cc3008a0935a20d5d19",
      metadataSha256:
        "c3a667408137b1a048a866cac297659ecf875798151e5dcb95dcaee6e4c63b87",
      assetsSha256:
        "9f33b8232d79deeb2843c3b98f97e4680c3e6260f98571a09e64dd448d68ad40"
    });

    const resolvedBase = resolveDataPackLayers(first.basePack);
    const resolvedIdentity = resolveDataPackLayers(first.basePack, [
      first.identityOverridePack
    ]);
    expect(sha256Hex(first.basePack.manifest)).toBe(
      first.hashes.baseManifestSha256
    );
    expect(resolvedBase.sourceLayers[0]!.layerHash).toBe(
      first.hashes.baseLayerSha256
    );
    expect(resolvedBase.snapshotHash).toBe(first.hashes.baseSnapshotSha256);
    expect(resolvedIdentity.sourceLayers[1]!.layerHash).toBe(
      first.hashes.identityLayerSha256
    );
    expect(resolvedIdentity.snapshotHash).toBe(
      first.hashes.identitySnapshotSha256
    );
  });

  it("applies the example identity pack without changing structural IDs", async () => {
    const { basePack, identityOverridePack } = await loadCommittedBundle();
    const resolved = resolveDataPackLayers(basePack, [identityOverridePack]);

    expect(resolved.programs.map(({ id }) => id)).toEqual(
      basePack.programs.map(({ id }) => id)
    );
    expect(
      resolved.programs.map(({ id, conferenceId, arenaId }) => ({
        id,
        conferenceId,
        arenaId
      }))
    ).toEqual(
      basePack.programs.map(({ id, conferenceId, arenaId }) => ({
        id,
        conferenceId,
        arenaId
      }))
    );
    expect(resolved.conferences.map(({ id }) => id)).toEqual(
      basePack.conferences.map(({ id }) => id)
    );
    expect(resolved.arenas).toEqual(basePack.arenas);
    expect(resolved.rivalries).toEqual(basePack.rivalries);
    expect(resolved.programs[0]).toMatchObject({
      id: "prg_00000001",
      displayName: "Signal Coast",
      primaryColor: "#18324A",
      conferenceId: "cnf_00000001",
      arenaId: "arn_00000001"
    });
    expect(resolved.conferences[0]).toMatchObject({
      id: "cnf_00000001",
      displayName: "Signal Coast Circuit"
    });
  });
});
