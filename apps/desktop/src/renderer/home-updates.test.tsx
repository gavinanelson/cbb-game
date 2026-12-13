import { weekDashboardSchema, type WeekDashboard } from "@cbb/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  InboxNewsView,
  ProgramOverviewView,
  WeekDashboardView
} from "./App.js";
import { homeUpdates, pollReminder } from "./home-updates.js";
import { demoLeaguePrograms, demoLeagueSnapshot } from "./league-view.js";
import { createInitialPreviewState } from "./preview-model.js";

const opening: WeekDashboard = {
  summary: demoLeagueSnapshot.summary,
  program: demoLeaguePrograms[0]!,
  wins: 0,
  losses: 0,
  conferenceWins: 0,
  conferenceLosses: 0,
  calendarDay: 167,
  rank: 15,
  pollSchedule: { next: "Nov 9" },
  recentGames: [],
  upcomingGames: []
};
const monday: WeekDashboard = {
  ...opening,
  calendarDay: 168,
  rank: 12,
  pollSchedule: { published: "Nov 9", next: "Nov 16" }
};

describe("Home updates", () => {
  it("accepts native schedules and keeps older dashboards usable", () => {
    expect(weekDashboardSchema.parse(monday).pollSchedule).toEqual(
      monday.pollSchedule
    );
    expect(
      pollReminder({ ...opening, pollSchedule: undefined })
    ).toBeUndefined();
    expect(pollReminder(opening)).toEqual({
      title: "Preseason Media Top 25",
      detail: "#15 · Next poll Nov 9"
    });
  });
  it("omits a box score action until a final exists", () => {
    const inbox = renderToStaticMarkup(
      <InboxNewsView
        dashboard={opening}
        dispatch={vi.fn()}
        onOpenResult={vi.fn()}
      />
    );
    expect(inbox).not.toContain("Awaiting final");
    expect(inbox).toContain("3 current items");
  });
  it("puts a due game before a new poll, with its opponent ahead of program health", () => {
    const dashboard: WeekDashboard = {
      ...monday,
      advanceBlockedByGameId: "game-next",
      nextGame: {
        day: monday.calendarDay ?? 168,
        gameId: "game-next",
        opponentName: "Stone Falls",
        opponentProgramId: demoLeaguePrograms[1]!.id,
        status: "scheduled",
        venue: "away"
      }
    };
    const updates = homeUpdates(dashboard, homeUpdates(opening));
    const inbox = renderToStaticMarkup(
      <InboxNewsView
        dashboard={dashboard}
        updates={updates}
        dispatch={vi.fn()}
      />
    );
    expect(inbox).toMatch(
      /Stone Falls.*Decision due.*New Media Top 25.*Rotation/
    );
    const overview = renderToStaticMarkup(
      <ProgramOverviewView
        dashboard={dashboard}
        program={dashboard.program}
        dispatch={vi.fn()}
      />
    );
    expect(overview).toMatch(
      /Next game · Stone Falls.*View schedule.*Program health/
    );
  });
  it("keeps a new edition until viewed and never republishes it on a daily advance", () => {
    expect(homeUpdates(monday).newPoll).toBe(false);
    const fresh = homeUpdates(monday, homeUpdates(opening));
    expect(fresh.newPoll).toBe(true);
    const next = { ...monday, calendarDay: 171 };
    const reloaded = homeUpdates(next, JSON.parse(JSON.stringify(fresh)));
    expect(reloaded.newPoll).toBe(true);
    const read = homeUpdates(next, reloaded, true);
    expect(homeUpdates(next, read).newPoll).toBe(false);
    expect(pollReminder(next, read)?.detail).toContain("#12 (up 3)");
    expect(homeUpdates(opening, read).previousRank).toBeUndefined();
  });
  it("tracks entry, exit and falls without manufacturing movement for skipped weeks", () => {
    const unranked = { ...monday, rank: undefined };
    expect(
      pollReminder(unranked, homeUpdates(unranked, homeUpdates(opening)))
        ?.detail
    ).toContain("Out of Top 25 (was #15)");
    expect(
      pollReminder(
        monday,
        homeUpdates(monday, homeUpdates({ ...opening, rank: undefined }))
      )?.detail
    ).toContain("#12 (entered)");
    expect(
      pollReminder(
        monday,
        homeUpdates(monday, homeUpdates({ ...opening, rank: 9 }))
      )?.detail
    ).toContain("#12 (down 3)");
    const last = {
      ...monday,
      calendarDay: 287,
      pollSchedule: { published: "Mar 8" }
    };
    const skipped = homeUpdates(last, homeUpdates(opening));
    expect(skipped.newPoll).toBe(true);
    expect(pollReminder(last, skipped)?.detail).toBe(
      "#12 · Final regular-season poll"
    );
  });
  it("guides coaches to the same release and exact unread final on phone, desktop and Inbox", () => {
    const dashboard: WeekDashboard = {
      ...monday,
      recentGames: [
        {
          day: 167,
          gameId: "final-a",
          opponentName: "Stone Falls",
          opponentProgramId: "opponent",
          opponentScore: 62,
          status: "final",
          teamScore: 78,
          venue: "home"
        }
      ]
    };
    const updates = homeUpdates(dashboard, homeUpdates(opening));
    const props = {
      dashboard,
      updates,
      dispatch: vi.fn(),
      onOpenResult: vi.fn(),
      state: createInitialPreviewState(),
      decisions: [
        {
          title: "Recruiting",
          route: "recruiting" as const,
          state: "Weekly",
          attention: false,
          detail: "40 points left · Nov 16"
        }
      ]
    };
    const phone = renderToStaticMarkup(
      <WeekDashboardView
        {...props}
        phoneAdvance={{ label: "Advance", busy: false, advance: vi.fn() }}
      />
    );
    const desktop = renderToStaticMarkup(<WeekDashboardView {...props} />);
    const inbox = renderToStaticMarkup(<InboxNewsView {...props} />);
    expect(inbox.indexOf("New Media Top 25")).toBeLessThan(
      inbox.indexOf("No upcoming game")
    );
    expect(inbox).toContain("Stone Falls");
    expect(inbox.indexOf("Stone Falls")).toBeLessThan(
      inbox.indexOf("No upcoming game")
    );
    for (const html of [phone, desktop, inbox]) {
      expect(html).toContain("New Media Top 25 · Nov 9");
      expect(html).toContain("#12 (up 3) · Next poll Nov 16");
    }
    for (const html of [phone, desktop]) {
      expect(html).toMatch(/40 points left · Nov 16.*New Media Top 25/);
      expect(html).toContain(
        "New final · Open W 78–62 versus Stone Falls box score"
      );
    }
    expect(homeUpdates(dashboard, updates, false, "other").newFinal).toBe(true);
    expect(homeUpdates(dashboard, updates, false, "final-a").newFinal).toBe(
      false
    );
  });
});
