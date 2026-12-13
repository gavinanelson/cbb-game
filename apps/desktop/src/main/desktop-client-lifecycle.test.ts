import { CONTRACT_VERSION } from "@cbb/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

const electronFakes = vi.hoisted(() => {
  class FakePort {
    readonly posted: unknown[] = [];
    readonly messageListeners = new Set<(message: { data: unknown }) => void>();
    readonly closeListeners = new Set<() => void>();
    closed = false;

    on(
      event: "message" | "close",
      listener: ((message: { data: unknown }) => void) | (() => void)
    ): void {
      if (event === "message") {
        this.messageListeners.add(
          listener as (message: { data: unknown }) => void
        );
      } else {
        this.closeListeners.add(listener as () => void);
      }
    }

    off(
      event: "message" | "close",
      listener: ((message: { data: unknown }) => void) | (() => void)
    ): void {
      if (event === "message") {
        this.messageListeners.delete(
          listener as (message: { data: unknown }) => void
        );
      } else {
        this.closeListeners.delete(listener as () => void);
      }
    }

    postMessage(message: unknown): void {
      this.posted.push(message);
    }

    start(): void {}

    close(): void {
      this.closed = true;
    }
  }

  class FakeUtility {
    readonly exitListeners = new Set<(code: number) => void>();
    readonly posted: unknown[] = [];
    pid = 4123;

    once(_event: "exit", listener: (code: number) => void): void {
      this.exitListeners.add(listener);
    }

    off(_event: "exit", listener: (code: number) => void): void {
      this.exitListeners.delete(listener);
    }

    postMessage(message: unknown): void {
      this.posted.push(message);
    }

    kill(): boolean {
      return true;
    }
  }

  const state: {
    lastPort: FakePort | undefined;
    utility: FakeUtility;
  } = {
    lastPort: undefined,
    utility: new FakeUtility()
  };

  class FakeMessageChannelMain {
    readonly port1: FakePort;
    readonly port2 = {};

    constructor() {
      this.port1 = new FakePort();
      state.lastPort = this.port1;
    }
  }

  return { FakeMessageChannelMain, FakeUtility, state };
});

vi.mock("electron", () => ({
  app: { isPackaged: false },
  MessageChannelMain: electronFakes.FakeMessageChannelMain,
  utilityProcess: {
    fork: () => electronFakes.state.utility
  }
}));

import { DynastyClient } from "./dynasty-client.js";
import { LiveGameClient } from "./live-game-client.js";
import type { UtilityProcessManager } from "./utility-process-manager.js";

function utilityManager(): UtilityProcessManager {
  return {
    getUtility: () => electronFakes.state.utility,
    processId: () => electronFakes.state.utility.pid,
    unavailable: vi.fn()
  } as unknown as UtilityProcessManager;
}

beforeEach(() => {
  electronFakes.state.utility = new electronFakes.FakeUtility();
  electronFakes.state.lastPort = undefined;
});

describe("desktop client lifecycle", () => {
  it("rejects and cleans an in-flight dynasty request when disposed", async () => {
    const client = new DynastyClient("/tmp/dynasty.sqlite", {
      utilityManager: utilityManager()
    });
    const pending = client.loadSummary({
      contractVersion: CONTRACT_VERSION,
      requestId: "dispose-dynasty-001"
    });
    const port = electronFakes.state.lastPort;
    expect(port?.posted).toHaveLength(1);

    client.dispose();

    await expect(pending).rejects.toMatchObject({ code: "disposed" });
    expect(port).toMatchObject({ closed: true });
    expect(port?.messageListeners.size).toBe(0);
    expect(port?.closeListeners.size).toBe(0);
    expect(electronFakes.state.utility.exitListeners.size).toBe(0);
  });

  it("rejects and cleans an in-flight live-game request when disposed", async () => {
    const client = new LiveGameClient("/tmp/dynasty.sqlite", {
      utilityManager: utilityManager()
    });
    const pending = client.startSession({
      contractVersion: CONTRACT_VERSION,
      requestId: "dispose-live-001",
      programId: "prg_00000001",
      gameId: "gam_00000001",
      mode: "instant"
    });
    const port = electronFakes.state.lastPort;
    expect(port?.posted).toHaveLength(1);

    client.dispose();

    await expect(pending).rejects.toMatchObject({ code: "disposed" });
    expect(port).toMatchObject({ closed: true });
    expect(port?.messageListeners.size).toBe(0);
    expect(port?.closeListeners.size).toBe(0);
    expect(electronFakes.state.utility.exitListeners.size).toBe(0);
  });
});
