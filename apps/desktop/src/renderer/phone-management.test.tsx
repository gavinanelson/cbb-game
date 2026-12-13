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
import { recruitingSort } from "./recruiting-filters.js";
import { exchangeRotation, type Plan } from "./rotation-plan.js";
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
    expect(markup.match(/character-avatar--row/g)).toHaveLength(3);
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
  it("exchanges roles without changing named groups or the undo snapshot", () => {
    const before: Plan = {
      minutes: { a: 26, b: 14, c: 40, d: 40, e: 40, f: 40 },
      coaching: {
        starters: ["c", "d", "e", "f", "a"],
        groups: [
          {
            name: "Bench",
            kind: "anchor",
            playerIds: ["b", "c"],
            priority: "normal"
          }
        ]
      }
    };
    const next = exchangeRotation(before, "a", "b");
    expect(next.minutes).toMatchObject({ a: 14, b: 26 });
    expect(next.coaching.starters).toEqual(["c", "d", "e", "f", "b"]);
    expect(next.coaching.groups).toEqual(before.coaching.groups);
    expect(before.minutes.a).toBe(26);
    expect(exchangeRotation(next, "a", "b")).toEqual(before);
  });
  it("quotes the same annual cents and role at the starter threshold as the offer command", () => {
    expect(
      recruitingTerms({
        publicGrade: 849,
        marketCents: 64700000,
        roleOptions: [["slasher", 550]]
      })
    ).toEqual({
      courtRole: "slasher",
      collectiveAnnual: [64700000],
      expectedRole: "rotation",
      playingTimeLow: 12,
      playingTimeHigh: 24
    });
    expect(
      recruitingTerms({
        publicGrade: 850,
        marketCents: 65600000,
        roleOptions: [["slasher", 550]]
      })
    ).toEqual({
      courtRole: "slasher",
      collectiveAnnual: [65600000],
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
      minStars: 3,
      affordable: "market",
      race: "recommended",
      position: "SG"
    } as const;
    const first = recruitingSort(query, "standing");
    expect(first).toEqual({ ...query, sort: "standing", reverse: false });
    const reversed = recruitingSort(first, "standing");
    expect(reversed).toEqual({ ...query, sort: "standing", reverse: true });
    expect(recruitingSort(reversed, "points")).toEqual({
      ...query,
      sort: "points",
      reverse: false
    });
    expect(recruitingSort(reversed, "rank").sort).toBe("rank");
    expect(recruitingSort(reversed, "overall").sort).toBe("overall");
  });
});
