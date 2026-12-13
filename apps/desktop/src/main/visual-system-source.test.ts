import { existsSync, readdirSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const rendererEntryUrl = new URL("../renderer/main.tsx", import.meta.url);
const rendererEntry = readFileSync(rendererEntryUrl, "utf8");
const arenaNightUrl = new URL("../renderer/arena-night.css", import.meta.url);
const arenaNight = readFileSync(arenaNightUrl, "utf8");
const recruitingUrl = new URL("../renderer/recruiting.css", import.meta.url);
const recruiting = readFileSync(recruitingUrl, "utf8");
const careersSource = readFileSync(
  new URL("../renderer/careers-view.tsx", import.meta.url),
  "utf8"
);
const careersStyles = readFileSync(
  new URL("../renderer/careers.css", import.meta.url),
  "utf8"
);
const editorialStyles = readFileSync(
  new URL("../renderer/editorial-ui.css", import.meta.url),
  "utf8"
);
const accessibility = readFileSync(
  new URL("../renderer/accessibility.css", import.meta.url),
  "utf8"
);
const identitySystem = readFileSync(
  new URL("../renderer/identity-system.css", import.meta.url),
  "utf8"
);
const people = readFileSync(
  new URL("../renderer/people.css", import.meta.url),
  "utf8"
);
const leagueStyles = readFileSync(
  new URL("../renderer/league.css", import.meta.url),
  "utf8"
);
const teamStatisticsStyles = readFileSync(
  new URL("../renderer/team-statistics.css", import.meta.url),
  "utf8"
);
const playerStatisticsStyles = readFileSync(
  new URL("../renderer/player-season-statistics-view.css", import.meta.url),
  "utf8"
);
const routeWorkspaceStyles = readFileSync(
  new URL("../renderer/route-workspaces.css", import.meta.url),
  "utf8"
);
const seasonShell = readFileSync(
  new URL("../renderer/season-shell.css", import.meta.url),
  "utf8"
);
const today = readFileSync(
  new URL("../renderer/today.css", import.meta.url),
  "utf8"
);
const controls = readFileSync(
  new URL("../renderer/interface-contract.css", import.meta.url),
  "utf8"
);
const finalComponentStyles = {
  "season-shell.css": seasonShell,
  "today.css": today,
  "interface-contract.css": controls,
  "arena-night.css": arenaNight,
  "recruiting.css": recruiting
};

function cssImportIndex(fileName: string): number {
  return rendererEntry.indexOf(`import "./${fileName}"`);
}

describe("Arena Night visual-system contract", () => {
  it("shares one canvas and contrasting action pair between phone and desktop", () => {
    const theme = readFileSync(
      new URL("../renderer/coach-ui/college-dynasty.css", import.meta.url),
      "utf8"
    );
    const phone = readFileSync(
      new URL("../renderer/phone.css", import.meta.url),
      "utf8"
    );
    expect(theme).toContain("--dynasty-film-room: #000;");
    expect(theme).toContain("--dynasty-game-plan: var(--dynasty-chalk);");
    expect(theme).toContain("--dynasty-on-action: var(--dynasty-film-room);");
    expect(controls).toMatch(
      /\.button--primary[^{]*\{[^}]*color: var\(--dynasty-on-action\)/
    );
    expect(controls).toMatch(/\.season-flow-cta span\s*\{\s*color: inherit;/);
    expect(phone).not.toMatch(
      /--dynasty-(?:film-room|chalk|navigation|info|game-plan):/
    );
    expect(phone).toContain("--phone-action: var(--dynasty-info);");
  });

  it("keeps the dark theme as the final visual layer", () => {
    const structural = ["styles.css", "control-room.css", "ia-shell.css"].map(
      cssImportIndex
    );
    const recoveryIndex = cssImportIndex("recovery-settings.css");
    const arenaIndex = cssImportIndex("arena-night.css");
    const accessibilityIndex = cssImportIndex("accessibility.css");
    const peopleIndex = cssImportIndex("people.css");
    const recruitingIndex = cssImportIndex("recruiting.css");

    expect(structural.every((index) => index >= 0)).toBe(true);
    expect(structural.every((index) => index < arenaIndex)).toBe(true);
    expect(recoveryIndex).toBeGreaterThan(Math.max(...structural));
    expect(recoveryIndex).toBeLessThan(arenaIndex);
    expect(arenaIndex).toBeGreaterThan(-1);
    expect(recruitingIndex).toBeGreaterThan(-1);
    expect(recruitingIndex).toBeLessThan(arenaIndex);
    expect(accessibilityIndex).toBeGreaterThan(arenaIndex);
    expect(peopleIndex).toBeGreaterThan(accessibilityIndex);
    expect(rendererEntry).not.toContain("visual-polish.css");
    expect(
      existsSync(new URL("../renderer/visual-polish.css", import.meta.url))
    ).toBe(false);

    expect(arenaNight).toMatch(/:root\s*\{[\s\S]*?color-scheme:\s*dark;/);
    expect(accessibility).not.toMatch(/color-scheme\s*:/);
    expect(accessibility).not.toMatch(
      /--surface-(?:app|shell|main|elevated|secondary|hover)\s*:/
    );
  });

  it("keeps every renderer radius on the shared scale", () => {
    const renderer = new URL("../renderer/", import.meta.url);
    const sheets = readdirSync(renderer, { recursive: true, encoding: "utf8" })
      .filter((name) => name.endsWith(".css"))
      .map((name) => ({
        name,
        css: readFileSync(new URL(name, renderer), "utf8")
      }));
    const tokens = new Map([
      ["--dynasty-radius-control", "8px"],
      ["--dynasty-radius-panel", "12px"],
      ["--dynasty-radius-dialog", "16px"]
    ]);
    const values = new Set(["0", "inherit", "50%"]);
    for (const [token, size] of tokens) {
      expect(
        sheets.find((sheet) => sheet.name === "coach-ui/college-dynasty.css")
          ?.css
      ).toContain(token + ": " + size + ";");
      values.add("var(" + token + ")");
    }
    for (const { name, css } of sheets) {
      for (const [, key = "", value = ""] of css.matchAll(
        /(--[\w-]*radius[\w-]*):\s*([^;{}]+);/g
      )) {
        if (tokens.has(key)) {
          expect(value, name + " " + key).toBe(tokens.get(key));
        } else {
          expect(value, name + " " + key).toMatch(
            /^var\(--dynasty-radius-(control|panel|dialog)\)$/
          );
          values.add("var(" + key + ")");
        }
      }
    }
    for (const { name, css } of sheets) {
      expect(css, name).not.toMatch(/border-[\w-]+-radius:/);
      for (const [, value = ""] of css.matchAll(
        /border-radius:\s*([^;{}]+?)(?:\s*!important)?;/g
      )) {
        // The court arcs are drawn as opposing semicircles.
        if (
          name === "live-game-polish.css" &&
          ["0 50% 50% 0", "50% 0 0 50%"].includes(value)
        )
          continue;
        expect(values.has(value), name + " border-radius: " + value).toBe(true);
      }
    }
  });

  it("keeps straight separators thin and leaves button geometry to each control", () => {
    const renderer = new URL("../renderer/", import.meta.url);
    const sheets = readdirSync(renderer, {
      recursive: true,
      encoding: "utf8"
    }).filter((name) => name.endsWith(".css"));
    expect(sheets).toContain("interface-contract.css");
    for (const name of sheets) {
      const css = readFileSync(new URL(name, renderer), "utf8");
      expect(css, name).not.toMatch(
        /border-(?:top|bottom|left|right|(?:inline|block)(?:-start|-end)?)(?:-width)?:\s*(?:[2-9]|\d{2,})px\b/
      );
    }
    expect(controls).not.toMatch(
      /:where\(\s*button\s*[,)]?[^{}]*\{[^}]*border-radius:\s*var\([^)]+\)\s*!important/
    );
  });

  it("keeps procedural people visible after every theme layer", () => {
    expect(people).toMatch(
      /\.ia-shell \.character-avatar > svg\s*\{[\s\S]*?display:\s*block !important;/
    );
    expect(people).toMatch(
      /\.ia-shell \.character-avatar::before\s*\{[\s\S]*?content:\s*none !important;/
    );
    expect(people).toMatch(
      /\.ia-shell \.character-avatar\s*\{[\s\S]*?border:\s*0 !important;[\s\S]*?border-radius:\s*0 !important;[\s\S]*?background:\s*transparent !important;[\s\S]*?box-shadow:\s*none !important;/
    );
  });

  it("keeps program marks scaled to their ledger and row contexts", () => {
    for (const styles of [
      leagueStyles,
      teamStatisticsStyles,
      playerStatisticsStyles
    ]) {
      expect(styles).not.toMatch(
        /\.(?:league-feature-card|league-program|team-statistics__leaders|team-statistics__program|player-statistics__leaders|player-statistics__program) \.program-mark/
      );
    }

    expect(leagueStyles).toMatch(
      /\.league-program \.team-mark\s*\{[\s\S]*?width:\s*24px;[\s\S]*?height:\s*24px;/
    );
    expect(teamStatisticsStyles).toMatch(
      /\.team-statistics__leaders \.team-mark\s*\{[\s\S]*?width:\s*38px;[\s\S]*?height:\s*38px;/
    );
    expect(teamStatisticsStyles).toMatch(
      /\.team-statistics__program \.team-mark\s*\{[\s\S]*?width:\s*28px;[\s\S]*?height:\s*28px;/
    );
    expect(playerStatisticsStyles).toMatch(
      /\.player-statistics__leaders \.team-mark\s*\{[\s\S]*?width:\s*32px;[\s\S]*?height:\s*32px;/
    );
    expect(playerStatisticsStyles).toMatch(
      /\.player-statistics__program \.team-mark\s*\{[\s\S]*?width:\s*26px;[\s\S]*?height:\s*26px;/
    );
  });

  it("keeps route workspaces responsive without changing DOM focus order", () => {
    expect(routeWorkspaceStyles).toContain("@media (max-width: 1100px)");
    expect(routeWorkspaceStyles).toContain("@media (max-width: 700px)");
    expect(routeWorkspaceStyles).not.toMatch(/\border\s*:/);
    expect(routeWorkspaceStyles).not.toMatch(
      /flex-direction\s*:\s*row-reverse/
    );
  });

  it("lets the shared player identity own Recruiting name and metadata layout", () => {
    expect(identitySystem).toMatch(
      /\.recruiting-prospect-identity > \.player-identity\s*\{[\s\S]*?width:\s*100%;[\s\S]*?flex:\s*1 1 auto;/
    );
    expect(identitySystem).toMatch(
      /\.player-identity__copy\s*\{[\s\S]*?display:\s*grid;/
    );
    expect(identitySystem).not.toContain(
      ".recruiting-prospect-identity > span:last-child"
    );
  });

  it("keeps selected roster identities readable instead of tinting names with a dark program color", () => {
    const selectedIdentityRule = people.match(
      /\.ia-shell\s+:is\(\s*\.rotation-player-card\.is-selected,[\s\S]*?\.recruiting-board-table tr\.is-selected[\s\S]*?strong\s*\{[^}]*\}/
    )?.[0];

    expect(selectedIdentityRule).toBeDefined();
    expect(selectedIdentityRule).toContain("color: var(--text-primary)");
    expect(selectedIdentityRule).not.toContain("var(--program-accent)");
  });

  it("keeps Careers identities stable and out of the legacy portrait-only track", () => {
    expect(careersSource).toContain("identityKey={candidate.id}");
    expect(careersSource).toContain("identityKey={selectedRoster.id}");
    expect(careersStyles).toMatch(
      /\.careers-table-scroll\s*\{[\s\S]*?overflow-x:\s*hidden;[\s\S]*?overflow-y:\s*auto;/
    );
    expect(careersStyles).toMatch(
      /\.careers-table\s*\{[\s\S]*?table-layout:\s*fixed;/
    );
    expect(careersStyles).not.toContain(
      ".careers-player-button > span:last-child"
    );
    expect(editorialStyles).toMatch(
      /\.ia-shell \.careers-player-button > \.player-identity\s*\{[\s\S]*?width:\s*100%;[\s\S]*?grid-template-columns:\s*auto minmax\(0, 1fr\) auto;/
    );
    expect(editorialStyles).toMatch(
      /\.careers-player-button[\s\S]*?\.player-identity__copy[\s\S]*?:is\(strong, small\)\s*\{[\s\S]*?overflow-wrap:\s*normal;[\s\S]*?white-space:\s*nowrap;/
    );
  });

  it("keeps the legacy Arena Night fallback isolated from the production theme", () => {
    expect(cssImportIndex("coach-ui/college-dynasty.css")).toBeGreaterThan(
      cssImportIndex("arena-night.css")
    );
    const expectedTokens = [
      "--surface-app: #050b12",
      "--surface-shell: #07111c",
      "--surface-main: #081522",
      "--surface-elevated: #0c1b29",
      "--surface-secondary: #102231",
      "--surface-hover: #142a3a",
      "--text-primary: #f3f6f8",
      "--text-secondary: #9baaba",
      "--text-tertiary: #627587",
      "--interactive: #f06418",
      "--signal-success: #45bf83",
      "--signal-danger: #e26964",
      "--signal-info: #5ca6d1",
      "--signal-warning: #dfb857"
    ];

    for (const token of expectedTokens) {
      expect(arenaNight).toContain(token);
    }

    expect(arenaNight).not.toMatch(
      /--surface-(?:app|main|elevated|secondary|hover):\s*(?:#fff(?:fff)?|white)\b/i
    );
  });

  it("covers shared shell, data, route, state, and program-brand surfaces", () => {
    const requiredSelectors = [
      ".command-rail",
      ".season-bar",
      ".season-advance",
      ".workspace-heading",
      ".page-tabs",
      ".dashboard-panel",
      ".next-game-panel",
      ".data-table",
      ".my-team-table",
      ".recruiting-table",
      ".player-drawer",
      ".prospect-inspector",
      ".game-scoreboard",
      ".setup-form",
      ".directory-board",
      ".rotation-editor",
      ".live-game-mode-picker",
      ".empty-state",
      ".loading-state",
      '[role="dialog"]',
      "@media (max-width: 1120px)",
      "@media (max-width: 820px)",
      "@media (prefers-reduced-motion: reduce)",
      "@media (forced-colors: active)"
    ];

    for (const selector of requiredSelectors) {
      expect([arenaNight, seasonShell, controls, today].join("\n")).toContain(
        selector
      );
    }

    expect(cssImportIndex("season-shell.css")).toBeGreaterThan(
      cssImportIndex("interface-contract.css")
    );
    expect(seasonShell).toMatch(
      /\.sidebar-link--active[^{]*\{[^}]*var\(--dynasty-game-plan-soft\)/
    );
    expect(controls).toMatch(
      /\.button--primary[^{]*\{[^}]*var\(--dynasty-game-plan\)/
    );
    expect(controls).toMatch(
      /tr\.is-user-affiliated[^{]*\{[^}]*var\(--dynasty-game-plan-soft\)/
    );
  });

  it("does not reintroduce tiny type or light surfaces in final component CSS", () => {
    for (const [fileName, source] of Object.entries(finalComponentStyles)) {
      const remSizes = [
        ...source.matchAll(/(?:font-size|font):[^;\n]*?(\d*\.?\d+)rem/g)
      ].map((match) => Number(match[1]));
      const pixelSizes = [
        ...source.matchAll(/(?:font-size|font):[^;\n]*?(\d*\.?\d+)px/g)
      ].map((match) => Number(match[1]));

      expect(
        remSizes.filter((size) => size < 0.6875 && size !== 0),
        `${fileName} contains authored type below 11px`
      ).toHaveLength(0);
      expect(
        pixelSizes.filter((size) => size < 11 && size !== 0),
        `${fileName} contains authored type below 11px`
      ).toHaveLength(0);
      expect(
        source,
        `${fileName} must not opt into a light scheme`
      ).not.toMatch(/color-scheme\s*:\s*light/i);
      expect(
        source,
        `${fileName} must not author a white component surface`
      ).not.toMatch(/background(?:-color)?\s*:\s*(?:#fff(?:fff)?|white)\s*;/i);
    }
  });

  it("keeps deterministic character portraits visible in the final visual layer", () => {
    expect(people).toMatch(
      /\.ia-shell \.character-avatar > svg\s*\{[\s\S]*?visibility:\s*visible !important;[\s\S]*?opacity:\s*1 !important;/
    );
    expect(people).toMatch(
      /\.ia-shell \.character-avatar\.character-avatar--row,[\s\S]*?width:\s*32px !important;[\s\S]*?height:\s*38px !important;/
    );
    expect(people).toMatch(
      /\.ia-shell \.character-avatar\.character-avatar--card,[\s\S]*?width:\s*48px !important;[\s\S]*?height:\s*56px !important;/
    );
    expect(people).toMatch(
      /\.ia-shell \.character-avatar\.character-avatar--profile,[\s\S]*?width:\s*80px !important;[\s\S]*?height:\s*96px !important;/
    );
    expect(people).toMatch(
      /\.ia-shell \.character-avatar\.character-avatar--hero\s*\{[\s\S]*?width:\s*112px !important;[\s\S]*?height:\s*132px !important;/
    );
    expect(people).not.toContain("visibility: hidden !important");
    expect(people).not.toContain("opacity: 0 !important");
  });

  it("keeps the Recruiting board readable, layered, and responsive", () => {
    expect(recruiting).toMatch(
      /\.rc-layout\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) clamp\(338px, 34%, 462px\);/
    );
    expect(recruiting).toMatch(
      /\.rc-office\s*\{[^}]*font-variant-numeric:\s*tabular-nums;/
    );
    expect(recruiting).toMatch(/\.rc-table\s*\{[^}]*font-size:\s*13px;/);
    expect(recruiting).toMatch(
      /\.rc-table th\[scope="row"\]\s*\{[^}]*height:\s*48px;/
    );
    expect(recruiting).toMatch(
      /\.rc-office :is\(button, input, select\)\s*\{[^}]*min-height:\s*36px;/
    );
    expect(recruiting).toMatch(
      /\.rc-office :is\(input, select\)\s*\{[^}]*font-size:\s*14px;/
    );
    expect(recruiting).toMatch(
      /\.rc-table tr\.is-selected > :is\(td, th\)\s*\{[^}]*var\(--dynasty-game-plan-soft\)/
    );
    expect(recruiting).toMatch(
      /\.rc-table thead th\s*\{[^}]*position: sticky;/
    );
    expect(recruiting).toMatch(
      /\.rc-scroll,\s*\.rc-details\s*\{[^}]*overflow: auto;/
    );
    expect(recruiting).toMatch(
      /@container recruiting \(max-width:\s*750px\)[\s\S]*?flex-direction: column;/
    );
    expect(recruiting).not.toMatch(/(?:animation|transition):/);
  });

  it("keeps every destination scrollable in the compact rail", () => {
    expect(seasonShell).toMatch(
      /\.ia-shell \.command-rail\s*\{[^}]*min-height:\s*0;[^}]*overflow:\s*auto;/
    );
    expect(seasonShell).toMatch(
      /\.command-rail nav\s*\{[^}]*flex-direction:\s*column;/
    );
    expect(seasonShell).toMatch(
      /\.sidebar-link:last-child\s*\{[^}]*margin-top:\s*auto;/
    );
    expect(seasonShell).toMatch(
      /@media [^{]*max-height:\s*600px[\s\S]*?\.rail-status[^{]*\{[^}]*display:\s*none/
    );
    expect(seasonShell).toMatch(/\.workboard\s*\{[^}]*overflow:\s*auto/);
  });
});
