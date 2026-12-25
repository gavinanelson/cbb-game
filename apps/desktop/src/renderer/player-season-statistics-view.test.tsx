import { PhonePlayerProfile } from "./phone-player-profile.js";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  filterPlayerSeasonStatistics,
  type LoadPlayerSeasonStatistics,
  PlayerSeasonStatistics,
  PlayerStatisticsDossier,
  type PlayerSeasonStatisticsRequest,
  type PlayerSeasonStatisticsRow,
  type PlayerSeasonStatisticsView,
  playerStatisticsKeyboardTargetIndex,
  playerStatisticsSortValue,
  sortPlayerSeasonStatistics
} from "./player-season-statistics-view.js";

const programs = {
  bay: {
    displayName: "Bay State",
    programId: "program-bay-state",
    shortName: "BAY"
  },
  lake: {
    displayName: "Lake Erie Tech",
    programId: "program-lake-erie-tech",
    shortName: "LET"
  },
  metro: {
    displayName: "Metro Atlantic",
    programId: "program-metro-atlantic",
    shortName: "MET"
  }
} as const;

function player(
  overrides: Partial<PlayerSeasonStatisticsRow> & {
    playerId: string;
    playerName: string;
  }
): PlayerSeasonStatisticsRow {
  return {
    assists: 92,
    blocks: 11,
    fieldGoalsAttempted: 310,
    fieldGoalsMade: 151,
    freeThrowsAttempted: 105,
    freeThrowsMade: 84,
    games: 24,
    minutes: 756,
    points: 420,
    position: "G",
    program: programs.bay,
    rebounds: 98,
    steals: 31,
    threePointersAttempted: 124,
    threePointersMade: 48,
    turnovers: 54,
    ...overrides
  };
}

export const fixedPlayerSeasonStatisticsView: PlayerSeasonStatisticsView = {
  minimumGames: 18,
  players: [
    player({
      assists: 138,
      fieldGoalsAttempted: 401,
      fieldGoalsMade: 204,
      freeThrowsAttempted: 151,
      freeThrowsMade: 129,
      games: 25,
      minutes: 840,
      playerId: "player-malik-hayes",
      playerName: "Malik Hayes",
      points: 594,
      position: "PG",
      rebounds: 112,
      steals: 43,
      threePointersAttempted: 182,
      threePointersMade: 69,
      turnovers: 61
    }),
    player({
      assists: 65,
      blocks: 49,
      fieldGoalsAttempted: 344,
      fieldGoalsMade: 188,
      freeThrowsAttempted: 127,
      freeThrowsMade: 93,
      games: 24,
      minutes: 781,
      playerId: "player-darius-cole",
      playerName: "Darius Cole",
      points: 499,
      position: "F",
      program: programs.lake,
      rebounds: 236,
      steals: 22,
      threePointersAttempted: 55,
      threePointersMade: 21,
      turnovers: 42
    }),
    player({
      assists: 114,
      blocks: 8,
      fieldGoalsAttempted: 358,
      fieldGoalsMade: 169,
      freeThrowsAttempted: 96,
      freeThrowsMade: 81,
      games: 23,
      minutes: 754,
      playerId: "player-isaiah-brooks",
      playerName: "Isaiah Brooks",
      points: 478,
      position: "SG",
      program: programs.metro,
      rebounds: 91,
      steals: 39,
      threePointersAttempted: 171,
      threePointersMade: 59,
      turnovers: 47
    }),
    player({
      assists: 28,
      blocks: 61,
      fieldGoalsAttempted: 228,
      fieldGoalsMade: 127,
      freeThrowsAttempted: 69,
      freeThrowsMade: 48,
      games: 20,
      minutes: 583,
      playerId: "player-andre-washington",
      playerName: "Andre Washington",
      points: 306,
      position: "C",
      program: programs.bay,
      rebounds: 205,
      steals: 17,
      threePointersAttempted: 9,
      threePointersMade: 4,
      turnovers: 35
    }),
    player({
      assists: 71,
      blocks: 5,
      fieldGoalsAttempted: 194,
      fieldGoalsMade: 99,
      freeThrowsAttempted: 64,
      freeThrowsMade: 55,
      games: 12,
      minutes: 387,
      playerId: "player-jonah-reed",
      playerName: "Jonah Reed",
      points: 289,
      position: "G",
      program: programs.lake,
      rebounds: 42,
      steals: 25,
      threePointersAttempted: 86,
      threePointersMade: 36,
      turnovers: 24
    })
  ],
  provenance: {
    asOfDay: 112,
    authority: "basketball",
    checkpointSequence: 17,
    datasetId: "basketball/player-season/2026",
    revision: 27
  },
  scope: "current",
  season: 2026
};

describe("PlayerSeasonStatistics", () => {
  it("renders an authoritative qualified leaderboard from fixed records", () => {
    const markup = renderToStaticMarkup(
      <PlayerSeasonStatistics
        activeProgramId={programs.bay.programId}
        status="ready"
        view={fixedPlayerSeasonStatisticsView}
      />
    );

    expect(markup).toContain("2026 player statistics");
    expect(markup).toContain("Season totals from the current save");
    expect(markup).toContain("Published through day 112");
    expect(markup).not.toContain("basketball/player-season/2026");
    expect(markup).not.toContain("revision 27");
    expect(markup).not.toContain("checkpoint 17");
    expect(markup).toContain("Minimum 18 games played");
    expect(markup).toContain("Qualified leaders only");
    expect(markup).toContain("4</strong><small>rows shown");
    expect(markup).toContain("Malik Hayes");
    expect(markup).toContain("24 GP");
    expect(markup).not.toContain("player-malik-hayes");
    expect(markup).toContain("Darius Cole");
    expect(markup).not.toContain("Jonah Reed");
    expect(markup).toContain('aria-sort="descending"');
    expect(markup).toContain("50.9%");
    expect(markup).toContain("204/401");
    expect(markup).toContain('class="is-user-affiliated is-selected"');
    expect(markup).toContain("Your team");
    expect(markup).toContain('aria-label="Open Malik Hayes player dossier"');
    expect(markup).toContain('aria-controls="player-statistics-detail-drawer"');
    expect(markup).toContain('id="player-statistics-keyboard-help"');
  });

  it("renders clickable program links when onSelectProgram is supplied", () => {
    const markup = renderToStaticMarkup(
      <PlayerSeasonStatistics
        activeProgramId={programs.bay.programId}
        onSelectProgram={vi.fn()}
        status="ready"
        view={fixedPlayerSeasonStatisticsView}
      />
    );

    expect(markup).toContain('aria-label="Open Bay State program"');
    expect(markup).toContain('aria-label="Open Lake Erie Tech program"');
    expect(markup).toContain('aria-label="Open Metro Atlantic program"');
  });

  it("uses the shared player dossier shell for season production", () => {
    const row = fixedPlayerSeasonStatisticsView.players[0]!;
    const markup = renderToStaticMarkup(
      <PlayerStatisticsDossier
        activeProgramId={programs.bay.programId}
        onClose={vi.fn()}
        player={row}
        season={2026}
      />
    );

    expect(markup).toContain('id="player-statistics-detail-drawer"');
    expect(markup).toContain('class="player-dossier-backdrop"');
    expect(markup).toContain('role="dialog"');
    expect(markup).toContain('aria-modal="true"');
    expect(markup).toContain("Malik Hayes");
    expect(markup).toContain("Bay State");
    expect(markup).toContain("Per-game production");
    expect(markup).toContain("23.8 PTS");
    expect(markup).toContain("50.9%");
    expect(markup).toContain("Your team");
    expect(markup).toContain("Close profile");
  });

  it("labels archived provenance separately from the live save", () => {
    const markup = renderToStaticMarkup(
      <PlayerSeasonStatistics
        status="ready"
        view={{
          ...fixedPlayerSeasonStatisticsView,
          scope: "archived",
          season: 2024
        }}
      />
    );

    expect(markup).toContain("2024 player statistics");
    expect(markup).toContain("Season archive");
    expect(markup).toContain("2024 · Archive");
    expect(markup).not.toContain("Season totals from the current save");
  });

  it("renders loading, error, retry, and empty dataset states", () => {
    const retry = vi.fn();
    const loadingMarkup = renderToStaticMarkup(
      <PlayerSeasonStatistics status="loading" />
    );
    const errorMarkup = renderToStaticMarkup(
      <PlayerSeasonStatistics
        message="The archive index could not be read."
        onRetry={retry}
        status="error"
      />
    );
    const emptyMarkup = renderToStaticMarkup(
      <PlayerSeasonStatistics
        status="ready"
        view={{ ...fixedPlayerSeasonStatisticsView, players: [] }}
      />
    );

    expect(loadingMarkup).toContain("Loading player totals");
    expect(loadingMarkup).toContain("Reading the requested season totals");
    expect(errorMarkup).toContain("Player statistics unavailable");
    expect(errorMarkup).toContain("The archive index could not be read.");
    expect(errorMarkup).toContain("Retry statistics load");
    expect(emptyMarkup).toContain("No statistics published");
    expect(emptyMarkup).not.toContain("<table");
  });
});

describe("player season statistics transformations", () => {
  it("moves through player rows with the shared ledger keyboard pattern", () => {
    expect(playerStatisticsKeyboardTargetIndex(0, 4, "ArrowDown")).toBe(1);
    expect(playerStatisticsKeyboardTargetIndex(0, 4, "ArrowUp")).toBe(3);
    expect(playerStatisticsKeyboardTargetIndex(2, 4, "Home")).toBe(0);
    expect(playerStatisticsKeyboardTargetIndex(1, 4, "End")).toBe(3);
    expect(playerStatisticsKeyboardTargetIndex(0, 0, "ArrowDown")).toBe(-1);
  });

  it("filters by qualifier and searches player, program, abbreviation, and position", () => {
    const qualified = filterPlayerSeasonStatistics(
      fixedPlayerSeasonStatisticsView.players,
      { minimumGames: 18, qualifiedOnly: true, query: "" }
    );
    const programSearch = filterPlayerSeasonStatistics(
      fixedPlayerSeasonStatisticsView.players,
      { minimumGames: 18, qualifiedOnly: false, query: "lake erie" }
    );
    const abbreviationSearch = filterPlayerSeasonStatistics(
      fixedPlayerSeasonStatisticsView.players,
      { minimumGames: 18, qualifiedOnly: false, query: " MET " }
    );
    const positionSearch = filterPlayerSeasonStatistics(
      fixedPlayerSeasonStatisticsView.players,
      { minimumGames: 18, qualifiedOnly: false, query: "PG" }
    );

    expect(qualified.map((row) => row.playerName)).not.toContain("Jonah Reed");
    expect(programSearch.map((row) => row.playerName)).toEqual([
      "Darius Cole",
      "Jonah Reed"
    ]);
    expect(abbreviationSearch.map((row) => row.playerName)).toEqual([
      "Isaiah Brooks"
    ]);
    expect(positionSearch.map((row) => row.playerName)).toEqual([
      "Malik Hayes"
    ]);
  });

  it("sorts exact per-game values without replacing the published totals", () => {
    const sorted = sortPlayerSeasonStatistics(
      fixedPlayerSeasonStatisticsView.players,
      "pointsPerGame",
      "descending"
    );

    expect(sorted.map((row) => row.playerName)).toEqual([
      "Jonah Reed",
      "Malik Hayes",
      "Darius Cole",
      "Isaiah Brooks",
      "Andre Washington"
    ]);
    expect(playerStatisticsSortValue(sorted[0]!, "pointsPerGame")).toBeCloseTo(
      24.083
    );
    expect(sorted[0]!.points).toBe(289);
  });

  it("places a player with no attempts below an attempted percentage", () => {
    const withAttempts = player({
      fieldGoalsAttempted: 2,
      fieldGoalsMade: 0,
      playerId: "player-with-attempts",
      playerName: "With Attempts"
    });
    const withoutAttempts = player({
      fieldGoalsAttempted: 0,
      fieldGoalsMade: 0,
      playerId: "player-without-attempts",
      playerName: "Without Attempts"
    });

    expect(
      sortPlayerSeasonStatistics(
        [withoutAttempts, withAttempts],
        "fieldGoalPercentage",
        "descending"
      ).map((row) => row.playerName)
    ).toEqual(["With Attempts", "Without Attempts"]);
  });

  it("uses games then player name as deterministic tie breakers", () => {
    const lowerGames = player({
      games: 20,
      playerId: "player-zed",
      playerName: "Zed Allen",
      points: 400
    });
    const higherGamesB = player({
      games: 25,
      playerId: "player-brian",
      playerName: "Brian Young",
      points: 500
    });
    const higherGamesA = player({
      games: 25,
      playerId: "player-amos",
      playerName: "Amos Young",
      points: 500
    });

    expect(
      sortPlayerSeasonStatistics(
        [lowerGames, higherGamesB, higherGamesA],
        "pointsPerGame",
        "descending"
      ).map((row) => row.playerName)
    ).toEqual(["Amos Young", "Brian Young", "Zed Allen"]);
  });
});

describe("player season statistics loader contract", () => {
  it("passes the exact season, scope, qualifier, and optional program identity", async () => {
    const request: PlayerSeasonStatisticsRequest = {
      minimumGames: 18,
      programId: "program-bay-state",
      scope: "archived",
      season: 2024
    };
    const load: LoadPlayerSeasonStatistics = vi
      .fn()
      .mockResolvedValue(fixedPlayerSeasonStatisticsView);

    await load(request);

    expect(load).toHaveBeenCalledOnce();
    expect(load).toHaveBeenCalledWith({
      minimumGames: 18,
      programId: "program-bay-state",
      scope: "archived",
      season: 2024
    });
  });
});

it("shows actual player averages and separates two-point shooting from threes on phones", () => {
  const row = player({ playerId: "one", playerName: "Bay Guard" });
  const markup = renderToStaticMarkup(
    <PhonePlayerProfile
      name={row.playerName}
      playerId={row.playerId}
      season={2026}
      position={row.position}
      team={row.program}
      row={row}
      onClose={() => undefined}
    />
  );
  expect(markup).toContain("Bay Guard");
  expect(markup).toContain("17.5");
  expect(markup).toContain("character-avatar--profile");
  expect(markup).toContain("Season totals");
  expect(markup).toContain("Effective FG");
  expect(markup).toContain("103/186");
  expect(markup).toContain("84/105");
  expect(markup).not.toContain("Recent games");
});
