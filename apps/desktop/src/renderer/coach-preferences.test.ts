import { describe, expect, it } from "vitest";

import {
  DEFAULT_COACH_PREFERENCES,
  parseCoachPreferences
} from "./coach-preferences.js";

describe("coach preferences", () => {
  it("falls back safely when stored preferences are malformed", () => {
    expect(parseCoachPreferences(null)).toEqual(DEFAULT_COACH_PREFERENCES);
    expect(
      parseCoachPreferences({
        contrast: "neon",
        density: "crushed",
        inboxDefault: "everything",
        lastSettingsTab: "unknown",
        motion: "spin",
        rememberSettingsTab: "yes",
        textSize: "tiny"
      })
    ).toEqual(DEFAULT_COACH_PREFERENCES);
  });

  it("retains only supported settings values", () => {
    expect(
      parseCoachPreferences({
        contrast: "high",
        density: "compact",
        inboxDefault: "all",
        lastSettingsTab: "accessibility",
        motion: "reduced",
        rememberSettingsTab: false,
        textSize: "large"
      })
    ).toEqual({
      contrast: "high",
      density: "compact",
      inboxDefault: "all",
      lastSettingsTab: "accessibility",
      motion: "reduced",
      rememberSettingsTab: false,
      textSize: "large"
    });
  });
});
