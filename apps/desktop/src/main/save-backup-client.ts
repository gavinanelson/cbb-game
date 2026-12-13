import {
  CONTRACT_VERSION,
  type CreateSaveBackupRequest,
  type CreateSaveBackupResult,
  type ListSaveBackupsRequest,
  type ListSaveBackupsResult,
  type PreviewSaveRestoreRequest,
  type PreviewSaveRestoreResult,
  type RestoreLatestSaveBackupRequest,
  type RestoreLatestSaveBackupResult,
  type ScanSaveRecoveryRequest,
  type ScanSaveRecoveryResult,
  type StorageCommand,
  type StorageEvent,
  type VerifySaveBackupRequest,
  type VerifySaveBackupResult,
  createSaveBackupRequestSchema,
  isBoundaryPayloadWithinLimit,
  listSaveBackupsRequestSchema,
  previewSaveRestoreRequestSchema,
  restoreLatestSaveBackupRequestSchema,
  scanSaveRecoveryRequestSchema,
  storageEventSchema,
  verifySaveBackupRequestSchema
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

export interface SaveBackupClientOptions {
  utilityHostPath?: string | undefined;
  utilityManager?: UtilityProcessManager | undefined;
}

function requestIdOfEvent(event: StorageEvent): string {
  return event.requestId;
}

export class SaveBackupClient {
  readonly #applicationRoot: string;
  readonly #databasePath: string;
  readonly #runtime: OperationRuntime;
  readonly #utilityHostPath: string;
  readonly #utilityManager: UtilityProcessManager | undefined;
  readonly #pending = new Set<string>();
  #disposed = false;
  #utility: UtilityProcess | undefined;

  constructor(
    applicationRoot: string,
    databasePath: string,
    options: SaveBackupClientOptions = {}
  ) {
    if (options.utilityHostPath !== undefined) {
      this.#assertIntegrationControlAllowed();
    }
    this.#applicationRoot = applicationRoot;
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

  create(input: unknown): Promise<CreateSaveBackupResult> {
    const request = createSaveBackupRequestSchema.parse(input);
    return this.#run("create-save-backup", request, "save-backup-created");
  }

  list(input: unknown): Promise<ListSaveBackupsResult> {
    const request = listSaveBackupsRequestSchema.parse(input);
    return this.#run("list-save-backups", request, "save-backups-listed");
  }

  verify(input: unknown): Promise<VerifySaveBackupResult> {
    const request = verifySaveBackupRequestSchema.parse(input);
    return this.#run("verify-save-backup", request, "save-backup-verified");
  }

  previewRestore(input: unknown): Promise<PreviewSaveRestoreResult> {
    const request = previewSaveRestoreRequestSchema.parse(input);
    return this.#run("preview-save-restore", request, "save-restore-previewed");
  }

  restoreLatest(input: unknown): Promise<RestoreLatestSaveBackupResult> {
    const request = restoreLatestSaveBackupRequestSchema.parse(input);
    return this.#run(
      "restore-latest-save-backup",
      request,
      "latest-save-backup-restored"
    );
  }

  scanRecovery(input: unknown): Promise<ScanSaveRecoveryResult> {
    const request = scanSaveRecoveryRequestSchema.parse(input);
    return this.#run("scan-save-recovery", request, "save-recovery-scanned");
  }

  dispose(): void {
    this.#disposed = true;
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

  #run<
    TRequest extends { contractVersion: 1; requestId: string },
    TKind extends Exclude<StorageEvent["kind"], "failed">
  >(
    kind: StorageCommand["kind"],
    request: TRequest,
    expectedKind: TKind
  ): Promise<Extract<StorageEvent, { kind: TKind }>> {
    if (this.#disposed) {
      return Promise.reject(
        this.#error(
          request.requestId,
          "disposed",
          "Save backup client is no longer available"
        )
      );
    }
    if (this.#pending.has(request.requestId)) {
      return Promise.reject(
        this.#error(
          request.requestId,
          "duplicate-request",
          "A save backup operation already uses this request ID"
        )
      );
    }
    const command = {
      kind,
      contractVersion: CONTRACT_VERSION,
      applicationRoot: this.#applicationRoot,
      databasePath: this.#databasePath,
      request
    } as StorageCommand;
    if (!isBoundaryPayloadWithinLimit(command)) {
      return Promise.reject(
        this.#error(
          request.requestId,
          "payload-too-large",
          "Save backup operation exceeded the boundary payload limit"
        )
      );
    }

    const child = this.#runtime.getUtility();
    const { port1, port2 } = this.#runtime.createChannel();
    this.#pending.add(request.requestId);

    return new Promise((resolve, reject) => {
      let finished = false;
      let timer: unknown;
      const cleanup = (): void => {
        if (finished) {
          return;
        }
        finished = true;
        this.#runtime.clearTimer(timer);
        child.off("exit", onUtilityExit);
        port1.off("message", onMessage);
        port1.off("close", onPortClose);
        port1.close();
        this.#pending.delete(request.requestId);
      };
      const fail = (error: SimulationBoundaryError): void => {
        cleanup();
        reject(error);
      };
      const unavailableError = (message: string): SimulationBoundaryError =>
        this.#error(request.requestId, "utility-exited", message, true);
      const onUtilityExit = (code: number): void => {
        this.#runtime.utilityUnavailable(child);
        fail(
          unavailableError(
            `Save backup utility exited unexpectedly (code ${code})`
          )
        );
      };
      const onPortClose = (): void => {
        this.#runtime.utilityUnavailable(child);
        fail(
          unavailableError(
            "Save backup utility closed its response channel unexpectedly"
          )
        );
      };
      const onMessage = (message: { data: unknown }): void => {
        if (!isBoundaryPayloadWithinLimit(message.data)) {
          fail(
            this.#error(
              request.requestId,
              "payload-too-large",
              "Save backup utility response exceeded the payload limit"
            )
          );
          return;
        }
        const parsed = storageEventSchema.safeParse(message.data);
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
        if (event.kind !== expectedKind) {
          fail(this.#protocolError(request.requestId));
          return;
        }
        cleanup();
        resolve(event as Extract<StorageEvent, { kind: TKind }>);
      };

      child.once("exit", onUtilityExit);
      port1.on("message", onMessage);
      port1.on("close", onPortClose);
      port1.start();
      timer = this.#runtime.setTimer(() => {
        fail(
          this.#error(
            request.requestId,
            "timeout",
            "Save backup utility did not respond before the deadline",
            true
          )
        );
      }, OPERATION_TIMEOUT_MILLISECONDS);

      try {
        child.postMessage({ kind: "cbb:connect" }, [port2]);
        port1.postMessage(command);
      } catch {
        fail(
          unavailableError("Save backup utility could not accept the operation")
        );
      }
    });
  }

  #protocolError(requestId: string): SimulationBoundaryError {
    return this.#error(
      requestId,
      "protocol-error",
      "Save backup utility returned an invalid or mismatched response"
    );
  }

  #error(
    requestId: string,
    code: ConstructorParameters<typeof SimulationBoundaryError>[0]["code"],
    message: string,
    retryable = false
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

export type SaveBackupRequest =
  | CreateSaveBackupRequest
  | ListSaveBackupsRequest
  | VerifySaveBackupRequest
  | PreviewSaveRestoreRequest
  | RestoreLatestSaveBackupRequest
  | ScanSaveRecoveryRequest;
