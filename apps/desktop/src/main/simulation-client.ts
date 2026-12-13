import {
  cancelSimulationRequestSchema,
  simulateGameBatchRequestSchema,
  type SimulateGameRequest,
  type SimulateGameBatchResult,
  type SimulateGameBatchRequest,
  type SimulateGameResult,
  type SimulationProgress,
  simulateGameRequestSchema
} from "@cbb/contracts";
import {
  app,
  MessageChannelMain,
  type UtilityProcess,
  utilityProcess
} from "electron";
import { join } from "node:path";

import {
  OperationClient,
  type OperationPort,
  type OperationRuntime,
  type OperationUtility
} from "./operation-client.js";
import { assertUtilityIntegrationControlAllowed } from "./utility-integration-guard.js";
import type { UtilityProcessManager } from "./utility-process-manager.js";

export interface SimulationClientOptions {
  utilityHostPath?: string | undefined;
  utilityManager?: UtilityProcessManager | undefined;
}

export class SimulationClient {
  readonly #operations: OperationClient;
  readonly #utilityHostPath: string;
  readonly #utilityManager: UtilityProcessManager | undefined;
  #utility: UtilityProcess | undefined;

  constructor(databasePath: string, options: SimulationClientOptions = {}) {
    if (options.utilityHostPath !== undefined) {
      this.#assertIntegrationControlAllowed();
    }
    this.#utilityManager = options.utilityManager;
    const runtime: OperationRuntime = {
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
    this.#operations = new OperationClient(runtime, databasePath);
    this.#utilityHostPath =
      options.utilityHostPath ?? join(__dirname, "utility-host.cjs");
  }

  simulateGame(
    input: unknown,
    onProgress: (progress: SimulationProgress) => void
  ): Promise<SimulateGameResult> {
    const request = simulateGameRequestSchema.parse(input);
    return this.#operations.simulateGame(request, onProgress);
  }

  simulateGameBatch(
    input: unknown,
    onProgress: (progress: SimulationProgress) => void
  ): Promise<SimulateGameBatchResult> {
    const request = simulateGameBatchRequestSchema.parse(input);
    return this.#operations.simulateGameBatch(request, onProgress);
  }

  cancel(input: unknown): boolean {
    const request = cancelSimulationRequestSchema.parse(input);
    return this.#operations.cancel(request.requestId);
  }

  dispose(): void {
    this.#operations.dispose();
    if (this.#utilityManager === undefined) {
      this.#utility?.kill();
    }
    this.#utility = undefined;
  }

  utilityProcessIdForIntegrationTest(): number | undefined {
    this.#assertIntegrationControlAllowed();
    return this.#utilityManager?.processId() ?? this.#utility?.pid;
  }

  terminateUtilityForIntegrationTest(): {
    killed: boolean;
    pid: number | undefined;
  } {
    this.#assertIntegrationControlAllowed();
    const child =
      this.#utilityManager === undefined
        ? this.#utility
        : this.#utilityManager.processId() === undefined
          ? undefined
          : this.#utilityManager.getUtility();
    if (child === undefined) {
      return { killed: false, pid: undefined };
    }
    const pid = child.pid;
    return { killed: child.kill(), pid };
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
      serviceName: "CBB Dynasty simulation host"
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

export function requestIdOf(request: SimulateGameRequest): string {
  return request.requestId;
}

export function batchRequestIdOf(request: SimulateGameBatchRequest): string {
  return request.requestId;
}
