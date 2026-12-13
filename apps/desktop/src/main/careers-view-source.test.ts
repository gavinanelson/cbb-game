import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(
  new URL("../renderer/careers-view.tsx", import.meta.url),
  "utf8"
);

describe("Careers renderer source authority policy", () => {
  it("keeps route entry and initialization read-only outside Careers", () => {
    expect(source).not.toContain("initializeRecruiting");
    expect(source).not.toContain("initializeEconomy");
    expect(source).not.toContain("initializeDevelopment");
    expect(source).not.toContain("loadRecruitingBoard");
    expect(source).not.toContain("loadEconomy");
    expect(source).not.toContain("loadDevelopment");
    expect(source).toMatch(/useEffect\(\(\) => \{\s*void load\(\)/);
  });

  it("does not fabricate draft evaluation truth or formulas in TypeScript", () => {
    for (const privateInput of [
      "projected_ceiling",
      "competition:",
      "draft_class_strength",
      "professional_ambition",
      "positional_scarcity",
      "exposure_performance"
    ]) {
      expect(source).not.toContain(privateInput);
    }
    expect(source).toContain("applyCareersAction");
    expect(source).not.toContain("expectedDigest");
    expect(source).not.toContain("expectedPlayerDigest");
    expect(source).not.toMatch(/\binputs\s*:/);
  });

  it("uses element refs rather than selector interpolation for keyboard focus", () => {
    expect(source).toContain("playerButtonRefs.current.get");
    expect(source).not.toContain("querySelector");
  });
});
