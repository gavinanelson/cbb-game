import { useState, useEffect } from "react";
import {
  CONTRACT_VERSION,
  type GameAnalyticsView,
  type LeagueSnapshotView,
  type ProgramRosterView,
  type ProgramView,
  type WeekDashboard
} from "@cbb/contracts";
import type { PlayerSeasonStatisticsView } from "./player-season-statistics-view.js";
import {
  divisionOneSchool,
  ProgramMark,
  programMonogram
} from "./program-mark.js";
import { createRendererRequestId } from "./request-id.js";
import { formatGameEventDescription } from "./live-game-view.js";

type Game = WeekDashboard["recentGames"][number];
type Standing = LeagueSnapshotView["conferences"][number]["entries"][number];

export function ordinal(place: number | undefined | null) {
  if (!place) return "—";
  const suffix =
    place % 100 >= 11 && place % 100 <= 13
      ? "th"
      : (["th", "st", "nd", "rd"][place % 10] ?? "th");
  return place + suffix;
}

export function recentMargins(games: Game[]) {
  return games
    .flatMap((g) =>
      g.teamScore === undefined || g.opponentScore === undefined
        ? []
        : [{ game: g, diff: g.teamScore - g.opponentScore }]
    )
    .sort((a, b) => a.game.day - b.game.day);
}

export function streak(games: Game[]) {
  const finals = recentMargins(games).reverse();
  const last = finals[0];
  if (!last) return "";
  const count = finals.findIndex(
    (r) => Math.sign(r.diff) !== Math.sign(last.diff)
  );
  return (last.diff > 0 ? "W" : "L") + (count === -1 ? finals.length : count);
}

function Margins({ games }: { games: Game[] }) {
  const rows = recentMargins(games).slice(-9);
  if (!rows.length) return null;
  const max = Math.max(...rows.map((r) => Math.max(0, r.diff)));
  const min = Math.min(...rows.map((r) => Math.min(0, r.diff)));
  const scale = 108 / Math.max(1, max - min);
  return (
    <section className="feed-margins">
      <h2>Recent differentials</h2>
      <div className="feed-bars">
        {rows.map(({ game: g, diff }) => {
          const label =
            divisionOneSchool(g.opponentProgramId, g.opponentName)
              ?.abbreviation ?? programMonogram(g.opponentName);
          const signed = (diff > 0 ? "+" : "") + diff;
          return (
            <div
              key={g.gameId}
              aria-label={g.opponentName + " " + signed}
              title={g.opponentName + " " + signed}
            >
              <div className="feed-bar">
                <b
                  style={{
                    bottom: 108 - (max - Math.max(diff, 0)) * scale + 3
                  }}
                >
                  {signed}
                </b>
                <i
                  style={{
                    top: 20 + (max - Math.max(diff, 0)) * scale,
                    height: Math.max(1, Math.abs(diff) * scale),
                    opacity: diff >= 0 ? 1 : 0.45
                  }}
                />
              </div>
              <small>{g.venue === "away" ? "@" : "vs"}</small>
              <strong>{label}</strong>
            </div>
          );
        })}
      </div>
    </section>
  );
}

const gp = (s: Standing) => s.wins + s.losses;
const rate = (n: number, d: number) => (d ? (n / d).toFixed(1) : "—");
function nationalRank(rows: Standing[], team: Standing, against: boolean) {
  const points = (r: Standing) => (against ? -r.pointsAgainst : r.pointsFor);
  return !gp(team)
    ? undefined
    : 1 +
        rows.filter(
          (r) => gp(r) > 0 && points(r) * gp(team) > points(team) * gp(r)
        ).length;
}
function TeamLine({ team, rows }: { team: Standing; rows: Standing[] }) {
  return (
    <dl className="feed-line">
      {[
        [
          "PPG",
          rate(team.pointsFor, gp(team)),
          ordinal(nationalRank(rows, team, false))
        ],
        [
          "OPPG",
          rate(team.pointsAgainst, gp(team)),
          ordinal(nationalRank(rows, team, true))
        ],
        ["DIFF", rate(team.pointsFor - team.pointsAgainst, gp(team)), ""],
        ["W–L", team.wins + "–" + team.losses, ""]
      ].map(([key, value, rank]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd>{value}</dd>
          <dd>{rank}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Feed({
  program,
  programs,
  league,
  stats,
  schedule,
  roster,
  activeProgramId,
  onOpponent,
  onFinal
}: {
  program: ProgramView;
  programs: readonly ProgramView[];
  league: LeagueSnapshotView | undefined;
  stats: PlayerSeasonStatisticsView | undefined;
  schedule: WeekDashboard | undefined;
  roster: ProgramRosterView | undefined;
  activeProgramId: string | undefined;
  onOpponent: (id: string) => void;
  onFinal: (id: string, season: string) => void;
}) {
  const [comparison, setComparison] = useState("");
  const [splits, setSplits] = useState(false);
  const finals = schedule?.recentGames ?? [];
  const games = recentMargins(finals);
  const detailed = games.filter(({ game }) =>
    roster?.scouting?.boxScoreIds.includes(game.gameId)
  ).length;
  const rows = league?.conferences.flatMap((conf) => conf.entries) ?? [];
  const team = rows.find((r) => r.programId === program.id);
  const opponent = rows.find((r) => r.programId === comparison);
  const players =
    stats?.players.filter((p) => p.program.programId === program.id) ?? [];
  const total = (
    field:
      | "fieldGoalsMade"
      | "fieldGoalsAttempted"
      | "freeThrowsMade"
      | "freeThrowsAttempted"
      | "threePointersMade"
      | "threePointersAttempted"
      | "assists"
      | "turnovers"
      | "blocks"
      | "steals"
      | "rebounds"
  ) => players.reduce((n, p) => n + p[field], 0);
  function line(title: string, items: [string, string][]) {
    return (
      <div className="feed-stats">
        <h3>{title}</h3>
        <dl className="feed-line">
          {items.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    );
  }
  const options = programs.filter(
    (p) => p.id !== program.id && rows.some((r) => r.programId === p.id)
  );
  const next = schedule?.upcomingGames[0];
  return (
    <section className="team-feed">
      <div className="scout-section-title">
        <h2>
          {league?.summary.seasonYear
            ? seasonLabel(league.summary.seasonYear)
            : "Team stats"}
        </h2>
        {options.length > 0 && (
          <button
            type="button"
            aria-expanded={!!comparison}
            onClick={() =>
              setComparison(
                comparison
                  ? ""
                  : (
                      options.find((p) => p.id === activeProgramId) ??
                      options[0]!
                    ).id
              )
            }
          >
            {comparison ? "Close comparison" : "Compare ›"}
          </button>
        )}
      </div>
      {team && <TeamLine team={team} rows={rows} />}
      {comparison && (
        <>
          <select
            aria-label="Comparison school"
            value={comparison}
            onChange={(e) => setComparison(e.target.value)}
          >
            {options.map((p) => (
              <option key={p.id} value={p.id}>
                {p.displayName}
              </option>
            ))}
          </select>
          {opponent && <TeamLine team={opponent} rows={rows} />}
        </>
      )}
      {detailed > 0 && players.length > 0 && (
        <>
          {line("Offense", [
            [
              "FG%",
              rate(total("fieldGoalsMade") * 100, total("fieldGoalsAttempted"))
            ],
            [
              "3FG%",
              rate(
                total("threePointersMade") * 100,
                total("threePointersAttempted")
              )
            ],
            [
              "FT%",
              rate(total("freeThrowsMade") * 100, total("freeThrowsAttempted"))
            ],
            ["AST", rate(total("assists"), detailed)],
            ["TO", rate(total("turnovers"), detailed)]
          ])}
          {line("Defense", [
            ["BLK", rate(total("blocks"), detailed)],
            ["STL", rate(total("steals"), detailed)],
            ["REB", rate(total("rebounds"), detailed)]
          ])}
          <p>
            Offense and defense from {detailed} saved box{" "}
            {detailed === 1 ? "score" : "scores"}.
          </p>
        </>
      )}
      {games.length > 0 && (
        <>
          <button
            type="button"
            className="feed-splits"
            aria-expanded={splits}
            onClick={() => setSplits(!splits)}
          >
            {splits ? "Hide splits" : "Splits"}
          </button>
          {splits && (
            <dl className="scout-facts">
              {(["home", "away", "neutral"] as const).map((v) => {
                const at = games.filter((r) => r.game.venue === v);
                const wins = at.filter((r) => r.diff > 0).length;
                return (
                  <div key={v}>
                    <dt>{v[0]!.toUpperCase() + v.slice(1)}</dt>
                    <dd>
                      {wins}–{at.length - wins} ·{" "}
                      {rate(
                        at.reduce((n, r) => n + r.diff, 0),
                        at.length
                      )}{" "}
                      margin
                    </dd>
                  </div>
                );
              })}
            </dl>
          )}
        </>
      )}
      <Margins games={finals} />
      {[
        ...(next ? [next] : []),
        ...games
          .slice(-3)
          .reverse()
          .map((r) => r.game)
      ].map((g) => {
        const away = g.venue === "away";
        const box = roster?.scouting?.boxScoreIds.includes(g.gameId);
        const matchup = (
          <>
            <ProgramMark
              decorative
              programId={g.opponentProgramId}
              displayName={g.opponentName}
            />
            <span>
              {away ? "at " : "vs "}
              {g.opponentName}
            </span>
          </>
        );
        return (
          <div key={g.gameId} className="feed-result">
            <button
              type="button"
              onClick={() => onOpponent(g.opponentProgramId)}
            >
              {matchup}
            </button>
            <span>
              {g.dateLabel ?? "Day " + g.day}
              <small>{g.status === "final" ? "Final" : "Next"}</small>
            </span>
            {g.status === "scheduled" ? (
              <ProgramMark
                decorative
                programId={program.id}
                displayName={program.displayName}
              />
            ) : box && schedule ? (
              <button
                type="button"
                onClick={() => onFinal(g.gameId, schedule.summary.seasonId)}
              >
                {g.teamScore}–{g.opponentScore}
              </button>
            ) : (
              <span>
                {g.teamScore}–{g.opponentScore}
                <small>Score only</small>
              </span>
            )}
          </div>
        );
      })}
    </section>
  );
}

export const seasonLabel = (year: number) =>
  year + "–" + String(year + 1).slice(-2);

export function Plays({
  schedule,
  ids
}: {
  schedule: WeekDashboard;
  ids: string[];
}) {
  const games = schedule.recentGames
    .filter((g) => ids.includes(g.gameId))
    .toSorted((a, b) => b.day - a.day);
  const [id, setId] = useState("");
  const selected = games.find((g) => g.gameId === id) ?? games[0];
  const [result, setResult] = useState<GameAnalyticsView | null>();
  const [offset, setOffset] = useState(0);
  const [attempt, retry] = useState(0);
  const gameId = selected?.gameId;
  const opponentId = selected?.opponentProgramId;
  const seasonId = schedule.summary.seasonId;
  const teamId = schedule.program.id;
  useEffect(() => {
    const api = window.cbb;
    if (!gameId || !api) return;
    let current = true;
    setResult(undefined);
    void api
      .getGameAnalytics({
        contractVersion: CONTRACT_VERSION,
        requestId: createRendererRequestId("scout", "plays"),
        gameId,
        seasonId,
        playByPlayOffset: offset,
        playByPlayLimit: 100
      })
      .then(({ analytics: a }) => {
        if (!current) return;
        const side = a.home.programId === teamId ? "home" : "away";
        setResult(
          a.game.gameId === gameId &&
            a.game.seasonId === seasonId &&
            a[side].programId === teamId &&
            a[side === "home" ? "away" : "home"].programId === opponentId &&
            a.playByPlayOffset === offset
            ? a
            : null
        );
      })
      .catch(() => {
        if (current) setResult(null);
      });
    return () => {
      current = false;
    };
  }, [gameId, opponentId, teamId, seasonId, offset, attempt]);
  if (!selected)
    return (
      <p>
        Plays appear after a game with a saved box score. Score-only games have
        no play log.
      </p>
    );
  const names = new Map(
    [...(result?.home.players ?? []), ...(result?.away.players ?? [])].map(
      (p) => [p.playerId, p.displayName]
    )
  );
  return (
    <section className="team-feed">
      <select
        aria-label="Play log game"
        value={selected.gameId}
        onChange={(e) => {
          setId(e.target.value);
          setOffset(0);
        }}
      >
        {games.map((g) => (
          <option key={g.gameId} value={g.gameId}>
            {g.dateLabel ?? "Day " + g.day} · {g.opponentName}
          </option>
        ))}
      </select>
      {result === null ? (
        <p role="alert">
          Couldn’t load plays.{" "}
          <button type="button" onClick={() => retry((n) => n + 1)}>
            Retry
          </button>
        </p>
      ) : !result ? (
        <p role="status">Loading plays…</p>
      ) : (
        <>
          <div className="scout-section-title">
            {offset > 0 && (
              <button type="button" onClick={() => setOffset(offset - 100)}>
                Earlier plays
              </button>
            )}
            {offset + 100 < result.playByPlayTotal && (
              <button type="button" onClick={() => setOffset(offset + 100)}>
                Later plays
              </button>
            )}
          </div>
          {result.playByPlay.map((play) => (
            <div className="feed-play" key={play.eventSequence}>
              <span>
                P{play.period} · {Math.floor(play.gameClockSeconds / 60)}:
                {String(play.gameClockSeconds % 60).padStart(2, "0")}
              </span>
              {formatGameEventDescription(play.description, result.game, names)}
            </div>
          ))}
        </>
      )}
    </section>
  );
}
