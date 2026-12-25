import {
  autoRotation,
  balanceDraftRotation,
  tryExchangeRotation
} from "./rotation-auto.js";
import type { RotationGroup } from "@cbb/contracts";
import { describe, it, expect } from "vitest";
import {
  ROTATION_POSITION_ORDER as positions,
  projectRotationAssignments
} from "./rotation-projection.js";
import {
  setPositionMinutes,
  editPositionShares,
  projectPlan,
  splitOptions,
  assignPlayerPosition,
  changeStarter,
  promoteStarter,
  coachingIssue,
  groupIssue,
  defaultStarters,
  projectedFives,
  projectedRows,
  redistribute,
  savedPlan,
  samePlan,
  groupMatches,
  type Player,
  type RotationRoster
} from "./rotation-plan.js";

function roster(): RotationRoster {
  const players: Player[] = Array.from({ length: 10 }, (_, i) => ({
    id: "p" + i,
    firstName: "Player",
    lastName: String(i),
    classYear: "senior",
    availability: "available",
    canCompete: true,
    eligibility: "eligible",
    primaryPosition: positions[i % 5]!,
    secondaryPositions: [],
    jerseyNumber: String(i),
    overall: 70,
    heightInches: 75,
    weightPounds: 185
  }));
  const assignments = players.map((p, i) => {
    const totalMinutes = [30, 26, 26, 24, 26, 10, 14, 14, 16, 14][i]!;
    return {
      playerId: p.id,
      positionMinutes: [{ position: p.primaryPosition, minutes: totalMinutes }],
      totalMinutes
    };
  });
  return { players, assignments };
}
const pair: RotationGroup = {
  name: "Inside out",
  kind: "together",
  priority: "high",
  playerIds: ["p0", "p4"]
};

describe("flexible rotation plan", () => {
  it("keeps minute targets independent of which eligible player starts", () => {
    const team = roster();
    const plan = savedPlan(team);
    expect(plan.coaching.starters).toEqual(["p0", "p1", "p2", "p3", "p4"]);
    plan.coaching.starters[0] = "p5";
    expect(coachingIssue(plan, team.players)).toBeUndefined();
    expect(plan.minutes.p5).toBe(10);
    expect(savedPlan({ ...team, coaching: plan.coaching })).toEqual(plan);
    plan.coaching.starters[0] = "p2";
    expect(coachingIssue(plan, team.players)).toContain("PG");
  });
  it("backtracks when the first choice is the only starter for another slot", () => {
    const choices = roster().assignments.slice(0, 5);
    choices[0]!.positionMinutes.push({
      position: "shootingGuard",
      minutes: 10
    });
    choices[1]!.positionMinutes = [{ position: "pointGuard", minutes: 4 }];
    expect(defaultStarters(choices)).toEqual(["p1", "p0", "p2", "p3", "p4"]);
  });
  it("allows staggered same-position groups but rejects impossible shared groups and inactive players", () => {
    const team = roster(),
      plan = savedPlan(team);
    const guards = { ...pair, playerIds: ["p0", "p5"] };
    expect(groupIssue(guards, team.players, plan.minutes)).toContain(
      "different positions"
    );
    expect(
      groupIssue({ ...guards, kind: "stagger" }, team.players, plan.minutes)
    ).toBeUndefined();
    expect(
      groupIssue({ ...guards, kind: "anchor" }, team.players, plan.minutes)
    ).toBeUndefined();
    expect(
      groupIssue({ ...pair, kind: "closing" }, team.players, plan.minutes)
    ).toBeUndefined();
    expect(
      groupIssue(
        { ...pair, kind: "limit", maxOnFloor: 2 },
        team.players,
        plan.minutes
      )
    ).toContain("limit");
    expect(
      groupIssue(pair, team.players, { ...plan.minutes, p0: 0 })
    ).toContain("Player 0");
  });
  it("automatically transfers minutes, respecting depth, protected players and coverage", () => {
    const team = roster(),
      plan = savedPlan(team);
    const next = redistribute(team, plan, team.players[0]!, 28)!;
    expect(next).toEqual({ ...plan.minutes, p0: 28, p5: 12 });
    expect(projectRotationAssignments(team, next).ok).toBe(true);
    expect(
      redistribute(team, plan, team.players[0]!, 28, (p) =>
        p.id === "p5" ? 10 : 40
      )
    ).toBeUndefined();
    expect(redistribute(team, plan, team.players[5]!, 40)).toBeUndefined();
    expect(plan.minutes.p0).toBe(30);
  });
  it("trades overlap against bench coverage while preserving 200 minutes", () => {
    const team = roster();
    const anchor: RotationGroup = { ...pair, kind: "anchor", priority: "low" };
    const together = projectedFives(team.assignments, [pair, anchor]);
    const staggered = projectedFives(team.assignments, [
      { ...pair, priority: "low" },
      { ...anchor, priority: "high" }
    ]);
    const middle = projectedFives(team.assignments, [
      { ...pair, targetMinutes: 20 },
      anchor
    ]);
    expect(together.filter((f) => groupMatches(pair, f))).toHaveLength(26);
    expect(staggered.filter((f) => groupMatches(pair, f))).toHaveLength(16);
    expect(middle.filter((f) => groupMatches(pair, f))).toHaveLength(20);
    for (const fives of [together, staggered, middle]) {
      expect(fives).toHaveLength(40);
      expect(fives.every((f) => new Set(f).size === 5)).toBe(true);
      for (const a of team.assignments)
        expect(fives.filter((f) => f.includes(a.playerId))).toHaveLength(
          a.totalMinutes
        );
    }
  });
  it("shows separate position splits when the same five swap guard roles", () => {
    const starting = ["a", "b", "c", "d", "e"];
    const swapped = ["b", "a", "c", "d", "e"];
    expect(projectedRows([swapped, starting, starting])).toEqual([
      { ids: starting, minutes: 2 },
      { ids: swapped, minutes: 1 }
    ]);
  });
  it("handles players covering multiple positions without counting anyone twice", () => {
    const team = roster();
    team.players[0]!.secondaryPositions.push("shootingGuard");
    const projection = projectRotationAssignments(team, {
      ...savedPlan(team).minutes,
      p0: 40,
      p1: 16
    });
    if (!projection.ok) throw Error("Expected coverage");
    const fives = projectedFives(projection.assignments, [pair]);
    expect(fives.every((f) => new Set(f).size === 5 && f.includes("p0"))).toBe(
      true
    );
    expect(fives.filter((f) => f[1] === "p0")).toHaveLength(10);
  });
});

describe("position minutes", () => {
  function guards() {
    const team = roster();
    team.players[0]!.secondaryPositions = ["shootingGuard"];
    team.players[1]!.secondaryPositions = ["pointGuard"];
    return team;
  }
  const split = [
    { position: "pointGuard", minutes: 20 },
    { position: "shootingGuard", minutes: 10 }
  ] as const;
  it("offers whole, weighted and even splits at the player's current total", () => {
    expect(splitOptions(30, 2)).toEqual([
      [30, 0],
      [20, 10],
      [15, 15],
      [10, 20],
      [0, 30]
    ]);
    expect(splitOptions(0, 2)).toEqual([]);
    expect(splitOptions(1, 2)).toEqual([
      [1, 0],
      [0, 1]
    ]);
    expect(splitOptions(31, 3)).toContainEqual([0, 16, 15]);
    for (const option of splitOptions(31, 3)) {
      expect(option.reduce((a, b) => a + b, 0)).toBe(31);
    }
  });
  it("transfers only PG minutes, preserving a guard's SG minutes and an earlier lock", () => {
    const team = guards();
    const plan = setPositionMinutes(
      team,
      savedPlan(team),
      team.players[0]!,
      [...split],
      () => 40,
      true
    )!;
    const before = projectRotationAssignments(team, plan.minutes, plan.splits);
    if (!before.ok) throw Error("Expected coverage");
    const result = editPositionShares(
      team,
      plan,
      before.assignments,
      "pointGuard",
      { p0: 15, p5: 15 },
      () => 40
    );
    if (!result.plan) throw Error(result.issue);
    expect(result.plan.minutes).toEqual({ ...plan.minutes, p0: 25, p5: 15 });
    expect(result.plan.splits?.p0).toEqual([
      { position: "pointGuard", minutes: 15 },
      split[1]
    ]);
    expect(plan.splits?.p0).toEqual(split);
    expect(result.plan.coaching).toBe(plan.coaching);
    const after = projectRotationAssignments(
      { ...team, assignments: result.plan.assignments! },
      result.plan.minutes,
      result.plan.splits
    );
    if (!after.ok) throw Error("Expected coverage");
    const untouched = (a: typeof before.assignments) =>
      a.flatMap((row) =>
        row.positionMinutes
          .filter((m) => m.position !== "pointGuard")
          .map((m) => [row.playerId, m])
      );
    expect(untouched(after.assignments)).toEqual(untouched(before.assignments));
  });
  it("recognizes a position-only change even after both locks are released", () => {
    const team = guards();
    const baseline = savedPlan(team);
    const pg = editPositionShares(
      team,
      baseline,
      team.assignments,
      "pointGuard",
      { p0: 25, p1: 5 },
      () => 40
    ).plan!;
    const sg = editPositionShares(
      team,
      pg,
      pg.assignments!,
      "shootingGuard",
      { p0: 5, p1: 21 },
      () => 40
    ).plan!;
    const released = { ...sg, splits: {} };
    expect(released.minutes).toEqual(baseline.minutes);
    expect(samePlan(released, baseline, team)).toBe(false);
    const projection = projectPlan(team, released);
    expect(projection.ok && projection.assignments[0]?.positionMinutes).toEqual(
      [
        { position: "pointGuard", minutes: 25 },
        { position: "shootingGuard", minutes: 5 }
      ]
    );
    expect(
      samePlan(
        { ...baseline, assignments: [...team.assignments].reverse() },
        baseline,
        team
      )
    ).toBe(true);
  });
  it("brings a reserve into the rotation and guards against invalid position edits", () => {
    const team = guards();
    team.players.push({ ...team.players[5]!, id: "reserve" });
    const plan = savedPlan(team);
    const move = (edits: Record<string, number>) =>
      editPositionShares(
        team,
        plan,
        team.assignments,
        "pointGuard",
        edits,
        (p) => (p.id === "reserve" ? 8 : 40)
      );
    expect(move({ p5: 2, reserve: 8 }).plan?.minutes.reserve).toBe(8);
    expect(move({ p5: 1, reserve: 9 }).issue).toContain("8");
    expect(move({ p0: 29 }).issue).toContain("1");
    expect(move({ p0: 0, p5: 40 }).issue).toContain("starter");
    expect(move({ p5: 9.5, reserve: 0.5 }).plan).toBeUndefined();
    // Out-of-position assignments by the coach are now allowed on available players.
    const crossPos = move({ p5: 5, p4: 5 });
    expect(crossPos.plan).toBeDefined();
    expect(crossPos.plan!.minutes.p4).toBe(31);
    plan.coaching.groups = [{ ...pair, playerIds: ["p5", "p4"] }];
    expect(move({ p5: 0, p0: 40 }).issue).toContain("Inside out");
    team.players.at(-1)!.availability = "out";
    expect(move({ p5: 5, reserve: 5 }).plan).toBeUndefined();
  });
  it("saves a split-only edit even when all ten totals stay the same", () => {
    const team = guards(),
      original = savedPlan(team);
    const next = setPositionMinutes(
      team,
      original,
      team.players[0]!,
      [...split],
      () => 40,
      true
    )!;
    expect(next.minutes).toEqual(original.minutes);
    expect(samePlan(next, original, team)).toBe(false);
    const result = projectRotationAssignments(team, next.minutes, next.splits);
    expect(result.ok && result.assignments[0]?.positionMinutes).toEqual(split);
    expect(result.ok && result.assignments[1]?.positionMinutes).toEqual([
      { position: "pointGuard", minutes: 10 },
      { position: "shootingGuard", minutes: 16 }
    ]);
    expect(original.splits).toBeUndefined();
    expect(redistribute(team, next, team.players[5]!, 21)).toBeUndefined();
  });
  it("keeps multiple exact splits through later edits, projection and reload", () => {
    const team = guards();
    const first = setPositionMinutes(
      team,
      savedPlan(team),
      team.players[0]!,
      [...split],
      () => 40,
      true
    )!;
    const next = setPositionMinutes(
      team,
      first,
      team.players[1]!,
      [
        { position: "pointGuard", minutes: 0 },
        { position: "shootingGuard", minutes: 25 }
      ],
      () => 40,
      true
    )!;
    const minutes = redistribute(team, next, team.players[2]!, 25)!;
    const projection = projectRotationAssignments(team, minutes, next.splits);
    if (!projection.ok) throw Error("Expected both splits to fit");
    const assignments = projection.assignments.map((a) => ({
      ...a,
      totalMinutes: minutes[a.playerId]!
    }));
    const loaded = { ...team, assignments, coaching: next.coaching };
    const restored = projectRotationAssignments(
      loaded,
      savedPlan(loaded).minutes
    );
    expect(restored).toEqual(projection);
    expect(assignments[0]?.positionMinutes).toEqual(split);
    expect(assignments[1]?.positionMinutes).toEqual([
      { position: "shootingGuard", minutes: 25 }
    ]);
    const lineups = projectedFives(assignments, []);
    expect(lineups.filter((five) => five[0] === "p0")).toHaveLength(20);
    expect(lineups.filter((five) => five[1] === "p0")).toHaveLength(10);
    expect(
      tryExchangeRotation(
        team,
        next,
        team.players[0]!,
        team.players[5]!,
        () => 40
      )
    ).toBeUndefined();
  });
  it("balances around a fixed split even when other player totals must change", () => {
    const team = guards(),
      original = savedPlan(team);
    team.players[1]!.secondaryPositions = [];
    const next = setPositionMinutes(
      team,
      original,
      team.players[0]!,
      [...split],
      () => 40,
      true
    )!;
    expect(next.minutes.p5).toBe(20);
    expect(next.minutes.p0).toBe(30);
    expect(projectRotationAssignments(team, next.minutes, next.splits).ok).toBe(
      true
    );
    const manual = setPositionMinutes(
      team,
      original,
      team.players[0]!,
      [...split],
      () => 40,
      false
    )!;
    expect(manual.minutes).toEqual(original.minutes);
    expect(
      projectRotationAssignments(team, manual.minutes, manual.splits).ok
    ).toBe(false);
    expect(
      setPositionMinutes(
        team,
        original,
        team.players[0]!,
        [...split],
        () => 29,
        true
      )
    ).toBeUndefined();
    expect(
      setPositionMinutes(
        team,
        next,
        team.players[5]!,
        [{ position: "pointGuard", minutes: 21 }],
        () => 40,
        true
      )
    ).toBeUndefined();
  });
  it("keeps a swing player in just one starting slot and fills the opening", () => {
    const team = guards(),
      plan = savedPlan(team);
    team.players[1]!.secondaryPositions = [];
    expect(changeStarter(plan, team.players, 1, "p0")).toEqual([
      "p5",
      "p0",
      "p2",
      "p3",
      "p4"
    ]);
    team.players[5]!.availability = "out";
    expect(changeStarter(plan, team.players, 1, "p0")).toBeUndefined();
  });
});

describe("Auto-set rotation", () => {
  const unlimited = () => 40;
  it("builds an editable legal draft with a closing five and ball-handler coverage", () => {
    const team = roster();
    const before = structuredClone(team);
    const { plan } = autoRotation(team, [], unlimited);
    expect(plan).toBeDefined();
    expect(team).toEqual(before);
    expect(coachingIssue(plan!, team.players)).toBeUndefined();
    expect(plan!.coaching.groups.map((g) => g.kind)).toEqual([
      "anchor",
      "closing"
    ]);
    const projection = projectRotationAssignments(team, plan!.minutes);
    expect(
      projection.ok &&
        projectedFives(projection.assignments, plan!.coaching.groups)
    ).toHaveLength(40);
    expect(
      autoRotation(
        { ...team, players: [...team.players].reverse() },
        plan!.coaching.groups,
        unlimited
      ).plan
    ).toEqual(plan);
  });
  it("recognizes an unchanged saved Android plan even when JSON fields arrive in a different order", () => {
    const team = roster();
    const { plan } = autoRotation(team, [pair], unlimited);
    const reordered = {
      minutes: plan!.minutes,
      coaching: {
        groups: [
          {
            playerIds: pair.playerIds,
            name: pair.name,
            kind: pair.kind,
            priority: pair.priority
          }
        ],
        starters: plan!.coaching.starters
      }
    };
    expect(
      samePlan(plan!, reordered, { ...team, assignments: plan!.assignments! })
    ).toBe(true);
    reordered.coaching.groups[0]!.priority = "low";
    expect(
      samePlan(plan!, reordered, { ...team, assignments: plan!.assignments! })
    ).toBe(false);
  });
  it("uses position fit and moves minutes away from tired players", () => {
    const team = roster();
    const pg = team.players[5]!;
    pg.positionOveralls = [86, 68, 66, 60, 59];
    pg.stamina = 94;
    const fresh = autoRotation(team, [], unlimited).plan!;
    expect(fresh.coaching.starters[0]).toBe(pg.id);
    expect(fresh.minutes.p5).toBeGreaterThan(26);
    pg.fatigue = 90;
    pg.workload = 85;
    expect(autoRotation(team, [], unlimited).plan!.minutes.p5).toBeLessThan(
      fresh.minutes.p5!
    );
  });
  it("respects availability and medical limits, and refuses short coverage", () => {
    const team = roster();
    team.players[5]!.availability = "out";
    team.players[6]!.availability = "limited";
    const limit = (p: Player) => (p.availability === "limited" ? 6 : 40);
    const { plan } = autoRotation(team, [], limit);
    expect(plan!.minutes.p5).toBe(0);
    expect(plan!.minutes.p0).toBe(40);
    expect(plan!.minutes.p6).toBeLessThanOrEqual(6);
    team.players[1]!.canCompete = false;
    expect(autoRotation(team, [], limit).plan).toBeUndefined();
  });
  it("honors shared goals and keeps the original instructions on a second pass", () => {
    const team = roster();
    const groups = [{ ...pair, targetMinutes: 26 }];
    const { plan } = autoRotation(team, groups, unlimited);
    expect(plan!.coaching.groups).toEqual(groups);
    expect(plan!.minutes.p0).toBeGreaterThanOrEqual(26);
    expect(plan!.minutes.p4).toBeGreaterThanOrEqual(26);
    team.players[4]!.availability = "out";
    expect(autoRotation(team, groups, unlimited).plan).toBeUndefined();
  });
  it("avoids starting a high priority stagger pair together when a peer can cover", () => {
    const team = roster();
    const stagger = { ...pair, kind: "stagger" as const };
    const { plan } = autoRotation(team, [stagger], unlimited);
    expect(groupMatches(stagger, plan!.coaching.starters)).toBe(true);
    expect(plan!.coaching.groups).toEqual([stagger]);
  });
  it("matches a swing player globally when he is the only cover for another position", () => {
    const team = roster();
    team.players[0]!.secondaryPositions = ["shootingGuard"];
    team.players[1]!.canCompete = team.players[6]!.canCompete = false;
    const { plan } = autoRotation(team, [], unlimited);
    expect(plan!.coaching.starters.slice(0, 2)).toEqual(["p5", "p0"]);
    expect(plan!.minutes.p0).toBe(40);
  });
  it("exchanges compatible roles without mutating the undo snapshot or moving group membership", () => {
    const team = roster();
    const before = savedPlan(team);
    before.coaching.groups = [pair];
    const a = team.players[0]!,
      b = team.players[5]!;
    const next = tryExchangeRotation(team, before, a, b, unlimited)!;
    expect(next.minutes.p0).toBe(10);
    expect(next.coaching.starters[0]).toBe(b.id);
    expect(next.coaching.groups).toEqual([pair]);
    expect(before.minutes.p0).toBe(30);
    expect(tryExchangeRotation(team, next, a, b, unlimited)).toEqual(before);
    expect(
      tryExchangeRotation(team, before, a, team.players[6]!, unlimited)
    ).toBeUndefined();
    expect(tryExchangeRotation(team, before, a, b, () => 20)).toBeUndefined();
  });
  it("balances an arbitrary partial or over-allocated draft to 200 legal minutes", () => {
    const team = roster();
    const draft = savedPlan(team);
    // Drop total to 176 with an uncovered SF gap
    draft.minutes.p0 = 24;
    draft.minutes.p2 = 22;
    draft.minutes.p7 = 10;
    const result = balanceDraftRotation(team, draft, unlimited);
    expect(result.plan).toBeDefined();
    const total = Object.values(result.plan!.minutes).reduce(
      (sum, n) => sum + n,
      0
    );
    expect(total).toBe(200);
    expect(projectPlan(team, result.plan!).ok).toBe(true);
    expect(coachingIssue(result.plan!, team.players)).toBeUndefined();
  });
  it("promotes a zero-minute reserve straight into the starting lineup with minutes", () => {
    const team = roster();
    const draft = savedPlan(team);
    draft.minutes.p5 = 0;
    draft.minutes.p0 = 40;
    const promoted = promoteStarter(
      team.players.length ? draft : draft,
      team.players,
      0,
      "p5",
      unlimited
    );
    expect(promoted).toBeDefined();
    expect(promoted!.coaching.starters[0]).toBe("p5");
    expect(promoted!.minutes.p5).toBeGreaterThan(0);
  });
  it("lets a coach play and start a PF with no secondary positions at SF and preserves it through Balance", () => {
    const team = roster();
    const pfReserve = team.players[8]!; // primaryPosition: powerForward, secondaryPositions: []
    expect(pfReserve.primaryPosition).toBe("powerForward");
    expect(pfReserve.secondaryPositions).toEqual([]);
    const draft = savedPlan(team);
    draft.minutes[pfReserve.id] = 0;

    // 1. One-tap assign PF reserve to SF
    const atSf = assignPlayerPosition(
      draft,
      pfReserve,
      "smallForward",
      unlimited
    );
    expect(atSf.minutes[pfReserve.id]).toBe(20);
    expect(atSf.splits?.[pfReserve.id]).toEqual([
      { position: "smallForward", minutes: 20 }
    ]);

    // 2. Promote him to starting SF
    const startingSf = promoteStarter(
      atSf,
      team.players,
      2,
      pfReserve.id,
      unlimited
    );
    expect(startingSf).toBeDefined();
    expect(startingSf!.coaching.starters[2]).toBe(pfReserve.id);

    // 3. Balance to 200 preserves his SF minutes and passes all projection/coaching checks
    const balanced = balanceDraftRotation(team, startingSf!, unlimited);
    expect(balanced.plan).toBeDefined();
    expect(balanced.plan!.coaching.starters[2]).toBe(pfReserve.id);
    expect(
      balanced
        .plan!.assignments?.find((a) => a.playerId === pfReserve.id)
        ?.positionMinutes.find((m) => m.position === "smallForward")?.minutes
    ).toBe(20);
    expect(projectPlan(team, balanced.plan!).ok).toBe(true);
    expect(coachingIssue(balanced.plan!, team.players)).toBeUndefined();

    // 4. Reloading from saved roster preserves the out-of-position SF split and passes coachingIssue
    const reloaded = savedPlan({
      ...team,
      assignments: balanced.plan!.assignments!,
      coaching: balanced.plan!.coaching
    });
    expect(reloaded.splits?.[pfReserve.id]).toEqual([
      { position: "smallForward", minutes: 20 }
    ]);
    expect(coachingIssue(reloaded, team.players)).toBeUndefined();
  });
});
