import { useLayoutEffect, useState } from "react";
import type { RotationAssignmentInput } from "@cbb/contracts";
import { ROTATION_POSITION_ORDER as positions } from "./rotation-projection.js";
import {
  canPlay,
  playerName,
  positionLabel,
  type Player
} from "./rotation-plan.js";

type Split = RotationAssignmentInput["positionMinutes"];

export function PositionMinutes({
  player,
  initial,
  max,
  fixed,
  apply,
  onPending,
  release
}: {
  player: Player;
  initial: Split;
  max: number;
  fixed: boolean;
  apply: (values: Split) => boolean;
  release: () => void;
  onPending: (pending: boolean) => void;
}) {
  const eligible = positions.filter((position) => canPlay(player, position));
  const original = eligible.map((position) =>
    String(initial.find((m) => m.position === position)?.minutes ?? 0)
  );
  const [values, setValues] = useState(original);
  const pending = values.some((v, i) => v !== original[i]);
  useLayoutEffect(() => {
    onPending(pending);
    return () => onPending(false);
  }, [onPending, pending]);
  const [failed, setFailed] = useState(false);
  const total = values.reduce((sum, v) => sum + Number(v), 0);
  const invalid =
    values.some((v) => !Number.isInteger(Number(v)) || Number(v) < 0) ||
    total > max;
  const name = playerName(player);
  return (
    <form
      className="rp-position-edit"
      aria-label={`Position minutes for ${name}`}
      onSubmit={(event) => {
        event.preventDefault();
        if (invalid) return;
        const split = eligible.map((position, i) => ({
          position,
          minutes: Number(values[i])
        }));
        const applied = apply(split);
        setFailed(!applied);
        if (applied) setValues(split.map((item) => String(item.minutes)));
      }}
    >
      <div className="rp-row">
        <b>Minutes by position</b>
        <span aria-live="polite">
          {total} / {max} min
        </span>
      </div>
      <div className="rp-position-fields">
        {eligible.map((position, i) => (
          <label key={position}>
            {positionLabel[position]}
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={max}
              step={1}
              aria-label={`${positionLabel[position]} minutes for ${name}`}
              value={values[i]}
              onFocus={(e) => e.target.select()}
              onChange={(e) => {
                const next = [...values];
                next[i] = e.target.value;
                setValues(next);
                setFailed(false);
              }}
            />
          </label>
        ))}
      </div>
      {invalid ? (
        <p className="rp-warning" role="alert">
          Use whole minutes from 0 to {max} in total.
        </p>
      ) : failed ? (
        <p className="rp-warning" role="alert">
          This split can’t cover all five positions. Adjust another player’s
          split or turn off Auto-balance to edit manually.
        </p>
      ) : fixed && !pending ? (
        <p>
          Auto-balance keeps this split. Choose Auto split to let it move
          minutes again.
        </p>
      ) : null}
      <div className="rp-row">
        {pending && (
          <button
            type="button"
            className="rp-link"
            onClick={() => {
              setValues(original);
              setFailed(false);
            }}
          >
            Cancel edits
          </button>
        )}
        {fixed && !pending && (
          <button type="button" className="rp-link" onClick={release}>
            Auto split
          </button>
        )}
        {(!fixed || pending) && (
          <button type="submit" disabled={invalid}>
            Apply split
          </button>
        )}
      </div>
    </form>
  );
}

export function PositionChart({
  assignments,
  players,
  edit
}: {
  assignments: RotationAssignmentInput[];
  players: Map<string, Player>;
  edit: (id: string) => void;
}) {
  return (
    <details className="rp-position-chart">
      <summary>Minutes by position</summary>
      {!assignments.length ? (
        <p>Balance the rotation to see who covers each position.</p>
      ) : (
        <>
          <p>
            Select a player to edit his share of 40 minutes. Substitutions use
            player totals.
          </p>
          {positions.map((position) => {
            const shares = assignments
              .flatMap((a) => {
                const minutes = a.positionMinutes.find(
                  (m) => m.position === position
                )?.minutes;
                return minutes
                  ? [{ player: players.get(a.playerId)!, minutes }]
                  : [];
              })
              .sort((a, b) => b.minutes - a.minutes);
            const shade = (i: number) =>
              1 - (i * 0.75) / Math.max(shares.length - 1, 1);
            return (
              <div key={position} className="rp-position-line">
                <b>{positionLabel[position]}</b>
                <div className="rp-position-bar" aria-hidden="true">
                  {shares.map(({ player, minutes }, i) => (
                    <span
                      key={player.id}
                      style={{
                        flex: minutes,
                        opacity: shade(i)
                      }}
                    />
                  ))}
                </div>
                <div className="rp-position-names">
                  {shares.map(({ player, minutes }, i) => (
                    <button
                      type="button"
                      key={player.id}
                      aria-label={`Edit ${playerName(player)}, ${minutes} minutes at ${positionLabel[position]}`}
                      onClick={() => edit(player.id)}
                    >
                      <i
                        aria-hidden="true"
                        style={{
                          opacity: shade(i)
                        }}
                      />
                      <span>
                        {player.firstName[0]}. {player.lastName}
                      </span>
                      <b>{minutes}</b>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </>
      )}
    </details>
  );
}
