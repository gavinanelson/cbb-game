export {
  DATA_PACK_SCHEMA_VERSION,
  RESOLVED_SNAPSHOT_SCHEMA_VERSION,
  arenaIdSchema,
  arenaIdentityOverrideSchema,
  arenaSchema,
  assetIdSchema,
  assetReferenceSchema,
  baseDataPackSchema,
  basePackManifestSchema,
  conferenceIdSchema,
  conferenceIdentityOverrideSchema,
  conferenceSchema,
  dataPackSchema,
  identityOverrideDataPackSchema,
  identityOverrideManifestSchema,
  programIdSchema,
  programIdentityOverrideSchema,
  programSchema,
  resolvedDataPackSnapshotSchema,
  resolvedSourceLayerSchema,
  rivalryIdSchema,
  rivalryIdentityOverrideSchema,
  rivalrySchema,
  safeAssetPathSchema,
  type Arena,
  type ArenaIdentityOverride,
  type AssetReference,
  type BaseDataPack,
  type Conference,
  type ConferenceIdentityOverride,
  type DataPack,
  type IdentityOverrideDataPack,
  type Program,
  type ProgramIdentityOverride,
  type ResolvedDataPackSnapshot,
  type ResolvedSourceLayer,
  type Rivalry,
  type RivalryIdentityOverride
} from "./schemas.js";

export { canonicalJson, sha256Hex } from "./hash.js";

export {
  PROGRAM_MARK_FAMILIES,
  PROGRAM_MARK_MINIMUM_DISPLAY_PX,
  PROGRAM_MARK_SYSTEM_VERSION,
  PROGRAM_MARK_VIEW_BOX,
  generateProgramMarkSvg,
  selectProgramMarkFamily,
  validateProgramMarkSvg,
  type ProgramMarkFamily,
  type ProgramMarkIdentity,
  type ProgramMarkValidation
} from "./program-marks.js";

export {
  DataPackResolutionError,
  resolveDataPackLayers,
  type DataPackResolutionErrorCode
} from "./resolve.js";

export {
  getDataPackValidationIssues,
  parseBaseDataPack,
  parseDataPack,
  parseIdentityOverrideDataPack,
  type DataPackValidationIssue
} from "./validation.js";

export {
  CONFERENCE_NAMES,
  LOCATION_ROOTS,
  LOCATION_SUFFIXES,
  STARTER_CONFERENCE_COUNT,
  STARTER_GENERATOR_SEED,
  STARTER_GENERATOR_VERSION,
  STARTER_PROGRAM_COUNT,
  STARTER_PROGRAMS_PER_CONFERENCE,
  STARTER_RIVALRY_COUNT,
  colorContrastRatio,
  generateStarterBundle,
  type StarterArenaMetadata,
  type StarterBundle,
  type StarterConferenceMetadata,
  type StarterHashManifest,
  type StarterMetadata,
  type StarterProgramMetadata
} from "./starter-generator.js";
