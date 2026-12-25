import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { demoLeaguePrograms, demoLeagueSnapshot } from "./league-view.js";
import { TeamStatisticsView } from "./team-statistics-view.js";

describe("team statistics views", () => {
  it("renders authoritative team aggregates without claiming player statistics", () => {
    const markup = renderToStaticMarkup(
      <TeamStatisticsView
        activeProgramId="demo-prg-01"
        league={demoLeagueSnapshot}
        programs={demoLeaguePrograms}
        variant="statistics"
      />
    );

    expect(markup).toContain("Team statistics data status");
    expect(markup).toContain("<summary>National team leaders</summary>");
    expect(markup).toContain("Search teams or conferences");
    expect(markup).toContain("25</strong><small>of 25 programs");
    expect(markup).toContain("Team averages");
    expect(markup).toContain("Best offense");
    expect(markup).toContain("Best defense");
    expect(markup).toContain("Best margin");
    expect(markup).toContain("Current-season team statistics");
    expect(markup).toContain(">GP</th>");
    expect(markup).toContain(">W–L</th>");
    expect(markup).toContain(">PPG</th>");
    expect(markup).toContain(">Opp PPG</th>");
    expect(markup).toContain("data-stat-cell");
    expect(markup).toContain('class="is-active-program is-user-affiliated"');
    expect(markup).toContain("Your team");
    expect(markup).not.toContain("Browser demo");
  });

  it("exposes current-season leaderboard metrics as accessible buttons", () => {
    const markup = renderToStaticMarkup(
      <TeamStatisticsView
        activeProgramId="demo-prg-01"
        league={demoLeagueSnapshot}
        programs={demoLeaguePrograms}
        variant="leaderboards"
      />
    );

    expect(markup).toContain("Current-season leaderboard");
    expect(markup).toContain('aria-label="Leaderboard metric"');
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain('data-team-statistics-variant="leaderboards"');
    expect(markup).toContain(">Margin</button>");
    expect(markup).toContain(">Offense</button>");
    expect(markup).toContain(">Defense</button>");
    expect(markup).toContain(">Wins</button>");
    expect(markup).toContain(">Win %</button>");
    expect(markup).toContain('aria-label="Team statistics data status"');
    expect(markup).toContain("<summary>National team leaders</summary>");
  });

  it("does not assign national leaders or per-game values before a final", () => {
    const league = structuredClone(demoLeagueSnapshot);
    for (const conference of league.conferences) {
      for (const entry of conference.entries) {
        entry.wins = entry.losses = entry.pointsFor = entry.pointsAgainst = 0;
      }
    }
    const markup = renderToStaticMarkup(
      <TeamStatisticsView
        league={league}
        programs={demoLeaguePrograms}
        variant="statistics"
      />
    );
    expect(markup).toContain("Leaders appear after the first final.");
    expect(markup).not.toContain("Best defense");
    expect(markup).not.toContain(">0.0<");
    expect(markup).toContain('class="team-statistics__rank">—');
  });

  it("does not substitute plausible sample statistics when save data is absent", () => {
    const markup = renderToStaticMarkup(
      <TeamStatisticsView variant="statistics" />
    );

    expect(markup).toContain("No saved team statistics");
    expect(markup).toContain("No sample statistics are substituted");
    expect(markup).not.toContain("National pace setters");
  });

  it("renders clickable program links when onSelectProgram is supplied", () => {
    const markup = renderToStaticMarkup(
      <TeamStatisticsView
        activeProgramId="demo-prg-01"
        league={demoLeagueSnapshot}
        onSelectProgram={() => undefined}
        programs={demoLeaguePrograms}
        variant="statistics"
      />
    );

    expect(markup).toContain('aria-label="Open North Harbor program"');
    expect(markup).toContain("team-statistics__program--link");
    expect(markup).toContain("team-statistics__leader-link");
  });
});
