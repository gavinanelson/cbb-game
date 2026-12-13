import { describe, expect, it } from "vitest";

import {
  CONTRACT_VERSION,
  dynastyCommandSchema,
  leagueMemoryCommandResultSchema,
  leagueMemoryPageSchema,
  loadLeagueMemoryPageRequestSchema,
  setLeagueMemoryReadRequestSchema,
  syncLeagueMemoryRequestSchema
} from "./index.js";

const digest = "a".repeat(64);
const eventId = "lm-0123456789abcdef0123456789abcdef";
const authority = {
  schemaVersion: 1 as const,
  revision: 3,
  authoritativeDigest: digest,
  currentSeasonId: "ssn_00002026",
  currentSeasonYear: 2026,
  sourceSeasonRevision: 9,
  sourceSeasonDigest: "b".repeat(64),
  seasons: [
    {
      seasonId: "ssn_00002026",
      seasonYear: 2026,
      totalEventCount: 1,
      unreadEventCount: 0,
      finalCount: 1,
      rankingCount: 0,
      programCount: 0
    }
  ]
};
const event = {
  eventId,
  kind: "final" as const,
  seasonId: "ssn_00002026",
  seasonYear: 2026,
  day: 44,
  sourceId: "gam_00000001",
  primaryProgramId: "prg_00000001",
  secondaryProgramId: "prg_00000002",
  homeScore: 81,
  awayScore: 74,
  poll: null,
  rank: null,
  scoreBasisPoints: null,
  programEvent: null,
  explanations: [],
  sourceDigest: "c".repeat(64)
};

describe("league memory contracts", () => {
  it("accepts strict bounded page and mutation results", () => {
    const sync = {
      contractVersion: CONTRACT_VERSION,
      requestId: "league-memory-sync-1"
    };
    expect(syncLeagueMemoryRequestSchema.parse(sync)).toEqual(sync);
    expect(
      loadLeagueMemoryPageRequestSchema.parse({
        contractVersion: CONTRACT_VERSION,
        requestId: "league-memory-page-1",
        seasonId: authority.currentSeasonId,
        kind: "final"
      }).limit
    ).toBe(100);
    expect(
      dynastyCommandSchema.safeParse({
        kind: "load-league-memory-page",
        contractVersion: CONTRACT_VERSION,
        databasePath: "/tmp/league-memory.sqlite",
        request: {
          contractVersion: CONTRACT_VERSION,
          requestId: "league-memory-page-1",
          kind: "final",
          limit: 100
        }
      }).success
    ).toBe(true);
    expect(
      leagueMemoryCommandResultSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: sync.requestId,
        idempotentReplay: true,
        authority
      }).success
    ).toBe(true);
    expect(
      leagueMemoryPageSchema.safeParse({
        authority,
        selectedSeasonId: authority.currentSeasonId,
        kind: "final",
        events: [event],
        readEventIds: [eventId],
        totalEventCount: 1,
        unreadEventCount: 0,
        nextCursor: null
      }).success
    ).toBe(true);
  });

  it("rejects partial expectations, unknown fields, dangling reads, and crossed filters", () => {
    expect(
      syncLeagueMemoryRequestSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "league-memory-sync-2",
        expectedRevision: 3
      }).success
    ).toBe(false);
    expect(
      setLeagueMemoryReadRequestSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        requestId: "league-memory-read-2",
        expectedRevision: 3,
        expectedDigest: digest,
        eventId,
        read: true,
        headline: "not authoritative"
      }).success
    ).toBe(false);
    expect(
      leagueMemoryPageSchema.safeParse({
        authority,
        selectedSeasonId: authority.currentSeasonId,
        kind: "ranking",
        events: [event],
        readEventIds: ["lm-missing"],
        totalEventCount: 1,
        unreadEventCount: 0,
        nextCursor: "lm-not-the-last-event"
      }).success
    ).toBe(false);
  });
});
