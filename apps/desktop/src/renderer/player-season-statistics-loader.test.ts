import type { PlayerSeasonStatisticsView } from "@cbb/contracts";
import { describe, expect, it, vi } from "vitest";

import { createPlayerSeasonStatisticsLoader } from "./player-season-statistics-loader.js";

const fixedView: PlayerSeasonStatisticsView = {
  minimumGames: 18,
  players: [],
  provenance: {
    asOfDay: 160,
    authority: "basketball",
    checkpointSequence: 4,
    datasetId: "player-season-statistics:current:ssn_00002026",
    revision: 9
  },
  scope: "current",
  season: 2026
};

describe("player season statistics loader", () => {
  it("adds only boundary metadata and returns the strict authoritative view", async () => {
    const loadPlayerSeasonStatistics = vi.fn(async (request) => ({
      contractVersion: 1 as const,
      requestId: request.requestId,
      statistics: fixedView
    }));
    const load = createPlayerSeasonStatisticsLoader(
      { loadPlayerSeasonStatistics },
      () => "renderer-player-statistics-1"
    );

    await expect(
      load({
        minimumGames: 18,
        programId: "program-bay-state",
        scope: "current",
        season: 2026
      })
    ).resolves.toBe(fixedView);
    expect(loadPlayerSeasonStatistics).toHaveBeenCalledWith({
      contractVersion: 1,
      requestId: "renderer-player-statistics-1",
      minimumGames: 18,
      programId: "program-bay-state",
      scope: "current",
      season: 2026
    });
  });

  it("preserves an omitted program filter for national or archived reads", async () => {
    const loadPlayerSeasonStatistics = vi.fn(async (request) => ({
      contractVersion: 1 as const,
      requestId: request.requestId,
      statistics: {
        ...fixedView,
        players: [],
        scope: "archived" as const,
        season: 2025
      }
    }));
    const load = createPlayerSeasonStatisticsLoader(
      { loadPlayerSeasonStatistics },
      () => "renderer-player-statistics-archive-1"
    );

    await load({
      minimumGames: 10,
      scope: "archived",
      season: 2025
    });
    expect(loadPlayerSeasonStatistics).toHaveBeenCalledWith({
      contractVersion: 1,
      requestId: "renderer-player-statistics-archive-1",
      minimumGames: 10,
      scope: "archived",
      season: 2025
    });
  });
});
