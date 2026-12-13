export type SettingsWorkspaceTab =
  "game" | "accessibility" | "data-packs" | "recovery";

export interface CoachPreferences {
  accentColor: string;
  contrast: "standard" | "high";
  density: "standard" | "compact";
  inboxDefault: "unread" | "all";
  lastSettingsTab: SettingsWorkspaceTab;
  motion: "system" | "reduced";
  rememberSettingsTab: boolean;
  textSize: "standard" | "large";
}

export const COACH_PREFERENCES_STORAGE_KEY = "cbb.coach-preferences.v1";
export const DEFAULT_ACCENT = "#FFAD70";

export function parseAccent(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const hex = /^#?([0-9a-f]{6})$/i.exec(value.trim());
  return hex ? "#" + hex[1]!.toUpperCase() : null;
}

// Keep the original choice in storage. Tint toward white just enough for
// 4.5:1 on the lightest shared control background (#292929).
export function accentForDisplay(hex: string): string {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  function linear(channel: number): number {
    const s = channel / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }
  const minimumLuminance = 4.5 * (linear(0x29) + 0.05) - 0.05;
  for (let step = 0; step < 255; step++) {
    const tint = channels.map((c) => Math.round(c + ((255 - c) * step) / 255));
    const luminance =
      0.2126 * linear(tint[0]!) +
      0.7152 * linear(tint[1]!) +
      0.0722 * linear(tint[2]!);
    if (luminance >= minimumLuminance) {
      return (
        "#" +
        tint
          .map((c) => c.toString(16).padStart(2, "0"))
          .join("")
          .toUpperCase()
      );
    }
  }
  return "#FFFFFF";
}

export const DEFAULT_COACH_PREFERENCES: CoachPreferences = {
  accentColor: DEFAULT_ACCENT,
  contrast: "standard",
  density: "standard",
  inboxDefault: "unread",
  lastSettingsTab: "recovery",
  motion: "system",
  rememberSettingsTab: true,
  textSize: "standard"
};

function isSettingsTab(value: unknown): value is SettingsWorkspaceTab {
  return (
    value === "game" ||
    value === "accessibility" ||
    value === "data-packs" ||
    value === "recovery"
  );
}

export function parseCoachPreferences(value: unknown): CoachPreferences {
  if (typeof value !== "object" || value === null) {
    return DEFAULT_COACH_PREFERENCES;
  }
  const candidate = value as Partial<CoachPreferences>;
  return {
    accentColor: parseAccent(candidate.accentColor) ?? DEFAULT_ACCENT,
    contrast: candidate.contrast === "high" ? "high" : "standard",
    density: candidate.density === "compact" ? "compact" : "standard",
    inboxDefault: candidate.inboxDefault === "all" ? "all" : "unread",
    lastSettingsTab: isSettingsTab(candidate.lastSettingsTab)
      ? candidate.lastSettingsTab
      : "recovery",
    motion: candidate.motion === "reduced" ? "reduced" : "system",
    rememberSettingsTab: candidate.rememberSettingsTab !== false,
    textSize: candidate.textSize === "large" ? "large" : "standard"
  };
}

export function loadCoachPreferences(): CoachPreferences {
  if (typeof window === "undefined") return DEFAULT_COACH_PREFERENCES;
  try {
    // Existing Android installs still have their first copy in WebView storage.
    const stored =
      window.CbbAndroid?.loadCoachPreferences() ??
      window.localStorage.getItem(COACH_PREFERENCES_STORAGE_KEY);
    return stored === null
      ? DEFAULT_COACH_PREFERENCES
      : parseCoachPreferences(JSON.parse(stored));
  } catch {
    return DEFAULT_COACH_PREFERENCES;
  }
}

export function saveCoachPreferences(preferences: CoachPreferences): boolean {
  if (typeof window === "undefined") return false;
  try {
    const json = JSON.stringify(preferences);
    if (window.CbbAndroid) return window.CbbAndroid.saveCoachPreferences(json);
    window.localStorage.setItem(COACH_PREFERENCES_STORAGE_KEY, json);
    return true;
  } catch {
    return false;
  }
}

export function applyCoachPreferences(preferences: CoachPreferences): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.style.setProperty(
    "--dynasty-info",
    accentForDisplay(preferences.accentColor)
  );
  root.dataset.uiContrast = preferences.contrast;
  root.dataset.uiDensity = preferences.density;
  root.dataset.uiMotion = preferences.motion;
  root.dataset.uiTextSize = preferences.textSize;
}

export function installSavedCoachPreferences(): void {
  applyCoachPreferences(loadCoachPreferences());
}
