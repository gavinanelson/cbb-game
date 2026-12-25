import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  CONTRACT_VERSION,
  MAX_BOUNDARY_PAYLOAD_BYTES,
  MAX_SIMULATION_BATCH_GAMES,
  advanceCalendarRequestSchema,
  advanceOrchestrationWindowRequestSchema,
  advanceOrchestrationWindowResultSchema,
  boundaryErrorEnvelopeSchema,
  boundaryPayloadByteLength,
  advanceLiveGameSessionRequestSchema,
  createSaveBackupRequestSchema,
  createSaveBackupResultSchema,
  createDynastyRequestSchema,
  configureDynastyControlCommandSchema,
  configureDynastyControlResultSchema,
  developmentCommandSchema,
  developmentCommandResultSchema,
  developmentViewSchema,
  gameAnalyticsViewSchema,
  getGameAnalyticsRequestSchema,
  isBoundaryPayloadWithinLimit,
  leagueSnapshotViewSchema,
  liveGameCommandSchema,
  liveTacticalCommandSchema,
  loadLeagueSnapshotResultSchema,
  programsCommandResultSchema,
  programsCommandSchema,
  pendingPostseasonGameSchema,
  offseasonReviewSchema,
  recruitingCommandSchema,
  resumeLiveGameSessionRequestSchema,
  simulateGameBatchRequestSchema,
  simulationCommandSchema,
  simulateGameRequestSchema,
  simulateGameResultSchema,
  scanSaveRecoveryResultSchema,
  seasonTransitionSchema,
  startLiveGameSessionRequestSchema,
  storageCommandSchema,
  updateProgramRotationRequestSchema
} from "./index.js";

async function loadFixture(name: string): Promise<unknown> {
  const path = fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));
  return JSON.parse(await readFile(path, "utf8")) as unknown;
}

describe("v1 simulation contracts", () => {
  it("accepts the shared Rust request fixture", async () => {
    const fixture = await loadFixture("simulate-game-request.v1.json");

    expect(simulateGameRequestSchema.parse(fixture)).toEqual(fixture);
  });

  it("accepts the shared Rust result fixture", async () => {
    const fixture = await loadFixture("simulate-game-result.v1.json");

    expect(simulateGameResultSchema.parse(fixture)).toEqual(fixture);
  });

  it("rejects an unversioned request", () => {
    expect(() =>
      simulateGameRequestSchema.parse({
        requestId: "missing-version",
        saveSeed: "1",
        game: {}
      })
    ).toThrow();
  });

  it("preserves class filters, coaching decisions and resource cancellations through IPC", () => {
    const read = {
      contractVersion: CONTRACT_VERSION,
      requestId: "class-query-001"
    };
    const change = {
      ...read,
      playerId: "player-001",
      expectedRevision: 4,
      expectedDigest: "a".repeat(64),
      expectedCheckpointDigest: "b".repeat(64),
      checkpointAction: "continue"
    };
    const parse = (kind: string, request: unknown) =>
      recruitingCommandSchema.safeParse({
        kind,
        contractVersion: CONTRACT_VERSION,
        databasePath: "/tmp/cbb.sqlite",
        request
      });
    const query = {
      search: "Lee",
      position: "PG",
      pool: "transfer-portal",
      desk: "targets",
      sort: "market",
      race: "recommended",
      minStars: 3,
      affordable: "minimum",
      maxMarketCents: 50_000_000,
      reverse: true,
      focus: "player-001"
    };
    const pitch = { coach: "assistant", theme: "development" };
    for (const [kind, request] of [
      ["load-recruiting-board", { ...read, query, limit: 20 }],
      [
        "load-recruiting-board",
        { ...read, query: { ...query, race: "workedOn" } }
      ],
      [
        "load-recruiting-board",
        { ...read, query: { ...query, race: "spentThisWeek" } }
      ],
      ["allocate-attention", { ...change, points: 10, pitch }],
      ["complete-visit", { ...change, visitId: "visit-001", cancel: true }],
      [
        "request-offer",
        {
          ...change,
          withdraw: true,
          expectedEconomyRevision: 3,
          expectedEconomyDigest: "c".repeat(64)
        }
      ]
    ] as const) {
      expect(parse(kind, request)).toMatchObject({
        success: true,
        data: { request }
      });
    }
    expect(
      parse("load-recruiting-board", {
        ...read,
        query: { ...query, sort: "hidden-talent" }
      }).success
    ).toBe(false);
    for (const invalid of [
      { minStars: 6 },
      { affordable: "free" },
      { maxMarketCents: -1 },
      { race: "hidden" }
    ]) {
      expect(
        parse("load-recruiting-board", {
          ...read,
          query: { ...query, ...invalid }
        }).success
      ).toBe(false);
    }
    expect(
      parse("allocate-attention", {
        ...change,
        points: 10,
        pitch: { ...pitch, coach: "unknown" }
      }).success
    ).toBe(false);
  });

  it("accepts the commit, sign, and enroll recruiting lifecycle commands", () => {
    const base = {
      contractVersion: CONTRACT_VERSION,
      requestId: "recruiting-lifecycle-001",
      expectedRevision: 4,
      expectedDigest: "a".repeat(64),
      expectedCheckpointDigest: "b".repeat(64),
      checkpointAction: "continue"
    };
    expect(
      recruitingCommandSchema.safeParse({
        kind: "commit-prospect",
        contractVersion: CONTRACT_VERSION,
        databasePath: "/tmp/cbb.sqlite",
        request: { ...base, playerId: "player-001", level: "firm" }
      }).success
    ).toBe(true);
    expect(
      recruitingCommandSchema.safeParse({
        kind: "sign-prospect",
        contractVersion: CONTRACT_VERSION,
        databasePath: "/tmp/cbb.sqlite",
        request: { ...base, playerId: "player-001" }
      }).success
    ).toBe(true);
    expect(
      recruitingCommandSchema.safeParse({
        kind: "enroll-prospect",
        contractVersion: CONTRACT_VERSION,
        databasePath: "/tmp/cbb.sqlite",
        request: { ...base, playerId: "player-001", season: 2027 }
      }).success
    ).toBe(true);
  });

  it("accepts the atomic Programs read and booster commands only", () => {
    expect(
      programsCommandSchema.safeParse({
        kind: "load-programs",
        contractVersion: CONTRACT_VERSION,
        databasePath: "/tmp/cbb.sqlite",
        request: {
          contractVersion: CONTRACT_VERSION,
          requestId: "programs-load-001"
        }
      }).success
    ).toBe(true);
    expect(
      programsCommandSchema.safeParse({
        kind: "submit-booster-request",
        contractVersion: CONTRACT_VERSION,
        databasePath: "/tmp/cbb.sqlite",
        request: {
          contractVersion: CONTRACT_VERSION,
          requestId: "programs-booster-001",
          expectedRevision: 0,
          expectedDigest: "a".repeat(64),
          expectedOrchestrationRefsHash: "b".repeat(64),
          expectedCheckpointDigest: "c".repeat(64),
          checkpointAction: "continue",
          boosterRequestId: "booster-001",
          requestedAmount: 1_000_000,
          purpose: "postseason-push",
          resolutionDay: 14,
          expectation: {
            metric: "wins",
            target: 20,
            promiseWeight: 500,
            explanation: "Back a postseason push."
          }
        }
      }).success
    ).toBe(true);
    expect(
      programsCommandSchema.safeParse({
        kind: "fire-coach",
        contractVersion: CONTRACT_VERSION,
        databasePath: "/tmp/cbb.sqlite",
        request: {
          contractVersion: CONTRACT_VERSION,
          requestId: "unsafe-programs-command"
        }
      }).success
    ).toBe(false);

    const result = {
      contractVersion: CONTRACT_VERSION,
      requestId: "programs-load-001",
      status: "loaded",
      idempotentReplay: false,
      programs: {
        revision: 0,
        digest: "a".repeat(64),
        orchestrationRefsHash: "b".repeat(64),
        checkpointDigest: "c".repeat(64),
        checkpointSequence: 1,
        season: 2026,
        day: 0,
        mode: "program",
        controlledProgram: {
          schema_version: 1,
          id: "program-001",
          region: "midwest",
          preferred_style: "balanced",
          head_coach_id: null,
          active_contract_id: null,
          reputation: {
            historical_prestige: 700,
            momentum: 0,
            donor_confidence: 650,
            institutional_reputation: 700,
            financial_consequence_points: 0
          },
          facilities: {},
          projects: {},
          booster_requests: {},
          coach_relationships: {},
          external_resource_quotes: [],
          season_evaluations: {},
          history: []
        },
        controlledCoach: null,
        controlledContract: null,
        currentJobSecurity: null,
        relevantJobOffers: []
      }
    };
    expect(programsCommandResultSchema.safeParse(result).success).toBe(true);
    expect(
      programsCommandResultSchema.safeParse({
        ...result,
        idempotentReplay: true
      }).success
    ).toBe(false);
  });

  it("rejects values above the Rust u64 seed range", async () => {
    const fixture = await loadFixture("simulate-game-request.v1.json");

    expect(() =>
      simulateGameRequestSchema.parse({
        ...(fixture as object),
        saveSeed: "18446744073709551616"
      })
    ).toThrow();
  });

  it("rejects unknown command contract versions", async () => {
    const request = await loadFixture("simulate-game-request.v1.json");

    expect(
      simulationCommandSchema.safeParse({
        kind: "simulate-game",
        contractVersion: CONTRACT_VERSION + 1,
        databasePath: "/tmp/cbb.sqlite",
        request
      }).success
    ).toBe(false);
  });

  it("rejects malformed strict shapes and unsafe database paths", async () => {
    const request = await loadFixture("simulate-game-request.v1.json");

    expect(
      simulationCommandSchema.safeParse({
        kind: "simulate-game",
        contractVersion: CONTRACT_VERSION,
        databasePath: "bad\0path",
        request,
        unexpected: true
      }).success
    ).toBe(false);
  });

  it("bounds batch shape and requires unique correlations", async () => {
    const request = (await loadFixture(
      "simulate-game-request.v1.json"
    )) as Record<string, unknown>;
    const duplicates = Array.from(
      { length: MAX_SIMULATION_BATCH_GAMES + 1 },
      () => request
    );

    expect(
      simulateGameBatchRequestSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "batch-001",
        games: duplicates
      }).success
    ).toBe(false);

    expect(
      simulateGameBatchRequestSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "batch-001",
        games: [request, request]
      }).success
    ).toBe(false);
  });

  it("measures UTF-8 payloads and rejects oversized serialized values", () => {
    expect(boundaryPayloadByteLength("🏀")).toBe(6);
    expect(
      isBoundaryPayloadWithinLimit({
        padding: "x".repeat(MAX_BOUNDARY_PAYLOAD_BYTES)
      })
    ).toBe(false);
    expect(isBoundaryPayloadWithinLimit({ circular: 1n })).toBe(false);
  });

  it("rejects unknown structured-error envelope versions", () => {
    expect(
      boundaryErrorEnvelopeSchema.safeParse({
        errorVersion: 2,
        contractVersion: CONTRACT_VERSION,
        requestId: "request-001",
        code: "invalid-request",
        message: "Invalid request",
        retryable: false
      }).success
    ).toBe(false);
  });

  it("strictly versions dynasty creation mode, seed, and rules", () => {
    expect(
      createDynastyRequestSchema.parse({
        contractVersion: CONTRACT_VERSION,
        requestId: "dynasty-create-001",
        mode: "program",
        seed: "8675309",
        rules: { preset: "coastline-v1", startSeason: 2026 }
      })
    ).toMatchObject({
      mode: "program",
      seed: "8675309"
    });
    expect(
      createDynastyRequestSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "dynasty-create-001",
        mode: "sandbox",
        seed: "8675309",
        rules: {
          preset: "coastline-v1",
          startSeason: 2026,
          hiddenOverride: true
        }
      }).success
    ).toBe(false);
  });

  it("strictly configures one persisted dynasty control assignment", () => {
    const command = configureDynastyControlCommandSchema.parse({
      kind: "configure-dynasty-control",
      contractVersion: CONTRACT_VERSION,
      databasePath: "/tmp/cbb-dynasty.sqlite",
      request: {
        contractVersion: CONTRACT_VERSION,
        requestId: "configure-control-001",
        mode: "coach",
        programId: "prg_00000002"
      }
    });
    expect(command.request).toMatchObject({
      mode: "coach",
      programId: "prg_00000002"
    });
    expect(
      configureDynastyControlResultSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "configure-control-001",
        summary: {
          saveId: "sav_00000001",
          seed: "8675309",
          worldRevision: 0,
          basketballRevision: 0,
          seasonRevision: 0,
          seasonId: "sea_00000001",
          seasonYear: 2026,
          day: 0,
          phase: "offseason",
          rulesHash: "a".repeat(64),
          authoritativeDigest: "b".repeat(64),
          programCount: 364,
          defaultProgramId: "prg_00000002",
          control: {
            configured: true,
            mode: "coach",
            programId: "prg_00000002"
          }
        }
      }).success
    ).toBe(true);
  });

  it("validates an exact deterministic season-transition witness", () => {
    const transition = {
      completedSeasonId: "ssn_00002026",
      completedSeasonYear: 2026,
      archiveDigest: "a".repeat(64),
      historyDigest: "b".repeat(64),
      nationalChampionProgramId: "prg_00000001",
      secondaryChampionProgramId: "prg_00000002",
      postseasonGamesSimulated: 434,
      nextSeasonId: "ssn_00002027",
      nextSeasonYear: 2027,
      resetDomains: ["recruiting", "development", "careers"]
    };
    expect(seasonTransitionSchema.parse(transition)).toEqual(transition);
    expect(
      seasonTransitionSchema.parse({
        ...transition,
        resetDomains: ["recruiting", "careers"]
      })
    ).toMatchObject({ resetDomains: ["recruiting", "careers"] });
    expect(
      seasonTransitionSchema.parse({
        ...transition,
        resetDomains: ["recruiting"]
      })
    ).toMatchObject({ resetDomains: ["recruiting"] });
    expect(
      seasonTransitionSchema.parse({
        ...transition,
        resetDomains: ["recruiting", "development"]
      })
    ).toMatchObject({ resetDomains: ["recruiting", "development"] });
    expect(
      seasonTransitionSchema.safeParse({
        ...transition,
        nextSeasonYear: 2028
      }).success
    ).toBe(false);
    expect(
      seasonTransitionSchema.safeParse({
        ...transition,
        resetDomains: ["recruiting", "economy", "development"]
      }).success
    ).toBe(false);
  });

  it("validates strict pending postseason game identity", () => {
    const pending = {
      tournamentKind: "conference",
      conferenceId: "conf_00000001",
      bracketGameId: "conference-conf_00000001-r1-g1",
      gameId: "gam_20260001",
      homeProgramId: "prg_00000001",
      awayProgramId: "prg_00000002",
      day: 300
    };
    expect(pendingPostseasonGameSchema.parse(pending)).toEqual(pending);
    expect(
      pendingPostseasonGameSchema.safeParse({
        ...pending,
        conferenceId: undefined
      }).success
    ).toBe(false);
    expect(
      pendingPostseasonGameSchema.safeParse({
        ...pending,
        tournamentKind: "national"
      }).success
    ).toBe(false);
  });

  it("requires an explicit offseason action and preserves exact domain refs", () => {
    expect(
      advanceCalendarRequestSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "offseason-review-001",
        programId: "prg_00000001",
        offseasonAction: "review"
      }).success
    ).toBe(true);
    expect(
      advanceCalendarRequestSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "offseason-review-002",
        offseasonAction: "skip"
      }).success
    ).toBe(false);

    const domainRef = {
      revision: 7,
      digest: "a".repeat(64)
    };
    const review = {
      seasonId: "ssn_00002026",
      seasonYear: 2026,
      nationalChampionProgramId: "prg_00000001",
      secondaryChampionProgramId: "prg_00000002",
      postseasonGamesSimulated: 434,
      domainRefs: {
        recruiting: domainRef,
        economy: null,
        development: domainRef,
        careers: null,
        programs: domainRef
      },
      readyToCommit: true
    };
    expect(offseasonReviewSchema.parse(review)).toEqual(review);
    expect(
      offseasonReviewSchema.safeParse({
        ...review,
        domainRefs: {
          recruiting: domainRef,
          economy: null,
          development: domainRef,
          careers: null
        }
      }).success
    ).toBe(false);
  });

  it("validates complete league standings and all four current polls", () => {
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
    const league = {
      summary: {
        saveId: "sav_00000001",
        seed: "42",
        worldRevision: 3,
        basketballRevision: 2,
        seasonRevision: 4,
        seasonId: "ssn_00000001",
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
    };

    expect(leagueSnapshotViewSchema.safeParse(league).success).toBe(true);
    expect(
      loadLeagueSnapshotResultSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "league-load-001",
        league
      }).success
    ).toBe(true);
    expect(
      leagueSnapshotViewSchema.safeParse({
        ...league,
        polls: {
          ...league.polls,
          media: poll.map((entry, index) =>
            index === 1
              ? {
                  rank: 1,
                  programId: entry.programId,
                  scoreBasisPoints: entry.scoreBasisPoints
                }
              : entry
          )
        }
      }).success
    ).toBe(false);
    expect(
      leagueSnapshotViewSchema.safeParse({
        ...league,
        polls: {
          ...league.polls,
          coaches: poll.map((entry, index) =>
            index === 0
              ? {
                  rank: entry.rank,
                  programId: "prg_unknown",
                  scoreBasisPoints: entry.scoreBasisPoints
                }
              : entry
          )
        }
      }).success
    ).toBe(false);
  });

  it("bounds authoritative rotations at 200 minutes and unique stable IDs", () => {
    const assignments = [
      ["ply_00000001", "pointGuard"],
      ["ply_00000002", "shootingGuard"],
      ["ply_00000003", "smallForward"],
      ["ply_00000004", "powerForward"],
      ["ply_00000005", "center"]
    ].map(([playerId, position]) => ({
      playerId,
      positionMinutes: [{ position, minutes: 40 }]
    }));
    expect(
      updateProgramRotationRequestSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "rotation-save-001",
        programId: "prg_00000001",
        expectedRevision: 0,
        assignments
      }).success
    ).toBe(true);
    expect(
      updateProgramRotationRequestSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "rotation-save-001",
        programId: "prg_00000001",
        expectedRevision: 0,
        assignments: assignments.map((assignment, index) =>
          index === 1
            ? {
                playerId: assignments[0]!.playerId,
                positionMinutes: assignment.positionMinutes
              }
            : assignment
        )
      }).success
    ).toBe(false);
  });

  it("strictly versions and bounds live game session requests", () => {
    expect(
      startLiveGameSessionRequestSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "live-start-001",
        programId: "prg_00000001",
        gameId: "gam_00000001",
        mode: "liveCoach"
      }).success
    ).toBe(true);
    expect(
      startLiveGameSessionRequestSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "live-start-001",
        programId: "prg_00000001",
        gameId: "gam_00000001",
        mode: "spectator"
      }).success
    ).toBe(false);
    expect(
      startLiveGameSessionRequestSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "live-start-without-game-001",
        programId: "prg_00000001",
        mode: "watch"
      }).success
    ).toBe(false);
    expect(
      advanceLiveGameSessionRequestSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "live-advance-001",
        sessionId: "lgs_00000001",
        expectedSnapshotDigest: "a".repeat(64),
        checkpointBatches: 17
      }).success
    ).toBe(false);
    expect(
      resumeLiveGameSessionRequestSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "live-resume-001",
        sessionId: "lgs_00000001",
        expectedSnapshotDigest: "a".repeat(64)
      }).success
    ).toBe(true);
    expect(
      liveGameCommandSchema.safeParse({
        kind: "resume-live-game-session",
        contractVersion: CONTRACT_VERSION,
        databasePath: "/tmp/main-owned.sqlite",
        request: {
          contractVersion: CONTRACT_VERSION,
          requestId: "live-resume-001",
          sessionId: "lgs_00000001",
          expectedSnapshotDigest: "invalid"
        }
      }).success
    ).toBe(false);
  });

  it("rejects malformed or ambiguous tactical commands", () => {
    expect(
      liveTacticalCommandSchema.safeParse({
        kind: "substitute",
        playerOutId: "ply_00000001",
        playerInId: "ply_00000001"
      }).success
    ).toBe(false);
    expect(
      liveTacticalCommandSchema.safeParse({
        kind: "setOffensiveFocus",
        threePointEmphasis: 101,
        rimPressure: 50
      }).success
    ).toBe(false);
    expect(
      liveTacticalCommandSchema.safeParse({
        kind: "setTempo",
        pace: "fast",
        hiddenOverride: true
      }).success
    ).toBe(false);
  });

  it("bounds persisted analytics pagination and keeps the database path main-owned", () => {
    expect(
      getGameAnalyticsRequestSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "analytics-prior-season",
        gameId: "gam_00000001",
        seasonId: "ssn_00002026",
        playByPlayOffset: 0,
        playByPlayLimit: 100
      }).success
    ).toBe(true);
    expect(
      getGameAnalyticsRequestSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "analytics-001",
        gameId: "gam_00000001",
        playByPlayOffset: 0,
        playByPlayLimit: 101
      }).success
    ).toBe(false);
    expect(
      liveGameCommandSchema.safeParse({
        kind: "get-game-analytics",
        contractVersion: CONTRACT_VERSION,
        databasePath: "/tmp/main-owned.sqlite",
        request: {
          contractVersion: CONTRACT_VERSION,
          requestId: "analytics-001",
          gameId: "gam_00000001",
          playByPlayOffset: 0,
          playByPlayLimit: 100,
          databasePath: "/tmp/renderer-controlled.sqlite"
        }
      }).success
    ).toBe(false);
  });

  it("keeps save and backup paths out of renderer-authored storage requests", () => {
    expect(
      storageCommandSchema.safeParse({
        kind: "create-save-backup",
        contractVersion: CONTRACT_VERSION,
        applicationRoot: "/tmp/main-owned",
        databasePath: "/tmp/main-owned/cbb-dynasty.sqlite",
        request: {
          contractVersion: CONTRACT_VERSION,
          requestId: "backup-create-001"
        }
      }).success
    ).toBe(true);
    expect(
      storageCommandSchema.safeParse({
        kind: "create-save-backup",
        contractVersion: CONTRACT_VERSION,
        applicationRoot: "/tmp/main-owned",
        databasePath: "/tmp/main-owned/cbb-dynasty.sqlite",
        request: {
          contractVersion: CONTRACT_VERSION,
          requestId: "backup-create-001",
          databasePath: "/tmp/renderer-controlled.sqlite"
        }
      }).success
    ).toBe(false);
    expect(
      storageCommandSchema.safeParse({
        kind: "verify-save-backup",
        contractVersion: CONTRACT_VERSION,
        applicationRoot: "/tmp/main-owned",
        databasePath: "/tmp/main-owned/cbb-dynasty.sqlite",
        request: {
          contractVersion: CONTRACT_VERSION,
          requestId: "backup-verify-001",
          backupId: "0"
        }
      }).success
    ).toBe(false);
  });

  it("strictly validates the coarse orchestration checkpoint boundary", () => {
    const digest = "a".repeat(64);
    expect(
      advanceOrchestrationWindowRequestSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "orchestration-advance-001",
        expectedCheckpointDigest: digest,
        days: 7,
        checkpointAction: "continue"
      }).success
    ).toBe(true);
    expect(
      advanceOrchestrationWindowRequestSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "orchestration-advance-001",
        expectedCheckpointDigest: digest,
        days: 8,
        checkpointAction: "continue"
      }).success
    ).toBe(false);
    expect(
      advanceOrchestrationWindowResultSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "orchestration-advance-001",
        status: "applied",
        fromDay: 0,
        toDay: 7,
        boundary: {
          sequence: 1,
          checkpointDigest: "b".repeat(64),
          previousCheckpointDigest: digest,
          worldRevision: 1,
          seasonRevision: 1,
          seasonId: "ssn_00002026",
          seasonYear: 2026,
          day: 7,
          phase: "offseason",
          worldDigest: "c".repeat(64),
          seasonDigest: "d".repeat(64),
          blockers: [
            "recruiting",
            "economy",
            "careers",
            "development",
            "programs",
            "postseason",
            "ai",
            "editor"
          ].map((domain) => ({
            domain,
            reason: `${domain} is not integrated`
          }))
        }
      }).success
    ).toBe(true);
  });

  it("keeps storage request IDs within the native lowercase correlation grammar", () => {
    for (const requestId of ["UPPER", "has/slash", "has space", "_leading"]) {
      expect(
        createSaveBackupRequestSchema.safeParse({
          contractVersion: CONTRACT_VERSION,
          requestId
        }).success
      ).toBe(false);
    }
    expect(
      createSaveBackupRequestSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "backup.create_01:retry-2"
      }).success
    ).toBe(true);
  });

  it("validates sanitized storage results and recovery invariants", () => {
    const backup = {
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
    };
    expect(
      createSaveBackupResultSchema.safeParse({
        kind: "save-backup-created",
        contractVersion: CONTRACT_VERSION,
        requestId: "backup-create-001",
        backup,
        removedBackupIds: []
      }).success
    ).toBe(true);
    expect(
      scanSaveRecoveryResultSchema.safeParse({
        kind: "save-recovery-scanned",
        contractVersion: CONTRACT_VERSION,
        requestId: "backup-scan-001",
        primaryStatus: "invalid",
        rejectedBackupIds: ["2"],
        cleanupRequired: false,
        restoreRequired: true
      }).success
    ).toBe(false);
  });

  it("keeps development commands strict and presentation-safe", () => {
    const base = {
      contractVersion: CONTRACT_VERSION,
      requestId: "development-plan-001",
      expectedRevision: 0,
      expectedDigest: "a".repeat(64),
      expectedCheckpointDigest: "b".repeat(64),
      checkpointAction: "continue"
    };
    expect(
      developmentCommandSchema.safeParse({
        kind: "set-training-plan",
        contractVersion: CONTRACT_VERSION,
        databasePath: "/tmp/cbb.sqlite",
        request: {
          base,
          playerId: "player-001",
          plan: {
            skillFocus: "passing",
            tendencyFocus: "morePassing",
            intensity: 600,
            conditioningEmphasis: 500,
            recoveryEmphasis: 500
          }
        }
      }).success
    ).toBe(true);
    expect(
      developmentCommandSchema.safeParse({
        kind: "set-training-plan",
        contractVersion: CONTRACT_VERSION,
        databasePath: "/tmp/cbb.sqlite",
        request: {
          base: { ...base, expectedRevision: Number.MAX_SAFE_INTEGER + 1 },
          playerId: "player-001",
          plan: {
            skillFocus: "passing",
            tendencyFocus: "morePassing",
            intensity: 600,
            conditioningEmphasis: 500,
            recoveryEmphasis: 500
          }
        }
      }).success
    ).toBe(false);
    expect(
      developmentCommandSchema.safeParse({
        kind: "set-training-plan",
        contractVersion: CONTRACT_VERSION,
        databasePath: "/tmp/cbb.sqlite",
        request: {
          base: { ...base, requestId: "development.plan:001" },
          playerId: "player-001",
          plan: {
            skillFocus: "passing",
            tendencyFocus: "morePassing",
            intensity: 600,
            conditioningEmphasis: 500,
            recoveryEmphasis: 500
          }
        }
      }).success
    ).toBe(false);

    const player = {
      playerId: "player-001",
      firstName: "Avery",
      lastName: "Cole",
      classYear: "sophomore",
      primaryPosition: "pointGuard",
      overall: 78,
      attributes: {
        finishing: 77,
        midrange: 75,
        threePoint: 80,
        freeThrow: 81,
        ballHandling: 82,
        passing: 84,
        perimeterDefense: 74,
        interiorDefense: 51,
        offensiveRebounding: 42,
        defensiveRebounding: 58,
        speed: 83,
        strength: 60,
        athleticism: 79,
        stamina: 86,
        basketballIq: 85
      },
      tendencies: {
        usage: 70,
        passVersusShoot: 67,
        rimFrequency: 55,
        midrangeFrequency: 42,
        threePointFrequency: 65,
        catchAndShoot: 61,
        pullUp: 68,
        driveFrequency: 72,
        postUpFrequency: 8,
        pickAndRollHandler: 78,
        pickAndRollScreener: 12,
        isolationFrequency: 44,
        offBallMovement: 57,
        transitionAggression: 69,
        offensiveReboundAggression: 20,
        onBallPressure: 73,
        helpAggression: 60,
        stealAttempts: 59,
        blockAttempts: 15,
        foulAggression: 38,
        reboundingCommitment: 43,
        switchingComfort: 66
      },
      archetype: "floorGeneral",
      personalityArchetype: "quietLeader",
      potentialRange: [82, 88],
      potentialConfidence: 640,
      trainingPlan: {
        skillFocus: "passing",
        tendencyFocus: "morePassing",
        intensity: 600,
        conditioningEmphasis: 500,
        recoveryEmphasis: 500
      },
      morale: 760,
      coachTrust: 720,
      roleSatisfaction: 700,
      portalRisk: 180,
      availability: {
        shortTermFatigue: 120,
        longTermWorkload: 220,
        injury: null,
        available: true
      },
      academics: {
        standing: 760,
        supportLevel: 600,
        eligibilityRisk: 240,
        eligible: true
      },
      discipline: {
        conduct: 800,
        incidentRisk: 120,
        activeSuspensionGames: 0,
        incidentCount: 0
      },
      latestDevelopment: null,
      inbox: []
    };
    const view = {
      revision: 0,
      digest: "c".repeat(64),
      checkpointDigest: "d".repeat(64),
      checkpointSequence: 3,
      seasonId: "season-2026",
      programId: "program-001",
      team: {
        averageOverall: 78,
        averageMorale: 760,
        averageCoachTrust: 720,
        trackedPairCount: 0,
        averagePairFamiliarity: null,
        actionableDecisionCount: 0,
        leadershipStatus: "single-leader"
      },
      players: [player]
    };
    expect(developmentViewSchema.safeParse(view).success).toBe(true);
    expect(
      developmentCommandResultSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "development-load-001",
        status: "loaded",
        idempotentReplay: false
      }).success
    ).toBe(false);
    expect(
      developmentCommandResultSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "development-load-001",
        status: "loaded",
        idempotentReplay: false,
        development: view
      }).success
    ).toBe(true);
    expect(
      developmentCommandResultSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "development-cancel-001",
        status: "cancelled",
        idempotentReplay: false
      }).success
    ).toBe(true);
    expect(
      developmentCommandResultSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "development-cancel-replay-001",
        status: "cancelled",
        idempotentReplay: true
      }).success
    ).toBe(false);
    expect(
      developmentViewSchema.safeParse({
        ...view,
        players: [
          {
            ...player,
            latestDevelopment: {
              deltas: [],
              explanations: [],
              authoritativeDigest: "e".repeat(64)
            }
          }
        ]
      }).success
    ).toBe(false);
    for (const hidden of [
      { trueCeiling: 94 },
      { personalityDimensions: { drive: 92 } },
      { exactLatentChemistry: 777 },
      { saveSeed: "internal-seed" },
      { truthDigest: "e".repeat(64) }
    ]) {
      expect(
        developmentViewSchema.safeParse({
          ...view,
          players: [{ ...player, ...hidden }]
        }).success
      ).toBe(false);
    }
  });

  it("parses explicit steals and blocks in game analytics box scores and defaults omitted fields to zero", () => {
    const makePlayer = (idx: number, includeDefensiveStats: boolean) => ({
      playerId: `ply_0000000${idx}`,
      displayName: `Player ${idx}`,
      minutesSeconds: 1200,
      points: 10,
      fieldGoalsMade: 4,
      fieldGoalsAttempted: 8,
      threePointersMade: 1,
      threePointersAttempted: 3,
      freeThrowsMade: 1,
      freeThrowsAttempted: 2,
      offensiveRebounds: 1,
      defensiveRebounds: 3,
      assists: 2,
      ...(includeDefensiveStats ? { steals: 3, blocks: 2 } : {}),
      turnovers: 1,
      personalFouls: 2,
      finalFatigue: 25,
      effectiveFieldGoalPermille: 562,
      trueShootingPermille: 563,
      assistTurnoverRatioMilli: 2000,
      plusMinus: 4
    });
    const makeTeam = (programId: string, includeDefensiveStats: boolean) => ({
      programId,
      points: 70,
      possessions: 68,
      teamFouls: [7, 8],
      offensiveRatingMilli: 102941,
      defensiveRatingMilli: 98529,
      netRatingMilli: 4412,
      effectiveFieldGoalPermille: 520,
      trueShootingPermille: 550,
      turnoverRatePermille: 140,
      offensiveReboundRatePermille: 280,
      freeThrowRatePermille: 240,
      assistRatePermille: 580,
      players: Array.from({ length: 7 }, (_, i) =>
        makePlayer(i + 1, includeDefensiveStats)
      )
    });
    const makeProgram = (id: string, name: string, shortName: string) => ({
      id,
      locationName: shortName,
      displayName: name,
      shortName,
      conferenceId: "cnf_00000001",
      conferenceName: "SEC",
      arenaId: "arn_00000001",
      arenaName: "Neville Arena",
      arenaLocation: "Auburn, AL",
      arenaCapacity: 9121,
      primaryColor: "#002B5C",
      secondaryColor: "#F26522",
      rosterCount: 15
    });
    const baseAnalytics = (includeDefensiveStats: boolean) => ({
      game: {
        gameId: "gam_00000001",
        seasonId: "ssn_00002026",
        seasonYear: 2026,
        day: 160,
        arenaName: "Neville Arena",
        home: makeProgram("prg_00000001", "Home Tigers", "Home"),
        away: makeProgram("prg_00000002", "Away Bears", "Away")
      },
      gameDigest: "a".repeat(64),
      packageDigest: "b".repeat(64),
      overtimePeriods: 0,
      home: makeTeam("prg_00000001", includeDefensiveStats),
      away: makeTeam("prg_00000002", includeDefensiveStats),
      shotChart: [],
      lineupStatistics: [],
      playByPlay: [],
      playByPlayOffset: 0,
      playByPlayTotal: 0,
      recap: {
        winnerId: "prg_00000001",
        homeScore: 70,
        awayScore: 67,
        overtimePeriods: 0,
        leadChanges: 6,
        largestHomeLead: 11,
        largestAwayLead: 4,
        topScorerId: "ply_00000001",
        topScorerName: "Player 1",
        topScorerPoints: 18
      },
      persistedSeasonRevision: 2
    });

    const explicit = gameAnalyticsViewSchema.parse(baseAnalytics(true));
    expect(explicit.home.players[0]?.steals).toBe(3);
    expect(explicit.home.players[0]?.blocks).toBe(2);

    const legacyOmitted = gameAnalyticsViewSchema.parse(baseAnalytics(false));
    expect(legacyOmitted.home.players[0]?.steals).toBe(0);
    expect(legacyOmitted.home.players[0]?.blocks).toBe(0);
  });
});
