import {
  type ApplyInstitutionalActionRequest,
  CONTRACT_VERSION,
  type EconomyView,
  type ProgramView,
  type ProgramsCommandResult,
  type ProgramsView,
  type SubmitBoosterRequest
} from "@cbb/contracts";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent
} from "react";

import {
  CommandConfirmationDialog,
  CommandStatus,
  RouteState
} from "./command-state.js";
import { RatingBadge, RatingBar } from "./data-grammar.js";
import {
  formatPrestigeSummary,
  formatSignedMomentum,
  prestigeMomentumLabel,
  prestigeRecruitingGuidance,
  prestigeScore
} from "./prestige.js";
import {
  CapitalPlanningLoop,
  type CapitalPlanningSummary
} from "./capital-planning-loop.js";
import { CoachIdentity, NavigationIcon } from "./identity-system.js";
import { OffseasonDecisionRail } from "./offseason-decision-rail.js";
import { ProgramMark } from "./program-mark.js";
import "./programs-operations-view.css";

type ProgramsSection = "staff" | "facilities" | "boosters";
type ProgramsTabKey = "ArrowLeft" | "ArrowRight" | "Home" | "End";
type BoosterPurpose = SubmitBoosterRequest["purpose"];
type ExpectationMetric = SubmitBoosterRequest["expectation"]["metric"];
type CheckpointAction = SubmitBoosterRequest["checkpointAction"];
type InstitutionalPublicAction = ApplyInstitutionalActionRequest["action"];
type FacilityFundingAction = Extract<
  InstitutionalPublicAction,
  { action: "start-funded-facility-project" }
>;
type FacilityCategory = FacilityFundingAction["category"];
type FacilityResourceSource = FacilityFundingAction["resourceSource"];

interface BoosterDraft {
  checkpointAction: CheckpointAction;
  expectation: {
    explanation: string;
    metric: ExpectationMetric;
    promiseWeight: number;
    target: number;
  };
  purpose: BoosterPurpose;
  requestedAmount: number;
  resolutionDay: number;
}

export type BoosterSubmissionNoticeState =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "applied"; idempotentReplay: boolean; requestId: string }
  | { kind: "cancelled"; requestId: string }
  | { kind: "error"; message: string };

export type ProgramsOperationsAction =
  | {
      action: "advance-facility-project";
      action_id: string;
      program_id: string;
      project_id: string;
    }
  | {
      action: "fire-coach";
      action_id: string;
      program_id: string;
      reason: string;
    }
  | {
      action: "accept-job-offer";
      action_id: string;
      offer_id: string;
    }
  | {
      action: "resolve-carousel-decision";
      action_id: string;
      offer_id: string;
    };

export interface ProgramsOperationsCommand {
  action: ProgramsOperationsAction;
  checkpointAction: "continue";
  contractVersion: typeof CONTRACT_VERSION;
  expectedCheckpointDigest: string;
  expectedDigest: string;
  expectedOrchestrationRefsHash: string;
  expectedRevision: number;
  requestId: string;
}

export type ProgramsOperationsCommandNotice =
  | { kind: "idle" }
  | { kind: "saving"; label: string }
  | { kind: "saved"; idempotentReplay: boolean; label: string }
  | { kind: "cancelled"; label: string }
  | { kind: "error"; message: string };

interface PendingProgramsCommand {
  command: ProgramsOperationsCommand | ApplyInstitutionalActionRequest;
  confirmLabel: string;
  description: string;
  label: string;
  subject: string;
  title: string;
}

interface ProgramsCommandControls {
  busy: boolean;
  connected: (action: ProgramsOperationsAction["action"]) => boolean;
  institutionalConnected: boolean;
  stage: (pending: PendingProgramsCommand) => void;
}

interface ReadableProject {
  authorizationAmount: number;
  authorizationPurpose: string;
  category: string;
  fromLevel: number;
  id: string;
  minimumStageDays: number;
  stage: string;
  stageStartedDay: number;
  targetLevel: number;
}

interface ReadableBoosterRequest {
  amount: number;
  expectationExplanation: string;
  expectationMetric: string;
  expectationOutcome?:
    | {
        donorConfidenceContribution: number;
        explanation: string;
        jobSecurityContribution: number;
        met: boolean;
        season: number;
      }
    | undefined;
  expectationTarget: number;
  id: string;
  probabilityHigh: number;
  probabilityLow: number;
  purpose: string;
  resolutionDay: number;
  status: string;
  submittedDay: number;
  supportAmount?: number | undefined;
}

export interface ProgramsOperationsViewProps {
  createCommandId?: ((prefix: string) => string) | undefined;
  embedded?: boolean | undefined;
  sectionOnly?: boolean | undefined;
  enabledProgramsActions?:
    readonly ProgramsOperationsAction["action"][] | undefined;
  initialSection?: ProgramsSection | undefined;
  economy?: EconomyView | undefined;
  onInstitutionalAction?:
    | ((
        command: ApplyInstitutionalActionRequest
      ) => Promise<ProgramsCommandResult>)
    | undefined;
  onProgramsAction?:
    | ((command: ProgramsOperationsCommand) => Promise<ProgramsCommandResult>)
    | undefined;
  onSubmitBoosterRequest?:
    | ((request: SubmitBoosterRequest) => Promise<ProgramsCommandResult>)
    | undefined;
  onOpenFinance?: (() => void) | undefined;
  onReturnToOffseasonReview?: (() => void) | undefined;
  offseasonReviewSeason?: number | undefined;
  program?: ProgramView | undefined;
  programs?: ProgramView[] | undefined;
  view: ProgramsView;
}

const sections = [
  { id: "staff", label: "Staff", icon: "staff" },
  { id: "facilities", label: "Facilities", icon: "facilities" },
  {
    id: "boosters",
    label: "Finances & boosters",
    icon: "finances-boosters"
  }
] as const;

const coachAbilityLabels = [
  ["recruiting", "Recruiting"],
  ["evaluation", "Evaluation"],
  ["development", "Development"],
  ["offense", "Offense"],
  ["defense", "Defense"],
  ["game_management", "Game management"],
  ["adaptability", "Adaptability"],
  ["motivation_culture", "Motivation & culture"],
  ["fundraising", "Fundraising"],
  ["media_management", "Media management"]
] as const;

const facilityLabels: Record<string, string> = {
  "training-strength": "Training & strength",
  "sports-medicine": "Sports medicine",
  "development-analytics": "Development analytics",
  "recruiting-hospitality": "Recruiting hospitality",
  "academic-support": "Academic support",
  "arena-atmosphere": "Arena atmosphere",
  "scouting-video": "Scouting & video",
  "marketing-media": "Marketing & media"
};

const purposeLabels: Record<BoosterPurpose, string> = {
  recruit: "Recruiting resources",
  "retain-roster": "Roster retention",
  "acquisition-buyout": "Acquisition or buyout",
  "postseason-push": "Postseason push",
  "facility-project": "Facility project"
};

const metricLabels: Record<ExpectationMetric, string> = {
  "postseason-round": "Postseason round",
  wins: "Season wins",
  "recruiting-class": "Recruiting class",
  retention: "Roster retention"
};

export function programsActionUnavailableReason(
  action: ProgramsOperationsAction["action"]
): string {
  switch (action) {
    case "advance-facility-project":
      return "Project progression is not available for this dynasty yet.";
    case "fire-coach":
      return "Use the Head coach status decision with current program and finance data to complete this dismissal.";
    case "accept-job-offer":
      return "Job acceptance is unavailable until contract processing is ready.";
    case "resolve-carousel-decision":
      return "This carousel decision cannot be completed yet.";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringField(
  value: Record<string, unknown>,
  key: string
): string | undefined {
  return typeof value[key] === "string" ? value[key] : undefined;
}

function numberField(
  value: Record<string, unknown>,
  key: string
): number | undefined {
  return typeof value[key] === "number" && Number.isFinite(value[key])
    ? value[key]
    : undefined;
}

function readableProject(value: unknown): ReadableProject | undefined {
  if (!isRecord(value) || !isRecord(value.authorization)) return undefined;
  const id = stringField(value, "id");
  const category = stringField(value, "category");
  const fromLevel = numberField(value, "from_level");
  const targetLevel = numberField(value, "target_level");
  const stage = stringField(value, "stage");
  const stageStartedDay = numberField(value, "stage_started_day");
  const minimumStageDays = numberField(value, "minimum_stage_days");
  const authorizationAmount = numberField(value.authorization, "amount");
  const authorizationPurpose = stringField(value.authorization, "purpose");
  if (
    id === undefined ||
    category === undefined ||
    fromLevel === undefined ||
    targetLevel === undefined ||
    stage === undefined ||
    stageStartedDay === undefined ||
    minimumStageDays === undefined ||
    authorizationAmount === undefined ||
    authorizationPurpose === undefined
  ) {
    return undefined;
  }
  return {
    authorizationAmount,
    authorizationPurpose,
    category,
    fromLevel,
    id,
    minimumStageDays,
    stage,
    stageStartedDay,
    targetLevel
  };
}

function readableBoosterRequest(
  value: unknown
): ReadableBoosterRequest | undefined {
  if (!isRecord(value) || !isRecord(value.request)) return undefined;
  const request = value.request;
  const expectation = request.expectation;
  if (!isRecord(expectation)) return undefined;
  const id = stringField(request, "id");
  const amount = numberField(request, "requested_amount");
  const purpose = stringField(request, "purpose");
  const probabilityLow = numberField(
    request,
    "estimated_probability_low_basis_points"
  );
  const probabilityHigh = numberField(
    request,
    "estimated_probability_high_basis_points"
  );
  const submittedDay = numberField(request, "submitted_day");
  const resolutionDay = numberField(request, "resolution_day");
  const status = stringField(value, "status");
  const expectationMetric = stringField(expectation, "metric");
  const expectationTarget = numberField(expectation, "target");
  const expectationExplanation = stringField(expectation, "explanation");
  if (
    id === undefined ||
    amount === undefined ||
    purpose === undefined ||
    probabilityLow === undefined ||
    probabilityHigh === undefined ||
    submittedDay === undefined ||
    resolutionDay === undefined ||
    status === undefined ||
    expectationMetric === undefined ||
    expectationTarget === undefined ||
    expectationExplanation === undefined
  ) {
    return undefined;
  }
  const supportAmount =
    isRecord(value.support_quote) &&
    numberField(value.support_quote, "amount") !== undefined
      ? numberField(value.support_quote, "amount")
      : undefined;
  let expectationOutcome: ReadableBoosterRequest["expectationOutcome"];
  if (isRecord(value.expectation_outcome)) {
    const outcome = value.expectation_outcome;
    const season = numberField(outcome, "season");
    const met = outcome.met;
    const jobSecurityContribution = numberField(
      outcome,
      "job_security_contribution"
    );
    const donorConfidenceContribution = numberField(
      outcome,
      "donor_confidence_contribution"
    );
    const explanation = stringField(outcome, "explanation");
    if (
      season !== undefined &&
      typeof met === "boolean" &&
      jobSecurityContribution !== undefined &&
      donorConfidenceContribution !== undefined &&
      explanation !== undefined
    ) {
      expectationOutcome = {
        donorConfidenceContribution,
        explanation,
        jobSecurityContribution,
        met,
        season
      };
    }
  }
  return {
    amount,
    expectationExplanation,
    expectationMetric,
    expectationOutcome,
    expectationTarget,
    id,
    probabilityHigh,
    probabilityLow,
    purpose,
    resolutionDay,
    status,
    submittedDay,
    supportAmount
  };
}

export function readFacilityProjects(
  projects: ProgramsView["controlledProgram"]["projects"]
): { readable: ReadableProject[]; unsupportedCount: number } {
  const records = Object.values(projects);
  const readable = records
    .map(readableProject)
    .filter((project): project is ReadableProject => project !== undefined);
  return { readable, unsupportedCount: records.length - readable.length };
}

export function readBoosterRequests(
  requests: ProgramsView["controlledProgram"]["booster_requests"]
): { readable: ReadableBoosterRequest[]; unsupportedCount: number } {
  const records = Object.values(requests);
  const readable = records
    .map(readableBoosterRequest)
    .filter(
      (request): request is ReadableBoosterRequest => request !== undefined
    );
  return { readable, unsupportedCount: records.length - readable.length };
}

export function programsTabNextIndex(
  key: ProgramsTabKey,
  currentIndex: number,
  itemCount: number
): number {
  if (itemCount <= 1) return 0;
  if (key === "Home") return 0;
  if (key === "End") return itemCount - 1;
  const delta = key === "ArrowLeft" ? -1 : 1;
  return (currentIndex + delta + itemCount) % itemCount;
}

export function buildBoosterSubmitRequest({
  boosterRequestId,
  draft,
  requestId,
  view
}: {
  boosterRequestId: string;
  draft: BoosterDraft;
  requestId: string;
  view: ProgramsView;
}): SubmitBoosterRequest {
  return {
    boosterRequestId,
    checkpointAction: draft.checkpointAction,
    contractVersion: CONTRACT_VERSION,
    expectation: draft.expectation,
    expectedCheckpointDigest: view.checkpointDigest,
    expectedDigest: view.digest,
    expectedOrchestrationRefsHash: view.orchestrationRefsHash,
    expectedRevision: view.revision,
    purpose: draft.purpose,
    requestId,
    requestedAmount: draft.requestedAmount,
    resolutionDay: draft.resolutionDay
  };
}

export function buildProgramsOperationsCommand({
  action,
  view
}: {
  action: ProgramsOperationsAction;
  view: ProgramsView;
}): ProgramsOperationsCommand {
  return {
    action,
    checkpointAction: "continue",
    contractVersion: CONTRACT_VERSION,
    expectedCheckpointDigest: view.checkpointDigest,
    expectedDigest: view.digest,
    expectedOrchestrationRefsHash: view.orchestrationRefsHash,
    expectedRevision: view.revision,
    requestId: action.action_id
  };
}

export function buildInstitutionalOperationsCommand({
  action,
  economy,
  requestId,
  view
}: {
  action: ApplyInstitutionalActionRequest["action"];
  economy: EconomyView;
  requestId: string;
  view: ProgramsView;
}): ApplyInstitutionalActionRequest {
  return {
    action,
    checkpointAction: "continue",
    contractVersion: CONTRACT_VERSION,
    expectedCheckpointDigest: view.checkpointDigest,
    expectedEconomyDigest: economy.digest,
    expectedEconomyRevision: economy.revision,
    expectedProgramsDigest: view.digest,
    expectedProgramsOrchestrationRefsHash: view.orchestrationRefsHash,
    expectedProgramsRevision: view.revision,
    requestId
  };
}

function isInstitutionalCommand(
  command: PendingProgramsCommand["command"]
): command is ApplyInstitutionalActionRequest {
  return "expectedEconomyRevision" in command;
}

function defaultCommandId(prefix: string): string {
  const suffix =
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}-${suffix}`;
}

function titleCase(value: string): string {
  return value
    .split("-")
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join(" ");
}

function projectNextStage(stage: string): string | undefined {
  switch (stage) {
    case "planning":
      return "fundraising";
    case "fundraising":
      return "construction";
    case "construction":
      return "commissioning";
    case "commissioning":
      return "completed";
    case "completed":
    case "cancelled":
      return undefined;
    default:
      return undefined;
  }
}

export function programsCapitalPlanningSummary(
  view: ProgramsView
): CapitalPlanningSummary {
  const facilities = Object.values(view.controlledProgram.facilities);
  const projects = readFacilityProjects(
    view.controlledProgram.projects
  ).readable;
  const requests = readBoosterRequests(
    view.controlledProgram.booster_requests
  ).readable;
  return {
    annualOperatingCost: facilities.reduce(
      (total, facility) => total + facility.annual_operating_cost_quote,
      0
    ),
    approvedSupport: requests.reduce(
      (total, request) => total + (request.supportAmount ?? 0),
      0
    ),
    boosterRequestCount: requests.length,
    facilityCount: facilities.length,
    lowestCondition:
      facilities.length === 0
        ? undefined
        : Math.min(...facilities.map((facility) => facility.condition)),
    pendingBoosterRequests: requests.filter(
      (request) => request.status === "pending"
    ).length,
    projectAuthorization: projects.reduce(
      (total, project) => total + project.authorizationAmount,
      0
    ),
    projectCount: projects.length,
    readyProjectCount: projects.filter((project) => {
      const nextStage = projectNextStage(project.stage);
      return (
        nextStage !== undefined &&
        view.day >= project.stageStartedDay + project.minimumStageDays
      );
    }).length
  };
}

function money(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    currency: "USD",
    maximumFractionDigits: 0,
    style: "currency"
  }).format(cents / 100);
}

function coachDisplayName(view: ProgramsView, coachId: string): string {
  return (
    view.coachIdentities?.[coachId]?.displayName ?? "Coach name unavailable"
  );
}

function coachRoleDetail(
  view: ProgramsView,
  coachId: string,
  role = "Head coach"
): string {
  return view.coachIdentities?.[coachId] === undefined
    ? `${role} · name unavailable`
    : role === "Head coach"
      ? "Head coach · basketball staff"
      : role;
}

const styleTermLabels: Record<string, string> = {
  balanced: "Balanced attack",
  fast: "Fast pace",
  slow: "Deliberate pace",
  "three-two-zone": "3–2 zone",
  "two-three-zone": "2–3 zone",
  man: "Man defense",
  motion: "Motion offense"
};

export function coachStyleLabel(style: string): string {
  return style
    .split(":")
    .map((term) => styleTermLabels[term] ?? titleCase(term))
    .join(" · ");
}

function coachRegionLabel(
  region: string,
  fallbackRegion?: string | undefined
): string {
  return /[_:]|\d/.test(region)
    ? (fallbackRegion ?? "No regional preference")
    : titleCase(region);
}

function scoreTone(score: number): "high" | "medium" | "low" {
  if (score >= 700) return "high";
  if (score >= 450) return "medium";
  return "low";
}

function ProgramsMeter({
  label,
  maximum = 1_000,
  value
}: {
  label: string;
  maximum?: number | undefined;
  value: number;
}): React.JSX.Element {
  const percentage = Math.max(0, Math.min(100, (value / maximum) * 100));
  return (
    <span
      aria-label={`${label}: ${value} of ${maximum}`}
      className="programs-meter"
      role="img"
    >
      <span aria-hidden="true">
        <i style={{ width: `${percentage}%` }} />
      </span>
      <strong>{value}</strong>
    </span>
  );
}

function ProgramIdentity({
  program,
  programId,
  region
}: {
  program?: ProgramView | undefined;
  programId: string;
  region: string;
}): React.JSX.Element {
  const displayName = program?.displayName ?? "Program name unavailable";
  return (
    <span className="programs-identity">
      <ProgramMark
        className="programs-identity__mark"
        displayName={displayName}
        programId={programId}
      />
      <span>
        <strong>{displayName}</strong>
        <small>
          {program === undefined
            ? region
            : `${program.locationName} · ${program.conferenceName}`}
        </small>
      </span>
    </span>
  );
}

export function BoosterSubmissionNotice({
  state
}: {
  state: BoosterSubmissionNoticeState;
}): React.JSX.Element | null {
  switch (state.kind) {
    case "idle":
      return null;
    case "saving":
      return (
        <CommandStatus
          label="Submitting booster request"
          message="Saving the booster request."
          state="pending"
        />
      );
    case "applied":
      return (
        <CommandStatus
          label={
            state.idempotentReplay
              ? "Request replay verified"
              : "Booster request submitted"
          }
          message={
            state.idempotentReplay
              ? "This request was already saved, so it was not duplicated."
              : "The request was saved. Funding remains pending until its resolution day."
          }
          state="saved"
        />
      );
    case "cancelled":
      return (
        <CommandStatus
          label="Request cancelled"
          message="The booster request was not submitted and no funding changed."
          state="warning"
        />
      );
    case "error":
      return (
        <CommandStatus
          label="Booster request not submitted"
          message={state.message}
          state="error"
        />
      );
  }
}

export function ProgramsOperationsNotice({
  state
}: {
  state: ProgramsOperationsCommandNotice;
}): React.JSX.Element | null {
  switch (state.kind) {
    case "idle":
      return null;
    case "saving":
      return (
        <CommandStatus
          label={state.label}
          message="Saving this program decision…"
          state="pending"
        />
      );
    case "saved":
      return (
        <CommandStatus
          label={state.label}
          message={
            state.idempotentReplay
              ? "The original decision was reopened without another change."
              : "The decision was saved. Updated program records appear below."
          }
          state="saved"
        />
      );
    case "cancelled":
      return (
        <CommandStatus
          label="No Programs change made"
          message={`${state.label} was cancelled before any changes were made.`}
          state="warning"
        />
      );
    case "error":
      return (
        <CommandStatus
          label="Program decision not completed"
          message={state.message}
          state="error"
        />
      );
  }
}

function jobOfferIsOpen(
  offer: ProgramsView["relevantJobOffers"][number],
  day: number
): boolean {
  return (
    offer.status === "open" &&
    offer.valid_through_day >= day &&
    offer.resource_commitment.valid_through_day >= day
  );
}

function JobOfferCarousel({
  commandControls,
  createCommandId,
  economy,
  programs,
  view
}: {
  commandControls: ProgramsCommandControls;
  createCommandId: (prefix: string) => string;
  economy?: EconomyView | undefined;
  programs?: ProgramView[] | undefined;
  view: ProgramsView;
}): React.JSX.Element {
  const offers = view.relevantJobOffers;
  const [selectedOfferId, setSelectedOfferId] = useState(offers[0]?.id);
  const offerRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const selectedOfferIndex = Math.max(
    0,
    offers.findIndex((offer) => offer.id === selectedOfferId)
  );
  const selectedOffer = offers[selectedOfferIndex];
  const openOfferCount = offers.filter((offer) =>
    jobOfferIsOpen(offer, view.day)
  ).length;

  function handleOfferKeyDown(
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
    const nextIndex = programsTabNextIndex(event.key, index, offers.length);
    const nextOffer = offers[nextIndex];
    if (nextOffer === undefined) return;
    setSelectedOfferId(nextOffer.id);
    offerRefs.current[nextIndex]?.focus({ preventScroll: true });
  }

  return (
    <section
      aria-labelledby="programs-offers-title"
      className="programs-job-offers"
    >
      <header className="programs-section-heading">
        <div>
          <span className="section-kicker">Coaching carousel</span>
          <h3 id="programs-offers-title">Published job decisions</h3>
          <p>
            Review exact destination, contract, fit, and deadline records before
            taking an authorized carousel action.
          </p>
        </div>
        <span
          aria-label={`${openOfferCount} open of ${offers.length} published job offers`}
          className="programs-offer-count"
        >
          <strong>{openOfferCount}</strong>
          <small>open · {offers.length} published</small>
        </span>
      </header>

      {selectedOffer === undefined ? (
        <RouteState
          kicker="Job market"
          message="No relevant job offers are published for the controlled coach."
          state="empty"
          title="No open opportunities"
        />
      ) : (
        <>
          <div
            aria-label="Published coaching offers"
            className="programs-offer-carousel"
            role="tablist"
          >
            {offers.map((offer, index) => {
              const destination = programs?.find(
                (candidate) => candidate.id === offer.program_id
              );
              const displayName = destination?.displayName ?? offer.program_id;
              const open = jobOfferIsOpen(offer, view.day);
              const active = index === selectedOfferIndex;
              return (
                <button
                  aria-controls="programs-offer-detail"
                  aria-label={`View ${displayName} coaching offer`}
                  aria-selected={active}
                  className="programs-offer-selector"
                  data-offer-status={open ? "open" : offer.status}
                  id={`programs-offer-tab-${index}`}
                  key={offer.id}
                  onClick={() => setSelectedOfferId(offer.id)}
                  onKeyDown={(event) => handleOfferKeyDown(event, index)}
                  ref={(element) => {
                    offerRefs.current[index] = element;
                  }}
                  role="tab"
                  tabIndex={active ? 0 : -1}
                  type="button"
                >
                  <ProgramMark
                    className="programs-offer-selector__mark"
                    decorative
                    displayName={displayName}
                    programId={destination?.id}
                  />
                  <span className="programs-offer-selector__copy">
                    <strong>{displayName}</strong>
                    <small>
                      Fit {offer.total_fit} ·{" "}
                      {(offer.interest_probability_basis_points / 100).toFixed(
                        1
                      )}
                      % interest
                    </small>
                  </span>
                  <span>{open ? "Open" : titleCase(offer.status)}</span>
                </button>
              );
            })}
          </div>
          <JobOfferDetail
            commandControls={commandControls}
            createCommandId={createCommandId}
            economy={economy}
            offer={selectedOffer}
            originProgram={programs?.find(
              (candidate) => candidate.id === view.controlledProgram.id
            )}
            program={programs?.find(
              (candidate) => candidate.id === selectedOffer.program_id
            )}
            selectedOfferIndex={selectedOfferIndex}
            view={view}
          />
        </>
      )}
    </section>
  );
}

function JobOfferDetail({
  commandControls,
  createCommandId,
  economy,
  offer,
  originProgram,
  program,
  selectedOfferIndex,
  view
}: {
  commandControls: ProgramsCommandControls;
  createCommandId: (prefix: string) => string;
  economy?: EconomyView | undefined;
  offer: ProgramsView["relevantJobOffers"][number];
  originProgram?: ProgramView | undefined;
  program?: ProgramView | undefined;
  selectedOfferIndex: number;
  view: ProgramsView;
}): React.JSX.Element {
  const coach = view.controlledCoach;
  const coachName =
    coach === null ? undefined : coachDisplayName(view, coach.id);
  const isOpen = jobOfferIsOpen(offer, view.day);
  const isControlledCoachOffer =
    view.mode === "coach-career" &&
    coach !== null &&
    offer.coach_id === coach.id;
  const action = isControlledCoachOffer
    ? "accept-job-offer"
    : "resolve-carousel-decision";
  const actionLabel = isControlledCoachOffer
    ? "Accept job offer"
    : "Resolve carousel";
  const displayName = program?.displayName ?? "Program name unavailable";
  const originDisplayName = originProgram?.displayName ?? "Current program";
  const authorityConnected = isControlledCoachOffer
    ? commandControls.institutionalConnected &&
      economy !== undefined &&
      economy.programId === view.controlledProgram.id &&
      economy.checkpointDigest === view.checkpointDigest
    : commandControls.connected(action);
  const effectiveDeadline = Math.min(
    offer.valid_through_day,
    offer.resource_commitment.valid_through_day
  );
  const daysRemaining = Math.max(0, effectiveDeadline - view.day);

  return (
    <section
      aria-labelledby={`programs-offer-tab-${selectedOfferIndex}`}
      className="programs-offer-detail"
      data-offer-id={offer.id}
      id="programs-offer-detail"
      role="tabpanel"
    >
      <header>
        <ProgramIdentity
          program={program}
          programId={offer.program_id}
          region="Published destination"
        />
        <span className="programs-offer-detail__deadline">
          <small>
            {isOpen
              ? `Decision window · closes day ${effectiveDeadline}`
              : "Offer status"}
          </small>
          <strong>
            {isOpen
              ? `${daysRemaining} day${daysRemaining === 1 ? "" : "s"} left`
              : titleCase(offer.status)}
          </strong>
        </span>
      </header>
      <div
        className="programs-offer-dossier"
        data-command-available={authorityConnected}
      >
        <article>
          <span>Before · current assignment</span>
          {coach === null ? (
            <strong>No controlled coach record</strong>
          ) : (
            <CoachIdentity
              badge="HC"
              detail={coachRoleDetail(view, coach.id)}
              identityKey={coach.id}
              roleLabel={coachName ?? "Coach name unavailable"}
              status={`Head coach · ${originDisplayName} · ${titleCase(
                view.controlledContract?.status ?? "no-contract"
              )}`}
            />
          )}
        </article>
        <i aria-hidden="true">→</i>
        <article>
          <span>Selected proposal</span>
          <strong>{displayName}</strong>
          <small>
            {offer.contract.term_years} years ·{" "}
            {money(offer.contract.annual_salary_quote)} annually
          </small>
        </article>
        <i aria-hidden="true">→</i>
        <article>
          <span>After authorized commit</span>
          <strong>
            {action === "accept-job-offer"
              ? `Your coaching career moves to ${displayName} and the new contract begins`
              : `${(offer.interest_probability_basis_points / 100).toFixed(
                  1
                )}% chance of acceptance; no move is promised`}
          </strong>
          <small>
            {authorityConnected
              ? "Review the move before saving"
              : "This save cannot complete the move yet"}
          </small>
        </article>
      </div>
      <div className="programs-offer-detail__body">
        <div>
          <span className="section-kicker">Published proposal</span>
          <h4>{displayName}</h4>
          <p>
            Contract proposal for {coachDisplayName(view, offer.coach_id)}.
            Compare fit, compensation, resources, and deadline before deciding.
          </p>
        </div>
        <dl className="programs-offer-ledger">
          <div>
            <dt>Program fit</dt>
            <dd>
              <RatingBadge
                label="FIT"
                value={Math.round(offer.total_fit / 10)}
              />
            </dd>
          </div>
          <div>
            <dt>Interest</dt>
            <dd>
              {(offer.interest_probability_basis_points / 100).toFixed(1)}%
            </dd>
          </div>
          <div>
            <dt>Term</dt>
            <dd>{offer.contract.term_years} years</dd>
          </div>
          <div>
            <dt>Annual salary</dt>
            <dd>{money(offer.contract.annual_salary_quote)}</dd>
          </div>
          <div>
            <dt>Buyout</dt>
            <dd>{money(offer.contract.buyout_quote)}</dd>
          </div>
          <div>
            <dt>Resources</dt>
            <dd>{money(offer.resource_commitment.amount)}</dd>
          </div>
        </dl>
      </div>
      <footer>
        <span>
          <strong>{isOpen ? "Decision required" : "No open decision"}</strong>
          <small>
            {isOpen
              ? `${daysRemaining} day${daysRemaining === 1 ? "" : "s"} to decide · valid through day ${effectiveDeadline}`
              : `Status · ${titleCase(offer.status)}`}
          </small>
        </span>
        {isOpen ? (
          <div>
            <button
              aria-describedby={
                authorityConnected
                  ? undefined
                  : `programs-offer-authority-${offer.id}`
              }
              className="button button--secondary programs-offer-action"
              disabled={commandControls.busy || !authorityConnected}
              onClick={() => {
                if (isControlledCoachOffer && economy !== undefined) {
                  const requestId = createCommandId(
                    "institution-accept-job-offer"
                  );
                  const existingEmployment =
                    view.controlledContract?.resource_commitments.find(
                      (quote) => quote.purpose === "coach-employment"
                    );
                  commandControls.stage({
                    command: buildInstitutionalOperationsCommand({
                      action: {
                        action: "accept-funded-job-offer",
                        authorizationId: createCommandId(
                          "coach-destination-employment"
                        ),
                        departureAuthorizationId:
                          existingEmployment?.source_quote_id ??
                          createCommandId("coach-departure-adoption"),
                        destinationProgramId: offer.program_id,
                        offerId: offer.id
                      },
                      economy,
                      requestId,
                      view
                    }),
                    confirmLabel: "Accept and fund move",
                    description: `Accept the ${displayName} offer. Your current employment will close, the destination contract's first salary season will be charged, and your coaching career will move to the new program.`,
                    label: "Funded coach-career move",
                    subject: displayName,
                    title: "Accept this funded job offer?"
                  });
                  return;
                }
                const actionId = createCommandId(`programs-${action}`);
                commandControls.stage({
                  command: buildProgramsOperationsCommand({
                    action: {
                      action,
                      action_id: actionId,
                      offer_id: offer.id
                    },
                    view
                  }),
                  confirmLabel: actionLabel,
                  description:
                    action === "accept-job-offer"
                      ? `Accept the ${displayName} offer and move to the new program under its published contract and resource commitment.`
                      : `Resolve the ${displayName} offer using the interest and fit shown above. Acceptance is not guaranteed.`,
                  label: actionLabel,
                  subject: displayName,
                  title:
                    action === "accept-job-offer"
                      ? "Accept this published job offer?"
                      : "Resolve this carousel decision?"
                });
              }}
              title={
                authorityConnected
                  ? `Review ${actionLabel.toLocaleLowerCase("en-US")}`
                  : isControlledCoachOffer
                    ? "Reload current program and finance data before accepting this job."
                    : programsActionUnavailableReason(action)
              }
              type="button"
            >
              <NavigationIcon name="staff" />
              {actionLabel}
            </button>
            {authorityConnected ? null : (
              <small
                className="programs-atomic-authority-note"
                id={`programs-offer-authority-${offer.id}`}
              >
                {isControlledCoachOffer
                  ? "Job acceptance requires a current contract and enough available funds."
                  : programsActionUnavailableReason(action)}
              </small>
            )}
          </div>
        ) : null}
      </footer>
    </section>
  );
}

function CoachSalaryControl({
  commandControls,
  contract,
  createCommandId,
  economy,
  view
}: {
  commandControls: ProgramsCommandControls;
  contract: NonNullable<ProgramsView["controlledContract"]>;
  createCommandId: (prefix: string) => string;
  economy?: EconomyView | undefined;
  view: ProgramsView;
}): React.JSX.Element | null {
  const authorization = economy?.coachEmploymentAuthorizations?.find(
    (receipt) =>
      receipt.contract_id === contract.id &&
      receipt.coach_id === contract.coach_id &&
      receipt.program_id === contract.program_id
  );
  const due =
    authorization?.status === "active" &&
    economy?.currentSeason === view.season &&
    view.season >= contract.start_season &&
    view.season < contract.start_season + contract.term_years &&
    !authorization.paid_seasons.includes(view.season);
  if (authorization === undefined || !due) return null;
  const aligned =
    view.mode === "program" &&
    economy !== undefined &&
    economy.checkpointDigest === view.checkpointDigest &&
    economy.programId === contract.program_id &&
    economy.cash.institutional >= contract.annual_salary_quote &&
    commandControls.institutionalConnected;
  return (
    <section className="programs-decision-strip">
      <div>
        <span className="section-kicker">Salary obligation</span>
        <h4>Season {view.season} installment</h4>
        <p>
          This exact season is unpaid in the authenticated Economy employment
          record.
        </p>
      </div>
      <div>
        <strong>{money(contract.annual_salary_quote)}</strong>
        <small>Institutional cash · contract {contract.id}</small>
      </div>
      <button
        className="button button--primary"
        disabled={!aligned || commandControls.busy}
        onClick={() => {
          if (economy === undefined) return;
          const requestId = createCommandId("institution-coach-salary");
          const paymentEventId = createCommandId("coach-salary-payment");
          commandControls.stage({
            command: buildInstitutionalOperationsCommand({
              action: {
                action: "pay-coach-contract-season",
                coachId: contract.coach_id,
                contractId: contract.id,
                employmentAuthorizationId: authorization.source_quote_id,
                paymentDay: view.day,
                paymentEventId,
                programId: contract.program_id,
                season: view.season
              },
              economy,
              requestId,
              view
            }),
            confirmLabel: "Pay salary installment",
            description: `${money(contract.annual_salary_quote)} will leave institutional cash and the ${view.season} salary installment will be marked paid.`,
            label: "Coach salary payment",
            subject: contract.id,
            title: `Pay the ${view.season} coaching installment?`
          });
        }}
        type="button"
      >
        Review salary payment
      </button>
    </section>
  );
}

function CoachHiringControls({
  commandControls,
  createCommandId,
  economy,
  view
}: {
  commandControls: ProgramsCommandControls;
  createCommandId: (prefix: string) => string;
  economy?: EconomyView | undefined;
  view: ProgramsView;
}): React.JSX.Element | null {
  const candidates = view.eligibleCoaches ?? [];
  const [coachId, setCoachId] = useState(candidates[0]?.id ?? "");
  const [annualSalaryDollars, setAnnualSalaryDollars] = useState("1000000");
  const [buyoutDollars, setBuyoutDollars] = useState("2500000");
  const [termYears, setTermYears] = useState("4");
  const [baselineJobSecurity, setBaselineJobSecurity] = useState("600");
  const vacancy =
    view.mode === "program" &&
    view.controlledProgram.head_coach_id === null &&
    view.controlledProgram.active_contract_id === null;
  if (!vacancy) return null;

  const annualSalary = parseDollarsToCents(annualSalaryDollars);
  const buyoutDollarsNumber = Number(buyoutDollars);
  const buyout =
    /^\d+$/.test(buyoutDollars.trim()) &&
    Number.isSafeInteger(buyoutDollarsNumber * 100)
      ? buyoutDollarsNumber * 100
      : undefined;
  const term = Number(termYears);
  const security = Number(baselineJobSecurity);
  const authorityAligned =
    economy !== undefined &&
    economy.programId === view.controlledProgram.id &&
    economy.checkpointDigest === view.checkpointDigest;
  const canHire =
    commandControls.institutionalConnected &&
    authorityAligned &&
    candidates.some((candidate) => candidate.id === coachId) &&
    annualSalary !== undefined &&
    annualSalary <= (economy?.cash.institutional ?? 0) &&
    buyout !== undefined &&
    Number.isInteger(term) &&
    term > 0 &&
    term <= 20 &&
    Number.isInteger(security) &&
    security >= 0 &&
    security <= 1000;
  const selectedCandidate = candidates.find(
    (candidate) => candidate.id === coachId
  );
  const selectedCandidateName =
    selectedCandidate === undefined
      ? undefined
      : coachDisplayName(view, selectedCandidate.id);
  const institutionalCash = economy?.cash.institutional ?? 0;
  const cashAfterSalary =
    annualSalary === undefined ? undefined : institutionalCash - annualSalary;
  const hiringReadiness = !commandControls.institutionalConnected
    ? "This program action is unavailable right now."
    : !authorityAligned
      ? "Reload current program and finance data before staging this offer."
      : selectedCandidate === undefined
        ? "Choose a candidate published in the unaffiliated coach pool."
        : annualSalary === undefined
          ? "Enter a valid whole-dollar first-season salary."
          : annualSalary > institutionalCash
            ? `Institutional cash is ${money(institutionalCash)}; this salary is short by ${money(annualSalary - institutionalCash)}.`
            : buyout === undefined
              ? "Enter a valid whole-dollar buyout."
              : !Number.isInteger(term) || term <= 0 || term > 20
                ? "Contract term must be between 1 and 20 seasons."
                : !Number.isInteger(security) || security < 0 || security > 1000
                  ? "Baseline job security must be between 0 and 1000."
                  : "Programs, Economy, and the selected candidate are ready for confirmation.";

  return (
    <section
      aria-labelledby="programs-coach-search-title"
      className="programs-coach-search"
      data-institutional-docket="coach-hire"
    >
      <header>
        <div>
          <span className="section-kicker">Coaching search</span>
          <h4 id="programs-coach-search-title">Fill the head-coach vacancy</h4>
          <p>
            Choose from the available coaching pool and review the first-year
            salary before making an offer.
          </p>
        </div>
        <span
          className="programs-authorization-stamp"
          data-authority-ready={canHire}
        >
          <small>Hiring period {view.checkpointSequence}</small>
          <strong>{candidates.length} eligible</strong>
          <span>{canHire ? "Ready to stage" : "Review required"}</span>
        </span>
      </header>
      {candidates.length === 0 ? (
        <RouteState
          kicker="Coach search"
          message="No available coaches match this search."
          state="empty"
          title="No eligible candidates"
        />
      ) : (
        <>
          {selectedCandidate === undefined ? null : (
            <section
              aria-label="Selected coaching candidate dossier"
              className="programs-coach-search__dossier"
            >
              <header>
                <CoachIdentity
                  badge="HC"
                  detail={coachRoleDetail(
                    view,
                    selectedCandidate.id,
                    "Coaching candidate"
                  )}
                  identityKey={selectedCandidate.id}
                  roleLabel={selectedCandidateName ?? "Coach name unavailable"}
                  status="Selected candidate · unaffiliated coach pool"
                  variant="credential"
                />
                <span>
                  Candidate file
                  <strong>
                    {selectedCandidateName ?? "Coach name unavailable"}
                  </strong>
                </span>
              </header>
              <dl>
                <div>
                  <dt>Reputation</dt>
                  <dd>
                    <RatingBadge
                      label="REP"
                      value={Math.round(selectedCandidate.reputation / 10)}
                    />
                  </dd>
                </div>
                <div>
                  <dt>Donor reputation</dt>
                  <dd>
                    <RatingBadge
                      label="DONOR"
                      value={Math.round(
                        selectedCandidate.donor_reputation / 10
                      )}
                    />
                  </dd>
                </div>
                <div>
                  <dt>Preferred style</dt>
                  <dd>{coachStyleLabel(selectedCandidate.preferred_style)}</dd>
                </div>
                <div>
                  <dt>Preferred region</dt>
                  <dd>
                    {coachRegionLabel(selectedCandidate.preferred_region)}
                  </dd>
                </div>
              </dl>
            </section>
          )}
          <div className="programs-coach-search__fields">
            <label>
              <span>Candidate</span>
              <select
                disabled={commandControls.busy}
                onChange={(event) => setCoachId(event.currentTarget.value)}
                value={coachId}
              >
                {candidates.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {coachDisplayName(view, candidate.id)} · reputation{" "}
                    {Math.round(candidate.reputation / 10)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Annual salary (whole dollars)</span>
              <input
                disabled={commandControls.busy}
                inputMode="numeric"
                min="1"
                onChange={(event) =>
                  setAnnualSalaryDollars(event.currentTarget.value)
                }
                type="number"
                value={annualSalaryDollars}
              />
            </label>
            <label>
              <span>Buyout (whole dollars)</span>
              <input
                disabled={commandControls.busy}
                inputMode="numeric"
                min="0"
                onChange={(event) =>
                  setBuyoutDollars(event.currentTarget.value)
                }
                type="number"
                value={buyoutDollars}
              />
            </label>
            <label>
              <span>Term</span>
              <input
                disabled={commandControls.busy}
                inputMode="numeric"
                max="20"
                min="1"
                onChange={(event) => setTermYears(event.currentTarget.value)}
                type="number"
                value={termYears}
              />
            </label>
            <label>
              <span>Baseline job security</span>
              <input
                disabled={commandControls.busy}
                inputMode="numeric"
                max="1000"
                min="0"
                onChange={(event) =>
                  setBaselineJobSecurity(event.currentTarget.value)
                }
                type="number"
                value={baselineJobSecurity}
              />
            </label>
          </div>
          <dl className="programs-coach-search__witness">
            <div>
              <dt>Institutional cash</dt>
              <dd>
                {economy === undefined
                  ? "Not loaded"
                  : money(institutionalCash)}
              </dd>
            </div>
            <div>
              <dt>First-season debit</dt>
              <dd>
                {annualSalary === undefined ? "Invalid" : money(annualSalary)}
              </dd>
            </div>
            <div>
              <dt>Cash after hire</dt>
              <dd>
                {cashAfterSalary === undefined
                  ? "Not available"
                  : money(cashAfterSalary)}
              </dd>
            </div>
            <div>
              <dt>Contract record</dt>
              <dd>
                {Number.isInteger(term) && term > 0
                  ? `${term} years · ${money(buyout ?? 0)} buyout`
                  : "Invalid term"}
              </dd>
            </div>
          </dl>
          <p
            className="programs-authorization-note"
            data-authority-ready={canHire}
          >
            {hiringReadiness}
          </p>
          <div className="programs-coach-search__footer">
            <span>
              No employment record is written until the confirmation is
              approved.
            </span>
            <button
              className="button button--primary"
              disabled={!canHire || commandControls.busy}
              onClick={() => {
                if (
                  economy === undefined ||
                  annualSalary === undefined ||
                  buyout === undefined
                )
                  return;
                const requestId = createCommandId("institution-employ-coach");
                const authorizationId = createCommandId(
                  "coach-employment-auth"
                );
                const contractId = createCommandId("coach-contract");
                commandControls.stage({
                  command: buildInstitutionalOperationsCommand({
                    action: {
                      action: "employ-funded-coach",
                      annualSalary,
                      authorizationId,
                      baselineJobSecurity: security,
                      buyout,
                      coachId,
                      contractId,
                      programId: view.controlledProgram.id,
                      resourceSource: "institutional",
                      termYears: term,
                      validThroughDay: Math.min(65_535, view.day + 30)
                    },
                    economy,
                    requestId,
                    view
                  }),
                  confirmLabel: "Hire and fund contract",
                  description: `${coachDisplayName(view, coachId)} will become head coach on a ${term}-year contract. ${money(annualSalary)} will leave institutional cash for the first season.`,
                  label: "Funded coach employment",
                  subject: coachDisplayName(view, coachId),
                  title: `Hire ${coachDisplayName(view, coachId)}?`
                });
              }}
              type="button"
            >
              Review funded hire
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function StaffOperations({
  commandControls,
  createCommandId,
  economy,
  offseasonReviewSeason,
  onReturnToOffseasonReview,
  program,
  programs,
  view
}: {
  commandControls: ProgramsCommandControls;
  createCommandId: (prefix: string) => string;
  economy?: EconomyView | undefined;
  offseasonReviewSeason?: number | undefined;
  onReturnToOffseasonReview?: (() => void) | undefined;
  program?: ProgramView | undefined;
  programs?: ProgramView[] | undefined;
  view: ProgramsView;
}): React.JSX.Element {
  const coach = view.controlledCoach;
  const coachName =
    coach === null ? undefined : coachDisplayName(view, coach.id);
  const contract = view.controlledContract;
  const [firingReason, setFiringReason] = useState("");
  const employmentAuthorization = contract?.resource_commitments.find(
    (quote) => quote.purpose === "coach-employment"
  );
  const canAdoptLegacyEmployment =
    contract !== null &&
    contract.start_season === view.season &&
    contract.resource_commitments.length === 0;
  const economyIsCurrent =
    economy !== undefined &&
    economy.programId === view.controlledProgram.id &&
    economy.checkpointDigest === view.checkpointDigest;
  const requiredInstitutionalCash =
    contract === null
      ? undefined
      : contract.buyout_quote +
        (employmentAuthorization === undefined
          ? contract.annual_salary_quote
          : 0);
  const hasSettlementCash =
    economy !== undefined &&
    requiredInstitutionalCash !== undefined &&
    economy.cash.institutional >= requiredInstitutionalCash;
  const openJobOfferCount = view.relevantJobOffers.filter((offer) =>
    jobOfferIsOpen(offer, view.day)
  ).length;
  const canFireCoach =
    view.mode === "program" &&
    coach !== null &&
    contract?.status === "active" &&
    view.controlledProgram.head_coach_id === coach.id &&
    view.controlledProgram.active_contract_id === contract.id;
  const canSettleCoach =
    canFireCoach &&
    (employmentAuthorization !== undefined || canAdoptLegacyEmployment) &&
    economyIsCurrent &&
    hasSettlementCash &&
    commandControls.institutionalConnected;
  return (
    <div className="programs-section programs-staff">
      <OffseasonDecisionRail
        currentLabel="Coach decision"
        onReturn={onReturnToOffseasonReview}
        season={offseasonReviewSeason}
        status={
          openJobOfferCount > 0
            ? `${openJobOfferCount} open offer${openJobOfferCount === 1 ? "" : "s"}`
            : "No open offers"
        }
        subject={coachName ?? "No controlled coach"}
      />
      <header className="programs-section-heading">
        <div>
          <h3>Staff &amp; career</h3>
          {openJobOfferCount > 0 && (
            <p>
              {openJobOfferCount} open job offer
              {openJobOfferCount === 1 ? "" : "s"}
            </p>
          )}
        </div>
        <ProgramIdentity
          program={program}
          programId={view.controlledProgram.id}
          region={view.controlledProgram.region}
        />
      </header>

      {coach === null ? (
        <RouteState
          kicker="Head coach"
          message="No controlled coach is attached to the current Programs view."
          state="empty"
          title="No coach record is active"
        />
      ) : (
        <>
          <section
            aria-labelledby="programs-coach-title"
            className="programs-coach-card"
            data-coach-role="head-coach"
            data-contract-status={contract?.status ?? "none"}
          >
            <header>
              <CoachIdentity
                badge="HC"
                detail={coachRoleDetail(view, coach.id)}
                identityKey={coach.id}
                roleLabel={coachName ?? "Coach name unavailable"}
                status={
                  view.mode === "coach-career"
                    ? `Head coach · controlled career · ${titleCase(
                        contract?.status ?? "no-contract"
                      )}`
                    : `Head coach · institution staff · ${titleCase(
                        contract?.status ?? "no-contract"
                      )}`
                }
                variant="credential"
              />
              <dl className="programs-coach-pulse">
                <div>
                  <dt>Reputation</dt>
                  <dd>
                    <RatingBadge
                      label="REP"
                      value={Math.round(coach.reputation / 10)}
                    />
                  </dd>
                </div>
                <div>
                  <dt>Donor reputation</dt>
                  <dd>
                    <RatingBadge
                      label="DONOR"
                      value={Math.round(coach.donor_reputation / 10)}
                    />
                  </dd>
                </div>
                <div>
                  <dt>Preferred style</dt>
                  <dd>{coachStyleLabel(coach.preferred_style)}</dd>
                </div>
                <div>
                  <dt>Preferred region</dt>
                  <dd>
                    {coachRegionLabel(
                      coach.preferred_region,
                      program?.conferenceName ?? view.controlledProgram.region
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Program relationship</dt>
                  <dd>
                    <RatingBadge
                      label="REL"
                      value={
                        view.controlledProgram.coach_relationships[coach.id] ===
                        undefined
                          ? "—"
                          : Math.round(
                              view.controlledProgram.coach_relationships[
                                coach.id
                              ]! / 10
                            )
                      }
                    />
                  </dd>
                </div>
              </dl>
              <h4 className="sr-only" id="programs-coach-title">
                Controlled head coach profile
              </h4>
            </header>
            <div className="programs-ability-grid">
              {coachAbilityLabels.map(([key, label]) => (
                <div key={key}>
                  <RatingBar label={label} value={coach.abilities[key]} />
                </div>
              ))}
            </div>
          </section>

          {contract === null ? (
            <RouteState
              kicker="Contract"
              message="The controlled coach has no contract in the current Programs view."
              state="empty"
              title="No active contract"
            />
          ) : (
            <section
              aria-labelledby="programs-contract-title"
              className="programs-contract"
            >
              <header className="programs-section-heading">
                <div>
                  <span className="section-kicker">
                    Contract &amp; expectations
                  </span>
                  <h3 id="programs-contract-title">
                    {titleCase(contract.status)} contract
                  </h3>
                </div>
                <span
                  className={`programs-security programs-security--${scoreTone(
                    view.currentJobSecurity ?? contract.baseline_job_security
                  )}`}
                >
                  <small>Current job security</small>
                  <strong>
                    {view.currentJobSecurity === null
                      ? "Not evaluated"
                      : `${Math.round(view.currentJobSecurity / 10)} / 100`}
                  </strong>
                </span>
              </header>
              <dl className="programs-contract-ledger">
                <div>
                  <dt>Start season</dt>
                  <dd>{contract.start_season}</dd>
                </div>
                <div>
                  <dt>Term</dt>
                  <dd>{contract.term_years} years</dd>
                </div>
                <div>
                  <dt>Annual salary</dt>
                  <dd>{money(contract.annual_salary_quote)}</dd>
                </div>
                <div>
                  <dt>Buyout</dt>
                  <dd>{money(contract.buyout_quote)}</dd>
                </div>
                <div>
                  <dt>Baseline security</dt>
                  <dd>
                    {Math.round(contract.baseline_job_security / 10)} / 100
                  </dd>
                </div>
              </dl>
              <div className="programs-contract-columns">
                <section aria-labelledby="programs-expectations-title">
                  <h4 id="programs-expectations-title">
                    Contract expectations
                  </h4>
                  {contract.expectations.length === 0 ? (
                    <p>No expectations are attached to this contract.</p>
                  ) : (
                    <ol className="programs-ledger-list">
                      {contract.expectations.map((expectation, index) => (
                        <li
                          key={`${expectation.metric}-${expectation.target}-${index}`}
                        >
                          <span>
                            <strong>
                              {metricLabels[expectation.metric]} · target{" "}
                              {expectation.target}
                            </strong>
                            <small>{expectation.explanation}</small>
                          </span>
                          <span>
                            Priority{" "}
                            {Math.round(expectation.promise_weight / 10)} / 100
                          </span>
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
                <section aria-labelledby="programs-resources-title">
                  <h4 id="programs-resources-title">Resource commitments</h4>
                  {contract.resource_commitments.length === 0 ? (
                    <p>
                      No resource commitments are attached to this contract.
                    </p>
                  ) : (
                    <ol className="programs-ledger-list">
                      {contract.resource_commitments.map((quote) => (
                        <li key={quote.source_quote_id}>
                          <span>
                            <strong>{money(quote.amount)}</strong>
                            <small>{quote.purpose}</small>
                          </span>
                          <span>Through day {quote.valid_through_day}</span>
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
              </div>
            </section>
          )}
        </>
      )}

      {contract === null ? null : (
        <CoachSalaryControl
          commandControls={commandControls}
          contract={contract}
          createCommandId={createCommandId}
          economy={economy}
          view={view}
        />
      )}

      <CoachHiringControls
        commandControls={commandControls}
        createCommandId={createCommandId}
        economy={economy}
        view={view}
      />

      <JobOfferCarousel
        commandControls={commandControls}
        createCommandId={createCommandId}
        economy={economy}
        programs={programs}
        view={view}
      />

      {canFireCoach ? (
        <section
          aria-labelledby="programs-staff-decision-title"
          className="programs-decision-strip programs-decision-strip--danger"
        >
          <div>
            <span className="section-kicker">Institution decision</span>
            <h4 id="programs-staff-decision-title">Head coach status</h4>
            <p>
              This decision applies only to the published head coach and active
              contract. It does not choose a replacement.
            </p>
          </div>
          <label>
            <span>Reason entered into program history</span>
            <input
              aria-describedby={
                canSettleCoach ? undefined : "programs-fire-coach-authority"
              }
              disabled={commandControls.busy || !canSettleCoach}
              maxLength={240}
              onChange={(event) => setFiringReason(event.currentTarget.value)}
              placeholder="State the institutional decision"
              type="text"
              value={firingReason}
            />
          </label>
          <button
            className="button programs-danger-action"
            aria-describedby={
              canSettleCoach ? undefined : "programs-fire-coach-authority"
            }
            disabled={
              commandControls.busy ||
              !canSettleCoach ||
              firingReason.trim().length < 8
            }
            onClick={() => {
              if (coach === null || contract === null || economy === undefined)
                return;
              const requestId = createCommandId("institution-fire-coach");
              const settlementAuthorizationId = createCommandId(
                "coach-separation-auth"
              );
              const settlementEventId = createCommandId(
                "coach-separation-event"
              );
              commandControls.stage({
                command: buildInstitutionalOperationsCommand({
                  action: {
                    action: "fire-coach-with-settlement",
                    employmentAuthorizationId:
                      employmentAuthorization?.source_quote_id ??
                      createCommandId("coach-employment-adoption"),
                    programId: view.controlledProgram.id,
                    reason: firingReason.trim(),
                    settlementAuthorizationId,
                    settlementDay: view.day,
                    settlementEventId,
                    validThroughDay: Math.min(65_535, view.day + 30)
                  },
                  economy,
                  requestId,
                  view
                }),
                confirmLabel:
                  contract.buyout_quote === 0
                    ? employmentAuthorization === undefined
                      ? "Fund obligation and fire coach"
                      : "Fire coach with no buyout"
                    : "Pay buyout and fire coach",
                description: `${coachName ?? "The head coach"} will be removed from the role. ${employmentAuthorization === undefined ? `${money(contract.annual_salary_quote)} will cover the current-season employment obligation. ` : ""}${contract.buyout_quote === 0 ? "No buyout payment is due." : `${money(contract.buyout_quote)} will settle the buyout from institutional cash.`} No replacement coach is created.`,
                label:
                  contract.buyout_quote === 0
                    ? "No-buyout coach separation"
                    : "Funded coach separation",
                subject: coachName ?? "Head coach",
                title:
                  contract.buyout_quote === 0
                    ? "Fire the head coach with no buyout due?"
                    : "Settle the contract and fire the head coach?"
              });
            }}
            title={
              canSettleCoach
                ? contract?.buyout_quote === 0
                  ? "Review the no-buyout firing decision"
                  : "Review the firing decision"
                : "This coaching change needs current employment and finance authority."
            }
            type="button"
          >
            Fire head coach
          </button>
          {canSettleCoach ? null : (
            <small
              className="programs-atomic-authority-note"
              id="programs-fire-coach-authority"
            >
              {employmentAuthorization === undefined &&
              !canAdoptLegacyEmployment
                ? "This contract is missing the authenticated employment record required for an atomic coaching change."
                : !economyIsCurrent
                  ? "Reload current program and finance data before changing coach employment."
                  : !commandControls.institutionalConnected
                    ? "This save is not connected to the institutional decision service."
                    : !hasSettlementCash
                      ? "Institutional cash does not cover the full coaching obligation."
                      : "This coaching change is not available from the current save state."}
            </small>
          )}
        </section>
      ) : null}
    </div>
  );
}

function FacilityProjectGate({
  commandControls,
  createCommandId,
  project,
  view
}: {
  commandControls: ProgramsCommandControls;
  createCommandId: (prefix: string) => string;
  project: ReadableProject;
  view: ProgramsView;
}): React.JSX.Element | null {
  const nextStage = projectNextStage(project.stage);
  if (nextStage === undefined) return null;
  const earliestAdvanceDay = project.stageStartedDay + project.minimumStageDays;
  const ready = view.day >= earliestAdvanceDay;
  return (
    <li data-project-ready={ready}>
      <span>
        <strong>
          {facilityLabels[project.category] ?? titleCase(project.category)}
        </strong>
        <small>
          {titleCase(project.stage)} → {titleCase(nextStage)}
        </small>
      </span>
      <span>
        <strong>
          {ready
            ? `Ready to enter ${titleCase(nextStage)}`
            : `Day ${earliestAdvanceDay}`}
        </strong>
        <small>
          {ready
            ? `Eligible on current day ${view.day}`
            : `${earliestAdvanceDay - view.day} day${
                earliestAdvanceDay - view.day === 1 ? "" : "s"
              } until the ${titleCase(nextStage)} gate`}
        </small>
      </span>
      <button
        className="button button--secondary"
        disabled={
          !ready ||
          commandControls.busy ||
          !commandControls.connected("advance-facility-project")
        }
        onClick={() => {
          const actionId = createCommandId("programs-advance-facility");
          commandControls.stage({
            command: buildProgramsOperationsCommand({
              action: {
                action: "advance-facility-project",
                action_id: actionId,
                program_id: view.controlledProgram.id,
                project_id: project.id
              },
              view
            }),
            confirmLabel: `Enter ${titleCase(nextStage)}`,
            description: `${project.id} will leave ${titleCase(project.stage)} and enter ${titleCase(nextStage)} against the existing ${money(project.authorizationAmount)} authorization. No new project or quote is created.`,
            label: "Facility project advancement",
            subject: project.id,
            title: `Advance ${facilityLabels[project.category] ?? titleCase(project.category)}?`
          });
        }}
        type="button"
      >
        Advance project
      </button>
    </li>
  );
}

function parseDollarsToCents(value: string): number | undefined {
  if (!/^\d+$/.test(value.trim())) return undefined;
  const dollars = Number(value);
  const cents = dollars * 100;
  return Number.isSafeInteger(cents) && cents > 0 ? cents : undefined;
}

function FacilityCapitalControls({
  commandControls,
  createCommandId,
  economy,
  projects,
  view
}: {
  commandControls: ProgramsCommandControls;
  createCommandId: (prefix: string) => string;
  economy?: EconomyView | undefined;
  projects: ReadableProject[];
  view: ProgramsView;
}): React.JSX.Element | null {
  const facilities = Object.values(view.controlledProgram.facilities).toSorted(
    (left, right) => left.category.localeCompare(right.category)
  );
  const [category, setCategory] = useState<FacilityCategory | undefined>(
    facilities[0]?.category
  );
  const selected = facilities.find(
    (facility) => facility.category === category
  );
  const [resourceSource, setResourceSource] =
    useState<FacilityResourceSource>("institutional");
  const [amountDollars, setAmountDollars] = useState(() =>
    selected === undefined
      ? ""
      : String(
          Math.max(1, Math.ceil(selected.annual_operating_cost_quote / 100))
        )
  );
  const [minimumStageDays, setMinimumStageDays] = useState("7");
  if (facilities.length === 0) return null;

  const amount = parseDollarsToCents(amountDollars);
  const stageDays = Number(minimumStageDays);
  const sameAuthority =
    economy !== undefined &&
    economy.programId === view.controlledProgram.id &&
    economy.checkpointDigest === view.checkpointDigest;
  const available = economy?.cash[resourceSource] ?? 0;
  const activeProject = projects.some(
    (project) =>
      project.category === category &&
      project.stage !== "completed" &&
      project.stage !== "cancelled"
  );
  const canCommit =
    view.mode === "program" &&
    commandControls.institutionalConnected &&
    sameAuthority &&
    amount !== undefined &&
    amount <= available;
  const canStart =
    canCommit &&
    selected !== undefined &&
    selected.level < 10 &&
    !activeProject &&
    Number.isInteger(stageDays) &&
    stageDays > 0 &&
    stageDays <= 65_535;
  const canMaintain =
    canCommit && selected !== undefined && selected.condition < 1000;
  const cashAfterAuthorization =
    amount === undefined ? undefined : available - amount;
  const authorityMessage =
    view.mode !== "program"
      ? "Capital authorization is available only to Program-mode institutional control."
      : !commandControls.institutionalConnected || economy === undefined
        ? "Load current program and finance data before funding a facility."
        : !sameAuthority
          ? "Program and finance data are out of date. Reload before funding a facility."
          : amount === undefined
            ? "Enter a valid whole-dollar authorization before staging either decision."
            : amount > available
              ? `The ${resourceSource} cash ledger has ${money(available)} available.`
              : "Both authorities are current. Every approval will update Programs, Economy, and their checkpoint together.";

  function updateCategory(nextCategory: FacilityCategory): void {
    setCategory(nextCategory);
    const facility = facilities.find(
      (candidate) => candidate.category === nextCategory
    );
    if (facility !== undefined) {
      setAmountDollars(
        String(
          Math.max(1, Math.ceil(facility.annual_operating_cost_quote / 100))
        )
      );
    }
  }

  return (
    <section
      aria-labelledby="programs-capital-authorization-title"
      className="programs-capital-authorization"
      data-institutional-docket="facility-capital"
    >
      <header>
        <div>
          <span className="section-kicker">Capital request</span>
          <h4 id="programs-capital-authorization-title">
            Fund a facility decision
          </h4>
          <p>
            Review the facility, funding source, and remaining cash before
            approving the project.
          </p>
        </div>
        <span
          className="programs-authorization-stamp"
          data-authority-ready={sameAuthority && view.mode === "program"}
        >
          <small>Project review {view.checkpointSequence}</small>
          <strong>
            {sameAuthority && view.mode === "program"
              ? "Ready to fund"
              : "Funding unavailable"}
          </strong>
          <span>{titleCase(resourceSource)} funds</span>
        </span>
      </header>
      <div className="programs-capital-authorization__fields">
        <label>
          <span>Facility</span>
          <select
            disabled={commandControls.busy}
            onChange={(event) =>
              updateCategory(event.currentTarget.value as FacilityCategory)
            }
            value={category}
          >
            {facilities.map((facility) => (
              <option key={facility.category} value={facility.category}>
                {facilityLabels[facility.category] ??
                  titleCase(facility.category)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Cash source</span>
          <select
            disabled={commandControls.busy}
            onChange={(event) =>
              setResourceSource(
                event.currentTarget.value as FacilityResourceSource
              )
            }
            value={resourceSource}
          >
            <option value="institutional">Institutional</option>
            <option value="operating">Operating</option>
          </select>
        </label>
        <label>
          <span>Funding (whole dollars)</span>
          <input
            disabled={commandControls.busy}
            inputMode="numeric"
            min="1"
            onChange={(event) => setAmountDollars(event.currentTarget.value)}
            type="number"
            value={amountDollars}
          />
        </label>
        <label>
          <span>Minimum days per project stage</span>
          <input
            disabled={commandControls.busy}
            inputMode="numeric"
            min="1"
            onChange={(event) => setMinimumStageDays(event.currentTarget.value)}
            type="number"
            value={minimumStageDays}
          />
        </label>
      </div>
      <dl className="programs-capital-authorization__witness">
        <div>
          <dt>Facility record</dt>
          <dd>
            Level {selected?.level ?? "—"} · condition{" "}
            {selected?.condition ?? "—"}
          </dd>
        </div>
        <div>
          <dt>Funding</dt>
          <dd>{amount === undefined ? "Invalid" : money(amount)}</dd>
        </div>
        <div>
          <dt>Cash before</dt>
          <dd>{economy === undefined ? "Not loaded" : money(available)}</dd>
        </div>
        <div>
          <dt>Cash after</dt>
          <dd>
            {cashAfterAuthorization === undefined
              ? "Not available"
              : money(cashAfterAuthorization)}
          </dd>
        </div>
      </dl>
      <p
        className="programs-capital-authorization__note programs-authorization-note"
        data-authority-ready={canCommit}
      >
        {authorityMessage}
      </p>
      <div className="programs-capital-authorization__actions">
        <section data-decision-ready={canStart}>
          <div>
            <span className="section-kicker">Project funding</span>
            <strong>
              Level {selected?.level ?? "—"} →{" "}
              {selected === undefined ? "—" : selected.level + 1}
            </strong>
            <small>
              Opens in Planning · minimum {stageDays || "—"} days per stage
            </small>
          </div>
          <button
            className="button button--primary"
            disabled={!canStart || commandControls.busy}
            onClick={() => {
              if (
                selected === undefined ||
                economy === undefined ||
                amount === undefined
              )
                return;
              const requestId = createCommandId("institution-facility-project");
              const authorizationId = createCommandId("facility-capital-auth");
              const projectId = createCommandId("facility-project");
              commandControls.stage({
                command: buildInstitutionalOperationsCommand({
                  action: {
                    action: "start-funded-facility-project",
                    amount,
                    authorizationId,
                    category: selected.category,
                    minimumStageDays: stageDays,
                    programId: view.controlledProgram.id,
                    projectId,
                    resourceSource,
                    targetLevel: selected.level + 1,
                    validThroughDay: Math.min(65_535, view.day + 30)
                  },
                  economy,
                  requestId,
                  view
                }),
                confirmLabel: "Authorize and start",
                description: `${money(amount)} will leave ${titleCase(resourceSource)} cash and ${facilityLabels[selected.category] ?? titleCase(selected.category)} will enter planning for level ${selected.level + 1}.`,
                label: "Funded facility project",
                subject: projectId,
                title: `Fund the level ${selected.level + 1} project?`
              });
            }}
            type="button"
          >
            Fund level {selected === undefined ? "—" : selected.level + 1}{" "}
            project
          </button>
        </section>
        <section data-decision-ready={canMaintain}>
          <div>
            <span className="section-kicker">Maintenance work order</span>
            <strong>Condition {selected?.condition ?? "—"} / 1000</strong>
            <small>
              Maintenance restores condition according to the project plan
            </small>
          </div>
          <button
            className="button button--secondary"
            disabled={!canMaintain || commandControls.busy}
            onClick={() => {
              if (
                selected === undefined ||
                economy === undefined ||
                amount === undefined
              )
                return;
              const requestId = createCommandId(
                "institution-facility-maintenance"
              );
              const authorizationId = createCommandId(
                "facility-maintenance-auth"
              );
              const maintenanceId = createCommandId("facility-maintenance");
              commandControls.stage({
                command: buildInstitutionalOperationsCommand({
                  action: {
                    action: "maintain-funded-facility",
                    amount,
                    authorizationId,
                    category: selected.category,
                    maintenanceId,
                    programId: view.controlledProgram.id,
                    resourceSource,
                    validThroughDay: Math.min(65_535, view.day + 30)
                  },
                  economy,
                  requestId,
                  view
                }),
                confirmLabel: "Authorize maintenance",
                description: `${money(amount)} will leave ${titleCase(resourceSource)} cash and restore the condition of ${facilityLabels[selected.category] ?? titleCase(selected.category)}.`,
                label: "Funded facility maintenance",
                subject: maintenanceId,
                title: `Maintain ${facilityLabels[selected.category] ?? titleCase(selected.category)}?`
              });
            }}
            type="button"
          >
            Fund maintenance
          </button>
        </section>
      </div>
      {activeProject ? (
        <small>
          A non-terminal project already owns this facility's capital pipeline.
          Advance or complete it before starting another.
        </small>
      ) : null}
    </section>
  );
}

function FacilitiesOperations({
  commandControls,
  createCommandId,
  economy,
  onOpenFinance,
  view
}: {
  commandControls: ProgramsCommandControls;
  createCommandId: (prefix: string) => string;
  economy?: EconomyView | undefined;
  onOpenFinance?: (() => void) | undefined;
  view: ProgramsView;
}): React.JSX.Element {
  const facilities = Object.values(view.controlledProgram.facilities).toSorted(
    (left, right) => left.category.localeCompare(right.category)
  );
  const projects = readFacilityProjects(view.controlledProgram.projects);
  return (
    <div className="programs-section programs-facilities">
      <CapitalPlanningLoop
        activeArea="facilities"
        onOpenFacilities={() => undefined}
        onOpenFinance={() => onOpenFinance?.()}
        summary={programsCapitalPlanningSummary(view)}
      />
      <header className="programs-section-heading">
        <div>
          <span className="section-kicker">Institution infrastructure</span>
          <h3>Facilities &amp; capital plan</h3>
          <p>
            Compare current condition, annual cost, and the next investment
            before committing long-term program money.
          </p>
        </div>
        <span className="programs-section-count">
          <strong>{facilities.length}</strong>
          <small>facilities</small>
        </span>
      </header>

      <FacilityCapitalControls
        commandControls={commandControls}
        createCommandId={createCommandId}
        economy={economy}
        projects={projects.readable}
        view={view}
      />

      {projects.readable.some(
        (project) => projectNextStage(project.stage) !== undefined
      ) ? (
        <section
          aria-labelledby="programs-capital-gates-title"
          className="programs-capital-gates"
        >
          <header>
            <span className="section-kicker">Active project controls</span>
            <h4 id="programs-capital-gates-title">Capital stage gates</h4>
          </header>
          <ol>
            {projects.readable.map((project) => (
              <FacilityProjectGate
                commandControls={commandControls}
                createCommandId={createCommandId}
                key={project.id}
                project={project}
                view={view}
              />
            ))}
          </ol>
        </section>
      ) : null}

      {facilities.length === 0 ? (
        <RouteState
          kicker="Facilities"
          message="The controlled program has no facility inventory records."
          state="empty"
          title="No facilities published"
        />
      ) : (
        <ul className="programs-facility-grid">
          {facilities.map((facility) => (
            <li key={facility.category}>
              <span aria-hidden="true" className="programs-facility-icon">
                <NavigationIcon name="facilities" />
              </span>
              <span className="programs-facility-grid__title">
                <strong>
                  {facilityLabels[facility.category] ??
                    titleCase(facility.category)}
                </strong>
                <small>Level {facility.level} / 10</small>
              </span>
              <span className="programs-facility-grid__condition">
                <small>Condition</small>
                <ProgramsMeter
                  label={`${facility.category} condition`}
                  value={facility.condition}
                />
              </span>
              <span className="programs-facility-grid__cost">
                <small>Annual operating quote</small>
                <strong>{money(facility.annual_operating_cost_quote)}</strong>
              </span>
            </li>
          ))}
        </ul>
      )}

      <section
        aria-labelledby="programs-projects-title"
        className="programs-projects"
      >
        <header className="programs-section-heading">
          <div>
            <span className="section-kicker">Capital plan</span>
            <h3 id="programs-projects-title">Active projects</h3>
          </div>
          <strong>{projects.readable.length}</strong>
        </header>
        {projects.readable.length === 0 ? (
          <RouteState
            kicker="Facility projects"
            message={
              projects.unsupportedCount === 0
                ? "No capital projects are present in the controlled program record."
                : `${projects.unsupportedCount} project records could not be loaded safely.`
            }
            state={projects.unsupportedCount === 0 ? "empty" : "unavailable"}
            title={
              projects.unsupportedCount === 0
                ? "No active facility projects"
                : "Project details unavailable"
            }
          />
        ) : (
          <ol className="programs-project-grid">
            {projects.readable.map((project) => {
              const nextStage = projectNextStage(project.stage);
              const earliestAdvanceDay =
                project.stageStartedDay + project.minimumStageDays;
              return (
                <li key={project.id}>
                  <header>
                    <span>{titleCase(project.stage)}</span>
                    <strong>
                      {facilityLabels[project.category] ??
                        titleCase(project.category)}
                    </strong>
                  </header>
                  <dl>
                    <div>
                      <dt>Level plan</dt>
                      <dd>
                        {project.fromLevel} → {project.targetLevel}
                      </dd>
                    </div>
                    <div>
                      <dt>Stage started</dt>
                      <dd>Day {project.stageStartedDay}</dd>
                    </div>
                    <div>
                      <dt>Earliest gate</dt>
                      <dd>Day {earliestAdvanceDay}</dd>
                    </div>
                    <div>
                      <dt>Funding</dt>
                      <dd>{money(project.authorizationAmount)}</dd>
                    </div>
                  </dl>
                  <p>{project.authorizationPurpose}</p>
                  {nextStage === undefined ? (
                    <span className="programs-project-terminal">
                      {titleCase(project.stage)} · no legal project transition
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ol>
        )}
        {projects.unsupportedCount === 0 ? null : (
          <CommandStatus
            label="Some project records were withheld"
            message={`${projects.unsupportedCount} project records could not be loaded and were skipped.`}
            state="warning"
          />
        )}
      </section>
    </div>
  );
}

function BoosterRequestHistory({
  view
}: {
  view: ProgramsView;
}): React.JSX.Element {
  const requests = readBoosterRequests(view.controlledProgram.booster_requests);
  return (
    <section
      aria-labelledby="programs-booster-history-title"
      className="programs-booster-history"
    >
      <header className="programs-section-heading">
        <div>
          <h3 id="programs-booster-history-title">Booster requests</h3>
        </div>
        <strong>{requests.readable.length}</strong>
      </header>
      {requests.readable.length === 0 ? (
        <RouteState
          kicker="Booster requests"
          message={
            requests.unsupportedCount === 0
              ? "No booster requests are present in the controlled program record."
              : `${requests.unsupportedCount} request records use a shape this renderer cannot safely read.`
          }
          state={requests.unsupportedCount === 0 ? "empty" : "unavailable"}
          title={
            requests.unsupportedCount === 0
              ? "No requests submitted"
              : "Request details unavailable"
          }
        />
      ) : (
        <ol className="programs-booster-list">
          {requests.readable.map((request) => (
            <li key={request.id}>
              <header>
                <span
                  className={`programs-request-status programs-request-status--${request.status}`}
                >
                  {titleCase(request.status)}
                </span>
                <strong>{money(request.amount)}</strong>
              </header>
              <div>
                <strong>{titleCase(request.purpose)}</strong>
                <small>
                  Submitted day {request.submittedDay} · resolves day{" "}
                  {request.resolutionDay}
                </small>
              </div>
              <dl>
                <div>
                  <dt>Estimated range</dt>
                  <dd>
                    {(request.probabilityLow / 100).toFixed(1)}–
                    {(request.probabilityHigh / 100).toFixed(1)}%
                  </dd>
                </div>
                <div>
                  <dt>Promise</dt>
                  <dd>
                    {titleCase(request.expectationMetric)} ·{" "}
                    {request.expectationTarget}
                  </dd>
                </div>
                <div>
                  <dt>Authorized support</dt>
                  <dd>
                    {request.supportAmount === undefined
                      ? "Pending"
                      : money(request.supportAmount)}
                  </dd>
                </div>
              </dl>
              <p>{request.expectationExplanation}</p>
              {request.expectationOutcome === undefined ? null : (
                <aside>
                  <strong>
                    Season {request.expectationOutcome.season} ·{" "}
                    {request.expectationOutcome.met ? "Promise met" : "Not met"}
                  </strong>
                  <span>{request.expectationOutcome.explanation}</span>
                  <small>
                    Job security{" "}
                    {request.expectationOutcome.jobSecurityContribution >= 0
                      ? "+"
                      : ""}
                    {request.expectationOutcome.jobSecurityContribution} · donor
                    confidence{" "}
                    {request.expectationOutcome.donorConfidenceContribution >= 0
                      ? "+"
                      : ""}
                    {request.expectationOutcome.donorConfidenceContribution}
                  </small>
                </aside>
              )}
            </li>
          ))}
        </ol>
      )}
      {requests.unsupportedCount === 0 ? null : (
        <CommandStatus
          label="Some request records were withheld"
          message={`${requests.unsupportedCount} support requests could not be loaded and were skipped.`}
          state="warning"
        />
      )}
    </section>
  );
}

function parsePositiveInteger(value: string, label: string): number | string {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0
    ? parsed
    : `${label} must be a positive whole number.`;
}

function BoosterRequestForm({
  createCommandId,
  onSubmit,
  view
}: {
  createCommandId: (prefix: string) => string;
  onSubmit: (request: SubmitBoosterRequest) => Promise<ProgramsCommandResult>;
  view: ProgramsView;
}): React.JSX.Element {
  const [amountDollars, setAmountDollars] = useState("250000");
  const [purpose, setPurpose] = useState<BoosterPurpose>("facility-project");
  const [daysUntilResolution, setDaysUntilResolution] = useState("7");
  const [metric, setMetric] = useState<ExpectationMetric>("wins");
  const [target, setTarget] = useState("22");
  const [promiseWeight, setPromiseWeight] = useState("500");
  const [explanation, setExplanation] = useState("");
  const [checkpointAction, setCheckpointAction] =
    useState<CheckpointAction>("continue");
  const [command, setCommand] = useState<SubmitBoosterRequest>();
  const [validationMessage, setValidationMessage] = useState<string>();
  const [submission, setSubmission] = useState<BoosterSubmissionNoticeState>({
    kind: "idle"
  });
  const inFlight = useRef(false);

  function prepareReview(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const dollars = parsePositiveInteger(amountDollars, "Requested dollars");
    const resolutionOffset = parsePositiveInteger(
      daysUntilResolution,
      "Resolution timing"
    );
    const parsedTarget = parsePositiveInteger(target, "Expectation target");
    const parsedWeight = parsePositiveInteger(promiseWeight, "Promise weight");
    const trimmedExplanation = explanation.trim();
    if (typeof dollars === "string") {
      setValidationMessage(dollars);
      return;
    }
    if (typeof resolutionOffset === "string") {
      setValidationMessage(resolutionOffset);
      return;
    }
    if (typeof parsedTarget === "string") {
      setValidationMessage(parsedTarget);
      return;
    }
    if (typeof parsedWeight === "string") {
      setValidationMessage(parsedWeight);
      return;
    }
    if (parsedWeight > 1_000) {
      setValidationMessage("Promise weight cannot exceed 1000.");
      return;
    }
    if (trimmedExplanation.length === 0) {
      setValidationMessage(
        "Explain the commitment attached to this booster request."
      );
      return;
    }
    const requestedAmount = dollars * 100;
    const resolutionDay = view.day + resolutionOffset;
    if (!Number.isSafeInteger(requestedAmount) || resolutionDay > 65_535) {
      setValidationMessage(
        "The requested amount or decision day is outside the allowed range."
      );
      return;
    }
    setValidationMessage(undefined);
    setSubmission({ kind: "idle" });
    setCommand(
      buildBoosterSubmitRequest({
        boosterRequestId: createCommandId("booster"),
        draft: {
          checkpointAction,
          expectation: {
            explanation: trimmedExplanation,
            metric,
            promiseWeight: parsedWeight,
            target: parsedTarget
          },
          purpose,
          requestedAmount,
          resolutionDay
        },
        requestId: createCommandId("programs"),
        view
      })
    );
  }

  async function submitPreparedCommand(): Promise<void> {
    if (command === undefined || inFlight.current) return;
    inFlight.current = true;
    setSubmission({ kind: "saving" });
    try {
      const result = await onSubmit(command);
      setSubmission(
        result.status === "cancelled"
          ? { kind: "cancelled", requestId: result.requestId }
          : result.status === "applied"
            ? {
                idempotentReplay: result.idempotentReplay,
                kind: "applied",
                requestId: result.requestId
              }
            : {
                kind: "error",
                message:
                  "The submit callback returned a loaded view without applying the booster request."
              }
      );
    } catch (error) {
      setSubmission({
        kind: "error",
        message:
          error instanceof Error
            ? error.message
            : "The program action could not be completed."
      });
    } finally {
      inFlight.current = false;
    }
  }

  if (command !== undefined) {
    const completed =
      submission.kind === "applied" || submission.kind === "cancelled";
    return (
      <section
        aria-labelledby="programs-booster-review-title"
        className="programs-booster-form programs-booster-review"
      >
        <header>
          <span className="section-kicker">Review request</span>
          <h3 id="programs-booster-review-title">Booster support request</h3>
          <p>
            Review the request and its expectation before submitting. Funding is
            not guaranteed.
          </p>
        </header>
        <dl className="programs-review-ledger">
          <div>
            <dt>Requested support</dt>
            <dd>{money(command.requestedAmount)}</dd>
          </div>
          <div>
            <dt>Purpose</dt>
            <dd>{purposeLabels[command.purpose]}</dd>
          </div>
          <div>
            <dt>Resolution day</dt>
            <dd>{command.resolutionDay}</dd>
          </div>
          <div>
            <dt>Expectation</dt>
            <dd>
              {metricLabels[command.expectation.metric]} ·{" "}
              {command.expectation.target}
            </dd>
          </div>
          <div>
            <dt>Promise weight</dt>
            <dd>{command.expectation.promiseWeight} / 1000</dd>
          </div>
          <div>
            <dt>When reviewed</dt>
            <dd>{titleCase(command.checkpointAction)}</dd>
          </div>
        </dl>
        <blockquote>{command.expectation.explanation}</blockquote>
        <BoosterSubmissionNotice state={submission} />
        <footer>
          <button
            className="text-button"
            disabled={submission.kind === "saving"}
            onClick={() => {
              setCommand(undefined);
              setSubmission({ kind: "idle" });
            }}
            type="button"
          >
            {completed ? "Draft another request" : "Back to edit"}
          </button>
          {submission.kind === "applied" ? null : (
            <button
              className="button button--primary"
              disabled={submission.kind === "saving"}
              onClick={() => void submitPreparedCommand()}
              type="button"
            >
              {submission.kind === "saving"
                ? "Submitting request…"
                : submission.kind === "error"
                  ? "Retry decision"
                  : "Submit booster request"}
            </button>
          )}
        </footer>
      </section>
    );
  }

  return (
    <form className="programs-booster-form" onSubmit={prepareReview}>
      <header>
        <span className="section-kicker">Booster request</span>
        <h3>Draft a booster request</h3>
        <p>
          Submission records a request and its performance promise. It does not
          invent approval, funding, or the eventual expectation outcome.
        </p>
      </header>
      <div className="programs-form-grid">
        <label>
          <span>Requested dollars</span>
          <input
            inputMode="numeric"
            min="1"
            onChange={(event) => setAmountDollars(event.currentTarget.value)}
            required
            step="1"
            type="number"
            value={amountDollars}
          />
        </label>
        <label>
          <span>Purpose</span>
          <select
            onChange={(event) =>
              setPurpose(event.currentTarget.value as BoosterPurpose)
            }
            value={purpose}
          >
            {Object.entries(purposeLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Resolve in days</span>
          <input
            inputMode="numeric"
            min="1"
            onChange={(event) =>
              setDaysUntilResolution(event.currentTarget.value)
            }
            required
            step="1"
            type="number"
            value={daysUntilResolution}
          />
          <small>
            Current day {view.day}; draft resolution day{" "}
            {view.day + (Number(daysUntilResolution) || 0)}.
          </small>
        </label>
        <label>
          <span>Expectation metric</span>
          <select
            onChange={(event) =>
              setMetric(event.currentTarget.value as ExpectationMetric)
            }
            value={metric}
          >
            {Object.entries(metricLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Expectation target</span>
          <input
            inputMode="numeric"
            min="1"
            onChange={(event) => setTarget(event.currentTarget.value)}
            required
            step="1"
            type="number"
            value={target}
          />
        </label>
        <label>
          <span>Promise weight</span>
          <input
            inputMode="numeric"
            max="1000"
            min="1"
            onChange={(event) => setPromiseWeight(event.currentTarget.value)}
            required
            step="1"
            type="number"
            value={promiseWeight}
          />
          <small>1–1000 job-security and donor-accountability weight.</small>
        </label>
        <label className="programs-form-grid__explanation">
          <span>Commitment explanation</span>
          <textarea
            maxLength={500}
            onChange={(event) => setExplanation(event.currentTarget.value)}
            placeholder="State the exact performance promise attached to this request."
            required
            rows={3}
            value={explanation}
          />
        </label>
        <fieldset>
          <legend>Decision handling</legend>
          <label>
            <input
              checked={checkpointAction === "continue"}
              name="programs-checkpoint-action"
              onChange={() => setCheckpointAction("continue")}
              type="radio"
            />
            <span>
              <strong>Continue</strong>
              <small>Submit the request for the scheduled review.</small>
            </span>
          </label>
          <label>
            <input
              checked={checkpointAction === "cancel"}
              name="programs-checkpoint-action"
              onChange={() => setCheckpointAction("cancel")}
              type="radio"
            />
            <span>
              <strong>Cancel</strong>
              <small>Close the request without submitting it.</small>
            </span>
          </label>
        </fieldset>
      </div>
      {validationMessage === undefined ? null : (
        <CommandStatus
          label="Review the request"
          message={validationMessage}
          state="warning"
        />
      )}
      <footer>
        <span>Review before submitting</span>
        <button className="button button--primary" type="submit">
          Review request
        </button>
      </footer>
    </form>
  );
}

function BoosterOperations({
  createCommandId,
  onSubmitBoosterRequest,
  view
}: {
  createCommandId: (prefix: string) => string;
  onSubmitBoosterRequest?: ProgramsOperationsViewProps["onSubmitBoosterRequest"];
  view: ProgramsView;
}): React.JSX.Element {
  const reputation = view.controlledProgram.reputation;
  const prestigeLabel = formatPrestigeSummary(reputation.historical_prestige);
  const prestigeRating = prestigeScore(reputation.historical_prestige);
  const momentumLabel = prestigeMomentumLabel(reputation.momentum);
  const momentumSigned = formatSignedMomentum(reputation.momentum);
  return (
    <div className="programs-section programs-boosters">
      <header className="programs-section-heading">
        <div>
          <span className="section-kicker">
            Program prestige &amp; donor relationship
          </span>
          <h3>Booster desk</h3>
          <p>
            {prestigeRecruitingGuidance(
              reputation.historical_prestige,
              reputation.momentum
            )}
          </p>
        </div>
      </header>
      <dl className="programs-reputation-grid">
        <div>
          <dt>Program prestige</dt>
          <dd>
            <span>
              {prestigeLabel}{" "}
              <RatingBadge label="Prestige" value={prestigeRating} />
            </span>
          </dd>
        </div>
        <div>
          <dt>Donor confidence</dt>
          <dd>
            <RatingBar
              label="Donor confidence"
              value={prestigeScore(reputation.donor_confidence)}
            />
          </dd>
        </div>
        <div>
          <dt>Institutional reputation</dt>
          <dd>
            <RatingBar
              label="Institutional reputation"
              value={prestigeScore(reputation.institutional_reputation)}
            />
          </dd>
        </div>
        <div>
          <dt>Financial consequence</dt>
          <dd>
            <RatingBar
              label="Financial consequence"
              value={prestigeScore(reputation.financial_consequence_points)}
            />
          </dd>
        </div>
        <div>
          <dt>Momentum</dt>
          <dd>
            {momentumLabel} ({momentumSigned})
          </dd>
        </div>
      </dl>
      <BoosterRequestHistory view={view} />
      <section
        aria-labelledby="programs-external-quotes-title"
        className="programs-external-quotes"
      >
        <header className="programs-section-heading">
          <div>
            <span className="section-kicker">External authorization</span>
            <h3 id="programs-external-quotes-title">Active resource quotes</h3>
          </div>
          <strong>
            {view.controlledProgram.external_resource_quotes.length}
          </strong>
        </header>
        {view.controlledProgram.external_resource_quotes.length === 0 ? (
          <RouteState
            kicker="Resource quotes"
            message="No external resource authorization quotes are active."
            state="empty"
            title="No active quotes"
          />
        ) : (
          <ol className="programs-quote-list">
            {view.controlledProgram.external_resource_quotes.map((quote) => (
              <li key={quote.source_quote_id}>
                <strong>{money(quote.amount)}</strong>
                <span>{quote.purpose}</span>
                <small>Valid through day {quote.valid_through_day}</small>
              </li>
            ))}
          </ol>
        )}
      </section>
      <CommandStatus
        label="Booster request"
        message={
          onSubmitBoosterRequest === undefined
            ? "Request submission is not available."
            : "Submitting records this request for the current review period; it does not guarantee funding."
        }
        state={onSubmitBoosterRequest === undefined ? "warning" : "neutral"}
      />
      {onSubmitBoosterRequest === undefined ? (
        <RouteState
          kicker="Booster request"
          message="Booster requests are unavailable right now. Existing requests remain visible."
          state="unavailable"
          title="Request submission unavailable"
        />
      ) : (
        <BoosterRequestForm
          createCommandId={createCommandId}
          onSubmit={onSubmitBoosterRequest}
          view={view}
        />
      )}
    </div>
  );
}

export function ProgramsOperationsView({
  createCommandId = defaultCommandId,
  embedded = false,
  sectionOnly = false,
  economy,
  enabledProgramsActions = ["advance-facility-project"],
  initialSection = "staff",
  onInstitutionalAction,
  onOpenFinance,
  onProgramsAction,
  onReturnToOffseasonReview,
  onSubmitBoosterRequest,
  offseasonReviewSeason,
  program,
  programs,
  view
}: ProgramsOperationsViewProps): React.JSX.Element {
  const [section, setSection] = useState<ProgramsSection>(initialSection);
  const [pendingCommand, setPendingCommand] =
    useState<PendingProgramsCommand>();
  const [commandNotice, setCommandNotice] =
    useState<ProgramsOperationsCommandNotice>({ kind: "idle" });
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeTabIndex = sections.findIndex((tab) => tab.id === section);
  const programName = program?.displayName ?? "Controlled program";
  const commandBusy = commandNotice.kind === "saving";
  const commandControls: ProgramsCommandControls = {
    busy: commandBusy,
    connected: (action) =>
      onProgramsAction !== undefined && enabledProgramsActions.includes(action),
    institutionalConnected: onInstitutionalAction !== undefined,
    stage: setPendingCommand
  };

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number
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
    const nextIndex = programsTabNextIndex(
      event.key,
      currentIndex,
      sections.length
    );
    const next = sections[nextIndex];
    if (next !== undefined) {
      setSection(next.id);
      tabRefs.current[nextIndex]?.focus();
    }
  }

  async function applyPendingCommand(): Promise<void> {
    if (pendingCommand === undefined) return;
    const staged = pendingCommand;
    setCommandNotice({ kind: "saving", label: staged.label });
    try {
      const result = isInstitutionalCommand(staged.command)
        ? await onInstitutionalAction?.(staged.command)
        : await onProgramsAction?.(staged.command);
      if (result === undefined) {
        throw new Error("programs-command-boundary-unavailable");
      }
      if (result.requestId !== staged.command.requestId) {
        throw new Error("programs-request-mismatch");
      }
      setCommandNotice(
        result.status === "cancelled"
          ? { kind: "cancelled", label: staged.label }
          : {
              idempotentReplay: result.idempotentReplay,
              kind: "saved",
              label: staged.label
            }
      );
    } catch {
      setCommandNotice({
        kind: "error",
        message:
          "The program decision could not be saved. Reload the dynasty before trying again."
      });
    } finally {
      setPendingCommand(undefined);
    }
  }

  if (embedded) {
    return (
      <section
        aria-label="Embedded booster operations"
        className="programs-operations programs-operations--embedded"
      >
        <BoosterOperations
          createCommandId={createCommandId}
          onSubmitBoosterRequest={onSubmitBoosterRequest}
          view={view}
        />
      </section>
    );
  }

  return (
    <section
      aria-busy={commandBusy}
      aria-label={
        sectionOnly ? `${sections[activeTabIndex]!.label} workspace` : undefined
      }
      aria-labelledby={sectionOnly ? undefined : "programs-operations-title"}
      className="programs-operations"
      data-programs-command-state={commandNotice.kind}
    >
      {sectionOnly ? null : (
        <header className="programs-operations__hero">
          <div>
            <h2 id="programs-operations-title">{programName}</h2>
            <p>
              {formatPrestigeSummary(
                view.controlledProgram.reputation.historical_prestige
              )}{" "}
              ·{" "}
              <RatingBadge
                label="Prestige"
                value={prestigeScore(
                  view.controlledProgram.reputation.historical_prestige
                )}
              />{" "}
              ·{" "}
              {prestigeMomentumLabel(
                view.controlledProgram.reputation.momentum
              )}
            </p>
          </div>
          <ProgramIdentity
            program={program}
            programId={view.controlledProgram.id}
            region={view.controlledProgram.region}
          />
          <dl className="programs-operations__pulse">
            <div>
              <dt>Season</dt>
              <dd>{view.season}</dd>
            </div>
            <div>
              <dt>Day</dt>
              <dd>{view.day}</dd>
            </div>
            <div>
              <dt>Mode</dt>
              <dd>
                {view.mode === "coach-career" ? "Coach career" : "Program"}
              </dd>
            </div>
            <div>
              <dt>Open offers</dt>
              <dd>
                {
                  view.relevantJobOffers.filter((offer) =>
                    jobOfferIsOpen(offer, view.day)
                  ).length
                }
              </dd>
            </div>
          </dl>
        </header>
      )}

      {sectionOnly ? null : (
        <div
          aria-label="Program operations sections"
          className="programs-operations__tabs"
          role="tablist"
        >
          {sections.map((tab, index) => (
            <button
              aria-controls="programs-operations-panel"
              aria-selected={section === tab.id}
              id={`programs-operations-tab-${tab.id}`}
              key={tab.id}
              onClick={() => setSection(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              ref={(element) => {
                tabRefs.current[index] = element;
              }}
              role="tab"
              tabIndex={section === tab.id ? 0 : -1}
              type="button"
            >
              <NavigationIcon name={tab.icon} />
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
      )}

      <div
        aria-labelledby={`programs-operations-tab-${sections[activeTabIndex]!.id}`}
        className="programs-operations__panel"
        id="programs-operations-panel"
        role="tabpanel"
      >
        {section === "staff" ? (
          <StaffOperations
            commandControls={commandControls}
            createCommandId={createCommandId}
            economy={economy}
            offseasonReviewSeason={offseasonReviewSeason}
            onReturnToOffseasonReview={onReturnToOffseasonReview}
            program={program}
            programs={programs}
            view={view}
          />
        ) : section === "facilities" ? (
          <FacilitiesOperations
            commandControls={commandControls}
            createCommandId={createCommandId}
            economy={economy}
            onOpenFinance={onOpenFinance}
            view={view}
          />
        ) : (
          <BoosterOperations
            createCommandId={createCommandId}
            onSubmitBoosterRequest={onSubmitBoosterRequest}
            view={view}
          />
        )}
      </div>

      <ProgramsOperationsNotice state={commandNotice} />

      {pendingCommand === undefined ? null : (
        <CommandConfirmationDialog
          busy={commandBusy}
          cancelLabel="Keep current Programs state"
          confirmLabel={pendingCommand.confirmLabel}
          description={pendingCommand.description}
          onCancel={() => {
            setCommandNotice({
              kind: "cancelled",
              label: pendingCommand.label
            });
            setPendingCommand(undefined);
          }}
          onConfirm={() => void applyPendingCommand()}
          subject={pendingCommand.subject}
          title={pendingCommand.title}
        />
      )}
    </section>
  );
}
