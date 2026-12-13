import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { demoLeaguePrograms } from "./league-view.js";
import { ProgramDossierView } from "./program-dossier-view.js";

const { load } = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("./program-scouting.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./program-scouting.js")>()),
  useScouting: load
}));

describe("public schedule", () => {
  it("distinguishes a saved box score, a score-only final and a future visit even for the same two teams", () => {
    const program = demoLeaguePrograms[1]!;
    const opponent = demoLeaguePrograms[2]!;
    const game = {
      opponentName: opponent.displayName,
      opponentProgramId: opponent.id,
      venue: "away"
    };
    load.mockReturnValue({
      roster: {
        scouting: {
          boxScoreIds: ["detailed"],
          quadrants: [
            [1, 0],
            [0, 1],
            [0, 0],
            [0, 0]
          ]
        }
      },
      schedule: {
        recentGames: [
          {
            ...game,
            day: 4,
            gameId: "score",
            teamScore: 74,
            opponentScore: 76
          },
          {
            ...game,
            day: 2,
            gameId: "detailed",
            teamScore: 81,
            opponentScore: 70
          }
        ],
        upcomingGames: [{ ...game, day: 6, gameId: "next" }]
      }
    });
    const markup = renderToStaticMarkup(
      <ProgramDossierView
        tab="Schedule"
        program={program}
        onTab={vi.fn()}
        onBack={vi.fn()}
        onFinal={vi.fn()}
        onOpponent={vi.fn()}
      />
    );
    expect(markup).toContain("<dt>Quad 1</dt><dd>1–0</dd>");
    expect(markup).toContain("<dt>Quad 2</dt><dd>0–1</dd>");
    expect(markup).toContain("<dt>Quad 3</dt><dd>0–0</dd>");
    expect(markup).not.toContain("Quad 4");
    expect(markup).toContain(">W 81–70</button>");
    expect(markup).toContain("L 74–76<small>Score only</small>");
    expect(markup).not.toContain("L 74–76</button>");
    expect(markup.indexOf("Day 2")).toBeLessThan(markup.indexOf("Day 4"));
    expect(markup.indexOf("Day 4")).toBeLessThan(markup.indexOf("Day 6"));
  });
});
