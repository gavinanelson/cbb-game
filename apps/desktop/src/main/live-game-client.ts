import {
  CONTRACT_VERSION,
  type AdvanceLiveGameSessionRequest,
  type AdvanceLiveGameSessionResult,
  type ApplyLiveGameCommandRequest,
  type ApplyLiveGameCommandResult,
  type CloseLiveGameSessionRequest,
  type CloseLiveGameSessionResult,
  type FinishLiveGameSessionRequest,
  type FinishLiveGameSessionResult,
  type GetGameAnalyticsRequest,
  type GetGameAnalyticsResult,
  type LoadGamePlanResult,
  type LiveGameCommand,
  type LiveGameEvent,
  type ResumeLiveGameSessionRequest,
  type ResumeLiveGameSessionResult,
  type SaveGamePlanResult,
  type StartLiveGameSessionRequest,
  type StartLiveGameSessionResult,
  advanceLiveGameSessionRequestSchema,
  applyLiveGameCommandRequestSchema,
  closeLiveGameSessionRequestSchema,
  finishLiveGameSessionRequestSchema,
  getGameAnalyticsRequestSchema,
  isBoundaryPayloadWithinLimit,
  loadGamePlanRequestSchema,
  liveGameEventSchema,
  resumeLiveGameSessionRequestSchema,
  saveGamePlanRequestSchema,
  startLiveGameSessionRequestSchema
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

export interface LiveGameClientOptions {
  utilityHostPath?: string | undefined;
  utilityManager?: UtilityProcessManager | undefined;
}

function requestIdOfEvent(event: LiveGameEvent): string {
  return event.kind === "failed" ? event.requestId : event.result.requestId;
}

export class LiveGameClient {
  readonly #databasePath: string;
  readonly #runtime: OperationRuntime;
  readonly #utilityHostPath: string;
  readonly #utilityManager: UtilityProcessManager | undefined;
  readonly #pending = new Map<string, () => void>();
  #disposed = false;
  #utility: UtilityProcess | undefined;

  constructor(databasePath: string, options: LiveGameClientOptions = {}) {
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

  loadGamePlan(input: unknown): Promise<LoadGamePlanResult> {
    const request = loadGamePlanRequestSchema.parse(input);
    return this.#run("load-game-plan", request, "game-plan-loaded", (event) => {
      if (event.kind !== "game-plan-loaded") {
        throw this.#protocolError(request.requestId);
      }
      return event.result;
    });
  }

  saveGamePlan(input: unknown): Promise<SaveGamePlanResult> {
    const request = saveGamePlanRequestSchema.parse(input);
    return this.#run("save-game-plan", request, "game-plan-saved", (event) => {
      if (event.kind !== "game-plan-saved") {
        throw this.#protocolError(request.requestId);
      }
      return event.result;
    });
  }

  startSession(input: unknown): Promise<StartLiveGameSessionResult> {
    const request = startLiveGameSessionRequestSchema.parse(input);
    return this.#run(
      "start-live-game-session",
      request,
      "live-game-session-started",
      (event) => {
        if (event.kind !== "live-game-session-started") {
          throw this.#protocolError(request.requestId);
        }
        return event.result;
      }
    );
  }

  resumeSession(input: unknown): Promise<ResumeLiveGameSessionResult> {
    const request = resumeLiveGameSessionRequestSchema.parse(input);
    return this.#run(
      "resume-live-game-session",
      request,
      "live-game-session-resumed",
      (event) => {
        if (event.kind !== "live-game-session-resumed") {
          throw this.#protocolError(request.requestId);
        }
        return event.result;
      }
    );
  }

  advanceSession(input: unknown): Promise<AdvanceLiveGameSessionResult> {
    const request = advanceLiveGameSessionRequestSchema.parse(input);
    return this.#run(
      "advance-live-game-session",
      request,
      "live-game-session-advanced",
      (event) => {
        if (event.kind !== "live-game-session-advanced") {
          throw this.#protocolError(request.requestId);
        }
        return event.result;
      }
    );
  }

  applyCommand(input: unknown): Promise<ApplyLiveGameCommandResult> {
    const request = applyLiveGameCommandRequestSchema.parse(input);
    return this.#run(
      "apply-live-game-command",
      request,
      "live-game-command-applied",
      (event) => {
        if (event.kind !== "live-game-command-applied") {
          throw this.#protocolError(request.requestId);
        }
        return event.result;
      }
    );
  }

  closeSession(input: unknown): Promise<CloseLiveGameSessionResult> {
    const request = closeLiveGameSessionRequestSchema.parse(input);
    return this.#run(
      "close-live-game-session",
      request,
      "live-game-session-closed",
      (event) => {
        if (event.kind !== "live-game-session-closed") {
          throw this.#protocolError(request.requestId);
        }
        return event.result;
      }
    );
  }

  finishSession(input: unknown): Promise<FinishLiveGameSessionResult> {
    const request = finishLiveGameSessionRequestSchema.parse(input);
    return this.#run(
      "finish-live-game-session",
      request,
      "live-game-session-finished",
      (event) => {
        if (event.kind !== "live-game-session-finished") {
          throw this.#protocolError(request.requestId);
        }
        return event.result;
      }
    );
  }

  getAnalytics(input: unknown): Promise<GetGameAnalyticsResult> {
    const request = getGameAnalyticsRequestSchema.parse(input);
    return this.#run(
      "get-game-analytics",
      request,
      "game-analytics-loaded",
      (event) => {
        if (event.kind !== "game-analytics-loaded") {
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

  terminateUtilityForIntegrationTest(): void {
    this.#assertIntegrationControlAllowed();
    if (
      this.#utilityManager !== undefined &&
      this.#utilityManager.processId() !== undefined
    ) {
      this.#utilityManager.unavailable(this.#utilityManager.getUtility());
      return;
    }
    this.#utility?.kill();
    this.#utility = undefined;
  }

  #run<TRequest extends { contractVersion: 1; requestId: string }, TResult>(
    kind: LiveGameCommand["kind"],
    request: TRequest,
    expectedTerminal: Exclude<LiveGameEvent["kind"], "failed">,
    readResult: (event: LiveGameEvent) => TResult
  ): Promise<TResult> {
    if (this.#disposed) {
      return Promise.reject(
        new SimulationBoundaryError({
          errorVersion: 1,
          contractVersion: CONTRACT_VERSION,
          requestId: request.requestId,
          code: "disposed",
          message: "Live game client is no longer available",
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
          message: "A live game operation already uses this request ID",
          retryable: false
        })
      );
    }
    const command = {
      kind,
      contractVersion: CONTRACT_VERSION,
      databasePath: this.#databasePath,
      request
    } as unknown as LiveGameCommand;
    if (!isBoundaryPayloadWithinLimit(command)) {
      return Promise.reject(
        new SimulationBoundaryError({
          errorVersion: 1,
          contractVersion: CONTRACT_VERSION,
          requestId: request.requestId,
          code: "payload-too-large",
          message: "Live game operation exceeded the boundary payload limit",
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
            message: "Live game client was disposed while work was running",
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
          unavailableError(
            `Live game utility exited unexpectedly (code ${code})`
          )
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
            "Live game utility closed its response channel unexpectedly"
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
              message: "Live game utility response exceeded the payload limit",
              retryable: false
            })
          );
          return;
        }
        const parsed = liveGameEventSchema.safeParse(message.data);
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
            message: "Live game utility did not respond before the deadline",
            retryable: true
          })
        );
      }, OPERATION_TIMEOUT_MILLISECONDS);

      try {
        child.postMessage({ kind: "cbb:connect" }, [port2]);
        port1.postMessage(command);
      } catch {
        fail(
          unavailableError("Live game utility could not accept the operation")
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
      message: "Live game utility returned an invalid or mismatched response",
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
      serviceName: "CBB live game host"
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

export type LiveGameRequest =
  | StartLiveGameSessionRequest
  | ResumeLiveGameSessionRequest
  | AdvanceLiveGameSessionRequest
  | ApplyLiveGameCommandRequest
  | CloseLiveGameSessionRequest
  | FinishLiveGameSessionRequest
  | GetGameAnalyticsRequest;
