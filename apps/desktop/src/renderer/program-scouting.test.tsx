import { ordinal, recentMargins, streak } from "./program-feed.js";
import { describe, it, expect } from "vitest";
import type { ProgramRosterView } from "@cbb/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { createInitialPreviewState, previewReducer } from "./preview-model.js";
import { programTabs, scoutingRows, sortScouts } from "./program-scouting.js";
import { ScoutingRoster } from "./scouting-roster.js";
import { ProgramDossierView } from "./program-dossier-view.js";
import type { PlayerSeasonStatisticsView } from "./player-season-statistics-view.js";
import { ROTATION_POSITION_ORDER } from "./rotation-projection.js";
import { demoLeaguePrograms } from "./league-view.js";

const roster = {
  program: demoLeaguePrograms[1]!,
  summary: { seasonYear: 2026 },
  coaching: { starters: ["5", "1", "2", "3", "4"], groups: [] },
  assignments: [],
  players: Array.from({ length: 7 }, (_, i) => ({
    id: String(i),
    firstName: "Jordan",
    lastName: "Lee",
    primaryPosition: ROTATION_POSITION_ORDER[i % 5],
    availability: "available",
    canCompete: true,
    eligibility: "eligible",
    heightInches: 75,
    overall: 70 + i,
    classYear: "junior",
    jerseyNumber: String(i)
  }))
} as unknown as ProgramRosterView;
describe("scouting a league opponent", () => {
  it("orders differentials by game day and computes the current streak without future games", () => {
    const games = [
      { day: 3, teamScore: 82, opponentScore: 80 },
      { day: 5 },
      { day: 1, teamScore: 64, opponentScore: 72 },
      { day: 2, teamScore: 70, opponentScore: 60 }
    ] as Parameters<typeof streak>[0];
    expect(recentMargins(games).map((row) => row.diff)).toEqual([-8, 10, 2]);
    expect(streak(games)).toBe("W2");
    expect(streak([])).toBe("");
    expect([1, 2, 3, 11, 12, 13, 21, null].map(ordinal)).toEqual([
      "1st",
      "2nd",
      "3rd",
      "11th",
      "12th",
      "13th",
      "21st",
      "—"
    ]);
  });
  it("shows the saved starters and keeps missing stats out of both sort directions", () => {
    const line = {
      program: { programId: roster.program.id },
      games: 2,
      points: 16,
      minutes: 42
    };
    const stats = {
      season: 2026,
      scope: "current",
      players: [
        { ...line, playerId: "1", program: { programId: "another" } },
        { ...line, playerId: "2", points: 0 },
        { ...line, playerId: "5" }
      ]
    } as unknown as PlayerSeasonStatisticsView;
    const rows = scoutingRows(roster, stats);
    expect(rows.map((r) => r.p.id).slice(0, 5)).toEqual([
      "5",
      "1",
      "2",
      "3",
      "4"
    ]);
    expect(rows[0]).toMatchObject({ PPG: 8, MPG: 21, minutes: 0 });
    expect(rows[1]?.PPG).toBeUndefined();
    expect(
      sortScouts(rows, "PPG", false)
        .map((row) => row.PPG)
        .slice(0, 3)
    ).toEqual([8, 0, undefined]);
    expect(
      sortScouts(rows, "PPG", true)
        .map((row) => row.PPG)
        .slice(0, 3)
    ).toEqual([0, 8, undefined]);
  });
  it("renders the four team tabs and a read-only roster with exact player identities", () => {
    const html = renderToStaticMarkup(
      <ProgramDossierView
        program={roster.program}
        onTab={() => {}}
        onBack={() => {}}
      />
    );
    for (const tab of programTabs.slice(0, 4))
      expect(html).toContain(">" + tab + "</button>");
    expect(html).toContain('aria-current="page">Feed</button>');
    expect(html).not.toContain("National rank by scoring margin");
    expect(html).not.toContain("Quad 1");
    const rosterHtml = renderToStaticMarkup(
      <ScoutingRoster
        roster={roster}
        schedule={undefined}
        stats={undefined}
        onRoster={() => {}}
      />
    );
    expect(rosterHtml.match(/data-player-id=/g)).toHaveLength(7);
    expect(rosterHtml).not.toContain("Edit rotation");
  });
  it("goes back to Feed when scouting from recent results", () => {
    const team = previewReducer(createInitialPreviewState(), {
      type: "open-program-detail",
      programId: "a",
      returnRoute: "standings"
    });
    const opponent = previewReducer(team, {
      type: "scout-opponent",
      programId: "b"
    });
    expect(previewReducer(opponent, { type: "close-program-detail" })).toEqual(
      team
    );
  });
  it("returns through opponent schedules before the directory", () => {
    let state = previewReducer(createInitialPreviewState(), {
      type: "open-program-detail",
      programId: "a",
      returnRoute: "programs",
      tab: "Players"
    });
    expect(state.programTab).toBe("Players");
    for (const programId of ["b", "c"]) {
      state = previewReducer(state, { type: "program-tab", tab: "Schedule" });
      state = previewReducer(state, { type: "scout-opponent", programId });
      expect(state.programTab).toBe("Feed");
    }
    for (const id of ["b", "a"]) {
      state = previewReducer(state, { type: "close-program-detail" });
      expect(state).toMatchObject({
        programDetailProgramId: id,
        programTab: "Schedule"
      });
    }
    expect(previewReducer(state, { type: "close-program-detail" }).route).toBe(
      "programs"
    );
  });
});
