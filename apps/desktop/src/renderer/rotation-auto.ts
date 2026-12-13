import type { RotationGroup } from "@cbb/contracts";
import {
  available,
  canPlay,
  coachingIssue,
  defaultStarters,
  groupMatches,
  playerName,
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
    return (100 - fit) * 10 + Number(slot !== p.primaryPosition) * 8;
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
      .filter((p) => canPlay(p, "pointGuard"))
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
  const leader = active.reduce((best, p) =>
    minutes[p.id]! > minutes[best.id]! ? p : best
  );
  const detail = short
    ? `Review the shared goal for ${short.name}.`
    : `${playerName(leader)} leads with ${minutes[leader.id]} min.`;
  return {
    plan,
    message: `${active.length} players · ${groups.length ? "Groups kept" : "Groups added"}. ${detail}`
  };
}

// Swap roles and workloads, keeping the instructions attached to the people.
export function exchangeRotation(
  roster: RotationRoster,
  plan: Plan,
  a: Player,
  b: Player,
  limit: (p: Player) => number
): Plan | undefined {
  if (!available(a) || !available(b) || a.id === b.id) return;
  const x = plan.minutes[a.id]!,
    y = plan.minutes[b.id]!;
  if (x > limit(b) || y > limit(a)) return;
  const starters = plan.coaching.starters.map((id) =>
    id === a.id ? b.id : id === b.id ? a.id : id
  );
  if (x === y && !starters.includes(a.id) && !starters.includes(b.id)) return;
  const minutes = { ...plan.minutes, [a.id]: y, [b.id]: x };
  const next = { minutes, coaching: { ...plan.coaching, starters } };
  if (
    !coachingIssue(next, roster.players) &&
    projectRotationAssignments(roster, minutes).ok
  )
    return next;
}
