import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  RecruitingBoardView,
  RecruitingProspectView
} from "@cbb/contracts";
import {
  checkBeforeAdvance,
  boardReminder,
  recruitingBrief,
  targetReminder,
  visitStatus,
  weekWarning
} from "./recruiting-week.js";

const plan = {
  open: true,
  visitsDue: 0,
  finalOffers: 0,
  resetDay: 188,
  resetLabel: "Nov 29"
};
const board = {
  week: 2,
  day: 14,
  phase: "offseason",
  attentionRemaining: 15,
  weeklyAttentionBudget: 150,
  weekPlan: plan,
  program: { id: "home" },
  economyDigest: "ready"
} as RecruitingBoardView;
const spent = { ...board, attentionRemaining: 0 };

describe("weekly recruiting reminders", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("requires an explicit choice when the calendar is waiting for a stalled read", async () => {
    vi.useFakeTimers();
    try {
      const result = checkBeforeAdvance(
        { program: board.program, summary: { seasonYear: 2026, day: 185 } },
        new Promise(() => {})
      );
      await vi.advanceTimersByTimeAsync(4000);
      expect(weekWarning(await result, 188, 185)).toContain("couldn’t check");
    } finally {
      vi.useRealTimers();
    }
  });

  it("retries a transient read but shares a good Home check", async () => {
    const dashboard = {
      program: board.program,
      summary: { seasonYear: 2026, day: 14 }
    };
    const loadRecruitingBoard = vi
      .fn()
      .mockResolvedValue({ board: { ...board, seasonYear: 2026 } });
    vi.stubGlobal("window", { cbb: { loadRecruitingBoard } });
    expect(
      await checkBeforeAdvance(dashboard, Promise.resolve("unknown"))
    ).toMatchObject({ attentionRemaining: 15 });
    expect(await checkBeforeAdvance(dashboard, Promise.resolve(spent))).toBe(
      spent
    );
    expect(loadRecruitingBoard).toHaveBeenCalledTimes(1);
  });

  it("uses the saved boundary, including a jump landing exactly on reset day", () => {
    expect(recruitingBrief(board)).toBe("Wave 3 of 4 · 15 wave pts left");
    expect(boardReminder(board)).toContain("Scout, pitch, or offer");
    expect(weekWarning(board, 187, 185)).toBeUndefined();
    expect(weekWarning(board, 188, 185)).toContain("15 unused wave points");
    expect(weekWarning(board, 202, 185)).toContain(
      "3 offseason recruiting waves"
    );
  });
  it("stays quiet after spending, below the minimum cost, and outside active recruiting", () => {
    for (const check of [
      spent,
      { ...board, attentionRemaining: 4 },
      { ...board, weekPlan: { ...plan, open: false } },
      "unopened"
    ] as const)
      expect(weekWarning(check, 188, 185)).toBeUndefined();
    expect(weekWarning(spent, 202, 185)).toContain(
      "3 offseason recruiting waves"
    );
    expect(
      recruitingBrief({
        ...board,
        phase: "nonConference"
      })
    ).toContain("Opens in the offseason");
    expect(weekWarning("unopened", 191, 185)).toBeUndefined();
    expect(weekWarning("unopened", 192, 185)).toContain("haven’t started");
    expect(weekWarning("unknown", 202, 185)).toContain("couldn’t check");
    expect(weekWarning("unknown", 185, 185)).toBeUndefined();
    expect(recruitingBrief(spent)).toContain("All wave pts spent");
    expect(
      boardReminder({ ...board, weekPlan: { ...plan, open: false } })
    ).toContain("Offseason recruiting complete");
  });
  it("counts due decisions even after the last point is spent", () => {
    const due = {
      ...spent,
      weekPlan: { ...plan, visitsDue: 2, finalOffers: 1 }
    };
    for (const text of [
      recruitingBrief(due),
      boardReminder(due),
      weekWarning(due, 188, 185)
    ]) {
      expect(text).toContain("2 visits due");
      expect(text).toContain("Last chance to offer 1 target");
      expect(text).not.toContain("unused");
    }
    expect(weekWarning(due, 187, 185)).toBeUndefined();
  });
  it("marks only actionable target rows", () => {
    const player = {
      onBoard: true,
      signingWeek: 3,
      scheduledVisits: [],
      commitmentStatus: "Open"
    } as unknown as RecruitingProspectView;
    expect(targetReminder(player, board, 1)).toBe("Offer this wave");
    expect(targetReminder(player, board, 0)).toBeUndefined();
    expect(
      targetReminder(player, { ...board, phase: "conference" }, 1)
    ).toBeUndefined();
    const visit = {
      ...player,
      scheduledVisits: [{ visitId: "v", week: 2, status: "scheduled" as const }]
    };
    expect(visitStatus(visit, board)).toBe("Visit due");
    expect(visitStatus(visit, { ...board, week: 3 })).toBe("Window closed");
    expect(visitStatus({ ...visit, commitmentStatus: "Signed" }, board)).toBe(
      "Window closed"
    );
    expect(
      targetReminder({ ...player, commitmentStatus: "Signed" }, board, 1)
    ).toBeUndefined();
    expect(
      targetReminder(
        {
          ...player,
          scheduledVisits: [{ visitId: "test", week: 2, status: "scheduled" }]
        },
        board,
        1
      )
    ).toBe("Visit due");
  });
});
