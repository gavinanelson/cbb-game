import { describe, expect, it } from "vitest";

import {
  CANONICAL_FIXTURE_GENERATOR_VERSION,
  assertCanonicalFixtureCatalog,
  canonicalFixtureCatalog
} from "./index.js";

describe("canonical fixture catalog", () => {
  it("contains the complete deterministic save and recipe contract", () => {
    expect(() => assertCanonicalFixtureCatalog()).not.toThrow();
    expect(canonicalFixtureCatalog.generatorVersion).toBe(
      CANONICAL_FIXTURE_GENERATOR_VERSION
    );
    expect(canonicalFixtureCatalog.fixtures).toHaveLength(9);
    expect(canonicalFixtureCatalog.recipes).toHaveLength(9);
  });

  it("does not depend on ambient time, home directories, or the network", () => {
    const encoded = JSON.stringify(canonicalFixtureCatalog);
    expect(encoded).not.toMatch(
      /Date\.now|current date|\$HOME|~\/|https?:\/\//i
    );
  });

  it("declares exact gzip/USTAR packaging and current member filenames", () => {
    expect(canonicalFixtureCatalog.packaging).toMatchObject({
      fileCompression: {
        format: "gzip",
        encoder: "node:zlib.gzipSync",
        level: 9,
        mtime: 0,
        os: 255,
        decodeContract: "exact-source-bytes"
      },
      directoryArchive: {
        format: "ustar+gzip",
        version: 1,
        entryOrder: "ascending-code-unit-relative-path",
        fileMode: 420,
        directoryMode: 493,
        uid: 0,
        gid: 0,
        mtime: 0,
        decodeContract: "exact-path-type-file-bytes"
      },
      determinism: {
        withinRunModeCopiesByteIdentical: true,
        crossRunAuthorityContract: "semantic",
        rawSqliteOrArchiveCrossRunEqualityRequired: false
      }
    });
    const postseason = canonicalFixtureCatalog.fixtures.find(
      (fixture) => fixture.id === "postseason-offseason"
    );
    expect(postseason?.outputMembers).toEqual([
      "postseason-game.sqlite.gz",
      "offseason-review.sqlite.gz",
      "careers-window.sqlite.gz",
      "coach-career-offer-window.sqlite.gz"
    ]);
    const recovery = canonicalFixtureCatalog.fixtures.find(
      (fixture) => fixture.id === "corrupted-recovery"
    );
    expect(recovery?.outputMembers).toEqual([
      "damaged-primary.bin.gz",
      "recovery-root.v1.tar.gz"
    ]);
    expect(JSON.stringify(canonicalFixtureCatalog)).not.toContain(".zst");
  });

  it("records the exact diagnostic Staff acceptance and draft testing semantics", () => {
    expect(
      Object.fromEntries(
        canonicalFixtureCatalog.recipes.map((recipe) => [
          recipe.id,
          `${recipe.startingFixture}/${recipe.startingMember}`
        ])
      )
    ).toEqual({
      strategy: "regular-season-due-game/primary.sqlite",
      practice: "recruiting-week/primary.sqlite",
      development: "recruiting-week/primary.sqlite",
      "staff-vacancy-offer":
        "postseason-offseason/coach-career-offer-window.sqlite",
      "facility-project": "recruiting-week/primary.sqlite",
      "finance-transaction": "recruiting-week/primary.sqlite",
      retention: "postseason-offseason/careers-window.sqlite",
      portal: "postseason-offseason/careers-window.sqlite",
      draft: "postseason-offseason/careers-window.sqlite"
    });
    const staff = canonicalFixtureCatalog.recipes.find(
      (recipe) => recipe.id === "staff-vacancy-offer"
    );
    expect(staff?.isolatedOutput).toContain("coach-career-offer-window.sqlite");
    expect(staff?.steps[0]?.command).toContain("accept-funded-job-offer");
    expect(staff?.afterInvariants).toContain(
      "knownGap.careersRemainsSourceBound=true"
    );
    expect(staff?.afterInvariants).toContain("output.diagnostic-only=true");
    const draft = canonicalFixtureCatalog.recipes.find(
      (recipe) => recipe.id === "draft"
    );
    expect(draft?.afterInvariants).toContain("player.draft.state=testing");
    expect(draft?.afterInvariants).not.toContain("player.draft.state=declared");
  });
});
