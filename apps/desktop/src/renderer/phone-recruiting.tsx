import type {
  RecruitingBoardView,
  RecruitingProspectView as Prospect
} from "@cbb/contracts";
import { useLayoutEffect, useRef, useState } from "react";
import { ProgramMark } from "./program-mark.js";
import { RatingBadge } from "./data-grammar.js";

const pools = {
  "high-school": "High school",
  "transfer-portal": "Transfer",
  "junior-college": "JUCO",
  international: "International"
};
const tabs = ["Targets", "Class", "Visits", "Offers", "Commits"] as const;
type Tab = (typeof tabs)[number];
const priorities = {
  "must-have": "Must have",
  priority: "Priority",
  backup: "Backup",
  watch: "Watch"
};
const columns = ["Rank", "OVR", "School", "Pts"] as const;
type Sort = (typeof columns)[number];
const grade = (n: number) => Math.round(n / 10);
const height = (inches: number) =>
  Math.floor(inches / 12) + "′" + (inches % 12) + "″";
const name = (p: Prospect) => p.firstName + " " + p.lastName;
const rating = (p: Prospect) =>
  grade(p.overallLow) + "–" + grade(p.overallHigh);
export function phoneProspects(
  prospects: Prospect[],
  tab: Tab,
  query: string,
  position: string,
  pool: string,
  sort: Sort,
  asc: boolean,
  programId?: string
) {
  const needle = query.trim().toLowerCase();
  const value = (p: Prospect) =>
    ({
      Rank: p.nationalRank,
      OVR: p.overallEstimate,
      School: p.standing,
      Pts: p.attentionThisWeek
    })[sort];
  return prospects
    .filter((p) => {
      if (tab === "Offers" && !p.hasOffer) return false;
      if (tab === "Commits" && programId && p.committedProgramId !== programId)
        return false;
      if (tab === "Targets" && !p.onBoard) return false;
      if (
        tab === "Visits" &&
        !p.scheduledVisits.length &&
        !p.completedVisits.length
      )
        return false;
      if (
        tab === "Commits" &&
        !["Soft verbal", "Firm verbal", "Signed", "Enrolled"].includes(
          p.commitmentStatus
        )
      )
        return false;
      return (
        (!position || p.position === position) &&
        (!pool || p.pool === pool) &&
        (!needle ||
          [name(p), p.archetype, p.originRegion, p.nationalRank]
            .join(" ")
            .toLowerCase()
            .includes(needle))
      );
    })
    .sort(
      (a, b) =>
        (asc ? 1 : -1) * (value(a) - value(b)) ||
        a.nationalRank - b.nationalRank
    );
}
type Action = (trigger: HTMLButtonElement) => void;
type Props = {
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
  add: () => void;
  remove: Action;
  scout: () => void;
  allocate: () => void;
  prioritize: (priority: Prospect["priority"]) => void;
  visit: Action;
  offer: Action;
  advance: Action;
};
const batch = 40;
function region(label: string) {
  return label
    .split("-")
    .map((word) => word.slice(0, 1).toUpperCase() + word.slice(1))
    .join(" ");
}
function actionNote(message: string) {
  if (message === "Allocating five attention saved.") return "5 points spent";
  if (message === "Scouting prospect saved.") return "Scouting report updated";
  if (message.endsWith("saved.")) return "Saved";
  if (message.startsWith("Recruiting budget prepared")) return "Budget ready";
  return "";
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
  const [tab, setTab] = useState<Tab>("Targets");
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState("");
  const [pool, setPool] = useState("");
  const [limit, setLimit] = useState(batch);
  const [order, setOrder] = useState<{ key: Sort; asc: boolean }>({
    key: "Rank",
    asc: true
  });
  const root = useRef<HTMLElement>(null);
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
  }, [selectedId]);
  const loading = prospects.length < b.totalProspectCount;
  const list = phoneProspects(
    prospects,
    tab,
    query,
    position,
    pool,
    order.key,
    order.asc,
    b.program.id
  );
  const feedback = (
    <div role="status" className="board-feedback">
      {busy || error ? message : actionNote(message)}
      {error && (
        <button type="button" onClick={props.reload}>
          Reload board
        </button>
      )}
    </div>
  );
  const upcoming =
    p?.scheduledVisits.find((v) => v.week <= b.week) ?? p?.scheduledVisits[0];
  const budget = (
    <button type="button" disabled={busy} onClick={props.initialize}>
      Set up recruiting budget
    </button>
  );
  const reset = () => {
    setPosition("");
    setPool("");
    setQuery("");
    setLimit(batch);
  };
  return (
    <section
      ref={root}
      className="phone-list phone-class"
      aria-label="Recruiting board"
      aria-busy={busy}
    >
      {p ? (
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
              <strong>{rating(p)}</strong>
              <small>OVR range</small>
            </div>
            <div>
              <strong>{p.scoutingConfidence}%</strong>
              <small>Confidence</small>
            </div>
            <div>
              <strong>#{p.standing}</strong>
              <small>Your school</small>
            </div>
          </div>
          {coverage && (
            <p>
              {coverage.currentCount} {p.position} on roster ·{" "}
              {coverage.seniorCount}{" "}
              {coverage.seniorCount === 1 ? "senior" : "seniors"}
            </p>
          )}
          <div className="prospect-receipt">{feedback}</div>
          {!p.onBoard && p.hasOffer && <p>Offer sent · {p.commitmentStatus}</p>}
          {!p.onBoard ? (
            <>
              <button
                type="button"
                className="list-primary"
                disabled={busy}
                onClick={props.add}
              >
                Add to targets
              </button>
              <p>
                Target this player to scout, spend attention or plan a visit.
              </p>
            </>
          ) : (
            <>
              <div className="list-between">
                <h3>Week {b.week}</h3>
                <label>
                  Priority{" "}
                  <select
                    aria-label="Target priority"
                    value={p.priority}
                    disabled={busy}
                    onChange={(e) =>
                      props.prioritize(e.target.value as Prospect["priority"])
                    }
                  >
                    {Object.entries(priorities).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="list-between">
                <span>
                  {p.attentionThisWeek} points spent · {b.attentionRemaining}{" "}
                  left
                </span>
                {b.attentionRemaining >= 5 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={props.allocate}
                  >
                    Spend 5 pts
                  </button>
                )}
              </div>
              <div className="list-between">
                <span>
                  {p.stars}★ · {pools[p.pool]}
                </span>
                <button type="button" disabled={busy} onClick={props.scout}>
                  Scout player
                </button>
              </div>
              <div className="list-between">
                <span>
                  {upcoming
                    ? "Visit · Week " + upcoming.week
                    : b.visitsRemaining + " visits left"}
                </span>
                {upcoming && upcoming.week > b.week ? (
                  <span>Scheduled</span>
                ) : (
                  (upcoming || b.visitsRemaining > 0) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={(e) => props.visit(e.currentTarget)}
                    >
                      {upcoming ? "Complete visit" : "Invite to campus"}
                    </button>
                  )
                )}
              </div>
              {p.completedVisits.map((v) => (
                <small key={v.visitId}>Visited in week {v.week}</small>
              ))}
              <div className="list-between">
                <span>
                  {p.commitmentStatus}
                  {p.committedProgramId
                    ? p.committedProgramId === b.program.id
                      ? " · Your team"
                      : " · Another school"
                    : ""}
                </span>
                {p.hasOffer ? (
                  <strong>Offer sent</strong>
                ) : p.committedProgramId ? null : budgetReady ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={(e) => props.offer(e.currentTarget)}
                  >
                    Review offer
                  </button>
                ) : (
                  budget
                )}
              </div>
            </>
          )}
          <div className="list-between">
            <h3>Top schools</h3>
            <small>Interest score</small>
          </div>
          {p.topSchools.map((s, i) => (
            <div className="school-race" key={s.programId}>
              <span>{i + 1}</span>
              <ProgramMark
                decorative
                displayName={s.programName}
                programId={s.programId}
              />
              <span>
                {s.programName}
                {s.programId === b.program.id ? " · You" : ""}
              </span>
              <span>{s.score}</span>
            </div>
          ))}
          <h3>What matters to {p.firstName}</h3>
          <p>{p.topPriorities.join(" · ")}</p>
          {p.onBoard && (
            <button
              type="button"
              disabled={busy}
              onClick={(e) => props.remove(e.currentTarget)}
            >
              Remove from targets
            </button>
          )}
        </article>
      ) : (
        <>
          <div className="list-between class-week">
            <strong>Week {b.week}</strong>
            <span>
              {b.attentionRemaining} attention pts · {b.visitsRemaining} visits
              left
            </span>
          </div>
          {needs.length > 0 && <small>Seniors at {needs.join(", ")}</small>}
          {!budgetReady ? (
            budget
          ) : b.phase === "offseason" ? (
            <button
              type="button"
              disabled={busy}
              onClick={(e) => props.advance(e.currentTarget)}
            >
              Advance recruiting week
            </button>
          ) : null}
          {feedback}
          <nav className="list-tabs" aria-label="Recruiting lists">
            {tabs.map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={tab === t}
                onClick={() => {
                  setTab(t);
                  reset();
                }}
              >
                {t}
              </button>
            ))}
          </nav>
          <div className="class-search">
            <input
              type="search"
              aria-label="Search prospects"
              placeholder="Find a recruit"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(batch);
              }}
            />
            <select
              aria-label="Position"
              value={position}
              onChange={(e) => {
                setPosition(e.target.value);
                setLimit(batch);
              }}
            >
              <option value="">Pos</option>
              {["PG", "SG", "SF", "PF", "C"].map((pos) => (
                <option key={pos}>{pos}</option>
              ))}
            </select>
            <select
              aria-label="Recruit pool"
              value={pool}
              onChange={(e) => {
                setPool(e.target.value);
                setLimit(batch);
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
            {list.length}{" "}
            {list.length === 1
              ? tab === "Class"
                ? "prospect"
                : tab.toLowerCase().slice(0, -1)
              : tab === "Class"
                ? "prospects"
                : tab.toLowerCase()}
            {loading
              ? " · Loaded " + prospects.length + " of " + b.totalProspectCount
              : " · Your rank among schools"}
          </small>
          <div className="list-columns recruit-line">
            {columns.map((k) => (
              <button
                type="button"
                key={k}
                aria-pressed={order.key === k}
                onClick={() =>
                  setOrder({
                    key: k,
                    asc:
                      k === order.key
                        ? !order.asc
                        : k === "Rank" || k === "School"
                  })
                }
              >
                {k === "Rank" ? "National rank" : k === "School" ? "You" : k}
                {k === order.key ? (order.asc ? "↑" : "↓") : ""}
              </button>
            ))}
          </div>
          {list.slice(0, limit).map((r) => (
            <button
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
                    {tab === "Visits"
                      ? r.scheduledVisits.length
                        ? "Week " + r.scheduledVisits[0]?.week
                        : "Visited"
                      : tab === "Commits" || tab === "Offers"
                        ? r.commitmentStatus
                        : tab === "Targets"
                          ? priorities[r.priority] + " · " + r.stars + "★"
                          : pools[r.pool] + (r.onBoard ? " · Target" : "")}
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
          {list.length > limit && (
            <button type="button" onClick={() => setLimit(limit + batch)}>
              Show more ({list.length - limit})
            </button>
          )}
          {!list.length && !loading && (
            <>
              <p>
                {query || pool || position
                  ? "No matches for these filters."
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
                  if (!query && !pool && !position)
                    setTab(
                      tab === "Visits" || tab === "Offers" ? "Targets" : "Class"
                    );
                  reset();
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
