import { useState } from "react";
import type {
  RecruitingBoardView as Board,
  RecruitingProspectView as Prospect
} from "@cbb/contracts";
import { RatingBadge } from "./data-grammar.js";
import { priorities } from "./recruiting-activity.js";

type Player = NonNullable<Board["outlook"]>[number];
type Target = NonNullable<Board["planTargets"]>[number];
const year = {
  freshman: "FR",
  sophomore: "SO",
  junior: "JR",
  senior: "SR",
  graduate: "GR"
};
const positionOrder = ["PG", "SG", "SF", "PF", "C"];
const order = ["must-have", "priority", "backup", "watch"];
const fullName = (p: Player) => p.firstName + " " + p.lastName;
const priority = (p: Target) => order.indexOf(p.priority);
export function plannedFor(board: Board, id: string) {
  const assigned = board.planTargets?.find(
    (t) => t.playerId === id
  )?.replacementFor;
  return board.outlook?.find((p) => p.playerId === assigned);
}

export function classNeeds(b: Board) {
  return positionOrder.map((position) => {
    const players = b.outlook?.filter((p) => p.position === position) ?? [];
    const incoming =
      b.classPlan?.find((r) => r.position === position)?.commitments ?? 0;
    const leaving = players.filter((p) => p.status === "leaving").length;
    const risk = players.filter((p) => p.status === "uncertain").length;
    return {
      position,
      leaving,
      risk,
      incoming,
      need: Math.max(0, leaving - incoming),
      projected: players.length - leaving + incoming
    };
  });
}

export function ReplacementPicker({
  b,
  p,
  busy,
  save
}: {
  b: Board;
  p: Prospect;
  busy: boolean;
  save: (id: string) => void;
}) {
  if (!p.onBoard || !b.outlook?.length) return null;
  const current = plannedFor(b, p.playerId);
  const players = [...b.outlook].sort(
    (a, c) =>
      Number(c.position === p.position) - Number(a.position === p.position)
  );
  return (
    <label className="rc-replace">
      Replacing
      <select
        disabled={busy}
        aria-label={"Replacement plan for " + p.firstName + " " + p.lastName}
        value={current?.playerId ?? ""}
        onChange={(e) => save(e.target.value)}
      >
        <option value="">Unassigned</option>
        {players.map((r) => (
          <option key={r.playerId} value={r.playerId}>
            {r.position} · {fullName(r)} · {year[r.classYear]}
          </option>
        ))}
      </select>
    </label>
  );
}

export function ClassPlan({
  b,
  busy,
  find,
  open,
  assign
}: {
  b: Board;
  busy: boolean;
  find: (player: Player) => void;
  open: (id: string) => void;
  assign: (target: Target, playerId: string) => void;
}) {
  const [savingFor, setSavingFor] = useState<string>();
  const players = b.outlook ?? [];
  const targets = [...(b.planTargets ?? [])].sort(
    (a, c) => priority(a) - priority(c) || c.overall - a.overall
  );
  const unassigned = targets.filter(
    (t) =>
      !players.some((p) => p.playerId === t.replacementFor) &&
      t.status !== "Closed"
  );
  const groups = [
    ["leaving", "Leaving"],
    ["uncertain", "At risk"],
    ["unknown", "Undecided"],
    ["returning", "Likely back"]
  ] as const;
  const needs = classNeeds(b);
  const count = (status: Player["status"]) =>
    players.filter((p) => p.status === status).length;
  function targetRow(t: Target) {
    return (
      <button
        key={t.playerId}
        type="button"
        className="rc-plan-target"
        disabled={busy}
        onClick={() => open(t.playerId)}
      >
        <span>
          {t.name}
          <small>
            {t.position} · {priorities[t.priority]}
            {t.status !== "Target" && " · " + t.status}
          </small>
        </span>
        <span>
          Est. <RatingBadge label="Estimated overall" value={t.overall} /> ›
        </span>
      </button>
    );
  }
  return (
    <div className="rc-class-plan">
      <h2>{b.seasonYear + 1} roster</h2>
      <p>
        {count("leaving")} leaving · {count("uncertain")} at risk ·{" "}
        {count("returning")} likely back
        {count("unknown") > 0 && " · " + count("unknown") + " undecided"}
      </p>
      <table aria-label="Next season by position">
        <thead>
          <tr>
            <th>Position</th>
            {needs.map((r) => (
              <th key={r.position}>{r.position}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {(
            [
              ["Leaving", "leaving"],
              ["At risk", "risk"],
              ["Commits", "incoming"],
              ["Projected", "projected"]
            ] as const
          ).map(([label, key]) => (
            <tr key={key}>
              <th>{label}</th>
              {needs.map((r) => (
                <td key={r.position}>{r[key]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <small>
        Projection includes verbals and assumes at-risk players return. Targets
        don’t reserve spots.
      </small>
      {groups.map(([status, label]) => {
        const rows = players
          .filter((p) => p.status === status)
          .sort(
            (a, c) =>
              positionOrder.indexOf(a.position) -
              positionOrder.indexOf(c.position)
          );
        if (!rows.length) return null;
        return (
          <section key={status}>
            <h3>
              {label} · {rows.length}
            </h3>
            {rows.map((p) => {
              const assigned = targets.filter(
                (t) => t.replacementFor === p.playerId
              );
              const options = [...unassigned].sort(
                (a, c) =>
                  Number(c.position === p.position) -
                  Number(a.position === p.position)
              );
              return (
                <div className="rc-incumbent" key={p.playerId}>
                  <div>
                    <div className="rc-plan-name">
                      <strong>{fullName(p)}</strong>
                      <span>
                        {p.position} · {year[p.classYear]} ·{" "}
                        <RatingBadge label="Overall" value={p.overall} />
                      </span>
                    </div>
                    <small>{p.reason}</small>
                    {p.risk && (
                      <small>
                        Portal risk {Math.floor(p.risk.low / 10)}–
                        {Math.ceil(p.risk.high / 10)}% · {p.risk.tier}
                      </small>
                    )}
                  </div>
                  <div>
                    {assigned.map(targetRow)}
                    <div className="rc-plan-actions">
                      {options.length > 0 && (
                        <select
                          aria-label={
                            "Assign a target to replace " + fullName(p)
                          }
                          value=""
                          disabled={busy}
                          onChange={(e) => {
                            const chosen = options.find(
                              (t) => t.playerId === e.target.value
                            );
                            if (chosen) {
                              setSavingFor(p.playerId);
                              assign(chosen, p.playerId);
                            }
                          }}
                        >
                          <option value="">
                            {busy && savingFor === p.playerId
                              ? "Saving…"
                              : "+ Assign target"}
                          </option>
                          {options.map((t) => (
                            <option key={t.playerId} value={t.playerId}>
                              {t.position} · {t.name} · {priorities[t.priority]}
                              {t.status !== "Target" && " · " + t.status}
                            </option>
                          ))}
                        </select>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => find(p)}
                      >
                        Find {p.position} prospects ›
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </section>
        );
      })}
      {!!unassigned.length && (
        <section>
          <h3>Unassigned · {unassigned.length}</h3>
          {unassigned.map(targetRow)}
        </section>
      )}
    </div>
  );
}
