import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import { canonicalFixtureCatalog } from "./index.js";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const goldenRoot = join(packageRoot, "golden/v1");
const sha256 = (bytes: Buffer): string =>
  createHash("sha256").update(bytes).digest("hex");

interface GoldenMember {
  readonly fixtureId: string;
  readonly catalogMember: string;
  readonly relativePath: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly sourceSha256: string;
  readonly format: "gzip" | "ustar+gzip";
  readonly exactDecode: true;
}

interface GoldenManifest {
  readonly schemaVersion: 1;
  readonly generationFingerprint: {
    readonly combinedSha256: string;
    readonly inputs: Record<string, string>;
  };
  readonly semanticComparison: {
    readonly authority: "v3";
    readonly authoritative: {
      readonly comparedPathCount: 1820;
      readonly mismatchCount: 0;
    };
    readonly supersededDiagnostics: readonly [
      { readonly schemaVersion: 1 },
      { readonly schemaVersion: 2 }
    ];
  };
  readonly memberCount: 16;
  readonly members: readonly GoldenMember[];
}

describe("promoted canonical golden fixtures", () => {
  it("matches every catalog filename with no raw working save", async () => {
    const manifest = JSON.parse(
      await readFile(join(goldenRoot, "manifest.json"), "utf8")
    ) as GoldenManifest;
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.memberCount).toBe(16);
    expect(manifest.semanticComparison).toMatchObject({
      authority: "v3",
      authoritative: { comparedPathCount: 1820, mismatchCount: 0 },
      supersededDiagnostics: [{ schemaVersion: 1 }, { schemaVersion: 2 }]
    });
    expect(manifest.generationFingerprint.combinedSha256).toMatch(
      /^[a-f0-9]{64}$/u
    );
    expect(Object.keys(manifest.generationFingerprint.inputs)).toHaveLength(10);
    expect(manifest.members.map((member) => member.relativePath)).toEqual(
      canonicalFixtureCatalog.fixtures.flatMap((fixture) =>
        fixture.outputMembers.map((member) => `${fixture.id}/${member}`)
      )
    );
    expect(
      manifest.members.every((member) => member.relativePath.endsWith(".gz"))
    ).toBe(true);
    expect(JSON.stringify(manifest.members)).not.toContain('.sqlite"');
  });

  it("verifies promoted bytes, hashes, gzip headers, and exact source decoding", async () => {
    const manifest = JSON.parse(
      await readFile(join(goldenRoot, "manifest.json"), "utf8")
    ) as GoldenManifest;
    for (const member of manifest.members) {
      const bytes = await readFile(join(goldenRoot, member.relativePath));
      expect(bytes.length).toBe(member.bytes);
      expect(sha256(bytes)).toBe(member.sha256);
      expect(bytes[0]).toBe(0x1f);
      expect(bytes[1]).toBe(0x8b);
      expect(bytes.readUInt32LE(4)).toBe(0);
      expect(bytes[9]).toBe(255);
      const decoded = gunzipSync(bytes);
      expect(decoded.length).toBeGreaterThan(0);
      if (member.format === "gzip") {
        expect(sha256(decoded)).toBe(member.sourceSha256);
      } else {
        expect(member.format).toBe("ustar+gzip");
        expect(member.sha256).toBe(member.sourceSha256);
      }
      expect(member.exactDecode).toBe(true);
    }
  });

  it("contains no unmanifested member files", async () => {
    const manifest = JSON.parse(
      await readFile(join(goldenRoot, "manifest.json"), "utf8")
    ) as GoldenManifest;
    for (const fixture of canonicalFixtureCatalog.fixtures) {
      const files = (await readdir(join(goldenRoot, fixture.id))).sort();
      expect(files).toEqual([...fixture.outputMembers].sort());
      expect(
        files.every((file) =>
          manifest.members.some(
            (member) =>
              member.fixtureId === fixture.id && member.catalogMember === file
          )
        )
      ).toBe(true);
    }
  });
});
