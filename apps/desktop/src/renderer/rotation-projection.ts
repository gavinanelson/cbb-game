import type {
  ProgramRosterView,
  RotationAssignmentInput
} from "@cbb/contracts";

export const ROTATION_POSITION_MINUTES = 40;
export const ROTATION_TOTAL_MINUTES = 200;

export const ROTATION_POSITION_ORDER = [
  "pointGuard",
  "shootingGuard",
  "smallForward",
  "powerForward",
  "center"
] as const;

type RotationPosition = (typeof ROTATION_POSITION_ORDER)[number];

export type RotationProjectionFailureCode =
  | "invalid-roster"
  | "invalid-player-minutes"
  | "unknown-player"
  | "unavailable-player"
  | "invalid-total"
  | "infeasible-position-coverage";

export interface RotationProjectionFailure {
  code: RotationProjectionFailureCode;
  message: string;
  playerId?: string;
  requestedMinutes?: number;
  requestedTotal?: number;
  allocatedTotal?: number;
  unmetPositions?: ReadonlyArray<{
    position: RotationPosition;
    minutes: number;
  }>;
}

export interface RotationProjectionSuccess {
  ok: true;
  assignments: RotationAssignmentInput[];
}

export interface RotationProjectionError {
  ok: false;
  failure: RotationProjectionFailure;
}

export type RotationProjectionResult =
  RotationProjectionSuccess | RotationProjectionError;

interface FlowEdge {
  to: number;
  reverseIndex: number;
  capacity: number;
  originalCapacity: number;
  cost: number;
}

interface PositionFlowEdges {
  position: RotationPosition;
  edges: ReadonlyArray<FlowEdge>;
}

export type PositionSplits = Record<
  string,
  RotationAssignmentInput["positionMinutes"]
>;

interface NormalizedPlayer {
  id: string;
  requestedMinutes: number;
  primaryPosition: RotationPosition;
  naturalPositions: ReadonlyArray<RotationPosition>;
  compatiblePositions: ReadonlyArray<RotationPosition>;
  currentMinutes: ReadonlyMap<RotationPosition, number>;
}

const EXTRA_MINUTE_COST = 1_000_000;

/**
 * Projects a flat player-minute allocation into the position-specific shape
 * accepted by updateProgramRotation.
 *
 * The projection is integral and deterministic. It maximizes minutes that
 * remain at their current positions before using primary/secondary-position
 * and stable id/order tie-breakers for newly assigned minutes.
 */
export function projectRotationAssignments(
  roster: Pick<ProgramRosterView, "players" | "assignments">,
  minutesByPlayerId: Readonly<Record<string, number>>,
  splits?: PositionSplits
): RotationProjectionResult {
  const rosterPlayers = new Map<string, ProgramRosterView["players"][number]>();

  for (const player of roster.players) {
    if (rosterPlayers.has(player.id)) {
      return projectionError({
        code: "invalid-roster",
        message: `Roster player id "${player.id}" is duplicated.`,
        playerId: player.id
      });
    }
    rosterPlayers.set(player.id, player);
  }

  for (const playerId of Object.keys(minutesByPlayerId).sort()) {
    if (!rosterPlayers.has(playerId)) {
      return projectionError({
        code: "unknown-player",
        message: `No roster player has the id "${playerId}".`,
        playerId
      });
    }
  }

  const currentAssignments = currentAssignmentMinutes(roster, rosterPlayers);
  if (!currentAssignments.ok) {
    return currentAssignments;
  }

  let requestedTotal = 0;
  const normalizedPlayers: NormalizedPlayer[] = [];

  for (const player of [...roster.players].sort((left, right) =>
    compareStableIds(left.id, right.id)
  )) {
    const requestedMinutes = Object.hasOwn(minutesByPlayerId, player.id)
      ? minutesByPlayerId[player.id]
      : 0;

    if (
      requestedMinutes === undefined ||
      !Number.isInteger(requestedMinutes) ||
      requestedMinutes < 0 ||
      requestedMinutes > ROTATION_POSITION_MINUTES
    ) {
      return projectionError({
        code: "invalid-player-minutes",
        message: `Player "${player.id}" must have an integer minute request from 0 through 40.`,
        playerId: player.id,
        ...(requestedMinutes === undefined ? {} : { requestedMinutes })
      });
    }

    if (
      requestedMinutes > 0 &&
      (player.eligibility !== "eligible" ||
        player.availability === "out" ||
        !player.canCompete)
    ) {
      return projectionError({
        code: "unavailable-player",
        message: `Player "${player.id}" cannot receive rotation minutes while unavailable.`,
        playerId: player.id,
        requestedMinutes
      });
    }

    requestedTotal += requestedMinutes;
    if (requestedMinutes === 0) {
      continue;
    }

    const currentMinutes =
      currentAssignments.minutes.get(player.id) ?? new Map();
    const explicitPositions = [
      ...currentMinutes.keys(),
      ...(splits?.[player.id]?.map((item) => item.position) ?? [])
    ];
    const compatiblePositions = compatiblePositionsFor(
      player,
      explicitPositions
    );
    normalizedPlayers.push({
      id: player.id,
      requestedMinutes,
      primaryPosition: player.primaryPosition,
      naturalPositions: naturalPositionsFor(player),
      compatiblePositions,
      currentMinutes
    });
  }

  if (requestedTotal !== ROTATION_TOTAL_MINUTES) {
    return projectionError({
      code: "invalid-total",
      message: `Rotation requests must total exactly ${ROTATION_TOTAL_MINUTES} minutes.`,
      requestedTotal
    });
  }

  return solvePositionFlow(
    normalizedPlayers,
    undefined,
    ROTATION_POSITION_MINUTES,
    splits
  );
}

function compareStableIds(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function currentAssignmentMinutes(
  roster: Pick<ProgramRosterView, "players" | "assignments">,
  rosterPlayers: ReadonlyMap<string, ProgramRosterView["players"][number]>
):
  | {
      ok: true;
      minutes: ReadonlyMap<string, ReadonlyMap<RotationPosition, number>>;
    }
  | RotationProjectionError {
  const assignments = new Map<string, ReadonlyMap<RotationPosition, number>>();

  for (const assignment of roster.assignments) {
    const player = rosterPlayers.get(assignment.playerId);
    if (player === undefined) {
      return projectionError({
        code: "invalid-roster",
        message: `Current rotation references unknown player "${assignment.playerId}".`,
        playerId: assignment.playerId
      });
    }
    if (assignments.has(assignment.playerId)) {
      return projectionError({
        code: "invalid-roster",
        message: `Current rotation duplicates player "${assignment.playerId}".`,
        playerId: assignment.playerId
      });
    }

    const positionMinutes = new Map<RotationPosition, number>();
    let totalMinutes = 0;
    for (const item of assignment.positionMinutes) {
      if (positionMinutes.has(item.position)) {
        return projectionError({
          code: "invalid-roster",
          message: `Current rotation has an invalid position assignment for player "${assignment.playerId}".`,
          playerId: assignment.playerId
        });
      }
      positionMinutes.set(item.position, item.minutes);
      totalMinutes += item.minutes;
    }
    if (totalMinutes !== assignment.totalMinutes) {
      return projectionError({
        code: "invalid-roster",
        message: `Current rotation totals do not match for player "${assignment.playerId}".`,
        playerId: assignment.playerId
      });
    }
    assignments.set(assignment.playerId, positionMinutes);
  }

  return { ok: true, minutes: assignments };
}

function naturalPositionsFor(
  player: ProgramRosterView["players"][number]
): ReadonlyArray<RotationPosition> {
  const positions = new Set<RotationPosition>([
    player.primaryPosition,
    ...player.secondaryPositions
  ]);
  return ROTATION_POSITION_ORDER.filter((position) => positions.has(position));
}

function compatiblePositionsFor(
  player: ProgramRosterView["players"][number],
  extraPositions?: Iterable<RotationPosition>
): ReadonlyArray<RotationPosition> {
  const positions = new Set<RotationPosition>([
    player.primaryPosition,
    ...player.secondaryPositions
  ]);
  if (extraPositions) {
    for (const position of extraPositions) {
      positions.add(position);
    }
  }
  return ROTATION_POSITION_ORDER.filter((position) => positions.has(position));
}

// Auto-set uses the same position graph with optional supply and increasing
// workload costs. Manual projections require every requested minute exactly.
export interface RotationCosts {
  minute: (id: string, minute: number) => number;
  position: (id: string, position: RotationPosition) => number;
}

export function optimizePositionFlow(
  players: ProgramRosterView["players"],
  capacity: (player: ProgramRosterView["players"][number]) => number,
  costs: RotationCosts,
  positionMinutes: 1 | 40,
  splits?: PositionSplits
) {
  return solvePositionFlow(
    players.map((p) => ({
      id: p.id,
      requestedMinutes: capacity(p),
      primaryPosition: p.primaryPosition,
      naturalPositions: naturalPositionsFor(p),
      compatiblePositions: compatiblePositionsFor(
        p,
        splits?.[p.id]?.map((item) => item.position)
      ),
      currentMinutes: new Map()
    })),
    costs,
    positionMinutes,
    splits
  );
}

function solvePositionFlow(
  players: ReadonlyArray<NormalizedPlayer>,
  costs?: RotationCosts,
  positionMinutes = ROTATION_POSITION_MINUTES,
  splits?: PositionSplits
): RotationProjectionResult {
  const source = 0;
  const firstPlayerNode = 1;
  const firstPositionNode = firstPlayerNode + players.length;
  const sink = firstPositionNode + ROTATION_POSITION_ORDER.length;
  const graph: FlowEdge[][] = Array.from(
    { length: sink + 1 },
    () => [] as FlowEdge[]
  );
  const positionFlowEdges = new Map<string, PositionFlowEdges[]>();
  const positionSinkEdges = new Map<RotationPosition, FlowEdge>();

  for (const [playerIndex, player] of players.entries()) {
    const playerNode = firstPlayerNode + playerIndex;
    if (costs) {
      for (let minute = 1; minute <= player.requestedMinutes; minute++) {
        addFlowEdge(
          graph,
          source,
          playerNode,
          1,
          costs.minute(player.id, minute)
        );
      }
    } else {
      addFlowEdge(graph, source, playerNode, player.requestedMinutes, 0);
    }
    const playerEdges: PositionFlowEdges[] = [];

    for (const position of player.compatiblePositions) {
      const positionIndex = ROTATION_POSITION_ORDER.indexOf(position);
      const positionNode = firstPositionNode + positionIndex;
      // An exact split caps every outgoing edge, including positions set to
      // zero. The residual graph can still move any unconstrained teammate.
      const split = splits?.[player.id];
      if (split) {
        const cap =
          split.find((item) => item.position === position)?.minutes ?? 0;
        if (cap > 0)
          playerEdges.push({
            position,
            edges: [addFlowEdge(graph, playerNode, positionNode, cap, 0)]
          });
        continue;
      }
      const currentMinutes = Math.min(
        player.requestedMinutes,
        player.currentMinutes.get(position) ?? 0
      );
      const edges: FlowEdge[] = [];

      if (currentMinutes > 0) {
        edges.push(
          addFlowEdge(graph, playerNode, positionNode, currentMinutes, 0)
        );
      }
      edges.push(
        addFlowEdge(
          graph,
          playerNode,
          positionNode,
          player.requestedMinutes,
          costs?.position(player.id, position) ??
            extraMinuteCost(player, position)
        )
      );
      playerEdges.push({ position, edges });
    }

    positionFlowEdges.set(player.id, playerEdges);
  }

  for (const [positionIndex, position] of ROTATION_POSITION_ORDER.entries()) {
    const positionNode = firstPositionNode + positionIndex;
    positionSinkEdges.set(
      position,
      addFlowEdge(graph, positionNode, sink, positionMinutes, 0)
    );
  }

  const requiredTotal = positionMinutes * ROTATION_POSITION_ORDER.length;
  const allocatedTotal = minCostMaxFlow(graph, source, sink, requiredTotal);

  if (allocatedTotal !== requiredTotal) {
    const unmetPositions = ROTATION_POSITION_ORDER.flatMap((position) => {
      const edge = positionSinkEdges.get(position);
      return edge !== undefined && edge.capacity > 0
        ? [{ position, minutes: edge.capacity }]
        : [];
    });
    return projectionError({
      code: "infeasible-position-coverage",
      message: `The requested player totals cannot cover ${positionMinutes} minutes at every position.`,
      requestedTotal: requiredTotal,
      allocatedTotal,
      unmetPositions
    });
  }

  const assignments: RotationAssignmentInput[] = [];
  for (const player of players) {
    const positionMinutes = (positionFlowEdges.get(player.id) ?? [])
      .map(({ position, edges }) => ({
        position,
        minutes: edges.reduce(
          (sum, edge) => sum + edge.originalCapacity - edge.capacity,
          0
        )
      }))
      .filter(({ minutes }) => minutes > 0);

    const assignedMinutes = positionMinutes.reduce(
      (sum, item) => sum + item.minutes,
      0
    );
    if (costs && !assignedMinutes) continue;
    if (!costs && assignedMinutes !== player.requestedMinutes) {
      return projectionError({
        code: "infeasible-position-coverage",
        message: `Unable to assign all requested minutes for player "${player.id}".`,
        playerId: player.id,
        requestedMinutes: player.requestedMinutes,
        requestedTotal: ROTATION_TOTAL_MINUTES,
        allocatedTotal
      });
    }

    assignments.push({ playerId: player.id, positionMinutes });
  }

  return { ok: true, assignments };
}

function extraMinuteCost(
  player: NormalizedPlayer,
  position: RotationPosition
): number {
  const positionIndex = ROTATION_POSITION_ORDER.indexOf(position);
  if (player.currentMinutes.has(position)) {
    return EXTRA_MINUTE_COST + positionIndex;
  }
  if (position === player.primaryPosition) {
    return EXTRA_MINUTE_COST + 10 + positionIndex;
  }
  const naturalIndex = player.naturalPositions.indexOf(position);
  if (naturalIndex >= 0) {
    return EXTRA_MINUTE_COST + 20 + naturalIndex * 5 + positionIndex;
  }
  const primaryIndex = ROTATION_POSITION_ORDER.indexOf(player.primaryPosition);
  const distance = Math.abs(positionIndex - primaryIndex);
  if (distance === 1) {
    return EXTRA_MINUTE_COST + 60 + positionIndex;
  }
  return EXTRA_MINUTE_COST + 150 + distance * 40 + positionIndex;
}

function addFlowEdge(
  graph: FlowEdge[][],
  from: number,
  to: number,
  capacity: number,
  cost: number
): FlowEdge {
  const fromEdges = graph[from];
  const toEdges = graph[to];
  if (fromEdges === undefined || toEdges === undefined) {
    throw new Error("Rotation flow graph node is out of range.");
  }

  const forward: FlowEdge = {
    to,
    reverseIndex: toEdges.length,
    capacity,
    originalCapacity: capacity,
    cost
  };
  const reverse: FlowEdge = {
    to: from,
    reverseIndex: fromEdges.length,
    capacity: 0,
    originalCapacity: 0,
    cost: -cost
  };
  fromEdges.push(forward);
  toEdges.push(reverse);
  return forward;
}

function minCostMaxFlow(
  graph: FlowEdge[][],
  source: number,
  sink: number,
  requestedFlow: number
): number {
  let flow = 0;

  while (flow < requestedFlow) {
    const distances = Array<number>(graph.length).fill(
      Number.POSITIVE_INFINITY
    );
    const previousNodes = Array<number>(graph.length).fill(-1);
    const previousEdges = Array<number>(graph.length).fill(-1);
    distances[source] = 0;

    for (let pass = 0; pass < graph.length - 1; pass += 1) {
      let changed = false;
      for (const [from, edges] of graph.entries()) {
        const fromDistance = distances[from];
        if (fromDistance === undefined || !Number.isFinite(fromDistance)) {
          continue;
        }
        for (const [edgeIndex, edge] of edges.entries()) {
          if (edge.capacity <= 0) {
            continue;
          }
          const candidate = fromDistance + edge.cost;
          const current = distances[edge.to];
          if (current !== undefined && candidate < current) {
            distances[edge.to] = candidate;
            previousNodes[edge.to] = from;
            previousEdges[edge.to] = edgeIndex;
            changed = true;
          }
        }
      }
      if (!changed) {
        break;
      }
    }

    const sinkDistance = distances[sink];
    if (sinkDistance === undefined || !Number.isFinite(sinkDistance)) {
      break;
    }

    let augmentingFlow = requestedFlow - flow;
    let node = sink;
    while (node !== source) {
      const previousNode = previousNodes[node];
      const previousEdge = previousEdges[node];
      if (
        previousNode === undefined ||
        previousEdge === undefined ||
        previousNode < 0 ||
        previousEdge < 0
      ) {
        return flow;
      }
      const edge = graph[previousNode]?.[previousEdge];
      if (edge === undefined) {
        return flow;
      }
      augmentingFlow = Math.min(augmentingFlow, edge.capacity);
      node = previousNode;
    }

    node = sink;
    while (node !== source) {
      const previousNode = previousNodes[node];
      const previousEdge = previousEdges[node];
      if (
        previousNode === undefined ||
        previousEdge === undefined ||
        previousNode < 0 ||
        previousEdge < 0
      ) {
        return flow;
      }
      const edge = graph[previousNode]?.[previousEdge];
      const reverse =
        edge === undefined ? undefined : graph[edge.to]?.[edge.reverseIndex];
      if (edge === undefined || reverse === undefined) {
        return flow;
      }
      edge.capacity -= augmentingFlow;
      reverse.capacity += augmentingFlow;
      node = previousNode;
    }
    flow += augmentingFlow;
  }

  return flow;
}

function projectionError(
  failure: RotationProjectionFailure
): RotationProjectionError {
  return { ok: false, failure };
}
