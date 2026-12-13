import type { WeekDashboard } from "@cbb/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import * as phoneNavigation from "./phone-navigation.js";
import {
  deriveSeasonFlow,
  SeasonGamesView,
  SeasonProgressionPanel
} from "./season-flow-view.js";

function dashboardFixture({
  blocked = false
}: {
  blocked?: boolean;
} = {}): WeekDashboard {
  return {
    summary: {
      saveId: "save-renderer-flow",
      seed: "20260730",
      worldRevision: 8,
      basketballRevision: 6,
      seasonRevision: 4,
      seasonId: "season-2026",
      seasonYear: 2026,
      day: 51,
      phase: "conference",
      rulesHash: "a".repeat(64),
      authoritativeDigest: "b".repeat(64),
      programCount: 364,
      defaultProgramId: "prg-quartz-falls",
      control: {
        configured: true,
        mode: "program",
        programId: "prg-quartz-falls"
      }
    },
    program: {
      id: "prg-quartz-falls",
      locationName: "Quartz Falls",
      displayName: "Quartz Falls Comets",
      shortName: "Quartz Falls",
      conferenceId: "conf-summit-coast",
      conferenceName: "Summit Coast",
      arenaId: "arena-quartz-falls",
      arenaName: "Comet Fieldhouse",
      arenaLocation: "Quartz Falls, Oregon",
      arenaCapacity: 9400,
      primaryColor: "#4d161a",
      secondaryColor: "#f9ecfa",
      rosterCount: 15
    },
    wins: 22,
    losses: 6,
    conferenceWins: 13,
    conferenceLosses: 3,
    rank: 9,
    recentGames: [
      {
        gameId: "game-final-northstar",
        day: 48,
        opponentProgramId: "prg-northstar-mesa",
        opponentName: "Northstar Mesa",
        venue: "home",
        status: "final",
        teamScore: 81,
        opponentScore: 69
      },
      {
        gameId: "game-final-port-mason",
        day: 44,
        opponentProgramId: "prg-port-mason",
        opponentName: "Port Mason",
        venue: "away",
        status: "final",
        teamScore: 68,
        opponentScore: 72
      }
    ],
    upcomingGames: [
      {
        gameId: "game-dawn-bend",
        day: 51,
        opponentProgramId: "prg-dawn-bend",
        opponentName: "Dawn Bend",
        venue: "away",
        status: "scheduled"
      },
      {
        gameId: "game-plains-union",
        day: 55,
        opponentProgramId: "prg-plains-union",
        opponentName: "Plains Union",
        venue: "home",
        status: "scheduled"
      }
    ],
    nextGame: {
      gameId: "game-dawn-bend",
      day: 51,
      opponentProgramId: "prg-dawn-bend",
      opponentName: "Dawn Bend",
      venue: "away",
      status: "scheduled"
    },
    ...(blocked ? { advanceBlockedByGameId: "game-dawn-bend" } : {})
  };
}

describe("connected season flow", () => {
  it("makes the safe calendar advance the single obvious next action", () => {
    const dashboard = dashboardFixture();
    const flow = deriveSeasonFlow(dashboard);
    const markup = renderToStaticMarkup(
      <SeasonProgressionPanel
        action={{
          status: "idle",
          message: "Ready to advance without simulating a scheduled game."
        }}
        dashboard={dashboard}
        onAdvance={vi.fn()}
        onChooseGame={vi.fn()}
      />
    );

    expect(flow).toEqual({
      state: "ready-to-advance",
      actionLabel: "Advance to next game",
      actionHint: "Next decision or game"
    });
    expect(markup).toContain("Ready for the next decision");
    expect(markup).toContain("Quartz Falls staff · season desk");
    expect(markup).toContain("Advance to next game");
    expect(markup).toContain("Next decision or game");
    expect(markup).not.toContain("Coach Avery Price");
    expect(markup).not.toContain("disabled");
  });

  it("turns an authoritative game blocker into explicit mode selection", () => {
    const dashboard = dashboardFixture({ blocked: true });
    const flow = deriveSeasonFlow(dashboard);
    const markup = renderToStaticMarkup(
      <SeasonProgressionPanel
        action={{
          status: "idle",
          message: "Stopped safely at game game-dawn-bend. Choose how to play."
        }}
        dashboard={dashboard}
        onAdvance={vi.fn()}
        onChooseGame={vi.fn()}
      />
    );

    expect(flow).toEqual({
      state: "game-ready",
      actionLabel: "Choose how to play",
      actionHint: "Instant · Watch · Live Coach",
      gameId: "game-dawn-bend"
    });
    expect(markup).toContain("Dawn Bend is ready");
    expect(markup).toContain("Instant, Watch, or Live Coach");
    expect(markup).toContain("Choose how to play");
    expect(markup).not.toContain("disabled");
  });

  it("keeps the connected dashboard visible while calendar work is busy", () => {
    const markup = renderToStaticMarkup(
      <SeasonProgressionPanel
        action={{
          status: "busy",
          message:
            "Advancing the authoritative calendar to its next safe event…"
        }}
        dashboard={dashboardFixture()}
        onAdvance={vi.fn()}
        onChooseGame={vi.fn()}
      />
    );

    expect(markup).toContain("Ready for the next decision");
    expect(markup).toContain("Advancing calendar…");
    expect(markup).toContain("disabled");
    expect(markup).toContain("Advancing the authoritative calendar");
  });

  it("renders authoritative finals and upcoming games on Schedule", () => {
    const markup = renderToStaticMarkup(
      <SeasonGamesView
        action={{
          status: "idle",
          message: "Ready for the next safe-event advance."
        }}
        dashboard={dashboardFixture({ blocked: true })}
        onAdvance={vi.fn()}
        onChooseGame={vi.fn()}
        onOpenLatestResult={vi.fn()}
        onOpenResult={vi.fn()}
        onOpenUpcomingGame={vi.fn()}
        variant="schedule"
      />
    );

    expect(markup).not.toContain("Save result");
    expect(markup).toContain("Full season");
    expect(markup).toContain("Quartz Falls Comets");
    expect(markup).toContain("Northstar Mesa");
    expect(markup).toContain("W 81–69");
    expect(markup).toContain("Port Mason");
    expect(markup).toContain("L 68–72");
    expect(markup).toContain("Dawn Bend");
    expect(markup).toContain("game-dawn-bend");
    expect(markup).toContain("Open Day 51 Dawn Bend game preview");
    expect(markup).toContain("Open Day 55 Plains Union game preview");
    expect(markup).toContain("Open Day 48 Northstar Mesa box score");
    expect(markup).toContain("Game preview");
    expect(markup).toContain("Choose how to play");
    expect(markup).not.toContain("presentation fixtures");
  });

  it("keeps the exact game ID on phone Schedule rows before and after play", () => {
    const phone = vi.spyOn(phoneNavigation, "usePhone").mockReturnValue(true);
    try {
      const markup = renderToStaticMarkup(
        <SeasonGamesView
          action={{ status: "idle", message: "Ready" }}
          dashboard={dashboardFixture({ blocked: true })}
          onScout={vi.fn()}
          onAdvance={vi.fn()}
          onChooseGame={vi.fn()}
          onOpenLatestResult={vi.fn()}
          onOpenResult={vi.fn()}
          onOpenUpcomingGame={vi.fn()}
          variant="schedule"
        />
      );
      expect(markup).toContain('class="phone-schedule"');
      expect(markup).toContain("Open Northstar Mesa program");
      expect(markup).toContain(
        "Open Day 48 Northstar Mesa box score, Home, W 81–69"
      );
      expect(markup).toContain("Open Dawn Bend program");
      expect(markup).toContain("Open Day 51 Dawn Bend game preview");
      expect(markup).toContain('<li data-game-id="game-final-northstar">');
      expect(markup).toContain('<li data-game-id="game-dawn-bend">');
    } finally {
      phone.mockRestore();
    }
  });

  it("renders the latest final and a persisted recap action for every visible result", () => {
    const markup = renderToStaticMarkup(
      <SeasonGamesView
        action={{
          status: "idle",
          message: "Final saved; schedule and record refreshed."
        }}
        dashboard={dashboardFixture()}
        onAdvance={vi.fn()}
        onChooseGame={vi.fn()}
        onOpenLatestResult={vi.fn()}
        onOpenResult={vi.fn()}
        variant="scores"
      />
    );

    expect(markup).toContain("Latest final");
    expect(markup).toContain("W 81–69");
    expect(markup).toContain("Open box score");
    expect(markup).toContain("Full player and team stats");
    expect(markup).toContain("Saved scoreboard index");
    expect(markup).toContain("Search saved finals");
    expect(markup).toContain('aria-label="Result outcome"');
    expect(markup).toContain("2</strong><small>of 2 finals");
    expect(markup).toContain("Open Day 48 Northstar Mesa box score");
    expect(markup).toContain("Open Day 44 Port Mason box score");
    expect(markup.match(/>Box score<\/span>/g)).toHaveLength(2);
    expect(markup.match(/class="season-game-recap"/g)).toHaveLength(2);
    expect(markup).toContain("season-latest-result__recap");
    expect(markup).toContain("Final saved; schedule and record refreshed.");
    expect(markup).not.toContain("Recap unavailable in demo");
  });

  it("makes the archive boundary explicit and offers the authoritative year-two transition", () => {
    const dashboard = dashboardFixture();
    dashboard.summary = {
      ...dashboard.summary,
      day: 350,
      phase: "seasonArchive"
    };
    dashboard.nextGame = undefined;
    dashboard.upcomingGames = [];
    dashboard.advanceBlockedByGameId = undefined;

    const markup = renderToStaticMarkup(
      <SeasonGamesView
        action={{
          status: "idle",
          message: "Stopped at the season end boundary."
        }}
        dashboard={dashboard}
        onAdvance={vi.fn()}
        variant="schedule"
      />
    );

    expect(markup).toContain("Continue postseason");
    expect(markup).not.toContain("Start 2027 season");
    expect(markup).toContain("Next game or season review");
    expect(markup).not.toContain("next-season command required");
  });

  it("leads with the program, latest final and next step before league detail", () => {
    const dashboard = dashboardFixture();
    dashboard.summary = {
      ...dashboard.summary,
      day: 350,
      phase: "seasonArchive"
    };
    const witness = {
      revision: 7,
      digest: "a".repeat(64)
    };
    const nationalChampion = {
      ...dashboard.program,
      id: "prg-national-champion",
      displayName: "Redwood State Arrows",
      shortName: "Redwood State"
    };
    const secondaryChampion = {
      ...dashboard.program,
      id: "prg-secondary-champion",
      displayName: "Lake Union Captains",
      shortName: "Lake Union"
    };
    const markup = renderToStaticMarkup(
      <SeasonProgressionPanel
        action={{
          status: "idle",
          message: "Review the sealed season before committing rollover.",
          offseasonReview: {
            seasonId: "season-2026",
            seasonYear: 2026,
            nationalChampionProgramId: "prg-national-champion",
            secondaryChampionProgramId: "prg-secondary-champion",
            postseasonGamesSimulated: 132,
            domainRefs: {
              recruiting: witness,
              economy: null,
              development: witness,
              careers: null,
              programs: witness
            },
            readyToCommit: true
          }
        }}
        dashboard={dashboard}
        onAdvance={vi.fn()}
        onChooseGame={vi.fn()}
        onCommitOffseason={vi.fn()}
        programs={[nationalChampion, secondaryChampion]}
      />
    );

    expect(markup).toContain("2026 season complete");
    expect(markup).toContain("Quartz Falls Comets · 22–6");
    expect(markup).toContain("Last result · W 81–69 vs Northstar Mesa");
    expect(markup.indexOf("Last result")).toBeLessThan(
      markup.indexOf("Start 2027")
    );
    expect(markup.indexOf("Start 2027")).toBeLessThan(
      markup.indexOf("National results and offseason areas")
    );
    expect(markup).toContain("<details");
    expect(markup).toContain("Season review complete");
    expect(markup).toContain("132 games resolved");
    expect(markup).toContain("Redwood State Arrows");
    expect(markup).toContain("Lake Union Captains");
    expect(markup).not.toContain(">prg-national-champion<");
    expect(markup).not.toContain(">prg-secondary-champion<");
    expect(markup.match(/data-program-mark-status/g)).toHaveLength(2);
    expect(markup).toContain("3 of 5 program areas used");
    expect(markup.match(/data-authority-state="retained"/g)).toHaveLength(3);
    expect(
      markup.match(/data-authority-state="not-initialized"/g)
    ).toHaveLength(2);
    expect(markup).toContain("Recruiting");
    expect(markup).toContain("Economy");
    expect(markup).toContain("Development");
    expect(markup).toContain("Careers");
    expect(markup).toContain("Programs");
    expect(markup).toContain("Ready");
    expect(markup).toContain("Not used this season");
    expect(markup).toContain("Start 2027");
    expect(markup).toContain("Begins the new season");
  });

  it("renders the authoritative rollover receipt after year two starts", () => {
    const dashboard = dashboardFixture();
    dashboard.summary = {
      ...dashboard.summary,
      day: 0,
      phase: "preseason",
      seasonId: "season-2027",
      seasonYear: 2027
    };

    const markup = renderToStaticMarkup(
      <SeasonProgressionPanel
        action={{
          status: "idle",
          message: "Season 2026 archived. Welcome to 2027.",
          seasonTransition: {
            completedSeasonId: "season-2026",
            completedSeasonYear: 2026,
            archiveDigest: "c".repeat(64),
            historyDigest: "d".repeat(64),
            nationalChampionProgramId: "prg-national-champion",
            secondaryChampionProgramId: "prg-secondary-champion",
            postseasonGamesSimulated: 132,
            nextSeasonId: "season-2027",
            nextSeasonYear: 2027,
            resetDomains: ["recruiting", "development", "careers"]
          }
        }}
        dashboard={dashboard}
        onAdvance={vi.fn()}
        onChooseGame={vi.fn()}
      />
    );

    expect(markup).toContain("Season transition complete");
    expect(markup).toContain("Welcome to 2027");
    expect(markup).toContain("2026 archived");
    expect(markup).toContain("132 postseason games completed");
    expect(markup).toContain("3 offseason areas refreshed");
  });

  it("labels browser-only schedule fixtures as unsaved demo data", () => {
    const markup = renderToStaticMarkup(
      <SeasonGamesView
        action={{
          status: "idle",
          message: "Calendar actions require the connected desktop runtime."
        }}
        onPreviewGameModes={vi.fn()}
        variant="scores"
      />
    );

    expect(markup).toContain("Preview season");
    expect(markup).toContain("Preview mode · not saved");
    expect(markup).toContain("Preview games are not saved.");
    expect(markup).toContain("preview examples and are never saved");
    expect(markup).toContain("Box score unavailable in preview");
    expect(markup).toContain("Preview game modes");
    expect(markup).toContain("disabled");
  });
});
