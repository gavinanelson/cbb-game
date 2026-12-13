import { PhoneRecruiting } from "./phone-recruiting.js";
import { PhoneFilters, usePhone } from "./phone-navigation.js";
import {
  CONTRACT_VERSION,
  type ProgramRosterView,
  type RecruitingBoardView,
  type RecruitingCommandResult,
  type RecruitingProspectView
} from "@cbb/contracts";
import {
  useEffect,
  useMemo,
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
import { RatingBadge } from "./data-grammar.js";
import { NavigationIcon, PlayerIdentity } from "./identity-system.js";
import { ProgramMark } from "./program-mark.js";
import { createRendererRequestId } from "./request-id.js";

type RecruitingStatus = "loading" | "empty" | "ready" | "busy" | "error";
type SortKey = "rank" | "interest" | "overall" | "name";
export type RecruitingDesk = "board" | "visits" | "commitments";
type RecruitingPosition = RecruitingProspectView["position"];
export type RecruitingRatingBand =
  "liability" | "below-average" | "rotation" | "starter" | "impact" | "elite";
type PendingRecruitingDecisionKind =
  "advance-week" | "complete-visit" | "request-offer" | "schedule-visit";

interface PendingRecruitingDecision {
  confirmLabel: string;
  description: string;
  kind: PendingRecruitingDecisionKind;
  playerId?: string | undefined;
  subject: string;
  title: string;
  visitId?: string | undefined;
  week?: number | undefined;
}

export interface RecruitingClassPositionSummary {
  boardCount: number;
  commitmentCount: number;
  position: RecruitingPosition;
  poolCount: number;
}

export interface RecruitingRosterCoverage {
  availableCount: number;
  currentCount: number;
  seniorCount: number;
}

export interface RecruitingDeadlineSummary {
  deadlineWeek: number;
  label: string;
  weeksRemaining: number;
}

const recruitingPositions: readonly RecruitingPosition[] = [
  "PG",
  "SG",
  "SF",
  "PF",
  "C"
];
const RECRUITING_INITIAL_PAGE_LIMIT = 20;

function requestId(scope: string): string {
  return createRendererRequestId("recruiting", scope);
}

export class RecruitingRequestCoordinator {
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

function boundaryErrorCode(error: unknown): string | undefined {
  if (
    typeof error !== "object" ||
    error === null ||
    !("code" in error) ||
    typeof error.code !== "string"
  ) {
    return undefined;
  }
  return error.code;
}

export function shouldInitializeRecruitingCycle(
  error: unknown,
  programId: string | undefined
): programId is string {
  return programId !== undefined && boundaryErrorCode(error) === "not-found";
}

export function recruitingErrorMessage(error: unknown): string {
  switch (boundaryErrorCode(error)) {
    case "conflict":
      return "Recruiting wasn’t saved because the board changed. Reload it before trying again.";
    case "duplicate-request":
      return "That recruiting action is already in progress.";
    case "future-schema":
      return "This recruiting save was created by a newer game version and can’t be changed here.";
    case "not-found":
      return "The recruiting cycle is not available in this dynasty.";
    case "timeout":
    case "utility-exited":
      return "Recruiting became temporarily unavailable. Your previous plan is unchanged; try again.";
    case "validation-failed":
      return "Recruiting wasn’t saved because the action is no longer valid. Your previous plan is unchanged.";
    default:
      return "Recruiting could not complete the action safely. Your previous plan is unchanged.";
  }
}

function heightLabel(inches: number): string {
  return `${Math.floor(inches / 12)}′${inches % 12}″`;
}

function poolLabel(pool: RecruitingProspectView["pool"]): string {
  const labels = {
    "high-school": "High school",
    "transfer-portal": "Transfer",
    "junior-college": "JUCO",
    international: "International"
  } as const;
  return labels[pool];
}

function priorityLabel(priority: RecruitingProspectView["priority"]): string {
  return priority === "must-have"
    ? "Must have"
    : `${priority.slice(0, 1).toUpperCase()}${priority.slice(1)}`;
}

function overall(value: number): number {
  return Math.round(value / 10);
}

export function recruitingRatingBand(value: number): RecruitingRatingBand {
  const bounded = Math.max(0, Math.min(100, Math.round(value)));
  if (bounded < 50) return "liability";
  if (bounded < 60) return "below-average";
  if (bounded < 70) return "rotation";
  if (bounded < 80) return "starter";
  if (bounded < 90) return "impact";
  return "elite";
}

function RecruitingRating({
  label,
  value
}: {
  label: string;
  value: number;
}): React.JSX.Element {
  const bounded = Math.max(0, Math.min(100, Math.round(value)));
  return <RatingBadge label={label} value={bounded} />;
}

export function recruitingTerms(publicGrade: number) {
  const starter = publicGrade >= 850;
  return {
    collectiveAnnual: [publicGrade * 10_000],
    expectedRole: starter ? ("starter" as const) : ("rotation" as const),
    playingTimeLow: starter ? 24 : 12,
    playingTimeHigh: starter ? 34 : 24
  };
}

function rosterPosition(position: string): RecruitingPosition | undefined {
  const positions: Record<string, RecruitingPosition> = {
    center: "C",
    pointGuard: "PG",
    powerForward: "PF",
    shootingGuard: "SG",
    smallForward: "SF"
  };
  return positions[position];
}

function hasCommitment(
  status: RecruitingProspectView["commitmentStatus"]
): boolean {
  return ["Soft verbal", "Firm verbal", "Signed", "Enrolled"].includes(status);
}

export function recruitingDeskMatches(
  prospect: RecruitingProspectView,
  desk: RecruitingDesk
): boolean {
  if (desk === "visits") {
    return (
      prospect.scheduledVisits.length > 0 || prospect.completedVisits.length > 0
    );
  }
  if (desk === "commitments") return hasCommitment(prospect.commitmentStatus);
  return true;
}

export function recruitingDeadlineSummary(
  currentWeek: number,
  pool: RecruitingProspectView["pool"]
): RecruitingDeadlineSummary {
  const deadlineWeek =
    pool === "transfer-portal" ? 5 : pool === "junior-college" ? 8 : 15;
  const weeksRemaining = Math.max(0, deadlineWeek - currentWeek);
  const label =
    weeksRemaining === 0
      ? "Deadline reached"
      : weeksRemaining === 1
        ? "Final week"
        : `${weeksRemaining} weeks remain`;
  return { deadlineWeek, label, weeksRemaining };
}

export function recruitingClassConstruction(
  prospects: readonly RecruitingProspectView[]
): RecruitingClassPositionSummary[] {
  return recruitingPositions.map((position) => {
    const pool = prospects.filter((prospect) => prospect.position === position);
    return {
      boardCount: pool.filter((prospect) => prospect.onBoard).length,
      commitmentCount: pool.filter((prospect) =>
        hasCommitment(prospect.commitmentStatus)
      ).length,
      poolCount: pool.length,
      position
    };
  });
}

export function recruitingRosterCoverage(
  roster: ProgramRosterView | undefined,
  position: RecruitingPosition
): RecruitingRosterCoverage | undefined {
  if (roster === undefined) return undefined;
  const players = roster.players.filter(
    (player) => rosterPosition(player.primaryPosition) === position
  );
  return {
    availableCount: players.filter((player) => player.canCompete).length,
    currentCount: players.length,
    seniorCount: players.filter((player) => player.classYear === "senior")
      .length
  };
}

export function recruitingCommandState(
  status: RecruitingStatus,
  message: string
): CommandStatusState {
  if (status === "busy") return "pending";
  if (status === "error") return "error";
  if (/locked|blocked|unchanged/i.test(message)) return "warning";
  if (/saved|prepared|restored|checkpointed/i.test(message)) return "saved";
  return "neutral";
}

export function resolveSelectedRecruitingProspect(
  filtered: readonly RecruitingProspectView[],
  selectedId: string | undefined
): RecruitingProspectView | undefined {
  if (selectedId === undefined) return undefined;
  return (
    filtered.find((prospect) => prospect.playerId === selectedId) ?? filtered[0]
  );
}

export function RecruitingView({
  programId,
  roster
}: {
  programId?: string | undefined;
  roster?: ProgramRosterView | undefined;
}): React.JSX.Element {
  const phone = usePhone();
  const pageSize = phone ? 100 : RECRUITING_INITIAL_PAGE_LIMIT;
  const [status, setStatus] = useState<RecruitingStatus>("loading");
  const [board, setBoard] = useState<RecruitingBoardView>();
  const [loadedProspects, setLoadedProspects] = useState<
    RecruitingProspectView[]
  >([]);
  const [message, setMessage] = useState("Loading the recruiting board…");
  const [search, setSearch] = useState("");
  const [pool, setPool] = useState<"all" | RecruitingProspectView["pool"]>(
    "all"
  );
  const [position, setPosition] = useState("all");
  const [boardFilter, setBoardFilter] = useState<"all" | "active" | "pool">(
    "all"
  );
  const [sort, setSort] = useState<SortKey>("rank");
  const [desk, setDesk] = useState<RecruitingDesk>("board");
  const [selectedId, setSelectedId] = useState<string>();
  const [offerBlocker, setOfferBlocker] =
    useState<RecruitingCommandResult["blocker"]>();
  const [pendingDecision, setPendingDecision] =
    useState<PendingRecruitingDecision>();
  const [removalTarget, setRemovalTarget] = useState<RecruitingProspectView>();
  const decisionTriggerRef = useRef<HTMLButtonElement | null>(null);
  const removalTriggerRef = useRef<HTMLButtonElement | null>(null);
  const rowRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const requestCoordinatorRef = useRef(new RecruitingRequestCoordinator());

  async function loadBoard(): Promise<void> {
    const ticket = requestCoordinatorRef.current.begin();
    const api = window.cbb;
    if (api === undefined) {
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      setStatus("empty");
      setMessage("Open the desktop game to use the recruiting office.");
      return;
    }
    setStatus("loading");
    setMessage("Loading the recruiting board…");
    try {
      const result = await api.loadRecruitingBoard({
        contractVersion: CONTRACT_VERSION,
        requestId: requestId("load"),
        limit: pageSize
      });
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      acceptResult(result, "Recruiting board loaded from the save.");
    } catch (error) {
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      if (shouldInitializeRecruitingCycle(error, programId)) {
        setMessage("Preparing this season’s recruiting cycle…");
        try {
          const initialized = await api.initializeRecruiting({
            contractVersion: CONTRACT_VERSION,
            requestId: requestId("initialize-missing-cycle"),
            programId,
            checkpointAction: "continue"
          });
          if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
          acceptResult(
            initialized,
            "Recruiting cycle prepared from the current save."
          );
          return;
        } catch (initializeError) {
          if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
          if (boundaryErrorCode(initializeError) === "conflict") {
            try {
              const recovered = await api.loadRecruitingBoard({
                contractVersion: CONTRACT_VERSION,
                requestId: requestId("load-after-concurrent-initialize"),
                limit: pageSize
              });
              if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
              acceptResult(
                recovered,
                "Recruiting cycle loaded after another action prepared it."
              );
              return;
            } catch (recoveryError) {
              if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
              setStatus("error");
              setMessage(recruitingErrorMessage(recoveryError));
              return;
            }
          }
          setStatus("error");
          setMessage(recruitingErrorMessage(initializeError));
          return;
        }
      }
      setStatus("error");
      setMessage(recruitingErrorMessage(error));
    }
  }

  function acceptResult(
    result: RecruitingCommandResult,
    nextMessage: string
  ): void {
    if (result.board === undefined) {
      setStatus(result.status === "cancelled" ? "empty" : "error");
      setMessage(
        result.status === "cancelled"
          ? "The action was canceled; the save was not changed."
          : "The recruiting engine returned no board."
      );
      return;
    }
    setBoard(result.board);
    setLoadedProspects(result.board.prospects);
    setOfferBlocker(result.blocker);
    setSelectedId((current) =>
      result.board?.prospects.some((prospect) => prospect.playerId === current)
        ? current
        : undefined
    );
    setStatus("ready");
    if (result.status === "blocked") {
      setMessage(
        "The offer remains locked until this dynasty has an active recruiting budget. No recruiting data was saved."
      );
    } else {
      setMessage(
        result.idempotentReplay
          ? "This action was already complete; its saved result was restored."
          : nextMessage
      );
    }
  }

  useEffect(() => {
    void loadBoard();
    return () => requestCoordinatorRef.current.invalidate();
  }, [programId]);

  async function initialize(): Promise<void> {
    const api = window.cbb;
    if (api === undefined || programId === undefined) {
      setStatus("error");
      setMessage("Load a dynasty and active program before recruiting.");
      return;
    }
    const ticket = requestCoordinatorRef.current.beginMutation();
    if (ticket === undefined) {
      setMessage(
        "Finish the current recruiting action before starting another."
      );
      return;
    }
    setStatus("busy");
    setMessage("Building all four recruiting pools from the loaded save seed…");
    try {
      const result = await api.initializeRecruiting({
        contractVersion: CONTRACT_VERSION,
        requestId: requestId("initialize"),
        programId,
        checkpointAction: "continue"
      });
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      acceptResult(result, "Recruiting cycle prepared and saved.");
    } catch (error) {
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      setStatus("error");
      setMessage(recruitingErrorMessage(error));
    } finally {
      requestCoordinatorRef.current.finishMutation(ticket);
    }
  }

  async function initializeRecruitingBudget(): Promise<void> {
    const api = window.cbb;
    if (api === undefined || programId === undefined || board === undefined) {
      setStatus("error");
      setMessage(
        "Load the dynasty recruiting board before preparing its recruiting budget."
      );
      return;
    }
    const ticket = requestCoordinatorRef.current.beginMutation();
    if (ticket === undefined) {
      setMessage(
        "Finish the current recruiting action before starting another."
      );
      return;
    }
    setStatus("busy");
    setMessage("Initializing the protected recruiting budget…");
    try {
      try {
        await api.initializeEconomy({
          contractVersion: CONTRACT_VERSION,
          requestId: requestId("initialize-budget"),
          programId,
          expectedCheckpointDigest: board.checkpointDigest,
          checkpointAction: "continue"
        });
      } catch (error) {
        if (boundaryErrorCode(error) !== "conflict") throw error;
      }
      const reloaded = await api.loadRecruitingBoard({
        contractVersion: CONTRACT_VERSION,
        requestId: requestId("load-after-budget"),
        limit: pageSize
      });
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      await acceptPhoneWrite(
        reloaded,
        ticket,
        reloaded.board?.economyRevision === undefined
          ? "The budget changed in another action, but offers are still unavailable. Reload and try once more."
          : "Recruiting budget prepared. Offers and weekly decisions are now available."
      );
    } catch (error) {
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      setStatus("error");
      setMessage(recruitingErrorMessage(error));
    } finally {
      requestCoordinatorRef.current.finishMutation(ticket);
    }
  }

  function mutationBase(scope: string) {
    if (board === undefined) {
      throw new Error("Recruiting board is not loaded.");
    }
    return {
      contractVersion: CONTRACT_VERSION,
      requestId: requestId(scope),
      expectedRevision: board.revision,
      expectedDigest: board.digest,
      expectedCheckpointDigest: board.checkpointDigest,
      checkpointAction: "continue" as const
    };
  }

  // A single-prospect command returns the first twenty rows, even if the
  // player is farther down the class. Refresh that player at the new digest
  // without restarting the background scan or losing the next page cursor.
  async function acceptPhoneWrite(
    result: RecruitingCommandResult,
    ticket: number,
    label: string
  ) {
    const updated = result.board;
    if (
      !phone ||
      !updated ||
      !board ||
      !selectedId ||
      board.week !== updated.week ||
      board.totalProspectCount !== updated.totalProspectCount ||
      result.idempotentReplay
    ) {
      acceptResult(result, label);
      return;
    }
    let exact = updated.prospects.find((p) => p.playerId === selectedId);
    if (!exact) {
      const index = loadedProspects.findIndex((p) => p.playerId === selectedId);
      const cursor = loadedProspects[index - 1]?.playerId;
      if (cursor) {
        try {
          const detail = await window.cbb!.loadRecruitingBoard({
            contractVersion: CONTRACT_VERSION,
            requestId: requestId("selected-page"),
            cursor,
            limit: 1
          });
          if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
          if (
            detail.board?.digest === updated.digest &&
            detail.board.revision === updated.revision
          )
            exact = detail.board.prospects.find(
              (p) => p.playerId === selectedId
            );
        } catch {
          // A read failure must never retry a committed write.
        }
      }
    }
    if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
    acceptResult(result, label);
    if (!exact) {
      setStatus("error");
      setMessage("Reload the class for the latest scouting report.");
      return;
    }
    const refreshed = new Map(updated.prospects.map((p) => [p.playerId, p]));
    refreshed.set(selectedId, exact);
    setLoadedProspects(
      loadedProspects.map((p) => refreshed.get(p.playerId) ?? p)
    );
    setBoard({
      ...updated,
      nextCursor: board.nextCursor,
      pageLimit: board.pageLimit
    });
    setSelectedId(selectedId);
  }

  useEffect(() => {
    if (!phone || !board?.nextCursor || status !== "ready") return;
    let current = true;
    const cursor = board.nextCursor;
    void window
      .cbb!.loadRecruitingBoard({
        contractVersion: CONTRACT_VERSION,
        requestId: requestId("class-page"),
        cursor,
        limit: 100
      })
      .then(({ board: page }) => {
        if (!current) return;
        if (
          !page ||
          page.revision !== board.revision ||
          page.digest !== board.digest ||
          page.nextCursor === cursor
        )
          throw new Error("Board changed");
        setLoadedProspects((previous) => {
          const merged = new Map(previous.map((p) => [p.playerId, p]));
          for (const p of page.prospects) merged.set(p.playerId, p);
          return [...merged.values()].sort(
            (a, b) => a.nationalRank - b.nationalRank
          );
        });
        setBoard(page);
      })
      .catch(() => {
        if (!current) return;
        setStatus("error");
        setMessage(
          "The full class could not load. Reload the board to continue."
        );
      });
    return () => {
      current = false;
    };
  }, [phone, board, status]);

  async function loadMoreProspects(): Promise<void> {
    if (board?.nextCursor === undefined || status === "busy") return;
    const authority = board;
    const ticket = requestCoordinatorRef.current.begin();
    setStatus("busy");
    setMessage("Loading more prospects…");
    try {
      const result = await window.cbb!.loadRecruitingBoard({
        contractVersion: CONTRACT_VERSION,
        requestId: requestId("load-more"),
        cursor: authority.nextCursor,
        limit: authority.pageLimit
      });
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      if (
        result.board === undefined ||
        result.board.revision !== authority.revision ||
        result.board.digest !== authority.digest
      ) {
        setStatus("error");
        setMessage(
          "The board changed while loading prospects. Reload before continuing."
        );
        return;
      }
      setLoadedProspects((current) => {
        const merged = new Map(
          current.map((prospect) => [prospect.playerId, prospect] as const)
        );
        for (const prospect of result.board!.prospects) {
          merged.set(prospect.playerId, prospect);
        }
        return [...merged.values()];
      });
      setBoard(result.board);
      setStatus("ready");
      setMessage("The next prospect page was loaded from the save.");
    } catch (error) {
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      setStatus("error");
      setMessage(recruitingErrorMessage(error));
    }
  }

  async function runMutation(
    label: string,
    command: () => Promise<RecruitingCommandResult>
  ): Promise<void> {
    const ticket = requestCoordinatorRef.current.beginMutation();
    if (ticket === undefined) {
      setMessage(
        "Finish the current recruiting action before starting another."
      );
      return;
    }
    setStatus("busy");
    setMessage(`${label}…`);
    try {
      const result = await command();
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      await acceptPhoneWrite(result, ticket, `${label} saved.`);
    } catch (error) {
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      setStatus("error");
      setMessage(recruitingErrorMessage(error));
    } finally {
      requestCoordinatorRef.current.finishMutation(ticket);
    }
  }

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return loadedProspects
      .filter((prospect) => {
        const matchesSearch =
          needle.length === 0 ||
          `${prospect.firstName} ${prospect.lastName} ${prospect.originRegion} ${prospect.archetype}`
            .toLowerCase()
            .includes(needle);
        return (
          matchesSearch &&
          recruitingDeskMatches(prospect, desk) &&
          (pool === "all" || prospect.pool === pool) &&
          (position === "all" || prospect.position === position) &&
          (boardFilter === "all" ||
            (boardFilter === "active" ? prospect.onBoard : !prospect.onBoard))
        );
      })
      .sort((left, right) => {
        if (sort === "interest") {
          return right.interestScore - left.interestScore;
        }
        if (sort === "overall") {
          return right.overallEstimate - left.overallEstimate;
        }
        if (sort === "name") {
          return `${left.lastName}${left.firstName}`.localeCompare(
            `${right.lastName}${right.firstName}`
          );
        }
        return left.nationalRank - right.nationalRank;
      });
  }, [boardFilter, desk, loadedProspects, pool, position, search, sort]);

  const selected = phone
    ? loadedProspects.find((p) => p.playerId === selectedId)
    : resolveSelectedRecruitingProspect(filtered, selectedId);
  const dueVisit = selected?.scheduledVisits.find(
    (visit) => visit.week <= (board?.week ?? 0)
  );
  const classConstruction =
    board === undefined ? [] : recruitingClassConstruction(loadedProspects);
  const selectedClassPosition = classConstruction.find(
    (summary) => summary.position === selected?.position
  );
  const selectedRosterCoverage =
    selected === undefined
      ? undefined
      : recruitingRosterCoverage(roster, selected.position);
  const loadedBoardCount = loadedProspects.filter(
    (prospect) => prospect.onBoard
  ).length;
  const loadedCommitmentCount = loadedProspects.filter((prospect) =>
    hasCommitment(prospect.commitmentStatus)
  ).length;
  const loadedVisitCount = loadedProspects.filter((prospect) =>
    recruitingDeskMatches(prospect, "visits")
  ).length;
  const loadedPageCount =
    board === undefined
      ? 0
      : Math.max(1, Math.ceil(loadedProspects.length / board.pageLimit));
  const totalPageCount =
    board === undefined
      ? 0
      : Math.max(1, Math.ceil(board.totalProspectCount / board.pageLimit));
  const recruitingBudgetReady =
    board?.economyRevision !== undefined && board.economyDigest !== undefined;
  const selectedDeadline =
    selected === undefined || board === undefined
      ? undefined
      : recruitingDeadlineSummary(board.week, selected.pool);

  function addSelectedToBoard(): void {
    if (selected === undefined) return;
    void runMutation("Adding to board", () =>
      window.cbb!.addToRecruitingBoard({
        ...mutationBase("add"),
        playerId: selected.playerId
      })
    );
  }

  async function removeFromBoard(
    prospect: RecruitingProspectView
  ): Promise<void> {
    await runMutation("Removing from board", () =>
      window.cbb!.removeFromRecruitingBoard({
        ...mutationBase("remove"),
        playerId: prospect.playerId
      })
    );
  }

  function scoutSelectedProspect(): void {
    if (selected === undefined) return;
    void runMutation("Scouting prospect", () =>
      window.cbb!.scoutRecruitingProspect({
        ...mutationBase("scout"),
        playerId: selected.playerId
      })
    );
  }

  function addSelectedAttention(): void {
    if (selected === undefined) return;
    void runMutation("Allocating five attention", () =>
      window.cbb!.allocateRecruitingAttention({
        ...mutationBase("attention"),
        playerId: selected.playerId,
        points: 5
      })
    );
  }

  function stageSelectedVisit(trigger: HTMLButtonElement): void {
    if (selected === undefined || board === undefined) return;
    decisionTriggerRef.current = trigger;
    if (dueVisit !== undefined) {
      setPendingDecision({
        confirmLabel: "Complete visit",
        description: `Complete the week ${dueVisit.week} visit for ${selected.firstName} ${selected.lastName}. The visit will move from scheduled to complete on your board.`,
        kind: "complete-visit",
        playerId: selected.playerId,
        subject: `${selected.firstName} ${selected.lastName}`,
        title: "Complete this campus visit?",
        visitId: dueVisit.visitId,
        week: dueVisit.week
      });
      return;
    }
    setPendingDecision({
      confirmLabel: "Schedule visit",
      description: `Invite ${selected.firstName} ${selected.lastName} for week ${board.week + 1}. This uses one of your ${board.visitsRemaining} remaining visits. You’ll discuss coaching, development and fit.`,
      kind: "schedule-visit",
      playerId: selected.playerId,
      subject: `${selected.firstName} ${selected.lastName}`,
      title: "Use a campus visit slot?",
      visitId: `visit-${board.week + 1}-${selected.playerId.slice(-8)}`,
      week: board.week + 1
    });
  }

  function stageSelectedOffer(trigger: HTMLButtonElement): void {
    if (
      selected === undefined ||
      offerBlocker !== undefined ||
      board?.economyRevision === undefined ||
      board.economyDigest === undefined
    ) {
      return;
    }
    const terms = recruitingTerms(selected.publicGrade);
    const amount = (terms.collectiveAnnual[0]! / 100).toLocaleString("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 0
    });
    decisionTriggerRef.current = trigger;
    setPendingDecision({
      confirmLabel: "Request offer",
      description: `Offer ${selected.firstName} ${selected.lastName} a guaranteed ${amount} for one year, with a ${terms.expectedRole === "starter" ? "starting" : "rotation"} role and ${terms.playingTimeLow}–${terms.playingTimeHigh} minutes per game. A commitment is not guaranteed.`,
      kind: "request-offer",
      playerId: selected.playerId,
      subject: `${selected.firstName} ${selected.lastName}`,
      title: "Request offer authorization?"
    });
  }

  function stageWeekAdvance(trigger: HTMLButtonElement): void {
    if (board === undefined) return;
    if (
      board.economyRevision === undefined ||
      board.economyDigest === undefined
    ) {
      setMessage(
        "Set up this dynasty's recruiting budget before advancing the week. No data was changed."
      );
      return;
    }
    decisionTriggerRef.current = trigger;
    setPendingDecision({
      confirmLabel: `Advance to week ${board.week + 1}`,
      description: `Advance from week ${board.week} to week ${board.week + 1}. Attention, visits, commitments, and every other program's recruiting can change.`,
      kind: "advance-week",
      subject: `${board.seasonYear} recruiting cycle`,
      title: "Advance the recruiting week?"
    });
  }

  async function commitPendingDecision(): Promise<void> {
    const decision = pendingDecision;
    if (decision === undefined || board === undefined) return;
    switch (decision.kind) {
      case "advance-week":
        if (
          board.economyRevision === undefined ||
          board.economyDigest === undefined
        ) {
          setMessage(
            "The recruiting budget changed or is unavailable. Reload before advancing."
          );
          return;
        }
        await runMutation("Advancing one recruiting week", () =>
          window.cbb!.advanceRecruitingWeek({
            ...mutationBase("advance-week"),
            expectedEconomyRevision: board.economyRevision!,
            expectedEconomyDigest: board.economyDigest!
          })
        );
        break;
      case "complete-visit":
        if (decision.playerId === undefined || decision.visitId === undefined) {
          return;
        }
        {
          const { playerId, visitId } = decision;
          await runMutation("Completing campus visit", () =>
            window.cbb!.completeRecruitingVisit({
              ...mutationBase("complete-visit"),
              playerId,
              visitId
            })
          );
        }
        break;
      case "request-offer":
        if (decision.playerId === undefined) return;
        {
          const { playerId } = decision;
          const prospect = loadedProspects.find(
            (candidate) => candidate.playerId === playerId
          );
          const economyRevision = board.economyRevision;
          const economyDigest = board.economyDigest;
          if (
            prospect === undefined ||
            economyRevision === undefined ||
            economyDigest === undefined
          ) {
            setMessage(
              "The prospect or recruiting budget changed. Reload before requesting an offer."
            );
            return;
          }
          await runMutation("Requesting offer authorization", () =>
            window.cbb!.requestRecruitingOffer({
              ...mutationBase("offer"),
              playerId,
              expectedEconomyRevision: economyRevision,
              expectedEconomyDigest: economyDigest,
              offer: {
                agreementId: `agr_recruit_${board.seasonYear}_${playerId.slice(-20)}`,
                institutionalAnnual: [0],
                ...recruitingTerms(prospect.publicGrade),
                estimatedIndependentEndorsement: 0,
                purpose: "acquisition",
                guaranteed: true,
                buyout: { kind: "none" },
                coachChangeClause: { kind: "none" }
              }
            })
          );
        }
        break;
      case "schedule-visit":
        if (
          decision.playerId === undefined ||
          decision.visitId === undefined ||
          decision.week === undefined
        ) {
          return;
        }
        {
          const { playerId, visitId, week } = decision;
          await runMutation("Scheduling campus visit", () =>
            window.cbb!.scheduleRecruitingVisit({
              ...mutationBase("schedule-visit"),
              playerId,
              scheduledWeek: week,
              themes: ["coach-relationship", "development", "system-fit"],
              visitId
            })
          );
        }
        break;
    }
  }

  function rowKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
    prospect: RecruitingProspectView
  ): void {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const delta = event.key === "ArrowDown" ? 1 : -1;
      const next = (index + delta + filtered.length) % filtered.length;
      const target = filtered[next];
      if (target !== undefined) {
        setSelectedId(target.playerId);
        rowRefs.current[next]?.focus();
      }
    } else if (event.key === "Enter") {
      setSelectedId(prospect.playerId);
    } else if (event.key === "Escape") {
      setSelectedId(undefined);
    }
  }

  if (status === "loading") {
    return (
      <RouteState
        className="recruiting-state"
        kicker="Recruiting"
        message={message}
        state="loading"
        title="Loading recruiting"
      />
    );
  }

  if (board === undefined) {
    const isError = status === "error";
    return (
      <RouteState
        actions={
          <>
            {!isError && (
              <button
                className="button button--primary"
                disabled={programId === undefined || status === "busy"}
                onClick={() => void initialize()}
                type="button"
              >
                Initialize recruiting
              </button>
            )}
            <button
              className="button button--secondary"
              disabled={status === "busy"}
              onClick={() => void loadBoard()}
              type="button"
            >
              Retry load
            </button>
          </>
        }
        className="recruiting-state"
        kicker={isError ? "Recruiting unavailable" : "Cycle setup"}
        message={message}
        state={isError ? "error" : "empty"}
        title={
          isError
            ? "The prior save remains unchanged"
            : "Build this season’s recruiting board"
        }
      />
    );
  }

  const confirmations = (
    <>
      {removalTarget !== undefined && (
        <CommandConfirmationDialog
          busy={status === "busy"}
          cancelLabel="Keep on board"
          confirmLabel="Remove prospect"
          description={`${removalTarget.firstName} ${removalTarget.lastName} will leave the active recruiting board. Existing scouting information remains in the prospect pool.`}
          onCancel={() => setRemovalTarget(undefined)}
          onConfirm={() => {
            void removeFromBoard(removalTarget).finally(() =>
              setRemovalTarget(undefined)
            );
          }}
          returnFocusRef={removalTriggerRef}
          subject="recruiting-board-removal"
          title={`Remove ${removalTarget.firstName} ${removalTarget.lastName} from the board?`}
        />
      )}
      {pendingDecision !== undefined && (
        <CommandConfirmationDialog
          busy={status === "busy"}
          cancelLabel={phone ? "Cancel" : "Keep current recruiting state"}
          confirmLabel={pendingDecision.confirmLabel}
          description={pendingDecision.description}
          onCancel={() => setPendingDecision(undefined)}
          onConfirm={() => {
            void commitPendingDecision().finally(() =>
              setPendingDecision(undefined)
            );
          }}
          returnFocusRef={decisionTriggerRef}
          subject={pendingDecision.subject}
          title={pendingDecision.title}
        />
      )}
    </>
  );
  if (phone)
    return (
      <>
        <div inert={Boolean(removalTarget || pendingDecision)}>
          <PhoneRecruiting
            board={board}
            prospects={loadedProspects}
            selected={selected}
            select={(id) => {
              if (status === "busy") return;
              setSelectedId(id);
              if (status === "ready") setMessage("");
            }}
            coverage={selectedRosterCoverage}
            needs={recruitingPositions.filter(
              (pos) =>
                (recruitingRosterCoverage(roster, pos)?.seniorCount ?? 0) > 0
            )}
            budgetReady={recruitingBudgetReady && !offerBlocker}
            busy={status === "busy"}
            error={status === "error"}
            message={message}
            reload={() => void loadBoard()}
            initialize={() => void initializeRecruitingBudget()}
            add={addSelectedToBoard}
            remove={(trigger) => {
              removalTriggerRef.current = trigger;
              setRemovalTarget(selected);
            }}
            scout={scoutSelectedProspect}
            allocate={addSelectedAttention}
            visit={stageSelectedVisit}
            offer={stageSelectedOffer}
            advance={stageWeekAdvance}
            prioritize={(priority) => {
              if (selected)
                void runMutation("Updating board priority", () =>
                  window.cbb!.setRecruitingPriority({
                    ...mutationBase("priority"),
                    playerId: selected.playerId,
                    priority
                  })
                );
            }}
          />
        </div>
        {confirmations}
      </>
    );
  return (
    <>
      <section
        aria-hidden={
          removalTarget === undefined && pendingDecision === undefined
            ? undefined
            : true
        }
        aria-busy={status === "busy"}
        aria-label="Recruiting board"
        className="recruiting-workspace recruiting-war-room"
        data-recruiting-desk={desk}
        inert={
          removalTarget === undefined && pendingDecision === undefined
            ? undefined
            : true
        }
        style={
          {
            "--recruiting-accent": board.program.primaryColor,
            "--recruiting-secondary": board.program.secondaryColor
          } as React.CSSProperties
        }
      >
        <div className="recruiting-scorebar">
          <div className="recruiting-scorebar__program">
            <ProgramMark
              className="recruiting-scorebar__mark"
              decorative
              displayName={board.program.name}
              programId={board.program.id}
            />
            <span>
              {board.seasonYear} class · {board.program.shortName}
            </span>
            <strong>{loadedBoardCount}</strong>
            <small>active targets · {loadedCommitmentCount} committed</small>
          </div>
          <div>
            <span>Weekly attention</span>
            <strong>
              {board.attentionRemaining}
              <i> / {board.weeklyAttentionBudget}</i>
            </strong>
            <small>{board.attentionUsed} already committed</small>
          </div>
          <div>
            <span>Visit slots</span>
            <strong>{board.visitsRemaining}</strong>
            <small>remaining in week {board.week}</small>
          </div>
          <div className="recruiting-scorebar__action">
            <span>
              Week {board.week} ·{" "}
              {board.phase
                .replace(/([a-z])([A-Z])/g, "$1 $2")
                .replace(/^./, (letter) => letter.toUpperCase())}
            </span>
            <button
              aria-describedby="recruiting-cycle-control-note"
              disabled={
                status === "busy" ||
                board.phase !== "offseason" ||
                !recruitingBudgetReady
              }
              onClick={(event) => stageWeekAdvance(event.currentTarget)}
              type="button"
            >
              Advance recruiting week
            </button>
            <small id="recruiting-cycle-control-note">
              {recruitingBudgetReady
                ? "Resolve your plan and every competing program"
                : "Enable recruiting budget to continue"}
            </small>
          </div>
        </div>

        <CommandStatus
          className="recruiting-command-status"
          label={
            status === "busy"
              ? "Saving recruiting action"
              : status === "error"
                ? "Recruiting action failed"
                : "Board status"
          }
          message={message}
          state={recruitingCommandState(status, message)}
        />

        {!recruitingBudgetReady && (
          <section
            aria-labelledby="recruiting-budget-gate-title"
            className="recruiting-budget-gate"
            data-recruiting-onboarding
          >
            <span aria-hidden="true" className="recruiting-budget-gate__step">
              01
            </span>
            <div>
              <span className="section-kicker">One-time recruiting setup</span>
              <h2 id="recruiting-budget-gate-title">
                Enable recruiting decisions.
              </h2>
              <p>
                Set the season budget once to unlock offers and weekly
                advancement. Your current board will remain intact.
              </p>
            </div>
            <button
              className="button button--primary"
              disabled={status === "busy"}
              onClick={() => void initializeRecruitingBudget()}
              type="button"
            >
              Enable recruiting budget
            </button>
          </section>
        )}

        <section
          aria-label="Recruiting workspaces"
          className="recruiting-desk-switcher"
        >
          <div className="recruiting-desk-tabs" role="tablist">
            {(
              [
                ["board", "Board", loadedBoardCount],
                ["visits", "Visits", loadedVisitCount],
                ["commitments", "Commitments", loadedCommitmentCount]
              ] as const
            ).map(([id, label, count]) => (
              <button
                aria-controls="recruiting-desk-panel"
                aria-selected={desk === id}
                className={desk === id ? "is-active" : undefined}
                id={`recruiting-${id}-tab`}
                key={id}
                onClick={() => setDesk(id)}
                role="tab"
                type="button"
              >
                <span>{label}</span>
                <strong>{count}</strong>
              </button>
            ))}
          </div>
        </section>

        <section
          aria-label="Class construction by position"
          className="recruiting-class-construction"
        >
          <header>
            <span className="section-kicker">Class plan</span>
            <p>Targets / Commits / Available</p>
          </header>
          <div className="recruiting-class-construction__positions">
            {classConstruction.map((summary) => (
              <div
                className={
                  summary.position === selected?.position
                    ? "is-selected"
                    : undefined
                }
                key={summary.position}
              >
                <strong>{summary.position}</strong>
                <span>
                  <i>T {summary.boardCount}</i>
                  <i>C {summary.commitmentCount}</i>
                  <i>A {summary.poolCount}</i>
                </span>
              </div>
            ))}
          </div>
        </section>

        <div
          aria-labelledby={`recruiting-${desk}-tab`}
          className="recruiting-layout"
          id="recruiting-desk-panel"
          role="tabpanel"
        >
          <section
            aria-labelledby="recruiting-board-title"
            className="recruiting-ledger"
          >
            <header>
              <div>
                <span className="section-kicker">
                  {board.seasonYear} recruiting cycle
                </span>
                <h2 id="recruiting-board-title">
                  {desk === "board"
                    ? "Recruiting board"
                    : desk === "visits"
                      ? "Visit schedule"
                      : "Commitment ledger"}
                </h2>
              </div>
              <span className="recruiting-revision">
                {loadedProspects.length} prospects · {loadedPageCount}/
                {totalPageCount} pages
              </span>
            </header>
            <PhoneFilters
              label={
                search ||
                pool !== "all" ||
                position !== "all" ||
                boardFilter !== "all"
                  ? "Filter and sort · Active"
                  : "Search, filter and sort"
              }
            >
              <div className="recruiting-controls">
                <label className="recruiting-search">
                  <span className="sr-only">Search prospects</span>
                  <input
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search name, region, archetype…"
                    type="search"
                    value={search}
                  />
                </label>
                <label>
                  <span className="sr-only">Pool</span>
                  <select
                    aria-label="Filter by recruiting pool"
                    onChange={(event) =>
                      setPool(
                        event.target.value as
                          "all" | RecruitingProspectView["pool"]
                      )
                    }
                    value={pool}
                  >
                    <option value="all">All pools</option>
                    <option value="high-school">High school</option>
                    <option value="transfer-portal">Transfer</option>
                    <option value="junior-college">JUCO</option>
                    <option value="international">International</option>
                  </select>
                </label>
                <label>
                  <span className="sr-only">Position</span>
                  <select
                    aria-label="Filter by position"
                    onChange={(event) => setPosition(event.target.value)}
                    value={position}
                  >
                    <option value="all">All positions</option>
                    {["PG", "SG", "SF", "PF", "C"].map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </label>
                {desk === "board" && (
                  <label>
                    <span className="sr-only">Board status</span>
                    <select
                      aria-label="Filter by board status"
                      onChange={(event) =>
                        setBoardFilter(
                          event.target.value as "all" | "active" | "pool"
                        )
                      }
                      value={boardFilter}
                    >
                      <option value="all">All statuses</option>
                      <option value="active">On board</option>
                      <option value="pool">Available pool</option>
                    </select>
                  </label>
                )}
                <label>
                  <span className="sr-only">Sort prospects</span>
                  <select
                    aria-label="Sort prospects"
                    onChange={(event) => setSort(event.target.value as SortKey)}
                    value={sort}
                  >
                    <option value="rank">National rank</option>
                    <option value="interest">Interest</option>
                    <option value="overall">Staff OVR</option>
                    <option value="name">Name</option>
                  </select>
                </label>
              </div>
            </PhoneFilters>
            <div className="recruiting-window-summary">
              <span aria-live="polite">
                <strong>{filtered.length}</strong> shown from{" "}
                {loadedProspects.length} loaded
              </span>
              <small>
                {desk === "board"
                  ? "Search and filters apply to loaded pages"
                  : desk === "visits"
                    ? "Only prospects with visit activity are included"
                    : "Only prospects with a verbal, signed, or enrolled commitment are included"}{" "}
                · {board.pageLimit} per page ·{" "}
                {board.totalProspectCount.toLocaleString()} national
              </small>
            </div>
            <div className="recruiting-table-wrap">
              <table className="recruiting-board-table">
                <caption className="sr-only">
                  Searchable {desk === "board" ? "recruiting board" : desk}. Use
                  up and down arrows on prospect names to move through rows.
                </caption>
                <thead>
                  <tr>
                    <th scope="col">RK</th>
                    <th scope="col">Prospect</th>
                    <th scope="col">Eval</th>
                    <th scope="col">Pool</th>
                    <th scope="col">Interest</th>
                    <th scope="col">Attention</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((prospect, index) => (
                    <tr
                      className={
                        selected?.playerId === prospect.playerId
                          ? "is-selected"
                          : undefined
                      }
                      key={prospect.playerId}
                    >
                      <td className="recruiting-rank">
                        {String(prospect.nationalRank).padStart(2, "0")}
                      </td>
                      <th scope="row">
                        <button
                          aria-current={
                            selected?.playerId === prospect.playerId
                              ? "true"
                              : undefined
                          }
                          onClick={() => setSelectedId(prospect.playerId)}
                          onKeyDown={(event) =>
                            rowKeyDown(event, index, prospect)
                          }
                          ref={(element) => {
                            rowRefs.current[index] = element;
                          }}
                          className="recruiting-prospect-identity"
                          style={{ gridTemplateColumns: "minmax(0, 1fr)" }}
                          type="button"
                        >
                          <PlayerIdentity
                            badge={prospect.position}
                            classYear={prospect.classLabel}
                            identityKey={prospect.playerId}
                            name={`${prospect.firstName} ${prospect.lastName}`}
                            overall={overall(prospect.overallEstimate)}
                            position={prospect.position}
                            role="prospect"
                            status={"★".repeat(prospect.stars)}
                            variant="row"
                          />
                        </button>
                      </th>
                      <td className="recruiting-evaluation">
                        <RecruitingRating
                          label="Staff evaluation"
                          value={overall(prospect.overallEstimate)}
                        />
                      </td>
                      <td>{poolLabel(prospect.pool)}</td>
                      <td>
                        <span
                          className={`recruiting-interest recruiting-interest--${
                            prospect.standing <= 2
                              ? "high"
                              : prospect.standing <= 4
                                ? "medium"
                                : "low"
                          }`}
                        >
                          #{prospect.standing}
                        </span>
                      </td>
                      <td>{prospect.attentionThisWeek}</td>
                      <td>
                        <span
                          className={`recruiting-board-status${
                            prospect.onBoard ? " is-active" : ""
                          }${
                            prospect.onBoard
                              ? ` recruiting-board-status--${prospect.priority}`
                              : ""
                          }`}
                        >
                          {prospect.onBoard
                            ? priorityLabel(prospect.priority)
                            : "Available"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filtered.length === 0 && (
                <div
                  aria-live="polite"
                  className="recruiting-empty inline-empty-state"
                  data-route-state="empty"
                  role="status"
                >
                  <strong>
                    {desk === "board"
                      ? "No prospects match these filters."
                      : desk === "visits"
                        ? "No loaded prospects have visit activity matching these filters."
                        : "No loaded commitments match these filters."}
                  </strong>
                  <button
                    onClick={() => {
                      setSearch("");
                      setPool("all");
                      setPosition("all");
                      setBoardFilter("all");
                    }}
                    type="button"
                  >
                    Clear filters
                  </button>
                </div>
              )}
              <footer className="recruiting-page-window">
                <div>
                  <span className="section-kicker">National pool window</span>
                  <strong>
                    Rows 1–{loadedProspects.length} of{" "}
                    {board.totalProspectCount.toLocaleString()}
                  </strong>
                  <small>
                    {board.nextCursor === undefined
                      ? "Every prospect is loaded."
                      : `Next page adds up to ${board.pageLimit} prospects without changing your board.`}
                  </small>
                </div>
                {board.nextCursor !== undefined && (
                  <button
                    className="button button--secondary recruiting-load-more"
                    disabled={status === "busy"}
                    onClick={() => void loadMoreProspects()}
                    type="button"
                  >
                    Load next {board.pageLimit}
                  </button>
                )}
              </footer>
            </div>
          </section>

          {selected !== undefined && (
            <>
              <button
                aria-label="Close prospect dossier"
                className="recruiting-inspector-backdrop"
                onClick={() => setSelectedId(undefined)}
                tabIndex={-1}
                type="button"
              />
              <aside
                aria-labelledby="recruiting-inspector-title"
                aria-modal="true"
                className="recruiting-inspector"
                onKeyDown={(event) => {
                  if (event.key === "Escape") setSelectedId(undefined);
                }}
                role="dialog"
              >
                {selected === undefined ? (
                  <div
                    className="recruiting-inspector__empty inline-empty-state"
                    data-route-state="empty"
                    role="status"
                  >
                    <span aria-hidden="true">
                      <NavigationIcon name="recruiting" />
                    </span>
                    <h2 id="recruiting-inspector-title">Select a prospect</h2>
                    <p>
                      Choose a row to inspect staff ranges and recruiting
                      context.
                    </p>
                  </div>
                ) : (
                  <>
                    <header
                      className="recruiting-profile"
                      style={{ gridTemplateColumns: "minmax(0, 1fr)" }}
                    >
                      <button
                        aria-label="Close prospect dossier"
                        className="recruiting-inspector__close"
                        onClick={() => setSelectedId(undefined)}
                        type="button"
                      >
                        <span aria-hidden="true">×</span>
                      </button>
                      <h2 className="sr-only" id="recruiting-inspector-title">
                        {selected.firstName} {selected.lastName}
                      </h2>
                      <PlayerIdentity
                        badge={selected.position}
                        classYear={selected.classLabel}
                        identityKey={selected.playerId}
                        name={`${selected.firstName} ${selected.lastName}`}
                        overall={overall(selected.overallEstimate)}
                        position={selected.position}
                        role="prospect"
                        status={`#${selected.nationalRank} national · ${overall(
                          selected.overallLow
                        )}–${overall(selected.overallHigh)}`}
                        variant="hero"
                      />
                      <p>
                        {heightLabel(selected.heightInches)} ·{" "}
                        {selected.weightPounds} lb · {selected.originRegion} · #
                        {selected.positionRank} {selected.position}
                      </p>
                      <div
                        aria-label="Prospect evaluation summary"
                        className="recruiting-evaluation-summary"
                      >
                        <div>
                          <span>Staff eval</span>
                          <RecruitingRating
                            label="Staff evaluation"
                            value={overall(selected.overallEstimate)}
                          />
                        </div>
                        <div>
                          <span>Scouted range</span>
                          <strong>
                            {overall(selected.overallLow)}–
                            {overall(selected.overallHigh)}
                          </strong>
                        </div>
                        <div>
                          <span>Your standing</span>
                          <strong>#{selected.standing}</strong>
                        </div>
                      </div>
                    </header>

                    <section
                      aria-label={`${selected.firstName} ${selected.lastName} decision dossier`}
                      className="recruiting-decision-dossier"
                    >
                      <div className="recruiting-decision-dossier__heading">
                        <span className="section-kicker">Decision dossier</span>
                        <strong>
                          Week {board.week} ·{" "}
                          {board.phase
                            .replace(/([a-z])([A-Z])/g, "$1 $2")
                            .replace(/^./, (letter) => letter.toUpperCase())}
                        </strong>
                      </div>
                      <dl>
                        <div>
                          <dt>Roster coverage</dt>
                          <dd>
                            {selectedRosterCoverage === undefined
                              ? "Roster not available"
                              : `${selectedRosterCoverage.currentCount} ${selected.position} · ${selectedRosterCoverage.availableCount} available · ${selectedRosterCoverage.seniorCount} seniors`}
                          </dd>
                        </div>
                        <div>
                          <dt>Class board</dt>
                          <dd>
                            {selectedClassPosition === undefined
                              ? "No position pool"
                              : `${selectedClassPosition.boardCount} boarded · ${selectedClassPosition.commitmentCount} committed`}
                          </dd>
                        </div>
                        <div>
                          <dt>Next visit</dt>
                          <dd>
                            {dueVisit === undefined
                              ? selected.scheduledVisits[0] === undefined
                                ? "None scheduled"
                                : `Week ${selected.scheduledVisits[0].week}`
                              : `Due · week ${dueVisit.week}`}
                          </dd>
                        </div>
                        <div>
                          <dt>{poolLabel(selected.pool)} deadline</dt>
                          <dd>
                            {selectedDeadline === undefined
                              ? "Rule unavailable"
                              : `Week ${selectedDeadline.deadlineWeek} · ${selectedDeadline.label}`}
                          </dd>
                        </div>
                      </dl>
                      <p>
                        Use roster coverage and the class board together: fill
                        the future rotation without overloading one position.
                      </p>
                    </section>

                    <div className="recruiting-inspector__body">
                      <section
                        aria-labelledby="recruiting-evidence-path-title"
                        className="recruiting-prospect-flow"
                      >
                        <header>
                          <div>
                            <span className="section-kicker">
                              Recruiting stage
                            </span>
                            <h3 id="recruiting-evidence-path-title">
                              Board to offer
                            </h3>
                          </div>
                          <small>What is complete and what comes next</small>
                        </header>
                        <ol>
                          <li
                            className={
                              selected.onBoard ? "is-ready" : undefined
                            }
                          >
                            <span>01 · Board</span>
                            <strong>
                              {selected.onBoard ? "On board" : "Available pool"}
                            </strong>
                          </li>
                          <li>
                            <span>02 · Scout</span>
                            <strong>
                              {selected.scoutingConfidence}% confidence
                            </strong>
                          </li>
                          <li
                            className={
                              selected.completedVisits.length > 0
                                ? "is-ready"
                                : undefined
                            }
                          >
                            <span>03 · Visit</span>
                            <strong>
                              {selected.scheduledVisits.length} scheduled ·{" "}
                              {selected.completedVisits.length} complete
                            </strong>
                          </li>
                          <li
                            className={
                              offerBlocker === undefined
                                ? "is-review"
                                : undefined
                            }
                          >
                            <span>04 · Offer</span>
                            <strong>
                              {offerBlocker === undefined
                                ? selected.commitmentStatus
                                : "Budget not ready"}
                            </strong>
                          </li>
                          <li
                            className={
                              hasCommitment(selected.commitmentStatus)
                                ? "is-ready"
                                : undefined
                            }
                          >
                            <span>05 · Commitment</span>
                            <strong>
                              {selected.commitmentStatus} · W
                              {selectedDeadline?.deadlineWeek ?? "—"}
                            </strong>
                          </li>
                        </ol>
                      </section>

                      <section className="recruiting-confidence">
                        <div>
                          <span>Scouting confidence</span>
                          <strong>{selected.scoutingConfidence}%</strong>
                        </div>
                        <div
                          aria-label={`${selected.scoutingConfidence}% scouting confidence`}
                          aria-valuemax={100}
                          aria-valuemin={0}
                          aria-valuenow={selected.scoutingConfidence}
                          className="recruiting-meter"
                          role="meter"
                        >
                          <span
                            style={{ width: `${selected.scoutingConfidence}%` }}
                          />
                        </div>
                        <small>
                          Estimate narrows as scouting confidence improves.
                        </small>
                      </section>

                      <dl className="recruiting-facts">
                        <div>
                          <dt>Pool</dt>
                          <dd>{poolLabel(selected.pool)}</dd>
                        </div>
                        <div>
                          <dt>Class</dt>
                          <dd>{selected.classLabel}</dd>
                        </div>
                        <div>
                          <dt>Archetype</dt>
                          <dd>{selected.archetype}</dd>
                        </div>
                        <div>
                          <dt>Commitment</dt>
                          <dd>{selected.commitmentStatus}</dd>
                        </div>
                      </dl>

                      <section className="recruiting-detail-section">
                        <header>
                          <h3>Top schools</h3>
                          <span>Utility model</span>
                        </header>
                        <ol className="recruiting-schools">
                          {selected.topSchools.map((school, index) => (
                            <li
                              className={
                                school.programId === board.program.id
                                  ? "is-user-program is-user-affiliated"
                                  : undefined
                              }
                              key={school.programId}
                            >
                              <span>{index + 1}</span>
                              <ProgramMark
                                className="recruiting-schools__mark"
                                decorative
                                displayName={school.programName}
                                programId={school.programId}
                              />
                              <strong>
                                {school.programName}
                                {school.programId === board.program.id
                                  ? " · Your team"
                                  : ""}
                              </strong>
                              <small>{school.score}</small>
                            </li>
                          ))}
                        </ol>
                      </section>

                      <section className="recruiting-detail-section">
                        <header>
                          <h3>Decision priorities</h3>
                          <span>Prospect vector</span>
                        </header>
                        <div className="recruiting-priorities">
                          {selected.topPriorities.map((priority, index) => (
                            <span key={priority}>
                              {String(index + 1).padStart(2, "0")} {priority}
                            </span>
                          ))}
                        </div>
                      </section>

                      <section className="recruiting-detail-section">
                        <header>
                          <h3>Visits</h3>
                          <span>
                            {selected.scheduledVisits.length} scheduled ·{" "}
                            {selected.completedVisits.length} complete
                          </span>
                        </header>
                        <div className="recruiting-visit-list">
                          {selected.scheduledVisits.map((visit) => (
                            <span key={visit.visitId}>
                              Week {visit.week} · scheduled
                            </span>
                          ))}
                          {selected.completedVisits.map((visit) => (
                            <span key={visit.visitId}>
                              Week {visit.week} · complete
                            </span>
                          ))}
                          {selected.scheduledVisits.length === 0 &&
                            selected.completedVisits.length === 0 && (
                              <span>No visit history</span>
                            )}
                        </div>
                      </section>
                    </div>

                    <footer className="recruiting-actions">
                      <header className="recruiting-actions__heading">
                        <div>
                          <span className="section-kicker">Next action</span>
                          <strong>Move this recruitment forward</strong>
                        </div>
                        <small>Board → Scout → Visit → Offer → Commit</small>
                      </header>
                      <div className="recruiting-actions__context">
                        <label className="recruiting-priority-control">
                          <span>Priority</span>
                          <select
                            aria-label={`Priority for ${selected.firstName} ${selected.lastName}`}
                            disabled={!selected.onBoard || status === "busy"}
                            onChange={(event) =>
                              void runMutation("Updating board priority", () =>
                                window.cbb!.setRecruitingPriority({
                                  ...mutationBase("priority"),
                                  playerId: selected.playerId,
                                  priority: event.target.value as
                                    | "watch"
                                    | "backup"
                                    | "priority"
                                    | "must-have"
                                })
                              )
                            }
                            value={selected.priority}
                          >
                            <option value="watch">Watch</option>
                            <option value="backup">Backup</option>
                            <option value="priority">Priority</option>
                            <option value="must-have">Must have</option>
                          </select>
                        </label>
                        <button
                          className="button button--primary recruiting-action recruiting-action--primary"
                          disabled={
                            status === "busy" ||
                            (selected.onBoard &&
                              dueVisit === undefined &&
                              (board.visitsRemaining === 0 ||
                                selected.scheduledVisits.length > 0))
                          }
                          onClick={(event) =>
                            selected.onBoard
                              ? stageSelectedVisit(event.currentTarget)
                              : addSelectedToBoard()
                          }
                          type="button"
                        >
                          {selected.onBoard
                            ? dueVisit === undefined
                              ? selected.scheduledVisits.length > 0
                                ? "Visit scheduled"
                                : "Schedule visit"
                              : "Complete visit"
                            : "Add to board"}
                        </button>
                      </div>
                      <div
                        aria-label="More recruiting actions"
                        className="recruiting-actions__secondary"
                        role="group"
                      >
                        {selected.onBoard ? (
                          <button
                            className="text-button recruiting-action recruiting-action--remove"
                            disabled={status === "busy"}
                            onClick={() => setRemovalTarget(selected)}
                            ref={removalTriggerRef}
                            type="button"
                          >
                            Remove from board
                          </button>
                        ) : null}
                        <button
                          className="text-button recruiting-action recruiting-action--secondary"
                          disabled={!selected.onBoard || status === "busy"}
                          onClick={scoutSelectedProspect}
                          type="button"
                        >
                          Scout prospect
                        </button>
                        <button
                          className="text-button recruiting-action recruiting-action--secondary"
                          disabled={
                            !selected.onBoard ||
                            status === "busy" ||
                            board.attentionRemaining < 5
                          }
                          onClick={addSelectedAttention}
                          type="button"
                        >
                          Add 5 attention
                        </button>
                        <button
                          className="text-button recruiting-action recruiting-offer"
                          aria-describedby={
                            offerBlocker === undefined
                              ? undefined
                              : "recruiting-offer-authority"
                          }
                          disabled={
                            !selected.onBoard ||
                            status === "busy" ||
                            offerBlocker !== undefined ||
                            board.economyRevision === undefined ||
                            board.economyDigest === undefined
                          }
                          onClick={(event) =>
                            stageSelectedOffer(event.currentTarget)
                          }
                          type="button"
                        >
                          Make offer
                        </button>
                      </div>
                      {offerBlocker !== undefined && (
                        <p
                          className="recruiting-offer-authority"
                          id="recruiting-offer-authority"
                        >
                          <strong>Offers unavailable.</strong>{" "}
                          {offerBlocker.message}
                          <button
                            className="text-button"
                            disabled={status === "busy"}
                            onClick={() => void initializeRecruitingBudget()}
                            type="button"
                          >
                            Initialize recruiting budget
                          </button>
                        </p>
                      )}
                    </footer>
                  </>
                )}
              </aside>
            </>
          )}
        </div>
      </section>
      {confirmations}
    </>
  );
}
