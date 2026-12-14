import { describe, expect, it } from "vitest";
import { advice, leadText, offerError, recap } from "./recruiting-dossier.js";
import type {
  RecruitingBoardView,
  ProgramRosterView,
  RecruitingProspectView
} from "@cbb/contracts";

import {
  RecruitingRequestCoordinator,
  recruitingClassConstruction,
  recruitingDeadlineSummary,
  recruitingDeskMatches,
  recruitingEntry,
  recruitingErrorMessage,
  recruitingRatingBand,
  recruitingRosterCoverage,
  resolveSelectedRecruitingProspect,
  shouldInitializeRecruitingCycle
} from "./recruiting-view.js";

describe("Recruiting entry", () => {
  it("opens Class Plan with Targets ready in priority order", () => {
    expect(recruitingEntry()).toEqual({
      planning: true,
      query: { desk: "targets", sort: "priority" }
    });
  });

  it("opens a linked prospect directly", () => {
    expect(recruitingEntry("ply_linked")).toEqual({
      planning: false,
      query: { desk: "board", focus: "ply_linked" }
    });
  });
});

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
        committedTo: { id: "home" },
        onBoard: true,
        position: "PG"
      },
      {
        commitmentStatus: "Firm verbal",
        committedTo: { id: "rival" },
        onBoard: false,
        position: "C"
      }
    ] as RecruitingProspectView[];

    expect(recruitingClassConstruction(prospects, "home")).toEqual([
      { boardCount: 2, commitmentCount: 1, poolCount: 2, position: "PG" },
      { boardCount: 0, commitmentCount: 0, poolCount: 0, position: "SG" },
      { boardCount: 0, commitmentCount: 0, poolCount: 0, position: "SF" },
      { boardCount: 0, commitmentCount: 0, poolCount: 0, position: "PF" },
      { boardCount: 0, commitmentCount: 0, poolCount: 1, position: "C" }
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
      committedTo: { id: "home" },
      completedVisits: [],
      scheduledVisits: []
    } as unknown as RecruitingProspectView;

    expect(recruitingDeskMatches(open, "board", "home")).toBe(true);
    expect(recruitingDeskMatches(open, "visits", "home")).toBe(false);
    expect(recruitingDeskMatches(visiting, "visits", "home")).toBe(true);
    expect(recruitingDeskMatches(open, "commitments", "home")).toBe(false);
    expect(recruitingDeskMatches(committed, "commitments", "home")).toBe(true);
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
    expect(recruitingDeadlineSummary(4, "international").deadlineWeek).toBe(10);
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

describe("Coaching decisions", () => {
  const b = { week: 4, program: { id: "ours" } } as RecruitingBoardView;
  const p = {
    standing: 2,
    interestScore: 810,
    topSchools: [{ score: 880 }, { score: 810 }],
    scheduledVisits: [],
    onBoard: true,
    commitmentStatus: "Finalist",
    change: {
      week: 4,
      previousStanding: 4,
      standing: 2,
      previousScore: 711,
      score: 810,
      before: "Finalist",
      after: "Finalist",
      previouslyOurs: false
    }
  } as unknown as RecruitingProspectView;
  it("keeps a signing deadline from the save and flags last-chance offers", () => {
    expect(recruitingDeadlineSummary(4, "high-school", 41).weeksRemaining).toBe(
      37
    );
    expect(
      recruitingDeadlineSummary(4, "transfer-portal", 0).weeksRemaining
    ).toBe(0);
    expect(advice(p, b, 5)).toMatch(/offer/);
    expect(
      advice(
        {
          ...p,
          scheduledVisits: [{ visitId: "v", week: 4, status: "scheduled" }]
        },
        b,
        5
      )
    ).toMatch(/visit/);
  });
  it("separates the current race from the prior weekly close", () => {
    expect(leadText(p)).toBe("Chasing · 850–899");
    expect(leadText({ ...p, standing: 1, interestScore: 942 })).toBe(
      "Leading · 800–849"
    );
    expect(recap(p, b)).toBe("Up 2 to #2 · +99 pts");
    expect(
      recap(
        {
          ...p,
          change: { ...p.change!, after: "Soft verbal" },
          committedTo: { ...b.program, id: "other", shortName: "Oregon" }
        },
        b
      )
    ).toContain("Soft verbal · Oregon");
  });
  it("uses cents and valid promises before submitting an offer", () => {
    const draft = {
      role: "starter" as const,
      low: 18,
      high: 30,
      cents: 7250000
    };
    expect(offerError(draft, 7250000)).toBeUndefined();
    expect(offerError(draft, 7249999)).toMatch(/NIL/);
    expect(offerError({ ...draft, low: 31 }, 7250000)).toMatch(/minutes/);
    expect(offerError({ ...draft, high: 41 }, 7250000)).toMatch(/minutes/);
  });
});
