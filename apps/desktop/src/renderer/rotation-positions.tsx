import { useLayoutEffect, useRef, useState } from "react";
import type { RotationAssignmentInput } from "@cbb/contracts";
import { ROTATION_POSITION_ORDER as positions } from "./rotation-projection.js";
import {
  available,
  editPositionShares,
  isNaturalPosition,
  positionDistance,
  splitOptions,
  type Plan,
  type Position,
  type RotationRoster,
  playerName,
  positionLabel,
  type Player
} from "./rotation-plan.js";

import { RatingBadge } from "./data-grammar.js";

type Split = RotationAssignmentInput["positionMinutes"];

export function PositionMinutes({
  player,
  initial,
  max,
  fixed,
  preview,
  apply,
  onPending,
  release
}: {
  player: Player;
  initial: Split;
  max: number;
  fixed: boolean;
  preview: (values: Split) =>
    | {
        plan: Plan;
        changes: { name: string; delta: string }[];
        balanced: boolean;
      }
    | undefined;
  apply: (next: Plan, values: Split) => void;
  release: () => void;
  onPending: (pending: boolean) => void;
}) {
  const eligible = [...positions];
  const original = eligible.map((position) =>
    String(initial.find((m) => m.position === position)?.minutes ?? 0)
  );
  const [values, setValues] = useState(original);
  const pending = values.some((v, i) => v !== original[i]);
  useLayoutEffect(() => {
    onPending(pending);
    return () => onPending(false);
  }, [onPending, pending]);

  const total = values.reduce((sum, v) => sum + Number(v), 0);
  const invalid =
    values.some((v) => !Number.isInteger(Number(v)) || Number(v) < 0) ||
    total > max;
  const name = playerName(player);
  const split = eligible.map((position, i) => ({
    position,
    minutes: Number(values[i])
  }));
  const candidate = pending && !invalid ? preview(split) : undefined;
  const natural = positions.filter((pos) => isNaturalPosition(player, pos));
  const naturalTotal = initial.reduce((n, m) => n + m.minutes, 0);
  const options =
    natural.length >= 2
      ? splitOptions(naturalTotal, natural.length).map((pair) =>
          eligible.map((pos) => {
            const idx = natural.indexOf(pos);
            return idx >= 0 ? pair[idx]! : 0;
          })
        )
      : [];
  return (
    <form
      className="rp-position-edit"
      aria-label={`Position minutes for ${name}`}
      onSubmit={(event) => {
        event.preventDefault();
        const next = pending ? candidate : preview(split);
        if (next) {
          apply(next.plan, split);
          setValues(split.map((m) => String(m.minutes)));
        }
      }}
    >
      <div className="rp-row">
        <b>Minutes by position</b>
        <span aria-live="polite">
          {total} / {max} min
        </span>
      </div>
      {options.length > 0 && (
        <div
          className="rp-options"
          role="group"
          aria-label={`Suggested splits for ${name}`}
        >
          {options.map((option) => (
            <button
              type="button"
              key={option.join("-")}
              aria-pressed={option.every((n, i) => n === Number(values[i]))}
              onClick={() => setValues(option.map(String))}
            >
              {option
                .flatMap((n, i) =>
                  n ? [positionLabel[eligible[i]!] + " " + n] : []
                )
                .join(" · ")}
            </button>
          ))}
        </div>
      )}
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
              }}
            />
          </label>
        ))}
      </div>
      {invalid ? (
        <p className="rp-warning" role="alert">
          Use whole minutes from 0 to {max} in total.
        </p>
      ) : pending && !candidate ? (
        <p className="rp-warning" role="alert">
          This split can’t cover all five positions. Adjust another player’s
          split or turn off Auto-balance to edit manually.
        </p>
      ) : candidate ? (
        <p role="status">
          {!candidate.balanced
            ? "Adjust teammates after applying to cover all five positions."
            : candidate.changes.length
              ? candidate.changes.map(({ name: teammate, delta }, i) => (
                  <span className="rp-change" key={i}>
                    <span>{teammate}</span>
                    <span>{delta}</span>
                  </span>
                ))
              : "No teammate changes."}
        </p>
      ) : fixed ? (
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
            onClick={() => setValues(original)}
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
          <button type="submit" disabled={invalid || (pending && !candidate)}>
            Apply split
          </button>
        )}
      </div>
    </form>
  );
}

function PositionSheet({
  position,
  assignments,
  roster,
  plan,
  limit,
  apply,
  close
}: {
  position: Position;
  assignments: RotationAssignmentInput[];
  roster: RotationRoster;
  plan: Plan;
  limit: (player: Player) => number;
  apply: (next: Plan, message: string) => void;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const label = positionLabel[position];
  const index = positions.indexOf(position);
  const rows = roster.players
    .filter((p) => available(p))
    .map((player) => {
      const split =
        assignments.find((a) => a.playerId === player.id)?.positionMinutes ??
        [];
      const original = split.find((m) => m.position === position)?.minutes ?? 0;
      const other = plan.minutes[player.id]! - original;
      const value = edits[player.id] ?? String(original);
      const rating = player.positionOveralls?.[index];
      return {
        player,
        original,
        value,
        rating,
        other,
        max: limit(player) - other
      };
    })
    .sort(
      (a, b) =>
        b.original - a.original ||
        positionDistance(a.player, position) -
          positionDistance(b.player, position) ||
        (b.rating ?? b.player.overall) - (a.rating ?? a.player.overall)
    );
  const changed = rows.filter((r) => Number(r.value) !== r.original);
  const total = rows.reduce((n, r) => n + Number(r.value), 0);
  const result = editPositionShares(
    roster,
    plan,
    assignments,
    position,
    Object.fromEntries(changed.map((r) => [r.player.id, Number(r.value)])),
    limit
  );
  const set = (id: string, value: string) =>
    setEdits((old) => ({ ...old, [id]: value }));
  return (
    <dialog
      ref={dialog}
      className="rp-depth"
      aria-labelledby="rp-depth-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!result.plan || !changed.length) return;
          apply(
            result.plan,
            label +
              " · " +
              changed
                .map(
                  (r) =>
                    playerName(r.player) +
                    " " +
                    r.original +
                    " → " +
                    Number(r.value)
                )
                .join(" · ")
          );
          close();
        }}
      >
        <header>
          <div className="rp-row">
            <h2 id="rp-depth-title">{label} minutes</h2>
            <b>{total} / 40</b>
          </div>
          <p>
            Move five minutes at a time or tap a number. Other positions stay
            the same.
          </p>
        </header>
        <div className="rp-depth-rows">
          {rows.map(({ player, original, value, rating, other, max }) => {
            const name = playerName(player);
            const n = Number(value);
            const change = n !== original;
            const starter = plan.coaching.starters.indexOf(player.id);
            const add = Math.min(5, max - n, total < 40 ? 40 - total : 5);
            const remove = Math.min(5, n, total > 40 ? total - 40 : 5);
            return (
              <div key={player.id} className="rp-depth-row">
                <div>
                  <strong>{name}</strong>
                  <div className="rp-depth-meta">
                    <RatingBadge
                      label={rating === undefined ? "OVR" : label}
                      value={rating ?? player.overall}
                    />
                    {!isNaturalPosition(player, position) && (
                      <span>
                        Natural {positionLabel[player.primaryPosition]}
                      </span>
                    )}
                    {starter >= 0 && (
                      <span>Starts {positionLabel[positions[starter]!]}</span>
                    )}
                    <span>
                      {change && <>{plan.minutes[player.id]} → </>}
                      {other + n} total
                    </span>
                    {max < 40 && (
                      <span>
                        {max} max at {label}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={remove <= 0}
                  aria-label={`Take ${remove > 0 ? remove : 5} ${label} minutes from ${name}`}
                  onClick={() => set(player.id, String(n - remove))}
                >
                  −{remove > 0 ? remove : 5}
                </button>
                <input
                  aria-label={`${name} at ${label}`}
                  type="number"
                  min={0}
                  max={max}
                  step={1}
                  inputMode="numeric"
                  value={value}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => set(player.id, e.target.value)}
                />
                <button
                  type="button"
                  disabled={add <= 0}
                  aria-label={`Give ${add > 0 ? add : 5} ${label} minutes to ${name}`}
                  onClick={() => set(player.id, String(n + add))}
                >
                  +{add > 0 ? add : 5}
                </button>
              </div>
            );
          })}
        </div>
        <footer>
          <p role="status" className={result.issue ? "rp-warning" : ""}>
            {result.issue ??
              (changed.length
                ? "Auto-balance will keep these players’ splits."
                : "Change a player’s minutes to apply a split.")}
          </p>
          <div className="rp-row">
            <button type="button" className="rp-link" onClick={close}>
              Cancel
            </button>
            <button type="submit" disabled={!result.plan || !changed.length}>
              Apply {label} split
            </button>
          </div>
        </footer>
      </form>
    </dialog>
  );
}

export function PositionChart({
  roster,
  plan,
  limit,
  apply,
  pending,
  assignments,
  players,
  edit
}: {
  assignments: RotationAssignmentInput[];
  players: Map<string, Player>;
  roster: RotationRoster;
  plan: Plan;
  limit: (player: Player) => number;
  apply: (next: Plan, message: string) => void;
  pending: boolean;
  edit: (id: string) => void;
}) {
  const [slot, setSlot] = useState<Position>();
  return (
    <details className="rp-position-chart">
      <summary>Minutes by position</summary>
      {!assignments.length ? (
        <p>Balance the rotation to see who covers each position.</p>
      ) : (
        <>
          <p>
            {pending
              ? "Apply or cancel your player edits before moving minutes."
              : "Tap a bar to move minutes between players. Tap a name to split his time across positions."}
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
                <button
                  type="button"
                  className="rp-depth-toggle"
                  disabled={pending}
                  onClick={() => setSlot(position)}
                  aria-label={`Edit ${positionLabel[position]} minutes`}
                  aria-haspopup="dialog"
                >
                  <b>{positionLabel[position]}</b>
                  <span className="rp-position-bar" aria-hidden="true">
                    {shares.map(({ player, minutes }, i) => (
                      <span
                        key={player.id}
                        style={{
                          flex: minutes,
                          opacity: shade(i)
                        }}
                      />
                    ))}
                  </span>
                  <span>Edit</span>
                </button>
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
          {slot && (
            <PositionSheet
              position={slot}
              assignments={assignments}
              roster={roster}
              plan={plan}
              limit={limit}
              apply={apply}
              close={() => setSlot(undefined)}
            />
          )}
        </>
      )}
    </details>
  );
}
