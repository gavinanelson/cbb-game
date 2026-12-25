import { z } from "zod";

export const CONTRACT_VERSION = 1 as const;
export const BOUNDARY_ERROR_VERSION = 1 as const;
export const MAX_BOUNDARY_PAYLOAD_BYTES = 256 * 1024;
export const MAX_EDITOR_PACK_JSON_BYTES = 8 * 1024 * 1024;
export const MAX_EDITOR_PACK_BOUNDARY_BYTES = 12 * 1024 * 1024;
export const MAX_SIMULATION_BATCH_GAMES = 64;

export function boundaryPayloadByteLength(value: unknown): number {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) {
    throw new TypeError("Boundary payload is not JSON serializable");
  }

  let bytes = 0;
  for (const character of serialized) {
    const codePoint = character.codePointAt(0);
    if (codePoint === undefined) {
      continue;
    }
    bytes +=
      codePoint <= 0x7f
        ? 1
        : codePoint <= 0x7ff
          ? 2
          : codePoint <= 0xffff
            ? 3
            : 4;
  }
  return bytes;
}

export function isBoundaryPayloadWithinLimit(value: unknown): boolean {
  try {
    return boundaryPayloadByteLength(value) <= MAX_BOUNDARY_PAYLOAD_BYTES;
  } catch {
    return false;
  }
}

export function isEditorPackPayloadWithinLimit(value: unknown): boolean {
  try {
    return boundaryPayloadByteLength(value) <= MAX_EDITOR_PACK_BOUNDARY_BYTES;
  } catch {
    return false;
  }
}

const decimalU64Schema = z
  .string()
  .regex(/^(0|[1-9]\d{0,19})$/, "Expected an unsigned 64-bit decimal string")
  .refine(
    (value) => BigInt(value) <= 18_446_744_073_709_551_615n,
    "Expected an unsigned 64-bit decimal string"
  );
const backupIdSchema = decimalU64Schema.refine(
  (value) => BigInt(value) > 0n,
  "Expected a nonzero backup ID"
);
const digestSchema = z.string().regex(/^[0-9a-f]{64}$/);

export const boundaryIdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-z0-9][a-z0-9._:-]*$/);

const teamNameSchema = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[A-Za-z0-9 .&'()-]+$/);

export const teamInputSchema = z
  .object({
    id: boundaryIdSchema.max(64),
    name: teamNameSchema,
    strength: z.number().int().min(1).max(100)
  })
  .strict();

export const gameInputSchema = z
  .object({
    gameId: boundaryIdSchema,
    seasonId: boundaryIdSchema.max(64),
    scheduledPossessions: z.number().int().min(40).max(240),
    home: teamInputSchema,
    away: teamInputSchema
  })
  .strict();

export const simulateGameRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    saveSeed: decimalU64Schema,
    game: gameInputSchema
  })
  .strict();

export const simulateGameBatchRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    games: z
      .array(simulateGameRequestSchema)
      .min(1)
      .max(MAX_SIMULATION_BATCH_GAMES)
  })
  .strict()
  .superRefine((request, context) => {
    const requestIds = new Set<string>();
    const gameIds = new Set<string>();
    for (const [index, game] of request.games.entries()) {
      if (requestIds.has(game.requestId)) {
        context.addIssue({
          code: "custom",
          path: ["games", index, "requestId"],
          message: "Batch game requestId values must be unique"
        });
      }
      requestIds.add(game.requestId);

      if (gameIds.has(game.game.gameId)) {
        context.addIssue({
          code: "custom",
          path: ["games", index, "game", "gameId"],
          message: "Batch gameId values must be unique"
        });
      }
      gameIds.add(game.game.gameId);
    }
  });

export const teamBoxScoreSchema = z
  .object({
    teamId: boundaryIdSchema.max(64),
    points: z.number().int().nonnegative(),
    possessions: z.number().int().nonnegative(),
    fieldGoalsMade: z.number().int().nonnegative(),
    fieldGoalsAttempted: z.number().int().nonnegative(),
    threePointersMade: z.number().int().nonnegative(),
    turnovers: z.number().int().nonnegative()
  })
  .strict()
  .superRefine((line, context) => {
    if (line.fieldGoalsMade > line.fieldGoalsAttempted) {
      context.addIssue({
        code: "custom",
        path: ["fieldGoalsMade"],
        message: "fieldGoalsMade cannot exceed fieldGoalsAttempted"
      });
    }
    if (line.threePointersMade > line.fieldGoalsMade) {
      context.addIssue({
        code: "custom",
        path: ["threePointersMade"],
        message: "threePointersMade cannot exceed fieldGoalsMade"
      });
    }
    if (line.turnovers > line.possessions) {
      context.addIssue({
        code: "custom",
        path: ["turnovers"],
        message: "turnovers cannot exceed possessions"
      });
    }
    const fieldGoalPoints = 2 * line.fieldGoalsMade + line.threePointersMade;
    if (line.points < fieldGoalPoints || line.points > 3 * line.possessions) {
      context.addIssue({
        code: "custom",
        path: ["points"],
        message: "points are inconsistent with made shots and possessions"
      });
    }
  });

export const simulateGameResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    simulationVersion: z.string().regex(/^\d+\.\d+\.\d+(?:[-+][a-z0-9.-]+)?$/i),
    gameId: boundaryIdSchema,
    home: teamBoxScoreSchema,
    away: teamBoxScoreSchema,
    overtimePeriods: z.number().int().min(0).max(12),
    checksum: z.string().regex(/^[0-9a-f]{64}$/)
  })
  .strict()
  .refine((result) => result.home.teamId !== result.away.teamId, {
    message: "home and away teamId must differ",
    path: ["away", "teamId"]
  })
  .refine((result) => result.home.possessions === result.away.possessions, {
    message: "home and away possessions must match",
    path: ["away", "possessions"]
  });

export const simulateGameBatchResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    results: z
      .array(simulateGameResultSchema)
      .min(1)
      .max(MAX_SIMULATION_BATCH_GAMES)
  })
  .strict();

export const simulationProgressSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    phase: z.enum([
      "queued",
      "simulating",
      "persisting",
      "cancelling",
      "complete"
    ]),
    completed: z.number().int().nonnegative(),
    total: z.number().int().positive().max(MAX_SIMULATION_BATCH_GAMES),
    message: z.string().min(1).max(240),
    checkpoint: z.number().int().nonnegative().optional()
  })
  .strict()
  .superRefine((progress, context) => {
    if (progress.completed > progress.total) {
      context.addIssue({
        code: "custom",
        path: ["completed"],
        message: "completed cannot exceed total"
      });
    }
    if (
      progress.phase === "complete" &&
      progress.completed !== progress.total
    ) {
      context.addIssue({
        code: "custom",
        path: ["completed"],
        message: "complete progress must equal total"
      });
    }
    if (
      progress.checkpoint !== undefined &&
      progress.checkpoint > progress.completed
    ) {
      context.addIssue({
        code: "custom",
        path: ["checkpoint"],
        message: "checkpoint cannot exceed completed"
      });
    }
  });

export const dynastyModeSchema = z.enum(["program", "coach"]);
export const seasonPhaseSchema = z.enum([
  "offseason",
  "preseason",
  "nonConference",
  "conference",
  "conferenceTournament",
  "nationalPostseason",
  "seasonArchive"
]);
export const positionSchema = z.enum([
  "pointGuard",
  "shootingGuard",
  "smallForward",
  "powerForward",
  "center"
]);
export const playerAvailabilitySchema = z.enum(["available", "limited", "out"]);
export const playerEligibilityStatusSchema = z.enum([
  "eligible",
  "redshirting",
  "ineligible",
  "exhausted"
]);

export const createDynastyRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    mode: dynastyModeSchema,
    seed: decimalU64Schema,
    rules: z
      .object({
        preset: z.enum(["coastline-v1", "division-one-2026"]),
        startSeason: z.number().int().min(2020).max(9_999)
      })
      .strict(),
    programId: boundaryIdSchema.max(64).optional()
  })
  .strict();

export const configureDynastyControlRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    mode: dynastyModeSchema,
    programId: boundaryIdSchema.max(64)
  })
  .strict();

export const loadDynastySummaryRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema
  })
  .strict();

export const createSaveBackupRequestSchema = loadDynastySummaryRequestSchema;
export const listSaveBackupsRequestSchema = loadDynastySummaryRequestSchema;
export const restoreLatestSaveBackupRequestSchema =
  loadDynastySummaryRequestSchema;
export const scanSaveRecoveryRequestSchema = loadDynastySummaryRequestSchema;

export const verifySaveBackupRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    backupId: backupIdSchema
  })
  .strict();

export const previewSaveRestoreRequestSchema = verifySaveBackupRequestSchema;

export const loadWeekDashboardRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    programId: boundaryIdSchema.max(64).optional()
  })
  .strict();

export const loadLeagueSnapshotRequestSchema = loadDynastySummaryRequestSchema;

export const syncLeagueMemoryRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    expectedRevision: z.number().int().nonnegative().optional(),
    expectedDigest: digestSchema.optional()
  })
  .strict()
  .refine(
    (request) =>
      (request.expectedRevision === undefined) ===
      (request.expectedDigest === undefined),
    "Expected league-memory revision and digest must be supplied together"
  );

export const setLeagueMemoryReadRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    expectedRevision: z.number().int().nonnegative(),
    expectedDigest: digestSchema,
    eventId: boundaryIdSchema.max(64),
    read: z.boolean()
  })
  .strict();

export const loadLeagueMemoryPageRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    seasonId: boundaryIdSchema.max(64).optional(),
    kind: z.enum(["final", "ranking", "program"]).optional(),
    cursor: boundaryIdSchema.max(64).optional(),
    limit: z.number().int().min(1).max(100).default(100)
  })
  .strict();

export const loadPostseasonHistoryRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    seasonId: boundaryIdSchema.max(64).optional()
  })
  .strict();

export const playerStatisticsScopeSchema = z.enum(["current", "archived"]);

export const loadPlayerSeasonStatisticsRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    season: z.number().int().min(2020).max(9_999),
    scope: playerStatisticsScopeSchema,
    minimumGames: z.number().int().min(1).max(64),
    programId: boundaryIdSchema.max(64).optional()
  })
  .strict();

export const listProgramsRequestSchema = loadDynastySummaryRequestSchema;

export const getProgramRosterRequestSchema = z
  .object({
    includeLineups: z.boolean().optional(),
    includeScouting: z.boolean().optional(),
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    programId: boundaryIdSchema.max(64)
  })
  .strict();

export const rotationPositionMinutesSchema = z
  .object({
    position: positionSchema,
    minutes: z.number().int().min(1).max(40)
  })
  .strict();

export const rotationAssignmentInputSchema = z
  .object({
    playerId: boundaryIdSchema.max(64),
    positionMinutes: z.array(rotationPositionMinutesSchema).min(1).max(5)
  })
  .strict()
  .superRefine((assignment, context) => {
    const positions = new Set(
      assignment.positionMinutes.map((item) => item.position)
    );
    if (positions.size !== assignment.positionMinutes.length) {
      context.addIssue({
        code: "custom",
        path: ["positionMinutes"],
        message: "Player position assignments must be unique"
      });
    }
    const total = assignment.positionMinutes.reduce(
      (sum, item) => sum + item.minutes,
      0
    );
    if (total > 40) {
      context.addIssue({
        code: "custom",
        path: ["positionMinutes"],
        message: "A player cannot exceed 40 regulation minutes"
      });
    }
  });

const rotationMembers = z
  .array(boundaryIdSchema.max(64))
  .min(2)
  .max(5)
  .refine(
    (ids) => new Set(ids).size === ids.length,
    "Choose each player only once."
  );

export const rotationGroupSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .refine((name) => !/\p{Cc}/u.test(name)),
    kind: z.enum(["together", "anchor", "stagger", "limit", "closing"]),
    priority: z.enum(["low", "normal", "high"]),
    playerIds: rotationMembers,
    targetMinutes: z.number().int().min(1).max(40).optional(),
    maxOnFloor: z.number().int().min(1).max(4).optional()
  })
  .strict()
  .refine(
    (g) => g.kind === "together" || g.targetMinutes === undefined,
    "Only a shared group can have a minute goal."
  )
  .refine(
    (g) =>
      g.kind === "limit"
        ? g.maxOnFloor !== undefined && g.maxOnFloor < g.playerIds.length
        : g.maxOnFloor === undefined,
    "A group limit must be below its player count."
  );

export const rotationCoachingSchema = z
  .object({
    starters: rotationMembers.refine(
      (ids) => ids.length === 5,
      "Choose five starters."
    ),
    groups: z.array(rotationGroupSchema).max(12)
  })
  .strict();
export type RotationCoaching = z.infer<typeof rotationCoachingSchema>;
export type RotationGroup = z.infer<typeof rotationGroupSchema>;

const lineupCount = z.number().int().nonnegative();
export const rotationLineupSchema = z
  .object({
    playerIds: rotationMembers.refine((ids) => ids.length === 5),
    seconds: lineupCount,
    offense: lineupCount,
    defense: lineupCount,
    pointsFor: lineupCount,
    pointsAgainst: lineupCount,
    turnovers: lineupCount
  })
  .strict();
export type RotationLineup = z.infer<typeof rotationLineupSchema>;

export const updateProgramRotationRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    programId: boundaryIdSchema.max(64),
    expectedRevision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    coaching: rotationCoachingSchema.optional(),
    assignments: z.array(rotationAssignmentInputSchema).min(5).max(32)
  })
  .strict()
  .superRefine((request, context) => {
    const playerIds = new Set<string>();
    const positionTotals = new Map(
      positionSchema.options.map((position) => [position, 0])
    );
    let totalMinutes = 0;
    for (const [index, assignment] of request.assignments.entries()) {
      if (playerIds.has(assignment.playerId)) {
        context.addIssue({
          code: "custom",
          path: ["assignments", index, "playerId"],
          message: "Rotation player IDs must be unique"
        });
      }
      playerIds.add(assignment.playerId);
      for (const item of assignment.positionMinutes) {
        positionTotals.set(
          item.position,
          (positionTotals.get(item.position) ?? 0) + item.minutes
        );
        totalMinutes += item.minutes;
      }
    }
    if (
      request.coaching &&
      [
        ...request.coaching.starters,
        ...request.coaching.groups.flatMap((g) => g.playerIds)
      ].some((id) => !playerIds.has(id))
    ) {
      context.addIssue({
        code: "custom",
        path: ["coaching"],
        message: "Every starter and group member needs a minute target."
      });
    }
    if (totalMinutes !== 200) {
      context.addIssue({
        code: "custom",
        path: ["assignments"],
        message:
          "A regulation rotation must allocate exactly 200 player minutes"
      });
    }
    for (const [position, minutes] of positionTotals) {
      if (minutes !== 40) {
        context.addIssue({
          code: "custom",
          path: ["assignments"],
          message: `${position} must receive exactly 40 minutes`
        });
      }
    }
  });

export const advanceCalendarRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    programId: boundaryIdSchema.max(64).optional(),
    offseasonAction: z.enum(["review", "commit"]).optional()
  })
  .strict();

export const initializeOrchestrationRequestSchema =
  loadDynastySummaryRequestSchema;
export const loadOrchestrationRequestSchema = loadDynastySummaryRequestSchema;

export const advanceOrchestrationWindowRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    expectedCheckpointDigest: digestSchema,
    days: z.number().int().min(1).max(7),
    checkpointAction: z.enum(["continue", "cancel"])
  })
  .strict();

export const recruitingCheckpointActionSchema = z.enum(["continue", "cancel"]);
export const recruitingPoolSchema = z.enum([
  "high-school",
  "transfer-portal",
  "junior-college",
  "international"
]);
export const recruitingBoardPrioritySchema = z.enum([
  "watch",
  "backup",
  "priority",
  "must-have"
]);
export const recruitingInterestDimensionSchema = z.enum([
  "compensation",
  "playing-time",
  "starting-opportunity",
  "offensive-role",
  "winning",
  "coach-relationship",
  "development",
  "prestige",
  "system-fit",
  "location",
  "exposure",
  "stability",
  "academics",
  "teammates"
]);
export const initializeRecruitingRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    programId: boundaryIdSchema.max(64),
    expectedCheckpointDigest: digestSchema.optional(),
    checkpointAction: recruitingCheckpointActionSchema
  })
  .strict();
export const recruitingBoardQuerySchema = z
  .object({
    search: z.string().max(100).optional(),
    pool: recruitingPoolSchema.optional(),
    minStars: z.number().int().min(1).max(5).optional(),
    race: z
      .enum([
        "recommended",
        "open",
        "leading",
        "untargeted",
        "workedOn",
        "spentThisWeek"
      ])
      .optional(),
    affordable: z.enum(["minimum", "market"]).optional(),
    maxMarketCents: z.number().int().positive().optional(),
    position: z.enum(["PG", "SG", "SF", "PF", "C"]).optional(),
    desk: z
      .enum(["board", "targets", "visits", "commitments", "offers", "recap"])
      .optional(),
    sort: z
      .enum([
        "rank",
        "interest",
        "overall",
        "priority",
        "deadline",
        "standing",
        "market",
        "points"
      ])
      .optional(),
    reverse: z.boolean().optional(),
    focus: boundaryIdSchema.max(64).optional()
  })
  .strict();
export type RecruitingBoardQuery = z.infer<typeof recruitingBoardQuerySchema>;
export type RecruitingTheme = z.infer<typeof recruitingInterestDimensionSchema>;
const recruitingCoachSchema = z.enum(["head-coach", "assistant"]);
export const loadRecruitingBoardRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    query: recruitingBoardQuerySchema.optional(),
    includeOutlook: z.boolean().optional(),
    cursor: boundaryIdSchema.max(64).optional(),
    limit: z.number().int().min(1).max(100).optional()
  })
  .strict();
export const recruitingMutationBaseSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    expectedRevision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    expectedDigest: digestSchema,
    expectedCheckpointDigest: digestSchema,
    checkpointAction: recruitingCheckpointActionSchema
  })
  .strict();
export const advanceRecruitingWeekRequestSchema =
  recruitingMutationBaseSchema.extend({
    expectedEconomyRevision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    expectedEconomyDigest: digestSchema
  });
export const recruitingProspectMutationRequestSchema =
  recruitingMutationBaseSchema.extend({
    playerId: boundaryIdSchema.max(64)
  });
export const recruitingCommitProspectRequestSchema =
  recruitingMutationBaseSchema.extend({
    playerId: boundaryIdSchema.max(64),
    level: z.enum(["soft", "firm"])
  });
export const recruitingEnrollProspectRequestSchema =
  recruitingMutationBaseSchema.extend({
    playerId: boundaryIdSchema.max(64),
    season: z.number().int().min(2020).max(9_999)
  });
export const recruitingPriorityRequestSchema =
  recruitingMutationBaseSchema.extend({
    playerId: boundaryIdSchema.max(64),
    priority: recruitingBoardPrioritySchema,
    replacement: z
      .object({ playerId: boundaryIdSchema.max(64).optional() })
      .strict()
      .optional()
  });
export const recruitingAttentionRequestSchema =
  recruitingMutationBaseSchema.extend({
    playerId: boundaryIdSchema.max(64),
    points: z.number().int().min(1).max(100),
    pitch: z
      .object({
        coach: recruitingCoachSchema,
        theme: recruitingInterestDimensionSchema
      })
      .strict()
      .optional()
  });
export const recruitingScheduleVisitRequestSchema =
  recruitingMutationBaseSchema.extend({
    playerId: boundaryIdSchema.max(64),
    visitId: boundaryIdSchema.max(64),
    scheduledWeek: z.number().int().positive().max(52),
    themes: z.array(recruitingInterestDimensionSchema).min(1).max(5)
  });
export const recruitingCompleteVisitRequestSchema =
  recruitingMutationBaseSchema.extend({
    playerId: boundaryIdSchema.max(64),
    visitId: boundaryIdSchema.max(64),
    cancel: z.boolean().optional()
  });
export const economyBudgetPurposeSchema = z.enum([
  "acquisition",
  "retention",
  "existing-obligation"
]);
export const economyResourceSourceSchema = z.enum([
  "operating",
  "institutional",
  "collective"
]);
export const economyBuyoutInputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }).strict(),
  z
    .object({
      kind: z.literal("remaining-percent"),
      basisPoints: z.number().int().min(0).max(10_000)
    })
    .strict(),
  z
    .object({
      kind: z.literal("fixed"),
      amount: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
    })
    .strict()
]);
export const economyCoachChangeInputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }).strict(),
  z
    .object({
      kind: z.literal("eliminate-if-named-coach-leaves"),
      coachId: boundaryIdSchema.max(64)
    })
    .strict(),
  z
    .object({
      kind: z.literal("set-percent-if-named-coach-leaves"),
      coachId: boundaryIdSchema.max(64),
      basisPoints: z.number().int().min(0).max(10_000)
    })
    .strict()
]);
const economyMoneyArraySchema = z
  .array(z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER))
  .min(1)
  .max(8);
const courtRoleSchema = z.enum([
  "lead-guard",
  "corner-shooter",
  "shot-creator",
  "slasher",
  "wing-stopper",
  "stretch-big",
  "roll-man",
  "paint-anchor"
]);
export const recruitingOfferTermsInputSchema = z
  .object({
    agreementId: boundaryIdSchema.max(64),
    institutionalAnnual: economyMoneyArraySchema,
    collectiveAnnual: economyMoneyArraySchema,
    estimatedIndependentEndorsement: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    courtRole: courtRoleSchema.optional(),
    expectedRole: z.enum([
      "reserve",
      "rotation",
      "sixth-player",
      "starter",
      "featured-starter"
    ]),
    playingTimeLow: z.number().int().min(0).max(40),
    playingTimeHigh: z.number().int().min(0).max(40),
    purpose: economyBudgetPurposeSchema,
    guaranteed: z.boolean(),
    buyout: economyBuyoutInputSchema,
    coachChangeClause: economyCoachChangeInputSchema
  })
  .strict()
  .refine(
    (offer) =>
      offer.institutionalAnnual.length === offer.collectiveAnnual.length,
    {
      path: ["collectiveAnnual"],
      message: "institutional and collective terms must have equal length"
    }
  )
  .refine((offer) => offer.playingTimeLow <= offer.playingTimeHigh, {
    path: ["playingTimeHigh"],
    message: "playingTimeHigh must not be below playingTimeLow"
  });
export const recruitingOfferRequestSchema = recruitingMutationBaseSchema.extend(
  {
    playerId: boundaryIdSchema.max(64),
    offer: recruitingOfferTermsInputSchema.optional(),
    withdraw: z.literal(true).optional(),
    expectedEconomyRevision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER)
      .optional(),
    expectedEconomyDigest: digestSchema.optional()
  }
);

export const initializeEconomyRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    programId: boundaryIdSchema.max(64),
    expectedCheckpointDigest: digestSchema,
    checkpointAction: recruitingCheckpointActionSchema
  })
  .strict();
export const loadEconomyRequestSchema = loadRecruitingBoardRequestSchema;
export const economyMutationBaseSchema = recruitingMutationBaseSchema;
export const economyAgreementInputSchema = z
  .object({
    agreementId: boundaryIdSchema.max(64),
    playerId: boundaryIdSchema.max(64),
    programId: boundaryIdSchema.max(64),
    startSeason: z.number().int().min(2020).max(9_999),
    institutionalAnnual: economyMoneyArraySchema,
    collectiveAnnual: economyMoneyArraySchema,
    guaranteed: z.boolean(),
    buyout: economyBuyoutInputSchema,
    coachChangeClause: economyCoachChangeInputSchema
  })
  .strict()
  .refine(
    (agreement) =>
      agreement.institutionalAnnual.length ===
      agreement.collectiveAnnual.length,
    {
      path: ["collectiveAnnual"],
      message: "institutional and collective terms must have equal length"
    }
  );
export const economySignAgreementRequestSchema =
  economyMutationBaseSchema.extend({
    purpose: economyBudgetPurposeSchema,
    agreement: economyAgreementInputSchema
  });
export const economyAgreementMutationRequestSchema =
  economyMutationBaseSchema.extend({
    agreementId: boundaryIdSchema.max(64)
  });
export const economyPayAgreementRequestSchema =
  economyAgreementMutationRequestSchema.extend({
    yearIndex: z.number().int().min(0).max(7)
  });
export const economyEndorsementInputSchema = z
  .object({
    dealId: boundaryIdSchema.max(64),
    playerId: boundaryIdSchema.max(64),
    category: z.enum([
      "local-advertising",
      "appearances",
      "social-content",
      "camps",
      "regional-partnership",
      "national-sponsorship"
    ]),
    annualValue: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    termYears: z.number().int().min(1).max(8),
    portability: z.enum(["program-market-dependent", "portable-national"])
  })
  .strict();
export const economySignEndorsementRequestSchema =
  economyMutationBaseSchema.extend({
    programId: boundaryIdSchema.max(64),
    deal: economyEndorsementInputSchema
  });
export const economyDriversInputSchema = z
  .object({
    fanEngagement: z.number().int().min(0).max(1_000),
    exposure: z.number().int().min(0).max(1_000),
    recentSuccess: z.number().int().min(0).max(1_000),
    marketingQuality: z.number().int().min(0).max(1_000),
    reputation: z.number().int().min(0).max(1_000),
    starPower: z.number().int().min(0).max(1_000)
  })
  .strict();
export const economyAdvanceMarketRequestSchema =
  economyMutationBaseSchema.extend({
    programId: boundaryIdSchema.max(64),
    drivers: economyDriversInputSchema
  });
export const economyCompleteTransferRequestSchema =
  economyMutationBaseSchema.extend({
    oldAgreementId: boundaryIdSchema.max(64),
    completedYears: z.number().int().min(0).max(8),
    newAgreement: economyAgreementInputSchema,
    payerSource: economyResourceSourceSchema,
    recipientSource: economyResourceSourceSchema
  });
export const economyCoachDepartureRequestSchema =
  economyMutationBaseSchema.extend({
    programId: boundaryIdSchema.max(64),
    coachId: boundaryIdSchema.max(64)
  });
export const economyAdvanceSeasonRequestSchema =
  economyMutationBaseSchema.extend({
    season: z.number().int().min(2020).max(9_999)
  });
export const economyQuoteBuyoutRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    expectedRevision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    expectedDigest: digestSchema,
    expectedCheckpointDigest: digestSchema,
    agreementId: boundaryIdSchema.max(64),
    completedYears: z.number().int().min(0).max(8)
  })
  .strict();

const backupTimestampSchema = z
  .string()
  .min(20)
  .max(40)
  .regex(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/
  );

export const saveBackupRecordSchema = z
  .object({
    backupId: backupIdSchema,
    createdAt: backupTimestampSchema,
    byteLength: decimalU64Schema,
    fileDigest: digestSchema,
    schemaVersion: z.number().int().positive().max(65_535),
    authoritativeDigest: digestSchema,
    metadata: z
      .object({
        schemaVersion: z.number().int().positive().max(65_535),
        contractVersion: z.number().int().positive().max(65_535),
        simulationVersion: z.string().min(1).max(64),
        rulesetVersion: z.string().min(1).max(64),
        rngVersion: z.string().min(1).max(64),
        packSchemaVersion: z.number().int().positive().max(65_535),
        generatedUniverseVersion: z.string().min(1).max(64)
      })
      .strict()
  })
  .strict();

export const createSaveBackupResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    kind: z.literal("save-backup-created"),
    backup: saveBackupRecordSchema,
    removedBackupIds: z.array(backupIdSchema).max(256)
  })
  .strict();

export const listSaveBackupsResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    kind: z.literal("save-backups-listed"),
    backups: z.array(saveBackupRecordSchema).max(256)
  })
  .strict();

export const verifySaveBackupResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    kind: z.literal("save-backup-verified"),
    backup: saveBackupRecordSchema
  })
  .strict();

export const previewSaveRestoreResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    kind: z.literal("save-restore-previewed"),
    backup: saveBackupRecordSchema,
    targetExists: z.boolean(),
    alreadyRestored: z.boolean()
  })
  .strict();

export const restoreLatestSaveBackupResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    kind: z.literal("latest-save-backup-restored"),
    backup: saveBackupRecordSchema,
    alreadyRestored: z.boolean(),
    authoritativeDigest: digestSchema
  })
  .strict();

export const saveRecoveryPrimaryStatusSchema = z.enum([
  "missing",
  "valid",
  "invalid"
]);

export const scanSaveRecoveryResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    kind: z.literal("save-recovery-scanned"),
    primaryStatus: saveRecoveryPrimaryStatusSchema,
    primaryAuthoritativeDigest: digestSchema.optional(),
    fallbackBackup: saveBackupRecordSchema.optional(),
    rejectedBackupIds: z.array(backupIdSchema).max(256),
    cleanupRequired: z.boolean(),
    restoreRequired: z.boolean()
  })
  .strict()
  .superRefine((result, context) => {
    if (result.restoreRequired && result.fallbackBackup === undefined) {
      context.addIssue({
        code: "custom",
        path: ["restoreRequired"],
        message: "restoreRequired needs a verified fallbackBackup"
      });
    }
    if (
      result.primaryStatus === "valid" &&
      result.primaryAuthoritativeDigest === undefined
    ) {
      context.addIssue({
        code: "custom",
        path: ["primaryAuthoritativeDigest"],
        message: "A valid primary save requires its authoritative digest"
      });
    }
  });

export const dynastyControlSchema = z.discriminatedUnion("configured", [
  z.object({ configured: z.literal(false) }).strict(),
  z
    .object({
      configured: z.literal(true),
      mode: dynastyModeSchema,
      programId: boundaryIdSchema.max(64)
    })
    .strict()
]);

export const dynastySummarySchema = z
  .object({
    saveId: boundaryIdSchema.max(64),
    seed: decimalU64Schema,
    worldRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    basketballRevision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    seasonRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    seasonId: boundaryIdSchema.max(64),
    seasonYear: z.number().int().min(2020).max(9_999),
    day: z.number().int().nonnegative().max(365),
    phase: seasonPhaseSchema,
    rulesHash: digestSchema,
    authoritativeDigest: digestSchema,
    programCount: z.number().int().min(2).max(512),
    defaultProgramId: boundaryIdSchema.max(64),
    control: dynastyControlSchema
  })
  .strict();

export const programViewSchema = z
  .object({
    id: boundaryIdSchema.max(64),
    locationName: z.string().min(1).max(120),
    displayName: z.string().min(1).max(120),
    shortName: z.string().min(1).max(24),
    conferenceId: boundaryIdSchema.max(64),
    conferenceName: z.string().min(1).max(120),
    arenaId: boundaryIdSchema.max(64),
    arenaName: z.string().min(1).max(120),
    arenaLocation: z.string().min(1).max(120),
    arenaCapacity: z.number().int().min(100).max(150_000),
    primaryColor: z.string().regex(/^#[0-9a-f]{6}$/i),
    secondaryColor: z.string().regex(/^#[0-9a-f]{6}$/i),
    rosterCount: z.number().int().nonnegative().max(32),
    prestige: z.number().int().min(0).max(1_000).optional()
  })
  .strict();

export const scheduledGameViewSchema = z
  .object({
    gameId: boundaryIdSchema,
    day: z.number().int().nonnegative().max(365),
    dateLabel: z.string().min(1).max(12).optional(),
    eventName: z.string().min(1).max(180).optional(),
    opponentProgramId: boundaryIdSchema.max(64),
    opponentName: z.string().min(1).max(120),
    venue: z.enum(["home", "away", "neutral"]),
    status: z.enum(["scheduled", "final"]),
    teamScore: z.number().int().nonnegative().max(999).optional(),
    opponentScore: z.number().int().nonnegative().max(999).optional()
  })
  .strict()
  .superRefine((game, context) => {
    if (
      game.status === "final" &&
      (game.teamScore === undefined || game.opponentScore === undefined)
    ) {
      context.addIssue({
        code: "custom",
        path: ["teamScore"],
        message: "Final games require both scores"
      });
    }
  });

export const offseasonDomainRefSchema = z
  .object({
    revision: z.number().int().nonnegative(),
    digest: digestSchema
  })
  .strict();

export const offseasonReviewSchema = z
  .object({
    seasonId: boundaryIdSchema.max(64),
    seasonYear: z.number().int().min(2020).max(9_999),
    nationalChampionProgramId: boundaryIdSchema.max(64),
    secondaryChampionProgramId: boundaryIdSchema.max(64),
    postseasonGamesSimulated: z.number().int().positive().max(1_024),
    domainRefs: z
      .object({
        recruiting: offseasonDomainRefSchema.nullable(),
        economy: offseasonDomainRefSchema.nullable(),
        development: offseasonDomainRefSchema.nullable(),
        careers: offseasonDomainRefSchema.nullable(),
        programs: offseasonDomainRefSchema
      })
      .strict(),
    readyToCommit: z.literal(true)
  })
  .strict();

export const weekDashboardSchema = z
  .object({
    pollSchedule: z
      .object({
        published: z.string().min(1).max(24).optional(),
        next: z.string().min(1).max(24).optional()
      })
      .strict()
      .optional(),
    nextAdvanceDay: z.number().int().nonnegative().max(365).optional(),
    calendarDay: z.number().int().nonnegative().max(365).optional(),
    summary: dynastySummarySchema,
    program: programViewSchema,
    wins: z.number().int().nonnegative().max(100),
    losses: z.number().int().nonnegative().max(100),
    conferenceWins: z.number().int().nonnegative().max(100),
    conferenceLosses: z.number().int().nonnegative().max(100),
    rank: z.number().int().min(1).max(512).optional(),
    nextGame: scheduledGameViewSchema.optional(),
    offseasonReview: offseasonReviewSchema.optional(),
    resumableGame: z
      .object({
        gameId: boundaryIdSchema,
        sessionId: boundaryIdSchema,
        mode: z.enum(["watch", "liveCoach"]),
        snapshotDigest: digestSchema
      })
      .strict()
      .optional(),
    recentGames: z.array(scheduledGameViewSchema).max(64),
    upcomingGames: z.array(scheduledGameViewSchema).max(40),
    advanceBlockedByGameId: boundaryIdSchema.optional()
  })
  .strict();

export const leagueStandingEntryViewSchema = z
  .object({
    seed: z.number().int().min(1).max(512),
    programId: boundaryIdSchema.max(64),
    wins: z.number().int().nonnegative().max(100),
    losses: z.number().int().nonnegative().max(100),
    conferenceWins: z.number().int().nonnegative().max(100),
    conferenceLosses: z.number().int().nonnegative().max(100),
    pointsFor: z.number().int().nonnegative().max(100_000),
    pointsAgainst: z.number().int().nonnegative().max(100_000)
  })
  .strict();

export const conferenceStandingsViewSchema = z
  .object({
    conferenceId: boundaryIdSchema.max(64),
    conferenceName: z.string().min(1).max(120),
    conferenceShortName: z.string().min(1).max(24),
    entries: z.array(leagueStandingEntryViewSchema).min(1).max(512)
  })
  .strict()
  .superRefine((conference, context) => {
    const programIds = new Set<string>();
    for (const [index, entry] of conference.entries.entries()) {
      if (entry.seed !== index + 1) {
        context.addIssue({
          code: "custom",
          path: ["entries", index, "seed"],
          message: "Conference standings seeds must be contiguous"
        });
      }
      if (programIds.has(entry.programId)) {
        context.addIssue({
          code: "custom",
          path: ["entries", index, "programId"],
          message: "Conference standings program IDs must be unique"
        });
      }
      programIds.add(entry.programId);
    }
  });

const winLoss = z.tuple([
  z.number().int().nonnegative(),
  z.number().int().nonnegative()
]);
const quadrantRecords = z.tuple([winLoss, winLoss, winLoss, winLoss]);
const sheetEvidence = z
  .object({
    quadrants: quadrantRecords,
    awayNeutral: winLoss,
    powerRank: z.number().int().positive(),
    scheduleRank: z.number().int().positive(),
    bubbleTenths: z.number().int()
  })
  .strict();

export const leagueRankingEntryViewSchema = z
  .object({
    rank: z.number().int().min(1).max(25),
    programId: boundaryIdSchema.max(64),
    priorSheet: sheetEvidence.optional(),
    previousRank: z.number().int().min(1).max(25).optional(),
    record: winLoss.optional(),
    week: winLoss.optional(),
    sheet: sheetEvidence.optional(),
    scoreBasisPoints: z.number().int().min(-2_147_483_648).max(2_147_483_647)
  })
  .strict();

const leagueRankingPollSchema = z
  .array(leagueRankingEntryViewSchema)
  .length(25)
  .superRefine((entries, context) => {
    const programIds = new Set<string>();
    for (const [index, entry] of entries.entries()) {
      if (entry.rank !== index + 1) {
        context.addIssue({
          code: "custom",
          path: [index, "rank"],
          message: "League ranking positions must be contiguous"
        });
      }
      if (programIds.has(entry.programId)) {
        context.addIssue({
          code: "custom",
          path: [index, "programId"],
          message: "League ranking program IDs must be unique"
        });
      }
      programIds.add(entry.programId);
    }
  });

export const leagueSnapshotViewSchema = z
  .object({
    publishedDay: z.number().int().min(0).max(365).optional(),
    summary: dynastySummarySchema,
    asOfDay: z.number().int().nonnegative().max(365),
    conferences: z.array(conferenceStandingsViewSchema).min(1).max(128),
    polls: z
      .object({
        media: leagueRankingPollSchema,
        coaches: leagueRankingPollSchema,
        analytics: leagueRankingPollSchema,
        tournamentResume: leagueRankingPollSchema
      })
      .strict()
  })
  .strict()
  .superRefine((league, context) => {
    const conferenceIds = new Set<string>();
    const programIds = new Set<string>();
    for (const [conferenceIndex, conference] of league.conferences.entries()) {
      if (conferenceIds.has(conference.conferenceId)) {
        context.addIssue({
          code: "custom",
          path: ["conferences", conferenceIndex, "conferenceId"],
          message: "League conference IDs must be unique"
        });
      }
      conferenceIds.add(conference.conferenceId);
      for (const [entryIndex, entry] of conference.entries.entries()) {
        if (programIds.has(entry.programId)) {
          context.addIssue({
            code: "custom",
            path: ["conferences", conferenceIndex, "entries", entryIndex],
            message: "A program may appear in only one conference"
          });
        }
        programIds.add(entry.programId);
      }
    }
    for (const [pollKind, entries] of Object.entries(league.polls)) {
      for (const [entryIndex, entry] of entries.entries()) {
        if (!programIds.has(entry.programId)) {
          context.addIssue({
            code: "custom",
            path: ["polls", pollKind, entryIndex, "programId"],
            message: "League rankings must reference a standings program"
          });
        }
      }
    }
  });

export const leagueMemoryEventSchema = z
  .object({
    eventId: boundaryIdSchema.max(64),
    kind: z.enum(["final", "ranking", "program"]),
    seasonId: boundaryIdSchema.max(64),
    seasonYear: z.number().int().min(2020).max(9_999),
    day: z.number().int().nonnegative().max(365),
    sourceId: z.string().min(1).max(256),
    primaryProgramId: boundaryIdSchema.max(64),
    secondaryProgramId: boundaryIdSchema.max(64).nullable(),
    homeScore: z.number().int().nonnegative().max(500).nullable(),
    awayScore: z.number().int().nonnegative().max(500).nullable(),
    poll: z
      .enum(["media", "coaches", "analytics", "tournamentResume"])
      .nullable(),
    rank: z.number().int().min(1).max(25).nullable(),
    scoreBasisPoints: z.number().int().nullable(),
    programEvent: z.string().min(1).max(160).nullable(),
    explanations: z.array(z.string().min(1).max(500)).max(24),
    sourceDigest: digestSchema
  })
  .strict()
  .superRefine((event, context) => {
    const valid =
      event.kind === "final"
        ? event.secondaryProgramId !== null &&
          event.homeScore !== null &&
          event.awayScore !== null &&
          event.poll === null &&
          event.rank === null &&
          event.scoreBasisPoints === null &&
          event.programEvent === null &&
          event.explanations.length === 0
        : event.kind === "ranking"
          ? event.secondaryProgramId === null &&
            event.homeScore === null &&
            event.awayScore === null &&
            event.poll !== null &&
            event.rank !== null &&
            event.scoreBasisPoints !== null &&
            event.programEvent === null &&
            event.explanations.length === 0
          : event.homeScore === null &&
            event.awayScore === null &&
            event.poll === null &&
            event.rank === null &&
            event.scoreBasisPoints === null &&
            event.programEvent !== null;
    if (!valid) {
      context.addIssue({
        code: "custom",
        message: "League-memory event facts must match the typed source kind"
      });
    }
  });

export const leagueMemorySeasonSummarySchema = z
  .object({
    seasonId: boundaryIdSchema.max(64),
    seasonYear: z.number().int().min(2020).max(9_999),
    totalEventCount: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    unreadEventCount: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    finalCount: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    rankingCount: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    programCount: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
  })
  .strict()
  .superRefine((season, context) => {
    if (
      season.unreadEventCount > season.totalEventCount ||
      season.finalCount + season.rankingCount + season.programCount !==
        season.totalEventCount
    ) {
      context.addIssue({
        code: "custom",
        message: "League-memory season counts are inconsistent"
      });
    }
  });

export const leagueMemoryAuthoritySchema = z
  .object({
    schemaVersion: z.literal(1),
    revision: z.number().int().nonnegative(),
    authoritativeDigest: digestSchema,
    currentSeasonId: boundaryIdSchema.max(64),
    currentSeasonYear: z.number().int().min(2020).max(9_999),
    sourceSeasonRevision: z.number().int().nonnegative(),
    sourceSeasonDigest: digestSchema,
    seasons: z.array(leagueMemorySeasonSummarySchema).min(1).max(512)
  })
  .strict()
  .superRefine((authority, context) => {
    const ids = new Set<string>();
    for (const [index, season] of authority.seasons.entries()) {
      if (ids.has(season.seasonId)) {
        context.addIssue({
          code: "custom",
          path: ["seasons", index, "seasonId"],
          message: "League-memory season sources must be unique"
        });
      }
      ids.add(season.seasonId);
    }
    if (!ids.has(authority.currentSeasonId)) {
      context.addIssue({
        code: "custom",
        path: ["currentSeasonId"],
        message: "Current league-memory season must be selectable"
      });
    }
  });

export const leagueMemoryPageSchema = z
  .object({
    authority: leagueMemoryAuthoritySchema,
    selectedSeasonId: boundaryIdSchema.max(64),
    kind: z.enum(["final", "ranking", "program"]).nullable(),
    events: z.array(leagueMemoryEventSchema).max(100),
    readEventIds: z.array(boundaryIdSchema.max(64)).max(100),
    totalEventCount: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    unreadEventCount: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    nextCursor: boundaryIdSchema.max(64).nullable()
  })
  .strict()
  .superRefine((page, context) => {
    const eventIds = new Set(page.events.map((event) => event.eventId));
    if (
      !page.authority.seasons.some(
        (season) => season.seasonId === page.selectedSeasonId
      )
    ) {
      context.addIssue({
        code: "custom",
        path: ["selectedSeasonId"],
        message: "League-memory page must use a selectable season source"
      });
    }
    for (const [index, event] of page.events.entries()) {
      if (
        event.seasonId !== page.selectedSeasonId ||
        (page.kind !== null && event.kind !== page.kind)
      ) {
        context.addIssue({
          code: "custom",
          path: ["events", index],
          message: "League-memory page event is outside its source filter"
        });
      }
    }
    for (const [index, eventId] of page.readEventIds.entries()) {
      if (!eventIds.has(eventId)) {
        context.addIssue({
          code: "custom",
          path: ["readEventIds", index],
          message: "Page read state must reference an event in this page"
        });
      }
    }
    if (
      page.unreadEventCount > page.totalEventCount ||
      page.events.length > page.totalEventCount ||
      (page.nextCursor !== null &&
        page.nextCursor !== page.events.at(-1)?.eventId)
    ) {
      context.addIssue({
        code: "custom",
        message: "League-memory page counts or cursor are inconsistent"
      });
    }
  });

export const leagueMemoryCommandResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    idempotentReplay: z.boolean(),
    authority: leagueMemoryAuthoritySchema
  })
  .strict();

export const loadLeagueMemoryPageResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    page: leagueMemoryPageSchema
  })
  .strict();

export const rosterPlayerViewSchema = z
  .object({
    skills: z.lazy(() => developmentAttributesSchema).optional(),
    id: boundaryIdSchema.max(64),
    firstName: z.string().min(1).max(80),
    lastName: z.string().min(1).max(80),
    jerseyNumber: z.string().regex(/^\d{1,2}$/),
    primaryPosition: positionSchema,
    secondaryPositions: z.array(positionSchema).max(4),
    classYear: z.enum([
      "freshman",
      "sophomore",
      "junior",
      "senior",
      "graduate"
    ]),
    heightInches: z.number().int().min(60).max(96),
    weightPounds: z.number().int().min(120).max(400),
    overall: z.number().int().min(1).max(100),
    // Position::ALL order, PG through C. Older roster responses omit conditioning.
    positionOveralls: z
      .array(z.number().int().min(1).max(100))
      .length(5)
      .optional(),
    stamina: z.number().int().min(0).max(100).optional(),
    fatigue: z.number().int().min(0).max(100).optional(),
    workload: z.number().int().min(0).max(100).optional(),
    eligibility: playerEligibilityStatusSchema,
    availability: playerAvailabilitySchema,
    canCompete: z.boolean()
  })
  .strict();

export const rotationAssignmentViewSchema = z
  .object({
    playerId: boundaryIdSchema.max(64),
    positionMinutes: z.array(rotationPositionMinutesSchema).min(1).max(5),
    totalMinutes: z.number().int().min(1).max(40)
  })
  .strict();

const scoutingRating = z.number().int().min(25).max(99);
const programScoutingSchema = z
  .object({
    boxScoreIds: z.array(boundaryIdSchema).max(32768),
    quadrants: quadrantRecords.nullish(),
    coach: z
      .object({
        id: boundaryIdSchema,
        name: z.string().min(1).max(161),
        offense: z.string().min(1).max(64),
        defense: z.string().min(1).max(64),
        pace: z.string().min(1).max(64),
        ratings: z
          .object({
            offense: scoutingRating,
            defense: scoutingRating,
            development: scoutingRating,
            recruiting: scoutingRating,
            evaluation: scoutingRating,
            gameManagement: scoutingRating
          })
          .strict()
      })
      .strict()
      .nullable(),
    school: z
      .object({
        prestige: z.number().int().min(0).max(1000),
        facilities: z
          .array(
            z
              .object({
                category: z.lazy(() => programsFacilityCategorySchema),
                level: z.number().int().min(0).max(10)
              })
              .strict()
          )
          .max(8)
      })
      .strict()
      .nullable(),
    seasons: z
      .array(
        z
          .object({
            year: z.number().int().min(2020).max(9999),
            wins: z.number().int().nonnegative(),
            losses: z.number().int().nonnegative(),
            nationalBid: z.boolean(),
            champion: z.boolean(),
            secondaryChampion: z.boolean()
          })
          .strict()
      )
      .max(500)
  })
  .strict();

export const programRosterViewSchema = z
  .object({
    scouting: programScoutingSchema.optional(),
    summary: dynastySummarySchema,
    program: programViewSchema,
    basketballRevision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    regulationMinutes: z.number().int().min(1).max(100),
    players: z.array(rosterPlayerViewSchema).min(1).max(32),
    coaching: rotationCoachingSchema.optional(),
    seasonLineups: z.array(rotationLineupSchema).optional(),
    assignments: z.array(rotationAssignmentViewSchema).min(5).max(32)
  })
  .strict();

export const createDynastyResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    mode: dynastyModeSchema,
    summary: dynastySummarySchema
  })
  .strict();

export const loadDynastySummaryResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    summary: dynastySummarySchema
  })
  .strict();

export const configureDynastyControlResultSchema =
  loadDynastySummaryResultSchema;

export const loadWeekDashboardResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    dashboard: weekDashboardSchema
  })
  .strict();

export const loadLeagueSnapshotResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    league: leagueSnapshotViewSchema
  })
  .strict();

const historyProgramRecordSchema = z
  .object({
    programId: boundaryIdSchema.max(64),
    wins: z.number().int().nonnegative().max(1_000),
    losses: z.number().int().nonnegative().max(1_000),
    conferenceWins: z.number().int().nonnegative().max(1_000).optional(),
    conferenceLosses: z.number().int().nonnegative().max(1_000).optional()
  })
  .strict();

const projectionStatus = z
  .object({
    programId: boundaryIdSchema.max(64),
    rank: z.number().int().min(1).max(500).optional(),
    seed: z.number().int().min(1).max(16).optional(),
    wins: z.number().int().nonnegative(),
    losses: z.number().int().nonnegative(),
    bid: z.enum(["clinched", "projected", "atLarge", "out", "ineligible"])
  })
  .strict();

const fieldProjection = z
  .object({
    day: z.number().int().nonnegative().max(365),
    previousDay: z.number().int().nonnegative().max(365).optional(),
    teams: z
      .array(
        projectionStatus.extend({
          previous: projectionStatus
            .omit({ programId: true })
            .extend({ sheet: sheetEvidence.optional() })
            .optional(),
          opening: z.boolean(),
          bubble: z.enum(["in", "out"]).optional(),
          score: z.number().int().min(0).max(1000),
          sheet: sheetEvidence
        })
      )
      .max(500)
  })
  .strict();

export const tournamentHistoryViewSchema = z
  .object({
    currentSeason: z
      .object({
        seasonId: boundaryIdSchema.max(64),
        seasonYear: z.number().int().min(2020).max(9_999),
        phase: seasonPhaseSchema,
        weekIndex: z.number().int().positive().max(1_000)
      })
      .strict(),
    controlledProgramId: boundaryIdSchema.max(64),
    projection: fieldProjection.optional(),
    selectionSnapshot: z
      .object({
        label: z.string().min(1).max(160),
        publishedAtRevision: z
          .number()
          .int()
          .nonnegative()
          .max(Number.MAX_SAFE_INTEGER)
          .optional(),
        entries: z
          .array(
            z
              .object({
                rank: z.number().int().positive().max(1_000),
                programId: boundaryIdSchema.max(64),
                wins: z.number().int().nonnegative().max(1_000),
                losses: z.number().int().nonnegative().max(1_000)
              })
              .strict()
          )
          .min(1)
          .max(512)
      })
      .strict()
      .optional(),
    bracket: z
      .object({
        seasonId: boundaryIdSchema.max(64),
        status: z.enum(["notStarted", "inProgress", "complete"]),
        regions: z
          .array(
            z
              .object({
                id: boundaryIdSchema.max(64),
                name: z.string().min(1).max(80),
                slots: z
                  .array(
                    z
                      .object({
                        seed: z.number().int().positive().max(64),
                        programId: boundaryIdSchema.max(64).optional(),
                        sourceLabel: z.string().min(1).max(160).optional()
                      })
                      .strict()
                      .refine(
                        (slot) =>
                          slot.programId !== undefined ||
                          slot.sourceLabel !== undefined,
                        "A bracket slot requires a program or source label"
                      )
                  )
                  .max(128)
              })
              .strict()
          )
          .max(8),
        rounds: z
          .array(
            z
              .object({
                id: boundaryIdSchema.max(64),
                label: z.string().min(1).max(80),
                order: z.number().int().nonnegative().max(32)
              })
              .strict()
          )
          .max(16),
        games: z
          .array(
            z
              .object({
                id: boundaryIdSchema.max(128),
                roundId: boundaryIdSchema.max(64),
                regionId: boundaryIdSchema.max(64).optional(),
                slotOrder: z.number().int().nonnegative().max(1_000),
                homeProgramId: boundaryIdSchema.max(64).optional(),
                awayProgramId: boundaryIdSchema.max(64).optional(),
                status: z.enum(["scheduled", "inProgress", "final"]),
                scheduledWeek: z
                  .number()
                  .int()
                  .nonnegative()
                  .max(1_000)
                  .optional(),
                homeScore: z.number().int().nonnegative().max(500).optional(),
                awayScore: z.number().int().nonnegative().max(500).optional(),
                winnerProgramId: boundaryIdSchema.max(64).optional()
              })
              .strict()
          )
          .max(256)
      })
      .strict()
      .optional()
  })
  .strict();

export const historyIndexViewSchema = z
  .object({
    seasons: z
      .array(
        z
          .object({
            seasonId: boundaryIdSchema.max(64),
            seasonYear: z.number().int().min(2020).max(9_999),
            status: z.enum(["archived", "current"]),
            championProgramId: boundaryIdSchema.max(64).optional(),
            secondaryChampionProgramId: boundaryIdSchema.max(64).optional(),
            controlledProgram: historyProgramRecordSchema.optional(),
            postseasonGames: z
              .number()
              .int()
              .nonnegative()
              .max(1_000)
              .optional()
          })
          .strict()
      )
      .min(1)
      .max(501)
  })
  .strict();

export const historyEntityViewSchema = z
  .object({
    entityType: z.enum(["program", "player", "coach"]),
    entityId: boundaryIdSchema.max(64),
    displayName: z.string().min(1).max(160).optional()
  })
  .strict();

export const historyAwardViewSchema = z
  .object({
    awardId: boundaryIdSchema.max(128),
    kind: z.enum([
      "nationalPlayerOfYear",
      "freshmanOfYear",
      "defensivePlayerOfYear",
      "coachOfYear",
      "allAmericaFirstTeam",
      "allAmericaSecondTeam",
      "allAmericaThirdTeam",
      "conferencePlayerOfYear",
      "conferenceFreshmanOfYear",
      "conferenceDefensivePlayerOfYear",
      "allConferenceFirstTeam",
      "allConferenceSecondTeam",
      "tournamentMostOutstandingPlayer"
    ]),
    place: z.number().int().min(1).max(32),
    winner: historyEntityViewSchema,
    voteScore: z.number().int().nonnegative().max(1_000)
  })
  .strict();

export const historyRecordViewSchema = z
  .object({
    recordId: boundaryIdSchema.max(128),
    category: z.string().min(1).max(160),
    scope: z.enum([
      "singleGame",
      "season",
      "career",
      "program",
      "conference",
      "national",
      "coaching"
    ]),
    holder: historyEntityViewSchema,
    value: z.number().int(),
    higherIsBetter: z.boolean()
  })
  .strict();

export const historySeasonDetailSchema = z
  .object({
    seasonId: boundaryIdSchema.max(64),
    seasonYear: z.number().int().min(2020).max(9_999),
    championProgramId: boundaryIdSchema.max(64).optional(),
    secondaryChampionProgramId: boundaryIdSchema.max(64).optional(),
    controlledProgram: historyProgramRecordSchema.optional(),
    games: z
      .array(
        z
          .object({
            id: boundaryIdSchema.max(128),
            opponentProgramId: boundaryIdSchema.max(64),
            neutralSite: z.boolean().optional(),
            status: z.enum(["scheduled", "final"]),
            teamScore: z.number().int().nonnegative().max(500).optional(),
            opponentScore: z.number().int().nonnegative().max(500).optional(),
            result: z.enum(["win", "loss", "tie"]).optional(),
            phase: z.string().min(1).max(80).optional(),
            roundLabel: z.string().min(1).max(80).optional()
          })
          .strict()
      )
      .max(256),
    awards: z.array(historyAwardViewSchema).max(256).default([]),
    records: z.array(historyRecordViewSchema).max(256).default([])
  })
  .strict();

export const loadPostseasonHistoryResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    tournament: tournamentHistoryViewSchema,
    historyIndex: historyIndexViewSchema,
    selectedSeason: historySeasonDetailSchema.optional()
  })
  .strict();

export const playerStatisticsProgramIdentitySchema = z
  .object({
    displayName: z.string().min(1).max(120),
    programId: boundaryIdSchema.max(64),
    shortName: z.string().min(1).max(24)
  })
  .strict();

export const playerSeasonStatisticsRowSchema = z
  .object({
    assists: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    blocks: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    fieldGoalsAttempted: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    fieldGoalsMade: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    freeThrowsAttempted: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    freeThrowsMade: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    games: z.number().int().positive().max(256),
    minutes: z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER),
    playerId: boundaryIdSchema.max(64),
    playerName: z.string().min(1).max(161),
    points: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    position: z.string().min(1).max(8),
    program: playerStatisticsProgramIdentitySchema,
    rebounds: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    steals: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    threePointersAttempted: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    threePointersMade: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    turnovers: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
  })
  .strict()
  .superRefine((row, context) => {
    for (const [made, attempted, path] of [
      [row.fieldGoalsMade, row.fieldGoalsAttempted, "fieldGoalsMade"],
      [row.threePointersMade, row.threePointersAttempted, "threePointersMade"],
      [row.freeThrowsMade, row.freeThrowsAttempted, "freeThrowsMade"]
    ] as const) {
      if (made > attempted) {
        context.addIssue({
          code: "custom",
          path: [path],
          message: `${path} cannot exceed attempts`
        });
      }
    }
  });

export const playerStatisticsProvenanceSchema = z
  .object({
    asOfDay: z.number().int().nonnegative().max(365),
    authority: z.literal("basketball"),
    checkpointSequence: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    datasetId: boundaryIdSchema,
    revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
  })
  .strict();

export const playerSeasonStatisticsViewSchema = z
  .object({
    minimumGames: z.number().int().min(1).max(64),
    players: z.array(playerSeasonStatisticsRowSchema).max(1_024),
    provenance: playerStatisticsProvenanceSchema,
    scope: playerStatisticsScopeSchema,
    season: z.number().int().min(2020).max(9_999)
  })
  .strict()
  .superRefine((view, context) => {
    const playerIds = new Set<string>();
    for (const [index, player] of view.players.entries()) {
      if (playerIds.has(player.playerId)) {
        context.addIssue({
          code: "custom",
          path: ["players", index, "playerId"],
          message: "Player season rows must have unique player IDs"
        });
      }
      playerIds.add(player.playerId);
    }
  });

export const loadPlayerSeasonStatisticsResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    statistics: playerSeasonStatisticsViewSchema
  })
  .strict();

export const listProgramsResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    programs: z.array(programViewSchema).min(2).max(512)
  })
  .strict();

export const getProgramRosterResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    roster: programRosterViewSchema
  })
  .strict();

export const updateProgramRotationResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    roster: programRosterViewSchema
  })
  .strict();

export const seasonTransitionSchema = z
  .object({
    completedSeasonId: boundaryIdSchema.max(64),
    completedSeasonYear: z.number().int().min(2020).max(9_999),
    archiveDigest: digestSchema,
    historyDigest: digestSchema,
    nationalChampionProgramId: boundaryIdSchema.max(64),
    secondaryChampionProgramId: boundaryIdSchema.max(64),
    postseasonGamesSimulated: z.number().int().positive().max(1_024),
    nextSeasonId: boundaryIdSchema.max(64),
    nextSeasonYear: z.number().int().min(2020).max(9_999),
    resetDomains: z.union([
      z.tuple([z.literal("recruiting")]),
      z.tuple([z.literal("recruiting"), z.literal("development")]),
      z.tuple([z.literal("recruiting"), z.literal("careers")]),
      z.tuple([
        z.literal("recruiting"),
        z.literal("development"),
        z.literal("careers")
      ])
    ])
  })
  .strict()
  .superRefine((transition, context) => {
    if (transition.nextSeasonYear !== transition.completedSeasonYear + 1) {
      context.addIssue({
        code: "custom",
        path: ["nextSeasonYear"],
        message: "A season transition must advance exactly one year"
      });
    }
  });

export const pendingPostseasonGameSchema = z
  .object({
    tournamentKind: z.enum(["conference", "national", "secondary"]),
    conferenceId: boundaryIdSchema.max(64).optional(),
    bracketGameId: boundaryIdSchema.max(160),
    gameId: boundaryIdSchema.max(160),
    homeProgramId: boundaryIdSchema.max(64),
    awayProgramId: boundaryIdSchema.max(64),
    day: z.number().int().nonnegative().max(365)
  })
  .strict()
  .superRefine((game, context) => {
    if (
      (game.tournamentKind === "conference") !==
      (game.conferenceId !== undefined)
    ) {
      context.addIssue({
        code: "custom",
        path: ["conferenceId"],
        message:
          "Conference identity must appear exactly for a conference tournament game"
      });
    }
    if (game.homeProgramId === game.awayProgramId) {
      context.addIssue({
        code: "custom",
        path: ["awayProgramId"],
        message: "Postseason game participants must be distinct"
      });
    }
  });

export const advanceCalendarResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    advanced: z.boolean(),
    fromDay: z.number().int().nonnegative().max(365),
    toDay: z.number().int().nonnegative().max(365),
    stoppedFor: z.enum([
      "scheduled-game",
      "postseason-game",
      "offseason-review",
      "phase-boundary",
      "season-end",
      "season-transition"
    ]),
    blockedByGameId: boundaryIdSchema.optional(),
    pendingPostseasonGame: pendingPostseasonGameSchema.optional(),
    offseasonReview: offseasonReviewSchema.optional(),
    dashboard: weekDashboardSchema,
    seasonTransition: seasonTransitionSchema.optional()
  })
  .strict()
  .superRefine((result, context) => {
    if (
      (result.stoppedFor === "season-transition") !==
      (result.seasonTransition !== undefined)
    ) {
      context.addIssue({
        code: "custom",
        path: ["seasonTransition"],
        message:
          "Season transition metadata must appear exactly for a season-transition stop"
      });
    }
    if (
      (result.stoppedFor === "postseason-game") !==
      (result.pendingPostseasonGame !== undefined)
    ) {
      context.addIssue({
        code: "custom",
        path: ["pendingPostseasonGame"],
        message:
          "Pending postseason identity must appear exactly for a postseason-game stop"
      });
    }
    if (
      (result.stoppedFor === "offseason-review") !==
      (result.offseasonReview !== undefined)
    ) {
      context.addIssue({
        code: "custom",
        path: ["offseasonReview"],
        message:
          "Offseason review metadata must appear exactly for an offseason-review stop"
      });
    }
    if (
      result.offseasonReview !== undefined &&
      (result.advanced ||
        result.fromDay !== result.toDay ||
        result.blockedByGameId !== undefined ||
        result.pendingPostseasonGame !== undefined ||
        result.seasonTransition !== undefined)
    ) {
      context.addIssue({
        code: "custom",
        path: ["offseasonReview"],
        message:
          "An offseason-review stop must be a non-advancing, unblocked pause before rollover"
      });
    }
    if (
      result.pendingPostseasonGame !== undefined &&
      (result.advanced ||
        result.fromDay !== result.toDay ||
        result.blockedByGameId !== result.pendingPostseasonGame.gameId)
    ) {
      context.addIssue({
        code: "custom",
        path: ["pendingPostseasonGame"],
        message:
          "A postseason-game stop must remain on the current day and identify the blocked game"
      });
    }
    if (
      result.seasonTransition !== undefined &&
      (result.toDay !== 0 ||
        !result.advanced ||
        result.seasonTransition.nextSeasonYear !==
          result.seasonTransition.completedSeasonYear + 1)
    ) {
      context.addIssue({
        code: "custom",
        path: ["seasonTransition"],
        message:
          "Season transition metadata must advance exactly one year to day zero"
      });
    }
  });

export const orchestrationBlockerSchema = z
  .object({
    domain: z.enum([
      "recruiting",
      "economy",
      "careers",
      "development",
      "programs",
      "postseason",
      "ai",
      "editor"
    ]),
    reason: z.string().min(1).max(240)
  })
  .strict();

export const orchestrationBoundarySchema = z
  .object({
    sequence: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    checkpointDigest: digestSchema,
    previousCheckpointDigest: digestSchema.optional(),
    worldRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    seasonRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    seasonId: boundaryIdSchema.max(64),
    seasonYear: z.number().int().min(2020).max(9_999),
    day: z.number().int().nonnegative().max(365),
    phase: seasonPhaseSchema,
    worldDigest: digestSchema,
    seasonDigest: digestSchema,
    blockers: z.array(orchestrationBlockerSchema).length(8)
  })
  .strict();

export const initializeOrchestrationResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    boundary: orchestrationBoundarySchema
  })
  .strict();

export const loadOrchestrationResultSchema =
  initializeOrchestrationResultSchema;

export const advanceOrchestrationWindowResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    status: z.enum(["applied", "cancelled", "blocked"]),
    fromDay: z.number().int().nonnegative().max(365),
    toDay: z.number().int().nonnegative().max(365),
    boundary: orchestrationBoundarySchema
  })
  .strict();

export const recruitingProgramViewSchema = z
  .object({
    id: boundaryIdSchema.max(64),
    name: z.string().min(1).max(120),
    shortName: z.string().min(1).max(24),
    primaryColor: z.string().regex(/^#[0-9a-f]{6}$/i),
    secondaryColor: z.string().regex(/^#[0-9a-f]{6}$/i)
  })
  .strict();
export const recruitingTopSchoolViewSchema = z
  .object({
    programId: boundaryIdSchema.max(64),
    programName: z.string().min(1).max(24),
    score: z.number().int().min(-20_000).max(20_000),
    offered: z.boolean().optional()
  })
  .strict();
export const recruitingVisitViewSchema = z
  .object({
    visitId: boundaryIdSchema.max(64),
    week: z.number().int().nonnegative().max(52),
    themes: z.array(recruitingInterestDimensionSchema).max(5).optional(),
    status: z.enum(["scheduled", "completed"])
  })
  .strict();
export const recruitingProspectViewSchema = z
  .object({
    playerId: boundaryIdSchema.max(64),
    firstName: z.string().min(1).max(80),
    lastName: z.string().min(1).max(80),
    position: z.enum(["PG", "SG", "SF", "PF", "C"]),
    pool: recruitingPoolSchema,
    originRegion: z.string().min(1).max(64),
    heightInches: z.number().int().min(65).max(92),
    weightPounds: z.number().int().min(135).max(360),
    classLabel: z.string().min(1).max(64),
    archetype: z.string().min(1).max(64),
    nationalRank: z.number().int().positive().max(10_000),
    positionRank: z.number().int().positive().max(2_500),
    stars: z.number().int().min(1).max(5),
    publicGrade: z.number().int().min(0).max(1_000),
    marketCents: z.number().int().positive(),
    minimumCents: z.number().int().positive(),
    roleOptions: z
      .array(z.tuple([courtRoleSchema, z.number().int().min(0).max(750)]))
      .length(8)
      .optional(),
    offense: z.string().max(32).optional(),
    overallLow: z.number().int().min(0).max(1_000),
    overallHigh: z.number().int().min(0).max(1_000),
    overallEstimate: z.number().int().min(0).max(1_000),
    scoutingConfidence: z.number().int().min(0).max(100),
    scoutingUncertainty: z.number().int().min(0).max(1_000),
    onBoard: z.boolean(),
    priority: recruitingBoardPrioritySchema,
    pendingInterest: z.number().int().nonnegative().optional(),
    attentionThisWeek: z.number().int().nonnegative().max(100),
    totalAttention: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    interestScore: z.number().int().min(-20_000).max(20_000),
    standing: z.number().int().positive().max(512),
    topSchools: z.array(recruitingTopSchoolViewSchema).min(1).max(5),
    topPriorities: z.array(z.string().min(1).max(32)).min(1).max(3),
    priorityFits: z
      .array(z.number().int().min(0).max(1000))
      .min(1)
      .max(3)
      .optional(),
    scouted: z.boolean().optional(),
    signingWeek: z.number().int().nonnegative().max(60).optional(),
    committedTo: recruitingProgramViewSchema.optional(),
    offer: z
      .object({
        annualCents: z.number().int().nonnegative(),
        role: recruitingOfferTermsInputSchema.shape.expectedRole,
        courtRole: courtRoleSchema.optional(),
        low: z.number().int().min(0).max(40),
        high: z.number().int().min(0).max(40),
        guaranteedSeason: z.number().int().positive().optional(),
        pending: z.boolean()
      })
      .strict()
      .optional(),
    pitch: z
      .object({
        week: z.number().int().nonnegative(),
        coach: recruitingCoachSchema,
        theme: recruitingInterestDimensionSchema,
        points: z.number().int().positive(),
        impact: z.number().int()
      })
      .strict()
      .optional(),
    change: z
      .object({
        week: z.number().int().nonnegative(),
        previousStanding: z.number().int().nonnegative(),
        standing: z.number().int().nonnegative(),
        previousScore: z.number().int(),
        score: z.number().int(),
        before: z.string().max(32),
        after: z.string().max(32),
        previouslyOurs: z.boolean()
      })
      .strict()
      .optional(),
    hasOffer: z.boolean().optional(),
    committedProgramId: boundaryIdSchema.max(64).optional(),
    commitmentStatus: z.enum([
      "Open",
      "Interested",
      "Top group",
      "Finalist",
      "Soft verbal",
      "Firm verbal",
      "Signed",
      "Enrolled"
    ]),
    scheduledVisits: z.array(recruitingVisitViewSchema).max(8),
    completedVisits: z.array(recruitingVisitViewSchema).max(8)
  })
  .strict()
  .refine((prospect) => prospect.overallLow <= prospect.overallHigh, {
    path: ["overallHigh"],
    message: "overallHigh must not be below overallLow"
  });
const planPosition = z.enum(["PG", "SG", "SF", "PF", "C"]);
const recruitingOutlookSchema = z
  .object({
    playerId: boundaryIdSchema.max(64),
    firstName: z.string(),
    lastName: z.string(),
    position: planPosition,
    overall: z.number().int().min(0).max(100),
    classYear: z.enum([
      "freshman",
      "sophomore",
      "junior",
      "senior",
      "graduate"
    ]),
    remainingSeasons: z.number().int().nonnegative(),
    status: z.enum(["leaving", "uncertain", "returning", "unknown"]),
    reason: z.string(),
    risk: z
      .object({
        low: z.number().int().min(0).max(1000),
        high: z.number().int().min(0).max(1000),
        tier: z.enum(["low", "watch", "elevated", "high", "critical"])
      })
      .strict()
      .optional()
  })
  .strict();
const recruitingPlanTargetSchema = z
  .object({
    playerId: boundaryIdSchema.max(64),
    name: z.string(),
    position: planPosition,
    priority: recruitingBoardPrioritySchema,
    overall: z.number().int().min(0).max(100),
    replacementFor: boundaryIdSchema.max(64).optional(),
    status: z.enum([
      "Target",
      "Offered",
      "Verbal",
      "Signed",
      "Closed",
      "Rival verbal"
    ])
  })
  .strict();

export const recruitingBoardViewSchema = z
  .object({
    revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    digest: digestSchema,
    checkpointDigest: digestSchema,
    economyRevision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER)
      .optional(),
    economyDigest: digestSchema.optional(),
    week: z.number().int().nonnegative().max(52),
    seasonYear: z.number().int().min(2020).max(9_999),
    phase: seasonPhaseSchema,
    program: recruitingProgramViewSchema,
    day: z.number().int().nonnegative().optional(),
    canAdvanceWeek: z.boolean().optional(),
    weekPlan: z
      .object({
        resetDay: z.number().int().nonnegative(),
        resetLabel: z.string().min(1).max(12).optional(),
        open: z.boolean(),
        visitsDue: z.number().int().nonnegative(),
        finalOffers: z.number().int().nonnegative()
      })
      .strict()
      .optional(),
    vacancies: z.number().int().nonnegative().optional(),
    availableCents: z.number().int().nonnegative().optional(),
    reservedCents: z.number().int().nonnegative().optional(),
    recapFromWeek: z.number().int().nonnegative().optional(),
    offset: z.number().int().nonnegative().optional(),
    matchingCount: z.number().int().nonnegative().max(10000).optional(),
    outlook: z.array(recruitingOutlookSchema).optional(),
    planTargets: z.array(recruitingPlanTargetSchema).max(10000).optional(),
    classPlan: z
      .array(
        z
          .object({
            position: z.enum(["PG", "SG", "SF", "PF", "C"]),
            starterPromised: z.boolean(),
            promisedMinutes: z.number().int().nonnegative(),
            targets: z.number().int().nonnegative(),
            offers: z.number().int().nonnegative(),
            commitments: z.number().int().nonnegative()
          })
          .strict()
      )
      .length(5)
      .optional(),
    weeklyAttentionBudget: z.number().int().positive().max(1_000),
    attentionUsed: z.number().int().nonnegative().max(1_000),
    attentionRemaining: z.number().int().nonnegative().max(1_000),
    visitsRemaining: z.number().int().nonnegative().max(100),
    totalProspectCount: z.number().int().positive().max(10_000),
    pageLimit: z.number().int().min(1).max(100),
    nextCursor: boundaryIdSchema.max(64).optional(),
    prospects: z.array(recruitingProspectViewSchema).max(100)
  })
  .strict()
  .refine(
    (board) =>
      board.attentionUsed + board.attentionRemaining ===
      board.weeklyAttentionBudget,
    {
      path: ["attentionRemaining"],
      message: "attention budget does not reconcile"
    }
  );
export const recruitingBlockerViewSchema = z
  .object({
    code: z.literal("economy-ledger-required"),
    message: z.string().min(1).max(240)
  })
  .strict();
export const recruitingCommandResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    status: z.enum(["applied", "loaded", "cancelled", "blocked"]),
    idempotentReplay: z.boolean(),
    board: recruitingBoardViewSchema.optional(),
    blocker: recruitingBlockerViewSchema.optional()
  })
  .strict()
  .superRefine((result, context) => {
    if (result.status !== "cancelled" && result.board === undefined) {
      context.addIssue({
        code: "custom",
        path: ["board"],
        message: "non-cancelled recruiting results require a board"
      });
    }
    if (result.status === "blocked" && result.blocker === undefined) {
      context.addIssue({
        code: "custom",
        path: ["blocker"],
        message: "blocked recruiting results require a blocker"
      });
    }
  });

const economyMoneySchema = z
  .number()
  .int()
  .min(Number.MIN_SAFE_INTEGER)
  .max(Number.MAX_SAFE_INTEGER);
const economySourceBalancesSchema = z
  .object({
    operating: economyMoneySchema,
    institutional: economyMoneySchema,
    collective: economyMoneySchema
  })
  .strict();
const economySeasonBudgetViewSchema = z
  .object({
    season: z.number().int().min(2020).max(9_999),
    institutional_allocation: economyMoneySchema.nonnegative(),
    collective_allocation: economyMoneySchema.nonnegative(),
    recruiting_reserve: economyMoneySchema.nonnegative(),
    retention_reserve: economyMoneySchema.nonnegative()
  })
  .strict();
const economyCapChargeViewSchema = z
  .object({
    id: boundaryIdSchema.max(128),
    season: z.number().int().min(2020).max(9_999),
    source: economyResourceSourceSchema,
    amount: economyMoneySchema.nonnegative(),
    kind: z.enum(["agreement-guarantee", "incoming-buyout"]),
    agreement_id: boundaryIdSchema.max(128).nullable(),
    locked: z.boolean(),
    explanation: z.string().min(1).max(500)
  })
  .strict();
const economyAgreementTermsViewSchema = z
  .object({
    institutional_annual: z
      .array(economyMoneySchema.nonnegative())
      .min(1)
      .max(8),
    collective_annual: z.array(economyMoneySchema.nonnegative()).min(1).max(8)
  })
  .strict();
const economyBuyoutViewSchema = z.discriminatedUnion("clause", [
  z.object({ clause: z.literal("none") }).strict(),
  z
    .object({
      clause: z.literal("remaining-percent"),
      basis_points: z.number().int().min(0).max(10_000)
    })
    .strict(),
  z
    .object({
      clause: z.literal("fixed"),
      amount: economyMoneySchema.nonnegative()
    })
    .strict()
]);
const economyCoachClauseViewSchema = z.discriminatedUnion("clause", [
  z.object({ clause: z.literal("none") }).strict(),
  z
    .object({
      clause: z.literal("eliminate-if-named-coach-leaves"),
      coach_id: boundaryIdSchema.max(128)
    })
    .strict(),
  z
    .object({
      clause: z.literal("set-percent-if-named-coach-leaves"),
      coach_id: boundaryIdSchema.max(128),
      basis_points: z.number().int().min(0).max(10_000)
    })
    .strict()
]);
const economyHistoryViewSchema = z
  .object({
    sequence: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    season: z.number().int().min(2020).max(9_999),
    event: z.string().min(1).max(128),
    amount: economyMoneySchema,
    explanation: z.string().min(1).max(500)
  })
  .strict();
const economyAgreementViewSchema = z
  .object({
    schema_version: z.literal(1),
    id: boundaryIdSchema.max(128),
    player_id: boundaryIdSchema.max(128),
    program_id: boundaryIdSchema.max(128),
    start_season: z.number().int().min(2020).max(9_999),
    terms: economyAgreementTermsViewSchema,
    guaranteed: z.boolean(),
    buyout: economyBuyoutViewSchema,
    coach_change_clause: economyCoachClauseViewSchema,
    status: z.enum([
      "offered",
      "active",
      "completed",
      "transferred",
      "released",
      "terminated"
    ]),
    paid_year_indices: z.array(z.number().int().min(0).max(7)).max(8),
    liability_suspended_on_transfer: economyMoneySchema.nonnegative(),
    history: z.array(economyHistoryViewSchema).max(128)
  })
  .strict();
const economyDriversViewSchema = z
  .object({
    fan_engagement: z.number().int().min(0).max(1_000),
    exposure: z.number().int().min(0).max(1_000),
    recent_success: z.number().int().min(0).max(1_000),
    marketing_quality: z.number().int().min(0).max(1_000),
    reputation: z.number().int().min(0).max(1_000),
    star_power: z.number().int().min(0).max(1_000)
  })
  .strict();
const economyContributionViewSchema = z
  .object({
    factor: z.string().min(1).max(128),
    amount: economyMoneySchema,
    explanation: z.string().min(1).max(500)
  })
  .strict();
const economyMarketCheckpointViewSchema = z
  .object({
    sequence: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    previous_potential: economyMoneySchema.nonnegative(),
    target_potential: economyMoneySchema.nonnegative(),
    resulting_potential: economyMoneySchema.nonnegative(),
    occupied_signed_deals: economyMoneySchema.nonnegative(),
    unused_opportunity: economyMoneySchema.nonnegative(),
    contributions: z.array(economyContributionViewSchema).max(32)
  })
  .strict();
const economyEndorsementDealViewSchema = z
  .object({
    schema_version: z.literal(1),
    id: boundaryIdSchema.max(128),
    player_id: boundaryIdSchema.max(128),
    category: economyEndorsementInputSchema.shape.category,
    annual_value: economyMoneySchema.nonnegative(),
    term_years: z.number().int().min(1).max(8),
    portability: economyEndorsementInputSchema.shape.portability,
    signed: z.boolean()
  })
  .strict();
const economyEndorsementMarketViewSchema = z
  .object({
    schema_version: z.literal(1),
    base_annual_potential: economyMoneySchema.nonnegative(),
    current_annual_potential: economyMoneySchema.nonnegative(),
    drivers: economyDriversViewSchema,
    signed_deals: z.record(
      boundaryIdSchema.max(128),
      economyEndorsementDealViewSchema
    ),
    history: z.array(economyMarketCheckpointViewSchema).max(128)
  })
  .strict();
const economyPostingViewSchema = z
  .object({
    account_id: z.string().min(1).max(128),
    side: z.enum(["debit", "credit"]),
    amount: economyMoneySchema.nonnegative()
  })
  .strict();
const economyJournalEntryViewSchema = z
  .object({
    id: z.string().min(1).max(128),
    event_key: z.string().min(1).max(256),
    season: z.number().int().min(2020).max(9_999),
    narrative: z.string().min(1).max(500),
    postings: z.array(economyPostingViewSchema).min(2).max(16)
  })
  .strict();
const economyCoachEmploymentAuthorizationViewSchema = z
  .object({
    schema_version: z.literal(1),
    source_quote_id: boundaryIdSchema.max(128),
    source_revision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    source_state_digest: digestSchema,
    payload_hash: digestSchema,
    amount: economyMoneySchema.positive(),
    purpose: z.literal("coach-employment"),
    valid_through_day: z.number().int().nonnegative().max(65_535),
    program_id: boundaryIdSchema.max(128),
    coach_id: boundaryIdSchema.max(128),
    contract_id: boundaryIdSchema.max(128),
    resource_source: z.literal("institutional"),
    season: z.number().int().min(2020).max(9_999),
    authorization_day: z.number().int().nonnegative().max(65_535),
    contract_start_season: z.number().int().min(2020).max(9_999),
    term_years: z.number().int().positive().max(20),
    annual_salary_quote: economyMoneySchema.positive(),
    buyout_quote: economyMoneySchema.nonnegative(),
    paid_seasons: z.array(z.number().int().min(2020).max(9_999)),
    status: z.enum(["active", "completed", "separated", "departed"]),
    authorization_digest: digestSchema
  })
  .strict();
export const economyViewSchema = z
  .object({
    revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    digest: digestSchema,
    checkpointDigest: digestSchema,
    checkpointSequence: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    currentSeason: z.number().int().min(2020).max(9_999),
    programId: boundaryIdSchema.max(128),
    cash: economySourceBalancesSchema,
    liabilities: economySourceBalancesSchema,
    budgets: z.array(economySeasonBudgetViewSchema).min(1).max(8),
    capCharges: z.array(economyCapChargeViewSchema).max(256),
    agreements: z.array(economyAgreementViewSchema).max(256),
    endorsementMarket: economyEndorsementMarketViewSchema,
    coachEmploymentAuthorizations: z
      .array(economyCoachEmploymentAuthorizationViewSchema)
      .max(256)
      .optional(),
    recentLedgerEntries: z.array(economyJournalEntryViewSchema).max(50)
  })
  .strict();
export const economyBuyoutQuoteViewSchema = z
  .object({
    agreement_id: boundaryIdSchema.max(128),
    completed_years: z.number().int().min(0).max(8),
    remaining_guaranteed_value: economyMoneySchema.nonnegative(),
    base_buyout: economyMoneySchema.nonnegative(),
    effective_buyout: economyMoneySchema.nonnegative(),
    clause_explanation: z.string().min(1).max(500)
  })
  .strict();
export const economyCommandResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    status: z.enum(["applied", "loaded", "cancelled"]),
    idempotentReplay: z.boolean(),
    economy: economyViewSchema.optional(),
    quote: economyBuyoutQuoteViewSchema.optional()
  })
  .strict()
  .superRefine((result, context) => {
    if (result.status !== "cancelled" && result.economy === undefined) {
      context.addIssue({
        code: "custom",
        path: ["economy"],
        message: "non-cancelled economy results require an economy view"
      });
    }
  });

const programsRequestIdSchema = boundaryIdSchema
  .max(96)
  .regex(/^[a-z0-9][a-z0-9._:-]*$/);
const programsCheckpointActionSchema = z.enum(["continue", "cancel"]);
const programsMoneySchema = z.number().int().safe();
const programsScoreSchema = z.number().int().min(0).max(1_000);
const programsFacilityCategorySchema = z.enum([
  "training-strength",
  "sports-medicine",
  "development-analytics",
  "recruiting-hospitality",
  "academic-support",
  "arena-atmosphere",
  "scouting-video",
  "marketing-media"
]);
const programsBoosterPurposeSchema = z.enum([
  "recruit",
  "retain-roster",
  "acquisition-buyout",
  "postseason-push",
  "facility-project"
]);
const programsExpectationMetricSchema = z.enum([
  "postseason-round",
  "wins",
  "recruiting-class",
  "retention"
]);
const programsExpectationSchema = z
  .object({
    metric: programsExpectationMetricSchema,
    target: z.number().int().positive().max(1_000),
    promise_weight: programsScoreSchema.positive(),
    explanation: z.string().min(1).max(500)
  })
  .strict();
const programsExpectationInputSchema = z
  .object({
    metric: programsExpectationMetricSchema,
    target: z.number().int().positive().max(1_000),
    promiseWeight: programsScoreSchema.positive(),
    explanation: z.string().min(1).max(500)
  })
  .strict();
const programsResourceQuoteSchema = z
  .object({
    schema_version: z.literal(1),
    source_quote_id: boundaryIdSchema.max(192),
    source_revision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    source_state_digest: digestSchema,
    payload_hash: digestSchema,
    amount: programsMoneySchema,
    purpose: z.string().min(1).max(240),
    valid_through_day: z.number().int().nonnegative().max(65_535)
  })
  .strict();
const programsReputationSchema = z
  .object({
    historical_prestige: programsScoreSchema,
    momentum: z.number().int().min(-1_000).max(1_000),
    donor_confidence: programsScoreSchema,
    institutional_reputation: programsScoreSchema,
    financial_consequence_points: programsScoreSchema
  })
  .strict();
const programsFacilitySchema = z
  .object({
    category: programsFacilityCategorySchema,
    level: z.number().int().min(0).max(10),
    condition: programsScoreSchema,
    annual_operating_cost_quote: programsMoneySchema
  })
  .strict();
const programsProjectHistorySchema = z
  .object({
    sequence: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    day: z.number().int().nonnegative().max(65_535),
    stage: z.enum([
      "planning",
      "fundraising",
      "construction",
      "commissioning",
      "completed",
      "cancelled"
    ]),
    explanation: z.string().min(1).max(1_000)
  })
  .strict();
const programsFacilityProjectSchema = z
  .object({
    schema_version: z.literal(1),
    id: boundaryIdSchema.max(128),
    program_id: boundaryIdSchema.max(128),
    category: programsFacilityCategorySchema,
    from_level: z.number().int().min(0).max(10),
    target_level: z.number().int().min(1).max(10),
    stage: z.enum([
      "planning",
      "fundraising",
      "construction",
      "commissioning",
      "completed",
      "cancelled"
    ]),
    authorization: programsResourceQuoteSchema,
    stage_started_day: z.number().int().nonnegative().max(65_535),
    minimum_stage_days: z.number().int().positive().max(65_535),
    history: z.array(programsProjectHistorySchema).max(128)
  })
  .strict();
const programsFacilityMaintenanceHistorySchema = z
  .object({
    sequence: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    season: z.number().int().min(2020).max(9_999),
    day: z.number().int().nonnegative().max(65_535),
    stage: z.enum(["authorized", "completed"]),
    explanation: z.string().min(1).max(1_000)
  })
  .strict();
const programsFacilityMaintenanceSchema = z
  .object({
    schema_version: z.literal(1),
    id: boundaryIdSchema.max(128),
    action_id: programsRequestIdSchema,
    actor: z.enum(["user", "institution"]),
    program_id: boundaryIdSchema.max(128),
    category: programsFacilityCategorySchema,
    facility_level: z.number().int().min(0).max(10),
    condition_before: programsScoreSchema,
    condition_restored: programsScoreSchema,
    condition_after: programsScoreSchema,
    source_operating_cost_quote: programsMoneySchema.positive(),
    authorization: programsResourceQuoteSchema,
    season: z.number().int().min(2020).max(9_999),
    started_day: z.number().int().nonnegative().max(65_535),
    completed_day: z.number().int().nonnegative().max(65_535),
    history: z.array(programsFacilityMaintenanceHistorySchema).min(2).max(8)
  })
  .strict();
const programsCoachAbilitiesSchema = z
  .object({
    recruiting: z.number().int().min(25).max(99),
    evaluation: z.number().int().min(25).max(99),
    development: z.number().int().min(25).max(99),
    offense: z.number().int().min(25).max(99),
    defense: z.number().int().min(25).max(99),
    game_management: z.number().int().min(25).max(99),
    adaptability: z.number().int().min(25).max(99),
    motivation_culture: z.number().int().min(25).max(99),
    fundraising: z.number().int().min(25).max(99),
    media_management: z.number().int().min(25).max(99)
  })
  .strict();
const programsCoachSchema = z
  .object({
    schema_version: z.literal(1),
    id: boundaryIdSchema.max(128),
    current_program_id: boundaryIdSchema.max(128).nullable(),
    abilities: programsCoachAbilitiesSchema,
    reputation: programsScoreSchema,
    donor_reputation: programsScoreSchema,
    preferred_style: z.string().min(1).max(160),
    preferred_region: z.string().min(1).max(160),
    career_history: z.array(z.unknown()).max(128)
  })
  .strict();
export const programsCoachIdentitySchema = z
  .object({
    coachId: boundaryIdSchema.max(128),
    firstName: z.string().min(1).max(80),
    lastName: z.string().min(1).max(80),
    displayName: z.string().min(3).max(161)
  })
  .strict();
const programsContractSchema = z
  .object({
    schema_version: z.literal(1),
    id: boundaryIdSchema.max(128),
    coach_id: boundaryIdSchema.max(128),
    program_id: boundaryIdSchema.max(128),
    start_season: z.number().int().min(2020).max(9_999),
    term_years: z.number().int().positive().max(20),
    annual_salary_quote: programsMoneySchema,
    buyout_quote: programsMoneySchema,
    baseline_job_security: programsScoreSchema,
    expectations: z.array(programsExpectationSchema).max(32),
    resource_commitments: z.array(programsResourceQuoteSchema).max(32),
    status: z.enum([
      "offered",
      "active",
      "completed",
      "fired",
      "departed",
      "bought-out"
    ])
  })
  .strict();
const programsControlledProgramSchema = z
  .object({
    schema_version: z.literal(1),
    id: boundaryIdSchema.max(128),
    region: z.string().min(1).max(160),
    preferred_style: z.string().min(1).max(160),
    head_coach_id: boundaryIdSchema.max(128).nullable(),
    active_contract_id: boundaryIdSchema.max(128).nullable(),
    reputation: programsReputationSchema,
    facilities: z.record(z.string(), programsFacilitySchema),
    projects: z.record(z.string(), z.unknown()),
    facility_maintenance: z.record(z.string(), z.unknown()).optional(),
    booster_requests: z.record(z.string(), z.unknown()),
    coach_relationships: z.record(z.string(), programsScoreSchema),
    external_resource_quotes: z.array(programsResourceQuoteSchema).max(128),
    season_evaluations: z.record(z.string(), z.unknown()),
    history: z.array(z.unknown()).max(1_024)
  })
  .strict();
const programsJobOfferSchema = z
  .object({
    schema_version: z.literal(1),
    id: boundaryIdSchema.max(128),
    coach_id: boundaryIdSchema.max(128),
    program_id: boundaryIdSchema.max(128),
    contract: programsContractSchema,
    resource_commitment: programsResourceQuoteSchema,
    total_fit: programsScoreSchema,
    interest_probability_basis_points: z.number().int().min(0).max(10_000),
    valid_through_day: z.number().int().nonnegative().max(65_535),
    status: z.enum(["open", "accepted", "declined", "expired"]),
    factors: z.array(z.unknown()).max(64)
  })
  .strict();
export const loadProgramsRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: programsRequestIdSchema
  })
  .strict();
export const submitBoosterRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: programsRequestIdSchema,
    expectedRevision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    expectedDigest: digestSchema,
    expectedOrchestrationRefsHash: digestSchema,
    expectedCheckpointDigest: digestSchema,
    checkpointAction: programsCheckpointActionSchema,
    boosterRequestId: programsRequestIdSchema,
    requestedAmount: programsMoneySchema.positive(),
    purpose: programsBoosterPurposeSchema,
    resolutionDay: z.number().int().nonnegative().max(65_535),
    expectation: programsExpectationInputSchema
  })
  .strict();
export const programsPublicActionSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("advance-facility-project"),
      action_id: programsRequestIdSchema,
      program_id: boundaryIdSchema.max(128),
      project_id: boundaryIdSchema.max(128)
    })
    .strict()
]);
export const applyProgramsActionRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: programsRequestIdSchema,
    expectedRevision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    expectedDigest: digestSchema,
    expectedOrchestrationRefsHash: digestSchema,
    expectedCheckpointDigest: digestSchema,
    checkpointAction: programsCheckpointActionSchema,
    action: programsPublicActionSchema
  })
  .strict()
  .superRefine((request, context) => {
    if (request.requestId !== request.action.action_id) {
      context.addIssue({
        code: "custom",
        path: ["action", "action_id"],
        message: "action_id must match requestId"
      });
    }
  });
export const institutionalPublicActionSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("start-funded-facility-project"),
      authorizationId: programsRequestIdSchema,
      projectId: programsRequestIdSchema,
      programId: boundaryIdSchema.max(128),
      resourceSource: z.enum(["operating", "institutional"]),
      amount: programsMoneySchema.positive(),
      validThroughDay: z.number().int().nonnegative().max(65_535),
      category: programsFacilityCategorySchema,
      targetLevel: z.number().int().min(1).max(10),
      minimumStageDays: z.number().int().positive().max(65_535)
    })
    .strict(),
  z
    .object({
      action: z.literal("maintain-funded-facility"),
      authorizationId: programsRequestIdSchema,
      maintenanceId: programsRequestIdSchema,
      programId: boundaryIdSchema.max(128),
      resourceSource: z.enum(["operating", "institutional"]),
      amount: programsMoneySchema.positive(),
      validThroughDay: z.number().int().nonnegative().max(65_535),
      category: programsFacilityCategorySchema
    })
    .strict(),
  z
    .object({
      action: z.literal("employ-funded-coach"),
      authorizationId: programsRequestIdSchema,
      programId: boundaryIdSchema.max(128),
      coachId: boundaryIdSchema.max(128),
      contractId: boundaryIdSchema.max(128),
      resourceSource: z.literal("institutional"),
      termYears: z.number().int().positive().max(20),
      annualSalary: programsMoneySchema.positive(),
      buyout: programsMoneySchema.nonnegative(),
      baselineJobSecurity: programsScoreSchema,
      validThroughDay: z.number().int().nonnegative().max(65_535)
    })
    .strict(),
  z
    .object({
      action: z.literal("pay-coach-contract-season"),
      paymentEventId: programsRequestIdSchema,
      employmentAuthorizationId: programsRequestIdSchema,
      programId: boundaryIdSchema.max(128),
      coachId: boundaryIdSchema.max(128),
      contractId: boundaryIdSchema.max(128),
      season: z.number().int().min(2020).max(9_999),
      paymentDay: z.number().int().nonnegative().max(65_535)
    })
    .strict(),
  z
    .object({
      action: z.literal("fire-coach-with-settlement"),
      settlementAuthorizationId: programsRequestIdSchema,
      settlementEventId: programsRequestIdSchema,
      employmentAuthorizationId: programsRequestIdSchema,
      programId: boundaryIdSchema.max(128),
      reason: z.string().trim().min(1).max(500),
      settlementDay: z.number().int().nonnegative().max(65_535),
      validThroughDay: z.number().int().nonnegative().max(65_535)
    })
    .strict(),
  z
    .object({
      action: z.literal("accept-funded-job-offer"),
      authorizationId: programsRequestIdSchema,
      departureAuthorizationId: programsRequestIdSchema,
      offerId: boundaryIdSchema.max(128),
      destinationProgramId: boundaryIdSchema.max(128)
    })
    .strict()
]);
export const applyInstitutionalActionRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: programsRequestIdSchema,
    expectedProgramsRevision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    expectedProgramsDigest: digestSchema,
    expectedProgramsOrchestrationRefsHash: digestSchema,
    expectedEconomyRevision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    expectedEconomyDigest: digestSchema,
    expectedCheckpointDigest: digestSchema,
    checkpointAction: programsCheckpointActionSchema,
    action: institutionalPublicActionSchema
  })
  .strict();
export const programsViewSchema = z
  .object({
    revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    digest: digestSchema,
    orchestrationRefsHash: digestSchema,
    checkpointDigest: digestSchema,
    checkpointSequence: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    season: z.number().int().min(2020).max(9_999),
    day: z.number().int().nonnegative().max(65_535),
    mode: z.enum(["program", "coach-career"]),
    controlledProgram: programsControlledProgramSchema,
    controlledCoach: programsCoachSchema.nullable(),
    controlledContract: programsContractSchema.nullable(),
    currentJobSecurity: programsScoreSchema.nullable(),
    relevantJobOffers: z.array(programsJobOfferSchema).max(128),
    eligibleCoaches: z.array(programsCoachSchema).max(365).optional(),
    coachIdentities: z
      .record(boundaryIdSchema.max(128), programsCoachIdentitySchema)
      .optional()
  })
  .strict();
export const programsActionResultSchema = z
  .object({ result: z.literal("applied") })
  .strict();
const coachEmploymentAuthorizationSchema = z
  .object({
    schema_version: z.literal(1),
    source_quote_id: programsRequestIdSchema,
    source_revision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    source_state_digest: digestSchema,
    payload_hash: digestSchema,
    amount: programsMoneySchema.positive(),
    purpose: z.literal("coach-employment"),
    valid_through_day: z.number().int().nonnegative().max(65_535),
    program_id: boundaryIdSchema.max(128),
    coach_id: boundaryIdSchema.max(128),
    contract_id: boundaryIdSchema.max(128),
    resource_source: z.literal("institutional"),
    season: z.number().int().min(2020).max(9_999),
    authorization_day: z.number().int().nonnegative().max(65_535),
    contract_start_season: z.number().int().min(2020).max(9_999),
    term_years: z.number().int().positive().max(20),
    annual_salary_quote: programsMoneySchema.positive(),
    buyout_quote: programsMoneySchema.nonnegative(),
    paid_seasons: z.array(z.number().int().min(2020).max(9_999)),
    status: z.enum(["active", "completed", "separated", "departed"]),
    authorization_digest: digestSchema
  })
  .strict();
const coachEmploymentPaymentSchema = z
  .object({
    schema_version: z.literal(1),
    payment_event_id: programsRequestIdSchema,
    employment_source_quote_id: programsRequestIdSchema,
    source_revision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    source_state_digest: digestSchema,
    program_id: boundaryIdSchema.max(128),
    coach_id: boundaryIdSchema.max(128),
    contract_id: boundaryIdSchema.max(128),
    resource_source: z.literal("institutional"),
    season: z.number().int().min(2020).max(9_999),
    payment_day: z.number().int().nonnegative().max(65_535),
    amount: programsMoneySchema.positive(),
    contract_completed: z.boolean(),
    payment_digest: digestSchema
  })
  .strict();
const coachSeparationSettlementSchema = z
  .object({
    schema_version: z.literal(1),
    source_quote_id: programsRequestIdSchema,
    source_revision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    source_state_digest: digestSchema,
    payload_hash: digestSchema,
    amount: programsMoneySchema.positive(),
    purpose: z.literal("coach-separation-buyout"),
    valid_through_day: z.number().int().nonnegative().max(65_535),
    settlement_event_id: programsRequestIdSchema,
    employment_source_quote_id: programsRequestIdSchema,
    program_id: boundaryIdSchema.max(128),
    coach_id: boundaryIdSchema.max(128),
    contract_id: boundaryIdSchema.max(128),
    resource_source: z.literal("institutional"),
    season: z.number().int().min(2020).max(9_999),
    settlement_day: z.number().int().nonnegative().max(65_535),
    contract_start_season: z.number().int().min(2020).max(9_999),
    term_years: z.number().int().positive().max(20),
    annual_salary_quote: programsMoneySchema.positive(),
    buyout_quote: programsMoneySchema.positive(),
    settlement_digest: digestSchema
  })
  .strict();
export const institutionalActionResultSchema = z.discriminatedUnion("result", [
  z
    .object({
      result: z.literal("facility-project"),
      project: programsFacilityProjectSchema
    })
    .strict(),
  z
    .object({
      result: z.literal("facility-maintenance"),
      maintenance: programsFacilityMaintenanceSchema
    })
    .strict(),
  z
    .object({
      result: z.literal("coach-employment"),
      contract: programsContractSchema,
      authorization: coachEmploymentAuthorizationSchema
    })
    .strict(),
  z
    .object({
      result: z.literal("coach-payment"),
      payment: coachEmploymentPaymentSchema
    })
    .strict(),
  z
    .object({
      result: z.literal("coach-separation"),
      settlement: coachSeparationSettlementSchema
    })
    .strict(),
  z
    .object({
      result: z.literal("coach-career-move"),
      offer_id: boundaryIdSchema.max(128),
      contract: programsContractSchema,
      authorization: coachEmploymentAuthorizationSchema
    })
    .strict()
]);
const programsEconomyAuthorityViewSchema = z
  .object({
    revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    digest: digestSchema,
    checkpointDigest: digestSchema,
    checkpointSequence: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER)
  })
  .strict();
export const programsCommandResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: programsRequestIdSchema,
    status: z.enum(["applied", "loaded", "cancelled"]),
    idempotentReplay: z.boolean(),
    programs: programsViewSchema.optional(),
    actionResult: programsActionResultSchema.optional(),
    institutionalResult: institutionalActionResultSchema.optional(),
    economy: programsEconomyAuthorityViewSchema.optional()
  })
  .strict()
  .superRefine((result, context) => {
    if (result.programs === undefined) {
      context.addIssue({
        code: "custom",
        path: ["programs"],
        message: "Programs results require a Programs view"
      });
    }
    if (result.status !== "applied" && result.idempotentReplay) {
      context.addIssue({
        code: "custom",
        path: ["idempotentReplay"],
        message: "Only applied Programs mutations can be idempotent replays"
      });
    }
    if (
      result.institutionalResult !== undefined &&
      result.economy === undefined
    ) {
      context.addIssue({
        code: "custom",
        path: ["economy"],
        message: "Institutional mutations require the committed Economy witness"
      });
    }
    if (
      result.status === "cancelled" &&
      result.institutionalResult !== undefined
    ) {
      context.addIssue({
        code: "custom",
        path: ["institutionalResult"],
        message:
          "Cancelled institutional actions cannot return a committed result"
      });
    }
  });

export const gameExperienceModeSchema = z.enum([
  "instant",
  "watch",
  "liveCoach"
]);
export const liveGameSessionStatusSchema = z.enum([
  "ready",
  "awaitingCommand",
  "complete",
  "cancelled"
]);
export const pacePreferenceSchema = z.enum(["deliberate", "balanced", "fast"]);
export const offensiveSystemSchema = z.enum([
  "balanced",
  "motion",
  "fiveOut",
  "fourOutOneIn",
  "pickAndRollHeavy",
  "postFocused",
  "transitionHeavy",
  "princetonStyle",
  "isolationHeavy",
  "driveAndKick"
]);
export const defensiveSystemSchema = z.enum([
  "standardMan",
  "switchHeavyMan",
  "dropCoverage",
  "aggressiveHedge",
  "packLine",
  "twoThreeZone",
  "threeTwoZone",
  "oneThreeOneZone",
  "matchupZone",
  "fullCourtPressure"
]);

export const liveGameCheckpointSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("afterPossession"),
      possessionId: z.number().int().positive().max(1_000)
    })
    .strict(),
  z
    .object({
      kind: z.literal("periodBreak"),
      completedPeriod: z.number().int().positive().max(20)
    })
    .strict()
]);

export const liveTacticalCommandSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("substitute"),
      playerOutId: boundaryIdSchema.max(64),
      playerInId: boundaryIdSchema.max(64)
    })
    .strict()
    .refine((command) => command.playerOutId !== command.playerInId, {
      message: "Substitution players must differ",
      path: ["playerInId"]
    }),
  z
    .object({
      kind: z.literal("setTempo"),
      pace: pacePreferenceSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("setOffensiveSystem"),
      offense: offensiveSystemSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("setOffensiveFocus"),
      threePointEmphasis: z.number().int().min(0).max(100),
      rimPressure: z.number().int().min(0).max(100)
    })
    .strict(),
  z
    .object({
      kind: z.literal("setDefensiveCoverage"),
      defense: defensiveSystemSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("setDefensivePressure"),
      pressure: z.number().int().min(0).max(100)
    })
    .strict()
]);

export const startLiveGameSessionRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    programId: boundaryIdSchema.max(64),
    gameId: boundaryIdSchema.max(128),
    mode: gameExperienceModeSchema
  })
  .strict();

export const resumeLiveGameSessionRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    sessionId: boundaryIdSchema.max(128),
    expectedSnapshotDigest: digestSchema
  })
  .strict();

export const loadGamePlanRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    programId: boundaryIdSchema.max(64),
    gameId: boundaryIdSchema.max(128).optional()
  })
  .strict();

export const saveGamePlanRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    programId: boundaryIdSchema.max(64),
    seasonId: boundaryIdSchema.max(64),
    gameId: boundaryIdSchema.max(128).optional(),
    operation: z.enum(["save", "clear"]).optional(),
    disposition: z.enum(["apply", "cancel"]).optional(),
    expectedRevision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    strategy: z
      .object({
        pace: pacePreferenceSchema,
        offense: offensiveSystemSchema,
        defense: defensiveSystemSchema,
        threePointEmphasis: z.number().int().min(0).max(100),
        rimPressure: z.number().int().min(0).max(100),
        defensivePressure: z.number().int().min(0).max(100)
      })
      .strict()
      .optional()
  })
  .strict()
  .superRefine((request, context) => {
    const operation = request.operation ?? "save";
    if (
      (operation === "save" &&
        (request.strategy === undefined ||
          request.disposition !== undefined)) ||
      (operation === "clear" &&
        (request.gameId === undefined ||
          request.strategy !== undefined ||
          request.disposition === undefined))
    ) {
      context.addIssue({
        code: "custom",
        path: ["operation"],
        message:
          "Save requires strategy; clear requires a game and apply/cancel disposition"
      });
    }
  });

const developmentScoreSchema = z.number().int().min(0).max(1_000);
const developmentRatingSchema = z.number().int().min(1).max(100);
const developmentCheckpointActionSchema = z.enum(["continue", "cancel"]);

export const developmentSkillFocusSchema = z.enum([
  "finishing",
  "midrange",
  "threePoint",
  "ballHandling",
  "passing",
  "perimeterDefense",
  "interiorDefense",
  "offensiveRebounding",
  "defensiveRebounding",
  "athleticism",
  "strength",
  "stamina",
  "basketballIq"
]);
export const developmentTendencyFocusSchema = z.enum([
  "moreThreePointAttempts",
  "fewerThreePointAttempts",
  "morePassing",
  "lessMidrange",
  "moreRimPressure",
  "lessDefensiveAggression",
  "moreTransition"
]);
export const developmentTrainingPlanSchema = z
  .object({
    skillFocus: developmentSkillFocusSchema.nullable(),
    tendencyFocus: developmentTendencyFocusSchema.nullable(),
    intensity: developmentScoreSchema,
    conditioningEmphasis: developmentScoreSchema,
    recoveryEmphasis: developmentScoreSchema
  })
  .strict();

export const developmentRequestIdSchema = boundaryIdSchema
  .max(96)
  .regex(/^[a-z0-9][a-z0-9_-]*$/);

export const initializeDevelopmentRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: developmentRequestIdSchema,
    programId: boundaryIdSchema.max(64),
    expectedCheckpointDigest: digestSchema,
    checkpointAction: developmentCheckpointActionSchema
  })
  .strict();
export const loadDevelopmentRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: developmentRequestIdSchema
  })
  .strict();
export const developmentMutationBaseSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: developmentRequestIdSchema,
    expectedRevision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    expectedDigest: digestSchema,
    expectedCheckpointDigest: digestSchema,
    checkpointAction: developmentCheckpointActionSchema
  })
  .strict();
export const setDevelopmentTrainingPlanRequestSchema = z
  .object({
    base: developmentMutationBaseSchema,
    playerId: boundaryIdSchema.max(64),
    plan: developmentTrainingPlanSchema
  })
  .strict();
export const runDevelopmentCheckpointRequestSchema = z
  .object({
    base: developmentMutationBaseSchema,
    playerId: boundaryIdSchema.max(64),
    checkpointId: boundaryIdSchema.max(96),
    days: z.number().int().min(1).max(366),
    coachDevelopment: developmentRatingSchema,
    practiceQuality: developmentScoreSchema,
    facilityQuality: developmentScoreSchema,
    gameExperience: developmentScoreSchema
  })
  .strict();
export const recordDevelopmentSharedFloorRequestSchema = z
  .object({
    base: developmentMutationBaseSchema,
    firstPlayerId: boundaryIdSchema.max(64),
    secondPlayerId: boundaryIdSchema.max(64),
    sharedPossessions: z.number().int().nonnegative().max(1_000_000),
    sharedPractices: z.number().int().nonnegative().max(10_000),
    sharedSeasons: z.number().int().nonnegative().max(8)
  })
  .strict()
  .refine((request) => request.firstPlayerId !== request.secondPlayerId, {
    path: ["secondPlayerId"],
    message: "Shared-floor players must differ"
  });
const developmentExplanationSchema = z
  .object({
    code: z.string().min(1).max(80),
    impact: z.number().int().min(-1_000).max(1_000),
    summary: z.string().min(1).max(240)
  })
  .strict();
export const runDevelopmentPeopleCheckpointRequestSchema = z
  .object({
    base: developmentMutationBaseSchema,
    playerId: boundaryIdSchema.max(64),
    checkpointId: boundaryIdSchema.max(96),
    teamSuccess: developmentScoreSchema,
    individualPerformance: developmentScoreSchema,
    recentRole: developmentScoreSchema,
    relationshipEvents: z.array(developmentExplanationSchema).max(24),
    leadershipTension: developmentScoreSchema
  })
  .strict();
export const runDevelopmentRecoveryCheckpointRequestSchema = z
  .object({
    base: developmentMutationBaseSchema,
    playerId: boundaryIdSchema.max(64),
    checkpointId: boundaryIdSchema.max(96),
    days: z.number().int().min(1).max(366),
    minutesLoad: developmentScoreSchema,
    travelLoad: developmentScoreSchema,
    recoveryEmphasis: developmentScoreSchema,
    sportsMedicine: developmentScoreSchema,
    academicLoad: developmentScoreSchema,
    academicSupport: developmentScoreSchema,
    teamCulture: developmentScoreSchema
  })
  .strict();

const developmentAttributesSchema = z
  .object({
    finishing: developmentRatingSchema,
    midrange: developmentRatingSchema,
    threePoint: developmentRatingSchema,
    freeThrow: developmentRatingSchema,
    ballHandling: developmentRatingSchema,
    passing: developmentRatingSchema,
    perimeterDefense: developmentRatingSchema,
    interiorDefense: developmentRatingSchema,
    offensiveRebounding: developmentRatingSchema,
    defensiveRebounding: developmentRatingSchema,
    speed: developmentRatingSchema,
    strength: developmentRatingSchema,
    athleticism: developmentRatingSchema,
    stamina: developmentRatingSchema,
    basketballIq: developmentRatingSchema
  })
  .strict();
const developmentTendenciesSchema = z
  .object({
    usage: z.number().int().min(0).max(100),
    passVersusShoot: z.number().int().min(0).max(100),
    rimFrequency: z.number().int().min(0).max(100),
    midrangeFrequency: z.number().int().min(0).max(100),
    threePointFrequency: z.number().int().min(0).max(100),
    catchAndShoot: z.number().int().min(0).max(100),
    pullUp: z.number().int().min(0).max(100),
    driveFrequency: z.number().int().min(0).max(100),
    postUpFrequency: z.number().int().min(0).max(100),
    pickAndRollHandler: z.number().int().min(0).max(100),
    pickAndRollScreener: z.number().int().min(0).max(100),
    isolationFrequency: z.number().int().min(0).max(100),
    offBallMovement: z.number().int().min(0).max(100),
    transitionAggression: z.number().int().min(0).max(100),
    offensiveReboundAggression: z.number().int().min(0).max(100),
    onBallPressure: z.number().int().min(0).max(100),
    helpAggression: z.number().int().min(0).max(100),
    stealAttempts: z.number().int().min(0).max(100),
    blockAttempts: z.number().int().min(0).max(100),
    foulAggression: z.number().int().min(0).max(100),
    reboundingCommitment: z.number().int().min(0).max(100),
    switchingComfort: z.number().int().min(0).max(100)
  })
  .strict();
const developmentAvailabilitySchema = z
  .object({
    shortTermFatigue: developmentScoreSchema,
    longTermWorkload: developmentScoreSchema,
    injury: z
      .object({
        bodyArea: z.string().min(1).max(80),
        severity: z.number().int().min(0).max(100),
        daysRemaining: z.number().int().nonnegative().max(2_000),
        medicalConfidence: developmentScoreSchema,
        recurrenceRisk: developmentScoreSchema,
        playingThrough: z.boolean()
      })
      .strict()
      .nullable(),
    available: z.boolean()
  })
  .strict();
const developmentAcademicsSchema = z
  .object({
    standing: developmentScoreSchema,
    supportLevel: developmentScoreSchema,
    eligibilityRisk: developmentScoreSchema,
    eligible: z.boolean()
  })
  .strict();
const developmentDisciplineSchema = z
  .object({
    conduct: developmentScoreSchema,
    incidentRisk: developmentScoreSchema,
    activeSuspensionGames: z.number().int().nonnegative().max(100),
    incidentCount: z.number().int().nonnegative().max(10_000)
  })
  .strict();
const developmentDecisionSchema = z
  .object({
    decisionId: boundaryIdSchema.max(128),
    playerId: boundaryIdSchema.max(64),
    kind: z.enum([
      "rolePromiseAtRisk",
      "transferWarning",
      "leadershipDispute",
      "academicEligibility",
      "disciplineResponse",
      "injuryReturn"
    ]),
    urgency: developmentScoreSchema,
    causes: z.array(developmentExplanationSchema).max(24),
    availableActions: z.array(z.string().min(1).max(160)).max(16)
  })
  .strict();
const developmentDeltaSchema = z
  .object({
    field: z.string().min(1).max(80),
    before: z.number().int().min(0).max(100),
    after: z.number().int().min(0).max(100),
    reason: z.string().min(1).max(240)
  })
  .strict();
const developmentPlayerViewSchema = z
  .object({
    playerId: boundaryIdSchema.max(64),
    firstName: z.string().min(1).max(80),
    lastName: z.string().min(1).max(80),
    classYear: z.enum([
      "freshman",
      "sophomore",
      "junior",
      "senior",
      "graduate"
    ]),
    primaryPosition: positionSchema,
    overall: z.number().int().min(1).max(100),
    attributes: developmentAttributesSchema,
    tendencies: developmentTendenciesSchema,
    archetype: z.enum([
      "floorGeneral",
      "shotCreatingGuard",
      "movementShooter",
      "threeAndDGuard",
      "slashingWing",
      "threeAndDWing",
      "pointForward",
      "connector",
      "stretchForward",
      "interiorScorer",
      "postHub",
      "rimProtector",
      "mobileDefensiveBig",
      "reboundingBig",
      "energyBig"
    ]),
    personalityArchetype: z.enum([
      "cultureSetter",
      "vocalAlpha",
      "quietLeader",
      "teamFirstVeteran",
      "loyalDeveloper",
      "independentStar",
      "opportunitySeeker",
      "moneyMotivatedProspect",
      "volatileCompetitor",
      "lowMaintenanceRolePlayer",
      "socialConnector",
      "reservedSpecialist"
    ]),
    potentialRange: z.tuple([
      z.number().int().min(1).max(100),
      z.number().int().min(1).max(100)
    ]),
    potentialConfidence: developmentScoreSchema,
    trainingPlan: developmentTrainingPlanSchema,
    morale: developmentScoreSchema,
    coachTrust: developmentScoreSchema,
    roleSatisfaction: developmentScoreSchema,
    portalRisk: developmentScoreSchema,
    availability: developmentAvailabilitySchema,
    academics: developmentAcademicsSchema,
    discipline: developmentDisciplineSchema,
    latestDevelopment: z
      .object({
        deltas: z.array(developmentDeltaSchema).max(32),
        explanations: z.array(developmentExplanationSchema).max(24)
      })
      .strict()
      .nullable(),
    inbox: z.array(developmentDecisionSchema).max(32)
  })
  .strict()
  .refine((player) => player.potentialRange[0] <= player.potentialRange[1], {
    path: ["potentialRange"],
    message: "Potential range must be ordered"
  });
export const developmentViewSchema = z
  .object({
    revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    digest: digestSchema,
    checkpointDigest: digestSchema,
    checkpointSequence: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    seasonId: boundaryIdSchema.max(64),
    programId: boundaryIdSchema.max(64),
    team: z
      .object({
        averageOverall: z.number().int().min(1).max(100),
        averageMorale: developmentScoreSchema,
        averageCoachTrust: developmentScoreSchema,
        trackedPairCount: z.number().int().nonnegative().max(1_024),
        sharedFloor: z
          .array(
            z
              .object({
                first: boundaryIdSchema.max(64),
                second: boundaryIdSchema.max(64),
                possessions: z.number().int().nonnegative().max(4_294_967_295),
                practices: z.number().int().nonnegative().max(65_535)
              })
              .strict()
          )
          .max(1_024)
          .optional(),
        averagePairFamiliarity: developmentScoreSchema.nullable(),
        actionableDecisionCount: z.number().int().nonnegative().max(1_024),
        leadershipStatus: z.enum([
          "leadership-gap",
          "single-leader",
          "balanced",
          "multiple-voices"
        ])
      })
      .strict(),
    players: z.array(developmentPlayerViewSchema).min(1).max(32)
  })
  .strict();
export const developmentCommandResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: developmentRequestIdSchema,
    status: z.enum(["applied", "loaded", "cancelled"]),
    idempotentReplay: z.boolean(),
    development: developmentViewSchema.optional()
  })
  .strict()
  .superRefine((result, context) => {
    if (result.status !== "cancelled" && result.development === undefined) {
      context.addIssue({
        code: "custom",
        path: ["development"],
        message: `${result.status} results require a development view`
      });
    }
    if (result.status !== "applied" && result.idempotentReplay) {
      context.addIssue({
        code: "custom",
        path: ["idempotentReplay"],
        message: "Only an applied mutation can be an idempotent replay"
      });
    }
  });

const careersCheckpointActionSchema = z.enum(["continue", "cancel"]);
export const careersRequestIdSchema = boundaryIdSchema
  .max(96)
  .regex(/^[a-z0-9][a-z0-9_-]*$/);
export const initializeCareersRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: careersRequestIdSchema,
    programId: boundaryIdSchema.max(64),
    authorityMode: z.enum(["program", "coach-career"]),
    expectedCheckpointDigest: digestSchema,
    checkpointAction: careersCheckpointActionSchema
  })
  .strict();
export const loadCareersRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: careersRequestIdSchema,
    playerId: boundaryIdSchema.max(64).optional()
  })
  .strict();
export const evaluateTransferRiskRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: careersRequestIdSchema,
    playerId: boundaryIdSchema.max(64)
  })
  .strict();
export const careersMockDraftActionSchema = z
  .object({
    action: z.literal("update-mock-draft"),
    action_id: careersRequestIdSchema,
    player_id: boundaryIdSchema.max(64),
    evaluation_id: boundaryIdSchema.max(96)
  })
  .strict();
export const careersRetentionKindSchema = z.enum([
  "discuss-role-path",
  "clarify-development-plan",
  "add-coach-change-protection",
  "offer-leadership-role",
  "present-draft-feedback",
  "resolve-conflict"
]);
const careersPlayerActionBaseSchema = z
  .object({
    action_id: careersRequestIdSchema,
    player_id: boundaryIdSchema.max(64)
  })
  .strict();
export const careersPublicActionSchema = z.discriminatedUnion("action", [
  careersMockDraftActionSchema,
  careersPlayerActionBaseSchema.extend({
    action: z.literal("apply-retention"),
    kind: careersRetentionKindSchema,
    quality: z.number().int().min(0).max(1_000),
    attention_cost: z.number().int().min(1).max(1_000)
  }),
  careersPlayerActionBaseSchema.extend({
    action: z.literal("resolve-portal-choice")
  }),
  careersPlayerActionBaseSchema.extend({
    action: z.literal("enter-portal"),
    intent: z.enum(["explore-with-return-possible", "intends-to-leave"])
  }),
  careersPlayerActionBaseSchema.extend({
    action: z.literal("return-to-original-program")
  }),
  careersPlayerActionBaseSchema.extend({
    action: z.literal("publish-portal-offer")
  }),
  careersPlayerActionBaseSchema.extend({
    action: z.literal("accept-portal-offer"),
    offer_id: boundaryIdSchema.max(128)
  }),
  careersPlayerActionBaseSchema.extend({
    action: z.literal("declare-for-draft"),
    preserve_eligibility: z.boolean()
  }),
  careersPlayerActionBaseSchema.extend({
    action: z.literal("withdraw-from-draft")
  }),
  careersPlayerActionBaseSchema.extend({
    action: z.literal("finalize-draft-declaration")
  })
]);
export const applyCareersActionRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: careersRequestIdSchema,
    expectedRevision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    expectedPlayerRevision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    checkpointAction: careersCheckpointActionSchema,
    action: careersPublicActionSchema
  })
  .strict()
  .refine((request) => request.requestId === request.action.action_id, {
    path: ["action", "action_id"],
    message: "Careers action ID must match request ID"
  });
const careersIndexSchema = z
  .object({
    schemaVersion: z.number().int().positive(),
    simulationVersion: z.string().min(1).max(96),
    revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    day: z.number().int().nonnegative().max(2_000),
    calendar: z
      .object({
        portal_open_day: z.number().int().nonnegative().max(2_000),
        portal_close_day: z.number().int().nonnegative().max(2_000),
        portal_commitment_deadline: z.number().int().nonnegative().max(2_000),
        enrollment_deadline: z.number().int().nonnegative().max(2_000),
        draft_declaration_deadline: z.number().int().nonnegative().max(2_000),
        draft_withdrawal_deadline: z.number().int().nonnegative().max(2_000),
        draft_day: z.number().int().nonnegative().max(2_000)
      })
      .strict(),
    controlledProgramId: boundaryIdSchema.max(64),
    authorityMode: z.enum(["program", "coach-career"]),
    playerCount: z.number().int().nonnegative().max(10_000),
    programCount: z.number().int().nonnegative().max(1_000),
    completedArchiveCount: z.number().int().nonnegative().max(128).optional(),
    completedArchiveRootDigest: digestSchema.optional()
  })
  .strict()
  .refine(
    (index) =>
      (index.completedArchiveCount === undefined) ===
      (index.completedArchiveRootDigest === undefined),
    {
      message:
        "Careers completed archive count and root digest must be supplied together"
    }
  );
const careersEligibilitySchema = z
  .object({
    remaining_seasons: z.number().int().min(0).max(8),
    academically_eligible: z.boolean(),
    transfer_eligible: z.boolean(),
    draft_test_return_available: z.boolean(),
    college_eligible: z.boolean()
  })
  .strict();
const careersPortalIntentSchema = z.enum([
  "explore-with-return-possible",
  "intends-to-leave"
]);
const careersPortalStateSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("not-in-portal") }).strict(),
  z
    .object({
      state: z.literal("exploring"),
      entered_day: z.number().int().nonnegative().max(2_000),
      return_possible: z.boolean()
    })
    .strict(),
  z
    .object({
      state: z.literal("entered"),
      entered_day: z.number().int().nonnegative().max(2_000),
      intent: careersPortalIntentSchema
    })
    .strict(),
  z
    .object({
      state: z.literal("contactable"),
      entered_day: z.number().int().nonnegative().max(2_000),
      intent: careersPortalIntentSchema
    })
    .strict(),
  z
    .object({
      state: z.literal("committed"),
      program_id: boundaryIdSchema.max(64),
      offer_id: boundaryIdSchema.max(128),
      committed_day: z.number().int().nonnegative().max(2_000),
      return_possible: z.boolean()
    })
    .strict(),
  z
    .object({
      state: z.literal("withdrawn"),
      returned_to_original: z.boolean(),
      program_id: boundaryIdSchema.max(64).nullable(),
      withdrawal_day: z.number().int().nonnegative().max(2_000)
    })
    .strict(),
  z
    .object({
      state: z.literal("enrolled"),
      program_id: boundaryIdSchema.max(64),
      enrollment_day: z.number().int().nonnegative().max(2_000)
    })
    .strict(),
  z
    .object({
      state: z.literal("departed-for-draft"),
      program_id: boundaryIdSchema.max(64),
      draft_day: z.number().int().nonnegative().max(2_000)
    })
    .strict()
]);
const careersPublicExplanationSchema = z
  .object({
    factor: z.string().min(1).max(120),
    explanation: z.string().min(1).max(500)
  })
  .strict();
const careersPortalContactSchema = z
  .object({
    program_id: boundaryIdSchema.max(64),
    contacted_day: z.number().int().nonnegative().max(2_000),
    coach_relationship: z.number().int().min(0).max(1_000),
    role_fit: z.number().int().min(0).max(1_000),
    system_fit: z.number().int().min(0).max(1_000),
    location_fit: z.number().int().min(0).max(1_000),
    winning_outlook: z.number().int().min(0).max(1_000)
  })
  .strict();
const careersFinancialTermsSchema = z
  .object({
    schema_version: z.number().int().positive(),
    source_quote_id: boundaryIdSchema.max(128),
    institutional_guarantee: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    collective_guarantee: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    estimated_endorsement_opportunity: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    required_old_program_buyout: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    term_years: z.number().int().min(1).max(8),
    valid_through_day: z.number().int().nonnegative().max(2_000)
  })
  .strict();
const careersPortalOfferSchema = z
  .object({
    schema_version: z.number().int().positive(),
    id: boundaryIdSchema.max(128),
    program_id: boundaryIdSchema.max(64),
    player_id: boundaryIdSchema.max(64),
    quoted_terms: careersFinancialTermsSchema,
    expected_role: z.string().min(1).max(120),
    role_fit: z.number().int().min(0).max(1_000),
    system_fit: z.number().int().min(0).max(1_000),
    relationship_fit: z.number().int().min(0).max(1_000),
    explanation: z.array(careersPublicExplanationSchema).max(32)
  })
  .strict();
const careersMockDraftSchema = z
  .object({
    evaluation_id: boundaryIdSchema.max(128),
    player_id: boundaryIdSchema.max(64),
    board_estimate: z.number().int().min(0).max(1_000),
    board_low: z.number().int().min(0).max(1_000),
    board_high: z.number().int().min(0).max(1_000),
    draft_probability_basis_points: z.number().int().min(0).max(10_000),
    tier: z.enum([
      "lottery",
      "first-round",
      "second-round",
      "fringe",
      "return-recommended"
    ]),
    confidence: z.number().int().min(0).max(1_000),
    expected_return_value: z.number().int().min(0).max(1_000),
    strengths: z.array(z.string().min(1).max(240)).max(32),
    concerns: z.array(z.string().min(1).max(240)).max(32),
    contributions: z.array(careersPublicExplanationSchema).max(32)
  })
  .strict()
  .refine((evaluation) => evaluation.board_low <= evaluation.board_high, {
    path: ["board_high"],
    message: "Mock-draft board range must be ordered"
  });
const careersDraftStateSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("college-eligible") }).strict(),
  z
    .object({
      state: z.literal("testing"),
      declaration_day: z.number().int().nonnegative().max(2_000),
      preserve_eligibility: z.boolean()
    })
    .strict(),
  z
    .object({
      state: z.literal("declared-final"),
      declaration_day: z.number().int().nonnegative().max(2_000)
    })
    .strict(),
  z
    .object({
      state: z.literal("withdrawn-to-college"),
      withdrawal_day: z.number().int().nonnegative().max(2_000)
    })
    .strict(),
  z
    .object({
      state: z.literal("selected"),
      pick: z.number().int().positive().max(1_000),
      draft_day: z.number().int().nonnegative().max(2_000)
    })
    .strict(),
  z
    .object({
      state: z.literal("undrafted"),
      draft_day: z.number().int().nonnegative().max(2_000)
    })
    .strict()
]);
const careersHistorySchema = z
  .object({
    sequence: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    day: z.number().int().nonnegative().max(2_000),
    player_id: boundaryIdSchema.max(64),
    program_id: boundaryIdSchema.max(64),
    counterparty_program_id: boundaryIdSchema.max(64).nullable(),
    event: z.string().min(1).max(160),
    explanations: z.array(z.string().min(1).max(500)).max(32)
  })
  .strict();
const careersPlayerSchema = z
  .object({
    schema_version: z.number().int().positive(),
    player_revision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER),
    player_id: boundaryIdSchema.max(64),
    original_program_id: boundaryIdSchema.max(64),
    current_program_id: boundaryIdSchema.max(64).nullable(),
    eligibility: careersEligibilitySchema,
    retention_credit: z.number().int().min(0).max(1_000),
    portal_state: careersPortalStateSchema,
    contacts: z.record(boundaryIdSchema.max(64), careersPortalContactSchema),
    offers: z.record(boundaryIdSchema.max(128), careersPortalOfferSchema),
    mock_draft: careersMockDraftSchema.nullable(),
    mock_draft_history: z.array(careersMockDraftSchema).max(128),
    draft_state: careersDraftStateSchema,
    history: z.array(careersHistorySchema).max(512)
  })
  .strict();
export const careersViewSchema = z
  .object({
    index: careersIndexSchema,
    player: careersPlayerSchema.optional(),
    checkpointSequence: z.number().int().nonnegative()
  })
  .strict();
export const redactedTransferRiskSchema = z
  .object({
    displayedEstimate: z.number().int().min(0).max(1_000),
    displayedLow: z.number().int().min(0).max(1_000),
    displayedHigh: z.number().int().min(0).max(1_000),
    informationConfidence: z.number().int().min(0).max(1_000),
    tier: z.enum(["low", "watch", "elevated", "high", "critical"]),
    retentionCredit: z.number().int().min(0).max(1_000),
    contributions: z.array(careersPublicExplanationSchema).max(32)
  })
  .strict();
export const careersCommandResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: careersRequestIdSchema,
    status: z.enum(["applied", "loaded", "evaluated", "cancelled"]),
    idempotentReplay: z.boolean(),
    careers: careersViewSchema.optional(),
    risk: redactedTransferRiskSchema.optional(),
    actionResult: careersMockDraftSchema.optional()
  })
  .strict();

export const advanceLiveGameSessionRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    sessionId: boundaryIdSchema,
    expectedSnapshotDigest: digestSchema,
    checkpointBatches: z.number().int().min(1).max(16)
  })
  .strict();

export const applyLiveGameCommandRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    sessionId: boundaryIdSchema,
    expectedSnapshotDigest: digestSchema,
    commandId: boundaryIdSchema.max(64),
    command: liveTacticalCommandSchema
  })
  .strict();

export const closeLiveGameSessionRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    sessionId: boundaryIdSchema,
    expectedSnapshotDigest: digestSchema.optional(),
    disposition: z.enum(["cancel", "close"])
  })
  .strict();

export const finishLiveGameSessionRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    sessionId: boundaryIdSchema,
    expectedSnapshotDigest: digestSchema
  })
  .strict();

export const getGameAnalyticsRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    gameId: boundaryIdSchema,
    seasonId: boundaryIdSchema.max(64).optional(),
    playByPlayOffset: z.number().int().nonnegative().max(10_000),
    playByPlayLimit: z.number().int().min(1).max(100)
  })
  .strict();

const liveGameIdentitySchema = z
  .object({
    gameId: boundaryIdSchema,
    seasonId: boundaryIdSchema.max(64),
    seasonYear: z.number().int().min(2020).max(9_999),
    day: z.number().int().nonnegative().max(365),
    arenaName: z.string().min(1).max(120),
    home: programViewSchema,
    away: programViewSchema
  })
  .strict();

export const gamePlanStrategySchema = z
  .object({
    pace: pacePreferenceSchema,
    offense: offensiveSystemSchema,
    defense: defensiveSystemSchema,
    threePointEmphasis: z.number().int().min(0).max(100),
    rimPressure: z.number().int().min(0).max(100),
    defensivePressure: z.number().int().min(0).max(100)
  })
  .strict();

export const gamePlanViewSchema = z
  .object({
    seasonId: boundaryIdSchema.max(64),
    seasonYear: z.number().int().min(2020).max(9_999),
    programId: boundaryIdSchema.max(64),
    gameId: boundaryIdSchema.max(128).nullable(),
    revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    persisted: z.boolean(),
    strategySource: z.enum([
      "generated-default",
      "season-default",
      "game-override"
    ]),
    strategy: gamePlanStrategySchema
  })
  .strict()
  .superRefine((plan, context) => {
    if (plan.gameId === null && plan.persisted !== plan.revision > 0) {
      context.addIssue({
        code: "custom",
        path: ["persisted"],
        message:
          "Season game plans require persisted state and revision to agree"
      });
    }
    if (
      plan.strategySource === "game-override" &&
      (plan.gameId === null || !plan.persisted)
    ) {
      context.addIssue({
        code: "custom",
        path: ["strategySource"],
        message: "Game overrides require an exact game and saved revision"
      });
    }
    if (plan.strategySource === "generated-default" && plan.persisted) {
      context.addIssue({
        code: "custom",
        path: ["strategySource"],
        message: "Generated defaults are never persisted"
      });
    }
    if (
      plan.strategySource === "season-default" &&
      ((plan.gameId === null && !plan.persisted) ||
        (plan.gameId !== null && plan.persisted))
    ) {
      context.addIssue({
        code: "custom",
        path: ["strategySource"],
        message:
          "Season defaults are saved at season scope and inherited at game scope"
      });
    }
  });

const liveTeamStateViewSchema = z
  .object({
    programId: boundaryIdSchema.max(64),
    points: z.number().int().nonnegative().max(999),
    possessions: z.number().int().nonnegative().max(1_000),
    currentPeriodFouls: z.number().int().nonnegative().max(100),
    lineup: z.array(boundaryIdSchema.max(64)).length(5),
    strategy: gamePlanStrategySchema
  })
  .strict();

const livePlayerStateViewSchema = z
  .object({
    playerId: boundaryIdSchema.max(64),
    programId: boundaryIdSchema.max(64),
    displayName: z.string().min(1).max(161),
    jerseyNumber: z.string().regex(/^\d{1,2}$/),
    fatigue: z.number().int().min(0).max(100),
    personalFouls: z.number().int().nonnegative().max(20),
    onFloor: z.boolean()
  })
  .strict();

export const liveGameSessionViewSchema = z
  .object({
    sessionId: boundaryIdSchema,
    mode: gameExperienceModeSchema,
    status: liveGameSessionStatusSchema,
    snapshotDigest: digestSchema,
    revealedEventCount: z.number().int().nonnegative().max(20_000),
    checkpoint: liveGameCheckpointSchema.nullish(),
    game: liveGameIdentitySchema,
    controlledProgramId: boundaryIdSchema.max(64),
    period: z.number().int().nonnegative().max(20),
    gameClockSeconds: z.number().int().nonnegative().max(7_200),
    shotClockSeconds: z.number().int().nonnegative().max(60),
    possessionTeamId: boundaryIdSchema.max(64).nullish(),
    home: liveTeamStateViewSchema,
    away: liveTeamStateViewSchema,
    players: z.array(livePlayerStateViewSchema).min(14).max(40),
    commandCount: z.number().int().nonnegative().max(1_000),
    finalGameDigest: digestSchema.nullish(),
    persisted: z.boolean()
  })
  .strict();

export const liveGameEventViewSchema = z
  .object({
    sequence: z.number().int().nonnegative().max(20_000),
    period: z.number().int().positive().max(20),
    gameClockSeconds: z.number().int().nonnegative().max(7_200),
    kind: z.enum([
      "period",
      "possession",
      "action",
      "turnover",
      "foul",
      "freeThrow",
      "shot",
      "rebound",
      "substitution",
      "command",
      "final"
    ]),
    description: z.string().min(1).max(240),
    teamId: boundaryIdSchema.max(64).nullish(),
    playerId: boundaryIdSchema.max(64).nullish(),
    points: z.number().int().min(0).max(3).nullish(),
    made: z.boolean().nullish(),
    xTenths: z.number().int().min(-1_000).max(1_000).nullish(),
    yTenths: z.number().int().min(-1_000).max(1_000).nullish()
  })
  .strict();

const playerGameBoxScoreViewSchema = z
  .object({
    playerId: boundaryIdSchema.max(64),
    displayName: z.string().min(1).max(161),
    minutesSeconds: z.number().int().nonnegative().max(100_000),
    points: z.number().int().nonnegative().max(999),
    fieldGoalsMade: z.number().int().nonnegative().max(500),
    fieldGoalsAttempted: z.number().int().nonnegative().max(500),
    threePointersMade: z.number().int().nonnegative().max(500),
    threePointersAttempted: z.number().int().nonnegative().max(500),
    freeThrowsMade: z.number().int().nonnegative().max(500),
    freeThrowsAttempted: z.number().int().nonnegative().max(500),
    offensiveRebounds: z.number().int().nonnegative().max(500),
    defensiveRebounds: z.number().int().nonnegative().max(500),
    assists: z.number().int().nonnegative().max(500),
    steals: z.number().int().nonnegative().max(100).default(0),
    blocks: z.number().int().nonnegative().max(100).default(0),
    turnovers: z.number().int().nonnegative().max(500),
    personalFouls: z.number().int().nonnegative().max(20),
    finalFatigue: z.number().int().min(0).max(100),
    effectiveFieldGoalPermille: z.number().int().min(0).max(2_000),
    trueShootingPermille: z.number().int().min(0).max(2_000),
    assistTurnoverRatioMilli: z.number().int().nonnegative().max(1_000_000),
    plusMinus: z.number().int().min(-999).max(999)
  })
  .strict();

const teamGameAnalyticsViewSchema = z
  .object({
    programId: boundaryIdSchema.max(64),
    points: z.number().int().nonnegative().max(999),
    possessions: z.number().int().nonnegative().max(1_000),
    teamFouls: z.array(z.number().int().nonnegative().max(100)).max(20),
    offensiveRatingMilli: z.number().int().nonnegative().max(1_000_000),
    defensiveRatingMilli: z.number().int().nonnegative().max(1_000_000),
    netRatingMilli: z.number().int().min(-1_000_000).max(1_000_000),
    effectiveFieldGoalPermille: z.number().int().min(0).max(2_000),
    trueShootingPermille: z.number().int().min(0).max(2_000),
    turnoverRatePermille: z.number().int().min(0).max(2_000),
    offensiveReboundRatePermille: z.number().int().min(0).max(2_000),
    freeThrowRatePermille: z.number().int().min(0).max(2_000),
    assistRatePermille: z.number().int().min(0).max(2_000),
    players: z.array(playerGameBoxScoreViewSchema).min(7).max(25)
  })
  .strict();

const shotChartPointViewSchema = z
  .object({
    period: z.number().int().positive().max(20).nullish(),
    gameClockSeconds: z.number().int().nonnegative().max(7_200).nullish(),
    eventSequence: z.number().int().nonnegative().max(20_000),
    possessionId: z.number().int().positive().max(1_000),
    teamId: boundaryIdSchema.max(64),
    playerId: boundaryIdSchema.max(64),
    action: z.string().min(1).max(64),
    zone: z.enum(["rim", "midrange", "threePoint"]),
    xTenths: z.number().int().min(-1_000).max(1_000),
    yTenths: z.number().int().min(-1_000).max(1_000),
    made: z.boolean(),
    points: z.number().int().min(0).max(3),
    lineup: z.array(boundaryIdSchema.max(64)).length(5)
  })
  .strict();

const lineupStatisticsViewSchema = z
  .object({
    teamId: boundaryIdSchema.max(64),
    playerIds: z.array(boundaryIdSchema.max(64)).length(5),
    seconds: z.number().int().nonnegative().max(100_000),
    offensivePossessions: z.number().int().nonnegative().max(1_000),
    defensivePossessions: z.number().int().nonnegative().max(1_000),
    pointsFor: z.number().int().nonnegative().max(999),
    pointsAgainst: z.number().int().nonnegative().max(999),
    fieldGoalsAttempted: z.number().int().nonnegative().max(500),
    fieldGoalsMade: z.number().int().nonnegative().max(500)
  })
  .strict();

const playByPlayEntryViewSchema = z
  .object({
    eventSequence: z.number().int().nonnegative().max(20_000),
    period: z.number().int().positive().max(20),
    gameClockSeconds: z.number().int().nonnegative().max(7_200),
    description: z.string().min(1).max(240)
  })
  .strict();

export const gameAnalyticsViewSchema = z
  .object({
    game: liveGameIdentitySchema,
    gameDigest: digestSchema,
    packageDigest: digestSchema,
    overtimePeriods: z.number().int().nonnegative().max(12),
    home: teamGameAnalyticsViewSchema,
    away: teamGameAnalyticsViewSchema,
    scoringPlays: z
      .array(
        z
          .object({
            period: z.number().int().positive().max(20),
            gameClockSeconds: z.number().int().nonnegative().max(7200),
            teamId: boundaryIdSchema.max(64),
            playerId: boundaryIdSchema.max(64),
            points: z.number().int().positive().max(3)
          })
          .strict()
      )
      .max(1998)
      .optional(),
    shotChart: z.array(shotChartPointViewSchema).max(500),
    lineupStatistics: z.array(lineupStatisticsViewSchema).max(1_000),
    playByPlay: z.array(playByPlayEntryViewSchema).max(100),
    playByPlayOffset: z.number().int().nonnegative().max(10_000),
    playByPlayTotal: z.number().int().nonnegative().max(20_000),
    recap: z
      .object({
        winnerId: boundaryIdSchema.max(64),
        homeScore: z.number().int().nonnegative().max(999),
        awayScore: z.number().int().nonnegative().max(999),
        overtimePeriods: z.number().int().nonnegative().max(12),
        leadChanges: z.number().int().nonnegative().max(1_000),
        largestHomeLead: z.number().int().min(-999).max(999),
        largestAwayLead: z.number().int().min(-999).max(999),
        topScorerId: boundaryIdSchema.max(64),
        topScorerName: z.string().min(1).max(161),
        topScorerPoints: z.number().int().nonnegative().max(999)
      })
      .strict(),
    persistedSeasonRevision: z
      .number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER)
  })
  .strict();

export const startLiveGameSessionResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    session: liveGameSessionViewSchema,
    events: z.array(liveGameEventViewSchema).max(512)
  })
  .strict();

export const loadGamePlanResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    gamePlan: gamePlanViewSchema
  })
  .strict();

export const saveGamePlanResultSchema = loadGamePlanResultSchema;

export const advanceLiveGameSessionResultSchema =
  startLiveGameSessionResultSchema;

export const resumeLiveGameSessionResultSchema =
  startLiveGameSessionResultSchema;

export const applyLiveGameCommandResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    commandId: boundaryIdSchema.max(64),
    session: liveGameSessionViewSchema
  })
  .strict();

export const closeLiveGameSessionResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    sessionId: boundaryIdSchema,
    closed: z.literal(true),
    wasCancelled: z.boolean()
  })
  .strict();

export const finishLiveGameSessionResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    session: liveGameSessionViewSchema,
    analytics: gameAnalyticsViewSchema
  })
  .strict();

export const getGameAnalyticsResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    analytics: gameAnalyticsViewSchema
  })
  .strict();

export const editorPackAuthoritySchema = z
  .object({
    revision: z.number().int().nonnegative(),
    stateDigest: digestSchema,
    historyDigest: digestSchema,
    assetCatalogDigest: digestSchema,
    sourceTopologyDigest: digestSchema,
    currentParentPackId: z.string().regex(/^pck_[a-z0-9]{8,32}$/),
    appliedPackIds: z.array(z.string().regex(/^pck_[a-z0-9]{8,32}$/)).min(1),
    receiptCount: z.number().int().nonnegative(),
    auditDigest: z.union([digestSchema, z.literal("")])
  })
  .strict();

export const editorPackDiagnosticSchema = z
  .object({
    severity: z.enum(["warning", "error"]),
    code: z.string().min(1).max(120),
    message: z.string().min(1).max(2_000),
    entityIds: z.array(z.string().min(1).max(128)).max(10_000)
  })
  .strict();

export const editorPackChangeSchema = z
  .object({
    kind: z.enum([
      "displayIdentity",
      "assetReference",
      "programConferenceMove",
      "programArenaMove",
      "addProgram",
      "removeProgram",
      "addConference",
      "removeConference",
      "addArena",
      "removeArena",
      "addRivalry",
      "removeRivalry"
    ]),
    entityId: z.string().min(1).max(128),
    field: z.string().min(1).max(128),
    before: z.string().max(2_000).nullable(),
    after: z.string().max(2_000).nullable()
  })
  .strict();

export const editorPackManifestSchema = z
  .object({
    schemaVersion: z.number().int().positive(),
    packId: z.string().regex(/^pck_[a-z0-9]{8,32}$/),
    packVersion: z.string().min(1).max(40),
    kind: z.enum(["base", "identity", "override"]),
    layer: z.enum([
      "engineBaseline",
      "defaultUniverse",
      "identityHistory",
      "rosterCoach",
      "userOverride"
    ]),
    compatibleGameVersions: z.array(z.string().min(1).max(40)).max(64),
    parentPackId: z
      .string()
      .regex(/^pck_[a-z0-9]{8,32}$/)
      .nullable(),
    author: z.string().min(1).max(120),
    attribution: z.string().min(1).max(2_000),
    categories: z
      .array(
        z.enum([
          "programs",
          "conferences",
          "arenas",
          "rivalries",
          "identities",
          "logos",
          "history",
          "rosters",
          "coaches",
          "rulesets"
        ])
      )
      .max(10),
    assets: z
      .array(
        z
          .object({
            relativePath: z.string().min(1).max(512),
            contentHash: digestSchema,
            kind: z.enum(["logo", "portrait", "other"])
          })
          .strict()
      )
      .max(10_000),
    declaredContentHash: digestSchema
  })
  .strict();

export const editorPackJsonCompatibilitySchema = z
  .object({
    status: z.enum([
      "supported",
      "futureSchema",
      "legacySchema",
      "invalid",
      "oversized"
    ]),
    declaredSchemaVersion: z.number().int().positive().nullable(),
    supportedSchemaVersion: z.number().int().positive(),
    packId: z.string().min(1).max(128).nullable(),
    payloadBytes: z.number().int().nonnegative(),
    payloadDigest: digestSchema.nullable(),
    diagnostics: z.array(editorPackDiagnosticSchema).min(1).max(100)
  })
  .strict();

export const editorPackPreviewSchema = z
  .object({
    requestId: boundaryIdSchema,
    authority: editorPackAuthoritySchema,
    jsonCompatibility: editorPackJsonCompatibilitySchema,
    manifest: editorPackManifestSchema.nullable(),
    compatibilityStatus: z
      .enum(["compatible", "requiresMigration", "blocked"])
      .nullable(),
    changes: z.array(editorPackChangeSchema).max(250_000),
    diagnostics: z.array(editorPackDiagnosticSchema).min(1).max(200),
    previewDigest: digestSchema.nullable(),
    canApply: z.boolean(),
    canReject: z.boolean()
  })
  .strict();

export const loadEditorPackAuthorityRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema
  })
  .strict();

export const previewEditorPackRequestSchema =
  loadEditorPackAuthorityRequestSchema
    .extend({
      packJson: z.string().min(1).max(MAX_EDITOR_PACK_JSON_BYTES)
    })
    .strict();

export const decideEditorPackRequestSchema = previewEditorPackRequestSchema
  .extend({
    decision: z.enum(["apply", "reject"]),
    expectedRevision: z.number().int().nonnegative(),
    expectedStateDigest: digestSchema,
    expectedHistoryDigest: digestSchema,
    expectedAssetCatalogDigest: digestSchema,
    previewDigest: digestSchema
  })
  .strict();

export const loadEditorPackAuthorityResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    authority: editorPackAuthoritySchema
  })
  .strict();

export const previewEditorPackResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    preview: editorPackPreviewSchema
  })
  .strict()
  .refine((value) => value.requestId === value.preview.requestId, {
    message: "preview requestId must match result requestId",
    path: ["preview", "requestId"]
  });

export const editorPackApplicationSchema = z
  .object({
    schemaVersion: z.number().int().positive(),
    outcome: z.enum(["applied", "alreadyApplied", "rejected"]),
    snapshot: z.unknown(),
    planDigest: digestSchema,
    authoritativeDigest: digestSchema
  })
  .strict();

export const editorPackDecisionSchema = z
  .object({
    requestId: boundaryIdSchema,
    receiptSequence: z.number().int().positive(),
    idempotentReplay: z.boolean(),
    authority: editorPackAuthoritySchema,
    application: editorPackApplicationSchema
  })
  .strict();

export const decideEditorPackResultSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    decision: editorPackDecisionSchema
  })
  .strict()
  .refine((value) => value.requestId === value.decision.requestId, {
    message: "decision requestId must match result requestId",
    path: ["decision", "requestId"]
  });

export const nativeEditorPackOutcomeSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), result: z.unknown() }).strict(),
  z
    .object({
      ok: z.literal(false),
      code: z.enum([
        "not-found",
        "conflict",
        "validation-failed",
        "native-failure"
      ])
    })
    .strict()
]);

export const nativeDynastyOutcomeSchema = z.discriminatedUnion("ok", [
  z
    .object({
      ok: z.literal(true),
      result: z.unknown()
    })
    .strict(),
  z
    .object({
      ok: z.literal(false),
      code: z.enum([
        "not-found",
        "conflict",
        "validation-failed",
        "future-schema",
        "cancelled",
        "native-failure"
      ])
    })
    .strict()
]);

export const nativeRecruitingOutcomeSchema = nativeDynastyOutcomeSchema;
export const nativeEconomyOutcomeSchema = nativeDynastyOutcomeSchema;
export const nativeDevelopmentOutcomeSchema = nativeDynastyOutcomeSchema;
export const nativePlayerStatisticsOutcomeSchema = nativeDynastyOutcomeSchema;
export const nativeProgramsOutcomeSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), result: z.unknown() }).strict(),
  z
    .object({
      ok: z.literal(false),
      code: z.enum([
        "not-found",
        "conflict",
        "validation-failed",
        "atomic-authority-unavailable",
        "future-schema",
        "native-failure"
      ])
    })
    .strict()
]);
export const nativeCareersOutcomeSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), result: z.unknown() }).strict(),
  z
    .object({
      ok: z.literal(false),
      error: z
        .object({
          code: z.enum([
            "not-found",
            "conflict",
            "validation-failed",
            "cancelled",
            "atomic-authority-unavailable",
            "future-schema",
            "native-failure"
          ]),
          message: z.string().min(1).max(240),
          retryable: z.boolean()
        })
        .strict()
    })
    .strict()
]);

export const nativeStorageOutcomeSchema = z.discriminatedUnion("ok", [
  z
    .object({
      ok: z.literal(true),
      result: z.unknown()
    })
    .strict(),
  z
    .object({
      ok: z.literal(false),
      code: z.enum([
        "invalid-request",
        "unsupported-version",
        "future-schema",
        "save-open",
        "restore-blocked",
        "backup-invalid",
        "backup-unavailable",
        "recovery-required",
        "native-failure"
      ])
    })
    .strict()
]);

const databasePathSchema = z
  .string()
  .min(1)
  .max(4_096)
  .refine((path) => !path.includes("\0"), "Database path cannot contain NUL");

export const simulateGameCommandSchema = z
  .object({
    kind: z.literal("simulate-game"),
    contractVersion: z.literal(CONTRACT_VERSION),
    databasePath: databasePathSchema,
    request: simulateGameRequestSchema
  })
  .strict();

export const simulateGameBatchCommandSchema = z
  .object({
    kind: z.literal("simulate-game-batch"),
    contractVersion: z.literal(CONTRACT_VERSION),
    databasePath: databasePathSchema,
    request: simulateGameBatchRequestSchema
  })
  .strict();

function makeDynastyCommandSchema<
  TKind extends string,
  TSchema extends z.ZodType
>(kind: TKind, request: TSchema) {
  return z
    .object({
      kind: z.literal(kind),
      contractVersion: z.literal(CONTRACT_VERSION),
      databasePath: databasePathSchema,
      request
    })
    .strict();
}

export const loadEditorPackAuthorityCommandSchema = makeDynastyCommandSchema(
  "load-editor-pack-authority",
  loadEditorPackAuthorityRequestSchema
);
export const previewEditorPackCommandSchema = makeDynastyCommandSchema(
  "preview-editor-pack",
  previewEditorPackRequestSchema
);
export const decideEditorPackCommandSchema = makeDynastyCommandSchema(
  "decide-editor-pack",
  decideEditorPackRequestSchema
);
export const editorPackCommandSchema = z.discriminatedUnion("kind", [
  loadEditorPackAuthorityCommandSchema,
  previewEditorPackCommandSchema,
  decideEditorPackCommandSchema
]);

export const createDynastyCommandSchema = makeDynastyCommandSchema(
  "create-dynasty",
  createDynastyRequestSchema
);
export const configureDynastyControlCommandSchema = makeDynastyCommandSchema(
  "configure-dynasty-control",
  configureDynastyControlRequestSchema
);
export const loadDynastySummaryCommandSchema = makeDynastyCommandSchema(
  "load-dynasty-summary",
  loadDynastySummaryRequestSchema
);
export const loadWeekDashboardCommandSchema = makeDynastyCommandSchema(
  "load-week-dashboard",
  loadWeekDashboardRequestSchema
);
export const loadLeagueSnapshotCommandSchema = makeDynastyCommandSchema(
  "load-league-snapshot",
  loadLeagueSnapshotRequestSchema
);
export const syncLeagueMemoryCommandSchema = makeDynastyCommandSchema(
  "sync-league-memory",
  syncLeagueMemoryRequestSchema
);
export const loadLeagueMemoryPageCommandSchema = makeDynastyCommandSchema(
  "load-league-memory-page",
  loadLeagueMemoryPageRequestSchema
);
export const setLeagueMemoryReadCommandSchema = makeDynastyCommandSchema(
  "set-league-memory-read",
  setLeagueMemoryReadRequestSchema
);
export const loadPostseasonHistoryCommandSchema = makeDynastyCommandSchema(
  "load-postseason-history",
  loadPostseasonHistoryRequestSchema
);
export const loadPlayerSeasonStatisticsCommandSchema = makeDynastyCommandSchema(
  "load-player-season-statistics",
  loadPlayerSeasonStatisticsRequestSchema
);
export const listProgramsCommandSchema = makeDynastyCommandSchema(
  "list-programs",
  listProgramsRequestSchema
);
export const getProgramRosterCommandSchema = makeDynastyCommandSchema(
  "get-program-roster",
  getProgramRosterRequestSchema
);
export const updateProgramRotationCommandSchema = makeDynastyCommandSchema(
  "update-program-rotation",
  updateProgramRotationRequestSchema
);
export const advanceCalendarCommandSchema = makeDynastyCommandSchema(
  "advance-calendar",
  advanceCalendarRequestSchema
);
export const initializeOrchestrationCommandSchema = makeDynastyCommandSchema(
  "initialize-orchestration",
  initializeOrchestrationRequestSchema
);
export const loadOrchestrationCommandSchema = makeDynastyCommandSchema(
  "load-orchestration",
  loadOrchestrationRequestSchema
);
export const advanceOrchestrationWindowCommandSchema = makeDynastyCommandSchema(
  "advance-orchestration-window",
  advanceOrchestrationWindowRequestSchema
);

export const dynastyCommandSchema = z.discriminatedUnion("kind", [
  createDynastyCommandSchema,
  configureDynastyControlCommandSchema,
  loadDynastySummaryCommandSchema,
  loadWeekDashboardCommandSchema,
  loadLeagueSnapshotCommandSchema,
  syncLeagueMemoryCommandSchema,
  loadLeagueMemoryPageCommandSchema,
  setLeagueMemoryReadCommandSchema,
  loadPostseasonHistoryCommandSchema,
  listProgramsCommandSchema,
  getProgramRosterCommandSchema,
  updateProgramRotationCommandSchema,
  advanceCalendarCommandSchema,
  initializeOrchestrationCommandSchema,
  loadOrchestrationCommandSchema,
  advanceOrchestrationWindowCommandSchema
]);

export const playerStatisticsCommandSchema =
  loadPlayerSeasonStatisticsCommandSchema;

export const initializeRecruitingCommandSchema = makeDynastyCommandSchema(
  "initialize-recruiting",
  initializeRecruitingRequestSchema
);
export const loadRecruitingBoardCommandSchema = makeDynastyCommandSchema(
  "load-recruiting-board",
  loadRecruitingBoardRequestSchema
);
export const addToRecruitingBoardCommandSchema = makeDynastyCommandSchema(
  "add-to-board",
  recruitingProspectMutationRequestSchema
);
export const removeFromRecruitingBoardCommandSchema = makeDynastyCommandSchema(
  "remove-from-board",
  recruitingProspectMutationRequestSchema
);
export const setRecruitingPriorityCommandSchema = makeDynastyCommandSchema(
  "set-board-priority",
  recruitingPriorityRequestSchema
);
export const allocateRecruitingAttentionCommandSchema =
  makeDynastyCommandSchema(
    "allocate-attention",
    recruitingAttentionRequestSchema
  );
export const scoutRecruitingProspectCommandSchema = makeDynastyCommandSchema(
  "scout-prospect",
  recruitingProspectMutationRequestSchema
);
export const scheduleRecruitingVisitCommandSchema = makeDynastyCommandSchema(
  "schedule-visit",
  recruitingScheduleVisitRequestSchema
);
export const completeRecruitingVisitCommandSchema = makeDynastyCommandSchema(
  "complete-visit",
  recruitingCompleteVisitRequestSchema
);
export const advanceRecruitingWeekCommandSchema = makeDynastyCommandSchema(
  "advance-recruiting-week",
  advanceRecruitingWeekRequestSchema
);
export const requestRecruitingOfferCommandSchema = makeDynastyCommandSchema(
  "request-offer",
  recruitingOfferRequestSchema
);
export const commitRecruitingProspectCommandSchema = makeDynastyCommandSchema(
  "commit-prospect",
  recruitingCommitProspectRequestSchema
);
export const signRecruitingProspectCommandSchema = makeDynastyCommandSchema(
  "sign-prospect",
  recruitingProspectMutationRequestSchema
);
export const enrollRecruitingProspectCommandSchema = makeDynastyCommandSchema(
  "enroll-prospect",
  recruitingEnrollProspectRequestSchema
);
export const recruitingCommandSchema = z.discriminatedUnion("kind", [
  initializeRecruitingCommandSchema,
  loadRecruitingBoardCommandSchema,
  addToRecruitingBoardCommandSchema,
  removeFromRecruitingBoardCommandSchema,
  setRecruitingPriorityCommandSchema,
  allocateRecruitingAttentionCommandSchema,
  scoutRecruitingProspectCommandSchema,
  scheduleRecruitingVisitCommandSchema,
  completeRecruitingVisitCommandSchema,
  advanceRecruitingWeekCommandSchema,
  requestRecruitingOfferCommandSchema,
  commitRecruitingProspectCommandSchema,
  signRecruitingProspectCommandSchema,
  enrollRecruitingProspectCommandSchema
]);

export const initializeEconomyCommandSchema = makeDynastyCommandSchema(
  "initialize-economy",
  initializeEconomyRequestSchema
);
export const loadEconomyCommandSchema = makeDynastyCommandSchema(
  "load-economy",
  loadEconomyRequestSchema
);
export const signEconomyAgreementCommandSchema = makeDynastyCommandSchema(
  "sign-agreement",
  economySignAgreementRequestSchema
);
export const payEconomyAgreementCommandSchema = makeDynastyCommandSchema(
  "pay-agreement-year",
  economyPayAgreementRequestSchema
);
export const signEconomyEndorsementCommandSchema = makeDynastyCommandSchema(
  "sign-endorsement",
  economySignEndorsementRequestSchema
);
export const advanceEconomyMarketCommandSchema = makeDynastyCommandSchema(
  "advance-endorsement-market",
  economyAdvanceMarketRequestSchema
);
export const completeEconomyTransferCommandSchema = makeDynastyCommandSchema(
  "complete-transfer",
  economyCompleteTransferRequestSchema
);
export const cutEconomyPlayerCommandSchema = makeDynastyCommandSchema(
  "cut-player",
  economyAgreementMutationRequestSchema
);
export const recordEconomyCoachDepartureCommandSchema =
  makeDynastyCommandSchema(
    "record-coach-departure",
    economyCoachDepartureRequestSchema
  );
export const advanceEconomySeasonCommandSchema = makeDynastyCommandSchema(
  "advance-economy-season",
  economyAdvanceSeasonRequestSchema
);
export const quoteEconomyBuyoutCommandSchema = makeDynastyCommandSchema(
  "quote-buyout",
  economyQuoteBuyoutRequestSchema
);
export const economyCommandSchema = z.discriminatedUnion("kind", [
  initializeEconomyCommandSchema,
  loadEconomyCommandSchema,
  signEconomyAgreementCommandSchema,
  payEconomyAgreementCommandSchema,
  signEconomyEndorsementCommandSchema,
  advanceEconomyMarketCommandSchema,
  completeEconomyTransferCommandSchema,
  cutEconomyPlayerCommandSchema,
  recordEconomyCoachDepartureCommandSchema,
  advanceEconomySeasonCommandSchema,
  quoteEconomyBuyoutCommandSchema
]);

export const loadProgramsCommandSchema = makeDynastyCommandSchema(
  "load-programs",
  loadProgramsRequestSchema
);
export const submitBoosterRequestCommandSchema = makeDynastyCommandSchema(
  "submit-booster-request",
  submitBoosterRequestSchema
);
export const applyProgramsActionCommandSchema = makeDynastyCommandSchema(
  "apply-programs-action",
  applyProgramsActionRequestSchema
);
export const applyInstitutionalActionCommandSchema = makeDynastyCommandSchema(
  "apply-institutional-action",
  applyInstitutionalActionRequestSchema
);
export const programsCommandSchema = z.discriminatedUnion("kind", [
  loadProgramsCommandSchema,
  submitBoosterRequestCommandSchema,
  applyProgramsActionCommandSchema,
  applyInstitutionalActionCommandSchema
]);

export const initializeDevelopmentCommandSchema = makeDynastyCommandSchema(
  "initialize-development",
  initializeDevelopmentRequestSchema
);
export const loadDevelopmentCommandSchema = makeDynastyCommandSchema(
  "load-development",
  loadDevelopmentRequestSchema
);
export const setDevelopmentTrainingPlanCommandSchema = makeDynastyCommandSchema(
  "set-training-plan",
  setDevelopmentTrainingPlanRequestSchema
);
export const runDevelopmentCheckpointCommandSchema = makeDynastyCommandSchema(
  "run-development-checkpoint",
  runDevelopmentCheckpointRequestSchema
);
export const recordDevelopmentSharedFloorCommandSchema =
  makeDynastyCommandSchema(
    "record-shared-floor",
    recordDevelopmentSharedFloorRequestSchema
  );
export const runDevelopmentPeopleCheckpointCommandSchema =
  makeDynastyCommandSchema(
    "run-people-checkpoint",
    runDevelopmentPeopleCheckpointRequestSchema
  );
export const runDevelopmentRecoveryCheckpointCommandSchema =
  makeDynastyCommandSchema(
    "run-recovery-checkpoint",
    runDevelopmentRecoveryCheckpointRequestSchema
  );
export const developmentCommandSchema = z.discriminatedUnion("kind", [
  initializeDevelopmentCommandSchema,
  loadDevelopmentCommandSchema,
  setDevelopmentTrainingPlanCommandSchema,
  runDevelopmentCheckpointCommandSchema,
  recordDevelopmentSharedFloorCommandSchema,
  runDevelopmentPeopleCheckpointCommandSchema,
  runDevelopmentRecoveryCheckpointCommandSchema
]);
export const initializeCareersCommandSchema = makeDynastyCommandSchema(
  "initialize-careers",
  initializeCareersRequestSchema
);
export const loadCareersCommandSchema = makeDynastyCommandSchema(
  "load-careers",
  loadCareersRequestSchema
);
export const evaluateTransferRiskCommandSchema = makeDynastyCommandSchema(
  "evaluate-transfer-risk",
  evaluateTransferRiskRequestSchema
);
export const applyCareersActionCommandSchema = makeDynastyCommandSchema(
  "apply-careers-action",
  applyCareersActionRequestSchema
);
export const careersCommandSchema = z.discriminatedUnion("kind", [
  initializeCareersCommandSchema,
  loadCareersCommandSchema,
  evaluateTransferRiskCommandSchema,
  applyCareersActionCommandSchema
]);

export const startLiveGameSessionCommandSchema = makeDynastyCommandSchema(
  "start-live-game-session",
  startLiveGameSessionRequestSchema
);
export const resumeLiveGameSessionCommandSchema = makeDynastyCommandSchema(
  "resume-live-game-session",
  resumeLiveGameSessionRequestSchema
);
export const loadGamePlanCommandSchema = makeDynastyCommandSchema(
  "load-game-plan",
  loadGamePlanRequestSchema
);
export const saveGamePlanCommandSchema = makeDynastyCommandSchema(
  "save-game-plan",
  saveGamePlanRequestSchema
);
export const advanceLiveGameSessionCommandSchema = makeDynastyCommandSchema(
  "advance-live-game-session",
  advanceLiveGameSessionRequestSchema
);
export const applyLiveGameCommandCommandSchema = makeDynastyCommandSchema(
  "apply-live-game-command",
  applyLiveGameCommandRequestSchema
);
export const closeLiveGameSessionCommandSchema = makeDynastyCommandSchema(
  "close-live-game-session",
  closeLiveGameSessionRequestSchema
);
export const finishLiveGameSessionCommandSchema = makeDynastyCommandSchema(
  "finish-live-game-session",
  finishLiveGameSessionRequestSchema
);
export const getGameAnalyticsCommandSchema = makeDynastyCommandSchema(
  "get-game-analytics",
  getGameAnalyticsRequestSchema
);

export const liveGameCommandSchema = z.discriminatedUnion("kind", [
  loadGamePlanCommandSchema,
  saveGamePlanCommandSchema,
  startLiveGameSessionCommandSchema,
  resumeLiveGameSessionCommandSchema,
  advanceLiveGameSessionCommandSchema,
  applyLiveGameCommandCommandSchema,
  closeLiveGameSessionCommandSchema,
  finishLiveGameSessionCommandSchema,
  getGameAnalyticsCommandSchema
]);

function makeStorageCommandSchema<
  TKind extends string,
  TSchema extends z.ZodType
>(kind: TKind, request: TSchema) {
  return z
    .object({
      kind: z.literal(kind),
      contractVersion: z.literal(CONTRACT_VERSION),
      applicationRoot: databasePathSchema,
      databasePath: databasePathSchema,
      request
    })
    .strict();
}

export const createSaveBackupCommandSchema = makeStorageCommandSchema(
  "create-save-backup",
  createSaveBackupRequestSchema
);
export const listSaveBackupsCommandSchema = makeStorageCommandSchema(
  "list-save-backups",
  listSaveBackupsRequestSchema
);
export const verifySaveBackupCommandSchema = makeStorageCommandSchema(
  "verify-save-backup",
  verifySaveBackupRequestSchema
);
export const previewSaveRestoreCommandSchema = makeStorageCommandSchema(
  "preview-save-restore",
  previewSaveRestoreRequestSchema
);
export const restoreLatestSaveBackupCommandSchema = makeStorageCommandSchema(
  "restore-latest-save-backup",
  restoreLatestSaveBackupRequestSchema
);
export const scanSaveRecoveryCommandSchema = makeStorageCommandSchema(
  "scan-save-recovery",
  scanSaveRecoveryRequestSchema
);

export const storageCommandSchema = z.discriminatedUnion("kind", [
  createSaveBackupCommandSchema,
  listSaveBackupsCommandSchema,
  verifySaveBackupCommandSchema,
  previewSaveRestoreCommandSchema,
  restoreLatestSaveBackupCommandSchema,
  scanSaveRecoveryCommandSchema
]);

export const cancelSimulationRequestSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema
  })
  .strict();

export const cancelSimulationResponseSchema = z
  .object({
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    accepted: z.boolean()
  })
  .strict();

export const cancelSimulationCommandSchema = z
  .object({
    kind: z.literal("cancel"),
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema
  })
  .strict();

export const simulationCommandSchema = z.discriminatedUnion("kind", [
  simulateGameCommandSchema,
  simulateGameBatchCommandSchema,
  cancelSimulationCommandSchema
]);

export const utilityCommandSchema = z.union([
  simulationCommandSchema,
  editorPackCommandSchema,
  dynastyCommandSchema,
  playerStatisticsCommandSchema,
  recruitingCommandSchema,
  economyCommandSchema,
  programsCommandSchema,
  developmentCommandSchema,
  careersCommandSchema,
  liveGameCommandSchema,
  storageCommandSchema
]);

export const boundaryErrorCodeSchema = z.enum([
  "invalid-request",
  "unsupported-version",
  "payload-too-large",
  "duplicate-request",
  "not-found",
  "conflict",
  "validation-failed",
  "atomic-authority-unavailable",
  "future-schema",
  "save-open",
  "restore-blocked",
  "backup-invalid",
  "backup-unavailable",
  "recovery-required",
  "native-failure",
  "protocol-error",
  "cancelled",
  "timeout",
  "utility-exited",
  "disposed",
  "internal-error"
]);

export const boundaryErrorEnvelopeSchema = z
  .object({
    errorVersion: z.literal(BOUNDARY_ERROR_VERSION),
    contractVersion: z.literal(CONTRACT_VERSION),
    requestId: boundaryIdSchema,
    code: boundaryErrorCodeSchema,
    message: z.string().min(1).max(240),
    retryable: z.boolean()
  })
  .strict();

const failedBoundaryResponseSchema = z
  .object({
    ok: z.literal(false),
    error: boundaryErrorEnvelopeSchema
  })
  .strict();

function boundaryIpcResponseSchema<TSchema extends z.ZodType>(
  resultSchema: TSchema
) {
  return z.discriminatedUnion("ok", [
    z
      .object({
        ok: z.literal(true),
        result: resultSchema
      })
      .strict(),
    failedBoundaryResponseSchema
  ]);
}

export const cancelSimulationIpcResponseSchema = z.discriminatedUnion("ok", [
  z
    .object({
      ok: z.literal(true),
      result: cancelSimulationResponseSchema
    })
    .strict(),
  failedBoundaryResponseSchema
]);

export const simulateGameIpcResponseSchema = z.discriminatedUnion("ok", [
  z
    .object({
      ok: z.literal(true),
      result: simulateGameResultSchema
    })
    .strict(),
  failedBoundaryResponseSchema
]);

export const simulateGameBatchIpcResponseSchema = z.discriminatedUnion("ok", [
  z
    .object({
      ok: z.literal(true),
      result: simulateGameBatchResultSchema
    })
    .strict(),
  failedBoundaryResponseSchema
]);

export const loadEditorPackAuthorityIpcResponseSchema =
  boundaryIpcResponseSchema(loadEditorPackAuthorityResultSchema);
export const previewEditorPackIpcResponseSchema = boundaryIpcResponseSchema(
  previewEditorPackResultSchema
);
export const decideEditorPackIpcResponseSchema = boundaryIpcResponseSchema(
  decideEditorPackResultSchema
);

export const createDynastyIpcResponseSchema = boundaryIpcResponseSchema(
  createDynastyResultSchema
);
export const loadDynastySummaryIpcResponseSchema = boundaryIpcResponseSchema(
  loadDynastySummaryResultSchema
);
export const configureDynastyControlIpcResponseSchema =
  boundaryIpcResponseSchema(configureDynastyControlResultSchema);
export const loadWeekDashboardIpcResponseSchema = boundaryIpcResponseSchema(
  loadWeekDashboardResultSchema
);
export const loadLeagueSnapshotIpcResponseSchema = boundaryIpcResponseSchema(
  loadLeagueSnapshotResultSchema
);
export const leagueMemoryCommandIpcResponseSchema = boundaryIpcResponseSchema(
  leagueMemoryCommandResultSchema
);
export const loadLeagueMemoryPageIpcResponseSchema = boundaryIpcResponseSchema(
  loadLeagueMemoryPageResultSchema
);
export const loadPostseasonHistoryIpcResponseSchema = boundaryIpcResponseSchema(
  loadPostseasonHistoryResultSchema
);
export const loadPlayerSeasonStatisticsIpcResponseSchema =
  boundaryIpcResponseSchema(loadPlayerSeasonStatisticsResultSchema);
export const listProgramsIpcResponseSchema = boundaryIpcResponseSchema(
  listProgramsResultSchema
);
export const getProgramRosterIpcResponseSchema = boundaryIpcResponseSchema(
  getProgramRosterResultSchema
);
export const updateProgramRotationIpcResponseSchema = boundaryIpcResponseSchema(
  updateProgramRotationResultSchema
);
export const advanceCalendarIpcResponseSchema = boundaryIpcResponseSchema(
  advanceCalendarResultSchema
);
export const initializeOrchestrationIpcResponseSchema =
  boundaryIpcResponseSchema(initializeOrchestrationResultSchema);
export const loadOrchestrationIpcResponseSchema = boundaryIpcResponseSchema(
  loadOrchestrationResultSchema
);
export const advanceOrchestrationWindowIpcResponseSchema =
  boundaryIpcResponseSchema(advanceOrchestrationWindowResultSchema);
export const recruitingCommandIpcResponseSchema = boundaryIpcResponseSchema(
  recruitingCommandResultSchema
);
export const economyCommandIpcResponseSchema = boundaryIpcResponseSchema(
  economyCommandResultSchema
);
export const programsCommandIpcResponseSchema = boundaryIpcResponseSchema(
  programsCommandResultSchema
);
export const developmentCommandIpcResponseSchema = boundaryIpcResponseSchema(
  developmentCommandResultSchema
);
export const careersCommandIpcResponseSchema = boundaryIpcResponseSchema(
  careersCommandResultSchema
);
export const startLiveGameSessionIpcResponseSchema = boundaryIpcResponseSchema(
  startLiveGameSessionResultSchema
);
export const resumeLiveGameSessionIpcResponseSchema = boundaryIpcResponseSchema(
  resumeLiveGameSessionResultSchema
);
export const loadGamePlanIpcResponseSchema = boundaryIpcResponseSchema(
  loadGamePlanResultSchema
);
export const saveGamePlanIpcResponseSchema = boundaryIpcResponseSchema(
  saveGamePlanResultSchema
);
export const advanceLiveGameSessionIpcResponseSchema =
  boundaryIpcResponseSchema(advanceLiveGameSessionResultSchema);
export const applyLiveGameCommandIpcResponseSchema = boundaryIpcResponseSchema(
  applyLiveGameCommandResultSchema
);
export const closeLiveGameSessionIpcResponseSchema = boundaryIpcResponseSchema(
  closeLiveGameSessionResultSchema
);
export const finishLiveGameSessionIpcResponseSchema = boundaryIpcResponseSchema(
  finishLiveGameSessionResultSchema
);
export const getGameAnalyticsIpcResponseSchema = boundaryIpcResponseSchema(
  getGameAnalyticsResultSchema
);
export const createSaveBackupIpcResponseSchema = boundaryIpcResponseSchema(
  createSaveBackupResultSchema
);
export const listSaveBackupsIpcResponseSchema = boundaryIpcResponseSchema(
  listSaveBackupsResultSchema
);
export const verifySaveBackupIpcResponseSchema = boundaryIpcResponseSchema(
  verifySaveBackupResultSchema
);
export const previewSaveRestoreIpcResponseSchema = boundaryIpcResponseSchema(
  previewSaveRestoreResultSchema
);
export const restoreLatestSaveBackupIpcResponseSchema =
  boundaryIpcResponseSchema(restoreLatestSaveBackupResultSchema);
export const scanSaveRecoveryIpcResponseSchema = boundaryIpcResponseSchema(
  scanSaveRecoveryResultSchema
);

export const simulationEventSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("progress"),
      progress: simulationProgressSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("completed"),
      result: simulateGameResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("batch-completed"),
      result: simulateGameBatchResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("cancelled"),
      contractVersion: z.literal(CONTRACT_VERSION),
      requestId: boundaryIdSchema,
      completed: z.number().int().nonnegative(),
      total: z.number().int().positive().max(MAX_SIMULATION_BATCH_GAMES)
    })
    .strict()
    .refine((event) => event.completed <= event.total, {
      message: "completed cannot exceed total",
      path: ["completed"]
    }),
  z
    .object({
      kind: z.literal("failed"),
      contractVersion: z.literal(CONTRACT_VERSION),
      requestId: boundaryIdSchema,
      error: boundaryErrorEnvelopeSchema
    })
    .strict()
    .refine((event) => event.requestId === event.error.requestId, {
      message: "error envelope requestId must match event requestId",
      path: ["error", "requestId"]
    })
]);

export const dynastyEventSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("dynasty-created"),
      result: createDynastyResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("dynasty-control-configured"),
      result: configureDynastyControlResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("dynasty-summary-loaded"),
      result: loadDynastySummaryResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("week-dashboard-loaded"),
      result: loadWeekDashboardResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("league-snapshot-loaded"),
      result: loadLeagueSnapshotResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("league-memory-updated"),
      result: leagueMemoryCommandResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("league-memory-page-loaded"),
      result: loadLeagueMemoryPageResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("postseason-history-loaded"),
      result: loadPostseasonHistoryResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("programs-listed"),
      result: listProgramsResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("program-roster-loaded"),
      result: getProgramRosterResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("program-rotation-updated"),
      result: updateProgramRotationResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("calendar-advanced"),
      result: advanceCalendarResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("orchestration-initialized"),
      result: initializeOrchestrationResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("orchestration-loaded"),
      result: loadOrchestrationResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("orchestration-window-advanced"),
      result: advanceOrchestrationWindowResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("failed"),
      contractVersion: z.literal(CONTRACT_VERSION),
      requestId: boundaryIdSchema,
      error: boundaryErrorEnvelopeSchema
    })
    .strict()
    .refine((event) => event.requestId === event.error.requestId, {
      message: "error envelope requestId must match event requestId",
      path: ["error", "requestId"]
    })
]);

export const playerStatisticsEventSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("player-season-statistics-loaded"),
      result: loadPlayerSeasonStatisticsResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("failed"),
      contractVersion: z.literal(CONTRACT_VERSION),
      requestId: boundaryIdSchema,
      error: boundaryErrorEnvelopeSchema
    })
    .strict()
    .refine((event) => event.requestId === event.error.requestId, {
      message: "error envelope requestId must match event requestId",
      path: ["error", "requestId"]
    })
]);

export const recruitingEventSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("recruiting-command-completed"),
      result: recruitingCommandResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("failed"),
      contractVersion: z.literal(CONTRACT_VERSION),
      requestId: boundaryIdSchema,
      error: boundaryErrorEnvelopeSchema
    })
    .strict()
    .refine((event) => event.requestId === event.error.requestId, {
      message: "error envelope requestId must match event requestId",
      path: ["error", "requestId"]
    })
]);

export const economyEventSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("economy-command-completed"),
      result: economyCommandResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("failed"),
      contractVersion: z.literal(CONTRACT_VERSION),
      requestId: boundaryIdSchema,
      error: boundaryErrorEnvelopeSchema
    })
    .strict()
    .refine((event) => event.requestId === event.error.requestId, {
      message: "error envelope requestId must match event requestId",
      path: ["error", "requestId"]
    })
]);

export const programsEventSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("programs-command-completed"),
      result: programsCommandResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("failed"),
      contractVersion: z.literal(CONTRACT_VERSION),
      requestId: boundaryIdSchema,
      error: boundaryErrorEnvelopeSchema
    })
    .strict()
    .refine((event) => event.requestId === event.error.requestId, {
      message: "error envelope requestId must match event requestId",
      path: ["error", "requestId"]
    })
]);

export const developmentEventSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("development-command-completed"),
      result: developmentCommandResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("failed"),
      contractVersion: z.literal(CONTRACT_VERSION),
      requestId: boundaryIdSchema,
      error: boundaryErrorEnvelopeSchema
    })
    .strict()
    .refine((event) => event.requestId === event.error.requestId, {
      message: "error envelope requestId must match event requestId",
      path: ["error", "requestId"]
    })
]);
export const careersEventSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("careers-command-completed"),
      result: careersCommandResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("failed"),
      contractVersion: z.literal(CONTRACT_VERSION),
      requestId: boundaryIdSchema,
      error: boundaryErrorEnvelopeSchema
    })
    .strict()
    .refine((event) => event.requestId === event.error.requestId, {
      message: "error envelope requestId must match event requestId",
      path: ["error", "requestId"]
    })
]);

export const liveGameEventSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("game-plan-loaded"),
      result: loadGamePlanResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("game-plan-saved"),
      result: saveGamePlanResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("live-game-session-started"),
      result: startLiveGameSessionResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("live-game-session-resumed"),
      result: resumeLiveGameSessionResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("live-game-session-advanced"),
      result: advanceLiveGameSessionResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("live-game-command-applied"),
      result: applyLiveGameCommandResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("live-game-session-closed"),
      result: closeLiveGameSessionResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("live-game-session-finished"),
      result: finishLiveGameSessionResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("game-analytics-loaded"),
      result: getGameAnalyticsResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("failed"),
      contractVersion: z.literal(CONTRACT_VERSION),
      requestId: boundaryIdSchema,
      error: boundaryErrorEnvelopeSchema
    })
    .strict()
    .refine((event) => event.requestId === event.error.requestId, {
      message: "error envelope requestId must match event requestId",
      path: ["error", "requestId"]
    })
]);

export const storageEventSchema = z.union([
  createSaveBackupResultSchema,
  listSaveBackupsResultSchema,
  verifySaveBackupResultSchema,
  previewSaveRestoreResultSchema,
  restoreLatestSaveBackupResultSchema,
  scanSaveRecoveryResultSchema,
  z
    .object({
      kind: z.literal("failed"),
      contractVersion: z.literal(CONTRACT_VERSION),
      requestId: boundaryIdSchema,
      error: boundaryErrorEnvelopeSchema
    })
    .strict()
    .refine((event) => event.requestId === event.error.requestId, {
      message: "error envelope requestId must match event requestId",
      path: ["error", "requestId"]
    })
]);

export const editorPackEventSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("editor-pack-authority-loaded"),
      result: loadEditorPackAuthorityResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("editor-pack-previewed"),
      result: previewEditorPackResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("editor-pack-decided"),
      result: decideEditorPackResultSchema
    })
    .strict(),
  z
    .object({
      kind: z.literal("failed"),
      contractVersion: z.literal(CONTRACT_VERSION),
      requestId: boundaryIdSchema,
      error: boundaryErrorEnvelopeSchema
    })
    .strict()
]);

export const utilityEventSchema = z.union([
  simulationEventSchema,
  editorPackEventSchema,
  dynastyEventSchema,
  playerStatisticsEventSchema,
  recruitingEventSchema,
  economyEventSchema,
  programsEventSchema,
  developmentEventSchema,
  careersEventSchema,
  liveGameEventSchema,
  storageEventSchema
]);

export const IPC_CHANNELS = {
  simulateGame: "simulation:simulate-game",
  simulateGameBatch: "simulation:simulate-game-batch",
  cancelSimulation: "simulation:cancel",
  simulationProgress: "simulation:progress",
  loadEditorPackAuthority: "editor-pack:load-authority",
  previewEditorPack: "editor-pack:preview",
  decideEditorPack: "editor-pack:decide",
  createDynasty: "dynasty:create",
  configureDynastyControl: "dynasty:configure-control",
  loadDynastySummary: "dynasty:load-summary",
  loadWeekDashboard: "dynasty:load-week-dashboard",
  loadLeagueSnapshot: "dynasty:load-league-snapshot",
  syncLeagueMemory: "dynasty:sync-league-memory",
  loadLeagueMemoryPage: "dynasty:load-league-memory-page",
  setLeagueMemoryRead: "dynasty:set-league-memory-read",
  loadPostseasonHistory: "dynasty:load-postseason-history",
  loadPlayerSeasonStatistics: "statistics:load-player-season",
  listPrograms: "dynasty:list-programs",
  getProgramRoster: "dynasty:get-program-roster",
  updateProgramRotation: "dynasty:update-program-rotation",
  advanceCalendar: "dynasty:advance-calendar",
  loadOrchestration: "orchestration:load",
  initializeRecruiting: "recruiting:initialize",
  loadRecruitingBoard: "recruiting:load-board",
  addToRecruitingBoard: "recruiting:add-to-board",
  removeFromRecruitingBoard: "recruiting:remove-from-board",
  setRecruitingPriority: "recruiting:set-priority",
  allocateRecruitingAttention: "recruiting:allocate-attention",
  scoutRecruitingProspect: "recruiting:scout",
  scheduleRecruitingVisit: "recruiting:schedule-visit",
  completeRecruitingVisit: "recruiting:complete-visit",
  advanceRecruitingWeek: "recruiting:advance-week",
  requestRecruitingOffer: "recruiting:request-offer",
  initializeEconomy: "economy:initialize",
  loadEconomy: "economy:load",
  signEconomyAgreement: "economy:sign-agreement",
  payEconomyAgreement: "economy:pay-agreement",
  signEconomyEndorsement: "economy:sign-endorsement",
  advanceEconomyMarket: "economy:advance-market",
  completeEconomyTransfer: "economy:complete-transfer",
  cutEconomyPlayer: "economy:cut-player",
  recordEconomyCoachDeparture: "economy:record-coach-departure",
  advanceEconomySeason: "economy:advance-season",
  quoteEconomyBuyout: "economy:quote-buyout",
  loadPrograms: "programs:load",
  submitBoosterRequest: "programs:submit-booster-request",
  applyProgramsAction: "programs:apply-action",
  applyInstitutionalAction: "programs:apply-institutional-action",
  initializeDevelopment: "development:initialize",
  loadDevelopment: "development:load",
  setDevelopmentTrainingPlan: "development:set-training-plan",
  runDevelopmentCheckpoint: "development:run-checkpoint",
  recordDevelopmentSharedFloor: "development:record-shared-floor",
  runDevelopmentPeopleCheckpoint: "development:run-people-checkpoint",
  runDevelopmentRecoveryCheckpoint: "development:run-recovery-checkpoint",
  initializeCareers: "careers:initialize",
  loadCareers: "careers:load",
  evaluateTransferRisk: "careers:evaluate-risk",
  applyCareersAction: "careers:apply-action",
  loadGamePlan: "live-game:load-game-plan",
  saveGamePlan: "live-game:save-game-plan",
  startLiveGameSession: "live-game:start-session",
  resumeLiveGameSession: "live-game:resume-session",
  advanceLiveGameSession: "live-game:advance-session",
  applyLiveGameCommand: "live-game:apply-command",
  closeLiveGameSession: "live-game:close-session",
  finishLiveGameSession: "live-game:finish-session",
  getGameAnalytics: "live-game:get-analytics",
  createSaveBackup: "save-backup:create",
  listSaveBackups: "save-backup:list",
  verifySaveBackup: "save-backup:verify",
  previewSaveRestore: "save-backup:preview-restore",
  restoreLatestSaveBackup: "save-backup:restore-latest",
  scanSaveRecovery: "save-backup:scan-recovery"
} as const;

export type BoundaryErrorCode = z.infer<typeof boundaryErrorCodeSchema>;
export type BoundaryErrorEnvelope = z.infer<typeof boundaryErrorEnvelopeSchema>;
export type AdvanceCalendarRequest = z.infer<
  typeof advanceCalendarRequestSchema
>;
export type AdvanceCalendarResult = z.infer<typeof advanceCalendarResultSchema>;
export type SeasonTransition = z.infer<typeof seasonTransitionSchema>;
export type PendingPostseasonGame = z.infer<typeof pendingPostseasonGameSchema>;
export type OffseasonDomainRef = z.infer<typeof offseasonDomainRefSchema>;
export type OffseasonReview = z.infer<typeof offseasonReviewSchema>;
export type AdvanceOrchestrationWindowRequest = z.infer<
  typeof advanceOrchestrationWindowRequestSchema
>;
export type AdvanceOrchestrationWindowResult = z.infer<
  typeof advanceOrchestrationWindowResultSchema
>;
export type AdvanceLiveGameSessionRequest = z.infer<
  typeof advanceLiveGameSessionRequestSchema
>;
export type AdvanceLiveGameSessionResult = z.infer<
  typeof advanceLiveGameSessionResultSchema
>;
export type ApplyLiveGameCommandRequest = z.infer<
  typeof applyLiveGameCommandRequestSchema
>;
export type ApplyLiveGameCommandResult = z.infer<
  typeof applyLiveGameCommandResultSchema
>;
export type CancelSimulationRequest = z.infer<
  typeof cancelSimulationRequestSchema
>;
export type CancelSimulationResponse = z.infer<
  typeof cancelSimulationResponseSchema
>;
export type GameInput = z.infer<typeof gameInputSchema>;
export type GameAnalyticsView = z.infer<typeof gameAnalyticsViewSchema>;
export type GameExperienceMode = z.infer<typeof gameExperienceModeSchema>;
export type GamePlanStrategy = z.infer<typeof gamePlanStrategySchema>;
export type GamePlanView = z.infer<typeof gamePlanViewSchema>;
export type GetGameAnalyticsRequest = z.infer<
  typeof getGameAnalyticsRequestSchema
>;
export type GetGameAnalyticsResult = z.infer<
  typeof getGameAnalyticsResultSchema
>;
export type CloseLiveGameSessionRequest = z.infer<
  typeof closeLiveGameSessionRequestSchema
>;
export type CloseLiveGameSessionResult = z.infer<
  typeof closeLiveGameSessionResultSchema
>;
export type CreateSaveBackupRequest = z.infer<
  typeof createSaveBackupRequestSchema
>;
export type CreateSaveBackupResult = z.infer<
  typeof createSaveBackupResultSchema
>;
export type CreateDynastyRequest = z.infer<typeof createDynastyRequestSchema>;
export type CreateDynastyResult = z.infer<typeof createDynastyResultSchema>;
export type ConfigureDynastyControlRequest = z.infer<
  typeof configureDynastyControlRequestSchema
>;
export type ConfigureDynastyControlResult = z.infer<
  typeof configureDynastyControlResultSchema
>;
export type DynastyCommand = z.infer<typeof dynastyCommandSchema>;
export type DynastyControl = z.infer<typeof dynastyControlSchema>;
export type DynastyEvent = z.infer<typeof dynastyEventSchema>;
export type EditorPackAuthority = z.infer<typeof editorPackAuthoritySchema>;
export type EditorPackChange = z.infer<typeof editorPackChangeSchema>;
export type EditorPackCommand = z.infer<typeof editorPackCommandSchema>;
export type EditorPackDecision = z.infer<typeof editorPackDecisionSchema>;
export type EditorPackEvent = z.infer<typeof editorPackEventSchema>;
export type EditorPackManifest = z.infer<typeof editorPackManifestSchema>;
export type EditorPackPreview = z.infer<typeof editorPackPreviewSchema>;
export type LoadEditorPackAuthorityRequest = z.infer<
  typeof loadEditorPackAuthorityRequestSchema
>;
export type LoadEditorPackAuthorityResult = z.infer<
  typeof loadEditorPackAuthorityResultSchema
>;
export type PreviewEditorPackRequest = z.infer<
  typeof previewEditorPackRequestSchema
>;
export type PreviewEditorPackResult = z.infer<
  typeof previewEditorPackResultSchema
>;
export type DecideEditorPackRequest = z.infer<
  typeof decideEditorPackRequestSchema
>;
export type DecideEditorPackResult = z.infer<
  typeof decideEditorPackResultSchema
>;
export type DynastyMode = z.infer<typeof dynastyModeSchema>;
export type DynastySummary = z.infer<typeof dynastySummarySchema>;
export type GetProgramRosterRequest = z.infer<
  typeof getProgramRosterRequestSchema
>;
export type GetProgramRosterResult = z.infer<
  typeof getProgramRosterResultSchema
>;
export type ListProgramsRequest = z.infer<typeof listProgramsRequestSchema>;
export type ListProgramsResult = z.infer<typeof listProgramsResultSchema>;
export type ListSaveBackupsRequest = z.infer<
  typeof listSaveBackupsRequestSchema
>;
export type ListSaveBackupsResult = z.infer<typeof listSaveBackupsResultSchema>;
export type LiveGameCommand = z.infer<typeof liveGameCommandSchema>;
export type LiveGameEvent = z.infer<typeof liveGameEventSchema>;
export type LiveGameEventView = z.infer<typeof liveGameEventViewSchema>;
export type LiveGameSessionView = z.infer<typeof liveGameSessionViewSchema>;
export type LiveTacticalCommand = z.infer<typeof liveTacticalCommandSchema>;
export type LoadGamePlanRequest = z.infer<typeof loadGamePlanRequestSchema>;
export type LoadGamePlanResult = z.infer<typeof loadGamePlanResultSchema>;
export type LoadDynastySummaryRequest = z.infer<
  typeof loadDynastySummaryRequestSchema
>;
export type LoadDynastySummaryResult = z.infer<
  typeof loadDynastySummaryResultSchema
>;
export type LoadLeagueSnapshotRequest = z.infer<
  typeof loadLeagueSnapshotRequestSchema
>;
export type LoadLeagueSnapshotResult = z.infer<
  typeof loadLeagueSnapshotResultSchema
>;
export type LeagueMemoryEvent = z.infer<typeof leagueMemoryEventSchema>;
export type LeagueMemoryAuthority = z.infer<typeof leagueMemoryAuthoritySchema>;
export type LeagueMemoryPage = z.infer<typeof leagueMemoryPageSchema>;
export type LeagueMemorySeasonSummary = z.infer<
  typeof leagueMemorySeasonSummarySchema
>;
export type LeagueMemoryCommandResult = z.infer<
  typeof leagueMemoryCommandResultSchema
>;
export type SyncLeagueMemoryRequest = z.infer<
  typeof syncLeagueMemoryRequestSchema
>;
export type LoadLeagueMemoryPageRequest = z.infer<
  typeof loadLeagueMemoryPageRequestSchema
>;
export type LoadLeagueMemoryPageResult = z.infer<
  typeof loadLeagueMemoryPageResultSchema
>;
export type SetLeagueMemoryReadRequest = z.infer<
  typeof setLeagueMemoryReadRequestSchema
>;
export type LoadPostseasonHistoryRequest = z.infer<
  typeof loadPostseasonHistoryRequestSchema
>;
export type LoadPostseasonHistoryResult = z.infer<
  typeof loadPostseasonHistoryResultSchema
>;
export type LoadPlayerSeasonStatisticsRequest = z.infer<
  typeof loadPlayerSeasonStatisticsRequestSchema
>;
export type LoadPlayerSeasonStatisticsResult = z.infer<
  typeof loadPlayerSeasonStatisticsResultSchema
>;
export type PlayerSeasonStatisticsRow = z.infer<
  typeof playerSeasonStatisticsRowSchema
>;
export type PlayerSeasonStatisticsView = z.infer<
  typeof playerSeasonStatisticsViewSchema
>;
export type PlayerStatisticsCommand = z.infer<
  typeof playerStatisticsCommandSchema
>;
export type PlayerStatisticsEvent = z.infer<typeof playerStatisticsEventSchema>;
export type PlayerStatisticsScope = z.infer<typeof playerStatisticsScopeSchema>;
export type TournamentHistoryView = z.infer<typeof tournamentHistoryViewSchema>;
export type HistoryIndexView = z.infer<typeof historyIndexViewSchema>;
export type HistorySeasonDetail = z.infer<typeof historySeasonDetailSchema>;
export type HistoryEntityView = z.infer<typeof historyEntityViewSchema>;
export type HistoryAwardView = z.infer<typeof historyAwardViewSchema>;
export type HistoryRecordView = z.infer<typeof historyRecordViewSchema>;
export type LeagueSnapshotView = z.infer<typeof leagueSnapshotViewSchema>;
export type ConferenceStandingsView = z.infer<
  typeof conferenceStandingsViewSchema
>;
export type LeagueStandingEntryView = z.infer<
  typeof leagueStandingEntryViewSchema
>;
export type LeagueRankingEntryView = z.infer<
  typeof leagueRankingEntryViewSchema
>;
export type InitializeOrchestrationRequest = z.infer<
  typeof initializeOrchestrationRequestSchema
>;
export type InitializeOrchestrationResult = z.infer<
  typeof initializeOrchestrationResultSchema
>;
export type LoadOrchestrationRequest = z.infer<
  typeof loadOrchestrationRequestSchema
>;
export type LoadOrchestrationResult = z.infer<
  typeof loadOrchestrationResultSchema
>;
export type OrchestrationBoundary = z.infer<typeof orchestrationBoundarySchema>;
export type LoadWeekDashboardRequest = z.infer<
  typeof loadWeekDashboardRequestSchema
>;
export type LoadWeekDashboardResult = z.infer<
  typeof loadWeekDashboardResultSchema
>;
export type ProgramRosterView = z.infer<typeof programRosterViewSchema>;
export type ProgramView = z.infer<typeof programViewSchema>;
export type RecruitingBoardView = z.infer<typeof recruitingBoardViewSchema>;
export type RecruitingCommand = z.infer<typeof recruitingCommandSchema>;
export type RecruitingCommandResult = z.infer<
  typeof recruitingCommandResultSchema
>;
export type RecruitingEvent = z.infer<typeof recruitingEventSchema>;
export type RecruitingMutationBase = z.infer<
  typeof recruitingMutationBaseSchema
>;
export type AdvanceRecruitingWeekRequest = z.infer<
  typeof advanceRecruitingWeekRequestSchema
>;
export type RecruitingProspectView = z.infer<
  typeof recruitingProspectViewSchema
>;
export type InitializeRecruitingRequest = z.infer<
  typeof initializeRecruitingRequestSchema
>;
export type LoadRecruitingBoardRequest = z.infer<
  typeof loadRecruitingBoardRequestSchema
>;
export type RecruitingProspectMutationRequest = z.infer<
  typeof recruitingProspectMutationRequestSchema
>;
export type RecruitingCommitProspectRequest = z.infer<
  typeof recruitingCommitProspectRequestSchema
>;
export type RecruitingEnrollProspectRequest = z.infer<
  typeof recruitingEnrollProspectRequestSchema
>;
export type RecruitingOfferRequest = z.infer<
  typeof recruitingOfferRequestSchema
>;
export type EconomyCommand = z.infer<typeof economyCommandSchema>;
export type EconomyCommandResult = z.infer<typeof economyCommandResultSchema>;
export type EconomyEvent = z.infer<typeof economyEventSchema>;
export type EconomyView = z.infer<typeof economyViewSchema>;
export type ProgramsCommand = z.infer<typeof programsCommandSchema>;
export type ProgramsCommandResult = z.infer<typeof programsCommandResultSchema>;
export type ProgramsEvent = z.infer<typeof programsEventSchema>;
export type ProgramsCoachIdentity = z.infer<typeof programsCoachIdentitySchema>;
export type ProgramsView = z.infer<typeof programsViewSchema>;
export type LoadProgramsRequest = z.infer<typeof loadProgramsRequestSchema>;
export type SubmitBoosterRequest = z.infer<typeof submitBoosterRequestSchema>;
export type ProgramsPublicAction = z.infer<typeof programsPublicActionSchema>;
export type ApplyProgramsActionRequest = z.infer<
  typeof applyProgramsActionRequestSchema
>;
export type InstitutionalPublicAction = z.infer<
  typeof institutionalPublicActionSchema
>;
export type ApplyInstitutionalActionRequest = z.infer<
  typeof applyInstitutionalActionRequestSchema
>;
export type DevelopmentCommand = z.infer<typeof developmentCommandSchema>;
export type DevelopmentCommandResult = z.infer<
  typeof developmentCommandResultSchema
>;
export type DevelopmentEvent = z.infer<typeof developmentEventSchema>;
export type DevelopmentView = z.infer<typeof developmentViewSchema>;
export type DevelopmentPlayerView = z.infer<typeof developmentPlayerViewSchema>;
export type DevelopmentTrainingPlan = z.infer<
  typeof developmentTrainingPlanSchema
>;
export type InitializeDevelopmentRequest = z.infer<
  typeof initializeDevelopmentRequestSchema
>;
export type LoadDevelopmentRequest = z.infer<
  typeof loadDevelopmentRequestSchema
>;
export type DevelopmentMutationBase = z.infer<
  typeof developmentMutationBaseSchema
>;
export type CareersCommand = z.infer<typeof careersCommandSchema>;
export type CareersCommandResult = z.infer<typeof careersCommandResultSchema>;
export type CareersEvent = z.infer<typeof careersEventSchema>;
export type CareersView = z.infer<typeof careersViewSchema>;
export type InitializeCareersRequest = z.infer<
  typeof initializeCareersRequestSchema
>;
export type LoadCareersRequest = z.infer<typeof loadCareersRequestSchema>;
export type EvaluateTransferRiskRequest = z.infer<
  typeof evaluateTransferRiskRequestSchema
>;
export type ApplyCareersActionRequest = z.infer<
  typeof applyCareersActionRequestSchema
>;
export type CareersPublicAction = z.infer<typeof careersPublicActionSchema>;
export type CareersRetentionKind = z.infer<typeof careersRetentionKindSchema>;
export type SetDevelopmentTrainingPlanRequest = z.infer<
  typeof setDevelopmentTrainingPlanRequestSchema
>;
export type RunDevelopmentCheckpointRequest = z.infer<
  typeof runDevelopmentCheckpointRequestSchema
>;
export type RecordDevelopmentSharedFloorRequest = z.infer<
  typeof recordDevelopmentSharedFloorRequestSchema
>;
export type RunDevelopmentPeopleCheckpointRequest = z.infer<
  typeof runDevelopmentPeopleCheckpointRequestSchema
>;
export type RunDevelopmentRecoveryCheckpointRequest = z.infer<
  typeof runDevelopmentRecoveryCheckpointRequestSchema
>;
export type InitializeEconomyRequest = z.infer<
  typeof initializeEconomyRequestSchema
>;
export type LoadEconomyRequest = z.infer<typeof loadEconomyRequestSchema>;
export type EconomyMutationBase = z.infer<typeof economyMutationBaseSchema>;
export type EconomySignAgreementRequest = z.infer<
  typeof economySignAgreementRequestSchema
>;
export type EconomyPayAgreementRequest = z.infer<
  typeof economyPayAgreementRequestSchema
>;
export type EconomyAgreementMutationRequest = z.infer<
  typeof economyAgreementMutationRequestSchema
>;
export type EconomySignEndorsementRequest = z.infer<
  typeof economySignEndorsementRequestSchema
>;
export type EconomyAdvanceMarketRequest = z.infer<
  typeof economyAdvanceMarketRequestSchema
>;
export type EconomyCompleteTransferRequest = z.infer<
  typeof economyCompleteTransferRequestSchema
>;
export type EconomyCoachDepartureRequest = z.infer<
  typeof economyCoachDepartureRequestSchema
>;
export type EconomyAdvanceSeasonRequest = z.infer<
  typeof economyAdvanceSeasonRequestSchema
>;
export type EconomyQuoteBuyoutRequest = z.infer<
  typeof economyQuoteBuyoutRequestSchema
>;
export type RecruitingPriorityRequest = z.infer<
  typeof recruitingPriorityRequestSchema
>;
export type RecruitingAttentionRequest = z.infer<
  typeof recruitingAttentionRequestSchema
>;
export type RecruitingScheduleVisitRequest = z.infer<
  typeof recruitingScheduleVisitRequestSchema
>;
export type RecruitingCompleteVisitRequest = z.infer<
  typeof recruitingCompleteVisitRequestSchema
>;
export type PreviewSaveRestoreRequest = z.infer<
  typeof previewSaveRestoreRequestSchema
>;
export type PreviewSaveRestoreResult = z.infer<
  typeof previewSaveRestoreResultSchema
>;
export type RotationAssignmentInput = z.infer<
  typeof rotationAssignmentInputSchema
>;
export type UpdateProgramRotationRequest = z.infer<
  typeof updateProgramRotationRequestSchema
>;
export type UpdateProgramRotationResult = z.infer<
  typeof updateProgramRotationResultSchema
>;
export type StartLiveGameSessionRequest = z.infer<
  typeof startLiveGameSessionRequestSchema
>;
export type StartLiveGameSessionResult = z.infer<
  typeof startLiveGameSessionResultSchema
>;
export type ResumeLiveGameSessionRequest = z.infer<
  typeof resumeLiveGameSessionRequestSchema
>;
export type ResumeLiveGameSessionResult = z.infer<
  typeof resumeLiveGameSessionResultSchema
>;
export type SaveGamePlanRequest = z.infer<typeof saveGamePlanRequestSchema>;
export type SaveGamePlanResult = z.infer<typeof saveGamePlanResultSchema>;
export type FinishLiveGameSessionRequest = z.infer<
  typeof finishLiveGameSessionRequestSchema
>;
export type FinishLiveGameSessionResult = z.infer<
  typeof finishLiveGameSessionResultSchema
>;
export type WeekDashboard = z.infer<typeof weekDashboardSchema>;
export type SimulateGameBatchRequest = z.infer<
  typeof simulateGameBatchRequestSchema
>;
export type SimulateGameBatchResult = z.infer<
  typeof simulateGameBatchResultSchema
>;
export type SimulateGameBatchIpcResponse = z.infer<
  typeof simulateGameBatchIpcResponseSchema
>;
export type SimulateGameIpcResponse = z.infer<
  typeof simulateGameIpcResponseSchema
>;
export type SimulateGameRequest = z.infer<typeof simulateGameRequestSchema>;
export type SimulateGameResult = z.infer<typeof simulateGameResultSchema>;
export type SimulationCommand = z.infer<typeof simulationCommandSchema>;
export type SimulationEvent = z.infer<typeof simulationEventSchema>;
export type SimulationProgress = z.infer<typeof simulationProgressSchema>;
export type RestoreLatestSaveBackupRequest = z.infer<
  typeof restoreLatestSaveBackupRequestSchema
>;
export type RestoreLatestSaveBackupResult = z.infer<
  typeof restoreLatestSaveBackupResultSchema
>;
export type SaveBackupRecord = z.infer<typeof saveBackupRecordSchema>;
export type SaveRecoveryPrimaryStatus = z.infer<
  typeof saveRecoveryPrimaryStatusSchema
>;
export type ScanSaveRecoveryRequest = z.infer<
  typeof scanSaveRecoveryRequestSchema
>;
export type ScanSaveRecoveryResult = z.infer<
  typeof scanSaveRecoveryResultSchema
>;
export type StorageCommand = z.infer<typeof storageCommandSchema>;
export type StorageEvent = z.infer<typeof storageEventSchema>;
export type UtilityCommand = z.infer<typeof utilityCommandSchema>;
export type UtilityEvent = z.infer<typeof utilityEventSchema>;
export type VerifySaveBackupRequest = z.infer<
  typeof verifySaveBackupRequestSchema
>;
export type VerifySaveBackupResult = z.infer<
  typeof verifySaveBackupResultSchema
>;
