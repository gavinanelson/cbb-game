import { describe, expect, it, vi } from "vitest";

import {
  clearStoredGameDestination,
  parseStoredGameDestination,
  readStoredGameDestination,
  writeStoredGameDestination
} from "./game-navigation-state.js";

describe("exact game destination storage", () => {
  it("preserves the school on recap reload with a directory fallback for older links", () => {
    const dest = {
      view: "recap",
      gameId: "game-1",
      seasonId: "season-2026",
      returnRoute: "program-detail",
      programId: "prg_00000003"
    };
    expect(parseStoredGameDestination(JSON.stringify(dest))).toEqual(dest);
    expect(
      parseStoredGameDestination(
        JSON.stringify({ ...dest, programId: "../bad" })
      )?.returnRoute
    ).toBe("programs");
  });

  it("round-trips a source-aware recap destination", () => {
    let stored: string | null = null;
    const storage = {
      getItem: vi.fn(() => stored),
      setItem: vi.fn((_key: string, value: string) => {
        stored = value;
      }),
      removeItem: vi.fn(() => {
        stored = null;
      })
    };

    writeStoredGameDestination(
      {
        view: "recap",
        gameId: "game-final-1",
        seasonId: "season-2026",
        returnRoute: "inbox-news"
      },
      storage
    );
    expect(readStoredGameDestination(storage)).toEqual({
      view: "recap",
      gameId: "game-final-1",
      seasonId: "season-2026",
      returnRoute: "inbox-news"
    });

    clearStoredGameDestination(storage);
    expect(readStoredGameDestination(storage)).toBeUndefined();
  });

  it("rejects malformed, oversized, unknown-route, and unsafe destinations", () => {
    expect(parseStoredGameDestination("not-json")).toBeUndefined();
    expect(parseStoredGameDestination("x".repeat(1_025))).toBeUndefined();
    expect(
      parseStoredGameDestination(
        JSON.stringify({
          view: "recap",
          gameId: "../wrong-game",
          seasonId: "season-2026",
          returnRoute: "scores"
        })
      )
    ).toBeUndefined();
    expect(
      parseStoredGameDestination(
        JSON.stringify({
          view: "preview",
          gameId: "game-1",
          seasonId: "season-2026",
          returnRoute: "unknown-route"
        })
      )
    ).toBeUndefined();
  });
});
