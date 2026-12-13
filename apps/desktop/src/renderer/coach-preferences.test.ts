import { afterEach, describe, expect, it, vi } from "vitest";

import {
  accentForDisplay,
  DEFAULT_ACCENT,
  DEFAULT_COACH_PREFERENCES,
  installSavedCoachPreferences,
  loadCoachPreferences,
  parseAccent,
  parseCoachPreferences,
  saveCoachPreferences
} from "./coach-preferences.js";

describe("coach preferences", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("installs the saved accent on startup and restores the default on reset", () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value)
      }
    });
    const setProperty = vi.fn();
    vi.stubGlobal("document", {
      documentElement: { dataset: {}, style: { setProperty } }
    });
    for (const accentColor of ["#4BCFF1", DEFAULT_ACCENT]) {
      expect(
        saveCoachPreferences({ ...DEFAULT_COACH_PREFERENCES, accentColor })
      ).toBe(true);
      installSavedCoachPreferences();
      expect(setProperty).toHaveBeenLastCalledWith(
        "--dynasty-info",
        accentColor
      );
    }
  });

  it("retains existing Android settings until the first native write", () => {
    let stored: string | null = null;
    const android = {
      loadCoachPreferences: () => stored,
      saveCoachPreferences: (json: string) => {
        stored = json;
        return true;
      }
    };
    vi.stubGlobal("window", {
      CbbAndroid: android,
      localStorage: { getItem: () => JSON.stringify({ density: "compact" }) }
    });
    const previous = loadCoachPreferences();
    expect(previous.density).toBe("compact");
    const next = { ...previous, accentColor: "#43D8CF" };
    expect(saveCoachPreferences(next)).toBe(true);
    expect(loadCoachPreferences()).toEqual(next);
    android.saveCoachPreferences = () => false;
    expect(saveCoachPreferences(previous)).toBe(false);
    expect(loadCoachPreferences()).toEqual(next);
  });

  it("keeps earlier preferences and rejects malformed colors", () => {
    expect(parseCoachPreferences({ density: "compact" })).toEqual({
      ...DEFAULT_COACH_PREFERENCES,
      density: "compact"
    });
    for (const value of [
      null,
      123456,
      "#123",
      "#aabbccdd",
      "var(--x)",
      "12345g"
    ]) {
      expect(parseAccent(value)).toBeNull();
      expect(parseCoachPreferences({ accentColor: value }).accentColor).toBe(
        DEFAULT_ACCENT
      );
    }
  });

  it("keeps the chosen hex even when the UI needs a lighter tint", () => {
    expect(parseAccent(" 4BcfF1 ")).toBe("#4BCFF1");
    expect(accentForDisplay("#4BCFF1")).toBe("#4BCFF1");
    const { accentColor } = parseCoachPreferences({ accentColor: "#000000" });
    expect(accentColor).toBe("#000000");
    expect(accentForDisplay(accentColor)).toBe("#909090");
  });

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
        accentColor: "#aCf457",
        contrast: "high",
        density: "compact",
        inboxDefault: "all",
        lastSettingsTab: "accessibility",
        motion: "reduced",
        rememberSettingsTab: false,
        textSize: "large"
      })
    ).toEqual({
      accentColor: "#ACF457",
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
