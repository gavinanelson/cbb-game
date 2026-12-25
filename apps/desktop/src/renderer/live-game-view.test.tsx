import {
  PhoneGameStats,
  PlayerGameDetail,
  sortedPlayers,
  filterShots
} from "./phone-game-stats.js";
import { renderToStaticMarkup } from "react-dom/server";
import { FinalScore } from "./phone-recap.js";
import { describe, expect, it } from "vitest";

import {
  beginGameAnalyticsRequest,
  groupPossessions,
  possessionOutcome,
  formatGameEventDescription,
  completedLiveGameRecapState,
  LiveGameSkeletonView,
  liveGameCommandState,
  liveGameFlowStep,
  resolveLiveGameReturnRoute,
  type LiveGameRuntimeState
} from "./live-game-view.js";

const players = Array.from({ length: 14 }, (_, index) => ({
  playerId: `player-${index}`,
  programId: index < 7 ? "home-program" : "away-program",
  displayName: `Player ${index + 1}`,
  jerseyNumber: String(index + 1).padStart(2, "0"),
  fatigue: 20 + index,
  personalFouls: index % 4,
  onFloor: index < 5 || (index >= 7 && index < 12)
}));

const activeRuntime = {
  status: "active",
  mode: "liveCoach",
  events: [
    {
      sequence: 1,
      period: 2,
      gameClockSeconds: 698,
      kind: "shot",
      description: "Player 8 makes a pull-up jumper.",
      teamId: "away-program",
      playerId: "player-7",
      points: 2,
      made: true,
      xTenths: 120,
      yTenths: 210
    }
  ],
  session: {
    sessionId: "session-1",
    mode: "liveCoach",
    status: "awaitingCommand",
    snapshotDigest: "a".repeat(64),
    revealedEventCount: 1,
    checkpoint: { kind: "afterPossession", possessionId: 52 },
    game: {
      gameId: "game-1",
      seasonId: "season-2026",
      seasonYear: 2026,
      day: 48,
      arenaName: "Home Arena",
      home: {
        id: "home-program",
        displayName: "Home University",
        shortName: "Home",
        locationName: "Home",
        nickname: "Owls",
        primaryColor: "#111111",
        secondaryColor: "#eeeeee",
        conferenceId: "conference-1",
        conferenceName: "Conference",
        arenaId: "arena-1",
        arenaName: "Home Arena",
        arenaLocation: "Home",
        arenaCapacity: 9000,
        rosterCount: 7,
        prestige: 70
      },
      away: {
        id: "away-program",
        displayName: "Away University",
        shortName: "Away",
        locationName: "Away",
        nickname: "Foxes",
        primaryColor: "#222222",
        secondaryColor: "#dddddd",
        conferenceId: "conference-1",
        conferenceName: "Conference",
        arenaId: "arena-2",
        arenaName: "Away Arena",
        arenaLocation: "Away",
        arenaCapacity: 8000,
        rosterCount: 7,
        prestige: 68
      }
    },
    controlledProgramId: "away-program",
    period: 2,
    gameClockSeconds: 698,
    shotClockSeconds: 24,
    possessionTeamId: "home-program",
    home: {
      programId: "home-program",
      points: 39,
      possessions: 51,
      currentPeriodFouls: 4,
      lineup: players.slice(0, 5).map((player) => player.playerId),
      strategy: {
        pace: "balanced",
        offense: "motion",
        defense: "standardMan",
        threePointEmphasis: 52,
        rimPressure: 58,
        defensivePressure: 46
      }
    },
    away: {
      programId: "away-program",
      points: 42,
      possessions: 52,
      currentPeriodFouls: 5,
      lineup: players.slice(7, 12).map((player) => player.playerId),
      strategy: {
        pace: "balanced",
        offense: "motion",
        defense: "standardMan",
        threePointEmphasis: 52,
        rimPressure: 58,
        defensivePressure: 46
      }
    },
    players,
    commandCount: 0,
    persisted: false
  },
  message: "Checkpoint reached. Live coach tactics are available."
} as unknown as LiveGameRuntimeState;

const finalBoxScore = (programId: string) =>
  players
    .filter((player) => player.programId === programId)
    .map((player, index) => ({
      playerId: player.playerId,
      displayName: player.displayName,
      minutesSeconds: 1200,
      points: 18 - index,
      fieldGoalsMade: 6,
      fieldGoalsAttempted: 11,
      threePointersMade: 2,
      threePointersAttempted: 5,
      freeThrowsMade: 4,
      freeThrowsAttempted: 5,
      offensiveRebounds: 1,
      defensiveRebounds: 3,
      assists: 4,
      steals: 1,
      blocks: 0,
      turnovers: 2,
      personalFouls: 2,
      finalFatigue: 68,
      effectiveFieldGoalPermille: 545,
      trueShootingPermille: 578,
      assistTurnoverRatioMilli: 2000,
      plusMinus: programId === "away-program" ? 7 : -7
    }));

const completedRuntime = {
  status: "complete",
  mode: "liveCoach",
  events: [],
  analytics: {
    game: activeRuntime.session!.game,
    gameDigest: "a".repeat(64),
    packageDigest: "b".repeat(64),
    overtimePeriods: 0,
    home: {
      programId: "home-program",
      points: 69,
      possessions: 68,
      teamFouls: [8, 9],
      offensiveRatingMilli: 101470,
      defensiveRatingMilli: 111760,
      netRatingMilli: -10290,
      effectiveFieldGoalPermille: 492,
      trueShootingPermille: 531,
      turnoverRatePermille: 162,
      offensiveReboundRatePermille: 278,
      freeThrowRatePermille: 265,
      assistRatePermille: 574,
      players: finalBoxScore("home-program")
    },
    away: {
      programId: "away-program",
      points: 76,
      possessions: 68,
      teamFouls: [7, 8],
      offensiveRatingMilli: 111760,
      defensiveRatingMilli: 101470,
      netRatingMilli: 10290,
      effectiveFieldGoalPermille: 548,
      trueShootingPermille: 586,
      turnoverRatePermille: 132,
      offensiveReboundRatePermille: 314,
      freeThrowRatePermille: 294,
      assistRatePermille: 618,
      players: finalBoxScore("away-program")
    },
    shotChart: [],
    lineupStatistics: [],
    playByPlay: [
      {
        eventSequence: 196,
        period: 2,
        gameClockSeconds: 0,
        description: "Away closes out a 76–69 road win."
      }
    ],
    playByPlayOffset: 0,
    playByPlayTotal: 1,
    recap: {
      winnerId: "away-program",
      homeScore: 69,
      awayScore: 76,
      overtimePeriods: 0,
      leadChanges: 9,
      largestHomeLead: 8,
      largestAwayLead: 11,
      topScorerId: "player-7",
      topScorerName: "Player 8",
      topScorerPoints: 18
    },
    persistedSeasonRevision: 4
  },
  message: "Game result saved and persisted."
} as unknown as LiveGameRuntimeState;

describe("Live game player identity", () => {
  it("maps authoritative runtime state onto the pregame, live, and recap flow", () => {
    expect(
      liveGameFlowStep({
        status: "idle",
        mode: "liveCoach",
        events: [],
        message: "Game is ready."
      })
    ).toBe("pregame");
    expect(liveGameFlowStep(activeRuntime)).toBe("live");
    expect(
      liveGameFlowStep({
        ...activeRuntime,
        analytics: {} as LiveGameRuntimeState["analytics"]
      })
    ).toBe("recap");
  });

  it("clears stale game state before loading an exact recap", () => {
    const pending = beginGameAnalyticsRequest(completedRuntime, {
      gameId: "different-final",
      seasonId: "season-2026",
      returnRoute: "inbox-news"
    });

    expect(pending.status).toBe("busy");
    expect(pending.analytics).toBeUndefined();
    expect(pending.session).toBeUndefined();
    expect(pending.events).toEqual([]);
    expect(pending.analyticsRequest).toEqual({
      gameId: "different-final",
      seasonId: "season-2026",
      returnRoute: "inbox-news"
    });
  });

  it("uses the shared row identity for the preview lineup", () => {
    const markup = renderToStaticMarkup(<LiveGameSkeletonView />);

    expect(markup).toContain("on-floor-portraits");
    expect(markup).toContain("player-identity--row");
    expect(markup).toContain("Marcus Cole");
    expect(markup).toContain("character-avatar--row");
    expect(markup).toContain("controls appear after tipoff");
    expect(markup).not.toContain("<button disabled");
  });

  it("keeps the three real mode hooks and exposes the selected experience", () => {
    const markup = renderToStaticMarkup(
      <LiveGameSkeletonView
        dueGameId="game-1"
        onModeChange={() => undefined}
        onStart={async () => undefined}
        runtime={{
          status: "idle",
          mode: "liveCoach",
          events: [],
          message: "Game is ready."
        }}
      />
    );

    expect(markup.match(/data-mode=/g)).toHaveLength(3);
    expect(markup).toContain('data-mode="instant"');
    expect(markup).toContain('data-mode="watch"');
    expect(markup).toContain('data-mode="liveCoach"');
    expect(markup.match(/data-selected="true"/g)).toHaveLength(1);
    expect(markup).toContain('value="liveCoach"');
    expect(markup).toContain("Interactive checkpoints");
    expect(markup).toMatch(
      /<button[^>]*data-game-id="game-1"[^>]*>Start Live coach<\/button>/
    );
  });

  it("keeps the selected mode and offers a way back when a matchup is removed", () => {
    const markup = renderToStaticMarkup(
      <LiveGameSkeletonView
        launchBlockReason="The selected matchup is no longer on the current schedule."
        onClose={async () => undefined}
        onStart={async () => undefined}
        returnRoute="schedule"
        runtime={{ status: "idle", mode: "watch", events: [], message: "" }}
      />
    );
    expect(markup).toMatch(
      /<button[^>]*aria-describedby="live-game-launch-block-reason"[^>]*disabled=""[^>]*>Start Watch<\/button><p[^>]*id="live-game-launch-block-reason">The selected matchup/
    );
    expect(markup).toContain("Return to Schedule");
    expect(markup).not.toMatch(/advance|ready for tipoff/i);
  });

  it("offers a confirmed simulation path for a future game without exposing a premature start", () => {
    const preview = renderToStaticMarkup(
      <LiveGameSkeletonView
        onSimToGame={() => {}}
        previewGame={{
          day: 55,
          gameId: "rematch",
          opponentName: "Coastal State",
          opponentProgramId: "coastal",
          status: "scheduled",
          venue: "home"
        }}
        runtime={{
          status: "idle",
          mode: "watch",
          events: [],
          message: "Preview selected."
        }}
      />
    );
    expect(preview).toContain("Sim to this game");
    expect(preview).not.toContain("Start Watch");
  });

  it("gives an upcoming-game preview an explicit return to its source page", () => {
    const markup = renderToStaticMarkup(
      <LiveGameSkeletonView
        launchBlockReason="Coastal State is scheduled for day 55. Advance the calendar to day 55 before starting this game."
        onClose={async () => undefined}
        previewGame={{
          day: 55,
          gameId: "future-game",
          opponentName: "Coastal State",
          opponentProgramId: "coastal-state",
          status: "scheduled",
          venue: "away"
        }}
        returnRoute="scores"
        runtime={{
          status: "idle",
          mode: "liveCoach",
          events: [],
          message: "Preview selected from Scores."
        }}
      />
    );

    expect(markup).toContain("Return to Scores");
    expect(markup).toMatch(
      /<button[^>]*disabled=""[^>]*>Start Live coach<\/button>/
    );
    expect(markup).not.toContain("Advance calendar to play");
    expect(markup).toContain(
      'aria-describedby="live-game-launch-block-reason"'
    );
    expect(markup).toContain(
      "Coastal State is scheduled for day 55. Advance the calendar to day 55 before starting this game."
    );
    expect(resolveLiveGameReturnRoute("history")).toBe("history");
    expect(
      resolveLiveGameReturnRoute("scores", {
        gameId: "archived-final",
        seasonId: "season-2025",
        returnRoute: "history"
      })
    ).toBe("history");
  });

  it("never exposes an enabled connected Start control without a handler", () => {
    const markup = renderToStaticMarkup(
      <LiveGameSkeletonView
        dueGameId="future-game"
        previewGame={{
          day: 55,
          gameId: "future-game",
          opponentName: "Coastal State",
          opponentProgramId: "coastal-state",
          status: "scheduled",
          venue: "away"
        }}
        runtime={{
          status: "idle",
          mode: "watch",
          events: [],
          message: "Ready for tipoff."
        }}
      />
    );

    expect(markup).toContain(
      'aria-describedby="live-game-launch-block-reason"'
    );
    expect(markup).toContain(
      "Starting this game is unavailable because no playable dynasty command is connected."
    );
    expect(markup).toMatch(
      /<button[^>]*disabled=""[^>]*>Start Watch<\/button>/
    );
  });

  it("renders controlled-team context and a real checkpoint control deck", () => {
    const markup = renderToStaticMarkup(
      <LiveGameSkeletonView
        coach={{
          gameManagement: 86,
          identityKey: "coach-1",
          preferredStyle: "fast:balanced:three-two-zone"
        }}
        runtime={activeRuntime}
      />
    );

    expect(markup).toContain('data-game-state="awaitingCommand"');
    expect(markup).toContain(
      'class="game-scoreboard" data-game-id="game-1" data-game-state="awaitingCommand"'
    );
    expect(markup.match(/game-scoreboard__team/g)).toHaveLength(2);
    expect(markup.match(/game-scoreboard__team is-controlled/g)).toHaveLength(
      1
    );
    expect(markup).toContain("Away · Your team");
    expect(markup).toContain("Current controlled-team strategy");
    expect(markup).toContain("Standard Man");
    expect(markup).toContain("Checkpoint open");
    expect(markup).toContain("live-game-control-primary");
    expect(markup).toContain("Next checkpoint");
    expect(markup).toContain("preview-court--half");
    expect(markup).toContain("Normalized attacking half court");
    expect(markup).toContain("Filled = make · × = miss");
    expect(markup).toContain('viewBox="0 0 500 470"');
    expect(markup).toContain('d="M 30 80 A 221.5 221.5 0 0 0 470 80"');
    expect(markup).toContain('data-flow-step="live"');
    expect(markup).toContain('aria-current="step"');
    expect(markup).toContain("Home possession");
    expect(markup).toContain("live-game-lineup-groups");
    expect(markup.match(/class="on-floor-list"/g)).toHaveLength(2);
    expect(markup).toContain("Head coach");
    expect(markup).toContain("Game management 86");
    expect(markup).toContain("Balanced tempo · Standard Man");
    expect(markup).not.toContain("fast:balanced:three-two-zone");
    expect(markup).toContain('aria-current="true"');
    expect(markup).toContain("Latest");
  });

  it("keeps Watch controls mode-specific and exposes exact session witnesses", () => {
    const watchRuntime = {
      ...activeRuntime,
      mode: "watch",
      session: {
        ...activeRuntime.session!,
        mode: "watch",
        status: "ready",
        checkpoint: undefined
      }
    } as unknown as LiveGameRuntimeState;
    const markup = renderToStaticMarkup(
      <LiveGameSkeletonView
        finishRequestCount={0}
        onAdvance={async () => undefined}
        onFinish={async () => undefined}
        runtime={watchRuntime}
        sessionGameIdWitness="game-1"
        startRequestCount={1}
        storedGameDestinationWitness="preview:season-2026:game-1"
      />
    );

    expect(markup).toContain("Reveal next segment");
    expect(markup).toContain("Sim to final");
    expect(markup).not.toMatch(
      /Substitute|Defensive coverage|Tempo|Next checkpoint/
    );
    expect(markup).toContain('data-start-request-count="1"');
    expect(markup).toContain('data-finish-request-count="0"');
    expect(markup).toContain('data-session-game-id="game-1"');
    expect(markup).toContain('data-session-id="session-1"');
    expect(markup).toContain(`data-snapshot-digest="${"a".repeat(64)}"`);
    expect(markup).toContain('data-command-count="0"');
    expect(markup).toContain('data-revealed-event-count="1"');
    expect(markup).toContain(
      'data-stored-game-destination="preview:season-2026:game-1"'
    );
  });

  it("keeps team identity and drops possession when a final is reopened", () => {
    const finished = renderToStaticMarkup(
      <LiveGameSkeletonView
        runtime={{
          ...completedRuntime,
          session: {
            ...activeRuntime.session!,
            status: "complete",
            possessionTeamId: "home-program"
          }
        }}
      />
    );
    const reopened = renderToStaticMarkup(
      <LiveGameSkeletonView
        activeProgramId="away-program"
        runtime={completedRuntime}
      />
    );
    for (const markup of [finished, reopened]) {
      expect(markup).toContain("Away · Your team");
      expect(markup).not.toContain('data-possession="true"');
      expect(markup).not.toContain(" has possession");
    }
  });

  it("never calls an unpersisted simulated final an official saved result", () => {
    const simulatedInstant = {
      ...activeRuntime,
      status: "complete",
      mode: "instant",
      session: {
        ...activeRuntime.session!,
        mode: "instant",
        status: "complete",
        checkpoint: undefined,
        persisted: false
      },
      message: "Final saved to schedule and persisted."
    } as unknown as LiveGameRuntimeState;
    const markup = renderToStaticMarkup(
      <LiveGameSkeletonView
        onFinish={async () => undefined}
        runtime={simulatedInstant}
      />
    );

    expect(markup).toContain("Simulation complete");
    expect(markup).toContain("Final ready to save");
    expect(markup).toContain("Retry save final");
    expect(markup).toContain('data-game-final="true"');
    expect(markup).toContain('data-game-complete="false"');
    expect(markup).not.toContain("Official result");
    expect(markup).not.toContain("Final saved to schedule");
    expect(markup).toContain(
      "Simulation complete. The final still needs to be saved to the authoritative schedule."
    );
    expect(liveGameCommandState(simulatedInstant)).toBe("neutral");
  });

  it("binds Live Coach tactic controls to the exact visible snapshot", () => {
    const markup = renderToStaticMarkup(
      <LiveGameSkeletonView
        onChangeCoverage={async () => undefined}
        onChangeTempo={async () => undefined}
        onSubstitute={async () => undefined}
        runtime={activeRuntime}
      />
    );

    expect(
      markup.match(/data-session-id="session-1"/g)?.length
    ).toBeGreaterThan(1);
    expect(
      markup.match(
        new RegExp(`data-expected-snapshot-digest="${"a".repeat(64)}"`, "g")
      )?.length
    ).toBeGreaterThan(0);
    expect(markup).toMatch(/<button[^>]*>Sub [^<]+ for [^<]+<\/button>/);
    expect(markup).toMatch(
      /<select[^>]*aria-label="Defensive coverage"(?![^>]*disabled)/
    );
    expect(markup).toMatch(/<select[^>]*aria-label="Tempo"(?![^>]*disabled)/);
    expect(markup).toContain('value="standardMan"');
    expect(markup).toContain('value="fast"');
    expect(markup).not.toContain("watch-coaching-controls-reason");
    expect(markup).toContain("Checkpoint open");
  });

  it("disables every live mutation while the single-flight owner is busy", () => {
    const markup = renderToStaticMarkup(
      <LiveGameSkeletonView
        onAdvance={async () => undefined}
        onChangeCoverage={async () => undefined}
        onChangeTempo={async () => undefined}
        onFinish={async () => undefined}
        onSubstitute={async () => undefined}
        runtime={{
          ...activeRuntime,
          status: "busy",
          message: "Applying tempo at the declared checkpoint…"
        }}
      />
    );

    expect(markup).toContain('aria-busy="true"');
    expect(markup).toContain("Applying choice");
    expect(markup).toMatch(
      /<select[^>]*aria-label="Defensive coverage"[^>]*disabled=""/
    );
    expect(markup).toMatch(/<select[^>]*aria-label="Tempo"[^>]*disabled=""/);
    for (const label of ["Next checkpoint", "Sim to final", "Cancel session"]) {
      expect(markup).toMatch(
        new RegExp(`<button[^>]*disabled=""[^>]*>${label}</button>`)
      );
    }
    expect(markup).toMatch(
      /<button[^>]*disabled=""[^>]*>Sub [^<]+ for [^<]+<\/button>/
    );
  });

  it("translates simulation identifiers into coach-facing play text", () => {
    const markup = renderToStaticMarkup(
      <LiveGameSkeletonView
        runtime={{
          ...activeRuntime,
          events: [
            {
              ...activeRuntime.events[0]!,
              description: "player-7 initiated OffScreenShot."
            },
            {
              ...activeRuntime.events[0]!,
              sequence: 2,
              description: "home-program missed a 3-point ThreePoint shot."
            }
          ]
        }}
      />
    );

    expect(markup).toContain("Player 8 initiated off-screen action.");
    expect(markup).toContain("Home missed a three-point shot.");
    expect(markup).not.toContain("OffScreenShot");
    expect(markup).not.toContain("home-program");
  });

  it("keeps a failed recap attached to the selected game instead of an upcoming preview", () => {
    const markup = renderToStaticMarkup(
      <LiveGameSkeletonView
        onRetryAnalytics={async () => undefined}
        previewGame={{
          day: 55,
          gameId: "unrelated-upcoming-game",
          opponentName: "Unrelated Opponent",
          opponentProgramId: "unrelated-program",
          status: "scheduled",
          venue: "home"
        }}
        runtime={{
          status: "error",
          mode: "liveCoach",
          events: [],
          analyticsRequest: {
            gameId: "selected-final",
            seasonId: "season-2026",
            returnRoute: "scores"
          },
          message: "This saved-game recap could not be loaded."
        }}
      />
    );

    expect(markup).toContain("Saved game recap");
    expect(markup).toContain("Game recap unavailable");
    expect(markup).toContain("Retry selected recap");
    expect(markup).not.toContain("Unrelated Opponent");
    expect(markup).not.toContain("Advance calendar to play");
  });

  it("includes every attempt and the entire supplied play log in a final", () => {
    const analytics = completedRuntime.analytics!;
    const shotChart = Array.from({ length: 41 }, (_, eventSequence) => ({
      eventSequence,
      teamId: analytics.game.home.id,
      xTenths: 0,
      yTenths: 54,
      made: eventSequence % 2 === 0
    })) as typeof analytics.shotChart;
    const playByPlay = shotChart.map(({ eventSequence }) => ({
      ...analytics.playByPlay[0]!,
      eventSequence,
      description: `Attempt number ${eventSequence}`
    }));
    const markup = renderToStaticMarkup(
      <LiveGameSkeletonView
        runtime={{
          ...completedRuntime,
          analytics: {
            ...analytics,
            shotChart,
            playByPlay,
            playByPlayTotal: playByPlay.length
          }
        }}
      />
    );
    expect(markup).toContain("21/41 made");
    expect(markup).toContain("Attempt number 0");
    expect(markup.indexOf("Attempt number 40")).toBeLessThan(
      markup.indexOf("Attempt number 0")
    );
  });

  it("shows reconciled scores only where scorer and clock identify one basket", () => {
    const base = completedRuntime.analytics!;
    const analytics = {
      ...base,
      home: { ...base.home, points: 1 },
      away: { ...base.away, points: 3 },
      scoringPlays: [
        {
          teamId: "away-program",
          playerId: "player-7",
          period: 1,
          gameClockSeconds: 755,
          points: 3
        },
        {
          teamId: "home-program",
          playerId: "player-0",
          period: 2,
          gameClockSeconds: 100,
          points: 1
        }
      ],
      playByPlay: [
        {
          eventSequence: 1,
          period: 1,
          gameClockSeconds: 755,
          description: "player-7 made a 3-point ThreePoint shot."
        },
        {
          eventSequence: 2,
          period: 2,
          gameClockSeconds: 100,
          description: "player-0 made free throw 1 of 1."
        }
      ],
      playByPlayTotal: 2
    };
    const markup = renderToStaticMarkup(
      <LiveGameSkeletonView runtime={{ ...completedRuntime, analytics }} />
    );
    expect(markup).toContain("Away 3–0 Home");
    expect(markup).toContain("Away 3–1 Home");
    expect(markup).toContain("1st half");
    expect(markup).toContain("2nd half");
    expect(markup).toContain("All periods");
    expect(markup).not.toContain("plays loaded");
    const partial = renderToStaticMarkup(
      <LiveGameSkeletonView
        runtime={{
          ...completedRuntime,
          analytics: { ...analytics, playByPlayTotal: 301 }
        }}
      />
    );
    expect(partial).toContain("Only 2 of 301 plays loaded");
  });

  it("keeps possession details in order without merging period boundaries", () => {
    const events = [
      "1st half started.",
      "Away began a possession.",
      "A made a shot.",
      "Home began a possession.",
      "B missed.",
      "1st half ended."
    ].map((description) => ({ period: 1, description }));
    expect(groupPossessions(events.toReversed())).toEqual([
      [events[5]],
      events.slice(3, 5),
      events.slice(1, 3),
      [events[0]]
    ]);
    expect(groupPossessions(events.slice(2, 3))).toEqual([[events[2]]]);
  });

  it("keeps the rebound visible when substitutions follow a missed shot", () => {
    const rebound = {
      description: "Drake Cardwell grabbed a defensive rebound."
    };
    expect(
      possessionOutcome([
        { description: "Arizona began a possession." },
        { description: "Ivan missed a three-point shot." },
        rebound,
        { description: "Kolby King replaced Drake Cardwell." }
      ])
    ).toBe(rebound);
  });

  it("separates program links from both game statistics tabs", () => {
    const analytics = completedRuntime.analytics!;
    const score = renderToStaticMarkup(
      <FinalScore
        analytics={analytics}
        choose={() => undefined}
        section="Box score"
        side="away"
        onSection={() => undefined}
        onScout={() => undefined}
      />
    );
    for (const team of [analytics.game.home, analytics.game.away]) {
      expect(score).toContain(`data-program-id="${team.id}"`);
      expect(score).toContain(`aria-label="${team.shortName} statistics"`);
    }
    expect(score.match(/view box score/g)).toHaveLength(2);
    const board = renderToStaticMarkup(
      <LiveGameSkeletonView
        runtime={completedRuntime}
        onScout={() => undefined}
      />
    );
    expect(board).toContain("Open Home program");
    expect(board).toContain("Open Away program");
  });

  it("does not imply a home venue for a neutral final", () => {
    const analytics = completedRuntime.analytics!;
    const score = (arenaName: string) =>
      renderToStaticMarkup(
        <FinalScore
          analytics={{ ...analytics, game: { ...analytics.game, arenaName } }}
          choose={() => undefined}
          section="Game"
          side="home"
          onSection={() => undefined}
        />
      );
    expect(score("Neutral court")).toContain("AWAY vs HOME");
    expect(score(analytics.game.home.arenaName)).toContain("AWAY @ HOME");
  });

  it("gives a persisted recap one explicit read-only exit", () => {
    const markup = renderToStaticMarkup(
      <LiveGameSkeletonView
        analyticsGameIdWitness="game-1"
        finishRequestCount={1}
        onClose={async () => undefined}
        runtime={completedRuntime}
        sessionGameIdWitness="game-1"
        startRequestCount={1}
        storedGameDestinationWitness="recap:season-2026:game-1"
      />
    );

    expect(markup).toContain('data-flow-step="recap"');
    expect(markup).toContain("Official result");
    expect(markup).toContain("Final saved to schedule");
    expect(markup).toContain('href="#game-box-score"');
    expect(markup).toContain('id="game-box-score"');
    expect(markup).not.toContain("Live shot chart");
    expect(markup).toContain("Official game book");
    expect(markup).toContain("Box score");
    expect(
      markup.match(/class="live-game-team-box(?: is-winner)?"/g)
    ).toHaveLength(2);
    expect(markup).toContain("Player 8");
    expect(markup).toContain("ORtg");
    expect(markup).toContain("+/-");
    expect(markup).toContain(
      '<td><span class="plus-minus-negative">-7</span></td>'
    );
    expect(markup).toContain("Return to Home");
    expect(markup).toContain('data-session-game-id="game-1"');
    expect(markup).toContain('data-analytics-game-id="game-1"');
    expect(markup).toContain('data-start-request-count="1"');
    expect(markup).toContain('data-finish-request-count="1"');
    expect(markup).toContain(
      'data-stored-game-destination="recap:season-2026:game-1"'
    );
    expect(markup).not.toContain("Start live coach");
    expect(markup).not.toContain("Close recap");
  });

  it("labels the recap exit for the page that opened the selected game", () => {
    const markup = renderToStaticMarkup(
      <LiveGameSkeletonView
        onClose={async () => undefined}
        runtime={{
          ...completedRuntime,
          analyticsRequest: {
            gameId: "game-1",
            seasonId: "season-2026",
            returnRoute: "scores"
          }
        }}
      />
    );

    expect(markup).toContain("Return to Scores");
    expect(markup).not.toContain("Return to game mode");
  });

  it("drops live possession as soon as an official recap arrives, even during hydration", () => {
    const markup = renderToStaticMarkup(
      <LiveGameSkeletonView
        runtime={{
          ...completedRuntime,
          session: {
            ...activeRuntime.session!,
            persisted: true,
            status: "complete"
          }
        }}
      />
    );
    expect(markup).toContain("Final game recap");
    expect(markup).toContain("Away · Your team");
    expect(markup).not.toContain('data-possession="true"');
    expect(markup).not.toContain("Coaching context");
    expect(markup).not.toContain("Change tempo");
  });

  it("retains the saved analytics as a reviewable recap", () => {
    const recap = completedLiveGameRecapState(
      activeRuntime,
      completedRuntime.analytics!
    );

    expect(recap.status).toBe("complete");
    expect(recap.session).toBeUndefined();
    expect(recap.analytics).toBe(completedRuntime.analytics);
    expect(recap.events).toEqual([]);
    expect(liveGameFlowStep(recap)).toBe("recap");
    expect(recap.message).toContain("Review the official box score");
  });
});

describe("phone game stats", () => {
  it("sorts signed margins and free throw rates numerically, keeping no attempts last", () => {
    const [a, b, c] = finalBoxScore("home-program");
    const rows = [
      { ...a!, plusMinus: -11, freeThrowsMade: 0, freeThrowsAttempted: 0 },
      { ...b!, plusMinus: 2, freeThrowsMade: 1, freeThrowsAttempted: 2 },
      { ...c!, plusMinus: 10, freeThrowsMade: 9, freeThrowsAttempted: 10 }
    ];
    const sort = (title: string, ascending = false) =>
      sortedPlayers(rows, { title, ascending }).map((row) => row.plusMinus);
    expect(sort("+/−")).toEqual([10, 2, -11]);
    expect(sort("+/−", true)).toEqual([-11, 2, 10]);
    expect(sort("FT%")).toEqual([10, 2, -11]);
    expect(sort("FT%", true)).toEqual([2, 10, -11]);
    expect(rows[0]?.plusMinus).toBe(-11);
  });
  it("combines shooter, overtime, zone and result without losing event identity", () => {
    const point = {
      sequence: 1,
      teamId: "home-program",
      xTenths: 5,
      yTenths: 40,
      made: false,
      playerId: "one",
      clock: 54,
      period: 3,
      zone: "rim" as const
    };
    const shots = [
      point,
      { ...point, sequence: 2, playerId: "two" },
      { ...point, sequence: 3, period: 2 },
      { ...point, sequence: 4, made: true },
      { ...point, sequence: 5, zone: "midrange" as const }
    ];
    expect(
      filterShots(shots, {
        player: "one",
        period: 3,
        zone: "rim",
        outcome: "missed"
      })
    ).toEqual([point]);
    expect(
      filterShots(shots, { player: "", period: 0, zone: "", outcome: "all" })
    ).toEqual(shots);
  });
  it("opens Game with both box scores, full scoring history and paired shot filters", () => {
    const base = completedRuntime.analytics!;
    const analytics = {
      ...base,
      away: { ...base.away, points: 3 },
      home: { ...base.home, points: 1 },
      scoringPlays: [
        {
          teamId: base.away.programId,
          playerId: "player-7",
          period: 1,
          gameClockSeconds: 755,
          points: 3
        },
        {
          teamId: base.home.programId,
          playerId: "player-0",
          period: 2,
          gameClockSeconds: 100,
          points: 1
        }
      ]
    };
    const markup = renderToStaticMarkup(
      <PhoneGameStats
        game={analytics.game}
        analytics={analytics}
        controlled="away-program"
        shots={[
          {
            sequence: 1,
            playerId: "player-7",
            teamId: base.away.programId,
            period: 1,
            clock: 755,
            made: true,
            xTenths: 0,
            yTenths: 300
          }
        ]}
        names={new Map()}
        section="Game"
        onSection={() => undefined}
        nav={null}
      />
    );
    expect(markup).toContain('data-section="Game" aria-pressed="true"');
    for (const label of [
      "Away statistics",
      "Home statistics",
      "Differential",
      "Touch or hover graph to inspect lead",
      "Final · <strong>AWAY +2</strong>",
      'role="slider"',
      "Head-to-head",
      "Steals",
      "Blocks",
      "Inspect Away shots, 1 attempts",
      "Inspect Home shots, 0 attempts",
      "1st half",
      "2nd half",
      "Makes",
      "Misses",
      "Best player streaks",
      "Home Arena"
    ])
      expect(markup).toContain(label);
  });
  it("opens on the controlled side with direct Real Sports box score, steals/blocks, totals and shooting splits", () => {
    const base = completedRuntime.analytics!;
    const analytics = {
      ...base,
      away: {
        ...base.away,
        players: base.away.players.map((p, i) => ({
          ...p,
          steals: i === 0 ? 3 : 1,
          blocks: i === 0 ? 2 : 0
        }))
      }
    };
    const markup = renderToStaticMarkup(
      <PhoneGameStats
        game={analytics.game}
        analytics={analytics}
        controlled="away-program"
        shots={[]}
        names={new Map()}
        section="Box score"
        onSection={() => undefined}
        nav={null}
      />
    );
    expect(markup).toContain('<details class="recap-table">');
    expect(markup).toContain("Away player stats");
    expect(markup).toContain("See Player 8 shots");
    expect(markup).toContain("Team totals");
    expect(markup).toContain("Full box score · Sort and compare");
    for (const stat of [
      "MIN",
      "PTS",
      "REB",
      "AST",
      "STL",
      "BLK",
      "+/−",
      "FG",
      "3FG",
      "FT",
      "TO",
      "PF",
      "OREB",
      "DREB",
      "FG%",
      "3P%",
      "FT%",
      "eFG%",
      "TS%"
    ]) {
      expect(markup).toContain(`<small>${stat}</small>`);
    }
    expect(markup).toContain("<small>2FG</small>");
    for (const heading of [
      "MIN",
      "PTS",
      "REB",
      "AST",
      "STL",
      "BLK",
      "FG",
      "3PT",
      "FT",
      "OREB",
      "DREB",
      "TO",
      "PF",
      "+/−",
      "FG%",
      "3P%",
      "FT%",
      "TS%",
      "eFG%"
    ]) {
      expect(markup).toContain(`<span>${heading}</span>`);
    }
    for (const jump of ["Scoring", "Shooting", "Free throws", "More"]) {
      expect(markup).toContain(`>${jump}</button>`);
    }
    expect(markup).toContain("28/35");
    expect(markup).toContain("28–35");
    expect(markup).toContain("80.0%");
    expect(markup).toContain('<span class="plus-minus-positive">+7</span>');
    expect(markup).toContain("Sort by Plus minus");
    expect(markup).toContain("Sort by Steals");
    expect(markup).toContain("Sort by Blocks");
    // Totals row should sum steals (3 + 6*1 = 9) and blocks (2 + 6*0 = 2).
    expect(markup).toContain("<strong>9</strong><small>STL</small>");
    expect(markup).toContain("<strong>2</strong><small>BLK</small>");
    expect(markup).toContain("<td>9</td><td>2</td>");

    // Sorting by STL / BLK works numerically.
    const bySteals = sortedPlayers(analytics.away.players, {
      title: "STL",
      ascending: false
    });
    expect(bySteals[0]?.playerId).toBe(analytics.away.players[0]?.playerId);
    const byBlocks = sortedPlayers(analytics.away.players, {
      title: "BLK",
      ascending: false
    });
    expect(byBlocks[0]?.playerId).toBe(analytics.away.players[0]?.playerId);
  });
  it("shows STL and BLK in PlayerGameDetail and desktop TeamBoxScore", () => {
    const base = completedRuntime.analytics!;
    const analytics = {
      ...base,
      away: {
        ...base.away,
        players: base.away.players.map((p, i) => ({
          ...p,
          steals: i === 0 ? 4 : 0,
          blocks: i === 0 ? 3 : 0
        }))
      }
    };
    const detail = renderToStaticMarkup(
      <PlayerGameDetail
        analytics={analytics}
        playerId={analytics.away.players[0]!.playerId}
        side="away"
      />
    );
    expect(detail).toContain("<dt>STL</dt><dd>4</dd>");
    expect(detail).toContain("<dt>BLK</dt><dd>3</dd>");

    const desktop = renderToStaticMarkup(
      <LiveGameSkeletonView runtime={{ ...completedRuntime, analytics }} />
    );
    expect(desktop).toContain('<th scope="col">STL</th>');
    expect(desktop).toContain('<th scope="col">BLK</th>');
    expect(desktop).toContain('<th scope="col">FG%</th>');
    expect(desktop).toContain('<th scope="col">3P%</th>');
    expect(desktop).toContain('<th scope="col">TS%</th>');
    expect(desktop).toContain('<th scope="col">eFG%</th>');
    expect(desktop).toContain("Team Totals");
  });
  it("renders the upgraded Shots view with team switcher, active-shooter counts, chip filters and zone strip", () => {
    const analytics = completedRuntime.analytics!;
    const awayId = analytics.away.programId;
    const homeId = analytics.home.programId;
    const p8 = analytics.away.players[0]!;
    const p9 = analytics.away.players[1]!;
    const p10 = analytics.away.players[2]!;
    const shots = [
      {
        sequence: 1,
        teamId: awayId,
        playerId: p8.playerId,
        xTenths: 0,
        yTenths: 54,
        made: true,
        zone: "rim" as const,
        period: 1,
        clock: 900
      },
      {
        sequence: 2,
        teamId: awayId,
        playerId: p8.playerId,
        xTenths: 140,
        yTenths: 240,
        made: false,
        zone: "threePoint" as const,
        period: 2,
        clock: 684
      },
      {
        sequence: 3,
        teamId: awayId,
        playerId: p9.playerId,
        xTenths: -60,
        yTenths: 150,
        made: true,
        zone: "midrange" as const,
        period: 2,
        clock: 420
      },
      {
        sequence: 4,
        teamId: homeId,
        playerId: analytics.home.players[0]!.playerId,
        xTenths: 10,
        yTenths: 60,
        made: true,
        zone: "rim" as const,
        period: 1,
        clock: 850
      }
    ];
    const names = new Map(
      [...analytics.away.players, ...analytics.home.players].map((p) => [
        p.playerId,
        p.displayName
      ])
    );
    const markup = renderToStaticMarkup(
      <PhoneGameStats
        game={analytics.game}
        analytics={analytics}
        controlled={awayId}
        shots={shots}
        names={names}
        section="Shots"
        onSection={() => undefined}
        nav={null}
      />
    );
    // Explicit team switcher with FGM/FGA counts
    expect(markup).toContain('aria-label="Away shots (2/3)"');
    expect(markup).toContain('aria-label="Home shots (1/1)"');
    // Player dropdown shows make/attempt counts and omits 0-shot players
    expect(markup).toContain("All players (2/3)");
    expect(markup).toContain(`${p8.displayName} (1/2)`);
    expect(markup).toContain(`${p9.displayName} (1/1)`);
    expect(markup).not.toContain(`>${p10.displayName} (0/0)<`);
    // Flat chip filters instead of cramped period/result <select>s
    expect(markup).toContain('aria-label="Period filter"');
    expect(markup).toContain('aria-label="Result and zone filters"');
    expect(markup).toContain(">1st</button>");
    expect(markup).toContain(">2nd</button>");
    expect(markup).toContain(">Makes</button>");
    expect(markup).toContain(">Misses</button>");
    expect(markup).toContain(">Rim</button>");
    expect(markup).toContain(">Mid</button>");
    expect(markup).toContain(">3PT</button>");
    // Upgraded emerald circle & red X symbols
    expect(markup).toContain('fill="#22c55e"');
    expect(markup).toContain('stroke="#ef4444"');
    // Compact zone breakdown strip
    expect(markup).toContain('aria-label="Zone breakdown"');
    expect(markup).toContain("1/1 (100.0%)");
    expect(markup).toContain("0/1 (0.0%)");
  });
});

describe("Watch playback", () => {
  function controls(
    seconds: number,
    period: number,
    gap: number,
    state: LiveGameRuntimeState["status"] = "active"
  ) {
    const session = activeRuntime.session!;
    const runtime: LiveGameRuntimeState = {
      ...activeRuntime,
      status: state,
      mode: "watch",
      session: {
        ...session,
        status: state === "complete" ? "complete" : "ready",
        mode: "watch",
        period,
        gameClockSeconds: seconds,
        home: { ...session.home, points: session.away.points + gap }
      }
    };
    return renderToStaticMarkup(
      <LiveGameSkeletonView
        runtime={runtime}
        onAdvance={async () => undefined}
        onFinish={async () => undefined}
      />
    );
  }
  it("offers paced playback, a manual segment and the existing finish action", () => {
    const html = controls(121, 2, 5);
    expect(html).toContain(">Play</button>");
    expect(html).toContain('aria-pressed="true" aria-label="1× speed"');
    for (const rate of [2, 4, 8])
      expect(html).toContain('aria-label="' + rate + '× speed"');
    expect(html).toContain("Reveal next segment");
    expect(html).toContain("Sim to final");
  });
  it("offers single possessions in a two-possession finish, including overtime", () => {
    expect(controls(120, 2, 6)).toContain("Next possession");
    expect(controls(9, 3, -6)).toContain("Next possession");
    expect(controls(80, 1, 2)).not.toContain("Next possession");
    expect(controls(119, 2, -7)).not.toContain("Next possession");
  });
  it("leaves errors to manual retry, never plays past a final and isolates coach mode", () => {
    expect(controls(180, 2, 7, "error")).not.toContain("Watch playback");
    const final = controls(0, 2, 4, "complete");
    expect(final).not.toContain("Watch playback");
    expect(final).toContain("Save final");
    expect(
      renderToStaticMarkup(
        <LiveGameSkeletonView
          runtime={activeRuntime}
          onAdvance={async () => undefined}
        />
      )
    ).not.toContain("Watch playback");
  });
});

describe("saved play descriptions", () => {
  it("makes older steal and rebound descriptions readable", () => {
    const names = new Map([["player-7", "Player 8"]]);
    expect(
      formatGameEventDescription(
        "player-7 committed a Steal turnover.",
        undefined,
        names
      )
    ).toBe("Player 8 lost the ball to a steal.");
    expect(
      formatGameEventDescription(
        "player-7 secured an defensive rebound.",
        undefined,
        names
      )
    ).toBe("Player 8 grabbed a defensive rebound.");
  });
});

describe("Final game story", () => {
  const game = completedRuntime.analytics!;
  function attempt(
    eventSequence: number,
    side: "home" | "away",
    made: boolean,
    period = 2
  ) {
    return {
      eventSequence,
      period,
      possessionId: eventSequence,
      teamId: game[side].programId,
      playerId: game[side].players[0]!.playerId,
      action: "Cut",
      made,
      points: made ? 2 : 0,
      zone: "rim" as const,
      lineup: [],
      xTenths: 40,
      yTenths: 40,
      gameClockSeconds: 600 - 10 * eventSequence
    };
  }
  function story(shotChart: typeof game.shotChart) {
    return renderToStaticMarkup(
      <PhoneGameStats
        game={game.game}
        analytics={{ ...game, shotChart }}
        controlled="home-program"
        shots={[]}
        names={new Map()}
        section="Game"
        onSection={() => undefined}
        nav={null}
      />
    );
  }
  it("uses complete shot chronology, counts only attempts through the final basket and never implies a shutout", () => {
    const html = story(
      [
        attempt(1, "away", true),
        attempt(2, "home", false),
        attempt(3, "away", true),
        attempt(4, "away", false),
        attempt(5, "home", false),
        attempt(6, "away", true),
        attempt(7, "home", false),
        attempt(8, "home", true)
      ].reverse()
    );
    expect(html).toContain("Away rallied from 8 down");
    expect(html).toContain("6 points from the floor");
    expect(html).toContain("Away shot 3 for 4 while Home went 0 for 2");
    expect(html.indexOf(">9:50<")).toBeLessThan(html.indexOf(">9:00<"));
  });
  it("never joins stretches across periods, opposing baskets or missing clock data", () => {
    const a = attempt(1, "away", true),
      b = attempt(2, "away", true),
      c = attempt(4, "away", true);
    for (const html of [
      story([{ ...a, period: 1 }, b, c]),
      story([a, b, attempt(3, "home", true), c]),
      story([a, { ...b, gameClockSeconds: null }, c])
    ]) {
      expect(html).toContain("9 lead changes");
      expect(html).not.toContain("points from the floor");
    }
  });
});
