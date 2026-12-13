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
  it("keeps the whole player identity in one bar with five-minute marks", () => {
    const html = sheet(true);
    const bar = (name: string) =>
      html.split('aria-label="' + name + ", ")[1]!.split("</button>")[0]!;
    const full = bar("Marcus Cole");
    expect(full).toMatch(
      /rp-minute-face.*Marcus Cole.*rp-meta.*85.*OVR.*rp-readout/
    );
    expect(full.match(/rp-minute-notch/g)).toHaveLength(7);
    expect(full).toContain("left:12.5%");
    expect(full).toContain("left:87.5%");
    const limited = bar("Tariq Benton");
    expect(limited).toContain("Limited to 28m");
    expect(limited.match(/rp-minute-notch/g)).toHaveLength(5);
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
