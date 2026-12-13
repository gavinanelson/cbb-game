import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createInitialPreviewState } from "./preview-model.js";
import { usePhone } from "./phone-navigation.js";
import { RotationManagementWorkspace } from "./rotation-management-workspace.js";

vi.mock("./phone-navigation.js", () => ({ usePhone: vi.fn() }));

function sheet(phone: boolean) {
  vi.mocked(usePhone).mockReturnValue(phone);
  return renderToStaticMarkup(
    <RotationManagementWorkspace
      state={createInitialPreviewState()}
      dispatch={() => undefined}
    />
  );
}

describe("rotation minute controls", () => {
  it("offers the whole player row as the phone editing target", () => {
    const html = sheet(true);
    expect(html).toContain('aria-current="page">Minutes');
    expect(html).toContain('role="switch"');
    expect(html).toContain('class="rp-identity rp-minute-bar"');
    expect(html).toContain("Slide a name to set minutes.");
    expect(html).toMatch(
      /aria-expanded="false" aria-label="Marcus Cole, \d+ minutes, edit target"/
    );
    expect(html).not.toContain('type="range"');
    expect(html).not.toContain('type="number"');
  });
  it("makes the desktop slider and exact entry available by player name", () => {
    const html = sheet(false);
    expect(html).not.toContain("rp-minute-bar");
    expect(html).toContain('aria-label="Adjust minutes for Marcus Cole"');
    expect(html).toContain('aria-label="Exact minutes for Marcus Cole"');
    expect(html).not.toContain('aria-label="Decrease ');
    expect(html).not.toContain('aria-label="Increase ');
  });
});
