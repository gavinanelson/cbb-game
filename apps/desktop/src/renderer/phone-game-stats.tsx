import { PlusMinus } from "./data-grammar.js";
import { GameStory } from "./game-story.js";
import { CharacterAvatar } from "./identity-system.js";
import type { GameAnalyticsView } from "@cbb/contracts";
import { useRef, useState, type ReactNode } from "react";
import {
  FinalScore,
  GameOverview,
  Hardwood,
  Mark,
  ShotSymbol,
  teamCode
} from "./phone-recap.js";
import { ProgramMark } from "./program-mark.js";

type Team = GameAnalyticsView["home"];
type Player = Team["players"][number];
type Game = GameAnalyticsView["game"];
type Zone = GameAnalyticsView["shotChart"][number]["zone"];
export interface PhoneShot {
  sequence: number;
  teamId: string | null | undefined;
  playerId: string | null | undefined;
  xTenths: number;
  yTenths: number;
  made: boolean;
  zone?: Zone;
  period: number | null | undefined;
  clock: number | null | undefined;
}
const clock = (n: number) =>
  `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
const percent = (made: number, tried: number) =>
  tried ? (100 * made) / tried : null;
const pct = (value: number | null) =>
  value === null ? "—" : value.toFixed(1) + "%";
const zones = { rim: "At rim", midrange: "Midrange", threePoint: "Threes" };
type Column = {
  title: string;
  name: string;
  value: (p: Player) => number | null;
  render?: (p: Player) => ReactNode;
};
function shooting(
  title: string,
  name: string,
  made: (p: Player) => number,
  tried: (p: Player) => number
): Column[] {
  const rate = (p: Player) => percent(made(p), tried(p));
  return [
    {
      title,
      name: name + " made and attempted",
      value: made,
      render: (p) => `${made(p)}–${tried(p)}`
    },
    {
      title: title + "%",
      name: name + " percentage",
      value: rate,
      render: (p) => pct(rate(p))
    }
  ];
}
const columns: Column[] = [
  { title: "PTS", name: "Points", value: (p) => p.points },
  {
    title: "REB",
    name: "Rebounds",
    value: (p) => p.offensiveRebounds + p.defensiveRebounds
  },
  { title: "AST", name: "Assists", value: (p) => p.assists },
  {
    title: "+/−",
    name: "Plus minus",
    value: (p) => p.plusMinus,
    render: (p) => <PlusMinus value={p.plusMinus} />
  },
  {
    title: "MIN",
    name: "Minutes",
    value: (p) => p.minutesSeconds,
    render: (p) => clock(p.minutesSeconds)
  },
  ...shooting(
    "FG",
    "Field goals",
    (p) => p.fieldGoalsMade,
    (p) => p.fieldGoalsAttempted
  ),
  ...shooting(
    "3P",
    "Three pointers",
    (p) => p.threePointersMade,
    (p) => p.threePointersAttempted
  ),
  ...shooting(
    "FT",
    "Free throws",
    (p) => p.freeThrowsMade,
    (p) => p.freeThrowsAttempted
  ),
  ...shooting(
    "2P",
    "Two pointers",
    (p) => p.fieldGoalsMade - p.threePointersMade,
    (p) => p.fieldGoalsAttempted - p.threePointersAttempted
  ),
  {
    title: "OREB",
    name: "Offensive rebounds",
    value: (p) => p.offensiveRebounds
  },
  {
    title: "DREB",
    name: "Defensive rebounds",
    value: (p) => p.defensiveRebounds
  },
  { title: "TO", name: "Turnovers", value: (p) => p.turnovers },
  { title: "PF", name: "Personal fouls", value: (p) => p.personalFouls },
  {
    title: "eFG%",
    name: "Effective field goal percentage",
    value: (p) => (p.fieldGoalsAttempted ? p.effectiveFieldGoalPermille : null),
    render: (p) =>
      pct(p.fieldGoalsAttempted ? p.effectiveFieldGoalPermille / 10 : null)
  },
  {
    title: "TS%",
    name: "True shooting percentage",
    value: (p) =>
      p.fieldGoalsAttempted + p.freeThrowsAttempted
        ? p.trueShootingPermille
        : null,
    render: (p) =>
      pct(
        p.fieldGoalsAttempted + p.freeThrowsAttempted
          ? p.trueShootingPermille / 10
          : null
      )
  }
];
type Sort = { title: string; ascending: boolean };
export function sortedPlayers(players: Player[], sort: Sort) {
  const column = columns.find((c) => c.title === sort.title);
  return players.toSorted((a, b) => {
    if ((a.minutesSeconds === 0) !== (b.minutesSeconds === 0))
      return a.minutesSeconds === 0 ? 1 : -1;
    if (!column)
      return (
        (sort.ascending ? 1 : -1) * a.displayName.localeCompare(b.displayName)
      );
    const x = column.value(a),
      y = column.value(b);
    if (x === null || y === null)
      return Number(x === null) - Number(y === null);
    return (
      (sort.ascending ? x - y : y - x) ||
      b.minutesSeconds - a.minutesSeconds ||
      a.displayName.localeCompare(b.displayName)
    );
  });
}
function teamLine(team: Team, margin: number): Player {
  const sum = (get: (p: Player) => number) =>
    team.players.reduce((n, p) => n + get(p), 0);
  return {
    playerId: "total",
    displayName: "Team",
    points: team.points,
    plusMinus: margin,
    minutesSeconds: sum((p) => p.minutesSeconds),
    fieldGoalsMade: sum((p) => p.fieldGoalsMade),
    fieldGoalsAttempted: sum((p) => p.fieldGoalsAttempted),
    threePointersMade: sum((p) => p.threePointersMade),
    threePointersAttempted: sum((p) => p.threePointersAttempted),
    freeThrowsMade: sum((p) => p.freeThrowsMade),
    freeThrowsAttempted: sum((p) => p.freeThrowsAttempted),
    offensiveRebounds: sum((p) => p.offensiveRebounds),
    defensiveRebounds: sum((p) => p.defensiveRebounds),
    assists: sum((p) => p.assists),
    turnovers: sum((p) => p.turnovers),
    personalFouls: sum((p) => p.personalFouls),
    effectiveFieldGoalPermille: team.effectiveFieldGoalPermille,
    trueShootingPermille: team.trueShootingPermille,
    finalFatigue: 0,
    assistTurnoverRatioMilli: 0
  };
}
function CompactLine({
  player,
  team,
  program,
  onPlayer
}: {
  player: Player;
  program: Game["away"];
  team?: boolean;
  onPlayer: (id: string) => void;
}) {
  const p = player;
  const stats: [string, ReactNode, string?][] = team
    ? [
        [
          "FG",
          p.fieldGoalsMade + "/" + p.fieldGoalsAttempted,
          pct(percent(p.fieldGoalsMade, p.fieldGoalsAttempted))
        ],
        [
          "3FG",
          p.threePointersMade + "/" + p.threePointersAttempted,
          pct(percent(p.threePointersMade, p.threePointersAttempted))
        ],
        [
          "FT",
          p.freeThrowsMade + "/" + p.freeThrowsAttempted,
          pct(percent(p.freeThrowsMade, p.freeThrowsAttempted))
        ],
        ["TO", p.turnovers],
        ["REB", p.offensiveRebounds + p.defensiveRebounds],
        ["AST", p.assists]
      ]
    : [
        [
          "MIN",
          p.minutesSeconds < 60 ? "<1" : Math.round(p.minutesSeconds / 60)
        ],
        ["PTS", p.points],
        ["REB", p.offensiveRebounds + p.defensiveRebounds],
        ["AST", p.assists],
        ["TO", p.turnovers],
        ["+/−", <PlusMinus value={p.plusMinus} />],
        ["FG", p.fieldGoalsMade + "/" + p.fieldGoalsAttempted]
      ];
  const body = (
    <>
      {team ? (
        <Mark team={program} />
      ) : (
        <CharacterAvatar
          name={p.displayName}
          size="micro"
          colors={{
            primary: program.primaryColor,
            secondary: program.secondaryColor
          }}
          identityKey={p.playerId}
        />
      )}
      <span>
        <span className="recap-name">
          {team ? "Team totals" : p.displayName}
        </span>
        {p.minutesSeconds ? (
          <span className="recap-line">
            {stats.map(([label, value, split]) => (
              <span key={label}>
                <strong>{value}</strong>
                <small>{label}</small>
                {split && <small>{split}</small>}
              </span>
            ))}
          </span>
        ) : (
          <small>Did not play</small>
        )}
      </span>
    </>
  );
  return team || !p.minutesSeconds ? (
    <div className="recap-player">{body}</div>
  ) : (
    <button
      type="button"
      className="recap-player"
      aria-label={`See ${p.displayName} shots, ${p.points} points, ${clock(p.minutesSeconds)} minutes`}
      onClick={() => onPlayer(p.playerId)}
    >
      {body}
    </button>
  );
}

function Box({
  team,
  margin,
  program,
  onPlayer,
  hidden
}: {
  team: Team;
  margin: number;
  program: Game["home"];
  onPlayer: (id: string) => void;
  hidden: boolean;
}) {
  const [sort, setSort] = useState<Sort>({ title: "MIN", ascending: false });
  const scroll = useRef<HTMLDivElement>(null);
  const name = program.shortName;
  const total = teamLine(team, margin);
  const players = sortedPlayers(team.players, sort);
  function heading(title: string, label: string) {
    const active = sort.title === title;
    return (
      <th
        scope="col"
        key={title}
        aria-sort={
          active ? (sort.ascending ? "ascending" : "descending") : undefined
        }
      >
        <button
          type="button"
          aria-label={"Sort by " + label}
          onClick={() =>
            setSort({
              title,
              ascending: active ? !sort.ascending : title === "Player"
            })
          }
        >
          {title}
          {active && (
            <span aria-hidden="true">{sort.ascending ? "↑" : "↓"}</span>
          )}
        </button>
      </th>
    );
  }
  function row(p: Player, isTotal = false) {
    return (
      <tr key={p.playerId}>
        <th scope="row">
          {isTotal ? (
            p.displayName
          ) : (
            <button
              type="button"
              aria-label={`See ${p.displayName} shots`}
              onClick={() => onPlayer(p.playerId)}
            >
              <CharacterAvatar
                size="micro"
                name={p.displayName}
                colors={{
                  primary: program.primaryColor,
                  secondary: program.secondaryColor
                }}
                identityKey={p.playerId}
              />
              <span>{p.displayName}</span>
            </button>
          )}
        </th>
        {columns.map((c) => (
          <td key={c.title}>
            {p.minutesSeconds === 0 ? "—" : (c.render?.(p) ?? c.value(p))}
          </td>
        ))}
      </tr>
    );
  }
  function jump(title: string) {
    const el = scroll.current;
    const cells = el?.querySelectorAll("thead th");
    const target = cells?.[columns.findIndex((c) => c.title === title) + 1];
    if (el && target && cells?.[0])
      el.scrollTo({
        left:
          target.getBoundingClientRect().left -
          cells[0].getBoundingClientRect().right +
          el.scrollLeft,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth"
      });
  }
  return (
    <section hidden={hidden} aria-label={name + " box score"}>
      <CompactLine player={total} team program={program} onPlayer={onPlayer} />
      {players.map((player) => (
        <CompactLine
          key={player.playerId}
          program={program}
          player={player}
          onPlayer={onPlayer}
        />
      ))}
      <details className="recap-table">
        <summary>Full box score · Sort and compare</summary>
        <div className="stat-jumps">
          <button type="button" onClick={() => jump("PTS")}>
            Scoring
          </button>
          <button type="button" onClick={() => jump("FG")}>
            Shooting
          </button>
          <button type="button" onClick={() => jump("FT")}>
            Free throws
          </button>
          <button type="button" onClick={() => jump("OREB")}>
            More
          </button>
        </div>
        <div
          className="stat-strip"
          ref={scroll}
          tabIndex={0}
          role="region"
          aria-label="Swipe for more stats"
        >
          <table aria-label={name + " player stats"}>
            <thead>
              <tr>
                {heading("Player", "name")}
                {columns.map((c) => heading(c.title, c.name))}
              </tr>
            </thead>
            <tbody>{players.map((p) => row(p))}</tbody>
            <tfoot>{row(total, true)}</tfoot>
          </table>
        </div>
      </details>
      <div className="stat-rates">
        {(
          [
            ["Offensive rating", team.offensiveRatingMilli],
            ["Defensive rating", team.defensiveRatingMilli],
            ["Net rating", team.netRatingMilli]
          ] as const
        ).map(([key, value]) => (
          <span key={key}>
            {key}
            <strong>{(value / 1000).toFixed(1)}</strong>
          </span>
        ))}
      </div>
    </section>
  );
}

type ShotFilter = {
  player: string;
  period: number;
  outcome: "all" | "made" | "missed";
  zone: Zone | "";
};
const initial: ShotFilter = { player: "", period: 0, outcome: "all", zone: "" };
function periodLabel(n: number) {
  return n === 1 ? "1st half" : n === 2 ? "2nd half" : "OT " + (n - 2);
}
export function filterShots(shots: PhoneShot[], filter: ShotFilter) {
  return shots.filter(
    (s) =>
      (!filter.player || s.playerId === filter.player) &&
      (!filter.period || s.period === filter.period) &&
      (!filter.zone || s.zone === filter.zone) &&
      (filter.outcome === "all" || s.made === (filter.outcome === "made"))
  );
}
function position(s: PhoneShot) {
  return [
    Math.min(492, Math.max(8, s.xTenths + 250)),
    Math.min(462, Math.max(8, s.yTenths))
  ] as const;
}
export function StatLine({
  values,
  headline = false
}: {
  values: [string, ReactNode][];
  headline?: boolean;
}) {
  return (
    <dl className={headline ? "player-line is-headline" : "player-line"}>
      {values.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function GamePerformance({ player }: { player: Player }) {
  if (!player.minutesSeconds) return <p className="no-minutes">Did not play</p>;
  return (
    <div aria-label="Full game performance" className="player-performance">
      <StatLine
        headline
        values={[
          ["PTS", player.points],
          ["REB", player.offensiveRebounds + player.defensiveRebounds],
          ["AST", player.assists],
          ["+ / −", <PlusMinus value={player.plusMinus} />]
        ]}
      />
      <StatLine
        values={[
          ["MIN", clock(player.minutesSeconds)],
          ["FG", player.fieldGoalsMade + "/" + player.fieldGoalsAttempted],
          [
            "3PT",
            player.threePointersMade + "/" + player.threePointersAttempted
          ],
          ["FT", player.freeThrowsMade + "/" + player.freeThrowsAttempted],
          [
            "TS%",
            player.fieldGoalsAttempted + player.freeThrowsAttempted
              ? pct(player.trueShootingPermille / 10)
              : "—"
          ]
        ]}
      />
      <StatLine
        values={[
          ["OREB", player.offensiveRebounds],
          ["DREB", player.defensiveRebounds],
          ["TO", player.turnovers],
          ["PF", player.personalFouls],
          [
            "eFG%",
            player.fieldGoalsAttempted
              ? pct(player.effectiveFieldGoalPermille / 10)
              : "—"
          ]
        ]}
      />
    </div>
  );
}

export function PlayerGameDetail({
  analytics,
  playerId,
  side
}: {
  analytics: GameAnalyticsView;
  playerId: string;
  side: "home" | "away";
}) {
  const [filter, setFilter] = useState({ ...initial, player: playerId });
  const player = analytics[side].players.find((p) => p.playerId === playerId);
  if (!player) return null;
  const points = analytics.shotChart
    .filter(
      (s) => s.playerId === playerId && s.teamId === analytics[side].programId
    )
    .map((s) => ({
      teamId: s.teamId,
      playerId: s.playerId,
      made: s.made,
      xTenths: s.xTenths,
      yTenths: s.yTenths,
      zone: s.zone,
      sequence: s.eventSequence,
      period: s.period,
      clock: s.gameClockSeconds
    }));
  return (
    <div className="phone-stats">
      <GamePerformance player={player} />
      {points.length > 0 && (
        <Shots
          filter={filter}
          change={setFilter}
          shots={points}
          names={new Map([[playerId, player.displayName]])}
          hidden={false}
          locked
        />
      )}
    </div>
  );
}

function Shots({
  locked = false,
  shots,
  names,
  filter,
  change,
  team,
  hidden
}: {
  locked?: boolean;
  shots: PhoneShot[];
  names: Map<string, string>;
  filter: ShotFilter;
  change: (next: ShotFilter) => void;
  team?: Team | undefined;
  hidden: boolean;
}) {
  const recap = !!team && !locked;
  const [picked, setPicked] = useState<number>();
  const performer = team?.players.find((p) => p.playerId === filter.player);
  const visible = filterShots(shots, filter);
  const sample = filterShots(shots, { ...filter, outcome: "all", zone: "" });
  const attempts = filterShots(sample, { ...initial, zone: filter.zone });
  const makes = attempts.filter((s) => s.made).length;
  const selected = visible.findIndex((s) => s.sequence === picked);
  const current = visible[selected];
  const playerIds =
    team?.players.map((p) => p.playerId) ??
    Array.from(new Set(shots.flatMap((s) => (s.playerId ? [s.playerId] : []))));
  const periods = Array.from(
    new Set(shots.flatMap((s) => (s.period ? [s.period] : [])))
  ).sort((a, b) => a - b);
  function update(part: Partial<ShotFilter>) {
    setPicked(undefined);
    change({ ...filter, ...part });
  }
  function step(direction: number) {
    const i =
      selected < 0
        ? direction === 1
          ? 0
          : visible.length - 1
        : (selected + direction + visible.length) % visible.length;
    setPicked(visible[i]?.sequence);
  }
  return (
    <section className="phone-shots" aria-label="Shot chart" hidden={hidden}>
      <div
        className="shot-options"
        onChange={(event) => {
          if (
            event.target instanceof HTMLSelectElement &&
            event.target.dataset.touch
          ) {
            event.target.blur();
            delete event.target.dataset.touch;
          }
        }}
        onPointerDown={(event) => {
          if (
            event.pointerType === "touch" &&
            event.target instanceof HTMLSelectElement
          )
            event.target.dataset.touch = "true";
        }}
      >
        {locked ? (
          <strong>Shots</strong>
        ) : (
          <label>
            <select
              aria-label="Shooter"
              value={filter.player}
              onChange={(e) => update({ player: e.target.value })}
            >
              <option value="">All players</option>
              {playerIds.map((id) => (
                <option value={id} key={id}>
                  {names.get(id)}
                </option>
              ))}
            </select>
          </label>
        )}
        {periods.length > 0 && (
          <label>
            <select
              aria-label="Period"
              value={filter.period}
              onChange={(e) => update({ period: Number(e.target.value) })}
            >
              <option value="0">Full game</option>
              {periods.map((p) => (
                <option value={p} key={p}>
                  {periodLabel(p)}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          <select
            aria-label="Shot result"
            value={filter.outcome}
            onChange={(e) =>
              update({ outcome: e.target.value as ShotFilter["outcome"] })
            }
          >
            <option value="all">All shots</option>
            <option value="made">Makes</option>
            <option value="missed">Misses</option>
          </select>
        </label>
      </div>
      {performer && <GamePerformance player={performer} />}
      <div className="shot-summary">
        <strong>
          {makes}/{attempts.length} FG · {pct(percent(makes, attempts.length))}
        </strong>
        <span>
          <i>●</i> Made　<b>{recap ? "■" : "×"}</b> Missed
        </span>
      </div>
      <svg
        className="phone-court"
        viewBox="0 0 500 470"
        role="img"
        aria-label={`${visible.length} shot locations. Use previous and next to review each attempt.`}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          const x = ((event.clientX - rect.left) * 500) / rect.width,
            y = ((event.clientY - rect.top) * 470) / rect.height;
          let best = 32,
            id;
          for (const shot of visible) {
            const [a, b] = position(shot);
            const distance = Math.hypot(x - a, y - b);
            if (distance < best) {
              best = distance;
              id = shot.sequence;
            }
          }
          setPicked(id);
        }}
      >
        {recap ? (
          <Hardwood />
        ) : (
          <g stroke="#586679" strokeWidth="2" fill="none">
            <rect x="2" y="2" width="496" height="466" rx="6" />
            <path d="M190 2V189H310V2 M30 2V80A221.5 221.5 0 0 0 470 80V2 M190 468A60 60 0 0 1 310 468 M220 42H280 M210 54A40 40 0 0 0 290 54" />
            <circle cx="250" cy="189" r="60" />
            <circle cx="250" cy="54" r="8" stroke="#ffac75" />
          </g>
        )}
        {visible.map((s) => {
          if (recap)
            return (
              <g key={s.sequence} opacity={current && s !== current ? 0.3 : 1}>
                <ShotSymbol shot={s} />
              </g>
            );
          const [x, y] = position(s);
          return (
            <g
              key={s.sequence}
              transform={`translate(${x} ${y})`}
              opacity={current && s !== current ? 0.3 : 1}
            >
              {s.made ? (
                <circle r="7" fill="#ffac75" stroke="#000" strokeWidth="2" />
              ) : (
                <path
                  d="M-5 -5L5 5M-5 5L5 -5"
                  stroke="#bdccdf"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
              )}
            </g>
          );
        })}
        {current && (
          <circle
            cx={position(current)[0]}
            cy={position(current)[1]}
            r="14"
            fill="none"
            stroke="white"
            strokeWidth="3"
          />
        )}
        {!visible.length && (
          <text
            x="250"
            y="365"
            fill={recap ? "#322016" : "#bdccdf"}
            textAnchor="middle"
            fontSize="20"
          >
            {shots.length ? "No matching attempts" : "No shots yet"}
          </text>
        )}
      </svg>
      <div className="shot-walk">
        <button
          type="button"
          disabled={!visible.length}
          aria-label="Previous shot"
          onClick={() => step(-1)}
        >
          ‹
        </button>
        <div aria-live="polite">
          {current ? (
            <>
              <strong>
                {current.playerId ? names.get(current.playerId) : "Shot"} ·{" "}
                {current.made ? "Made" : "Missed"}
              </strong>
              <small>
                {selected + 1}/{visible.length} ·{" "}
                {current.period ? periodLabel(current.period) + " " : ""}
                {current.clock != null ? clock(current.clock) : ""}
                {current.zone ? " · " + zones[current.zone] : ""}
              </small>
            </>
          ) : (
            <span>
              {visible.length
                ? "Tap a shot or use the arrows"
                : "No attempts to review"}
            </span>
          )}
        </div>
        <button
          type="button"
          disabled={!visible.length}
          aria-label="Next shot"
          onClick={() => step(1)}
        >
          ›
        </button>
      </div>
      {shots.some((s) => s.zone) && (
        <div className="shot-zones">
          {(Object.keys(zones) as Zone[]).map((zone) => {
            const zoneShots = sample.filter((s) => s.zone === zone);
            const count = zoneShots.filter((s) => s.made).length;
            return (
              <button
                key={zone}
                type="button"
                aria-pressed={filter.zone === zone}
                onClick={() =>
                  update({ zone: filter.zone === zone ? "" : zone })
                }
              >
                {zones[zone]}
                <strong>
                  {count}/{zoneShots.length}
                </strong>
                {pct(percent(count, zoneShots.length))}
              </button>
            );
          })}
        </div>
      )}
      {((!locked && filter.player) ||
        filter.period !== 0 ||
        filter.zone ||
        filter.outcome !== "all") && (
        <button
          type="button"
          className="shot-reset"
          onClick={() =>
            update(locked ? { ...initial, player: filter.player } : initial)
          }
        >
          Show all shots
        </button>
      )}
    </section>
  );
}

export function PhoneGameStats({
  onScout,
  analytics,
  game,
  controlled,
  section,
  onSection,
  nav,
  shots,
  names
}: {
  onScout?: ((programId: string) => void) | undefined;
  analytics: GameAnalyticsView | undefined;
  game: Game;
  controlled: string | undefined;
  section: string | undefined;
  onSection: (tab: string) => void;
  nav: ReactNode;
  shots: PhoneShot[];
  names: Map<string, string>;
}) {
  const [side, setSide] = useState<"home" | "away">(
    controlled === game.away.id ? "away" : "home"
  );
  const top = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState(initial);
  const team = analytics?.[side];
  const other = side === "home" ? "away" : "home";
  function open(nextSection: string) {
    onSection(nextSection);
    top.current?.scrollIntoView({ block: "start" });
  }
  function selectSide(next: "home" | "away") {
    if (side !== next) {
      setSide(next);
      setFilter(initial);
    }
  }
  function teamChoice(key: "home" | "away") {
    const program = game[key];
    return (
      <button
        type="button"
        aria-label={program.shortName + " shots"}
        aria-pressed={section !== "Plays" && key === side}
        onClick={() => selectSide(key)}
      >
        <ProgramMark
          className="stat-mark"
          decorative
          displayName={program.displayName}
          programId={program.id}
        />
        <span>{teamCode(program)}</span>
      </button>
    );
  }
  return (
    <div ref={top} className="phone-stats" data-final={!!analytics}>
      {analytics ? (
        <FinalScore
          onScout={onScout}
          analytics={analytics}
          choose={(next) => {
            selectSide(next);
            open("Box score");
          }}
          section={section}
          side={side}
          onSection={open}
        />
      ) : (
        <>
          {section === "Shots" && (
            <div className="stat-matchup">
              {teamChoice("home")}
              <small>Shots</small>
              {teamChoice("away")}
            </div>
          )}
          {nav}
        </>
      )}
      {analytics && section === "Game" && <GameStory analytics={analytics} />}
      {analytics && section === "Game" && (
        <GameOverview
          analytics={analytics}
          away={teamLine(
            analytics.away,
            analytics.away.points - analytics.home.points
          )}
          home={teamLine(
            analytics.home,
            analytics.home.points - analytics.away.points
          )}
          shots={shots}
          inspect={(next, period, outcome) => {
            setSide(next);
            setFilter({ ...initial, period, outcome });
            open("Shots");
          }}
        />
      )}
      {analytics && section === "Shots" && (
        <div className="recap-shooters">
          {(["away", "home"] as const).map((key) => (
            <button
              type="button"
              key={key}
              aria-pressed={key === side}
              aria-label={game[key].shortName + " shots"}
              onClick={() => selectSide(key)}
            >
              <Mark team={game[key]} />
              {teamCode(game[key])} shots
            </button>
          ))}
        </div>
      )}
      {analytics && team && (
        <Box
          team={team}
          margin={team.points - analytics[other].points}
          program={game[side]}
          hidden={section !== "Box score"}
          onPlayer={(player) => {
            setFilter({ ...initial, player });
            open("Shots");
          }}
        />
      )}
      <Shots
        key={side + ":" + filter.player}
        shots={shots.filter((s) => s.teamId === game[side].id)}
        names={names}
        filter={filter}
        change={setFilter}
        team={team}
        hidden={section !== "Shots"}
      />
    </div>
  );
}
