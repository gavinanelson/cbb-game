import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  demoLeaguePrograms,
  demoLeagueSnapshot,
  LeagueView,
  nextLeaguePollIndex
} from "./league-view.js";

function occurrences(markup: string, pattern: RegExp): number {
  return markup.match(pattern)?.length ?? 0;
}

describe("league views", () => {
  it("wraps ranking poll keyboard navigation", () => {
    expect(nextLeaguePollIndex(0, "ArrowLeft")).toBe(3);
    expect(nextLeaguePollIndex(3, "ArrowRight")).toBe(0);
    expect(nextLeaguePollIndex(2, "Home")).toBe(0);
    expect(nextLeaguePollIndex(1, "End")).toBe(3);
  });

  it("renders the current standings ledger without implementation copy", () => {
    const markup = renderToStaticMarkup(
      <LeagueView activeProgramId="demo-prg-01" variant="standings" />
    );

    expect(markup).toContain("Current season");
    expect(markup).toContain("Atlantic Union");
    expect(markup).not.toContain("stable program ID");
    expect(markup).toContain(">Pct</th>");
    expect(markup).toContain(">GB</th>");
    expect(markup).toContain(">PF/G</th>");
    expect(markup).toContain(">PA/G</th>");
    expect(markup).toContain(">Diff/G</th>");
    expect(markup).toContain("data-stat-cell");
    expect(markup).toContain("North Harbor");
    expect(markup).toContain('class="is-active-program is-user-affiliated"');
    expect(markup).toContain("Your team");
    expect(markup).toContain("<caption");
    expect(markup).not.toContain("movement");
  });

  it("renders one current top 25 and exposes all four poll choices", () => {
    const markup = renderToStaticMarkup(
      <LeagueView activeProgramId="demo-prg-01" variant="rankings" />
    );

    expect(markup).toContain("Four current polls");
    expect(markup).toContain('aria-label="Ranking poll"');
    expect(markup).toContain(">Media</button>");
    expect(markup).toContain(">Coaches</button>");
    expect(markup).toContain(">Analytics</button>");
    expect(markup).toContain(">Tournament résumé</button>");
    expect(occurrences(markup, /role="tab"/g)).toBe(4);
    expect(occurrences(markup, /tabindex="0"/g)).toBe(2);
    expect(occurrences(markup, /tabindex="-1"/g)).toBe(3);
    expect(markup).toContain('role="tabpanel"');
    expect(markup).toContain("Poll score");
    expect(occurrences(markup, /class="league-rank/g)).toBe(25);
    expect(markup).not.toContain("Last week");
  });

  it("uses a connected league snapshot without the demo label", () => {
    const markup = renderToStaticMarkup(
      <LeagueView
        activeProgramId="demo-prg-01"
        league={demoLeagueSnapshot}
        onSelectProgram={vi.fn()}
        programs={demoLeaguePrograms}
        variant="standings"
      />
    );

    expect(markup).toContain("Current season");
    expect(markup).not.toContain("Authoritative save");
    expect(markup).toContain('aria-label="Open North Harbor program"');
  });

  it("keeps missing program IDs secondary instead of presenting them as names", () => {
    const markup = renderToStaticMarkup(
      <LeagueView
        activeProgramId="demo-prg-01"
        league={demoLeagueSnapshot}
        programs={demoLeaguePrograms.slice(1)}
        variant="standings"
      />
    );

    expect(markup).toContain("Program name unavailable");
    expect(markup).toContain("Details unavailable");
    expect(markup).not.toContain("Program ID · demo-prg-01");
    expect(markup).not.toContain("<strong>demo-prg-01</strong>");
  });

  it("renders a truthful empty state when no conference table is published", () => {
    const markup = renderToStaticMarkup(
      <LeagueView
        league={{ ...demoLeagueSnapshot, conferences: [] }}
        programs={demoLeaguePrograms}
        variant="standings"
      />
    );

    expect(markup).toContain('data-route-state="empty"');
    expect(markup).toContain("No conference standings published");
    expect(markup).toContain("has no published conference table yet");
  });

  it("renders clickable program links on the rankings table when onSelectProgram is supplied", () => {
    const markup = renderToStaticMarkup(
      <LeagueView
        activeProgramId="demo-prg-01"
        league={demoLeagueSnapshot}
        onSelectProgram={vi.fn()}
        programs={demoLeaguePrograms}
        variant="rankings"
      />
    );

    expect(markup).toContain('aria-label="Open North Harbor program"');
    expect(markup).toContain('aria-label="Open Lakehurst Tech program"');
  });
});
