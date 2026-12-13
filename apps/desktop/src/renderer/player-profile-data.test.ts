import { describe, expect, it } from "vitest";
import type { ProgramRosterView } from "@cbb/contracts";
import { DEVELOPMENT_PREVIEW_VIEW as plan } from "./development-preview.js";
import {
  rosterDevelopment,
  rosterSeasonLine,
  seasonEfficiency
} from "./player-profile-data.js";
import type { PlayerSeasonStatisticsView } from "./player-season-statistics-view.js";

const roster = {
  program: { id: plan.programId },
  summary: { seasonYear: 2026, seasonId: plan.seasonId }
} as ProgramRosterView;
const playerId = plan.players[0]!.playerId;
const line = {
  playerId,
  playerName: "Alex Smith",
  position: "PG",
  program: {
    programId: plan.programId,
    shortName: "BAY",
    displayName: "Bay State"
  },
  games: 2,
  points: 14,
  minutes: 30,
  assists: 5,
  turnovers: 2,
  rebounds: 3,
  steals: 1,
  blocks: 0,
  fieldGoalsMade: 5,
  fieldGoalsAttempted: 10,
  threePointersMade: 2,
  threePointersAttempted: 5,
  freeThrowsMade: 2,
  freeThrowsAttempted: 2
};
const stats: PlayerSeasonStatisticsView = {
  season: 2026,
  scope: "current",
  minimumGames: 1,
  provenance: {
    authority: "basketball",
    datasetId: "test",
    asOfDay: 1,
    checkpointSequence: 1,
    revision: 1
  },
  players: [
    { ...line, playerId: "namesake" },
    { ...line, program: { ...line.program, programId: "other" } },
    line
  ]
};

describe("player profile facts", () => {
  it("matches the current season, school and exact player, even for namesakes", () => {
    expect(rosterSeasonLine(roster, playerId, stats)).toBe(line);
    expect(
      rosterSeasonLine(roster, playerId, { ...stats, scope: "archived" })
    ).toBeUndefined();
    expect(
      rosterSeasonLine(roster, playerId, { ...stats, season: 2025 })
    ).toBeUndefined();
    expect(rosterDevelopment(roster, playerId, plan)).toBe(plan.players[0]);
    expect(
      rosterDevelopment(roster, playerId, { ...plan, programId: "other" })
    ).toBeUndefined();
    expect(
      rosterDevelopment(roster, playerId, { ...plan, seasonId: "past" })
    ).toBeUndefined();
    expect(rosterDevelopment(roster, "missing", plan)).toBeUndefined();
  });

  it("matches the box score for a single appearance at the rounding boundary", () => {
    const result = seasonEfficiency({
      ...line,
      games: 1,
      points: 42,
      fieldGoalsMade: 17,
      fieldGoalsAttempted: 33,
      threePointersMade: 6,
      threePointersAttempted: 16
    });
    expect(result.trueShooting).toBe("61.9%");
    expect(result.effectiveFieldGoal).toBe("60.6%");
  });

  it("weights shot volume and distinguishes misses from absent attempts", () => {
    expect(seasonEfficiency(line)).toEqual({
      effectiveFieldGoal: "60.0%",
      trueShooting: "64.3%",
      assistTurnover: "2.50"
    });
    const misses = {
      ...line,
      points: 0,
      fieldGoalsMade: 0,
      threePointersMade: 0,
      freeThrowsMade: 0,
      turnovers: 0
    };
    expect(seasonEfficiency(misses).trueShooting).toBe("0.0%");
    expect(
      seasonEfficiency({
        ...misses,
        fieldGoalsAttempted: 0,
        threePointersAttempted: 0,
        freeThrowsAttempted: 0
      })
    ).toEqual({
      effectiveFieldGoal: "—",
      trueShooting: "—",
      assistTurnover: "—"
    });
  });
});
