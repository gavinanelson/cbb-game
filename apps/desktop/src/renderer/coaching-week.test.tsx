import { slateDate, seasonWeekStart } from "./season-date.js";
import {
  type WeekDashboard,
  type DevelopmentView,
  type ProgramRosterView,
  type EconomyView,
  type GameAnalyticsView,
  type GetGameAnalyticsResult
} from "@cbb/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { advanceDestination, coachingWeek } from "./coaching-week.js";
import { completeGameLog, WeekDashboardView, InboxNewsView } from "./App.js";
import { demoLeaguePrograms, demoLeagueSnapshot } from "./league-view.js";
import { createInitialPreviewState } from "./preview-model.js";

const game = {
  day: 175,
  dateLabel: "Nov 16",
  gameId: "next",
  opponentProgramId: "school2",
  opponentName: "Cascade",
  status: "scheduled",
  venue: "home"
} as const;
const dashboard: WeekDashboard = {
  summary: demoLeagueSnapshot.summary,
  program: demoLeaguePrograms[0]!,
  calendarDay: 168,
  nextAdvanceDay: 170,
  nextGame: game,
  upcomingGames: [game],
  recentGames: [],
  wins: 0,
  losses: 0,
  conferenceWins: 0,
  conferenceLosses: 0
};
const offseasonDashboard: WeekDashboard = {
  ...dashboard,
  summary: { ...dashboard.summary, phase: "offseason" }
};
const board = {
  day: 168,
  attentionRemaining: 20,
  economyDigest: "ready",
  weekPlan: {
    open: true,
    resetDay: 175,
    resetLabel: "Nov 16",
    visitsDue: 0,
    finalOffers: 0
  }
};
const roster = {
  program: dashboard.program,
  players: [
    { id: "c", firstName: "Pat", lastName: "Jones", canCompete: false }
  ],
  assignments: [{ playerId: "c", totalMinutes: 35 }]
} as unknown as ProgramRosterView;
const phoneAdvance = {
  label: "Advance to next game",
  busy: false,
  advance: vi.fn()
};
const props = {
  dashboard,
  dispatch: vi.fn(),
  state: createInitialPreviewState(),
  onOpenResult: vi.fn(),
  onChooseGame: vi.fn()
};
describe("coaching week", () => {
  it("puts an expiring offseason wave budget and an unavailable rotation player before Advance, and hides recruiting during the season", () => {
    const decisions = coachingWeek(offseasonDashboard, true, board, roster);
    const home = renderToStaticMarkup(
      <WeekDashboardView
        {...props}
        dashboard={offseasonDashboard}
        phoneAdvance={phoneAdvance}
        decisions={decisions}
      />
    );
    const inbox = renderToStaticMarkup(
      <InboxNewsView
        {...props}
        dashboard={offseasonDashboard}
        decisions={decisions}
      />
    );
    expect(home).toMatch(
      /Before advancing.*20 wave pts left.*Reassign minutes for Pat Jones.*Advance to next game/
    );
    expect(inbox).toMatch(
      /20 wave pts left.*Reassign minutes for Pat Jones.*Cascade/
    );
    const inSeasonDecisions = coachingWeek(dashboard, true, board, roster);
    expect(inSeasonDecisions.some((d) => d.route === "recruiting")).toBe(false);
    expect(inSeasonDecisions.some((d) => d.route === "rotation")).toBe(true);
    expect(coachingWeek(dashboard, false, board)).toEqual([]);
    expect(
      coachingWeek(offseasonDashboard, true, {
        ...board,
        attentionRemaining: 0
      })[0]?.attention
    ).toBe(false);
  });
  it("keeps a pending check visible in offseason and explains differing advance destinations", () => {
    const pending = coachingWeek(offseasonDashboard, true, "checking");
    expect(
      renderToStaticMarkup(<InboxNewsView {...props} decisions={pending} />)
    ).toContain("Checking points");
    expect(coachingWeek(dashboard, true, "checking")).toEqual([]);
    const preseason = {
      ...offseasonDashboard,
      calendarDay: 0,
      nextAdvanceDay: 119,
      nextGame: { ...game, day: 161 }
    };
    const early = {
      ...board,
      day: 0,
      weekPlan: { ...board.weekPlan, resetDay: 7, resetLabel: "Jun 1" }
    };
    expect(coachingWeek(preseason, true, early)[0]?.detail).toContain(
      "Nov 2 skips remaining offseason waves"
    );
    expect(coachingWeek(preseason, false, early)[0]?.detail).toContain(
      "Sep 21 skips remaining offseason waves"
    );
  });
  it("keeps last offers visible after spending and distinguishes a closed board from a failed read", () => {
    const due = {
      ...board,
      attentionRemaining: 0,
      weekPlan: { ...board.weekPlan, finalOffers: 1 }
    };
    expect(coachingWeek(offseasonDashboard, true, due)[0]?.detail).toContain(
      "Last chance to offer 1 target"
    );
    expect(
      coachingWeek(offseasonDashboard, true, {
        ...due,
        weekPlan: { ...due.weekPlan, open: false }
      })
    ).toHaveLength(0);
    expect(
      coachingWeek(offseasonDashboard, true, "unknown")[0]?.attention
    ).toBe(true);
    expect(coachingWeek(dashboard, true, "unknown")).toEqual([]);
    expect(
      advanceDestination(
        { ...dashboard, advanceBlockedByGameId: game.gameId },
        true
      )
    ).toBe(168);
    expect(
      advanceDestination(
        {
          ...dashboard,
          resumableGame: {
            gameId: game.gameId,
            sessionId: "s",
            mode: "watch",
            snapshotDigest: "a".repeat(64)
          }
        },
        true
      )
    ).toBe(168);
  });
  it("aligns the weekly range with Scores and rolls into the next calendar year", () => {
    expect(seasonWeekStart(172)).toBe(168);
    expect(slateDate(168, 2026)).toBe("Nov 9");
    expect(slateDate(221, 2026, true)).toBe("Jan 1 · 2027");
  });
  it("links to Practice when player updates cannot be verified", () => {
    expect(
      coachingWeek(dashboard, true, undefined, undefined, undefined, "unknown")
    ).toMatchObject([
      { route: "practice-development", attention: true, state: "Check players" }
    ]);
  });
  it("opens the most urgent saved player issues first and ignores other seasons", () => {
    const development = {
      seasonId: dashboard.summary.seasonId,
      programId: dashboard.program.id,
      players: [
        {
          playerId: "p1",
          firstName: "Tim",
          lastName: "West",
          inbox: [{ kind: "injuryReturn", urgency: 4 }]
        },
        {
          playerId: "p2",
          firstName: "Lee",
          lastName: "Tran",
          inbox: [
            { kind: "transferWarning", urgency: 90 },
            { kind: "rolePromiseAtRisk", urgency: 70 }
          ]
        }
      ]
    } as unknown as DevelopmentView;
    const rows = coachingWeek(
      dashboard,
      true,
      undefined,
      undefined,
      undefined,
      development
    );
    expect(rows.map((r) => r.playerId)).toEqual(["p2", "p1"]);
    expect(rows[0]).toMatchObject({
      title: "Lee Tran",
      detail: "Review transfer warning, role promise at risk",
      attention: true,
      route: "practice-development"
    });
    expect(
      coachingWeek(dashboard, true, undefined, undefined, undefined, {
        ...development,
        seasonId: "old"
      })
    ).toEqual([]);
  });
  it("retains only active, unpaid installments, and links recovery to the named player", () => {
    const year = dashboard.summary.seasonYear;
    const due = {
      program_id: dashboard.program.id,
      start_season: year,
      status: "active",
      paid_year_indices: [],
      terms: { institutional_annual: [500], collective_annual: [0] }
    };
    const ledger = {
      currentSeason: year,
      programId: dashboard.program.id,
      agreements: [
        due,
        { ...due, status: "offered" },
        { ...due, paid_year_indices: [0] }
      ]
    } as unknown as EconomyView;
    const rows = coachingWeek(
      dashboard,
      true,
      undefined,
      {
        ...roster,
        players: [{ ...roster.players[0]!, canCompete: true, fatigue: 32 }]
      },
      ledger
    );
    expect(rows.find((r) => r.route === "finances-boosters")?.detail).toMatch(
      /1 player payment due/
    );
    expect(rows.find((r) => r.route === "practice-development")?.playerId).toBe(
      "c"
    );
  });
  it("keeps postseason reachable after the last road game and labels the venue consistently", () => {
    const finished = {
      ...dashboard,
      nextGame: undefined,
      upcomingGames: [],
      recentGames: [
        {
          ...game,
          status: "final" as const,
          venue: "away" as const,
          teamScore: 61,
          opponentScore: 65
        }
      ]
    };
    const home = renderToStaticMarkup(
      <WeekDashboardView
        {...props}
        dashboard={finished}
        phoneAdvance={phoneAdvance}
      />
    );
    expect(home).toMatch(
      /61–65.*at.*Cascade.*Continue postseason.*Latest box score/
    );
    expect(
      renderToStaticMarkup(<InboxNewsView {...props} dashboard={finished} />)
    ).toContain("61–65 at Cascade");
  });
  it("makes your own program clickable on Home, surfaces Quick Sim, and shows Top-5 award highlights", () => {
    const home = renderToStaticMarkup(
      <WeekDashboardView
        {...props}
        programPrestige={840}
        onQuickSim={vi.fn()}
        onOpenSimMenu={vi.fn()}
        playerStatistics={{
          minimumGames: 1,
          scope: "current",
          season: 2026,
          provenance: {
            asOfDay: 168,
            authority: "basketball",
            checkpointSequence: 1,
            datasetId: "ds-1",
            revision: 1
          },
          players: [
            {
              playerId: "p-star",
              playerName: "Johni Broome",
              position: "C",
              program: {
                programId: dashboard.program.id,
                displayName: dashboard.program.displayName,
                shortName: dashboard.program.shortName
              },
              games: 5,
              minutes: 165,
              points: 112,
              rebounds: 54,
              assists: 18,
              steals: 9,
              blocks: 14,
              turnovers: 8,
              fieldGoalsMade: 44,
              fieldGoalsAttempted: 78,
              threePointersMade: 4,
              threePointersAttempted: 11,
              freeThrowsMade: 20,
              freeThrowsAttempted: 25
            }
          ]
        }}
      />
    );
    expect(home).toContain(`Open ${dashboard.program.displayName} program`);
    expect(home).toContain("4.5★ · National Power");
    expect(home).toContain(">Quick Sim</button>");
    expect(home).toContain(">Sim…</button>");
    expect(home).toContain("Award &amp; leader watch");
    expect(home).toContain("Johni Broome");
  });
});

describe("saved play log", () => {
  const page = (offset: number) =>
    ({
      game: { gameId: "g", seasonId: "s" },
      packageDigest: "abc",
      playByPlayTotal: 221,
      playByPlayOffset: offset,
      playByPlay: Array.from(
        { length: Math.min(100, 221 - offset) },
        (_, i) => ({ eventSequence: offset + i })
      )
    }) as unknown as GameAnalyticsView;
  it("assembles a complete game across three bounded reads", async () => {
    const getGameAnalytics = vi.fn(
      async ({ playByPlayOffset = 0 }) =>
        ({ analytics: page(playByPlayOffset) }) as GetGameAnalyticsResult
    );
    const log = await completeGameLog({ getGameAnalytics }, page(0), String);
    expect(log.playByPlay.map((e) => e.eventSequence)).toEqual(
      Array.from({ length: 221 }, (_, i) => i)
    );
    expect(getGameAnalytics).toHaveBeenCalledTimes(2);
  });
  it("rejects a changed saved package or a page that makes no progress", async () => {
    for (const patch of [
      { packageDigest: "xyz" },
      { playByPlay: [] },
      { playByPlayOffset: 0 }
    ]) {
      const getGameAnalytics = vi.fn(
        async () =>
          ({ analytics: { ...page(100), ...patch } }) as GetGameAnalyticsResult
      );
      await expect(
        completeGameLog({ getGameAnalytics }, page(0), String)
      ).rejects.toThrow("identity-mismatch");
    }
  });
});
