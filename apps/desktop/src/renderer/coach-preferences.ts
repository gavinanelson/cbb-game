export type SettingsWorkspaceTab =
  "game" | "accessibility" | "data-packs" | "recovery";

export interface CoachPreferences {
  contrast: "standard" | "high";
  density: "standard" | "compact";
  inboxDefault: "unread" | "all";
  lastSettingsTab: SettingsWorkspaceTab;
  motion: "system" | "reduced";
  rememberSettingsTab: boolean;
  textSize: "standard" | "large";
}

export const COACH_PREFERENCES_STORAGE_KEY = "cbb.coach-preferences.v1";

export const DEFAULT_COACH_PREFERENCES: CoachPreferences = {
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
    const stored = window.localStorage.getItem(COACH_PREFERENCES_STORAGE_KEY);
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
    window.localStorage.setItem(
      COACH_PREFERENCES_STORAGE_KEY,
      JSON.stringify(preferences)
    );
    return true;
  } catch {
    return false;
  }
}

export function applyCoachPreferences(preferences: CoachPreferences): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.uiContrast = preferences.contrast;
  root.dataset.uiDensity = preferences.density;
  root.dataset.uiMotion = preferences.motion;
  root.dataset.uiTextSize = preferences.textSize;
}

export function installSavedCoachPreferences(): void {
  applyCoachPreferences(loadCoachPreferences());
}
