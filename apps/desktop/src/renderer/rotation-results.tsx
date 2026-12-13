import {
  CONTRACT_VERSION,
  type RotationLineup,
  type ProgramRosterView
} from "@cbb/contracts";
import { useEffect, useState } from "react";
import { createRendererRequestId } from "./request-id.js";
import "./rotation-results.css";

type Mode = "groups" | "pairs" | "fives";
type Split = Omit<RotationLineup, "playerIds">;

export function splitTotals(rows: RotationLineup[]): Split {
  const sum = {
    seconds: 0,
    offense: 0,
    defense: 0,
    pointsFor: 0,
    pointsAgainst: 0,
    turnovers: 0
  };
  for (const r of rows) {
    sum.seconds += r.seconds;
    sum.offense += r.offense;
    sum.defense += r.defense;
    sum.pointsFor += r.pointsFor;
    sum.pointsAgainst += r.pointsAgainst;
    sum.turnovers += r.turnovers;
  }
  return sum;
}

export function rotationSplits(rows: RotationLineup[], players: string[]) {
  const together: RotationLineup[] = [],
    some: RotationLineup[] = [],
    none: RotationLineup[] = [];
  for (const row of rows) {
    const count = players.filter((id) => row.playerIds.includes(id)).length;
    if (count === players.length) together.push(row);
    else if (count > 0) some.push(row);
    else none.push(row);
  }
  return [together, some, none].map(splitTotals);
}

function per100(points: number, pos: number) {
  return pos ? ((100 * points) / pos).toFixed(1) : "—";
}

function ResultRow({ label, s }: { label: string; s: Split }) {
  return (
    <tr>
      <th scope="row">{label}</th>
      <td>
        {Math.floor(s.seconds / 60)}:{String(s.seconds % 60).padStart(2, "0")}
      </td>
      <td>{s.offense}</td>
      <td>{s.defense}</td>
      <td>{per100(s.pointsFor, s.offense)}</td>
      <td>{per100(s.pointsAgainst, s.defense)}</td>
      <td>{s.offense ? per100(s.turnovers, s.offense) + "%" : "—"}</td>
    </tr>
  );
}

export function RotationResults({ roster }: { roster: ProgramRosterView }) {
  const [rows, setRows] = useState<RotationLineup[] | null | undefined>(
    roster.seasonLineups
  );
  const [attempt, retry] = useState(0);
  const [mode, setMode] = useState<Mode>(
    roster.coaching?.groups.length ? "groups" : "pairs"
  );
  const [selected, setSelected] = useState("");
  const programId = roster.program.id;
  useEffect(() => {
    if (roster.seasonLineups !== undefined) {
      setRows(roster.seasonLineups);
      return;
    }
    let current = true;
    setRows(undefined);
    async function load() {
      try {
        const result = await window.cbb?.getProgramRoster({
          contractVersion: CONTRACT_VERSION,
          requestId: createRendererRequestId("renderer", "lineups"),
          programId,
          includeLineups: true
        });
        if (current)
          setRows(
            result?.roster.program.id === programId
              ? (result.roster.seasonLineups ?? null)
              : null
          );
      } catch {
        if (current) setRows(null);
      }
    }
    void load();
    return () => {
      current = false;
    };
  }, [
    programId,
    roster.seasonLineups,
    roster.summary.authoritativeDigest,
    attempt
  ]);
  if (rows === undefined)
    return <p role="status">Loading shared possessions…</p>;
  if (rows === null)
    return (
      <p role="alert">
        Couldn’t load completed games.{" "}
        <button type="button" onClick={() => retry(attempt + 1)}>
          Retry
        </button>
      </p>
    );
  if (!rows.length)
    return (
      <div className="rotation-results">
        <h2>No shared possessions yet</h2>
        <p>
          Finish a regular-season game in Instant, Watch or Live Coach to
          compare combinations here.
        </p>
      </div>
    );
  const names = new Map(
    roster.players.map((p) => [p.id, p.firstName + " " + p.lastName])
  );
  const describe = (ids: string[]) =>
    ids.map((id) => names.get(id) ?? id).join(" · ");
  const pairs = new Map<string, string[]>();
  for (const row of rows) {
    for (const [index, id] of row.playerIds.entries()) {
      for (const other of row.playerIds.slice(index + 1)) {
        const ids = [id, other].sort();
        pairs.set(ids.join("|"), ids);
      }
    }
  }
  const groups = roster.coaching?.groups ?? [];
  const choices =
    mode === "groups"
      ? groups.map((g) => ({ ids: g.playerIds, label: g.name }))
      : (mode === "pairs"
          ? [...pairs.values()]
          : rows.map((r) => r.playerIds)
        ).map((ids) => ({ ids, label: describe(ids) }));
  const ranked = choices
    .map((c, index) => ({
      ids: c.ids,
      label: c.label,
      key: index + ":" + c.ids.join("|") + ":" + c.label,
      totals: rotationSplits(rows, c.ids)
    }))
    .sort((a, b) => b.totals[0]!.seconds - a.totals[0]!.seconds);
  const group = ranked.find((r) => r.key === selected) ?? ranked[0];
  return (
    <section className="rotation-results" aria-label="Season combinations">
      <h2>Shared court time</h2>
      <p>
        Regular season · Completed games with possession data. Combinations are
        ordered by time together.
      </p>
      <div className="rotation-results__filters">
        <label>
          Compare
          <select
            value={mode}
            onChange={(e) => {
              setMode(e.currentTarget.value as Mode);
              setSelected("");
            }}
          >
            <option value="groups">Saved groups</option>
            <option value="pairs">Pairs</option>
            <option value="fives">Five-man lineups</option>
          </select>
        </label>
        {group && (
          <label>
            Combination
            <select
              value={group.key}
              onChange={(e) => setSelected(e.currentTarget.value)}
            >
              {ranked.map((g, i) => (
                <option key={i} value={g.key}>
                  {g.label} · {(g.totals[0]!.seconds / 60).toFixed(1)} min
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {group ? (
        <>
          <h3>{describe(group.ids)}</h3>
          <div
            className="rotation-results__scroll"
            tabIndex={0}
            role="region"
            aria-label="Efficiency breakdown"
          >
            <table>
              <thead>
                <tr>
                  {[
                    "On the floor",
                    "Time",
                    "Off. poss.",
                    "Def. poss.",
                    "Off. rating",
                    "Def. rating",
                    "Turnover %"
                  ].map((title) => (
                    <th scope="col" key={title}>
                      {title}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {group.totals.map((s, i) => (
                  <ResultRow
                    key={i}
                    s={s}
                    label={
                      (group.ids.length === 2
                        ? ["Both", "One", "Neither"]
                        : ["All", "Some", "None"])[i]!
                    }
                  />
                ))}
                <ResultRow label="Team" s={splitTotals(rows)} />
              </tbody>
            </table>
          </div>
          <p>
            Ratings show points scored and allowed per 100 possessions. Turnover
            % counts turnovers per 100 offensive possessions.
          </p>
          {Math.min(group.totals[0]!.offense, group.totals[0]!.defense) <
            50 && (
            <p>
              Small sample. This combination has fewer than 50 possessions
              together on at least one end.
            </p>
          )}
        </>
      ) : (
        <p>
          Save a group on the Plan tab to track it here, or choose Pairs to
          compare teammates.
        </p>
      )}
    </section>
  );
}
