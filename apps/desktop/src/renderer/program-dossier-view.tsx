import type { CSSProperties } from "react";
import type { LeagueSnapshotView, ProgramView } from "@cbb/contracts";

import { NavigationIcon } from "./identity-system.js";
import { ProgramMark } from "./program-mark.js";
import "./program-dossier-view.css";

export interface ProgramDossierViewProps {
  activeProgramId?: string | undefined;
  league?: LeagueSnapshotView | undefined;
  onBack: () => void;
  onViewSchedule?: (() => void) | undefined;
  program: ProgramView;
  sourceLabel?: string | undefined;
}

export interface ProgramDossierSnapshot {
  analyticsRank?: number | undefined;
  coachesRank?: number | undefined;
  conferenceLosses?: number | undefined;
  conferenceName: string;
  conferenceSeed?: number | undefined;
  conferenceWins?: number | undefined;
  defense?: number | undefined;
  games?: number | undefined;
  losses?: number | undefined;
  margin?: number | undefined;
  mediaRank?: number | undefined;
  offense?: number | undefined;
  resumeRank?: number | undefined;
  wins?: number | undefined;
}

function pollRank(
  entries: LeagueSnapshotView["polls"][keyof LeagueSnapshotView["polls"]],
  programId: string
): number | undefined {
  return entries.find((entry) => entry.programId === programId)?.rank;
}

export function programDossierSnapshot(
  program: ProgramView,
  league: LeagueSnapshotView | undefined
): ProgramDossierSnapshot {
  const conference = league?.conferences.find(
    (candidate) => candidate.conferenceId === program.conferenceId
  );
  const standing = conference?.entries.find(
    (entry) => entry.programId === program.id
  );
  if (league === undefined || standing === undefined) {
    return { conferenceName: program.conferenceName };
  }
  const games = standing.wins + standing.losses;
  const offense = games === 0 ? undefined : standing.pointsFor / games;
  const defense = games === 0 ? undefined : standing.pointsAgainst / games;
  return {
    analyticsRank:
      league.publishedDay === 0
        ? undefined
        : pollRank(league.polls.analytics, program.id),
    coachesRank: pollRank(league.polls.coaches, program.id),
    conferenceLosses: standing.conferenceLosses,
    conferenceName: conference?.conferenceName ?? program.conferenceName,
    conferenceSeed: standing.seed,
    conferenceWins: standing.conferenceWins,
    defense,
    games,
    losses: standing.losses,
    margin:
      offense === undefined || defense === undefined
        ? undefined
        : offense - defense,
    mediaRank: pollRank(league.polls.media, program.id),
    offense,
    resumeRank:
      league.publishedDay === 0
        ? undefined
        : pollRank(league.polls.tournamentResume, program.id),
    wins: standing.wins
  };
}

function decimal(value: number | undefined, signed = false): string {
  if (value === undefined) return "—";
  const formatted = value.toFixed(1);
  return signed && value > 0 ? `+${formatted}` : formatted;
}

function record(wins: number | undefined, losses: number | undefined): string {
  return wins === undefined || losses === undefined ? "—" : `${wins}–${losses}`;
}

function rank(value: number | undefined): string {
  return value === undefined ? "Not ranked" : `#${value}`;
}

export function ProgramDossierView({
  activeProgramId,
  league,
  onBack,
  onViewSchedule,
  program,
  sourceLabel = "Programs"
}: ProgramDossierViewProps): React.JSX.Element {
  const snapshot = programDossierSnapshot(program, league);
  const controlled = program.id === activeProgramId;
  const style = {
    "--dossier-program-primary": program.primaryColor,
    "--dossier-program-secondary": program.secondaryColor
  } as CSSProperties;

  return (
    <article
      aria-labelledby="program-dossier-title"
      className={`program-dossier${controlled ? " is-user-affiliated" : ""}`}
      data-program-id={program.id}
      style={style}
    >
      <nav
        aria-label="Program dossier breadcrumb"
        className="program-dossier__breadcrumb"
      >
        <button onClick={onBack} type="button">
          <span aria-hidden="true">←</span>
          Back to {sourceLabel}
        </button>
        <span>{league?.summary.seasonYear ?? "Current"} season</span>
      </nav>

      <header className="program-dossier__identity">
        <ProgramMark
          className="program-dossier__mark"
          decorative
          displayName={program.displayName}
          programId={program.id}
        />
        <div>
          <span className="section-kicker">
            {program.conferenceName}
            {controlled ? " · Your team" : ""}
          </span>
          <h1 id="program-dossier-title">{program.displayName}</h1>
          <p>
            {program.locationName} · {program.arenaName}
          </p>
        </div>
        {onViewSchedule !== undefined && (
          <button
            className="button button--secondary program-dossier__schedule-action"
            onClick={onViewSchedule}
            type="button"
          >
            <NavigationIcon name="schedule" />
            View schedule
          </button>
        )}
      </header>

      <section
        aria-label="Current program standing"
        className="program-dossier__coach-strip"
      >
        <div>
          <span>Overall</span>
          <strong>{record(snapshot.wins, snapshot.losses)}</strong>
          <small>
            {snapshot.games === undefined
              ? "No published record"
              : `${snapshot.games} games`}
          </small>
        </div>
        <div>
          <span>Conference</span>
          <strong>
            {record(snapshot.conferenceWins, snapshot.conferenceLosses)}
          </strong>
          <small>
            {snapshot.conferenceSeed === undefined
              ? "Standing unavailable"
              : `#${snapshot.conferenceSeed} in ${snapshot.conferenceName}`}
          </small>
        </div>
        <div>
          <span>Media poll</span>
          <strong>{rank(snapshot.mediaRank)}</strong>
          <small>
            {league === undefined
              ? "Poll snapshot unavailable"
              : `Through day ${league.asOfDay}`}
          </small>
        </div>
        <div>
          <span>Roster</span>
          <strong>{program.rosterCount}</strong>
          <small>published players</small>
        </div>
      </section>

      <div className="program-dossier__body">
        <section
          aria-labelledby="program-dossier-resume-title"
          className="program-dossier__resume"
        >
          <header>
            <span className="section-kicker">Current season</span>
            <h2 id="program-dossier-resume-title">Team résumé</h2>
            <p>
              Record and scoring rates come only from the current saved league
              table.
            </p>
          </header>
          {snapshot.games === undefined ? (
            <div className="program-dossier__empty" role="status">
              <strong>No current standings row</strong>
              <span>
                Program identity remains available; no record or scoring rate
                has been inferred.
              </span>
            </div>
          ) : (
            <table>
              <caption className="sr-only">
                Current-season team résumé for {program.displayName}
              </caption>
              <thead>
                <tr>
                  <th scope="col">GP</th>
                  <th scope="col">W–L</th>
                  <th scope="col">CONF</th>
                  <th scope="col">PF/G</th>
                  <th scope="col">PA/G</th>
                  <th scope="col">DIFF/G</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{snapshot.games}</td>
                  <td>{record(snapshot.wins, snapshot.losses)}</td>
                  <td>
                    {record(snapshot.conferenceWins, snapshot.conferenceLosses)}
                  </td>
                  <td>{decimal(snapshot.offense)}</td>
                  <td>{decimal(snapshot.defense)}</td>
                  <td>{decimal(snapshot.margin, true)}</td>
                </tr>
              </tbody>
            </table>
          )}
        </section>

        <aside
          aria-label="Program facts and rankings"
          className="program-dossier__facts"
        >
          <section>
            <header>
              <span className="section-kicker">Home court</span>
              <h2>{program.arenaName}</h2>
            </header>
            <dl>
              <div>
                <dt>Location</dt>
                <dd>{program.arenaLocation}</dd>
              </div>
              <div>
                <dt>Capacity</dt>
                <dd>{program.arenaCapacity.toLocaleString("en-US")}</dd>
              </div>
              <div>
                <dt>Conference</dt>
                <dd>{program.conferenceName}</dd>
              </div>
              <div>
                <dt>Roster size</dt>
                <dd>{program.rosterCount}</dd>
              </div>
            </dl>
          </section>

          <section>
            <header>
              <span className="section-kicker">Current polls</span>
              <h2>National position</h2>
            </header>
            <dl className="program-dossier__polls">
              <div>
                <dt>Media</dt>
                <dd>{rank(snapshot.mediaRank)}</dd>
              </div>
              <div>
                <dt>Coaches</dt>
                <dd>{rank(snapshot.coachesRank)}</dd>
              </div>
              <div>
                <dt>Analytics</dt>
                <dd>{rank(snapshot.analyticsRank)}</dd>
              </div>
              <div>
                <dt>Tournament résumé</dt>
                <dd>{rank(snapshot.resumeRank)}</dd>
              </div>
            </dl>
          </section>
        </aside>
      </div>
    </article>
  );
}
