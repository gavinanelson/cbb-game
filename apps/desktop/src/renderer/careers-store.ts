import type { CareersCommandResult, CareersView } from "@cbb/contracts";

export type CareersStatus =
  | "loading"
  | "empty"
  | "ready"
  | "busy"
  | "saved"
  | "conflict"
  | "error"
  | "unavailable";

export interface CareersState {
  status: CareersStatus;
  view: CareersView | undefined;
  risk: CareersCommandResult["risk"];
  selectedPlayerId: string;
  message: string;
}

export type CareersStoreAction =
  | { type: "loading"; message: string }
  | { type: "empty"; message: string }
  | { type: "unavailable"; message: string }
  | { type: "failure"; message: string }
  | { type: "conflict"; message: string }
  | { type: "busy"; message: string }
  | {
      type: "accepted";
      view: CareersView;
      selectedPlayerId?: string | undefined;
      status?: "ready" | "saved" | undefined;
      message: string;
    }
  | {
      type: "selected";
      playerId: string;
      message: string;
    }
  | {
      type: "risk";
      risk: NonNullable<CareersCommandResult["risk"]>;
      message: string;
    };

export function createCareersState(): CareersState {
  return {
    status: "loading",
    view: undefined,
    risk: undefined,
    selectedPlayerId: "",
    message: "Loading career decisions…"
  };
}

export function careersReducer(
  state: CareersState,
  action: CareersStoreAction
): CareersState {
  switch (action.type) {
    case "loading":
      return {
        ...state,
        status: "loading",
        risk: undefined,
        message: action.message
      };
    case "empty":
      return {
        ...state,
        status: "empty",
        view: undefined,
        risk: undefined,
        message: action.message
      };
    case "unavailable":
      return {
        ...state,
        status: "unavailable",
        view: undefined,
        risk: undefined,
        message: action.message
      };
    case "failure":
      return {
        ...state,
        status: "error",
        risk: undefined,
        message: action.message
      };
    case "conflict":
      return {
        ...state,
        status: "conflict",
        risk: undefined,
        message: action.message
      };
    case "busy":
      return { ...state, status: "busy", message: action.message };
    case "accepted":
      return {
        ...state,
        status: action.status ?? "ready",
        view: action.view,
        risk: undefined,
        selectedPlayerId: action.selectedPlayerId ?? state.selectedPlayerId,
        message: action.message
      };
    case "selected":
      return {
        ...state,
        status: "loading",
        selectedPlayerId: action.playerId,
        risk: undefined,
        message: action.message
      };
    case "risk":
      return {
        ...state,
        status: "ready",
        risk: action.risk,
        message: action.message
      };
  }
}

export class CareersRequestCoordinator {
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
