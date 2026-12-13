import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { InboxNewsView } from "./App.js";

describe("league memory route identity", () => {
  it("renders Inbox as a compact operational list without engineering copy", () => {
    const markup = renderToStaticMarkup(<InboxNewsView dispatch={vi.fn()} />);

    expect(markup).toContain("Program inbox");
    expect(markup).toContain("Current updates");
    expect(markup).toContain(
      "Each item opens the game or workspace it refers to."
    );
    expect(markup).toContain("Open completed scores");
    expect(markup).toContain("Compare published statistics");
    expect(markup).toContain("Open season record book");
    expect(markup).not.toMatch(
      /authoritative|evidence trail|memory wire|persisted|indexed|filing/i
    );
    expect(markup.match(/data-dispatch-state=/g)).toHaveLength(4);
  });
});
