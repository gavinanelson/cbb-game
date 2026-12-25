import {
  ActionSlots,
  hasActivity,
  priorities,
  shortMoney
} from "./recruiting-activity.js";
import { RecruitingRace, rivalRange } from "./recruiting-race.js";
import { CharacterAvatar } from "./identity-system.js";
import {
  boardReminder,
  OFFSEASON_RECRUITING_WAVES,
  recruitingLists as tabs,
  recruitingWaveState,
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
import { plannedFor, ReplacementPicker } from "./recruiting-plan.js";
import {
  Fragment,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState
} from "react";
import {
  money,
  MarketValue,
  recap,
  leadText,
  owner,
  RecruitingReport,
  RaceStandings,
  type RecruitAction,
  poolName as pools
} from "./recruiting-dossier.js";
import {
  RecruitingFilters,
  hasFilters,
  regionName
} from "./recruiting-filters.js";
import { RatingBadge } from "./data-grammar.js";

const grade = (n: number) => Math.round(n / 10);
const height = (inches: number) =>
  Math.floor(inches / 12) + "′" + (inches % 12) + "″";
const name = (p: Prospect) => p.firstName + " " + p.lastName;
const rating = (p: Prospect) =>
  grade(p.overallLow) + "–" + grade(p.overallHigh);
type Props = {
  initialProspectId?: string | undefined;
  onReturnToFinances?: (() => void) | undefined;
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
  classPlan?: ReactNode;
  openPlan?: () => void;
  initialize: () => void;
  reload: () => void;
  advance: () => void;
};
function ProspectSummary({
  r,
  b,
  desk,
  openSpots,
  closed
}: {
  r: Prospect;
  b: RecruitingBoardView;
  desk: keyof typeof tabs;
  openSpots: number | undefined;
  closed: boolean;
}) {
  const replacing = plannedFor(b, r.playerId);
  const reminder = targetReminder(r, b, openSpots);
  const rival =
    !closed && r.topSchools.find((s) => s.programId !== b.program.id);
  const stage =
    !closed &&
    !r.committedTo &&
    ["Top group", "Finalist"].includes(r.commitmentStatus)
      ? r.commitmentStatus
      : undefined;
  const result = r.committedTo
    ? r.commitmentStatus + " · " + owner(r, b)
    : closed
      ? "Closed"
      : undefined;
  const status =
    desk === "recap"
      ? recap(r, b)
      : desk === "visits"
        ? visitStatus(r, b)
        : desk === "offers" && r.offer
          ? money(r.offer.annualCents) +
            (r.offer.guaranteedSeason ? " guaranteed" : " reserved")
          : result;
  const priority = r.onBoard
    ? (desk === "board" ? "Target · " : "") + priorities[r.priority]
    : "Off board";
  const discovery = !r.onBoard && desk === "board" && !hasActivity(r);
  return (
    <>
      <span className="rc-portrait">
        <CharacterAvatar
          role="prospect"
          identityKey={r.playerId}
          size="row"
          name={name(r)}
        />
        <b>{r.position}</b>
        <span>#{r.nationalRank}</span>
      </span>
      <span className="rc-summary-copy">
        <span className="rc-player-line">
          <strong>{name(r)}</strong>
          <span>
            {discovery ? (
              <span
                className="rc-grade"
                aria-label={
                  r.stars + " stars, public grade " + r.publicGrade / 10
                }
              >
                {"★".repeat(r.stars)} {(r.publicGrade / 10).toFixed(1)}
              </span>
            ) : !closed ? (
              <b aria-label={r.attentionThisWeek + " pts this wave"}>
                {r.attentionThisWeek} pts
              </b>
            ) : null}
            <span className="rc-chevron" aria-hidden="true" />
          </span>
        </span>
        <span className="rc-facts">
          <span>
            {discovery ? r.position + " #" + r.positionRank : priority}
          </span>
          <span>
            Est. OVR{" "}
            <RatingBadge
              label="Estimated overall"
              value={grade(r.overallEstimate)}
            />
          </span>
          <span title={money(r.marketCents)}>
            Ask {shortMoney(r.marketCents)}
          </span>
        </span>
        {discovery ? (
          <span>
            {r.archetype} · {pools[r.pool]} · {regionName(r.originRegion)}
          </span>
        ) : null}
        <span className="rc-player-line rc-competition">
          <span>
            You{" "}
            <b>
              #{r.standing} · {r.interestScore.toLocaleString("en-US")}
            </b>
            {!!r.pendingInterest && <b> · +{r.pendingInterest} next wave</b>}
          </span>
          {stage && <b>{stage}</b>}
        </span>
        {rival && (
          <span>
            {rival.programName} · Est. {rivalRange(rival.score)}
          </span>
        )}
        {replacing && (
          <span>
            For {replacing.position} · {replacing.firstName}{" "}
            {replacing.lastName}
          </span>
        )}
        {status && <span>{status}</span>}
        {reminder && reminder !== status && reminder !== "Visit due" && (
          <b className="rc-due">{reminder}</b>
        )}
      </span>
    </>
  );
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
  const { desk = "board" } = q;
  const counts: Partial<Record<keyof typeof tabs, number | undefined>> = {
    board: b.totalProspectCount,
    targets: b.classPlan?.reduce((sum, row) => sum + row.targets, 0),
    offers: b.classPlan?.reduce((sum, row) => sum + row.offers, 0),
    commitments: b.classPlan?.reduce((sum, row) => sum + row.commitments, 0)
  };
  const tab = tabs[desk];
  const atRisk = b.outlook?.filter((p) => p.status === "uncertain").length ?? 0;
  const total = b.matchingCount ?? b.totalProspectCount;
  const { switchTab } = props;
  const [editor, setEditor] = useState<Editor>();
  const [profile, setProfile] = useState(
    () => !!p && p.playerId === props.initialProspectId
  );
  useLayoutEffect(
    () => setProfile(!!p && p.playerId === props.initialProspectId),
    [p?.playerId, props.initialProspectId]
  );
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
  const returnToFinances =
    selectedId && selectedId === props.initialProspectId
      ? props.onReturnToFinances
      : undefined;
  const inDetail = !!p && (profile || !!editor);
  const updatingList = !inDetail && busy;
  function rememberExpanded() {
    const row = root.current?.querySelector<HTMLButtonElement>(
      '[data-prospect][aria-expanded="true"]'
    );
    if (p && row) rememberRow(p.playerId, row);
  }
  useLayoutEffect(() => {
    const scroller = root.current?.closest(".workboard");
    if (!scroller) return;
    if (inDetail) {
      scroller.scrollTop = 0;
      root.current
        ?.querySelector<HTMLButtonElement>("[data-prospect-back]")
        ?.focus({ preventScroll: true });
    } else if (selectedId && !last.current && !updatingList) {
      const article = root.current
        ?.querySelector('[data-prospect][aria-expanded="true"]')
        ?.closest("article");
      const box = article?.getBoundingClientRect();
      const bounds = scroller.getBoundingClientRect();
      if (box && (box.top < bounds.top || box.bottom > bounds.bottom))
        scroller.scrollTop += box.top - bounds.top;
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
  }, [selectedId, inDetail, editor, updatingList]);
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
  const inOffseason = b.phase === undefined || b.phase === "offseason";
  const maxSigning = prospects.reduce(
    (highest, item) => Math.max(highest, item.signingWeek ?? 0),
    0
  );
  const waves = recruitingWaveState(
    b,
    maxSigning > 0 ? maxSigning : OFFSEASON_RECRUITING_WAVES
  );
  const signedCount = b.classPlan?.reduce(
    (sum, row) => sum + row.commitments,
    0
  );
  const budget = (
    <button type="button" disabled={busy} onClick={props.initialize}>
      Set up offseason budget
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
      ) : p && profile ? (
        <article className="phone-prospect">
          <div className="list-between">
            <button
              type="button"
              data-prospect-back
              disabled={busy}
              onClick={returnToFinances ?? (() => setProfile(false))}
            >
              ‹ {returnToFinances ? "Finances" : tab}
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
                  : !inOffseason || props.deadline <= b.week
                    ? "Closed"
                    : "Wave " + props.deadline}
              </strong>
              <small>Signing</small>
            </div>
          </div>
          <MarketValue p={p} />
          <RecruitingRace
            p={p}
            b={b}
            busy={busy}
            find={() => {
              last.current = undefined;
              props.findAlternatives();
            }}
          />
          {props.query.desk === "recap" && !!p.change?.week && (
            <p>{recap(p, b)}</p>
          )}
          <div className="prospect-receipt">{feedback}</div>
          {inOffseason && !budgetReady && !waves.complete && budget}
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
              closed={!inOffseason || signed(p) || props.deadline <= b.week}
              phone
            />
          </div>
        </article>
      ) : (
        <>
          {inOffseason ? (
            <div className="phone-week">
              <div>
                <strong>
                  {waves.complete
                    ? "Complete"
                    : `Wave ${waves.wave}/${waves.total}`}
                </strong>
                <small>{props.openSpots ?? "—"} openings</small>
              </div>
              <div>
                <strong>
                  {b.attentionRemaining}/{b.weeklyAttentionBudget}
                </strong>
                <small>Wave pts</small>
              </div>
              <div>
                <strong>{b.visitsRemaining}</strong>
                <small>Visits left</small>
              </div>
            </div>
          ) : (
            <div className="phone-week">
              <div>
                <strong>Offseason only</strong>
                <small>Closed during season</small>
              </div>
              <div>
                <strong>{signedCount ?? 0}</strong>
                <small>{b.seasonYear + 1} commits</small>
              </div>
              <div>
                <strong>{props.openSpots ?? "—"}</strong>
                <small>Openings</small>
              </div>
            </div>
          )}
          <div role="status" className="rc-reminder">
            {!inOffseason
              ? `Recruiting runs in ${OFFSEASON_RECRUITING_WAVES} offseason waves after the tournament. Review your ${b.seasonYear + 1} class plan and commits here during the season.`
              : boardReminder(b)}
          </div>
          {!props.classPlan && (needs.length > 0 || atRisk > 0) && (
            <small>
              {needs.length ? "Needs · " + needs.join("  ·  ") : ""}
              {atRisk > 0 && (needs.length ? " · " : "") + atRisk + " at risk"}
            </small>
          )}
          {inOffseason ? (
            budgetReady ? (
              <small>
                {b.seasonYear + 1} NIL · {money(b.availableCents ?? 0)} left ·{" "}
                {money(b.reservedCents ?? 0)} reserved
              </small>
            ) : (
              !waves.complete && budget
            )
          ) : null}
          {inOffseason &&
            budgetReady &&
            props.canAdvance &&
            !waves.complete && (
              <button type="button" disabled={busy} onClick={props.advance}>
                {waves.isFinalWave
                  ? "Finish offseason recruiting ›"
                  : `Advance to Wave ${waves.wave + 1} ›`}
              </button>
            )}
          <nav
            className={"list-tabs" + (b.outlook?.length ? " rc-with-plan" : "")}
            aria-label="Recruiting lists"
          >
            {(Object.keys(tabs) as Array<keyof typeof tabs>).map((key) => (
              <Fragment key={key}>
                <button
                  type="button"
                  disabled={busy}
                  aria-pressed={!props.classPlan && desk === key}
                  onClick={() => switchTab(key)}
                >
                  {tabs[key]}
                  {counts[key] !== undefined &&
                    " " + counts[key].toLocaleString("en-US")}
                </button>
                {key === "targets" && !!b.outlook?.length && (
                  <button
                    type="button"
                    disabled={busy}
                    aria-pressed={!!props.classPlan}
                    onClick={props.openPlan}
                  >
                    Class Plan
                  </button>
                )}
              </Fragment>
            ))}
          </nav>
          {(!p || !!props.classPlan) && feedback}
          {props.classPlan ?? (
            <>
              <details className="rc-filter-disclosure">
                <summary>
                  Search, filter &amp; sort
                  {hasFilters(q) || query ? " · active" : ""}
                </summary>
                <RecruitingFilters
                  phone
                  query={q}
                  search={query}
                  setSearch={setSearch}
                  filter={filter}
                  busy={busy}
                  budgetReady={budgetReady}
                />
              </details>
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
                  !inOffseason ||
                  signed(r) ||
                  (r.signingWeek !== undefined && b.week >= r.signingWeek);
                const expanded = selectedId === r.playerId;
                const panelId = "race-" + r.playerId;
                return (
                  <article key={r.playerId} className="rc-player">
                    <button
                      type="button"
                      className="rc-player-open"
                      disabled={busy}
                      data-prospect={r.playerId}
                      data-prospect-back={expanded ? "" : undefined}
                      aria-expanded={expanded}
                      aria-controls={expanded ? panelId : undefined}
                      onClick={() => select(expanded ? undefined : r.playerId)}
                    >
                      <ProspectSummary
                        {...{ r, b, desk, closed }}
                        openSpots={props.openSpots}
                      />
                    </button>
                    {desk === "board" && !r.onBoard && !closed && !expanded && (
                      <button
                        type="button"
                        className="rc-add"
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
                    {expanded && (
                      <div className="rc-expanded" id={panelId}>
                        <ActionSlots p={r} board={b} />
                        <div className="rc-player-line">
                          <span>
                            {r.position} #{r.positionRank} · {pools[r.pool]} ·{" "}
                            {r.archetype}
                          </span>
                          <span className="rc-grade">
                            {"★".repeat(r.stars)}{" "}
                            {(r.publicGrade / 10).toFixed(1)}
                          </span>
                        </div>
                        <div className="rc-player-line">
                          <span>NIL ask {money(r.marketCents)}</span>
                          <span>
                            {closed ? "Closed" : "Signs W" + props.deadline}
                          </span>
                        </div>
                        <RaceStandings p={r} b={b} closed={closed} />
                        <ReplacementPicker
                          p={r}
                          b={b}
                          busy={busy}
                          save={(playerId) => {
                            rememberExpanded();
                            act({ kind: "replace", playerId });
                          }}
                        />
                        {feedback}
                        {!closed && !budgetReady && budget}
                        <PhoneDecisions
                          compact
                          p={r}
                          b={b}
                          deadline={props.deadline}
                          busy={busy}
                          openSpots={props.openSpots}
                          act={(action) => {
                            rememberExpanded();
                            act(action);
                          }}
                          edit={(key) => {
                            rememberExpanded();
                            setEditor(key);
                          }}
                        />
                        <button
                          className="rc-profile-link"
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            rememberExpanded();
                            setProfile(true);
                          }}
                        >
                          Full profile <span aria-hidden="true">›</span>
                        </button>
                      </div>
                    )}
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
                          tab === "Visits" || tab === "Offers"
                            ? "targets"
                            : "board"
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
        </>
      )}
    </section>
  );
}
