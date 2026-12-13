import { describe, expect, it } from "vitest";

import {
  claimLiveGameAction,
  releaseLiveGameAction,
  type LiveGameActionGate
} from "./live-game-action-gate.js";

describe("live-game action gate", () => {
  it("admits one synchronous action and rejects rapid repeated activation", () => {
    const gate: LiveGameActionGate = { current: false };

    expect(claimLiveGameAction(gate)).toBe(true);
    expect(claimLiveGameAction(gate)).toBe(false);
    expect(gate.current).toBe(true);

    releaseLiveGameAction(gate);

    expect(gate.current).toBe(false);
    expect(claimLiveGameAction(gate)).toBe(true);
  });
});
