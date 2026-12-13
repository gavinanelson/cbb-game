import {
  boardReminder,
  signed,
  targetReminder,
  visitStatus
} from "./recruiting-week.js";
import {
  PhoneDecisions,
  PhoneEditor,
  type Editor
} from "./phone-recruiting-decisions.js";
import type {
  RecruitingBoardQuery as Query,
  RecruitingBoardView,
  RecruitingProspectView as Prospect
} from "@cbb/contracts";
import { useLayoutEffect, useRef, useState } from "react";
import {
  money,
  MarketValue,
  recap,
  leadText,
  owner,
  RecruitingReport,
  type RecruitAction,
  poolName as pools
} from "./recruiting-dossier.js";
import { RatingBadge } from "./data-grammar.js";

const tabs = {
  targets: "Targets",
  board: "Class",
  visits: "Visits",
  offers: "Offers",
  commitments: "Commits",
  recap: "Review"
} as const;
const sorts = {
  Rank: "rank",
  OVR: "overall",
  School: "standing",
  Pts: "points"
} as const;
export function phoneSort(query: Query, column: keyof typeof sorts): Query {
  const sort = sorts[column];
  return {
    ...query,
    sort,
    reverse: query.sort === sort ? !query.reverse : false
  };
}
const priorities = {
  "must-have": "Must have",
  priority: "Priority",
  backup: "Backup",
  watch: "Watch"
};
const columns = ["Rank", "OVR", "School", "Pts"] as const;

const grade = (n: number) => Math.round(n / 10);
const height = (inches: number) =>
  Math.floor(inches / 12) + "′" + (inches % 12) + "″";
const name = (p: Prospect) => p.firstName + " " + p.lastName;
const rating = (p: Prospect) =>
  grade(p.overallLow) + "–" + grade(p.overallHigh);
type Props = {
  deadline: number;
  act: (action: RecruitAction) => void;
  query: Query;
  search: string;
  setSearch: (value: string) => void;
  filter: (q: Query) => void;
  more: () => void;
  offset: number;
  canAdvance: boolean;
  openSpots: number | undefined;
  board: RecruitingBoardView;
  prospects: Prospect[];
  selected: Prospect | undefined;
  select: (id: string | undefined) => void;
  busy: boolean;
  error: boolean;
  message: string;
  budgetReady: boolean;
  coverage: { currentCount: number; seniorCount: number } | undefined;
  needs: string[];
  initialize: () => void;
  reload: () => void;
  advance: () => void;
};
function region(label: string) {
  return label
    .split("-")
    .map((word) => word.slice(0, 1).toUpperCase() + word.slice(1))
    .join(" ");
}
export function PhoneRecruiting(props: Props) {
  const {
    board: b,
    prospects,
    selected: p,
    select,
    busy,
    error,
    message,
    budgetReady,
    coverage,
    needs
  } = props;
  const { query: q, search: query, filter, setSearch } = props;
  const { position = "", pool = "", desk = "board" } = q;
  const tab = tabs[desk];
  const total = b.matchingCount ?? b.totalProspectCount;
  const switchTab = (desk: keyof typeof tabs) => {
    setSearch("");
    filter({
      desk,
      sort:
        desk === "targets"
          ? "priority"
          : desk === "visits"
            ? "deadline"
            : "rank"
    });
  };
  const [editor, setEditor] = useState<Editor>();
  const root = useRef<HTMLElement>(null);
  useLayoutEffect(() => setEditor(undefined), [p?.playerId, b.revision]);

  const last = useRef<{ id: string; scroll: number } | undefined>(undefined);
  const selectedId = p?.playerId;
  useLayoutEffect(() => {
    const scroller = root.current?.closest(".workboard");
    if (!scroller) return;
    if (selectedId) {
      scroller.scrollTop = 0;
      root.current
        ?.querySelector<HTMLButtonElement>("[data-prospect-back]")
        ?.focus({ preventScroll: true });
    } else if (last.current) {
      scroller.scrollTop = last.current.scroll;
      const row = Array.from(
        root.current?.querySelectorAll<HTMLButtonElement>("[data-prospect]") ??
          []
      ).find((el) => el.dataset.prospect === last.current?.id);
      row?.focus({ preventScroll: true });
      last.current = undefined;
    }
  }, [selectedId, editor]);
  const feedback = (
    <div role="status" className="board-feedback">
      {error || !message.startsWith("Recruiting board loaded") ? message : ""}
      {error && (
        <button type="button" onClick={props.reload}>
          Reload board
        </button>
      )}
    </div>
  );
  const budget = (
    <button type="button" disabled={busy} onClick={props.initialize}>
      Set up recruiting budget
    </button>
  );
  return (
    <section
      ref={root}
      className="phone-list phone-class"
      aria-label="Recruiting board"
      aria-busy={busy}
    >
      {p && editor ? (
        <PhoneEditor
          p={p}
          b={b}
          deadline={props.deadline}
          busy={busy}
          act={props.act}
          editor={editor}
          back={() => setEditor(undefined)}
          feedback={busy || error ? feedback : null}
        />
      ) : p ? (
        <article className="phone-prospect">
          <div className="list-between">
            <button
              type="button"
              data-prospect-back
              disabled={busy}
              onClick={() => select(undefined)}
            >
              ‹ {tab}
            </button>
            <span>
              #{p.nationalRank} national · #{p.positionRank} {p.position}
            </span>
          </div>
          <div className="prospect-title">
            <div>
              <h2>{name(p)}</h2>
              <small>
                {p.position} · {height(p.heightInches)} · {p.weightPounds} lb ·{" "}
                {region(p.originRegion)}
              </small>
              <small>
                {p.classLabel} · {p.archetype}
              </small>
            </div>
            <div>
              <RatingBadge
                value={grade(p.overallEstimate)}
                label="Estimated overall"
              />
              <small>Est. OVR</small>
            </div>
          </div>
          <div className="prospect-stats">
            <div>
              <strong>#{p.standing}</strong>
              <small>{leadText(p)}</small>
            </div>
            <div>
              <strong>{p.commitmentStatus}</strong>
              <small>{owner(p, b) ?? "Status"}</small>
            </div>
            <div>
              <strong>
                {signed(p)
                  ? "Final"
                  : props.deadline <= b.week
                    ? "Closed"
                    : "W" + props.deadline}
              </strong>
              <small>Signing</small>
            </div>
          </div>
          <MarketValue p={p} />
          {props.query.desk === "recap" && !!p.change?.week && (
            <p>{recap(p, b)}</p>
          )}
          <div className="prospect-receipt">{feedback}</div>
          {!budgetReady && budget}
          <PhoneDecisions
            p={p}
            b={b}
            deadline={props.deadline}
            busy={busy}
            act={props.act}
            edit={setEditor}
            openSpots={props.openSpots}
          />
          <div className="rc-details">
            <h3>Scouting report</h3>
            <div className="rc-line">
              <span>{rating(p)} OVR</span>
              <span>{p.scoutingConfidence}% confidence</span>
            </div>
            {coverage && (
              <small>
                {coverage.currentCount} {p.position} on roster ·{" "}
                {coverage.seniorCount}{" "}
                {coverage.seniorCount === 1 ? "senior" : "seniors"}
              </small>
            )}
            <RecruitingReport
              b={b}
              p={p}
              busy={busy}
              act={props.act}
              closed={signed(p) || props.deadline <= b.week}
              phone
            />
          </div>
        </article>
      ) : (
        <>
          <div className="phone-week">
            <div>
              <strong>Week {b.week}</strong>
              <small>{props.openSpots ?? "—"} openings</small>
            </div>
            <div>
              <strong>
                {b.attentionRemaining}/{b.weeklyAttentionBudget}
              </strong>
              <small>Points left</small>
            </div>
            <div>
              <strong>{b.visitsRemaining}</strong>
              <small>Visits left</small>
            </div>
          </div>
          <div role="status" className="rc-reminder">
            {boardReminder(b)}
          </div>
          {needs.length > 0 && <small>Needs · {needs.join("  ·  ")}</small>}
          {budgetReady ? (
            <small>
              {b.seasonYear + 1} NIL · {money(b.availableCents ?? 0)} left ·{" "}
              {money(b.reservedCents ?? 0)} reserved
            </small>
          ) : (
            budget
          )}
          {budgetReady && props.canAdvance && (
            <button type="button" disabled={busy} onClick={props.advance}>
              Advance recruiting week ›
            </button>
          )}
          <nav className="list-tabs" aria-label="Recruiting lists">
            {(Object.keys(tabs) as Array<keyof typeof tabs>).map((key) => (
              <button
                key={key}
                type="button"
                disabled={busy}
                aria-pressed={desk === key}
                onClick={() => switchTab(key)}
              >
                {tabs[key]}
              </button>
            ))}
          </nav>
          {feedback}
          <div className="class-search">
            <input
              type="search"
              maxLength={100}
              aria-label="Search prospects"
              placeholder="Find a recruit"
              value={query}
              onChange={(e) => {
                setSearch(e.target.value);
              }}
            />
            <select
              disabled={busy}
              aria-label="Position"
              value={position}
              onChange={(e) => {
                filter({
                  ...q,
                  position: (e.target.value as Query["position"]) || undefined
                });
              }}
            >
              <option value="">Pos</option>
              {["PG", "SG", "SF", "PF", "C"].map((pos) => (
                <option key={pos}>{pos}</option>
              ))}
            </select>
            <select
              disabled={busy}
              aria-label="Recruit pool"
              value={pool}
              onChange={(e) => {
                filter({
                  ...q,
                  pool: (e.target.value as Query["pool"]) || undefined
                });
              }}
            >
              <option value="">All pools</option>
              {Object.entries(pools).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <small className="board-count">
            {total} {total === 1 ? "prospect" : "prospects"} ·{" "}
            {desk === "targets"
              ? "Tap a player to plan your next move"
              : desk === "board"
                ? "Tap a player to scout and recruit"
                : desk === "recap" && !props.canAdvance
                  ? "Advance the calendar for results"
                  : "You = school rank · Pts = spent"}
          </small>
          {props.offset > 0 && (
            <button disabled={busy} onClick={() => filter(q)}>
              Back to first results
            </button>
          )}
          <div className="list-columns recruit-line">
            {columns.map((k) => (
              <button
                type="button"
                key={k}
                disabled={busy}
                aria-pressed={q.sort === sorts[k]}
                onClick={() => filter(phoneSort(q, k))}
              >
                {k === "Rank" ? "National rank" : k === "School" ? "You" : k}
                {q.sort === sorts[k]
                  ? (k === "Rank" || k === "School") !== !!q.reverse
                    ? "↑"
                    : "↓"
                  : ""}
              </button>
            ))}
          </div>
          {prospects.map((r) => (
            <button
              disabled={busy}
              className="list-person recruit-line"
              data-prospect={r.playerId}
              key={r.playerId}
              type="button"
              onClick={() => {
                last.current = {
                  id: r.playerId,
                  scroll: root.current?.closest(".workboard")?.scrollTop ?? 0
                };
                select(r.playerId);
              }}
            >
              <span className="list-name">
                <span>{r.nationalRank}</span>
                <span>
                  <strong>{name(r)}</strong>
                  <small>
                    {r.position} ·{" "}
                    {tab === "Review"
                      ? recap(r, b)
                      : tab === "Visits"
                        ? visitStatus(r, b)
                        : tab === "Offers" && r.offer
                          ? money(r.offer.annualCents) +
                            (r.offer.guaranteedSeason
                              ? " guaranteed"
                              : " reserved")
                          : tab === "Commits" || tab === "Offers"
                            ? r.commitmentStatus
                            : tab === "Targets"
                              ? (targetReminder(r, b, props.openSpots) ??
                                priorities[r.priority] +
                                  " · " +
                                  (r.committedTo?.shortName ??
                                    "W" + r.signingWeek))
                              : money(r.marketCents) +
                                " · " +
                                pools[r.pool] +
                                (r.onBoard ? " · Target" : "")}
                  </small>
                </span>
              </span>
              <RatingBadge
                label="Estimated overall"
                value={grade(r.overallEstimate)}
              />
              <span aria-label={"Your school ranks " + r.standing}>
                #{r.standing}
              </span>
              <span>{r.attentionThisWeek}</span>
            </button>
          ))}
          {b.nextCursor && (
            <button type="button" disabled={busy} onClick={props.more}>
              Show more ({total - props.offset - prospects.length})
            </button>
          )}
          {!prospects.length && !busy && (
            <>
              <p>
                {query || pool || position
                  ? "No matches for these filters."
                  : tab === "Review"
                    ? "Advance a week to see what changed for your targets."
                    : tab === "Visits"
                      ? "Invite a target to campus to start your visit list."
                      : tab === "Offers"
                        ? "Review a target’s offer to see the cost and playing time before you send it."
                        : tab === "Commits"
                          ? "Your verbal commitments and signings will appear here."
                          : "Find players in the class to build your target list."}
              </p>
              <button
                type="button"
                onClick={() => {
                  switchTab(
                    query || pool || position
                      ? desk
                      : tab === "Visits" || tab === "Offers"
                        ? "targets"
                        : "board"
                  );
                }}
              >
                {query || pool || position
                  ? "Clear filters"
                  : tab === "Visits" || tab === "Offers"
                    ? "View targets"
                    : "Explore class"}
              </button>
            </>
          )}
        </>
      )}
    </section>
  );
}
