import { describe, expect, it } from "vitest";
import type { ProgramRosterView, RecruitingProspectView } from "@cbb/contracts";

import {
  RecruitingRequestCoordinator,
  recruitingClassConstruction,
  recruitingDeadlineSummary,
  recruitingDeskMatches,
  recruitingErrorMessage,
  recruitingRatingBand,
  recruitingRosterCoverage,
  resolveSelectedRecruitingProspect,
  shouldInitializeRecruitingCycle
} from "./recruiting-view.js";

describe("Recruiting renderer request safety", () => {
  it("admits only one mutation synchronously and rejects stale completions", () => {
    const coordinator = new RecruitingRequestCoordinator();
    const first = coordinator.beginMutation();

    expect(first).toBeTypeOf("number");
    expect(coordinator.beginMutation()).toBeUndefined();
    expect(coordinator.isCurrent(first!)).toBe(true);

    coordinator.finishMutation(first!);
    const second = coordinator.beginMutation();
    expect(second).toBeTypeOf("number");
    expect(second).not.toBe(first);

    coordinator.invalidate();
    expect(coordinator.isCurrent(second!)).toBe(false);
    expect(coordinator.beginMutation()).toBeTypeOf("number");
  });

  it("maps boundary failures to stable player-facing copy without leaking raw messages", () => {
    const rawMessage =
      "SQLITE_CORRUPT at /private/user/save.sqlite request ply_rsecret";
    const conflict = Object.assign(new Error(rawMessage), {
      code: "conflict"
    });
    const unknown = new Error(rawMessage);

    expect(recruitingErrorMessage(conflict)).toContain("board changed");
    expect(recruitingErrorMessage(conflict)).not.toContain(rawMessage);
    expect(recruitingErrorMessage(unknown)).toContain(
      "previous plan is unchanged"
    );
    expect(recruitingErrorMessage(unknown)).not.toContain("SQLITE");
    expect(
      recruitingErrorMessage(
        Object.assign(new Error(rawMessage), { code: "utility-exited" })
      )
    ).not.toContain("save.sqlite");
  });

  it("auto-prepares only a genuinely missing cycle with a controlled program", () => {
    const missing = Object.assign(new Error("missing"), { code: "not-found" });
    const unavailable = Object.assign(new Error("offline"), {
      code: "utility-exited"
    });

    expect(shouldInitializeRecruitingCycle(missing, "prg-silver-harbor")).toBe(
      true
    );
    expect(shouldInitializeRecruitingCycle(missing, undefined)).toBe(false);
    expect(
      shouldInitializeRecruitingCycle(unavailable, "prg-silver-harbor")
    ).toBe(false);
  });

  it("keeps the inspector aligned to filtered rows and lets Escape clear it", () => {
    const visible = [
      { playerId: "ply_visible00000001" },
      { playerId: "ply_visible00000002" }
    ] as RecruitingProspectView[];

    expect(
      resolveSelectedRecruitingProspect(visible, "ply_filtered000000")?.playerId
    ).toBe("ply_visible00000001");
    expect(
      resolveSelectedRecruitingProspect(visible, undefined)
    ).toBeUndefined();
    expect(
      resolveSelectedRecruitingProspect([], "ply_filtered000000")
    ).toBeUndefined();
  });

  it("summarizes class construction from authoritative board state", () => {
    const prospects = [
      {
        commitmentStatus: "Open",
        onBoard: true,
        position: "PG"
      },
      {
        commitmentStatus: "Signed",
        onBoard: true,
        position: "PG"
      },
      {
        commitmentStatus: "Firm verbal",
        onBoard: false,
        position: "C"
      }
    ] as RecruitingProspectView[];

    expect(recruitingClassConstruction(prospects)).toEqual([
      { boardCount: 2, commitmentCount: 1, poolCount: 2, position: "PG" },
      { boardCount: 0, commitmentCount: 0, poolCount: 0, position: "SG" },
      { boardCount: 0, commitmentCount: 0, poolCount: 0, position: "SF" },
      { boardCount: 0, commitmentCount: 0, poolCount: 0, position: "PF" },
      { boardCount: 0, commitmentCount: 1, poolCount: 1, position: "C" }
    ]);
  });

  it("separates board, visit, and commitment workspaces by their actual question", () => {
    const open = {
      commitmentStatus: "Open",
      completedVisits: [],
      scheduledVisits: []
    } as unknown as RecruitingProspectView;
    const visiting = {
      commitmentStatus: "Open",
      completedVisits: [],
      scheduledVisits: [{ visitId: "visit-1", week: 4 }]
    } as unknown as RecruitingProspectView;
    const committed = {
      commitmentStatus: "Signed",
      completedVisits: [],
      scheduledVisits: []
    } as unknown as RecruitingProspectView;

    expect(recruitingDeskMatches(open, "board")).toBe(true);
    expect(recruitingDeskMatches(open, "visits")).toBe(false);
    expect(recruitingDeskMatches(visiting, "visits")).toBe(true);
    expect(recruitingDeskMatches(open, "commitments")).toBe(false);
    expect(recruitingDeskMatches(committed, "commitments")).toBe(true);
  });

  it("labels roster coverage without inventing a scholarship target", () => {
    const roster = {
      players: [
        {
          canCompete: true,
          classYear: "senior",
          primaryPosition: "pointGuard"
        },
        {
          canCompete: false,
          classYear: "junior",
          primaryPosition: "pointGuard"
        },
        {
          canCompete: true,
          classYear: "senior",
          primaryPosition: "center"
        }
      ]
    } as ProgramRosterView;

    expect(recruitingRosterCoverage(roster, "PG")).toEqual({
      availableCount: 1,
      currentCount: 2,
      seniorCount: 1
    });
    expect(recruitingRosterCoverage(undefined, "PG")).toBeUndefined();
  });

  it("presents the authoritative pool deadline progression without inventing a prospect date", () => {
    expect(recruitingDeadlineSummary(3, "transfer-portal")).toEqual({
      deadlineWeek: 5,
      label: "2 weeks remain",
      weeksRemaining: 2
    });
    expect(recruitingDeadlineSummary(7, "junior-college")).toEqual({
      deadlineWeek: 8,
      label: "Final week",
      weeksRemaining: 1
    });
    expect(recruitingDeadlineSummary(15, "high-school")).toEqual({
      deadlineWeek: 15,
      label: "Deadline reached",
      weeksRemaining: 0
    });
    expect(recruitingDeadlineSummary(4, "international").deadlineWeek).toBe(15);
  });

  it("uses one stable red-to-orange-to-green evaluation scale", () => {
    expect([
      recruitingRatingBand(39),
      recruitingRatingBand(54),
      recruitingRatingBand(64),
      recruitingRatingBand(74),
      recruitingRatingBand(84),
      recruitingRatingBand(95)
    ]).toEqual([
      "liability",
      "below-average",
      "rotation",
      "starter",
      "impact",
      "elite"
    ]);
    expect(recruitingRatingBand(-10)).toBe("liability");
    expect(recruitingRatingBand(120)).toBe("elite");
  });
});
