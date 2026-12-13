import { usePhone } from "./phone-navigation.js";
import type {
  ProgramRosterView,
  RotationAssignmentInput
} from "@cbb/contracts";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent
} from "react";

import {
  roster,
  type PlayerPreview,
  type PreviewAction,
  type PreviewState
} from "./preview-model.js";
import { CommandConfirmationDialog } from "./command-state.js";
import { RatingBadge } from "./data-grammar.js";
import { CharacterAvatar } from "./identity-system.js";

const POSITION_ORDER = [
  "pointGuard",
  "shootingGuard",
  "smallForward",
  "powerForward",
  "center"
] as const;

type PositionId = (typeof POSITION_ORDER)[number];
type WorkspaceView = "timeline" | "minutes" | "lineups";

interface RotationPlayer {
  id: string;
  number: string;
  name: string;
  position: string;
  classYear: string;
  overall: number;
  role: string;
  archetype: string;
  availabilityLabel: string;
  maxMinutes: number;
  available: boolean;
  compatiblePositions: ReadonlyArray<PositionId>;
}

interface RotationStint {
  id: string;
  playerId: string;
  start: number;
  end: number;
}

interface RotationLane {
  position: PositionId;
  stints: RotationStint[];
}

interface LineupSegment {
  key: string;
  start: number;
  end: number;
  playerIds: string[];
}

interface ChangeNotice {
  message: string;
  tone: "neutral" | "warning" | "success";
}

interface RotationManagementWorkspaceProps {
  state: PreviewState;
  dispatch: Dispatch<PreviewAction>;
  authoritativeRoster?: ProgramRosterView;
  starterSlots?: ReadonlyMap<string, string>;
  onSaveRotation?: (assignments: RotationAssignmentInput[]) => Promise<void>;
}

interface BoundaryDrag {
  laneIndex: number;
  boundaryIndex: number;
  pointerId: number;
  rect: DOMRect;
  origin: RotationLane[];
}

const POSITION_LABELS: Record<PositionId, string> = {
  pointGuard: "PG",
  shootingGuard: "SG",
  smallForward: "SF",
  powerForward: "PF",
  center: "C"
};

const DEMO_COMPATIBILITY: Record<string, ReadonlyArray<PositionId>> = {
  "marcus-cole": ["pointGuard", "shootingGuard"],
  "darius-morris": ["pointGuard", "shootingGuard"],
  "andres-reyes": ["pointGuard", "shootingGuard"],
  "tariq-benton": ["shootingGuard", "smallForward"],
  "eli-kline": ["smallForward", "powerForward"],
  "noah-ford": ["smallForward", "powerForward", "center"],
  "caleb-shaw": ["powerForward", "center"],
  "jalen-okafor": ["center"],
  "luca-wynn": ["smallForward", "powerForward"],
  "owen-hart": ["pointGuard", "shootingGuard"]
};

const DEMO_TIMELINE: RotationLane[] = [
  {
    position: "pointGuard",
    stints: [
      stint("pg-1", "marcus-cole", 0, 14),
      stint("pg-2", "darius-morris", 14, 26),
      stint("pg-3", "marcus-cole", 26, 40)
    ]
  },
  {
    position: "shootingGuard",
    stints: [
      stint("sg-1", "andres-reyes", 0, 12),
      stint("sg-2", "tariq-benton", 12, 19),
      stint("sg-3", "marcus-cole", 19, 25),
      stint("sg-4", "andres-reyes", 25, 40)
    ]
  },
  {
    position: "smallForward",
    stints: [
      stint("sf-1", "tariq-benton", 0, 12),
      stint("sf-2", "eli-kline", 12, 19),
      stint("sf-3", "tariq-benton", 19, 28),
      stint("sf-4", "darius-morris", 28, 34),
      stint("sf-5", "eli-kline", 34, 40)
    ]
  },
  {
    position: "powerForward",
    stints: [
      stint("pf-1", "noah-ford", 0, 13),
      stint("pf-2", "caleb-shaw", 13, 19),
      stint("pf-3", "eli-kline", 19, 28),
      stint("pf-4", "noah-ford", 28, 40)
    ]
  },
  {
    position: "center",
    stints: [
      stint("c-1", "jalen-okafor", 0, 10),
      stint("c-2", "caleb-shaw", 10, 13),
      stint("c-3", "jalen-okafor", 13, 19),
      stint("c-4", "caleb-shaw", 19, 26),
      stint("c-5", "jalen-okafor", 26, 40)
    ]
  }
];

function stint(
  id: string,
  playerId: string,
  start: number,
  end: number
): RotationStint {
  return { id, playerId, start, end };
}

function cloneLanes(lanes: ReadonlyArray<RotationLane>): RotationLane[] {
  return lanes.map((lane) => ({
    position: lane.position,
    stints: lane.stints.map((item) => ({ ...item }))
  }));
}

function serializeLanes(lanes: ReadonlyArray<RotationLane>): string {
  return JSON.stringify(
    lanes.map((lane) => ({
      position: lane.position,
      stints: lane.stints.map(({ playerId, start, end }) => ({
        playerId,
        start,
        end
      }))
    }))
  );
}

function initials(name: string): string {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function shortPlayerName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2) return name;
  return `${parts[0]?.[0] ?? ""}. ${parts.at(-1) ?? ""}`;
}

function classYearLabel(value: string): string {
  const labels: Record<string, string> = {
    freshman: "Fr",
    sophomore: "So",
    junior: "Jr",
    senior: "Sr",
    graduate: "Gr"
  };
  return labels[value.toLowerCase()] ?? value.slice(0, 2);
}

function previewPlayer(player: PlayerPreview): RotationPlayer {
  return {
    id: player.id,
    number: player.number,
    name: player.name,
    position: player.position,
    classYear: classYearLabel(player.classYear),
    overall: player.overall,
    role: player.role,
    archetype: player.archetype,
    availabilityLabel: player.availabilityLabel,
    maxMinutes: player.maxMinutes,
    available: player.availability !== "ineligible",
    compatiblePositions:
      DEMO_COMPATIBILITY[player.id] ?? positionFromPreview(player.position)
  };
}

function positionFromPreview(position: string): ReadonlyArray<PositionId> {
  if (position === "PG") return ["pointGuard"];
  if (position === "SG") return ["shootingGuard"];
  if (position === "SF") return ["smallForward"];
  if (position === "PF") return ["powerForward"];
  if (position === "C") return ["center"];
  if (position === "G") return ["pointGuard", "shootingGuard"];
  return ["smallForward", "powerForward"];
}

function authoritativePlayer(
  player: ProgramRosterView["players"][number],
  assignedMinutes: number
): RotationPlayer {
  const available =
    player.canCompete &&
    player.eligibility === "eligible" &&
    player.availability !== "out";
  const compatiblePositions = [
    player.primaryPosition,
    ...player.secondaryPositions
  ].filter(
    (position, index, positions) => positions.indexOf(position) === index
  );
  return {
    id: player.id,
    number: player.jerseyNumber,
    name: `${player.firstName} ${player.lastName}`,
    position: POSITION_LABELS[player.primaryPosition],
    classYear: classYearLabel(player.classYear),
    overall: player.overall,
    role:
      assignedMinutes >= 28
        ? "Starter"
        : assignedMinutes > 0
          ? "Rotation"
          : "Depth",
    archetype: `${POSITION_LABELS[player.primaryPosition]} · ${player.heightInches >= 80 ? "frontcourt" : "perimeter"}`,
    availabilityLabel: !available
      ? "Unavailable"
      : player.availability === "limited"
        ? "Limited"
        : "Available",
    maxMinutes: player.availability === "limited" ? assignedMinutes : 40,
    available,
    compatiblePositions
  };
}

function workspacePlayers(
  authoritativeRoster: ProgramRosterView | undefined
): RotationPlayer[] {
  if (authoritativeRoster === undefined) {
    return roster.map(previewPlayer);
  }
  const totals = new Map(
    authoritativeRoster.assignments.map((assignment) => [
      assignment.playerId,
      assignment.totalMinutes
    ])
  );
  return authoritativeRoster.players.map((player) =>
    authoritativePlayer(player, totals.get(player.id) ?? 0)
  );
}

function buildAuthoritativeTimeline(
  rosterView: ProgramRosterView
): RotationLane[] {
  const occupied = Array.from({ length: 40 }, () => new Set<string>());

  return POSITION_ORDER.map((position, laneIndex) => {
    const sequence = rosterView.assignments.flatMap((assignment) => {
      const minutes =
        assignment.positionMinutes.find((item) => item.position === position)
          ?.minutes ?? 0;
      return Array<string>(minutes).fill(assignment.playerId);
    });
    while (sequence.length < 40) sequence.push("unassigned");
    sequence.length = 40;

    let best = sequence;
    let bestConflicts = Number.POSITIVE_INFINITY;
    for (let offset = 0; offset < 40; offset += 1) {
      const candidate = sequence.map(
        (_, minute) => sequence[(minute + offset) % 40] ?? "unassigned"
      );
      const conflicts = candidate.reduce(
        (total, playerId, minute) =>
          total + (occupied[minute]?.has(playerId) === true ? 1 : 0),
        0
      );
      if (conflicts < bestConflicts) {
        best = candidate;
        bestConflicts = conflicts;
      }
    }
    best.forEach((playerId, minute) => occupied[minute]?.add(playerId));
    return {
      position,
      stints: compressLane(best, `${laneIndex}`)
    };
  });
}

function compressLane(
  playerIds: ReadonlyArray<string>,
  prefix: string
): RotationStint[] {
  const stints: RotationStint[] = [];
  let start = 0;
  for (let minute = 1; minute <= playerIds.length; minute += 1) {
    if (minute === playerIds.length || playerIds[minute] !== playerIds[start]) {
      stints.push(
        stint(
          `${prefix}-${stints.length}-${playerIds[start] ?? "empty"}`,
          playerIds[start] ?? "unassigned",
          start,
          minute
        )
      );
      start = minute;
    }
  }
  return stints;
}

function buildInitialLanes(
  authoritativeRoster: ProgramRosterView | undefined
): RotationLane[] {
  return authoritativeRoster === undefined
    ? cloneLanes(DEMO_TIMELINE)
    : buildAuthoritativeTimeline(authoritativeRoster);
}

function expandLanes(lanes: ReadonlyArray<RotationLane>): string[][] {
  return lanes.map((lane) => {
    const minutes = Array<string>(40).fill("unassigned");
    for (const item of lane.stints) {
      for (let minute = item.start; minute < item.end; minute += 1) {
        minutes[minute] = item.playerId;
      }
    }
    return minutes;
  });
}

function lanesFromGrid(
  grid: ReadonlyArray<ReadonlyArray<string>>
): RotationLane[] {
  return POSITION_ORDER.map((position, index) => ({
    position,
    stints: compressLane(grid[index] ?? [], `${position}-${Date.now()}`)
  }));
}

function minuteTotals(
  lanes: ReadonlyArray<RotationLane>,
  players: ReadonlyArray<RotationPlayer>
): Record<string, number> {
  const totals = Object.fromEntries(players.map((player) => [player.id, 0]));
  for (const lane of lanes) {
    for (const item of lane.stints) {
      totals[item.playerId] =
        (totals[item.playerId] ?? 0) + item.end - item.start;
    }
  }
  return totals;
}

function positionTotalsForPlayer(
  lanes: ReadonlyArray<RotationLane>,
  playerId: string
): Array<{ position: PositionId; minutes: number }> {
  return lanes.flatMap((lane) => {
    const minutes = lane.stints.reduce(
      (sum, item) =>
        sum + (item.playerId === playerId ? item.end - item.start : 0),
      0
    );
    return minutes > 0 ? [{ position: lane.position, minutes }] : [];
  });
}

function lineupSegments(lanes: ReadonlyArray<RotationLane>): LineupSegment[] {
  const grid = expandLanes(lanes);
  const segments: LineupSegment[] = [];
  let start = 0;
  for (let minute = 1; minute <= 40; minute += 1) {
    const previous = grid.map((lane) => lane[start] ?? "unassigned");
    const current = grid.map((lane) => lane[minute] ?? "unassigned");
    if (
      minute === 40 ||
      previous.some((playerId, index) => playerId !== current[index])
    ) {
      segments.push({
        key: `${start}-${minute}-${previous.join("-")}`,
        start,
        end: minute,
        playerIds: previous
      });
      start = minute;
    }
  }
  return segments;
}

function sharedMinutes(
  segments: ReadonlyArray<LineupSegment>,
  playerId: string
): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const segment of segments) {
    if (!segment.playerIds.includes(playerId)) continue;
    for (const teammateId of segment.playerIds) {
      if (teammateId !== playerId) {
        totals[teammateId] =
          (totals[teammateId] ?? 0) + segment.end - segment.start;
      }
    }
  }
  return totals;
}

function assignmentsFromLanes(
  lanes: ReadonlyArray<RotationLane>,
  players: ReadonlyArray<RotationPlayer>
): RotationAssignmentInput[] {
  return players.flatMap((player) => {
    const positionMinutes = positionTotalsForPlayer(lanes, player.id);
    return positionMinutes.length > 0
      ? [{ playerId: player.id, positionMinutes }]
      : [];
  });
}

export function exchangeRotation(
  lanes: readonly RotationLane[],
  first: string,
  second: string
) {
  return lanes.map((lane) => ({
    ...lane,
    stints: lane.stints.map((item) => ({
      ...item,
      playerId:
        item.playerId === first
          ? second
          : item.playerId === second
            ? first
            : item.playerId
    }))
  }));
}

function validateTimeline(
  lanes: ReadonlyArray<RotationLane>,
  players: ReadonlyArray<RotationPlayer>
): string[] {
  const issues: string[] = [];
  const playerById = new Map(players.map((player) => [player.id, player]));
  const grid = expandLanes(lanes);

  for (const lane of lanes) {
    const covered = lane.stints.reduce(
      (sum, item) => sum + item.end - item.start,
      0
    );
    if (covered !== 40) {
      issues.push(
        `${POSITION_LABELS[lane.position]} covers ${covered} of 40 minutes.`
      );
    }
    for (const item of lane.stints) {
      const player = playerById.get(item.playerId);
      if (player === undefined || !player.available) {
        issues.push(
          `${player?.name ?? "An unassigned player"} cannot enter the rotation.`
        );
      } else if (!player.compatiblePositions.includes(lane.position)) {
        issues.push(
          `${player.name} is outside his listed ${POSITION_LABELS[lane.position]} coverage.`
        );
      }
    }
  }

  for (let minute = 0; minute < 40; minute += 1) {
    const onFloor = grid.map((lane) => lane[minute] ?? "unassigned");
    if (new Set(onFloor).size !== 5) {
      issues.push(`One player is assigned twice at minute ${minute + 1}.`);
      break;
    }
  }

  const totals = minuteTotals(lanes, players);
  for (const player of players) {
    if ((totals[player.id] ?? 0) > player.maxMinutes) {
      issues.push(
        `${player.name} exceeds his ${player.maxMinutes}-minute limit.`
      );
    }
  }
  return [...new Set(issues)];
}

function roleTarget(player: RotationPlayer): number {
  const role = player.role.toLowerCase();
  if (role.includes("lead") || role.includes("starting") || role === "starter")
    return 30;
  if (role.includes("sixth")) return 22;
  if (role.includes("rotation")) return 18;
  if (role.includes("reserve")) return 12;
  return 0;
}

function roleStatus(
  player: RotationPlayer,
  minutes: number
): { label: string; reason: string } {
  const target = roleTarget(player);
  if (target === 0 && minutes === 0) {
    return {
      label: "Aligned",
      reason: "No rotation role is currently promised."
    };
  }
  const difference = minutes - target;
  if (difference >= -2) {
    return {
      label: "Satisfied",
      reason: `${minutes}m supports his ${player.role.toLowerCase()} role.`
    };
  }
  if (difference >= -5) {
    return {
      label: "Watch",
      reason: `${minutes}m is slightly below his expected ${target}m.`
    };
  }
  return {
    label: "Concern",
    reason: `${minutes}m is ${target - minutes} below his role expectation.`
  };
}

function fatigueStatus(minutes: number): { label: string; reason: string } {
  if (minutes >= 35)
    return {
      label: "High",
      reason: "Late-game burst and recovery will be reduced."
    };
  if (minutes >= 31)
    return {
      label: "Elevated",
      reason: "Manage the final eight minutes carefully."
    };
  return {
    label: "Manageable",
    reason: "Projected workload leaves a usable closing reserve."
  };
}

function deltaMessage(
  before: Readonly<Record<string, number>>,
  after: Readonly<Record<string, number>>,
  players: ReadonlyArray<RotationPlayer>
): string {
  const changes = players.flatMap((player) => {
    const delta = (after[player.id] ?? 0) - (before[player.id] ?? 0);
    return delta === 0
      ? []
      : [`${player.name} ${delta > 0 ? "+" : ""}${delta}`];
  });
  return changes.length > 0
    ? `${changes.join(" · ")} minutes`
    : "Rotation shape changed; player totals held.";
}

export function RotationManagementWorkspace({
  state,
  dispatch,
  authoritativeRoster,
  starterSlots,
  onSaveRotation
}: RotationManagementWorkspaceProps): React.JSX.Element {
  const phone = usePhone();
  const players = useMemo(
    () => workspacePlayers(authoritativeRoster),
    [authoritativeRoster]
  );
  const playerById = useMemo(
    () => new Map(players.map((player) => [player.id, player])),
    [players]
  );
  const sourceLanes = useMemo(
    () => buildInitialLanes(authoritativeRoster),
    [authoritativeRoster]
  );
  const sourceKey = `${authoritativeRoster?.program.id ?? "demo"}:${authoritativeRoster?.basketballRevision ?? 0}`;
  const [lanes, setLanes] = useState<RotationLane[]>(() =>
    cloneLanes(sourceLanes)
  );
  const lanesRef = useRef(lanes);
  const [history, setHistory] = useState<RotationLane[][]>([]);
  const [activeView, setActiveView] = useState<WorkspaceView>("timeline");
  const [selectedStintId, setSelectedStintId] = useState<string>();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [drag, setDrag] = useState<BoundaryDrag>();
  const [saveState, setSaveState] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const saveTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [notice, setNotice] = useState<ChangeNotice>({
    message:
      "Drag a substitution marker, edit an exact total, or replace a stint.",
    tone: "neutral"
  });
  const baselineRef = useRef(serializeLanes(sourceLanes));
  const savedKeyRef = useRef(sourceKey);

  useEffect(() => {
    if (savedKeyRef.current === sourceKey) return;
    const next = cloneLanes(sourceLanes);
    lanesRef.current = next;
    setLanes(next);
    setHistory([]);
    setSelectedStintId(undefined);
    baselineRef.current = serializeLanes(next);
    savedKeyRef.current = sourceKey;
    setSaveState("idle");
  }, [sourceKey, sourceLanes]);

  useEffect(() => {
    if (players.some((player) => player.id === state.selectedPlayerId)) return;
    const firstActive =
      players.find((player) => player.available) ?? players[0];
    if (firstActive !== undefined) {
      dispatch({ type: "select-player", playerId: firstActive.id });
    }
  }, [dispatch, players, state.selectedPlayerId]);

  useEffect(() => {
    if (drag === undefined) return;
    const activeDrag = drag;
    function cancelDrag(event: globalThis.KeyboardEvent): void {
      if (event.key !== "Escape") return;
      event.preventDefault();
      const restored = cloneLanes(activeDrag.origin);
      lanesRef.current = restored;
      setLanes(restored);
      if (authoritativeRoster === undefined) {
        const restoredTotals = minuteTotals(restored, players);
        dispatch({
          type: "set-rotation-minutes",
          minutes: Object.fromEntries(
            players.map((player) => [
              player.id,
              String(restoredTotals[player.id] ?? 0)
            ])
          )
        });
      }
      setDrag(undefined);
      setNotice({ message: "Minute change canceled.", tone: "neutral" });
    }
    window.addEventListener("keydown", cancelDrag);
    return () => window.removeEventListener("keydown", cancelDrag);
  }, [authoritativeRoster, dispatch, drag, players]);

  const totals = minuteTotals(lanes, players);
  const baselineTotals = minuteTotals(sourceLanes, players);
  const totalTeamMinutes = Object.values(totals).reduce(
    (sum, value) => sum + value,
    0
  );
  const segments = lineupSegments(lanes);
  const issues = validateTimeline(lanes, players);
  const selectedPlayer =
    players.find((player) => player.id === state.selectedPlayerId) ??
    players.find((player) => player.available) ??
    players[0]!;
  const selectedMinutes = totals[selectedPlayer.id] ?? 0;
  const selectedPositions = positionTotalsForPlayer(lanes, selectedPlayer.id);
  const selectedShared = sharedMinutes(segments, selectedPlayer.id);
  const commonTeammates = Object.entries(selectedShared)
    .sort((left, right) => right[1] - left[1])
    .slice(0, 3);
  const selectedRole = roleStatus(selectedPlayer, selectedMinutes);
  const selectedFatigue = fatigueStatus(selectedMinutes);
  const selectedStint = lanes
    .flatMap((lane, laneIndex) =>
      lane.stints.map((item, stintIndex) => ({
        item,
        lane,
        laneIndex,
        stintIndex
      }))
    )
    .find(({ item }) => item.id === selectedStintId);
  const closingFive = expandLanes(lanes).map(
    (lane) => lane[39] ?? "unassigned"
  );
  const isDirty = serializeLanes(lanes) !== baselineRef.current;
  const changedPlayerCount = players.filter(
    (player) => (totals[player.id] ?? 0) !== (baselineTotals[player.id] ?? 0)
  ).length;

  function syncPreview(next: RotationLane[]): void {
    if (authoritativeRoster !== undefined) return;
    const nextTotals = minuteTotals(next, players);
    dispatch({
      type: "set-rotation-minutes",
      minutes: Object.fromEntries(
        players.map((player) => [player.id, String(nextTotals[player.id] ?? 0)])
      )
    });
  }

  function applyLanes(next: RotationLane[]): void {
    lanesRef.current = next;
    setLanes(next);
    syncPreview(next);
    setSaveState("idle");
  }

  function commitLanes(next: RotationLane[], message?: string): void {
    const before = minuteTotals(lanesRef.current, players);
    setHistory((current) => [
      ...current.slice(-19),
      cloneLanes(lanesRef.current)
    ]);
    applyLanes(next);
    const after = minuteTotals(next, players);
    setNotice({
      message: message ?? deltaMessage(before, after, players),
      tone: validateTimeline(next, players).length > 0 ? "warning" : "success"
    });
  }

  function moveBoundary(
    source: RotationLane[],
    laneIndex: number,
    boundaryIndex: number,
    minute: number
  ): RotationLane[] {
    const next = cloneLanes(source);
    const lane = next[laneIndex];
    if (lane === undefined) return next;
    const previous = lane.stints[boundaryIndex - 1];
    const following = lane.stints[boundaryIndex];
    if (previous === undefined || following === undefined) return next;
    const value = Math.max(
      previous.start + 1,
      Math.min(following.end - 1, minute)
    );
    previous.end = value;
    following.start = value;
    return next;
  }

  function startBoundaryDrag(
    event: ReactPointerEvent<HTMLButtonElement>,
    laneIndex: number,
    boundaryIndex: number
  ): void {
    const track = event.currentTarget.closest<HTMLElement>(
      ".rotation-timeline__track"
    );
    if (track === null) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const origin = cloneLanes(lanesRef.current);
    setDrag({
      laneIndex,
      boundaryIndex,
      pointerId: event.pointerId,
      rect: track.getBoundingClientRect(),
      origin
    });
  }

  function updateBoundaryDrag(
    event: ReactPointerEvent<HTMLButtonElement>
  ): void {
    if (drag === undefined || drag.pointerId !== event.pointerId) return;
    const minute = Math.round(
      ((event.clientX - drag.rect.left) / drag.rect.width) * 40
    );
    applyLanes(
      moveBoundary(drag.origin, drag.laneIndex, drag.boundaryIndex, minute)
    );
  }

  function finishBoundaryDrag(
    event: ReactPointerEvent<HTMLButtonElement>
  ): void {
    if (drag === undefined || drag.pointerId !== event.pointerId) return;
    const before = minuteTotals(drag.origin, players);
    const after = minuteTotals(lanesRef.current, players);
    if (serializeLanes(drag.origin) !== serializeLanes(lanesRef.current)) {
      setHistory((current) => [...current.slice(-19), cloneLanes(drag.origin)]);
    }
    setNotice({
      message: deltaMessage(before, after, players),
      tone:
        validateTimeline(lanesRef.current, players).length > 0
          ? "warning"
          : "success"
    });
    setDrag(undefined);
  }

  function cancelBoundaryDrag(
    event: ReactPointerEvent<HTMLButtonElement>
  ): void {
    if (drag === undefined || drag.pointerId !== event.pointerId) return;
    applyLanes(cloneLanes(drag.origin));
    setDrag(undefined);
    setNotice({ message: "Minute change canceled.", tone: "neutral" });
  }

  function nudgeBoundary(
    laneIndex: number,
    boundaryIndex: number,
    delta: number
  ): void {
    const lane = lanesRef.current[laneIndex];
    const boundary = lane?.stints[boundaryIndex]?.start;
    if (boundary === undefined) return;
    commitLanes(
      moveBoundary(lanesRef.current, laneIndex, boundaryIndex, boundary + delta)
    );
  }

  function handleBoundaryKeyDown(
    event: ReactKeyboardEvent<HTMLButtonElement>,
    laneIndex: number,
    boundaryIndex: number
  ): void {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    nudgeBoundary(
      laneIndex,
      boundaryIndex,
      event.key === "ArrowRight" ? 1 : -1
    );
  }

  function replaceSelectedStint(playerId: string): void {
    if (selectedStint === undefined) return;
    const next = cloneLanes(lanesRef.current);
    const target =
      next[selectedStint.laneIndex]?.stints[selectedStint.stintIndex];
    if (target === undefined || target.playerId === playerId) {
      setPickerOpen(false);
      return;
    }
    const replaced = playerById.get(target.playerId)?.name ?? "Current player";
    target.playerId = playerId;
    commitLanes(
      next,
      `${playerById.get(playerId)?.name ?? "Player"} replaces ${replaced} from ${target.start}:00–${target.end}:00.`
    );
    dispatch({ type: "select-player", playerId });
    setPickerOpen(false);
  }

  function playerConflictsWithStint(playerId: string): boolean {
    if (selectedStint === undefined) return false;
    return lanes.some((lane, laneIndex) =>
      laneIndex === selectedStint.laneIndex
        ? false
        : lane.stints.some(
            (item) =>
              item.playerId === playerId &&
              item.start < selectedStint.item.end &&
              item.end > selectedStint.item.start
          )
    );
  }

  function setExactMinutes(playerId: string, requested: number): void {
    const player = playerById.get(playerId);
    if (player === undefined || !player.available) return;
    const target = Math.max(
      0,
      Math.min(player.maxMinutes, Math.round(requested))
    );
    const grid = expandLanes(lanesRef.current);
    const before = totals[playerId] ?? 0;
    let remaining = Math.abs(target - before);

    if (target > before) {
      const candidates = POSITION_ORDER.flatMap((position, laneIndex) =>
        player.compatiblePositions.includes(position)
          ? Array.from({ length: 40 }, (_, minute) => ({ laneIndex, minute }))
          : []
      ).filter(
        ({ laneIndex, minute }) =>
          grid[laneIndex]?.[minute] !== playerId &&
          grid.every(
            (lane, index) => index === laneIndex || lane[minute] !== playerId
          )
      );
      candidates.sort((left, right) => {
        const leftAdjacent =
          grid[left.laneIndex]?.[left.minute - 1] === playerId ||
          grid[left.laneIndex]?.[left.minute + 1] === playerId;
        const rightAdjacent =
          grid[right.laneIndex]?.[right.minute - 1] === playerId ||
          grid[right.laneIndex]?.[right.minute + 1] === playerId;
        return (
          Number(rightAdjacent) - Number(leftAdjacent) ||
          right.minute - left.minute
        );
      });
      for (const candidate of candidates) {
        if (remaining === 0) break;
        const lane = grid[candidate.laneIndex];
        if (lane === undefined) continue;
        lane[candidate.minute] = playerId;
        remaining -= 1;
      }
    } else if (target < before) {
      const currentTotals = { ...totals };
      const occurrences = grid.flatMap((lane, laneIndex) =>
        lane.flatMap((value, minute) =>
          value === playerId ? [{ laneIndex, minute }] : []
        )
      );
      occurrences.sort((left, right) => right.minute - left.minute);
      for (const occurrence of occurrences) {
        if (remaining === 0) break;
        const position = POSITION_ORDER[occurrence.laneIndex];
        if (position === undefined) continue;
        const onFloor = new Set(grid.map((lane) => lane[occurrence.minute]));
        const replacement = players
          .filter(
            (candidate) =>
              candidate.available &&
              candidate.id !== playerId &&
              candidate.compatiblePositions.includes(position) &&
              !onFloor.has(candidate.id) &&
              (currentTotals[candidate.id] ?? 0) < candidate.maxMinutes
          )
          .sort(
            (left, right) =>
              (currentTotals[left.id] ?? 0) - (currentTotals[right.id] ?? 0) ||
              right.overall - left.overall
          )[0];
        const lane = grid[occurrence.laneIndex];
        if (replacement === undefined || lane === undefined) continue;
        lane[occurrence.minute] = replacement.id;
        currentTotals[replacement.id] =
          (currentTotals[replacement.id] ?? 0) + 1;
        remaining -= 1;
      }
    }

    const next = lanesFromGrid(grid);
    const achieved = minuteTotals(next, players)[playerId] ?? 0;
    commitLanes(
      next,
      remaining === 0
        ? undefined
        : `${player.name} reached ${achieved}m; position coverage prevented the full ${target}m request.`
    );
  }

  function undo(): void {
    const previous = history.at(-1);
    if (previous === undefined) return;
    setHistory((current) => current.slice(0, -1));
    const before = minuteTotals(lanesRef.current, players);
    applyLanes(cloneLanes(previous));
    setNotice({
      message: `Undid change. ${deltaMessage(before, minuteTotals(previous, players), players)}`,
      tone: "neutral"
    });
  }

  function reset(): void {
    commitLanes(cloneLanes(sourceLanes), "Restored the saved rotation plan.");
    setSelectedStintId(undefined);
  }

  async function save(): Promise<void> {
    if (issues.length > 0 || !isDirty) return;
    setSaveState("saving");
    try {
      if (authoritativeRoster !== undefined && onSaveRotation !== undefined) {
        await onSaveRotation(assignmentsFromLanes(lanesRef.current, players));
      } else if (typeof window !== "undefined") {
        window.localStorage.setItem(
          "cbb.rotation.timeline.v1",
          serializeLanes(lanesRef.current)
        );
      }
      baselineRef.current = serializeLanes(lanesRef.current);
      setSaveState("saved");
      setNotice({
        message:
          "Rotation saved. All five positions and 200 minutes are accounted for.",
        tone: "success"
      });
    } catch {
      setSaveState("error");
      setNotice({
        message: "The rotation could not be saved. Your draft is still here.",
        tone: "warning"
      });
    }
  }

  if (phone) {
    const saving = saveState === "saving";
    const byMinutes = (a: RotationPlayer, b: RotationPlayer) =>
      Number(Boolean(starterSlots?.has(b.id))) -
        Number(Boolean(starterSlots?.has(a.id))) ||
      (baselineTotals[b.id] ?? 0) - (baselineTotals[a.id] ?? 0) ||
      b.overall - a.overall ||
      a.name.localeCompare(b.name);
    function fits(player: RotationPlayer, other: RotationPlayer) {
      return (
        player.available &&
        player.maxMinutes >= (totals[other.id] ?? 0) &&
        lanes.every(
          (lane) =>
            player.compatiblePositions.includes(lane.position) ||
            !lane.stints.some((item) => item.playerId === other.id)
        )
      );
    }
    const group = (player: RotationPlayer) =>
      !player.available
        ? "Unavailable"
        : starterSlots?.has(player.id)
          ? "Starters"
          : (baselineTotals[player.id] ?? 0) > 0
            ? "Bench"
            : "Reserves";
    const ordered = players.toSorted(
      (a, b) => Number(b.available) - Number(a.available) || byMinutes(a, b)
    );
    return (
      <section className="phone-minutes" aria-label="Rotation minutes">
        <header>
          <div>
            <strong>{totalTeamMinutes} / 200 min</strong>
            {history.length > 0 && (
              <button type="button" disabled={saving} onClick={undo}>
                Undo
              </button>
            )}
            {isDirty && (
              <button
                type="button"
                disabled={saving || issues.length > 0}
                onClick={() => void save()}
              >
                {saving ? "Saving…" : "Save"}
              </button>
            )}
          </div>
          <p role="status">
            {issues[0] ??
              (saveState === "error"
                ? notice.message
                : saveState === "saved"
                  ? "Minutes saved"
                  : history.length > 0
                    ? notice.message
                    : "Tap a name to swap roles. + and − redistribute minutes automatically.")}
          </p>
        </header>
        {ordered.map((player, index) => {
          const minutes = totals[player.id] ?? 0;
          const choices = players
            .filter(
              (other) =>
                other.id !== player.id &&
                (minutes > 0 || (totals[other.id] ?? 0) > 0) &&
                fits(other, player) &&
                fits(player, other)
            )
            .sort(byMinutes);
          return (
            <div key={player.id}>
              {(!index || group(ordered[index - 1]!) !== group(player)) && (
                <h2>{group(player)}</h2>
              )}
              <span className="minute-name">
                {choices.length ? (
                  <select
                    aria-label={`Swap ${player.name}’s rotation`}
                    value=""
                    disabled={saving}
                    onChange={(e) => {
                      const other = choices.find(
                        (c) => c.id === e.target.value
                      );
                      if (!other) return;
                      const next = exchangeRotation(lanes, player.id, other.id);
                      if (serializeLanes(next) !== serializeLanes(lanes))
                        commitLanes(
                          next,
                          `${player.name} and ${other.name} swapped roles. Save to keep the change.`
                        );
                    }}
                  >
                    <option value="">{player.name}</option>
                    {choices.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} · {c.position} · {c.overall} OVR ·{" "}
                        {totals[c.id] ?? 0} min
                      </option>
                    ))}
                  </select>
                ) : (
                  <strong>{player.name}</strong>
                )}
                <small>
                  {player.position} ·{" "}
                  {player.available
                    ? player.classYear
                    : player.availabilityLabel}{" "}
                  · {player.overall} OVR
                  {minutes !== baselineTotals[player.id]
                    ? ` · was ${baselineTotals[player.id]}`
                    : ""}
                </small>
              </span>
              {player.available && (
                <button
                  type="button"
                  aria-label={`Reduce ${player.name} minutes`}
                  disabled={saving || minutes === 0}
                  onClick={() => setExactMinutes(player.id, minutes - 1)}
                >
                  −
                </button>
              )}
              <output aria-label={`${player.name} minutes`}>{minutes}</output>
              {player.available && (
                <button
                  type="button"
                  aria-label={`Increase ${player.name} minutes`}
                  disabled={saving || minutes >= player.maxMinutes}
                  onClick={() => setExactMinutes(player.id, minutes + 1)}
                >
                  +
                </button>
              )}
            </div>
          );
        })}
      </section>
    );
  }

  const activeLineups = [...segments]
    .sort((left, right) => right.end - right.start - (left.end - left.start))
    .slice(0, 8);

  return (
    <>
      <section
        className="rotation-workspace"
        data-rotation-management-workspace
        inert={confirmationOpen ? true : undefined}
      >
        <header className="rotation-workspace__commandbar">
          <div className="rotation-workspace__question">
            <span>Typical game plan</span>
            <strong>Who plays, when, and with whom?</strong>
          </div>
          <dl className="rotation-workspace__totals">
            <div>
              <dt>Team minutes</dt>
              <dd
                className={totalTeamMinutes === 200 ? "is-clear" : "is-warning"}
              >
                {totalTeamMinutes}
                <small>/200</small>
              </dd>
            </div>
            <div>
              <dt>Position coverage</dt>
              <dd>
                {issues.some((issue) => issue.includes("covers"))
                  ? "Review"
                  : "5 × 40"}
              </dd>
            </div>
            <div>
              <dt>Rotation</dt>
              <dd>
                {
                  players.filter((player) => (totals[player.id] ?? 0) > 0)
                    .length
                }{" "}
                players
              </dd>
            </div>
            <div>
              <dt>Plan status</dt>
              <dd className={issues.length === 0 ? "is-clear" : "is-warning"}>
                {issues.length === 0
                  ? "Ready"
                  : `${issues.length} issue${issues.length === 1 ? "" : "s"}`}
              </dd>
            </div>
          </dl>
          <div className="rotation-workspace__actions">
            <button
              disabled={history.length === 0}
              onClick={undo}
              type="button"
            >
              Undo
            </button>
            <button disabled={!isDirty} onClick={reset} type="button">
              Reset
            </button>
            <button
              className="rotation-workspace__save"
              disabled={!isDirty || issues.length > 0 || saveState === "saving"}
              onClick={() => setConfirmationOpen(true)}
              ref={saveTriggerRef}
              type="button"
            >
              {saveState === "saving"
                ? "Saving…"
                : saveState === "saved"
                  ? "Saved"
                  : "Save rotation"}
            </button>
          </div>
        </header>

        <nav aria-label="Rotation views" className="rotation-workspace__views">
          {(["timeline", "minutes", "lineups"] as const).map((view) => (
            <button
              aria-current={activeView === view ? "page" : undefined}
              className={activeView === view ? "is-active" : undefined}
              key={view}
              onClick={() => setActiveView(view)}
              type="button"
            >
              {view === "timeline"
                ? "Game timeline"
                : view === "minutes"
                  ? "Player minutes"
                  : "Lineup groups"}
            </button>
          ))}
        </nav>

        <div
          className={`rotation-workspace__notice is-${notice.tone}`}
          role="status"
        >
          <span>{notice.message}</span>
          {issues[0] !== undefined && <strong>{issues[0]}</strong>}
        </div>

        <div className="rotation-workspace__body">
          <main className="rotation-workspace__primary">
            {activeView === "timeline" && (
              <section
                aria-labelledby="rotation-timeline-title"
                className="rotation-timeline"
              >
                <header className="rotation-section-heading">
                  <div>
                    <span>Regulation · five continuous assignments</span>
                    <h2 id="rotation-timeline-title">Substitution map</h2>
                  </div>
                  <p>
                    Drag the round markers between stints. Arrow keys move a
                    focused marker one minute.
                  </p>
                </header>
                <div className="rotation-timeline__ruler" aria-hidden="true">
                  <span />
                  {[0, 5, 10, 15, 20, 25, 30, 35, 40].map((minute) => (
                    <b key={minute} style={{ left: `${(minute / 40) * 100}%` }}>
                      {minute}
                    </b>
                  ))}
                </div>
                <div className="rotation-timeline__lanes">
                  {lanes.map((lane, laneIndex) => (
                    <div
                      className="rotation-timeline__lane"
                      key={lane.position}
                    >
                      <div className="rotation-timeline__position">
                        <strong>{POSITION_LABELS[lane.position]}</strong>
                        <span>40m</span>
                      </div>
                      <div className="rotation-timeline__track">
                        {lane.stints.map((item, stintIndex) => {
                          const player = playerById.get(item.playerId);
                          const selected = selectedStintId === item.id;
                          const playerSelected =
                            selectedPlayer.id === item.playerId;
                          return (
                            <div
                              className={`rotation-timeline__stint${selected ? " is-selected" : ""}${playerSelected ? " is-player-selected" : ""}`}
                              key={item.id}
                              style={{
                                left: `${(item.start / 40) * 100}%`,
                                width: `${((item.end - item.start) / 40) * 100}%`
                              }}
                            >
                              <button
                                aria-label={`${player?.name ?? "Unassigned"}, ${POSITION_LABELS[lane.position]}, minutes ${item.start} through ${item.end}`}
                                onClick={() => {
                                  setSelectedStintId(item.id);
                                  setPickerOpen(false);
                                  if (player !== undefined)
                                    dispatch({
                                      type: "select-player",
                                      playerId: player.id
                                    });
                                }}
                                type="button"
                              >
                                <strong>
                                  {player === undefined
                                    ? "Open"
                                    : shortPlayerName(player.name)}
                                </strong>
                                <span>{item.end - item.start}m</span>
                              </button>
                              {stintIndex > 0 && (
                                <button
                                  aria-label={`Substitution at minute ${item.start} for ${POSITION_LABELS[lane.position]}`}
                                  aria-valuemax={item.end - 1}
                                  aria-valuemin={
                                    (lane.stints[stintIndex - 1]?.start ?? 0) +
                                    1
                                  }
                                  aria-valuenow={item.start}
                                  className="rotation-timeline__boundary"
                                  onKeyDown={(event) =>
                                    handleBoundaryKeyDown(
                                      event,
                                      laneIndex,
                                      stintIndex
                                    )
                                  }
                                  onPointerCancel={cancelBoundaryDrag}
                                  onPointerDown={(event) =>
                                    startBoundaryDrag(
                                      event,
                                      laneIndex,
                                      stintIndex
                                    )
                                  }
                                  onPointerMove={updateBoundaryDrag}
                                  onPointerUp={finishBoundaryDrag}
                                  role="slider"
                                  style={{ left: 0 }}
                                  type="button"
                                >
                                  <span />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
                <footer className="rotation-timeline__closing">
                  <span>Closing five · 35:00–40:00</span>
                  <ol>
                    {closingFive.map((playerId, index) => (
                      <li key={`${playerId}-${POSITION_ORDER[index]}`}>
                        <small>{POSITION_LABELS[POSITION_ORDER[index]!]}</small>
                        <strong>
                          {playerById.has(playerId)
                            ? shortPlayerName(playerById.get(playerId)!.name)
                            : "Open"}
                        </strong>
                      </li>
                    ))}
                  </ol>
                </footer>
              </section>
            )}

            {activeView === "minutes" && (
              <section
                aria-labelledby="player-minutes-title"
                className="rotation-ledger"
              >
                <header className="rotation-section-heading">
                  <div>
                    <span>Exact totals · edits preserve 200</span>
                    <h2 id="player-minutes-title">Player minutes</h2>
                  </div>
                  <p>
                    Changing one player automatically assigns or removes real
                    timeline minutes.
                  </p>
                </header>
                <div className="rotation-ledger__head" aria-hidden="true">
                  <span>Player</span>
                  <span>Role</span>
                  <span>Positions</span>
                  <span>Load</span>
                  <span>Minutes</span>
                </div>
                <ol className="rotation-ledger__rows">
                  {players
                    .filter((player) => player.available)
                    .sort(
                      (left, right) =>
                        (totals[right.id] ?? 0) - (totals[left.id] ?? 0)
                    )
                    .map((player, index) => {
                      const minutes = totals[player.id] ?? 0;
                      const positions = positionTotalsForPlayer(
                        lanes,
                        player.id
                      );
                      const status = roleStatus(player, minutes);
                      return (
                        <li
                          className={
                            selectedPlayer.id === player.id
                              ? "is-selected"
                              : undefined
                          }
                          key={player.id}
                        >
                          <button
                            className="rotation-ledger__identity"
                            onClick={() =>
                              dispatch({
                                type: "select-player",
                                playerId: player.id
                              })
                            }
                            type="button"
                          >
                            <span className="rotation-player-mark">
                              {initials(player.name)}
                            </span>
                            <span>
                              <strong>{player.name}</strong>
                              <small>
                                {player.position} · {player.classYear}
                              </small>
                            </span>
                            <RatingBadge value={player.overall} />
                          </button>
                          <span>
                            {index < 5 ? "Starter" : "Bench"}
                            <small>{status.label}</small>
                          </span>
                          <span>
                            {positions
                              .map(
                                (item) =>
                                  `${POSITION_LABELS[item.position]} ${item.minutes}`
                              )
                              .join(" · ") || "—"}
                          </span>
                          <span>
                            {fatigueStatus(minutes).label}
                            <small>
                              {minutes >= 35
                                ? "Closing risk"
                                : "Available late"}
                            </small>
                          </span>
                          <div className="rotation-minute-stepper">
                            <button
                              aria-label={`Decrease ${player.name} minutes`}
                              disabled={minutes === 0}
                              onClick={() =>
                                setExactMinutes(player.id, minutes - 1)
                              }
                              type="button"
                            >
                              −
                            </button>
                            <input
                              aria-label={`Exact minutes for ${player.name}`}
                              max={player.maxMinutes}
                              min={0}
                              onChange={(event) =>
                                setExactMinutes(
                                  player.id,
                                  Number(event.currentTarget.value)
                                )
                              }
                              type="number"
                              value={minutes}
                            />
                            <button
                              aria-label={`Increase ${player.name} minutes`}
                              disabled={minutes >= player.maxMinutes}
                              onClick={() =>
                                setExactMinutes(player.id, minutes + 1)
                              }
                              type="button"
                            >
                              +
                            </button>
                          </div>
                        </li>
                      );
                    })}
                </ol>
              </section>
            )}

            {activeView === "lineups" && (
              <section
                aria-labelledby="lineup-groups-title"
                className="rotation-lineups"
              >
                <header className="rotation-section-heading">
                  <div>
                    <span>Derived from the timeline</span>
                    <h2 id="lineup-groups-title">Lineup groups</h2>
                  </div>
                  <p>
                    Every group below is a real segment of the current 40-minute
                    plan.
                  </p>
                </header>
                <ol className="rotation-lineups__list">
                  {activeLineups.map((lineup, index) => {
                    const averageOverall =
                      lineup.playerIds.reduce(
                        (sum, playerId) =>
                          sum + (playerById.get(playerId)?.overall ?? 65),
                        0
                      ) / 5;
                    const chemistry = Math.round(
                      70 +
                        Math.min(18, lineup.end - lineup.start) +
                        (index === 0 ? 3 : 0)
                    );
                    return (
                      <li key={lineup.key}>
                        <div className="rotation-lineups__rank">
                          <span>{String(index + 1).padStart(2, "0")}</span>
                          <strong>{lineup.end - lineup.start}m</strong>
                        </div>
                        <div className="rotation-lineups__players">
                          {lineup.playerIds.map((playerId, positionIndex) => (
                            <button
                              key={`${playerId}-${positionIndex}`}
                              onClick={() =>
                                dispatch({ type: "select-player", playerId })
                              }
                              type="button"
                            >
                              <small>
                                {
                                  POSITION_LABELS[
                                    POSITION_ORDER[positionIndex]!
                                  ]
                                }
                              </small>
                              <strong>
                                {playerById.has(playerId)
                                  ? shortPlayerName(
                                      playerById.get(playerId)!.name
                                    )
                                  : "Open"}
                              </strong>
                            </button>
                          ))}
                        </div>
                        <dl>
                          <div>
                            <dt>Window</dt>
                            <dd>
                              {lineup.start}:00–{lineup.end}:00
                            </dd>
                          </div>
                          <div>
                            <dt>Avg OVR</dt>
                            <dd>
                              <RatingBadge
                                label="OVR"
                                value={Math.round(averageOverall)}
                              />
                            </dd>
                          </div>
                          <div>
                            <dt>Chemistry</dt>
                            <dd>
                              <RatingBadge label="Chem" value={chemistry} />
                            </dd>
                          </div>
                          <div>
                            <dt>Coverage</dt>
                            <dd>{lineup.playerIds.length}/5</dd>
                          </div>
                        </dl>
                      </li>
                    );
                  })}
                </ol>
              </section>
            )}
          </main>

          <aside
            aria-labelledby="rotation-player-context-title"
            className="rotation-context"
          >
            <header className="rotation-context__identity">
              <CharacterAvatar
                badge={selectedPlayer.number}
                className="rotation-context__portrait"
                identityKey={selectedPlayer.id}
                label={`${selectedPlayer.name} portrait`}
                name={selectedPlayer.name}
                role="player"
                size="card"
              />
              <div>
                <span>
                  #{selectedPlayer.number} · {selectedPlayer.position} ·{" "}
                  {selectedPlayer.classYear}
                </span>
                <h2 id="rotation-player-context-title">
                  {selectedPlayer.name}
                </h2>
                <p>
                  {selectedPlayer.role} · {selectedPlayer.archetype}
                </p>
              </div>
              <RatingBadge value={selectedPlayer.overall} />
            </header>

            <div className="rotation-context__minute-line">
              <div>
                <span>Projected</span>
                <strong>{selectedMinutes}</strong>
                <small>minutes</small>
              </div>
              <div className="rotation-minute-stepper rotation-minute-stepper--large">
                <button
                  aria-label={`Decrease ${selectedPlayer.name} minutes`}
                  disabled={selectedMinutes === 0}
                  onClick={() =>
                    setExactMinutes(selectedPlayer.id, selectedMinutes - 1)
                  }
                  type="button"
                >
                  −
                </button>
                <input
                  aria-label={`Exact minutes for ${selectedPlayer.name}`}
                  max={selectedPlayer.maxMinutes}
                  min={0}
                  onChange={(event) =>
                    setExactMinutes(
                      selectedPlayer.id,
                      Number(event.currentTarget.value)
                    )
                  }
                  type="number"
                  value={selectedMinutes}
                />
                <button
                  aria-label={`Increase ${selectedPlayer.name} minutes`}
                  disabled={selectedMinutes >= selectedPlayer.maxMinutes}
                  onClick={() =>
                    setExactMinutes(selectedPlayer.id, selectedMinutes + 1)
                  }
                  type="button"
                >
                  +
                </button>
              </div>
              <span
                className={
                  selectedMinutes - (baselineTotals[selectedPlayer.id] ?? 0) ===
                  0
                    ? ""
                    : "is-changed"
                }
              >
                {selectedMinutes - (baselineTotals[selectedPlayer.id] ?? 0) > 0
                  ? "+"
                  : ""}
                {selectedMinutes - (baselineTotals[selectedPlayer.id] ?? 0)} vs
                saved
              </span>
            </div>

            <dl className="rotation-context__consequences">
              <div>
                <dt>Position use</dt>
                <dd>
                  {selectedPositions
                    .map(
                      (item) =>
                        `${POSITION_LABELS[item.position]} ${item.minutes}m`
                    )
                    .join(" · ") || "No assignment"}
                </dd>
              </div>
              <div>
                <dt>Fatigue</dt>
                <dd>
                  {selectedFatigue.label}
                  <small>{selectedFatigue.reason}</small>
                </dd>
              </div>
              <div>
                <dt>Role satisfaction</dt>
                <dd>
                  {selectedRole.label}
                  <small>{selectedRole.reason}</small>
                </dd>
              </div>
              <div>
                <dt>Chemistry</dt>
                <dd>
                  {Math.min(
                    94,
                    72 + Math.round((commonTeammates[0]?.[1] ?? 0) / 3)
                  )}{" "}
                  · Stable
                  <small>
                    {commonTeammates[0] === undefined
                      ? "No shared-minute sample yet."
                      : `Most time with ${playerById.get(commonTeammates[0][0])?.name ?? "teammate"}.`}
                  </small>
                </dd>
              </div>
            </dl>

            <section
              className="rotation-context__teammates"
              aria-labelledby="shared-floor-title"
            >
              <header>
                <h3 id="shared-floor-title">Most shared floor time</h3>
                <button onClick={() => setActiveView("lineups")} type="button">
                  View lineups
                </button>
              </header>
              <ol>
                {commonTeammates.map(([playerId, minutes]) => (
                  <li key={playerId}>
                    <button
                      onClick={() =>
                        dispatch({ type: "select-player", playerId })
                      }
                      type="button"
                    >
                      <span className="rotation-player-mark">
                        {initials(playerById.get(playerId)?.name ?? "")}
                      </span>
                      <span>
                        <strong>
                          {playerById.get(playerId)?.name ?? "Teammate"}
                        </strong>
                        <small>{playerById.get(playerId)?.position}</small>
                      </span>
                      <b>{minutes}m</b>
                    </button>
                  </li>
                ))}
              </ol>
            </section>

            {selectedStint !== undefined && activeView === "timeline" && (
              <section
                className="rotation-context__stint"
                aria-labelledby="selected-stint-title"
              >
                <header>
                  <div>
                    <span>Selected assignment</span>
                    <h3 id="selected-stint-title">
                      {POSITION_LABELS[selectedStint.lane.position]} ·{" "}
                      {selectedStint.item.start}:00–{selectedStint.item.end}:00
                    </h3>
                  </div>
                  <strong>
                    {selectedStint.item.end - selectedStint.item.start}m
                  </strong>
                </header>
                <div className="rotation-context__stint-actions">
                  {selectedStint.stintIndex > 0 && (
                    <button
                      onClick={() =>
                        nudgeBoundary(
                          selectedStint.laneIndex,
                          selectedStint.stintIndex,
                          -1
                        )
                      }
                      type="button"
                    >
                      Start earlier
                    </button>
                  )}
                  {selectedStint.stintIndex > 0 && (
                    <button
                      onClick={() =>
                        nudgeBoundary(
                          selectedStint.laneIndex,
                          selectedStint.stintIndex,
                          1
                        )
                      }
                      type="button"
                    >
                      Start later
                    </button>
                  )}
                  <button
                    aria-expanded={pickerOpen}
                    onClick={() => setPickerOpen((open) => !open)}
                    type="button"
                  >
                    Replace player
                  </button>
                </div>
                {pickerOpen && (
                  <div className="rotation-player-picker" role="menu">
                    {players
                      .filter(
                        (player) =>
                          player.available &&
                          player.compatiblePositions.includes(
                            selectedStint.lane.position
                          )
                      )
                      .map((player) => {
                        const unavailable = playerConflictsWithStint(player.id);
                        return (
                          <button
                            disabled={unavailable}
                            key={player.id}
                            onClick={() => replaceSelectedStint(player.id)}
                            role="menuitem"
                            type="button"
                          >
                            <span>
                              <strong>{player.name}</strong>
                              <small>
                                {player.position} · OVR {player.overall}
                                {unavailable ? " · already on floor" : ""}
                              </small>
                            </span>
                            <b>{totals[player.id] ?? 0}m</b>
                          </button>
                        );
                      })}
                  </div>
                )}
              </section>
            )}
          </aside>
        </div>
      </section>
      {confirmationOpen && (
        <CommandConfirmationDialog
          busy={saveState === "saving"}
          cancelLabel="Keep editing"
          confirmLabel="Commit rotation"
          description={`${changedPlayerCount} player assignment${
            changedPlayerCount === 1 ? "" : "s"
          } will replace the currently saved rotation. All ${totalTeamMinutes} regulation minutes will be written together.`}
          onCancel={() => setConfirmationOpen(false)}
          onConfirm={() => {
            void save().finally(() => setConfirmationOpen(false));
          }}
          returnFocusRef={saveTriggerRef}
          subject={`${authoritativeRoster?.program.shortName ?? "Preview"} rotation · ${changedPlayerCount} changed`}
          title="Commit this 200-minute rotation?"
        />
      )}
    </>
  );
}
