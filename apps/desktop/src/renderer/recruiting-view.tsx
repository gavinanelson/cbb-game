import { ClassPlan, classNeeds, plannedFor } from "./recruiting-plan.js";
import { RecruitingActivity } from "./recruiting-activity.js";
import { alternativesFor } from "./recruiting-race.js";
import {
  boardReminder,
  OFFSEASON_RECRUITING_WAVES,
  recruitingLists,
  recruitingWaveState,
  visitStatus,
  weekWarning
} from "./recruiting-week.js";
import { usePhone } from "./phone-navigation.js";
import {
  RecruitingFilters,
  hasFilters,
  regionName
} from "./recruiting-filters.js";
import { PhoneRecruiting } from "./phone-recruiting.js";
import {
  CONTRACT_VERSION,
  type ProgramRosterView,
  type LoadRecruitingBoardRequest,
  type RecruitingBoardQuery,
  type RecruitingBoardView,
  type RecruitingCommandResult,
  type RecruitingProspectView
} from "@cbb/contracts";
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent
} from "react";

import {
  CommandConfirmationDialog,
  RouteState,
  type CommandStatusState
} from "./command-state.js";
import { RatingBadge } from "./data-grammar.js";
import { PlayerIdentity } from "./identity-system.js";
import {
  Dossier,
  courtRoles,
  fullName,
  money,
  owner,
  poolName,
  recap,
  leadText,
  topics,
  type RecruitAction
} from "./recruiting-dossier.js";
import { createRendererRequestId } from "./request-id.js";

type RecruitingStatus = "loading" | "empty" | "ready" | "busy" | "error";
export type RecruitingDesk = NonNullable<RecruitingBoardQuery["desk"]>;
type RecruitingPosition = RecruitingProspectView["position"];
export type RecruitingRatingBand =
  "liability" | "below-average" | "rotation" | "starter" | "impact" | "elite";
interface Confirmation {
  kicker?: string;
  title: string;
  description: string;
  confirmLabel: string;
  subject: string;
  run: () => Promise<void>;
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
  desk: RecruitingDesk,
  programId: string
): boolean {
  if (desk === "visits") {
    return (
      prospect.scheduledVisits.length > 0 || prospect.completedVisits.length > 0
    );
  }
  if (desk === "commitments")
    return (
      prospect.committedTo?.id === programId &&
      hasCommitment(prospect.commitmentStatus)
    );
  if (desk === "targets") return prospect.onBoard;
  if (desk === "offers") return !!prospect.offer?.pending;
  if (desk === "recap") return !!prospect.change?.week;
  return true;
}

export function recruitingDeadlineSummary(
  currentWeek: number,
  pool: RecruitingProspectView["pool"],
  actual?: number
): RecruitingDeadlineSummary {
  const deadlineWeek =
    actual ?? (pool === "transfer-portal" ? 3 : OFFSEASON_RECRUITING_WAVES);
  const weeksRemaining = Math.max(0, deadlineWeek - currentWeek);
  const label =
    weeksRemaining === 0
      ? "Deadline reached"
      : weeksRemaining === 1
        ? "Final wave"
        : `${weeksRemaining} waves remain`;
  return { deadlineWeek, label, weeksRemaining };
}

export function recruitingClassConstruction(
  prospects: readonly RecruitingProspectView[],
  programId: string
): RecruitingClassPositionSummary[] {
  return recruitingPositions.map((position) => {
    const pool = prospects.filter((prospect) => prospect.position === position);
    return {
      boardCount: pool.filter((prospect) => prospect.onBoard).length,
      commitmentCount: pool.filter((prospect) =>
        recruitingDeskMatches(prospect, "commitments", programId)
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
    seniorCount: players.filter(
      (player) =>
        player.classYear === "senior" || player.classYear === "graduate"
    ).length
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

export function recruitingEntry(prospectId?: string): {
  planning: boolean;
  query: RecruitingBoardQuery;
} {
  // Keep Targets ready behind the plan, including saves without an outlook.
  return prospectId
    ? { planning: false, query: { desk: "board", focus: prospectId } }
    : { planning: true, query: { desk: "targets", sort: "priority" } };
}

export function RecruitingView({
  programId,
  roster,
  onAdvance,
  calendarDay,
  initialProspectId,
  onReturnToFinances
}: {
  initialProspectId?: string | undefined;
  onReturnToFinances?: (() => void) | undefined;
  onAdvance?: () => void;
  calendarDay?: number | undefined;
  programId?: string | undefined;
  roster?: ProgramRosterView | undefined;
}): React.JSX.Element {
  const phone = usePhone();
  const pageSize = phone ? 40 : RECRUITING_INITIAL_PAGE_LIMIT;
  const [status, setStatus] = useState<RecruitingStatus>("loading");
  const [board, setBoard] = useState<RecruitingBoardView>();
  const [loadedProspects, setLoadedProspects] = useState<
    RecruitingProspectView[]
  >([]);
  const [message, setMessage] = useState("Loading the recruiting board…");
  const [search, setSearch] = useState("");
  const entry = recruitingEntry(initialProspectId);
  const [query, setQuery] = useState(entry.query);
  const priorLists = useRef<
    Partial<Record<RecruitingDesk, RecruitingBoardQuery>>
  >({});
  const [selectedId, setSelectedId] = useState<string | undefined>(
    initialProspectId
  );
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation>();
  const [planning, setPlanning] = useState(entry.planning);
  const [searching, setSearching] = useState(false);
  const [offset, setOffset] = useState(0);
  const rowRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const requestCoordinatorRef = useRef(new RecruitingRequestCoordinator());

  async function loadBoard(loadQuery = query): Promise<void> {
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
        includeOutlook: true,
        contractVersion: CONTRACT_VERSION,
        requestId: requestId("load"),
        query: loadQuery,
        limit: pageSize
      });
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      acceptResult(result, "Recruiting board loaded from the save.");
    } catch (error) {
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      if (shouldInitializeRecruitingCycle(error, programId)) {
        setMessage("Preparing this season’s recruiting cycle…");
        try {
          await api.initializeRecruiting({
            contractVersion: CONTRACT_VERSION,
            requestId: requestId("initialize-missing-cycle"),
            programId,
            checkpointAction: "continue"
          });
          if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
          return await show(loadQuery);
        } catch (initializeError) {
          if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
          if (boundaryErrorCode(initializeError) === "conflict") {
            try {
              const recovered = await api.loadRecruitingBoard({
                includeOutlook: true,
                contractVersion: CONTRACT_VERSION,
                requestId: requestId("load-after-concurrent-initialize"),
                query: loadQuery,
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

  useEffect(() => {
    if (
      calendarDay !== undefined &&
      board?.day !== undefined &&
      calendarDay !== board.day &&
      status !== "busy"
    ) {
      void show(query);
    }
  }, [calendarDay]);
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
    setOffset(result.board.offset ?? 0);
    setSelectedId((current) =>
      result.board?.prospects.some((prospect) => prospect.playerId === current)
        ? current
        : phone
          ? undefined
          : result.board?.prospects[0]?.playerId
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
    priorLists.current = {};
    setPlanning(entry.planning);
    setQuery(entry.query);
    setSelectedId(initialProspectId);
    void loadBoard(entry.query);
    return () => requestCoordinatorRef.current.invalidate();
  }, [programId, initialProspectId]);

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
      if (!result.board) {
        acceptResult(result, "");
        return;
      }
      const targets = await api.loadRecruitingBoard({
        includeOutlook: true,
        contractVersion: CONTRACT_VERSION,
        requestId: requestId("initial-targets"),
        query,
        limit: pageSize
      });
      if (requestCoordinatorRef.current.isCurrent(ticket)) {
        acceptResult(targets, "Recruiting cycle prepared and saved.");
      }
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
        includeOutlook: true,
        contractVersion: CONTRACT_VERSION,
        requestId: requestId("load-after-budget"),
        query: { ...query, focus: selectedId },
        limit: pageSize
      });
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      acceptResult(
        reloaded,
        reloaded.board?.economyRevision === undefined
          ? "The budget changed in another action, but offers are still unavailable. Reload and try once more."
          : "Offseason budget prepared. Offers and wave decisions are now available."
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

  // Paging and filtering don't change the roster. Reuse the staff read only
  // for this exact save checkpoint, including after a recruiting-only edit.
  async function readList(
    request: LoadRecruitingBoardRequest,
    checkpoint = board?.checkpointDigest
  ) {
    const api = window.cbb!;
    if (!board?.outlook || !checkpoint)
      return api.loadRecruitingBoard({ ...request, includeOutlook: true });
    const result = await api.loadRecruitingBoard(request);
    if (!result.board) return result;
    if (
      result.board.checkpointDigest !== checkpoint ||
      result.board.day !== board.day ||
      result.board.program.id !== board.program.id ||
      result.board.seasonYear !== board.seasonYear
    ) {
      return api.loadRecruitingBoard({
        ...request,
        requestId: requestId("refresh-outlook"),
        includeOutlook: true
      });
    }
    return { ...result, board: { ...result.board, outlook: board.outlook } };
  }

  async function loadMoreProspects(): Promise<void> {
    if (board?.nextCursor === undefined || status === "busy") return;
    const authority = board;
    const ticket = requestCoordinatorRef.current.begin();
    setStatus("busy");
    setMessage("Loading more prospects…");
    try {
      const result = await readList({
        contractVersion: CONTRACT_VERSION,
        requestId: requestId("load-more"),
        cursor: authority.nextCursor,
        query,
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
    command: () => Promise<RecruitingCommandResult>,
    advance = false,
    focus = selectedId,
    assignmentOnly = false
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
      // An assignment changes only the linked player on the plan. The saved
      // response already contains all targets, even for a filtered page.
      if (
        assignmentOnly &&
        board &&
        result.board?.planTargets &&
        result.board.revision === board.revision + 1 &&
        result.board.program.id === board.program.id &&
        result.board.seasonYear === board.seasonYear &&
        result.board.day === board.day
      ) {
        setBoard({
          ...board,
          planTargets: result.board.planTargets,
          revision: result.board.revision,
          digest: result.board.digest,
          checkpointDigest: result.board.checkpointDigest
        });
        setStatus("ready");
        setMessage(label + ".");
        return;
      }
      if (advance) onAdvance?.();
      const nextQuery: RecruitingBoardQuery = advance
        ? { desk: "recap" }
        : query;
      if (advance) {
        setPlanning(false);
        setSearch("");
        setQuery(nextQuery);
      }
      if (
        advance ||
        board?.outlook ||
        Object.keys(query).length ||
        (focus && !result.board?.prospects.some((p) => p.playerId === focus))
      ) {
        try {
          const refreshed = await readList(
            {
              contractVersion: CONTRACT_VERSION,
              requestId: requestId("update-list"),
              query: { ...nextQuery, focus },
              limit: pageSize
            },
            advance ? "" : result.board?.checkpointDigest
          );
          if (requestCoordinatorRef.current.isCurrent(ticket))
            acceptResult(refreshed, label + ".");
        } catch {
          if (requestCoordinatorRef.current.isCurrent(ticket)) {
            setQuery({});
            setSearch("");
            acceptResult(result, "Saved. Could not restore the filtered list.");
          }
        }
      } else acceptResult(result, label + ".");
    } catch (error) {
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      setStatus("error");
      setMessage(recruitingErrorMessage(error));
    } finally {
      requestCoordinatorRef.current.finishMutation(ticket);
    }
  }

  async function show(next: RecruitingBoardQuery, openId?: string) {
    if (status === "busy") return;
    const ticket = requestCoordinatorRef.current.begin();
    setSearching(true);
    try {
      const result = await readList({
        contractVersion: CONTRACT_VERSION,
        requestId: requestId("search"),
        limit: pageSize,
        query: openId ? { ...next, focus: openId } : next
      });
      if (!requestCoordinatorRef.current.isCurrent(ticket)) return;
      setQuery(next);
      acceptResult(result, "");
      if (openId) {
        if (result.board?.prospects.some((p) => p.playerId === openId))
          setSelectedId(openId);
        else {
          setSelectedId(undefined);
          setMessage("This player is no longer in this class.");
        }
      } else if (phone) setSelectedId(undefined);
    } catch (error) {
      if (requestCoordinatorRef.current.isCurrent(ticket)) {
        setStatus("error");
        setMessage(recruitingErrorMessage(error));
      }
    } finally {
      if (requestCoordinatorRef.current.isCurrent(ticket)) setSearching(false);
    }
  }
  useEffect(() => {
    if (
      searching ||
      confirmation ||
      status !== "ready" ||
      search.trim() === (query.search ?? "")
    )
      return;
    const id = window.setTimeout(
      () => void show({ ...query, search: search.trim() }),
      275
    );
    return () => window.clearTimeout(id);
  }, [search, query, status, searching, confirmation]);

  const layoutRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const layout = layoutRef.current;
    if (!layout) return;
    // The budget prompt and wrapped receipts change how much room is available.
    const measure = () => {
      const available =
        window.innerHeight - layout.getBoundingClientRect().top - 16;
      layout.style.setProperty("--rc-space", Math.floor(available) + "px");
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const sibling of layout.parentElement?.children ?? []) {
      if (sibling !== layout) observer.observe(sibling);
    }
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [phone, !!board, planning, board?.economyRevision !== undefined]);

  const filtered = loadedProspects;
  const selected = resolveSelectedRecruitingProspect(filtered, selectedId);
  // Keep the selected player visible after a sort, a pitch or a week change.
  // Scrolling only this list leaves the page and dossier in place.
  useLayoutEffect(() => {
    if (!selectedId) return;
    const list = layoutRef.current?.querySelector(".rc-scroll");
    const row = list?.querySelector("tr.is-selected");
    if (!list || !row) return;
    const box = list.getBoundingClientRect();
    const header =
      list.querySelector("thead")?.getBoundingClientRect().height ?? 0;
    const bounds = row.getBoundingClientRect();
    if (bounds.top < box.top + header || bounds.bottom > box.bottom)
      list.scrollTop += bounds.top - box.top - header;
  }, [phone, selectedId, offset, query, board?.revision, planning]);

  function assign(
    target: Pick<RecruitingProspectView, "playerId" | "priority">,
    playerId: string
  ) {
    if (!board || searching || status === "busy") return;
    const player = board.outlook?.find((p) => p.playerId === playerId);
    const name =
      board.planTargets?.find((p) => p.playerId === target.playerId)?.name ??
      "Target";
    void runMutation(
      player
        ? name + " to replace " + player.firstName + " " + player.lastName
        : name + " unassigned",
      () =>
        window.cbb!.setRecruitingPriority({
          ...mutationBase("replacement"),
          playerId: target.playerId,
          priority: target.priority,
          replacement: { playerId: playerId || undefined }
        }),
      false,
      target.playerId,
      true
    );
  }

  function takeAction(
    p: RecruitingProspectView,
    a: RecruitAction,
    focus = p.playerId
  ) {
    if (!board || searching || status === "busy") return;
    const api = window.cbb!;
    const base = { ...mutationBase(a.kind), playerId: p.playerId };
    const name = fullName(p);
    const funded = {
      ...base,
      expectedEconomyRevision: board.economyRevision,
      expectedEconomyDigest: board.economyDigest
    };
    function confirm(
      title: string,
      description: string,
      confirmLabel: string,
      run: () => Promise<void>
    ) {
      setConfirmation({
        kicker:
          a.kind === "offer" ? "Review offer" : "Review recruiting decision",
        title,
        description,
        confirmLabel,
        subject: name,
        run
      });
    }
    switch (a.kind) {
      case "board":
        void runMutation(
          "Added " + name,
          () => api.addToRecruitingBoard(base),
          false,
          focus
        );
        break;
      case "remove":
        confirm(
          "Remove " + name + "?",
          "Scouting and relationship history will stay on file. This week’s spent attention will not be refunded.",
          "Remove prospect",
          () =>
            runMutation("Removed " + name, () =>
              api.removeFromRecruitingBoard(base)
            )
        );
        break;
      case "replace":
        assign(p, a.playerId);
        break;
      case "priority":
        void runMutation("Updated priority for " + name, () =>
          api.setRecruitingPriority({ ...base, priority: a.priority })
        );
        break;
      case "scout":
        void runMutation("Scouted " + name + " · 5 attention", () =>
          api.scoutRecruitingProspect(base)
        );
        break;
      case "pitch":
        void runMutation(
          "Queued pitch on " +
            topics[a.theme].toLowerCase() +
            " to " +
            name +
            " · " +
            a.points +
            " attention",
          () =>
            api.allocateRecruitingAttention({
              ...base,
              points: a.points,
              pitch: { coach: a.coach, theme: a.theme }
            })
        );
        break;
      case "visit":
        confirm(
          "Book a campus visit?",
          name +
            " · Week " +
            a.week +
            " · " +
            topics[a.theme] +
            ". Uses one of " +
            board.visitsRemaining +
            " slots. Complete the visit when due.",
          "Schedule visit",
          () =>
            runMutation("Booked " + name + " for week " + a.week, () =>
              api.scheduleRecruitingVisit({
                ...base,
                visitId:
                  "visit-" + board.revision + "-" + p.playerId.slice(-12),
                scheduledWeek: a.week,
                themes: [a.theme]
              })
            )
        );
        break;
      case "cancel":
      case "complete": {
        const cancel = a.kind === "cancel";
        confirm(
          cancel ? "Cancel campus visit?" : "Complete campus visit?",
          cancel
            ? "Return one visit slot to your program."
            : "Apply the visit to " + name + "’s recruitment.",
          cancel ? "Cancel visit" : "Complete visit",
          () =>
            runMutation(
              cancel ? "Visit slot returned" : "Completed visit for " + name,
              () =>
                api.completeRecruitingVisit({
                  ...base,
                  visitId: a.visitId,
                  cancel
                })
            )
        );
        break;
      }
      case "withdraw":
        confirm(
          "Withdraw offer?",
          "Release " +
            money(p.offer?.annualCents ?? 0) +
            " in reserved NIL and remove the offer for " +
            name +
            ".",
          "Withdraw offer",
          () =>
            runMutation("Offer withdrawn for " + name, () =>
              api.requestRecruitingOffer({ ...funded, withdraw: true })
            )
        );
        break;
      case "offer": {
        const { role, courtRole, cents, low, high } = a.draft;
        confirm(
          "Send offer to " + name + "?",
          money(cents) +
            " for one year · " +
            role.replaceAll("-", " ") +
            " · " +
            courtRoles[courtRole][0] +
            " · " +
            low +
            "–" +
            high +
            " minutes. " +
            money((board.availableCents ?? 0) - cents) +
            " remains available. The guarantee starts at signing.",
          "Send offer",
          () =>
            runMutation("Reserved " + money(cents) + " for " + name, () =>
              api.requestRecruitingOffer({
                ...funded,
                offer: {
                  agreementId:
                    "agr_rec_" +
                    board.seasonYear +
                    "_" +
                    board.revision +
                    "_" +
                    p.playerId.slice(-20),
                  institutionalAnnual: [0],
                  collectiveAnnual: [cents],
                  estimatedIndependentEndorsement: 0,
                  expectedRole: role,
                  courtRole,
                  playingTimeLow: low,
                  playingTimeHigh: high,
                  purpose: "acquisition",
                  guaranteed: true,
                  buyout: { kind: "none" },
                  coachChangeClause: { kind: "none" }
                }
              })
            )
        );
        break;
      }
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

  const busy = status === "busy" || searching;
  const ready =
    board.economyDigest !== undefined && board.economyRevision !== undefined;
  const canAdvance = board.canAdvanceWeek ?? board.phase === "offseason";
  const plan =
    board.classPlan ??
    recruitingClassConstruction(filtered, board.program.id).map((row) => ({
      position: row.position,
      commitments: row.commitmentCount,
      targets: row.boardCount,
      offers: filtered.filter(
        (p) => p.position === row.position && p.offer?.pending
      ).length
    }));
  const count = (key: "targets" | "offers" | "commitments") =>
    plan.reduce((sum, row) => sum + row[key], 0);
  const spots =
    board.vacancies === undefined
      ? undefined
      : Math.max(0, board.vacancies - count("commitments"));
  const desk = query.desk ?? "board";
  const tabs = (Object.keys(recruitingLists) as RecruitingDesk[]).map((key) => {
    const label = recruitingLists[key];
    return [
      key,
      key === "targets" || key === "offers" || key === "commitments"
        ? label + " · " + count(key)
        : label
    ] as const;
  });
  const deadline = (p: RecruitingProspectView) =>
    recruitingDeadlineSummary(board.week, p.pool, p.signingWeek).deadlineWeek;
  const total = board.matchingCount ?? board.totalProspectCount;
  const advance = () => {
    const expectedEconomyRevision = board.economyRevision;
    const expectedEconomyDigest = board.economyDigest;
    if (
      expectedEconomyRevision === undefined ||
      expectedEconomyDigest === undefined ||
      !canAdvance
    )
      return;
    const warning = weekWarning(board, (board.day ?? 0) + 7, board.day ?? 0);
    const waveState = recruitingWaveState(board);
    const nextWave = Math.min(waveState.wave + 1, waveState.total);
    setConfirmation({
      subject: board.seasonYear + " offseason recruiting",
      title: waveState.isFinalWave
        ? "Finish offseason recruiting?"
        : `Advance to Wave ${nextWave}?`,
      description:
        (waveState.isFinalWave
          ? `Resolve Wave ${waveState.wave} of ${waveState.total} and finalize signings for every program.`
          : `Advance from Wave ${waveState.wave} to Wave ${nextWave} of ${waveState.total}. This resolves visits, commitments, and rival offers for every program.`) +
        (warning ? " " + warning : ""),
      confirmLabel: waveState.isFinalWave
        ? "Finish offseason recruiting"
        : `Advance to Wave ${nextWave}`,
      run: () =>
        runMutation(
          waveState.isFinalWave
            ? "Offseason recruiting complete"
            : `Wave ${nextWave} of ${waveState.total} open`,
          () =>
            window.cbb!.advanceRecruitingWeek({
              ...mutationBase("advance-week"),
              expectedEconomyRevision,
              expectedEconomyDigest
            }),
          true
        )
    });
  };
  const dialog = confirmation && (
    <CommandConfirmationDialog
      returnFocusRef={returnFocusRef}
      busy={busy}
      kicker={confirmation.kicker}
      subject={confirmation.subject}
      title={confirmation.title}
      confirmLabel={confirmation.confirmLabel}
      cancelLabel={
        phone
          ? "Cancel"
          : confirmation.confirmLabel === "Remove prospect"
            ? "Keep on board"
            : "Keep current recruiting state"
      }
      description={confirmation.description}
      onCancel={() => setConfirmation(undefined)}
      onConfirm={() =>
        void confirmation.run().finally(() => setConfirmation(undefined))
      }
    />
  );
  function findAlternatives() {
    if (selected) switchDesk("board", alternativesFor(selected));
  }
  const outlook = board.outlook?.length ? classNeeds(board) : undefined;
  const planPanel =
    planning && outlook ? (
      <ClassPlan
        b={board}
        busy={busy}
        assign={assign}
        find={(player) =>
          switchDesk("board", {
            desk: "board",
            race: "untargeted",
            position: player.position,
            sort: "interest"
          })
        }
        open={(id) => {
          setPlanning(false);
          priorLists.current[desk] = query;
          setSearch("");
          void show({ desk: "board" }, id);
        }}
      />
    ) : null;
  if (phone)
    return (
      <>
        <PhoneRecruiting
          classPlan={planPanel}
          openPlan={() => setPlanning(true)}
          initialProspectId={initialProspectId}
          onReturnToFinances={onReturnToFinances}
          findAlternatives={findAlternatives}
          switchTab={switchDesk}
          board={board}
          prospects={filtered}
          selected={selected}
          select={(id) => {
            setSelectedId(id);
            if (status === "ready") setMessage("");
          }}
          addTarget={(p, focus) => {
            if (selectedId !== p.playerId) setSelectedId(undefined);
            takeAction(p, { kind: "board" }, focus);
          }}
          query={query}
          search={search}
          setSearch={setSearch}
          filter={(next) => void show(next)}
          offset={offset}
          more={() => void loadMoreProspects()}
          busy={busy}
          error={status === "error"}
          message={message}
          budgetReady={ready}
          canAdvance={canAdvance}
          openSpots={spots}
          coverage={
            selected && recruitingRosterCoverage(roster, selected.position)
          }
          needs={
            outlook
              ? outlook.flatMap((row) =>
                  row.need ? [row.position + " ×" + row.need] : []
                )
              : plan.flatMap((row) => {
                  const need =
                    (recruitingRosterCoverage(roster, row.position)
                      ?.seniorCount ?? 0) - row.commitments;
                  return need > 0 ? [row.position + " ×" + need] : [];
                })
          }
          initialize={() => void initializeRecruitingBudget()}
          reload={() => void show(query)}
          advance={advance}
          deadline={selected ? deadline(selected) : 0}
          act={(action) => {
            if (selected) takeAction(selected, action);
          }}
        />
        {dialog}
      </>
    );
  function switchDesk(next: RecruitingDesk, override?: RecruitingBoardQuery) {
    setPlanning(false);
    if (next === desk && !override) return;
    priorLists.current[desk] = query;
    const destination: RecruitingBoardQuery = override ??
      priorLists.current[next] ?? {
        desk: next,
        sort:
          next === "targets"
            ? "priority"
            : next === "visits"
              ? "deadline"
              : "rank"
      };
    setSearch(destination.search ?? "");
    void show(destination);
  }
  return (
    <>
      {initialProspectId && onReturnToFinances && (
        <button
          type="button"
          className="text-button"
          disabled={busy}
          onClick={onReturnToFinances}
        >
          ‹ Finances
        </button>
      )}
      <section
        className="rc-office recruiting-workspace"
        aria-label="Recruiting board"
        onClickCapture={(event) => {
          if (event.target instanceof Element)
            returnFocusRef.current = event.target.closest("button");
        }}
        inert={!!confirmation}
        aria-busy={busy}
      >
        <div className="rc-summary">
          <div>
            <small>Incoming class</small>
            <strong>
              {board.phase !== "offseason"
                ? `${board.seasonYear + 1} · Offseason only`
                : recruitingWaveState(board).complete
                  ? `${board.seasonYear + 1} · Waves complete`
                  : `${board.seasonYear + 1} · Wave ${recruitingWaveState(board).wave} of ${recruitingWaveState(board).total}`}
            </strong>
          </div>
          <div>
            <small>Open spots</small>
            <strong>
              {spots ?? "—"}
              {board.vacancies !== undefined ? " / " + board.vacancies : ""}
            </strong>
          </div>
          {board.phase === "offseason" && (
            <>
              <div>
                <small>Wave points left</small>
                <strong>
                  {board.attentionRemaining} / {board.weeklyAttentionBudget}
                </strong>
              </div>
              <div>
                <small>Visits left</small>
                <strong>{board.visitsRemaining}</strong>
              </div>
            </>
          )}
          <div>
            <small>NIL available</small>
            <strong>
              {ready && board.availableCents !== undefined
                ? money(board.availableCents)
                : "—"}
            </strong>
          </div>
          <div role="status" className="rc-week-summary">
            {board.phase !== "offseason"
              ? `Recruiting runs in ${OFFSEASON_RECRUITING_WAVES} offseason waves after the tournament.`
              : boardReminder(board)}
          </div>
          {board.phase === "offseason" && canAdvance ? (
            <div className="recruiting-scorebar__action">
              <button
                className="rc-primary"
                aria-describedby={ready ? undefined : "rc-week-note"}
                disabled={!ready || busy}
                onClick={advance}
              >
                {recruitingWaveState(board).isFinalWave
                  ? "Finish offseason recruiting"
                  : `Advance to Wave ${recruitingWaveState(board).wave + 1}`}
              </button>
            </div>
          ) : (
            <span className="rc-calendar">
              {board.phase === "offseason"
                ? "Offseason waves complete. Advance the calendar to tip off."
                : "Next recruiting waves open in the offseason."}
            </span>
          )}
        </div>
        {!ready && board.phase === "offseason" && (
          <div className="rc-gate" data-recruiting-onboarding="">
            <span id="rc-week-note">
              Enable your budget for offers and offseason wave decisions. Your
              current board will remain intact.
            </span>
            <button
              onClick={() => void initializeRecruitingBudget()}
              disabled={busy}
            >
              Enable recruiting budget
            </button>
          </div>
        )}
        <div className="rc-plan" aria-label="Class plan">
          <div>
            <strong>Roster needs</strong>
            <small>
              {ready
                ? money(board.reservedCents ?? 0) + " reserved"
                : "Projected openings"}
            </small>
          </div>
          {plan.map((row) => {
            const coverage = recruitingRosterCoverage(roster, row.position);
            const forecast = outlook?.find((o) => o.position === row.position);
            const leaving = forecast?.leaving ?? coverage?.seniorCount;
            const need =
              leaving === undefined
                ? undefined
                : Math.max(0, leaving - row.commitments);
            return (
              <button
                key={row.position}
                aria-pressed={query.position === row.position}
                disabled={busy}
                onClick={() => {
                  switchDesk("board", {
                    position:
                      desk === "board" && query.position === row.position
                        ? undefined
                        : row.position,
                    sort: "interest",
                    desk: "board"
                  });
                }}
              >
                <strong>{row.position}</strong>{" "}
                {need === undefined
                  ? row.targets + " targets"
                  : need > 0
                    ? "Need " + need
                    : forecast?.risk
                      ? forecast.risk + " at risk"
                      : "Covered"}
                <small>
                  {coverage
                    ? coverage.currentCount +
                      " now · " +
                      leaving +
                      " leaving · "
                    : ""}
                  {row.commitments}{" "}
                  {row.commitments === 1 ? "commit" : "commits"}
                </small>
              </button>
            );
          })}
        </div>
        <nav aria-label="Recruiting views" className="rc-tabs">
          {tabs.map(([key, label]) => (
            <Fragment key={key}>
              <button
                aria-pressed={!planPanel && desk === key}
                disabled={busy}
                onClick={() => switchDesk(key)}
              >
                {label}
              </button>
              {key === "targets" && outlook && (
                <button
                  disabled={busy}
                  aria-pressed={!!planPanel}
                  onClick={() => setPlanning(true)}
                >
                  Class Plan
                </button>
              )}
            </Fragment>
          ))}
        </nav>
        <div
          data-command-state={recruitingCommandState(status, message)}
          role={status === "error" ? "alert" : "status"}
          className="rc-receipt"
        >
          {searching ? (
            "Searching the class…"
          ) : status === "error" ? (
            <>
              {message}{" "}
              <button onClick={() => void show(query)}>Reload board</button>
            </>
          ) : message &&
            message !== "Recruiting board loaded from the save." ? (
            message
          ) : planPanel ? null : desk === "recap" ? (
            "Week " +
            (board.recapFromWeek ?? Math.max(0, board.week - 1)) +
            " to " +
            board.week +
            " · Decisions and changes in school rank. Select a player to follow up."
          ) : desk === "commitments" ? (
            "Verbal commitments can change until signing. Enrolled players join next season."
          ) : desk === "visits" ? (
            "Complete visits when due to gain interest. Cancel a scheduled visit to recover its slot."
          ) : desk === "offers" ? (
            "Pending offers reserve NIL. Signing makes the guarantee binding. Withdraw an offer to release the funds."
          ) : null}
        </div>
        {planPanel ?? (
          <div
            ref={layoutRef}
            className={"rc-layout" + (selected ? "" : " rc-full")}
          >
            <div className="rc-list">
              <RecruitingFilters
                query={query}
                search={search}
                setSearch={setSearch}
                filter={(next) => void show(next)}
                busy={busy}
                budgetReady={ready}
              />
              <div className="rc-count recruiting-page-window">
                <strong>
                  {desk === "board"
                    ? "Recruiting board"
                    : tabs.find(([key]) => key === desk)?.[1]}
                </strong>
                <span>
                  {filtered.length
                    ? "Rows " +
                      (offset + 1) +
                      "–" +
                      (offset + filtered.length) +
                      " of " +
                      total.toLocaleString("en-US")
                    : "No matches"}
                  {total > 0 && total === filtered.length && offset === 0
                    ? " · Every prospect is loaded"
                    : ""}
                </span>
                {offset > 0 && (
                  <button disabled={busy} onClick={() => void show(query)}>
                    First page
                  </button>
                )}
              </div>
              <div className="rc-scroll" key={JSON.stringify(query)}>
                <table className="rc-table recruiting-board-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Prospect</th>
                      <th>Eval</th>
                      <th>Race</th>
                      <th>
                        {desk === "recap"
                          ? "Weekly change"
                          : desk === "visits"
                            ? "Visit"
                            : desk === "offers"
                              ? "NIL"
                              : desk === "commitments"
                                ? "Commitment"
                                : "Recruitment"}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((p, i) => {
                      const current = p.playerId === selected?.playerId;
                      const week = deadline(p);
                      const visit = visitStatus(p, board);
                      return (
                        <tr
                          key={p.playerId}
                          className={current ? "is-selected" : undefined}
                          onClick={
                            busy ? undefined : () => setSelectedId(p.playerId)
                          }
                        >
                          <td>{p.nationalRank}</td>
                          <th scope="row">
                            <button
                              disabled={busy}
                              ref={(el) => {
                                rowRefs.current[i] = el;
                              }}
                              className="recruiting-prospect-identity"
                              aria-current={current ? "true" : undefined}
                              onKeyDown={(e) => rowKeyDown(e, i, p)}
                            >
                              <PlayerIdentity
                                role="prospect"
                                identityKey={p.playerId}
                                badge={p.position}
                                name={fullName(p)}
                                detail={
                                  p.position +
                                  " #" +
                                  p.positionRank +
                                  " · " +
                                  poolName[p.pool] +
                                  " · " +
                                  regionName(p.originRegion)
                                }
                              />
                              <small>
                                {p.archetype} · {"★".repeat(p.stars)}{" "}
                                {(p.publicGrade / 10).toFixed(1)} · NIL{" "}
                                {money(p.marketCents)}
                              </small>
                            </button>
                          </th>
                          <td>
                            <RatingBadge
                              label="Evaluation"
                              value={overall(p.overallEstimate)}
                            />
                            <small>{p.scouted ? "Scouted" : "Public"}</small>
                          </td>
                          <td>
                            #{p.standing}
                            <small>{leadText(p)}</small>
                            <small>
                              You {p.interestScore}
                              {p.pendingInterest
                                ? " · +" + p.pendingInterest + " pending"
                                : ""}
                            </small>
                            {plannedFor(board, p.playerId) && (
                              <small>
                                For {plannedFor(board, p.playerId)?.lastName}
                              </small>
                            )}
                          </td>
                          <td>
                            {desk === "recap" ? (
                              <>
                                {recap(p, board)}
                                <small>
                                  {visit === "Visit due"
                                    ? visit
                                    : p.committedTo
                                      ? owner(p, board)
                                      : "Signs W" + week}
                                </small>
                              </>
                            ) : desk === "visits" ? (
                              <>
                                {visit}
                                <small>
                                  {p.completedVisits.length} completed
                                </small>
                              </>
                            ) : desk === "offers" && p.offer ? (
                              <>
                                {money(p.offer.annualCents)}
                                <small>
                                  {p.offer.low}–{p.offer.high} min
                                </small>
                              </>
                            ) : desk === "targets" || desk === "board" ? (
                              <RecruitingActivity
                                p={p}
                                board={board}
                                spots={spots}
                                classList={desk === "board"}
                                desktopDeadline={week}
                              />
                            ) : (
                              <>
                                {owner(p, board)}
                                <small>{p.commitmentStatus}</small>
                              </>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {!filtered.length && (
                  <div className="rc-empty">
                    {hasFilters(query)
                      ? "No prospects match these filters."
                      : desk === "recap"
                        ? "Advance a week to see results for your targets."
                        : desk === "commitments"
                          ? "No commitments to your school yet."
                          : desk === "visits"
                            ? "Schedule a visit from a prospect’s dossier."
                            : desk === "offers"
                              ? "No outstanding offers."
                              : desk === "board"
                                ? "No players in this class yet."
                                : "Find players in the class to build your target list."}
                    {hasFilters(query) ? (
                      <button
                        disabled={busy}
                        onClick={() => {
                          setSearch("");
                          void show({
                            desk,
                            sort: query.sort,
                            reverse: query.reverse
                          });
                        }}
                      >
                        Clear filters
                      </button>
                    ) : (
                      desk !== "board" && (
                        <button
                          disabled={busy}
                          onClick={() =>
                            switchDesk(
                              desk === "visits" || desk === "offers"
                                ? "targets"
                                : "board"
                            )
                          }
                        >
                          {desk === "visits" || desk === "offers"
                            ? "View targets"
                            : "Explore class"}
                        </button>
                      )
                    )}
                  </div>
                )}
                {board.nextCursor && (
                  <button
                    className="rc-more"
                    onClick={() => void loadMoreProspects()}
                    disabled={busy}
                  >
                    Load next {board.pageLimit}
                  </button>
                )}
              </div>
            </div>
            {selected && (
              <Dossier
                findAlternatives={findAlternatives}
                key={selected.playerId + "-" + board.week}
                p={selected}
                b={board}
                openSpots={spots}
                deadline={deadline(selected)}
                busy={busy}
                act={(a) => takeAction(selected, a)}
                close={() => {
                  setSelectedId(undefined);
                  rowRefs.current[filtered.indexOf(selected)]?.focus();
                }}
              />
            )}
          </div>
        )}
      </section>
      {dialog}
    </>
  );
}
