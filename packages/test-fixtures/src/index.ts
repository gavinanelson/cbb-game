import catalogJson from "../scenarios/v1/catalog.json" with { type: "json" };

export const CANONICAL_FIXTURE_CATALOG_VERSION = 1 as const;
export const CANONICAL_FIXTURE_GENERATOR_VERSION =
  "fnd003-native-utility-v1" as const;

export type CanonicalFixtureId =
  | "new-dynasty"
  | "reported-play-failure"
  | "regular-season-due-game"
  | "active-game"
  | "completed-game"
  | "recruiting-week"
  | "postseason-offseason"
  | "corrupted-recovery"
  | "long-name-max-data";

export type CanonicalRecipeId =
  | "strategy"
  | "practice"
  | "development"
  | "staff-vacancy-offer"
  | "facility-project"
  | "finance-transaction"
  | "retention"
  | "portal"
  | "draft";

export interface FixtureCatalogEntry {
  readonly id: CanonicalFixtureId;
  readonly version: number;
  readonly seed: string;
  readonly scale: "integration" | "full-world";
  readonly purpose: string;
  readonly provenance: string;
  readonly sourceKind: "native-generated" | "safe-acceptance-copy";
  readonly outputMembers: readonly string[];
  readonly requiredInvariants: readonly string[];
  readonly supports: readonly string[];
}

export interface FixtureRecipeStep {
  readonly order: number;
  readonly boundary: "fixture-generator" | "native-utility";
  readonly command: string;
  readonly expected: string;
}

export interface FixtureRecipe {
  readonly id: CanonicalRecipeId;
  readonly version: number;
  readonly startingFixture: CanonicalFixtureId;
  readonly startingMember: string;
  readonly visiblePrerequisite: string;
  readonly isolatedOutput: string;
  readonly steps: readonly FixtureRecipeStep[];
  readonly beforeInvariants: readonly string[];
  readonly afterInvariants: readonly string[];
  readonly relaunchInvariants: readonly string[];
  readonly supports: readonly string[];
}

export interface FixtureCatalog {
  readonly schemaVersion: 1;
  readonly catalogVersion: 1;
  readonly generatorVersion: string;
  readonly versions: {
    readonly contract: 1;
    readonly schema: 21;
    readonly simulation: "0.1.0";
    readonly rng: "chacha8-v1";
    readonly ruleset: "ruleset-v1";
    readonly generation: "generator-v1";
    readonly dataPackSchema: 1;
  };
  readonly packaging: {
    readonly schemaVersion: 1;
    readonly fileCompression: {
      readonly format: "gzip";
      readonly encoder: "node:zlib.gzipSync";
      readonly level: 9;
      readonly mtime: 0;
      readonly os: 255;
      readonly decodeContract: "exact-source-bytes";
    };
    readonly directoryArchive: {
      readonly format: "ustar+gzip";
      readonly version: 1;
      readonly encoder: "cbb-deterministic-ustar-v1+node:zlib.gzipSync";
      readonly entryOrder: "ascending-code-unit-relative-path";
      readonly fileMode: 420;
      readonly directoryMode: 493;
      readonly uid: 0;
      readonly gid: 0;
      readonly mtime: 0;
      readonly gzipLevel: 9;
      readonly gzipOs: 255;
      readonly decodeContract: "exact-path-type-file-bytes";
    };
    readonly determinism: {
      readonly withinRunModeCopiesByteIdentical: true;
      readonly crossRunAuthorityContract: "semantic";
      readonly rawSqliteOrArchiveCrossRunEqualityRequired: false;
    };
  };
  readonly fixtures: readonly FixtureCatalogEntry[];
  readonly recipes: readonly FixtureRecipe[];
}

export const canonicalFixtureCatalog = catalogJson as FixtureCatalog;

export function assertCanonicalFixtureCatalog(
  value: FixtureCatalog = canonicalFixtureCatalog
): void {
  if (value.schemaVersion !== 1 || value.catalogVersion !== 1) {
    throw new TypeError("Unsupported canonical fixture catalog version");
  }
  if (value.generatorVersion !== CANONICAL_FIXTURE_GENERATOR_VERSION) {
    throw new TypeError("Canonical fixture generator version drift");
  }
  if (
    value.packaging.schemaVersion !== 1 ||
    value.packaging.fileCompression.format !== "gzip" ||
    value.packaging.fileCompression.level !== 9 ||
    value.packaging.fileCompression.mtime !== 0 ||
    value.packaging.directoryArchive.format !== "ustar+gzip" ||
    value.packaging.directoryArchive.version !== 1 ||
    value.packaging.directoryArchive.entryOrder !==
      "ascending-code-unit-relative-path" ||
    value.packaging.determinism.crossRunAuthorityContract !== "semantic" ||
    value.packaging.determinism.rawSqliteOrArchiveCrossRunEqualityRequired
  ) {
    throw new TypeError("Canonical fixture packaging contract drift");
  }
  const fixtureIds = new Set<string>();
  for (const fixture of value.fixtures) {
    if (fixtureIds.has(fixture.id)) {
      throw new TypeError(`Duplicate fixture ID: ${fixture.id}`);
    }
    fixtureIds.add(fixture.id);
    if (
      fixture.outputMembers.length === 0 ||
      fixture.requiredInvariants.length === 0 ||
      fixture.supports.length === 0
    ) {
      throw new TypeError(`Fixture ${fixture.id} has an incomplete contract`);
    }
    if (fixture.outputMembers.some((member) => !member.endsWith(".gz"))) {
      throw new TypeError(`Fixture ${fixture.id} has an uncompressed member`);
    }
  }
  const requiredFixtureIds: readonly CanonicalFixtureId[] = [
    "new-dynasty",
    "reported-play-failure",
    "regular-season-due-game",
    "active-game",
    "completed-game",
    "recruiting-week",
    "postseason-offseason",
    "corrupted-recovery",
    "long-name-max-data"
  ];
  for (const id of requiredFixtureIds) {
    if (!fixtureIds.has(id)) throw new TypeError(`Missing fixture ID: ${id}`);
  }

  const recipeIds = new Set<string>();
  for (const recipe of value.recipes) {
    if (recipeIds.has(recipe.id)) {
      throw new TypeError(`Duplicate recipe ID: ${recipe.id}`);
    }
    recipeIds.add(recipe.id);
    if (!fixtureIds.has(recipe.startingFixture)) {
      throw new TypeError(
        `Recipe ${recipe.id} names unknown fixture ${recipe.startingFixture}`
      );
    }
    const startingFixture = value.fixtures.find(
      (fixture) => fixture.id === recipe.startingFixture
    );
    if (
      recipe.startingMember === "" ||
      recipe.startingMember.includes("/") ||
      !startingFixture?.outputMembers.includes(`${recipe.startingMember}.gz`)
    ) {
      throw new TypeError(
        `Recipe ${recipe.id} names unknown member ${recipe.startingMember}`
      );
    }
    if (
      recipe.steps.length === 0 ||
      recipe.beforeInvariants.length === 0 ||
      recipe.afterInvariants.length === 0 ||
      recipe.relaunchInvariants.length === 0 ||
      recipe.supports.length === 0
    ) {
      throw new TypeError(`Recipe ${recipe.id} has an incomplete contract`);
    }
    recipe.steps.forEach((step, index) => {
      if (step.order !== index + 1) {
        throw new TypeError(`Recipe ${recipe.id} step order is not contiguous`);
      }
    });
  }
  const requiredRecipeIds: readonly CanonicalRecipeId[] = [
    "strategy",
    "practice",
    "development",
    "staff-vacancy-offer",
    "facility-project",
    "finance-transaction",
    "retention",
    "portal",
    "draft"
  ];
  for (const id of requiredRecipeIds) {
    if (!recipeIds.has(id)) throw new TypeError(`Missing recipe ID: ${id}`);
  }
}
