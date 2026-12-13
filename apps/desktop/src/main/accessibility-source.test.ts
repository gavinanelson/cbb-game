import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

describe("renderer accessibility style contract", () => {
  it("retains focus, reduced-motion, forced-color, and narrow reflow safeguards", () => {
    const css = readFileSync(
      new URL("../renderer/accessibility.css", import.meta.url),
      "utf8"
    );
    const rendererEntry = readFileSync(
      new URL("../renderer/main.tsx", import.meta.url),
      "utf8"
    );

    expect(rendererEntry).toContain('import "./accessibility.css"');
    expect(css).toContain(".skip-link:focus");
    expect(css).toContain(":focus-visible");
    expect(css).toContain('.route-heading h1[tabindex="-1"]:focus');
    expect(css).toContain('.page-header__title h1[tabindex="-1"]:focus');
    expect(css).toContain("outline: none !important");
    expect(css).toContain("@media (max-width: 820px)");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain("animation: none !important");
    expect(css).toContain("@media (forced-colors: active)");
    expect(css).toContain("outline: 2px solid Highlight");
  });

  it("keeps the 2x zoom smoke independent from optional recruiting state", () => {
    const smoke = readFileSync(
      new URL("./dev-shell-smoke.ts", import.meta.url),
      "utf8"
    );

    expect(smoke).toContain('aria-label^="Recruiting"');
    expect(smoke).toContain(".recruiting-state");
    expect(smoke).toContain('aria-label^="League Overview"');
    expect(smoke).toContain(".program-table");
    expect(smoke).toContain("region.scrollWidth > region.clientWidth");
    expect(smoke).toContain(
      "2x zoom lost the internally scrollable semantic program table"
    );
  });
});
