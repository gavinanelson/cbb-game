import { describe, expect, it } from "vitest";

import {
  gamePlanViewSchema,
  liveGameCommandSchema,
  liveGameEventSchema,
  loadGamePlanRequestSchema,
  saveGamePlanRequestSchema,
  saveGamePlanResultSchema
} from "./index.js";

const strategy = {
  pace: "fast",
  offense: "fiveOut",
  defense: "fullCourtPressure",
  threePointEmphasis: 88,
  rimPressure: 34,
  defensivePressure: 91
} as const;

describe("persisted game plan contract", () => {
  it("accepts the controlled current-season load and save boundary", () => {
    expect(
      loadGamePlanRequestSchema.parse({
        contractVersion: 1,
        requestId: "load-game-plan",
        programId: "prg_00000001",
        gameId: "game_00000042"
      })
    ).toEqual({
      contractVersion: 1,
      requestId: "load-game-plan",
      programId: "prg_00000001",
      gameId: "game_00000042"
    });

    const request = {
      contractVersion: 1,
      requestId: "save-game-plan",
      programId: "prg_00000001",
      seasonId: "ssn_00002026",
      gameId: "game_00000042",
      expectedRevision: 0,
      strategy
    } as const;
    expect(saveGamePlanRequestSchema.parse(request)).toEqual(request);
    expect(
      liveGameCommandSchema.parse({
        kind: "save-game-plan",
        contractVersion: 1,
        databasePath: "/tmp/dynasty.sqlite",
        request
      })
    ).toMatchObject({ kind: "save-game-plan", request });
  });

  it("requires revision and persisted state to agree", () => {
    const base = {
      seasonId: "ssn_00002026",
      seasonYear: 2026,
      programId: "prg_00000001",
      strategy
    };
    expect(
      gamePlanViewSchema.safeParse({
        ...base,
        gameId: null,
        revision: 0,
        persisted: false,
        strategySource: "generated-default"
      }).success
    ).toBe(true);
    expect(
      gamePlanViewSchema.safeParse({
        ...base,
        gameId: null,
        revision: 1,
        persisted: true,
        strategySource: "season-default"
      }).success
    ).toBe(true);
    expect(
      gamePlanViewSchema.safeParse({
        ...base,
        gameId: "game_00000042",
        revision: 0,
        persisted: false,
        strategySource: "season-default"
      }).success
    ).toBe(true);
    expect(
      gamePlanViewSchema.safeParse({
        ...base,
        gameId: "game_00000042",
        revision: 2,
        persisted: false,
        strategySource: "season-default"
      }).success
    ).toBe(true);
    expect(
      gamePlanViewSchema.safeParse({
        ...base,
        gameId: "game_00000042",
        revision: 1,
        persisted: true,
        strategySource: "game-override"
      }).success
    ).toBe(true);
    expect(
      gamePlanViewSchema.safeParse({
        ...base,
        gameId: null,
        revision: 0,
        persisted: true,
        strategySource: "season-default"
      }).success
    ).toBe(false);
    expect(
      gamePlanViewSchema.safeParse({
        ...base,
        gameId: null,
        revision: 1,
        persisted: true,
        strategySource: "game-override"
      }).success
    ).toBe(false);
  });

  it("rejects out-of-range coaching scales and validates saved events", () => {
    expect(
      saveGamePlanRequestSchema.safeParse({
        contractVersion: 1,
        requestId: "invalid-game-plan",
        programId: "prg_00000001",
        seasonId: "ssn_00002026",
        expectedRevision: 0,
        strategy: { ...strategy, defensivePressure: 101 }
      }).success
    ).toBe(false);

    const result = saveGamePlanResultSchema.parse({
      contractVersion: 1,
      requestId: "save-game-plan",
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
    });
    expect(
      liveGameEventSchema.parse({ kind: "game-plan-saved", result })
    ).toEqual({ kind: "game-plan-saved", result });
  });

  it("models an explicit replay-safe matchup clear without accepting a season clear", () => {
    const clearRequest = {
      contractVersion: 1,
      requestId: "clear-game-plan",
      programId: "prg_00000001",
      seasonId: "ssn_00002026",
      gameId: "game_00000042",
      expectedRevision: 3,
      operation: "clear",
      disposition: "apply"
    } as const;
    expect(saveGamePlanRequestSchema.parse(clearRequest)).toEqual(clearRequest);
    expect(
      saveGamePlanRequestSchema.parse({
        ...clearRequest,
        requestId: "cancel-clear-game-plan",
        disposition: "cancel"
      })
    ).toMatchObject({ operation: "clear", disposition: "cancel" });
    expect(
      saveGamePlanRequestSchema.safeParse({
        ...clearRequest,
        gameId: undefined
      }).success
    ).toBe(false);
    expect(
      saveGamePlanRequestSchema.safeParse({
        ...clearRequest,
        strategy
      }).success
    ).toBe(false);
  });
});
