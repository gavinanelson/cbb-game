import { describe, expect, it } from "vitest";

import { createRendererRequestId } from "./request-id.js";

describe("renderer request IDs", () => {
  it("shares a page-unique session while preserving namespace sequences", () => {
    const first = createRendererRequestId("request-test", "save");
    const second = createRendererRequestId("request-test", "save");
    const otherNamespace = createRendererRequestId("other-test", "save");

    expect(first).toMatch(/^request-test-[a-z0-9-]+-save-[1-9][0-9]*$/);
    expect(second).not.toBe(first);
    expect(otherNamespace).toMatch(/^other-test-[a-z0-9-]+-save-[1-9][0-9]*$/);
    expect(first.replace(/^request-test-/, "").replace(/-save-\d+$/, "")).toBe(
      otherNamespace.replace(/^other-test-/, "").replace(/-save-\d+$/, "")
    );
  });
});
