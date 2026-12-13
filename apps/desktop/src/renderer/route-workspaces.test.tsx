import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  FinanceWorkspace,
  nextWorkspaceTabIndex,
  StatisticsWorkspace
} from "./route-workspaces.js";
import { demoLeaguePrograms, demoLeagueSnapshot } from "./league-view.js";

const playerStatistics = {
  minimumGames: 1,
  players: [],
  provenance: {
    asOfDay: 4,
    authority: "basketball" as const,
    checkpointSequence: 3,
    datasetId: "basketball/player-season/2026",
    revision: 2
  },
  scope: "current" as const,
  season: 2026
};

describe("route workspaces", () => {
  it("places authoritative player statistics first in DOM and focus order", () => {
    const markup = renderToStaticMarkup(
      <StatisticsWorkspace
        availablePlayerSeasons={[
          { label: "2026 · Current season", scope: "current", season: 2026 },
          { label: "2025 · Archived season", scope: "archived", season: 2025 }
        ]}
        onSelectPlayerSeason={() => undefined}
        playerStatistics={playerStatistics}
        league={demoLeagueSnapshot}
        programs={demoLeaguePrograms}
        variant="statistics"
      />
    );

    expect(markup).toContain('aria-label="Statistics views"');
    expect(markup).toContain('data-route-workspace="statistics"');
    expect(markup.indexOf(">Players<")).toBeLessThan(markup.indexOf(">Teams<"));
    expect(markup).toMatch(
      /aria-selected="true"[^>]*role="tab"[^>]*tabindex="0"[^>]*>/
    );
    expect(markup).toContain("2026 player statistics");
    expect(markup).toContain("Player record book");
    expect(markup).toContain("2025 · Archived season");
    expect(markup).toContain("Every possession, aggregated");
  });

  it("does not fabricate a team record book when save data is unavailable", () => {
    const markup = renderToStaticMarkup(
      <StatisticsWorkspace variant="statistics" />
    );

    expect(markup).not.toContain('role="tablist"');
    expect(markup).toContain("No saved team statistics");
    expect(markup).not.toContain("Every possession, aggregated");
    expect(markup).not.toContain("Player and team record books");
  });

  it("opens Leaderboards on the national team ledger without duplicating Statistics", () => {
    const markup = renderToStaticMarkup(
      <StatisticsWorkspace
        league={demoLeagueSnapshot}
        playerStatistics={playerStatistics}
        programs={demoLeaguePrograms}
        variant="leaderboards"
      />
    );

    expect(markup).toContain('data-route-workspace="leaderboards"');
    expect(markup).toContain("Current-season national leaders");
    expect(markup).toMatch(
      /aria-selected="true"[^>]*role="tab"[^>]*tabindex="0"[^>]*>[\s\S]*?>Teams</
    );
    expect(markup).toContain("Current-season leaderboard");
  });

  it("places the executable player ledger before booster operations", () => {
    const markup = renderToStaticMarkup(
      <FinanceWorkspace
        boosterOperations={<section>Booster operations body</section>}
        playerLedger={<section>Player ledger body</section>}
      />
    );

    expect(markup).toContain('aria-label="Finance views"');
    expect(markup).toContain('data-route-workspace="finance"');
    expect(markup.indexOf(">Player ledger<")).toBeLessThan(
      markup.indexOf(">Booster operations<")
    );
    expect(markup.indexOf("Player ledger body")).toBeLessThan(
      markup.indexOf("Booster operations body")
    );
    expect(markup).toMatch(
      /aria-selected="true"[^>]*role="tab"[^>]*tabindex="0"[^>]*>/
    );
  });

  it("supports wrapping arrow navigation plus Home and End", () => {
    expect(nextWorkspaceTabIndex(0, 2, "ArrowLeft")).toBe(1);
    expect(nextWorkspaceTabIndex(1, 2, "ArrowRight")).toBe(0);
    expect(nextWorkspaceTabIndex(1, 2, "Home")).toBe(0);
    expect(nextWorkspaceTabIndex(0, 2, "End")).toBe(1);
  });
});
