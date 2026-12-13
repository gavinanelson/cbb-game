import {
  CONTRACT_VERSION,
  type DevelopmentCommandResult,
  type DevelopmentPlayerView,
  type DevelopmentTrainingPlan,
  type DevelopmentView,
  type ProgramRosterView
} from "@cbb/contracts";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent
} from "react";

import {
  CommandConfirmationDialog,
  CommandStatus,
  RouteState,
  type CommandStatusState
} from "./command-state.js";
import { RatingBar } from "./data-grammar.js";
import { DEVELOPMENT_PREVIEW_VIEW } from "./development-preview.js";
import { usePhone } from "./phone-navigation.js";
import { PlayerIdentity } from "./identity-system.js";
import { createRendererRequestId } from "./request-id.js";

type DevelopmentStatus =
  "demo" | "loading" | "empty" | "ready" | "busy" | "error" | "unavailable";
type DevelopmentSection = "training" | "chemistry";
type DevelopmentTabKey = "ArrowLeft" | "ArrowRight" | "Home" | "End";
type DevelopmentSkillFocus = NonNullable<DevelopmentTrainingPlan["skillFocus"]>;
type DevelopmentTendencyFocus = NonNullable<
  DevelopmentTrainingPlan["tendencyFocus"]
>;
type PendingDevelopmentDecisionKind =
  | "people-checkpoint"
  | "recovery-checkpoint"
  | "shared-floor"
  | "weekly-checkpoint";

interface PendingDevelopmentDecision {
  confirmLabel: string;
  description: string;
  kind: PendingDevelopmentDecisionKind;
  subject: string;
  title: string;
}

export interface DevelopmentAvailabilitySummary {
  eligibility: string;
  gameStatus: string;
  injury: string;
  load: string;
}

function requestId(scope: string): string {
  return createRendererRequestId("development-ui", scope);
}

export function developmentHydrationKey(
  programId: string | undefined,
  retryGeneration: number
): string {
  return `${programId ?? "dynasty-required"}:${retryGeneration}`;
}

export function resolveDevelopmentSelectedId(
  players: readonly DevelopmentPlayerView[],
  currentId: string,
  preferredId: string | undefined
): string {
  if (players.some((player) => player.playerId === currentId)) {
    return currentId;
  }
  if (
    preferredId !== undefined &&
    players.some((player) => player.playerId === preferredId)
  ) {
    return preferredId;
  }
  return players[0]?.playerId ?? "";
}

export class DevelopmentRequestCoordinator {
  #activeMutation: number | undefined;
  #sequence = 0;

  begin(): number {
    this.#sequence += 1;
    return this.#sequence;
  }

  beginMutation(): number | undefined {
    if (this.#activeMutation !== undefined) return undefined;
    const ticket = this.begin();
    this.#activeMutation = ticket;
    return ticket;
  }

  finishMutation(ticket: number): void {
    if (this.#activeMutation === ticket) this.#activeMutation = undefined;
  }

  invalidate(): void {
    this.#sequence += 1;
    this.#activeMutation = undefined;
  }

  isCurrent(ticket: number): boolean {
    return this.#sequence === ticket;
  }
}

function boundaryCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return undefined;
  }
  return typeof error.code === "string" ? error.code : undefined;
}

export function developmentErrorMessage(error: unknown): string {
  switch (boundaryCode(error)) {
    case "conflict":
      return "Development was not changed because the player plan moved. Reload before trying again.";
    case "duplicate-request":
      return "That development action is already in progress.";
    case "future-schema":
      return "This development state was created by a newer game version and cannot be changed here.";
    case "not-found":
      return "Development has not been set up for this dynasty.";
    case "timeout":
    case "utility-exited":
      return "Development became temporarily unavailable. The previous player plan is unchanged; try again.";
    case "validation-failed":
      return "Development could not save that action. No changes were saved; try again.";
    default:
      return "Development could not complete the action safely. The previous player plan is unchanged.";
  }
}

function developmentApi(): Window["cbb"] | undefined {
  return typeof window === "undefined" ? undefined : window.cbb;
}

function requireDevelopment(result: DevelopmentCommandResult): DevelopmentView {
  if (result.development === undefined) {
    throw new Error("missing-development-view");
  }
  return result.development;
}

function score(value: number): number {
  return Math.round(value / 10);
}

export function developmentAvailabilitySummary(
  player: DevelopmentPlayerView
): DevelopmentAvailabilitySummary {
  const injury = player.availability.injury;
  const suspensionGames = player.discipline.activeSuspensionGames;
  const gameStatus =
    suspensionGames > 0
      ? `Suspended · ${suspensionGames} game${suspensionGames === 1 ? "" : "s"}`
      : !player.academics.eligible
        ? "Academic restriction"
        : player.availability.available
          ? "Ready"
          : "Restricted";
  return {
    eligibility: player.academics.eligible
      ? `Eligible · ${score(player.academics.eligibilityRisk)}% risk`
      : `Ineligible · ${score(player.academics.eligibilityRisk)}% risk`,
    gameStatus,
    injury:
      injury === null
        ? "No active injury"
        : `${injury.bodyArea} · ${injury.daysRemaining}d · ${score(
            injury.medicalConfidence
          )}% confidence`,
    load: `${score(player.availability.shortTermFatigue)}% fatigue · ${score(
      player.availability.longTermWorkload
    )}% workload`
  };
}

function friendly(value: string): string {
  return value
    .replaceAll(/([a-z])([A-Z])/g, "$1 $2")
    .replaceAll("-", " ")
    .replaceAll(/\b\w/g, (letter) => letter.toUpperCase());
}

function positionLabel(
  position: DevelopmentPlayerView["primaryPosition"]
): string {
  return {
    pointGuard: "PG",
    shootingGuard: "SG",
    smallForward: "SF",
    powerForward: "PF",
    center: "C"
  }[position];
}

function classLabel(classYear: DevelopmentPlayerView["classYear"]): string {
  return {
    freshman: "Fr.",
    sophomore: "So.",
    junior: "Jr.",
    senior: "Sr.",
    graduate: "Gr."
  }[classYear];
}

function moraleLabel(morale: number): string {
  const value = score(morale);
  if (value >= 84) return "Excellent";
  if (value >= 70) return "Good";
  if (value >= 55) return "Watch";
  return "At risk";
}

function metricTone(value: number, inverse = false): string {
  const normalized = score(value);
  const positive = inverse ? normalized <= 25 : normalized >= 72;
  const warning = inverse ? normalized <= 55 : normalized >= 52;
  return positive
    ? "development-value--positive"
    : warning
      ? "development-value--warning"
      : "development-value--danger";
}

export function developmentRosterNextIndex(
  key: "ArrowDown" | "ArrowUp" | "Home" | "End",
  index: number,
  playerCount: number
): number {
  const last = Math.max(0, playerCount - 1);
  if (key === "Home") return 0;
  if (key === "End") return last;
  return key === "ArrowDown"
    ? (index + 1) % playerCount
    : (index - 1 + playerCount) % playerCount;
}

export function developmentTabNextSection(
  key: DevelopmentTabKey,
  current: DevelopmentSection
): DevelopmentSection {
  if (key === "Home") return "training";
  if (key === "End") return "chemistry";
  return current === "training" ? "chemistry" : "training";
}

const skillOptions: ReadonlyArray<DevelopmentSkillFocus> = [
  "finishing",
  "midrange",
  "threePoint",
  "ballHandling",
  "passing",
  "perimeterDefense",
  "interiorDefense",
  "offensiveRebounding",
  "defensiveRebounding",
  "athleticism",
  "strength",
  "stamina",
  "basketballIq"
];

const practiceRanges = [
  ["intensity", "Practice intensity"],
  ["conditioningEmphasis", "Conditioning"],
  ["recoveryEmphasis", "Recovery"]
] as const;

export function trainingPlanChanges(
  saved: DevelopmentTrainingPlan,
  draft: DevelopmentTrainingPlan
) {
  const fields = [
    ["skillFocus", "Skill focus"],
    ["tendencyFocus", "Tendency focus"],
    ...practiceRanges
  ] as const;
  return fields
    .filter(([key]) => draft[key] !== saved[key])
    .map(([key, label]) => {
      function display(plan: DevelopmentTrainingPlan) {
        const value = plan[key];
        if (typeof value === "number") return score(value);
        if (value === null)
          return key === "skillFocus" ? "Balanced" : "No tendency intervention";
        return friendly(value);
      }
      return { label, before: display(saved), after: display(draft) };
    });
}

const tendencyOptions: ReadonlyArray<DevelopmentTendencyFocus> = [
  "moreThreePointAttempts",
  "fewerThreePointAttempts",
  "morePassing",
  "lessMidrange",
  "moreRimPressure",
  "lessDefensiveAggression",
  "moreTransition"
];

const attributeLabels: ReadonlyArray<
  readonly [keyof DevelopmentPlayerView["attributes"], string]
> = [
  ["finishing", "Finishing"],
  ["threePoint", "3PT shooting"],
  ["ballHandling", "Ball handling"],
  ["passing", "Passing"],
  ["perimeterDefense", "Perimeter defense"],
  ["interiorDefense", "Interior defense"],
  ["athleticism", "Athleticism"],
  ["basketballIq", "Basketball IQ"]
];

export function DevelopmentIdentityMark(): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      className="development-program-mark development-neutral-mark"
      data-development-identity="neutral-basketball"
    >
      <svg viewBox="0 0 64 64">
        <circle cx="32" cy="32" r="24" />
        <path d="M9 32h46M32 8c-9 8-14 16-14 24s5 16 14 24M32 8c9 8 14 16 14 24s-5 16-14 24M13 19c10 5 28 5 38 0M13 45c10-5 28-5 38 0" />
      </svg>
    </span>
  );
}

export function DevelopmentReadyView({
  busy = false,
  commandState = busy ? "pending" : "neutral",
  message,
  lastAction,
  onRecordSharedFloor,
  onRunCheckpoint,
  onRunPeopleCheckpoint,
  onRunRecoveryCheckpoint,
  onSavePlan,
  preview = false,
  roster,
  section,
  selectedId,
  setSection,
  setSelectedId,
  view
}: {
  busy?: boolean;
  commandState?: CommandStatusState;
  message: string;
  lastAction?: string | undefined;
  onRecordSharedFloor: (partnerId: string) => void;
  onRunCheckpoint: () => void;
  onRunPeopleCheckpoint: () => void;
  onRunRecoveryCheckpoint: () => void;
  onSavePlan: (plan: DevelopmentTrainingPlan) => void;
  preview?: boolean;
  roster?: ProgramRosterView | undefined;
  section: DevelopmentSection;
  selectedId: string;
  setSection: (section: DevelopmentSection) => void;
  setSelectedId: (playerId: string) => void;
  view: DevelopmentView;
}): React.JSX.Element {
  const phone = usePhone();
  const rosterPicker = useRef<HTMLDetailsElement>(null);
  const pickerTrigger = useRef<HTMLElement>(null);
  function choosePlayer(id: string) {
    setSelectedId(id);
    if (rosterPicker.current) {
      rosterPicker.current.open = false;
      pickerTrigger.current?.focus();
    }
  }
  const selected =
    view.players.find((player) => player.playerId === selectedId) ??
    view.players[0]!;
  const [draft, setDraft] = useState<DevelopmentTrainingPlan>(
    selected.trainingPlan
  );
  const [partnerId, setPartnerId] = useState(
    view.players.find((player) => player.playerId !== selected.playerId)
      ?.playerId ?? ""
  );
  const partner = view.players.find((p) => p.playerId === partnerId);
  const pair = view.team.sharedFloor?.find(
    (row) =>
      (row.first === selected.playerId && row.second === partnerId) ||
      (row.second === selected.playerId && row.first === partnerId)
  );
  const [pendingDecision, setPendingDecision] =
    useState<PendingDevelopmentDecision>();
  const decisionTriggerRef = useRef<HTMLButtonElement | null>(null);
  const rowRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const trainingTabRef = useRef<HTMLButtonElement | null>(null);
  const chemistryTabRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setDraft(selected.trainingPlan);
    setPartnerId((current) =>
      current !== selected.playerId &&
      view.players.some((player) => player.playerId === current)
        ? current
        : (view.players.find((player) => player.playerId !== selected.playerId)
            ?.playerId ?? "")
    );
  }, [selected.playerId, selected.trainingPlan, view.players]);

  function handleRosterKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number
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
    const next = developmentRosterNextIndex(
      event.key,
      index,
      view.players.length
    );
    const player = view.players[next];
    if (player !== undefined) setSelectedId(player.playerId);
    rowRefs.current[next]?.focus();
  }

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    current: DevelopmentSection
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
    const next = developmentTabNextSection(event.key, current);
    setSection(next);
    (next === "training"
      ? trainingTabRef.current
      : chemistryTabRef.current
    )?.focus();
  }

  const topAttributes = attributeLabels
    .map(([key, label]) => [label, selected.attributes[key]] as const)
    .toSorted((left, right) => right[1] - left[1])
    .slice(0, 6);
  const totalInbox = view.players.reduce(
    (total, player) => total + player.inbox.length,
    0
  );
  const selectedRosterPlayer = roster?.players.find(
    (player) => player.id === selected.playerId
  );
  const selectedRotation = roster?.assignments.find(
    (assignment) => assignment.playerId === selected.playerId
  );
  const selectedAvailability = developmentAvailabilitySummary(selected);
  const savedPlan = selected.trainingPlan;
  const changes = trainingPlanChanges(savedPlan, draft);
  const planChanged = changes.length > 0;

  function stageDecision(
    trigger: HTMLButtonElement,
    decision: PendingDevelopmentDecision
  ): void {
    decisionTriggerRef.current = trigger;
    setPendingDecision(decision);
  }

  function commitPendingDecision(): void {
    if (pendingDecision === undefined) return;
    switch (pendingDecision.kind) {
      case "weekly-checkpoint":
        onRunCheckpoint();
        break;
      case "people-checkpoint":
        onRunPeopleCheckpoint();
        break;
      case "recovery-checkpoint":
        onRunRecoveryCheckpoint();
        break;
      case "shared-floor":
        if (partnerId !== "") onRecordSharedFloor(partnerId);
        break;
    }
  }

  const rosterTable = (
    <section
      aria-labelledby="development-roster-title"
      className="development-roster arena-card"
    >
      <header className="development-card-heading">
        <div>
          <h2 id="development-roster-title">Roster</h2>
        </div>
        <span>{view.players.length} players</span>
      </header>
      <div className="table-scroll development-table-scroll" tabIndex={0}>
        <table className="data-table development-table">
          <caption className="sr-only">
            Player development, morale, role satisfaction, and availability
          </caption>
          <thead>
            <tr>
              <th scope="col">Player</th>
              <th scope="col">Morale</th>
              <th scope="col">Trust</th>
              <th scope="col">Portal</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {view.players.map((player, index) => {
              const isSelected = player.playerId === selected.playerId;
              const rosterPlayer = roster?.players.find(
                (candidate) => candidate.id === player.playerId
              );
              const availability = developmentAvailabilitySummary(player);
              return (
                <tr
                  className={isSelected ? "is-selected" : undefined}
                  key={player.playerId}
                >
                  <th scope="row">
                    <button
                      aria-controls="development-player-profile"
                      aria-pressed={isSelected}
                      className="development-player-button"
                      onClick={() => choosePlayer(player.playerId)}
                      onKeyDown={(event) => handleRosterKeyDown(event, index)}
                      ref={(element) => {
                        rowRefs.current[index] = element;
                      }}
                      tabIndex={isSelected ? 0 : -1}
                      type="button"
                    >
                      <PlayerIdentity
                        badge={
                          rosterPlayer?.jerseyNumber ??
                          positionLabel(player.primaryPosition)
                        }
                        classYear={classLabel(player.classYear)}
                        identityKey={player.playerId}
                        name={`${player.firstName} ${player.lastName}`}
                        overall={player.overall}
                        position={positionLabel(player.primaryPosition)}
                        status={
                          phone
                            ? availability.gameStatus
                            : friendly(player.archetype)
                        }
                        variant="row"
                      />
                    </button>
                  </th>
                  <td className={metricTone(player.morale)}>
                    {score(player.morale)}
                  </td>
                  <td className={metricTone(player.coachTrust)}>
                    {score(player.coachTrust)}
                  </td>
                  <td className={metricTone(player.portalRisk, true)}>
                    {score(player.portalRisk)}%
                  </td>
                  <td>
                    <span
                      className={`development-status-badge ${
                        player.availability.available
                          ? "development-status-badge--positive"
                          : "development-status-badge--danger"
                      }`}
                    >
                      {player.availability.available
                        ? `${availability.gameStatus} · ${score(
                            player.availability.shortTermFatigue
                          )}% fatigue`
                        : availability.gameStatus}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );

  return (
    <>
      <div
        aria-busy={commandState === "pending"}
        aria-hidden={pendingDecision === undefined ? undefined : true}
        className="development-workspace"
        inert={pendingDecision === undefined ? undefined : true}
      >
        <section
          aria-label="Development program pulse"
          className="development-hero arena-card arena-card--hero"
        >
          <h2 className="sr-only">Weekly practice plan</h2>
          <dl className="development-pulse">
            <div>
              <dt>Team OVR</dt>
              <dd>{view.team.averageOverall}</dd>
              <small>team average</small>
            </div>
            <div>
              <dt>Morale</dt>
              <dd className={metricTone(view.team.averageMorale)}>
                {score(view.team.averageMorale)}
              </dd>
              <small>{moraleLabel(view.team.averageMorale)}</small>
            </div>
            <div>
              <dt>Familiarity</dt>
              <dd>
                {view.team.averagePairFamiliarity === null
                  ? "—"
                  : score(view.team.averagePairFamiliarity)}
              </dd>
              <small>{view.team.trackedPairCount} tracked pairs</small>
            </div>
            <div>
              <dt>Staff alerts</dt>
              <dd
                className={totalInbox > 0 ? "development-value--warning" : ""}
              >
                {view.team.actionableDecisionCount}
              </dd>
              <small>{friendly(view.team.leadershipStatus)}</small>
            </div>
          </dl>
        </section>

        <div
          className="development-section-tabs"
          role="tablist"
          aria-label="Development views"
        >
          <button
            aria-controls="development-training-panel"
            aria-selected={section === "training"}
            id="development-training-tab"
            onClick={() => setSection("training")}
            onKeyDown={(event) => handleTabKeyDown(event, "training")}
            ref={trainingTabRef}
            role="tab"
            tabIndex={section === "training" ? 0 : -1}
            type="button"
          >
            Development
          </button>
          <button
            aria-controls="development-chemistry-panel"
            aria-selected={section === "chemistry"}
            id="development-chemistry-tab"
            onClick={() => setSection("chemistry")}
            onKeyDown={(event) => handleTabKeyDown(event, "chemistry")}
            ref={chemistryTabRef}
            role="tab"
            tabIndex={section === "chemistry" ? 0 : -1}
            type="button"
          >
            Chemistry & people
          </button>
        </div>

        <div
          className="development-layout"
          id={
            section === "training"
              ? "development-training-panel"
              : "development-chemistry-panel"
          }
          role="tabpanel"
          aria-labelledby={
            section === "training"
              ? "development-training-tab"
              : "development-chemistry-tab"
          }
        >
          {phone ? (
            <details className="practice-picker" ref={rosterPicker}>
              <summary ref={pickerTrigger}>
                Change player · {view.players.length} players
              </summary>
              {rosterTable}
            </details>
          ) : (
            rosterTable
          )}
          <aside
            aria-labelledby="development-profile-title"
            className="development-profile arena-card"
            id="development-player-profile"
          >
            <header className="development-profile__header">
              <div
                className="development-profile-identity"
                style={{ gridColumn: "1 / -1" }}
              >
                <h2 className="sr-only" id="development-profile-title">
                  Selected player: {selected.firstName} {selected.lastName}
                </h2>
                <PlayerIdentity
                  badge={
                    selectedRosterPlayer?.jerseyNumber ??
                    positionLabel(selected.primaryPosition)
                  }
                  classYear={classLabel(selected.classYear)}
                  identityKey={selected.playerId}
                  name={`${selected.firstName} ${selected.lastName}`}
                  overall={selected.overall}
                  position={positionLabel(selected.primaryPosition)}
                  status={`${selectedRotation?.totalMinutes ?? 0} min · ${selectedAvailability.gameStatus}`}
                  variant="profile"
                />
              </div>
            </header>

            {section === "training" ? (
              <>
                <section
                  aria-labelledby="training-plan-title"
                  className="development-plan"
                >
                  <header>
                    <div>
                      <h3 id="training-plan-title">Individual training plan</h3>
                    </div>
                    <span className="development-plan__saved">
                      {preview
                        ? "Preview plan · not saved"
                        : planChanged
                          ? "Unsaved changes"
                          : "Saved"}
                    </span>
                  </header>
                  <label>
                    Skill focus
                    <select
                      disabled={busy}
                      onChange={({ currentTarget: { value } }) =>
                        setDraft((current) => ({
                          ...current,
                          skillFocus:
                            value === ""
                              ? null
                              : (value as DevelopmentSkillFocus)
                        }))
                      }
                      value={draft.skillFocus ?? ""}
                    >
                      <option value="">Balanced</option>
                      {skillOptions.map((option) => (
                        <option key={option} value={option}>
                          {friendly(option)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Tendency focus
                    <select
                      disabled={busy}
                      onChange={({ currentTarget: { value } }) =>
                        setDraft((current) => ({
                          ...current,
                          tendencyFocus:
                            value === ""
                              ? null
                              : (value as DevelopmentTendencyFocus)
                        }))
                      }
                      value={draft.tendencyFocus ?? ""}
                    >
                      <option value="">No tendency intervention</option>
                      {tendencyOptions.map((option) => (
                        <option key={option} value={option}>
                          {friendly(option)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {practiceRanges.map(([key, label]) => (
                    <label className="development-range" key={key}>
                      <span>
                        {label} <strong>{score(draft[key])}</strong>
                      </span>
                      <input
                        disabled={busy}
                        max={1000}
                        min={0}
                        onChange={({ currentTarget: { value } }) =>
                          setDraft((current) => ({
                            ...current,
                            [key]: Number(value)
                          }))
                        }
                        step={10}
                        type="range"
                        value={draft[key]}
                      />
                    </label>
                  ))}
                  {planChanged && (
                    <dl
                      className="development-plan-impact"
                      aria-label="Saved and proposed plan"
                    >
                      {changes.map(({ label, before, after }) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>
                            {before} <span aria-hidden="true">→</span>
                            <strong>{after}</strong>
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  <div className="development-actions">
                    <button
                      className={
                        planChanged
                          ? "button button--primary"
                          : "button button--secondary"
                      }
                      disabled={busy || !planChanged}
                      onClick={() => onSavePlan(draft)}
                      type="button"
                    >
                      Save training plan
                    </button>
                    {lastAction === "Training plan" && (
                      <CommandStatus
                        label="Training plan"
                        message={message}
                        state={commandState}
                      />
                    )}
                    <button
                      aria-describedby="development-checkpoint-order"
                      className={
                        planChanged
                          ? "button button--secondary"
                          : "button button--primary"
                      }
                      disabled={busy || planChanged}
                      onClick={(event) =>
                        stageDecision(event.currentTarget, {
                          confirmLabel: "Run practice week",
                          description: `Run one week of the saved plan for ${selected.firstName} ${selected.lastName}. Staff evaluations and workload may change; no rating gain is guaranteed.`,
                          kind: "weekly-checkpoint",
                          subject: `${selected.firstName} ${selected.lastName} · saved training plan`,
                          title: "Run the weekly development checkpoint?"
                        })
                      }
                      type="button"
                    >
                      Run weekly checkpoint
                    </button>
                    {lastAction === "Weekly development checkpoint" && (
                      <CommandStatus
                        label="Weekly development checkpoint"
                        message={message}
                        state={commandState}
                      />
                    )}
                  </div>
                  <p
                    className="development-checkpoint-order"
                    id="development-checkpoint-order"
                  >
                    {planChanged
                      ? "Save this practice plan before advancing player development."
                      : "Checkpoint ready. Outcomes are calculated only after confirmation."}
                  </p>
                </section>
              </>
            ) : (
              <section
                aria-labelledby="chemistry-actions-title"
                className="development-chemistry"
              >
                <header>
                  <h3 id="chemistry-actions-title">Chemistry review</h3>
                </header>
                <div className="development-chemistry__read">
                  <div>
                    <span>Leadership</span>
                    <strong>{friendly(view.team.leadershipStatus)}</strong>
                  </div>
                  <div>
                    <span>Coach trust</span>
                    <strong>{score(selected.coachTrust)}</strong>
                  </div>
                  <div>
                    <span>Portal risk</span>
                    <strong>{score(selected.portalRisk)}%</strong>
                  </div>
                  <div>
                    <span>Staff alerts</span>
                    <strong>{selected.inbox.length}</strong>
                  </div>
                </div>
                <label>
                  Shared-floor partner
                  <select
                    disabled={busy}
                    onChange={(event) =>
                      setPartnerId(event.currentTarget.value)
                    }
                    value={partnerId}
                  >
                    {view.players
                      .filter((player) => player.playerId !== selected.playerId)
                      .map((player) => (
                        <option key={player.playerId} value={player.playerId}>
                          {player.firstName} {player.lastName}
                        </option>
                      ))}
                  </select>
                </label>
                {partner && view.team.sharedFloor && (
                  <p className="shared-floor-totals" aria-live="polite">
                    {pair
                      ? `${pair.possessions.toLocaleString("en-US")} shared possession${pair.possessions === 1 ? "" : "s"} · ${pair.practices} practice${pair.practices === 1 ? "" : "s"} together`
                      : "No shared work recorded for this pair."}
                  </p>
                )}
                <div className="development-actions development-actions--stacked">
                  <button
                    className="button button--secondary"
                    disabled={busy || partnerId === ""}
                    onClick={(event) =>
                      stageDecision(event.currentTarget, {
                        confirmLabel: "Record shared-floor work",
                        description: `Add 100 shared possessions and two practices for ${selected.firstName} ${selected.lastName} and ${partner?.firstName} ${partner?.lastName}.`,
                        kind: "shared-floor",
                        subject: `${selected.firstName} ${selected.lastName} · shared-floor work`,
                        title: "Record this shared-floor work?"
                      })
                    }
                    type="button"
                  >
                    Record shared-floor work
                  </button>
                  {lastAction === "Shared-floor work" && (
                    <CommandStatus
                      label="Shared-floor work"
                      message={message}
                      state={commandState}
                    />
                  )}
                  <button
                    className="button button--primary"
                    disabled={busy}
                    onClick={(event) =>
                      stageDecision(event.currentTarget, {
                        confirmLabel: "Run people checkpoint",
                        description: `Reassess morale, coach trust, role satisfaction, and portal risk for ${selected.firstName} ${selected.lastName} using the current roster situation.`,
                        kind: "people-checkpoint",
                        subject: `${selected.firstName} ${selected.lastName} · people state`,
                        title: "Run the people checkpoint?"
                      })
                    }
                    type="button"
                  >
                    Run people checkpoint
                  </button>
                  {lastAction === "People checkpoint" && (
                    <CommandStatus
                      label="People checkpoint"
                      message={message}
                      state={commandState}
                    />
                  )}
                  <button
                    className="button button--secondary"
                    disabled={busy}
                    onClick={(event) =>
                      stageDecision(event.currentTarget, {
                        confirmLabel: "Run recovery checkpoint",
                        description: `Review ${selected.firstName} ${selected.lastName}'s recovery and eligibility after seven days of training, medical support, academics, and team activity.`,
                        kind: "recovery-checkpoint",
                        subject: `${selected.firstName} ${selected.lastName} · recovery and eligibility`,
                        title: "Run recovery and eligibility?"
                      })
                    }
                    type="button"
                  >
                    Run recovery & eligibility
                  </button>
                  {lastAction === "Recovery and eligibility checkpoint" && (
                    <CommandStatus
                      label="Recovery and eligibility checkpoint"
                      message={message}
                      state={commandState}
                    />
                  )}
                </div>
                {selected.inbox.length > 0 && (
                  <ul className="development-decision-list">
                    {selected.inbox.map((decision) => (
                      <li key={decision.decisionId}>
                        <span>
                          {friendly(decision.kind)}
                          {decision.availableActions.length > 0 && (
                            <small>
                              Staff suggestions ·{" "}
                              {decision.availableActions.join(" or ")}
                            </small>
                          )}
                        </span>
                        <strong>Urgency {score(decision.urgency)}</strong>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            <details
              className="practice-report coaching-detail"
              key={selected.playerId}
            >
              <summary>Ratings, eligibility and workload</summary>
              <div className="development-evaluation-grid">
                <div>
                  <span>Staff potential range</span>
                  <strong>
                    {selected.potentialRange[0]}–{selected.potentialRange[1]}
                  </strong>
                  <small>
                    {score(selected.potentialConfidence)}% confidence
                  </small>
                </div>
                <div>
                  <span>Rotation role</span>
                  <strong>{selectedRotation?.totalMinutes ?? 0} minutes</strong>
                  <small>
                    {selectedRosterPlayer === undefined
                      ? friendly(selected.personalityArchetype)
                      : `${friendly(selectedRosterPlayer.availability)} · ${friendly(
                          selectedRosterPlayer.eligibility
                        )} · saved roster`}
                  </small>
                </div>
                <div>
                  <span>Game-night status</span>
                  <strong>{selectedAvailability.gameStatus}</strong>
                  <small>{selectedAvailability.injury}</small>
                </div>
                <div>
                  <span>Eligibility & load</span>
                  <strong>{selectedAvailability.eligibility}</strong>
                  <small>{selectedAvailability.load}</small>
                </div>
              </div>

              <section
                aria-labelledby="attribute-read-title"
                className="development-attribute-read"
              >
                <header>
                  <h3 id="attribute-read-title">
                    Current staff attribute read
                  </h3>
                  <span>1–100</span>
                </header>
                {topAttributes.map(([label, value]) => (
                  <RatingBar key={label} label={label} value={value} />
                ))}
              </section>
            </details>
            {selected.latestDevelopment !== null && (
              <section className="development-latest">
                <span className="section-kicker">Latest review</span>
                <strong>
                  {selected.latestDevelopment.deltas.length} tracked change
                  {selected.latestDevelopment.deltas.length === 1 ? "" : "s"}
                </strong>
                <p>
                  {selected.latestDevelopment.explanations[0]?.summary ??
                    "The checkpoint completed without a public rating change."}
                </p>
              </section>
            )}
          </aside>
        </div>

        {lastAction === undefined && (
          <CommandStatus
            className="development-live-region"
            label={busy ? "Saving development plan" : "Development status"}
            message={message}
            state={commandState}
          />
        )}
      </div>
      {pendingDecision !== undefined && (
        <CommandConfirmationDialog
          busy={busy}
          cancelLabel="Keep current development state"
          confirmLabel={pendingDecision.confirmLabel}
          description={pendingDecision.description}
          onCancel={() => setPendingDecision(undefined)}
          onConfirm={() => {
            commitPendingDecision();
            setPendingDecision(undefined);
          }}
          returnFocusRef={decisionTriggerRef}
          subject={pendingDecision.subject}
          title={pendingDecision.title}
        />
      )}
    </>
  );
}

export function DevelopmentViewRoute({
  onSelectedPlayerChange,
  programId,
  roster,
  selectedPlayerId
}: {
  onSelectedPlayerChange?: ((playerId: string) => void) | undefined;
  programId: string | undefined;
  roster?: ProgramRosterView | undefined;
  selectedPlayerId?: string | undefined;
}): React.JSX.Element {
  const rendererIsDemo = developmentApi() === undefined;
  const [status, setStatus] = useState<DevelopmentStatus>(
    rendererIsDemo ? "demo" : "loading"
  );
  const [view, setView] = useState<DevelopmentView | undefined>(
    rendererIsDemo ? DEVELOPMENT_PREVIEW_VIEW : undefined
  );
  const [selectedId, setSelectedId] = useState(
    rendererIsDemo &&
      selectedPlayerId !== undefined &&
      DEVELOPMENT_PREVIEW_VIEW.players.some(
        (player) => player.playerId === selectedPlayerId
      )
      ? selectedPlayerId
      : rendererIsDemo
        ? DEVELOPMENT_PREVIEW_VIEW.players[0]!.playerId
        : ""
  );
  const selectedPlayerIdRef = useRef(selectedPlayerId);
  const [section, setSection] = useState<DevelopmentSection>("training");
  const [message, setMessage] = useState("Loading the saved development plan…");
  const [lastAction, setLastAction] = useState<string>();
  const [retryGeneration, setRetryGeneration] = useState(0);
  const coordinatorRef = useRef(new DevelopmentRequestCoordinator());

  const accept = useCallback(
    (result: DevelopmentCommandResult): DevelopmentView => {
      const next = requireDevelopment(result);
      if (programId === undefined || next.programId !== programId) {
        throw new Error("program-mismatch");
      }
      const preferredPlayerId = selectedPlayerIdRef.current;
      setView(next);
      setSelectedId((current) =>
        resolveDevelopmentSelectedId(next.players, current, preferredPlayerId)
      );
      return next;
    },
    [programId]
  );

  useEffect(() => {
    selectedPlayerIdRef.current = selectedPlayerId;
    if (
      selectedPlayerId !== undefined &&
      view?.players.some((player) => player.playerId === selectedPlayerId)
    ) {
      setSelectedId(selectedPlayerId);
    }
  }, [selectedPlayerId, view]);

  function selectPlayer(playerId: string): void {
    setLastAction(undefined);
    setSelectedId(playerId);
    onSelectedPlayerChange?.(playerId);
  }

  const hydrationKey = developmentHydrationKey(programId, retryGeneration);

  useEffect(() => {
    const ticket = coordinatorRef.current.begin();
    const api = developmentApi();
    if (api === undefined && rendererIsDemo) {
      return () => coordinatorRef.current.invalidate();
    }
    if (api === undefined || programId === undefined) {
      if (coordinatorRef.current.isCurrent(ticket)) {
        setView(undefined);
        setStatus("unavailable");
        setMessage(
          api === undefined
            ? "Player development is unavailable right now."
            : "Load a dynasty program before opening development."
        );
      }
      return () => coordinatorRef.current.invalidate();
    }
    setView(undefined);
    setStatus("loading");
    setMessage("Loading the saved development plan…");
    void api
      .loadDevelopment({
        contractVersion: CONTRACT_VERSION,
        requestId: requestId("load")
      })
      .then((result) => {
        if (!coordinatorRef.current.isCurrent(ticket)) return;
        const loaded = accept(result);
        if (
          loaded.players.some(
            (player) =>
              player.playerId === selectedPlayerIdRef.current &&
              player.inbox.length
          )
        )
          setSection("chemistry");
        setStatus("ready");
        setMessage("Player development loaded.");
      })
      .catch((error: unknown) => {
        if (!coordinatorRef.current.isCurrent(ticket)) return;
        setView(undefined);
        setStatus(boundaryCode(error) === "not-found" ? "empty" : "error");
        setMessage(
          boundaryCode(error) === "not-found"
            ? "This dynasty has no development plan yet. Set it up once to begin practice decisions."
            : developmentErrorMessage(error)
        );
      });
    return () => coordinatorRef.current.invalidate();
  }, [accept, hydrationKey, programId, rendererIsDemo]);

  async function initialize(): Promise<void> {
    const api = developmentApi();
    if (api === undefined || programId === undefined) {
      setStatus("unavailable");
      setMessage("Load a dynasty before initializing development.");
      return;
    }
    const ticket = coordinatorRef.current.beginMutation();
    if (ticket === undefined) {
      setMessage(
        "Finish the current development action before starting another."
      );
      return;
    }
    setStatus("busy");
    setMessage(
      "Preparing the recruiting, financial, and development checkpoints…"
    );
    try {
      let economy;
      try {
        economy = await api.loadEconomy({
          contractVersion: CONTRACT_VERSION,
          requestId: requestId("economy-load")
        });
      } catch (economyLoadError) {
        if (boundaryCode(economyLoadError) !== "not-found") {
          throw economyLoadError;
        }
        let recruiting;
        try {
          recruiting = await api.loadRecruitingBoard({
            contractVersion: CONTRACT_VERSION,
            requestId: requestId("recruiting-load")
          });
        } catch (recruitingLoadError) {
          if (boundaryCode(recruitingLoadError) !== "not-found") {
            throw recruitingLoadError;
          }
          try {
            recruiting = await api.initializeRecruiting({
              contractVersion: CONTRACT_VERSION,
              requestId: requestId("recruiting-init"),
              programId,
              checkpointAction: "continue"
            });
          } catch (recruitingInitError) {
            if (boundaryCode(recruitingInitError) !== "conflict") {
              throw recruitingInitError;
            }
            recruiting = await api.loadRecruitingBoard({
              contractVersion: CONTRACT_VERSION,
              requestId: requestId("recruiting-race-load")
            });
          }
        }
        if (
          recruiting.board === undefined ||
          recruiting.board.program.id !== programId
        ) {
          throw new Error("program-mismatch", { cause: economyLoadError });
        }
        try {
          economy = await api.initializeEconomy({
            contractVersion: CONTRACT_VERSION,
            requestId: requestId("economy-init"),
            programId,
            expectedCheckpointDigest: recruiting.board.checkpointDigest,
            checkpointAction: "continue"
          });
        } catch (economyInitError) {
          if (boundaryCode(economyInitError) !== "conflict") {
            throw economyInitError;
          }
          economy = await api.loadEconomy({
            contractVersion: CONTRACT_VERSION,
            requestId: requestId("economy-race-load")
          });
        }
      }
      if (!coordinatorRef.current.isCurrent(ticket)) return;
      if (
        economy.economy === undefined ||
        economy.economy.programId !== programId
      ) {
        throw new Error("program-mismatch");
      }

      let initialized;
      let raced = false;
      try {
        initialized = await api.initializeDevelopment({
          contractVersion: CONTRACT_VERSION,
          requestId: requestId("initialize"),
          programId,
          expectedCheckpointDigest: economy.economy.checkpointDigest,
          checkpointAction: "continue"
        });
      } catch (initializeError) {
        if (boundaryCode(initializeError) !== "conflict") throw initializeError;
        initialized = await api.loadDevelopment({
          contractVersion: CONTRACT_VERSION,
          requestId: requestId("initialize-race-load")
        });
        raced = true;
      }
      if (!coordinatorRef.current.isCurrent(ticket)) return;
      accept(initialized);
      setStatus("ready");
      setMessage(
        raced
          ? "Development was initialized by another operation and reloaded safely."
          : initialized.idempotentReplay
            ? "The original initialization result was replayed without another change."
            : "Development plan prepared and saved."
      );
    } catch (error) {
      if (!coordinatorRef.current.isCurrent(ticket)) return;
      setStatus("error");
      setMessage(developmentErrorMessage(error));
    } finally {
      coordinatorRef.current.finishMutation(ticket);
    }
  }

  async function mutate(
    label: string,
    operation: (
      api: NonNullable<Window["cbb"]>,
      current: DevelopmentView,
      player: DevelopmentPlayerView
    ) => Promise<DevelopmentCommandResult>,
    partnerId?: string
  ): Promise<void> {
    const api = developmentApi();
    const current = view;
    const player =
      current?.players.find((candidate) => candidate.playerId === selectedId) ??
      current?.players[0];
    if (api === undefined || current === undefined || player === undefined) {
      return;
    }
    const ticket = coordinatorRef.current.beginMutation();
    if (ticket === undefined) {
      setMessage(
        "Finish the current development action before starting another."
      );
      return;
    }
    const partner = current.players.find((p) => p.playerId === partnerId);
    setLastAction(label);
    setStatus("busy");
    setMessage(`${label}…`);
    try {
      const result = await operation(api, current, player);
      if (!coordinatorRef.current.isCurrent(ticket)) return;
      accept(result);
      setStatus("ready");
      setMessage(
        result.status === "cancelled"
          ? `${label} was canceled. No changes were saved.`
          : result.idempotentReplay
            ? `${label} replayed without another state change.`
            : partner
              ? `Saved 100 shared possessions and two practices for ${player.lastName} and ${partner.lastName}.`
              : `${label} saved.`
      );
    } catch (error) {
      if (!coordinatorRef.current.isCurrent(ticket)) return;
      setStatus("error");
      setMessage(developmentErrorMessage(error));
    } finally {
      coordinatorRef.current.finishMutation(ticket);
    }
  }

  function base(current: DevelopmentView) {
    return {
      contractVersion: CONTRACT_VERSION,
      requestId: requestId("mutation"),
      expectedRevision: current.revision,
      expectedDigest: current.digest,
      expectedCheckpointDigest: current.checkpointDigest,
      checkpointAction: "continue" as const
    };
  }

  const activeView =
    status === "demo" ? view : view?.programId === programId ? view : undefined;

  if ((status === "loading" || status === "busy") && activeView === undefined) {
    return (
      <RouteState
        className="development-state"
        kicker="Practice and development"
        message={message}
        state="loading"
        title="Loading the player growth room"
      />
    );
  }

  if (activeView === undefined) {
    const canInitialize =
      status === "empty" &&
      developmentApi() !== undefined &&
      programId !== undefined;
    const canRetry = developmentApi() !== undefined && programId !== undefined;
    return (
      <RouteState
        actions={
          <button
            className={`button ${canInitialize ? "button--primary" : "button--secondary"}`}
            disabled={!canInitialize && !canRetry}
            onClick={() =>
              void (canInitialize
                ? initialize()
                : setRetryGeneration((generation) => generation + 1))
            }
            type="button"
          >
            {canInitialize
              ? "Initialize development"
              : canRetry
                ? "Retry load"
                : "Dynasty required"}
          </button>
        }
        className="development-state"
        kicker="Practice and development"
        message={message}
        state={
          status === "empty"
            ? "empty"
            : status === "error"
              ? "error"
              : "unavailable"
        }
        title={
          status === "empty"
            ? "Open the player development room"
            : "Development is unavailable"
        }
      />
    );
  }

  return (
    <DevelopmentReadyView
      busy={status === "busy" || status === "demo"}
      commandState={
        status === "busy"
          ? "pending"
          : status === "error"
            ? "error"
            : /saved|checkpoint|updated|recorded/i.test(message)
              ? "saved"
              : "neutral"
      }
      message={
        status === "demo"
          ? "Practice preview. Controls are disabled and no save is changed."
          : message
      }
      lastAction={lastAction}
      onRecordSharedFloor={(partnerId) =>
        void mutate(
          "Shared-floor work",
          (api, current, player) =>
            api.recordDevelopmentSharedFloor({
              base: base(current),
              firstPlayerId: player.playerId,
              secondPlayerId: partnerId,
              sharedPossessions: 100,
              sharedPractices: 2,
              sharedSeasons: 0
            }),
          partnerId
        )
      }
      onRunCheckpoint={() =>
        void mutate("Weekly development checkpoint", (api, current, player) =>
          api.runDevelopmentCheckpoint({
            base: base(current),
            playerId: player.playerId,
            checkpointId: requestId("weekly-checkpoint"),
            days: 7,
            coachDevelopment: 74,
            practiceQuality: 760,
            facilityQuality: 720,
            gameExperience: 620
          })
        )
      }
      onRunPeopleCheckpoint={() =>
        void mutate("People checkpoint", (api, current, player) =>
          api.runDevelopmentPeopleCheckpoint({
            base: base(current),
            playerId: player.playerId,
            checkpointId: requestId("people-checkpoint"),
            teamSuccess: 650,
            individualPerformance: 620,
            recentRole: player.roleSatisfaction,
            relationshipEvents: [],
            leadershipTension: 260
          })
        )
      }
      onRunRecoveryCheckpoint={() =>
        void mutate(
          "Recovery and eligibility checkpoint",
          (api, current, player) =>
            api.runDevelopmentRecoveryCheckpoint({
              base: base(current),
              playerId: player.playerId,
              checkpointId: requestId("recovery-checkpoint"),
              days: 7,
              minutesLoad: 610,
              travelLoad: 320,
              recoveryEmphasis: player.trainingPlan.recoveryEmphasis,
              sportsMedicine: 760,
              academicLoad: 540,
              academicSupport: player.academics.supportLevel,
              teamCulture: current.team.averageCoachTrust
            })
        )
      }
      onSavePlan={(plan) =>
        void mutate("Training plan", (api, current, player) =>
          api.setDevelopmentTrainingPlan({
            base: base(current),
            playerId: player.playerId,
            plan
          })
        )
      }
      preview={status === "demo"}
      {...(roster === undefined ? {} : { roster })}
      section={section}
      selectedId={selectedId || activeView.players[0]!.playerId}
      setSection={setSection}
      setSelectedId={selectPlayer}
      view={activeView}
    />
  );
}
