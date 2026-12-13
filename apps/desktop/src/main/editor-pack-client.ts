import {
  CONTRACT_VERSION,
  type DecideEditorPackResult,
  type EditorPackCommand,
  type EditorPackEvent,
  type LoadEditorPackAuthorityResult,
  type PreviewEditorPackResult,
  decideEditorPackCommandSchema,
  editorPackEventSchema,
  isEditorPackPayloadWithinLimit,
  loadEditorPackAuthorityCommandSchema,
  previewEditorPackCommandSchema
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

const OPERATION_TIMEOUT_MILLISECONDS = 120_000;

export interface EditorPackClientOptions {
  utilityHostPath?: string | undefined;
  utilityManager?: UtilityProcessManager | undefined;
}

export class EditorPackClient {
  readonly #databasePath: string;
  readonly #runtime: OperationRuntime;
  readonly #utilityHostPath: string;
  readonly #utilityManager: UtilityProcessManager | undefined;
  readonly #pending = new Set<string>();
  #disposed = false;
  #utility: UtilityProcess | undefined;

  constructor(databasePath: string, options: EditorPackClientOptions = {}) {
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
        } else if (this.#utility === child) {
          this.#utility = undefined;
        }
      },
      setTimer: (callback, milliseconds) => setTimeout(callback, milliseconds),
      clearTimer: (timer) => clearTimeout(timer as NodeJS.Timeout)
    };
  }

  loadAuthority(input: unknown): Promise<LoadEditorPackAuthorityResult> {
    const command = loadEditorPackAuthorityCommandSchema.parse({
      kind: "load-editor-pack-authority",
      contractVersion: CONTRACT_VERSION,
      databasePath: this.#databasePath,
      request: input
    });
    return this.#run(command, "editor-pack-authority-loaded", (event) => {
      if (event.kind !== "editor-pack-authority-loaded") throw new TypeError();
      return event.result;
    });
  }

  preview(input: unknown): Promise<PreviewEditorPackResult> {
    const command = previewEditorPackCommandSchema.parse({
      kind: "preview-editor-pack",
      contractVersion: CONTRACT_VERSION,
      databasePath: this.#databasePath,
      request: input
    });
    return this.#run(command, "editor-pack-previewed", (event) => {
      if (event.kind !== "editor-pack-previewed") throw new TypeError();
      return event.result;
    });
  }

  decide(input: unknown): Promise<DecideEditorPackResult> {
    const command = decideEditorPackCommandSchema.parse({
      kind: "decide-editor-pack",
      contractVersion: CONTRACT_VERSION,
      databasePath: this.#databasePath,
      request: input
    });
    return this.#run(command, "editor-pack-decided", (event) => {
      if (event.kind !== "editor-pack-decided") throw new TypeError();
      return event.result;
    });
  }

  dispose(): void {
    this.#disposed = true;
    this.#pending.clear();
    if (this.#utilityManager === undefined) this.#utility?.kill();
    this.#utility = undefined;
  }

  #run<TResult>(
    command: EditorPackCommand,
    expectedKind: Exclude<EditorPackEvent["kind"], "failed">,
    project: (event: EditorPackEvent) => TResult
  ): Promise<TResult> {
    const requestId = command.request.requestId;
    if (this.#disposed) {
      return Promise.reject(
        this.#error(
          requestId,
          "disposed",
          "Data pack client is unavailable",
          false
        )
      );
    }
    if (this.#pending.has(requestId)) {
      return Promise.reject(
        this.#error(
          requestId,
          "duplicate-request",
          "A data pack operation already uses this request ID",
          false
        )
      );
    }
    if (!isEditorPackPayloadWithinLimit(command)) {
      return Promise.reject(
        this.#error(
          requestId,
          "payload-too-large",
          "Data pack request exceeded the 12 MiB boundary limit",
          false
        )
      );
    }
    const child = this.#runtime.getUtility();
    const { port1, port2 } = this.#runtime.createChannel();
    this.#pending.add(requestId);
    return new Promise<TResult>((resolve, reject) => {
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
            `Data pack utility exited unexpectedly (code ${code})`,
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
            "Data pack utility closed its response channel",
            true
          )
        );
      };
      const onMessage = (message: { data: unknown }): void => {
        if (!isEditorPackPayloadWithinLimit(message.data)) {
          fail(
            this.#error(
              requestId,
              "payload-too-large",
              "Data pack response exceeded the 12 MiB boundary limit",
              false
            )
          );
          return;
        }
        const event = editorPackEventSchema.safeParse(message.data);
        if (!event.success || this.#requestId(event.data) !== requestId) {
          fail(
            this.#error(
              requestId,
              "protocol-error",
              "Data pack utility returned an invalid event",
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
        if (event.data.kind !== expectedKind) {
          fail(
            this.#error(
              requestId,
              "protocol-error",
              "Data pack utility returned the wrong event",
              false
            )
          );
          return;
        }
        cleanup();
        resolve(project(event.data));
      };
      port1.on("message", onMessage);
      port1.on("close", onPortClose);
      child.once("exit", onUtilityExit);
      port1.start();
      timer = this.#runtime.setTimer(() => {
        fail(
          this.#error(requestId, "timeout", "Data pack utility timed out", true)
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
            "Data pack utility could not accept the command",
            true
          )
        );
      }
    });
  }

  #getUtility(): UtilityProcess {
    if (this.#utilityManager !== undefined)
      return this.#utilityManager.getUtility();
    if (this.#utility === undefined) {
      this.#utility = utilityProcess.fork(this.#utilityHostPath, [], {
        serviceName: "CBB Data Pack Editor",
        env: {
          ...process.env,
          NODE_ENV: app.isPackaged ? "production" : "development"
        }
      });
    }
    return this.#utility;
  }

  #requestId(event: EditorPackEvent): string {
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
