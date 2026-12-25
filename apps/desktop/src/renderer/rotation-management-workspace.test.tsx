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
  it("provides direct phone stepper controls and keeps Auto-balance off by default", () => {
    const html = sheet(true);
    expect(html).toContain('aria-current="page">Minutes');
    expect(html).toContain('role="switch"');
    expect(html).toContain('class="rp-phone-row"');
    expect(html).toContain('aria-label="Decrease minutes for Marcus Cole"');
    expect(html).toContain('aria-label="Increase minutes for Marcus Cole"');
    expect(html).toContain("Tap − / + to set minutes freely");
    expect(html).toMatch(
      /aria-expanded="false" aria-label="Marcus Cole, \d+ minutes, edit target"/
    );
    expect(html).not.toContain('type="range"');
    expect(html).not.toContain('type="number"');
  });
  it("renders five-minute marks and direct steppers for each phone row", () => {
    const html = sheet(true);
    const rows = html.split('<div class="rp-phone-row">').slice(1);
    const full = rows.find((r) => r.includes("Marcus Cole"))!;
    expect(full).toMatch(
      /rp-minute-face.*Marcus Cole.*rp-meta.*85.*OVR.*rp-stepper/
    );
    expect(full.match(/rp-minute-notch/g)).toHaveLength(7);
    expect(full).toContain("left:12.5%");
    expect(full).toContain("left:87.5%");
    const limited = rows.find((r) => r.includes("Tariq Benton"))!;
    expect(limited).toContain("Limited to 28m");
    expect(limited.match(/rp-minute-notch/g)).toHaveLength(5);
  });
  it("makes the desktop slider and exact entry available by player name", () => {
    const html = sheet(false);
    expect(html).not.toContain("rp-phone-row");
    expect(html).toContain('aria-label="Adjust minutes for Marcus Cole"');
    expect(html).toContain('aria-label="Exact minutes for Marcus Cole"');
    expect(html).not.toContain('aria-label="Decrease ');
    expect(html).not.toContain('aria-label="Increase ');
  });
});
