import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PhoneNavigation } from "./phone-navigation.js";
import { TouchCourt, resetTouch } from "./scrimmage/TouchCourt.js";

afterEach(() => vi.unstubAllGlobals());

function navigation(
  android?: { hasCopies: () => boolean },
  active: "week-dashboard" | "my-team" = "week-dashboard"
) {
  vi.stubGlobal("window", { CbbAndroid: android });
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

  it("shows Back off Home and keeps secondary destinations in More", () => {
    const [home] = navigation().split("<dialog ");
    const [header, menu] = navigation(undefined, "my-team").split("<dialog ");
    expect(home).not.toContain('aria-label="Back"');
    expect(header).toContain('aria-label="Back"');
    expect(menu).toContain('aria-current="page">Roster</button>');
    const [primary, more] = menu!.split("<details>");
    expect(primary).toContain(">Rotation</button>");
    expect(primary).not.toContain(">History</button>");
    expect(more).toContain("<summary>More</summary>");
    expect(more).toContain(">History</button>");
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
