import { usePhone } from "./phone-navigation.js";
import {
  CONTRACT_VERSION,
  type EconomyAdvanceMarketRequest,
  type EconomyAgreementMutationRequest,
  type EconomyCommandResult,
  type EconomyPayAgreementRequest,
  type EconomyQuoteBuyoutRequest,
  type EconomySignAgreementRequest,
  type EconomySignEndorsementRequest,
  type EconomyView,
  type ProgramRosterView,
  type RecruitingProspectView,
  type LoadRecruitingBoardRequest,
  type RecruitingCommandResult
} from "@cbb/contracts";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent
} from "react";

import {
  CommandConfirmationDialog,
  CommandStatus,
  RouteState,
  type CommandStatusState
} from "./command-state.js";
import { PlayerIdentity } from "./identity-system.js";
import { economyAgreementEligibility } from "./economy-eligibility.js";
export { economyAgreementEligibility } from "./economy-eligibility.js";
export type { EconomyAgreementEligibility } from "./economy-eligibility.js";
import { createRendererRequestId } from "./request-id.js";
import "./economy-view.css";

type EconomyStatus =
  "loading" | "empty" | "ready" | "busy" | "error" | "unavailable";

function requestId(scope: string): string {
  return createRendererRequestId("economy-ui", scope);
}

export class EconomyRequestCoordinator {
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
    return ticket === this.#sequence;
  }
}

function boundaryCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return undefined;
  }
  return typeof error.code === "string" ? error.code : undefined;
}

export function economyErrorMessage(error: unknown): string {
  switch (boundaryCode(error)) {
    case "conflict":
      return "Finances changed elsewhere. Reload before trying again.";
    case "duplicate-request":
      return "That financial action is already in progress.";
    case "future-schema":
      return "This financial save was created by a newer game version and cannot be changed here.";
    case "not-found":
      return "Program finances have not been set up for this dynasty.";
    case "timeout":
    case "utility-exited":
      return "Finances are temporarily unavailable. No balances changed; try again.";
    case "validation-failed":
      return "Finances were not changed because that action is no longer available.";
    default:
      return "That financial action could not be completed. No balances changed.";
  }
}

function money(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0
  }).format(cents / 100);
}

export async function findAgreementProspect(
  loadBoard: (
    request: LoadRecruitingBoardRequest
  ) => Promise<RecruitingCommandResult>,
  id: string
): Promise<RecruitingProspectView | undefined> {
  const result = await loadBoard({
    contractVersion: CONTRACT_VERSION,
    requestId: requestId("agreement-prospect"),
    query: { desk: "board", focus: id },
    limit: 1
  });
  return result.board?.prospects.find((prospect) => prospect.playerId === id);
}

function buyoutClauseLabel(agreement: EconomyAgreement): string {
  switch (agreement.buyout.clause) {
    case "none":
      return "No contractual buyout";
    case "fixed":
      return `${money(agreement.buyout.amount)} fixed buyout`;
    case "remaining-percent":
      return `${(agreement.buyout.basis_points / 100).toFixed(2)}% of remaining value`;
  }
}

function coachChangeClauseLabel(
  agreement: EconomyAgreement,
  namedCoach: EconomyNamedCoach | undefined
): string {
  const clause = agreement.coach_change_clause;
  if (clause.clause === "none") return "No coach-change protection";
  const coachName =
    namedCoach?.coachId === clause.coach_id
      ? namedCoach.displayName
      : "Named coach";
  return clause.clause === "eliminate-if-named-coach-leaves"
    ? `${coachName} departure eliminates buyout`
    : `${coachName} departure sets ${(clause.basis_points / 100).toFixed(2)}% buyout`;
}

function requireView(result: EconomyCommandResult): EconomyView {
  if (result.economy === undefined) {
    throw new Error("missing-economy-view");
  }
  return result.economy;
}

type EconomyAgreement = EconomyView["agreements"][number];
type EconomyBuyoutQuote = NonNullable<EconomyCommandResult["quote"]>;

interface EconomyMutationWitness {
  checkpointAction: "continue";
  contractVersion: typeof CONTRACT_VERSION;
  expectedCheckpointDigest: string;
  expectedDigest: string;
  expectedRevision: number;
  requestId: string;
}

export interface EconomyAgreementProposal {
  buyout:
    | { kind: "none" }
    | { basisPoints: number; kind: "remaining-percent" }
    | { amount: number; kind: "fixed" };
  collectiveAnnual: number;
  coachChange:
    | { kind: "none" }
    | { coachId: string; kind: "eliminate-if-named-coach-leaves" }
    | {
        basisPoints: number;
        coachId: string;
        kind: "set-percent-if-named-coach-leaves";
      };
  guaranteed: boolean;
  institutionalAnnual: number;
  playerId: string;
  purpose: EconomySignAgreementRequest["purpose"];
  termYears: number;
}

export interface EconomyNamedCoach {
  coachId: string;
  displayName: string;
}

export interface EconomyEndorsementProposal {
  annualValue: number;
  category: EconomySignEndorsementRequest["deal"]["category"];
  playerId: string;
  portability: EconomySignEndorsementRequest["deal"]["portability"];
  termYears: number;
}

export function economyMutationWitness(
  view: EconomyView,
  commandRequestId: string
): EconomyMutationWitness {
  return {
    checkpointAction: "continue",
    contractVersion: CONTRACT_VERSION,
    expectedCheckpointDigest: view.checkpointDigest,
    expectedDigest: view.digest,
    expectedRevision: view.revision,
    requestId: commandRequestId
  };
}

export function buildEconomyPayAgreementRequest(
  view: EconomyView,
  agreement: EconomyAgreement,
  commandRequestId: string
): EconomyPayAgreementRequest {
  const eligibility = economyAgreementEligibility(view, agreement);
  if (!eligibility.payable) {
    throw new Error(eligibility.paymentReason);
  }
  return {
    ...economyMutationWitness(view, commandRequestId),
    agreementId: agreement.id,
    yearIndex: eligibility.yearIndex
  };
}

export function buildEconomyBuyoutQuoteRequest(
  view: EconomyView,
  agreement: EconomyAgreement,
  commandRequestId: string
): EconomyQuoteBuyoutRequest {
  const eligibility = economyAgreementEligibility(view, agreement);
  if (!eligibility.quoteable) {
    throw new Error("Only active agreements can receive a buyout quote.");
  }
  const { checkpointAction: _checkpointAction, ...witness } =
    economyMutationWitness(view, commandRequestId);
  return {
    ...witness,
    agreementId: agreement.id,
    completedYears: eligibility.completedYears
  };
}

export function buildEconomyCutPlayerRequest(
  view: EconomyView,
  agreement: EconomyAgreement,
  commandRequestId: string
): EconomyAgreementMutationRequest {
  if (
    agreement.status !== "active" ||
    agreement.program_id !== view.programId
  ) {
    throw new Error("Only an active agreement can be released.");
  }
  return {
    ...economyMutationWitness(view, commandRequestId),
    agreementId: agreement.id
  };
}

export function buildEconomyAgreementProposalRequest(
  view: EconomyView,
  proposal: EconomyAgreementProposal,
  agreementId: string,
  commandRequestId: string,
  namedCoach?: EconomyNamedCoach | undefined
): EconomySignAgreementRequest {
  if (
    !Number.isInteger(proposal.termYears) ||
    proposal.termYears < 1 ||
    proposal.termYears > 8
  ) {
    throw new Error("Agreement term must be between 1 and 8 years.");
  }
  if (
    !Number.isSafeInteger(proposal.institutionalAnnual) ||
    !Number.isSafeInteger(proposal.collectiveAnnual) ||
    proposal.institutionalAnnual < 0 ||
    proposal.collectiveAnnual < 0 ||
    proposal.institutionalAnnual + proposal.collectiveAnnual <= 0
  ) {
    throw new Error("Enter a positive, whole-dollar annual obligation.");
  }
  if (
    proposal.coachChange.kind !== "none" &&
    (namedCoach?.coachId !== proposal.coachChange.coachId ||
      proposal.coachChange.coachId.length < 1 ||
      proposal.coachChange.coachId.length > 64)
  ) {
    throw new Error("Named-coach protection requires a valid coach identity.");
  }
  if (
    proposal.coachChange.kind === "set-percent-if-named-coach-leaves" &&
    (!Number.isInteger(proposal.coachChange.basisPoints) ||
      proposal.coachChange.basisPoints < 0 ||
      proposal.coachChange.basisPoints > 10_000)
  ) {
    throw new Error("Coach-change buyout must be from 0% to 100%.");
  }
  return {
    ...economyMutationWitness(view, commandRequestId),
    purpose: proposal.purpose,
    agreement: {
      agreementId,
      buyout: proposal.buyout,
      coachChangeClause: proposal.coachChange,
      collectiveAnnual: Array.from(
        { length: proposal.termYears },
        () => proposal.collectiveAnnual
      ),
      guaranteed: proposal.guaranteed,
      institutionalAnnual: Array.from(
        { length: proposal.termYears },
        () => proposal.institutionalAnnual
      ),
      playerId: proposal.playerId,
      programId: view.programId,
      startSeason: view.currentSeason
    }
  };
}

export function buildEconomyEndorsementProposalRequest(
  view: EconomyView,
  proposal: EconomyEndorsementProposal,
  dealId: string,
  commandRequestId: string
): EconomySignEndorsementRequest {
  if (
    !Number.isSafeInteger(proposal.annualValue) ||
    proposal.annualValue <= 0
  ) {
    throw new Error("Endorsement value must be a positive whole-dollar sum.");
  }
  if (
    !Number.isInteger(proposal.termYears) ||
    proposal.termYears < 1 ||
    proposal.termYears > 8
  ) {
    throw new Error("Endorsement term must be between 1 and 8 years.");
  }
  return {
    ...economyMutationWitness(view, commandRequestId),
    deal: {
      annualValue: proposal.annualValue,
      category: proposal.category,
      dealId,
      playerId: proposal.playerId,
      portability: proposal.portability,
      termYears: proposal.termYears
    },
    programId: view.programId
  };
}

export function buildEconomyAdvanceMarketRequest(
  view: EconomyView,
  commandRequestId: string
): EconomyAdvanceMarketRequest {
  const drivers = view.endorsementMarket.drivers;
  return {
    ...economyMutationWitness(view, commandRequestId),
    drivers: {
      exposure: drivers.exposure,
      fanEngagement: drivers.fan_engagement,
      marketingQuality: drivers.marketing_quality,
      recentSuccess: drivers.recent_success,
      reputation: drivers.reputation,
      starPower: drivers.star_power
    },
    programId: view.programId
  };
}

type PendingEconomyCommand =
  | {
      confirmLabel: string;
      description: string;
      kind: "advance-market";
      request: EconomyAdvanceMarketRequest;
      subject: string;
      title: string;
    }
  | {
      confirmLabel: string;
      description: string;
      kind: "pay-agreement";
      request: EconomyPayAgreementRequest;
      subject: string;
      title: string;
    }
  | {
      confirmLabel: string;
      description: string;
      kind: "cut-player";
      request: EconomyAgreementMutationRequest;
      subject: string;
      title: string;
    }
  | {
      confirmLabel: string;
      description: string;
      kind: "sign-agreement";
      request: EconomySignAgreementRequest;
      subject: string;
      title: string;
    }
  | {
      confirmLabel: string;
      description: string;
      kind: "sign-endorsement";
      request: EconomySignEndorsementRequest;
      subject: string;
      title: string;
    };

export type EconomyCommandNotice =
  | { kind: "idle"; message: string }
  | { kind: "pending"; label: string; message: string }
  | { kind: "saved"; label: string; message: string }
  | { kind: "conflict"; message: string }
  | { kind: "error"; message: string };

export function economyCommandNoticePresentation(
  notice: EconomyCommandNotice
): { label: string; state: CommandStatusState } {
  switch (notice.kind) {
    case "idle":
      return { label: "Finance update", state: "neutral" };
    case "pending":
      return { label: notice.label, state: "pending" };
    case "saved":
      return { label: notice.label, state: "saved" };
    case "conflict":
      return { label: "Finances changed", state: "warning" };
    case "error":
      return { label: "Finance action not completed", state: "error" };
  }
}

interface RevisionBoundBuyoutQuote {
  agreementId: string;
  digest: string;
  quote: EconomyBuyoutQuote;
  revision: number;
}

function playerName(
  player: ProgramRosterView["players"][number] | undefined,
  _fallback: string
): string {
  return player === undefined
    ? "Roster player unavailable"
    : `${player.firstName} ${player.lastName}`;
}

function dollarsToCents(value: string, label: string): number {
  const dollars = Number(value);
  const cents = dollars * 100;
  if (
    value.trim() === "" ||
    !Number.isFinite(dollars) ||
    dollars < 0 ||
    !Number.isSafeInteger(cents)
  ) {
    throw new Error(`${label} must be a non-negative dollar amount.`);
  }
  return cents;
}

function EconomyAgreementProposalForm({
  busy,
  namedCoach,
  onStage,
  roster,
  view
}: {
  busy: boolean;
  namedCoach?: EconomyNamedCoach | undefined;
  onStage: (command: PendingEconomyCommand) => void;
  roster?: ProgramRosterView | undefined;
  view: EconomyView;
}): React.JSX.Element {
  const unavailablePlayerIds = new Set(
    view.agreements
      .filter(
        (agreement) =>
          agreement.status === "active" || agreement.status === "offered"
      )
      .map((agreement) => agreement.player_id)
  );
  const eligiblePlayers =
    roster?.program.id === view.programId
      ? roster.players.filter((player) => !unavailablePlayerIds.has(player.id))
      : [];
  const [playerId, setPlayerId] = useState("");
  const [termYears, setTermYears] = useState("1");
  const [institutionalAnnual, setInstitutionalAnnual] = useState("100000");
  const [collectiveAnnual, setCollectiveAnnual] = useState("0");
  const [purpose, setPurpose] =
    useState<EconomySignAgreementRequest["purpose"]>("retention");
  const [guaranteed, setGuaranteed] = useState(true);
  const [buyoutKind, setBuyoutKind] =
    useState<EconomyAgreementProposal["buyout"]["kind"]>("none");
  const [buyoutValue, setBuyoutValue] = useState("0");
  const [coachChangeKind, setCoachChangeKind] =
    useState<EconomyAgreementProposal["coachChange"]["kind"]>("none");
  const [coachChangePercent, setCoachChangePercent] = useState("50");
  const [validationMessage, setValidationMessage] = useState<string>();

  function prepare(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    try {
      const selectedPlayer = eligiblePlayers.find(
        (player) => player.id === playerId
      );
      if (selectedPlayer === undefined) {
        throw new Error(
          "Choose a current roster player without an active or offered agreement."
        );
      }
      const years = Number(termYears);
      const institutional = dollarsToCents(
        institutionalAnnual,
        "Institutional annual value"
      );
      const collective = dollarsToCents(
        collectiveAnnual,
        "Collective annual value"
      );
      let buyout: EconomyAgreementProposal["buyout"];
      if (buyoutKind === "fixed") {
        buyout = {
          amount: dollarsToCents(buyoutValue, "Fixed buyout"),
          kind: "fixed"
        };
      } else if (buyoutKind === "remaining-percent") {
        const percentageValue = Number(buyoutValue);
        const basisPoints = Math.round(percentageValue * 100);
        if (
          buyoutValue.trim() === "" ||
          !Number.isFinite(percentageValue) ||
          percentageValue < 0 ||
          percentageValue > 100 ||
          !Number.isInteger(basisPoints)
        ) {
          throw new Error("Remaining-value buyout must be from 0% to 100%.");
        }
        buyout = { basisPoints, kind: "remaining-percent" };
      } else {
        buyout = { kind: "none" };
      }
      let coachChange: EconomyAgreementProposal["coachChange"];
      if (coachChangeKind === "none") {
        coachChange = { kind: "none" };
      } else {
        if (namedCoach === undefined) {
          throw new Error(
            "This agreement requires a current controlled coach."
          );
        }
        if (coachChangeKind === "eliminate-if-named-coach-leaves") {
          coachChange = {
            coachId: namedCoach.coachId,
            kind: coachChangeKind
          };
        } else {
          const percentageValue = Number(coachChangePercent);
          const basisPoints = Math.round(percentageValue * 100);
          if (
            coachChangePercent.trim() === "" ||
            !Number.isFinite(percentageValue) ||
            percentageValue < 0 ||
            percentageValue > 100 ||
            !Number.isInteger(basisPoints)
          ) {
            throw new Error("Coach-change buyout must be from 0% to 100%.");
          }
          coachChange = {
            basisPoints,
            coachId: namedCoach.coachId,
            kind: coachChangeKind
          };
        }
      }
      const agreementId = requestId("agreement");
      const request = buildEconomyAgreementProposalRequest(
        view,
        {
          buyout,
          coachChange,
          collectiveAnnual: collective,
          guaranteed,
          institutionalAnnual: institutional,
          playerId: selectedPlayer.id,
          purpose,
          termYears: years
        },
        agreementId,
        requestId("sign-agreement"),
        namedCoach
      );
      setValidationMessage(undefined);
      onStage({
        confirmLabel: "Sign proposed obligation",
        description: `${playerName(selectedPlayer, selectedPlayer.id)} will receive a ${years}-year proposed obligation worth ${money((institutional + collective) * years)} from the entered terms. ${coachChange.kind === "none" ? "No coach-change protection is included." : `${namedCoach?.displayName ?? "The named coach"} is the named coach-change trigger.`} The game will recheck the available balance before saving.`,
        kind: "sign-agreement",
        request,
        subject: playerName(selectedPlayer, selectedPlayer.id),
        title: "Commit this player obligation?"
      });
    } catch (error) {
      setValidationMessage(
        error instanceof Error
          ? error.message
          : "The proposed agreement terms are invalid."
      );
    }
  }

  return (
    <form className="economy-proposal" onSubmit={prepare}>
      <header>
        <span className="section-kicker">Proposed obligation</span>
        <h3>Sign a roster agreement</h3>
        <p>
          Enter the terms yourself. This does not represent an external offer or
          a generated negotiation.
        </p>
      </header>
      <div className="economy-proposal__fields">
        <label>
          <span>Current roster player</span>
          <select
            disabled={busy || eligiblePlayers.length === 0}
            onChange={(event) => setPlayerId(event.currentTarget.value)}
            required
            value={playerId}
          >
            <option value="">Choose player</option>
            {eligiblePlayers.map((player) => (
              <option key={player.id} value={player.id}>
                {playerName(player, player.id)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Purpose</span>
          <select
            disabled={busy}
            onChange={(event) =>
              setPurpose(
                event.currentTarget
                  .value as EconomySignAgreementRequest["purpose"]
              )
            }
            value={purpose}
          >
            <option value="acquisition">Acquisition</option>
            <option value="retention">Retention</option>
            <option value="existing-obligation">Existing obligation</option>
          </select>
        </label>
        <label>
          <span>Term years</span>
          <input
            disabled={busy}
            inputMode="numeric"
            max="8"
            min="1"
            onChange={(event) => setTermYears(event.currentTarget.value)}
            required
            type="number"
            value={termYears}
          />
        </label>
        <label>
          <span>Institutional annual dollars</span>
          <input
            disabled={busy}
            inputMode="numeric"
            min="0"
            onChange={(event) =>
              setInstitutionalAnnual(event.currentTarget.value)
            }
            required
            type="number"
            value={institutionalAnnual}
          />
        </label>
        <label>
          <span>Collective annual dollars</span>
          <input
            disabled={busy}
            inputMode="numeric"
            min="0"
            onChange={(event) => setCollectiveAnnual(event.currentTarget.value)}
            required
            type="number"
            value={collectiveAnnual}
          />
        </label>
        <label>
          <span>Buyout clause</span>
          <select
            disabled={busy}
            onChange={(event) =>
              setBuyoutKind(
                event.currentTarget
                  .value as EconomyAgreementProposal["buyout"]["kind"]
              )
            }
            value={buyoutKind}
          >
            <option value="none">No buyout</option>
            <option value="fixed">Fixed dollars</option>
            <option value="remaining-percent">Remaining value percent</option>
          </select>
        </label>
        {buyoutKind === "none" ? null : (
          <label>
            <span>
              {buyoutKind === "fixed"
                ? "Fixed buyout dollars"
                : "Remaining value percent"}
            </span>
            <input
              disabled={busy}
              inputMode="decimal"
              max={buyoutKind === "remaining-percent" ? "100" : undefined}
              min="0"
              onChange={(event) => setBuyoutValue(event.currentTarget.value)}
              required
              step={buyoutKind === "remaining-percent" ? "0.01" : "1"}
              type="number"
              value={buyoutValue}
            />
          </label>
        )}
        <label>
          <span>Coach-change protection</span>
          <select
            disabled={busy}
            onChange={(event) =>
              setCoachChangeKind(
                event.currentTarget
                  .value as EconomyAgreementProposal["coachChange"]["kind"]
              )
            }
            value={coachChangeKind}
          >
            <option value="none">No coach-change protection</option>
            <option
              disabled={namedCoach === undefined}
              value="eliminate-if-named-coach-leaves"
            >
              Eliminate buyout if named coach leaves
            </option>
            <option
              disabled={namedCoach === undefined}
              value="set-percent-if-named-coach-leaves"
            >
              Reduce buyout if named coach leaves
            </option>
          </select>
        </label>
        {coachChangeKind === "set-percent-if-named-coach-leaves" ? (
          <label>
            <span>Coach-change buyout percent</span>
            <input
              disabled={busy || namedCoach === undefined}
              inputMode="decimal"
              max="100"
              min="0"
              onChange={(event) =>
                setCoachChangePercent(event.currentTarget.value)
              }
              required
              step="0.01"
              type="number"
              value={coachChangePercent}
            />
          </label>
        ) : null}
        <label className="economy-proposal__check">
          <input
            checked={guaranteed}
            disabled={busy}
            onChange={(event) => setGuaranteed(event.currentTarget.checked)}
            type="checkbox"
          />
          <span>Guarantee entered annual terms</span>
        </label>
      </div>
      <p className="economy-proposal__availability">
        {namedCoach === undefined
          ? "No head coach record is available, so named-coach protection cannot be added."
          : `Named coach protection available · ${namedCoach.displayName}`}
      </p>
      {validationMessage === undefined ? null : (
        <p className="economy-proposal__error" role="alert">
          {validationMessage}
        </p>
      )}
      {eligiblePlayers.length === 0 ? (
        <p className="economy-proposal__blocked">
          No current roster player is eligible for a new proposal. Active and
          offered obligations are not duplicated here.
        </p>
      ) : null}
      <button
        className="button button--primary"
        disabled={busy || eligiblePlayers.length === 0}
        type="submit"
      >
        Review proposed obligation
      </button>
    </form>
  );
}

function EconomyEndorsementProposalForm({
  busy,
  onStage,
  roster,
  view
}: {
  busy: boolean;
  onStage: (command: PendingEconomyCommand) => void;
  roster?: ProgramRosterView | undefined;
  view: EconomyView;
}): React.JSX.Element {
  const eligiblePlayers =
    roster?.program.id === view.programId ? roster.players : [];
  const occupied = Object.values(view.endorsementMarket.signed_deals).reduce(
    (total, deal) => total + deal.annual_value,
    0
  );
  const available = Math.max(
    0,
    view.endorsementMarket.current_annual_potential - occupied
  );
  const [playerId, setPlayerId] = useState("");
  const [category, setCategory] =
    useState<EconomyEndorsementProposal["category"]>("local-advertising");
  const [annualValue, setAnnualValue] = useState("25000");
  const [termYears, setTermYears] = useState("1");
  const [portability, setPortability] = useState<
    EconomyEndorsementProposal["portability"]
  >("program-market-dependent");
  const [validationMessage, setValidationMessage] = useState<string>();

  function prepare(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    try {
      const selectedPlayer = eligiblePlayers.find(
        (player) => player.id === playerId
      );
      if (selectedPlayer === undefined) {
        throw new Error("Choose a player from the current program roster.");
      }
      const annualCents = dollarsToCents(
        annualValue,
        "Annual endorsement value"
      );
      if (annualCents <= 0 || annualCents > available) {
        throw new Error(
          `Annual value must be positive and no more than the published ${money(available)} unused opportunity.`
        );
      }
      const years = Number(termYears);
      const dealId = requestId("endorsement");
      const request = buildEconomyEndorsementProposalRequest(
        view,
        {
          annualValue: annualCents,
          category,
          playerId: selectedPlayer.id,
          portability,
          termYears: years
        },
        dealId,
        requestId("sign-endorsement")
      );
      setValidationMessage(undefined);
      onStage({
        confirmLabel: "Sign endorsement",
        description: `${playerName(selectedPlayer, selectedPlayer.id)} will sign the entered ${money(annualCents)} annual ${category.replaceAll("-", " ")} deal for ${years} year${years === 1 ? "" : "s"}. This uses no generated market offer.`,
        kind: "sign-endorsement",
        request,
        subject: playerName(selectedPlayer, selectedPlayer.id),
        title: "Commit this endorsement?"
      });
    } catch (error) {
      setValidationMessage(
        error instanceof Error
          ? error.message
          : "The proposed endorsement terms are invalid."
      );
    }
  }

  return (
    <form className="economy-proposal" onSubmit={prepare}>
      <header>
        <span className="section-kicker">Entered market deal</span>
        <h3>Sign an endorsement</h3>
        <p>
          Choose a roster player and enter terms inside the published unused
          market opportunity. No offer is synthesized.
        </p>
      </header>
      <div className="economy-proposal__fields">
        <label>
          <span>Current roster player</span>
          <select
            disabled={busy || eligiblePlayers.length === 0 || available === 0}
            onChange={(event) => setPlayerId(event.currentTarget.value)}
            required
            value={playerId}
          >
            <option value="">Choose player</option>
            {eligiblePlayers.map((player) => (
              <option key={player.id} value={player.id}>
                {playerName(player, player.id)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Category</span>
          <select
            disabled={busy}
            onChange={(event) =>
              setCategory(
                event.currentTarget
                  .value as EconomyEndorsementProposal["category"]
              )
            }
            value={category}
          >
            <option value="local-advertising">Local advertising</option>
            <option value="appearances">Appearances</option>
            <option value="social-content">Social content</option>
            <option value="camps">Camps</option>
            <option value="regional-partnership">Regional partnership</option>
            <option value="national-sponsorship">National sponsorship</option>
          </select>
        </label>
        <label>
          <span>Annual dollars</span>
          <input
            disabled={busy || available === 0}
            inputMode="numeric"
            max={Math.floor(available / 100)}
            min="1"
            onChange={(event) => setAnnualValue(event.currentTarget.value)}
            required
            type="number"
            value={annualValue}
          />
        </label>
        <label>
          <span>Term years</span>
          <input
            disabled={busy}
            inputMode="numeric"
            max="8"
            min="1"
            onChange={(event) => setTermYears(event.currentTarget.value)}
            required
            type="number"
            value={termYears}
          />
        </label>
        <label>
          <span>Portability</span>
          <select
            disabled={busy}
            onChange={(event) =>
              setPortability(
                event.currentTarget
                  .value as EconomyEndorsementProposal["portability"]
              )
            }
            value={portability}
          >
            <option value="program-market-dependent">
              Program market dependent
            </option>
            <option value="portable-national">Portable national</option>
          </select>
        </label>
      </div>
      <p className="economy-proposal__availability">
        Published unused annual opportunity <strong>{money(available)}</strong>
      </p>
      {validationMessage === undefined ? null : (
        <p className="economy-proposal__error" role="alert">
          {validationMessage}
        </p>
      )}
      <button
        className="button button--primary"
        disabled={busy || eligiblePlayers.length === 0 || available === 0}
        type="submit"
      >
        Review endorsement terms
      </button>
    </form>
  );
}

export function EconomyViewRoute({
  initialView,
  namedCoach,
  onOpenSchedule,
  onOpenProspect,
  onOpenStaff,
  onOpenTransfers,
  programId,
  roster
}: {
  initialView?: EconomyView | undefined;
  namedCoach?: EconomyNamedCoach | undefined;
  onOpenSchedule?: (() => void) | undefined;
  onOpenProspect?: ((id: string) => void) | undefined;
  onOpenStaff?: (() => void) | undefined;
  onOpenTransfers?: (() => void) | undefined;
  programId: string | undefined;
  roster?: ProgramRosterView | undefined;
}): React.JSX.Element {
  const phone = usePhone();
  const [status, setStatus] = useState<EconomyStatus>(
    initialView === undefined ? "loading" : "ready"
  );
  const [view, setView] = useState<EconomyView | undefined>(initialView);
  const [message, setMessage] = useState(
    initialView === undefined
      ? "Loading program finances…"
      : "Program finances loaded."
  );
  const [pendingCommand, setPendingCommand] = useState<PendingEconomyCommand>();
  const [commandNotice, setCommandNotice] = useState<EconomyCommandNotice>({
    kind: "idle",
    message: "Choose an obligation or market action to review."
  });
  const [buyoutQuote, setBuyoutQuote] = useState<RevisionBoundBuyoutQuote>();
  const paymentButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const requestCoordinatorRef = useRef(new EconomyRequestCoordinator());
  const rosterPlayers = useMemo(
    () =>
      new Map(
        (roster?.players ?? []).map((player) => [player.id, player] as const)
      ),
    [roster]
  );

  const [prospectsById, setProspectsById] = useState<
    Map<string, RecruitingProspectView>
  >(new Map());
  useEffect(() => {
    let cancelled = false;
    setProspectsById(new Map());
    const api = window.cbb;
    const ids = [
      ...new Set(
        (view?.agreements ?? [])
          .map((agreement) => agreement.player_id)
          .filter((id) => !rosterPlayers.has(id))
      )
    ];
    if (!api || ids.length === 0) return;
    // Focus resolves an exact prospect even when that player is far beyond the
    // first page or is no longer on the target list.
    void Promise.all(
      ids.map(async (id) => {
        try {
          return await findAgreementProspect(api.loadRecruitingBoard, id);
        } catch {
          return undefined;
        }
      })
    ).then((prospects) => {
      if (!cancelled)
        setProspectsById(
          new Map(
            prospects
              .filter((p): p is RecruitingProspectView => p !== undefined)
              .map((p) => [p.playerId, p])
          )
        );
    });
    return () => {
      cancelled = true;
    };
  }, [programId, rosterPlayers, view?.agreements]);

  const load = useCallback(async (): Promise<void> => {
    const ticket = requestCoordinatorRef.current.begin();
    const api = window.cbb;
    if (api === undefined || programId === undefined) {
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      setView(undefined);
      setStatus("unavailable");
      setMessage(
        api === undefined
          ? "Financial tools are unavailable in this preview."
          : "Load a dynasty program before opening its finances."
      );
      return;
    }
    setView(undefined);
    setBuyoutQuote(undefined);
    setPendingCommand(undefined);
    setStatus("loading");
    setMessage("Loading program finances…");
    try {
      const loaded = await api.loadEconomy({
        contractVersion: CONTRACT_VERSION,
        requestId: requestId("load")
      });
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      const loadedView = requireView(loaded);
      if (loadedView.programId !== programId) {
        setStatus("error");
        setMessage(
          "The loaded financial ledger belongs to a different program. No data was changed."
        );
        return;
      }
      setView(loadedView);
      setStatus("ready");
      setMessage("Program finances loaded.");
      setCommandNotice({
        kind: "idle",
        message: "Program finances reloaded and ready."
      });
    } catch (error) {
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      setView(undefined);
      setStatus(boundaryCode(error) === "not-found" ? "empty" : "error");
      setMessage(
        boundaryCode(error) === "not-found"
          ? "This dynasty has no financial ledger yet. Set it up to create protected accounts and a transaction history."
          : economyErrorMessage(error)
      );
    }
  }, [programId]);

  useEffect(() => {
    void load();
    return () => requestCoordinatorRef.current.invalidate();
  }, [load]);

  useEffect(() => {
    setBuyoutQuote((current) =>
      current !== undefined &&
      current.revision === view?.revision &&
      current.digest === view.digest
        ? current
        : undefined
    );
  }, [view?.digest, view?.revision]);

  async function initialize(): Promise<void> {
    const api = window.cbb;
    if (api === undefined || programId === undefined) {
      setStatus("unavailable");
      setMessage(
        "Load a dynasty and active program before setting up program finances."
      );
      return;
    }
    const ticket = requestCoordinatorRef.current.beginMutation();
    if (ticket === undefined) {
      setMessage(
        "Finish the current financial action before starting another."
      );
      return;
    }
    setStatus("busy");
    setMessage("Creating protected accounts and the financial ledger…");
    try {
      let recruiting;
      try {
        recruiting = await api.loadRecruitingBoard({
          contractVersion: CONTRACT_VERSION,
          requestId: requestId("recruiting-load")
        });
      } catch (error) {
        if (boundaryCode(error) !== "not-found") throw error;
        try {
          recruiting = await api.initializeRecruiting({
            contractVersion: CONTRACT_VERSION,
            requestId: requestId("recruiting-init"),
            programId,
            checkpointAction: "continue"
          });
        } catch (initializeError) {
          if (boundaryCode(initializeError) !== "conflict") {
            throw initializeError;
          }
          recruiting = await api.loadRecruitingBoard({
            contractVersion: CONTRACT_VERSION,
            requestId: requestId("recruiting-race-load")
          });
        }
      }
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      if (
        recruiting.board === undefined ||
        recruiting.board.program.id !== programId
      ) {
        setStatus("error");
        setMessage(
          "Program finances could not find the current recruiting period. No financial data changed."
        );
        return;
      }
      let initialized;
      let initializedByAnotherOperation = false;
      try {
        initialized = await api.initializeEconomy({
          contractVersion: CONTRACT_VERSION,
          requestId: requestId("initialize"),
          programId,
          expectedCheckpointDigest: recruiting.board.checkpointDigest,
          checkpointAction: "continue"
        });
      } catch (initializeError) {
        if (boundaryCode(initializeError) !== "conflict") {
          throw initializeError;
        }
        initialized = await api.loadEconomy({
          contractVersion: CONTRACT_VERSION,
          requestId: requestId("initialize-race-load")
        });
        initializedByAnotherOperation = true;
      }
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      const initializedView = requireView(initialized);
      if (initializedView.programId !== programId) {
        setStatus("error");
        setMessage(
          "The initialized financial ledger belongs to a different program. No further action was taken."
        );
        return;
      }
      setView(initializedView);
      setStatus("ready");
      setMessage(
        initializedByAnotherOperation
          ? "Program finances were set up by another operation and reloaded safely."
          : initialized.idempotentReplay
            ? "The original initialization result was replayed without another ledger change."
            : "Program finances are ready."
      );
    } catch (error) {
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      setStatus("error");
      setMessage(economyErrorMessage(error));
    } finally {
      requestCoordinatorRef.current.finishMutation(ticket);
    }
  }

  function stageMarketAdvance(): void {
    if (view === undefined) return;
    setPendingCommand({
      confirmLabel: "Update market",
      description:
        "Update annual endorsement opportunities using the six market factors shown here. This does not create a player deal.",
      kind: "advance-market",
      request: buildEconomyAdvanceMarketRequest(
        view,
        requestId("advance-market")
      ),
      subject: "Endorsement market",
      title: "Advance the endorsement market?"
    });
  }

  async function inspectBuyout(agreement: EconomyAgreement): Promise<void> {
    const api = window.cbb;
    if (api === undefined || view === undefined) return;
    const ticket = requestCoordinatorRef.current.beginMutation();
    if (ticket === undefined) {
      setMessage(
        "Finish the current financial action before starting another."
      );
      return;
    }
    setStatus("busy");
    setMessage("Preparing the current buyout quote…");
    setCommandNotice({
      kind: "pending",
      label: "Buyout inspection",
      message: "Preparing the current buyout quote."
    });
    try {
      const result = await api.quoteEconomyBuyout(
        buildEconomyBuyoutQuoteRequest(
          view,
          agreement,
          requestId("quote-buyout")
        )
      );
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      const updatedView = requireView(result);
      if (updatedView.programId !== programId || result.quote === undefined) {
        setStatus("error");
        setMessage(
          "The buyout quote did not match the current program. Nothing changed."
        );
        setCommandNotice({
          kind: "error",
          message:
            "Buyout inspection failed without changing the displayed obligation."
        });
        return;
      }
      setView(updatedView);
      setBuyoutQuote({
        agreementId: agreement.id,
        digest: updatedView.digest,
        quote: result.quote,
        revision: updatedView.revision
      });
      setStatus("ready");
      setMessage("Native buyout quote loaded.");
      setCommandNotice({
        kind: "saved",
        label: "Buyout quote ready",
        message: "The current buyout and release cost are ready to review."
      });
    } catch (error) {
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      setStatus("error");
      setMessage(economyErrorMessage(error));
      setCommandNotice(
        boundaryCode(error) === "conflict"
          ? { kind: "conflict", message: economyErrorMessage(error) }
          : { kind: "error", message: economyErrorMessage(error) }
      );
    } finally {
      requestCoordinatorRef.current.finishMutation(ticket);
    }
  }

  async function applyPendingCommand(): Promise<void> {
    const api = window.cbb;
    const staged = pendingCommand;
    if (api === undefined || view === undefined || staged === undefined) return;
    const ticket = requestCoordinatorRef.current.beginMutation();
    if (ticket === undefined) {
      setMessage(
        "Finish the current financial action before starting another."
      );
      return;
    }
    setStatus("busy");
    setCommandNotice({
      kind: "pending",
      label: staged.title,
      message: "Saving this financial decision."
    });
    try {
      const result =
        staged.kind === "advance-market"
          ? await api.advanceEconomyMarket(staged.request)
          : staged.kind === "pay-agreement"
            ? await api.payEconomyAgreement(staged.request)
            : staged.kind === "cut-player"
              ? await api.cutEconomyPlayer(staged.request)
              : staged.kind === "sign-agreement"
                ? await api.signEconomyAgreement(staged.request)
                : await api.signEconomyEndorsement(staged.request);
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      if (result.requestId !== staged.request.requestId) {
        throw new Error("economy-request-mismatch");
      }
      if (result.status === "cancelled") {
        setStatus("ready");
        setMessage("Financial action cancelled. No balances changed.");
        setCommandNotice({
          kind: "idle",
          message: "No financial change was committed."
        });
        setPendingCommand(undefined);
        return;
      }
      const updatedView = requireView(result);
      if (updatedView.programId !== programId) {
        throw new Error("economy-program-mismatch");
      }
      setView(updatedView);
      setBuyoutQuote(undefined);
      setStatus("ready");
      setMessage(
        result.idempotentReplay
          ? "This financial decision was already saved. No duplicate charge was made."
          : "Financial decision saved."
      );
      setCommandNotice({
        kind: "saved",
        label: staged.title,
        message: result.idempotentReplay
          ? "This decision was already saved, so no duplicate charge was posted."
          : "The ledger now reflects this decision."
      });
      setPendingCommand(undefined);
    } catch (error) {
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      const isConflict = boundaryCode(error) === "conflict";
      setStatus("error");
      setMessage(economyErrorMessage(error));
      setCommandNotice(
        isConflict
          ? { kind: "conflict", message: economyErrorMessage(error) }
          : { kind: "error", message: economyErrorMessage(error) }
      );
      if (isConflict) {
        setPendingCommand(undefined);
        setBuyoutQuote(undefined);
      }
    } finally {
      requestCoordinatorRef.current.finishMutation(ticket);
    }
  }

  const activeView = view?.programId === programId ? view : undefined;

  if ((status === "loading" || status === "busy") && activeView === undefined) {
    return (
      <RouteState
        kicker="Program finance"
        message={message}
        state="loading"
        title="Loading accounts and obligations"
      />
    );
  }

  if (activeView === undefined) {
    const canInitialize =
      status === "empty" && window.cbb !== undefined && programId !== undefined;
    const canRetry = window.cbb !== undefined && programId !== undefined;
    return (
      <RouteState
        actions={
          <button
            className={`button ${canInitialize ? "button--primary" : "button--secondary"}`}
            disabled={!canInitialize && !canRetry}
            onClick={() => void (canInitialize ? initialize() : load())}
            type="button"
          >
            {canInitialize
              ? phone
                ? "Set up finances"
                : "Initialize program finances"
              : canRetry
                ? "Retry load"
                : "Dynasty required"}
          </button>
        }
        kicker="Program finance"
        message={
          phone && canInitialize
            ? "Set up your budget to track player agreements and payments."
            : message
        }
        state={
          status === "empty"
            ? "empty"
            : status === "error"
              ? "error"
              : "unavailable"
        }
        title={
          status === "empty"
            ? phone
              ? "Player accounts"
              : "Initialize protected accounts"
            : "Accounts unavailable"
        }
      />
    );
  }

  const budget = activeView.budgets.find(
    (candidate) => candidate.season === activeView.currentSeason
  );
  const occupiedEndorsement = Object.values(
    activeView.endorsementMarket.signed_deals
  ).reduce((total, deal) => total + deal.annual_value, 0);
  const unusedEndorsement = Math.max(
    0,
    activeView.endorsementMarket.current_annual_potential - occupiedEndorsement
  );
  const commandLocked = status === "busy" || commandNotice.kind === "conflict";
  const dueAgreements = activeView.agreements
    .map((agreement) => ({
      agreement,
      eligibility: economyAgreementEligibility(activeView, agreement)
    }))
    .filter(({ eligibility }) => eligibility.payable);
  const dueTotal = dueAgreements.reduce(
    (total, { eligibility }) => total + eligibility.paymentAmount,
    0
  );
  const noticePresentation = economyCommandNoticePresentation(commandNotice);
  const driverLabels = [
    ["Fan engagement", activeView.endorsementMarket.drivers.fan_engagement],
    ["Exposure", activeView.endorsementMarket.drivers.exposure],
    ["Recent success", activeView.endorsementMarket.drivers.recent_success],
    [
      "Marketing quality",
      activeView.endorsementMarket.drivers.marketing_quality
    ],
    ["Reputation", activeView.endorsementMarket.drivers.reputation],
    ["Star power", activeView.endorsementMarket.drivers.star_power]
  ] as const;
  return (
    <div
      aria-busy={status === "busy" || status === "loading"}
      className="economy-workbench"
      data-economy-command-state={commandNotice.kind}
    >
      <section
        className="economy-authority-rail"
        aria-label="Upcoming payments"
      >
        <div className="economy-due-summary">
          <span>
            <strong>
              {dueAgreements.length
                ? `${dueAgreements.length} due now`
                : "No payments due"}
            </strong>
            {dueAgreements.length > 0 && (
              <small>{money(dueTotal)} scheduled</small>
            )}
          </span>
          {dueAgreements.length > 0 && (
            <button
              className="text-button"
              disabled={commandLocked}
              onClick={() => {
                const next = dueAgreements[0];
                if (next === undefined) return;
                paymentButtonRefs.current
                  .get(next.agreement.id)
                  ?.scrollIntoView({ behavior: "smooth", block: "center" });
                paymentButtonRefs.current
                  .get(next.agreement.id)
                  ?.focus({ preventScroll: true });
              }}
              type="button"
            >
              Review next payment
            </button>
          )}
        </div>
        <button
          className="text-button"
          disabled={status === "busy"}
          onClick={() => void load()}
          type="button"
        >
          Reload finances
        </button>
      </section>

      <header className="economy-workbench__hero">
        <h2 className="sr-only">{activeView.currentSeason} program finance</h2>
        <dl>
          <div>
            <dt>Institutional cash</dt>
            <dd>{money(activeView.cash.institutional)}</dd>
          </div>
          <div>
            <dt>Collective cash</dt>
            <dd>{money(activeView.cash.collective)}</dd>
          </div>
          <div>
            <dt>Guaranteed liability</dt>
            <dd>
              {money(
                activeView.liabilities.institutional +
                  activeView.liabilities.collective
              )}
            </dd>
          </div>
          <div>
            <dt>Approved budget</dt>
            <dd>
              {budget === undefined
                ? "Not published"
                : money(
                    budget.institutional_allocation +
                      budget.collective_allocation
                  )}
            </dd>
          </div>
        </dl>
      </header>

      {commandNotice.kind !== "idle" && (
        <CommandStatus
          className="economy-command-status"
          label={noticePresentation.label}
          message={commandNotice.message}
          state={noticePresentation.state}
        />
      )}

      <section
        aria-labelledby="economy-agreements-title"
        className="economy-ledger-section"
      >
        <header className="economy-section-heading">
          <div>
            <h3 id="economy-agreements-title">Player obligations</h3>
          </div>
        </header>
        {activeView.agreements.length === 0 ? (
          <RouteState
            kicker="Player obligations"
            message="No player obligations have been signed for this program."
            state="empty"
            title="No obligations recorded"
          />
        ) : (
          <ol className="economy-obligation-list">
            {activeView.agreements.map((agreement) => {
              const player = rosterPlayers.get(agreement.player_id);
              const prospect = prospectsById.get(agreement.player_id);
              const displayName = player
                ? playerName(player, agreement.player_id)
                : prospect
                  ? `${prospect.firstName} ${prospect.lastName}`
                  : playerName(undefined, agreement.player_id);
              const eligibility = economyAgreementEligibility(
                activeView,
                agreement
              );
              const matchingQuote =
                buyoutQuote?.agreementId === agreement.id &&
                buyoutQuote.revision === activeView.revision &&
                buyoutQuote.digest === activeView.digest
                  ? buyoutQuote.quote
                  : undefined;
              const classYear =
                player === undefined
                  ? undefined
                  : `${player.classYear.slice(0, 1).toUpperCase()}${player.classYear.slice(1)}`;
              const position =
                player === undefined
                  ? undefined
                  : {
                      pointGuard: "PG",
                      shootingGuard: "SG",
                      smallForward: "SF",
                      powerForward: "PF",
                      center: "C"
                    }[player.primaryPosition];
              const totalGuarantee =
                agreement.terms.institutional_annual.reduce(
                  (total, amount) => total + amount,
                  0
                ) +
                agreement.terms.collective_annual.reduce(
                  (total, amount) => total + amount,
                  0
                );
              return (
                <li data-agreement-status={agreement.status} key={agreement.id}>
                  <header>
                    <PlayerIdentity
                      badge={player?.jerseyNumber}
                      className="economy-player-identity"
                      classYear={classYear}
                      colors={
                        roster === undefined
                          ? undefined
                          : {
                              primary: roster.program.primaryColor,
                              secondary: roster.program.secondaryColor
                            }
                      }
                      identityKey={agreement.player_id}
                      name={displayName}
                      overall={player?.overall}
                      position={position}
                      status={
                        agreement.status.charAt(0).toUpperCase() +
                        agreement.status.slice(1)
                      }
                      variant="row"
                    />
                    {prospect && onOpenProspect && (
                      <button
                        type="button"
                        onClick={() => onOpenProspect(prospect.playerId)}
                      >
                        Open prospect dossier
                      </button>
                    )}
                  </header>
                  <dl>
                    <div>
                      <dt>Term</dt>
                      <dd>
                        {agreement.terms.institutional_annual.length} year
                        {agreement.terms.institutional_annual.length === 1
                          ? ""
                          : "s"}{" "}
                        · {agreement.start_season}
                      </dd>
                    </div>
                    <div>
                      <dt>
                        {agreement.status === "offered"
                          ? "Reserved offer"
                          : "Entered obligation"}
                      </dt>
                      <dd>{money(totalGuarantee)}</dd>
                    </div>
                    {agreement.status !== "offered" && (
                      <div>
                        <dt>Paid years</dt>
                        <dd>
                          {agreement.paid_year_indices.length} /{" "}
                          {agreement.terms.institutional_annual.length}
                        </dd>
                      </div>
                    )}
                    <div>
                      <dt>Buyout</dt>
                      <dd>
                        {buyoutClauseLabel(agreement)}
                        <small>
                          {coachChangeClauseLabel(agreement, namedCoach)}
                        </small>
                      </dd>
                    </div>
                  </dl>
                  {agreement.status !== "offered" && (
                    <div className="economy-obligation-actions">
                      <span>
                        <strong>
                          {eligibility.payable
                            ? `${money(eligibility.paymentAmount)} due`
                            : "No payment due"}
                        </strong>
                        <small>{eligibility.paymentReason}</small>
                      </span>
                      <button
                        className="button button--primary"
                        disabled={!eligibility.payable || commandLocked}
                        onClick={() => {
                          const request = buildEconomyPayAgreementRequest(
                            activeView,
                            agreement,
                            requestId("pay-agreement")
                          );
                          setPendingCommand({
                            confirmLabel: "Post scheduled payment",
                            description: `Pay ${money(eligibility.paymentAmount)} for agreement year ${eligibility.yearIndex + 1} from the institutional and collective accounts.`,
                            kind: "pay-agreement",
                            request,
                            subject: displayName,
                            title: "Pay this scheduled obligation?"
                          });
                        }}
                        ref={(element) => {
                          if (element === null) {
                            paymentButtonRefs.current.delete(agreement.id);
                          } else {
                            paymentButtonRefs.current.set(
                              agreement.id,
                              element
                            );
                          }
                        }}
                        type="button"
                      >
                        Pay current year
                      </button>
                      <button
                        className="button button--secondary"
                        disabled={!eligibility.quoteable || commandLocked}
                        onClick={() => void inspectBuyout(agreement)}
                        type="button"
                      >
                        Review buyout
                      </button>
                    </div>
                  )}
                  {matchingQuote === undefined ? null : (
                    <section
                      aria-label={`Buyout quote for ${displayName}`}
                      className="economy-buyout-receipt"
                    >
                      <span className="section-kicker">
                        Current release quote
                      </span>
                      <dl>
                        <div>
                          <dt>Remaining guarantee</dt>
                          <dd>
                            {money(matchingQuote.remaining_guaranteed_value)}
                          </dd>
                        </div>
                        <div>
                          <dt>Base buyout</dt>
                          <dd>{money(matchingQuote.base_buyout)}</dd>
                        </div>
                        <div>
                          <dt>Effective buyout</dt>
                          <dd>{money(matchingQuote.effective_buyout)}</dd>
                        </div>
                      </dl>
                      <p>{matchingQuote.clause_explanation}</p>
                      <button
                        className="button economy-release-action"
                        disabled={commandLocked}
                        onClick={() => {
                          setPendingCommand({
                            confirmLabel: "Release player",
                            description: `Release ${displayName} at the quoted ${money(matchingQuote.effective_buyout)} buyout. The game will confirm that the available balance and contract terms are still current before posting.`,
                            kind: "cut-player",
                            request: buildEconomyCutPlayerRequest(
                              activeView,
                              agreement,
                              requestId("cut-player")
                            ),
                            subject: displayName,
                            title: "Release this player?"
                          });
                        }}
                        type="button"
                      >
                        Review release at quoted buyout
                      </button>
                    </section>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section
        aria-labelledby="economy-market-title"
        className="economy-market-board"
      >
        <header>
          <div>
            <span className="section-kicker">Published market capacity</span>
            <h3 id="economy-market-title">Endorsement market</h3>
          </div>
          <dl>
            <div>
              <dt>Current potential</dt>
              <dd>
                {money(activeView.endorsementMarket.current_annual_potential)}
              </dd>
            </div>
            <div>
              <dt>Signed annually</dt>
              <dd>{money(occupiedEndorsement)}</dd>
            </div>
            <div>
              <dt>Unused opportunity</dt>
              <dd>{money(unusedEndorsement)}</dd>
            </div>
          </dl>
        </header>
        <ul className="economy-driver-strip">
          {driverLabels.map(([label, value]) => (
            <li key={label}>
              <span>{label}</span>
              <strong>{value}</strong>
              <span aria-hidden="true">
                <i style={{ width: `${value / 10}%` }} />
              </span>
            </li>
          ))}
        </ul>
        <div className="economy-market-command">
          <p>
            Refresh annual endorsement opportunity from the six market drivers
            shown above. This does not sign a player deal.
          </p>
          <button
            className="button button--primary economy-market-action"
            disabled={commandLocked}
            onClick={stageMarketAdvance}
            type="button"
          >
            Refresh market outlook
          </button>
        </div>
        {Object.keys(activeView.endorsementMarket.signed_deals).length === 0 ? (
          <p className="economy-inline-empty">
            No endorsement deals have been signed.
          </p>
        ) : (
          <ol className="economy-deal-list">
            {Object.values(activeView.endorsementMarket.signed_deals).map(
              (deal) => (
                <li key={deal.id}>
                  <span>{deal.category.replaceAll("-", " ")}</span>
                  <strong>{money(deal.annual_value)} annually</strong>
                  <small>
                    {playerName(
                      rosterPlayers.get(deal.player_id),
                      deal.player_id
                    )}{" "}
                    · {deal.term_years} year{deal.term_years === 1 ? "" : "s"} ·{" "}
                    {deal.portability.replaceAll("-", " ")}
                  </small>
                </li>
              )
            )}
          </ol>
        )}
      </section>

      <section
        aria-label="New financial proposals"
        className="economy-proposal-grid"
      >
        <EconomyAgreementProposalForm
          busy={commandLocked}
          namedCoach={namedCoach}
          onStage={setPendingCommand}
          roster={roster}
          view={activeView}
        />
        <EconomyEndorsementProposalForm
          busy={commandLocked}
          onStage={setPendingCommand}
          roster={roster}
          view={activeView}
        />
      </section>

      <section
        aria-labelledby="economy-boundaries-title"
        className="economy-boundaries"
      >
        <header>
          <span className="section-kicker">Related decisions</span>
          <h3 id="economy-boundaries-title">Continue in another workspace</h3>
        </header>
        <ul>
          <li>
            <strong>Complete transfer</strong>
            <span>
              Choose the destination and player terms in Retention before the
              money can move.
            </span>
            <button
              className="text-button"
              disabled={onOpenTransfers === undefined}
              onClick={onOpenTransfers}
              type="button"
            >
              Open Transfer Portal
            </button>
          </li>
          <li>
            <strong>Record coach departure</strong>
            <span>
              Resolve the staff or career move before its contract impact is
              posted here.
            </span>
            <button
              className="text-button"
              disabled={onOpenStaff === undefined}
              onClick={onOpenStaff}
              type="button"
            >
              Open Staff &amp; Contracts
            </button>
          </li>
          <li>
            <strong>Advance economy season</strong>
            <span>
              Remains owned by the calendar and orchestration transition.
            </span>
            <button
              className="text-button"
              disabled={onOpenSchedule === undefined}
              onClick={onOpenSchedule}
              type="button"
            >
              Open Schedule
            </button>
          </li>
        </ul>
      </section>

      {pendingCommand === undefined ? null : (
        <CommandConfirmationDialog
          busy={status === "busy"}
          cancelLabel="Keep current ledger"
          confirmLabel={pendingCommand.confirmLabel}
          description={pendingCommand.description}
          onCancel={() => {
            setPendingCommand(undefined);
            setCommandNotice({
              kind: "idle",
              message: "Financial action cancelled. No balances changed."
            });
          }}
          onConfirm={() => void applyPendingCommand()}
          subject={pendingCommand.subject}
          title={pendingCommand.title}
        />
      )}
    </div>
  );
}
