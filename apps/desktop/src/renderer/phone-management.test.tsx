import { describe, expect, it } from "vitest";

import { renderToStaticMarkup } from "react-dom/server";
import { roster } from "./preview-model.js";
import {
  compareStat,
  PhoneRoster,
  rosterNumbers,
  rosterGroup
} from "./phone-roster.js";
import { recruitingTerms } from "./recruiting-dossier.js";
import { phoneSort } from "./phone-recruiting.js";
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
  it("requests class-wide phone sorting without dropping filters", () => {
    const query = {
      desk: "targets",
      pool: "transfer-portal",
      search: "Wing 109",
      position: "SG"
    } as const;
    const first = phoneSort(query, "School");
    expect(first).toEqual({ ...query, sort: "standing", reverse: false });
    const reversed = phoneSort(first, "School");
    expect(reversed).toEqual({ ...query, sort: "standing", reverse: true });
    expect(phoneSort(reversed, "Pts")).toEqual({
      ...query,
      sort: "points",
      reverse: false
    });
    expect(phoneSort(reversed, "Rank").sort).toBe("rank");
    expect(phoneSort(reversed, "OVR").sort).toBe("overall");
  });
});
