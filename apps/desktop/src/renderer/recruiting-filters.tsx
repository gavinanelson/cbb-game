import type { RecruitingBoardQuery as Query } from "@cbb/contracts";
import { useState } from "react";
import { poolName } from "./recruiting-dossier.js";

const sorts: Record<NonNullable<Query["sort"]>, string> = {
  rank: "National rank",
  market: "NIL ask",
  overall: "Est. overall",
  interest: "Best chance",
  standing: "School rank",
  points: "Weekly points",
  deadline: "Signing week",
  priority: "Priority"
};

const positions = ["PG", "SG", "SF", "PF", "C"] as const;
const priceCaps = [
  [100_000, "$100K"],
  [250_000, "$250K"],
  [500_000, "$500K"],
  [1_000_000, "$1M"],
  [2_000_000, "$2M"],
  [3_000_000, "$3M"]
] as const;

export function regionName(label: string) {
  return label
    .split("-")
    .map((word) => word.slice(0, 1).toUpperCase() + word.slice(1))
    .join(" ");
}

export function recruitingSort(
  q: Query,
  sort: NonNullable<Query["sort"]>
): Query {
  return {
    ...q,
    sort,
    reverse: (q.sort ?? "rank") === sort ? !q.reverse : false
  };
}

export function hasFilters(q: Query) {
  return !!(
    q.search ||
    q.pool ||
    q.position ||
    q.race ||
    q.minStars ||
    q.maxMarketCents ||
    q.affordable
  );
}

export function RecruitingFilters({
  query: q,
  search,
  setSearch,
  filter,
  busy,
  budgetReady,
  phone = false
}: {
  query: Query;
  search: string;
  setSearch: (search: string) => void;
  filter: (query: Query) => void;
  busy: boolean;
  budgetReady: boolean;
  phone?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const sort = q.sort ?? "rank";
  const ascending =
    ["rank", "market", "standing", "deadline", "priority"].includes(sort) !==
    !!q.reverse;
  const change = (partial: Query) =>
    filter({ ...q, ...partial, search: search.trim() || undefined });
  const pool = (
    <select
      aria-label={phone ? "Recruit pool" : "Filter by recruiting pool"}
      disabled={busy}
      value={q.pool ?? ""}
      onChange={(e) =>
        change({ pool: (e.target.value || undefined) as Query["pool"] })
      }
    >
      <option value="">All pools</option>
      {Object.entries(poolName).map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </select>
  );
  const extras = [
    phone && q.pool && poolName[q.pool],
    q.minStars && (q.minStars === 5 ? "5 stars" : q.minStars + "+ stars"),
    q.affordable &&
      (q.affordable === "market" ? "Ask in budget" : "Minimum in budget"),
    q.maxMarketCents &&
      "Up to $" + (q.maxMarketCents / 100).toLocaleString("en-US")
  ].filter(Boolean);
  const classList = !q.desk || q.desk === "board";
  const race = (classList || q.desk === "targets") && (
    <select
      aria-label="Recruitment status"
      value={q.race ?? ""}
      disabled={busy}
      onChange={(e) =>
        change({ race: (e.target.value || undefined) as Query["race"] })
      }
    >
      <option value="">Any status</option>
      <option value="workedOn">Worked on</option>
      <option value="spentThisWeek">Spent this week</option>
      <option value="recommended">Recommended</option>
      <option value="open">Open only</option>
      <option value="leading">We lead</option>
      {classList && <option value="untargeted">Open, off board</option>}
    </select>
  );
  const order = (
    <div className="rc-order">
      <select
        aria-label="Sort prospects"
        value={sort}
        disabled={busy}
        onChange={(e) =>
          change(
            recruitingSort(q, e.target.value as NonNullable<Query["sort"]>)
          )
        }
      >
        {Object.entries(sorts).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <button
        type="button"
        aria-label={
          "Reverse order, currently " + (ascending ? "ascending" : "descending")
        }
        disabled={busy}
        onClick={() => change(recruitingSort(q, sort))}
      >
        {ascending ? "↑" : "↓"}
      </button>
    </div>
  );
  const more = (
    <button
      type="button"
      aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}
    >
      Filters{extras.length ? " · " + extras.length : ""} {expanded ? "−" : "+"}
    </button>
  );
  return (
    <div className="rc-filters">
      <div className="rc-tools">
        <input
          aria-label="Search prospects"
          type="search"
          maxLength={100}
          value={search}
          placeholder={
            phone ? "Name, region, style or rank" : "Name, region or style"
          }
          onChange={(e) => setSearch(e.target.value)}
        />
        {phone ? (
          more
        ) : (
          <>
            {pool}
            <select
              aria-label="Filter by position"
              value={q.position ?? ""}
              disabled={busy}
              onChange={(e) =>
                change({
                  position: (e.target.value || undefined) as Query["position"]
                })
              }
            >
              <option value="">All positions</option>
              {positions.map((pos) => (
                <option key={pos}>{pos}</option>
              ))}
            </select>
            {more}
          </>
        )}
      </div>
      {phone && (
        <div className="rc-positions" role="group" aria-label="Position">
          <button
            type="button"
            disabled={busy}
            aria-pressed={!q.position}
            onClick={() => change({ position: undefined })}
          >
            All
          </button>
          {positions.map((pos) => (
            <button
              type="button"
              key={pos}
              disabled={busy}
              aria-pressed={q.position === pos}
              onClick={() =>
                change({ position: q.position === pos ? undefined : pos })
              }
            >
              {pos}
            </button>
          ))}
        </div>
      )}
      <div className="rc-order-row">
        {race}
        {order}
        {!phone && <span className="rc-filter-space" />}
        {!phone && hasFilters(q) && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setSearch("");
              filter({ desk: q.desk, sort, reverse: q.reverse });
            }}
          >
            Clear filters
          </button>
        )}
      </div>
      {expanded && (
        <div className="rc-extra-filters">
          {phone && pool}
          <select
            aria-label="Minimum stars"
            value={q.minStars ?? ""}
            disabled={busy}
            onChange={(e) =>
              change({ minStars: Number(e.target.value) || undefined })
            }
          >
            <option value="">All stars</option>
            {[5, 4, 3, 2].map((n) => (
              <option key={n} value={n}>
                {n === 5 ? "5 stars" : n + "+ stars"}
              </option>
            ))}
          </select>
          <select
            aria-label="Maximum NIL ask"
            value={q.maxMarketCents ?? ""}
            disabled={busy}
            onChange={(e) =>
              change({ maxMarketCents: Number(e.target.value) || undefined })
            }
          >
            <option value="">Any NIL ask</option>
            {priceCaps.map(([dollars, label]) => (
              <option key={dollars} value={dollars * 100}>
                Up to {label}
              </option>
            ))}
          </select>
          {budgetReady && (
            <select
              aria-label="NIL affordability"
              value={q.affordable ?? ""}
              disabled={busy}
              onChange={(e) =>
                change({
                  affordable: (e.target.value ||
                    undefined) as Query["affordable"]
                })
              }
            >
              <option value="">Any budget</option>
              <option value="market">Ask in budget</option>
              <option value="minimum">Min. in budget</option>
            </select>
          )}
        </div>
      )}
      {!expanded && !!extras.length && <small>{extras.join(" · ")}</small>}
      {q.race === "recommended" && (
        <small>
          Up to 12 per position across NIL tiers · You’re top three
          {budgetReady ? " · Minimum fits" : ""}
        </small>
      )}
    </div>
  );
}
