import {
  type AdvanceCalendarRequest,
  type ApplyInstitutionalActionRequest,
  type ApplyProgramsActionRequest,
  type CloseLiveGameSessionRequest,
  type CloseLiveGameSessionResult,
  CONTRACT_VERSION,
  type DynastySummary,
  type EconomyView,
  type FinishLiveGameSessionRequest,
  type FinishLiveGameSessionResult,
  type GameExperienceMode,
  type GetGameAnalyticsRequest,
  type GetGameAnalyticsResult,
  type GamePlanStrategy,
  type GamePlanView,
  type HistoryIndexView,
  type HistorySeasonDetail,
  type LeagueSnapshotView,
  type LeagueMemoryAuthority,
  type LeagueMemoryPage,
  type LiveGameEventView,
  type LiveGameSessionView,
  type LiveTacticalCommand,
  type ProgramRosterView,
  type ProgramView,
  type ProgramsCommandResult,
  type ProgramsView as ProgramsOperationsProjection,
  type RotationAssignmentInput,
  type StartLiveGameSessionResult,
  type SubmitBoosterRequest,
  type TournamentHistoryView,
  type WeekDashboard
} from "@cbb/contracts";
import {
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type Dispatch,
  type KeyboardEvent,
  type RefObject
} from "react";

import {
  createInitialPreviewState,
  filterPrograms,
  initialRotationMinutes,
  previewReducer,
  programs,
  roster,
  starterUniversePreview,
  validateRotation,
  validateSeed,
  type DynastyMode,
  type PlayerPreview,
  type PreviewAction,
  type PreviewState,
  type RotationValidation,
  type RouteId
} from "./preview-model.js";
import {
  beginGameAnalyticsRequest,
  completedLiveGameRecapState,
  LiveGameSkeletonView,
  resolveLiveGameReturnRoute,
  type LiveGameRuntimeState
} from "./live-game-view.js";
import {
  claimLiveGameAction,
  releaseLiveGameAction
} from "./live-game-action-gate.js";
import { DevelopmentViewRoute } from "./development-view.js";
import { EconomyViewRoute } from "./economy-view.js";
import { CareersViewRoute } from "./careers-view.js";
import { CommandStatus, RouteState } from "./command-state.js";
import { DynastyProgramPicker } from "./dynasty-program-picker.js";
import { RatingBadge, RatingBar } from "./data-grammar.js";
import {
  clearStoredGameDestination,
  readStoredGameDestination,
  writeStoredGameDestination
} from "./game-navigation-state.js";
import {
  CoachIdentity,
  NavigationIcon,
  PlayerIdentity
} from "./identity-system.js";
import {
  demoLeaguePrograms,
  demoLeagueSnapshot,
  LeagueView
} from "./league-view.js";
import { LeagueOverviewView } from "./league-overview-view.js";
import {
  DemoLeagueScoresView,
  LeagueScoresView,
  LeagueScoresUnavailableView,
  type LeagueMemoryPageInput
} from "./league-memory-view.js";
import {
  StrategyView,
  type StrategyScope,
  type StrategySaveStateKind
} from "./game-plan-schemes-view.js";
import { TeamStatisticsView } from "./team-statistics-view.js";
import { type PlayerSeasonStatisticsView } from "./player-season-statistics-view.js";
import { PlayerDossierOverlay } from "./player-dossier-overlay.js";
import { createPlayerSeasonStatisticsLoader } from "./player-season-statistics-loader.js";
import { ProgramDirectoryView } from "./program-directory-view.js";
import { ProgramDossierView } from "./program-dossier-view.js";
import { ProgramMark } from "./program-mark.js";
import "./program-overview-view.css";
import {
  PregameFunnel,
  type PregamePlanState,
  type PregameRouteId
} from "./pregame-funnel.js";
import {
  ProgramsOperationsView,
  programsCapitalPlanningSummary,
  type ProgramsOperationsCommand
} from "./programs-operations-view.js";
import { FinanceWorkspace, StatisticsWorkspace } from "./route-workspaces.js";
import {
  HistoryView,
  NationalTournamentView
} from "./postseason-history-view.js";
import { RecruitingView } from "./recruiting-view.js";
import { createRendererRequestId } from "./request-id.js";
import { RotationManagementWorkspace } from "./rotation-management-workspace.js";
import { reallocateRotationMinutes } from "./rotation-minutes.js";
import {
  DemoSeasonProgressionPanel,
  formatDashboardResult,
  SeasonGamesView,
  type CalendarActionView
} from "./season-flow-view.js";
import { SettingsWorkspace } from "./settings-workspace.js";

export { LiveGameSkeletonView } from "./live-game-view.js";
export { RecruitingView as RecruitingSkeletonView } from "./recruiting-view.js";

export interface LiveGameLaunchResolution {
  previewGame: WeekDashboard["upcomingGames"][number] | undefined;
  playableGameId: string | undefined;
  blockReason: string | undefined;
}

export function resolveLiveGameLaunch(
  dashboard: WeekDashboard | undefined,
  selectedGameId: string | undefined
): LiveGameLaunchResolution {
  const previewGame =
    selectedGameId === undefined
      ? dashboard?.nextGame
      : (dashboard?.upcomingGames.find(
          (candidate) => candidate.gameId === selectedGameId
        ) ??
        (dashboard?.nextGame?.gameId === selectedGameId
          ? dashboard.nextGame
          : undefined));
  if (selectedGameId !== undefined && previewGame === undefined) {
    return {
      previewGame: undefined,
      playableGameId: undefined,
      blockReason:
        "The selected matchup is no longer on the current schedule. Return to Home or Schedule and choose a current game."
    };
  }
  if (previewGame === undefined) {
    return {
      previewGame: undefined,
      playableGameId: undefined,
      blockReason:
        "No scheduled matchup is selected. Return to Home or Schedule and choose a game."
    };
  }
  const dueGameId = dashboard?.advanceBlockedByGameId;
  const nextGame = dashboard?.nextGame;
  if (dueGameId === previewGame.gameId) {
    return {
      previewGame,
      playableGameId: previewGame.gameId,
      blockReason: undefined
    };
  }
  const dueGame =
    dashboard?.upcomingGames.find(
      (candidate) => candidate.gameId === dueGameId
    ) ?? (nextGame?.gameId === dueGameId ? nextGame : undefined);
  return {
    previewGame,
    playableGameId: undefined,
    blockReason:
      dueGame === undefined
        ? `${previewGame.opponentName} is scheduled for day ${previewGame.day}. Advance the calendar to day ${previewGame.day} before starting this game.`
        : `${previewGame.opponentName} is not the matchup at tipoff. Open ${dueGame.opponentName} from Home or Schedule to play the game currently due.`
  };
}

interface ViewProps {
  state: PreviewState;
  dispatch: Dispatch<PreviewAction>;
}

type DynastyRuntimeStatus =
  "demo" | "loading" | "empty" | "needs-control" | "ready" | "error";

interface DynastyRuntimeState {
  status: DynastyRuntimeStatus;
  summary?: DynastySummary;
  dashboard?: WeekDashboard;
  league?: LeagueSnapshotView;
  leagueMemory?: LeagueMemoryAuthority;
  tournament?: TournamentHistoryView;
  historyIndex?: HistoryIndexView;
  selectedSeason?: HistorySeasonDetail;
  roster?: ProgramRosterView;
  economy?: EconomyView;
  programOperations?: ProgramsOperationsProjection;
  playerStatistics?: PlayerSeasonStatisticsView;
  programs: ProgramView[];
  message?: string;
}

type GamePlanRuntimeStatus = "idle" | "loading" | StrategySaveStateKind;

interface GamePlanRuntimeState {
  status: GamePlanRuntimeStatus;
  gamePlan?: GamePlanView;
  draft?: GamePlanStrategy;
  message: string;
}

interface AuthorityGeneration {
  current: number;
}

export function advanceAuthorityGeneration(
  generation: AuthorityGeneration
): number {
  generation.current += 1;
  return generation.current;
}

export function isCurrentAuthorityGeneration(
  generation: AuthorityGeneration,
  requestGeneration: number
): boolean {
  return generation.current === requestGeneration;
}

export function gamePlanRuntimeAfterSaveReplacement(): GamePlanRuntimeState {
  return {
    status: "idle",
    message: "Reloading the restored game plan…"
  };
}

export function nextRequestId(scope: string): string {
  return createRendererRequestId("renderer", scope);
}

export function buildAdvanceCalendarRequest(
  programId: string,
  requestId: string,
  offseasonAction?: "commit"
): AdvanceCalendarRequest {
  return {
    contractVersion: CONTRACT_VERSION,
    requestId,
    programId,
    ...(offseasonAction === undefined ? {} : { offseasonAction })
  };
}

export const connectedProgramsActions = ["advance-facility-project"] as const;

interface ProgramsActionBoundary {
  applyProgramsAction(
    request: ApplyProgramsActionRequest
  ): Promise<ProgramsCommandResult>;
}

export async function applyProgramsOperationsCommand(
  boundary: ProgramsActionBoundary,
  command: ProgramsOperationsCommand
): Promise<ProgramsCommandResult> {
  if (command.action.action !== "advance-facility-project") {
    throw new Error(
      "Only facility-project advancement is available from this screen."
    );
  }
  return boundary.applyProgramsAction({
    ...command,
    action: command.action
  });
}

export function boundaryErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return undefined;
  }
  return typeof error.code === "string" ? error.code : undefined;
}

export function boundaryErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    error.name === "SimulationBoundaryError" &&
    "code" in error &&
    typeof error.code === "string" &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return error.message;
  }
  return fallback;
}

function desktopApi(): Window["cbb"] | undefined {
  return typeof window === "undefined" ? undefined : window.cbb;
}

export async function persistCompletedInstantSession(
  result: StartLiveGameSessionResult,
  persist: (
    session: LiveGameSessionView,
    events: LiveGameEventView[]
  ) => Promise<void>
): Promise<void> {
  if (result.session.status !== "complete") {
    throw new TypeError("instant-session-not-complete");
  }
  await persist(result.session, result.events);
}

export function assertStartedLiveGameIdentity(
  session: LiveGameSessionView,
  expectedGameId: string
): void {
  if (session.game.gameId !== expectedGameId) {
    throw new TypeError("live-game-start-identity-mismatch");
  }
}

interface PersistLiveGameBoundary {
  finishLiveGameSession(
    request: FinishLiveGameSessionRequest
  ): Promise<FinishLiveGameSessionResult>;
  getGameAnalytics(
    request: GetGameAnalyticsRequest
  ): Promise<GetGameAnalyticsResult>;
  closeLiveGameSession(
    request: CloseLiveGameSessionRequest
  ): Promise<CloseLiveGameSessionResult>;
}

interface PersistLiveGameInput {
  boundary: PersistLiveGameBoundary;
  session: LiveGameSessionView;
  nextRequestId: (scope: string) => string;
  hydrateDynasty: () => Promise<boolean>;
  onPersisted: (
    session: FinishLiveGameSessionResult["session"],
    analytics: FinishLiveGameSessionResult["analytics"]
  ) => void;
}

export interface PersistLiveGameResult {
  analytics: FinishLiveGameSessionResult["analytics"];
  hydrated: boolean;
  session: FinishLiveGameSessionResult["session"];
}

async function latestGameLog(
  boundary: Pick<PersistLiveGameBoundary, "getGameAnalytics">,
  initial: GetGameAnalyticsResult["analytics"],
  requestId: (scope: string) => string
): Promise<GetGameAnalyticsResult["analytics"]> {
  const offset = Math.max(0, initial.playByPlayTotal - 100);
  if (offset === 0 || initial.playByPlayOffset === offset) return initial;
  const { gameId, seasonId } = initial.game;
  const { analytics } = await boundary.getGameAnalytics({
    contractVersion: CONTRACT_VERSION,
    requestId: requestId("live-analytics-tail"),
    gameId,
    seasonId,
    playByPlayOffset: offset,
    playByPlayLimit: 100
  });
  if (
    analytics.game.gameId !== gameId ||
    analytics.game.seasonId !== seasonId ||
    analytics.playByPlayOffset !== offset ||
    analytics.playByPlayTotal !== initial.playByPlayTotal ||
    analytics.packageDigest !== initial.packageDigest
  ) {
    throw new TypeError("live-game-log-identity-mismatch");
  }
  return analytics;
}

export async function finishPersistedLiveGame({
  boundary,
  session,
  nextRequestId: requestId,
  hydrateDynasty: hydrate,
  onPersisted
}: PersistLiveGameInput): Promise<PersistLiveGameResult> {
  const result = await boundary.finishLiveGameSession({
    contractVersion: CONTRACT_VERSION,
    requestId: requestId("live-finish"),
    sessionId: session.sessionId,
    expectedSnapshotDigest: session.snapshotDigest
  });
  if (
    result.session.game.gameId !== session.game.gameId ||
    result.session.game.seasonId !== session.game.seasonId ||
    result.analytics.game.gameId !== session.game.gameId ||
    result.analytics.game.seasonId !== session.game.seasonId
  ) {
    throw new TypeError("live-game-finish-identity-mismatch");
  }
  // A failed log read cannot undo an already committed final.
  const analytics = await latestGameLog(
    boundary,
    result.analytics,
    requestId
  ).catch(() => result.analytics);
  onPersisted(result.session, analytics);
  const hydrated = await hydrate();
  if (hydrated) {
    try {
      await boundary.closeLiveGameSession({
        contractVersion: CONTRACT_VERSION,
        requestId: requestId("live-close-after-save"),
        sessionId: result.session.sessionId,
        expectedSnapshotDigest: result.session.snapshotDigest,
        disposition: "close"
      });
    } catch {
      // The persisted result and hydrated dynasty remain authoritative even if
      // the utility session needs normal cleanup later.
    }
  }
  return { analytics, hydrated, session: result.session };
}

function positionLabel(
  position: ProgramRosterView["players"][number]["primaryPosition"]
): string {
  const labels = {
    pointGuard: "PG",
    shootingGuard: "SG",
    smallForward: "SF",
    powerForward: "PF",
    center: "C"
  } as const;
  return labels[position];
}

function classYearLabel(
  classYear: ProgramRosterView["players"][number]["classYear"]
): string {
  return `${classYear.slice(0, 1).toUpperCase()}${classYear.slice(1)}`;
}

export function rosterAvailabilityLabel(
  player: ProgramRosterView["players"][number]
): string {
  return `${rosterAvailabilityValueLabel(
    player.availability
  )} · ${rosterEligibilityValueLabel(player.eligibility)}`;
}

function rosterAvailabilityValueLabel(
  availability: ProgramRosterView["players"][number]["availability"]
): string {
  return {
    available: "Available",
    limited: "Limited",
    out: "Out"
  }[availability];
}

function rosterEligibilityValueLabel(
  eligibility: ProgramRosterView["players"][number]["eligibility"]
): string {
  return {
    eligible: "Eligible",
    redshirting: "Redshirting",
    ineligible: "Ineligible",
    exhausted: "Exhausted"
  }[eligibility];
}

const routeCopy: Record<
  RouteId,
  { kicker: string; title: string; description: string }
> = {
  "week-dashboard": {
    kicker: "Home",
    title: "Season Dashboard",
    description:
      "Your program, this week's decisions, and the road to the next game."
  },
  "my-team": {
    kicker: "Team management",
    title: "My Team",
    description:
      "Scan roster hierarchy, roles, eligibility, ratings, and saved assignments."
  },
  "inbox-news": {
    kicker: "Home",
    title: "Inbox",
    description:
      "Open the program updates that need attention, then jump to the exact game or workspace."
  },
  recruiting: {
    kicker: "Build the next class",
    title: "Recruiting",
    description:
      "Scout prospects, build your board, spend weekly attention, and win recruiting battles."
  },
  "live-game": {
    kicker: "Game day",
    title: "Gamecast",
    description:
      "Coach possession by possession, watch the game unfold, or jump straight to the final."
  },
  "game-plan": {
    kicker: "Team management",
    title: "Game Plan",
    description:
      "Choose the pace, shot profile, rotation rules, and defensive approach for the next matchup."
  },
  "practice-development": {
    kicker: "Team management",
    title: "Practice",
    description:
      "Set this week's practice focus and guide player development, chemistry, and recovery."
  },
  schemes: {
    kicker: "Team management",
    title: "Playbook",
    description:
      "Install the offensive actions and defensive coverages your team will carry into games."
  },
  staff: {
    kicker: "Program",
    title: "Coach's Office",
    description:
      "Manage your staff, career profile, contract, job security, expectations, and opportunities."
  },
  "nil-retention": {
    kicker: "Program",
    title: "NIL & Retention",
    description:
      "Keep your core together with promises, playing-time plans, and NIL support."
  },
  "program-overview": {
    kicker: "Program",
    title: "Program Overview",
    description:
      "Review your program identity, prestige, expectations, record, conference standing, and arena."
  },
  "program-detail": {
    kicker: "League dossier",
    title: "Program Detail",
    description:
      "Review one identified program without losing your place in the league table or directory."
  },
  facilities: {
    kicker: "Program",
    title: "Facilities",
    description:
      "Invest in the arena, practice gym, training resources, and recruiting infrastructure."
  },
  "finances-boosters": {
    kicker: "Program",
    title: "Finances & Boosters",
    description:
      "Balance the department budget, booster relationships, NIL capacity, and long-term projects."
  },
  schedule: {
    kicker: "My Program",
    title: "Team Schedule",
    description:
      "Review your results, open your saved box scores, scout upcoming opponents, and move toward the next game."
  },
  "league-overview": {
    kicker: "League",
    title: "League Overview",
    description:
      "Scan the conference races, compare the national polls, and move directly into the league detail you need."
  },
  scores: {
    kicker: "League",
    title: "Scores",
    description:
      "Browse league-wide finals from around the country. Your program is highlighted wherever it appears."
  },
  standings: {
    kicker: "League",
    title: "Standings",
    description: "Track every conference race in official tiebreak order."
  },
  rankings: {
    kicker: "League",
    title: "Rankings",
    description:
      "Compare the current Media, Coaches, Analytics, and Tournament Résumé top 25 snapshots."
  },
  statistics: {
    kicker: "League",
    title: "Statistics",
    description:
      "Compare team and player performance across the current season."
  },
  "national-tournament": {
    kicker: "League",
    title: "National Tournament",
    description:
      "Follow the tournament field, résumés, seeding race, and your path through March."
  },
  history: {
    kicker: "History",
    title: "History",
    description:
      "Revisit your program's seasons separately from national champions, honors, and records."
  },
  leaderboards: {
    kicker: "History",
    title: "Record Book",
    description:
      "Compare the national records and statistical leaders that define each season."
  },
  settings: {
    kicker: "System control",
    title: "Save & Recovery",
    description:
      "Manage saves, backups, accessibility, data packs, and game preferences."
  },
  "new-dynasty": {
    kicker: "Dynasty setup",
    title: "New Dynasty",
    description:
      "Choose how your career is tracked, set the league seed, and create your basketball world."
  },
  programs: {
    kicker: "League",
    title: "Program Directory",
    description:
      "Browse every program by conference, region, prestige, record, and identity."
  },
  roster: {
    kicker: "Team room",
    title: "One roster, every role accounted for.",
    description:
      "Scan eligibility and roles in the ledger, then open a player profile without leaving the team context."
  },
  rotation: {
    kicker: "Team management",
    title: "Rotation",
    description:
      "Build your starting five, bench order, position depth, and all 200 minutes."
  }
};

type AuthoritativeWeekContext = Pick<
  DynastySummary,
  "day" | "phase" | "seasonYear"
>;

interface AuthoritativeNextGameContext {
  day: number;
  opponentName: string;
  venue: "away" | "home" | "neutral";
}

function seasonPhaseLabel(phase: DynastySummary["phase"]): string {
  const labels: Record<DynastySummary["phase"], string> = {
    offseason: "Offseason",
    preseason: "Preseason",
    nonConference: "Non-conference",
    conference: "Conference play",
    conferenceTournament: "Conference tournament",
    nationalPostseason: "National postseason",
    seasonArchive: "Season archive"
  };
  return labels[phase];
}

export function authoritativeWeekDashboardRouteCopy(
  programShortName: string,
  season: AuthoritativeWeekContext,
  nextGame: AuthoritativeNextGameContext | undefined
): { description: string; kicker: string; title: string } {
  const shared = {
    kicker: `${season.seasonYear} season · ${programShortName}`,
    title: `Day ${season.day} · ${seasonPhaseLabel(season.phase)}`
  };
  if (nextGame === undefined) {
    return {
      ...shared,
      description: "No game is scheduled. Complete program work, then advance."
    };
  }
  const matchup =
    nextGame.venue === "home"
      ? `hosts ${nextGame.opponentName}`
      : nextGame.venue === "away"
        ? `visits ${nextGame.opponentName}`
        : `meets ${nextGame.opponentName} at a neutral site`;
  return {
    ...shared,
    description: `Next: ${programShortName} ${matchup} on day ${nextGame.day}.`
  };
}

const conferences = [
  ...new Set(programs.map((program) => program.conference))
].sort();

interface SidebarItem {
  label: string;
  code: string;
  route?: RouteId;
  activeRoutes?: ReadonlyArray<RouteId>;
  badge?: string;
  badgeTone?: "neutral" | "warning" | "danger";
}

const sidebarGroups: ReadonlyArray<{
  label: string;
  items: ReadonlyArray<SidebarItem>;
}> = [
  {
    label: "Coach's Office",
    items: [
      {
        label: "Home",
        code: "HM",
        route: "week-dashboard",
        activeRoutes: ["week-dashboard", "live-game"]
      },
      {
        label: "Inbox",
        code: "IN",
        route: "inbox-news",
        activeRoutes: ["inbox-news"]
      },
      {
        label: "Recruiting",
        code: "RC",
        route: "recruiting",
        activeRoutes: ["recruiting"]
      }
    ]
  },
  {
    label: "Team Management",
    items: [
      {
        label: "Team",
        code: "TM",
        route: "my-team",
        activeRoutes: ["my-team", "roster"]
      },
      {
        label: "Rotation",
        code: "RT",
        route: "rotation",
        activeRoutes: ["rotation"]
      },
      {
        label: "Game Plan",
        code: "GP",
        route: "game-plan",
        activeRoutes: ["game-plan", "schemes"]
      },
      {
        label: "Practice",
        code: "PR",
        route: "practice-development",
        activeRoutes: ["practice-development"]
      }
    ]
  },
  {
    label: "Program Operations",
    items: [
      {
        label: "Program",
        code: "PG",
        route: "program-overview",
        activeRoutes: [
          "program-overview",
          "nil-retention",
          "facilities",
          "finances-boosters"
        ]
      },
      {
        label: "Staff",
        code: "ST",
        route: "staff",
        activeRoutes: ["staff"]
      },
      {
        label: "Schedule",
        code: "SC",
        route: "schedule",
        activeRoutes: ["schedule"]
      }
    ]
  },
  {
    label: "National League",
    items: [
      {
        label: "League",
        code: "LG",
        route: "league-overview",
        activeRoutes: [
          "league-overview",
          "programs",
          "program-detail",
          "scores",
          "standings",
          "national-tournament"
        ]
      },
      {
        label: "Rankings",
        code: "RK",
        route: "rankings",
        activeRoutes: ["rankings"]
      },
      {
        label: "Statistics",
        code: "TS",
        route: "statistics",
        activeRoutes: ["statistics"]
      }
    ]
  },
  {
    label: "Archives",
    items: [
      {
        label: "History",
        code: "HI",
        route: "history",
        activeRoutes: ["history"]
      },
      {
        label: "Records",
        code: "RE",
        route: "leaderboards",
        activeRoutes: ["leaderboards"]
      }
    ]
  }
];

const settingsSidebarItem: SidebarItem = {
  label: "Settings",
  code: "SE",
  route: "settings"
};

const navigableSidebarItems = [
  ...sidebarGroups.flatMap((group) => group.items),
  settingsSidebarItem
];

function PreviewFlag(): React.JSX.Element {
  return (
    <span className="preview-flag">
      <span aria-hidden="true">◇</span>
      Preview
    </span>
  );
}

function StatusFlag({
  children,
  tone = "neutral"
}: {
  children: React.ReactNode;
  tone?: "neutral" | "info" | "warning" | "danger" | "success";
}): React.JSX.Element {
  return (
    <span className={`status-flag status-flag--${tone}`}>
      <span aria-hidden="true">
        {tone === "danger" || tone === "warning" ? "!" : "·"}
      </span>
      {children}
    </span>
  );
}

export function PageHeading({
  route,
  headingRef
}: {
  route: RouteId;
  headingRef: RefObject<HTMLHeadingElement | null>;
}): React.JSX.Element {
  const copy = routeCopy[route];
  return (
    <header className="route-heading">
      <div>
        <span className="section-kicker">{copy.kicker}</span>
        <h1 ref={headingRef} tabIndex={-1}>
          {copy.title}
        </h1>
        <p>{copy.description}</p>
      </div>
      {route !== "nil-retention" && route !== "finances-boosters" && (
        <PreviewFlag />
      )}
    </header>
  );
}

export function ControlRoomOverview({
  state,
  validation,
  dispatch
}: {
  state: PreviewState;
  validation: RotationValidation;
  dispatch: Dispatch<PreviewAction>;
}): React.JSX.Element {
  const selectedProgram =
    programs.find((program) => program.id === state.selectedProgramId) ??
    programs[0]!;
  const selectedPlayer =
    roster.find((player) => player.id === state.selectedPlayerId) ?? roster[0]!;
  const assignedRotation = roster
    .map((player) => ({
      player,
      minutes: Number(state.rotationMinutes[player.id] ?? 0)
    }))
    .filter(({ minutes }) => Number.isFinite(minutes) && minutes > 0)
    .sort((left, right) => right.minutes - left.minutes)
    .slice(0, 5);

  return (
    <section aria-label="Management control overview" className="hud-overview">
      <article
        className={`hud-module${
          state.route === "new-dynasty" ? " hud-module--active" : ""
        }`}
      >
        <header>
          <span>01 / Dynasty dashboard</span>
          <StatusFlag tone="warning">Preview</StatusFlag>
        </header>
        <div className="hud-module__score">
          <strong>364</strong>
          <span>program slots</span>
        </div>
        <dl>
          <div>
            <dt>Control</dt>
            <dd>{state.dynastyMode === "program" ? "Program" : "Coach"}</dd>
          </div>
          <div>
            <dt>Seed</dt>
            <dd>{state.previewSeed}</dd>
          </div>
          <div>
            <dt>Generator</dt>
            <dd className="hud-state hud-state--warning">Offline</dd>
          </div>
        </dl>
        <button
          aria-current={state.route === "new-dynasty" ? "page" : undefined}
          onClick={() => dispatch({ type: "navigate", route: "new-dynasty" })}
          type="button"
        >
          Open universe setup
        </button>
      </article>

      <article
        className={`hud-module${
          state.route === "programs" ? " hud-module--active" : ""
        }`}
      >
        <header>
          <span>02 / Program directory</span>
          <StatusFlag tone="info">8 games</StatusFlag>
        </header>
        <div className="hud-module__identity">
          <span aria-hidden="true">
            {selectedProgram.shortName
              .split(" ")
              .map((word) => word[0])
              .join("")
              .slice(0, 2)}
          </span>
          <div>
            <strong>{selectedProgram.shortName}</strong>
            <small>{selectedProgram.conference}</small>
          </div>
        </div>
        <dl>
          <div>
            <dt>Region</dt>
            <dd>{selectedProgram.region}</dd>
          </div>
          <div>
            <dt>Prestige</dt>
            <dd>{selectedProgram.prestige}</dd>
          </div>
          <div>
            <dt>Roster</dt>
            <dd>{selectedProgram.rosterCount}</dd>
          </div>
        </dl>
        <button
          aria-current={state.route === "programs" ? "page" : undefined}
          onClick={() => dispatch({ type: "navigate", route: "programs" })}
          type="button"
        >
          Browse programs
        </button>
      </article>

      <article
        className={`hud-module${
          state.route === "roster" ? " hud-module--active" : ""
        }`}
      >
        <header>
          <span>03 / Roster overview</span>
          <StatusFlag tone="success">10 loaded</StatusFlag>
        </header>
        <div className="hud-module__identity">
          <span aria-hidden="true">{selectedPlayer.number}</span>
          <div>
            <strong>{selectedPlayer.name}</strong>
            <small>
              {selectedPlayer.position} · {selectedPlayer.archetype}
            </small>
          </div>
        </div>
        <dl>
          <div>
            <dt>Overall</dt>
            <dd>{selectedPlayer.overall}</dd>
          </div>
          <div>
            <dt>Class</dt>
            <dd>{selectedPlayer.classYear}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd
              className={`hud-state hud-state--${selectedPlayer.availability}`}
            >
              {selectedPlayer.availability}
            </dd>
          </div>
        </dl>
        <button
          aria-current={state.route === "roster" ? "page" : undefined}
          onClick={() => dispatch({ type: "navigate", route: "roster" })}
          type="button"
        >
          Inspect roster
        </button>
      </article>

      <article
        className={`hud-module${
          state.route === "rotation" ? " hud-module--active" : ""
        }`}
      >
        <header>
          <span>04 / Rotation monitor</span>
          <StatusFlag tone={validation.isValid ? "success" : "danger"}>
            {validation.isValid ? "Clear" : "Review"}
          </StatusFlag>
        </header>
        <div className="hud-module__score">
          <strong>{validation.totalMinutes}</strong>
          <span>of 200 minutes</span>
        </div>
        <div className="rotation-spark" aria-hidden="true">
          {assignedRotation.map(({ player, minutes }) => (
            <span
              key={player.id}
              style={{ height: `${Math.max(18, (minutes / 36) * 100)}%` }}
            />
          ))}
        </div>
        <dl>
          <div>
            <dt>Assigned</dt>
            <dd>{validation.assignedPlayers}</dd>
          </div>
          <div>
            <dt>Remaining</dt>
            <dd>{validation.remainingMinutes}</dd>
          </div>
          <div>
            <dt>Save</dt>
            <dd className="hud-state hud-state--warning">Unwired</dd>
          </div>
        </dl>
        <button
          aria-current={state.route === "rotation" ? "page" : undefined}
          onClick={() => dispatch({ type: "navigate", route: "rotation" })}
          type="button"
        >
          Edit rotation
        </button>
      </article>
    </section>
  );
}

interface HeaderActionBase {
  label: string;
  disabled?: boolean;
  onClick?: () => void;
}

type HeaderAction = HeaderActionBase &
  ({ kind: "primary" | "text"; icon?: never } | { kind: "icon"; icon: string });

interface HeaderTab {
  label: string;
  active?: boolean;
  route?: RouteId;
}

function tabId(route: RouteId, label: string): string {
  return `${route}-tab-${label.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}`;
}

function StandardPageHeader({
  route,
  headingRef,
  tabs,
  actions,
  onNavigate,
  weekDashboard,
  copyOverride
}: {
  route: RouteId;
  headingRef: RefObject<HTMLHeadingElement | null>;
  tabs: ReadonlyArray<HeaderTab>;
  actions: ReadonlyArray<HeaderAction>;
  onNavigate: (route: RouteId) => void;
  weekDashboard?: WeekDashboard | undefined;
  copyOverride?:
    { description: string; kicker: string; title: string } | undefined;
}): React.JSX.Element {
  const copy =
    copyOverride ??
    (route === "week-dashboard" && weekDashboard !== undefined
      ? authoritativeWeekDashboardRouteCopy(
          weekDashboard.program.shortName,
          weekDashboard.summary,
          weekDashboard.nextGame
        )
      : routeCopy[route]);

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    tab: HeaderTab
  ): void {
    if (
      (event.key === "Enter" || event.key === " ") &&
      tab.route !== undefined
    ) {
      event.preventDefault();
      onNavigate(tab.route);
      return;
    }
    if (
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    const enabledTabs = Array.from(
      event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
        '[role="tab"]'
      ) ?? []
    );
    if (enabledTabs.length === 0) {
      return;
    }
    event.preventDefault();
    const currentEnabledIndex = enabledTabs.indexOf(event.currentTarget);
    const nextIndex =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? enabledTabs.length - 1
          : event.key === "ArrowRight"
            ? (currentEnabledIndex + 1) % enabledTabs.length
            : (currentEnabledIndex - 1 + enabledTabs.length) %
              enabledTabs.length;
    enabledTabs[nextIndex]?.focus();
  }

  return (
    <header className="page-header">
      <div className="page-header__title">
        <span className="section-kicker">{copy.kicker}</span>
        <h1 ref={headingRef} tabIndex={-1}>
          {copy.title}
        </h1>
        <p>{copy.description}</p>
      </div>
      <div aria-label="Page actions" className="page-actions" role="group">
        {actions.map((action) => (
          <button
            aria-label={action.kind === "icon" ? action.label : undefined}
            className={
              action.kind === "primary"
                ? "button button--primary header-action header-action--primary"
                : action.kind === "icon"
                  ? "icon-button header-action header-action--icon"
                  : "text-button header-action header-action--text"
            }
            data-tooltip={action.kind === "icon" ? action.label : undefined}
            disabled={action.disabled}
            key={action.label}
            onClick={action.onClick}
            type="button"
          >
            {action.kind === "icon" ? (
              <NavigationIcon name={action.icon} />
            ) : (
              action.label
            )}
          </button>
        ))}
      </div>
      <nav
        aria-label={`${copy.title} sections`}
        className="page-tabs"
        role="tablist"
      >
        {tabs.map((tab) => (
          <button
            aria-controls={tab.active ? `${route}-tabpanel` : undefined}
            aria-selected={tab.active === true}
            className={tab.active ? "is-active" : undefined}
            id={tabId(route, tab.label)}
            key={tab.label}
            onClick={() =>
              tab.route === undefined ? undefined : onNavigate(tab.route)
            }
            onKeyDown={(event) => handleTabKeyDown(event, tab)}
            role="tab"
            tabIndex={tab.active ? 0 : -1}
            type="button"
          >
            {tab.label}
          </button>
        ))}
      </nav>
    </header>
  );
}

const recentResults = [
  {
    date: "Jan 22",
    opponent: "Port Mason",
    site: "Home",
    result: "W 78–66",
    note: "Held PM to 0.91 PPP"
  },
  {
    date: "Jan 19",
    opponent: "Iron Range",
    site: "Away",
    result: "W 71–68",
    note: "Reyes: 18 off bench"
  },
  {
    date: "Jan 15",
    opponent: "Fox Valley",
    site: "Home",
    result: "L 69–74",
    note: "14 live-ball turnovers"
  }
] as const;

const upcomingGames = [
  {
    date: "Tue · Jan 26",
    opponent: "Lakehurst Tech",
    site: "Away",
    detail: "#18 · 15–5 (7–3)"
  },
  {
    date: "Sat · Jan 30",
    opponent: "Plains Union",
    site: "Home",
    detail: "11–9 (5–5)"
  }
] as const;

export function WeekDashboardView({
  dispatch,
  dashboard,
  onChooseGame,
  onOpenResult
}: ViewProps & {
  dashboard?: WeekDashboard;
  calendarAction?: CalendarActionView;
  onChooseGame?: ((gameId: string) => void) | undefined;
  onOpenResult?: ((gameId: string) => Promise<void> | void) | undefined;
  onCommitOffseason?: () => void;
  availablePrograms?: ProgramView[] | undefined;
}): React.JSX.Element {
  const [openingRecapId, setOpeningRecapId] = useState<string>();
  const nextGame = dashboard?.nextGame;
  const programName = dashboard?.program.displayName ?? "North Harbor Mariners";
  const programShortName = dashboard?.program.shortName ?? "North Harbor";
  const programMarkName = dashboard?.program.locationName ?? "North Harbor";
  const record = dashboard ? `${dashboard.wins}–${dashboard.losses}` : "17–4";
  const conferenceRecord = dashboard
    ? `${dashboard.conferenceWins}–${dashboard.conferenceLosses} conference`
    : "8–2 conference · 2nd AFC";
  const compactPhase = seasonPhaseLabel(
    dashboard?.summary.phase ?? "nonConference"
  )
    .replace("Non-conference", "Non-conf.")
    .replace("Conference play", "Conf. play");
  const recentFinals = dashboard?.recentGames.filter(
    (game) =>
      game.status === "final" &&
      game.teamScore !== undefined &&
      game.opponentScore !== undefined
  );
  const recentWins =
    recentFinals?.filter(
      (game) => (game.teamScore ?? 0) > (game.opponentScore ?? 0)
    ).length ?? 0;
  const recentLosses = (recentFinals?.length ?? 0) - recentWins;
  const recentSchedule = dashboard
    ? dashboard.recentGames.map((game) => ({
        date: `Day ${game.day}`,
        id: game.gameId,
        opponent: game.opponentName,
        site: game.venue,
        result: formatDashboardResult(game),
        note: "Final"
      }))
    : recentResults.map((game) => ({
        date: game.date,
        id: game.note,
        note: game.note,
        opponent: game.opponent,
        result: game.result,
        site: game.site
      }));
  const nextSchedule = dashboard
    ? dashboard.upcomingGames.map((game) => ({
        date: `Day ${game.day}`,
        id: game.gameId,
        opponent: game.opponentName,
        site: game.venue,
        detail: "Scheduled"
      }))
    : upcomingGames.map((game) => ({
        date: game.date,
        detail: game.detail,
        id: game.detail,
        opponent: game.opponent,
        site: game.site
      }));
  const latestFinal = recentFinals?.[0];
  const authoritativeNews =
    dashboard === undefined
      ? []
      : [
          {
            label: "Now",
            title: `${programShortName} is ready for the week.`,
            detail: `Day ${dashboard.summary.day} · ${seasonPhaseLabel(dashboard.summary.phase)} · ${record}`
          },
          {
            label: "Calendar",
            title:
              nextGame === undefined
                ? "No scheduled game is blocking the calendar."
                : `${nextGame.venue === "home" ? "Host" : "Visit"} ${nextGame.opponentName} on day ${nextGame.day}.`,
            detail:
              dashboard.advanceBlockedByGameId === nextGame?.gameId
                ? "Game ready · choose Instant, Watch, or Live Coach to continue."
                : "Advance whenever your weekly work is complete."
          },
          {
            label: "Latest",
            title:
              latestFinal === undefined
                ? "No completed game has been filed yet."
                : `${formatDashboardResult(latestFinal)} vs ${latestFinal.opponentName}.`,
            detail:
              latestFinal === undefined
                ? "The score wire will update after the first final."
                : `Day ${latestFinal.day} · box score and recap available.`
          }
        ];
  const timelineResults = recentSchedule.slice(0, 2).toReversed();
  const timelineUpcoming = nextSchedule
    .filter((game) => game.id !== nextGame?.gameId)
    .slice(0, 2);
  const nextPhaseMilestone = {
    offseason: "Preseason",
    preseason: "Opening day",
    nonConference: "Conference play",
    conference: "Conference tournament",
    conferenceTournament: "National postseason",
    nationalPostseason: "Season archive",
    seasonArchive: "Next season"
  }[dashboard?.summary.phase ?? "nonConference"];

  async function openCompletedGame(gameId: string): Promise<void> {
    if (onOpenResult === undefined) {
      return;
    }
    setOpeningRecapId(gameId);
    try {
      await onOpenResult(gameId);
    } finally {
      setOpeningRecapId(undefined);
    }
  }

  return (
    <div className="week-dashboard week-dashboard--connected">
      <section aria-label="Season timeline" className="season-week-timeline">
        {timelineResults.slice(-1).map((game) => (
          <button
            aria-busy={openingRecapId === game.id}
            aria-label={`Open ${game.result} ${game.site === "away" ? "at" : "versus"} ${game.opponent} box score`}
            className="season-week-timeline__game is-final"
            disabled={
              openingRecapId !== undefined || onOpenResult === undefined
            }
            key={`${game.date}-${game.opponent}`}
            onClick={() => void openCompletedGame(game.id)}
            type="button"
          >
            <span>{game.date}</span>
            <strong
              className={game.result.startsWith("W ") ? "is-win" : "is-loss"}
            >
              {game.result}
            </strong>
            <small>
              {game.site === "away" ? "at " : "vs "}
              {game.opponent}
            </small>
          </button>
        ))}
        <div className="season-week-timeline__game is-today">
          <span>Day {dashboard?.summary.day ?? 48}</span>
          <strong>Today</strong>
          <small>{compactPhase}</small>
        </div>
        {nextGame === undefined ? (
          <div className="season-week-timeline__game is-current">
            <span>Day {dashboard?.summary.day ?? 24}</span>
            <strong>
              {seasonPhaseLabel(dashboard?.summary.phase ?? "nonConference")}
            </strong>
            <small>Current decision</small>
          </div>
        ) : (
          <button
            aria-label={`Open Day ${nextGame.day} ${nextGame.opponentName} game preview`}
            className="season-week-timeline__game is-next"
            disabled={onChooseGame === undefined}
            onClick={() => onChooseGame?.(nextGame.gameId)}
            type="button"
          >
            <span>Day {nextGame.day}</span>
            <strong>
              {nextGame.venue === "away" ? "at " : "vs "}
              {nextGame.opponentName}
            </strong>
            <small>Next game</small>
          </button>
        )}
        {timelineUpcoming.map((game) => (
          <button
            aria-label={`Open ${game.date} ${game.opponent} game preview`}
            className="season-week-timeline__game"
            disabled={onChooseGame === undefined}
            key={`${game.date}-${game.opponent}`}
            onClick={() => onChooseGame?.(game.id)}
            type="button"
          >
            <span>{game.date}</span>
            <strong>
              {game.site === "away" ? "at " : "vs "}
              {game.opponent}
            </strong>
            <small>Upcoming</small>
          </button>
        ))}
        <div className="season-week-timeline__game is-milestone">
          <span>Next phase</span>
          <strong>{nextPhaseMilestone}</strong>
          <small>Season milestone</small>
        </div>
      </section>
      {dashboard === undefined ? (
        <DemoSeasonProgressionPanel
          onOpenSchedule={() =>
            dispatch({ type: "navigate", route: "schedule" })
          }
        />
      ) : null}
      <section
        aria-labelledby="next-game-title"
        className="dashboard-panel next-game-panel"
      >
        <header className="dashboard-panel__heading">
          <div>
            <span className="section-kicker">Next game</span>
            <h2 id="next-game-title">
              {dashboard === undefined
                ? "At #18 Lakehurst Tech"
                : nextGame === undefined
                  ? "No scheduled game"
                  : `${nextGame.venue === "away" ? "At " : ""}${nextGame.opponentName}`}
            </h2>
          </div>
          <StatusFlag tone="warning">
            {dashboard === undefined
              ? "Away · Tue 8:00 PM"
              : nextGame === undefined
                ? "Calendar clear"
                : `${nextGame.venue} · day ${nextGame.day}`}
          </StatusFlag>
        </header>
        <div className="matchup-board">
          <div className="matchup-team matchup-team--home">
            <ProgramMark
              className="matchup-mark"
              decorative
              displayName={programMarkName}
              programId={dashboard?.program.id}
            />
            <div>
              <strong>{programShortName}</strong>
              <span>
                {record} · {conferenceRecord}
              </span>
            </div>
          </div>
          <div className="matchup-time">
            <span>
              {dashboard === undefined
                ? "Tue · 8:00 PM"
                : nextGame === undefined
                  ? "No event"
                  : `Day ${nextGame.day}`}
            </span>
            <strong>
              {dashboard === undefined || nextGame !== undefined ? "NEXT" : "—"}
            </strong>
            <small>
              {dashboard === undefined
                ? "Jan 26"
                : nextGame === undefined
                  ? "Season schedule is clear"
                  : `${nextGame.venue} matchup`}
            </small>
          </div>
          <div className="matchup-team">
            <ProgramMark
              className="matchup-mark"
              decorative
              displayName={nextGame?.opponentName ?? "Lakehurst Tech"}
              monogram={dashboard === undefined ? "LT" : undefined}
              programId={nextGame?.opponentProgramId}
            />
            <div>
              <strong>
                {dashboard === undefined
                  ? "#18 Lakehurst Tech"
                  : (nextGame?.opponentName ?? "Awaiting opponent")}
              </strong>
              <span>
                {dashboard === undefined
                  ? "15–5 · 7–3 AFC"
                  : nextGame === undefined
                    ? "No game scheduled"
                    : `Day ${nextGame.day} · ${nextGame.venue}`}
              </span>
            </div>
          </div>
        </div>
        <div className="matchup-notes">
          {dashboard === undefined ? (
            <>
              <span>
                <strong>Scout:</strong> five-out offense · veteran frontcourt
              </span>
              <span>
                <strong>Travel:</strong> depart Monday 2:30 PM
              </span>
              <span>
                <strong>Edge:</strong> NH guard creation vs LT switch coverage
              </span>
            </>
          ) : (
            <>
              <span>
                <strong>Site:</strong> {nextGame?.venue ?? "TBD"}
              </span>
              <span>
                <strong>Tipoff:</strong>{" "}
                {nextGame === undefined ? "TBD" : `Day ${nextGame.day}`}
              </span>
              <span>
                <strong>Status:</strong>{" "}
                {nextGame === undefined ? "Calendar clear" : "Scheduled"}
              </span>
            </>
          )}
        </div>
        <div className="next-game-panel__actions">
          <button
            aria-label={
              nextGame === undefined
                ? "No game due"
                : `Open Day ${nextGame.day} ${nextGame.opponentName} game preview`
            }
            className="button button--primary"
            disabled={nextGame === undefined || onChooseGame === undefined}
            onClick={() => {
              if (nextGame !== undefined) onChooseGame?.(nextGame.gameId);
            }}
            type="button"
          >
            {nextGame === undefined ? "No game due" : "Open game preview"}
          </button>
          <button
            className="text-button"
            onClick={() => dispatch({ type: "navigate", route: "game-plan" })}
            type="button"
          >
            Review game plan
          </button>
        </div>
      </section>

      <section
        aria-labelledby="program-record-title"
        className="dashboard-panel program-brief"
      >
        <header className="dashboard-panel__heading">
          <div className="program-brief__identity">
            <ProgramMark
              className="program-brief__mark"
              decorative
              displayName={programMarkName}
              programId={dashboard?.program.id}
            />
            <div>
              <span className="section-kicker">Program / record</span>
              <h2 id="program-record-title">{programName}</h2>
            </div>
          </div>
          <span className="rank-stamp">
            {dashboard?.rank === undefined ? "—" : `#${dashboard.rank}`}
          </span>
        </header>
        <div className="record-line">
          <strong>{record}</strong>
          <span>{conferenceRecord}</span>
        </div>
        <dl className="compact-metrics">
          <div>
            <dt>Last 10</dt>
            <dd>
              {dashboard === undefined
                ? "8–2"
                : recentFinals?.length === 0
                  ? "No finals"
                  : `${recentWins}–${recentLosses}`}
            </dd>
          </div>
          <div>
            <dt>{dashboard === undefined ? "NET preview" : "National rank"}</dt>
            <dd>
              {dashboard === undefined
                ? "18"
                : dashboard.rank === undefined
                  ? "Unranked"
                  : `#${dashboard.rank}`}
            </dd>
          </div>
          <div>
            <dt>{dashboard === undefined ? "Board goal" : "Season phase"}</dt>
            <dd>{dashboard === undefined ? "Second weekend" : compactPhase}</dd>
          </div>
        </dl>
      </section>

      <section
        aria-labelledby="weekly-checklist-title"
        className="dashboard-panel checklist-panel"
      >
        <header className="dashboard-panel__heading">
          <div>
            <span className="section-kicker">Attention required</span>
            <h2 id="weekly-checklist-title">Weekly checklist</h2>
          </div>
          <StatusFlag tone={dashboard === undefined ? "danger" : "info"}>
            {dashboard === undefined ? "2 required" : "Current"}
          </StatusFlag>
        </header>
        {dashboard === undefined ? (
          <ul className="decision-list">
            <li className="decision-list__required">
              <span aria-hidden="true">!</span>
              <div>
                <strong>Confirm Tariq Benton’s 28-minute restriction</strong>
                <small>Medical staff · due before next game</small>
              </div>
              <button
                onClick={() =>
                  dispatch({ type: "navigate", route: "rotation" })
                }
                type="button"
              >
                Review
              </button>
            </li>
            <li className="decision-list__required">
              <span aria-hidden="true">!</span>
              <div>
                <strong>Choose the Lakehurst recruiting visit group</strong>
                <small>3 prospects waiting · recruiting preview only</small>
              </div>
              <button
                onClick={() =>
                  dispatch({ type: "navigate", route: "recruiting" })
                }
                type="button"
              >
                Open preview
              </button>
            </li>
            <li>
              <span aria-hidden="true">·</span>
              <div>
                <strong>Review Port Mason film notes</strong>
                <small>Optional · complete before Thursday</small>
              </div>
              <StatusFlag tone="success">Done</StatusFlag>
            </li>
            <li>
              <span aria-hidden="true">·</span>
              <div>
                <strong>Set individual development focus</strong>
                <small>Optional · practice module not connected</small>
              </div>
              <StatusFlag>Optional</StatusFlag>
            </li>
          </ul>
        ) : (
          <ul className="decision-list decision-list--authoritative">
            <li>
              <span aria-hidden="true">01</span>
              <div>
                <strong>Review the {programShortName} roster</strong>
                <small>
                  {dashboard.program.rosterCount} players · check availability
                  and roles
                </small>
              </div>
              <button
                onClick={() => dispatch({ type: "navigate", route: "my-team" })}
                type="button"
              >
                Open
              </button>
            </li>
            <li>
              <span aria-hidden="true">02</span>
              <div>
                <strong>Set the game rotation</strong>
                <small>Assign all 200 team minutes before tipoff</small>
              </div>
              <button
                onClick={() =>
                  dispatch({ type: "navigate", route: "rotation" })
                }
                type="button"
              >
                Open
              </button>
            </li>
            <li>
              <span aria-hidden="true">03</span>
              <div>
                <strong>Review the saved game plan</strong>
                <small>
                  Pace, shot priorities, and defensive pressure feed the next
                  game
                </small>
              </div>
              <button
                onClick={() =>
                  dispatch({ type: "navigate", route: "game-plan" })
                }
                type="button"
              >
                Review
              </button>
            </li>
            <li>
              <span aria-hidden="true">04</span>
              <div>
                <strong>
                  {nextGame === undefined
                    ? "Advance to the next decision"
                    : `Choose how to play ${nextGame.opponentName}`}
                </strong>
                <small>
                  {nextGame === undefined
                    ? "The calendar stops before every playable game"
                    : `Scheduled for day ${nextGame.day} · ${nextGame.venue}`}
                </small>
              </div>
            </li>
          </ul>
        )}
        <p className="advance-explainer" role="status">
          {dashboard === undefined ? (
            <>
              <strong>Advance is blocked.</strong> Optional work can wait; both
              required decisions must be resolved.
            </>
          ) : (
            <>
              <strong>Everything for this week is in one place.</strong> Review
              what matters, then advance when you are ready.
            </>
          )}
        </p>
      </section>

      <section
        aria-labelledby="program-status-title"
        className="dashboard-panel status-panel"
      >
        <header className="dashboard-panel__heading">
          <div>
            <span className="section-kicker">Team status</span>
            <h2 id="program-status-title">Program pulse</h2>
          </div>
          <StatusFlag tone="success">Stable</StatusFlag>
        </header>
        <div className="pulse-grid">
          <div>
            <span>Roster</span>
            <strong>
              {dashboard === undefined
                ? "13 available"
                : `${dashboard.program.rosterCount} players`}
            </strong>
            <small>
              {dashboard === undefined
                ? "1 limited · 1 unavailable"
                : "Active roster"}
            </small>
          </div>
          <div>
            <span>{dashboard === undefined ? "Morale" : "Season"}</span>
            <strong>
              {dashboard === undefined
                ? "82 / 100"
                : seasonPhaseLabel(dashboard.summary.phase)}
            </strong>
            <small>
              {dashboard === undefined
                ? "+3 after two road wins"
                : `Day ${dashboard.summary.day} of ${dashboard.summary.seasonYear}`}
            </small>
          </div>
          <div>
            <span>{dashboard === undefined ? "Chemistry" : "Ranking"}</span>
            <strong>
              {dashboard === undefined
                ? "76 / 100"
                : dashboard.rank === undefined
                  ? "Unranked"
                  : `#${dashboard.rank}`}
            </strong>
            <small>
              {dashboard === undefined
                ? "Starting group trending up"
                : `${record} overall record`}
            </small>
          </div>
          <div>
            <span>{dashboard === undefined ? "Recruiting" : "Schedule"}</span>
            <strong>
              {dashboard === undefined
                ? "3 updates"
                : `${dashboard.upcomingGames.length} upcoming`}
            </strong>
            <small>
              {dashboard === undefined
                ? "1 required visit choice"
                : nextGame === undefined
                  ? "No game is currently due"
                  : `Next: ${nextGame.opponentName} · day ${nextGame.day}`}
            </small>
          </div>
        </div>
        <button
          className="text-button team-status-strip__action"
          onClick={() => dispatch({ type: "navigate", route: "my-team" })}
          type="button"
        >
          Open My Team
        </button>
      </section>

      <section
        aria-labelledby="results-schedule-title"
        className="dashboard-panel results-panel"
      >
        <header className="dashboard-panel__heading">
          <div>
            <span className="section-kicker">My program</span>
            <h2 id="results-schedule-title">Team results & schedule</h2>
          </div>
          <button
            className="text-button"
            onClick={() => dispatch({ type: "navigate", route: "schedule" })}
            type="button"
          >
            {dashboard === undefined
              ? "Team schedule preview"
              : "Full team schedule"}
          </button>
        </header>
        <div className="schedule-ledger">
          <div className="schedule-ledger__group">
            <span>Recent</span>
            {recentSchedule.slice(0, 3).map((game) => (
              <button
                aria-busy={openingRecapId === game.id}
                aria-label={`Open ${game.result} ${game.site === "away" ? "at" : "versus"} ${game.opponent} box score`}
                className="schedule-row schedule-row--result"
                disabled={openingRecapId !== undefined}
                key={`${game.date}-${game.opponent}`}
                onClick={() => void openCompletedGame(game.id)}
                type="button"
              >
                <time>{game.date}</time>
                <strong>{game.opponent}</strong>
                <span>{game.site}</span>
                <b>{game.result}</b>
                <small>
                  {openingRecapId === game.id
                    ? "Opening box score…"
                    : `${game.note} · Open box score`}
                </small>
              </button>
            ))}
          </div>
          <div className="schedule-ledger__group">
            <span>Next</span>
            {nextSchedule.slice(0, 4).map((game) => (
              <div
                className="schedule-row"
                key={`${game.date}-${game.opponent}`}
              >
                <time>{game.date}</time>
                <strong>{game.opponent}</strong>
                <span>{game.site}</span>
                <b>—</b>
                <small>{game.detail}</small>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section
        aria-labelledby="recruiting-updates-title"
        className="dashboard-panel recruiting-panel"
      >
        <header className="dashboard-panel__heading">
          <div>
            <span className="section-kicker">Recruiting updates</span>
            <h2 id="recruiting-updates-title">Board movement</h2>
          </div>
          <span className="notification-badge notification-badge--warning">
            {dashboard === undefined ? 3 : "LIVE"}
          </span>
        </header>
        <ol className="update-feed">
          {dashboard === undefined ? (
            <>
              <li>
                <time>10:42 AM</time>
                <div>
                  <strong>
                    Malik Townsend moved North Harbor to his top three.
                  </strong>
                  <p>Guard · 4-star preview · visit group decision required.</p>
                </div>
              </li>
              <li>
                <time>Yesterday</time>
                <div>
                  <strong>Jace Holloway’s evaluation range narrowed.</strong>
                  <p>Rim protection 76–84 · evaluator confidence now medium.</p>
                </div>
              </li>
              <li>
                <time>Fri</time>
                <div>
                  <strong>Port Mason increased attention on Eli Mercer.</strong>
                  <p>North Harbor remains first; no response is required.</p>
                </div>
              </li>
            </>
          ) : (
            <li>
              <time>Today</time>
              <div>
                <strong>{programShortName} recruiting board is ready.</strong>
                <p>
                  Open the board for current prospects, staff ranges, attention,
                  and scheduled visits.
                </p>
              </div>
            </li>
          )}
        </ol>
        <button
          className={`button ${
            dashboard === undefined ? "button--disabled" : "button--secondary"
          }`}
          disabled={dashboard === undefined}
          onClick={() =>
            dispatch({
              type: "navigate",
              route: "recruiting"
            })
          }
          type="button"
        >
          {dashboard === undefined
            ? "Open recruiting · preview"
            : "Open recruiting"}
        </button>
      </section>

      <section
        aria-labelledby="news-feed-title"
        className="dashboard-panel news-panel"
      >
        <header className="dashboard-panel__heading">
          <div>
            <span className="section-kicker">
              {dashboard === undefined ? "Full news feed" : "League wire"}
            </span>
            <h2 id="news-feed-title">
              {dashboard === undefined
                ? "Around the association"
                : "Around the association"}
            </h2>
          </div>
          <StatusFlag tone="info">
            {dashboard === undefined
              ? "6 unread"
              : `${authoritativeNews.length} signals`}
          </StatusFlag>
        </header>
        <ol className="news-feed">
          {dashboard === undefined ? (
            <>
              <li>
                <time>12:05 PM</time>
                <div>
                  <strong>Redwood State retakes the national top spot.</strong>
                  <p>Three road wins moved the Timberline leaders to 19–2.</p>
                </div>
              </li>
              <li>
                <time>9:18 AM</time>
                <div>
                  <strong>Lakehurst leans on its veteran frontcourt.</strong>
                  <p>
                    Tuesday’s opponent has won six of seven behind paint
                    control.
                  </p>
                </div>
              </li>
              <li>
                <time>Yesterday</time>
                <div>
                  <strong>
                    Atlantic Foundry race tightens behind North Harbor.
                  </strong>
                  <p>Port Mason and Fox Valley are separated by one game.</p>
                </div>
              </li>
              <li>
                <time>Sat</time>
                <div>
                  <strong>Marcus Cole reaches 500 career assists.</strong>
                  <p>
                    The senior guard is the fourth Mariner to reach the mark.
                  </p>
                </div>
              </li>
            </>
          ) : (
            authoritativeNews.map((item) => (
              <li key={item.label}>
                <time>{item.label}</time>
                <div>
                  <strong>{item.title}</strong>
                  <p>{item.detail}</p>
                </div>
              </li>
            ))
          )}
        </ol>
      </section>

      <section
        aria-labelledby="rankings-watch-title"
        className="dashboard-panel rankings-panel"
      >
        <header className="dashboard-panel__heading">
          <div>
            <span className="section-kicker">Rankings watch</span>
            <h2 id="rankings-watch-title">National movement</h2>
          </div>
          <button
            className="text-button"
            onClick={() => dispatch({ type: "navigate", route: "rankings" })}
            type="button"
          >
            {dashboard === undefined ? "Rankings preview" : "Open rankings"}
          </button>
        </header>
        <ol className="ranking-list">
          {dashboard === undefined ? (
            <>
              <li>
                <b>01</b>
                <span>Redwood State</span>
                <strong>19–2</strong>
                <small>+1</small>
              </li>
              <li>
                <b>02</b>
                <span>Coastal Commonwealth</span>
                <strong>18–2</strong>
                <small>−1</small>
              </li>
              <li className="is-team">
                <b>12</b>
                <span>North Harbor</span>
                <strong>17–4</strong>
                <small>+3</small>
              </li>
              <li>
                <b>18</b>
                <span>Lakehurst Tech</span>
                <strong>15–5</strong>
                <small>+2</small>
              </li>
            </>
          ) : (
            <li className="is-team is-user-affiliated">
              <b>{dashboard.rank === undefined ? "—" : dashboard.rank}</b>
              <span>{programShortName}</span>
              <strong>{record}</strong>
              <small>{seasonPhaseLabel(dashboard.summary.phase)}</small>
            </li>
          )}
        </ol>
      </section>

      <section
        aria-labelledby="top-performers-title"
        className="dashboard-panel performers-panel"
      >
        <header className="dashboard-panel__heading">
          <div>
            <span className="section-kicker">
              {dashboard === undefined ? "Top performers" : "Season snapshot"}
            </span>
            <h2 id="top-performers-title">
              {dashboard === undefined ? "This week" : programShortName}
            </h2>
          </div>
          <span className="fixture-count">
            {dashboard === undefined
              ? "2–0 · +15 point differential"
              : `${record} · day ${dashboard.summary.day}`}
          </span>
        </header>
        <div className="performer-strip">
          {dashboard === undefined ? (
            <>
              <article>
                <PlayerIdentity
                  badge="03"
                  classYear="Senior"
                  identityKey="marcus-cole"
                  name="Marcus Cole"
                  position="PG"
                  status="18.5 PTS · 8.0 AST · 54% FG"
                  variant="card"
                />
              </article>
              <article>
                <PlayerIdentity
                  badge="01"
                  classYear="Junior"
                  identityKey="andres-reyes"
                  name="Andrés Reyes"
                  position="G"
                  status="15.0 PTS · +19 on/off"
                  variant="card"
                />
              </article>
              <article>
                <PlayerIdentity
                  badge="24"
                  classYear="Sophomore"
                  identityKey="jalen-okafor"
                  name="Jalen Okafor"
                  position="C"
                  status="11.5 REB · 4 BLK · 72% rim"
                  variant="card"
                />
              </article>
            </>
          ) : (
            <>
              <article>
                <ProgramMark
                  className="performer-program-mark"
                  decorative
                  displayName={programMarkName}
                  programId={dashboard.program.id}
                />
                <div>
                  <strong>{programShortName}</strong>
                  <small>{dashboard.program.conferenceName}</small>
                </div>
                <b>{record}</b>
                <span>Current record</span>
              </article>
              <article>
                <span className="profile-number">DAY</span>
                <div>
                  <strong>{seasonPhaseLabel(dashboard.summary.phase)}</strong>
                  <small>{dashboard.summary.seasonYear} season</small>
                </div>
                <b>{dashboard.summary.day}</b>
                <span>Calendar position</span>
              </article>
              <article>
                <span className="profile-number">NXT</span>
                <div>
                  <strong>
                    {nextGame?.opponentName ?? "No game scheduled"}
                  </strong>
                  <small>{nextGame?.venue ?? "Calendar clear"}</small>
                </div>
                <b>{nextGame === undefined ? "—" : `D${nextGame.day}`}</b>
                <span>Next safe event</span>
              </article>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

const moraleByPlayer = [88, 72, 84, 91, 79, 76, 68, 81, 64, 73] as const;
const chemistryByPlayer = [92, 86, 88, 82, 79, 74, 68, 77, 61, 66] as const;
const nilByPlayer = [620, 410, 480, 350, 300, 90, 55, 140, 75, 60] as const;

interface TeamRosterRow {
  player: PlayerPreview;
  minutes: number;
}

interface MinuteChange {
  message: string;
  targetId: string;
  redistributedIds: ReadonlyArray<string>;
}

export interface AuthoritativeRotationDraft {
  assignments: RotationAssignmentInput[];
  key: string;
  minutes: Record<string, number>;
}

const starterPositionOrder = [
  "pointGuard",
  "shootingGuard",
  "smallForward",
  "powerForward",
  "center"
] as const;

export function myTeamRotationDraftKey(
  programRoster: ProgramRosterView
): string {
  return `${programRoster.program.id}:${programRoster.basketballRevision}`;
}

export function myTeamDepthPriority(index: number): number {
  return index + 1;
}

export function rosterKeyboardTargetIndex(
  currentIndex: number,
  rosterLength: number,
  key: "ArrowDown" | "ArrowUp" | "End" | "Home"
): number {
  if (rosterLength <= 0) return -1;
  if (key === "Home") return 0;
  if (key === "End") return rosterLength - 1;
  return key === "ArrowDown"
    ? (currentIndex + 1) % rosterLength
    : (currentIndex - 1 + rosterLength) % rosterLength;
}

export function currentMyTeamRotationDraft(
  draft: AuthoritativeRotationDraft | undefined,
  programRoster: ProgramRosterView | undefined
): AuthoritativeRotationDraft | undefined {
  return draft !== undefined &&
    programRoster !== undefined &&
    draft.key === myTeamRotationDraftKey(programRoster)
    ? draft
    : undefined;
}

export function deriveAuthoritativeStarterIds(
  programRoster: ProgramRosterView
): ReadonlyArray<string> {
  const rosterOrder = new Map(
    programRoster.players.map((player, index) => [player.id, index])
  );
  const assignments = new Map(
    programRoster.assignments.map((assignment) => [
      assignment.playerId,
      assignment
    ])
  );
  const canPlay = new Set(
    programRoster.players
      .filter(
        (player) =>
          player.canCompete &&
          player.eligibility === "eligible" &&
          player.availability !== "out"
      )
      .map((player) => player.id)
  );
  const chosen = new Set<string>();

  for (const position of starterPositionOrder) {
    const candidate = programRoster.assignments
      .filter(
        (assignment) =>
          canPlay.has(assignment.playerId) && !chosen.has(assignment.playerId)
      )
      .map((assignment) => ({
        id: assignment.playerId,
        minutes:
          assignment.positionMinutes.find((item) => item.position === position)
            ?.minutes ?? 0
      }))
      .filter(({ minutes }) => minutes > 0)
      .sort(
        (left, right) =>
          right.minutes - left.minutes ||
          (rosterOrder.get(left.id) ?? Number.MAX_SAFE_INTEGER) -
            (rosterOrder.get(right.id) ?? Number.MAX_SAFE_INTEGER)
      )[0];
    if (candidate !== undefined) {
      chosen.add(candidate.id);
    }
  }

  for (const player of programRoster.players) {
    if (chosen.size >= 5) {
      break;
    }
    if (
      canPlay.has(player.id) &&
      !chosen.has(player.id) &&
      (assignments.get(player.id)?.totalMinutes ?? 0) > 0
    ) {
      chosen.add(player.id);
    }
  }

  for (const player of programRoster.players) {
    if (chosen.size >= 5) {
      break;
    }
    if (canPlay.has(player.id) && !chosen.has(player.id)) {
      chosen.add(player.id);
    }
  }

  return [...chosen];
}

function moraleLabel(score: number): string {
  return score >= 85 ? "High" : score >= 72 ? "Good" : "Watch";
}

export function MyTeamView({
  state,
  dispatch,
  authoritativeRoster
}: ViewProps & {
  authoritativeRoster?: ProgramRosterView;
  onSaveRotation?: (assignments: RotationAssignmentInput[]) => Promise<void>;
}): React.JSX.Element {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [rosterFilter, setRosterFilter] = useState<
    "all" | "guards" | "wings" | "bigs" | "available" | "review"
  >("all");
  const [rosterSort, setRosterSort] = useState<
    "depth" | "name" | "overall" | "minutes"
  >("depth");
  const lastDrawerTriggerRef = useRef<HTMLButtonElement | null>(null);
  const rosterButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const authoritativeMinutes = Object.fromEntries(
    authoritativeRoster?.players.map((player) => {
      const assignment = authoritativeRoster.assignments.find(
        (item) => item.playerId === player.id
      );
      return [player.id, assignment?.totalMinutes ?? 0];
    }) ?? []
  );
  const teamRoster: PlayerPreview[] =
    authoritativeRoster?.players.map((player) => {
      const availability =
        !player.canCompete || player.availability === "out"
          ? "ineligible"
          : player.availability === "limited"
            ? "limited"
            : "eligible";
      const assignment = authoritativeRoster.assignments.find(
        (item) => item.playerId === player.id
      );
      return {
        id: player.id,
        number: player.jerseyNumber,
        name: `${player.firstName} ${player.lastName}`,
        position: positionLabel(player.primaryPosition),
        classYear: classYearLabel(player.classYear),
        height: `${Math.floor(player.heightInches / 12)}′${player.heightInches % 12}″`,
        hometown: "",
        overall: player.overall,
        archetype: "",
        role:
          availability === "ineligible"
            ? "Unavailable"
            : (assignment?.totalMinutes ?? 0) > 0
              ? "Rotation"
              : "Depth",
        availability,
        availabilityLabel: rosterAvailabilityLabel(player),
        maxMinutes:
          availability === "limited"
            ? (authoritativeMinutes[player.id] ?? 0)
            : availability === "ineligible"
              ? 0
              : 40,
        skills: [["Overall", player.overall]],
        tendencies: []
      };
    }) ?? roster;
  const teamMinutes: Record<string, number> =
    authoritativeRoster === undefined
      ? Object.fromEntries(
          teamRoster.map((player) => [
            player.id,
            Number(state.rotationMinutes[player.id] ?? 0)
          ])
        )
      : authoritativeMinutes;
  const availableCount = teamRoster.filter(
    (player) => player.availability === "eligible"
  ).length;
  const reviewCount = teamRoster.length - availableCount;
  const selectedPlayer =
    teamRoster.find((player) => player.id === state.selectedPlayerId) ??
    teamRoster[0]!;
  const selectedIndex = teamRoster.findIndex(
    (player) => player.id === selectedPlayer.id
  );
  const selectedAuthoritativePlayer = authoritativeRoster?.players.find(
    (player) => player.id === selectedPlayer.id
  );
  const rosterRows: TeamRosterRow[] = teamRoster.map((player) => ({
    player,
    minutes: teamMinutes[player.id] ?? 0
  }));
  const stableStarterIds = new Set(
    authoritativeRoster === undefined
      ? teamRoster
          .filter((player) => player.availability !== "ineligible")
          .slice(0, 5)
          .map((player) => player.id)
      : deriveAuthoritativeStarterIds(authoritativeRoster)
  );
  const stableBaselineMinutes =
    authoritativeRoster === undefined
      ? Object.fromEntries(
          teamRoster.map((player) => [
            player.id,
            Number(initialRotationMinutes[player.id] ?? 0)
          ])
        )
      : authoritativeMinutes;
  const startingFive = rosterRows.filter(({ player }) =>
    stableStarterIds.has(player.id)
  );
  const stableBackupIds = new Set(
    authoritativeRoster === undefined
      ? teamRoster
          .filter(
            (player) =>
              player.availability !== "ineligible" &&
              !stableStarterIds.has(player.id) &&
              (stableBaselineMinutes[player.id] ?? 0) === 0
          )
          .map((player) => player.id)
      : teamRoster
          .filter(
            (player) =>
              player.availability !== "ineligible" &&
              !stableStarterIds.has(player.id) &&
              (stableBaselineMinutes[player.id] ?? 0) === 0
          )
          .map((player) => player.id)
  );
  const rosterLedgerRows = rosterRows
    .map((row) => ({
      ...row,
      depthRole:
        row.player.availability === "ineligible"
          ? "Unavailable"
          : stableStarterIds.has(row.player.id)
            ? "Starter"
            : stableBackupIds.has(row.player.id)
              ? "Depth"
              : "Rotation"
    }))
    .filter(({ player }) => {
      if (rosterFilter === "all") return true;
      if (rosterFilter === "available") {
        return player.availability === "eligible";
      }
      if (rosterFilter === "review") {
        return player.availability !== "eligible";
      }
      if (rosterFilter === "guards") {
        return player.position === "PG" || player.position === "SG";
      }
      if (rosterFilter === "wings") {
        return player.position === "SG" || player.position === "SF";
      }
      return player.position === "PF" || player.position === "C";
    })
    .toSorted((left, right) => {
      if (rosterSort === "name") {
        return left.player.name.localeCompare(right.player.name);
      }
      if (rosterSort === "overall") {
        return right.player.overall - left.player.overall;
      }
      if (rosterSort === "minutes") {
        return right.minutes - left.minutes;
      }
      return (
        myTeamDepthPriority(
          teamRoster.findIndex((player) => player.id === left.player.id)
        ) -
        myTeamDepthPriority(
          teamRoster.findIndex((player) => player.id === right.player.id)
        )
      );
    });
  const totalMinutes = rosterRows.reduce(
    (total, player) => total + player.minutes,
    0
  );
  const starterMinutes = startingFive.reduce(
    (total, player) => total + player.minutes,
    0
  );
  function openPlayerDrawer(
    playerId: string,
    trigger: HTMLButtonElement
  ): void {
    lastDrawerTriggerRef.current = trigger;
    dispatch({ type: "select-player", playerId });
    setDrawerOpen(true);
  }

  function closePlayerDrawer(): void {
    setDrawerOpen(false);
  }

  function handleRosterIdentityKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    playerId: string
  ): void {
    if (
      event.key !== "ArrowDown" &&
      event.key !== "ArrowUp" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    event.preventDefault();
    const visiblePlayers = rosterLedgerRows.map(({ player }) => player);
    const currentIndex = visiblePlayers.findIndex(
      (player) => player.id === playerId
    );
    const targetIndex = rosterKeyboardTargetIndex(
      currentIndex,
      visiblePlayers.length,
      event.key
    );
    const target = visiblePlayers[targetIndex];
    if (target === undefined) return;
    dispatch({ type: "select-player", playerId: target.id });
    rosterButtonRefs.current.get(target.id)?.focus();
  }

  return (
    <>
      <div
        className={`my-team-layout team-command-layout${
          drawerOpen ? "" : " is-drawer-closed"
        }`}
        data-my-team-view
      >
        <section aria-label="Roster overview" className="team-command-center">
          <p className="sr-only" id="roster-identity-keyboard-help">
            Use Up and Down Arrow to move between players, Home for the first
            player, End for the last player, and Enter to open the selected
            player.
          </p>

          <header className="roster-ledger-header">
            <div>
              <span className="section-kicker">Active roster</span>
              <h2 id="roster-ledger-title">Personnel ledger</h2>
              <p>
                Compare role, availability, rating, and saved workload. Open a
                player for the complete dossier.
              </p>
            </div>
            <dl className="roster-ledger-summary">
              <div>
                <dt>Players</dt>
                <dd>{teamRoster.length}</dd>
              </div>
              <div>
                <dt>Available</dt>
                <dd>{availableCount}</dd>
              </div>
              <div>
                <dt>Status review</dt>
                <dd>{reviewCount}</dd>
              </div>
              <div>
                <dt>Minutes</dt>
                <dd>{totalMinutes}/200</dd>
              </div>
            </dl>
          </header>

          <div className="roster-ledger-toolbar">
            <div
              aria-label="Filter roster"
              className="roster-filter"
              role="group"
            >
              {(
                [
                  ["all", "All"],
                  ["guards", "Guards"],
                  ["wings", "Wings"],
                  ["bigs", "Bigs"],
                  ["available", "Available"],
                  ["review", "Status review"]
                ] as const
              ).map(([value, label]) => (
                <button
                  aria-pressed={rosterFilter === value}
                  className={rosterFilter === value ? "is-active" : undefined}
                  key={value}
                  onClick={() => setRosterFilter(value)}
                  type="button"
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="roster-sort">
              <span>Sort</span>
              <select
                onChange={(event) =>
                  setRosterSort(event.currentTarget.value as typeof rosterSort)
                }
                value={rosterSort}
              >
                <option value="depth">Depth order</option>
                <option value="name">Player name</option>
                <option value="overall">Overall</option>
                <option value="minutes">Minutes</option>
              </select>
            </label>
          </div>

          <div className="roster-ledger-scroll">
            <table
              aria-labelledby="roster-ledger-title"
              className="roster-ledger-table"
            >
              <caption className="sr-only">
                Quartz Falls roster with depth role, availability, ratings, and
                saved rotation minutes
              </caption>
              <thead>
                <tr>
                  <th scope="col">Player</th>
                  <th scope="col">Pos</th>
                  <th scope="col">Class</th>
                  <th scope="col">Depth role</th>
                  <th scope="col">Availability</th>
                  <th scope="col">OVR</th>
                  <th scope="col">Minutes</th>
                </tr>
              </thead>
              <tbody>
                {rosterLedgerRows.map(({ depthRole, minutes, player }) => {
                  const selected = player.id === selectedPlayer.id;
                  return (
                    <tr
                      className={selected ? "is-selected" : undefined}
                      key={player.id}
                    >
                      <th scope="row">
                        <button
                          aria-controls="player-detail-drawer"
                          aria-current={selected ? "true" : undefined}
                          aria-describedby="roster-identity-keyboard-help"
                          aria-expanded={drawerOpen && selected}
                          className="roster-player-button"
                          onClick={(event) =>
                            openPlayerDrawer(player.id, event.currentTarget)
                          }
                          onKeyDown={(event) =>
                            handleRosterIdentityKeyDown(event, player.id)
                          }
                          ref={(element) => {
                            if (element === null) {
                              rosterButtonRefs.current.delete(player.id);
                            } else {
                              rosterButtonRefs.current.set(player.id, element);
                            }
                          }}
                          type="button"
                        >
                          <PlayerIdentity
                            appearance={player.appearance}
                            badge={player.number}
                            identityKey={player.id}
                            name={player.name}
                            variant="row"
                          />
                        </button>
                      </th>
                      <td>{player.position}</td>
                      <td>{player.classYear}</td>
                      <td>
                        <span
                          className={`depth-role depth-role--${depthRole.toLowerCase()}`}
                        >
                          {depthRole}
                        </span>
                      </td>
                      <td>{player.availabilityLabel}</td>
                      <td>
                        <RatingBadge value={player.overall} />
                      </td>
                      <td>
                        <span
                          aria-label={`${player.name}, ${minutes} assigned minutes`}
                          className="rotation-minute-read"
                        >
                          <strong>{minutes}</strong>
                          <small>min</small>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <footer className="team-command-actions team-command-actions--roster">
            <div className="team-command-actions__impact">
              <span className="section-kicker">Rotation snapshot</span>
              <strong>
                {totalMinutes}/200 assigned · {starterMinutes} starter minutes
              </strong>
              <small>
                This roster is read-only. Use Rotation to change starters,
                substitution windows, or minutes.
              </small>
            </div>
            <button
              className="button button--secondary"
              onClick={() => dispatch({ type: "navigate", route: "rotation" })}
              type="button"
            >
              Open Rotation editor
            </button>
          </footer>
        </section>

        {drawerOpen && (
          <PlayerDossierOverlay
            dialogId="player-detail-drawer"
            identity={{
              appearance: selectedPlayer.appearance,
              badge: selectedPlayer.number,
              classYear: selectedPlayer.classYear,
              identityKey: selectedPlayer.id,
              name: selectedPlayer.name,
              overall: selectedPlayer.overall,
              position: selectedPlayer.position,
              status: selectedPlayer.availabilityLabel
            }}
            onClose={closePlayerDrawer}
            returnFocusTo={lastDrawerTriggerRef.current}
          >
            {selectedAuthoritativePlayer === undefined ? (
              <>
                <dl className="drawer-summary">
                  <div>
                    <dt>Role</dt>
                    <dd>{selectedPlayer.role}</dd>
                  </div>
                  <div>
                    <dt>Morale</dt>
                    <dd>
                      {moraleLabel(moraleByPlayer[selectedIndex] ?? 70)} ·{" "}
                      {moraleByPlayer[selectedIndex] ?? 70}
                    </dd>
                  </div>
                  <div>
                    <dt>Chemistry</dt>
                    <dd>{chemistryByPlayer[selectedIndex] ?? 70} / 100</dd>
                  </div>
                  <div>
                    <dt>NIL estimate</dt>
                    <dd>${nilByPlayer[selectedIndex] ?? 0}K</dd>
                  </div>
                </dl>
                <section
                  aria-label="Player archetype"
                  className="drawer-development"
                >
                  <strong>{selectedPlayer.archetype}</strong>
                </section>
              </>
            ) : (
              <>
                <dl className="drawer-summary">
                  <div>
                    <dt>Depth role</dt>
                    <dd>{selectedPlayer.role}</dd>
                  </div>
                  <div>
                    <dt>Assigned</dt>
                    <dd>{teamMinutes[selectedPlayer.id] ?? 0} minutes</dd>
                  </div>
                  <div>
                    <dt>Size</dt>
                    <dd>
                      {selectedPlayer.height} ·{" "}
                      {selectedAuthoritativePlayer.weightPounds} lb
                    </dd>
                  </div>
                  <div>
                    <dt>Availability</dt>
                    <dd>
                      {rosterAvailabilityValueLabel(
                        selectedAuthoritativePlayer.availability
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>Eligibility</dt>
                    <dd>
                      {rosterEligibilityValueLabel(
                        selectedAuthoritativePlayer.eligibility
                      )}
                    </dd>
                  </div>
                </dl>
                <section
                  aria-label="Game-night player status"
                  className={`player-drawer__status ${
                    selectedAuthoritativePlayer.canCompete
                      ? "is-cleared"
                      : "is-blocked"
                  }`}
                >
                  <span>Game-night status</span>
                  <strong>
                    {selectedAuthoritativePlayer.canCompete
                      ? "Can compete"
                      : "Cannot compete"}
                  </strong>
                  <small>
                    {rosterAvailabilityLabel(selectedAuthoritativePlayer)}
                  </small>
                </section>
                <section
                  aria-label="Eligible positions"
                  className="drawer-development"
                >
                  <span>Eligible positions</span>
                  <strong>
                    {[
                      selectedAuthoritativePlayer.primaryPosition,
                      ...selectedAuthoritativePlayer.secondaryPositions
                    ]
                      .map(positionLabel)
                      .join(" · ")}
                  </strong>
                </section>
              </>
            )}
          </PlayerDossierOverlay>
        )}
      </div>
    </>
  );
}

const informationalRouteDetails: Partial<
  Record<
    RouteId,
    {
      available: string;
      contract: string;
      related: ReadonlyArray<readonly [string, RouteId]>;
      unavailable: string;
    }
  >
> = {
  "game-plan": {
    available:
      "Game Plan uses your roster, saved rotation, next opponent, scouting report, and current strategy.",
    unavailable: "The saved plan for this matchup is not available yet.",
    contract:
      "Open a saved dynasty with a current matchup, then retry the game-plan load.",
    related: [
      ["Open roster & minutes", "my-team"],
      ["Open schedule", "schedule"]
    ]
  },
  schemes: {
    available:
      "Playbook shows your installed offense and defense, system choices, player fit, and roster context.",
    unavailable: "The saved playbook and roster context are not available yet.",
    contract:
      "Open a saved dynasty with an appointed program, then retry the playbook load.",
    related: [["Open roster & minutes", "my-team"]]
  },
  staff: {
    available:
      "Staff shows coach identities, abilities, reputation, contracts, job security, expectations, offers, and available staffing decisions.",
    unavailable: "The staff directory and its available actions did not load.",
    contract:
      "Open a saved dynasty with an active appointment, then retry the staff load.",
    related: [["Open program overview", "program-overview"]]
  },
  facilities: {
    available:
      "Facilities shows each building's category, level, condition, capacity, operating cost, active projects, and available project decisions.",
    unavailable: "Facility projects and department finances did not load.",
    contract:
      "Open a saved dynasty with an active appointment, then retry the facilities load.",
    related: [
      ["Open program overview", "program-overview"],
      ["Open finances", "finances-boosters"]
    ]
  },
  statistics: {
    available:
      "Statistics shows saved player and team production, rates, lineup context, and single-game analysis.",
    unavailable: "The league table or selected season statistics did not load.",
    contract:
      "Open a saved dynasty, choose a season, then retry the statistics load.",
    related: [
      ["Open scores", "scores"],
      ["Open standings", "standings"]
    ]
  },
  leaderboards: {
    available:
      "The record book shows qualified season leaders beside current standings and polls.",
    unavailable: "The league table or season leaders did not load.",
    contract:
      "Open a saved dynasty with season statistics, then retry the record book.",
    related: [
      ["Open rankings", "rankings"],
      ["Open standings", "standings"]
    ]
  }
};

export function InformationalRouteView({
  dispatch,
  program,
  route,
  summary
}: {
  dispatch?: Dispatch<PreviewAction> | undefined;
  program?: ProgramView | undefined;
  route: RouteId;
  summary?: DynastySummary | undefined;
}): React.JSX.Element {
  const copy = routeCopy[route];
  const detail = informationalRouteDetails[route] ?? {
    available: "Your current season and appointed program are still available.",
    unavailable: "The saved information for this workspace did not load.",
    contract: "Load or create a dynasty, then retry this workspace.",
    related: [] as ReadonlyArray<readonly [string, RouteId]>
  };

  return (
    <section
      aria-labelledby="informational-route-title"
      className="informational-route"
    >
      <header className="informational-route__header">
        <div>
          <span className="section-kicker">Workspace paused</span>
          <h2 id="informational-route-title">{copy.title}</h2>
        </div>
        <StatusFlag tone="neutral">Saved data unavailable</StatusFlag>
        <p>
          This workspace is temporarily read-only because its saved data did not
          load. Unsaved sample values are not shown here.
        </p>
      </header>
      <dl className="informational-season-state">
        <div>
          <dt>Current season</dt>
          <dd>{summary?.seasonYear ?? "No save loaded"}</dd>
        </div>
        <div>
          <dt>Phase</dt>
          <dd>
            {summary === undefined
              ? "No save loaded"
              : seasonPhaseLabel(summary.phase)}
          </dd>
        </div>
        <div>
          <dt>Day</dt>
          <dd>{summary?.day ?? "—"}</dd>
        </div>
        <div>
          <dt>Save status</dt>
          <dd>{summary === undefined ? "—" : "Current"}</dd>
        </div>
        <div>
          <dt>Program</dt>
          <dd>{program?.shortName ?? "—"}</dd>
        </div>
        <div>
          <dt>Year-two state</dt>
          <dd>
            {summary?.phase === "seasonArchive"
              ? `Ready to start ${summary.seasonYear + 1}`
              : "Current season in progress"}
          </dd>
        </div>
      </dl>
      <div className="informational-route__grid">
        <article>
          <span className="section-kicker">Available now</span>
          <h3>What this page can show</h3>
          <p>{detail.available}</p>
        </article>
        <article>
          <span className="section-kicker">Unavailable now</span>
          <h3>Why the workspace is paused</h3>
          <p>{detail.unavailable}</p>
        </article>
        <article>
          <span className="section-kicker">Next step</span>
          <h3>How to restore this page</h3>
          <p>{detail.contract}</p>
        </article>
      </div>
      {dispatch !== undefined && detail.related.length > 0 && (
        <footer className="informational-route__actions">
          {detail.related.map(([label, destination]) => (
            <button
              key={destination}
              onClick={() => dispatch({ type: "navigate", route: destination })}
              type="button"
            >
              {label}
            </button>
          ))}
        </footer>
      )}
    </section>
  );
}

export function PreviewPlaceholderView({
  route
}: {
  route: RouteId;
}): React.JSX.Element {
  return <InformationalRouteView route={route} />;
}

export function InboxNewsView({
  dashboard,
  dispatch,
  league,
  onOpenResult,
  roster: programRoster
}: {
  dashboard?: WeekDashboard | undefined;
  dispatch: Dispatch<PreviewAction>;
  league?: LeagueSnapshotView | undefined;
  onOpenResult?: ((gameId: string) => void) | undefined;
  roster?: ProgramRosterView | undefined;
}): React.JSX.Element {
  const nextGame = dashboard?.nextGame;
  const recentGame = dashboard?.recentGames[0];
  const assignedPlayers = programRoster?.assignments.length ?? 0;
  const feed: Array<{
    detail: string;
    index: string;
    kicker: string;
    onActivate?: (() => void) | undefined;
    route: RouteId;
    state: string;
    title: string;
  }> = [
    {
      index: "01",
      kicker: "Calendar",
      state:
        dashboard?.advanceBlockedByGameId === nextGame?.gameId
          ? "Decision due"
          : "Calendar clear",
      title:
        nextGame === undefined
          ? "No scheduled game is currently blocking advance."
          : `${nextGame.venue === "home" ? "Host" : "Visit"} ${nextGame.opponentName} on day ${nextGame.day}.`,
      detail:
        dashboard?.advanceBlockedByGameId === nextGame?.gameId
          ? "Game ready · choose an experience mode before the season can continue."
          : "Your schedule is clear to advance.",
      route:
        nextGame === undefined ? ("schedule" as const) : ("live-game" as const)
    },
    {
      index: "02",
      kicker: "Rotation",
      state:
        programRoster === undefined
          ? "Preview only"
          : assignedPlayers === 0
            ? "Review needed"
            : "Saved",
      title:
        programRoster === undefined
          ? "Rotation preview is available."
          : `${assignedPlayers} players have saved minute assignments.`,
      detail:
        programRoster === undefined
          ? "Open the team workspace to review the local demo allocation."
          : "Rotation saved · future changes autosave together.",
      route: "rotation" as const
    },
    {
      index: "03",
      kicker: "League",
      state: league === undefined ? "Preview only" : "Updated",
      title:
        league === undefined
          ? "Rankings preview is available."
          : `League standings are current through day ${league.asOfDay}.`,
      detail:
        dashboard?.rank === undefined
          ? "Open the four-poll comparison and conference table."
          : `${dashboard.program.shortName} is ranked #${dashboard.rank}.`,
      route: "rankings" as const
    },
    {
      index: "04",
      kicker: "Latest final",
      state: recentGame === undefined ? "Awaiting final" : "Final",
      title:
        recentGame === undefined
          ? "No completed game is available yet."
          : `${formatDashboardResult(recentGame)} vs ${recentGame.opponentName}.`,
      detail:
        recentGame === undefined
          ? "Scores will populate after the first official final is saved."
          : `Day ${recentGame.day} · box score and team statistics available.`,
      ...(recentGame === undefined || onOpenResult === undefined
        ? {}
        : { onActivate: () => onOpenResult(recentGame.gameId) }),
      route:
        recentGame === undefined ? ("schedule" as const) : ("scores" as const)
    }
  ];

  return (
    <div className="connected-overview connected-overview--inbox">
      <header className="league-memory-wire" data-league-memory>
        <span aria-hidden="true" className="league-memory-wire__icon">
          <NavigationIcon name="inbox-news" />
        </span>
        <div>
          <span className="section-kicker">Program inbox</span>
          <h2>Current updates</h2>
          <p>Each item opens the game or workspace it refers to.</p>
        </div>
        <dl>
          <div>
            <dt>Season</dt>
            <dd>{dashboard?.summary.seasonYear ?? "Demo"}</dd>
          </div>
          <div>
            <dt>As of day</dt>
            <dd>{league?.asOfDay ?? dashboard?.summary.day ?? "—"}</dd>
          </div>
          <div>
            <dt>Updates</dt>
            <dd>{feed.length}</dd>
          </div>
          <div>
            <dt>Latest result</dt>
            <dd>
              {recentGame === undefined
                ? "No final"
                : formatDashboardResult(recentGame)}
            </dd>
          </div>
        </dl>
      </header>
      <section
        aria-labelledby="operations-feed-title"
        className="dashboard-panel connected-overview__primary"
      >
        <header className="dashboard-panel__heading">
          <div>
            <span className="section-kicker">Today</span>
            <h2 id="operations-feed-title">Inbox</h2>
          </div>
          <StatusFlag tone="neutral">{feed.length} current items</StatusFlag>
        </header>
        <ol className="connected-feed">
          {feed.map((item) => (
            <li key={item.kicker}>
              <button
                data-dispatch-state={item.state}
                onClick={() => {
                  if (item.onActivate !== undefined) {
                    item.onActivate();
                    return;
                  }
                  dispatch({ type: "navigate", route: item.route });
                }}
                type="button"
              >
                <span className="connected-feed__index">{item.index}</span>
                <span className="connected-feed__copy">
                  <span className="section-kicker">{item.kicker}</span>
                  <strong>{item.title}</strong>
                  <small>{item.detail}</small>
                </span>
                <span className="connected-feed__state">{item.state}</span>
                <span aria-hidden="true" className="connected-feed__arrow">
                  →
                </span>
              </button>
            </li>
          ))}
        </ol>
      </section>
      <aside
        aria-labelledby="inbox-actions-title"
        className="dashboard-panel connected-overview__aside"
      >
        <header className="dashboard-panel__heading">
          <div>
            <span className="section-kicker">League shortcuts</span>
            <h2 id="inbox-actions-title">Around the league</h2>
          </div>
        </header>
        <div className="connected-action-list">
          <button
            onClick={() => dispatch({ type: "navigate", route: "scores" })}
            type="button"
          >
            Open completed scores
          </button>
          <button
            onClick={() => dispatch({ type: "navigate", route: "statistics" })}
            type="button"
          >
            Compare published statistics
          </button>
          <button
            onClick={() => dispatch({ type: "navigate", route: "history" })}
            type="button"
          >
            Open season record book
          </button>
        </div>
        <p className="connected-overview__note">
          League news remains separate from program tasks so game and roster
          decisions stay easy to scan.
        </p>
      </aside>
    </div>
  );
}

export function ProgramOverviewView({
  dashboard,
  dispatch,
  economy,
  league,
  operations,
  program,
  roster: programRoster
}: {
  dashboard?: WeekDashboard | undefined;
  dispatch: Dispatch<PreviewAction>;
  economy?: EconomyView | undefined;
  league?: LeagueSnapshotView | undefined;
  operations?: ProgramsOperationsProjection | undefined;
  program?: ProgramView | undefined;
  roster?: ProgramRosterView | undefined;
}): React.JSX.Element {
  const standing = league?.conferences
    .find((conference) => conference.conferenceId === program?.conferenceId)
    ?.entries.find((entry) => entry.programId === program?.id);
  const programName = program?.displayName ?? "North Harbor Mariners";
  const shortName = program?.shortName ?? "North Harbor";
  const jobSecurity =
    operations?.currentJobSecurity ??
    operations?.controlledContract?.baseline_job_security;
  const facilities = Object.values(
    operations?.controlledProgram.facilities ?? {}
  );
  const facilityRating =
    facilities.length === 0
      ? undefined
      : Math.round(
          facilities.reduce(
            (total, facility) => total + facility.condition,
            0
          ) /
            facilities.length /
            10
        );
  const weakestFacility = facilities.toSorted(
    (left, right) => left.condition - right.condition
  )[0];
  const reputation = operations?.controlledProgram.reputation;
  const primaryDecision =
    jobSecurity !== undefined && jobSecurity < 500
      ? {
          copy: "Job security needs attention. Review expectations and contract pressure before the next evaluation.",
          label: "Open staff & career",
          route: "staff" as const,
          title: "Stabilize the coaching office"
        }
      : weakestFacility !== undefined && weakestFacility.condition < 600
        ? {
            copy: `${weakestFacility.category.replaceAll("-", " ")} is the weakest part of the program infrastructure. Compare the next capital step.`,
            label: "Compare facilities",
            route: "facilities" as const,
            title: "Protect the program foundation"
          }
        : {
            copy:
              dashboard?.upcomingGames[0] === undefined
                ? "Use the record book to judge where the program is heading over multiple seasons."
                : `Day ${dashboard.upcomingGames[0].day} against ${dashboard.upcomingGames[0].opponentName} is the next game on the schedule.`,
            label:
              dashboard?.upcomingGames[0] === undefined
                ? "Open my program history"
                : "Review season path",
            route:
              dashboard?.upcomingGames[0] === undefined
                ? ("history" as const)
                : ("schedule" as const),
            title:
              dashboard?.upcomingGames[0] === undefined
                ? "Judge the long-term build"
                : "Prepare for what is next"
          };
  const availableCash =
    economy === undefined
      ? undefined
      : economy.cash.institutional + economy.cash.collective;
  const compactMoney = (cents: number): string =>
    new Intl.NumberFormat("en-US", {
      currency: "USD",
      maximumFractionDigits: 1,
      notation: "compact",
      style: "currency"
    }).format(cents / 100);

  return (
    <div className="program-overview">
      <section
        aria-labelledby="program-overview-title"
        className="program-overview__hero"
      >
        <header className="program-overview__identity">
          <ProgramMark
            className="program-overview__mark"
            displayName={programName}
            programId={program?.id}
          />
          <div>
            <span className="section-kicker">
              {program?.conferenceName ?? "Atlantic Frontier Conference"}
            </span>
            <h2 id="program-overview-title">{programName}</h2>
            <p>
              {program?.locationName ?? "North Harbor"} ·{" "}
              {program?.arenaName ?? "Harbor Pavilion"}
            </p>
          </div>
        </header>
        <dl className="program-overview__scoreboard">
          <div>
            <dt>Overall</dt>
            <dd>
              {dashboard === undefined
                ? "17–4"
                : `${dashboard.wins}–${dashboard.losses}`}
            </dd>
          </div>
          <div>
            <dt>Conference</dt>
            <dd>
              {dashboard === undefined
                ? "8–2"
                : `${dashboard.conferenceWins}–${dashboard.conferenceLosses}`}
            </dd>
          </div>
          <div>
            <dt>Seed</dt>
            <dd>{standing === undefined ? "—" : `#${standing.seed}`}</dd>
          </div>
          <div>
            <dt>Rank</dt>
            <dd>
              {dashboard?.rank === undefined ? "NR" : `#${dashboard.rank}`}
            </dd>
          </div>
        </dl>
      </section>

      <div className="program-overview__workbench">
        <section
          aria-labelledby="program-health-title"
          className="program-overview__health"
        >
          <header>
            <div>
              <span className="section-kicker">Current-season baseline</span>
              <h2 id="program-health-title">Program health</h2>
            </div>
            <button
              className="text-button"
              onClick={() => dispatch({ type: "navigate", route: "history" })}
              type="button"
            >
              My program history →
            </button>
          </header>
          <div className="program-overview__ratings">
            <RatingBar
              label="Job security"
              value={
                jobSecurity === undefined ? "—" : Math.round(jobSecurity / 10)
              }
            />
            <RatingBar
              label="Institution standing"
              value={
                reputation === undefined
                  ? "—"
                  : Math.round(reputation.institutional_reputation / 10)
              }
            />
            <RatingBar
              label="Donor confidence"
              value={
                reputation === undefined
                  ? "—"
                  : Math.round(reputation.donor_confidence / 10)
              }
            />
            <RatingBar
              label="Facility condition"
              value={facilityRating ?? "—"}
            />
          </div>
          <dl className="program-overview__facts">
            <div>
              <dt>Roster</dt>
              <dd>
                {programRoster?.players.length ?? program?.rosterCount ?? 15}
              </dd>
              <small>active players</small>
            </div>
            <div>
              <dt>Arena</dt>
              <dd>{program?.arenaCapacity?.toLocaleString() ?? "—"}</dd>
              <small>seat capacity</small>
            </div>
            <div>
              <dt>Available cash</dt>
              <dd>
                {availableCash === undefined
                  ? "—"
                  : compactMoney(availableCash)}
              </dd>
              <small>institution + collective</small>
            </div>
          </dl>
        </section>

        <aside
          aria-labelledby="program-priority-title"
          className="program-overview__priority"
        >
          <span className="section-kicker">Program priority</span>
          <h2 id="program-priority-title">{primaryDecision.title}</h2>
          <p>{primaryDecision.copy}</p>
          <button
            className="button button--primary"
            onClick={() =>
              dispatch({ type: "navigate", route: primaryDecision.route })
            }
            type="button"
          >
            {primaryDecision.label}
          </button>
        </aside>
      </div>

      <section
        aria-labelledby="program-actions-title"
        className="program-overview__routes"
      >
        <header>
          <div>
            <span className="section-kicker">{shortName} program desk</span>
            <h2 id="program-actions-title">Continue building</h2>
          </div>
        </header>
        <div>
          {(
            [
              ["Staff & career", "staff", "Ability, contract, expectations"],
              ["Retention", "nil-retention", "Risk, role, portal, draft"],
              ["Facilities", "facilities", "Condition and capital projects"],
              ["Finance", "finances-boosters", "Cash, commitments, boosters"],
              ["Schedule", "schedule", "Results and next opponents"]
            ] as const
          ).map(([label, route, detail]) => (
            <button
              key={route}
              onClick={() => dispatch({ type: "navigate", route })}
              type="button"
            >
              <strong>{label}</strong>
              <small>{detail}</small>
              <span aria-hidden="true">→</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

export function LegacyRecruitingPreview(): React.JSX.Element {
  const prospects = [
    ["01", "Malik Townsend", "PG", "4★", "92", "Top 3", "Visit decision"],
    ["02", "Jace Holloway", "C", "4★", "88", "High", "Scouting"],
    ["03", "Eli Mercer", "SF", "4★", "86", "Leader", "Monitor"],
    ["04", "Trey Nolan", "SG", "3★", "82", "Medium", "Contact"],
    ["05", "Calvin Redd", "PF", "3★", "80", "Medium", "Evaluation"]
  ] as const;
  return (
    <div className="recruiting-skeleton">
      <section
        aria-labelledby="recruiting-board-title"
        className="recruiting-board-preview"
      >
        <div className="recruiting-kpis" aria-label="Recruiting preview totals">
          <div>
            <span>Board</span>
            <strong>18</strong>
          </div>
          <div>
            <span>Open offers</span>
            <strong>4</strong>
          </div>
          <div>
            <span>Attention</span>
            <strong>72 / 100</strong>
          </div>
          <div>
            <span>Required</span>
            <strong>1</strong>
          </div>
        </div>
        <header className="dashboard-panel__heading">
          <div>
            <span className="section-kicker">Class of 2027 · preview</span>
            <h2 id="recruiting-board-title">Recruiting board</h2>
          </div>
          <div className="preview-search">
            <input
              aria-label="Search recruiting board preview"
              disabled
              placeholder="Search prospects…"
              type="search"
            />
            <button disabled type="button">
              Filters
            </button>
          </div>
        </header>
        <div className="table-scroll">
          <table className="data-table recruiting-table">
            <caption className="sr-only">
              Static recruiting board skeleton
            </caption>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Prospect</th>
                <th scope="col">Pos</th>
                <th scope="col">Grade</th>
                <th scope="col">Fit</th>
                <th scope="col">Interest</th>
                <th scope="col">Next step</th>
              </tr>
            </thead>
            <tbody>
              {prospects.map((prospect, index) => (
                <tr
                  className={index === 0 ? "is-selected" : undefined}
                  key={prospect[1]}
                >
                  {prospect.map((value, cellIndex) =>
                    cellIndex === 1 ? (
                      <th key={value} scope="row">
                        {value}
                        <small> Fictional preview</small>
                      </th>
                    ) : (
                      <td key={value}>{value}</td>
                    )
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <footer className="recruiting-pipeline">
          <div>
            <span>Class balance</span>
            <strong>2 guards · 2 wings · 1 big</strong>
          </div>
          <div>
            <span>Roster needs</span>
            <strong>Lead guard · rim protection</strong>
          </div>
          <div>
            <span>Pipeline</span>
            <strong>8 Northeast · 5 Great Lakes</strong>
          </div>
        </footer>
      </section>
      <aside
        aria-labelledby="prospect-inspector-title"
        className="prospect-inspector"
      >
        <header style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
          <h2 className="sr-only" id="prospect-inspector-title">
            Malik Townsend
          </h2>
          <PlayerIdentity
            appearance={{ skinTone: 5, hairStyle: 2, faceShape: 3 }}
            badge="PG"
            classYear="4-star"
            identityKey="legacy-prospect-malik-townsend"
            name="Malik Townsend"
            overall={92}
            position="PG"
            role="prospect"
            status="Richmond, VA"
            variant="hero"
          />
        </header>
        <section>
          <span>Scouting read</span>
          <strong>Dynamic primary creator</strong>
          <p>
            The evaluation range narrows as your staff completes more scouting.
          </p>
        </section>
        <dl className="prospect-facts">
          <div>
            <dt>North Harbor</dt>
            <dd>Top 3 · rising</dd>
          </div>
          <div>
            <dt>Commitment stability</dt>
            <dd>Open · medium</dd>
          </div>
          <div>
            <dt>Primary priorities</dt>
            <dd>Role · relationship · exposure</dd>
          </div>
          <div>
            <dt>Next decision</dt>
            <dd>Visit group required</dd>
          </div>
        </dl>
        <div className="prospect-actions">
          <button disabled type="button">
            Allocate attention
          </button>
          <button disabled type="button">
            Schedule visit
          </button>
          <button disabled type="button">
            Extend offer
          </button>
          <button disabled type="button">
            Review promise
          </button>
        </div>
        <p className="fixture-disclaimer">
          Recruiting actions become available after a dynasty is loaded.
        </p>
      </aside>
    </div>
  );
}

function ModeOption({
  checked,
  consequence,
  consequenceLabel,
  description,
  label,
  mode,
  onChange
}: {
  checked: boolean;
  consequence: string;
  consequenceLabel: string;
  description: string;
  label: string;
  mode: DynastyMode;
  onChange: (mode: DynastyMode) => void;
}): React.JSX.Element {
  return (
    <label className={`mode-option${checked ? " mode-option--selected" : ""}`}>
      <input
        aria-label={label}
        checked={checked}
        name="dynasty-mode"
        onChange={() => onChange(mode)}
        type="radio"
        value={mode}
      />
      <span className="mode-option__identity">
        <span aria-hidden="true" className="mode-option__credential">
          {mode === "coach" ? "HC" : "AD"}
        </span>
        <span>
          <strong>{label}</strong>
          <small>{description}</small>
        </span>
      </span>
      <span className="mode-option__consequence">
        <small>{consequenceLabel}</small>
        <strong>{consequence}</strong>
      </span>
    </label>
  );
}

export function NewDynastyView({
  state,
  dispatch,
  runtime,
  onCreate
}: ViewProps & {
  runtime?: DynastyRuntimeState;
  onCreate?: () => Promise<void>;
}): React.JSX.Element {
  const seedError = validateSeed(state.seedDraft);
  const setupNoticeIsError =
    state.setupNotice !== undefined && seedError !== undefined;
  return (
    <div className="setup-layout">
      <ol aria-label="Dynasty setup progress" className="first-run-progress">
        <li className="is-current">
          <span>01</span>
          <strong>Generate league</strong>
        </li>
        <li>
          <span>02</span>
          <strong>Sign appointment</strong>
        </li>
        <li>
          <span>03</span>
          <strong>Open program dashboard</strong>
        </li>
      </ol>
      <section className="setup-form" aria-labelledby="setup-controls-title">
        <header className="panel-heading">
          <div>
            <span className="section-kicker">Career setup</span>
            <h2 id="setup-controls-title">Choose your role</h2>
          </div>
          <div className="setup-form__identity">
            <CoachIdentity
              badge={state.dynastyMode === "coach" ? "HC" : "AD"}
              detail={
                state.dynastyMode === "coach"
                  ? "Career control"
                  : "Institution control"
              }
              identityKey={`appointment:${state.dynastyMode}`}
              roleLabel={
                state.dynastyMode === "coach"
                  ? "Head coach"
                  : "Program director"
              }
            />
            <small>
              {state.dynastyMode === "coach"
                ? "Your career follows the coach when you change jobs."
                : "Your control stays with the program through staff changes."}
            </small>
          </div>
        </header>

        <fieldset className="mode-fieldset">
          <legend>How do you want to lead?</legend>
          <ModeOption
            checked={state.dynastyMode === "program"}
            consequence="Coach changes do not end your control."
            consequenceLabel="Your save follows the program"
            description="Manage the whole program through coaching changes."
            label="Program director"
            mode="program"
            onChange={(mode) => dispatch({ type: "set-mode", mode })}
          />
          <ModeOption
            checked={state.dynastyMode === "coach"}
            consequence="Changing jobs moves your career to the new program."
            consequenceLabel="Your save follows the coach"
            description="Coach the team and take new jobs as your career grows."
            label="Head coach"
            mode="coach"
            onChange={(mode) => dispatch({ type: "set-mode", mode })}
          />
        </fieldset>

        <div className="form-field">
          <label htmlFor="universe-seed">League seed</label>
          <div className="seed-input-row">
            <input
              aria-label="Deterministic universe seed"
              aria-describedby={
                seedError === undefined ? "seed-help" : "seed-help seed-error"
              }
              aria-invalid={seedError !== undefined}
              id="universe-seed"
              inputMode="numeric"
              maxLength={20}
              onChange={(event) =>
                dispatch({ type: "set-seed", seed: event.currentTarget.value })
              }
              spellCheck={false}
              type="text"
              value={state.seedDraft}
            />
            <button
              className="button button--primary"
              disabled={seedError !== undefined}
              onClick={() => dispatch({ type: "refresh-universe-preview" })}
              type="button"
            >
              Apply seed
            </button>
          </div>
          <small id="seed-help">
            Reusing this seed creates the same league again.
          </small>
          {seedError !== undefined && (
            <span className="field-error" id="seed-error" role="alert">
              {seedError}
            </span>
          )}
        </div>

        {state.setupNotice !== undefined && (
          <CommandStatus
            label={
              setupNoticeIsError ? "Preview not refreshed" : "Preview refreshed"
            }
            message={state.setupNotice}
            state={setupNoticeIsError ? "error" : "neutral"}
          />
        )}

        <div className="setup-actions">
          <button
            className="button button--primary"
            disabled={
              seedError !== undefined ||
              onCreate === undefined ||
              runtime?.status === "loading"
            }
            onClick={() => void onCreate?.()}
            type="button"
          >
            {runtime?.status === "loading"
              ? "Creating dynasty…"
              : "Create dynasty"}
          </button>
          {onCreate === undefined && (
            <p>
              Browser preview. Create a dynasty in the desktop app to save it.
            </p>
          )}
        </div>
        {runtime?.message !== undefined && (
          <CommandStatus
            label={
              runtime.status === "error"
                ? "Dynasty was not created"
                : runtime.status === "loading"
                  ? "Generating saved league"
                  : "Dynasty status"
            }
            message={runtime.message}
            state={
              runtime.status === "error"
                ? "error"
                : runtime.status === "loading"
                  ? "pending"
                  : runtime.status === "needs-control"
                    ? "saved"
                    : "neutral"
            }
          />
        )}
      </section>

      <section className="universe-blueprint" aria-labelledby="blueprint-title">
        <header className="panel-heading">
          <div>
            <span className="section-kicker">League preview</span>
            <h2 id="blueprint-title">Your basketball world</h2>
          </div>
          <span className="seed-stamp">SEED {state.previewSeed}</span>
        </header>

        <div className="association-tally" aria-label="Universe preview totals">
          <div>
            <strong>{starterUniversePreview.programCount}</strong>
            <span>program slots</span>
          </div>
          <div>
            <strong>{starterUniversePreview.conferenceCount}</strong>
            <span>regional conferences</span>
          </div>
          <div>
            <strong>{starterUniversePreview.regions.length}</strong>
            <span>identity regions</span>
          </div>
        </div>

        <div className="region-ledger">
          {starterUniversePreview.regions.map((region) => (
            <div className="region-row" key={region.name}>
              <span>{region.name}</span>
              <strong>{region.count}</strong>
              <i aria-hidden="true">
                <b style={{ width: `${(region.count / 92) * 100}%` }} />
              </i>
              <small>{region.descriptor}</small>
            </div>
          ))}
        </div>

        <p className="fixture-disclaimer">
          The league includes complete program identities, schedules, and
          rosters. Reusing the seed recreates the same world.
        </p>
      </section>

      <section className="rules-ledger" aria-labelledby="rules-title">
        <header className="panel-heading panel-heading--compact">
          <div>
            <span className="section-kicker">League rules</span>
            <h2 id="rules-title">College Basketball</h2>
          </div>
          <StatusFlag tone="info">Standard setup</StatusFlag>
        </header>
        <dl>
          <div>
            <dt>World scale</dt>
            <dd>364 fictional programs</dd>
          </div>
          <div>
            <dt>Team roster</dt>
            <dd>15 active slots</dd>
          </div>
          <div>
            <dt>Game modes</dt>
            <dd>Instant, watch, live coach</dd>
          </div>
          <div>
            <dt>Season structure</dt>
            <dd>Conference + national postseason</dd>
          </div>
          <div>
            <dt>Control mode</dt>
            <dd>
              {state.dynastyMode === "program"
                ? "Program director"
                : "Head coach career"}
            </dd>
          </div>
          <div>
            <dt>Save status</dt>
            <dd>
              {onCreate === undefined ? "Preview mode" : "Automatic backups"}
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
}

export function ProgramsView({
  state,
  dispatch
}: ViewProps): React.JSX.Element {
  const visiblePrograms = filterPrograms(
    state.programQuery,
    state.conferenceFilter
  );

  return (
    <section
      className="directory-board"
      aria-labelledby="program-directory-title"
    >
      <header className="panel-heading">
        <div>
          <span className="section-kicker">Association ledger</span>
          <h2 id="program-directory-title">Program directory</h2>
        </div>
        <span className="fixture-count">
          {visiblePrograms.length} program{" "}
          {visiblePrograms.length === 1 ? "row" : "rows"} · 364 expected
        </span>
      </header>

      <div className="directory-filters">
        <div className="form-field form-field--inline">
          <label htmlFor="program-search">Find a program</label>
          <input
            aria-label="Find a program"
            id="program-search"
            onChange={(event) =>
              dispatch({
                type: "set-program-query",
                query: event.currentTarget.value
              })
            }
            placeholder="Name, arena, region…"
            type="search"
            value={state.programQuery}
          />
        </div>
        <div className="form-field form-field--inline">
          <label htmlFor="conference-filter">Conference</label>
          <select
            aria-label="Conference"
            id="conference-filter"
            onChange={(event) =>
              dispatch({
                type: "set-conference-filter",
                conference: event.currentTarget.value
              })
            }
            value={state.conferenceFilter}
          >
            <option value="all">All conferences</option>
            {conferences.map((conference) => (
              <option key={conference} value={conference}>
                {conference}
              </option>
            ))}
          </select>
        </div>
        <button
          className="button button--secondary"
          onClick={() =>
            dispatch({
              type: "select-program",
              programId: visiblePrograms[0]?.id ?? state.selectedProgramId
            })
          }
          type="button"
        >
          Select first result
        </button>
      </div>

      {visiblePrograms.length === 0 ? (
        <div className="empty-state" role="status">
          <strong>No programs match these filters.</strong>
          <span>Clear the search or choose all conferences.</span>
          <button
            className="text-button"
            onClick={() => {
              dispatch({ type: "set-program-query", query: "" });
              dispatch({ type: "set-conference-filter", conference: "all" });
            }}
            type="button"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div className="table-scroll">
          <table className="data-table program-table">
            <caption className="sr-only">
              Fictional program preview directory
            </caption>
            <thead>
              <tr>
                <th scope="col">Program</th>
                <th scope="col">Conference</th>
                <th scope="col">Region</th>
                <th scope="col">Prestige</th>
                <th scope="col">Roster</th>
                <th scope="col">Arena</th>
              </tr>
            </thead>
            <tbody>
              {visiblePrograms.map((program) => {
                const selected = program.id === state.selectedProgramId;
                return (
                  <tr
                    className={selected ? "is-selected" : undefined}
                    key={program.id}
                  >
                    <th scope="row">
                      <button
                        aria-pressed={selected}
                        className="entity-button"
                        onClick={() =>
                          dispatch({
                            type: "select-program",
                            programId: program.id
                          })
                        }
                        type="button"
                      >
                        <strong>{program.shortName}</strong>
                        <span>{program.name}</span>
                      </button>
                    </th>
                    <td>{program.conference}</td>
                    <td>{program.region}</td>
                    <td className="data-cell">{program.prestige}</td>
                    <td className="data-cell">{program.rosterCount} players</td>
                    <td>{program.arena}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <footer className="board-footer">
        <p>Program details become available after a dynasty is loaded.</p>
        <button
          className="button button--primary"
          onClick={() => dispatch({ type: "navigate", route: "roster" })}
          type="button"
        >
          Open roster preview
        </button>
      </footer>
    </section>
  );
}

function AvailabilityFlag({
  player
}: {
  player: PlayerPreview;
}): React.JSX.Element {
  const tone =
    player.availability === "ineligible"
      ? "danger"
      : player.availability === "limited"
        ? "warning"
        : "success";
  return <StatusFlag tone={tone}>{player.availabilityLabel}</StatusFlag>;
}

export function RosterView({ state, dispatch }: ViewProps): React.JSX.Element {
  const selected =
    roster.find((player) => player.id === state.selectedPlayerId) ?? roster[0]!;

  return (
    <div className="roster-layout">
      <section className="roster-ledger" aria-labelledby="roster-ledger-title">
        <header className="panel-heading">
          <div>
            <span className="section-kicker">North Harbor · preview</span>
            <h2 id="roster-ledger-title">Player ledger</h2>
          </div>
          <span className="fixture-count">10 of 15 players</span>
        </header>
        <div className="table-scroll">
          <table className="data-table roster-table">
            <caption className="sr-only">
              North Harbor roster and eligibility preview
            </caption>
            <thead>
              <tr>
                <th scope="col">Player</th>
                <th scope="col">Role</th>
                <th scope="col">Availability</th>
              </tr>
            </thead>
            <tbody>
              {roster.map((player) => {
                const isSelected = player.id === selected.id;
                return (
                  <tr
                    className={isSelected ? "is-selected" : undefined}
                    key={player.id}
                  >
                    <th scope="row">
                      <button
                        aria-pressed={isSelected}
                        className="entity-button entity-button--player"
                        onClick={() =>
                          dispatch({
                            type: "select-player",
                            playerId: player.id
                          })
                        }
                        style={{ gridTemplateColumns: "minmax(0, 1fr)" }}
                        type="button"
                      >
                        <PlayerIdentity
                          appearance={player.appearance}
                          badge={player.number}
                          classYear={player.classYear}
                          identityKey={player.id}
                          name={player.name}
                          overall={player.overall}
                          position={player.position}
                          variant="row"
                        />
                      </button>
                    </th>
                    <td>{player.role}</td>
                    <td>
                      <AvailabilityFlag player={player} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <footer className="board-footer">
          <p>
            Ratings, health, and eligibility are demo view models. No roster
            state is loaded from a save.
          </p>
          <button
            className="button button--primary"
            onClick={() => dispatch({ type: "navigate", route: "rotation" })}
            type="button"
          >
            Open rotation preview
          </button>
        </footer>
      </section>

      <PlayerProfile player={selected} />
    </div>
  );
}

export function PlayerProfile({
  player
}: {
  player: PlayerPreview;
}): React.JSX.Element {
  return (
    <article className="player-profile" aria-labelledby="player-profile-title">
      <header
        className="profile-header"
        style={{ gridTemplateColumns: "minmax(0, 1fr)" }}
      >
        <span className="section-kicker">Selected player profile</span>
        <h2 className="sr-only" id="player-profile-title">
          {player.name}
        </h2>
        <PlayerIdentity
          appearance={player.appearance}
          badge={player.number}
          classYear={player.classYear}
          identityKey={player.id}
          name={player.name}
          overall={player.overall}
          position={player.position}
          status={player.availabilityLabel}
          variant="profile"
        />
      </header>

      <dl className="profile-facts">
        <div>
          <dt>Role</dt>
          <dd>{player.role}</dd>
        </div>
        <div>
          <dt>Archetype</dt>
          <dd>{player.archetype}</dd>
        </div>
        <div>
          <dt>Hometown</dt>
          <dd>{player.hometown}</dd>
        </div>
      </dl>

      <section className="skill-sheet" aria-labelledby="skill-sheet-title">
        <h3 id="skill-sheet-title">Skill snapshot</h3>
        {player.skills.map(([label, value]) => (
          <RatingBar key={label} label={label} value={value} />
        ))}
      </section>

      <section className="tendency-sheet" aria-labelledby="tendency-title">
        <h3 id="tendency-title">Observed tendencies</h3>
        <ul>
          {player.tendencies.map((tendency) => (
            <li key={tendency}>{tendency}</li>
          ))}
        </ul>
      </section>

      <p className="fixture-disclaimer">
        Preview profile values are examples until a dynasty is loaded.
      </p>
    </article>
  );
}

function positionGroup(position: string): "guards" | "wings" | "bigs" {
  if (position === "PG" || position === "G") {
    return "guards";
  }
  if (position === "C" || position === "PF") {
    return "bigs";
  }
  return "wings";
}

type RotationGroupKind = "starter" | "bench" | "backup" | "development";

function groupRotationPlayers(
  minutesByPlayerId: Readonly<Record<string, string | number>>
): Record<string, RotationGroupKind> {
  const groupByPlayerId: Record<string, RotationGroupKind> = {};
  const availableRotation = roster
    .filter((player) => player.availability !== "ineligible")
    .map((player, index) => ({
      index,
      player,
      minutes: Number(minutesByPlayerId[player.id] ?? 0)
    }))
    .sort(
      (left, right) =>
        right.minutes - left.minutes ||
        right.player.overall - left.player.overall ||
        left.index - right.index
    );
  const activeRotation = availableRotation.filter(
    ({ minutes }) => Number.isFinite(minutes) && minutes > 0
  );

  for (const [index, { player }] of activeRotation.entries()) {
    groupByPlayerId[player.id] = index < 5 ? "starter" : "bench";
  }

  for (const { player } of availableRotation) {
    groupByPlayerId[player.id] ??= "backup";
  }

  for (const player of roster) {
    if (player.availability === "ineligible") {
      groupByPlayerId[player.id] = "development";
    }
  }

  return groupByPlayerId;
}

export function RotationView({
  state,
  dispatch
}: ViewProps): React.JSX.Element {
  const validation = validateRotation(state.rotationMinutes);
  const [minuteChange, setMinuteChange] = useState<MinuteChange | undefined>();
  const [announcement, setAnnouncement] = useState<
    { message: string; error: boolean } | undefined
  >();
  const [groupByPlayerId, setGroupByPlayerId] = useState(() =>
    groupRotationPlayers(state.rotationMinutes)
  );
  const pendingMinuteChangeRef = useRef<MinuteChange | undefined>(undefined);
  const latestMinutesRef = useRef<Record<string, string>>(
    state.rotationMinutes
  );
  latestMinutesRef.current = state.rotationMinutes;

  const selectedPlayer =
    roster.find((player) => player.id === state.selectedPlayerId) ?? roster[0]!;
  const rotationRows = roster.map((player) => ({
    player,
    minutes: Number(state.rotationMinutes[player.id] ?? 0)
  }));
  const startingFive = rotationRows.filter(
    ({ player }) => groupByPlayerId[player.id] === "starter"
  );
  const benchRotation = rotationRows.filter(
    ({ player }) => groupByPlayerId[player.id] === "bench"
  );
  const backupPlayers = rotationRows.filter(
    ({ player }) => groupByPlayerId[player.id] === "backup"
  );
  const unavailablePlayers = rotationRows.filter(
    ({ player }) => groupByPlayerId[player.id] === "development"
  );
  const starterMinutes = startingFive.reduce(
    (total, player) => total + player.minutes,
    0
  );
  const selectedMinutes = Number(state.rotationMinutes[selectedPlayer.id] ?? 0);
  const groupMinutes = roster.reduce(
    (groups, player) => {
      const value = Number(state.rotationMinutes[player.id] ?? "0");
      groups[positionGroup(player.position)] += Number.isFinite(value)
        ? value
        : 0;
      return groups;
    },
    { guards: 0, wings: 0, bigs: 0 }
  );

  function setPlayerMinutes(playerId: string, requestedMinutes: number): void {
    const currentMinutes = Object.fromEntries(
      rotationRows.map(({ player, minutes }) => [player.id, minutes])
    );
    const result = reallocateRotationMinutes(
      rotationRows.map(({ player, minutes }, index) => ({
        id: player.id,
        minutes,
        maxMinutes: player.maxMinutes,
        rotationPriority: index + 1,
        available: player.availability !== "ineligible",
        locked: player.availability === "limited" && player.id !== playerId
      })),
      playerId,
      requestedMinutes
    );

    if (!result.ok) {
      const failedChange = {
        message: result.failure.message,
        targetId: playerId,
        redistributedIds: []
      };
      pendingMinuteChangeRef.current = undefined;
      setMinuteChange(failedChange);
      setAnnouncement({ message: result.failure.message, error: true });
      return;
    }

    const nextMinutes = Object.fromEntries(
      Object.entries(result.minutesByPlayerId).map(([id, minutes]) => [
        id,
        String(minutes)
      ])
    );
    latestMinutesRef.current = nextMinutes;
    dispatch({ type: "set-rotation-minutes", minutes: nextMinutes });

    const changedPlayer = roster.find((player) => player.id === playerId);
    const redistribution = result.adjustedPlayerIds
      .map((id) => {
        const player = roster.find((candidate) => candidate.id === id);
        const delta =
          (result.minutesByPlayerId[id] ?? 0) - (currentMinutes[id] ?? 0);
        return `${player?.name ?? "Rotation player"} ${delta > 0 ? "+" : ""}${delta}`;
      })
      .join(", ");
    const successfulChange = {
      message:
        result.redistributedMinutes === 0
          ? `${changedPlayer?.name ?? "Player"} remains at ${requestedMinutes} minutes.`
          : `${changedPlayer?.name ?? "Player"} set to ${requestedMinutes}. ${redistribution}.`,
      targetId: playerId,
      redistributedIds: result.adjustedPlayerIds
    };
    pendingMinuteChangeRef.current = successfulChange;
    setMinuteChange(successfulChange);
  }

  function finishMinuteChange(): void {
    const pendingChange = pendingMinuteChangeRef.current;
    pendingMinuteChangeRef.current = undefined;
    if (pendingChange !== undefined) {
      setAnnouncement({ message: pendingChange.message, error: false });
    }
    setGroupByPlayerId(groupRotationPlayers(latestMinutesRef.current));
  }

  function renderRotationPlayer(
    row: { player: PlayerPreview; minutes: number },
    variant: "starter" | "bench" | "backup"
  ): React.JSX.Element {
    const { player, minutes } = row;
    const selected = player.id === selectedPlayer.id;
    const changeClass =
      minuteChange?.targetId === player.id
        ? " is-minute-target"
        : minuteChange?.redistributedIds.includes(player.id)
          ? " is-minute-redistributed"
          : "";

    return (
      <li key={player.id}>
        <article
          className={`rotation-player-card rotation-player-card--${variant}${
            selected ? " is-selected" : ""
          }${changeClass}`}
        >
          <button
            aria-controls="rotation-player-inspector"
            aria-current={selected ? "true" : undefined}
            className="rotation-player-card__select"
            onClick={() =>
              dispatch({ type: "select-player", playerId: player.id })
            }
            type="button"
          >
            <span style={{ gridColumn: "1 / -1", minWidth: 0 }}>
              <PlayerIdentity
                appearance={player.appearance}
                badge={player.number}
                classYear={player.classYear}
                identityKey={player.id}
                name={player.name}
                overall={player.overall}
                position={player.position}
                variant={variant === "starter" ? "card" : "row"}
              />
            </span>
          </button>
          <div className="rotation-minute-control">
            <label htmlFor={`rotation-minutes-${player.id}`}>
              <span>
                Minutes
                {player.availability === "limited"
                  ? ` · capped ${player.maxMinutes}`
                  : ""}
              </span>
              <output>{minutes}</output>
            </label>
            <input
              aria-label={`Minutes for ${player.name}`}
              aria-valuetext={`${minutes} minutes`}
              id={`rotation-minutes-${player.id}`}
              max={player.maxMinutes}
              min={0}
              onBlur={finishMinuteChange}
              onChange={(event) =>
                setPlayerMinutes(player.id, Number(event.currentTarget.value))
              }
              onPointerUp={finishMinuteChange}
              step={1}
              type="range"
              value={minutes}
            />
          </div>
        </article>
      </li>
    );
  }

  return (
    <div className="rotation-layout team-command-layout" data-rotation-view>
      <section
        className="rotation-editor team-command-center"
        aria-label="Rotation minute allocation"
      >
        {minuteChange !== undefined && (
          <p className="minute-change-notice">{minuteChange.message}</p>
        )}
        {announcement !== undefined && (
          <p
            aria-live={announcement.error ? "assertive" : "polite"}
            className="sr-only"
            role={announcement.error ? "alert" : "status"}
          >
            {announcement.message}
          </p>
        )}

        {!validation.isValid && (
          <p className="minute-change-notice" role="alert">
            {validation.globalIssues.join(" ")}
          </p>
        )}

        <section
          aria-labelledby="rotation-starting-five-title"
          className="lineup-group lineup-group--starters"
        >
          <header className="lineup-group__heading">
            <div>
              <span className="section-kicker">
                {validation.assignedPlayers} active ·{" "}
                {unavailablePlayers.length} unavailable
              </span>
              <h3 id="rotation-starting-five-title">Starting Five</h3>
            </div>
            <span
              aria-label={`${validation.totalMinutes} of 200 total minutes; ${starterMinutes} minutes assigned to starters`}
              className={`lineup-group__allocation${
                validation.isValid ? " is-complete" : " is-incomplete"
              }`}
            >
              <strong>{validation.totalMinutes}/200</strong> total ·{" "}
              {starterMinutes}m starters
            </span>
          </header>
          <ol className="starting-five-grid">
            {startingFive.map((row) => renderRotationPlayer(row, "starter"))}
          </ol>
        </section>

        <section
          aria-labelledby="rotation-bench-title"
          className="lineup-group lineup-group--bench"
        >
          <header className="lineup-group__heading">
            <div>
              <span className="section-kicker">Second unit</span>
              <h3 id="rotation-bench-title">Bench</h3>
            </div>
            <span>{benchRotation.length} players</span>
          </header>
          {benchRotation.length > 0 ? (
            <ul className="bench-rotation-list">
              {benchRotation.map((row) => renderRotationPlayer(row, "bench"))}
            </ul>
          ) : (
            <p className="lineup-group__empty">No bench minutes assigned.</p>
          )}
        </section>

        <section
          aria-labelledby="rotation-backups-title"
          className="lineup-group lineup-group--backups"
        >
          <header className="lineup-group__heading">
            <div>
              <span className="section-kicker">Next player up</span>
              <h3 id="rotation-backups-title">Backups</h3>
            </div>
            <span>{backupPlayers.length} available</span>
          </header>
          {backupPlayers.length > 0 ? (
            <ul className="backup-player-list">
              {backupPlayers.map((row) => renderRotationPlayer(row, "backup"))}
            </ul>
          ) : (
            <p className="lineup-group__empty">
              Every available player has minutes.
            </p>
          )}
        </section>

        <section
          aria-labelledby="rotation-development-title"
          className="lineup-group lineup-group--development"
        >
          <header className="lineup-group__heading">
            <div>
              <span className="section-kicker">Cannot enter rotation</span>
              <h3 id="rotation-development-title">Unavailable / Development</h3>
            </div>
            <span>{unavailablePlayers.length} players</span>
          </header>
          <ul className="development-player-list">
            {unavailablePlayers.map(({ player }) => {
              const selected = player.id === selectedPlayer.id;
              return (
                <li key={player.id}>
                  <button
                    aria-controls="rotation-player-inspector"
                    aria-current={selected ? "true" : undefined}
                    className={selected ? "is-selected" : undefined}
                    onClick={() =>
                      dispatch({ type: "select-player", playerId: player.id })
                    }
                    type="button"
                  >
                    <span style={{ gridColumn: "1 / -1", minWidth: 0 }}>
                      <PlayerIdentity
                        appearance={player.appearance}
                        badge={player.number}
                        classYear={player.classYear}
                        identityKey={player.id}
                        name={player.name}
                        position={player.position}
                        variant="row"
                      />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <footer className="team-command-actions">
          <span>Preview only · changes are not saved</span>
          <button
            className="text-button team-command-actions__reset"
            onClick={() => {
              latestMinutesRef.current = { ...initialRotationMinutes };
              pendingMinuteChangeRef.current = undefined;
              setMinuteChange(undefined);
              setAnnouncement({
                message: "Preview rotation reset to 200 minutes.",
                error: false
              });
              setGroupByPlayerId(groupRotationPlayers(initialRotationMinutes));
              dispatch({ type: "reset-rotation" });
            }}
            type="button"
          >
            Reset minutes
          </button>
        </footer>
      </section>

      <aside
        aria-labelledby="rotation-player-inspector-title"
        className="player-drawer rotation-audit"
        id="rotation-player-inspector"
        role="region"
      >
        <header
          className="player-drawer__header"
          style={{ gridTemplateColumns: "minmax(0, 1fr)" }}
        >
          <h2 className="sr-only" id="rotation-player-inspector-title">
            {selectedPlayer.name}
          </h2>
          <PlayerIdentity
            appearance={selectedPlayer.appearance}
            badge={selectedPlayer.number}
            classYear={selectedPlayer.classYear}
            identityKey={selectedPlayer.id}
            name={selectedPlayer.name}
            overall={selectedPlayer.overall}
            position={selectedPlayer.position}
            status={selectedPlayer.availabilityLabel}
            variant="profile"
          />
        </header>
        <dl className="drawer-summary">
          <div>
            <dt>Rotation</dt>
            <dd>{selectedMinutes} minutes</dd>
          </div>
          <div>
            <dt>Limit</dt>
            <dd>{selectedPlayer.maxMinutes} minutes</dd>
          </div>
          <div>
            <dt>Role</dt>
            <dd>{selectedPlayer.role}</dd>
          </div>
          <div>
            <dt>Profile</dt>
            <dd>{selectedPlayer.archetype}</dd>
          </div>
        </dl>
        <section aria-labelledby="rotation-balance-title">
          <span className="section-kicker">Team allocation</span>
          <h3 id="rotation-balance-title">Floor balance</h3>
          <div className="rotation-balance">
            {(
              [
                ["Guards", groupMinutes.guards],
                ["Wings", groupMinutes.wings],
                ["Bigs", groupMinutes.bigs]
              ] as const
            ).map(([label, minutes]) => (
              <div key={label}>
                <span>{label}</span>
                <i aria-hidden="true">
                  <b style={{ width: `${Math.min(100, minutes / 1.1)}%` }} />
                </i>
                <strong>{minutes}m</strong>
              </div>
            ))}
          </div>
        </section>
        <button
          className="text-button player-drawer__profile-action"
          onClick={() => dispatch({ type: "navigate", route: "roster" })}
          type="button"
        >
          Open full profile
        </button>
      </aside>
    </div>
  );
}

export function ContextInspector({
  state,
  validation
}: {
  state: PreviewState;
  validation: RotationValidation;
}): React.JSX.Element {
  const program =
    programs.find((item) => item.id === state.selectedProgramId) ??
    programs[0]!;
  const player =
    roster.find((item) => item.id === state.selectedPlayerId) ?? roster[0]!;

  if (state.route === "new-dynasty") {
    return (
      <aside className="context-inspector">
        <header>
          <span className="section-kicker">Appointment desk</span>
          <h2>League request</h2>
          <p>UNSIGNED · PROGRAM ASSIGNMENT PENDING</p>
        </header>
        <div className="association-seal" aria-hidden="true">
          <strong>364</strong>
          <span>fictional programs</span>
        </div>
        <dl className="inspector-metrics">
          <div>
            <dt>Authority</dt>
            <dd>
              {state.dynastyMode === "program" ? "Program" : "Coach career"}
            </dd>
          </div>
          <div>
            <dt>Preview seed</dt>
            <dd>{state.previewSeed}</dd>
          </div>
          <div>
            <dt>Generator</dt>
            <dd>Runs on save</dd>
          </div>
        </dl>
        <section className="inspector-note">
          <span>Saved generation</span>
          <p>
            Dynasty creation builds the programs, conferences, arenas, and
            rosters before the appointment step opens.
          </p>
        </section>
        <InspectorFooter />
      </aside>
    );
  }

  if (state.route === "programs") {
    return (
      <aside className="context-inspector">
        <header>
          <span className="section-kicker">Selected program</span>
          <h2>{program.shortName}</h2>
          <p>{program.conference}</p>
        </header>
        <ProgramMark
          className="program-monogram"
          decorative
          displayName={program.shortName}
          programId={program.id}
        />
        <dl className="inspector-metrics">
          <div>
            <dt>Region</dt>
            <dd>{program.region}</dd>
          </div>
          <div>
            <dt>Prestige</dt>
            <dd>{program.prestige}</dd>
          </div>
          <div>
            <dt>Preview roster</dt>
            <dd>{program.rosterCount}</dd>
          </div>
          <div>
            <dt>Home floor</dt>
            <dd>{program.arena}</dd>
          </div>
        </dl>
        <section className="inspector-note">
          <span>Program identity</span>
          <p>{program.identity}</p>
        </section>
        <section className="inspector-note">
          <span>Board expectation</span>
          <p>{program.expectation}</p>
        </section>
        <InspectorFooter />
      </aside>
    );
  }

  if (state.route === "roster") {
    return (
      <aside className="context-inspector">
        <header>
          <span className="section-kicker">Player context</span>
          <h2>{player.name}</h2>
          <p>
            #{player.number} · {player.position} · {player.classYear}
          </p>
        </header>
        <div className="profile-overall" aria-hidden="true">
          <strong>{player.overall}</strong>
          <span>overall preview</span>
        </div>
        <AvailabilityFlag player={player} />
        <dl className="inspector-metrics">
          <div>
            <dt>Role</dt>
            <dd>{player.role}</dd>
          </div>
          <div>
            <dt>Archetype</dt>
            <dd>{player.archetype}</dd>
          </div>
          <div>
            <dt>Minute ceiling</dt>
            <dd>{player.maxMinutes}</dd>
          </div>
        </dl>
        <section className="inspector-note">
          <span>Profile source</span>
          <p>
            Preview roster. Ratings and eligibility update after a dynasty
            loads.
          </p>
        </section>
        <InspectorFooter />
      </aside>
    );
  }

  return (
    <aside className="context-inspector">
      <header>
        <span className="section-kicker">Validation inspector</span>
        <h2>{validation.isValid ? "Rotation clear" : "Rotation blocked"}</h2>
        <p>PREVIEW RULES · NO SAVE WRITTEN</p>
      </header>
      <div
        className={`validation-score${
          validation.isValid ? " validation-score--valid" : ""
        }`}
      >
        <strong>{validation.totalMinutes}</strong>
        <span>of 200 minutes</span>
      </div>
      <dl className="inspector-metrics">
        <div>
          <dt>Players assigned</dt>
          <dd>{validation.assignedPlayers}</dd>
        </div>
        <div>
          <dt>Player issues</dt>
          <dd>{Object.keys(validation.playerIssues).length}</dd>
        </div>
        <div>
          <dt>Team issues</dt>
          <dd>{validation.globalIssues.length}</dd>
        </div>
      </dl>
      <section className="inspector-note">
        <span>Next integration</span>
        <p>
          Save the rotation after every player has a valid role and minute
          total.
        </p>
      </section>
      <InspectorFooter />
    </aside>
  );
}

function InspectorFooter(): React.JSX.Element {
  return (
    <footer className="inspector-footer">
      <span>Roster version</span>
      <strong>UI-M2.01</strong>
    </footer>
  );
}

function DynastyStateView({
  runtime,
  dispatch,
  onRetry
}: {
  runtime: DynastyRuntimeState;
  dispatch: Dispatch<PreviewAction>;
  onRetry: () => void;
}): React.JSX.Element {
  const isError = runtime.status === "error";
  const isEmpty = runtime.status === "empty";
  const isSupportingLoad = runtime.status === "ready";
  const isSupportingError =
    isSupportingLoad && /could not|unavailable/i.test(runtime.message ?? "");
  const title =
    runtime.status === "loading"
      ? "Loading your dynasty"
      : isSupportingLoad
        ? isSupportingError
          ? "This workspace could not be loaded"
          : "Loading this workspace"
        : isEmpty
          ? "No dynasty save exists"
          : runtime.status === "needs-control"
            ? "Finish choosing your program"
            : "The dynasty could not be loaded";
  const actions = isEmpty ? (
    <button
      className="button button--primary"
      onClick={() => dispatch({ type: "navigate", route: "new-dynasty" })}
      type="button"
    >
      Create a dynasty
    </button>
  ) : isError || isSupportingError ? (
    <button
      className="button button--secondary"
      onClick={onRetry}
      type="button"
    >
      Retry load
    </button>
  ) : undefined;
  return (
    <RouteState
      actions={actions}
      kicker="Dynasty save"
      message={runtime.message ?? title}
      state={
        runtime.status === "loading" || (isSupportingLoad && !isSupportingError)
          ? "loading"
          : isEmpty
            ? "empty"
            : runtime.status === "needs-control"
              ? "action-required"
              : "error"
      }
      title={title}
    />
  );
}

export function App({
  initialPreviewState
}: {
  initialPreviewState?: PreviewState;
} = {}): React.JSX.Element {
  const [restoredGameDestination] = useState(readStoredGameDestination);
  const [storedGameDestinationWitness, setStoredGameDestinationWitness] =
    useState<string | undefined>(() =>
      restoredGameDestination === undefined
        ? undefined
        : `${restoredGameDestination.view}:${restoredGameDestination.seasonId}:${restoredGameDestination.gameId}`
    );
  const [state, dispatch] = useReducer(
    previewReducer,
    restoredGameDestination === undefined
      ? (initialPreviewState ?? createInitialPreviewState())
      : {
          ...(initialPreviewState ?? createInitialPreviewState()),
          route: "live-game"
        }
  );
  const [dynastyRuntime, setDynastyRuntime] = useState<DynastyRuntimeState>(
    () => ({
      status: desktopApi() === undefined ? "demo" : "loading",
      programs: [],
      message:
        desktopApi() === undefined
          ? "Exhibition mode is active. Changes are not saved."
          : "Loading your dynasty…"
    })
  );
  const [liveGameRuntime, setLiveGameRuntime] = useState<LiveGameRuntimeState>(
    () => ({
      status: desktopApi() === undefined ? "demo" : "idle",
      mode: "liveCoach",
      events: [],
      message:
        desktopApi() === undefined
          ? "Exhibition mode is active. Games are not saved."
          : "Advance to a scheduled game, then choose a session mode."
    })
  );
  const [calendarAction, setCalendarAction] = useState<CalendarActionView>(
    () => ({
      status: "idle",
      message:
        desktopApi() === undefined
          ? "Calendar actions are unavailable in exhibition mode."
          : "Ready to advance without simulating a scheduled game."
    })
  );
  const [gamePlanRuntime, setGamePlanRuntime] = useState<GamePlanRuntimeState>(
    () => ({
      status: "idle",
      message:
        desktopApi() === undefined
          ? "Saved game plans are unavailable in exhibition mode."
          : "Open Game Plan or Schemes to load the saved strategy."
    })
  );
  const [gamePlanScope, setGamePlanScope] = useState<StrategyScope>("matchup");
  const [previewGameId, setPreviewGameId] = useState<string | undefined>(
    restoredGameDestination?.view === "preview"
      ? restoredGameDestination.gameId
      : undefined
  );
  const [gameSourceRoute, setGameSourceRoute] = useState<RouteId | undefined>(
    restoredGameDestination?.returnRoute
  );
  const headingRef = useRef<HTMLHeadingElement>(null);
  const workboardRef = useRef<HTMLElement>(null);
  const navigationRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const previousRoute = useRef<RouteId>(state.route);
  const didHydrate = useRef(false);
  const dynastyHydrationRequestToken = useRef(0);
  const gamePlanAuthorityGeneration = useRef(0);
  const gameAnalyticsRequestToken = useRef(0);
  const didRestoreGameDestination = useRef(false);
  const liveGameActionInFlight = useRef(false);
  const liveGameBoundaryCounts = useRef({ finish: 0, start: 0 });
  const liveGameIdentityWitness = useRef<{
    analyticsGameId?: string;
    sessionGameId?: string;
  }>({});
  const leagueMemoryPageCache = useRef(new Map<string, LeagueMemoryPage>());
  const leagueMemoryPageRequests = useRef(
    new Map<string, Promise<LeagueMemoryPage>>()
  );
  async function hydrateDynasty(): Promise<boolean> {
    const api = desktopApi();
    if (api === undefined) {
      return false;
    }
    const requestToken = dynastyHydrationRequestToken.current + 1;
    dynastyHydrationRequestToken.current = requestToken;
    setDynastyRuntime((current) => ({
      ...current,
      status: "loading",
      message: "Loading your dynasty…"
    }));
    try {
      const summaryResult = await api.loadDynastySummary({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("summary")
      });
      if (dynastyHydrationRequestToken.current !== requestToken) return false;
      if (!summaryResult.summary.control.configured) {
        const programsResult = await api.listPrograms({
          contractVersion: CONTRACT_VERSION,
          requestId: nextRequestId("programs-for-control")
        });
        if (dynastyHydrationRequestToken.current !== requestToken) return false;
        setDynastyRuntime({
          status: "needs-control",
          summary: summaryResult.summary,
          programs: programsResult.programs,
          message:
            "The universe is saved. Choose the program and role this career will control."
        });
        dispatch({ type: "navigate", route: "new-dynasty" });
        return false;
      }
      dispatch({
        type: "set-mode",
        mode: summaryResult.summary.control.mode
      });
      const selectedProgramId = summaryResult.summary.control.programId;
      const dashboardRequest = api.loadWeekDashboard({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("dashboard"),
        programId: selectedProgramId
      });
      const rosterRequest = api.getProgramRoster({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("roster"),
        programId: selectedProgramId
      });
      const programsRequest = api.listPrograms({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("programs")
      });
      const leagueRequest = api.loadLeagueSnapshot({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("league")
      });
      const postseasonRequest = api.loadPostseasonHistory({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("postseason-history")
      });
      const programOperationsRequest = api.loadPrograms({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("program-operations")
      });
      const playerStatisticsRequest = createPlayerSeasonStatisticsLoader(
        api,
        () => nextRequestId("player-statistics")
      )({
        minimumGames: 1,
        programId: selectedProgramId,
        scope: "current",
        season: summaryResult.summary.seasonYear
      });
      const economyRequest = api.loadEconomy({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("economy-authority")
      });
      const supportingRequests = [
        rosterRequest,
        programsRequest,
        leagueRequest,
        postseasonRequest,
        programOperationsRequest,
        playerStatisticsRequest,
        economyRequest
      ] as const;
      void Promise.allSettled(supportingRequests).then((results) => {
        if (
          dynastyHydrationRequestToken.current === requestToken &&
          results.every((result) => result.status === "fulfilled")
        ) {
          setDynastyRuntime((current) => ({
            ...current,
            message: "Dynasty loaded."
          }));
        }
      });

      const dashboardResult = await dashboardRequest;
      if (dynastyHydrationRequestToken.current !== requestToken) return false;
      setDynastyRuntime((current) => ({
        ...current,
        status: "ready",
        summary: summaryResult.summary,
        dashboard: dashboardResult.dashboard,
        message: "Dynasty ready. Loading the remaining workspaces…"
      }));

      function mergeSupportingResult<Result>(
        scope: string,
        request: Promise<Result>,
        merge: (
          current: DynastyRuntimeState,
          result: Result
        ) => DynastyRuntimeState
      ): void {
        void request
          .then((result) => {
            if (dynastyHydrationRequestToken.current !== requestToken) return;
            setDynastyRuntime((current) => merge(current, result));
          })
          .catch(() => {
            if (dynastyHydrationRequestToken.current !== requestToken) return;
            setDynastyRuntime((current) => ({
              ...current,
              message: `${scope} could not be loaded. Retry this workspace.`
            }));
          });
      }

      mergeSupportingResult("Roster", rosterRequest, (current, result) => ({
        ...current,
        roster: result.roster
      }));
      mergeSupportingResult(
        "Program directory",
        programsRequest,
        (current, result) => ({
          ...current,
          programs: result.programs
        })
      );
      mergeSupportingResult(
        "League tables",
        leagueRequest,
        (current, result) => ({
          ...current,
          league: result.league
        })
      );
      mergeSupportingResult(
        "Season history",
        postseasonRequest,
        (current, result) => ({
          ...current,
          tournament: result.tournament,
          historyIndex: result.historyIndex,
          ...(result.selectedSeason === undefined
            ? {}
            : { selectedSeason: result.selectedSeason })
        })
      );
      mergeSupportingResult(
        "Program operations",
        programOperationsRequest,
        (current, result) => {
          if (result.programs === undefined) {
            throw new Error("Program operations were not returned.");
          }
          return { ...current, programOperations: result.programs };
        }
      );
      mergeSupportingResult(
        "Player statistics",
        playerStatisticsRequest,
        (current, result) => ({ ...current, playerStatistics: result })
      );
      mergeSupportingResult("Finances", economyRequest, (current, result) => ({
        ...current,
        ...(result.economy === undefined ? {} : { economy: result.economy })
      }));
      setCalendarAction({
        status: "idle",
        message:
          dashboardResult.dashboard.advanceBlockedByGameId === undefined
            ? "Ready to advance without simulating a scheduled game."
            : `Calendar stopped at game ${dashboardResult.dashboard.advanceBlockedByGameId}. Choose how to play.`
      });
      setLiveGameRuntime((current) =>
        current.session === undefined
          ? {
              ...current,
              status: "idle",
              message:
                dashboardResult.dashboard.advanceBlockedByGameId === undefined
                  ? "Advance to a scheduled game, then choose a session mode."
                  : `Game ${dashboardResult.dashboard.advanceBlockedByGameId} is stopped at tipoff. Choose Instant, Watch, or Live Coach.`
            }
          : current
      );
      if (typeof api.syncLeagueMemory === "function") {
        void api
          .syncLeagueMemory({
            contractVersion: CONTRACT_VERSION,
            requestId: nextRequestId("league-memory")
          })
          .then((result) => {
            setDynastyRuntime((current) =>
              current.status !== "ready"
                ? current
                : { ...current, leagueMemory: result.authority }
            );
          })
          .catch(() => undefined);
      }
      return true;
    } catch (error) {
      if (boundaryErrorCode(error) === "not-found") {
        setDynastyRuntime({
          status: "empty",
          programs: [],
          message: "No dynasty save exists yet. Create one from New Dynasty."
        });
        return false;
      }
      setDynastyRuntime({
        status: "error",
        programs: [],
        message: boundaryErrorMessage(
          error,
          "Dynasty data could not be loaded safely."
        )
      });
      return false;
    }
  }

  async function createDynasty(): Promise<void> {
    const api = desktopApi();
    if (api === undefined) {
      return;
    }
    setDynastyRuntime({
      status: "loading",
      programs: [],
      message: "Generating and committing the deterministic universe…"
    });
    try {
      await api.createDynasty({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("create"),
        mode: state.dynastyMode,
        seed: state.seedDraft,
        rules: { preset: "coastline-v1", startSeason: 2026 }
      });
      await hydrateDynasty();
    } catch (error) {
      setDynastyRuntime({
        status: "error",
        programs: [],
        message: boundaryErrorMessage(
          error,
          "Dynasty creation failed without changing the previous save."
        )
      });
    }
  }

  async function configureDynastyControl(programId: string): Promise<void> {
    const api = desktopApi();
    if (api === undefined) {
      return;
    }
    setDynastyRuntime((current) => ({
      ...current,
      message: "Saving your program and control mode to the dynasty…"
    }));
    try {
      const result = await api.configureDynastyControl({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("configure-control"),
        mode: state.dynastyMode,
        programId
      });
      if (
        !result.summary.control.configured ||
        result.summary.control.programId !== programId
      ) {
        throw new Error("The saved control assignment did not match.");
      }
      const hydrated = await hydrateDynasty();
      if (hydrated) {
        dispatch({ type: "navigate", route: "week-dashboard" });
      }
    } catch (error) {
      setDynastyRuntime((current) => ({
        ...current,
        status: "needs-control",
        message: boundaryErrorMessage(
          error,
          "The program choice could not be saved safely."
        )
      }));
    }
  }

  async function saveAuthoritativeRotation(
    assignments: RotationAssignmentInput[]
  ): Promise<void> {
    const api = desktopApi();
    const authoritativeRoster = dynastyRuntime.roster;
    if (api === undefined || authoritativeRoster === undefined) {
      return;
    }
    const result = await api.updateProgramRotation({
      contractVersion: CONTRACT_VERSION,
      requestId: nextRequestId("rotation"),
      programId: authoritativeRoster.program.id,
      expectedRevision: authoritativeRoster.basketballRevision,
      assignments
    });
    setDynastyRuntime((current) => ({
      ...current,
      status: "ready",
      summary: result.roster.summary,
      roster: result.roster,
      message: "Rotation committed atomically."
    }));
  }

  async function submitAuthoritativeBoosterRequest(
    request: SubmitBoosterRequest
  ): Promise<ProgramsCommandResult> {
    const api = desktopApi();
    if (api === undefined) {
      throw new Error("Booster requests require an open dynasty save.");
    }
    const result = await api.submitBoosterRequest(request);
    if (result.programs === undefined) {
      throw new Error("Booster request did not return an operations view.");
    }
    const programOperations = result.programs;
    setDynastyRuntime((current) => ({
      ...current,
      status: "ready",
      programOperations,
      message:
        result.status === "cancelled"
          ? "Booster request cancelled without changing the save."
          : result.idempotentReplay
            ? "The saved booster request was loaded without applying it twice."
            : "Booster request committed atomically."
    }));
    if (result.status === "applied") {
      await syncLeagueMemoryAfterMutation(api, "booster-request");
    }
    return result;
  }

  async function syncLeagueMemoryAfterMutation(
    api: NonNullable<Window["cbb"]>,
    scope: string
  ): Promise<void> {
    if (typeof api.syncLeagueMemory !== "function") {
      return;
    }
    try {
      const result = await api.syncLeagueMemory({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId(`league-memory-after-${scope}`)
      });
      setDynastyRuntime((current) => ({
        ...current,
        leagueMemory: result.authority
      }));
    } catch {
      // The source mutation is already authoritative. Older native addons may
      // not expose league memory until the next application update/reload.
    }
  }

  async function applyAuthoritativeProgramsAction(
    command: ProgramsOperationsCommand
  ): Promise<ProgramsCommandResult> {
    const api = desktopApi();
    if (api === undefined) {
      throw new Error("Program actions require an open dynasty save.");
    }
    const result = await applyProgramsOperationsCommand(api, command);
    if (result.programs === undefined) {
      throw new Error("Programs action did not return an operations view.");
    }
    const programOperations = result.programs;
    setDynastyRuntime((current) => ({
      ...current,
      status: "ready",
      programOperations,
      message:
        result.status === "cancelled"
          ? "Facility project advancement cancelled without changing the save."
          : result.idempotentReplay
            ? "The saved facility action was loaded without applying it twice."
            : "Facility project advanced atomically."
    }));
    if (result.status === "applied") {
      await syncLeagueMemoryAfterMutation(api, "programs-action");
    }
    return result;
  }

  async function applyAuthoritativeInstitutionalAction(
    command: ApplyInstitutionalActionRequest
  ): Promise<ProgramsCommandResult> {
    const api = desktopApi();
    if (api === undefined) {
      throw new Error("Institutional actions require an open dynasty save.");
    }
    const result = await api.applyInstitutionalAction(command);
    if (result.programs === undefined || result.economy === undefined) {
      throw new Error(
        "Institutional action did not return complete saved program and budget data."
      );
    }
    const reloadedPrograms = result.programs;
    const economyResult = await api.loadEconomy({
      contractVersion: CONTRACT_VERSION,
      requestId: nextRequestId("economy-after-institutional-action")
    });
    if (
      economyResult.economy === undefined ||
      economyResult.economy.revision !== result.economy.revision ||
      economyResult.economy.digest !== result.economy.digest ||
      economyResult.economy.checkpointDigest !== result.economy.checkpointDigest
    ) {
      throw new Error(
        "Reloaded budget data does not match the saved institutional decision."
      );
    }
    const reloadedEconomy = economyResult.economy;
    const institutionalLabel =
      result.institutionalResult?.result === "facility-project"
        ? "Facility project funded"
        : result.institutionalResult?.result === "facility-maintenance"
          ? "Facility maintenance funded"
          : result.institutionalResult?.result === "coach-employment"
            ? "Coach contract funded"
            : result.institutionalResult?.result === "coach-payment"
              ? "Coach salary season paid"
              : result.institutionalResult?.result === "coach-separation"
                ? "Coach separation settled"
                : result.institutionalResult?.result === "coach-career-move"
                  ? "Coach-career move funded"
                  : "Institutional decision committed";
    setDynastyRuntime((current) => ({
      ...current,
      economy: reloadedEconomy,
      status: "ready",
      programOperations: reloadedPrograms,
      message:
        result.status === "cancelled"
          ? "Institutional decision cancelled without changing the save."
          : result.idempotentReplay
            ? `${institutionalLabel}; the saved result was replayed without charging twice.`
            : `${institutionalLabel} atomically across Programs and Economy.`
    }));
    if (result.status === "applied") {
      await syncLeagueMemoryAfterMutation(api, "institutional-action");
    }
    return result;
  }

  async function loadAuthoritativeGamePlan(): Promise<void> {
    const api = desktopApi();
    const programId = dynastyRuntime.dashboard?.program.id;
    const gameId =
      gamePlanScope === "matchup"
        ? dynastyRuntime.dashboard?.nextGame?.gameId
        : undefined;
    if (api === undefined || programId === undefined) return;
    const requestGeneration = advanceAuthorityGeneration(
      gamePlanAuthorityGeneration
    );
    setGamePlanRuntime((current) => ({
      ...current,
      status: "loading",
      message: "Loading the saved program strategy…"
    }));
    try {
      const result = await api.loadGamePlan({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("game-plan-load"),
        programId,
        ...(gameId === undefined ? {} : { gameId })
      });
      if (
        !isCurrentAuthorityGeneration(
          gamePlanAuthorityGeneration,
          requestGeneration
        )
      ) {
        return;
      }
      const scopeLabel =
        result.gamePlan.gameId === null
          ? "season plan"
          : result.gamePlan.strategySource === "game-override"
            ? "opponent override"
            : "season plan inherited for this opponent";
      setGamePlanRuntime({
        status: "clean",
        gamePlan: result.gamePlan,
        draft: result.gamePlan.strategy,
        message: result.gamePlan.persisted
          ? `Saved ${scopeLabel} loaded.`
          : result.gamePlan.gameId === null
            ? "Coach strategy loaded. Save it to establish this season's plan."
            : `The ${scopeLabel} is loaded. Save to create an opponent-specific override.`
      });
    } catch (error) {
      if (
        !isCurrentAuthorityGeneration(
          gamePlanAuthorityGeneration,
          requestGeneration
        )
      ) {
        return;
      }
      setGamePlanRuntime((current) => ({
        ...current,
        status: "error",
        message: boundaryErrorMessage(
          error,
          "The program strategy could not be loaded safely."
        )
      }));
    }
  }

  function changeGamePlanScope(scope: StrategyScope): void {
    if (scope === gamePlanScope) return;
    advanceAuthorityGeneration(gamePlanAuthorityGeneration);
    setGamePlanScope(scope);
    setGamePlanRuntime({
      status: "idle",
      message:
        scope === "season"
          ? "Loading the saved season plan…"
          : "Loading the saved matchup plan…"
    });
  }

  function changeGamePlanDraft(strategy: GamePlanStrategy): void {
    setGamePlanRuntime((current) => ({
      ...current,
      status: "dirty",
      draft: strategy,
      message: "Strategy changed locally. Save to commit it to this season."
    }));
  }

  function resetGamePlanDraft(): void {
    setGamePlanRuntime((current) =>
      current.gamePlan === undefined
        ? current
        : {
            ...current,
            status: "clean",
            draft: current.gamePlan.strategy,
            message: "Unsaved strategy changes were discarded."
          }
    );
  }

  async function saveAuthoritativeGamePlan(): Promise<void> {
    const api = desktopApi();
    const current = gamePlanRuntime;
    if (
      api === undefined ||
      current.gamePlan === undefined ||
      current.draft === undefined
    ) {
      return;
    }
    const requestGeneration = gamePlanAuthorityGeneration.current;
    setGamePlanRuntime({
      ...current,
      status: "saving",
      message: "Saving the strategy for this season…"
    });
    try {
      const result = await api.saveGamePlan({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("game-plan-save"),
        programId: current.gamePlan.programId,
        seasonId: current.gamePlan.seasonId,
        ...(current.gamePlan.gameId === null
          ? {}
          : { gameId: current.gamePlan.gameId }),
        expectedRevision: current.gamePlan.revision,
        operation: "save",
        strategy: current.draft
      });
      if (
        !isCurrentAuthorityGeneration(
          gamePlanAuthorityGeneration,
          requestGeneration
        )
      ) {
        return;
      }
      setGamePlanRuntime({
        status: "saved",
        gamePlan: result.gamePlan,
        draft: result.gamePlan.strategy,
        message:
          result.gamePlan.gameId === null
            ? "Season strategy saved."
            : "Matchup plan saved and ready."
      });
    } catch (error) {
      if (
        !isCurrentAuthorityGeneration(
          gamePlanAuthorityGeneration,
          requestGeneration
        )
      ) {
        return;
      }
      setGamePlanRuntime((previous) => ({
        ...previous,
        status: boundaryErrorCode(error) === "conflict" ? "conflict" : "error",
        message:
          boundaryErrorCode(error) === "conflict"
            ? "The saved strategy changed elsewhere. Reload before making another edit."
            : boundaryErrorMessage(
                error,
                "The strategy was not saved; your previous plan is unchanged."
              )
      }));
    }
  }

  async function clearAuthoritativeGamePlanOverride(): Promise<void> {
    const api = desktopApi();
    const current = gamePlanRuntime.gamePlan;
    if (
      api === undefined ||
      current === undefined ||
      current.gameId === null ||
      current.strategySource !== "game-override"
    ) {
      return;
    }
    const requestGeneration = gamePlanAuthorityGeneration.current;
    setGamePlanRuntime((runtime) => ({
      ...runtime,
      status: "saving",
      message: "Clearing the matchup plan…"
    }));
    try {
      const result = await api.saveGamePlan({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("game-plan-clear"),
        programId: current.programId,
        seasonId: current.seasonId,
        gameId: current.gameId,
        expectedRevision: current.revision,
        operation: "clear",
        disposition: "apply"
      });
      if (
        !isCurrentAuthorityGeneration(
          gamePlanAuthorityGeneration,
          requestGeneration
        )
      ) {
        return;
      }
      setGamePlanRuntime({
        status: "clean",
        gamePlan: result.gamePlan,
        draft: result.gamePlan.strategy,
        message: "Matchup plan cleared; this game now uses the season default."
      });
    } catch (error) {
      if (
        !isCurrentAuthorityGeneration(
          gamePlanAuthorityGeneration,
          requestGeneration
        )
      ) {
        return;
      }
      setGamePlanRuntime((runtime) => ({
        ...runtime,
        status: boundaryErrorCode(error) === "conflict" ? "conflict" : "error",
        message: boundaryErrorMessage(
          error,
          "The matchup override could not be cleared safely."
        )
      }));
    }
  }

  async function hydrateAfterSaveReplacement(): Promise<boolean> {
    advanceAuthorityGeneration(gamePlanAuthorityGeneration);
    setGamePlanRuntime(gamePlanRuntimeAfterSaveReplacement());
    return hydrateDynasty();
  }

  async function selectArchivedSeason(seasonId: string): Promise<void> {
    const api = desktopApi();
    if (api === undefined) return;
    setDynastyRuntime((current) => ({
      ...current,
      message: "Loading the selected archived season…"
    }));
    try {
      const result = await api.loadPostseasonHistory({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("postseason-history-season"),
        seasonId
      });
      setDynastyRuntime((current) => ({
        ...current,
        status: "ready",
        tournament: result.tournament,
        historyIndex: result.historyIndex,
        ...(result.selectedSeason === undefined
          ? {}
          : { selectedSeason: result.selectedSeason }),
        message: `Archived season ${result.selectedSeason?.seasonYear ?? seasonId} loaded.`
      }));
    } catch (error) {
      setDynastyRuntime((current) => ({
        ...current,
        status: "error",
        message: boundaryErrorMessage(
          error,
          "The archived season could not be loaded safely."
        )
      }));
    }
  }

  async function advanceAuthoritativeCalendar(
    offseasonAction?: "commit"
  ): Promise<void> {
    const api = desktopApi();
    const programId = dynastyRuntime.dashboard?.program.id;
    if (api === undefined || programId === undefined) {
      return;
    }
    setCalendarAction((current) => ({
      status: "busy",
      message:
        offseasonAction === "commit"
          ? "Committing the reviewed offseason and opening the next season…"
          : "Advancing the calendar to its next event…",
      ...(offseasonAction === "commit" && current.offseasonReview !== undefined
        ? { offseasonReview: current.offseasonReview }
        : {})
    }));
    try {
      const result = await api.advanceCalendar(
        buildAdvanceCalendarRequest(
          programId,
          nextRequestId(
            offseasonAction === "commit" ? "offseason-commit" : "advance"
          ),
          offseasonAction
        )
      );
      const [
        leagueRefresh,
        leagueMemoryRefresh,
        rosterRefresh,
        postseasonRefresh,
        programOperationsRefresh,
        economyRefresh,
        playerStatisticsRefresh
      ] = await Promise.allSettled([
        api.loadLeagueSnapshot({
          contractVersion: CONTRACT_VERSION,
          requestId: nextRequestId("league-after-advance")
        }),
        typeof api.syncLeagueMemory === "function"
          ? api.syncLeagueMemory({
              contractVersion: CONTRACT_VERSION,
              requestId: nextRequestId("league-memory-after-advance")
            })
          : Promise.reject(
              new Error("League history is unavailable in this build.")
            ),
        api.getProgramRoster({
          contractVersion: CONTRACT_VERSION,
          requestId: nextRequestId("roster-after-advance"),
          programId
        }),
        api.loadPostseasonHistory({
          contractVersion: CONTRACT_VERSION,
          requestId: nextRequestId("postseason-history-after-advance")
        }),
        api.loadPrograms({
          contractVersion: CONTRACT_VERSION,
          requestId: nextRequestId("program-operations-after-advance")
        }),
        api.loadEconomy({
          contractVersion: CONTRACT_VERSION,
          requestId: nextRequestId("economy-after-advance")
        }),
        createPlayerSeasonStatisticsLoader(api, () =>
          nextRequestId("player-statistics-after-advance")
        )({
          minimumGames: 1,
          programId,
          scope: "current",
          season: result.dashboard.summary.seasonYear
        })
      ]);
      const transition = result.seasonTransition;
      const offseasonReview = result.offseasonReview;
      const refreshIncomplete =
        leagueRefresh.status === "rejected" ||
        leagueMemoryRefresh.status === "rejected" ||
        rosterRefresh.status === "rejected" ||
        postseasonRefresh.status === "rejected" ||
        programOperationsRefresh.status === "rejected" ||
        economyRefresh.status === "rejected" ||
        playerStatisticsRefresh.status === "rejected" ||
        (programOperationsRefresh.status === "fulfilled" &&
          programOperationsRefresh.value.programs === undefined) ||
        (economyRefresh.status === "fulfilled" &&
          economyRefresh.value.economy === undefined);
      const transitionMessage =
        transition === undefined
          ? undefined
          : `Season ${transition.completedSeasonYear} archived. Welcome to ${transition.nextSeasonYear}; ${transition.postseasonGamesSimulated} postseason games resolved and offseason systems reset.`;
      const offseasonReviewMessage =
        offseasonReview === undefined
          ? undefined
          : `${offseasonReview.seasonYear} postseason is complete after ${offseasonReview.postseasonGamesSimulated} games. Review the offseason checklist, then start ${offseasonReview.seasonYear + 1}.`;
      const resultMessage =
        transitionMessage ??
        offseasonReviewMessage ??
        (result.advanced
          ? `Advanced to day ${result.toDay}; stopped for ${result.stoppedFor}.`
          : result.stoppedFor === "postseason-game"
            ? `Advance stopped at postseason game ${result.blockedByGameId ?? "unknown"}.`
            : `Advance stopped at scheduled game ${result.blockedByGameId ?? "unknown"}.`);
      const refreshMessage = refreshIncomplete
        ? `${resultMessage} The calendar change is saved; one supporting view could not refresh yet.`
        : resultMessage;
      setDynastyRuntime((current) => ({
        ...current,
        status: "ready",
        summary: result.dashboard.summary,
        dashboard: result.dashboard,
        ...(leagueRefresh.status === "fulfilled"
          ? { league: leagueRefresh.value.league }
          : {}),
        ...(leagueMemoryRefresh.status === "fulfilled"
          ? { leagueMemory: leagueMemoryRefresh.value.authority }
          : {}),
        ...(rosterRefresh.status === "fulfilled"
          ? { roster: rosterRefresh.value.roster }
          : {}),
        ...(postseasonRefresh.status === "fulfilled"
          ? {
              tournament: postseasonRefresh.value.tournament,
              historyIndex: postseasonRefresh.value.historyIndex,
              ...(postseasonRefresh.value.selectedSeason === undefined
                ? {}
                : {
                    selectedSeason: postseasonRefresh.value.selectedSeason
                  })
            }
          : {}),
        ...(programOperationsRefresh.status === "fulfilled" &&
        programOperationsRefresh.value.programs !== undefined
          ? { programOperations: programOperationsRefresh.value.programs }
          : {}),
        ...(economyRefresh.status === "fulfilled" &&
        economyRefresh.value.economy !== undefined
          ? { economy: economyRefresh.value.economy }
          : {}),
        ...(playerStatisticsRefresh.status === "fulfilled"
          ? { playerStatistics: playerStatisticsRefresh.value }
          : {}),
        message: refreshMessage
      }));
      const stopMessage =
        result.stoppedFor === "scheduled-game" ||
        result.stoppedFor === "postseason-game"
          ? `Stopped safely at game ${result.blockedByGameId ?? result.dashboard.advanceBlockedByGameId ?? "unknown"}. Choose how to play.`
          : `Advanced to day ${result.toDay}; stopped for ${result.stoppedFor.replaceAll("-", " ")}.`;
      setCalendarAction({
        status: "idle",
        message: refreshIncomplete
          ? `${transitionMessage ?? offseasonReviewMessage ?? stopMessage} One or more program pages are still updating. Try again after roster, league, postseason, program, and finance finish loading.`
          : (transitionMessage ?? offseasonReviewMessage ?? stopMessage),
        ...(offseasonReview === undefined ? {} : { offseasonReview }),
        ...(transition === undefined ? {} : { seasonTransition: transition })
      });
      if (
        (result.stoppedFor === "scheduled-game" ||
          result.stoppedFor === "postseason-game") &&
        (result.blockedByGameId ?? result.dashboard.advanceBlockedByGameId) !==
          undefined
      ) {
        setPreviewGameId(
          result.blockedByGameId ?? result.dashboard.advanceBlockedByGameId
        );
        dispatch({ type: "navigate", route: "live-game" });
      }
    } catch (error) {
      setCalendarAction({
        status: "error",
        message: boundaryErrorMessage(
          error,
          "Calendar advance failed without changing the save."
        )
      });
    }
  }

  async function loadLeagueMemoryPage(
    input: LeagueMemoryPageInput
  ): Promise<LeagueMemoryPage> {
    const api = desktopApi();
    if (api === undefined || typeof api.loadLeagueMemoryPage !== "function") {
      throw new Error("League history pages are unavailable in this build.");
    }
    const cacheKey = [
      dynastyRuntime.leagueMemory?.revision ?? 0,
      dynastyRuntime.leagueMemory?.authoritativeDigest ?? "no-authority",
      input.seasonId,
      input.kind ?? "all",
      input.cursor ?? "first"
    ].join(":");
    const cached = leagueMemoryPageCache.current.get(cacheKey);
    if (cached !== undefined) return cached;
    const pending = leagueMemoryPageRequests.current.get(cacheKey);
    if (pending !== undefined) return pending;
    const request = api
      .loadLeagueMemoryPage({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("league-memory-page"),
        seasonId: input.seasonId,
        ...(input.kind === undefined ? {} : { kind: input.kind }),
        ...(input.cursor === undefined ? {} : { cursor: input.cursor }),
        limit: 100
      })
      .then((result) => {
        leagueMemoryPageCache.current.set(cacheKey, result.page);
        if (leagueMemoryPageCache.current.size > 12) {
          const oldestKey = leagueMemoryPageCache.current.keys().next().value;
          if (oldestKey !== undefined) {
            leagueMemoryPageCache.current.delete(oldestKey);
          }
        }
        setDynastyRuntime((current) => ({
          ...current,
          leagueMemory:
            current.leagueMemory !== undefined &&
            current.leagueMemory.revision > result.page.authority.revision
              ? current.leagueMemory
              : result.page.authority
        }));
        return result.page;
      })
      .finally(() => leagueMemoryPageRequests.current.delete(cacheKey));
    leagueMemoryPageRequests.current.set(cacheKey, request);
    return request;
  }

  function setLiveGameMode(mode: GameExperienceMode): void {
    setLiveGameRuntime((current) => ({
      ...current,
      mode,
      status: current.status === "error" ? "idle" : current.status,
      message:
        current.session === undefined
          ? `${mode === "liveCoach" ? "Live coach" : mode} mode selected.`
          : current.message
    }));
  }

  function openUpcomingGame(gameId: string): void {
    const game = dynastyRuntime.dashboard?.upcomingGames.find(
      (candidate) => candidate.gameId === gameId
    );
    if (game === undefined) return;
    const seasonId = dynastyRuntime.dashboard?.summary.seasonId;
    const returnRoute =
      state.route === "live-game" ? "week-dashboard" : state.route;
    liveGameBoundaryCounts.current = { finish: 0, start: 0 };
    liveGameIdentityWitness.current = {};
    setGameSourceRoute(returnRoute);
    if (seasonId !== undefined) {
      writeStoredGameDestination({
        view: "preview",
        gameId: game.gameId,
        seasonId,
        returnRoute
      });
      setStoredGameDestinationWitness(`preview:${seasonId}:${game.gameId}`);
    }
    setPreviewGameId(game.gameId);
    if (
      liveGameRuntime.session === undefined ||
      liveGameRuntime.session.persisted
    ) {
      setLiveGameRuntime((current) => ({
        ...current,
        status: "idle",
        events: [],
        session: undefined,
        analytics: undefined,
        analyticsRequest: undefined,
        message:
          dynastyRuntime.dashboard?.advanceBlockedByGameId === game.gameId
            ? `${game.opponentName} is stopped at tipoff. Choose Instant, Watch, or Live Coach.`
            : `${game.opponentName} is scheduled for day ${game.day}. Advance the calendar to make it playable.`
      }));
    }
    dispatch({ type: "navigate", route: "live-game" });
  }

  async function startAuthoritativeLiveGame(): Promise<void> {
    const api = desktopApi();
    const programId = dynastyRuntime.dashboard?.program.id;
    const launch = resolveLiveGameLaunch(
      dynastyRuntime.dashboard,
      previewGameId
    );
    const targetGameId = launch.playableGameId;
    if (api === undefined || programId === undefined) {
      return;
    }
    if (targetGameId === undefined) {
      setLiveGameRuntime((current) => ({
        ...current,
        status: "error",
        message:
          launch.blockReason ??
          "This matchup cannot be started from the current schedule state."
      }));
      return;
    }
    if (!claimLiveGameAction(liveGameActionInFlight)) return;
    const mode = liveGameRuntime.mode;
    setLiveGameRuntime((current) => ({
      ...current,
      status: "busy",
      events: [],
      session: undefined,
      analytics: undefined,
      analyticsRequest: undefined,
      message: `Starting ${mode === "liveCoach" ? "live coach" : mode} session…`
    }));
    try {
      liveGameBoundaryCounts.current.start += 1;
      const result = await api.startLiveGameSession({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("live-start"),
        programId,
        gameId: targetGameId,
        mode
      });
      assertStartedLiveGameIdentity(result.session, targetGameId);
      liveGameIdentityWitness.current.sessionGameId =
        result.session.game.gameId;
      if (mode === "instant") {
        await persistCompletedInstantSession(
          result,
          persistAuthoritativeLiveGame
        );
        return;
      }
      setLiveGameRuntime((current) => ({
        ...current,
        status: result.session.status === "complete" ? "complete" : "active",
        events: result.events,
        session: result.session,
        message:
          result.session.status === "complete"
            ? "The deterministic game is complete. Save the final to update the season."
            : `${result.session.game.home.shortName} vs ${result.session.game.away.shortName} is ready.`
      }));
    } catch (error) {
      setLiveGameRuntime((current) => ({
        ...current,
        status: "error",
        message: boundaryErrorMessage(
          error,
          "The live game session could not be started safely."
        )
      }));
    } finally {
      releaseLiveGameAction(liveGameActionInFlight);
    }
  }

  async function advanceAuthoritativeLiveGame(): Promise<void> {
    const api = desktopApi();
    const session = liveGameRuntime.session;
    if (api === undefined || session === undefined) {
      return;
    }
    if (!claimLiveGameAction(liveGameActionInFlight)) return;
    setLiveGameRuntime((current) => ({
      ...current,
      status: "busy",
      message:
        session.mode === "watch"
          ? "Revealing the next deterministic segment…"
          : "Advancing to the next declared checkpoint…"
    }));
    try {
      const result = await api.advanceLiveGameSession({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("live-advance"),
        sessionId: session.sessionId,
        expectedSnapshotDigest: session.snapshotDigest,
        checkpointBatches: session.mode === "watch" ? 4 : 1
      });
      setLiveGameRuntime((current) => ({
        ...current,
        status: result.session.status === "complete" ? "complete" : "active",
        events: [...current.events, ...result.events].slice(-512),
        session: result.session,
        message:
          result.session.status === "awaitingCommand"
            ? "Checkpoint reached. Live coach tactics are available."
            : result.session.status === "complete"
              ? "Final event revealed. Save the final to update the season."
              : "Game advanced."
      }));
    } catch (error) {
      setLiveGameRuntime((current) => ({
        ...current,
        status: "error",
        message: boundaryErrorMessage(
          error,
          "Playback could not advance safely."
        )
      }));
    } finally {
      releaseLiveGameAction(liveGameActionInFlight);
    }
  }

  async function applyAuthoritativeTactic(
    command: LiveTacticalCommand,
    label: string
  ): Promise<void> {
    const api = desktopApi();
    const session = liveGameRuntime.session;
    if (api === undefined || session === undefined) {
      return;
    }
    if (!claimLiveGameAction(liveGameActionInFlight)) return;
    setLiveGameRuntime((current) => ({
      ...current,
      status: "busy",
      message: `Applying ${label} at the declared checkpoint…`
    }));
    try {
      const result = await api.applyLiveGameCommand({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("live-command"),
        sessionId: session.sessionId,
        expectedSnapshotDigest: session.snapshotDigest,
        commandId: nextRequestId("live-tactic"),
        command
      });
      setLiveGameRuntime((current) => ({
        ...current,
        status: "active",
        session: result.session,
        message: `${label} applied for the next possession.`
      }));
    } catch (error) {
      setLiveGameRuntime((current) => ({
        ...current,
        status: "error",
        message: boundaryErrorMessage(
          error,
          `${label} was rejected without changing the session.`
        )
      }));
    } finally {
      releaseLiveGameAction(liveGameActionInFlight);
    }
  }

  async function substituteAuthoritativePlayers(): Promise<void> {
    const session = liveGameRuntime.session;
    if (session === undefined) {
      return;
    }
    const controlledPlayers = session.players.filter(
      (player) => player.programId === session.controlledProgramId
    );
    const playerOut = controlledPlayers
      .filter((player) => player.onFloor)
      .toSorted((left, right) => right.fatigue - left.fatigue)[0];
    const playerIn = controlledPlayers
      .filter((player) => !player.onFloor && player.personalFouls < 5)
      .toSorted((left, right) => left.fatigue - right.fatigue)[0];
    if (playerOut === undefined || playerIn === undefined) {
      setLiveGameRuntime((current) => ({
        ...current,
        status: "error",
        message: "No legal fatigue-based substitution is available."
      }));
      return;
    }
    await applyAuthoritativeTactic(
      {
        kind: "substitute",
        playerOutId: playerOut.playerId,
        playerInId: playerIn.playerId
      },
      `${playerIn.displayName} for ${playerOut.displayName}`
    );
  }

  async function changeAuthoritativeCoverage(): Promise<void> {
    const session = liveGameRuntime.session;
    const controlledTeam =
      session?.home.programId === session?.controlledProgramId
        ? session?.home
        : session?.away;
    if (controlledTeam === undefined) {
      return;
    }
    const defense =
      controlledTeam.strategy.defense === "standardMan"
        ? "dropCoverage"
        : controlledTeam.strategy.defense === "dropCoverage"
          ? "twoThreeZone"
          : "standardMan";
    await applyAuthoritativeTactic(
      { kind: "setDefensiveCoverage", defense },
      `Coverage: ${defense === "dropCoverage" ? "Drop" : defense === "twoThreeZone" ? "2–3 zone" : "Man-to-man"}`
    );
  }

  async function changeAuthoritativeTempo(): Promise<void> {
    const session = liveGameRuntime.session;
    const controlledTeam =
      session?.home.programId === session?.controlledProgramId
        ? session?.home
        : session?.away;
    if (controlledTeam === undefined) {
      return;
    }
    const pace =
      controlledTeam.strategy.pace === "deliberate"
        ? "balanced"
        : controlledTeam.strategy.pace === "balanced"
          ? "fast"
          : "deliberate";
    await applyAuthoritativeTactic(
      { kind: "setTempo", pace },
      `tempo to ${pace}`
    );
  }

  async function persistAuthoritativeLiveGame(
    session: NonNullable<LiveGameRuntimeState["session"]>,
    startedEvents?: LiveGameRuntimeState["events"]
  ): Promise<void> {
    const api = desktopApi();
    if (api === undefined) return;
    setLiveGameRuntime((current) => ({
      ...current,
      status: "busy",
      ...(startedEvents === undefined ? {} : { events: startedEvents }),
      session,
      analytics: undefined,
      message:
        session.mode === "instant"
          ? "Instant simulation complete. Saving the final…"
          : "Finalizing analytics and atomically updating the season…"
    }));
    try {
      liveGameBoundaryCounts.current.finish += 1;
      const returnRoute = resolveLiveGameReturnRoute(
        gameSourceRoute,
        liveGameRuntime.analyticsRequest
      );
      const result = await finishPersistedLiveGame({
        boundary: api,
        session,
        nextRequestId,
        hydrateDynasty,
        onPersisted: (persistedSession, analytics) => {
          liveGameIdentityWitness.current.analyticsGameId =
            analytics.game.gameId;
          writeStoredGameDestination({
            view: "recap",
            gameId: analytics.game.gameId,
            seasonId: analytics.game.seasonId,
            returnRoute
          });
          setStoredGameDestinationWitness(
            `recap:${analytics.game.seasonId}:${analytics.game.gameId}`
          );
          setGameSourceRoute(returnRoute);
          setLiveGameRuntime((current) => ({
            ...current,
            status: "complete",
            session: persistedSession,
            analytics,
            message: "Final saved. Refreshing the schedule…"
          }));
        }
      });
      if (!result.hydrated) {
        setLiveGameRuntime((current) => ({
          ...current,
          status: "error",
          message:
            "The final was saved, but the updated schedule could not be reloaded."
        }));
        return;
      }
      setLiveGameRuntime((current) =>
        completedLiveGameRecapState(current, result.analytics)
      );
      setDynastyRuntime((current) => ({
        ...current,
        message: "Final saved; schedule and record refreshed."
      }));
      setCalendarAction({
        status: "idle",
        message: "Final saved; the next safe-event advance is ready."
      });
    } catch (error) {
      setLiveGameRuntime((current) => ({
        ...current,
        status: "error",
        message: boundaryErrorMessage(
          error,
          "The game was not saved; the season is unchanged."
        )
      }));
    }
  }

  async function finishAuthoritativeLiveGame(): Promise<void> {
    const session = liveGameRuntime.session;
    if (session === undefined || !claimLiveGameAction(liveGameActionInFlight))
      return;
    try {
      await persistAuthoritativeLiveGame(session);
    } finally {
      releaseLiveGameAction(liveGameActionInFlight);
    }
  }

  async function closeAuthoritativeLiveGame(): Promise<void> {
    const api = desktopApi();
    const session = liveGameRuntime.session;
    const returnRoute = resolveLiveGameReturnRoute(
      gameSourceRoute,
      liveGameRuntime.analyticsRequest
    );
    if (api === undefined) {
      return;
    }
    if (!claimLiveGameAction(liveGameActionInFlight)) return;
    try {
      if (session === undefined) {
        setLiveGameRuntime((current) => ({
          status: "idle",
          mode: current.mode,
          events: [],
          analyticsRequest: undefined,
          message: "Game recap closed."
        }));
        clearStoredGameDestination();
        setStoredGameDestinationWitness(undefined);
        setGameSourceRoute(undefined);
        dispatch({ type: "navigate", route: returnRoute });
        return;
      }
      setLiveGameRuntime((current) => ({
        ...current,
        status: "busy",
        message: session.persisted
          ? "Closing the saved game…"
          : "Cancelling this game…"
      }));
      try {
        await api.closeLiveGameSession({
          contractVersion: CONTRACT_VERSION,
          requestId: nextRequestId("live-close"),
          sessionId: session.sessionId,
          expectedSnapshotDigest: session.snapshotDigest,
          disposition: session.persisted ? "close" : "cancel"
        });
        setLiveGameRuntime((current) => ({
          status: "idle",
          mode: current.mode,
          events: [],
          analyticsRequest: undefined,
          message: session.persisted
            ? "Game closed. The final remains available from the schedule."
            : "Game cancelled without changing the season."
        }));
        clearStoredGameDestination();
        setStoredGameDestinationWitness(undefined);
        setGameSourceRoute(undefined);
        dispatch({ type: "navigate", route: returnRoute });
      } catch (error) {
        setLiveGameRuntime((current) => ({
          ...current,
          status: "error",
          message: boundaryErrorMessage(
            error,
            "The session could not be closed safely."
          )
        }));
      }
    } finally {
      releaseLiveGameAction(liveGameActionInFlight);
    }
  }

  async function openGameAnalytics(
    gameId: string | undefined,
    requestedSeasonId?: string,
    requestedReturnRoute?: RouteId
  ): Promise<void> {
    const api = desktopApi();
    const seasonId =
      requestedSeasonId ?? dynastyRuntime.dashboard?.summary.seasonId;
    if (api === undefined || gameId === undefined || seasonId === undefined) {
      return;
    }
    const requestToken = gameAnalyticsRequestToken.current + 1;
    gameAnalyticsRequestToken.current = requestToken;
    const returnRoute =
      requestedReturnRoute ??
      (state.route === "live-game"
        ? (liveGameRuntime.analyticsRequest?.returnRoute ?? "live-game")
        : state.route);
    setGameSourceRoute(returnRoute);
    writeStoredGameDestination({
      view: "recap",
      gameId,
      seasonId,
      returnRoute
    });
    setStoredGameDestinationWitness(`recap:${seasonId}:${gameId}`);
    setLiveGameRuntime((current) =>
      beginGameAnalyticsRequest(current, { gameId, seasonId, returnRoute })
    );
    dispatch({ type: "navigate", route: "live-game" });
    try {
      const result = await api.getGameAnalytics({
        contractVersion: CONTRACT_VERSION,
        requestId: nextRequestId("live-analytics"),
        gameId,
        seasonId,
        playByPlayOffset: 0,
        playByPlayLimit: 100
      });
      if (gameAnalyticsRequestToken.current !== requestToken) return;
      if (
        result.analytics.game.gameId !== gameId ||
        result.analytics.game.seasonId !== seasonId
      ) {
        throw new TypeError("live-game-recap-identity-mismatch");
      }
      const analytics = await latestGameLog(
        api,
        result.analytics,
        nextRequestId
      );
      if (gameAnalyticsRequestToken.current !== requestToken) return;
      liveGameIdentityWitness.current.analyticsGameId = analytics.game.gameId;
      setLiveGameRuntime((current) => ({
        ...current,
        status: "complete",
        events: [],
        session: undefined,
        analytics,
        message: "Game recap loaded."
      }));
    } catch (error) {
      if (gameAnalyticsRequestToken.current !== requestToken) return;
      setLiveGameRuntime((current) => ({
        ...current,
        status: "error",
        message: boundaryErrorMessage(
          error,
          "This saved-game recap could not be loaded."
        )
      }));
    }
  }

  async function openLatestGameAnalytics(): Promise<void> {
    await openGameAnalytics(dynastyRuntime.dashboard?.recentGames[0]?.gameId);
  }

  async function loadPlayerStatisticsSeason(
    season: number,
    scope: "archived" | "current"
  ): Promise<void> {
    const api = desktopApi();
    const control = dynastyRuntime.summary?.control;
    const programId =
      control?.configured === true ? control.programId : undefined;
    if (api === undefined || programId === undefined) {
      return;
    }
    try {
      const playerStatistics = await createPlayerSeasonStatisticsLoader(
        api,
        () => nextRequestId("player-statistics-season")
      )({
        minimumGames: 1,
        programId,
        scope,
        season
      });
      setDynastyRuntime((current) => ({
        ...current,
        playerStatistics,
        message: `${season} ${scope} player record book loaded from saved game results.`
      }));
    } catch (error) {
      setDynastyRuntime((current) => ({
        ...current,
        message: boundaryErrorMessage(
          error,
          `The ${season} player record book could not be loaded safely.`
        )
      }));
    }
  }

  useEffect(() => {
    if (!didHydrate.current && desktopApi() !== undefined) {
      didHydrate.current = true;
      void hydrateDynasty();
    }
  }, []);

  useEffect(() => {
    if (
      didRestoreGameDestination.current ||
      dynastyRuntime.status !== "ready" ||
      restoredGameDestination?.view !== "recap"
    ) {
      return;
    }
    didRestoreGameDestination.current = true;
    void openGameAnalytics(
      restoredGameDestination.gameId,
      restoredGameDestination.seasonId,
      restoredGameDestination.returnRoute
    );
  }, [dynastyRuntime.status, restoredGameDestination]);

  useEffect(() => {
    if (state.route !== "live-game") {
      clearStoredGameDestination();
      setGameSourceRoute(undefined);
    }
  }, [state.route]);

  useEffect(() => {
    const authority = dynastyRuntime.leagueMemory;
    if (dynastyRuntime.status !== "ready" || authority === undefined) return;
    void Promise.allSettled([
      loadLeagueMemoryPage({
        kind: "final",
        seasonId: authority.currentSeasonId
      }),
      loadLeagueMemoryPage({ seasonId: authority.currentSeasonId })
    ]);
  }, [
    dynastyRuntime.leagueMemory?.currentSeasonId,
    dynastyRuntime.leagueMemory?.sourceSeasonRevision,
    dynastyRuntime.status
  ]);

  useEffect(() => {
    const api = desktopApi();
    const seasonId = dynastyRuntime.summary?.seasonId;
    if (
      state.route !== "scores" ||
      dynastyRuntime.status !== "ready" ||
      dynastyRuntime.leagueMemory !== undefined ||
      seasonId === undefined ||
      typeof api?.loadLeagueMemoryPage !== "function"
    ) {
      return;
    }
    void loadLeagueMemoryPage({ kind: "final", seasonId }).catch(
      () => undefined
    );
  }, [
    dynastyRuntime.leagueMemory,
    dynastyRuntime.status,
    dynastyRuntime.summary?.seasonId,
    state.route
  ]);

  useLayoutEffect(() => {
    if (previousRoute.current !== state.route) {
      workboardRef.current?.scrollTo({ top: 0 });
      headingRef.current?.focus({ preventScroll: true });
      previousRoute.current = state.route;
    }
  }, [state.route]);

  function handleNavigationKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (
      event.key !== "ArrowDown" &&
      event.key !== "ArrowUp" &&
      event.key !== "ArrowRight" &&
      event.key !== "ArrowLeft" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    event.preventDefault();
    const currentIndex = navigationRefs.current.findIndex(
      (button) => button === event.target
    );
    const lastIndex = navigableSidebarItems.length - 1;
    const nextIndex =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? lastIndex
          : event.key === "ArrowDown" || event.key === "ArrowRight"
            ? (currentIndex + 1 + navigableSidebarItems.length) %
              navigableSidebarItems.length
            : (currentIndex - 1 + navigableSidebarItems.length) %
              navigableSidebarItems.length;
    navigationRefs.current[nextIndex]?.focus();
  }

  const teamTabs: ReadonlyArray<HeaderTab> = [
    {
      label: "Roster",
      active: state.route === "my-team" || state.route === "roster",
      route: "my-team"
    },
    {
      label: "Rotation",
      active: state.route === "rotation",
      route: "rotation"
    },
    {
      label: "Game Plan",
      active: state.route === "game-plan",
      route: "game-plan"
    },
    {
      label: "Playbook",
      active: state.route === "schemes",
      route: "schemes"
    },
    {
      label: "Practice",
      active: state.route === "practice-development",
      route: "practice-development"
    }
  ];
  const programTabs: ReadonlyArray<HeaderTab> = [
    {
      label: "Overview",
      active: state.route === "program-overview",
      route: "program-overview"
    },
    {
      label: "Staff & Career",
      active: state.route === "staff",
      route: "staff"
    },
    {
      label: "Retention",
      active: state.route === "nil-retention",
      route: "nil-retention"
    },
    {
      label: "Facilities",
      active: state.route === "facilities",
      route: "facilities"
    },
    {
      label: "Finance",
      active: state.route === "finances-boosters",
      route: "finances-boosters"
    },
    {
      label: "Schedule",
      active: state.route === "schedule",
      route: "schedule"
    }
  ];
  const leagueTabs: ReadonlyArray<HeaderTab> = [
    {
      label: "Overview",
      active: state.route === "league-overview",
      route: "league-overview"
    },
    { label: "Scores", active: state.route === "scores", route: "scores" },
    {
      label: "Standings",
      active: state.route === "standings",
      route: "standings"
    },
    {
      label: "Rankings",
      active: state.route === "rankings",
      route: "rankings"
    },
    {
      label: "Statistics",
      active: state.route === "statistics",
      route: "statistics"
    },
    {
      label: "Tournament",
      active: state.route === "national-tournament",
      route: "national-tournament"
    },
    {
      label: "Programs",
      active: state.route === "programs",
      route: "programs"
    }
  ];
  const headerTabs: ReadonlyArray<HeaderTab> =
    state.route === "week-dashboard" || state.route === "inbox-news"
      ? [
          {
            label: "Today",
            active: state.route === "week-dashboard",
            route: "week-dashboard"
          },
          {
            label: "Inbox",
            active: state.route === "inbox-news",
            route: "inbox-news"
          }
        ]
      : state.route === "my-team" ||
          state.route === "roster" ||
          state.route === "rotation" ||
          state.route === "game-plan" ||
          state.route === "schemes" ||
          state.route === "practice-development"
        ? teamTabs
        : state.route === "recruiting"
          ? [{ label: "Board", active: true }]
          : state.route === "live-game"
            ? [{ label: "Gamecast", active: true }]
            : state.route === "program-overview" ||
                state.route === "staff" ||
                state.route === "nil-retention" ||
                state.route === "facilities" ||
                state.route === "finances-boosters" ||
                state.route === "schedule"
              ? programTabs
              : state.route === "league-overview" ||
                  state.route === "programs" ||
                  state.route === "program-detail" ||
                  state.route === "scores" ||
                  state.route === "standings" ||
                  state.route === "rankings" ||
                  state.route === "statistics" ||
                  state.route === "national-tournament"
                ? leagueTabs
                : state.route === "history" || state.route === "leaderboards"
                  ? [
                      {
                        label: "History",
                        active: state.route === "history",
                        route: "history"
                      },
                      {
                        label: "Records",
                        active: state.route === "leaderboards",
                        route: "leaderboards"
                      }
                    ]
                  : state.route === "settings"
                    ? [{ label: "Save & Recovery", active: true }]
                    : [{ label: "Overview", active: true }];
  const activeHeaderTab =
    headerTabs.find((tab) => tab.active) ?? headerTabs[0]!;
  const dueLiveGameId = dynastyRuntime.dashboard?.advanceBlockedByGameId;
  const liveGameLaunch = resolveLiveGameLaunch(
    dynastyRuntime.dashboard,
    previewGameId
  );
  const previewGame = liveGameLaunch.previewGame;
  const playableLiveGameId = liveGameLaunch.playableGameId;
  const latestCompletedGameId =
    dynastyRuntime.dashboard?.recentGames[0]?.gameId;
  const liveGameRecapOpen =
    state.route === "live-game" && liveGameRuntime.analytics !== undefined;
  const liveGameWorkspaceOpen = state.route === "live-game";
  const liveGameInProgress =
    liveGameWorkspaceOpen &&
    liveGameRuntime.session !== undefined &&
    liveGameRuntime.analytics === undefined;
  const headerActions: ReadonlyArray<HeaderAction> =
    state.route === "week-dashboard"
      ? [
          {
            kind: "text",
            label:
              dynastyRuntime.status === "demo"
                ? "Schedule demo"
                : "Open schedule",
            onClick: () => dispatch({ type: "navigate", route: "schedule" })
          }
        ]
      : state.route === "my-team" || state.route === "roster"
        ? [
            {
              kind: "primary",
              label: "Open Rotation",
              onClick: () => dispatch({ type: "navigate", route: "rotation" })
            }
          ]
        : state.route === "rotation"
          ? [
              {
                kind: "text",
                label: "Back to matchup",
                onClick: () =>
                  dispatch({ type: "navigate", route: "week-dashboard" })
              },
              {
                kind: "primary",
                label: "Continue to game plan",
                onClick: () =>
                  dispatch({ type: "navigate", route: "game-plan" })
              }
            ]
          : state.route === "game-plan"
            ? [
                {
                  kind: "text",
                  label: "Back to matchup",
                  onClick: () =>
                    dispatch({ type: "navigate", route: "week-dashboard" })
                },
                {
                  kind: "primary",
                  label: "Choose game mode",
                  onClick: () =>
                    dispatch({ type: "navigate", route: "live-game" })
                }
              ]
            : state.route === "practice-development"
              ? [
                  {
                    kind: "text",
                    label: "Back to matchup",
                    onClick: () =>
                      dispatch({
                        type: "navigate",
                        route: "week-dashboard"
                      })
                  },
                  {
                    kind: "primary",
                    label: "Review rotations",
                    onClick: () =>
                      dispatch({ type: "navigate", route: "rotation" })
                  }
                ]
              : state.route === "recruiting"
                ? []
                : state.route === "nil-retention" ||
                    state.route === "finances-boosters"
                  ? []
                  : state.route === "live-game"
                    ? []
                    : [];
  const controlledProgramId =
    dynastyRuntime.summary?.control.configured === true
      ? dynastyRuntime.summary.control.programId
      : undefined;
  const activeProgram =
    dynastyRuntime.dashboard?.program ??
    dynastyRuntime.roster?.program ??
    dynastyRuntime.programs.find(
      (program) => program.id === controlledProgramId
    );
  const seasonSummary = dynastyRuntime.summary;
  const availablePlayerSeasons = [
    ...(seasonSummary === undefined
      ? []
      : [
          {
            label: `${seasonSummary.seasonYear} · Current season`,
            scope: "current" as const,
            season: seasonSummary.seasonYear
          }
        ]),
    ...(dynastyRuntime.historyIndex?.seasons ?? [])
      .filter((season) => season.status === "archived")
      .toSorted((left, right) => right.seasonYear - left.seasonYear)
      .map((season) => ({
        label: `${season.seasonYear} · Archived season`,
        scope: "archived" as const,
        season: season.seasonYear
      }))
  ].filter(
    (candidate, index, candidates) =>
      candidates.findIndex(
        (other) =>
          other.scope === candidate.scope && other.season === candidate.season
      ) === index
  );
  const runtimeIsDemo = dynastyRuntime.status === "demo";
  const runtimeIsReady = dynastyRuntime.status === "ready";
  const programDetailProgram = (
    runtimeIsDemo ? demoLeaguePrograms : dynastyRuntime.programs
  ).find((program) => program.id === state.programDetailProgramId);
  const programDetailLeague = runtimeIsDemo
    ? demoLeagueSnapshot
    : dynastyRuntime.league;
  const seasonIsArchived = seasonSummary?.phase === "seasonArchive";
  const offseasonReview = calendarAction.offseasonReview;
  const controlledStanding = dynastyRuntime.league?.conferences
    .flatMap((conference) => conference.entries)
    .find((entry) => entry.programId === activeProgram?.id);
  const opponentProgram = dynastyRuntime.programs.find(
    (program) => program.id === previewGame?.opponentProgramId
  );
  const opponentStanding = dynastyRuntime.league?.conferences
    .flatMap((conference) => conference.entries)
    .find((entry) => entry.programId === opponentProgram?.id);
  const allocatedMinutes =
    dynastyRuntime.roster?.assignments.reduce(
      (total, assignment) => total + assignment.totalMinutes,
      0
    ) ?? 0;
  const availablePlayers =
    dynastyRuntime.roster?.players.filter((player) => player.canCompete)
      .length ?? 0;
  const unavailablePlayers =
    dynastyRuntime.roster?.players.filter((player) => !player.canCompete)
      .length ?? 0;
  const strategySaveKind: StrategySaveStateKind =
    gamePlanRuntime.status === "idle" || gamePlanRuntime.status === "loading"
      ? "clean"
      : gamePlanRuntime.status;
  const pregameRoute: PregameRouteId | undefined =
    state.route === "week-dashboard" ||
    state.route === "rotation" ||
    state.route === "game-plan" ||
    state.route === "live-game"
      ? state.route
      : undefined;
  const pregamePlanState: PregamePlanState =
    gamePlanRuntime.status === "idle"
      ? "unopened"
      : gamePlanRuntime.status === "loading"
        ? "loading"
        : gamePlanRuntime.status === "dirty"
          ? "dirty"
          : gamePlanRuntime.status === "saving"
            ? "saving"
            : gamePlanRuntime.status === "clean" ||
                gamePlanRuntime.status === "saved"
              ? gamePlanRuntime.gamePlan?.persisted === true
                ? "saved"
                : "review"
              : "review";

  useEffect(() => {
    if (
      (state.route !== "game-plan" && state.route !== "schemes") ||
      !runtimeIsReady ||
      activeProgram === undefined ||
      seasonSummary === undefined
    ) {
      return;
    }
    const targetGameId =
      gamePlanScope === "matchup"
        ? (dynastyRuntime.dashboard?.nextGame?.gameId ?? null)
        : null;
    if (
      gamePlanRuntime.gamePlan?.programId === activeProgram.id &&
      gamePlanRuntime.gamePlan.seasonId === seasonSummary.seasonId &&
      gamePlanRuntime.gamePlan.gameId === targetGameId
    ) {
      return;
    }
    void loadAuthoritativeGamePlan();
  }, [
    activeProgram?.id,
    gamePlanRuntime.gamePlan?.programId,
    gamePlanRuntime.gamePlan?.seasonId,
    gamePlanRuntime.gamePlan?.gameId,
    gamePlanScope,
    dynastyRuntime.dashboard?.nextGame?.gameId,
    runtimeIsReady,
    seasonSummary?.seasonId,
    state.route
  ]);

  return (
    <div
      className="app-shell ia-shell"
      data-program-theme={activeProgram?.id ?? "north-harbor"}
      data-route={state.route}
      style={
        {
          "--program-accent": activeProgram?.primaryColor ?? "#F06418",
          "--program-secondary": activeProgram?.secondaryColor ?? "#2F789D",
          "--program-logo-bg": activeProgram?.secondaryColor ?? "#102A3B",
          "--program-selection":
            activeProgram === undefined
              ? "rgba(240, 100, 24, 0.14)"
              : `${activeProgram.primaryColor}24`
        } as React.CSSProperties
      }
    >
      <a className="skip-link" href="#main-workspace">
        Skip to main workspace
      </a>
      <aside
        aria-label="Application navigation"
        className="command-rail"
        onKeyDown={handleNavigationKeyDown}
      >
        <div className="sidebar-brand" aria-label="CBB Coach">
          <span>
            <strong>CBB Dynasty</strong>
            <small>Basketball operations</small>
          </span>
          <span className="sidebar-brand__edition">25</span>
        </div>
        <div
          aria-label="Active program"
          className="sidebar-program"
          role="group"
        >
          <ProgramMark
            className="sidebar-program__mark"
            decorative
            displayName={
              activeProgram?.locationName ??
              (runtimeIsDemo ? "Preview program" : "CBB Dynasty")
            }
            programId={activeProgram?.id}
          />
          <div className="sidebar-program__copy">
            <span className="sidebar-program__eyebrow">Current program</span>
            <strong>
              {activeProgram?.shortName ??
                (runtimeIsDemo ? "Exhibition save" : "Unassigned")}
            </strong>
            <div className="sidebar-program__record">
              {dynastyRuntime.dashboard === undefined &&
              seasonSummary === undefined ? (
                <span>No record · No season</span>
              ) : (
                <>
                  <span>
                    {dynastyRuntime.dashboard === undefined
                      ? "No record"
                      : `${dynastyRuntime.dashboard.rank === undefined ? "" : `#${dynastyRuntime.dashboard.rank} · `}${dynastyRuntime.dashboard.wins}-${dynastyRuntime.dashboard.losses}`}
                  </span>
                  <span>
                    {seasonSummary === undefined
                      ? "No season"
                      : `${seasonSummary.seasonYear}`}
                  </span>
                </>
              )}
            </div>
            <small>
              {seasonSummary === undefined
                ? "Choose a program"
                : `Day ${seasonSummary.day} · ${seasonPhaseLabel(seasonSummary.phase)}`}
            </small>
            <div className="sidebar-program__coach">
              <CoachIdentity
                badge="HC"
                className="sidebar-coach-avatar"
                identityKey={
                  activeProgram === undefined
                    ? "unassigned-head-coach"
                    : `${activeProgram.id}:head-coach`
                }
                roleLabel={
                  activeProgram === undefined ? "Coach vacancy" : "Head coach"
                }
              />
            </div>
          </div>
        </div>
        <nav aria-label="Primary">
          {sidebarGroups.map((group) => (
            <section className="sidebar-group" key={group.label}>
              <h2>{group.label}</h2>
              {group.items.map((item) => {
                const active =
                  item.route === state.route ||
                  item.activeRoutes?.includes(state.route) === true;
                const rosterReviewCount =
                  dynastyRuntime.roster?.players.filter(
                    (player) => player.availability !== "available"
                  ).length ?? 0;
                const badge =
                  !runtimeIsDemo &&
                  item.route === "my-team" &&
                  rosterReviewCount > 0
                    ? String(rosterReviewCount)
                    : undefined;
                const navigationIndex = navigableSidebarItems.findIndex(
                  (candidate) => candidate.route === item.route
                );
                return (
                  <button
                    aria-current={active ? "page" : undefined}
                    aria-label={`${item.label}${
                      badge === undefined
                        ? ""
                        : `, ${badge} notification${badge === "1" ? "" : "s"}`
                    }`}
                    className={`sidebar-link${
                      active ? " sidebar-link--active" : ""
                    }`}
                    data-tooltip={item.label}
                    key={item.label}
                    onClick={() =>
                      item.route === undefined
                        ? undefined
                        : dispatch({ type: "navigate", route: item.route })
                    }
                    ref={(element) => {
                      navigationRefs.current[navigationIndex] = element;
                    }}
                    type="button"
                  >
                    <NavigationIcon
                      className="sidebar-link__icon"
                      name={item.route ?? item.code}
                    />
                    <span className="sidebar-link__label">{item.label}</span>
                    {badge !== undefined && badge !== "0" && (
                      <span
                        aria-hidden="true"
                        className={`notification-badge notification-badge--${
                          item.badgeTone ?? "neutral"
                        }`}
                      >
                        {badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </section>
          ))}
        </nav>
        <button
          aria-current={state.route === "settings" ? "page" : undefined}
          aria-label="Settings"
          className={`sidebar-link sidebar-settings${
            state.route === "settings" ? " sidebar-link--active" : ""
          }`}
          data-tooltip="Settings"
          onClick={() => dispatch({ type: "navigate", route: "settings" })}
          ref={(element) => {
            navigationRefs.current[navigableSidebarItems.length - 1] = element;
          }}
          type="button"
        >
          <NavigationIcon className="sidebar-link__icon" name="settings" />
          <span className="sidebar-link__label">Settings</span>
        </button>
        <div
          aria-atomic="true"
          aria-live="polite"
          className="rail-status"
          role="status"
        >
          <span
            className={`status-light${
              runtimeIsReady ? "" : " status-light--preview"
            }`}
            aria-hidden="true"
          />
          <div>
            <strong>
              {runtimeIsReady
                ? "Dynasty saved"
                : runtimeIsDemo
                  ? "Exhibition mode"
                  : dynastyRuntime.status === "empty"
                    ? "No save loaded"
                    : dynastyRuntime.status === "needs-control"
                      ? "Appointment required"
                      : dynastyRuntime.status === "error"
                        ? "Save unavailable"
                        : "Loading save"}
            </strong>
            <span>
              {runtimeIsReady ? "Autosave on" : dynastyRuntime.message}
            </span>
          </div>
        </div>
      </aside>

      <header className="season-strip">
        <div
          className="season-context"
          role="group"
          aria-label="Dynasty shortcuts"
        >
          <nav aria-label="Dynasty shortcuts" className="season-shortcuts">
            <button
              aria-current={
                state.route === "week-dashboard" ? "page" : undefined
              }
              onClick={() =>
                dispatch({ type: "navigate", route: "week-dashboard" })
              }
              type="button"
            >
              Dashboard
            </button>
            <button
              aria-label="Open inbox"
              aria-current={state.route === "inbox-news" ? "page" : undefined}
              onClick={() =>
                dispatch({ type: "navigate", route: "inbox-news" })
              }
              type="button"
            >
              Inbox
            </button>
          </nav>
          <button
            className="season-phase-button"
            onClick={() =>
              dispatch({ type: "navigate", route: "week-dashboard" })
            }
            type="button"
          >
            {seasonSummary === undefined
              ? runtimeIsDemo
                ? "Start an exhibition dynasty"
                : "Create your dynasty"
              : `Day ${seasonSummary.day}: ${seasonPhaseLabel(seasonSummary.phase)}`}
          </button>
        </div>
        <nav aria-label="Season tools" className="season-tools">
          <button
            aria-current={state.route === "scores" ? "page" : undefined}
            onClick={() => dispatch({ type: "navigate", route: "scores" })}
            type="button"
          >
            Scores
          </button>
          <button
            aria-current={state.route === "rankings" ? "page" : undefined}
            onClick={() => dispatch({ type: "navigate", route: "rankings" })}
            type="button"
          >
            Rankings
          </button>
          <button
            aria-current={state.route === "statistics" ? "page" : undefined}
            onClick={() => dispatch({ type: "navigate", route: "statistics" })}
            type="button"
          >
            Statistics
          </button>
        </nav>
        <div
          aria-atomic="true"
          aria-live="polite"
          className="advance-warning"
          role="status"
        >
          <span aria-hidden="true">
            {runtimeIsReady &&
            !seasonIsArchived &&
            offseasonReview === undefined
              ? "·"
              : "!"}
          </span>
          <div>
            <strong>
              {liveGameRecapOpen
                ? "Reviewing final"
                : liveGameInProgress
                  ? "Game in progress"
                  : liveGameWorkspaceOpen
                    ? "Game preview"
                    : offseasonReview !== undefined
                      ? "Offseason decisions"
                      : seasonIsArchived
                        ? `${seasonSummary?.seasonYear ?? "Season"} complete`
                        : runtimeIsReady
                          ? dueLiveGameId === undefined
                            ? "Ready to advance"
                            : "Game ready"
                          : runtimeIsDemo
                            ? "Exhibition preview"
                            : dynastyRuntime.status === "needs-control"
                              ? "Appointment required"
                              : "Dynasty not ready"}
            </strong>
            <small>
              {liveGameRecapOpen
                ? "Return to the dashboard when you are finished"
                : liveGameInProgress
                  ? "Use the game controls below"
                  : liveGameWorkspaceOpen
                    ? "Choose a mode below when the matchup is playable"
                    : offseasonReview !== undefined
                      ? `Review the year, then begin ${offseasonReview.seasonYear + 1}`
                      : seasonIsArchived
                        ? `Begin the ${(seasonSummary?.seasonYear ?? 0) + 1} season`
                        : runtimeIsReady
                          ? dueLiveGameId === undefined
                            ? "Advance to the next decision"
                            : "Choose instant, watch, or coach"
                          : runtimeIsDemo
                            ? "Create a dynasty to begin"
                            : dynastyRuntime.status === "needs-control"
                              ? "Choose a program to open week one"
                              : "Load or create a dynasty first"}
            </small>
          </div>
        </div>
        {!liveGameRecapOpen &&
          !liveGameWorkspaceOpen &&
          state.route !== "schedule" &&
          !(
            state.route === "week-dashboard" && dueLiveGameId !== undefined
          ) && (
            <button
              className="advance-button"
              disabled={!runtimeIsReady || calendarAction.status === "busy"}
              onClick={() => {
                if (offseasonReview !== undefined) {
                  void advanceAuthoritativeCalendar("commit");
                } else if (dueLiveGameId === undefined) {
                  void advanceAuthoritativeCalendar();
                } else {
                  openUpcomingGame(dueLiveGameId);
                }
              }}
              type="button"
            >
              {calendarAction.status === "busy"
                ? offseasonReview === undefined
                  ? "Advancing calendar…"
                  : "Committing offseason…"
                : offseasonReview !== undefined
                  ? `Start ${offseasonReview.seasonYear + 1}`
                  : seasonIsArchived
                    ? `Start ${(seasonSummary?.seasonYear ?? 0) + 1} season`
                    : dueLiveGameId === undefined
                      ? "Advance"
                      : "Choose how to play"}
              <span>
                {calendarAction.status === "busy"
                  ? "Please wait"
                  : offseasonReview !== undefined
                    ? "Finish offseason and open the new season"
                    : seasonIsArchived
                      ? "Open the new season"
                      : dueLiveGameId === undefined
                        ? "Next decision or game"
                        : "Instant · Watch · Live Coach"}
              </span>
            </button>
          )}
      </header>

      <section className="workspace">
        <main
          className="workboard"
          id="main-workspace"
          ref={workboardRef}
          tabIndex={-1}
        >
          <StandardPageHeader
            actions={headerActions}
            copyOverride={
              state.route === "new-dynasty" &&
              dynastyRuntime.status === "needs-control"
                ? {
                    kicker: "Dynasty setup",
                    title: "Choose a program",
                    description:
                      "Your league is ready. Choose the program you will control to open the first week."
                  }
                : state.route === "week-dashboard" &&
                    !runtimeIsDemo &&
                    !runtimeIsReady
                  ? dynastyRuntime.status === "loading"
                    ? {
                        kicker: "Dynasty save",
                        title: "Loading dynasty control.",
                        description:
                          "Loading your dynasty before opening the week."
                      }
                    : dynastyRuntime.status === "empty"
                      ? {
                          kicker: "Dynasty setup",
                          title: "Season operations start here.",
                          description:
                            "Create a league and choose a program before weekly operations can begin."
                        }
                      : dynastyRuntime.status === "needs-control"
                        ? {
                            kicker: "Coaching appointment",
                            title: "Choose a sideline to continue.",
                            description:
                              "The league is saved. Choose a program to open the first controlled week."
                          }
                        : {
                            kicker: "Dynasty save",
                            title: "Dynasty control is unavailable.",
                            description:
                              "The saved world could not be opened safely. Recovery remains available."
                          }
                  : undefined
            }
            headingRef={headingRef}
            onNavigate={(route) => dispatch({ type: "navigate", route })}
            route={state.route}
            tabs={headerTabs}
            weekDashboard={
              runtimeIsReady ? dynastyRuntime.dashboard : undefined
            }
          />
          <section
            aria-labelledby={tabId(state.route, activeHeaderTab.label)}
            className="route-tabpanel"
            id={`${state.route}-tabpanel`}
            role="tabpanel"
          >
            {runtimeIsReady &&
              pregameRoute !== undefined &&
              state.route !== "week-dashboard" &&
              !(
                state.route === "live-game" &&
                (liveGameRuntime.session !== undefined ||
                  liveGameRuntime.analytics !== undefined)
              ) &&
              activeProgram !== undefined &&
              dynastyRuntime.dashboard !== undefined &&
              previewGame !== undefined && (
                <PregameFunnel
                  activeRoute={pregameRoute}
                  allocatedMinutes={allocatedMinutes}
                  availablePlayers={availablePlayers}
                  controlledProgram={activeProgram}
                  controlledRecord={`${dynastyRuntime.dashboard.wins}–${dynastyRuntime.dashboard.losses}`}
                  gameIsAtCalendarGate={
                    dynastyRuntime.dashboard.advanceBlockedByGameId ===
                    previewGame.gameId
                  }
                  gamePlanRevision={gamePlanRuntime.gamePlan?.revision}
                  gamePlanState={pregamePlanState}
                  launchBlockReason={liveGameLaunch.blockReason}
                  nextGame={previewGame}
                  onNavigate={(route) => dispatch({ type: "navigate", route })}
                  opponent={opponentProgram}
                  opponentRecord={
                    opponentStanding === undefined
                      ? "Record unavailable"
                      : `${opponentStanding.wins}–${opponentStanding.losses}`
                  }
                  plannedPlayers={
                    dynastyRuntime.roster?.assignments.length ?? 0
                  }
                  rosterCount={dynastyRuntime.roster?.players.length ?? 0}
                />
              )}
            {state.route === "week-dashboard" &&
              (runtimeIsDemo ? (
                <WeekDashboardView dispatch={dispatch} state={state} />
              ) : runtimeIsReady && dynastyRuntime.dashboard !== undefined ? (
                <WeekDashboardView
                  calendarAction={calendarAction}
                  dashboard={dynastyRuntime.dashboard}
                  dispatch={dispatch}
                  availablePrograms={dynastyRuntime.programs}
                  onChooseGame={openUpcomingGame}
                  onOpenResult={openGameAnalytics}
                  onCommitOffseason={() =>
                    void advanceAuthoritativeCalendar("commit")
                  }
                  state={state}
                />
              ) : (
                <DynastyStateView
                  dispatch={dispatch}
                  onRetry={() => void hydrateDynasty()}
                  runtime={dynastyRuntime}
                />
              ))}
            {state.route === "inbox-news" && (
              <InboxNewsView
                dashboard={dynastyRuntime.dashboard}
                dispatch={dispatch}
                league={dynastyRuntime.league}
                onOpenResult={(gameId) => void openGameAnalytics(gameId)}
                roster={dynastyRuntime.roster}
              />
            )}
            {(state.route === "my-team" || state.route === "roster") &&
              (runtimeIsDemo ? (
                <MyTeamView dispatch={dispatch} state={state} />
              ) : runtimeIsReady && dynastyRuntime.roster !== undefined ? (
                <MyTeamView
                  authoritativeRoster={dynastyRuntime.roster}
                  dispatch={dispatch}
                  onSaveRotation={saveAuthoritativeRotation}
                  state={state}
                />
              ) : (
                <DynastyStateView
                  dispatch={dispatch}
                  onRetry={() => void hydrateDynasty()}
                  runtime={dynastyRuntime}
                />
              ))}
            {(state.route === "game-plan" || state.route === "schemes") &&
              (runtimeIsDemo ? (
                <InformationalRouteView
                  dispatch={dispatch}
                  program={activeProgram}
                  route={state.route}
                  summary={seasonSummary}
                />
              ) : runtimeIsReady &&
                activeProgram !== undefined &&
                gamePlanRuntime.gamePlan !== undefined &&
                gamePlanRuntime.draft !== undefined &&
                gamePlanRuntime.status !== "loading" &&
                gamePlanRuntime.status !== "idle" ? (
                <StrategyView
                  draft={gamePlanRuntime.draft}
                  gamePlan={gamePlanRuntime.gamePlan}
                  onClearOverride={() =>
                    void clearAuthoritativeGamePlanOverride()
                  }
                  onChangeStrategy={changeGamePlanDraft}
                  onReload={() => void loadAuthoritativeGamePlan()}
                  onReset={resetGamePlanDraft}
                  onSave={() => void saveAuthoritativeGamePlan()}
                  onSectionChange={(section) =>
                    dispatch({ type: "navigate", route: section })
                  }
                  onScopeChange={changeGamePlanScope}
                  saveState={{
                    kind: strategySaveKind,
                    message: gamePlanRuntime.message
                  }}
                  section={state.route}
                  scope={gamePlanScope}
                  source={{
                    controlledTeam: {
                      displayName: activeProgram.displayName,
                      programId: activeProgram.id,
                      recordLabel: `${
                        dynastyRuntime.dashboard?.wins ?? 0
                      }–${dynastyRuntime.dashboard?.losses ?? 0}`,
                      shortName: activeProgram.shortName,
                      ...(controlledStanding === undefined
                        ? {}
                        : {
                            standingLabel: `${
                              dynastyRuntime.dashboard?.rank === undefined
                                ? "Unranked"
                                : `No. ${dynastyRuntime.dashboard.rank}`
                            } · ${controlledStanding.conferenceWins}–${controlledStanding.conferenceLosses} conference`
                          })
                    },
                    dateLabel:
                      seasonSummary === undefined
                        ? undefined
                        : `${seasonSummary.seasonYear} · Day ${seasonSummary.day}`,
                    ...(opponentProgram === undefined
                      ? {}
                      : {
                          opponent: {
                            displayName: opponentProgram.displayName,
                            programId: opponentProgram.id,
                            recordLabel:
                              opponentStanding === undefined
                                ? "Record unavailable"
                                : `${opponentStanding.wins}–${opponentStanding.losses}`,
                            shortName: opponentProgram.shortName,
                            standingLabel:
                              opponentStanding === undefined
                                ? "Next opponent"
                                : `${opponentStanding.conferenceWins}–${opponentStanding.conferenceLosses} conference`
                          }
                        }),
                    rotation: {
                      allocatedMinutes,
                      availablePlayers,
                      plannedPlayers:
                        dynastyRuntime.roster?.assignments.length ?? 0,
                      summary: `${allocatedMinutes} of 200 minutes assigned across ${
                        dynastyRuntime.roster?.assignments.length ?? 0
                      } players.`,
                      unavailablePlayers
                    },
                    siteLabel:
                      dynastyRuntime.dashboard?.nextGame === undefined
                        ? "No scheduled opponent"
                        : `${
                            dynastyRuntime.dashboard.nextGame.venue === "home"
                              ? "Home"
                              : dynastyRuntime.dashboard.nextGame.venue ===
                                  "away"
                                ? "Away"
                                : "Neutral"
                          } · Day ${dynastyRuntime.dashboard.nextGame.day}`
                  }}
                />
              ) : (
                <RouteState
                  actions={
                    gamePlanRuntime.status === "error" ? (
                      <button
                        onClick={() => void loadAuthoritativeGamePlan()}
                        type="button"
                      >
                        Retry strategy load
                      </button>
                    ) : undefined
                  }
                  kicker="Program strategy"
                  message={gamePlanRuntime.message}
                  state={
                    gamePlanRuntime.status === "error" ? "error" : "loading"
                  }
                  title={
                    gamePlanRuntime.status === "error"
                      ? "Strategy unavailable"
                      : "Loading saved strategy"
                  }
                />
              ))}
            {state.route === "program-overview" &&
              (runtimeIsDemo ? (
                <ProgramOverviewView dispatch={dispatch} />
              ) : runtimeIsReady &&
                dynastyRuntime.dashboard !== undefined &&
                activeProgram !== undefined ? (
                <ProgramOverviewView
                  dashboard={dynastyRuntime.dashboard}
                  dispatch={dispatch}
                  economy={dynastyRuntime.economy}
                  league={dynastyRuntime.league}
                  operations={dynastyRuntime.programOperations}
                  program={activeProgram}
                  roster={dynastyRuntime.roster}
                />
              ) : (
                <DynastyStateView
                  dispatch={dispatch}
                  onRetry={() => void hydrateDynasty()}
                  runtime={dynastyRuntime}
                />
              ))}
            {state.route === "recruiting" &&
              (runtimeIsDemo || runtimeIsReady ? (
                <RecruitingView
                  programId={activeProgram?.id}
                  {...(dynastyRuntime.roster === undefined
                    ? {}
                    : { roster: dynastyRuntime.roster })}
                />
              ) : (
                <DynastyStateView
                  dispatch={dispatch}
                  onRetry={() => void hydrateDynasty()}
                  runtime={dynastyRuntime}
                />
              ))}
            {state.route === "nil-retention" &&
              (runtimeIsDemo || runtimeIsReady ? (
                <CareersViewRoute
                  {...(dynastyRuntime.summary?.control.configured === true
                    ? { dynastyMode: dynastyRuntime.summary.control.mode }
                    : {})}
                  offseasonReviewSeason={offseasonReview?.seasonYear}
                  onReturnToOffseasonReview={
                    offseasonReview === undefined
                      ? undefined
                      : () => dispatch({ type: "navigate", route: "schedule" })
                  }
                  programId={activeProgram?.id}
                  programs={dynastyRuntime.programs}
                  {...(dynastyRuntime.roster === undefined
                    ? {}
                    : { roster: dynastyRuntime.roster })}
                />
              ) : (
                <DynastyStateView
                  dispatch={dispatch}
                  onRetry={() => void hydrateDynasty()}
                  runtime={dynastyRuntime}
                />
              ))}
            {(state.route === "staff" || state.route === "facilities") &&
              (runtimeIsReady &&
              dynastyRuntime.programOperations !== undefined ? (
                <ProgramsOperationsView
                  createCommandId={(scope) =>
                    createRendererRequestId("renderer-programs", scope)
                  }
                  economy={dynastyRuntime.economy}
                  enabledProgramsActions={connectedProgramsActions}
                  initialSection={
                    state.route === "facilities" ? "facilities" : "staff"
                  }
                  sectionOnly
                  onOpenFinance={() =>
                    dispatch({ type: "navigate", route: "finances-boosters" })
                  }
                  onInstitutionalAction={applyAuthoritativeInstitutionalAction}
                  onProgramsAction={applyAuthoritativeProgramsAction}
                  onReturnToOffseasonReview={
                    offseasonReview === undefined
                      ? undefined
                      : () => dispatch({ type: "navigate", route: "schedule" })
                  }
                  onSubmitBoosterRequest={submitAuthoritativeBoosterRequest}
                  offseasonReviewSeason={offseasonReview?.seasonYear}
                  program={activeProgram}
                  programs={dynastyRuntime.programs}
                  view={dynastyRuntime.programOperations}
                />
              ) : runtimeIsDemo ? (
                <InformationalRouteView
                  dispatch={dispatch}
                  program={activeProgram}
                  route={state.route}
                  summary={seasonSummary}
                />
              ) : (
                <DynastyStateView
                  dispatch={dispatch}
                  onRetry={() => void hydrateDynasty()}
                  runtime={dynastyRuntime}
                />
              ))}
            {state.route === "finances-boosters" &&
              (runtimeIsDemo || runtimeIsReady ? (
                <FinanceWorkspace
                  capitalSummary={
                    dynastyRuntime.programOperations === undefined
                      ? undefined
                      : programsCapitalPlanningSummary(
                          dynastyRuntime.programOperations
                        )
                  }
                  onOpenFacilities={() =>
                    dispatch({ type: "navigate", route: "facilities" })
                  }
                  boosterOperations={
                    runtimeIsReady &&
                    dynastyRuntime.programOperations !== undefined ? (
                      <ProgramsOperationsView
                        createCommandId={(scope) =>
                          createRendererRequestId("renderer-programs", scope)
                        }
                        embedded
                        enabledProgramsActions={connectedProgramsActions}
                        initialSection="boosters"
                        onProgramsAction={applyAuthoritativeProgramsAction}
                        onSubmitBoosterRequest={
                          submitAuthoritativeBoosterRequest
                        }
                        program={activeProgram}
                        programs={dynastyRuntime.programs}
                        view={dynastyRuntime.programOperations}
                      />
                    ) : undefined
                  }
                  playerLedger={
                    <EconomyViewRoute
                      {...(dynastyRuntime.programOperations?.controlledCoach ===
                        null ||
                      dynastyRuntime.programOperations?.controlledCoach ===
                        undefined ||
                      dynastyRuntime.programOperations.controlledCoach.id
                        .length > 64
                        ? {}
                        : {
                            namedCoach: {
                              coachId:
                                dynastyRuntime.programOperations.controlledCoach
                                  .id,
                              displayName:
                                dynastyRuntime.programOperations
                                  .coachIdentities?.[
                                  dynastyRuntime.programOperations
                                    .controlledCoach.id
                                ]?.displayName ?? "Coach name unavailable"
                            }
                          })}
                      onOpenSchedule={() =>
                        dispatch({ type: "navigate", route: "schedule" })
                      }
                      onOpenStaff={() =>
                        dispatch({ type: "navigate", route: "staff" })
                      }
                      onOpenTransfers={() =>
                        dispatch({ type: "navigate", route: "nil-retention" })
                      }
                      programId={activeProgram?.id}
                      {...(dynastyRuntime.roster === undefined
                        ? {}
                        : { roster: dynastyRuntime.roster })}
                    />
                  }
                />
              ) : (
                <DynastyStateView
                  dispatch={dispatch}
                  onRetry={() => void hydrateDynasty()}
                  runtime={dynastyRuntime}
                />
              ))}
            {state.route === "practice-development" &&
              (runtimeIsDemo || runtimeIsReady ? (
                <DevelopmentViewRoute
                  onSelectedPlayerChange={(playerId) =>
                    dispatch({ type: "select-player", playerId })
                  }
                  programId={activeProgram?.id}
                  {...(dynastyRuntime.roster === undefined
                    ? {}
                    : { roster: dynastyRuntime.roster })}
                  selectedPlayerId={state.selectedPlayerId}
                />
              ) : (
                <DynastyStateView
                  dispatch={dispatch}
                  onRetry={() => void hydrateDynasty()}
                  runtime={dynastyRuntime}
                />
              ))}
            {state.route === "live-game" &&
              (runtimeIsDemo || runtimeIsReady ? (
                <LiveGameSkeletonView
                  coach={
                    dynastyRuntime.programOperations?.controlledCoach ===
                      null ||
                    dynastyRuntime.programOperations?.controlledCoach ===
                      undefined ||
                    activeProgram === undefined
                      ? undefined
                      : {
                          colors: {
                            primary: activeProgram.primaryColor,
                            secondary: activeProgram.secondaryColor
                          },
                          gameManagement:
                            dynastyRuntime.programOperations.controlledCoach
                              .abilities.game_management,
                          identityKey:
                            dynastyRuntime.programOperations.controlledCoach.id,
                          preferredStyle:
                            dynastyRuntime.programOperations.controlledCoach
                              .preferred_style
                        }
                  }
                  dueGameId={playableLiveGameId}
                  launchBlockReason={liveGameLaunch.blockReason}
                  latestCompletedGameId={latestCompletedGameId}
                  analyticsGameIdWitness={
                    liveGameIdentityWitness.current.analyticsGameId
                  }
                  finishRequestCount={liveGameBoundaryCounts.current.finish}
                  onAdvance={advanceAuthoritativeLiveGame}
                  onChangeCoverage={changeAuthoritativeCoverage}
                  onChangeTempo={changeAuthoritativeTempo}
                  onClose={closeAuthoritativeLiveGame}
                  onFinish={finishAuthoritativeLiveGame}
                  onModeChange={setLiveGameMode}
                  onOpenLatestAnalytics={openLatestGameAnalytics}
                  {...(liveGameRuntime.analyticsRequest === undefined
                    ? {}
                    : {
                        onRetryAnalytics: () =>
                          openGameAnalytics(
                            liveGameRuntime.analyticsRequest?.gameId,
                            liveGameRuntime.analyticsRequest?.seasonId
                          )
                      })}
                  onStart={startAuthoritativeLiveGame}
                  onSubstitute={substituteAuthoritativePlayers}
                  previewGame={previewGame}
                  returnRoute={resolveLiveGameReturnRoute(
                    gameSourceRoute,
                    liveGameRuntime.analyticsRequest
                  )}
                  runtime={liveGameRuntime}
                  sessionGameIdWitness={
                    liveGameIdentityWitness.current.sessionGameId
                  }
                  startRequestCount={liveGameBoundaryCounts.current.start}
                  storedGameDestinationWitness={storedGameDestinationWitness}
                />
              ) : (
                <DynastyStateView
                  dispatch={dispatch}
                  onRetry={() => void hydrateDynasty()}
                  runtime={dynastyRuntime}
                />
              ))}
            {state.route === "schedule" &&
              (runtimeIsDemo ? (
                <SeasonGamesView
                  action={calendarAction}
                  onPreviewGameModes={() =>
                    dispatch({ type: "navigate", route: "live-game" })
                  }
                  variant="schedule"
                />
              ) : runtimeIsReady && dynastyRuntime.dashboard !== undefined ? (
                <SeasonGamesView
                  action={calendarAction}
                  dashboard={dynastyRuntime.dashboard}
                  onAdvance={() => void advanceAuthoritativeCalendar()}
                  onChooseGame={() =>
                    dueLiveGameId === undefined
                      ? undefined
                      : openUpcomingGame(dueLiveGameId)
                  }
                  onCommitOffseason={() =>
                    void advanceAuthoritativeCalendar("commit")
                  }
                  onOpenLatestResult={() => void openLatestGameAnalytics()}
                  onOpenResult={(gameId) => void openGameAnalytics(gameId)}
                  onOpenUpcomingGame={openUpcomingGame}
                  programs={dynastyRuntime.programs}
                  variant="schedule"
                />
              ) : (
                <DynastyStateView
                  dispatch={dispatch}
                  onRetry={() => void hydrateDynasty()}
                  runtime={dynastyRuntime}
                />
              ))}
            {state.route === "league-overview" &&
              (runtimeIsDemo ? (
                <LeagueOverviewView
                  activeProgramId="demo-prg-01"
                  league={demoLeagueSnapshot}
                  onNavigate={(route) => dispatch({ type: "navigate", route })}
                  onSelectProgram={(programId) =>
                    dispatch({
                      type: "open-program-detail",
                      programId,
                      returnRoute: "league-overview"
                    })
                  }
                  programs={demoLeaguePrograms}
                />
              ) : runtimeIsReady &&
                dynastyRuntime.league !== undefined &&
                dynastyRuntime.programs.length > 0 ? (
                <LeagueOverviewView
                  activeProgramId={activeProgram?.id}
                  league={dynastyRuntime.league}
                  onNavigate={(route) => dispatch({ type: "navigate", route })}
                  onSelectProgram={(programId) =>
                    dispatch({
                      type: "open-program-detail",
                      programId,
                      returnRoute: "league-overview"
                    })
                  }
                  programs={dynastyRuntime.programs}
                />
              ) : (
                <DynastyStateView
                  dispatch={dispatch}
                  onRetry={() => void hydrateDynasty()}
                  runtime={dynastyRuntime}
                />
              ))}
            {state.route === "scores" &&
              (runtimeIsDemo ? (
                <DemoLeagueScoresView
                  onOpenTournament={() =>
                    dispatch({ type: "navigate", route: "national-tournament" })
                  }
                  programs={demoLeaguePrograms}
                  recapProgramId={demoLeaguePrograms[0]?.id}
                />
              ) : runtimeIsReady &&
                dynastyRuntime.leagueMemory !== undefined ? (
                <LeagueScoresView
                  authority={dynastyRuntime.leagueMemory}
                  onLoadPage={loadLeagueMemoryPage}
                  onOpenGame={(gameId, seasonId) =>
                    void openGameAnalytics(gameId, seasonId)
                  }
                  onOpenTournament={() =>
                    dispatch({ type: "navigate", route: "national-tournament" })
                  }
                  programs={dynastyRuntime.programs}
                  recapProgramId={activeProgram?.id}
                />
              ) : runtimeIsReady ? (
                <LeagueScoresUnavailableView
                  loading={
                    typeof desktopApi()?.loadLeagueMemoryPage === "function"
                  }
                />
              ) : (
                <DynastyStateView
                  dispatch={dispatch}
                  onRetry={() => void hydrateDynasty()}
                  runtime={dynastyRuntime}
                />
              ))}
            {(state.route === "standings" || state.route === "rankings") &&
              (runtimeIsDemo ? (
                <LeagueView
                  activeProgramId="demo-prg-01"
                  onSelectProgram={(programId) =>
                    dispatch({
                      type: "open-program-detail",
                      programId,
                      returnRoute: state.route
                    })
                  }
                  programs={demoLeaguePrograms}
                  variant={state.route}
                />
              ) : runtimeIsReady &&
                dynastyRuntime.league !== undefined &&
                dynastyRuntime.programs.length > 0 ? (
                <LeagueView
                  activeProgramId={activeProgram?.id}
                  league={dynastyRuntime.league}
                  onSelectProgram={(programId) =>
                    dispatch({
                      type: "open-program-detail",
                      programId,
                      returnRoute: state.route
                    })
                  }
                  programs={dynastyRuntime.programs}
                  variant={state.route}
                />
              ) : (
                <DynastyStateView
                  dispatch={dispatch}
                  onRetry={() => void hydrateDynasty()}
                  runtime={dynastyRuntime}
                />
              ))}
            {(state.route === "statistics" || state.route === "leaderboards") &&
              (runtimeIsDemo ? (
                state.route === "statistics" ? (
                  <StatisticsWorkspace
                    activeProgramId="demo-prg-01"
                    variant="statistics"
                  />
                ) : (
                  <TeamStatisticsView
                    activeProgramId="demo-prg-01"
                    variant="leaderboards"
                  />
                )
              ) : runtimeIsReady &&
                dynastyRuntime.league !== undefined &&
                dynastyRuntime.programs.length > 0 ? (
                <StatisticsWorkspace
                  activeProgramId={activeProgram?.id}
                  availablePlayerSeasons={availablePlayerSeasons}
                  league={dynastyRuntime.league}
                  onSelectPlayerSeason={(season, scope) =>
                    void loadPlayerStatisticsSeason(season, scope)
                  }
                  playerStatistics={dynastyRuntime.playerStatistics}
                  programs={dynastyRuntime.programs}
                  variant={state.route}
                />
              ) : (
                <DynastyStateView
                  dispatch={dispatch}
                  onRetry={() => void hydrateDynasty()}
                  runtime={dynastyRuntime}
                />
              ))}
            {(state.route === "national-tournament" ||
              state.route === "history") &&
              (runtimeIsReady &&
              dynastyRuntime.dashboard !== undefined &&
              dynastyRuntime.league !== undefined &&
              dynastyRuntime.programs.length > 0 ? (
                state.route === "national-tournament" ? (
                  <NationalTournamentView
                    dashboard={dynastyRuntime.dashboard}
                    league={dynastyRuntime.league}
                    onNavigate={(route) =>
                      dispatch({ type: "navigate", route })
                    }
                    programs={dynastyRuntime.programs}
                    {...(dynastyRuntime.tournament === undefined
                      ? {}
                      : { tournament: dynastyRuntime.tournament })}
                    {...(calendarAction.seasonTransition === undefined
                      ? {}
                      : {
                          seasonTransition: calendarAction.seasonTransition
                        })}
                  />
                ) : (
                  <HistoryView
                    dashboard={dynastyRuntime.dashboard}
                    {...(dynastyRuntime.historyIndex === undefined
                      ? {}
                      : { historyIndex: dynastyRuntime.historyIndex })}
                    league={dynastyRuntime.league}
                    onNavigate={(route) =>
                      dispatch({ type: "navigate", route })
                    }
                    onOpenGame={(gameId, seasonId) =>
                      void openGameAnalytics(gameId, seasonId)
                    }
                    onSelectSeason={(seasonId) =>
                      void selectArchivedSeason(seasonId)
                    }
                    programs={dynastyRuntime.programs}
                    {...(dynastyRuntime.selectedSeason === undefined
                      ? {}
                      : { selectedSeason: dynastyRuntime.selectedSeason })}
                    {...(calendarAction.seasonTransition === undefined
                      ? {}
                      : {
                          seasonTransition: calendarAction.seasonTransition
                        })}
                  />
                )
              ) : runtimeIsDemo ? (
                <RouteState
                  kicker="Connected season"
                  message="Open this route with a saved dynasty to view season and postseason history."
                  state="unavailable"
                  title="Connected dynasty required"
                />
              ) : (
                <DynastyStateView
                  dispatch={dispatch}
                  onRetry={() => void hydrateDynasty()}
                  runtime={dynastyRuntime}
                />
              ))}
            {state.route === "new-dynasty" &&
              (dynastyRuntime.status === "needs-control" ? (
                <DynastyProgramPicker
                  message={dynastyRuntime.message}
                  mode={state.dynastyMode}
                  onConfirm={configureDynastyControl}
                  programs={dynastyRuntime.programs}
                />
              ) : (
                <NewDynastyView
                  dispatch={dispatch}
                  runtime={dynastyRuntime}
                  state={state}
                  {...(desktopApi() === undefined
                    ? {}
                    : { onCreate: createDynasty })}
                />
              ))}
            {state.route === "programs" &&
              (runtimeIsDemo ? (
                <ProgramDirectoryView
                  activeProgramId="demo-prg-01"
                  onSelectProgram={(programId) =>
                    dispatch({
                      type: "open-program-detail",
                      programId,
                      returnRoute: "programs"
                    })
                  }
                  programs={demoLeaguePrograms}
                />
              ) : runtimeIsReady && dynastyRuntime.programs.length > 0 ? (
                <ProgramDirectoryView
                  activeProgramId={activeProgram?.id}
                  onSelectProgram={(programId) =>
                    dispatch({
                      type: "open-program-detail",
                      programId,
                      returnRoute: "programs"
                    })
                  }
                  programs={dynastyRuntime.programs}
                />
              ) : (
                <DynastyStateView
                  dispatch={dispatch}
                  onRetry={() => void hydrateDynasty()}
                  runtime={dynastyRuntime}
                />
              ))}
            {state.route === "program-detail" &&
              (programDetailProgram === undefined ? (
                <RouteState
                  actions={
                    <button
                      className="button button--secondary"
                      onClick={() => dispatch({ type: "close-program-detail" })}
                      type="button"
                    >
                      Back to league
                    </button>
                  }
                  kicker="Program dossier"
                  message="That program is not present in the loaded league. Return to the source list and choose an available program."
                  state="error"
                  title="Program unavailable"
                />
              ) : (
                <ProgramDossierView
                  activeProgramId={activeProgram?.id}
                  league={programDetailLeague}
                  onBack={() => dispatch({ type: "close-program-detail" })}
                  onViewSchedule={
                    programDetailProgram.id === activeProgram?.id
                      ? () => dispatch({ type: "navigate", route: "schedule" })
                      : undefined
                  }
                  program={programDetailProgram}
                  sourceLabel={
                    state.programDetailReturnRoute === "programs"
                      ? "Program directory"
                      : state.programDetailReturnRoute === "rankings"
                        ? "Rankings"
                        : state.programDetailReturnRoute === "inbox-news"
                          ? "Inbox"
                          : "Standings"
                  }
                />
              ))}
            {state.route === "rotation" &&
              (runtimeIsDemo ? (
                <RotationManagementWorkspace
                  dispatch={dispatch}
                  state={state}
                />
              ) : runtimeIsReady && dynastyRuntime.roster !== undefined ? (
                <RotationManagementWorkspace
                  authoritativeRoster={dynastyRuntime.roster}
                  dispatch={dispatch}
                  onSaveRotation={saveAuthoritativeRotation}
                  state={state}
                />
              ) : (
                <DynastyStateView
                  dispatch={dispatch}
                  onRetry={() => void hydrateDynasty()}
                  runtime={dynastyRuntime}
                />
              ))}
            {state.route === "settings" && (
              <SettingsWorkspace
                editorPackProps={{
                  api: desktopApi(),
                  enabled: dynastyRuntime.summary !== undefined,
                  onApplied: () => hydrateDynasty()
                }}
                recoveryProps={{
                  api: desktopApi(),
                  dynastyStatus: dynastyRuntime.status,
                  ...(dynastyRuntime.summary === undefined
                    ? {}
                    : { dynastySummary: dynastyRuntime.summary }),
                  onCreateDynasty: () =>
                    dispatch({ type: "navigate", route: "new-dynasty" }),
                  onRestoreComplete: () => hydrateAfterSaveReplacement(),
                  onRetryDynasty: () => void hydrateDynasty()
                }}
              />
            )}
            {![
              "week-dashboard",
              "inbox-news",
              "my-team",
              "game-plan",
              "schemes",
              "program-overview",
              "recruiting",
              "nil-retention",
              "staff",
              "facilities",
              "finances-boosters",
              "practice-development",
              "live-game",
              "schedule",
              "league-overview",
              "scores",
              "standings",
              "rankings",
              "statistics",
              "leaderboards",
              "national-tournament",
              "history",
              "new-dynasty",
              "programs",
              "program-detail",
              "roster",
              "rotation",
              "settings"
            ].includes(state.route) && (
              <InformationalRouteView
                dispatch={dispatch}
                program={activeProgram}
                route={state.route}
                summary={seasonSummary}
              />
            )}
          </section>
        </main>
      </section>
    </div>
  );
}
