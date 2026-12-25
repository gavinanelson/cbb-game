import { SeasonContext } from "./season-context.js";
import { slateDate } from "./season-date.js";
import type { LeagueSnapshotView, ProgramView } from "@cbb/contracts";
import { useMemo, useState } from "react";

import { RouteState } from "./command-state.js";
import { ConferenceMark, ProgramMark } from "./program-mark.js";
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

type LeagueOverviewTab = "standings" | "rankings";

interface LeagueOverviewViewProps {
  activeProgramId?: string | undefined;
  league?: LeagueSnapshotView | undefined;
  onNavigate: (route: LeagueOverviewDestination) => void;
  onSelectProgram?: ((programId: string) => void) | undefined;
  programs?: ProgramView[] | undefined;
}

function formatPhase(phase: string): string {
  return phase
    .replaceAll(/([a-z])([A-Z])/g, "$1 $2")
    .replaceAll("-", " ")
    .replace(/^./, (first) => first.toUpperCase());
}

function record(wins: number, losses: number): string {
  return `${wins}–${losses}`;
}

function perGame(total: number, games: number): string {
  return games === 0 ? "—" : (total / games).toFixed(1);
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

function winningPercentage(wins: number, losses: number): string {
  const games = wins + losses;
  if (games === 0) return "—";
  return (wins / games).toFixed(3).replace(/^0/, "");
}

function pollDelta(rank: number, previousRank: number | undefined): string {
  if (previousRank === undefined) return "";
  const delta = previousRank - rank;
  if (delta > 0) return `▲${delta}`;
  if (delta < 0) return `▼${Math.abs(delta)}`;
  return "—";
}

function ProgramButton({
  active,
  detail,
  onSelectProgram,
  program,
  rank
}: {
  active: boolean;
  detail: string;
  onSelectProgram?: ((programId: string) => void) | undefined;
  program: ProgramView | undefined;
  rank?: number | undefined;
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
          {rank !== undefined && (
            <span className="league-overview__inline-rank">#{rank}</span>
          )}
          <span className="league-overview__label-wide">{displayName}</span>
          <span className="league-overview__label-compact">
            {program?.shortName ?? displayName}
          </span>
        </strong>
        {(active ||
          (detail !== "" &&
            detail !== program?.shortName &&
            detail !== displayName)) && (
          <small>
            {active
              ? detail &&
                detail !== program?.shortName &&
                detail !== displayName
                ? `${detail} · Your team`
                : "Your team"
              : detail}
          </small>
        )}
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
  const [activeTab, setActiveTab] = useState<LeagueOverviewTab>("standings");
  const [selectedConferenceId, setSelectedConferenceId] = useState<string>(
    controlledConference?.conferenceId ??
      league?.conferences[0]?.conferenceId ??
      "all"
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

  const showingAllConferences = selectedConferenceId === "all";
  const selectedConference = showingAllConferences
    ? undefined
    : (league.conferences.find(
        (conference) => conference.conferenceId === selectedConferenceId
      ) ??
      controlledConference ??
      league.conferences[0]!);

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
      (league.publishedDay === 0 ? [] : league.polls.analytics).map((entry) => [
        entry.programId,
        entry.rank
      ])
    ),
    resume: new Map(
      (league.publishedDay === 0 ? [] : league.polls.tournamentResume).map(
        (entry) => [entry.programId, entry.rank]
      )
    )
  };

  const standingsRows = showingAllConferences
    ? league.conferences
        .flatMap((conference) =>
          conference.entries.map((entry) => ({
            conferenceShortName: conference.conferenceShortName,
            entry
          }))
        )
        .toSorted((left, right) => {
          const leftGames = left.entry.wins + left.entry.losses;
          const rightGames = right.entry.wins + right.entry.losses;
          const leftPct = leftGames === 0 ? -1 : left.entry.wins / leftGames;
          const rightPct =
            rightGames === 0 ? -1 : right.entry.wins / rightGames;
          const leftDiff =
            leftGames === 0
              ? 0
              : (left.entry.pointsFor - left.entry.pointsAgainst) / leftGames;
          const rightDiff =
            rightGames === 0
              ? 0
              : (right.entry.pointsFor - right.entry.pointsAgainst) /
                rightGames;
          return (
            rightPct - leftPct ||
            right.entry.wins - left.entry.wins ||
            rightDiff - leftDiff ||
            left.entry.programId.localeCompare(right.entry.programId)
          );
        })
    : (selectedConference?.entries ?? []).map((entry) => ({
        conferenceShortName: selectedConference?.conferenceShortName ?? "",
        entry
      }));

  const leader = selectedConference?.entries[0];
  const userMediaRank =
    activeProgramId === undefined
      ? undefined
      : pollRanks.media.get(activeProgramId);
  const userProgram =
    activeProgramId === undefined
      ? undefined
      : programById.get(activeProgramId);

  const movers = league.polls.media
    .filter(
      (entry) =>
        entry.previousRank !== undefined && entry.previousRank !== entry.rank
    )
    .toSorted(
      (left, right) =>
        Math.abs((right.previousRank ?? right.rank) - right.rank) -
          Math.abs((left.previousRank ?? left.rank) - left.rank) ||
        left.rank - right.rank
    )
    .slice(0, 4);

  return (
    <section className="league-overview" data-league-overview>
      <SeasonContext label="League pulse">
        <span>
          {league.summary.seasonYear} ·{" "}
          {slateDate(league.asOfDay, league.summary.seasonYear)}
        </span>
        <span>{formatPhase(league.summary.phase)}</span>
        <span>
          {league.conferences.length} conference
          {league.conferences.length === 1 ? "" : "s"}
        </span>
        <span>{programs.length} programs</span>
      </SeasonContext>

      <nav aria-label="League sections" className="league-overview__switcher">
        <div
          aria-label="League board view"
          className="league-overview__tabs"
          role="tablist"
        >
          <button
            aria-selected={activeTab === "standings"}
            className={activeTab === "standings" ? "is-active" : undefined}
            onClick={() => setActiveTab("standings")}
            role="tab"
            type="button"
          >
            Standings
          </button>
          <button
            aria-selected={activeTab === "rankings"}
            className={activeTab === "rankings" ? "is-active" : undefined}
            onClick={() => setActiveTab("rankings")}
            role="tab"
            type="button"
          >
            Top 25
          </button>
        </div>
        <div className="league-overview__jumps">
          <button onClick={() => onNavigate("rankings")} type="button">
            Rankings
          </button>
          <button onClick={() => onNavigate("statistics")} type="button">
            Leaders &amp; Awards
          </button>
          <button onClick={() => onNavigate("scores")} type="button">
            Scores
          </button>
          <button
            onClick={() => onNavigate("national-tournament")}
            type="button"
          >
            Tournament
          </button>
        </div>
      </nav>

      {activeTab === "standings" ? (
        <section
          aria-labelledby="league-overview-standings-title"
          className="league-overview__panel"
          role="tabpanel"
        >
          <header className="league-overview__panel-header">
            <div className="league-overview__panel-heading">
              <h2 id="league-overview-standings-title">
                {selectedConference !== undefined ? (
                  <>
                    <ConferenceMark
                      conferenceId={selectedConference.conferenceId}
                      name={selectedConference.conferenceName}
                    />
                    {selectedConference.conferenceName}
                  </>
                ) : (
                  "All conferences"
                )}
              </h2>
              <span className="league-overview__meta">
                {standingsRows.length} programs
              </span>
            </div>
            <label className="league-overview__select">
              <span className="sr-only">Conference</span>
              <select
                aria-label="Conference standings"
                onChange={(event) =>
                  setSelectedConferenceId(event.target.value)
                }
                value={selectedConferenceId}
              >
                <option value="all">All conferences</option>
                {league.conferences.map((conference) => (
                  <option
                    key={conference.conferenceId}
                    value={conference.conferenceId}
                  >
                    {conference.conferenceName}
                    {conference.conferenceId ===
                    controlledConference?.conferenceId
                      ? " (Your conf)"
                      : ""}
                  </option>
                ))}
              </select>
            </label>
          </header>

          <div className="league-overview__table-scroll">
            <table className="league-overview__table league-overview__table--standings">
              <caption className="sr-only">
                {selectedConference !== undefined
                  ? `${selectedConference.conferenceName} full standings`
                  : "All conferences standings"}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Program</th>
                  <th scope="col">{showingAllConferences ? "Rk" : "Seed"}</th>
                  <th scope="col">Conf</th>
                  <th scope="col">W–L</th>
                  <th scope="col">{showingAllConferences ? "Pct" : "GB"}</th>
                  <th scope="col">PPG</th>
                  <th scope="col" aria-label="Point differential per game">
                    Diff/G
                  </th>
                </tr>
              </thead>
              <tbody>
                {standingsRows.map(({ conferenceShortName, entry }, index) => {
                  const program = programById.get(entry.programId);
                  const games = entry.wins + entry.losses;
                  const active = entry.programId === activeProgramId;
                  const differential = entry.pointsFor - entry.pointsAgainst;
                  const mediaRank = pollRanks.media.get(entry.programId);
                  return (
                    <tr
                      className={active ? "is-user-affiliated" : undefined}
                      data-user-affiliation={active ? "true" : undefined}
                      key={entry.programId}
                    >
                      <th scope="row">
                        <ProgramButton
                          active={active}
                          detail={
                            showingAllConferences ? conferenceShortName : ""
                          }
                          onSelectProgram={onSelectProgram}
                          program={program}
                          rank={mediaRank}
                        />
                      </th>
                      <td data-stat-cell>
                        <span className="league-overview__seed">
                          {showingAllConferences ? index + 1 : entry.seed}
                        </span>
                      </td>
                      <td data-stat-cell>
                        <strong>
                          {record(entry.conferenceWins, entry.conferenceLosses)}
                        </strong>
                      </td>
                      <td data-stat-cell>{record(entry.wins, entry.losses)}</td>
                      <td data-stat-cell>
                        {showingAllConferences
                          ? winningPercentage(entry.wins, entry.losses)
                          : leader === undefined
                            ? "—"
                            : gamesBehind(
                                entry.conferenceWins,
                                entry.conferenceLosses,
                                leader.conferenceWins,
                                leader.conferenceLosses
                              )}
                      </td>
                      <td data-stat-cell>{perGame(entry.pointsFor, games)}</td>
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

          <footer className="league-overview__panel-footer">
            {userProgram !== undefined && (
              <span className="league-overview__poll-note">
                {userProgram.shortName}:{" "}
                {userMediaRank !== undefined
                  ? `#${userMediaRank} Media Poll`
                  : "Unranked in Top 25"}
              </span>
            )}
            <div className="league-overview__panel-actions">
              <button onClick={() => setActiveTab("rankings")} type="button">
                View Top 25 <span aria-hidden="true">→</span>
              </button>
              <button onClick={() => onNavigate("standings")} type="button">
                Expanded ledger <span aria-hidden="true">→</span>
              </button>
            </div>
          </footer>
        </section>
      ) : (
        <section
          aria-labelledby="league-overview-national-title"
          className="league-overview__panel"
          role="tabpanel"
        >
          <header className="league-overview__panel-header">
            <div className="league-overview__panel-heading">
              <h2 id="league-overview-national-title">Top 25 Poll</h2>
              <span className="league-overview__meta">
                {league.publishedDay === 0
                  ? "Preseason"
                  : `As of ${slateDate(
                      league.publishedDay ?? league.asOfDay,
                      league.summary.seasonYear
                    )}`}
              </span>
            </div>
            <div className="league-overview__panel-actions">
              <button onClick={() => onNavigate("rankings")} type="button">
                Compare all polls <span aria-hidden="true">→</span>
              </button>
            </div>
          </header>

          {movers.length > 0 && (
            <div aria-label="Poll movers" className="league-overview__movers">
              <span>Movers</span>
              <ul>
                {movers.map((entry) => {
                  const program = programById.get(entry.programId);
                  const delta = pollDelta(entry.rank, entry.previousRank);
                  const rose = (entry.previousRank ?? entry.rank) > entry.rank;
                  return (
                    <li key={entry.programId}>
                      {program !== undefined &&
                      onSelectProgram !== undefined ? (
                        <button
                          aria-label={`Open ${program.displayName} program`}
                          onClick={() => onSelectProgram(program.id)}
                          type="button"
                        >
                          <strong>
                            #{entry.rank} {program.shortName}
                          </strong>
                          <small
                            className={rose ? "is-positive" : "is-negative"}
                          >
                            {delta}
                          </small>
                        </button>
                      ) : (
                        <span>
                          <strong>
                            #{entry.rank} {program?.shortName ?? "Team"}
                          </strong>
                          <small
                            className={rose ? "is-positive" : "is-negative"}
                          >
                            {delta}
                          </small>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div className="league-overview__table-scroll">
            <table className="league-overview__table league-overview__table--polls">
              <caption className="sr-only">
                Top 25 media leaders compared across polls and team metrics
              </caption>
              <thead>
                <tr>
                  <th scope="col">Program</th>
                  <th scope="col">Media</th>
                  <th scope="col">Coaches</th>
                  <th scope="col">Model</th>
                  <th scope="col">Résumé</th>
                </tr>
              </thead>
              <tbody>
                {league.polls.media.map((entry) => {
                  const program = programById.get(entry.programId);
                  const conference = conferenceByProgram.get(entry.programId);
                  const standing = standingByProgram.get(entry.programId);
                  const active = entry.programId === activeProgramId;
                  const delta = pollDelta(entry.rank, entry.previousRank);
                  return (
                    <tr
                      className={active ? "is-user-affiliated" : undefined}
                      data-user-affiliation={active ? "true" : undefined}
                      key={entry.programId}
                    >
                      <th scope="row">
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
                      </th>
                      <td data-stat-cell>
                        <span className="league-overview__poll-rank">
                          {entry.rank}
                          {delta !== "" && delta !== "—" && (
                            <small
                              className={
                                (entry.previousRank ?? entry.rank) > entry.rank
                                  ? "is-positive"
                                  : "is-negative"
                              }
                            >
                              {delta}
                            </small>
                          )}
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

          <footer className="league-overview__panel-footer">
            <div className="league-overview__panel-actions">
              <button onClick={() => onNavigate("rankings")} type="button">
                Compare all polls <span aria-hidden="true">→</span>
              </button>
              <button
                onClick={() => onNavigate("national-tournament")}
                type="button"
              >
                Tournament picture <span aria-hidden="true">→</span>
              </button>
            </div>
          </footer>
        </section>
      )}
    </section>
  );
}
