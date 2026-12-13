import { usePhone } from "./phone-navigation.js";
import type { GamePlanStrategy, GamePlanView } from "@cbb/contracts";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent
} from "react";

import { ProgramMark } from "./program-mark.js";
import "./game-plan-schemes-view.css";

export type StrategySection = "game-plan" | "schemes";
export type StrategyScope = "season" | "matchup";
export type StrategySaveStateKind =
  "clean" | "dirty" | "saving" | "saved" | "conflict" | "error";
export type StrategyTabKey = "ArrowLeft" | "ArrowRight" | "Home" | "End";
export type StrategyOffense = GamePlanStrategy["offense"];
export type StrategyDefense = GamePlanStrategy["defense"];

export interface StrategyTeamIdentity {
  displayName: string;
  monogram?: string | undefined;
  programId?: string | undefined;
  recordLabel: string;
  shortName: string;
  standingLabel?: string | undefined;
}

export interface StrategyRotationContext {
  allocatedMinutes: number;
  availablePlayers: number;
  plannedPlayers: number;
  summary: string;
  unavailablePlayers: number;
}

export interface StrategySourceContext {
  controlledTeam: StrategyTeamIdentity;
  dateLabel?: string | undefined;
  opponent?: StrategyTeamIdentity | undefined;
  rotation: StrategyRotationContext;
  siteLabel?: string | undefined;
}

export interface StrategySaveState {
  kind: StrategySaveStateKind;
  message: string;
}

export interface StrategyViewProps {
  draft: GamePlanStrategy;
  gamePlan: GamePlanView;
  onChangeStrategy?: ((next: GamePlanStrategy) => void) | undefined;
  onClearOverride?: (() => void) | undefined;
  onReload?: (() => void) | undefined;
  onReset?: (() => void) | undefined;
  onSave?: (() => void) | undefined;
  onSectionChange?: ((section: StrategySection) => void) | undefined;
  onScopeChange?: ((scope: StrategyScope) => void) | undefined;
  saveState: StrategySaveState;
  section: StrategySection;
  scope?: StrategyScope | undefined;
  source: StrategySourceContext;
}

interface SchemeDefinition<T extends string> {
  bestFor: string;
  description: string;
  id: T;
  label: string;
  tradeoff: string;
}

const sections: readonly StrategySection[] = ["game-plan", "schemes"];

const sectionLabels: Record<StrategySection, string> = {
  "game-plan": "Game Plan",
  schemes: "Schemes"
};

const paceDefinitions: ReadonlyArray<
  SchemeDefinition<GamePlanStrategy["pace"]>
> = [
  {
    bestFor: "Clock control and half-court execution",
    description: "Value each trip and organize before attacking.",
    id: "deliberate",
    label: "Deliberate",
    tradeoff: "Fewer transition chances and less margin to recover late."
  },
  {
    bestFor: "Flexible game flow",
    description: "Run on clean advantages, otherwise execute.",
    id: "balanced",
    label: "Balanced",
    tradeoff: "Does not force one clear possession identity."
  },
  {
    bestFor: "Early offense and depth pressure",
    description: "Advance quickly and attack before the defense is set.",
    id: "fast",
    label: "Fast",
    tradeoff: "Raises fatigue exposure and turnover pressure."
  }
];

export const offensiveSchemeDefinitions: ReadonlyArray<
  SchemeDefinition<StrategyOffense>
> = [
  {
    bestFor: "Balanced personnel",
    description: "Flexible entries with reads at every level.",
    id: "balanced",
    label: "Balanced",
    tradeoff: "Broad answers, but no single matchup is fully amplified."
  },
  {
    bestFor: "Cutting, passing, and continuity",
    description: "Create advantages through movement away from the ball.",
    id: "motion",
    label: "Motion",
    tradeoff: "Timing and familiarity matter against switching."
  },
  {
    bestFor: "Five shooters or skilled bigs",
    description: "Empty the paint and make every defender guard space.",
    id: "fiveOut",
    label: "Five Out",
    tradeoff: "Sacrifices natural offensive rebounding position."
  },
  {
    bestFor: "A post anchor with perimeter shooting",
    description: "Keep one interior target and four spacing outlets.",
    id: "fourOutOneIn",
    label: "Four Out, One In",
    tradeoff: "The lane compresses when the interior matchup stalls."
  },
  {
    bestFor: "A lead creator and screen partner",
    description: "Center possessions on ball screens and short-roll reads.",
    id: "pickAndRollHeavy",
    label: "Pick-and-Roll Heavy",
    tradeoff: "Loads decision-making onto the primary handler."
  },
  {
    bestFor: "Interior scoring and foul pressure",
    description: "Establish touches through the block and elbows.",
    id: "postFocused",
    label: "Post Focused",
    tradeoff: "Invites help and can reduce pace."
  },
  {
    bestFor: "Speed, depth, and open-floor finishing",
    description: "Turn stops and rebounds into immediate rim pressure.",
    id: "transitionHeavy",
    label: "Transition Heavy",
    tradeoff: "Demands floor balance and a longer rotation."
  },
  {
    bestFor: "Patient passers and backdoor reads",
    description: "Use spacing, delay action, and cutting against denial.",
    id: "princetonStyle",
    label: "Princeton Style",
    tradeoff: "Requires patience and shared recognition."
  },
  {
    bestFor: "Elite one-on-one creators",
    description: "Clear space and let the best matchup dictate the trip.",
    id: "isolationHeavy",
    label: "Isolation Heavy",
    tradeoff: "Can flatten movement and concentrate fatigue."
  },
  {
    bestFor: "Downhill guards surrounded by shooting",
    description: "Touch the paint first, then finish or spray outward.",
    id: "driveAndKick",
    label: "Drive and Kick",
    tradeoff: "Turnover exposure rises against packed gaps."
  }
];

export const defensiveSchemeDefinitions: ReadonlyArray<
  SchemeDefinition<StrategyDefense>
> = [
  {
    bestFor: "Reliable matchup defense",
    description: "Keep conventional assignments and help rules.",
    id: "standardMan",
    label: "Standard Man",
    tradeoff: "Creates fewer tactical surprises."
  },
  {
    bestFor: "Mobile, interchangeable lineups",
    description: "Switch screens to stay attached and flatten actions.",
    id: "switchHeavyMan",
    label: "Switch-Heavy Man",
    tradeoff: "Can concede size mismatches and offensive rebounds."
  },
  {
    bestFor: "Rim protection and conservative bigs",
    description: "Keep the screener defender near the paint.",
    id: "dropCoverage",
    label: "Drop Coverage",
    tradeoff: "Concedes pull-up space to capable handlers."
  },
  {
    bestFor: "Disruptive bigs and active rotations",
    description: "Meet ball screens early and force the ball sideways.",
    id: "aggressiveHedge",
    label: "Aggressive Hedge",
    tradeoff: "The back line must cover slips and short rolls."
  },
  {
    bestFor: "Gap help and rim deterrence",
    description: "Shrink driving lanes while recovering under control.",
    id: "packLine",
    label: "Pack Line",
    tradeoff: "Concedes some rhythm perimeter attempts."
  },
  {
    bestFor: "Protecting the paint with size",
    description: "Cover the lane with two guards above three defenders.",
    id: "twoThreeZone",
    label: "2–3 Zone",
    tradeoff: "Vulnerable to high-post play and skip passing."
  },
  {
    bestFor: "Perimeter coverage against shooting",
    description: "Place three defenders across the arc and two inside.",
    id: "threeTwoZone",
    label: "3–2 Zone",
    tradeoff: "Leaves baseline and corner stress points."
  },
  {
    bestFor: "Length, traps, and passing-lane disruption",
    description: "Use an extended middle defender to crowd entries.",
    id: "oneThreeOneZone",
    label: "1–3–1 Zone",
    tradeoff: "Requires fast corner and rebounding rotations."
  },
  {
    bestFor: "Changing pictures without abandoning matchups",
    description: "Carry cutters and exchanges through zone landmarks.",
    id: "matchupZone",
    label: "Matchup Zone",
    tradeoff: "Communication errors can open sudden gaps."
  },
  {
    bestFor: "Depth, pace disruption, and comeback pressure",
    description: "Extend ball pressure across the full court.",
    id: "fullCourtPressure",
    label: "Full-Court Pressure",
    tradeoff: "Raises foul, fatigue, and back-line exposure."
  }
];

const saveStateCopy: Record<
  StrategySaveStateKind,
  { label: string; mark: string }
> = {
  clean: { label: "Current", mark: "✓" },
  conflict: { label: "Reload required", mark: "!" },
  dirty: { label: "Unsaved changes", mark: "·" },
  error: { label: "Not saved", mark: "!" },
  saved: { label: "Saved", mark: "✓" },
  saving: { label: "Saving", mark: "···" }
};

function clampEmphasis(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function emphasisLabel(value: number): string {
  if (value <= 24) return "Protect";
  if (value <= 44) return "Selective";
  if (value <= 64) return "Balanced";
  if (value <= 84) return "Press";
  return "All-in";
}

function rotationSignal(
  strategy: GamePlanStrategy,
  rotation: StrategyRotationContext
): { label: string; tone: "steady" | "watch" | "risk" } {
  const paceLoad =
    strategy.pace === "fast" ? 2 : strategy.pace === "balanced" ? 1 : 0;
  const pressureLoad =
    strategy.defensivePressure >= 76
      ? 2
      : strategy.defensivePressure >= 56
        ? 1
        : 0;
  const depthRelief = rotation.plannedPlayers >= 9 ? 1 : 0;
  const availabilityCost = rotation.unavailablePlayers > 0 ? 1 : 0;
  const load = paceLoad + pressureLoad + availabilityCost - depthRelief;
  if (load >= 3) return { label: "Rotation under load", tone: "risk" };
  if (load >= 1) return { label: "Monitor the bench", tone: "watch" };
  return { label: "Rotation supports plan", tone: "steady" };
}

function schemeById<T extends string>(
  definitions: ReadonlyArray<SchemeDefinition<T>>,
  id: T
): SchemeDefinition<T> {
  return (
    definitions.find((definition) => definition.id === id) ?? definitions[0]!
  );
}

export function strategyTabNextIndex(
  key: StrategyTabKey,
  currentIndex: number,
  total: number
): number {
  if (total <= 0) return 0;
  if (key === "Home") return 0;
  if (key === "End") return total - 1;
  const direction = key === "ArrowRight" ? 1 : -1;
  return (currentIndex + direction + total) % total;
}

function StrategySectionIcon({
  section
}: {
  section: StrategySection;
}): React.JSX.Element {
  return section === "game-plan" ? (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="M6 3.75h12v16.5H6z" />
      <path d="M9 7.5h6M9 11h6M9 14.5h3.5" />
      <path d="m14.2 16.8 1.15 1.15 2.45-2.9" />
    </svg>
  ) : (
    <svg aria-hidden="true" viewBox="0 0 24 24">
      <path d="M4 6.25h16M4 12h16M4 17.75h16" />
      <circle cx="8" cy="6.25" r="1.75" />
      <circle cx="15.5" cy="12" r="1.75" />
      <circle cx="11" cy="17.75" r="1.75" />
    </svg>
  );
}

function StrategyTeam({
  label,
  team
}: {
  label: string;
  team: StrategyTeamIdentity;
}): React.JSX.Element {
  return (
    <article className="strategy-team">
      <span className="strategy-team__role">{label}</span>
      <ProgramMark
        className="strategy-team__mark"
        decorative
        displayName={team.displayName}
        monogram={team.monogram}
        programId={team.programId}
      />
      <span className="strategy-team__copy">
        <strong>{team.shortName}</strong>
        <small>
          {team.recordLabel}
          {team.standingLabel === undefined ? "" : ` · ${team.standingLabel}`}
        </small>
      </span>
    </article>
  );
}

function SourceLedger({
  gamePlan,
  source
}: {
  gamePlan: GamePlanView;
  source: StrategySourceContext;
}): React.JSX.Element {
  const sourceLabel =
    gamePlan.strategySource === "game-override"
      ? "Opponent override"
      : gamePlan.strategySource === "season-default"
        ? gamePlan.gameId === null
          ? "Season default"
          : "Inherited season default"
        : "Coach default";
  const matchupSchedule = strategyScheduleLabel(source);
  const isSeasonDefault = gamePlan.gameId === null;
  const primaryIdentity = isSeasonDefault
    ? source.controlledTeam.displayName
    : (source.opponent?.displayName ?? "Opponent name unavailable");
  return (
    <dl className="strategy-source-ledger" aria-label="Game plan source">
      <div className="strategy-source-ledger__identity">
        <dt>{isSeasonDefault ? "Season plan" : "Matchup plan"}</dt>
        <dd>
          <strong>{primaryIdentity}</strong>
          <small>
            {isSeasonDefault
              ? `Season ${gamePlan.seasonYear} · program baseline`
              : matchupSchedule}
          </small>
        </dd>
      </div>
      <div>
        <dt>Plan type</dt>
        <dd>{sourceLabel}</dd>
      </div>
      <div>
        <dt>Applies to</dt>
        <dd>{isSeasonDefault ? "Every matchup" : "This matchup only"}</dd>
      </div>
    </dl>
  );
}

function strategyScheduleLabel(source: StrategySourceContext): string {
  if (source.siteLabel === undefined) {
    return source.dateLabel ?? "Schedule unavailable";
  }
  return /\bday\s+\d+/i.test(source.siteLabel) || source.dateLabel === undefined
    ? source.siteLabel
    : `${source.siteLabel} · ${source.dateLabel}`;
}

function StrategyMatchup({
  gamePlan,
  source
}: {
  gamePlan: GamePlanView;
  source: StrategySourceContext;
}): React.JSX.Element {
  return (
    <section
      aria-label={
        source.opponent === undefined
          ? `${source.controlledTeam.shortName} planning context`
          : `${source.controlledTeam.shortName} versus ${source.opponent.shortName}`
      }
      className="strategy-matchup"
    >
      <div className="strategy-matchup__teams">
        <StrategyTeam label="Your program" team={source.controlledTeam} />
        <div className="strategy-matchup__versus">
          <span>
            {source.opponent === undefined ? "Program plan" : "Next game"}
          </span>
          <strong>{source.opponent === undefined ? "BASE" : "VS"}</strong>
          <small>{source.dateLabel ?? `Season ${gamePlan.seasonYear}`}</small>
          <small>{source.siteLabel ?? "No opponent scheduled"}</small>
        </div>
        {source.opponent === undefined ? (
          <article className="strategy-team strategy-team--open">
            <span className="strategy-team__role">Opponent</span>
            <strong>Open date</strong>
            <small>Build the program baseline now.</small>
          </article>
        ) : (
          <StrategyTeam label="Opponent" team={source.opponent} />
        )}
      </div>
      <SourceLedger gamePlan={gamePlan} source={source} />
    </section>
  );
}

function PaceControl({
  disabled,
  onChange,
  pace
}: {
  disabled: boolean;
  onChange: (pace: GamePlanStrategy["pace"]) => void;
  pace: GamePlanStrategy["pace"];
}): React.JSX.Element {
  const descriptionId = useId().replaceAll(":", "");
  if (usePhone()) {
    return (
      <label className="phone-tempo">
        Tempo
        <select
          value={pace}
          disabled={disabled}
          onChange={(event) => {
            const next = paceDefinitions.find(
              (item) => item.id === event.target.value
            );
            if (next) onChange(next.id);
          }}
        >
          {paceDefinitions.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <fieldset
      aria-describedby={`${descriptionId}-description`}
      className="strategy-pace"
    >
      <legend>Tempo</legend>
      <p id={`${descriptionId}-description`}>
        Set the possession rhythm the team should seek.
      </p>
      <div>
        {paceDefinitions.map((definition) => (
          <label data-selected={pace === definition.id} key={definition.id}>
            <input
              checked={pace === definition.id}
              disabled={disabled}
              name={`${descriptionId}-pace`}
              onChange={() => onChange(definition.id)}
              type="radio"
              value={definition.id}
            />
            <span>
              <strong>{definition.label}</strong>
              <small>{definition.description}</small>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function EmphasisControl({
  disabled,
  label,
  onChange,
  value
}: {
  disabled: boolean;
  label: string;
  onChange: (value: number) => void;
  value: number;
}): React.JSX.Element {
  const inputId = useId().replaceAll(":", "");
  const boundedValue = clampEmphasis(value);
  const style = {
    "--strategy-emphasis": `${boundedValue}%`
  } as CSSProperties;
  return (
    <label className="strategy-emphasis" htmlFor={inputId} style={style}>
      <span className="strategy-emphasis__heading">
        <strong>{label}</strong>
        <b>{boundedValue}</b>
      </span>
      <span className="strategy-emphasis__read">
        {emphasisLabel(boundedValue)}
      </span>
      <input
        aria-valuetext={`${emphasisLabel(boundedValue)}, ${boundedValue} of 100`}
        disabled={disabled}
        id={inputId}
        max={100}
        min={0}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
        step={1}
        type="range"
        value={boundedValue}
      />
      <span aria-hidden="true" className="strategy-emphasis__ticks">
        <small>Protect</small>
        <small>Balanced</small>
        <small>All-in</small>
      </span>
    </label>
  );
}

function InstalledCall({
  definition,
  label
}: {
  definition: SchemeDefinition<string>;
  label: string;
}): React.JSX.Element {
  return (
    <article className="strategy-installed-call">
      <span>{label}</span>
      <strong>{definition.label}</strong>
      <small>{definition.description}</small>
    </article>
  );
}

function RotationRead({
  strategy,
  rotation
}: {
  rotation: StrategyRotationContext;
  strategy: GamePlanStrategy;
}): React.JSX.Element {
  const signal = rotationSignal(strategy, rotation);
  return (
    <section
      aria-labelledby="strategy-rotation-title"
      className="strategy-rotation"
      data-tone={signal.tone}
    >
      <header>
        <span>
          <small>Rotation consequence</small>
          <h2 id="strategy-rotation-title">{signal.label}</h2>
        </span>
        <b>
          {rotation.plannedPlayers}
          <small> players</small>
        </b>
      </header>
      <dl>
        <div>
          <dt>Available</dt>
          <dd>{rotation.availablePlayers}</dd>
        </div>
        <div>
          <dt>Unavailable</dt>
          <dd>{rotation.unavailablePlayers}</dd>
        </div>
        <div>
          <dt>Allocated</dt>
          <dd>{rotation.allocatedMinutes} min</dd>
        </div>
      </dl>
      <p>{rotation.summary}</p>
      <small className="strategy-rotation__note">
        Context only · rotation changes remain in My Team.
      </small>
    </section>
  );
}

function StrategyRead({
  strategy
}: {
  strategy: GamePlanStrategy;
}): React.JSX.Element {
  const pace = schemeById(paceDefinitions, strategy.pace);
  const offense = schemeById(offensiveSchemeDefinitions, strategy.offense);
  const defense = schemeById(defensiveSchemeDefinitions, strategy.defense);
  const emphasisDelta = strategy.threePointEmphasis - strategy.rimPressure;
  const attackLabel =
    emphasisDelta >= 16
      ? "Perimeter-first"
      : emphasisDelta <= -16
        ? "Paint-first"
        : "Two-level attack";
  return (
    <aside aria-labelledby="strategy-read-title" className="strategy-read">
      <header>
        <span className="section-kicker">Coach read</span>
        <h2 id="strategy-read-title">{attackLabel}</h2>
        <p>
          {pace.label} pace with {offense.label} offense and {defense.label}{" "}
          defense.
        </p>
      </header>
      <dl>
        <div>
          <dt>Creates</dt>
          <dd>{offense.bestFor}</dd>
        </div>
        <div>
          <dt>Concedes</dt>
          <dd>{offense.tradeoff}</dd>
        </div>
        <div>
          <dt>Coverage tradeoff</dt>
          <dd>{defense.tradeoff}</dd>
        </div>
        <div>
          <dt>Tempo tradeoff</dt>
          <dd>{pace.tradeoff}</dd>
        </div>
      </dl>
      <small>
        These coaching summaries explain the tradeoffs in your selections; they
        do not predict the final score.
      </small>
    </aside>
  );
}

function GamePlanBoard({
  disabled,
  onChange,
  rotation,
  strategy
}: {
  disabled: boolean;
  onChange: (next: GamePlanStrategy) => void;
  rotation: StrategyRotationContext;
  strategy: GamePlanStrategy;
}): React.JSX.Element {
  const offense = schemeById(offensiveSchemeDefinitions, strategy.offense);
  const defense = schemeById(defensiveSchemeDefinitions, strategy.defense);
  return (
    <div className="strategy-game-plan" data-strategy-game-plan>
      <section
        aria-labelledby="strategy-priorities-title"
        className="strategy-priorities"
      >
        <header className="strategy-section-heading">
          <div>
            <span className="section-kicker">Opponent-specific priorities</span>
            <h2 id="strategy-priorities-title">Possession plan</h2>
          </div>
          <p>
            Tune the priorities applied when this plan feeds the next live-game
            session.
          </p>
        </header>
        <div className="strategy-priorities__calls">
          <InstalledCall definition={offense} label="Offensive structure" />
          <InstalledCall definition={defense} label="Defensive coverage" />
        </div>
        <PaceControl
          disabled={disabled}
          onChange={(pace) => onChange({ ...strategy, pace })}
          pace={strategy.pace}
        />
        <div className="strategy-emphasis-board">
          <EmphasisControl
            disabled={disabled}
            label="Three-point emphasis"
            onChange={(threePointEmphasis) =>
              onChange({ ...strategy, threePointEmphasis })
            }
            value={strategy.threePointEmphasis}
          />
          <EmphasisControl
            disabled={disabled}
            label="Rim pressure"
            onChange={(rimPressure) => onChange({ ...strategy, rimPressure })}
            value={strategy.rimPressure}
          />
          <EmphasisControl
            disabled={disabled}
            label="Defensive pressure"
            onChange={(defensivePressure) =>
              onChange({ ...strategy, defensivePressure })
            }
            value={strategy.defensivePressure}
          />
        </div>
      </section>
      <div className="strategy-side-reads">
        <StrategyRead strategy={strategy} />
        <RotationRead rotation={rotation} strategy={strategy} />
      </div>
    </div>
  );
}

function SchemeCard<T extends StrategyOffense | StrategyDefense>({
  definition,
  disabled,
  onSelect,
  selected
}: {
  definition: SchemeDefinition<T>;
  disabled: boolean;
  onSelect: (id: T) => void;
  selected: boolean;
}): React.JSX.Element {
  return (
    <article
      className="strategy-scheme-card"
      data-scheme-id={definition.id}
      data-selected={selected}
    >
      <header>
        <span>
          <small>System call</small>
          <h3>{definition.label}</h3>
        </span>
        {selected && <em>Installed</em>}
      </header>
      <p>{definition.description}</p>
      <dl>
        <div>
          <dt>Best for</dt>
          <dd>{definition.bestFor}</dd>
        </div>
        <div>
          <dt>Tradeoff</dt>
          <dd>{definition.tradeoff}</dd>
        </div>
      </dl>
      <button
        aria-pressed={selected}
        disabled={disabled || selected}
        onClick={() => onSelect(definition.id)}
        type="button"
      >
        {selected ? "Current install" : `Install ${definition.label}`}
      </button>
    </article>
  );
}

function SchemesBoard({
  disabled,
  onChange,
  strategy
}: {
  disabled: boolean;
  onChange: (next: GamePlanStrategy) => void;
  strategy: GamePlanStrategy;
}): React.JSX.Element {
  return (
    <div className="strategy-schemes" data-strategy-schemes>
      <section
        aria-labelledby="strategy-installed-title"
        className="strategy-installed"
      >
        <header>
          <span className="section-kicker">Program identity</span>
          <h2 id="strategy-installed-title">Installed system</h2>
          <p>
            The selected offense and defense are saved with this plan and become
            the live-game defaults.
          </p>
        </header>
        <InstalledCall
          definition={schemeById(offensiveSchemeDefinitions, strategy.offense)}
          label="Base offense"
        />
        <InstalledCall
          definition={schemeById(defensiveSchemeDefinitions, strategy.defense)}
          label="Base defense"
        />
      </section>
      <section
        aria-labelledby="strategy-offense-library-title"
        className="strategy-library"
      >
        <header className="strategy-section-heading">
          <div>
            <span className="section-kicker">With the ball</span>
            <h2 id="strategy-offense-library-title">Offensive library</h2>
          </div>
          <p>10 systems available · select one base install.</p>
        </header>
        <div className="strategy-library__grid">
          {offensiveSchemeDefinitions.map((definition) => (
            <SchemeCard
              definition={definition}
              disabled={disabled}
              key={definition.id}
              onSelect={(offense) => onChange({ ...strategy, offense })}
              selected={strategy.offense === definition.id}
            />
          ))}
        </div>
      </section>
      <section
        aria-labelledby="strategy-defense-library-title"
        className="strategy-library"
      >
        <header className="strategy-section-heading">
          <div>
            <span className="section-kicker">Without the ball</span>
            <h2 id="strategy-defense-library-title">Defensive library</h2>
          </div>
          <p>10 systems available · select one base install.</p>
        </header>
        <div className="strategy-library__grid">
          {defensiveSchemeDefinitions.map((definition) => (
            <SchemeCard
              definition={definition}
              disabled={disabled}
              key={definition.id}
              onSelect={(defense) => onChange({ ...strategy, defense })}
              selected={strategy.defense === definition.id}
            />
          ))}
        </div>
      </section>
    </div>
  );
}

function StrategyCommandDeck({
  gamePlan,
  onClearOverride,
  onReload,
  onReset,
  onSave,
  saveState,
  source
}: Pick<
  StrategyViewProps,
  | "gamePlan"
  | "onClearOverride"
  | "onReload"
  | "onReset"
  | "onSave"
  | "saveState"
  | "source"
>): React.JSX.Element {
  const [confirmingClear, setConfirmingClear] = useState(false);
  const clearTriggerRef = useRef<HTMLButtonElement | null>(null);
  const keepOverrideRef = useRef<HTMLButtonElement | null>(null);
  const restoreClearFocusRef = useRef(false);
  const copy = saveStateCopy[saveState.kind];
  const isSaving = saveState.kind === "saving";
  const needsReload = saveState.kind === "conflict";
  const canSave =
    (saveState.kind === "dirty" || saveState.kind === "error") &&
    onSave !== undefined;

  useEffect(() => {
    if (confirmingClear) {
      keepOverrideRef.current?.focus({ preventScroll: true });
      return;
    }
    if (restoreClearFocusRef.current) {
      restoreClearFocusRef.current = false;
      clearTriggerRef.current?.focus({ preventScroll: true });
    }
  }, [confirmingClear]);

  useEffect(() => {
    if (gamePlan.strategySource !== "game-override") {
      setConfirmingClear(false);
    }
  }, [gamePlan.strategySource]);

  function cancelClearOverride(): void {
    restoreClearFocusRef.current = true;
    setConfirmingClear(false);
  }

  function confirmClearOverride(): void {
    setConfirmingClear(false);
    onClearOverride?.();
  }
  return (
    <footer
      aria-busy={isSaving}
      className="strategy-command-deck"
      data-save-state={saveState.kind}
    >
      <div aria-hidden="true" className="strategy-command-deck__mark">
        {copy.mark}
      </div>
      <div
        aria-atomic="true"
        aria-live={
          saveState.kind === "conflict" || saveState.kind === "error"
            ? "assertive"
            : "polite"
        }
        className="strategy-command-deck__copy"
        role={
          saveState.kind === "conflict" || saveState.kind === "error"
            ? "alert"
            : "status"
        }
      >
        <span className="section-kicker">{copy.label}</span>
        <strong>{saveState.message}</strong>
        <small>
          {gamePlan.gameId === null
            ? gamePlan.persisted
              ? `Season ${gamePlan.seasonYear} · saved default plan`
              : `Season ${gamePlan.seasonYear} · coach-derived default`
            : gamePlan.strategySource === "game-override"
              ? `${source.opponent?.shortName ?? "Opponent"} · ${strategyScheduleLabel(source)} · saved matchup plan`
              : `${source.opponent?.shortName ?? "Opponent"} · ${strategyScheduleLabel(source)} · save to create a matchup plan`}
        </small>
      </div>
      <div className="strategy-command-deck__actions">
        {needsReload ? (
          <button
            className="button button--primary"
            disabled={onReload === undefined}
            onClick={onReload}
            type="button"
          >
            Reload current plan
          </button>
        ) : (
          <>
            {gamePlan.strategySource === "game-override" && confirmingClear ? (
              <div
                aria-describedby="strategy-clear-override-description"
                aria-label="Confirm using season default"
                className="strategy-clear-confirmation"
                data-override-confirmation="open"
                id="strategy-clear-override-confirmation"
                onKeyDown={(event) => {
                  if (event.key === "Escape" && !isSaving) {
                    event.preventDefault();
                    cancelClearOverride();
                  }
                }}
                role="group"
              >
                <span id="strategy-clear-override-description">
                  Clear the saved opponent override and inherit the current
                  season default?
                </span>
                <button
                  className="button button--secondary"
                  disabled={isSaving}
                  onClick={cancelClearOverride}
                  ref={keepOverrideRef}
                  type="button"
                >
                  Keep override
                </button>
                <button
                  className="button strategy-clear-confirmation__confirm"
                  disabled={isSaving}
                  onClick={confirmClearOverride}
                  type="button"
                >
                  Confirm clear
                </button>
              </div>
            ) : gamePlan.strategySource === "game-override" ? (
              <button
                aria-controls="strategy-clear-override-confirmation"
                aria-expanded="false"
                aria-label="Clear opponent override and use season default"
                className="button button--secondary strategy-clear-override"
                disabled={
                  onClearOverride === undefined ||
                  isSaving ||
                  saveState.kind === "dirty" ||
                  saveState.kind === "error"
                }
                onClick={() => setConfirmingClear(true)}
                ref={clearTriggerRef}
                type="button"
              >
                Use season default
              </button>
            ) : null}
            {confirmingClear ? null : (
              <>
                <button
                  className="button button--secondary"
                  disabled={
                    onReset === undefined ||
                    (saveState.kind !== "dirty" && saveState.kind !== "error")
                  }
                  onClick={onReset}
                  type="button"
                >
                  Reset changes
                </button>
                <button
                  className="button button--primary strategy-save"
                  disabled={!canSave}
                  onClick={onSave}
                  type="button"
                >
                  {isSaving ? "Saving game plan…" : "Save game plan"}
                </button>
              </>
            )}
          </>
        )}
      </div>
    </footer>
  );
}

export function StrategyView({
  draft,
  gamePlan,
  onChangeStrategy,
  onClearOverride,
  onReload,
  onReset,
  onSave,
  onSectionChange,
  onScopeChange,
  saveState,
  section,
  scope = gamePlan.gameId === null ? "season" : "matchup",
  source
}: StrategyViewProps): React.JSX.Element {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const disabled =
    onChangeStrategy === undefined ||
    saveState.kind === "saving" ||
    saveState.kind === "conflict";

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number
  ): void {
    if (
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    event.preventDefault();
    const nextIndex = strategyTabNextIndex(event.key, index, sections.length);
    const nextSection = sections[nextIndex];
    if (nextSection === undefined) return;
    onSectionChange?.(nextSection);
    tabRefs.current[nextIndex]?.focus();
  }

  return (
    <section
      aria-label="Game plan and schemes workspace"
      className="strategy-workspace"
      data-active-section={section}
    >
      <StrategyMatchup gamePlan={gamePlan} source={source} />
      <section aria-label="Game plan scope" className="strategy-scope-selector">
        <span aria-live="polite">
          {saveState.kind === "dirty"
            ? "Save or reset changes before switching plans."
            : source.opponent === undefined
              ? "Matchup plans unlock when an opponent is scheduled."
              : scope === "matchup"
                ? `Only for this game against ${source.opponent.shortName}.`
                : "Applies to games without a matchup plan."}
        </span>
        <div>
          <button
            aria-pressed={scope === "season"}
            disabled={onScopeChange === undefined || saveState.kind === "dirty"}
            onClick={() => onScopeChange?.("season")}
            type="button"
          >
            Season default
          </button>
          <button
            aria-pressed={scope === "matchup"}
            disabled={
              onScopeChange === undefined ||
              source.opponent === undefined ||
              saveState.kind === "dirty"
            }
            onClick={() => onScopeChange?.("matchup")}
            type="button"
          >
            This matchup
          </button>
        </div>
      </section>
      {onSectionChange && (
        <nav
          aria-label="Strategy sections"
          className="strategy-tabs"
          role="tablist"
        >
          {sections.map((candidate, index) => {
            const selected = candidate === section;
            return (
              <button
                aria-controls={`strategy-${candidate}-panel`}
                aria-selected={selected}
                id={`strategy-${candidate}-tab`}
                key={candidate}
                onClick={() => onSectionChange?.(candidate)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                ref={(element) => {
                  tabRefs.current[index] = element;
                }}
                role="tab"
                tabIndex={selected ? 0 : -1}
                type="button"
              >
                <StrategySectionIcon section={candidate} />
                <span>
                  <strong>{sectionLabels[candidate]}</strong>
                  <small>
                    {candidate === "game-plan"
                      ? "Opponent priorities"
                      : "Program installs"}
                  </small>
                </span>
              </button>
            );
          })}
        </nav>
      )}
      <div
        aria-label={onSectionChange ? undefined : sectionLabels[section]}
        aria-labelledby={
          onSectionChange ? `strategy-${section}-tab` : undefined
        }
        className="strategy-panel"
        id={`strategy-${section}-panel`}
        role={onSectionChange ? "tabpanel" : "region"}
        tabIndex={0}
      >
        {section === "game-plan" ? (
          <GamePlanBoard
            disabled={disabled}
            onChange={(next) => onChangeStrategy?.(next)}
            rotation={source.rotation}
            strategy={draft}
          />
        ) : (
          <SchemesBoard
            disabled={disabled}
            onChange={(next) => onChangeStrategy?.(next)}
            strategy={draft}
          />
        )}
      </div>
      <StrategyCommandDeck
        gamePlan={gamePlan}
        onClearOverride={onClearOverride}
        onReload={onReload}
        onReset={onReset}
        onSave={onSave}
        saveState={saveState}
        source={source}
      />
    </section>
  );
}
