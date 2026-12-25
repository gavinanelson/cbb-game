import type {
  ProgramRosterView,
  RotationAssignmentInput,
  RotationCoaching,
  RotationGroup
} from "@cbb/contracts";
import {
  useMemo,
  useState,
  useRef,
  useEffect,
  type Dispatch,
  type ReactNode
} from "react";
import {
  roster as previewPlayers,
  initialRotationMinutes,
  type PreviewAction,
  type PreviewState
} from "./preview-model.js";
import { CommandConfirmationDialog } from "./command-state.js";
import { RatingBadge } from "./data-grammar.js";
import { CharacterAvatar } from "./identity-system.js";
import {
  projectRotationAssignments,
  ROTATION_POSITION_ORDER as positions
} from "./rotation-projection.js";
import {
  type Plan,
  type Player,
  type RotationRoster,
  type Position,
  playerName,
  positionLabel,
  available,
  savedPlan,
  samePlan,
  projectPlan,
  redistribute,
  promoteStarter,
  assignPlayerPosition,
  isNaturalPosition,
  positionDistance,
  setPositionMinutes,
  coachingIssue,
  groupIssue,
  groupLabel,
  projectedFives,
  projectedRows,
  groupMatches
} from "./rotation-plan.js";
import { usePhone } from "./phone-navigation.js";
import {
  autoRotation,
  balanceDraftRotation,
  tryExchangeRotation
} from "./rotation-auto.js";
import { PositionChart, PositionMinutes } from "./rotation-positions.js";
import { RotationResults } from "./rotation-results.js";

interface Props {
  state: PreviewState;
  dispatch: Dispatch<PreviewAction>;
  authoritativeRoster?: ProgramRosterView;
  gameInProgress?: boolean;
  onSaveRotation?: (
    assignments: RotationAssignmentInput[],
    coaching?: RotationCoaching
  ) => Promise<void>;
}

const demoPositions: Record<string, Position[]> = {
  "marcus-cole": ["pointGuard", "shootingGuard"],
  "darius-morris": ["pointGuard", "shootingGuard"],
  "andres-reyes": ["pointGuard", "shootingGuard"],
  "tariq-benton": ["shootingGuard", "smallForward"],
  "eli-kline": ["smallForward", "powerForward"],
  "noah-ford": ["powerForward", "smallForward", "center"],
  "caleb-shaw": ["powerForward", "center"],
  "jalen-okafor": ["center"],
  "luca-wynn": ["smallForward", "powerForward"],
  "owen-hart": ["pointGuard", "shootingGuard"]
};

function previewRoster(): RotationRoster {
  const players: Player[] = previewPlayers.map((player) => {
    const [firstName, ...lastName] = player.name.split(" ");
    const [primaryPosition, ...secondaryPositions] = demoPositions[player.id]!;
    return {
      id: player.id,
      firstName: firstName!,
      lastName: lastName.join(" "),
      primaryPosition: primaryPosition!,
      secondaryPositions,
      jerseyNumber: player.number,
      overall: player.overall,
      classYear: player.classYear.toLowerCase() as Player["classYear"],
      heightInches: 0,
      weightPounds: 0,
      canCompete: player.availability !== "ineligible",
      eligibility:
        player.availability === "ineligible" ? "ineligible" : "eligible",
      availability:
        player.availability === "limited"
          ? "limited"
          : player.availability === "ineligible"
            ? "out"
            : "available"
    };
  });
  const initial = projectRotationAssignments(
    { players, assignments: [] },
    Object.fromEntries(
      players.map((p) => [p.id, Number(initialRotationMinutes[p.id])])
    )
  );
  return {
    players,
    assignments: initial.ok
      ? initial.assignments.map((a) => ({
          playerId: a.playerId,
          positionMinutes: a.positionMinutes,
          totalMinutes: Number(initialRotationMinutes[a.playerId])
        }))
      : []
  };
}

function GroupEditor({
  players,
  plan,
  initial,
  onApply,
  onCancel
}: {
  players: Player[];
  plan: Plan;
  initial: RotationGroup;
  onApply: (group: RotationGroup) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const issue = groupIssue(draft, players, plan.minutes);
  const shortfall =
    draft.targetMinutes &&
    draft.playerIds.some((id) => plan.minutes[id]! < draft.targetMinutes!);
  const update = (change: Partial<RotationGroup>) =>
    setDraft({ ...draft, ...change });
  const help: Record<RotationGroup["kind"], string> = {
    together:
      "A shared goal is a minimum to aim for. Players can share more time.",
    anchor: "Try to keep at least one of these players on the court.",
    stagger: "Give these players separate shifts whenever possible.",
    limit: "Cap how many players from this group play at once.",
    closing: "Favor this group in the final minutes of a close game."
  };
  return (
    <form
      className="rp-editor"
      onSubmit={(e) => {
        e.preventDefault();
        if (!issue) onApply({ ...draft, name: draft.name.trim() });
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onCancel();
        }
      }}
    >
      <label>
        Group name
        <input
          placeholder="Name this group"
          maxLength={40}
          value={draft.name}
          onChange={(e) => update({ name: e.target.value })}
        />
      </label>
      <div className="rp-columns">
        <label>
          Instruction
          <select
            value={draft.kind}
            onChange={(e) => {
              const kind = e.target.value as RotationGroup["kind"];
              setDraft({
                name: draft.name,
                kind,
                priority: draft.priority,
                playerIds: draft.playerIds,
                ...(kind === "limit"
                  ? { maxOnFloor: draft.playerIds.length > 2 ? 2 : 1 }
                  : {})
              });
            }}
          >
            {Object.entries(groupLabel).map(([kind, text]) => (
              <option key={kind} value={kind}>
                {text}
              </option>
            ))}
          </select>
        </label>
        <label>
          Priority
          <Priority
            value={draft.priority}
            onChange={(priority) => update({ priority })}
          />
        </label>
      </div>
      <p>{help[draft.kind]}</p>
      {draft.kind === "together" && (
        <label>
          Shared minute goal
          <select
            value={draft.targetMinutes ?? ""}
            onChange={(e) =>
              update({
                targetMinutes: e.target.value
                  ? Number(e.target.value)
                  : undefined
              })
            }
          >
            <option value="">As much as possible</option>
            {Array.from({ length: 40 }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1} min
              </option>
            ))}
          </select>
        </label>
      )}
      {draft.kind === "limit" && (
        <label>
          Maximum on the floor
          <select
            value={draft.maxOnFloor}
            onChange={(e) => update({ maxOnFloor: Number(e.target.value) })}
          >
            {[1, 2, 3, 4].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      )}
      <fieldset>
        <legend>Choose 2–5 players · {draft.playerIds.length} selected</legend>
        {players
          .filter((p) => plan.minutes[p.id] || draft.playerIds.includes(p.id))
          .map((p) => {
            const checked = draft.playerIds.includes(p.id);
            return (
              <label key={p.id}>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!checked && draft.playerIds.length === 5}
                  onChange={() =>
                    update({
                      playerIds: checked
                        ? draft.playerIds.filter((id) => id !== p.id)
                        : [...draft.playerIds, p.id]
                    })
                  }
                />
                <span>{positionLabel[p.primaryPosition]}</span>
                {playerName(p)}
              </label>
            );
          })}
      </fieldset>
      {issue ? (
        <p className="rp-warning" role="status">
          {issue}
        </p>
      ) : shortfall ? (
        <p className="rp-warning" role="status">
          The shared goal exceeds a player’s target. Increase his minutes or
          expect less time together.
        </p>
      ) : null}
      <div className="rp-row">
        <button className="rp-link" type="button" onClick={onCancel}>
          Cancel
        </button>
        <button className="rp-primary" type="submit" disabled={!!issue}>
          Apply group
        </button>
      </div>
    </form>
  );
}

function Priority({
  value,
  onChange,
  label
}: {
  value: RotationGroup["priority"];
  onChange: (priority: RotationGroup["priority"]) => void;
  label?: string;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value as RotationGroup["priority"])}
    >
      {["High", "Normal", "Low"].map((p) => (
        <option key={p} value={p.toLowerCase()}>
          {p}
        </option>
      ))}
    </select>
  );
}

const MINUTE_PRESETS = [0, 10, 15, 20, 25, 30, 35] as const;

function PhoneMinuteRow({
  portrait,
  name,
  value,
  max,
  delta,
  open,
  toggle,
  change,
  children
}: {
  portrait: ReactNode;
  name: string;
  value: number;
  max: number;
  delta: number;
  open: boolean;
  toggle: () => void;
  change: (minutes: number) => void;
  children: ReactNode;
}) {
  return (
    <div className="rp-phone-row">
      <div className="rp-minute-face">
        <span className="rp-minute-meter" aria-hidden="true">
          <span
            className="rp-minute-fill"
            style={{ width: `${(value / (max || 1)) * 100}%` }}
          />
          {Array.from(
            { length: Math.max(0, Math.ceil(max / 5) - 1) },
            (_, index) => {
              const minute = (index + 1) * 5;
              return (
                <span
                  key={minute}
                  className="rp-minute-notch"
                  style={{ left: `${(minute / max) * 100}%` }}
                />
              );
            }
          )}
        </span>
        <button
          type="button"
          className="rp-identity rp-phone-row-identity"
          aria-expanded={open}
          aria-label={`${name}, ${value} minutes, edit target`}
          onClick={toggle}
        >
          {portrait}
          <span>
            {name}
            {children}
          </span>
        </button>
        <div
          className="rp-stepper"
          role="group"
          aria-label={`Minutes for ${name}`}
        >
          <button
            type="button"
            className="rp-step-btn"
            aria-label={`Decrease minutes for ${name}`}
            disabled={value <= 0}
            onClick={() => change(Math.max(0, value - 1))}
          >
            −
          </button>
          <button
            type="button"
            className="rp-step-value"
            aria-expanded={open}
            aria-label={`${value} minutes for ${name}, tap for presets`}
            onClick={toggle}
          >
            <strong>{value}</strong>
            {delta !== 0 && <small>{delta > 0 ? `+${delta}` : delta}</small>}
          </button>
          <button
            type="button"
            className="rp-step-btn"
            aria-label={`Increase minutes for ${name}`}
            disabled={value >= max}
            onClick={() => change(Math.min(max, value + 1))}
          >
            +
          </button>
        </div>
      </div>
    </div>
  );
}

function Minutes({
  player,
  value,
  max,
  expanded,
  change
}: {
  expanded: boolean;
  player: Player;
  value: number;
  max: number;
  change: (minutes: number) => void;
}) {
  const editor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (expanded)
      editor.current?.closest("li")?.scrollIntoView({ block: "nearest" });
  }, [expanded]);
  const [draft, setDraft] = useState<string>();
  // Preview the drag locally. Balance teammates and record Undo once on release.
  const [preview, setPreview] = useState<number>();
  const dragging = useRef(false);
  function cancelDrag() {
    dragging.current = false;
    setPreview(undefined);
  }
  function submit() {
    if (draft !== undefined && draft.trim() !== "" && Number(draft) !== value)
      change(Number(draft));
    setDraft(undefined);
  }
  const name = playerName(player);
  return (
    <div ref={editor} className="rp-target">
      {expanded && (
        <span>
          Target minutes <small>Drag or type</small>
        </span>
      )}
      <div className="rp-scale">
        <div className="rp-track" aria-hidden="true">
          <i style={{ width: `${((preview ?? value) / (max || 1)) * 100}%` }} />
        </div>
        <input
          type="range"
          min={0}
          max={max}
          value={preview ?? value}
          aria-label={`Adjust minutes for ${name}`}
          aria-valuetext={`${preview ?? value} minutes`}
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0) return;
            dragging.current = true;
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onChange={(event) => {
            const next = event.currentTarget.valueAsNumber;
            if (dragging.current) setPreview(next);
            else change(next);
          }}
          onPointerUp={(event) => {
            if (!dragging.current || !event.isPrimary) return;
            change(event.currentTarget.valueAsNumber);
            cancelDrag();
          }}
          onPointerCancel={cancelDrag}
          onLostPointerCapture={cancelDrag}
        />
      </div>
      {expanded && (
        <div aria-hidden="true" className="rp-ticks">
          <span>0</span>
          <span>{max}</span>
        </div>
      )}
      <input
        type="number"
        inputMode="numeric"
        onFocus={(e) => e.target.select()}
        min={0}
        max={max}
        step={1}
        value={draft ?? preview ?? value}
        aria-label={`Exact minutes for ${name}`}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={submit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          }
          if (e.key === "Escape") setDraft(undefined);
        }}
      />
    </div>
  );
}

function Jersey({ number, starter }: { number: string; starter: boolean }) {
  return (
    <svg
      aria-hidden="true"
      className={starter ? "rp-jersey is-starting" : "rp-jersey"}
      viewBox="0 0 34 38"
    >
      <path
        d="M7 2l5-1q5 6 10 0l5 1q-1 9 5 11l-1 22q-14 3-28 0L2 13Q8 11 7 2Z"
        fill="currentColor"
      />
      <path
        d="M10 2q7 9 14 0M4 32h26"
        fill="none"
        stroke="var(--dynasty-game-plan)"
        strokeWidth="2"
      />
      <text x="17" y="26" textAnchor="middle" fontSize="16" fontWeight="700">
        {number}
      </text>
    </svg>
  );
}

function ProjectedFives({
  fives,
  players
}: {
  fives: string[][];
  players: Map<string, Player>;
}) {
  return (
    <section className="rp-fives">
      <h2>Projected fives</h2>
      <p>
        One possible mix based on these minute targets and group priorities.
        Timing, foul trouble and closing decisions can change who plays
        together.
      </p>
      {projectedRows(fives).map(({ ids, minutes }, i) => (
        <div key={i}>
          <b>{minutes} min</b>
          {ids.map((id, j) => (
            <span key={id}>
              <small>{positionLabel[positions[j]!]}</small>{" "}
              {playerName(players.get(id)!)}
            </span>
          ))}
        </div>
      ))}
    </section>
  );
}

export function RotationManagementWorkspace(props: Props) {
  const { authoritativeRoster } = props;
  return (
    <RotationPlanEditor
      key={authoritativeRoster?.program.id ?? "preview"}
      {...props}
    />
  );
}

function RotationPlanEditor({
  state,
  dispatch,
  authoritativeRoster,
  gameInProgress,
  onSaveRotation
}: Props) {
  const roster = useMemo(
    () => authoritativeRoster ?? previewRoster(),
    [authoritativeRoster]
  );
  const byId = useMemo(
    () => new Map(roster.players.map((p) => [p.id, p])),
    [roster]
  );
  const [baseline, setBaseline] = useState(() => savedPlan(roster));
  const [plan, setPlan] = useState(baseline);
  const [history, setHistory] = useState<Plan[]>([]);
  const [editing, setEditing] = useState<{
    index: number;
    group: RotationGroup;
  }>();
  const phone = usePhone();
  const [view, setView] = useState("Plan");
  const tab = !phone && view === "Groups" ? "Plan" : view;
  const [expanded, setExpanded] = useState<string>();
  const [showStarters, setShowStarters] = useState(false);
  const workspace = useRef<HTMLElement>(null);
  function changeView(next: string) {
    setView(next);
    workspace.current?.closest(".workboard")?.scrollTo({ top: 0 });
  }
  const [notice, setNotice] = useState("");
  const [pendingSplit, setPendingSplit] = useState(false);
  const [auto, setAuto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const saveRef = useRef<HTMLButtonElement>(null);
  const { minutes, coaching } = plan;
  const { starters, groups } = coaching;
  const isDirty = !samePlan(plan, baseline, roster);
  const total = Object.values(minutes).reduce((a, b) => a + b, 0);
  const projection = useMemo(() => projectPlan(roster, plan), [roster, plan]);
  const fives = useMemo(
    () => (projection.ok ? projectedFives(projection.assignments, groups) : []),
    [projection, groups]
  );
  const remaining = Math.abs(total - 200);
  const issue = gameInProgress
    ? "Resume and finish your current game before saving a new rotation."
    : pendingSplit
      ? "Apply or cancel your position edits before saving."
      : total !== 200
        ? `${total > 200 ? "Remove" : "Assign"} ${remaining} minute${remaining === 1 ? "" : "s"} before saving.`
        : !projection.ok
          ? (projection.failure.unmetPositions
              ?.map(
                (p) =>
                  `${positionLabel[p.position]} needs ${p.minutes} more minutes.`
              )
              .join(" ") ?? "Check availability and position coverage.")
          : coachingIssue(plan, roster.players, projection.assignments);
  const players = useMemo(
    () =>
      [...roster.players].sort(
        (a, b) =>
          (baseline.minutes[b.id] ?? 0) - (baseline.minutes[a.id] ?? 0) ||
          b.overall - a.overall
      ),
    [baseline, roster]
  );
  const active = players.filter((p) => minutes[p.id] && available(p));
  const selected = byId.get(state.selectedPlayerId) ?? active[0] ?? players[0]!;
  const [partnerId, setPartnerId] = useState("");
  const partner =
    active.find((p) => p.id === partnerId && p.id !== selected.id) ??
    active.find(
      (p) =>
        p.id !== selected.id && p.primaryPosition !== selected.primaryPosition
    ) ??
    active.find((p) => p.id !== selected.id);
  const shared = partner
    ? fives.filter((f) => f.includes(selected.id) && f.includes(partner.id))
        .length
    : 0;
  const one =
    (minutes[selected.id] ?? 0) +
    (minutes[partner?.id ?? ""] ?? 0) -
    2 * shared;
  const neither = 40 - shared - one;
  const assignments = projection.ok ? projection.assignments : [];
  // The comparison subject can change while a different minute row stays open.
  const allocation = (player: Player) =>
    plan.splits?.[player.id] ??
    assignments.find((a) => a.playerId === player.id)?.positionMinutes;
  const split = (player: Player) =>
    allocation(player)
      ?.map((p) => positionLabel[p.position] + " " + p.minutes + "m")
      .join(" · ") ||
    (!available(player)
      ? "Unavailable"
      : minutes[player.id]
        ? "Check position coverage"
        : "Outside the rotation");
  const label = (id: string) => {
    const p = byId.get(id);
    return p ? playerName(p) : "Unavailable";
  };
  function choose(id: string) {
    dispatch({ type: "select-player", playerId: id });
  }
  function commit(next: Plan, message: string) {
    setHistory((old) => [...old.slice(-19), plan]);
    setPlan(next);
    setNotice(message);
  }
  function coach(change: Partial<RotationCoaching>, message: string) {
    commit({ ...plan, coaching: { ...coaching, ...change } }, message);
  }
  function setMinutes(p: Player, value: number) {
    const max = limit(p);
    if (!Number.isInteger(value) || value < 0 || value > max) {
      setNotice(`Enter 0–${max} whole minutes for ${playerName(p)}.`);
      return;
    }
    if (value === minutes[p.id]) return;
    const splits = { ...plan.splits };
    const existingSplit = splits[p.id];
    const singlePinnedPosition =
      existingSplit?.length === 1 ? existingSplit[0]!.position : undefined;
    if (value === 0) {
      delete splits[p.id];
    } else if (singlePinnedPosition) {
      splits[p.id] = [{ position: singlePinnedPosition, minutes: value }];
    } else {
      delete splits[p.id];
    }
    const next = auto
      ? redistribute(roster, { ...plan, splits }, p, value, limit)
      : { ...minutes, [p.id]: value };
    if (!next) {
      setNotice(
        "No legal transfer fits. Turn off Auto-balance and adjust both players."
      );
      return;
    }
    const delta = players.flatMap((player) => {
      const n = next[player.id]! - minutes[player.id]!;
      return n === 0 ? [] : [`${playerName(player)} ${n > 0 ? "+" : ""}${n}`];
    });
    commit(
      { ...plan, splits, minutes: next },
      delta.join(" · ") +
        " min" +
        (existingSplit && !singlePinnedPosition ? " · Auto split restored" : "")
    );
    choose(p.id);
  }
  function limit(p: Player) {
    return p.availability === "limited"
      ? authoritativeRoster === undefined
        ? previewPlayers.find((player) => player.id === p.id)!.maxMinutes
        : baseline.minutes[p.id]!
      : 40;
  }
  function applyGroup(group: RotationGroup) {
    const next = [...groups];
    next[editing!.index] = group;
    coach(
      { groups: next },
      `${group.name} · ${groupLabel[group.kind]} · ${group.priority} priority`
    );
    setEditing(undefined);
    if (phone) changeView("Groups");
  }
  async function save() {
    if (!projection.ok || issue || !isDirty || saving) return;
    setSaving(true);
    try {
      if (authoritativeRoster) {
        if (!onSaveRotation) throw new Error("Missing roster save");
        await onSaveRotation(projection.assignments, coaching);
      } else {
        dispatch({
          type: "set-rotation-minutes",
          minutes: Object.fromEntries(
            Object.entries(minutes).map(([id, m]) => [id, String(m)])
          )
        });
      }
      setBaseline(plan);
      setHistory([]);
      setNotice(
        authoritativeRoster
          ? "Rotation saved. All five positions and 200 minutes are accounted for."
          : "Preview updated for this session."
      );
    } catch {
      setNotice(
        "Could not save the rotation. Your draft is intact. Check the roster and try again."
      );
    } finally {
      setSaving(false);
      setConfirm(false);
    }
  }
  function recommend() {
    const result = autoRotation(roster, groups, limit);
    if (!result.plan || samePlan(plan, result.plan, roster)) {
      setNotice(
        result.plan ? "Already using the recommended rotation." : result.message
      );
      return;
    }
    commit(result.plan, result.message);
    setExpanded(undefined);
    changeView("Plan");
  }
  function balanceDraft() {
    const result = balanceDraftRotation(roster, plan, limit);
    if (!result.plan) {
      setNotice(result.message);
      return;
    }
    commit(result.plan, result.message);
    setExpanded(undefined);
  }
  const views = [
    "Plan",
    ...(phone ? ["Groups"] : []),
    "Projected fives",
    ...(authoritativeRoster ? ["Season results"] : [])
  ];
  const opening = [...new Set(starters)]
    .map((id) => byId.get(id))
    .filter((p): p is Player => p !== undefined && available(p));
  const bench = players.filter((p) => !starters.includes(p.id) && available(p));
  const unavailable = players.filter((p) => !available(p));
  const balanceControl = (
    <label className="rp-auto">
      <input
        type="checkbox"
        role="switch"
        checked={auto}
        disabled={!projection.ok}
        onChange={(e) => setAuto(e.target.checked)}
      />
      Auto-balance
    </label>
  );
  function rolePicker(p: Player) {
    if (!available(p)) return null;
    const pSlots = allocation(p);
    return (
      <div className="rp-role-picker">
        <span className="rp-role-picker__label">Play at position</span>
        <div
          className="rp-pos-chips"
          role="group"
          aria-label={`Play ${playerName(p)} at position`}
        >
          {positions.map((pos, posIndex) => {
            const activeAtPos =
              pSlots?.some((s) => s.position === pos && s.minutes > 0) ?? false;
            const posOvr = p.positionOveralls?.[posIndex] ?? p.overall;
            return (
              <button
                key={pos}
                type="button"
                className={
                  "rp-pos-chip" +
                  (isNaturalPosition(p, pos) ? " is-natural" : "")
                }
                aria-pressed={activeAtPos}
                aria-label={`Play ${playerName(p)} at ${positionLabel[pos]} (${posOvr} OVR)`}
                onClick={() => {
                  const next = assignPlayerPosition(plan, p, pos, limit);
                  commit(
                    next,
                    `${playerName(p)} set to ${positionLabel[pos]} (${next.minutes[p.id]}m).`
                  );
                }}
              >
                <strong>{positionLabel[pos]}</strong>
                <small>{posOvr}</small>
              </button>
            );
          })}
        </div>
      </div>
    );
  }
  function positionEditor(p: Player) {
    const fixed = !!plan.splits?.[p.id];
    if (!available(p)) return null;
    const initial = allocation(p) ?? [
      { position: p.primaryPosition, minutes: minutes[p.id] ?? 0 }
    ];
    return (
      <PositionMinutes
        key={JSON.stringify([p.id, fixed, initial])}
        player={p}
        max={limit(p)}
        fixed={fixed}
        onPending={setPendingSplit}
        initial={initial}
        preview={(values) => {
          const next = setPositionMinutes(roster, plan, p, values, limit, auto);
          if (!next) return;
          const changes = [];
          const projected = projectPlan(roster, next);
          if (!projected.ok)
            return auto
              ? undefined
              : { plan: next, changes: [], balanced: false };
          for (const teammate of players) {
            if (teammate.id === p.id) continue;
            const before = allocation(teammate);
            const after = projected.assignments.find(
              (a) => a.playerId === teammate.id
            )?.positionMinutes;
            const delta = positions.flatMap((pos) => {
              const n =
                (after?.find((m) => m.position === pos)?.minutes ?? 0) -
                (before?.find((m) => m.position === pos)?.minutes ?? 0);
              return n
                ? [positionLabel[pos] + " " + (n > 0 ? "+" : "") + n]
                : [];
            });
            if (delta.length)
              changes.push({
                name: playerName(teammate),
                delta: delta.join(" · ")
              });
          }
          return { plan: next, changes, balanced: true };
        }}
        apply={(next, values) => {
          if (!samePlan(plan, next, roster)) {
            const summary = values
              .map((m) => positionLabel[m.position] + " " + m.minutes)
              .join(" · ");
            commit(next, playerName(p) + " · " + summary);
          }
        }}
        release={() => {
          const splits = { ...plan.splits };
          delete splits[p.id];
          commit(
            { ...plan, splits },
            "Auto split restored for " + playerName(p) + "."
          );
        }}
      />
    );
  }
  function editPosition(id: string) {
    choose(id);
    if (phone) setExpanded(id);
    requestAnimationFrame(() => {
      const target = workspace.current?.querySelector<HTMLElement>(
        phone ? ".rp-ledger li.is-selected" : ".rp-inspector"
      );
      target?.scrollIntoView({ block: phone ? "start" : "center" });
      if (phone) return;
      target
        ?.querySelector<HTMLElement>(".rp-position-edit input")
        ?.focus({ preventScroll: true });
    });
  }
  function row(p: Player) {
    const value = minutes[p.id] ?? 0;
    const delta = value - (baseline.minutes[p.id] ?? 0);
    const starter = starters.indexOf(p.id);
    const open = phone && expanded === p.id;
    const swaps = open
      ? players.flatMap((other) => {
          const next = tryExchangeRotation(roster, plan, p, other, limit);
          return next ? [{ other, next }] : [];
        })
      : [];
    function toggle() {
      choose(p.id);
      setExpanded(open ? undefined : p.id);
    }
    const portrait = phone && (
      <CharacterAvatar
        name={playerName(p)}
        identityKey={p.id}
        badge={p.jerseyNumber}
        size="row"
        colors={
          authoritativeRoster && {
            primary: authoritativeRoster.program.primaryColor,
            secondary: authoritativeRoster.program.secondaryColor
          }
        }
      />
    );
    const slots = allocation(p);
    const openingSlot = positions[starter];
    const metadata = (
      <>
        {phone && (
          <small className="rp-meta">
            {slots && slots.length > 1
              ? split(p)
              : positionLabel[
                  slots?.[0]?.position ?? openingSlot ?? p.primaryPosition
                ]}{" "}
            · #{p.jerseyNumber} · <RatingBadge value={p.overall} />
          </small>
        )}
        {p.availability === "limited" && (
          <small> · Limited to {limit(p)}m</small>
        )}
      </>
    );
    return (
      <li
        key={p.id}
        className={(phone ? open : p.id === selected.id) ? "is-selected" : ""}
      >
        {phone && available(p) ? (
          <PhoneMinuteRow
            portrait={portrait}
            name={playerName(p)}
            value={value}
            max={limit(p)}
            delta={delta}
            open={open}
            toggle={toggle}
            change={(n) => setMinutes(p, n)}
          >
            {metadata}
          </PhoneMinuteRow>
        ) : (
          <button
            type="button"
            className="rp-identity"
            aria-pressed={phone ? undefined : p.id === selected.id}
            aria-expanded={phone ? open : undefined}
            onClick={toggle}
          >
            {portrait}
            {!phone && (
              <>
                <Jersey number={p.jerseyNumber} starter={starter >= 0} />
                <small>
                  {positionLabel[positions[starter] ?? p.primaryPosition]}
                </small>
              </>
            )}
            <span>
              {playerName(p)}
              {metadata}
            </span>
          </button>
        )}
        {available(p) ? (
          <>
            {!phone && (
              <small className="rp-delta">
                {delta ? (delta > 0 ? `+${delta}` : delta) : ""}
              </small>
            )}
            {(!phone || open) && (
              <Minutes
                player={p}
                expanded={open}
                value={value}
                max={limit(p)}
                change={(n) => setMinutes(p, n)}
              />
            )}
          </>
        ) : (
          <span className="rp-unavailable">
            {p.eligibility === "redshirting" ? "Redshirt" : "Unavailable"}
          </span>
        )}
        {open && (
          <div className="rp-player-detail">
            {available(p) && (
              <div
                className="rp-presets"
                role="group"
                aria-label={`Quick minute presets for ${playerName(p)}`}
              >
                {MINUTE_PRESETS.filter((n) => n <= limit(p)).map((n) => (
                  <button
                    key={n}
                    type="button"
                    className="rp-preset-chip"
                    aria-label={
                      n === 0
                        ? `Bench ${playerName(p)} (0 minutes)`
                        : `Set ${playerName(p)} to ${n} minutes`
                    }
                    aria-pressed={value === n}
                    onClick={() => setMinutes(p, n)}
                  >
                    {n}
                  </button>
                ))}
              </div>
            )}
            {rolePicker(p)}
            {available(p) &&
              (() => {
                const preferredPos = slots?.[0]?.position ?? p.primaryPosition;
                const preferredSlot = positions.indexOf(preferredPos);
                if (openingSlot === preferredPos) return null;
                return (
                  <button
                    type="button"
                    className="rp-promote-starter"
                    onClick={() => {
                      const next = promoteStarter(
                        plan,
                        players,
                        preferredSlot,
                        p.id,
                        limit
                      );
                      if (next) {
                        commit(
                          next,
                          `${playerName(p)} starts at ${positionLabel[preferredPos]}.`
                        );
                      } else {
                        setNotice(
                          `Could not move ${playerName(p)} into the starting five.`
                        );
                      }
                    }}
                  >
                    {openingSlot
                      ? `Move start to ${positionLabel[preferredPos]}`
                      : `Start at ${positionLabel[preferredPos]}`}
                  </button>
                );
              })()}
            <p>
              {openingSlot && `Starts at ${positionLabel[openingSlot]} · `}
              {split(p)}
              {p.stamina != null &&
                ` · Stamina ${p.stamina} · Fatigue ${p.fatigue ?? 0}%`}
            </p>
            {available(p) && (
              <details className="rp-split-disclosure">
                <summary>Multi-position split · {split(p)}</summary>
                {positionEditor(p)}
              </details>
            )}
            {swaps.length > 0 && (
              <label>
                Swap role and minutes
                <select
                  value=""
                  onChange={(e) => {
                    const swap = swaps.find(
                      (s) => s.other.id === e.target.value
                    );
                    if (swap) {
                      commit(
                        swap.next,
                        `Swapped ${playerName(p)} and ${playerName(swap.other)}.`
                      );
                      setExpanded(undefined);
                    }
                  }}
                >
                  <option value="">Choose teammate</option>
                  {swaps.map(({ other }) => (
                    <option key={other.id} value={other.id}>
                      {playerName(other)} · {minutes[other.id]} min
                    </option>
                  ))}
                </select>
              </label>
            )}
            {value > 0 && (
              <button
                className="rp-link"
                type="button"
                onClick={() => {
                  choose(p.id);
                  changeView("Groups");
                }}
              >
                Compare shared minutes
              </button>
            )}
          </div>
        )}
      </li>
    );
  }
  return (
    <>
      <section
        ref={workspace}
        className={phone ? "rotation-workspace rp-phone" : "rotation-workspace"}
        data-rotation-management-workspace
        inert={confirm ? true : undefined}
      >
        <div className="rp-toolbar">
          <nav aria-label="Rotation views">
            {views.map((view) => (
              <button
                key={view}
                type="button"
                aria-current={tab === view ? "page" : undefined}
                data-return-to-group={
                  editing && view === "Groups" && tab !== view ? "" : undefined
                }
                onClick={() => changeView(view)}
              >
                {phone
                  ? ({
                      Plan: "Minutes",
                      "Projected fives": "Fives",
                      "Season results": "Results"
                    }[view] ?? view)
                  : view}
              </button>
            ))}
          </nav>
          <div
            className="rp-actions"
            hidden={phone && (!!editing || (tab !== "Plan" && !isDirty))}
          >
            <b aria-label="Team minutes" data-team-minutes>
              {total}
              <small> / 200</small>
            </b>
            <button
              type="button"
              className="rp-recommend"
              disabled={!!editing || saving || gameInProgress}
              onClick={recommend}
            >
              Auto-set
            </button>
            {!phone && (total !== 200 || !projection.ok) && (
              <button
                type="button"
                className="rp-balance-btn"
                disabled={!!editing || saving || gameInProgress}
                onClick={balanceDraft}
              >
                Balance to 200
              </button>
            )}
            <span aria-label="Position coverage">
              {projection.ok ? "5 × 40" : "Check positions"}
            </span>
            <button
              type="button"
              hidden={phone && !history.length}
              disabled={!history.length || !!editing}
              title={
                !history.length ? "Make a change to enable Undo." : undefined
              }
              onClick={() => {
                setPlan(history[history.length - 1]!);
                setHistory(history.slice(0, -1));
                setNotice("Last change undone.");
                setEditing(undefined);
              }}
            >
              Undo
            </button>
            <button
              type="button"
              hidden={phone}
              disabled={!isDirty || !!editing}
              title={!isDirty ? "Edit the plan to enable Reset." : undefined}
              onClick={() => {
                commit(baseline, "Restored the saved plan.");
                setEditing(undefined);
              }}
            >
              Reset
            </button>
            <button
              type="button"
              className="rp-save"
              hidden={phone}
              ref={saveRef}
              aria-describedby="rp-receipt"
              disabled={!!issue || !!editing || !isDirty || saving}
              onClick={() => setConfirm(true)}
            >
              {saving ? "Saving…" : "Save rotation"}
            </button>
          </div>
        </div>
        <div
          className="rp-feedback"
          id="rp-receipt"
          hidden={
            phone &&
            !issue &&
            !editing &&
            !notice &&
            !isDirty &&
            !!authoritativeRoster
          }
        >
          <b hidden={phone && !!authoritativeRoster && (!isDirty || !!editing)}>
            {isDirty
              ? phone
                ? "Draft"
                : "Unsaved changes"
              : authoritativeRoster
                ? "Saved plan"
                : "Session preview"}
          </b>
          <span role="status" className={issue ? "rp-warning" : ""}>
            {issue ??
              (editing
                ? tab === (phone ? "Groups" : "Plan")
                  ? "Apply or cancel your group before saving."
                  : "Return to the group editor to finish editing."
                : notice ||
                  (phone
                    ? "Review changes before saving."
                    : "Adjust minutes, starters or groups to save a new plan."))}
          </span>
        </div>
        {tab === "Season results" && authoritativeRoster ? (
          <RotationResults roster={authoritativeRoster} />
        ) : tab === "Projected fives" ? (
          projection.ok ? (
            <ProjectedFives fives={fives} players={byId} />
          ) : (
            <p>Balance all five positions to see projected lineups.</p>
          )
        ) : null}
        <div hidden={tab !== "Plan" && tab !== "Groups"}>
          {phone && tab === "Plan" && (
            <div className="rp-roster-tools">
              <button
                type="button"
                aria-expanded={showStarters}
                className="rp-starter-toggle"
                onClick={() => setShowStarters(!showStarters)}
              >
                {showStarters ? "Hide starters" : "Change starters"}
              </button>
              {balanceControl}
            </div>
          )}
          <div
            hidden={phone && (!showStarters || tab !== "Plan")}
            className="rp-starters"
            role="group"
            aria-label="Starting five"
          >
            {positions.map((position, i) => (
              <label key={position}>
                {positionLabel[position]}
                <select
                  aria-label={"Starting " + positionLabel[position]}
                  value={starters[i]}
                  onChange={(e) => {
                    const id = e.target.value;
                    const next = promoteStarter(plan, players, i, id, limit);
                    if (!next) {
                      setNotice(
                        "Could not assign that starter without leaving a position uncovered."
                      );
                      return;
                    }
                    commit(
                      next,
                      `${playerName(byId.get(id)!)} starts at ${positionLabel[position]}.`
                    );
                    choose(id);
                  }}
                >
                  {players
                    .filter((p) => available(p))
                    .toSorted((a, b) => {
                      const aCur = Number(starters[i] === a.id);
                      const bCur = Number(starters[i] === b.id);
                      if (aCur !== bCur) return bCur - aCur;
                      const aDist = positionDistance(a, position);
                      const bDist = positionDistance(b, position);
                      if (aDist !== bDist) return aDist - bDist;
                      const aOvr = a.positionOveralls?.[i] ?? a.overall;
                      const bOvr = b.positionOveralls?.[i] ?? b.overall;
                      return bOvr - aOvr;
                    })
                    .map((p) => {
                      const posOvr = p.positionOveralls?.[i] ?? p.overall;
                      const posTag = isNaturalPosition(p, position)
                        ? ""
                        : ` (${positionLabel[p.primaryPosition]})`;
                      return (
                        <option key={p.id} value={p.id}>
                          {playerName(p)}
                          {posTag} · {posOvr} {positionLabel[position]} ·{" "}
                          {minutes[p.id] ?? 0}m
                        </option>
                      );
                    })}
                  {starters[i] &&
                    !players.some(
                      (p) => p.id === starters[i] && available(p)
                    ) && <option value={starters[i]}>Choose starter</option>}
                </select>
              </label>
            ))}
          </div>
          <div className="rp-body">
            <section hidden={tab === "Groups"} className="rp-ledger">
              {!phone && (
                <div className="rp-row">
                  <h2>Minute targets</h2>
                  {balanceControl}
                </div>
              )}
              <PositionChart
                roster={roster}
                plan={plan}
                limit={limit}
                apply={commit}
                pending={pendingSplit}
                assignments={assignments}
                players={byId}
                edit={editPosition}
              />
              <p className="rp-hint">
                {phone
                  ? auto
                    ? "Auto-balance on · Tap − / + or tap a name for presets."
                    : "Tap − / + to set minutes freely, then tap Balance to 200 or Save."
                  : auto
                    ? "Auto-balance on · Drag a bar or enter an exact minute target."
                    : "Edit minutes freely, then click Balance to 200 or Save rotation."}
              </p>
              {(
                [
                  ["Starters", opening],
                  ["Bench", bench.filter((p) => minutes[p.id])],
                  ["Reserves", bench.filter((p) => !minutes[p.id])],
                  ["Unavailable", unavailable]
                ] as const
              ).map(
                ([name, rows]) =>
                  rows.length > 0 && (
                    <section key={name}>
                      <h3 className="rp-row">
                        <span>{name}</span>
                        {name !== "Unavailable" && (
                          <span>
                            {rows.reduce((n, p) => n + minutes[p.id]!, 0)} min
                          </span>
                        )}
                      </h3>
                      <ul>{rows.map(row)}</ul>
                    </section>
                  )
              )}
            </section>
            <aside hidden={phone && tab !== "Groups"} className="rp-right">
              <div className="rp-row">
                <h2>Group priorities</h2>
                {!editing && (
                  <button
                    type="button"
                    className="rp-add-group"
                    disabled={groups.length >= 12}
                    onClick={() =>
                      setEditing({
                        index: groups.length,
                        group: {
                          kind: "together",
                          name: "",
                          priority: "normal",
                          playerIds: [selected, partner].flatMap((p) =>
                            p && minutes[p.id] ? [p.id] : []
                          )
                        }
                      })
                    }
                  >
                    Add group
                  </button>
                )}
              </div>
              {editing ? (
                <GroupEditor
                  initial={editing.group}
                  plan={plan}
                  players={players}
                  onApply={applyGroup}
                  onCancel={() => setEditing(undefined)}
                />
              ) : (
                <>
                  {!groups.length && (
                    <p>
                      Choose two to five players to share shifts, stagger rest
                      or close games. The staff fills the other spots.
                    </p>
                  )}
                  {groups.length >= 12 && (
                    <p>
                      Remove a group to add another. The plan holds 12 groups.
                    </p>
                  )}
                  {groups.map((g, index) => {
                    const count = fives.filter((f) =>
                      groupMatches(g, f)
                    ).length;
                    const summary =
                      g.kind === "anchor"
                        ? `${count}m covered`
                        : g.kind === "stagger" || g.kind === "limit"
                          ? `${40 - count}m over limit`
                          : g.kind === "closing"
                            ? "Close games only"
                            : `${count}m together`;
                    return (
                      <div className="rp-group" key={index}>
                        <div className="rp-row">
                          <b>{g.name}</b>
                          <Priority
                            value={g.priority}
                            label={"Priority for " + g.name}
                            onChange={(priority) =>
                              coach(
                                {
                                  groups: groups.map((item, i) =>
                                    i === index ? { ...item, priority } : item
                                  )
                                },
                                `${g.name} · ${priority} priority`
                              )
                            }
                          />
                        </div>
                        <p>
                          {groupLabel[g.kind]}
                          {g.kind === "limit"
                            ? ` · Max ${g.maxOnFloor}`
                            : g.targetMinutes
                              ? ` · Aim for ${g.targetMinutes}m+`
                              : ""}{" "}
                          · {g.playerIds.map(label).join(", ")}
                        </p>
                        <div className="rp-row">
                          <small
                            className={
                              fives.length &&
                              ((g.targetMinutes ?? 0) > count ||
                                (["anchor", "limit", "stagger"].includes(
                                  g.kind
                                ) &&
                                  count < 40))
                                ? "rp-warning"
                                : ""
                            }
                          >
                            {fives.length
                              ? g.kind === "closing"
                                ? summary
                                : "Est. " + summary
                              : "Balance minutes first"}
                          </small>
                          <div>
                            <button
                              className="rp-link"
                              type="button"
                              aria-label={"Edit " + g.name}
                              onClick={() => {
                                setEditing({ index, group: g });
                                if (phone) changeView("Groups");
                              }}
                            >
                              Edit
                            </button>
                            <button
                              className="rp-link"
                              type="button"
                              aria-label={"Remove " + g.name}
                              onClick={() =>
                                coach(
                                  {
                                    groups: groups.filter((_, i) => i !== index)
                                  },
                                  `${g.name} removed.`
                                )
                              }
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </>
              )}
              <div hidden={phone && !!editing} className="rp-inspector">
                {phone && (
                  <label className="rp-row">
                    Player
                    <select
                      aria-label="Player"
                      value={selected.id}
                      onChange={(e) => choose(e.target.value)}
                    >
                      {players.map((p) => (
                        <option key={p.id} value={p.id}>
                          {playerName(p)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="rotation-context__identity">
                  <CharacterAvatar
                    badge={selected.jerseyNumber}
                    identityKey={selected.id}
                    label={playerName(selected) + " portrait"}
                    name={playerName(selected)}
                    role="player"
                    size="row"
                  />
                  <div>
                    <h2>{playerName(selected)}</h2>
                    <p>{split(selected)}</p>
                  </div>
                  <RatingBadge value={selected.overall} />
                </div>
                {!phone && rolePicker(selected)}
                {!phone && positionEditor(selected)}
                {partner && minutes[selected.id] !== 0 && fives.length > 0 && (
                  <>
                    <label className="rp-row">
                      Compare with
                      <select
                        aria-label="Compare with"
                        value={partner.id}
                        onChange={(e) => setPartnerId(e.target.value)}
                      >
                        {active
                          .filter((p) => p.id !== selected.id)
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {playerName(p)}
                            </option>
                          ))}
                      </select>
                    </label>
                    <div className="rp-overlap" aria-hidden="true">
                      {[shared, one, neither].map((n, i) => (
                        <i
                          key={i}
                          style={{ flex: n, display: n ? "block" : "none" }}
                        />
                      ))}
                    </div>
                    <div className="rp-legend">
                      {["Together", "Only one", "Neither"].map((title, i) => (
                        <span key={title}>
                          {title} <b>{[shared, one, neither][i]}m</b>
                        </span>
                      ))}
                    </div>
                    <p>
                      Estimated overlap. Each extra minute together adds one
                      minute with both resting.
                    </p>
                  </>
                )}
              </div>
            </aside>
          </div>
        </div>
        {phone && tab === "Plan" && (isDirty || !!issue) && !editing && (
          <div
            className="rp-phone-dock"
            role="region"
            aria-label="Rotation save bar"
          >
            <div className="rp-phone-dock__status">
              <strong>{total} / 200</strong>
              <small className={issue ? "rp-warning" : ""}>
                {issue
                  ? total !== 200
                    ? `${total > 200 ? "Remove" : "Add"} ${remaining}m or tap Balance`
                    : "Tap Balance to fix positions"
                  : "Ready to save"}
              </small>
            </div>
            <div className="rp-phone-dock__actions">
              {(total !== 200 || !projection.ok) && (
                <button
                  type="button"
                  className="rp-balance-btn"
                  disabled={saving || gameInProgress}
                  onClick={balanceDraft}
                >
                  Balance
                </button>
              )}
              <button
                type="button"
                className="rp-save"
                disabled={!!issue || !isDirty || saving}
                onClick={() => void save()}
              >
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        )}
      </section>
      {confirm && (
        <CommandConfirmationDialog
          busy={saving}
          cancelLabel="Keep editing"
          confirmLabel="Commit rotation"
          description={`This replaces your saved rotation with these starters, 200 regulation minutes and ${groups.length === 1 ? "1 group" : `${groups.length} groups`}. Actual minutes may vary.`}
          onCancel={() => setConfirm(false)}
          onConfirm={() => void save()}
          returnFocusRef={saveRef}
          subject={`${authoritativeRoster?.program.shortName ?? "Preview"} rotation`}
          title="Commit this 200-minute rotation?"
        />
      )}
    </>
  );
}
