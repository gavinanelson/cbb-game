import {
  CONTRACT_VERSION,
  type GameAnalyticsView,
  type ProgramRosterView,
  type WeekDashboard
} from "@cbb/contracts";
import { useEffect, useRef, useState } from "react";
import { RatingBadge } from "./data-grammar.js";
import { PlayerGameDetail, StatLine } from "./phone-game-stats.js";
import type {
  PlayerSeasonStatisticsRow,
  PlayerSeasonStatisticsView
} from "./player-season-statistics-view.js";
import { ProgramMark } from "./program-mark.js";

type Team = { programId: string; displayName: string; shortName: string };
type Bio = {
  number: string;
  year: string;
  height: string;
  weight: number;
  role: string;
  minutes: number;
  status: string;
  eligibility: string;
  positions: string;
  overall: number;
  primary: string;
  trim: string;
};
type Log = {
  analytics: GameAnalyticsView;
  side: "home" | "away";
  date: string;
};
type ProfileProps = {
  playerId: string;
  name: string;
  team: Team;
  season: number;
  position: string;
  row?: PlayerSeasonStatisticsRow | undefined;
  bio?: Bio;
  dashboard?: WeekDashboard | undefined;
  onClose: () => void;
};
const rate = (made: number, attempts: number) =>
  attempts ? ((100 * made) / attempts).toFixed(1) + "%" : "—";
function Shirt({ bio, team }: { bio: Bio | undefined; team: Team }) {
  return (
    <div className="profile-shirt">
      {bio && (
        <svg viewBox="0 0 88 94" aria-hidden="true">
          <path
            d="M27 4Q44 25 61 4L74 9Q69 33 84 39L79 89Q44 94 9 89L4 39Q19 33 14 9Z"
            fill={bio.primary}
            stroke="#a8b2c1"
            strokeWidth="1.5"
          />
          <path
            d="M26 7Q44 31 62 7M18 10Q22 33 7 42M70 10Q66 33 81 42M11 85Q44 89 77 85"
            stroke={bio.trim}
            strokeWidth="3"
            fill="none"
          />
          <text
            x="44"
            y="65"
            textAnchor="middle"
            fontSize="36"
            fontWeight="800"
            fill="white"
            stroke="#10141c"
            strokeWidth="3"
            paintOrder="stroke"
          >
            {bio.number}
          </text>
        </svg>
      )}
      <ProgramMark
        className={bio ? "profile-emblem small" : "profile-emblem"}
        decorative
        programId={team.programId}
        displayName={team.displayName}
      />
    </div>
  );
}
function Shooting({ row }: { row: PlayerSeasonStatisticsRow }) {
  const lines: [string, number, number][] = [
    ["Field goals", row.fieldGoalsMade, row.fieldGoalsAttempted],
    [
      "Two pointers",
      row.fieldGoalsMade - row.threePointersMade,
      row.fieldGoalsAttempted - row.threePointersAttempted
    ],
    ["Three pointers", row.threePointersMade, row.threePointersAttempted],
    ["Free throws", row.freeThrowsMade, row.freeThrowsAttempted]
  ];
  return (
    <section>
      <h3>Shooting</h3>
      {lines.map(([label, made, tried]) => (
        <div key={label} className="profile-shooting">
          <span>{label}</span>
          <span>
            {made}/{tried}
          </span>
          <strong>{rate(made, tried)}</strong>
        </div>
      ))}
    </section>
  );
}
export function PhonePlayerProfile({
  name,
  playerId,
  team,
  season,
  row,
  bio,
  position,
  dashboard,
  onClose
}: ProfileProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [games, setGames] = useState<Log[]>([]);
  const [selected, setSelected] = useState<Log>();
  const [loading, setLoading] = useState(false);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  useEffect(() => {
    const api = window.cbb;
    if (
      !api ||
      !dashboard ||
      dashboard.program.id !== team.programId ||
      dashboard.summary.seasonYear !== season
    )
      return;
    let stopped = false;
    async function loadRecent(
      board: WeekDashboard,
      boundary: NonNullable<typeof api>
    ) {
      const schedule = board.recentGames
        .filter((g) => g.status === "final")
        .toSorted((a, b) => b.day - a.day)
        .slice(0, 5);
      setLoading(true);
      for (const recent of schedule) {
        if (stopped) return;
        try {
          const { analytics } = await boundary.getGameAnalytics({
            contractVersion: CONTRACT_VERSION,
            requestId: "profile-" + crypto.randomUUID(),
            seasonId: board.summary.seasonId,
            gameId: recent.gameId,
            playByPlayOffset: 0,
            playByPlayLimit: 1
          });
          if (stopped) return;
          const side =
            analytics.home.programId === team.programId ? "home" : "away";
          if (
            analytics.game.seasonId !== board.summary.seasonId ||
            analytics.game.gameId !== recent.gameId ||
            analytics[side].programId !== team.programId ||
            analytics[side === "home" ? "away" : "home"].programId !==
              recent.opponentProgramId
          )
            throw new Error("Game mismatch");
          if (analytics[side].players.some((p) => p.playerId === playerId)) {
            const game: Log = {
              analytics,
              side,
              date: recent.dateLabel ?? "Day " + recent.day
            };
            setGames((prev) => [...prev, game]);
          }
        } catch {
          if (!stopped) setMissing(true);
        }
      }
      if (!stopped) setLoading(false);
    }
    setGames([]);
    setMissing(false);
    void loadRecent(dashboard, api);
    return () => {
      stopped = true;
    };
  }, [dashboard, playerId, season, team.programId]);
  function back() {
    if (selected) {
      setSelected(undefined);
      dialog.current?.scrollTo(0, 0);
    } else onClose();
  }
  const active = selected?.analytics;
  const opponent = selected?.side === "home" ? "away" : "home";
  const per = (total: number) => (total / (row?.games || 1)).toFixed(1);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="phone-profile-title"
      className="phone-profile"
      onCancel={(e) => {
        e.preventDefault();
        back();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") e.stopPropagation();
      }}
    >
      <header className="profile-bar">
        <button
          type="button"
          aria-label={selected ? "Back to player" : "Close player details"}
          onClick={back}
        >
          ←
        </button>
        <span>{selected ? "Performance" : team.shortName}</span>
        <small>{season}</small>
      </header>
      <div className="profile-intro">
        <Shirt bio={bio} team={team} />
        <div>
          <h2 id="phone-profile-title">{name}</h2>
          <p>
            {bio ? "#" + bio.number + " · " : ""}
            {position}
            {bio ? " · " + bio.year : " · " + team.shortName}
          </p>
          {bio && (
            <p>
              {bio.height} · {bio.weight} lb
            </p>
          )}
        </div>
        {bio && (
          <div className="profile-rating">
            <RatingBadge value={bio.overall} />
            <small>OVR</small>
          </div>
        )}
      </div>
      {active && selected ? (
        <>
          <div className="profile-game-title">
            <span>
              {selected.date} · {active.game[opponent].shortName}
            </span>
            <strong>
              {active[selected.side].points}–{active[opponent].points}
            </strong>
            <ProgramMark
              decorative
              displayName={active.game[opponent].displayName}
              programId={active[opponent].programId}
              className="log-mark"
            />
          </div>
          <PlayerGameDetail
            key={active.game.gameId}
            analytics={active}
            side={selected.side}
            playerId={playerId}
          />
        </>
      ) : (
        <>
          {row && (
            <div className="player-performance">
              <StatLine
                headline
                values={[
                  ["PPG", per(row.points)],
                  ["RPG", per(row.rebounds)],
                  ["APG", per(row.assists)],
                  ["MPG", per(row.minutes)]
                ]}
              />
              <StatLine
                values={[
                  ["GP", row.games],
                  ["FG%", rate(row.fieldGoalsMade, row.fieldGoalsAttempted)],
                  [
                    "3P%",
                    rate(row.threePointersMade, row.threePointersAttempted)
                  ],
                  ["FT%", rate(row.freeThrowsMade, row.freeThrowsAttempted)],
                  ["TO/G", per(row.turnovers)]
                ]}
              />
            </div>
          )}
          {bio && (
            <section className="profile-role">
              <h3>
                {bio.role} <span>{bio.minutes} min</span>
              </h3>
              <p>
                {bio.positions} · {bio.status} · {bio.eligibility}
              </p>
            </section>
          )}
          {(loading || games.length > 0 || missing) && (
            <section className="profile-games">
              <h3>Recent games</h3>
              <div className="game-log-label">
                <span>Opponent</span>
                <span>PTS</span>
                <span>REB</span>
                <span>AST</span>
                <span>+/−</span>
              </div>
              {games.map((game) => {
                const { analytics, side, date } = game;
                const other = side === "home" ? "away" : "home";
                const p = analytics[side].players.find(
                  (candidate) => candidate.playerId === playerId
                )!;
                const score = analytics[side].points,
                  against = analytics[other].points;
                return (
                  <button
                    type="button"
                    key={analytics.game.gameId}
                    onClick={() => {
                      setSelected(game);
                      dialog.current?.scrollTo(0, 0);
                    }}
                  >
                    <span>
                      <ProgramMark
                        decorative
                        displayName={analytics.game[other].displayName}
                        programId={analytics[other].programId}
                        className="log-mark"
                      />
                      <span>
                        {analytics.game[other].shortName}
                        <small>
                          {date} · {score > against ? "W" : "L"} {score}–
                          {against}
                        </small>
                      </span>
                    </span>
                    {p.minutesSeconds ? (
                      <>
                        <span>{p.points}</span>
                        <span>{p.offensiveRebounds + p.defensiveRebounds}</span>
                        <span>{p.assists}</span>
                        <span>
                          {p.plusMinus > 0 ? "+" : ""}
                          {p.plusMinus}
                        </span>
                      </>
                    ) : (
                      <span className="profile-dnp">Did not play</span>
                    )}
                  </button>
                );
              })}
              {loading && <p role="status">Loading games…</p>}
              {missing && <p>Some games have no detailed box score.</p>}
            </section>
          )}
          {row && <Shooting row={row} />}
          {!row && !loading && !games.length && !missing && (
            <p className="profile-note">
              Season stats appear after the first recorded appearance.
            </p>
          )}
        </>
      )}
    </dialog>
  );
}

export function RosterProfile({
  roster,
  dashboard,
  statistics,
  playerId,
  bio,
  onClose
}: {
  roster: ProgramRosterView;
  dashboard: WeekDashboard | undefined;
  statistics: PlayerSeasonStatisticsView | undefined;
  playerId: string;
  bio: Omit<Bio, "primary" | "trim">;
  onClose: () => void;
}) {
  const p = roster.players.find((player) => player.id === playerId)!;
  const team = roster.program;
  const season = roster.summary.seasonYear;
  const row =
    statistics?.scope === "current" && statistics.season === season
      ? statistics.players.find(
          (item) =>
            item.playerId === playerId && item.program.programId === team.id
        )
      : undefined;
  return (
    <PhonePlayerProfile
      key={playerId}
      name={p.firstName + " " + p.lastName}
      team={{
        programId: team.id,
        displayName: team.displayName,
        shortName: team.shortName
      }}
      playerId={playerId}
      position={bio.positions.split(" / ")[0] ?? bio.positions}
      season={season}
      bio={{ ...bio, primary: team.primaryColor, trim: team.secondaryColor }}
      dashboard={dashboard}
      row={row}
      onClose={onClose}
    />
  );
}
