import type { LeagueSnapshotView, ProgramView } from "@cbb/contracts";
import { useMemo, useState } from "react";

import { RouteState } from "./command-state.js";
import { NavigationIcon } from "./identity-system.js";
import { ProgramMark } from "./program-mark.js";
import type { RouteId } from "./preview-model.js";
import "./league-overview-view.css";

export type LeagueOverviewDestination = Extract<
  RouteId,
  | "scores"
  | "standings"
  | "rankings"
  | "statistics"
  | "national-tournament"
  | "programs"
>;

interface LeagueOverviewViewProps {
  activeProgramId?: string | undefined;
  league?: LeagueSnapshotView | undefined;
  onNavigate: (route: LeagueOverviewDestination) => void;
  onSelectProgram?: ((programId: string) => void) | undefined;
  programs?: ProgramView[] | undefined;
}

const destinations: ReadonlyArray<{
  label: string;
  note: string;
  route: LeagueOverviewDestination;
}> = [
  { label: "Scores", note: "Finals", route: "scores" },
  { label: "Standings", note: "Conference races", route: "standings" },
  { label: "Rankings", note: "Four polls", route: "rankings" },
  { label: "Statistics", note: "National leaders", route: "statistics" },
  {
    label: "Tournament",
    note: "Field and résumés",
    route: "national-tournament"
  },
  { label: "Programs", note: "League directory", route: "programs" }
];

function formatPhase(phase: string): string {
  return phase
    .replaceAll(/([a-z])([A-Z])/g, "$1 $2")
    .replaceAll("-", " ")
    .replace(/^./, (first) => first.toUpperCase());
}

function record(wins: number, losses: number): string {
  return `${wins}–${losses}`;
}

function pointDifferential(
  pointsFor: number,
  pointsAgainst: number,
  games: number
): string {
  if (games === 0) return "—";
  const differential = (pointsFor - pointsAgainst) / games;
  return `${differential > 0 ? "+" : ""}${differential.toFixed(1)}`;
}

function compactRows<T extends { programId: string }>(
  rows: readonly T[],
  activeProgramId: string | undefined,
  limit: number
): T[] {
  const visible = rows.slice(0, limit);
  if (
    activeProgramId === undefined ||
    visible.some((row) => row.programId === activeProgramId)
  ) {
    return visible;
  }
  const active = rows.find((row) => row.programId === activeProgramId);
  return active === undefined ? visible : [...visible.slice(0, -1), active];
}

function ProgramButton({
  active,
  detail,
  onSelectProgram,
  program
}: {
  active: boolean;
  detail: string;
  onSelectProgram?: ((programId: string) => void) | undefined;
  program: ProgramView | undefined;
}): React.JSX.Element {
  const displayName = program?.displayName ?? "Program unavailable";
  const identity = (
    <>
      <ProgramMark
        decorative
        displayName={displayName}
        programId={program?.id}
      />
      <span>
        <strong>
          <span className="league-overview__label-wide">{displayName}</span>
          <span className="league-overview__label-compact">
            {program?.shortName ?? displayName}
          </span>
        </strong>
        <small>{active ? "Your team" : detail}</small>
      </span>
    </>
  );

  return program === undefined || onSelectProgram === undefined ? (
    <span className="league-overview__program">{identity}</span>
  ) : (
    <button
      aria-label={`Open ${displayName} program`}
      className="league-overview__program league-overview__program--link"
      onClick={() => onSelectProgram(program.id)}
      type="button"
    >
      {identity}
    </button>
  );
}

export function LeagueOverviewView({
  activeProgramId,
  league,
  onNavigate,
  onSelectProgram,
  programs
}: LeagueOverviewViewProps): React.JSX.Element {
  const programById = useMemo(
    () => new Map((programs ?? []).map((program) => [program.id, program])),
    [programs]
  );
  const controlledConference = league?.conferences.find((conference) =>
    conference.entries.some((entry) => entry.programId === activeProgramId)
  );
  const [selectedConferenceId, setSelectedConferenceId] = useState(
    controlledConference?.conferenceId ?? league?.conferences[0]?.conferenceId
  );

  if (
    league === undefined ||
    programs === undefined ||
    programs.length === 0 ||
    league.conferences.length === 0
  ) {
    return (
      <RouteState
        kicker="League office"
        message="League standings and rankings are not available for this season yet."
        state="empty"
        title="No league snapshot published"
      />
    );
  }

  const selectedConference =
    league.conferences.find(
      (conference) => conference.conferenceId === selectedConferenceId
    ) ??
    controlledConference ??
    league.conferences[0]!;
  const standingByProgram = new Map(
    league.conferences.flatMap((conference) =>
      conference.entries.map((entry) => [entry.programId, entry] as const)
    )
  );
  const conferenceByProgram = new Map(
    league.conferences.flatMap((conference) =>
      conference.entries.map((entry) => [entry.programId, conference] as const)
    )
  );
  const pollRanks = {
    media: new Map(
      league.polls.media.map((entry) => [entry.programId, entry.rank])
    ),
    coaches: new Map(
      league.polls.coaches.map((entry) => [entry.programId, entry.rank])
    ),
    analytics: new Map(
      league.polls.analytics.map((entry) => [entry.programId, entry.rank])
    ),
    resume: new Map(
      league.polls.tournamentResume.map((entry) => [
        entry.programId,
        entry.rank
      ])
    )
  };
  const conferenceRows = compactRows(
    selectedConference.entries,
    activeProgramId,
    7
  );
  const nationalRows = compactRows(league.polls.media, activeProgramId, 7);

  return (
    <section className="league-overview" data-league-overview>
      <div className="league-overview__context">
        <span className="league-overview__context-icon">
          <NavigationIcon name="programs" />
        </span>
        <span className="league-overview__context-title">
          <strong>League pulse</strong>
          <small>
            Conference races, national polls, and the tournament picture
          </small>
        </span>
        <dl className="league-overview__context-facts">
          <div>
            <dt>Season</dt>
            <dd>{league.summary.seasonYear}</dd>
          </div>
          <div>
            <dt>Day</dt>
            <dd>{league.asOfDay}</dd>
          </div>
          <div>
            <dt>Phase</dt>
            <dd>{formatPhase(league.summary.phase)}</dd>
          </div>
          <div>
            <dt>League</dt>
            <dd>{programs.length} programs</dd>
          </div>
        </dl>
      </div>

      <nav aria-label="League destinations" className="league-overview__routes">
        {destinations.map((destination) => (
          <button
            key={destination.route}
            onClick={() => onNavigate(destination.route)}
            type="button"
          >
            <span>{destination.label}</span>
            <small>{destination.note}</small>
          </button>
        ))}
      </nav>

      <div className="league-overview__boards">
        <section
          aria-labelledby="league-overview-conference-title"
          className="league-overview__board"
        >
          <header className="league-overview__board-header">
            <div>
              <span className="section-kicker">Conference race</span>
              <h2 id="league-overview-conference-title">
                {selectedConference.conferenceName}
              </h2>
            </div>
            <label>
              <span>Conference</span>
              <select
                aria-label="Conference race"
                onChange={(event) =>
                  setSelectedConferenceId(event.target.value)
                }
                value={selectedConference.conferenceId}
              >
                {league.conferences.map((conference) => (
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
          <div className="league-overview__table-wrap">
            <table className="league-overview__table">
              <caption className="sr-only">
                Top of the {selectedConference.conferenceName} standings
              </caption>
              <thead>
                <tr>
                  <th scope="col">Seed</th>
                  <th scope="col">Program</th>
                  <th scope="col">Conf.</th>
                  <th scope="col">Overall</th>
                  <th scope="col">Diff/G</th>
                </tr>
              </thead>
              <tbody>
                {conferenceRows.map((entry) => {
                  const program = programById.get(entry.programId);
                  const games = entry.wins + entry.losses;
                  const active = entry.programId === activeProgramId;
                  const differential = entry.pointsFor - entry.pointsAgainst;
                  return (
                    <tr
                      className={active ? "is-user-affiliated" : undefined}
                      data-user-affiliation={active ? "true" : undefined}
                      key={entry.programId}
                    >
                      <td>
                        <span className="league-overview__rank">
                          {entry.seed}
                        </span>
                      </td>
                      <td>
                        <ProgramButton
                          active={active}
                          detail={program?.shortName ?? "League program"}
                          onSelectProgram={onSelectProgram}
                          program={program}
                        />
                      </td>
                      <td data-stat-cell>
                        {record(entry.conferenceWins, entry.conferenceLosses)}
                      </td>
                      <td data-stat-cell>{record(entry.wins, entry.losses)}</td>
                      <td
                        className={
                          differential > 0
                            ? "is-positive"
                            : differential < 0
                              ? "is-negative"
                              : undefined
                        }
                        data-stat-cell
                      >
                        {pointDifferential(
                          entry.pointsFor,
                          entry.pointsAgainst,
                          games
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <footer>
            <button onClick={() => onNavigate("standings")} type="button">
              Open full standings <span aria-hidden="true">→</span>
            </button>
          </footer>
        </section>

        <section
          aria-labelledby="league-overview-national-title"
          className="league-overview__board"
        >
          <header className="league-overview__board-header league-overview__board-header--national">
            <div>
              <span className="section-kicker">National picture</span>
              <h2 id="league-overview-national-title">National poll board</h2>
            </div>
            <span className="league-overview__as-of">
              As of day {league.asOfDay}
            </span>
          </header>
          <div className="league-overview__table-wrap">
            <table className="league-overview__table league-overview__table--polls">
              <caption className="sr-only">
                Media top programs compared across all four national polls
              </caption>
              <thead>
                <tr>
                  <th scope="col">Program</th>
                  <th scope="col">Media</th>
                  <th aria-label="Coaches" scope="col">
                    <span className="league-overview__label-wide">Coaches</span>
                    <span className="league-overview__label-compact">
                      Coach
                    </span>
                  </th>
                  <th scope="col">Model</th>
                  <th scope="col">Résumé</th>
                </tr>
              </thead>
              <tbody>
                {nationalRows.map((entry) => {
                  const program = programById.get(entry.programId);
                  const conference = conferenceByProgram.get(entry.programId);
                  const standing = standingByProgram.get(entry.programId);
                  const active = entry.programId === activeProgramId;
                  return (
                    <tr
                      className={active ? "is-user-affiliated" : undefined}
                      data-user-affiliation={active ? "true" : undefined}
                      key={entry.programId}
                    >
                      <td>
                        <ProgramButton
                          active={active}
                          detail={`${conference?.conferenceShortName ?? "League"} · ${
                            standing === undefined
                              ? "Record unavailable"
                              : record(standing.wins, standing.losses)
                          }`}
                          onSelectProgram={onSelectProgram}
                          program={program}
                        />
                      </td>
                      <td data-stat-cell>
                        <span className="league-overview__rank league-overview__rank--primary">
                          {entry.rank}
                        </span>
                      </td>
                      <td data-stat-cell>
                        {pollRanks.coaches.get(entry.programId) ?? "—"}
                      </td>
                      <td data-stat-cell>
                        {pollRanks.analytics.get(entry.programId) ?? "—"}
                      </td>
                      <td data-stat-cell>
                        {pollRanks.resume.get(entry.programId) ?? "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <footer className="league-overview__board-actions">
            <button onClick={() => onNavigate("rankings")} type="button">
              Compare all polls <span aria-hidden="true">→</span>
            </button>
            <button
              onClick={() => onNavigate("national-tournament")}
              type="button"
            >
              Tournament picture <span aria-hidden="true">→</span>
            </button>
          </footer>
        </section>
      </div>
    </section>
  );
}
