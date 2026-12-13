import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PhoneNavigation } from "./phone-navigation.js";
import { TouchCourt, resetTouch } from "./scrimmage/TouchCourt.js";

afterEach(() => vi.unstubAllGlobals());

function navigation(
  android?: { hasCopies: () => boolean },
  active:
    | "week-dashboard"
    | "my-team"
    | "rankings"
    | "national-tournament" = "week-dashboard"
) {
  vi.stubGlobal("window", {
    CbbAndroid: android && {
      ...android,
      installedVersion: () => "0.14.0 (1234)"
    }
  });
  return renderToStaticMarkup(
    <PhoneNavigation
      active={active}
      actions={[{ label: "Resume game", onClick: () => undefined }]}
      program="Silver Harbor"
      season="2026 · Day 160"
      onNavigate={() => undefined}
    />
  );
}

describe("phone navigation", () => {
  it("keeps the destinations inside the closed menu", () => {
    const [header, menu] = navigation().split("<dialog ");
    expect(header).toContain("Silver Harbor");
    expect(header).toContain("2026 · Day 160");
    expect(header).not.toContain("<nav");
    expect(menu).not.toContain(" open=");
    expect(menu).toContain(">Resume game</button>");
    expect(menu).toContain(">Game plan</button>");
    expect(menu).toContain(">Practice</button>");
    expect(menu).not.toContain("Export dynasty");
  });

  it("shows Back off Home and exposes every group without a second menu", () => {
    const [home] = navigation().split("<dialog ");
    const [header, menu] = navigation(undefined, "my-team").split("<dialog ");
    expect(home).not.toContain('aria-label="Back"');
    expect(header).toContain('aria-label="Back"');
    expect(menu).toContain('aria-current="page">Roster</button>');
    expect(menu).not.toContain("<details");
    expect(menu).toMatch(/<section aria-label="Team">.*>Rotation<.*>Practice</);
    expect(menu).toMatch(/<section aria-label="League">.*>History</);
    expect(menu?.match(/aria-current="page"/g)).toHaveLength(1);
  });

  it("links both ranking and projection routes in the League group", () => {
    for (const [route, label] of [
      ["rankings", "Rankings"],
      ["national-tournament", "Tournament"]
    ] as const) {
      const menu = navigation(undefined, route);
      const league = menu
        .split('<section aria-label="League">')[1]
        ?.split("</section>")[0];
      expect(league).toContain(`aria-current="page">${label}</button>`);
      expect(menu.match(/aria-current="page"/g)).toHaveLength(1);
    }
  });

  it("shows the installed Android build and offline notes only on the device", () => {
    expect(navigation()).not.toContain("What’s new");
    const android = navigation({ hasCopies: () => false });
    expect(android).toContain(">What’s new</button>");
    expect(android).toContain('aria-label="What’s new"');
    expect(android).toContain("CBB Dynasty 0.14.0 (1234)");
    expect(android).toMatch(/aria-label="Recent changes">.*<p>.+<\/p>/);
  });

  it("only offers profile switching once there is a second copy", () => {
    const first = navigation({ hasCopies: () => false });
    expect(first).toContain("Export dynasty");
    expect(first).toContain("Import dynasty");
    expect(first).not.toContain("Saved copies");
    expect(navigation({ hasCopies: () => true })).toContain("Saved copies");
  });

  it("shows the relevant touch actions as possession changes", () => {
    const input = { current: resetTouch() };
    const court = (attacking: boolean) =>
      renderToStaticMarkup(<TouchCourt input={input} attacking={attacking} />);
    expect(court(true)).toContain(">Shoot</button>");
    expect(court(true)).toContain(">Pass</button>");
    expect(court(false)).toContain(">Steal</button>");
    expect(court(false)).toContain(">Switch</button>");
    expect(court(false)).not.toContain(">Shoot</button>");
  });
});
