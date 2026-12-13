import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PhoneNavigation } from "./phone-navigation.js";
import { TouchCourt, resetTouch } from "./scrimmage/TouchCourt.js";

afterEach(() => vi.unstubAllGlobals());

function navigation(android?: { hasCopies: () => boolean }) {
  vi.stubGlobal("window", { CbbAndroid: android });
  return renderToStaticMarkup(
    <PhoneNavigation
      active="week-dashboard"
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
