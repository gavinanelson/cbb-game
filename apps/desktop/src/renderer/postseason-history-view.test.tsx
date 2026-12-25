import {
  ChampionsTimeline,
  DynastyRecords,
  ProgramCareerHeader,
  ProgramGames,
  ProgramSeasonTimeline,
  Results,
  SeasonBests,
  TrophyCase,
  programHistory,
  titleLeaders,
  SelectionResult
} from "./dynasty-history.js";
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
  SeasonHonors,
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
    expect(markup).toContain(
      'role="status" data-command-state="neutral" aria-atomic="true"'
    );
    expect(markup).toContain("My Program · Seasons · 2026 Current season");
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

describe("History pages", () => {
  it("keeps the current season and other jobs out of a program’s archived totals", () => {
    const last = historyIndex.seasons[1]!;
    const seasons = [
      ...historyIndex.seasons,
      {
        ...last,
        seasonId: "2024",
        seasonYear: 2024,
        championProgramId: activeProgram.id,
        controlledProgram: { programId: activeProgram.id, wins: 29, losses: 4 }
      },
      {
        ...last,
        seasonId: "2023",
        seasonYear: 2023,
        controlledProgram: {
          programId: demoLeaguePrograms[1]!.id,
          wins: 35,
          losses: 0
        }
      }
    ];
    expect(programHistory(seasons, activeProgram.id)).toMatchObject({
      wins: 56,
      losses: 12,
      titles: 1,
      seasons: 2,
      best: { seasonYear: 2024 }
    });
    expect(titleLeaders(seasons)).toEqual([
      [demoLeaguePrograms[1]!.id, [2025, 2023]],
      [activeProgram.id, [2024]]
    ]);
    const trophies = renderToStaticMarkup(
      <TrophyCase
        dashboard={dashboard}
        archives={seasons.filter((s) => s.status === "archived")}
        program={activeProgram}
        programs={demoLeaguePrograms}
        scope="program"
        choose={vi.fn()}
      />
    );
    expect(trophies).toContain("20-win season");
    expect(trophies).toContain("Reached");
    expect(trophies).toContain("8 to go");
    expect(trophies).toContain("National champion");
    expect(trophies).toContain("2024");
    expect(trophies).not.toContain("2023");
    expect(trophies).not.toContain("Secondary champion");
  });
  it("presents year-specific awards without attributing an unaffiliated coach to the user", () => {
    const awards = (scope: "program" | "national") =>
      renderToStaticMarkup(
        <SeasonHonors
          page="Awards"
          year={2025}
          scope={scope}
          detail={archivedSeason}
          onNational={vi.fn()}
          programs={demoLeaguePrograms}
        />
      );
    expect(awards("national")).toContain("Robin Hayes");
    expect(awards("program")).not.toContain("Robin Hayes");
    expect(awards("program")).toContain("See national awards");
  });
  it("only opens detailed program finals in the national list", () => {
    const others = demoLeaguePrograms.filter((p) => p.id !== activeProgram.id);
    const game = {
      id: "cpu",
      home: others[0]!.id,
      away: others[1]!.id,
      homeScore: 70,
      awayScore: 66,
      season: dashboard.summary.seasonId,
      note: "Day 1"
    };
    const html = renderToStaticMarkup(
      <Results
        scope="national"
        dashboard={dashboard}
        games={[game, { ...game, id: "ours", away: activeProgram.id }]}
        programs={demoLeaguePrograms}
        programId={activeProgram.id}
        onOpenGame={vi.fn()}
      />
    );
    expect(html).toContain('<div class="book-row book-final">');
    expect(html.match(/<button class="book-row book-final"/g)).toHaveLength(1);
  });

  it("derives close games and team bests only from scored finals in the selected year", () => {
    const first = archivedSeason.games[0]!;
    const detail = {
      ...archivedSeason,
      games: [
        first,
        {
          ...first,
          id: "loss",
          teamScore: 65,
          opponentScore: 70,
          result: "loss" as const
        },
        { ...first, id: "won", teamScore: 88, opponentScore: 84 },
        {
          ...first,
          id: "unplayed",
          status: "scheduled" as const,
          teamScore: 100
        }
      ]
    };
    const props = {
      dashboard,
      detail,
      programs: demoLeaguePrograms,
      onOpenGame: vi.fn()
    };
    const games = renderToStaticMarkup(
      <ProgramGames {...props} programId={activeProgram.id} />
    );
    expect(games).toContain("1–1 in games decided by five or fewer points");
    expect(games).not.toContain(">100<");
    expect(games).toContain("Within 5");
    const best = renderToStaticMarkup(<SeasonBests {...props} />);
    expect(best).toContain("Most points");
    expect(best).toContain("88–84");
    expect(best).toContain("76–70");
    expect(best).not.toContain("78–72");
  });
  it("distinguishes committee order from seed and shows the first matchup even if rounds arrive out of order", () => {
    const field = tournament.bracket!;
    const firstRival = demoLeaguePrograms[2]!;
    const markup = renderToStaticMarkup(
      <SelectionResult
        tournament={{
          ...tournament,
          bracket: {
            ...field,
            regions: [
              {
                ...field.regions[0]!,
                slots: [{ seed: 11, programId: activeProgram.id }]
              }
            ],
            rounds: [
              ...field.rounds,
              { id: "opening", label: "Opening round", order: 1 }
            ],
            games: [
              ...field.games,
              {
                id: "earlier",
                roundId: "opening",
                status: "scheduled",
                slotOrder: 0,
                homeProgramId: firstRival.id,
                awayProgramId: activeProgram.id
              }
            ]
          }
        }}
        program={activeProgram}
        programs={demoLeaguePrograms}
        open={vi.fn()}
        bracket={vi.fn()}
      />
    );
    expect(markup).toContain("No. 11 seed · East");
    expect(markup).toContain("Committee rank #1");
    expect(markup).toContain("Opening round");
    expect(markup).toContain(firstRival.displayName);
    expect(markup).not.toContain("National final");
  });
  it("never presents a projected or unpublished field as a selection result", () => {
    const render = (view: TournamentHistoryView) =>
      renderToStaticMarkup(
        <SelectionResult
          tournament={view}
          programs={demoLeaguePrograms}
          program={activeProgram}
          open={vi.fn()}
          bracket={vi.fn()}
        />
      );
    expect(render({ ...tournament, selectionSnapshot: undefined })).toBe("");
    expect(render({ ...tournament, bracket: undefined })).toBe("");
    const out = render({
      ...tournament,
      selectionSnapshot: {
        ...tournament.selectionSnapshot!,
        entries: [tournament.selectionSnapshot!.entries[1]!]
      },
      bracket: { ...tournament.bracket!, regions: [], games: [] }
    });
    expect(out).toContain("missed the national field");
    expect(out).not.toContain("seed");
  });

  it("wires clickable program buttons across tournament selection, receipts, and history timelines", () => {
    const onSelectProgram = vi.fn();

    const selectionHtml = renderToStaticMarkup(
      <NationalTournamentView
        dashboard={dashboard}
        league={demoLeagueSnapshot}
        onNavigate={vi.fn()}
        onSelectProgram={onSelectProgram}
        programs={demoLeaguePrograms}
        tournament={tournament}
      />
    );
    expect(selectionHtml).toContain("season-program-line--button");
    expect(selectionHtml).toContain(
      `Open ${demoLeaguePrograms[0]!.displayName} program`
    );

    const fallbackHtml = renderToStaticMarkup(
      <NationalTournamentView
        dashboard={dashboard}
        league={demoLeagueSnapshot}
        onNavigate={vi.fn()}
        onSelectProgram={onSelectProgram}
        programs={demoLeaguePrograms}
      />
    );
    expect(fallbackHtml).toContain("season-program-line--button");

    const receiptHtml = renderToStaticMarkup(
      <SeasonReceipt
        onSelectProgram={onSelectProgram}
        programs={demoLeaguePrograms}
        transition={transition}
      />
    );
    expect(receiptHtml.match(/season-program-line--button/g)).toHaveLength(2);
  });

  it("renders Campus Hoops career header, visual trophy shelf, and chronological program & national timelines", () => {
    const archivedList = [
      {
        ...historyIndex.seasons[1]!,
        seasonId: "season-2025",
        seasonYear: 2025
      },
      {
        seasonId: "season-2024",
        seasonYear: 2024,
        status: "archived" as const,
        championProgramId: activeProgram.id,
        secondaryChampionProgramId: demoLeaguePrograms[2]!.id,
        controlledProgram: {
          programId: activeProgram.id,
          wins: 31,
          losses: 5,
          conferenceWins: 16,
          conferenceLosses: 2
        }
      }
    ];

    const careerHtml = renderToStaticMarkup(
      <ProgramCareerHeader
        archives={archivedList}
        choose={vi.fn()}
        program={activeProgram}
      />
    );
    expect(careerHtml).toContain("All-Time W–L");
    expect(careerHtml).toContain("58–13");
    expect(careerHtml).toContain("Win %");
    expect(careerHtml).toContain("National Titles");
    expect(careerHtml).toContain("Secondary Titles");
    expect(careerHtml).toContain("Seasons Coached");
    expect(careerHtml).toContain("Best Record");
    expect(careerHtml).toContain("31–5");

    const timelineHtml = renderToStaticMarkup(
      <ProgramSeasonTimeline
        activeSeasonKey="archive:season-2025"
        archives={archivedList}
        choose={vi.fn()}
        currentPhaseLabel="Conference play"
        dashboard={dashboard}
        onSelectCurrent={vi.fn()}
        onSelectProgram={vi.fn()}
        program={activeProgram}
        programs={demoLeaguePrograms}
      />
    );
    expect(timelineHtml).toContain("Season-by-season history");
    expect(timelineHtml).toContain(">Year<");
    expect(timelineHtml).toContain(">Record<");
    expect(timelineHtml).toContain(">Conf<");
    expect(timelineHtml).toContain(">Postseason / Champion<");
    expect(timelineHtml).toContain("National champion");
    expect(timelineHtml).toContain("history-school-link");

    const championsHtml = renderToStaticMarkup(
      <ChampionsTimeline
        activeSeasonKey="archive:season-2025"
        archives={archivedList}
        choose={vi.fn()}
        onSelectProgram={vi.fn()}
        program={activeProgram}
        programs={demoLeaguePrograms}
      />
    );
    expect(championsHtml).toContain("Champions timeline");
    expect(championsHtml).toContain("National Champion");
    expect(championsHtml).toContain("Secondary Champion");
    expect(championsHtml).toContain("history-school-link");

    const leadersHtml = renderToStaticMarkup(
      <DynastyRecords
        archives={archivedList}
        choose={vi.fn()}
        onSelectProgram={vi.fn()}
        program={activeProgram}
        programs={demoLeaguePrograms}
        scope="national"
      />
    );
    expect(leadersHtml).toContain("National titles by school");
    expect(leadersHtml).toContain("#1");
    expect(leadersHtml).toContain("history-school-link");

    const gamesHtml = renderToStaticMarkup(
      <Results
        dashboard={dashboard}
        games={[
          {
            id: "g-1",
            season: "season-2026",
            home: activeProgram.id,
            away: demoLeaguePrograms[1]!.id,
            homeScore: 81,
            awayScore: 77,
            note: "Day 88"
          }
        ]}
        onOpenGame={vi.fn()}
        onSelectProgram={vi.fn()}
        programId={activeProgram.id}
        programs={demoLeaguePrograms}
        scope="program"
      />
    );
    expect(gamesHtml).toContain("book-final-split");
    expect(gamesHtml).toContain("history-school-link");
    expect(gamesHtml).toContain(">Box<");

    const bestsHtml = renderToStaticMarkup(
      <SeasonBests
        dashboard={dashboard}
        detail={archivedSeason}
        onOpenGame={vi.fn()}
        onSelectProgram={vi.fn()}
        programs={demoLeaguePrograms}
      />
    );
    expect(bestsHtml).toContain("season-best-split");
    expect(bestsHtml).toContain("history-school-link");
  });
});
