import { describe, expect, it } from "vitest";

import { computeAwardRaces, programTopFiveHighlights } from "./award-races.js";
import { demoLeagueSnapshot } from "./league-view.js";
import type {
  PlayerSeasonStatisticsRow,
  PlayerSeasonStatisticsView
} from "./player-season-statistics-view.js";

function makePlayer(
  overrides: Partial<PlayerSeasonStatisticsRow> & {
    playerId: string;
    playerName: string;
    programId: string;
  }
): PlayerSeasonStatisticsRow {
  return {
    assists: 70,
    blocks: 10,
    fieldGoalsAttempted: 280,
    fieldGoalsMade: 135,
    freeThrowsAttempted: 90,
    freeThrowsMade: 72,
    games: 20,
    minutes: 640,
    points: 350,
    position: "G",
    program: {
      displayName: `Program ${overrides.programId}`,
      programId: overrides.programId,
      shortName: overrides.programId.slice(-3).toUpperCase()
    },
    rebounds: 85,
    steals: 25,
    threePointersAttempted: 100,
    threePointersMade: 38,
    turnovers: 40,
    ...overrides
  };
}

function buildStatsView(
  players: PlayerSeasonStatisticsRow[],
  minimumGames = 15
): PlayerSeasonStatisticsView {
  return {
    minimumGames,
    players,
    provenance: {
      asOfDay: 91,
      authority: "basketball",
      checkpointSequence: 4,
      datasetId: "basketball/player-season/2026",
      revision: 12
    },
    scope: "current",
    season: 2026
  };
}

describe("award races and league leaders", () => {
  const samplePlayers: PlayerSeasonStatisticsRow[] = [
    // #1 team star guard: elite scoring, playmaking, efficiency, top poll rank
    makePlayer({
      assists: 145,
      blocks: 8,
      fieldGoalsAttempted: 330,
      fieldGoalsMade: 185,
      freeThrowsAttempted: 130,
      freeThrowsMade: 115,
      games: 20,
      minutes: 700,
      playerId: "p-star",
      playerName: "Malik Hayes",
      points: 510,
      position: "PG",
      programId: "demo-prg-01",
      rebounds: 108,
      steals: 42,
      turnovers: 44
    }),
    // Elite defensive center: huge blocks, steals, rebounds
    makePlayer({
      assists: 32,
      blocks: 74,
      fieldGoalsAttempted: 210,
      fieldGoalsMade: 128,
      freeThrowsAttempted: 75,
      freeThrowsMade: 52,
      games: 20,
      minutes: 660,
      playerId: "p-anchor",
      playerName: "Andre Washington",
      points: 308,
      position: "C",
      programId: "demo-prg-02",
      rebounds: 224,
      steals: 34,
      turnovers: 28
    }),
    // High-volume scorer on weaker unranked team
    makePlayer({
      assists: 60,
      blocks: 6,
      fieldGoalsAttempted: 410,
      fieldGoalsMade: 175,
      freeThrowsAttempted: 110,
      freeThrowsMade: 88,
      games: 20,
      minutes: 690,
      playerId: "p-volume",
      playerName: "Devon Cross",
      points: 492,
      position: "SG",
      programId: "demo-prg-24",
      rebounds: 78,
      steals: 20,
      turnovers: 66
    }),
    // Elite passer & ball hawk
    makePlayer({
      assists: 180,
      blocks: 4,
      fieldGoalsAttempted: 240,
      fieldGoalsMade: 112,
      freeThrowsAttempted: 80,
      freeThrowsMade: 68,
      games: 20,
      minutes: 670,
      playerId: "p-floor",
      playerName: "Nolan Price",
      points: 318,
      position: "PG",
      programId: "demo-prg-03",
      rebounds: 88,
      steals: 58,
      turnovers: 42
    }),
    // Unqualified player (below minimum games) with massive per-game averages
    makePlayer({
      assists: 90,
      blocks: 40,
      games: 8,
      minutes: 300,
      playerId: "p-unqualified",
      playerName: "Jonah Reed",
      points: 280,
      position: "F",
      programId: "demo-prg-01",
      rebounds: 110,
      steals: 30
    })
  ];

  it("excludes unqualified players and computes POY, DPOY, and all 5 stat leaderboards", () => {
    const races = computeAwardRaces(
      buildStatsView(samplePlayers, 15),
      demoLeagueSnapshot
    );

    expect(races.qualifiedCount).toBe(4);
    expect(races.poy.map((c) => c.player.playerName)).not.toContain(
      "Jonah Reed"
    );
    expect(races.poy[0]?.player.playerName).toBe("Malik Hayes");
    expect(races.poy[0]?.rank).toBe(1);
    expect(races.poy[0]?.teamContext).toMatch(/^#\d+ · \d+–\d+$/);
    expect(races.poy[0]?.statLine).toBe("25.5 PPG · 5.4 RPG · 7.3 APG");

    expect(races.dpoy[0]?.player.playerName).toBe("Andre Washington");
    expect(races.dpoy[0]?.rank).toBe(1);
    expect(races.dpoy[0]?.statLine).toBe("1.7 SPG · 3.7 BPG · 11.2 RPG");

    expect(races.statLeaders.pointsPerGame.leaders[0]?.player.playerName).toBe(
      "Malik Hayes"
    );
    expect(
      races.statLeaders.reboundsPerGame.leaders[0]?.player.playerName
    ).toBe("Andre Washington");
    expect(races.statLeaders.assistsPerGame.leaders[0]?.player.playerName).toBe(
      "Nolan Price"
    );
    expect(races.statLeaders.stealsPerGame.leaders[0]?.player.playerName).toBe(
      "Nolan Price"
    );
    expect(races.statLeaders.blocksPerGame.leaders[0]?.player.playerName).toBe(
      "Andre Washington"
    );
    expect(races.statLeaderList).toHaveLength(5);
  });

  it("caps POY, DPOY, and stat leaderboards at Top 10", () => {
    const manyPlayers = Array.from({ length: 16 }, (_, index) =>
      makePlayer({
        games: 20,
        playerId: `p-${index + 1}`,
        playerName: `Player ${String(index + 1).padStart(2, "0")}`,
        points: 200 + index * 20,
        programId: `demo-prg-${String((index % 10) + 1).padStart(2, "0")}`
      })
    );

    const races = computeAwardRaces(
      buildStatsView(manyPlayers, 10),
      demoLeagueSnapshot
    );

    expect(races.poy).toHaveLength(10);
    expect(races.dpoy).toHaveLength(10);
    expect(races.statLeaders.pointsPerGame.leaders).toHaveLength(10);
    expect(races.poy[0]?.rank).toBe(1);
    expect(races.poy[9]?.rank).toBe(10);
  });

  it("returns sorted Top-5 highlights for the active program with awards before stat categories", () => {
    const highlights = programTopFiveHighlights(
      buildStatsView(samplePlayers, 15),
      "demo-prg-01",
      demoLeagueSnapshot
    );

    expect(highlights.length).toBeGreaterThan(0);
    expect(highlights.every((item) => item.rank <= 5)).toBe(true);
    expect(highlights.every((item) => item.playerId === "p-star")).toBe(true);

    // Award highlights come first
    expect(highlights[0]).toEqual({
      categoryLabel: "National POY",
      kind: "award",
      playerId: "p-star",
      playerName: "Malik Hayes",
      rank: 1,
      statLine: "25.5 PPG · 5.4 RPG · 7.3 APG"
    });
    const firstStatIndex = highlights.findIndex((item) => item.kind === "stat");
    const lastAwardIndex = highlights.findLastIndex(
      (item) => item.kind === "award"
    );
    expect(lastAwardIndex).toBeLessThan(firstStatIndex);
    expect(
      highlights.some(
        (item) =>
          item.kind === "stat" &&
          item.categoryLabel === "Scoring" &&
          item.rank === 1
      )
    ).toBe(true);
  });

  it("returns empty races and highlights when no players qualify", () => {
    const races = computeAwardRaces(buildStatsView(samplePlayers, 30));
    expect(races.qualifiedCount).toBe(0);
    expect(races.poy).toEqual([]);
    expect(races.dpoy).toEqual([]);
    expect(
      programTopFiveHighlights(buildStatsView(samplePlayers, 30), "demo-prg-01")
    ).toEqual([]);
  });
});
