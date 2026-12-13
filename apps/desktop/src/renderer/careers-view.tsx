import {
  CONTRACT_VERSION,
  type CareersPublicAction,
  type CareersRetentionKind,
  type CareersCommandResult,
  type CareersView,
  type DynastyMode,
  type ProgramView,
  type ProgramRosterView
} from "@cbb/contracts";
import {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
  type KeyboardEvent
} from "react";

import {
  careersDeadlineRead,
  careersDecisionAvailability,
  careersWindowState
} from "./careers-decision-model.js";
import {
  CareersRequestCoordinator,
  careersReducer,
  createCareersState
} from "./careers-store.js";
import {
  CommandConfirmationDialog,
  CommandStatus,
  RouteState,
  type CommandStatusState
} from "./command-state.js";
import { PlayerIdentity } from "./identity-system.js";
import { OffseasonDecisionRail } from "./offseason-decision-rail.js";
import { ProgramMark } from "./program-mark.js";
import { createRendererRequestId } from "./request-id.js";

const ATOMIC_AUTHORITY_COPY =
  "This save can be reviewed, but player moves are unavailable until the connected dynasty enables both roster and financial decisions.";

export type CareersDecisionCommandState =
  "idle" | "busy" | "saved" | "conflict" | "error";

interface RetentionConversation {
  description: string;
  kind: CareersRetentionKind;
  label: string;
}

interface RetentionPreparation {
  attentionCost: number;
  description: string;
  label: string;
  quality: number;
}

interface PendingCareersDecision {
  action: CareersPublicAction;
  confirmLabel: string;
  description: string;
  subject: string;
  title: string;
}

const retentionConversations: readonly RetentionConversation[] = [
  {
    description: "Clarify minutes, usage, and the path to a larger role.",
    kind: "discuss-role-path",
    label: "Role path"
  },
  {
    description: "Connect the weekly plan to concrete growth priorities.",
    kind: "clarify-development-plan",
    label: "Development plan"
  },
  {
    description: "Explain what remains protected if the staff changes.",
    kind: "add-coach-change-protection",
    label: "Coach-change protection"
  },
  {
    description: "Offer a defined voice in the locker room and huddle.",
    kind: "offer-leadership-role",
    label: "Leadership role"
  },
  {
    description: "Walk through the latest professional evaluation honestly.",
    kind: "present-draft-feedback",
    label: "Draft feedback"
  },
  {
    description: "Address a known trust or expectation breakdown directly.",
    kind: "resolve-conflict",
    label: "Resolve conflict"
  }
];

const retentionPreparations: readonly RetentionPreparation[] = [
  {
    attentionCost: 120,
    description: "A focused check-in with limited preparation.",
    label: "Check-in",
    quality: 450
  },
  {
    attentionCost: 260,
    description: "A prepared meeting backed by the staff plan.",
    label: "Prepared meeting",
    quality: 700
  },
  {
    attentionCost: 450,
    description: "A full staff plan and direct follow-through.",
    label: "Full-court meeting",
    quality: 900
  }
];

function requestId(scope: string): string {
  return createRendererRequestId("careers-ui", scope);
}

function careersApi(): Window["cbb"] | undefined {
  return typeof window === "undefined" ? undefined : window.cbb;
}

function boundaryCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return undefined;
  }
  return typeof error.code === "string" ? error.code : undefined;
}

export function careersErrorMessage(error: unknown): string {
  switch (boundaryCode(error)) {
    case "dependency-not-initialized":
      return "Player decisions are not ready yet. Reload the dynasty and try again.";
    case "atomic-authority-unavailable":
      return ATOMIC_AUTHORITY_COPY;
    case "conflict":
      return "Player decisions changed elsewhere. Reload before trying again.";
    case "duplicate-request":
      return "That Careers action is already in progress.";
    case "future-schema":
      return "This Careers state was created by a newer game version and cannot be changed here.";
    case "not-found":
      return "Player career decisions have not been set up for this dynasty.";
    case "timeout":
    case "utility-exited":
      return "Careers became temporarily unavailable. The previous state is unchanged; try again.";
    case "validation-failed":
    case "invalid-request":
      return "Player decisions were not changed because that action is no longer available.";
    default:
      return "Careers could not complete the action safely. The previous state is unchanged.";
  }
}

function requireCareers(result: CareersCommandResult): CareersView {
  if (result.careers === undefined) {
    throw new Error("missing-careers-view");
  }
  return result.careers;
}

function score(value: number): string {
  return `${Math.round(value / 10)}%`;
}

function commandStatusState(
  state: CareersDecisionCommandState
): CommandStatusState {
  switch (state) {
    case "busy":
      return "pending";
    case "saved":
      return "saved";
    case "conflict":
      return "warning";
    case "error":
      return "error";
    case "idle":
      return "neutral";
  }
}

function friendly(value: string): string {
  return value
    .replaceAll(/([a-z])([A-Z])/g, "$1 $2")
    .replaceAll(/[_-]/g, " ")
    .replaceAll(/\b\w/g, (letter) => letter.toUpperCase());
}

function recordString(
  record: Record<string, unknown> | null | undefined,
  key: string
): string | undefined {
  const value = record?.[key];
  return typeof value === "string" ? value : undefined;
}

function recordNumber(
  record: Record<string, unknown> | null | undefined,
  key: string
): number | undefined {
  const value = record?.[key];
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function classLabel(
  value: ProgramRosterView["players"][number]["classYear"]
): string {
  return {
    freshman: "Fr.",
    sophomore: "So.",
    junior: "Jr.",
    senior: "Sr.",
    graduate: "Gr."
  }[value];
}

function positionLabel(
  value: ProgramRosterView["players"][number]["primaryPosition"]
): string {
  return {
    pointGuard: "PG",
    shootingGuard: "SG",
    smallForward: "SF",
    powerForward: "PF",
    center: "C"
  }[value];
}

export function careersRosterNextIndex(
  key: "ArrowDown" | "ArrowUp" | "Home" | "End",
  index: number,
  playerCount: number
): number {
  if (playerCount <= 0) return 0;
  const last = Math.max(0, playerCount - 1);
  if (key === "Home") return 0;
  if (key === "End") return last;
  return key === "ArrowDown"
    ? (index + 1) % playerCount
    : (index - 1 + playerCount) % playerCount;
}

function CareersBallMark(): React.JSX.Element {
  return (
    <span aria-hidden="true" className="careers-ball-mark">
      <svg viewBox="0 0 64 64">
        <circle cx="32" cy="32" r="24" />
        <path d="M8 32h48M32 8c-9 8-14 16-14 24s5 16 14 24M32 8c9 8 14 16 14 24s-5 16-14 24M13 19c10 5 28 5 38 0M13 45c10-5 28-5 38 0" />
      </svg>
    </span>
  );
}

function deadlineCountdown(day: number, deadline: number): string {
  if (day > deadline) return `Closed on day ${deadline}`;
  if (day === deadline) return `Closes today · day ${deadline}`;
  return `${deadline - day} day${deadline - day === 1 ? "" : "s"} left · day ${deadline}`;
}

function CareersDeadlineRail({
  view
}: {
  view: CareersView;
}): React.JSX.Element {
  const { calendar, day } = view.index;
  const portalState = careersWindowState(
    day,
    calendar.portal_open_day,
    calendar.portal_close_day
  );
  const draftDeclaration = careersDeadlineRead(
    day,
    calendar.draft_declaration_deadline,
    "Draft declaration"
  );
  const draftWithdrawal = careersDeadlineRead(
    day,
    calendar.draft_withdrawal_deadline,
    "Draft withdrawal"
  );
  return (
    <section
      aria-label="Portal and draft calendar"
      className="careers-deadline-rail"
    >
      <div className="careers-deadline-rail__today">
        <span>Today</span>
        <strong>Day {day}</strong>
        <small>Decision period {view.checkpointSequence}</small>
      </div>
      <article data-window-state={portalState}>
        <span>Transfer portal</span>
        <strong>{friendly(portalState)}</strong>
        <small>
          {portalState === "upcoming"
            ? `Opens in ${calendar.portal_open_day - day} days · day ${calendar.portal_open_day}`
            : portalState === "open"
              ? deadlineCountdown(day, calendar.portal_close_day)
              : `Closed on day ${calendar.portal_close_day}`}
        </small>
      </article>
      <article data-window-state={draftDeclaration.state}>
        <span>{draftDeclaration.label}</span>
        <strong>{friendly(draftDeclaration.state)}</strong>
        <small>
          {deadlineCountdown(day, calendar.draft_declaration_deadline)}
        </small>
      </article>
      <article data-window-state={draftWithdrawal.state}>
        <span>{draftWithdrawal.label}</span>
        <strong>{friendly(draftWithdrawal.state)}</strong>
        <small>
          {deadlineCountdown(day, calendar.draft_withdrawal_deadline)}
        </small>
      </article>
    </section>
  );
}

function CareersDecisionDossier({
  player,
  playerName,
  view
}: {
  player: NonNullable<CareersView["player"]>;
  playerName: string;
  view: CareersView;
}): React.JSX.Element {
  const offers = Object.values(player.offers).toSorted(
    (left, right) =>
      left.quoted_terms.valid_through_day - right.quoted_terms.valid_through_day
  );
  const nextOffer = offers.find(
    (offer) => offer.quoted_terms.valid_through_day >= view.index.day
  );
  const nextDeadline = [
    {
      day: view.index.calendar.draft_declaration_deadline,
      label: "Draft declaration"
    },
    {
      day: view.index.calendar.portal_close_day,
      label: "Portal close"
    },
    {
      day: view.index.calendar.draft_withdrawal_deadline,
      label: "Draft withdrawal"
    },
    {
      day: view.index.calendar.enrollment_deadline,
      label: "Enrollment"
    }
  ]
    .filter((deadline) => deadline.day >= view.index.day)
    .toSorted((left, right) => left.day - right.day)[0];
  const portalLabel = friendly(player.portal_state.state);
  const draftLabel = friendly(player.draft_state.state);
  const returnBoundary =
    player.draft_state.state === "testing" &&
    player.draft_state.preserve_eligibility
      ? `College return remains available through day ${view.index.calendar.draft_withdrawal_deadline}.`
      : player.draft_state.state === "declared-final"
        ? "The published declaration is final; a college return is no longer available."
        : player.current_program_id === null
          ? "A roster return requires an eligible career decision; this screen does not change it automatically."
          : "No action changes this record until the career decision is saved.";

  return (
    <section
      aria-labelledby="careers-dossier-title"
      className="careers-decision-dossier"
    >
      <header>
        <div>
          <span className="section-kicker">Player decision</span>
          <h3 id="careers-dossier-title">{playerName} · current status</h3>
        </div>
      </header>
      <div className="careers-decision-dossier__status">
        <article>
          <span>Roster seat</span>
          <strong>
            {player.current_program_id === null
              ? "Between programs"
              : "Rostered"}
          </strong>
          <small>
            {player.current_program_id === null
              ? "No current roster assignment"
              : "Current program roster"}
          </small>
        </article>
        <article>
          <span>Portal / offers</span>
          <strong>
            {portalLabel} · {offers.length} active
          </strong>
          <small>
            {nextOffer === undefined
              ? "No active outside offers"
              : `${nextOffer.expected_role} · through day ${nextOffer.quoted_terms.valid_through_day}`}
          </small>
        </article>
        <article>
          <span>Draft / eligibility</span>
          <strong>{draftLabel}</strong>
          <small>
            {player.eligibility.remaining_seasons} season
            {player.eligibility.remaining_seasons === 1 ? "" : "s"} remaining
          </small>
        </article>
        <article
          data-deadline-state={nextDeadline === undefined ? "closed" : "open"}
        >
          <span>Next deadline</span>
          <strong>
            {nextDeadline === undefined
              ? "Calendar complete"
              : `${nextDeadline.day - view.index.day} days`}
          </strong>
          <small>
            {nextDeadline === undefined
              ? "No remaining decision deadline"
              : `${nextDeadline.label} · day ${nextDeadline.day}`}
          </small>
        </article>
      </div>
      <div className="careers-decision-dossier__boundary">
        <span>
          <small>Current decision state</small>
          <strong>
            {portalLabel} · {draftLabel}
          </strong>
        </span>
        <i aria-hidden="true">→</i>
        <span>
          <small>What this means</small>
          <strong>{returnBoundary}</strong>
        </span>
      </div>
    </section>
  );
}

function decisionActionId(scope: string): string {
  return requestId(`decision-${scope}`);
}

function quotedMoney(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0
  }).format(cents / 100);
}

function careersActionSuccessMessage(action: CareersPublicAction): string {
  switch (action.action) {
    case "apply-retention":
      return "Retention conversation saved to the player career.";
    case "resolve-portal-choice":
      return "The player’s portal choice was resolved and committed.";
    case "enter-portal":
      return "Transfer portal entry was committed.";
    case "publish-portal-offer":
      return "A destination-authorized market offer was published.";
    case "accept-portal-offer":
      return "The published offer was accepted, settled, and enrolled.";
    case "return-to-original-program":
      return "The player’s return to the original program was committed.";
    case "declare-for-draft":
      return action.preserve_eligibility
        ? "Draft testing declaration committed with return eligibility preserved."
        : "Permanent draft declaration committed.";
    case "withdraw-from-draft":
      return "Draft withdrawal and college return committed.";
    case "finalize-draft-declaration":
      return "Draft declaration finalized.";
    case "update-mock-draft":
      return "Draft board refreshed from current basketball results.";
  }
}

function CareersDecisionRoom({
  busy,
  onApplyAction,
  onRefreshDraft,
  player,
  playerName,
  programs,
  view
}: {
  busy: boolean;
  onApplyAction?: ((action: CareersPublicAction) => void) | undefined;
  onRefreshDraft?: (() => void) | undefined;
  player: NonNullable<CareersView["player"]>;
  playerName: string;
  programs: readonly ProgramView[];
  view: CareersView;
}): React.JSX.Element {
  const availability = careersDecisionAvailability(view);
  const [retentionKind, setRetentionKind] =
    useState<CareersRetentionKind>("discuss-role-path");
  const [preparationIndex, setPreparationIndex] = useState(1);
  const [portalIntent, setPortalIntent] = useState<
    "explore-with-return-possible" | "intends-to-leave"
  >("explore-with-return-possible");
  const [pendingDecision, setPendingDecision] =
    useState<PendingCareersDecision>();
  const selectedPreparation =
    retentionPreparations[preparationIndex] ?? retentionPreparations[1]!;
  const commandsAvailable = onApplyAction !== undefined;
  const disabled = busy || !commandsAvailable;
  const portalLabel = friendly(player.portal_state.state);
  const draftLabel = friendly(player.draft_state.state);
  const activePortalOffers = Object.values(player.offers)
    .filter((offer) => offer.quoted_terms.valid_through_day >= view.index.day)
    .toSorted((left, right) => left.id.localeCompare(right.id));
  const originProgram = programs.find(
    (program) => program.id === player.original_program_id
  );

  function submitRetention(): void {
    const actionId = decisionActionId("retention");
    onApplyAction?.({
      action: "apply-retention",
      action_id: actionId,
      player_id: player.player_id,
      kind: retentionKind,
      quality: selectedPreparation.quality,
      attention_cost: selectedPreparation.attentionCost
    });
  }

  function stageDeparture(
    action: CareersPublicAction,
    title: string,
    description: string,
    confirmLabel: string
  ): void {
    setPendingDecision({
      action,
      confirmLabel,
      description,
      subject: playerName,
      title
    });
  }

  function applySimple(
    action: "return-to-original-program" | "withdraw-from-draft"
  ): void {
    const actionId = decisionActionId(action);
    onApplyAction?.({
      action,
      action_id: actionId,
      player_id: player.player_id
    });
  }

  return (
    <>
      <section
        aria-describedby={
          commandsAvailable ? undefined : "careers-decisions-authority"
        }
        aria-labelledby="careers-decisions-title"
        className="careers-decisions"
      >
        <header className="careers-decisions__heading">
          <div>
            <span className="section-kicker">Decision room</span>
            <h3 id="careers-decisions-title">What can happen next</h3>
          </div>
          <span>
            <strong>{playerName}</strong>
            <small>Options update after every saved action</small>
          </span>
        </header>
        {commandsAvailable ? null : (
          <p
            className="careers-decisions__authority-note"
            id="careers-decisions-authority"
          >
            {ATOMIC_AUTHORITY_COPY}
          </p>
        )}

        <section
          aria-labelledby="careers-retention-title"
          className="careers-decision-lane careers-decision-lane--retention"
        >
          <header>
            <span className="careers-decision-lane__number">01</span>
            <div>
              <h4 id="careers-retention-title">Retention conversation</h4>
              <p>
                A conversation can reduce specific pressure; it never guarantees
                that a player stays.
              </p>
            </div>
            <strong data-available={availability.canApplyRetention}>
              {availability.canApplyRetention ? "Available" : "Unavailable"}
            </strong>
          </header>
          <div className="careers-decision-consequence">
            <span>
              <small>Before</small>
              <strong>{score(player.retention_credit)} retention credit</strong>
            </span>
            <i aria-hidden="true">→</i>
            <span>
              <small>Decision input</small>
              <strong>
                Quality {selectedPreparation.quality} · attention{" "}
                {selectedPreparation.attentionCost}
              </strong>
            </span>
            <i aria-hidden="true">→</i>
            <span>
              <small>After commit</small>
              <strong>
                Pressure is recalculated; staying is not guaranteed
              </strong>
            </span>
          </div>
          {availability.canApplyRetention ? (
            <div className="careers-retention-form">
              <label>
                <span>Conversation focus</span>
                <select
                  disabled={disabled}
                  onChange={(event) =>
                    setRetentionKind(
                      event.currentTarget.value as CareersRetentionKind
                    )
                  }
                  value={retentionKind}
                >
                  {retentionConversations.map((conversation) => (
                    <option key={conversation.kind} value={conversation.kind}>
                      {conversation.label}
                    </option>
                  ))}
                </select>
                <small>
                  {
                    retentionConversations.find(
                      (conversation) => conversation.kind === retentionKind
                    )?.description
                  }
                </small>
              </label>
              <fieldset>
                <legend>Staff preparation</legend>
                <div>
                  {retentionPreparations.map((preparation, index) => (
                    <label
                      data-selected={preparationIndex === index}
                      key={preparation.label}
                    >
                      <input
                        checked={preparationIndex === index}
                        disabled={disabled}
                        name="careers-retention-preparation"
                        onChange={() => setPreparationIndex(index)}
                        type="radio"
                        value={index}
                      />
                      <span>
                        <strong>{preparation.label}</strong>
                        <small>{preparation.description}</small>
                        <b>
                          Quality {preparation.quality} · attention{" "}
                          {preparation.attentionCost}
                        </b>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <button
                className="button button--primary"
                disabled={disabled}
                onClick={submitRetention}
                type="button"
              >
                Hold retention conversation
              </button>
            </div>
          ) : (
            <p className="careers-decision-unavailable">
              Retention actions require this player to remain rostered by the
              controlled program.
            </p>
          )}
        </section>

        <section
          aria-labelledby="careers-portal-title"
          className="careers-decision-lane careers-decision-lane--portal"
        >
          <header>
            <span className="careers-decision-lane__number">02</span>
            <div>
              <h4 id="careers-portal-title">Transfer portal</h4>
              <p>
                Current state: <strong>{portalLabel}</strong> · portal closes
                day {view.index.calendar.portal_close_day}.
              </p>
            </div>
          </header>
          <div className="careers-decision-consequence">
            <span>
              <small>Before</small>
              <strong>
                {portalLabel} · {Object.keys(player.offers).length} published
                offers
              </strong>
            </span>
            <i aria-hidden="true">→</i>
            <span>
              <small>Decision rules</small>
              <strong>
                Current risk and your selected plan determine movement
              </strong>
            </span>
            <i aria-hidden="true">→</i>
            <span>
              <small>Return path</small>
              <strong>
                A roster return appears only when Careers permits it
              </strong>
            </span>
          </div>
          <div className="careers-portal-actions">
            {availability.canResolvePortalChoice && (
              <button
                className="careers-decision-action"
                disabled={disabled}
                onClick={() => {
                  const actionId = decisionActionId("resolve-portal");
                  stageDeparture(
                    {
                      action: "resolve-portal-choice",
                      action_id: actionId,
                      player_id: player.player_id
                    },
                    "Resolve the player’s portal decision?",
                    "This choice will be resolved from the player’s current risk and satisfaction. The outcome can include entering the portal.",
                    "Resolve portal choice"
                  );
                }}
                type="button"
              >
                <span>
                  <strong>Resolve player choice</strong>
                  <small>Use current risk and satisfaction</small>
                </span>
                <b>Decision</b>
              </button>
            )}
            {availability.canEnterPortal && (
              <div className="careers-portal-entry">
                <label>
                  <span>Entry intent</span>
                  <select
                    disabled={disabled}
                    onChange={(event) =>
                      setPortalIntent(
                        event.currentTarget.value as typeof portalIntent
                      )
                    }
                    value={portalIntent}
                  >
                    <option value="explore-with-return-possible">
                      Explore with return possible
                    </option>
                    <option value="intends-to-leave">Intends to leave</option>
                  </select>
                </label>
                <button
                  className="careers-decision-action"
                  disabled={disabled}
                  onClick={() => {
                    const actionId = decisionActionId("enter-portal");
                    stageDeparture(
                      {
                        action: "enter-portal",
                        action_id: actionId,
                        player_id: player.player_id,
                        intent: portalIntent
                      },
                      "Enter the transfer portal?",
                      portalIntent === "intends-to-leave"
                        ? "This records an intent to leave and opens the player to portal movement. A return is not promised."
                        : "This opens the player to portal movement while preserving only the possibility—not a guarantee—of returning.",
                      "Enter transfer portal"
                    );
                  }}
                  type="button"
                >
                  <span>
                    <strong>Enter transfer portal</strong>
                    <small>{friendly(portalIntent)}</small>
                  </span>
                  <b>Confirm</b>
                </button>
              </div>
            )}
            {availability.canPublishPortalOffer && (
              <button
                className="careers-decision-action"
                disabled={disabled}
                onClick={() => {
                  const actionId = decisionActionId("publish-portal-offer");
                  stageDeparture(
                    {
                      action: "publish-portal-offer",
                      action_id: actionId,
                      player_id: player.player_id
                    },
                    "Request a destination offer?",
                    "A destination program will publish an offer only after reserving the quoted terms. The player does not commit in this step.",
                    "Request market offer"
                  );
                }}
                type="button"
              >
                <span>
                  <strong>Request market offer</strong>
                  <small>Destination program sets and reserves terms</small>
                </span>
                <b>Request</b>
              </button>
            )}
            {availability.canAcceptPortalOffer &&
              activePortalOffers.map((offer) => {
                const guaranteed =
                  offer.quoted_terms.institutional_guarantee +
                  offer.quoted_terms.collective_guarantee;
                const destinationProgram = programs.find(
                  (program) => program.id === offer.program_id
                );
                return (
                  <div className="careers-portal-entry" key={offer.id}>
                    <div className="careers-decision-consequence">
                      <span>
                        <small>Origin</small>
                        <ProgramMark
                          decorative
                          displayName={
                            originProgram?.displayName ??
                            player.original_program_id
                          }
                          programId={originProgram?.id}
                        />
                        <strong>
                          {originProgram?.displayName ??
                            player.original_program_id}
                        </strong>
                        <small>{player.original_program_id}</small>
                      </span>
                      <i aria-hidden="true">→</i>
                      <span>
                        <small>Authorized destination</small>
                        <ProgramMark
                          decorative
                          displayName={
                            destinationProgram?.displayName ?? offer.program_id
                          }
                          programId={destinationProgram?.id}
                        />
                        <strong>
                          {destinationProgram?.displayName ?? offer.program_id}
                        </strong>
                        <small>{offer.program_id}</small>
                      </span>
                    </div>
                    <p className="careers-decision-unavailable">
                      {quotedMoney(guaranteed)} guaranteed ·{" "}
                      {offer.expected_role}
                      {" · "}quote {offer.quoted_terms.source_quote_id} through
                      day {offer.quoted_terms.valid_through_day}
                    </p>
                    <button
                      className="careers-decision-action"
                      disabled={disabled}
                      onClick={() => {
                        const actionId = decisionActionId(
                          "accept-portal-offer"
                        );
                        stageDeparture(
                          {
                            action: "accept-portal-offer",
                            action_id: actionId,
                            player_id: player.player_id,
                            offer_id: offer.id
                          },
                          `Accept ${destinationProgram?.displayName ?? offer.program_id}’s offer?`,
                          "This commits the already-published destination and terms, settles the exact Economy authorization, enrolls the player, and moves the Basketball roster atomically.",
                          "Accept offer"
                        );
                      }}
                      type="button"
                    >
                      <span>
                        <strong>Accept offer</strong>
                        <small>
                          No destination or terms are invented at commit
                        </small>
                      </span>
                      <b>Accept</b>
                    </button>
                  </div>
                );
              })}
            {availability.canReturnToOriginalProgram && (
              <button
                className="careers-decision-action"
                disabled={disabled}
                onClick={() => applySimple("return-to-original-program")}
                type="button"
              >
                <span>
                  <strong>Request return clearance</strong>
                  <small>
                    Roster, agreement, and relationship are checked together
                  </small>
                </span>
                <b>Return</b>
              </button>
            )}
            {!availability.canResolvePortalChoice &&
              !availability.canEnterPortal &&
              !availability.canPublishPortalOffer &&
              !availability.canAcceptPortalOffer &&
              !availability.canReturnToOriginalProgram && (
                <p className="careers-decision-unavailable">
                  No portal action is available for this player on day{" "}
                  {view.index.day}.
                </p>
              )}
          </div>
        </section>

        <section
          aria-labelledby="careers-draft-title"
          className="careers-decision-lane careers-decision-lane--draft"
        >
          <header>
            <span className="careers-decision-lane__number">03</span>
            <div>
              <h4 id="careers-draft-title">Draft decision</h4>
              <p>
                Current state: <strong>{draftLabel}</strong> · declaration
                closes day {view.index.calendar.draft_declaration_deadline}.
              </p>
            </div>
          </header>
          <div className="careers-decision-consequence">
            <span>
              <small>Before</small>
              <strong>{draftLabel}</strong>
            </span>
            <i aria-hidden="true">→</i>
            <span>
              <small>Testing route</small>
              <strong>
                Return eligibility can remain through day{" "}
                {view.index.calendar.draft_withdrawal_deadline}
              </strong>
            </span>
            <i aria-hidden="true">→</i>
            <span>
              <small>Permanent route</small>
              <strong>
                College eligibility ends after a final declaration
              </strong>
            </span>
          </div>
          <div className="careers-draft-actions">
            <button
              className="careers-decision-action"
              disabled={
                busy ||
                !availability.canRefreshDraft ||
                onRefreshDraft === undefined
              }
              onClick={onRefreshDraft}
              type="button"
            >
              <span>
                <strong>Refresh mock draft</strong>
                <small>Update the staff's latest projection</small>
              </span>
              <b>Evaluate</b>
            </button>
            {availability.canDeclareTesting && (
              <button
                className="careers-decision-action"
                disabled={disabled}
                onClick={() => {
                  const actionId = decisionActionId("draft-test");
                  stageDeparture(
                    {
                      action: "declare-for-draft",
                      action_id: actionId,
                      player_id: player.player_id,
                      preserve_eligibility: true
                    },
                    "Test the draft process?",
                    `The player enters the draft process with return eligibility preserved only until day ${view.index.calendar.draft_withdrawal_deadline}.`,
                    "Test draft process"
                  );
                }}
                type="button"
              >
                <span>
                  <strong>Test the draft process</strong>
                  <small>
                    Preserve return eligibility through day{" "}
                    {view.index.calendar.draft_withdrawal_deadline}
                  </small>
                </span>
                <b>Test</b>
              </button>
            )}
            {availability.canDeclareFinal && (
              <button
                className="careers-decision-action is-departure"
                disabled={disabled}
                onClick={() => {
                  const actionId = decisionActionId("draft-final");
                  stageDeparture(
                    {
                      action: "declare-for-draft",
                      action_id: actionId,
                      player_id: player.player_id,
                      preserve_eligibility: false
                    },
                    "Declare for the draft permanently?",
                    "This declaration does not preserve college eligibility. Once finalized, the player cannot withdraw back to college.",
                    "Declare permanently"
                  );
                }}
                type="button"
              >
                <span>
                  <strong>Declare permanently</strong>
                  <small>Do not preserve college eligibility</small>
                </span>
                <b>Final</b>
              </button>
            )}
            {availability.canWithdrawFromDraft && (
              <button
                className="careers-decision-action"
                disabled={disabled}
                onClick={() => applySimple("withdraw-from-draft")}
                type="button"
              >
                <span>
                  <strong>Withdraw and return</strong>
                  <small>Use preserved eligibility before the deadline</small>
                </span>
                <b>Return</b>
              </button>
            )}
            {availability.canFinalizeDraftDeclaration && (
              <button
                className="careers-decision-action is-departure"
                disabled={disabled}
                onClick={() => {
                  const actionId = decisionActionId("draft-finalize");
                  stageDeparture(
                    {
                      action: "finalize-draft-declaration",
                      action_id: actionId,
                      player_id: player.player_id
                    },
                    "Finalize the draft declaration?",
                    "The withdrawal window is closed. Finalizing ends college eligibility and makes the declaration permanent.",
                    "Finalize declaration"
                  );
                }}
                type="button"
              >
                <span>
                  <strong>Finalize declaration</strong>
                  <small>Withdrawal window has closed</small>
                </span>
                <b>Final</b>
              </button>
            )}
          </div>
        </section>
      </section>

      {pendingDecision !== undefined && (
        <CommandConfirmationDialog
          busy={busy}
          cancelLabel="Keep current career state"
          confirmLabel={pendingDecision.confirmLabel}
          description={pendingDecision.description}
          onCancel={() => setPendingDecision(undefined)}
          onConfirm={() => {
            const action = pendingDecision.action;
            setPendingDecision(undefined);
            onApplyAction?.(action);
          }}
          subject={pendingDecision.subject}
          title={pendingDecision.title}
        />
      )}
    </>
  );
}

interface CareersReadyViewProps {
  busy?: boolean | undefined;
  commandState?: CareersDecisionCommandState | undefined;
  message: string;
  onApplyAction?: ((action: CareersPublicAction) => void) | undefined;
  onEvaluateRisk: () => void;
  onReload?: (() => void) | undefined;
  onRefreshDraft?: (() => void) | undefined;
  onReturnToOffseasonReview?: (() => void) | undefined;
  onSelectPlayer: (playerId: string) => void;
  offseasonReviewSeason?: number | undefined;
  programs?: readonly ProgramView[] | undefined;
  risk: CareersCommandResult["risk"];
  roster: ProgramRosterView | undefined;
  selectedPlayerId: string;
  view: CareersView;
}

export function CareersReadyView({
  busy = false,
  commandState = busy ? "busy" : "idle",
  message,
  onApplyAction,
  onEvaluateRisk,
  onReload,
  onRefreshDraft,
  onReturnToOffseasonReview,
  onSelectPlayer,
  offseasonReviewSeason,
  programs = [],
  risk,
  roster,
  selectedPlayerId,
  view
}: CareersReadyViewProps): React.JSX.Element {
  const player = view.player;
  const rosterPlayers = roster?.players ?? [];
  const selectedRoster =
    rosterPlayers.find((candidate) => candidate.id === selectedPlayerId) ??
    rosterPlayers[0];
  const portalState =
    recordString(player?.portal_state, "state") ?? "not-in-portal";
  const draftState =
    recordString(player?.draft_state, "state") ?? "college-eligible";
  const mockDraft = player?.mock_draft;
  const boardEstimate = recordNumber(mockDraft, "board_estimate");
  const boardLow = recordNumber(mockDraft, "board_low");
  const boardHigh = recordNumber(mockDraft, "board_high");
  const draftTier = recordString(mockDraft, "tier");
  const riskTone = risk?.tier ?? "unknown";
  const selectedPlayerName =
    selectedRoster === undefined
      ? "Selected player"
      : `${selectedRoster.firstName} ${selectedRoster.lastName}`;
  const playerButtonRefs = useRef(new Map<string, HTMLButtonElement>());

  function onRosterKeyDown(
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
    const next = careersRosterNextIndex(event.key, index, rosterPlayers.length);
    const nextPlayer = rosterPlayers[next];
    if (nextPlayer === undefined) return;
    onSelectPlayer(nextPlayer.id);
    playerButtonRefs.current.get(nextPlayer.id)?.focus();
  }

  return (
    <div
      aria-busy={commandState === "busy"}
      className="careers-workspace"
      data-careers-authority="production"
      data-careers-command-state={commandState}
    >
      <OffseasonDecisionRail
        currentLabel="Player decision"
        onReturn={onReturnToOffseasonReview}
        season={offseasonReviewSeason}
        status={`${friendly(portalState)} · ${friendly(draftState)}`}
        subject={selectedPlayerName}
      />

      <section
        aria-labelledby="careers-hero-title"
        className="careers-hero arena-card arena-card--hero"
      >
        <div className="careers-hero__identity">
          <CareersBallMark />
          <div>
            <span className="section-kicker">Roster decision</span>
            <h2 id="careers-hero-title">Roster Retention</h2>
            <p>
              Find the player most likely to leave, understand why, and decide
              what role or commitment the program can realistically offer.
            </p>
          </div>
        </div>
        <dl className="careers-pulse">
          <div>
            <dt>Roster decisions</dt>
            <dd>{rosterPlayers.length}</dd>
            <small>Players under your control</small>
          </div>
          <div>
            <dt>Selected risk</dt>
            <dd
              className={`careers-value careers-value--${riskTone}`}
              data-risk-tier={riskTone}
            >
              {risk === undefined ? "—" : score(risk.displayedEstimate)}
            </dd>
            <small>
              {risk === undefined ? "Staff read pending" : friendly(risk.tier)}
            </small>
          </div>
          <div>
            <dt>Retention credit</dt>
            <dd>
              {score(risk?.retentionCredit ?? player?.retention_credit ?? 0)}
            </dd>
            <small>Trust earned with this player</small>
          </div>
          <div>
            <dt>Portal status</dt>
            <dd className="careers-pulse__state">{friendly(portalState)}</dd>
            <small>Current player decision</small>
          </div>
        </dl>
      </section>

      <CareersDeadlineRail view={view} />

      <div className="careers-layout">
        <section
          aria-labelledby="careers-roster-title"
          className="careers-roster arena-card"
        >
          <header className="careers-card-heading">
            <div>
              <span className="section-kicker">Current roster</span>
              <h2 id="careers-roster-title">Player retention board</h2>
            </div>
            <span>{rosterPlayers.length} players</span>
          </header>
          {rosterPlayers.length === 0 ? (
            <div
              className="careers-empty inline-empty-state"
              data-route-state="empty"
              role="status"
            >
              <strong>Roster data unavailable</strong>
              <p>
                Load the active program roster to match players to their saved
                career records.
              </p>
            </div>
          ) : (
            <div className="careers-table-scroll">
              <table className="careers-table">
                <caption className="sr-only">
                  Player retention, portal, and draft status
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Player</th>
                    <th scope="col">Roster status</th>
                  </tr>
                </thead>
                <tbody>
                  {rosterPlayers.map((candidate, index) => {
                    const selected = candidate.id === selectedPlayerId;
                    return (
                      <tr
                        className={selected ? "is-selected" : undefined}
                        key={candidate.id}
                      >
                        <th scope="row">
                          <button
                            aria-controls="careers-player-profile"
                            aria-pressed={selected}
                            className="careers-player-button"
                            data-careers-player={candidate.id}
                            disabled={busy}
                            onClick={() => onSelectPlayer(candidate.id)}
                            onKeyDown={(event) => onRosterKeyDown(event, index)}
                            ref={(element) => {
                              if (element === null) {
                                playerButtonRefs.current.delete(candidate.id);
                              } else {
                                playerButtonRefs.current.set(
                                  candidate.id,
                                  element
                                );
                              }
                            }}
                            type="button"
                          >
                            <PlayerIdentity
                              badge={candidate.jerseyNumber}
                              classYear={classLabel(candidate.classYear)}
                              identityKey={candidate.id}
                              name={`${candidate.firstName} ${candidate.lastName}`}
                              overall={candidate.overall}
                              position={positionLabel(
                                candidate.primaryPosition
                              )}
                              variant="row"
                            />
                          </button>
                        </th>
                        <td className="careers-roster-state">
                          <strong>{friendly(candidate.availability)}</strong>
                          <small>{friendly(candidate.eligibility)}</small>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <aside
          aria-labelledby="careers-profile-title"
          className="careers-profile arena-card"
          id="careers-player-profile"
        >
          <h2 className="sr-only" id="careers-profile-title">
            {selectedRoster === undefined
              ? "Select a player"
              : `Player career file: ${selectedRoster.firstName} ${selectedRoster.lastName}`}
          </h2>

          <header className="careers-player-hero">
            {selectedRoster === undefined ? (
              <div className="careers-player-hero__number">—</div>
            ) : (
              <div
                className="careers-player-profile-identity"
                style={{ gridColumn: "1 / -1" }}
              >
                <span className="section-kicker">Player career file</span>
                <PlayerIdentity
                  badge={selectedRoster.jerseyNumber}
                  classYear={classLabel(selectedRoster.classYear)}
                  identityKey={selectedRoster.id}
                  name={`${selectedRoster.firstName} ${selectedRoster.lastName}`}
                  overall={selectedRoster.overall}
                  position={positionLabel(selectedRoster.primaryPosition)}
                  variant="profile"
                />
              </div>
            )}
            {selectedRoster === undefined ? (
              <p>No roster player is selected.</p>
            ) : null}
          </header>

          {player === undefined ? null : (
            <>
              <CareersDecisionDossier
                player={player}
                playerName={selectedPlayerName}
                view={view}
              />
              <CareersDecisionRoom
                busy={busy}
                onApplyAction={onApplyAction}
                onRefreshDraft={onRefreshDraft}
                player={player}
                playerName={selectedPlayerName}
                programs={programs}
                view={view}
              />
            </>
          )}

          <section className="careers-risk-panel">
            <header>
              <div>
                <span className="section-kicker">Staff intelligence</span>
                <h3>Transfer risk range</h3>
              </div>
              <button
                className="button button--secondary"
                disabled={busy || player === undefined}
                onClick={onEvaluateRisk}
                type="button"
              >
                Refresh staff read
              </button>
            </header>
            {risk === undefined ? (
              <div
                className="careers-risk-empty inline-empty-state"
                data-route-state="empty"
                role="status"
              >
                <strong>No staff estimate yet</strong>
                <p>
                  Request a staff read. The exact internal transfer-risk score
                  remains private.
                </p>
              </div>
            ) : (
              <>
                <div className="careers-risk-score">
                  <strong>{score(risk.displayedEstimate)}</strong>
                  <div>
                    <span>{friendly(risk.tier)} risk</span>
                    <small>
                      Range {score(risk.displayedLow)}–
                      {score(risk.displayedHigh)}
                    </small>
                  </div>
                  <span>{score(risk.informationConfidence)} confidence</span>
                </div>
                <div
                  aria-label={`Transfer risk estimate ${score(
                    risk.displayedEstimate
                  )}`}
                  className="careers-risk-track"
                  role="img"
                >
                  <i
                    style={{
                      width: `${Math.max(
                        2,
                        Math.min(100, risk.displayedEstimate / 10)
                      )}%`
                    }}
                  />
                </div>
                <p className="careers-risk-disclosure">
                  Staff estimates are intentionally ranged; exact internal risk
                  stays private.
                </p>
                <ul className="careers-contributions">
                  {risk.contributions.slice(0, 3).map((contribution, index) => (
                    <li
                      key={`${recordString(contribution, "factor") ?? "factor"}-${index}`}
                    >
                      <strong>
                        {friendly(
                          recordString(contribution, "factor") ?? "Staff factor"
                        )}
                      </strong>
                      <span>
                        {recordString(contribution, "explanation") ??
                          "Included in the staff estimate."}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <section className="careers-draft-panel">
            <header>
              <div>
                <span className="section-kicker">Pro outlook</span>
                <h3>Mock draft feedback</h3>
              </div>
              <button
                className="button button--secondary"
                disabled={
                  busy || player === undefined || onRefreshDraft === undefined
                }
                onClick={onRefreshDraft}
                type="button"
              >
                Refresh draft board
              </button>
            </header>
            <div className="careers-draft-read">
              <div>
                <strong>
                  {draftTier === undefined
                    ? "Not evaluated"
                    : friendly(draftTier)}
                </strong>
                <span>Projection tier</span>
              </div>
              <div>
                <strong>
                  {boardEstimate === undefined ? "—" : `#${boardEstimate}`}
                </strong>
                <span>
                  {boardLow === undefined || boardHigh === undefined
                    ? "Board range pending"
                    : `Board range #${boardLow}–#${boardHigh}`}
                </span>
              </div>
            </div>
          </section>
        </aside>
      </div>

      <div className="careers-command-deck">
        <CommandStatus
          className="careers-live-region"
          label={busy ? "Saving career decision" : "Career status"}
          message={message}
          state={commandStatusState(commandState)}
        />
        {commandState === "conflict" && onReload !== undefined ? (
          <button
            className="button button--secondary"
            onClick={onReload}
            type="button"
          >
            Reload player decisions
          </button>
        ) : null}
      </div>
    </div>
  );
}

export async function loadCareersCheckpoint(
  api: Pick<NonNullable<Window["cbb"]>, "loadOrchestration">
): Promise<string> {
  const orchestration = await api.loadOrchestration({
    contractVersion: CONTRACT_VERSION,
    requestId: requestId("orchestration-checkpoint")
  });
  return orchestration.boundary.checkpointDigest;
}

export function careersAuthorityModeForDynasty(
  dynastyMode: DynastyMode
): "program" | "coach-career" {
  return dynastyMode === "coach" ? "coach-career" : "program";
}

export function CareersViewRoute({
  dynastyMode = "program",
  offseasonReviewSeason,
  onReturnToOffseasonReview,
  programId,
  programs = [],
  roster
}: {
  dynastyMode?: DynastyMode | undefined;
  offseasonReviewSeason?: number | undefined;
  onReturnToOffseasonReview?: (() => void) | undefined;
  programId: string | undefined;
  programs?: readonly ProgramView[] | undefined;
  roster?: ProgramRosterView | undefined;
}): React.JSX.Element {
  const [state, dispatch] = useReducer(
    careersReducer,
    undefined,
    createCareersState
  );
  const coordinatorRef = useRef(new CareersRequestCoordinator());
  const rosterPlayers = roster?.players ?? [];
  const defaultPlayerId = rosterPlayers[0]?.id ?? "";

  const accept = useCallback(
    (
      result: CareersCommandResult,
      selectedPlayerId: string | undefined,
      message: string,
      status: "ready" | "saved" = "ready"
    ): CareersView => {
      const view = requireCareers(result);
      if (
        programId === undefined ||
        view.index.controlledProgramId !== programId
      ) {
        throw new Error("program-mismatch");
      }
      dispatch({ type: "accepted", view, selectedPlayerId, message, status });
      return view;
    },
    [programId]
  );

  const load = useCallback(async (): Promise<void> => {
    const ticket = coordinatorRef.current.begin();
    const api = careersApi();
    if (api === undefined || programId === undefined) {
      if (!coordinatorRef.current.isCurrent(ticket)) return;
      dispatch({
        type: "unavailable",
        message:
          api === undefined
            ? "Career decisions are unavailable right now."
            : "Load a dynasty program before opening NIL & Retention."
      });
      return;
    }
    dispatch({
      type: "loading",
      message: "Loading player careers…"
    });
    try {
      const indexResult = await api.loadCareers({
        contractVersion: CONTRACT_VERSION,
        requestId: requestId("load-index")
      });
      if (!coordinatorRef.current.isCurrent(ticket)) return;
      accept(indexResult, defaultPlayerId, "Player careers loaded.");
      if (defaultPlayerId === "") return;
      const playerResult = await api.loadCareers({
        contractVersion: CONTRACT_VERSION,
        requestId: requestId("load-player"),
        playerId: defaultPlayerId
      });
      if (!coordinatorRef.current.isCurrent(ticket)) return;
      accept(playerResult, defaultPlayerId, "Player career loaded.");
    } catch (error) {
      if (!coordinatorRef.current.isCurrent(ticket)) return;
      dispatch({
        type: boundaryCode(error) === "not-found" ? "empty" : "failure",
        message:
          boundaryCode(error) === "not-found"
            ? "Player career decisions are not set up for this dynasty yet."
            : careersErrorMessage(error)
      });
    }
  }, [accept, defaultPlayerId, programId]);

  useEffect(() => {
    void load();
    return () => coordinatorRef.current.invalidate();
  }, [load]);

  async function initialize(): Promise<void> {
    const api = careersApi();
    if (api === undefined || programId === undefined) return;
    const ticket = coordinatorRef.current.beginMutation();
    if (ticket === undefined) return;
    dispatch({
      type: "busy",
      message: "Preparing the latest saved career checkpoint…"
    });
    try {
      const checkpointDigest = await loadCareersCheckpoint(api);
      if (!coordinatorRef.current.isCurrent(ticket)) return;
      let initialized;
      try {
        initialized = await api.initializeCareers({
          contractVersion: CONTRACT_VERSION,
          requestId: requestId("initialize"),
          programId,
          authorityMode: careersAuthorityModeForDynasty(dynastyMode),
          expectedCheckpointDigest: checkpointDigest,
          checkpointAction: "continue"
        });
      } catch (error) {
        if (boundaryCode(error) !== "conflict") throw error;
        initialized = await api.loadCareers({
          contractVersion: CONTRACT_VERSION,
          requestId: requestId("initialize-race-load"),
          ...(defaultPlayerId === "" ? {} : { playerId: defaultPlayerId })
        });
      }
      if (!coordinatorRef.current.isCurrent(ticket)) return;
      accept(
        initialized,
        defaultPlayerId,
        initialized.idempotentReplay
          ? "The original Careers initialization was replayed without another state change."
          : "Player career decisions are ready.",
        "saved"
      );
    } catch (error) {
      if (!coordinatorRef.current.isCurrent(ticket)) return;
      dispatch({ type: "failure", message: careersErrorMessage(error) });
    } finally {
      coordinatorRef.current.finishMutation(ticket);
    }
  }

  async function selectPlayer(playerId: string): Promise<void> {
    const api = careersApi();
    if (api === undefined) return;
    const ticket = coordinatorRef.current.begin();
    dispatch({
      type: "selected",
      playerId,
      message: "Loading the selected player career…"
    });
    try {
      const result = await api.loadCareers({
        contractVersion: CONTRACT_VERSION,
        requestId: requestId("select-player"),
        playerId
      });
      if (!coordinatorRef.current.isCurrent(ticket)) return;
      accept(result, playerId, "Player career loaded.");
    } catch (error) {
      if (!coordinatorRef.current.isCurrent(ticket)) return;
      dispatch({ type: "failure", message: careersErrorMessage(error) });
    }
  }

  async function evaluateRisk(): Promise<void> {
    const api = careersApi();
    const playerId = state.view?.player?.player_id;
    if (api === undefined || playerId === undefined) return;
    const ticket = coordinatorRef.current.beginMutation();
    if (ticket === undefined) return;
    dispatch({ type: "busy", message: "Refreshing the staff risk read…" });
    try {
      const result = await api.evaluateTransferRisk({
        contractVersion: CONTRACT_VERSION,
        requestId: requestId("risk"),
        playerId
      });
      if (!coordinatorRef.current.isCurrent(ticket)) return;
      if (result.risk === undefined) throw new Error("missing-risk-view");
      dispatch({
        type: "risk",
        risk: result.risk,
        message:
          "Staff risk range refreshed. Internal exact risk remains private."
      });
    } catch (error) {
      if (!coordinatorRef.current.isCurrent(ticket)) return;
      dispatch({ type: "failure", message: careersErrorMessage(error) });
    } finally {
      coordinatorRef.current.finishMutation(ticket);
    }
  }

  async function refreshDraftBoard(): Promise<void> {
    const api = careersApi();
    const view = state.view;
    const player = view?.player;
    if (api === undefined || view === undefined || player === undefined) return;
    const ticket = coordinatorRef.current.beginMutation();
    if (ticket === undefined) return;
    dispatch({
      type: "busy",
      message: "Building a new draft board from current player evaluations…"
    });
    try {
      const actionId = requestId("draft-board");
      const result = await api.applyCareersAction({
        contractVersion: CONTRACT_VERSION,
        requestId: actionId,
        expectedRevision: view.index.revision,
        expectedPlayerRevision: player.player_revision,
        checkpointAction: "continue",
        action: {
          action: "update-mock-draft",
          action_id: actionId,
          player_id: player.player_id,
          evaluation_id: `${actionId}-evaluation`
        }
      });
      if (!coordinatorRef.current.isCurrent(ticket)) return;
      accept(
        result,
        player.player_id,
        result.idempotentReplay
          ? "The existing draft evaluation was reopened without changing player status."
          : "Draft board refreshed from current basketball results.",
        "saved"
      );
    } catch (error) {
      if (!coordinatorRef.current.isCurrent(ticket)) return;
      dispatch({
        type: boundaryCode(error) === "conflict" ? "conflict" : "failure",
        message: careersErrorMessage(error)
      });
    } finally {
      coordinatorRef.current.finishMutation(ticket);
    }
  }

  async function applyPlayerAction(action: CareersPublicAction): Promise<void> {
    const api = careersApi();
    const view = state.view;
    const player = view?.player;
    if (
      api === undefined ||
      view === undefined ||
      player === undefined ||
      action.player_id !== player.player_id
    ) {
      return;
    }
    const ticket = coordinatorRef.current.beginMutation();
    if (ticket === undefined) return;
    dispatch({
      type: "busy",
      message: "Saving the player decision…"
    });
    try {
      const result = await api.applyCareersAction({
        contractVersion: CONTRACT_VERSION,
        requestId: action.action_id,
        expectedRevision: view.index.revision,
        expectedPlayerRevision: player.player_revision,
        checkpointAction: "continue",
        action
      });
      if (!coordinatorRef.current.isCurrent(ticket)) return;
      accept(
        result,
        player.player_id,
        result.idempotentReplay
          ? "The original player decision was reopened without another state change."
          : careersActionSuccessMessage(action),
        "saved"
      );
    } catch (error) {
      if (!coordinatorRef.current.isCurrent(ticket)) return;
      dispatch({
        type: boundaryCode(error) === "conflict" ? "conflict" : "failure",
        message: careersErrorMessage(error)
      });
    } finally {
      coordinatorRef.current.finishMutation(ticket);
    }
  }

  if (
    (state.status === "loading" || state.status === "busy") &&
    state.view === undefined
  ) {
    return (
      <RouteState
        className="careers-state"
        kicker="Player careers"
        message={state.message}
        state="loading"
        title="Loading the retention room"
      />
    );
  }

  if (state.view === undefined) {
    const canInitialize =
      state.status === "empty" &&
      careersApi() !== undefined &&
      programId !== undefined;
    return (
      <RouteState
        actions={
          <>
            {canInitialize ? (
              <button
                className="button button--primary"
                onClick={() => void initialize()}
                type="button"
              >
                Set up player careers
              </button>
            ) : null}
            <button
              className="button button--secondary"
              disabled={careersApi() === undefined || programId === undefined}
              onClick={() => void load()}
              type="button"
            >
              Retry load
            </button>
          </>
        }
        className="careers-state"
        kicker="Player careers"
        message={state.message}
        state={
          state.status === "empty"
            ? "empty"
            : state.status === "error"
              ? "error"
              : "unavailable"
        }
        title={
          state.status === "empty"
            ? "Open the retention & draft room"
            : "Careers are unavailable"
        }
      />
    );
  }

  return (
    <CareersReadyView
      busy={state.status === "busy" || state.status === "loading"}
      commandState={
        state.status === "busy" || state.status === "loading"
          ? "busy"
          : state.status === "saved"
            ? "saved"
            : state.status === "conflict"
              ? "conflict"
              : state.status === "error"
                ? "error"
                : "idle"
      }
      message={state.message}
      onApplyAction={(action) => void applyPlayerAction(action)}
      onEvaluateRisk={() => void evaluateRisk()}
      onReload={() => void load()}
      onRefreshDraft={() => void refreshDraftBoard()}
      onReturnToOffseasonReview={onReturnToOffseasonReview}
      onSelectPlayer={(playerId) => void selectPlayer(playerId)}
      offseasonReviewSeason={offseasonReviewSeason}
      programs={programs}
      risk={state.risk}
      roster={roster}
      selectedPlayerId={state.selectedPlayerId}
      view={state.view}
    />
  );
}
