import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { SettingsWorkspace } from "./settings-workspace.js";

describe("settings workspace", () => {
  it("renders one stable settings navigation and only the active surface", () => {
    const markup = renderToStaticMarkup(
      <SettingsWorkspace
        editorPackProps={{
          enabled: false,
          onApplied: vi.fn()
        }}
        recoveryProps={{
          dynastyStatus: "demo",
          onCreateDynasty: vi.fn(),
          onRestoreComplete: vi.fn(),
          onRetryDynasty: vi.fn()
        }}
      />
    );

    expect(markup).toContain('aria-label="Settings sections"');
    expect(markup.match(/role="tab"/g)).toHaveLength(4);
    expect(markup).toContain("Game");
    expect(markup).toContain("Accessibility");
    expect(markup).toContain("Data Packs");
    expect(markup).toContain("Save &amp; Recovery");
    expect(markup).toContain("Desktop save services are unavailable");
    expect(markup).not.toContain("Data pack editor");
  });
});
