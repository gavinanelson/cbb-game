import { CharacterAvatar } from "./identity-system.js";
import { useMemo, useState } from "react";
import { RatingBadge } from "./data-grammar.js";
import type { PlayerPreview } from "./preview-model.js";
import type { PlayerSeasonStatisticsRow } from "./player-season-statistics-view.js";

type Row = { player: PlayerPreview; minutes: number };
const pages = {
  Rotation: ["OVR", "MIN", "PPG"],
  "Per game": ["PTS", "REB", "AST"],
  Shooting: ["FG%", "3P%", "FT%"],
  Defense: ["STL", "BLK", "TOV"]
} as const;
type Page = keyof typeof pages;
type Column = (typeof pages)[Page][number];
export const rosterGroups = [
  "Starters",
  "Bench",
  "Reserves",
  "Unavailable"
] as const;
const percentage = (made: number, attempted: number) =>
  attempted ? (100 * made) / attempted : undefined;

export function rosterNumbers(row: Row, stats?: PlayerSeasonStatisticsRow) {
  const s = stats?.games ? stats : undefined;
  return {
    OVR: row.player.overall,
    MIN: row.minutes,
    PPG: s && s.points / s.games,
    PTS: s && s.points / s.games,
    REB: s && s.rebounds / s.games,
    AST: s && s.assists / s.games,
    STL: s && s.steals / s.games,
    BLK: s && s.blocks / s.games,
    TOV: s && s.turnovers / s.games,
    "FG%": s && percentage(s.fieldGoalsMade, s.fieldGoalsAttempted),
    "3P%": s && percentage(s.threePointersMade, s.threePointersAttempted),
    "FT%": s && percentage(s.freeThrowsMade, s.freeThrowsAttempted)
  };
}
export function rosterGroup(
  row: Row,
  starters: ReadonlySet<string>
): (typeof rosterGroups)[number] {
  if (row.player.availability === "ineligible") return "Unavailable";
  if (starters.has(row.player.id)) return "Starters";
  return row.minutes > 0 ? "Bench" : "Reserves";
}
export function compareLineup(a: Row, b: Row) {
  return (
    b.minutes - a.minutes ||
    b.player.overall - a.player.overall ||
    a.player.name.localeCompare(b.player.name)
  );
}

export function compareStat(
  a: number | undefined,
  b: number | undefined,
  ascending: boolean
) {
  if (a === undefined || b === undefined)
    return Number(a === undefined) - Number(b === undefined);
  return ascending ? a - b : b - a;
}
const year: Record<string, string> = {
  Freshman: "Fr",
  Sophomore: "So",
  Junior: "Jr",
  Senior: "Sr",
  Graduate: "Gr"
};
export function PhoneRoster({
  rows,
  starters,
  colors,
  slots,
  statistics,
  open,
  edit
}: {
  rows: Row[];
  colors?: { primary: string; secondary: string } | undefined;
  starters: ReadonlySet<string>;
  slots?: ReadonlyMap<string, string> | undefined;
  statistics: readonly PlayerSeasonStatisticsRow[];
  open: (id: string, trigger: HTMLButtonElement) => void;
  edit: () => void;
}) {
  const [page, setPage] = useState<Page>("Rotation");
  const [order, setOrder] = useState<{ key: Column; asc: boolean }>();
  const key = order?.key ?? "MIN";
  const grouped = !order;
  const stats = useMemo(
    () => new Map(statistics.map((s) => [s.playerId, s])),
    [statistics]
  );
  const rotationCount = useMemo(
    () => rows.reduce((count, r) => count + (r.minutes > 0 ? 1 : 0), 0),
    [rows]
  );
  const sections = useMemo(() => {
    const ranked = rows
      .map((row) => ({
        ...row,
        group: rosterGroup(row, starters),
        values: rosterNumbers(row, stats.get(row.player.id))
      }))
      .sort(
        (a, b) =>
          compareStat(a.values[key], b.values[key], order?.asc ?? false) ||
          compareLineup(a, b)
      );
    return grouped
      ? rosterGroups.map((label) => ({
          label,
          list: ranked.filter((r) => r.group === label)
        }))
      : [{ label: "", list: ranked }];
  }, [rows, starters, stats, key, order?.asc, grouped]);
  return (
    <section className="phone-roster phone-list" aria-label="Roster overview">
      <div className="phone-roster-heading">
        <span>
          {rows.length} players · {rotationCount} in rotation
        </span>
        <button type="button" onClick={edit}>
          Edit rotation
        </button>
      </div>
      <nav className="list-tabs" aria-label="Roster statistics">
        {(Object.keys(pages) as Page[]).map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={p === page}
            onClick={() => {
              setPage(p);
              setOrder(
                p === "Rotation" ? undefined : { key: pages[p][0], asc: false }
              );
            }}
          >
            {p}
          </button>
        ))}
      </nav>
      <div className="list-columns lineup-line">
        {grouped ? (
          <span>Player</span>
        ) : (
          <button
            type="button"
            onClick={() => {
              setPage("Rotation");
              setOrder(undefined);
            }}
          >
            Show lineup
          </button>
        )}
        {pages[page].map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={k === key}
            onClick={() =>
              setOrder({ key: k, asc: order?.key === k && !order.asc })
            }
          >
            {k}
            {key === k ? (order?.asc ? "↑" : "↓") : ""}
          </button>
        ))}
      </div>
      {!statistics.length && page !== "Rotation" && (
        <p>Season stats appear after the first recorded game.</p>
      )}
      {sections.map(
        ({ label, list }) =>
          list.length > 0 && (
            <section key={label}>
              {label && (
                <h2 className="lineup-group">
                  {label}
                  <span>
                    {list.some((row) => row.minutes > 0)
                      ? list.reduce((sum, row) => sum + row.minutes, 0) + " min"
                      : list.length}
                  </span>
                </h2>
              )}
              {list.map(({ player: p, group, values }, i) => (
                <button
                  className="lineup-line list-person"
                  type="button"
                  key={p.id}
                  aria-haspopup="dialog"
                  onClick={(e) => open(p.id, e.currentTarget)}
                >
                  <span className="list-name">
                    <CharacterAvatar
                      size="row"
                      name={p.name}
                      identityKey={p.id}
                      badge={p.number}
                      colors={colors}
                      appearance={p.appearance}
                      baseline={false}
                    />
                    <span>
                      <strong>{p.name}</strong>
                      <small>
                        {grouped
                          ? (slots?.get(p.id) ?? p.position)
                          : i + 1 + ". " + p.position}{" "}
                        · {grouped && "#" + p.number + " · "}
                        {year[p.classYear] ?? p.classYear} ·{" "}
                        {p.availability !== "eligible"
                          ? p.availabilityLabel
                          : grouped
                            ? p.height
                            : group === "Starters"
                              ? "Starter"
                              : group === "Reserves"
                                ? "Reserve"
                                : group}
                      </small>
                    </span>
                  </span>
                  {pages[page].map((k) =>
                    k === "OVR" ? (
                      <RatingBadge key={k} value={p.overall} />
                    ) : (
                      <span key={k}>
                        {values[k]?.toFixed(k === "MIN" ? 0 : 1) ?? "—"}
                      </span>
                    )
                  )}
                </button>
              ))}
            </section>
          )
      )}
    </section>
  );
}
