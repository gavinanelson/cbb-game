import {
  CONTRACT_VERSION,
  MAX_BOUNDARY_PAYLOAD_BYTES,
  type SimulateGameBatchRequest,
  type SimulateGameRequest,
  type SimulateGameResult
} from "@cbb/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  OperationClient,
  type OperationPort,
  type OperationRuntime,
  type OperationUtility,
  SimulationBoundaryError
} from "./operation-client.js";

function gameRequest(
  requestId = "request-001",
  gameId = "game-001"
): SimulateGameRequest {
  return {
    contractVersion: CONTRACT_VERSION,
    requestId,
    saveSeed: "8675309",
    game: {
      gameId,
      seasonId: "2026",
      scheduledPossessions: 72,
      home: { id: "north-harbor", name: "North Harbor", strength: 88 },
      away: { id: "redwood-state", name: "Redwood State", strength: 86 }
    }
  };
}

function gameResult(
  requestId = "request-001",
  gameId = "game-001"
): SimulateGameResult {
  return {
    contractVersion: CONTRACT_VERSION,
    requestId,
    simulationVersion: "0.1.0",
    gameId,
    home: {
      teamId: "north-harbor",
      points: 94,
      possessions: 72,
      fieldGoalsMade: 40,
      fieldGoalsAttempted: 65,
      threePointersMade: 12,
      turnovers: 7
    },
    away: {
      teamId: "redwood-state",
      points: 81,
      possessions: 72,
      fieldGoalsMade: 34,
      fieldGoalsAttempted: 63,
      threePointersMade: 8,
      turnovers: 9
    },
    overtimePeriods: 0,
    checksum: "5".repeat(64)
  };
}

class FakePort implements OperationPort {
  readonly posted: unknown[] = [];
  readonly #messages = new Set<(message: { data: unknown }) => void>();
  readonly #closes = new Set<() => void>();
  closed = false;

  on(event: "message", listener: (message: { data: unknown }) => void): void;
  on(event: "close", listener: () => void): void;
  on(
    event: "message" | "close",
    listener: ((message: { data: unknown }) => void) | (() => void)
  ): void {
    if (event === "message") {
      this.#messages.add(listener as (message: { data: unknown }) => void);
    } else {
      this.#closes.add(listener as () => void);
    }
  }

  off(event: "message", listener: (message: { data: unknown }) => void): void;
  off(event: "close", listener: () => void): void;
  off(
    event: "message" | "close",
    listener: ((message: { data: unknown }) => void) | (() => void)
  ): void {
    if (event === "message") {
      this.#messages.delete(listener as (message: { data: unknown }) => void);
    } else {
      this.#closes.delete(listener as () => void);
    }
  }

  postMessage(message: unknown): void {
    this.posted.push(message);
  }

  start(): void {}

  close(): void {
    this.closed = true;
  }

  emitMessage(data: unknown): void {
    for (const listener of [...this.#messages]) {
      listener({ data });
    }
  }

  emitClose(): void {
    for (const listener of [...this.#closes]) {
      listener();
    }
  }

  get listenerCount(): number {
    return this.#messages.size + this.#closes.size;
  }
}

class FakeUtility implements OperationUtility {
  readonly posted: unknown[] = [];
  readonly #exits = new Set<(code: number) => void>();
  readonly #wrappers = new Map<
    (code: number) => void,
    (code: number) => void
  >();

  once(_event: "exit", listener: (code: number) => void): void {
    const once = (code: number): void => {
      this.#exits.delete(once);
      this.#wrappers.delete(listener);
      listener(code);
    };
    this.#wrappers.set(listener, once);
    this.#exits.add(once);
  }

  off(_event: "exit", listener: (code: number) => void): void {
    const wrapper = this.#wrappers.get(listener);
    if (wrapper !== undefined) {
      this.#exits.delete(wrapper);
      this.#wrappers.delete(listener);
    }
  }

  postMessage(message: unknown, _transfer: readonly unknown[]): void {
    this.posted.push(message);
  }

  emitExit(code: number): void {
    for (const listener of [...this.#exits]) {
      listener(code);
    }
  }
}

function testRuntime(): {
  runtime: OperationRuntime;
  utility: FakeUtility;
  ports: FakePort[];
  unavailable: FakeUtility[];
} {
  const utility = new FakeUtility();
  const ports: FakePort[] = [];
  const unavailable: FakeUtility[] = [];
  return {
    utility,
    ports,
    unavailable,
    runtime: {
      getUtility: () => utility,
      createChannel: () => {
        const port = new FakePort();
        ports.push(port);
        return { port1: port, port2: {} };
      },
      utilityUnavailable: (child) => {
        unavailable.push(child as FakeUtility);
      },
      setTimer: (callback, milliseconds) => setTimeout(callback, milliseconds),
      clearTimer: (timer) => clearTimeout(timer as NodeJS.Timeout)
    }
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("OperationClient failure isolation", () => {
  it("preserves the existing single-game request/result API", async () => {
    const { runtime, ports } = testRuntime();
    const client = new OperationClient(runtime, "/tmp/cbb.sqlite");
    const progress = vi.fn();
    const pending = client.simulateGame(gameRequest(), progress);
    const port = ports[0]!;

    port.emitMessage({
      kind: "progress",
      progress: {
        contractVersion: CONTRACT_VERSION,
        requestId: "request-001",
        phase: "simulating",
        completed: 0,
        total: 1,
        message: "Resolving game"
      }
    });
    const result = gameResult();
    port.emitMessage({ kind: "completed", result });

    await expect(pending).resolves.toEqual(result);
    expect(progress).toHaveBeenCalledOnce();
    expect(port.closed).toBe(true);
    expect(port.listenerCount).toBe(0);
  });

  it("rejects spoofed response correlation and removes all listeners", async () => {
    const { runtime, ports } = testRuntime();
    const client = new OperationClient(runtime, "/tmp/cbb.sqlite");
    const pending = client.simulateGame(gameRequest(), () => {});
    const port = ports[0]!;

    port.emitMessage({
      kind: "completed",
      result: gameResult("spoofed-request")
    });

    await expect(pending).rejects.toMatchObject({
      code: "protocol-error"
    });
    expect(port.closed).toBe(true);
    expect(port.listenerCount).toBe(0);
    expect(port.posted).toContainEqual({
      kind: "cancel",
      contractVersion: CONTRACT_VERSION,
      requestId: "request-001"
    });
  });

  it("rejects immediately and cleans up when the utility exits", async () => {
    const { runtime, utility, ports, unavailable } = testRuntime();
    const client = new OperationClient(runtime, "/tmp/cbb.sqlite");
    const pending = client.simulateGame(gameRequest(), () => {});

    utility.emitExit(17);

    await expect(pending).rejects.toMatchObject({
      code: "utility-exited",
      message: expect.stringContaining("code 17")
    });
    expect(ports[0]?.closed).toBe(true);
    expect(ports[0]?.listenerCount).toBe(0);
    expect(unavailable).toEqual([utility]);
  });

  it("classifies unexpected response-channel loss as a retryable utility exit", async () => {
    const { runtime, ports, unavailable, utility } = testRuntime();
    const client = new OperationClient(runtime, "/tmp/cbb.sqlite");
    const pending = client.simulateGame(gameRequest(), () => {});

    ports[0]?.emitClose();

    await expect(pending).rejects.toMatchObject({
      code: "utility-exited",
      envelope: { retryable: true }
    });
    expect(ports[0]?.closed).toBe(true);
    expect(ports[0]?.listenerCount).toBe(0);
    expect(unavailable).toEqual([utility]);
  });

  it("posts cooperative cancellation and reports the committed checkpoint", async () => {
    const { runtime, ports } = testRuntime();
    const client = new OperationClient(runtime, "/tmp/cbb.sqlite");
    const batch: SimulateGameBatchRequest = {
      contractVersion: CONTRACT_VERSION,
      requestId: "batch-001",
      games: [
        gameRequest("request-001", "game-001"),
        gameRequest("request-002", "game-002")
      ]
    };
    const pending = client.simulateGameBatch(batch, () => {});
    const port = ports[0]!;

    expect(client.cancel("batch-001")).toBe(true);
    expect(port.posted.at(-1)).toEqual({
      kind: "cancel",
      contractVersion: CONTRACT_VERSION,
      requestId: "batch-001"
    });
    port.emitMessage({
      kind: "cancelled",
      contractVersion: CONTRACT_VERSION,
      requestId: "batch-001",
      completed: 1,
      total: 2
    });

    await expect(pending).rejects.toMatchObject({
      code: "cancelled",
      message: expect.stringContaining("checkpoint 1 of 2")
    });
    expect(client.cancel("batch-001")).toBe(false);
  });

  it("cancels, rejects, and cleans up a timed-out operation", async () => {
    vi.useFakeTimers();
    const { runtime, ports } = testRuntime();
    const client = new OperationClient(runtime, "/tmp/cbb.sqlite", {
      simulateGameMilliseconds: 25
    });
    const pending = client.simulateGame(gameRequest(), () => {});
    const rejection = expect(pending).rejects.toMatchObject({
      code: "timeout"
    });

    await vi.advanceTimersByTimeAsync(25);
    await rejection;
    expect(ports[0]?.posted.at(-1)).toEqual({
      kind: "cancel",
      contractVersion: CONTRACT_VERSION,
      requestId: "request-001"
    });
    expect(ports[0]?.closed).toBe(true);
    expect(ports[0]?.listenerCount).toBe(0);
  });

  it("rejects oversized utility events before parsing their shape", async () => {
    const { runtime, ports } = testRuntime();
    const client = new OperationClient(runtime, "/tmp/cbb.sqlite");
    const pending = client.simulateGame(gameRequest(), () => {});

    ports[0]?.emitMessage({
      padding: "x".repeat(MAX_BOUNDARY_PAYLOAD_BYTES)
    });

    await expect(pending).rejects.toMatchObject({
      code: "payload-too-large"
    });
  });

  it("uses the typed boundary error class for structured failures", () => {
    const error = new SimulationBoundaryError({
      errorVersion: 1,
      contractVersion: 1,
      requestId: "request-001",
      code: "native-failure",
      message: "Simulation failed safely",
      retryable: true
    });

    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe("native-failure");
  });
});
