import type { RotationGroup } from "@cbb/contracts";
import {
  available,
  canPlay,
  coachingIssue,
  defaultStarters,
  exchangeRotation,
  groupMatches,
  isNaturalPosition,
  positionDistance,
  type Plan,
  type Player,
  type RotationRoster
} from "./rotation-plan.js";
import {
  optimizePositionFlow,
  projectRotationAssignments,
  ROTATION_POSITION_ORDER as positions
} from "./rotation-projection.js";

type Recommendation =
  { plan: Plan; message: string } | { message: string; plan?: never };

// Each point costs ten units. Fresh legs matter most late in a long shift.
// Position coverage stays mandatory even on a team with no backup at a spot.
function loadCost(p: Player, minute: number) {
  const fatigue = p.fatigue ?? 0;
  const workload = p.workload ?? 0;
  const comfortable = Math.round(
    17 + (p.stamina ?? 70) / 8 - fatigue / 10 - workload / 20
  );
  return (
    Math.round(fatigue * 1.4 + workload * 0.4) +
    Math.max(0, minute - 10) * 2 +
    Math.max(0, minute - comfortable) * 13 +
    Math.max(0, minute - 34) * 60
  );
}

function preferenceCost(groups: RotationGroup[], minute: number) {
  let cost = 0;
  for (const g of groups) {
    const weight = { high: 3, normal: 2, low: 1 }[g.priority];
    const share = 40 / g.playerIds.length;
    if (g.kind === "together" && minute <= (g.targetMinutes ?? 16))
      cost -= weight * (g.targetMinutes ? 80 : 14);
    if (g.kind === "anchor" && minute <= Math.ceil(share)) cost -= weight * 24;
    if (g.kind === "closing" && minute <= 8) cost -= weight * 18;
    if (
      (g.kind === "stagger" || g.kind === "limit") &&
      minute > Math.ceil(share * (g.maxOnFloor ?? 1))
    )
      cost += weight * 24;
  }
  // A group member must appear in the rotation, even in a deep backcourt.
  return cost - (groups.length && minute === 1 ? 100000 : 0);
}

export function autoRotation(
  roster: RotationRoster,
  groups: RotationGroup[],
  limit: (p: Player) => number
): Recommendation {
  const players = roster.players
    .filter((p) => available(p) && limit(p) > 0)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const byId = new Map(players.map((p) => [p.id, p]));
  const rules = new Map(
    players.map((p) => [p.id, groups.filter((g) => g.playerIds.includes(p.id))])
  );
  const position = (id: string, slot: Player["primaryPosition"]) => {
    const p = byId.get(id)!;
    const fit = p.positionOveralls?.[positions.indexOf(slot)] ?? p.overall;
    const dist = positionDistance(p, slot);
    const outPenalty =
      dist === 0 ? 0 : dist === 1 ? 8 : dist === 2 ? 120 : 320 + dist * 60;
    return (100 - fit) * 10 + outPenalty;
  };
  const assigned = optimizePositionFlow(
    players,
    limit,
    {
      position,
      minute: (id, n) =>
        loadCost(byId.get(id)!, n) + preferenceCost(rules.get(id)!, n)
    },
    40
  );
  if (!assigned.ok)
    return {
      message:
        "Auto-set needs enough eligible players to cover 40 minutes at every position. Check availability."
    };
  const minutes: Plan["minutes"] = Object.fromEntries(
    roster.players.map((p) => [p.id, 0])
  );
  for (const a of assigned.assignments)
    minutes[a.playerId] = a.positionMinutes.reduce(
      (n, item) => n + item.minutes,
      0
    );
  const active = players.filter((p) => minutes[p.id]);
  // Match starters globally so a versatile guard cannot strand another spot.
  const opening = optimizePositionFlow(
    active,
    () => 1,
    {
      position,
      minute: (id) => loadCost(byId.get(id)!, 1) - minutes[id]! * 4
    },
    1
  );
  if (!opening.ok)
    return { message: "Auto-set could not find five eligible starters." };
  const starters = defaultStarters(opening.assignments);
  // Resolve avoidable opening conflicts without sacrificing legal coverage.
  // Each accepted replacement strictly improves the weighted lineup score.
  function openingCost(five: string[]) {
    const talent = five.reduce(
      (sum, id, i) =>
        sum +
        position(id, positions[i]!) +
        loadCost(byId.get(id)!, 1) -
        minutes[id]! * 4,
      0
    );
    return groups.reduce(
      (cost, g) =>
        g.kind === "closing" || groupMatches(g, five)
          ? cost
          : cost + { low: 30, normal: 110, high: 280 }[g.priority],
      talent
    );
  }
  if (groups.some((g) => g.kind !== "closing")) {
    for (let pass = 0; pass < 5; pass++) {
      let best = openingCost(starters);
      let change: { slot: number; id: string } | undefined;
      for (const [slot, pos] of positions.entries()) {
        for (const p of active) {
          if (starters.includes(p.id) || !canPlay(p, pos)) continue;
          const candidate = [...starters];
          candidate[slot] = p.id;
          const cost = openingCost(candidate);
          if (cost < best) {
            best = cost;
            change = { slot, id: p.id };
          }
        }
      }
      if (!change) break;
      starters[change.slot] = change.id;
    }
  }
  const nextGroups = [...groups];
  if (!groups.length) {
    const handlers = active
      .filter((p) => isNaturalPosition(p, "pointGuard"))
      .sort(
        (a, b) =>
          minutes[b.id]! - minutes[a.id]! ||
          position(a.id, "pointGuard") - position(b.id, "pointGuard")
      )
      .slice(0, 2);
    if (
      handlers.length === 2 &&
      handlers.reduce((sum, p) => sum + minutes[p.id]!, 0) >= 40
    )
      nextGroups.push({
        name: "Ball handlers",
        kind: "anchor",
        priority: "normal",
        playerIds: handlers.map((p) => p.id)
      });
    nextGroups.push({
      name: "Closing five",
      kind: "closing",
      priority: "normal",
      playerIds: starters
    });
    // Price the suggested groups exactly as we would on a subsequent tap.
    const draft = autoRotation(roster, nextGroups, limit);
    return {
      ...draft,
      message: draft.message.replace("Groups kept", "Groups added")
    };
  }
  const plan = {
    minutes,
    coaching: { starters, groups: nextGroups },
    assignments: assigned.assignments.map((a) => ({
      ...a,
      totalMinutes: minutes[a.playerId]!
    }))
  };
  const issue = coachingIssue(plan, roster.players);
  if (issue) return { message: issue };
  const short = nextGroups.find(
    (g) =>
      g.targetMinutes &&
      g.playerIds.some((id) => minutes[id]! < g.targetMinutes!)
  );
  return {
    plan,
    message: short
      ? `Review the shared goal for ${short.name}.`
      : `${active.length} players · Groups kept`
  };
}

// Swap roles and workloads, keeping the instructions attached to the people.
export function tryExchangeRotation(
  roster: RotationRoster,
  plan: Plan,
  a: Player,
  b: Player,
  limit: (p: Player) => number
): Plan | undefined {
  if (!available(a) || !available(b) || a.id === b.id) return;
  const x = plan.minutes[a.id]!,
    y = plan.minutes[b.id]!;
  if (x !== y && (plan.splits?.[a.id] || plan.splits?.[b.id])) return;
  if (x > limit(b) || y > limit(a)) return;
  const next = exchangeRotation(plan, a.id, b.id);
  const { starters } = next.coaching;
  if (x === y && !starters.includes(a.id) && !starters.includes(b.id)) return;
  if (
    !coachingIssue(next, roster.players) &&
    projectRotationAssignments(roster, next.minutes, next.splits).ok
  )
    return next;
}

// Balance any partial or over-allocated draft to a legal 200-minute, 5 × 40
// rotation while staying as close as possible to the coach's chosen minutes.
export function balanceDraftRotation(
  roster: RotationRoster,
  plan: Plan,
  limit: (p: Player) => number
): Recommendation {
  const players = roster.players
    .filter((p) => available(p) && limit(p) > 0)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const byId = new Map(players.map((p) => [p.id, p]));
  const startersSet = new Set(plan.coaching.starters);
  const groupMemberSet = new Set(
    plan.coaching.groups.flatMap((g) => g.playerIds)
  );
  const positionCost = (id: string, slot: Player["primaryPosition"]) => {
    const p = byId.get(id)!;
    const fit = p.positionOveralls?.[positions.indexOf(slot)] ?? p.overall;
    const dist = positionDistance(p, slot);
    const outPenalty =
      dist === 0 ? 0 : dist === 1 ? 8 : dist === 2 ? 32 : 120 + dist * 40;
    return (100 - fit) * 2 + outPenalty;
  };
  const minuteCost = (id: string, n: number) => {
    const want = Math.min(plan.minutes[id] ?? 0, limit(byId.get(id)!));
    const required = startersSet.has(id) || groupMemberSet.has(id);
    let cost = 0;
    if (required && n === 1) cost -= 2000;
    if (want > 0) {
      if (n <= want) {
        // Keep requested minutes; if trimming is required, trim from the top.
        cost -= 500 + (want - n) * 4;
      } else {
        // Adding minutes above target prefers spreading additions gently.
        cost += 40 + (n - want) * 22;
      }
    } else {
      // Only pull a 0-minute reserve in if needed for position coverage.
      cost += 450 + n * 28;
    }
    return cost;
  };
  // Preserve explicit coach position locks (like playing a PF at SF) whenever
  // feasible; fall back to unconstrained position balancing only if the locks
  // themselves conflict (e.g. >40 locked minutes at one spot).
  const hasLocks =
    plan.splits !== undefined && Object.keys(plan.splits).length > 0;
  const lockedAssigned = hasLocks
    ? optimizePositionFlow(
        players,
        (p) => (plan.splits?.[p.id] ? (plan.minutes[p.id] ?? 0) : limit(p)),
        { position: positionCost, minute: minuteCost },
        40,
        plan.splits
      )
    : undefined;
  const keptLocks = lockedAssigned?.ok === true;
  const assigned = keptLocks
    ? lockedAssigned
    : optimizePositionFlow(
        players,
        limit,
        { position: positionCost, minute: minuteCost },
        40
      );
  if (!assigned.ok) {
    return {
      message:
        "Need enough healthy players to cover 40 minutes at every position."
    };
  }
  const minutes: Plan["minutes"] = Object.fromEntries(
    roster.players.map((p) => [p.id, 0])
  );
  for (const a of assigned.assignments) {
    minutes[a.playerId] = a.positionMinutes.reduce(
      (n, item) => n + item.minutes,
      0
    );
  }
  // Keep current starters whenever still legal; otherwise fill cleanly.
  const currentStartersValid =
    plan.coaching.starters.length === 5 &&
    new Set(plan.coaching.starters).size === 5 &&
    plan.coaching.starters.every((id, i) => {
      const p = byId.get(id);
      return (
        p !== undefined && minutes[id]! > 0 && canPlay(p, positions[i]!, plan)
      );
    });
  let starters = plan.coaching.starters;
  if (!currentStartersValid) {
    const active = players.filter((p) => minutes[p.id]! > 0);
    const opening = optimizePositionFlow(
      active,
      () => 1,
      {
        position: (id, slot) => {
          const index = positions.indexOf(slot);
          return plan.coaching.starters[index] === id
            ? -200
            : startersSet.has(id)
              ? -40
              : positionCost(id, slot);
        },
        minute: (id) => -minutes[id]! * 4
      },
      1
    );
    if (!opening.ok) {
      return { message: "Could not find five eligible starters." };
    }
    starters = defaultStarters(opening.assignments);
  }
  const nextGroups = plan.coaching.groups.filter((g) =>
    g.playerIds.every((id) => (minutes[id] ?? 0) > 0)
  );
  const nextPlan: Plan = {
    minutes,
    coaching: { starters, groups: nextGroups },
    ...(keptLocks && plan.splits ? { splits: plan.splits } : {}),
    assignments: assigned.assignments.map((a) => ({
      ...a,
      totalMinutes: minutes[a.playerId]!
    }))
  };
  const activeCount = Object.values(minutes).filter((n) => n > 0).length;
  return {
    plan: nextPlan,
    message: `Balanced to 200 minutes (${activeCount} players · 5 × 40 covered).`
  };
}
