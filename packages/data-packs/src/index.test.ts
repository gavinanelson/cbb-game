import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  DataPackResolutionError,
  parseBaseDataPack,
  resolveDataPackLayers,
  type BaseDataPack,
  type IdentityOverrideDataPack
} from "./index.js";

async function loadBaseFixture(): Promise<BaseDataPack> {
  const path = fileURLToPath(
    new URL("../fixtures/fictional-base-pack.v1.json", import.meta.url)
  );
  return parseBaseDataPack(JSON.parse(await readFile(path, "utf8")) as unknown);
}

function makeIdentityOverride(parentPackId: string): IdentityOverrideDataPack {
  return {
    manifest: {
      schemaVersion: 1,
      packId: "pack-fictional-copper",
      packVersion: "0.1.0",
      displayName: "Fictional Copper Identity",
      author: "Project CBB Dynasty",
      description: "A test-only identity layer for the fictional starter pack.",
      compatibleGameVersion: ">=0.1.0 <1.0.0",
      kind: "identity-override",
      parentPackId
    },
    programs: [
      {
        id: "prg_00000001",
        displayName: "Cedar Vale Copper",
        shortName: "Cedar Copper",
        nickname: "Copper",
        primaryColor: "#8A552B",
        logoAssetId: "ast_copper001"
      }
    ],
    conferences: [
      {
        id: "cnf_00000001",
        displayName: "Compass Collegiate Circuit",
        shortName: "Compass"
      }
    ],
    arenas: [
      {
        id: "arn_00000001",
        displayName: "Cedar Hall"
      }
    ],
    rivalries: [
      {
        id: "rvl_00000001",
        displayName: "Pine and Cedar Series"
      }
    ],
    assets: [
      {
        id: "ast_copper001",
        kind: "logo",
        path: "assets/logos/cedar-vale-copper.svg",
        sha256:
          "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
      }
    ]
  };
}

describe("base data-pack validation", () => {
  it("accepts the small fictional location-based fixture", async () => {
    const pack = await loadBaseFixture();

    expect(pack.manifest.kind).toBe("base");
    expect(pack.programs.map((program) => program.displayName)).toEqual([
      "Cedar Vale",
      "Red Mesa",
      "North Harbor",
      "Pine Junction"
    ]);
  });

  it("rejects duplicate stable IDs", async () => {
    const pack = structuredClone(await loadBaseFixture());
    pack.programs.push({ ...pack.programs[0]! });

    expect(() => parseBaseDataPack(pack)).toThrow(/Duplicate programs ID/);
  });

  it("rejects duplicate stable asset IDs", async () => {
    const pack = structuredClone(await loadBaseFixture());
    pack.assets.push(
      {
        id: "ast_duplicate01",
        kind: "logo",
        path: "assets/logos/duplicate-id-a.svg",
        sha256:
          "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
      },
      {
        id: "ast_duplicate01",
        kind: "logo",
        path: "assets/logos/duplicate-id-b.svg",
        sha256:
          "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"
      }
    );

    expect(() => parseBaseDataPack(pack)).toThrow(/Duplicate assets ID/);
  });

  it("rejects broken program and rivalry references", async () => {
    const pack = structuredClone(await loadBaseFixture());
    pack.programs[0]!.conferenceId = "cnf_missing001";
    pack.rivalries[0]!.programIds[1] = "prg_missing001";

    expect(() => parseBaseDataPack(pack)).toThrow(/unknown conference/);
    expect(() => parseBaseDataPack(pack)).toThrow(/unknown program/);
  });

  it.each([
    "../logos/escape.svg",
    "/tmp/absolute.svg",
    "C:/absolute.svg",
    "assets/../escape.svg",
    "assets\\logos\\escape.svg",
    "https://example.invalid/logo.svg",
    "assets/%2e%2e/escape.svg"
  ])("rejects unsafe asset path %s", async (unsafePath) => {
    const pack = structuredClone(await loadBaseFixture());
    pack.assets.push({
      id: "ast_unsafe001",
      kind: "logo",
      path: unsafePath,
      sha256: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
    });

    expect(() => parseBaseDataPack(pack)).toThrow();
  });
});

describe("deterministic identity layer resolution", () => {
  it("applies only identity fields and preserves stable references", async () => {
    const base = await loadBaseFixture();
    const override = makeIdentityOverride(base.manifest.packId);
    const resolved = resolveDataPackLayers(base, [override]);
    const program = resolved.programs.find(
      (candidate) => candidate.id === "prg_00000001"
    );

    expect(program).toMatchObject({
      id: "prg_00000001",
      displayName: "Cedar Vale Copper",
      conferenceId: "cnf_00000001",
      arenaId: "arn_00000001",
      logoAssetId: "ast_copper001"
    });
    expect(resolved.sourceLayers).toHaveLength(2);
    expect(
      resolved.sourceLayers.every((layer) =>
        /^[0-9a-f]{64}$/.test(layer.layerHash)
      )
    ).toBe(true);
    expect(resolved.snapshotHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("produces the same snapshot hash regardless of entity array order", async () => {
    const base = await loadBaseFixture();
    const reordered = structuredClone(base);
    reordered.programs.reverse();
    reordered.conferences.reverse();
    reordered.arenas.reverse();
    reordered.rivalries.reverse();

    const first = resolveDataPackLayers(base);
    const second = resolveDataPackLayers(reordered);

    expect(second).toEqual(first);
  });

  it("rejects overrides of unknown stable IDs", async () => {
    const base = await loadBaseFixture();
    const override = makeIdentityOverride(base.manifest.packId);
    override.programs[0]!.id = "prg_unknown001";

    expect(() => resolveDataPackLayers(base, [override])).toThrow(
      DataPackResolutionError
    );
    expect(() => resolveDataPackLayers(base, [override])).toThrow(
      /overrides unknown program ID/
    );
  });

  it("rejects a layer whose declared parent is not active", async () => {
    const base = await loadBaseFixture();
    const override = makeIdentityOverride("pack-unrelated-parent");

    expect(() => resolveDataPackLayers(base, [override])).toThrow(
      /expects parent/
    );
  });

  it("rejects structural fields hidden inside an identity override", async () => {
    const base = await loadBaseFixture();
    const override = makeIdentityOverride(base.manifest.packId) as unknown as {
      programs: Array<Record<string, unknown>>;
    };
    override.programs[0]!.conferenceId = "cnf_00000002";

    expect(() => resolveDataPackLayers(base, [override])).toThrow();
  });
});
