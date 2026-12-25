import { useState, type ReactNode } from "react";
import type {
  RecruitingBoardView as Board,
  RecruitingProspectView as Prospect,
  RecruitingTheme
} from "@cbb/contracts";
import { signed } from "./recruiting-week.js";
import {
  coachFor,
  courtRoles,
  CourtRolePicker,
  MarketValue,
  nilImpact,
  fullName,
  money,
  offerConflict,
  recruitingTerms,
  roles,
  themes,
  topics,
  type RecruitAction,
  type OfferDraft
} from "./recruiting-dossier.js";

export type Editor = "offer" | "pitch" | "visit";
type Context = {
  p: Prospect;
  b: Board;
  deadline: number;
  busy: boolean;
  act: (action: RecruitAction) => void;
};
type Choice = Editor | "scout" | "board" | "complete";

export function nextDecision(
  p: Prospect,
  b: Board,
  deadline: number,
  canOffer: boolean
): Choice | undefined {
  if (
    (b.phase !== undefined && b.phase !== "offseason") ||
    signed(p) ||
    b.week >= deadline
  )
    return;
  if (!p.onBoard) return "board";
  const scheduled = p.scheduledVisits[0];
  if (scheduled && scheduled.week <= b.week) return "complete";
  if (canOffer && deadline - b.week <= 2) return "offer";
  if (!p.scouted && b.attentionRemaining >= 5) return "scout";
  if (
    canOffer &&
    (p.standing <= 3 || p.pitch?.week === b.week || b.attentionRemaining < 5)
  )
    return "offer";
  if (b.attentionRemaining >= 5 && p.pitch?.week !== b.week) return "pitch";
  if (!scheduled && b.visitsRemaining && b.week + 1 < deadline) return "visit";
  if (canOffer) return "offer";
  return;
}

export function PhoneDecisions({
  p,
  b,
  busy,
  deadline,
  act,
  edit,
  compact = false,
  openSpots
}: Context & {
  compact?: boolean;
  edit: (key: Editor) => void;
  openSpots: number | undefined;
}) {
  const visit = p.scheduledVisits[0],
    offer = p.offer;
  const open =
    (b.phase === undefined || b.phase === "offseason") &&
    !signed(p) &&
    b.week < deadline;
  const ours = p.committedTo?.id === b.program.id;
  const offerReason =
    b.economyDigest === undefined
      ? "Set up a budget first"
      : openSpots === 0
        ? "No openings"
        : undefined;
  const next = nextDecision(p, b, deadline, !offer && !ours && !offerReason);
  const rows: Array<{
    id: Choice;
    title: string;
    hint: string;
    cost: string;
    reason?: string | undefined;
    run: () => void;
  }> = [];
  if (open && !p.onBoard)
    rows.push({
      id: "board",
      title: "Add to targets",
      hint: "Unlock scouting, pitches and visits.",
      cost: "",
      run: () => act({ kind: "board" })
    });
  if (open && p.onBoard) {
    if (visit && visit.week <= b.week)
      rows.push({
        id: "complete",
        title: "Complete visit",
        hint: "The campus visit is due this wave.",
        cost: "Due now",
        run: () => act({ kind: "complete", visitId: visit.visitId })
      });
    if (!p.scouted)
      rows.push({
        id: "scout",
        title: "Scout player",
        hint: "Reveal two more priorities and narrow the rating range.",
        cost: "5 pts",
        reason: b.attentionRemaining < 5 ? "Needs 5 pts" : undefined,
        run: () => act({ kind: "scout" })
      });
    rows.push({
      id: "pitch",
      title: "Pitch",
      hint:
        "Talk about " +
        (p.topPriorities[0] ?? "your program").toLowerCase() +
        (p.standing === 1 ? " to protect your lead." : " to close the gap."),
      cost: "5–30 pts",
      reason: b.attentionRemaining < 5 ? "Needs 5 pts" : undefined,
      run: () => edit("pitch")
    });
    if (!visit)
      rows.push({
        id: "visit",
        title: "Schedule visit",
        cost: "1 visit",
        hint: "Pick a focus and a wave before signing.",
        reason:
          deadline <= b.week + 1
            ? "No waves left"
            : !b.visitsRemaining
              ? "No visits left"
              : undefined,
        run: () => edit("visit")
      });
    if (!offer && !ours)
      rows.push({
        id: "offer",
        title: "Make offer",
        hint:
          deadline - b.week <= 2
            ? "Signing is close. Set your terms now."
            : "Set NIL, a role and playing time.",
        cost: "",
        reason: offerReason,
        run: () => edit("offer")
      });
  }
  if (compact) {
    if (!rows.length) return null;
    return (
      <fieldset className="rc-quick" aria-label="Quick actions" disabled={busy}>
        {rows.map((item) => (
          <button
            type="button"
            key={item.id}
            disabled={!!item.reason}
            onClick={item.run}
          >
            {item.title}
            {item.reason ? (
              <small>{item.reason}</small>
            ) : item.id === "scout" ? (
              " · 5 pts"
            ) : (
              item.id !== "complete" && " ›"
            )}
          </button>
        ))}
      </fieldset>
    );
  }
  const primary = rows.find((item) => item.id === next);
  return (
    <fieldset className="phone-decisions" disabled={busy}>
      {open && (
        <div className="decision-label">
          <strong>{primary ? "Next step" : "This wave"}</strong>
          <span>
            {b.attentionRemaining} pts · {b.visitsRemaining} visits left
          </span>
        </div>
      )}
      {primary ? (
        <button type="button" className="decision-main" onClick={primary.run}>
          <span>
            {primary.title}
            {primary.id !== "visit" && primary.cost && " · " + primary.cost}
            <small>{primary.hint}</small>
          </span>
          <span aria-hidden="true">→</span>
        </button>
      ) : (
        open && (
          <p>
            {p.pitch?.week === b.week ? "Pitch sent. " : ""}Advance to the next
            wave to see the next decision.
          </p>
        )
      )}
      {rows
        .filter((item) => item !== primary)
        .map((item) => (
          <button
            type="button"
            key={item.id}
            className="decision-row"
            disabled={!!item.reason}
            onClick={item.run}
          >
            <span>{item.title}</span>
            <span>
              {item.reason ?? item.cost}
              {!item.reason && <b aria-hidden="true">›</b>}
            </span>
          </button>
        ))}
      {visit && (
        <div className="decision-record">
          <span>
            Visit · Wave {visit.week + 1}
            <small>{visit.themes?.map((t) => topics[t]).join(", ")}</small>
          </span>
          <button
            type="button"
            onClick={() => act({ kind: "cancel", visitId: visit.visitId })}
          >
            Cancel visit
          </button>
        </div>
      )}
      {offer && (
        <div className="decision-record">
          <span>
            {money(offer.annualCents)}{" "}
            {offer.guaranteedSeason
              ? "guaranteed for " + offer.guaranteedSeason
              : offer.pending
                ? "reserved"
                : ours
                  ? "agreed"
                  : "prior offer"}
            <small>
              {roles[offer.role]}
              {offer.courtRole && " · " + courtRoles[offer.courtRole][0]} ·{" "}
              {offer.low}–{offer.high} min
            </small>
          </span>
          {offer.pending &&
            (!ours || offer.annualCents < p.minimumCents) &&
            open && (
              <button type="button" onClick={() => act({ kind: "withdraw" })}>
                Withdraw
              </button>
            )}
        </div>
      )}
    </fieldset>
  );
}

export function adjustNil(cents: number, dollars: number, available: number) {
  return Math.min(
    Math.max(0, Math.floor(available / 100) * 100),
    Math.max(0, cents + dollars * 100)
  );
}

function MinuteControl({
  label,
  value,
  min,
  max,
  set
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  set: (value: number) => void;
}) {
  return (
    <div className="decision-setting">
      <span>{label}</span>
      <div className="minute-adjust">
        <button
          type="button"
          aria-label={"Decrease " + label.toLowerCase()}
          disabled={value <= min}
          onClick={() => set(value - 1)}
        >
          −
        </button>
        <output aria-label={label}>{value}</output>
        <button
          type="button"
          aria-label={"Increase " + label.toLowerCase()}
          disabled={value >= max}
          onClick={() => set(value + 1)}
        >
          +
        </button>
      </div>
    </div>
  );
}

function PhoneOffer({ p, b, act }: Context) {
  const terms = recruitingTerms(p);
  const available = b.availableCents ?? 0;
  const floor = p.minimumCents;
  const limit = adjustNil(available, 0, available);
  const initial = adjustNil(terms.collectiveAnnual[0], 0, available);
  const [draft, update] = useState<OfferDraft>({
    role: terms.expectedRole,
    courtRole: terms.courtRole,
    cents: initial,
    low: terms.playingTimeLow,
    high: terms.playingTimeHigh
  });
  const { cents, low, high, role } = draft;
  const error = offerConflict(p, b, draft);
  const set = (change: Partial<OfferDraft>) =>
    update((prev) => ({ ...prev, ...change }));
  const scale = Math.min(limit, Math.max(p.marketCents * 1.5, cents));
  const step = p.marketCents >= 100_000_000 ? 10_000 : 1_000;
  return (
    <>
      <div className="nil-amount">
        <MarketValue p={p} />
        <output aria-live="polite" aria-label="Annual NIL">
          {money(cents)}
        </output>
        <span aria-live="polite">
          {b.seasonYear + 1} · {nilImpact(p, cents)}
        </span>
        <div className="nil-adjust">
          {[-10 * step, -step, step, 10 * step].map((by) => (
            <button
              type="button"
              key={by}
              disabled={by < 0 ? cents === 0 : cents === limit}
              aria-label={
                (by < 0 ? "Decrease" : "Increase") +
                " NIL by $" +
                Math.abs(by).toLocaleString("en-US")
              }
              onClick={() => set({ cents: adjustNil(cents, by, limit) })}
            >
              {by < 0 ? "−" : "+"}
              {Math.abs(by) / 1000}k
            </button>
          ))}
        </div>
        <input
          type="range"
          aria-label="Adjust annual NIL"
          aria-valuetext={money(cents)}
          min={0}
          max={scale}
          step={50000}
          disabled={!limit}
          value={cents}
          onChange={(e) => set({ cents: Number(e.target.value) })}
        />
        <div className="nil-left">
          <span>{money(available - cents)} left</span>
          {floor <= limit && cents !== floor && (
            <button
              type="button"
              aria-label={"Set minimum NIL of " + money(floor)}
              onClick={() => set({ cents: floor })}
            >
              Minimum
            </button>
          )}
          {cents !== initial && (
            <button type="button" onClick={() => set({ cents: initial })}>
              Reset
            </button>
          )}
        </div>
      </div>
      <label className="decision-setting">
        Lineup
        <select
          value={role}
          onChange={(e) => set({ role: e.target.value as OfferDraft["role"] })}
        >
          {Object.entries(roles).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <CourtRolePicker
        p={p}
        value={draft.courtRole}
        onChange={(courtRole) => set({ courtRole })}
      />
      <MinuteControl
        label="Minimum minutes"
        value={low}
        min={0}
        max={high}
        set={(low) => set({ low })}
      />
      <MinuteControl
        label="Maximum minutes"
        value={high}
        min={low}
        max={40}
        set={(high) => set({ high })}
      />
      <p role="status">
        {error ??
          "Sending reserves the money. It becomes guaranteed at signing."}
      </p>
      <button
        type="button"
        className="decision-submit"
        disabled={!!error}
        onClick={() => act({ kind: "offer", draft })}
      >
        Review offer <span aria-hidden="true">→</span>
      </button>
    </>
  );
}
export function PhoneEditor(
  props: Context & { editor: Editor; back: () => void; feedback: ReactNode }
) {
  const { p, b, busy, act, editor, back, feedback, deadline } = props;
  const best =
    themes.find((t) => topics[t] === p.topPriorities[0]) ?? "development";
  const [theme, setTheme] = useState<RecruitingTheme>(best);
  const [coach, setCoach] = useState(coachFor(best));
  const [points, setPoints] = useState(
    Math.min(10, Math.floor(b.attentionRemaining / 5) * 5)
  );
  const [week, setWeek] = useState(b.week + 1);
  return (
    <article className="phone-decision-editor">
      <button type="button" data-prospect-back disabled={busy} onClick={back}>
        ‹ {fullName(p)}
      </button>
      <h2>
        {editor === "offer"
          ? "One-year offer"
          : editor === "pitch"
            ? "Pitch"
            : "Campus visit"}
      </h2>
      {feedback}
      <fieldset disabled={busy}>
        {editor === "offer" ? (
          <PhoneOffer {...props} />
        ) : (
          <>
            <p>
              {p.firstName} values {p.topPriorities.join(", ").toLowerCase()}.
            </p>
            <label className="decision-setting">
              Focus
              <select
                value={theme}
                onChange={(e) => {
                  const t = e.target.value as RecruitingTheme;
                  setTheme(t);
                  setCoach(coachFor(t));
                }}
              >
                {themes.map((t) => (
                  <option key={t} value={t}>
                    {topics[t]}
                  </option>
                ))}
              </select>
            </label>
            {editor === "pitch" ? (
              <>
                <label className="decision-setting">
                  Coach
                  <select
                    value={coach}
                    onChange={(e) => setCoach(e.target.value as typeof coach)}
                  >
                    <option value="head-coach">Head coach</option>
                    <option value="assistant">Assistant</option>
                  </select>
                </label>
                <label className="decision-setting">
                  Attention
                  <select
                    value={points}
                    onChange={(e) => setPoints(Number(e.target.value))}
                  >
                    {[5, 10, 15, 20, 25, 30]
                      .filter((n) => n <= b.attentionRemaining)
                      .map((n) => (
                        <option key={n} value={n}>
                          {n} points
                        </option>
                      ))}
                  </select>
                </label>
                <p>
                  The{" "}
                  {coachFor(theme) === "assistant" ? "assistant" : "head coach"}{" "}
                  is strongest on {topics[theme].toLowerCase()}. Returns taper
                  after 10 points. Interest posts at the end of the wave.
                </p>
                <button
                  type="button"
                  className="decision-submit"
                  onClick={() => act({ kind: "pitch", points, theme, coach })}
                >
                  Send pitch · {points} pts <span aria-hidden="true">→</span>
                </button>
              </>
            ) : (
              <>
                <label className="decision-setting">
                  Visit wave
                  <select
                    value={week}
                    onChange={(e) => setWeek(Number(e.target.value))}
                  >
                    {Array.from(
                      { length: Math.max(0, deadline - b.week - 1) },
                      (_, i) => (
                        <option value={b.week + 1 + i} key={i}>
                          Wave {b.week + 2 + i}
                        </option>
                      )
                    )}
                  </select>
                </label>
                <p>
                  Return to Visits in Wave {week + 1} to complete the visit. You
                  have {b.visitsRemaining} slots left.
                </p>
                <button
                  type="button"
                  className="decision-submit"
                  onClick={() => act({ kind: "visit", week, theme })}
                >
                  Review visit <span aria-hidden="true">→</span>
                </button>
              </>
            )}
          </>
        )}
      </fieldset>
    </article>
  );
}
