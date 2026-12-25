import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { demoLeaguePrograms, demoLeagueSnapshot } from "./league-view.js";
import { LeagueOverviewView } from "./league-overview-view.js";

describe("LeagueOverviewView", () => {
  it("leads with unified full conference standings and the league switcher bar", () => {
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
    expect(markup).toContain('aria-label="League sections"');
    expect(markup).toContain(">Standings</button>");
    expect(markup).toContain(">Top 25</button>");
    expect(markup).toContain(">Rankings</button>");
    expect(markup).toContain(">Leaders &amp; Awards</button>");
    expect(markup).toContain(">Scores</button>");
    expect(markup).toContain(">Tournament</button>");

    // Shows the full controlled conference (all 9 Atlantic Union teams, not truncated)
    expect(markup).toContain("Atlantic Union");
    expect(markup).toContain("All conferences");
    expect(markup).toContain('aria-label="Conference standings"');
    expect(markup).toContain("North Harbor");
    expect(markup).toContain("Blue Ridge");
    expect(markup).toContain('data-user-affiliation="true"');
    expect(markup).toContain("Your team");
    expect(markup).toContain('aria-label="Open North Harbor program"');
    expect(markup).toContain('aria-label="Open Blue Ridge program"');
  });

  it("renders a truthful empty state without league data", () => {
    const markup = renderToStaticMarkup(
      <LeagueOverviewView onNavigate={vi.fn()} />
    );

    expect(markup).toContain('data-route-state="empty"');
    expect(markup).toContain("No league snapshot published");
  });
});
