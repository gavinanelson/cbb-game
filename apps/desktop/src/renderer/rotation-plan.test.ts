import type { RotationGroup } from "@cbb/contracts";
import { describe, it, expect } from "vitest";
import {
  ROTATION_POSITION_ORDER as positions,
  projectRotationAssignments
} from "./rotation-projection.js";
import {
  coachingIssue,
  groupIssue,
  defaultStarters,
  projectedFives,
  projectedRows,
  redistribute,
  savedPlan,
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
