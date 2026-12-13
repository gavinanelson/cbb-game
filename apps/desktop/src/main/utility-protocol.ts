import {
  BOUNDARY_ERROR_VERSION,
  CONTRACT_VERSION,
  type BoundaryErrorCode,
  type BoundaryErrorEnvelope,
  type DynastyCommand,
  type DynastyEvent,
  type EditorPackCommand,
  type EditorPackEvent,
  type DevelopmentCommand,
  type DevelopmentEvent,
  type CareersCommand,
  type CareersEvent,
  type EconomyCommand,
  type EconomyEvent,
  type ProgramsCommand,
  type ProgramsEvent,
  type PlayerStatisticsCommand,
  type PlayerStatisticsEvent,
  type LiveGameCommand,
  type LiveGameEvent,
  type RecruitingCommand,
  type RecruitingEvent,
  type StorageCommand,
  type StorageEvent,
  type SimulateGameRequest,
  type SimulateGameResult,
  type UtilityEvent,
  type UtilityCommand,
  type SimulationProgress,
  advanceCalendarResultSchema,
  advanceOrchestrationWindowResultSchema,
  advanceLiveGameSessionResultSchema,
  applyLiveGameCommandResultSchema,
  boundaryIdSchema,
  configureDynastyControlResultSchema,
  createDynastyResultSchema,
  closeLiveGameSessionResultSchema,
  finishLiveGameSessionResultSchema,
  getGameAnalyticsResultSchema,
  getProgramRosterResultSchema,
  isBoundaryPayloadWithinLimit,
  isEditorPackPayloadWithinLimit,
  listProgramsResultSchema,
  loadGamePlanResultSchema,
  loadDynastySummaryResultSchema,
  loadLeagueSnapshotResultSchema,
  loadLeagueMemoryPageResultSchema,
  leagueMemoryCommandResultSchema,
  loadPostseasonHistoryResultSchema,
  loadPlayerSeasonStatisticsResultSchema,
  loadOrchestrationResultSchema,
  loadWeekDashboardResultSchema,
  nativeDynastyOutcomeSchema,
  nativeEditorPackOutcomeSchema,
  nativeDevelopmentOutcomeSchema,
  nativeCareersOutcomeSchema,
  nativeEconomyOutcomeSchema,
  nativeProgramsOutcomeSchema,
  nativePlayerStatisticsOutcomeSchema,
  nativeRecruitingOutcomeSchema,
  nativeStorageOutcomeSchema,
  initializeOrchestrationResultSchema,
  createSaveBackupResultSchema,
  listSaveBackupsResultSchema,
  previewSaveRestoreResultSchema,
  restoreLatestSaveBackupResultSchema,
  scanSaveRecoveryResultSchema,
  saveGamePlanResultSchema,
  resumeLiveGameSessionResultSchema,
  simulationCommandSchema,
  simulateGameResultSchema,
  startLiveGameSessionResultSchema,
  verifySaveBackupResultSchema,
  updateProgramRotationResultSchema,
  recruitingCommandResultSchema,
  economyCommandResultSchema,
  programsCommandResultSchema,
  developmentCommandResultSchema,
  careersCommandResultSchema,
  utilityCommandSchema,
  utilityEventSchema,
  loadEditorPackAuthorityResultSchema,
  previewEditorPackResultSchema,
  decideEditorPackResultSchema
} from "@cbb/contracts";

export interface NativeSimulationBindings {
  simulateGameAndPersist(
    inputJson: string,
    databasePath: string
  ): Promise<string>;
  executeDynastyCommand?(
    inputJson: string,
    databasePath: string
  ): Promise<string>;
  executeEditorPackCommand?(
    inputJson: string,
    databasePath: string
  ): Promise<string>;
  executeLiveGameCommand?(
    inputJson: string,
    databasePath: string
  ): Promise<string>;
  executeRecruitingCommand?(
    inputJson: string,
    databasePath: string
  ): Promise<string>;
  executeEconomyCommand?(
    inputJson: string,
    databasePath: string
  ): Promise<string>;
  executeProgramsCommand?(
    inputJson: string,
    databasePath: string
  ): Promise<string>;
  executePlayerStatisticsCommand?(
    inputJson: string,
    databasePath: string
  ): Promise<string>;
  executeDevelopmentCommand?(
    inputJson: string,
    databasePath: string
  ): Promise<string>;
  executeCareersCommand?(
    inputJson: string,
    databasePath: string
  ): Promise<string>;
  executeStorageCommand?(
    inputJson: string,
    applicationRoot: string,
    databasePath: string
  ): Promise<string>;
}

export interface UtilityPort {
  on(event: "message", listener: (message: { data: unknown }) => void): void;
  on(event: "close", listener: () => void): void;
  postMessage(message: unknown): void;
  start(): void;
}

function isEditorPackEvent(event: UtilityEvent): event is EditorPackEvent {
  return (
    event.kind === "editor-pack-authority-loaded" ||
    event.kind === "editor-pack-previewed" ||
    event.kind === "editor-pack-decided"
  );
}

function requestIdFrom(value: unknown): string {
  if (typeof value !== "object" || value === null) {
    return "unknown";
  }
  let candidate: unknown;
  if ("requestId" in value) {
    candidate = value.requestId;
  } else if (
    "request" in value &&
    typeof value.request === "object" &&
    value.request !== null
  ) {
    const request = value.request;
    if ("requestId" in request) {
      candidate = request.requestId;
    } else if (
      "base" in request &&
      typeof request.base === "object" &&
      request.base !== null &&
      "requestId" in request.base
    ) {
      candidate = request.base.requestId;
    }
  }
  const parsed = boundaryIdSchema.safeParse(candidate);
  return parsed.success ? parsed.data : "unknown";
}

function errorEnvelope(
  requestId: string,
  code: BoundaryErrorCode,
  message: string,
  retryable = false
): BoundaryErrorEnvelope {
  return {
    errorVersion: BOUNDARY_ERROR_VERSION,
    contractVersion: CONTRACT_VERSION,
    requestId,
    code,
    message,
    retryable
  };
}

function progressEvent(
  requestId: string,
  phase: SimulationProgress["phase"],
  completed: number,
  total: number,
  message: string
): UtilityEvent {
  return {
    kind: "progress",
    progress: {
      contractVersion: CONTRACT_VERSION,
      requestId,
      phase,
      completed,
      total,
      message,
      checkpoint: completed
    }
  };
}

export function attachUtilityPort(
  port: UtilityPort,
  bindings: NativeSimulationBindings
): void {
  let activeRequestId: string | undefined;
  let activeCompleted = 0;
  let activeTotal = 1;
  let cancellationRequested = false;
  let terminal = false;

  const post = (event: UtilityEvent): void => {
    if (terminal) {
      return;
    }
    const parsed = utilityEventSchema.safeParse(event);
    const editorSized = parsed.success && isEditorPackEvent(parsed.data);
    if (
      !parsed.success ||
      !(editorSized
        ? isEditorPackPayloadWithinLimit(parsed.data)
        : isBoundaryPayloadWithinLimit(parsed.data))
    ) {
      terminal = true;
      return;
    }
    try {
      port.postMessage(parsed.data);
    } catch {
      cancellationRequested = true;
    }
  };

  const fail = (
    requestId: string,
    code: BoundaryErrorCode,
    message: string,
    retryable = false
  ): void => {
    if (terminal) {
      return;
    }
    const event: UtilityEvent = {
      kind: "failed",
      contractVersion: CONTRACT_VERSION,
      requestId,
      error: errorEnvelope(requestId, code, message, retryable)
    };
    post(event);
    terminal = true;
  };

  const cancelAtCheckpoint = (
    requestId: string,
    completed: number,
    total: number
  ): boolean => {
    if (!cancellationRequested || terminal) {
      return false;
    }
    post({
      kind: "cancelled",
      contractVersion: CONTRACT_VERSION,
      requestId,
      completed,
      total
    });
    terminal = true;
    return true;
  };

  const runNativeGame = async (
    request: SimulateGameRequest,
    databasePath: string
  ): Promise<SimulateGameResult> => {
    const json = await bindings.simulateGameAndPersist(
      JSON.stringify(request),
      databasePath
    );
    let decoded: unknown;
    try {
      decoded = JSON.parse(json) as unknown;
    } catch {
      throw new TypeError("native-result-invalid");
    }
    if (!isBoundaryPayloadWithinLimit(decoded)) {
      throw new RangeError("native-result-too-large");
    }
    const result = simulateGameResultSchema.safeParse(decoded);
    if (
      !result.success ||
      result.data.requestId !== request.requestId ||
      result.data.gameId !== request.game.gameId
    ) {
      throw new TypeError("native-result-invalid");
    }
    return result.data;
  };

  const runDynastyCommand = async (
    command: DynastyCommand
  ): Promise<DynastyEvent> => {
    if (bindings.executeDynastyCommand === undefined) {
      throw new Error("native-dynasty-unavailable");
    }
    const nativeInput = {
      kind: command.kind,
      contractVersion: command.contractVersion,
      request: command.request
    };
    const json = await bindings.executeDynastyCommand(
      JSON.stringify(nativeInput),
      command.databasePath
    );
    let decoded: unknown;
    try {
      decoded = JSON.parse(json) as unknown;
    } catch {
      throw new TypeError("native-result-invalid");
    }
    if (!isBoundaryPayloadWithinLimit(decoded)) {
      throw new RangeError("native-result-too-large");
    }
    const outcome = nativeDynastyOutcomeSchema.safeParse(decoded);
    if (!outcome.success) {
      throw new TypeError("native-result-invalid");
    }
    if (!outcome.data.ok) {
      const messages: Record<
        typeof outcome.data.code,
        { message: string; retryable: boolean }
      > = {
        "not-found": {
          message: "The requested dynasty data was not found",
          retryable: false
        },
        conflict: {
          message: "The dynasty changed before this operation could commit",
          retryable: true
        },
        "validation-failed": {
          message: "The dynasty operation failed authoritative validation",
          retryable: false
        },
        "future-schema": {
          message: "This dynasty was created by a newer unsupported version",
          retryable: false
        },
        cancelled: {
          message: "The dynasty operation was cancelled at a safe checkpoint",
          retryable: true
        },
        "native-failure": {
          message: "The dynasty engine could not complete the operation",
          retryable: true
        }
      };
      const detail = messages[outcome.data.code];
      const failure = new Error(detail.message);
      Object.assign(failure, {
        boundaryCode: outcome.data.code,
        retryable: detail.retryable
      });
      throw failure;
    }

    const requestId = command.request.requestId;
    switch (command.kind) {
      case "create-dynasty": {
        const result = createDynastyResultSchema.safeParse(outcome.data.result);
        if (
          !result.success ||
          result.data.requestId !== requestId ||
          result.data.mode !== command.request.mode ||
          result.data.summary.seed !== command.request.seed
        ) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "dynasty-created", result: result.data };
      }
      case "configure-dynasty-control": {
        const result = configureDynastyControlResultSchema.safeParse(
          outcome.data.result
        );
        if (
          !result.success ||
          result.data.requestId !== requestId ||
          !result.data.summary.control.configured ||
          result.data.summary.control.mode !== command.request.mode ||
          result.data.summary.control.programId !== command.request.programId
        ) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "dynasty-control-configured", result: result.data };
      }
      case "load-dynasty-summary": {
        const result = loadDynastySummaryResultSchema.safeParse(
          outcome.data.result
        );
        if (!result.success || result.data.requestId !== requestId) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "dynasty-summary-loaded", result: result.data };
      }
      case "load-week-dashboard": {
        const result = loadWeekDashboardResultSchema.safeParse(
          outcome.data.result
        );
        if (
          !result.success ||
          result.data.requestId !== requestId ||
          (command.request.programId !== undefined &&
            result.data.dashboard.program.id !== command.request.programId)
        ) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "week-dashboard-loaded", result: result.data };
      }
      case "load-league-snapshot": {
        const result = loadLeagueSnapshotResultSchema.safeParse(
          outcome.data.result
        );
        if (!result.success || result.data.requestId !== requestId) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "league-snapshot-loaded", result: result.data };
      }
      case "sync-league-memory":
      case "set-league-memory-read": {
        const result = leagueMemoryCommandResultSchema.safeParse(
          outcome.data.result
        );
        if (!result.success || result.data.requestId !== requestId) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "league-memory-updated", result: result.data };
      }
      case "load-league-memory-page": {
        const result = loadLeagueMemoryPageResultSchema.safeParse(
          outcome.data.result
        );
        if (!result.success || result.data.requestId !== requestId) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "league-memory-page-loaded", result: result.data };
      }
      case "load-postseason-history": {
        const result = loadPostseasonHistoryResultSchema.safeParse(
          outcome.data.result
        );
        if (
          !result.success ||
          result.data.requestId !== requestId ||
          (command.request.seasonId !== undefined &&
            result.data.selectedSeason?.seasonId !== command.request.seasonId)
        ) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "postseason-history-loaded", result: result.data };
      }
      case "list-programs": {
        const result = listProgramsResultSchema.safeParse(outcome.data.result);
        if (!result.success || result.data.requestId !== requestId) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "programs-listed", result: result.data };
      }
      case "get-program-roster": {
        const result = getProgramRosterResultSchema.safeParse(
          outcome.data.result
        );
        if (
          !result.success ||
          result.data.requestId !== requestId ||
          result.data.roster.program.id !== command.request.programId
        ) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "program-roster-loaded", result: result.data };
      }
      case "update-program-rotation": {
        const result = updateProgramRotationResultSchema.safeParse(
          outcome.data.result
        );
        if (
          !result.success ||
          result.data.requestId !== requestId ||
          result.data.roster.program.id !== command.request.programId
        ) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "program-rotation-updated", result: result.data };
      }
      case "advance-calendar": {
        const result = advanceCalendarResultSchema.safeParse(
          outcome.data.result
        );
        if (
          !result.success ||
          result.data.requestId !== requestId ||
          (command.request.programId !== undefined &&
            result.data.dashboard.program.id !== command.request.programId)
        ) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "calendar-advanced", result: result.data };
      }
      case "initialize-orchestration": {
        const result = initializeOrchestrationResultSchema.safeParse(
          outcome.data.result
        );
        if (!result.success || result.data.requestId !== requestId) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "orchestration-initialized", result: result.data };
      }
      case "load-orchestration": {
        const result = loadOrchestrationResultSchema.safeParse(
          outcome.data.result
        );
        if (!result.success || result.data.requestId !== requestId) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "orchestration-loaded", result: result.data };
      }
      case "advance-orchestration-window": {
        const result = advanceOrchestrationWindowResultSchema.safeParse(
          outcome.data.result
        );
        if (!result.success || result.data.requestId !== requestId) {
          throw new TypeError("native-result-invalid");
        }
        return {
          kind: "orchestration-window-advanced",
          result: result.data
        };
      }
    }
  };

  const runEditorPackCommand = async (
    command: EditorPackCommand
  ): Promise<EditorPackEvent> => {
    if (bindings.executeEditorPackCommand === undefined) {
      throw new Error("native-editor-pack-unavailable");
    }
    const json = await bindings.executeEditorPackCommand(
      JSON.stringify({
        kind: command.kind,
        contractVersion: command.contractVersion,
        request: command.request
      }),
      command.databasePath
    );
    let decoded: unknown;
    try {
      decoded = JSON.parse(json) as unknown;
    } catch {
      throw new TypeError("native-result-invalid");
    }
    if (!isEditorPackPayloadWithinLimit(decoded)) {
      throw new RangeError("native-result-too-large");
    }
    const outcome = nativeEditorPackOutcomeSchema.safeParse(decoded);
    if (!outcome.success) {
      throw new TypeError("native-result-invalid");
    }
    if (!outcome.data.ok) {
      const details = {
        "not-found": ["The dynasty identity authority was not found", false],
        conflict: ["The identity authority changed after preview", true],
        "validation-failed": [
          "The data pack failed authoritative validation",
          false
        ],
        "native-failure": [
          "The editor engine could not complete the operation",
          true
        ]
      } as const;
      const [message, retryable] = details[outcome.data.code];
      const failure = new Error(message);
      Object.assign(failure, { boundaryCode: outcome.data.code, retryable });
      throw failure;
    }
    const requestId = command.request.requestId;
    switch (command.kind) {
      case "load-editor-pack-authority": {
        const result = loadEditorPackAuthorityResultSchema.safeParse(
          outcome.data.result
        );
        if (!result.success || result.data.requestId !== requestId) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "editor-pack-authority-loaded", result: result.data };
      }
      case "preview-editor-pack": {
        const result = previewEditorPackResultSchema.safeParse(
          outcome.data.result
        );
        if (!result.success || result.data.requestId !== requestId) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "editor-pack-previewed", result: result.data };
      }
      case "decide-editor-pack": {
        const result = decideEditorPackResultSchema.safeParse(
          outcome.data.result
        );
        if (!result.success || result.data.requestId !== requestId) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "editor-pack-decided", result: result.data };
      }
    }
  };

  const runPlayerStatisticsCommand = async (
    command: PlayerStatisticsCommand
  ): Promise<PlayerStatisticsEvent> => {
    if (bindings.executePlayerStatisticsCommand === undefined) {
      throw new Error("native-player-statistics-unavailable");
    }
    const json = await bindings.executePlayerStatisticsCommand(
      JSON.stringify({
        kind: command.kind,
        contractVersion: command.contractVersion,
        request: command.request
      }),
      command.databasePath
    );
    let decoded: unknown;
    try {
      decoded = JSON.parse(json) as unknown;
    } catch {
      throw new TypeError("native-result-invalid");
    }
    if (!isBoundaryPayloadWithinLimit(decoded)) {
      throw new RangeError("native-result-too-large");
    }
    const outcome = nativePlayerStatisticsOutcomeSchema.safeParse(decoded);
    if (!outcome.success) {
      throw new TypeError("native-result-invalid");
    }
    if (!outcome.data.ok) {
      const messages: Record<
        typeof outcome.data.code,
        { message: string; retryable: boolean }
      > = {
        "not-found": {
          message: "The requested player statistics dataset was not found",
          retryable: false
        },
        conflict: {
          message: "The save was busy while player statistics were read",
          retryable: true
        },
        "validation-failed": {
          message:
            "Persisted player statistics failed authoritative validation",
          retryable: false
        },
        "future-schema": {
          message: "This player statistics dataset uses a newer schema",
          retryable: false
        },
        cancelled: {
          message: "The player statistics read was cancelled safely",
          retryable: true
        },
        "native-failure": {
          message: "The player statistics engine could not complete the read",
          retryable: true
        }
      };
      const detail = messages[outcome.data.code];
      const failure = new Error(detail.message);
      Object.assign(failure, {
        boundaryCode: outcome.data.code,
        retryable: detail.retryable
      });
      throw failure;
    }
    const result = loadPlayerSeasonStatisticsResultSchema.safeParse(
      outcome.data.result
    );
    if (
      !result.success ||
      result.data.requestId !== command.request.requestId ||
      result.data.statistics.season !== command.request.season ||
      result.data.statistics.scope !== command.request.scope ||
      result.data.statistics.minimumGames !== command.request.minimumGames ||
      (command.request.programId !== undefined &&
        result.data.statistics.players.some(
          (player) => player.program.programId !== command.request.programId
        ))
    ) {
      throw new TypeError("native-result-invalid");
    }
    return {
      kind: "player-season-statistics-loaded",
      result: result.data
    };
  };

  const runStorageCommand = async (
    command: StorageCommand
  ): Promise<StorageEvent> => {
    if (bindings.executeStorageCommand === undefined) {
      throw new Error("native-storage-unavailable");
    }
    const { contractVersion: _requestVersion, ...requestPayload } =
      command.request;
    const nativeInput = {
      kind: command.kind,
      contractVersion: command.contractVersion,
      ...requestPayload
    };
    const json = await bindings.executeStorageCommand(
      JSON.stringify(nativeInput),
      command.applicationRoot,
      command.databasePath
    );
    let decoded: unknown;
    try {
      decoded = JSON.parse(json) as unknown;
    } catch {
      throw new TypeError("native-result-invalid");
    }
    if (!isBoundaryPayloadWithinLimit(decoded)) {
      throw new RangeError("native-result-too-large");
    }
    const outcome = nativeStorageOutcomeSchema.safeParse(decoded);
    if (!outcome.success) {
      throw new TypeError("native-result-invalid");
    }
    if (!outcome.data.ok) {
      const messages: Record<
        typeof outcome.data.code,
        { message: string; retryable: boolean }
      > = {
        "invalid-request": {
          message: "The backup operation did not match the native contract",
          retryable: false
        },
        "unsupported-version": {
          message: "The backup operation used an unsupported contract version",
          retryable: false
        },
        "future-schema": {
          message: "This save was created by a newer unsupported version",
          retryable: false
        },
        "save-open": {
          message: "Close the active save before restoring a backup",
          retryable: true
        },
        "restore-blocked": {
          message: "The save changed after restore preview; preview it again",
          retryable: true
        },
        "backup-invalid": {
          message: "The selected backup failed integrity verification",
          retryable: false
        },
        "backup-unavailable": {
          message: "No usable save backup is available",
          retryable: true
        },
        "recovery-required": {
          message: "An interrupted save operation requires recovery",
          retryable: true
        },
        "native-failure": {
          message: "The save backup service could not complete the operation",
          retryable: true
        }
      };
      const detail = messages[outcome.data.code];
      const failure = new Error(detail.message);
      Object.assign(failure, {
        boundaryCode: outcome.data.code,
        retryable: detail.retryable
      });
      throw failure;
    }

    const requestId = command.request.requestId;
    const schema =
      command.kind === "create-save-backup"
        ? createSaveBackupResultSchema
        : command.kind === "list-save-backups"
          ? listSaveBackupsResultSchema
          : command.kind === "verify-save-backup"
            ? verifySaveBackupResultSchema
            : command.kind === "preview-save-restore"
              ? previewSaveRestoreResultSchema
              : command.kind === "restore-latest-save-backup"
                ? restoreLatestSaveBackupResultSchema
                : scanSaveRecoveryResultSchema;
    const result = schema.safeParse(outcome.data.result);
    if (!result.success || result.data.requestId !== requestId) {
      throw new TypeError("native-result-invalid");
    }
    return result.data;
  };

  const runRecruitingCommand = async (
    command: RecruitingCommand
  ): Promise<RecruitingEvent> => {
    if (bindings.executeRecruitingCommand === undefined) {
      throw new Error("native-recruiting-unavailable");
    }
    const json = await bindings.executeRecruitingCommand(
      JSON.stringify({
        kind: command.kind,
        contractVersion: command.contractVersion,
        request: command.request
      }),
      command.databasePath
    );
    let decoded: unknown;
    try {
      decoded = JSON.parse(json) as unknown;
    } catch {
      throw new TypeError("native-result-invalid");
    }
    if (!isBoundaryPayloadWithinLimit(decoded)) {
      throw new RangeError("native-result-too-large");
    }
    const outcome = nativeRecruitingOutcomeSchema.safeParse(decoded);
    if (!outcome.success) {
      throw new TypeError("native-result-invalid");
    }
    if (!outcome.data.ok) {
      const messages: Record<
        typeof outcome.data.code,
        { message: string; retryable: boolean }
      > = {
        "not-found": {
          message: "Recruiting has not been initialized for this dynasty",
          retryable: false
        },
        conflict: {
          message: "The recruiting board changed before this command committed",
          retryable: true
        },
        "validation-failed": {
          message: "The recruiting command is not legal at this checkpoint",
          retryable: false
        },
        "future-schema": {
          message: "This recruiting cycle uses a newer unsupported save schema",
          retryable: false
        },
        cancelled: {
          message: "The recruiting command was cancelled at a safe checkpoint",
          retryable: true
        },
        "native-failure": {
          message: "The recruiting engine could not complete the command",
          retryable: true
        }
      };
      const detail = messages[outcome.data.code];
      const failure = new Error(detail.message);
      Object.assign(failure, {
        boundaryCode: outcome.data.code,
        retryable: detail.retryable
      });
      throw failure;
    }
    const result = recruitingCommandResultSchema.safeParse(outcome.data.result);
    if (!result.success || result.data.requestId !== requestIdFrom(command)) {
      throw new TypeError("native-result-invalid");
    }
    return { kind: "recruiting-command-completed", result: result.data };
  };

  const runEconomyCommand = async (
    command: EconomyCommand
  ): Promise<EconomyEvent> => {
    if (bindings.executeEconomyCommand === undefined) {
      throw new Error("native-economy-unavailable");
    }
    const json = await bindings.executeEconomyCommand(
      JSON.stringify({
        kind: command.kind,
        contractVersion: command.contractVersion,
        request: command.request
      }),
      command.databasePath
    );
    let decoded: unknown;
    try {
      decoded = JSON.parse(json) as unknown;
    } catch {
      throw new TypeError("native-result-invalid");
    }
    if (!isBoundaryPayloadWithinLimit(decoded)) {
      throw new RangeError("native-result-too-large");
    }
    const outcome = nativeEconomyOutcomeSchema.safeParse(decoded);
    if (!outcome.success) {
      throw new TypeError("native-result-invalid");
    }
    if (!outcome.data.ok) {
      const messages: Record<
        typeof outcome.data.code,
        { message: string; retryable: boolean }
      > = {
        "not-found": {
          message:
            "Economy authority has not been initialized for this dynasty",
          retryable: false
        },
        conflict: {
          message: "Financial authority changed before this command committed",
          retryable: true
        },
        "validation-failed": {
          message: "The financial command is not legal at this checkpoint",
          retryable: false
        },
        "future-schema": {
          message: "This economy state uses a newer unsupported save schema",
          retryable: false
        },
        cancelled: {
          message: "The financial command was cancelled at a safe checkpoint",
          retryable: true
        },
        "native-failure": {
          message: "The economy engine could not complete the command",
          retryable: true
        }
      };
      const detail = messages[outcome.data.code];
      const failure = new Error(detail.message);
      Object.assign(failure, {
        boundaryCode: outcome.data.code,
        retryable: detail.retryable
      });
      throw failure;
    }
    const result = economyCommandResultSchema.safeParse(outcome.data.result);
    if (!result.success || result.data.requestId !== requestIdFrom(command)) {
      throw new TypeError("native-result-invalid");
    }
    return { kind: "economy-command-completed", result: result.data };
  };

  const runProgramsCommand = async (
    command: ProgramsCommand
  ): Promise<ProgramsEvent> => {
    if (bindings.executeProgramsCommand === undefined) {
      throw new Error("native-programs-unavailable");
    }
    const json = await bindings.executeProgramsCommand(
      JSON.stringify({
        kind: command.kind,
        contractVersion: command.contractVersion,
        request: command.request
      }),
      command.databasePath
    );
    let decoded: unknown;
    try {
      decoded = JSON.parse(json) as unknown;
    } catch {
      throw new TypeError("native-result-invalid");
    }
    if (!isBoundaryPayloadWithinLimit(decoded)) {
      throw new RangeError("native-result-too-large");
    }
    const outcome = nativeProgramsOutcomeSchema.safeParse(decoded);
    if (!outcome.success) {
      throw new TypeError("native-result-invalid");
    }
    if (!outcome.data.ok) {
      const messages: Record<
        typeof outcome.data.code,
        { message: string; retryable: boolean }
      > = {
        "not-found": {
          message:
            "Programs authority has not been initialized for this dynasty",
          retryable: false
        },
        conflict: {
          message: "Programs authority changed before this command committed",
          retryable: true
        },
        "validation-failed": {
          message: "The Programs command is not legal at this checkpoint",
          retryable: false
        },
        "atomic-authority-unavailable": {
          message:
            "This Programs command requires another authoritative domain in the same transaction",
          retryable: false
        },
        "future-schema": {
          message: "This Programs state uses a newer unsupported save schema",
          retryable: false
        },
        "native-failure": {
          message: "The Programs engine could not complete the command",
          retryable: true
        }
      };
      const detail = messages[outcome.data.code];
      const failure = new Error(detail.message);
      Object.assign(failure, {
        boundaryCode: outcome.data.code,
        retryable: detail.retryable
      });
      throw failure;
    }
    const result = programsCommandResultSchema.safeParse(outcome.data.result);
    if (!result.success || result.data.requestId !== requestIdFrom(command)) {
      throw new TypeError("native-result-invalid");
    }
    return { kind: "programs-command-completed", result: result.data };
  };

  const runDevelopmentCommand = async (
    command: DevelopmentCommand
  ): Promise<DevelopmentEvent> => {
    if (bindings.executeDevelopmentCommand === undefined) {
      throw new Error("native-development-unavailable");
    }
    const json = await bindings.executeDevelopmentCommand(
      JSON.stringify({
        kind: command.kind,
        contractVersion: command.contractVersion,
        request: command.request
      }),
      command.databasePath
    );
    let decoded: unknown;
    try {
      decoded = JSON.parse(json) as unknown;
    } catch {
      throw new TypeError("native-result-invalid");
    }
    if (!isBoundaryPayloadWithinLimit(decoded)) {
      throw new RangeError("native-result-too-large");
    }
    const outcome = nativeDevelopmentOutcomeSchema.safeParse(decoded);
    if (!outcome.success) {
      throw new TypeError("native-result-invalid");
    }
    if (!outcome.data.ok) {
      const messages: Record<
        typeof outcome.data.code,
        { message: string; retryable: boolean }
      > = {
        "not-found": {
          message:
            "Development authority has not been initialized for this dynasty",
          retryable: false
        },
        conflict: {
          message:
            "Development authority changed before this command committed",
          retryable: true
        },
        "validation-failed": {
          message: "The development command is not legal at this checkpoint",
          retryable: false
        },
        "future-schema": {
          message:
            "This development state uses a newer unsupported save schema",
          retryable: false
        },
        cancelled: {
          message: "The development command was cancelled at a safe checkpoint",
          retryable: true
        },
        "native-failure": {
          message: "The development engine could not complete the command",
          retryable: true
        }
      };
      const detail = messages[outcome.data.code];
      const failure = new Error(detail.message);
      Object.assign(failure, {
        boundaryCode: outcome.data.code,
        retryable: detail.retryable
      });
      throw failure;
    }
    const result = developmentCommandResultSchema.safeParse(
      outcome.data.result
    );
    if (!result.success || result.data.requestId !== requestIdFrom(command)) {
      throw new TypeError("native-result-invalid");
    }
    return { kind: "development-command-completed", result: result.data };
  };

  const runCareersCommand = async (
    command: CareersCommand
  ): Promise<CareersEvent> => {
    if (bindings.executeCareersCommand === undefined) {
      throw new Error("native-careers-unavailable");
    }
    const json = await bindings.executeCareersCommand(
      JSON.stringify({
        kind: command.kind,
        contractVersion: command.contractVersion,
        request: command.request
      }),
      command.databasePath
    );
    let decoded: unknown;
    try {
      decoded = JSON.parse(json) as unknown;
    } catch {
      throw new TypeError("native-result-invalid");
    }
    if (!isBoundaryPayloadWithinLimit(decoded)) {
      throw new RangeError("native-result-too-large");
    }
    const outcome = nativeCareersOutcomeSchema.safeParse(decoded);
    if (!outcome.success) throw new TypeError("native-result-invalid");
    if (!outcome.data.ok) {
      const failure = new Error(outcome.data.error.message);
      Object.assign(failure, {
        boundaryCode: outcome.data.error.code,
        retryable: outcome.data.error.retryable
      });
      throw failure;
    }
    const result = careersCommandResultSchema.safeParse(outcome.data.result);
    if (!result.success || result.data.requestId !== requestIdFrom(command)) {
      throw new TypeError("native-result-invalid");
    }
    return { kind: "careers-command-completed", result: result.data };
  };

  const runLiveGameCommand = async (
    command: LiveGameCommand
  ): Promise<LiveGameEvent> => {
    if (bindings.executeLiveGameCommand === undefined) {
      throw new Error("native-live-game-unavailable");
    }
    const nativeInput = {
      kind: command.kind,
      contractVersion: command.contractVersion,
      request: command.request
    };
    const json = await bindings.executeLiveGameCommand(
      JSON.stringify(nativeInput),
      command.databasePath
    );
    let decoded: unknown;
    try {
      decoded = JSON.parse(json) as unknown;
    } catch {
      throw new TypeError("native-result-invalid");
    }
    if (!isBoundaryPayloadWithinLimit(decoded)) {
      throw new RangeError("native-result-too-large");
    }
    const outcome = nativeDynastyOutcomeSchema.safeParse(decoded);
    if (!outcome.success) {
      throw new TypeError("native-result-invalid");
    }
    if (!outcome.data.ok) {
      const messages: Record<
        typeof outcome.data.code,
        { message: string; retryable: boolean }
      > = {
        "not-found": {
          message: "The live game session or persisted game was not found",
          retryable: false
        },
        conflict: {
          message:
            "The live game session changed or the command checkpoint has passed",
          retryable: true
        },
        "validation-failed": {
          message: "The live game operation failed authoritative validation",
          retryable: false
        },
        "future-schema": {
          message: "This dynasty was created by a newer unsupported version",
          retryable: false
        },
        cancelled: {
          message: "The live game operation was cancelled",
          retryable: true
        },
        "native-failure": {
          message: "The live game engine could not complete the operation",
          retryable: true
        }
      };
      const detail = messages[outcome.data.code];
      const failure = new Error(detail.message);
      Object.assign(failure, {
        boundaryCode: outcome.data.code,
        retryable: detail.retryable
      });
      throw failure;
    }

    const requestId = command.request.requestId;
    switch (command.kind) {
      case "load-game-plan": {
        const result = loadGamePlanResultSchema.safeParse(outcome.data.result);
        if (
          !result.success ||
          result.data.requestId !== requestId ||
          result.data.gamePlan.programId !== command.request.programId
        ) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "game-plan-loaded", result: result.data };
      }
      case "save-game-plan": {
        const result = saveGamePlanResultSchema.safeParse(outcome.data.result);
        if (
          !result.success ||
          result.data.requestId !== requestId ||
          result.data.gamePlan.programId !== command.request.programId ||
          result.data.gamePlan.seasonId !== command.request.seasonId ||
          result.data.gamePlan.revision !== command.request.expectedRevision + 1
        ) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "game-plan-saved", result: result.data };
      }
      case "start-live-game-session": {
        const result = startLiveGameSessionResultSchema.safeParse(
          outcome.data.result
        );
        if (
          !result.success ||
          result.data.requestId !== requestId ||
          result.data.session.mode !== command.request.mode ||
          result.data.session.controlledProgramId !==
            command.request.programId ||
          result.data.session.game.gameId !== command.request.gameId
        ) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "live-game-session-started", result: result.data };
      }
      case "resume-live-game-session": {
        const result = resumeLiveGameSessionResultSchema.safeParse(
          outcome.data.result
        );
        if (
          !result.success ||
          result.data.requestId !== requestId ||
          result.data.session.sessionId !== command.request.sessionId ||
          result.data.session.snapshotDigest !==
            command.request.expectedSnapshotDigest
        ) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "live-game-session-resumed", result: result.data };
      }
      case "advance-live-game-session": {
        const result = advanceLiveGameSessionResultSchema.safeParse(
          outcome.data.result
        );
        if (
          !result.success ||
          result.data.requestId !== requestId ||
          result.data.session.sessionId !== command.request.sessionId
        ) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "live-game-session-advanced", result: result.data };
      }
      case "apply-live-game-command": {
        const result = applyLiveGameCommandResultSchema.safeParse(
          outcome.data.result
        );
        if (
          !result.success ||
          result.data.requestId !== requestId ||
          result.data.commandId !== command.request.commandId ||
          result.data.session.sessionId !== command.request.sessionId
        ) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "live-game-command-applied", result: result.data };
      }
      case "close-live-game-session": {
        const result = closeLiveGameSessionResultSchema.safeParse(
          outcome.data.result
        );
        if (
          !result.success ||
          result.data.requestId !== requestId ||
          result.data.sessionId !== command.request.sessionId
        ) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "live-game-session-closed", result: result.data };
      }
      case "finish-live-game-session": {
        const result = finishLiveGameSessionResultSchema.safeParse(
          outcome.data.result
        );
        if (
          !result.success ||
          result.data.requestId !== requestId ||
          result.data.session.sessionId !== command.request.sessionId ||
          result.data.analytics.game.gameId !== result.data.session.game.gameId
        ) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "live-game-session-finished", result: result.data };
      }
      case "get-game-analytics": {
        const result = getGameAnalyticsResultSchema.safeParse(
          outcome.data.result
        );
        if (
          !result.success ||
          result.data.requestId !== requestId ||
          result.data.analytics.game.gameId !== command.request.gameId
        ) {
          throw new TypeError("native-result-invalid");
        }
        return { kind: "game-analytics-loaded", result: result.data };
      }
    }
  };

  const isLiveGameCommand = (
    command:
      | DynastyCommand
      | LiveGameCommand
      | RecruitingCommand
      | EconomyCommand
      | ProgramsCommand
      | DevelopmentCommand
      | CareersCommand
      | PlayerStatisticsCommand
  ): command is LiveGameCommand =>
    command.kind === "load-game-plan" ||
    command.kind === "save-game-plan" ||
    command.kind === "start-live-game-session" ||
    command.kind === "resume-live-game-session" ||
    command.kind === "advance-live-game-session" ||
    command.kind === "apply-live-game-command" ||
    command.kind === "close-live-game-session" ||
    command.kind === "finish-live-game-session" ||
    command.kind === "get-game-analytics";

  const isRecruitingCommand = (
    command:
      | DynastyCommand
      | LiveGameCommand
      | RecruitingCommand
      | EconomyCommand
      | ProgramsCommand
      | DevelopmentCommand
      | CareersCommand
      | PlayerStatisticsCommand
  ): command is RecruitingCommand =>
    command.kind === "initialize-recruiting" ||
    command.kind === "load-recruiting-board" ||
    command.kind === "add-to-board" ||
    command.kind === "remove-from-board" ||
    command.kind === "set-board-priority" ||
    command.kind === "allocate-attention" ||
    command.kind === "scout-prospect" ||
    command.kind === "schedule-visit" ||
    command.kind === "complete-visit" ||
    command.kind === "advance-recruiting-week" ||
    command.kind === "request-offer";

  const isEconomyCommand = (
    command:
      | DynastyCommand
      | LiveGameCommand
      | RecruitingCommand
      | EconomyCommand
      | ProgramsCommand
      | DevelopmentCommand
      | CareersCommand
      | PlayerStatisticsCommand
  ): command is EconomyCommand =>
    command.kind === "initialize-economy" ||
    command.kind === "load-economy" ||
    command.kind === "sign-agreement" ||
    command.kind === "pay-agreement-year" ||
    command.kind === "sign-endorsement" ||
    command.kind === "advance-endorsement-market" ||
    command.kind === "complete-transfer" ||
    command.kind === "cut-player" ||
    command.kind === "record-coach-departure" ||
    command.kind === "advance-economy-season" ||
    command.kind === "quote-buyout";

  const isProgramsCommand = (
    command:
      | DynastyCommand
      | LiveGameCommand
      | RecruitingCommand
      | EconomyCommand
      | ProgramsCommand
      | DevelopmentCommand
      | CareersCommand
      | PlayerStatisticsCommand
  ): command is ProgramsCommand =>
    command.kind === "load-programs" ||
    command.kind === "submit-booster-request" ||
    command.kind === "apply-programs-action" ||
    command.kind === "apply-institutional-action";

  const isDevelopmentCommand = (
    command:
      | DynastyCommand
      | LiveGameCommand
      | RecruitingCommand
      | EconomyCommand
      | ProgramsCommand
      | DevelopmentCommand
      | CareersCommand
      | PlayerStatisticsCommand
  ): command is DevelopmentCommand =>
    command.kind === "initialize-development" ||
    command.kind === "load-development" ||
    command.kind === "set-training-plan" ||
    command.kind === "run-development-checkpoint" ||
    command.kind === "record-shared-floor" ||
    command.kind === "run-people-checkpoint" ||
    command.kind === "run-recovery-checkpoint";

  const isCareersCommand = (
    command:
      | DynastyCommand
      | LiveGameCommand
      | RecruitingCommand
      | EconomyCommand
      | ProgramsCommand
      | DevelopmentCommand
      | CareersCommand
      | PlayerStatisticsCommand
  ): command is CareersCommand =>
    command.kind === "initialize-careers" ||
    command.kind === "load-careers" ||
    command.kind === "evaluate-transfer-risk" ||
    command.kind === "apply-careers-action";

  const isPlayerStatisticsCommand = (
    command:
      | DynastyCommand
      | LiveGameCommand
      | RecruitingCommand
      | EconomyCommand
      | ProgramsCommand
      | DevelopmentCommand
      | CareersCommand
      | PlayerStatisticsCommand
  ): command is PlayerStatisticsCommand =>
    command.kind === "load-player-season-statistics";

  const isStorageCommand = (
    command: Exclude<
      import("@cbb/contracts").UtilityCommand,
      { kind: "cancel" }
    >
  ): command is StorageCommand =>
    command.kind === "create-save-backup" ||
    command.kind === "list-save-backups" ||
    command.kind === "verify-save-backup" ||
    command.kind === "preview-save-restore" ||
    command.kind === "restore-latest-save-backup" ||
    command.kind === "scan-save-recovery";

  const isEditorPackCommand = (
    command: Exclude<UtilityCommand, { kind: "cancel" }>
  ): command is EditorPackCommand =>
    command.kind === "load-editor-pack-authority" ||
    command.kind === "preview-editor-pack" ||
    command.kind === "decide-editor-pack";

  const handleWork = async (input: unknown): Promise<void> => {
    const requestId = requestIdFrom(input);
    const operationLabel =
      typeof input === "object" &&
      input !== null &&
      "kind" in input &&
      typeof input.kind === "string" &&
      (input.kind.includes("backup") || input.kind.includes("recovery"))
        ? "Save backup"
        : "Simulation";
    const isEditorInput =
      typeof input === "object" &&
      input !== null &&
      "kind" in input &&
      (input.kind === "load-editor-pack-authority" ||
        input.kind === "preview-editor-pack" ||
        input.kind === "decide-editor-pack");
    if (
      !(isEditorInput
        ? isEditorPackPayloadWithinLimit(input)
        : isBoundaryPayloadWithinLimit(input))
    ) {
      fail(
        requestId,
        "payload-too-large",
        `${operationLabel} request exceeded the boundary payload limit`
      );
      return;
    }
    if (
      typeof input === "object" &&
      input !== null &&
      "contractVersion" in input &&
      input.contractVersion !== CONTRACT_VERSION
    ) {
      fail(
        requestId,
        "unsupported-version",
        `${operationLabel} request used an unsupported contract version`
      );
      return;
    }

    const parsed = utilityCommandSchema.safeParse(input);
    if (!parsed.success || parsed.data.kind === "cancel") {
      fail(
        requestId,
        "invalid-request",
        `${operationLabel} request did not match the versioned command contract`
      );
      return;
    }
    const command = parsed.data;
    const commandRequestId = requestIdFrom(command);
    activeRequestId = commandRequestId;

    try {
      if (isStorageCommand(command)) {
        post(await runStorageCommand(command));
        terminal = true;
        return;
      }
      if (isEditorPackCommand(command)) {
        post(await runEditorPackCommand(command));
        terminal = true;
        return;
      }
      if (
        command.kind !== "simulate-game" &&
        command.kind !== "simulate-game-batch"
      ) {
        const event = isPlayerStatisticsCommand(command)
          ? await runPlayerStatisticsCommand(command)
          : isLiveGameCommand(command)
            ? await runLiveGameCommand(command)
            : isRecruitingCommand(command)
              ? await runRecruitingCommand(command)
              : isEconomyCommand(command)
                ? await runEconomyCommand(command)
                : isProgramsCommand(command)
                  ? await runProgramsCommand(command)
                  : isDevelopmentCommand(command)
                    ? await runDevelopmentCommand(command)
                    : isCareersCommand(command)
                      ? await runCareersCommand(command)
                      : await runDynastyCommand(command);
        post(event);
        terminal = true;
        return;
      }
      if (command.kind === "simulate-game") {
        const total = 1;
        activeTotal = total;
        post(
          progressEvent(
            commandRequestId,
            "queued",
            0,
            total,
            "Simulation request accepted"
          )
        );
        if (cancelAtCheckpoint(commandRequestId, 0, total)) {
          return;
        }
        post(
          progressEvent(
            commandRequestId,
            "simulating",
            0,
            total,
            "Resolving game on the simulation floor"
          )
        );
        const result = await runNativeGame(
          command.request,
          command.databasePath
        );
        activeCompleted = 1;
        if (cancelAtCheckpoint(commandRequestId, 1, total)) {
          return;
        }
        post(
          progressEvent(
            commandRequestId,
            "complete",
            1,
            total,
            "Game result committed"
          )
        );
        post({ kind: "completed", result });
        terminal = true;
        return;
      }

      const total = command.request.games.length;
      activeTotal = total;
      const results: SimulateGameResult[] = [];
      post(
        progressEvent(
          commandRequestId,
          "queued",
          0,
          total,
          "Simulation batch accepted"
        )
      );
      for (const game of command.request.games) {
        if (cancelAtCheckpoint(commandRequestId, results.length, total)) {
          return;
        }
        post(
          progressEvent(
            commandRequestId,
            "simulating",
            results.length,
            total,
            `Resolving game ${results.length + 1} of ${total}`
          )
        );
        results.push(await runNativeGame(game, command.databasePath));
        activeCompleted = results.length;
        post(
          progressEvent(
            commandRequestId,
            "persisting",
            results.length,
            total,
            `Committed checkpoint ${results.length} of ${total}`
          )
        );
      }
      if (cancelAtCheckpoint(commandRequestId, results.length, total)) {
        return;
      }
      post(
        progressEvent(
          commandRequestId,
          "complete",
          total,
          total,
          "Simulation batch committed"
        )
      );
      post({
        kind: "batch-completed",
        result: {
          contractVersion: CONTRACT_VERSION,
          requestId: commandRequestId,
          results
        }
      });
      terminal = true;
    } catch (error) {
      if (
        error instanceof RangeError &&
        error.message === "native-result-too-large"
      ) {
        fail(
          commandRequestId,
          "payload-too-large",
          "Simulation engine returned an oversized result"
        );
        return;
      }
      if (
        error instanceof TypeError &&
        error.message === "native-result-invalid"
      ) {
        fail(
          commandRequestId,
          "protocol-error",
          "Simulation engine returned an invalid or mismatched result"
        );
        return;
      }
      if (
        error instanceof Error &&
        "boundaryCode" in error &&
        typeof error.boundaryCode === "string"
      ) {
        fail(
          commandRequestId,
          error.boundaryCode as BoundaryErrorCode,
          error.message,
          "retryable" in error && error.retryable === true
        );
        return;
      }
      fail(
        commandRequestId,
        "native-failure",
        "Simulation engine could not complete the request",
        true
      );
    }
  };

  port.on("message", (message) => {
    const input = message.data;
    const cancellation = simulationCommandSchema.safeParse(input);
    if (cancellation.success && cancellation.data.kind === "cancel") {
      if (
        !terminal &&
        activeRequestId !== undefined &&
        cancellation.data.requestId === activeRequestId
      ) {
        cancellationRequested = true;
        post(
          progressEvent(
            activeRequestId,
            "cancelling",
            activeCompleted,
            activeTotal,
            "Cancellation requested; waiting for a safe checkpoint"
          )
        );
      }
      return;
    }

    if (activeRequestId !== undefined) {
      fail(
        activeRequestId,
        "protocol-error",
        "Utility channel received more than one work request"
      );
      return;
    }
    void handleWork(input);
  });
  port.on("close", () => {
    cancellationRequested = true;
  });
  port.start();
}
