import { describe, expect, it } from "vitest";

import {
  formatPrestigeStars,
  formatPrestigeSummary,
  formatSignedMomentum,
  prestigeMomentumLabel,
  prestigeRecruitingGuidance,
  prestigeScore,
  prestigeStars,
  prestigeSummary,
  prestigeTier
} from "./prestige.js";

describe("program prestige formatting and tier helpers", () => {
  it("converts 0-1,000 raw prestige into clamped 0-100 scores", () => {
    expect(prestigeScore(928)).toBe(93);
    expect(prestigeScore(805)).toBe(81);
    expect(prestigeScore(0)).toBe(0);
    expect(prestigeScore(1_000)).toBe(100);
    expect(prestigeScore(-40)).toBe(0);
    expect(prestigeScore(1_500)).toBe(100);
    expect(prestigeScore(Number.NaN)).toBe(0);
  });

  it("maps calibrated breakpoints to half-star ratings and named tiers", () => {
    const cases: Array<[number, number, string]> = [
      [950, 5.0, "Blue Blood"],
      [900, 5.0, "Blue Blood"],
      [850, 4.5, "National Power"],
      [800, 4.5, "National Power"],
      [735, 4.0, "Power Contender"],
      [650, 3.5, "Tournament Regular"],
      [540, 3.0, "Mid-Major Power"],
      [420, 2.5, "Established"],
      [330, 2.0, "Regional"],
      [250, 1.5, "Developing"],
      [150, 1.0, "Rebuild"],
      [50, 0.5, "Rebuild"]
    ];

    for (const [raw, stars, tier] of cases) {
      expect(prestigeStars(raw)).toBe(stars);
      expect(prestigeTier(raw)).toBe(tier);
      expect(formatPrestigeStars(raw)).toBe(`${stars.toFixed(1)}★`);
      expect(formatPrestigeSummary(raw)).toBe(`${stars.toFixed(1)}★ · ${tier}`);
    }
  });

  it("classifies momentum into plain-English trend labels and signed offsets", () => {
    expect(prestigeMomentumLabel(150)).toBe("Surging");
    expect(prestigeMomentumLabel(84)).toBe("Rising");
    expect(prestigeMomentumLabel(0)).toBe("Steady");
    expect(prestigeMomentumLabel(-29)).toBe("Steady");
    expect(prestigeMomentumLabel(-60)).toBe("Cooling");
    expect(prestigeMomentumLabel(-140)).toBe("Sliding");

    expect(formatSignedMomentum(84)).toBe("+84");
    expect(formatSignedMomentum(0)).toBe("0");
    expect(formatSignedMomentum(-42)).toBe("-42");
  });

  it("builds a combined summary and plain-English recruiting guidance", () => {
    expect(prestigeSummary(835, 130)).toEqual({
      momentumLabel: "Surging",
      momentumSigned: "+130",
      score: 84,
      stars: 4.5,
      starsLabel: "4.5★",
      summary: "4.5★ · National Power",
      tier: "National Power"
    });

    const rising = prestigeRecruitingGuidance(805, 65);
    expect(rising).toContain("National Power");
    expect(rising).toContain("postseason");
    expect(rising).toContain("recruiting pull");
    expect(rising).toContain("rising");

    const cooling = prestigeRecruitingGuidance(450, -80);
    expect(cooling).toContain("Established");
    expect(cooling).toContain("cooling");
  });
});
