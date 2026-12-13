import { sha256Hex } from "./hash.js";
import {
  RESOLVED_SNAPSHOT_SCHEMA_VERSION,
  resolvedDataPackSnapshotSchema,
  type Arena,
  type ArenaIdentityOverride,
  type AssetReference,
  type BaseDataPack,
  type Conference,
  type ConferenceIdentityOverride,
  type IdentityOverrideDataPack,
  type Program,
  type ProgramIdentityOverride,
  type ResolvedDataPackSnapshot,
  type ResolvedSourceLayer,
  type Rivalry,
  type RivalryIdentityOverride
} from "./schemas.js";
import {
  parseBaseDataPack,
  parseIdentityOverrideDataPack
} from "./validation.js";

export type DataPackResolutionErrorCode =
  | "duplicate-layer"
  | "parent-mismatch"
  | "unknown-target"
  | "invalid-resolved-pack";

export class DataPackResolutionError extends Error {
  public readonly code: DataPackResolutionErrorCode;

  public constructor(code: DataPackResolutionErrorCode, message: string) {
    super(message);
    this.name = "DataPackResolutionError";
    this.code = code;
  }
}

function compareIds(left: { id: string }, right: { id: string }): number {
  if (left.id < right.id) {
    return -1;
  }
  if (left.id > right.id) {
    return 1;
  }
  return 0;
}

function sortById<T extends { id: string }>(items: readonly T[]): T[] {
  return [...items].sort(compareIds);
}

function normalizeRivalry(rivalry: Rivalry): Rivalry {
  const programIds = [...rivalry.programIds].sort() as [string, string];
  return {
    ...rivalry,
    programIds
  };
}

function normalizeBasePack(pack: BaseDataPack): BaseDataPack {
  return {
    manifest: pack.manifest,
    programs: sortById(pack.programs),
    conferences: sortById(pack.conferences),
    arenas: sortById(pack.arenas),
    rivalries: sortById(pack.rivalries.map(normalizeRivalry)),
    assets: sortById(pack.assets)
  };
}

function normalizeOverridePack(
  pack: IdentityOverrideDataPack
): IdentityOverrideDataPack {
  return {
    manifest: pack.manifest,
    programs: sortById(pack.programs),
    conferences: sortById(pack.conferences),
    arenas: sortById(pack.arenas),
    rivalries: sortById(pack.rivalries),
    assets: sortById(pack.assets)
  };
}

function makeSourceLayer(
  pack: BaseDataPack | IdentityOverrideDataPack
): ResolvedSourceLayer {
  const normalized =
    pack.manifest.kind === "base"
      ? normalizeBasePack(pack as BaseDataPack)
      : normalizeOverridePack(pack as IdentityOverrideDataPack);

  return {
    kind: pack.manifest.kind,
    packId: pack.manifest.packId,
    packVersion: pack.manifest.packVersion,
    layerHash: sha256Hex(normalized)
  };
}

function applyProgramOverride(
  current: Program,
  override: ProgramIdentityOverride
): Program {
  const result: Program = { ...current };

  if (override.locationName !== undefined) {
    result.locationName = override.locationName;
  }
  if (override.displayName !== undefined) {
    result.displayName = override.displayName;
  }
  if (override.shortName !== undefined) {
    result.shortName = override.shortName;
  }
  if (override.nickname === null) {
    delete result.nickname;
  } else if (override.nickname !== undefined) {
    result.nickname = override.nickname;
  }
  if (override.primaryColor !== undefined) {
    result.primaryColor = override.primaryColor;
  }
  if (override.secondaryColor !== undefined) {
    result.secondaryColor = override.secondaryColor;
  }
  if (override.logoAssetId === null) {
    delete result.logoAssetId;
  } else if (override.logoAssetId !== undefined) {
    result.logoAssetId = override.logoAssetId;
  }

  return result;
}

function applyConferenceOverride(
  current: Conference,
  override: ConferenceIdentityOverride
): Conference {
  return {
    ...current,
    ...(override.displayName === undefined
      ? {}
      : { displayName: override.displayName }),
    ...(override.shortName === undefined
      ? {}
      : { shortName: override.shortName })
  };
}

function applyArenaOverride(
  current: Arena,
  override: ArenaIdentityOverride
): Arena {
  return {
    ...current,
    ...(override.displayName === undefined
      ? {}
      : { displayName: override.displayName }),
    ...(override.locationName === undefined
      ? {}
      : { locationName: override.locationName })
  };
}

function applyRivalryOverride(
  current: Rivalry,
  override: RivalryIdentityOverride
): Rivalry {
  return {
    ...current,
    displayName: override.displayName
  };
}

function applyKnownOverrides<TCurrent, TOverride extends { id: string }>(
  layerId: string,
  collectionName: string,
  currentById: Map<string, TCurrent>,
  overrides: readonly TOverride[],
  apply: (current: TCurrent, override: TOverride) => TCurrent
): void {
  for (const override of overrides) {
    const current = currentById.get(override.id);
    if (current === undefined) {
      throw new DataPackResolutionError(
        "unknown-target",
        `Layer ${layerId} overrides unknown ${collectionName} ID ${override.id}`
      );
    }

    currentById.set(override.id, apply(current, override));
  }
}

export function resolveDataPackLayers(
  baseInput: unknown,
  overrideInputs: readonly unknown[] = []
): ResolvedDataPackSnapshot {
  const base = normalizeBasePack(parseBaseDataPack(baseInput));
  const programById = new Map<string, Program>(
    base.programs.map((item) => [item.id, { ...item }] as const)
  );
  const conferenceById = new Map<string, Conference>(
    base.conferences.map((item) => [item.id, { ...item }] as const)
  );
  const arenaById = new Map<string, Arena>(
    base.arenas.map((item) => [item.id, { ...item }] as const)
  );
  const rivalryById = new Map<string, Rivalry>(
    base.rivalries.map((item) => [item.id, { ...item }] as const)
  );
  const assetById = new Map<string, AssetReference>(
    base.assets.map((item) => [item.id, { ...item }] as const)
  );

  const sourceLayers: ResolvedSourceLayer[] = [makeSourceLayer(base)];
  const seenLayerIds = new Set<string>([base.manifest.packId]);
  let expectedParentId = base.manifest.packId;

  for (const input of overrideInputs) {
    const layer = normalizeOverridePack(parseIdentityOverrideDataPack(input));
    const layerId = layer.manifest.packId;

    if (seenLayerIds.has(layerId)) {
      throw new DataPackResolutionError(
        "duplicate-layer",
        `Layer ${layerId} is included more than once`
      );
    }

    if (layer.manifest.parentPackId !== expectedParentId) {
      throw new DataPackResolutionError(
        "parent-mismatch",
        `Layer ${layerId} expects parent ${layer.manifest.parentPackId}, but the active parent is ${expectedParentId}`
      );
    }

    for (const asset of layer.assets) {
      assetById.set(asset.id, { ...asset });
    }

    applyKnownOverrides(
      layerId,
      "program",
      programById,
      layer.programs,
      applyProgramOverride
    );
    applyKnownOverrides(
      layerId,
      "conference",
      conferenceById,
      layer.conferences,
      applyConferenceOverride
    );
    applyKnownOverrides(
      layerId,
      "arena",
      arenaById,
      layer.arenas,
      applyArenaOverride
    );
    applyKnownOverrides(
      layerId,
      "rivalry",
      rivalryById,
      layer.rivalries,
      applyRivalryOverride
    );

    sourceLayers.push(makeSourceLayer(layer));
    seenLayerIds.add(layerId);
    expectedParentId = layerId;
  }

  let resolvedContent: BaseDataPack;
  try {
    resolvedContent = normalizeBasePack(
      parseBaseDataPack({
        manifest: base.manifest,
        programs: [...programById.values()],
        conferences: [...conferenceById.values()],
        arenas: [...arenaById.values()],
        rivalries: [...rivalryById.values()],
        assets: [...assetById.values()]
      })
    );
  } catch (error) {
    throw new DataPackResolutionError(
      "invalid-resolved-pack",
      `Resolved layers failed reference validation: ${
        error instanceof Error ? error.message : "unknown error"
      }`
    );
  }

  const snapshotPayload = {
    schemaVersion: RESOLVED_SNAPSHOT_SCHEMA_VERSION,
    sourceLayers,
    programs: resolvedContent.programs,
    conferences: resolvedContent.conferences,
    arenas: resolvedContent.arenas,
    rivalries: resolvedContent.rivalries,
    assets: resolvedContent.assets
  } as const;

  return resolvedDataPackSnapshotSchema.parse({
    ...snapshotPayload,
    snapshotHash: sha256Hex(snapshotPayload)
  });
}
