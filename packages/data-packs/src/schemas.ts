import { z } from "zod";

export const DATA_PACK_SCHEMA_VERSION = 1 as const;
export const RESOLVED_SNAPSHOT_SCHEMA_VERSION = 1 as const;

const semverSchema = z
  .string()
  .regex(
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/,
    "Expected a semantic version"
  );

const versionRangeSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(
    /^[0-9A-Za-z*<>=~^|.\-\s]+$/,
    "Game version range contains unsupported characters"
  );

const packIdSchema = z
  .string()
  .regex(
    /^pack-[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Pack IDs use lowercase, hyphen-separated stable tokens"
  )
  .max(80);

export const programIdSchema = z
  .string()
  .regex(
    /^prg_[a-z0-9]{8,32}$/,
    "Program IDs must be opaque stable IDs such as prg_00000001"
  );

export const conferenceIdSchema = z
  .string()
  .regex(
    /^cnf_[a-z0-9]{8,32}$/,
    "Conference IDs must be opaque stable IDs such as cnf_00000001"
  );

export const arenaIdSchema = z
  .string()
  .regex(
    /^arn_[a-z0-9]{8,32}$/,
    "Arena IDs must be opaque stable IDs such as arn_00000001"
  );

export const rivalryIdSchema = z
  .string()
  .regex(
    /^rvl_[a-z0-9]{8,32}$/,
    "Rivalry IDs must be opaque stable IDs such as rvl_00000001"
  );

export const assetIdSchema = z
  .string()
  .regex(
    /^ast_[a-z0-9]{8,32}$/,
    "Asset IDs must be opaque stable IDs such as ast_00000001"
  );

const displayNameSchema = z.string().trim().min(1).max(120);
const shortNameSchema = z.string().trim().min(1).max(24);
const hexColorSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, "Expected a six-digit hexadecimal color");
const sha256Schema = z
  .string()
  .regex(/^[0-9a-f]{64}$/, "Expected a lowercase SHA-256 digest");

export const safeAssetPathSchema = z
  .string()
  .min(1)
  .max(240)
  .superRefine((value, context) => {
    const addPathIssue = (message: string): void => {
      context.addIssue({
        code: "custom",
        message
      });
    };

    if (/[\u0000-\u001f\u007f]/.test(value)) {
      addPathIssue("Asset paths cannot contain control characters");
    }

    if (
      value.startsWith("/") ||
      value.startsWith("\\") ||
      /^[A-Za-z]:/.test(value) ||
      /^[A-Za-z][A-Za-z0-9+.-]*:/.test(value)
    ) {
      addPathIssue("Asset paths must be relative pack paths");
    }

    if (value.includes("\\")) {
      addPathIssue("Asset paths must use forward slashes");
    }

    if (/[?#]/.test(value)) {
      addPathIssue("Asset paths cannot contain query strings or fragments");
    }

    if (/%(?:2e|2f|5c)/i.test(value)) {
      addPathIssue(
        "Asset paths cannot contain encoded traversal or separators"
      );
    }

    const segments = value.split("/");
    if (
      segments.some(
        (segment) => segment.length === 0 || segment === "." || segment === ".."
      )
    ) {
      addPathIssue("Asset paths cannot contain empty or traversal segments");
    }

    if (segments[0] !== "assets") {
      addPathIssue("Asset paths must be rooted under assets/");
    }
  });

export const assetReferenceSchema = z
  .object({
    id: assetIdSchema,
    kind: z.enum(["logo", "portrait", "court", "other"]),
    path: safeAssetPathSchema,
    sha256: sha256Schema
  })
  .strict();

export const conferenceSchema = z
  .object({
    id: conferenceIdSchema,
    displayName: displayNameSchema,
    shortName: shortNameSchema
  })
  .strict();

export const arenaSchema = z
  .object({
    id: arenaIdSchema,
    displayName: displayNameSchema,
    locationName: displayNameSchema,
    capacity: z.number().int().min(100).max(150_000)
  })
  .strict();

export const programSchema = z
  .object({
    id: programIdSchema,
    locationName: displayNameSchema,
    displayName: displayNameSchema,
    shortName: shortNameSchema,
    nickname: displayNameSchema.optional(),
    conferenceId: conferenceIdSchema,
    arenaId: arenaIdSchema,
    primaryColor: hexColorSchema,
    secondaryColor: hexColorSchema,
    logoAssetId: assetIdSchema.optional()
  })
  .strict();

export const rivalrySchema = z
  .object({
    id: rivalryIdSchema,
    displayName: displayNameSchema,
    programIds: z.tuple([programIdSchema, programIdSchema])
  })
  .strict()
  .superRefine((rivalry, context) => {
    if (rivalry.programIds[0] === rivalry.programIds[1]) {
      context.addIssue({
        code: "custom",
        message: "A rivalry must contain two distinct programs",
        path: ["programIds", 1]
      });
    }
  });

const commonManifestShape = {
  schemaVersion: z.literal(DATA_PACK_SCHEMA_VERSION),
  packId: packIdSchema,
  packVersion: semverSchema,
  displayName: displayNameSchema,
  author: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(500),
  compatibleGameVersion: versionRangeSchema
} as const;

export const basePackManifestSchema = z
  .object({
    ...commonManifestShape,
    kind: z.literal("base")
  })
  .strict();

export const identityOverrideManifestSchema = z
  .object({
    ...commonManifestShape,
    kind: z.literal("identity-override"),
    parentPackId: packIdSchema
  })
  .strict()
  .superRefine((manifest, context) => {
    if (manifest.parentPackId === manifest.packId) {
      context.addIssue({
        code: "custom",
        message: "An override pack cannot name itself as its parent",
        path: ["parentPackId"]
      });
    }
  });

export const programIdentityOverrideSchema = z
  .object({
    id: programIdSchema,
    locationName: displayNameSchema.optional(),
    displayName: displayNameSchema.optional(),
    shortName: shortNameSchema.optional(),
    nickname: displayNameSchema.nullable().optional(),
    primaryColor: hexColorSchema.optional(),
    secondaryColor: hexColorSchema.optional(),
    logoAssetId: assetIdSchema.nullable().optional()
  })
  .strict()
  .refine(
    (value) =>
      value.locationName !== undefined ||
      value.displayName !== undefined ||
      value.shortName !== undefined ||
      value.nickname !== undefined ||
      value.primaryColor !== undefined ||
      value.secondaryColor !== undefined ||
      value.logoAssetId !== undefined,
    "A program identity override must change at least one identity field"
  );

export const conferenceIdentityOverrideSchema = z
  .object({
    id: conferenceIdSchema,
    displayName: displayNameSchema.optional(),
    shortName: shortNameSchema.optional()
  })
  .strict()
  .refine(
    (value) => value.displayName !== undefined || value.shortName !== undefined,
    "A conference identity override must change at least one identity field"
  );

export const arenaIdentityOverrideSchema = z
  .object({
    id: arenaIdSchema,
    displayName: displayNameSchema.optional(),
    locationName: displayNameSchema.optional()
  })
  .strict()
  .refine(
    (value) =>
      value.displayName !== undefined || value.locationName !== undefined,
    "An arena identity override must change at least one identity field"
  );

export const rivalryIdentityOverrideSchema = z
  .object({
    id: rivalryIdSchema,
    displayName: displayNameSchema
  })
  .strict();

interface IssueCollector {
  addIssue(issue: {
    code: "custom";
    message: string;
    path: Array<string | number>;
  }): void;
}

function addDuplicateIdIssues<T extends { id: string }>(
  items: readonly T[],
  collectionName: string,
  context: IssueCollector
): void {
  const firstIndexById = new Map<string, number>();

  items.forEach((item, index) => {
    const firstIndex = firstIndexById.get(item.id);
    if (firstIndex !== undefined) {
      context.addIssue({
        code: "custom",
        message: `Duplicate ${collectionName} ID ${item.id}; first used at index ${firstIndex}`,
        path: [collectionName, index, "id"]
      });
      return;
    }

    firstIndexById.set(item.id, index);
  });
}

function addDuplicateAssetPathIssues(
  assets: readonly AssetReference[],
  context: IssueCollector
): void {
  const firstIndexByPath = new Map<string, number>();

  assets.forEach((asset, index) => {
    const firstIndex = firstIndexByPath.get(asset.path);
    if (firstIndex !== undefined) {
      context.addIssue({
        code: "custom",
        message: `Duplicate asset path ${asset.path}; first used at index ${firstIndex}`,
        path: ["assets", index, "path"]
      });
      return;
    }

    firstIndexByPath.set(asset.path, index);
  });
}

export const baseDataPackSchema = z
  .object({
    manifest: basePackManifestSchema,
    programs: z.array(programSchema),
    conferences: z.array(conferenceSchema),
    arenas: z.array(arenaSchema),
    rivalries: z.array(rivalrySchema),
    assets: z.array(assetReferenceSchema)
  })
  .strict()
  .superRefine((pack, context) => {
    addDuplicateIdIssues(pack.programs, "programs", context);
    addDuplicateIdIssues(pack.conferences, "conferences", context);
    addDuplicateIdIssues(pack.arenas, "arenas", context);
    addDuplicateIdIssues(pack.rivalries, "rivalries", context);
    addDuplicateIdIssues(pack.assets, "assets", context);
    addDuplicateAssetPathIssues(pack.assets, context);

    const conferenceIds = new Set(
      pack.conferences.map((conference) => conference.id)
    );
    const arenaIds = new Set(pack.arenas.map((arena) => arena.id));
    const programIds = new Set(pack.programs.map((program) => program.id));
    const assetsById = new Map(pack.assets.map((asset) => [asset.id, asset]));

    pack.programs.forEach((program, index) => {
      if (!conferenceIds.has(program.conferenceId)) {
        context.addIssue({
          code: "custom",
          message: `Program ${program.id} references unknown conference ${program.conferenceId}`,
          path: ["programs", index, "conferenceId"]
        });
      }

      if (!arenaIds.has(program.arenaId)) {
        context.addIssue({
          code: "custom",
          message: `Program ${program.id} references unknown arena ${program.arenaId}`,
          path: ["programs", index, "arenaId"]
        });
      }

      if (program.logoAssetId !== undefined) {
        const asset = assetsById.get(program.logoAssetId);
        if (asset === undefined) {
          context.addIssue({
            code: "custom",
            message: `Program ${program.id} references unknown logo asset ${program.logoAssetId}`,
            path: ["programs", index, "logoAssetId"]
          });
        } else if (asset.kind !== "logo") {
          context.addIssue({
            code: "custom",
            message: `Program ${program.id} logo asset must have kind logo`,
            path: ["programs", index, "logoAssetId"]
          });
        }
      }
    });

    const rivalryPairIds = new Map<string, number>();
    pack.rivalries.forEach((rivalry, rivalryIndex) => {
      rivalry.programIds.forEach((programId, programIndex) => {
        if (!programIds.has(programId)) {
          context.addIssue({
            code: "custom",
            message: `Rivalry ${rivalry.id} references unknown program ${programId}`,
            path: ["rivalries", rivalryIndex, "programIds", programIndex]
          });
        }
      });

      const pairId = [...rivalry.programIds].sort().join("|");
      const firstIndex = rivalryPairIds.get(pairId);
      if (firstIndex !== undefined) {
        context.addIssue({
          code: "custom",
          message: `Duplicate rivalry pair; first used at index ${firstIndex}`,
          path: ["rivalries", rivalryIndex, "programIds"]
        });
      } else {
        rivalryPairIds.set(pairId, rivalryIndex);
      }
    });
  });

export const identityOverrideDataPackSchema = z
  .object({
    manifest: identityOverrideManifestSchema,
    programs: z.array(programIdentityOverrideSchema),
    conferences: z.array(conferenceIdentityOverrideSchema),
    arenas: z.array(arenaIdentityOverrideSchema),
    rivalries: z.array(rivalryIdentityOverrideSchema),
    assets: z.array(assetReferenceSchema)
  })
  .strict()
  .superRefine((pack, context) => {
    addDuplicateIdIssues(pack.programs, "programs", context);
    addDuplicateIdIssues(pack.conferences, "conferences", context);
    addDuplicateIdIssues(pack.arenas, "arenas", context);
    addDuplicateIdIssues(pack.rivalries, "rivalries", context);
    addDuplicateIdIssues(pack.assets, "assets", context);
    addDuplicateAssetPathIssues(pack.assets, context);
  });

export const dataPackSchema = z.union([
  baseDataPackSchema,
  identityOverrideDataPackSchema
]);

export const resolvedSourceLayerSchema = z
  .object({
    kind: z.enum(["base", "identity-override"]),
    packId: packIdSchema,
    packVersion: semverSchema,
    layerHash: sha256Schema
  })
  .strict();

export const resolvedDataPackSnapshotSchema = z
  .object({
    schemaVersion: z.literal(RESOLVED_SNAPSHOT_SCHEMA_VERSION),
    sourceLayers: z.array(resolvedSourceLayerSchema).min(1),
    programs: z.array(programSchema),
    conferences: z.array(conferenceSchema),
    arenas: z.array(arenaSchema),
    rivalries: z.array(rivalrySchema),
    assets: z.array(assetReferenceSchema),
    snapshotHash: sha256Schema
  })
  .strict();

export type AssetReference = z.infer<typeof assetReferenceSchema>;
export type Conference = z.infer<typeof conferenceSchema>;
export type Arena = z.infer<typeof arenaSchema>;
export type Program = z.infer<typeof programSchema>;
export type Rivalry = z.infer<typeof rivalrySchema>;
export type BaseDataPack = z.infer<typeof baseDataPackSchema>;
export type IdentityOverrideDataPack = z.infer<
  typeof identityOverrideDataPackSchema
>;
export type DataPack = z.infer<typeof dataPackSchema>;
export type ProgramIdentityOverride = z.infer<
  typeof programIdentityOverrideSchema
>;
export type ConferenceIdentityOverride = z.infer<
  typeof conferenceIdentityOverrideSchema
>;
export type ArenaIdentityOverride = z.infer<typeof arenaIdentityOverrideSchema>;
export type RivalryIdentityOverride = z.infer<
  typeof rivalryIdentityOverrideSchema
>;
export type ResolvedSourceLayer = z.infer<typeof resolvedSourceLayerSchema>;
export type ResolvedDataPackSnapshot = z.infer<
  typeof resolvedDataPackSnapshotSchema
>;
