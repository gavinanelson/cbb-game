import { GameProgramLink } from "./game-program-link.js";
import type { ProgramView, WeekDashboard } from "@cbb/contracts";
import { useRef, type KeyboardEvent } from "react";

import { Scrimmage } from "./scrimmage/Scrimmage.js";
import { NavigationIcon } from "./identity-system.js";
import { ProgramMark } from "./program-mark.js";
import type { RouteId } from "./preview-model.js";
import "./pregame-funnel.css";

export type PregameRouteId =
  "week-dashboard" | "my-team" | "rotation" | "game-plan" | "live-game";

export type PregamePlanState =
  "unopened" | "loading" | "saved" | "dirty" | "saving" | "review";

export interface PregameFunnelProps {
  onScout?: ((programId: string) => void) | undefined;
  activeRoute: PregameRouteId;
  allocatedMinutes: number;
  availablePlayers: number;
  controlledProgram: ProgramView;
  controlledRecord: string;
  gameIsAtCalendarGate: boolean;
  launchBlockReason?: string | undefined;
  gamePlanRevision?: number | undefined;
  gamePlanState: PregamePlanState;
  nextGame: NonNullable<WeekDashboard["nextGame"]>;
  onNavigate: (route: RouteId) => void;
  opponent?: ProgramView | undefined;
  opponentRecord: string;
  planForNextGame?: boolean;
  plannedPlayers: number;
  rosterCount: number;
}

const steps: ReadonlyArray<{
  label: string;
  route: PregameRouteId;
  shortLabel: string;
}> = [
  {
    label: "Matchup",
    route: "week-dashboard",
    shortLabel: "Scout"
  },
  {
    label: "My Team",
    route: "my-team",
    shortLabel: "Roster"
  },
  {
    label: "Rotations",
    route: "rotation",
    shortLabel: "Minutes"
  },
  {
    label: "Game Plan",
    route: "game-plan",
    shortLabel: "Strategy"
  },
  {
    label: "Game Mode",
    route: "live-game",
    shortLabel: "Tipoff"
  }
];

export type PregameNavigationKey = "ArrowLeft" | "ArrowRight" | "Home" | "End";

export function pregameNextIndex(
  key: PregameNavigationKey,
  index: number,
  count = steps.length
): number {
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return key === "ArrowRight"
    ? (index + 1) % count
    : (index - 1 + count) % count;
}

function formatVenue(
  venue: NonNullable<WeekDashboard["nextGame"]>["venue"]
): string {
  if (venue === "home") return "Home";
  if (venue === "away") return "Away";
  return "Neutral";
}

function planStatus(
  state: PregamePlanState,
  revision: number | undefined
): { label: string; tone: "ready" | "review" | "neutral" } {
  switch (state) {
    case "saved":
      return {
        label: revision === undefined ? "Saved plan" : "Latest plan saved",
        tone: "ready"
      };
    case "dirty":
      return { label: "Unsaved changes", tone: "review" };
    case "saving":
      return { label: "Saving plan…", tone: "review" };
    case "loading":
      return { label: "Loading saved plan…", tone: "neutral" };
    case "review":
      return { label: "Needs review", tone: "review" };
    default:
      return { label: "Open to review", tone: "neutral" };
  }
}

export function PregameFunnel({
  activeRoute,
  allocatedMinutes,
  availablePlayers,
  controlledProgram,
  controlledRecord,
  gameIsAtCalendarGate,
  launchBlockReason,
  gamePlanRevision,
  gamePlanState,
  nextGame,
  onNavigate,
  onScout,
  opponent,
  opponentRecord,
  planForNextGame = false,
  plannedPlayers,
  rosterCount
}: PregameFunnelProps): React.JSX.Element {
  const stepRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeIndex = Math.max(
    0,
    steps.findIndex((step) => step.route === activeRoute)
  );
  const opponentName = opponent?.displayName ?? nextGame.opponentName;
  const opponentShortName = opponent?.shortName ?? nextGame.opponentName;
  const plan = planStatus(gamePlanState, gamePlanRevision);
  const rotationReady = allocatedMinutes === 200;

  function handleStepKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number
  ): void {
    if (
      event.key !== "ArrowRight" &&
      event.key !== "ArrowLeft" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    event.preventDefault();
    const nextIndex = pregameNextIndex(
      event.key as PregameNavigationKey,
      index
    );
    stepRefs.current[nextIndex]?.focus();
  }

  const stepStatus = [
    {
      label: `${nextGame.dateLabel ?? "Day " + nextGame.day} · ${formatVenue(nextGame.venue)}`,
      tone: "ready" as const
    },
    {
      label: `${availablePlayers}/${rosterCount} available`,
      tone:
        availablePlayers === rosterCount
          ? ("ready" as const)
          : ("review" as const)
    },
    {
      label: rotationReady
        ? `${allocatedMinutes}/200 set`
        : `${allocatedMinutes}/200 · ${plannedPlayers} players`,
      tone: rotationReady ? ("ready" as const) : ("review" as const)
    },
    plan,
    {
      label: gameIsAtCalendarGate ? "Stopped at tipoff" : "Scheduled",
      tone: gameIsAtCalendarGate ? ("ready" as const) : ("neutral" as const)
    }
  ];

  return (
    <section
      aria-labelledby="pregame-funnel-title"
      className="pregame-funnel"
      data-active-route={activeRoute}
    >
      <header className="pregame-funnel__matchup">
        <GameProgramLink
          onScout={onScout}
          programId={controlledProgram.id}
          name={controlledProgram.shortName}
          className="pregame-funnel__team"
        >
          <ProgramMark
            className="pregame-funnel__mark"
            decorative
            displayName={controlledProgram.displayName}
            programId={controlledProgram.id}
          />
          <span>
            <small>Your sideline</small>
            <strong>{controlledProgram.shortName}</strong>
            <b>{controlledRecord}</b>
          </span>
        </GameProgramLink>
        <div className="pregame-funnel__game">
          <span>{nextGame.dateLabel ?? `Day ${nextGame.day}`}</span>
          <strong id="pregame-funnel-title">Game preview</strong>
          <small>{formatVenue(nextGame.venue)} · scheduled matchup</small>
        </div>
        <GameProgramLink
          onScout={onScout}
          programId={nextGame.opponentProgramId}
          name={opponentShortName}
          className="pregame-funnel__team pregame-funnel__team--opponent"
        >
          <span>
            <small>Next opponent</small>
            <strong>{opponentShortName}</strong>
            <b>{opponentRecord}</b>
          </span>
          <ProgramMark
            className="pregame-funnel__mark"
            decorative
            displayName={opponentName}
            programId={opponent?.id ?? nextGame.opponentProgramId}
          />
        </GameProgramLink>
      </header>

      <nav
        aria-label={`Prepare for ${controlledProgram.shortName} versus ${opponentShortName}`}
        className="pregame-funnel__steps"
      >
        {steps.map((step, index) => {
          const active = index === activeIndex;
          const status = stepStatus[index]!;
          return (
            <button
              aria-current={active ? "step" : undefined}
              className="pregame-step"
              data-status={status.tone}
              key={step.route}
              onClick={() => onNavigate(step.route)}
              onKeyDown={(event) => handleStepKeyDown(event, index)}
              ref={(button) => {
                stepRefs.current[index] = button;
              }}
              tabIndex={active ? 0 : -1}
              type="button"
            >
              <span className="pregame-step__number">
                {String(index + 1).padStart(2, "0")}
              </span>
              <NavigationIcon
                className="pregame-step__icon"
                name={step.route}
              />
              <span className="pregame-step__copy">
                <small>{step.shortLabel}</small>
                <strong>
                  {step.route === "game-plan" && planForNextGame
                    ? "Next game plan"
                    : step.label}
                </strong>
                <b>{status.label}</b>
              </span>
            </button>
          );
        })}
        {activeRoute === "live-game" && nextGame.status === "scheduled" && (
          <Scrimmage
            key={nextGame.gameId}
            programId={controlledProgram.id}
            opponentId={nextGame.opponentProgramId}
            away={nextGame.venue === "away"}
          />
        )}
      </nav>
      <p className="pregame-funnel__boundary">
        <span aria-hidden="true">●</span>
        {launchBlockReason ??
          "This matchup stays at the calendar gate until you start a game mode."}
      </p>
    </section>
  );
}
