import { seasonWeekStart, slateDate } from "./season-date.js";
import { PhoneFilters } from "./phone-navigation.js";
import { SeasonContext } from "./season-context.js";
import { useEffect, useMemo, useRef, useState } from "react";
import type {
  LeagueMemoryAuthority,
  LeagueMemoryEvent,
  LeagueMemoryPage,
  LeagueSnapshotView,
  ProgramView
} from "@cbb/contracts";

import { loadCoachPreferences } from "./coach-preferences.js";
import {
  loadArchivedEventIds,
  saveArchivedEventIds
} from "./inbox-archive-state.js";
import { ProgramMark } from "./program-mark.js";
import "./league-scores.css";

export interface LeagueMemoryPageInput {
  seasonId: string;
  kind?: LeagueMemoryEvent["kind"] | undefined;
  cursor?: string | undefined;
}

interface LeagueMemoryViewProps {
  authority: LeagueMemoryAuthority;
  onLoadPage: (input: LeagueMemoryPageInput) => Promise<LeagueMemoryPage>;
  programs: ProgramView[];
}

type ScoreMatchupScope = "all" | "conference" | "nonConference";
export type LeagueInboxKindFilter = "all" | LeagueMemoryEvent["kind"];
export type LeagueInboxReadFilter = "all" | "unread" | "read";
type LeagueInboxMailboxFilter = LeagueInboxReadFilter | "archived";

export interface LeagueInboxFilters {
  kind: LeagueInboxKindFilter;
  programId?: string | undefined;
  query: string;
  read: LeagueInboxReadFilter;
}

const INBOX_PAGE_SIZE = 40;

export function filterLeagueInboxEvents(
  events: LeagueMemoryEvent[],
  programs: ProgramView[],
  readEventIds: ReadonlySet<string>,
  filters: LeagueInboxFilters
): LeagueMemoryEvent[] {
  const query = filters.query.trim().toLocaleLowerCase();
  return events
    .filter((event) => {
      const isRead = readEventIds.has(event.eventId);
      if (filters.read === "read" && !isRead) return false;
      if (filters.read === "unread" && isRead) return false;
      if (filters.kind !== "all" && event.kind !== filters.kind) return false;
      if (
        filters.programId !== undefined &&
        event.primaryProgramId !== filters.programId &&
        event.secondaryProgramId !== filters.programId
      ) {
        return false;
      }
      if (query.length === 0) return true;
      const copy = leagueMemoryEventCopy(event, programs);
      return `${copy.kicker} ${copy.title} ${copy.detail}`
        .toLocaleLowerCase()
        .includes(query);
    })
    .toSorted(
      (left, right) =>
        right.day - left.day || left.eventId.localeCompare(right.eventId)
    );
}

export interface LeagueScoreFilters {
  conferenceId: string;
  matchup: ScoreMatchupScope;
  programId: string;
  rankedProgramIds?: ReadonlySet<string> | undefined;
  top25Only?: boolean | undefined;
  weekStart: number;
}

export function formatScoreDayHeader(day: number, year: number): string {
  const date = new Date(Date.UTC(year, 10, 1 + day - 160));
  return date.toLocaleDateString("en-US", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
    weekday: "short"
  });
}

export function leagueScoreResetPlacement(
  filtersActive: boolean,
  visibleEventCount: number
): "empty" | "toolbar" | undefined {
  if (!filtersActive) return undefined;
  return visibleEventCount === 0 ? "empty" : "toolbar";
}

export function scoreRecapAvailable(
  event: LeagueMemoryEvent,
  programId: string | undefined,
  hasOpenGame: boolean
): boolean {
  return (
    hasOpenGame &&
    programId !== undefined &&
    (event.primaryProgramId === programId ||
      event.secondaryProgramId === programId)
  );
}

function scorePrograms(
  event: LeagueMemoryEvent,
  programsById: ReadonlyMap<string, ProgramView>
): [ProgramView | undefined, ProgramView | undefined] {
  return [
    event.secondaryProgramId === null
      ? undefined
      : programsById.get(event.secondaryProgramId),
    programsById.get(event.primaryProgramId)
  ];
}

export function filterLeagueScoreEvents(
  events: LeagueMemoryEvent[],
  programs: ProgramView[],
  filters: LeagueScoreFilters
): LeagueMemoryEvent[] {
  const programsById = new Map(
    programs.map((program) => [program.id, program])
  );
  return events
    .filter((event) => {
      if (event.kind !== "final") return false;
      if (seasonWeekStart(event.day) !== filters.weekStart) return false;
      const [away, home] = scorePrograms(event, programsById);
      if (
        filters.programId !== "all" &&
        event.primaryProgramId !== filters.programId &&
        event.secondaryProgramId !== filters.programId
      ) {
        return false;
      }
      if (
        filters.conferenceId !== "all" &&
        away?.conferenceId !== filters.conferenceId &&
        home?.conferenceId !== filters.conferenceId
      ) {
        return false;
      }
      const isConferenceMatchup =
        away !== undefined &&
        home !== undefined &&
        away.conferenceId === home.conferenceId;
      if (filters.matchup === "conference" && !isConferenceMatchup) {
        return false;
      }
      if (filters.matchup === "nonConference" && isConferenceMatchup) {
        return false;
      }
      if (filters.top25Only) {
        const ranked = filters.rankedProgramIds;
        if (
          ranked === undefined ||
          (!ranked.has(event.primaryProgramId) &&
            (event.secondaryProgramId === null ||
              !ranked.has(event.secondaryProgramId)))
        ) {
          return false;
        }
      }
      return true;
    })
    .toSorted(
      (left, right) =>
        right.day - left.day || left.eventId.localeCompare(right.eventId)
    );
}

const DEMO_SCORE_SEASON_ID = "demo-season-2026";
const DEMO_SCORE_DIGEST = "d".repeat(64);

function buildDemoLeagueScoreEvents(
  programs: ProgramView[],
  seasonId = DEMO_SCORE_SEASON_ID,
  seasonYear = 2026
): LeagueMemoryEvent[] {
  const usablePrograms = programs.slice(0, 24);
  if (usablePrograms.length < 2) return [];

  return Array.from({ length: 28 }, (_, index) => {
    const weekOffset = index < 14 ? 36 : 29;
    const gameIndex = index % 14;
    const homeIndex =
      (gameIndex * 2 + Math.floor(gameIndex / 5)) % usablePrograms.length;
    let awayIndex = (homeIndex + 1 + (gameIndex % 4)) % usablePrograms.length;
    if (awayIndex === homeIndex)
      awayIndex = (awayIndex + 1) % usablePrograms.length;
    const home = usablePrograms[homeIndex]!;
    const away = usablePrograms[awayIndex]!;
    const homeScore = 62 + ((index * 9 + homeIndex * 3) % 27);
    const awayScore = 58 + ((index * 7 + awayIndex * 5) % 29);
    const sourceId = `demo-score-${seasonYear}-${String(index + 1).padStart(2, "0")}`;

    return {
      eventId: `lm-${sourceId}`,
      kind: "final",
      seasonId,
      seasonYear,
      day: weekOffset + (index % 7),
      sourceId,
      primaryProgramId: home.id,
      secondaryProgramId: away.id,
      homeScore,
      awayScore,
      poll: null,
      rank: null,
      scoreBasisPoints: null,
      programEvent: null,
      explanations: [],
      sourceDigest: DEMO_SCORE_DIGEST
    };
  });
}

function demoLeagueScoreAuthority(
  events: LeagueMemoryEvent[]
): LeagueMemoryAuthority {
  return {
    schemaVersion: 1,
    revision: 1,
    authoritativeDigest: DEMO_SCORE_DIGEST,
    currentSeasonId: DEMO_SCORE_SEASON_ID,
    currentSeasonYear: 2026,
    sourceSeasonRevision: 1,
    sourceSeasonDigest: DEMO_SCORE_DIGEST,
    seasons: [
      {
        seasonId: DEMO_SCORE_SEASON_ID,
        seasonYear: 2026,
        totalEventCount: events.length,
        unreadEventCount: 0,
        finalCount: events.length,
        rankingCount: 0,
        programCount: 0
      }
    ]
  };
}

const demoPlayerNames = [
  ["Marcus Cole", "Tariq Benton", "Jalen Okafor", "Amir Bell", "DeShawn Price"],
  ["Isaiah Bell", "Nolan Price", "Devin Cross", "Omar Willis", "Grant Silva"]
] as const;
const demoScoringShares = [0.29, 0.23, 0.19, 0.16, 0.13] as const;

function DemoLeagueScoreRecap({
  event,
  onClose,
  programsById
}: {
  event: LeagueMemoryEvent;
  onClose: () => void;
  programsById: ReadonlyMap<string, ProgramView>;
}): React.JSX.Element {
  const away =
    event.secondaryProgramId === null
      ? undefined
      : programsById.get(event.secondaryProgramId);
  const home = programsById.get(event.primaryProgramId);
  const teamRows = [
    { program: away, score: event.awayScore ?? 0, seed: 3 },
    { program: home, score: event.homeScore ?? 0, seed: 7 }
  ];
  const teamPlayerPoints = teamRows.map(({ score }) => {
    const points = demoScoringShares.map((share) => Math.floor(score * share));
    const finalPlayerIndex = points.length - 1;
    points[finalPlayerIndex] =
      (points[finalPlayerIndex] ?? 0) +
      score -
      points.reduce((total, playerPoints) => total + playerPoints, 0);
    return points;
  });

  useEffect(() => {
    function closeOnEscape(keyboardEvent: KeyboardEvent): void {
      if (keyboardEvent.key === "Escape") onClose();
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  return (
    <div className="league-score-recap" role="presentation">
      <button
        aria-label="Close box score"
        className="league-score-recap__backdrop"
        onClick={onClose}
        type="button"
      />
      <section
        aria-labelledby="league-score-recap-title"
        aria-modal="true"
        className="league-score-recap__dialog"
        role="dialog"
      >
        <header>
          <div>
            <span className="section-kicker">
              {slateDate(event.day, event.seasonYear)} · Final
            </span>
            <h2 id="league-score-recap-title">
              {away?.displayName ?? "Visitor"} at {home?.displayName ?? "Home"}
            </h2>
          </div>
          <button aria-label="Close box score" onClick={onClose} type="button">
            Close
          </button>
        </header>

        <div className="league-score-recap__scoreline">
          {teamRows.map(({ program, score }, index) => (
            <div
              data-winner={
                score > (teamRows[index === 0 ? 1 : 0]?.score ?? score)
              }
              key={program?.id ?? index}
            >
              <ProgramMark
                decorative
                displayName={program?.displayName ?? "Unknown program"}
                programId={program?.id}
              />
              <span>
                <strong>{program?.displayName ?? "Unknown program"}</strong>
                <small>{index === 0 ? "Visitor" : "Home"}</small>
              </span>
              <b>{score}</b>
            </div>
          ))}
        </div>

        <div className="league-score-recap__teams">
          {teamRows.map(({ program, seed }, teamIndex) => (
            <section key={program?.id ?? teamIndex}>
              <header>
                <strong>{program?.shortName ?? "Team"}</strong>
                <span>Player scoring</span>
              </header>
              <div className="league-score-recap__columns" aria-hidden="true">
                <span>Player</span>
                <span>MIN</span>
                <span>PTS</span>
                <span>REB</span>
                <span>AST</span>
              </div>
              <ol>
                {demoPlayerNames[teamIndex]!.map((name, playerIndex) => {
                  const points = teamPlayerPoints[teamIndex]![playerIndex]!;
                  return (
                    <li key={name}>
                      <strong>{name}</strong>
                      <span>{32 - playerIndex * 3}</span>
                      <b>{points}</b>
                      <span>{3 + ((seed + playerIndex * 2) % 7)}</span>
                      <span>{1 + ((seed + playerIndex) % 6)}</span>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>
        <footer>
          Exhibition box score · This preview does not modify a dynasty save.
        </footer>
      </section>
    </div>
  );
}

export function DemoLeagueScoresView({
  league,
  onOpenTournament,
  onSelectProgram,
  programs,
  recapProgramId
}: {
  league?: LeagueSnapshotView | undefined;
  onOpenTournament?: (() => void) | undefined;
  onSelectProgram?: ((programId: string) => void) | undefined;
  programs: ProgramView[];
  recapProgramId?: string | undefined;
}): React.JSX.Element {
  const events = useMemo(
    () => buildDemoLeagueScoreEvents(programs),
    [programs]
  );
  const authority = useMemo(() => demoLeagueScoreAuthority(events), [events]);
  const programsById = useMemo(
    () => new Map(programs.map((program) => [program.id, program])),
    [programs]
  );
  const [selectedEvent, setSelectedEvent] = useState<LeagueMemoryEvent>();
  const loadDemoPage = useMemo(
    () =>
      async (input: LeagueMemoryPageInput): Promise<LeagueMemoryPage> => ({
        authority,
        selectedSeasonId: input.seasonId,
        kind: input.kind ?? null,
        events: events.filter(
          (event) => input.kind === undefined || event.kind === input.kind
        ),
        readEventIds: [],
        totalEventCount: events.length,
        unreadEventCount: 0,
        nextCursor: null
      }),
    [authority, events]
  );

  return (
    <>
      <LeagueScoresView
        authority={authority}
        league={league}
        onLoadPage={loadDemoPage}
        onOpenGame={(gameId) =>
          setSelectedEvent(events.find((event) => event.sourceId === gameId))
        }
        onOpenTournament={onOpenTournament}
        onSelectProgram={onSelectProgram}
        programs={programs}
        recapProgramId={recapProgramId}
      />
      {selectedEvent !== undefined && (
        <DemoLeagueScoreRecap
          event={selectedEvent}
          onClose={() => setSelectedEvent(undefined)}
          programsById={programsById}
        />
      )}
    </>
  );
}

export function LeagueScoresUnavailableView({
  loading = false
}: {
  loading?: boolean | undefined;
}): React.JSX.Element {
  return (
    <section
      className="dashboard-panel league-memory-scores"
      data-league-memory-scores
    >
      <div className="league-score-empty" role={loading ? "status" : "alert"}>
        <strong>
          {loading ? "Loading league scores…" : "League scores unavailable"}
        </strong>
        {!loading && <span>Open Schedule for your team’s results.</span>}
      </div>
    </section>
  );
}

export function mergeLeagueMemoryPageEvents(
  current: LeagueMemoryEvent[],
  incoming: LeagueMemoryEvent[],
  initial: boolean
): LeagueMemoryEvent[] {
  if (initial) return incoming;
  const seen = new Set(current.map((event) => event.eventId));
  return [...current, ...incoming.filter((event) => !seen.has(event.eventId))];
}

export function isLatestLeagueMemoryPageRequest(
  latestToken: number,
  responseToken: number
): boolean {
  return latestToken === responseToken;
}

function programFor(
  programs: ProgramView[],
  programId: string
): ProgramView | undefined {
  return programs.find((program) => program.id === programId);
}

function programName(
  programs: ProgramView[],
  programId: string | null
): string {
  if (programId === null) return "Unknown program";
  return programFor(programs, programId)?.displayName ?? "Unknown program";
}

function pollName(poll: LeagueMemoryEvent["poll"]): string {
  switch (poll) {
    case "media":
      return "Media";
    case "coaches":
      return "Coaches";
    case "analytics":
      return "Analytics";
    case "tournamentResume":
      return "Tournament resume";
    default:
      return "Poll";
  }
}

export function leagueMemoryEventCopy(
  event: LeagueMemoryEvent,
  programs: ProgramView[]
): { kicker: string; title: string; detail: string } {
  if (event.kind === "final") {
    return {
      kicker: "Final",
      title: `${programName(programs, event.secondaryProgramId)} ${event.awayScore ?? "—"}, ${programName(programs, event.primaryProgramId)} ${event.homeScore ?? "—"}`,
      detail: `Season ${event.seasonYear} · day ${event.day}`
    };
  }
  if (event.kind === "ranking") {
    return {
      kicker: `${pollName(event.poll)} poll`,
      title: `${programName(programs, event.primaryProgramId)} is #${event.rank ?? "—"}`,
      detail: `Season ${event.seasonYear} · day ${event.day}`
    };
  }
  return {
    kicker: "Program record",
    title: event.programEvent ?? "Program event",
    detail:
      event.explanations.length === 0
        ? `Season ${event.seasonYear} · day ${event.day}`
        : `Season ${event.seasonYear} · day ${event.day} · ${event.explanations.join(" · ")}`
  };
}

export function leagueInboxEventOpenLabel(
  event: LeagueMemoryEvent
): "Open box score" | "Open program" | "Open rankings" {
  if (event.kind === "final") return "Open box score";
  if (event.kind === "ranking") return "Open rankings";
  return "Open program";
}

function SeasonSelect({
  authority,
  onChange,
  selectedSeasonId
}: {
  authority: LeagueMemoryAuthority;
  onChange: (seasonId: string) => void;
  selectedSeasonId: string;
}): React.JSX.Element {
  return (
    <label className="league-memory-season-select">
      <span>Season source</span>
      <select
        onChange={(event) => onChange(event.currentTarget.value)}
        value={selectedSeasonId}
      >
        {authority.seasons.map((season) => (
          <option key={season.seasonId} value={season.seasonId}>
            {season.seasonYear}
            {season.seasonId === authority.currentSeasonId
              ? " · current"
              : " · archive"}
          </option>
        ))}
      </select>
    </label>
  );
}

function useLeagueMemoryPage(
  authority: LeagueMemoryAuthority,
  kind: LeagueMemoryEvent["kind"] | undefined,
  onLoadPage: LeagueMemoryViewProps["onLoadPage"]
) {
  const [selectedSeasonId, setSelectedSeasonId] = useState(
    authority.currentSeasonId
  );
  const [page, setPage] = useState<LeagueMemoryPage>();
  const [events, setEvents] = useState<LeagueMemoryEvent[]>([]);
  const [readEventIds, setReadEventIds] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading"
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const requestToken = useRef(0);

  async function load(seasonId: string, cursor?: string): Promise<void> {
    const token = requestToken.current + 1;
    requestToken.current = token;
    const initial = cursor === undefined;
    if (initial) {
      setStatus("loading");
      setLoadMoreError(false);
    } else {
      setLoadingMore(true);
      setLoadMoreError(false);
    }
    try {
      const next = await onLoadPage({ seasonId, kind, cursor });
      if (!isLatestLeagueMemoryPageRequest(requestToken.current, token)) return;
      setPage(next);
      setEvents((current) =>
        mergeLeagueMemoryPageEvents(current, next.events, initial)
      );
      setReadEventIds((current) => {
        const merged = initial ? new Set<string>() : new Set(current);
        for (const eventId of next.readEventIds) merged.add(eventId);
        return merged;
      });
      setStatus("ready");
    } catch {
      if (!isLatestLeagueMemoryPageRequest(requestToken.current, token)) return;
      if (initial) setStatus("error");
      else setLoadMoreError(true);
    } finally {
      if (requestToken.current === token) setLoadingMore(false);
    }
  }

  useEffect(() => {
    const selectedExists = authority.seasons.some(
      (season) => season.seasonId === selectedSeasonId
    );
    const nextSeasonId = selectedExists
      ? selectedSeasonId
      : authority.currentSeasonId;
    if (!selectedExists) setSelectedSeasonId(nextSeasonId);
    void load(nextSeasonId);
    // Read/unread mutations advance the authority revision, but they do not
    // change the sourced event ledger. Local optimistic read state keeps this
    // view current without reloading the whole page after every click.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authority.sourceSeasonRevision, selectedSeasonId, kind]);

  return {
    events,
    loadingMore,
    loadMoreError,
    clearLoadMoreError: () => setLoadMoreError(false),
    loadMore: () =>
      page?.nextCursor === null || page?.nextCursor === undefined
        ? Promise.resolve()
        : load(selectedSeasonId, page.nextCursor),
    page,
    readEventIds,
    selectedSeasonId,
    setReadEventIds,
    setSelectedSeasonId: (seasonId: string) => {
      requestToken.current += 1;
      setPage(undefined);
      setEvents([]);
      setReadEventIds(new Set());
      setStatus("loading");
      setLoadingMore(false);
      setLoadMoreError(false);
      setSelectedSeasonId(seasonId);
    },
    status
  };
}

export function LeagueScoresView({
  authority,
  league,
  onLoadPage,
  onOpenGame,
  onOpenTournament,
  onSelectProgram,
  programs,
  recapProgramId
}: LeagueMemoryViewProps & {
  league?: LeagueSnapshotView | undefined;
  onOpenGame?: ((gameId: string, seasonId: string) => void) | undefined;
  onOpenTournament?: (() => void) | undefined;
  onSelectProgram?: ((programId: string) => void) | undefined;
  recapProgramId?: string | undefined;
}): React.JSX.Element {
  const memory = useLeagueMemoryPage(authority, "final", onLoadPage);
  const [selectedConferenceId, setSelectedConferenceId] = useState("all");
  const [selectedProgramId, setSelectedProgramId] = useState("all");
  const [matchup, setMatchup] = useState<ScoreMatchupScope>("all");
  const [top25Only, setTop25Only] = useState(false);
  const [selectedWeekStart, setSelectedWeekStart] = useState<number>();
  const [previousWeekFrom, setPreviousWeekFrom] = useState<number>();
  const programsById = useMemo(
    () => new Map(programs.map((program) => [program.id, program])),
    [programs]
  );
  const rankByProgramId = useMemo(
    () =>
      new Map(
        (league?.polls.media ?? []).map(
          (entry) => [entry.programId, entry.rank] as const
        )
      ),
    [league]
  );
  const rankedProgramIds = useMemo(
    () => new Set(rankByProgramId.keys()),
    [rankByProgramId]
  );
  const userConferenceId =
    recapProgramId === undefined
      ? undefined
      : programsById.get(recapProgramId)?.conferenceId;
  const conferences = useMemo(
    () =>
      Array.from(
        new Map(
          programs.map((program) => [
            program.conferenceId,
            program.conferenceName
          ])
        )
      ).toSorted((left, right) => left[1].localeCompare(right[1])),
    [programs]
  );
  const scoreWeeks = useMemo(
    () =>
      Array.from(
        new Set(memory.events.map((event) => seasonWeekStart(event.day)))
      ).toSorted((left, right) => left - right),
    [memory.events]
  );
  const latestWeekStart = scoreWeeks.at(-1);

  useEffect(() => {
    if (
      latestWeekStart !== undefined &&
      (selectedWeekStart === undefined ||
        !scoreWeeks.includes(selectedWeekStart))
    ) {
      setSelectedWeekStart(latestWeekStart);
    }
  }, [latestWeekStart, scoreWeeks, selectedWeekStart]);

  // Older pages may contain more finals from the current week. Keep loading
  // until the preceding week is found or the ledger is exhausted.
  useEffect(() => {
    if (previousWeekFrom === undefined || memory.loadingMore) return;
    const previous = scoreWeeks
      .filter((week) => week < previousWeekFrom)
      .at(-1);
    if (previous !== undefined) {
      setSelectedWeekStart(previous);
      setPreviousWeekFrom(undefined);
    } else if (memory.loadMoreError || !memory.page?.nextCursor) {
      setPreviousWeekFrom(undefined);
    } else {
      void memory.loadMore();
    }
    // The page cursor and loading state advance after each request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    previousWeekFrom,
    scoreWeeks,
    memory.loadingMore,
    memory.loadMoreError,
    memory.page
  ]);

  const weekIndex = Math.max(
    0,
    scoreWeeks.indexOf(selectedWeekStart ?? latestWeekStart ?? 1)
  );
  const activeWeekStart = scoreWeeks[weekIndex] ?? 1;
  const visibleEvents = filterLeagueScoreEvents(memory.events, programs, {
    conferenceId: selectedConferenceId,
    matchup,
    programId: selectedProgramId,
    rankedProgramIds,
    top25Only,
    weekStart: activeWeekStart
  });
  const eventsByDay = new Map<number, LeagueMemoryEvent[]>();
  for (const event of visibleEvents) {
    const dayEvents = eventsByDay.get(event.day) ?? [];
    dayEvents.push(event);
    eventsByDay.set(event.day, dayEvents);
  }
  const activeWeekEnd = activeWeekStart + 6;
  const scoreYear =
    authority.seasons.find(
      (season) => season.seasonId === memory.selectedSeasonId
    )?.seasonYear ?? authority.currentSeasonYear;
  const dateRange =
    slateDate(activeWeekStart, scoreYear) +
    " – " +
    slateDate(activeWeekEnd, scoreYear);
  const filtersActive =
    selectedConferenceId !== "all" ||
    selectedProgramId !== "all" ||
    matchup !== "all" ||
    top25Only;
  const resetPlacement = leagueScoreResetPlacement(
    filtersActive,
    visibleEvents.length
  );

  const activeQuickChip: "all" | "myTeam" | "myConf" | "top25" | "custom" =
    !filtersActive
      ? "all"
      : top25Only &&
          selectedConferenceId === "all" &&
          selectedProgramId === "all" &&
          matchup === "all"
        ? "top25"
        : recapProgramId !== undefined &&
            selectedProgramId === recapProgramId &&
            selectedConferenceId === "all" &&
            matchup === "all" &&
            !top25Only
          ? "myTeam"
          : userConferenceId !== undefined &&
              selectedConferenceId === userConferenceId &&
              selectedProgramId === "all" &&
              matchup === "all" &&
              !top25Only
            ? "myConf"
            : "custom";

  function resetScoreFilters(): void {
    setSelectedConferenceId("all");
    setSelectedProgramId("all");
    setMatchup("all");
    setTop25Only(false);
  }

  function applyQuickChip(chip: "all" | "myTeam" | "myConf" | "top25"): void {
    if (chip === "all") {
      resetScoreFilters();
      return;
    }
    if (chip === "myTeam" && recapProgramId !== undefined) {
      setSelectedProgramId(recapProgramId);
      setSelectedConferenceId("all");
      setMatchup("all");
      setTop25Only(false);
      return;
    }
    if (chip === "myConf" && userConferenceId !== undefined) {
      setSelectedConferenceId(userConferenceId);
      setSelectedProgramId("all");
      setMatchup("all");
      setTop25Only(false);
      return;
    }
    if (chip === "top25" && rankByProgramId.size > 0) {
      setSelectedConferenceId("all");
      setSelectedProgramId("all");
      setMatchup("all");
      setTop25Only(true);
    }
  }

  return (
    <section
      className="dashboard-panel league-memory-scores"
      data-league-memory-scores
    >
      <SeasonContext label="Score ledger status">
        <span>League-wide finals only</span>
        <span>{scoreYear}</span>
        <span>
          {visibleEvents.length} of {memory.events.length} loaded finals
        </span>
      </SeasonContext>

      <div className="league-score-weekrail" aria-label="Score week">
        <button
          aria-label="Previous score week"
          disabled={
            scoreWeeks.length === 0 ||
            memory.loadingMore ||
            (weekIndex === 0 && !memory.page?.nextCursor)
          }
          onClick={() => {
            const previous = scoreWeeks[weekIndex - 1];
            if (previous !== undefined) setSelectedWeekStart(previous);
            else if (memory.page?.nextCursor) {
              memory.clearLoadMoreError();
              setPreviousWeekFrom(activeWeekStart);
            }
          }}
          type="button"
        >
          <span aria-hidden="true">‹</span>
          <span className="score-week-label">Prev</span>
        </button>
        <label>
          <span>
            <strong>
              {scoreWeeks.length === 0 ? "No completed week" : dateRange}
            </strong>
            <small>
              {scoreWeeks.length === 0
                ? "Advance until a final is recorded"
                : `Week ${Math.floor(activeWeekStart / 7) + 1} · ${memory.selectedSeasonId === authority.currentSeasonId ? "current season" : "archive"}`}
            </small>
          </span>
          <input
            aria-label="Choose score week"
            aria-valuetext={dateRange}
            disabled={scoreWeeks.length <= 1}
            max={Math.max(0, scoreWeeks.length - 1)}
            min={0}
            onChange={(event) => {
              const next = scoreWeeks[Number(event.currentTarget.value)];
              if (next !== undefined) setSelectedWeekStart(next);
            }}
            step={1}
            type="range"
            value={weekIndex}
          />
        </label>
        <button
          aria-label="Next score week"
          disabled={
            scoreWeeks.length === 0 || weekIndex >= scoreWeeks.length - 1
          }
          onClick={() => {
            const next = scoreWeeks[weekIndex + 1];
            if (next !== undefined) setSelectedWeekStart(next);
          }}
          type="button"
        >
          <span className="score-week-label">Next</span>
          <span aria-hidden="true">›</span>
        </button>
      </div>

      <div
        aria-label="Quick score filters"
        className="league-score-quickchips"
        role="group"
      >
        <button
          aria-pressed={activeQuickChip === "all"}
          className={activeQuickChip === "all" ? "is-active" : undefined}
          onClick={() => applyQuickChip("all")}
          type="button"
        >
          All
        </button>
        {recapProgramId !== undefined && (
          <button
            aria-pressed={activeQuickChip === "myTeam"}
            className={activeQuickChip === "myTeam" ? "is-active" : undefined}
            onClick={() => applyQuickChip("myTeam")}
            type="button"
          >
            My Team
          </button>
        )}
        {userConferenceId !== undefined && (
          <button
            aria-pressed={activeQuickChip === "myConf"}
            className={activeQuickChip === "myConf" ? "is-active" : undefined}
            onClick={() => applyQuickChip("myConf")}
            type="button"
          >
            My Conf
          </button>
        )}
        {rankByProgramId.size > 0 && (
          <button
            aria-pressed={activeQuickChip === "top25"}
            className={activeQuickChip === "top25" ? "is-active" : undefined}
            onClick={() => applyQuickChip("top25")}
            type="button"
          >
            Top 25
          </button>
        )}
      </div>

      <PhoneFilters
        label={filtersActive ? "More filters · active" : "More filters"}
      >
        <div className="league-score-filters" aria-label="Score filters">
          <SeasonSelect
            authority={authority}
            onChange={(seasonId) => {
              setSelectedWeekStart(undefined);
              setPreviousWeekFrom(undefined);
              resetScoreFilters();
              memory.setSelectedSeasonId(seasonId);
            }}
            selectedSeasonId={memory.selectedSeasonId}
          />
          <label>
            <span>Conference</span>
            <select
              aria-label="Filter scores by conference"
              onChange={(event) => {
                setSelectedConferenceId(event.currentTarget.value);
                setTop25Only(false);
              }}
              value={selectedConferenceId}
            >
              <option value="all">All conferences</option>
              {conferences.map(([conferenceId, conferenceName]) => (
                <option key={conferenceId} value={conferenceId}>
                  {conferenceName}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Team</span>
            <select
              aria-label="Filter scores by team"
              onChange={(event) => {
                setSelectedProgramId(event.currentTarget.value);
                setTop25Only(false);
              }}
              value={selectedProgramId}
            >
              <option value="all">All teams</option>
              {programs
                .toSorted((left, right) =>
                  left.displayName.localeCompare(right.displayName)
                )
                .map((program) => (
                  <option key={program.id} value={program.id}>
                    {program.displayName}
                  </option>
                ))}
            </select>
          </label>
          <label>
            <span>Matchup</span>
            <select
              aria-label="Filter scores by matchup type"
              onChange={(event) =>
                setMatchup(event.currentTarget.value as ScoreMatchupScope)
              }
              value={matchup}
            >
              <option value="all">All matchups</option>
              <option value="conference">Same conference</option>
              <option value="nonConference">Non-conference</option>
            </select>
          </label>
          <div className="league-score-filter-actions">
            {resetPlacement === "toolbar" && (
              <button
                className="text-button"
                onClick={resetScoreFilters}
                type="button"
              >
                Reset filters
              </button>
            )}
            {onOpenTournament !== undefined && (
              <button
                className="text-button"
                onClick={onOpenTournament}
                type="button"
              >
                Tournament bracket →
              </button>
            )}
          </div>
        </div>
      </PhoneFilters>
      {memory.status === "loading" && memory.events.length === 0 ? (
        <div className="league-score-empty" role="status">
          <strong>Loading the score wire…</strong>
          <span>Loading saved finals for this season.</span>
        </div>
      ) : memory.status === "error" ? (
        <div className="league-score-empty" role="alert">
          <strong>Scores could not be loaded safely.</strong>
          <span>
            The visible save state has not been replaced with guesses.
          </span>
        </div>
      ) : scoreWeeks.length === 0 ? (
        <div className="league-score-empty" role="status">
          <strong>No finals are recorded for this season.</strong>
          <span>Advance the calendar until games are complete.</span>
        </div>
      ) : visibleEvents.length === 0 ? (
        <div className="league-score-empty" role="status">
          <strong>No games match this week and filter set.</strong>
          <span>Move the week rail or clear the league filters.</span>
          {resetPlacement === "empty" && (
            <button onClick={resetScoreFilters} type="button">
              Clear filters
            </button>
          )}
        </div>
      ) : (
        <div className="league-score-days">
          {Array.from(eventsByDay.entries()).map(([day, events]) => (
            <section className="league-score-day" key={day}>
              <header>
                <time>{formatScoreDayHeader(day, scoreYear)}</time>
                <span>
                  {events.length} {events.length === 1 ? "final" : "finals"}
                </span>
              </header>
              <ol className="league-score-list league-score-ledger">
                {events.map((event) => {
                  const [away, home] = scorePrograms(event, programsById);
                  const awayWon =
                    event.awayScore !== null &&
                    event.homeScore !== null &&
                    event.awayScore > event.homeScore;
                  const homeWon =
                    event.awayScore !== null &&
                    event.homeScore !== null &&
                    event.homeScore > event.awayScore;
                  const awayIsUser =
                    recapProgramId !== undefined && away?.id === recapProgramId;
                  const homeIsUser =
                    recapProgramId !== undefined && home?.id === recapProgramId;
                  const isUserGame = awayIsUser || homeIsUser;
                  const recapAvailable = scoreRecapAvailable(
                    event,
                    recapProgramId,
                    onOpenGame !== undefined
                  );
                  const awayRank = away
                    ? rankByProgramId.get(away.id)
                    : undefined;
                  const homeRank = home
                    ? rankByProgramId.get(home.id)
                    : undefined;
                  const matchupLabel = `${away?.displayName ?? "away program"}${awayIsUser ? " (your team)" : ""} at ${home?.displayName ?? "home program"}${homeIsUser ? " (your team)" : ""}`;
                  const rows = [
                    {
                      isUser: awayIsUser,
                      program: away,
                      rank: awayRank,
                      score: event.awayScore,
                      won: awayWon
                    },
                    {
                      isUser: homeIsUser,
                      program: home,
                      rank: homeRank,
                      score: event.homeScore,
                      won: homeWon
                    }
                  ];

                  return (
                    <li
                      className={`league-score-item${isUserGame ? " is-user-affiliated" : ""}`}
                      data-game-id={event.sourceId}
                      data-user-affiliation={isUserGame || undefined}
                      key={event.eventId}
                    >
                      <article className="league-score-card">
                        <div className="league-score-card__teams">
                          {rows.map((row, rowIndex) => {
                            const teamName =
                              row.program?.displayName ?? "Unknown program";
                            const shortName =
                              row.program?.shortName ?? teamName;
                            return (
                              <div
                                className="league-score-card__row"
                                data-winner={row.won}
                                key={row.program?.id ?? rowIndex}
                              >
                                <ProgramMark
                                  decorative
                                  displayName={teamName}
                                  programId={row.program?.id}
                                />
                                <div className="league-score-card__team-info">
                                  <div className="league-score-card__team-line">
                                    {row.rank !== undefined && (
                                      <span className="league-score-card__rank">
                                        #{row.rank}
                                      </span>
                                    )}
                                    {row.program !== undefined &&
                                    onSelectProgram !== undefined ? (
                                      <button
                                        aria-label={`Open ${teamName} program`}
                                        className="league-score-card__team-btn"
                                        onClick={() =>
                                          onSelectProgram(row.program!.id)
                                        }
                                        type="button"
                                      >
                                        <span className="league-score-card__name-wide">
                                          {teamName}
                                        </span>
                                        <span className="league-score-card__name-compact">
                                          {shortName}
                                        </span>
                                      </button>
                                    ) : (
                                      <strong className="league-score-card__team-name">
                                        <span className="league-score-card__name-wide">
                                          {teamName}
                                        </span>
                                        <span className="league-score-card__name-compact">
                                          {shortName}
                                        </span>
                                      </strong>
                                    )}
                                  </div>
                                  {row.isUser && (
                                    <small className="league-score-card__user-tag">
                                      Your team
                                    </small>
                                  )}
                                </div>
                                <b className="league-score-card__score">
                                  {row.score ?? "—"}
                                </b>
                              </div>
                            );
                          })}
                        </div>
                        <div className="league-score-card__meta">
                          <span className="league-score-card__status">
                            Final
                          </span>
                          {recapAvailable ? (
                            <button
                              aria-label={`Open box score for ${matchupLabel}`}
                              className="league-score-card__box-btn league-score-ledger__game"
                              onClick={() =>
                                onOpenGame?.(event.sourceId, event.seasonId)
                              }
                              type="button"
                            >
                              Box score <span aria-hidden="true">→</span>
                            </button>
                          ) : null}
                        </div>
                      </article>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>
      )}
      {memory.page?.nextCursor !== null &&
        memory.page?.nextCursor !== undefined && (
          <button
            className="button button--secondary league-memory-load-more"
            disabled={memory.loadingMore}
            onClick={() => void memory.loadMore()}
            type="button"
          >
            {memory.loadingMore ? "Loading…" : "Load more finals"}
          </button>
        )}
      {memory.loadMoreError && (
        <p className="league-memory-feed__error" role="alert">
          More finals could not be loaded; the visible scores are unchanged.
        </p>
      )}
    </section>
  );
}

export function LeagueInboxView({
  activeProgramId,
  authority,
  onLoadPage,
  onOpenEvent,
  onSetRead,
  programs
}: LeagueMemoryViewProps & {
  activeProgramId?: string | undefined;
  onOpenEvent?: ((event: LeagueMemoryEvent) => void) | undefined;
  onSetRead: (eventId: string, read: boolean) => Promise<void>;
}): React.JSX.Element {
  const memory = useLeagueMemoryPage(authority, undefined, onLoadPage);
  const [pendingEventIds, setPendingEventIds] = useState<Set<string>>(
    new Set()
  );
  const [readError, setReadError] = useState<string>();
  const [kindFilter, setKindFilter] = useState<LeagueInboxKindFilter>("all");
  const [mailboxFilter, setMailboxFilter] = useState<LeagueInboxMailboxFilter>(
    () => loadCoachPreferences().inboxDefault
  );
  const [archivedEventIds, setArchivedEventIds] = useState<Set<string>>(() =>
    loadArchivedEventIds(authority.currentSeasonId)
  );
  const [scope, setScope] = useState<"program" | "league">(() =>
    activeProgramId === undefined ? "league" : "program"
  );
  const [query, setQuery] = useState("");
  const [visibleLimit, setVisibleLimit] = useState(INBOX_PAGE_SIZE);
  useEffect(() => {
    setArchivedEventIds(loadArchivedEventIds(memory.selectedSeasonId));
  }, [memory.selectedSeasonId]);
  const visibleEvents = useMemo(
    () =>
      filterLeagueInboxEvents(memory.events, programs, memory.readEventIds, {
        kind: kindFilter,
        ...(scope === "program" && activeProgramId !== undefined
          ? { programId: activeProgramId }
          : {}),
        query,
        read: mailboxFilter === "archived" ? "all" : mailboxFilter
      }).filter((event) =>
        mailboxFilter === "archived"
          ? archivedEventIds.has(event.eventId)
          : !archivedEventIds.has(event.eventId)
      ),
    [
      activeProgramId,
      kindFilter,
      archivedEventIds,
      mailboxFilter,
      memory.events,
      memory.readEventIds,
      programs,
      query,
      scope
    ]
  );
  const unreadLoadedCount = useMemo(
    () =>
      memory.events.reduce(
        (count, event) =>
          count +
          (memory.readEventIds.has(event.eventId) ||
          archivedEventIds.has(event.eventId)
            ? 0
            : 1),
        0
      ),
    [archivedEventIds, memory.events, memory.readEventIds]
  );
  const loadedKindCounts = useMemo(
    () => ({
      finals: memory.events.filter((event) => event.kind === "final").length,
      news: memory.events.filter((event) => event.kind === "program").length,
      polls: memory.events.filter((event) => event.kind === "ranking").length
    }),
    [memory.events]
  );
  const displayedEvents = visibleEvents.slice(0, visibleLimit);
  const eventsByDay = useMemo(() => {
    const grouped = new Map<number, LeagueMemoryEvent[]>();
    for (const event of displayedEvents) {
      const dayEvents = grouped.get(event.day) ?? [];
      dayEvents.push(event);
      grouped.set(event.day, dayEvents);
    }
    return Array.from(grouped.entries());
  }, [displayedEvents]);
  const filtersActive =
    kindFilter !== "all" || mailboxFilter !== "unread" || query.trim() !== "";

  function resetVisibleRange(): void {
    setVisibleLimit(INBOX_PAGE_SIZE);
  }

  function changeArchiveState(eventId: string, archived: boolean): void {
    setArchivedEventIds((current) => {
      const next = new Set(current);
      if (archived) next.add(eventId);
      else next.delete(eventId);
      saveArchivedEventIds(memory.selectedSeasonId, next);
      return next;
    });
  }

  async function changeReadState(
    eventId: string,
    read: boolean
  ): Promise<void> {
    const wasRead = memory.readEventIds.has(eventId);
    memory.setReadEventIds((current) => {
      const next = new Set(current);
      if (read) next.add(eventId);
      else next.delete(eventId);
      return next;
    });
    setPendingEventIds((current) => new Set(current).add(eventId));
    setReadError(undefined);
    try {
      await onSetRead(eventId, read);
    } catch {
      memory.setReadEventIds((current) => {
        const next = new Set(current);
        if (wasRead) next.add(eventId);
        else next.delete(eventId);
        return next;
      });
      setReadError(
        "Read state could not be saved. The event remains unchanged."
      );
    } finally {
      setPendingEventIds((current) => {
        const next = new Set(current);
        next.delete(eventId);
        return next;
      });
    }
  }

  return (
    <section
      className="dashboard-panel league-memory-inbox"
      data-league-memory-inbox
    >
      <header className="league-memory-scores__header">
        <div className="league-memory-scores__identity">
          <span className="section-kicker">League · news</span>
          <div>
            <h2>Inbox</h2>
            <p>
              Review league results, poll movement, and program news. Open any
              item for the full detail.
            </p>
          </div>
        </div>
        <div className="league-inbox-header-tools">
          <dl
            aria-label="Loaded inbox summary"
            className="league-inbox-summary"
          >
            <div>
              <dt>Unread</dt>
              <dd>{unreadLoadedCount}</dd>
            </div>
            <div>
              <dt>Finals</dt>
              <dd>{loadedKindCounts.finals}</dd>
            </div>
            <div>
              <dt>Polls / news</dt>
              <dd>
                {loadedKindCounts.polls} / {loadedKindCounts.news}
              </dd>
            </div>
          </dl>
          <SeasonSelect
            authority={authority}
            onChange={memory.setSelectedSeasonId}
            selectedSeasonId={memory.selectedSeasonId}
          />
        </div>
      </header>
      {activeProgramId !== undefined && (
        <nav aria-label="Inbox scope" className="league-inbox-scope">
          <button
            aria-pressed={scope === "program"}
            onClick={() => {
              setScope("program");
              resetVisibleRange();
            }}
            type="button"
          >
            My program
          </button>
          <button
            aria-pressed={scope === "league"}
            onClick={() => {
              setScope("league");
              resetVisibleRange();
            }}
            type="button"
          >
            League-wide
          </button>
        </nav>
      )}
      <div className="league-inbox-toolbar">
        <label className="league-inbox-search">
          <span>Find a team or event</span>
          <input
            onChange={(event) => {
              setQuery(event.currentTarget.value);
              resetVisibleRange();
            }}
            placeholder="Search teams or updates"
            type="search"
            value={query}
          />
        </label>
        <fieldset className="league-inbox-segments">
          <legend>Mailbox</legend>
          {(["unread", "all", "read", "archived"] as const).map((value) => (
            <button
              aria-pressed={mailboxFilter === value}
              key={value}
              onClick={() => {
                setMailboxFilter(value);
                resetVisibleRange();
              }}
              type="button"
            >
              {value === "all"
                ? "All"
                : value === "read"
                  ? "Read"
                  : value === "archived"
                    ? "Archived"
                    : "Unread"}
            </button>
          ))}
        </fieldset>
        <label className="league-inbox-kind">
          <span>Event type</span>
          <select
            onChange={(event) => {
              setKindFilter(event.currentTarget.value as LeagueInboxKindFilter);
              resetVisibleRange();
            }}
            value={kindFilter}
          >
            <option value="all">All events</option>
            <option value="final">Final scores</option>
            <option value="ranking">Poll movement</option>
            <option value="program">Program news</option>
          </select>
        </label>
      </div>
      {readError !== undefined && (
        <p className="league-memory-feed__error" role="alert">
          {readError}
        </p>
      )}
      {memory.status === "loading" && memory.events.length === 0 ? (
        <div className="season-games-empty">Loading league updates…</div>
      ) : memory.status === "error" ? (
        <div className="season-games-empty">League updates could not load.</div>
      ) : memory.events.length === 0 ? (
        <div className="season-games-empty">
          No league events are recorded for this season.
        </div>
      ) : visibleEvents.length === 0 ? (
        <div className="season-games-empty league-inbox-empty">
          <strong>No updates match this view.</strong>
          <span>Change the search, event type, or read-status filter.</span>
          {filtersActive && (
            <button
              className="text-button"
              onClick={() => {
                setKindFilter("all");
                setMailboxFilter("unread");
                setQuery("");
                resetVisibleRange();
              }}
              type="button"
            >
              Reset inbox
            </button>
          )}
        </div>
      ) : (
        <div className="league-inbox-days">
          <p aria-live="polite" className="league-inbox-count">
            Showing {Math.min(visibleLimit, visibleEvents.length)} of{" "}
            {visibleEvents.length} matching events
          </p>
          {eventsByDay.map(([day, dayEvents]) => (
            <section className="league-inbox-day" key={day}>
              <header>
                <h3>{slateDate(day, dayEvents[0]!.seasonYear)}</h3>
                <span>
                  {dayEvents.length} visible{" "}
                  {dayEvents.length === 1 ? "update" : "updates"}
                </span>
              </header>
              <ol className="connected-feed league-memory-feed">
                {dayEvents.map((event) => {
                  const copy = leagueMemoryEventCopy(event, programs);
                  const isRead = memory.readEventIds.has(event.eventId);
                  const openLabel = leagueInboxEventOpenLabel(event);
                  return (
                    <li
                      className={
                        event.primaryProgramId === activeProgramId ||
                        event.secondaryProgramId === activeProgramId
                          ? "is-user-affiliated"
                          : undefined
                      }
                      data-read={isRead}
                      data-user-affiliation={
                        event.primaryProgramId === activeProgramId ||
                        event.secondaryProgramId === activeProgramId ||
                        undefined
                      }
                      key={event.eventId}
                    >
                      <article className="league-memory-feed__item">
                        <span
                          aria-label={isRead ? "Read" : "Unread"}
                          className="league-memory-feed__signal"
                          data-read={isRead}
                          role="img"
                        />
                        {onOpenEvent === undefined ? (
                          <span className="connected-feed__copy">
                            <span className="section-kicker">
                              {copy.kicker}
                            </span>
                            <strong>{copy.title}</strong>
                            <small>{copy.detail}</small>
                          </span>
                        ) : (
                          <button
                            aria-label={`${openLabel}: ${copy.title}`}
                            className="league-memory-feed__open"
                            onClick={() => {
                              if (!isRead) {
                                void changeReadState(event.eventId, true);
                              }
                              onOpenEvent(event);
                            }}
                            type="button"
                          >
                            <span className="connected-feed__copy">
                              <span className="section-kicker">
                                {copy.kicker}
                              </span>
                              <strong>{copy.title}</strong>
                              <small>{copy.detail}</small>
                            </span>
                            <span className="league-memory-feed__open-label">
                              {openLabel} <span aria-hidden="true">→</span>
                            </span>
                          </button>
                        )}
                        <div className="league-memory-feed__actions">
                          <button
                            className="text-button league-memory-feed__read"
                            disabled={pendingEventIds.has(event.eventId)}
                            onClick={() =>
                              void changeReadState(event.eventId, !isRead)
                            }
                            type="button"
                          >
                            {pendingEventIds.has(event.eventId)
                              ? "Saving…"
                              : isRead
                                ? "Mark unread"
                                : "Mark read"}
                          </button>
                          <button
                            className="text-button league-memory-feed__read"
                            onClick={() => {
                              const archived = archivedEventIds.has(
                                event.eventId
                              );
                              changeArchiveState(event.eventId, !archived);
                              if (!archived && !isRead) {
                                void changeReadState(event.eventId, true);
                              }
                            }}
                            type="button"
                          >
                            {archivedEventIds.has(event.eventId)
                              ? "Restore"
                              : "Archive"}
                          </button>
                        </div>
                      </article>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
          {visibleLimit < visibleEvents.length && (
            <button
              className="button button--secondary league-memory-load-more"
              onClick={() =>
                setVisibleLimit((current) => current + INBOX_PAGE_SIZE)
              }
              type="button"
            >
              Show next{" "}
              {Math.min(INBOX_PAGE_SIZE, visibleEvents.length - visibleLimit)}
            </button>
          )}
        </div>
      )}
      {memory.page?.nextCursor !== null &&
        memory.page?.nextCursor !== undefined &&
        visibleLimit >= visibleEvents.length && (
          <button
            className="button button--secondary league-memory-load-more"
            disabled={memory.loadingMore}
            onClick={() => void memory.loadMore()}
            type="button"
          >
            {memory.loadingMore ? "Loading…" : "Load older events"}
          </button>
        )}
      {memory.loadMoreError && (
        <p className="league-memory-feed__error" role="alert">
          More updates could not be loaded; the visible list is unchanged.
        </p>
      )}
    </section>
  );
}
