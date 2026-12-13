import type { RouteId } from "./preview-model.js";

const GAME_DESTINATION_KEY = "cbb:game-destination:v1";

const routeIds = new Set<RouteId>([
  "week-dashboard",
  "inbox-news",
  "recruiting",
  "live-game",
  "my-team",
  "game-plan",
  "practice-development",
  "schemes",
  "staff",
  "nil-retention",
  "program-overview",
  "program-detail",
  "facilities",
  "finances-boosters",
  "schedule",
  "league-overview",
  "scores",
  "standings",
  "rankings",
  "statistics",
  "national-tournament",
  "history",
  "leaderboards",
  "settings",
  "new-dynasty",
  "programs",
  "roster",
  "rotation"
]);

export interface StoredGameDestination {
  view: "preview" | "recap";
  gameId: string;
  seasonId: string;
  returnRoute: RouteId;
  programId?: string;
}

function isSafeId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 128 &&
    /^[A-Za-z0-9_-]+$/.test(value)
  );
}

export function parseStoredGameDestination(
  value: string | null
): StoredGameDestination | undefined {
  if (value === null || value.length > 1_024) return undefined;
  try {
    const parsed = JSON.parse(value) as Partial<StoredGameDestination>;
    if (
      (parsed.view !== "preview" && parsed.view !== "recap") ||
      !isSafeId(parsed.gameId) ||
      !isSafeId(parsed.seasonId) ||
      parsed.returnRoute === undefined ||
      !routeIds.has(parsed.returnRoute)
    ) {
      return undefined;
    }
    return {
      view: parsed.view,
      gameId: parsed.gameId,
      seasonId: parsed.seasonId,
      returnRoute:
        parsed.returnRoute === "program-detail" && !isSafeId(parsed.programId)
          ? "programs"
          : parsed.returnRoute,
      ...(parsed.returnRoute === "program-detail" && isSafeId(parsed.programId)
        ? { programId: parsed.programId }
        : {})
    };
  } catch {
    return undefined;
  }
}

export function readStoredGameDestination(
  storage?: Pick<Storage, "getItem"> | undefined
): StoredGameDestination | undefined {
  try {
    const target =
      storage ??
      (typeof window === "undefined" ? undefined : window.sessionStorage);
    return parseStoredGameDestination(
      target?.getItem(GAME_DESTINATION_KEY) ?? null
    );
  } catch {
    return undefined;
  }
}

export function writeStoredGameDestination(
  destination: StoredGameDestination,
  storage?: Pick<Storage, "setItem"> | undefined
): void {
  try {
    const target =
      storage ??
      (typeof window === "undefined" ? undefined : window.sessionStorage);
    target?.setItem(GAME_DESTINATION_KEY, JSON.stringify(destination));
  } catch {
    // Navigation still works in memory when browser storage is unavailable.
  }
}

export function clearStoredGameDestination(
  storage?: Pick<Storage, "removeItem"> | undefined
): void {
  try {
    const target =
      storage ??
      (typeof window === "undefined" ? undefined : window.sessionStorage);
    target?.removeItem(GAME_DESTINATION_KEY);
  } catch {
    // There is nothing else to clean up when browser storage is unavailable.
  }
}
