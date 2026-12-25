import "./game-recap-polish.css";
import { GameProgramLink } from "./game-program-link.js";
import {
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent
} from "react";
import type { GameAnalyticsView } from "@cbb/contracts";
import { CharacterAvatar } from "./identity-system.js";
import { divisionOneSchool, ProgramMark } from "./program-mark.js";
import {
  differentialPointIndex,
  formatClockSeconds,
  periodName,
  playTime,
  scoringSummary,
  sides,
  type ScoringPathPoint,
  type Side
} from "./recap-scoring.js";
import { slateDate } from "./season-date.js";
import type { PhoneShot } from "./phone-game-stats.js";

type Program = GameAnalyticsView["game"]["home"];
type Player = Omit<
  GameAnalyticsView["home"]["players"][number],
  "steals" | "blocks"
> & {
  steals?: number;
  blocks?: number;
};
type Summary = NonNullable<ReturnType<typeof scoringSummary>>;
type Props = { analytics: GameAnalyticsView };
const playerSteals = (p: Player) => (p as { steals?: number }).steals ?? 0;
const playerBlocks = (p: Player) => (p as { blocks?: number }).blocks ?? 0;
export function teamCode(team: Program) {
  return (
    divisionOneSchool(team.id, team.displayName)?.abbreviation ??
    team.shortName.slice(0, 4).toUpperCase()
  );
}
export function Mark({ team }: { team: Program }) {
  return (
    <ProgramMark
      className="recap-mark"
      displayName={team.displayName}
      programId={team.id}
    />
  );
}
export function FinalScore({
  onScout,
  analytics,
  choose,
  section,
  side,
  onSection
}: Props & {
  onScout?: ((programId: string) => void) | undefined;
  choose: (side: Side) => void;
  section: string | undefined;
  side: Side;
  onSection: (section: string) => void;
}) {
  const { game, recap, overtimePeriods } = analytics;
  function score(key: Side) {
    const team = game[key];
    return (
      <div className="recap-side" data-won={team.id === recap.winnerId}>
        <GameProgramLink
          className="recap-program"
          name={team.shortName}
          programId={team.id}
          onScout={onScout}
        >
          <Mark team={team} />
          <strong>{team.shortName}</strong>
        </GameProgramLink>
        <button
          type="button"
          className="recap-score"
          onClick={() => choose(key)}
          aria-label={`${team.shortName} ${analytics[key].points}, view box score`}
        >
          <strong>{analytics[key].points}</strong>
        </button>
      </div>
    );
  }
  return (
    <div className="recap-header" data-compact={section !== "Game"}>
      <div className="recap-matchup">
        {teamCode(game.away)}{" "}
        {game.arenaName === game.home.arenaName ? "@" : "vs"}{" "}
        {teamCode(game.home)}
      </div>
      <div className="recap-final">
        {score("away")}
        <div>
          Final
          {overtimePeriods
            ? "/" + (overtimePeriods === 1 ? "OT" : overtimePeriods + "OT")
            : ""}
          <small>{slateDate(game.day, game.seasonYear)}</small>
        </div>
        {score("home")}
      </div>
      <nav aria-label="Game details" className="recap-tabs">
        {["Plays", "Shots", "Game"].map((tab) => (
          <button
            key={tab}
            type="button"
            data-section={tab}
            aria-pressed={section === tab}
            onClick={() => onSection(tab)}
          >
            {tab}
          </button>
        ))}
        {sides.map((key) => (
          <button
            key={key}
            type="button"
            aria-label={game[key].shortName + " statistics"}
            aria-pressed={section === "Box score" && key === side}
            onClick={() => choose(key)}
          >
            {teamCode(game[key])}
          </button>
        ))}
      </nav>
    </div>
  );
}

function Differential({ analytics, summary }: Props & { summary: Summary }) {
  const { periods, leads, duration, path } = summary;
  const { game } = analytics;
  const id = useId();
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const draggingRef = useRef(false);
  const scale = 44 / Math.max(leads.away, leads.home, 1);
  const awayCode = teamCode(game.away);
  const homeCode = teamCode(game.home);
  const lastPoint = path.at(-1)!;
  const activePoint: ScoringPathPoint | null =
    activeIndex !== null ? (path[activeIndex] ?? null) : null;

  function formatLead(margin: number) {
    if (margin > 0) return `${awayCode} +${margin}`;
    if (margin < 0) return `${homeCode} +${Math.abs(margin)}`;
    return "Tied";
  }

  function formatStepTime(point: ScoringPathPoint) {
    return `${formatClockSeconds(point.gameClockSeconds)} · ${periodName(point.period)}`;
  }

  function scrubAt(el: HTMLElement, clientX: number) {
    const rect = el.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const idx =
      ratio >= 0.995
        ? path.length - 1
        : differentialPointIndex(path, ratio * duration);
    setActiveIndex(idx);
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    draggingRef.current = true;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    scrubAt(event.currentTarget, event.clientX);
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!draggingRef.current && event.pointerType !== "mouse") return;
    scrubAt(event.currentTarget, event.clientX);
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>) {
    draggingRef.current = false;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    }
  }

  function handlePointerCancel() {
    draggingRef.current = false;
  }

  function handlePointerLeave(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && !draggingRef.current) {
      setActiveIndex(null);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setActiveIndex((i) => Math.max(0, (i ?? path.length - 1) - 1));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setActiveIndex((i) => Math.min(path.length - 1, i === null ? 0 : i + 1));
    } else if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(path.length - 1);
    } else if (event.key === "Escape") {
      setActiveIndex(null);
    }
  }

  const line =
    "M0 50" +
    path
      .map(
        (p) =>
          `H${((400 * p.elapsed) / duration).toFixed(2)}V${(50 - p.margin * scale).toFixed(2)}`
      )
      .join("");
  const cursorX = activePoint ? (400 * activePoint.elapsed) / duration : 0;
  const cursorLeftPct = activePoint
    ? (100 * activePoint.elapsed) / duration
    : 0;
  const cursorTopPct = activePoint ? 50 - activePoint.margin * scale : 50;
  const activeLeader = activePoint
    ? activePoint.margin > 0
      ? "away"
      : activePoint.margin < 0
        ? "home"
        : "tied"
    : "tied";

  return (
    <>
      <div
        className="recap-periods"
        style={{
          gridTemplateColumns: `44px repeat(${periods.length}, minmax(44px,1fr))`
        }}
        aria-label="Scoring by period"
      >
        <div>
          <b>Box</b>
          {sides.map((s) => (
            <Mark key={s} team={game[s]} />
          ))}
        </div>
        {periods.map((p, i) => (
          <div key={p.name}>
            <b>{i === 0 ? "1st" : i === 1 ? "2nd" : p.name}</b>
            {sides.map((s) => (
              <span key={s} data-won={analytics.recap.winnerId === game[s].id}>
                {p[s]}
              </span>
            ))}
          </div>
        ))}
      </div>
      <div className="recap-block">
        <h3>Differential</h3>
        <div className="recap-diff-readout" aria-live="polite">
          {activePoint ? (
            <>
              <span className="recap-diff-readout__main">
                <strong className="recap-diff-lead" data-leader={activeLeader}>
                  {formatLead(activePoint.margin)}
                </strong>
                <span className="recap-diff-score">
                  {activePoint.awayScore}–{activePoint.homeScore}
                </span>
              </span>
              <span className="recap-diff-time">
                {formatStepTime(activePoint)}
              </span>
            </>
          ) : (
            <>
              <span className="recap-diff-hint">
                Touch or hover graph to inspect lead
              </span>
              <span className="recap-diff-final">
                Final · <strong>{formatLead(lastPoint.margin)}</strong>
              </span>
            </>
          )}
        </div>
        <div className="recap-graph">
          <div
            className="recap-graph-stage"
            role="slider"
            tabIndex={0}
            aria-label={`Score differential. ${game.away.shortName} above the line, ${game.home.shortName} below. Drag or use arrow keys to inspect lead.`}
            aria-valuemin={0}
            aria-valuemax={Math.max(0, path.length - 1)}
            aria-valuenow={activeIndex ?? path.length - 1}
            aria-valuetext={
              activePoint
                ? `${formatLead(activePoint.margin)}, ${activePoint.awayScore} to ${activePoint.homeScore}, ${formatStepTime(activePoint)}`
                : `Final, ${formatLead(lastPoint.margin)}, ${lastPoint.awayScore} to ${lastPoint.homeScore}`
            }
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerCancel}
            onPointerLeave={handlePointerLeave}
            onKeyDown={handleKeyDown}
            onBlur={() => {
              if (!draggingRef.current) setActiveIndex(null);
            }}
          >
            <svg
              viewBox="0 0 400 100"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <defs>
                <clipPath id={id}>
                  <path d={line + "V50Z"} />
                </clipPath>
              </defs>
              <g clipPath={`url(#${id})`}>
                <rect width="400" height="50" fill="var(--away-ink)" />
                <rect y="50" width="400" height="50" fill="var(--home-ink)" />
              </g>
              <path d="M0 50H400" stroke="#595a5e" />
              {periods.slice(1).map((p) => (
                <path
                  key={p.name}
                  d={`M${(400 * p.start) / duration} 0v100`}
                  stroke="#595a5e"
                  strokeDasharray="4 4"
                />
              ))}
              <path d={line} fill="none" stroke="#bfc2c7" strokeWidth="1.25" />
              {activePoint && (
                <line
                  className="recap-graph-cursor"
                  x1={cursorX}
                  y1={0}
                  x2={cursorX}
                  y2={100}
                  stroke="#ffffff"
                  strokeOpacity="0.85"
                  strokeWidth="1.25"
                  vectorEffect="non-scaling-stroke"
                />
              )}
            </svg>
            {activePoint && (
              <span
                aria-hidden="true"
                className="recap-graph-dot"
                data-leader={activeLeader}
                style={{
                  left: `${cursorLeftPct.toFixed(2)}%`,
                  top: `${cursorTopPct.toFixed(2)}%`
                }}
              />
            )}
          </div>
          {sides.map((s) => (
            <Mark key={s} team={game[s]} />
          ))}
        </div>
        <div className="recap-axis">
          {periods.map((p) => (
            <span key={p.name} style={{ flex: p.duration }}>
              {p.name}
            </span>
          ))}
        </div>
      </div>
    </>
  );
}

function rate(m: number, a: number) {
  return a ? Number(((m * 100) / a).toFixed(1)) + "%" : "—";
}
function Comparison({
  away,
  home,
  game
}: {
  away: Player;
  home: Player;
  game: GameAnalyticsView["game"];
}) {
  const rows: [string, (p: Player) => number, ((p: Player) => number)?][] = [
    ["FG", (p) => p.fieldGoalsMade, (p) => p.fieldGoalsAttempted],
    ["3FG", (p) => p.threePointersMade, (p) => p.threePointersAttempted],
    ["FT", (p) => p.freeThrowsMade, (p) => p.freeThrowsAttempted],
    ["Rebounds", (p) => p.defensiveRebounds + p.offensiveRebounds],
    ["Offensive rebounds", (p) => p.offensiveRebounds],
    ["Defensive rebounds", (p) => p.defensiveRebounds],
    ["Assists", (p) => p.assists],
    ["Steals", playerSteals],
    ["Blocks", playerBlocks],
    ["Turnovers", (p) => p.turnovers],
    ["Personal fouls", (p) => p.personalFouls]
  ];
  return (
    <div className="recap-block">
      <h3>Head-to-head</h3>
      <div className="recap-pair">
        {sides.map((s) => (
          <Mark key={s} team={game[s]} />
        ))}
      </div>
      {rows.map(([label, value, attempts]) => {
        const metric = (p: Player) =>
          attempts ? value(p) / (attempts(p) || 1) : value(p);
        const sum = metric(away) + metric(home);
        function score(p: Player) {
          return (
            <span>
              <strong>
                {value(p)}
                {attempts && "/" + attempts(p)}
              </strong>
              {attempts && <small>{rate(value(p), attempts(p))}</small>}
            </span>
          );
        }
        return (
          <div className="recap-comparison" key={label}>
            <div>
              {score(away)}
              <span>{label}</span>
              {score(home)}
            </div>
            <div className="recap-bar" aria-hidden="true">
              <div
                style={{ width: (sum ? (metric(away) * 100) / sum : 50) + "%" }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function Hardwood() {
  const wood = useId();
  return (
    <>
      <defs>
        <pattern
          id={wood}
          width="85"
          height="290"
          patternUnits="userSpaceOnUse"
        >
          <rect width="85" height="290" fill="#d5a47e" />
          <path fill="#d0a07b" d="M0 0H31V210H0ZM57 38H85V290H57Z" />
          <path
            d="M31 0V290M57 0V290M0 210H31M31 119H57M57 38H85"
            stroke="#926846"
            opacity=".28"
          />
        </pattern>
      </defs>
      <rect width="500" height="470" fill={`url(#${wood})`} />
      <g stroke="#fff5e5" opacity=".82" strokeWidth="4" fill="none">
        <path d="M174 0V190H326V0" fill="#694b35" fillOpacity=".65" />
        <path d="M30 0V80A222 222 0 0 0 470 80V0 M220 42H280 M190 190A60 60 0 0 0 310 190" />
        <path d="M190 190A60 60 0 0 1 310 190" strokeDasharray="14 10" />
        <circle cx="250" cy="54" r="9" />
      </g>
    </>
  );
}

export function ShotSymbol({ shot }: { shot: PhoneShot }) {
  const x = Math.max(10, Math.min(490, shot.xTenths + 250));
  const y = Math.max(10, Math.min(460, shot.yTenths));
  return shot.made ? (
    <circle
      cx={x}
      cy={y}
      r="9.5"
      fill="#22c55e"
      stroke="#0b2214"
      strokeWidth="2.5"
    />
  ) : (
    <g transform={`translate(${x} ${y})`}>
      <path
        d="M-7 -7L7 7M-7 7L7 -7"
        stroke="#24090c"
        strokeWidth="5.5"
        strokeLinecap="round"
        opacity="0.72"
      />
      <path
        d="M-7 -7L7 7M-7 7L7 -7"
        stroke="#ef4444"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
    </g>
  );
}

function PairedCourts({
  analytics,
  shots,
  inspect
}: Props & {
  shots: PhoneShot[];
  inspect: (
    s: Side,
    period: number,
    outcome: "made" | "missed" | "all"
  ) => void;
}) {
  const [period, setPeriod] = useState(0);
  const [result, setResult] = useState<"made" | "missed" | "all">("all");
  return (
    <div className="recap-block">
      <h3>Shot chart</h3>
      <div className="recap-courts">
        {sides.map((side) => {
          const team = analytics.game[side];
          const points = shots.filter(
            (s) =>
              s.teamId === team.id &&
              (!period || s.period === period) &&
              (result === "all" || s.made === (result === "made"))
          );
          return (
            <button
              key={side}
              type="button"
              onClick={() => inspect(side, period, result)}
              aria-label={`Inspect ${team.shortName} shots, ${points.length} attempts`}
            >
              <svg viewBox="0 0 500 470" aria-hidden="true">
                <Hardwood />
                {points.map((p) => (
                  <ShotSymbol key={p.sequence} shot={p} />
                ))}
              </svg>
              <Mark team={team} />
            </button>
          );
        })}
      </div>
      {shots.some((s) => s.period) && (
        <div className="recap-filters">
          {Array.from({ length: 3 + analytics.overtimePeriods }, (_, i) => (
            <button
              type="button"
              key={i}
              aria-pressed={period === i}
              onClick={() => setPeriod(i)}
            >
              {i ? periodName(i) : "All"}
            </button>
          ))}
        </div>
      )}
      <div className="recap-outcome-filters">
        {(["made", "missed"] as const).map((kind) => (
          <button
            type="button"
            key={kind}
            aria-pressed={result === "all" || result === kind}
            onClick={() =>
              setResult(
                result === "all" ? (kind === "made" ? "missed" : "made") : "all"
              )
            }
          >
            {kind === "made" ? (
              <span className="shot-glyph-make" aria-hidden="true" />
            ) : (
              <span className="shot-glyph-miss" aria-hidden="true">
                ×
              </span>
            )}
            {kind === "made" ? "Makes" : "Misses"}
          </button>
        ))}
      </div>
    </div>
  );
}

export function GameOverview({
  analytics,
  away,
  home,
  shots,
  inspect
}: Parameters<typeof PairedCourts>[0] & { away: Player; home: Player }) {
  const summary = scoringSummary(analytics);
  const { game, recap } = analytics;
  const colors = {
    "--away-color": game.away.primaryColor,
    "--home-color":
      game.home.primaryColor === game.away.primaryColor
        ? game.home.secondaryColor
        : game.home.primaryColor
  } as CSSProperties;
  return (
    <div className="recap-overview" style={colors}>
      {summary && <Differential analytics={analytics} summary={summary} />}
      <div className="recap-block">
        <h3>
          Biggest leads{" "}
          <span>
            · {recap.leadChanges} lead{" "}
            {recap.leadChanges === 1 ? "change" : "changes"}
          </span>
        </h3>
        <div className="recap-pair">
          {sides.map((s) => {
            const lead =
              s === "away" ? recap.largestAwayLead : recap.largestHomeLead;
            const play = summary?.peak[s];
            return (
              <span key={s}>
                <Mark team={game[s]} />
                <strong>{lead || "None"}</strong>
                {play && summary.leads[s] === lead && "at " + playTime(play)}
              </span>
            );
          })}
        </div>
      </div>
      <Comparison away={away} home={home} game={game} />
      {shots.length > 0 && (
        <PairedCourts analytics={analytics} shots={shots} inspect={inspect} />
      )}
      {summary && (
        <>
          <div className="recap-block">
            <h3>Runs</h3>
            {!summary.runs.length && "No runs of 8 or more unanswered points."}
            {summary.runs.map((run, i) => (
              <div key={i} className="recap-run">
                <Mark team={game[run.side]} />
                <strong>{run.points}–0</strong>
                {playTime(run.start)} – {playTime(run.end)}
              </div>
            ))}
          </div>
          <div className="recap-block">
            <h3>Best player streaks</h3>
            <div className="recap-pair">
              {sides.map((s) => {
                const streak = summary.best[s];
                const player = analytics[s].players.find(
                  (p) => p.playerId === streak?.end.playerId
                );
                return (
                  streak &&
                  player && (
                    <span key={s}>
                      <CharacterAvatar
                        size="micro"
                        colors={{
                          primary: game[s].primaryColor,
                          secondary: game[s].secondaryColor
                        }}
                        identityKey={player.playerId}
                        name={player.displayName}
                      />
                      <span>
                        <small>{player.displayName}</small>
                        <strong>{streak.points}</strong> at{" "}
                        {playTime(streak.end)}
                      </span>
                    </span>
                  )
                );
              })}
            </div>
          </div>
        </>
      )}
      <div className="recap-block">
        <h3>Details</h3>
        <strong>{game.arenaName}</strong>
        {game.arenaName === game.home.arenaName && (
          <div>{game.home.arenaLocation}</div>
        )}
      </div>
    </div>
  );
}
