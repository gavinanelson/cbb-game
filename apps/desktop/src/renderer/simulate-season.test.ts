import type { WeekDashboard } from "@cbb/contracts";
import { describe, expect, it, vi } from "vitest";
import { simulateSeason, type SeasonProgress } from "./simulate-season.js";

const summary = { seasonId: "s26", seasonYear: 2026, day: 364 };
const dashboard = {
  summary,
  program: { id: "p" },
  wins: 15,
  losses: 15
} as WeekDashboard;
const review = { seasonId: summary.seasonId, seasonYear: 2026 };
const end = {
  stoppedFor: "offseason-review",
  dashboard,
  offseasonReview: review,
  fromDay: 364,
  toDay: 364
};

function matchup(gameId: string) {
  return {
    stoppedFor: "postseason-game",
    blockedByGameId: gameId,
    pendingPostseasonGame: { gameId },
    fromDay: 364,
    toDay: 364,
    dashboard: {
      ...dashboard,
      advanceBlockedByGameId: gameId,
      nextGame: { gameId, opponentName: "Ridge", status: "scheduled" }
    }
  };
}

function setup(...steps: unknown[]) {
  const progress: SeasonProgress[] = [];
  const api = {
    advanceCalendar: vi.fn(async () => steps.shift()),
    startLiveGameSession: vi.fn(async ({ gameId }) => ({
      session: {
        game: { gameId, seasonId: "s26" },
        sessionId: gameId,
        mode: "instant",
        controlledProgramId: "p",
        status: "complete",
        snapshotDigest: "initial"
      }
    })),
    finishLiveGameSession: vi.fn(async ({ sessionId }) => {
      const game = { gameId: sessionId, seasonId: "s26" };
      return {
        session: {
          sessionId,
          persisted: true,
          game,
          snapshotDigest: "saved",
          away: { programId: "p", points: 72 },
          home: { programId: "r", points: 69 }
        },
        analytics: { game }
      };
    }),
    closeLiveGameSession: vi.fn(async () => ({}))
  };
  const run = (pause = () => false, start = dashboard) =>
    simulateSeason(
      api as unknown as Parameters<typeof simulateSeason>[0],
      start,
      (p) => progress.push(p),
      pause
    );
  return { api, progress, run };
}

describe("Sim season", () => {
  it("saves and releases each same-day tournament game exactly once and stops for review", async () => {
    const { api, run, progress } = setup(matchup("a"), matchup("b"), end);
    expect(await run()).toEqual(review);
    expect(api.advanceCalendar).toHaveBeenCalledTimes(3);
    expect(api.advanceCalendar).not.toHaveBeenCalledWith(
      expect.objectContaining({ offseasonAction: "commit" })
    );
    expect(
      api.finishLiveGameSession.mock.calls.map(([r]) => r.sessionId)
    ).toEqual(["a", "b"]);
    expect(api.closeLiveGameSession).toHaveBeenCalledTimes(2);
    expect(api.closeLiveGameSession).toHaveBeenLastCalledWith(
      expect.objectContaining({
        sessionId: "b",
        expectedSnapshotDigest: "saved",
        disposition: "close"
      })
    );
    expect(progress.at(-1)).toMatchObject({
      completed: 2,
      lastFinal: "W 72–69 vs Ridge"
    });
  });
  it("resumes at the saved calendar checkpoint while showing Division I tournament dates", async () => {
    const next = matchup("conference-final");
    const dated = (day: number) => ({
      ...dashboard,
      summary: { ...dashboard.summary, day },
      calendarDay: 280
    });
    const { run, progress, api } = setup(
      {
        ...next,
        fromDay: 280,
        toDay: 280,
        dashboard: { ...next.dashboard, ...dated(292) }
      },
      { ...end, fromDay: 280, toDay: 280, dashboard: dated(316) }
    );
    expect(await run(undefined, dated(291))).toEqual(review);
    expect(api.startLiveGameSession).toHaveBeenCalledOnce();
    expect(progress.find((step) => step.lastFinal)?.day).toBe(292);
    expect(progress.at(-1)?.day).toBe(316);
  });
  it("shows the saved day when paused during a calendar advance", async () => {
    const { api, run, progress } = setup({
      fromDay: 364,
      toDay: 365,
      stoppedFor: "phase-boundary",
      dashboard: { ...dashboard, summary: { ...summary, day: 365 } }
    });
    await run(() => api.advanceCalendar.mock.calls.length > 0);
    expect(progress.at(-1)).toMatchObject({ day: 365, completed: 0 });
    expect(api.startLiveGameSession).not.toHaveBeenCalled();
  });
  it("honors pause after a game has been saved and closed", async () => {
    const { api, run } = setup(matchup("a"), end);
    expect(
      await run(() => api.startLiveGameSession.mock.calls.length > 0)
    ).toBeUndefined();
    expect(api.closeLiveGameSession).toHaveBeenCalledOnce();
    expect(api.advanceCalendar).toHaveBeenCalledOnce();
  });
  it("releases the unsaved Instant session and stops when a final fails", async () => {
    const { api, run } = setup(matchup("a"), end);
    api.finishLiveGameSession.mockRejectedValueOnce(new Error("storage full"));
    await expect(run()).rejects.toThrow("storage full");
    expect(api.advanceCalendar).toHaveBeenCalledOnce();
    expect(api.closeLiveGameSession).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: "a",
        expectedSnapshotDigest: "initial",
        disposition: "cancel"
      })
    );
  });
  it("refuses a repeated game", async () => {
    const { api, run } = setup(matchup("a"), matchup("a"));
    await expect(run()).rejects.toThrow(/matchup/);
    expect(api.startLiveGameSession).toHaveBeenCalledOnce();
  });
  it("does not play through an existing live checkpoint", async () => {
    const { api, run } = setup();
    await expect(
      run(undefined, { ...dashboard, resumableGame: {} } as WeekDashboard)
    ).rejects.toThrow(/in progress/);
    expect(api.advanceCalendar).not.toHaveBeenCalled();
  });
  it.each([
    { ...matchup("a"), pendingPostseasonGame: { gameId: "other" } },
    { ...matchup("a"), blockedByGameId: undefined },
    { ...matchup("a"), dashboard: { ...dashboard, program: { id: "other" } } },
    { dashboard, stoppedFor: "phase-boundary", fromDay: 120, toDay: 120 },
    { ...end, offseasonReview: { ...review, seasonId: "other" } }
  ])(
    "rejects a mismatched or stalled calendar before starting",
    async (step) => {
      const { api, run } = setup(step);
      await expect(run()).rejects.toThrow(/matchup|season|calendar/);
      expect(api.startLiveGameSession).not.toHaveBeenCalled();
    }
  );
});

describe("Choose a stopping point", () => {
  const games = ["first", "rematch"].map((gameId) => ({
    gameId,
    status: "scheduled",
    opponentName: "Ridge"
  }));
  const start = { ...dashboard, upcomingGames: games } as WeekDashboard;
  const regular = (i: number) => {
    const row = matchup(games[i]!.gameId);
    return {
      ...row,
      stoppedFor: "game",
      dashboard: { ...row.dashboard, upcomingGames: games.slice(i) }
    };
  };
  const runPlan = (
    plan: Parameters<typeof simulateSeason>[4],
    ...steps: unknown[]
  ) => {
    const { api, progress } = setup(...steps);
    const loadWeekDashboard = vi.fn().mockResolvedValue({ dashboard: start });
    const host = { ...api, loadWeekDashboard } as unknown as Parameters<
      typeof simulateSeason
    >[0];
    return {
      api,
      progress,
      loadWeekDashboard,
      run: (d = start) =>
        simulateSeason(
          host,
          d,
          (p) => progress.push(p),
          () => false,
          plan
        )
    };
  };

  it("leaves the selected rematch at tipoff, even when the opponent name repeats", async () => {
    const { run, api, progress } = runPlan(
      { until: { gameId: "rematch" }, protectRecruiting: false },
      regular(0),
      regular(1)
    );
    await run();
    expect(api.startLiveGameSession).toHaveBeenCalledTimes(1);
    expect(progress.at(-1)).toMatchObject({
      completed: 1,
      lastGameId: "first",
      stop: { gameId: "rematch" }
    });
  });

  it("never plays past a fixture that disappears during an advance", async () => {
    const { run, api } = runPlan(
      { until: { gameId: "rematch" }, protectRecruiting: false },
      regular(1),
      end
    );
    await expect(run({ ...start, upcomingGames: [] })).rejects.toThrow(
      /schedule/
    );
    expect(api.advanceCalendar).not.toHaveBeenCalled();
    const changed = regular(0);
    changed.dashboard.upcomingGames = [];
    const lost = runPlan(
      { until: { gameId: "rematch" }, protectRecruiting: false },
      changed
    );
    await expect(lost.run()).rejects.toThrow(/schedule/);
    expect(lost.api.startLiveGameSession).not.toHaveBeenCalled();
  });

  it("does not start a tournament game after the regular season", async () => {
    const { run, api, progress } = runPlan(
      { until: "postseason", protectRecruiting: false },
      regular(0),
      matchup("tournament")
    );
    await run();
    expect(api.startLiveGameSession).toHaveBeenCalledTimes(1);
    expect(progress.at(-1)?.stop).toEqual({ gameId: "tournament" });
  });

  it.each([
    ["one", 1],
    ["five", 5]
  ] as const)("saves and closes %s before returning", async (until, n) => {
    const { run, api, progress } = runPlan(
      { until, protectRecruiting: false },
      ...Array.from({ length: n }, (_, i) => matchup("g" + i))
    );
    await run();
    expect(api.closeLiveGameSession).toHaveBeenCalledTimes(n);
    expect(api.advanceCalendar).toHaveBeenCalledTimes(n);
    expect(progress.at(-1)).toMatchObject({ completed: n, stop: "limit" });
  });

  it("stops on the first defeat after saving and closing it", async () => {
    const { run, api, progress } = runPlan(
      { until: "loss", protectRecruiting: false },
      matchup("a"),
      matchup("b"),
      end
    );
    const finish = api.finishLiveGameSession.getMockImplementation()!;
    api.finishLiveGameSession.mockImplementation(async (req) => {
      const result = await finish(req);
      if (req.sessionId === "b") result.session.away.points = 67;
      return result;
    });
    await run();
    expect(progress.at(-1)).toMatchObject({
      completed: 2,
      stop: "limit",
      lastFinal: "L 67–69 vs Ridge"
    });
    expect(api.closeLiveGameSession).toHaveBeenCalledTimes(2);
    expect(api.advanceCalendar).toHaveBeenCalledTimes(2);
  });

  it("keeps protected simulation on the same day when the board cannot be read", async () => {
    const { run, api, progress } = runPlan(
      { until: "one", protectRecruiting: true },
      regular(0)
    );
    vi.stubGlobal("window", {
      cbb: {
        loadRecruitingBoard: vi.fn().mockRejectedValue(new Error("offline"))
      }
    });
    try {
      await run({ ...start, nextAdvanceDay: 365 });
      expect(api.advanceCalendar).not.toHaveBeenCalled();
      expect(progress.at(-1)).toMatchObject({
        stop: "recruiting",
        completed: 0
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("checks fresh recruiting deadlines after a final and stops before losing a visit", async () => {
    const { run, api, loadWeekDashboard, progress } = runPlan(
      { until: "review", protectRecruiting: true },
      regular(0)
    );
    loadWeekDashboard.mockResolvedValue({
      dashboard: { ...start, nextAdvanceDay: 365 }
    });
    const board = {
      program: start.program,
      seasonYear: 2026,
      day: 364,
      attentionRemaining: 0,
      weekPlan: { open: true, resetDay: 365, visitsDue: 1, finalOffers: 0 }
    };
    vi.stubGlobal("window", {
      cbb: { loadRecruitingBoard: vi.fn().mockResolvedValue({ board }) }
    });
    try {
      await run({ ...start, advanceBlockedByGameId: "first" });
      expect(api.advanceCalendar).toHaveBeenCalledOnce();
      expect(progress.at(-1)).toMatchObject({
        stop: "recruiting",
        activity: expect.stringContaining("visit due")
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
