import {
  BOUNDARY_ERROR_VERSION,
  CONTRACT_VERSION,
  type BoundaryErrorCode,
  type BoundaryErrorEnvelope,
  type SimulateGameBatchRequest,
  type SimulateGameBatchResult,
  type SimulateGameRequest,
  type SimulateGameResult,
  type SimulationCommand,
  type SimulationEvent,
  type SimulationProgress,
  isBoundaryPayloadWithinLimit,
  simulationEventSchema
} from "@cbb/contracts";

export interface OperationPort {
  on(event: "message", listener: (message: { data: unknown }) => void): void;
  on(event: "close", listener: () => void): void;
  off(event: "message", listener: (message: { data: unknown }) => void): void;
  off(event: "close", listener: () => void): void;
  postMessage(message: unknown): void;
  start(): void;
  close(): void;
}

export interface OperationUtility {
  once(event: "exit", listener: (code: number) => void): void;
  off(event: "exit", listener: (code: number) => void): void;
  postMessage(message: unknown, transfer: readonly unknown[]): void;
}

export interface OperationRuntime {
  getUtility(): OperationUtility;
  createChannel(): { port1: OperationPort; port2: unknown };
  utilityUnavailable(utility: OperationUtility): void;
  setTimer(callback: () => void, milliseconds: number): unknown;
  clearTimer(timer: unknown): void;
}

export interface OperationTimeouts {
  simulateGameMilliseconds: number;
  simulateGameBatchMilliseconds: number;
}

const DEFAULT_TIMEOUTS: OperationTimeouts = {
  simulateGameMilliseconds: 30_000,
  simulateGameBatchMilliseconds: 10 * 60_000
};

interface PendingOperation {
  cancel(): void;
  rejectDisposed(): void;
}

export class SimulationBoundaryError extends Error {
  readonly envelope: BoundaryErrorEnvelope;

  constructor(envelope: BoundaryErrorEnvelope) {
    super(envelope.message);
    this.name = "SimulationBoundaryError";
    this.envelope = envelope;
  }

  get code(): BoundaryErrorCode {
    return this.envelope.code;
  }
}

function makeError(
  requestId: string,
  code: BoundaryErrorCode,
  message: string,
  retryable = false
): SimulationBoundaryError {
  return new SimulationBoundaryError({
    errorVersion: BOUNDARY_ERROR_VERSION,
    contractVersion: CONTRACT_VERSION,
    requestId,
    code,
    message,
    retryable
  });
}

function requestIdOfEvent(event: SimulationEvent): string {
  switch (event.kind) {
    case "progress":
      return event.progress.requestId;
    case "completed":
    case "batch-completed":
      return event.result.requestId;
    case "cancelled":
    case "failed":
      return event.requestId;
  }
}

export class OperationClient {
  readonly #runtime: OperationRuntime;
  readonly #databasePath: string;
  readonly #timeouts: OperationTimeouts;
  readonly #pending = new Map<string, PendingOperation>();
  #disposed = false;

  constructor(
    runtime: OperationRuntime,
    databasePath: string,
    timeouts: Partial<OperationTimeouts> = {}
  ) {
    this.#runtime = runtime;
    this.#databasePath = databasePath;
    this.#timeouts = { ...DEFAULT_TIMEOUTS, ...timeouts };
  }

  simulateGame(
    request: SimulateGameRequest,
    onProgress: (progress: SimulationProgress) => void
  ): Promise<SimulateGameResult> {
    const command: SimulationCommand = {
      kind: "simulate-game",
      contractVersion: CONTRACT_VERSION,
      databasePath: this.#databasePath,
      request
    };
    return this.#run(
      command,
      request.requestId,
      "completed",
      this.#timeouts.simulateGameMilliseconds,
      onProgress,
      (event) => {
        if (event.kind !== "completed") {
          throw makeError(
            request.requestId,
            "protocol-error",
            "Simulation utility returned the wrong terminal event"
          );
        }
        if (
          event.result.gameId !== request.game.gameId ||
          event.result.requestId !== request.requestId
        ) {
          throw makeError(
            request.requestId,
            "protocol-error",
            "Simulation utility returned a mismatched game result"
          );
        }
        return event.result;
      }
    );
  }

  simulateGameBatch(
    request: SimulateGameBatchRequest,
    onProgress: (progress: SimulationProgress) => void
  ): Promise<SimulateGameBatchResult> {
    const command: SimulationCommand = {
      kind: "simulate-game-batch",
      contractVersion: CONTRACT_VERSION,
      databasePath: this.#databasePath,
      request
    };
    return this.#run(
      command,
      request.requestId,
      "batch-completed",
      this.#timeouts.simulateGameBatchMilliseconds,
      onProgress,
      (event) => {
        if (event.kind !== "batch-completed") {
          throw makeError(
            request.requestId,
            "protocol-error",
            "Simulation utility returned the wrong terminal event"
          );
        }
        const matchesRequest =
          event.result.requestId === request.requestId &&
          event.result.results.length === request.games.length &&
          event.result.results.every(
            (result, index) =>
              result.requestId === request.games[index]?.requestId &&
              result.gameId === request.games[index]?.game.gameId
          );
        if (!matchesRequest) {
          throw makeError(
            request.requestId,
            "protocol-error",
            "Simulation utility returned mismatched batch results"
          );
        }
        return event.result;
      }
    );
  }

  cancel(requestId: string): boolean {
    const pending = this.#pending.get(requestId);
    if (pending === undefined) {
      return false;
    }
    pending.cancel();
    return true;
  }

  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    for (const pending of [...this.#pending.values()]) {
      pending.cancel();
      pending.rejectDisposed();
    }
    this.#pending.clear();
  }

  #run<T>(
    command: SimulationCommand,
    requestId: string,
    expectedTerminal: "completed" | "batch-completed",
    timeoutMilliseconds: number,
    onProgress: (progress: SimulationProgress) => void,
    readResult: (event: SimulationEvent) => T
  ): Promise<T> {
    if (this.#disposed) {
      return Promise.reject(
        makeError(
          requestId,
          "disposed",
          "Simulation client is no longer available"
        )
      );
    }
    if (this.#pending.has(requestId)) {
      return Promise.reject(
        makeError(
          requestId,
          "duplicate-request",
          "A simulation with this request ID is already running"
        )
      );
    }
    if (!isBoundaryPayloadWithinLimit(command)) {
      return Promise.reject(
        makeError(
          requestId,
          "payload-too-large",
          "Simulation request exceeded the boundary payload limit"
        )
      );
    }

    const child = this.#runtime.getUtility();
    const { port1, port2 } = this.#runtime.createChannel();

    return new Promise<T>((resolve, reject) => {
      let finished = false;
      let timer: unknown;

      const postCancel = (): void => {
        try {
          port1.postMessage({
            kind: "cancel",
            contractVersion: CONTRACT_VERSION,
            requestId
          } satisfies SimulationCommand);
        } catch {
          // The operation is already failing; cleanup below remains authoritative.
        }
      };

      const cleanup = (): void => {
        if (finished) {
          return;
        }
        finished = true;
        try {
          this.#runtime.clearTimer(timer);
        } catch {
          // Cleanup continues even if an injected timer backend is unavailable.
        }
        try {
          child.off("exit", onUtilityExit);
        } catch {
          // The utility may already be gone.
        }
        try {
          port1.off("message", onMessage);
          port1.off("close", onPortClose);
        } catch {
          // The port may already have dropped its listeners.
        }
        try {
          port1.close();
        } catch {
          // Closing an already-closed port is still a completed cleanup.
        }
        this.#pending.delete(requestId);
      };

      const fail = (error: SimulationBoundaryError, cancel = true): void => {
        if (finished) {
          return;
        }
        if (cancel) {
          postCancel();
        }
        cleanup();
        reject(error);
      };

      const onUtilityExit = (code: number): void => {
        try {
          this.#runtime.utilityUnavailable(child);
        } catch {
          // The boundary rejection remains authoritative if cleanup also fails.
        }
        fail(
          makeError(
            requestId,
            "utility-exited",
            `Simulation utility exited unexpectedly (code ${code})`,
            true
          ),
          false
        );
      };

      const onPortClose = (): void => {
        try {
          this.#runtime.utilityUnavailable(child);
        } catch {
          // The boundary rejection remains authoritative if cleanup also fails.
        }
        fail(
          makeError(
            requestId,
            "utility-exited",
            "Simulation utility became unavailable after closing its response channel",
            true
          ),
          false
        );
      };

      const onMessage = (message: { data: unknown }): void => {
        if (!isBoundaryPayloadWithinLimit(message.data)) {
          fail(
            makeError(
              requestId,
              "payload-too-large",
              "Simulation utility response exceeded the boundary payload limit"
            )
          );
          return;
        }

        const parsed = simulationEventSchema.safeParse(message.data);
        if (!parsed.success) {
          fail(
            makeError(
              requestId,
              "protocol-error",
              "Simulation utility returned an invalid event"
            )
          );
          return;
        }

        const event = parsed.data;
        if (requestIdOfEvent(event) !== requestId) {
          fail(
            makeError(
              requestId,
              "protocol-error",
              "Simulation utility returned a mismatched request ID"
            )
          );
          return;
        }

        if (event.kind === "progress") {
          try {
            onProgress(event.progress);
          } catch {
            // A presentation callback cannot corrupt the operation protocol.
          }
          return;
        }
        if (event.kind === "failed") {
          if (
            event.error.requestId !== requestId ||
            event.error.contractVersion !== CONTRACT_VERSION
          ) {
            fail(
              makeError(
                requestId,
                "protocol-error",
                "Simulation utility returned a mismatched error envelope"
              )
            );
            return;
          }
          fail(new SimulationBoundaryError(event.error), false);
          return;
        }
        if (event.kind === "cancelled") {
          fail(
            makeError(
              requestId,
              "cancelled",
              `Simulation cancelled at checkpoint ${event.completed} of ${event.total}`
            ),
            false
          );
          return;
        }
        if (event.kind !== expectedTerminal) {
          fail(
            makeError(
              requestId,
              "protocol-error",
              "Simulation utility returned an unexpected terminal event"
            )
          );
          return;
        }

        try {
          const result = readResult(event);
          cleanup();
          resolve(result);
        } catch (error) {
          fail(
            error instanceof SimulationBoundaryError
              ? error
              : makeError(
                  requestId,
                  "protocol-error",
                  "Simulation utility result could not be correlated"
                )
          );
        }
      };

      const rejectDisposed = (): void => {
        fail(
          makeError(
            requestId,
            "disposed",
            "Simulation client was disposed while work was running"
          ),
          false
        );
      };

      this.#pending.set(requestId, {
        cancel: postCancel,
        rejectDisposed
      });
      child.once("exit", onUtilityExit);
      port1.on("message", onMessage);
      port1.on("close", onPortClose);
      port1.start();
      timer = this.#runtime.setTimer(() => {
        fail(
          makeError(
            requestId,
            "timeout",
            "Simulation utility did not respond before the deadline",
            true
          )
        );
      }, timeoutMilliseconds);

      try {
        child.postMessage({ kind: "cbb:connect" }, [port2]);
        port1.postMessage(command);
      } catch {
        fail(
          makeError(
            requestId,
            "utility-exited",
            "Simulation utility could not accept the request",
            true
          ),
          false
        );
      }
    });
  }
}
