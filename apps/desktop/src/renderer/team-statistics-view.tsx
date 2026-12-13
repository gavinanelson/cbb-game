import type { LeagueSnapshotView, ProgramView } from "@cbb/contracts";
import { useMemo, useState } from "react";

import { RouteState } from "./command-state.js";
import { NavigationIcon } from "./identity-system.js";
import { ProgramMark } from "./program-mark.js";

export type TeamStatisticsVariant = "statistics" | "leaderboards";

interface TeamStatisticsViewProps {
  activeProgramId?: string | undefined;
  league?: LeagueSnapshotView | undefined;
  programs?: ProgramView[] | undefined;
  variant: TeamStatisticsVariant;
}

type LeaderboardMetric =
  "margin" | "offense" | "defense" | "wins" | "winPercentage";

interface TeamAggregate {
  conferenceName: string;
  defense: number;
  games: number;
  losses: number;
  margin: number;
  offense: number;
  pointsAgainst: number;
  pointsFor: number;
  program: ProgramView;
  winPercentage: number;
  wins: number;
}

const metricCopy: Record<
  LeaderboardMetric,
  { label: string; shortLabel: string; lowerIsBetter?: boolean }
> = {
  margin: { label: "Scoring margin per game", shortLabel: "Margin" },
  offense: { label: "Points scored per game", shortLabel: "Offense" },
  defense: {
    label: "Points allowed per game",
    shortLabel: "Defense",
    lowerIsBetter: true
  },
  wins: { label: "Total wins", shortLabel: "Wins" },
  winPercentage: { label: "Overall win percentage", shortLabel: "Win %" }
};

function perGame(total: number, games: number): number {
  return games === 0 ? 0 : total / games;
}

function decimal(value: number): string {
  return value.toFixed(1);
}

function percentage(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function signedDecimal(value: number): string {
  return value > 0 ? `+${decimal(value)}` : decimal(value);
}

function metricValue(
  aggregate: TeamAggregate,
  metric: LeaderboardMetric
): number {
  switch (metric) {
    case "margin":
      return aggregate.margin;
    case "offense":
      return aggregate.offense;
    case "defense":
      return aggregate.defense;
    case "wins":
      return aggregate.wins;
    case "winPercentage":
      return aggregate.winPercentage;
  }
}

function metricDisplay(
  aggregate: TeamAggregate,
  metric: LeaderboardMetric
): string {
  switch (metric) {
    case "margin":
      return signedDecimal(aggregate.margin);
    case "offense":
      return decimal(aggregate.offense);
    case "defense":
      return decimal(aggregate.defense);
    case "wins":
      return String(aggregate.wins);
    case "winPercentage":
      return percentage(aggregate.winPercentage);
  }
}

export function TeamStatisticsView({
  activeProgramId,
  league,
  programs,
  variant
}: TeamStatisticsViewProps): React.JSX.Element {
  const resolvedPrograms = programs ?? [];
  const [metric, setMetric] = useState<LeaderboardMetric>("margin");
  const [query, setQuery] = useState("");
  const programById = useMemo(
    () => new Map(resolvedPrograms.map((program) => [program.id, program])),
    [resolvedPrograms]
  );
  const aggregates = useMemo(
    () =>
      (league?.conferences ?? []).flatMap((conference) =>
        conference.entries.flatMap((entry) => {
          const program = programById.get(entry.programId);
          if (program === undefined) return [];
          const games = entry.wins + entry.losses;
          const offense = perGame(entry.pointsFor, games);
          const defense = perGame(entry.pointsAgainst, games);
          return [
            {
              conferenceName: conference.conferenceShortName,
              defense,
              games,
              losses: entry.losses,
              margin: offense - defense,
              offense,
              pointsAgainst: entry.pointsAgainst,
              pointsFor: entry.pointsFor,
              program,
              winPercentage: games === 0 ? 0 : entry.wins / games,
              wins: entry.wins
            }
          ];
        })
      ),
    [league, programById]
  );
  const offenseLeader = [...aggregates].sort(
    (left, right) =>
      right.offense - left.offense ||
      left.program.id.localeCompare(right.program.id)
  )[0];
  const defenseLeader = [...aggregates].sort(
    (left, right) =>
      left.defense - right.defense ||
      left.program.id.localeCompare(right.program.id)
  )[0];
  const marginLeader = [...aggregates].sort(
    (left, right) =>
      right.margin - left.margin ||
      left.program.id.localeCompare(right.program.id)
  )[0];
  const rankedAggregates = [...aggregates]
    .sort((left, right) => {
      const difference = metricCopy[metric].lowerIsBetter
        ? metricValue(left, metric) - metricValue(right, metric)
        : metricValue(right, metric) - metricValue(left, metric);
      return difference || left.program.id.localeCompare(right.program.id);
    })
    .map((aggregate, index) => ({ aggregate, nationalRank: index + 1 }));
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const visibleAggregates = rankedAggregates.filter(({ aggregate }) =>
    [
      aggregate.program.displayName,
      aggregate.program.shortName,
      aggregate.conferenceName
    ].some((value) => value.toLocaleLowerCase().includes(normalizedQuery))
  );

  if (league === undefined || resolvedPrograms.length === 0) {
    return (
      <RouteState
        className="team-statistics__state"
        kicker="Statistics unavailable"
        message="Load a saved dynasty to read its current national team ledger. No sample statistics are substituted."
        state="empty"
        title="No saved team statistics"
      />
    );
  }

  return (
    <div className="team-statistics" data-team-statistics-variant={variant}>
      <section
        aria-label="Team statistics data status"
        className="team-statistics__status"
      >
        <span aria-hidden="true" className="team-statistics__status-icon">
          <NavigationIcon name={variant} />
        </span>
        <div>
          <span className="section-kicker">Scorer's book · current save</span>
          <strong>
            {league.summary.seasonYear} national ledger · Day {league.asOfDay}
          </strong>
          <p>
            Ranks, records, and per-game rates for {aggregates.length} programs
            through the current day.
          </p>
        </div>
        <div className="team-statistics__revision">
          <span>Published through</span>
          <b>Day {league.asOfDay}</b>
        </div>
      </section>

      <section
        aria-label="National team leaders"
        className="team-statistics__leaders"
      >
        <header>
          <span className="section-kicker">Scorer's tape</span>
          <strong>National pace setters</strong>
        </header>
        <ol>
          {[
            {
              aggregate: offenseLeader,
              label: "Best offense",
              value:
                offenseLeader === undefined
                  ? "—"
                  : `${decimal(offenseLeader.offense)} PPG`
            },
            {
              aggregate: defenseLeader,
              label: "Best defense",
              value:
                defenseLeader === undefined
                  ? "—"
                  : `${decimal(defenseLeader.defense)} allowed`
            },
            {
              aggregate: marginLeader,
              label: "Best margin",
              value:
                marginLeader === undefined
                  ? "—"
                  : signedDecimal(marginLeader.margin)
            }
          ].map(({ aggregate, label, value }) => (
            <li key={label}>
              {aggregate !== undefined && (
                <ProgramMark
                  decorative
                  displayName={aggregate.program.displayName}
                  programId={aggregate.program.id}
                />
              )}
              <div>
                <span>{label}</span>
                <strong>
                  {aggregate?.program.shortName ?? "No games yet"}
                </strong>
                <small>{value}</small>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section
        aria-labelledby="team-statistics-title"
        className="team-statistics__table-card"
      >
        <header>
          <div>
            <span className="section-kicker">
              {variant === "statistics"
                ? "National team report"
                : "Current-season leaderboard"}
            </span>
            <h2 id="team-statistics-title">
              {variant === "statistics"
                ? "Every possession, aggregated"
                : metricCopy[metric].label}
            </h2>
            <p>
              Current-season totals. Choose a metric or search by program or
              conference.
            </p>
          </div>
          <div className="team-statistics__table-tools">
            {variant === "leaderboards" && (
              <div
                aria-label="Leaderboard metric"
                className="team-statistics__metrics"
                role="group"
              >
                {(Object.keys(metricCopy) as LeaderboardMetric[]).map(
                  (metricId) => (
                    <button
                      aria-pressed={metric === metricId}
                      className={metric === metricId ? "is-active" : undefined}
                      key={metricId}
                      onClick={() => setMetric(metricId)}
                      type="button"
                    >
                      {metricCopy[metricId].shortLabel}
                    </button>
                  )
                )}
              </div>
            )}
            <div className="team-statistics__search-row">
              <label>
                <span>Find program or conference</span>
                <input
                  onChange={(event) => setQuery(event.currentTarget.value)}
                  placeholder="Search the national ledger"
                  type="search"
                  value={query}
                />
              </label>
              <span
                aria-live="polite"
                className="team-statistics__result-count"
              >
                <strong>{visibleAggregates.length}</strong>
                <small>of {aggregates.length} programs</small>
              </span>
            </div>
          </div>
        </header>
        <div className="table-scroll">
          <table className="team-statistics__table">
            <caption className="sr-only">
              {variant === "statistics"
                ? "Current-season team statistics"
                : `${metricCopy[metric].label} leaderboard`}
            </caption>
            <thead>
              <tr>
                <th scope="col">Rank</th>
                <th scope="col">Program</th>
                <th scope="col">GP</th>
                <th scope="col">W–L</th>
                {variant === "statistics" ? (
                  <>
                    <th scope="col">PPG</th>
                    <th scope="col">Opp PPG</th>
                    <th scope="col">Margin</th>
                  </>
                ) : (
                  <th scope="col">{metricCopy[metric].shortLabel}</th>
                )}
              </tr>
            </thead>
            <tbody>
              {visibleAggregates.map(({ aggregate, nationalRank }) => (
                <tr
                  className={
                    aggregate.program.id === activeProgramId
                      ? "is-active-program is-user-affiliated"
                      : undefined
                  }
                  key={aggregate.program.id}
                >
                  <td>
                    <span className="team-statistics__rank">
                      {nationalRank}
                    </span>
                  </td>
                  <th scope="row">
                    <span className="team-statistics__program">
                      <ProgramMark
                        decorative
                        displayName={aggregate.program.displayName}
                        programId={aggregate.program.id}
                      />
                      <span>
                        <strong>{aggregate.program.displayName}</strong>
                        <small>
                          {aggregate.conferenceName}
                          {aggregate.program.id === activeProgramId
                            ? " · Your team"
                            : ""}
                        </small>
                      </span>
                    </span>
                  </th>
                  <td data-stat-cell>{aggregate.games}</td>
                  <td data-stat-cell>
                    {aggregate.wins}–{aggregate.losses}
                  </td>
                  {variant === "statistics" ? (
                    <>
                      <td data-stat-cell>{decimal(aggregate.offense)}</td>
                      <td data-stat-cell>{decimal(aggregate.defense)}</td>
                      <td
                        data-stat-cell
                        className={
                          aggregate.margin > 0
                            ? "is-positive"
                            : aggregate.margin < 0
                              ? "is-negative"
                              : undefined
                        }
                      >
                        {signedDecimal(aggregate.margin)}
                      </td>
                    </>
                  ) : (
                    <td
                      className="team-statistics__metric-value"
                      data-stat-cell
                    >
                      {metricDisplay(aggregate, metric)}
                    </td>
                  )}
                </tr>
              ))}
              {visibleAggregates.length === 0 && (
                <tr>
                  <td
                    className="team-statistics__empty"
                    colSpan={variant === "statistics" ? 7 : 5}
                  >
                    No published program or conference matches “{query}”.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
