import type { LeagueSnapshotView, ProgramView } from "@cbb/contracts";
import { type KeyboardEvent, useId, useMemo, useRef, useState } from "react";

import { WeeklyBoard, slateDate } from "./selection-watch.js";
import { RouteState } from "./command-state.js";
import { NavigationIcon } from "./identity-system.js";
import { ConferenceMark, ProgramMark } from "./program-mark.js";

export type LeagueViewVariant = "standings" | "rankings";
type PollKind = keyof LeagueSnapshotView["polls"];
type PollArrowKey = "ArrowLeft" | "ArrowRight" | "End" | "Home";

interface LeagueViewProps {
  onBracketology?: (() => void) | undefined;
  activeProgramId?: string | undefined;
  league?: LeagueSnapshotView | undefined;
  onSelectProgram?: ((programId: string) => void) | undefined;
  programs?: ProgramView[] | undefined;
  variant: LeagueViewVariant;
}

function LeagueProgramLink({
  detail,
  displayName,
  onSelectProgram,
  programId
}: {
  detail: string;
  displayName: string;
  onSelectProgram?: ((programId: string) => void) | undefined;
  programId: string;
}): React.JSX.Element {
  const identity = (
    <>
      <ProgramMark decorative displayName={displayName} programId={programId} />
      <span>
        <strong>{displayName}</strong>
        <small>{detail}</small>
      </span>
    </>
  );
  return onSelectProgram === undefined ? (
    <span className="league-program">{identity}</span>
  ) : (
    <button
      aria-label={`Open ${displayName} program`}
      className="league-program league-program--link"
      onClick={() => onSelectProgram(programId)}
      type="button"
    >
      {identity}
    </button>
  );
}

const demoProgramNames = [
  "North Harbor",
  "Lakehurst Tech",
  "Port Mason",
  "Fox Valley",
  "Iron Range",
  "Plains Union",
  "Redwood State",
  "Cape Meridian",
  "Blue Ridge",
  "Copper Hills",
  "Summit Coast",
  "Prairie Central",
  "Granite Bay",
  "Ember Point",
  "Frost Junction",
  "Cedar Heights",
  "Silver Bend",
  "Canyon State",
  "Rainier College",
  "Mesa Union",
  "Pacific Forge",
  "Cascade Tech",
  "Desert Coast",
  "Olympic Sound",
  "Sierra Valley"
] as const;

const demoConferenceDefinitions = [
  {
    id: "demo-atlantic",
    name: "Atlantic Union",
    shortName: "AUN",
    count: 9
  },
  {
    id: "demo-heartland",
    name: "Heartland Conference",
    shortName: "HLC",
    count: 8
  },
  {
    id: "demo-pacific",
    name: "Pacific Crest",
    shortName: "PCC",
    count: 8
  }
] as const;

const demoColors = [
  ["#f06418", "#102a3b"],
  ["#2f789d", "#0d2637"],
  ["#b43a35", "#f3d58a"],
  ["#5c3c92", "#d9c5ff"],
  ["#356a46", "#e7c873"],
  ["#8a512c", "#f3eee3"]
] as const;

function demoProgramId(index: number): string {
  return `demo-prg-${String(index + 1).padStart(2, "0")}`;
}

function conferenceForDemoIndex(index: number): {
  id: string;
  name: string;
  shortName: string;
} {
  if (index < 9) {
    return demoConferenceDefinitions[0];
  }
  if (index < 17) {
    return demoConferenceDefinitions[1];
  }
  return demoConferenceDefinitions[2];
}

export const demoLeaguePrograms: ProgramView[] = demoProgramNames.map(
  (displayName, index) => {
    const conference = conferenceForDemoIndex(index);
    const colors = demoColors[index % demoColors.length]!;
    return {
      id: demoProgramId(index),
      locationName: displayName.split(" ").slice(0, -1).join(" "),
      displayName,
      shortName:
        displayName.length > 15
          ? displayName
              .split(" ")
              .map((part) => part[0])
              .join("")
          : displayName,
      conferenceId: conference.id,
      conferenceName: conference.name,
      arenaId: `demo-arena-${String(index + 1).padStart(2, "0")}`,
      arenaName: `${displayName} Pavilion`,
      arenaLocation: displayName,
      arenaCapacity: 8_500 + index * 375,
      primaryColor: colors[0],
      secondaryColor: colors[1],
      rosterCount: 15
    };
  }
);

function buildDemoConferences(): LeagueSnapshotView["conferences"] {
  let programOffset = 0;
  return demoConferenceDefinitions.map((conference, conferenceIndex) => {
    const programs = demoLeaguePrograms.slice(
      programOffset,
      programOffset + conference.count
    );
    programOffset += conference.count;
    return {
      conferenceId: conference.id,
      conferenceName: conference.name,
      conferenceShortName: conference.shortName,
      entries: programs.map((program, index) => {
        const games = 20 + ((conferenceIndex + index) % 3);
        const wins = Math.max(7, 18 - index - conferenceIndex);
        const conferenceGames = 10 + (index % 2);
        const conferenceWins = Math.max(2, 9 - index);
        return {
          seed: index + 1,
          programId: program.id,
          wins,
          losses: games - wins,
          conferenceWins,
          conferenceLosses: conferenceGames - conferenceWins,
          pointsFor: 1_690 - index * 27 + conferenceIndex * 13,
          pointsAgainst: 1_480 + index * 21 + conferenceIndex * 17
        };
      })
    };
  });
}

const demoConferences = buildDemoConferences();
const demoStandingByProgram = new Map(
  demoConferences.flatMap((conference) =>
    conference.entries.map((entry) => [entry.programId, entry] as const)
  )
);

function demoPoll(order: readonly number[], scoreOffset: number) {
  return order.map((programIndex, rankIndex) => ({
    rank: rankIndex + 1,
    programId: demoProgramId(programIndex),
    scoreBasisPoints: 40_000 - rankIndex * 870 + scoreOffset
  }));
}

const mediaOrder = Array.from({ length: 25 }, (_, index) => index).sort(
  (left, right) => {
    const leftStanding = demoStandingByProgram.get(demoProgramId(left))!;
    const rightStanding = demoStandingByProgram.get(demoProgramId(right))!;
    return (
      rightStanding.wins - leftStanding.wins ||
      leftStanding.losses - rightStanding.losses ||
      left - right
    );
  }
);
const coachesOrder = [
  mediaOrder[1]!,
  mediaOrder[0]!,
  mediaOrder[3]!,
  mediaOrder[2]!,
  ...mediaOrder.slice(4)
];
const analyticsOrder = [...mediaOrder].sort((left, right) => {
  const leftStanding = demoStandingByProgram.get(demoProgramId(left))!;
  const rightStanding = demoStandingByProgram.get(demoProgramId(right))!;
  const leftDifferential = leftStanding.pointsFor - leftStanding.pointsAgainst;
  const rightDifferential =
    rightStanding.pointsFor - rightStanding.pointsAgainst;
  return rightDifferential - leftDifferential || left - right;
});
const resumeOrder = [...mediaOrder].sort((left, right) => {
  const leftStanding = demoStandingByProgram.get(demoProgramId(left))!;
  const rightStanding = demoStandingByProgram.get(demoProgramId(right))!;
  return (
    rightStanding.conferenceWins - leftStanding.conferenceWins ||
    rightStanding.wins - leftStanding.wins ||
    left - right
  );
});

export const demoLeagueSnapshot: LeagueSnapshotView = {
  summary: {
    saveId: "demo-save",
    seed: "8675309",
    worldRevision: 12,
    basketballRevision: 8,
    seasonRevision: 14,
    seasonId: "demo-season-2026",
    seasonYear: 2026,
    day: 91,
    phase: "conference",
    rulesHash: "a".repeat(64),
    authoritativeDigest: "b".repeat(64),
    programCount: demoLeaguePrograms.length,
    defaultProgramId: demoLeaguePrograms[0]!.id,
    control: {
      configured: true,
      mode: "program",
      programId: demoLeaguePrograms[0]!.id
    }
  },
  asOfDay: 91,
  conferences: demoConferences,
  polls: {
    media: demoPoll(mediaOrder, 0),
    coaches: demoPoll(coachesOrder, -175),
    analytics: demoPoll(analyticsOrder, 320),
    tournamentResume: demoPoll(resumeOrder, 110)
  }
};

const pollLabels: Record<PollKind, { label: string; note: string }> = {
  media: {
    label: "Media",
    note: "Current top 25 from the media criteria."
  },
  coaches: {
    label: "Coaches",
    note: "Current top 25 from the coaches criteria."
  },
  analytics: {
    label: "Analytics",
    note: "Current top 25 from the results and scoring-margin model."
  },
  tournamentResume: {
    label: "Tournament résumé",
    note: "Current top 25 from the selection résumé criteria."
  }
};

const pollKinds = Object.keys(pollLabels) as PollKind[];

export function nextLeaguePollIndex(
  currentIndex: number,
  key: PollArrowKey
): number {
  if (key === "Home") return 0;
  if (key === "End") return pollKinds.length - 1;
  const delta = key === "ArrowLeft" ? -1 : 1;
  return (currentIndex + delta + pollKinds.length) % pollKinds.length;
}

function displayProgramName(
  programById: ReadonlyMap<string, ProgramView>,
  programId: string
): string {
  return programById.get(programId)?.displayName ?? "Program name unavailable";
}

function displayProgramDetail(
  program: ProgramView | undefined,
  _programId: string,
  fallback: string
): string {
  return program === undefined ? "Details unavailable" : fallback;
}

const numberFormatter = new Intl.NumberFormat("en-US");

function record(wins: number, losses: number): string {
  return `${wins}–${losses}`;
}

function signed(value: number): string {
  return value > 0 ? `+${numberFormatter.format(value)}` : `${value}`;
}

function rate(total: number, games: number): string {
  return games === 0 ? "—" : (total / games).toFixed(1);
}

function winningPercentage(wins: number, losses: number): string {
  const games = wins + losses;
  if (games === 0) return "—";
  return (wins / games).toFixed(3).replace(/^0/, "");
}

function gamesBehind(
  wins: number,
  losses: number,
  leaderWins: number,
  leaderLosses: number
): string {
  const value = (leaderWins - wins + losses - leaderLosses) / 2;
  if (value <= 0) return "—";
  return Number.isInteger(value) ? value.toFixed(0) : value.toFixed(1);
}

const pollBySnapshot = new WeakMap<LeagueSnapshotView, PollKind>();
function preseasonLabel(kind: PollKind, year: number) {
  if (kind === "analytics" || kind === "tournamentResume")
    return "Waiting for opening week results";
  return year === 2026
    ? "Preseason votes · First update Nov 9"
    : "Historical preseason baseline · First update Nov 9";
}

export function LeagueView({
  onBracketology,
  activeProgramId,
  league,
  onSelectProgram,
  programs,
  variant
}: LeagueViewProps): React.JSX.Element {
  const pollIdPrefix = useId();
  const pollRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const resolvedLeague = league ?? demoLeagueSnapshot;
  const resolvedPrograms =
    programs === undefined || programs.length === 0
      ? demoLeaguePrograms
      : programs;
  const programById = useMemo(
    () => new Map(resolvedPrograms.map((program) => [program.id, program])),
    [resolvedPrograms]
  );
  const standingByProgram = useMemo(
    () =>
      new Map(
        resolvedLeague.conferences.flatMap((conference) =>
          conference.entries.map((entry) => [entry.programId, entry] as const)
        )
      ),
    [resolvedLeague]
  );
  const firstConference = resolvedLeague.conferences[0];
  const activeConferenceId =
    resolvedPrograms.find((program) => program.id === activeProgramId)
      ?.conferenceId ??
    firstConference?.conferenceId ??
    "";
  const [selectedConferenceId, setSelectedConferenceId] =
    useState(activeConferenceId);
  const [selectedPoll, setSelectedPoll] = useState<PollKind>(
    pollBySnapshot.get(resolvedLeague) ?? "media"
  );
  const selectedConference =
    resolvedLeague.conferences.find(
      (conference) => conference.conferenceId === selectedConferenceId
    ) ?? firstConference;
  const poll = resolvedLeague.polls[selectedPoll];
  const day = resolvedLeague.publishedDay;
  const weeklyNotes = {
    media: "Media voters emphasize wins and this week’s results.",
    coaches:
      "Coaches favor adjusted strength and hold preseason expectations longer.",
    analytics:
      "Power ranking by scoring margin, adjusted for opponents and venue. Margins are capped at 25.",
    tournamentResume:
      "Weekly selection model using quality wins, schedule and road results. See bracketology for today’s field."
  };

  function selectPoll(kind: PollKind, focus = false): void {
    if (day !== undefined) pollBySnapshot.set(resolvedLeague, kind);
    setSelectedPoll(kind);
    if (focus) {
      const nextIndex = pollKinds.indexOf(kind);
      pollRefs.current[nextIndex]?.focus();
    }
  }

  function handlePollKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number
  ): void {
    if (
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    event.preventDefault();
    const nextIndex = nextLeaguePollIndex(currentIndex, event.key);
    const nextPoll = pollKinds[nextIndex];
    if (nextPoll !== undefined) selectPoll(nextPoll, true);
  }

  return (
    <div className="league-view">
      <header className="league-context-strip" aria-label="League data status">
        <span className="league-context-strip__icon" aria-hidden="true">
          <NavigationIcon
            name={variant === "standings" ? "standings" : "rankings"}
          />
        </span>
        <div className="league-context-strip__title">
          <span className="section-kicker">Current season ledger</span>
          <strong>
            {resolvedLeague.summary.seasonYear} · Day {resolvedLeague.asOfDay}
          </strong>
        </div>
        <dl className="league-context-strip__facts">
          <div>
            <dt>Scope</dt>
            <dd>
              {variant === "standings"
                ? `${resolvedLeague.conferences.length} conference${resolvedLeague.conferences.length === 1 ? "" : "s"}`
                : day === undefined
                  ? "Four current polls"
                  : "National"}
            </dd>
          </div>
          <div>
            <dt>Programs</dt>
            <dd>{resolvedPrograms.length}</dd>
          </div>
          <div>
            <dt>Snapshot</dt>
            <dd>
              {variant === "rankings" && day !== undefined
                ? day === 0
                  ? "Preseason"
                  : slateDate(day, resolvedLeague.summary.seasonYear)
                : "Official"}
            </dd>
          </div>
        </dl>
      </header>

      {variant === "standings" ? (
        <>
          <section
            aria-labelledby="conference-standings-title"
            className="league-table-card"
          >
            {selectedConference === undefined ? (
              <RouteState
                kicker="Conference table"
                message="This season has no published conference table yet. Reload the dynasty or return after games have been played."
                state="empty"
                title="No conference standings published"
              />
            ) : (
              <>
                <header className="league-table-card__header">
                  <div>
                    <span className="section-kicker">Conference table</span>
                    <h2 id="conference-standings-title">
                      <ConferenceMark
                        conferenceId={selectedConference.conferenceId}
                        name={selectedConference.conferenceName}
                      />
                      {selectedConference.conferenceName}
                    </h2>
                  </div>
                  <label className="league-select">
                    <span>Conference</span>
                    <select
                      aria-label="Select conference standings"
                      onChange={(event) =>
                        setSelectedConferenceId(event.currentTarget.value)
                      }
                      value={selectedConference.conferenceId}
                    >
                      {resolvedLeague.conferences.map((conference) => (
                        <option
                          key={conference.conferenceId}
                          value={conference.conferenceId}
                        >
                          {conference.conferenceName}
                        </option>
                      ))}
                    </select>
                  </label>
                </header>
                <div className="table-scroll">
                  <table className="league-table">
                    <caption className="sr-only">
                      {selectedConference.conferenceName} standings
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Seed</th>
                        <th scope="col">Program</th>
                        <th scope="col">Conf</th>
                        <th scope="col">Pct</th>
                        <th scope="col">GB</th>
                        <th scope="col">Regular season</th>
                        <th scope="col">PF/G</th>
                        <th scope="col">PA/G</th>
                        <th scope="col">Diff/G</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedConference.entries.map((entry) => {
                        const program = programById.get(entry.programId);
                        const differential =
                          entry.pointsFor - entry.pointsAgainst;
                        const games = entry.wins + entry.losses;
                        const leader = selectedConference.entries[0];
                        return (
                          <tr
                            className={
                              entry.programId === activeProgramId
                                ? "is-active-program is-user-affiliated"
                                : undefined
                            }
                            data-user-affiliation={
                              entry.programId === activeProgramId || undefined
                            }
                            key={entry.programId}
                          >
                            <td>
                              <span className="league-seed">{entry.seed}</span>
                            </td>
                            <th scope="row">
                              <LeagueProgramLink
                                detail={`${displayProgramDetail(
                                  program,
                                  entry.programId,
                                  program?.shortName ?? ""
                                )}${
                                  entry.programId === activeProgramId
                                    ? " · Your team"
                                    : ""
                                }`}
                                displayName={displayProgramName(
                                  programById,
                                  entry.programId
                                )}
                                onSelectProgram={onSelectProgram}
                                programId={entry.programId}
                              />
                            </th>
                            <td>
                              <strong>
                                {record(
                                  entry.conferenceWins,
                                  entry.conferenceLosses
                                )}
                              </strong>
                            </td>
                            <td data-stat-cell>
                              {winningPercentage(
                                entry.conferenceWins,
                                entry.conferenceLosses
                              )}
                            </td>
                            <td data-stat-cell>
                              {leader === undefined
                                ? "—"
                                : gamesBehind(
                                    entry.conferenceWins,
                                    entry.conferenceLosses,
                                    leader.conferenceWins,
                                    leader.conferenceLosses
                                  )}
                            </td>
                            <td>{record(entry.wins, entry.losses)}</td>
                            <td data-stat-cell>
                              {rate(entry.pointsFor, games)}
                            </td>
                            <td data-stat-cell>
                              {rate(entry.pointsAgainst, games)}
                            </td>
                            <td
                              data-stat-cell
                              className={
                                differential > 0
                                  ? "is-positive"
                                  : differential < 0
                                    ? "is-negative"
                                    : undefined
                              }
                            >
                              {games === 0
                                ? "—"
                                : signed(
                                    Number((differential / games).toFixed(1))
                                  )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </>
      ) : (
        <>
          <section
            aria-labelledby="national-rankings-title"
            className="league-table-card"
          >
            <header className="league-table-card__header league-table-card__header--rankings">
              <div>
                <span className="section-kicker">National top 25</span>
                <h2 id="national-rankings-title">
                  {pollLabels[selectedPoll].label}
                </h2>
                <p>
                  {day === undefined
                    ? pollLabels[selectedPoll].note
                    : day === 0
                      ? preseasonLabel(
                          selectedPoll,
                          resolvedLeague.summary.seasonYear
                        )
                      : `Monday, ${slateDate(day, resolvedLeague.summary.seasonYear)} · ${weeklyNotes[selectedPoll]}`}
                </p>
              </div>
              <div
                aria-label="Ranking poll"
                className="league-poll-tabs"
                role="tablist"
              >
                {pollKinds.map((kind, index) => (
                  <button
                    aria-controls={`${pollIdPrefix}-rankings-panel`}
                    aria-selected={selectedPoll === kind}
                    className={selectedPoll === kind ? "is-active" : undefined}
                    id={`${pollIdPrefix}-${kind}-tab`}
                    key={kind}
                    onClick={() => selectPoll(kind)}
                    onKeyDown={(event) => handlePollKeyDown(event, index)}
                    ref={(element) => {
                      pollRefs.current[index] = element;
                    }}
                    role="tab"
                    tabIndex={selectedPoll === kind ? 0 : -1}
                    type="button"
                  >
                    {pollLabels[kind].label}
                  </button>
                ))}
              </div>
            </header>
            <div
              aria-labelledby={`${pollIdPrefix}-${selectedPoll}-tab`}
              className="table-scroll"
              id={`${pollIdPrefix}-rankings-panel`}
              role="tabpanel"
              tabIndex={0}
            >
              {day !== undefined ? (
                <WeeklyBoard
                  poll={poll}
                  kind={selectedPoll}
                  day={day}
                  programs={programById}
                  active={activeProgramId}
                  open={onSelectProgram}
                  bracketology={onBracketology}
                  year={resolvedLeague.summary.seasonYear}
                />
              ) : (
                <table className="league-table league-table--rankings">
                  <caption className="sr-only">
                    Current {pollLabels[selectedPoll].label} national top 25
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Rank</th>
                      <th scope="col">Program</th>
                      <th scope="col">Conference</th>
                      <th scope="col">Record</th>
                      <th scope="col">Poll score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {poll.map((entry) => {
                      const program = programById.get(entry.programId);
                      const standing = standingByProgram.get(entry.programId);
                      return (
                        <tr
                          className={
                            entry.programId === activeProgramId
                              ? "is-active-program is-user-affiliated"
                              : undefined
                          }
                          data-user-affiliation={
                            entry.programId === activeProgramId || undefined
                          }
                          key={entry.programId}
                        >
                          <td>
                            <span
                              className={`league-rank${
                                entry.rank <= 4 ? " league-rank--elite" : ""
                              }`}
                            >
                              {entry.rank}
                            </span>
                          </td>
                          <th scope="row">
                            <LeagueProgramLink
                              detail={`${displayProgramDetail(
                                program,
                                entry.programId,
                                program?.shortName ?? ""
                              )}${
                                entry.programId === activeProgramId
                                  ? " · Your team"
                                  : ""
                              }`}
                              displayName={displayProgramName(
                                programById,
                                entry.programId
                              )}
                              onSelectProgram={onSelectProgram}
                              programId={entry.programId}
                            />
                          </th>
                          <td>
                            {program && (
                              <ConferenceMark
                                conferenceId={program.conferenceId}
                                name={program.conferenceName}
                              />
                            )}
                            {program?.conferenceName ?? "Independent"}
                          </td>
                          <td>
                            {standing === undefined
                              ? "—"
                              : record(standing.wins, standing.losses)}
                          </td>
                          <td className="league-model-score">
                            {numberFormatter.format(entry.scoreBasisPoints)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
