export const REGULATION_ROTATION_MINUTES = 200;
export const DEFAULT_PLAYER_MINUTE_LIMIT = 40;

export interface RotationMinutePlayer {
  id: string;
  minutes: number;
  /**
   * Lower values are the first to receive freed minutes. Higher values are the
   * first to give minutes back. Input order is used when this is omitted.
   */
  rotationPriority?: number;
  maxMinutes?: number;
  locked?: boolean;
  available?: boolean;
}

export type MinuteAllocationFailureCode =
  | "invalid-player-data"
  | "invalid-request"
  | "unknown-player"
  | "target-locked"
  | "target-unavailable"
  | "insufficient-capacity"
  | "insufficient-removable-minutes";

export interface MinuteAllocationFailure {
  code: MinuteAllocationFailureCode;
  message: string;
  requiredMinutes?: number;
  availableMinutes?: number;
}

interface MinuteAllocationBase {
  minutesByPlayerId: Readonly<Record<string, number>>;
  totalMinutes: number;
}

export interface MinuteAllocationSuccess extends MinuteAllocationBase {
  ok: true;
  changedPlayerId: string;
  requestedMinutes: number;
  redistributedMinutes: number;
  adjustedPlayerIds: ReadonlyArray<string>;
}

export interface MinuteAllocationError extends MinuteAllocationBase {
  ok: false;
  failure: MinuteAllocationFailure;
}

export type MinuteAllocationResult =
  MinuteAllocationSuccess | MinuteAllocationError;

interface NormalizedPlayer extends RotationMinutePlayer {
  index: number;
  maxMinutes: number;
  rotationPriority: number;
  available: boolean;
}

/**
 * Sets one player's slider value and atomically rebalances the rest of the
 * rotation to 200 minutes.
 *
 * Freed minutes flow to the lowest-priority-number active player first.
 * Minutes needed by the changed player come from the highest-priority-number
 * active player first. Locked and unavailable players are never adjusted.
 */
export function reallocateRotationMinutes(
  players: ReadonlyArray<RotationMinutePlayer>,
  changedPlayerId: string,
  requestedMinutes: number
): MinuteAllocationResult {
  const originalMinutes = minutesByPlayerId(players);
  const originalTotal = sumMinutes(players);
  const seenIds = new Set<string>();
  const normalizedPlayers: NormalizedPlayer[] = [];

  for (const [index, player] of players.entries()) {
    const maxMinutes = player.maxMinutes ?? DEFAULT_PLAYER_MINUTE_LIMIT;
    const available = player.available ?? true;

    if (
      player.id.trim().length === 0 ||
      seenIds.has(player.id) ||
      !isNonnegativeInteger(player.minutes) ||
      !isNonnegativeInteger(maxMinutes) ||
      player.minutes > maxMinutes ||
      (player.rotationPriority !== undefined &&
        !Number.isFinite(player.rotationPriority)) ||
      (!available && player.minutes !== 0)
    ) {
      return allocationError(originalMinutes, originalTotal, {
        code: "invalid-player-data",
        message:
          "Every player needs a unique id, integer minutes within their limit, and zero minutes when unavailable."
      });
    }

    seenIds.add(player.id);
    normalizedPlayers.push({
      ...player,
      index,
      maxMinutes,
      rotationPriority: player.rotationPriority ?? index,
      available
    });
  }

  const target = normalizedPlayers.find(
    (player) => player.id === changedPlayerId
  );

  if (!target) {
    return allocationError(originalMinutes, originalTotal, {
      code: "unknown-player",
      message: `No rotation player has the id "${changedPlayerId}".`
    });
  }

  if (
    !isNonnegativeInteger(requestedMinutes) ||
    requestedMinutes > target.maxMinutes
  ) {
    return allocationError(originalMinutes, originalTotal, {
      code: "invalid-request",
      message: `Requested minutes must be a whole number from 0 to ${target.maxMinutes}.`
    });
  }

  if (!target.available) {
    return allocationError(originalMinutes, originalTotal, {
      code: "target-unavailable",
      message: "An unavailable player cannot be assigned rotation minutes."
    });
  }

  if (target.locked && requestedMinutes !== target.minutes) {
    return allocationError(originalMinutes, originalTotal, {
      code: "target-locked",
      message: "Unlock this player before changing their rotation minutes."
    });
  }

  const nextMinutes = new Map(
    normalizedPlayers.map((player) => [player.id, player.minutes])
  );
  nextMinutes.set(target.id, requestedMinutes);

  const eligiblePlayers = normalizedPlayers.filter(
    (player) => player.id !== target.id && player.available && !player.locked
  );
  const totalAfterTargetChange = Array.from(nextMinutes.values()).reduce(
    (total, minutes) => total + minutes,
    0
  );
  const adjustment = REGULATION_ROTATION_MINUTES - totalAfterTargetChange;
  const adjustedPlayerIds: string[] = [];

  if (adjustment > 0) {
    const recipients = [...eligiblePlayers].sort(compareReceivingPriority);
    const availableCapacity = recipients.reduce(
      (total, player) =>
        total + (player.maxMinutes - (nextMinutes.get(player.id) ?? 0)),
      0
    );

    if (availableCapacity < adjustment) {
      return allocationError(originalMinutes, originalTotal, {
        code: "insufficient-capacity",
        message: `The eligible rotation can absorb only ${availableCapacity} of the ${adjustment} required minutes.`,
        requiredMinutes: adjustment,
        availableMinutes: availableCapacity
      });
    }

    distributeMinutes(
      recipients,
      adjustment,
      nextMinutes,
      adjustedPlayerIds,
      "add"
    );
  } else if (adjustment < 0) {
    const donors = [...eligiblePlayers].sort(compareDonatingPriority);
    const requiredMinutes = Math.abs(adjustment);
    const removableMinutes = donors.reduce(
      (total, player) => total + (nextMinutes.get(player.id) ?? 0),
      0
    );

    if (removableMinutes < requiredMinutes) {
      return allocationError(originalMinutes, originalTotal, {
        code: "insufficient-removable-minutes",
        message: `The eligible rotation can give back only ${removableMinutes} of the ${requiredMinutes} required minutes.`,
        requiredMinutes,
        availableMinutes: removableMinutes
      });
    }

    distributeMinutes(
      donors,
      requiredMinutes,
      nextMinutes,
      adjustedPlayerIds,
      "remove"
    );
  }

  const resultMinutes = Object.fromEntries(nextMinutes);

  return {
    ok: true,
    minutesByPlayerId: resultMinutes,
    totalMinutes: sumMinuteRecord(resultMinutes),
    changedPlayerId,
    requestedMinutes,
    redistributedMinutes: Math.abs(adjustment),
    adjustedPlayerIds
  };
}

function distributeMinutes(
  players: ReadonlyArray<NormalizedPlayer>,
  requestedAdjustment: number,
  minutes: Map<string, number>,
  adjustedPlayerIds: string[],
  mode: "add" | "remove"
): void {
  let remaining = requestedAdjustment;

  for (const player of players) {
    if (remaining === 0) {
      return;
    }

    const currentMinutes = minutes.get(player.id) ?? 0;
    const availableAdjustment =
      mode === "add" ? player.maxMinutes - currentMinutes : currentMinutes;
    const playerAdjustment = Math.min(remaining, availableAdjustment);

    if (playerAdjustment === 0) {
      continue;
    }

    minutes.set(
      player.id,
      mode === "add"
        ? currentMinutes + playerAdjustment
        : currentMinutes - playerAdjustment
    );
    adjustedPlayerIds.push(player.id);
    remaining -= playerAdjustment;
  }
}

function compareReceivingPriority(
  first: NormalizedPlayer,
  second: NormalizedPlayer
): number {
  return (
    first.rotationPriority - second.rotationPriority ||
    first.index - second.index
  );
}

function compareDonatingPriority(
  first: NormalizedPlayer,
  second: NormalizedPlayer
): number {
  return (
    second.rotationPriority - first.rotationPriority ||
    first.index - second.index
  );
}

function allocationError(
  minutes: Readonly<Record<string, number>>,
  totalMinutes: number,
  failure: MinuteAllocationFailure
): MinuteAllocationError {
  return {
    ok: false,
    minutesByPlayerId: minutes,
    totalMinutes,
    failure
  };
}

function minutesByPlayerId(
  players: ReadonlyArray<RotationMinutePlayer>
): Record<string, number> {
  return Object.fromEntries(
    players.map((player) => [player.id, player.minutes])
  );
}

function sumMinutes(players: ReadonlyArray<RotationMinutePlayer>): number {
  return players.reduce((total, player) => total + player.minutes, 0);
}

function sumMinuteRecord(minutes: Readonly<Record<string, number>>): number {
  return Object.values(minutes).reduce(
    (total, playerMinutes) => total + playerMinutes,
    0
  );
}

function isNonnegativeInteger(value: number): boolean {
  return Number.isInteger(value) && value >= 0;
}
