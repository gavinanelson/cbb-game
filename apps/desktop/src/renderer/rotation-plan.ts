import type {
  ProgramRosterView,
  RotationAssignmentInput,
  RotationCoaching,
  RotationGroup
} from "@cbb/contracts";
import {
  projectRotationAssignments,
  optimizePositionFlow,
  type PositionSplits,
  ROTATION_POSITION_ORDER as positions
} from "./rotation-projection.js";

export type RotationRoster = Pick<
  ProgramRosterView,
  "players" | "assignments" | "coaching"
>;
export type Player = RotationRoster["players"][number];
export type Position = Player["primaryPosition"];
export type Plan = {
  minutes: Record<string, number>;
  coaching: RotationCoaching;
  assignments?: RotationRoster["assignments"];
  splits?: PositionSplits;
};
export const positionLabel: Record<Position, string> = {
  pointGuard: "PG",
  shootingGuard: "SG",
  smallForward: "SF",
  powerForward: "PF",
  center: "C"
};
export const groupLabel: Record<RotationGroup["kind"], string> = {
  together: "Play together",
  anchor: "Keep at least one on",
  stagger: "Keep apart",
  limit: "Limit overlap",
  closing: "Close tight games"
};
export const isNaturalPosition = (player: Player, position: Position) =>
  player.primaryPosition === position ||
  player.secondaryPositions.includes(position);
export const positionDistance = (player: Player, position: Position) => {
  if (player.primaryPosition === position) return 0;
  if (player.secondaryPositions.includes(position)) return 1;
  const diff = Math.abs(
    positions.indexOf(player.primaryPosition) - positions.indexOf(position)
  );
  return diff + 1;
};
export const canPlay = (
  player: Player,
  position: Position,
  plan?: Plan
): boolean =>
  isNaturalPosition(player, position) ||
  (plan?.splits?.[player.id]?.some(
    (m) => m.position === position && m.minutes > 0
  ) ??
    false) ||
  (plan?.assignments
    ?.find((a) => a.playerId === player.id)
    ?.positionMinutes.some((m) => m.position === position && m.minutes > 0) ??
    false) ||
  plan?.coaching.starters[positions.indexOf(position)] === player.id;
export const available = (player: Player) =>
  player.canCompete &&
  player.eligibility === "eligible" &&
  player.availability !== "out";
export const playerName = (player: Player) =>
  player.firstName + " " + player.lastName;

export function defaultStarters(
  assignments: RotationAssignmentInput[]
): string[] {
  const options = positions.map((position) =>
    assignments
      .flatMap((a) => {
        const minutes =
          a.positionMinutes.find((item) => item.position === position)
            ?.minutes ?? 0;
        return minutes ? [{ id: a.playerId, minutes }] : [];
      })
      .sort((a, b) => b.minutes - a.minutes || (a.id < b.id ? -1 : 1))
  );
  const starters: string[] = [];
  function fill(): boolean {
    if (starters.length === 5) return true;
    for (const { id } of options[starters.length]!) {
      if (starters.includes(id)) continue;
      starters.push(id);
      if (fill()) return true;
      starters.pop();
    }
    return false;
  }
  return fill() ? starters : positions.map(() => "");
}

export function savedPlan(roster: RotationRoster): Plan {
  const byId = new Map(roster.players.map((p) => [p.id, p]));
  const splits: PositionSplits = {};
  for (const a of roster.assignments) {
    const player = byId.get(a.playerId);
    if (
      player &&
      a.positionMinutes.some(
        (m) => m.minutes > 0 && !isNaturalPosition(player, m.position)
      )
    ) {
      splits[a.playerId] = a.positionMinutes.map((m) => ({ ...m }));
    }
  }
  return {
    minutes: Object.fromEntries(
      roster.players.map((p) => [
        p.id,
        roster.assignments.find((a) => a.playerId === p.id)?.totalMinutes ?? 0
      ])
    ),
    coaching: roster.coaching ?? {
      starters: defaultStarters(roster.assignments),
      groups: []
    },
    ...(Object.keys(splits).length > 0 ? { splits } : {})
  };
}

export function projectPlan(roster: RotationRoster, plan: Plan) {
  return projectRotationAssignments(
    {
      players: roster.players,
      assignments: plan.assignments ?? roster.assignments
    },
    plan.minutes,
    plan.splits
  );
}

// Releasing both guards' locks can leave them at their original totals but
// different positions. The solver emits canonical player and position order.
function sameAssignments(a: Plan, b: Plan, roster: RotationRoster) {
  if (a.assignments === b.assignments) return true;
  const left = projectPlan(roster, a);
  const right = projectPlan(roster, b);
  return (
    left.ok &&
    right.ok &&
    JSON.stringify(left.assignments) === JSON.stringify(right.assignments)
  );
}

// Android and desktop can serialize coaching fields in different orders.
export function samePlan(a: Plan, b: Plan, roster: RotationRoster) {
  const sameIds = (left: string[], right: string[]) =>
    left.length === right.length && left.every((id, i) => id === right[i]);
  const { starters, groups } = a.coaching;
  return (
    sameIds(starters, b.coaching.starters) &&
    Object.keys(a.splits ?? {}).length === Object.keys(b.splits ?? {}).length &&
    Object.entries(a.splits ?? {}).every(([id, split]) => {
      const other = b.splits?.[id];
      return (
        other?.length === split.length &&
        split.every(
          (item, i) =>
            item.position === other[i]?.position &&
            item.minutes === other[i]?.minutes
        )
      );
    }) &&
    Object.keys(a.minutes).length === Object.keys(b.minutes).length &&
    Object.entries(a.minutes).every(([id, n]) => n === b.minutes[id]) &&
    groups.length === b.coaching.groups.length &&
    groups.every((g, i) => {
      const other = b.coaching.groups[i]!;
      return (
        g.kind === other.kind &&
        g.priority === other.priority &&
        g.name === other.name &&
        g.targetMinutes === other.targetMinutes &&
        g.maxOnFloor === other.maxOnFloor &&
        sameIds(g.playerIds, other.playerIds)
      );
    }) &&
    sameAssignments(a, b, roster)
  );
}

// A role exchange moves the start and minute allocation together. Named
// groups still refer to the players the coach selected.
export function exchangeRotation(
  plan: Plan,
  first: string,
  second: string
): Plan {
  return {
    ...plan,
    minutes: {
      ...plan.minutes,
      [first]: plan.minutes[second]!,
      [second]: plan.minutes[first]!
    },
    coaching: {
      ...plan.coaching,
      starters: plan.coaching.starters.map((id) =>
        id === first ? second : id === second ? first : id
      )
    }
  };
}

function fitsTogether(
  players: Player[],
  plan?: Plan,
  occupied: Position[] = []
): boolean {
  const [first, ...rest] = players;
  return (
    first === undefined ||
    positions.some(
      (position) =>
        !occupied.includes(position) &&
        canPlay(first, position, plan) &&
        fitsTogether(rest, plan, [...occupied, position])
    )
  );
}

export function groupIssue(
  group: RotationGroup,
  players: Player[],
  minutes: Plan["minutes"],
  plan?: Plan
): string | undefined {
  if (
    !group.name.trim() ||
    group.name.trim().length > 40 ||
    /\p{Cc}/u.test(group.name)
  )
    return "Give this group a name of up to 40 characters.";
  const members = players.filter((p) => group.playerIds.includes(p.id));
  if (
    members.length < 2 ||
    members.length > 5 ||
    members.length !== group.playerIds.length
  )
    return "Choose two to five different players.";
  for (const member of members) {
    if (!available(member) || !minutes[member.id])
      return `Give ${playerName(member)} minutes or remove him from ${group.name}.`;
  }
  if (
    (group.kind === "together" || group.kind === "closing") &&
    !fitsTogether(members, plan)
  )
    return `${group.name} needs players who can cover different positions.`;
  if (
    group.kind === "limit" &&
    (!group.maxOnFloor || group.maxOnFloor >= members.length)
  )
    return "Set a limit below the number of players in the group.";
  if (
    group.targetMinutes != null &&
    (!Number.isInteger(group.targetMinutes) ||
      group.targetMinutes < 1 ||
      group.targetMinutes > 40)
  )
    return "Choose a shared target of 1 to 40 minutes.";
  return undefined;
}

export function coachingIssue(
  plan: Plan,
  players: Player[],
  assignments?: ReadonlyArray<
    Pick<RotationAssignmentInput, "playerId" | "positionMinutes">
  >
): string | undefined {
  const { starters, groups } = plan.coaching;
  const assignedList = plan.assignments ?? assignments;
  for (const [index, position] of positions.entries()) {
    const player = players.find((p) => p.id === starters[index]);
    if (!player || !available(player))
      return `Choose an eligible ${positionLabel[position]} starter.`;
    if (
      !isNaturalPosition(player, position) &&
      !(
        plan.splits?.[player.id]?.some(
          (m) => m.position === position && m.minutes > 0
        ) ?? false
      ) &&
      !(
        assignedList
          ?.find((a) => a.playerId === player.id)
          ?.positionMinutes.some(
            (m) => m.position === position && m.minutes > 0
          ) ?? false
      )
    )
      return `Choose an eligible ${positionLabel[position]} starter.`;
    if (!plan.minutes[player.id])
      return `Give ${playerName(player)} minutes or choose a new starting ${positionLabel[position]}.`;
    if (starters.indexOf(player.id) !== index)
      return `${playerName(player)} can start at only one position.`;
  }
  for (const group of groups) {
    const issue = groupIssue(group, players, plan.minutes, plan);
    if (issue) return issue;
  }
  return undefined;
}

// Force the requested starter into his slot, then preserve the other four
// where possible. A direct swap isn't enough if a third player has to move.
export function changeStarter(
  plan: Plan,
  players: Player[],
  slot: number,
  id: string
) {
  const current = plan.coaching.starters;
  const active = players.filter((p) => available(p) && plan.minutes[p.id]);
  const starterSplits: PositionSplits = {};
  for (const player of active) {
    const extra = new Set<Position>();
    for (const item of plan.splits?.[player.id] ?? []) {
      if (item.minutes > 0) extra.add(item.position);
    }
    for (const item of plan.assignments?.find((a) => a.playerId === player.id)
      ?.positionMinutes ?? []) {
      if (item.minutes > 0) extra.add(item.position);
    }
    if (extra.size > 0) {
      starterSplits[player.id] = [...extra].map((position) => ({
        position,
        minutes: 1
      }));
    }
  }
  const result = optimizePositionFlow(
    active,
    () => 1,
    {
      minute: (playerId) => -(plan.minutes[playerId] ?? 0),
      position: (playerId, position) => {
        const index = positions.indexOf(position);
        if (index === slot) return playerId === id ? 0 : 100000;
        if (current[index] === playerId) return 0;
        return current.includes(playerId) ? 1000 : 10000;
      }
    },
    1,
    Object.keys(starterSplits).length > 0 ? starterSplits : undefined
  );
  if (!result.ok) return;
  const next = defaultStarters(result.assignments);
  return next[slot] === id ? next : undefined;
}

// Promote any available eligible player into a starting slot. If the player
// currently has 0 minutes, swap minutes with the outgoing starter (or assign
// 24 minutes) so changing a starter works in one tap. If playing out of his
// natural position, pin his position split to that slot so he actually plays
// there in games.
export function promoteStarter(
  plan: Plan,
  players: Player[],
  slot: number,
  id: string,
  limit: (p: Player) => number = () => 40
): Plan | undefined {
  const incoming = players.find((p) => p.id === id);
  const targetPos = positions[slot]!;
  if (!incoming || !available(incoming)) return undefined;
  const minutes = { ...plan.minutes };
  const outgoingId = plan.coaching.starters[slot];
  if (!minutes[id]) {
    const outgoingMin =
      outgoingId && outgoingId !== id ? (minutes[outgoingId] ?? 0) : 0;
    const grant = Math.min(limit(incoming), outgoingMin > 0 ? outgoingMin : 24);
    minutes[id] = Math.max(1, grant);
    if (outgoingId && outgoingId !== id && outgoingMin > 0) {
      minutes[outgoingId] = Math.max(0, outgoingMin - minutes[id]!);
    }
  }
  const splits = { ...plan.splits };
  const existingSplit = splits[id];
  const hasTargetPos = existingSplit?.some(
    (m) => m.position === targetPos && m.minutes > 0
  );
  if (!isNaturalPosition(incoming, targetPos) && !hasTargetPos) {
    splits[id] = [{ position: targetPos, minutes: minutes[id]! }];
  } else if (existingSplit) {
    const splitSum = existingSplit.reduce((sum, m) => sum + m.minutes, 0);
    if (splitSum !== minutes[id]) {
      splits[id] = [{ position: targetPos, minutes: minutes[id]! }];
    }
  }
  const candidatePlan: Plan = { ...plan, minutes, splits };
  const starters = changeStarter(candidatePlan, players, slot, id);
  if (!starters) return undefined;
  return {
    ...candidatePlan,
    coaching: { ...plan.coaching, starters }
  };
}

// Assign a player directly to a chosen position (natural or out-of-position).
// If the player currently has 0 minutes, gives him 20 minutes (capped by limit)
// so tapping SF on a reserve PF immediately puts him in the rotation at SF.
export function assignPlayerPosition(
  plan: Plan,
  player: Player,
  position: Position,
  limit: (p: Player) => number = () => 40
): Plan {
  const current = plan.minutes[player.id] ?? 0;
  const targetMinutes = current > 0 ? current : Math.min(limit(player), 20);
  const minutes = { ...plan.minutes, [player.id]: targetMinutes };
  const splits = {
    ...plan.splits,
    [player.id]: targetMinutes > 0 ? [{ position, minutes: targetMinutes }] : []
  };
  return { ...plan, minutes, splits };
}

// Each option is ordered like the eligible positions in the editor.
export function splitOptions(total: number, count: number): number[][] {
  if (!total || count < 2) return [];
  const options: number[][] = [];
  for (let i = 0; i < count; i++) {
    const single = Array<number>(count).fill(0);
    single[i] = total;
    options.push(single);
    for (let j = i + 1; j < count; j++) {
      const half = Math.ceil(total / 2);
      const third = Math.round(total / 3);
      const amounts = count === 2 ? [total - third, half, third] : [half];
      for (const n of new Set(amounts)) {
        if (!n || n === total) continue;
        const pair = [...single];
        pair[i] = n;
        pair[j] = total - n;
        options.push(pair);
      }
    }
  }
  return options;
}

// Start from the displayed projection, including any earlier auto-balancing.
// A position edit must never borrow coverage from another spot.
export function editPositionShares(
  roster: RotationRoster,
  plan: Plan,
  current: RotationAssignmentInput[],
  position: Position,
  edits: Record<string, number>,
  limit: (p: Player) => number
): { plan: Plan; issue?: never } | { issue: string; plan?: never } {
  const minutes = { ...plan.minutes };
  const splits = { ...plan.splits };
  const allocations = new Map(
    current.map((a) => [a.playerId, a.positionMinutes])
  );
  const slot = positionLabel[position];
  for (const [id, value] of Object.entries(edits)) {
    const player = roster.players.find((p) => p.id === id);
    if (!player || !available(player))
      return { issue: "Choose an available " + slot + "." };
    const before = allocations.get(id) ?? [];
    const was = before.find((m) => m.position === position)?.minutes ?? 0;
    if (was === value) continue;
    const other = minutes[id]! - was;
    const max = limit(player) - other;
    const name = playerName(player);
    if (!Number.isInteger(value) || value < 0 || value > max)
      return {
        issue: name + " can play 0–" + max + " whole minutes at " + slot + "."
      };
    if (!value && !other) {
      if (plan.coaching.starters.includes(id))
        return {
          issue:
            "Change the starter before removing " + name + " from the rotation."
        };
      const group = plan.coaching.groups.find((g) => g.playerIds.includes(id));
      if (group)
        return {
          issue:
            "Remove " +
            name +
            " from " +
            group.name +
            " or keep at least one minute."
        };
    }
    const next = before.filter((m) => m.position !== position);
    if (value) next.push({ position, minutes: value });
    next.sort(
      (a, b) => positions.indexOf(a.position) - positions.indexOf(b.position)
    );
    minutes[id] = other + value;
    allocations.set(id, next);
    splits[id] = next;
  }
  const assignments = Array.from(
    allocations,
    ([playerId, positionMinutes]) => ({
      playerId,
      positionMinutes,
      totalMinutes: minutes[playerId]!
    })
  ).filter((a) => a.totalMinutes);
  const left =
    40 -
    assignments.reduce(
      (n, a) =>
        n +
        (a.positionMinutes.find((m) => m.position === position)?.minutes ?? 0),
      0
    );
  if (left)
    return {
      issue:
        (left > 0 ? "Assign " : "Remove ") +
        Math.abs(left) +
        " more " +
        slot +
        (Math.abs(left) === 1 ? " minute." : " minutes.")
    };
  return { plan: { ...plan, minutes, splits, assignments } };
}

// Keep explicit position choices fixed. First try the current player totals.
// Only if that fails, rebalance the smallest number of teammate minutes.
export function setPositionMinutes(
  roster: RotationRoster,
  plan: Plan,
  player: Player,
  split: RotationAssignmentInput["positionMinutes"],
  limit: (p: Player) => number,
  auto: boolean
): Plan | undefined {
  const total = split.reduce((sum, item) => sum + item.minutes, 0);
  if (
    !available(player) ||
    total > limit(player) ||
    total > 40 ||
    new Set(split.map((item) => item.position)).size !== split.length ||
    split.some((item) => !Number.isInteger(item.minutes) || item.minutes < 0)
  )
    return;
  const splits = {
    ...plan.splits,
    [player.id]: split.filter((item) => item.minutes > 0)
  };
  const minutes = { ...plan.minutes, [player.id]: total };
  const next = { ...plan, splits, minutes };
  if (!auto || projectRotationAssignments(roster, minutes, splits).ok)
    return next;

  const required = new Set([
    ...plan.coaching.starters,
    ...plan.coaching.groups.flatMap((g) => g.playerIds)
  ]);
  const players = roster.players.filter(available);
  // All 200 minutes together cost less than missing a single fixed minute.
  const result = optimizePositionFlow(
    players,
    (p) => (splits[p.id] ? minutes[p.id]! : limit(p)),
    {
      position: () => 0,
      minute: (id, n) => {
        if (splits[id] || (n === 1 && required.has(id))) return -100000;
        if (n <= minutes[id]!) return 0;
        return minutes[id] ? 100 : 101;
      }
    },
    40,
    splits
  );
  if (!result.ok) return;
  const totals = new Map(
    result.assignments.map((a) => [
      a.playerId,
      a.positionMinutes.reduce((sum, m) => sum + m.minutes, 0)
    ])
  );
  for (const id of Object.keys(minutes)) {
    const value = totals.get(id) ?? 0;
    if (
      (splits[id] && value !== minutes[id]) ||
      (required.has(id) && !value && !splits[id])
    )
      return;
    minutes[id] = value;
  }
  return next;
}

// Try active players with a matching position first. The flow solver can also
// move a swing player between positions to make a transfer feasible.
export function redistribute(
  roster: RotationRoster,
  plan: Plan,
  target: Player,
  requested: number,
  limit: (p: Player) => number = () => 40
): Plan["minutes"] | undefined {
  const next = { ...plan.minutes };
  const dir = Math.sign(requested - next[target.id]!);
  const required = new Set([
    ...plan.coaching.starters,
    ...plan.coaching.groups.flatMap((g) => g.playerIds)
  ]);
  const candidates = roster.players.filter(
    (p) => p.id !== target.id && available(p) && !plan.splits?.[p.id]
  );
  const priority = (p: Player) =>
    (next[p.id] ? 0 : 1000) +
    (p.primaryPosition === target.primaryPosition
      ? 0
      : isNaturalPosition(p, target.primaryPosition) ||
          isNaturalPosition(target, p.primaryPosition)
        ? 100
        : 200) +
    (plan.coaching.starters.includes(p.id) ? 50 : 0) +
    next[p.id]!;
  candidates.sort((a, b) => priority(a) - priority(b));
  for (const p of candidates) {
    let low = 0,
      high = Math.min(
        Math.abs(requested - next[target.id]!),
        dir > 0
          ? next[p.id]! - (required.has(p.id) ? 1 : 0)
          : limit(p) - next[p.id]!
      );
    const attempt = (n: number) => ({
      ...next,
      [target.id]: next[target.id]! + dir * n,
      [p.id]: next[p.id]! - dir * n
    });
    while (low < high) {
      const n = Math.ceil((low + high) / 2);
      if (projectRotationAssignments(roster, attempt(n), plan.splits).ok)
        low = n;
      else high = n - 1;
    }
    Object.assign(next, attempt(low));
    if (next[target.id] === requested) return next;
  }
  // Fallback to global min-cost flow holding target fixed at requested minutes
  // so multi-position shifts succeed instead of rejecting the user's edit.
  const eligible = roster.players.filter((p) => available(p));
  const flow = optimizePositionFlow(
    eligible,
    (p) =>
      p.id === target.id
        ? requested
        : plan.splits?.[p.id]
          ? (plan.minutes[p.id] ?? 0)
          : limit(p),
    {
      position: () => 0,
      minute: (id, n) => {
        if (id === target.id) return -100000;
        if (plan.splits?.[id] || (n === 1 && required.has(id))) return -100000;
        const cur = plan.minutes[id] ?? 0;
        if (n <= cur) return -(cur - n);
        return cur > 0 ? 100 + (n - cur) * 10 : 250 + n * 15;
      }
    },
    40,
    plan.splits
  );
  if (!flow.ok) return undefined;
  const solved: Plan["minutes"] = Object.fromEntries(
    roster.players.map((p) => [p.id, 0])
  );
  for (const a of flow.assignments) {
    solved[a.playerId] = a.positionMinutes.reduce(
      (sum, m) => sum + m.minutes,
      0
    );
  }
  if (solved[target.id] !== requested) return undefined;
  if (
    roster.players.some(
      (p) =>
        p.id !== target.id && required.has(p.id) && (solved[p.id] ?? 0) === 0
    )
  )
    return undefined;
  return solved;
}

// Decompose an integral player × position allocation into 40 legal fives.
// A player with as many minutes left as there are fives left must be included
// now. Matching those players first keeps the remainder decomposable.
export function projectedFives(
  assignments: RotationAssignmentInput[],
  groups: RotationGroup[]
): string[][] {
  const remaining = assignments.map((a) => ({
    id: a.playerId,
    minutes: positions.map(
      (p) => a.positionMinutes.find((m) => m.position === p)?.minutes ?? 0
    ),
    total: a.positionMinutes.reduce((sum, m) => sum + m.minutes, 0)
  }));
  const fives: string[][] = [];
  for (let left = 40; left > 0; left--) {
    const occupied = new Map<number, (typeof remaining)[number]>();
    function place(
      player: (typeof remaining)[number],
      visited: Set<number>
    ): boolean {
      for (const [position, minutes] of player.minutes.entries()) {
        if (!minutes || visited.has(position)) continue;
        visited.add(position);
        const other = occupied.get(position);
        if (!other || place(other, visited)) {
          occupied.set(position, player);
          return true;
        }
      }
      return false;
    }
    remaining.sort((a, b) => b.total - a.total);
    for (const player of remaining) {
      place(player, new Set());
      if (occupied.size === 5) break;
    }
    fives.push(
      positions.map((_, index) => {
        const player = occupied.get(index)!;
        player.minutes[index]!--;
        player.total--;
        return player.id;
      })
    );
  }
  const rules = groups.filter((g) => g.kind !== "closing");
  if (!rules.length) return fives;
  // Improve overlap by trading same-position minutes. These are estimates,
  // never substitution times. The game engine owns live decisions.
  const counts = rules.map(
    (g) => fives.filter((f) => groupMatches(g, f)).length
  );
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (const [i, a] of fives.entries())
      for (let j = i + 1; j < fives.length; j++) {
        const b = fives[j]!;
        for (let p = 0; p < 5; p++) {
          const x = a[p]!,
            y = b[p]!;
          if (a.includes(y) || b.includes(x)) continue;
          const delta = rules.map(
            (g) => -Number(groupMatches(g, a)) - Number(groupMatches(g, b))
          );
          a[p] = y;
          b[p] = x;
          let gain = 0;
          for (const [k, g] of rules.entries()) {
            delta[k]! +=
              Number(groupMatches(g, a)) + Number(groupMatches(g, b));
            const cap = g.targetMinutes ?? 40;
            gain +=
              { high: 36, normal: 6, low: 1 }[g.priority] *
              (Math.min(cap, counts[k]! + delta[k]!) -
                Math.min(cap, counts[k]!));
          }
          if (gain > 0) {
            counts.forEach((n, k) => {
              counts[k] = n + delta[k]!;
            });
            changed = true;
          } else {
            a[p] = x;
            b[p] = y;
          }
        }
      }
    if (!changed) break;
  }
  return fives;
}

export function groupMatches(group: RotationGroup, five: string[]): boolean {
  const n = group.playerIds.filter((id) => five.includes(id)).length;
  switch (group.kind) {
    case "anchor":
      return n > 0;
    case "stagger":
      return n <= 1;
    case "limit":
      return n <= (group.maxOnFloor ?? 1);
    default:
      return n === group.playerIds.length;
  }
}

export function projectedRows(fives: string[][]) {
  const lineups = new Map<string, { ids: string[]; minutes: number }>();
  for (const ids of fives) {
    // Each column names a position. Preserve slot order when guards swap.
    const key = JSON.stringify(ids);
    const row = lineups.get(key) ?? { ids, minutes: 0 };
    row.minutes++;
    lineups.set(key, row);
  }
  return [...lineups.values()].sort((a, b) => b.minutes - a.minutes);
}
