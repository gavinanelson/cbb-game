import "./game-recap-polish.css";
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
  ShotSymbol
} from "./phone-recap.js";

type Team = GameAnalyticsView["home"];
type Player = Team["players"][number];
type BoxPlayer = Omit<Player, "steals" | "blocks"> & {
  steals?: number;
  blocks?: number;
};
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
const playerSteals = (p: BoxPlayer) => (p as { steals?: number }).steals ?? 0;
const playerBlocks = (p: BoxPlayer) => (p as { blocks?: number }).blocks ?? 0;

const zoneShortLabels: Record<Zone, string> = {
  rim: "Rim",
  midrange: "Mid",
  threePoint: "3PT"
};
const zoneOrder: Zone[] = ["rim", "midrange", "threePoint"];

type Column = {
  title: string;
  name: string;
  cellClass?: string;
  value: (p: BoxPlayer) => number | null;
  render?: (p: BoxPlayer) => ReactNode;
};

const columns: Column[] = [
  {
    title: "MIN",
    name: "Minutes",
    value: (p) => p.minutesSeconds,
    render: (p) => (p.minutesSeconds === 0 ? "DNP" : clock(p.minutesSeconds))
  },
  {
    title: "PTS",
    name: "Points",
    cellClass: "is-points",
    value: (p) => p.points
  },
  {
    title: "REB",
    name: "Rebounds",
    value: (p) => p.offensiveRebounds + p.defensiveRebounds
  },
  { title: "AST", name: "Assists", value: (p) => p.assists },
  { title: "STL", name: "Steals", value: playerSteals },
  { title: "BLK", name: "Blocks", value: playerBlocks },
  {
    title: "FG",
    name: "Field goals made and attempted",
    value: (p) => p.fieldGoalsMade,
    render: (p) => `${p.fieldGoalsMade}–${p.fieldGoalsAttempted}`
  },
  {
    title: "3PT",
    name: "Three pointers made and attempted",
    value: (p) => p.threePointersMade,
    render: (p) => `${p.threePointersMade}–${p.threePointersAttempted}`
  },
  {
    title: "FT",
    name: "Free throws made and attempted",
    value: (p) => p.freeThrowsMade,
    render: (p) => `${p.freeThrowsMade}–${p.freeThrowsAttempted}`
  },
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
    title: "+/−",
    name: "Plus minus",
    value: (p) => p.plusMinus,
    render: (p) => <PlusMinus value={p.plusMinus} />
  },
  {
    title: "FG%",
    name: "Field goal percentage",
    value: (p) => percent(p.fieldGoalsMade, p.fieldGoalsAttempted),
    render: (p) => pct(percent(p.fieldGoalsMade, p.fieldGoalsAttempted))
  },
  {
    title: "3P%",
    name: "Three point percentage",
    value: (p) => percent(p.threePointersMade, p.threePointersAttempted),
    render: (p) => pct(percent(p.threePointersMade, p.threePointersAttempted))
  },
  {
    title: "FT%",
    name: "Free throw percentage",
    value: (p) => percent(p.freeThrowsMade, p.freeThrowsAttempted),
    render: (p) => pct(percent(p.freeThrowsMade, p.freeThrowsAttempted))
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
  },
  {
    title: "eFG%",
    name: "Effective field goal percentage",
    value: (p) => (p.fieldGoalsAttempted ? p.effectiveFieldGoalPermille : null),
    render: (p) =>
      pct(p.fieldGoalsAttempted ? p.effectiveFieldGoalPermille / 10 : null)
  }
];

type Sort = { title: string; ascending: boolean };
export function sortedPlayers<T extends BoxPlayer>(
  players: T[],
  sort: Sort
): T[] {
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

function teamLine(team: Team, margin: number): BoxPlayer {
  const sum = (get: (p: BoxPlayer) => number) =>
    team.players.reduce((n, p) => n + get(p as BoxPlayer), 0);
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
    steals: sum((p) => playerSteals(p)),
    blocks: sum((p) => playerBlocks(p)),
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
  player: BoxPlayer;
  program: Game["away"];
  team?: boolean;
  onPlayer: (id: string) => void;
}) {
  const p = player;
  const dnp = !team && p.minutesSeconds === 0;
  const clickable = !team && !dnp;
  const twoMade = p.fieldGoalsMade - p.threePointersMade;
  const twoAttempted = p.fieldGoalsAttempted - p.threePointersAttempted;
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
        ["REB", p.offensiveRebounds + p.defensiveRebounds],
        ["AST", p.assists],
        ["STL", playerSteals(p)],
        ["BLK", playerBlocks(p)],
        ["TO", p.turnovers],
        ["PF", p.personalFouls],
        ["OREB", p.offensiveRebounds],
        ["DREB", p.defensiveRebounds],
        [
          "2FG",
          twoMade + "/" + twoAttempted,
          pct(percent(twoMade, twoAttempted))
        ],
        [
          "eFG%",
          pct(p.fieldGoalsAttempted ? p.effectiveFieldGoalPermille / 10 : null)
        ],
        [
          "TS%",
          pct(
            p.fieldGoalsAttempted + p.freeThrowsAttempted
              ? p.trueShootingPermille / 10
              : null
          )
        ]
      ]
    : [
        [
          "MIN",
          p.minutesSeconds < 60 ? "<1" : Math.round(p.minutesSeconds / 60)
        ],
        ["PTS", p.points],
        ["REB", p.offensiveRebounds + p.defensiveRebounds],
        ["AST", p.assists],
        ["STL", playerSteals(p)],
        ["BLK", playerBlocks(p)],
        ["+/−", <PlusMinus value={p.plusMinus} />],
        ["FG", p.fieldGoalsMade + "/" + p.fieldGoalsAttempted],
        ["3FG", p.threePointersMade + "/" + p.threePointersAttempted],
        ["FT", p.freeThrowsMade + "/" + p.freeThrowsAttempted],
        ["TO", p.turnovers],
        ["PF", p.personalFouls],
        ["OREB", p.offensiveRebounds],
        ["DREB", p.defensiveRebounds],
        ["FG%", pct(percent(p.fieldGoalsMade, p.fieldGoalsAttempted))],
        ["3P%", pct(percent(p.threePointersMade, p.threePointersAttempted))],
        ["FT%", pct(percent(p.freeThrowsMade, p.freeThrowsAttempted))],
        [
          "eFG%",
          pct(p.fieldGoalsAttempted ? p.effectiveFieldGoalPermille / 10 : null)
        ],
        [
          "TS%",
          pct(
            p.fieldGoalsAttempted + p.freeThrowsAttempted
              ? p.trueShootingPermille / 10
              : null
          )
        ]
      ];

  return (
    <div
      className="recap-player"
      data-team={team ? "true" : undefined}
      data-dnp={dnp ? "true" : undefined}
      data-clickable={clickable ? "true" : undefined}
      onClick={clickable ? () => onPlayer(p.playerId) : undefined}
    >
      <div className="recap-player__lead">
        {team ? (
          <Mark team={program} />
        ) : clickable ? (
          <button
            type="button"
            className="recap-player__avatar-btn"
            aria-label={`See ${p.displayName} shots, ${p.points} points, ${clock(p.minutesSeconds)} minutes`}
            onClick={(event) => {
              event.stopPropagation();
              onPlayer(p.playerId);
            }}
          >
            <CharacterAvatar
              name={p.displayName}
              size="micro"
              colors={{
                primary: program.primaryColor,
                secondary: program.secondaryColor
              }}
              identityKey={p.playerId}
            />
          </button>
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
      </div>
      <div className="recap-player__main">
        <span className="recap-name">
          {team ? "Team totals" : p.displayName}
        </span>
        {team || p.minutesSeconds > 0 ? (
          <span className="recap-line">
            {stats.map(([label, value, split]) => (
              <span key={label} data-stat={label}>
                <strong>{value}</strong>
                <small>{label}</small>
                {split && <small className="recap-split">{split}</small>}
              </span>
            ))}
          </span>
        ) : (
          <small className="recap-dnp">Did not play</small>
        )}
      </div>
    </div>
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
  const players = sortedPlayers(team.players as BoxPlayer[], sort);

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
          <span>{title}</span>
          {active && (
            <span aria-hidden="true">{sort.ascending ? "↑" : "↓"}</span>
          )}
        </button>
      </th>
    );
  }

  function row(p: BoxPlayer, isTotal = false) {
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
            {!isTotal && p.minutesSeconds === 0
              ? c.title === "MIN"
                ? "DNP"
                : "—"
              : (c.render?.(p) ?? c.value(p))}
          </td>
        ))}
      </tr>
    );
  }

  function jump(title: string) {
    const el = scroll.current;
    const cells = el?.querySelectorAll("thead th");
    const target = cells?.[columns.findIndex((c) => c.title === title) + 1];
    if (el && target && cells?.[0]) {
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
  }

  return (
    <section hidden={hidden} aria-label={name + " box score"}>
      <div
        className="recap-box-scroll recap-box-scroll--team"
        tabIndex={0}
        role="region"
        aria-label={name + " team totals, swipe for more stats"}
      >
        <div className="recap-box-inner">
          <CompactLine
            player={total}
            team
            program={program}
            onPlayer={onPlayer}
          />
        </div>
      </div>
      <div
        className="recap-box-scroll recap-box-scroll--roster"
        tabIndex={0}
        role="region"
        aria-label={name + " player box score, swipe for more stats"}
      >
        <div className="recap-box-inner">
          {players.map((player) => (
            <CompactLine
              key={player.playerId}
              program={program}
              player={player}
              onPlayer={onPlayer}
            />
          ))}
        </div>
      </div>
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

function periodChipLabel(n: number) {
  return n === 1
    ? "1st"
    : n === 2
      ? "2nd"
      : "OT" + (n > 3 ? " " + (n - 2) : "");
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
    Math.min(490, Math.max(10, s.xTenths + 250)),
    Math.min(460, Math.max(10, s.yTenths))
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

function GamePerformance({ player }: { player: BoxPlayer }) {
  if (!player.minutesSeconds) return <p className="no-minutes">Did not play</p>;
  return (
    <div aria-label="Full game performance" className="player-performance">
      <StatLine
        headline
        values={[
          ["PTS", player.points],
          ["REB", player.offensiveRebounds + player.defensiveRebounds],
          ["AST", player.assists],
          ["STL", playerSteals(player)],
          ["BLK", playerBlocks(player)],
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
          hardwood
        />
      )}
    </div>
  );
}

function Shots({
  locked = false,
  hardwood = false,
  shots,
  allShots,
  game,
  side,
  onSideChange,
  names,
  filter,
  change,
  team,
  hidden
}: {
  locked?: boolean;
  hardwood?: boolean;
  shots: PhoneShot[];
  allShots?: PhoneShot[] | undefined;
  game?: Game | undefined;
  side?: "away" | "home" | undefined;
  onSideChange?: ((side: "away" | "home") => void) | undefined;
  names: Map<string, string>;
  filter: ShotFilter;
  change: (next: ShotFilter) => void;
  team?: Team | undefined;
  hidden: boolean;
}) {
  const showHardwood = hardwood || (!!team && !locked);
  const [picked, setPicked] = useState<number>();
  const performer = team?.players.find((p) => p.playerId === filter.player);
  const visible = filterShots(shots, filter);
  const sample = filterShots(shots, { ...filter, outcome: "all", zone: "" });
  const attempts = filterShots(sample, { ...initial, zone: filter.zone });
  const makes = attempts.filter((s) => s.made).length;
  const selected = visible.findIndex((s) => s.sequence === picked);
  const current = visible[selected];

  // Count attempts/makes per shooter for the active team (excluding DNP / 0-shot players).
  const shooterStats = new Map<string, { made: number; attempted: number }>();
  for (const shot of shots) {
    if (!shot.playerId) continue;
    const entry = shooterStats.get(shot.playerId) ?? { made: 0, attempted: 0 };
    entry.attempted += 1;
    if (shot.made) entry.made += 1;
    shooterStats.set(shot.playerId, entry);
  }
  const shooterIds = Array.from(shooterStats.keys()).toSorted((a, b) => {
    const sa = shooterStats.get(a)!;
    const sb = shooterStats.get(b)!;
    return (
      sb.attempted - sa.attempted ||
      sb.made - sa.made ||
      (names.get(a) ?? a).localeCompare(names.get(b) ?? b)
    );
  });
  if (filter.player && !shooterStats.has(filter.player)) {
    shooterIds.push(filter.player);
  }
  const teamMakes = shots.filter((s) => s.made).length;

  const periods = Array.from(
    new Set(shots.flatMap((s) => (s.period ? [s.period] : [])))
  ).sort((a, b) => a - b);
  const hasZones = shots.some((s) => s.zone);

  function update(part: Partial<ShotFilter>) {
    setPicked(undefined);
    change({ ...filter, ...part });
  }

  function step(direction: number) {
    if (!visible.length) return;
    const i =
      selected < 0
        ? direction === 1
          ? 0
          : visible.length - 1
        : (selected + direction + visible.length) % visible.length;
    setPicked(visible[i]?.sequence);
  }

  function formatCurrentHeadline(shot: PhoneShot) {
    const shooter =
      (shot.playerId ? names.get(shot.playerId) : undefined) ??
      team?.players.find((p) => p.playerId === shot.playerId)?.displayName ??
      "Shot";
    const result = shot.made ? "Made" : "Missed";
    const zoneText = shot.zone ? ` ${zoneShortLabels[shot.zone]}` : "";
    const timeParts: string[] = [];
    if (shot.clock != null) timeParts.push(clock(shot.clock));
    if (shot.period) timeParts.push(periodLabel(shot.period));
    const timeText = timeParts.length ? ` · ${timeParts.join(" ")}` : "";
    return `${shooter} · ${result}${zoneText}${timeText}`;
  }

  const orderedShots = current
    ? [...visible.filter((s) => s !== current), current]
    : visible;

  return (
    <section className="phone-shots" aria-label="Shot chart" hidden={hidden}>
      {!locked && game && side && onSideChange && (
        <div
          className="shot-team-switch"
          role="group"
          aria-label="Select team shot chart"
        >
          {(["away", "home"] as const).map((key) => {
            const program = game[key];
            const teamShots = (allShots ?? shots).filter(
              (s) => s.teamId === program.id
            );
            const madeCount = teamShots.filter((s) => s.made).length;
            return (
              <button
                type="button"
                key={key}
                aria-pressed={key === side}
                aria-label={`${program.shortName} shots (${madeCount}/${teamShots.length})`}
                onClick={() => onSideChange(key)}
              >
                <Mark team={program} />
                <span className="shot-team-switch__name">
                  {program.shortName}
                </span>
                <span className="shot-team-switch__count">
                  ({madeCount}/{teamShots.length})
                </span>
              </button>
            );
          })}
        </div>
      )}

      {!locked && (
        <div
          className="shot-player-bar"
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
          <span className="shot-player-bar__label">Player</span>
          <label className="shot-player-bar__select-wrap">
            <select
              aria-label="Shooter"
              value={filter.player}
              onChange={(e) => update({ player: e.target.value })}
            >
              <option value="">
                All players ({teamMakes}/{shots.length})
              </option>
              {shooterIds.map((id) => {
                const stat = shooterStats.get(id) ?? { made: 0, attempted: 0 };
                const label =
                  names.get(id) ??
                  team?.players.find((p) => p.playerId === id)?.displayName ??
                  id;
                return (
                  <option value={id} key={id}>
                    {label} ({stat.made}/{stat.attempted})
                  </option>
                );
              })}
            </select>
          </label>
        </div>
      )}

      <div className="shot-chip-groups">
        {periods.length > 0 && (
          <div
            className="shot-chip-row"
            role="group"
            aria-label="Period filter"
          >
            <div className="shot-chip-row__group">
              <button
                type="button"
                aria-pressed={filter.period === 0}
                onClick={() => update({ period: 0 })}
              >
                All
              </button>
              {periods.map((p) => (
                <button
                  type="button"
                  key={p}
                  aria-pressed={filter.period === p}
                  onClick={() => update({ period: p })}
                >
                  {periodChipLabel(p)}
                </button>
              ))}
            </div>
          </div>
        )}
        <div
          className="shot-chip-row"
          role="group"
          aria-label="Result and zone filters"
        >
          <div className="shot-chip-row__group">
            {(
              [
                ["all", "All"],
                ["made", "Makes"],
                ["missed", "Misses"]
              ] as const
            ).map(([value, label]) => (
              <button
                type="button"
                key={value}
                aria-pressed={filter.outcome === value}
                onClick={() => update({ outcome: value })}
              >
                {label}
              </button>
            ))}
          </div>
          {hasZones && (
            <>
              <span className="shot-chip-row__divider" aria-hidden="true" />
              <div className="shot-chip-row__group">
                <button
                  type="button"
                  aria-pressed={filter.zone === ""}
                  onClick={() => update({ zone: "" })}
                >
                  All
                </button>
                {zoneOrder.map((zone) => (
                  <button
                    type="button"
                    key={zone}
                    aria-pressed={filter.zone === zone}
                    onClick={() =>
                      update({ zone: filter.zone === zone ? "" : zone })
                    }
                  >
                    {zoneShortLabels[zone]}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {performer && <GamePerformance player={performer} />}

      <div className="shot-summary">
        <strong>
          {makes}/{attempts.length} FG · {pct(percent(makes, attempts.length))}
        </strong>
        <span className="shot-legend">
          <span className="shot-legend__item">
            <span className="shot-glyph-make" aria-hidden="true" />
            Made
          </span>
          <span className="shot-legend__item">
            <span className="shot-glyph-miss" aria-hidden="true">
              ×
            </span>
            Missed
          </span>
        </span>
      </div>

      <svg
        className="phone-court"
        viewBox="0 0 500 470"
        role="img"
        aria-label={`${visible.length} shot locations. Tap a shot or use previous and next to review each attempt.`}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          const x = ((event.clientX - rect.left) * 500) / rect.width;
          const y = ((event.clientY - rect.top) * 470) / rect.height;
          let best = 44;
          let id: number | undefined;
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
        {showHardwood ? (
          <Hardwood />
        ) : (
          <g stroke="#586679" strokeWidth="2" fill="none">
            <rect x="2" y="2" width="496" height="466" rx="6" />
            <path d="M190 2V189H310V2 M30 2V80A221.5 221.5 0 0 0 470 80V2 M190 468A60 60 0 0 1 310 468 M220 42H280 M210 54A40 40 0 0 0 290 54" />
            <circle cx="250" cy="189" r="60" />
            <circle cx="250" cy="54" r="8" stroke="#ffac75" />
          </g>
        )}
        {orderedShots.map((s) => (
          <g key={s.sequence} opacity={current && s !== current ? 0.35 : 1}>
            <ShotSymbol shot={s} />
          </g>
        ))}
        {current && (
          <g pointerEvents="none">
            <circle
              cx={position(current)[0]}
              cy={position(current)[1]}
              r="18"
              fill="none"
              stroke="#050506"
              strokeWidth="2.5"
              opacity="0.7"
            />
            <circle
              cx={position(current)[0]}
              cy={position(current)[1]}
              r="15.5"
              fill="none"
              stroke="#ffffff"
              strokeWidth="3.5"
            />
          </g>
        )}
        {!visible.length && (
          <text
            x="250"
            y="365"
            fill={showHardwood ? "#322016" : "#bdccdf"}
            textAnchor="middle"
            fontSize="20"
            fontWeight="600"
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
              <strong>{formatCurrentHeadline(current)}</strong>
              <small>
                Shot {selected + 1} of {visible.length}
              </small>
            </>
          ) : (
            <span>
              {visible.length
                ? "Tap a shot or use ‹ › to inspect"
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

      {hasZones && (
        <div
          className="shot-zone-strip"
          role="group"
          aria-label="Zone breakdown"
        >
          {zoneOrder.map((zone) => {
            const zoneShots = sample.filter((s) => s.zone === zone);
            const count = zoneShots.filter((s) => s.made).length;
            const rateText = pct(percent(count, zoneShots.length));
            return (
              <button
                key={zone}
                type="button"
                aria-pressed={filter.zone === zone}
                onClick={() =>
                  update({ zone: filter.zone === zone ? "" : zone })
                }
              >
                <span className="shot-zone-strip__label">
                  {zoneShortLabels[zone]}
                </span>
                <span className="shot-zone-strip__stat">
                  {count}/{zoneShots.length} ({rateText})
                </span>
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
        nav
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
        allShots={shots}
        game={game}
        side={side}
        onSideChange={selectSide}
        hardwood={!!analytics}
        names={names}
        filter={filter}
        change={setFilter}
        team={team}
        hidden={section !== "Shots"}
      />
    </div>
  );
}
