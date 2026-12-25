import { GameProgramLink } from "./game-program-link.js";
import { PlusMinus } from "./data-grammar.js";
import { GameStory } from "./game-story.js";
import { scoringSummary } from "./recap-scoring.js";
import { useWatchPlayback } from "./watch-playback.js";
import { PhoneGameStats } from "./phone-game-stats.js";
import { usePhone } from "./phone-navigation.js";
import type {
  GameAnalyticsView,
  GameExperienceMode,
  LiveGameEventView,
  LiveGameSessionView,
  WeekDashboard
} from "@cbb/contracts";
import { useRef, useState } from "react";

import {
  CommandConfirmationDialog,
  CommandStatus,
  type CommandStatusState
} from "./command-state.js";
import {
  CharacterAvatar,
  CoachIdentity,
  PlayerIdentity,
  type CharacterColors
} from "./identity-system.js";
import { ProgramMark } from "./program-mark.js";
import type { RouteId } from "./preview-model.js";

const previewLineup = [
  ["Marcus Cole", "03"],
  ["Andrés Reyes", "01"],
  ["Tariq Benton", "12"],
  ["Noah Ford", "31"],
  ["Jalen Okafor", "24"]
] as const;

export interface LiveGameRuntimeState {
  status: "demo" | "idle" | "busy" | "active" | "complete" | "error";
  mode: GameExperienceMode;
  events: LiveGameEventView[];
  session?: LiveGameSessionView | undefined;
  analytics?: GameAnalyticsView | undefined;
  analyticsRequest?:
    | {
        gameId: string;
        seasonId: string;
        returnRoute: RouteId;
      }
    | undefined;
  message: string;
}

export function beginGameAnalyticsRequest(
  current: LiveGameRuntimeState,
  request: NonNullable<LiveGameRuntimeState["analyticsRequest"]>
): LiveGameRuntimeState {
  return {
    ...current,
    status: "busy",
    events: [],
    session: undefined,
    analytics: undefined,
    analyticsRequest: request,
    message: "Loading the selected saved-game recap…"
  };
}

export function resolveLiveGameReturnRoute(
  sourceRoute?: RouteId | undefined,
  analyticsRequest?: LiveGameRuntimeState["analyticsRequest"] | undefined
): RouteId {
  return analyticsRequest?.returnRoute ?? sourceRoute ?? "week-dashboard";
}

interface LiveGameCoachView {
  colors?: CharacterColors | undefined;
  gameManagement: number;
  identityKey: string;
  preferredStyle: string;
}

interface LiveGameViewProps {
  onScout?: ((programId: string) => void) | undefined;
  activeProgramId?: string | undefined;
  analyticsGameIdWitness?: string | undefined;
  coach?: LiveGameCoachView | undefined;
  runtime?: LiveGameRuntimeState;
  dueGameId?: string | undefined;
  launchBlockReason?: string | undefined;
  resumeMode?: GameExperienceMode | undefined;
  previewGame?: WeekDashboard["upcomingGames"][number] | undefined;
  returnRoute?: RouteId | undefined;
  latestCompletedGameId?: string | undefined;
  finishRequestCount?: number | undefined;
  onModeChange?: (mode: GameExperienceMode) => void;
  onStart?: () => Promise<void>;
  onSimToGame?: (id: string) => void;
  onAdvance?: (watchBatches?: 1 | 4) => Promise<void>;
  onSubstitute?: (outId: string, inId: string) => Promise<void>;
  onChangeCoverage?: (
    defense: "standardMan" | "dropCoverage" | "twoThreeZone"
  ) => Promise<void>;
  onChangeTempo?: (pace: "deliberate" | "balanced" | "fast") => Promise<void>;
  onFinish?: () => Promise<void>;
  onClose?: () => Promise<void>;
  onOpenLatestAnalytics?: () => Promise<void>;
  onRetryAnalytics?: () => Promise<void>;
  sessionGameIdWitness?: string | undefined;
  startRequestCount?: number | undefined;
  storedGameDestinationWitness?: string | undefined;
}

function periodLabel(period: number): string {
  return period === 1
    ? "1st half"
    : period === 2
      ? "2nd half"
      : `OT ${period - 2}`;
}

function formatClock(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

function formatMinutes(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return remainingSeconds === 0
    ? String(minutes)
    : `${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
}

function formatPermille(value: number): string {
  return `${(value / 10).toFixed(1)}%`;
}

function formatRatingMilli(value: number, signed = false): string {
  const rating = value / 1_000;
  return `${signed && rating > 0 ? "+" : ""}${rating.toFixed(1)}`;
}

function formatCoachStyle(value: string): string {
  const [pace, offense, defense] = value.split(":");
  if (pace === undefined || offense === undefined || defense === undefined) {
    return value;
  }
  const paceLabel: Record<string, string> = {
    deliberate: "Deliberate tempo",
    balanced: "Balanced tempo",
    fast: "Fast tempo"
  };
  const offenseLabel: Record<string, string> = {
    balanced: "Balanced offense",
    motion: "Motion offense",
    "five-out": "Five-out offense",
    "four-out-one-in": "Four-out offense",
    "pick-and-roll-heavy": "Pick-and-roll offense"
  };
  const defenseLabel: Record<string, string> = {
    "three-two-zone": "3–2 zone",
    "two-three-zone": "2–3 zone",
    "standard-man": "Man defense",
    "switch-heavy-man": "Switching man",
    "pack-line": "Pack-line defense"
  };
  const readable = (token: string): string =>
    token
      .split("-")
      .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
      .join(" ");
  return [
    paceLabel[pace] ?? `${readable(pace)} tempo`,
    offenseLabel[offense] ?? `${readable(offense)} offense`,
    defenseLabel[defense] ?? readable(defense)
  ].join(" · ");
}

const eventTermLabels: Readonly<Record<string, string>> = {
  TransitionRimAttack: "transition rim attack",
  TransitionThree: "transition three",
  EarlyDragScreen: "early drag screen",
  HighPickAndRoll: "high pick-and-roll",
  SidePickAndRoll: "side pick-and-roll",
  PickAndPop: "pick-and-pop",
  Handoff: "handoff",
  DriveAndKick: "drive-and-kick",
  PostUp: "post-up",
  Isolation: "isolation",
  OffScreenShot: "off-screen action",
  Cut: "cut",
  Motion: "motion action",
  PrincetonAction: "Princeton action",
  LateClockCreation: "late-clock action",
  BadPass: "bad-pass",
  LostHandle: "lost-handle",
  OffensiveFoul: "offensive-foul",
  ShotClockViolation: "shot-clock violation",
  Travel: "traveling",
  ThreePoint: "three-point",
  Midrange: "midrange",
  Rim: "rim"
};

export function formatGameEventDescription(
  description: string,
  game: GameAnalyticsView["game"] | undefined,
  playerNames: ReadonlyMap<string, string>
): string {
  let formatted = description;
  const identities: [string, string][] = [
    ...(game === undefined
      ? []
      : ([
          [game.home.id, game.home.shortName],
          [game.away.id, game.away.shortName]
        ] satisfies [string, string][])),
    ...playerNames.entries()
  ];

  for (const [identity, label] of identities.toSorted(
    ([left], [right]) => right.length - left.length
  )) {
    formatted = formatted.replaceAll(identity, label);
  }
  for (const [term, label] of Object.entries(eventTermLabels)) {
    formatted = formatted.replaceAll(term, label);
  }

  return formatted
    .replace(/\bprg_[A-Za-z0-9_-]+\b/g, "A team")
    .replace(/\b(?:ply|player)_[A-Za-z0-9_-]+\b/g, "A player")
    .replace(
      /Overtime period (\d+) started/g,
      (_, period: string) =>
        `Overtime ${Math.max(1, Number(period) - 2)} started`
    )
    .replace(/Period 1 (started|ended)/g, "1st half $1")
    .replace(/Period 2 (started|ended)/g, "2nd half $1")
    .replace(
      /Period (\d+) ended/g,
      (_, period: string) => `Overtime ${Number(period) - 2} ended`
    )
    .replace(/committed a Steal turnover/g, "lost the ball to a steal")
    .replace(/secured an defensive rebound/g, "grabbed a defensive rebound")
    .replace(/secured an offensive rebound/g, "grabbed an offensive rebound")
    .replace(/a 3-point three-point shot/g, "a three-point shot")
    .replace(/a 2-point rim shot/g, "a shot at the rim")
    .replace(/a 2-point midrange shot/g, "a midrange shot");
}

// The persisted log marks the start of each possession. Keep standalone
// period boundaries and unmatched entries visible, even in a partial log.
export function groupPossessions<
  T extends { period: number; description: string }
>(latestFirst: T[]) {
  const groups: T[][] = [];
  let current: T[] | undefined;
  for (const entry of latestFirst.toReversed()) {
    if (entry.description.endsWith(" began a possession.")) {
      current = [entry];
      groups.push(current);
    } else if (
      !current ||
      current[0]?.period !== entry.period ||
      /^(Game ended|(?:1st half|2nd half|Overtime \d+) (?:started|ended))/.test(
        entry.description
      )
    ) {
      current = undefined;
      groups.push([entry]);
    } else {
      current.push(entry);
    }
  }
  return groups.reverse();
}

export function possessionOutcome<T extends { description: string }>(
  group: T[]
) {
  return (
    group.findLast((play) => /\bmade\b/i.test(play.description)) ??
    group.findLast(
      (play) =>
        !/ replaced | applied a tactical command\./.test(play.description)
    ) ??
    group.at(-1)!
  );
}

function courtPosition(value: number, maximum: number): string {
  const normalized = Math.max(0, Math.min(maximum, value)) / maximum;
  return `${normalized * 100}%`;
}

export type LiveGameFlowStep = "pregame" | "live" | "recap";

export function liveGameFlowStep(
  runtime: LiveGameRuntimeState
): LiveGameFlowStep {
  if (runtime.analytics !== undefined) return "recap";
  if (runtime.session !== undefined) return "live";
  return "pregame";
}

export function liveGameCommandState(
  runtime: LiveGameRuntimeState
): CommandStatusState {
  if (runtime.status === "busy") return "pending";
  if (runtime.status === "error") return "error";
  if (runtime.analytics !== undefined || runtime.session?.persisted === true) {
    return "saved";
  }
  return "neutral";
}

export function completedLiveGameRecapState(
  current: LiveGameRuntimeState,
  analytics: GameAnalyticsView
): LiveGameRuntimeState {
  return {
    status: "complete",
    mode: current.mode,
    events: [],
    session: undefined,
    analytics,
    message:
      "Final saved. Review the official box score, then continue from Scores or Schedule."
  };
}

function formatMode(mode: GameExperienceMode): string {
  return mode === "liveCoach"
    ? "Live coach"
    : mode.slice(0, 1).toUpperCase() + mode.slice(1);
}

function formatVenue(
  venue: WeekDashboard["upcomingGames"][number]["venue"]
): string {
  return venue === "home" ? "Home" : venue === "away" ? "Away" : "Neutral";
}

function recapReturnLabel(route: RouteId | undefined): string {
  const destinations: Partial<Record<RouteId, string>> = {
    "inbox-news": "Inbox",
    leaderboards: "Records",
    "live-game": "game mode",
    "national-tournament": "Tournament",
    "program-detail": "Program",
    rankings: "Rankings",
    schedule: "Schedule",
    scores: "Scores",
    standings: "Standings",
    statistics: "Statistics",
    history: "History",
    "week-dashboard": "Home"
  };
  return `Return to ${destinations[route ?? "week-dashboard"] ?? "previous page"}`;
}

const gameModePresentation: Record<
  GameExperienceMode,
  { description: string; behavior: string }
> = {
  instant: {
    description: "Simulate the game and go straight to the box score.",
    behavior: "Final score immediately"
  },
  watch: {
    description: "Follow the shot chart and play-by-play at your pace.",
    behavior: "Continuous or step by step"
  },
  liveCoach: {
    description:
      "Make substitutions and adjust tempo or coverage during breaks.",
    behavior: "Interactive checkpoints"
  }
};

function GameModePicker({
  disabled,
  mode,
  onModeChange
}: {
  disabled: boolean;
  mode: GameExperienceMode;
  onModeChange?: ((mode: GameExperienceMode) => void) | undefined;
}): React.JSX.Element {
  const phone = usePhone();
  const hints = {
    instant: "Go straight to the final score",
    watch: "Follow each stretch of play",
    liveCoach: "Make decisions at breaks"
  };
  return (
    <fieldset className="live-game-mode-picker">
      <legend>Choose your game experience</legend>
      {(["instant", "watch", "liveCoach"] as const).map((option) => {
        const presentation = gameModePresentation[option];
        const selected = mode === option;
        return (
          <label
            data-mode={option}
            data-selected={selected ? "true" : "false"}
            key={option}
          >
            <input
              aria-describedby={`live-game-mode-${option}-description`}
              checked={selected}
              disabled={disabled}
              name="live-game-mode"
              onChange={() => onModeChange?.(option)}
              type="radio"
              value={option}
            />
            <span className="experience-copy">
              <strong>{formatMode(option)}</strong>
              <small id={`live-game-mode-${option}-description`}>
                {phone ? hints[option] : presentation.description}
              </small>
            </span>
            <span className="experience-note">{presentation.behavior}</span>
          </label>
        );
      })}
    </fieldset>
  );
}

function formatSystem(system: string): string {
  return system
    .replaceAll(/([A-Z])/g, " $1")
    .replace(/^./, (letter) => letter.toUpperCase());
}

function liveTeamTotals(
  analytics: GameAnalyticsView | undefined,
  side: "home" | "away"
): { fieldGoals: string; rebounds: number; turnovers: number } | undefined {
  const team = analytics?.[side];
  if (team === undefined) {
    return undefined;
  }
  const fieldGoalsMade = team.players.reduce(
    (total, player) => total + player.fieldGoalsMade,
    0
  );
  const fieldGoalsAttempted = team.players.reduce(
    (total, player) => total + player.fieldGoalsAttempted,
    0
  );
  return {
    fieldGoals: `${fieldGoalsMade}–${fieldGoalsAttempted}`,
    rebounds: team.players.reduce(
      (total, player) =>
        total + player.offensiveRebounds + player.defensiveRebounds,
      0
    ),
    turnovers: team.players.reduce(
      (total, player) => total + player.turnovers,
      0
    )
  };
}

interface LiveGameShotPoint {
  made: boolean;
  sequence: number;
  teamId: string | null | undefined;
  xTenths: number;
  yTenths: number;
}

function HalfCourtShotMap({
  game,
  possessionTeamId,
  shots
}: {
  game: GameAnalyticsView["game"];
  possessionTeamId: string | null | undefined;
  shots: LiveGameShotPoint[];
}): React.JSX.Element {
  const homeMakes = shots.filter(
    (shot) => shot.teamId === game.home.id && shot.made
  ).length;
  const homeAttempts = shots.filter(
    (shot) => shot.teamId === game.home.id
  ).length;
  const awayMakes = shots.filter(
    (shot) => shot.teamId === game.away.id && shot.made
  ).length;
  const awayAttempts = shots.filter(
    (shot) => shot.teamId === game.away.id
  ).length;

  return (
    <figure className="live-game-shot-map">
      <div
        aria-label={`Normalized attacking half court with ${shots.length} shot location${
          shots.length === 1 ? "" : "s"
        }; ${homeMakes} of ${homeAttempts} for ${game.home.shortName} and ${awayMakes} of ${awayAttempts} for ${game.away.shortName}`}
        className="preview-court preview-court--half"
        data-possession-side={
          possessionTeamId === game.home.id
            ? "home"
            : possessionTeamId === game.away.id
              ? "away"
              : undefined
        }
        role="img"
        style={
          {
            "--court-away-primary": game.away.primaryColor,
            "--court-away-secondary": game.away.secondaryColor,
            "--court-home-primary": game.home.primaryColor,
            "--court-home-secondary": game.home.secondaryColor
          } as React.CSSProperties
        }
      >
        <svg
          aria-hidden="true"
          className="half-court-linework"
          preserveAspectRatio="none"
          viewBox="0 0 500 470"
        >
          <rect height="464" rx="5" width="494" x="3" y="3" />
          <line x1="3" x2="497" y1="4" y2="4" />
          <rect height="186" width="120" x="190" y="3" />
          <line x1="190" x2="310" y1="189" y2="189" />
          <circle cx="250" cy="189" r="60" />
          <line x1="220" x2="280" y1="42" y2="42" />
          <circle className="half-court-linework__rim" cx="250" cy="54" r="8" />
          <path d="M 210 54 A 40 40 0 0 0 290 54" />
          <line x1="30" x2="30" y1="3" y2="80" />
          <line x1="470" x2="470" y1="3" y2="80" />
          <path d="M 30 80 A 221.5 221.5 0 0 0 470 80" />
          <path d="M 190 467 A 60 60 0 0 1 310 467" />
        </svg>

        {shots.length === 0 ? (
          <span className="court-empty-state">
            Tip off to reveal shot locations
          </span>
        ) : (
          shots.map((shot) => (
            <i
              aria-hidden="true"
              className={`court-shot-marker${
                shot.teamId === game.home.id ? " is-home" : " is-away"
              }${shot.made ? " is-made" : " is-missed"}`}
              key={shot.sequence}
              style={{
                left: courtPosition(shot.xTenths + 250, 500),
                top: courtPosition(shot.yTenths, 470)
              }}
            />
          ))
        )}
      </div>
      <figcaption className="live-game-shot-legend">
        <span>
          <i className="court-shot-marker is-home is-made" />
          <b>{game.home.shortName}</b>
          <small>
            {homeMakes}/{homeAttempts}
          </small>
        </span>
        <span>
          <i className="court-shot-marker is-away is-made" />
          <b>{game.away.shortName}</b>
          <small>
            {awayMakes}/{awayAttempts}
          </small>
        </span>
        <em>Filled = make · × = miss · locations share one attacking basket</em>
      </figcaption>
    </figure>
  );
}

function formatRatePercent(made: number, attempted: number): string {
  return attempted > 0 ? `${((made * 100) / attempted).toFixed(1)}%` : "—";
}

function boxPlayerSteals(
  player: GameAnalyticsView["home"]["players"][number]
): number {
  return (player as { steals?: number }).steals ?? 0;
}

function boxPlayerBlocks(
  player: GameAnalyticsView["home"]["players"][number]
): number {
  return (player as { blocks?: number }).blocks ?? 0;
}

function TeamBoxScore({
  onScout,
  program,
  team,
  winner
}: {
  onScout: LiveGameViewProps["onScout"];
  program: GameAnalyticsView["game"]["home"];
  team: GameAnalyticsView["home"];
  winner: boolean;
}): React.JSX.Element {
  const players = team.players.toSorted(
    (left, right) =>
      right.minutesSeconds - left.minutesSeconds ||
      right.points - left.points ||
      left.displayName.localeCompare(right.displayName)
  );
  const totals = players.reduce(
    (current, player) => ({
      assists: current.assists + player.assists,
      blocks: current.blocks + boxPlayerBlocks(player),
      defensiveRebounds: current.defensiveRebounds + player.defensiveRebounds,
      fieldGoalsAttempted:
        current.fieldGoalsAttempted + player.fieldGoalsAttempted,
      fieldGoalsMade: current.fieldGoalsMade + player.fieldGoalsMade,
      freeThrowsAttempted:
        current.freeThrowsAttempted + player.freeThrowsAttempted,
      freeThrowsMade: current.freeThrowsMade + player.freeThrowsMade,
      offensiveRebounds: current.offensiveRebounds + player.offensiveRebounds,
      personalFouls: current.personalFouls + player.personalFouls,
      points: current.points + player.points,
      steals: current.steals + boxPlayerSteals(player),
      threePointersAttempted:
        current.threePointersAttempted + player.threePointersAttempted,
      threePointersMade: current.threePointersMade + player.threePointersMade,
      turnovers: current.turnovers + player.turnovers
    }),
    {
      assists: 0,
      blocks: 0,
      defensiveRebounds: 0,
      fieldGoalsAttempted: 0,
      fieldGoalsMade: 0,
      freeThrowsAttempted: 0,
      freeThrowsMade: 0,
      offensiveRebounds: 0,
      personalFouls: 0,
      points: 0,
      steals: 0,
      threePointersAttempted: 0,
      threePointersMade: 0,
      turnovers: 0
    }
  );

  return (
    <section
      data-program-id={program.id}
      className={`live-game-team-box${winner ? " is-winner" : ""}`}
      style={
        {
          "--box-program-primary": program.primaryColor,
          "--box-program-secondary": program.secondaryColor
        } as React.CSSProperties
      }
    >
      <header>
        <GameProgramLink
          className="box-school"
          onScout={onScout}
          name={program.shortName}
          programId={program.id}
        >
          <ProgramMark
            className="live-game-team-box__mark"
            decorative
            displayName={program.displayName}
            programId={program.id}
          />
          <span>
            <small>{winner ? "Winner" : "Final"}</small>
            <strong>{program.shortName}</strong>
          </span>
        </GameProgramLink>
        <b>{team.points}</b>
        <dl aria-label={`${program.shortName} team efficiency`}>
          <div>
            <dt>eFG</dt>
            <dd>{formatPermille(team.effectiveFieldGoalPermille)}</dd>
          </div>
          <div>
            <dt>TS</dt>
            <dd>{formatPermille(team.trueShootingPermille)}</dd>
          </div>
          <div>
            <dt>ORtg</dt>
            <dd>{formatRatingMilli(team.offensiveRatingMilli)}</dd>
          </div>
          <div>
            <dt>Net</dt>
            <dd>{formatRatingMilli(team.netRatingMilli, true)}</dd>
          </div>
        </dl>
      </header>
      <div className="live-game-team-box__table-scroll" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th scope="col">Player</th>
              <th scope="col">MIN</th>
              <th scope="col">PTS</th>
              <th scope="col">REB</th>
              <th scope="col">AST</th>
              <th scope="col">STL</th>
              <th scope="col">BLK</th>
              <th scope="col">FG</th>
              <th scope="col">3PT</th>
              <th scope="col">FT</th>
              <th scope="col">OREB</th>
              <th scope="col">DREB</th>
              <th scope="col">TO</th>
              <th scope="col">PF</th>
              <th scope="col">+/-</th>
              <th scope="col">FG%</th>
              <th scope="col">3P%</th>
              <th scope="col">FT%</th>
              <th scope="col">TS%</th>
              <th scope="col">eFG%</th>
            </tr>
          </thead>
          <tbody>
            {players.map((player) => (
              <tr data-player-id={player.playerId} key={player.playerId}>
                <th scope="row">{player.displayName}</th>
                <td>{formatMinutes(player.minutesSeconds)}</td>
                <td className="is-points">{player.points}</td>
                <td>{player.offensiveRebounds + player.defensiveRebounds}</td>
                <td>{player.assists}</td>
                <td>{boxPlayerSteals(player)}</td>
                <td>{boxPlayerBlocks(player)}</td>
                <td>
                  {player.fieldGoalsMade}-{player.fieldGoalsAttempted}
                </td>
                <td>
                  {player.threePointersMade}-{player.threePointersAttempted}
                </td>
                <td>
                  {player.freeThrowsMade}-{player.freeThrowsAttempted}
                </td>
                <td>{player.offensiveRebounds}</td>
                <td>{player.defensiveRebounds}</td>
                <td>{player.turnovers}</td>
                <td>{player.personalFouls}</td>
                <td>
                  <PlusMinus value={player.plusMinus} />
                </td>
                <td>
                  {formatRatePercent(
                    player.fieldGoalsMade,
                    player.fieldGoalsAttempted
                  )}
                </td>
                <td>
                  {formatRatePercent(
                    player.threePointersMade,
                    player.threePointersAttempted
                  )}
                </td>
                <td>
                  {formatRatePercent(
                    player.freeThrowsMade,
                    player.freeThrowsAttempted
                  )}
                </td>
                <td>
                  {player.fieldGoalsAttempted + player.freeThrowsAttempted > 0
                    ? formatPermille(player.trueShootingPermille)
                    : "—"}
                </td>
                <td>
                  {player.fieldGoalsAttempted > 0
                    ? formatPermille(player.effectiveFieldGoalPermille)
                    : "—"}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Team Totals</th>
              <td>
                {formatMinutes(
                  players.reduce(
                    (seconds, player) => seconds + player.minutesSeconds,
                    0
                  )
                )}
              </td>
              <td className="is-points">{totals.points}</td>
              <td>{totals.offensiveRebounds + totals.defensiveRebounds}</td>
              <td>{totals.assists}</td>
              <td>{totals.steals}</td>
              <td>{totals.blocks}</td>
              <td>
                {totals.fieldGoalsMade}-{totals.fieldGoalsAttempted}
              </td>
              <td>
                {totals.threePointersMade}-{totals.threePointersAttempted}
              </td>
              <td>
                {totals.freeThrowsMade}-{totals.freeThrowsAttempted}
              </td>
              <td>{totals.offensiveRebounds}</td>
              <td>{totals.defensiveRebounds}</td>
              <td>{totals.turnovers}</td>
              <td>{totals.personalFouls}</td>
              <td>—</td>
              <td>
                {formatRatePercent(
                  totals.fieldGoalsMade,
                  totals.fieldGoalsAttempted
                )}
              </td>
              <td>
                {formatRatePercent(
                  totals.threePointersMade,
                  totals.threePointersAttempted
                )}
              </td>
              <td>
                {formatRatePercent(
                  totals.freeThrowsMade,
                  totals.freeThrowsAttempted
                )}
              </td>
              <td>{formatPermille(team.trueShootingPermille)}</td>
              <td>{formatPermille(team.effectiveFieldGoalPermille)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

function GameBoxScore({
  analytics,
  onScout
}: {
  onScout: LiveGameViewProps["onScout"];
  analytics: GameAnalyticsView;
}): React.JSX.Element {
  return (
    <section
      aria-labelledby="game-box-score-title"
      className="game-box-score"
      id="game-box-score"
      tabIndex={-1}
      data-game-id={analytics.game.gameId}
    >
      <header className="live-game-panel-heading game-box-score__heading">
        <div>
          <span className="section-kicker">Official game book</span>
          <h2 id="game-box-score-title">Box score</h2>
        </div>
        <small>
          {analytics.game.arenaName} · {analytics.home.possessions} possessions
        </small>
      </header>
      <div className="game-box-score__teams">
        <TeamBoxScore
          onScout={onScout}
          program={analytics.game.home}
          team={analytics.home}
          winner={analytics.recap.winnerId === analytics.game.home.id}
        />
        <TeamBoxScore
          onScout={onScout}
          program={analytics.game.away}
          team={analytics.away}
          winner={analytics.recap.winnerId === analytics.game.away.id}
        />
      </div>
    </section>
  );
}

function LiveGameFlowSpine({
  currentStep,
  latestPlay,
  possessionLabel,
  stateDetail
}: {
  currentStep: LiveGameFlowStep;
  latestPlay: string;
  possessionLabel: string;
  stateDetail: string;
}): React.JSX.Element {
  const steps: Array<{
    detail: string;
    id: LiveGameFlowStep;
    label: string;
  }> = [
    {
      detail: "Game-day setup",
      id: "pregame",
      label: "Pregame"
    },
    {
      detail: "Coach decision",
      id: "live",
      label: "Live game"
    },
    {
      detail: "Saved final",
      id: "recap",
      label: "Recap"
    }
  ];
  const currentIndex = steps.findIndex((step) => step.id === currentStep);

  return (
    <section
      aria-label="Game-day flow and current possession"
      className="live-game-possession-spine"
      data-flow-step={currentStep}
    >
      <ol aria-label="Game-day progress" className="live-game-flow-track">
        {steps.map((step, index) => (
          <li
            aria-current={step.id === currentStep ? "step" : undefined}
            className={
              index < currentIndex
                ? "is-complete"
                : step.id === currentStep
                  ? "is-current"
                  : "is-upcoming"
            }
            key={step.id}
          >
            <i aria-hidden="true">{index + 1}</i>
            <span>
              <strong>{step.label}</strong>
              <small>{step.detail}</small>
            </span>
          </li>
        ))}
      </ol>
      <div className="live-game-possession-callout">
        <span className="section-kicker">{possessionLabel}</span>
        <strong>{latestPlay}</strong>
        <small>{stateDetail}</small>
      </div>
    </section>
  );
}

function DemoLiveGameView({
  mode,
  onModeChange
}: {
  mode: GameExperienceMode;
  onModeChange?: ((mode: GameExperienceMode) => void) | undefined;
}): React.JSX.Element {
  return (
    <div className="live-game-skeleton">
      <section className="game-panel live-game-launch live-game-launch--demo">
        <div className="live-game-launch__intro">
          <CharacterAvatar
            className="live-game-launch__coach"
            label="Coach Avery Price"
            name="Coach Avery Price"
            role="coach"
            size="md"
          />
          <div>
            <span className="section-kicker">Game-day control</span>
            <h2>Choose your game-day seat</h2>
            <p>
              Preview all three ways to experience the same deterministic game.
              The browser can switch modes visually, but it cannot start or save
              a session.
            </p>
          </div>
          <span className="live-game-demo-badge">
            Interactive preview · not saved
          </span>
        </div>
        <GameModePicker
          disabled={onModeChange === undefined}
          mode={mode}
          onModeChange={onModeChange}
        />
        <div className="live-game-launch__actions">
          <button
            className="button button--secondary live-game-runtime-lock"
            disabled
            type="button"
          >
            Start {formatMode(mode)} · desktop required
          </button>
          <p className="live-game-demo-note" role="status">
            Select a mode to compare the experience. Open the desktop game to
            play and save the result.
          </p>
        </div>
      </section>
      <section
        aria-label="Live game preview score"
        className="game-scoreboard"
        role="status"
      >
        <div>
          <ProgramMark
            className="game-scoreboard__mark"
            decorative
            displayName="North Harbor"
          />
          <span>North Harbor</span>
          <strong>42</strong>
        </div>
        <div>
          <span>2nd half · preview</span>
          <strong>11:38</strong>
          <small>Possession: Lakehurst</small>
        </div>
        <div>
          <ProgramMark
            className="game-scoreboard__mark"
            decorative
            displayName="Lakehurst Tech"
            monogram="LT"
          />
          <span>Lakehurst Tech</span>
          <strong>39</strong>
        </div>
      </section>
      <section className="game-panel play-by-play-preview">
        <span className="section-kicker">Play-by-play</span>
        <h2>Recent possessions</h2>
        <ol>
          <li>
            <time>11:52</time>
            <p>Cole makes pull-up jumper from the right elbow.</p>
            <b>42–37</b>
          </li>
          <li>
            <time>11:38</time>
            <p>Lakehurst timeout. Future events will come from Rust.</p>
            <b>42–39</b>
          </li>
          <li>
            <time>—</time>
            <p>No live session is connected.</p>
            <b>Preview</b>
          </li>
        </ol>
      </section>
      <section className="game-panel gamecast-preview">
        <span className="section-kicker">Court / gamecast</span>
        <h2>Possession view</h2>
        <div
          aria-label="Static half-court preview with North Harbor and Lakehurst Tech"
          className="preview-court"
          role="img"
        >
          <span>NH</span>
          <i />
          <b>LT</b>
        </div>
        <dl>
          <div>
            <dt>FG</dt>
            <dd>16–31 / 14–33</dd>
          </div>
          <div>
            <dt>Turnovers</dt>
            <dd>6 / 8</dd>
          </div>
          <div>
            <dt>Rebounds</dt>
            <dd>19 / 17</dd>
          </div>
        </dl>
      </section>
      <aside className="game-panel game-context-preview">
        <span className="section-kicker">On floor / tactics</span>
        <h2>Coaching context</h2>
        <div aria-hidden="true" className="on-floor-portraits">
          {previewLineup.map(([name, number]) => (
            <PlayerIdentity
              badge={number}
              key={name}
              name={name}
              variant="row"
            />
          ))}
        </div>
        <ul>
          <li>
            <strong>Cole · Reyes · Benton</strong>
            <span>Guards</span>
          </li>
          <li>
            <strong>Ford · Okafor</strong>
            <span>Frontcourt</span>
          </li>
          <li>
            <strong>Team fouls</strong>
            <span>NH 4 · LT 5</span>
          </li>
          <li>
            <strong>Win probability</strong>
            <span>NH 61% preview</span>
          </li>
        </ul>
      </aside>
      <footer className="game-controls-preview">
        <span>
          No game is running. Substitutions, coverage, and simulation controls
          appear after tipoff.
        </span>
      </footer>
    </div>
  );
}

export function LiveGameSkeletonView({
  onScout,
  activeProgramId,
  analyticsGameIdWitness,
  coach,
  runtime,
  dueGameId,
  launchBlockReason,
  resumeMode,
  previewGame,
  latestCompletedGameId,
  finishRequestCount = 0,
  onModeChange,
  onStart,
  onSimToGame,
  onAdvance,
  onSubstitute,
  onChangeCoverage,
  onChangeTempo,
  onFinish,
  onClose,
  onOpenLatestAnalytics,
  onRetryAnalytics,
  sessionGameIdWitness,
  startRequestCount = 0,
  storedGameDestinationWitness,
  returnRoute
}: LiveGameViewProps = {}): React.JSX.Element {
  const [swap, setSwap] = useState<{
    digest: string;
    outId: string;
    inId: string;
  }>();
  const phone = usePhone();
  const [phoneSection, setPhoneSection] = useState<{
    key: string;
    section: string;
  }>();
  const [discardRequested, setDiscardRequested] = useState(false);
  const [compactPlays, setCompactPlays] = useState(false);
  const [playPeriod, setPlayPeriod] = useState("all");
  const discardTriggerRef = useRef<HTMLButtonElement | null>(null);
  const watch = useWatchPlayback(
    runtime?.analytics || discardRequested ? undefined : runtime?.session,
    runtime?.status,
    onAdvance
  );

  if (runtime === undefined || runtime.status === "demo") {
    return (
      <DemoLiveGameView
        mode={runtime?.mode ?? "liveCoach"}
        onModeChange={onModeChange}
      />
    );
  }

  const analytics = runtime.analytics;
  // The engine can still hold a session during the postgame dashboard refresh.
  // Once analytics arrive, the recap owns scores, lineups and possession.
  const session = analytics === undefined ? runtime.session : undefined;
  const game = session?.game ?? analytics?.game;
  const homeScore = session?.home.points ?? analytics?.home.points ?? 0;
  const awayScore = session?.away.points ?? analytics?.away.points ?? 0;
  const homeTotals = liveTeamTotals(analytics, "home");
  const awayTotals = liveTeamTotals(analytics, "away");
  const isBusy = runtime.status === "busy";
  const startUnavailableReason =
    dueGameId === undefined
      ? (launchBlockReason ??
        "Choose a current scheduled matchup from Home or Schedule before starting a game.")
      : onStart === undefined
        ? "Starting this game is unavailable because no playable dynasty command is connected."
        : undefined;
  const isGameFinal = session?.status === "complete" || analytics !== undefined;
  const isPersistedFinal =
    analytics !== undefined || session?.persisted === true;
  const isSimulationComplete = isGameFinal && !isPersistedFinal;
  const commandStatusMessage =
    isSimulationComplete && runtime.status !== "error"
      ? isBusy
        ? "Simulation complete. Saving the final to the authoritative schedule…"
        : "Simulation complete. The final still needs to be saved to the authoritative schedule."
      : runtime.message;
  const canCoach =
    session?.mode === "liveCoach" &&
    session.status === "awaitingCommand" &&
    !isBusy;
  const playerNames = new Map<string, string>([
    ...(session?.players ?? []).map(
      (player) => [player.playerId, player.displayName] as const
    ),
    ...(analytics?.home.players ?? []).map(
      (player) => [player.playerId, player.displayName] as const
    ),
    ...(analytics?.away.players ?? []).map(
      (player) => [player.playerId, player.displayName] as const
    )
  ]);
  const playByPlay =
    analytics === undefined && runtime.events.length > 0
      ? runtime.events
          .toSorted((left, right) => right.sequence - left.sequence)
          .map((event) => ({
            key: `event-${event.sequence}`,
            clock: formatClock(event.gameClockSeconds),
            description: formatGameEventDescription(
              event.description,
              game,
              playerNames
            ),
            label: formatSystem(event.kind),
            period: event.period
          }))
      : (analytics?.playByPlay ?? [])
          .toSorted((left, right) => right.eventSequence - left.eventSequence)
          .map((entry) => ({
            key: `analytics-${entry.eventSequence}`,
            clock: formatClock(entry.gameClockSeconds),
            description: formatGameEventDescription(
              entry.description,
              game,
              playerNames
            ),
            label: undefined,
            period: entry.period
          }));
  // Scoring plays have no event ID. Only attach a score when both the scorer
  // and clock identify a single made event; simultaneous scores stay unlabeled.
  const scoringAtClock = new Map<
    string,
    { count: number; score: string; player: string }
  >();
  if (analytics && scoringSummary(analytics)) {
    let home = 0;
    let away = 0;
    for (const play of analytics.scoringPlays ?? []) {
      if (play.teamId === analytics.home.programId) home += play.points;
      else away += play.points;
      const key = `${play.period}:${formatClock(play.gameClockSeconds)}`;
      const count = (scoringAtClock.get(key)?.count ?? 0) + 1;
      scoringAtClock.set(key, {
        count,
        score: `${game?.away.shortName} ${away}–${home} ${game?.home.shortName}`,
        player: playerNames.get(play.playerId) ?? ""
      });
    }
  }
  const effectivePlayPeriod = playByPlay.some(
    (entry) => String(entry.period) === playPeriod
  )
    ? playPeriod
    : "all";
  const visiblePlays =
    effectivePlayPeriod === "all"
      ? playByPlay
      : playByPlay.filter(
          (entry) => String(entry.period) === effectivePlayPeriod
        );
  const canGroup =
    analytics &&
    visiblePlays.some((play) =>
      play.description.endsWith(" began a possession.")
    );
  const playRows =
    canGroup && compactPlays
      ? groupPossessions(visiblePlays)
      : visiblePlays.map((entry) => [entry]);
  const latestShown = playRows[0] && possessionOutcome(playRows[0]);
  const playPeriods = [
    ...new Set(playByPlay.map((entry) => entry.period))
  ].sort((a, b) => a - b);
  const shots =
    analytics === undefined && runtime.events.length > 0
      ? runtime.events
          .filter(
            (event) =>
              event.xTenths !== null &&
              event.xTenths !== undefined &&
              event.yTenths !== null &&
              event.yTenths !== undefined
          )
          .map((event) => ({
            sequence: event.sequence,
            playerId: event.playerId,
            period: event.period,
            clock: event.gameClockSeconds,
            xTenths: event.xTenths ?? 0,
            yTenths: event.yTenths ?? 0,
            made: event.made === true,
            teamId: event.teamId
          }))
      : (analytics?.shotChart ?? []).map((shot) => ({
          sequence: shot.eventSequence,
          playerId: shot.playerId,
          period: shot.period,
          clock: shot.gameClockSeconds,
          zone: shot.zone,
          xTenths: shot.xTenths,
          yTenths: shot.yTenths,
          made: shot.made,
          teamId: shot.teamId
        }));
  const onFloor = session?.players.filter((player) => player.onFloor) ?? [];
  const controlledPlayers =
    session?.players.filter(
      (player) => player.programId === session.controlledProgramId
    ) ?? [];
  const floorOptions = controlledPlayers
    .filter((p) => p.onFloor)
    .toSorted((a, b) => b.fatigue - a.fatigue);
  const benchOptions = controlledPlayers
    .filter((p) => !p.onFloor && p.personalFouls < 5)
    .toSorted((a, b) => a.fatigue - b.fatigue);
  const choice = swap?.digest === session?.snapshotDigest ? swap : undefined;
  const substitutionOut =
    floorOptions.find((p) => p.playerId === choice?.outId) ?? floorOptions[0];
  const substitutionIn =
    benchOptions.find((p) => p.playerId === choice?.inId) ?? benchOptions[0];
  const controlledTeam =
    session?.home.programId === session?.controlledProgramId
      ? session?.home
      : session?.away;
  const controlledProgramId =
    runtime.session?.controlledProgramId ?? activeProgramId;
  const possessionTeamId = isGameFinal ? undefined : session?.possessionTeamId;
  const currentFlowStep = liveGameFlowStep(runtime);
  const possessionTeam =
    game === undefined
      ? undefined
      : possessionTeamId === game.home.id
        ? game.home
        : possessionTeamId === game.away.id
          ? game.away
          : undefined;
  const currentCheckpoint =
    session?.checkpoint?.kind === "periodBreak"
      ? session.checkpoint.completedPeriod === 1
        ? "Halftime"
        : `${periodLabel(session.checkpoint.completedPeriod)} break`
      : session?.checkpoint?.kind === "afterPossession"
        ? `Possession ${session.checkpoint.possessionId} checkpoint`
        : undefined;
  const latestPlay =
    playByPlay[0]?.description ??
    (currentFlowStep === "recap"
      ? `Top scorer: ${analytics?.recap.topScorerName ?? "Unavailable"} · ${
          analytics?.recap.topScorerPoints ?? 0
        } points.`
      : "Awaiting the opening possession.");
  const flowStateDetail =
    currentFlowStep === "recap"
      ? `Final saved · ${game?.arenaName ?? "Venue unavailable"}`
      : (currentCheckpoint ??
        `${formatMode(session?.mode ?? runtime.mode)} · ${
          game?.arenaName ?? "Venue unavailable"
        }`);

  if (game === undefined && runtime.analyticsRequest !== undefined) {
    return (
      <div className="live-game-skeleton live-game-skeleton--empty">
        <section
          aria-busy={isBusy}
          aria-live="polite"
          className="game-panel live-game-launch"
        >
          <div className="live-game-launch__intro">
            <div>
              <span className="section-kicker">Saved game recap</span>
              <h2>
                {isBusy ? "Loading selected game" : "Game recap unavailable"}
              </h2>
              <p>{runtime.message}</p>
            </div>
          </div>
          {runtime.status === "error" && onRetryAnalytics !== undefined ? (
            <div className="live-game-launch__actions">
              <button
                className="button button--primary"
                onClick={() => void onRetryAnalytics()}
                type="button"
              >
                Retry selected recap
              </button>
            </div>
          ) : null}
        </section>
      </div>
    );
  }

  if (game === undefined) {
    return (
      <div className="live-game-skeleton live-game-skeleton--empty">
        <section className="game-panel live-game-launch">
          <div className="live-game-launch__intro">
            {coach === undefined ? (
              <CharacterAvatar
                className="live-game-launch__coach"
                label="Head coach"
                name="Head Coach"
                role="coach"
                size="md"
              />
            ) : (
              <CoachIdentity
                badge="HC"
                className="live-game-launch__coach-identity"
                colors={coach.colors}
                detail={formatCoachStyle(coach.preferredStyle)}
                identityKey={coach.identityKey}
                roleLabel="Head coach"
                status={`Game management ${coach.gameManagement}`}
                variant="credential"
              />
            )}
            <div>
              <h2>
                {previewGame === undefined
                  ? "Choose a scheduled matchup"
                  : dueGameId === previewGame.gameId
                    ? `${previewGame.opponentName} is ready for tipoff`
                    : `Preview ${previewGame.opponentName}`}
              </h2>
              <p>
                {previewGame === undefined
                  ? "Choose whether to watch, coach possession by possession, or simulate instantly once the calendar reaches tipoff."
                  : dueGameId === previewGame.gameId
                    ? "Select a mode below to start the game."
                    : `${previewGame.dateLabel ?? `Day ${previewGame.day}`} · ${formatVenue(previewGame.venue)}. Advance to tipoff to start this game.`}
              </p>
            </div>
          </div>
          {resumeMode ? (
            <p>Continue from the last saved possession.</p>
          ) : (
            <GameModePicker
              disabled={isBusy || onModeChange === undefined}
              mode={runtime.mode}
              onModeChange={onModeChange}
            />
          )}
          <div className="live-game-launch__actions">
            {!dueGameId && previewGame && onSimToGame && !resumeMode ? (
              <button
                type="button"
                className="button button--primary"
                disabled={isBusy}
                onClick={() => onSimToGame(previewGame.gameId)}
              >
                Sim to this game
              </button>
            ) : (
              <button
                aria-describedby={
                  !isBusy && startUnavailableReason !== undefined
                    ? "live-game-launch-block-reason"
                    : undefined
                }
                className="button button--primary"
                data-game-id={dueGameId}
                disabled={
                  dueGameId === undefined || onStart === undefined || isBusy
                }
                onClick={() => void onStart?.()}
                type="button"
              >
                {isBusy
                  ? "Starting session…"
                  : resumeMode
                    ? `Resume ${formatMode(resumeMode)}`
                    : `Start ${formatMode(runtime.mode)}`}
              </button>
            )}
            {!isBusy && !onSimToGame && startUnavailableReason !== undefined ? (
              <p
                className="live-game-launch__reason"
                id="live-game-launch-block-reason"
              >
                {startUnavailableReason}
              </p>
            ) : null}
            {!phone && latestCompletedGameId !== undefined && (
              <button
                className="button button--secondary"
                disabled={isBusy}
                onClick={() => void onOpenLatestAnalytics?.()}
                type="button"
              >
                Open latest recap
              </button>
            )}
            {(!phone || !dueGameId) && onClose !== undefined && (
              <button
                className="button button--secondary"
                disabled={isBusy}
                onClick={() => void onClose()}
                type="button"
              >
                {recapReturnLabel(
                  resolveLiveGameReturnRoute(
                    returnRoute,
                    runtime.analyticsRequest
                  )
                )}
              </button>
            )}
          </div>
          {isBusy || runtime.status === "error" || dueGameId === undefined ? (
            <CommandStatus
              label={
                runtime.status === "error"
                  ? "Live game action failed"
                  : isBusy
                    ? "Preparing game session"
                    : "Session state"
              }
              message={runtime.message}
              state={liveGameCommandState(runtime)}
            />
          ) : (
            <span aria-live="polite" className="sr-only" role="status">
              {runtime.message}
            </span>
          )}
        </section>
      </div>
    );
  }

  const sectionKey =
    game.seasonId + ":" + game.gameId + (analytics ? "-final" : "-live");
  const phoneSections = analytics
    ? ["Game", "Plays", "Shots"]
    : ["Plays", "Lineups", "Shots"];
  const activeSection =
    phoneSection?.key === sectionKey ? phoneSection.section : phoneSections[0];
  return (
    <>
      <div
        aria-hidden={discardRequested ? true : undefined}
        aria-busy={isBusy}
        className="live-game-skeleton"
        data-phone-section={phone ? activeSection : undefined}
        data-view={currentFlowStep}
        data-analytics-game-id={
          analyticsGameIdWitness ?? analytics?.game.gameId
        }
        data-command-count={session?.commandCount}
        data-finish-request-count={finishRequestCount}
        data-revealed-event-count={session?.revealedEventCount}
        data-session-game-id={
          sessionGameIdWitness ?? runtime.session?.game.gameId
        }
        data-session-id={runtime.session?.sessionId}
        data-snapshot-digest={session?.snapshotDigest}
        data-start-request-count={startRequestCount}
        data-stored-game-destination={storedGameDestinationWitness}
        inert={discardRequested ? true : undefined}
      >
        <section
          aria-atomic="true"
          aria-label="Game score"
          aria-live="polite"
          className="game-scoreboard"
          hidden={phone && !!analytics}
          data-game-id={game.gameId}
          data-game-state={
            isPersistedFinal
              ? "persisted"
              : isSimulationComplete
                ? "complete-unpersisted"
                : (session?.status ?? runtime.status)
          }
          role="status"
        >
          <div
            className={`game-scoreboard__team${
              controlledProgramId === game.home.id ? " is-controlled" : ""
            }${possessionTeamId === game.home.id ? " has-possession" : ""}`}
            data-possession={
              possessionTeamId === game.home.id ? "true" : undefined
            }
          >
            <GameProgramLink
              className="game-scoreboard__identity"
              onScout={onScout}
              name={game.home.shortName}
              programId={game.home.id}
            >
              <ProgramMark
                className="game-scoreboard__mark"
                decorative
                displayName={game.home.locationName}
                programId={game.home.id}
              />
              <span>
                <strong>{game.home.shortName}</strong>
                <small>
                  Home
                  {controlledProgramId === game.home.id ? " · Your team" : ""}
                </small>
                {possessionTeamId === game.home.id && (
                  <em aria-label={`${game.home.shortName} has possession`}>
                    Ball
                  </em>
                )}
                {analytics?.recap.winnerId === game.home.id && (
                  <em className="game-scoreboard__winner">Winner</em>
                )}
              </span>
            </GameProgramLink>
            <strong>{homeScore}</strong>
          </div>
          <div className="game-scoreboard__clock">
            <span className="game-scoreboard__phase">
              {isGameFinal
                ? `Final${analytics?.overtimePeriods ? ` · ${analytics.overtimePeriods} OT` : ""}`
                : session?.period === 0
                  ? "Ready"
                  : periodLabel(session?.period ?? 1)}
            </span>
            <strong>
              {isGameFinal
                ? "00:00"
                : formatClock(session?.gameClockSeconds ?? 0)}
            </strong>
            {session !== undefined && !isGameFinal && (
              <span className="game-scoreboard__shot-clock">
                <small>Shot</small>
                <b>{session.shotClockSeconds}</b>
              </span>
            )}
            <small className="game-scoreboard__state">
              {isPersistedFinal
                ? game.arenaName
                : (currentCheckpoint ??
                  (possessionTeamId === game.home.id
                    ? `Possession: ${game.home.shortName}`
                    : possessionTeamId === game.away.id
                      ? `Possession: ${game.away.shortName}`
                      : `${formatMode(session?.mode ?? runtime.mode)} · ${game.arenaName}`))}
            </small>
          </div>
          <div
            className={`game-scoreboard__team${
              controlledProgramId === game.away.id ? " is-controlled" : ""
            }${possessionTeamId === game.away.id ? " has-possession" : ""}`}
            data-possession={
              possessionTeamId === game.away.id ? "true" : undefined
            }
          >
            <GameProgramLink
              className="game-scoreboard__identity"
              onScout={onScout}
              name={game.away.shortName}
              programId={game.away.id}
            >
              <ProgramMark
                className="game-scoreboard__mark"
                decorative
                displayName={game.away.locationName}
                programId={game.away.id}
              />
              <span>
                <strong>{game.away.shortName}</strong>
                <small>
                  Away
                  {controlledProgramId === game.away.id ? " · Your team" : ""}
                </small>
                {possessionTeamId === game.away.id && (
                  <em aria-label={`${game.away.shortName} has possession`}>
                    Ball
                  </em>
                )}
                {analytics?.recap.winnerId === game.away.id && (
                  <em className="game-scoreboard__winner">Winner</em>
                )}
              </span>
            </GameProgramLink>
            <strong>{awayScore}</strong>
          </div>
        </section>

        {phone && (
          <PhoneGameStats
            onScout={onScout}
            key={sectionKey}
            game={game}
            analytics={analytics}
            controlled={controlledProgramId}
            shots={shots}
            names={playerNames}
            section={activeSection}
            onSection={(section) =>
              setPhoneSection({ key: sectionKey, section })
            }
            nav={
              <nav className="phone-game-sections" aria-label="Game details">
                {phoneSections.map((section) => (
                  <button
                    key={section}
                    type="button"
                    data-section={section}
                    aria-pressed={section === activeSection}
                    onClick={() =>
                      setPhoneSection({ key: sectionKey, section })
                    }
                  >
                    {section}
                  </button>
                ))}
              </nav>
            }
          />
        )}
        <LiveGameFlowSpine
          currentStep={currentFlowStep}
          latestPlay={latestPlay}
          possessionLabel={
            currentFlowStep === "recap"
              ? "Final sequence"
              : possessionTeam === undefined
                ? "Game state"
                : `${possessionTeam.shortName} possession`
          }
          stateDetail={flowStateDetail}
        />

        <section className="game-panel play-by-play-preview">
          <header className="live-game-panel-heading">
            <div>
              <span className="section-kicker">Play-by-play</span>
              <h2>Play-by-play</h2>
            </div>
            <small>{playRows.length} shown · latest first</small>
          </header>
          {analytics &&
            analytics.playByPlay.length < analytics.playByPlayTotal && (
              <p role="status">
                Only {analytics.playByPlay.length} of{" "}
                {analytics.playByPlayTotal} plays loaded. Reopen the box score
                to try again.
              </p>
            )}
          <div className="play-log-filters">
            {analytics && playPeriods.length > 1 && (
              <label className="play-period-filter">
                Period
                <select
                  value={effectivePlayPeriod}
                  onChange={(event) => setPlayPeriod(event.target.value)}
                >
                  <option value="all">All periods</option>
                  {playPeriods.map((period) => (
                    <option key={period} value={period}>
                      {periodLabel(period)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {canGroup && (
              <label className="play-period-filter">
                Show
                <select
                  value={compactPlays ? "possessions" : "all"}
                  onChange={(event) =>
                    setCompactPlays(event.target.value === "possessions")
                  }
                >
                  <option value="all">All plays</option>
                  <option value="possessions">Possessions</option>
                </select>
              </label>
            )}
          </div>
          {visiblePlays.length === 0 ? (
            <p className="fixture-disclaimer">
              {session?.mode === "watch"
                ? "Press Play or reveal a segment to see the opening plays."
                : "Advance to the first checkpoint to see the opening plays."}
            </p>
          ) : (
            <>
              <p
                aria-atomic="true"
                aria-live="polite"
                className="sr-only"
                role="status"
              >
                Latest play: {latestShown?.clock}, {latestShown?.description}
              </p>
              <ol
                aria-label="Recent play-by-play, latest first"
                tabIndex={playByPlay.length > 4 ? 0 : undefined}
              >
                {playRows.map((group) => {
                  const entry = possessionOutcome(group);
                  return (
                    <li
                      aria-current={
                        entry.key === latestShown?.key ? "true" : undefined
                      }
                      className={
                        entry.key === latestShown?.key ? "is-latest" : undefined
                      }
                      key={entry.key}
                    >
                      <span className="play-by-play-preview__clock">
                        <time>{entry.clock}</time>
                        <small>{periodLabel(entry.period)}</small>
                      </span>
                      <p>
                        {entry.key === latestShown?.key && (
                          <strong>Latest</strong>
                        )}
                        <span>{entry.description}</span>
                        {(() => {
                          const scoring = scoringAtClock.get(
                            `${entry.period}:${entry.clock}`
                          );
                          return scoring?.count === 1 &&
                            scoring.player &&
                            entry.description.includes(scoring.player) &&
                            /\bmade\b/i.test(entry.description) ? (
                            <small>{scoring.score}</small>
                          ) : null;
                        })()}
                      </p>
                      {entry.label && <b>{entry.label}</b>}
                      {group.length > 1 && (
                        <details className="possession-events">
                          <summary>{group.length} events</summary>
                          {group.map((play) => (
                            <p key={play.key}>
                              {play.clock} · {play.description}
                            </p>
                          ))}
                        </details>
                      )}
                    </li>
                  );
                })}
              </ol>
            </>
          )}
        </section>

        {!phone && (
          <section className="game-panel gamecast-preview">
            <header className="live-game-panel-heading">
              <div>
                <span className="section-kicker">Court / gamecast</span>
                <h2>{isGameFinal ? "Shot chart" : "Live shot chart"}</h2>
              </div>
              <small>
                {shots.filter((shot) => shot.made).length}/{shots.length} made
              </small>
            </header>
            <HalfCourtShotMap
              game={game}
              possessionTeamId={possessionTeamId}
              shots={shots}
            />
            <dl>
              <div>
                <dt>{analytics === undefined ? "Possessions" : "FG"}</dt>
                <dd>
                  {analytics === undefined
                    ? `${session?.home.possessions ?? 0} / ${session?.away.possessions ?? 0}`
                    : `${homeTotals?.fieldGoals} / ${awayTotals?.fieldGoals}`}
                </dd>
              </div>
              <div>
                <dt>{analytics === undefined ? "Team fouls" : "Turnovers"}</dt>
                <dd>
                  {analytics === undefined
                    ? `${session?.home.currentPeriodFouls ?? 0} / ${session?.away.currentPeriodFouls ?? 0}`
                    : `${homeTotals?.turnovers} / ${awayTotals?.turnovers}`}
                </dd>
              </div>
              <div>
                <dt>{analytics === undefined ? "Shot clock" : "Rebounds"}</dt>
                <dd>
                  {analytics === undefined
                    ? `${session?.shotClockSeconds ?? 0}s`
                    : `${homeTotals?.rebounds} / ${awayTotals?.rebounds}`}
                </dd>
              </div>
            </dl>
          </section>
        )}

        <aside className="game-panel game-context-preview">
          <header className="live-game-panel-heading">
            <div>
              <span className="section-kicker">
                {session === undefined ? "Final stats" : "On floor / tactics"}
              </span>
              <h2>
                {session === undefined ? "Game recap" : "Coaching context"}
              </h2>
            </div>
            <small>
              {session === undefined
                ? "Saved final"
                : `${onFloor.length} active`}
            </small>
          </header>
          {session === undefined ? (
            <section
              aria-label="Final game recap"
              className="live-game-recap-summary"
            >
              <header>
                <ProgramMark
                  className="live-game-recap-summary__mark"
                  decorative
                  displayName={
                    analytics?.recap.winnerId === game.home.id
                      ? game.home.locationName
                      : game.away.locationName
                  }
                  programId={analytics?.recap.winnerId}
                />
                <span>
                  <small>Winner</small>
                  <strong>
                    {analytics?.recap.winnerId === game.home.id
                      ? game.home.shortName
                      : game.away.shortName}
                  </strong>
                  <em>
                    {analytics?.recap.homeScore}–{analytics?.recap.awayScore}
                  </em>
                </span>
              </header>
              {analytics !== undefined && (
                <PlayerIdentity
                  detail="Top scorer"
                  identityKey={analytics.recap.topScorerId}
                  name={analytics.recap.topScorerName}
                  status={`${analytics.recap.topScorerPoints} points`}
                  variant="card"
                />
              )}
              {!phone && analytics && (
                <GameStory key={sectionKey} analytics={analytics} />
              )}
              <dl>
                <div>
                  <dt>Lead changes</dt>
                  <dd>{analytics?.recap.leadChanges}</dd>
                </div>
                <div>
                  <dt>Largest leads</dt>
                  <dd>
                    {game.home.shortName} {analytics?.recap.largestHomeLead} ·{" "}
                    {game.away.shortName} {analytics?.recap.largestAwayLead}
                  </dd>
                </div>
                <div>
                  <dt>Possessions</dt>
                  <dd>{analytics?.home.possessions ?? "—"}</dd>
                </div>
              </dl>
            </section>
          ) : (
            <>
              <div className="live-game-lineup-groups">
                {(
                  [
                    {
                      program: game.home,
                      players: onFloor.filter(
                        (player) => player.programId === game.home.id
                      )
                    },
                    {
                      program: game.away,
                      players: onFloor.filter(
                        (player) => player.programId === game.away.id
                      )
                    }
                  ] as const
                ).map(({ players, program }) => (
                  <section
                    className={
                      program.id === session.controlledProgramId
                        ? "is-controlled"
                        : undefined
                    }
                    key={program.id}
                  >
                    <header>
                      <ProgramMark
                        className="live-game-lineup-groups__mark"
                        decorative
                        displayName={program.locationName}
                        programId={program.id}
                      />
                      <span>
                        <strong>{program.shortName}</strong>
                        <small>
                          {program.id === session.controlledProgramId
                            ? "Your five"
                            : "Opponent five"}
                          {program.id === possessionTeamId ? " · Ball" : ""}
                        </small>
                      </span>
                    </header>
                    <ul className="on-floor-list">
                      {players.map((player) => (
                        <li
                          className={
                            player.programId === session.controlledProgramId
                              ? "is-controlled"
                              : undefined
                          }
                          key={player.playerId}
                        >
                          <PlayerIdentity
                            badge={player.jerseyNumber}
                            colors={{
                              primary: program.primaryColor,
                              secondary: program.secondaryColor
                            }}
                            detail={program.shortName}
                            identityKey={player.playerId}
                            name={player.displayName}
                            status={`${player.personalFouls} F · ${player.fatigue}% fatigue`}
                            variant="row"
                          />
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
              <dl
                aria-label="Current controlled-team strategy"
                className="live-game-strategy"
              >
                <div>
                  <dt>Pace</dt>
                  <dd>{formatSystem(controlledTeam?.strategy.pace ?? "")}</dd>
                </div>
                <div>
                  <dt>Offense</dt>
                  <dd>
                    {formatSystem(controlledTeam?.strategy.offense ?? "")}
                  </dd>
                </div>
                <div>
                  <dt>Coverage</dt>
                  <dd>
                    {formatSystem(controlledTeam?.strategy.defense ?? "")}
                  </dd>
                </div>
              </dl>
              {substitutionOut !== undefined &&
                substitutionIn !== undefined && (
                  <section
                    aria-label="Substitution"
                    className="substitution-identity"
                  >
                    <span className="section-kicker">Fatigue comparison</span>
                    <div>
                      <PlayerIdentity
                        badge={substitutionOut.jerseyNumber}
                        detail="Out"
                        identityKey={substitutionOut.playerId}
                        name={substitutionOut.displayName}
                        status={`${substitutionOut.fatigue}% fatigue`}
                        variant="row"
                      />
                      <b aria-hidden="true">→</b>
                      <PlayerIdentity
                        badge={substitutionIn.jerseyNumber}
                        detail="In"
                        identityKey={substitutionIn.playerId}
                        name={substitutionIn.displayName}
                        status={`${substitutionIn.fatigue}% fatigue`}
                        variant="row"
                      />
                    </div>
                  </section>
                )}
            </>
          )}
        </aside>

        {!phone && analytics !== undefined && (
          <GameBoxScore analytics={analytics} onScout={onScout} />
        )}

        <footer
          className="game-controls-preview"
          data-game-complete={isPersistedFinal ? "true" : "false"}
          data-game-final={isGameFinal ? "true" : "false"}
          data-has-coach={coach === undefined ? "false" : "true"}
        >
          {coach !== undefined &&
            session?.mode === "liveCoach" &&
            !isGameFinal && (
              <CoachIdentity
                badge="HC"
                className="live-game-coach-identity"
                colors={coach.colors}
                detail={
                  controlledTeam
                    ? `${formatSystem(controlledTeam.strategy.pace)} tempo · ${formatSystem(controlledTeam.strategy.defense)}`
                    : formatCoachStyle(coach.preferredStyle)
                }
                identityKey={coach.identityKey}
                roleLabel="Head coach"
                status={`Game management ${coach.gameManagement}`}
              />
            )}
          {watch.controls || (
            <div className="game-controls-preview__state">
              <span className="section-kicker">
                {isPersistedFinal
                  ? "Official result"
                  : isSimulationComplete
                    ? "Simulation complete"
                    : canCoach
                      ? "Coach decision"
                      : "Playback state"}
              </span>
              <strong>
                {isPersistedFinal
                  ? "Final saved to schedule"
                  : isSimulationComplete
                    ? isBusy
                      ? "Saving final to schedule"
                      : "Final ready to save"
                    : canCoach
                      ? "Checkpoint open"
                      : isBusy
                        ? "Applying choice"
                        : session?.mode === "watch"
                          ? session.period === 0
                            ? "Ready for tipoff"
                            : "Segment complete"
                          : "Ready for tipoff"}
              </strong>
              {analytics === undefined && (
                <small id="live-action-guidance">
                  {currentCheckpoint ??
                    (session?.mode === "liveCoach" && !isGameFinal
                      ? "Use Next checkpoint to reach a coaching decision."
                      : `${formatMode(session?.mode ?? runtime.mode)} game`)}
                </small>
              )}
            </div>
          )}
          {session?.mode === "liveCoach" &&
            !isGameFinal &&
            (!substitutionIn || !substitutionOut) && (
              <small id="no-substitution">
                No eligible replacement is available on the bench.
              </small>
            )}
          <div className="game-controls-preview__actions">
            {canCoach && session && substitutionOut && substitutionIn && (
              <div className="live-swap-options">
                <label>
                  Out · {substitutionOut.fatigue}% fatigue
                  <select
                    aria-label="Player coming out"
                    value={substitutionOut.playerId}
                    onChange={(e) =>
                      setSwap({
                        digest: session.snapshotDigest,
                        outId: e.target.value,
                        inId: substitutionIn.playerId
                      })
                    }
                  >
                    {floorOptions.map((p) => (
                      <option key={p.playerId} value={p.playerId}>
                        {p.displayName} · {p.personalFouls} fouls
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  In · {substitutionIn.fatigue}% fatigue
                  <select
                    aria-label="Player coming in"
                    value={substitutionIn.playerId}
                    onChange={(e) =>
                      setSwap({
                        digest: session.snapshotDigest,
                        outId: substitutionOut.playerId,
                        inId: e.target.value
                      })
                    }
                  >
                    {benchOptions.map((p) => (
                      <option key={p.playerId} value={p.playerId}>
                        {p.displayName} · {p.personalFouls} fouls
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            {!phone && analytics !== undefined && (
              <a href="#game-box-score">Box score</a>
            )}
            {session !== undefined && !session.persisted && (
              <>
                {session.mode === "liveCoach" && !isGameFinal && (
                  <>
                    <button
                      className="live-substitution"
                      data-expected-snapshot-digest={session.snapshotDigest}
                      data-session-id={session.sessionId}
                      aria-describedby={
                        !substitutionIn || !substitutionOut
                          ? "no-substitution"
                          : !canCoach
                            ? "live-action-guidance"
                            : undefined
                      }
                      disabled={
                        !canCoach ||
                        onSubstitute === undefined ||
                        !substitutionIn ||
                        !substitutionOut
                      }
                      onClick={() => {
                        if (substitutionIn && substitutionOut)
                          void onSubstitute?.(
                            substitutionOut.playerId,
                            substitutionIn.playerId
                          );
                      }}
                      type="button"
                    >
                      {substitutionOut !== undefined &&
                      substitutionIn !== undefined
                        ? `Sub ${substitutionIn.displayName} for ${substitutionOut.displayName}`
                        : "No eligible substitute"}
                    </button>
                    <label className="live-tactic-choice">
                      Defense
                      <select
                        aria-label="Defensive coverage"
                        disabled={!canCoach || onChangeCoverage === undefined}
                        value={
                          controlledTeam?.strategy.defense ?? "standardMan"
                        }
                        onChange={(event) =>
                          void onChangeCoverage?.(
                            event.target.value as
                              "standardMan" | "dropCoverage" | "twoThreeZone"
                          )
                        }
                      >
                        <option value="standardMan">Man-to-man</option>
                        <option value="dropCoverage">Drop</option>
                        <option value="twoThreeZone">2–3 zone</option>
                      </select>
                    </label>
                    <label className="live-tactic-choice">
                      Tempo
                      <select
                        aria-label="Tempo"
                        disabled={!canCoach || onChangeTempo === undefined}
                        value={controlledTeam?.strategy.pace ?? "balanced"}
                        onChange={(event) =>
                          void onChangeTempo?.(
                            event.target.value as
                              "deliberate" | "balanced" | "fast"
                          )
                        }
                      >
                        <option value="deliberate">Deliberate</option>
                        <option value="balanced">Balanced</option>
                        <option value="fast">Fast</option>
                      </select>
                    </label>
                  </>
                )}
                {session.mode !== "instant" && !isGameFinal && (
                  <button
                    className={
                      watch.controls
                        ? "watch-step"
                        : "live-game-control-primary"
                    }
                    data-expected-snapshot-digest={session.snapshotDigest}
                    data-session-id={session.sessionId}
                    disabled={isBusy || onAdvance === undefined}
                    onClick={() => {
                      watch.pause();
                      if (session.mode === "watch" && watch.close)
                        void onAdvance?.(1);
                      else void onAdvance?.();
                    }}
                    type="button"
                  >
                    {session.mode === "watch"
                      ? watch.close
                        ? "Next possession"
                        : "Reveal next segment"
                      : "Next checkpoint"}
                  </button>
                )}
                <button
                  data-expected-snapshot-digest={session.snapshotDigest}
                  data-session-id={session.sessionId}
                  disabled={isBusy || onFinish === undefined}
                  onClick={() => {
                    watch.pause();
                    void onFinish?.();
                  }}
                  type="button"
                >
                  {session.status === "complete"
                    ? session.mode === "instant"
                      ? "Retry save final"
                      : "Save final"
                    : "Sim to final"}
                </button>
              </>
            )}
            <button
              disabled={isBusy}
              onClick={() => {
                watch.pause();
                if (session !== undefined && !session.persisted) {
                  setDiscardRequested(true);
                } else {
                  void onClose?.();
                }
              }}
              ref={discardTriggerRef}
              type="button"
            >
              {session?.persisted || session === undefined
                ? analytics === undefined
                  ? "Close"
                  : recapReturnLabel(
                      resolveLiveGameReturnRoute(
                        returnRoute,
                        runtime.analyticsRequest
                      )
                    )
                : "Cancel session"}
            </button>
          </div>
          {!watch.running &&
            (!isPersistedFinal || runtime.status === "error") && (
              <CommandStatus
                className="live-game-command-status"
                label={
                  runtime.status === "error"
                    ? "Game action failed"
                    : isBusy
                      ? "Game action"
                      : "Session state"
                }
                message={commandStatusMessage}
                state={liveGameCommandState(runtime)}
              />
            )}
        </footer>
      </div>
      {discardRequested && (
        <CommandConfirmationDialog
          busy={isBusy}
          cancelLabel="Keep session"
          confirmLabel="Discard session"
          description="The in-progress game and its unsaved coaching decisions will be cancelled. No final result will be added to the schedule."
          onCancel={() => setDiscardRequested(false)}
          onConfirm={() => {
            void Promise.resolve(onClose?.()).finally(() =>
              setDiscardRequested(false)
            );
          }}
          returnFocusRef={discardTriggerRef}
          subject="live-game-session"
          title="Discard this live game session?"
        />
      )}
    </>
  );
}
