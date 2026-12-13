import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { InboxNewsView } from "./App.js";

describe("league memory route identity", () => {
  it("renders Inbox as a compact operational list without engineering copy", () => {
    const markup = renderToStaticMarkup(<InboxNewsView dispatch={vi.fn()} />);

    expect(markup).not.toContain("Decision due");
    expect(markup).toContain("Current updates");
    expect(markup).not.toContain("league-memory-wire");
    expect(markup).not.toContain("connected-feed__index");
    expect(markup).toContain("Open completed scores");
    expect(markup).toContain("Compare published statistics");
    expect(markup).toContain("Open season record book");
    expect(markup).not.toMatch(
      /authoritative|evidence trail|memory wire|persisted|indexed|filing/i
    );
    expect(markup.match(/data-dispatch-state=/g)).toHaveLength(3);
  });
});
