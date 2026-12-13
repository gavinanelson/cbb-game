const ARCHIVE_PREFIX = "cbb:inbox-archive:v1:";

function safeKeyPart(value: string): string {
  return /^[A-Za-z0-9_-]{1,128}$/.test(value) ? value : "unknown";
}

function archiveKey(seasonId: string): string {
  return `${ARCHIVE_PREFIX}${safeKeyPart(seasonId)}`;
}

export function parseArchivedEventIds(value: string | null): Set<string> {
  if (value === null || value.length > 128_000) return new Set();
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed
        .filter(
          (eventId): eventId is string =>
            typeof eventId === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(eventId)
        )
        .slice(0, 2_000)
    );
  } catch {
    return new Set();
  }
}

export function loadArchivedEventIds(
  seasonId: string,
  storage?: Pick<Storage, "getItem"> | undefined
): Set<string> {
  try {
    const target =
      storage ??
      (typeof window === "undefined" ? undefined : window.localStorage);
    return parseArchivedEventIds(target?.getItem(archiveKey(seasonId)) ?? null);
  } catch {
    return new Set();
  }
}

export function saveArchivedEventIds(
  seasonId: string,
  eventIds: ReadonlySet<string>,
  storage?: Pick<Storage, "setItem"> | undefined
): void {
  try {
    const target =
      storage ??
      (typeof window === "undefined" ? undefined : window.localStorage);
    target?.setItem(
      archiveKey(seasonId),
      JSON.stringify([...eventIds].slice(0, 2_000))
    );
  } catch {
    // Inbox remains usable when preference storage is unavailable.
  }
}
