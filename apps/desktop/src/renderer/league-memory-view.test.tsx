import type {
  LeagueMemoryAuthority,
  LeagueMemoryEvent,
  ProgramView
} from "@cbb/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  LeagueInboxView,
  LeagueScoresView,
  filterLeagueInboxEvents,
  filterLeagueScoreEvents,
  formatScoreDayHeader,
  isLatestLeagueMemoryPageRequest,
  leagueInboxEventOpenLabel,
  leagueMemoryEventCopy,
  leagueScoreResetPlacement,
  mergeLeagueMemoryPageEvents,
  scoreRecapAvailable
} from "./league-memory-view.js";
import { demoLeagueSnapshot } from "./league-view.js";

function program(id: string, displayName: string): ProgramView {
  return {
    id,
    locationName: displayName,
    displayName,
    shortName: displayName,
    conferenceId: "con_00000001",
    conferenceName: "Coastal",
    arenaId: `arn_${id.slice(4)}`,
    arenaName: `${displayName} Arena`,
    arenaLocation: displayName,
    arenaCapacity: 10_000,
    primaryColor: "#123456",
    secondaryColor: "#abcdef",
    rosterCount: 15
  };
}

const programs = [
  program("prg_00000001", "Atlantic State"),
  program("prg_00000002", "Coastal Tech")
];
const finalId = "lm-0123456789abcdef0123456789abcdef";
const finalEvent: LeagueMemoryEvent = {
  eventId: finalId,
  kind: "final",
  seasonId: "ssn_00002026",
  seasonYear: 2026,
  day: 42,
  sourceId: "gam_00000001",
  primaryProgramId: "prg_00000001",
  secondaryProgramId: "prg_00000002",
  homeScore: 81,
  awayScore: 74,
  poll: null,
  rank: null,
  scoreBasisPoints: null,
  programEvent: null,
  explanations: [],
  sourceDigest: "c".repeat(64)
};
const authority: LeagueMemoryAuthority = {
  schemaVersion: 1,
  revision: 2,
  authoritativeDigest: "a".repeat(64),
  currentSeasonId: "ssn_00002026",
  currentSeasonYear: 2026,
  sourceSeasonRevision: 8,
  sourceSeasonDigest: "b".repeat(64),
  seasons: [
    {
      seasonId: "ssn_00002026",
      seasonYear: 2026,
      totalEventCount: 1,
      unreadEventCount: 0,
      finalCount: 1,
      rankingCount: 0,
      programCount: 0
    },
    {
      seasonId: "ssn_00002025",
      seasonYear: 2025,
      totalEventCount: 1,
      unreadEventCount: 1,
      finalCount: 0,
      rankingCount: 1,
      programCount: 0
    }
  ]
};

describe("league memory projections", () => {
  it("offers a box score only for a controlled program's game", () => {
    expect(scoreRecapAvailable(finalEvent, "prg_00000001", true)).toBe(true);
    expect(scoreRecapAvailable(finalEvent, "prg_00000002", true)).toBe(true);
    expect(scoreRecapAvailable(finalEvent, "prg_00000003", true)).toBe(false);
    expect(scoreRecapAvailable(finalEvent, undefined, true)).toBe(false);
    expect(scoreRecapAvailable(finalEvent, "prg_00000001", false)).toBe(false);
  });
  it("derives score copy only from typed final facts and exposes archives", () => {
    expect(leagueMemoryEventCopy(finalEvent, programs)).toEqual({
      kicker: "Final",
      title: "Coastal Tech 74, Atlantic State 81",
      detail: "Season 2026 · day 42"
    });
    const markup = renderToStaticMarkup(
      <LeagueScoresView
        authority={authority}
        onLoadPage={vi.fn()}
        programs={programs}
      />
    );
    expect(markup).toContain('aria-label="Score ledger status"');
    expect(markup).toContain("League-wide finals only");
    expect(markup).toContain('aria-label="Choose score week"');
    expect(markup).toContain('aria-label="Filter scores by conference"');
    expect(markup).toContain('aria-label="Filter scores by team"');
    expect(markup).toContain('aria-label="Filter scores by matchup type"');
    expect(markup).toContain("2026 · current");
    expect(markup).toContain("2025 · archive");
    expect(markup).not.toContain("upset");
  });

  it("filters the loaded score ledger by week, conference, team, and matchup", () => {
    const otherWeek = { ...finalEvent, day: 50, eventId: "lm-other-week" };
    const nonConference = {
      ...finalEvent,
      eventId: "lm-non-conference",
      primaryProgramId: "prg_00000003"
    };
    const expandedPrograms = [
      ...programs,
      { ...program("prg_00000003", "Mountain State"), conferenceId: "con_2" }
    ];

    expect(
      filterLeagueScoreEvents(
        [finalEvent, otherWeek, nonConference],
        expandedPrograms,
        {
          conferenceId: "con_00000001",
          matchup: "conference",
          programId: "prg_00000001",
          weekStart: 42
        }
      ).map((event) => event.eventId)
    ).toEqual([finalId]);

    expect(
      filterLeagueScoreEvents(
        [finalEvent, otherWeek, nonConference],
        expandedPrograms,
        {
          conferenceId: "all",
          matchup: "nonConference",
          programId: "all",
          weekStart: 42
        }
      ).map((event) => event.eventId)
    ).toEqual(["lm-non-conference"]);
  });

  it("deduplicates page boundaries and rejects stale async responses", () => {
    const second = { ...finalEvent, eventId: "lm-second" };
    expect(
      mergeLeagueMemoryPageEvents(
        [finalEvent],
        [finalEvent, second],
        false
      ).map((event) => event.eventId)
    ).toEqual([finalId, "lm-second"]);
    expect(isLatestLeagueMemoryPageRequest(8, 7)).toBe(false);
    expect(isLatestLeagueMemoryPageRequest(8, 8)).toBe(true);
  });

  it("filters the inbox by read state, event type, and coach-facing copy", () => {
    const rankingEvent: LeagueMemoryEvent = {
      ...finalEvent,
      eventId: "lm-ranking",
      kind: "ranking",
      secondaryProgramId: null,
      homeScore: null,
      awayScore: null,
      poll: "media",
      rank: 7,
      scoreBasisPoints: 28_500,
      sourceId: "poll-media-42"
    };
    const readIds = new Set([finalEvent.eventId]);
    const programEvent: LeagueMemoryEvent = {
      ...finalEvent,
      eventId: "lm-program",
      kind: "program",
      secondaryProgramId: null,
      homeScore: null,
      awayScore: null,
      poll: null,
      rank: null,
      scoreBasisPoints: null,
      sourceId: "program-event-42",
      programEvent: "Coach hired"
    };

    expect(
      filterLeagueInboxEvents([finalEvent, rankingEvent], programs, readIds, {
        kind: "all",
        query: "",
        read: "unread"
      }).map((event) => event.eventId)
    ).toEqual(["lm-ranking"]);
    expect(
      filterLeagueInboxEvents([finalEvent, rankingEvent], programs, readIds, {
        kind: "final",
        query: "Coastal",
        read: "read"
      }).map((event) => event.eventId)
    ).toEqual([finalEvent.eventId]);
    expect(leagueMemoryEventCopy(rankingEvent, programs).detail).toBe(
      "Season 2026 · day 42"
    );
    expect(leagueInboxEventOpenLabel(finalEvent)).toBe("Open box score");
    expect(leagueInboxEventOpenLabel(rankingEvent)).toBe("Open rankings");
    expect(leagueInboxEventOpenLabel(programEvent)).toBe("Open program");
    expect(
      filterLeagueInboxEvents([finalEvent, rankingEvent], programs, new Set(), {
        kind: "all",
        programId: "prg_00000002",
        query: "",
        read: "all"
      }).map((event) => event.eventId)
    ).toEqual([finalEvent.eventId]);
  });

  it("omits the redundant status selector from the finals-only score wire", () => {
    const markup = renderToStaticMarkup(
      <LeagueScoresView
        authority={authority}
        onLoadPage={vi.fn()}
        onOpenGame={vi.fn()}
        programs={programs}
      />
    );

    expect(markup).not.toContain('aria-label="Filter scores by status"');
    expect(markup).toContain("League-wide finals only");
    expect(leagueScoreResetPlacement(false, 0)).toBeUndefined();
    expect(leagueScoreResetPlacement(true, 3)).toBe("toolbar");
    expect(leagueScoreResetPlacement(true, 0)).toBe("empty");
  });

  it("renders a bounded inbox shell without fabricated headlines", () => {
    const markup = renderToStaticMarkup(
      <LeagueInboxView
        authority={authority}
        onLoadPage={vi.fn()}
        onSetRead={vi.fn()}
        programs={programs}
      />
    );
    expect(markup).toContain(">Inbox<");
    expect(markup).toContain("Find a team or event");
    expect(markup).toContain(">Unread<");
    expect(markup).toContain("Loading league updates");
    expect(markup).not.toMatch(/newsroom|wire|exact source|sourced|dispatch/i);
    expect(markup).not.toContain(finalId);
    expect(markup).not.toContain("breaking");
  });

  it("formats weekday date headers and filters Top 25 games", () => {
    expect(formatScoreDayHeader(160, 2026)).toMatch(/^[A-Z][a-z]{2}, Nov 1$/);
    const rankedOnly = filterLeagueScoreEvents([finalEvent], programs, {
      conferenceId: "all",
      matchup: "all",
      programId: "all",
      rankedProgramIds: new Set(["prg_00000001"]),
      top25Only: true,
      weekStart: 42
    });
    expect(rankedOnly.map((event) => event.eventId)).toEqual([finalId]);

    const unrankedOnly = filterLeagueScoreEvents([finalEvent], programs, {
      conferenceId: "all",
      matchup: "all",
      programId: "all",
      rankedProgramIds: new Set(["prg_00000099"]),
      top25Only: true,
      weekStart: 42
    });
    expect(unrankedOnly).toEqual([]);
  });

  it("renders quick filter chips for All, My Team, My Conf, and Top 25", () => {
    const markup = renderToStaticMarkup(
      <LeagueScoresView
        authority={authority}
        league={demoLeagueSnapshot}
        onLoadPage={vi.fn()}
        onSelectProgram={vi.fn()}
        programs={programs}
        recapProgramId="prg_00000001"
      />
    );

    expect(markup).toContain('aria-label="Quick score filters"');
    expect(markup).toContain(">All</button>");
    expect(markup).toContain(">My Team</button>");
    expect(markup).toContain(">My Conf</button>");
    expect(markup).toContain(">Top 25</button>");
  });
});
