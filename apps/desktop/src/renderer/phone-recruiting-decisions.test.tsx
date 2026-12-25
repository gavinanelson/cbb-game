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
import { PhoneRecruiting } from "./phone-recruiting.js";
import { nilImpact, offerConflict } from "./recruiting-dossier.js";
const b = {
  week: 25,
  seasonYear: 2026,
  attentionRemaining: 70,
  visitsRemaining: 3,
  availableCents: 390875000,
  program: { id: "home", shortName: "Akron" }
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
  completedVisits: [],
  priority: "priority",
  attentionThisWeek: 0,
  totalAttention: 0,
  onBoard: true,
  topPriorities: ["Playing time"]
} as unknown as RecruitingProspectView;

describe("touch recruiting", () => {
  function classList() {
    const r: RecruitingProspectView = {
      ...p,
      playerId: "new-player",
      onBoard: false,
      standing: 2,
      interestScore: 410,
      nationalRank: 84,
      positionRank: 14,
      heightInches: 77,
      stars: 4,
      overallEstimate: 710,
      publicGrade: 865,
      originRegion: "great-lakes",
      pool: "high-school",
      topSchools: [],
      signingWeek: 42
    };
    const props = {
      board: { ...b, totalProspectCount: 2100, matchingCount: 18 },
      query: {
        desk: "board",
        race: "recommended",
        pool: "high-school",
        sort: "market",
        minStars: 4
      },
      search: "",
      deadline: 0,
      act: () => {},
      setSearch: () => {},
      filter: () => {},
      switchTab: () => {},
      findAlternatives: () => {},
      more: () => {},
      offset: 0,
      canAdvance: false,
      selected: undefined,
      select: () => {},
      addTarget: () => {},
      openSpots: 2,
      busy: false,
      error: false,
      message: "",
      budgetReady: true,
      coverage: undefined,
      initialize: () => {},
      reload: () => {},
      advance: () => {}
    } as const;
    const render = (player: RecruitingProspectView, expanded = false) =>
      renderToStaticMarkup(
        <PhoneRecruiting
          {...props}
          needs={["SG ×1"]}
          prospects={[player]}
          selected={expanded ? player : undefined}
        />
      );
    return { r, render, props };
  }
  it("compares the public ranking, roster estimate and NIL price before adding a target", () => {
    const { r, render } = classList();
    const markup = render(r);
    for (const text of [
      "#84",
      "SG #14",
      "4 stars, public grade 86.5",
      "Estimated overall 71",
      "$3,000,000",
      "Movement Shooter",
      "Great Lakes",
      "18 prospects",
      "top three",
      "Add Darius Price to targets"
    ])
      expect(markup).toContain(text);
    expect(markup).toContain("Worked on");
    expect(markup).toContain("Spent this week");
    expect(markup).not.toContain("No actions yet");
    for (const player of [
      { ...r, onBoard: true },
      { ...r, signingWeek: b.week },
      { ...r, commitmentStatus: "Signed" as const }
    ]) {
      expect(render(player)).not.toContain("Add Darius Price to targets");
    }
  });
  it("separates suggestions, saved work and due reminders on the same row", () => {
    const { r, render } = classList();
    const suggested = render({ ...r, onBoard: true });
    expect(suggested).toContain("Target · Priority");
    expect(suggested).not.toContain("Not scouted");
    const suggestedDetail = render({ ...r, onBoard: true }, true);
    expect(suggestedDetail).toContain("Not scouted");
    expect(suggestedDetail).toContain("No pitch");
    expect(suggestedDetail).toContain("No visit");
    expect(suggestedDetail).toContain("No offer");
    expect(suggested).not.toContain("is-done");
    const worked: RecruitingProspectView = {
      ...r,
      onBoard: true,
      priority: "must-have",
      scouted: true,
      pitch: {
        week: 25,
        points: 10,
        impact: 80,
        coach: "head-coach",
        theme: "winning"
      },
      offer: {
        annualCents: 25000000,
        pending: true,
        low: 12,
        high: 16,
        role: "reserve"
      },
      scheduledVisits: [{ visitId: "next", week: 26, status: "scheduled" }],
      completedVisits: [{ visitId: "last", week: 22, status: "completed" }],
      attentionThisWeek: 15,
      totalAttention: 25
    };
    const activity = render(worked, true);
    for (const label of [
      "Must have",
      "15 pts this wave",
      "Scouted",
      "Pitched this week",
      "Offered $250,000",
      "Visit W26",
      "Visited",
      "$250K"
    ])
      expect(activity).toContain(label);
    expect(activity).not.toContain("No actions yet");
    expect(render({ ...worked, marketCents: 99_400_000 })).toContain(
      "Ask $994K"
    );
    const due = render(
      {
        ...worked,
        attentionThisWeek: 0,
        pitch: { ...worked.pitch!, week: 24 },
        scheduledVisits: [{ visitId: "due", week: 25, status: "scheduled" }]
      },
      true
    );
    for (const label of [
      "Visit due",
      "Must have",
      "Pitched W24",
      "0 pts this wave",
      "Offered $250,000"
    ])
      expect(due).toContain(label);
    expect(due).not.toContain("Pitched this week");
    const offerOnly = render(
      {
        ...r,
        onBoard: true,
        offer: worked.offer
      },
      true
    );
    expect(offerOnly).toContain("Offered $250,000");
    expect(offerOnly).toContain("0 pts this wave");
    expect(offerOnly).not.toContain("No actions yet");
    const offBoard = render(
      {
        ...worked,
        onBoard: false,
        offer: undefined,
        scheduledVisits: []
      },
      true
    );
    expect(offBoard).toContain("Off board");
    expect(offBoard).not.toContain("Must have");
    expect(offBoard).toContain("Scouted");
    expect(offBoard).not.toContain("Offered");
  });
  it("expands the right race, including our score outside the leaders, with scoped decisions", () => {
    const { r, props } = classList();
    const row = {
      ...r,
      onBoard: true,
      standing: 12,
      interestScore: 410,
      topSchools: [
        { programId: "rival", programName: "Ohio", score: 600, offered: true }
      ]
    };
    const expand = (selected: RecruitingProspectView, points = 70) =>
      renderToStaticMarkup(
        <PhoneRecruiting
          {...props}
          deadline={42}
          board={{ ...props.board, attentionRemaining: points }}
          needs={[]}
          prospects={[{ ...r, playerId: "other" }, selected]}
          selected={selected}
        />
      );
    const markup = expand(row);
    expect(markup.match(/aria-expanded="true"/g)).toHaveLength(1);
    expect(markup).toContain('aria-controls="race-new-player"');
    expect(markup).toContain("Recruiting race");
    expect(markup).toContain("Ohio · Est. 600–649");
    expect(expand({ ...row, commitmentStatus: "Finalist" })).toContain(
      "Finalist"
    );
    expect(markup).toContain("Akron · You");
    expect(markup).toContain(">12</span>");
    expect(markup).toContain(">410</span>");
    for (const label of [
      "Scout player",
      "Pitch",
      "Schedule visit",
      "Make offer",
      "Full profile"
    ])
      expect(markup).toContain(label);
    expect(markup).not.toContain("Scouting report");
    expect(expand(row, 0)).toContain("Needs 5 pts");
    const due = expand({
      ...row,
      scouted: true,
      standing: 1,
      topSchools: [{ programId: "home", programName: "Akron", score: 800 }],
      scheduledVisits: [{ visitId: "visit", week: b.week, status: "scheduled" }]
    });
    expect(due.match(/Akron · You/g)).toHaveLength(1);
    expect(due).toContain("Complete visit");
    expect(due).not.toContain("Scout player");
    expect(due).not.toContain("Schedule visit");
    const closed = expand({ ...row, commitmentStatus: "Signed" });
    expect(closed).not.toContain("Quick actions");
    expect(closed).toContain("Full profile");
  });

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
