import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  RecruitingBoardView,
  RecruitingProspectView
} from "@cbb/contracts";
import {
  PhoneEditor,
  adjustNil,
  nextDecision
} from "./phone-recruiting-decisions.js";
import { nilImpact, offerConflict } from "./recruiting-dossier.js";
const b = {
  week: 25,
  seasonYear: 2026,
  attentionRemaining: 70,
  visitsRemaining: 3,
  availableCents: 390875000,
  program: { id: "home" }
} as RecruitingBoardView;
const p = {
  firstName: "Darius",
  lastName: "Price",
  publicGrade: 970,
  marketCents: 300_000_000,
  minimumCents: 150_000_000,
  roleOptions: [
    ["corner-shooter", 750],
    ["slasher", 200]
  ],
  offense: "fiveOut",
  archetype: "Movement Shooter",
  standing: 8,
  position: "SG",
  commitmentStatus: "Open",
  scheduledVisits: [],
  onBoard: true,
  topPriorities: ["Playing time"]
} as unknown as RecruitingProspectView;

describe("touch recruiting", () => {
  it("prioritizes a due visit, a signing deadline and scouting before a discretionary pitch", () => {
    expect(nextDecision(p, b, 41, true)).toBe("scout");
    expect(nextDecision(p, b, 26, true)).toBe("offer");
    expect(
      nextDecision(
        {
          ...p,
          scheduledVisits: [{ visitId: "v", week: 25, status: "scheduled" }]
        },
        b,
        26,
        true
      )
    ).toBe("complete");
    expect(nextDecision({ ...p, scouted: true }, b, 41, true)).toBe("pitch");
    expect(
      nextDecision({ ...p, scouted: true, standing: 1 }, b, 41, true)
    ).toBe("offer");
    expect(nextDecision({ ...p, onBoard: false }, b, 41, false)).toBe("board");
    expect(nextDecision(p, b, 25, true)).toBeUndefined();
    expect(
      nextDecision(
        p,
        { ...b, attentionRemaining: 0, visitsRemaining: 0 },
        41,
        false
      )
    ).toBeUndefined();
  });
  it("blocks subminimum offers and shows the capped NIL impact", () => {
    const draft = {
      role: "starter",
      courtRole: "lead-guard",
      cents: 150_000_000,
      low: 25,
      high: 33
    } as const;
    expect(offerConflict(p, b, draft)).toBeUndefined();
    expect(offerConflict(p, b, { ...draft, cents: draft.cents - 1 })).toContain(
      "$1,500,000"
    );
    expect(nilImpact(p, draft.cents)).toContain("+500");
    expect(nilImpact(p, 375_000_000)).toContain("+1,250");
  });
  it("adjusts dollars in cents without rounding or exceeding the budget", () => {
    expect(adjustNil(9700000, -10000, 390875000)).toBe(8700000);
    expect(adjustNil(9390000, 1000, 390875000)).toBe(9490000);
    expect(adjustNil(100, -1000, 50000)).toBe(0);
    expect(adjustNil(120000, 10000, 150090)).toBe(150000);
    expect(adjustNil(14000, 1000, 0)).toBe(0);
  });
  it("shows the offer on its own, with no typing or competing recruiting actions", () => {
    const html = renderToStaticMarkup(
      <PhoneEditor
        p={p}
        b={b}
        busy={false}
        deadline={41}
        act={() => {}}
        editor="offer"
        back={() => {}}
        feedback={null}
      />
    );
    expect(html).toContain("$3,000,000");
    expect(html).toContain("50% minimum");
    expect(html).toContain("Set minimum NIL of $1,500,000");
    expect(html).toContain("Corner shooter · +750");
    expect(html).toContain("five out offense");
    expect(html).toContain("+1,000 NIL pts");
    expect(html).toContain("Review offer");
    expect(html).toContain('type="range"');
    expect(html).toContain("Decrease NIL by $10,000");
    expect(html).toContain("Increase maximum minutes");
    expect(html).not.toMatch(
      /type="(?:number|text)"|Schedule visit|Send pitch/
    );
  });
});
