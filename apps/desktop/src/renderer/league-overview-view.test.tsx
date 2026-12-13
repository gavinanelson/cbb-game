import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { demoLeaguePrograms, demoLeagueSnapshot } from "./league-view.js";
import { LeagueOverviewView } from "./league-overview-view.js";

describe("LeagueOverviewView", () => {
  it("presents one useful league-wide landing surface", () => {
    const markup = renderToStaticMarkup(
      <LeagueOverviewView
        activeProgramId="demo-prg-01"
        league={demoLeagueSnapshot}
        onNavigate={vi.fn()}
        onSelectProgram={vi.fn()}
        programs={demoLeaguePrograms}
      />
    );

    expect(markup).toContain("League pulse");
    expect(markup).toContain("Conference race");
    expect(markup).toContain("National poll board");
    expect(markup).toContain("Compare all polls");
    expect(markup).toContain("Tournament picture");
    expect(markup).toContain('aria-label="Conference race"');
    expect(markup).toContain('aria-label="League destinations"');
    expect(markup).toContain('data-user-affiliation="true"');
    expect(markup).toContain("Your team");
    expect(markup).toContain('aria-label="Open North Harbor program"');
  });

  it("links every league destination from the overview", () => {
    const markup = renderToStaticMarkup(
      <LeagueOverviewView
        activeProgramId="demo-prg-01"
        league={demoLeagueSnapshot}
        onNavigate={vi.fn()}
        programs={demoLeaguePrograms}
      />
    );

    for (const label of [
      "Scores",
      "Standings",
      "Rankings",
      "Statistics",
      "Tournament",
      "Programs"
    ]) {
      expect(markup).toContain(`>${label}</span>`);
    }
  });

  it("renders a truthful empty state without league data", () => {
    const markup = renderToStaticMarkup(
      <LeagueOverviewView onNavigate={vi.fn()} />
    );

    expect(markup).toContain('data-route-state="empty"');
    expect(markup).toContain("No league snapshot published");
  });
});
