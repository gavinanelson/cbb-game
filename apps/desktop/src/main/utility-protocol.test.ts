import {
  CONTRACT_VERSION,
  MAX_BOUNDARY_PAYLOAD_BYTES,
  type ConfigureDynastyControlRequest,
  type CreateDynastyRequest,
  type SimulateGameBatchRequest,
  type SimulateGameRequest,
  type SimulateGameResult,
  type StartLiveGameSessionResult,
  type SimulationCommand,
  type SimulationEvent,
  type UtilityEvent
} from "@cbb/contracts";
import { describe, expect, it, vi } from "vitest";

import {
  attachUtilityPort,
  type NativeSimulationBindings,
  type UtilityPort
} from "./utility-protocol.js";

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

function liveStartResult(
  requestId: string,
  gameId: string
): StartLiveGameSessionResult {
  const strategy = {
    pace: "balanced" as const,
    offense: "motion" as const,
    defense: "standardMan" as const,
    threePointEmphasis: 50,
    rimPressure: 50,
    defensivePressure: 50
  };
  const program = (id: string, shortName: string) => ({
    id,
    displayName: `${shortName} University`,
    shortName,
    locationName: shortName,
    primaryColor: "#111111",
    secondaryColor: "#eeeeee",
    conferenceId: "conference-1",
    conferenceName: "Conference",
    arenaId: `arena-${id}`,
    arenaName: `${shortName} Arena`,
    arenaLocation: shortName,
    arenaCapacity: 9_000,
    rosterCount: 7
  });
  const home = program("prg_00000001", "North Harbor");
  const away = program("prg_00000002", "Dawn State");
  const players = Array.from({ length: 14 }, (_, index) => ({
    playerId: `ply_${String(index + 1).padStart(8, "0")}`,
    programId: index < 7 ? home.id : away.id,
    displayName: `Player ${index + 1}`,
    jerseyNumber: String(index + 1).padStart(2, "0"),
    fatigue: 0,
    personalFouls: 0,
    onFloor: index < 5 || (index >= 7 && index < 12)
  }));
  return {
    contractVersion: CONTRACT_VERSION,
    requestId,
    session: {
      sessionId: "lgs_00000001",
      mode: "liveCoach",
      status: "ready",
      snapshotDigest: "a".repeat(64),
      revealedEventCount: 0,
      game: {
        gameId,
        seasonId: "ssn_00002026",
        seasonYear: 2026,
        day: 42,
        arenaName: home.arenaName,
        home,
        away
      },
      controlledProgramId: home.id,
      period: 1,
      gameClockSeconds: 1_200,
      shotClockSeconds: 30,
      possessionTeamId: home.id,
      home: {
        programId: home.id,
        points: 0,
        possessions: 0,
        currentPeriodFouls: 0,
        lineup: players.slice(0, 5).map((player) => player.playerId),
        strategy
      },
      away: {
        programId: away.id,
        points: 0,
        possessions: 0,
        currentPeriodFouls: 0,
        lineup: players.slice(7, 12).map((player) => player.playerId),
        strategy
      },
      players,
      commandCount: 0,
      persisted: false
    },
    events: []
  };
}

class FakeUtilityPort implements UtilityPort {
  readonly posted: UtilityEvent[] = [];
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

  postMessage(message: unknown): void {
    if (this.closed) {
      throw new Error("port closed");
    }
    this.posted.push(message as UtilityEvent);
  }

  start(): void {}

  emitMessage(data: unknown): void {
    for (const listener of this.#messages) {
      listener({ data });
    }
  }

  emitClose(): void {
    this.closed = true;
    for (const listener of this.#closes) {
      listener();
    }
  }
}

function command(request = gameRequest()): SimulationCommand {
  return {
    kind: "simulate-game",
    contractVersion: CONTRACT_VERSION,
    databasePath: "/tmp/cbb.sqlite",
    request
  };
}

function lastFailure(
  port: FakeUtilityPort
): Extract<SimulationEvent, { kind: "failed" }> {
  const event = port.posted.at(-1);
  expect(event?.kind).toBe("failed");
  return event as Extract<SimulationEvent, { kind: "failed" }>;
}

describe("utility process protocol", () => {
  it("routes Careers through the isolated native boundary and preserves the stable atomic blocker", async () => {
    const port = new FakeUtilityPort();
    const executeCareersCommand = vi.fn().mockResolvedValue(
      JSON.stringify({
        ok: false,
        error: {
          code: "atomic-authority-unavailable",
          message:
            "This decision is unavailable until its Basketball and Economy authorities can commit atomically.",
          retryable: false
        }
      })
    );
    attachUtilityPort(port, {
      simulateGameAndPersist: vi.fn(),
      executeCareersCommand
    });

    port.emitMessage({
      kind: "load-careers",
      contractVersion: CONTRACT_VERSION,
      databasePath: "/tmp/private-careers-save.sqlite",
      request: {
        contractVersion: CONTRACT_VERSION,
        requestId: "careers-load-protocol-001"
      }
    });

    await vi.waitFor(() => expect(port.posted).toHaveLength(1));
    expect(lastFailure(port).error).toMatchObject({
      requestId: "careers-load-protocol-001",
      code: "atomic-authority-unavailable",
      message:
        "This decision is unavailable until its Basketball and Economy authorities can commit atomically.",
      retryable: false
    });
    const nativeInput = JSON.parse(
      executeCareersCommand.mock.calls[0]?.[0] as string
    ) as Record<string, unknown>;
    expect(nativeInput).toEqual({
      kind: "load-careers",
      contractVersion: CONTRACT_VERSION,
      request: {
        contractVersion: CONTRACT_VERSION,
        requestId: "careers-load-protocol-001"
      }
    });
    expect(nativeInput).not.toHaveProperty("databasePath");
    expect(executeCareersCommand).toHaveBeenCalledWith(
      expect.any(String),
      "/tmp/private-careers-save.sqlite"
    );
  });

  it("routes economy commands without placing the database path in native JSON", async () => {
    const port = new FakeUtilityPort();
    const executeEconomyCommand = vi
      .fn()
      .mockResolvedValue(JSON.stringify({ ok: false, code: "conflict" }));
    attachUtilityPort(port, {
      simulateGameAndPersist: vi.fn(),
      executeEconomyCommand
    });

    port.emitMessage({
      kind: "load-economy",
      contractVersion: CONTRACT_VERSION,
      databasePath: "/tmp/private-cbb-save.sqlite",
      request: {
        contractVersion: CONTRACT_VERSION,
        requestId: "economy-load-protocol-001"
      }
    });

    await vi.waitFor(() => expect(port.posted).toHaveLength(1));
    expect(lastFailure(port).error).toMatchObject({
      requestId: "economy-load-protocol-001",
      code: "conflict",
      retryable: true
    });
    expect(lastFailure(port).error.message).not.toContain("/tmp");
    const nativeInput = JSON.parse(
      executeEconomyCommand.mock.calls[0]?.[0] as string
    ) as Record<string, unknown>;
    expect(nativeInput).toEqual({
      kind: "load-economy",
      contractVersion: CONTRACT_VERSION,
      request: {
        contractVersion: CONTRACT_VERSION,
        requestId: "economy-load-protocol-001"
      }
    });
    expect(nativeInput).not.toHaveProperty("databasePath");
    expect(executeEconomyCommand).toHaveBeenCalledWith(
      expect.any(String),
      "/tmp/private-cbb-save.sqlite"
    );
  });

  it("routes Programs commands without placing the database path in native JSON", async () => {
    const port = new FakeUtilityPort();
    const executeProgramsCommand = vi.fn().mockResolvedValue(
      JSON.stringify({
        ok: false,
        code: "atomic-authority-unavailable"
      })
    );
    attachUtilityPort(port, {
      simulateGameAndPersist: vi.fn(),
      executeProgramsCommand
    });

    port.emitMessage({
      kind: "load-programs",
      contractVersion: CONTRACT_VERSION,
      databasePath: "/tmp/private-programs-save.sqlite",
      request: {
        contractVersion: CONTRACT_VERSION,
        requestId: "programs-load-protocol-001"
      }
    });

    await vi.waitFor(() => expect(port.posted).toHaveLength(1));
    expect(lastFailure(port).error).toMatchObject({
      requestId: "programs-load-protocol-001",
      code: "atomic-authority-unavailable",
      retryable: false
    });
    expect(lastFailure(port).error.message).not.toContain("/tmp");
    const nativeInput = JSON.parse(
      executeProgramsCommand.mock.calls[0]?.[0] as string
    ) as Record<string, unknown>;
    expect(nativeInput).toEqual({
      kind: "load-programs",
      contractVersion: CONTRACT_VERSION,
      request: {
        contractVersion: CONTRACT_VERSION,
        requestId: "programs-load-protocol-001"
      }
    });
    expect(nativeInput).not.toHaveProperty("databasePath");
    expect(executeProgramsCommand).toHaveBeenCalledWith(
      expect.any(String),
      "/tmp/private-programs-save.sqlite"
    );
  });

  it.each([
    {
      kind: "apply-programs-action" as const,
      requestId: "programs-action-protocol-001",
      request: {
        contractVersion: CONTRACT_VERSION,
        requestId: "programs-action-protocol-001",
        expectedRevision: 0,
        expectedDigest: "a".repeat(64),
        expectedOrchestrationRefsHash: "b".repeat(64),
        expectedCheckpointDigest: "c".repeat(64),
        checkpointAction: "continue" as const,
        action: {
          action: "advance-facility-project" as const,
          action_id: "programs-action-protocol-001",
          program_id: "prg_00000001",
          project_id: "facility-project-001"
        }
      }
    },
    {
      kind: "apply-institutional-action" as const,
      requestId: "programs-institutional-protocol-001",
      request: {
        contractVersion: CONTRACT_VERSION,
        requestId: "programs-institutional-protocol-001",
        expectedProgramsRevision: 0,
        expectedProgramsDigest: "a".repeat(64),
        expectedProgramsOrchestrationRefsHash: "b".repeat(64),
        expectedEconomyRevision: 0,
        expectedEconomyDigest: "d".repeat(64),
        expectedCheckpointDigest: "c".repeat(64),
        checkpointAction: "continue" as const,
        action: {
          action: "accept-funded-job-offer" as const,
          authorizationId: "destination-authorization-001",
          departureAuthorizationId: "departure-authorization-001",
          offerId: "job-offer-001",
          destinationProgramId: "prg_00000002"
        }
      }
    }
  ])(
    "routes $kind to Programs and never Dynasty",
    async ({ kind, requestId, request }) => {
      const port = new FakeUtilityPort();
      const executeProgramsCommand = vi
        .fn()
        .mockResolvedValue(JSON.stringify({ ok: false, code: "conflict" }));
      const executeDynastyCommand = vi.fn();
      attachUtilityPort(port, {
        simulateGameAndPersist: vi.fn(),
        executeProgramsCommand,
        executeDynastyCommand
      });

      port.emitMessage({
        kind,
        contractVersion: CONTRACT_VERSION,
        databasePath: "/tmp/private-programs-save.sqlite",
        request
      });

      await vi.waitFor(() => expect(port.posted).toHaveLength(1));
      expect(lastFailure(port).error).toMatchObject({
        requestId,
        code: "conflict",
        retryable: true
      });
      expect(executeProgramsCommand).toHaveBeenCalledTimes(1);
      expect(executeDynastyCommand).not.toHaveBeenCalled();
      expect(
        JSON.parse(executeProgramsCommand.mock.calls[0]?.[0] as string)
      ).toEqual({
        kind,
        contractVersion: CONTRACT_VERSION,
        request
      });
      expect(executeProgramsCommand).toHaveBeenCalledWith(
        expect.any(String),
        "/tmp/private-programs-save.sqlite"
      );
    }
  );

  it("routes strict player statistics reads without leaking the database path", async () => {
    const port = new FakeUtilityPort();
    const executePlayerStatisticsCommand = vi.fn().mockResolvedValue(
      JSON.stringify({
        ok: true,
        result: {
          contractVersion: 1,
          requestId: "player-statistics-protocol-001",
          statistics: {
            minimumGames: 1,
            players: [],
            provenance: {
              asOfDay: 0,
              authority: "basketball",
              checkpointSequence: 0,
              datasetId: "player-season-statistics:current:ssn_00002026",
              revision: 0
            },
            scope: "current",
            season: 2026
          }
        }
      })
    );
    attachUtilityPort(port, {
      simulateGameAndPersist: vi.fn(),
      executePlayerStatisticsCommand
    });

    port.emitMessage({
      kind: "load-player-season-statistics",
      contractVersion: CONTRACT_VERSION,
      databasePath: "/tmp/private-statistics-save.sqlite",
      request: {
        contractVersion: CONTRACT_VERSION,
        requestId: "player-statistics-protocol-001",
        minimumGames: 1,
        programId: "prg_00000001",
        scope: "current",
        season: 2026
      }
    });

    await vi.waitFor(() => expect(port.posted).toHaveLength(1));
    expect(port.posted[0]).toMatchObject({
      kind: "player-season-statistics-loaded",
      result: {
        requestId: "player-statistics-protocol-001",
        statistics: {
          players: [],
          scope: "current",
          season: 2026
        }
      }
    });
    const nativeInput = JSON.parse(
      executePlayerStatisticsCommand.mock.calls[0]?.[0] as string
    ) as Record<string, unknown>;
    expect(nativeInput).toEqual({
      kind: "load-player-season-statistics",
      contractVersion: CONTRACT_VERSION,
      request: {
        contractVersion: CONTRACT_VERSION,
        requestId: "player-statistics-protocol-001",
        minimumGames: 1,
        programId: "prg_00000001",
        scope: "current",
        season: 2026
      }
    });
    expect(nativeInput).not.toHaveProperty("databasePath");
    expect(executePlayerStatisticsCommand).toHaveBeenCalledWith(
      expect.any(String),
      "/tmp/private-statistics-save.sqlite"
    );
  });

  it("routes a development cancellation at a safe checkpoint", async () => {
    const port = new FakeUtilityPort();
    const executeDevelopmentCommand = vi.fn().mockResolvedValue(
      JSON.stringify({
        ok: true,
        result: {
          contractVersion: CONTRACT_VERSION,
          requestId: "development-initialize-cancel-001",
          status: "cancelled",
          idempotentReplay: false
        }
      })
    );
    attachUtilityPort(port, {
      simulateGameAndPersist: vi.fn(),
      executeDevelopmentCommand
    });

    port.emitMessage({
      kind: "initialize-development",
      contractVersion: CONTRACT_VERSION,
      databasePath: "/tmp/private-cbb-save.sqlite",
      request: {
        contractVersion: CONTRACT_VERSION,
        requestId: "development-initialize-cancel-001",
        programId: "prg_00000000",
        expectedCheckpointDigest: "a".repeat(64),
        checkpointAction: "cancel"
      }
    });

    await vi.waitFor(() => expect(port.posted).toHaveLength(1));
    expect(port.posted[0]).toMatchObject({
      kind: "development-command-completed",
      result: {
        requestId: "development-initialize-cancel-001",
        status: "cancelled"
      }
    });
    const nativeInput = JSON.parse(
      executeDevelopmentCommand.mock.calls[0]?.[0] as string
    ) as Record<string, unknown>;
    expect(nativeInput).not.toHaveProperty("databasePath");
    expect(executeDevelopmentCommand).toHaveBeenCalledWith(
      expect.any(String),
      "/tmp/private-cbb-save.sqlite"
    );
  });

  it("rejects a development result with mismatched request correlation", async () => {
    const port = new FakeUtilityPort();
    attachUtilityPort(port, {
      simulateGameAndPersist: vi.fn(),
      executeDevelopmentCommand: vi.fn().mockResolvedValue(
        JSON.stringify({
          ok: true,
          result: {
            contractVersion: CONTRACT_VERSION,
            requestId: "development-load-spoofed-001",
            status: "loaded",
            idempotentReplay: false
          }
        })
      )
    });

    port.emitMessage({
      kind: "load-development",
      contractVersion: CONTRACT_VERSION,
      databasePath: "/tmp/private-cbb-save.sqlite",
      request: {
        contractVersion: CONTRACT_VERSION,
        requestId: "development-load-001"
      }
    });

    await vi.waitFor(() => expect(port.posted).toHaveLength(1));
    expect(lastFailure(port).error).toMatchObject({
      requestId: "development-load-001",
      code: "protocol-error"
    });
  });

  it("rejects malformed development native outcomes", async () => {
    const port = new FakeUtilityPort();
    attachUtilityPort(port, {
      simulateGameAndPersist: vi.fn(),
      executeDevelopmentCommand: vi
        .fn()
        .mockResolvedValue(JSON.stringify({ ok: true, result: {} }))
    });

    port.emitMessage({
      kind: "load-development",
      contractVersion: CONTRACT_VERSION,
      databasePath: "/tmp/private-cbb-save.sqlite",
      request: {
        contractVersion: CONTRACT_VERSION,
        requestId: "development-load-malformed-001"
      }
    });

    await vi.waitFor(() => expect(port.posted).toHaveLength(1));
    expect(lastFailure(port).error).toMatchObject({
      requestId: "development-load-malformed-001",
      code: "protocol-error"
    });
  });

  it("rejects a correlated loaded development result without its view", async () => {
    const port = new FakeUtilityPort();
    attachUtilityPort(port, {
      simulateGameAndPersist: vi.fn(),
      executeDevelopmentCommand: vi.fn().mockResolvedValue(
        JSON.stringify({
          ok: true,
          result: {
            contractVersion: CONTRACT_VERSION,
            requestId: "development-load-missing-view-001",
            status: "loaded",
            idempotentReplay: false
          }
        })
      )
    });

    port.emitMessage({
      kind: "load-development",
      contractVersion: CONTRACT_VERSION,
      databasePath: "/tmp/private-cbb-save.sqlite",
      request: {
        contractVersion: CONTRACT_VERSION,
        requestId: "development-load-missing-view-001"
      }
    });

    await vi.waitFor(() => expect(port.posted).toHaveLength(1));
    expect(lastFailure(port).error).toMatchObject({
      requestId: "development-load-missing-view-001",
      code: "protocol-error"
    });
  });

  it("routes app-owned storage paths outside native command JSON", async () => {
    const port = new FakeUtilityPort();
    const executeStorageCommand = vi.fn().mockResolvedValue(
      JSON.stringify({
        ok: true,
        result: {
          kind: "save-backup-created",
          contractVersion: CONTRACT_VERSION,
          requestId: "backup-create-001",
          backup: {
            backupId: "1",
            createdAt: "2026-07-29T12:00:00Z",
            byteLength: "4096",
            fileDigest: "a".repeat(64),
            schemaVersion: 6,
            authoritativeDigest: "b".repeat(64),
            metadata: {
              schemaVersion: 6,
              contractVersion: 1,
              simulationVersion: "0.1.0",
              rulesetVersion: "coastline-v1",
              rngVersion: "chacha8-v1",
              packSchemaVersion: 1,
              generatedUniverseVersion: "coastline-v1"
            }
          },
          removedBackupIds: []
        }
      })
    );
    attachUtilityPort(port, {
      simulateGameAndPersist: vi.fn(),
      executeStorageCommand
    });

    port.emitMessage({
      kind: "create-save-backup",
      contractVersion: CONTRACT_VERSION,
      applicationRoot: "/tmp/main-owned",
      databasePath: "/tmp/main-owned/cbb-dynasty.sqlite",
      request: {
        contractVersion: CONTRACT_VERSION,
        requestId: "backup-create-001"
      }
    });

    await vi.waitFor(() => expect(port.posted).toHaveLength(1));
    expect(port.posted[0]).toMatchObject({
      kind: "save-backup-created",
      requestId: "backup-create-001",
      backup: { backupId: "1" }
    });
    const nativeInput = JSON.parse(
      executeStorageCommand.mock.calls[0]?.[0] as string
    ) as Record<string, unknown>;
    expect(nativeInput).toEqual({
      kind: "create-save-backup",
      contractVersion: CONTRACT_VERSION,
      requestId: "backup-create-001"
    });
    expect(nativeInput).not.toHaveProperty("applicationRoot");
    expect(nativeInput).not.toHaveProperty("databasePath");
    expect(executeStorageCommand).toHaveBeenCalledWith(
      expect.any(String),
      "/tmp/main-owned",
      "/tmp/main-owned/cbb-dynasty.sqlite"
    );
  });

  it("maps storage failures to safe stable errors", async () => {
    const port = new FakeUtilityPort();
    attachUtilityPort(port, {
      simulateGameAndPersist: vi.fn(),
      executeStorageCommand: vi
        .fn()
        .mockResolvedValue(JSON.stringify({ ok: false, code: "future-schema" }))
    });

    port.emitMessage({
      kind: "scan-save-recovery",
      contractVersion: CONTRACT_VERSION,
      applicationRoot: "/tmp/main-owned",
      databasePath: "/tmp/main-owned/cbb-dynasty.sqlite",
      request: {
        contractVersion: CONTRACT_VERSION,
        requestId: "backup-scan-001"
      }
    });

    await vi.waitFor(() => expect(port.posted).toHaveLength(1));
    expect(lastFailure(port).error).toMatchObject({
      requestId: "backup-scan-001",
      code: "future-schema",
      retryable: false
    });
    expect(lastFailure(port).error.message).not.toContain("/tmp");
  });

  it("rejects a duplicate work message while one storage request is pending", async () => {
    const port = new FakeUtilityPort();
    let resolveNative!: (value: string) => void;
    const executeStorageCommand = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveNative = resolve;
        })
    );
    attachUtilityPort(port, {
      simulateGameAndPersist: vi.fn(),
      executeStorageCommand
    });
    const work = {
      kind: "list-save-backups",
      contractVersion: CONTRACT_VERSION,
      applicationRoot: "/tmp/main-owned",
      databasePath: "/tmp/main-owned/cbb-dynasty.sqlite",
      request: {
        contractVersion: CONTRACT_VERSION,
        requestId: "backup-list-pending-001"
      }
    };

    port.emitMessage(work);
    port.emitMessage(work);

    await vi.waitFor(() => expect(port.posted).toHaveLength(1));
    expect(lastFailure(port).error).toMatchObject({
      requestId: "backup-list-pending-001",
      code: "protocol-error"
    });
    resolveNative(
      JSON.stringify({
        ok: true,
        result: {
          kind: "save-backups-listed",
          contractVersion: CONTRACT_VERSION,
          requestId: "backup-list-pending-001",
          backups: []
        }
      })
    );
    await Promise.resolve();
    expect(port.posted).toHaveLength(1);
  });

  it("drops a late native storage result after its response port closes", async () => {
    const port = new FakeUtilityPort();
    let resolveNative!: (value: string) => void;
    const executeStorageCommand = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveNative = resolve;
        })
    );
    attachUtilityPort(port, {
      simulateGameAndPersist: vi.fn(),
      executeStorageCommand
    });

    port.emitMessage({
      kind: "list-save-backups",
      contractVersion: CONTRACT_VERSION,
      applicationRoot: "/tmp/main-owned",
      databasePath: "/tmp/main-owned/cbb-dynasty.sqlite",
      request: {
        contractVersion: CONTRACT_VERSION,
        requestId: "backup-list-closed-001"
      }
    });
    port.emitClose();
    resolveNative(
      JSON.stringify({
        ok: true,
        result: {
          kind: "save-backups-listed",
          contractVersion: CONTRACT_VERSION,
          requestId: "backup-list-closed-001",
          backups: []
        }
      })
    );

    await Promise.resolve();
    await Promise.resolve();
    expect(port.posted).toHaveLength(0);
  });

  it("correlates a strict native dynasty result without exposing its database path", async () => {
    const port = new FakeUtilityPort();
    const request: CreateDynastyRequest = {
      contractVersion: CONTRACT_VERSION,
      requestId: "dynasty-create-001",
      mode: "program",
      seed: "42",
      rules: { preset: "coastline-v1", startSeason: 2026 }
    };
    const executeDynastyCommand = vi.fn().mockResolvedValue(
      JSON.stringify({
        ok: true,
        result: {
          contractVersion: CONTRACT_VERSION,
          requestId: request.requestId,
          mode: "program",
          summary: {
            saveId: "sav_00000000",
            seed: "42",
            worldRevision: 0,
            basketballRevision: 0,
            seasonRevision: 0,
            seasonId: "ssn_00002026",
            seasonYear: 2026,
            day: 0,
            phase: "offseason",
            rulesHash: "a".repeat(64),
            authoritativeDigest: "b".repeat(64),
            programCount: 364,
            defaultProgramId: "prg_00000000",
            control: {
              configured: true,
              mode: "program",
              programId: "prg_00000000"
            }
          }
        }
      })
    );
    attachUtilityPort(port, {
      simulateGameAndPersist: vi.fn(),
      executeDynastyCommand
    });

    port.emitMessage({
      kind: "create-dynasty",
      contractVersion: CONTRACT_VERSION,
      databasePath: "/tmp/main-owned.sqlite",
      request
    });

    await vi.waitFor(() => expect(port.posted).toHaveLength(1));
    expect(port.posted[0]).toMatchObject({
      kind: "dynasty-created",
      result: { requestId: request.requestId }
    });
    const nativeInput = JSON.parse(
      executeDynastyCommand.mock.calls[0]?.[0] as string
    ) as Record<string, unknown>;
    expect(nativeInput).not.toHaveProperty("databasePath");
    expect(executeDynastyCommand).toHaveBeenCalledWith(
      expect.any(String),
      "/tmp/main-owned.sqlite"
    );
  });

  it("routes editor authority through the dedicated native boundary without exposing its database path", async () => {
    const port = new FakeUtilityPort();
    const requestId = "editor-authority-001";
    const executeEditorPackCommand = vi.fn().mockResolvedValue(
      JSON.stringify({
        ok: true,
        result: {
          contractVersion: CONTRACT_VERSION,
          requestId,
          authority: {
            revision: 0,
            stateDigest: "a".repeat(64),
            historyDigest: "b".repeat(64),
            assetCatalogDigest: "c".repeat(64),
            sourceTopologyDigest: "d".repeat(64),
            currentParentPackId: "pck_generateduniverse",
            appliedPackIds: ["pck_generateduniverse"],
            receiptCount: 0,
            auditDigest: ""
          }
        }
      })
    );
    attachUtilityPort(port, {
      simulateGameAndPersist: vi.fn(),
      executeEditorPackCommand
    });

    port.emitMessage({
      kind: "load-editor-pack-authority",
      contractVersion: CONTRACT_VERSION,
      databasePath: "/tmp/editor-main-owned.sqlite",
      request: { contractVersion: CONTRACT_VERSION, requestId }
    });

    await vi.waitFor(() => expect(port.posted).toHaveLength(1));
    expect(port.posted[0]).toMatchObject({
      kind: "editor-pack-authority-loaded",
      result: { requestId, authority: { revision: 0 } }
    });
    const nativeInput = JSON.parse(
      executeEditorPackCommand.mock.calls[0]?.[0] as string
    ) as Record<string, unknown>;
    expect(nativeInput).not.toHaveProperty("databasePath");
    expect(executeEditorPackCommand).toHaveBeenCalledWith(
      expect.any(String),
      "/tmp/editor-main-owned.sqlite"
    );
  });

  it("correlates configured control with the requested mode and program", async () => {
    const port = new FakeUtilityPort();
    const request: ConfigureDynastyControlRequest = {
      contractVersion: CONTRACT_VERSION,
      requestId: "dynasty-configure-control-001",
      mode: "coach",
      programId: "prg_00000001"
    };
    const executeDynastyCommand = vi.fn().mockResolvedValue(
      JSON.stringify({
        ok: true,
        result: {
          contractVersion: CONTRACT_VERSION,
          requestId: request.requestId,
          summary: {
            saveId: "sav_00000000",
            seed: "42",
            worldRevision: 0,
            basketballRevision: 0,
            seasonRevision: 0,
            seasonId: "ssn_00002026",
            seasonYear: 2026,
            day: 0,
            phase: "offseason",
            rulesHash: "a".repeat(64),
            authoritativeDigest: "b".repeat(64),
            programCount: 364,
            defaultProgramId: request.programId,
            control: {
              configured: true,
              mode: request.mode,
              programId: request.programId
            }
          }
        }
      })
    );
    attachUtilityPort(port, {
      simulateGameAndPersist: vi.fn(),
      executeDynastyCommand
    });

    port.emitMessage({
      kind: "configure-dynasty-control",
      contractVersion: CONTRACT_VERSION,
      databasePath: "/tmp/main-owned.sqlite",
      request
    });

    await vi.waitFor(() => expect(port.posted).toHaveLength(1));
    expect(port.posted[0]).toMatchObject({
      kind: "dynasty-control-configured",
      result: {
        requestId: request.requestId,
        summary: {
          defaultProgramId: request.programId,
          control: {
            configured: true,
            mode: request.mode,
            programId: request.programId
          }
        }
      }
    });
    expect(
      JSON.parse(executeDynastyCommand.mock.calls[0]?.[0] as string)
    ).toEqual({
      kind: "configure-dynasty-control",
      contractVersion: CONTRACT_VERSION,
      request
    });
  });

  it("routes a read-only league snapshot through the isolated dynasty boundary", async () => {
    const port = new FakeUtilityPort();
    const requestId = "league-load-protocol-001";
    const standings = Array.from({ length: 25 }, (_, index) => ({
      seed: index + 1,
      programId: `prg_${String(index + 1).padStart(8, "0")}`,
      wins: 20 - Math.floor(index / 2),
      losses: 5 + Math.floor(index / 2),
      conferenceWins: 10 - Math.floor(index / 4),
      conferenceLosses: 2 + Math.floor(index / 4),
      pointsFor: 2_000 - index * 10,
      pointsAgainst: 1_700 + index * 5
    }));
    const poll = standings.map((entry, index) => ({
      rank: index + 1,
      programId: entry.programId,
      scoreBasisPoints: 40_000 - index * 100
    }));
    const executeDynastyCommand = vi.fn().mockResolvedValue(
      JSON.stringify({
        ok: true,
        result: {
          contractVersion: CONTRACT_VERSION,
          requestId,
          league: {
            summary: {
              saveId: "sav_00000000",
              seed: "42",
              worldRevision: 0,
              basketballRevision: 0,
              seasonRevision: 0,
              seasonId: "ssn_00002026",
              seasonYear: 2026,
              day: 90,
              phase: "conference",
              rulesHash: "a".repeat(64),
              authoritativeDigest: "b".repeat(64),
              programCount: 25,
              defaultProgramId: standings[0]!.programId,
              control: {
                configured: true,
                mode: "program",
                programId: standings[0]!.programId
              }
            },
            asOfDay: 90,
            conferences: [
              {
                conferenceId: "con_00000001",
                conferenceName: "Coastal Conference",
                conferenceShortName: "COAST",
                entries: standings
              }
            ],
            polls: {
              media: poll,
              coaches: poll,
              analytics: poll,
              tournamentResume: poll
            }
          }
        }
      })
    );
    attachUtilityPort(port, {
      simulateGameAndPersist: vi.fn(),
      executeDynastyCommand
    });

    port.emitMessage({
      kind: "load-league-snapshot",
      contractVersion: CONTRACT_VERSION,
      databasePath: "/tmp/main-owned.sqlite",
      request: { contractVersion: CONTRACT_VERSION, requestId }
    });

    await vi.waitFor(() => expect(port.posted).toHaveLength(1));
    expect(port.posted[0]).toMatchObject({
      kind: "league-snapshot-loaded",
      result: {
        requestId,
        league: { asOfDay: 90 }
      }
    });
    const nativeInput = JSON.parse(
      executeDynastyCommand.mock.calls[0]?.[0] as string
    ) as Record<string, unknown>;
    expect(nativeInput).toEqual({
      kind: "load-league-snapshot",
      contractVersion: CONTRACT_VERSION,
      request: { contractVersion: CONTRACT_VERSION, requestId }
    });
    expect(nativeInput).not.toHaveProperty("databasePath");
  });

  it("rejects a structurally valid native dynasty result with mismatched request identity", async () => {
    const port = new FakeUtilityPort();
    const request: CreateDynastyRequest = {
      contractVersion: CONTRACT_VERSION,
      requestId: "dynasty-create-mismatch-001",
      mode: "program",
      seed: "42",
      rules: { preset: "coastline-v1", startSeason: 2026 }
    };
    attachUtilityPort(port, {
      simulateGameAndPersist: vi.fn(),
      executeDynastyCommand: vi.fn().mockResolvedValue(
        JSON.stringify({
          ok: true,
          result: {
            contractVersion: CONTRACT_VERSION,
            requestId: request.requestId,
            mode: "coach",
            summary: {
              saveId: "sav_00000000",
              seed: "42",
              worldRevision: 0,
              basketballRevision: 0,
              seasonRevision: 0,
              seasonId: "ssn_00002026",
              seasonYear: 2026,
              day: 0,
              phase: "offseason",
              rulesHash: "a".repeat(64),
              authoritativeDigest: "b".repeat(64),
              programCount: 364,
              defaultProgramId: "prg_00000000",
              control: {
                configured: true,
                mode: "program",
                programId: "prg_00000000"
              }
            }
          }
        })
      )
    });

    port.emitMessage({
      kind: "create-dynasty",
      contractVersion: CONTRACT_VERSION,
      databasePath: "/tmp/main-owned.sqlite",
      request
    });

    await vi.waitFor(() => expect(port.posted).toHaveLength(1));
    expect(lastFailure(port).error).toMatchObject({
      requestId: request.requestId,
      code: "protocol-error"
    });
  });

  it("keeps live game database authority out of native command JSON and maps safe failures", async () => {
    const port = new FakeUtilityPort();
    const executeLiveGameCommand = vi.fn().mockResolvedValue(
      JSON.stringify({
        ok: false,
        code: "not-found"
      })
    );
    attachUtilityPort(port, {
      simulateGameAndPersist: vi.fn(),
      executeLiveGameCommand
    });

    port.emitMessage({
      kind: "start-live-game-session",
      contractVersion: CONTRACT_VERSION,
      databasePath: "/tmp/main-owned-live.sqlite",
      request: {
        contractVersion: CONTRACT_VERSION,
        requestId: "live-start-001",
        programId: "prg_00000001",
        gameId: "gam_00000001",
        mode: "liveCoach"
      }
    });

    await vi.waitFor(() => expect(port.posted).toHaveLength(1));
    expect(lastFailure(port).error).toMatchObject({
      requestId: "live-start-001",
      code: "not-found"
    });
    const nativeInput = JSON.parse(
      executeLiveGameCommand.mock.calls[0]?.[0] as string
    ) as Record<string, unknown>;
    expect(nativeInput).not.toHaveProperty("databasePath");
    expect(executeLiveGameCommand).toHaveBeenCalledWith(
      expect.any(String),
      "/tmp/main-owned-live.sqlite"
    );
  });

  it("round-trips persisted game plans through the live-game utility boundary", async () => {
    const port = new FakeUtilityPort();
    const strategy = {
      pace: "fast",
      offense: "fiveOut",
      defense: "fullCourtPressure",
      threePointEmphasis: 88,
      rimPressure: 34,
      defensivePressure: 91
    } as const;
    const executeLiveGameCommand = vi.fn().mockResolvedValue(
      JSON.stringify({
        ok: true,
        result: {
          contractVersion: CONTRACT_VERSION,
          requestId: "save-game-plan-001",
          gamePlan: {
            seasonId: "ssn_00002026",
            seasonYear: 2026,
            programId: "prg_00000001",
            gameId: "game_00000042",
            revision: 1,
            persisted: true,
            strategySource: "game-override",
            strategy
          }
        }
      })
    );
    attachUtilityPort(port, {
      simulateGameAndPersist: vi.fn(),
      executeLiveGameCommand
    });

    port.emitMessage({
      kind: "save-game-plan",
      contractVersion: CONTRACT_VERSION,
      databasePath: "/tmp/main-owned-live.sqlite",
      request: {
        contractVersion: CONTRACT_VERSION,
        requestId: "save-game-plan-001",
        programId: "prg_00000001",
        seasonId: "ssn_00002026",
        gameId: "game_00000042",
        expectedRevision: 0,
        strategy
      }
    });

    await vi.waitFor(() => expect(port.posted).toHaveLength(1));
    expect(port.posted[0]).toMatchObject({
      kind: "game-plan-saved",
      result: {
        requestId: "save-game-plan-001",
        gamePlan: {
          programId: "prg_00000001",
          gameId: "game_00000042",
          revision: 1,
          strategySource: "game-override",
          strategy
        }
      }
    });
    const nativeInput = JSON.parse(
      executeLiveGameCommand.mock.calls[0]?.[0] as string
    ) as Record<string, unknown>;
    expect(nativeInput).not.toHaveProperty("databasePath");
    expect(nativeInput).toMatchObject({
      kind: "save-game-plan",
      request: {
        gameId: "game_00000042",
        expectedRevision: 0,
        strategy
      }
    });
  });

  it("rejects a live-game start result for a different game identity", async () => {
    const port = new FakeUtilityPort();
    const executeLiveGameCommand = vi.fn().mockResolvedValue(
      JSON.stringify({
        ok: true,
        result: liveStartResult("live-start-exact-game", "gam_spoofed")
      })
    );
    attachUtilityPort(port, {
      simulateGameAndPersist: vi.fn(),
      executeLiveGameCommand
    });

    port.emitMessage({
      kind: "start-live-game-session",
      contractVersion: CONTRACT_VERSION,
      databasePath: "/tmp/main-owned-live.sqlite",
      request: {
        contractVersion: CONTRACT_VERSION,
        requestId: "live-start-exact-game",
        programId: "prg_00000001",
        gameId: "gam_00000001",
        mode: "liveCoach"
      }
    });

    await vi.waitFor(() => expect(port.posted).toHaveLength(1));
    expect(lastFailure(port).error).toMatchObject({
      requestId: "live-start-exact-game",
      code: "protocol-error"
    });
  });

  it("accepts a live-game start result only for the requested exact game", async () => {
    const port = new FakeUtilityPort();
    const executeLiveGameCommand = vi.fn().mockResolvedValue(
      JSON.stringify({
        ok: true,
        result: liveStartResult("live-start-exact-game", "gam_00000001")
      })
    );
    attachUtilityPort(port, {
      simulateGameAndPersist: vi.fn(),
      executeLiveGameCommand
    });

    port.emitMessage({
      kind: "start-live-game-session",
      contractVersion: CONTRACT_VERSION,
      databasePath: "/tmp/main-owned-live.sqlite",
      request: {
        contractVersion: CONTRACT_VERSION,
        requestId: "live-start-exact-game",
        programId: "prg_00000001",
        gameId: "gam_00000001",
        mode: "liveCoach"
      }
    });

    await vi.waitFor(() => expect(port.posted).toHaveLength(1));
    expect(port.posted[0]).toMatchObject({
      kind: "live-game-session-started",
      result: {
        requestId: "live-start-exact-game",
        session: {
          controlledProgramId: "prg_00000001",
          game: { gameId: "gam_00000001" },
          mode: "liveCoach"
        }
      }
    });
  });

  it("returns a versioned error for malformed requests", async () => {
    const port = new FakeUtilityPort();
    const bindings: NativeSimulationBindings = {
      simulateGameAndPersist: vi.fn()
    };
    attachUtilityPort(port, bindings);

    port.emitMessage({
      kind: "simulate-game",
      contractVersion: CONTRACT_VERSION,
      databasePath: "",
      request: {}
    });

    await vi.waitFor(() => expect(port.posted.length).toBe(1));
    expect(lastFailure(port).error).toMatchObject({
      errorVersion: 1,
      contractVersion: CONTRACT_VERSION,
      code: "invalid-request"
    });
    expect(bindings.simulateGameAndPersist).not.toHaveBeenCalled();
  });

  it("rejects oversized payloads before contract parsing", async () => {
    const port = new FakeUtilityPort();
    const bindings: NativeSimulationBindings = {
      simulateGameAndPersist: vi.fn()
    };
    attachUtilityPort(port, bindings);

    port.emitMessage({
      requestId: "oversized-request",
      padding: "x".repeat(MAX_BOUNDARY_PAYLOAD_BYTES)
    });

    await vi.waitFor(() => expect(port.posted.length).toBe(1));
    expect(lastFailure(port).error.code).toBe("payload-too-large");
  });

  it("distinguishes unsupported contract versions", async () => {
    const port = new FakeUtilityPort();
    const bindings: NativeSimulationBindings = {
      simulateGameAndPersist: vi.fn()
    };
    attachUtilityPort(port, bindings);

    port.emitMessage({
      ...command(),
      contractVersion: CONTRACT_VERSION + 1
    });

    await vi.waitFor(() => expect(port.posted.length).toBe(1));
    expect(lastFailure(port).error).toMatchObject({
      requestId: "request-001",
      code: "unsupported-version"
    });
  });

  it("cancels a batch at a persisted checkpoint without starting the next game", async () => {
    const port = new FakeUtilityPort();
    let resolveFirst!: (json: string) => void;
    const simulateGameAndPersist = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveFirst = resolve;
        })
    );
    attachUtilityPort(port, { simulateGameAndPersist });
    const batch: SimulateGameBatchRequest = {
      contractVersion: CONTRACT_VERSION,
      requestId: "batch-001",
      games: [
        gameRequest("request-001", "game-001"),
        gameRequest("request-002", "game-002")
      ]
    };

    port.emitMessage({
      kind: "simulate-game-batch",
      contractVersion: CONTRACT_VERSION,
      databasePath: "/tmp/cbb.sqlite",
      request: batch
    });
    expect(simulateGameAndPersist).toHaveBeenCalledTimes(1);
    port.emitMessage({
      kind: "cancel",
      contractVersion: CONTRACT_VERSION,
      requestId: "batch-001"
    });
    resolveFirst(JSON.stringify(gameResult("request-001", "game-001")));

    await vi.waitFor(() =>
      expect(port.posted.some((event) => event.kind === "cancelled")).toBe(true)
    );
    expect(simulateGameAndPersist).toHaveBeenCalledTimes(1);
    expect(port.posted.at(-1)).toEqual({
      kind: "cancelled",
      contractVersion: CONTRACT_VERSION,
      requestId: "batch-001",
      completed: 1,
      total: 2
    });
  });

  it("rejects native results with spoofed correlation", async () => {
    const port = new FakeUtilityPort();
    attachUtilityPort(port, {
      simulateGameAndPersist: vi
        .fn()
        .mockResolvedValue(JSON.stringify(gameResult("spoofed-request")))
    });

    port.emitMessage(command());

    await vi.waitFor(() => expect(port.posted.at(-1)?.kind).toBe("failed"));
    expect(lastFailure(port).error.code).toBe("protocol-error");
  });

  it("does not expose raw native error details", async () => {
    const port = new FakeUtilityPort();
    attachUtilityPort(port, {
      simulateGameAndPersist: vi
        .fn()
        .mockRejectedValue(new Error("secret filesystem detail"))
    });

    port.emitMessage(command());

    await vi.waitFor(() => expect(port.posted.at(-1)?.kind).toBe("failed"));
    const failure = lastFailure(port);
    expect(failure.error.code).toBe("native-failure");
    expect(failure.error.message).not.toContain("secret");
  });
});
