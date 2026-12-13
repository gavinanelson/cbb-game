import type {
  CloseLiveGameSessionResult,
  FinishLiveGameSessionResult,
  GameAnalyticsView,
  GetGameAnalyticsResult,
  LiveGameSessionView,
  ProgramsCommandResult,
  StartLiveGameSessionResult,
  WeekDashboard
} from "@cbb/contracts";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  App,
  advanceAuthorityGeneration,
  routeNeedsEconomy,
  routeNeedsLeague,
  routeNeedsLeagueMemory,
  routeNeedsPlayerStatistics,
  routeNeedsPostseasonHistory,
  routeNeedsProgramOperations,
  routeNeedsPrograms,
  routeNeedsRoster,
  applyProgramsOperationsCommand,
  assertStartedLiveGameIdentity,
  authoritativeWeekDashboardRouteCopy,
  boundaryErrorCode,
  boundaryErrorMessage,
  buildAdvanceCalendarRequest,
  connectedProgramsActions,
  finishPersistedLiveGame,
  gamePlanRuntimeAfterSaveReplacement,
  InformationalRouteView,
  isCurrentAuthorityGeneration,
  LiveGameSkeletonView,
  MyTeamView,
  NewDynastyView,
  nextRequestId,
  PreviewPlaceholderView,
  persistCompletedInstantSession,
  ProgramsView,
  resolveLiveGameLaunch,
  RosterView,
  RotationView,
  WeekDashboardView
} from "./App.js";
import { RecruitingView as RecruitingSkeletonView } from "./recruiting-view.js";

async function renderResolvedMarkup(
  element: React.ReactElement
): Promise<string> {
  const stream = await renderToReadableStream(element);
  await stream.allReady;
  return (await new Response(stream).text()).replaceAll(/<!--[\s\S]*?-->/g, "");
}
import {
  claimLiveGameAction,
  releaseLiveGameAction
} from "./live-game-action-gate.js";
import { createInitialPreviewState } from "./preview-model.js";
import { demoLeaguePrograms, demoLeagueSnapshot } from "./league-view.js";
import type { ProgramsOperationsCommand } from "./programs-operations-view.js";

describe("M1/M2 renderer surfaces", () => {
  it("claims the shared live-game action gate synchronously across repeated activations", () => {
    const gate = { current: false };

    expect(claimLiveGameAction(gate)).toBe(true);
    expect(claimLiveGameAction(gate)).toBe(false);

    releaseLiveGameAction(gate);
    expect(claimLiveGameAction(gate)).toBe(true);
  });

  it("awaits the complete Instant session persistence handoff exactly once", async () => {
    const session = {
      sessionId: "session-instant",
      status: "complete"
    } as unknown as LiveGameSessionView;
    const started = {
      contractVersion: 1,
      requestId: "start-instant",
      session,
      events: []
    } as StartLiveGameSessionResult;
    let releasePersistence!: () => void;
    const persistence = new Promise<void>((resolve) => {
      releasePersistence = resolve;
    });
    const persist = vi.fn(() => persistence);
    let settled = false;

    const completion = persistCompletedInstantSession(started, persist).then(
      () => {
        settled = true;
      }
    );
    await Promise.resolve();

    expect(persist).toHaveBeenCalledOnce();
    expect(persist).toHaveBeenCalledWith(session, started.events);
    expect(settled).toBe(false);

    releasePersistence();
    await completion;
    expect(settled).toBe(true);
  });

  it("rejects an incomplete Instant session before any persistence request", async () => {
    const persist = vi.fn();
    const started = {
      contractVersion: 1,
      requestId: "start-instant-active",
      session: { status: "active" },
      events: []
    } as unknown as StartLiveGameSessionResult;

    await expect(
      persistCompletedInstantSession(started, persist)
    ).rejects.toThrow("instant-session-not-complete");
    expect(persist).not.toHaveBeenCalled();
  });

  it("rejects a started session that does not belong to the selected game", () => {
    const session = {
      game: { gameId: "game-wrong" }
    } as unknown as LiveGameSessionView;

    expect(() =>
      assertStartedLiveGameIdentity(session, "game-selected")
    ).toThrow("live-game-start-identity-mismatch");
  });

  it("finishes, opens the exact persisted recap, hydrates, and closes in order", async () => {
    const calls: string[] = [];
    const session = {
      sessionId: "session-instant",
      snapshotDigest: "a".repeat(64),
      game: { gameId: "game-exact", seasonId: "season-2026" }
    } as unknown as LiveGameSessionView;
    const persistedSession = {
      ...session,
      persisted: true,
      snapshotDigest: "b".repeat(64)
    } as LiveGameSessionView;
    const firstAnalytics = {
      game: { gameId: "game-exact", seasonId: "season-2026" },
      playByPlay: Array.from({ length: 100 }, (_, eventSequence) => ({
        eventSequence
      })),
      playByPlayOffset: 0,
      playByPlayTotal: 145
    } as unknown as GameAnalyticsView;
    const tailAnalytics = {
      ...firstAnalytics,
      playByPlay: Array.from({ length: 45 }, (_, index) => ({
        eventSequence: index + 100
      })),
      playByPlayOffset: 100
    } as GameAnalyticsView;
    const wholeLog = {
      ...firstAnalytics,
      playByPlay: [...firstAnalytics.playByPlay, ...tailAnalytics.playByPlay]
    };
    const finishResult = {
      contractVersion: 1,
      requestId: "finish-result",
      session: persistedSession,
      analytics: firstAnalytics
    } as FinishLiveGameSessionResult;
    const finishLiveGameSession = vi.fn(async () => {
      calls.push("finish");
      return finishResult;
    });
    const getGameAnalytics = vi.fn(async () => {
      calls.push("tail");
      return {
        contractVersion: 1,
        requestId: "tail-result",
        analytics: tailAnalytics
      } as GetGameAnalyticsResult;
    });
    const closeLiveGameSession = vi.fn(async () => {
      calls.push("close");
      return {
        contractVersion: 1,
        requestId: "close-result",
        sessionId: persistedSession.sessionId,
        closed: true,
        wasCancelled: false
      } as CloseLiveGameSessionResult;
    });
    const onPersisted = vi.fn(() => calls.push("persisted-recap"));
    const hydrateDynasty = vi.fn(async () => {
      calls.push("hydrate");
      return true;
    });

    const result = await finishPersistedLiveGame({
      boundary: {
        finishLiveGameSession,
        getGameAnalytics,
        closeLiveGameSession
      },
      session,
      nextRequestId: (scope) => `request-${scope}`,
      hydrateDynasty,
      onPersisted
    });

    expect(calls).toEqual([
      "finish",
      "tail",
      "persisted-recap",
      "hydrate",
      "close"
    ]);
    expect(result).toEqual({
      analytics: wholeLog,
      hydrated: true,
      session: persistedSession
    });
    expect(finishLiveGameSession).toHaveBeenCalledWith({
      contractVersion: 1,
      requestId: "request-live-finish",
      sessionId: "session-instant",
      expectedSnapshotDigest: "a".repeat(64)
    });
    expect(getGameAnalytics).toHaveBeenCalledWith({
      contractVersion: 1,
      requestId: "request-live-analytics-page",
      gameId: "game-exact",
      seasonId: "season-2026",
      playByPlayOffset: 100,
      playByPlayLimit: 100
    });
    expect(onPersisted).toHaveBeenCalledWith(persistedSession, wholeLog);
    expect(closeLiveGameSession).toHaveBeenCalledWith({
      contractVersion: 1,
      requestId: "request-live-close-after-save",
      sessionId: "session-instant",
      expectedSnapshotDigest: "b".repeat(64),
      disposition: "close"
    });
  });

  it("keeps a persisted recap open when authoritative hydration fails", async () => {
    const session = {
      sessionId: "session-instant",
      snapshotDigest: "a".repeat(64),
      game: { gameId: "game-exact", seasonId: "season-2026" }
    } as unknown as LiveGameSessionView;
    const analytics = {
      game: { gameId: "game-exact", seasonId: "season-2026" },
      playByPlay: [],
      playByPlayOffset: 0,
      playByPlayTotal: 0
    } as unknown as GameAnalyticsView;
    const closeLiveGameSession = vi.fn();
    const onPersisted = vi.fn();

    const result = await finishPersistedLiveGame({
      boundary: {
        finishLiveGameSession: vi.fn(
          async () =>
            ({
              contractVersion: 1,
              requestId: "finish-result",
              session,
              analytics
            }) as FinishLiveGameSessionResult
        ),
        getGameAnalytics: vi.fn(),
        closeLiveGameSession
      },
      session,
      nextRequestId: (scope) => `request-${scope}`,
      hydrateDynasty: vi.fn(async () => false),
      onPersisted
    });

    expect(result.hydrated).toBe(false);
    expect(result.analytics).toBe(analytics);
    expect(onPersisted).toHaveBeenCalledWith(session, analytics);
    expect(closeLiveGameSession).not.toHaveBeenCalled();
  });

  it("rejects a mismatched final before publishing or hydrating it", async () => {
    const session = {
      sessionId: "session-instant",
      snapshotDigest: "a".repeat(64),
      game: { gameId: "game-exact", seasonId: "season-2026" }
    } as unknown as LiveGameSessionView;
    const onPersisted = vi.fn();
    const hydrateDynasty = vi.fn();

    await expect(
      finishPersistedLiveGame({
        boundary: {
          finishLiveGameSession: vi.fn(
            async () =>
              ({
                contractVersion: 1,
                requestId: "finish-result",
                session,
                analytics: {
                  game: {
                    gameId: "game-wrong",
                    seasonId: "season-2026"
                  }
                }
              }) as unknown as FinishLiveGameSessionResult
          ),
          getGameAnalytics: vi.fn(),
          closeLiveGameSession: vi.fn()
        },
        session,
        nextRequestId: (scope) => `request-${scope}`,
        hydrateDynasty,
        onPersisted
      })
    ).rejects.toThrow("live-game-finish-identity-mismatch");
    expect(onPersisted).not.toHaveBeenCalled();
    expect(hydrateDynasty).not.toHaveBeenCalled();
  });

  it("invalidates stale Game Plan authority work when a save is replaced", () => {
    const generation = { current: 0 };
    const pendingLoad = advanceAuthorityGeneration(generation);

    expect(isCurrentAuthorityGeneration(generation, pendingLoad)).toBe(true);

    const replacement = advanceAuthorityGeneration(generation);

    expect(replacement).toBe(2);
    expect(isCurrentAuthorityGeneration(generation, pendingLoad)).toBe(false);
    expect(isCurrentAuthorityGeneration(generation, replacement)).toBe(true);
    expect(gamePlanRuntimeAfterSaveReplacement()).toEqual({
      status: "idle",
      message: "Reloading the restored game plan…"
    });
    expect(gamePlanRuntimeAfterSaveReplacement()).not.toHaveProperty(
      "gamePlan"
    );
    expect(gamePlanRuntimeAfterSaveReplacement()).not.toHaveProperty("draft");
  });

  it("omits offseason commit from ordinary advance and adds it only explicitly", () => {
    const ordinary = buildAdvanceCalendarRequest(
      "prg-quartz-falls",
      "advance-ordinary"
    );
    const commit = buildAdvanceCalendarRequest(
      "prg-quartz-falls",
      "advance-offseason-commit",
      "commit"
    );

    expect(ordinary).toEqual({
      contractVersion: 1,
      requestId: "advance-ordinary",
      programId: "prg-quartz-falls"
    });
    expect(ordinary).not.toHaveProperty("offseasonAction");
    expect(commit).toEqual({
      contractVersion: 1,
      requestId: "advance-offseason-commit",
      programId: "prg-quartz-falls",
      offseasonAction: "commit"
    });
  });

  it("uses a page-unique command namespace instead of replaying IDs after reload", () => {
    const first = nextRequestId("test");
    const second = nextRequestId("test");

    expect(first).toMatch(/^renderer-[a-z0-9-]+-test-[1-9][0-9]*$/);
    expect(second).not.toBe(first);
    expect(first).not.toBe("renderer-test-1");
  });

  it("connects only the public facility action and preserves its exact CAS witnesses", async () => {
    const command: ProgramsOperationsCommand = {
      action: {
        action: "advance-facility-project",
        action_id: "renderer-programs-session-facility-1",
        program_id: "program-bay-state",
        project_id: "analytics-expansion"
      },
      checkpointAction: "continue",
      contractVersion: 1,
      expectedCheckpointDigest: "c".repeat(64),
      expectedDigest: "a".repeat(64),
      expectedOrchestrationRefsHash: "b".repeat(64),
      expectedRevision: 14,
      requestId: "renderer-programs-session-facility-1"
    };
    const result: ProgramsCommandResult = {
      actionResult: { result: "applied" },
      contractVersion: 1,
      idempotentReplay: false,
      requestId: command.requestId,
      status: "applied"
    };
    const applyProgramsAction = vi.fn(async () => result);

    await expect(
      applyProgramsOperationsCommand({ applyProgramsAction }, command)
    ).resolves.toBe(result);
    expect(connectedProgramsActions).toEqual(["advance-facility-project"]);
    expect(applyProgramsAction).toHaveBeenCalledOnce();
    expect(applyProgramsAction).toHaveBeenCalledWith(command);
  });

  it("rejects unsupported cross-domain Programs actions before the preload boundary", async () => {
    const applyProgramsAction = vi.fn();
    const unsupported: ProgramsOperationsCommand = {
      action: {
        action: "fire-coach",
        action_id: "renderer-programs-session-fire-1",
        program_id: "program-bay-state",
        reason: "A persisted institutional decision."
      },
      checkpointAction: "continue",
      contractVersion: 1,
      expectedCheckpointDigest: "c".repeat(64),
      expectedDigest: "a".repeat(64),
      expectedOrchestrationRefsHash: "b".repeat(64),
      expectedRevision: 14,
      requestId: "renderer-programs-session-fire-1"
    };

    await expect(
      applyProgramsOperationsCommand({ applyProgramsAction }, unsupported)
    ).rejects.toThrow("Only facility-project advancement is available");
    expect(applyProgramsAction).not.toHaveBeenCalled();
  });

  it("keeps the authoritative dashboard hero consistent with the controlled program and calendar", () => {
    const copy = authoritativeWeekDashboardRouteCopy(
      "Copper Bay",
      { day: 0, phase: "offseason", seasonYear: 2026 },
      undefined
    );

    expect(copy).toEqual({
      kicker: "2026 season · Copper Bay",
      title: "May 25 · Offseason",
      description: "No game is scheduled. Complete program work, then advance."
    });
    expect(Object.values(copy).join(" ")).not.toMatch(
      /North Harbor|Week 18|two decisions|2–0/i
    );
  });

  it("reads structured-clone-safe boundary failures without exposing unknown records", () => {
    const failure = Object.freeze({
      name: "SimulationBoundaryError",
      code: "not-found",
      message: "No dynasty save exists yet.",
      envelope: Object.freeze({ code: "not-found" })
    });

    expect(boundaryErrorCode(failure)).toBe("not-found");
    expect(boundaryErrorMessage(failure, "fallback")).toBe(
      "No dynasty save exists yet."
    );
    expect(
      boundaryErrorMessage(
        { message: "/private/user/save.db", stack: "raw-stack" },
        "Safe fallback"
      )
    ).toBe("Safe fallback");
  });

  it("groups destinations by workspace and keeps the calendar and schedule accessible", () => {
    const markup = renderToStaticMarkup(<App />);

    expect(markup).toContain('aria-label="Primary"');
    for (const label of [
      "Home",
      "Recruiting",
      "Team",
      "Program",
      "League",
      "History",
      "Settings"
    ]) {
      expect(markup).toContain(`aria-label="${label}"`);
    }
    expect(markup).toContain('aria-label="Season tools"');
    expect(markup).toContain('aria-label="Open inbox"');
    expect(markup).toContain('aria-label="Schedule"');
    expect(markup).toContain('aria-label="Scores"');
    expect(markup).toContain("CBB Dynasty");
    expect(markup).toContain('brand/app-mark.png"');
    expect(markup).toContain("Advance");
    expect(markup).toContain("Exhibition preview");
    expect(markup).not.toContain("Week 18 · Jan 24 2027");
    expect(markup).not.toContain("2 required decisions");
    expect(markup).not.toContain(
      'aria-label="Inbox &amp; News, 4 notifications"'
    );
    expect(markup).toContain('aria-current="page"');
    expect(markup).toContain('data-program-theme="north-harbor"');
    expect(markup).toContain("--program-accent:#F06418");
    expect(markup).toContain("--program-secondary:#2F789D");
    expect(markup).toContain("--program-logo-bg:#102A3B");
    expect(markup).toContain("--program-selection:rgba(240, 100, 24, 0.14)");
    expect(markup).toContain('title="Home"');
    expect(markup).toContain('title="Settings"');
    expect(markup).toContain('class="sidebar-link__icon"');
    expect(markup).not.toContain('<span class="sidebar-link__icon"');
    expect(markup).not.toContain("Export brief");
    expect(markup).not.toContain("Preview action");
    expect(markup).not.toContain('class="possession-ribbon');
    expect(markup).not.toContain('aria-label="Current dynasty task"');
  });

  it("keeps League Scores distinct from the controlled team schedule", async () => {
    const markup = await renderResolvedMarkup(
      <App
        initialPreviewState={{
          ...createInitialPreviewState(),
          route: "scores"
        }}
      />
    );

    expect(markup).toContain("League-wide finals only");
    expect(markup).toContain('aria-label="Choose score week"');
    expect(markup).toContain('aria-label="Filter scores by conference"');
    expect(markup).not.toContain("Team results");
    expect(markup).not.toContain("Saved scoreboard index");
  });

  it("renders a ready League Overview without appending the paused fallback", async () => {
    const markup = await renderResolvedMarkup(
      <App
        initialPreviewState={{
          ...createInitialPreviewState(),
          route: "league-overview"
        }}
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
      expect(markup).toContain(`>${label}</button>`);
    }
    expect(markup).toContain("National poll board");
    expect(markup).toContain("Conference race");
    expect(markup).not.toContain("Workspace paused");
    expect(markup).not.toContain("Saved data unavailable");
  });

  it("keeps every route free of the redundant task ribbon and generic action fallback", () => {
    const routes = [
      "week-dashboard",
      "recruiting",
      "nil-retention",
      "finances-boosters",
      "program-overview"
    ] as const;

    for (const route of routes) {
      const markup = renderToStaticMarkup(
        <App
          initialPreviewState={{
            ...createInitialPreviewState(),
            route
          }}
        />
      );

      expect(markup).not.toContain('class="possession-ribbon');
      expect(markup).not.toContain('aria-label="Current dynasty task"');
      expect(markup).not.toContain("Preview action");
      expect(markup).not.toContain("Export brief");
    }
  });

  it("does not advertise unimplemented page tabs or navigation history", () => {
    const routes = [
      "week-dashboard",
      "recruiting",
      "live-game",
      "settings",
      "programs"
    ] as const;
    const deadChrome = [
      "Back unavailable",
      "Forward unavailable",
      ">Tasks<",
      ">Class Needs<",
      ">Pipeline<",
      ">Visits<",
      ">Box Score<",
      ">Lineups<",
      ">Shot Chart<",
      ">Accessibility<",
      ">Simulation<",
      ">Display<",
      ">Audio<",
      ">Conferences<",
      ">Regions<"
    ];

    for (const route of routes) {
      const markup = renderToStaticMarkup(
        <App
          initialPreviewState={{
            ...createInitialPreviewState(),
            route
          }}
        />
      );
      const pageTabs =
        markup.match(
          /<nav aria-label="[^"]+ sections" class="page-tabs" role="tablist">(.*?)<\/nav>/
        )?.[1] ?? "";

      for (const label of deadChrome) {
        if (label === "Back unavailable" || label === "Forward unavailable") {
          expect(markup).not.toContain(label);
        } else {
          expect(pageTabs).not.toContain(label);
        }
      }
    }
  });

  it("renders the exact selected program dossier with a contextual return", async () => {
    const program = demoLeaguePrograms[1]!;
    const markup = await renderResolvedMarkup(
      <App
        initialPreviewState={{
          ...createInitialPreviewState(),
          programDetailProgramId: program.id,
          programDetailReturnRoute: "rankings",
          route: "program-detail"
        }}
      />
    );

    expect(markup).toContain(`data-program-id="${program.id}"`);
    expect(markup).toContain(">Lakehurst Tech</h1>");
    expect(markup).toContain("Back to Rankings");
    expect(markup).not.toContain(">North Harbor</h1>");
  });

  it("answers the weekly opponent, attention, change, status, and advance questions", () => {
    const state = createInitialPreviewState();
    const markup = renderToStaticMarkup(
      <WeekDashboardView dispatch={vi.fn()} state={state} />
    );

    expect(markup).toContain("At #18 Lakehurst Tech");
    expect(markup).toContain("Weekly checklist");
    expect(markup).toContain("2 required");
    expect(markup).toContain("Program pulse");
    expect(markup).toContain("Team results &amp; schedule");
    expect(markup).toContain("Recruiting updates");
    expect(markup).toContain("Around the association");
    expect(markup).toContain("National movement");
    expect(markup).toContain("Top performers");
    expect(markup).toContain("Advance is blocked");
    expect(markup).toContain("Build a program, one decision at a time");
    expect(markup).toContain("No saved appointment · journey preview");
    expect(markup).toContain("Explore season preview");
    expect(markup).toContain("Preview the season flow");
  });

  it("presents completed Home games as direct box-score actions", () => {
    const dashboard: WeekDashboard = {
      summary: demoLeagueSnapshot.summary,
      program: demoLeaguePrograms[0]!,
      wins: 1,
      losses: 0,
      conferenceWins: 0,
      conferenceLosses: 0,
      rank: 1,
      recentGames: [
        {
          day: 160,
          gameId: "game-home-final",
          opponentName: demoLeaguePrograms[1]!.displayName,
          opponentProgramId: demoLeaguePrograms[1]!.id,
          opponentScore: 45,
          status: "final",
          teamScore: 65,
          venue: "home"
        }
      ],
      upcomingGames: []
    };
    const markup = renderToStaticMarkup(
      <WeekDashboardView
        dashboard={dashboard}
        dispatch={vi.fn()}
        onOpenResult={vi.fn()}
        state={createInitialPreviewState()}
      />
    );

    expect(markup).toContain("Team results &amp; schedule");
    expect(markup).toContain("Full team schedule");
    expect(
      markup.match(/aria-label="Open W 65–45 versus [^"]+ box score"/g)
    ).toHaveLength(1);
    expect(markup).toContain("Final · Open box score");
  });

  it("shows the pending bracket game without the archive cursor on Home", () => {
    const nextGame = {
      day: 300,
      gameId: "game-bracket",
      opponentName: "Oak Ridge",
      opponentProgramId: demoLeaguePrograms[1]!.id,
      status: "scheduled",
      venue: "neutral"
    } as const;
    const dashboard: WeekDashboard = {
      summary: {
        ...demoLeagueSnapshot.summary,
        day: 364,
        phase: "seasonArchive"
      },
      program: demoLeaguePrograms[0]!,
      wins: 14,
      losses: 17,
      conferenceWins: 7,
      conferenceLosses: 11,
      recentGames: [],
      upcomingGames: [nextGame],
      nextGame
    };
    const markup = renderToStaticMarkup(
      <WeekDashboardView
        dashboard={dashboard}
        dispatch={vi.fn()}
        onChooseGame={vi.fn()}
        state={createInitialPreviewState()}
      />
    );
    expect(markup).toContain("Postseason");
    expect(markup).toContain(
      'aria-label="Open game preview · Oak Ridge · Day 300"'
    );
    expect(markup).not.toMatch(/day 364|season archive/i);
  });

  it("makes every scheduled Home timeline game an exact preview action", () => {
    const dashboard: WeekDashboard = {
      summary: demoLeagueSnapshot.summary,
      program: demoLeaguePrograms[0]!,
      wins: 1,
      losses: 0,
      conferenceWins: 0,
      conferenceLosses: 0,
      rank: 1,
      recentGames: [],
      upcomingGames: [
        {
          day: 165,
          gameId: "game-next",
          opponentName: "Stone Falls",
          opponentProgramId: demoLeaguePrograms[1]!.id,
          status: "scheduled",
          venue: "away"
        },
        {
          day: 170,
          gameId: "game-later",
          opponentName: "Silver Bay",
          opponentProgramId: demoLeaguePrograms[2]!.id,
          status: "scheduled",
          venue: "home"
        }
      ],
      nextGame: {
        day: 165,
        gameId: "game-next",
        opponentName: "Stone Falls",
        opponentProgramId: demoLeaguePrograms[1]!.id,
        status: "scheduled",
        venue: "away"
      }
    };
    const markup = renderToStaticMarkup(
      <WeekDashboardView
        dashboard={dashboard}
        dispatch={vi.fn()}
        onChooseGame={vi.fn()}
        state={createInitialPreviewState()}
      />
    );

    expect(markup).toContain(
      'aria-label="Open Day 165 Stone Falls game preview"'
    );
    expect(markup).toContain(
      'aria-label="Open Day 170 Silver Bay game preview"'
    );
    expect(
      markup.match(/aria-label="Open Day 165 Stone Falls game preview"/g)
    ).toHaveLength(1);
    expect(markup).toContain("Open game preview · Stone Falls · Day 165");
    expect(markup).toMatch(/aria-current="date"[^>]*><span>Day 165<\/span>/);
  });

  it("never substitutes nextGame for an explicit selected matchup", () => {
    const dashboard: WeekDashboard = {
      summary: demoLeagueSnapshot.summary,
      program: demoLeaguePrograms[0]!,
      wins: 1,
      losses: 0,
      conferenceWins: 0,
      conferenceLosses: 0,
      rank: 1,
      recentGames: [],
      upcomingGames: [
        {
          day: 165,
          gameId: "game-due",
          opponentName: "Stone Falls",
          opponentProgramId: demoLeaguePrograms[1]!.id,
          status: "scheduled",
          venue: "away"
        },
        {
          day: 170,
          gameId: "game-later",
          opponentName: "Silver Bay",
          opponentProgramId: demoLeaguePrograms[2]!.id,
          status: "scheduled",
          venue: "home"
        }
      ],
      nextGame: {
        day: 165,
        gameId: "game-due",
        opponentName: "Stone Falls",
        opponentProgramId: demoLeaguePrograms[1]!.id,
        status: "scheduled",
        venue: "away"
      },
      advanceBlockedByGameId: "game-due"
    };

    expect(resolveLiveGameLaunch(dashboard, "game-due")).toMatchObject({
      previewGame: { gameId: "game-due" },
      playableGameId: "game-due",
      blockReason: undefined
    });
    expect(resolveLiveGameLaunch(dashboard, "game-later")).toMatchObject({
      previewGame: { gameId: "game-later" },
      playableGameId: undefined,
      blockReason:
        "Silver Bay is not the matchup at tipoff. Open Stone Falls from Home or Schedule to play the game currently due."
    });
    expect(resolveLiveGameLaunch(dashboard, "game-removed")).toEqual({
      previewGame: undefined,
      playableGameId: undefined,
      blockReason:
        "The selected matchup is no longer on the current schedule. Return to Home or Schedule and choose a current game."
    });
    expect(
      resolveLiveGameLaunch(
        { ...dashboard, advanceBlockedByGameId: undefined },
        "game-later"
      )
    ).toMatchObject({
      previewGame: { gameId: "game-later" },
      playableGameId: undefined,
      blockReason:
        "Silver Bay is scheduled for day 170. Advance the calendar to day 170 before starting this game."
    });
    expect(resolveLiveGameLaunch(undefined, undefined)).toEqual({
      previewGame: undefined,
      playableGameId: undefined,
      blockReason:
        "No scheduled matchup is selected. Return to Home or Schedule and choose a game."
    });
  });

  it("keeps Gamecast actions in the game workspace instead of duplicating them in the page header", () => {
    const markup = renderToStaticMarkup(
      <App
        initialPreviewState={{
          ...createInitialPreviewState(),
          route: "live-game"
        }}
      />
    );

    expect(markup).toContain("Start Live coach · desktop required");
    expect(markup).not.toContain("Open schedule demo");
    expect(markup).not.toContain("Back to game plan");
  });

  it("renders a roster comparison ledger with read-only minutes and an intentional profile entry", () => {
    const state = {
      ...createInitialPreviewState(),
      route: "my-team" as const,
      selectedPlayerId: "tariq-benton"
    };
    const markup = renderToStaticMarkup(
      <MyTeamView dispatch={vi.fn()} state={state} />
    );

    expect(markup).toContain("data-my-team-view");
    expect(markup).toContain('<table aria-labelledby="roster-ledger-title"');
    expect(markup).toContain("Personnel ledger");
    expect(markup).toContain("Depth role");
    expect(markup).toContain("Availability");
    expect(markup).toContain("Minutes");
    expect(markup).toContain("player-identity--row");
    expect(markup).not.toContain("player-identity--profile");
    expect(markup).not.toContain('type="range"');
    expect(markup).toContain('aria-label="Marcus Cole, 34 assigned minutes"');
    expect(markup).not.toContain('type="number"');
    expect(markup).toContain("200");
    expect(markup).toContain("Tariq Benton");
    expect(markup).not.toContain("Rotation command center");
    expect(markup).not.toContain("team-command-header");
    expect(markup).toContain("200/200");
    expect(markup).not.toContain("NIL estimate");
    expect(markup).not.toContain("Close profile");
    expect(markup).toContain('aria-controls="player-detail-drawer"');
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).not.toContain('id="player-detail-drawer"');
    expect(markup).toContain("Open Rotation editor");
    expect(markup).toContain("Eli Kline");
    expect(markup).toContain("Darius Morris");
    expect(markup).toContain("Caleb Shaw");

    const backupMarkup = renderToStaticMarkup(
      <MyTeamView
        dispatch={vi.fn()}
        state={{
          ...state,
          rotationMinutes: {
            ...state.rotationMinutes,
            "marcus-cole": "40",
            "jalen-okafor": "40",
            "andres-reyes": "29",
            "darius-morris": "0"
          }
        }}
      />
    );
    expect(backupMarkup).toContain("Darius Morris");
    expect(backupMarkup).toContain(
      'aria-label="Darius Morris, 0 assigned minutes"'
    );
    expect(backupMarkup).not.toContain('type="range"');
  });

  it("does not open a player profile solely from the stored roster selection", () => {
    const state = {
      ...createInitialPreviewState(),
      route: "my-team" as const
    };
    const starterMarkup = renderToStaticMarkup(
      <MyTeamView
        dispatch={vi.fn()}
        state={{ ...state, selectedPlayerId: "andres-reyes" }}
      />
    );
    const sixthManMarkup = renderToStaticMarkup(
      <MyTeamView
        dispatch={vi.fn()}
        state={{ ...state, selectedPlayerId: "eli-kline" }}
      />
    );

    expect(starterMarkup).not.toContain('id="player-detail-drawer"');
    expect(sixthManMarkup).not.toContain('id="player-detail-drawer"');
    expect(starterMarkup).toContain('aria-expanded="false"');
    expect(sixthManMarkup).toContain('aria-expanded="false"');
  });

  it("loads the production recruiting route while preserving the live-game empty state", () => {
    const recruiting = renderToStaticMarkup(<RecruitingSkeletonView />);
    const liveGame = renderToStaticMarkup(<LiveGameSkeletonView />);

    expect(recruiting).toContain("Loading recruiting");
    expect(recruiting).toContain("recruiting board");
    expect(recruiting).not.toContain("Skeleton only");
    expect(liveGame).toContain("Recent possessions");
    expect(liveGame).toContain("Possession view");
    expect(liveGame).toContain("Choose your game-day seat");
    expect(liveGame).toContain("Choose your game experience");
    expect(liveGame).toContain("Instant");
    expect(liveGame).toContain("Watch");
    expect(liveGame).toContain("Live coach");
    expect(liveGame).toContain("Interactive preview · not saved");
    expect(liveGame).toContain("Start Live coach · desktop required");
    expect(liveGame).toContain("No game is running");
    expect(liveGame).toContain("disabled");
  });

  it("renders a selectable, demo-safe game experience preview", () => {
    const markup = renderToStaticMarkup(
      <LiveGameSkeletonView
        onModeChange={vi.fn()}
        runtime={{
          status: "demo",
          mode: "instant",
          events: [],
          message: "Renderer-only demo fallback."
        }}
      />
    );

    expect(markup).toContain('data-mode="instant"');
    expect(markup).toContain('checked=""');
    expect(markup).toContain("Start Instant · desktop required");
    expect(markup).toContain("Final score immediately");
    expect(markup).toContain("Interactive preview · not saved");
  });

  it("renders destinations with missing saved data as honest paused workspaces", () => {
    const markup = renderToStaticMarkup(
      <PreviewPlaceholderView route="facilities" />
    );

    expect(markup).toContain("Facilities");
    expect(markup).toContain("Workspace paused");
    expect(markup).toContain("Saved data unavailable");
    expect(markup).toContain("Next step");
    expect(markup).toContain("Facilities shows each building");
    expect(markup).toContain("did not load");
    expect(markup).not.toContain("Action unavailable · preview");
    expect(markup).not.toContain("commands are not yet exposed");
    expect(markup).not.toContain("<button");
  });

  it("never describes implemented strategy, staff, facilities, or statistics workspaces as absent", () => {
    for (const route of [
      "game-plan",
      "schemes",
      "staff",
      "facilities",
      "statistics"
    ] as const) {
      const markup = renderToStaticMarkup(
        <InformationalRouteView route={route} />
      );

      expect(markup).toContain("Workspace paused");
      expect(markup).toContain("What this page can show");
      expect(markup).toContain("did not load");
      expect(markup).not.toContain("are not exposed");
      expect(markup).not.toContain("are not yet exposed");
      expect(markup).not.toContain("This domain does not yet expose");
    }
  });

  it("makes the universe setup preview status and disabled persistence explicit", () => {
    const state = createInitialPreviewState();
    const markup = renderToStaticMarkup(
      <NewDynastyView dispatch={vi.fn()} state={state} />
    );

    expect(markup).toContain("365");
    expect(markup).toContain("32");
    expect(markup).toContain("2026–27 Division I");
    expect(markup).toContain("76");
    expect(markup).toContain("Career setup");
    expect(markup).toContain("Program director");
    expect(markup).toContain("Head coach");
    expect(markup).toContain("Your save follows the program");
    expect(markup).toContain("Coach changes do not end your control");
    expect(markup).toContain(
      "Your control stays with the program through staff changes."
    );
    expect(markup).toContain("Create dynasty");
    expect(markup).toContain("disabled");
    expect(markup).toContain("Reusing the seed recreates the same world");
  });

  it("renders a semantic program table and program row count", () => {
    const state = {
      ...createInitialPreviewState(),
      route: "programs" as const
    };
    const markup = renderToStaticMarkup(
      <ProgramsView dispatch={vi.fn()} state={state} />
    );

    expect(markup).toContain("<table");
    expect(markup).toContain("<caption");
    expect(markup).toContain("North Harbor");
    expect(markup).toContain("8 program rows");
    expect(markup).toContain("Program details become available");
  });

  it("renders roster selection and the selected player profile together", () => {
    const state = {
      ...createInitialPreviewState(),
      route: "roster" as const,
      selectedPlayerId: "tariq-benton"
    };
    const markup = renderToStaticMarkup(
      <RosterView dispatch={vi.fn()} state={state} />
    );

    expect(markup).toContain("Player ledger");
    expect(markup).toContain("Selected player profile");
    expect(markup).toContain("Tariq Benton");
    expect(markup).toContain("player-identity--row");
    expect(markup).toContain("player-identity--profile");
    expect(markup).toContain("Contact limit · 28 min");
    expect(markup).toContain("Preview profile values are examples");
  });

  it("renders grouped rotation sliders with a selected-player inspector", () => {
    const state = {
      ...createInitialPreviewState(),
      route: "rotation" as const,
      selectedPlayerId: "tariq-benton"
    };
    const markup = renderToStaticMarkup(
      <RotationView dispatch={vi.fn()} state={state} />
    );

    expect(markup).toContain("data-rotation-view");
    expect(markup).not.toContain("<table");
    expect(markup).not.toContain("table-scroll");
    expect(markup).not.toContain('type="number"');
    expect(markup.match(/type="range"/g)).toHaveLength(8);
    expect(markup).toContain("200");
    expect(markup).toContain("Starting Five");
    expect(markup).toContain(">Bench<");
    expect(markup).toContain(">Backups<");
    expect(markup).toContain("Unavailable / Development");
    expect(markup).toContain("Minutes for Marcus Cole");
    expect(markup).not.toContain("Minutes for Luca Wynn");
    expect(markup).not.toContain("Rotation builder");
    expect(markup).not.toContain("team-command-header");
    expect(markup).toContain("Tariq Benton");
    expect(markup.match(/player-identity__status/g)).toHaveLength(1);
    expect(markup).toContain('aria-current="true"');
    expect(markup).not.toContain("aria-pressed");
    expect(markup).toContain("Preview only · changes are not saved");
  });

  it("routes the production rotations destination through the dedicated save workspace", async () => {
    const markup = await renderResolvedMarkup(
      <App
        initialPreviewState={{
          ...createInitialPreviewState(),
          route: "rotation"
        }}
      />
    );

    expect(markup).not.toContain("Reset preview");
    expect(markup).not.toContain("Save unavailable");
    expect(markup).not.toContain('class="possession-ribbon');
    expect(markup).not.toContain('data-my-team-view="true"');
    expect(markup).toContain("data-rotation-management-workspace");
    expect(markup).toContain('aria-label="Rotation views"');
    expect(markup).toContain("Team minutes");
    expect(markup).toContain("Position coverage");
    expect(markup).toContain("Save rotation");
  });
});

it("only requests an optional financial ledger for consumers of the shared economy view", () => {
  for (const route of [
    "schedule",
    "live-game",
    "history",
    "statistics"
  ] as const)
    expect(routeNeedsEconomy(route)).toBe(false);
  for (const route of [
    "staff",
    "facilities",
    "program-overview",
    "week-dashboard",
    "inbox-news"
  ] as const)
    expect(routeNeedsEconomy(route)).toBe(true);
});

it("defers non-home workspace slices until a consuming route is active on phones", () => {
  expect(routeNeedsRoster("week-dashboard")).toBe(true);
  expect(routeNeedsRoster("my-team")).toBe(true);
  expect(routeNeedsRoster("rotation")).toBe(true);
  expect(routeNeedsPostseasonHistory("week-dashboard")).toBe(false);
  expect(routeNeedsPostseasonHistory("history")).toBe(true);
  expect(routeNeedsProgramOperations("week-dashboard", true)).toBe(false);
  expect(routeNeedsProgramOperations("live-game", true)).toBe(false);
  expect(routeNeedsProgramOperations("staff", true)).toBe(true);
  expect(routeNeedsProgramOperations("week-dashboard", false)).toBe(true);
  expect(routeNeedsPlayerStatistics("week-dashboard")).toBe(false);
  expect(routeNeedsPlayerStatistics("my-team")).toBe(true);
  expect(routeNeedsPlayerStatistics("statistics")).toBe(true);
  expect(routeNeedsLeagueMemory("week-dashboard")).toBe(false);
  expect(routeNeedsLeagueMemory("scores")).toBe(true);
  expect(routeNeedsPrograms("week-dashboard")).toBe(true);
  expect(routeNeedsLeague("standings")).toBe(true);
});
