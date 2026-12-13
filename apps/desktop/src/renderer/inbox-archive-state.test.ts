import { describe, expect, it, vi } from "vitest";

import {
  loadArchivedEventIds,
  parseArchivedEventIds,
  saveArchivedEventIds
} from "./inbox-archive-state.js";

describe("Inbox archive preferences", () => {
  it("persists archive membership per season", () => {
    let stored: string | null = null;
    const storage = {
      getItem: vi.fn(() => stored),
      setItem: vi.fn((_key: string, value: string) => {
        stored = value;
      })
    };

    saveArchivedEventIds(
      "season-2026",
      new Set(["event-1", "event-2"]),
      storage
    );
    expect(loadArchivedEventIds("season-2026", storage)).toEqual(
      new Set(["event-1", "event-2"])
    );
  });

  it("drops malformed and unsafe archive data", () => {
    expect(parseArchivedEventIds("not-json")).toEqual(new Set());
    expect(
      parseArchivedEventIds(JSON.stringify(["event-1", "../event-2", 3]))
    ).toEqual(new Set(["event-1"]));
  });
});
