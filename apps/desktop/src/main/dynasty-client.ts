import {
  CONTRACT_VERSION,
  type AdvanceCalendarRequest,
  type AdvanceCalendarResult,
  type AdvanceOrchestrationWindowRequest,
  type AdvanceOrchestrationWindowResult,
  type ConfigureDynastyControlRequest,
  type ConfigureDynastyControlResult,
  type CreateDynastyRequest,
  type CreateDynastyResult,
  type DynastyCommand,
  type DynastyEvent,
  type GetProgramRosterRequest,
  type GetProgramRosterResult,
  type ListProgramsRequest,
  type ListProgramsResult,
  type LoadDynastySummaryRequest,
  type LoadDynastySummaryResult,
  type LoadLeagueSnapshotRequest,
  type LoadLeagueSnapshotResult,
  type LoadLeagueMemoryPageResult,
  type LeagueMemoryCommandResult,
  type SetLeagueMemoryReadRequest,
  type SyncLeagueMemoryRequest,
  type LoadPostseasonHistoryRequest,
  type LoadPostseasonHistoryResult,
  type InitializeOrchestrationRequest,
  type InitializeOrchestrationResult,
  type LoadOrchestrationRequest,
  type LoadOrchestrationResult,
  type LoadWeekDashboardRequest,
  type LoadWeekDashboardResult,
  type UpdateProgramRotationRequest,
  type UpdateProgramRotationResult,
  advanceCalendarRequestSchema,
  advanceOrchestrationWindowRequestSchema,
  configureDynastyControlRequestSchema,
  createDynastyRequestSchema,
  dynastyEventSchema,
  getProgramRosterRequestSchema,
  isBoundaryPayloadWithinLimit,
  listProgramsRequestSchema,
  loadDynastySummaryRequestSchema,
  loadLeagueSnapshotRequestSchema,
  loadLeagueMemoryPageRequestSchema,
  setLeagueMemoryReadRequestSchema,
  syncLeagueMemoryRequestSchema,
  loadPostseasonHistoryRequestSchema,
  initializeOrchestrationRequestSchema,
  loadOrchestrationRequestSchema,
  loadWeekDashboardRequestSchema,
  updateProgramRotationRequestSchema
} from "@cbb/contracts";
import {
  app,
  MessageChannelMain,
  type UtilityProcess,
  utilityProcess
} from "electron";
import { join } from "node:path";

import {
  type OperationPort,
  type OperationRuntime,
  type OperationUtility,
  SimulationBoundaryError
} from "./operation-client.js";
import { assertUtilityIntegrationControlAllowed } from "./utility-integration-guard.js";
import type { UtilityProcessManager } from "./utility-process-manager.js";

const OPERATION_TIMEOUT_MILLISECONDS = 60_000;

export interface DynastyClientOptions {
  utilityHostPath?: string | undefined;
  utilityManager?: UtilityProcessManager | undefined;
}

function requestIdOfEvent(event: DynastyEvent): string {
  return event.kind === "failed" ? event.requestId : event.result.requestId;
}

export class DynastyClient {
  readonly #databasePath: string;
  readonly #runtime: OperationRuntime;
  readonly #utilityHostPath: string;
  readonly #utilityManager: UtilityProcessManager | undefined;
  readonly #pending = new Map<string, () => void>();
  #disposed = false;
  #utility: UtilityProcess | undefined;

  constructor(databasePath: string, options: DynastyClientOptions = {}) {
    if (options.utilityHostPath !== undefined) {
      this.#assertIntegrationControlAllowed();
    }
    this.#databasePath = databasePath;
    this.#utilityManager = options.utilityManager;
    this.#utilityHostPath =
      options.utilityHostPath ?? join(__dirname, "utility-host.cjs");
    this.#runtime = {
      getUtility: () => this.#getUtility() as unknown as OperationUtility,
      createChannel: () => {
        const channel = new MessageChannelMain();
        return {
          port1: channel.port1 as unknown as OperationPort,
          port2: channel.port2
        };
      },
      utilityUnavailable: (utility) => {
        const child = utility as unknown as UtilityProcess;
        if (this.#utilityManager !== undefined) {
          this.#utilityManager.unavailable(child);
          return;
        }
        if (this.#utility !== child) {
          return;
        }
        this.#utility = undefined;
        if (child.pid !== undefined) {
          child.kill();
        }
      },
      setTimer: (callback, milliseconds) => setTimeout(callback, milliseconds),
      clearTimer: (timer) => clearTimeout(timer as NodeJS.Timeout)
    };
  }

  createDynasty(input: unknown): Promise<CreateDynastyResult> {
    const request = createDynastyRequestSchema.parse(input);
    return this.#run("create-dynasty", request, "dynasty-created", (event) => {
      if (event.kind !== "dynasty-created") {
        throw this.#protocolError(request.requestId);
      }
      return event.result;
    });
  }

  configureControl(input: unknown): Promise<ConfigureDynastyControlResult> {
    const request = configureDynastyControlRequestSchema.parse(input);
    return this.#run(
      "configure-dynasty-control",
      request,
      "dynasty-control-configured",
      (event) => {
        if (event.kind !== "dynasty-control-configured") {
          throw this.#protocolError(request.requestId);
        }
        return event.result;
      }
    );
  }

  loadSummary(input: unknown): Promise<LoadDynastySummaryResult> {
    const request = loadDynastySummaryRequestSchema.parse(input);
    return this.#run(
      "load-dynasty-summary",
      request,
      "dynasty-summary-loaded",
      (event) => {
        if (event.kind !== "dynasty-summary-loaded") {
          throw this.#protocolError(request.requestId);
        }
        return event.result;
      }
    );
  }

  loadWeekDashboard(input: unknown): Promise<LoadWeekDashboardResult> {
    const request = loadWeekDashboardRequestSchema.parse(input);
    return this.#run(
      "load-week-dashboard",
      request,
      "week-dashboard-loaded",
      (event) => {
        if (event.kind !== "week-dashboard-loaded") {
          throw this.#protocolError(request.requestId);
        }
        return event.result;
      }
    );
  }

  loadLeagueSnapshot(input: unknown): Promise<LoadLeagueSnapshotResult> {
    const request = loadLeagueSnapshotRequestSchema.parse(input);
    return this.#run(
      "load-league-snapshot",
      request,
      "league-snapshot-loaded",
      (event) => {
        if (event.kind !== "league-snapshot-loaded") {
          throw this.#protocolError(request.requestId);
        }
        return event.result;
      }
    );
  }

  loadLeagueMemoryPage(input: unknown): Promise<LoadLeagueMemoryPageResult> {
    const request = loadLeagueMemoryPageRequestSchema.parse(input);
    return this.#run(
      "load-league-memory-page",
      request,
      "league-memory-page-loaded",
      (event) => {
        if (event.kind !== "league-memory-page-loaded") {
          throw this.#protocolError(request.requestId);
        }
        return event.result;
      }
    );
  }

  syncLeagueMemory(input: unknown): Promise<LeagueMemoryCommandResult> {
    const request = syncLeagueMemoryRequestSchema.parse(input);
    return this.#run(
      "sync-league-memory",
      request as SyncLeagueMemoryRequest,
      "league-memory-updated",
      (event) => {
        if (event.kind !== "league-memory-updated") {
          throw this.#protocolError(request.requestId);
        }
        return event.result;
      }
    );
  }

  setLeagueMemoryRead(input: unknown): Promise<LeagueMemoryCommandResult> {
    const request = setLeagueMemoryReadRequestSchema.parse(input);
    return this.#run(
      "set-league-memory-read",
      request as SetLeagueMemoryReadRequest,
      "league-memory-updated",
      (event) => {
        if (event.kind !== "league-memory-updated") {
          throw this.#protocolError(request.requestId);
        }
        return event.result;
      }
    );
  }

  loadPostseasonHistory(input: unknown): Promise<LoadPostseasonHistoryResult> {
    const request = loadPostseasonHistoryRequestSchema.parse(input);
    return this.#run(
      "load-postseason-history",
      request,
      "postseason-history-loaded",
      (event) => {
        if (event.kind !== "postseason-history-loaded") {
          throw this.#protocolError(request.requestId);
        }
        return event.result;
      }
    );
  }

  listPrograms(input: unknown): Promise<ListProgramsResult> {
    const request = listProgramsRequestSchema.parse(input);
    return this.#run("list-programs", request, "programs-listed", (event) => {
      if (event.kind !== "programs-listed") {
        throw this.#protocolError(request.requestId);
      }
      return event.result;
    });
  }

  getProgramRoster(input: unknown): Promise<GetProgramRosterResult> {
    const request = getProgramRosterRequestSchema.parse(input);
    return this.#run(
      "get-program-roster",
      request,
      "program-roster-loaded",
      (event) => {
        if (event.kind !== "program-roster-loaded") {
          throw this.#protocolError(request.requestId);
        }
        return event.result;
      }
    );
  }

  updateProgramRotation(input: unknown): Promise<UpdateProgramRotationResult> {
    const request = updateProgramRotationRequestSchema.parse(input);
    return this.#run(
      "update-program-rotation",
      request,
      "program-rotation-updated",
      (event) => {
        if (event.kind !== "program-rotation-updated") {
          throw this.#protocolError(request.requestId);
        }
        return event.result;
      }
    );
  }

  advanceCalendar(input: unknown): Promise<AdvanceCalendarResult> {
    const request = advanceCalendarRequestSchema.parse(input);
    return this.#run(
      "advance-calendar",
      request,
      "calendar-advanced",
      (event) => {
        if (event.kind !== "calendar-advanced") {
          throw this.#protocolError(request.requestId);
        }
        return event.result;
      }
    );
  }

  initializeOrchestration(
    input: unknown
  ): Promise<InitializeOrchestrationResult> {
    const request = initializeOrchestrationRequestSchema.parse(input);
    return this.#run(
      "initialize-orchestration",
      request,
      "orchestration-initialized",
      (event) => {
        if (event.kind !== "orchestration-initialized") {
          throw this.#protocolError(request.requestId);
        }
        return event.result;
      }
    );
  }

  loadOrchestration(input: unknown): Promise<LoadOrchestrationResult> {
    const request = loadOrchestrationRequestSchema.parse(input);
    return this.#run(
      "load-orchestration",
      request,
      "orchestration-loaded",
      (event) => {
        if (event.kind !== "orchestration-loaded") {
          throw this.#protocolError(request.requestId);
        }
        return event.result;
      }
    );
  }

  advanceOrchestrationWindow(
    input: unknown
  ): Promise<AdvanceOrchestrationWindowResult> {
    const request = advanceOrchestrationWindowRequestSchema.parse(input);
    return this.#run(
      "advance-orchestration-window",
      request,
      "orchestration-window-advanced",
      (event) => {
        if (event.kind !== "orchestration-window-advanced") {
          throw this.#protocolError(request.requestId);
        }
        return event.result;
      }
    );
  }

  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    for (const rejectDisposed of [...this.#pending.values()]) {
      rejectDisposed();
    }
    this.#pending.clear();
    if (this.#utilityManager === undefined) {
      this.#utility?.kill();
    }
    this.#utility = undefined;
  }

  utilityProcessIdForIntegrationTest(): number | undefined {
    this.#assertIntegrationControlAllowed();
    return this.#utilityManager?.processId() ?? this.#utility?.pid;
  }

  #run<TRequest extends { contractVersion: 1; requestId: string }, TResult>(
    kind: DynastyCommand["kind"],
    request: TRequest,
    expectedTerminal: Exclude<DynastyEvent["kind"], "failed">,
    readResult: (event: DynastyEvent) => TResult
  ): Promise<TResult> {
    if (this.#disposed) {
      return Promise.reject(
        new SimulationBoundaryError({
          errorVersion: 1,
          contractVersion: CONTRACT_VERSION,
          requestId: request.requestId,
          code: "disposed",
          message: "Dynasty client is no longer available",
          retryable: false
        })
      );
    }
    if (this.#pending.has(request.requestId)) {
      return Promise.reject(
        new SimulationBoundaryError({
          errorVersion: 1,
          contractVersion: CONTRACT_VERSION,
          requestId: request.requestId,
          code: "duplicate-request",
          message: "A dynasty operation already uses this request ID",
          retryable: false
        })
      );
    }
    const command = {
      kind,
      contractVersion: CONTRACT_VERSION,
      databasePath: this.#databasePath,
      request
    } as DynastyCommand;
    if (!isBoundaryPayloadWithinLimit(command)) {
      return Promise.reject(
        new SimulationBoundaryError({
          errorVersion: 1,
          contractVersion: CONTRACT_VERSION,
          requestId: request.requestId,
          code: "payload-too-large",
          message: "Dynasty operation exceeded the boundary payload limit",
          retryable: false
        })
      );
    }

    const child = this.#runtime.getUtility();
    const { port1, port2 } = this.#runtime.createChannel();

    return new Promise<TResult>((resolve, reject) => {
      let finished = false;
      let timer: unknown;
      const cleanup = (): void => {
        if (finished) {
          return;
        }
        finished = true;
        try {
          this.#runtime.clearTimer(timer);
        } catch {
          // Cleanup continues if an injected timer backend is unavailable.
        }
        try {
          child.off("exit", onUtilityExit);
        } catch {
          // The utility may already have exited.
        }
        try {
          port1.off("message", onMessage);
          port1.off("close", onPortClose);
        } catch {
          // The response port may already have dropped its listeners.
        }
        try {
          port1.close();
        } catch {
          // Closing an already-closed response port still completes cleanup.
        }
        this.#pending.delete(request.requestId);
      };
      const fail = (error: SimulationBoundaryError): void => {
        cleanup();
        reject(error);
      };
      const rejectDisposed = (): void => {
        fail(
          new SimulationBoundaryError({
            errorVersion: 1,
            contractVersion: CONTRACT_VERSION,
            requestId: request.requestId,
            code: "disposed",
            message: "Dynasty client was disposed while work was running",
            retryable: false
          })
        );
      };
      const unavailableError = (message: string): SimulationBoundaryError =>
        new SimulationBoundaryError({
          errorVersion: 1,
          contractVersion: CONTRACT_VERSION,
          requestId: request.requestId,
          code: "utility-exited",
          message,
          retryable: true
        });
      const onUtilityExit = (code: number): void => {
        try {
          this.#runtime.utilityUnavailable(child);
        } catch {
          // The boundary rejection remains authoritative if cleanup also fails.
        }
        fail(
          unavailableError(`Dynasty utility exited unexpectedly (code ${code})`)
        );
      };
      const onPortClose = (): void => {
        try {
          this.#runtime.utilityUnavailable(child);
        } catch {
          // The boundary rejection remains authoritative if cleanup also fails.
        }
        fail(
          unavailableError(
            "Dynasty utility closed its response channel unexpectedly"
          )
        );
      };
      const onMessage = (message: { data: unknown }): void => {
        if (!isBoundaryPayloadWithinLimit(message.data)) {
          fail(
            new SimulationBoundaryError({
              errorVersion: 1,
              contractVersion: CONTRACT_VERSION,
              requestId: request.requestId,
              code: "payload-too-large",
              message: "Dynasty utility response exceeded the payload limit",
              retryable: false
            })
          );
          return;
        }
        const parsed = dynastyEventSchema.safeParse(message.data);
        if (
          !parsed.success ||
          requestIdOfEvent(parsed.data) !== request.requestId
        ) {
          fail(this.#protocolError(request.requestId));
          return;
        }
        const event = parsed.data;
        if (event.kind === "failed") {
          fail(new SimulationBoundaryError(event.error));
          return;
        }
        if (event.kind !== expectedTerminal) {
          fail(this.#protocolError(request.requestId));
          return;
        }
        try {
          const result = readResult(event);
          cleanup();
          resolve(result);
        } catch {
          fail(this.#protocolError(request.requestId));
        }
      };

      this.#pending.set(request.requestId, rejectDisposed);
      child.once("exit", onUtilityExit);
      port1.on("message", onMessage);
      port1.on("close", onPortClose);
      port1.start();
      timer = this.#runtime.setTimer(() => {
        fail(
          new SimulationBoundaryError({
            errorVersion: 1,
            contractVersion: CONTRACT_VERSION,
            requestId: request.requestId,
            code: "timeout",
            message: "Dynasty utility did not respond before the deadline",
            retryable: true
          })
        );
      }, OPERATION_TIMEOUT_MILLISECONDS);

      try {
        child.postMessage({ kind: "cbb:connect" }, [port2]);
        port1.postMessage(command);
      } catch {
        fail(
          unavailableError("Dynasty utility could not accept the operation")
        );
      }
    });
  }

  #protocolError(requestId: string): SimulationBoundaryError {
    return new SimulationBoundaryError({
      errorVersion: 1,
      contractVersion: CONTRACT_VERSION,
      requestId,
      code: "protocol-error",
      message: "Dynasty utility returned an invalid or mismatched response",
      retryable: false
    });
  }

  #assertIntegrationControlAllowed(): void {
    assertUtilityIntegrationControlAllowed({
      enabled: process.env.CBB_UTILITY_PROCESS_INTEGRATION,
      isPackaged: app.isPackaged,
      nodeEnvironment: process.env.NODE_ENV
    });
  }

  #getUtility(): UtilityProcess {
    if (this.#utilityManager !== undefined) {
      return this.#utilityManager.getUtility();
    }
    if (this.#utility !== undefined) {
      return this.#utility;
    }
    const child = utilityProcess.fork(this.#utilityHostPath, [], {
      serviceName: "CBB Dynasty data host"
    });
    child.on("exit", () => {
      if (this.#utility === child) {
        this.#utility = undefined;
      }
    });
    this.#utility = child;
    return child;
  }
}

export type DynastyRequest =
  | CreateDynastyRequest
  | ConfigureDynastyControlRequest
  | LoadDynastySummaryRequest
  | LoadLeagueSnapshotRequest
  | LoadPostseasonHistoryRequest
  | LoadWeekDashboardRequest
  | ListProgramsRequest
  | GetProgramRosterRequest
  | UpdateProgramRotationRequest
  | AdvanceCalendarRequest
  | InitializeOrchestrationRequest
  | LoadOrchestrationRequest
  | AdvanceOrchestrationWindowRequest;
