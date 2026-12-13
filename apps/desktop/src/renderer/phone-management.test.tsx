import { describe, expect, it } from "vitest";
import type { RecruitingProspectView } from "@cbb/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { roster } from "./preview-model.js";
import {
  compareStat,
  PhoneRoster,
  rosterNumbers,
  rosterGroup
} from "./phone-roster.js";
import { recruitingTerms } from "./recruiting-view.js";
import { phoneProspects } from "./phone-recruiting.js";
import { exchangeRotation } from "./rotation-management-workspace.js";
import type { PlayerSeasonStatisticsRow } from "./player-season-statistics-view.js";

describe("Phone team management", () => {
  const starter = { player: roster[0]!, minutes: 24 };
  const starters = new Set([starter.player.id]);
  it("keeps nonparticipants separate and breaks equal workloads by overall", () => {
    const bench = {
      player: { ...starter.player, id: "b", name: "Bench wing", overall: 76 },
      minutes: 12
    };
    const reserve = { ...bench, minutes: 0 };
    expect(rosterGroup(starter, starters)).toBe("Starters");
    expect(rosterGroup(bench, starters)).toBe("Bench");
    expect(rosterGroup(reserve, starters)).toBe("Reserves");
    expect(
      rosterGroup(
        {
          ...starter,
          player: { ...starter.player, availability: "ineligible" }
        },
        starters
      )
    ).toBe("Unavailable");
    const markup = renderToStaticMarkup(
      <PhoneRoster
        starters={starters}
        rows={[
          starter,
          bench,
          {
            ...bench,
            player: { ...bench.player, name: "Sixth man", id: "c", overall: 81 }
          }
        ]}
        statistics={[]}
        open={() => {}}
        edit={() => {}}
      />
    );
    expect(markup.indexOf("Sixth man")).toBeLessThan(
      markup.indexOf("Bench wing")
    );
  });
  it("distinguishes unattempted shots from misses when ranking", () => {
    const line = rosterNumbers(starter, {
      games: 2,
      points: 31,
      freeThrowsMade: 0,
      freeThrowsAttempted: 2,
      threePointersAttempted: 0
    } as PlayerSeasonStatisticsRow);
    expect(line.PPG).toBe(15.5);
    expect(line["3P%"]).toBeUndefined();
    expect(line["FT%"]).toBe(0);
    for (const asc of [true, false])
      expect(compareStat(undefined, 0, asc)).toBeGreaterThan(0);
  });
  it("exchanges stints without changing boundaries or the undo snapshot", () => {
    const before = [
      {
        position: "center" as const,
        stints: [
          { id: "a", playerId: "a", start: 0, end: 26 },
          { id: "b", playerId: "b", start: 26, end: 40 }
        ]
      }
    ];
    const next = exchangeRotation(before, "a", "b");
    expect(next[0]?.stints.map((s) => [s.playerId, s.end])).toEqual([
      ["b", 26],
      ["a", 40]
    ]);
    expect(before[0]?.stints[0]?.playerId).toBe("a");
    expect(exchangeRotation(next, "a", "b")).toEqual(before);
  });
  it("quotes the same annual cents and role at the starter threshold as the offer command", () => {
    expect(recruitingTerms(849)).toEqual({
      collectiveAnnual: [8490000],
      expectedRole: "rotation",
      playingTimeLow: 12,
      playingTimeHigh: 24
    });
    expect(recruitingTerms(850)).toEqual({
      collectiveAnnual: [8500000],
      expectedRole: "starter",
      playingTimeLow: 24,
      playingTimeHigh: 34
    });
  });
  it("finds prospects outside the initial page and sorts school standing separately from national rank", () => {
    const rows = Array.from(
      { length: 110 },
      (_, i) =>
        ({
          playerId: "recruit-" + i,
          originRegion: "texas",
          heightInches: 77,
          weightPounds: 192,
          classLabel: "Transfer",
          archetype: "Shooter",
          positionRank: i + 1,
          stars: 4,
          publicGrade: 840,
          overallLow: 760,
          overallHigh: 920,
          overallEstimate: 840,
          scoutingConfidence: 35,
          scoutingUncertainty: 160,
          priority: "priority",
          attentionThisWeek: 0,
          totalAttention: 0,
          interestScore: 0,
          topSchools: [],
          topPriorities: ["Prestige", "Development", "Playing time"],
          firstName: "Andre",
          lastName: "Wing " + i,
          nationalRank: i + 1,
          standing: 110 - i,
          position: i % 2 ? "SG" : "C",
          pool: "transfer-portal",
          onBoard: i < 36,
          hasOffer: i === 90,
          committedProgramId: i === 25 ? "opponent" : undefined,
          scheduledVisits:
            i === 89
              ? [{ visitId: "visit-89", week: 4, status: "scheduled" }]
              : [],
          completedVisits: [],
          commitmentStatus: i === 25 ? "Signed" : "Open"
        }) satisfies RecruitingProspectView
    );
    expect(
      phoneProspects(
        rows,
        "Class",
        "wing 109",
        "SG",
        "transfer-portal",
        "Rank",
        true
      )
    ).toEqual([rows[109]]);
    expect(phoneProspects(rows, "Targets", "", "", "", "School", true)[0]).toBe(
      rows[35]
    );
    expect(phoneProspects(rows, "Visits", "", "", "", "Rank", true)).toEqual([
      rows[89]
    ]);
    expect(phoneProspects(rows, "Offers", "", "", "", "Rank", true)).toEqual([
      rows[90]
    ]);
    expect(
      phoneProspects(rows, "Commits", "", "", "", "Rank", true, "our-team")
    ).toEqual([]);
    expect(phoneProspects(rows, "Commits", "", "", "", "Rank", true)).toEqual([
      rows[25]
    ]);
  });
});
