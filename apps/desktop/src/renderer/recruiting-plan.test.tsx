import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type {
  RecruitingBoardView as Board,
  RecruitingProspectView as Prospect
} from "@cbb/contracts";
import {
  ClassPlan,
  ReplacementPicker,
  classNeeds,
  plannedFor
} from "./recruiting-plan.js";
import { RaceStandings } from "./recruiting-dossier.js";

const player = {
  playerId: "sr",
  firstName: "Marcus",
  lastName: "Reed",
  position: "PG",
  classYear: "senior",
  status: "leaving",
  reason: "Final season",
  overall: 80
};
const target = {
  playerId: "a",
  name: "Eli Parks",
  position: "PG",
  priority: "backup",
  overall: 72,
  replacementFor: "sr",
  status: "Target"
};
const board = {
  seasonYear: 2026,
  program: { id: "us", shortName: "Home" },
  outlook: [
    player,
    {
      ...player,
      playerId: "jr",
      firstName: "Sam",
      classYear: "junior",
      status: "uncertain",
      reason: "Exploring a transfer",
      risk: { low: 236, high: 408, tier: "elevated" }
    }
  ],
  planTargets: [
    target,
    {
      ...target,
      playerId: "b",
      name: "Andre Hart",
      priority: "priority",
      overall: 75
    }
  ],
  prospects: [],
  classPlan: [{ position: "PG", commitments: 0 }]
} as unknown as Board;

describe("Recruiting Class Plan", () => {
  it("groups two alternatives outside the visible page without creating openings", () => {
    expect(classNeeds(board)[0]).toMatchObject({
      need: 1,
      leaving: 1,
      risk: 1,
      projected: 1
    });
    expect(plannedFor(board, "b")?.playerId).toBe("sr");
    const html = renderToStaticMarkup(
      <ClassPlan
        b={board}
        busy={false}
        assign={() => {}}
        open={() => {}}
        find={() => {}}
      />
    );
    expect(html.indexOf("Andre Hart")).toBeLessThan(html.indexOf("Eli Parks"));
    expect(html).toContain("Portal risk 23–41%");
    expect(html).not.toContain("Unassigned");
    expect(
      classNeeds({
        ...board,
        classPlan: [{ ...board.classPlan![0]!, commitments: 1 }]
      })[0]
    ).toMatchObject({ need: 0, projected: 2 });
  });
  it("resolves the full player ID and permits clearing an assignment", () => {
    const html = renderToStaticMarkup(
      <ReplacementPicker
        b={board}
        p={{ ...target, onBoard: true } as unknown as Prospect}
        busy={false}
        save={() => {}}
      />
    );
    expect(html).toContain('value="sr" selected=""');
    expect(html).toContain("Unassigned");
    expect(html).toContain("Marcus Reed");
  });
  it("shows settled user interest, a separate queue and no exact rival score or gap", () => {
    const p = {
      interestScore: 835,
      standing: 2,
      pendingInterest: 84,
      topSchools: [{ programId: "them", programName: "Ohio", score: 883 }]
    } as Prospect;
    const html = renderToStaticMarkup(
      <RaceStandings p={p} b={board} closed={false} />
    );
    expect(html).toContain("850–899");
    expect(html).toContain(">835</span>");
    expect(html).toContain("+84 interest at week’s end");
    expect(html).not.toMatch(/883|48 behind|>919</);
  });
});
