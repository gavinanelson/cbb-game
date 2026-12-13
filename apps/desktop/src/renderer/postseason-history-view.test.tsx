import type {
  HistoryIndexView,
  HistorySeasonDetail,
  SeasonTransition,
  TournamentHistoryView,
  WeekDashboard
} from "@cbb/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { demoLeaguePrograms, demoLeagueSnapshot } from "./league-view.js";
import {
  ArchivedSeasonDetailView,
  connectedSeasonPhaseLabel,
  CurrentNationalHistory,
  HistoryView,
  NationalTournamentView,
  routeTabNextIndex,
  SeasonReceipt,
  TournamentBracketView
} from "./postseason-history-view.js";

const activeProgram = demoLeaguePrograms[0]!;
const dashboard: WeekDashboard = {
  summary: demoLeagueSnapshot.summary,
  program: activeProgram,
  wins: 22,
  losses: 6,
  conferenceWins: 13,
  conferenceLosses: 3,
  rank: 9,
  recentGames: [
    {
      gameId: "game-history-1",
      day: 88,
      opponentProgramId: demoLeaguePrograms[1]!.id,
      opponentName: demoLeaguePrograms[1]!.displayName,
      venue: "neutral",
      status: "final",
      teamScore: 78,
      opponentScore: 72
    }
  ],
  upcomingGames: [
    {
      gameId: "game-history-2",
      day: 94,
      opponentProgramId: demoLeaguePrograms[2]!.id,
      opponentName: demoLeaguePrograms[2]!.displayName,
      venue: "away",
      status: "scheduled"
    }
  ]
};

const transition: SeasonTransition = {
  completedSeasonId: "season-2026",
  completedSeasonYear: 2026,
  archiveDigest: "a".repeat(64),
  historyDigest: "b".repeat(64),
  nationalChampionProgramId: demoLeaguePrograms[0]!.id,
  secondaryChampionProgramId: demoLeaguePrograms[1]!.id,
  postseasonGamesSimulated: 67,
  nextSeasonId: "season-2027",
  nextSeasonYear: 2027,
  resetDomains: ["recruiting", "development", "careers"]
};

const tournament: TournamentHistoryView = {
  currentSeason: {
    seasonId: "season-2026",
    seasonYear: 2026,
    phase: "nationalPostseason",
    weekIndex: 18
  },
  controlledProgramId: demoLeaguePrograms[0]!.id,
  selectionSnapshot: {
    label: "National selection order",
    publishedAtRevision: 42,
    entries: [
      {
        rank: 1,
        programId: demoLeaguePrograms[0]!.id,
        wins: 29,
        losses: 4
      },
      {
        rank: 2,
        programId: demoLeaguePrograms[1]!.id,
        wins: 28,
        losses: 5
      }
    ]
  },
  bracket: {
    seasonId: "season-2026",
    status: "complete",
    regions: [
      {
        id: "east",
        name: "East",
        slots: [
          { seed: 1, programId: demoLeaguePrograms[0]!.id },
          { seed: 16, programId: demoLeaguePrograms[1]!.id }
        ]
      }
    ],
    rounds: [{ id: "national-final", label: "National final", order: 6 }],
    games: [
      {
        id: "national-final-2026",
        roundId: "national-final",
        slotOrder: 0,
        homeProgramId: demoLeaguePrograms[0]!.id,
        awayProgramId: demoLeaguePrograms[1]!.id,
        status: "final",
        scheduledWeek: 21,
        homeScore: 81,
        awayScore: 74,
        winnerProgramId: demoLeaguePrograms[0]!.id
      }
    ]
  }
};

const historyIndex: HistoryIndexView = {
  seasons: [
    {
      seasonId: "season-2026",
      seasonYear: 2026,
      status: "current",
      controlledProgram: {
        programId: demoLeaguePrograms[0]!.id,
        wins: 22,
        losses: 6
      }
    },
    {
      seasonId: "season-2025",
      seasonYear: 2025,
      status: "archived",
      championProgramId: demoLeaguePrograms[1]!.id,
      secondaryChampionProgramId: demoLeaguePrograms[2]!.id,
      controlledProgram: {
        programId: demoLeaguePrograms[0]!.id,
        wins: 27,
        losses: 8,
        conferenceWins: 15,
        conferenceLosses: 3
      },
      postseasonGames: 67
    }
  ]
};

const archivedSeason: HistorySeasonDetail = {
  seasonId: "season-2025",
  seasonYear: 2025,
  championProgramId: demoLeaguePrograms[1]!.id,
  secondaryChampionProgramId: demoLeaguePrograms[2]!.id,
  controlledProgram: {
    programId: demoLeaguePrograms[0]!.id,
    wins: 27,
    losses: 8,
    conferenceWins: 15,
    conferenceLosses: 3
  },
  games: [
    {
      id: "archive-final-2025",
      opponentProgramId: demoLeaguePrograms[3]!.id,
      neutralSite: true,
      status: "final",
      teamScore: 76,
      opponentScore: 70,
      result: "win",
      phase: "National postseason",
      roundLabel: "Sweet 16"
    }
  ],
  awards: [
    {
      awardId: "award-national-coach-2025",
      kind: "coachOfYear",
      place: 1,
      winner: {
        entityType: "coach",
        entityId: "coa_00000001",
        displayName: "Robin Hayes"
      },
      voteScore: 884
    }
  ],
  records: [
    {
      recordId: "record-national-season-wins",
      category: "season wins",
      scope: "national",
      holder: {
        entityType: "program",
        entityId: demoLeaguePrograms[1]!.id,
        displayName: demoLeaguePrograms[1]!.displayName
      },
      value: 35,
      higherIsBetter: true
    }
  ]
};

describe("connected postseason and history routes", () => {
  it("uses one roving tab stop for route and season navigation", () => {
    expect(routeTabNextIndex("ArrowRight", 2, 3)).toBe(0);
    expect(routeTabNextIndex("ArrowLeft", 0, 3)).toBe(2);
    expect(routeTabNextIndex("Home", 2, 3)).toBe(0);
    expect(routeTabNextIndex("End", 0, 3)).toBe(2);
  });

  it("maps every persisted season phase to concise interface copy", () => {
    expect(connectedSeasonPhaseLabel("nonConference")).toBe("Non-conference");
    expect(connectedSeasonPhaseLabel("conferenceTournament")).toBe(
      "Conference tournament"
    );
    expect(connectedSeasonPhaseLabel("nationalPostseason")).toBe(
      "National postseason"
    );
    expect(connectedSeasonPhaseLabel("seasonArchive")).toBe("Season complete");
  });

  it("renders the published résumé without presenting it as a bracket seed", () => {
    const markup = renderToStaticMarkup(
      <NationalTournamentView
        dashboard={dashboard}
        league={demoLeagueSnapshot}
        onNavigate={vi.fn()}
        programs={demoLeaguePrograms}
      />
    );

    expect(markup).toContain('role="tablist"');
    expect(markup).toContain('role="tabpanel"');
    expect(markup.match(/tabindex="0"/g)).toHaveLength(1);
    expect(markup).toContain("Selection watch");
    expect(markup).toContain(
      "Résumé rank is shown separately from tournament seeds"
    );
    expect(markup).toContain("Tournament résumé top 25");
    expect(markup).not.toContain("Round of 64");
    expect(markup).not.toContain("Sweet 16");
  });

  it("keeps current season facts separate from unavailable archive history", () => {
    const markup = renderToStaticMarkup(
      <HistoryView
        dashboard={dashboard}
        league={demoLeagueSnapshot}
        onNavigate={vi.fn()}
        onOpenGame={vi.fn()}
        programs={demoLeaguePrograms}
      />
    );

    expect(markup).toContain("Current season · 2026");
    expect(markup).toContain("Day 91");
    expect(markup).toContain("Finish a season to see its champions");
    expect(markup).toMatch(/class="history-season-picker" hidden/);
    expect(markup).toContain(
      `Open Day 88 ${demoLeaguePrograms[1]!.displayName} game recap`
    );
    expect(markup).toContain('class="history-game-recap"');
    expect(markup).not.toContain("Transition receipt");
    expect(markup).toContain("My Program");
    expect(markup).toContain("National");
    expect(markup).toContain("Champions, honors, record book");
    expect(markup.match(/tabindex="0"/g)).toHaveLength(2);
  });

  it("makes national leaders and the record-room boundary explicit", () => {
    const markup = renderToStaticMarkup(
      <CurrentNationalHistory
        dashboard={dashboard}
        hasArchivedHistory
        league={demoLeagueSnapshot}
        onNavigate={vi.fn()}
        programs={demoLeaguePrograms}
      />
    );

    expect(markup).toContain("National top eight");
    expect(markup).toContain("Table leaders");
    expect(markup).toContain("Records are in the archived seasons above.");
    expect(markup).toContain("Open rankings");
    expect(markup).toContain("Open standings");
    expect(markup).toContain("Open scores");
  });

  it("promotes the native selection snapshot above the résumé fallback", () => {
    const markup = renderToStaticMarkup(
      <NationalTournamentView
        dashboard={dashboard}
        league={demoLeagueSnapshot}
        onNavigate={vi.fn()}
        programs={demoLeaguePrograms}
        tournament={tournament}
      />
    );

    expect(markup).toContain("Tournament selection snapshot");
    expect(markup).toContain("National selection order");
    expect(markup).toContain("Published field");
    expect(markup).toContain("29–4 · selection record");
    expect(markup).not.toContain("Résumé score");
  });

  it("renders native regions, seeds, rounds, winners, and scores", () => {
    const markup = renderToStaticMarkup(
      <TournamentBracketView
        activeProgramId={tournament.controlledProgramId}
        bracket={tournament.bracket!}
        programs={demoLeaguePrograms}
      />
    );

    expect(markup).toContain("Tournament bracket");
    expect(markup).toContain("East");
    expect(markup).toContain("National final");
    expect(markup).toContain("Week 21 · Final");
    expect(markup).toContain('data-winner="true"');
    expect(markup).toContain("Your team");
    expect(markup).toContain("bracket-team is-winner is-user-affiliated");
    expect(markup).toContain(">81<");
    expect(markup).toContain(">74<");
  });

  it("renders exact archived champions, records, context, and game results", () => {
    const markup = renderToStaticMarkup(
      <ArchivedSeasonDetailView
        detail={archivedSeason}
        onOpenGame={vi.fn()}
        programs={demoLeaguePrograms}
        summary={historyIndex.seasons[1]}
      />
    );

    expect(markup).toContain("2025 archive");
    expect(markup).toContain("Record room index");
    expect(markup).toContain("Search 2025 archive");
    expect(markup).toContain('aria-label="Archive record type"');
    expect(markup).toContain('role="toolbar"');
    expect(markup).toContain("3</strong><small>of 3 loaded");
    expect(markup).toContain("Selected archive detail");
    expect(markup).toContain(
      "combines the season’s national results with your program’s record"
    );
    expect(markup).toContain(demoLeaguePrograms[1]!.displayName);
    expect(markup).toContain(demoLeaguePrograms[2]!.displayName);
    expect(markup).toContain("27–8");
    expect(markup).toContain("15–3");
    expect(markup).toContain("Sweet 16 · National postseason · Neutral site");
    expect(markup).toContain("W 76–70");
    expect(markup).toContain(
      `Open archived 2025 game recap against ${demoLeaguePrograms[3]!.displayName}`
    );
    expect(markup).toContain('class="history-game-recap"');
    expect(markup).toContain("View recap");
    expect(markup).toContain(">67<");
    expect(markup).toContain("Season awards");
    expect(markup).toContain("Coach of the year");
    expect(markup).toContain("Robin Hayes");
    expect(markup).toContain("Winner: ");
    expect(markup).toContain("<small>Coach</small>");
    expect(markup).not.toContain("coa_00000001");
    expect(markup).toContain('aria-label="Ballot score 884"');
    expect(markup).toContain("884");
    expect(markup).toContain("Marks established");
    expect(markup).toContain("Season wins");
    expect(markup).toContain("Record holder: ");
    expect(markup).toContain("National");
    expect(markup).toContain("highest mark");
    expect(markup).toContain(">35<");
  });

  it("states the bounded archive boundary when a selected detail has no honors or marks", () => {
    const markup = renderToStaticMarkup(
      <ArchivedSeasonDetailView
        detail={{
          ...archivedSeason,
          awards: [],
          controlledProgram: undefined,
          games: [],
          records: []
        }}
        programs={demoLeaguePrograms}
      />
    );

    expect(markup).toContain("No featured honors in this detail");
    expect(markup).toContain("complete league archive remains preserved");
    expect(markup).toContain("No record marks in this detail");
    expect(markup).toContain("Program record unavailable");
    expect(markup).toContain("No games in this archive");
    expect(markup).not.toContain("No award result was persisted");
  });

  it("opens a supplied archived detail and keeps one season tab stop", () => {
    const markup = renderToStaticMarkup(
      <HistoryView
        dashboard={dashboard}
        historyIndex={historyIndex}
        league={demoLeagueSnapshot}
        onNavigate={vi.fn()}
        onSelectSeason={vi.fn()}
        programs={demoLeaguePrograms}
        selectedSeason={archivedSeason}
      />
    );

    expect(markup.match(/role="tab"/g)).toHaveLength(4);
    expect(markup.match(/role="tab" tabindex="0"/g)).toHaveLength(2);
    expect(markup.match(/role="toolbar"/g)).toHaveLength(1);
    expect(markup.match(/aria-pressed="true" tabindex="0"/g)).toHaveLength(1);
    expect(markup).toContain("2025 detail loaded");
    expect(markup).not.toContain("Earlier seasons are not readable yet");
  });

  it("adds only the exact in-session transition receipt to season navigation", () => {
    const markup = renderToStaticMarkup(
      <HistoryView
        dashboard={dashboard}
        league={demoLeagueSnapshot}
        onNavigate={vi.fn()}
        programs={demoLeaguePrograms}
        seasonTransition={transition}
      />
    );

    expect(markup).toContain("Transition receipt");
    expect(markup).toContain(">2026<");
    expect(markup.match(/role="tab"/g)).toHaveLength(4);
    expect(markup.match(/tabindex="0"/g)).toHaveLength(2);
  });

  it("renders champion identities without exposing internal archive witnesses", () => {
    const markup = renderToStaticMarkup(
      <SeasonReceipt programs={demoLeaguePrograms} transition={transition} />
    );

    expect(markup).toContain("National champion");
    expect(markup).toContain(demoLeaguePrograms[0]!.displayName);
    expect(markup).toContain("Secondary champion");
    expect(markup).toContain(demoLeaguePrograms[1]!.displayName);
    expect(markup).toContain("Season archive</dt><dd>Saved");
    expect(markup).toContain("Record book</dt><dd>Saved");
    expect(markup).not.toContain("aaaaaaaa");
    expect(markup).not.toContain("bbbbbbbb");
    expect(markup).toContain("records the transition completed");
  });

  it("keeps unresolved program IDs out of coach-facing copy", () => {
    const markup = renderToStaticMarkup(
      <SeasonReceipt programs={[]} transition={transition} />
    );

    expect(
      markup.match(/<strong>Program name unavailable<\/strong>/g)
    ).toHaveLength(2);
    expect(markup).not.toContain(
      `Program ID · ${transition.nationalChampionProgramId}`
    );
    expect(markup).not.toContain(
      `<strong>${transition.nationalChampionProgramId}</strong>`
    );
  });
});
