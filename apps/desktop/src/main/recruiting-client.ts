import {
  CONTRACT_VERSION,
  type RecruitingCommand,
  type RecruitingCommandResult,
  type RecruitingEvent,
  addToRecruitingBoardCommandSchema,
  advanceRecruitingWeekCommandSchema,
  allocateRecruitingAttentionCommandSchema,
  completeRecruitingVisitCommandSchema,
  initializeRecruitingCommandSchema,
  isBoundaryPayloadWithinLimit,
  loadRecruitingBoardCommandSchema,
  recruitingEventSchema,
  removeFromRecruitingBoardCommandSchema,
  requestRecruitingOfferCommandSchema,
  scheduleRecruitingVisitCommandSchema,
  scoutRecruitingProspectCommandSchema,
  setRecruitingPriorityCommandSchema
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

export interface RecruitingClientOptions {
  utilityHostPath?: string | undefined;
  utilityManager?: UtilityProcessManager | undefined;
}

type RecruitingCommandSchema =
  | typeof initializeRecruitingCommandSchema
  | typeof loadRecruitingBoardCommandSchema
  | typeof addToRecruitingBoardCommandSchema
  | typeof removeFromRecruitingBoardCommandSchema
  | typeof setRecruitingPriorityCommandSchema
  | typeof allocateRecruitingAttentionCommandSchema
  | typeof scoutRecruitingProspectCommandSchema
  | typeof scheduleRecruitingVisitCommandSchema
  | typeof completeRecruitingVisitCommandSchema
  | typeof advanceRecruitingWeekCommandSchema
  | typeof requestRecruitingOfferCommandSchema;

export class RecruitingClient {
  readonly #databasePath: string;
  readonly #runtime: OperationRuntime;
  readonly #utilityHostPath: string;
  readonly #utilityManager: UtilityProcessManager | undefined;
  readonly #pending = new Set<string>();
  #disposed = false;
  #utility: UtilityProcess | undefined;

  constructor(databasePath: string, options: RecruitingClientOptions = {}) {
    if (options.utilityHostPath !== undefined) {
      assertUtilityIntegrationControlAllowed({
        enabled: process.env.CBB_UTILITY_PROCESS_INTEGRATION,
        isPackaged: app.isPackaged,
        nodeEnvironment: process.env.NODE_ENV
      });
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
        if (this.#utility === child) {
          this.#utility = undefined;
        }
      },
      setTimer: (callback, milliseconds) => setTimeout(callback, milliseconds),
      clearTimer: (timer) => clearTimeout(timer as NodeJS.Timeout)
    };
  }

  initialize(input: unknown): Promise<RecruitingCommandResult> {
    return this.#runParsed(
      "initialize-recruiting",
      initializeRecruitingCommandSchema,
      input
    );
  }

  loadBoard(input: unknown): Promise<RecruitingCommandResult> {
    return this.#runParsed(
      "load-recruiting-board",
      loadRecruitingBoardCommandSchema,
      input
    );
  }

  addToBoard(input: unknown): Promise<RecruitingCommandResult> {
    return this.#runParsed(
      "add-to-board",
      addToRecruitingBoardCommandSchema,
      input
    );
  }

  removeFromBoard(input: unknown): Promise<RecruitingCommandResult> {
    return this.#runParsed(
      "remove-from-board",
      removeFromRecruitingBoardCommandSchema,
      input
    );
  }

  setPriority(input: unknown): Promise<RecruitingCommandResult> {
    return this.#runParsed(
      "set-board-priority",
      setRecruitingPriorityCommandSchema,
      input
    );
  }

  allocateAttention(input: unknown): Promise<RecruitingCommandResult> {
    return this.#runParsed(
      "allocate-attention",
      allocateRecruitingAttentionCommandSchema,
      input
    );
  }

  scout(input: unknown): Promise<RecruitingCommandResult> {
    return this.#runParsed(
      "scout-prospect",
      scoutRecruitingProspectCommandSchema,
      input
    );
  }

  scheduleVisit(input: unknown): Promise<RecruitingCommandResult> {
    return this.#runParsed(
      "schedule-visit",
      scheduleRecruitingVisitCommandSchema,
      input
    );
  }

  completeVisit(input: unknown): Promise<RecruitingCommandResult> {
    return this.#runParsed(
      "complete-visit",
      completeRecruitingVisitCommandSchema,
      input
    );
  }

  advanceWeek(input: unknown): Promise<RecruitingCommandResult> {
    return this.#runParsed(
      "advance-recruiting-week",
      advanceRecruitingWeekCommandSchema,
      input
    );
  }

  requestOffer(input: unknown): Promise<RecruitingCommandResult> {
    return this.#runParsed(
      "request-offer",
      requestRecruitingOfferCommandSchema,
      input
    );
  }

  dispose(): void {
    this.#disposed = true;
    this.#pending.clear();
    if (this.#utilityManager === undefined) {
      this.#utility?.kill();
    }
    this.#utility = undefined;
  }

  #runParsed(
    kind: RecruitingCommand["kind"],
    schema: RecruitingCommandSchema,
    input: unknown
  ): Promise<RecruitingCommandResult> {
    const command = schema.parse({
      kind,
      contractVersion: CONTRACT_VERSION,
      databasePath: this.#databasePath,
      request: input
    }) as RecruitingCommand;
    return this.#run(command);
  }

  #run(command: RecruitingCommand): Promise<RecruitingCommandResult> {
    const requestId = command.request.requestId;
    if (this.#disposed) {
      return Promise.reject(
        this.#error(
          requestId,
          "disposed",
          "Recruiting client is no longer available",
          false
        )
      );
    }
    if (this.#pending.has(requestId)) {
      return Promise.reject(
        this.#error(
          requestId,
          "duplicate-request",
          "A recruiting operation already uses this request ID",
          false
        )
      );
    }
    if (!isBoundaryPayloadWithinLimit(command)) {
      return Promise.reject(
        this.#error(
          requestId,
          "payload-too-large",
          "Recruiting operation exceeded the boundary payload limit",
          false
        )
      );
    }

    const child = this.#runtime.getUtility();
    const { port1, port2 } = this.#runtime.createChannel();
    this.#pending.add(requestId);
    return new Promise<RecruitingCommandResult>((resolve, reject) => {
      let finished = false;
      let timer: unknown;
      const cleanup = (): void => {
        if (finished) return;
        finished = true;
        this.#runtime.clearTimer(timer);
        child.off("exit", onUtilityExit);
        port1.off("message", onMessage);
        port1.off("close", onPortClose);
        port1.close();
        this.#pending.delete(requestId);
      };
      const fail = (error: SimulationBoundaryError): void => {
        cleanup();
        reject(error);
      };
      const onUtilityExit = (code: number): void => {
        this.#runtime.utilityUnavailable(child);
        fail(
          this.#error(
            requestId,
            "utility-exited",
            `Recruiting utility exited unexpectedly (code ${code})`,
            true
          )
        );
      };
      const onPortClose = (): void => {
        this.#runtime.utilityUnavailable(child);
        fail(
          this.#error(
            requestId,
            "utility-exited",
            "Recruiting utility closed its response channel",
            true
          )
        );
      };
      const onMessage = (message: { data: unknown }): void => {
        if (!isBoundaryPayloadWithinLimit(message.data)) {
          fail(
            this.#error(
              requestId,
              "payload-too-large",
              "Recruiting utility response exceeded the boundary payload limit",
              false
            )
          );
          return;
        }
        const event = recruitingEventSchema.safeParse(message.data);
        if (!event.success) {
          fail(
            this.#error(
              requestId,
              "protocol-error",
              "Recruiting utility returned an invalid event",
              false
            )
          );
          return;
        }
        if (this.#requestId(event.data) !== requestId) {
          fail(
            this.#error(
              requestId,
              "protocol-error",
              "Recruiting utility returned a mismatched request ID",
              false
            )
          );
          return;
        }
        if (event.data.kind === "failed") {
          cleanup();
          reject(new SimulationBoundaryError(event.data.error));
          return;
        }
        cleanup();
        resolve(event.data.result);
      };
      port1.on("message", onMessage);
      port1.on("close", onPortClose);
      child.once("exit", onUtilityExit);
      port1.start();
      timer = this.#runtime.setTimer(() => {
        fail(
          this.#error(
            requestId,
            "timeout",
            "Recruiting utility timed out",
            true
          )
        );
      }, OPERATION_TIMEOUT_MILLISECONDS);
      try {
        child.postMessage({ kind: "cbb:connect" }, [
          port2
        ] as unknown as readonly unknown[]);
        port1.postMessage(command);
      } catch {
        fail(
          this.#error(
            requestId,
            "utility-exited",
            "Recruiting utility could not accept the command",
            true
          )
        );
      }
    });
  }

  #getUtility(): UtilityProcess {
    if (this.#utilityManager !== undefined) {
      return this.#utilityManager.getUtility();
    }
    if (this.#utility === undefined) {
      this.#utility = utilityProcess.fork(this.#utilityHostPath, [], {
        serviceName: "CBB Recruiting Engine",
        env: {
          ...process.env,
          NODE_ENV: app.isPackaged ? "production" : "development"
        }
      });
    }
    return this.#utility;
  }

  #requestId(event: RecruitingEvent): string {
    return event.kind === "failed" ? event.requestId : event.result.requestId;
  }

  #error(
    requestId: string,
    code: ConstructorParameters<typeof SimulationBoundaryError>[0]["code"],
    message: string,
    retryable: boolean
  ): SimulationBoundaryError {
    return new SimulationBoundaryError({
      errorVersion: 1,
      contractVersion: CONTRACT_VERSION,
      requestId,
      code,
      message,
      retryable
    });
  }
}
