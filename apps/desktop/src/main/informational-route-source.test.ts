import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const appSource = readFileSync(
  new URL("../renderer/App.tsx", import.meta.url),
  "utf8"
);
const fallbackStart = appSource.indexOf("const informationalRouteDetails");
const fallbackEnd = appSource.indexOf("export function PreviewPlaceholderView");
const fallbackSource = appSource.slice(fallbackStart, fallbackEnd);

describe("informational route source truthfulness", () => {
  it("explains unavailable saved data in player-facing language", () => {
    expect(fallbackStart).toBeGreaterThan(-1);
    expect(fallbackEnd).toBeGreaterThan(fallbackStart);

    for (const workspaceCopy of [
      "Game Plan uses your roster",
      "Playbook shows your installed offense",
      "Staff shows coach identities",
      "Facilities shows each building's category",
      "Statistics shows saved player and team production"
    ]) {
      expect(fallbackSource).toContain(workspaceCopy);
    }

    expect(fallbackSource).toContain("Saved data unavailable");
    expect(fallbackSource).not.toContain("runtime authority");
    expect(fallbackSource).not.toContain("required connected authority");
    expect(fallbackSource).not.toContain("Renderer demo");
    expect(fallbackSource).not.toContain("are not exposed");
    expect(fallbackSource).not.toContain("are not yet exposed");
    expect(fallbackSource).not.toContain(
      "does not yet expose a renderer-facing snapshot"
    );
  });
});
