import { describe, expect, it } from "vitest";

import {
  loadPlayerSeasonStatisticsRequestSchema,
  loadPlayerSeasonStatisticsResultSchema,
  playerSeasonStatisticsViewSchema
} from "./index.js";

const view = {
  minimumGames: 1,
  players: [
    {
      assists: 7,
      blocks: 0,
      fieldGoalsAttempted: 18,
      fieldGoalsMade: 9,
      freeThrowsAttempted: 6,
      freeThrowsMade: 5,
      games: 2,
      minutes: 63.5,
      playerId: "ply_00000001",
      playerName: "Alex Harbor",
      points: 27,
      position: "PG",
      program: {
        displayName: "Silver Harbor",
        programId: "prg_00000001",
        shortName: "Silver Harbor"
      },
      rebounds: 8,
      steals: 3,
      threePointersAttempted: 8,
      threePointersMade: 4,
      turnovers: 4
    }
  ],
  provenance: {
    asOfDay: 160,
    authority: "basketball" as const,
    checkpointSequence: 7,
    datasetId: "player-season-statistics:current:ssn_00002026",
    revision: 4
  },
  scope: "current" as const,
  season: 2026
};

describe("player season statistics contract", () => {
  it("accepts the strict loader request and authoritative result", () => {
    expect(
      loadPlayerSeasonStatisticsRequestSchema.parse({
        contractVersion: 1,
        requestId: "statistics-current-1",
        season: 2026,
        scope: "current",
        minimumGames: 1,
        programId: "prg_00000001"
      })
    ).toEqual({
      contractVersion: 1,
      requestId: "statistics-current-1",
      season: 2026,
      scope: "current",
      minimumGames: 1,
      programId: "prg_00000001"
    });
    expect(
      loadPlayerSeasonStatisticsResultSchema.parse({
        contractVersion: 1,
        requestId: "statistics-current-1",
        statistics: view
      })
    ).toEqual({
      contractVersion: 1,
      requestId: "statistics-current-1",
      statistics: view
    });
  });

  it("rejects invented shooting totals, duplicate players, and loose fields", () => {
    expect(
      playerSeasonStatisticsViewSchema.safeParse({
        ...view,
        players: [
          view.players[0],
          {
            ...view.players[0],
            fieldGoalsMade: 19
          }
        ]
      }).success
    ).toBe(false);
    expect(
      loadPlayerSeasonStatisticsRequestSchema.safeParse({
        contractVersion: 1,
        requestId: "statistics-current-2",
        season: 2026,
        scope: "current",
        minimumGames: 0,
        fabricated: true
      }).success
    ).toBe(false);
  });
});
