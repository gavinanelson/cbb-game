import type { CareersView } from "@cbb/contracts";

export type CareersDecisionName =
  | "apply-retention"
  | "resolve-portal-choice"
  | "enter-portal"
  | "publish-portal-offer"
  | "accept-portal-offer"
  | "return-to-original-program"
  | "declare-for-draft"
  | "withdraw-from-draft"
  | "finalize-draft-declaration";

export type CareersDeadlineState = "upcoming" | "open" | "closed";

export interface CareersDecisionAvailability {
  canApplyRetention: boolean;
  canAcceptPortalOffer: boolean;
  canDeclareFinal: boolean;
  canDeclareTesting: boolean;
  canEnterPortal: boolean;
  canFinalizeDraftDeclaration: boolean;
  canRefreshDraft: boolean;
  canPublishPortalOffer: boolean;
  canResolvePortalChoice: boolean;
  canReturnToOriginalProgram: boolean;
  canWithdrawFromDraft: boolean;
}

export interface CareersDeadlineRead {
  day: number;
  label: string;
  remainingDays: number;
  state: CareersDeadlineState;
}

type CareersPlayer = NonNullable<CareersView["player"]>;

function portalState(player: CareersPlayer): string {
  return player.portal_state.state;
}

function draftState(player: CareersPlayer): string {
  return player.draft_state.state;
}

export function careersWindowState(
  day: number,
  opensOn: number,
  closesOn: number
): CareersDeadlineState {
  if (day < opensOn) return "upcoming";
  if (day > closesOn) return "closed";
  return "open";
}

export function careersDeadlineRead(
  day: number,
  deadline: number,
  label: string
): CareersDeadlineRead {
  return {
    day: deadline,
    label,
    remainingDays: Math.max(0, deadline - day),
    state: day > deadline ? "closed" : day === deadline ? "open" : "upcoming"
  };
}

function portalReturnPossible(player: CareersPlayer): boolean {
  const state = player.portal_state;
  switch (state.state) {
    case "exploring":
      return state.return_possible;
    case "entered":
    case "contactable":
      return state.intent === "explore-with-return-possible";
    case "committed":
      return state.return_possible;
    case "not-in-portal":
    case "withdrawn":
    case "enrolled":
    case "departed-for-draft":
      return false;
  }
}

export function careersDecisionAvailability(
  view: CareersView
): CareersDecisionAvailability {
  const player = view.player;
  if (player === undefined) {
    return {
      canApplyRetention: false,
      canAcceptPortalOffer: false,
      canDeclareFinal: false,
      canDeclareTesting: false,
      canEnterPortal: false,
      canFinalizeDraftDeclaration: false,
      canRefreshDraft: false,
      canPublishPortalOffer: false,
      canResolvePortalChoice: false,
      canReturnToOriginalProgram: false,
      canWithdrawFromDraft: false
    };
  }

  const { calendar, controlledProgramId, day } = view.index;
  const portal = portalState(player);
  const draft = draftState(player);
  const portalWindow =
    careersWindowState(
      day,
      calendar.portal_open_day,
      calendar.portal_close_day
    ) === "open";
  const collegeDeclarationState =
    draft === "college-eligible" || draft === "withdrawn-to-college";
  const retainedByControlledProgram =
    player.current_program_id === controlledProgramId;

  return {
    canApplyRetention:
      retainedByControlledProgram &&
      portal !== "withdrawn" &&
      portal !== "enrolled" &&
      portal !== "departed-for-draft",
    canAcceptPortalOffer:
      portal === "contactable" &&
      day <= calendar.portal_commitment_deadline &&
      Object.values(player.offers).some(
        (offer) => offer.quoted_terms.valid_through_day >= day
      ),
    canDeclareFinal:
      day <= calendar.draft_declaration_deadline &&
      player.eligibility.college_eligible &&
      collegeDeclarationState,
    canDeclareTesting:
      day <= calendar.draft_declaration_deadline &&
      player.eligibility.college_eligible &&
      player.eligibility.draft_test_return_available &&
      player.eligibility.remaining_seasons > 0 &&
      collegeDeclarationState,
    canEnterPortal:
      portalWindow &&
      player.eligibility.transfer_eligible &&
      (portal === "not-in-portal" || portal === "exploring"),
    canFinalizeDraftDeclaration:
      draft === "testing" &&
      day > calendar.draft_withdrawal_deadline &&
      day <= calendar.draft_day,
    canRefreshDraft:
      day < calendar.draft_day && draft !== "selected" && draft !== "undrafted",
    canPublishPortalOffer:
      portal === "entered" && day <= calendar.portal_commitment_deadline,
    canResolvePortalChoice:
      portalWindow &&
      player.eligibility.transfer_eligible &&
      portal === "not-in-portal",
    canReturnToOriginalProgram:
      day <= calendar.enrollment_deadline && portalReturnPossible(player),
    canWithdrawFromDraft:
      day <= calendar.draft_withdrawal_deadline &&
      player.eligibility.draft_test_return_available &&
      player.eligibility.remaining_seasons > 0 &&
      player.draft_state.state === "testing" &&
      player.draft_state.preserve_eligibility
  };
}
