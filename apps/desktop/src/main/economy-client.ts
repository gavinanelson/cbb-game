import {
  CONTRACT_VERSION,
  type EconomyCommand,
  type EconomyCommandResult,
  type EconomyEvent,
  advanceEconomyMarketCommandSchema,
  advanceEconomySeasonCommandSchema,
  completeEconomyTransferCommandSchema,
  cutEconomyPlayerCommandSchema,
  economyEventSchema,
  initializeEconomyCommandSchema,
  isBoundaryPayloadWithinLimit,
  loadEconomyCommandSchema,
  payEconomyAgreementCommandSchema,
  quoteEconomyBuyoutCommandSchema,
  recordEconomyCoachDepartureCommandSchema,
  signEconomyAgreementCommandSchema,
  signEconomyEndorsementCommandSchema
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

export interface EconomyClientOptions {
  utilityHostPath?: string | undefined;
  utilityManager?: UtilityProcessManager | undefined;
}

type EconomyCommandSchema =
  | typeof initializeEconomyCommandSchema
  | typeof loadEconomyCommandSchema
  | typeof signEconomyAgreementCommandSchema
  | typeof payEconomyAgreementCommandSchema
  | typeof signEconomyEndorsementCommandSchema
  | typeof advanceEconomyMarketCommandSchema
  | typeof completeEconomyTransferCommandSchema
  | typeof cutEconomyPlayerCommandSchema
  | typeof recordEconomyCoachDepartureCommandSchema
  | typeof advanceEconomySeasonCommandSchema
  | typeof quoteEconomyBuyoutCommandSchema;

export class EconomyClient {
  readonly #databasePath: string;
  readonly #runtime: OperationRuntime;
  readonly #utilityHostPath: string;
  readonly #utilityManager: UtilityProcessManager | undefined;
  readonly #pending = new Set<string>();
  #disposed = false;
  #utility: UtilityProcess | undefined;

  constructor(databasePath: string, options: EconomyClientOptions = {}) {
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
        if (this.#utility === child) this.#utility = undefined;
      },
      setTimer: (callback, milliseconds) => setTimeout(callback, milliseconds),
      clearTimer: (timer) => clearTimeout(timer as NodeJS.Timeout)
    };
  }

  initialize(input: unknown): Promise<EconomyCommandResult> {
    return this.#runParsed(
      "initialize-economy",
      initializeEconomyCommandSchema,
      input
    );
  }

  load(input: unknown): Promise<EconomyCommandResult> {
    return this.#runParsed("load-economy", loadEconomyCommandSchema, input);
  }

  signAgreement(input: unknown): Promise<EconomyCommandResult> {
    return this.#runParsed(
      "sign-agreement",
      signEconomyAgreementCommandSchema,
      input
    );
  }

  payAgreement(input: unknown): Promise<EconomyCommandResult> {
    return this.#runParsed(
      "pay-agreement-year",
      payEconomyAgreementCommandSchema,
      input
    );
  }

  signEndorsement(input: unknown): Promise<EconomyCommandResult> {
    return this.#runParsed(
      "sign-endorsement",
      signEconomyEndorsementCommandSchema,
      input
    );
  }

  advanceMarket(input: unknown): Promise<EconomyCommandResult> {
    return this.#runParsed(
      "advance-endorsement-market",
      advanceEconomyMarketCommandSchema,
      input
    );
  }

  completeTransfer(input: unknown): Promise<EconomyCommandResult> {
    return this.#runParsed(
      "complete-transfer",
      completeEconomyTransferCommandSchema,
      input
    );
  }

  cutPlayer(input: unknown): Promise<EconomyCommandResult> {
    return this.#runParsed("cut-player", cutEconomyPlayerCommandSchema, input);
  }

  recordCoachDeparture(input: unknown): Promise<EconomyCommandResult> {
    return this.#runParsed(
      "record-coach-departure",
      recordEconomyCoachDepartureCommandSchema,
      input
    );
  }

  advanceSeason(input: unknown): Promise<EconomyCommandResult> {
    return this.#runParsed(
      "advance-economy-season",
      advanceEconomySeasonCommandSchema,
      input
    );
  }

  quoteBuyout(input: unknown): Promise<EconomyCommandResult> {
    return this.#runParsed(
      "quote-buyout",
      quoteEconomyBuyoutCommandSchema,
      input
    );
  }

  dispose(): void {
    this.#disposed = true;
    this.#pending.clear();
    if (this.#utilityManager === undefined) this.#utility?.kill();
    this.#utility = undefined;
  }

  #runParsed(
    kind: EconomyCommand["kind"],
    schema: EconomyCommandSchema,
    input: unknown
  ): Promise<EconomyCommandResult> {
    const command = schema.parse({
      kind,
      contractVersion: CONTRACT_VERSION,
      databasePath: this.#databasePath,
      request: input
    }) as EconomyCommand;
    return this.#run(command);
  }

  #run(command: EconomyCommand): Promise<EconomyCommandResult> {
    const requestId = command.request.requestId;
    if (this.#disposed) {
      return Promise.reject(
        this.#error(
          requestId,
          "disposed",
          "Economy client is no longer available",
          false
        )
      );
    }
    if (this.#pending.has(requestId)) {
      return Promise.reject(
        this.#error(
          requestId,
          "duplicate-request",
          "A financial operation already uses this request ID",
          false
        )
      );
    }
    if (!isBoundaryPayloadWithinLimit(command)) {
      return Promise.reject(
        this.#error(
          requestId,
          "payload-too-large",
          "Financial operation exceeded the boundary payload limit",
          false
        )
      );
    }

    const child = this.#runtime.getUtility();
    const { port1, port2 } = this.#runtime.createChannel();
    this.#pending.add(requestId);
    return new Promise<EconomyCommandResult>((resolve, reject) => {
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
            `Economy utility exited unexpectedly (code ${code})`,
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
            "Economy utility closed its response channel",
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
              "Economy utility response exceeded the boundary payload limit",
              false
            )
          );
          return;
        }
        const event = economyEventSchema.safeParse(message.data);
        if (!event.success) {
          fail(
            this.#error(
              requestId,
              "protocol-error",
              "Economy utility returned an invalid event",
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
              "Economy utility returned a mismatched request ID",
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
          this.#error(requestId, "timeout", "Economy utility timed out", true)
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
            "Economy utility could not accept the command",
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
        serviceName: "CBB Economy Engine",
        env: {
          ...process.env,
          NODE_ENV: app.isPackaged ? "production" : "development"
        }
      });
    }
    return this.#utility;
  }

  #requestId(event: EconomyEvent): string {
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
