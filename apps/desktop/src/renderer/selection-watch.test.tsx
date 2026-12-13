import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  leagueSnapshotViewSchema,
  tournamentHistoryViewSchema
} from "@cbb/contracts";
import {
  demoLeaguePrograms,
  demoLeagueSnapshot,
  LeagueView
} from "./league-view.js";
import { SelectionWatch, slateDate, WeeklyBoard } from "./selection-watch.js";

const active = demoLeaguePrograms[0]!.id;
const sheet = {
  quadrants: [
    [4, 2],
    [3, 0],
    [4, 1],
    [6, 1]
  ],
  awayNeutral: [5, 4],
  powerRank: 33,
  scheduleRank: 44,
  bubbleTenths: 22
};
describe("Division I publication and projection", () => {
  it("keeps Monday records separate from live standings", () => {
    const league = leagueSnapshotViewSchema.parse({
      ...demoLeagueSnapshot,
      publishedDay: 231,
      polls: {
        ...demoLeagueSnapshot.polls,
        media: demoLeagueSnapshot.polls.media.map((e) => ({
          ...e,
          previousRank: e.rank === 1 ? 4 : undefined,
          week: [2, 0],
          record: [17, 4],
          sheet
        }))
      }
    });
    const html = renderToStaticMarkup(
      <LeagueView
        league={league}
        variant="rankings"
        programs={demoLeaguePrograms}
        activeProgramId={active}
      />
    );
    for (const label of [
      "Monday, Jan 11",
      "Up 3",
      "17–4",
      "Week 2–0",
      "Schedule #44",
      "New"
    ])
      expect(html).toContain(label);
    expect(slateDate(280, 2027)).toBe("Feb 29");
  });
  it("does not publish preseason model placeholders", () => {
    const html = renderToStaticMarkup(
      <WeeklyBoard
        day={0}
        year={2026}
        poll={demoLeagueSnapshot.polls.analytics}
        kind="analytics"
        open={vi.fn()}
        active={active}
        bracketology={vi.fn()}
        programs={new Map()}
      />
    );
    expect(html).toContain("Nov 9");
    expect(html).not.toContain("Unknown program");
  });
  it("distinguishes a projected seed, opening round, movement and the bubble", () => {
    const projection = tournamentHistoryViewSchema.parse({
      currentSeason: {
        seasonYear: 2026,
        seasonId: "season-2026",
        weekIndex: 32,
        phase: "conference"
      },
      controlledProgramId: active,
      projection: {
        day: 231,
        previousDay: 230,
        teams: [
          {
            programId: active,
            wins: 17,
            losses: 4,
            bid: "atLarge",
            seed: 12,
            rank: 51,
            opening: true,
            sheet,
            bubble: "in",
            score: 602,
            previous: { wins: 16, losses: 4, bid: "out", rank: 57 }
          }
        ]
      }
    }).projection!;
    const html = renderToStaticMarkup(
      <SelectionWatch
        year={2026}
        active={active}
        programs={demoLeaguePrograms}
        open={vi.fn()}
        onRankings={vi.fn()}
        projection={projection}
      />
    );
    for (const label of [
      "Last four in",
      "First four out",
      "Into field",
      "#12",
      "Opening round",
      "Open North Harbor program",
      "2.2",
      "Q4"
    ])
      expect(html).toContain(label);
  });
});
