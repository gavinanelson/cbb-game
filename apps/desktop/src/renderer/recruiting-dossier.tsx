import { ReplacementPicker } from "./recruiting-plan.js";
import { RecruitingRace, rivalRange } from "./recruiting-race.js";
import { useLayoutEffect, useRef, useState } from "react";
import {
  type RecruitingBoardView as Board,
  type RecruitingProspectView as Prospect,
  type RecruitingOfferRequest,
  type RecruitingTheme,
  recruitingInterestDimensionSchema
} from "@cbb/contracts";
import { signed } from "./recruiting-week.js";
import { PlayerIdentity } from "./identity-system.js";
import { ProgramMark } from "./program-mark.js";

export const topics: Record<RecruitingTheme, string> = {
  compensation: "Compensation",
  "playing-time": "Playing time",
  "starting-opportunity": "Starting path",
  "offensive-role": "Offensive role",
  winning: "Winning",
  "coach-relationship": "Coach relationship",
  development: "Development",
  prestige: "Prestige",
  "system-fit": "System fit",
  location: "Location",
  exposure: "Exposure",
  stability: "Stability",
  academics: "Academics",
  teammates: "Teammates"
};
export const themes = recruitingInterestDimensionSchema.options;
type Role = NonNullable<RecruitingOfferRequest["offer"]>["expectedRole"];
export const roles: Record<Role, string> = {
  reserve: "Reserve",
  rotation: "Rotation",
  "sixth-player": "Sixth player",
  starter: "Starter",
  "featured-starter": "Featured starter"
};
type CourtRole = NonNullable<NonNullable<Prospect["offer"]>["courtRole"]>;
export const courtRoles: Record<CourtRole, [string, string]> = {
  "lead-guard": ["Lead guard", "Run pick-and-rolls and set up teammates."],
  "corner-shooter": [
    "Corner shooter",
    "Space the floor for catch-and-shoot threes."
  ],
  "shot-creator": [
    "Shot creator",
    "Take more touches, isolations and pull-ups."
  ],
  slasher: ["Slasher", "Drive to the rim and attack in transition."],
  "wing-stopper": [
    "Wing stopper",
    "Pressure the ball and run the break with fewer touches."
  ],
  "stretch-big": ["Stretch big", "Set screens and step out for threes."],
  "roll-man": [
    "Roll man",
    "Screen for the ball handler and finish at the rim."
  ],
  "paint-anchor": ["Paint anchor", "Work the post and crash the glass."]
};
export type OfferDraft = {
  courtRole: CourtRole;
  role: Role;
  low: number;
  high: number;
  cents: number;
};
type Coach = NonNullable<Prospect["pitch"]>["coach"];
export type RecruitAction =
  | { kind: "board" | "remove" | "scout" | "withdraw" }
  | { kind: "replace"; playerId: string }
  | { kind: "priority"; priority: Prospect["priority"] }
  | { kind: "offer"; draft: OfferDraft }
  | { kind: "pitch"; theme: RecruitingTheme; coach: Coach; points: number }
  | { kind: "visit"; theme: RecruitingTheme; week: number }
  | { kind: "complete" | "cancel"; visitId: string };

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0
});
export const money = (cents: number) => usd.format(cents / 100);
export const fullName = (p: Prospect) => p.firstName + " " + p.lastName;
export const poolName = {
  "high-school": "High school",
  "junior-college": "JUCO",
  "transfer-portal": "Transfer",
  international: "International"
};
export const owner = (p: Prospect, b: Board) =>
  p.committedTo?.id === b.program.id ? "Your team" : p.committedTo?.shortName;
export function leadText(p: Prospect) {
  const rival = p.topSchools[p.standing === 1 ? 1 : 0];
  if (!rival) return "No rival listed";
  return (
    (p.standing === 1 ? "Leading" : "Chasing") + " · " + rivalRange(rival.score)
  );
}
export function recap(p: Prospect, b: Board) {
  const change = p.change;
  if (!change || !change.week) return "No wave result yet";
  const movement = change.previousStanding - change.standing;
  const diff = change.score - change.previousScore;
  const changed =
    change.before !== change.after ||
    change.previouslyOurs !== (owner(p, b) === "Your team");
  const result = changed
    ? [change.after, owner(p, b)].filter(Boolean).join(" · ")
    : movement === 0
      ? "Held #" + change.standing
      : (movement > 0 ? "Up " : "Down ") +
        Math.abs(movement) +
        " to #" +
        change.standing;
  return result + " · " + (diff > 0 ? "+" : "") + diff + " pts";
}
export function advice(p: Prospect, b: Board, deadline: number) {
  if (signed(p))
    return owner(p, b) === "Your team"
      ? "Joining next season."
      : "Signed elsewhere. Look for another target.";
  if (b.phase !== undefined && b.phase !== "offseason")
    return "Recruiting reopens in the offseason after the tournament.";
  if (b.week >= deadline) return "Signing window closed.";
  if (!p.onBoard) return "Add to your board to scout or pitch.";
  if (p.scheduledVisits.some((v) => v.week <= b.week))
    return "Complete the campus visit to earn its boost.";
  if (p.committedTo?.id === b.program.id)
    return "Protect this verbal commitment until signing.";
  if (!p.offer && deadline - b.week <= 2)
    return "Make an offer before the next decision.";
  if (!p.scouted) return "Scout to learn two more priorities.";
  if (!p.offer) return "Review the role, minutes and NIL you can offer.";
  return p.standing === 1
    ? "Defend your lead with a pitch."
    : "Pitch " +
        (p.topPriorities[0] ?? "your program").toLowerCase() +
        " to close the gap.";
}
export function MarketValue({ p }: { p: Prospect }) {
  return (
    <span className="nil-market">
      Market {money(p.marketCents)} · 50% minimum {money(p.minimumCents)}
      {p.offer?.pending && p.offer.annualCents < p.minimumCents && (
        <strong>
          {" "}
          · Below minimum. Withdraw and raise the offer to compete.
        </strong>
      )}
    </span>
  );
}
export function nilImpact(p: Prospect, cents: number) {
  if (!Number.isSafeInteger(cents) || !p.marketCents) return "";
  if (cents < p.minimumCents) return "Below 50% · Won’t sign";
  const points = Math.min(1250, Math.floor((cents * 1000) / p.marketCents));
  return (
    "+" +
    points.toLocaleString("en-US") +
    " NIL pts" +
    (points === 1250 ? " (max)" : "")
  );
}
export function CourtRolePicker({
  p,
  value,
  onChange
}: {
  p: Prospect;
  value: CourtRole;
  onChange: (role: CourtRole) => void;
}) {
  const options = p.roleOptions;
  const scheme = p.offense?.replace(/([A-Z])/g, " $1").toLowerCase();
  return (
    <>
      <label className="decision-setting">
        On court
        <select
          value={value}
          onChange={(e) => onChange(e.target.value as CourtRole)}
        >
          {options
            ? options.map(([role, points]) => (
                <option key={role} value={role}>
                  {courtRoles[role][0]} · +{points}
                </option>
              ))
            : Object.entries(courtRoles).map(([role, [label]]) => (
                <option key={role} value={role}>
                  {label}
                </option>
              ))}
        </select>
      </label>
      <small>
        {courtRoles[value][1]} Fit points reflect {p.position}, {p.archetype}
        {scheme ? " and your " + scheme + " offense" : ""}.
      </small>
    </>
  );
}
export function offerError(
  draft: Omit<OfferDraft, "courtRole">,
  available: number
) {
  if (!Number.isSafeInteger(draft.cents) || draft.cents < 0)
    return "Enter a nonnegative NIL amount.";
  if (draft.cents > available) return "This offer exceeds your available NIL.";
  if (
    !Number.isInteger(draft.low) ||
    !Number.isInteger(draft.high) ||
    draft.low < 0 ||
    draft.high > 40 ||
    draft.low > draft.high
  )
    return "Use a valid minutes range from 0 to 40.";
  return undefined;
}
export function recruitingTerms(
  p: Pick<Prospect, "publicGrade" | "marketCents" | "roleOptions">
) {
  const starter = p.publicGrade >= 850;
  return {
    courtRole: p.roleOptions?.[0]?.[0] ?? "lead-guard",
    collectiveAnnual: [p.marketCents] as const,
    expectedRole: starter ? ("starter" as const) : ("rotation" as const),
    playingTimeLow: starter ? 24 : 12,
    playingTimeHigh: starter ? 34 : 24
  };
}

export function offerConflict(p: Prospect, b: Board, draft: OfferDraft) {
  const { role } = draft;
  const available = b.availableCents ?? 0;
  const plan = b.classPlan?.find((row) => row.position === p.position);
  return (
    offerError(draft, available) ??
    (draft.cents < p.minimumCents
      ? available < p.minimumCents
        ? "Free up NIL to reach the " + money(p.minimumCents) + " minimum."
        : "Offer at least " +
          money(p.minimumCents) +
          " (50% of market) to sign."
      : undefined) ??
    (plan?.starterPromised &&
    (role === "starter" || role === "featured-starter")
      ? "You already promised a starting role at " + p.position + "."
      : plan && plan.promisedMinutes + draft.low > 40
        ? "Only " +
          Math.max(0, 40 - plan.promisedMinutes) +
          " minutes at " +
          p.position +
          " remain unpromised."
        : undefined)
  );
}

function OfferEditor({
  p,
  b,
  submit
}: {
  p: Prospect;
  b: Board;
  submit: (a: RecruitAction) => void;
}) {
  const defaults = recruitingTerms(p);
  const [courtRole, setCourtRole] = useState<CourtRole>(defaults.courtRole);
  const [role, setRole] = useState<Role>(defaults.expectedRole);
  const [amount, setAmount] = useState(
    String(defaults.collectiveAnnual[0] / 100)
  );
  const [low, setLow] = useState(String(defaults.playingTimeLow));
  const [high, setHigh] = useState(String(defaults.playingTimeHigh));
  const draft = {
    role,
    courtRole,
    cents: amount === "" ? NaN : Number(amount) * 100,
    low: low === "" ? NaN : Number(low),
    high: high === "" ? NaN : Number(high)
  };
  const available = b.availableCents ?? 0;
  const error = offerConflict(p, b, draft);
  return (
    <form
      className="rc-editor"
      onSubmit={(event) => {
        event.preventDefault();
        if (!error) submit({ kind: "offer", draft });
      }}
    >
      <strong>One-year offer · {b.seasonYear + 1}</strong>
      <MarketValue p={p} />
      <small aria-live="polite">{nilImpact(p, draft.cents)}</small>
      <div className="rc-pair">
        <label>
          Annual NIL ($)
          <input
            required
            min={0}
            type="number"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <label>
          Lineup role
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as Role)}
          >
            {Object.entries(roles).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      <CourtRolePicker p={p} value={courtRole} onChange={setCourtRole} />
      <div className="rc-pair">
        <label>
          Minimum minutes
          <input
            required
            type="number"
            min={0}
            max={40}
            value={low}
            onChange={(e) => setLow(e.target.value)}
          />
        </label>
        <label>
          Maximum minutes
          <input
            required
            type="number"
            min={0}
            max={40}
            value={high}
            onChange={(e) => setHigh(e.target.value)}
          />
        </label>
      </div>
      <small>
        {error ??
          money(available - draft.cents) +
            " left after reserving this offer. Guaranteed only at signing."}
      </small>
      <button className="rc-primary" disabled={!!error}>
        Review offer
      </button>
    </form>
  );
}
export function coachFor(t: RecruitingTheme): Coach {
  return ["development", "system-fit", "teammates", "academics"].includes(t)
    ? "assistant"
    : "head-coach";
}
export function Dossier({
  findAlternatives,
  b,
  p,
  deadline,
  close,
  act,
  busy,
  openSpots
}: {
  b: Board;
  p: Prospect;
  deadline: number;
  close: () => void;
  findAlternatives: () => void;
  act: (a: RecruitAction) => void;
  busy: boolean;
  openSpots: number | undefined;
}) {
  const best =
    themes.find((t) => topics[t] === p.topPriorities[0]) ?? "development";
  const [theme, setTheme] = useState<RecruitingTheme>(best);
  const [coach, setCoach] = useState<Coach>(coachFor(best));
  const [points, setPoints] = useState(10);
  const [visitWeek, setVisitWeek] = useState(b.week + 1);
  const [editor, setEditor] = useState<
    "pitch" | "offer" | "visit" | undefined
  >();
  const details = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const body = details.current;
    const form = body?.querySelector(".rc-editor");
    if (!body || !form) return;
    const outer = body.getBoundingClientRect();
    const inner = form.getBoundingClientRect();
    const overflow = inner.bottom - outer.bottom + 6;
    if (overflow > 0)
      body.scrollTop += Math.min(overflow, inner.top - outer.top);
  }, [editor, p.offer, p.scheduledVisits.length]);

  const funded =
    b.economyDigest !== undefined && b.economyRevision !== undefined;
  const closed =
    (b.phase !== undefined && b.phase !== "offseason") ||
    signed(p) ||
    b.week >= deadline;
  const ours = p.committedTo?.id === b.program.id;
  const scheduled = p.scheduledVisits[0];
  const offer = p.offer;
  const visitDue = scheduled && scheduled.week <= b.week;
  const offerReason = !funded
    ? "Enable the recruiting budget to make an offer."
    : openSpots === 0
      ? "All projected places are committed."
      : undefined;
  const themeSelect = (
    <label>
      Pitch focus
      <select
        value={theme}
        onChange={(e) => setTheme(e.target.value as RecruitingTheme)}
      >
        {themes.map((t) => (
          <option key={t} value={t}>
            {topics[t]}
          </option>
        ))}
      </select>
    </label>
  );
  const toggle = (panel: typeof editor) =>
    setEditor(editor === panel ? undefined : panel);
  const send = (a: RecruitAction) => {
    act(a);
  };
  return (
    <aside
      role="complementary"
      className="rc-dossier"
      aria-label="Prospect dossier"
    >
      <div className="rc-profile">
        <PlayerIdentity
          role="prospect"
          identityKey={p.playerId}
          name={fullName(p)}
          badge={p.position}
          detail={
            p.position +
            " · " +
            p.archetype +
            " · " +
            p.originRegion
              .replaceAll("-", " ")
              .replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
          }
        />
        <button
          className="rc-close"
          aria-label="Close prospect dossier"
          onClick={close}
        >
          ×
        </button>
      </div>
      <div className="rc-details" ref={details}>
        <div className="rc-line">
          <strong>
            {p.commitmentStatus}
            {owner(p, b) ? " · " + owner(p, b) : ""}
          </strong>
          <span>
            {signed(p)
              ? "Class of " + (b.seasonYear + 1)
              : closed
                ? "Window closed"
                : "Signs W" + deadline}
          </span>
        </div>
        {editor !== "offer" && <MarketValue p={p} />}
        {editor === undefined && (
          <RecruitingRace p={p} b={b} busy={busy} find={findAlternatives} />
        )}
        <ReplacementPicker
          b={b}
          p={p}
          busy={busy}
          save={(playerId) => act({ kind: "replace", playerId })}
        />
        {!closed && <p>{advice(p, b, deadline)}</p>}
        <fieldset disabled={busy} className="rc-actions">
          {!closed && !p.onBoard && (
            <button
              className="rc-primary"
              onClick={() => act({ kind: "board" })}
            >
              Add to board
            </button>
          )}
          {!closed && p.onBoard && (
            <>
              <div className="rc-row">
                {!p.scouted && (
                  <button
                    disabled={b.attentionRemaining < 5}
                    onClick={() => act({ kind: "scout" })}
                  >
                    Scout · 5
                  </button>
                )}
                <button
                  className="rc-primary"
                  aria-expanded={editor === "pitch"}
                  disabled={b.attentionRemaining < 5}
                  onClick={() => toggle("pitch")}
                >
                  Pitch
                </button>
                {!scheduled && (
                  <button
                    aria-expanded={editor === "visit"}
                    disabled={!b.visitsRemaining || b.week + 1 >= deadline}
                    onClick={() => toggle("visit")}
                  >
                    Visit
                  </button>
                )}
                {!offer && !ours && (
                  <button
                    disabled={!!offerReason}
                    aria-describedby={
                      offerReason ? "rc-offer-reason" : undefined
                    }
                    aria-expanded={editor === "offer"}
                    onClick={() => toggle("offer")}
                  >
                    Make offer
                  </button>
                )}
              </div>
              {b.attentionRemaining < 5 && (
                <small>
                  Scouting and pitches need 5 attention. Refill next week.
                </small>
              )}
              {!scheduled && (!b.visitsRemaining || b.week + 1 >= deadline) && (
                <small>
                  {!b.visitsRemaining
                    ? "All visit slots used."
                    : "No visit dates before signing."}
                </small>
              )}
              {offerReason && !offer && !ours && (
                <small id="rc-offer-reason">{offerReason}</small>
              )}
              {editor === "pitch" && (
                <div className="rc-editor">
                  {themeSelect}
                  <div className="rc-pair">
                    <label>
                      Coach
                      <select
                        value={coach}
                        onChange={(e) => setCoach(e.target.value as Coach)}
                      >
                        <option value="head-coach">Head coach</option>
                        <option value="assistant">Assistant</option>
                      </select>
                    </label>
                    <label>
                      Attention
                      <select
                        value={points}
                        onChange={(e) => setPoints(Number(e.target.value))}
                      >
                        {[5, 10, 15, 20, 25, 30].map((n) => (
                          <option key={n}>{n}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <small>
                    Head coach for relationships, money and roles. Assistant for
                    development, system, teammates and academics. Returns taper
                    after 10 attention. Interest posts at week’s end.
                  </small>
                  <button
                    disabled={points > b.attentionRemaining}
                    className="rc-primary"
                    onClick={() =>
                      send({ kind: "pitch", theme, coach, points })
                    }
                  >
                    {points > b.attentionRemaining
                      ? "Only " + b.attentionRemaining + " left"
                      : "Send pitch · " + points}
                  </button>
                </div>
              )}
              {editor === "offer" && !offer && !offerReason && (
                <OfferEditor p={p} b={b} submit={send} />
              )}
              {editor === "visit" && !scheduled && (
                <div className="rc-editor">
                  <div className="rc-pair">
                    {themeSelect}
                    <label>
                      Visit week
                      <select
                        value={visitWeek}
                        onChange={(e) => setVisitWeek(Number(e.target.value))}
                      >
                        {Array.from(
                          { length: Math.max(0, deadline - b.week - 1) },
                          (_, i) => (
                            <option key={i} value={b.week + 1 + i}>
                              Week {b.week + 1 + i}
                            </option>
                          )
                        )}
                      </select>
                    </label>
                  </div>
                  <button
                    onClick={() =>
                      send({ kind: "visit", theme, week: visitWeek })
                    }
                  >
                    Schedule visit · 1 slot
                  </button>
                </div>
              )}
            </>
          )}
          {scheduled && (
            <div className="rc-row">
              <strong>
                Visit W{scheduled.week} ·{" "}
                {scheduled.themes?.map((t) => topics[t]).join(", ")}
              </strong>
              {visitDue && !closed && (
                <button
                  onClick={() =>
                    act({ kind: "complete", visitId: scheduled.visitId })
                  }
                >
                  Complete visit
                </button>
              )}
              <button
                onClick={() =>
                  act({ kind: "cancel", visitId: scheduled.visitId })
                }
              >
                Cancel visit
              </button>
            </div>
          )}
          {offer && (
            <div className="rc-line">
              <span>
                {offer.guaranteedSeason
                  ? "Guaranteed for " + offer.guaranteedSeason
                  : offer.pending
                    ? "Reserved"
                    : ours
                      ? "Agreed"
                      : "Prior offer"}{" "}
                · {money(offer.annualCents)}
                <small>
                  {roles[offer.role]}
                  {offer.courtRole &&
                    " · " + courtRoles[offer.courtRole][0]} · {offer.low}–
                  {offer.high} min
                </small>
              </span>
              {offer.pending &&
                (!ours || offer.annualCents < p.minimumCents) &&
                !closed && (
                  <button onClick={() => act({ kind: "withdraw" })}>
                    Withdraw
                  </button>
                )}
            </div>
          )}
        </fieldset>
        <RaceStandings {...{ p, b, closed }} />
        <RecruitingReport {...{ b, p, closed, busy, act }} />
      </div>
    </aside>
  );
}

export function RaceStandings({
  p,
  b,
  closed
}: {
  p: Prospect;
  b: Board;
  closed: boolean;
}) {
  // The saved ranking returns only the leaders. Keep our actual rank and
  // interest score visible even when our program is outside that list.
  const schools = p.topSchools.map((school, i) => ({ ...school, rank: i + 1 }));
  if (!schools.some((s) => s.programId === b.program.id)) {
    schools.push({
      programId: b.program.id,
      programName: b.program.shortName,
      offered: !!p.hasOffer,
      score: p.interestScore,
      rank: p.standing
    });
  }
  return (
    <div className="rc-race">
      <h3>
        Recruiting race{" "}
        <span>
          #{p.standing} · {leadText(p)}
        </span>
      </h3>
      {schools.map((school) => (
        <div
          className={
            "rc-school" + (school.programId === b.program.id ? " rc-us" : "")
          }
          key={school.programId}
        >
          <span>{school.rank}</span>
          <ProgramMark
            programId={school.programId}
            displayName={school.programName}
            decorative
          />
          <strong>
            {school.programName}
            {school.programId === b.program.id ? " · You" : ""}
          </strong>
          <small>{!closed && school.offered ? "Offer" : ""}</small>
          <span>
            {school.programId === b.program.id
              ? p.interestScore.toLocaleString("en-US")
              : rivalRange(school.score)}
          </span>
        </div>
      ))}
      <small>Rival scores are estimates.</small>
      {!!p.pendingInterest && (
        <p className="rc-queued">
          <strong>+{p.pendingInterest} interest at week’s end</strong> · Earlier
          gains can fade.
        </p>
      )}
    </div>
  );
}

export function RecruitingReport({
  b,
  p,
  closed,
  busy,
  act,
  phone = false
}: {
  b: Board;
  p: Prospect;
  closed: boolean;
  busy: boolean;
  act: (action: RecruitAction) => void;
  phone?: boolean;
}) {
  const scheduled = p.scheduledVisits[0],
    offer = p.offer;
  return (
    <>
      <h3>Decision priorities</h3>
      {p.topPriorities.map((name, i) => {
        const fit = p.priorityFits?.[i];
        return (
          <div key={name} className="rc-line">
            <span>
              {i + 1}. {name}
            </span>
            {fit !== undefined && (
              <span>
                {fit >= 750 ? "Strong" : fit >= 500 ? "Fair" : "Weak"} fit ·{" "}
                {Math.round(fit / 10)}/100
              </span>
            )}
          </div>
        );
      })}
      {!closed && !p.scouted && (
        <small>Scout to reveal the next two priorities.</small>
      )}
      {phone && <RaceStandings {...{ p, b, closed }} />}
      <p>
        Points reflect NIL, role fit, pitches, relationships and visits. Every
        school needs a roster opening and at least 50% of market value to sign.
        A points lead alone may not flip a verbal commitment.
      </p>
      {p.pitch && (
        <p>
          W{p.pitch.week} ·{" "}
          {p.pitch.coach === "assistant" ? "Assistant" : "Head coach"} pitched{" "}
          {topics[p.pitch.theme].toLowerCase()} · {p.pitch.points} attention ·{" "}
          {p.pitch.impact}{" "}
          {p.pitch.week === b.week && p.pendingInterest ? "pending" : "impact"}
        </p>
      )}
      {p.completedVisits.map((v) => (
        <p key={v.visitId}>
          Visited W{v.week} · {v.themes?.map((t) => topics[t]).join(", ")}
        </p>
      ))}
      {!phone && (
        <>
          <h3>{p.scouted ? "Staff report" : "Public estimate"}</h3>
          <p>
            {poolName[p.pool]} · {Math.floor(p.heightInches / 12)}′
            {p.heightInches % 12}″ · {p.weightPounds} lb · #{p.positionRank}{" "}
            {p.position}
          </p>
          <p>
            {Math.round(p.overallLow / 10)}–{Math.round(p.overallHigh / 10)}{" "}
            overall · {p.scoutingConfidence}% confidence
          </p>
        </>
      )}
      {p.onBoard && (
        <div className="rc-line">
          <label>
            Priority
            <select
              aria-label={"Priority for " + fullName(p)}
              disabled={busy}
              value={p.priority}
              onChange={(e) =>
                act({
                  kind: "priority",
                  priority: e.target.value as Prospect["priority"]
                })
              }
            >
              <option value="watch">Watch</option>
              <option value="backup">Backup</option>
              <option value="priority">Priority</option>
              <option value="must-have">Must have</option>
            </select>
          </label>
          {offer?.guaranteedSeason && !closed ? (
            <small>
              This earlier offer was already funded and cannot be withdrawn.
            </small>
          ) : scheduled || offer?.pending ? (
            <small>Clear pending visits and offers before removal.</small>
          ) : (
            <button disabled={busy} onClick={() => act({ kind: "remove" })}>
              Remove from board
            </button>
          )}
        </div>
      )}
    </>
  );
}
