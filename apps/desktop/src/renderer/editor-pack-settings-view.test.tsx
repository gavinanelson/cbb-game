import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { EditorPackSettingsView } from "./editor-pack-settings-view.js";

describe("editor pack settings view", () => {
  it("renders a labeled bounded import flow with safe unavailable actions", () => {
    const markup = renderToStaticMarkup(
      <EditorPackSettingsView enabled={false} onApplied={vi.fn()} />
    );

    expect(markup).toContain("Data pack editor");
    expect(markup).toContain('for="editor-pack-json"');
    expect(markup).toContain('id="editor-pack-json"');
    expect(markup).toContain("Preview compatibility");
    expect(markup).toContain("Before you apply");
    expect(markup).toContain("Logos must already be available");
    expect(markup).toContain("disabled");
    expect(markup).toContain('aria-live="polite"');
  });
});
