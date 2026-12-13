import { expect, it } from "vitest";
import { rotationSplits, splitTotals } from "./rotation-results.js";

it("splits possession totals into all, some and none without counting any stint twice", () => {
  const sample = {
    seconds: 120,
    offense: 5,
    defense: 4,
    pointsFor: 7,
    pointsAgainst: 5,
    turnovers: 1
  };
  const rows = [
    ["a", "b", "c", "d", "e"],
    ["f", "b", "c", "a", "e"],
    ["a", "d", "f", "g", "h"],
    ["d", "e", "f", "g", "h"]
  ].map((playerIds) => Object.assign({ playerIds }, sample));
  const [all, some, none] = rotationSplits(rows, ["a", "b", "c"]);
  expect(all).toEqual({
    ...sample,
    seconds: 240,
    offense: 10,
    defense: 8,
    pointsFor: 14,
    pointsAgainst: 10,
    turnovers: 2
  });
  expect(some).toEqual(sample);
  expect(none).toEqual(sample);
  expect(splitTotals(rows).turnovers).toBe(4);
  expect(rotationSplits(rows, ["a", "d"])[0]?.seconds).toBe(240);
});
