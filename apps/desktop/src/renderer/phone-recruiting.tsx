import { RecruitingRace } from "./recruiting-race.js";
import { CharacterAvatar } from "./identity-system.js";
import {
  boardReminder,
  recruitingLists as tabs,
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
import {
  RecruitingFilters,
  hasFilters,
  regionName
} from "./recruiting-filters.js";
import { RatingBadge } from "./data-grammar.js";

const priorities = {
  "must-have": "Must have",
  priority: "Priority",
  backup: "Backup",
  watch: "Watch"
};

const grade = (n: number) => Math.round(n / 10);
const height = (inches: number) =>
  Math.floor(inches / 12) + "′" + (inches % 12) + "″";
const name = (p: Prospect) => p.firstName + " " + p.lastName;
const rating = (p: Prospect) =>
  grade(p.overallLow) + "–" + grade(p.overallHigh);
type Props = {
  findAlternatives: () => void;
  deadline: number;
  act: (action: RecruitAction) => void;
  query: Query;
  switchTab: (next: keyof typeof tabs) => void;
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
  addTarget: (p: Prospect, focus: string) => void;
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
  const { desk = "board" } = q;
  const counts: Partial<Record<keyof typeof tabs, number | undefined>> = {
    board: b.totalProspectCount,
    targets: b.classPlan?.reduce((sum, row) => sum + row.targets, 0),
    offers: b.classPlan?.reduce((sum, row) => sum + row.offers, 0),
    commitments: b.classPlan?.reduce((sum, row) => sum + row.commitments, 0)
  };
  const tab = tabs[desk];
  const total = b.matchingCount ?? b.totalProspectCount;
  const { switchTab } = props;
  const [editor, setEditor] = useState<Editor>();
  const root = useRef<HTMLElement>(null);
  useLayoutEffect(() => setEditor(undefined), [p?.playerId, b.revision]);

  const last = useRef<{ id: string; scroll: number; top: number } | undefined>(
    undefined
  );
  function rememberRow(id: string, row: Element) {
    last.current = {
      id,
      scroll: root.current?.closest(".workboard")?.scrollTop ?? 0,
      top: row.getBoundingClientRect().top
    };
  }
  function target(player: Prospect) {
    // A player disappears from Open, off board when added. Keep their
    // replacement in view, even if the coach was several pages down.
    const index = prospects.findIndex((r) => r.playerId === player.playerId);
    const focus =
      q.race === "untargeted" && index >= 0
        ? (prospects[index + 1] ?? prospects[index - 1] ?? player).playerId
        : player.playerId;
    if (last.current) last.current.id = focus;
    props.addTarget(player, focus);
  }
  function act(action: RecruitAction) {
    if (action.kind === "board" && p) target(p);
    else props.act(action);
  }
  const selectedId = p?.playerId;
  const updatingList = !selectedId && busy;
  useLayoutEffect(() => {
    const scroller = root.current?.closest(".workboard");
    if (!scroller) return;
    if (selectedId) {
      scroller.scrollTop = 0;
      root.current
        ?.querySelector<HTMLButtonElement>("[data-prospect-back]")
        ?.focus({ preventScroll: true });
    } else if (!updatingList && last.current) {
      scroller.scrollTop = last.current.scroll;
      const row = Array.from(
        root.current?.querySelectorAll<HTMLButtonElement>("[data-prospect]") ??
          []
      ).find((el) => el.dataset.prospect === last.current?.id);
      if (row) {
        // A saved action can reload just the page containing this prospect.
        scroller.scrollTop +=
          row.getBoundingClientRect().top - last.current.top;
        row.focus({ preventScroll: true });
      }
      last.current = undefined;
    }
  }, [selectedId, editor, updatingList]);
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
          act={act}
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
            <CharacterAvatar
              role="prospect"
              identityKey={p.playerId}
              size="card"
              name={name(p)}
              baseline={false}
            />
            <div>
              <h2>{name(p)}</h2>
              <small>
                {p.position} · {height(p.heightInches)} · {p.weightPounds} lb ·{" "}
                {regionName(p.originRegion)}
              </small>
              <small>
                {p.classLabel} · {p.archetype}
              </small>
              <small>
                {"★".repeat(p.stars)} · Public grade{" "}
                {(p.publicGrade / 10).toFixed(1)}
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
          <RecruitingRace
            p={p}
            b={b}
            busy={busy}
            find={props.findAlternatives}
          />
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
            act={act}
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
              act={act}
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
                {counts[key] !== undefined &&
                  " " + counts[key].toLocaleString("en-US")}
              </button>
            ))}
          </nav>
          {feedback}
          <RecruitingFilters
            phone
            query={q}
            search={query}
            setSearch={setSearch}
            filter={filter}
            busy={busy}
            budgetReady={budgetReady}
          />
          <div className="rc-result-line">
            <small aria-live="polite">
              {total.toLocaleString("en-US")}{" "}
              {total === 1 ? "prospect" : "prospects"}
            </small>
            {desk === "board" && !q.race && (
              <button
                type="button"
                disabled={busy}
                onClick={() => filter({ ...q, race: "recommended" })}
              >
                Recommended
              </button>
            )}
            {hasFilters(q) && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setSearch("");
                  filter({ desk, sort: q.sort, reverse: q.reverse });
                }}
              >
                Clear filters
              </button>
            )}
            {props.offset > 0 && (
              <button disabled={busy} onClick={() => filter(q)}>
                First page
              </button>
            )}
          </div>
          {prospects.map((r) => {
            const closed =
              signed(r) ||
              (r.signingWeek !== undefined && b.week >= r.signingWeek);
            const rival = r.topSchools.find(
              (s) => s.programId !== b.program.id
            );
            const stage =
              !closed &&
              !r.committedTo &&
              ["Top group", "Finalist"].includes(r.commitmentStatus)
                ? r.commitmentStatus
                : undefined;
            const status =
              desk === "recap"
                ? recap(r, b)
                : desk === "visits"
                  ? visitStatus(r, b)
                  : desk === "offers" && r.offer
                    ? money(r.offer.annualCents) +
                      (r.offer.guaranteedSeason ? " guaranteed" : " reserved")
                    : r.committedTo
                      ? r.commitmentStatus + " · " + owner(r, b)
                      : closed
                        ? "Closed"
                        : desk === "targets"
                          ? (targetReminder(r, b, props.openSpots) ??
                            priorities[r.priority] +
                              (r.signingWeek === undefined
                                ? ""
                                : " · W" + r.signingWeek))
                          : r.onBoard
                            ? "Target"
                            : "";
            return (
              <article key={r.playerId} className="rc-player">
                <button
                  type="button"
                  className="rc-player-open"
                  disabled={busy}
                  data-prospect={r.playerId}
                  onClick={(e) => {
                    rememberRow(r.playerId, e.currentTarget);
                    select(r.playerId);
                  }}
                >
                  <CharacterAvatar
                    role="prospect"
                    identityKey={r.playerId}
                    size="row"
                    name={name(r)}
                    baseline={false}
                  />
                  <span className="rc-player-line">
                    <strong>
                      <span>#{r.nationalRank}</span> {name(r)}
                    </strong>
                    <span
                      className="rc-grade"
                      aria-label={
                        r.stars + " stars, public grade " + r.publicGrade / 10
                      }
                    >
                      {"★".repeat(r.stars)} {(r.publicGrade / 10).toFixed(1)}
                    </span>
                  </span>
                  <small>
                    {r.position} #{r.positionRank} · {height(r.heightInches)} ·{" "}
                    {pools[r.pool]} · {regionName(r.originRegion)}
                  </small>
                  <span className="rc-player-line">
                    <span>{r.archetype}</span>
                    <span>
                      Est. OVR{" "}
                      <RatingBadge
                        label="Estimated overall"
                        value={grade(r.overallEstimate)}
                      />
                    </span>
                  </span>
                  {(status || stage || r.attentionThisWeek > 0) && (
                    <small>
                      {[stage, status].filter(Boolean).join(" · ")}
                      {r.attentionThisWeek
                        ? (status || stage ? " · " : "") +
                          r.attentionThisWeek +
                          " pts spent"
                        : ""}
                    </small>
                  )}
                </button>
                <div className="rc-player-line rc-player-race">
                  <div>
                    <span>
                      NIL ask <b>{money(r.marketCents)}</b>
                    </span>
                    <span>
                      You <b>#{r.standing}</b> · {leadText(r)}
                      {rival && !closed && <> vs {rival.programName}</>}
                    </span>
                  </div>
                  {desk === "board" && !r.onBoard && !closed && (
                    <button
                      type="button"
                      aria-label={"Add " + name(r) + " to targets"}
                      disabled={busy}
                      onClick={(e) => {
                        const row = e.currentTarget
                          .closest("article")
                          ?.querySelector("[data-prospect]");
                        if (row) rememberRow(r.playerId, row);
                        target(r);
                      }}
                    >
                      + Target
                    </button>
                  )}
                </div>
              </article>
            );
          })}
          {b.nextCursor && (
            <button type="button" disabled={busy} onClick={props.more}>
              Show more ({total - props.offset - prospects.length})
            </button>
          )}
          {!prospects.length && !busy && (
            <>
              <p>
                {hasFilters(q)
                  ? "No matches for these filters."
                  : tab === "Review"
                    ? "Advance a week to see what changed for your targets."
                    : tab === "Visits"
                      ? "Invite a target to campus to start your visit list."
                      : tab === "Offers"
                        ? "Review a target’s offer to see the cost and playing time before you send it."
                        : tab === "Commits"
                          ? "Your verbal commitments and signings will appear here."
                          : desk === "board"
                            ? "No players in this class yet."
                            : "Find players in the class to build your target list."}
              </p>
              {!hasFilters(q) && desk !== "board" && (
                <button
                  type="button"
                  onClick={() =>
                    switchTab(
                      tab === "Visits" || tab === "Offers" ? "targets" : "board"
                    )
                  }
                >
                  {tab === "Visits" || tab === "Offers"
                    ? "View targets"
                    : "Explore class"}
                </button>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
